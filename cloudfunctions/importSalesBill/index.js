// cloudfunctions/importSalesBill/index.js —— 批次 F 阶段① 账单导入 + 批次 G 堂食菜品销量导入（Controller · 写 external_sales_daily）
//
// 流程：鉴权 → 校验 → cloud.downloadFile 取文件 → xlsx 转矩阵 → 分流（堂食菜品表 / 外卖账单）
//       → 解析 → 甲级门禁 gradeGate → confirm=false 返回预览（不落库）→ confirm=true 甲级通过才落库。
// 🔴 堂食菜品表（批次 G §2.2）落库口径：
//    _id = 'SALE_<shop_id>_<platform>_<biz_date>_<seq>'（确定性 ⇒ 幂等，同表重导覆盖同文档）；
//    external_ref_id = 'DISH:<platform>:<biz_date>:<dish_key>'（🔴 必含 dish_key 段，见 §5.1 ——
//      否则唯一索引 (shop_id, biz_date, external_ref_id) 会让同平台同天所有菜共用同一三元组 ⇒ 只落得下 1 条）；
//    amount = 菜品收入(元) 转分整数（实际收入口径，不用毛销售额）；qty = Math.round 整数；platform='pos'。
// 🔴 外卖账单（批次 F）口径不变：_id='BILL_...'、external_ref_id='BILL:...'、dish_key=''。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');                 // 扁平派生副本（sync_common 生成）
// 🔴 R641（本仓最贵的一类错误）：频控器必须**在 common 的 require 之后**创建。
//   上一版把它插在 `const db = cloud.database()` 紧跟的下一行 —— 那时 `common` 还在 TDZ，
//   模块加载直接抛 `Cannot access 'common' before initialization` ⇒ **整个云函数起不来**
//   （导入 / 诊断 / 导出三个功能全部不可用，而静态判据只看'有没有声明'，看不出来）。
//   同时仍须是**模块级单例**：写在 exports.main 里等于每次调用新建，频控无效。
const rlCheck = common.rateLimit.makeDbRateLimiter(db);
const { resolveAuth, assertShopOwner } = common;
const { ERROR_CODES, ok, fail } = common;
const { nowUtc } = common.utilTime;
const {
  bufferToMatrix, detectPlatform, guessHeader, parseBillMatrix, checkGradeA, SALES_SCHEMA,
  pickSheet,   // R245：🔴 京东表名不固定 ⇒ 判定 sheet 是否存在必须按签名找，不能硬编码表名
  detectPlatformInRows, detectPlatformInMatrix,   // R250：平台自动判定逐行试签名（京东订单级两级表头）
  PLATFORM_AMBIGUOUS,   // R253：多平台同时命中哨兵 —— 🔴 必须 import，truthy 陷阱见 :73 附近
  DISH_SHAPES, detectDishMatrix, parseDishSales, parseDishSalesC, parseDishSalesD, dishRefId, saleDocId,
  BILL_IMPORT_ENABLED,   // R259：账单导入开关（只作用账单，形态 A/B/C 不受影响）
  detectDupImport,       // R271：跨平台重复导入检测（纯函数，零 IO ⇒ 守卫/探针可直测）
  rangesOverlap,         // R883：区间重叠判定（覆盖提示用）
  diagnoseColumns,       // R286：认不出表形态时「缺哪几列」诊断（走 ok 通道，见 :111 附近说明）
} = require('./service');
const { validateInput } = require('./validate');
const { parse: parseDSI1, groupByPlatformDate: parseDSI1Groups } = require('./dsi1');   // R584：DSI-1 标准格式解析与分组
// R616：老板自制《营收日报表》（日期×班次×渠道）的解析器。
//   🔴 就近放在本函数目录 —— 不进 cloudfunctions/common（那份会被 sync_common 分发到
//   全部 56 个云函数，每个多一个 cx_*.js，而只有本函数用得到）；也不进小程序包（utils/ 会打包）。
//   ⚠️ 注释里**绝对不要**写出「斜杠+星号」连在一起的写法（含 `common/` 后面紧跟星号的 markdown 粗体），
//   否则会被 `stripComments` 当成块注释开头、把中间大段代码吞掉 —— 本轮真踩过，
//   表现是幂等/pubic-surface/账单解析三个守卫同时红，且报的位置数字全都对不上。
const RevenueDaily = require('./revenueDailyParse');
// R619：营收日报表的落库/读取（只碰 revenue_batch 这一张新表，M1 一行不动）
const RevenueStore = require('./revenueStore');

// ===== R271：跨平台重复导入检测（查库版）=====
// 为什么要单独一层：detectDupImport 是**零 IO 纯函数**（可直测），IO 全隔离在本函数内。
// ⚠️ 走 `da.listAll`（与读侧 getDishReview 同一入口），不自己拼 where —— 分页/软删/上限口径同源。
// 🔴 只在**已选平台**时调用：未选平台（预览首帧）无法判断"跟谁重复"，返回 null（不是"没重复"）。
async function detectDupFromDb(shopId, platform, groups) {
  const da = common.dataAdapter.makeAdapter(db);
  // 🔴 只查**本次涉及的日期**：全店全量 listAll 在行数多时可达数秒，而本检测每批都要跑一次。
  //   日期集合来自表内 biz_date（不是今天），跨月导入也不会漏。
  const dates = [];
  (groups || []).forEach((g) => { if (g.bizDate && dates.indexOf(g.bizDate) < 0) dates.push(g.bizDate); });
  const where = { shop_id: shopId };
  if (dates.length) where.biz_date = db.command.in(dates);
  const res = await da.listAll('external_sales_daily', where);
  const existing = (res && res.data) || [];
  const incoming = [];
  (groups || []).forEach((g) => {
    (g.rows || []).forEach((r) => {
      incoming.push({ biz_date: g.bizDate, dish_key: r.dishKey, qty: r.qty, amountFen: r.amountFen });
    });
  });
  return detectDupImport(existing, incoming, platform);
}

// ===== R883：导入前体检（覆盖概览 + 菜名匹配）=====
// 两件事都在**预览期**做——老板点「确认导入」之前就该知道：
//   ① 库里已有同渠道数据，本次会不会覆盖（而不是导完才发现翻倍）；
//   ② 这次导入的菜名，有几道在成本卡里找得到（找不到的进了四象限也没毛利，等于白导）。
// ⚠️ 都走 `da.listAll`（与读侧 getDishReview 同一入口），分页/软删/上限口径同源。

// 🔴 R985：云函数默认 20s 超时；265 行美团汇总表逐行串行 set() 实测超时
//   （FUNCTIONS_INVOCATION_FAILED -501000，预览成功但确认失败）。
//   改为限流并发（16 路）：_id 确定性，各文档独立，并发写/软删结果等价且从 ~20s 降到 ~1~2s。
async function poolMap(items, limit, worker) {
  const out = new Array(items.length);
  let idx = 0;
  const n = Math.min(limit || 16, items.length);
  await Promise.all(Array.from({ length: n }, async () => {
    while (idx < items.length) {
      const i = idx++;
      try { out[i] = await worker(items[i], i); }
      catch (e) { out[i] = { __error: e }; }
    }
  }));
  return out;
}

// ① 已有数据概览：同店同渠道、与本次区间**重叠**的旧行 → 汇总给老板看
//   🔴 R984（李老师 2026-12-27「循环往复导表别混」）：新增 kind（表类型）——
//     summary = 汇总表（堂食《菜品销售统计》或老板自己整理的无日期汇总表；一行代表一段）
//     daily   = 逐日表（外卖/通用《商品销量》，一行代表某一天）
//   同名平台下两类表**是不同来源**：堂食汇总 + 外卖逐日应当同时计入四象限，不能互相覆盖。
//   只有**同类型**旧数据才会被这次导入替换（rule：kind 相同、或存量老数据没有 kind 字段 ⇒ 同类，保证升级后能清掉老数据）。
//   partial：旧数据的时段超出这次导入的范围（旧 9/1–9/30，新 9/15–9/30）⇒ 整段替换会丢掉范围外的日子，必须如实提醒。
//   otherRows：同期还有另一类表的数据（会同时计入、不替换）⇒ 说给老板听，避免"怎么变多了/少了"的误会。
function kindMatches(rowKind, kind) {
  const rk = (rowKind == null ? '' : String(rowKind)).trim();
  const k = (kind == null ? '' : String(kind)).trim();
  if (!k) return true;
  return !rk || rk === k;
}
async function fetchExistingRange(shopId, platform, from, to, kind) {
  const da = common.dataAdapter.makeAdapter(db);
  const res = await da.listAll('external_sales_daily', { shop_id: shopId });
  const rows = (res && res.data) || [];
  const hits = [];
  let otherRows = 0, otherFrom = '', otherTo = '';
  for (const r of rows) {
    const p = (r.platform == null ? '' : String(r.platform)).trim();
    if (p !== platform) continue;
    // 一行可能是「区间汇总」（period_from/to 跨多天）也可能是逐日行，两种都要按区间判重叠
    const rf = (r.period_from || r.biz_date || '');
    const rt = (r.period_to || r.biz_date || '');
    if (!rangesOverlap(rf, rt, from, to)) continue;
    if (!kindMatches(r.kind, kind)) {
      otherRows++;
      if (rf && (!otherFrom || rf < otherFrom)) otherFrom = rf;
      if (rt && (!otherTo || rt > otherTo)) otherTo = rt;
      continue;
    }
    hits.push(r);
  }
  if (!hits.length && !otherRows) return null;
  let qty = 0, amountFen = 0;
  let minD = '', maxD = '';
  let partial = false;
  for (const r of hits) {
    qty += (Number(r.qty) || 0);
    amountFen += (Number(r.amount) || 0);
    const f = (r.period_from || r.biz_date || '');
    const t2 = (r.period_to || r.biz_date || '');
    if (f && (!minD || f < minD)) minD = f;
    if (t2 && (!maxD || t2 > maxD)) maxD = t2;
    // 旧区间比这次宽 ⇒ 整段替换会连带丢掉范围外的日子（区间汇总行无法只删一半）
    if (f && t2 && f < from) partial = true;
    if (f && t2 && t2 > to) partial = true;
  }
  return {
    rows: hits.length, qty: qty, amountFen: amountFen, from: minD, to: maxD,
    partial: partial,
    otherRows: otherRows, otherFrom: otherFrom, otherTo: otherTo,
  };
}

