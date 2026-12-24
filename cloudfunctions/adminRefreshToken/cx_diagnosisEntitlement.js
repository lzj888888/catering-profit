// cloudfunctions/common/diagnosisEntitlement.js —— 深度诊断的**旁路**权益判定（A4 · 2026-11-05）
//
// 🔴 设计前提（不是风格问题，是硬约束）：
//   `common/entitlement.js::isPaid` 是全仓**唯一**付费判定口径，M1/M2/M3 全部已验付费墙都挂在它上面。
//   诊断要的是**另一个维度**（次数/去重/限流），与本文件之外的"付没付钱"并不是同一件事。
//   ⇒ 本文件**只读** entitlement 的 `loadExpireAt` / `isPaid`，**绝不修改它们**，也不往
//     `PAID_FEATURES` 里加诊断键（加了会让 `hasFeature('export')` 之类的既有语义被牵连）。
//
// 🔴 为什么门槛不在同一个开关上：
//   免费层给的是「免费简诊」（页面即时算，不落台账、不进本文件）；
//   本文件管的是「深度诊断」（落台账、可对比、永久可看、可能烧 AI 成本）。
//   两者是**两个产品**，不是一个产品的两个档 —— 所以免费简诊永远不看这个函数。
//
// 🔴 前置事实（实测，不是假设）：`shop_entitlement` 只有 `expire_at` + `source`，**不记 plan_id**。
//   `source` 是 'manual' / 订单来源，不是档位。⇒ 判定层**读不到用户买的是哪一档**。
//   当前唯一的可依赖事实：启用的**订阅 + 14 天体验**档（月/季/年/体验14天）**全部** `diag_unlimited:true`
//   （李老师 2026-11-05 拍板不限次；2026-12-24 拍板 19.9 改 14 天完整体验卡）。
//   口径要精确：`plan_diag_single` 保留旧 plan_id 以兼容历史订单，但自 2026-12-24 起已改为
//   `days:14 / diag_unlimited:true / 无 grants`，走 expire_at 订阅发放；「单次额度」分支
//   （grants='diag_credit' / diag_credits）仅保留给历史额度与将来新增额度档。
//   ⇒ 判定简化为「isPaid ⇒ 期内不限次诊断」，并由 `tools/check_diag_entitlement.js` 的 **S-①**
//     断言「所有 enabled 且非单次诊断的档都含 diag_unlimited:true」（**从 SEED_PLANS 实算，不手抄清单**），
//     防止**将来新增一档不含诊断的订阅**时这条推导静默变成错的（那时必须改成读档位，不能靠注释提醒）。
//     ⚠️ 该守卫 2026-11-12 之前**从未存在**（本注释一直指向一个不存在的文件），已由 R724c 补齐。
//
// 🔴 接线现状（R724c · 台账 R3-4）：本函数在 `getDiagnosis/index.js` **尚未被调用**，
//   因为 `payFlags.FREE_ACCESS = true`（提审期全开）。翻成 false 前必须接线，
//   由同一守卫的 W-② 在那一刻判红强制，不允许静默漏网。
//
// ⚠️ 新增符号必须在 common/index.js 聚合入口同步导出（genId 事故族；伴侣守卫 tools/check_requires.js §2）。

const { isPaid, loadExpireAt } = require('./cx_entitlement');

/** 诊断类型：闭店 / 开店。**不混比**（定稿 §5：闭店 vs 开店的对比页无意义）。 */
const DIAG_TYPES = ['close', 'open'];
/** 报告标识：与 diag_type 一起构成「一类诊断」 */
const DIAG_REPORT_COLL = 'shop_diagnosis_report';
const DIAG_CREDIT_COLL = 'shop_diagnosis_credit';

// ===== 三道护栏的常量（定稿 §2.2 / §2.5）=====
/** 一级去重窗口：同店同类型同数据指纹，24h 内重复跑 ⇒ 返回上次结果，**不重算、不扣额度** */
const CACHE_WINDOW_MS = 24 * 3600 * 1000;
/** 限流（只拦脚本，真人一个月 3–5 次，远达不到）：同店同类型 5 次/小时、30 次/天 */
const LIMIT_PER_HOUR = 5;
const LIMIT_PER_DAY = 30;
/** 篇幅封顶（护栏二）：报告正文 ≤ 2500 字、图表 ≤ 6 张。**这里是常量，实施方不许在渲染层另立数字**。 */
const REPORT_MAX_CHARS = 2500;
const REPORT_MAX_CHARTS = 6;

