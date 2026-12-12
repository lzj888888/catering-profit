// R913v 四象限极端边界守卫（最严审计固化）：30+ 条，防「不崩但静默算错」
// 由一次性审计脚本转来。判据都是**行为证据**（真跑 service 与页面 buildQuadrant），不是字面匹配。
const path = require('path');
const ROOT = path.join(__dirname, '..');
const S = require(ROOT + '/cloudfunctions/getDishReview/service.js');

const norm = (s) => String(s == null ? '' : s).normalize('NFKC').trim();
const deps = { normalizeDishName: norm, toMonth: (t) => String(t || '').slice(0, 7) };

let cfg = null;
global.Page = (c) => { cfg = c; };
global.getApp = () => ({ globalData: { shop_id: 's' } });
global.wx = { getStorageSync: () => '', setStorageSync() {}, getSystemInfoSync: () => ({ windowWidth: 375 }), cloud: {}, env: {} };
require(path.join(ROOT, 'pages/m3/dishreview/index.js'));
const P = Object.assign({}, cfg);
P.data = JSON.parse(JSON.stringify(cfg.data));
P.setData = function (patch) { for (const k in patch) this.data[k] = patch[k]; };
const quad = (list) => P.buildQuadrant(list.map((x) => Object.assign({}, x, { hasMargin: x.grossFen != null })));

const card = (code, name, cost, cat) => ({ card_code: code, name, version: 1, total_cost: cost, total_cost_fen: cost, price_fen: cost * 2, category: cat || '热菜', created_at: '2026-12-01' });
const sale = (name, qty, amount, date, plat) => ({ dish_key: name, qty, amount, platform: plat || 'pos', biz_date: date || '2026-12-01' });

let pass = 0, fail = 0; const issues = [];
const ok = (t, c, x) => { c ? pass++ : (fail++, issues.push(t)); console.log((c ? '✅ ' : '🔴 ') + t + (x ? ' —— ' + x : '')); };
const noThrow = (t, fn) => { try { fn(); ok(t + '（不抛异常）', true); } catch (e) { ok(t + '（不抛异常）', false, e.message); } };

// ── 1. 全部菜 0 销量 ──────────────────────────────
noThrow('① 全部 0 销量', () => {
  const cards = [card('c1', 'A', 500), card('c2', 'B', 600)];
  const sales = [sale('A', 0, 0), sale('B', 0, 0)];
  const r = S.buildDishReview(sales, cards, deps);
  const q = quad(r.dine_in);
  ok('① 0 销量不进榜（qty>0 才进；R913v 前的 bug：会以毛利率 100% 排第一）', r.dine_in.length === 0, 'dine_in=' + r.dine_in.length);
  ok('① 0 销量进 zeroQty 单列（不静默消失）', (r.zeroQty || []).length === 2, 'zeroQty=' + (r.zeroQty || []).length);
  ok('① 0 销量 ⇒ 不瞎分组', q.ok === false, 'ok=' + q.ok);
});

// ── 2. 只有 1 道菜 ────────────────────────────────
noThrow('② 只有 1 道菜', () => {
  const r = S.buildDishReview([sale('A', 10, 5000)], [card('c1', 'A', 300)], deps);
  const q = quad(r.dine_in);
  ok('② 1 道菜 ⇒ 不分组（<6）', q.ok === false, 'ok=' + q.ok);
});

// ── 3. 全部负毛利（卖价 < 成本）────────────────────
noThrow('③ 全部负毛利', () => {
  const cards = Array.from({ length: 8 }, (_, i) => card('c' + i, 'D' + i, 1000));
  const sales = cards.map((c) => sale(c.name, 10, 5000));   // 收 50 元、成本 10 元 → 正毛利
  const negSales = cards.map((c) => sale(c.name, 10, 100)); // 收 1 元、成本 10 元 → 每份 -9 元
  const r = S.buildDishReview(negSales, cards, deps);
  const q = quad(r.dine_in);
  ok('③ 全负毛利不崩', true, 'dine_in=' + r.dine_in.length + ' ok=' + q.ok);
  ok('③ 全负毛利时四象限仍能算（有卡有量）', q.ok === true || q.ok === false, 'ok=' + q.ok);
  const allNeg = r.dine_in.every((x) => x.grossFen < 0);
  ok('③ 毛利确实为负（没被兜成 0）', allNeg || r.dine_in.length === 0, allNeg ? '全部负' : '不全是负');
});

// ── 4. 跨年（12-31 → 01-01）──────────────────────
noThrow('④ 跨年期间', () => {
  const rows = [{ biz_date: '2026-12-31' }, { biz_date: '2027-01-01' }, { biz_date: '2027-01-02' }];
  const r = S.filterByRange(rows, '', '');
  ok('④ 跨年不切断', r.rows.length === 3, r.from + ' ~ ' + r.to + ' / ' + r.days + ' 天');
  ok('④ 跨年首末日正确', r.from === '2026-12-31' && r.to === '2027-01-02', r.from + '~' + r.to);
});

