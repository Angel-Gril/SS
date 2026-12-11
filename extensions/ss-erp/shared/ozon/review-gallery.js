// 审核页右侧可视化图片画廊渲染器（抽至 shared/ozon/ 为 lanes/jingpu/ 保持体积缓冲）。
import { element } from '../../lanes/jingpu/dom.js';

export function createReviewGallery({ container, onMainImageChange }) {
  let activeOfferId = '';
  let selectedIndex = 0;

  function render({ prepared, imagesByOffer }) {
    if (!container) return;
    const allItems = prepared ? prepared.cards.flatMap((card) => card.items) : [];
    if (!allItems.length) {
      container.replaceChildren();
      return;
    }
    if (!imagesByOffer.has(activeOfferId)) activeOfferId = allItems[0].offerId;
    const list = imagesByOffer.get(activeOfferId) || [];
    if (selectedIndex >= list.length) selectedIndex = Math.max(0, list.length - 1);
    const activeUrl = list[selectedIndex] || '';

    const nodes = [element('div', { className: 'jingpu-gallery-head' }, [
      element('h3', { textContent: `图片预览与排序（${list.length} / 15 张）` }),
      element('span', { className: 'jingpu-hint', textContent: '第 1 张为主图，点缩略图放大核对' }),
    ])];

    if (allItems.length > 1) {
      nodes.push(element('div', { className: 'jingpu-gallery-offers' }, allItems.map((item) => {
        const btn = element('button', {
          type: 'button',
          className: `jingpu-gallery-offer${item.offerId === activeOfferId ? ' is-active' : ''}`,
          textContent: item.label || item.offerId,
        });
        btn.addEventListener('click', () => {
          activeOfferId = item.offerId;
          selectedIndex = 0;
          render({ prepared, imagesByOffer });
        });
        return btn;
      })));
    }

    nodes.push(element('div', { className: 'jingpu-gallery-stage' }, activeUrl
      ? [element('img', { src: activeUrl, alt: `预览图 ${selectedIndex + 1}`, referrerPolicy: 'no-referrer' })]
      : [element('p', { className: 'jingpu-hint', textContent: '当前货号没有图片，无法上传' })]));

    const swapAt = (from, to) => {
      const next = [...list];
      [next[to], next[from]] = [next[from], next[to]];
      imagesByOffer.set(activeOfferId, next);
      selectedIndex = to;
      onMainImageChange(activeOfferId);
      render({ prepared, imagesByOffer });
    };

    nodes.push(element('ul', { className: 'jingpu-gallery-grid' }, list.map((url, index) => {
      const thumbBtn = element('button', { type: 'button', className: 'jingpu-gallery-thumb' }, [
        element('img', { src: url, alt: `第 ${index + 1} 张`, loading: 'lazy', referrerPolicy: 'no-referrer' }),
        element('span', { className: 'jingpu-gallery-tag', textContent: index === 0 ? '主图' : `#${index + 1}` }),
      ]);
      thumbBtn.addEventListener('click', () => {
        selectedIndex = index;
        render({ prepared, imagesByOffer });
      });
      const leftBtn = element('button', { type: 'button', textContent: '←', title: '前移', disabled: index === 0 });
      leftBtn.addEventListener('click', () => swapAt(index, index - 1));
      const rightBtn = element('button', { type: 'button', textContent: '→', title: '后移', disabled: index === list.length - 1 });
      rightBtn.addEventListener('click', () => swapAt(index, index + 1));
      const delBtn = element('button', {
        type: 'button', className: 'is-danger', textContent: '删', title: '从当前货号移除此图', disabled: list.length <= 1,
      });
      delBtn.addEventListener('click', () => {
        imagesByOffer.set(activeOfferId, list.filter((_, i) => i !== index));
        onMainImageChange(activeOfferId);
        render({ prepared, imagesByOffer });
      });
      return element('li', { className: `jingpu-gallery-card${index === selectedIndex ? ' is-selected' : ''}` }, [
        thumbBtn,
        element('div', { className: 'jingpu-gallery-ops' }, [leftBtn, rightBtn, delBtn]),
      ]);
    })));

    if (allItems.length > 1 && activeUrl) {
      const removeFromAll = element('button', { type: 'button', textContent: '从全部货号移除当前选中图' });
      removeFromAll.addEventListener('click', () => {
        for (const [offerId, urls] of imagesByOffer.entries()) {
          if (urls.length <= 1) continue;
          const filtered = urls.filter((u) => u !== activeUrl);
          if (filtered.length) {
            imagesByOffer.set(offerId, filtered);
            onMainImageChange(offerId);
          }
        }
        render({ prepared, imagesByOffer });
      });
      nodes.push(removeFromAll);
    }

    container.replaceChildren(...nodes);
  }

  return Object.freeze({
    reset(offerId = '') { activeOfferId = offerId; selectedIndex = 0; },
    selectOffer(offerId) {
      if (!offerId || offerId === activeOfferId) return false;
      activeOfferId = offerId;
      selectedIndex = 0;
      return true;
    },
    render,
  });
}