// ② 菜名匹配体检：本次要导入的菜，有几道能在成本卡里找到
//   🔴 R917：口径**必须与读侧完全同源** —— 原实现自己内联了一份「只读 c.name」的索引，
//   而 getDishReview 自 R913q 起读 `aliases` ⇒ 两个界面对同一份数据说法不一致：
//   预览卡说「3 行没卡」，导入后分析页却把这 3 道算出来了（老板会以为预览在骗他）。
//   现在两侧都走单源 common/dishCardIndex.js（含别名 + 重名先到先得）。
//   ⚠️ 仍只报「找不找得到」，不做模糊猜测 —— 模糊猜错比不猜更坏（会把宫保鸡丁盖饭算成宫保鸡丁）。
//     疑似匹配（suggest）是分析页的事，预览卡不越权给建议。
async function checkCardMatch(shopId, dishKeys) {
  const da = common.dataAdapter.makeAdapter(db);
  let cards = [];
  try {
    const res = await da.listAll('shop_cost_card', { shop_id: shopId });
    cards = (res && res.data) || [];
  } catch (e) { cards = []; }
  const idx = common.buildDishCardIndex(cards);
  const total = (dishKeys || []).length;
  if (!total) {
    return { total: 0, matched: 0, missing: [], noCard: idx.latestByCode.size === 0, aliasCount: idx.aliasCount, dupNames: idx.dupNames, ambiguous: [] };
  }
  const missing = [];
  let matched = 0;
  // 🔴 R921（三司会诊两家共同要求「点名确认」）：把「一个菜名能匹配到多张卡」的菜收集起来。
  //   为什么必须报：老板看到毛利算错了，第一反应是"我成本卡填错了"，而不是"系统选错了卡"。
  //   两家一致要求：套餐卡与单品卡同名、或多张卡都能匹配时，**点名让老板确认**，不静默采用。
  //   ⚠️ 按**唯一菜名**聚合（不是按原始行）：一个菜一个月几十行，逐行报会把预览刷爆（豆包指出）。
  const ambiguousMap = new Map();
  for (const k of dishKeys) {
    const r = common.matchDishName(idx, k);
    if (r.matched) matched += 1;
    else {
      const nk = common.dishKey.normalizeDishName(k);
      if (nk) missing.push(nk);
    }
    if (r.ambiguous) {
      const nk = common.dishKey.normalizeDishName(k);
      if (nk && !ambiguousMap.has(nk)) {
        ambiguousMap.set(nk, {
          name: nk,
          candidates: r.candidates,
          // 是否含套餐卡：套餐成本是**整套成本**，与单品同名时最危险（会静默算低毛利）
          hasCombo: r.candidates.some((c) => c.card_type === 3),
        });
      }
    }
  }
  return {
    total: total, matched: matched, missing: missing.slice(0, 20),
    noCard: idx.latestByCode.size === 0,
    // 让预览卡能如实说「其中 N 个是靠别名对上的」+「有 M 组重名，销量只算到其中一张」
    aliasCount: idx.aliasCount,
    dupNames: idx.dupNames.slice(0, 10),
    // R921：多候选（需老板确认）的菜，按唯一菜名去重，最多 10 条
    ambiguous: Array.from(ambiguousMap.values()).slice(0, 10),
    ambiguousCount: ambiguousMap.size,
  };
}

