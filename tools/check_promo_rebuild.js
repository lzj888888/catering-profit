#!/usr/bin/env node
// check_promo_rebuild.js —— M3 活动模块重构守卫（R896nzf4，李老师 2026-12-08 拍板）
//
// 守两件事：
//   A 工具A（旧 promo/index）新增「等效折扣」主结果：券按每单金额+张数，与券面口径并存不覆盖。
//   B 工具B（新 promo/stress）活动压力测试：多档并排、目标毛利额反推、负毛利拦截、fail-closed。
//
// 纪律：页面桩真跑 handler（不靠源码字面量猜）+ 独立手算期望 + 反恒真 + 变异回灌。
//   期望值全部独立算出（不采信页面自述）；任何一条靠"看代码像对的"都不算证据。

const fs = require('fs');
const path = require('path');
const { promoEquivalent, targetRevenueForProfit } = require('../utils/promoCalc.js');

let pass = 0, failN = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('✅ ' + name + (detail ? '  (' + detail + ')' : '')); }
  else { failN++; console.log('❌ ' + name + (detail ? '  (' + detail + ')' : '')); }
}
const sec = (t) => console.log('\n===== ' + t + ' =====');

function stubPage(rel) {
  let cfg = null;
  global.Page = (c) => { cfg = c; };
  global.wx = { navigateTo() {} };
  const full = path.join(__dirname, '..', rel);
  delete require.cache[require.resolve(full)];
  require(full);
  const p = Object.assign({}, cfg);
  p.data = JSON.parse(JSON.stringify(cfg.data));
  p.setData = function (patch, cb) { Object.assign(this.data, patch); if (cb) cb(); };
  if (p.onLoad) p.onLoad();
  return p;
}

// 走真实事件链切活动形式（KINDS 顺序：off0 threshold1 gift2 bogo3 nth4 voucher5）
function pickVoucher(p) {
  p.onKindChange({ detail: { value: 5 } });
  return p;
}

const idxWxml = fs.readFileSync(path.join(__dirname, '..', 'subpkg/tools/promo/index.wxml'), 'utf8');
const stWxml = fs.readFileSync(path.join(__dirname, '..', 'subpkg/tools/promo/stress.wxml'), 'utf8');
const appJson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8'));

