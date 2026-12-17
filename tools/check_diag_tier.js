#!/usr/bin/env node
// tools/check_diag_tier.js —— 诊断页「免费简诊 / 完整报告」两层守卫（R928a · R927f/R927g 终裁）
//
// 为什么立：
//   R927f 终裁 P0-2 / P0-12：免费只返回简诊（等级+分数+覆盖率+最严重 1 条风险信号；最多展示 11 项标题不给结论），
//   完整报告（11 项逐项拆解/全部信号/短板 Top3/行动建议/趋势证据）未开通不下发；
//   且「点『生成完整报告』才校验/扣额度」—— 打开页面不能偷偷把单次额度扣掉。
//   这几条都**静默失效**：字段多下发一截没人报错、额度被偷扣也没人报错（只会在真机账单里被发现）。
//
// 判据分组：
//   A brief.js 纯函数（白名单字段 / 只留最严重 1 条 / 空输入不崩）
//   B canRunDiagnosis wantFull（不点不扣、点了才扣、订阅/缓存照常放行）
//   C getDiagnosis main 真跑（桩 db + 桩 common 开关：简诊/完整/额度/缓存/订阅/免费期六种路径）
//   D 前端接线（result.js / result.wxml / terms 双副本）
//
// 运行：node tools/check_diag_tier.js

'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.resolve(__dirname, '..');
const FN_DIR = path.join(ROOT, 'cloudfunctions/getDiagnosis');
const SRC = path.join(FN_DIR, 'index.js');

let pass = 0, failN = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { failN++; console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}
const sec = (t) => console.log('\n===== ' + t + ' =====');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

