// tools/check_card_field_gating.js —— 菜品卡「首屏 / 专业项」分层守卫（R660 · Phase 1）
//
// 背景：日志里有一条「已与李老师对齐、未开工」的三阶段计划。Phase 1 = 元数据归位：
//   把 分类 / 标签 / 辅料 / 活动价 / 批次出成 收进「更多设置」，首屏只留
//   菜名 → 配料 → 售价 → 毛利率。
//
// 🔴 扫描时发现机制**早就存在**（`inputMode: novice|pro` + `showMore`），只藏了 2 块
//   ⇒ 本轮不是新建机制，只是把字段纳入既有门控。**这就是「先扫已有门控」的价值**：
//   项目里已有新手/专业两档，再设计一套「极简模式」就是第五次重复设计。
//
// 本守卫盯四件事：
//   ① 该收的**都收了**（专业项必须有门控）
//   ② 该留的**没被误收**（菜名/配料/用量/售价/毛利率必须恒显示）—— 这条比 ① 更要紧：
//      把售价收进更多设置，新手就**根本填不了卡**，而且是静默的
//   ③ 活动价的**提示折叠块与输入框同条件**（否则新手看到「活动价怎么填」却找不到框）
//   ④ 文案说的是**实际存在的字段**（旧文案提到已在 R626 删除的「团购到手」）

const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
let pass = 0; let failN = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); } else { failN++; console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}

const WXML = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.wxml'), 'utf8');
const T = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS.card;
const GATE = "inputMode === 'pro' || showMore";

// 取「某个标签所在的 field/line 开始标签」—— 往回找最近的一个 <view class="field"...> 或 <view class="line"...>
// 🔴 R786：标签可以是三元表达式（模式 B 用 auxAmountBatch「整批」，模式 A 用 auxAmount）。
//   ⇒ 查找面从「{{t.key}} 精确串」放宽到「t.key 出现在模板里」，否则一改成三元就"字段未找到"。
function keyPos(labelKey) {
  const exact = WXML.indexOf('{{t.' + labelKey + '}}');
  if (exact >= 0) return exact;
  return WXML.indexOf('t.' + labelKey);   // 三元里的 t.auxAmountBatch / t.auxAmount
}
function openTagOf(labelKey) {
  const i = keyPos(labelKey);
  if (i < 0) return null;
  const before = WXML.slice(0, i);
  const m = before.match(/<view class="(field|line)"[^>]*>/g);
  return m ? m[m.length - 1] : null;
}
const hasGate = (key) => {
  const t = openTagOf(key);
  return !!t && t.indexOf('showMore') >= 0;
};

// ⚠️ openTagOf 有局限：配料行在 <block wx:for> 里、外层不是 field ⇒ 会跨到上一个 field（批次出成）
//   而误判「配料被收起」。核心字段改用**行内判据**：只看该标签所在行与前 2 行。
function inlineGated(key) {
  const lines = WXML.split('\n');
  const idx = lines.findIndex((l) => l.indexOf('{{t.' + key + '}}') >= 0);
  if (idx < 0) return null;
  const seg = lines.slice(Math.max(0, idx - 2), idx + 1).join('\n');
  return /showMore|inputMode === 'pro'/.test(seg);
}

console.log('\n===== P 该收的都收了（专业项）=====');
// 🔴 R896nv：`activityPrice` 已按李老师要求**整体移除**（只存不算），故移出本清单 ——
//   它的守卫改为 P-⑩/P-⑪ 的**反向断言**（入口必须不存在、但数据回填必须在）。
// 🔴 R913（三司会诊一致）：`category` 已从本清单**移出** —— 四象限要"分类目比"，
//   类目必须首屏可见可填（原 R660 收进更多设置 ⇒ 骨架悬空）。它的守卫改为 P-⑫ 的**反向断言**。
const SHOULD_HIDE = ['tags', 'auxAmount', 'batchOutput'];
SHOULD_HIDE.forEach((k, i) => {
  ok('P-' + (i + 1) + ' `' + k + '` 收进更多设置', hasGate(k), openTagOf(k) || '未找到字段');
});

