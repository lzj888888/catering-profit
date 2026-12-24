// cloudfunctions/applyRefund/selftest.js —— 用户申请退款自测（2026-12-22 审计 P2）
// 运行： node cloudfunctions/applyRefund/selftest.js
// index.js 需 wx-server-sdk，本机不能 require ⇒ 用源码结构断言钉死「写限流 + client_request_id 幂等」接线。
const fs = require('fs');
const path = require('path');

let pass = 0, failN = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`✅ ${name}${detail ? '  (' + detail + ')' : ''}`); }
  else { failN++; console.log(`❌ ${name}${detail ? '  (' + detail + ')' : ''}`); }
}

const idx = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');

console.log('===== 审计P2 · applyRefund 写限流 + 幂等 =====');
// 写限流：store 模块级单例（不得在 main 内建桶）
check('写限流接线：makeRateLimiter 存在',
  /rateLimit\.makeRateLimiter\(RATE_STORE\)/.test(idx));
check('限流 store 模块级单例（非 main 内）',
  /const RATE_STORE = new Map\(\)/.test(idx)
  && idx.indexOf('const RATE_STORE') < idx.indexOf('exports.main'));
check('main 内实际调用 rateLimitCheck 且 limited ⇒ 拒绝',
  /await rateLimitCheck\(userId\)/.test(idx) && /if \(rl\.limited\) return fail\(rl\.code\)/.test(idx));

// client_request_id 幂等（重放形态）
check('读取 client_request_id（含 event.input 形态）',
  /client_request_id/.test(idx) && /event\.input\.client_request_id/.test(idx));
check('findPriorResult 幂等预检存在',
  /idempotency\.findPriorResult\(db,\s*shopId,\s*clientRequestId\)/.test(idx));
const posPrior = idx.indexOf('findPriorResult');
const posLimit = idx.indexOf('await rateLimitCheck');
check('幂等预检排在限流之前（重放不消耗写额度）',
  posPrior >= 0 && posLimit >= 0 && posPrior < posLimit,
  `prior@${posPrior} limit@${posLimit}`);
check('幂等登记 idempotency_key 走单源 shopKey（与查重同源）',
  /idempotency_key:\s*common\.idempotency\.shopKey\(shopId,\s*clientRequestId\)/.test(idx));

// 既有业务护栏不回归
check('本人订单 + 7 天窗口校验仍在',
  /order_no:\s*orderNo,\s*user_id:\s*userId/.test(idx) && /7\s*\*\s*DAY_MS/.test(idx));
check('pending 幂等兜底仍在（已发起 refund_auto 才短路返回）',
  /alreadyPending && order\.refund_auto/.test(idx));

// ===== 2026-12-24：未使用自动直退协议层（cx_autoRefund.js）=====
const auto = require('./cx_autoRefund');

console.log('\n===== 自动原路退款 · 官方签名向量与准入 =====');
check('A-① 官方示例向量对拍：pay_sig = HMAC-SHA256(AppKey, uri + "&" + post_body)',
  auto.calcPaySig('12345', '/xpay/query_user_balance', '{"openid": "xxx", "user_ip": "127.0.0.1", "env": 0}')
    === 'c37809f27c6d7fd1837ad2500a04512b66b34fd793a39a385fade56dca89a4b5');
check('A-② 反恒真：uri / body / appKey 任一变化签名必变',
  auto.calcPaySig('12345', '/xpay/refund_order', '{"a":1}')
    !== auto.calcPaySig('12345', '/xpay/query_order', '{"a":1}')
  && auto.calcPaySig('12345', '/xpay/refund_order', '{"a":1}')
    !== auto.calcPaySig('12345', '/xpay/refund_order', '{"a":2}')
  && auto.calcPaySig('12345', '/xpay/refund_order', '{"a":1}')
    !== auto.calcPaySig('99999', '/xpay/refund_order', '{"a":1}'));
