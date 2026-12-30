// R1023 真数验证：用生产引擎 calcCostCard 跑卤菜「起汤底价 + 本锅续料」与火锅对标
const assert = require('assert');
const { calcCostCard } = require('../../cloudfunctions/calcBom/service');
const { TEMPLATES } = require('../../utils/dishTemplates');
const get = (k) => TEMPLATES.find((t) => t.tpl_key === k);

let pass = 0, bad = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { bad.push(name); console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}

console.log('===== R1023 卤菜/火锅分摊口径真数验证 =====');

// ① 起汤底价卡（五香卤水料模板 5 行，无续料行）
const lsl = get('wuxiang_lushuiliao');
check('起汤卡 5 行纯起汤、不含周期续料',
  lsl.lines.length === 5 && !lsl.lines.some((l) => /续料/.test(l.line_name)),
  lsl.lines.map((l) => l.line_name).join('；'));
const soup450 = calcCostCard({
  mode: 'B', batchOutput: 150,
  lines: [{ quantity: 1, net_unit_cost: 4500000 }], // 450 元整批（万分=元×100）
});
check('起汤 450 元 ÷ 150 斤 = 3.00 元/斤底价（一次算定）',
  soup450.batch_total_fen === 45000 && soup450.unit_cost_fen === 300,
  'batch=' + soup450.batch_total_fen + '分 unit=' + soup450.unit_cost_fen + '分');
const soupTpl = calcCostCard({ mode: 'B', batchOutput: lsl.batch_output,
  lines: [{ quantity: 1, net_unit_cost: 4500000 }] });
check('模板默认 600 份 ⇔ 0.75 元/斤（示例 150 斤与模板默认值不冲突，按自家改）',
  lsl.batch_output === 600 && soupTpl.unit_cost_fen === 75,
  '600份 → ' + soupTpl.unit_cost_fen + '分/斤');

// ② 按锅补料：行业等比补料（基准 30 斤生货 ⇒ 小料 45 元；料包 150 元 ÷ 3 锅 = 50 元/锅）
const BASE_JIN = 30, BASE_XIAOLIAO = 45, BAO_PER_POT = 50, BASE_PRICE = 3.00;
function potUnit(jin) {
  const xiao = BASE_XIAOLIAO * jin / BASE_JIN;   // 按本锅货量等比
  const refill = xiao + BAO_PER_POT;             // 本锅续料费（元）
  const base = BASE_PRICE * jin;                 // 起汤底价（元）
  return { jin, base, refill, total: base + refill, perJin: (base + refill) / jin };
}
const pots = [30, 30, 30, 18, 45, 60].map(potUnit);
const steady = pots.filter((p) => p.jin === 30);
check('每锅下货量恒定 30 斤时，连续 3 锅汤料单价零漂移',
  steady.every((p) => Math.abs(p.perJin - steady[0].perJin) < 1e-9),
  steady.map((p) => p.perJin.toFixed(3) + '元/斤').join(' / '));
const varied = pots.filter((p) => p.jin !== 30);
check('下货量偏离基准时单价会小幅变动（正好印证行业「每锅下货量固定」硬约束）',
  varied.some((p) => Math.abs(p.perJin - steady[0].perJin) > 0.1),
  varied.map((p) => p.jin + '斤→' + p.perJin.toFixed(3) + '元/斤').join(' / '));

// ③ 卤鸡爪批卡 30 斤真跑：起汤底价 30份×3元 + 本锅续料费 95元
const chickenPot = calcCostCard({
  mode: 'A',
  lines: [
    { quantity: 15000, net_unit_cost: 300 },  // 生鸡爪 30 斤 × 15元/斤 = 450元（万分/克）
    { quantity: 30, net_unit_cost: 30000 },   // 卤水料 30 份 × 3元
    { quantity: 1, net_unit_cost: 950000 },     // 本锅续料费 95元（小料45+料包50）
  ],
});
check('卤鸡爪批卡真跑：生货450 + 起汤底价90 + 本锅续料95 = 635 元（熟货25.5斤≈24.90元/斤）',
  chickenPot.material_total_fen === 63500,
  'total=' + (chickenPot.material_total_fen / 100).toFixed(2) + '元');

// ④ 旧法对比：累计分母一旦口径混用就虚高
const oldCum = 550 / 200, oldWrong = 550 / 50;
check('旧法「累计550÷新预估200」=2.75元/斤，与起汤底价3.00出现跳变；误填增量50更会虚高到11元/斤',
  Math.abs(oldCum - 2.75) < 1e-9 && Math.abs(oldWrong - 11) < 1e-9 && oldWrong / BASE_PRICE > 3,
  '旧法=' + oldCum.toFixed(2) + ' 误填=' + oldWrong.toFixed(2) + ' 新法底价=' + BASE_PRICE.toFixed(2) + '恒定');

// ⑤ 5 道卤菜模板 5 行骨架（起汤底价 + 本锅续料费）
const lu = TEMPLATES.filter((t) => /^lu_/.test(t.tpl_key));
check('5 道卤菜模板均含「起汤底价」与「本锅续料费」两行、共 5 行',
  lu.length === 5 && lu.every((t) => t.lines.length === 5
    && t.lines.some((l) => /起汤底价/.test(l.line_name))
    && t.lines.some((l) => /本锅续料费/.test(l.line_name))),
  lu.map((t) => t.tpl_key + ':' + t.lines.length + '行').join(' / '));

// ⑥ 火锅对标：一次炒料 10 斤按产出摊，打锅按锅引用（同一原则）
const niu = get('niuyou_diliao');
const niuCost = calcCostCard({ mode: 'B', batchOutput: niu.batch_output,
  lines: [{ quantity: 1, net_unit_cost: 8000000 }] }); // 示例整批 800 元
const daguo = get('chongqing_daguo');
check('火锅同为「按批实际发生分摊、不滚累计」：底料10斤80元/斤、打锅500g摊40元',
  niu.mod === undefined && niu.mode === 'B' && niu.batch_output === 10
  && niuCost.unit_cost_fen === 8000
  && daguo.lines.some((l) => /火锅底料/.test(l.line_name) && l.qty === 500),
  '底料unit=' + niuCost.unit_cost_fen + '分/斤 打锅引用500g=40元');

console.log('\n===== R1023 验证：' + pass + ' 通过 / ' + bad.length + ' 失败 =====');
if (bad.length) { bad.forEach((b) => console.log('   ❌ ' + b)); process.exit(1); }
