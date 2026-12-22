// cloudfunctions/syncCostCard/index.js —— 批次 3 · POC2 成本卡「同步至原料最新价格」（Controller 层 · 写）
//
// 行为（M3 §3.4 规则 4）：用原料档案**当前**最新净料单位成本，对指定 card_code 的**最新版本**卡重新计算，
//   **生成新版本**（version+1），旧版本保留可查。引导前提：改原料价后，旧卡成本不变（快照隔离）；
//   只有手动点本函数才更新，且产生新版本。
//
// ⚠️ 与 saveCostCard 相同：成本卡主表**只 INSERT 不 UPDATE**；明细行快照明细重新取"当前原料净料单位成本"；
//   模式 B 半成品要同步其虚拟原料的"每份成本"，使新创建的引用卡拿到新价（已保存的引用卡不受影响，快照隔离）。

const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');                 // 扁平派生副本（sync_common 生成）
const { resolveAuth, assertShopOwner, genId } = common;
const { ERROR_CODES, ok, fail } = common;
const { makeAdapter } = common.dataAdapter;
const { nowUtc } = common.utilTime;
const { buildComboLines, judgeComboRef } = common.comboDerive;   // M3.16 套餐（派生层单源）
const { rebuildSnapshotLines, calcCostCard, cardParamFromDoc, syncContentEqual, pickDependentCards, virtualMaterialFields } = require('./service');
const { validateInput } = require('./validate');

