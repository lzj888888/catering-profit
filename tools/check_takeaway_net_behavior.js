// tools/check_takeaway_net_behavior.js —— R896nzz · 外卖净收入「页面真跑」守卫
//
// 为什么需要这一层：check_takeaway_net.js 只做源码/文案静态检查，抓不住
//   「initGroups 调了已删方法整页崩」「读到了但没送出去」「送到云端又被扣一次」。
//   本套件在 node 里桩起 Page/wx/getApp，**原样 require 生产页面源码**，
//   真跑 initGroups → onSubAmount → buildItems → validateInput → calcMonthlyProfit → buildSettle，
//   断言「净收入只计一次、平台费用不二次扣、包装耗材走费用端、旧账能读回」，并做变异回灌。
//
// 运行：node tools/check_takeaway_net_behavior.js   （由 verify_all.js 的 [takeaway-net-behavior] 调用）

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const INPUT_REL = 'subpkg/biz/month/input.js';
const RESULT_REL = 'subpkg/biz/month/result.js';
const WXML_REL = 'subpkg/biz/month/result.wxml';

const { validateInput } = require(path.join(ROOT, 'cloudfunctions/saveLedger/validate.js'));
const { calcMonthlyProfit } = require(path.join(ROOT, 'cloudfunctions/saveLedger/service.js'));
const { TERMS } = require(path.join(ROOT, 'miniprogram/i18n/terms.js'));
const api = require(path.join(ROOT, 'utils/api.js'));

const inputSrc = fs.readFileSync(path.join(ROOT, INPUT_REL), 'utf8');
const resultSrc = fs.readFileSync(path.join(ROOT, RESULT_REL), 'utf8');
const resultWxml = fs.readFileSync(path.join(ROOT, WXML_REL), 'utf8');

// ── 页面桩（技能 miniprogram-page-stub：require 生产源码，不抄副本）──
global.wx = Object.assign({
  getStorageSync: () => '', setStorageSync() {}, removeStorageSync() {},
  showToast() {}, showModal() {}, showLoading() {}, hideLoading() {},
  navigateTo() {}, navigateBack() {}, stopPullDownRefresh() {},
  setNavigationBarTitle() {}, setClipboardData() {},
}, global.wx || {});
global.getApp = () => ({ globalData: { shop_id: 'shop_r896nzz' } });

function loadPage(rel, src) {
  let cfg = null;
  const dir = path.dirname(path.join(ROOT, rel));
  const fakeRequire = (p) => require(p.startsWith('.') ? path.resolve(dir, p) : p);
  const prevPage = global.Page;
  global.Page = (c) => { cfg = c; };
  const mod = { exports: {} };
  try {
    new Function('module', 'exports', 'require', '__dirname', '__filename', src)(
      mod, mod.exports, fakeRequire, dir, path.join(ROOT, rel));
  } finally {
    global.Page = prevPage;
  }
  return cfg;
}

function instance(cfg) {
  const p = Object.assign({}, cfg);
  p.data = JSON.parse(JSON.stringify(cfg.data || {}));
  p.setData = function (patch) { for (const k in patch) this.data[k] = patch[k]; };
  return p;
}

