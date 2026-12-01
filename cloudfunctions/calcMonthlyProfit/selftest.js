// cloudfunctions/calcMonthlyProfit/selftest.js —— 批次 1 自测：12 条验收锚点 + 2 项自洽断言
//                                          + 23 条入参对抗用例（validate）。
//
// 运行： node cloudfunctions/calcMonthlyProfit/selftest.js
// 直接测 Service 纯函数（不触云/DB）。
//
// ⚠️ 判据纪律（R19 修严；沿用 N11 / core_02:5 既有口径，勿回退）：
//   · 金额类锚点 → 一律「整数分」严格相等（===），**禁止容差**。
//     理由（实测）：±0.01 元容差会把「差不差分」变成「浮点恰好落在容差哪一边」——
//     同一份「引擎末步 +1 分」的注入，#6/#12 被拦下，而 #9（S2 全要素 3476.67）
//     因 |3476.68-3476.67| = 0.0099999999997635 ≤ 0.01 被**放行**。
//     这与本项目已修过三次的「容差掩膜」同病（N9 引擎裸值被掩 / N11 test_poc2 ±0.01 / N17 掩盖 12.09），
//     会让「落库整数分、不接受测试侧取整」（★知识存储点 §1.1 节点②）**假通过**。
//   · 比率类（毛利率）→ 保留 ±0.01：它是比率不是金额，core_02:5 原口径即如此。
//   · diffCheck 自洽校验必须是**断言**（原为 console.log，三个 false 也不影响 exit code）。
//
// 场景数据（元）→ 分：
//   S1  (2026-07, 库存关 / 摊销关): 收入 64,000；直接填消耗 22,000；费用 32,840
//   S2  (2026-08, 库存开 / 摊销开): 收入/费用同 S1，库存 期初5000/采购25000/期末7000(→真实消耗23000)
//       老板直接填总消耗仍 22,000；摊销 4,683.33
//   2-R: S2 基础上 期初 5000→3000（期初结转）→ 真实消耗 21,000

const { calcMonthlyProfit } = require('./service');

const YUAN = 100; // 元→分

// 明细辅助：把若干元金额转成分数组
const itemsYuan = (arr) => arr.map((y) => ({ amountFen: Math.round(y * YUAN) }));

// ===== 场景构造 =====
const INCOME_ITEMS = itemsYuan([8000, 25000, 5000, 3000, 2000, 18000, 500, 1500, 1000]); // 堂食5 + 外卖3 + 其他1 = 64,000
const EXPENSE_ITEMS = itemsYuan([8000, 500, 200, 800, 600, 100, 100, 12000, 1500, 800, 500, 200, 3600, 1200, 1500, 300, 400, 240, 300]); // 运营+人工+营销+其他 = 32,840
// —— 注意上方费用逐项金额（元）：
//   运营10300=房租8000+物业500+水200+电800+燃气600+垃圾100+宽带100
//   人工15000=工资12000+社保1500+宿舍800+员工餐500+工装200
//   营销7240=佣金3600+配送1200+活动1500+配送补贴300+推广400+团购佣金240
//   其他300
const DIRECT_CONSUME_FEN = 22000 * YUAN;
const AMORTIZE_FEN = Math.round(4683.33 * YUAN); // 468333 分

function S1() {
  return calcMonthlyProfit({
    incomeItems: INCOME_ITEMS,
    expenseItems: EXPENSE_ITEMS,
    directConsumeFen: DIRECT_CONSUME_FEN,
    amortizeFen: AMORTIZE_FEN,
    amortizeSwitchOn: false,
    inventorySwitchOn: false,
    inventory: {},
  });
}

function S2() {
  return calcMonthlyProfit({
    incomeItems: INCOME_ITEMS,
    expenseItems: EXPENSE_ITEMS,
    directConsumeFen: DIRECT_CONSUME_FEN,
    amortizeFen: AMORTIZE_FEN,
    amortizeSwitchOn: true,
    inventorySwitchOn: true,
    inventory: { openingFen: 5000 * YUAN, purchaseFen: 25000 * YUAN, closingFen: 7000 * YUAN },
  });
}

function S2R() {
  return calcMonthlyProfit({
    incomeItems: INCOME_ITEMS,
    expenseItems: EXPENSE_ITEMS,
    directConsumeFen: DIRECT_CONSUME_FEN,
    amortizeFen: AMORTIZE_FEN,
    amortizeSwitchOn: true,
    inventorySwitchOn: true,
    inventory: { openingFen: 3000 * YUAN, purchaseFen: 25000 * YUAN, closingFen: 7000 * YUAN }, // 期初结转 3,000
  });
}

