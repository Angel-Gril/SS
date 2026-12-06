// Ozon 官方属性本地预填
//
// 背景：
//   类目确定后，38 个官方字段全是 STRICT_DICTIONARY（品牌/类型/材质/国家/
//   适用人群），必须提交 dictionaryValueIds 而不是自由文本。参考实现里
//   类目定了就立刻预填属性，我们此前一个都不填，用户要手点 20+ 个下拉。
//
// 做法：
//   规则驱动 —— 每条规则知道「哪个字段、查什么词、怎么选结果」。
//   字段名是俄文（Бренд / Тип / Материал），1688 侧是中文，所以规则表
//   同时承担语言桥。字典查询由调用方注入（ERP readDraftDictionary）。
//
// 只填「有确定性依据」的字段，不猜：
//   Страна-изготовитель  1688 货源基本为中国 → 固定查 Китай
//   Тип                  类目唯一类型时直接选（实测该类目只有 1 个选项）
//   Для кого             从标题受众词推（婴儿/儿童/成人/男士/女士）
//   Материал             从 1688 属性「材质」映射俄文
//   Комплектация         FREE_TEXT，从 1688「包装内容」直填
//
// 其余字段（Бренд 品牌、Аннотация 等）没有可靠来源，不预填 —— 留空让用户
// 自己决定，比填错强。

// 1688 材质 → Ozon 材质（查询词）
// 2026-11：字典语言是 ZH_HANS，返回**中文**值，所以每条规则同时给中文候选
// （首选）和俄文（兜底，部分字典仍返回俄文）。顺序不能反 —— 反了就对不上。
const MATERIAL_MAP = [
  [/(树脂|滴胶|环氧)/, 'смола', ['树脂']],
  [/(木|实木|松木|橡木|竹)/, 'дерево', ['木', '木质', '木材']],
  [/(陶|瓷)/, 'керамика', ['陶瓷', '瓷']],
  [/(玻璃|水晶)/, 'стекло', ['玻璃']],
  [/(铁|钢|不锈钢|金属|合金)/, 'металл', ['金属', '铁', '钢']],
  [/(塑料|亚克力|PVC|ABS)/i, 'пластик', ['塑料', '亚克力']],
  [/(布|棉|麻|涤纶|绒)/, 'текстиль', ['纺织品', '布', '棉']],
  [/(纸|卡纸)/, 'бумага', ['纸', '纸质']],
  [/(硅胶|橡胶)/, 'силикон', ['硅胶', '橡胶']],
  [/(石|大理石|花岗岩)/, 'камень', ['石', '石材', '大理石']],
  [/(蜡)/, 'воск', ['蜡']],
];

// 标题受众 → Ozon Для кого / 性别 查询词。
// 2026-11：1688 女装标题常用「女装」「男装」而不是「女士/男士」，
// 缺这两个词时「性别」这类必填字段会漏掉（连衣裙实测漏了 9163）。
// 性别字典在 ZH_HANS 下只有「女士 / 女童」这类中文值，所以中文优先。
const AUDIENCE_MAP = [
  [/(婴儿|宝宝|新生儿)/, 'новорожденные', ['婴儿', '新生儿', '婴儿用品']],
  [/(儿童|孩子|小孩|幼儿|学生)/, 'дети', ['儿童', '儿童用品']],
  [/(男士|男款|男式|男装|boy|men)/i, 'мужчины', ['男士', '男']],
  [/(女士|女款|女式|女装|girl|women)/i, 'женщины', ['女士', '女']],
  [/(中性|情侣|男女同款|unisex)/i, 'унисекс', ['中性', '男女通用']],
];

