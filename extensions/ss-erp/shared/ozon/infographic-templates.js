// Ozon 2026 电商俄文信息图（Инфографика）行业模板库与 AI 脚本策划器（基于 2026 Ozon Seller Edu 规则）：
//   - 封面首图（Hero / Main）严格遵守选项 1：保持无字高清纯图（过 Ozon 主图审核 + 避开平台价格/收藏角标遮挡）；
//   - 第 2~8 张详情展示图按 6 大核心行业自动匹配专属俄文信息图结构（三视图 + 细节放大标注 + 真实参数/尺码板 + 卖点图标卡 + 场景 + 包装清单），
//     并保留 pure_studio 纯净无字棚拍供严审类目或极简需求切换；
//   - 严格合规过滤：清除任何中文残字、价格、折扣、促销口号、网址、联系方式、物流承诺与「Честный знак」标记。

export const DEFAULT_IMAGE_TEMPLATE = 'auto';

export const IMAGE_TEMPLATE_OPTIONS = Object.freeze([
  Object.freeze({ id: 'auto', label: '智能匹配（推荐 · 按类目与视觉自动选俄文信息图）' }),
  Object.freeze({ id: 'apparel', label: '服饰 / 内衣 / 鞋包 · 俄文信息图 + 尺码面料拆解' }),
  Object.freeze({ id: 'home_kitchen', label: '家居 / 厨具 / 收纳 · 三视图 + 尺寸材质参数板' }),
  Object.freeze({ id: 'electronics', label: '3C 数码 / 小家电 / 汽配 · 三视图 + 接口参数拆解' }),
  Object.freeze({ id: 'beauty_care', label: '美妆 / 个护 / 洗护 · 成分质地 + 步骤功效信息图' }),
  Object.freeze({ id: 'kids_toys', label: '母婴 / 儿童玩具 / 模型 · 安全材质 + 玩法礼盒展示' }),
  Object.freeze({ id: 'sports_pets', label: '运动户外 / 宠物 / 工具 · 耐磨结构 + 场景参数图' }),
  Object.freeze({ id: 'pure_studio', label: '纯净无字棚拍（0 文字极简商业图）' }),
]);

const VALID_TEMPLATE_IDS = new Set(IMAGE_TEMPLATE_OPTIONS.map((t) => t.id));

const makeSlots = (rows) => Object.freeze(rows.map((row, idx) => Object.freeze({
  slotId: `shared_gallery_${idx + 1}`,
  sortOrder: idx + 1,
  ...row,
})));

