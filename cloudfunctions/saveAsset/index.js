// cloudfunctions/saveAsset/index.js —— 批次 4 · M1 摊销资产新增/编辑（Controller 层 · 写）
//
// 鉴权 → 校验 → DataAdapter 软删过滤读目标（编辑时不可复活软删）→ INSERT 或 UPDATE shop_amortize。
// 当月摊销合计不在此算（由 getAmortSchedule / saveLedger 内嵌 calcAmortize 引擎计算）。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');                 // 扁平派生副本（sync_common 生成）
const { resolveAuth, assertShopOwner, genId } = common;
const { ERROR_CODES, ok, fail } = common;
const { makeAdapter } = common.dataAdapter;
const { nowUtc } = common.utilTime;
const { validateInput } = require('./validate');
const S = require('./service');            // R256：归档锁的**选择**下沉为纯函数（可行为面断言）

// 🔴 R833：da.get 按业务 id 取、不注入 shop_id，云函数又是管理员权限。
//   旧版只验传入 shopId 归属本人，未验取到的资产是否同店 ⇒ 可跨店改/删摊销资产。
//   与 saveMaterial 同款修法；不符一律当"不存在"，不泄漏资源存在性。
function owned(exist, shopId) {
  return exist && String(exist.shop_id || '') === String(shopId || '') ? exist : null;
}

// round107：一次性投入（mode='lump'）是挂在**某一个月**上的 ⇒ 那个月归档后不许再增删改。
//   与 saveLedger 用**同一把锁**（只读 + ARCHIVED_LOCKED），否则会出现「账锁了、但钱从台账被挪走」的缝。
//   ⚠️ 只对 mode='lump' 生效：摊销资产跨月管理，其归档约束是**既有缺口**，本轮不扩大改动面。
async function archiveLocked(da, shopId, month) {
  if (!month) return null;
  const res = await da.list('shop_monthly_account', { shop_id: shopId, month });
  const row = (res && res.data && res.data[0]) || null;
  if (row && row.is_archive) {
    return fail(ERROR_CODES.ARCHIVED_LOCKED, '该月已归档为只读，不能改动挂在它上面的一次性投入');
  }
  return null;
}

// round109：**摊销资产**的归档锁（随「放开摊销删除键」一并补上）。
//   为什么不能沿用上面那把（只看 start_month 那一个月）：
//     摊销资产是**跨月逐月生效**的 —— 它从 start_month 起，每个月都会产生一笔摊销。
//     所以「删它 / 改它」在语义上等于「改动它覆盖到的每一个月的账」。
//   判据：该店**已归档月里存在 month >= start_month** 的（YYYY-MM 字典序即时间序）⇒ 拒。
//   ⚠️ 为什么不只看 start_month：归档不强制按时间顺序做（可以先归档 10 月、再回头归档 9 月），
//      只看 start_month 会漏掉「start_month 未归档、但它后面某月已归档」这条例外路径。
//   ⚠️ 数据量：一个店一个月最多一条月度账，全量取回在 JS 里过滤即可（不做区间查询是为了不扩 dataAdapter 的接口面）。
//   ✅ R256：缺口已补 —— 编辑 / 新增摊销**同样**走这把锁（选择哪几把 ⇒ 纯函数 S.decideArchiveLock）。
//      此前只锁删除 ⇒ 改一笔 3 月起摊的资产的金额，而 5 月已归档 ⇒ 5 月的账被事后改动（封账承诺失效）。
async function amortArchiveLocked(da, shopId, startMonth, actionWord) {
  if (!startMonth) return null;
  const res = await da.list('shop_monthly_account', { shop_id: shopId });
  const rows = (res && res.data) || [];
  // R842：命中月由纯函数算（取**最早**那个），原来 rows.find 取谁看库返回顺序 ——
  //   而这句话是要说给老板听的（「先取消 X 月的结账」），说错月份等于没说。
  const hitMonth = S.findLockedMonth(rows, startMonth);
  if (!hitMonth) return null;
  const verb = actionWord || '删掉它';
  return fail(ERROR_CODES.ARCHIVED_LOCKED,
    `该资产从 ${startMonth} 起逐月摊销，而 ${hitMonth}（及之后可能的月份）已结账；${verb}会改写那个已封账月份的数字。`
    + '要改它，先把这些月一个个取消结账，或用「提前报废」保留痕迹');
}

