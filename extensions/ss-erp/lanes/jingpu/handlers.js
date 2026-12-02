// 页面里交给 workflow.js 的各阶段实现。已接上：第 1 阶段采集（collect.js）、第 2 阶段确认 SKU（sku.js）、
// 第 3 阶段类目（category-detect.js）、第 4 阶段视觉分析（vision.js）、第 5 阶段文案和属性（copy.js）、
// 第 6a 阶段 AI 套图（images.js）、第 6b 阶段图片翻译（translate.js）、第 7 阶段审核（review.js）、第 8 阶段上传（upload.js）。
// 还没接上的阶段执行到就报错：第 9 阶段同步失败时是跳过，所以流程会越过它。
import { createCategoryStage } from './category-detect.js';
import { createCollectStage } from './collect.js';
import { createCopyStage } from './copy.js';
import { createImagesStage } from './images.js';
import { createReviewStage } from './review.js';
import { createSkuStage } from './sku.js';
import { STAGES } from './stages.js';
import { createTranslateStage } from './translate.js';
import { createUploadStage } from './upload.js';
import { createVisionStage } from './vision.js';

function notConnected(stage) {
  const fail = async () => { throw new Error(`「${stage.title}」还没接上，这一步之后的阶段会逐段接入`); };
  return {
    run: fail,
    ...(stage.sideEffects ? { check: async () => undefined } : {}),
    ...(stage.waitsForUser ? { accept: fail } : {}),
  };
}

/** requestCapture 见 collect.js；send 见 messages.js；storage 见 run-store.js。 */
export function createHandlers({ requestCapture, send, storage }) {
  const connected = {
    collect: createCollectStage({ requestCapture }), sku: createSkuStage(), category: createCategoryStage({ send, storage }),
    vision: createVisionStage({ send, storage }), copy: createCopyStage({ send, storage }), images: createImagesStage({ send }),
    translate: createTranslateStage({ send, storage }), review: createReviewStage({ send, storage }),
    upload: createUploadStage({ send, storage }),
  };
  return Object.fromEntries(STAGES.map((stage) => [stage.id, connected[stage.id] || notConnected(stage)]));
}
