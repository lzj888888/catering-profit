#!/usr/bin/env node
// tools/check_m2_biz_inputs.js —— M2「小白输入面」守卫（R234 · round234 落地 v1.4 时立）
//
// ===== 为什么必须立这一条（本轮最痛的教训）=====
//   李老师 2026-10-07 提的 5 个问题里，有 **3 个在 2026-10-05（R223）就已经与豆包定案**：
//     ① 双 Tab 改成「已有铺面 / 寻找铺面」；
//     ② 🔴 **L1/L2 严禁把「坪效 / 目标租金率 / 翻台率」当输入**，它们要降级为输出；
//     ③ 业态预设按用户能答的方式给。
//   结果两天后李老师**又原样遇到一次** —— 因为：
//     📌 **定案写在了 NOTE 和代码注释里，却没有一条机器判据在守。**
//   「文档里写了 🔴 却零守卫」是本仓反复出现的同族病（round111 A9「判据面写窄」、
//   round114「绝不自动填值」零守卫 ⇒ 变异回灌证明 0 条转红）。本套件就是来堵这个洞的：
//   **凡是写进定案的 UI 约束，必须有一条断言跟着。**
//
// ===== 判什么（三段，全部对应李老师的原话）=====
//   A 段 · 专业指标**不得**进入输入区（原话：「这些本身是咱们计算出来的，不是让客户自己填出来的」）
//   B 段 · 业态预设必须**平铺**（原话：「业态预设里面只有川菜 中餐。还有一个不确定 手填全部」）
//   C 段 · 主结论卡在场且**不自造判定**（原话：「反推到底要推出什么指标……99% 的人听了都会不知所措」）
//   D 段 · 术语必须餐饮化（原话：「房租成本率，99% 的人听了都会不知所措」）
//
// ===== 判据设计原则（本仓 R232 系列纪律，逐条落实）=====
//   ① **判行为不判字面**：不数「有没有 hint-fold 这种词」，而是解析出
//      「input 的 value 绑定 / 函数体 / 术语取值」这些**结构**，再验关系成立。
//   ② **必须剥注释**：本轮代码里大量注释引用了 `revRentRate`（解释为什么删它），
//      不剥注释 ⇒ A 段会被自己的注释判红（**反向伤害二型**：把正确实现当缺陷）。
//      wxml 同样要剥 `<!-- -->`。
//   ③ **自失效护栏**（R182）：扫描面一旦被写窄，`0 个违规` 会**恒绿**
//      ⇒ 每组都配「扫描面非退化」+「关键锚点在场」两道检查。
//   ④ **负样本互证**（V 段）：把旧写法喂给同一份判据，必须**恰在目标断言名上转红**。
//
// ⚠️ C3 只禁 `levelOf` / `>=` / `<=`，**不禁 `>` `<`**：
//     `verdictOf` 里必然有箭头函数 `=>`，禁 `>` 会把正确实现判红（同 ② 的反向伤害）。
//
// 运行：node tools/check_m2_biz_inputs.js   （由 verify_all.js 的 [m2-biz-inputs] 套件调用）

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PAGE_JS = 'subpkg/tools/sandbox/index.js';
const PAGE_WXML = 'subpkg/tools/sandbox/index.wxml';
const TERMS_REL = 'miniprogram/i18n/terms.js';
const PRESET_REL = 'utils/bizPreset.js';

