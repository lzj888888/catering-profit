// R913aa 四象限「全局砍菜候选池」守卫（真跑页面 buildQuadrant，不是字面匹配）
// 钉住：池子只收占位菜 / 按毛利额升序 / 样本不足要标 / 空池不显示 / 超 5 条给折叠提示
const path = require('path');
const ROOT = path.join(__dirname, '..');
let cfg = null;
global.Page = (c) => { cfg = c; };
global.getApp = () => ({ globalData: { shop_id: 's' } });
global.wx = { getStorageSync: () => '', setStorageSync() {}, getSystemInfoSync: () => ({ windowWidth: 375 }), cloud: {}, env: {} };
require(path.join(ROOT, 'pages/m3/dishreview/index.js'));
const P = Object.assign({}, cfg);
P.data = JSON.parse(JSON.stringify(cfg.data));
P.setData = function (patch) { for (const k in patch) this.data[k] = patch[k]; };

const row = (name, qty, grossFen) => ({
  name, qty, grossFen, amountFen: grossFen + qty * 300, marginPct: 40,
  category: '', hasMargin: true,
});

let pass = 0, fail = 0;
const t = (n, c, x) => { c ? pass++ : fail++; console.log((c ? '✅ ' : '🔴 ') + n + (x ? ' —— ' + x : '')); };

// 场景：8 道菜，全无品类（模拟老板 89% 不填品类）
const rows = [
  row('招牌A', 200, 500000), row('招牌B', 180, 450000), row('招牌C', 160, 400000),
  row('走量A', 150, 30000), row('走量B', 140, 25000),
  row('占位A', 20, 8000), row('占位B', 15, -5000), row('试销C', 5, 2000),
];
const q = P.buildQuadrant(rows);
const cutCell = (q.cells || []).find((c) => c.key === 'cut') || { names: [] };

t('① 无品类 ⇒ 全店一组', q.scope === 'whole_shop', 'scope=' + q.scope);
t('② 候选池存在', Array.isArray(q.candidates) && q.candidates.length > 0, '条数=' + (q.candidates || []).length);
t('③ 标题带数字', typeof q.candidatesText === 'string' && /\d/.test(q.candidatesText), q.candidatesText);

// ④ 核心：池子是 cut 格的超集（cut 格可能显示前 3 但池子最多 5，所以校验"池里每道都在 cut 格里"）
const cutAllNames = (q.allRows || []).filter((r) => r.quadKey === 'cut' || r.qKey === 'cut').map((r) => r.name);
t('④ 池里每道都来自 cut 格',
  (q.candidates || []).every((c) => cutAllNames.length === 0 || cutAllNames.indexOf(c.name) >= 0),
  '池=' + (q.candidates || []).map((c) => c.name).join(',') + ' / cut=' + cutAllNames.join(','));

t('⑤ 按毛利额升序（负毛利最前）', (q.candidates || [])[0] && q.candidates[0].name === '占位B',
  '第一条=' + ((q.candidates || [])[0] || {}).name);
t('⑥ 样本不足被标记', (q.candidates || []).some((c) => c.name === '试销C' && c.lowSample === true),
  JSON.stringify((q.candidates || []).map((c) => c.name + ':' + c.lowSample)));
t('⑦ 每条都有毛利额文字', (q.candidates || []).every((c) => typeof c.grossText === 'string' && c.grossText.length > 0),
  (q.candidates || []).map((c) => c.grossText).join(' | '));

// ⑧ 全部菜完全相等 ⇒ 全落 star（>= 都成立）⇒ 无 cut ⇒ 池空
const flat = [];
for (let i = 0; i < 8; i++) flat.push(row('均' + i, 100, 30000));
const q2 = P.buildQuadrant(flat);
t('⑧ 全部菜一样时没有占位菜', (q2.candidates || []).length === 0, '条数=' + (q2.candidates || []).length);
t('⑨ 池空时标题是空串', q2.candidatesText === '', JSON.stringify(q2.candidatesText));

// ⑩ 超过 5 条时只显示 5 条
const many = [row('S1', 300, 900000), row('S2', 290, 800000), row('S3', 280, 700000),
  row('T1', 270, 20000), row('T2', 260, 15000)];
for (let i = 0; i < 8; i++) many.push(row('C' + i, 10 + i, 100 * i));
const q3 = P.buildQuadrant(many);
t('⑩ 超过 5 条只显示 5 条', (q3.candidates || []).length === 5, '条数=' + (q3.candidates || []).length);
t('⑪ 提示还有几条', typeof q3.candidatesMoreText === 'string' && /\d/.test(q3.candidatesMoreText),
  q3.candidatesMoreText);

// ===== R913ae：四象限看板（每格品项数 + 销售额占比 + 毛利占比）=====
// 为什么单独钉：占比最容易出的错是「分母口径不一致」—— 格内已有「占毛利 X%」，
// 若看板另造一个分母，两个百分比就会打架，老板会同时看到 87% 和 92%，不知道信哪个。
{
  // ⚠️ row(name, qty, grossFen) 只有 3 个参数（amountFen 由 qty 推算），
  //   一开始我按 4 个参数造数据，结果每份毛利被算成 wildly 不同，明星格占比 0%。
  const rows8 = [
    row('A1', 200, 100000), row('A2', 180, 90000),
    row('A3', 160, 80000), row('A4', 140, 70000),
    row('B1', 20, 2000), row('B2', 15, 1500),
    row('B3', 10, 1000), row('B4', 5, 500),
  ];
  const q8 = P.buildQuadrant(rows8);
  const cs = q8.cells || [];

  const sumAmt = cs.reduce((a, c) => a + (c.amountShare || 0), 0);
  const sumGross = cs.reduce((a, c) => a + (c.grossShare || 0), 0);
  t('S13 看板：四格销售额占比合计 = 100%（分母全店唯一）', Math.abs(sumAmt - 100) < 0.5, sumAmt.toFixed(1) + '%');
  t('S14 看板：四格毛利占比合计 = 100%', Math.abs(sumGross - 100) < 0.5, sumGross.toFixed(1) + '%');
  t('S15 看板：每格都带品项数',
    cs.every((c) => typeof c.count === 'number'), cs.map((c) => c.count).join('/'));
  t('S16 看板：每格都带金额/毛利文字（空态也要有 0.00，不能空白）',
    cs.every((c) => typeof c.amountText === 'string' && c.amountText.length > 0
      && typeof c.grossText === 'string' && c.grossText.length > 0),
    cs.map((c) => c.amountText).join(' | '));
  const star8 = cs.find((c) => c.key === 'star');
  t('S17 看板：明星格占比确实是最高那格（4 道高销高毛利占大头）',
    !!star8 && star8.amountShare > 60, star8 ? star8.amountShare + '%' : '-');
}

console.log('\n合计：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
