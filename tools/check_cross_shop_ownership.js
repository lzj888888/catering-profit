// tools/check_cross_shop_ownership.js —— 第 350 套件（R833）
//
// 守：云函数用管理员权限读库，da.get() 只按业务 id 取、不注入 shop_id。
//   如果只验「传入的 shopId 属于调用者」，而不验「取到的文档也属于这家店」，
//   就能传本人 shop_id + 他店的业务 id 改/删他店数据。
//
// 🔴 为什么静态守而不真跑：这四个 controller 都依赖 wx-server-sdk 云端上下文，
//   桩真跑需要整体 mock db；本守卫用「源码形态 + 变异证伪」足够防回归，
//   且变异体证明判据不是恒真。真云越权路径已在 NOTE 里记证据。
//
// 判据：
//   A 四处 `da.get` 之后必须紧跟 shop_id 归属比较（owned() 或内联）
//   B `owned()` 函数在 saveMaterial/saveAsset 中存在且语义正确
//   C saveCostCard/syncCostCard 的内联归属比较在场
//   D 反恒真：把归属校验摘掉，判据必须判红

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let pass = 0, fail = 0;
const ok = (c, m, d) => { if (c) { pass++; console.log('  ✅ ' + m + (d ? '  (' + d + ')' : '')); } else { fail++; console.log('  ❌ ' + m + (d ? '  (' + d + ')' : '')); } };

const F = {
  mat: 'cloudfunctions/saveMaterial/index.js',
  asset: 'cloudfunctions/saveAsset/index.js',
  card: 'cloudfunctions/saveCostCard/index.js',
  sync: 'cloudfunctions/syncCostCard/index.js',
};
const SRC = Object.keys(F).reduce((o, k) => (o[k] = read(F[k]), o), {});

console.log('===== A · owned() 归属判定函数 =====');
['mat', 'asset'].forEach((k) => {
  const s = SRC[k];
  const fn = /function owned\(exist, shopId\)\s*\{\s*return exist && String\(exist\.shop_id \|\| ''\) === String\(shopId \|\| ''\) \? exist : null;\s*\}/.test(s);
  ok(`A-${k} owned() 语义正确（取不到/跨店 ⇒ null）`, fn);
});

console.log('\n===== B · 四处 da.get 后都必须校验归属 =====');
const SITES = [
  ['mat', /const exist = owned\(await da\.get\('shop_material', m\.id\), shopId\);/g, 2, 'saveMaterial 删/改'],
  ['asset', /const exist = owned\(await da\.get\('shop_amortize', (?:v\.asset\.asset_id|a\.asset_id)\), shopId\);/g, 2, 'saveAsset 删/改'],
];
SITES.forEach(([k, re, n, label]) => {
  const hits = SRC[k].match(re);
  ok(`B-${k} ${label} 两处都过 owned()`, !!hits && hits.length === n,
    '命中 ' + (hits ? hits.length : 0) + '/' + n);
});

console.log('\n===== C · 成本卡读原料不得跨店 =====');
['card', 'sync'].forEach((k) => {
  const s = SRC[k];
  // da.get 结果赋给 got，然后再与 shopId 比较
  const re = /const got = await da\.get\('shop_material', String\(ln\.material_id\)\);[\s\S]{0,240}?String\(got\.shop_id \|\| ''\) === String\(shopId \|\| ''\)/.test(s);
  ok(`C-${k} da.get 原料后校验 shop_id`, re);
});

console.log('\n===== D · 反恒真：摘掉归属校验必须判红 =====');
(function () {
  // 判据函数：给定源码片段，判断是否带归属校验
  const guarded = (s) => /owned\(await da\.get/.test(s)
    || /String\(got\.shop_id \|\| ''\) === String\(shopId \|\| ''\)/.test(s);
  const real = SRC.mat;
  const mutated = real
    .replace(/const exist = owned\(await da\.get\('shop_material', m\.id\), shopId\);/g,
      "const exist = await da.get('shop_material', m.id);");
  ok('D-① 真源码被判"有归属校验"', guarded(real) === true);
  ok('D-② 摘掉 owned 后判红（判据有牙，不是恒真）',
    mutated !== real && guarded(mutated) === false);
  // 内联形态也要能识别
  const inline = "const got = await da.get('shop_material', id);\nif (String(got.shop_id || '') === String(shopId || '')) use(got);";
  ok('D-③ 内联归属比较形态也能被识别', guarded(inline) === true);
}());

console.log(`\n===== 跨店归属守卫结果：${pass} 通过 / ${fail} 失败 =====`);
process.exit(fail === 0 ? 0 : 1);
