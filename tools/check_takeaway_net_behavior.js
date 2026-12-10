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

    // ── H 预设平台全集常驻（R897 真机 P0：读回只渲染填过的平台）──
    // 🔴 为什么必须单独立一组：A1 只测了 **initGroups（空账）** 这一条路径，
    //   而老板实际每天走的是 **rebuildFromItems（读回已有账）**。两条路径都过同一个装配口
    //   这个假设从来没被验证过 —— 真机就是这样炸的：上月只在美团/淘宝卖过，这月京东整行消失，
    //   外卖段又没有「+ 添加平台」⇒ 那个平台这辈子再也填不了。门禁 375/375 全绿。
    const onlyTwo = [{ category: 'takeaway', name: '外卖', sub_items: [
      { sub_item: platforms[0], amount_fen: 500000 },
      { sub_item: platforms[1], amount_fen: 120000 },
    ] }];
    const backTwo = p.rebuildFromItems(TERMS.ledger.income, onlyTwo, TERMS.ledger.incomeScope)
      .find((x) => x.category === 'takeaway');
    out.H1 = !!backTwo && backTwo.rows.length === platforms.length;
    out.H2 = !!backTwo && platforms.every((n, i) => backTwo.rows[i].subItem === n);
    out.H3 = !!backTwo && backTwo.rows[0].amountYuan === '5000.00'
      && backTwo.rows[1].amountYuan === '1200.00'
      && backTwo.rows[2].amountYuan === '' && backTwo.rows[3].amountYuan === '';   // 没卖的留空，不臆造 0
    // 老账（整类总额、无平台细项）不得因为铺全平台而丢钱 —— 归到兜底平台
    const legacyLump = p.rebuildFromItems(TERMS.ledger.income,
      [{ category: 'takeaway', name: '外卖', amount_fen: 888800 }], TERMS.ledger.incomeScope)
      .find((x) => x.category === 'takeaway');
    const lumpSum = legacyLump.rows.reduce((s, r) => s + (Number(r.amountYuan) || 0), 0);
    out.H4 = legacyLump.rows.length === platforms.length && Math.round(lumpSum * 100) === 888800;
    // 保存出去的仍是「只送填过的行」（空平台不往后端塞空 sub_item）
    const onlyTwoOut = p.buildItems([{ category: 'takeaway', rows: backTwo.rows }])
      .find((x) => x.category === 'takeaway');
    out.H5 = !!onlyTwoOut && onlyTwoOut.sub_items.length === 2;

    // ── I 草稿回填也必须过装配口（R897 P0 第二例：真机带着旧草稿）──
    // 🔴 为什么 H 组没抓住：H 测的是 `rebuildFromItems`（云端读回），而真机还有**第三条入口** ——
    //   本地草稿 `applyDraftFromStorage()`。它原本 setData 直接覆盖 incomeGroups / expenseGroups，
    //   **绕过了唯一的装配口**。老板手机上一定存着上一版留下的旧草稿（外卖 2 行），
    //   于是即便云端返回 4 行、initGroups 也铺 4 行，草稿一覆盖照样变回 2 行。
    //   ⇒ 李老师截图「外卖体现的还是两个」正是这条路径；桩真跑前两条路径全是绿的。
    //   判据：喂一份「旧版草稿」（外卖只有 2 行、无 rid、无 notesOn），回填后必须仍是 4 行全集。
    {
      const p2 = instance(ic);
      p2.initGroups();
      // 伪造旧草稿：模拟上一版存下来的形态（只有卖过的 2 个平台、无 rid / 无 notesOn）
      const legacyGroups = (p2.data.incomeGroups || []).map((x) => (
        x.category !== 'takeaway' ? x : Object.assign({}, x, {
          rows: [
            { subItem: platforms[0], amountYuan: '5000.00' },
            { subItem: platforms[1], amountYuan: '2500.00' },
          ],
        })
      ));
      // ★ 调的是生产代码里的真实方法（不是抄一份算法）—— 抄一份就测不到真实现
      const draftOut = p2.rehydrateGroups(legacyGroups, TERMS.ledger.income);
      const twDraft = draftOut.find((x) => x.category === 'takeaway');
      out.I1 = !!twDraft && twDraft.rows.length === platforms.length;
      out.I2 = !!twDraft && twDraft.rows.length === platforms.length
        && platforms.every((n, i) => twDraft.rows[i] && twDraft.rows[i].subItem === n);
      out.I3 = !!twDraft && twDraft.rows.length > 1
        && twDraft.rows[0].amountYuan === '5000.00' && twDraft.rows[1].amountYuan === '2500.00';
      // 装配口负责的派生字段必须齐（rid 唯一、fixed 标记）—— 草稿路径也不能少
      out.I4 = !!twDraft && twDraft.rows.every((x) => !!x.rid)
        && new Set(twDraft.rows.map((x) => x.rid)).size === twDraft.rows.length
        && twDraft.rows.every((x) => x.fixed === true);
      // 🔴 I5：**旧草稿里的 items 也是旧的**（R896nzz 扩清单之前只存了 2 项）。
      //   items 是「预设全集」的真相源，属于 terms，不属于草稿 —— 若让草稿的 items 赢，
      //   `g.unused`（「还没加的有：京东外卖、其他外卖」这行提示）会少算两个平台，
      //   老板永远看不到它们。⇒ 回填后 items 必须等于 terms 全集。
      const legacyItems = (p2.data.incomeGroups || []).find((x) => x.category === 'takeaway');
      const legacyWithStaleItems = legacyGroups.map((x) => (
        x.category !== 'takeaway' ? x : Object.assign({}, x, { items: platforms.slice(0, 2) })
      ));
      const staleOut = p2.rehydrateGroups(legacyWithStaleItems, TERMS.ledger.income)
        .find((x) => x.category === 'takeaway');
      out.I5 = !!staleOut && Array.isArray(staleOut.items)
        && staleOut.items.length === platforms.length
        && platforms.every((n, i) => staleOut.items[i] === n)
        && !!legacyItems;   // 前提：terms 侧确实有这组（防两边都空导致恒真）
    }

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
    // 🔴 R897：原判据「读回只有 1 行且金额在首行」—— 那是「只渲染后端返回行」时代的口径。
    //   铺全平台后必然是 4 行，金额归到兜底平台（其他外卖）。判据改为**语义级**：
    //   行数 = 平台全集、金额合计 = 8888（一分不丢），这才是这条断言真正要守的东西。
    const backSum = backTw ? backTw.rows.reduce((s, r) => s + Math.round((Number(r.amountYuan) || 0) * 100), 0) : -1;
    out.E3 = !!backTw && backTw.rows.length === platforms.length && backSum === legacyIncome[0].amount_fen;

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
console.log('===== H 预设平台全集常驻（读回已有账也必须是 4 行）=====');
['H1', 'H2', 'H3', 'H4', 'H5'].forEach((k) => check(k, base[k] === true));
console.log('===== I 草稿回填也必须过装配口（真机带旧草稿 P0）=====');
['I1', 'I2', 'I3', 'I4', 'I5'].forEach((k) => check(k, base[k] === true));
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
// 🔴 R897：qty 现在有**两道**防线 —— ① 装配时捡回 qtyOf（否则读回就丢）
//   ② buildItems 里 qHas 判空（空 qty 不得写成 0）。只变异 ② 已不能单独让 G1 变红
//   （G1 走的是「读回后保存」，装配那道先挡住了）。⇒ 两条各变一次，都必须是 G1 抓红。
//   ⚠️ ② 的变异改成**直接喂 buildItems 一个 qty:'' 的行** —— 上游已经挡住空串，
//      但 buildItems 是独立导出面，它自己的契约必须单独守得住（纵深防御不能靠别人兜）。
check('F5 变异「buildItems 把空 qty 当 0 写回」必须被抓红（直接喂 qty:"" 到 buildItems）',
  inputSrc.indexOf(MUT_QTY) >= 0 && (() => {
    const TP0 = (((TERMS.ledger.income.find((g) => g.category === 'takeaway') || {}).items) || [])[0];
    const probe = (text) => {
      const cfg2 = loadPage(INPUT_REL, text);
      const pp = instance(cfg2);
      const out = pp.buildItems([{ category: 'takeaway', label: '外卖', items: [],
        rows: [{ subItem: TP0, amountYuan: '100', qty: '' }] }]);
      const tw2 = out.find((x) => x.category === 'takeaway');
      return !!(tw2 && tw2.sub_items[0] && tw2.sub_items[0].qty === undefined);
    };
    return probe(inputSrc) === true && probe(inputSrc.replace(MUT_QTY, 'const qHas = true;')) === false;
  })(), '正常源码不写 qty；变异后写成 0/NaN');