export const TEMPLATE_DEFINITIONS = Object.freeze({
  apparel: Object.freeze({
    id: 'apparel',
    label: '服饰 / 内衣 / 鞋包 · 俄文信息图',
    infographic: true,
    artStyle: 'Modern Ozon/Wildberries fashion e-commerce infographic, clean soft neutral pastel studio palette, crisp Russian sans-serif typography, minimalist icons, subtle zoom-in circular callouts',
    slots: makeSlots([
      {
        goalType: 'three_view_side_back',
        defaultHeadline: 'Вид сбоку и сзади',
        defaultCallouts: ['Идеальная посадка', 'Аккуратный крой', 'Комфортная спинка'],
        brief: 'Split two-angle fashion infographic showing BOTH side 45-degree view AND full back view of the exact garment, highlighting silhouette, straps/closures, and seams with clean Russian callouts.',
      },
      {
        goalType: 'key_benefits',
        defaultHeadline: 'Главные преимущества',
        defaultCallouts: ['Мягкая ткань', 'Удобная посадка', 'На каждый день'],
        brief: 'Hero benefits Russian e-commerce infographic: full product clearly visible alongside 3 clean vertical feature badges with minimalist icons highlighting verified comfort and design benefits.',
      },
      {
        goalType: 'fabric_macro_detail',
        defaultHeadline: 'Ткань и детали пошива',
        defaultCallouts: ['Дышащая фактура', 'Ровные швы', 'Мягкая отделка'],
        brief: 'Macro fabric & craftsmanship infographic: main garment view with 2 circular zoomed-in callout lenses connected by thin pointer lines showing weave texture, stitching, and soft edges.',
      },
      {
        goalType: 'structure_anatomy',
        defaultHeadline: 'Продуманная конструкция',
        defaultCallouts: ['Мягкая поддержка', 'Не натирает', 'Держит форму'],
        brief: 'Structural anatomy & comfort infographic with 3 clean leader arrows pointing to real functional zones (support, elastic band, breathable area) labeled in short crisp Russian.',
      },
      {
        goalType: 'size_spec_board',
        defaultHeadline: 'Параметры и размеры',
        defaultCallouts: ['Точный подбор размера', 'Комфортная посадка'],
        brief: 'Clean Russian specification & available-size infographic panel beside the product showing ONLY verified material composition and available sizes from product facts; never invent unverified cm numbers.',
      },
      {
        goalType: 'lifestyle_scene',
        defaultHeadline: 'Комфорт каждый день',
        defaultCallouts: ['Для дома и прогулок', 'Незаметно под одеждой'],
        brief: 'Natural commercial lifestyle wearing/styling showcase in soft daylight with a clean Russian headline at top and 2 subtle benefit pills in bottom margin.',
      },
      {
        goalType: 'care_package',
        defaultHeadline: 'Уход и комплектация',
        defaultCallouts: ['Бережная стирка', 'Аккуратная упаковка'],
        brief: 'Neatly folded garment with clean retail packaging, minimalist laundry-care icons, and verified package contents labeled cleanly in Russian.',
      },
    ]),
  }),

  home_kitchen: Object.freeze({
    id: 'home_kitchen',
    label: '家居 / 厨具 / 收纳 · 三视图与参数板',
    infographic: true,
    artStyle: 'High-converting Ozon home & kitchen infographic, bright warm minimalist interior studio aesthetic, bold readable Russian headings, clean technical callout arrows, flat icons',
    slots: makeSlots([
      {
        goalType: 'three_view_sheet',
        defaultHeadline: 'Вид со всех сторон',
        defaultCallouts: ['Вид спереди', 'Вид сбоку', 'Вид сзади'],
        brief: 'Clean multi-angle three-view product showcase (front, 45-degree side, and back/bottom views arranged harmoniously in one 3:4 card) with neat Russian angle labels.',
      },
      {
        goalType: 'key_benefits',
        defaultHeadline: 'Главные преимущества',
        defaultCallouts: ['Прочный материал', 'Удобство каждый день', 'Практичный дизайн'],
        brief: 'High-impact Russian benefits infographic: crisp product photo with 3–4 modern icon feature cards highlighting real functional advantages.',
      },
      {
        goalType: 'material_macro_detail',
        defaultHeadline: 'Материалы и детали',
        defaultCallouts: ['Надёжная сборка', 'Аккуратная отделка', 'Долгий срок службы'],
        brief: 'Close-up quality & material infographic with 2 circular macro zoom lenses and clean leader arrows pointing to surface finish, lid/seal, handle, or base craftsmanship.',
      },
      {
        goalType: 'spec_board',
        defaultHeadline: 'Характеристики',
        defaultCallouts: ['Проверенные материалы', 'Удобный формат'],
        brief: 'Structured Russian specification board beside the product presenting ONLY verified material, capacity, and attribute data from source facts; never fabricate dimensions.',
      },
      {
        goalType: 'scene_usage',
        defaultHeadline: 'В интерьере и в деле',
        defaultCallouts: ['Дома и на работе', 'Экономит место'],
        brief: 'Realistic modern home/kitchen/travel usage scene showing natural scale and context, paired with a clean Russian headline banner and 2 concise tags.',
      },
      {
        goalType: 'multi_function',
        defaultHeadline: 'Продумано до мелочей',
        defaultCallouts: ['Лёгкий уход', 'Удобное хранение'],
        brief: 'Functional usage infographic demonstrating practical everyday handling, opening/closing, storage, or easy cleaning with 2–3 concise Russian captions.',
      },
      {
        goalType: 'package_contents',
        defaultHeadline: 'Комплектация',
        defaultCallouts: ['Всё необходимое', 'Надёжная упаковка'],
        brief: 'Flat-lay or studio showcase of the product together with verified included accessories and tidy retail packaging labeled clearly in Russian.',
      },
    ]),
  }),

  electronics: Object.freeze({
    id: 'electronics',
    label: '3C 数码 / 小家电 / 汽配 · 三视图与技术参数',
    infographic: true,
    artStyle: 'Premium modern Ozon tech & electronics infographic, clean sleek light-tech or graphite-accent studio backdrop, sharp geometric Russian typography, precision callout arrows and tech spec badges',
    slots: makeSlots([
      {
        goalType: 'three_view_sheet',
        defaultHeadline: 'Вид со всех сторон',
        defaultCallouts: ['Передняя панель', 'Боковой профиль', 'Задняя сторона'],
        brief: 'Precision 3-view technical showcase (front, side profile, and rear/port view) showing exact body proportions, buttons, and connectors with clean Russian labels.',
      },
      {
        goalType: 'tech_specs_board',
        defaultHeadline: 'Характеристики',
        defaultCallouts: ['Стабильная работа', 'Продуманная эргономика'],
        brief: 'Clean Russian technical specifications infographic card listing ONLY verified product attributes (material, model, interface, power/capacity when present in facts) without inventing numbers.',
      },
      {
        goalType: 'ports_macro_detail',
        defaultHeadline: 'Детали и управление',
        defaultCallouts: ['Удобные кнопки', 'Надёжный корпус'],
        brief: 'Zoomed technical detail infographic with 2–3 circular magnifier callouts and thin leader lines pointing to buttons, ports, display, or surface finish.',
      },
      {
        goalType: 'key_benefits',
        defaultHeadline: 'Ключевые функции',
        defaultCallouts: ['Простое управление', 'Компактный размер', 'Надёжная сборка'],
        brief: 'Core features Russian infographic: crisp studio product paired with 3–4 minimalist tech icons and concise benefit pills.',
      },
      {
        goalType: 'usage_steps',
        defaultHeadline: 'Простое использование',
        defaultCallouts: ['Шаг 1: Подключение', 'Шаг 2: Настройка', 'Шаг 3: Готово'],
        brief: 'Clean 3-step visual usage/setup guide showing how to operate the product effortlessly, with short Russian step labels.',
      },
      {
        goalType: 'lifestyle_scene',
        defaultHeadline: 'Удобно каждый день',
        defaultCallouts: ['Дома и в дороге', 'Современный дизайн'],
        brief: 'Clean modern desk, home, or car lifestyle environment showing the device in natural real-world context with a minimal Russian title.',
      },
      {
        goalType: 'package_contents',
        defaultHeadline: 'Комплектация',
        defaultCallouts: ['Полный комплект', 'Защитная упаковка'],
        brief: 'Organized studio layout of the exact device, verified cables/accessories, and clean retail box with neat Russian component labels.',
      },
    ]),
  }),

  beauty_care: Object.freeze({
    id: 'beauty_care',
    label: '美妆 / 个护 / 洗护 · 成分质地与步骤信息图',
    infographic: true,
    artStyle: 'Editorial Ozon beauty & skincare infographic, airy luminous botanical/spa studio palette, refined Russian typography, soft translucent glass badges, texture swatch accents',
    slots: makeSlots([
      {
        goalType: 'key_benefits',
        defaultHeadline: 'Результат и уход',
        defaultCallouts: ['Бережный уход', 'Комфортная формула', 'На каждый день'],
        brief: 'Clean Russian beauty benefits infographic showing the full product bottle/pack alongside 3 refined skincare/care benefit badges with delicate icons.',
      },
      {
        goalType: 'texture_ingredients',
        defaultHeadline: 'Текстура и состав',
        defaultCallouts: ['Лёгкая текстура', 'Комфортное нанесение'],
        brief: 'Macro texture & verified ingredients showcase: product beside realistic texture swatch/applicator closeup with clean Russian callouts based strictly on verified attributes.',
      },
      {
        goalType: 'three_view_design',
        defaultHeadline: 'Удобный формат',
        defaultCallouts: ['Удобный дозатор', 'Компактный флакон'],
        brief: 'Multi-angle product presentation showing front, side profile, and open cap/applicator/dispenser detail with clean Russian annotations.',
      },
      {
        goalType: 'usage_steps',
        defaultHeadline: 'Способ применения',
        defaultCallouts: ['Шаг 1: Нанесение', 'Шаг 2: Распределение', 'Шаг 3: Уход'],
        brief: 'Visual 3-step skincare/beauty application guide with soft clean layout and concise Russian step captions.',
      },
      {
        goalType: 'spec_board',
        defaultHeadline: 'Характеристики',
        defaultCallouts: ['Подходит для регулярного ухода'],
        brief: 'Clean Russian specification card summarizing verified format, volume/weight if provided, and product type without making unverified medical claims.',
      },
      {
        goalType: 'lifestyle_scene',
        defaultHeadline: 'Для ежедневного ритуала',
        defaultCallouts: ['Дома и в поездке'],
        brief: 'Aesthetic bathroom vanity or travel pouch lifestyle scene in bright morning light with a clean Russian headline.',
      },
      {
        goalType: 'package_contents',
        defaultHeadline: 'Комплектация и упаковка',
        defaultCallouts: ['Аккуратная упаковка', 'Удобно для подарка'],
        brief: 'Product presented neatly alongside its verified retail box and any included applicator/accessories with clean Russian label.',
      },
    ]),
  }),

  kids_toys: Object.freeze({
    id: 'kids_toys',
    label: '母婴 / 儿童玩具 / 模型 · 安全材质与玩法展示',
    infographic: true,
    artStyle: 'Friendly bright Ozon kids & toys infographic, clean warm playful studio aesthetic, clear rounded Russian typography, safety & play-feature icon badges',
    slots: makeSlots([
      {
        goalType: 'three_view_sheet',
        defaultHeadline: 'Вид со всех сторон',
        defaultCallouts: ['Вид спереди', 'Вид сбоку', 'Вид сзади'],
        brief: 'Multi-angle 3-view showcase of the exact toy/kids item (front, side, back) so parents clearly see proportions, moving parts, and details, labeled cleanly in Russian.',
      },
      {
        goalType: 'safety_materials',
        defaultHeadline: 'Безопасные материалы',
        defaultCallouts: ['Гладкие края', 'Прочный материал', 'Аккуратная сборка'],
        brief: 'Parent-trust macro detail infographic with 2 circular zoomed-in callouts highlighting smooth rounded edges, safe surface finish, and sturdy joints in crisp Russian.',
      },
      {
        goalType: 'play_features',
        defaultHeadline: 'Увлекательная игра',
        defaultCallouts: ['Яркий дизайн', 'Интересные детали', 'Удобно держать'],
        brief: 'Play & interactive features infographic highlighting 3 real visible play mechanics or design highlights with friendly flat icons and concise Russian text.',
      },
      {
        goalType: 'spec_board',
        defaultHeadline: 'Характеристики',
        defaultCallouts: ['Развитие и игра'],
        brief: 'Clean Russian parameter & development summary card showing verified material, product type, and key attributes without fabricating age/size numbers.',
      },
      {
        goalType: 'lifestyle_scene',
        defaultHeadline: 'Идеально для игры',
        defaultCallouts: ['Дома и на прогулке'],
        brief: 'Bright clean playroom or table-top play scene showcasing the toy in natural scale and joyful atmosphere with a tidy Russian title.',
      },
      {
        goalType: 'detail_operation',
        defaultHeadline: 'Продуманные детали',
        defaultCallouts: ['Простое управление', 'Надёжная конструкция'],
        brief: 'Close-up functional detail view showing switches, wheels, clasps, or interactive parts with neat Russian pointer labels.',
      },
      {
        goalType: 'package_gift',
        defaultHeadline: 'Комплектация',
        defaultCallouts: ['Полный набор', 'Отличный подарок'],
        brief: 'Neat presentation of the toy together with all verified accessories/parts and clean giftable retail packaging labeled in Russian.',
      },
    ]),
  }),

  sports_pets: Object.freeze({
    id: 'sports_pets',
    label: '运动户外 / 宠物 / 工具 · 耐磨结构与场景参数',
    infographic: true,
    artStyle: 'Energetic clean Ozon sports/outdoor/pets infographic, crisp high-contrast daylight studio look, bold Russian sans-serif headings, durability icon badges and macro texture callouts',
    slots: makeSlots([
      {
        goalType: 'three_view_sheet',
        defaultHeadline: 'Конструкция со всех сторон',
        defaultCallouts: ['Вид спереди', 'Вид сбоку', 'Вид сзади'],
        brief: 'Multi-angle 3-view showcase showing front, side thickness/profile, and back/underside grip or hardware with clear Russian labels.',
      },
      {
        goalType: 'durability_macro',
        defaultHeadline: 'Прочные материалы',
        defaultCallouts: ['Износостойкая поверхность', 'Надёжное крепление'],
        brief: 'Macro durability & texture infographic with 2 circular zoom callouts highlighting anti-slip texture, reinforced stitching, clasp, or sturdy material in Russian.',
      },
      {
        goalType: 'key_benefits',
        defaultHeadline: 'Главные плюсы',
        defaultCallouts: ['Удобство в деле', 'Прочная конструкция', 'Лёгкий уход'],
        brief: 'Practical advantages Russian infographic featuring 3 clean icon badges highlighting verified real-world usability and durability.',
      },
      {
        goalType: 'spec_board',
        defaultHeadline: 'Параметры и характеристики',
        defaultCallouts: ['Проверенные материалы'],
        brief: 'Clean Russian specification card listing verified material, color/variant, and core attributes from source facts without inventing load/weight claims.',
      },
      {
        goalType: 'lifestyle_scene',
        defaultHeadline: 'В деле каждый день',
        defaultCallouts: ['Дома и на улице'],
        brief: 'Dynamic realistic outdoor, fitness, workshop, or pet-care usage scene in crisp natural light with a minimal Russian heading.',
      },
      {
        goalType: 'portable_storage',
        defaultHeadline: 'Компактность и удобство',
        defaultCallouts: ['Удобно брать с собой', 'Компактное хранение'],
        brief: 'Showcase of easy folding, carrying, adjustment, or compact storage with 2–3 concise Russian callout tags.',
      },
      {
        goalType: 'package_contents',
        defaultHeadline: 'Комплектация',
        defaultCallouts: ['Готово к использованию'],
        brief: 'Clean studio layout showing the exact item with all verified included accessories and retail packaging labeled in Russian.',
      },
    ]),
  }),

  pure_studio: Object.freeze({
    id: 'pure_studio',
    label: '纯净无字棚拍（0 文字极简商业图）',
    infographic: false,
    artStyle: 'Pure clean commercial studio photography, zero text, zero badges, zero labels',
    slots: makeSlots([
      { goalType: 'three_view_side', defaultHeadline: '', defaultCallouts: [], brief: '侧面 / 45° 立体视角（三视图之一），完整呈现商品厚度、轮廓比例与侧面细节，画面干净无任何文字' },
      { goalType: 'three_view_back', defaultHeadline: '', defaultCallouts: [], brief: '背面 / 底面完整视角（三视图之二），完整呈现背面结构、接口、背板或做工，画面干净无任何文字' },
      { goalType: 'detail_image', defaultHeadline: '', defaultCallouts: [], brief: '材质与工艺细节微距特写，聚焦表面纹理、缝线边缘或核心部件质感，画面干净无任何文字' },
      { goalType: 'scene_image', defaultHeadline: '', defaultCallouts: [], brief: '真实自然使用 / 摆放 / 穿搭场景图，清晰传达商品日常使用环境，画面干净无任何文字' },
      { goalType: 'function_image', defaultHeadline: '', defaultCallouts: [], brief: '核心功能卖点纯视觉展示图，通过构图直观展现一个真实核心功能，画面干净无任何文字' },
      { goalType: 'spec_board', defaultHeadline: '', defaultCallouts: [], brief: '结构/材质/质感染组合纯视觉展示图，不添加任何文字或数字，突出商品做工品质' },
      { goalType: 'package_image', defaultHeadline: '', defaultCallouts: [], brief: '整洁零售包装与随附完整配件陈列图，严格基于来源可见配件，画面干净无任何文字' },
    ]),
  }),
});

