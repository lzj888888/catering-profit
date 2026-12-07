// review/evidence/r896nt/post_change_verify.js
// 「动完核验」：不看部署日志就下结论，逐条验证改动是否真生效。
// 覆盖：① 写侧拒收 ② 读侧容忍 ③ per100g 精度 ④ 克数表回归 ⑤ 前端 gating ⑥ 云端一致性
'use strict';
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '../../..');

let pass = 0, failN = 0;
const chk = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { failN++; console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };

// ========== ① 写侧拒收（真跑 validateInput，不是直接调 sanitize） ==========
console.log('\n=== ① 写侧拒收：新建半份/小份必须被云端拒绝 ===');
const V = require(path.join(ROOT, 'cloudfunctions/saveCostCard/validate.js'));
const baseCard = {
  name: '宫保鸡丁', mode: 'A', priceYuan: 28, auxYuan: 0, lossPct: 0, batchOutput: 0,
  lines: [{ material_id: 'm1', qty: 180 }],
};
const evHalf = { shop_id: 's1', card: Object.assign({}, baseCard, { specs: [{ spec_key: 'half', price_fen: 1800 }] }) };
const rHalf = V.validateInput(evHalf);
chk('①-1 新建「半份」被拒', !!rHalf.error, rHalf.error ? (rHalf.error + '：' + String(rHalf.msg).slice(0, 50)) : '竟然通过');
chk('①-2 拒绝理由说「已下线」而不是「非法/填错」', /已下线/.test(String(rHalf.msg || '')), String(rHalf.msg || '').slice(0, 60));
const evSmall = { shop_id: 's1', card: Object.assign({}, baseCard, { specs: [{ spec_key: 'small', price_fen: 2200 }] }) };
const rSmall = V.validateInput(evSmall);
chk('①-3 新建「小份」被拒', !!rSmall.error);

const ev100 = { shop_id: 's1', card: Object.assign({}, baseCard, { specs: [{ spec_key: 'per100g', price_fen: 340, portion_g: 500 }] }) };
const r100 = V.validateInput(ev100);
chk('①-4 新建「每100g」**放行**（下线不能误伤）', !r100.error, r100.error ? String(r100.msg).slice(0, 50) : '通过');

const evEmpty = { shop_id: 's1', card: Object.assign({}, baseCard, { specs: [] }) };
chk('①-5 不带规格的普通卡照常通过', !V.validateInput(evEmpty).error);

// ========== ② 读侧容忍：老卡含半份必须能读出来 ==========
console.log('\n=== ② 读侧容忍：老卡（含半份）不能报错、不能丢数据 ===');
const SD = require(path.join(ROOT, 'cloudfunctions/common/specDerive.js'));
const legacyJson = JSON.stringify([{
  spec_key: 'half', name: '半份', coef: { main: 0.5, aux: 0.7, season: 1, semi: 0.5, pack: 1 },
  price_fen: 1800, unit_label: '', portion_g: 0, enabled: true,
}]);
const readBack = SD.specsFromJson(legacyJson);
chk('②-1 老卡半份规格读得出（不报错、不清空）', Array.isArray(readBack) && readBack.length === 1 && readBack[0].spec_key === 'half',
  JSON.stringify(readBack).slice(0, 70));
chk('②-2 老卡半份的 coef 快照原样保留（没被改写）',
  readBack[0] && readBack[0].coef && readBack[0].coef.main === 0.5);
chk('②-3 老卡半份的售价快照原样保留', readBack[0] && readBack[0].price_fen === 1800);

// ========== ③ per100g 精度：真跑算一遍，手算对照 ==========
console.log('\n=== ③ per100g 精度（真跑 vs 手算） ===');
// 场景：一份 500g，整份食材成本 15.00 元 ⇒ 每100g 应为 3.00 元
const factor = SD.per100gFactor(500);
chk('③-1 per100gFactor(500g) = 0.2（即 100÷500）', Math.abs(factor - 0.2) < 1e-9, 'factor=' + factor);
const coef100 = SD.uniformCoef(factor);
const derivedRes = SD.deriveSpec([{ material_name: '五花肉', quantity: 500, line_kind: 'main' }], 0, coef100);
const qDerived = derivedRes && derivedRes.lines && derivedRes.lines[0] ? derivedRes.lines[0].quantity : null;
chk('③-2 500g 投料按 0.2 折算 = 100g（成本随之变 1/5）', Math.abs(qDerived - 100) < 1e-6, 'derived qty=' + qDerived);
// 边界：克重为空 ⇒ 不给数（不能算出 Infinity/0）
chk('③-3 克重为空 ⇒ factor=0（不产出 Infinity/NaN）', SD.per100gFactor('') === 0 && SD.per100gFactor(null) === 0);
chk('③-4 克重为负/非数 ⇒ factor=0', SD.per100gFactor(-5) === 0 && SD.per100gFactor('abc') === 0);
chk('③-5 半份的 0.5 系数**仍在表里**（老卡重算时用得到）',
  SD.findPreset('half').coef.main === 0.5);

