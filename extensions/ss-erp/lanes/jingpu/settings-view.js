// 「设置 → 直连密钥」（方案第 8 节第 1 项）：照精铺，只填 3 处。
//   - Ozon 店铺：Client-Id、Api-Key，经后台 ss-erp:direct-ozon-credentials-read / -write 读写（格式由后台校验，读回不带 Key）；
//   - 阿里云 API Key：视觉分析、标题和描述共用；地址和两个模型名在「高级」里，留空用 models.js 的默认值；存在 chrome.storage.local；
//   - 生图服务：地址、Key、模型（留空用 models.js 的默认值），经后台 ss-erp:direct-image-provider-read / -write 读写。
// 存过的 Key 一律不回显：输入框留空，提示已保存；Ozon 和生图服务要连 Key 一起重填才能保存（后台读回不带 Key），
// 阿里云的 Key 留空保存时沿用已存的那把。这一块默认收起，标题上写着还有哪几处没填（读完才知道，展开会让页面跳动）。
import { ALIYUN_KEY, MODEL_DEFAULTS, aliyunConfig, aliyunSettings, isPlanKey } from './models.js';

const errorText = (error) => String(error?.message || error || '未知错误').slice(0, 200);
const valueOf = (form, name) => String(form.elements[name]?.value ?? '').trim();
const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return String(url || '');
  }
};
const originPattern = (url) => {
  try {
    const parsed = new URL(String(url || '').trim());
    return parsed.protocol === 'https:' ? `${parsed.origin}/*` : '';
  } catch {
    return '';
  }
};
const uniqueOrigins = (list) => [...new Set(list.filter(Boolean))];

/**
 * ui = { section, ozon, aliyun, image }：section 是外面的 details，另外三个是 form，各带一个 [data-status] 的状态行。
 * send 见 messages.js，storage 见 run-store.js。load() 读出三处现在的状态；读不出来时写在各自的状态行里，不抛错。
 */
