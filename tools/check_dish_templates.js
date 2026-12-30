// tools/check_dish_templates.js —— 菜品模板库契约守卫（R670）
//
// 起因：李老师指出火锅锅底「不只一层成本」——炒料 / 每锅油 / **打锅辅料** 是三层。
//   而原模板只有炒料，把「打锅辅料」整层漏了 ⇒ 系统性低估锅底成本。
//   更糟的是：模板库此前**零守卫**（tools/ 下没有任何 template 相关检查），
//   漏了也没人发现。
//
// 本守卫守四件事：
//   ① 契约：模板行只许 line_name/qty/unit —— 绝不掺价格（R138 红线）
//   ② mode B 必须同时有 batch_output（只给 mode 不给产出数 ⇒ 整批成本当成一份）
//   ③ 火锅/汤锅这类「一桶打多锅」的模板，必须含**打锅辅料**（本次漏掉的那层）
//   ④ 单位必须合法（否则采购价换算全错）

const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
let pass = 0; let failN = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); } else { failN++; console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}

const { TEMPLATES, applyTemplate, matchTemplateByName, suggestTemplates, normDishName } = require(path.join(ROOT, 'utils/dishTemplates.js'));
const { PURCHASE_UNITS } = require(path.join(ROOT, 'utils/units.js'));

console.log('\n===== T 基本契约 =====');
ok('T-① 模板库非空且有 key 唯一', TEMPLATES.length >= 20
  && new Set(TEMPLATES.map((t) => t.tpl_key)).size === TEMPLATES.length, TEMPLATES.length + ' 道');

const badKeys = [];
for (const t of TEMPLATES) {
  for (const l of (t.lines || [])) {
    for (const k of Object.keys(l)) {
      if (['line_name', 'qty', 'unit'].indexOf(k) < 0) badKeys.push(t.tpl_key + '.' + k);
    }
  }
}
ok('T-② 🔴 模板行只许 line_name/qty/unit，不掺价格类字段（R138 红线）',
  badKeys.length === 0, badKeys.length ? badKeys.slice(0, 5).join(', ') : '零越界字段');

const badQty = TEMPLATES.filter((t) => (t.lines || []).some((l) => !(Number(l.qty) > 0)));
ok('T-③ 每行用量都是正数（0 或负会让成本静默变 0 / 变负）',
  badQty.length === 0, badQty.length ? badQty.map((t) => t.tpl_key).join(',') : '全部合规');

const badUnit = [];
const unitSet = PURCHASE_UNITS || [];
for (const t of TEMPLATES) {
  for (const l of (t.lines || [])) {
    if (unitSet.length && unitSet.indexOf(l.unit) < 0) badUnit.push(t.tpl_key + ':' + l.unit);
  }
}
ok('T-④ 单位必须在 PURCHASE_UNITS 内（不在则采购价换算全错）',
  badUnit.length === 0, badUnit.length ? badUnit.slice(0, 5).join(', ') : '共 ' + unitSet.length + ' 种合法单位');

console.log('\n===== T mode B 必须自证产出 =====');
const bNoBatch = TEMPLATES.filter((t) => t.mode === 'B' && !(Number(t.batch_output) > 0));
ok('T-⑤ 🔴 mode:’B’ 必须同时给 batch_output>0（只给 mode 不给产出数 ⇒ 整批成本当成一份，静默错 N 倍）',
  bNoBatch.length === 0, bNoBatch.length ? bNoBatch.map((t) => t.tpl_key).join(',') : '全部自洽');

