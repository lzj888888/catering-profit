// utils/demo/store.js —— 示范店独立会话态（R969 三司终裁）
//
// 隔离设计（比「demo_ 前缀缓存」更强）：
//   · **完全不写本地存储**：会话态只留在模块内存单例里；
//     - 页内切页 / 锁屏 / 后台切回 / 下拉刷新 / 断网 ⇒ JS 运行时不重启 ⇒ 保留老板改过的数；
//     - 冷启动 / 小程序被系统销毁 / 切换微信账号 ⇒ 模块重新加载 ⇒ 天然回到原始样例，
//       零缓存损坏、零跨会话残留、零 key 命名冲突、零存储配额失败面。
//   · 所有对象带 isDemo:true / source:'demo'，绝不生成真实 shop_id / user_id / calc_status。
//   · 真店只读真实 store，本模块仅供示范店页面使用；demo 页面零 api.call（由门禁锁定）。
const seed = require('./seed');

let sessionState = null;
let entered = false;

function getState() {
  if (!sessionState) sessionState = seed.createInitialState();
  return sessionState;
}

function reset() {
  sessionState = seed.createInitialState();
  return sessionState;
}

function patch(fn) {
  const st = getState();
  if (typeof fn === 'function') fn(st);
  // 边界锁：任何修改后都强制保留 demo 标记，绝不混入真实归属字段
  st.isDemo = true;
  st.source = 'demo';
  st.demo_version = seed.SEED_VERSION;
  st.rules_version = seed.RULES_VERSION;
  delete st.shop_id;
  delete st.user_id;
  delete st.calc_status;
  return st;
}

// 字段级「↺」恢复单个示范值（比全局重置粒度更细）
function restoreField(section, key) {
  const fresh = seed.createInitialState();
  const st = getState();
  if (section === 'incomeItems' || section === 'expenseItems') {
    const row = st[section] && st[section].find((x) => x.item_key === key);
    const orig = fresh[section] && fresh[section].find((x) => x.item_key === key);
    if (row && orig) { row.amountFen = orig.amountFen; return true; }
    return false;
  }
  if (section === 'materials') {
    const row = st.materials && st.materials.find((x) => x.key === key);
    const orig = fresh.materials && fresh.materials.find((x) => x.key === key);
    if (row && orig) { row.purchase_price_fen = orig.purchase_price_fen; return true; }
    return false;
  }
  if (section === 'cards') {
    const row = st.cards && st.cards.find((x) => x.card_code === key);
    const orig = fresh.cards && fresh.cards.find((x) => x.card_code === key);
    if (row && orig) {
      row.loss_pct = orig.loss_pct; row.aux_fen = orig.aux_fen; row.price_fen = orig.price_fen;
      row.lines = JSON.parse(JSON.stringify(orig.lines));
      return true;
    }
    return false;
  }
  if (section === 'top' && (key === 'directConsumeFen' || key === 'targetProfitFen')) {
    st[key] = fresh[key];
    return true;
  }
  return false;
}

// 单点字段更新（元→分由页面负责，这里只收分整数并做边界校验）
function setItemAmount(section, itemKey, fen) {
  const n = Number(fen);
  if (!Number.isFinite(n) || n < 0) return false;
  const row = (getState()[section] || []).find((x) => x.item_key === itemKey);
  if (!row) return false;
  patch(() => { row.amountFen = Math.round(n); });
  return true;
}

function setMaterialPrice(materialKey, fen) {
  const n = Number(fen);
  if (!Number.isFinite(n) || n <= 0) return false;
  const row = getState().materials.find((x) => x.key === materialKey);
  if (!row) return false;
  patch(() => { row.purchase_price_fen = Math.round(n); });
  return true;
}

function setCardLine(cardCode, index, quantity) {
  const n = Number(quantity);
  if (!Number.isFinite(n) || n < 0) return false;
  const card = getState().cards.find((x) => x.card_code === cardCode);
  if (!card || !card.lines[index]) return false;
  patch(() => { card.lines[index].quantity = Math.round(n); });
  return true;
}

function setCardField(cardCode, field, fen) {
  const n = Number(fen);
  if (!Number.isFinite(n) || n < 0) return false;
  const card = getState().cards.find((x) => x.card_code === cardCode);
  if (!card) return false;
  if (field !== 'price_fen' && field !== 'aux_fen' && field !== 'loss_pct') return false;
  if (field === 'loss_pct' && n > 100) return false;
  patch(() => { card[field] = field === 'loss_pct' ? n : Math.round(n); });
  return true;
}

function setComboPrice(cardCode, fen) {
  const n = Number(fen);
  if (!Number.isFinite(n) || n <= 0) return false;
  const combo = (getState().combos || []).find((x) => x.card_code === cardCode);
  if (!combo) return false;
  patch(() => { combo.price_fen = Math.round(n); });
  return true;
}

// 边界自检（供页面与门禁调用）
function checkBoundary() {
  const st = getState();
  const bad = [];
  if (st.isDemo !== true || st.source !== 'demo') bad.push('missing_demo_flag');
  if ('shop_id' in st || 'user_id' in st || 'calc_status' in st) bad.push('real_tenant_field');
  if (st.demo_version !== seed.SEED_VERSION || st.rules_version !== seed.RULES_VERSION) bad.push('version_drift');
  return { ok: bad.length === 0, bad };
}

// 首次进入标记（冷启动后第一次进入时给「已恢复初始示范数据」提示）
function markEntered() {
  if (entered) return false;
  entered = true;
  return true;
}

module.exports = {
  getState, reset, patch, restoreField,
  setItemAmount, setMaterialPrice, setCardLine, setCardField, setComboPrice,
  checkBoundary, markEntered,
};
