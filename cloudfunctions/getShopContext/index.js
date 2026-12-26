// cloudfunctions/getShopContext/index.js —— 批次 4 · 店铺上下文（Controller 层 · 读）
//
// 返回：当前用户默认店铺 + 服务端权威开关（库存/摊销）+ 店铺名/备注。管理入口 / 月度 / 设置页共用。
// 鉴权中间件（批次 0）→ 校验 → 读用户第一个活跃店铺 → 读 shop_switch → 映射出参。

const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');                 // 扁平派生副本（sync_common 生成）
const { resolveAuth, genId, defaultShopId, isDuplicateKeyError } = common;
const { ERROR_CODES, ok, fail } = common;
const { makeAdapter } = common.dataAdapter;
const { nowUtc } = common.utilTime;
const { switchesFromRows, takeawayParamsFromRows, menuDishCountFromRows } = require('./service');
const { validateInput } = require('./validate');

exports.main = async (event) => {
  const ctx = cloud.getWXContext();

  // ===== 1. 鉴权中间件（批次 0）=====
  const auth = await resolveAuth(ctx, db);
  if (auth.error) return fail(auth.error);
  const userId = auth.user.id;

  const v = validateInput(event);
  if (v.error) return fail(v.error, v.msg);

  const da = makeAdapter(db);

  // 🔴 R912（成本录入员）：先查「我作为 active 成员加入的店」——成员**绝不**走 owner 的自动建档分支，
  //   否则员工首次打开会自己长出一家空店，随后所有 M3 录入都写进自己的空店（静默错库）。
  //   多店成员用 wantedId 锁定目标店；单店成员取第一条。命中即返回同形出参 + role/is_member。
  const wantedId0 = v.shop_id || '';
  let memberShop = null;
  try {
    const mr = await db.collection('shop').where({
      'members.user_id': userId, 'members.status': 'active', is_deleted: false,
    }).limit(10).get();
    const rows = (mr && mr.data) || [];
    // 🔴 R912 真机实证（2026-12-25）：前端 `utils/api.js::call` 会给**所有**云函数自动注入
    //   `app.globalData.shop_id`。员工接受邀请那一刻，本地缓存的仍是「自己默认店」的 shop_id；
    //   若严格按 wantedId0 过滤成员店，这里必然 miss ⇒ 掉到下方 owner 分支 ⇒ 员工又被指回自己的空店，
    //   随后所有 M3 录入静默写进员工自己的店（老板端看不到，且无任何报错）。
    //   ⇒ 成员身份优先：wantedId0 命中成员店则用之，否则一律回退第一条成员店，绝不被旧 shop_id 拽回 owner 分支。
    memberShop = (wantedId0 && rows.find((s) => (s.shop_id || s.id) === wantedId0))
      || (rows[0] || null);
  } catch (e) {
    memberShop = null;
  }
  if (memberShop) {
    const mem = common.activeMemberOf(memberShop, userId);
    const sid = memberShop.shop_id || memberShop.id;
    const swRes = await da.list('shop_switch', { shop_id: sid });
    const swRows = (swRes && swRes.data) || [];
    return ok({
      user_id: userId,
      shop_id: sid,
      shop_name: memberShop.name || '',
      shop_remark: memberShop.remark || '',
      // R977：营业面积（㎡）—— 月度核算算坪效用；未填给 0（前端按「填面积后出」呈现，不当真值）
      shop_area_sqm: Number(memberShop.area_sqm) > 0 ? Number(memberShop.area_sqm) : 0,
      no_shop: false,
      switches: switchesFromRows(swRows),
      takeaway_params: takeawayParamsFromRows(swRows),
      menu_dish_count: menuDishCountFromRows(swRows),
      pinned_cards: Array.isArray(memberShop.pinned_cards) ? memberShop.pinned_cards : [],
      pinned_materials: Array.isArray(memberShop.pinned_materials) ? memberShop.pinned_materials : [],
      diag_facts: (memberShop.diag_facts && typeof memberShop.diag_facts === 'object' && !Array.isArray(memberShop.diag_facts))
        ? memberShop.diag_facts : {},
      is_new_shop: false,
      role: (mem && mem.role) || 'cost_clerk',
      is_member: true,
      client_request_id: v.input.client_request_id || '',
    });
  }

  // ===== 2. 取店铺（**仅**「从未建过店」的新用户才自动建档）=====
  // 🔴 R470：**必须认调用方传的 shop_id**。
  //   原来只取「该用户名下第一家」（data[0]）⇒ 前端切店铺只是本地改了 shop_id，云端每次仍回第一家
  //   ⇒ 界面表现「有『已切换』提示、但店名不变」；更严重的是**读写分叉**：
  //   写操作（saveLedger 等）带的是新 id，读回来的却是第一家 ⇒ 老板以为在 B 店，看到的是 A 店数据。
  //   归属校验不能省：`shop_id` 由客户端传入，必须同时按 user_id 过滤，否则等于越权读别家。
  // ⚠️ 取值必须用 `v.shop_id`：本函数的 `validate.js` 把 shop_id 放在**返回值顶层**，
  //   `v.input` 里只有 client_request_id（见 validate.js:9-10）。R470 第一版写成
  //   `v.input.shop_id` ⇒ 恒 undefined ⇒ 回落第一家 ⇒ 修了等于没修（真机复测仍切不动）。
  const wantedId = v.shop_id || '';
  let shop = null;
  if (wantedId) {
    const oneRes = await da.list('shop', { shop_id: wantedId, user_id: userId });
    shop = (oneRes && oneRes.data && oneRes.data[0]) || null;
    // 传了但不属于本人 / 已删 ⇒ 不猜也不报错，走下面的兜底（回第一家，或落到 no_shop 分支）
  }
  if (!shop) {
    const shopsRes = await da.list('shop', { user_id: userId });
    shop = (shopsRes && shopsRes.data && shopsRes.data[0]) || null;
  }
  let created = false;

  // 🔴 R208：**必须先分清「从未建店的新用户」与「主动删空的老用户」**，两者处理完全不同。
  //   背景：R208 起放开「删除最后一家店」（免费档否则永久锁死，见 manageShop/service.js::decideDelete）。
  //   放开后若这里仍无条件 autoProvision，会同时炸出两个坑：
  //     坑 A（体验）：用户删完店，下一秒进任何页面 ⇒ 这里又插一个「我的店铺」⇒ 删除形同没删。
  //     坑 B（🔴🔴 全站不可用 —— 这条会致命）：`defaultShopId(userId)` 是**确定性** `_id`，
  //        而软删**不物理删文档**（`is_deleted=true` 仍在库）⇒ 同 `_id` 再 insert 必撞键
  //        ⇒ 走下面的 catch（isDuplicateKeyError）⇒ `created=false`
  //        ⇒ 回读仍为空（文档是软删态，不在 is_deleted=false 列表里）
  //        ⇒ `fail('店铺初始化失败（并发冲突后回读为空）')` ⇒ **用户此后所有页面全部报错**。
  //   ⇒ 二者用「该 user_id 名下是否**曾经存在**过店铺（含软删）」区分，**只有全新用户才兜底建店**。
  if (!shop) {
    const everRes = await da.listIncludingDeleted('shop', { user_id: userId });
    const everHad = (everRes && everRes.data && everRes.data.length > 0);
    if (everHad) {
      // ⚠️ 用户是自己把店铺清空（或最后一家被删）⇒ **不自动建**，返回「无店铺」状态，
      //    交前端店铺页引导新建一个，其免费额度（used=0）也正好还剩着。
      //    出参结构与正常返回**同形**（开关/偏好给默认值），前端无需分支处理。
      return ok({
        // 🔴 R858：无店铺态也要带 user_id —— 新用户可能先把店删空，
        //   但「我的 ID」必须任何时候都能看到（售后靠它对上人）。
        user_id: userId,
        shop_id: '',
        shop_name: '',
        shop_remark: '',
        shop_area_sqm: 0,
        switches: switchesFromRows([]),
        takeaway_params: takeawayParamsFromRows([]),
        menu_dish_count: menuDishCountFromRows([]),
        pinned_cards: [],
        pinned_materials: [],
        no_shop: true,
        is_new_shop: false,
        role: 'owner',
        is_member: false,
        client_request_id: v.input.client_request_id || '',
      });
    }
  }
  if (!shop) {
    // 🔴 A6b 兜底（2026-09-19 真云实测 `shop.idx_shop_user` **非** unique：
    //    同一 user_id 连插两次都成功 ⇒ 「先查后建」在并发下会建出两个店）。
    //    修法 = 键格式复用**单源** `common.defaultShopId(userId)`（确定性 `_id`）：
    //    第二个并发请求必然撞 `_id` 被库拒，而不是靠"我先查过一遍"。
    //    ⚠️ 撞键后**必须回读**；回读仍为空 ⇒ fail-closed（不猜、不硬返回假 shop_id）。
    const id = defaultShopId(userId);
    try {
      await da.insert('shop', {
        _id: id, id, shop_id: id, user_id: userId, name: '我的店铺', remark: '', created_at: nowUtc(),
      });
      created = true;
    } catch (e) {
      if (!isDuplicateKeyError(e)) {
        return fail(ERROR_CODES.SYSTEM_ERROR, (e && (e.msg || e.message)) || '店铺初始化失败');
      }
      created = false; // 并发方已建好
    }
    const again = await da.list('shop', { user_id: userId });
    shop = (again && again.data && again.data[0]) || null;
    if (!shop) return fail(ERROR_CODES.SYSTEM_ERROR, '店铺初始化失败（并发冲突后回读为空）');
  }
  const shopId = shop.shop_id || shop.id;

  // ===== 3. 读服务端权威开关 =====
  const swRes = await da.list('shop_switch', { shop_id: shopId });
  const swRows = (swRes && swRes.data) || [];
  const switches = switchesFromRows(swRows);
  const takeawayParams = takeawayParamsFromRows(swRows);
  const menuDishCount = menuDishCountFromRows(swRows);

  return ok({
    // 🔴 R858：user_id 供「我的」页显示（售后凭据：老板报这个 ID 就能查到他）
    user_id: userId,
    shop_id: shopId,
    shop_name: shop.name || '',
    shop_remark: shop.remark || '',
    // R977：营业面积（㎡）—— 店铺设置里填一次，月度核算算坪效（月营业额 ÷ 面积）；未填给 0
    shop_area_sqm: Number(shop.area_sqm) > 0 ? Number(shop.area_sqm) : 0,
    // R208：无店铺状态的显式标志（契约键**恒存在**，新用户建档路径恒为 false ⇒ 前端不必辨空）
    no_shop: false,
    switches,
    // M3.17（批次 D）：外卖平台参数默认值（JSON 字符串；缺省 '' 由前端 parse 兜底）
    takeaway_params: takeawayParams,
    // M3.21（批次 E）：本月在售菜品数（缺省 null = 未填）
    menu_dish_count: menuDishCount,
    // round156：列表置顶（店铺级偏好，同 biz_type/city_tier 一样随上下文下发）。
    //   存量店铺没有这两个字段 ⇒ 给 []（fail-soft，不回填、不报错）。
    pinned_cards: Array.isArray(shop.pinned_cards) ? shop.pinned_cards : [],
    pinned_materials: Array.isArray(shop.pinned_materials) ? shop.pinned_materials : [],
    // A20（2026-11-05）：诊断补录 6 项（店铺时点属性）。存量店铺没有 ⇒ 给 {}（fail-soft）。
    //   🔴 缺键在诊断里是「未判定」，不是 0 —— 前端与引擎都按 null 处理。
    diag_facts: (shop.diag_facts && typeof shop.diag_facts === 'object' && !Array.isArray(shop.diag_facts))
      ? shop.diag_facts : {},
    is_new_shop: created,
    role: 'owner',
    is_member: false,
    client_request_id: v.input.client_request_id || '',
  });
};