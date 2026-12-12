// tools/check_cross_shop_ownership.js —— 第 328 套件（R833 建，R835 修「假绿」）
//
// 守：云函数用管理员权限读库，da.get() 只按业务 id 取、不注入 shop_id。
//   如果只验「传入的 shopId 属于调用者」，而不验「取到的文档也属于这家店」，
//   就能传本人 shop_id + 他店的业务 id 改/删他店数据。
//
// 🔴 R835 修复记录（这个文件自己曾经是假绿）：
//   原 `const ok = (c, m, d)` 是「条件在前、标签在后」，但 9 处调用全写成
//   `ok('标签文字', 布尔值)` ⇒ 第一个参数永远是非空字符串（真值）⇒ **9 条断言 100% 恒真**，
//   输出打印的是 `✅ true` 而不是标签。变异测试证实：把 saveMaterial 的 owned() 摘掉，
//   本套件仍报 9 通过 / 0 失败。也就是说 R833 的跨店修复**当时没有任何机器判据在守**。
//   ⇒ 现在把签名改成 (m, c, d)，并把反恒真从「自己跟自己的字符串比」改成「真变异体」。
//
// 另修：原 C 判据把变量名写死成 `const got`，只覆盖 syncCostCard 的 dry_run 分支(:96)，
//   漏掉正式写路径(:237 用的是 `const mat`)，且 saveCostCard 的 got 也只是碰巧命中。
//   ⇒ 现在改成「扫所有 da.get('shop_*') 落点，逐个判其后 600 字内有无 shop_id 归属比较」，
//   与变量名无关，新增 da.get 落点会自动纳入判据面。
//
// 判据（11 条）：
//   A owned() 函数在 saveMaterial/saveAsset 中存在且语义正确
//   B 每个 da.get('shop_*') 落点都带归属校验（owned 包裹 或 附近 shop_id 比较）
//   C 内联形态（变量名任意）也能被识别
//   D 反恒真：三个变异体（摘 owned / 摘内联比较 / 换变量名）必须判红

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let pass = 0, fail = 0;
// 🔴 签名是 (标签, 条件, 明细)：标签在前，条件在后 —— 顺序颠倒过一次，别再来第二遍。
const ok = (m, c, d) => { if (c) { pass++; console.log('  ✅ ' + m + (d ? '  (' + d + ')' : '')); } else { fail++; console.log('  ❌ ' + m + (d ? '  (' + d + ')' : '')); } };

// 🔴 R853：原来只扫 4 个固定文件、只认 da.get('shop_*') —— 在 exportData 之类的
//   未扫描文件里新增裸落点，守卫照样全绿（真变异实测）。改成**遍历所有云函数 index.js**。
const CF_DIR = path.join(ROOT, 'cloudfunctions');
const F = fs.readdirSync(CF_DIR)
  .filter((n) => fs.statSync(path.join(CF_DIR, n)).isDirectory()
    && fs.existsSync(path.join(CF_DIR, n, 'index.js')))
  .reduce((o, n) => { o[n] = 'cloudfunctions/' + n + '/index.js'; return o; }, {});
const SRC = Object.keys(F).reduce((o, k) => (o[k] = read(F[k]), o), {});