exports.main = async (event) => {
  const ctx = cloud.getWXContext();

  // ===== 1. 鉴权中间件（批次 0）=====
  const auth = await resolveAuth(ctx, db);
  if (auth.error) return fail(auth.error);
  const userId = auth.user.id;
  // R634：重资源接口单独收紧（确认导入 3/分+20/天）。位置在鉴权之后、干活之前 ——
  //   非法请求由鉴权当场拒绝、不占额度；走到这里的都是真会耗资源的。
  // 🔴 R988a：预览（confirm=false）与改时段重预览**不写业务库**，此前与确认共用 import
  //   3/分+20/天 ⇒ 老板反复选表/换时段就撞「操作太频繁」，一天额度被预览耗光甚至无法真正导入。
  //   拆成独立宽松档 import_preview（20/分+120/天），确认仍守 import 3/分+20/天。
  let _rl;
  if (event && event.confirm === true) {
    _rl = await rlCheck(userId, 'import');
  } else {
    _rl = await rlCheck(userId, 'import_preview');
  }
  if (_rl.limited) return fail(_rl.code);

  const shopId = event && event.shop_id;
  const owner = await assertShopOwner(db, shopId, userId);
  if (owner.error) return fail(owner.error, owner.msg);

  // ===== 1c. R620 手填汇总分支：老板不会 Excel，就别逼他导表 =====
  // 🔴 关键设计：手填**不另写一套算法**，而是把表单拼成「一行营收日报表」再走同一个
  //    parseRevenueDaily ⇒ 口径与 Excel 链路逐字一致，将来改口径两边同时改，不会分叉。
  //    （豆包批评里最狠的一条就是"明细一套算法、汇总另一套"，这里从结构上堵掉。）
  if (event && event.action === 'revenue_save_manual') {
    const input = event.input || event;
    const month = String(input.month || '').trim();
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return fail(ERROR_CODES.INVALID_PARAM, '请先选是哪个月（格式 YYYY-MM）');
    }
    const typed = input.fields || {};
    // 🔴 R621 分次填合并：老板这个月想起一个数就补一个。
    //   若本月已有**手填**批次，以它为底合并 —— 不能因为第二次只填了外卖就把上次的现金抹掉。
    //   （这条不是锦上添花：填表能力弱的人几乎不可能一次填全，会分好几次。）
    const prev = await RevenueStore.getActive({ db, userId, shopId, month });
    const prevManual = (prev && prev.source === 'manual' && prev.manual_fields) ? prev.manual_fields : null;
    const fields = prevManual ? RevenueDaily.mergeFields(prevManual, typed) : typed;
    const addedCount = Object.keys(typed).filter((k) => Number(typed[k]) > 0).length;
    const keptCount = prevManual
      ? Object.keys(fields).filter((k) => !(k in typed) && Number(fields[k]) > 0).length
      : 0;
    const built = RevenueDaily.manualToRows(fields, month);
    if (!built.filled) {
      return fail(ERROR_CODES.INVALID_PARAM, '一个数都没填，先填至少一项再保存');
    }
    const lastDom = RevenueDaily.lastDayOfMonth(month).slice(8);
    const parsed = RevenueDaily.parseRevenueDaily(built.rows);
    if (!parsed.ok || parsed.isEmpty) {
      return fail(ERROR_CODES.INVALID_PARAM, '这组数没算出来，检查一下有没有填了但格式不对的项');
    }
    // 🔴 手填没有日明细、也没有"表里营业收入"可对账 ⇒ 这两处必须显式标成未知，
    //   不能让它显示成"整月 30 天齐全"或"对账零差异"（那是假的好消息）。
    parsed.coverage = {
      ok: false, month, firstDate: month + '-01', lastDate: month + '-' + lastDom,
      dayCount: 0, monthDays: Number(lastDom), missingDates: [], missingCount: 0,
      tailMissingDates: [], tailMissingCount: 0, partial: false, complete: false,
      manual: true,
      note: '这组数是你手填的整月汇总，没有每天明细',
    };
    parsed.cashInflow.pass = null;         // 手填没有"表里营业收入"可比，pass 未知
    parsed.cashInflow.checkedShifts = 0;
    parsed.source = 'manual';
    // 哪些主要渠道还空着（老板不用懂术语，但要知道自己漏了什么）
    const CORE_KEYS = ['cash', 'scan', 'waimaiMeituan', 'waimaiJd', 'waimaiTaobao',
      'grouponMeituan', 'grouponDouyin'];
    const missingChannels = CORE_KEYS.filter((k) => !(Number(fields[k]) > 0));

    const c = await RevenueStore.commit({
      db,
      userId,
      shopId,
      // 幂等键由**合并后的 fields** 生成（纯函数 manualKey）：同样的数再存一次 ⇒ duplicate
      fileMd5: RevenueDaily.manualKey(shopId, month, fields),
      fileName: '手填汇总 ' + month,
      fileSize: 0,
      source: 'manual',
      manualFields: fields,          // 存原值：下个月给老板当参考，也支持"想起来再补"
      result: parsed,
      confirm: input.confirm === true,
    });
    if (!c.ok) return fail(ERROR_CODES.INVALID_PARAM, '这组数存不下来，稍后再试');
    if (c.mode === 'need_confirm') {
      return ok({
        revenue_manual: parsed, need_confirm: true, diff: c.diff,
        hint: '这个月已经有数据了，换成手填的这份会让总额变化，确认后才覆盖（旧版本保留可查）。',
      });
    }
    return ok({
      revenue_manual: parsed,
      missingChannels,
      merged: { added: addedCount, kept: keptCount, totalKeys: Object.keys(fields).length },
      stored: { mode: c.mode, batch_id: c.batch_id, diff: c.diff },
    });
  }
  // ===== 1b. R619 读库分支：进页面直接看上次导的，不用重传 =====
  // 🔴 必须放在「校验 fileID / 下载文件」**之前** —— 读库没有文件，走后面的流程会因为缺 fileID 直接失败。
  if (event && event.action === 'revenue_get') {
    const month = String(event.month || '').trim();
    // month 可留空 ⇒ 取该店最近一次导入的（页面一进来就得有东西看，不能让老板先选月）
    if (month && !/^\d{4}-\d{2}$/.test(month)) {
      return fail(ERROR_CODES.INVALID_PARAM, 'month 格式应为 YYYY-MM（或留空取最近一次）');
    }
    const got = await RevenueStore.getActive({ db, userId, shopId, month });
    if (!got) return ok({ revenue_stored: null, month });
    // 与上传分支**同一形状**：前端 buildView 不用改两套
    const rd = got.result || {};
    return ok({
      revenue_stored: {
        batch_id: got.batch_id,
        month: got.month,
        file_name: got.file_name,
        source: got.source,
        manual_fields: got.manual_fields || null,
        created_at: got.created_at,
        caliber_version: got.caliber_version,
        coverage: got.coverage,
        revenueM1: rd.revenueM1,
        cashInflow: rd.cashInflow,
        bridge: rd.bridge,
        channelYuan: rd.channelYuan,
        days: rd.days,
        shiftCount: rd.shiftCount,
        unclassified: rd.unclassified,
      },
      from_store: true,
    });
  }

  // ===== 2. 校验 =====
  const v = validateInput(event);
  if (v.error) return fail(v.error, v.msg);
  const clientRequestId = v.input.client_request_id;

  // ===== 2b. R854：fileID 归属校验 =====
  //   cloudPath 形如 `sales_bills/<shop_id>/<ts>_<name>`（R854 前端起改）。
  //   老历史 fileID 没有 shop 段 ⇒ 放行（兼容存量），但新格式必须匹配当前店，
  //   否则同一个 openid 切店后能拿 A 店的文件写进 B 店（真桩已复现）。
  const fid = String(v.fileID || '');
  const seg = fid.match(/sales_bills\/([^/]+)\//);
  if (seg && seg[1] !== 'NOSHOP' && String(seg[1]) !== String(shopId)) {
    return fail(ERROR_CODES.FORBIDDEN, '这个文件属于其他店铺，请在对应店铺里导入');
  }

  // ===== 3/4. 取矩阵：粘贴模式直接用前端传来的矩阵；文件模式下载 xlsx 再转 =====
  // 🔴 R885：粘贴导入不上传文件，前端把文本切成二维矩阵直接传进来 —— 跳过下载与 xlsx 解析，
  //   后续 detectDishMatrix → handleDishImport 的预览/门禁/落库**整条链路复用**，零分叉。
  let matrix;
  if (v.isPaste) {
    const raw = v.matrix;
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.rows)) {
      return fail(ERROR_CODES.INVALID_PARAM, '粘贴内容为空或格式不对，请检查后重试');
    }
    // 🔴 R913r（李老师：200 道菜的餐厅怎么办）：上限 5000 → 20000。
    //   为什么原值必然撞墙：200 道菜 × 31 天 = **6200 行**，老板导整月表会被直接拒（提示「请分批粘贴」），
    //   而分批粘贴在手机上是灾难。20000 足够 600 道菜 × 31 天。
    //   内存无忧：单格仍限 500 字符、单行限 20 格 ⇒ 最坏 20000×20×500 = 200MB 上限，实际菜品表远小于此。
    if (raw.rows.length > 20000) {
      return fail(ERROR_CODES.INVALID_PARAM, '一次最多 20000 行，请分批粘贴');
    }
    // 逐行限长（与云端解析其他入口同口径，拒绝把任意大对象塞进来）
    const rows = raw.rows.slice(0, 20000).map((r) => (Array.isArray(r) ? r : [])
      .slice(0, 20).map((c) => (c == null ? '' : String(c).slice(0, 500))));
    matrix = { sheets: { pasted: { rows } } };
  } else {
    let buffer;
    if (v.fileBase64) {
      // 🔴 R983：base64 直传（前端读文件成 base64 随调用传来）—— 不依赖云存储桶。
      //   背景：环境没开通存储时 uploadFile 必报 STORAGE_BUCKET_NOT_FOUND（btest 实测），全部导入失败。
      try {
        buffer = Buffer.from(v.fileBase64, 'base64');
      } catch (e) {
        buffer = null;
      }
      if (!buffer || !buffer.length) return fail(ERROR_CODES.INVALID_PARAM, '文件内容为空');
    } else {
      try {
        const res = await cloud.downloadFile({ fileID: v.fileID });
        buffer = res.fileContent;
      } catch (e) {
        return fail(ERROR_CODES.INVALID_PARAM, '文件下载失败：' + (e && (e.errMsg || e.message)));
      }
      if (!buffer) return fail(ERROR_CODES.INVALID_PARAM, '文件内容为空');
    }
    matrix = bufferToMatrix(buffer);
  }

  // ===== 5. 分流：营收日报表（R616）→ 堂食菜品表（批次 G）→ 外卖账单（批次 F）=====
  // 🔴 R616 营收日报表放在**最前**：它的签名极独特（表头同一行同时含「日期」「班次」「现金」），
  //   且不含任何菜品列、结算列 ⇒ 与菜品表/账单表的识别条件互斥，不会误判。
  //   识别到就**只解析、不落库**：本表的用途是「看清各渠道与两套口径」，
  //   要落进 M1 月度账得先定 incomeItems 结构（独立一轮），本轮不碰契约。
  // 🔴 R746 / GAP-3：缺列 fail-closed —— 表被认出来（有日期/班次/现金）但业务列缺了，
  //   旧代码 get() 返回 null ⇒ num(null)=0 ⇒ 静默少算（真表少 888.88 元）且自检照样 pass。
  //   现在先查缺列：缺则记下诊断、不当营收表用；只有「一张表齐全且解析非空」才走老路径。
  //   ⚠️ 只作用于**上传的 xlsx**；手填路径（manualToRows）在上方，不走这里，不受影响。
  const revMissing = { shape: 'revenue_daily', reason: 'missing_cols', cols: [], sheet: '' };
  const revOut = (() => {
    const names = Object.keys(matrix.sheets || {});
    for (const nm of names) {
      const rowsOf = (matrix.sheets[nm] || {}).rows || [];
      const det = RevenueDaily.detectRevenueDaily(rowsOf);
      if (!det.hit) continue;
      const missing = RevenueDaily.missingRevenueCols(det.cols);
      if (missing.length) {
        if (!revMissing.cols.length) { revMissing.cols = missing; revMissing.sheet = nm; }
        continue;
      }
      const parsed = RevenueDaily.parseRevenueDaily(rowsOf);
      if (parsed.ok && !parsed.isEmpty) return parsed;
    }
    return null;
  })();
  if (revOut) {
    // 🔴 回传前一刀切：shifts 明细不回传（24 班次 × 17 列没必要全给前端），
    //   只给「日级汇总 + 两套口径 + 差额桥 + 渠道」。老板要看的是结论，不是原始表。
    const payload = {
      shape: 'revenue_daily',
        // A 现金流入（老板对现金账口径，**不是营收**）
        cashInflow: {
          formula: revOut.cashInflow.formula,
          totalYuan: revOut.cashInflow.totalYuan,
          totalFen: revOut.cashInflow.totalFen,
          declaredYuan: revOut.cashInflow.declaredYuan,
          declaredFen: revOut.cashInflow.declaredFen,
          pass: revOut.cashInflow.pass,
          checkedShifts: revOut.cashInflow.checkedShifts,
          mismatches: (revOut.cashInflow.mismatches || []).slice(0, 5),
          purpose: revOut.cashInflow.purpose,
          note: revOut.cashInflow.note,
        },
        // B 经营营收（M1 权责制，**这才是营收**）
        revenueM1: {
          formula: revOut.revenueM1.formula,
          basis: revOut.revenueM1.basis,
          dineInYuan: revOut.revenueM1.dineInYuan,
          dineInFen: revOut.revenueM1.dineInFen,
          takeawayYuan: revOut.revenueM1.takeawayYuan,
          takeawayFen: revOut.revenueM1.takeawayFen,
          totalYuan: revOut.revenueM1.totalYuan,
          totalFen: revOut.revenueM1.totalFen,
          pendingOtherYuan: revOut.revenueM1.pendingOtherYuan,
          pendingOtherFen: revOut.revenueM1.pendingOtherFen,
          note: revOut.revenueM1.note,
        },
        // C 差额桥（老板会问「跟我记的为什么不一样」，这就是答案）
        bridge: revOut.bridge,
        channelYuan: revOut.channelYuan,
        // 日级汇总：只给「哪天、营收多少、几个班次」
        days: (revOut.days || []).map((d) => ({
          date: d.date,
          revenueM1Yuan: d.revenueM1Yuan,
          cashInflowYuan: d.revenueComputedYuan,
          shifts: (d.shifts || []).length,
        })),
        shiftCount: (revOut.shifts || []).length,
        unparsedLedger: (revOut.unparsedLedger || []).slice(0, 10),
        summaryOnlyRows: (revOut.summaryOnlyRows || []).slice(0, 10),
        client_request_id: clientRequestId || '',
    };

    // ===== R619 落库：commit=true 才存（默认 false ⇒ 与 R616 只读行为完全一致，向后兼容）=====
    // 🔴 为什么要 confirm 两道：（豆包批评）"唯一约束不等于幂等"，同月换文件必须让老板看见
    //   差异再决定，不能静默覆盖。同文件重复导则直接幂等，不弹任何东西。
    const src = (event && event.input) || event || {};
    if (src.commit === true) {
      const crypto = require('crypto');
      const fileMd5 = crypto.createHash('md5').update(buffer).digest('hex');
      const c = await RevenueStore.commit({
        db,
        userId,
        shopId,
        fileMd5,
        fileName: src.file_name || '',
        fileSize: buffer.length,
        result: revOut,
        confirm: src.confirm === true,
      });
      if (!c.ok) {
        return fail(ERROR_CODES.INVALID_PARAM,
          '这张表里没有可识别的日期，算不出属于哪个月，暂时存不了。');
      }
      if (c.mode === 'need_confirm') {
        // 同月已有数据、但这次是不同的文件 ⇒ 先给差异，等老板点确认
        return ok({
          revenue_daily: payload,
          need_confirm: true,
          diff: c.diff,
          old_batch_id: c.old_batch_id,
          old_file_name: c.old_file_name,
          old_created_at: c.old_created_at,
          hint: '这个月已经有数据了，换成这份会让总额变化，确认后才覆盖（旧版本保留可查）。',
        });
      }
      return ok({
        revenue_daily: payload,
        stored: {
          mode: c.mode,               // created / replaced / duplicate
          batch_id: c.batch_id,
          diff: c.diff,
        },
      });
    }

    return ok({ revenue_daily: payload });
  }

  // 🔴 R746 / GAP-3：认出是营收日报但**缺业务列** ⇒ 走 ok 通道回诊断（与 R286 认不出表同一通道），
  //   fail-closed：不落库、不给预览、不产生任何数据，只把「该补哪几列」说清楚。
  //   前端 revenue 页的 showNotMine 已能消费 dg.missing / dg.reason，这里补一个 revenue 分支。
  if (revMissing.cols.length) {
    return ok({
      diagnosis: {
        shape: 'revenue_daily',
        sheet: revMissing.sheet,
        reason: 'revenue_missing_cols',
        missing: { revenue: revMissing.cols },
        nearest: 'revenue',
      },
      client_request_id: clientRequestId || '',
    });
  }

  // ===== 5b. 分流：堂食菜品销售表（批次 G）优先，识别不出再走外卖账单（批次 F）=====
  const dishDetect = detectDishMatrix(matrix, v.platform);
  if (dishDetect.shape) {
    // 🔴 R584：DSI-1 标准格式走**独立 handler** —— 它一份文件可能含多个渠道/平台
    //   （堂食 + 美团 + 淘宝闪购），而其余形态一份文件只有一个 platform。
    //   复用 C 分支会丢掉渠道列信息、且落库 _id 会互相覆盖。
    if (dishDetect.shape === DISH_SHAPES.S) {
      return handleDSI1Import({ shopId, userId, clientRequestId, dishDetect, matrix, confirm: v.confirm });
    }
    // 🔴 R585：S2 认得但不收。**必须给具体理由** —— 只说「未识别」老板会以为文件坏了，
    //   而实际上他手里的表是对的，只是选错了类型（要交商品明细，不是月汇总）。
    if (dishDetect.shape === DISH_SHAPES.S2) {
      return fail(ERROR_CODES.INVALID_PARAM,
        '这张是「月渠道汇总」表，用来记月度账的，不能算单品毛利。'
        + '要算每道菜的毛利，请交「商品明细」表（列名：日期、渠道、平台、商品名称、销量、销售额）。');
    }
    return handleDishImport({ shopId, userId, clientRequestId, dishDetect, matrix, confirm: v.confirm, platform: v.platform, manualFrom: v.manualFrom, manualTo: v.manualTo });
  }

  // ===== 6. 外卖账单（批次 F 原路径）=====
  let platform = v.platform;
  if (!platform) {
    // 🔴 R250：**不能**写 `detectPlatform(rows[guessHeader(rows)])` —— 京东《对账单下载》（订单级）
    //   是两级表头：R1 = 合并的组表头（"商家基础信息"/"订单基础信息"，导出逐格写满 82 格），
    //   R2 才是真列名。两者「非空文本格数」都是 82 ⇒ 打平 ⇒ guessHeader 取到 R1
    //   ⇒ detectPlatform(R1) = null ⇒ **一张 117 行数据的表被判「无法识别账单平台」**（误杀真数据）。
    //   实测（真 SheetJS）：guessHeader ⇒ 第 0 行判不出；第 1 行本可识别为 jd_order。
    //   ⇒ 平台判定直接**逐候选行试签名**（前 5 行内谁先命中谁赢），不再依赖"哪一行最像表头"。
    //   `detectPlatformInMatrix` = 该口径的唯一入口（可 require ⇒ 守卫能真调它判行为）。
    const hit = detectPlatformInMatrix(matrix);
    if (hit) platform = hit.platform;
  }
  // 🔴 R253：多平台「同时命中」⇒ 拒绝代选，改为**指名请用户手选**。
  //   为什么单列一支而不是并进下面那句「无法识别账单平台」：两者**用户下一步动作完全不同** ——
  //   认不出 = 表不对（换文件）；多平台命中 = 表对但归属有歧义（选一下即可）。
  //   并成一句会让用户拿着正确的表反复换文件。且 `'AMBIGUOUS'` 是 truthy，
  //   若不显式拦截，下面 `pickSheet(sheets, 'AMBIGUOUS')` 找不到 sheet ⇒ 落到"认不出"分支（错误归因）。
  if (platform === PLATFORM_AMBIGUOUS) {
    return fail(ERROR_CODES.INVALID_PARAM, '这张表同时符合多个平台的账单特征（例如同时含「结算金额」与「商家应收款」），无法自动判定是哪个平台。请在导入时手动选择平台后再试。');
  }
  // 🔴 R245：判定「表在不在」改为按签名找 sheet（京东表名不固定：com.jd.o2o… / sku对账单下载）
  // 🔴 R286：认不出 ⇒ **走 ok 通道回诊断**，不再 fail。
  //   为什么：这段原来是 `fail(INVALID_PARAM, '无法识别账单平台（请确认是…）')`，
  //   而 `utils/api.js:47` 会把 `r.msg` **整条覆盖**成 `msgOf(code)` 的通用文案（原始 msg 只落 console.warn）
  //   ⇒ 老板看到的只是「参数有误」，不知道**该补哪一列**，只能反复换文件（R283 实测的痛点）。
  //   ⇒ 人话改走 ok 的 data（与 R271 重复导入警告同一条通道），文案由前端按 i18n/terms.js 拼。
  //   ⚠️ 仍保留 fail-closed 语义：**不落库、不给预览、不产生任何数据**，只是把「为什么」说清楚。
  //   ⚠️ 上面 143 行那句「fail 的 msg 会透传到前端」是**错的**（实测已证伪），勿再照它写。
  if (!platform || !pickSheet(matrix.sheets, platform)) {
    return ok({
      diagnosis: diagnoseColumns(matrix),
      client_request_id: clientRequestId || '',
    });
  }

  const parsed = parseBillMatrix(matrix, { platform });
  const grade = checkGradeA({ platform, shopId, header: parsed.header, rows: parsed.rows, totals: parsed.totals }, SALES_SCHEMA);

  if (!v.confirm) {
    return ok({
      shop_id: shopId,
      platform,
      grade,
      preview: {
        headerRow: parsed.headerRow,
        rows: parsed.rows,
        totals: parsed.totals,
        months: parsed.months,
        excluded: parsed.excluded,
      },
      client_request_id: clientRequestId || '',
    });
  }

  if (!grade.pass) return fail(ERROR_CODES.INVALID_PARAM, '甲级门禁未通过，已阻断落库');

  // 🔴 R259：账单导入**暂停展示**（李老师 2026-10-10）。
  //   为什么拦在**这里**（confirm 之后、写库之前），而不是函数入口：
  //     · 预览（confirm=false）**照常放行** —— 它不写库，留着便于日后复看解析与门禁结果；
  //     · 只拦「确认落库」这一步，**精确等于**「不产生账单数据」，不牵连形态 A/B/C。
  //   ⚠️ 前端已把「确认导入」按钮藏起（`utils/featureFlags.js`）⇒ 本行是**防御性兜底**
  //      （防旧版本客户端 / 越权直调）。两端取值必须一致，由 `check_bill_import_gate` 守。
  //   ⚠️ 用 FORBIDDEN 而非新造码：本仓错误码表与 i18n 互锁（core/09），为一条暂停开关扩表
  //      性价比低；且 `fail(code, msg)` 的 msg 会透传到前端（`api.toastError` 取 `e.msg` 优先），
  //      用户看到的是下面这句人话、不是"无权限"。恢复时若需正式语义，再补专用码。
  if (!BILL_IMPORT_ENABLED) {
    return fail(ERROR_CODES.FORBIDDEN, '订单/结算类账单导入已暂停展示，正在打磨中；堂食《菜品销售统计》与美团/京东/淘宝闪购/其他外卖的《商品销量》仍可正常导入。');
  }

  // 🔒 R181l 幂等（重放形态）：命中即返回首次结果、不重复写入。
  const prior = await common.idempotency.findPriorResult(db, shopId, clientRequestId);
  if (prior) return ok(prior);

  const now = nowUtc();
  let written = 0;
  for (const r of parsed.rows) {
    const _id = 'BILL_' + shopId + '_' + platform + '_' + r.bizDate;
    await db.collection('external_sales_daily').doc(_id).set({
      data: {
        shop_id: shopId,
        biz_date: r.bizDate,
        external_ref_id: 'BILL:' + platform + ':' + r.bizDate,
        dish_key: '',
        qty: r.qty,
        amount: r.amountFen,          // 整数分
        platform,
        // 🔴 R574 / #109：粒度三字段必写。账单是**逐日**的 ⇒ daily，两端都等于该日。
        //   一律显式写入（哪怕恒为 daily），理由：读侧据"字段缺不缺"区分
        //   「明确是逐日」与「历史数据不知道」，缺字段会让旧行被迫按 unknown 处理。
        granularity: 'daily',
        period_from: r.bizDate,
        period_to: r.bizDate,
        source: 'excel',
        created_at: now,
        // 🔴 R249：`.set()` = 整文档替换 ⇒ 不写 is_deleted 的文档**没有该字段**，
        //   而读侧 da.list/listAll 强制 `is_deleted:false`（严格等值）⇒ 写入成功但读不出来（假绿）。
        is_deleted: false,
      },
    });
    written++;
  }

  const out = { shop_id: shopId, platform, written, totals: parsed.totals, client_request_id: clientRequestId || '' };
  if (clientRequestId) {
    try {
      await common.audit.writeAudit(db, {
        action: 'IMPORT_SALES_BILL', operator_type: 'user', operator_id: userId, shop_id: shopId,
        after_data: out,
        idempotency_key: common.idempotency.shopKey(shopId, clientRequestId),
      });
    } catch (e) { /* 审计失败不阻断主流程 */ }
  }
  return ok(out);
};

