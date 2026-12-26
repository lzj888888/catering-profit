// tools/check_takeaway_actual.js ——【R976】外卖页「只认商家实收」唯一口径守卫
// 运行：node tools/check_takeaway_actual.js      （EXIT 0 = 全绿）
//
// 背景（李老师 2026-12-26 拍板 · 方案 B）：
//   「成本卡给的是成本，外卖的收入只有商家实收一个来源」——
//   旧设计里「用成本卡售价（堂食价）估算顾客支付」+ 佣金/配送/补贴/瀑布/到手率/总额法 整套已砍掉。
//   新口径三句话：
//     ① 本单菜品/套餐只取成本（成本卡的「单份成本」），不取成本卡售价；
//     ② 收入只认「商家实收」（必填）——没填/填 0 不出利润数，直说先填实收；
//     ③ 这单赚多少 = 商家实收 − 菜品成本 − 包材成本；目标利润反算 = 它的逆运算。
//
// 本守卫守什么（都是"写起来容易、错起来静默"）：
//   A · 输入链路真跑：没填实收不出数；填了按实收 − 成本 − 包材
//   B · 成本卡售价绝不进收入（哪怕 dishes 里带着 price_fen，利润一分不动）；页面/术语不再出现堂食价/加价/满减/标准单应付
//   C · 套餐按成本算（is_combo 标签 + 套餐成本来自成本卡）
//   D · 边界：负号 / 千分位 / 读不成的字 ⇒ 拒算（不静默按 0 算出一个假利润）
//   E · 反算互逆：想赚 15 ⇒ 实收 28；按 28 算回来利润正好 15
//   F · 模板/术语：不再渲染估算分支与瀑布/到手率/总额法
//   G · 变异回灌（改坏页面/引擎，断言必须转红）
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const PAGE_DIR = path.join(ROOT, 'subpkg/biz/takeaway');
const PAGE_FILE = path.join(PAGE_DIR, 'index.js');
const DERIVE_FILE = path.join(ROOT, 'utils/takeawayDerive.js');

let pass = 0;
const problems = [];
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('✅ ' + name + (extra ? '（' + extra + '）' : '')); }
  else { problems.push(name + (extra ? '（' + extra + '）' : '')); console.log('❌ ' + name + (extra ? '（' + extra + '）' : '')); }
}

const toasts = [];
const modals = [];

function loadPage(mutateSrc, derivePatch) {
  let cfg = null;
  let src = fs.readFileSync(PAGE_FILE, 'utf8');
  if (mutateSrc) src = mutateSrc(src);
  global.Page = (c) => { cfg = c; };
  global.getApp = () => ({ globalData: { shop_id: 'shop_test' } });
  global.wx = {
    showToast: (o) => toasts.push(String((o && o.title) || '')),
    showModal: (o) => modals.push(String((o && o.content) || '')),
    navigateTo: () => {}, redirectTo: () => {}, navigateBack: () => {}, switchTab: () => {},
    cloud: { callFunction: async () => ({ result: { code: 'SUCCESS', data: { is_active: true, expire_at: 0 } } }) },
  };
  const fakeRequire = (p) => {
    const abs = /^[./]/.test(p) ? path.resolve(PAGE_DIR, p) : p;
    if (derivePatch && abs === DERIVE_FILE) return derivePatch();
    return require(abs);
  };
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', '__dirname', '__filename', src)(
    mod, mod.exports, fakeRequire, PAGE_DIR, PAGE_FILE);
  if (!cfg) throw new Error('页面桩没有捕获到 Page 配置');
  return cfg;
}

/** 基线：麻辣香锅 成本 12.00（成本卡单份成本）+ 包材 1.00；成本卡「售价」字段故意带 9999 作诱饵。 */
function mkPage(mutateSrc, derivePatch) {
  const c = loadPage(mutateSrc, derivePatch);
  const p = Object.assign({}, c);
  p.data = JSON.parse(JSON.stringify(c.data));
  p.setData = function (patch, cb) {
    Object.keys(patch).forEach((k) => { this.data[k] = patch[k]; });
    if (cb) cb();
  };
  p.data.dishes = [
    { card_id: 'C1', name: '麻辣香锅', card_type: 1, unit_cost_fen: 1200, price_fen: 9999 },
    { card_id: 'C2', name: '双拼套餐', card_type: 3, unit_cost_fen: 1377, price_fen: 2400 },
  ];
  p.data.items = [{ rid: 'r1', card_id: 'C1', card_name: '麻辣香锅', qty: '1' }];
  p.data.packs = [{ rid: 'p1', qty: '1', unit_price_yuan: '1' }];
  p.data.actualReceiptYuan = '';
  p.data.targetProfitYuan = '';
  return p;
}

