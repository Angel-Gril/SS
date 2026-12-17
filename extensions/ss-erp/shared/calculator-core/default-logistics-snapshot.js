(function (root) {
  'use strict';

  var DEFAULT_TARIFF_SERVICES = [
    {
      id: 'ozon-std-extra-small',
      displayName: 'Ozon Partner · Extra Small（轻小件 1-500g）',
      carrierName: 'Ozon Partner 跨境',
      deliveryPromise: '14-22 天',
      weightRangeG: [1, 500],
      priceRangeCNY: [0, 135],
      maxDimsCm: [60, 40, 30],
      longestSideCm: 60,
      battery: 'disallowed',
      chargeMode: 'actual',
      pricing: { type: 'linear', baseFee: 5.5, stepSize: 50, stepFee: 1.65, minBillableUnits: 50 },
    },
    {
      id: 'ozon-std-budget',
      displayName: 'Ozon Partner · Budget（经济小包 1-2000g）',
      carrierName: 'Ozon Partner 跨境',
      deliveryPromise: '16-26 天',
      weightRangeG: [1, 2000],
      priceRangeCNY: [0, 450],
      maxDimsCm: [60, 45, 45],
      longestSideCm: 60,
      battery: 'any',
      chargeMode: 'actual',
      pricing: { type: 'linear', baseFee: 8.5, stepSize: 100, stepFee: 3.1, minBillableUnits: 100 },
    },
    {
      id: 'ozon-std-small',
      displayName: 'Ozon Partner · Standard Small（标准小件 1-2000g）',
      carrierName: 'Ozon Partner 跨境',
      deliveryPromise: '10-18 天',
      weightRangeG: [1, 2000],
      priceRangeCNY: [0, 1500],
      maxDimsCm: [60, 50, 50],
      longestSideCm: 60,
      battery: 'any',
      chargeMode: 'actual',
      pricing: { type: 'linear', baseFee: 12.0, stepSize: 100, stepFee: 3.9, minBillableUnits: 100 },
    },
    {
      id: 'ozon-std-big',
      displayName: 'Ozon Partner · Standard Big（标准大件 501-25000g）',
      carrierName: 'Ozon Partner 跨境',
      deliveryPromise: '12-22 天',
      weightRangeG: [501, 25000],
      priceRangeCNY: [0, 20000],
      maxDimsCm: [150, 80, 80],
      longestSideCm: 150,
      battery: 'any',
      chargeMode: 'max_actual_volume',
      volumetricDivisor: 12000,
      pricing: { type: 'linear', baseFee: 22.0, stepSize: 100, stepFee: 3.6, minBillableUnits: 500 },
    },
    {
      id: 'ozon-std-premium-small',
      displayName: 'Ozon Partner · Express Small（快件小包 1-2000g）',
      carrierName: 'Ozon Partner 跨境',
      deliveryPromise: '7-13 天',
      weightRangeG: [1, 2000],
      priceRangeCNY: [0, 5000],
      maxDimsCm: [60, 50, 50],
      longestSideCm: 60,
      battery: 'any',
      chargeMode: 'actual',
      pricing: { type: 'linear', baseFee: 18.0, stepSize: 100, stepFee: 5.2, minBillableUnits: 100 },
    },
    {
      id: 'ozon-std-premium-big',
      displayName: 'Ozon Partner · Express Big（快件大件 501-25000g）',
      carrierName: 'Ozon Partner 跨境',
      deliveryPromise: '8-15 天',
      weightRangeG: [501, 25000],
      priceRangeCNY: [0, 20000],
      maxDimsCm: [150, 80, 80],
      longestSideCm: 150,
      battery: 'any',
      chargeMode: 'max_actual_volume',
      volumetricDivisor: 12000,
      pricing: { type: 'linear', baseFee: 32.0, stepSize: 100, stepFee: 4.8, minBillableUnits: 500 },
    },
  ];

  var HARD_BLOCKED_STATES = {
    revoked: true,
    expired: true,
    upgrade_required: true,
    authorization_expired: true,
  };

  function buildDefaultSnapshot(tariffsPayload) {
    var payload = tariffsPayload && typeof tariffsPayload === 'object' ? tariffsPayload : null;
    var rawServices = payload && Array.isArray(payload.services) && payload.services.length
      ? payload.services
      : DEFAULT_TARIFF_SERVICES;
    var sourceTag = payload && Array.isArray(payload.services) && payload.services.length
      ? 'hot_config'
      : 'builtin_default';
    var sourceLabel = String(
      (payload && payload.sourceLabel)
      || (sourceTag === 'hot_config' ? 'ERP 云端 Ozon 跨境标准运费表' : '内置 Ozon 跨境参考运费表'),
    );
    var updatedAt = String((payload && payload.updatedAt) || '2026-12-18T00:00:00.000Z');

    var catalogServices = [];
    var ruleServices = [];
    var selectedServiceIds = [];

    rawServices.forEach(function (item, idx) {
      if (!item || typeof item !== 'object') return;
      var id = String(item.id || item.serviceId || ('ozon-std-' + idx)).trim();
      var displayName = String(item.displayName || item.name || id).trim();
      var carrierName = String(item.carrierName || 'Ozon Partner 跨境').trim();
      if (!id || !displayName) return;

      selectedServiceIds.push(id);
      catalogServices.push({
        id: id,
        carrierId: String(item.providerId || item.carrierId || ('std-' + idx)),
        providerId: String(item.providerId || item.carrierId || ('std-' + idx)),
        templateId: id,
        carrierName: carrierName,
        serviceName: displayName,
        displayName: displayName,
        deliveryMode: 'pickup',
        batteryMode: item.battery === 'disallowed' ? 'disallowed' : 'any',
        tags: [sourceTag === 'hot_config' ? '云端标准表' : '官方参考'],
        priority: Number(item.priority) || (idx + 1) * 10,
        note: String(item.deliveryPromise || ''),
      });
      ruleServices.push({
        ruleId: 'rule-' + id,
        serviceId: id,
        providerId: String(item.providerId || item.carrierId || ('std-' + idx)),
        displayName: displayName,
        carrierName: carrierName,
        priority: Number(item.priority) || (idx + 1) * 10,
        deliveryPromise: String(item.deliveryPromise || ''),
        conditionNote: sourceLabel,
        conditions: {
          weightRangeG: Array.isArray(item.weightRangeG) && item.weightRangeG.length === 2 ? item.weightRangeG : [1, 25000],
          priceRangeCNY: Array.isArray(item.priceRangeCNY) && item.priceRangeCNY.length === 2 ? item.priceRangeCNY : [0, 0],
          priceRangeRUB: Array.isArray(item.priceRangeRUB) && item.priceRangeRUB.length === 2 ? item.priceRangeRUB : [0, 0],
          maxDimsCm: Array.isArray(item.maxDimsCm) && item.maxDimsCm.length === 3 ? item.maxDimsCm : [150, 80, 80],
          longestSideCm: Number(item.longestSideCm) || 0,
          battery: String(item.battery || 'any'),
          chargeMode: String(item.chargeMode || 'actual'),
          volumetricDivisor: Number(item.volumetricDivisor) || 12000,
        },
        pricing: item.pricing && typeof item.pricing === 'object'
          ? item.pricing
          : { type: 'linear', baseFee: 12, stepSize: 100, stepFee: 3.9, minBillableUnits: 100 },
      });
    });

    return {
      schemaVersion: 'ozon-calculator/config-v1',
      generatedAt: updatedAt,
      source: sourceTag,
      isReferenceFallback: true,
      fallbackSourceLabel: sourceLabel,
      userConfig: {
        selectedServiceIds: selectedServiceIds,
        resolutionMode: 'lowest_cost',
        updatedAt: updatedAt,
      },
      formState: {
        fxRate: 0.08,
        commissionPct: 12,
        commissionScheme: 'rfbs',
        autoCommissionSync: true,
        autoFxSync: true,
        hasBattery: false,
        packingFee: 0,
        customFees: [],
      },
      catalogSnapshot: {
        metadata: {
          source: sourceTag,
          sourceLabel: sourceLabel,
          syncedAt: updatedAt,
          status: 'reference',
          note: '免手抓 HAR 开箱参考运费；点「一键同步卖家运费」可替换为店铺实时模板。',
        },
        services: catalogServices,
      },
      ruleSnapshot: {
        metadata: {
          source: sourceTag,
          sourceLabel: sourceLabel,
          syncedAt: updatedAt,
          status: 'reference',
          note: '',
        },
        services: ruleServices,
      },
    };
  }

  function hasValidSelectedServices(snapshot) {
    return Boolean(
      snapshot
      && snapshot.userConfig
      && Array.isArray(snapshot.userConfig.selectedServiceIds)
      && snapshot.userConfig.selectedServiceIds.length > 0,
    );
  }

  function resolveEffectiveSnapshot(params) {
    var input = params && typeof params === 'object' ? params : {};
    var status = input.logisticsStatus || null;
    var stateCode = String((status && status.state) || '').trim();
    if (HARD_BLOCKED_STATES[stateCode]) {
      return {
        snapshot: input.snapshot || null,
        logisticsStatus: status,
        usedFallback: false,
        blocked: true,
      };
    }
    if (hasValidSelectedServices(input.snapshot)) {
      return {
        snapshot: input.snapshot,
        logisticsStatus: status,
        usedFallback: false,
        blocked: false,
      };
    }
    var hotTariffs = input.hotConfig && input.hotConfig.logisticsTariffs ? input.hotConfig.logisticsTariffs : null;
    var fallbackSnapshot = buildDefaultSnapshot(hotTariffs);
    return {
      snapshot: fallbackSnapshot,
      logisticsStatus: {
        state: fallbackSnapshot.source,
        source: fallbackSnapshot.source,
        quoteAllowed: true,
        sourceLabel: fallbackSnapshot.fallbackSourceLabel,
      },
      usedFallback: true,
      blocked: false,
    };
  }

  root.OZON_CALC_DEFAULT_LOGISTICS = {
    DEFAULT_TARIFF_SERVICES: DEFAULT_TARIFF_SERVICES,
    buildDefaultSnapshot: buildDefaultSnapshot,
    resolveEffectiveSnapshot: resolveEffectiveSnapshot,
  };
}(typeof window !== 'undefined' ? window : globalThis));
