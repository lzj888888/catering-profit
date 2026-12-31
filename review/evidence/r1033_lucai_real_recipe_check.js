// R1033 独立复算：卤菜案例（真实配方版：20 斤卤水 / 鸡爪+猪蹄+牛腱）
// 两条线各自独立核：① 生产引擎 calcBom + specDerive 重算；② 从 terms.js 实际文案抽数字自校验
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const { TERMS } = require(path.join(ROOT, 'miniprogram/i18n/terms.js'));
const { calcCostCard, netUnitCostWan } = require(path.join(ROOT, 'cloudfunctions/calcBom/service.js'));
const sd = require(path.join(ROOT, 'cloudfunctions/common/specDerive.js'));
const { TEMPLATES } = require(path.join(ROOT, 'utils/dishTemplates.js'));

const HP = TERMS.card.helpPage;
const text = JSON.stringify(HP);
const W = (yuan) => Math.round(yuan * 10000);
const toYuan = (s) => Number(String(s).replace(/[,，]/g, ''));
const rowsOut = [];
function ck(name, got, exp, extra) {
  const ok = String(got) === String(exp);
  rowsOut.push((ok ? '✅' : '❌') + ' ' + name + '：实际=' + got + '，期望=' + exp + (extra ? '（' + extra + '）' : ''));
  return ok;
}
// 原料行：数量(g) × 进价(元/斤) → 净料单位成本（万分/克）
const line = (qty, priceYuan) => ({ quantity: qty, net_unit_cost: netUnitCostWan(Math.round(priceYuan * 100), 500, 100) });

// ---------- ① 生产引擎重算 ----------
// 起汤（来源 A 缩到 20 斤卤水）：骨 5000g@20、鸡架 3750g@8、水 25000@0、姜葱 350g@10、香料包 305g@100、冰糖 300g@5、盐 200g@2
const soupLines = [line(5000, 20), line(3750, 8), { quantity: 25000, net_unit_cost: 0 }, line(350, 10), line(300, 100), line(300, 5), line(200, 2)];
const soup = calcCostCard({ mode: 'B', batchOutput: 150, lines: soupLines });
const LU = soup.unit_cost_fen; // 元/份（分）

const mkSpecies = (gram, priceYuan, luQty, refillYuan, saltG, gingerG) => [
  line(gram, priceYuan),
  { quantity: luQty, net_unit_cost: LU * 100 },
  { quantity: 1, net_unit_cost: W(refillYuan) },
  line(saltG, 2),
  line(gingerG, 8),
];
const s1 = mkSpecies(2500, 15, 5, 13.30, 50, 50);   // 卤鸡爪 5 斤
const s2 = mkSpecies(2000, 22, 4, 10.64, 40, 40);   // 卤猪蹄 4 斤
const s3 = mkSpecies(1500, 38, 3, 7.98, 30, 30);    // 卤牛腱 3 斤
const c1 = calcCostCard({ mode: 'A', lines: s1 });
const c2 = calcCostCard({ mode: 'A', lines: s2 });
const c3 = calcCostCard({ mode: 'A', lines: s3 });

// 规格：每100g → 走同一个 deriveSpec(均匀系数 100/克重) + calcCostCard
function spec100(lines, portionG) {
  const d = sd.deriveSpec(lines, 0, sd.uniformCoef(100 / portionG));
  return calcCostCard({ mode: 'A', lines: d.lines, auxFen: d.auxFen }).unit_cost_fen;
}
const p1 = spec100(s1, 1750), p2 = spec100(s2, 1500), p3 = spec100(s3, 900);

