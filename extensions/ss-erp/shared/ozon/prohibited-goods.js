// M42-P0：Ozon 违禁品 & 跨境敏货/大件三级风控引擎（基于 53 类 917 条跨境违禁清单去噪分级整理）
// 三级分级：
//   - BLOCK（禁售红线）：Ozon 平台禁售 + 俄罗斯清关/航空禁运 + Ozon 机审高危禁售件（支持选品一键隐藏、标签自动剔除、精铺强警告）
//   - SENSITIVE（敏感货提醒）：带电/纯电/液体/膏体/香氛/保健品/带电机小家电（不阻断上架，提示走敏感货渠道）
//   - OVERSIZE（大件/易碎提醒）：大件家具/整车/玻璃易碎/泡货（提示核对体积重与防摔包装）
//   - SAFE（安全）：未命中风险词
// 兼容浏览器 content script (globalThis.SS_ERP_PROHIBITED_GOODS)、Service Worker 与 Node CommonJS 单测。
(function (root) {
  'use strict';

  var LEVEL_META = {
    BLOCK: { level: 'BLOCK', label: '禁售红线', color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
    SENSITIVE: { level: 'SENSITIVE', label: '敏感货提示', color: '#b45309', bg: '#fffbeb', border: '#fde68a' },
    OVERSIZE: { level: 'OVERSIZE', label: '大件/易碎', color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe' },
    SAFE: { level: 'SAFE', label: '正常', color: '#15803d', bg: '#f0fdf4', border: '#bbf7d0' },
  };

  // 每组规则：{ category, level, patterns: [精准短语/词根，避免误杀金色/模型/厨房刀等常见正常词] }
  var RISK_GROUPS = [
    // ── BLOCK：Ozon 平台禁售 & 俄罗斯禁运红线 ──
    {
      level: 'BLOCK',
      category: '爆炸及易燃危化品',
      keywords: [
        '炸药', '雷管', '火药', '子弹', '烟花', '鞭炮', '礼花弹', '信号弹', '打火机油', '打火机气',
        '汽油', '柴油', '丙酮', '硫磺', '硫酸', '盐酸', '氢氧化钠', '氢氧化钾', '水银', '双氧水', '氰化物',
        '农药', '除草剂', '杀虫剂', '杀菌剂', '杀螨剂', '灭鼠药',
        'взрывчатка', 'детонатор', 'фейерверк', 'патрон', 'бензин', 'серная кислота', 'соляная кислота',
        'цианид', 'пестицид', 'гербицид', 'инсектицид', 'баллончик с газом',
        'explosive', 'detonator', 'fireworks', 'pesticide', 'herbicide',
      ],
    },
    {
      level: 'BLOCK',
      category: '武器及管制器具',
      keywords: [
        '枪支', '手枪', '步枪', '气枪', '电击器', '防身电棒', '指虎', '弓弩', '催泪瓦斯', '辣椒喷雾', '战术匕首', '管制刀具',
        'пистолет', 'винтовка', 'электрошокер', 'арбалет', 'кастет', 'газовый баллончик', 'перцовый баллончик',
        'taser', 'stun gun', 'crossbow', 'brass knuckles', 'pepper spray',
      ],
    },
    {
      level: 'BLOCK',
      category: '烟草/酒类/麻醉品',
      keywords: [
        '烟草', '香烟', '雪茄', '烟丝', '电子烟', '烟弹', '一次性电子烟', '尼古丁',
        '白酒', '红酒', '啤酒', '威士忌', '伏特加', '利口酒', '洋酒',
        '吗啡', '海洛因', '大麻', '冰毒', '摇头丸', '兴奋剂',
        'табак', 'сигарета', 'сигара', 'вейп', 'никотин', 'водка', 'виски', 'коньяк', 'вино', 'пиво',
        'морфин', 'героин', 'марихуана', 'метамфетамин',
        'cigarette', 'vape', 'e-cigarette', 'tobacco', 'vodka', 'whisky', 'morphine', 'marijuana',
      ],
    },
    {
      level: 'BLOCK',
      category: '处方医疗及生物制品',
      keywords: [
        '处方药', '注射器', '输液泵', '呼吸机', '手术器械', 'X光机', '超声波仪', '血糖传感器', '动态血糖仪',
        '血清', '病原体', '病毒样本', '细菌培养',
        'медицинское оборудование', 'дыхательный аппарат', 'рентгеновский аппарат', 'инфузионный насос',
        'хирургический инструмент', 'датчик глюкозы', 'сыворотка', 'патоген',
        'freestyle libre', 'ventilator', 'infusion pump', 'surgical instrument',
      ],
    },
    {
      level: 'BLOCK',
      category: '活体动植物及检疫禁运',
      keywords: [
        '活体昆虫', '鱼苗', '虾卵', '蝴蝶蛹', '多肉植物', '盆栽带土', '植物种子', '蔬菜种子', '花种子', '菌包', '孢子', '种球',
        '生鲜食品', '鲜肉', '活海鲜',
        'живые насекомые', 'живое растение', 'молодь рыб', 'икра креветок', 'семена', 'споры', 'луковица растения',
        'live plant', 'live insects', 'plant seeds',
      ],
    },
    {
      level: 'BLOCK',
      category: 'Ozon 禁售高危车用/渔具/敏感品',
      keywords: [
        '儿童安全带固定器', '安全带固定器', '儿童安全带护肩', '安全带三角固定器', '安全带插扣', '安全带消音扣', '安全带延长扣', '防勒护肩套',
        '电捕鱼器', '非法捕捞网', '陷阱网', 'FPV无人机', '军用无人机', '纸币', '伪钞', '纳粹宣传', '极端主义',
        'накладка на ремень детская', 'адаптер ремня безопасности', 'заглушка ремня безопасности', 'удлинитель ремня безопасности',
        'электроудочка', 'браконьерская сеть', 'рыболовная сеть', 'дрон fpv', 'нацистская пропаганда', 'экстремизм',
        'seatbelt extender', 'seatbelt buckle alarm stopper', 'child seatbelt adjuster', 'fpv drone',
      ],
    },

    // ── SENSITIVE：跨境敏感货（带电/液体/膏体/保健品/射频），提醒走敏货渠道 ──
    {
      level: 'SENSITIVE',
      category: '电池/移动电源/纯电品',
      keywords: [
        '充电宝', '移动电源', '锂电池', '蓄电池', '电池组', '干电池', '电动平衡车', '电动滑板车', '电动自行车', '扭扭车',
        'литий-ионный аккумулятор', 'портативный аккумулятор', 'повербанк', 'powerbank', 'электросамокат', 'гироскутер', 'электровелосипед',
        'power bank', 'lithium battery', 'electric scooter', 'hoverboard',
      ],
    },
    {
      level: 'SENSITIVE',
      category: '液体/气雾/香氛/保健品',
      keywords: [
        '香水', '淡香水', '指甲油', '卸甲水', '发胶', '摩丝', '空气清新剂', '胶水', '酒精湿巾', '打火机',
        '保健品', '膳食补充剂', '蛋白粉', '钙片', '维生素片', '中药材', '零食', '饮料',
        'духи', 'туалетная вода', 'лак для ногтей', 'зажигалка', 'биодобавка', 'пищевая добавка', 'протеиновый порошок',
        'perfume', 'nail polish', 'hair spray', 'dietary supplement', 'protein powder',
      ],
    },
    {
      level: 'SENSITIVE',
      category: '射频通讯/带电机电动工具',
      keywords: [
        'GPS追踪器', '4G路由器', '对讲机', '高频回声测深仪', '声呐', '水下探测器',
        '电钻', '电锯', '冲击钻', '角磨机', '切割机', '割草机', '抽水泵', '内燃机', '汽油机',
        'трекер gps', 'роутер 4g', 'рация', 'эхолот', 'сонар', 'бензопила', 'перфоратор', 'углошлифовальная машина', 'газонокосилка',
        'gps tracker', 'walkie talkie', 'chainsaw', 'angle grinder',
      ],
    },

    // ── OVERSIZE：大件/泡货/易碎（提醒核对体积重与防摔包装） ──
    {
      level: 'OVERSIZE',
      category: '大件家具/整车/泡货',
      keywords: [
        '沙发', '床架', '衣柜', '书架', '落地灯', '穿衣镜', '全身镜', '屏风', '大型收纳箱', '塑料水缸', '泡沫箱',
        '自行车', '山地自行车', '公路自行车', '折叠自行车', '摩托车', '越野摩托车', '充气船', '橡皮艇', '皮划艇', '冲锋舟',
        'диван', 'шкаф', 'книжная полка', 'зеркало в полный рост', 'велосипед', 'мотоцикл', 'надувная лодка', 'байдарка', 'большой контейнер',
        'sofa', 'wardrobe', 'mountain bike', 'road bike', 'motorcycle', 'inflatable boat',
      ],
    },
    {
      level: 'OVERSIZE',
      category: '易碎玻璃大件',
      keywords: [
        '玻璃花瓶', '玻璃茶具', '玻璃鱼缸', '水族箱', '饲养缸', '微波炉', '电烤箱',
        'стеклянная ваза', 'стеклянный чайный набор', 'аквариум', 'микроволновая печь', 'электрическая духовка',
        'glass vase', 'aquarium', 'microwave oven',
      ],
    },
  ];

  function normalizeText(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function containsKeyword(haystack, keyword) {
    var needle = normalizeText(keyword);
    if (!needle) return false;
    var isAscii = /^[a-z0-9\s-]+$/i.test(needle);
    if (isAscii && needle.length <= 5) {
      var escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp('(?:^|[^a-z0-9])' + escaped + '(?:$|[^a-z0-9])', 'i').test(haystack);
    }
    return haystack.indexOf(needle) !== -1;
  }

  function classifyOzonProductRisk(input, options) {
    var opts = options && typeof options === 'object' ? options : {};
    var rawText = typeof input === 'string'
      ? input
      : [
          input && input.title,
          input && input.name,
          input && input.category,
          input && input.categoryName,
          input && input.description,
        ].filter(Boolean).join(' ');
    var haystack = normalizeText(rawText);
    if (!haystack) {
      return Object.assign({ matches: [], categories: [], reason: '' }, LEVEL_META.SAFE);
    }

    var allowSet = new Set(
      (Array.isArray(opts.customAllow) ? opts.customAllow : [])
        .map(normalizeText)
        .filter(Boolean),
    );
    var isAllowed = function (kw) {
      var norm = normalizeText(kw);
      return allowSet.has(norm);
    };

    var hits = [];
    var customBlock = Array.isArray(opts.customBlock) ? opts.customBlock : [];
    for (var c = 0; c < customBlock.length; c += 1) {
      var cb = String(customBlock[c] || '').trim();
      if (cb && !isAllowed(cb) && containsKeyword(haystack, cb)) {
        hits.push({ level: 'BLOCK', category: '自定义禁售词', keyword: cb });
      }
    }

    for (var i = 0; i < RISK_GROUPS.length; i += 1) {
      var group = RISK_GROUPS[i];
      for (var j = 0; j < group.keywords.length; j += 1) {
        var kw = group.keywords[j];
        if (isAllowed(kw)) continue;
        if (containsKeyword(haystack, kw)) {
          hits.push({ level: group.level, category: group.category, keyword: kw });
          break; // 每个风险类目记录 1 个代表词即可
        }
      }
    }

    if (!hits.length) {
      return Object.assign({ matches: [], categories: [], reason: '' }, LEVEL_META.SAFE);
    }

    var rank = { BLOCK: 3, SENSITIVE: 2, OVERSIZE: 1, SAFE: 0 };
    hits.sort(function (a, b) { return rank[b.level] - rank[a.level]; });
    var topLevel = hits[0].level;
    var categories = [];
    for (var k = 0; k < hits.length; k += 1) {
      if (categories.indexOf(hits[k].category) === -1) categories.push(hits[k].category);
    }
    var reason = hits.slice(0, 3).map(function (h) { return h.category + '(' + h.keyword + ')'; }).join('；');
    return Object.assign({
      matches: hits,
      categories: categories,
      reason: reason,
    }, LEVEL_META[topLevel]);
  }

  function isProhibitedBlockText(text, options) {
    return classifyOzonProductRisk(text, options).level === 'BLOCK';
  }

  var api = {
    LEVEL_META: LEVEL_META,
    RISK_GROUPS: RISK_GROUPS,
    classifyOzonProductRisk: classifyOzonProductRisk,
    isProhibitedBlockText: isProhibitedBlockText,
  };

  if (root) root.SS_ERP_PROHIBITED_GOODS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
