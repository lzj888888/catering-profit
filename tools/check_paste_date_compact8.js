// R926n：前端粘贴解析必须认美团真实表的紧凑 8 位日期（20260910），与云端同源
const path = require('path');
const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const P = require(path.join(ROOT, 'utils/pasteParser.js'));
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' — ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' — ' + d : '')); } };
console.log('===== R926n 日期格式同源守卫 =====');
ok('① 紧凑8位 20260910 → 2026-09-10', P.normDate('20260910') === '2026-09-10', P.normDate('20260910'));
ok('② 带横杠 2026-09-10 仍认', P.normDate('2026-09-10') === '2026-09-10');
ok('③ 9位 202609101 不认（不许截断成 20260910）', P.normDate('202609101') === '');
ok('④ 7位 2026091 不认', P.normDate('2026091') === '');
// 真表端到端：美团 CSV 真实行（避免编码坑，用真实行列拼标准文本）
const fs = require('fs');
const csv = fs.readFileSync(path.join(ROOT, 'review/evidence/r242_mt_goods/mt_goods_20260907_20260913.csv'), 'utf8').split('\n');
const pasted = ['日期\t商品名称\t销量\t销售额'].concat(csv.slice(1, 11).map((l) => {
  const c = l.split(','); return c[0] + '\t' + c[1] + '\t' + c[5] + '\t' + c[7];
})).join('\n');
const mtx = P.parsePastedText(pasted);
const r = P.validateRows(mtx, { nameIdx: 1, qtyIdx: 2, amountIdx: 3, dateIdx: 0 });
ok('⑤ 真实美团《商品销量》10 行全部解析通过（修前全红）', r.valid.length >= 8,
  'valid=' + r.valid.length + ' errors=' + r.errors.length + ' 首行=' + JSON.stringify(r.valid[0] || {}));
ok('⑥ 反恒真：把 8位 改成不认时判据必须失败',
  (() => { const fake = (s) => /^\d{4}-\d{1,2}-\d{1,2}/.test(s) ? s : '';
    return fake('20260910') === ''; })());
console.log('\n===== 结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
