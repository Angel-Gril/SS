import type { FastifyInstance } from 'fastify';
import { getConfig } from '../config/system-config-schema.js';
import { getRuntimeConfigForStorage } from '../adapters/runtime-config.js';

/**
 * CDN 代理路由
 *
 * 用途：
 * 1. 避免直接暴露 R2/OSS 域名，防止盗链
 * 2. 统一图片访问入口：app.ss-erp.com/cdn/*
 * 3. 支持 Referer 检查（可选）
 *
 * 路径映射：
 * /cdn/users/123/raw/2026/05/abc.jpg → R2: users/123/raw/2026/05/abc.jpg
 * /cdn/watermarked/item_456_1.jpg → R2: watermarked/item_456_1.jpg
 */

const DEFAULT_ALLOWED_REFERERS = [
  'ss-erp.com',
  'www.ss-erp.com',
  'app.ss-erp.com',
  'admin.ss-erp.com',
  'localhost',
  '127.0.0.1',
];

const ALLOWED_PREFIXES = [
  'users/',
  'announcements/',
  'system/attachments/',
  'uploads/',
  'watermarked/',
  'resized/',
];

const CDN_PROXY_RATE_LIMIT = {
  max: 5000,
  timeWindow: '1 minute',
  groupId: 'cdn-proxy',
};

let refererCheckCache: { value: boolean; expiresAt: number } | null = null;

async function isRefererCheckEnabled(): Promise<boolean> {
  const now = Date.now();
  if (refererCheckCache && now < refererCheckCache.expiresAt) {
    return refererCheckCache.value;
  }

  const value = await getConfig('upload_referer_check_enabled');
  refererCheckCache = { value, expiresAt: now + 5000 };
  return value;
}

function normalizeObjectKey(rawPath: string): string | null {
  let decoded = rawPath;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }

  const key = decoded.replace(/^\/+/, '');
  if (
    !key ||
    key.includes('\\') ||
    key.includes('\0') ||
    key.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
  ) {
    return null;
  }

  if (!ALLOWED_PREFIXES.some((prefix) => key.startsWith(prefix))) {
    return null;
  }

  return key;
}

function isAllowedReferer(referer: string): boolean {
  if (!referer) return true;

  try {
    const url = new URL(referer);
    const hostname = url.hostname.toLowerCase();
    return getAllowedRefererHosts().has(hostname);
  } catch {
    return false;
  }
}

function getAllowedRefererHosts(): Set<string> {
  const hosts = new Set(DEFAULT_ALLOWED_REFERERS);
  for (const value of [
    process.env.NEXT_PUBLIC_USER_HOSTNAME,
    process.env.NEXT_PUBLIC_ADMIN_HOSTNAME,
    ...(process.env.CORS_ORIGIN || '').split(','),
  ]) {
    const host = normalizeHost(value || '');
    if (host) hosts.add(host);
  }
  return hosts;
}

function normalizeHost(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
    return url.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export async function cdnProxyRoutes(app: FastifyInstance) {
  app.get('/cdn/*', {
    config: {
      rateLimit: CDN_PROXY_RATE_LIMIT,
    },
  }, async (request, reply) => {
    const path = (request.params as any)['*'] as string;
    const objectKey = normalizeObjectKey(path || '');
    if (!objectKey) {
      return reply.status(400).send({ code: 0, msg: 'Invalid path' });
    }

    // Referer 检查（可选）
    const refererCheckEnabled = await isRefererCheckEnabled();
    if (refererCheckEnabled) {
      const referer = request.headers.referer || '';
      if (!isAllowedReferer(Array.isArray(referer) ? referer[0] || '' : referer)) {
        return reply.status(403).send({ code: 0, msg: 'Forbidden: Invalid referer' });
      }
    }

    try {
      const runtime = await getRuntimeConfigForStorage();
      const endpoint = process.env.R2_INTERNAL_URL || runtime.oss?.endpoint;
      const bucket = runtime.oss?.bucket;
      const accessKeyId = runtime.oss?.accessKeyId;
      const secretAccessKey = runtime.oss?.accessKeySecret;

      if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
        return reply.status(500).send({ code: 0, msg: 'OSS/R2 credentials not configured' });
      }

      const { S3Client, GetObjectCommand } = await import('@aws-sdk/client-s3');
      const normalizedEndpoint = endpoint.startsWith('http') ? endpoint : `https://${endpoint}`;
      const client = new S3Client({
        endpoint: normalizedEndpoint,
        region: runtime.oss?.region || 'auto',
        credentials: { accessKeyId, secretAccessKey },
        forcePathStyle: normalizedEndpoint.includes('localhost') || normalizedEndpoint.includes('minio'),
      });

      const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: objectKey }));

      // 转发响应头
      const contentType = result.ContentType || 'application/octet-stream';
      const contentLength = result.ContentLength;
      const etag = result.ETag;
      const lastModified = result.LastModified;

      reply.header('Content-Type', contentType);
      if (contentLength != null) reply.header('Content-Length', String(contentLength));
      if (etag) reply.header('ETag', etag);
      if (lastModified) reply.header('Last-Modified', lastModified.toUTCString());

      // 缓存策略：公开资源，1 年有效期；允许浏览器扩展与 Ozon/ERP 跨源 <img> 加载
      reply.header('Cache-Control', 'public, max-age=31536000, immutable');
      reply.header('Cross-Origin-Resource-Policy', 'cross-origin');

      const body = result.Body;
      if (!body) {
        return reply.status(404).send({ code: 0, msg: 'File not found' });
      }

      return reply.send(Buffer.from(await body.transformToByteArray()));
    } catch (e: any) {
      const statusCode = e?.$metadata?.httpStatusCode;
      if (statusCode === 404 || e?.name === 'NoSuchKey' || e?.Code === 'NoSuchKey') {
        return reply.status(404).send({ code: 0, msg: 'File not found' });
      }
      return reply.status(502).send({ code: 0, msg: `Proxy error: ${e.message}` });
    }
  });
}