// ===== 12 条锚点 =====
// kind = 'fen'  → 金额：预期值是「整数分」，判据严格 ===（无容差）
// kind = 'rate' → 比率：保留 ±0.01
const CASES = [
  { id: 1,  scene: 'S1',  metric: '收入合计',          kind: 'fen',  get: (r) => r.incomeTotalFen,             exp: 6400000 },
  { id: 2,  scene: 'S1',  metric: '费用合计',          kind: 'fen',  get: (r) => r.expenseTotalFen,            exp: 3284000 },
  { id: 3,  scene: 'S1',  metric: '菜品毛利',          kind: 'fen',  get: (r) => r.grossProfitFen,             exp: 4200000 },
  { id: 4,  scene: 'S1',  metric: '菜品毛利率(%)',     kind: 'rate', get: (r) => r.grossMarginRatePctDisplay,  exp: 65.63,   tol: 0.01 }, // 65.625 → 65.63 同口径
  { id: 5,  scene: 'S1',  metric: '🟢经营参考利润',    kind: 'fen',  get: (r) => r.operationRefProfitFen,      exp: 916000 },
  // 🔴 R740：摊销一律计入 ⇒ S1（开关 false）也要扣 4,683.33 ⇒ 916000−468333=447667。
  //   当年这条锚点锁的是「开关关⇒不扣摊销」，那条规则已经拆掉了。
  { id: 6,  scene: 'S1',  metric: '🔵全要素真实利润',  kind: 'fen',  get: (r) => r.totalFactorRealProfitFen,   exp: 447667 },
  { id: 7,  scene: 'S2',  metric: '本期真实消耗',      kind: 'fen',  get: (r) => r.realConsumeFen,             exp: 2300000 },
  // 🔴 R484 定案（李老师 2026-10-25）：开库存 = 盘点了 ⇒ 就用倒轧 23,000，老板不用也不该再填
  //   ⇒ 参考利润 816,000（原 916,000 锚点的前提「开库存仍用手工填的数」已被本次定案推翻）。
  //   ⚠️ 若哪天这里又变回 916,000 ⇒ 说明有人把手填数重新塞回了盘点模式，本条立刻红。
  { id: 8,  scene: 'S2',  metric: '🟢经营参考利润',    kind: 'fen',  get: (r) => r.operationRefProfitFen,      exp: 816000 }, // 用倒轧 23,000（R484 定案）
  { id: 9,  scene: 'S2',  metric: '🔵全要素真实利润',  kind: 'fen',  get: (r) => r.totalFactorRealProfitFen,   exp: 347667 },
  // R484：两个口径用的是同一份消耗 ⇒ 差异**只剩当月摊销** 468,333（原来 568,333 里含 10 万消耗差）
  { id: 10, scene: 'S2',  metric: '两利润差异',        kind: 'fen',  get: (r) => r.profitDiffFen,              exp: 468333 },
  { id: 11, scene: '2-R', metric: '本期真实消耗',      kind: 'fen',  get: (r) => r.realConsumeFen,             exp: 2100000 },
  { id: 12, scene: '2-R', metric: '🔵全要素真实利润',  kind: 'fen',  get: (r) => r.totalFactorRealProfitFen,   exp: 547667 },
];

// 展示：金额类按「元」显示（仅用于阅读，不参与判据）
const disp = (v, kind) => (kind === 'fen' ? String(v / 100) : String(v));