ck('起汤卡整批合计（分）', soup.batch_total_fen, 33080);
ck('起汤底价 330.8÷150 = 2.21 元/斤（分）', LU, 221);
ck('卤鸡爪卡合计（分）', c1.unit_cost_fen, 10035);
ck('卤猪蹄卡合计（分）', c2.unit_cost_fen, 10828);
ck('卤牛腱卡合计（分）', c3.unit_cost_fen, 12921);
ck('三张批卡合计（分）', c1.unit_cost_fen + c2.unit_cost_fen + c3.unit_cost_fen, 33784);
ck('卤鸡爪每斤 100.35÷3.5', (c1.unit_cost_fen / 100 / 3.5).toFixed(2), '28.67');
ck('卤猪蹄每斤 108.28÷3', (c2.unit_cost_fen / 100 / 3).toFixed(2), '36.09');
ck('卤牛腱每斤 129.21÷1.8', (c3.unit_cost_fen / 100 / 1.8).toFixed(2), '71.78');
ck('鸡爪每100g（克重 1750g，分）', p1, 573);
ck('猪蹄每100g（克重 1500g，分）', p2, 722);
ck('牛腱每100g（克重 900g，分）', p3, 1436);
ck('鸡爪每100g 卖 9.9 元毛利率', ((990 - p1) / 990 * 100).toFixed(1) + '%', '42.1%');
ck('200g 一份成本 鸡爪/猪蹄/牛腱（分）', [p1 * 2, p2 * 2, p3 * 2].join('/'), '1146/1444/2872');

// ---------- ② 从文案抽数自校验 ----------
const ledger = HP.lucaiLedger;
// 起汤卡：逐行「N 斤 × M 元 ⇒ 金额」
const soupBlock = ledger[0];
const mul = [];
soupBlock.rows.forEach((r) => {
  const m = /([\d.]+)\s*斤\s*×\s*([\d.]+)\s*元/.exec(r.label);
  const v = /([\d,.]+)\s*元/.exec(r.val);
  if (m && v) mul.push({ label: r.label, a: Number(m[1]), b: Number(m[2]), val: toYuan(v[1]) });
});
ck('起汤卡乘法行数（6 行有金额 + 水 0 元）', mul.length, 6);
mul.forEach((x) => ck('乘法 ' + x.label, Math.abs(x.a * x.b - x.val) < 1e-9, true, x.a * x.b + ' vs 文案 ' + x.val));
const soupSum = soupBlock.rows.reduce((a, r) => { const v = /([\d,.]+)\s*元/.exec(r.val); return a + (v ? toYuan(v[1]) : 0); }, 0);
ck('起汤卡 7 行合计 = 330.8', soupSum.toFixed(1), '330.8');
ck('起汤卡标题含「330.8 元 ÷ 150 份 = 2.21」', /330\.8\s*元\s*÷\s*150\s*份\s*=\s*2\.21/.test(soupBlock.title + soupBlock.result), true);

// 第一锅：每行「生货 X + 卤水料 Y + 续料 Z + 盐姜 W ⇒ 金额」
const potBlock = ledger[1];
const parseSum = (s) => {
  const seg = /生货\s*([\d.]+)\s*\+\s*卤水料\s*([\d.]+)\s*\+\s*续料\s*([\d.]+)\s*\+\s*盐姜\s*([\d.]+)/.exec(s);
  if (!seg) return null;
  const parts = [seg[1], seg[2], seg[3], seg[4]].map(Number);
  return { sum: parts.reduce((a, b) => a + b, 0), parts };
};
const expPot = [
  ['卤鸡爪', 75, 11.05, 13.30, 1.00, 100.35],
  ['卤猪蹄', 88, 8.84, 10.64, 0.80, 108.28],
  ['卤牛腱', 114, 6.63, 7.98, 0.60, 129.21],
];
expPot.forEach(([nm, a, b, c, d, tot], i) => {
  const row = potBlock.rows[i];
  const got = parseSum(row.label);
  ck(nm + ' 四段相加', got ? got.sum.toFixed(2) : 'parse-fail', tot.toFixed(2), JSON.stringify(got && got.parts));
  ck(nm + ' 四段数值', got ? got.parts.join('/') : '-', [a, b, c, d].join('/'));
  ck(nm + ' 行金额', toYuan(/([\d,.]+)\s*元/.exec(row.val)[1]), tot);
});
ck('三张批卡合计 = 337.84', (100.35 + 108.28 + 129.21).toFixed(2), '337.84');
ck('整锅对账 277+26.52+31.92+2.40 = 337.84', (277 + 26.52 + 31.92 + 2.40).toFixed(2), '337.84');
ck('生货合计 75+88+114 = 277', 75 + 88 + 114, 277);
ck('底价合计 11.05+8.84+6.63 = 26.52', (11.05 + 8.84 + 6.63).toFixed(2), '26.52');
ck('续料合计 13.30+10.64+7.98 = 31.92', (13.30 + 10.64 + 7.98).toFixed(2), '31.92');
ck('盐姜合计 1.00+0.80+0.60 = 2.40', (1.00 + 0.80 + 0.60).toFixed(2), '2.40');
ck('续料拆分 60÷2 + 1.92 = 31.92', (60 / 2 + 1.92).toFixed(2), '31.92');
ck('小料（不含盐）0.40+0.30+0.72+0.50 = 1.92', (0.40 + 0.30 + 0.72 + 0.50).toFixed(2), '1.92');
ck('续料按斤分 31.92×5/12、×4/12、×3/12', [31.92 * 5 / 12, 31.92 * 4 / 12, 31.92 * 3 / 12].map((x) => x.toFixed(2)).join('/'), '13.30/10.64/7.98');
ck('文案含「337.84」「100.35」「108.28」「129.21」',
  ['337.84', '100.35', '108.28', '129.21'].every((k) => text.includes(k)), true);