const rId = auto.makeRefundOrderId('POMY12I8OVCUGI');
check('A-③ 退款单号幂等且合规（[8,32] 位字母数字_-）',
  rId === 'RF_POMY12I8OVCUGI' && /^[A-Za-z0-9_-]{8,32}$/.test(rId)
  && auto.makeRefundOrderId('POMY12I8OVCUGI') === rId && auto.makeRefundOrderId('short') === '');
check('A-④ query_order / refund_order body 键序固定',
  auto.buildQueryOrderBody({ openid: 'o', orderId: 'P', env: 0 }) === '{"openid":"o","env":0,"order_id":"P"}'
  && auto.buildRefundOrderBody({
    openid: 'o', orderId: 'P', refundOrderId: rId, leftFee: 1990, refundFee: 1990, env: 0,
  }).indexOf('"openid":"o","order_id":"P","refund_order_id":"RF_') === 1);
const goodVerdict = { refundable: true, code: 'unused_in_window', needManual: false, usedCore: false };
const goodCtx = {
  openid: 'o', appKey: 'k', appSecret: 's', appId: 'wx', refundOrderId: rId,
  orderAmount: 1990, leftFee: 1990, orderType: 0,
};
check('A-⑤ 准入正样本：未使用 + 全额可退 + 非 iOS + 凭据齐 ⇒ 自动直退',
  auto.shouldAutoRefund(goodVerdict, goodCtx) === true);
check('A-⑤b 🔴 回归：前置准入（查单前，无 leftFee/orderType）正样本必须放行（防 verdict_not_auto 恒真）',
  auto.shouldAutoRefundPre(goodVerdict, {
    openid: 'o', appKey: 'k', appSecret: 's', appId: 'wx', refundOrderId: rId,
  }) === true
  && auto.shouldAutoRefundPre({ refundable: false, code: 'used', usedCore: true }, {
    openid: 'o', appKey: 'k', appSecret: 's', appId: 'wx', refundOrderId: rId,
  }) === false
  && auto.shouldAutoRefundPre(goodVerdict, { openid: 'o', appKey: 'k', appSecret: '', appId: 'wx', refundOrderId: rId }) === false
  && /auto\.shouldAutoRefundPre\(/.test(idx));
check('A-⑥ 准入反样本：已使用 / 超窗 / iOS / 余额不符 / 缺密钥均 fail-closed 转人工',
  auto.shouldAutoRefund({ refundable: false, code: 'used', usedCore: true }, goodCtx) === false
  && auto.shouldAutoRefund(goodVerdict, Object.assign({}, goodCtx, { orderType: 7 })) === false
  && auto.shouldAutoRefund(goodVerdict, Object.assign({}, goodCtx, { leftFee: 0 })) === false
  && auto.shouldAutoRefund(goodVerdict, Object.assign({}, goodCtx, { leftFee: 1000 })) === false
  && auto.shouldAutoRefund(goodVerdict, Object.assign({}, goodCtx, { appSecret: '' })) === false);
check('A-⑦ index.js 真接线 judgeRefund + tryAutoRefund + 官方两接口',
  /common\.judgeRefund\(/.test(idx) && /await tryAutoRefund\(/.test(idx)
  && /auto\.API_QUERY_ORDER/.test(idx) && /auto\.API_REFUND_ORDER/.test(idx)
  && /REFUND_AUTO_STARTED/.test(idx));
check('A-⑧ 已 pending 未发起自动退款时继续走 tryAutoRefund（修复前申请可补自动直退）',
  /const alreadyPending = !!\(\s*order\.refund_apply/.test(idx)
  && /if \(!alreadyPending\) \{/.test(idx)
  && idx.indexOf('const alreadyPending') < idx.indexOf('await tryAutoRefund('));

console.log(`\n==== applyRefund 自测结果：${pass} 通过 / ${failN} 失败 ====`);
process.exit(failN === 0 ? 0 : 1);