console.log('\n===== P 该留的没被误收（核心项）=====');
const MUST_SHOW = ['dishName', 'material', 'price'];
MUST_SHOW.forEach((k, i) => {
  ok('P-' + (i + 6) + ' 🔴 `' + k + '` 恒显示（被收起＝新手填不了卡）',
    inlineGated(k) === false, '行内门控=' + inlineGated(k));
});
// 🔴 R913（三司会诊一致）：`category` 必须**首屏常驻** —— 四象限的"分类目比"建在这个字段上，
//   藏进更多设置 = 骨架悬空（豆包交付包 §5.7 P0-1 的原话）。
//   编号用 P-⑫（跳过 P-9，避免与 targetMargin 的 P-⑨ 撞号）。
ok('P-20 🔴 `category` 恒显示（四象限要分类目比；收起 ⇒ 老板只能全店一起比）',
  inlineGated('category') === false, '行内门控=' + inlineGated('category'));
ok('P-20b 反恒真：被 showMore 门控的影子样本 ⇒ 门控检测必须命中（否则 P-⑫ 永远绿）',
  /showMore|inputMode === 'pro'/.test(
    '<view class="line" wx:if="{{inputMode === \'pro\' || showMore}}">\n      <text class="lbl">{{t.category}}</text>'
  ), '影子样本已证伪');
// 反算售价用的「目标毛利率」：属专业项，**可以且应该**收起（Phase 1 说的「毛利率」是算出来的结果，不是这个输入框）
// 🔴 我一开始判成"它在反算块里所以该收起"——**判错了**：`<view class="reverse">` 根本没门控，
//   它一直在首屏。而 Phase 1 也没要求收它：老板填完成本会问「我要 60% 毛利该卖多少钱」，
//   这是定价核心动作，藏起来等于把最有用的功能收进抽屉。⇒ 判据改为「必须留在首屏」。
const revTag = (WXML.match(/<view class="reverse"[^>]*>/) || [''])[0];
// 🔴 R708：本判据原来写死「reverse 块的开始标签里不许出现 wx:if」。
//   补价模式（从批量导入「去补价」进来）落地后，这块在**那一个状态**里必须收起：
//   反算的前提是"成本已经对了"，而补价模式正在解决的恰恰是"成本不对"。
//   ⇒ 判据从「无 wx:if」改成「无 wx:if **或** 只被 !lean 门控」。
//   🔴 关键：放宽的只是 `!lean` 这**一个**字面量。凡是 showMore / inputMode 门控的仍然判红 ——
//      因为那才是原注释防的东西（被新手模式收进抽屉）。
function revFirstScreen(tag) {
  if (!tag) return false;
  const m = tag.match(/wx:if="\{\{([^}]*)\}\}"/);
  if (!m) return true;                                  // 无门控 ⇒ 常驻首屏
  return m[1].replace(/\s+/g, ' ').trim() === '!lean';   // 仅「补价模式除外」
}
ok('P-⑨ `targetMargin`（反算售价）留在首屏 —— Phase 1 未要求收它，且它是定价核心动作',
  revFirstScreen(revTag), revTag || '未找到 reverse 块');
// 🔴 反恒真：上面这条判据必须有分辨力 —— 换成"被新手模式收起"的写法必须判不通过
ok('P-⑨b 反恒真：reverse 若被 showMore / inputMode 门控 ⇒ 判据必须不通过（不许被 !lean 放宽成恒真）',
  revFirstScreen('<view class="reverse" wx:if="{{inputMode === \'pro\' || showMore}}">') === false
  && revFirstScreen('<view class="reverse" wx:if="{{showMore}}">') === false
  && revFirstScreen('<view class="reverse">') === true
  && revFirstScreen('<view class="reverse" wx:if="{{!lean}}">') === true);

console.log('\n===== P 成对断言：活动价 ⨯ 它的提示折叠块 =====');
// 🔴 R896nv（李老师 2026-12-07「删除活动特价」）：该字段**只存不参与任何计算**
//   （calcBom / 四象限 / 报表全不读它），留着就是让老板白填一格还以为能算活动毛利。
//   ⇒ 前端入口已整体移除。这里断言**反向**：两样都不许再出现（防有人只删了一半，
//     留下「有提示、没输入框」的老毛病）。后端字段 price_promo 与历史数据保留，见 C 组断言。
const actIdx = WXML.indexOf('{{t.activityPrice}}');
const foldIdx = WXML.indexOf('data-key="ceActPriceHint"');
ok('P-⑩ 活动特价入口与它的提示折叠块**都已移除**（反向断言：值为 -1 才通过）',
  actIdx < 0 && foldIdx < 0, 'activityPrice=' + actIdx + ' / ceActPriceHint=' + foldIdx);