/**
 * 判定本体（**纯函数**，零 IO，便于 selftest 直接构造边界）。
 *
 * 顺序是刻意定的，每一步都不能提前或推后：
 *   ① 参数非法 → 拒（fail-closed，不猜）
 *   ② 缓存命中 → 放行且 **useCache=true**。为什么排在权益之前：
 *      它**不产生新成本**；而且「已出的报告永久可看」是定稿 §3 的硬底线 ——
 *      订阅到期后用户仍应能打开自己买过的报告，这一步不该被权益判定拦住。
 *   ③ 限流 → 拒。为什么排在权益之前：
 *      限流保护的是算力，付费用户刷脚本同样烧钱；扣他自己买来的额度也不该被脚本刷掉。
 *   ④ 订阅有效 → 放行（期内不限次）
 *   ⑤ 单次额度 > 0 → 放行并**消费 1 次**（consumeCredit=true，由调用方做原子扣减）
 *   ⑥ 其余 → 拒（need_pay）。注意：拒的是**深度诊断**，不是免费简诊。
 *
 * @param {{argsOk:boolean, cache:object|null, hourCount:number, dayCount:number, paid:boolean, creditsLeft:number}} input
 * @returns {{allowed:boolean, reason:string, paySource:string, useCache:boolean, consumeCredit:boolean}}
 */
function judgeDiagnosis(input) {
  const i = input || {};
  // ① 参数
  if (!i.argsOk) return res(false, 'bad_args', '', false, false);
  // ② 缓存（不扣额度、不看权益 —— 报告永久可看）
  if (i.cache) return res(true, 'cache_hit', String(i.cache.pay_source || ''), true, false);
  // ③ 限流
  const hour = Number(i.hourCount || 0);
  const day = Number(i.dayCount || 0);
  if (hour >= LIMIT_PER_HOUR || day >= LIMIT_PER_DAY) return res(false, 'rate_limited', '', false, false);
  // ④ 订阅（期内不限次）
  if (i.paid) return res(true, 'ok', 'subscription', false, false);
  // ⑤ 单次额度
  if (Number(i.creditsLeft || 0) > 0) return res(true, 'ok', 'single', false, true);
  // ⑥ 无权益
  return res(false, 'need_pay', '', false, false);
}

function res(allowed, reason, paySource, useCache, consumeCredit) {
  return { allowed: !!allowed, reason, paySource: paySource || '', useCache: !!useCache, consumeCredit: !!consumeCredit };
}

/** 参数合法性（与 judgeDiagnosis 分离，便于单测与调用方复用） */
function isValidArgs(userId, shopId, diagType) {
  return !!(userId && shopId && DIAG_TYPES.indexOf(diagType) >= 0);
}

/**
 * 稳定序列化（递归、键排序）：对象/数组**必须递归展开**，不能塌成一个占位符。
 * 🔴 第一版实现把所有对象写成 `{obj}`，结果是 `{a:{x:1}}` 与 `{a:{y:2}}` 撞成同一指纹
 *    ⇒ 补录项对象（如 future 的嵌套指标）改了也不重算，用户看到旧结论（零报错）。
 *    本函数由 `tools/check_diag_engine.js` F-④ 守。
 */
function stable(v) {
  if (v === null || v === undefined) return '~';
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (typeof v === 'object') {
    return '{' + Object.keys(v).sort().map((k) => k + ':' + stable(v[k])).join(',') + '}';
  }
  if (typeof v === 'boolean') return v ? 'T' : 'F';
  return String(v);
}

/**
 * 数据指纹：**只对参与计分的值做稳定序列化**，用于 24h 去重。
 * 🔴 不能用 `JSON.stringify(obj)` 直接拼：键顺序不稳 ⇒ 同一份数据算出两个指纹 ⇒ 去重永不命中（
 *    表现是"不报错，但每次都真重算"，成本翻倍且查不出来）。
 * 🔴 也不能只哈希月份：用户改了「补录 5 项」（客流/租约/月供）而月度数据没变时，
 *    结果会变，必须算作新快照 ⇒ 入参是**完整指标输入集合**，不是 month 字符串。
 */
