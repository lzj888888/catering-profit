// tools/check_showcase_flow.js —— 详情页首屏「钱流漏斗」数据自洽守卫（R807）
// 运行： node tools/check_showcase_flow.js      （EXIT 0 = 全绿）
//
// 为什么要有这个守卫：
//   R807 把首屏从「8万 → 8千 两个孤立数字」改成**一张横条漏斗**（营业额 100%，食材 40%，
//   房租 15%，人工 27.5%，水电 7.5%，剩 10%）。这是全页唯一经过"视觉编码"的数据 ——
//   **条的长度就是结论**。文案改一个金额、忘了改 pct，画面就变成"扣完还剩负的"或
//   "扣的比收的多"，老板一眼看出不对，整页信任全崩；而这种错**不会报错、不会白屏**，
//   测试也点不出来 ⇒ 必须机器判。
//
// 判据（F 组）：
//   F1 flows 存在且恰好 6 行（1 收 + 4 扣 + 1 结余）—— 行数变了说明结构被改，人工复核
//   F2 后 5 行 pct 合计 = 100（容差 0.01）—— 条长占比必须刚好铺满营业额
//   F3 金额自洽：8 − 3.2 − 1.2 − 2.2 − 0.6 = 0.8（容差 0.01）
//   F4 只有最后一行是 rest（结余），且它就是最后一行 —— 否则"剩到手里"会落在中间
//   F5 单位统一写「万」—— 守卫按"万"解析；有人改成「元」而守卫还在按万算 ⇒ 会静默放行
//   F6 wxml 真的把 pct 用上了（style width）—— 数据写对了但没渲染 = 白改
//   F7 wxss 有 .sc-flow-fill 规则 —— 条没有填充色就是空槽
//   FV 反恒真：pct 故意错、金额故意错，必须各判红一次（证明判据有牙，不是恒绿）
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const P_TERMS = path.join(ROOT, 'miniprogram/i18n/terms.js');
const P_TERMS_SPEC = path.join(ROOT, 'specs/dev-specs/i18n/terms.js');
const P_WXML = path.join(ROOT, 'pages/showcase/index.wxml');
const P_WXSS = path.join(ROOT, 'pages/showcase/index.wxss');

let pass = 0;
const bad = [];
function ok(id, msg) { pass++; console.log('  ✅ ' + id + ' ' + msg); }
function no(id, msg) { bad.push(id + ' ' + msg); console.log('  ❌ ' + id + ' ' + msg); }

// val 形如 '8 万' / '−3.2 万'（全角负号 U+2212）/ '-3.2 万'
// 只认「万」单位：单位换掉而解析逻辑没跟上，是最隐蔽的失真形态。
function toWan(val) {
  const s = String(val == null ? '' : val);
  if (s.indexOf('万') < 0) return null;
  const digits = s.replace(/[^0-9.\-\u2212]/g, '').replace(/\u2212/g, '-');
  const n = parseFloat(digits);
  return isFinite(n) ? n : null;
}

// 纯函数：给定 flows，返回问题清单（供主流程与反恒真样本共用）
function auditFlows(flows) {
  const errs = [];
  if (!Array.isArray(flows) || flows.length !== 6) {
    errs.push('行数应为 6，实际 ' + (Array.isArray(flows) ? flows.length : '非数组'));
    return errs;
  }
  // F4 rest 只能有一个且必须在末尾
  const rests = flows.filter((f) => f && f.kind === 'rest');
  if (rests.length !== 1) errs.push('rest 行应恰 1 个，实际 ' + rests.length);
  else if (flows[flows.length - 1].kind !== 'rest') errs.push('rest 行不在最后一行');

  // F5 单位
  flows.forEach((f, i) => { if (toWan(f.val) === null) errs.push('第 ' + (i + 1) + ' 行 val 不是「万」单位：' + f.val); });

  // F2 pct 合计（扣减 + 结余 = 100）
  const tail = flows.slice(1);
  const sum = tail.reduce((a, f) => a + (parseFloat(f.pct) || 0), 0);
  if (Math.abs(sum - 100) > 0.01) errs.push('扣减+结余 pct 合计 ' + sum + '，应为 100');
  if (String(parseFloat(flows[0].pct)) !== '100') errs.push('首行（营业额）pct 应为 100，实际 ' + flows[0].pct);

  // F3 金额自洽
  const nums = flows.map((f) => toWan(f.val));
  if (nums.every((n) => n !== null)) {
    const calc = nums.slice(0, -1).reduce((a, n) => a + n, 0);
    const want = nums[nums.length - 1];
    if (Math.abs(calc - want) > 0.01) errs.push('金额不自洽：前 5 行合计 ' + calc.toFixed(4) + '，结余写的是 ' + want);
  }
  return errs;
}