const CATEGORY_MATCHERS = [
  { id: 'apparel', re: /(?:服装|服饰|女装|男装|童装|内衣|文胸|胸罩|内裤|睡衣|睡裙|连衣裙|半身裙|短裙|长裙|T恤|Polo|短袖|卫衣|毛衣|针织|衬衫|外套|大衣|羽绒服|夹克|裤|牛仔|袜|鞋|靴|包|帽|围巾|бюстгальтер|плать|юбк|футболк|поло|майк|топ|толстовк|худи|свитер|джемпер|кардиган|жилет|рубашк|блузк|куртк|пальто|брюк|джинс|шорт|костюм|бель[её]|носк|колгот|пижам|сорочк|халат|комбинезон|купальник|обув|кроссовк|ботинк|туфл|сумк|рюкзак|одежд|шапк)/iu },
  { id: 'beauty_care', re: /(?:美妆|护肤|化妆品|面霜|精华|面膜|口红|唇釉|眼影|粉底|防晒|洁面|洗面奶|洗发|护发|沐浴|身体乳|香水|个护|美容|крем|сыворотк|маск|помад|косметик|шампун|гель\s+для\s+душа|парфюм|лосьон|тоник|скраб|уход\s+за)/iu },
  { id: 'kids_toys', re: /(?:玩具|积木|模型|遥控|娃娃|益智|母婴|婴儿|儿童|宝宝|奶瓶|童车|早教|игрушк|конструктор|кукл|машинк|детск|малыш|погремушк|пазл|настольн.*игр|радиоуправляем)/iu },
  { id: 'electronics', re: /(?:电子|数码|耳机|音箱|充电|数据线|支架|键盘|鼠标|手表|手环|相机|投影|小家电|吹风机|剃须刀|按摩器|加湿器|风扇|灯具|汽配|行车记录仪|наушник|колонк|зарядн|кабел|клавиатур|мыш|смарт|часы|электроник|фен|бритв|массажер|увлажнител|вентилятор|ламп|светильник|авто)/iu },
  { id: 'sports_pets', re: /(?:运动|健身|瑜伽|户外|露营|骑行|钓鱼|登山|宠物|猫|狗|牵引绳|猫抓板|猫砂|工具|扳手|电钻|спорт|фитнес|йог|туризм|кемпинг|рыбалк|велосипед|зоотовар|для\s+кош|для\s+собак|поводок|ошейник|когтеточк|инструмент)/iu },
  { id: 'home_kitchen', re: /(?:家居|厨房|厨具|餐具|杯|保温杯|水杯|茶具|锅|收纳|整理|置物架|家具|床品|四件套|毛巾|浴巾|抱枕|窗帘|地毯|清洁|泡脚桶|термос|кружк|чашк|стакан|посуд|кухн|органайзер|хранен|стеллаж|полк|мебел|текстил|полотенц|подушк|штор|ковр|дом\s+и\s+сад)/iu },
];