/**
 * 堂食《菜品销售统计》（形态 A）导入：解析 → 甲级门禁 → 落库 → 摘要写 shop_switch.m3_review_last。
 * 🔴 形态 B（套餐明细）不入库（套餐组分已并入菜品表，§6 重复计算禁令）；形态 C 预留（待样例）。
 */
/**
 * 🔴 R587：清掉某 (shop, platform, bizDate) 组里"**本次没再写**"的旧行（软删）。
 *
 * 为什么需要（R586 实测）：
 *   `_id = SALE_<店>_<平台>_<日期>_<seq>`，重导只覆盖 seq **重合**的部分。
 *   本次行数少于上次（改表删了菜 / 换了数据来源）时，尾部旧行会留下 ——
 *   而读侧（getDishReview）按 shop_id 读全量、**不按来源过滤** ⇒ 残留行被算进毛利榜，
 *   金额虚高且不报错。实测 5 行重导成 3 行：残留 2 条。
 *
 * 为什么用「集合差」而不是解析 `_id` 取 seq：
 *   ① 解析是另一份单源（common/salesBillId.js），扩展它要连带同步各云函数的 cx_ 副本；
 *   ② 与 `_id` 形态解耦 —— 将来 `_id` 里加来源标记也不会让这段失效。
 *
 * 为什么由调用方在「写完之后」调：新数据先落地，最坏情况只是"多了几条旧行"，
 *   而不是"该有的没有"（后者老板完全无从发现）。
 *
 * ⚠️ 语义代价（有意的）：同一天同一渠道**分两次导不同部分**时，第二次会覆盖掉第一次的。
 *   我们的表本来就是"一整天的完整导出"，分次导属误用；数据正确性优先于容忍误用。
 *
 * @returns {{pruned:number, failed:number}} pruned=清掉的行数；failed=清理失败的行数
 */