let pass = 0, failN = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  ✅ ${name}${detail ? ' —— ' + detail : ''}`); }
  else { failN++; console.log(`  ❌ ${name}${detail ? ' —— ' + detail : ''}`); }
}
const sec = (t) => console.log(`\n===== ${t} =====`);
const readRel = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// ============ 工具 ============
const BT = String.fromCharCode(96);

/** 引号感知剥 JS 注释（剥行/块注释，保留字符串字面量）。 */
function stripJs(s) {
  let out = '', i = 0, q = null;
  while (i < s.length) {
    const c = s[i], n = s[i + 1];
    if (q) {
      out += c;
      if (c === '\\') { out += n || ''; i += 2; continue; }
      if (c === q) q = null;
      i++; continue;
    }
    if (c === '"' || c === "'" || c === BT) { q = c; out += c; i++; continue; }
    if (c === '/' && n === '/') { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') { i += 2; while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i++; i += 2; continue; }
    out += c; i++;
  }
  return out;
}

/** 剥 wxml 注释 `<!-- … -->`。 */
function stripWxml(s) { return s.replace(/<!--[\s\S]*?-->/g, ''); }

/** 取具名函数的函数体（花括号配平）。⚠️ 锚**定义**不锚调用。 */
function bodyOf(src, name) {
  const re = new RegExp('(^|[^\\w.$])' + name + '\\s*\\(', 'm');
  const m = re.exec(src);
  if (!m) return null;
  const b = src.indexOf('{', m.index + m[0].length - 1);
  if (b < 0) return null;
  let d = 0;
  for (let k = b; k < src.length; k++) {
    if (src[k] === '{') d++;
    else if (src[k] === '}') { d--; if (d === 0) return src.slice(b, k + 1); }
  }
  return null;
}

/** 取出 wxml 中每个 `<input>` 的 `value="…"` 绑定字段（如 `{{areaNum}}` → `areaNum`）。 */
function inputBinds(wxml) {
  const out = [];
  const re = /<input\b[^>]*>/g;
  let m;
  while ((m = re.exec(wxml))) {
    const v = /value\s*=\s*"\{\{\s*([^}]+?)\s*\}\}"/.exec(m[0]);
    if (v) out.push(v[1]);
  }
  return out;
}

/** 取 terms.js 里 `m2: { … }` 段中某个标量键的值（`'…'` 字面量）。 */
function m2Scalar(termsSrc, key) {
  const re = new RegExp('\\b' + key + "\\s*:\\s*'([^']*)'");
  const m = re.exec(termsSrc);
  return m ? m[1] : null;
}

// 🔴 输入区禁用的专业指标字段（R223 §3.2 明令：L1/L2 严禁作输入，只可降级为输出）。
//    用**字段名单**而不是中文名匹配 —— 中文名会随术语改名漂移，字段名是结构事实。
//
// 🔴🔴 R234-实测修订：首版这里只列了 `revRentRate`/`revPixelEff`（我自己删掉的那两个），
//    结果 L3 里**原封不动**的 `pixelEffYuan`（坪效）/ `turnNum`（翻台率）一个都没扫到 ——
//    李老师点名的三个专业指标（坪效/翻台率/客单价）里，两个**仍在输入区**，守卫却全绿。
//    根因：**判据判的是「我改过什么」，而不是「需求要什么」**。
//    更糟的是实测发现 `turnNum` 是**纯死输入**（引擎根本不收 turn 参数，
//    用户填了会触发重算却对任何结果零影响）—— 这类比"填了就算错"还坏。
// ⇒ 修法：① 名单补全历史存量字段；② 再加 A-⑥ **输入白名单**（fail-closed），
//    让"新增任何输入框"都必须先登记用途，逼人先想清楚这数是用户填的还是咱们算的。
const BAN_INPUTS = ['revRentRate', 'revPixelEff', 'pixelEffYuan', 'turnNum'];

// 🔴 R234-实测新增：输入字段**白名单**（fail-closed）。每一项必须写明"引擎要不要它、拿去做什么"。
//    登记新输入框前先回答一句话：**这个数是客户手里的，还是咱们算出来的？**
//    后者一律不许进输入区（李老师原话：「这些本身是咱们计算出来的，不是让客户自己填出来的」）。
const ALLOW_INPUTS = {
  areaNum: '面积(㎡) → 座位估算 + 快照；客户现场量得到',
  avgPriceYuan: '人均消费 → rev_price_fen（反推算客流必需）；老板自己定售价，填得出',
  cityIdx: '城市层级 picker（枚举，非专业指标）',
  expectYuan: '预计月营业额 → expected_revenue_fen（仅正向、选填）',
  headcountNum: '员工数 → labor 固定项；老板自己排班，填得出',
  // ⚠️ R296 拍1：`laborUnitYuan`（员工月均工资）**输入框已删**（人工改「直接填总额」），
  //   此字段降级为**内部兜底**（选预设时带出、无 UI）—— 白名单条目保留（数据字段仍在）。
  laborUnitYuan: '（已无输入框）单人月人工单价 → labor 兜底；今由预设自动带出',
  // 🔴 R296 拍1/2/3（2026-10-14）：替换「每月固定支出」明细表的结构化固定成本输入。
  laborTotalYuan: '人工每月总额(元) → labor 固定项（不乘人数）；老板自己填实际工资合计',
  // 🔴 R350：活动形态入口（满减/团购/代金券折算成「每 100 实收多少」）。
  //   客户填：他能从收银机/团购后台看到实际到账；不是咱们算的。
  promoRealPct: '每 100 元实收(元) 0-100 → 折成折扣系数 d=实收率/100 供活动卡算；留空则按折扣档',
  // 🔴 R370（纯堂食·缩小为保本门槛）：新增「商家出资活动成本率」输入（赠送/奖品/自贴券占实收）
  promoCostPct: '活动成本率(%) → 与实收率一起算活动期边际贡献；老板从活动台账/采购能算出',
  // 🔴 D3-C（2026-10-27）：界面把水、电合并为 `energyYuan` 单框；waterYuan/electricYuan 仅装配层向后兼容（已无输入框）。
  energyYuan: '水电合计(元/月) → utility 固定项；有账单填近 3 月月均（水+电），没有留空走参考值',
  gasYuan: '燃气费(元/月，可选) → 与水电合计一起进 utility；无燃气业态留空',
  waterYuan: '（已并入 energyYuan 水电合计，仅装配层向后兼容；无输入框）',
  electricYuan: '（已并入 energyYuan 水电合计，仅装配层向后兼容；无输入框）',
  manageYuan: '管理费(元/月，选填) → manage 固定项；非加盟店留空 = 不评',
  // 🔴 R944-2b：推广/广告费（每月）—— 新固定项 key=promo + 新指标「推广费占比」；老板从平台/推广后台看得到
  promoYuan: '推广/广告费(元/月，选填) → promo 固定项（新指标 promo）；线上推广/探店/传单等每月持续花的钱',
  marginPct: '菜品毛利率 → gross_margin_pct（核心口径，由菜品成本推出或选填）',
  openDaysNum: '每月开门天数 → 正向 valid_days / 反向 open_days（同一份用户输入，两个 Tab 共用）；老板自己定',
  planName: '方案名（快照用，非测算入参）',
  presetIdx: '业态预设 picker（枚举，非专业指标）',
  rentYuan: '月租金 → fixed_items.rent；房东报价，填得出',
  otherPctNum: '其他杂支占营业额 %（R525 方案 B）→ 经 feeOverrides.other 覆盖预设的 2%；0/留空 = 不算这项；老板可判断自家有没有这笔',
  targetYuan: '目标月利润 → target_profit_fen；老板自己定目标',
  // 🔴 2026-10-12（round279d #12 多渠道毛利率）：以下 8 个均为「分渠道」用户输入框，统一走 onChannelInput，
  //   属用户手填/可改值（非参考值、非引擎推导注入），按本守卫纪律登记用途。
  'channel.takeawayRatio': '外卖营收占比(%) → 与团购占比一起折算综合毛利率；用户按门店实际外卖单量填',
  'channel.groupRatio': '团购营收占比(%) → 与外卖占比一起折算综合毛利率；用户按门店实际团购单量填',
  'channel.platformRate': '外卖平台抽成(%) → 加权进挂钩费率；**留空 = 按 CHANNEL_REF 参考值 20 算并打 ※**，填 0 = 真没有（R546）',
  'channel.packRate': '外卖包装 + 配送(%) → 加权进挂钩费率；留空 = 参考值 3 并打 ※，填 0 = 真没有（R546）',
  'channel.discountRate': '团购比原价便宜(%)= 折扣掉的比例；留空 = 参考值 30（＝7 折）并打 ※，填 0 = 真不打折（R546）',
  'channel.groupPlatformRate': '团购平台抽成(%) → 加权进挂钩费率；留空 = 参考值 5 并打 ※，填 0 = 真没有（R546）',
  'channel.takeawayOverride': '外卖净毛利率手动覆盖(%) → 选填，覆盖推导值',
  'channel.groupOverride': '团购净毛利率手动覆盖(%) → 选填，覆盖推导值',
  // 🔴 R296b（渠道佣金改造）：新增「刷卡/扫码费率」输入（占**总流水**%），用户手填不可推导 ⇒ 登记。
  'channel.cardRate': '刷卡/扫码费率(%) → 直接进挂钩费率（占总流水%）；用户按收单机构费率填',
  // 🔴 2026-10-12（round279e · A 初始总投入回本）：非引擎入参，纯前端派生回本月数（复用 paybackCash 一次除法），
  //   用户手填的一次性总投入（含转让费/装修/设备/加盟）；引擎零改。
  'initialInvestYuan': '初始总投入(含转让费/装修/设备/加盟) → 纯前端派生回本月数，非引擎入参；用户手填',
  // 🔴 R926ak：开店要投多少 —— 首批货款/开办杂费（只展示「开店要投多少」合计，不入引擎口径；用户手填）
  'stockYuan': '首批货款/物料(元) → 只进「开店要投多少」合计，不参与保本/回本；老板手填',
  'openingYuan': '开办/不可预见(元，选填) → 只进「开店要投多少」合计，不自动计；老板手填',
};
const FOR_ITEM = /^item\./;   // wx:for 里的行内输入（费用明细 / 建店投入明细），按行登记不过逐个枚举

const jsRaw = readRel(PAGE_JS);
const wxmlRaw = readRel(PAGE_WXML);
const termsRaw = readRel(TERMS_REL);
const presetRaw = readRel(PRESET_REL);
const js = stripJs(jsRaw);
const wx = stripWxml(wxmlRaw);

// ============ P 前置：扫描面非退化（自失效护栏 ①）============
sec('P 前置：扫描面非退化（否则 A/B/C 会静默恒绿）');
const binds = inputBinds(wx);
check('P-① 两个面文件可读且非空', jsRaw.length > 1000 && wxmlRaw.length > 1000,
  `index.js ${jsRaw.length} 字符 · index.wxml ${wxmlRaw.length} 字符`);
// ⚠️ 下界 = **实测值**（6），不是"展开后行数"：wxml 里 wx:for 只写一个 `<input>` 标签。
check('P-② wxml 里带 value 绑定的 `<input>` ≥ 6（提取器没被写窄）',
  binds.length >= 6, `${binds.length} 个`);
check('P-③ terms.js / bizPreset.js 可读', termsRaw.length > 1000 && presetRaw.length > 1000,
  `terms ${termsRaw.length} 字符 · bizPreset ${presetRaw.length} 字符`);

// ============ A 主判据：专业指标不得进入输入区 ============
sec('A 主判据：坪效 / 目标租金率 不得出现在输入区（R223 §3.2 落守）');
const hitInputs = binds.filter((b) => BAN_INPUTS.indexOf(b) >= 0);
check('A-① wxml 的 input value 绑定**零**专业指标字段',
  hitInputs.length === 0, hitInputs.length ? `越界：${hitInputs.join('、')}` : `受检 ${binds.length} 个绑定`);
// ⚠️ ② 是防"只删了输入框、字段还留着" —— 那样下次有人加回来只需要一行。
const jsBanHits = BAN_INPUTS.filter((k) => new RegExp('\\b' + k + '\\s*:').test(js));
check('A-② index.js（剥注释）**不得再声明**这些字段',
  jsBanHits.length === 0, jsBanHits.length ? `残留声明：${jsBanHits.join('、')}` : '零残留（删输入也删字段）');
const handlerHits = ['onRevRentRate', 'onRevPixelEff'].filter((h) => new RegExp('\\b' + h + '\\s*\\(').test(js));
check('A-③ 不得残留孤立 handler（防"UI 删了、逻辑还在"）',
  handlerHits.length === 0, handlerHits.length ? `残留 handler：${handlerHits.join('、')}` : '零残留 handler');
// 自失效护栏 ②：关键锚点必须在场 —— 证明租金率**改由系统派生**而不是"干脆不算了"。
check('A-④ 关键锚点 `rentRateDefault()` 在场（租金率改由系统按行规派生）',
  !!bodyOf(js, 'rentRateDefault'), bodyOf(js, 'rentRateDefault') ? '函数体可解析' : '未找到定义');
const bpp = bodyOf(js, 'buildPresetParam') || '';
check('A-⑤ `buildPresetParam` 内 `target_rent_rate` 取自 `rentRateDefault()`（不是用户输入）',
  /target_rent_rate\s*:\s*this\.rentRateDefault\(\)/.test(bpp),
  /target_rent_rate\s*:/.test(bpp) ? (bpp.match(/target_rent_rate\s*:[^,\n]*/) || [''])[0].trim() : '未找到该字段');
// 🔴🔴 A-⑥ 白名单制（R234-实测新增）：这是**唯一能防住「死输入」**的一道 ——
//    BAN_INPUTS 是黑名单，只能拦"已知的历史错误"；新增一个从未见过的专用指标输入框
//    （比如 `tableTurnoverYuan`）黑名单照样放行。白名单下，未登记即红 ⇒ 逼人先登记用途。
const unknownInputs = binds.filter((b) => !ALLOW_INPUTS[b] && !FOR_ITEM.test(b));
check('A-⑥ 每个输入字段都已登记用途（未登记即红 ⇒ 防"填了没用的死输入"）',
  unknownInputs.length === 0,
  unknownInputs.length ? `未登记：${unknownInputs.join('、')} ⇒ 先在 ALLOW_INPUTS 写明"这数是客户填的还是咱们算的"`
    : `已登记 ${binds.filter((b) => ALLOW_INPUTS[b]).length} 项 + ${binds.filter((b) => FOR_ITEM.test(b)).length} 项行内明细`);
// 🔴🔴 A-⑧（R237 新增；R526 语义更新）：`seats` 只能从**单一出参口**取值。
//   沿革：R237 曾要求 `seats = 桌数 × 单桌座位数`（用于算翻台率）；R525 删座位数、R526 删桌数后，
//   本页已无任何座位口径输入 ⇒ `seatsNow()` **恒返回 0**（正向引擎不读该字段、validate 对 forward 也不校验）。
//   判据保留、只是守的东西变了：`seats: <rhs>` 的右值**只允许两种形态**（白名单制）——
//     ① `this.seatsNow()` —— 唯一出参口（现在恒 0）
//     ② `<标识符>.seats`   —— **透传**上一层已构造好的 payload，不是新出参口
//   为什么还留着这条：一旦有人在这里临时写个表达式（"先按面积估个座位吧"），就会**悄悄改变引擎口径**
//   而页面没有任何变化 —— 与当年"漏乘单桌座位数导致周转结论偏大"是同一类静默错。
//   ⚠️ 形态 ② 是判据自身的修正留痕（R237 首版把 `seats: p.seats` 误判成第二处换算点 ⇒ 直接判红；
//      属**我方判据错**，按 R181i「守卫红先怀疑自己」修的）。
//   反例（下列写法必须判红，见 §九变异回灌）：
//      `seats: Math.floor(Number(this.data.area))`（临时按面积估）
//      `seats: Number(this.data.seatsNum)`（残留旧字段名）
//      `seats: 20`（写死常量）
const seatsAssigns = (js.match(/\bseats\s*:[^,\n]*/g) || []).map((s) => s.trim());
const seatsRhs = seatsAssigns.map((s) => s.replace(/^seats\s*:\s*/, '').trim());
const seatsViaNow = seatsRhs.filter((r) => /^this\.seatsNow\(\)/.test(r));
const seatsViaPass = seatsRhs.filter((r) => /^[A-Za-z_$][\w$]*\.seats$/.test(r));
const badSeats = seatsRhs.filter((r) => seatsViaNow.indexOf(r) < 0 && seatsViaPass.indexOf(r) < 0);
// 🔴 R296-E：删除首页 reverse 死代码后，`seats:` 合法赋值由 ≥4 降为 2（buildPresetParam 内 `this.seatsNow()`
//   + onCalcPresetFwd 内 `p.seats` 透传）。自退化护栏同步下调（不因清理死代码而假红）；
//   核心红线不变 —— 任一右值不是「换算点 / 透传」即红，且必须至少保留 1 个换算点。
check('A-⑧ 🔴 `seats:` 右值只允许 `this.seatsNow()` 或透传 `<obj>.seats`（漏乘 / 写死 / 残留旧字段即红）',
  seatsAssigns.length >= 2 && seatsViaNow.length >= 1 && badSeats.length === 0,
  `受检 ${seatsAssigns.length} 处（换算 ${seatsViaNow.length} + 透传 ${seatsViaPass.length}）`
    + (badSeats.length ? ` ⇒ 越界：${badSeats.join(' | ')}` : '，全部合规'));

// 自失效护栏 ③：白名单不能是空壳（否则 A-⑥ 会把一切判红却看起来"很严"）。
check('A-⑦ 白名单本身非退化（条目数 ≥ 10，且与实扫绑定有交集）',
  Object.keys(ALLOW_INPUTS).length >= 10
  && binds.some((b) => ALLOW_INPUTS[b]),
  `白名单 ${Object.keys(ALLOW_INPUTS).length} 项 · 命中 ${binds.filter((b) => ALLOW_INPUTS[b]).length} 项`);

// ============ B 主判据：业态预设平铺 ============
sec('B 主判据：业态预设必须平铺（不再先问"你属于哪个大类"）');
const spo = bodyOf(js, 'syncPresetOptions');
check('B-⓪ `syncPresetOptions` 函数体**可解析**（解析不到即判红，否则 B-①/② 恒真）',
  !!spo, spo ? `函数体 ${spo.length} 字符` : '未找到定义');
// 🔴 判**行为**：按 bizKey 过滤 = 两级 picker = 李老师看到的"只剩 1 项"。
const hasBizFilter = !!spo && /\.filter\s*\(/.test(spo) && /\bbizKey\b/.test(spo);
check('B-① 函数体内**不得**按 `bizKey` 过滤选项（否则又变回两级 picker）',
  !hasBizFilter, hasBizFilter ? '发现 .filter( 与 bizKey 同现 ⇒ 又在做类内过滤' : '无 bizKey 过滤（6 项全给）');
// 正向：选项必须来自 BIZ_PRESETS **整体**（map 出全部，而不是先筛后 map）。
// 🔴 R438（李老师 2026-10-22）：B-② 从「只许整体 map」放宽为「整体 map，或展示白名单筛」。
//   为什么放宽（不是迎合代码，是原判据过严）：
//   原判据用「禁一切 filter」来反证 B-①（防两级 picker），但它连带禁止了**白名单筛**。
//   而白名单筛是产品决策：14 个预设只映射 4 个 bizKey，光 dining 就占 5 个
//   （川菜/湘菜/粤菜/家常/其他）⇒ 选哪个算出来一样，李老师原话「选择更细的二级也没意义」。
//   区分点：B-① 禁的是「按 bizKey 筛」（选中餐只剩 1 项）；白名单筛**不按 bizKey 筛**。
//   ⇒ 放宽同时**加一道更强的守**：白名单必须覆盖全部 4 个 bizKey（否则等于把某个业态藏没了）。
const _BP = require('../utils/bizPreset.js').BIZ_PRESETS;
const _spoFlat = (spo || '').replace(/\s+/g, ' ');
const _isWholeMap = /BIZ_PRESETS\s*\.\s*map/.test(_spoFlat);
const _wlMatch = (spo || '').match(/DISPLAY_KEYS\s*=\s*\[([^\]]+)\]/);
const _wlKeys = _wlMatch ? ((_wlMatch[1].match(/'([^']+)'/g) || []).map((s) => s.replace(/'/g, ''))) : [];
const _isWhitelist = /BIZ_PRESETS\s*\.\s*filter/.test(_spoFlat) && _wlKeys.length > 0;
const _covered = new Set(_wlKeys.map((k) => ((_BP.find((p) => p.presetKey === k) || {}).bizKey)).filter(Boolean));
const _coversAll = _covered.size >= 4;
check('B-② 选项来自 `BIZ_PRESETS`（整体 map｜或白名单筛且白名单覆盖 4 大业态）',
  !!spo && (_isWholeMap || (_isWhitelist && _coversAll)),
  !!spo
    ? (_isWholeMap ? '整体 map' : ('白名单 ' + _wlKeys.length + ' 项覆盖 ' + _covered.size + ' 个业态'))
    : 'N/A');
const op = bodyOf(js, 'onPreset') || '';
check('B-③ 选完预设必须回写 `bizIdx`（否则参考带停在旧业态，且零报错）',
  /\bbizIdx\b/.test(op), /\bbizIdx\b/.test(op) ? 'onPreset 内有 bizIdx' : '未回写 bizIdx ⇒ 换业态后行规不跟');
check('B-④ `bizKeyOfPreset` 被 require 且被调用（4 大类的映射只有一处）',
  /bizKeyOfPreset/.test(js) && /bizKeyOfPreset\s*\(/.test(js) && /bizKeyOfPreset/.test(presetRaw),
  '页面引用 + 参数包导出均在位');

// ============ C 主判据：判定必须**可见且是中文**（结论卡与明细表已合并） ============
// 🔴 R543（李老师 2026-10-27）：「健不健康有两处体现，保留最下面的『你的经营指标对照』就行了，
//   这个本身就有过低/优秀这些参数」。⇒ 原「你这个店健不健康」卡**整卡删除**（与下表同一批 6 项、
//   同一批 level，属重复；且那 6 行渲染的是英文枚举 good/ok/warn/bad，老板看不懂）。
//   ⚠️ 判据不能因为卡片没了就删掉 —— 它守的是「判定要看得见、且必须是中文」这条契约，
//      只是锚点从「卡片」改到「表格」：中文等级 + 禁止裸英文枚举 + 颜色图例。
sec('C 主判据：判定可见且为中文（指标对照表）');
const vo = bodyOf(js, 'verdictOf');
check('C-⓪ `verdictOf` 函数体可解析', !!vo, vo ? `函数体 ${vo.length} 字符` : '未找到定义');
// 🔴 三要素**逐条**判，而不是"页面里有 {{verdict.x}} 就算在场"：
//    首版判据写成了后者 ⇒ 变异 ⑤（只删判定等级那一行）**实测没转红** —— 页面里还有
//    `{{verdict.mine}}` 等 3 处绑定，正则照样命中 ⇒ 判据恒绿。
//    ⇒ 主结论卡的**本体是判定**，等级 / 等级文案 / 标题 缺任何一个都不算"结论先给判定"。
check('C-①a 指标对照表渲染中文等级 `{{item.levelName}}`',
  /\{\{item\.levelName\}\}/.test(wx), /\{\{item\.levelName\}\}/.test(wx) ? '在场' : '缺失 ⇒ 只剩英文枚举');
// 🔴 反向判据（R543 真机问题的正身）：等级**不得**以裸英文当文字渲染。
//   原「健不健康」卡写的是 `{{item.level}}` ⇒ 屏上直接出现 bad / good / ok / warn。
//   样式类 `lv-{{item.level}}` 不算（那是 class，不显示）。只判「作为文本节点出现」。
check('C-①b 不得把英文枚举当文字渲染（`<text>{{item.level}}</text>`）',
  !/<text[^>]*>\{\{item\.level\}\}<\/text>/.test(wx), '零裸英文等级');
// 🔴 #7（round272）术语改名：主结论卡标题键由 `verdictTitle` 改为 `verdictHealthTitle`
//   （含义从「租金贵不贵」拓宽为「铺子健不健康」综合健康度）。terms.js 里 `verdictTitle` 已成孤儿键，
//   wxml 实际用的是 `verdictHealthTitle` ⇒ 判据须跟新键，否则恒红（判据过期，非代码回退）。
// 标题 + 颜色图例（图例说明颜色含义，李老师原话：「要么你标好了是红的白的绿的，用什么颜色表示什么」）
check('C-①c 表格有标题 `{{t.secIndicators}}` 且有颜色图例（ind-legend）',
  /\{\{t\.secIndicators\}\}/.test(wx) && /class="ind-legend"/.test(wx),
  /\{\{t\.secIndicators\}\}/.test(wx) && /class="ind-legend"/.test(wx) ? '标题与图例均在场' : '缺标题或缺颜色图例');
// 🔴 判据：判定等级必须来自引擎 indicators，前端**不能自己再判一遍**。
check('C-② `verdictOf` 内**不得**调用 `levelOf`（判定不自造）',
  !!vo && !/\blevelOf\s*\(/.test(vo), !!vo && /\blevelOf\s*\(/.test(vo) ? '发现自造判定' : '零自造（只读引擎 level）');
check('C-③ `verdictOf` 内**不得**出现阈值比较（`>=` / `<=`）',
  !!vo && !/(>=|<=)/.test(vo), !!vo && /(>=|<=)/.test(vo) ? '发现阈值比较 ⇒ 又造了一份判据' : '零阈值比较');
// 🔴 #7（round272）设计变更：主结论由「单锚房租」改为「6 项指标里最差 level」综合健康度。
//   旧判据 C-④（必须含 'rent' 单键）已与当前实现对不上 ⇒ 更新为「必须按 worst-of-6 综合，不回退单指标」。
//   ⚠️ 这是**判据过期**不是代码回退：verdictOf 现在遍历全部 indicators 取最坏（index.js:1279-1297），正是 #7 要的。
//   鉴別力：若有人把 verdictOf 改回 `return {level:'good',…}`（永远绿、不看指标），`rank`/`worst` 任一缺失即红。
check('C-④ `verdictOf` 按「6 项里最差 level」综合判定（#7 综合健康度，不单锚 rent）',
  !!vo && /rank\s*[:=]/.test(vo) && /\bworst\b/.test(vo),
  !!vo ? (/rank\s*[:=]/.test(vo) && /\bworst\b/.test(vo) ? '已按 worst-of-6 综合' : '未见 rank/worst 逻辑 ⇒ 可能退回单指标') : 'N/A');

// ============ D 主判据：术语餐饮化 ============
sec('D 主判据：结论与术语必须是餐饮人听得懂的话');
const RES_KEYS = ['resBreakMonthly', 'resBreakDaily', 'resTargetMonthly', 'resTargetDaily'];
const badRes = RES_KEYS.filter((k) => {
  const v = m2Scalar(termsRaw, k);
  return v == null || /营收/.test(v);
});
check('D-① 结论四项文案**不含**「营收」这类财务书面词',
  badRes.length === 0,
  badRes.length ? `仍含：${badRes.map((k) => k + '=' + m2Scalar(termsRaw, k)).join('、')}`
    : RES_KEYS.map((k) => m2Scalar(termsRaw, k)).join(' / '));
const tf = m2Scalar(termsRaw, 'tabForward'), tr = m2Scalar(termsRaw, 'tabReverse');
check('D-② Tab 名是「已有铺面 / 寻找铺面」（不得退回算法词）',
  tf === '已有铺面' && tr === '寻找铺面', `${tf} / ${tr}`);
// 🔴 「占比」没有宾语（占什么的比？）⇒ 必须带上"营业额"三个字。
// ⚠️ 必须**限定在 `indNames` 块内**取 —— `rent` 这个键名在 terms.js 里还有别的出处
//    （`fixedItems.rent='月房租（元）'` 等），全文件正则会抓到不相干的那一个
//    ⇒ 首版实测就误报了一次：**守卫红时先怀疑判据**，别急着改实现。
const indNamesBlock = (termsRaw.match(/\bindNames\s*:\s*\{[^}]*\}/) || [''])[0];
const rentName = (indNamesBlock.match(/\brent\s*:\s*'([^']*)'/) || [])[1] || '';
check('D-③ 房租指标名**带宾语**（不是光秃秃的「房租占比」）',
  !!indNamesBlock && rentName.indexOf('营业额') >= 0,
  indNamesBlock ? `indNames.rent = ${rentName}` : '未解析到 indNames 块（判据失效）⇒ 判红');

// ============ V 负样本互证（证明 A/B/C 不是恒绿）============
sec('V 负样本互证：旧写法喂给同一份判据，必须**转红**');
// V1：把专业指标塞回 input ⇒ A-① 必须红
const badWxml = '<input class="row-in" value="{{revRentRate}}" bindinput="onRevRentRate" />';
const v1Hit = inputBinds(stripWxml(badWxml)).filter((b) => BAN_INPUTS.indexOf(b) >= 0);
check('V-① 负样本（input 绑 revRentRate）会被 A-① 判红', v1Hit.length === 1,
  v1Hit.length === 1 ? `恰报 [${v1Hit.join(',')}]` : `未报（判据失效）=[${v1Hit.join(',')}]`);
// V2：两级 picker 写法 ⇒ B-① 必须红
const badSpo = 'syncPresetOptions() { const bizKey = this.data.t.bizTypes[this.data.bizIdx].key;'
  + ' const opts = BIZ_PRESETS.filter((p) => p.bizKey === bizKey).map((p) => p); }';
const v2Red = /\.filter\s*\(/.test(badSpo) && /\bbizKey\b/.test(badSpo);
check('V-② 负样本（按 bizKey 过滤）会被 B-① 判红', v2Red, v2Red ? '已报红' : '未报（判据失效）');
// V3：正样本（平铺）⇒ B-① 不得误报
const okSpo = 'syncPresetOptions() { const opts = BIZ_PRESETS.map((p) => ({ key: p.presetKey })); }';
const v3Red = /\.filter\s*\(/.test(okSpo) && /\bbizKey\b/.test(okSpo);
check('V-③ 正样本（BIZ_PRESETS 整体 map）**不误报**（防反向伤害）', !v3Red,
  v3Red ? '🔴 把正确实现判红了' : '未误报');
// V4：自造判定 ⇒ C-② 必须红
const badVo = 'verdictOf(list) { const lv = levelOf(pct, lo, hi, "cost"); return lv; }';
check('V-④ 负样本（verdictOf 内调 levelOf）会被 C-② 判红', /\blevelOf\s*\(/.test(badVo),
  /\blevelOf\s*\(/.test(badVo) ? '已报红' : '未报（判据失效）');
// 🔴 V5（R234-实测新增）：**历史存量**专业指标字段塞回 input ⇒ A-① 必须红。
//   首版没有这条负样本，所以"名单只覆盖我删过的字段"这个洞**一直没被发现** ——
//   负样本必须覆盖"我没想到的那一类"，否则它只是给已修的 bug 补一张合格证。
const v5Hit = inputBinds(stripWxml('<input class="row-in" value="{{pixelEffYuan}}" bindinput="onPixelEff" />'))
  .filter((b) => BAN_INPUTS.indexOf(b) >= 0);
check('V-⑤ 负样本（input 绑历史字段 pixelEffYuan）会被 A-① 判红', v5Hit.length === 1,
  v5Hit.length === 1 ? `恰报 [${v5Hit.join(',')}]` : `未报（判据失效）=[${v5Hit.join(',')}]`);
// V6：未登记的新字段 ⇒ A-⑥ 必须红（证明白名单真的是 fail-closed）
const v6Unknown = ['tableTurnoverYuan'].filter((b) => !ALLOW_INPUTS[b] && !FOR_ITEM.test(b));
check('V-⑥ 负样本（未登记的新字段 tableTurnoverYuan）会被 A-⑥ 判红', v6Unknown.length === 1,
  v6Unknown.length === 1 ? '已报红' : '未报（白名单失效）');
// V7：正样本（已登记的合法字段）⇒ A-⑥ **不得**误报（防反向伤害二型）
//   🔴 R525 删 `seatsPerTableNum`、R526 删 `tablesNum` ⇒ 正样本改用仍在的合法字段（`headcountNum`）。
const v7Ok = ['headcountNum', 'otherPctNum', 'avgPriceYuan', 'rentYuan'].filter((b) => !ALLOW_INPUTS[b]);
check('V-⑦ 正样本（已登记字段 headcountNum/otherPctNum/avgPriceYuan/rentYuan）**不误报**', v7Ok.length === 0,
  v7Ok.length ? `🔴 把合法字段判红了：${v7Ok.join('、')}` : '未误报');
// V8（#7 配套）：把 verdictOf 退化成「永远绿、不看指标」喂给 C-④ 新判据，必须转红
//   ⇒ 证明 C-④ 不是假绿（否则"任意永远绿的实现"都会过）。
const badVo2 = 'verdictOf(list) { return { level: "good", levelName: "划算", note: "" }; }';
const v8Red = /rank\s*[:=]/.test(badVo2) && /\bworst\b/.test(badVo2);
check('V-⑧ 负样本（verdictOf 退化成永远绿、无 rank/worst）会被 C-④ 判红',
  !v8Red, v8Red ? '🔴 把退化实现漏过了' : '已报红（C-④ 非假绿）');

// ============ F · A 区派生指标（只剩「每天来多少人」；翻台率 R525 已下线）============
sec('F · A 区派生指标 crowdOf：口径同源 + fail-closed');
// 🔴 沿革：round273 曾给「已有铺面」补齐「每天来多少人 / 一天翻几台」两项；R525（李老师 2026-10-27
//   「这里不考虑翻台率这个事情。去了这个」）把翻台率整条链下线 —— 输入（单桌座位数）、派生（turn）、
//   展示（一天得翻几台 / 共多少座位）全部移除。
//   ⇒ 守卫随之改判**新意图**（不是放宽）：F-③ 由"turn 必须 = 来客÷座位"改为"**不得再产出 turn**"，
//      F-④ 的 fail-closed 收窄为只守「人均消费 > 0」。仍保留 F-②（每天来客口径）、F-⑤（只在 A 区渲染）
//      与两个负样本，防的是"哪天有人把翻台率偷偷加回来"和"删掉 fail-closed 恒出数"。
const crowdFn = (js.match(/crowdOf\s*\([^)]*\)\s*\{([\s\S]*?)\n  \}/) || [])[1] || '';
check('F-① 页面存在 `crowdOf(result)`（A 区客流指标的**唯一**派生处）',
  /crowdOf\s*\(/.test(js), crowdFn ? `抓到函数体 ${crowdFn.length} 字符` : '未抓到函数体');
check('F-② 每天来客 = 日均营业额 ÷ 人均消费（ceil，人不能是小数）',
  /breakPeople\s*=\s*Math\.ceil\(\s*bd\s*\/\s*price\s*\)/.test(crowdFn)
  && /targetPeople\s*=\s*Math\.ceil\(\s*td\s*\/\s*price\s*\)/.test(crowdFn),
  /bd\s*\/\s*price/.test(crowdFn) ? '除数=人均消费' : '🔴 除的不是人均消费');
check('F-③ 🔴 翻台率已下线：`crowdOf` 不得再产出 `turn` 字段（也不得再引用 seats/座位数）',
  !/\bturn\s*:/.test(crowdFn) && !/\bseats\b/.test(crowdFn),
  /\bturn\s*:/.test(crowdFn) ? '🔴 turn 又回来了（李老师已明确不做翻台率）'
    : (/\bseats\b/.test(crowdFn) ? '🔴 仍在引用 seats（座位数已不是输入口径）' : '已下线，只剩「每天来多少人」'));
check('F-④ fail-closed：人均消费 ≤0 ⇒ 返回 null（**不给假数**）',
  /!\s*\(price\s*>\s*0\)/.test(crowdFn) && /return null/.test(crowdFn),
  /return null/.test(crowdFn) ? '有 null 兜底' : '🔴 恒出数');
check('F-⑤ 只在「已有铺面」渲染（同一 wx:if 内含 forward 与 crowd，允许夹其他条件）',
  /mode\s*===\s*['"]forward['"][^"}]*crowd/.test(wx),
  /mode\s*===\s*['"]forward['"][^"}]*crowd/.test(wx) ? '已限定 A 区' : '🔴 B 区也会渲染');
// 负样本（防假绿）：把 turn 加回 crowdOf ⇒ F-③ 必须判红
const badCrowd1 = 'crowdOf(r){const p=Number(this.data.avgPriceYuan);const s=this.seatsNow();return {breakPeople:Math.ceil(Number(r.break_even_daily)/p),targetPeople:Math.ceil(Number(r.target_daily)/p),turn:Math.round((Math.ceil(Number(r.target_daily)/p)/s)*100)/100};}';
check('F-⑥ 负样本（把 turn 重新加回 crowdOf）会被 F-③ 判红',
  /\bturn\s*:/.test(badCrowd1),
  /\bturn\s*:/.test(badCrowd1) ? '已报红' : '🔴 把错误实现漏过了');
// 负样本（防假绿）：删掉 fail-closed 恒出数 ⇒ F-④ 必须红
const badCrowd2 = 'crowdOf(r){const price=1;const seats=1;return {breakPeople:1,targetPeople:1,turn:1};}';
check('F-⑦ 负样本（删掉 fail-closed、恒出数）会被 F-④ 判红',
  !(/!\s*\(price\s*>\s*0\)/.test(badCrowd2)),
  /!\s*\(price\s*>\s*0\)/.test(badCrowd2) ? '🔴 把错误实现漏过了' : '已报红');

// ============ G · round276：L2「员工月均工资」必须是**活输入** + A 区坪效/人效口径 ============
sec('G · round276：L2 工资不是死输入 · A 区坪效/人效口径同源');
// 🔴 为什么必须立这一段：round276 李老师真机反馈「一个人每月工资多少——问的是员工的还是顾客的？」
//   顺着这条查出一个**静默错**：L2 那个输入框的值只写进 `data.laborUnitYuan`、
//   **从来没进过算式**（装配器恒读参数包常量）⇒ 老板把工资从 4500 改到 6000，
//   重算照跑、保本点**纹丝不动** —— 这种"改了没反应"比报错更伤信任，且**没有任何东西会报错**。
//   ⇒ 钉死两处：① 页面把值送进装配器；② 装配器**用户值优先、预设兜底**。
const bp = stripJs(presetRaw);
const asmFn = (bp.match(/function assembleItems\s*\([^)]*\)\s*\{([\s\S]*?)\n\}/) || [])[1] || '';
const linBranch = (asmFn.match(/headcount_linear'\)[\s\S]{0,900}?\n\s*\}\s*else\s*if/)
  || asmFn.match(/headcount_linear'([\s\S]{0,900})/)) || [];
const linSrc = String(linBranch[1] || linBranch[0] || '');
check('G-① 页面把 L2「员工月均工资」送进装配器（input 带 laborUnitYuan ⇒ 不是死输入）',
  /laborUnitYuan:\s*Number\(this\.data\.laborUnitYuan\)/.test(js),
  /laborUnitYuan:/.test(js) ? '已送进 input' : '🔴 值只写进 data、从没进算式');
check('G-② 装配器 `headcount_linear` 分支：**用户值优先**、参数包只作兜底（≤0 才回落预设）',
  /const u\s*=\s*Number\(in_\.laborUnitYuan\)/.test(linSrc)
  && /u\s*>\s*0\s*\?\s*u\s*:/.test(linSrc),
  /in_\.laborUnitYuan/.test(linSrc) ? '用户值参与取值' : '🔴 恒读 params.laborUnitYuan（用户改了零影响）');
check('G-③ 兜底仍在（没填 / 非正数 ⇒ 回落参数包预设 ⇒ 既有锚点不漂）',
  /p\.params\s*&&\s*p\.params\.laborUnitYuan\s*\?\s*Number\(p\.params\.laborUnitYuan\.v\)\s*:\s*0/.test(linSrc),
  /p\.params\.laborUnitYuan/.test(linSrc) ? '预设兜底保留' : '🔴 兜底被删 ⇒ 没填就算 0 人工');
// 负样本（防假绿）：把装配器改回「恒读预设」—— 正是 round276 修的那个 bug 本身
const badAsm = "const unit = p.params && p.params.laborUnitYuan ? Number(p.params.laborUnitYuan.v) : 0;";
check('G-④ 负样本（装配器改回恒读参数包预设、无视用户输入）会被 G-② 判红',
  !(/const u\s*=\s*Number\(in_\.laborUnitYuan\)/.test(badAsm) && /u\s*>\s*0\s*\?\s*u\s*:/.test(badAsm)),
  /in_\.laborUnitYuan/.test(badAsm) ? '🔴 把错误实现漏过了' : '已报红');

// ── A 区坪效 / 人效（round223 §3.1 定案里**从来没建过**的两项）──
const effFn = (js.match(/effOf\s*\(\s*\)\s*\{([\s\S]*?)\n  \}/) || [])[1] || '';
check('G-⑤ 页面存在 `effOf()`（A 区坪效/人效的**唯一**派生处）',
  /effOf\s*\(/.test(js), effFn ? `抓到函数体 ${effFn.length} 字符` : '未抓到函数体');
check('G-⑥ 坪效 = 实际月营业额 ÷ 面积（分子必须是**已发生流水**，不是保本额）',
  /const rev\s*=\s*Number\(this\.data\.expectYuan\)/.test(effFn) && /rev\s*\/\s*area/.test(effFn),
  /this\.data\.expectYuan/.test(effFn) ? '分子=实际营业额' : '🔴 分子取错（算出来是保本坪效，不是实际坪效）');
check('G-⑦ 人效 = 实际月营业额 ÷ 员工人数',
  /const head\s*=\s*Number\(this\.data\.headcountNum\)/.test(effFn) && /rev\s*\/\s*head/.test(effFn),
  /rev\s*\/\s*head/.test(effFn) ? '分母=员工人数' : '🔴 人效口径已漂移');
check('G-⑧ fail-closed：没填实际月营业额 ⇒ 返回 null（**不给假数**）',
  /!\s*\(rev\s*>\s*0\)/.test(effFn) && /return null/.test(effFn),
  /return null/.test(effFn) ? '有 null 兜底' : '🔴 恒出数');
check('G-⑨ 只在「已有铺面」渲染（同一 wx:if 内含 forward 与 eff，允许夹其他条件）',
  /mode\s*===\s*['"]forward['"][^"}]*eff\b/.test(wx),
  /mode\s*===\s*['"]forward['"][^"}]*eff\b/.test(wx) ? '已限定 A 区' : '🔴 B 区也会渲染');
// 负样本（防假绿）：拿保本营业额当分子 —— 老板要的是"我这店实际坪效"，不是"保本坪效"
const badEff = 'effOf(){const rev=Number(this.data.result.break_even_monthly);const area=Number(this.data.areaNum);return {rev:String(rev),pixel:String(Math.round(rev/area)),perHead:null};}';
check('G-⑩ 负样本（分子改成**保本营业额** + 删掉 fail-closed）会被 G-⑥/G-⑧ 判红',
  !(/const rev\s*=\s*Number\(this\.data\.expectYuan\)/.test(badEff) && /!\s*\(rev\s*>\s*0\)/.test(badEff)),
  /this\.data\.expectYuan/.test(badEff) ? '🔴 把错误实现漏过了' : '已报红');

// ============ H · round276：兜底品类「其他/通用餐饮」必须落到通用业态（不得静默回落 fastfood）============
sec('H · 兜底品类：选「都不是」⇒ 通用 other 业态（不静默错配 fastfood）');
// 🔴 为什么必须立这一段：李老师 2026-10-12 质疑"开的店不在 6 个预设里怎么选"。
//   抓 onPreset 函数体单独验「空值分支」—— 防止整体 js 上也命中（正常分支也置 bizIsOther）导致误判绿灯。
const onPresetSrc = (js.match(/onPreset\s*\(e\)\s*\{([\s\S]*?)\n  \}/) || [])[1] || '';
//   旧实现：兜底选项 key='' ⇒ `findPreset('')` 回退 `BIZ_PRESETS[0]`（快餐小面）⇒
//   选"都不是"实则按**快餐小面**的参数包 + 正餐业态带出指标，用户完全无感。
//   正确行为：兜底选项 key='other' ⇒ 走 `indicatorRef.BANDS.other`（4 类带的保守并集，标注"未细分行业"）。
const bpMod = (() => { try { return require(path.join(ROOT, 'utils/bizPreset.js')); } catch (e) { return null; } })();
check('H-① 兜底选项 key 是 other（不是空串；空串会静默回落 fastfood）',
  /const full\s*=\s*\[\{\s*key:\s*'other'/.test(js),
  /key:\s*'other'/.test(js) ? '兜底 key=other' : '🔴 兜底仍是空串 key（会静默错配）');
check('H-② onPreset 空值兜底也走 other（presetKey 置 other + bizIsOther 置真）',
  /presetKey:\s*'other'/.test(onPresetSrc) && /bizIsOther:\s*true/.test(onPresetSrc),
  /presetKey:\s*'other'/.test(onPresetSrc) ? '空值兜底=other' : '🔴 空值仍清成空串');
check('H-③ 装配入口 fallback 含 `findPreset(\'other\')`（绝不裸回退 BIZ_PRESETS[0]）',
  /findPreset\(this\.data\.presetKey\)\s*\|\|\s*findPreset\('other'\)\s*\|\|\s*BIZ_PRESETS\[0\]/.test(js),
  '装配 fallback 链路含 other');
