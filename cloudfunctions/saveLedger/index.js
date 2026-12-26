// cloudfunctions/saveLedger/index.js —— 批次 4 · M1 月度账保存（Controller 层 · 写）
//
// 流程：鉴权中间件（批次 0）→ 校验 → 归档守卫（is_archive=true 禁改；7 天宽限补录需 archive_override）
//      → 读服务端权威开关（shop_switch）→ 读摊销台账计算当月摊销（amortizeSwitch 开才计入）
//      → 内嵌双利润引擎重算 → 落 shop_monthly_account（is_archive 原样保留） → 返回 profit_ref/profit_true。
//
// ⚠️ 计算下沉：本函数**内部**用内嵌 calcMonthlyProfit / calcAmortize 引擎重算，不信任前端传入的利润。
// ⚠️ 归档守卫（2.6）：归档月 is_archive=true 全字段只读；仅归档后 7 天内且显式 archive_override 才允许补录
//    （保存后重算并保持归档）；超 7 天硬锁，返回 ARCHIVED_LOCKED。

const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');                 // 扁平派生副本（sync_common 生成）
const { resolveAuth, assertShopOwner, genId } = common;
const { ERROR_CODES, ok, fail } = common;
const { makeAdapter } = common.dataAdapter;
const { nowUtc } = common.utilTime;
const { calcMonthlyProfit, amortizeTotalForMonth, disposalLossForMonth } = require('./service');
const { validateInput } = require('./validate');

