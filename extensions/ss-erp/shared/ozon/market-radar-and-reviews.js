// M13-4：1688 一键「Ozon 市场容量雷达」汇总算法 + 竞品中差评痛点提炼（反向信任背书约束）

export function summarizeOzonMarketRadar({
  items = [],
  sourceCostCny = 0,
  fxRate = 0.08,
  commissionPct = 15,
  shippingCny = 18,
} = {}) {
  const list = Array.isArray(items) ? items.filter((x) => x && typeof x === 'object') : [];
  const pricesRub = list.map((x) => Number(x.priceRub ?? x.price ?? 0)).filter((n) => Number.isFinite(n) && n > 0);
  const sales = list.map((x) => Number(x.soldCount ?? x.monthlySales ?? 0)).filter((n) => Number.isFinite(n) && n >= 0);
  const returns = list.map((x) => Number(x.returnRatePct ?? x.returnCancelRate ?? NaN)).filter((n) => Number.isFinite(n) && n >= 0 && n <= 100);

  const avgPriceRub = pricesRub.length ? Math.round(pricesRub.reduce((a, b) => a + b, 0) / pricesRub.length) : 0;
  const minPriceRub = pricesRub.length ? Math.round(Math.min(...pricesRub)) : 0;
  const maxPriceRub = pricesRub.length ? Math.round(Math.max(...pricesRub)) : 0;
  const rate = Number(fxRate) > 0 ? Number(fxRate) : 0.08;
  const avgPriceCny = Number((avgPriceRub * rate).toFixed(2));
  const commRate = Math.min(0.6, Math.max(0, Number(commissionPct) / 100));
  const cost = Math.max(0, Number(sourceCostCny) || 0);
  const ship = Math.max(0, Number(shippingCny) || 0);
  const estimatedNetProfitCny = avgPriceCny > 0
    ? Number((avgPriceCny * (1 - commRate) - cost - ship).toFixed(2))
    : 0;
  const estimatedMarginPct = avgPriceCny > 0
    ? Number(((estimatedNetProfitCny / avgPriceCny) * 100).toFixed(1))
    : 0;

  const maxMonthlySales = sales.length ? Math.max(...sales) : 0;
  const avgMonthlySales = sales.length ? Math.round(sales.reduce((a, b) => a + b, 0) / sales.length) : 0;
  const avgReturnRatePct = returns.length ? Number((returns.reduce((a, b) => a + b, 0) / returns.length).toFixed(1)) : null;

  let verdict = 'CAUTION';
  let reason = '市场数据偏少或利润中等，建议核对重量运费后再决定是否生图';
  if (avgPriceCny > 0 && (estimatedNetProfitCny <= 0 || (avgReturnRatePct !== null && avgReturnRatePct >= 25))) {
    verdict = 'SKIP';
    reason = estimatedNetProfitCny <= 0
      ? `按同款均价折算约 ¥${avgPriceCny}，扣除佣金与运费后预计亏损 ¥${Math.abs(estimatedNetProfitCny)}，不建议直接投入生图`
      : `同款平均退货率高达 ${avgReturnRatePct}%，售后损耗偏高，建议慎重避开`;
  } else if (estimatedNetProfitCny >= 15 && estimatedMarginPct >= 18 && (avgReturnRatePct === null || avgReturnRatePct < 15)) {
    verdict = 'RECOMMEND';
    reason = `同款均价 ${avgPriceRub} ₽（≈¥${avgPriceCny}），预估单件净利 ¥${estimatedNetProfitCny}（净利率 ${estimatedMarginPct}%），值得精铺上架`;
  }

  return {
    competitorCount: list.length,
    avgPriceRub,
    minPriceRub,
    maxPriceRub,
    avgPriceCny,
    maxMonthlySales,
    avgMonthlySales,
    avgReturnRatePct,
    estimatedNetProfitCny,
    estimatedMarginPct,
    verdict,
    reason,
  };
}

