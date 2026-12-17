#!/usr/bin/env node
// tools/check_report_archive.js —— 「已生成报告永久可看 + 退款收回访问」守卫（R928g）
//
// 为什么立：
//   R927f/g 终裁：19.9 单次 = 1 份完整报告额度；**已生成报告永久可看（到期只锁再跑）**；
//   **退款后立即收回在线权益/单次报告访问权**（R927h 豆包复核：报告访问须校验会员有效或对应订单未退款）。
//   此前只靠 24h 缓存 ⇒ 过期后老板自己花钱买的报告打不开（差评点）；退款后也无从收回（白嫖点）。
//   这两条都静默失效 ⇒ 用 main 真跑（桩 db）+ service 真跑钉死：
//
//   A 报告存档：生成完整报告时写 report_snapshot + order_no + revoked:false；消费额度认领来源订单号
//   B 永久可看：24h 缓存过期后、无订阅无额度 ⇒ 仍返回完整报告（archived=true），不扣额度、不落新行
//   C 退款收回：报告 revoked=true 后不再可看（回到简诊）；退款按 used_order_nos 判「已用」并收回对应报告
//   D 未用退款：扣回 1 次额度 + 从 order_nos 移除本单号（防后续消费认领到已退款单）
//   E 静态接线：xpayNotify 记录 order_nos / diagnosisEntitlement 认领 used_order_nos / adminRefundMark 收回 / 页面提示
//
// 运行：node tools/check_report_archive.js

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