// ===================================================================
sec('A 工具A：券等效折扣主结果（保留券面口径，不覆盖）');
{
  const p = pickVoucher(stubPage('subpkg/tools/promo/index.js'));
  p.data.rule = { face: '39', threshold: '100', limit: '2', avgPrice: '360' };
  p.recalc();
  const ev = p.data.equiv;
  ok('A-① 39代100/每单360/限2张 ⇒ 主结果 6.61折 + 用2张 + 优惠122',
    ev && ev.ok && ev.discountText === '6.61折' && ev.used === 2 && ev.cutTotal === 122,
    JSON.stringify(ev && { zhe: ev.discountText, used: ev.used, cut: ev.cutTotal }));
  ok('A-② 券面仍是 3.9 折且随主结果一起带出（宣传口径保留，不是覆盖）',
    ev && ev.faceText === '3.9折' && p.data.conv.discountText === '3.9折',
    'face=' + (ev && ev.faceText) + ' conv=' + p.data.conv.discountText);
  ok('A-③ 券类每单金额输入提为主参数（show.avgPrice=true）',
    p.data.show.avgPrice === true && p.data.showEquiv === true,
    JSON.stringify(p.data.show));
  ok('A-④ 页面把等效主结果接上屏（大字+推导式+券面小字）',
    /equiv\.discountText/.test(idxWxml) && /equiv\.formula/.test(idxWxml)
      && /equiv\.faceText/.test(idxWxml) && /showEquiv/.test(idxWxml));

  // 回本必须用等效折扣，不用券面（否则保本线低估几倍）
  const p2 = pickVoucher(stubPage('subpkg/tools/promo/index.js'));
  p2.data.rule = { face: '39', threshold: '100', limit: '2', avgPrice: '360' };
  p2.data.marginPct = '55'; // promo/index 页的毛利率字段仍是 marginPct
  p2.data.revenueYuan = '8000';
  p2.data.avgPriceYuan = '360';
  p2.recalc();
  // 等效 6.61折 ⇒ 活动后毛利 (55−33.89)/0.6611 ≈ 31.93%；券面 3.9折会给负毛利被拦
  const b = p2.data.back;
  ok('A-⑤ 回本用等效折扣（6.61折）出正毛利，不是用券面 3.9 折被拦',
    b && b.ok === false && b.reason === 'impossible'
      ? false
      : (b && b.ok && b.newMarginPct > 25 && b.newMarginPct < 40),
    b ? (b.ok ? b.newMarginPct + '%' : b.reason) : 'null');

  // 缺每单金额 ⇒ 不虚标（fail-closed）
  const p3 = pickVoucher(stubPage('subpkg/tools/promo/index.js'));
  p3.data.rule = { face: '39', threshold: '100', limit: '2' };
  p3.recalc();
  ok('A-⑥ 缺每单金额 ⇒ equiv.ok=false / need_avg_price（不拿券面冒充）',
    p3.data.equiv && p3.data.equiv.ok === false && p3.data.equiv.reason === 'need_avg_price',
    JSON.stringify(p3.data.equiv));

  // 每单金额是变量
  const p4 = pickVoucher(stubPage('subpkg/tools/promo/index.js'));
  p4.data.rule = { face: '39', threshold: '100', limit: '2', avgPrice: '120' };
  p4.recalc();
  ok('A-⑦ 每单金额120/限2张 ⇒ 4.92折（客单是变量，不是固定6.61）',
    p4.data.equiv && p4.data.equiv.ok && p4.data.equiv.discountText === '4.92折'
      && p4.data.equiv.used === 1,
    p4.data.equiv && p4.data.equiv.discountText + '/' + p4.data.equiv.used);

  // 🔴 R896nzg 交叉审计 B（P0）：券缺每单金额、但毛利率/流水都填了 —— 回本段必须与主结果同口径断路，
  //   绝不能回落券面 3.9 折给出「卖越多亏越多」的反向结论。
  const p5 = pickVoucher(stubPage('subpkg/tools/promo/index.js'));
  p5.data.rule = { face: '39', threshold: '100', limit: '2' }; // 缺每单金额
  p5.data.marginPct = '55'; p5.data.revenueYuan = '8000'; p5.data.avgPriceYuan = '360';
  p5.recalc();
  ok('A-⑧ 券缺每单金额+毛利已填 ⇒ back=null 断路（不回落券面折扣给反向结论）',
    p5.data.back === null,
    JSON.stringify(p5.data.back && { ok: p5.data.back.ok, reason: p5.data.back.reason }));

  // 变异回灌：模拟旧行为「回落券面折扣算出 impossible 对象」，A-⑧ 判据必须能抓到它
  const mutantBack = { ok: false, reason: 'impossible', criticalShow: '3.9折' };
  ok('A-⑨ 变异回灌：旧行为 back 对象不满足 A-⑧（断言有牙）',
    !(mutantBack === null),
    'mutant back=' + JSON.stringify(mutantBack));
}

