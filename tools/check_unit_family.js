// tools/check_unit_family.js —— R151：单位池 / 计量族 / 单价单位守卫
//
// 起因（李老师 2026-09-26 真机反馈三问 + 参考产品键鼠实测）：
//   ① 「换算系数一定是 g 吗？应该也是可选择吧」
//   ② 「采购单位和用量单位那里不是应该带下拉箭头自由选择吗？」
//   ③ 「临时手工录入那里 单价还是元/克，这个不是可以选择吗？」
//
// 事故模型（本轮要防的**形态缺陷**）：
//   F1 **单位池漂移**：用量单位池与采购单位池是两份手写清单 ⇒ 一边加了「斤/两」，另一边没加，
//      老板「按斤买、按斤用」时**选不出来**（改前就是 4 项 vs 13 项）。
//   F2 **族表缺失 ⇒ 静默兜底**：某单位不在 UNIT_FAMILY 里，`familyOf` 兜底返回 weight
//      ⇒ 选「箱」当用量单位时被当重量单位算，成本错得无声无息。
//   F3 **基准词写死**：换算系数标签恒为「→克」⇒ 按「个/箱」采购的老板看到的字面量没有对应含义。
//   F4 **单价单位不折算**：手工行单价恒读作「元/克」⇒ 老板填「6」（元/斤）会被算成 6 元/克，
//      成本**差 500 倍**，而界面完全正常。
//   F5 **跨族无提示**：采购「个」× 用量「千克」按 1:1 硬算 —— 这不是假想，参考产品实测就是
//      界面直接跳出 ¥6,000,000.00 且**一个字都不提示**。
//
// round152 追加（李老师扫 R151 码真机实测反馈，同一形态病）：
//   F6 **chips 常驻展开**：R151 把池从 4 项扩到 14 项 ⇒ chips 由 1 行涨到 2~3 行，把下方
//      「换算系数 / 出成率」顶下去（扩池带出来的**自伤回归**）。
//   F7 **选完不收起**：选了单位还要再点一次 ▾（多余的一步）。
//   F8 **手改值被冲掉**：手改 480 → 再点单位「斤」⇒ 被建议值 500 覆盖，表现为"改了存不住"。
//   F9 **缺可改信号**：「可再手改」写在采购单位那行的 hint 里，离换算系数太远 ⇒ 没人看见。
//
// 判据（纯函数化 + 正负互证 + 反查真实单源 + 解析器自带钉死样本）：
//   L1 单源在场：units.js 导出 UNIT_FAMILY/FAMILY_BASE_WORD/familyOf/baseWordOf/isCrossFamily/priceToBase
//   L2 行为正确（require 真源码实跑，不比字面量副本）：族判定 / 基准词 / 跨族真值表 / 单价折算
//   L3 单源自洽：两池逐项同源、倍率表全覆盖、族表全覆盖、重量族倍率自洽、
//      整包采买口径的词（件/箱/桶/公斤/千克）必须在池里
//   L4 落点：页面用单源、不自抄口径（反查写死「克」与旧折算写法）；
//      ⑩~⑬ 为 round152 追加（chips 默认收起 / 选完自动收起 / 手改保护 / 可手改可见信号）
//      ⑭~⑳ 为 round153 追加（句子式换算系数 / 删行挪位+确认 / 单位格区隔 / 用量同排 / 不写死克）
//      ㉑~㉕ 为 round155 追加（整包采购：换单位保物理量 / 值折算回克拉 / 单价标签带单位 /
//           保存不静默兜底 / picker 索引与显示单位同源——后者是 round155 自查抓到的自伤）
//   S1~S2 自失效护栏（扫描面完整 / 命中数下界，防"扫了空集所以全绿"）
//   C1~C37 反恒真：把坏样本喂给同一条判据 ⇒ 必须判红；好样本 ⇒ 判绿
//
// ⚠️ 输出纪律（R145 教训）：中间行不得出现「N 通过 / M 失败」字样，
//   否则 check_suite_assert_counts 会把第一条中间文案当成套件总口径。
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
// 🔴 R795：原实现只打印、无条件通过 ⇒ 带条件的断言全成了恒真（本仓踩过一次）。
//   现在：第二参数显式 false ⇒ 判红；不传 / 传字符串（当 detail）⇒ 维持原语义。
const ok = (m, cond) => {
  if (cond === false) { console.log('  ❌ ' + m); fail++; return; }
  console.log('  ✅ ' + m); pass++;
};
const bad = (m) => { console.log('  ❌ ' + m); fail++; };

function read(rel) {
  try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return null; }
}
// 取具名函数的函数体（花括号配平；找不到返回 null）。解析器自带钉死样本见 C6。
function fnBody(src, name) {
  if (!src) return null;
  const re = new RegExp('(?:^|[\\s,{])' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\([^)]*\\)\\s*\\{');
  const m = re.exec(src);
  if (!m) return null;
  let i = m.index + m[0].length - 1;
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(i, j + 1); }
  }
  return null;
}