async function pruneStaleGroup(db, shopId, platform, bizDate, writtenIds, now, kind) {
  let stale = [];
  try {
    const oldRes = await db.collection('external_sales_daily')
      .where({ shop_id: shopId, platform: platform, biz_date: bizDate, is_deleted: false })
      .field({ _id: true, kind: true })
      .limit(500)          // 一天一个平台不会超 500 行；超了会漏清尾部，属已知边界
      .get();
    const done = writtenIds || new Set();
    stale = ((oldRes && oldRes.data) || [])
      .filter((d) => d && d._id && !done.has(d._id) && kindMatches(d.kind, kind));
  } catch (e) {
    // 🔴 R819：读旧数据失败**必须让老板知道**，不能静默当成「清理了 0 行」。
    //   旧版返回 failed:0 ⇒ 前端 `pruneFailed > 0` 的警示不弹 ⇒ 同平台同天重导时旧行没清，
    //   销量翻倍，而老板看到的是「导入完成」——复盘排名、毛利全按双倍算，还会据此砍菜。
    //   这里返回 failed:1 作「清理状态未知」哨兵（不是真的只失败 1 行）：
    //   ① 前端既有文案「有旧记录没清理干净…再导入一次」对读失败同样成立；
    //   ② 不新增字段、不动前端，改动面最小。
    //   新数据仍照常入库，不因读失败阻断导入（这是对的，只是必须出声）。
    return { pruned: 0, failed: 1 };
  }
  let pruned = 0, failed = 0;
  await poolMap(stale, 16, async (row) => {
    try {
      await db.collection('external_sales_daily').doc(row._id).update({
        data: { is_deleted: true, updated_at: now },
      });
      pruned++;
    } catch (e) {
      failed++;
    }
  });
  return { pruned: pruned, failed: failed };
}

// ===== R883：按「重叠区间」整段软删（覆盖动作）=====
// 为什么需要：`pruneStaleGroup` 只清**同一个 bizDate** 下的旧行。而老板「先导 7 天、再导整月」时，
//   7 天表的 bizDate=末日(9/13)、整月表 bizDate=9/30 ⇒ 两者管不着彼此 ⇒ 旧行留下 ⇒ 叠加翻倍
//   （真跑：3行/35份 → 6行/175份）。这里在**写入前**把与本次区间重叠的旧行整段软删，
//   再整批插入 ⇒ 同一时段永远只有一份数据。
// ⚠️ 与 `pruneStaleGroup` 并存不冲突：这里负责「跨 bizDate 的区间重叠」，那里负责「同一天内多余行」。
async function pruneOverlapRange(shopId, platform, from, to, now, kind) {
  if (!from || !to) return { pruned: 0, failed: 0 };
  // 🔴 R984：分页把该店该渠道**全部**在用行读全（原来 limit(1000) 会静默漏清 ⇒ 大表重导翻倍），
  //   再按「区间重叠 + 同 kind」筛选。先用 skip 收集、再统一软删，避免边删边跳过。
  const PAGE = 500;
  const rows = [];
  for (let page = 0; page < 60; page++) {
    let res;
    try {
      res = await db.collection('external_sales_daily')
        .where({ shop_id: shopId, platform: platform, is_deleted: false })
        .field({ _id: true, biz_date: true, period_from: true, period_to: true, kind: true })
        .skip(page * PAGE)
        .limit(PAGE)
        .get();
    } catch (e) {
      return { pruned: 0, failed: 1 };   // 读失败 ⇒ 状态未知哨兵（与 pruneStaleGroup 同口径）
    }
    const batch = (res && res.data) || [];
    for (const r of batch) rows.push(r);
    if (batch.length < PAGE) break;
  }
  let pruned = 0, failed = 0;
  const targets = rows.filter((r) => {
    if (!r || !r._id) return false;
    if (!kindMatches(r.kind, kind)) return false;   // 另一类表（如导外卖时库里的堂食汇总）不动它
    return rangesOverlap(r.period_from || r.biz_date || '', r.period_to || r.biz_date || '', from, to);
  });
  await poolMap(targets, 16, async (r) => {
    try {
      await db.collection('external_sales_daily').doc(r._id).update({
        data: { is_deleted: true, updated_at: now },
      });
      pruned++;
    } catch (e) { failed++; }
  });
  return { pruned: pruned, failed: failed };
}

// 闭区间天数（含首尾）；起止缺失/非法/倒置 ⇒ 0（不猜）
function spanDaysInclusive(a, b) {
  const pa = String(a || '').split('-');
  const pb = String(b || '').split('-');
  if (pa.length !== 3 || pb.length !== 3) return 0;
  const ta = Date.UTC(Number(pa[0]), Number(pa[1]) - 1, Number(pa[2]));
  const tb = Date.UTC(Number(pb[0]), Number(pb[1]) - 1, Number(pb[2]));
  if (!isFinite(ta) || !isFinite(tb) || tb < ta) return 0;
  return Math.round((tb - ta) / 86400000) + 1;
}