check('H-④ BIZ_PRESETS 含 other 预设且 bizKey=other（通用业态有真实参数包，不是空壳）',
  !!bpMod && Array.isArray(bpMod.BIZ_PRESETS)
  && bpMod.BIZ_PRESETS.some((p) => p.presetKey === 'other' && p.bizKey === 'other'),
  bpMod ? `预设数 ${bpMod.BIZ_PRESETS.length}` : 'require 失败');
// 🔴 负样本（防假绿）：把 fallback 退化回旧式 `findPreset(x) || BIZ_PRESETS[0]`（正是静默错配的根），必须被 H-③ 判红
const badFb = 'const preset = findPreset(this.data.presetKey) || BIZ_PRESETS[0];';
check('H-⑤ 负样本（fallback 退化成裸 || BIZ_PRESETS[0]）会被 H-③ 判红',
  !/findPreset\(this\.data\.presetKey\)\s*\|\|\s*findPreset\('other'\)\s*\|\|\s*BIZ_PRESETS\[0\]/.test(badFb),
  /findPreset\('other'\)/.test(badFb) ? '🔴 把错误实现漏过了' : '已报红');

// ============ T 组（R339）：L1 标题里的数字必须等于实际输入行数 ============
//   为什么守：标题写「先答 5 个」，L1 实际只有 4 个输入框（面积/房租/人数/目标）——
//   老板照着数，数不出来，第一屏就失信。而这类"文案里的数字"最容易被增删输入项时漏改，
//   因为没有一条机器判据盯着它（同族病：定案写在注释里却没守卫）。
//   ⚠️ 切段必须**按行**切：`t.l1TitleRev` 含子串 `t.l1Title`，用 split 会切错段（本轮踩过，
//      切出 6 个字符的假段、rows 恒为 0 ⇒ 判据变成"永远 0 ≠ 5"的假红/假绿）。
sec('T L1 标题数字 ≡ 实际输入行数（R339）');
{
  // 🔴 R522（2026-10-26）：输入区按「① 门店 ② 每月固定 ③ 毛利率 ④ 平台抽成 ⑤ 开店投入 ⑥ 想赚多少」
  //   六段重排，L1 卡的 `l1Title/l1TitleRev/l2Toggle` 全部下线 ⇒ 原按 `t.l1Title`→`t.l2Toggle`
  //   切段的写法切出空段（rows=0），T-② 也随之失去对象（新标题不再宣称"几个"）。
  //   **判据语义不变、只换锚点**：仍守「段能定位 + 段内输入行数有下界」，
  //   并保留两条独立判据（分别守「① 门店」与「② 每月固定」），不合并、不减条数。
  const lines = wxmlRaw.split('\n');
  const segOf = (a, b) => {
    const si = lines.findIndex((l) => l.includes(a));
    const ei = lines.findIndex((l, i) => i > si && l.includes(b));
    const seg = (si >= 0 && ei > si) ? lines.slice(si, ei).join('\n') : '';
    return { seg, si, ei, rows: (seg.match(/bindinput=/g) || []).length };
  };
  const s1 = segOf('t.secStore', 't.secFixed');
  // 🔴 R525/R526：下界 4 → 3 → 2 —— 座位数（R525）、桌数（R526）两个输入相继删除，
  //   门店情况现只剩 面积 / 人均消费 两格。下界用意不变（防「切段锚点失效 ⇒ seg 为空 ⇒ rows=0 也过」），
  //   但**不能再往下调**：调到 0 就等于不设防。
  check('T-① 「① 门店情况」段能定位且输入行 ≥ 2（下界，防切段失效变成恒真）',
    s1.rows >= 2, '实际 ' + s1.rows + ' 行（切片 ' + (s1.si + 1) + '→' + s1.ei + '）');

  const s2 = segOf('t.secFixed', 't.secMargin');
  check('T-② 「② 每月固定支出」段输入行 ≥ 5（房租/人数/人工总额/水电气/管理费）',
    s2.rows >= 5, '实际 ' + s2.rows + ' 行（切片 ' + (s2.si + 1) + '→' + s2.ei + '）');

  // T-③（R522 补位）：原 T-② 是两条（l1Title / l1TitleRev），重排后文案不再宣称项数 ⇒
  //   改为守「⑥ 想赚多少」段：目标利润必须仍有一个输入框（这张卡空了 = 目标反推静默失效）。
  const s3 = segOf('t.secGoal', 'id="m2result"');
  check('T-③ 「⑥ 想赚多少」段仍有目标输入行 ≥ 1（防目标卡被重排搬空）',
    s3.rows >= 1, '实际 ' + s3.rows + ' 行（切片 ' + (s3.si + 1) + '→' + s3.ei + '）');
}