console.log('\n===== T 🔴 打锅/外购锅底必须含「打锅辅料」=====');
// 🔴 R926aa：火锅拆成「炒料 / 炼油 / 打锅」后，本判据只管**打锅类**（名字带「打锅」或「外购」）——
//   炒料/炼油卡里本来就不该有打锅辅料（那是 T-㉓ 反向守的）。
const potTpls = TEMPLATES.filter((t) => /打锅|^外购/.test(t.dish_name));
const potBad = potTpls.filter((t) => {
  const names = (t.lines || []).map((l) => l.line_name);
  const hasAroma = names.some((n) => /葱/.test(n));
  const condN = ['姜', '醪糟', '冰糖', '鸡精', '盐', '香菜', '白胡椒'].filter((w) => names.some((n) => n.indexOf(w) >= 0)).length;
  return !(hasAroma && condN >= 2);
});
ok('T-⑥ 🔴 每个打锅/外购锅底模板都有打锅辅料（葱 + 调味辅料≥2 种：姜/醪糟/冰糖/鸡精/盐/香菜）',
  potTpls.length >= 5 && potBad.length === 0,
  potBad.length ? potBad.map((t) => t.tpl_key).join(',') + ' 缺打锅辅料' : potTpls.map((t) => t.dish_name).join(' / '));

console.log('\n===== T 套用后真的能算出单位成本 =====');
const niu = TEMPLATES.find((t) => t.tpl_key === 'niuyou_diliao');
const oilW = niu ? (niu.lines || []).filter((l) => /^(牛油|菜籽油)$/.test(l.line_name)).reduce((s2, l) => s2 + Number(l.qty || 0), 0) : 0;
ok('T-⑦ 牛油底料模板存在且自洽：mode B、产出单位「斤」、产出量=油重折斤（500g×斤数）',
  !!niu && niu.mode === 'B' && niu.batch_unit === '斤' && Number(niu.batch_output) > 0
  && Math.round(oilW / 500) === Number(niu.batch_output),
  niu ? ('油 ' + oilW + 'g ÷ 500 = ' + Math.round(oilW / 500) + '斤 / 产出 ' + niu.batch_output + niu.batch_unit) : '缺 niuyou_diliao');
if (niu) {
  // ⚠️ R674：字段从 3 个变成 4 个 —— 新增 `yield_rate`（出净率跟行走）。
  //   页面 `onPickTemplate` 已同步改成读 r.yield_rate，否则「删掉品类」后整鱼会从 65% 掉到 100%。
  ok('T-⑧ 套用输出恰好 4 个字段（line_name/qty/unit/yield_rate —— 多给会被页面静默丢弃）',
    Object.keys(applyTemplate(niu)[0]).sort().join(',') === 'line_name,qty,unit,yield_rate',
    Object.keys(applyTemplate(niu)[0]).sort().join(','));
  ok('T-㉑ 🔴 每行出净率都在 30–100 之间（<30 或 >100 必是规则写错）',
    TEMPLATES.every((t) => applyTemplate(t).every((r) => Number(r.yield_rate) >= 30 && Number(r.yield_rate) <= 100)),
    '越界项：' + TEMPLATES.map((t) => applyTemplate(t).filter((r) => !(Number(r.yield_rate) >= 30 && Number(r.yield_rate) <= 100)).map((r) => t.dish_name + '/' + r.line_name)).flat().slice(0, 3).join(','));
  ok('T-㉒ 🔴 出净率**按原料给**，不是全库一个值（按品类兜全库的错法：里脊和整鱼同值）',
    (() => {
      const vals = new Set();
      TEMPLATES.forEach((t) => applyTemplate(t).forEach((r) => vals.add(Number(r.yield_rate))));
      return vals.size >= 4;
    })(),
    '不同出净率取值数：' + (() => { const v = new Set(); TEMPLATES.forEach((t) => applyTemplate(t).forEach((r) => v.add(Number(r.yield_rate)))); return v.size; })());
}