// 一次完整链路，返回扁平的「断言键 → 布尔」。变异体只换源码字符串，不落盘。
function scenario(inputText, resultText, wxmlText) {
  const out = {};
  try {
    const ic = loadPage(INPUT_REL, inputText);
    const rc = loadPage(RESULT_REL, resultText);
    if (!ic || !rc) return { FATAL: 'Page 配置未捕获' };
    const p = instance(ic);
    const r = instance(rc);
    const platforms = ((TERMS.ledger.income.find((g) => g.category === 'takeaway') || {}).items) || [];

    p.initGroups();
    const gi = p.data.incomeGroups.findIndex((g) => g.category === 'takeaway');
    const g = p.data.incomeGroups[gi];
    out.A1 = platforms.length === 4 && g.rows.length === 4;
    out.A2 = g.rows.every((x, i) => x.subItem === platforms[i] && x.amountYuan === '');
    out.A3 = new Set(g.rows.map((x) => x.rid)).size === 4;

    p.onSubAmount({ currentTarget: { dataset: { kind: 'income', gidx: gi, ridx: 0 } }, detail: { value: '1234.56' } });
    p.onSubAmount({ currentTarget: { dataset: { kind: 'income', gidx: gi, ridx: 1 } }, detail: { value: '500' } });
    const g2 = p.data.incomeGroups[gi];
    out.A4 = g2.rows[0].amountYuan === '1234.56' && g2.rows[1].amountYuan === '500' && g2.rows[2].amountYuan === '';
    out.A5 = p.data.takeoutSumYuan === '1734.56' && /2\s*\/\s*4/.test(p.data.takeoutFilledText || '');

    const items = p.buildItems(p.data.incomeGroups);
    const tw = items.find((x) => x.category === 'takeaway');
    out.B1 = !!tw && tw.sub_items.length === 2;
    out.B2 = !!tw && tw.sub_items[0].sub_item === platforms[0] && tw.sub_items[0].amount_fen === 123456
      && tw.sub_items[1].sub_item === platforms[1] && tw.sub_items[1].amount_fen === 50000;
    out.B3 = !!tw && tw.sub_items.every((s) => s.qty === undefined && s.subsidy === undefined);
    out.B4 = !!tw && tw.amount_fen === undefined;   // 计算下沉：前端不送大类金额

    const payload = {
      shop_id: 'shop_r896nzz', month: '2026-12',
      income_items: items,
      expense_items: [{ category: 'operation', name: '运营费用', sub_items: [{ sub_item: '包装耗材', amount_fen: 3000 }] }],
      direct_consume_fen: 0,
    };
    const v = validateInput(payload);
    out.C1 = !!v && v.error === null;
    const twClean = (v && v.incomeItems || []).find((x) => x.category === 'takeaway');
    out.C2 = !!twClean && twClean.amountFen === 173456;
    // 前端伪造大类金额 ⇒ 云端必须按 sub_items 重算，不采信
    const forged = items.map((x) => x.category === 'takeaway' ? Object.assign({}, x, { amount_fen: 999999 }) : x);
    const vf = validateInput(Object.assign({}, payload, { income_items: forged }));
    const twForged = (vf && vf.incomeItems || []).find((x) => x.category === 'takeaway');
    out.C3 = !!vf && vf.error === null && !!twForged && twForged.amountFen === 173456;
    const pr = calcMonthlyProfit(v);
    out.C4 = pr.incomeTotalFen === 173456;                    // 收入只计一次
    out.C5 = pr.expenseTotalFen === 3000;                     // 包装耗材走费用端
    out.C6 = pr.totalFactorRealProfitFen === 170456;          // 平台费用没有二次扣

    const settle = r.buildSettle([{ category: 'takeaway', amount_fen: 173456 }], []);
    const raw = r._settleRaw || {};
    out.D1 = raw.netFen === raw.incomeFen && raw.platformFeeFen === 0 && raw.subsidyFen === 0;
    out.D2 = settle.showPlatformFee === false && settle.showSplit === false && settle.showMissingFee === false;
    out.D3 = settle.net === api.fenToYuan(173456, 2);
    out.D4 = !/\{\{settle\.netRate\}\}|\{\{settle\.net\}\}/.test(wxmlText);  // 恒 100% 到手率不得复活

    // 旧账兼容：旧形态（无 sub_items 的大类金额）+ 已下线的 4 项费用名，仍要能校验与回读
    const legacyIncome = [{ category: 'takeaway', name: '外卖', amount_fen: 8888 }];
    const legacyExpense = [{ category: 'marketing', name: '营销', sub_items: [
      { sub_item: '外卖平台佣金', amount_fen: 1000 }, { sub_item: '外卖配送服务费', amount_fen: 500 },
    ] }];
    const legacy = validateInput({
      shop_id: 'shop_r896nzz', month: '2026-11',
      income_items: legacyIncome, expense_items: legacyExpense, direct_consume_fen: 0,
    });
    out.E1 = !!legacy && legacy.error === null
      && legacy.incomeItems.find((x) => x.category === 'takeaway').amountFen === 8888;
    out.E2 = !!legacy && legacy.error === null
      && legacy.expenseItems.find((x) => x.category === 'marketing').amountFen === 1500;
    const back = p.rebuildFromItems(TERMS.ledger.income, legacyIncome, TERMS.ledger.incomeScope);
    const backTw = back.find((x) => x.category === 'takeaway');
    out.E3 = !!backTw && backTw.rows.length === 1
      && String(backTw.rows[0].amountYuan) === String(api.fenToYuan(8888));

    // ── G 旧账 qty 契约（Number('') === 0 陷阱；本批实测抓到 qty=0 凭空写回）──
    const legacyNoQty = [{ category: 'takeaway', name: '外卖', amount_fen: 173456, sub_items: [
      { sub_item: platforms[0], amount_fen: 123456 },
      { sub_item: platforms[1], amount_fen: 50000 },
    ] }];
    const backNoQty = p.rebuildFromItems(TERMS.ledger.income, legacyNoQty, TERMS.ledger.incomeScope);
    const payloadNoQty = p.buildItems(backNoQty).find((x) => x.category === 'takeaway');
    out.G1 = !!payloadNoQty && payloadNoQty.sub_items.length === 2
      && payloadNoQty.sub_items.every((si) => si.qty === undefined);
    const legacyRealQty = [{ category: 'takeaway', name: '外卖', amount_fen: 173456, sub_items: [
      { sub_item: platforms[0], amount_fen: 123456, qty: 120 },
      { sub_item: platforms[1], amount_fen: 50000 },
    ] }];
    const backRealQty = p.rebuildFromItems(TERMS.ledger.income, legacyRealQty, TERMS.ledger.incomeScope);
    const payloadRealQty = p.buildItems(backRealQty).find((x) => x.category === 'takeaway');
    out.G2 = !!payloadRealQty && payloadRealQty.sub_items[0].qty === 120
      && payloadRealQty.sub_items[1].qty === undefined;
    out.G3 = out.B3 === true;   // initGroups 新账（本就没有 qty 字段）同样不得凭空写
  } catch (e) {
    out.FATAL = String(e && e.message || e);
  }
  return out;
}

