#!/usr/bin/env node
// tools/check_credit_shop_refund.js —— 单次诊断额度「按店发放 / 按店读取 / 按店扣回」一致性守卫（R928d）
//
// 为什么立：
//   单次 19.9 的权益 = 1 份完整报告额度，落在 `shop_diagnosis_credit`。
//   三处代码各写一套读写：xpayNotify 发放（+1）、diagnosisEntitlement 读取/消费（读 & -1）、
//   adminRefundMark 退款回收（-1）。只要有一处还用旧主键 `user_id` 或漏了条件更新，
//   就会出现「付了钱额度不到账 / 退款扣不回 / 并发扣成负数」—— 全都不报错，只在真金白银上暴露。
//   ⇒ 把「三处同集合、同主键 shop_id、条件扣减 gte(1)+inc(-1)」钉成机器判据。
//
// 判据：
//   A 三处源码（剥注释后）都按 shop_id 读写同一集合 shop_diagnosis_credit
//   B 发放 xpayNotify：grantCreditAtomic 以 shop_id 为 where / 新增字段；deps 把 shopKey 与 userId 都传下去
//   C 消费 diagnosisEntitlement：readCredits / consumeOneCredit 条件扣减（gte(1) + inc(-1)）
//   D 退款 adminRefundMark：index 注入 readCredits/deductCredit（shop_id 主键 + 条件扣减）；service 区分未用/已用并留痕
//   E 行为：service.refundMark 未用 ⇒ 扣 1；已用（left=0）⇒ 不扣记 used（真跑，不抄结论）
//
// 运行：node tools/check_credit_shop_refund.js