const SWITCH_KEY_INVENTORY = 'inventory_switch';
// round107：原 `num0` 兜底（为 `lump_sum_fen` 可选入参服务）**随入参一起退休** —— 一次性投入现在由
//   本函数从台账（shop_amortize 的 mode='lump' 行）自行求和，不再有「缺省 = 不动」的可选标量入参。
//   删掉死函数而不是留着：留着的死代码会让下一个人以为还有那条入参路径。
// 🔴 R740：摊销**一律从台账计入**，本文件不再有月份闸门（R736 那道 '2026-11' 起生效的闸门已拆）。
//   拆的理由见 calcMonthlyProfit/service.js 顶部长注释；一句话：它挡住的月份是永久蒸发，不是延后。
const GRACE_DAYS_MS = 7 * 24 * 3600 * 1000;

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

  // ===== 2b. 幂等预检（契约 §10：saveLedger = user+shop+幂等）=====
  // 🔒 R73：本函数按 (shop_id, month) upsert ⇒ **终态天然幂等**，但契约明文要求校验 client_request_id，
  //   且此处仍要拦"同一请求被重复投递"。放置位置刻意在**归档守卫之前**：
  //   否则一条晚到的重复投递会撞上 is_archive 而被误报 ARCHIVED_LOCKED —— 而该请求其实早已成功过。
  //   命中即返回首次结果、不再落库。空 client_request_id ⇒ 单源返回 null ⇒ 不做约束（守卫已登记在案）。
  const clientRequestId = v.input.client_request_id;
  const prior = await common.idempotency.findPriorResult(db, shopId, clientRequestId);
  if (prior) return ok(prior);

  const da = makeAdapter(db);
  const now = nowUtc();

  // ===== 3. 归档守卫 =====
  let existing = null;
  // 用月主键查（id 或复合字段），回落 where 查
  const exRes = await da.list('shop_monthly_account', { shop_id: shopId, month: v.month });
  existing = (exRes && exRes.data && exRes.data[0]) || null;
  // 🔴 R376（M1 清空某月）：被清空的月份是**软删行**，`da.list` 一律过滤 is_deleted=false ⇒ 查不到。
  //   但唯一索引 `(shop_id, month)` 还在 ⇒ 若直接 INSERT 会撞唯一键，当月再也存不进去。
  //   ⇒ 保存前先"复活"同一行（保住 account_id，也让清空可逆）。
  if (!existing) {
    // 🔴 R469：按**唯一键**查，不再要求 `is_deleted === true`。
    //   唯一索引就是 (shop_id, month)（initDb/collections.js:63）—— 一行被"藏起来"不一定恰好是 true
    //   （历史行缺该字段 / 写入中间态）。原来查不到就会去 INSERT ⇒ 撞唯一键 ⇒ 函数抛异常
    //   ⇒ `api.js` 把任何 `callFunction:fail` 一律显示成「网络不可用」，真实原因被吞。
    const rawRes = await db.collection('shop_monthly_account')
      .where({ shop_id: shopId, month: v.month }).limit(1).get();
    const soft = (rawRes && rawRes.data && rawRes.data[0]) || null;
    if (soft) {
      await db.collection('shop_monthly_account').doc(soft._id).update({
        data: { is_deleted: false, deleted_at: 0, updated_at: now },
      });
      existing = Object.assign({}, soft, { is_deleted: false });
    }
  }
  if (existing && existing.is_archive) {
    // R298·C3 fail-closed（与前端 utils/ui.js::withinGrace 同口径）：缺 archived_at ⇒ 视作 0（纪元）⇒ 必在宽限外。
    //   原先 `|| now` ⇒ (now-now)=0 < 宽限 ⇒ **fail-open 放行**，而前端对同一条记录却显示「已锁」⇒ 两端判决相反。
    //   本仓 archived_at 的约定默认值处处为 0：archiveMonth:55/63（取消归档）、getLedger:179（出参）、
    //   本函数 insert 分支（新建时 `archived_at: 0`）。⇒ `|| 0` 与全仓口径一致；未知归档时间不敢承诺「在 7 天内」⇒ 锁。
    const archivedAt = existing.archived_at || 0;
    const withinGrace = (now - archivedAt) < GRACE_DAYS_MS;
    if (!(v.archiveOverride && withinGrace)) {
      return fail(ERROR_CODES.ARCHIVED_LOCKED, '归档月份为只读，仅归档后 7 天内可补录（需二次确认）');
    }
  }

  // ===== 4. 服务端权威开关（shop_switch）=====
  const swRes = await da.list('shop_switch', { shop_id: shopId });
  const swRows = (swRes && swRes.data) || [];
  const swGet = (key) => { const r = swRows.find((x) => x.switch_key === key); return r ? !!r.enabled : false; };
  const inventorySwitchOn = swGet(SWITCH_KEY_INVENTORY);
  // R740：`amortize_switch` 不再读取 —— 摊销一律按台账计入，开关已退役（R736 已从 UI 删除）。

  // ===== 5. 台账：摊销 + 一次性投入（round107：两类都由**服务端**从台账求和，前端不传标量）=====
  // 🔴 审计#8：摊销台账改用 listAll 分页取全（原 list 单页 1000 硬上限 ⇒ 超过 1000 行静默少算摊销）。
  //   触护栏时 truncated 透传到出参，显式降级、绝不静默当全量。
  const assetsRes = await da.listAll('shop_amortize', { shop_id: shopId });
  const ledgerTruncated = !!(assetsRes && assetsRes.truncated);
  // 🔴 审计#9：缺 start_month 的脏行不得参与每月摊销（monthIndex(undefined)=NaN ⇒ 每月多扣且永不停）。
  //   在取数源头就滤掉，下游五个取数点口径自然统一（与 getLedger:153 / exportData:423 一致）。
  const ledgerRows = ((assetsRes && assetsRes.data) || []).filter((a) => a && a.start_month).map((a) => ({
    asset_id: a.asset_id || a.id, name: a.name || '', start_month: a.start_month,
    total_months: a.total_months, terminate_month: a.terminate_month || '',
    total_value: a.value_fen != null ? a.value_fen : a.total_value,
    // round107：处置方式；缺字段的老数据一律 'amort'
    mode: a.mode === 'lump' ? 'lump' : 'amort',
  }));
  // 摊销：R740 起**一律从台账求和**（不看开关、不看月份）。
  //   ⚠️ 这里曾经有一道时间闸门（month >= '2026-11'），漏判的后果是「台账根本不求和 ⇒
  //      amortizeFen=0 传下去，下游再"一律计入"也只是把 0 计入」。现在结构上不可能漏：
  //      没有条件分支，就没有"某条链路忘了判"。
  // 🔴 R744：提前报废处置损失并入「本月计入额」（引擎零改动，利润自动扣）。
  //   只在 terminate_month 当月计一次；闭包 = 历史摊销和 + 处置损失 ≡ 原值。
  // 🔴 审计#9：缺 start_month 的脏行已在 ledgerRows 源头滤掉；下游 amortizeTotalForMonth 保持无条件取数。
  const disposalLossFen = disposalLossForMonth(ledgerRows.filter((a) => a.mode !== 'lump'), v.month);
  const amortizeFen = amortizeTotalForMonth(ledgerRows.filter((a) => a.mode !== 'lump'), v.month) + disposalLossFen;
  // 一次性投入：只收「计入月份 == 本月」的 mode='lump' 行；与摊销**互不排斥**（round107 去掉互斥）
  const ledgerLumpSumFen = ledgerRows
    .filter((a) => a.mode === 'lump' && a.start_month === v.month)
    .reduce((s, a) => s + (a.total_value || 0), 0);

  // ===== 6. 内嵌双利润引擎重算（不信任前端利润）=====
  // round103：v.inventory === null 表示「本次不动库存」（契约 `inventory?` 可选）⇒
  //   引擎与落库都用**库内现值**，否则会把库存当 0 参与倒轧并静默清零。
  const existingInventory = (existing && existing.inventory)
    || { openingFen: 0, purchaseFen: 0, closingFen: 0 };
  const effectiveInventory = v.inventory || existingInventory;
  // round107：一次性投入改为**服务端权威**（上一步从台账求和）。原 lump_sum_fen **入参已退休** ⇒
  //   「入参缺省 = 沿用库内现值」这条规则连同它的坑一起消失（少了整整一个可变真相源：
  //   round103 的库存静默清零、round106 的首版 allowZero 误传，都是这一类）。
  const effectiveLumpSumFen = ledgerLumpSumFen;
  const result = calcMonthlyProfit({
    month: v.month,                    // 🔴 month 仍必须传：台账求和要按月定位这一期（不是闸门判据，是取数参数）
    incomeItems: v.incomeItems,
    expenseItems: v.expenseItems,
    directConsumeFen: v.directConsumeFen,
    inventory: effectiveInventory,
    lumpSumFen: effectiveLumpSumFen,
    amortizeFen,
    inventorySwitchOn,
  });

  // A2：内部 camelCase → 契约 snake_case（含二级细项 sub_items），落库用
  const toSnake = (items) => (items || []).map((it) => ({
    category: it.category || '',
    name: it.name || '',
    amount_fen: it.amountFen,            // 云函数汇总后的大类金额（分）
    // R162：qty（有效订单数）随细项落库；**没有该字段的行不补 qty**（老数据保持原样）
    sub_items: (it.subItems || []).map((si) => {
      const o = { sub_item: si.subItem, amount_fen: si.amountFen };
      if (typeof si.qty === 'number' && Number.isInteger(si.qty) && si.qty >= 0) o.qty = si.qty;
      return o;
    }),
  }));
  const incomeItemsSnake = toSnake(v.incomeItems);
  const expenseItemsSnake = toSnake(v.expenseItems);

  // ===== 7. 落库（upsert shop_monthly_account，归档标记原样保留）=====
  // A13/A19（2026-11-05）：经营客流三字段三态合并。
  //   keep ⇒ 沿用库内现值（缺字段的老数据 = null，保持 null，**不补 0**）
  //   clear ⇒ 写 null
  //   set   ⇒ 写数值
  const mergeTri = (st, cur) => (st.state === 'set' ? st.value : (st.state === 'clear' ? null : (cur == null ? null : cur)));
  const trIn = v.traffic;
  const trafficThisMonth = mergeTri(trIn.thisMonth, existing && existing.traffic_count);
  const trafficOldCustomer = mergeTri(trIn.oldCustomer, existing && existing.old_customer_count);
  const memberSalesFen = mergeTri(trIn.memberSales, existing && existing.member_sales_fen);
  // R977：本月在岗人数（只算人效；三态同客流，null = 没填）
  const staffCount = mergeTri(v.staff, existing && existing.staff_count);
  // 一致性：老客是客流的**子集** ⇒ 老客 > 客流 必是打字错误（不是业务异常）。
  //   只在两个值都有时才判；缺一个就无从比较，直接放过（缺的那项会以【待补】呈现）。
  if (trafficThisMonth != null && trafficOldCustomer != null && trafficOldCustomer > trafficThisMonth) {
    return fail(ERROR_CODES.INVALID_PARAM, '其中老客数不能超过本月客流');
  }

  const doc = {
    shop_id: shopId, month: v.month,
    income_items: incomeItemsSnake, expense_items: expenseItemsSnake,
    direct_consume_fen: v.directConsumeFen,
    amortize_fen: amortizeFen,
    // R744：提前报废处置损失（归档月读此快照，历史不追）
    disposal_loss_fen: disposalLossFen,
    // 汇总结果（分整数）
    income_total_fen: result.incomeTotalFen,
    expense_total_fen: result.expenseTotalFen,
    material_cost_fen: result.materialCostFen,
    real_consume_fen: result.realConsumeFen,
    gross_profit_fen: result.grossProfitFen,
    gross_margin_pct: result.grossMarginRatePctDisplay,
    operation_ref_profit_fen: result.operationRefProfitFen,
    total_factor_real_profit_fen: result.totalFactorRealProfitFen,
    profit_diff_fen: result.profitDiffFen,
    switch_used: result.switchUsed,
    // R477：口径版本 + 参考口径取数来源 —— 落库是因为**导出走的是落库快照，不重算**
    //   （cloudfunctions/exportData/index.js 直读 row.operation_ref_profit_fen）。
    //   （存了版本，旧账才认得出自己是按哪套口径算的，页面与导出口径才不会互相打架。）
    ref_material_fen: result.refMaterialFen,
    ref_material_source: result.refMaterialSource,
    profit_caliber_version: result.profitCaliberVersion,
    // A13/A19：经营客流三字段（null = 没填，**不是 0**）
    traffic_count: trafficThisMonth,
    old_customer_count: trafficOldCustomer,
    member_sales_fen: memberSalesFen,
    staff_count: staffCount,
    updated_at: now,
  };
  // round103：本次带了库存才写该字段；缺省则**保留库内原值**（防静默清零）
  if (v.inventory) doc.inventory = v.inventory;
  // R493：本月是否真实盘点（清仓月期末=0 时据此区分"盘了"与"没盘"）；落库覆盖，缺省=false
  doc.stock_take_done = v.stockTakeDone;
  // round107：一次算清合计**每次都由台账重算并落库**（快照值，供列表/审计直接读，不再依赖前端传参）
  doc.lump_sum_fen = effectiveLumpSumFen;
  let accountId;
  if (existing) {
    accountId = existing._id || existing.id;
    // 🔴 R473：更新分支必须**补齐 account_id**。结果页"有没有账本"的判据就是 `!!d.account_id`
    //   （R298 定的单源判据）⇒ 历史行缺这个字段时，会出现**保存成功、结果页却说"还没有账本"、
    //   反复引导去录入**（李老师真机现象）。这里补一次，已有则不动（幂等）。
    if (!existing.account_id) doc.account_id = genId('acc_');
    await db.collection('shop_monthly_account').doc(accountId).update({ data: doc });
  } else {
    try {
      const ins = await da.insert('shop_monthly_account', Object.assign({ account_id: genId('acc_'), is_archive: false, archived_at: 0 }, doc));
      accountId = ins && ins._id;
    } catch (e) {
      // 🔴 R469 兜底：唯一索引 (shop_id, month) 被占用（历史软删行 / 并发两次保存 / 上一步查询与写入之间的竞态）
      //   ⇒ 按唯一键回查后改成 upsert 更新，**绝不把「库里有行」报成「网络不可用」**。
      const again = await db.collection('shop_monthly_account')
        .where({ shop_id: shopId, month: v.month }).limit(1).get();
      const row = (again && again.data && again.data[0]) || null;
      if (!row) throw e;   // 不是唯一键冲突 ⇒ 原样抛出，不掩盖真实故障
      await db.collection('shop_monthly_account').doc(row._id).update({
        data: Object.assign({}, doc, { is_deleted: false, deleted_at: 0 }),
      });
      accountId = row._id;
    }
  }

  const out = {
    shop_id: shopId, month: v.month,
    account_id: accountId,
    profit_ref: result.operationRefProfitFen,
    profit_true: result.totalFactorRealProfitFen,
    amortize_fen: amortizeFen,
    disposal_loss_fen: disposalLossFen,
    lump_sum_fen: result.effectiveLumpSumFen,
    real_consume_fen: result.realConsumeFen,
    switch_used: result.switchUsed,
    // A13/A19：只回原始值，派生比例（复购率/会员占比）由 getLedger 单一算出，避免两处各算一套
    traffic_count: trafficThisMonth,
    old_customer_count: trafficOldCustomer,
    member_sales_fen: memberSalesFen,
    staff_count: staffCount,
    // 审计#8：摊销台账取全触护栏时的可见降级
    truncated: ledgerTruncated,
    client_request_id: clientRequestId || '',
  };

  // ===== 8. 幂等登记（键与上面查重键**同源**，一律走单源 shopKey）=====
  if (clientRequestId) {
    try {
      await common.audit.writeAudit(db, {
        action: 'SAVE_LEDGER',
        operator_type: 'user',
        operator_id: userId,
        shop_id: shopId,
        // 🔴 R845：留痕的核心不是「记了一次保存」，而是「**改前是什么、改后是什么**」。
        //   `writeAudit` 早就支持 before_data，只是调用方一直没传 ⇒ 事后只能看到结果，
        //   看不到变化，老板对账时问「这个月动过没有」答不出来。
        //   只存**关键金额摘要**（不存整份明细）：一条 audit 几十字节，一年也就几百条；
        //   存全量 income_items/expense_items 会让 audit_log 每月涨几十 KB，且与幂等记录重复。
        before_data: existing ? {
          profit_ref: existing.operation_ref_profit_fen,
          profit_true: existing.total_factor_real_profit_fen,
          amortize_fen: existing.amortize_fen,
          lump_sum_fen: existing.lump_sum_fen,
          real_consume_fen: existing.real_consume_fen,
        } : null,
        after_data: out,
        // 扎账后补录是「特殊动作」，单独标出来 —— 对账时这条要能被一眼看到。
        // 🔴 R857：remark 会**显示在变更记录页**（老板看得见），术语必须与界面一致（扎账，不是结账）。
        remark: v.archiveOverride ? '扎账后补录' : '',
        idempotency_key: common.idempotency.shopKey(shopId, clientRequestId),
      });
    } catch (e) { /* 审计失败不阻断主流程 */ }
  }

  return ok(out);
};