ok('P-⑪ 🔴 移除的是「入口」不是「数据」：js 仍回填 price_promo 并在提交时原样带回',
  (() => {
    const JS = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
    return /init\.activityPriceYuan\s*=\s*c\.price_promo_fen/.test(JS)
      && /activity_price_yuan:\s*Number\(this\.data\.activityPriceYuan\)/.test(JS);
  })());

console.log('\n===== P 文案说的是真实字段 =====');
ok('P-⑫ 🔴 noviceTip 不再提「团购到手」（该字段 R626 已整块删除）',
  !/团购到手/.test(T.noviceTip), T.noviceTip);
// 🔴 R896nx：原来这条要求文案里必须有「活动价」——而活动价输入框本轮已删（只存不算）。
//   现在点名的是真实还在的项：分类 + 调料（标签已由「辅料」改「调料」）。
ok('P-⑬ noviceTip 点名了实际收起的项（新手才知道里面有什么）',
  !/分类/.test(T.noviceTip) && /调料/.test(T.noviceTip), T.noviceTip);
ok('P-⑭ noviceTip 有「展开」指路（只说要展开、不说怎么展开＝白说）',
  /展开/.test(T.noviceTip));

console.log('\n===== P 防恒真 =====');
// 判据不能靠「字符串出现过」就算过：门控必须真的出现在**该字段自己的开始标签**上
const allGated = (WXML.match(/<(view|block)[^>]*showMore[^>]*>/g) || []).length;
ok('P-⑮ 门控在 wxml 里是**多处真接线**，不是只写了一次做样子',
  allGated >= 5, '带 showMore 的标签数 = ' + allGated);
ok('P-⑯ 门控用的是既有机制（inputMode/showMore），没有另造第二套开关',
  WXML.indexOf("inputMode === 'pro'") >= 0 && !/isSimpleMode|simpleMode/.test(WXML));

console.log('\n===== P-R708 补价模式（第二套开关必须"具名 + 有逃生口"）=====');
// 🔴 为什么单独立一段：R708 引入了第三个状态 `lean`（补价模式）。上面 P-⑯ 只禁
//   `isSimpleMode|simpleMode` 这类**匿名**开关，lean 不触发它 —— 也就是说 P-⑯ 绿了，
//   但"确实存在第二套开关"这件事判据一个字没说。判据与事实不符 = 自欺，必须补上。
//   判据要求三件同时成立，缺一条就说明它退化成了匿名开关：
//     ① 来源具名：`patchMode` 且只由 `from_draft` 置位（不是凭空 true）
//     ② 派生关系：`lean = patchMode && !patchFull`（lean 不是独立可写的第三态）
//     ③ 逃生口：`onLeanToggle` 能让 `patchFull` 翻转，且 wxml 真的绑了它
const EDIT_JS = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
ok('P-R708-① `patchMode` 只由 `from_draft` 置位（来源具名，不是凭空为真）',
  /if \(!this\.data\.isEdit && q && q\.from_draft\)[\s\S]{0,900}patchMode: true/.test(EDIT_JS)
  && (EDIT_JS.match(/patchMode: true/g) || []).length === 1,
  '赋值点数 = ' + (EDIT_JS.match(/patchMode: true/g) || []).length);
// 🔴 统计"字面量写值"必须**先剔注释行** —— 本仓反复吃过这亏（R298Y / R708 本轮实测再次踩到）：
//   我在 edit.js 里写了两句中文注释「不许直接 setData({ lean: true/false })」解释这条规则，
//   首版判据直接把注释里的 `lean: true` 数了进去 ⇒ 规则本身把规则判红。
//   只剔**行首** // 与 * 的整行注释（够用且不会误伤字符串里的 `//`）。
const EDIT_CODE = EDIT_JS.split('\n')
  .filter((l) => !/^\s*(\/\/|\*)/.test(l))
  .join('\n');
ok('P-R708-② `lean` 有**唯一求值点**（applyLean），全文件（剔注释后）不出现 lean 字面量写值',
  (EDIT_CODE.match(/lean: !!\(this\.data\.patchMode && !this\.data\.patchFull\)/g) || []).length === 1
  && (EDIT_CODE.match(/\blean:\s*true\b/g) || []).length === 0
  // data 初始化的 `lean: false` 允许且只允许一处（初始态）
  && (EDIT_CODE.match(/\blean:\s*false\b/g) || []).length <= 1,
  'applyLean 单点 ' + (EDIT_CODE.match(/lean: !!\(this\.data\.patchMode && !this\.data\.patchFull\)/g) || []).length
  + ' / lean:true ' + (EDIT_CODE.match(/\blean:\s*true\b/g) || []).length
  + ' / lean:false ' + (EDIT_CODE.match(/\blean:\s*false\b/g) || []).length);