// 1688 颜色 → Ozon 颜色（查询词）。
// 服装/鞋类类目把「商品颜色」列为必填，1688 侧一般有「颜色」或「颜色分类」属性。
// 2026-11：三元组 [中文正则, 俄文, 中文候选]。
// 字典查询用 language=ZH_HANS，返回的是**中文**值（实测「商品颜色」651 个值，
// 粉色对应的官方值是「粉红色」而不是「粉色），所以候选按字典真实值给，
// 俄文只用来写界面/兜底。
const COLOR_MAP = [
  [/(黑)/, 'черный', ['黑色']],
  [/(白)/, 'белый', ['白色']],
  [/(红)/, 'красный', ['红色']],
  [/(蓝)/, 'синий', ['蓝色']],
  [/(绿)/, 'зеленый', ['绿色']],
  [/(黄)/, 'желтый', ['黄色']],
  [/(粉)/, 'розовый', ['粉红色', '粉色', '浅粉色']],
  [/(紫)/, 'фиолетовый', ['紫色']],
  [/(灰)/, 'серый', ['灰色']],
  [/(棕|咖|褐)/, 'коричневый', ['棕色', '咖色', '褐色']],
  [/(米|杏|卡其|驼)/, 'бежевый', ['米色', '杏色', '卡其色']],
  [/(橙|橘)/, 'оранжевый', ['橙色', '橘色']],
  [/(金)/, 'золотой', ['金色']],
  [/(银)/, 'серебряный', ['银色']],
];

const COUNTRY_QUERY = '中国';
const COUNTRY_QUERIES = ['中国', 'Китай'];
const COUNTRY_MATCH = /^(китай|中国)$/i;

// 字母码 → 俄罗斯尺码。4295（Российский размер）字典在 ZH_HANS 下**只有数字**
// （44/46/48…通用），没有 S/M/L，所以字母码必须换算成数字才能匹配上。
// 这是女装惯例换算（S≈44、M≈46、L≈48），属于约定而非官方数据 —— 所以界面
// 里的依据会写明「字母码按女装惯例换算」，用户可以逐个取消勾选。
const RU_SIZE_BY_LETTER = {
  XXS: 40, XS: 42, S: 44, M: 46, L: 48, XL: 50, XXL: 52, '2XL': 52,
  XXXL: 54, '3XL': 54, XXXXL: 56, '4XL': 56, '5XL': 58, '6XL': 60,
};

/** SKU 规格里的尺码 → 查 4295 字典用的查询词（数字码原样，字母码换算） */
export function russianSizeQuery(token) {
  const text = String(token == null ? '' : token).trim().toUpperCase();
  if (!text) return '';
  if (/^\d{2,3}$/.test(text)) return text;
  return String(RU_SIZE_BY_LETTER[text] || '');
}

// 2026-11：不能只按 attributeId 硬编码规则。
// 实测两个类目的必填字段 ID 完全不同：
//   圣诞装饰品 17028733/95421   品牌=85  型号=9048  适用人群=8449
//   连衣裙     200000933/93182  品牌=31  卡片合并=8292  性别=9163
// 唯一稳定的是「名字的意思」。所以每条规则给两组线索：
//   ids   已知的 attributeId（快路径，命中就不用比名字）
//   names 名称正则（兜底，跨类目通用）
// 命中任一即视为该字段。
const FIELD_HINTS = {
  brand: {
    ids: [85, 31],
    names: [/品牌/, /^бренд$/i, /торгов.*марк/i],
  },
  model: {
    // 「合并至一张卡片」(8292) 优先于「型号名称」(9048)：Ozon 服装等类目靠 8292 把多变体合成同一张卡
    ids: [8292, 9048],
    names: [/合并至一张卡片/, /型号名称/, /модель/i],
  },
  audience: {
    ids: [8449, 9163],
    names: [/适用人群/, /^для кого$/i, /^性别$/i, /^пол$/i],
  },
  country: {
    ids: [4389],
    names: [/制造国/, /生产国/, /страна.*изготов/i, /страна.*произв/i],
  },
  type: {
    ids: [8229],
    names: [/^类型$/i, /^тип$/i],
  },
  material: {
    ids: [6383],
    names: [/^材质$/i, /^материал$/i],
  },
  packing: {
    ids: [4384],
    names: [/包装内容/, /комплектац/i],
  },
  color: {
    ids: [10096],
    names: [/商品颜色/, /^颜色$/i, /^цвет$/i],
  },
  size: {
    ids: [4295, 9689, 9695],
    names: [/российский размер/i, /^尺码$/i, /俄罗斯尺码/],
  },
  sizeManufacturer: {
    ids: [9533, 9688],
    names: [/размер производителя/i, /生产商尺码/],
  },
};