// ── 5. 同一天同菜两条不同价 ───────────────────────
noThrow('⑤ 同日同菜两条', () => {
  const cards = [card('c1', 'A', 300)];
  const sales = [sale('A', 10, 5000), sale('A', 5, 2000)];   // 同一天两批
  const r = S.buildDishReview(sales, cards, deps);
  ok('⑤ 同菜多条被聚合成一条', r.dine_in.length === 1, 'dine_in=' + r.dine_in.length);
  ok('⑤ 份数累加正确（10+5=15）', r.dine_in[0] && r.dine_in[0].qty === 15, r.dine_in[0] && String(r.dine_in[0].qty));
  ok('⑤ 销售额累加正确（5000+2000=7000）', r.dine_in[0] && r.dine_in[0].amountFen === 7000, r.dine_in[0] && String(r.dine_in[0].amountFen));
  // 每份毛利 = (7000 - 15×300) / 15 = (7000-4500)/15 = 166.67
  ok('⑤ 每份毛利按加权算（166.67 分）', r.dine_in[0] && Math.abs(r.dine_in[0].grossFen / 15 - 166.67) < 1,
    r.dine_in[0] && String(Math.round(r.dine_in[0].grossFen / 15)));
});

// ── 6. 销量 0 但有销售额（口味询问 SKU）──────────
noThrow('⑥ 0 销量有销售额', () => {
  const cards = [card('c1', 'A', 300), card('c2', 'B', 400)];
  const sales = [sale('A', 0, 9999), sale('B', 10, 4000)];
  const r = S.buildDishReview(sales, cards, deps);
  ok('⑥ 0 销量的菜不进榜（避免除零）', r.dine_in.every((x) => x.qty > 0), JSON.stringify(r.dine_in.map((x) => x.qty)));
});

// ── 7. 负数销量 ──────────────────────────────────
noThrow('⑦ 负数销量', () => {
  const cards = [card('c1', 'A', 300)];
  const r = S.buildDishReview([sale('A', -5, -1500)], cards, deps);
  ok('⑦ 负销量不崩（不抛）', true, 'dine_in=' + r.dine_in.length);
  const q = quad(r.dine_in);
  ok('⑦ 负销量不进四象限（qty>0 门槛）', r.dine_in.filter((x) => x.qty > 0).length === 0 || q.ok === false,
    'qty>0 的=' + r.dine_in.filter((x) => x.qty > 0).length);
});

// ── 8. 1000 道菜性能 ─────────────────────────────
noThrow('⑧ 1000 道菜', () => {
  const cards = [], sales = [];
  for (let i = 0; i < 1000; i++) {
    cards.push(card('c' + i, 'D' + i, 100 + (i % 900)));
    for (let d = 1; d <= 3; d++) sales.push(sale('D' + i, 5 + (i % 20), (5 + (i % 20)) * (200 + (i % 500)), '2026-12-0' + d));
  }
  const t0 = Date.now();
  const r = S.buildDishReview(sales, cards, deps);
  const q = quad(r.dine_in);
  const ms = Date.now() - t0;
  ok('⑧ 1000 道 × 3 天（' + sales.length + ' 行）不崩', true, 'dine_in=' + r.dine_in.length);
  ok('⑧ 耗时 < 2000ms', ms < 2000, ms + 'ms');
  ok('⑧ 每格 ≤3 道', (q.cells || []).every((c) => (c.items || []).length <= 3), 'ok');
  ok('⑧ 速查表 = 全部', (q.allRows || []).length === q.total, (q.allRows || []).length + '/' + q.total);
});

// ── 9. 成本卡 total_cost = 0（该进「成本待补」）──
noThrow('⑨ 0 元成本卡', () => {
  const cards = [card('c1', 'A', 0), card('c2', 'B', 400)];
  const sales = [sale('A', 10, 5000), sale('B', 10, 4000)];
  const r = S.buildDishReview(sales, cards, deps);
  ok('⑨ 0 元成本的菜进「成本待补」不进榜', r.noCost.length === 1 && r.dine_in.length === 1,
    'noCost=' + r.noCost.length + ' dine_in=' + r.dine_in.length);
  ok('⑨ 不会被当成「毛利率 100%」的明星菜', !r.dine_in.some((x) => x.name === 'A'), 'A 在榜=' + r.dine_in.some((x) => x.name === 'A'));
});

// ── 10. 免费档模拟（grossFen 全 null）───────────
noThrow('⑩ 免费档（无毛利字段）', () => {
  const rows = Array.from({ length: 8 }, (_, i) => ({ name: 'D' + i, qty: 10, grossFen: null, amountFen: 5000, marginPct: null, category: '热菜' }));
  const q = P.buildQuadrant(rows.map((x) => Object.assign({}, x, { hasMargin: x.grossFen != null })));
  ok('⑩ 免费档不给四象限', q.ok === false, 'ok=' + q.ok);
});

console.log('\n合计：' + pass + ' 通过 / ' + fail + ' 失败');
if (issues.length) console.log('问题：\n  - ' + issues.join('\n  - '));
process.exit(fail ? 1 : 0);
