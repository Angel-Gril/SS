// 精铺上架通道测试共用的假实现：页面里的 chrome.storage.local 和 navigator.locks.request。

// chrome.storage.local 的替身：读写都复制一份，和真实存储一样不共享对象
export function memoryStorage() {
  const data = new Map();
  return {
    async get(key) { return data.has(key) ? structuredClone(data.get(key)) : undefined; },
    async set(key, value) { data.set(key, structuredClone(value)); },
  };
}

// navigator.locks.request 的替身：同名的任务依次执行
export function memoryLocks() {
  const tails = new Map();
  return (name, task) => {
    const result = (tails.get(name) || Promise.resolve()).then(() => task());
    tails.set(name, result.catch(() => {}));
    return result;
  };
}