function run() {
  const map = { S1: S1(), S2: S2(), '2-R': S2R() };
  let allPass = true;
  let failedCount = 0;

  console.log('判据：金额锚点 = 整数分严格相等（无容差）；比率锚点 = ±0.01');
  console.log('');
  console.log('| # | 场景 | 指标 | 预期 | 实际 | 是否通过 |');
  console.log('|---|---|---|---|---|---|');
  for (const c of CASES) {
    const r = map[c.scene];
    let actual;
    try { actual = c.get(r); } catch (e) { actual = 'ERR'; }
    const numAct = Number(actual);
    let pass;
    if (c.kind === 'fen') {
      // 整数分严格断言：必须既「是整数」又「严格相等」（差 1 分即红）
      pass = Number.isInteger(numAct) && numAct === c.exp;
    } else {
      pass = Number.isFinite(numAct) && Math.abs(numAct - c.exp) <= c.tol;
    }
    if (!pass) { allPass = false; failedCount++; }
    console.log(`| ${c.id} | ${c.scene} | ${c.metric} | ${disp(c.exp, c.kind)}${c.kind === 'fen' ? '元(分:' + c.exp + ')' : '%'} | ${disp(numAct, c.kind)} | ${pass ? '✅ 通过' : '❌ 失败'} |`);
  }

  console.log('');

  // ===== 专项断言 1：R484 口径锁（方向已反转）=====
  //   旧锁：开库存**仍用**手工填的 22,000 ⇒ 参考 916,000（防"开了开关就倒轧"）。
  //   R484 定案：开库存 = 盘点了 ⇒ **就该**用倒轧 23,000 ⇒ 参考 816,000。
  //   ⇒ 锁的方向反过来：现在要防的是"把手填数重新塞回盘点模式"（若回到 916,000 即破锁）。
  const s2 = map['S2'];
  const lockOk = s2.operationRefProfitFen === 816000;
  if (!lockOk) { allPass = false; failedCount++; }
  console.log(`[断言A] R484 口径锁：S2 经营参考利润 = ${s2.operationRefProfitFen} 分（应 = 816000 = 用倒轧 23,000；若为 916000 说明又用回了手工填的 22,000）= ${lockOk ? '✅ 锁成立' : '❌ 破锁'}`);

  // ===== 专项断言 2：两口径自洽（经营参考 − 全要素真实 === 差异），三个场景都必须成立 =====
  const diffBad = [];
  for (const s of ['S1', 'S2', '2-R']) {
    const r = map[s];
    // 🔴 R825：去掉恒真的 `r.diffCheck === true` 前半段 —— diffCheck 三项是同一公式移项，
    //   永远 true；只留独立重算那条才是真判据（字段本身保留，接口兼容）。
    const ok = r.operationRefProfitFen - r.totalFactorRealProfitFen === r.profitDiffFen;
    if (!ok) diffBad.push(s);
  }
  if (diffBad.length) { allPass = false; failedCount++; }
  console.log(`[断言B] 差异自洽（经营参考 − 全要素真实 === 差异）：${diffBad.length === 0
    ? '✅ S1/S2/2-R 三场景均成立' : '❌ 不一致场景=' + diffBad.join(',')}`);

  // 附加：收入/费用明细汇总展示
  console.log('');
  console.log(`S1 系统汇总收入=${map['S1'].incomeTotalYuan}元 、费用=${map['S1'].expenseTotalYuan}元（均 Service 逐项累加，非前端传合计）`);
  console.log(`S2 真实消耗=${map['S2'].realConsumeFen / 100}元 、直接填消耗=${map['S2'].directConsumeFen / 100}元`);
  console.log(`S2 毛利率展示=${map['S2'].grossMarginRatePctDisplay}% （全精度 ${map['S2'].grossMarginRatePct}%）`);

  // ===== 入参对抗（validate）=====
  // 来源：round18 §2 裁决① —— 复审方 23 条独立对抗用例并入本文件（不另建套件：同族用例本就在此、
  //   零接线成本、也少一个"忘了接进 verify_all 的 SUITES"的孤立失败面）。
  //   原 R27/R30 那 7 条是该 23 条的子集（标量字符串 / 库存字符串 / 明细字符串 / 合法整数 /
  //   并存相等 / 并存不等 / 只传 camel），已去重，**覆盖未减**。
  // 纪律（R27/R30 延续）：入参面留一个口子，错误金额就会"看起来正常"地流进账目
  //   （同族反模式：字符串金额、amount_fen 双收、±0.01 容差掩膜）。故一律「响亮失败」：
  //   期望值写进表里，逐条点名 id，跑挂一眼看出是"入参面"还是"锚点面"。
  const { validateInput, cleanItems } = require('./validate');
  const P_OK = 'OK';
  const P_BAD = 'INVALID_PARAM';
  // 标量三字段共用同一个 f()，故以 direct_consume_fen 作代表；D1 单独查错误信息是否点名字段
  const scalarAt = (key, v) => { const r = validateInput({ [key]: v }); return r.error === null ? P_OK : r.error; };
  const invAt = (v) => { const r = validateInput({ inventory: { opening_fen: v } }); return r.error === null ? P_OK : r.error; };
  const itemAt = (it) => { const r = cleanItems([it]); return (r && r.error) ? r.error : P_OK; };
  const INPUT_CASES = [
    // A. 标量金额（direct_consume_fen 等）：只认 JSON number 整数分
    { id: 'A1',  desc: '标量 100（整数分）→ 放行',              run: () => scalarAt('direct_consume_fen', 100),          exp: P_OK },
    { id: 'A2',  desc: '标量 0 → 放行',                        run: () => scalarAt('direct_consume_fen', 0),            exp: P_OK },
    { id: 'A3',  desc: '标量字符串 "100" → 拒',                run: () => scalarAt('direct_consume_fen', '100'),        exp: P_BAD },
    { id: 'A4',  desc: '标量字符串 "0" → 拒',                   run: () => scalarAt('direct_consume_fen', '0'),          exp: P_BAD },
    { id: 'A5',  desc: '标量小数 100.5 → 拒',                   run: () => scalarAt('direct_consume_fen', 100.5),        exp: P_BAD },
    { id: 'A6',  desc: '标量负数 -1 → 拒',                      run: () => scalarAt('direct_consume_fen', -1),           exp: P_BAD },
    { id: 'A7',  desc: '标量布尔 true → 拒',                    run: () => scalarAt('direct_consume_fen', true),         exp: P_BAD },
    { id: 'A8',  desc: '标量数组 [] → 拒',                      run: () => scalarAt('direct_consume_fen', []),           exp: P_BAD },
    { id: 'A9',  desc: '标量对象 {} → 拒',                      run: () => scalarAt('direct_consume_fen', {}),           exp: P_BAD },
    { id: 'A10', desc: '标量 NaN → 拒',                        run: () => scalarAt('direct_consume_fen', NaN),          exp: P_BAD },
    { id: 'A11', desc: '标量 Infinity → 拒',                    run: () => scalarAt('direct_consume_fen', Infinity),     exp: P_BAD },
    { id: 'A12', desc: '标量 undefined → 默认 0（设计：可省）',  run: () => scalarAt('direct_consume_fen', undefined),    exp: P_OK },
    { id: 'A13', desc: '标量 null → 默认 0（设计：可省）',       run: () => scalarAt('direct_consume_fen', null),         exp: P_OK },
    // B. 库存三字段（与标量共用同一个 f()，走 inventory.* 名字前缀）
    { id: 'B1',  desc: '库存 opening_fen 数字 → 放行',       run: () => invAt(100),                                   exp: P_OK },
    { id: 'B2',  desc: '库存 opening_fen 字符串 → 拒',       run: () => invAt('100'),                                 exp: P_BAD },
    // C. 明细数组（cleanItems）：只认 amount_fen 一种写法（R30 起"并存即拒"，相等也不收）
    { id: 'C1',  desc: '明细 {amount_fen:100} → 放行',          run: () => itemAt({ amount_fen: 100 }),                  exp: P_OK },
    { id: 'C2',  desc: '明细 {amount_fen:"100"} → 拒',          run: () => itemAt({ amount_fen: '100' }),                exp: P_BAD },
    { id: 'C3',  desc: '明细只传 amountFen（缺 snake）→ 拒',     run: () => itemAt({ amountFen: 100 }),                   exp: P_BAD },
    { id: 'C4',  desc: '明细 amount_fen 与 amountFen 并存且相等 → 拒（R30 收紧，原为放行）', run: () => itemAt({ amount_fen: 100, amountFen: 100 }), exp: P_BAD },
    { id: 'C5',  desc: '明细 amount_fen 与 amountFen 并存且不等 → 拒', run: () => itemAt({ amount_fen: 100, amountFen: 200 }), exp: P_BAD },
    { id: 'C6',  desc: '明细 {} 空对象 → 拒',                    run: () => itemAt({}),                                   exp: P_BAD },
    { id: 'C7',  desc: '明细 {amount_fen:100.5} → 拒',           run: () => itemAt({ amount_fen: 100.5 }),                exp: P_BAD },
    // D. 可诊断性：错误信息必须点名字段（否则开发期要查半天）
    { id: 'D1',  desc: '错误信息点名字段（amortize_fen）',        run: () => { const m = (validateInput({ amortize_fen: '100' }).msg || ''); return m.includes('amortize_fen') ? P_OK : '未点名：' + m; }, exp: P_OK },
  ];
  console.log('===== 入参对抗（validate）=====');
  for (const ic of INPUT_CASES) {
    let got;
    try { got = ic.run(); } catch (e) { got = 'THROW:' + e.message; }
    const pass = got === ic.exp;
    if (!pass) { allPass = false; failedCount++; }
    console.log(`[入参 ${ic.id}] ${ic.desc} → ${got} ${pass ? '✅' : '❌ 期望 ' + ic.exp}`);
  }

  console.log('\n' + (allPass
    ? '✅ 12/12 锚点 + 2 项自洽断言 + ' + INPUT_CASES.length + ' 条入参对抗用例（validate）全数通过（判据：金额=整数分严格相等）'
    : `❌ 存在未通过项：${failedCount} 处`));
  process.exit(allPass ? 0 : 1);
}

run();
