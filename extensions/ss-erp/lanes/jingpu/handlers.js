// 页面里交给 workflow.js 的各阶段实现。已接上：第 1 阶段采集（collect.js）、第 2 阶段确认 SKU（sku.js）。
// 其余阶段还没接上（P2b 起逐段接入）：执行到就报错停下。类目阶段出错时照样停下来等人（stages.js 的 manual），
// 这时确认也会报同样的错，不会让流程越过它。
import { createCollectStage } from './collect.js';
import { createSkuStage } from './sku.js';
import { STAGES } from './stages.js';

function notConnected(stage) {
  const fail = async () => { throw new Error(`「${stage.title}」还没接上，这一步之后的阶段会逐段接入`); };
  return {
    run: fail,
    ...(stage.sideEffects ? { check: async () => undefined } : {}),
    ...(stage.waitsForUser ? { accept: fail } : {}),
  };
}

/** requestCapture 见 collect.js。 */
export function createHandlers({ requestCapture }) {
  const connected = { collect: createCollectStage({ requestCapture }), sku: createSkuStage() };
  return Object.fromEntries(STAGES.map((stage) => [stage.id, connected[stage.id] || notConnected(stage)]));
}