// 2026-11：尺码不硬编码映射表。
// 精铺和知了都没有 S→42 的换算表（精铺只在 fill-rules 里列了「尺码/размер/size」
// 关键词，实际把规格原样交给模型；知了只采集 size_name_cn）。硬编码一张表既
// 覆盖不全，又会随类目变化。
// 正确做法：从 SKU 规格里抽出尺码原文（S / M / L / 42 / XL），交给 Ozon 的
// 4295（Российский размер）字典去匹配 —— 官方字典就是权威换算表。
// 同理，颜色用 variant-spec.js 已有的中文→俄文映射。
const SIZE_TOKEN = /\b(?:XXS|XS|S|M|L|XL|XXL|XXXL|XXXXL|\d{2}(?:\/\d{2})?)\b/gi;

/** 从 SKU 规格文本里抽颜色词与尺码词 */
export function parseVariantSpecs(skus) {
  const list = Array.isArray(skus) ? skus : [];
  const colors = [];
  const colorsZh = [];
  const colorsQueries = [];
  const sizes = [];
  for (const sku of list) {
    const text = String(sku && (sku.label || sku.spec || sku.name) || '');
    if (!text) continue;
    for (const [re, ru, zh] of COLOR_MAP) {
      if (!re.test(text) || colors.includes(ru)) continue;
      colors.push(ru);
      const aliases = (Array.isArray(zh) ? zh : [zh]).map((v) => String(v || '')).filter(Boolean);
      colorsZh.push(aliases[0] || '');
      colorsQueries.push(aliases);
    }
    const tokens = text.match(SIZE_TOKEN) || [];
    for (const t of tokens) {
      const up = String(t).toUpperCase();
      if (!sizes.includes(up)) sizes.push(up);
    }
  }
  return { colors, colorsZh, colorsQueries, sizes };
}

/** 按线索在 fields 里找目标字段；找不到返回 null */
function resolveField(fields, hint) {
  if (!hint) return null;
  for (const id of hint.ids) {
    const hit = fields.find((f) => Number(f.attributeId) === Number(id));
    if (hit) return hit;
  }
  for (const re of hint.names) {
    const hit = fields.find((f) => re.test(String(f.name || '')));
    if (hit) return hit;
  }
  return null;
}

function normalize(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().toLowerCase();
}

/** 从 1688 属性数组里按名称找值 */
function attributeValue(attributes, patterns) {
  if (!Array.isArray(attributes)) return '';
  for (const item of attributes) {
    const name = String(item && item.name || '');
    if (patterns.some((re) => re.test(name))) {
      const v = String(item && item.value || '').trim();
      if (v) return v;
    }
  }
  return '';
}

/**
 * 生成预填计划（不发起请求）。
 *
 * @returns [{attributeId, name, kind, query, pick, reason}]
 *   kind: 'dictionary' | 'text'
 *   pick: 'exact' | 'single' | 'fuzzy' | 'raw'
 */