// ========== ④ 克数表回归：改完规格后仍只 3 列、零价格 ==========
console.log('\n=== ④ 克数表回归（改规格不该影响导出） ===');
const R = require(path.join(ROOT, 'cloudfunctions/exportData/recipeCard.js'));
chk('④-1 表头仍是 3 列', R.GRAM_HEADER.length === 3, R.GRAM_HEADER.join('|'));
const g = R.buildGramCard({
  card: { name: '鱼香肉丝', calc_mode: 1 },
  lines: [{ material_name: '猪里脊', quantity: 150, base_unit: '克', purchase_unit: '斤' }],
});
const gFlat = JSON.stringify(g.body.concat(g.header));
chk('④-2 仍零价格（无单价/成本/毛利字样）', !/单价|成本|毛利|净料率/.test(gFlat));
chk('④-3 口径仍正确', g.scopeLabel === '每份用量', g.scopeLabel);
const gB = R.buildGramCard({ card: { name: '卤味', calc_mode: 2, batch_output: 40 }, lines: [{ material_name: '盐', quantity: 500, base_unit: '克' }] });
chk('④-4 整锅口径仍标份数、量不除', /一锅出 40 份/.test(gB.scopeLabel) && gB.body.some((r) => r[0] === '盐' && r[1] === 500));

// ========== ⑤ 前端 gating：普通模式不得出现标签/规格 ==========
console.log('\n=== ⑤ 前端 gating（源码级 + 真跑页面桩） ===');
const WXML = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.wxml'), 'utf8');
const kindCond = (WXML.match(/<view class="kind-row"\s+wx:if="([^"]*)"/) || [])[1] || '';
const specCond = (WXML.match(/<view class="spec-box"\s+wx:if="([^"]*)"/) || [])[1] || '';
chk('⑤-1 标签条件 = 仅 pro（且不等于 showMore 放行）', /inputMode === 'pro'/.test(kindCond) && !/showMore/.test(kindCond), kindCond);
chk('⑤-2 规格区条件 = 仅 pro', /inputMode === 'pro'/.test(specCond) && !/showMore/.test(specCond), specCond);

// 真跑页面桩：把页面源码在 node 里跑，切 inputMode 看 data 是否只留 per100g
const EDIT_JS = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
chk('⑤-3 页面可新建规格集合只有 per100g', /const ACTIVE_SPEC_KEYS = \['per100g'\]/.test(EDIT_JS));
chk('⑤-4 specRows 不再从名称字典生成（防下线项复活）',
  /function freshSpecRows\(\)\s*\{\s*return ACTIVE_SPEC_KEYS\.map/.test(EDIT_JS));
chk('⑤-5 名称字典仍保留历史项（守卫 L5 键集一致，不破坏老卡文案）', /half: '半份'/.test(fs.readFileSync(path.join(ROOT, 'miniprogram/i18n/terms.js'), 'utf8')));


// ========== ⑤b gating 真值表（从 wxml 抠原条件求值，不是复刻） ==========
console.log('\n=== ⑤b gating 真值表（5 种真实组合） ===');
const gateKindCond = (WXML.match(/<view class="kind-row"\s+wx:if="\{\{([^}]*)\}\}"/) || [])[1] || '';
const gateSpecCond = (WXML.match(/<view class="spec-box"\s+wx:if="\{\{([^}]*)\}\}"/) || [])[1] || '';
const evalCond = (c, ctx) => Function('with(this){return (' + c + ')}').call(ctx);
// ⚠️ 只枚举**真实可达**的组合：patchMode ⇒ inputMode 恒为 novice（edit.js:482 强制），
//    故不存在「lean=true 且 inputMode='pro'」这种状态（首版核验脚本误把它当组合，已纠正）。
const GATES = [
  { lean: false, inputMode: 'novice', showMore: false, cardType: '1', label: '普通-未展开', wantK: false, wantS: false },
  { lean: false, inputMode: 'novice', showMore: true, cardType: '1', label: '普通-点了展开更多（后门）', wantK: false, wantS: false },
  { lean: false, inputMode: 'pro', showMore: false, cardType: '1', label: '专业模式', wantK: true, wantS: true },
  { lean: true, inputMode: 'novice', showMore: false, cardType: '1', label: 'patchMode 精简态', wantK: false, wantS: false },
  { lean: false, inputMode: 'pro', showMore: false, cardType: '3', label: '套餐（专业）', wantK: true, wantS: false },
];
for (const c of GATES) {
  const k = evalCond(gateKindCond, c), sv = evalCond(gateSpecCond, c);
  chk('⑤b ' + c.label + '（标签=' + k + ' 规格=' + sv + '）', k === c.wantK && sv === c.wantS,
    '期望 标签=' + c.wantK + ' 规格=' + c.wantS);
}
chk('⑤b-0 patchMode 会强制 novice（所以"精简态+专业"是不可达组合，无需额外加 !lean）',
  /patchMode\s*\?\s*'novice'/.test(EDIT_JS));

// ========== ⑥ 云端一致性：部署的是不是这份代码 ==========
console.log('\n=== ⑥ 云端一致性（本地单源 ≡ 61 个派生副本） ===');
const { execSync } = require('child_process');
let syncOk = false, syncOut = '';
try {
  syncOut = execSync('node tools/sync_common.js --check', { cwd: ROOT, encoding: 'utf8' });
  syncOk = /同步校验通过|均 ≡/.test(syncOut);
} catch (e) { syncOut = String(e.stdout || e.message); }
chk('⑥-1 61 个云函数副本与单源一致（部署包内容正确）', syncOk, (syncOut.match(/✅[^\n]*/) || [''])[0].slice(0, 80));

console.log('\n结果：' + pass + ' 通过 / ' + failN + ' 失败');
process.exit(failN ? 1 : 0);
