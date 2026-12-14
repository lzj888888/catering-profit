// tools/check_dish_card_index_single_source.js
// R917 守卫：「菜名 → 成本卡号 索引」只允许有一份实现（cloudfunctions/common/dishCardIndex.js）。
//
// 为什么需要这道守卫（这是本仓第二次栽在同一形态上）：
//   · 第一次是 dishKey.js（归一函数），当时写侧/读侧各内联一份，环上零守卫 ⇒ 静默分叉。
//     修完留了 tools/check_dish_key_single_source.js。
//   · 第二次就是本轮：读侧 getDishReview 读 aliases，导入预览 checkCardMatch 只读 name
//     ⇒ 同一份数据两个判据（预览说「3 行没卡」，分析页却算得出来）。
//   · 「两份实现」这种病的特征是**两端都不报错**，只有业务结果慢慢变错。
//     所以必须机器判红，不能靠 review。
//
// 判据（全部剥注释后判，本仓注释里常写「现状：只读 name」，裸正则会假绿/假红）：
//   A1 单源文件存在且导出三个函数
//   A2 读侧 service.js **不再**自己 new Map / 自己 JSON.parse(aliases) 建索引
//   A3 导入预览 checkCardMatch **不再**自己 new Set() 收集 name
//   A4 两侧都真的调用了单源（不是只有注释里提到）
//   A5 扁平副本与单源逐字一致（漂移 = 云端跑的还是老实现）
//   A6 saveCostCard 真的把 aliases 写进 cardDoc（写侧不再是死链路）
//   A7 别名出参在读侧（getCostCard）存在，否则编辑页回显空白 ⇒ 一保存就覆盖成空
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const P = (rel) => path.join(ROOT, rel);

let pass = 0;
let fail = 0;
function check(name, cond, detail) {
  if (cond) { pass += 1; console.log('  ✅ ' + name); }
  else { fail += 1; console.log('  ❌ ' + name + (detail ? '  → ' + detail : '')); }
}

