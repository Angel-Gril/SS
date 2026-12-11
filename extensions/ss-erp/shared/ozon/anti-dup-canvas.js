// 纯前端 Canvas 防雷同画布重构 + 店铺水印（复用 ERP 水印文字/角标配置，纯客户端零服务器开销）。
// 用于店群多店同铺防互撞 Ozon 复制禁令，或「保留原图/仅翻译」场景去 EXIF 与感知哈希重构。

const CORNERS = Object.freeze(['bottom-right', 'bottom-left', 'top-right', 'top-left']);
const DEFAULT_WIDTH = 1008;
const DEFAULT_HEIGHT = 1344;

function hashSeed(input) {
  const s = String(input ?? '0');
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 根据店铺序号与商品种子生成确定性、肉眼几乎无损但文件与感知指纹不同的防雷同参数。 */
export function buildAntiDupParams({
  storeIndex = 0,
  seed = '',
  watermarkText = '',
  corner = '',
} = {}) {
  const idx = Math.max(0, Math.floor(Number(storeIndex) || 0));
  const h = hashSeed(`${seed}|store:${idx}`);
  const cropInsetPx = 4 + ((h + idx * 3) % 11); // 4..14 px 安全微裁切
  const brightness = Number((0.985 + ((h % 7) * 0.006) + idx * 0.004).toFixed(3));
  const contrast = Number((0.99 + (((h >> 4) % 5) * 0.008) + idx * 0.003).toFixed(3));
  const saturation = Number((0.985 + (((h >> 8) % 6) * 0.007)).toFixed(3));
  const resolvedCorner = CORNERS.includes(corner) ? corner : CORNERS[idx % CORNERS.length];
  return {
    storeIndex: idx,
    cropInsetPx,
    brightness: Math.min(1.06, Math.max(0.95, brightness)),
    contrast: Math.min(1.06, Math.max(0.95, contrast)),
    saturation: Math.min(1.06, Math.max(0.95, saturation)),
    watermarkText: String(watermarkText || '').trim().slice(0, 40),
    corner: resolvedCorner,
    background: '#ffffff',
  };
}

function defaultCanvasFactory(width, height) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  throw new Error('当前环境不支持 Canvas 渲染');
}

/**
 * 将图片 bitmap 重绘到标准 3:4 画布（1008×1344），应用微裁切、轻度色温/对比度扰动、
 * 可选角落水印并重新编码剥离 EXIF，改变文件 SHA-256 与视觉感知哈希。
 */
export function applyAntiDupToCanvas({
  bitmap,
  params,
  targetWidth = DEFAULT_WIDTH,
  targetHeight = DEFAULT_HEIGHT,
  mimeType = 'image/png',
  createCanvas = defaultCanvasFactory,
}) {
  if (!bitmap || !(bitmap.width > 0) || !(bitmap.height > 0)) {
    throw new Error('缺少有效的输入图片');
  }
  const cfg = params || buildAntiDupParams({});
  const canvas = createCanvas(targetWidth, targetHeight);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法获取 Canvas 2D 上下文');

  ctx.fillStyle = cfg.background || '#ffffff';
  ctx.fillRect(0, 0, targetWidth, targetHeight);

  const inset = Math.min(Math.floor(Math.min(bitmap.width, bitmap.height) * 0.04), Math.max(0, Number(cfg.cropInsetPx) || 0));
  const sx = inset;
  const sy = inset;
  const sw = Math.max(1, bitmap.width - inset * 2);
  const sh = Math.max(1, bitmap.height - inset * 2);

  const scale = Math.min(targetWidth / sw, targetHeight / sh);
  const dw = Math.round(sw * scale);
  const dh = Math.round(sh * scale);
  const dx = Math.round((targetWidth - dw) / 2);
  const dy = Math.round((targetHeight - dh) / 2);

  ctx.filter = `brightness(${cfg.brightness}) contrast(${cfg.contrast}) saturate(${cfg.saturation})`;
  ctx.drawImage(bitmap, sx, sy, sw, sh, dx, dy, dw, dh);
  ctx.filter = 'none';

  if (cfg.watermarkText) {
    const pad = Math.round(Math.min(targetWidth, targetHeight) * 0.032);
    const fontSize = Math.max(18, Math.round(targetWidth * 0.026));
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = '#1f2329';
    ctx.font = `600 ${fontSize}px sans-serif`;
    const isRight = cfg.corner.endsWith('right');
    const isBottom = cfg.corner.startsWith('bottom');
    ctx.textAlign = isRight ? 'right' : 'left';
    ctx.textBaseline = isBottom ? 'bottom' : 'top';
    ctx.fillText(cfg.watermarkText, isRight ? targetWidth - pad : pad, isBottom ? targetHeight - pad : pad);
    ctx.globalAlpha = 1;
  }

  const dataUrl = typeof canvas.toDataURL === 'function' ? canvas.toDataURL(mimeType) : '';
  return { width: targetWidth, height: targetHeight, mimeType, dataUrl };
}

/**
 * 拉取一张已托管的 https 图片，在客户端 Canvas 上执行防雷同微裁切/色调扰动/去 EXIF 与可选角落水印，
 * 返回纯 base64 数据（b64）供转存 ERP 图床。
 */
export async function processImageForAntiDup({
  url,
  params,
  targetWidth = DEFAULT_WIDTH,
  targetHeight = DEFAULT_HEIGHT,
  mimeType = 'image/png',
  fetchImpl = typeof fetch === 'function' ? fetch : null,
  createBitmap = typeof createImageBitmap === 'function' ? createImageBitmap : null,
  createCanvas = defaultCanvasFactory,
}) {
  const cleanUrl = String(url ?? '').trim();
  if (!/^https:\/\/\S+$/u.test(cleanUrl)) throw new Error('防雷同画布仅支持 https 图片地址');
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持拉取图片');
  if (typeof createBitmap !== 'function') throw new Error('当前环境不支持图片解码（createImageBitmap）');
  const response = await fetchImpl(cleanUrl, { mode: 'cors', credentials: 'omit' });
  if (!response || !response.ok) throw new Error(`下载图片失败（HTTP ${response?.status || '网络错误'}）`);
  const blob = await response.blob();
  const bitmap = await createBitmap(blob);
  try {
    const rendered = applyAntiDupToCanvas({ bitmap, params, targetWidth, targetHeight, mimeType, createCanvas });
    const match = String(rendered.dataUrl || '').match(/^data:[^;]+;base64,(.+)$/u);
    if (!match || !match[1]) throw new Error('Canvas 重编码未产出有效的 base64 图片');
    return { b64: match[1], width: rendered.width, height: rendered.height, mimeType: rendered.mimeType };
  } finally {
    if (typeof bitmap?.close === 'function') bitmap.close();
  }
}