// R256：把「纯函数算出的锁计划」真正打在写库之前（编辑 / 新增共用，删除路径保持原样不动）。
//   🔴 位置铁律：必须早于任何 .update() / da.insert()，否则拒绝来得太晚（账已经改了）。
async function applyLockPlan(da, shopId, plan, actionWord) {
  if (!plan) return null;
  for (let i = 0; i < plan.lumpMonths.length; i++) {
    const locked = await archiveLocked(da, shopId, plan.lumpMonths[i]);
    if (locked) return locked;
  }
  if (plan.amortStart) return await amortArchiveLocked(da, shopId, plan.amortStart, actionWord);
  return null;
}

exports.main = async (event) => {
  const ctx = cloud.getWXContext();
  const auth = await resolveAuth(ctx, db);
  if (auth.error) return fail(auth.error);
  const userId = auth.user.id;

  const shopId = event && event.shop_id;
  const owner = await assertShopOwner(db, shopId, userId);
  if (owner.error) return fail(owner.error, owner.msg);

  const v = validateInput(event);
  if (v.error) return fail(v.error, v.msg);

  const da = makeAdapter(db);
  const now = nowUtc();
  const a = v.asset;

  // ===== 幂等预检（契约 §10：saveAsset = user+shop+幂等）=====
  // 🔒 R73：新增分支每次 genId('amort_') 后 INSERT ⇒ 天然**非**幂等；重复提交（网络重试 / 双击）
  //   会重复记一笔资产 ⇒ saveLedger 读 shop_amortize 台账算当月摊销时**翻倍** ⇒ M1 利润算错。
  //   命中即返回首次结果、不再落库。空 client_request_id ⇒ 单源返回 null ⇒ 不做约束（守卫已登记在案）。
  const clientRequestId = v.input.client_request_id;
  const prior = await common.idempotency.findPriorResult(db, shopId, clientRequestId);
  if (prior) return ok(prior);

  let out;
  // R845：资产改动的留痕摘要（幂等那条 audit 只回 asset_id，看不出改了什么）
  let chgBefore = null;
  let chgAfter = null;
  if (v.remove) {
    // ===== round107 删除：软删（不可复活）=====
    const exist = owned(await da.get('shop_amortize', v.asset.asset_id), shopId);
    if (!exist) return fail(ERROR_CODES.RESOURCE_NOT_FOUND, `资产 ${v.asset.asset_id} 不存在或已软删`);
    if ((exist.mode || 'amort') === 'lump') {
      const locked = await archiveLocked(da, shopId, exist.start_month);
      if (locked) return locked;
    } else {
      // round109：摊销资产 —— 跨月生效 ⇒ 用区间锁（任一归档月 >= start_month 即拒）
      const locked = await amortArchiveLocked(da, shopId, exist.start_month);
      if (locked) return locked;
    }
    await db.collection('shop_amortize').doc(exist._id || v.asset.asset_id)
      .update({ data: { is_deleted: true, updated_at: now } });
    // 审计#8：SAVE_ASSET 的 after_data 必须带 start_month —— 否则 changes.js::monthOf 取不到月份，
    //   本月软删在「本月变更记录」里查不到（新增/编辑分支同理在各自 out 里带）。
    out = { shop_id: shopId, asset_id: v.asset.asset_id, deleted: true, start_month: exist.start_month, client_request_id: clientRequestId || '' };
    chgBefore = { start_month: exist.start_month, name: exist.name, value_fen: exist.value_fen, mode: exist.mode };
    chgAfter = { start_month: exist.start_month, deleted: true };
  } else if (a.asset_id) {
    // ===== 编辑：目标必须存在且未软删 =====
    const exist = owned(await da.get('shop_amortize', a.asset_id), shopId);
    if (!exist) return fail(ERROR_CODES.RESOURCE_NOT_FOUND, `资产 ${a.asset_id} 不存在或已软删`);
    // 🔴 R256：编辑同样要过归档锁（此前只有删除过了）。语义 = 改动它覆盖到的每一个月的账 ⇒
    //   两侧起摊月取**更早**的那个（改起摊月向前 / 向后都会动到已算过的月）。锁必须早于写库。
    // 🔴 审计#2：提前报废（只加 terminate_month、金额字段照旧）**不改写历史金额**，只是标记终止 ⇒
    //   不能套这把「改历史金额」的区间锁（否则已扎账月报废是死路）。但要 fail-closed：
    //   金额/起摊月/期数/模式任一被改，就判普通编辑、照旧上锁。
    const isTerm = S.isTerminationOnly(exist, a);
    const editPlan = S.decideArchiveLock(exist.mode, exist.start_month, a.mode, a.start_month);
    const editLocked = isTerm ? null : await applyLockPlan(da, shopId, editPlan, '改它');
    if (editLocked) return editLocked;

    // H1：分组字段只在「有值」时覆盖（编辑单笔/报废单笔不该把多笔资产拆散）；独立资产保持 '' 不写。
    const patch = {
      name: a.name, value_fen: a.value_fen, start_month: a.start_month,
      total_months: a.total_months, terminate_month: a.terminate_month,
      mode: a.mode,                      // round107：处置方式（'amort' / 'lump'）
      updated_at: now, is_deleted: false,
    };
    if (a.group_id) { patch.group_id = a.group_id; patch.batch_seq = a.batch_seq; }
    // 🔴 审计#7：报废 payload 不带 asset_kind（前端 amortize.js::onTerminate 只传金额/月/终止月），
    //   无条件写 '' 会把类别清空 ⇒ 传入为空时保留原值；编辑页明确传了新值才覆盖。
    patch.asset_kind = a.asset_kind || exist.asset_kind || '';
    // 🔴 审计#2：报废（只标终止）只写终止标记 + 类别保留，绝不覆盖金额/起摊月/期数/模式。
    //   这样「已摊+处置损失=原值」口径不被破坏（金额字段一动就触发上面的归档锁了）。
    if (isTerm) {
      delete patch.name; delete patch.value_fen; delete patch.start_month;
      delete patch.total_months; delete patch.mode;
    }
    await db.collection('shop_amortize').doc(exist._id || a.asset_id).update({ data: patch });
    out = { shop_id: shopId, asset_id: a.asset_id, start_month: a.start_month, client_request_id: clientRequestId || '' };
    chgBefore = { start_month: exist.start_month, name: exist.name, value_fen: exist.value_fen, total_months: exist.total_months, mode: exist.mode };
    chgAfter = { start_month: a.start_month, name: a.name, value_fen: a.value_fen, total_months: a.total_months, mode: a.mode };
  } else {
    // ===== 新增 =====
    // round107：一次性投入挂在 start_month 那个月 ⇒ 归档月不许新记
    // 🔴 R256：摊销（mode≠'lump'）此前**完全没锁** ⇒ 新增一笔 3 月起摊的摊销，而 5 月已归档
    //   ⇒ 已封账的 5 月凭空多出一笔摊销（封账承诺失效）。这里与编辑共用同一套锁计划。
    const addPlan = S.decideArchiveLock(null, null, a.mode, a.start_month);
    const addLocked = await applyLockPlan(da, shopId, addPlan, '记上它');
    if (addLocked) return addLocked;
    const assetId = genId('amort_');
    await da.insert('shop_amortize', {
      asset_id: assetId, id: assetId, shop_id: shopId,
      name: a.name, value_fen: a.value_fen, start_month: a.start_month,
      total_months: a.total_months, terminate_month: a.terminate_month,
      // H1（批次 8c）：多次采购分组。「追加采购」= 新行 + group_id 指向首笔、batch_seq = 组内序号；
      //   独立资产 group_id=''、batch_seq=1（前端用自身 asset_id 当组键，故老数据行为不变）。
      group_id: a.group_id, batch_seq: a.batch_seq,
      asset_kind: a.asset_kind || '',   // R653：类别（'' = 未分类），只用于展示与汇总
      // round107：处置方式。'amort' = 分期摊销（老行为）；'lump' = 一次算清（只影响 start_month 当月）
      mode: a.mode,
    });
    out = { shop_id: shopId, asset_id: assetId, start_month: a.start_month, client_request_id: clientRequestId || '' };
    chgAfter = { start_month: a.start_month, name: a.name, value_fen: a.value_fen, total_months: a.total_months, mode: a.mode };
  }

  // ===== 幂等登记（键与上面查重键**同源**，一律走单源 shopKey）=====
  if (clientRequestId) {
    try {
      await common.audit.writeAudit(db, {
        action: 'SAVE_ASSET',
        operator_type: 'user',
        operator_id: userId,
        shop_id: shopId,
        after_data: out,
        idempotency_key: common.idempotency.shopKey(shopId, clientRequestId),
      });
    } catch (e) { /* 审计失败不阻断主流程 */ }
  }
  // 🔴 R845：资产改动留痕（独立一条，不塞进幂等那条）
  //   为什么单独一条：幂等那条的 after_data 要原样回放给前端（重放时字段不能变），
  //   塞业务摘要进去会污染重放；而「改前改后」正是对账要看的。
  if (chgAfter) {
    try {
      await common.audit.writeAudit(db, {
        action: 'ASSET_CHANGED',
        operator_type: 'user',
        operator_id: userId,
        shop_id: shopId,
        before_data: chgBefore,
        after_data: chgAfter,
        remark: '',
      });
    } catch (e) { /* 审计失败不阻断主流程 */ }
  }
  return ok(out);
};