// ============ U 组（R341）：L1 三个输入项的语义补答 ============
//   为什么守：这几项在餐饮实务里都有歧义，不问清楚会**直接算错**——
//     · 面积：~~使用面积 vs 房本面积~~ ⇒ 🔴 R543 已删（李老师 2026-10-27）：
//       **房租是按房本面积交的**，让用户按「实际能用面积」填，租金占比必然对不上 ⇒ 那句是错误引导。
//     · 房租：含不含物业/取暖（直接进固定费用 ⇒ 保本错）
//     · 人数：含不含老板夫妻（人效分母错）
//   而"加一句提示"最容易在改版时被删掉，且删了不影响任何计算 —— 全靠人盯。
sec('U 输入项语义提示（R341）');
{
  const U = require('../miniprogram/i18n/terms.js').TERMS.m2;
  const keys = ['rentHint', 'headcountHint', 'headcountHintRev'];

  const missing = keys.filter((k) => !String(U[k] || '').trim());
  check('U-① 三个语义提示键都存在且非空', missing.length === 0, '缺：' + missing.join('/'));

  const tooLong = keys.filter((k) => String(U[k] || '').length > 18);
  check('U-② 每条 ≤18 字（超过就不算"短提示"，应按分层线改折叠）', tooLong.length === 0,
    tooLong.map((k) => k + '=' + String(U[k]).length + '字').join(' / '));

  const n = (wxmlRaw.match(/class="row-hint"/g) || []).length;
  // 🔴 R543：面积那条提示删除后，L1 只剩「房租 / 人数」两条。
  //   同时**正向钉住**这两条仍在渲染、且 areaHint 不得回潮（删错/加回都要红）。
  // ⚠️ 人数那条写在三元里（`{{mode === 'reverse' ? t.headcountHintRev : t.headcountHint}}`）
  //   ⇒ 判据用 **键名** 而不是整段插值字面量；`\b` 防 `headcountHintRev` 冒充 `headcountHint`。
  const u3 = n === 2 && /t\.rentHint\b/.test(wxmlRaw) && /t\.headcountHint\b/.test(wxmlRaw)
    && !/t\.areaHint\b/.test(wxmlRaw);
  check('U-③ L1 只渲染 2 条提示（房租 / 人数），面积那条已删且不得回潮',
    u3, '实际 ' + n + ' 条' + (/t\.areaHint\b/.test(wxmlRaw) ? '；areaHint 又回来了' : ''));

  // 人数在两种模式下语义不同：已有店铺「含老板夫妻」、找店「打算请几个」
  // —— 只写一条会让另一个模式文不对题。
  check('U-④ 人数提示分正/反两套', /headcountHintRev/.test(wxmlRaw),
    'wxml 里的 headcountHintRev 出现 ' + (wxmlRaw.match(/headcountHintRev/g) || []).length + ' 次');
}

