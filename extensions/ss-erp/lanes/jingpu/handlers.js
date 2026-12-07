// 页面里交给 workflow.js 的各阶段实现：第 1 阶段采集（collect.js）、第 2 阶段确认 SKU（sku.js）、第 3 阶段类目
// （category-detect.js）、第 4 阶段视觉分析（vision.js）、第 5 阶段文案和属性（copy.js）、第 6a 阶段 AI 套图（images.js）、
// 第 6b 阶段图片翻译（translate.js）、第 7 阶段审核（review.js）、第 8 阶段上传（upload.js）、第 9 阶段同步（sync.js，P4a）。
import { createCategoryStage } from './category-detect.js';
import { createCollectStage } from './collect.js';
import { createCopyStage } from './copy.js';
import { PRODUCTION_CONCURRENCY, createImagesStage } from './images.js';
import { createReviewStage } from './review.js';
import { createSkuStage } from './sku.js';
import { createSyncStage } from './sync.js';
import { createTranslateStage } from './translate.js';
import { createUploadStage } from './upload.js';
import { createVisionStage } from './vision.js';

/** requestCapture 见 collect.js；send 见 messages.js；storage 见 run-store.js。 */
export function createHandlers({ requestCapture, send, storage, fastHandoff = false }) {
  return Object.freeze({
    collect: createCollectStage({ requestCapture }), sku: createSkuStage(), category: createCategoryStage({ send, storage }),
    vision: createVisionStage({ send, storage }), copy: createCopyStage({ send, storage }),
    images: createImagesStage({ send, storage, concurrency: PRODUCTION_CONCURRENCY }),
    translate: createTranslateStage({ send, storage }), review: createReviewStage({ send, storage }),
    upload: createUploadStage({ send, storage, fastHandoff }), sync: createSyncStage({ send, storage }),
  });
}
