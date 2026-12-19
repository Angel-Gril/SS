// 精铺直连密钥本地 JSON 导出 / 导入工具（纯本机文件，绝不包含 ERP 设备令牌或浏览器会话，绝不上传服务端）。

export const BACKUP_KIND = 'SS_ERP_DIRECT_CONFIG_BACKUP_V1';
export const BACKUP_SCHEMA_VERSION = 1;

const KEYS = Object.freeze({
  stores: 'ss-erp:jingpu:ozon-stores:v1',
  ozonCreds: 'ss-erp:ozon:direct-credentials:v1',
  aliyun: 'ss-erp:jingpu:aliyun:v1',
  imageProvider: 'ss-erp:image-provider:v1',
  imageProfiles: 'ss-erp:image-provider-profiles:v1',
  pricing: 'ss-erp:jingpu:pricing:v1',
});

const isPlainObject = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v));

export async function exportDirectConfigBackup(storage) {
  const [stores, ozonCreds, aliyun, imageProvider, imageProfiles, pricing] = await Promise.all([
    storage.get(KEYS.stores),
    storage.get(KEYS.ozonCreds),
    storage.get(KEYS.aliyun),
    storage.get(KEYS.imageProvider),
    storage.get(KEYS.imageProfiles),
    storage.get(KEYS.pricing),
  ]);
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    kind: BACKUP_KIND,
    exportedAt: new Date().toISOString(),
    notice: '仅保存在本机妥善保管，包含 Ozon / 阿里云 / 生图直连密钥，请勿分享给他人或提交至代码仓库。',
    data: {
      stores: isPlainObject(stores) ? stores : null,
      ozonCreds: isPlainObject(ozonCreds) ? ozonCreds : null,
      aliyun: isPlainObject(aliyun) ? aliyun : null,
      imageProvider: isPlainObject(imageProvider) ? imageProvider : null,
      imageProfiles: isPlainObject(imageProfiles) ? imageProfiles : null,
      pricing: isPlainObject(pricing) ? pricing : null,
    },
  };
}

export function parseDirectConfigBackup(rawText) {
  let parsed;
  try {
    parsed = typeof rawText === 'string' ? JSON.parse(rawText) : rawText;
  } catch {
    throw new Error('备份文件 JSON 格式无效，请确认选择了 SS ERP 导出的配置文件');
  }
  if (!isPlainObject(parsed) || parsed.kind !== BACKUP_KIND || parsed.schemaVersion !== BACKUP_SCHEMA_VERSION || !isPlainObject(parsed.data)) {
    throw new Error('备份文件格式无效或版本不受支持，请选择 SS ERP 导出的直连配置备份');
  }
  return parsed;
}

export async function importDirectConfigBackup(storage, send, backup) {
  const checked = parseDirectConfigBackup(backup);
  const { stores, ozonCreds, aliyun, imageProvider, imageProfiles, pricing } = checked.data;
  const restored = [];

  if (isPlainObject(stores) && Array.isArray(stores.stores) && stores.stores.length) {
    await storage.set(KEYS.stores, stores);
    const active = stores.stores.find((s) => s && String(s.clientId) === String(stores.activeClientId)) || stores.stores[0];
    if (active && active.clientId && active.apiKey && typeof send === 'function') {
      await send('ss-erp:direct-ozon-credentials-write', {
        clientId: String(active.clientId),
        apiKey: String(active.apiKey),
        label: String(active.label || ''),
      });
    }
    restored.push(`${stores.stores.length} 个 Ozon 店铺`);
  } else if (isPlainObject(ozonCreds) && ozonCreds.clientId && ozonCreds.apiKey) {
    await storage.set(KEYS.ozonCreds, ozonCreds);
    if (typeof send === 'function') {
      await send('ss-erp:direct-ozon-credentials-write', {
        clientId: String(ozonCreds.clientId),
        apiKey: String(ozonCreds.apiKey),
        label: String(ozonCreds.label || ''),
      });
    }
    restored.push('1 个 Ozon 店铺');
  }

  if (isPlainObject(aliyun) && aliyun.apiKey) {
    await storage.set(KEYS.aliyun, { ...aliyun, savedAt: Date.now() });
    restored.push('阿里云配置');
  }

  if (isPlainObject(imageProfiles) && Array.isArray(imageProfiles.profiles) && imageProfiles.profiles.length) {
    await storage.set(KEYS.imageProfiles, imageProfiles);
  }
  if (isPlainObject(imageProvider) && imageProvider.baseUrl && imageProvider.apiKey) {
    await storage.set(KEYS.imageProvider, { ...imageProvider, savedAt: Date.now() });
    if (typeof send === 'function') {
      await send('ss-erp:direct-image-provider-write', {
        baseUrl: String(imageProvider.baseUrl),
        apiKey: String(imageProvider.apiKey),
        model: String(imageProvider.model || ''),
        mode: imageProvider.mode,
      }).catch(() => {});
    }
    const profileCount = (isPlainObject(imageProfiles) && Array.isArray(imageProfiles.profiles)) ? imageProfiles.profiles.length : 1;
    restored.push(`${Math.max(1, profileCount)} 个生图配置`);
  }

  if (isPlainObject(pricing) && pricing.sellPercent) {
    await storage.set(KEYS.pricing, pricing);
    restored.push('定价倍率');
  }

  if (!restored.length) {
    throw new Error('备份文件中没有可恢复的有效直连配置');
  }
  return {
    restored,
    message: `已一键恢复：${restored.join('、')}`,
  };
}

export function triggerJsonDownload(jsonText, filename = 'ss-erp-direct-config-backup.json') {
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 1500);
}
