(function (root) {
  'use strict';

  function setOf(values) {
    return new Set(values);
  }

  var SETTINGS_ONLY_TYPES = setOf([
    'ozon-calculator:build-config-from-captured-seller',
    'ozon-calculator:sync-captured-seller-official',
    'ozon-calculator:sync-captured-official',
    'ozon-calculator:update-fee-settings',
    'ozon-calculator:clear-captured-har',
    'ss-erp:extension-device-claim',
    'ss-erp:extension-device-clear',
    'ss-erp:logistics-device-claim',
    'ss-erp:logistics-device-clear',
    'ss-erp:logistics-device-status',
    'ss-erp:logistics-rules-sync',
    'ss-erp:logistics-capture-refresh',
    'ss-erp:logistics-capture-retry',
    'ss-erp:logistics-capture-status',
    'ss-erp:logistics-capture-cancel',
    'ss-erp:logistics-binding-probe-run',
    'ss-erp:logistics-binding-probe-status',
  ]);

  var CONFIG_IMPORT_TYPES = setOf([
    'ozon-calc:sync-config',
    'ozon-calc:erp-endpoint-get',
    'ozon-calc:erp-endpoint-save',
    'ozon-calc:erp-package-summary',
  ]);

  var ERP_BRIDGE_TYPES = setOf([
    'ss-erp:erp-source-image-open',
    'ss-erp:ping',
    'ss-erp:pdd-orders-fetch',
    'ss-erp:extension-device-status',
    'ss-erp:extension-device-claim',
    'ss-erp:query-collect-status',
    'ss-erp:query-collect-batch-snapshot',
    'ss-erp:collect-product',
    'ozon-calc:auto-sync-status',
    'ozon-calc:auto-sync-maintenance',
    'spb-self-hosted:fetch-ozon-product-to-erp',
    'spb-self-hosted:fetch-ozon-product-batch',
    'spb-self-hosted:get-listing-data',
    'spb-self-hosted:fetch-ozon-dropoff-points',
    'ss-erp:batch-follow-patrol',
    'ss-erp:scan-competitor-shop',
    'ss-erp:crawl-ozon-shop-catalog',
    'ss-erp:ozon-source-image-search',
    'ss-erp:ozon-product-main-image',
  ]);

  var OFFICIAL_PAGE_TYPES = setOf([
    'ozon-calc:capture-har-entry',
  ]);

  var SOURCE_MEDIA_CONFIRM_PREPARE_TYPES = setOf([
    'ss-erp:source-listing-workbench-media-confirm-prepare',
  ]);

  var SOURCE_MEDIA_CONFIRM_PAGE_TYPES = setOf([
    'ss-erp:source-listing-workbench-media-confirm-read',
    'ss-erp:source-listing-workbench-media-confirm-submit',
    'ss-erp:source-listing-workbench-media-confirm-cancel',
  ]);

  var SOURCE_MEDIA_EDITOR_OPEN_TYPES = setOf([
    'ss-erp:source-listing-workbench-media-editor-open',
  ]);

  var SOURCE_MEDIA_EDITOR_PAGE_TYPES = setOf([
    'ss-erp:source-listing-workbench-media-editor-read',
    'ss-erp:source-listing-workbench-media-editor-submit',
    'ss-erp:source-listing-workbench-media-editor-cancel',
  ]);

  var SOURCE_PAGE_TYPES = setOf([
    'ss-erp:pdd-purchase-backfill',
    'ss-erp:1688-purchase-backfill',
    'ss-erp:source-candidate-context-get',
    'ss-erp:collect-source-to-erp',
    'ss-erp:open-source-workflow-handoff',
    'ss-erp:source-listing-workbench-status',
    'ss-erp:source-listing-workbench-editor-read',
    'ss-erp:source-listing-workbench-editor-catalog',
    'ss-erp:source-listing-workbench-editor-attributes',
    'ss-erp:source-listing-workbench-editor-dictionary',
    'ss-erp:source-listing-workbench-media-history',
    'ss-erp:source-listing-workbench-media-command',
    'ss-erp:source-quote-save',
    'ss-erp:source-batch-collect-enqueue',
    'ss-erp:source-batch-collect-status',
    'ss-erp:source-batch-collect-action',
    'ss-erp:source-ozon-market-radar',
    'ss-erp:image-search-create',
    'ozon-calculator:status',
    'spb-self-hosted:get-config',
    'spb-self-hosted:collect-current-tab',
    'spb-self-hosted:get-ozon-shops',
    'spb-self-hosted:get-watermark-templates',
    'spb-self-hosted:fetch-ozon-workbench-rows',
    'spb-self-hosted:publish-ozon-workbench-rows',
  ]);

  // These mutations expose billable AI generation and source-product writes. They are
  // intentionally narrower than the legacy SOURCE_PAGE_TYPES surface: extension pages,
  // ERP pages and non-product marketplace pages must not be able to invoke them.
  var SOURCE_AI_IMAGE_SUITE_TYPES = setOf([
    'ss-erp:source-listing-workbench-ai-image-suite',
    'ss-erp:source-listing-workbench-ai-image-suite-command',
    'ss-erp:source-listing-workbench-ai-image-suite-assignment',
  ]);

  var SOURCE_PRODUCT_MUTATION_TYPES = setOf([
    'ss-erp:source-workbench-preparation-capability',
    'ss-erp:source-workbench-preparation-context',
    'ss-erp:source-workbench-preparation-analyze',
    'ss-erp:source-workbench-preparation-read',
    'ss-erp:source-workbench-preparation-apply',
    'ss-erp:precision-source-attestation',
    'ss-erp:source-listing-workbench-draft-create',
    'ss-erp:source-listing-workbench-editor-save',
    'ss-erp:source-listing-workbench-editor-copy-capability',
    'ss-erp:source-listing-workbench-editor-copy-generate',
    'ss-erp:source-workbench-vision-capability',
    'ss-erp:source-workbench-vision-analyze',
    'ss-erp:source-listing-workbench-editor-attribute-suggestions',
    'ss-erp:source-listing-workbench-editor-logistics-scopes',
    'ss-erp:source-listing-workbench-editor-logistics-services',
    'ss-erp:source-listing-workbench-editor-logistics-quote',
    'ss-erp:source-workbench-watermark-preview',
    'ss-erp:source-workbench-watermark-apply',
    'ss-erp:source-workbench-watermark-templates',
    'ss-erp:source-workbench-video-read',
    'ss-erp:source-workbench-video-save',
    'ss-erp:source-listing-workbench-publish',
  ]);

  var SOURCE_AI_WORKBENCH_LAUNCH_TYPES = setOf([
    'ss-erp:precision-erp-launch-claim',
    'ss-erp:precision-media-open',
    'ss-erp:source-ai-workbench-open',
  ]);

  var OZON_PAGE_TYPES = setOf([
    'ss-erp:ozon-company-id-captured',
    'ss-erp:collect-product',
    'ss-erp:source-candidate-context-save',
    'ss-erp:source-candidate-context-get',
    'ss-erp:source-quote-pending-get',
    'ss-erp:source-quote-pending-clear',
    'ss-erp:image-search-open-from-ozon',
    'ozon-calc:erp-enqueue',
    'ozon-calc:collect-to-erp',
    'ozon-calc:erp-endpoint-get',
    'ozon-calc:capture-har-entry',
    'ozon-calc:get-captured-har',
    'ozon-calc:product-pool-upsert',
    'ozon-calc:product-pool-update-meta',
    'ozon-calc:product-pool-list',
    'ozon-calc:visible-snapshot-save',
    'ozon-calc:visible-snapshot-list',
    'ozon-calc:seller-products-export',
    'ozon-calc:official-freight-export',
    'ozon-calc:seller-logistics-export',
    'ozon-calc:sync-ozon-cookie',
    'ozon-calc:sync-current-ozon-cookie',
    'ozon-calc:sync-ozon-company-id',
    'ozon-calculator:status',
    'ozon-calculator:sync-commission-rates',
    'ozon-calculator:sync-fx-rates',
    'spb-self-hosted:get-config',
    'spb-self-hosted:get-last-collected',
    'spb-self-hosted:collect-current-tab',
    'spb-self-hosted:get-ozon-insights',
    'spb-self-hosted:get-ozon-seller-offers',
    'spb-self-hosted:fetch-ozon-workbench-rows',
    'spb-self-hosted:publish-ozon-workbench-rows',
    'spb-self-hosted:get-watermark-templates',
    'spb-self-hosted:list-product-selection-rules',
    'spb-self-hosted:save-product-selection-rule',
    'spb-self-hosted:toggle-product-selection-rule',
    'spb-self-hosted:delete-product-selection-rule',
    'spb-self-hosted:upsert-product-selection-pool-item',
    'spb-self-hosted:get-product-selection-pool-status',
    'spb-self-hosted:download-product',
    'spb-self-hosted:download-ozon-workbench-excel',
    'spb-self-hosted:track-logistics',
    'spb-self-hosted:check-premium',
    'spb-self-hosted:check-logins',
    'spb-self-hosted:sync-shop-analytics',
    'spb-self-hosted:fetch-ozon-dropoff-points',
    'spb-self-hosted:sync-shop-graphs',
    'spb-self-hosted:test-market-apis',
    'spb-self-hosted:get-ozon-shops',
    'spb-self-hosted:fetch-ozon-product',
    'spb-self-hosted:aggregate-product-insights',
    'spb-self-hosted:fetch-ozon-product-batch',
    'spb-self-hosted:get-listing-data',
    'spb-self-hosted:fetch-ozon-product-to-erp',
    'ss-erp:get-hot-config',
    'ss-erp:ozon-image-search-upload',
    'ss-erp:seller-what-to-sell-v3',
    'ss-erp:ozon-risk-control-event',
    'ss-erp:crawl-ozon-shop-catalog',
    'ss-erp:ozon-source-image-search',
    'ozon-calculator:direct-sync-seller-tariffs',
  ]);

  var GENERAL_EXTENSION_TYPES = setOf([
    'ozon-calc:sync-config',
    'ozon-calc:erp-enqueue',
    'ozon-calc:collect-to-erp',
    'ozon-calc:erp-endpoint-get',
    'ozon-calc:erp-endpoint-save',
    'ozon-calc:erp-push-history-list',
    'ozon-calc:capture-har-entry',
    'ozon-calc:get-captured-har',
    'ozon-calc:product-pool-upsert',
    'ozon-calc:product-pool-update-meta',
    'ozon-calc:product-pool-list',
    'ozon-calc:product-pool-export',
    'ozon-calc:visible-snapshot-save',
    'ozon-calc:visible-snapshot-list',
    'ozon-calc:visible-snapshot-export',
    'ozon-calc:seller-products-export',
    'ozon-calc:official-freight-export',
    'ozon-calc:seller-logistics-export',
    'ozon-calc:erp-package-export',
    'ozon-calc:erp-package-summary',
    'ozon-calc:erp-package-push',
    'ozon-calc:get-ozon-cdn-auth',
    'ozon-calc:sync-ozon-cookie',
    'ozon-calc:sync-current-ozon-cookie',
    'ozon-calc:auto-sync-maintenance',
    'ozon-calc:auto-sync-status',
    'ozon-calc:sync-ozon-company-id',
    'ozon-calculator:status',
    'ozon-calculator:sync-commission-rates',
    'ozon-calculator:sync-fx-rates',
    'ss-erp:ozon-company-id-captured',
    'ss-erp:ping',
    'ss-erp:query-collect-status',
    'ss-erp:query-collect-batch-snapshot',
    'ss-erp:collect-product',
    'ss-erp:source-candidate-context-save',
    'ss-erp:source-candidate-context-get',
    'ss-erp:collect-source-to-erp',
    'ss-erp:open-source-workflow-handoff',
    'ss-erp:source-listing-workbench-status',
    'ss-erp:source-listing-workbench-media-history',
    'ss-erp:source-listing-workbench-media-command',
    'ss-erp:source-quote-save',
    'ss-erp:source-quote-pending-get',
    'ss-erp:source-quote-pending-clear',
    'ss-erp:source-quote-list',
    'ss-erp:source-quote-export',
    'ss-erp:source-candidate-upsert',
    'ss-erp:source-candidate-list',
    'ss-erp:source-batch-collect-enqueue',
    'ss-erp:source-batch-collect-status',
    'ss-erp:source-batch-collect-action',
    'ss-erp:image-search-open-from-ozon',
    'ss-erp:image-search-create',
  ]);

  var SELF_HOSTED_TYPES = setOf([
    'spb-self-hosted:get-config',
    'spb-self-hosted:save-config',
    'spb-self-hosted:get-last-collected',
    'spb-self-hosted:collect-current-tab',
    'spb-self-hosted:get-ozon-insights',
    'spb-self-hosted:get-ozon-seller-offers',
    'spb-self-hosted:fetch-ozon-workbench-rows',
    'spb-self-hosted:publish-ozon-workbench-rows',
    'spb-self-hosted:get-watermark-templates',
    'spb-self-hosted:list-product-selection-rules',
    'spb-self-hosted:save-product-selection-rule',
    'spb-self-hosted:toggle-product-selection-rule',
    'spb-self-hosted:delete-product-selection-rule',
    'spb-self-hosted:upsert-product-selection-pool-item',
    'spb-self-hosted:get-product-selection-pool-status',
    'spb-self-hosted:download-product',
    'spb-self-hosted:download-ozon-workbench-excel',
    'spb-self-hosted:track-logistics',
    'spb-self-hosted:check-premium',
    'spb-self-hosted:check-logins',
    'spb-self-hosted:sync-shop-analytics',
    'spb-self-hosted:fetch-ozon-dropoff-points',
    'spb-self-hosted:sync-shop-graphs',
    'spb-self-hosted:test-market-apis',
    'spb-self-hosted:get-ozon-shops',
    'spb-self-hosted:fetch-ozon-product',
    'spb-self-hosted:aggregate-product-insights',
    'spb-self-hosted:fetch-ozon-product-batch',
    'spb-self-hosted:get-listing-data',
    'spb-self-hosted:fetch-ozon-product-to-erp',
    'ss-erp:get-hot-config',
    'ss-erp:ozon-image-search-upload',
    'ss-erp:seller-what-to-sell-v3',
    'ss-erp:ozon-risk-control-event',
    'ss-erp:crawl-ozon-shop-catalog',
    'ss-erp:ozon-source-image-search',
    'ozon-calculator:direct-sync-seller-tariffs',
  ]);

  function union() {
    var result = new Set();
    Array.prototype.forEach.call(arguments, function (values) {
      values.forEach(function (value) { result.add(value); });
    });
    return result;
  }

  // 2026-11 修复：precision-frame-ui-register 由 runtime-message-authorization 的
  // PRECISION_FRAME.PUBLIC_UI_REGISTER 定义、由 background service-worker 的
  // authorization dispatcher 处理，但此前没有列入本文件的 KNOWN_TYPES，
  // 导致 onMessage 第一道门 isKnownRuntimeMessageType() 直接返回 false，
  // 消息被静默丢弃 → 工作台永远显示「扩展注册失败」，
  // 连带 AI 筛图 / 自带 API 生图 / 审核 / 入库全部不可用。
  var PRECISION_FRAME_TYPES = setOf([
    'ss-erp:precision-frame-ui-register',
  ]);

  // 2026-11：Ozon / 生图直连通道。
  // 这两组消息绕过 ERP，由 service worker 直接对 api-seller.ozon.ru 与
  // 用户自己的生图 Provider 发请求。目的是把「设备配对 / 草稿 revision /
  // operation 状态机」从主路径上摘掉，只保留异步审计上报。
  var DIRECT_API_TYPES = setOf([
    'ss-erp:direct-ozon-probe',
    'ss-erp:direct-ozon-post',
    'ss-erp:direct-ozon-credentials-read',
    'ss-erp:direct-ozon-credentials-write',
    'ss-erp:direct-ozon-attributes',
    'ss-erp:direct-ozon-attribute-values',
    'ss-erp:direct-image-probe',
    'ss-erp:direct-image-generate',
    'ss-erp:direct-image-provider-read',
    'ss-erp:direct-image-provider-write',
    'ss-erp:direct-publish',
    'ss-erp:direct-publish-verify',
    'ss-erp:direct-publish-build',
    'ss-erp:direct-erp-editor',
    'ss-erp:direct-ai-text',
    'ss-erp:direct-publish-step',
    // 2026-12：精铺上架通道的图片翻译（阿里云 qwen-mt-image）：提交任务、查一次任务。
    // 旧工作台不用：runtime-message-authorization.js 的 PRIVATE_PREPARATION_TYPES 里没有这两条，旧工作台发不出。
    'ss-erp:direct-image-translate',
    'ss-erp:direct-image-translate-task',
    // 2026-12：精铺上架通道对 ERP 的两条出口（设备令牌）：生成图、翻译图转存到 ERP 图床，上架结果同步到 ERP。
    // 旧工作台同样发不出：PRIVATE_PREPARATION_TYPES 里没有这两条。
    'ss-erp:direct-image-host',
    'ss-erp:direct-video-upload',
    'ss-erp:direct-erp-sync',
    'ss-erp:direct-category-keywords',
    'ss-erp:direct-category-mapping',
    'ss-erp:direct-competitor-pain-points',
    'ss-erp:direct-publish-seller-tab-fallback',
    'ss-erp:direct-ai-models',
  ]);

  // 2026-12：完整设置页（pages/settings.html）仅可读写直连密钥配置（Ozon 店铺 / 生图服务），
  // 不放行生图、翻译、上传和 ERP 同步等有业务写副作用的消息。
  var SETTINGS_DIRECT_CONFIG_TYPES = setOf([
    'ss-erp:direct-ozon-credentials-read',
    'ss-erp:direct-ozon-credentials-write',
    'ss-erp:direct-image-provider-read',
    'ss-erp:direct-image-provider-write',
  ]);

  // 2026-12：精铺通道 Service Worker 后台异步上架队列消息。
  // enqueue 仅允许嵌在 1688 商品页的精铺工作台 iframe；read / tick / action 额外放行顶层 Popup，
  // read 亦允许顶层设置页查看状态；内容脚本与任意网页一律拒绝。
  var JINGPU_UPLOAD_QUEUE_TYPES = setOf([
    'ss-erp:jingpu-upload-enqueue',
    'ss-erp:jingpu-upload-queue-read',
    'ss-erp:jingpu-upload-queue-tick',
    'ss-erp:jingpu-upload-queue-action',
  ]);
  var JINGPU_UPLOAD_QUEUE_POPUP_TYPES = setOf([
    'ss-erp:jingpu-upload-queue-read',
    'ss-erp:jingpu-upload-queue-tick',
    'ss-erp:jingpu-upload-queue-action',
  ]);

  var KNOWN_TYPES = union(
    DIRECT_API_TYPES,
    JINGPU_UPLOAD_QUEUE_TYPES,
    PRECISION_FRAME_TYPES,
    setOf(['ss-erp:product-analysis-readiness', 'ss-erp:product-analysis-analyze', 'ss-erp:product-analysis-read',
      'ss-erp:product-analysis-permission-prepare', 'ss-erp:product-analysis-permission-commit',
      'ss-erp:preparation-checkpoint-read', 'ss-erp:preparation-checkpoint-write', 'ss-erp:preparation-checkpoint-clear']),
    SETTINGS_ONLY_TYPES,
    CONFIG_IMPORT_TYPES,
    ERP_BRIDGE_TYPES,
    OFFICIAL_PAGE_TYPES,
    SOURCE_MEDIA_CONFIRM_PREPARE_TYPES,
    SOURCE_MEDIA_CONFIRM_PAGE_TYPES,
    SOURCE_MEDIA_EDITOR_OPEN_TYPES,
    SOURCE_MEDIA_EDITOR_PAGE_TYPES,
    SOURCE_PAGE_TYPES,
    SOURCE_PRODUCT_MUTATION_TYPES,
    SOURCE_AI_IMAGE_SUITE_TYPES,
    SOURCE_AI_WORKBENCH_LAUNCH_TYPES,
    OZON_PAGE_TYPES,
    GENERAL_EXTENSION_TYPES,
    SELF_HOSTED_TYPES,
  );

  function text(value) {
    return value == null ? '' : String(value).trim();
  }

  function parseSenderUrl(sender) {
    if (!sender || typeof sender !== 'object') return null;
    var value = text(sender.url || sender.documentUrl);
    if (!value) return null;
    try {
      return new URL(value);
    } catch (_error) {
      return null;
    }
  }

  function sameAuthority(left, right) {
    return left.protocol === right.protocol && left.hostname === right.hostname
      && left.port === right.port;
  }

  function senderUrlIsConsistent(sender, parsed) {
    if (sender.origin) {
      try {
        var origin = new URL(text(sender.origin));
        if (!sameAuthority(parsed, origin)) return false;
      } catch (_error) {
        return false;
      }
    }
    if (sender.tab && sender.tab.url) {
      try {
        var tabUrl = new URL(text(sender.tab.url));
        if (!sameAuthority(parsed, tabUrl)) return false;
      } catch (_error) {
        return false;
      }
    }
    return true;
  }

  function isHostOrSubdomain(hostname, base) {
    return hostname === base || hostname.endsWith('.' + base);
  }

  function isSourceProductPageUrl(url) {
    if (!url || url.protocol !== 'https:') return false;
    var hostname = url.hostname.toLowerCase();
    if (isHostOrSubdomain(hostname, '1688.com')) {
      return /^\/offer\/[^/]+\.html$/u.test(url.pathname);
    }
    if (isHostOrSubdomain(hostname, 'pinduoduo.com')
      || isHostOrSubdomain(hostname, 'yangkeduo.com')) {
      return url.pathname === '/goods.html' && Boolean(text(url.searchParams.get('goods_id')));
    }
    if (hostname === 'item.taobao.com' || hostname === 'detail.tmall.com') {
      return url.pathname === '/item.htm' && Boolean(text(url.searchParams.get('id')));
    }
    return false;
  }

  // 本机 ERP 页面只在开发版放行：源码直接加载（source，没有打包写入的默认值时也是它）和本地安装包（local）。
  // 规则同 shared/erp-adapter/device-connection-state.js 的 isAllowedDeploymentSender。
  function localErpPagesAllowed() {
    var defaults = root.SS_ERP_DEPLOYMENT_DEFAULTS;
    var target = text(defaults && defaults.target) || 'source';
    return target === 'source' || target === 'local';
  }

  function senderKind(sender, runtimeId) {
    var extensionId = text(runtimeId);
    if (!extensionId || !sender || text(sender.id) !== extensionId) return null;
    var url = parseSenderUrl(sender);
    if (!url || !senderUrlIsConsistent(sender, url)) return null;
    if (url.protocol === 'chrome-extension:' && url.hostname === extensionId) {
      if (url.pathname === '/pages/media-editor.html') return 'media_editor';
      if (url.pathname === '/pages/media-confirm.html') return 'media_confirm';
      if (url.pathname === '/pages/settings.html') return 'settings';
      if (url.pathname === '/pages/config-import.html') return 'config_import';
      return 'extension';
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    var hostname = url.hostname.toLowerCase();
    if (hostname === 'localhost' || hostname === '127.0.0.1') {
      return localErpPagesAllowed() ? 'erp' : null;
    }
    if (url.protocol === 'https:' && (
      isHostOrSubdomain(hostname, 'ss-erp.com')
      || isHostOrSubdomain(hostname, 'ss-erp.cn')
    )) return 'erp';
    if (url.protocol === 'https:' && hostname === 'globalcalculator.ozon.ru') return 'official';
    if (url.protocol === 'https:' && (
      isHostOrSubdomain(hostname, 'ozon.ru')
      || isHostOrSubdomain(hostname, 'ozon.kz')
      || isHostOrSubdomain(hostname, 'ozon.by')
      || isHostOrSubdomain(hostname, 'ozonru.cn')
      || isHostOrSubdomain(hostname, 'seller.lotmi.cn')
      || isHostOrSubdomain(hostname, 'lotmi-market.com')
    )) return 'ozon';
    if (url.protocol === 'https:' && (
      isHostOrSubdomain(hostname, '1688.com')
      || isHostOrSubdomain(hostname, 'pinduoduo.com')
      || isHostOrSubdomain(hostname, 'yangkeduo.com')
      || isHostOrSubdomain(hostname, 'taobao.com')
      || isHostOrSubdomain(hostname, 'tmall.com')
      || isHostOrSubdomain(hostname, 'goofish.com')
      || isHostOrSubdomain(hostname, 'jd.com')
      || isHostOrSubdomain(hostname, 'temu.com')
      || isHostOrSubdomain(hostname, 'aliexpress.com')
      || isHostOrSubdomain(hostname, 'wildberries.ru')
    )) return 'source';
    return null;
  }

  function isKnownRuntimeMessageType(type) {
    return KNOWN_TYPES.has(text(type));
  }

  function isAllowedRuntimeMessageSender(type, sender, runtimeId) {
    var messageType = text(type);
    // 诊断钩子已停用（保留调用点，避免再次改动 return 结构）。
    // 排查消息门禁时把它恢复成写 globalThis 的实现即可。
    var __trace = function (branch, result) { return result; };
    if (!KNOWN_TYPES.has(messageType)) return __trace('unknown-type', false);
    // 工作台 iframe 注册：与 product-analysis 相同的来源约束，
    // 旧 precision-workbench 与 product-analysis 均已在 P6b 退役，统一拒绝。
    if (PRECISION_FRAME_TYPES.has(messageType)) {
      return __trace('precision-frame', false);
    }
    if (messageType.startsWith('ss-erp:product-analysis-') || messageType.startsWith('ss-erp:preparation-checkpoint-')) {
      return __trace('product-analysis', false);
    }
    // 直连通道（Ozon / 生图 / 上架 / 翻译 / 转存 / 同步）只允许精铺通道页面（lanes/jingpu/workbench.html）
    // 嵌在来源商品页 iframe（frameId > 0）里发起；其中 4 条直连密钥配置读写消息额外放行本扩展顶层设置页（pages/settings.html）。
    if (DIRECT_API_TYPES.has(messageType)) {
      var isLaneFrame = sender?.id === runtimeId
        && sender?.url === 'chrome-extension://' + runtimeId + '/lanes/jingpu/workbench.html'
        && sender?.origin === 'chrome-extension://' + runtimeId && Number.isSafeInteger(sender?.tab?.id)
        && Number.isSafeInteger(sender?.frameId) && sender.frameId > 0 && typeof sender?.documentId === 'string' && Boolean(sender.documentId);
      var isTopSettingsConfig = SETTINGS_DIRECT_CONFIG_TYPES.has(messageType)
        && sender?.id === runtimeId
        && sender?.url === 'chrome-extension://' + runtimeId + '/pages/settings.html'
        && sender?.origin === 'chrome-extension://' + runtimeId
        && sender?.frameId === 0
        && typeof sender?.documentId === 'string' && Boolean(sender.documentId);
      return __trace('direct-api', isLaneFrame || isTopSettingsConfig);
    }
    if (JINGPU_UPLOAD_QUEUE_TYPES.has(messageType)) {
      var isQueueLaneFrame = sender?.id === runtimeId
        && sender?.url === 'chrome-extension://' + runtimeId + '/lanes/jingpu/workbench.html'
        && sender?.origin === 'chrome-extension://' + runtimeId && Number.isSafeInteger(sender?.tab?.id)
        && Number.isSafeInteger(sender?.frameId) && sender.frameId > 0 && typeof sender?.documentId === 'string' && Boolean(sender.documentId);
      var isQueuePopupTop = JINGPU_UPLOAD_QUEUE_POPUP_TYPES.has(messageType)
        && sender?.id === runtimeId
        && sender?.url === 'chrome-extension://' + runtimeId + '/pages/popup.html'
        && (!sender?.origin || sender.origin === 'chrome-extension://' + runtimeId)
        && (sender?.frameId === undefined || sender.frameId === 0);
      var isQueueSettingsRead = messageType === 'ss-erp:jingpu-upload-queue-read'
        && sender?.id === runtimeId
        && sender?.url === 'chrome-extension://' + runtimeId + '/pages/settings.html'
        && sender?.origin === 'chrome-extension://' + runtimeId
        && sender?.frameId === 0
        && typeof sender?.documentId === 'string' && Boolean(sender.documentId);
      return __trace('jingpu-upload-queue', isQueueLaneFrame || isQueuePopupTop || isQueueSettingsRead);
    }
    var kind = senderKind(sender, runtimeId);
    if (messageType.startsWith('ss-erp:source-workbench-preparation-')
      && (sender?.frameId !== 0 || typeof sender?.documentId !== 'string' || !sender.documentId)) return false;
    if (['ss-erp:source-listing-workbench-editor-save', 'ss-erp:source-listing-workbench-publish', 'ss-erp:precision-source-attestation',
      'ss-erp:source-listing-workbench-editor-copy-capability', 'ss-erp:source-listing-workbench-editor-copy-generate',
      'ss-erp:source-workbench-vision-capability', 'ss-erp:source-workbench-vision-analyze',
      'ss-erp:source-listing-workbench-editor-attribute-suggestions','ss-erp:source-listing-workbench-editor-logistics-scopes',
      'ss-erp:source-listing-workbench-editor-logistics-services','ss-erp:source-listing-workbench-editor-logistics-quote',
      'ss-erp:source-workbench-watermark-preview', 'ss-erp:source-workbench-watermark-apply', 'ss-erp:source-workbench-watermark-templates',
      'ss-erp:source-workbench-video-read', 'ss-erp:source-workbench-video-save'].includes(messageType)
      && (!sender || sender.frameId !== 0 || typeof sender.documentId !== 'string' || !sender.documentId)) return false;
    if (messageType === 'ss-erp:erp-source-image-open') return kind === 'erp';
    if (kind === 'media_editor') return SOURCE_MEDIA_EDITOR_PAGE_TYPES.has(messageType);
    if (kind === 'media_confirm') return SOURCE_MEDIA_CONFIRM_PAGE_TYPES.has(messageType);
    if (kind === 'settings') return !SOURCE_MEDIA_CONFIRM_PAGE_TYPES.has(messageType)
      && !SOURCE_MEDIA_CONFIRM_PREPARE_TYPES.has(messageType)
      && !SOURCE_MEDIA_EDITOR_OPEN_TYPES.has(messageType)
      && !SOURCE_MEDIA_EDITOR_PAGE_TYPES.has(messageType)
      && !SOURCE_PRODUCT_MUTATION_TYPES.has(messageType)
      && !SOURCE_AI_IMAGE_SUITE_TYPES.has(messageType)
      && !SOURCE_AI_WORKBENCH_LAUNCH_TYPES.has(messageType);
    if (kind === 'config_import') return CONFIG_IMPORT_TYPES.has(messageType);
    if (kind === 'extension') return !SETTINGS_ONLY_TYPES.has(messageType)
      && !SOURCE_MEDIA_CONFIRM_PAGE_TYPES.has(messageType)
      && !SOURCE_MEDIA_CONFIRM_PREPARE_TYPES.has(messageType)
      && !SOURCE_MEDIA_EDITOR_OPEN_TYPES.has(messageType)
      && !SOURCE_MEDIA_EDITOR_PAGE_TYPES.has(messageType)
      && !SOURCE_PRODUCT_MUTATION_TYPES.has(messageType)
      && !SOURCE_AI_IMAGE_SUITE_TYPES.has(messageType)
      && !SOURCE_AI_WORKBENCH_LAUNCH_TYPES.has(messageType);
    if (kind === 'erp') return ERP_BRIDGE_TYPES.has(messageType);
    if (kind === 'official') return OFFICIAL_PAGE_TYPES.has(messageType);
    if (kind === 'ozon') return OZON_PAGE_TYPES.has(messageType);
    if (kind === 'source') {
      if (SOURCE_PRODUCT_MUTATION_TYPES.has(messageType)
        || SOURCE_AI_IMAGE_SUITE_TYPES.has(messageType)
        || SOURCE_AI_WORKBENCH_LAUNCH_TYPES.has(messageType)) {
        var sourceUrl = parseSenderUrl(sender);
        return isSourceProductPageUrl(sourceUrl)
          && (!SOURCE_AI_WORKBENCH_LAUNCH_TYPES.has(messageType) || !sourceUrl.hash);
      }
      return SOURCE_PAGE_TYPES.has(messageType)
        || SOURCE_MEDIA_CONFIRM_PREPARE_TYPES.has(messageType)
        || SOURCE_MEDIA_EDITOR_OPEN_TYPES.has(messageType);
    }
    return false;
  }

  // 2026-11：职责拆分。
  // 本文件是 legacy 规则表，运行时判定入口只有一个 —— runtime-message-authorization.js。
  // 之前两个文件都写 SS_ERP_RUNTIME_MESSAGE_POLICY，后加载的覆盖前者，导致
  // 「改了 policy 却不生效」这种无痕故障（实测：direct-* 消息一直报
  // 不允许的扩展消息来源，因为真正执行的是 authorization 的版本）。
  // 现在本文件只导出 LEGACY 名字，authorization 独占 RUNTIME 名字。
  root.SS_ERP_LEGACY_MESSAGE_POLICY = Object.freeze({
    isAllowedRuntimeMessageSender: isAllowedRuntimeMessageSender,
    isKnownRuntimeMessageType: isKnownRuntimeMessageType,
  });
}(typeof globalThis !== 'undefined' ? globalThis : self));