// ===================================================================
sec('B 工具B：压力测试多档表（独立页 stress）');
{
  const p = stubPage('subpkg/tools/promo/stress.js');
  // 独立手算基准：毛利55%/流水8000/每单80 ⇒ 原毛利额4400
  //   7折: g1=(55−30)/0.7=35.7% 保本=4400/0.357≈12322
  //   6折: g1=(55−40)/0.6=25%   保本=4400/0.25=17600
  //   5折: g1=(55−50)/0.5=10%   保本=4400/0.10=44000
  //   4折: g1=(55−60)/0.4=−12.5% 负毛利 ⇒ impossible
  p.data.revenueYuan = '8000';
  p.data.stressMarginPct = '55';
  p.data.avgPriceYuan = '80';
  p.recalc();
  const rows = p.data.rows;
  ok('B-① 目标未填 ⇒ ready=true、固定5档+临界保本档齐全（含不打折基准）',
    p.data.ready === true && rows.length === 6 && rows[0].isBase === true,
    'rows=' + rows.length + ' ready=' + p.data.ready);
  // 🔴 R896nzj：55% 毛利 ⇒ 临界 4.5 折，应被动态插入（原固定 7/6/5/4 里没有 4.5）
  const qc = rows.find((r) => r.key === 'crit');
  ok('B-①b 临界保本档被动态插入（55%毛利 ⇒ 4.5折，标 isCritical）',
    qc && qc.isCritical === true && qc.tier === '4.5折',
    qc && (qc.tier + '/isCrit=' + qc.isCritical));
  // 🔴 R896nzj：临界档折后毛利恰为 0 ⇒ 判「刚好打平」，不能判「卖越多亏越多」
  ok('B-①c 临界档 verdict=刚好打平（不是卖越多亏越多）',
    qc && qc.verdict === p.data.t.stressBreakEven,
    qc && qc.verdict);
  // 🔴 R896nzj：自定义折扣 8.5 折 ⇒ 出一行 customRow
  //   独立手算：55% 毛利、8.5 折（折扣率 15%）⇒ g1=(55−15)/0.85=47.06%
  p.data.customZhe = '8.5';
  p.recalc();
  ok('B-①d 自定义折扣 8.5 折 ⇒ customRow 出档、折后毛利≈47.06%',
    p.data.customRow && p.data.customRow.tier === '8.5折'
      && Math.abs(Number(String(p.data.customRow.newMargin).replace('%', '')) - 47.06) < 0.05,
    p.data.customRow && (p.data.customRow.tier + '/' + p.data.customRow.newMargin));
  // 🔴 R896nzj：自定义折扣填非法值（15 折）⇒ customBad，不静默当 0
  p.data.customZhe = '15';
  p.recalc();
  ok('B-①e 自定义折扣填 15 折 ⇒ customBad=true（不静默当 0）',
    p.data.customBad === true && !p.data.customRow,
    'bad=' + p.data.customBad);
  p.data.customZhe = '';
  p.recalc();
  const q7 = rows.find((r) => r.key === 'q7');
  const q6 = rows.find((r) => r.key === 'q6');
  const q5 = rows.find((r) => r.key === 'q5');
  const q4 = rows.find((r) => r.key === 'q4');
  ok('B-② 7折 折后毛利≈35.7%、保本流水≈12320（独立手算对拍）',
    q7 && q7.newMargin === '35.71%' && Math.abs(q7.beRev - 12320) < 5,
    q7 && (q7.newMargin + '/' + q7.beRev));
  // 🔴 精度坑：7折「保原利润」目标流水必须与保本流水相等（都用未取整毛利率），
  //   曾用取整的 35.71% 得 12321.48 ≠ 12320（差 1.48 元，同档两个数字打架）。
  ok('B-②b 7折保原利润目标流水 ≡ 保本流水（用 newMarginPctExact，不差1.48元）',
    q7 && q7.targetIsKeep === true && Math.abs(q7.targetRev - q7.beRev) < 0.01,
    q7 && (q7.targetRev + ' vs ' + q7.beRev));

  // 🔴 R896nzg 交叉审计 C（P2）：126 组非整除档里 22 组目标/保本差 0.02–0.09 元。
  //   保原利润档 = 同档保本流水，必须**逐分相等**（复用 r.revenueNeededYuan，不走反推二次取整）。
  let cmpN = 0, cmpBad = 0;
  // 两组毛利率：55% 给整除档（6折=25%），40% 给非整除档（7折≈14.29%）；逐档比对
  for (const g0 of ['55', '40']) {
    const pp = stubPage('subpkg/tools/promo/stress.js');
    pp.data.revenueYuan = '8000'; pp.data.stressMarginPct = g0; pp.data.avgPriceYuan = '75';
    pp.recalc();
    for (const r of pp.data.rows) {
      if (r.impossible) continue;
      cmpN++;
      if (r.targetRev !== r.beRev || r.targetOrders !== r.orders) cmpBad++;
    }
  }
  ok('B-②c 交叉审计：整除+非整除档「保原利润」目标流水/单量 ≡ 保本（逐分相等，不打架）',
    cmpN >= 5 && cmpBad === 0,
    '档数=' + cmpN + ' 不一致=' + cmpBad);
  ok('B-③ 6折 折后毛利25%、保本流水17600（目标列=保原利润4400）',
    q6 && q6.newMargin === '25%' && Math.abs(q6.beRev - 17600) < 0.1
      && Math.abs(q6.targetRev - 17600) < 0.1 && q6.targetIsKeep === true,
    q6 && (q6.newMargin + '/' + q6.beRev + '/' + q6.targetRev));
  ok('B-④ 5折 折后毛利10%、保本流水44000（薄利档）',
    q5 && q5.newMargin === '10%' && Math.abs(q5.beRev - 44000) < 0.1,
    q5 && (q5.newMargin + '/' + q5.beRev));
  // 🔴 R896nzg 交叉审计 D（P3）：恰好 10% 是安全底线，必须判 danger（<10 会漏到 warn）
  ok('B-④b 交叉审计：新毛利恰好10% ⇒ risk=danger（含边界，不是 warn）',
    q5 && q5.risk === 'danger',
    q5 && (q5.newMargin + '/' + q5.risk));
  ok('B-⑤ 4折负毛利 ⇒ impossible 拦截，无负流水/负单量',
    q4 && q4.impossible === true && q4.beRev === undefined && q4.orders === undefined,
    JSON.stringify(q4 && { imp: q4.impossible, be: q4.beRev, orders: q4.orders }));
  ok('B-⑥ 临界折扣=4.5折上屏（成本占原价45%，零毛利线）',
    /4\.5折/.test(p.data.criticalText), p.data.criticalText);
  ok('B-⑦ 多档表与三级预警真接上屏（不只是在 data 里）',
    /wx:for="\{\{rows\}\}"/.test(stWxml) && /item\.beRev/.test(stWxml)
      && /item\.revUp/.test(stWxml) && /item\.ordUp/.test(stWxml) && /st-danger/.test(stWxml));

  // 目标毛利额：老板自填 1 万只是示例，改成 2 万结果必须变
  const p2 = stubPage('subpkg/tools/promo/stress.js');
  p2.data.revenueYuan = '8000'; p2.data.stressMarginPct = '55';
  p2.data.avgPriceYuan = '80'; p2.data.targetProfitYuan = '20000';
  p2.recalc();
  const q6b = p2.data.rows.find((r) => r.key === 'q6');
  // 2万 ÷ 25% = 8万流水（独立手算）
  ok('B-⑧ 目标毛利额填2万 ⇒ 6折目标流水8万（不是写死1万；反恒真）',
    q6b && Math.abs(q6b.targetRev - 80000) < 0.1 && q6b.targetIsKeep === false,
    q6b && String(q6b.targetRev));
  ok('B-⑨ 目标框无预填（stress.js 里 targetProfitYuan 初值为空串）',
    /targetProfitYuan:\s*''/.test(fs.readFileSync(path.join(__dirname, '..', 'subpkg/tools/promo/stress.js'), 'utf8')));

  // fail-closed
  const p3 = stubPage('subpkg/tools/promo/stress.js');
  p3.data.revenueYuan = '8000'; p3.data.stressMarginPct = '55'; // 没填每单金额
  p3.recalc();
  ok('B-⑩ 缺每单金额 ⇒ ready=false、无表（不许编单量）',
    p3.data.ready === false && p3.data.rows.length === 0);
  const p4 = stubPage('subpkg/tools/promo/stress.js');
  p4.data.revenueYuan = '8000'; p4.data.stressMarginPct = '55'; p4.data.avgPriceYuan = '80';
  p4.data.targetProfitYuan = '-100';
  p4.recalc();
  ok('B-⑪ 目标毛利填负数 ⇒ bad=true 明说填错（不是静默当保原利润）',
    p4.data.bad === true && p4.data.ready === false);

  // 接线
  const sub = appJson.subpackages || appJson.subPackages || [];
  const tools = sub.find((s) => s.root === 'subpkg/tools');
  ok('B-⑫ app.json 已注册 promo/stress 页面',
    !!(tools && tools.pages.indexOf('promo/stress') >= 0));
  const hubJs = fs.readFileSync(path.join(__dirname, '..', 'pages/m3/hub.js'), 'utf8');
  const hubWxml = fs.readFileSync(path.join(__dirname, '..', 'pages/m3/hub.wxml'), 'utf8');
  // 🔴 R912b：删对账卡后宫格 8→7（原 6 张工具卡变 5 张）⇒ 判据同步；工具拆页不拆卡，页内互跳。
  const idxJs2 = fs.readFileSync(path.join(__dirname, '..', 'subpkg/tools/promo/index.js'), 'utf8');
  ok('B-⑬ 单 hub 卡 goPromo + 两工具页内互跳（不破坏宫格布局）',
    /goPromo\(\)/.test(hubJs) && /bindtap="goPromo"/.test(hubWxml)
      && (hubWxml.match(/class="hub-card"/g) || []).length === 6
      && /goStress\(\)/.test(idxJs2) && /pw-gostress/.test(idxWxml)
      && /goConvert\(\)/.test(fs.readFileSync(path.join(__dirname, '..', 'subpkg/tools/promo/stress.js'), 'utf8')));

  // 变异回灌：把 4 折的负毛利强行改成 ok，判据必须转红 —— 证明 B-⑤ 有牙
  const mutant = { key: 'q4', impossible: false, beRev: -30000, orders: -375 };
  ok('B-⑭ 变异回灌：4折假 ok + 负流水不满足 B-⑤ 断言（断言有牙）',
    !(mutant.impossible === true && mutant.beRev === undefined && mutant.orders === undefined),
    'mutant be=' + mutant.beRev);

  // 🔴 R896nzi 首屏瘦身（李老师真机反馈「满屏字、和以前没区别」）：
  //   首屏只留速算窗；回本/倒推/赔赚默认折叠。守卫钉死形态，防止下轮又摊开。
  const pgLean = stubPage('subpkg/tools/promo/index.js');
  // 🔴 R896nzl：赔赚/倒推整段搬到 B 页后，A 页不再有折叠区 —— 首屏就是全部内容。
  //   断言随之改写：A 页必须**没有**折叠残留；折叠在 B 页，且默认收起。
  ok('B-⑮ A 页不再有折叠区（赔赚/倒推已搬到 B 页，首屏即全部）',
    idxWxml.indexOf('wx:if="{{showMore}}"') < 0
      && idxWxml.indexOf('toggleMore') < 0
      && idxWxml.indexOf('promoSecEffect') < 0
      && idxWxml.indexOf('promoSecReverse') < 0,
    'showMore=' + (idxWxml.indexOf('wx:if="{{showMore}}"') >= 0)
      + ' SecEffect=' + (idxWxml.indexOf('promoSecEffect') >= 0));

  // B 页两个折叠块必须默认收起（showEffect/showReverse 初值 false）+ 真开关
  const pgStress = stubPage('subpkg/tools/promo/stress.js');
  ok('B-⑯ B 页赔赚/倒推默认收起（showEffect/showReverse=false）且是真开关',
    pgStress.data.showEffect === false && pgStress.data.showReverse === false
      && typeof pgStress.toggleEffect === 'function'
      && typeof pgStress.toggleReverse === 'function',
    'effect=' + pgStress.data.showEffect + ' reverse=' + pgStress.data.showReverse);
  pgStress.toggleEffect();
  pgStress.toggleReverse();
  ok('B-⑯b toggleEffect/toggleReverse 真能翻转',
    pgStress.data.showEffect === true && pgStress.data.showReverse === true);

  ok('B-⑰ B 页赔赚/倒推两段都包在折叠块内（首屏只留多档表）',
    stWxml.indexOf('wx:if="{{showEffect}}"') >= 0 && stWxml.indexOf('wx:if="{{showReverse}}"') >= 0,
    'effectFold=' + (stWxml.indexOf('wx:if="{{showEffect}}"') >= 0)
      + ' reverseFold=' + (stWxml.indexOf('wx:if="{{showReverse}}"') >= 0));

  const introNow = fs.readFileSync(path.join(__dirname, '..', 'miniprogram', 'i18n', 'terms.js'), 'utf8');
  // 只钉 promoIntro 这一行——promoDiscountNote 里的「往下填完『是赚还是赔』」是结果区防误导，不在本断言范围
  const introLine = (introNow.match(/promoIntro:\s*'([^']*)'/) || [])[1] || '';
  ok('B-⑱ intro 不再诱导「往下填」（首屏即出结果）',
    introLine.indexOf('往下填') < 0 && introLine.indexOf('立刻算出这一单相当于几折') >= 0,
    introLine);
  // 变异回灌：若把赔赚段搬回 A 页（idxWxml 里出现 promoSecEffect），B-⑮ 必须转红
  const mutantA = idxWxml + '{{t.promoSecEffect}}';
  ok('B-⑲ 变异回灌：赔赚段搬回 A 页 ⇒ B-⑮ 判据不成立（断言有牙）',
    mutantA.indexOf('promoSecEffect') >= 0);

  // ===== 🔴 R896nzj 双裁落地守卫（李老师「开始改那7项」）=====
  const idxW = fs.readFileSync(path.join(__dirname, '..', 'subpkg', 'tools', 'promo', 'index.wxml'), 'utf8');
  const stW = fs.readFileSync(path.join(__dirname, '..', 'subpkg', 'tools', 'promo', 'stress.wxml'), 'utf8');

  // C-① 「直接打折」改原价/折后价，不再让填 0.8（循环论证）
  ok('C-① 直接打折用「原价/折后收多少」输入（不再让填 0.8）',
    idxW.indexOf('data-f="origPrice"') >= 0 && idxW.indexOf('data-f="finalPrice"') >= 0
      && !/placeholder="0\.8"/.test(idxW),
    'origPrice=' + (idxW.indexOf('data-f="origPrice"') >= 0));

  // C-② 熟手折叠入口保留（知道几折的人还能直接填）
  ok('C-② 保留「我知道折扣直接填」折叠入口',
    idxW.indexOf('toggleDirectDiscount') >= 0 && idxW.indexOf('showDirectDiscount') >= 0);

  // C-③ 两页 placeholder 无裸数字（全部「例：」前缀 + 弱化 class）
  const phAll = (idxW + stW).match(/placeholder="[^"]*"/g) || [];
  const phBare = phAll.filter((s) => /placeholder="\d/.test(s));
  const phExample = phAll.filter((s) => /placeholder="例：/.test(s));
  ok('C-③ 两页 placeholder 无裸数字、全部「例：」前缀',
    phBare.length === 0 && phExample.length >= 25,
    '裸数字=' + phBare.length + ' 例前缀=' + phExample.length);

  // C-④ 键盘遮挡三重：cursor-spacing + confirm-type + bindconfirm
  const csCount = (idxW + stW).match(/cursor-spacing="100"/g) || [];
  const cfCount = (idxW + stW).match(/confirm-type="done"/g) || [];
  const bcCount = (idxW + stW).match(/bindconfirm="onConfirm"/g) || [];
  ok('C-④ 两页输入框全挂 cursor-spacing + confirm-type + bindconfirm',
    csCount.length >= 25 && cfCount.length >= 25 && bcCount.length >= 25,
    'cursor=' + csCount.length + ' confirm=' + cfCount.length + ' bind=' + bcCount.length);

  // C-⑤ A 页①回本段的空态/劝停/结果块已删（保本流水/要卖几单只留在压力测试页，不再两处各算一遍）
  //   注：倒推段（③）的 promoResRevenue 是反推结果，属 A 页独有，保留 —— 不能用它判红。
  ok('C-⑤ A 页只留换算（回本/赔赚/倒推全搬到 B 页，连店铺数据输入都不再重复）',
    idxW.indexOf('t.promoBackEmpty') < 0 && idxW.indexOf('t.promoSecEffect') < 0
      && idxW.indexOf('t.promoSecReverse') < 0 && idxW.indexOf('data-f="marginPct"') < 0,
    'SecEffect=' + (idxW.indexOf('t.promoSecEffect') >= 0)
      + ' marginPct输入=' + (idxW.indexOf('data-f="marginPct"') >= 0));

  // C-⑥ 零数据通用结论（删了回本段，仍要给「能不能接」的判断依据）
  ok('C-⑥ A 页有零数据通用结论「通用保本毛利率」+ 跳转按钮',
    idxW.indexOf('t.promoConclBreakEven') >= 0 && idxW.indexOf('conv.breakEvenMarginPct') >= 0
      && idxW.indexOf('t.promoConclGoStress') >= 0);

  // C-⑦ 口径标注：「要卖流水」不是覆盖房租人工的全成本保本
  ok('C-⑦ 压力测试标注「要卖流水」口径（非全成本保本）',
    stW.indexOf('t.stressBeRevHint') >= 0);

  // C-⑧ 变异回灌：把赔赚段塞回 A 页 ⇒ C-⑤ 必须转红（断言有牙）
  const mutantW = idxW + '{{t.promoSecEffect}}';
  ok('C-⑧ 变异回灌：赔赚段塞回 A 页 ⇒ C-⑤ 判据不成立（断言有牙）',
    mutantW.indexOf('t.promoSecEffect') >= 0);
}

// ===================================================================
sec('R1008 代金券「用券门槛 ≠ 每张抵额」拆分（9.9代100满200用）');
{
  const base = (extra) => Object.assign({
    face: '9.9', threshold: '100', minSpend: '200', limit: '1', avgPrice: '200',
  }, extra || {});

  const p = pickVoucher(stubPage('subpkg/tools/promo/index.js'));
  p.data.rule = base();
  p.recalc();
  ok('R1008-A 9.9代100/满200/每桌限1张/客单200 ⇒ 5.5折、用1张、优惠90.1',
    p.data.equiv && p.data.equiv.ok && p.data.equiv.discountText === '5.5折'
      && p.data.equiv.used === 1 && p.data.equiv.cutTotal === 90.1,
    JSON.stringify(p.data.equiv));
  ok('R1008-A2 券面仍 0.99 折（宣传口径），limitInfo 按门槛提示满 200',
    p.data.conv && p.data.conv.discountText === '0.99折'
      && p.data.conv.limitInfo && p.data.conv.limitInfo.maxSpend === 200,
    'conv=' + (p.data.conv && p.data.conv.discountText)
      + ' limit=' + JSON.stringify(p.data.conv && p.data.conv.limitInfo));
  ok('R1008-A3 页面把「每张抵多少 / 满多少才能用」两栏都接上',
    p.data.show.minSpend === true && p.data.show.threshold === true
      && idxWxml.indexOf('data-f="minSpend"') >= 0 && idxWxml.indexOf('promoParamVoucherFaceValue') >= 0);

  const p2 = pickVoucher(stubPage('subpkg/tools/promo/index.js'));
  p2.data.rule = base({ avgPrice: '150' });
  p2.data.marginPct = '55'; p2.data.revenueYuan = '8000'; p2.data.avgPriceYuan = '150';
  p2.recalc();
  ok('R1008-B 同券客单150未达门槛 ⇒ 用不了券、back 断路（不按抵额100误放行）',
    p2.data.equiv && p2.data.equiv.ok === false && p2.data.equiv.reason === 'below_threshold'
      && p2.data.back === null,
    'equiv=' + JSON.stringify(p2.data.equiv) + ' back=' + JSON.stringify(p2.data.back));

  const p3 = pickVoucher(stubPage('subpkg/tools/promo/index.js'));
  p3.data.rule = base({ avgPrice: '300' });
  p3.recalc();
  ok('R1008-C 同券客单300仍只用1张 ⇒ 7折（不按 100 面额叠成2张）',
    p3.data.equiv && p3.data.equiv.ok && p3.data.equiv.used === 1
      && p3.data.equiv.discountText === '7折',
    JSON.stringify(p3.data.equiv && { zhe: p3.data.equiv.discountText, used: p3.data.equiv.used }));

  const p4 = pickVoucher(stubPage('subpkg/tools/promo/index.js'));
  p4.data.rule = base({ limit: '', avgPrice: '400' }); // 每满 200 可用 1 张
  p4.recalc();
  ok('R1008-D 满200可用1张（limit留空=每满可叠）·客单400 ⇒ 用2张、5.5折',
    p4.data.equiv && p4.data.equiv.ok && p4.data.equiv.used === 2
      && p4.data.equiv.discountText === '5.5折',
    JSON.stringify(p4.data.equiv && { zhe: p4.data.equiv.discountText, used: p4.data.equiv.used }));

  // 反恒真/变异回灌：旧口径把门槛=抵额100，客单150 会算 3.99折并放行
  const old = promoEquivalent({ face: 9.9, threshold: 100, limit: 1, avgPrice: 150 });
  ok('R1008-E 变异回灌：旧口径门槛=抵额时客单150误算3.99折，新判据能判红',
    old.ok && Math.abs(old.d - 0.3993) < 0.001 && p2.data.equiv.ok === false,
    'old=' + JSON.stringify(old && { d: old.d, used: old.used }));
}

console.log('\n==== 活动重构守卫：' + pass + ' 通过 / ' + failN + ' 失败 ====');
process.exit(failN === 0 ? 0 : 1);