const MUT_QTY_KEEP = 'const o = qtyOf[r.subItem] !== undefined ? Object.assign({}, r, { qty: qtyOf[r.subItem] }) : r;';
check('F5b 变异「装配时丢掉 qty（旧账订单数被清零）」必须被 G2 抓红',
  inputSrc.indexOf(MUT_QTY_KEEP) >= 0 &&
  scenario(inputSrc.replace(MUT_QTY_KEEP, 'const o = r;'), resultSrc, resultWxml).G2 === false);
// F6：把外卖装配退回「只按后端返回的行铺」 —— 真机 P0 的原形，H1/H2 必须抓红
const MUT_TW_ASSEMBLE = "else if (g.category === 'takeaway') out = this.decorateTakeoutRows(rows);";
check('F6 变异「外卖退回只按后端返回铺行」必须被 H1 抓红',
  inputSrc.indexOf(MUT_TW_ASSEMBLE) >= 0 &&
  scenario(inputSrc.replace(MUT_TW_ASSEMBLE,
    "else if (g.category === 'takeaway') out = markFixedRows(rows, g.items).map(ensureRid);"),
    resultSrc, resultWxml).H1 === false);
// F7：老账兜底失效（无名金额行被丢弃）—— H4 必须抓红
const MUT_LUMP = "if (!n && a && fallback) return Object.assign({}, r, { subItem: fallback });";
check('F7 变异「老账无名金额不归兜底平台（等于丢钱）」必须被 H4 抓红',
  inputSrc.indexOf(MUT_LUMP) >= 0 &&
  scenario(inputSrc.replace(MUT_LUMP, 'if (false) return r;'), resultSrc, resultWxml).H4 === false);
