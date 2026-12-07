// review/evidence/r896ns/cuisine_audit.js
// 自我审计：用真实菜系配方跑克数表，主动找毛病（不粉饰）。
// 审计维度：① 分区正确性 ② 单位正确性 ③ 口径（单份/整锅/份数） ④ 零价格 ⑤ 顺序保留 ⑥ 老数据回落风险
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const R = require(path.join(ROOT, 'cloudfunctions/exportData/recipeCard.js'));

let pass = 0, failN = 0, warn = 0;
const ck = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' · ' + d : '')); } else { failN++; console.log('  ❌ ' + n + (d ? ' · ' + d : '')); } };
const note = (n, d) => { warn++; console.log('  ⚠️  ' + n + (d ? ' · ' + d : '')); };

// 每道菜：lines 用真实餐馆配比，base_unit 按原料档案常识设定
const DISHES = [
  {
    key: '川菜·宫保鸡丁', mode: 1,
    lines: [
      ['鸡腿肉（去骨）', 180, '克'], ['花生米', 30, '克'], ['干辣椒', 5, '克'], ['花椒', 2, '克'],
      ['葱段', 20, '克'], ['姜片', 5, '克'], ['蒜末', 5, '克'], ['生抽', 15, '毫升'],
      ['香醋', 10, '毫升'], ['白糖', 8, '克'], ['料酒', 10, '毫升'], ['淀粉', 5, '克'], ['食用油', 30, '毫升'],
    ],
  },
  {
    key: '粤菜·白灼虾', mode: 1,
    lines: [
      ['基围虾', 250, '克'], ['姜', 10, '克'], ['葱', 15, '克'],
      ['蒸鱼豉油', 30, '毫升'], ['花生油', 20, '毫升'],
    ],
  },
  {
    key: '鲁菜·京酱肉丝', mode: 1,
    lines: [
      ['猪里脊', 200, '克'], ['葱白', 50, '克'], ['甜面酱', 30, '克'],
      ['白糖', 5, '克'], ['料酒', 10, '毫升'], ['淀粉', 10, '克'], ['食用油', 40, '毫升'],
    ],
  },
  {
    key: '东北·猪肉炖粉条', mode: 2, out: 6,
    lines: [
      ['五花肉', 1500, '克'], ['粉条', 500, '克'], ['大酱', 100, '克'],
      ['葱', 50, '克'], ['姜', 20, '克'], ['盐', 15, '克'], ['水', 3000, '毫升'],
    ],
  },
  {
    key: '火锅·牛油锅底', mode: 2, out: 1,
    lines: [
      ['牛油底料', 500, '克'], ['干辣椒', 50, '克'], ['花椒', 20, '克'], ['八角', 5, '克'],
      ['香叶', 3, '克'], ['姜', 30, '克'], ['蒜', 30, '克'],
    ],
  },
  {
    key: '面点·小笼包', mode: 2, out: 30,
    lines: [
      ['面粉', 1000, '克'], ['猪肉馅', 500, '克'], ['酵母', 5, '克'], ['泡打粉', 3, '克'],
      ['盐', 8, '克'], ['生抽', 20, '毫升'], ['姜末', 10, '克'],
    ],
  },
  {
    key: '江浙·东坡肉', mode: 1,
    lines: [
      ['五花肉', 200, '克'], ['冰糖', 20, '克'], ['生抽', 30, '毫升'], ['老抽', 10, '毫升'],
      ['料酒', 50, '毫升'], ['姜', 10, '克'], ['葱', 15, '克'],
    ],
  },
  {
    key: '湘菜·剁椒鱼头', mode: 2, out: 2,
    lines: [
      ['鳙鱼头', 800, '克'], ['剁椒', 100, '克'], ['姜', 20, '克'], ['蒜', 20, '克'],
      ['葱', 20, '克'], ['蒸鱼豉油', 20, '毫升'], ['食用油', 50, '毫升'],
    ],
  },
  {
    key: '清真·手抓羊肉', mode: 2, out: 10,
    lines: [
      ['羊排', 3000, '克'], ['盐', 30, '克'], ['花椒', 10, '克'], ['姜', 50, '克'], ['葱', 100, '克'],
    ],
  },
  {
    key: '家常·番茄炒蛋', mode: 1,
    lines: [
      ['番茄', 300, '克'], ['鸡蛋', 3, '个'], ['盐', 3, '克'], ['白糖', 5, '克'], ['食用油', 30, '毫升'],
    ],
  },
  {
    key: '闽菜·啤酒鸭', mode: 2, out: 4,
    lines: [
      ['鸭', 2000, '克'], ['啤酒', 2, '罐'], ['生抽', 50, '毫升'], ['老抽', 15, '毫升'],
      ['姜', 30, '克'], ['八角', 3, '克'],
    ],
  },
  {
    key: '川菜·麻婆豆腐', mode: 1,
    lines: [
      ['嫩豆腐', 400, '克'], ['牛肉末', 80, '克'], ['豆瓣酱', 25, '克'], ['豆豉', 8, '克'],
      ['花椒粉', 3, '克'], ['辣椒粉', 5, '克'], ['蒜苗', 30, '克'], ['生抽', 10, '毫升'],
      ['淀粉', 8, '克'], ['食用油', 40, '毫升'],
    ],
  },
];