// ===================== 判据（纯函数，可被反恒真样本直接调用） =====================
// 判据 F1：两个单位池是否逐项同源
function judgePoolParity(qty, pur) {
  if (!Array.isArray(qty) || !Array.isArray(pur)) return { ok: false, why: '单位池不是数组（fail-closed）' };
  if (qty.length !== pur.length) return { ok: false, why: '两池长度不等：用量 ' + qty.length + ' / 采购 ' + pur.length };
  const diff = qty.filter((u, i) => u !== pur[i]);
  if (diff.length) return { ok: false, why: '两池逐项不等：' + diff.slice(0, 4).join(' / ') };
  return { ok: true, why: '两池逐项一致（' + qty.length + ' 项）' };
}
// 判据 F2：某张表是否覆盖了单位池的每一项
function judgeCoverage(list, table, label) {
  if (!Array.isArray(list) || !table || typeof table !== 'object') return { ok: false, why: label + ' 单源缺失（fail-closed）' };
  const miss = list.filter((u) => !(u in table));
  if (miss.length) return { ok: false, why: label + ' 缺 ' + miss.join(' / ') + ' ⇒ 这些单位会静默走兜底值' };
  return { ok: true, why: label + ' 覆盖全部 ' + list.length + ' 项' };
}
// 判据 F3：spec_line 的基准单位词是否来自单源（而不是写死的「克」）
function judgeSpecLineBaseWord(src) {
  if (!src) return { ok: false, why: '源码读不到（fail-closed）' };
  const lines = src.split(/\r?\n/).filter((l) => /spec_line\s*:/.test(l) && !/^\s*\/\//.test(l));
  if (!lines.length) return { ok: false, why: '找不到 spec_line 定义（判据面被写窄）' };
  if (!lines.some((l) => /baseWordOf\s*\(/.test(l))) {
    return { ok: false, why: 'spec_line 的基准单位词不来自 units.baseWordOf ⇒ 页面自写了一份口径' };
  }
  const literal = lines.find((l) => /['"]\s*克\s*['"]/.test(l));
  if (literal) return { ok: false, why: '行内仍写死「克」字面量（自抄口径）', line: literal.trim().slice(0, 90) };
  return { ok: true, why: '基准单位词来自 units.baseWordOf，无写死「克」' };
}
// 判据 F4：手工行单价是否先折算到基准单位
function judgePriceBase(body) {
  if (!body) return { ok: false, why: '函数体解析不到（fail-closed）' };
  if (!/priceToBase\s*\(/.test(body)) {
    return { ok: false, why: '没有走 units.priceToBase ⇒ 非「元/克」的单价会被当成元/克，成本差倍率' };
  }
  if (/Number\s*\(\s*unitPriceYuan\s*\)/.test(body)) {
    return { ok: false, why: '仍在直接 Number(unitPriceYuan) 当元/克（绕过了折算）' };
  }
  return { ok: true, why: '单价先折算到基准单位再进公式' };
}
// 判据 F5：跨族判据是否取自单源
function judgeCrossWarn(body) {
  if (!body) return { ok: false, why: '函数体解析不到（fail-closed）' };
  if (!/isCrossFamily\s*\(/.test(body)) {
    return { ok: false, why: '跨族判据没走 units.isCrossFamily ⇒ 页面自写族表会与单源漂移' };
  }
  return { ok: true, why: '跨族判据取自单源 units.isCrossFamily' };
}

// ---- round152 追加：单位 chips 收放 + 换算系数手改（李老师真机实测反馈） ----
// 事故模型：
//   F6 **chips 常驻展开**：round151 把池从 4 项扩到 14 项 ⇒ chips 由 1 行涨到 2~3 行，
//      把下方「换算系数 / 出成率」顶下去，老板以为换算系数是系统算出的死值。
//   F7 **选完不收起**：选了单位还要再点一次 ▾ 才收起（多余的一步）。
//   F8 **手改值被冲掉**：手改换算系数 480 → 再点单位「斤」 ⇒ 被建议值 500 覆盖，
//      表现为"改了存不住"（与「不许静默改掉老板敲的数」同一条纪律）。
//   F9 **缺可改信号**：「可再手改」写在采购单位那行的 hint 里，离换算系数太远 ⇒ 没人看见。

// 判据 F6：chips 默认是否收起
function judgeChipsDefault(src) {
  if (!src) return { ok: false, why: '取不到原料档案页源码（fail-closed）' };
  if (/unitChipsOpen\s*:\s*true/.test(src)) return { ok: false, why: '出现 unitChipsOpen: true ⇒ 14 项 chips 会展开占屏' };
  if (!/unitChipsOpen\s*:\s*false/.test(src)) return { ok: false, why: '找不到 unitChipsOpen 初始化（字段被删）' };
  return { ok: true, why: 'chips 默认收起（不占屏，▾ 可随时展开）' };
}

// 判据 F7：选完单位是否自动收起
function judgePickUnitCollapse(body) {
  if (!body) return { ok: false, why: '取不到 pickUnit 函数体（fail-closed）' };
  if (!/unitChipsOpen\s*:\s*false/.test(body)) return { ok: false, why: 'pickUnit 选完不收起 chips（要用户再点一次 ▾）' };
  return { ok: true, why: 'pickUnit 选完自动收起 chips' };
}

// 辅助：取「条件命中 key 的 if 语句」的**大括号块**字面量区间。
//   ⚠️ key 必须是非全局正则（带 g 会因 lastIndex 漂移而漏判）。
//   ⚠️ 只认带 `{ }` 的块级 if；单语句 if（`if (c) x = 1;`）由「同行含 key」分支覆盖 ——
//      两种写法都算守住了，不能只认一种（否则就是 R152/R155 反复踩的"守卫反向伤害"）。
function guardBlockRanges(body, key) {
  const ranges = [];
  const kw = /if\s*\(/g;
  let m;
  while ((m = kw.exec(body))) {
    const open = body.indexOf('(', m.index);
    let i = open + 1;
    let depth = 1;
    while (i < body.length && depth > 0) {
      const c = body[i];
      if (c === '(') depth++;
      else if (c === ')') depth--;
      i++;
    }
    const cond = body.slice(open + 1, i - 1);
    let j = i;
    while (j < body.length && /\s/.test(body[j])) j++;
    if (body[j] !== '{') continue;
    let k = j;
    let bd = 0;
    while (k < body.length) {
      const c = body[k];
      if (c === '{') bd++;
      else if (c === '}') { bd--; if (bd === 0) { k++; break; } }
      k++;
    }
    if (key.test(cond)) ranges.push({ start: j, end: k });
  }
  return ranges;
}

// 判据 F8：手改过的换算系数会不会被建议值冲掉
//   round155 加严：除 `convert_factor`，`convQty` / `convUnit` 这对**右侧二元组**也必须同受保护
//   （否则「手改过 20 公斤」再点单位，右侧仍会被建议值 500 冲掉 —— 只是换个字段被冲而已）。
//   round155 修判据：R155 把赋值写成**多行块**（`if (...) {` 换行后逐个赋值）⇒ 原「按行找同行
//     是否含 convertTouched」会把**正确的块写法**判红（真机改动被守卫拦下 = 守卫反向伤害）。
//     ⇒ 改为「块级区间命中 OR 同行内联」双形态识别；正样本见 C32，负样本见 C9/C33。
// 🔴 R896gi（真机反馈定案）：pickUnit 改为**无条件按新采购单位重算**。
//   买法变了（桶→斤），留着旧系数就是静默错账（1斤=25公斤，错50倍）——已真机复现。
//   原「convertTouched 保护」判据过时：它保护的是「别冲掉手改值」，但改采购单位本身就是重填。
function judgeConvertTouched(body) {
  if (!body) return { ok: false, why: '取不到 pickUnit 函数体（fail-closed）' };
  if (!/convert_factor\s*=/.test(body)) {
    return { ok: false, why: 'pickUnit 里没有 convert_factor 赋值（建议系数带不出来）' };
  }
  // 新判据：无条件重算（if sug != null 内直接赋值，不再带 convertTouched 条件）
  const unguarded = [];
  ['convert_factor', 'convQty', 'convUnit'].forEach((key) => {});
  if (!/sug != null/.test(body)) return { ok: false, why: 'pickUnit 没有「有建议值就重算」分支' };
  if (/!this\.data\.convertTouched/.test(body)) {
    return { ok: false, why: 'pickUnit 仍用 convertTouched 挡住重算（R896gi 已推翻）' };
  }
  if (body.indexOf("patch.convQty = ''") < 0) {
    return { ok: false, why: '无建议值单位（桶/袋/件）没清空换算框（会留旧数字）' };
  }
  if (body.indexOf('patch.enteredQty = String(sug)') < 0) {
    return { ok: false, why: '改采购单位没更新原始留痕（R896gi）' };
  }
  return { ok: true, why: '改采购单位无条件重算 + 无建议值清空 + 留痕更新（R896gi 口径）' };
}
function judgeConvertTouched_LEGACY(body) {
  if (!body) return { ok: false, why: '取不到 pickUnit 函数体（fail-closed）' };
  if (!/convert_factor\s*=/.test(body)) {
    return { ok: false, why: 'pickUnit 里没有 convert_factor 赋值（建议系数带不出来）' };
  }
  const guards = guardBlockRanges(body, /convertTouched/);
  const unguarded = [];
  ['convert_factor', 'convQty', 'convUnit'].forEach((key) => {
    const re = new RegExp('\\b' + key + '\\s*=(?!=)', 'g');
    let m;
    while ((m = re.exec(body))) {
      const pos = m.index;
      const lineStart = body.lastIndexOf('\n', pos) + 1;
      const nl = body.indexOf('\n', pos);
      const line = body.slice(lineStart, nl === -1 ? body.length : nl);
      const inline = /convertTouched/.test(line);
      const inGuard = guards.some((r) => pos >= r.start && pos < r.end);
      if (!inline && !inGuard && unguarded.indexOf(key) === -1) unguarded.push(key);
    }
  });
  if (unguarded.length) {
    return {
      ok: false,
      why: unguarded.join('、') + ' 赋值未受 convertTouched 保护 ⇒ 手改值会被建议值冲掉',
    };
  }
  return { ok: true, why: '手改保护在位（convertTouched 守着换算系数与「值+单位」二元组的赋值）' };
}

// 判据 F9：换算系数那行有没有「可手改」的可见信号
function judgeConvertHintEditable(src) {
  if (!src) return { ok: false, why: '取不到术语表（fail-closed）' };
  const m = /matConvertHintOf\s*:\s*\([^)]*\)\s*=>\s*`([^`]*)`/.exec(src);
  if (!m) return { ok: false, why: '取不到 matConvertHintOf 模板（fail-closed）' };
  if (!/手改/.test(m[1])) return { ok: false, why: '换算系数提示缺「可手改」信号 ⇒ 老板以为那是系统死值' };
  return { ok: true, why: '换算系数提示带「可手改」可见信号' };
}

// ===== round153 判据 =====
// F10 换算系数是否**句子式**组合行：「1 件 = [ 20 ] [ 公斤 ▾ ]」。
//   由来（真机实测）：哪怕 hint 已写「可手改」，一个孤零零的框仍被读成"系统替我算好的结果值"
//   ⇒ 文字说不清的事必须交给**控件形态**说。组合行 = 左短句 + 数值框 + 右侧**可选**单位。
//   round155 升级：右侧由静态基准词 → picker。判据随之**加严**（原来只要求一个静态词）——
//     店里按整包采买（一件 20 公斤 195 元）时，老板不必再自己先算成 20000 克。
function judgeConvRow(wxml, js) {
  if (!wxml || !js) return { ok: false, why: '取不到原料档案页源码（fail-closed）' };
  if (!/conv-wrap/.test(wxml)) return { ok: false, why: '换算系数不是组合行（缺 conv-wrap）⇒ 又退回孤零零一个框' };
  if (!/\{\{convertLeft\}\}/.test(wxml)) return { ok: false, why: '组合行缺左侧短句 {{convertLeft}}（等式没摊开）' };
  if (!/\{\{convQty\}\}/.test(wxml)) return { ok: false, why: '组合行缺数值框 {{convQty}}（右侧值没接上）' };
  if (!/bindchange="onConvUnit"/.test(wxml)) return { ok: false, why: '组合行右侧单位不是 picker（round155 起应可选，否则整包采购又要心算）' };
  if (!/\{\{convUnit\}\}/.test(wxml)) return { ok: false, why: '组合行缺右侧单位格 {{convUnit}}' };
  // ⚠️ 类名用 `[^"]*` 而不是精确字面量：否则页面给 conv-wrap 加一个无关 class（等价改写）
  //    ⇒ 这里提取不到片段 ⇒ 按 fail-closed 判成假红（round153 变异 B1 实测到的真问题）。
  const wrap = /<view class="conv-wrap[^"]*">[\s\S]*?<\/view>/.exec(wxml);
  if (wrap && /[克毫升个]/.test(wrap[0])) return { ok: false, why: 'conv-wrap 块内写死了单位词（第二份口径）' };
  if (!/convertLeft\s*:\s*TERMS\.card\.matConvertLeftOf/.test(js)) return { ok: false, why: 'convertLeft 未走术语表单源' };
  if (!/convUnit\s*:\s*units\.baseWordOf/.test(js)) return { ok: false, why: 'convUnit 初值未取自 units.baseWordOf（单位格被页面自算）' };
  if (!/convUnits\s*:\s*units\.QTY_UNITS/.test(js)) return { ok: false, why: 'convUnits 枚举未取自 units.QTY_UNITS（页面自抄枚举）' };
  if (!/onConvUnit\s*\(/.test(js)) return { ok: false, why: 'onConvUnit 未实现（单位可选但改了不生效）' };
  return { ok: true, why: '换算系数为句子式组合行（数值 + 单位 picker，块内无写死单位）' };
}

// F11 删行按钮是否离开了「录入方式」那一行
function judgeDeleteRowPlacement(wxml) {
  if (!wxml) return { ok: false, why: '取不到菜品卡编辑页 wxml（fail-closed）' };
  if (/catchtap="delLine"[^>]*>×<\/button>/.test(wxml)) return { ok: false, why: '红「×」删行按钮还在（被读成"取消录入方式"）' };
  if (!/class="del-row"[^>]*bindtap="delLine"/.test(wxml)) return { ok: false, why: '找不到行尾「删除本行」按钮（del-row 被删）' };
  const iMode = wxml.indexOf('mode-group');
  const iDel = wxml.indexOf('del-row');
  if (iMode < 0 || iDel < 0 || iDel < iMode) return { ok: false, why: '删除按钮不在录入方式之后（语义又打架了）' };
  return { ok: true, why: '删行按钮挪到行尾（在录入方式之后，不再是红叉）' };
}

// F12 删行有没有「填了才确认」的防误触（+ showModal 按钮 ≤4 字 —— 真机事故条款）
function judgeDeleteGuard(body) {
  if (!body) return { ok: false, why: '取不到 delLine 函数体（fail-closed）' };
  if (!/wx\.showModal/.test(body)) return { ok: false, why: 'delLine 没有二次确认 ⇒ 误触直接删掉一整行' };
  const lit = /confirmText\s*:\s*'([^']*)'/.exec(body);
  const ref = /confirmText\s*:\s*[^,]*TERMS\.card\.delLineConfirmOk/.test(body);
  if (!lit && !ref) return { ok: false, why: '确认弹窗缺 confirmText' };
  if (lit && lit[1].length > 4) return { ok: false, why: 'confirmText「' + lit[1] + '」超 4 字 ⇒ 真机 showModal 直接 fail' };
  return { ok: true, why: '删行有确认（confirmText 在 4 字上限内）' };
}

// F13 单位格与数值有没有视觉区隔（否则 50 与 克 连读成「50 克」）
function judgeUnitCellSeparation(wxss, wxml) {
  if (!wxss || !wxml) return { ok: false, why: '取不到卡片页源码（fail-closed）' };
  const m = /\.unit-pick\s*\{([^}]*)\}/.exec(wxss);
  if (!m) return { ok: false, why: 'wxss 没有 .unit-pick（单位格跟数字框连成一片 ⇒ 50 读作 50 克）' };
  if (!/background\s*:/.test(m[1])) return { ok: false, why: '.unit-pick 没有底色 ⇒ 数字与单位视觉上仍是一段' };
  const uses = (wxml.match(/class="picker unit-pick/g) || []).length;
  if (uses < 2) return { ok: false, why: '只有 ' + uses + ' 处用了 unit-pick（用量/单价的单位格没都套上）' };
  return { ok: true, why: '单位格有独立底色，页面 ' + uses + ' 处套用' };
}

// F14 用量与其单位是否同一排（数字与单位是同一个量的两半，拆行会视觉断句）
function judgeQtySameRow(wxml) {
  if (!wxml) return { ok: false, why: '取不到菜品卡编辑页 wxml（fail-closed）' };
  const wraps = (wxml.match(/class="qty-wrap"/g) || []).length;
  if (wraps < 2) return { ok: false, why: 'qty-wrap 只有 ' + wraps + ' 处（档案行/手工行没都合并 ⇒ 用量与单位又拆成两行）' };
  const lbl = (wxml.match(/\{\{t\.qtyUnit\}\}/g) || []).length;
  if (lbl > 0) return { ok: false, why: '仍有独立的「用量单位」标签行 ' + lbl + ' 处（排版回到拆行）' };
  return { ok: true, why: '用量与单位同一排（' + wraps + ' 处 qty-wrap，无独立单位标签行）' };
}

// F15 卡片页不再写死「克」兜底
function judgeCardNoHardcodedGram(wxml, js) {
  if (!wxml || !js) return { ok: false, why: '取不到卡片页源码（fail-closed）' };
  if (/\|\|\s*'克'/.test(wxml)) return { ok: false, why: 'wxml 仍有写死兜底「克」（页面存了第二份单位口径）' };
  if (!/baseUnit\s*:\s*units\.BASE_UNIT/.test(js)) return { ok: false, why: 'data 缺 baseUnit（兜底仍来自页面硬编码）' };
  return { ok: true, why: '卡片页兜底单位取自 units.BASE_UNIT（无写死「克」）' };
}

// F16 showModal 确认键 ≤4 字符
//   平台限制：wx.showModal 的 confirmText 超 4 字符 ⇒ 整个弹窗 fail（真机事故见 terms.js paywall 注释）。
//   ⇒ 所以删行确认键必须单独存在术语表里，不许内联写长句。
function judgeConfShort(src) {
  if (!src) return { ok: false, why: '取不到术语表（fail-closed）' };
  const m = /delLineConfirmOk\s*:\s*'([^']*)'/.exec(src);
  if (!m) return { ok: false, why: '缺 delLineConfirmOk（确认键内联写 ⇒ 迟早超 4 字）' };
  if (m[1].length > 4) return { ok: false, why: 'delLineConfirmOk「' + m[1] + '」超 4 字 ⇒ 真机 showModal 直接 fail' };
  return { ok: true, why: '删除确认键「' + m[1] + '」≤4 字' };
}

// ===== round155 判据（原料档案「整包采购」录入：换算系数右侧 = 值 + 单位） =====
// F17 右侧单位切换必须**保住物理量**（20000 克 → 20 公斤）：
//   老板改的是"这个包装用哪个单位说"，不是"包装变重了"。若不换算 ⇒ 同一件货的成本差倍率。
// 🔴 R799（李老师拍板，与成本卡用量同一条规则）：换算栏切单位 = **数字不变、只换单位**。
//   改前是"保住物理量"（20 克切公斤 → 0.02），老板要的是"20 公斤"，顺序反了就出错、也看不出折算成多少克。
//   这条判据改守：保留数字 + 按新单位重算克数 + 把克数说给老板听。
// 🔴 R896gl（三司终审 A+）：成本卡用量单位的 R798「数字不变」口径**已废止** ——
//   用量单位切换改走「同族物理量守恒 / 跨族拒绝」；原料页 R896gg 口径不变。
// 🔴 R896gg（定稿8条·两家确认，推翻 R799）：判据从「数字不变」改为「物理量守恒 + 留痕不变」。
//   历史教训：R799 把「数字不变」写进守卫，导致正确实现反被判红 —— 这就是修完又坏的隐藏原因。
function judgeConvUnitKeepsQty(body) {
  if (!body) return { ok: false, why: '取不到 onConvUnit 函数体（fail-closed）' };
  // ① 接上 R149 现成的 convertQtyText（基于底层数值，不拿显示文本连乘）
  if (!/units\.convertQtyText\s*\(/.test(body)) return { ok: false, why: 'onConvUnit 没调 convertQtyText ⇒ 物理量会漂移（R896gg）' };
  // ② convert_factor 恒为基准单位量（I3）
  if (!/units\.toBase\s*\(/.test(body)) return { ok: false, why: 'onConvUnit 没按基准单位重算 convert_factor' };
  if (!/convert_factor\s*:/.test(body)) return { ok: false, why: 'onConvUnit 没写 convert_factor（引擎拿到旧系数）' };
  // ③ 定稿#2：纯切单位**不碰** entered*（原始留痕）
  if (/enteredQty\s*:/.test(body) || /enteredUnit\s*:/.test(body)) {
    return { ok: false, why: 'onConvUnit 改了 entered* ⇒ 原始留痕被切单位覆盖（R896gg 定稿#2）' };
  }
  // ④ 说了人话（换算前后对照）
  if (!/convUnitSwappedHint/.test(body)) return { ok: false, why: '切单位后没说清「旧值旧单位 = 新值新单位」' };
  // ⑤ 跨量纲阻断（定稿#3）
  // R896gi：跨族切换即拒绝（matCrossUnitReject + return），不再靠保存时标记
  if (!/isCrossFamily\s*\(/.test(body) || !/matCrossUnitReject/.test(body)) {
    return { ok: false, why: '跨量纲没在切换时拒绝（R896gi）' };
  }
  return { ok: true, why: '切单位物理量守恒 + 原始留痕不变 + 跨量纲阻断（R896gg 口径）' };
}
// F18 右侧「值」改动必须折算回 convert_factor（引擎口径恒为「1 采购单位 = ? 克」）
function judgeConvQtyNormalize(body) {
  if (!body) return { ok: false, why: '取不到 onConvQty 函数体（fail-closed）' };
  if (!/units\.toBase\s*\(/.test(body)) return { ok: false, why: 'onConvQty 没走 units.toBase ⇒ 「值×单位」没折算回克数（落库口径会漂）' };
  if (!/convert_factor\s*:/.test(body)) return { ok: false, why: 'onConvQty 没写 convert_factor（引擎拿到的还是旧系数）' };
  return { ok: true, why: '右侧值经 units.toBase 折算回 convert_factor' };
}
// F19 单价标签是否带采购单位（「采购单价（元/件）」）—— 「一件多少钱」不靠老板自己记
function judgePriceLabel(src) {
  if (!src) return { ok: false, why: '取不到术语表（fail-closed）' };
  if (!/matPriceOf\s*:\s*\([^)]*\)\s*=>/.test(src)) return { ok: false, why: '缺 matPriceOf（单价标签不带采购单位 ⇒ 「195」是元/件还是元/斤全靠猜）' };
  return { ok: true, why: '术语表有 matPriceOf（单价标签可带采购单位）' };
}
// F20 保存时不得**静默兜底**换算系数
//   （改前 `|| suggestConvert() || 1` 会把老板清空的系数悄悄换回 500 —— 同「不许静默改掉老板敲的数」）
function judgeNoSilentFallback(body) {
  if (!body) return { ok: false, why: '取不到 onSave 函数体（fail-closed）' };
  const m = /convert_factor\s*:\s*([^\n,]*)/.exec(body);
  if (!m) return { ok: false, why: 'onSave 里找不到 convert_factor 赋值（判据面被写窄）' };
  if (/suggestConvert/.test(m[1])) return { ok: false, why: 'convert_factor 仍在静默兜底（清空的值会被悄悄换成建议值）' };
  return { ok: true, why: 'convert_factor 无静默兜底（无效值走显式报错）' };
}
// F21 picker 的 `value`（选中索引）必须与格子**显示的单位**同源派生。
//   由来（round155 自查）：`<picker value="{{convUnitIndex}}">` 里的 value **只决定展开时高亮哪一项**，
//   显示的字仍是 `{{convUnit}}`。初值写死 `convUnitIndex: 0` ⇒ 格子显示「克」、展开后高亮「斤」
//   （QTY_UNITS 里「斤」在第 0 位、「克」在第 3 位）⇒ 老板不改直接点完成，值就被静默换成斤了。
//   ⚠️ 只查**字面量**与**派生处下界**：`convUnitIndex: i`（i 来自 bindchange 的 detail.value）
//      是 picker 自己给的索引，本就无需派生 —— 去判它 = 假红。
function judgeUnitIndexDerived(src) {
  if (!src) return { ok: false, why: '取不到原料档案页源码（fail-closed）' };
  if (/convUnitIndex\s*:\s*\d/.test(src)) {
    return { ok: false, why: 'convUnitIndex 初值写成字面量 ⇒ 展开时的高亮项与格子显示的单位不一致' };
  }
  const n = (src.match(/convUnitIndex[^\n]*QTY_UNITS\s*\.\s*indexOf\s*\(/g) || []).length;
  if (n < 2) {
    return { ok: false, why: 'convUnitIndex 由 units.QTY_UNITS.indexOf 派生的赋值仅 ' + n + ' 处（< 2）⇒ picker 索引与显示单位可能各自漂' };
  }
  return { ok: true, why: 'convUnitIndex 无字面量写法，' + n + ' 处取自 units.QTY_UNITS.indexOf（与显示单位同源）' };
}
// F22 **整包采买的口径必须在池里可表达**（李老师原话：「很多采买都是一件为单位，一件多少公斤
//   一件多少钱」）。整包口径 = 采购单位填「件」（单价 = 一件多少钱、系数 = 一件折多少）⇒
//   池里没有「件」这个字，整包采买在 chips 上**无处落**；池里没有「公斤」则只能说「千克」，
//   老板按自己的话说时得先拐个弯（而 QTY_FACTOR/UNIT_FAMILY 本来就认这两个字）。
//   ⚠️ 这与 L3 覆盖判据**方向相反**：覆盖判据保证「池里的项都有表」，本判据保证「要用的项在池里」。
function judgePackUnits(pool) {
  if (!Array.isArray(pool) || !pool.length) return { ok: false, why: '取不到采购单位池（fail-closed）' };
  const need = ['件', '箱', '桶', '公斤', '千克'];
  const missing = need.filter((u) => pool.indexOf(u) === -1);
  if (missing.length) {
    return { ok: false, why: '采购单位池缺 ' + missing.join('、') + ' ⇒ 整包采买（一件 N 公斤 / 一箱 N 个）在 chips 上无处落' };
  }
  return { ok: true, why: '整包采买口径可表达（件/箱/桶 + 公斤/千克 均在池里）' };
}

// 本轮受管源码
const UNITS_SRC = read('utils/units.js') || '';
const CARDJS = read('subpkg/biz/card/edit.js') || '';
const CARDWXML = read('subpkg/biz/card/edit.wxml') || '';
// round153：样式也是**行为**（单位格的视觉区隔靠 background，不是靠注释）⇒ 纳入扫描面
const CARDWXSS = read('subpkg/biz/card/edit.wxss') || '';
const MATEJS = read('subpkg/biz/material/edit.js') || '';
const MATEWXML = read('subpkg/biz/material/edit.wxml') || '';
const MATIDX = read('subpkg/biz/material/index.js') || '';
const TERMS_A = read('miniprogram/i18n/terms.js') || '';
const TERMS_B = read('specs/dev-specs/i18n/terms.js') || '';

console.log('===== R151/R152 · 单位池 / 计量族 / 单价单位 / chips 收放与手改 守卫 =====');

// ---------- L1 单源在场 ----------
const L1_NEED = ['UNIT_FAMILY', 'FAMILY_BASE_WORD', 'familyOf', 'baseWordOf', 'isCrossFamily', 'priceToBase'];
if (!UNITS_SRC) {
  bad('L1 utils/units.js 不存在（单位口径没有单源）');
} else {
  const exportsLine = (UNITS_SRC.match(/module\.exports\s*=\s*\{[\s\S]*?\}/) || [''])[0];
  const missing = L1_NEED.filter((k) => exportsLine.indexOf(k) < 0);
  if (missing.length) bad('L1 utils/units.js 缺导出：' + missing.join(' / '));
  else ok('L1 计量族单源导出齐全（' + L1_NEED.length + ' 个符号）');
}

let U = null;
let reqErr = '';
try { U = require(path.join(ROOT, 'utils/units.js')); } catch (e) { U = null; reqErr = (e && e.message) || String(e); }
if (!U) {
  bad('L1 utils/units.js require 失败（fail-closed）：' + reqErr);
} else {
  const words = U.FAMILY_BASE_WORD || {};
  const need = ['weight', 'volume', 'count'];
  const missW = need.filter((k) => typeof words[k] !== 'string' || !words[k]);
  if (missW.length) bad('L1 三族基准词缺失：' + missW.join(' / '));
  else ok('L1 三族基准词齐备（' + need.map((k) => k + '→' + words[k]).join('，') + '）');
}

// ---------- L2 行为正确（实跑真源码） ----------
if (!U) {
  bad('L2 行为判据无法执行：units.js 未加载（fail-closed）');
  bad('L2 折算判据无法执行：units.js 未加载（fail-closed）');
} else {
  const fam = [
    ['斤', 'weight'], ['两', 'weight'], ['千克', 'weight'], ['克', 'weight'], ['公斤', 'weight'],
    ['毫升', 'volume'], ['升', 'volume'],
    ['个', 'count'], ['箱', 'count'], ['瓶', 'count'],
    ['打（未知单位兜底 weight）', 'weight'],
    ['', 'weight'],
  ];
  const badFam = fam.filter((c) => U.familyOf(c[0]) !== c[1]);
  if (badFam.length) bad('L2 familyOf 判定不符：' + badFam.map((c) => c[0] + ' 期望' + c[1] + ' 实际' + U.familyOf(c[0])).join('；'));
  else ok('L2 familyOf 判定正确（' + fam.length + ' 例含未知单位兜底）');

  const bw = [['斤', '克'], ['升', '毫升'], ['个', '个'], ['箱', '个']];
  const badBw = bw.filter((c) => U.baseWordOf(c[0]) !== c[1]);
  if (badBw.length) bad('L2 baseWordOf 不符：' + badBw.map((c) => c[0] + ' 期望' + c[1] + ' 实际' + U.baseWordOf(c[0])).join('；'));
  else ok('L2 baseWordOf 三族返回正确词（' + bw.length + ' 例）');

  // 跨族真值表：**重量↔体积不算跨族**（既有 1 毫升≈1 克口径，水油通用）—— 这条判错会把正常用法报成警告
  const cross = [
    ['个', '千克', true], ['箱', '克', true], ['斤', '个', true], ['个', '箱', false],
    ['斤', '克', false], ['克', '千克', false], ['升', '毫升', false], ['升', '克', false],
  ];
  const badCross = cross.filter((c) => U.isCrossFamily(c[0], c[1]) !== c[2]);
  if (badCross.length) bad('L2 isCrossFamily 真值表不符：' + badCross.map((c) => c[0] + '×' + c[1] + ' 期望' + c[2] + ' 实际' + U.isCrossFamily(c[0], c[1])).join('；'));
  else ok('L2 isCrossFamily 真值表正确（' + cross.length + ' 例，重量↔体积不计跨族）');

  const pb = [
    ['6 元/斤 → 元/克', U.priceToBase('6', '斤'), 0.012],
    ['60 元/千克 → 元/克', U.priceToBase('60', '千克'), 0.06],
    ['1.2 元/个 → 元/个', U.priceToBase('1.2', '个'), 1.2],
    ['0 → 0', U.priceToBase('0', '斤'), 0],
    ['负数 → 0（不产负成本）', U.priceToBase('-3', '斤'), 0],
    ['空值 → 0', U.priceToBase('', '斤'), 0],
  ];
  const badPb = pb.filter((c) => Math.abs(c[1] - c[2]) > 1e-12);
  if (badPb.length) bad('L2 priceToBase 折算不符：' + badPb.map((c) => c[0] + ' 期望' + c[2] + ' 实际' + c[1]).join('；'));
  else ok('L2 priceToBase 折算正确（' + pb.length + ' 例含零/负/空值）');
}

// ---------- L3 单源自洽 ----------
if (U) {
  const r1 = judgePoolParity(U.QTY_UNITS, U.PURCHASE_UNITS);
  if (r1.ok) ok('L3 ' + r1.why + '（用量池 ≡ 采购池，构造上不可能漂移）');
  else bad('L3 单位池漂移 —— ' + r1.why);

  // 整包采买口径的词必须在池里（反恒真见 C36/C37）
  const rPk = judgePackUnits(U.PURCHASE_UNITS);
  if (rPk.ok) ok('L3 ' + rPk.why + '（池 ' + U.PURCHASE_UNITS.length + ' 项）');
  else bad('L3 ' + rPk.why);

  const r2 = judgeCoverage(U.QTY_UNITS, U.QTY_FACTOR, '倍率表 QTY_FACTOR');
  if (r2.ok) ok('L3 ' + r2.why);
  else bad('L3 ' + r2.why);

  const r3 = judgeCoverage(U.QTY_UNITS, U.UNIT_FAMILY, '族表 UNIT_FAMILY');
  if (r3.ok) ok('L3 ' + r3.why);
  else bad('L3 ' + r3.why);

  const wf = [['斤', 500], ['两', 50], ['千克', 1000], ['公斤', 1000], ['克', 1], ['毫升', 1], ['升', 1000]];
  const badWf = wf.filter((c) => U.QTY_FACTOR[c[0]] !== c[1]);
  if (badWf.length) bad('L3 重量/体积族倍率不符：' + badWf.map((c) => c[0] + ' 期望' + c[1] + ' 实际' + U.QTY_FACTOR[c[0]]).join('；'));
  else ok('L3 重量/体积族倍率自洽（' + wf.length + ' 例：斤500 两50）');
} else {
  bad('L3 单源自洽判据无法执行：units.js 未加载（fail-closed）');
  bad('L3 整包采买口径判据无法执行：units.js 未加载（fail-closed）');
  bad('L3 倍率表覆盖判据无法执行：units.js 未加载（fail-closed）');
  bad('L3 族表覆盖判据无法执行：units.js 未加载（fail-closed）');
  bad('L3 族倍率判据无法执行：units.js 未加载（fail-closed）');
}

// ---------- L4 落点（页面用单源、不自抄口径） ----------
// ① 原料档案页：换算系数标签的基准词来自 units.baseWordOf
if (!/baseWordOf\s*\(/.test(MATEJS)) bad('L4 原料档案页未用 units.baseWordOf（换算系数标签的基准词仍是写死的）');
else if (!/matConvertOf\s*\(/.test(MATEJS)) bad('L4 原料档案页没有调 TERMS.card.matConvertOf（标签不会随单位变）');
else ok('L4 原料档案页换算系数基准词取自单源（baseWordOf + matConvertOf）');

// ② 原料档案页 wxml 用动态标签
if (!/convertLabel/.test(MATEWXML)) bad('L4 原料档案页 wxml 未使用动态 convertLabel（标签写死）');
else ok('L4 原料档案页 wxml 使用动态换算系数标签');

// ③ 原料列表页 spec_line 的基准词（纯函数判据，反恒真样本见 C1/C2）
const rSl = judgeSpecLineBaseWord(MATIDX);
if (rSl.ok) ok('L4 原料列表页 spec_line —— ' + rSl.why);
else bad('L4 原料列表页 spec_line —— ' + rSl.why + (rSl.line ? '（' + rSl.line + '）' : ''));

// ④ 手工行单价折算（纯函数判据，反恒真样本见 C4）
// 🔴 R566：公式已**收归** `utils/units.js::netUnitWanOf`（编辑页与批量导入页共用同一快照公式）。
//   判据跟着**公式所在地**走：若仍去页面里找那份私有函数，公式一搬家就把正确实现判红；
//   而真正的风险恰恰是「搬走后两份各写一套」⇒ 页面侧改为守「消费单源、无第二份实现」。
const rPb = judgePriceBase(fnBody(UNITS_SRC, 'netUnitWanOf'));
if (rPb.ok) ok('L4 手工行净料成本（单源 utils/units.js::netUnitWanOf）—— ' + rPb.why);
else bad('L4 手工行净料成本（单源 utils/units.js::netUnitWanOf）—— ' + rPb.why);

if (/function\s+manualNetUnitWan\s*\(/.test(CARDJS)) {
  bad('L4 编辑页又自建了 manualNetUnitWan 私有实现（应直接用 units.netUnitWanOf）');
} else if (!/netUnitWanOf/.test(CARDJS)) {
  bad('L4 编辑页没有引用 units.netUnitWanOf（手工行净料成本没有单源）');
} else {
  ok('L4 编辑页消费单源 netUnitWanOf（无第二份公式）');
}

// ⑤ 手工行单价单位（字段 + handler + 枚举）
if (!/price_unit/.test(CARDJS)) bad('L4 手工行没有 price_unit 字段（单价单位无处落）');
else if (!/onManualPriceUnit\s*\(/.test(CARDJS)) bad('L4 手工行没有 onManualPriceUnit（单价单位改了不落数据）');
else if (!/priceUnits\s*:\s*units\.QTY_UNITS/.test(CARDJS)) bad('L4 单价单位枚举未取自 units.QTY_UNITS（页面自抄枚举）');
else ok('L4 手工行单价单位齐备（price_unit + onManualPriceUnit + 枚举取自单源）');

// ⑥ 手工行 wxml 单价单位 picker
if (!/bindchange="onManualPriceUnit"/.test(CARDWXML)) bad('L4 手工行 wxml 没有单价单位 picker');
else ok('L4 手工行 wxml 有单价单位 picker（可自由选 元/斤、元/个…）');

// ⑦ 跨族提示判据取自单源（纯函数判据，反恒真样本见 C5）
const rCw = judgeCrossWarn(fnBody(CARDJS, 'unitWarnOf'));
if (rCw.ok) ok('L4 ' + rCw.why);
else bad('L4 ' + rCw.why);

// ⑧ 跨族提示落到界面
if (!/unit_warn/.test(CARDWXML)) bad('L4 wxml 没有 unit_warn 占位（提示算出来也没处显示）');
else if (!/unitWarnOf\s*\(/.test(CARDJS)) bad('L4 unitWarnOf 定义了但没人调用（提示永远出不来）');
else ok('L4 跨族提示落到界面（unit_warn 占位 + unitWarnOf 调用齐备）');

// ⑨ 文案层不再写死「→克」，且动态标签函数在位
if (/matConvert\s*:\s*'换算系数（→克）'/.test(TERMS_A)) bad('L4 术语表 matConvert 仍写死「（→克）」');
else if (!/matConvertOf\s*:/.test(TERMS_A)) bad('L4 术语表缺 matConvertOf（动态标签函数）');
else if (!/matConvertHintOf\s*:\s*\(\s*u\s*,\s*f\s*,\s*w\s*\)/.test(TERMS_A)) bad('L4 matConvertHintOf 未接第三参 w（基准词进不去）');
else if (!/unitCrossWarn\s*:/.test(TERMS_A)) bad('L4 术语表缺 unitCrossWarn（跨族提示文案）');
else ok('L4 术语表口径已中性化（matConvert + matConvertOf + matConvertHintOf(u,f,w) + unitCrossWarn）');

// ⑩ chips 默认收起（round152：R151 扩池到 14 项后的占屏回归，反恒真样本见 C7）
const rCd = judgeChipsDefault(MATEJS);
if (rCd.ok) ok('L4 ' + rCd.why); else bad('L4 ' + rCd.why);

// ⑪ 选完单位自动收起（反恒真样本见 C8）
const PU_BODY = fnBody(MATEJS, 'pickUnit');
const rPu = judgePickUnitCollapse(PU_BODY);
if (rPu.ok) ok('L4 ' + rPu.why); else bad('L4 ' + rPu.why);

// ⑫ 换算系数手改保护（反恒真样本见 C9/C10）
const rCt = judgeConvertTouched(PU_BODY);
if (rCt.ok) ok('L4 ' + rCt.why); else bad('L4 ' + rCt.why);

// ⑬ 换算系数「可手改」可见信号 —— 术语**双副本**都要有（只改一份 ⇒ 一边绿一边红）
const rHeA = judgeConvertHintEditable(TERMS_A);
const rHeB = judgeConvertHintEditable(TERMS_B);
if (rHeA.ok && rHeB.ok) ok('L4 ' + rHeA.why + '（术语双副本一致）');
else bad('L4 ' + (rHeA.ok ? '' : 'A 副本：' + rHeA.why + '；') + (rHeB.ok ? '' : 'B 副本：' + rHeB.why));

// ⑭ 换算系数是句子式组合行（反恒真样本见 C13/C14）
const rCv = judgeConvRow(MATEWXML, MATEJS);
if (rCv.ok) ok('L4 ' + rCv.why); else bad('L4 ' + rCv.why);

// ⑮ 删行按钮离开「录入方式」那行（反恒真见 C15/C16）
const rDp = judgeDeleteRowPlacement(CARDWXML);
if (rDp.ok) ok('L4 ' + rDp.why); else bad('L4 ' + rDp.why);

// ⑯ 删行有防误触确认（反恒真见 C17）
const DL_BODY = fnBody(CARDJS, 'delLine');
const rDg = judgeDeleteGuard(DL_BODY);
if (rDg.ok) ok('L4 ' + rDg.why); else bad('L4 ' + rDg.why);

// ⑰ showModal 短键 ≤4 字（术语双副本都要符合 —— 只改一份就会一边绿一边红）
const okA = judgeConfShort(TERMS_A);
const okB = judgeConfShort(TERMS_B);
if (okA.ok && okB.ok) ok('L4 ' + okA.why + '（术语双副本一致）');
else bad('L4 ' + (okA.ok ? '' : 'A 副本：' + okA.why + '；') + (okB.ok ? '' : 'B 副本：' + okB.why));

// ⑱ 单位格与数值有视觉区隔（反恒真见 C18）
const rUs = judgeUnitCellSeparation(CARDWXSS, CARDWXML);
if (rUs.ok) ok('L4 ' + rUs.why); else bad('L4 ' + rUs.why);

// ⑲ 用量与单位同一排（反恒真见 C19）
const rQs = judgeQtySameRow(CARDWXML);
if (rQs.ok) ok('L4 ' + rQs.why); else bad('L4 ' + rQs.why);

// ⑳ 卡片页不写死「克」兜底（反恒真见 C20）
const rHg = judgeCardNoHardcodedGram(CARDWXML, CARDJS);
if (rHg.ok) ok('L4 ' + rHg.why); else bad('L4 ' + rHg.why);

// ㉑ 右侧单位切换保留数字并重算克数（R799；反恒真见 C24/C28）
const rUk = judgeConvUnitKeepsQty(fnBody(MATEJS, 'onConvUnit'));
if (rUk.ok) ok('L4 ' + rUk.why); else bad('L4 ' + rUk.why);

// ㉒ 右侧值折算回 convert_factor（反恒真见 C25）
const rQn = judgeConvQtyNormalize(fnBody(MATEJS, 'onConvQty'));
if (rQn.ok) ok('L4 ' + rQn.why); else bad('L4 ' + rQn.why);

// ㉓ 单价标签带采购单位（术语**双副本**都要有 —— 只改一份就一边绿一边红）
const rPlA = judgePriceLabel(TERMS_A);
const rPlB = judgePriceLabel(TERMS_B);
if (rPlA.ok && rPlB.ok) ok('L4 ' + rPlA.why + '（术语双副本一致）');
else bad('L4 ' + (rPlA.ok ? '' : 'A 副本：' + rPlA.why + '；') + (rPlB.ok ? '' : 'B 副本：' + rPlB.why));

// ㉔ 保存不静默兜底（反恒真见 C27/C29）
const rNs = judgeNoSilentFallback(fnBody(MATEJS, 'onSave'));
if (rNs.ok) ok('L4 ' + rNs.why); else bad('L4 ' + rNs.why);

// ㉕ picker 选中索引与显示单位同源（反恒真见 C34/C35）
const rUi = judgeUnitIndexDerived(MATEJS);
if (rUi.ok) ok('L4 ' + rUi.why); else bad('L4 ' + rUi.why);

// ---------- S1~S2 自失效护栏 ----------
const scanFiles = ['utils/units.js', 'subpkg/biz/card/edit.js', 'subpkg/biz/card/edit.wxml', 'subpkg/biz/card/edit.wxss', 'subpkg/biz/material/edit.js', 'subpkg/biz/material/edit.wxml', 'subpkg/biz/material/index.js', 'miniprogram/i18n/terms.js', 'specs/dev-specs/i18n/terms.js'];
const scanned = scanFiles.filter((f) => read(f) != null).length;
if (scanned >= scanFiles.length) ok('S1 扫描面完整（' + scanned + '/' + scanFiles.length + ' 个文件在位，改小扫描面即转红）');
else bad('S1 扫描面缺失：仅 ' + scanned + '/' + scanFiles.length + ' 个文件可读');

const baseWordHits = (MATEJS.match(/baseWordOf\s*\(/g) || []).length + (MATIDX.match(/baseWordOf\s*\(/g) || []).length;
if (baseWordHits >= 2) ok('S2 baseWordOf 调用命中 ' + baseWordHits + ' 处 ≥ 2（防判据被删光后"扫了空集"）');
else bad('S2 baseWordOf 调用仅 ' + baseWordHits + ' 处（< 2，判据面被写窄）');

// ---------- C1~C5 反恒真（同一条判据喂正负样本） ----------
const SL_BAD = "        spec_line: '1 ' + (m.purchase_unit || '斤') + ' = ' + (m.convert_factor || 0) + ' 克'";
const SL_GOOD = "        spec_line: '1 ' + (m.purchase_unit || '斤') + ' = ' + (m.convert_factor || 0) + ' ' + units.baseWordOf(m.purchase_unit || '斤')";
const c1 = judgeSpecLineBaseWord(SL_BAD);
const c2 = judgeSpecLineBaseWord(SL_GOOD);
if (c1.ok) bad('C1 影子样本「spec_line 写死克」被判绿 ⇒ 判据无分辨力（假绿）');
else ok('C1 影子样本「spec_line 写死克」被判红（判据有分辨力）—— ' + c1.why);
if (!c2.ok) bad('C2 影子样本「走 baseWordOf」被判红 ⇒ 判据过严（假红）—— ' + c2.why);
else ok('C2 影子样本「走 baseWordOf」被判绿（不假红）');

const c3 = judgePoolParity(['克', '千克'], ['克', '千克', '斤']);
if (c3.ok) bad('C3 影子样本「两池长度不等」被判绿 ⇒ 池漂移抓不到');
else ok('C3 影子样本「两池长度不等」被判红 —— ' + c3.why);

const PRICE_BAD = 'function manualNetUnitWan(unitPriceYuan, yieldRate) { const p = Number(unitPriceYuan) || 0; const y = Number(yieldRate) || 100; if (p <= 0) return 0; return Math.round((p * 10000) / (y / 100)); }';
const c4 = judgePriceBase(PRICE_BAD);
if (c4.ok) bad('C4 影子样本「单价不折算」被判绿 ⇒ 静默差倍率抓不到');
else ok('C4 影子样本「单价不折算」被判红 —— ' + c4.why);

const CROSS_BAD = 'unitWarnOf(m, l) { const pu = m.purchase_unit; const qu = l.qty_unit; return pu === qu ? "" : TERMS.card.unitCrossWarn(pu, qu); }';
const c5 = judgeCrossWarn(CROSS_BAD);
if (c5.ok) bad('C5 影子样本「页面自写族判据」被判绿 ⇒ 族表漂移抓不到');
else ok('C5 影子样本「页面自写族判据」被判红 —— ' + c5.why);

// 解析器自带钉死样本（防"函数体切不出来 ⇒ 上面 L4 全是空跑"）
// R566：样本改取公式新家（utils/units.js::netUnitWanOf）
const sampleBody = fnBody(UNITS_SRC, 'netUnitWanOf');
if (!sampleBody || sampleBody.length < 40) bad('C6 函数体切分失效（fnBody 拿不到 netUnitWanOf 主体）⇒ L4-④ 会是空跑');
else ok('C6 函数体切分器自检通过（netUnitWanOf 主体 ' + sampleBody.length + ' 字符）');

// ---- round152 反恒真：把坏样本喂给同一条判据 ⇒ 必须判红 ----
const CHIPS_BAD = 'unitChipsOpen: true,';
const c7 = judgeChipsDefault(CHIPS_BAD);
if (c7.ok) bad('C7 影子样本「chips 默认展开」被判绿 ⇒ 判据无分辨力（假绿）');
else ok('C7 影子样本「chips 默认展开」被判红 —— ' + c7.why);

const PU_BAD = 'pickUnit(e) { const u = e.currentTarget.dataset.unit; const sug = units.suggestConvert(u); const patch = { purchase_unit: u }; if (sug != null) patch.convert_factor = String(sug); this.setData(patch); }';
const c8 = judgePickUnitCollapse(PU_BAD);
if (c8.ok) bad('C8 影子样本「选完不收起」被判绿 ⇒ 假绿');
else ok('C8 影子样本「选完不收起」被判红 —— ' + c8.why);

const c9 = judgeConvertTouched_LEGACY(PU_BAD);
if (c9.ok) bad('C9 影子样本「手改值会被冲掉」被判绿 ⇒ 假绿');
else ok('C9 影子样本「手改值会被冲掉」被判红 —— ' + c9.why);

const PU_GOOD = 'pickUnit(e) { const u = e.currentTarget.dataset.unit; const sug = units.suggestConvert(u); const patch = { purchase_unit: u, unitChipsOpen: false }; if (sug != null && !this.data.convertTouched) patch.convert_factor = String(sug); this.setData(patch); }';
const c10 = judgeConvertTouched_LEGACY(PU_GOOD);
if (!c10.ok) bad('C10 影子样本「带手改保护」被判红 ⇒ 判据过严（假红）—— ' + c10.why);
else ok('C10 影子样本「带手改保护」被判绿（不假红）');

const HINT_BAD = 'matConvertHintOf: (u, f, w) => `1 ${u} = ${f} ${w}（净料口径）`';
const c11 = judgeConvertHintEditable(HINT_BAD);
if (c11.ok) bad('C11 影子样本「提示无手改信号」被判绿 ⇒ 假绿');
else ok('C11 影子样本「提示无手改信号」被判红 —— ' + c11.why);

// 解析器钉死样本：pickUnit 主体切不出来 ⇒ L4-⑪⑫ 会变成空跑
if (!PU_BODY || PU_BODY.length < 40) bad('C12 函数体切分失效（fnBody 拿不到 pickUnit 主体）⇒ L4-⑪⑫ 会是空跑');
else ok('C12 函数体切分器自检通过（pickUnit 主体 ' + PU_BODY.length + ' 字符）');

// ---- round153 反恒真：同上，坏样本必须红、好样本必须绿 ----
const CONV_BAD = '<view class="field"><text class="lbl">{{convertLabel}}</text><input class="val-input" type="number" value="{{convert_factor}}" bindinput="onConvQty" /></view>';
const CONV_BAD_JS = 'convertLabel: "", convertHint: "",';
const c13 = judgeConvRow(CONV_BAD, CONV_BAD_JS);
if (c13.ok) bad('C13 影子样本「换算系数退回裸 input」被判绿 ⇒ 判据无分辨力（假绿）');
else ok('C13 影子样本「换算系数退回裸 input」被判红 —— ' + c13.why);

// ⚠️ 样本必须**只**缺"写死单位"这一项（前三项都给对），否则红在别的分支 ⇒ 这条证据是错的。
//   2026-09-27：初版样本连 {{convertLeft}} 都没给 ⇒ 报的是"缺左短句"，等于写死分支从没被验过。
const CONV_WRAP_BAD = '<view class="conv-wrap"><text class="conv-eq">{{convertLeft}}</text><text class="conv-note">克</text><input class="val-input conv-input" value="{{convQty}}" /><picker range="{{convUnits}}" bindchange="onConvUnit"><view class="conv-unit">{{convUnit}}</view></picker></view>';
const c14 = judgeConvRow(CONV_WRAP_BAD, MATEJS);
if (c14.ok) bad('C14 影子样本「组合行里写死「克」」被判绿 ⇒ 第二份口径抓不到');
else if (!/写死/.test(c14.why)) bad('C14 影子样本虽红但没命中「写死单位」分支（证据错位：' + c14.why + '）⇒ 样本要重写');
else ok('C14 影子样本「组合行里写死「克」」判红且命中写死分支 —— ' + c14.why);

const c15 = judgeDeleteRowPlacement('<radio-group class="mode-group"></radio-group><button class="btn-small" style="background:none;color:#e74c3c;" data-idx="{{index}}" catchtap="delLine">×</button><view class="del-row" data-idx="{{index}}" bindtap="delLine">{{t.delLine}}</view>');
if (c15.ok) bad('C15 影子样本「红叉还在」被判绿 ⇒ 语义打架抓不到');
else ok('C15 影子样本「红叉还在」被判红 —— ' + c15.why);

const DELPOS_BAD = '<view class="del-row" data-idx="{{index}}" bindtap="delLine">{{t.delLine}}</view><radio-group class="mode-group"></radio-group>';
const c16 = judgeDeleteRowPlacement(DELPOS_BAD);
if (c16.ok) bad('C16 影子样本「删除按钮排在录入方式之前」被判绿 ⇒ 位置判据是空跑');
else ok('C16 影子样本「删除按钮排在录入方式之前」被判红 —— ' + c16.why);

const DEL_NOGUARD = 'delLine(e) { const idx = Number(e.currentTarget.dataset.idx); const rest = this.data.lines.filter((l, i) => i !== idx); this.setData({ lines: renumber(rest.length ? rest : [emptyLine()]) }); }';
const c17 = judgeDeleteGuard(DEL_NOGUARD);
if (c17.ok) bad('C17 影子样本「删行无确认」被判绿 ⇒ 误触保护抓不到');
else ok('C17 影子样本「删行无确认」被判红 —— ' + c17.why);

const CELL_NOSAP = '.unit-pick { margin-left: 12rpx; padding: 0 24rpx; color: #1e3a5f; }';
const c18 = judgeUnitCellSeparation(CELL_NOSAP, CARDWXML);
if (c18.ok) bad('C18 影子样本「单位格无底色」被判绿 ⇒ 50 读作 50 克 的坑又要回来');
else ok('C18 影子样本「单位格无底色」被判红 —— ' + c18.why);

const QTY_SPLIT = '<view class="cell2"><text class="lbl">{{t.qty}}</text><input class="val-input" /></view><view class="cell2"><text class="lbl">{{t.qtyUnit}}</text><picker><view class="picker">{{lines[index].qty_unit || baseUnit}}</view></picker></view>';
const c19 = judgeQtySameRow(QTY_SPLIT);
if (c19.ok) bad('C19 影子样本「用量与单位拆两行」被判绿 ⇒ 排版判据无分辨力');
else ok('C19 影子样本「用量与单位拆两行」被判红 —— ' + c19.why);

const GRAM_BAD = '<view class="picker unit-pick">{{lines[index].qty_unit || \'克\'}}</view>';
const c20 = judgeCardNoHardcodedGram(GRAM_BAD, CARDJS);
if (c20.ok) bad('C20 影子样本「写死克兜底」被判绿 ⇒ 页面第二份口径抓不到');
else ok('C20 影子样本「写死克兜底」被判红 —— ' + c20.why);

// 正样本必绿（防判据过严 ⇒ 改对了却转红，那是"守卫反向伤害"）
const CONV_GOOD = /<view class="conv-wrap[^"]*">[\s\S]*?<\/view>/.exec(MATEWXML);
const c21 = judgeConvRow(CONV_GOOD ? CONV_GOOD[0] : '', MATEJS);
if (!c21.ok) bad('C21 真实源码片段被判红 ⇒ 判据过严（假红）—— ' + c21.why);
else ok('C21 真实源码片段判绿（不假红）—— ' + c21.why);

const c22 = judgeConfShort(TERMS_A);
if (!c22.ok) bad('C22 术语表真实 delLineConfirmOk 被判红 ⇒ 判据过严（假红）—— ' + c22.why);
else ok('C22 术语表真实 delLineConfirmOk 判绿（不假红）—— ' + c22.why);

// 解析器钉死样本：delLine 主体切不出来 ⇒ L4-⑯ 会变成空跑
if (!DL_BODY || DL_BODY.length < 40) bad('C23 函数体切分失效（fnBody 拿不到 delLine 主体）⇒ L4-⑯ 会是空跑');
else ok('C23 函数体切分器自检通过（delLine 主体 ' + DL_BODY.length + ' 字符）');

// ---- round155 反恒真 ----
const CU_NOQTY = 'onConvUnit(e) { const u = this.data.convUnits[Number(e.detail.value)]; this.setData({ convUnit: u }); }';
const c24 = judgeConvUnitKeepsQty(CU_NOQTY);
if (c24.ok) bad('C24 影子样本「换单位不保物理量」被判绿 ⇒ 包装重量会被静默改掉');
else ok('C24 影子样本「换单位不保物理量」被判红 —— ' + c24.why);

const CQ_NONORM = 'onConvQty(e) { this.setData({ convQty: e.detail.value }); }';
const c25 = judgeConvQtyNormalize(CQ_NONORM);
if (c25.ok) bad('C25 影子样本「值不折算回克数」被判绿 ⇒ 落库口径会漂');
else ok('C25 影子样本「值不折算回克数」被判红 —— ' + c25.why);

const c26 = judgePriceLabel("matPrice: '采购单价（元）',");
if (c26.ok) bad('C26 影子样本「单价标签不带单位」被判绿 ⇒ 195 是元/件还是元/斤全靠猜');
else ok('C26 影子样本「单价标签不带单位」被判红 —— ' + c26.why);

const SV_FALLBACK = 'async onSave() { const material = { name: this.data.name, convert_factor: Number(this.data.convert_factor) || units.suggestConvert(this.data.purchase_unit) || 1 }; }';
const c27 = judgeNoSilentFallback(SV_FALLBACK);
if (c27.ok) bad('C27 影子样本「保存静默兜底」被判绿 ⇒ 老板清空的系数会被悄悄换掉');
else ok('C27 影子样本「保存静默兜底」被判红 —— ' + c27.why);

// 正样本必绿（防判据过严 ⇒ 改对了却转红，那是"守卫反向伤害"）
const c28 = judgeConvUnitKeepsQty(fnBody(MATEJS, 'onConvUnit'));
const c29 = judgeNoSilentFallback(fnBody(MATEJS, 'onSave'));
if (!c28.ok) bad('C28 真实 onConvUnit 被判红 ⇒ 判据过严（假红）—— ' + c28.why);
else ok('C28 真实 onConvUnit 判绿（不假红）');
if (!c29.ok) bad('C29 真实 onSave 被判红 ⇒ 判据过严（假红）—— ' + c29.why);
else ok('C29 真实 onSave 判绿（不假红）');

// 解析器钉死样本：onConvUnit / onSave 主体切不出来 ⇒ L4-㉑㉔ 会变成空跑
const UK_BODY = fnBody(MATEJS, 'onConvUnit');
const SV_BODY = fnBody(MATEJS, 'onSave');
if (!UK_BODY || UK_BODY.length < 40) bad('C30 函数体切分失效（fnBody 拿不到 onConvUnit 主体）⇒ L4-㉑ 会是空跑');
else ok('C30 函数体切分器自检通过（onConvUnit 主体 ' + UK_BODY.length + ' 字符）');
if (!SV_BODY || SV_BODY.length < 40) bad('C31 函数体切分失效（fnBody 拿不到 onSave 主体）⇒ L4-㉔ 会是空跑');
else ok('C31 函数体切分器自检通过（onSave 主体 ' + SV_BODY.length + ' 字符）');

// round155 判据修正的反恒真（同一个 F8 判据，两种形态都要认）：
//   C32 正样本：**多行块**写法（真源码就是这个形态）必须判绿 —— 若判红即"守卫反向伤害"复发。
//   C33 负样本：块写法里**漏了**右侧二元组的保护 ⇒ 必须判红且命中 convQty 分支（防证据错位）。
const PU_BLOCK_GOOD = [
  'pickUnit(e) {',
  '  const u = (e.currentTarget.dataset.unit) || "";',
  '  const sug = units.suggestConvert(u);',
  '  const patch = { purchase_unit: u, unitChipsOpen: false };',
  '  if (sug != null && !this.data.convertTouched) {',
  '    patch.convert_factor = String(sug);',
  '    patch.convQty = String(sug);',
  '    patch.convUnit = units.baseWordOf(u);',
  '  }',
  '  this.setData(patch);',
  '}',
].join('\n');
const c32 = judgeConvertTouched_LEGACY(PU_BLOCK_GOOD);
if (!c32.ok) bad('C32 影子样本「多行块写法的手改保护」被判红 ⇒ 判据只认按行形态（假红/守卫反向伤害）—— ' + c32.why);
else ok('C32 影子样本「多行块写法的手改保护」被判绿（不假红）');

const PU_PAIR_UNGUARDED = [
  'pickUnit(e) {',
  '  const u = (e.currentTarget.dataset.unit) || "";',
  '  const sug = units.suggestConvert(u);',
  '  const patch = { purchase_unit: u, unitChipsOpen: false };',
  '  patch.convQty = String(sug);',
  '  if (sug != null && !this.data.convertTouched) {',
  '    patch.convert_factor = String(sug);',
  '  }',
  '  this.setData(patch);',
  '}',
].join('\n');
const c33 = judgeConvertTouched_LEGACY(PU_PAIR_UNGUARDED);
if (c33.ok) bad('C33 影子样本「右侧值未受手改保护」被判绿 ⇒ 手改过的值仍会被建议值冲掉');
else if (!/convQty/.test(c33.why)) bad('C33 虽红但没命中 convQty 分支（证据错位：' + c33.why + '）⇒ 样本要重写');
else ok('C33 影子样本「右侧值未受手改保护」判红且命中 convQty 分支 —— ' + c33.why);

// F21 的反恒真：字面量必然红、派生必然绿（且**不误伤** `convUnitIndex: i` 这个合法写法）
const UI_BARE = [
  '    convUnitIndex: 0,',
  '      convUnitIndex: i,',
  '      patch.convUnitIndex = Math.max(0, units.QTY_UNITS.indexOf(patch.convUnit));',
].join('\n');
const c34 = judgeUnitIndexDerived(UI_BARE);
if (c34.ok) bad('C34 影子样本「convUnitIndex 写死 0」被判绿 ⇒ 展开高亮与格子显示不一致的坑又要回来');
else if (!/字面量/.test(c34.why)) bad('C34 虽红但没命中「字面量」分支（证据错位：' + c34.why + '）⇒ 样本要重写');
else ok('C34 影子样本「convUnitIndex 写死 0」判红且命中字面量分支 —— ' + c34.why);

const UI_GOOD = [
  '    convUnitIndex: Math.max(0, units.QTY_UNITS.indexOf(units.baseWordOf(TERMS.card.matUnitDefault))),',
  '            convUnitIndex: Math.max(0, units.QTY_UNITS.indexOf(cw)),',
  '      convUnitIndex: i,',
  '      patch.convUnitIndex = Math.max(0, units.QTY_UNITS.indexOf(patch.convUnit));',
].join('\n');
const c35 = judgeUnitIndexDerived(UI_GOOD);
if (!c35.ok) bad('C35 影子样本「派生索引 + 合法的 convUnitIndex: i」被判红 ⇒ 判据过严（假红）—— ' + c35.why);
else ok('C35 影子样本「派生索引 + 合法的 convUnitIndex: i」判绿（不误伤事件索引）');

// F22 的反恒真：池里缺整包口径的词 ⇒ 必红（且点名缺哪个字）
const c36 = judgePackUnits(['斤', '千克', '克', '个', '箱']);
if (c36.ok) bad('C36 影子样本「池里没有『件』」被判绿 ⇒ 整包采买在 chips 上无处落的坑抓不到');
else if (!/件/.test(c36.why)) bad('C36 虽红但没点名缺「件」（证据错位：' + c36.why + '）⇒ 样本要重写');
else ok('C36 影子样本「池里没有『件』」判红且点名 —— ' + c36.why);

const c37 = judgePackUnits(['斤', '千克', '公斤', '克', '个', '箱', '桶', '件']);
if (!c37.ok) bad('C37 影子样本「整包口径齐备」被判红 ⇒ 判据过严（假红）—— ' + c37.why);
else ok('C37 影子样本「整包口径齐备」判绿（不假红）');

console.log('');
// U 组（R792 · 真机报的 P0）：老板把「1件=10000个」改成「1件=250克」，保存后又变回「个」
// 根因三条：① 库里没有 base_unit 字段，老板选的"克"无处可存；
//          ② 回填用 baseWordOf(采购单位) 硬推 ⇒ "件"永远变"个"；
//          ③ 成本卡判跨族也只看采购单位 ⇒ 改完仍报"单位不符"。
{
  const SAVE_V = fs.readFileSync(path.join(ROOT, 'cloudfunctions/saveMaterial/validate.js'), 'utf8');
  const SAVE_I = fs.readFileSync(path.join(ROOT, 'cloudfunctions/saveMaterial/index.js'), 'utf8');
  const MAT_E = fs.readFileSync(path.join(ROOT, 'subpkg/biz/material/edit.js'), 'utf8');
  const CARD_E = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');

  ok('U-① saveMaterial 校验层透传 base_unit（缺省空串 = 老数据兼容）',
    SAVE_V.indexOf('base_unit:') >= 0 && SAVE_V.indexOf('m.base_unit') >= 0);
  ok('U-② saveMaterial 两个分支都落库 base_unit（编辑 update / 新增 insert）—— 只补一处会「测着绿、新增还是丢」',
    (SAVE_I.match(/base_unit: m\.base_unit/g) || []).length >= 2,
    '出现 ' + (SAVE_I.match(/base_unit: m\.base_unit/g) || []).length + ' 次');
  ok('U-③ 原料页提交带 base_unit（老板选的那个单位）',
    MAT_E.indexOf('base_unit: units.baseWordOf(String(this.data.convUnit') >= 0);
  ok('U-④ 原料页回填优先 base_unit，老数据回落 baseWordOf（兼容，不改历史显示）',
    MAT_E.indexOf('m.entry_qty > 0') >= 0 && MAT_E.indexOf('m.entry_unit ||') >= 0);
  ok('U-⑤ 🔴 成本卡判跨族用基准单位（不是采购单位）—— 否则改完照样误报「单位不符」',
    CARD_E.indexOf('const base = m.base_unit ||') >= 0 && CARD_E.indexOf('isCrossFamily(base, qu)') >= 0);
}


// U-⑥（R793 自测抓出）写侧存了、读侧白名单没跟上 ⇒ 前端永远拿不到 base_unit
ok('U-⑥ 🔴 getMaterial 出参必须透传 base_unit（写侧改了必须同步改读侧）',
  fs.readFileSync(path.join(ROOT, 'cloudfunctions/getMaterial/service.js'), 'utf8').indexOf('base_unit: doc.base_unit') >= 0);

// U-⑦ / U-⑧（R794 · 真机截图）：数据对了，但**提示的单位词**还按采购单位写
//   现场：采购单位「件」、换算填「20 斤」⇒ 实际 10000 克；页面两处都写「1 件 = 10000 个」，
//   老板以为按个算。数值没错（净料成本 ¥0.0200/克 是对的），错的是那个「个」字。
{
  const MAT_E2 = fs.readFileSync(path.join(ROOT, 'subpkg/biz/material/edit.js'), 'utf8');
  const MAT_I2 = fs.readFileSync(path.join(ROOT, 'subpkg/biz/material/index.js'), 'utf8');
  ok('U-⑦ 原料编辑页提示的结果单位跟着「换算那栏选的单位」走（不是采购单位的基准词）',
    MAT_E2.indexOf('const w = units.baseWordOf(cu)') >= 0
    && MAT_E2.indexOf('TERMS.card.matConvertHintOf(u, f, w)') >= 0);
  ok('U-⑧ 原料列表 spec_line 用落库的 base_unit，老数据回落采购单位',
    MAT_I2.indexOf('units.baseWordOf(m.base_unit || m.purchase_unit') >= 0);
}

// U-⑨~⑪（R798）：原始录入留痕（老板填的「20 斤」）必须存得下、读得出、显示得出来
{
  const SV = fs.readFileSync(path.join(ROOT, 'cloudfunctions/saveMaterial/validate.js'), 'utf8');
  const SI = fs.readFileSync(path.join(ROOT, 'cloudfunctions/saveMaterial/index.js'), 'utf8');
  const GM = fs.readFileSync(path.join(ROOT, 'cloudfunctions/getMaterial/service.js'), 'utf8');
  const ME = fs.readFileSync(path.join(ROOT, 'subpkg/biz/material/edit.js'), 'utf8');
  const MI = fs.readFileSync(path.join(ROOT, 'subpkg/biz/material/index.js'), 'utf8');
  ok('U-⑨ 🔴 原始录入 entry_qty/entry_unit 两个写库分支都要落（遗漏一处＝改原料后留痕丢失）',
    (SI.match(/entry_qty: m\.entry_qty/g) || []).length >= 2 && SV.indexOf('entry_unit:') >= 0);
  ok('U-⑩ getMaterial 出参透传原始录入（存了读不出＝白存）',
    GM.indexOf('entry_qty: doc.entry_qty') >= 0 && GM.indexOf("entry_unit: doc.entry_unit") >= 0);
  // 🔴 R896bb（李老师真机反馈「这好乱」）：U-⑪ 原判据要求列表**必须**拼 `matEntrySuffix`
  //   渲染成「（= 20 斤，折 10000 克）」。真机实测这句话三宗罪：
  //     ① 与前半句「1 斤 = 500 克」重复 ② 「折 X 克」写死克 ⇒ 毫升被说成克
  //     ③ entry_qty(基准单位数量) 拼 entry_unit(老板选的单位) ⇒ 把 500 克说成「500 斤」
  //   ⇒ 列表侧**不再渲染**那个括号；"原始录入要留痕"由 U-⑨/U-⑩（写库 + 出参透传）+ 编辑页承担，
  //     列表侧只负责说清「1 采购单位 = N 基准单位」这一件事。
  //   仍然守住的：提交必须带原始录入（否则留痕从源头就丢了）+ 列表换算行必须用基准单位词。
  // 🔴 R896gg：entry 必须取独立留痕字段，不能取当前输入框（切单位会覆盖）
  ok('U-⑪ 原料页提交**原始留痕字段**、列表换算行用基准单位词（不再拼「折 X 克」括号）',
    ME.indexOf('entry_qty: Number(this.data.enteredQty)') >= 0
      && ME.indexOf('entry_unit: String(this.data.enteredUnit') >= 0
      && MI.indexOf('matEntrySuffix(') < 0
      && /baseWordOf\(m\.base_unit/.test(MI));
}

// U-⑫（R798 · 用户报的误报）：成本卡页取原料必须带 base_unit
// 真实现场：原料「1件=20斤」配「斤」用量，页面却报「按个采购、按斤用」——
//   根因是 card/edit.js 投影漏了 base_unit，unitWarnOf 回落 baseWordOf(件)=个，误判跨族。
ok('U-⑫ 🔴 成本卡页原料投影必须带 base_unit（漏了就把「件」误读成「个」、误报单位不符）',
  fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8').indexOf('base_unit: m.base_unit') >= 0);

// W 组（R800）：出成率（原料层）与制作损耗率（成本卡层）是**两个阶段**，不是重复扣
//   实测：青菜 ¥5/斤、出成 80% ⇒ 净料 0.0125元/克；100克=125分；再扣 2% 制作损耗 ⇒ 128分。
//   若误把两层当一回事（比如卡层也填 80%），成本会被放大 5 倍。
{
  const SUP = fs.readFileSync(path.join(ROOT, 'cloudfunctions/saveMaterial/service.js'), 'utf8');
  const CARD = fs.readFileSync(path.join(ROOT, 'cloudfunctions/saveCostCard/service.js'), 'utf8');
  const T = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS.card;
  ok('W-① 原料层净料成本按出成率折算（毛料→净料），只算一次',
    /convertFactor[\s\S]{0,200}yieldRate|yieldRate[\s\S]{0,200}convertFactor/.test(SUP));
  ok('W-② 成本卡层按制作损耗率放大（净料→成品），是另一阶段',
    /1\s*-\s*lossPct\s*\/\s*100/.test(CARD));
  // 🔴 R803：第三层界面已删除（R802），W-③ 从"讲清两层区别"改为"确认界面不再有第三层"
  ok('W-③ 界面已无第三层损耗率文案与输入口（老板不再困惑）',
    !T.lossExplain2 && !T.lossRate
    && fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.wxml'), 'utf8').indexOf('bindinput="onLoss"') < 0);
}

console.log('===== 单位池 / 计量族 / 单价单位守卫结果：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
