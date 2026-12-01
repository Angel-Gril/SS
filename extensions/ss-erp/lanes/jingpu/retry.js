// 精铺上架通道里唯一可以用计时器的文件（边界守卫 ④）。
// 只读消息遇到传输断开时，messages.js 用这里的退避重发；有副作用的请求不能经过这里重发。
const DELAYS_MS = Object.freeze([250, 500, 1000, 2000]);

export function wait(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

/**
 * 执行 attempt()；失败且 shouldRetry(error) 为真时，按 delays 依次等待后再试，次数用完抛出最后一次的错误。
 * sleep 只给测试替换。
 */
export async function retry(attempt, { shouldRetry, delays = DELAYS_MS, sleep = wait }) {
  for (let index = 0; ; index += 1) {
    try {
      return await attempt();
    } catch (error) {
      if (index >= delays.length || !shouldRetry(error)) throw error;
      await sleep(delays[index]);
    }
  }
}