// ============ W 组：毛利率引导「只留文字，不许在填表中间召唤跳走」（R547b 改写）============
// 为什么改判据（R547b，李老师 2026-10-28 反馈 + 豆包商议）：
//   R545 原判据守的是「说明 + 按钮 + bindtap + 跳转四件套齐全，点得动跳得到」——
//   **它把"有按钮"当成正确实现来守**。而李老师实测：按钮在填表正中间召唤跳走 ⇒
//   填到一半被叫走、回来路断，做不到闭环；且"建一张卡就自动算出来了"是假承诺
//   （一张卡只给一道菜毛利率，整店要成本卡 + 销量加权，跳过去也不出这个数）。
//   ⇒ 判据反向：**有按钮即判红**，并守文案三要素 + 禁假承诺词。
// ⚠️ 判语义不钉单一字面（R297 教训）：每要素给多个等价说法，避免改措辞就假红。
sec('W 组 · 毛利率引导只剩文字（R547b 反向判据）');
const gText = /\{\{t\.marginSrcNote\}\}/.test(wxmlRaw);
// 按钮面：wxml 里 margin-src 块内不得再出现 button，也不得再引用 marginSrcBtn
const gBtnLeft = /margin-src-btn/.test(wxmlRaw) || /marginSrcBtn/.test(wxmlRaw);
check('W-① 毛利率引导只剩文字：说明仍在渲染，且按钮已撤（填表中间不得召唤跳走）',
  gText && !gBtnLeft,
  gText ? (gBtnLeft ? '按钮仍在（margin-src-btn / marginSrcBtn 出现）' : '说明在 · 无按钮') : '说明文案都没了（引导整体消失）');