function fingerprint(inputs) {
  const s = stable(inputs || {});
  // FNV-1a 32bit（与 indicatorRef._fnv1a 同族，但不跨文件复用：它是模块私有函数）
  let h = 0x811c9dc5;
  for (let k = 0; k < s.length; k++) {
    h ^= s.charCodeAt(k);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return 'snap-' + ('0000000' + h.toString(16)).slice(-8);
}

/**
 * IO 编排：读状态 → 交给 judgeDiagnosis → 必要时消费额度。
 *
 * @param {object} db 云开发 db（可注入桩，供 selftest）
 * @param {{userId:string, shopId:string, diagType:string, snapshotHash:string, now?:number, wantFull?:boolean}} opts
 *        wantFull=true 表示用户已点「生成完整报告」⇒ 允许消费 1 次单次额度；否则仅放行订阅/缓存（返回 need_generate 不扣）
 * @returns {Promise<{allowed:boolean, reason:string, paySource:string, useCache:boolean,
 *                    cacheReport:object|null, creditsLeft:number, retryAfterMs:number}>}
 */
async function canRunDiagnosis(db, opts) {
  const o = opts || {};
  const now = o.now == null ? Date.now() : o.now;
  const base = { allowed: false, reason: '', paySource: '', useCache: false, cacheReport: null, creditsLeft: 0, retryAfterMs: 0, creditOrderNo: '' };

  if (!isValidArgs(o.userId, o.shopId, o.diagType)) return Object.assign(base, { reason: 'bad_args' });

  // ---- 读：24h 内同指纹的历史报告（去重面）----
  let cache = null;
  try {
    const r = await db.collection(DIAG_REPORT_COLL).where({
      user_id: o.userId, shop_id: o.shopId, diag_type: o.diagType, snapshot_hash: o.snapshotHash,
    }).orderBy('created_at', 'desc').limit(1).get();
    const hit = r && r.data && r.data[0];
    // 只认窗口内的；窗口外的是"历史报告"，可看但不是这次的去重目标
    if (hit && Number(hit.created_at || 0) >= now - CACHE_WINDOW_MS) cache = hit;
  } catch (e) {
    // 🔴 读失败**不能**当成"没缓存"往下走：那会让限流失效、重复扣额度。
    //    也不能直接放行：算力闸门 fail-closed 的代价是一次提示，放行的代价是成本失控。
    return Object.assign(base, { reason: 'store_error' });
  }

  // ---- 读：限流计数（同店同类型）----
  let hourCount = 0;
  let dayCount = 0;
  try {
    const [hRes, dRes] = await Promise.all([
      db.collection(DIAG_REPORT_COLL).where({
        shop_id: o.shopId, diag_type: o.diagType, created_at: db.command.gte(now - 3600 * 1000),
      }).count(),
      db.collection(DIAG_REPORT_COLL).where({
        shop_id: o.shopId, diag_type: o.diagType, created_at: db.command.gte(now - 24 * 3600 * 1000),
      }).count(),
    ]);
    hourCount = (hRes && hRes.total) || 0;
    dayCount = (dRes && dRes.total) || 0;
  } catch (e) {
    return Object.assign(base, { reason: 'store_error' });
  }

  // ---- 读：权益与额度（🔴 R927g 按店收费：权益与单次额度都按 shop_id；旧行回落 user_id）----
  const expireAt = await loadExpireAt(db, o.shopId);
  const paid = isPaid(expireAt, now);
  const creditsLeft = await readCredits(db, o.shopId);

  const verdict = judgeDiagnosis({ argsOk: true, cache, hourCount, dayCount, paid, creditsLeft });

  // 🔴 R928a（R927f/R927g 终裁：诊断页两层）：
  //   「打开报告页看一眼」与「点『生成完整报告』」必须分开：
  //   · 进页面（wantFull 不为 true）：命中缓存/订阅照常放行；**只剩单次额度时不能偷偷扣** ⇒
  //     返回 need_generate + creditsLeft，让页面展示锁定卡与「生成完整报告」按钮；
  //   · 点「生成完整报告」（wantFull === true）：才走 ⑤ 分支消费 1 次额度。
  //   🔴 不改变 judgeDiagnosis 的六分支顺序（守卫 A 段），只在调用侧拦「未经确认的扣减」。
  if (verdict.allowed && verdict.consumeCredit && !o.wantFull) {
    return Object.assign(base, { reason: 'need_generate', creditsLeft });
  }

  // ---- 写：单次额度消费（只有 ⑤ 分支会走到）----
  // 🔴 R928g：消费同时认领一个来源订单号（creditOrderNo）⇒ 报告落库记 order_no，退款可按单收回对应报告
  let creditOrderNo = '';
  if (verdict.allowed && verdict.consumeCredit) {
    const cons = await consumeOneCredit(db, o.shopId, now);
    if (!cons || !cons.ok) {
      // 并发被抢（两个请求同时读到 creditsLeft=1）：如实拒绝，不假设成功
      return Object.assign(base, { reason: 'need_pay', creditsLeft: 0 });
    }
    creditOrderNo = cons.order_no || '';
  }

  return Object.assign(base, {
    allowed: verdict.allowed,
    reason: verdict.reason,
    paySource: verdict.paySource,
    useCache: verdict.useCache,
    cacheReport: verdict.useCache ? cache : null,
    creditsLeft: verdict.consumeCredit ? Math.max(0, creditsLeft - 1) : creditsLeft,
    retryAfterMs: verdict.reason === 'rate_limited' ? 3600 * 1000 : 0,
    creditOrderNo,
  });
}

/** 读剩余额度（🔴 R927g 按店：shop_id 主键；旧行回落 user_id）。无记录 = 0。读失败 ⇒ 0（宁可让用户看到"需购买"，也不放行未付费诊断）。 */
async function readCredits(db, shopId) {
  try {
    const r = await db.collection(DIAG_CREDIT_COLL).where({ shop_id: shopId }).limit(1).get();
    let d = r && r.data && r.data[0];
    if (!d) {
      const legacy = await db.collection(DIAG_CREDIT_COLL).where({ user_id: shopId }).limit(1).get();
      d = legacy && legacy.data && legacy.data[0];
    }
    return d ? Math.max(0, Number(d.credits_left || 0)) : 0;
  } catch (e) {
    return 0;
  }
}

/**
 * 原子消费 1 次额度，并认领一个来源订单号（🔴 R928g）。
 * 🔴 必须是**条件更新**（`credits_left >= 1` 才减），不能"先读后写"：
 *    两个并发请求都读到 1、都减 1 ⇒ 只买了一次却跑了两份诊断。
 *    条件更新影响 0 行 ⇒ 返回 {ok:false} 让上层如实拒绝，而不是假设成功。
 * 订单号认领（best-effort）：从 `order_nos`（发放时入队）里取第一个未在 `used_order_nos` 的订单号，
 *    写入 `used_order_nos` 供退款按单收回报告。取不到（旧行无队列）⇒ order_no=''，不阻断消费。
 * @returns {Promise<{ok:boolean, order_no:string}>}
 */
async function consumeOneCredit(db, shopId, now) {
  try {
    const r = await db.collection(DIAG_CREDIT_COLL).where({ shop_id: shopId, credits_left: db.command.gte(1) })
      .update({ data: { credits_left: db.command.inc(-1), updated_at: now } });
    let updated = (r && (r.stats ? r.stats.updated : r.updated)) || 0;
    let legacyHit = false;
    if (!(updated > 0)) {
      // 旧行（只有 user_id 没有 shop_id）回落一次，避免已购额度作废
      const legacy = await db.collection(DIAG_CREDIT_COLL).where({ user_id: shopId, credits_left: db.command.gte(1) })
        .update({ data: { credits_left: db.command.inc(-1), updated_at: now } });
      updated = (legacy && (legacy.stats ? legacy.stats.updated : legacy.updated)) || 0;
      legacyHit = updated > 0;
    }
    if (!(updated > 0)) return { ok: false, order_no: '' };
    const orderNo = await claimCreditOrderNo(db, shopId, now, legacyHit);
    return { ok: true, order_no: orderNo };
  } catch (e) {
    return { ok: false, order_no: '' };
  }
}

/** 认领本次消费对应的来源订单号（best-effort；失败/旧行无队列 ⇒ ''，不影响已完成的扣减）。 */
async function claimCreditOrderNo(db, shopId, now, legacyHit) {
  try {
    const r = legacyHit
      ? await db.collection(DIAG_CREDIT_COLL).where({ user_id: shopId }).limit(1).get()
      : await db.collection(DIAG_CREDIT_COLL).where({ shop_id: shopId }).limit(1).get();
    const row = r && r.data && r.data[0];
    if (!row) return '';
    const granted = Array.isArray(row.order_nos) ? row.order_nos : [];
    const used = Array.isArray(row.used_order_nos) ? row.used_order_nos : [];
    const pick = granted.find((o) => o && used.indexOf(o) < 0) || '';
    if (!pick) return '';
    if (legacyHit) {
      await db.collection(DIAG_CREDIT_COLL).where({ user_id: shopId })
        .update({ data: { used_order_nos: db.command.push([pick]), updated_at: now } });
    } else {
      await db.collection(DIAG_CREDIT_COLL).where({ shop_id: shopId })
        .update({ data: { used_order_nos: db.command.push([pick]), updated_at: now } });
    }
    return pick;
  } catch (e) {
    return '';
  }
}

module.exports = {
  DIAG_TYPES,
  DIAG_REPORT_COLL,
  DIAG_CREDIT_COLL,
  CACHE_WINDOW_MS,
  LIMIT_PER_HOUR,
  LIMIT_PER_DAY,
  REPORT_MAX_CHARS,
  REPORT_MAX_CHARTS,
  judgeDiagnosis,
  isValidArgs,
  fingerprint,
  canRunDiagnosis,
  readCredits,
  consumeOneCredit,
};