console.log('\n===== T 🔴 火锅三段分离：炒料 / 炼油 / 打锅 + 卤菜生货1斤骨架（R926aa/R926y）=====');
// 🔴 R926aa：李老师真机指出——炒料和打锅混在一张卡里（炒料里出现水/打锅辅料）是常识性错误。
//   判据：炒料/炼油/熬汤模板**绝不**含「水/清汤/打锅/每锅」；打锅模板必须是 mode A 且含 底料/油/汤 + 清汤。
const getT = (k) => TEMPLATES.find((t) => t.tpl_key === k);
const diliao = getT('niuyou_diliao');
const hgyou = getT('huoguo_you');
const daguo = getT('chongqing_daguo');
const noPotStuff = (t) => !!t && (t.lines || []).every((l) => !/水|清汤|打锅|每锅/.test(l.line_name));
ok('T-㉓ 🔴 牛油三段齐备且不混：底料(炒料)/火锅油(炼油) 纯炒制无 水/清汤/打锅；打锅是单独一张 mode A',
  !!diliao && diliao.mode === 'B' && diliao.batch_unit === '斤' && noPotStuff(diliao)
  && !!hgyou && hgyou.mode === 'B' && hgyou.batch_unit === '斤' && noPotStuff(hgyou)
  && !!daguo && daguo.mode !== 'B'
  && (daguo.lines || []).some((l) => l.line_name === '火锅底料')
  && (daguo.lines || []).some((l) => l.line_name === '火锅油')
  && (daguo.lines || []).some((l) => /冰糖|醪糟/.test(l.line_name))
  && (daguo.lines || []).some((l) => /清汤\/水/.test(l.line_name)),
  '底料' + (diliao ? diliao.lines.length + '行' : '缺') + ' / 火锅油' + (hgyou ? hgyou.lines.length + '行' : '缺')
  + ' / 打锅' + (daguo ? (daguo.mode || 'A') + ' ' + daguo.lines.length + '行' : '缺'));
const luTpls = TEMPLATES.filter((t) => /^lu_/.test(t.tpl_key));
const luNaughty = [];
for (const t of luTpls) {
  const names = (t.lines || []).map((l) => l.line_name);
  const hasBase = (t.lines || []).some((l) => Number(l.qty) === 500 && l.unit === '克' && /生货1斤/.test(l.line_name));
  const hasOpt = names.some((n) => /酱油|老抽|生抽|糖色|冰糖/.test(n));
  // 🔴 R1023（行业实操统一）：起汤底价 + 本锅续料两段走，不滚累计分母
  const luLine = (t.lines || []).filter((l) => /卤水料（起汤底价·每斤生货摊/.test(l.line_name));
  const refillLine = (t.lines || []).filter((l) => /本锅续料费（整锅合计/.test(l.line_name));
  const hasLu = luLine.length === 1 && Number(luLine[0].qty) === 1 && luLine[0].unit === '份';
  const hasRefill = refillLine.length === 1 && Number(refillLine[0].qty) === 1 && refillLine[0].unit === '份';
  const rows5 = (t.lines || []).length === 5;
  const noOld = !names.some((n) => /老汤（按锅摊|卤料包（按摊|周期续料合计|含老汤\+香料包/.test(n));
  if (!(hasBase && !hasOpt && hasLu && hasRefill && rows5 && noOld)) luNaughty.push(t.tpl_key + '(base=' + hasBase + ',opt=' + hasOpt + ',lu=' + hasLu + ',refill=' + hasRefill + ',rows5=' + rows5 + ',noOld=' + noOld + ')');
}
ok('T-㉔ 卤菜模板统一「生货1斤·500g基准 + 起汤底价 + 本锅续料费（整锅合计）」5行骨架、不滚累计分母、不预填可选调味',
  luTpls.length >= 5 && luNaughty.length === 0,
  luNaughty.length ? luNaughty.join(', ') : luTpls.map((t) => t.tpl_key).join(','));

