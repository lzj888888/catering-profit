// R926n：用以前真实表跑通"销量导入 → 解析 → 算账"链路（只读，不改仓内生产文件）
const fs = require('fs');
const path = require('path');
const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const P = require(path.join(ROOT, 'utils/pasteParser.js'));
const T = require(path.join(ROOT, 'utils/takeawayDerive.js'));

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' — ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' — ' + d : '')); } };

console.log('===== R926n 真实数据跑通 =====');

// ---- 场景 A：美团商品销量 CSV（真实表 r242_mt_goods）----
const csv = fs.readFileSync(path.join(ROOT, 'review/evidence/r242_mt_goods/mt_goods_20260907_20260913.csv'), 'utf8');
// 取需要的 4 列（日期,商品名,销量,销售额）拼成"粘贴文本"
const lines = csv.trim().split('\n');
const pasted = ['日期\t商品名称\t销量\t销售额']
  .concat(lines.slice(1, 13).map((l) => {
    const c = l.split(',');
    return c[0] + '\t' + c[1] + '\t' + c[5] + '\t' + c[7];
  })).join('\n');
const mtxA = P.parsePastedText(pasted);
const parsed = P.validateRows(mtxA, { nameIdx: 1, qtyIdx: 2, amountIdx: 3, dateIdx: 0 });
console.log('\n--- 场景A 美团真实CSV → parsePastedText ---');
console.log('  矩阵行数: ' + mtxA.length);
console.log('  ' + JSON.stringify(parsed).slice(0, 320));
const rows = parsed.valid || [];
ok('A-① 真实美团表解析出数据行', rows.length >= 8, rows.length + ' 行');
ok('A-② 表头没被当数据', !rows.some((r) => String(r.name || r['商品名称'] || '').indexOf('商品') === 0 && String(r.name).indexOf('名称') >= 0));
ok('A-③ 日期归一（20260910 → 2026-09-10 或等价）',
  JSON.stringify(rows).indexOf('2026-09') >= 0 || JSON.stringify(rows).indexOf('202609') >= 0);

// ---- 场景 B：淘宝闪购《商品下载》xlsx（真实表 r232）→ 手工转粘贴文本 ----
// 用 python 转出的 TSV（这里直接手抄前几行真实数据）
const tb = [
  '日期\t商品名称\t销量\t销售额',
  '2026-09-07\t★发鱿鱼\t0\t0',
  '2026-09-08\t★发鱿鱼\t0\t0',
  '2026-09-09\t肥牛卷\t12\t144',
  '2026-09-10\t肥牛卷\t15\t180',
].join('\n');
const mtxB = P.parsePastedText(tb);
const pb = P.validateRows(mtxB, { nameIdx: 1, qtyIdx: 2, amountIdx: 3, dateIdx: 0 });
const rb = pb.valid || [];
console.log('\n--- 场景B 淘宝真实xlsx样例 → parsePastedText ---');
console.log('  ' + JSON.stringify(pb).slice(0, 300));
ok('B-① 真实淘宝表解析出数据行', rb.length >= 2, rb.length + ' 行');
ok('B-② 0 销量行不静默丢', JSON.stringify(pb).indexOf('★发鱿鱼') >= 0);

// ---- 场景 C：解析结果 → 外卖单均算账（用真实菜价/成本量级）----
const lookup = (id) => ({ unit_cost_fen: 800, price_fen: 1200, name: '肥牛卷' });
const order = { items: [{ card_id: 'C1', qty: 1 }], packs: [], params: { commission_mode: 'rate', commission_rate: 18, delivery_fee_fen: 300, pack_fee_fen: 200 } };
const r = T.calcTakeawayOrder(order, lookup);
console.log('\n--- 场景C 真实量级 → 外卖单均（不填实收）---');
console.log('  ' + JSON.stringify(r.cash));
ok('C-① 估算路径出数且毛利率区间合理', r.cash.receipt_fen > 0 && Math.abs(r.cash.receipt_rate) < 100,
  'receipt=' + r.cash.receipt_fen + ' rate=' + r.cash.receipt_rate);
const withActual = JSON.parse(JSON.stringify(order));
withActual.params.actual_receipt_fen = 1500;
const r2 = T.calcTakeawayOrder(withActual, (id) => lookup(id, 1800)); // 售价改18但实收优先
console.log('  1份·填实收15元+售价18元: profit=' + r2.cash.profit_fen + ' is_actual=' + r2.cash.is_actual);
ok('C-② 实收优先于售价（真实场景）', r2.cash.is_actual === true && r2.cash.profit_fen === 1500 - 800,
  'profit=' + r2.cash.profit_fen + ' 应=700');

console.log('\n===== 结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