(async () => {
  console.log('[R928g] 已生成报告永久可看 + 退款收回访问 守卫');

  // ---------- 桩：db + wx-server-sdk ----------
  const realCommon = require(path.join(FN_DIR, 'cx_index.js'));
  let state = null;
  function resetState(o) {
    const opt = o || {};
    state = {
      user: [{ openid: 'oid1', is_deleted: false, user_id: 'u1' }],
      shop: {
        shop_id: 's1', user_id: 'u1', is_deleted: false, biz_type: 'dining', city_tier: 'tier2',
        diag_facts: { cash_on_hand_fen: 800000, rating: 4.2, business_district: 'stable', lease_months_left: 24, debt_level: 'none', food_safety_event: false },
      },
      accounts: [
        { month: '2026-11', income_total_fen: 10000000, total_factor_real_profit_fen: -2000000, gross_margin_pct: 62, expense_items: [] },
        { month: '2026-10', income_total_fen: 9800000, total_factor_real_profit_fen: -1500000, gross_margin_pct: 60, expense_items: [] },
        { month: '2026-09', income_total_fen: 10200000, total_factor_real_profit_fen: -1000000, gross_margin_pct: 61, expense_items: [] },
      ],
      entitlement: [],
      credits: opt.credits || [],
      reports: [],
      calls: { reportAdd: 0, creditUpdate: 0 },
    };
  }
  const dbStub = {
    command: {
      gte: (v) => ({ $gte: v }),
      inc: (v) => ({ $inc: v }),
      push: (arr) => ({ $push: arr }),
      pull: (v) => ({ $pull: v }),
    },
    collection(name) {
      const chain = {
        _where: null, _doc: null,
        where(q) { this._where = q; return this; },
        orderBy() { return this; }, skip() { return this; }, limit() { return this; },
        doc(id) { this._doc = id; return this; },
        async get() {
          if (name === 'user') return { data: state.user };
          if (name === 'shop') return { data: (this._doc === state.shop.shop_id) ? state.shop : state.shop };
          if (name === 'shop_monthly_account') return { data: state.accounts };
          if (name === 'shop_entitlement') return { data: state.entitlement };
          if (name === 'shop_diagnosis_credit') return { data: state.credits.slice() };
          if (name === 'shop_diagnosis_report') return { data: state.reports.slice().reverse() };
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
          const d = (arg && arg.data) || {};
          if (name === 'shop_diagnosis_credit') {
            state.calls.creditUpdate++;
            const row = state.credits[0];
            if (row) {
              if (d.credits_left && d.credits_left.$inc) row.credits_left = Math.max(0, Number(row.credits_left || 0) + d.credits_left.$inc);
              if (d.used_order_nos && d.used_order_nos.$push) row.used_order_nos = (row.used_order_nos || []).concat(d.used_order_nos.$push);
              if (d.order_nos && d.order_nos.$pull !== undefined) row.order_nos = (row.order_nos || []).filter((x) => x !== d.order_nos.$pull);
            }
            return { stats: { updated: 1 } };
          }
          if (name === 'shop_diagnosis_report') {
            const w = this._where || {};
            let n = 0;
            state.reports.forEach((r) => {
              if (w.order_no && r.order_no !== w.order_no) return;
              Object.assign(r, d); n++;
            });
            return { stats: { updated: n } };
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
    Module._resolveFilename = function (req) { if (req === 'wx-server-sdk') return 'wx-server-sdk'; return origResolve.apply(this, arguments); };
    Module._load = function (req, parent, isMain) {
      if (req === 'wx-server-sdk') return SDK;
      if (req === './common' && parent && parent.filename === SRC) return Object.assign({}, realCommon, { FREE_ACCESS: !!freeAccess });
      return origLoad.apply(this, arguments);
    };
    try { delete require.cache[require.resolve(SRC)]; return require(SRC); }
    finally { Module._resolveFilename = origResolve; Module._load = origLoad; }
  }

  sec('A · 生成完整报告：存档快照 + 来源订单号 + 认领 used_order_nos');
  resetState({ credits: [{ shop_id: 's1', credits_left: 1, order_nos: ['PO_A'], used_order_nos: [] }] });
  const M = loadMain(false);
  const r1 = await M.main({ shop_id: 's1', full: true });
  const d1 = r1 && r1.data || {};
  const rep1 = state.reports[0] || {};
  check('A-① 有 1 次额度 + full:true ⇒ 完整报告 + 落 1 条报告行',
    r1 && r1.code === 'SUCCESS' && d1.tier === 'full' && state.calls.reportAdd === 1,
    JSON.stringify({ tier: d1.tier, adds: state.calls.reportAdd }));
  check('A-② 🔴 报告行带 report_snapshot（完整内容存档）+ order_no=PO_A + revoked:false',
    !!rep1.report_snapshot && !!rep1.report_snapshot.diagnosis && !!rep1.report_snapshot.plan
    && rep1.order_no === 'PO_A' && rep1.revoked === false,
    JSON.stringify({ order_no: rep1.order_no, revoked: rep1.revoked, snapKeys: Object.keys(rep1.report_snapshot || {}).join(',') }));
  check('A-③ 🔴 额度消费认领来源订单号：credits_left 1→0，used_order_nos 含 PO_A',
    state.credits[0].credits_left === 0 && (state.credits[0].used_order_nos || []).indexOf('PO_A') >= 0,
    JSON.stringify({ left: state.credits[0].credits_left, used: state.credits[0].used_order_nos }));

  sec('B · 永久可看：24h 缓存过期后、无订阅无额度 ⇒ 仍返回完整存档（不扣额度、不落新行）');
  // 把报告时间拨到 25 小时前（模拟 24h 去重窗口已过）
  rep1.created_at = Date.now() - 25 * 3600 * 1000;
  const addsBefore = state.calls.reportAdd;
  const updBefore = state.calls.creditUpdate;
  const r2 = await M.main({ shop_id: 's1' });
  const d2 = r2 && r2.data || {};
  check('B-① 🔴 无额度打开页面（need_pay）⇒ 返回 archived 完整报告（tier=full/archived=true），不是简诊',
    r2 && r2.code === 'SUCCESS' && d2.tier === 'full' && d2.archived === true && d2.locked === false,
    JSON.stringify({ tier: d2.tier, archived: d2.archived, lockReason: d2.lockReason }));
  check('B-② 存档内容与生成时一致（诊断/处方/依据/display 都在）',
    !!d2.diagnosis && typeof d2.diagnosis.score === 'number' && !!d2.plan && !!d2.basis && !!d2.display,
    JSON.stringify({ score: d2.diagnosis && d2.diagnosis.score, report_id: d2.report_id }));
  check('B-③ 🔴 回看不扣额度、不落新报告行、不重复扣减',
    state.calls.reportAdd === addsBefore && state.calls.creditUpdate === updBefore && state.credits[0].credits_left === 0,
    JSON.stringify({ adds: state.calls.reportAdd, upd: state.calls.creditUpdate }));

  sec('C · 退款收回：revoked=true 后不再可看（回到简诊）；按 used_order_nos 判已用并收回报告');
  rep1.revoked = true;
  const r3 = await M.main({ shop_id: 's1' });
  const d3 = r3 && r3.data || {};
  check('C-① 🔴 报告被作废（revoked=true）后打开 ⇒ 回到简诊（tier=brief/locked=true），不再返回存档',
    r3 && r3.code === 'SUCCESS' && d3.tier === 'brief' && d3.locked === true,
    JSON.stringify({ tier: d3.tier, locked: d3.locked }));

  // 真跑退款 service（按单收回）
  const { refundMark } = require(path.join(ROOT, 'cloudfunctions/adminRefundMark/service.js'));
  const NOW = Date.UTC(2026, 8, 15, 12, 0, 0);
  function mkRefund(o) {
    const st = {
      order: { _id: 'ord_1', order_no: o.orderNo, user_id: 'u1', shop_id: 's1', amount: 1990,
        plan_id: 'plan_diag_single', status: 'paid', paid_at: NOW },
      credits: { _id: 'cr', shop_id: 's1', credits_left: o.left, order_nos: o.orderNos || [], used_order_nos: o.used || [] },
      reports: [{ report_id: 'rep_x', shop_id: 's1', order_no: o.orderNo, revoked: false }],
      calls: { revoke: [], release: [], deduct: 0 },
    };
    const deps = {
      nowMs: NOW, clientRequestId: 'req_' + o.orderNo,
      readOrder: async () => st.order,
      readAuditSnapshot: async () => null,
      readPlan: async () => ({ plan_id: 'plan_diag_single', days: 0, grants: 'diag_credit', diag_credits: 1 }),
      readEntitlement: async () => ({ _id: 'e', shop_id: 's1', expire_at: 0, source: 'manual' }),
      readPaidOrders: async () => [st.order],
      readCredits: async () => st.credits,
      deductCredit: async () => { st.calls.deduct++; if (st.credits.credits_left >= 1) { st.credits.credits_left -= 1; return true; } return false; },
      revokeReportsByOrder: async (key, orderNo) => {
        st.calls.revoke.push(orderNo);
        let n = 0;
        st.reports.forEach((r) => { if (r.order_no === orderNo && !r.revoked) { r.revoked = true; n++; } });
        return n;
      },
      releaseCreditOrder: async (key, orderNo) => {
        st.calls.release.push(orderNo);
        st.credits.order_nos = (st.credits.order_nos || []).filter((x) => x !== orderNo);
        return true;
      },
      markOrderRefunded: async () => {}, updateEntitlement: async () => {}, insertRefund: async () => {},
      checkIdempotent: async () => false, writeAudit: async () => {},
    };
    return { deps, st };
  }
  const R1 = mkRefund({ orderNo: 'PO_A', left: 0, orderNos: ['PO_A'], used: ['PO_A'] });
  const rA = await refundMark(R1.deps, { orderId: 'PO_A', reason: '已生成报告后退款', operatorId: 'adm' });
  check('C-② 🔴 本单已用（used_order_nos 含 PO_A）⇒ 不扣额度、按单收回对应报告（revoked_reports=1，报告 revoked=true）',
    rA.credit_reclaimed === 0 && rA.credit_used === true && rA.revoked_reports === 1
    && R1.st.reports[0].revoked === true && R1.st.calls.revoke.indexOf('PO_A') >= 0,
    JSON.stringify({ reclaimed: rA.credit_reclaimed, used: rA.credit_used, revoked: rA.revoked_reports }));

  sec('D · 未用退款：扣回 1 次额度 + 从 order_nos 移除本单号');
  const R2 = mkRefund({ orderNo: 'PO_B', left: 1, orderNos: ['PO_B'], used: [] });
  const rB = await refundMark(R2.deps, { orderId: 'PO_B', reason: '未使用退款', operatorId: 'adm' });
  check('D-① 🔴 本单未用（不在 used_order_nos 且 left≥1）⇒ 扣回 1 次 + releaseCreditOrder 移除 PO_B（防下次消费认领到已退款单）',
    rB.credit_reclaimed === 1 && rB.credit_used === false && rB.revoked_reports === 0
    && R2.st.credits.credits_left === 0 && R2.st.calls.release.indexOf('PO_B') >= 0
    && (R2.st.credits.order_nos || []).indexOf('PO_B') < 0,
    JSON.stringify({ reclaimed: rB.credit_reclaimed, release: R2.st.calls.release, orderNos: R2.st.credits.order_nos }));

  sec('E · 静态接线（源码剥注释后）');
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');
  const PAY = strip(fs.readFileSync(path.join(ROOT, 'cloudfunctions/xpayNotify/index.js'), 'utf8'));
  const PAYS = strip(fs.readFileSync(path.join(ROOT, 'cloudfunctions/xpayNotify/service.js'), 'utf8'));
  const ENT = strip(fs.readFileSync(path.join(ROOT, 'cloudfunctions/common/diagnosisEntitlement.js'), 'utf8'));
  const REF = strip(fs.readFileSync(path.join(ROOT, 'cloudfunctions/adminRefundMark/index.js'), 'utf8'));
  const WXML = fs.readFileSync(path.join(ROOT, 'subpkg/biz/diag/result.wxml'), 'utf8');
  const RJS = strip(fs.readFileSync(path.join(ROOT, 'subpkg/biz/diag/result.js'), 'utf8'));
  check('E-① 发放记录 order_nos：xpayNotify grantCreditAtomic 用 push([order])，service 把 order.order_no 传下去',
    /order_nos:\s*_\.push\(\[order\]\)/.test(PAY) && /grantCredit\(grantTo,\s*grant\.credits,\s*userId,\s*order\.order_no/.test(PAYS));
  check('E-② 消费认领 used_order_nos：diagnosisEntitlement 用 push([pick]) 并返回 creditOrderNo',
    /used_order_nos:\s*db\.command\.push\(\[pick\]\)/.test(ENT) && /creditOrderNo/.test(ENT));
  check('E-③ 退款接线：adminRefundMark 注入 revokeReportsByOrder（写 revoked:true）/ releaseCreditOrder（pull order_nos）',
    /revokeReportsByOrder:\s*async/.test(REF) && /revoked:\s*true/.test(REF) && /releaseCreditOrder:\s*async/.test(REF) && /db\.command\.pull\(orderNo\)/.test(REF));
  check('E-④ 页面：wxml 有 archived 提示（t.archivedHint），result.js 映射 archived 标记',
    /wx:if="\{\{archived\}\}"/.test(WXML) && /archivedHint/.test(WXML) && /archived:\s*!!\(d && d\.archived === true\)/.test(RJS));

  console.log('\n===== R928g 报告存档/永久可看/退款收回 守卫结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
  process.exit(failN ? 1 : 0);
})().catch((e) => { console.error('守卫异常：', (e && e.stack) || e); process.exit(1); });
