// R802：第三层损耗率删除输入口后的行为验证
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '../../..');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };

const j = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
const w = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.wxml'), 'utf8');

console.log('=== A. 界面彻底删除 ===');
ok('① wxml 无 onLoss 绑定', w.indexOf('bindinput="onLoss"') < 0);
ok('② wxml 无损耗率标签', w.indexOf('{{t.lossRate}}') < 0);
ok('③ 页面 t 映射无损耗率键', j.indexOf('lossRate: TERMS.card.lossRate') < 0);

console.log('\n=== B. 提交规则：新卡恒 0 / 老卡保留 ===');
const expr = 'loss_pct: this.data.isEdit ? (Number(this.data.lossRate) || 0) : 0';
ok('④ 5 处提交全用统一表达式（新0 Edit保留）', (j.match(new RegExp(expr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length === 5,
  ((j.match(new RegExp(expr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length) + ' 处');
ok('⑤ 无残留的旧提交写法', j.indexOf('loss_pct: Number(this.data.lossRate) || 0') < 0);

console.log('\n=== C. 云端字段保留（老卡数据不炸）===');
const svc = fs.readFileSync(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'), 'utf8');
const val = fs.readFileSync(path.join(ROOT, 'cloudfunctions/saveCostCard/validate.js'), 'utf8');
ok('⑥ 引擎 lossPct 公式仍在（老卡 3% 照旧算）', svc.indexOf('lossPct') >= 0);
ok('⑦ 云端校验仍接受 loss_pct（老数据合法）', val.indexOf('loss_pct') >= 0);

console.log('\n=== D. 老卡成本不因删除而改变（真跑引擎）===');
const { calcCostCard } = require(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'));
const oldCard = calcCostCard({ mode: 'A', lossPct: 3, lines: [{ quantity: 100, net_unit_cost: 125 }] });
const newCard = calcCostCard({ mode: 'A', lossPct: 0, lines: [{ quantity: 100, net_unit_cost: 125 }] });
ok('⑧ 老卡(3%)成本=' + oldCard.unit_cost_fen + ' 分、新卡(0%)=' + newCard.unit_cost_fen + ' 分',
  oldCard.unit_cost_fen === 129 && newCard.unit_cost_fen === 125);
ok('⑨ 两者不同 ⇒ 保留老卡原值是必要的（否则老卡成本当场变）', oldCard.unit_cost_fen !== newCard.unit_cost_fen);

console.log('\n===== R802 探针：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