(async () => {
  console.log('[R928a] 诊断页免费简诊 / 完整报告两层守卫');

  // =====================================================
  // A · brief.js 纯函数
  // =====================================================
  sec('A · brief.js 免费简诊层（只给等级+分数+覆盖+最严重 1 条信号+11 项标题）');
  const { buildBrief } = require(path.join(FN_DIR, 'brief.js'));

  const FULL = {
    diagnosis: {
      level: 'warn', score: 66.6, coverage: 80,
      redlineHit: [
        { code: 'R1', label: '现金枯竭', judged: true, hit: true, evidence: '账上现金只够撑 0.5 个月' },
        { code: 'R5', label: '借贷', judged: true, hit: true, evidence: '在靠借钱撑着' },
      ],
      redlineUnjudged: [{ code: 'R7', label: '储值' }],
      metrics: [
        { key: 'cash', label: '现金', weight: 10, kind: 'auto', score: 20, hasData: true, note: '现金能撑 0.5 个月', basis: '警戒线 3 个月' },
        { key: 'rent', label: '房租', weight: 10, kind: 'auto', score: 55, hasData: true, note: '房租占 22%', basis: '警戒 18%' },
      ],
      anchors: [{ key: 'rent', label: '房租', lost: 4.5, note: '房租占 22%' }],
    },
    derived: { monthsUsed: 3, month: '2026-11', lossMonths: 3, avgMonthlyNetLossFen: 1500000, lossTruncated: false },
    basis: { months: [{ month: '2026-11', profitFen: -2000000 }] },
    plan: { tierText: '预警档', actions: [{ key: 'cash', text: '先砍掉最亏的一项' }] },
  };
  const b = buildBrief(FULL);
  check('A-① 等级/分数/覆盖率照原样保留（简诊第一屏的三件事）',
    b.diagnosis.level === 'warn' && b.diagnosis.score === 66.6 && b.diagnosis.coverage === 80,
    JSON.stringify({ lv: b.diagnosis.level, sc: b.diagnosis.score, cov: b.diagnosis.coverage }));
  check('A-② 🔴 redlineHit 只留最严重 1 条（第二条起属完整报告）',
    b.diagnosis.redlineHit.length === 1 && b.diagnosis.redlineHit[0].code === 'R1',
    JSON.stringify(b.diagnosis.redlineHit));
  const mKeys = new Set();
  b.diagnosis.metrics.forEach((m) => Object.keys(m).forEach((k) => mKeys.add(k)));
  check('A-③ 🔴 metrics 只有标题/权重/有无数据 —— 分数/note/basis 一律不下发',
    b.diagnosis.metrics.every((m) => m.score === undefined && m.note === undefined && m.basis === undefined)
    && ['key', 'label', 'weight', 'kind', 'hasData'].every((k) => mKeys.has(k)),
    '键=' + Array.from(mKeys).join(','));
  check('A-④ 🔴 完整报告字段（anchors/plan/basis/display/redlineUnjudged）不在简诊出参里',
    b.anchors === undefined && b.plan === undefined && b.basis === undefined
    && b.display === undefined && b.diagnosis.anchors === undefined
    && b.diagnosis.redlineUnjudged === undefined && b.diagnosis.missing === undefined);
  check('A-⑤ 🔴 趋势证据（连亏月数/月均净亏/利润明细）不下发；只留 monthsUsed/month 说清「数据不足」出路',
    b.derived.lossMonths === undefined && b.derived.avgMonthlyNetLossFen === undefined
    && b.derived.monthsUsed === 3 && b.derived.month === '2026-11',
    JSON.stringify(b.derived));
  let emptyOk = true;
  try { const e = buildBrief({}); emptyOk = e.diagnosis.level === 'insufficient' && e.diagnosis.redlineHit.length === 0 && e.derived.monthsUsed === 0; } catch (e) { emptyOk = false; }
  check('A-⑥ 空输入 fail-safe（数据不足 + 空信号，不抛异常）', emptyOk);

  // =====================================================
  // B · canRunDiagnosis：wantFull 不点不扣、点了才扣
  // =====================================================
  sec('B · canRunDiagnosis 的 wantFull（进页面不偷扣单次额度）');
  const D = require(path.join(FN_DIR, 'cx_diagnosisEntitlement.js'));

  function mkDb(o) {
    const opt = o || {};
    const calls = { update: 0 };
    function mkQ(name) {
      const q = {
        where() { return q; }, orderBy() { return q; }, limit() { return q; },
        async get() {
          const isReport = name === 'shop_diagnosis_report';
          if (isReport && opt.reportHit) return { data: [opt.reportHit] };
          if (name === 'shop_diagnosis_credit' && Number(opt.creditsLeft || 0) > 0) {
            return { data: [{ shop_id: 's1', credits_left: Number(opt.creditsLeft) }] };
          }
          return { data: [] };
        },
        async count() { return { total: opt.countTotal || 0 }; },
        async update() { calls.update++; return { stats: { updated: opt.updateN == null ? 1 : opt.updateN } }; },
      };
      return q;
    }
    return {
      calls,
      collection(name) { return mkQ(name); },
      command: { gte: (v) => ({ $gte: v }), inc: (v) => ({ $inc: v }) },
    };
  }
  const BASE = { userId: 'u1', shopId: 's1', diagType: 'close', snapshotHash: 'snap-1', now: 1000 };

  // 单次额度 1 次、未点「生成完整报告」⇒ need_generate，且不扣（update 0 次）
  const dbPeek = mkDb({ updateN: 1, creditsLeft: 1 });
  const peek = await D.canRunDiagnosis(dbPeek, Object.assign({}, BASE));
  check('B-① 🔴 有 1 次额度但只是打开页面（wantFull 未传）⇒ need_generate + creditsLeft=1，**不扣额度**',
    peek.allowed === false && peek.reason === 'need_generate' && peek.creditsLeft === 1 && dbPeek.calls.update === 0,
    JSON.stringify({ allowed: peek.allowed, reason: peek.reason, creditsLeft: peek.creditsLeft, updates: dbPeek.calls.update }));

  // 点「生成完整报告」⇒ wantFull=true ⇒ 放行并消费
  const dbGen = mkDb({ updateN: 1, creditsLeft: 1 });
  const gen = await D.canRunDiagnosis(dbGen, Object.assign({}, BASE, { wantFull: true }));
  check('B-② 🔴 点了「生成完整报告」（wantFull=true）⇒ 放行 single 且真扣 1 次（update 1 次）',
    gen.allowed === true && gen.paySource === 'single' && gen.creditsLeft === 0 && dbGen.calls.update === 1,
    JSON.stringify({ allowed: gen.allowed, paySource: gen.paySource, updates: dbGen.calls.update }));

  // 订阅用户：不点也完整
  const dbPaid = mkDb({});
  // 用 reportHit 模拟不了订阅，直接走 judge 路径：paid 由 loadExpireAt 读库，mkDb 的 shop_entitlement 返回空
  // ⇒ 这里改用 canRunDiagnosis 的缓存分支证明「不点也给完整」的另一条（缓存）
  const dbCache = mkDb({ reportHit: { created_at: 1000, pay_source: 'single', report_id: 'rep1' } });
  const cache = await D.canRunDiagnosis(dbCache, Object.assign({}, BASE));
  check('B-③ 24h 缓存命中（已生成过）⇒ 不点也给完整，且不扣额度',
    cache.allowed === true && cache.useCache === true && dbCache.calls.update === 0);

  // =====================================================
  // C · getDiagnosis main 真跑（桩 db + 桩 FREE_ACCESS）
  // =====================================================
  sec('C · getDiagnosis main 真跑（简诊/完整/额度/缓存/订阅/免费期）');
  const realCommon = require(path.join(FN_DIR, 'cx_index.js'));
  let state = null;
  function resetState(o) {
    const opt = o || {};
    state = {
      user: [{ openid: 'oid1', is_deleted: false, user_id: 'u1' }],
      shop: Object.assign({
        shop_id: 's1', user_id: 'u1', is_deleted: false, biz_type: 'dining', city_tier: 'tier2',
        diag_facts: { cash_on_hand_fen: 800000, rating: 4.2, business_district: 'stable', lease_months_left: 24, debt_level: 'none', food_safety_event: false },
      }, opt.shop || {}),
      accounts: [
        { month: '2026-11', income_total_fen: 10000000, total_factor_real_profit_fen: -2000000, gross_margin_pct: 62, expense_items: [] },
        { month: '2026-10', income_total_fen: 9800000, total_factor_real_profit_fen: -1500000, gross_margin_pct: 60, expense_items: [] },
        { month: '2026-09', income_total_fen: 10200000, total_factor_real_profit_fen: -1000000, gross_margin_pct: 61, expense_items: [] },
      ],
      entitlement: opt.entitlement || [],
      credits: opt.credits || [],
      reports: [],
      calls: { creditUpdate: 0, reportAdd: 0 },
    };
  }
  const dbStub = {
    command: { gte: (v) => ({ $gte: v }), inc: (v) => ({ $inc: v }) },
    collection(name) {
      const chain = {
        _where: null, _doc: null,
        where(q) { this._where = q; return this; },
        orderBy() { return this; }, skip() { return this; }, limit() { return this; },
        doc(id) { this._doc = id; return this; },
        async get() {
          if (name === 'user') return { data: state.user };
          if (name === 'shop') {
            if (this._doc) return { data: (this._doc === state.shop.shop_id) ? state.shop : null };
            const w = this._where || {};
            const k = w.shop_id || w.id;
            if (k && k !== state.shop.shop_id) return { data: [] };
            return { data: [state.shop] };
          }
          if (name === 'shop_monthly_account') return { data: state.accounts };
          if (name === 'shop_entitlement') return { data: state.entitlement };
          if (name === 'shop_diagnosis_credit') return { data: state.credits };
          if (name === 'shop_diagnosis_report') return { data: state.reports };
          if (name === 'rate_limit_counter') return { data: { count: 1 } };
          return { data: [] };
        },
        async count() {
          if (name === 'shop_diagnosis_report') return { total: state.reports.length };
          return { total: 0 };
        },
        async add(arg) {
          if (name === 'shop_diagnosis_report') { state.reports.push((arg && arg.data) || {}); state.calls.reportAdd++; }
          return { _id: 'x' };
        },
        async update(arg) {
          if (name === 'shop_diagnosis_credit') {
            state.calls.creditUpdate++;
            const inc = arg && arg.data && arg.data.credits_left;
            const n = (inc && inc.$inc) || 0;
            state.credits.forEach((c) => { c.credits_left = Math.max(0, Number(c.credits_left || 0) + n); });
            return { stats: { updated: 1 } };
          }
          return { stats: { updated: 1 } };
        },
      };
      return chain;
    },
  };
  const SDK = { init() {}, DYNAMIC_CURRENT_ENV: '', database() { return dbStub; }, getWXContext() { return { OPENID: 'oid1' }; } };

  function loadMain(freeAccess) {
    const origResolve = Module._resolveFilename;
    const origLoad = Module._load;
    Module._resolveFilename = function (req, parent) {
      if (req === 'wx-server-sdk') return 'wx-server-sdk';
      return origResolve.apply(this, arguments);
    };
    Module._load = function (req, parent, isMain) {
      if (req === 'wx-server-sdk') return SDK;
      if (req === './common' && parent && parent.filename === SRC) {
        return Object.assign({}, realCommon, { FREE_ACCESS: !!freeAccess });
      }
      return origLoad.apply(this, arguments);
    };
    try {
      delete require.cache[require.resolve(SRC)];
      const E = require(SRC);
      return E;
    } finally {
      Module._resolveFilename = origResolve;
      Module._load = origLoad;
    }
  }

  // C-1 免费期（FREE_ACCESS=true）：一律完整报告
  resetState({ credits: [] });
  let M = loadMain(true);
  let r1 = await M.main({ shop_id: 's1' });
  check('C-① 免费期（FREE_ACCESS=true）⇒ 完整报告（tier=full、有 plan/basis/11 项分数）',
    r1 && r1.code === 'SUCCESS' && r1.data && r1.data.tier === 'full' && r1.data.locked === false
    && Array.isArray(r1.data.plan && r1.data.plan.actions) && !!r1.data.basis
    && typeof r1.data.diagnosis.metrics[0].score === 'number',
    JSON.stringify({ code: r1 && r1.code, tier: r1 && r1.data && r1.data.tier }));

  // C-2 收费期 · 未付费无额度 ⇒ 简诊（不下发完整字段、不落报告）
  resetState({ credits: [] });
  M = loadMain(false);
  let r2 = await M.main({ shop_id: 's1' });
  const d2 = r2 && r2.data || {};
  check('C-② 🔴 收费期未付费 ⇒ 只回简诊（tier=brief/locked=true/lockReason=need_pay），不再整页 FEATURE_LOCKED',
    r2 && r2.code === 'SUCCESS' && d2.tier === 'brief' && d2.locked === true && d2.lockReason === 'need_pay' && d2.creditsLeft === 0,
    JSON.stringify({ code: r2 && r2.code, tier: d2.tier, lockReason: d2.lockReason }));
  check('C-③ 🔴 简诊出参不含完整报告字段：无 plan/basis/display、metrics 无 score/note/basis、redlineHit ≤ 1',
    d2.plan === undefined && d2.basis === undefined && d2.display === undefined
    && d2.diagnosis.metrics.every((m) => m.score === undefined && m.note === undefined && m.basis === undefined)
    && d2.diagnosis.redlineHit.length <= 1
    && d2.diagnosis.anchors === undefined && d2.diagnosis.redlineUnjudged === undefined,
    'metrics 键=' + Object.keys(d2.diagnosis.metrics[0]).join(',') + ' 信号数=' + d2.diagnosis.redlineHit.length);
  check('C-④ 🔴 免费简诊不写报告台账（不占限流计数、不扣额度）', state.calls.reportAdd === 0 && state.calls.creditUpdate === 0,
    JSON.stringify(state.calls));

  // C-5 收费期 · 有 1 次额度 · 页面加载（不传 full）⇒ 简诊 + need_generate，额度不扣
  resetState({ credits: [{ shop_id: 's1', credits_left: 1 }] });
  M = loadMain(false);
  let r3 = await M.main({ shop_id: 's1' });
  const d3 = r3 && r3.data || {};
  check('C-⑤ 🔴 有 1 次额度但只打开页面（未传 full）⇒ 简诊 + lockReason=need_generate + creditsLeft=1，额度没被偷扣',
    r3 && r3.code === 'SUCCESS' && d3.tier === 'brief' && d3.lockReason === 'need_generate' && d3.creditsLeft === 1
    && state.credits[0].credits_left === 1 && state.calls.creditUpdate === 0,
    JSON.stringify({ lockReason: d3.lockReason, creditsLeft: d3.creditsLeft, storeLeft: state.credits[0].credits_left }));

  // C-6 点「生成完整报告」（full:true）⇒ 完整报告 + 扣 1 次 + 落台账
  let r4 = await M.main({ shop_id: 's1', full: true });
  const d4 = r4 && r4.data || {};
  check('C-⑥ 🔴 点「生成完整报告」（full:true）⇒ tier=full + 扣 1 次额度 + 写 1 条报告台账',
    r4 && r4.code === 'SUCCESS' && d4.tier === 'full' && d4.locked === false && !!d4.plan && !!d4.basis
    && state.credits[0].credits_left === 0 && state.calls.creditUpdate === 1 && state.calls.reportAdd === 1,
    JSON.stringify({ tier: d4.tier, left: state.credits[0].credits_left, calls: state.calls }));

  // C-7 生成后 24h 内再次打开（不传 full）⇒ 缓存命中仍给完整（不重复扣）
  let r5 = await M.main({ shop_id: 's1' });
  const d5 = r5 && r5.data || {};
  check('C-⑦ 已生成报告 24h 内重看（不传 full）⇒ 缓存命中仍完整，不再扣额度',
    r5 && r5.code === 'SUCCESS' && d5.tier === 'full' && state.credits[0].credits_left === 0 && state.calls.creditUpdate === 1,
    JSON.stringify({ tier: d5.tier, calls: state.calls }));

  // C-8 订阅有效 ⇒ 不传 full 也给完整，不扣额度
  resetState({ entitlement: [{ shop_id: 's1', expire_at: Date.now() + 86400000 }], credits: [] });
  M = loadMain(false);
  let r6 = await M.main({ shop_id: 's1' });
  const d6 = r6 && r6.data || {};
  check('C-⑧ 订阅期内（按店 expire_at 未到期）⇒ 不传 full 也给完整，不扣额度',
    r6 && r6.code === 'SUCCESS' && d6.tier === 'full' && d6.locked === false && state.calls.creditUpdate === 0,
    JSON.stringify({ tier: d6.tier, calls: state.calls }));

  // C-9 别人的店（越权）仍被拦 —— 简诊层不松鉴权
  resetState({ credits: [] });
  M = loadMain(false);
  let r7 = await M.main({ shop_id: 's_other' });
  check('C-⑨ 简诊层不松鉴权：越权读别家店仍失败（FORBIDDEN/NOT_FOUND）',
    r7 && r7.code !== 'SUCCESS', JSON.stringify({ code: r7 && r7.code }));

  // =====================================================
  // D · 前端接线
  // =====================================================
  sec('D · 前端两层渲染接线（result.js / result.wxml / terms 双副本）');
  const RJS = fs.readFileSync(path.join(ROOT, 'subpkg/biz/diag/result.js'), 'utf8');
  const WXML = fs.readFileSync(path.join(ROOT, 'subpkg/biz/diag/result.wxml'), 'utf8');
  const TERMS_A = fs.readFileSync(path.join(ROOT, 'miniprogram/i18n/terms.js'), 'utf8');
  const TERMS_B = fs.readFileSync(path.join(ROOT, 'specs/dev-specs/i18n/terms.js'), 'utf8');
  const JSX = strip(RJS), WX = WXML;

  check('D-① result.js 识别 tier=brief 并只在点生成时传 full:true',
    /tier\s*===\s*'brief'/.test(JSX) && /wantFull\s*\?\s*\{\s*full:\s*true\s*\}/.test(JSX) && /onGenerateFull\s*\(/.test(JSX));
  check('D-② 简诊层不装配 11 项拆解/处方/依据（inds 空、basisLines 空、memberLine 空）',
    /const inds = brief \? \[\]/.test(JSX) && /if \(!brief\) \{/.test(JSX) && /let memberLine = brief \? ''/.test(JSX));
  check('D-③ wxml 有锁定卡（brief 才显示）且主按钮绑 onGenerateFull',
    /wx:if="\{\{brief\}\}"/.test(WX) && /bindtap="onGenerateFull"/.test(WX) && /t\.lockCta/.test(WX));
  check('D-④ wxml 完整报告段只在 !brief 渲染（处方卡 / 11 项拆解 / 依据折叠）',
    /dg-plan" wx:if="\{\{!brief\}\}"/.test(WX) && /wx:if="\{\{!brief && topInds\.length\}\}"/.test(WX)
    && /wx:if="\{\{!brief \|\| moreMonthsText\}\}"/.test(WX));
  check('D-⑤ 文案双副本逐字一致，且新键齐全（briefTag/lockTitle/lockBody/lockPrice/lockCreditHint/lockCta/lockPricing）',
    TERMS_A === TERMS_B && ['briefTag', 'lockTitle', 'lockBody', 'lockPrice', 'lockCreditHint', 'lockCta', 'lockPricing'].every((k) => new RegExp(k + ':').test(TERMS_A)));
  check('D-⑥ 云函数入口源码真 require brief.js 且把 wantFull 传给 canRunDiagnosis（剥注释后）',
    /require\(['"]\.\/brief['"]\)/.test(strip(fs.readFileSync(SRC, 'utf8')))
    && /canRunDiagnosis\(db,\s*\{[^}]*wantFull/.test(strip(fs.readFileSync(SRC, 'utf8'))));

  console.log('\n===== R928a 诊断两层守卫结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
  process.exit(failN ? 1 : 0);
})().catch((e) => { console.error('守卫异常：', e && e.stack || e); process.exit(1); });