function toLines(d) {
  return d.lines.map(([name, qty, unit]) => ({
    material_name: name, quantity: qty, base_unit: unit, purchase_unit: unit,
    brand_spec: '', line_kind: '', line_kind_source: 'auto',
  }));
}

function render(card, lines) {
  const r = R.buildGramCard({ card: Object.assign({ name: card.key }, card), lines });
  const out = [];
  for (const row of r.body) {
    if (String(row[0]).charAt(0) === '【') out.push(String(row[0]));
    else out.push('    ' + row[0] + '  ' + row[1] + row[2]);
  }
  return { r, text: out.join('\n') };
}

console.log('================ 第一部分 · 逐菜系真跑（人工判读用） ================');
const results = {};
for (const d of DISHES) {
  const lines = toLines(d);
  const { r, text } = render({ calc_mode: d.mode === 2 ? 2 : 1, batch_output: d.out }, lines);
  results[d.key] = { r, lines, d };
  console.log('\n----- ' + d.key + ' ｜ 口径=' + r.scopeLabel + ' -----');
  console.log(text);
  console.log('    段计数：' + JSON.stringify(r.sections));
}

console.log('\n\n================ 第二部分 · 结构断言 ================');
for (const [key, o] of Object.entries(results)) {
  const { r, lines, d } = o;
  const flat = JSON.stringify(r.body.concat(r.header));
  // ① 零价格
  ck(key + ' · 零价格', !/单价|成本|毛利|净料率/.test(flat) && !/\d\.\d{4,}/.test(flat));
  // ② 行数守恒（每个有名字的原料都必须出现一次）
  const rows = r.body.filter((x) => String(x[0]).charAt(0) !== '【');
  ck(key + ' · 行数守恒 ' + lines.length, rows.length === lines.length, rows.length + '/' + lines.length);
  // ③ 单位逐个对
  const badUnit = lines.filter((ln, i) => {
    const hit = rows.find((x) => String(x[0]).indexOf(ln.material_name) === 0);
    return !hit || hit[2] !== ln.base_unit;
  });
  ck(key + ' · 单位与档案一致', badUnit.length === 0, badUnit.map((b) => b.material_name).join(',') || '全部一致');
  // ④ 用量数值逐个对
  const badQty = lines.filter((ln) => {
    const hit = rows.find((x) => String(x[0]).indexOf(ln.material_name) === 0);
    return !hit || Number(hit[1]) !== ln.quantity;
  });
  ck(key + ' · 用量数值不变形', badQty.length === 0, badQty.map((b) => b.material_name).join(',') || 'ok');
  // ⑤ 口径
  if (d.mode === 2) {
    ck(key + ' · 整锅口径含份数 ' + (d.out || 1), new RegExp('一锅出 ' + (d.out || 1) + ' 份').test(r.scopeLabel), r.scopeLabel);
    ck(key + ' · 整锅**未**除成单份', rows.every((x) => lines.some((l) => Number(x[1]) === l.quantity)));
  } else {
    ck(key + ' · 单份口径', r.scopeLabel === '每份用量', r.scopeLabel);
  }
}

