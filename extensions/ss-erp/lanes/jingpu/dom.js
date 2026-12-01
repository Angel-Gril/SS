// 通道页面共用的建节点小工具：只设属性和子节点，不拼 HTML 字符串。
export function element(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
