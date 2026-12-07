// 各阶段用的模型和「设置 → 直连密钥」里阿里云这一处（方案第 8 节第 1 项）。模型名的默认值只定义在这个文件里。
//   - 视觉分析、标题和描述共用一把阿里云 Key，走 OpenAI 兼容协议：后台 ss-erp:direct-ai-text 调「地址/chat/completions」；
//   - 2026-12-01 用户定：按量计费，地址可改。地址和两个模型名放在设置的「高级」里，留空用下面的默认值；
//     套餐 Key（sk-sp- 开头）阿里云只许用在 AI 编程工具里，这里不拦，保存后在设置里提示；
//   - Key 存在 chrome.storage.local（和 Ozon、生图服务的 Key 一样明文存在本机，用户接受），发 AI 请求时随消息交给后台；
//   - 旧面板的 ss-erp:title-ai:v1 不迁移：它默认的地址不是阿里云官方域名，设置里提示去百炼控制台重新建一把 Key。
export const MODEL_DEFAULTS = Object.freeze({
  aliyunBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  // 视觉：精铺用 qwen3.5-plus；ux-slim 在 aed7f99 实测 qwen3.6-flash 快约 10 倍
  vision: 'qwen3.6-flash',
  // 文案（标题、描述）：和精铺一样
  text: 'qwen3-max',
  // 图片翻译（第 6b 阶段）：和精铺一样；阿里云只在华北 2（北京）提供，接口地址见 aliyunApiBase
  translate: 'qwen-mt-image',
  // 生图服务（AI 套图）没填模型时
  image: 'gpt-image-2',
});

export const ALIYUN_KEY = 'ss-erp:jingpu:aliyun:v1';
// Key：一串不含空白的可见字符；模型名：字母数字开头，只有字母、数字和 . _ - : /
const KEY_SHAPE = /^[\x21-\x7e]{8,200}$/u;
const MODEL_NAME = /^[A-Za-z0-9][\w.:/-]{0,99}$/u;

const text = (value) => String(value ?? '').trim();

function httpsBase(value) {
  const raw = text(value);
  if (!raw) return '';
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('地址不是有效的网址');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('地址要以 https:// 开头，不带账号、查询串和锚点');
  }
  return url.href.replace(/\/+$/u, '');
}

function modelName(value, label) {
  const name = text(value);
  if (name && !MODEL_NAME.test(name)) throw new Error(`${label}只能有字母、数字和 . _ - : /`);
  return name;
}

/**
 * 设置里阿里云这一处填的内容 → 要存的 { apiKey, baseUrl, visionModel, textModel, visionEnabled }；不合格时抛出给人看的错误。
 * Key 留空时沿用已存的那把（previous 是存着的内容）；地址和模型名留空表示用默认值，存成空串；视觉分析默认关闭（P4c）。
 */
export function aliyunSettings(input, previous) {
  const apiKey = text(input?.apiKey) || text(previous?.apiKey);
  if (!apiKey) throw new Error('先填阿里云 API Key');
  if (!KEY_SHAPE.test(apiKey)) throw new Error('阿里云 API Key 的格式不对：应是一串不含空格的字母、数字和符号');
  const translateApiKey = text(input?.translateApiKey) || text(previous?.translateApiKey);
  if (translateApiKey && !KEY_SHAPE.test(translateApiKey)) {
    throw new Error('图片翻译专用按量 Key 的格式不对：应是一串不含空格的字母、数字和符号');
  }
  return {
    apiKey,
    baseUrl: httpsBase(input?.baseUrl),
    visionModel: modelName(input?.visionModel, '视觉模型'),
    textModel: modelName(input?.textModel, '文案模型'),
    visionEnabled: input?.visionEnabled === undefined ? Boolean(previous?.visionEnabled) : Boolean(input.visionEnabled),
    ...(translateApiKey ? { translateApiKey } : {}),
  };
}

/** 存着的内容 → 各阶段实际用的 { apiKey, baseUrl, visionModel, textModel, visionEnabled, translateApiKey? }；没有 Key 时返回 null。 */
export function aliyunConfig(stored) {
  const apiKey = text(stored?.apiKey);
  if (!apiKey) return null;
  const translateApiKey = text(stored?.translateApiKey);
  return {
    apiKey,
    baseUrl: text(stored.baseUrl) || MODEL_DEFAULTS.aliyunBaseUrl,
    visionModel: text(stored.visionModel) || MODEL_DEFAULTS.vision,
    textModel: text(stored.textModel) || MODEL_DEFAULTS.text,
    visionEnabled: Boolean(stored.visionEnabled),
    ...(translateApiKey ? { translateApiKey } : {}),
  };
}

/** 阿里云图片翻译使用的 Key：优先用单独填的按量翻译 Key，留空则沿用主 Key。 */
export function translateKeyOf(config) {
  return text(config?.translateApiKey) || text(config?.apiKey);
}

/**
 * 图片翻译走阿里云的原生异步接口（OpenAI 兼容协议里没有图片翻译）：把设置里的地址「…/compatible-mode/v1」换成同一个主机的
 * 「…/api/v1」。官方地址和百炼业务空间的地址（{WorkspaceId}.cn-beijing.maas.aliyuncs.com）都是这个写法。
 * 若单独填了按量翻译 Key 且主地址非 compatible-mode（如套餐网关），自动切回官方北京节点。
 */
export function aliyunApiBase(baseUrl) {
  const match = /^(https:\/\/[^/?#\s]+)\/compatible-mode\/v1$/u.exec(text(baseUrl) || MODEL_DEFAULTS.aliyunBaseUrl);
  return match ? `${match[1]}/api/v1` : '';
}

export function translateBaseUrlOf(config) {
  const derived = aliyunApiBase(config?.baseUrl);
  if (derived) return derived;
  if (text(config?.translateApiKey)) return aliyunApiBase(MODEL_DEFAULTS.aliyunBaseUrl);
  return '';
}

/** storage 见 run-store.js。 */
export async function readAliyunConfig(storage) {
  return aliyunConfig(await storage.get(ALIYUN_KEY));
}

/** 阿里云百炼套餐（Token Plan）的 Key：阿里云规定只能用在 Claude Code、Cursor 这类 AI 编程工具里。 */
export function isPlanKey(apiKey) {
  return /^sk-sp-/iu.test(text(apiKey));
}