export function normalizeImageTemplate(value) {
  const id = String(value || '').trim();
  return VALID_TEMPLATE_IDS.has(id) ? id : DEFAULT_IMAGE_TEMPLATE;
}

export function resolveInfographicTemplate({ requested = 'auto', categoryName = '', title = '', vision = null } = {}) {
  const normalized = normalizeImageTemplate(requested);
  if (normalized !== 'auto' && TEMPLATE_DEFINITIONS[normalized]) {
    return TEMPLATE_DEFINITIONS[normalized];
  }
  const visionText = vision && typeof vision === 'object'
    ? [vision['视觉总结'], vision.summary, vision['商品类型'], vision.category].filter(Boolean).join(' ')
    : '';
  const haystack = `${String(categoryName || '')} ${String(title || '')} ${visionText}`.trim();
  for (const matcher of CATEGORY_MATCHERS) {
    if (matcher.re.test(haystack)) return TEMPLATE_DEFINITIONS[matcher.id];
  }
  return TEMPLATE_DEFINITIONS.home_kitchen;
}

// 清洗 Ozon 2026 违禁词（价格、折扣、网址、联系方式、CTA、物流承诺、中文汉字、Честный знак）
const CJK_RE = /[㐀-鿿぀-ヿ가-힯]+/gu;
const BANNED_INFOGRAPHIC_RE = /(?:скидк|акци|распродаж|лучшая\s+цена|дешев|рубл|₽|¥|\$|%|http|www\.|\.ru|\.com|telegram|whatsapp|vk\.com|позвон|купит|закаж|доставк|возврат|гарантия\s+возврата|честный\s+знак|8[-\s]?800|\+7\s*\d)/iu;