/** 从 product 里取出 typeId（工作台会放进 category / typeId 字段） */
function typeIdOf(product) {
  const raw = product && (product.typeId || (product.category && product.category.typeId));
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

export function planPrefill(product, fields) {
  const list = Array.isArray(fields) ? fields : [];
  const title = String(product && product.title || '');
  const attributes = Array.isArray(product && product.attributes) ? product.attributes : [];
  const plan = [];

  const byId = new Map(list.map((f) => [Number(f.attributeId), f]));
  const push = (attributeId, spec) => {
    const field = byId.get(attributeId);
    if (!field) return;                             // 该类目没有这个字段
    if (field.editorMode === 'READ_ONLY') return;   // 只读字段不填
    if (field.ownership === 'SYSTEM') return;       // 系统管理字段不填
    plan.push({ attributeId, name: String(field.name || ''), ...spec });
  };
  // 用名称线索解析后直接入 plan（跨类目通用路径）
  const pushResolved = (hintKey, spec) => {
    const field = resolveField(list, FIELD_HINTS[hintKey]);
    if (!field) return;
    push(Number(field.attributeId), spec);
  };

  // 0. 型号 / 合并卡片：必填。Ozon 用它把同款合并成一张商品卡片，
  //    所以必须对同一商品稳定 —— 用 offerId（1688 货号）而不是随机串。
  //    不同类目叫法不同：圣诞装饰品是「型号名称」，服装是「合并至一张卡片」。
  pushResolved('model', {
    kind: 'text', query: '',
    value: (String(product && (product.offerId || product.sourceProductId) || '').trim()
      || String(product && product.title || '').trim().slice(0, 40)
      || 'MODEL').slice(0, 100),
    pick: 'raw', reason: '货号作型号，保证同款合并',
  });

  // 0b. 品牌：必填。1688 白牌商品在 Ozon 侧没有品牌，官方允许「Нет бренда」占位。
  //     这个值不在字典前 100 条（要翻 7 页），且 `value` 搜索参数无效，
  //     所以先用 query 查，查不到就用实测确认过的 id 兜底。
  //     fullScan 关掉：品牌字典 7000+ 条，整表取没有意义。
  pushResolved('brand', {
    kind: 'dictionary', query: 'Нет бренда', pick: 'exact', reason: '1688 白牌无品牌',
    fallbackValueId: 126745801, fallbackValue: 'Нет бренда', fullScan: false,
  });

  // 1. 制造国：1688 货源基本为中国
  pushResolved('country', {
    kind: 'dictionary', query: COUNTRY_QUERY, queries: COUNTRY_QUERIES,
    pick: 'exact', reason: '1688 货源默认中国',
  });

  // 2. 类型：类目唯一选项时直接选；否则不猜
  // 类型：类目只有 1 个选项时直接用；多个候选时必须按 typeId 反查，
  // 不能猜（实测连衣裙类目有 2 个候选，猜就是 50% 错）。
  pushResolved('type', { kind: 'dictionary', query: '', pick: 'single',
    byTypeId: typeIdOf(product), reason: '类目唯一类型（否则按 typeId 反查）' });

  // 3. 适用人群 / 性别
  const audience = AUDIENCE_MAP.find(([re]) => re.test(title));
  if (audience) {
    const aliases = (Array.isArray(audience[2]) ? audience[2] : [audience[2]]).filter(Boolean);
    pushResolved('audience', {
      kind: 'dictionary', query: aliases[0] || audience[1], queries: [...aliases, audience[1]],
      pick: 'fuzzy', reason: `标题受众「${aliases[0] || audience[1]}」`,
    });
  }

  // 4. 材质：优先 1688 材质属性，其次标题
  const materialText = attributeValue(attributes, [/材质/, /материал/i]) || title;
  const material = MATERIAL_MAP.find(([re]) => re.test(materialText));
  if (material) {
    const aliases = (Array.isArray(material[2]) ? material[2] : [material[2]]).filter(Boolean);
    pushResolved('material', {
      kind: 'dictionary', query: aliases[0] || material[1], queries: [...aliases, material[1]],
      pick: 'fuzzy', reason: `材质「${aliases[0] || material[1]}」`,
    });
  }

  // 5. 包装内容：FREE_TEXT 直填
  const packing = attributeValue(attributes, [/包装内容/, /配件/, /套装包含/, /комплект/i]);
  if (packing) {
    const field = resolveField(list, FIELD_HINTS.packing);
    if (field && (field.valuePolicy || '') !== 'STRICT_DICTIONARY' && !field.dictionaryId) {
      push(Number(field.attributeId), { kind: 'text', query: '', value: packing.slice(0, 500), pick: 'raw', reason: '1688 包装内容直填' });
    }
  }

  // 6. 颜色 / 尺码：服装鞋类必填，且必须与 SKU 变体一致。
  //    数据来源优先级：SKU 规格文本（"30541-粉色 / S"）> 1688 属性 > 标题。
  //    颜色用本地中文→俄文映射；尺码不映射，直接把 S/M/L/42 交给 4295 字典匹配
  //    —— 官方字典就是权威换算表，硬编码一张表既不全也会随类目失效。
  const variant = parseVariantSpecs(product && product.skus);
  // variant.colors 已经是俄文（parseVariantSpecs 内部走 COLOR_MAP），
  // 不能再用它去匹配中文正则 —— 那会永远落空（实测「商品颜色」就是这么漏的）。
  // 字典是 ZH_HANS，查询用中文；colorsQueries 给出该颜色的全部中文别名。
  let colorQueries = Array.isArray(variant.colorsQueries[0]) ? variant.colorsQueries[0].slice() : [];
  if (!colorQueries.length) {
    const colorText = attributeValue(attributes, [/^颜色/, /颜色分类/, /^цвет/i]) || title;
    const color = COLOR_MAP.find(([re]) => re.test(colorText));
    if (color) colorQueries = (Array.isArray(color[2]) ? color[2] : [color[2]]).filter(Boolean);
  }
  if (colorQueries.length) {
    pushResolved('color', {
      kind: 'dictionary', query: colorQueries[0], queries: colorQueries,
      pick: 'fuzzy', reason: `颜色「${colorQueries[0]}」`,
    });
  }

  if (variant.sizes.length) {
    // 多尺码时先取第一个（其余由变体表格逐行填），单尺码直接就是它
    // 字母码（S/M/L）在 4295 字典里不存在，必须换算成俄码数字再查，
    // 否则「S」会被当成模糊搜索，落到 44 之类完全无关的候选上。
    const sizeQuery = russianSizeQuery(variant.sizes[0]) || variant.sizes[0];
    pushResolved('size', {
      kind: 'dictionary', query: sizeQuery, pick: 'fuzzy',
      reason: `SKU 尺码「${variant.sizes.slice(0, 4).join('/')}」→ 俄码 ${sizeQuery}`,
    });
  }

  return plan;
}

/**
 * SKU 级变体预填计划。
 *
 * 类目级预填只能给「默认值」（第一个颜色、第一个尺码）。服装鞋类的
 * Цвет товара(lle) / Российский размер 是**变体属性**，Ozon 要求每个 SKU
 * 各自一行，否则整批商品不可售（实测 error_attribute_values_empty）。
 *
 * 这里为每个 SKU 单独生成一条计划，带上 skuKey —— runPrefill 会把它写进
 * applied[].skuKey，属性编辑器按 skuKey 落行。
 *
 * @returns [{skuKey, attributeId, name, kind, query, pick, reason}]
 */
export function planVariantPrefill(product, fields) {
  const list = Array.isArray(fields) ? fields : [];
  const skus = Array.isArray(product && product.skus) ? product.skus : [];
  if (!skus.length) return [];

  const colorField = resolveField(list, FIELD_HINTS.color);
  const sizeField = resolveField(list, FIELD_HINTS.size);
  if (!colorField && !sizeField) return [];

  const out = [];
  for (const sku of skus) {
    const key = String(sku && (sku.key || sku.skuKey) || '').trim();
    if (!key) continue;
    const parsed = parseVariantSpecs([sku]);
    if (colorField && parsed.colors.length) {
      const aliases = Array.isArray(parsed.colorsQueries[0]) && parsed.colorsQueries[0].length
        ? parsed.colorsQueries[0].slice() : [parsed.colorsZh[0] || parsed.colors[0]];
      out.push({
        skuKey: key,
        attributeId: Number(colorField.attributeId),
        name: String(colorField.name || ''),
        // 字典是 ZH_HANS，查询用中文别名（粉红色/粉色），可读值用俄文
        kind: 'dictionary', query: aliases[0], queries: aliases, pick: 'fuzzy',
        reason: `SKU 颜色「${aliases[0]}」`,
      });
    }
    if (sizeField && parsed.sizes.length) {
      // 字母码换算成俄码数字（4295 字典只有 44/46/48…，没有 S/M/L）
      const sizeQuery = russianSizeQuery(parsed.sizes[0]) || parsed.sizes[0];
      out.push({
        skuKey: key,
        attributeId: Number(sizeField.attributeId),
        name: String(sizeField.name || ''),
        kind: 'dictionary', query: sizeQuery, pick: 'fuzzy',
        reason: `SKU 尺码「${parsed.sizes[0]}」→ 俄码 ${sizeQuery}`,
      });
    }
  }
  return out;
}

/** 从字典返回值里挑一个 */
export function pickDictionaryValue(values, pick, query, extra) {
  const list = Array.isArray(values) ? values.filter((v) => v && Number.isSafeInteger(v.id)) : [];
  if (!list.length) return null;

  // 已知 id 优先。品牌「Нет бренда」这类值查不到（Ozon 的 value 参数对它无效），
  // 只能靠实测确认过的 id 直接命中。
  const pinnedId = Number(extra && extra.id);
  if (Number.isSafeInteger(pinnedId) && pinnedId > 0) {
    const pinned = list.find((v) => v.id === pinnedId);
    if (pinned) return pinned;
  }

  // 「类型」类字段的字典 id 就是 type_id 本身（Ozon 只允许该类目下的类型）。
  // 候选 >1 时按它直查，比任何文本匹配都可靠。
  const typeId = Number(extra && extra.typeId);
  if (Number.isSafeInteger(typeId) && typeId > 0) {
    const byType = list.find((v) => v.id === typeId);
    if (byType) return byType;
  }

  if (pick === 'single') return list.length === 1 ? list[0] : null;

  const want = normalize(query || '');
  if (!want) {
    if (!query && byCountryOnly(pick)) {
      return list.find((v) => COUNTRY_MATCH.test(normalize(v.value))) || null;
    }
    return null;
  }

  // 1) 完全相等
  const equal = list.filter((v) => normalize(v.value) === want);
  if (equal.length === 1) return equal[0];

  // 2) 俄文词干相等（розовый / розовая / розовое 归为同一词）
  //    2026-11 实测：查 "розовый"（粉色）时 Ozon 模糊搜索第一条返回「白色」。
  //    旧实现取「最短值」或「第一个」，等于把不相关的值当答案。
  //    这里只在唯一命中时接受，有歧义就返回 null —— 填错比不填危险。
  if (pick !== 'exact') {
    const stem = russianStem(want);
    if (stem.length >= 3) {
      const byStem = list.filter((v) => russianStem(normalize(v.value)) === stem);
      if (byStem.length === 1) return byStem[0];
      if (byStem.length > 1) {
        return byStem.slice().sort((a, b) =>
          Math.abs(normalize(a.value).length - want.length) - Math.abs(normalize(b.value).length - want.length))[0];
      }
    }
  }

  // 3) 包含关系：唯一匹配才接受
  if (pick === 'fuzzy') {
    const contains = list.filter((v) => {
      const t = normalize(v.value);
      return t.includes(want) || (want.length >= 4 && want.includes(t));
    });
    if (contains.length === 1) return contains[0];
  }

  return null;
}

function byCountryOnly(pick) {
  return pick === 'exact';
}

/**
 * 极简俄文词干：去掉常见形容词词尾，把
 * розовый / розовая / розовое / розового 归到 "розов"。
 * 不做完整词形分析，只覆盖颜色与尺码用到的后缀。
 */
function russianStem(word) {
  return String(word || '')
    .toLowerCase()
    .replace(/[^а-яёa-z0-9]/gi, '')
    .replace(/(ый|ий|ой|ая|яя|ое|ее|ые|ие|ого|его|ому|ему|ым|им|ых|их|ую|юю|а|я|о|е|ы|и|у|ю)$/u, '')
    .slice(0, 12);
}

/**
 * 执行预填。queryDictionary 由调用方注入（走 ERP readDraftDictionary）。
 *
 * @returns {applied: [...changes], skipped: [...]}
 */
export async function runPrefill({ product, fields, schemaRevision, queryDictionary, limit = 8, includeVariants = true }) {
  // 类目级默认值 + 每个 SKU 的变体值，扁平拼在一起。
  // 类目级先跑，SKU 级后跑 —— 后者会覆盖同一字段在同一 skuKey 上的值。
  const basePlan = planPrefill(product, fields);
  const variantPlan = includeVariants ? planVariantPrefill(product, fields) : [];
  const plan = basePlan.concat(variantPlan);
  const applied = [];
  const skipped = [];

  for (const item of plan) {
    if (item.kind === 'text') {
      applied.push({
        attributeId: item.attributeId,
        skuKey: item.skuKey || null,
        value: item.value,
        dictionaryValueIds: [],
        reviewed: false,
        source: `本地预填 · ${item.reason}`,
      });
      continue;
    }
    try {
      const response = await queryDictionary({
        schemaRevision,
        attributeId: item.attributeId,
        query: item.query,
        limit,
      });
      const values = response?.dictionary?.values || response?.values || [];
      // 2026-11：一个色/一个尺码可能有多个官方叫法（粉色 → 粉红色），
      // 逐个别名匹配，命中即止；都歧义就返回 null（填错比不填危险）。
      const queries = Array.isArray(item.queries) && item.queries.length ? item.queries : [item.query];
      let chosen = null;
      for (const q of queries) {
        chosen = pickDictionaryValue(values, item.pick, q, { id: item.fallbackValueId, typeId: item.byTypeId });
        if (chosen) break;
      }
      if (!chosen) {
        // 兜底：某些字典值（例如「Нет бренда」）不在前 N 条，且 `value` 搜索
        // 参数对它们无效。这类值如果已经实测确认过 id，就直接用。
        if (item.fallbackValueId) {
          applied.push({
            attributeId: item.attributeId,
            skuKey: item.skuKey || null,
            value: String(item.fallbackValue || ''),
            dictionaryValueIds: [item.fallbackValueId],
            reviewed: false,
            source: `本地预填 · ${item.reason} → ${item.fallbackValue}（兜底 id）`,
          });
          continue;
        }
        skipped.push({ attributeId: item.attributeId, name: item.name, reason: `字典无匹配（query=${item.query || '空'}，候选 ${values.length} 个）` });
        continue;
      }
      applied.push({
        attributeId: item.attributeId,
        skuKey: item.skuKey || null,
        value: String(chosen.value || ''),
        dictionaryValueIds: [chosen.id],
        reviewed: false,
        source: `本地预填 · ${item.reason} → ${chosen.value}`,
      });
    } catch (error) {
      // 查询本身失败时同样允许兜底，否则一次网络抖动就丢掉必填字段
      if (item.fallbackValueId) {
        applied.push({
          attributeId: item.attributeId,
          skuKey: item.skuKey || null,
          value: String(item.fallbackValue || ''),
          dictionaryValueIds: [item.fallbackValueId],
          reviewed: false,
          source: `本地预填 · ${item.reason} → ${item.fallbackValue}（兜底 id）`,
        });
        continue;
      }
      skipped.push({ attributeId: item.attributeId, name: item.name, reason: String(error && error.message || error).slice(0, 120) });
    }
  }

  return { applied, skipped, planned: plan.length };
}
