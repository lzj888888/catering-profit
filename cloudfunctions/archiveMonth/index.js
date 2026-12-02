// cloudfunctions/archiveMonth/index.js —— 批次 4 · M1 结账归档（Controller 层 · 写）
//
// 作用：手动「结账归档」某月（is_archive=true，默认只读）；或取消归档（archive=false）。
//   · 主触发：用户确认某月数据无误后主动归档。
//   · 归档月在下一次 saveLedger 时被守卫（ARCHIVED_LOCKED），7 天宽限补录由 saveLedger 的
//     archive_override 处理；本函数只负责翻转 is_archive 标记。
//
// ⚠️ 幂等：同一 shop_id + month + client_request_id 重复调用返回同结果（归档标记天然幂等）。
// 🔴 R741（三司会诊 D-3）：本函数**绝不创建账目**。该月没有 shop_monthly_account 行 ⇒
//   RESOURCE_NOT_FOUND。原实现在缺账时会 insert 一条全 0 账再标归档 —— 等于替用户生成一笔
//   「利润 0」的零申报，且此后永久只读。归档的语义是「确认一个已存在的数」，不是「生成一个数」。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');                 // 扁平派生副本（sync_common 生成）
const { resolveAuth, assertShopOwner } = common;   // R741：genId 随「建空账」一起退役
const { ERROR_CODES, ok, fail } = common;
const { makeAdapter } = common.dataAdapter;
const { nowUtc } = common.utilTime;
const { validateInput } = require('./validate');

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