ok('P-R708-③ 逃生口真接线：有 onLeanToggle 且 wxml 绑在横幅上（不是死方法）',
  /onLeanToggle\s*\(\)/.test(EDIT_JS) && /bindtap="onLeanToggle"/.test(WXML));
// 反恒真：把「剔注释后的统计」换成会数到注释的那版，必须判不成立（证明剔除真的起作用）
ok('P-R708-④ 反恒真：若统计前不剔注释（数到注释里的 lean: true）⇒ 判据必须不成立',
  (EDIT_JS.match(/\blean:\s*true\b/g) || []).length > 0
  && (EDIT_CODE.match(/\blean:\s*true\b/g) || []).length === 0,
  '未剔 ' + (EDIT_JS.match(/\blean:\s*true\b/g) || []).length
  + ' / 已剔 ' + (EDIT_CODE.match(/\blean:\s*true\b/g) || []).length);
// 🔴 最要紧的一条：补价模式的**存在意义**是"只补单价"，所以菜名/原料/售价三样绝不能被 lean 藏。
//   一刀切全部 wx:if="{{!lean}}" 会得到一张只剩保存键的空页，而那时页面看起来"很正常"。
['dishName', 'material', 'price'].forEach((k, i) => {
  const lines = WXML.split('\n');
  const idx = lines.findIndex((l) => l.indexOf('{{t.' + k + '}}') >= 0);
  const seg = idx < 0 ? '' : lines.slice(Math.max(0, idx - 2), idx + 1).join('\n');
  ok('P-R708-⑤' + 'abc'[i] + ' 🔴 `' + k + '` 在补价模式下也**不许**被 lean 收起（一刀切的实证防线）',
    idx >= 0 && seg.indexOf('!lean') < 0,
    idx < 0 ? '未找到字段' : '实测前 2 行 ' + (seg.indexOf('!lean') >= 0 ? '含(红)' : '不含'));
});