(async function main() {
  // ===================== A · 实收唯一口径（真跑 onCalc） =====================
  console.log('\n===== A · 输入链路（真跑 onCalc，不 grep） =====');
  {
    toasts.length = 0; modals.length = 0;
    const p = mkPage();
    await p.onCalc();
    ok('A-① 不填实收 ⇒ 不出利润数（view 仍为 null），不拿成本卡售价估一个"看起来合理"的利润',
      p.data.view === null, 'view=' + JSON.stringify(p.data.view));
    ok('A-② 不填实收 ⇒ 真机可见提示点明先填商家实收（不是静默无反应）',
      modals.some((m) => m.indexOf('商家实收') >= 0), modals.slice(-1)[0] || '(无弹窗)');
  }
  {
    toasts.length = 0; modals.length = 0;
    const p = mkPage();
    p.data.actualReceiptYuan = '0';
    await p.onCalc();
    ok('A-③ 实收填 0 ⇒ 视为没填（0 不是"这单白干"，不出 −13 的假利润）',
      p.data.view === null && modals.some((m) => m.indexOf('商家实收') >= 0),
      'view=' + JSON.stringify(p.data.view));
  }
  {
    toasts.length = 0; modals.length = 0;
    const p = mkPage();
    p.data.actualReceiptYuan = '26';
    await p.onCalc();
    ok('A-④ 填实收 26 ⇒ 结果只出实收/菜品成本/包材成本/这单赚多少四个数',
      !!p.data.view && Object.keys(p.data.view).sort().join(',') === 'dish_cost,pack_cost,profit,receipt',
      JSON.stringify(p.data.view));
    ok('A-⑤ 填实收 26 ⇒ 这单赚多少 = 26.00 − 12.00(菜) − 1.00(包材) = 13.00',
      !!p.data.view && p.data.view.receipt === '26.00' && p.data.view.dish_cost === '12.00'
        && p.data.view.pack_cost === '1.00' && p.data.view.profit === '13.00',
      p.data.view && p.data.view.profit);
  }
  {
    toasts.length = 0; modals.length = 0;
    const p = mkPage();
    p.data.actualReceiptYuan = '22.5';
    await p.onCalc();
    ok('A-⑥ 填 22.5 ⇒ 实收 22.50、利润 9.50（元→分无浮点丢位）',
      !!p.data.view && p.data.view.receipt === '22.50' && p.data.view.profit === '9.50',
      p.data.view && (p.data.view.receipt + '/' + p.data.view.profit));
  }

  // ===================== B · 成本卡售价绝不进收入 =====================
  console.log('\n===== B · 成本卡售价（堂食价）不参与外卖收入 =====');
  {
    const p = mkPage();
    p.data.dishes[0].price_fen = 0;
    p.data.actualReceiptYuan = '26';
    await p.onCalc();
    const p2 = mkPage();
    p2.data.dishes[0].price_fen = 9999;
    p2.data.actualReceiptYuan = '26';
    await p2.onCalc();
    ok('B-① 成本卡「售价」字段 0 vs 9999 ⇒ 利润一分不变（证明售价没进收入口径）',
      p.data.view && p2.data.view && p.data.view.profit === p2.data.view.profit && p.data.view.profit === '13.00',
      p.data.view.profit + ' vs ' + p2.data.view.profit);
  }
  {
    const D = require(DERIVE_FILE);
    const r0 = D.calcTakeawayOrder(
      { items: [{ card_id: 'C1', qty: 1 }], packs: [{ qty: 1, unit_price_fen: 100 }], params: { actual_receipt_fen: 2600 } },
      () => ({ price_fen: 0, unit_cost_fen: 1200, card_type: 1, name: '麻辣香锅' }));
    const r1 = D.calcTakeawayOrder(
      { items: [{ card_id: 'C1', qty: 1 }], packs: [{ qty: 1, unit_price_fen: 100 }], params: { actual_receipt_fen: 2600 } },
      () => ({ price_fen: 9999, unit_cost_fen: 1200, card_type: 1, name: '麻辣香锅' }));
    ok('B-② 引擎层同样成立：实收口径下 price_fen 0 vs 9999 ⇒ 利润均为 13.00',
      r0.cash.profit_fen === 1300 && r1.cash.profit_fen === 1300,
      r0.cash.profit_fen + ' vs ' + r1.cash.profit_fen);
  }
  {
    const T = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS.ledger.takeaway;
    const W = fs.readFileSync(path.join(PAGE_DIR, 'index.wxml'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const J = fs.readFileSync(PAGE_FILE, 'utf8');
    ok('B-③ 页面与术语不再出现 堂食价 / 外卖加价 / 满减 / 标准单应付 / dishPriceNote',
      !/堂食价|外卖加价|满减|标准单应付|dishPriceNote/.test(W)
      && !/堂食价|外卖加价|满减|标准单应付/.test(J.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n'))
      && T.dishPriceNote === undefined && T.stdPayment === undefined);
  }

  // ===================== C · 套餐按成本算 =====================
  console.log('\n===== C · 套餐（一单组成项）同样只取成本 =====');
  {
    toasts.length = 0; modals.length = 0;
    const p = mkPage();
    p.data.items = [{ rid: 'r2', card_id: 'C2', card_name: '双拼套餐', qty: '1' }];
    p.data.packs = [{ rid: 'p1', qty: '1', unit_price_yuan: '0' }];
    p.data.actualReceiptYuan = '24';
    await p.onCalc();
    ok('C-① 套餐成本 13.77 + 实收 24 ⇒ 这单赚 10.23（24 − 13.77）',
      !!p.data.view && p.data.view.dish_cost === '13.77' && p.data.view.profit === '10.23',
      p.data.view && (p.data.view.dish_cost + '/' + p.data.view.profit));
    ok('C-② 逐行成本明细：套餐行带 is_combo 标记、name 来自成本卡',
      (p.data.costRows || []).length === 1 && p.data.costRows[0].is_combo === true
        && p.data.costRows[0].name === '双拼套餐' && p.data.costRows[0].line_cost === '13.77',
      JSON.stringify(p.data.costRows));
  }

  // ===================== D · 边界：读不成 / 负数 =====================
  console.log('\n===== D · 边界（不能把读不成的数按 0 算出一个假利润） =====');
  {
    toasts.length = 0; modals.length = 0;
    const p = mkPage();
    p.data.actualReceiptYuan = '-26';
    await p.onCalc();
    ok('D-① 实收填负数 ⇒ 拒算（badAmountCount>0、不出数、弹窗点名金额读不成）',
      p.data.view === null && p.data.badAmountCount === 1 && modals.length > 0,
      'view=' + JSON.stringify(p.data.view) + ' bad=' + p.data.badAmountCount);
  }
  {
    toasts.length = 0; modals.length = 0;
    const p = mkPage();
    p.data.actualReceiptYuan = '1,200';
    await p.onCalc();
    ok('D-② 实收填「1,200」⇒ 拒算，不静默按 0 实收算',
      p.data.view === null && p.data.badAmountCount === 1,
      'bad=' + p.data.badAmountCount);
  }
  {
    toasts.length = 0; modals.length = 0;
    const p = mkPage();
    p.data.actualReceiptYuan = '26';
    p.data.items[0].qty = '1,5';
    await p.onCalc();
    ok('D-③ 份数填「1,5」⇒ 拒算（badQtyCount>0），不把这份菜按 0 份算',
      p.data.view === null && p.data.badQtyCount === 1,
      'badQty=' + p.data.badQtyCount);
  }

  // ===================== E · 目标利润反算互逆 =====================
  console.log('\n===== E · 目标利润反算（实收口径逆运算，互逆） =====');
  {
    toasts.length = 0; modals.length = 0;
    const p = mkPage();
    p.data.actualReceiptYuan = '26';
    p.data.targetProfitYuan = '15';
    await p.onReverse();
    ok('E-① 想这单赚 15 ⇒ 实收至少 28.00（15 + 菜 12 + 包材 1）',
      p.data.reverseResultYuan === '28.00', p.data.reverseResultYuan);
    const p2 = mkPage();
    p2.data.actualReceiptYuan = '28';
    await p2.onCalc();
    ok('E-② 互逆：按反算出的 28 当实收算回来 ⇒ 这单赚 15.00',
      !!p2.data.view && p2.data.view.profit === '15.00', p2.data.view && p2.data.view.profit);
  }
  {
    toasts.length = 0; modals.length = 0;
    const p = mkPage();
    p.data.actualReceiptYuan = '26';
    await p.onReverse();
    ok('E-③ 没填想赚多少 ⇒ 不出反算数，提示要先填（不让 0 目标悄悄算出成本价当"答案"）',
      p.data.reverseResultYuan === ''
        && toasts.concat(modals).some((m) => m.indexOf('想赚多少') >= 0),
      p.data.reverseResultYuan + ' / ' + (toasts.concat(modals).slice(-1)[0] || ''));
  }
  {
    const D = require(DERIVE_FILE);
    const need = D.requiredReceipt({ dish_cost_fen: 1200, pack_cost_fen: 100, target_profit_fen: 1500 });
    const back = D.calcTakeawayOrder(
      { items: [{ card_id: 'C1', qty: 1 }], packs: [{ qty: 1, unit_price_fen: 100 }], params: { actual_receipt_fen: need } },
      () => ({ price_fen: 0, unit_cost_fen: 1200, card_type: 1 })).cash.profit_fen;
    ok('E-④ 引擎层互逆：requiredReceipt → 回带 calcTakeawayOrder ⇒ 利润正好 1500 分；目标 0 时返回 0',
      need === 2800 && back === 1500 && D.requiredReceipt({ dish_cost_fen: 1200, pack_cost_fen: 100, target_profit_fen: 0 }) === 0,
      'need=' + need + ' back=' + back);
  }

  // ===================== F · 模板 / 术语（防"逻辑对了但显示了旧的"） =====================
  console.log('\n===== F · 模板与术语 =====');
  const wxml = fs.readFileSync(path.join(PAGE_DIR, 'index.wxml'), 'utf8');
  const wxmlPlain = wxml.replace(/<!--[\s\S]*?-->/g, ' ');
  const jsSrc = fs.readFileSync(PAGE_FILE, 'utf8');
  const T = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS.ledger.takeaway;
  ok('F-① 实收框绑到 actualReceiptYuan（digit 键盘）',
    /type="digit"[^>]*value="\{\{actualReceiptYuan\}\}"[^>]*bindinput="onActual"/.test(wxml));
  ok('F-② 估算分支已整体移除（wxml 无 is_actual / waterfall / 到手率 / 总额法 / 费用明细折叠）',
    !/is_actual|waterfall|receiptRate|more-body|paramsOpen|paramsFoldTitle/.test(wxmlPlain));
  ok('F-③ 实收输入框进了金额体检表（否则「22.5元」静默变 0）',
    /actual_receipt_yuan:\s*this\.data\.actualReceiptYuan/.test(jsSrc));
  ok('F-④ 实收进了 buildOrder 传参（actual_receipt_fen）且不含任何估算参数',
    /actual_receipt_fen:\s*actualFen/.test(jsSrc)
    && !/commission_rate|listed_price|s_merchant/.test(jsSrc.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')));
  ok('F-⑤ 默认实收是空串（默认必须是「没填」，不能是 "0" 或"估算值"）',
    /actualReceiptYuan:\s*''/.test(jsSrc) && T.needActualTip.length > 0);
  ok('F-⑥ 说明里点明「不是顾客付了多少」（填错就是把顾客付款当利润，一句都不能省）',
    /不是顾客付了多少/.test(T.actualNote || ''));
  ok('F-⑦ 页面 t:{} 登记的键都在 terms 里有值（漏登记 / 键被删 = 真机静默空白）',
    (() => {
      const keys = [...jsSrc.matchAll(/^\s+(\w+): TK\.(\w+),/gm)].map((m) => m[2]);
      return keys.length >= 10 && keys.every((k) => typeof T[k] === 'string' && T[k].length > 0);
    })());
  ok('F-⑧ 估算期术语键整体删除（防止换成别的页面悄悄接回去）',
    ['modeCash', 'modeAccrual', 'moreCaliber', 'commissionBaseNote', 'commissionMode', 'deliveryFee',
      'promoFee', 'packFee', 'subsidyTitle', 'payment', 'receiptRate', 'wfTitle', 'revenue', 'expense']
      .every((k) => T[k] === undefined));

  // ===================== G · 变异回灌（证明判据有牙） =====================
  console.log('\n===== G · 变异回灌（改坏页面/引擎，断言必须转红） =====');
  {
    // 变异 1：删掉"实收必填"闸门 ⇒ 不填实收也会算出 −13.00 的假利润
    const p = mkPage((src) => src.replace(
      'if (!(order.params.actual_receipt_fen > 0)) { api.say(TK.needActualTip); return; }',
      'if (false) { return; }'));
    await p.onCalc();
    ok('G-① 变异「删掉实收必填闸门」⇒ 不填实收也产出 −13.00 假利润（A-① 会转红）',
      p.data.view !== null && p.data.view.profit === '-13.00',
      'view=' + JSON.stringify(p.data.view));
  }
  {
    // 变异 2：引擎忽略实收（退回按估算）⇒ 利润不再是 13.00
    const src = fs.readFileSync(DERIVE_FILE, 'utf8');
    const from = 'const receipt = isActual ? actualReceipt : estimatedReceipt;';
    if (src.indexOf(from) < 0) throw new Error('变异未命中: ' + from);
    const mut = src.replace(from, 'const receipt = estimatedReceipt;');
    const mod = { exports: {} };
    new Function('module', 'exports', 'require', '__dirname', '__filename', mut)(
      mod, mod.exports, require, path.join(ROOT, 'utils'), DERIVE_FILE);
    const D2 = mod.exports;
    const p = mkPage(null, () => D2);
    p.data.actualReceiptYuan = '26';
    await p.onCalc();
    ok('G-② 变异「引擎忽略实收」⇒ 利润变 −13.00（A-⑤ 会转红）',
      !!p.data.view && p.data.view.profit !== '13.00' && p.data.view.profit === '-13.00',
      p.data.view && p.data.view.profit);
  }
  {
    // 变异 3：view.profit 错拿成菜品成本 ⇒ 显示 12.00 而不是 13.00
    const p = mkPage((src) => src.replace(
      'profit: api.fenToYuan(result.cash.profit_fen),',
      'profit: api.fenToYuan(result.cash.dish_cost_fen),'));
    p.data.actualReceiptYuan = '26';
    await p.onCalc();
    ok('G-③ 变异「利润显示成菜品成本」⇒ view.profit=12.00 不等于 13.00（A-⑤ 会转红）',
      !!p.data.view && p.data.view.profit === '12.00', p.data.view && p.data.view.profit);
  }
  {
    // 变异 4：把反算结果漏加成本（错误公式）⇒ 15 而不是 28
    const p = mkPage((src) => src.replace(
      'const needFen = requiredReceipt({\n      dish_cost_fen: cur.cash.dish_cost_fen,\n      pack_cost_fen: cur.cash.pack_cost_fen,\n      target_profit_fen: targetFen,\n    });',
      'const needFen = targetFen;'));
    p.data.actualReceiptYuan = '26';
    p.data.targetProfitYuan = '15';
    await p.onReverse();
    ok('G-④ 变异「反算漏加成本」⇒ 反算数变 15.00 不等于 28.00（E-① 会转红）',
      p.data.reverseResultYuan === '15.00', p.data.reverseResultYuan);
  }

  console.log('\n============================================================');
  console.log('===== 外卖页「实收唯一口径」守卫结果：' + pass + ' 通过 / ' + problems.length + ' 失败 =====');
  if (problems.length) process.exit(1);
  process.exit(0);
})().catch((e) => {
  console.error('\n💥 守卫自身异常：' + (e && e.stack || e));
  process.exit(1);
});