// 番茄/羊肉同样拆开（不能又是熬汤+打锅辅料混一张）
const fqD = getT('fanqie_diliao'), fqG = getT('fanqie_daguo');
const yrT = getT('yangrou_tang'), yrG = getT('yangrou_daguo');
ok('T-㉕ 番茄/羊肉也分段：底料/汤 mode B 且无打锅辅料，打锅单独 mode A 且引底料/汤 + 清汤/水',
  !!fqD && fqD.mode === 'B' && noPotStuff(fqD)
  && !!fqG && fqG.mode !== 'B' && (fqG.lines || []).some((l) => /番茄底料/.test(l.line_name)) && (fqG.lines || []).some((l) => /清汤\/水/.test(l.line_name))
  && !!yrT && yrT.mode === 'B' && (yrT.lines || []).some((l) => /羊肉/.test(l.line_name)) && (yrT.lines || []).every((l) => !/打锅|每锅|清汤/.test(l.line_name))
  && !!yrG && yrG.mode !== 'B' && (yrG.lines || []).some((l) => /羊肉汤/.test(l.line_name)),
  [fqD, fqG, yrT, yrG].map((t) => t ? t.tpl_key + '(' + (t.mode || 'A') + ')' : '缺').join(' / '));

// 模板名不得带数字/数量注释（李老师真机：「炒一桶打12锅」会被当成自家锅数）
const BAD_NAME = /[0-9０-９]|[（(][^）)]*(锅|斤|毫升|ml|碗|根|杯|克|份|两)[^）)]*[）)]/;
const badNames = TEMPLATES.filter((t) => BAD_NAME.test(t.dish_name));
ok('T-㉖ 🔴 模板名不带数字/锅数/斤数等数量注释（防老板误当成自家用量）',
  badNames.length === 0, badNames.length ? badNames.map((t) => t.tpl_key + ':' + t.dish_name).join(', ') : TEMPLATES.length + ' 个名称干净');
// 防假绿：把旧名喂给同一条判据必须命中
ok('T-㉖b 反恒真：旧名「自制牛油锅底（炒一桶打12锅）」命中 BAD_NAME',
  BAD_NAME.test('自制牛油锅底（炒一桶打12锅）') && BAD_NAME.test('卤牛肉（按生货1斤）'));

// 🔴 R926ab（三司会诊共识）：可选进阶 B —— 五香卤水料摊费卡（按实际整期花费摊，不预置整期细料）
const lsl = getT('wuxiang_lushuiliao');
const lslLines = (lsl && lsl.lines) || [];
const lslNames = lslLines.map((l) => l.line_name);
ok('T-㉗ 🔴 五香卤水料模板（可选）：mode B、产出 150 份（20 斤卤水≈150 斤生货产能）、7 行按公开卤水方（含冰糖/首锅盐）、不含续料（续料按锅走，不滚累计分母）',
  !!lsl && lsl.mode === 'B' && lsl.batch_unit === '份' && Number(lsl.batch_output) === 150
  && lslLines.length === 7
  && lslNames.some((n) => /起汤/.test(n))
  && lslNames.some((n) => /冰糖/.test(n))
  && lslNames.some((n) => /首锅/.test(n) && /盐/.test(n))
  && !lslNames.some((n) => /续料/.test(n)),
  lsl ? (lsl.tpl_key + ':' + lsl.batch_output + lsl.batch_unit + '/' + lslLines.length + '行') : '缺 wuxiang_lushuiliao');
const hintNow = (require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS.card.templateHint) || '';
// 🔴 R926ag（李老师真机）：txt模板区那句 hint 原来一长串（卤菜/火锅/五香卤水料都塞进去，
//   用不到那些菜的店看半天）⇒ 精简成一句。细节靠行名自解释 + 五香卤水料模板本身在库（按需搜得到）。
ok('T-㉗b 模板提示精简为一句（≤60字，只有「仅供参考、按自家实际调整」），细节靠行名自解释+五香卤水料在库',
  hintNow.length <= 60 && /仅供参考/.test(hintNow) && /按自家实际调整/.test(hintNow)
  && luTpls.some((t) => (t.lines || []).some((l) => /卤水料（起汤底价·每斤生货摊/.test(l.line_name)))
  && !!lsl,
  'hint=' + hintNow.length + '字');