console.log('===== 详情页首屏漏斗守卫（R807）=====');

// ---------- 读文件（fail-closed：读不到就当红，不静默跳过）----------
let TERMS = null;
try { TERMS = require(P_TERMS).TERMS; } catch (e) {
  no('F0', 'terms.js 无法加载：' + e.message);
}
const hero = TERMS && TERMS.card && TERMS.card.showcaseHero;

// F1~F5：数据面
if (!hero) {
  no('F1', 'TERMS.card.showcaseHero 缺失 ⇒ 首屏取不到任何文案');
} else if (!Array.isArray(hero.flows)) {
  no('F1', 'showcaseHero.flows 缺失或非数组 ⇒ 漏斗渲染不出来（wxml 里 wx:for 会得到空）');
} else {
  const errs = auditFlows(hero.flows);
  if (errs.length === 0) {
    const sum = hero.flows.slice(1).reduce((a, f) => a + parseFloat(f.pct), 0);
    const nums = hero.flows.map((f) => toWan(f.val));
    ok('F1-F5', '6 行结构完整 / pct 合计 ' + sum + ' / 金额 ' + nums.join(' ') + ' 自洽 / 仅末行为结余');
  } else {
    errs.forEach((e, i) => no('F' + (i + 1), e));
  }
}

// F6：wxml 真把 pct 用上了
let wxml = '';
try { wxml = fs.readFileSync(P_WXML, 'utf8'); } catch (e) { no('F6', '读不到 showcase/index.wxml'); }
if (wxml) {
  const usesPct = /style\s*=\s*"width:\s*\{\{item\.pct\}\}%"/.test(wxml);
  const loops = /wx:for\s*=\s*"\{\{hero\.flows\}\}"/.test(wxml);
  if (usesPct && loops) ok('F6', 'wxml 用 hero.flows 循环且条宽绑定 item.pct（数据真被渲染）');
  else no('F6', 'wxml 未同时满足「循环 hero.flows」+「width 绑 item.pct」⇒ 数据白写，条不会动');
}

// F7：wxss 有填充规则
let wxss = '';
try { wxss = fs.readFileSync(P_WXSS, 'utf8'); } catch (e) { no('F7', '读不到 showcase/index.wxss'); }
if (wxss) {
  const hasFill = /\.sc-flow-fill\s*\{[^}]*background/.test(wxss);
  if (hasFill) ok('F7', '.sc-flow-fill 有背景色（条不是空槽）');
  else no('F7', '.sc-flow-fill 缺背景色 ⇒ 漏斗只剩浅底轨道，看不出占比');
}

// ---------- 双副本一致性（本仓铁律：两份 terms.js 必须逐字一致）----------
try {
  const a = fs.readFileSync(P_TERMS, 'utf8');
  const b = fs.readFileSync(P_TERMS_SPEC, 'utf8');
  const norm = (s) => s.replace(/\r\n/g, '\n');
  if (norm(a) === norm(b)) ok('K11', 'i18n 双副本一致（miniprogram / specs 同步）');
  else no('K11', '两份 terms.js 内容不一致 ⇒ 改了一份漏了一份');
} catch (e) {
  no('K11', '双副本比对失败：' + e.message);
}