exports.main = async (event) => {
  const ctx = cloud.getWXContext();

  // ===== 1. 鉴权中间件（批次 0）=====
  const auth = await resolveAuth(ctx, db);
  if (auth.error) return fail(auth.error);
  const userId = auth.user.id;

  const shopId = event && event.shop_id;
  const owner = await assertShopOwner(db, shopId, userId);
  if (owner.error) return fail(owner.error, owner.msg);

  // ===== 2. 校验 =====
  const v = validateInput(event);
  if (v.error) return fail(v.error, v.msg);

  const da = makeAdapter(db);
  const now = nowUtc();

  // ===== 3. 定位该月账 =====
  const exRes = await da.list('shop_monthly_account', { shop_id: shopId, month: v.month });
  const acct = (exRes && exRes.data && exRes.data[0]) || null;

  // 🔴 R741（三司会诊裁决 D-3）：该月没有账 ⇒ **fail-closed，不建空账**。
  //   原实现会 insert 一条全 0 账再标归档：用户对准一个从没录过数的月份点「归档」，
  //   系统就凭空生成一处「利润 0」的封账记录，且此后被 ARCHIVED_LOCKED 永久锁死。
  //   会计上这是造了一笔零申报 —— 比"少一个功能"危险得多。
  //   取消归档（v.archive=false）同理：没有账就没有"解开"这回事，照实报找不到。
  if (!acct) {
    return fail(ERROR_CODES.RESOURCE_NOT_FOUND, v.archive
      ? '该月还没有任何账目记录，请先录入再归档'
      : '该月还没有任何账目记录，无需取消归档');
  }

  // ===== 4. 归档前一致性闸门（R839）=====
  // 🔴 为什么需要：归档 = 封账，之后 getLedger 改读**落库值**（amortize_fen / lump_sum_fen），
  //   而未归档月它是**按台账现算**的。于是「先存账、后登记资产」这个顺序会出问题 ——
  //   老板看到的数（现算）和封进去的数（落库的旧值）不是同一个：
  //     真跑复现：台账 36 万摊 36 期，先存账再登记资产 ⇒ 未归档 117,000，归档后变 127,000（跳 1 万）。
  //   老板会说「我一归档系统就改我的账」，比数字绝对值错更难解释。
  // 🔴 为什么用「台账 updated_at 比账 updated_at 新」而不是重算金额：
  //   重算要复制一套摊销引擎（第六份副本），而判「有没有人被改过」只需比时间戳 —— 零计算、零口径分裂。
  //   为免误报，先筛出**真正影响本月**的台账行（纯月份字符串比较，同样不需要算钱）：
  //     · 一次算清（lump）只有起算月就是本月才计入；
  //     · 分期摊销要「已起摊 且 未终止」；
  //     · 早于本月终止的、还没起摊的，改了也不影响本月 ⇒ 不拦。
  // 🔴 为什么用 ok({need_resave}) 而不是 fail(某码)：
  //   `utils/api.js` 会拿 `msgOf(code)` **整条覆盖**后端自定义 msg（见该文件 :58 的注释），
  //   fail 出去的话老板只会看到「填写有误，请检查后重试」，等于没说。走 ok + 明确字段，前端才好说话。
  if (v.archive) {
    const amRes = await da.list('shop_amortize', { shop_id: shopId });
    const amRows = (amRes && amRes.data) || [];
    const acctUpdated = Number(acct.updated_at) || 0;
    const affectsMonth = (a) => {
      if (!a || a.is_deleted) return false;
      const sm = String(a.start_month || '');
      if (a.mode === 'lump') return sm === v.month;
      if (!sm || sm > v.month) return false;
      const tm = String(a.terminate_month || '');
      if (tm && tm < v.month) return false;
      return true;
    };
    const stale = amRows.filter((a) => affectsMonth(a) && (Number(a.updated_at) || 0) > acctUpdated);
    if (stale.length > 0) {
      return ok({
        shop_id: shopId, month: v.month,
        archived: false, need_resave: true, stale_count: stale.length,
        client_request_id: v.input.client_request_id || '',
      });
    }
  }

  // ===== 5. 翻转归档标记（只 UPDATE 归档标记字段）=====
  const docId = acct._id || acct.id;
  await db.collection('shop_monthly_account').doc(docId).update({
    data: { is_archive: v.archive, archived_at: v.archive ? now : (acct.archived_at || 0), updated_at: now },
  });

  // 🔴 R845：结账/反结账本身也要留痕 —— 而且要**带上结账那一刻的数**。
  //   这是「对账基准」：老板问「这个月结账时是多少、后来改没改」，靠这一条回答。
  //   ⚠️ 不新建 snapshot 集合：结账时把关键金额写进 audit_log 的 after_data 就够了，
  //      量小、只增不改、复用既有索引。为「对账」单独建一张表属过度设计。
  //   ⚠️ 必须放在 update 之后：写日志失败不能影响归档成功（与全仓「审计失败不阻断主流程」一致）。
  try {
    await common.audit.writeAudit(db, {
      action: v.archive ? 'ARCHIVE_MONTH' : 'UNARCHIVE_MONTH',
      operator_type: 'user',
      operator_id: userId,
      shop_id: shopId,
      before_data: {
        is_archive: !!acct.is_archive,
        profit_ref: acct.operation_ref_profit_fen,
        profit_true: acct.total_factor_real_profit_fen,
        amortize_fen: acct.amortize_fen,
        lump_sum_fen: acct.lump_sum_fen,
      },
      after_data: {
        is_archive: !!v.archive,
        month: v.month,
        profit_ref: acct.operation_ref_profit_fen,
        profit_true: acct.total_factor_real_profit_fen,
        amortize_fen: acct.amortize_fen,
        lump_sum_fen: acct.lump_sum_fen,
      },
      remark: String((v.input && v.input.reason) || ''),
      // ⚠️ 不传 idempotency_key：归档的幂等靠 is_archive 状态本身（天然幂等），
      //   这里再塞一个键就是「装饰性幂等键」—— check_idempotency 会判红（要么补查重、要么别写）。
    });
  } catch (e) { /* 审计失败不阻断：归档已成功，不能因为日志失败回滚 */ }

  return ok({ shop_id: shopId, month: v.month, is_archive: v.archive, client_request_id: v.input.client_request_id || '' });
};

// 供 validate/module 复用（避免在 controller 引用未导出的 MONTH_RE 造成混乱）
exports.MONTH_RE = MONTH_RE;