export function sanitizeRussianInfographicText(raw, maxLen = 48) {
  const cleaned = String(raw || '')
    .replace(CJK_RE, ' ')
    .replace(/[\r\n\t]+/gu, ' ')
    .replace(/\s{2,}/gu, ' ')
    .trim();
  if (!cleaned || BANNED_INFOGRAPHIC_RE.test(cleaned)) return '';
  if (!/[а-яё]/iu.test(cleaned)) return '';
  return cleaned.slice(0, maxLen).trim();
}

function parseJsonBlock(raw) {
  const text = String(raw || '').trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/iu);
  const body = fenced ? fenced[1].trim() : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * 生图前一次性调用文案模型（如 qwen4-max），结合视觉报告、1688 真实属性和尺码，
 * 为 7 张详情展示图定制高转化、零违禁词的俄文信息图脚本（headline + callouts + visualFocus）。
 * 调用失败或无 Key 时静默返回空映射，由模板默认俄文标题接管，绝不阻断出图。
 */
export async function planInfographicScripts({
  templateId = 'auto',
  categoryName = '',
  title = '',
  attributes = [],
  vision = null,
  sizes = [],
  sendText = null,
} = {}) {
  const template = resolveInfographicTemplate({ requested: templateId, categoryName, title, vision });
  if (!template.infographic || typeof sendText !== 'function') {
    return { templateId: template.id, bySlot: {} };
  }
  const attrLines = (Array.isArray(attributes) ? attributes : [])
    .filter((a) => a && a.name && a.value)
    .slice(0, 14)
    .map((a) => `${String(a.name).trim()}: ${String(a.value).trim()}`)
    .join('; ');
  const visionSummary = vision && typeof vision === 'object'
    ? JSON.stringify({
      summary: vision['视觉总结'] || vision.summary || '',
      material: vision['材质判断'] || vision.material || '',
      craft: vision['工艺判断'] || vision.craft || '',
      highlights: vision['核心卖点'] || vision.sellingPoints || [],
    }).slice(0, 600)
    : '';
  const sizeLine = (Array.isArray(sizes) ? sizes : []).map((s) => String(s || '').trim()).filter(Boolean).slice(0, 10).join(', ');
  const slotSpec = template.slots.map((s) => `- ${s.slotId} (${s.goalType}): default="${s.defaultHeadline}", goal="${s.brief}"`).join('\n');

  const prompt = [
    'Ты — топ-дизайнер инфографики карточек товаров Ozon / Wildberries.',
    'Составь краткий, точный и продающий план русской инфографики для 7 дополнительных слайдов (обложка остаётся без текста).',
    '',
    'СТРОГИЕ ПРАВИЛА МОДЕРАЦИИ OZON 2026:',
    '1. Весь текст СТРОГО на грамотном русском языке (кириллица). Никаких иероглифов и английских фраз.',
    '2. ЗАПРЕЩЕНО: цены, скидки, %, акции, призывы купить/позвонить, контакты, ссылки, сроки доставки/возврата, логотип Честный знак.',
    '3. ЗАПРЕЩЕНО выдумывать цифры (см, мм, ватты, мл, кг), которых нет в исходных характеристиках.',
    '4. Каждый заголовок (headline) — 2–4 слова (до 36 символов). Каждая выноска (callouts) — 2–3 коротких пункта по 2–4 слова.',
    '',
    `Категория Ozon: ${categoryName || 'Товар'}`,
    `Шаблон: ${template.label}`,
    `Исходное название: ${String(title || '').slice(0, 140)}`,
    attrLines ? `Подтверждённые характеристики: ${attrLines}` : '',
    sizeLine ? `Доступные размеры/варианты: ${sizeLine}` : '',
    visionSummary ? `Отчёт визуального анализа: ${visionSummary}` : '',
    '',
    'Слайды:',
    slotSpec,
    '',
    'Верни СТРОГО валидный JSON без пояснений:',
    '{"slides":[{"slotId":"shared_gallery_1","headline":"...","callouts":["...","..."],"visualFocus":"short English composition/angle instruction"}]}',
  ].filter(Boolean).join('\n');

  try {
    const raw = await sendText(prompt);
    const parsed = parseJsonBlock(raw);
    const slides = Array.isArray(parsed?.slides) ? parsed.slides : [];
    const bySlot = {};
    for (const slide of slides) {
      const slotId = String(slide?.slotId || '').trim();
      if (!/^shared_gallery_[1-7]$/u.test(slotId)) continue;
      const headline = sanitizeRussianInfographicText(slide?.headline, 42);
      const callouts = (Array.isArray(slide?.callouts) ? slide.callouts : [])
        .map((c) => sanitizeRussianInfographicText(c, 34))
        .filter(Boolean)
        .slice(0, 4);
      const visualFocus = String(slide?.visualFocus || '').replace(CJK_RE, ' ').replace(/\s+/gu, ' ').trim().slice(0, 180);
      if (headline || callouts.length || visualFocus) {
        bySlot[slotId] = { headline, callouts, visualFocus };
      }
    }
    return { templateId: template.id, bySlot };
  } catch {
    return { templateId: template.id, bySlot: {} };
  }
}