// ===== K（R790）：组件类型不再摊 5 个选项 =====
// 背景：R678 李老师已说过「每行都要选主料/辅料/调料，填起来容易疲劳」，
//   当时只做到"自动推断、不必手选"，5 个 chip 仍常显 ⇒ 10 行的卡 50 个选项。
//   现在收起成一个当前值，点开才 5 个、选完自动收回。
console.log('\n===== K 组件类型收起（不再每行摊 5 个）=====');
{
  const JS = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
  const chipsBlock = (WXML.match(/<block wx:if="\{\{kindOpenIdx === index\}\}">[\s\S]*?<\/block>/) || [''])[0];
  ok('K-① 5 个选项只在展开块里（常显区不得再 wx:for kindChips）',
    chipsBlock.indexOf('kindChips') >= 0
    && (WXML.match(/wx:for="\{\{kindChips\}\}"/g) || []).length === 1,
    'kindChips 出现次数=' + (WXML.match(/wx:for="\{\{kindChips\}\}"/g) || []).length);
  ok('K-② 收起态显示当前值（t.lineKind[kind]），点它展开',
    WXML.indexOf('bindtap="toggleKind"') >= 0 && WXML.indexOf('t.lineKind[') >= 0);
  ok('K-③ 选中后必须收起（否则选完还摊着，等于没改）',
    /pickKind[\s\S]{0,400}kindOpenIdx: -1/.test(JS));
  ok('K-④ 同一时间只开一行（kindOpenIdx 是单值，不是数组）',
    JS.indexOf('kindOpenIdx: -1') >= 0 && !/kindOpenIdx\s*:\s*\[/.test(JS));
}

// K-⑤~⑦（R790d）：成本为 0 时必须说清「是没填价」，不能只显示 ¥0.00
// 背景：列表页会显「成本待补」，但编辑页只显示「单份成本 ¥0.00」——
//   老板分不清是「没填单价」还是「真的 0 元」，会拿假数去定价（与 R786 修的是同一类问题）。
{
  ok('K-⑤ 编辑页有「成本为 0」的说明文案（terms 单源，非页面硬编码）',
    !!require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS.card.costZeroHint);
  ok('K-⑥ 提示只在「已填内容且成本为 0」时出现（空表单不许跳出来吓人）',
    WXML.indexOf('!previewCostFen && hasFilledLine && !previewStale') >= 0);
  ok('K-⑦ hasFilledLine 由 commitLines 维护（唯一写入口），编辑态 load 也初始化',
    (function () {
      const JS = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
      return JS.indexOf('hasFilledLine: hasFilled') >= 0 && JS.indexOf('init.hasFilledLine =') >= 0;
    })());
}

// K-⑧（R796）：跨族行保存前必须确认
// 为什么：计数单位（件/个/箱）的原料配重量用量（克），成本按"个"的净价乘克数——算得出来但是错的，
//   而且会进版本链。项目纪律是"报出但不替老板改"，所以只确认一次（confirmText=仍要保存）。
{
  const JS2 = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
  ok('K-⑧ 🔴 保存前对「单位对不上」的行做确认（确认了照存，不硬拦）',
    JS2.indexOf('confirmCrossUnit()') >= 0
    && JS2.indexOf("if (!(await this.confirmCrossUnit())) return;") >= 0
    && JS2.indexOf('l.unit_warn') >= 0);
}

// ===== R827：活动价提示不得承诺「计算第二条毛利率」（全仓只存不算）=====
//   activity_price_fen 的路径只有：输入 → validate → 落库 → 回填，零计算点。
//   沙盘页的 promoGaLabel「活动期毛利率」是**另一套独立输入**，不读这个字段。
//   旧文案「用于计算第二条毛利率」属 R812 同族的虚标，改回必须判红。
(function () {
  const T = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS.card;
  const hint = String(T.activityPriceHint || '');
  ok('R827 活动价提示不承诺「计算第二条毛利率」（字段全仓只存不算）',
    !/计算第二条毛利率/.test(hint) && /历史版本/.test(hint),
    hint.slice(0, 60));
  // 反恒真：把旧虚标写回去，判据必须红
  ok('R827 反恒真：旧虚标文案会被判红',
    /计算第二条毛利率/.test('活动期间的挂牌价，用于计算第二条毛利率')
    && !/计算第二条毛利率/.test(hint));
  // 「算毛利请去活动测算」必须真有入口，否则又是一个指向不存在功能的承诺
  const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
  const hub = fs.readFileSync(path.join(ROOT, 'pages/m3/hub.js'), 'utf8');
  const registered = JSON.stringify(app).indexOf('promo/index') >= 0;
  ok('R827 文案指向的「活动测算」入口真实存在（app.json 注册 + M3 hub 有 goPromo）',
    registered && /goPromo\(/.test(hub) && /\/subpkg\/tools\/promo\/index/.test(hub));
}());

// ===== R828（R896gl 翻版）：用量单位提示必须与行为同向 =====
//   立意不变：文案↔行为必须同向，否则又是一句说反的承诺。
//   R896gl 三司终审推翻 R798，行为改成「同族守恒换算」⇒ 文案同步改为「自动换算数量、成本不变」。
(function () {
  const T = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS.card;
  const hint = String(T.qtyUnitHint || '');
  ok('R828 用量单位提示承诺「自动换算数量、成本不变」（R896gl 行为）',
    /自动换算数量/.test(hint) && /成本不变/.test(hint), hint.slice(0, 60));
  ok('R828 文案不再残留 R798 的「数字不变」承诺',
    !/数字不变/.test(hint), '');
  // 代码侧必须真做换算（与文案同向）
  const j = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
  const seg = j.slice(j.indexOf('onQtyUnit('), j.indexOf('onQtyUnit(') + 1400);
  ok('R828 🔴 代码侧确实做「物理量守恒换算」（convertQtyText + 成本不变提示）',
    /convertQtyText\(/.test(seg) && /qtyUnitSwappedHint/.test(seg)
      && /成本不变/.test(String(T.qtyUnitSwappedHint(1, '斤', 500, '克'))),
    '文案↔行为必须同向，否则又是一句说反的承诺');
  ok('R828 反恒真：旧文案（数字不变）会被判红',
    !/自动换算数量/.test('换单位只改单位，数字不变'));
}());

console.log('\n===== 结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
process.exit(failN === 0 ? 0 : 1);
