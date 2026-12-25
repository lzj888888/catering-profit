// cloudfunctions/getCardVersions/index.js —— 批次 4 · M3 成本卡版本历史（Controller 层 · 读）
//
// 返回指定 card_code 的**全部历史版本**（倒序，版本号大者在前），每版含总成本 + 明细行快照。
// ⚠️ 只读、只 INSERT 不 UPDATE 的版本模型下，历史版本永不改写，天然符合"SNAPSHOT_IMMUTABLE"语义。
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const common = require('./common');                 // 扁平派生副本（sync_common 生成）
const { resolveAuth, assertShopAccess } = common;
const { ERROR_CODES, ok, fail } = common;
const { makeAdapter } = common.dataAdapter;
const { cardToOut, lineToOut } = require('./service');
const { validateInput } = require('./validate');

exports.main = async (event) => {
  const ctx = cloud.getWXContext();
  const auth = await resolveAuth(ctx, db);
  if (auth.error) return fail(auth.error);
  const userId = auth.user.id;

  const shopId = event && event.shop_id;
  const owner = await assertShopAccess(db, shopId, userId, 'm3_edit');
  if (owner.error) return fail(owner.error, owner.msg);

  const v = validateInput(event);
  if (v.error) return fail(v.error, v.msg);

  const da = makeAdapter(db);
  // 🔴 R297-⑥（审计 M3-B12）：`shop_cost_card` 是版本模型（只 INSERT 不 UPDATE）⇒ 本查询要的是
  //   **该 card_code 的全部历史版本**，`list()` 单页上限 1000 会让版本历史**静默少版**。
  //   与 getCostCard/index.js:41-44 的 R157 判据同源。
  //   ⚠️ 下一行的明细行查询（by `cost_card_row_id`）**保持 `list`**：它是唯一键过滤、行数即该版配方行数，
  //      与 getCostCard/index.js:19 口径一致 ⇒ 不在此处扩大改动面。
  const cardsRes = await da.listAll('shop_cost_card', { shop_id: shopId, card_code: v.card_code });
  const rows = ((cardsRes && cardsRes.data) || []).sort((a, b) => (b.version || 0) - (a.version || 0));

  const list = [];
  for (const card of rows) {
    const lineRes = await da.list('shop_cost_card_line', { shop_id: shopId, cost_card_row_id: card._id });
    const out = cardToOut(card);
    out.lines = ((lineRes && lineRes.data) || []).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0)).map(lineToOut);
    list.push(out);
  }

  return ok({
    shop_id: shopId,
    card_code: v.card_code,
    list,
    client_request_id: v.input.client_request_id || '',
  });
};

exports.ER = ERROR_CODES;