export function createSettingsView({ ui, send, storage, permissions = globalThis.chrome?.permissions }) {
  const filled = { ozon: false, aliyun: false, image: false };
  const NAMES = Object.freeze({ ozon: 'Ozon 店铺', aliyun: '阿里云 API Key', image: '生图服务' });
  const summary = ui.section.querySelector('summary');
  const setStatus = (form, line, warn = false) => {
    const node = form.querySelector('[data-status]');
    node.textContent = line;
    node.classList.toggle('is-warn', warn);
  };
  const showMissing = () => {
    const missing = Object.keys(NAMES).filter((name) => !filled[name]).map((name) => NAMES[name]);
    summary.textContent = `设置 → 直连密钥${missing.length ? `（还没填：${missing.join('、')}）` : ''}`;
  };

  function showOzon(credentials) {
    filled.ozon = Boolean(credentials?.clientId);
    if (filled.ozon) ui.ozon.elements.clientId.value = String(credentials.clientId);
    ui.ozon.elements.apiKey.placeholder = filled.ozon ? '已保存；要改就连 Key 一起重填' : '';
    setStatus(ui.ozon, filled.ozon ? `已保存：Client-Id ${credentials.clientId}` : '还没填');
  }

  function showAliyun(stored) {
    const config = aliyunConfig(stored);
    filled.aliyun = Boolean(config);
    for (const name of ['baseUrl', 'visionModel', 'textModel']) ui.aliyun.elements[name].value = String(stored?.[name] || '');
    ui.aliyun.elements.apiKey.placeholder = config ? '已保存；不换就留空' : 'sk- 开头';
    if (!config) {
      setStatus(ui.aliyun, '还没填：视觉分析会跳过，标题和描述用规则生成');
      return;
    }
    const where = stored.baseUrl ? `，地址 ${hostOf(config.baseUrl)}` : '';
    if (isPlanKey(config.apiKey)) {
      setStatus(ui.aliyun, '已保存，但这是套餐 Key（sk-sp-）：阿里云只许用在 AI 编程工具里，用在这里可能被停用，请换成按量计费的 Key', true);
    } else {
      setStatus(ui.aliyun, `已保存：视觉 ${config.visionModel}，文案 ${config.textModel}${where}`);
    }
  }

  function showImage(provider) {
    filled.image = Boolean(provider?.baseUrl);
    if (filled.image) {
      ui.image.elements.baseUrl.value = String(provider.baseUrl);
      ui.image.elements.model.value = String(provider.model || '');
    }
    ui.image.elements.apiKey.placeholder = filled.image ? '已保存；要改就连 Key 一起重填' : '';
    setStatus(ui.image, filled.image ? `已保存：${hostOf(provider.baseUrl)}，模型 ${provider.model}` : '还没填');
  }

  // 云端构建包把 https://*/* 放进 optional_host_permissions：必须在提交事件的首个 await 之前同步申请站点权限，
  // Chrome 才认这次用户手势；源码包里已有权限时会直接返回 true、不弹窗。
  function requestHostOrigins(origins) {
    const list = uniqueOrigins(origins);
    if (!list.length || typeof permissions?.request !== 'function') return Promise.resolve(true);
    try {
      const pending = permissions.request({ origins: list });
      return Promise.resolve(pending).then((granted) => Boolean(granted)).catch(() => false);
    } catch {
      return Promise.resolve(false);
    }
  }

  // 保存：按钮在请求期间不可点；失败的原因写在这一处的状态行
  function onSave(form, save, originsOf) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const permissionTask = originsOf ? requestHostOrigins(originsOf()) : Promise.resolve(true);
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      setStatus(form, '保存中…');
      try {
        await save();
        const granted = await permissionTask;
        if (!granted) {
          setStatus(form, '已保存，但未授予站点访问权限，请求时可能被浏览器拦截；请再点一次「保存」并在弹框里点「允许」', true);
        }
        form.elements.apiKey.value = '';
        showMissing();
      } catch (error) {
        setStatus(form, `没保存：${errorText(error)}`, true);
      } finally {
        button.disabled = false;
      }
    });
  }

  ui.aliyun.elements.baseUrl.placeholder = MODEL_DEFAULTS.aliyunBaseUrl;
  ui.aliyun.elements.visionModel.placeholder = MODEL_DEFAULTS.vision;
  ui.aliyun.elements.textModel.placeholder = MODEL_DEFAULTS.text;
  ui.image.elements.model.placeholder = MODEL_DEFAULTS.image;

  onSave(ui.ozon, async () => {
    showOzon(await send('ss-erp:direct-ozon-credentials-write', { clientId: valueOf(ui.ozon, 'clientId'), apiKey: valueOf(ui.ozon, 'apiKey') }));
  });
  onSave(ui.aliyun, async () => {
    const next = aliyunSettings({
      apiKey: valueOf(ui.aliyun, 'apiKey'), baseUrl: valueOf(ui.aliyun, 'baseUrl'),
      visionModel: valueOf(ui.aliyun, 'visionModel'), textModel: valueOf(ui.aliyun, 'textModel'),
    }, await storage.get(ALIYUN_KEY));
    await storage.set(ALIYUN_KEY, { ...next, savedAt: Date.now() });
    showAliyun(next);
  }, () => [originPattern(valueOf(ui.aliyun, 'baseUrl') || MODEL_DEFAULTS.aliyunBaseUrl), 'https://*.aliyuncs.com/*']);
  onSave(ui.image, async () => {
    showImage(await send('ss-erp:direct-image-provider-write', {
      baseUrl: valueOf(ui.image, 'baseUrl'), apiKey: valueOf(ui.image, 'apiKey'), model: valueOf(ui.image, 'model') || MODEL_DEFAULTS.image,
    }));
  }, () => [originPattern(valueOf(ui.image, 'baseUrl')), 'https://*.alicdn.com/*', 'https://*/*']);

  async function loadOne(form, read, show) {
    try {
      show(await read());
    } catch (error) {
      setStatus(form, `读不到现在的设置：${errorText(error)}`, true);
    }
  }

  return Object.freeze({
    async load() {
      await Promise.all([
        loadOne(ui.ozon, () => send('ss-erp:direct-ozon-credentials-read'), showOzon),
        loadOne(ui.aliyun, () => storage.get(ALIYUN_KEY), showAliyun),
        loadOne(ui.image, () => send('ss-erp:direct-image-provider-read'), showImage),
      ]);
      showMissing();
    },
  });
}
