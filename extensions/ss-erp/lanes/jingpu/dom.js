// 通道页面共用的建节点小工具：只设属性和子节点，不拼 HTML 字符串。
// data-* / aria-* / role 等 HTML 属性必须走 setAttribute，否则 CSS 属性选择器（如 button[data-q-action]）匹配不到。
const ATTR_KEY = /^(?:data-|aria-|role$)/u;

export function element(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined) continue;
    if (ATTR_KEY.test(key)) {
      if (value === null || value === false) node.removeAttribute?.(key);
      else node.setAttribute(key, String(value));
    } else {
      node[key] = value;
    }
  }
  node.append(...children);
  return node;
}