const PAIN_BUCKETS = Object.freeze([
  {
    bucket: 'sizing',
    re: /(?:маломер|большемер|не\s+подош[её]л\s+размер|размер\s+не\s+соответств|узк|коротк|тесн)/iu,
    zhSummary: '尺码偏码/不合身',
    ruTrustConstraint: 'Укажи точное соответствие российской размерной сетке и порекомендуй ориентироваться на таблицу размеров перед заказом.',
  },
  {
    bucket: 'packaging',
    re: /(?:упаковк|мят[аоы]|порван|поврежд|разбит|сломан\s+при\s+доставк|не\s+хватает|недокомплект)/iu,
    zhSummary: '包装压损或少配件',
    ruTrustConstraint: 'Подчеркни аккуратную защитную упаковку и проверку комплектации перед отправкой.',
  },
  {
    bucket: 'fabric',
    re: /(?:просвечива|тонк(?:ая|ий)|нитк|линя|катышк|синтетик|швы\s+крив)/iu,
    zhSummary: '面料偏薄/线头/起球',
    ruTrustConstraint: 'Отметь плотность ткани, аккуратные ровные швы и рекомендации по бережной стирке (без выдуманных свойств).',
  },
  {
    bucket: 'smell',
    re: /(?:запах|пахн|воня)/iu,
    zhSummary: '开箱异味',
    ruTrustConstraint: 'Упомяни комфортный в использовании материал без резкого постороннего запаха.',
  },
  {
    bucket: 'color_diff',
    re: /(?:цвет\s+не\s+соответств|отличается\s+от\s+фото|другой\s+оттенок)/iu,
    zhSummary: '实物色差',
    ruTrustConstraint: 'Уточни аккуратную передачу оттенка с учетом возможной цветопередачи экрана.',
  },
  {
    bucket: 'durability',
    re: /(?:сломалс|молния|застежк|замок|хлипк|отвалил|треснул)/iu,
    zhSummary: '做工/拉链/扣件易损',
    ruTrustConstraint: 'Опиши надежность конструкции и аккуратную фиксацию фурнитуры на основе фактических деталей товара.',
  },
  {
    bucket: 'leakage',
    re: /(?:протека|не\s+держит\s+воду|крышк[аи]\s+не\s+закрыва|подтека)/iu,
    zhSummary: '密封漏水',
    ruTrustConstraint: 'Отметь плотное прилегание крышки и удобство повседневного использования.',
  },
  {
    bucket: 'instructions',
    re: /(?:инструкци|нет\s+батаре|непонятно\s+как\s+пользовать)/iu,
    zhSummary: '缺使用说明/配件提示',
    ruTrustConstraint: 'Кратко и понятно распиши порядок использования и точную комплектацию товара.',
  },
]);

function collectReviewObjects(input) {
  if (Array.isArray(input)) return input;
  if (!input || typeof input !== 'object') return [];
  const out = [];
  for (const [key, raw] of Object.entries(input)) {
    if (!/review/i.test(key)) continue;
    let parsed = raw;
    if (typeof raw === 'string') {
      try { parsed = JSON.parse(raw); } catch { continue; }
    }
    const list = parsed?.reviews || parsed?.items || [];
    for (const r of Array.isArray(list) ? list : []) {
      const score = Number(r?.content?.score ?? r?.score ?? r?.rating ?? 5);
      const comment = [r?.content?.comment, r?.content?.disadvantages, r?.text, r?.comment].filter(Boolean).join(' ');
      if (comment) out.push({ score, text: comment });
    }
  }
  return out;
}

export function extractReviewPainPoints(widgetStatesOrReviews, maxPoints = 5) {
  const reviews = collectReviewObjects(widgetStatesOrReviews);
  const negatives = reviews.filter((r) => {
    const score = Number(r?.score ?? r?.rating ?? 3);
    return Number.isFinite(score) && score <= 3 && String(r?.text || r?.comment || '').trim().length >= 4;
  });

  const counts = new Map();
  for (const rev of negatives) {
    const body = String(rev.text || rev.comment || '');
    for (const rule of PAIN_BUCKETS) {
      if (rule.re.test(body)) {
        counts.set(rule.bucket, (counts.get(rule.bucket) || 0) + 1);
      }
    }
  }

  const painPoints = PAIN_BUCKETS
    .filter((b) => counts.has(b.bucket))
    .map((b) => ({
      bucket: b.bucket,
      count: counts.get(b.bucket),
      zhSummary: b.zhSummary,
      ruTrustConstraint: b.ruTrustConstraint,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, maxPoints);

  const promptBlock = painPoints.length
    ? 'Учти частые сомнения покупателей по отзывам конкурентов и сними их фактами (без выдуманных обещаний):\n'
      + painPoints.map((p, i) => `${i + 1}. ${p.ruTrustConstraint}`).join('\n')
    : '';

  return { painPoints, promptBlock, negativeReviewCount: negatives.length };
}
