// 阿里云 / OpenAI 兼容 /models 列表自动分类与选模器：
//   - 过滤音频（tts/asr/realtime）、视频（video/wan）、生图（-image/mt-image）、路由（auto/decision-model/happywan）等非对话模型；
//   - 视觉模型优先挑选版本号最新的千问多模态模型（qwen3.8-flash > qwen3.6-flash > qwen3-vl-plus > qwen2.5-vl > 其他 vl/vision）；
//   - 文案模型优先挑选版本号最新的千问旗舰对话模型（qwen4-max > qwen3.8-max > qwen3.7-max > qwen3-max > qwen-plus > deepseek/glm）。

const NON_CHAT_RE = /(?:audio|tts|asr|realtime|video|wan\d|happywan|-image\b|mt-image|embedding|rerank|whisper|moderation|decision-model|^auto$)/iu;
const CODER_RE = /coder/iu;

function parseVersionNumber(name) {
  const m = String(name || '').match(/(?:qwen|deepseek-v|glm-)(\d+(?:\.\d+)?)/iu);
  return m ? Number(m[1]) || 0 : 0;
}

function visionScore(id) {
  const lower = String(id || '').toLowerCase();
  if (NON_CHAT_RE.test(lower) || CODER_RE.test(lower)) return -1;
  const ver = parseVersionNumber(lower);
  // Qwen3.5+ / Qwen3.6+ / Qwen3.8+ flash/plus 原生支持多模态视觉且速度极快
  if (/^qwen\d+(?:\.\d+)?-vl/u.test(lower)) return 1000 + ver * 20 + (lower.includes('plus') ? 5 : lower.includes('max') ? 6 : 3);
  if (/^qwen(?:3\.[5-9]|[4-9](?:\.\d+)?)-flash/u.test(lower)) return 1100 + ver * 20;
  if (/^qwen-vl/u.test(lower)) return 900 + (lower.includes('max') ? 5 : 3);
  if (/^qwen(?:3\.[5-9]|[4-9](?:\.\d+)?)-(?:plus|max)/u.test(lower)) return 700 + ver * 10;
  if (/(?:vl|vision|omni)/u.test(lower)) return 600 + ver * 10;
  if (lower.includes('flash') && !lower.includes('deepseek')) return 400 + ver * 10;
  return 0;
}

function textScore(id) {
  const lower = String(id || '').toLowerCase();
  if (NON_CHAT_RE.test(lower) || CODER_RE.test(lower)) return -1;
  if (/(?:-vl\b|vision)/u.test(lower)) return 100;
  const ver = parseVersionNumber(lower);
  // 无日期后缀的稳定别名优先于带 -0731/-1214 快照后缀
  const datePenalty = /-\d{4}$/u.test(lower) ? -8 : 0;
  if (/^qwen\d*(?:\.\d+)?-max/u.test(lower)) return 1200 + ver * 25 + datePenalty;
  if (/^qwen\d*(?:\.\d+)?-plus/u.test(lower)) return 1050 + ver * 20 + datePenalty;
  if (/^qwen\d*(?:\.\d+)?-turbo/u.test(lower)) return 950 + ver * 15 + datePenalty;
  if (/^qwen\d*(?:\.\d+)?-flash/u.test(lower)) return 900 + ver * 15 + datePenalty;
  if (/^deepseek-v\d/u.test(lower)) return 800 + ver * 15 + (lower.includes('pro') ? 8 : 0) + datePenalty;
  if (/^glm-\d/u.test(lower)) return 750 + ver * 15 + datePenalty;
  if (/^(?:gpt|claude|gemini)/u.test(lower)) return 700 + datePenalty;
  return 200 + datePenalty;
}

export function classifyAliyunModelRole(id) {
  const lower = String(id || '').toLowerCase();
  if (visionScore(lower) >= 900 || /vl|vision|qwen(?:3\.[5-9]|[4-9](?:\.\d+)?)-flash/u.test(lower)) return 'vision';
  return 'text';
}

export function pickBestAliyunModels(rawModels) {
  const unique = [...new Set((Array.isArray(rawModels) ? rawModels : []).map((m) => String(m || '').trim()).filter(Boolean))];
  const usableModels = unique.filter((id) => !NON_CHAT_RE.test(id));
  const pool = usableModels.length ? usableModels : unique;

  let visionModel = '';
  let bestVision = 0;
  for (const id of pool) {
    const score = visionScore(id);
    if (score > bestVision) {
      bestVision = score;
      visionModel = id;
    }
  }

  let textModel = '';
  let bestText = 0;
  for (const id of pool) {
    const score = textScore(id);
    if (score > bestText) {
      bestText = score;
      textModel = id;
    }
  }

  if (!visionModel && textModel) visionModel = textModel;
  if (!textModel && visionModel) textModel = visionModel;

  // 按实用度排序：推荐文案/视觉模型置顶
  const sortedUsable = [...usableModels].sort((a, b) => Math.max(textScore(b), visionScore(b)) - Math.max(textScore(a), visionScore(a)));
  return {
    visionModel,
    textModel,
    usableModels: sortedUsable,
  };
}