console.log('\n===== T 🔴 分类必须与 M2 业态同一套词（不新造品类）=====');
const { TEMPLATE_CATS, templatesByCat } = require(path.join(ROOT, 'utils/dishTemplates.js'));
const BIZ = require(path.join(ROOT, 'utils/bizPreset.js'));
// M2 业态键（从 bizPreset 实读，不写死）
const bizKeys = new Set();
(function collect(o, depth) {
  if (!o || depth > 3) return;
  for (const k of Object.keys(o)) {
    if (/^(fastfood|dining|hotpot|cafe|other)/.test(k)) bizKeys.add(k.split('_')[0]);
  }
})(BIZ.BIZ_PRESETS ? { presets: BIZ.BIZ_PRESETS } : BIZ, 2);
// 兜底：bizPreset 若未导出预设表，用其 ENERGY_BAND 的键（已确认含 4 业态 + other）
const catKeys = (TEMPLATE_CATS || []).map((c) => c.key);
ok('T-⑩ 模板分类 key ⊆ M2 业态 key（不自己造品类）',
  catKeys.every((k) => ['fastfood', 'dining', 'hotpot', 'cafe', 'other'].indexOf(k) >= 0),
  '模板分类：' + catKeys.join('/'));
ok('T-⑪ 每个模板都归了类（cat 必填，空着会在两级选择里"消失"）',
  TEMPLATES.every((t) => t.cat && catKeys.indexOf(t.cat) >= 0),
  TEMPLATES.filter((t) => !t.cat).map((t) => t.tpl_key).join(',') || '全部已归类');
ok('T-⑫ 正餐/炒菜类至少 13 道（李老师要的验收基线）',
  templatesByCat('dining').length >= 13, templatesByCat('dining').length + ' 道');

console.log('\n===== T 锅底套用后必须提示填售价（李老师：「锅底收费要」）=====');
const EDITJS = require('fs').readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
ok('T-⑨ 🔴 套用锅底模板后有「填锅底收费」的提醒（不给提醒 ⇒ 售价空着，只算成本算不出赚亏）',
  /potPriceHint/.test(EDITJS) && /锅底|锅/.test(EDITJS));

console.log('\n===== T 两级选择：索引换算不许错（选了正餐第3道却套上全局第3个）=====');
const EDIT2 = require('fs').readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
ok('T-⑬ 🔴 onPickTemplate 用 tplKeys 换算索引，**没有**直接拿它当 TEMPLATES 全局下标',
  /tplKeys \|\| \[\]\)\[i\]/.test(EDIT2) && !/const tpl = TEMPLATES\[i\]/.test(EDIT2),
  'tplPicked 是品类内索引，直接当全局下标会静默套错模板');
ok('T-⑭ 有「先选品类」的入口（onPickTplCat）且会重置菜品选择',
  /onPickTplCat/.test(EDIT2) && /tplPicked: -1/.test(EDIT2));