// —— 通用判据：某处 da.get 落点是否带归属校验（与变量名无关）——
// 形态一：owned(await da.get(...), shopId)   —— 前缀包裹
// 形态二：const x = await da.get(...); 之后 600 字内出现 .shop_id === / !==
// 形态三（反短路）：`false && ...shop_id` 这类写法文本还在但语义已废 ⇒ 一律判未校验。
//   —— R835 实测：check_auth_guard_shape 只做「文本在场」判定，把 62 份 auth.js 的
//   归属比较改成 `if (false && shop.user_id !== userId)` 后它仍全绿。本守卫不重复那个错误。
function shortCircuited(s) {
  return /false\s*&&[^\n]{0,100}\.shop_id/.test(s) || /\.shop_id[^\n]{0,100}false\s*&&/.test(s);
}
function guardedAt(s, idx) {
  const before = s.slice(Math.max(0, idx - 40), idx);
  if (/owned\(\s*await\s*$/.test(before)) return true;
  const win = s.slice(idx, idx + 600);
  if (shortCircuited(win)) return false;
  return /\.shop_id[\s\S]{0,120}?(===|!==)/.test(win);
}

// —— 扫描面：这些文件里所有 da.get('shop_*') 落点 ——
function sitesOf(s) {
  const out = [];
  const re = /da\.get\(\s*'(shop_[a-z_]+)'\s*,/g;
  let m;
  while ((m = re.exec(s)) !== null) out.push({ coll: m[1], at: m.index });
  return out;
}

console.log('===== A · owned() 归属判定函数 =====');
// 🔴 R853：owned() 判据只看这两个有该函数的文件，别跟着 F 一起扩面
['saveMaterial', 'saveAsset'].forEach((k) => {
  const s = read('cloudfunctions/' + k + '/index.js');
  const fn = /function owned\(exist, shopId\)\s*\{\s*return exist && String\(exist\.shop_id \|\| ''\) === String\(shopId \|\| ''\) \? exist : null;\s*\}/.test(s);
  ok(`${k} owned() 语义正确（取不到/跨店 ⇒ null）`, fn);
});

console.log('\n===== B · 每个 da.get(shop_*) 落点都必须校验归属 =====');
const allKeys = Object.keys(F);
const totalSites = allKeys.reduce((t, k) => t + sitesOf(SRC[k]).length, 0);
ok('B-① 全部云函数的 da.get 落点总数 > 0（扫描面没打空）', totalSites > 0, '总落点 ' + totalSites + ' 处 / 函数 ' + allKeys.length + ' 个');
allKeys.forEach((k) => {
  const s = SRC[k];
  const sites = sitesOf(s);
  const bad = sites.filter((it) => !guardedAt(s, it.at));
  if (sites.length) {
    ok(`${k} 全部落点均带归属校验`, bad.length === 0,
      bad.length ? '裸落点：' + bad.map((b) => b.coll + '@' + b.at).join(', ') : '全部命中 ' + sites.length + '/' + sites.length);
  }
});

console.log('\n===== C · 内联形态与变量名无关 =====');
(function () {
  // 用 syncCostCard 正式写路径的真实形态（变量名 mat）验证判据不依赖变量名
  const s = read('cloudfunctions/syncCostCard/index.js');
  const sites = sitesOf(s).filter((it) => !guardedAt(s, it.at));
  ok('C-① 变量名 mat 的落点也能被识别为「已校验」', sites.length === 0,
    '未校验 ' + sites.length + ' 处');
  // 造一个变量名完全不同的反例，判据必须仍能识别
  const inline = "const whatever = await da.get('shop_material', id);\nif (String(whatever.shop_id || '') === String(shopId || '')) use(whatever);";
  const idx = inline.indexOf("da.get(");
  ok('C-② 任意变量名的内联比较可被识别', guardedAt(inline, idx) === true);
}());

console.log('\n===== D · 反恒真：三个变异体必须判红 =====');
(function () {
  // D-① 摘掉 owned() 包裹（saveMaterial）
  const mut1 = read('cloudfunctions/saveMaterial/index.js').replace(/owned\(await da\.get\('shop_material', m\.id\), shopId\)/g, "await da.get('shop_material', m.id)");
  const s1 = sitesOf(mut1);
  const bad1 = s1.filter((it) => !guardedAt(mut1, it.at));
  ok('D-① 摘掉 owned() ⇒ 判红', mut1 !== read('cloudfunctions/saveMaterial/index.js') && bad1.length > 0,
    '裸落点 ' + bad1.length + ' 处');

  // D-② 摘掉 syncCostCard 正式写路径的内联 shop_id 比较（模拟 R835 修的原始缺陷）
  const mut2 = read('cloudfunctions/syncCostCard/index.js').replace(
    /if \(!mat \|\| String\(mat\.shop_id \|\| ''\) !== String\(shopId \|\| ''\)\) \{/,
    'if (!mat) {'
  );
  const s2 = sitesOf(mut2);
  const bad2 = s2.filter((it) => !guardedAt(mut2, it.at));
  ok('D-② 摘掉内联 shop_id 比较 ⇒ 判红', mut2 !== read('cloudfunctions/syncCostCard/index.js') && bad2.length > 0,
    '裸落点 ' + bad2.length + ' 处');

  // D-③ 把归属比较改成永假（false && 形态）—— 文本还在，但语义已废
  const mut3 = read('cloudfunctions/saveCostCard/index.js').replace(
    /const mat = got && String\(got\.shop_id \|\| ''\) === String\(shopId \|\| ''\) \? got : null;/,
    "const mat = got && false && String(got.shop_id || '') === String(shopId || '') ? got : null;"
  );
  ok('D-③ 归属比较被 false && 短路（文本仍在）⇒ 判红',
    mut3 !== read('cloudfunctions/saveCostCard/index.js') && shortCircuited(mut3) === true && shortCircuited(read('cloudfunctions/saveCostCard/index.js')) === false,
    '变异体被识别为短路 = ' + shortCircuited(mut3) + '；真源码被误判短路 = ' + shortCircuited(read('cloudfunctions/saveCostCard/index.js')));
}());

console.log(`\n===== 跨店归属守卫结果：${pass} 通过 / ${fail} 失败 =====`);
process.exit(fail === 0 ? 0 : 1);