console.log('\n\n================ 第三部分 · 分类误判审计（重点挑刺） ================');
// 逐原料对照「餐饮常识应归哪段」
const EXPECT = {
  鸡腿肉: 'main', 花生米: 'main', 干辣椒: 'season', 花椒: 'season', 葱段: 'aux', 姜片: 'aux', 蒜末: 'aux',
  生抽: 'season', 香醋: 'season', 白糖: 'season', 料酒: 'season', 淀粉: 'season', 食用油: 'season',
  基围虾: 'main', 姜: 'aux', 葱: 'aux', 蒸鱼豉油: 'season', 花生油: 'season',
  猪里脊: 'main', 葱白: 'aux', 甜面酱: 'season',
  五花肉: 'main', 粉条: 'main', 大酱: 'season', 盐: 'season', 水: 'main',
  牛油底料: 'semi', 八角: 'season', 香叶: 'season', 蒜: 'aux',
  面粉: 'main', 猪肉馅: 'main', 酵母: 'aux', 泡打粉: 'aux', 姜末: 'aux',
  冰糖: 'season', 老抽: 'season',
  鳙鱼头: 'main', 剁椒: 'season',
  羊排: 'main',
  番茄: 'main', 鸡蛋: 'main',
  鸭: 'main', 啤酒: 'season',
  嫩豆腐: 'main', 牛肉末: 'main', 豆瓣酱: 'season', 豆豉: 'season', 花椒粉: 'season', 辣椒粉: 'season', 蒜苗: 'aux',
};
const mismatches = [];
const seen = new Set();
for (const [key, o] of Object.entries(results)) {
  for (const ln of o.lines) {
    const nm = String(ln.material_name).replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '').trim();
    if (seen.has(nm) || !EXPECT[nm]) continue;
    seen.add(nm);
    const got = R.resolveKind(ln);
    if (got !== EXPECT[nm]) mismatches.push({ nm, got, want: EXPECT[nm] });
  }
}
if (mismatches.length) {
  for (const m of mismatches) note('分类与餐饮常识不符：' + m.nm, '实际=' + m.got + ' 期望=' + m.want);
  ck('分类零误判', false, mismatches.length + ' 处');
} else {
  ck('分类零误判（' + seen.size + ' 个原料样本）', true);
}

console.log('\n\n================ 第四部分 · 老数据回落风险（现有真实卡） ================');
// 李老师现有卡是 R896ns 之前保存的 ⇒ 卡行快照没有 base_unit
const legacy = [
  { material_name: '生抽', quantity: 15, purchase_unit: '瓶', base_unit: '' },   // 无 base_unit
  { material_name: '鸡腿', quantity: 180, purchase_unit: '斤', base_unit: '' },
  { material_name: '鸡蛋', quantity: 3, purchase_unit: '个', base_unit: '' },
];
const lr = R.buildGramCard({ card: { name: '老卡', calc_mode: 1 }, lines: legacy });
console.log(lr.body.map((x) => '    ' + (String(x[0]).charAt(0) === '【' ? x[0] : x[0] + '  ' + x[1] + x[2])).join('\n'));
const soyRow = lr.body.find((x) => String(x[0]).indexOf('生抽') === 0);
ck('老数据无 base_unit 时**不崩**、仍能导', !!soyRow);
if (soyRow && soyRow[2] === '个') {
  note('老卡「生抽」单位被印成「个」（应为 毫升）', '采购单位=瓶 ⇒ 计数族回落');
  note('影响面：R896ns 之前保存的卡全部如此（约等于「所有现有卡」）');
  note('处置建议：老板对该卡「编辑→保存一次」即落 base_unit；或导出侧按原料档案现查 base_unit');
}

console.log('\n\n================ 第五部分 · 词表边界压力测试 ================');
const EDGE = [
  ['鱼露', 'season'], ['十三香', 'season'], ['草果', 'season'], ['豆蔻', 'season'],
  ['泡打粉', 'aux'], ['酵母', 'aux'], ['啤酒', 'season'], ['紫苏', 'aux'],
  ['生粉', 'season'], ['青红椒', 'aux'], ['沙姜', 'season'], ['可乐', 'season'],
  ['餐盒', 'pack'], ['打包袋', 'pack'], ['虾滑', 'semi'], ['牛油底料', 'semi'],
];
const edgeBad = [];
for (const [nm, want] of EDGE) {
  const got = R.inferKind(nm);
  if (got !== want) edgeBad.push({ nm, got, want });
}
if (edgeBad.length) {
  for (const e of edgeBad) note('词表边界：' + e.nm, '实际=' + e.got + ' 期望=' + e.want);
} else {
  ck('词表边界 16 样本全对', true);
}

console.log('\n\n================ 汇总 ================');
console.log('断言 ' + pass + ' 通过 / ' + failN + ' 失败；另有 ' + warn + ' 条提示（非断言失败，需人判断）');
process.exit(failN ? 1 : 0);
