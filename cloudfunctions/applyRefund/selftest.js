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
check('pending 幂等兜底仍在（refund_apply.status===pending）',
  /refund_apply\.status === 'pending'/.test(idx));

console.log(`\n==== applyRefund 自测结果：${pass} 通过 / ${failN} 失败 ====`);
process.exit(failN === 0 ? 0 : 1);