'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const strip = (s) => String(s || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');
const read = (rel) => strip(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

let pass = 0, failN = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { failN++; console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}
const sec = (t) => console.log('\n===== ' + t + ' =====');

(async () => {
  console.log('[R928d] 单次诊断额度 按店发放/读取/扣回 一致性守卫');
  const PAY = read('cloudfunctions/xpayNotify/index.js');
  const ENT = read('cloudfunctions/common/diagnosisEntitlement.js');
  const REF_IDX = read('cloudfunctions/adminRefundMark/index.js');
  const REF_SVC = read('cloudfunctions/adminRefundMark/service.js');

  sec('A · 三处同集合、同主键（shop_id）');
  const coll = 'shop_diagnosis_credit';
  check('A-① 发放 / 读取消费 / 退款回收 三处都操作同一集合 ' + coll,
    PAY.includes(coll) && ENT.includes(coll) && REF_IDX.includes(coll),
    JSON.stringify({ pay: PAY.includes(coll), ent: ENT.includes(coll), ref: REF_IDX.includes(coll) }));
  check('A-② 三处都按 shop_id 定位（不再以 user_id 为主键读写）',
    /where\(\s*\{\s*shop_id:\s*key\s*\}\s*\)/.test(PAY)
    && /where\(\s*\{\s*shop_id:\s*shopId\s*\}\s*\)/.test(ENT)
    && /where\(\s*\{\s*shop_id:\s*key\s*\}\s*\)/.test(REF_IDX));

  sec('B · 发放（xpayNotify）：按店主键写入，deps 传 shopKey + userId');
  const grantFn = (PAY.match(/async function grantCreditAtomic[\s\S]*?\n\}/) || [''])[0];
  check('B-① grantCreditAtomic 以 shop_id 更新/新增（旧行 user_id 仅审计留痕）',
    /where\(\s*\{\s*shop_id:\s*key\s*\}\s*\)/.test(grantFn)
    && /add\(\{\s*data:\s*\{\s*shop_id:\s*key,\s*user_id:/.test(grantFn)
    && /credits_left:\s*_\.inc\(credits\)/.test(grantFn),
    grantFn ? 'shop_id 主键 + inc(credits)' : 'grantCreditAtomic 未找到');
  check('B-② handleDelivery 的 grantCredit 注入把 shopKey/credits/userId/orderNo 四参都传下去（R928g 起第4参=订单号）',
    /grantCredit:\s*async\s*\(shopKey,\s*n,\s*uid,\s*orderNo\)\s*=>\s*grantCreditAtomic\(shopKey,\s*n,\s*uid,\s*orderNo\)/.test(PAY));

  sec('C · 读取与消费（diagnosisEntitlement）：按店 + 条件扣减');
  check('C-① readCredits 先按 shop_id 查，旧行才回落 user_id=shopId',
    /where\(\s*\{\s*shop_id:\s*shopId\s*\}\s*\)/.test(ENT) && /where\(\s*\{\s*user_id:\s*shopId\s*\}\s*\)/.test(ENT));
  check('C-② consumeOneCredit 条件更新：credits_left gte(1) 才 inc(-1)（并发不扣成负）',
    /credits_left:\s*db\.command\.gte\(1\)/.test(ENT) && /credits_left:\s*db\.command\.inc\(-1\)/.test(ENT));

  sec('D · 退款回收（adminRefundMark）：index 注入 + service 区分未用/已用');
  check('D-① index 注入 readCredits/deductCredit，均按 shop_id 主键且扣减带条件',
    /readCredits:\s*async\s*\(key\)/.test(REF_IDX) && /deductCredit:\s*async\s*\(key\)/.test(REF_IDX)
    && /where\(\s*\{\s*shop_id:\s*key,\s*credits_left:\s*db\.command\.gte\(1\)\s*\}\s*\)/.test(REF_IDX)
    && /credits_left:\s*db\.command\.inc\(-1\)/.test(REF_IDX));
  check('D-② service 只在单次额度订单（grants=diag_credit / grant_kind=credit）才碰额度',
    /isCreditOrder\s*=\s*!!\(\(planDoc && planDoc\.grants === 'diag_credit'\) \|\| order\.grant_kind === 'credit'\)/.test(REF_SVC));
  check('D-③ service 区分未用（left≥1 ⇒ deductCredit）/ 已用（left=0 ⇒ 不扣、credit_used=true）并写入审计',
    /if \(left >= 1\)/.test(REF_SVC) && /creditReclaimed = 1/.test(REF_SVC)
    && /creditUsed = true/.test(REF_SVC) && /credit_reclaimed: creditReclaimed, credit_used: creditUsed/.test(REF_SVC));

  sec('E · 行为真跑（service.refundMark，注入桩 deps）');
  const { refundMark } = require(path.join(ROOT, 'cloudfunctions/adminRefundMark/service.js'));
  const NOW = Date.UTC(2026, 8, 15, 12, 0, 0);
  function mk(left) {
    const st = { order: { _id: 'o', order_no: 'D1', user_id: 'u1', shop_id: 's1', amount: 1990,
      plan_id: 'plan_diag_single', status: 'paid', paid_at: NOW }, left, deduct: 0, audits: [] };
    const deps = {
      nowMs: NOW, clientRequestId: 'req_' + left,
      readOrder: async () => st.order,
      readAuditSnapshot: async () => null,
      readPlan: async () => ({ plan_id: 'plan_diag_single', days: 0, grants: 'diag_credit', diag_credits: 1 }),
      readEntitlement: async () => ({ _id: 'e', shop_id: 's1', expire_at: 0, source: 'manual' }),
      readPaidOrders: async () => [st.order],
      readCredits: async () => ({ _id: 'c', shop_id: 's1', credits_left: st.left }),
      deductCredit: async () => { st.deduct++; if (st.left >= 1) { st.left -= 1; return true; } return false; },
      markOrderRefunded: async () => {}, updateEntitlement: async () => {}, insertRefund: async () => {},
      checkIdempotent: async () => false, writeAudit: async (p) => { st.audits.push(p); },
    };
    return { deps, st };
  }
  const a = mk(1);
  const ra = await refundMark(a.deps, { orderId: 'D1', reason: '未用', operatorId: 'adm' });
  check('E-① 未用额度（left=1）⇒ 扣回 1 次，余额 0，reclaimed=1/used=false，审计留痕',
    ra.credit_reclaimed === 1 && ra.credit_used === false && ra.credits_left_after === 0 && a.st.left === 0
    && a.st.audits[0].after_data.credit_reclaimed === 1, JSON.stringify(ra));
  const b = mk(0);
  const rb = await refundMark(b.deps, { orderId: 'D1', reason: '已用', operatorId: 'adm' });
  check('E-② 已用/已生成报告（left=0）⇒ 不扣（deduct 0 次），reclaimed=0/used=true',
    rb.credit_reclaimed === 0 && rb.credit_used === true && b.st.deduct === 0 && b.st.left === 0, JSON.stringify(rb));

  console.log('\n===== R928d 单次额度按店一致性守卫结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
  process.exit(failN ? 1 : 0);
})().catch((e) => { console.error('守卫异常：', (e && e.stack) || e); process.exit(1); });