// ---------- S 组：8 屏结构、计数与事实边界（R809）----------
// 为什么这三样必须机器盯 —— 它们全是**静默失真**，不报错、不白屏、点不出来：
//   ① 标题写死「8 项本事」：加一屏 / 撤一屏，数字就和实际条数对不上，用户看到的是错数字。
//   ② 标题长度上限 14 字：一旦有人写回长句，手机上一行放不下会折行，8 屏的节奏全乱。
//   ③ 两条事实边界：
//      · 「自动」—— 成本卡存的是快照，改原料价**不会**自动改卡（R809 正是查出原文写「自动重算」，
//        而代码 matImpactAsk 原话是「成本卡不会自己跟着变」）。
//      · 「外卖」—— 外卖订单核算页尚未注册（app.json 无 waimai/takeout/waimai 任何页面），
//        「导入平台销量」依赖美团/京东销量表（待办阶段②）⇒ 宣传它 = 功能与描述不符，提审驳回项。
//        🔴 等外卖订单核算真上线，**必须同步删掉这条禁令**并加回第 9 屏，不要只改文案不改守卫。
// 🔴 禁的是**具体断言**，不是「自动」这个词 —— R809 第一版判据就错在这：
//   最初整词禁「自动」，结果把两句真话也判红了：
//     「两本账自动对一遍」（耗用核查确实会自动对账）、
//     「录一次，自动折成每斤每克」（单位换算确实自动折算）。
//   真相是：**折算会、对账会、改成本卡不会**。所以只禁「自动 + 改卡」这一类组合。
const BAN = ['自动重算', '自动改卡', '自动跟着变', '自动同步', '自动更新', '一键改全店',
  // 🔴 R812：逐条取证后**已证伪**的表述。写回任何一条 = 页面在说没有的功能。
  //   每条都有 grep 证据，见 review/AUDIT_2026-12-01_R811_八条亮点兑现核对.md
  '倒查回进价',     // 成本卡只有净料单价快照 net_unit_cost，无采购单/批次追溯
  '列出受影响的菜', // matImpactAsk(n) 是弹窗问句，全仓无清单页、无排序、无红黄绿
  '红黄绿',         // 零实现；且无行业基准，染色等于编标准（R810 同一否决理由）
  '一间铺两间铺',   // matrix 维度是 业态×城市×面积（方案并排），不是多店经营
  '它先来问你',     // consumeVariance 只被 M3→对账页消费，M1 录入/结果零引用
  '只说先动哪一件', // interpretation.js 真判了，但只在「复制诊断包·引擎判断」段带出，页面不显示
];

function auditSections(list, tstr) {
  const errs = [];
  const arr = Array.isArray(list) ? list : [];
  const m = /(\d+)\s*项/.exec(String(tstr || ''));
  if (!m) errs.push('NOTITLE');
  else if (Number(m[1]) !== arr.length) errs.push('COUNT:' + m[1] + '≠' + arr.length);
  arr.forEach((x, i) => {
    if (Array.from(String(x.title || '')).length > 14) errs.push('LONG:' + (i + 1));
    const txt = [x.title, x.lead, (x.points || []).join('')].join('|');
    BAN.forEach((w) => { if (txt.indexOf(w) >= 0) errs.push('BAN:' + w + '@' + (i + 1)); });
    if (txt.indexOf('外卖') >= 0) errs.push('OFFLINE:' + (i + 1));
  });
  return errs;
}

const sections = TERMS && TERMS.card && TERMS.card.showcaseSections;
const titleStr = (TERMS && TERMS.card && TERMS.card.showcaseTitle) || '';

if (!Array.isArray(sections) || sections.length === 0) {
  no('S1', 'showcaseSections 缺失 ⇒ 8 屏全部不渲染');
} else {
  if (sections.length === 8) ok('S1', '条数 8（结构未漂移）');
  else no('S1', '条数 ' + sections.length + ' ≠ 8 ⇒ 结构被改，需人工复核并把 showcaseTitle 的数字一起改');

  const sErrs = auditSections(sections, titleStr);
  if (!sErrs.some((e) => e.indexOf('COUNT') >= 0 || e === 'NOTITLE')) {
    ok('S2', '标题「' + titleStr + '」的项数 = 实际 ' + sections.length + ' 条');
  } else {
    no('S2', '标题项数与实际条数不符：' + sErrs.filter((e) => e.indexOf('COUNT') >= 0 || e === 'NOTITLE').join(' '));
  }

  // S3 字段完整 + 编号连续
  const miss = [];
  ['key', 'no', 'group', 'groupNote', 'title', 'lead', 'points', 'money'].forEach((f) => {
    sections.forEach((x, i) => { if (!(f in x)) miss.push('第' + (i + 1) + '条缺 ' + f); });
  });
  sections.forEach((x, i) => {
    if (!Array.isArray(x.points) || x.points.length !== 3) miss.push('第' + (i + 1) + '条 points 应 3 条');
    if (x.no !== String(i + 1).padStart(2, '0')) miss.push('第' + (i + 1) + '条编号应为 ' + String(i + 1).padStart(2, '0'));
  });
  if (!miss.length) ok('S3', '8 条字段齐全、points 各 3 条、编号 01→08 连续');
  else no('S3', miss.slice(0, 4).join('；') + (miss.length > 4 ? ' …共 ' + miss.length + ' 处' : ''));

  // S4 分组头
  const gNames = sections.filter((x) => x.group).map((x) => x.group);
  const dup = gNames.filter((n, i) => gNames.indexOf(n) !== i);
  if (gNames.length === 4 && !dup.length) ok('S4', '4 个分组头且组名唯一：' + gNames.join(' / '));
  else no('S4', '分组头应 4 个且组名唯一，实际 ' + gNames.length + ' 个：' + gNames.join('/') + (dup.length ? '（重复：' + dup.join('/') + '）' : ''));

  if (!sErrs.some((e) => e.indexOf('LONG') >= 0)) ok('S5', '8 条标题均 ≤14 字（手机上不折行）');
  else no('S5', '标题超长（会折行、节奏乱）：' + sErrs.filter((e) => e.indexOf('LONG') >= 0).join(' '));

  const banHit = sErrs.filter((e) => e.indexOf('BAN') >= 0);
  if (!banHit.length) ok('S6', '未出现虚标与已证伪表述（不自动改卡 / 无红黄绿清单 / 非多店 / 不主动问 / 不自排序）');
  else no('S6', '出现虚标或已证伪表述：' + banHit.join(' ') + ' ⇒ 页面在说没有的功能');

  const offHit = sErrs.filter((e) => e.indexOf('OFFLINE') >= 0);
  if (!offHit.length) ok('S7', '未出现「外卖」（订单核算未上线，写了就是与功能不符）');
  else no('S7', '出现未上线功能「外卖」：' + offHit.join(' ') + ' ⇒ 提审驳回风险');
}

