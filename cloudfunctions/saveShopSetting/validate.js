// cloudfunctions/saveShopSetting/validate.js —— 入参校验（纯函数）。
// 入参 { shop_id, name?, remark?, switches:{inventory,amortize}? }。
const { ERROR_CODES, indicatorRef, DIAG_ENUM } = require('./common');

function validateInput(event) {
  const err = (m) => ({ error: ERROR_CODES.INVALID_PARAM, msg: m });
  if (!event || typeof event !== 'object') return err('event 必须是对象');
  const src = event.input || event;
  if (typeof src.shop_id !== 'string' || !src.shop_id) return err('shop_id 必须是非空字符串');

  // 🔴 三态语义（2026-09-20 修）：undefined = 调用方没传 → **不动库**；
  //    '' = 显式清空；非字符串 = 归一 ''（既有语义不变）。
  //    起因：月度录入页只切换核算口径时不传 name，被归一成 '' 写库 → **店铺名被清空**；
  //    而旧注释写着"不清空已有名"，实现与注释不符。此处与 switches 的 null 语义对齐。
  const name = src.name === undefined ? undefined : ((typeof src.name === 'string') ? src.name : '');
  const remark = src.remark === undefined ? undefined : ((typeof src.remark === 'string') ? src.remark : '');

  let switches = { inventory: null, amortize: null };
  if (src.switches && typeof src.switches === 'object') {
    const s = src.switches;
    if (s.inventory !== undefined && typeof s.inventory !== 'boolean') return err('switches.inventory 必须是 boolean');
    if (s.amortize !== undefined && typeof s.amortize !== 'boolean') return err('switches.amortize 必须是 boolean');
    switches = { inventory: s.inventory === undefined ? null : s.inventory, amortize: s.amortize === undefined ? null : s.amortize };
  }

  // round115：业态 / 城市层级 —— M1 结果页取「行业参考带」的输入（M1 此前**完全没有**这两个值，
  //   而参考带是分业态 × 分城市层级的 ⇒ 没有它们对照就只能瞎给）。
  // 🔴 三态语义与 name 一致：undefined = 调用方没传 → **不动库**；'' / null = 显式清空；
  //    其余非白名单值 = **报错**（fail-closed，不静默归一 —— 否则会悄悄改掉用户的选择）。
  // ⚠️ 枚举**从 indicatorRef 单源取**，本文件不另抄一份（抄了必漂）。
  let bizType;
  if (src.biz_type !== undefined) {
    if (src.biz_type === '' || src.biz_type === null) bizType = '';
    else if (typeof src.biz_type === 'string' && indicatorRef.BIZ_KEYS.indexOf(src.biz_type) >= 0) bizType = src.biz_type;
    else return err('biz_type 必须是 ' + indicatorRef.BIZ_KEYS.join(' / ') + ' 之一');
  }
  let cityTier;
  if (src.city_tier !== undefined) {
    if (src.city_tier === '' || src.city_tier === null) cityTier = '';
    else if (typeof src.city_tier === 'string' && indicatorRef.CITY_KEYS.indexOf(src.city_tier) >= 0) cityTier = src.city_tier;
    else return err('city_tier 必须是 ' + indicatorRef.CITY_KEYS.join(' / ') + ' 之一');
  }

  // 🔴 R977（李老师 2026-12-26）：营业面积（㎡）—— 店铺固定属性，月度盈利核算用「月营业额 ÷ 面积」算坪效。
  //   三态与 name 一致：undefined = 调用方没传 → 不动库；'' / null = 显式清空；正数（≤10000，一位小数）= 写入。
  //   面积进了结果页的除数 ⇒ 非法值 fail-closed（不静默归一成 0，否则坪效会除零出 Infinity）。
  let areaSqm;
  if (src.area_sqm !== undefined) {
    if (src.area_sqm === '' || src.area_sqm === null) areaSqm = null;
    else if (typeof src.area_sqm === 'number' && Number.isFinite(src.area_sqm) && src.area_sqm > 0 && src.area_sqm <= 10000) {
      areaSqm = Math.round(src.area_sqm * 10) / 10;
    } else return err('area_sqm 必须是 0~10000 之间的数字（单位：㎡）');
  }

  // round156：列表置顶（店铺级偏好）。
  //   🔴 落点为什么是 `shop` 文档：M3 v1.1 红线「**零新建集合**」。置顶是"这家店的偏好"，
  //     与 name/biz_type/city_tier 同为店铺级配置 —— 复用既有单条文档，不新增集合、不新增云函数。
  //   ⚠️ 为什么不把 pinned 写在成本卡记录上：M3 成本卡是**版本模型（只 INSERT 不 UPDATE）**，
  //     置顶若写进卡记录就得插一个新版本 ⇒ 每置顶一次多一版历史，纯污染。
  //   三态语义与 name 一致：undefined = 调用方没传 → **不动库**；[] = 显式清空；非数组 = 报错。
  const PIN_LIMIT = 50;   // 置顶是偏好不是数据：超上限**截断**而不是报错（老板不该为此看到红字）
  function normPinList(v, field) {
    if (v === undefined) return { ok: true, value: undefined };
    if (v === null || !Array.isArray(v)) return { ok: false, msg: field + ' 必须是字符串数组' };
    const seen = [];
    for (let i = 0; i < v.length; i++) {
      if (typeof v[i] !== 'string') return { ok: false, msg: field + ' 的元素必须是字符串' };
      const s = v[i].trim();
      if (s && seen.indexOf(s) < 0) seen.push(s);   // 去重 + 去空（顺序 = 用户点选的先后）
    }
    return { ok: true, value: seen.slice(0, PIN_LIMIT) };
  }
  const pc = normPinList(src.pinned_cards, 'pinned_cards');
  if (!pc.ok) return err(pc.msg);
  const pm = normPinList(src.pinned_materials, 'pinned_materials');
  if (!pm.ok) return err(pm.msg);

  // M3.17（批次 D）：外卖平台参数默认值（JSON 字符串，可选）。
  //   三态：undefined = 不传不动库；null = 清掉该 switch 行；字符串 = 存 shop_switch.value。
  let takeawayParams;
  if (src.takeaway_params !== undefined) {
    if (src.takeaway_params === null) takeawayParams = null;
    else if (typeof src.takeaway_params === 'string') takeawayParams = src.takeaway_params;
    else return err('takeaway_params 必须是 JSON 字符串');
  }

  // M3.21（批次 E）：本月在售菜品数（对账覆盖率分母，可选）。
  //   三态：undefined = 不传不动库；null = 清掉该 switch 行；非负整数 = 存 shop_switch.value（数字字符串）。
  let menuDishCount;
  if (src.menu_dish_count !== undefined) {
    if (src.menu_dish_count === null) menuDishCount = null;
    else if (Number.isInteger(src.menu_dish_count) && src.menu_dish_count >= 0) menuDishCount = String(src.menu_dish_count);
    else return err('menu_dish_count 必须是非负整数');
  }

  // R272：自助餐线本月食材消耗总额（分，可选）。
  //   三态：undefined = 不传不动库；null = 清掉该 switch 行；非负整数 = 存 shop_switch.value（数字字符串，单位分）。
  let buffetFoodCostTotal;
  if (src.buffet_food_cost_total !== undefined) {
    if (src.buffet_food_cost_total === null) buffetFoodCostTotal = null;
    else if (Number.isInteger(src.buffet_food_cost_total) && src.buffet_food_cost_total >= 0) buffetFoodCostTotal = String(src.buffet_food_cost_total);
    else return err('buffet_food_cost_total 必须是非负整数（单位：分）');
  }

  // ===== A20（2026-11-05 · 规范 §12.3）：诊断补录 =====
  //   M1 能自动算 65 分；剩下 35 分靠这几个**客观可核验**的值：去年同期客流 / 平台口碑分 / 差评趋势 /
  //   商圈五档 / 剩余租期 / 借贷三档 / 账面现金。
  //   落点 `shop.diag_facts`：这些都是**店铺时点属性**（不是月度发生额），与 biz_type/city_tier 同级。
  //   🔴 零新建集合、零新建云函数 —— 复用本函数已有的白名单 patch（未传键一律不动库）。
  //   三态：undefined = 不动；null = 整块清空；object = **逐键合并**（缺键不动，null 清空该键）。
  //   ⚠️ 枚举从 `common.DIAG_ENUM` 单源取（引擎打分认同一张表），本文件**不得自抄**。
  let diagFacts;
  if (src.diag_facts !== undefined) {
    if (src.diag_facts === null) {
      diagFacts = null;
    } else if (typeof src.diag_facts !== 'object' || Array.isArray(src.diag_facts)) {
      return err('diag_facts 必须是对象');
    } else {
      const df = src.diag_facts;
      const out = {};
      const takeInt = (k, name, max) => {
        const v = df[k];
        if (v === undefined) return null;
        if (v === null || v === '') { out[k] = null; return null; }
        if (!Number.isInteger(v) || v < 0 || v > max) return `${name} 必须是 0~${max} 的整数`;
        out[k] = v; return null;
      };
      const takeEnum = (k, name, list) => {
        const v = df[k];
        if (v === undefined) return null;
        if (v === null || v === '') { out[k] = null; return null; }
        if (typeof v !== 'string' || list.indexOf(v) < 0) return `${name} 必须是 ${list.join(' / ')} 之一`;
        out[k] = v; return null;
      };
      // 🔴 R614 补丁（2026-11-06 真机反馈）：原白名单只有 7 个旧字段，而 R612/R614 新增的
      //   `revenue_trend_feel` / `member_ratio_pct` / `renew_increase_pct` / `food_safety_event`
      //   **一个都没登记**。takeInt/takeEnum 只把白名单内的 key 写进 out ⇒ 这四个键被**静默丢弃**：
      //   前端提交了、toast 也提示「已保存」、库里一个字没写。真机表现 =「补录完保存，数字一点没变」。
      //   同时删掉 `traffic_last_year` —— 该字段 R614 已废弃（老板统计不出人次），留着会误导后人。
      // 营收趋势（主观三档）：账不满 13 个月、算不出精确同比时的兜底
      let e = takeEnum('revenue_trend_feel', 'revenue_trend_feel', DIAG_ENUM.revenueFeel);
      if (e) return err(e);
      // 会员销售占比（%）：0~100，**不进评分**，只在结论页做展示判级
      e = takeInt('member_ratio_pct', 'member_ratio_pct', 100);
      if (e) return err(e);
      // 剩余租期（月）：上限 600（50 年），不足 0 无意义
      e = takeInt('lease_months_left', 'lease_months_left', 600);
      if (e) return err(e);
      // 账面现金（分）：上限 100 亿分（1 亿元）—— 再高不是这家店的钱
      e = takeInt('cash_on_hand_fen', 'cash_on_hand_fen', 10000000000);
      if (e) return err(e);
      // 🔴 R773：每月还账（分）。**空 = 没填（这项不判），0 = 明确没有** —— 两者语义不同，都允许。
      //   上限同现金（1 亿元）；这笔钱进「现金可撑月数」分母（经营亏损 + 月供本金）。
      e = takeInt('monthly_repay_fen', 'monthly_repay_fen', 10000000000);
      if (e) return err(e);
      // 🔴 R773：顾客卡里没消费的余额（分）。空 = 不判；0 = 明确没做过储值。
      e = takeInt('stored_balance_fen', 'stored_balance_fen', 10000000000);
      if (e) return err(e);
      e = takeEnum('review_trend', 'review_trend', DIAG_ENUM.reviewTrend);
      if (e) return err(e);
      e = takeEnum('business_district', 'business_district', DIAG_ENUM.businessDistrict);
      if (e) return err(e);
      e = takeEnum('debt_level', 'debt_level', DIAG_ENUM.debtLevel);
      if (e) return err(e);
      // 口碑分：0~5，保留一位小数（平台都是 4.x 这种精度）
      if (df.rating !== undefined) {
        const rv = df.rating;
        if (rv === null || rv === '') out.rating = null;
        else if (typeof rv !== 'number' || !Number.isFinite(rv) || rv < 0 || rv > 5) return err('rating 必须是 0~5 的数字');
        else out.rating = Math.round(rv * 10) / 10;
      }
      // 续租涨幅（%）：0~500，允许一位小数；留空 = 不判（R6「租约断崖」三条件之一，缺它永远判不了）
      if (df.renew_increase_pct !== undefined) {
        const kv = df.renew_increase_pct;
        if (kv === null || kv === '') out.renew_increase_pct = null;
        else if (typeof kv !== 'number' || !Number.isFinite(kv) || kv < 0 || kv > 500) return err('renew_increase_pct 必须是 0~500 的数字');
        else out.renew_increase_pct = Math.round(kv * 10) / 10;
      }
      // 重大食安：**三态**（true 有 / false 无 / null 未填）。
      //   🔴 未填必须是 null，不能是 false —— 引擎把 false 当「确认没有」，把 null 当「未判定」；
      //   混用会把「没填」谎报成「查过没问题」，那是这套模型最危险的谎。
      if (df.food_safety_event !== undefined) {
        const fv = df.food_safety_event;
        if (fv === null) out.food_safety_event = null;
        else if (typeof fv !== 'boolean') return err('food_safety_event 必须是 true / false / null');
        else out.food_safety_event = fv;
      }
      diagFacts = out;
    }
  }

  return {
    error: null,
    shop_id: src.shop_id,
    name, remark, switches,
    biz_type: bizType, city_tier: cityTier,
    area_sqm: areaSqm,
    pinned_cards: pc.value, pinned_materials: pm.value,
    takeaway_params: takeawayParams,
    menu_dish_count: menuDishCount,
    buffet_food_cost_total: buffetFoodCostTotal,
    diag_facts: diagFacts,
    input: { client_request_id: src.client_request_id || '' },
  };
}

module.exports = { validateInput, ERROR_CODES };