// 剥注释：// 行注释、/* */ 块注释。
// ⚠️ 必须做 —— 本仓注释里常写「现状：没有 xxx」「修法：xxx:true」，
//   裸正则会把这些字样当成"已经实现"，造成假绿（R915/R916 各踩过一次）。
function stripComments(src) {
  return String(src || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

function read(rel) {
  try { return fs.readFileSync(P(rel), 'utf8'); } catch (e) { return ''; }
}

console.log('\n===== R917 守卫：菜名→卡号 索引单源 =====');

// ============ A1 单源文件 ============
const src = read('cloudfunctions/common/dishCardIndex.js');
check('A1 单源 dishCardIndex.js 存在', src.length > 0);
let mod = null;
try { mod = require(P('cloudfunctions/common/dishCardIndex.js')); } catch (e) { mod = null; }
check('A1b 单源导出 buildDishCardIndex / parseAliases / matchDishName',
  !!mod && typeof mod.buildDishCardIndex === 'function'
  && typeof mod.parseAliases === 'function' && typeof mod.matchDishName === 'function');

// ============ A1c 已经在公共层入口导出（否则云端 const {} = common 会 TypeError）============
const commonIdx = stripComments(read('cloudfunctions/common/index.js'));
check('A1c common/index.js 已聚合导出（云端 require 才拿得到）',
  /buildDishCardIndex\s*:\s*require\('\.\/dishCardIndex'\)/.test(commonIdx),
  '缺 buildDishCardIndex 聚合导出');

// ============ A2 读侧不再内联建索引 ============
const svc = stripComments(read('cloudfunctions/getDishReview/service.js'));
check('A2 读侧 service.js 不再内联 new Map() 建索引',
  !/const\s+nameToCode\s*=\s*new\s+Map\(\)/.test(svc),
  '仍在 service.js 内 new Map()（应改用单源）');
check('A2b 读侧不再自己 JSON.parse(c.aliases)',
  !/JSON\.parse\(\s*c\.aliases/.test(svc),
  '仍在 service.js 内自行解析 aliases（应改用单源 parseAliases）');
//   ⚠️ 只判 rankReview 函数体：computeCoverage 里也有一处「按 card_code 取最新版本」，
//      那是覆盖率分母的独立需求（不建名索引），不属于本轮要收口的东西。
//      判据若扫全文件，就会把那处误判成"残留"，逼着人去做无意义的合并（本仓老坑：判据范围过宽）。
function fnBody(srcText, fnName) {
  const re = new RegExp('function\\s+' + fnName + '\\s*\\([^)]*\\)\\s*\\{');
  const m = re.exec(srcText);
  if (!m) return '';
  // 简易括号配平：从函数体起始 { 开始数到配平为止
  let i = m.index + m[0].length - 1;
  let depth = 0;
  for (let j = i; j < srcText.length; j += 1) {
    if (srcText[j] === '{') depth += 1;
    else if (srcText[j] === '}') {
      depth -= 1;
      if (depth === 0) return srcText.slice(i, j + 1);
    }
  }
  return srcText.slice(i);
}
const rankBody = fnBody(svc, 'rankReview');
check('A2c rankReview 内不再自己取「最新版本」（与索引同源，避免版本比较规则分叉）',
  rankBody.length > 0 && !/if\s*\(!cur\s*\|\|\s*\(c\.version\s*\|\|\s*0\)\s*>/.test(rankBody),
  rankBody ? 'rankReview 内仍自行取最新版本' : '未找到 rankReview 函数体');

// ============ A3 导入预览不再内联只读 name 的集合 ============
const imp = stripComments(read('cloudfunctions/importSalesBill/index.js'));
check('A3 导入预览 checkCardMatch 不再内联 new Set() 收集 name',
  !/const\s+names\s*=\s*new\s+Set\(\)/.test(imp),
  '仍内联只读 name 的集合 → 与读侧口径分叉');

// ============ A4 两侧都真的调用单源 ============
check('A4 读侧真的调用单源（buildIdx / _buildDishCardIndex）',
  /_buildDishCardIndex/.test(svc) && /buildIdx\(/.test(svc));
check('A4b 导入预览真的调用单源（common.buildDishCardIndex）',
  /common\.buildDishCardIndex\(/.test(imp), '导入预览没调单源');
check('A4c 导入预览用 common.matchDishName 判匹配（与读侧同一句判据）',
  /common\.matchDishName\(/.test(imp), '导入预览没走统一判据');

// ============ A5 扁平副本与单源一致 ============
//   ⚠️ 这里只判「副本存在且内容等价于 mono 源派生」的**弱形态**：
//      真正的逐字校验在 tools/sync_common.js --check（门禁已有该套件），
//      此处防的是「有人改了单源但忘了同步」这个最常见的漏。
const flatPaths = ['cloudfunctions/getDishReview/cx_dishCardIndex.js',
  'cloudfunctions/importSalesBill/cx_dishCardIndex.js'];
let flatOk = true;
let flatDetail = [];
for (const fp of flatPaths) {
  const flat = read(fp);
  if (!flat) { flatOk = false; flatDetail.push(fp + ' 不存在'); continue; }
  // 副本由同步器派生：必须含单源的核心函数名
  if (!/function buildDishCardIndex/.test(flat)) { flatOk = false; flatDetail.push(fp + ' 内容不符'); }
}
check('A5 两侧扁平副本已派生（含 buildDishCardIndex）', flatOk, flatDetail.join('; '));

// ============ A6 写侧真的落库 aliases ============
const save = stripComments(read('cloudfunctions/saveCostCard/index.js'));
check('A6 saveCostCard 把 aliases 写进 cardDoc',
  /aliases\s*:\s*JSON\.stringify\(/.test(save),
  '未落库 → 别名仍是死链路');
const saveV = stripComments(read('cloudfunctions/saveCostCard/validate.js'));
check('A6b validate 白名单放行 aliases（显式重建字段，不放行等于丢弃）',
  /aliases\s*:\s*sanitizeAliases\(/.test(saveV),
  'validate 未放行 ⇒ 前端传了也被丢');
check('A6c validate 导出 sanitizeAliases（可被单测/探针直接验边界）',
  /module\.exports\s*=\s*\{[^}]*sanitizeAliases/.test(saveV));

// ============ A7 读侧出参有 aliases（编辑页回显）============
const getCard = stripComments(read('cloudfunctions/getCostCard/service.js'));
check('A7 getCostCard 出参含 aliases（否则编辑页回显空 ⇒ 一保存就覆盖掉）',
  /aliases\s*:/.test(getCard), '出参缺 aliases');

// ============ A8 前端有输入入口（否则写侧能力无人可达）============
const editWxml = stripComments(read('subpkg/biz/card/edit.wxml'));
check('A8 成本卡编辑页有别名输入框', /onAliasInput/.test(editWxml));
check('A8b 编辑页保存时送 aliases', /aliases\s*:\s*\(this\.data\.aliases/.test(stripComments(read('subpkg/biz/card/edit.js'))));
check('A8c 编辑页回显 aliases（载入已有卡）',
  /init\.aliases\s*=/.test(stripComments(read('subpkg/biz/card/edit.js'))));
// A8d：别名循环必须用**稳定 id** 做 wx:key。
//   为什么单列一条（wxkey-stable 已覆盖全仓，这里再钉一次）：这条是**本轮实际踩到的**——
//   我第一版写 `wx:key="index"`，被 wxkey-stable 抓红。别名唯一的操作就是「删中间一条」，
//   位置键会让删后 DOM 复用错位（A 的输入框显示 B 的值）。
//   全仓守卫能抓，但那条是通用规则；本文件是别名专用的护栏，改动别名时不用去翻别处的日志。
check('A8d 别名循环用稳定 id 做 wx:key（不是 index/位置键）',
  /wx:for="\{\{aliases\}\}"\s+wx:key="id"/.test(editWxml),
  '别名循环仍在用位置键 ⇒ 删中间一条会错位');

// ============ A9 测试桩不许重实现单源 ============
// 为什么加这条（本轮真实踩到）：`tools/check_import_takeaway_roundtrip.js` 里有个
//   「common 桩」，它把外部依赖（db / SDK / 鉴权）替换掉是**正当的**，
//   但它顺手把 `dishKey.normalizeDishName` **自己写了一份**、且没有 `buildDishCardIndex`
//   ⇒ 我把导入侧改成 `common.buildDishCardIndex(...)` 之后，这条守卫当场 TypeError 崩掉。
// 这不是"守卫太严"，而是桩在**替业务逻辑做第二份实现**：
//   桩里抄一份算法，等于给「两份内联」这条病留第三个温床 —— 单源改了，桩不会跟着改，
//   守卫照样绿（假绿），或者像这次一样直接崩（至少是能发现的）。
// 判据：该桩必须从 cloudfunctions/common/ 真实 require，且不许内联归一算法。
const rt = stripComments(read('tools/check_import_takeaway_roundtrip.js'));
check('A9 导入全链路守卫的 common 桩接真实单源（不重写归一/索引）',
  /require\([\s\S]{0,80}common[\s\S]{0,20}dishCardIndex\.js/.test(rt)
  && /buildDishCardIndex:\s*REAL_DCI\.buildDishCardIndex/.test(rt),
  '桩自己重实现了索引/归一 ⇒ 单源改动后守卫会假绿或崩');
check('A9b 桩里不许内联 normalize 算法（只许复用 dishKey 单源）',
  !/normalizeDishName:\s*\(\s*n\s*\)\s*=>/.test(rt),
  '桩内联了归一算法 ⇒ 又一份实现');

console.log('\n===== R917 守卫：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail ? 1 : 0);