// 🔒 R213 写限流（批次 0 §2.2.5 · openid 维度 60 次/分钟）
//   单源 cloudfunctions/common/rateLimit.js —— 已挂在聚合入口 common.rateLimit 上（sync_common 派生出
//   cx_rateLimit.js，本目录内即有），故本次接线**零 common 改动**、无需重跑 sync_common。
//   ⚠️ store 必须放**模块级单例**：若写在 exports.main 里 `makeRateLimiter(new Map())`，每次调用都是
//      新桶 ⇒ 计数永远为 1 ⇒ 限流恒不触发（零件齐全却等于没接线，正是 R212 挖出的那个盲区）。
//      守卫 tools/check_rate_limit_params.js::A8 把这一点钉死（含"不得在 main 内建 store"的负判据）。
const RATE_STORE = new Map();
const rateLimitCheck = common.rateLimit.makeRateLimiter(RATE_STORE);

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
  const cardCode = v.card_code;
  const clientRequestId = v.input.client_request_id;

  // ===== 2.4 写限流（R213）=====
  //   dry_run 是「影响面预览」（M3.19）—— 只读、零写库、不产生新版本 ⇒ **不计入写限额**，
  //   否则用户反复预览会被误拒。只有真正落库的重算才计数。
  if (!v.dry_run) {
    const rl = await rateLimitCheck(userId);
    if (rl.limited) return fail(rl.code);
  }

  const da = makeAdapter(db);

  // ===== 2.5. M3.19（批次 E）：dry_run 影响面预览（🔴 只读、零写库）=====
  //   语义：原料改价后，列出所有「用到了该原料」的成本卡，按原料**最新价**重建（同一份 rebuildSnapshotLines）
  //   重算新成本/新毛利率，并标出是否跌破该业态毛利率参考带下限。**绝不 insert/update/remove，不生成新版本。**
  if (v.dry_run) {
    const materialId = v.material_id;
    // 业态参考带下限（shop.biz_type；未设置回落 dining，与 indicatorRef.bandOf 同口径）
    let bizType = '';
    try {
      const shopDoc = await da.get('shop', shopId);
      bizType = (shopDoc && shopDoc.biz_type) || '';
    } catch (e) { bizType = ''; }
    const bandFloor = (common.indicatorRef.BANDS[bizType] || common.indicatorRef.BANDS.dining).grossMargin[0];

    // 读全部卡（取 card_code 最新版本；套餐 card_type===3 不含原料行，跳过）
    const allRes = await da.listAll('shop_cost_card', { shop_id: shopId });
    const latestByCode = new Map();
    for (const c of (allRes && allRes.data) || []) {
      if (!c.card_code || c.card_type === 3) continue;
      const cur = latestByCode.get(c.card_code);
      if (!cur || (c.version || 0) > (cur.version || 0)) latestByCode.set(c.card_code, c);
    }

    // 🔴 R955：只读（超额）卡不参与预览/同步 —— 原料改价不波及只读卡（冻结在最后保存版本）
    let accDry = null;
    try {
      const fpR = await db.collection('feature_permissions').where({ plan_id: 'plan_free' }).limit(1).get();
      const fpD = fpR && fpR.data && fpR.data[0];
      const limD = fpD && fpD.limits;
      if (limD && limD.cost_card !== undefined && limD.cost_card !== null) {
        const expD = await common.entitlement.loadExpireAt(db, shopId);
        const tDry = Date.now();
        accDry = common.cardAccessOf({
          cards: (allRes && allRes.data) || [], expireAt: expD, paid: common.isPaid(expD, tDry), now: tDry, freeLimit: Number(limD.cost_card),
        });
      }
    } catch (e) {
      // 🔴 2026-12-22 审计修复（P1 #6）：读侧 fail-open 会让「只读卡」被当成可同步 ⇒ 与写侧不一致。
      //   判定失败响亮失败 SYSTEM_ERROR（与 getCostCard / saveCostCard 写侧同口径）。
      return fail(ERROR_CODES.SYSTEM_ERROR, (e && e.message) || '成本卡只读判定失败');
    }

    const affected = [];
    const skippedReadonly = [];
    for (const [cc, card] of latestByCode) {
      if (accDry && common.isCardReadonly(accDry, cc)) { skippedReadonly.push({ card_code: cc, name: card.name || '' }); continue; }
      const lineRes = await da.list('shop_cost_card_line', { shop_id: shopId, cost_card_row_id: card._id });
      const lines = (lineRes && lineRes.data) || [];
      const uses = lines.some((l) => l.input_type !== 2 && String(l.material_id) === String(materialId));
      if (!uses) continue;

      // 读这些原料的**当前**净料成本（含改价后的目标原料）
      const materialsById = new Map();
      for (const ln of lines) {
        if (ln.input_type === 2 || !ln.material_id) continue;
        if (materialsById.has(String(ln.material_id))) continue;
        // 🔴 R833：da.get 不注入 shop_id ⇒ 别店原料不得进自家成本快照（静默跳过，
        //   与原有"取不到就跳过"一致，不新增报错路径）。
        const got = await da.get('shop_material', String(ln.material_id));
        if (got && String(got.shop_id || '') === String(shopId || '')) {
          materialsById.set(String(ln.material_id), got);
        }
      }

      // 用同一份 rebuildSnapshotLines 按最新价重建（引擎只调用不修改）
      let merged;
      try {
        const rebuilt = rebuildSnapshotLines(lines.filter((l) => l.input_type !== 2), materialsById);
        // R786：影响面预览与第 6 步**同一份字段集**（预览只算基础成本，line_kind 不参与；
        //   但两份形状不一致迟早会让人以为「预览和同步算的不是一个东西」）。
        const manual = lines.filter((l) => l.input_type === 2).map((l) => ({
          material_id: '', material_name: l.material_name || '', quantity: l.quantity || 0,
          net_unit_cost: l.net_unit_cost || 0, input_type: 2,
          brand_spec: l.brand_spec || '', purchase_unit: l.purchase_unit || '',
          purchase_price: l.purchase_price || 0, convert_factor: l.convert_factor || 0,
          yield_rate: l.yield_rate || 0,
          line_kind: l.line_kind || '', line_kind_source: l.line_kind_source || '', base_unit: l.base_unit || '', group_name: l.group_name || '',
          price_unit: l.price_unit || '', manual_price_fen: l.manual_price_fen || 0,
          manual_yield: l.manual_yield || 0,
        }));
        const out = [];
        let cursor = 0;
        for (const ln of lines) {
          if (ln.input_type === 2) out.push(manual.shift());
          else out.push(Object.assign({}, rebuilt[cursor++], { input_type: 1 }));
        }
        merged = out;
      } catch (e) { continue; }

      const p = cardParamFromDoc(card);
      const newResult = calcCostCard({ mode: p.mode, lines: merged, auxFen: p.auxFen, lossPct: p.lossPct, batchOutput: p.batchOutput, priceFen: p.priceFen });

      // 🔴 R181j 门禁方验收修正：**未挂牌价 ⇒ 毛利率不可算**，一律回 null（不是 0）。
      //   理由① 与同批 `utils/reconDerive.js` 的既定口径一致（该处明写「priceFen === 0 ⇒ { pct: null, reason: 'no_price' }，不许返回 0」），
      //          同批次内两处对「无价」必须同口径；
      //   理由② 前端 `pages/metrics/impact.js:49-50` 已按 `xx != null ? toFixed(1) : '—'` 写好，后端若恒返 0，该分支即死代码；
      //   理由③ priceFen = 0 时 `calcCostCard` 返回 gross_margin_pct = **0**（实测），`0 < bandFloor` 恒真
      //          ⇒ 会把「还没定价的卡」误标成「已跌破业态参考带下限」并在 `impact.wxml:20` 渲染红字警告。
      //   ⚠️ priceFen = 0 是**合法值**（`saveCostCard/validate.js:116` 只要求「非负」），该状态真实可达 ⇒ 不是理论缺陷。
      const noPrice = !(Number(p.priceFen) > 0);

      // 旧毛利率：库内 gross_margin_pct 有则用；否则用旧行快照算一次（同一份 calcCostCard）
      let oldGross = (card.gross_margin_pct != null && card.gross_margin_pct !== undefined) ? card.gross_margin_pct : null;
      if (oldGross == null) {
        const oldLines = lines.map((l) => ({ quantity: Number(l.quantity) || 0, net_unit_cost: Number(l.net_unit_cost) || 0 }));
        const oldResult = calcCostCard({ mode: p.mode, lines: oldLines, auxFen: p.auxFen, lossPct: p.lossPct, batchOutput: p.batchOutput, priceFen: p.priceFen });
        oldGross = oldResult.gross_margin_pct;
      }

      affected.push({
        card_code: cc,
        name: card.name || '',
        price_fen: card.price_list != null ? card.price_list : 0,
        old_total_cost_fen: card.total_cost != null ? card.total_cost : 0,
        new_total_cost_fen: newResult.unit_cost_fen,
        no_price: noPrice,
        old_gross_margin_pct: noPrice ? null : oldGross,
        new_gross_margin_pct: noPrice ? null : newResult.gross_margin_pct,
        band_floor_pct: bandFloor,
        below_band: !noPrice && newResult.gross_margin_pct < bandFloor,
        // 🔴 R790c：半成品卡要单独标出来 —— 同步它只是第一跳，用到它的成品卡还得再同步一轮。
        //   不标的话老板看到「2 张受影响」就以为处理完了（实际还牵着一串菜）。
        is_semi: card.calc_mode === 2,
      });
    }

    return ok({
      shop_id: shopId,
      material_id: materialId,
      dry_run: true,
      scanned_cards: latestByCode.size,
      affected,
      skipped_readonly: skippedReadonly,
      client_request_id: clientRequestId || '',
    });
  }

  // ===== 幂等预检（契约 §10：syncCostCard = user+shop+幂等）=====
  // 🔒 R73：本函数此前**把 client_request_id 读进变量却从未使用**（死读，纯回显）—— 而第 8 步每次都
  //   INSERT 新版本，天然**非**幂等：重复提交（网络重试 / 双击）会让版本号连跳（1→2→3），
  //   且新增的几版内容完全相同，属脏数据。
  //   命中即返回首次结果、不再落库。空 client_request_id ⇒ 单源返回 null ⇒ 不做约束（守卫已登记在案）。
  const prior = await common.idempotency.findPriorResult(db, shopId, clientRequestId);
  if (prior) return ok(prior);

  // ===== 3. 找该 card_code 的最新版本卡 =====
  // 🔴 R297-⑥（审计 M3-B12）：版本模型取全（`list()` 单页上限 1000 ⇒ 版本多的卡会取漏，
  //   连带把 `nextVersion` 算小、覆盖出重复版本号）。与 getCostCard/index.js:41-44 的 R157 判据同源。
  //   ⚠️ 下一行的明细行查询保持 `list`（唯一键过滤，与 getCostCard/index.js:19 口径一致）。
  const cardsRes = await da.listAll('shop_cost_card', { shop_id: shopId, card_code: cardCode });
  const versions = (cardsRes && cardsRes.data) || [];
  if (versions.length === 0) return fail(ERROR_CODES.RESOURCE_NOT_FOUND, `成本卡 ${cardCode} 不存在或已软删`);
  let latestCard = versions[0];
  for (const c of versions) if ((c.version || 0) > (latestCard.version || 0)) latestCard = c;

  // 🔴 R955：只读（超额）卡拒绝同步 —— 原料改价不波及只读卡（冻结在最后保存版本）
  {
    try {
      const fpR2 = await db.collection('feature_permissions').where({ plan_id: 'plan_free' }).limit(1).get();
      const fpD2 = fpR2 && fpR2.data && fpR2.data[0];
      const lim2 = fpD2 && fpD2.limits;
      if (!lim2 || lim2.cost_card === undefined || lim2.cost_card === null) return fail(ERROR_CODES.SYSTEM_ERROR, '配额配置缺失（plan_id=plan_free）');
      const allR2 = await da.listAll('shop_cost_card', { shop_id: shopId });
      const exp2 = await common.entitlement.loadExpireAt(db, shopId);
      const t2 = Date.now();
      const acc2 = common.cardAccessOf({ cards: (allR2 && allR2.data) || [], expireAt: exp2, paid: common.isPaid(exp2, t2), now: t2, freeLimit: Number(lim2.cost_card) });
      if (common.isCardReadonly(acc2, cardCode)) return fail(ERROR_CODES.CARD_READONLY);
    } catch (e) { return fail(ERROR_CODES.SYSTEM_ERROR, (e && e.message) || '只读判定失败'); }
  }

  // ===== 4. 读该版本的现有明细行（material_id + quantity）=====
  const lineRes = await da.list('shop_cost_card_line', { shop_id: shopId, cost_card_row_id: latestCard._id });
  const existingLines = (lineRes && lineRes.data) || [];
  if (existingLines.length === 0) return fail(ERROR_CODES.INVALID_PARAM, '该成本卡没有明细行，无法同步');

  // ===== 4.5. M3.16 套餐：付费墙 + 按子卡**最新版本**重建（锁版本 → 升到最新）=====
  const isCombo = latestCard.card_type === 3;
  let newLines;
  if (isCombo) {
    // 🔴 A10（2026-11-05 · 规范 v1.1 §1）：**删除独立的 m3_combo 付费墙**。
    //   理由：套餐本身就是一张 `shop_cost_card`（card_type=3），保存时已经统一走
    //   `saveCostCard` 第 8.5 步的成本卡配额（按 card_code 去重计数，免费 5 张 / 付费按套餐表）。
    //   再叠一道「套餐专属」付费 = 同一张卡收两次钱，且用户必然问
    //   「我买了成本卡，为什么建不了套餐」—— 两套 SKU、三套判定，是最难向老板解释的结构。
    //   ⚠️ 不在这里补配额判断：配额只允许有**一个**判定点（saveCostCard 8.5），此处再判一遍就是第二份真相源。
    const comboSubCards = [];
    for (const ln of existingLines) {
      if (ln.line_type !== 2 || !ln.sub_card_ref) continue;
      const subRes = await da.list('shop_cost_card', { shop_id: shopId, card_code: ln.sub_card_ref });
      const subVers = (subRes && subRes.data) || [];
      let sub = null;
      for (const c of subVers) if ((c.version || 0) > (sub ? (sub.version || 0) : -1)) sub = c;
      const verdict = judgeComboRef(ln, sub);
      if (!verdict.ok) {
        return fail(ERROR_CODES[verdict.code] || verdict.code,
          verdict.code === 'COMBO_NEST_NOT_ALLOWED' ? '套餐里不能引用另一个套餐' : '引用的菜品版本已失效，请重新选择');
      }
      comboSubCards.push({
        card_code: sub.card_code,
        name: sub.name,
        unit_cost_fen: sub.total_cost || 0,   // 子卡**最新版本**成本（分）
        quantity: ln.quantity,
        version: sub.version,
      });
    }
    if (comboSubCards.length === 0) return fail(ERROR_CODES.INVALID_PARAM, '套餐没有子卡行，无法同步');
    // 入参变换：子卡最新成本(分) × 100 → 万分 net_unit_cost，喂同一个 calcCostCard
    newLines = buildComboLines(comboSubCards);
  }

  // ===== 5. 读这些原料的**当前**净料单位成本快照 =====
  const materialsById = new Map();
  if (!isCombo) {
    for (const ln of existingLines) {
      if (!ln.material_id || materialsById.has(String(ln.material_id))) continue;
      const mat = await da.get('shop_material', String(ln.material_id));
      // 🔴 R835：这是**正式写路径**（dry_run 那条在 :96 早有比对，这条漏了）。
      //   da.get 不注入 shop_id ⇒ 别店原料会被当成本店原料读进快照，既污染成本又泄露他店价格。
      //   跨店一律按「不存在」处理（与上面同语义），不回显"存在但不是你的"，避免探测。
      if (!mat || String(mat.shop_id || '') !== String(shopId || '')) {
        return fail(ERROR_CODES.RESOURCE_NOT_FOUND, `原料 ${ln.material_id} 不存在或已软删，无法同步`);
      }
      materialsById.set(String(ln.material_id), mat);
    }
  }

  // ===== 6. 用最新价重建快照明细 + 重算成本 =====
  // M3.3（批次 P0）：input_type=1 行走 rebuildSnapshotLines（取原料**最新**价重算）；
  //   input_type=2 临时手工行**原样保留快照**（不随原料价变、不查档案）。
  //   ⚠️ 不改 rebuildSnapshotLines 具名函数，仅在 Controller 层分流合并。
  //   M3.16：套餐已在 4.5 走 buildComboLines 重建（跳过原料分支）。
  if (!isCombo) {
    let newLinesTmp;
    try {
      newLinesTmp = rebuildSnapshotLines(existingLines.filter((l) => l.input_type !== 2), materialsById);
    } catch (e) {
      return fail(e.code || ERROR_CODES.SYSTEM_ERROR, e.message);
    }
    // 手工行原样快照（material_id 空、保留原 net_unit_cost）
    // 🔴 R786（交叉审计）：字段集必须与 saveCostCard/index.js 的手工行快照**逐字段对齐**。
    //   改前这里只搬 9 个字段，比保存路径少 5 个 ⇒ 点一次「同步」就静默降级：
    //     · line_kind 回落 'main' ⇒ 规格缩放把「调料/耗材不减半」按主料系数缩
    //       ⇒ 半份成本少算（实测 3.50 元 → 2.75 元）、半份毛利率虚高 1.97pp。这是**真错账**。
    //     · price_unit / manual_price_fen / manual_yield 丢 ⇒ 二次打开回显回落「0.00x 元/克」
    //       ⇒ R639/R640 三层修复被同步路径打回原形。
    //     · group_name 丢 ⇒ 分组折叠全并进一组。
    //   ⚠️ 别只改这里：落库那段（第 10 步 insert）原来也没有 price_unit / manual_* 三列，
    //     「快照改对了、落库不写」＝白改（R640b 的教训：判据必须盯每一层接缝）。
    //   守卫：tools/check_card_unit_roundtrip.js 的 S 组按**源码结构**比对两条路径的字段集。
    const manualLines = existingLines.filter((l) => l.input_type === 2).map((l) => ({
      material_id: '',
      material_name: l.material_name || '',
      quantity: l.quantity || 0,
      net_unit_cost: l.net_unit_cost || 0,
      input_type: 2,
      // 任务1（S0）：手工行无原料可查，5 字段按缺省值；yield_rate 有真值（S0 后保存的）就存真值
      brand_spec: l.brand_spec || '',
      purchase_unit: l.purchase_unit || '',
      purchase_price: l.purchase_price || 0,
      convert_factor: l.convert_factor || 0,
      yield_rate: l.yield_rate || 0,
      // M3.14（R150）：组件分类 + 分组名（引擎不算成本，但 specDerive 靠它决定缩放系数）
      line_kind: l.line_kind || '',
      line_kind_source: l.line_kind_source || '',
      base_unit: l.base_unit || '',
      group_name: l.group_name || '',
      // R639/R640：老板填的原单位口径（只供回显还原，引擎不读）
      price_unit: l.price_unit || '',
      manual_price_fen: l.manual_price_fen || 0,
      manual_yield: l.manual_yield || 0,
    }));
    const mergedNewLines = [];
    let archiveCursor = 0;
    for (const ln of existingLines) {
      if (ln.input_type === 2) {
        mergedNewLines.push(manualLines.shift());
      } else {
        mergedNewLines.push(Object.assign({}, newLinesTmp[archiveCursor++], { input_type: 1 }));
      }
    }
    newLines = mergedNewLines;
  }
  const p = cardParamFromDoc(latestCard);
  if (isCombo) p.mode = 'A';   // 套餐固定按份聚合
  let result;
  try {
    result = calcCostCard({
      mode: p.mode,
      lines: newLines,
      auxFen: p.auxFen,
      lossPct: p.lossPct,
      batchOutput: p.batchOutput,
      priceFen: p.priceFen,
    });
  } catch (e) {
    // R81：引擎对非法 mode 抛 INVALID_PARAM（透传为响亮失败），其余按系统错误兜底
    if (e && e.code) return fail(e.code, e.msg || e.message);
    return fail(ERROR_CODES.SYSTEM_ERROR, (e && e.message) || '成本计算失败');
  }

  // ===== 6.5 内容级幂等（#21，2026-10-31）=====
  // 为什么放在这里：`result` 已算完（成本是「内容是否相同」的权威判据），但**还没 INSERT**。
  //   与 §2 的幂等键是两道不同的闸：
  //     ① 幂等键（client_request_id）挡「同一次请求被重投」；
  //     ② 本闸挡「不同请求、同一内容」——旧版客户端 / 越权直调 / 脚本点两次，键都不一样，
  //        但内容完全一样 ⇒ 原先会连建两个版本（版本号连跳、数据重复）。
  //   ⇒ 内容相同就**不落库**，直接把现有版本回给前端（带 `unchanged` 标记，让老板看见"没白点"）。
  if (syncContentEqual(latestCard, existingLines, newLines, result)) {
    const unchangedOut = {
      shop_id: shopId,
      card_code: cardCode,
      new_version: latestCard.version || 0,
      old_version: latestCard.version || 0,
      unchanged: true,                      // 🔴 前端据此提示「与现有版本一致，未新建版本」
      total_cost_fen: result.unit_cost_fen,
      material_total_fen: result.material_total_fen,
      gross_profit_fen: result.gross_profit_fen,
      gross_margin_pct: result.gross_margin_pct,
      reverse_price_fen: result.reverse_price_fen,
      lines: existingLines.map((l) => ({
        material_id: l.material_id,
        net_unit_cost: l.net_unit_cost,
        line_net_cost_fen: l.line_net_cost != null ? l.line_net_cost : 0,
      })),
      virtual_material_id: null,             // 没有新版本 ⇒ 虚拟原料也无需回写
      client_request_id: clientRequestId || '',
    };
    // 幂等登记照写（同一 client_request_id 重试时直接回这条，不重复算）
    if (clientRequestId) {
      try {
        await common.audit.writeAudit(db, {
          action: 'SYNC_COST_CARD',
          operator_type: 'user',
          operator_id: userId,
          shop_id: shopId,
          after_data: unchangedOut,
          idempotency_key: common.idempotency.shopKey(shopId, clientRequestId),
        });
      } catch (e) { /* 审计失败不阻断主流程 */ }
    }
    return ok(unchangedOut);
  }

  // ===== 7. 计算新版本号（该 card_code 最大版本 + 1）=====
  let nextVersion = 1;
  for (const c of versions) if ((c.version || 0) >= nextVersion) nextVersion = (c.version || 0) + 1;

  const now = nowUtc();
  // 🔴 R786：与 saveCostCard 同口径记下成本可信度（同步后原料价变了，可信度可能由假变真）
  const syncTrustMissing = [];
  if (newLines.length === 0) syncTrustMissing.push('明细行');
  else if (!newLines.some((l) => (Number(l.quantity) || 0) > 0 && (Number(l.net_unit_cost) || 0) > 0)) syncTrustMissing.push('有效用量/成本');

  const cardDoc = {
    card_code: cardCode,
    cost_untrusted: syncTrustMissing.length > 0,
    cost_missing: syncTrustMissing,
    version: nextVersion,
    shop_id: shopId,
    name: latestCard.name || '',
    category: latestCard.category || '',
    tags: latestCard.tags || '',
    // M3.16（批次 C）：卡片类型随版本透传（套餐同步后仍是套餐）。
    card_type: latestCard.card_type === 3 ? 3 : 1,
    calc_mode: latestCard.calc_mode === 2 ? 2 : 1,
    batch_output: latestCard.calc_mode === 2 ? p.batchOutput : null,
    batch_unit: latestCard.calc_mode === 2 ? (latestCard.batch_unit || '份') : null,
    loss_rate: p.lossPct,
    aux_cost: p.auxFen,
    price_list: p.priceFen,
    // 🔴 R297-⑥（审计 M3-B4）：活动特价与多规格**必须随版本透传**（与上面 card_type 同一类）。
    //   原先 cardDoc 不带这两项 ⇒ 点一次「同步至原料最新价格」，卡上的活动特价与规格定义就**永久消失**
    //   （版本模型只 INSERT、最新版本即全部真相）。而 saveCostCard 是落的
    //   （saveCostCard/index.js:343 `price_promo` / :355 `specs_json`）⇒ 同族两条写路径口径不一致。
    //   ⚠️ 丢的是"定义"不是"成本" ⇒ 成本曲线/毛利率看着照旧正常，属**纯静默丢失**。
    price_promo: latestCard.price_promo || 0,
    specs_json: latestCard.specs_json || '',
    total_cost: result.unit_cost_fen,   // 整数分
    material_total_fen: result.material_total_fen,
    gross_profit_fen: result.gross_profit_fen,
    gross_margin_pct: result.gross_margin_pct,
    reverse_price_fen: result.reverse_price_fen,
    parent_card_id: latestCard.id || '',
    created_by: userId,
    client_request_id: clientRequestId || '',
  };

  // ===== 8. 只 INSERT 新版本 + 明细行 =====
  const insert = await da.insert('shop_cost_card', cardDoc);
  const cardRowId = insert && insert._id;
  const lineRows = [];
  if (cardRowId) {
    for (let i = 0; i < result.lines.length; i++) {
      const ln = newLines[i];
      await da.insert('shop_cost_card_line', {
        cost_card_row_id: cardRowId,
        card_code: cardCode,
        card_version: nextVersion,
        shop_id: shopId,
        material_id: ln.material_id,
        material_name: ln.material_name,
        quantity: ln.quantity,
        net_unit_cost: ln.net_unit_cost,   // 快照：原料最新净料单位成本
        // 🔴 H2（2026-10-27 审计）：与 saveCostCard/index.js 的明细 insert 字段集保持一致。
        //   漏这两列 ⇒ sync 重建的 line_kind 落不了库，规格缩放照旧失效。
        // 🔴 R786：H2 当时只对齐了 line_kind/group_name，**price_unit / manual_price_fen / manual_yield 三列仍缺**
        //   ⇒ 同步后手工行的原单位口径落不了库 ⇒ 二次打开回落克价。字段集守卫见 S 组。
        line_kind: ln.line_kind || '',
        line_kind_source: ln.line_kind_source || '',
        base_unit: ln.base_unit || '',
        group_name: ln.group_name || '',
        price_unit: ln.price_unit || '',
        manual_price_fen: ln.manual_price_fen || 0,
        manual_yield: ln.manual_yield || 0,
        // 任务1（S0）：快照补 5 字段
        brand_spec: ln.brand_spec || '',
        purchase_unit: ln.purchase_unit || '',
        purchase_price: ln.purchase_price || 0,
        convert_factor: ln.convert_factor || 0,
        yield_rate: ln.yield_rate || 0,
        line_net_cost: result.lines[i].line_net_cost_fen,
        input_type: ln.input_type || 1,    // M3.3：按行真实值（1=档案 / 2=临时手工）
        // M3.16（批次 C）：套餐子卡行（line_type=2）—— sub_card_ref + sub_version（同步后升到子卡最新版本）。
        line_type: ln.line_type || 1,
        sub_card_ref: ln.sub_card_ref || '',
        sub_version: ln.sub_version || 0,
        sort_order: i + 1,
      });
      lineRows.push({ material_id: ln.material_id, net_unit_cost: ln.net_unit_cost, line_net_cost_fen: result.lines[i].line_net_cost_fen });
    }
  }

  // ===== 9. 模式 B：同步虚拟半成品原料的"每份成本" =====
  let virtualMaterialId = null;
  if (latestCard.calc_mode === 2) {
    const virtRes = await da.list('shop_material', { shop_id: shopId, is_virtual: true });
    const vm = ((virtRes && virtRes.data) || []).find((x) => String(x.parent_card_id) === String(cardCode)) || null;
    // 🔴 R926z：同 saveCostCard — 按 batch_unit 更新虚拟原料真实单位与精度字段（两处同源，勿漂移）
    const vmFields = virtualMaterialFields(result.batch_total_fen, result.unit_cost_fen, p.batchOutput, latestCard.batch_unit);
    if (vm) {
      // 🔴 round116 同族修复：同 saveCostCard —— `_id` 优先（原写法真云静默 0 行）。
      await db.collection('shop_material').doc(vm._id || vm.id || vm.material_id).update({
        data: Object.assign({}, vmFields, { updated_at: now }),
      });
      virtualMaterialId = String(vm.material_id || vm.id);
    }
    // 若尚无虚拟（理论上已有），不新建——保持与 saveCostCard 一致即可
  }

  // 🔴 R784：同步**半成品**后，引用它虚拟原料的成品卡**不会跟着变**（快照隔离）。
  //   改前一个字都不提示 ⇒ 老板同步完红油，以为那 10 道菜也更新了，实际全是旧成本。
  //   这里只**报出依赖**（返回 dependent_cards），绝不自动级联改卡 —— 与 M3.19
  //   「影响面页只展示、绝不一键改卡」同一条纪律：一次悄悄改 10 张卡比不改更危险。
  let dependentCards = [];
  if (virtualMaterialId) {
    try {
      // ⚠️ 选卡规则已收到 service.js::pickDependentCards（纯函数、可单测、与 saveCostCard 同字副本）——
      //   原来这段选卡逻辑**内联在 Controller 里**，同一套规则在 save 与 sync 各写一遍 ⇒ 迟早漂移。
      const allRes = await da.listAll('shop_cost_card', { shop_id: shopId });
      const lineRes = await da.listAll('shop_cost_card_line', { shop_id: shopId, material_id: virtualMaterialId });
      dependentCards = pickDependentCards((allRes && allRes.data) || [], (lineRes && lineRes.data) || [], virtualMaterialId, cardCode);
    } catch (e) {
      // fail-soft：依赖查不到不能把同步本身搞失败（同步已经成功落库了）
      dependentCards = [];
    }
  }

  const out = {
    shop_id: shopId,
    card_code: cardCode,
    dependent_cards: dependentCards,
    new_version: nextVersion,
    old_version: latestCard.version || (nextVersion - 1),
    total_cost_fen: result.unit_cost_fen,
    material_total_fen: result.material_total_fen,
    gross_profit_fen: result.gross_profit_fen,
    gross_margin_pct: result.gross_margin_pct,
    reverse_price_fen: result.reverse_price_fen,
    lines: lineRows,
    virtual_material_id: virtualMaterialId,
    client_request_id: clientRequestId || '',
  };

  // ===== 10. 幂等登记（键与上面查重键**同源**，一律走单源 shopKey）=====
  if (clientRequestId) {
    try {
      await common.audit.writeAudit(db, {
        action: 'SYNC_COST_CARD',
        operator_type: 'user',
        operator_id: userId,
        shop_id: shopId,
        after_data: out,
        idempotency_key: common.idempotency.shopKey(shopId, clientRequestId),
      });
    } catch (e) { /* 审计失败不阻断主流程 */ }
  }

  return ok(out);
};