// W-②：文案三要素 + 禁假承诺（读**术语值**，不读注释 ⇒ 不会被注释喂成恒真）
const M2T = require('../miniprogram/i18n/terms.js').TERMS.m2;
const gNote = String((M2T && M2T.marginSrcNote) || '');
const gAllow = /估|大概数/.test(gNote) && /就行|可以|先/.test(gNote);        // 许可先估
const gCost = /保本线|保本额|盈亏平衡点/.test(gNote) && /偏|差|跟着/.test(gNote);        // 说清估偏的代价（R934 术语统一为盈亏平衡点）
const gStay = /不用停|不用[过回]|继续填/.test(gNote);                          // 明说现在不用停
const gFake = /自动|一键|就出来|建一张(成本)?卡就|马上|立刻/.test(gNote);       // 假承诺词
const gWhy2 = [];
if (!gNote) gWhy2.push('术语值为空');
if (!gAllow) gWhy2.push('未许可先估');
if (!gCost) gWhy2.push('未说清估偏的代价');
if (!gStay) gWhy2.push('未说"现在不用停"');
if (gFake) gWhy2.push('含假承诺词');
check('W-② 引导文案三要素齐全且不含假承诺（许可先估 / 说清代价 / 不用停）',
  gWhy2.length === 0,
  gWhy2.length ? '问题：' + gWhy2.join('、') : gNote.replace(/\n/g, ' ⏎ '));

