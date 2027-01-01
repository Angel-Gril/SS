import 'dotenv/config';
import './bootstrap-config.js';
import { prisma } from './lib/prisma.js';
import { redis } from './lib/redis.js';
import { importManagedConnection } from './services/managed-market.js';
import { ManagedMarketFailure } from './services/managed-market-vault.js';

async function main() {
  if (process.argv.length !== 2 || process.stdin.isTTY) {
    throw new ManagedMarketFailure(400, '只接受从标准输入传入的单份配置，请勿使用命令行参数');
  }
  const chunks: Buffer[] = [];
  let count = 0;
  for await (const part of process.stdin) {
    const bytes = Buffer.from(part);
    count += bytes.length;
    if (count > 65536) throw new ManagedMarketFailure(400, '文件不得超过 64 KiB');
    chunks.push(bytes);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/u, ''));
  const result = await importManagedConnection(data);
  process.stdout.write(JSON.stringify({ id: result.id, revision: result.revision, status: result.status }) + '\n');
}
try { await main(); }
catch (error) {
  console.error(error instanceof ManagedMarketFailure ? error.message : '连接未导入，请核对本机配置、数据库和平台凭据格式');
  process.exitCode = 1;
} finally { redis.disconnect(); await prisma.$disconnect(); }