// 第二锅
const b2 = ledger[2];
ck('第二锅仍 100.35 / 108.28 / 129.21', /100\.35 \/ 108\.28 \/ 129\.21/.test(text), true);
ck('第二锅底价仍 2.21 元/斤', /2\.21\s*元\/斤/.test(text), true);
ck('第二锅 26.52 + 34.32', (26.52 + 34.32).toFixed(2), '60.84', '= 26.52 + (31.92+2.40)');

// 出成与克重
ck('出成 5×70%=3.5 斤', Math.abs(5 * 0.7 - 3.5) < 1e-9, true);
ck('出成 4×75%=3 斤', Math.abs(4 * 0.75 - 3) < 1e-9, true);
ck('出成 3×60%=1.8 斤', Math.abs(3 * 0.6 - 1.8) < 1e-9, true);
ck('克重 3.5 斤=1750g', 3.5 * 500, 1750);
ck('克重 3 斤=1500g', 3 * 500, 1500);
ck('克重 1.8 斤=900g', 1.8 * 500, 900);
ck('投料克重 5/4/3 斤 = 2500/2000/1500g', [5 * 500, 4 * 500, 3 * 500].join('/'), '2500/2000/1500');
ck('下货 12 斤 ≤ 20 斤汤重的 2/3（13.33）', 12 <= 20 * 2 / 3, true);

// 老法反例
ck('老法 362.72÷200 = 1.81', (362.72 / 200).toFixed(2), '1.81');
ck('老法 362.72÷50 = 7.25', (362.72 / 50).toFixed(2), '7.25');
ck('累计 330.8+31.92 = 362.72', (330.8 + 31.92).toFixed(2), '362.72');
ck('文案含 1.81 与 7.25', /1\.81/.test(text) && /7\.25/.test(text), true);

// 配方来源硬约束（写进文案与模板的量必须一致）
ck('文案写明 20 斤卤水 / 大棒骨 10 斤 / 鸡架 7.5 斤 / 香料包 300g / 首锅盐 10g 每斤卤水',
  ['20 斤卤水', '大棒骨 10 斤', '7.5 斤', '300g', '首锅 10g/斤卤水'].every((k) => text.includes(k)), true);
ck('文案写明出成来源区间 70/75/60', /鸡爪 70%/.test(text) && /猪蹄 75%/.test(text) && /牛腱 60%/.test(text), true);
ck('文案写明价格是假设价', /假设价/.test(text), true);
ck('文案不再出现旧配比（猪棒骨 10斤×22 / 出成 85%）', !/猪棒骨/.test(text) && !/85%/.test(text), true);

// 模板一致性（老板照着模板能填出这套数）
const T = (k) => TEMPLATES.find((x) => x.tpl_key === k) || {};
const lsl = T('wuxiang_lushuiliao');
ck('起汤模板 7 行且量与文案一致', JSON.stringify((lsl.lines || []).map((l) => [l.qty, l.unit])), JSON.stringify([[5000, '克'], [3750, '克'], [25000, '毫升'], [350, '克'], [300, '克'], [300, '克'], [200, '克']]));
ck('起汤模板 产出 150 份（1 份 = 1 斤生货）', (lsl.mode || '') + '/' + (lsl.batch_unit || '') + '/' + lsl.batch_output, 'B/份/150');
const zhuti = T('lu_zhuti');
ck('新增模板 卤猪蹄（5 行骨架：生货 500g + 卤水料 + 续料 + 盐 + 姜）',
  (zhuti.lines || []).length === 5 && /猪蹄（生货1斤/.test(zhuti.lines[0].line_name) && zhuti.lines[0].qty === 500
  && /卤水料（起汤底价/.test(zhuti.lines[1].line_name) && /本锅续料费（整锅合计/.test(zhuti.lines[2].line_name), true);