// F8：草稿回填退回「整组原样覆盖」—— 真机 P0 的原形，I1/I2 必须抓红
const MUT_REHY = 'o.rows = this.decorateRows(o, Array.isArray(g.rows) ? g.rows : []);';
check('F8 变异「草稿回填绕过装配口（整组原样覆盖）」必须被 I1/I2 抓红',
  inputSrc.indexOf(MUT_REHY) >= 0 && (() => {
    const m = scenario(inputSrc.replace(MUT_REHY, 'o.rows = Array.isArray(g.rows) ? g.rows : [];'),
      resultSrc, resultWxml);
    return m.I1 === false && m.I2 === false;
  })());
check('F4 正常源码链路无异常（fail-closed）', !base.FATAL, base.FATAL || '无异常');
// F9：items 让草稿赢（旧草稿只存了 2 个平台名）—— I5 必须抓红
//   这是「预设全集的真相源必须属于 terms」的反向腿：装配口若把 g.items 放在 def.items 前面，
//   老板永远看不到「还没加的有：京东外卖、其他外卖」这行提示（items 少 2 项）。
const MUT_ITEMS = 'const items = (def && def.items) || g.items || [];';
check('F9 变异「items 让旧草稿赢（预设全集缩水）」必须被 I5 抓红',
  inputSrc.indexOf(MUT_ITEMS) >= 0 &&
  scenario(inputSrc.replace(MUT_ITEMS, 'const items = g.items || (def && def.items) || [];'),
    resultSrc, resultWxml).I5 === false);
console.log('\n===== 外卖净收入页面真跑守卫：' + pass + ' 通过 / ' + failN + ' 失败 =====');
process.exit(failN === 0 ? 0 : 1);