async function handleDishImport({ shopId, userId, clientRequestId, dishDetect, matrix, confirm, platform, manualFrom, manualTo }) {
  // 形态 B：套餐明细表 —— 不入库（组分已并入菜品表，禁止两表相加）
  if (dishDetect.shape === DISH_SHAPES.B) {
    return fail(ERROR_CODES.INVALID_PARAM, '这是套餐销售明细表，套餐组分已并入菜品销售表，本表仅作交叉校验、不单独导入。');
  }
  // 形态 C：外卖商品销量 —— v1.7 C-2~C-7 本批实现真导入（platform 由调用方显式传入）
  if (dishDetect.shape === DISH_SHAPES.C || dishDetect.shape === DISH_SHAPES.D) {
    return handleFormCImport({ shopId, userId, clientRequestId, dishDetect, matrix, confirm, platform, manualFrom, manualTo });
  }
  // 🔴 R913ad：通用菜品表（老板自己做的表）—— 必须走 C 的解析器，**绝不能落到下面 A 的主路径**。
  //   为什么：A 是硬编码列位（名称第1列/数量第2列/销售额第4列/收入第6列），
  //   一张 4 列的「日期 品名 销量 销售额」喂进去，第 6 列不存在 ⇒ 收入恒 0 ⇒ 毛利全算错。
  //   C 的解析器本来就按**列名**取（含别名表），结构同构，直接复用零分叉。
  //   platform 固定 pos（这是堂食自己的表，不是外卖榜；不按文件名猜，是形态先天决定）。
  if (dishDetect.shape === DISH_SHAPES.G) {
    return handleFormCImport({ shopId, userId, clientRequestId, dishDetect, matrix, confirm, platform: 'pos', manualFrom, manualTo });
  }
  // 仅形态 A 走主路径
  const sheetRows = matrix.sheets[dishDetect.sheet].rows;
  const parsed = parseDishSales(sheetRows);

  // 🔴 R984 时间三态：表头有统计时段 → 用它；行内有日期 → 按日；都没有 → 用老板在预览里手选的起止日期（不猜，也不直接拒收）。
  const _manualOk = !!(manualFrom && manualTo && manualFrom <= manualTo);
  const periodMissing = !(parsed.periodFrom && parsed.periodTo);
  if (periodMissing && _manualOk) {
    parsed.periodFrom = manualFrom;
    parsed.periodTo = manualTo;
    parsed.bizDate = manualTo;
    parsed.granularity = manualFrom === manualTo ? 'daily' : 'interval';
  }
  const KIND_A = 'summary';   // R984：堂食汇总表 / 无日期汇总表统一归 summary（覆盖只作用于同类表）

  // 甲级门禁（fail-closed）：biz_date 格式 / qty 整数 / amount 整数 / platform 枚举
  const gradeRows = parsed.rows.map((r) => ({ bizDate: parsed.bizDate, qty: r.qty, amountFen: r.amountFen }));
  const grade = checkGradeA({ platform: 'pos', shopId, header: [], rows: gradeRows, totals: parsed.totals }, SALES_SCHEMA);

  // 预览（不落库）
  if (!confirm) {
    // 🔴 R883：导入前体检 —— 覆盖概览 + 菜名匹配（老板点确认前就该看到）
    const _pf = parsed.periodFrom || parsed.bizDate;
    const _pt = parsed.periodTo || parsed.bizDate;
    const _existing = await fetchExistingRange(shopId, 'pos', _pf, _pt, KIND_A);
    const _keys = [];
    (parsed.rows || []).forEach((r) => { if (r.dishKey && _keys.indexOf(r.dishKey) < 0) _keys.push(r.dishKey); });
    const _card = await checkCardMatch(shopId, _keys);
    return ok({
      shop_id: shopId,
      platform: 'pos',
      shape: DISH_SHAPES.A,
      kind: KIND_A,
      // R984：表里没有统计时段 ⇒ 预览仍然出（合计/菜名匹配照常看），页面要老板手选起止日期
      periodMissing: periodMissing,
      manualApplied: periodMissing && _manualOk,
      days: spanDaysInclusive(_pf, _pt),
      grade,
      existing: _existing,
      cardCheck: _card,
      preview: {
        bizDate: parsed.bizDate,
        // R574 / #109：预览就把"这是几天"告诉前端（不落库也要能看见）。
        periodFrom: parsed.periodFrom,
        periodTo: parsed.periodTo,
        granularity: parsed.granularity,
        days: spanDaysInclusive(_pf, _pt),   // R984：区间天数（预览摘要优先读它）
        rows: parsed.rows,
        totals: parsed.totals,
        nonInt: parsed.nonInt,
        unmatched: parsed.unmatched,
      },
      client_request_id: clientRequestId || '',
    });
  }

  if (periodMissing && !_manualOk) {
    return fail(ERROR_CODES.INVALID_PARAM, '这张表里没有统计时段，请在预览里选一下这段数据是哪段时间再导入');
  }
  if (!grade.pass) return fail(ERROR_CODES.INVALID_PARAM, '甲级门禁未通过，已阻断落库');
  if (!parsed.bizDate) return fail(ERROR_CODES.INVALID_PARAM, '无法识别营业日期（表头参数行缺失日期区间）');

  // 🔒 幂等（重放形态）：命中即返回首次结果、不重复写入。
  const prior = await common.idempotency.findPriorResult(db, shopId, clientRequestId);
  if (prior) return ok(prior);

  const now = nowUtc();
  // 🔴 R883：先按「重叠区间」整段软删旧行，再整批插入 —— 解决「7天→整月」叠加翻倍。
  const _ovA = await pruneOverlapRange(shopId, 'pos',
    parsed.periodFrom || parsed.bizDate, parsed.periodTo || parsed.bizDate, now, KIND_A);
  let written = 0;
  const writtenIds = new Set();   // R587：本次写了哪些 _id（用于清掉多余的旧行）
  await poolMap(Array.from({ length: parsed.rows.length }, (_, i) => i), 16, async (seq) => {
    const r = parsed.rows[seq];
    const _id = saleDocId(shopId, 'pos', parsed.bizDate, seq, KIND_A);
    writtenIds.add(_id);
    await db.collection('external_sales_daily').doc(_id).set({
      data: {
        shop_id: shopId,
        biz_date: parsed.bizDate,
        external_ref_id: dishRefId('pos', parsed.bizDate, r.dishKey, seq),
        dish_key: r.dishKey,
        qty: r.qty,
        amount: r.amountFen,          // 实际收入（元→分，整数）
        platform: 'pos',
        kind: KIND_A,          // R984：汇总表（覆盖只作用于同类表，不误删外卖/逐日表）
        // 🔴 R574 / #109：堂食《菜品销售统计》是**区间汇总表**（表头「营业日期：【A 至 B】」），
        //   一行代表整段而不是某一天。三个字段把这件事记下来 —— 只靠 biz_date（= 区间末日）
        //   会让下游把它当"那一天"的量，实测该日收入会 = 真实日均的 7 倍且零报错。
        //   兜底：端点缺失时退回 bizDate（此时 granularity 已是 unknown，不会谎称 interval）。
        granularity: parsed.granularity || 'unknown',
        period_from: parsed.periodFrom || parsed.bizDate,
        period_to: parsed.periodTo || parsed.bizDate,
        source: 'excel',
        created_at: now,
        // 🔴 R249：见上方外卖账单同款注释 —— 缺 is_deleted ⇒ 写入成功、读侧（强制 is_deleted:false）读不出。
        is_deleted: false,
      },
    });
    written++;
  });

  // 🔴 R587：清掉这一天里"本次没再写"的旧行（改表删了菜 / 换了来源时会留下）
  const prA = await pruneStaleGroup(db, shopId, 'pos', parsed.bizDate, writtenIds, now, KIND_A);

  // 摘要写 shop_switch.m3_review_last（批次时间 / 来源 / 行数 / 未匹配数 / 非整数 qty 数）
  const summary = {
    batch_at: now,
    source: 'excel',
    platform: 'pos',
    biz_date: parsed.bizDate,
    // R574 / #109：摘要里记粒度 —— 老板下次看"上次导入"时能知道那批是"一段"还是"一天"。
    granularity: parsed.granularity,
    period_from: parsed.periodFrom || parsed.bizDate,
    period_to: parsed.periodTo || parsed.bizDate,
    row_count: parsed.rows.length,
    unmatched_count: parsed.unmatched.length,
    nonint_qty_count: parsed.nonInt.length,
  };
  try {
    await upsertSwitch(db, shopId, 'm3_review_last', JSON.stringify(summary), now);
  } catch (e) { /* 摘要写失败不阻断主流程 */ }

  const out = {
    shop_id: shopId,
    platform: 'pos',
    shape: DISH_SHAPES.A,
    kind: KIND_A,
    biz_date: parsed.bizDate,
    // R574 / #109：回执里如实报粒度，前端据此提示"这批是 7 天汇总，不是一天"。
    period_from: parsed.periodFrom || parsed.bizDate,
    period_to: parsed.periodTo || parsed.bizDate,
    granularity: parsed.granularity,
    written,
    pruned: prA.pruned + _ovA.pruned,   // R587：清掉的旧残留行（含 R883 区间重叠整段清）
    pruneFailed: prA.failed + _ovA.failed,     // R587：清理失败行数（>0 ⇒ 可能残留旧行）
    totals: parsed.totals,
    nonInt: parsed.nonInt,
    unmatched: parsed.unmatched,
    client_request_id: clientRequestId || '',
  };

  if (clientRequestId) {
    try {
      await common.audit.writeAudit(db, {
        action: 'IMPORT_DISH_SALES', operator_type: 'user', operator_id: userId, shop_id: shopId,
        after_data: out,
        idempotency_key: common.idempotency.shopKey(shopId, clientRequestId),
      });
    } catch (e) { /* 审计失败不阻断主流程 */ }
  }
  return ok(out);
}