// S8/S9：分组头真的被渲染出来（数据有 group 但 wxml 不画 = 白改）
if (wxml) {
  const grpIf = /class="sc-grp"[^>]*wx:if="\{\{item\.group\}\}"/.test(wxml);
  const grpName = /class="sc-grp-name">\{\{item\.group\}\}/.test(wxml);
  if (grpIf && grpName) ok('S8', 'wxml 用 item.group 控制组头渲染且真的输出组名');
  else no('S8', 'wxml 未渲染分组头（group 字段白写，页面看不出模块分组）');
}
if (wxss) {
  const hasRule = /\.sc-grp-name\s*\{[^}]*font-size/.test(wxss);
  if (hasRule) ok('S9', '.sc-grp-name 有字号规则（组头不是裸文本）');
  else no('S9', '.sc-grp-name 缺样式 ⇒ 组头会跟正文同字号，看不出是章节');
}

// S10（R814）：文案里「只填 N 个数：A、B、C…」的 N 必须等于它自己列举的项数。
//   🔴 为什么值得单独守：R812 审 8 条时发现，凭「感觉」写的数字最难被抓 —— 清单改了忘改数字，
//      门禁全绿，而页面上写的是「只填 6 个数」后面列了 7 项。这类漂移只有机器数得出来。
//   实证（R814）：初始态"营业额、食材、房租、水电、人工、杂费" 恰好 6 项，与「6 个数」自洽；
//      首月 ensureRecurring 会铺 房租/物业费/宽带/水费/电费/燃气/工资绩效 共 7 行（+堂食+食材=9 框），
//      故「6」数的是科目不是输入框 —— 这条自洽性正是它站得住的原因。
function auditCountClaim(sec) {
  const lead = [sec && sec.title, sec && sec.lead, ((sec && sec.points) || []).join('。')].join('。');
  const m = /只填\s*(\d+)\s*个数\s*[：:]\s*([^。；;]*)/.exec(String(lead || ''));
  if (!m) return { err: 'NOCLAIM' };
  const items = m[2].split(/[、,，]/).map((s) => s.trim()).filter(Boolean);
  return { n: Number(m[1]), items: items.length, err: items.length === Number(m[1]) ? '' : 'DRIFT' };
}
(function () {
  if (!Array.isArray(sections) || !sections[1]) { no('S10', '取不到第2条，数量自校验无法进行'); return; }
  const r = auditCountClaim(sections[1]);
  if (r.err === 'NOCLAIM') no('S10', '第2条缺「只填 N 个数：…」的列举 ⇒ 数量说法无法自校验');
  else if (r.err) no('S10', '第2条写「' + r.n + ' 个数」却列了 ' + r.items + ' 项 ⇒ 数字与清单已漂移');
  else ok('S10', '第2条「只填 ' + r.n + ' 个数」与列举 ' + r.items + ' 项一致');
}());