let pass = 0, failN = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' — ' + detail : '')); }
  else { failN++; console.log('  ❌ ' + name + (detail ? ' — ' + detail : '')); }
}

const base = scenario(inputSrc, resultSrc, resultWxml);
console.log('===== A 页面初始化与输入（真跑 handler）=====');
['A1', 'A2', 'A3', 'A4', 'A5'].forEach((k) => check(k, base[k] === true, base.FATAL || ''));
console.log('===== B 保存载荷（只送填过的行）=====');
['B1', 'B2', 'B3', 'B4'].forEach((k) => check(k, base[k] === true));
console.log('===== C 云端校验与利润引擎（净额不双扣）=====');
['C1', 'C2', 'C3', 'C4', 'C5', 'C6'].forEach((k) => check(k, base[k] === true));
console.log('===== D 结果页展示（恒 100% 到手率已撤）=====');
['D1', 'D2', 'D3', 'D4'].forEach((k) => check(k, base[k] === true));
console.log('===== E 旧账兼容（已删费用项 / 旧形态大类金额）=====');
['E1', 'E2', 'E3'].forEach((k) => check(k, base[k] === true));
console.log('===== G 旧账 qty 契约（不臆造订单数）=====');
['G1', 'G2', 'G3'].forEach((k) => check(k, base[k] === true));

console.log('===== F 变异回灌（证明判据有牙，不是恒绿）=====');
const MUT_NET = 'netFen: incomeFen,';
check('F1 变异「到手额再扣一次平台费」必须被 D1 抓红',
  inputSrc !== undefined && resultSrc.indexOf(MUT_NET) >= 0 &&
  scenario(inputSrc, resultSrc.replace(MUT_NET, 'netFen: incomeFen - 10000,'), resultWxml).D1 === false);
const MUT_FILTER = '.filter((r) => this._hasVal(r.amountYuan) || this._hasVal(r.qty))';
check('F2 变异「空行也送进云端」必须被 B1 抓红',
  inputSrc.indexOf(MUT_FILTER) >= 0 &&
  scenario(inputSrc.replace(MUT_FILTER, '.filter(() => true)'), resultSrc, resultWxml).B1 === false);
check('F3 变异「恢复恒 100% 到手率行」必须被 D4 抓红',
  scenario(inputSrc, resultSrc, resultWxml + '\n<view>{{settle.netRate}}%</view>').D4 === false);
const MUT_QTY = "const qHas = qRaw !== undefined && qRaw !== null && String(qRaw).trim() !== '';";
check('F5 变异「空 qty 被当成 0 写回」必须被 G1 抓红',
  inputSrc.indexOf(MUT_QTY) >= 0 &&
  scenario(inputSrc.replace(MUT_QTY, 'const qHas = true;'), resultSrc, resultWxml).G1 === false);
check('F4 正常源码链路无异常（fail-closed）', !base.FATAL, base.FATAL || '无异常');

console.log('\n===== 外卖净收入页面真跑守卫：' + pass + ' 通过 / ' + failN + ' 失败 =====');
process.exit(failN === 0 ? 0 : 1);