/**
 * 形态 C（外卖「商品销量」）导入：解析 → 甲级门禁 → 落库（一表多天 ⇒ 多组，v1.7 C-7）。
 * 🔴 platform 必须由调用方显式传入（不许按文件名猜）；落库时缺值 ⇒ fail('请选择外卖平台')，不许 fallback 'other'。
 */
async function handleFormCImport({ shopId, userId, clientRequestId, dishDetect, matrix, confirm, platform, manualFrom, manualTo }) {
  const sheetRows = matrix.sheets[dishDetect.sheet].rows;
  // R432（队列 #43）：形态 D（京东外卖订单导出）与 C 的输出结构完全一致
  //   ⇒ 只在这一处分叉解析，门禁/预览/落库/重复检测全部复用，避免两套逻辑漂移。
  const parsed = dishDetect.shape === DISH_SHAPES.D
    ? parseDishSalesD(sheetRows, { platform })
    : parseDishSalesC(sheetRows, { platform });

  // 🔴 R984 时间三态：逐日表（行内有日期）→ daily；无日期表 → 老板在预览里手选起止日期 → 按区间汇总入库存（summary）。
  const hadDate = (parsed.groups || []).some((g) => g.bizDate);
  const periodMissing = !hadDate;
  const _manualOk = !!(manualFrom && manualTo && manualFrom <= manualTo);
  let manualApplied = false;
  if (periodMissing && _manualOk) {
    const allRows = [];
    (parsed.groups || []).forEach((g) => (g.rows || []).forEach((r) => allRows.push(r)));
    parsed.groups = [{
      bizDate: manualTo,
      rows: allRows,
      periodFrom: manualFrom,
      periodTo: manualTo,
      granularity: manualFrom === manualTo ? 'daily' : 'interval',
    }];
    manualApplied = true;
  }
  // 表类型（覆盖作用域）：手选跨多天的无日期表 = 汇总表（summary）；其余逐日表 = daily
  const KIND_C = (manualApplied && manualFrom !== manualTo) ? 'summary' : 'daily';
  const _effFrom = periodMissing
    ? (manualApplied ? manualFrom : '')
    : ((parsed.groups[0] || {}).periodFrom || (parsed.groups[0] || {}).bizDate || '');
  const _effTo = periodMissing
    ? (manualApplied ? manualTo : '')
    : (((parsed.groups[parsed.groups.length - 1] || {}).periodTo || (parsed.groups[parsed.groups.length - 1] || {}).bizDate) || '');
  const _days = periodMissing
    ? (manualApplied ? spanDaysInclusive(manualFrom, manualTo) : 0)
    : new Set((parsed.groups || []).map((g) => g.bizDate).filter(Boolean)).size;

  // 甲级门禁（fail-closed）：逐组展开成行喂 checkGradeA；platform 由 opts 传入（R181m）
  const gradeRows = [];
  for (const g of parsed.groups) {
    for (const r of g.rows) gradeRows.push({ bizDate: g.bizDate, qty: r.qty, amountFen: r.amountFen });
  }
  const grade = checkGradeA({ platform: platform || '', shopId, header: [], rows: gradeRows, totals: parsed.totals }, SALES_SCHEMA);

  // 预览（不落库）：zeroAmountQty 必须可见（用户要先知道「这份表里有 N 份是 0 元的」）
  //
  // 🔴 预览**不因缺 platform 而阻断**（R232j 修订）：形态 C 的平台机器判不出，必须由用户在
  //   预览之后选（页面上 picker 就长在预览卡里）⇒ 首次预览时 platform 必然为空。
  //   若此处按 `grade.pass` 决定界面上是否给「确认导入」按钮，就会形成**死锁**：
  //     没按钮 → 用户选不了平台 → 平台永远空 → 门禁永远不过 → 按钮永远不出现。
  //   ⇒ 预览回一个 `platform_missing: true` 的**提示位**（界面照常渲染 picker + 合计），
  //     **真正阻断只发生在本函数 confirm=true 分支**（下方 `if (!platform) return fail`）。
  //   门禁里的非-platform 项（日期/金额/qty/门店）与 platform 无关，照常在预览里如实上报。
  const gradeNonPlatform = {
    pass: grade.failures.every((f) => f.code === 'SCHEMA_PLATFORM'),
    level: grade.level,
    failures: grade.failures.filter((f) => f.code !== 'SCHEMA_PLATFORM'),
  };
  if (!confirm) {
    return ok({
      shop_id: shopId,
      platform: platform || '',
      shape: parsed.shape,
      kind: KIND_C,
      // R984：表里没有日期 ⇒ 预览照出（合计/菜名匹配可看），页面让老板手选起止日期后再重算覆盖
      periodMissing: periodMissing,
      manualApplied: manualApplied,
      days: _days,
      // 预览期门禁：剔掉 platform 项（平台的阻断留给 confirm；见上方注释）
      grade: platform ? grade : gradeNonPlatform,
      platform_missing: !platform,
      // 🔴 R271：跨平台重复检测结果（前端据此**在点确认之前**就警告，见 utils/api.js 的 msg 覆盖说明）。
      //   未选平台 ⇒ null（不是"没重复"）；前端只在 platform 有值后才读它。
      dup: (platform ? await detectDupFromDb(shopId, platform, parsed.groups) : null),
      // 🔴 R883：导入前体检（仅当选了平台；未选 ⇒ null，前端不渲染）
      //   ① existing：同店同渠道、同表类型、与本次区间重叠的旧数据（老板据此决定是否覆盖）
      //   ② cardCheck：本次菜名有几道能在成本卡里找到（找不到 = 进了四象限也没毛利）
      existing: platform ? await fetchExistingRange(shopId, platform, _effFrom, _effTo, KIND_C) : null,
      cardCheck: await (async () => {
        const keys = [];
        (parsed.groups || []).forEach((g) => (g.rows || []).forEach((r) => {
          if (r.dishKey && keys.indexOf(r.dishKey) < 0) keys.push(r.dishKey);
        }));
        return checkCardMatch(shopId, keys);
      })(),
      preview: {
        groups: parsed.groups,
        totals: parsed.totals,
        nonInt: parsed.nonInt,
        zeroAmountQty: parsed.zeroAmountQty,
        unmatched: parsed.unmatched,
        periodFrom: _effFrom,
        periodTo: _effTo,
        days: _days,   // R984：逐日=去重日期数；手选时段=闭区间天数
      },
      client_request_id: clientRequestId || '',
    });
  }

  // 🔴 落库：platform 必填，缺值 fail（不许 fallback 'other' 静默入库）
  if (!platform) return fail(ERROR_CODES.INVALID_PARAM, '请选择外卖平台');
  if (periodMissing && !_manualOk) {
    return fail(ERROR_CODES.INVALID_PARAM, '这张表里没有日期，请在预览里选一下这段数据是哪段时间再导入');
  }
  if (!grade.pass) return fail(ERROR_CODES.INVALID_PARAM, '甲级门禁未通过，已阻断落库');

  // 🔴 R271：跨平台重复导入 ⇒ **硬阻断落库**（防同一份表用两个平台各导一次 ⇒ 销量翻倍）。
  //   前端已在预览期据此禁用「确认导入」并引导改回原平台；本行是**防御性兜底**
  //   （旧版本客户端 / 越权直调）。⚠️ 不提供 force 参数：留后门等于让"随手选平台"继续发生。
  //   正解永远是"改用原平台重导"（同平台同 _id ⇒ 覆盖，不会翻倍）。
  if (confirm) {
    const dup = await detectDupFromDb(shopId, platform, parsed.groups);
    if (dup && dup.dup) {
      return fail(ERROR_CODES.FORBIDDEN,
        '这批数据已经用另一个平台导过一次了（' + dup.hit + ' 行销量与金额完全一致）。'
        + '再导一次会变成两份、销量翻倍。请改用原平台重新导入（会覆盖原来的那一份）。');
    }
  }

  // 🔒 幂等（重放形态）：命中即返回首次结果、不重复写入。
  const prior = await common.idempotency.findPriorResult(db, shopId, clientRequestId);
  if (prior) return ok(prior);

  const now = nowUtc();
  // 🔴 R883 / R984：先按「重叠区间 + 同表类型」软删旧行（覆盖语义），再插入。
  const _cFrom = _effFrom;
  const _cTo = _effTo || _cFrom;
  const _ovC = await pruneOverlapRange(shopId, platform, _cFrom, _cTo, now, KIND_C);
  let written = 0;
  let prunedC = _ovC.pruned, pruneFailC = _ovC.failed;
  for (const g of parsed.groups) {
    const gBiz = g.bizDate;
    const gFrom = g.periodFrom || gBiz;
    const gTo = g.periodTo || gBiz;
    const gGran = g.granularity || 'daily';
    const writtenIds = new Set();   // R587：本组写了哪些 _id
    await poolMap(Array.from({ length: g.rows.length }, (_, i) => i), 16, async (seq) => {
      const r = g.rows[seq];
      const _id = saleDocId(shopId, platform, gBiz, seq, KIND_C);
      writtenIds.add(_id);
      await db.collection('external_sales_daily').doc(_id).set({
        data: {
          shop_id: shopId,
          biz_date: gBiz,
          external_ref_id: dishRefId(platform, gBiz, r.dishKey, seq),
          dish_key: r.dishKey,
          qty: r.qty,
          amount: r.amountFen,          // 销售额(元) → 分整数（🔴 非订单交易额）
          platform,
          kind: KIND_C,                 // R984：daily=逐日表；手选跨多天的无日期表=summary
          granularity: gGran,
          period_from: gFrom,
          period_to: gTo,
          source: 'excel',
          created_at: now,
          is_deleted: false,
        },
      });
      written++;
    });
    // 🔴 R587：本组写完后清掉多余的旧行（与形态 A / DSI-1 同一套语义；按 kind 隔离）
    const pr = await pruneStaleGroup(db, shopId, platform, gBiz, writtenIds, now, KIND_C);
    prunedC += pr.pruned;
    pruneFailC += pr.failed;
  }

  const out = {
    shop_id: shopId,
    platform,
    shape: parsed.shape,
    kind: KIND_C,
    written,
    pruned: prunedC,          // R587：清掉的旧残留行数
    pruneFailed: pruneFailC,  // R587：清理失败行数（>0 ⇒ 可能残留旧行）
    period_from: _cFrom,
    period_to: _cTo,
    groups: parsed.groups.map((g) => ({ bizDate: g.bizDate, count: g.rows.length })),
    totals: parsed.totals,
    zeroAmountQty: parsed.zeroAmountQty,
    unmatched: parsed.unmatched,
    client_request_id: clientRequestId || '',
  };

  if (clientRequestId) {
    try {
      await common.audit.writeAudit(db, {
        action: 'IMPORT_DISH_SALES_C', operator_type: 'user', operator_id: userId, shop_id: shopId,
        after_data: out,
        idempotency_key: common.idempotency.shopKey(shopId, clientRequestId),
      });
    } catch (e) { /* 审计失败不阻断主流程 */ }
  }
  return ok(out);
}