// W-③：入口**后置到结果页**（豆包商议：不要砍掉精准核算的路，放到算完之后）
//   ⇒ 结果页那两个出口按钮必须还在，否则"想算准的人"彻底没了路。
const gExit = /payback-m3-btn/.test(wxmlRaw) && /bindtap="onGoM3"/.test(wxmlRaw)
  && /onGoM3\s*\(\s*\)\s*\{[\s\S]{0,120}?switchTab/.test(jsRaw);
check('W-③ 精准核算入口后置在结果页（按钮 + bindtap + 真跳转都在，不在填表中间）',
  gExit,
  gExit ? '结果页出口在（payback-m3-btn + onGoM3 → switchTab）' : '结果页出口缺失 ⇒ 想算准的人没路了');

// ============ W 组续：R944 —— 口径统一（渠道抽成卡 + 口径二选一已下线，不得回流）============
// 三司终裁（R944）：全站唯一口径 = 「全店实际到手毛利率」（食材/打包/外卖团购抽成/折扣已扣完）。
//   ⇒ 渠道抽成卡（⑦ 个输入）与「只算菜品/已扣平台抽成」二选一必须消失；
//   ⇒ 不得再 push takeawayComm / grouponComm / cardFee 三项（否则重复扣/两页不一致）；
//   ⇒ 老草稿曾用渠道口径 ⇒ 用 legacyScopeHint 提示核对，不静默改数。
sec('W 组续 · R944 口径统一（渠道卡/二选一已删，旧草稿给提示）');
const gNoChannelUi = !/secDeduct|onToggleChannel|onChannelInput|channel\.on/.test(wxmlRaw);
const gNoScopeUi = !/mscope|marginScopeLabel|onMarginScope/.test(wxmlRaw);
check('W-④ 渠道抽成卡与口径二选一已从页面删除（全站统一到手毛利率）',
  gNoChannelUi && gNoScopeUi,
  gNoChannelUi ? (gNoScopeUi ? '两处 UI 均无' : '口径二选一仍残留') : '渠道卡 UI 仍残留');
const gNoPushComm = !/addComm\('takeawayComm'/.test(jsRaw)
  && !/channel\.(takeawayComm|grouponComm|cardFee)/.test(jsRaw);
const gLegacyHint = /legacyScopeHint/.test(jsRaw) && /legacyScopeHint/.test(wxmlRaw);
check('W-⑤ 不再 push 渠道三项；旧草稿/旧口径走 legacyScopeHint 提示核对',
  gNoPushComm && gLegacyHint,
  gNoPushComm ? (gLegacyHint ? '无渠道三项 + 有提示' : '旧草稿提示缺失') : '仍在 push 渠道抽成项');
// 🔴 R946 + R1000（李老师拍板）：毛利率只扣食材成本、平台抽成不是毛利率的口径不变；
//   但删掉「平台抽成按营业额 % 填到『其他杂支』」这句引导（R1000：其他杂支只留零星杂费）。
const gStrict = /菜品毛利率/.test(gNote) && /食材成本/.test(gNote)
  && /平台抽成/.test(gNote) && /不混进毛利率里/.test(gNote)
  && !/填到「其他杂支」|填到其他杂支/.test(gNote);
check('W-⑥ 毛利率文案按「只扣食材成本」口径写清，且不含「平台抽成填到其他杂支」',
  gStrict,
  gStrict ? '口径词在，且无抽成转入其他杂支的引导' : '文案未按 R1000 口径改');
const oVarNote = String((M2T && M2T.otherVarNote) || '');
const oVarClean = /清洁用品/.test(oVarNote) && /收银纸/.test(oVarNote) && /零星抹零/.test(oVarNote)
  && !/平台抽成|抽成|打包耗材|外卖占|40%/.test(oVarNote);
check('W-⑦ 其他杂支说明只列零星杂费，不再要求把平台抽成/打包耗材折进去',
  oVarClean,
  oVarClean ? '只列清洁用品/收银纸/低值易耗/零星抹零' : '其他杂支说明仍含抽成或打包耗材引导');

// ============ E 下界 ============
sec('E 下界：断言数不得被悄悄删掉');
// ⚠️ 阈值 = **实测值**（25）：写成"看起来合理"的整数会让它变成摆设；
//    每次增删断言都要跟这一行（由 `check_suite_assert_counts` 从外部再校一遍总数）。
check('E-① 断言总数 ≥ 30（25 首版 + H 组 5 条兜底品类回归）',
  (pass + failN) >= 30, `实际 ${pass + failN} 条`);

console.log('\n===== M2 小白输入面守卫结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
process.exit(failN === 0 ? 0 : 1);