// ---------- FV 反恒真：判据必须能判红假数据 ----------
(function () {
  const good = hero && Array.isArray(hero.flows) ? hero.flows : null;
  if (!good) { no('FV0', '无基准数据，反恒真样本无法构造'); return; }

  // V1：pct 改错（40 → 50）⇒ F2/F3 必须报
  const v1 = good.map((f) => Object.assign({}, f));
  v1[1].pct = String(parseFloat(v1[1].pct) + 10);
  if (auditFlows(v1).some((e) => e.indexOf('pct') >= 0)) ok('FV1', 'pct 改错 10 个点会被判红（条长失真拦得住）');
  else no('FV1', 'pct 改错竟通过 ⇒ F2 恒真，守卫是摆设');

  // V2：金额改错（食材 3.2 → 4.2）⇒ F3 必须报不自洽
  const v2 = good.map((f) => Object.assign({}, f));
  v2[1].val = v2[1].val.replace('3.2', '4.2');
  if (auditFlows(v2).some((e) => e.indexOf('不自洽') >= 0)) ok('FV2', '金额改错会被判红（加减不平拦得住）');
  else no('FV2', '金额改错竟通过 ⇒ F3 恒真，守不住「8-3.2-1.2-2.2-0.6=0.8」');

  // V3：单位换成「元」⇒ F5 必须报
  const v3 = good.map((f) => Object.assign({}, f));
  v3[2].val = '12000 元';
  if (auditFlows(v3).some((e) => e.indexOf('万') >= 0)) ok('FV3', '单位换成「元」会被判红（防单位漂移后静默放行）');
  else no('FV3', '单位换成「元」竟通过 ⇒ 解析假设与文案脱钩');
})();

// ---------- SV 反恒真：S 组四条判据必须各有牙 ----------
(function () {
  if (!Array.isArray(sections) || !sections.length) { no('SV0', '无基准数据，S 组反恒真样本无法构造'); return; }

  const clone = () => sections.map((x) => Object.assign({}, x));

  // V1：标题写回 28 字长句 ⇒ S5 必须报 LONG
  const v1 = clone();
  v1[0].title = '盘点倒轧不用天天记流水而且月底盘一次就够真的不用记账哦';
  if (auditSections(v1, titleStr).some((e) => e.indexOf('LONG') >= 0)) ok('SV1', '标题写回长句会被判红（长度判据有牙）');
  else no('SV1', '长句竟通过 ⇒ S5 恒真');

  // V2：标题计数写 9 ⇒ S2 必须报 COUNT
  if (auditSections(sections, '9 项本事').some((e) => e.indexOf('COUNT') >= 0)) ok('SV2', '标题计数写错会被判红（数字失真拦得住）');
  else no('SV2', '计数写错竟通过 ⇒ S2 恒真，用户会看到错数字');

  // V3：塞回「自动重算」⇒ S6 必须报 BAN
  const v3 = clone();
  v3[4].lead = '改一个进价，用到它的菜自动重算';
  if (auditSections(v3, titleStr).some((e) => e.indexOf('BAN') >= 0)) ok('SV3', '写回「自动重算」会被判红（事实边界守得住）');
  else no('SV3', '「自动」竟通过 ⇒ S6 恒真，R809 的纠错会被静默改回去');

  // V4：塞回「外卖」⇒ S7 必须报 OFFLINE
  const v4 = clone();
  v4[5].title = '外卖单多不代表赚';
  if (auditSections(v4, titleStr).some((e) => e.indexOf('OFFLINE') >= 0)) ok('SV4', '写回未上线的「外卖」会被判红（提审风险守得住）');
  else no('SV4', '「外卖」竟通过 ⇒ S7 恒真');

  // V5（R812）：塞回已证伪的「红黄绿清单」⇒ S6 必须报 BAN
  const v5 = clone();
  v5[4].points[1] = '影响清单按毛利跌幅排序，红黄绿标出来';
  if (auditSections(v5, titleStr).some((e) => e.indexOf('BAN') >= 0)) ok('SV5', '写回已证伪的「红黄绿清单」会被判红（R812 证伪表有牙）');
  else no('SV5', '「红黄绿」竟通过 ⇒ R812 的证伪会被静默改回去');

  // V6（R814）：把「6 个数」改成「5 个数」而清单不动 ⇒ S10 必须报 DRIFT
  const v6 = clone();
  v6[1].points = v6[1].points.map((p) => String(p).replace(/只填\s*6\s*个数/, '只填 5 个数'));
  if (auditCountClaim(v6[1]).err === 'DRIFT') ok('SV6', '数字与清单不一致会被判红（改清单忘改数字拦得住）');
  else no('SV6', 'N 与项数不符竟通过 ⇒ S10 恒真');
})();

console.log('\n===== 漏斗守卫结果：' + pass + ' 通过 / ' + bad.length + ' 失败 =====');
if (bad.length) bad.forEach((b) => console.log('   ❌ ' + b));
process.exit(bad.length === 0 ? 0 : 1);
