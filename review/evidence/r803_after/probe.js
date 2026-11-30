// R803：R802 删除后的后遗症审计
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '../../..');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };

console.log('=== 1. 三副本引擎口径仍一致 ===');
for (const f of ['cloudfunctions/calcBom/service.js', 'cloudfunctions/saveCostCard/service.js', 'cloudfunctions/syncCostCard/service.js']) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  ok(f.split('/')[1] + ' 仍有 lossPct 公式', /lossPct/.test(src));
}
console.log('\n=== 2. 老卡读出/同步链路不丢 loss_rate ===');
for (const f of ['cloudfunctions/getCostCard/service.js', 'cloudfunctions/getCardVersions/service.js', 'cloudfunctions/syncCostCard/service.js']) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  ok(f.split('/')[1] + ' 保留 loss_rate', src.indexOf('loss_rate') >= 0);
}
console.log('\n=== 3. 新卡恒0 / 老卡保留 ===');
const JE = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
const expr = 'loss_pct: this.data.isEdit ? (Number(this.data.lossRate) || 0) : 0';
ok('① 5 处提交仍统一', (JE.split(expr).length - 1) === 5, (JE.split(expr).length - 1) + ' 处');
const calc = (isEdit, lr) => isEdit ? (Number(lr) || 0) : 0;
ok('② 老卡(3%)提交=3', calc(true, '3') === 3);
ok('③ 新卡(data残留3)提交=0', calc(false, '3') === 0);
console.log('\n=== 4. 连续录入 ===');
ok('④ afterSaved 清 isEdit ⇒ 下一道按新卡', JE.indexOf('isEdit: false,') >= 0 && JE.indexOf("card_code: ''") >= 0);
console.log('\n=== 5. 死数据盘点（非 BUG）===');
const terms = fs.readFileSync(path.join(ROOT, 'miniprogram/i18n/terms.js'), 'utf8');
const W = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.wxml'), 'utf8');
ok('⑤ terms 仍有 3 条无引用文案（死数据）', terms.indexOf('lossExplain') >= 0 && W.indexOf('lossExplain') < 0);
ok('⑥ 导入仍产 lossRate 但新卡提交=0 ⇒ 不生效', fs.readFileSync(path.join(ROOT, 'utils/dishImport.js'), 'utf8').indexOf('lossRate:') >= 0 && calc(false, '3') === 0);
console.log('\n===== R803 后遗症审计：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
