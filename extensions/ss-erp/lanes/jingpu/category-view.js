// 通道页面上第 3 阶段「类目」的选择区：列出推荐的候选，人也可以按名称搜索；选好后交给 confirm。
// 只显示和收集选择，校验在 category-detect.js 的 accept 里。
import { element } from './dom.js';
import { STAGE_STATUS } from './stages.js';

const FROM_TEXT = Object.freeze({
  legacy: '旧工作台选过',
  mapping: '历史已确认映射',
  ai: 'AI 语义匹配官方类目树',
  recommend: '按标题和 1688 类目推荐',
  search: '搜索结果',
});
const RADIO_NAME = 'jingpu-category';

// 推荐的第一个默认选中，仍要人点「确认类目」；搜索结果不默认选中
function optionOf(candidate, checked = false) {
  const value = `${candidate.categoryId}/${candidate.typeId}`;
  const names = [candidate.zhName, candidate.ruName].filter(Boolean).join(' / ') || value;
  const where = [candidate.path.join(' > '), FROM_TEXT[candidate.from] || candidate.from].filter(Boolean).join(' · ');
  return element('li', {}, [element('label', { className: 'jingpu-option' }, [
    element('input', { type: 'radio', name: RADIO_NAME, value, checked }),
    element('span', { className: 'jingpu-option-name', textContent: names }),
    element('span', { className: 'jingpu-option-where', textContent: where }),
  ])]);
}

/**
 * ui：section、empty、candidates、form、query、found、confirm 几个节点（见 workbench.html）。
 * search(query) 返回候选列表；confirm({ categoryId, typeId }) 提交选择；report(text) 显示提示。
 */
export function createCategoryView({ ui, search, refresh = null, confirm, report }) {
  let source = '';

  ui.refresh?.addEventListener('click', async () => {
    if (typeof refresh !== 'function') return;
    ui.refresh.disabled = true;
    report('正在从 Ozon 刷新最新类目树…');
    try {
      await refresh();
      report('已刷新 Ozon 类目树并写入本地 7 天缓存。');
    } catch (error) {
      report(`刷新类目失败：${String(error?.message || error).slice(0, 180)}（仍可在下方搜索框使用内置 7,341 条官方类目）`);
    } finally {
      ui.refresh.disabled = false;
    }
  });

  ui.form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const query = ui.query.value.trim();
    if (!query) return;
    try {
      const found = await search(query);
      ui.found.replaceChildren(...found.map((candidate) => optionOf(candidate)));
      report(found.length ? '' : `没有名称里含「${query.slice(0, 40)}」的类目`);
    } catch (error) {
      report(`搜索失败：${String(error?.message || error).slice(0, 200)}`);
    }
  });
  ui.confirm.addEventListener('click', () => {
    const picked = ui.section.querySelector(`input[name="${RADIO_NAME}"]:checked`);
    if (!picked) {
      report('请先选一个类目');
      return;
    }
    const [categoryId, typeId] = picked.value.split('/').map(Number);
    confirm({ categoryId, typeId });
  });

  return Object.freeze({
    /** 记录变了就调用；只在等人确认时显示，推荐变了才重画，不打断人正在做的选择。 */
    render(record) {
      const entry = record?.stages.category;
      const waiting = entry?.status === STAGE_STATUS.WAITING;
      ui.section.hidden = !waiting;
      ui.confirm.disabled = Boolean(record?.lock);
      const next = waiting ? `${entry.attempts}:${JSON.stringify(entry.prepared)}` : '';
      if (next === source) return;
      source = next;
      const candidates = (waiting && entry.prepared?.candidates) || [];
      ui.candidates.replaceChildren(...candidates.map((candidate, index) => optionOf(candidate, index === 0)));
      ui.found.replaceChildren();
      ui.empty.hidden = !waiting || candidates.length > 0;
      if (waiting && entry.prepared?.snapshotFallback) {
        report('本机网络暂无法直连 api-seller.ozon.ru，已自动降级使用内置 7,341 条官方类目快照（后续拉属性/上架请检查代理对 *.ozon.ru 的转发）。');
      }
    },
  });
}