// ===== R584：DSI-1 标准格式导入 =====
// 契约：specs/core/店算标准导入格式_v1.md；解析器：dsi1.js（纯函数，已由第 225 套件守住）
//
// 🔴 为什么它必须独立、不能复用 C 分支：
//   一份 DSI-1 可以同时含堂食 + 美团 + 淘宝闪购（老板一个月的数据就一张表），
//   而 C 分支的入参只有一个 `platform` ⇒ 落库时全部写成同一个平台、_id 也会互相覆盖
//   （同 bizDate 同 seq ⇒ 后写的把先写的冲掉，且**不报错**）。
//
// 🔴 为什么不再套 checkGradeA：
//   那道闸是为「平台原始导出表」设计的（列名不固定、单位不统一、可能有合计行）。
//   DSI-1 是**已经标准化过的表**，dsi1.parse 已逐列校验（日期/渠道/数字/名称），
//   再套一层只会把「格式问题」报成「数据问题」，反而更难懂。
//   ⇒ 门禁口径改为：解析不过 ⇒ 直接把 dsi1 的**人话错误**回给用户（带行号）。

async function handleDSI1Import({ shopId, userId, clientRequestId, dishDetect, matrix, confirm }) {
  const sheetRows = matrix.sheets[dishDetect.sheet].rows;
  const parsed = parseDSI1(sheetRows);
  if (!parsed.ok) {
    // 🔴 R747 / GAP-4：原 `fail(INVALID_PARAM, parsed.error)` 的注释承诺「人话+行号原样透出」，
    //   但 utils/api.js:60/69 会把 fail 的 msg **整条覆盖**成 msgOf(code) 通用文案
    //   （原始 msg 只落 console.warn）⇒ 老板只看到「参数有误」，照着改不了表。
    //   改走 ok 的 data 诊断通道（与 R286 认不出表/R746 缺列同一条），fail-closed 语义不变：
    //   不落库、不给预览、不给确认按钮，只是把「第几行什么问题」说清楚。
    return ok({
      diagnosis: {
        shape: 'dsi1',
        reason: 'dsi1_invalid',
        detail: parsed.error,
      },
      client_request_id: clientRequestId || '',
    });
  }

  // 按 (platform, bizDate) 分组 —— 抽成纯函数以便单测（第 225 套件 D 组）
  const groups = parseDSI1Groups(parsed.rows);

  const summary = parsed.summary;

  if (!confirm) {
    return ok({
      shop_id: shopId,
      shape: DISH_SHAPES.S,
      platform: '',                       // DSI-1 一份表可含多平台 ⇒ 顶层不填单值，明细见 by_channel
      preview: {
        rowCount: summary.rowCount,
        dayFrom: summary.dayFrom,
        dayTo: summary.dayTo,
        dayCount: summary.dayCount,
        // 🔴 R589：最老一天距今几个月 —— 前端据此提示"这批数据是不是太旧了"
        //   （抓 AI 猜错年份这类**范围检查抓不住**的错：2024/2025 都是合法年份）
        maxMonthsAgo: summary.maxMonthsAgo,
        dishCount: summary.dishCount,
        totalQty: summary.totalQty,
        totalAmountFen: summary.totalAmountFen,
        byChannel: summary.byChannel,
        nonInt: summary.nonInt,
        refunds: summary.refunds,
        // 🔴 契约 §S1-③：S1 不含打包费 ⇒ 汇总金额天然小于 S2 营业额。前端要如实说明，别让老板以为漏了。
        noteNoPackFee: summary.noteNoPackFee,
      },
    });
  }

  // 幂等（重放形态）：命中即返回首次结果
  const prior = await common.idempotency.findPriorResult(db, shopId, clientRequestId);
  if (prior) return ok(prior);

  const now = nowUtc();
  let written = 0;
  let pruned = 0;          // 本次被清理掉的"旧残留行"
  let pruneFailed = 0;     // 清理失败的组数（新数据仍正确，只是可能残留）
  for (const g of groups) {
    const writtenIds = new Set();   // R587：本组写了哪些 _id
    await poolMap(Array.from({ length: g.rows.length }, (_, i) => i), 16, async (seq) => {
      const r = g.rows[seq];
      // _id 确定性 ⇒ 同一份表重导是**覆盖**而不是翻倍（与 A/C/D 同一套 saleDocId）
      const _id = saleDocId(shopId, g.platform, g.bizDate, seq, 'daily');
      writtenIds.add(_id);
      await db.collection('external_sales_daily').doc(_id).set({
        data: {
          shop_id: shopId,
          biz_date: g.bizDate,
          external_ref_id: dishRefId(g.platform, g.bizDate, r.dishKey, seq),
          dish_key: r.dishKey,
          qty: r.qty,
          amount: r.amountFen,
          platform: g.platform,
          granularity: 'daily',
          period_from: g.bizDate,
          period_to: g.bizDate,
          kind: 'daily',          // R984：逐日表
          // 🔴 来源标记：与普通 excel 导入区分开（R581 提的"来源维度"，这里先落第一笔）
          source: 'dsi1',
          created_at: now,
          is_deleted: false,
        },
      });
      written++;
    });

    // 🔴 R587：清掉本组里"这次没再写"的旧行（菜变少 / 换了来源时会出现）。
    //   与形态 A / C/D 共用同一个 pruneStaleGroup —— **同一套语义只许有一份实现**
    //   （R586 曾把这段内联在这里，A/C/D 各自再写一遍就会分叉，正是本轮反复踩的坑）。
    const pr = await pruneStaleGroup(db, shopId, g.platform, g.bizDate, writtenIds, now, 'daily');
    pruned += pr.pruned;
    pruneFailed += pr.failed;
  }

  const out = {
    shop_id: shopId,
    shape: DISH_SHAPES.S,
    written,
    pruned,          // R586：被清掉的旧残留行数（重导时菜变少会出现）
    pruneFailed,     // R586：清理失败组数；>0 表示"可能有旧行残留"，前端应如实提示
    groups: groups.map((g) => ({ platform: g.platform, bizDate: g.bizDate, count: g.rows.length })),
    byChannel: summary.byChannel,
    totals: { qty: summary.totalQty, amountFen: summary.totalAmountFen },
    nonInt: summary.nonInt,
    refunds: summary.refunds,
    client_request_id: clientRequestId || '',
  };

  if (clientRequestId) {
    try {
      await common.audit.writeAudit(db, {
        action: 'IMPORT_DSI1', operator_type: 'user', operator_id: userId, shop_id: shopId,
        after_data: out,
        idempotency_key: common.idempotency.shopKey(shopId, clientRequestId),
      });
    } catch (e) { /* 审计失败不阻断主流程 */ }
  }
  return ok(out);
}

// shop_switch upsert（唯一键 shop_id + switch_key；沿用 saveShopSetting 同款写法，零新建集合）
async function upsertSwitch(db, shopId, key, value, now) {
  const res = await db.collection('shop_switch')
    .where({ shop_id: shopId, switch_key: key, is_deleted: false })
    .limit(1).get();
  const row = (res && res.data && res.data[0]) || null;
  if (row) {
    await db.collection('shop_switch').doc(row._id).update({ data: { value, updated_at: now } });
  } else {
    await db.collection('shop_switch').add({
      data: { shop_id: shopId, switch_key: key, value, created_at: now, updated_at: now, is_deleted: false },
    });
  }
}
