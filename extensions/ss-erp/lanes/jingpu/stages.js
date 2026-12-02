// 精铺上架的阶段表（方案第 2 节）。workflow.js 按这个顺序执行，run-store.js 按它建状态记录。
//   waitsForUser：做完准备后停下来等人确认，确认的内容由这一阶段的 accept 校验；
//   sideEffects：会改动外部状态（扣费、写 Ozon、写 ERP），重试前必须先用 check 查询状态（方案第 10 节第 1 条）；
//   onError：stop = 记为失败并停下，下次从这一阶段续跑；continue = 记下错误、标为跳过，接着往下走；
//            manual = 记下错误，照样停下来等人（类目推荐失败时可以手动选）。
// 6b 图片翻译 P3e 起是 stop：翻译结果要隔一会儿再查（不能等待），没出来时停下等人点「继续」；
//   标成跳过的阶段不会再跑，已提交的任务就查不回来了。单张失败由 translate.js 自己丢掉那张，不让阶段失败。

export const STAGE_STATUS = Object.freeze({
  PENDING: 'pending', // 待开始
  RUNNING: 'running', // 进行中
  WAITING: 'waiting', // 等人确认
  DONE: 'done', // 完成
  FAILED: 'failed', // 失败
  SKIPPED: 'skipped', // 跳过
});

function stage(id, step, title, options = {}) {
  return Object.freeze({ id, step, title, waitsForUser: false, sideEffects: false, onError: 'stop', ...options });
}

export const STAGES = Object.freeze([
  stage('collect', '1', '采集'),
  stage('sku', '2', '确认 SKU', { waitsForUser: true }),
  stage('category', '3', '类目', { waitsForUser: true, onError: 'manual' }),
  stage('vision', '4', '视觉分析', { onError: 'continue' }),
  stage('copy', '5', '文案和属性'),
  stage('images', '6a', 'AI 套图', { sideEffects: true }),
  stage('translate', '6b', '图片翻译', { sideEffects: true }),
  stage('review', '7', '审核', { waitsForUser: true }),
  stage('upload', '8', '上传', { sideEffects: true }),
  stage('sync', '9', '同步', { sideEffects: true, onError: 'continue' }),
]);