ck('卤菜模板 6 道都在（鸡爪/猪蹄/牛腱/蛋/豆干/藕）',
  TEMPLATES.filter((t) => /^lu_/.test(t.tpl_key)).map((t) => t.tpl_key).sort().join(','),
  'lu_dan,lu_dougan,lu_jizhua,lu_niurou,lu_ou,lu_zhuti');

// 术语口径（沿用 R1031 红线）
const step4 = HP.lucaiSteps[4];
ck('文案不含系统不存在的「售卖卡」', !text.includes('售卖卡'), true);
ck('第4步写明克重=这锅熟货总克数（不是 200g）', /不是 200g/.test(step4.how) && /1750g/.test(step4.how) && /1500g/.test(step4.how) && /900g/.test(step4.how), true);
ck('第4步含「每100g」「这一份多少克」「规格试算」「复制成独立卡」',
  ['每100g', '这一份多少克', '规格试算', '复制成独立卡'].every((k) => step4.how.includes(k)), true);
ck('称重边界已写入规则',
  HP.lucaiRule.includes('不按每单实际克数自动扣减') && HP.lucaiRule.includes('每100g成本×当月售出斤数'), true);

// 盐只算一次（E1033：补汤补盐 + 补食材补盐是行业口径，但案例里不能把盐记两遍）
ck('批卡盐行合计 50+40+30=120g = 10g/斤生货', 50 + 40 + 30, 120);
ck('续料费小料里不再含盐（0.40+0.30+0.72+0.50 里没有盐）', !/小料[^）]*盐/.test(text) || /盐不重复算/.test(text), true);
ck('文案写明「盐不重复算」且补汤每斤水补 8g 盐', /盐不重复算/.test(text) && /每斤水再补 8g 盐/.test(text), true);

// 香料包 300g 的 14 味配比：逐项相加必须等于文案与模板里的 300g（防「方子加起来对不上」）
const SPICE = [['桂皮', 20], ['小茴香', 20], ['八角', 25], ['陈皮', 20], ['草果', 15], ['栀子', 20], ['山奈', 20], ['甘草', 20], ['砂仁', 10], ['白扣', 10], ['白芷', 10], ['丁香', 5], ['花椒', 25], ['干辣椒', 80]];
ck('香料包 14 味逐项相加 = 300g', SPICE.reduce((a, x) => a + x[1], 0), 300);
ck('香料包配比块 14 味与克数全部写在文案里',
  SPICE.every(([n, g]) => HP.lucaiSpice.includes(n + ' ' + g + 'g')), true);
ck('香料包配比与起汤模板用量一致（300g）', /共 300g/.test(HP.lucaiSpice) && (lsl.lines || []).some((l) => /香料包/.test(l.line_name) && l.qty === 300), true);
ck('FAQ 分组名保持原状（上手录账 / 菜品与成本卡 / 口径与数据 / 会员与订单）',
  HP.faqGroups.map((g) => g.name).join('/'), '上手录账/菜品与成本卡/口径与数据/会员与订单');
ck('卤菜案例不含数据来源/外链标注', !/来源|公开|http|mylucai|CCTV/i.test(text), true);
ck('文案不再有旧的 305g / 331.8 / 338.32 / 364.20 口径',
  !/305g/.test(text) && !/331\.8/.test(text) && !/338\.32/.test(text) && !/364\.20/.test(text), true);

const bad = rowsOut.filter((x) => x.startsWith('❌'));
console.log(rowsOut.join('\n'));
console.log('\n总计 ' + rowsOut.length + ' 项，失败 ' + bad.length + ' 项');
process.exit(bad.length ? 1 : 0);