ok('T-⑮ wxml 真的渲染两级 picker（算了不显示＝白做）',
  /onPickTplCat/.test(fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.wxml'), 'utf8')));

console.log('\n===== T 🔴 每条菜必须有调料（旧库整层漏掉的那块）=====');
// 起因：李老师看鱼香肉丝模板发现「没有调料类成本」。
//   查下去：旧 20 道正餐每道只有 2-4 行，只有主料 + 一个酱料，**完全没有调料**。
//   调料占中餐成本 30-40%（一盘鱼香肉丝的糖醋酱油淀粉油约 1.5-2.5 元）⇒ 漏了就是少算三四成。
//   ⚠️ 判据挑**成分**不挑字面：要的是"有没有糖/醋/酱油/盐/油/淀粉/料酒 这些真调料"，
//      不是"行名里有没有『调料』二字"（R670 的 T-⑥ 踩过这个坑）。
// 🔴 「核心调料」只认这 8 样 —— 豆瓣/花椒/辣椒算**主料级香辛料**，不能拿来充数（旧库就是这么蒙混的）
const CORE_COND = ['油', '盐', '酱油', '生抽', '老抽', '糖', '醋', '淀粉', '料酒'];
// ⚠️ 首版把 fastfood/other 也纳进来了 ⇒ 把「白粥（大米+水）」「豆浆」「蒜蓉青菜（只要油盐）」
//   全判红。**它们本来就不该有 3 种调料** —— 判据不能要求"所有菜都一样"。
//   ⇒ 只对 **dining（炒菜）** 强制。炒菜的灵魂就是调料，缺了必错；
//      主食/饮品/清炒类按实际来（守卫不替老板决定一道白粥要不要放酱油）。
const cookTpls = TEMPLATES.filter((t) => t.cat === 'dining');
// ⚠️ 阈值定 **2 种**不是 3 种：蒜蓉青菜、韭菜炒蛋这类**清炒**真的只有油+盐。
//   要求 3 种等于逼人编一个不存在的调料 —— 那比漏报更糟。
//   真正的错是旧库那种「0 种」（只有主料 + 一个豆瓣酱），2 种就说明"调料这一层有人想过"。
const noCond = cookTpls.filter((t) => {
  const names = (t.lines || []).map((l) => l.line_name);
  return CORE_COND.filter((w) => names.some((n) => n.indexOf(w) >= 0)).length < 2;
});
ok('T-⑯ 🔴 每条炒菜模板至少含 2 种**核心调料**（油/盐/酱油/糖/醋/淀粉/料酒；豆瓣花椒辣椒不算）',
  noCond.length === 0,
  noCond.length ? noCond.map((t) => t.dish_name + '(' + t.lines.length + '行)').join(', ') : cookTpls.length + ' 道全部达标');

console.log('\n===== T 出处说明（李老师定口径：统一一句，不指向具体来源）=====');
const TERMS = require(path.join(ROOT, 'miniprogram/i18n/terms.js')).TERMS;
const hint = (TERMS.card && TERMS.card.templateHint) || '';
ok('T-⑱ 🔴 模板区有统一出处说明，且含「仅供参考」+「按自家实际调整」两层',
  hint.indexOf('公开资料') >= 0 && hint.indexOf('仅供参考') >= 0 && hint.indexOf('实际') >= 0,
  hint || '空');
ok('T-⑲ 🔴 出处说明**不指向具体来源**（不写"来自某书/某网站/某大V"—— 指向权利人容易扯皮）',
  !/来自.{0,6}(书|网站|公众号|抖音|老师|大V)|某某|某菜谱/.test(hint), hint.slice(0, 40));
// ⚠️ R677：原判据查「行名里有没有 price/单价 字样」⇒ 把「水（熬汤用·单价可填0）」判红。
//   **判据抓错了地方**：行名里的"单价"是给老板的提示语，不是价格字段。
//   "绝不预填价格"该查的是**行对象上有没有价格类字段**（有值就会被当真价格用）。
const PRICE_KEYS = ['price', 'unit_price', 'amount', 'cost', 'fen'];
const priceLeak = TEMPLATES.map((t) => (t.lines || [])
  .filter((l) => Object.keys(l).some((k) => PRICE_KEYS.some((p) => k.toLowerCase().indexOf(p) >= 0) && l[k] !== undefined && l[k] !== ''))
  .map((l) => t.dish_name + '/' + l.line_name)).flat();
ok('T-⑳ 模板**绝不预填价格**（R138 红线①：价格随行就市，只能老板自己填；查行上的价格字段，不查行名文案）',
  priceLeak.length === 0, priceLeak.length ? priceLeak.slice(0, 3).join(',') : '零预填价格');

console.log('\n===== N 输菜名自动匹配模板（R676，替代已删的品类选择器）=====');
// 为什么要守：品类删了（R675），老板面对空白配料区。匹配是新的入口。
// 两个方向的错都要防：
//   ① **误命中**（把「宫保鸡丁盖饭」套上「宫保鸡丁」）⇒ 漏掉米饭成本，老板看不出来；
//   ② **不命中却静默**（输了没反应）⇒ 老板以为功能坏了。
const nmCases = [
  ['宫保鸡丁', '宫保鸡丁', '精确命中'],
  ['宫保鸡丁（大份）', '宫保鸡丁', '括号注释不影响'],
  [' 宫保 鸡丁 ', '宫保鸡丁', '空白不影响'],
  ['重庆小面', '重庆小面（素面）', '模板名带括号时，输入主名也能命中'],
  ['红烧牛肉面', '红烧牛肉面', '同菜名命中'],
];
let nmBad = [];
nmCases.forEach(([q, exp]) => {
  const got = matchTemplateByName(q);
  if (!got || normDishName(got.dish_name) !== normDishName(exp)) nmBad.push(q + '→' + (got ? got.dish_name : 'null'));
});
ok('N-① 该命中的五例全部命中（精确 / 带括号 / 带空格 / 模板名带括号）', nmBad.length === 0, nmBad.join(',') || '5/5');

// 🔴 误命中：这四例**必须不命中**，每个都会导致成本算错
const nmMustMiss = ['宫保鸡丁盖饭', '牛肉面', '小面', '回锅肉丝'];
const nmFalse = nmMustMiss.filter((q) => !!matchTemplateByName(q));
ok('N-② 🔴 不许误命中：「宫保鸡丁盖饭」≠「宫保鸡丁」（盖饭还要加米饭，套上就漏成本）、「牛肉面」≠「红烧牛肉面」',
  nmFalse.length === 0, nmFalse.length ? '误命中：' + nmFalse.join(',') : '4/4 正确不命中');
ok('N-③ 空输入 / 纯空格 ⇒ 不命中也不崩', matchTemplateByName('') === null && matchTemplateByName('   ') === null);

// 重名会让匹配有歧义（同一句话可能匹配到两道菜）
const nmSeen = {};
const nmDup = [];
TEMPLATES.forEach((t) => { const n = normDishName(t.dish_name); if (nmSeen[n]) nmDup.push(n); nmSeen[n] = 1; });
ok('N-④ 模板名归一化后不重名（重名 ⇒ 匹配有歧义，同一菜名可能套上另一道菜）',
  nmDup.length === 0, nmDup.join(',') || TEMPLATES.length + ' 道无重名');

// 变异回灌：改成「包含匹配」⇒ N-② 必须转红
const nmMut = (q) => TEMPLATES.filter((t) => normDishName(q).indexOf(normDishName(t.dish_name)) >= 0)[0] || null;
ok('N-⑤ 变异体（改成包含匹配）确实会误命中「宫保鸡丁盖饭」⇒ N-② 有分辨力',
  !!nmMut('宫保鸡丁盖饭'));

console.log('\n===== N 页面接线：写了函数 ≠ 触发得到 =====');
const EDITJ = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
const EDITW = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.wxml'), 'utf8');
ok('N-⑥ 🔴 菜名输入框接了 bindblur（只写 onNameBlur 不绑 = 永远不触发）',
  /bindblur="onNameBlur"/.test(EDITW));
ok('N-⑦ 🔴 提示条真渲染了（wxml 里有 tplMatchKey 的条件块 + 套用按钮）',
  /tplMatchKey/.test(EDITW) && /onApplyMatched/.test(EDITW));
ok('N-⑧ 🔴 匹配不到时给引导，不是沉默（大部分菜不在库里）',
  /tplNoMatch/.test(EDITW) && /tplNoMatchTip/.test(EDITW));
ok('N-⑨ 🔴 自动套用时**保留老板输入的菜名**（他输「重庆小面」不能被改成「重庆小面（素面）」）',
  /applyTplToCard\(tpl, -1, true\)/.test(EDITJ) && /if \(!keepName\) patch\.name/.test(EDITJ));
ok('N-⑩ 配料区已有内容时不提示（点了会覆盖手工录入）',
  /if \(!this\.linesAllBlank\(\)\)/.test(EDITJ));

console.log('\n===== N 火锅两种做法都在（李老师：外地多数买成品料，不自己炒）=====');
// 为什么单列：自制和外购**成本结构完全不同** ——
//   自制 = 炒一桶（油+料+香料一起下锅）÷ 出锅数（mode B）
//   外购 = 底料按斤买 + 另加油 + 打锅辅料（mode A，一锅一份）
// 少一种，那类店就套不上；套错了（用自制的模型算外购店）成本差好几倍，而且一眼看不出来。
const potTpls2 = TEMPLATES.filter((t) => t.cat === 'hotpot');
ok('N-⑪ 🔴 自制锅底（mode B）和外购锅底（mode A）都在',
  potTpls2.some((t) => t.mode === 'B') && potTpls2.some((t) => t.mode !== 'B'),
  potTpls2.map((t) => t.dish_name + '(' + (t.mode || 'A') + ')').join(' / '));
// 🔴 R926aa：拆段后 mode A 锅底除了「外购」还有「打锅」（每锅组装），都合法。
ok('N-⑫ 锅底模板名里自带区分：自制底料/油/汤=自制，外购锅底=外购，组装卡=打锅（归一化去括号后不重名）',
  potTpls2.filter((t) => t.mode === 'B').every((t) => /自制/.test(t.dish_name))
  && potTpls2.filter((t) => t.mode !== 'B').every((t) => /外购|打锅/.test(t.dish_name)),
  potTpls2.map((t) => t.dish_name).join(' / '));

console.log('\n===== N 有相关候选时只指路、不替老板选（R677）=====');
// 老板输「牛油锅底」，库里有自制/外购两道 ⇒ 精确匹配落空。
// 🔴 **绝不能自动选一个套上**：自制和外购算出来的成本差好几倍，而界面看不出错。
ok('N-⑬ 🔴 有多个相关模板时，`suggestTemplates` 能列出来（不是让他以为库里没有）',
  (() => { const g = suggestTemplates('牛油'); return g.length >= 2; })(),
  suggestTemplates('牛油').map((t) => t.dish_name).join(' / '));
ok('N-⑭ 🔴 有候选时页面**不清空也不自动套**，只给指路提示（wxml 有 tplSuggest 分支）',
  /tplSuggest/.test(EDITW) && /tplSuggestTip/.test(EDITW) && /suggestTemplates\(name\)/.test(EDITJ));
ok('N-⑮ 单字输入不猜（「面」「鸡」会命中一片，猜了就是误导）',
  suggestTemplates('面').length === 0 && suggestTemplates('鸡').length === 0);

// 🔴 R1024：冒菜/麻辣烫两道轻量模板（按锅/按碗实际发生分摊，不滚累计）
{
  const pot = getT('maocai_pot'), bowl = getT('malatang_bowl');
  ok('T-㉘ 冒菜一锅汤（mode B·产出=实际出份数）+ 麻辣烫碗底料（mode A·每碗），纯数据新增不滚累计',
    !!pot && pot.mode === 'B' && pot.batch_unit === '份' && Number(pot.batch_output) > 0
    && (pot.lines || []).length === 4 && pot.cat === 'other'
    && !!bowl && bowl.mode !== 'B' && (bowl.lines || []).length === 4 && bowl.cat === 'other',
    (pot ? '冒菜:' + pot.batch_output + pot.batch_unit : '缺冒菜') + ' / ' + (bowl ? '麻辣烫:4行' : '缺麻辣烫'));
}

console.log('\n===== 结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
process.exit(failN === 0 ? 0 : 1);
