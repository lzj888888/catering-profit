// cloudfunctions/common/specDerive.js —— M3.14 组件分类 + M3.15 多规格（派生层**单源**）
//
// 依据：`specs/dev-specs/core/开发规范v1.1_ModuleM3增量_套餐外卖多规格与留存对照.md` §M3.14 / §M3.15。
//
// 🔴 红线（三条，与规范同字）：
//   ① 本文件**不得被内联进任何一份 `service.js`** —— 只此一份 + 由 `tools/sync_common.js`
//      派生的扁平副本（`<func>/cx_specDerive.js`）。**5 份引擎副本一个都不碰。**
//   ② **规格成本不得写入 `total_cost`** —— `total_cost` 永远 = 派生系数全 1 时的值。
//      本文件**不返回**任何要落库的成本；派生只服务「试算 / 展示」。
//   ③ **恒等性由构造成立**：系数全 1 ⇒ 派生结果与入参**逐字节相同**（见 `deriveSpec` 的 `k === 1` 分支）。
//
// 为什么"多规格"唯一允许的实现形式是**入参变换**：
//   半份菜的**调料不减半**（否则没味）⇒ 半份成本 ≠ 全份成本 × 0.5。
//   行业里"半份定价 = 全份 **65%**"正是"固定成本不减半"的结果。
//   做法 = 按组件类型缩放 `quantity`（+ 按 `aux` 缩放辅料桶），再把结果喂**同一个** `calcCostCard`
//   ⇒ 成本口径零分歧、引擎零改动、不产生额外版本行。

// 组件类型（M3.14）：主料 / 辅料 / 调料 / 半成品 / 耗材包装。
// 🔴 这 5 个**机器键**是本文件的私产；前端 `terms.js::lineKind` 的键集必须与之一致
//   （守卫 `tools/check_spec_derive.js` L5 逐键比对 —— 键名不同 = 缩放静默失效）。
const LINE_KINDS = ['main', 'aux', 'season', 'semi', 'pack'];
const LINE_KIND_DEFAULT = 'main';

// 规格系数**预设**（老板可覆盖；此处数值只是**预填**，不参与任何金额计算）。
//   ⚠️ 系数合法域 = **[0, 1]**（规范 §M3.26 错误表：`INVALID_PARAM` = 「系数非 0~1 的数」）
//     ⇒ **「大份」（>1）在本版规格口径下不可表达**，属已登记的边界（要放大份须先改规范）。
//
// 🔴 R896nt（2026-12-07 李老师定）：**半份 / 小份 下线，'retired' 标记保留表项**。
//   理由（李老师 2026-11-29 原话，terms 里也记着）：「大小份换算不是按几折算的 ——
//   小份的豆腐少放，但葱姜蒜和调料几乎不减（锅底那点油跟着锅走，不跟着份量走）⇒ 单一系数原理上就不准。」
//   ⇒ 既然是**猜**一个 0.5/0.7，给出的数就是错的，留着只会误导定价。
//   ⚠️ 为什么**不删表项**而用 retired（两家裁判一致）：
//     · 存量卡的 `specs_json` 里存着 coef **快照**，但 `findPreset` / 规格名 / 某些校验仍会查表，
//       删表项会让老卡读侧走到「找不到预设」的分支（各家实现兜底不一，风险大于收益）；
//     · retired 能让读侧显式区分「历史遗留」与「从未存在」，也便于将来做使用统计。
//   ⇒ 写侧必须**拒收** retired（见 saveCostCard/validate.js），读侧**容忍**（老卡不报错）。
//   每100g（per100g）**不动**：它不是猜比例，是 `整份成本 × 100 ÷ 老板填的出餐克重`（精确除法），
//   R547 记录过删掉换算会让「真值 82.35% 算成 11.76%」。
const SPEC_PRESETS = [
  { spec_key: 'half', name: '半份', retired: true, coef: { main: 0.5, aux: 0.7, season: 1, semi: 0.5, pack: 1 } },
  { spec_key: 'small', name: '小份', retired: true, coef: { main: 0.7, aux: 0.85, season: 1, semi: 0.7, pack: 1 } },
  // M3v1.2_B（D21/M3.31）：每 100g 计价（麻辣烫/卤味/凉菜按重量卖）。
  //   🔴 系数组**仍是全 1** —— 它描述的只是「本规格与整份之间**没有按组件类型**的差别」
  //     （不像半份那样"调料不减半"）。**份量换算不写在这里**：100g 成本 = 整份成本 × 100 ÷ 克重，
  //     克重是**老板填的卡数据**（`portion_g`），不是预设定量 ⇒ 换算在 calcBom 里按入参做
  //     （见 `portionOf` / `uniformCoef`）。
  //   🔴 R547（M1）：改前这里只有 `unit_label`，**没有任何换算** ⇒ 售价填「元/100g」而成本按
  //     「整份」算 ⇒ 毛利率被腰斩再腰斩（实测量级：成本 3.00 / 每100g 售价 3.40 / 一份 500g
  //     真值 82.35%，旧实现算出 **11.76%**），且建议价按整份成本反推 ⇒ 老板照它定价必然亏。
  //     `unit_label` 是**展示单位**（页面拼「¥X / 100g」用），依然不参与任何金额计算。
  { spec_key: 'per100g', name: '每100g', coef: { main: 1, aux: 1, season: 1, semi: 1, pack: 1 }, unit_label: '100g' },
];

const MAX_COEF = 1;      // 系数上界（见上：规范定死 0~1）
const MAX_SPECS = 4;     // 单卡规格条数上界（防滥用）
const PER100G_KEY = 'per100g';
const PER100G_UNIT_G = 100;   // 计价单位（克）
const MAX_PORTION_G = 100000; // 一份克重上界（100kg；超过必是填错，如把 250 敲成 2500000）

function findPreset(specKey) {
  const k = String(specKey == null ? '' : specKey).trim();
  return SPEC_PRESETS.find((p) => p.spec_key === k) || null;
}

// R896nt：该规格是否已下线（半份/小份）。写侧据此拒收；读侧据此**容忍**（老卡不报错）。
function isRetiredSpec(specKey) {
  const p = findPreset(specKey);
  return !!(p && p.retired);
}

// R896nt：当前**可用于新建**的规格预设（= 未 retired 的）。前端只渲染这些。
function activeSpecPresets() {
  return SPEC_PRESETS.filter((p) => !p.retired);
}

// 行的组件类型：缺字段 / 非法值一律按 `main` 兜底（**fail-soft**：存量行没有这个字段）。
//   ⚠️ 兜底只作用于**入参派生**，绝不回写存量数据（存量卡只 INSERT 不 UPDATE —— 红线）。
function kindOf(line) {
  const k = line && line.line_kind;
  return LINE_KINDS.indexOf(String(k)) >= 0 ? String(k) : LINE_KIND_DEFAULT;
}

// 取某组件类型在给定系数表里的系数；缺失/非法 ⇒ 1（**不是 0**：漏配一类不该让成本归零）
function coefOf(coef, kind) {
  const v = coef ? coef[String(kind)] : undefined;
  return (typeof v === 'number' && isFinite(v) && v >= 0) ? v : 1;
}

// 系数是否全 1（恒等）—— 只有**确定**全 1 才允许走"原样透传"分支
function isIdentityCoef(coef) {
  return LINE_KINDS.every((k) => coefOf(coef, k) === 1);
}

/**
 * 多规格派生（**唯一**允许的实现形式：入参变换）。
 * @param {Array<{quantity:number, net_unit_cost:number, line_kind?:string}>} lines 明细行
 * @param {number} auxFen 辅料桶（整数分；`aux` 类归此桶）
 * @param {object} coef 系数表 {main,aux,season,semi,pack}（缺失项按 1）
 * @returns {{ lines: Array, auxFen: number }} 可直接喂 `calcCostCard` 的入参
 *
 * 🔴 系数为 1 的那一类**原值透传**（不乘不除不 round）⇒ 「系数全 1 时结果 ≡ 原值」由构造保证，
 *   而不是靠"浮点乘法恰好不产生偏差"这种运气（0.7 × 1000 = 700.0000000000001 是真实存在的毛刺）。
 */
function deriveSpec(lines, auxFen, coef) {
  const src = Array.isArray(lines) ? lines : [];
  const out = src.map((l) => {
    const k = coefOf(coef, kindOf(l));
    const q = Number(l && l.quantity) || 0;
    // k === 1 ⇒ 不碰原值（恒等性的构造性保证）
    const qty = k === 1 ? q : Math.round(q * k * 1e6) / 1e6;
    return Object.assign({}, l, { quantity: qty });
  });
  const auxK = coefOf(coef, 'aux');
  const aux = Number(auxFen) || 0;
  const auxOut = auxK === 1 ? aux : Math.round(aux * auxK);
  return { lines: out, auxFen: auxOut };
}

// 各组件类型的**全 1** 系数表（恒等基准；供试算「原样」与规范化用）
function unitCoef() {
  const c = {};
  for (const k of LINE_KINDS) c[k] = 1;
  return c;
}

// ===== R547（M1）「每100g」份量换算 =====
// 口径：**成本随重量线性变化**（同配方按比例缩），所以 100g 的成本 = 整份成本 × 100 ÷ 一份克重。
//   ⚠️ 这个线性假设对 half/small 那类"调料不减半"的规格**不成立**，所以那条路仍走 `coef`；
//     per100g 是"同一锅料按重量卖"，缩的是**售卖重量**，不是配方结构 ⇒ 线性成立。
//   ⚠️ 克重是**必填**：没填就不给数（fail-closed）。改前的实现是"当整份算"——那是**错数**，不是兜底。
function portionOf(raw) {
  const v = Number(raw);
  if (!isFinite(v) || v <= 0 || v > MAX_PORTION_G) return 0;
  return v;
}

// 均匀系数（五项同值）—— 喂 `deriveSpec` 用，从而**复用同一个引擎**算 100g 的成本/毛利/建议价，
// 不在这里另写一份"毛利公式"（两份口径 = 迟早漂移）。
function uniformCoef(k) {
  const c = {};
  const v = Number(k);
  const kk = (isFinite(v) && v > 0) ? v : 1;
  for (const key of LINE_KINDS) c[key] = kk;
  return c;
}

// per100g 的换算系数：100 ÷ 克重；克重非法 ⇒ 0（调用方据此不发数）
function per100gFactor(raw) {
  const g = portionOf(raw);
  return g > 0 ? PER100G_UNIT_G / g : 0;
}

/**
 * 清洗一份系数表：只保留已知组件键、数值域 [0, MAX_COEF]。
 * @returns {{ok:boolean, value?:object, why?:string}}
 */
function sanitizeCoef(raw) {
  if (raw == null) return { ok: true, value: unitCoef() };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, why: '规格系数 coef 必须是对象' };
  const out = unitCoef();
  for (const k of Object.keys(raw)) {
    if (LINE_KINDS.indexOf(k) < 0) continue;          // 未知键**丢弃**（不报错：向前兼容）
    const v = raw[k];
    if (typeof v !== 'number' || !isFinite(v) || v < 0 || v > MAX_COEF) {
      return { ok: false, why: `规格系数 ${k} 必须是 0~${MAX_COEF} 之间的数（当前：${JSON.stringify(v)}）` };
    }
    out[k] = v;
  }
  return { ok: true, value: out };
}

/**
 * 清洗 `specs_json`（落库前）。接受「数组」或「JSON 字符串」（库里是 TEXT）。
 * 系数与可读名缺省从 `SPEC_PRESETS` 补（单源）；**快照**落库（与成本卡快照哲学一致）。
 * @returns {{error:string|null, value:Array}}
 */
/**
 * 清洗规格数组。
 * @param {*} raw 入参（数组 / JSON 串 / 空）
 * @param {{rejectRetired?: boolean}} [opts]
 *   `rejectRetired: true` ⇒ **写侧**：遇到已下线规格（half/small）直接报错（不许再新建）；
 *   不传 ⇒ **读侧**：容忍历史数据（老卡照样读得出，不因下线而打不开）。
 *   🔴 R896nt：读/写必须分开（两家裁判共同要求）——若读侧也拒收，老卡打开会报错/丢规格；
 *   若写侧也容忍，等于没下线（旧客户端仍能提交）。
 * @returns {{error: string|null, value?: Array}}
 */
function sanitizeSpecs(raw, opts) {
  const rejectRetired = !!(opts && opts.rejectRetired);
  if (raw == null || raw === '') return { error: null, value: [] };
  let arr = raw;
  if (typeof raw === 'string') {
    try { arr = JSON.parse(raw); } catch (e) { return { error: '规格 specs 必须是 JSON 数组' }; }
  }
  if (!Array.isArray(arr)) return { error: '规格 specs 必须是数组' };
  if (arr.length > MAX_SPECS) return { error: `规格条数不得超过 ${MAX_SPECS} 条` };
  const seen = new Set();
  const out = [];
  for (const s of arr) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return { error: '规格条目必须是对象' };
    const key = String(s.spec_key == null ? '' : s.spec_key).trim();
    // R896nt：写侧拒收已下线规格。文案说清「已下线」而不是「非法」，老板才不会以为填错。
    if (rejectRetired && isRetiredSpec(key)) {
      return { error: `「${findPreset(key).name}」规格已下线，不再支持新建。要按份量定价，请把这张卡复制成独立卡（复制后改用量即可）。` };
    }
    if (!key) return { error: '规格 spec_key 不能为空' };
    if (seen.has(key)) return { error: `规格 spec_key 重复：${key}` };
    seen.add(key);
    const price = Number(s.price_fen == null ? 0 : s.price_fen);
    if (!Number.isInteger(price) || price < 0) return { error: `规格 ${key} 的 price_fen 必须是非负整数分` };
    const preset = findPreset(key);
    const cs = sanitizeCoef(s.coef != null ? s.coef : (preset ? preset.coef : null));
    if (!cs.ok) return { error: `规格 ${key}：${cs.why}` };
    const name = String(s.name == null || s.name === '' ? (preset ? preset.name : key) : s.name).trim() || key;
    // unit_label：展示单位（per100g 预设给 '100g'）；仅展示、不参与金额计算。快照落库。
    const unitLabel = (preset && preset.unit_label) ? preset.unit_label : '';
    // 🔴 R547（M1）：`portion_g` = 「这张卡这一份多少克」，per100g 专属（其它规格一律存 0）。
    //   落库即快照：克重是**算 100g 成本的唯一依据**，跟着版本走（改克重 = 新版本），
    //   与"成本卡快照隔离"的哲学一致 —— 老版本回看时仍按当时的克重算，不会拿今天的值去解释历史。
    //   ⚠️ 缺省不报错（存量卡没有这个字段），但 per100g 没填克重时 calcBom **不给数**（见 index.js）。
    let portionG = 0;
    if (key === PER100G_KEY && s.portion_g != null && s.portion_g !== '') {
      const pg = Number(s.portion_g);
      if (!isFinite(pg) || pg <= 0) return { error: `规格 ${key} 的份量克重必须大于 0（当前：${JSON.stringify(s.portion_g)}）` };
      if (pg > MAX_PORTION_G) return { error: `规格 ${key} 的份量克重不得超过 ${MAX_PORTION_G} 克（当前：${pg}）` };
      portionG = pg;
    }
    out.push({ spec_key: key, name, coef: cs.value, price_fen: price, unit_label: unitLabel, portion_g: portionG, enabled: s.enabled !== false });
  }
  return { error: null, value: out };
}

// 库里存 TEXT（规范 M3.15：`specs_json` TEXT，默认 '[]'）⇒ 落库/读出两侧都走这对函数
function specsToJson(specs) {
  const cs = sanitizeSpecs(specs);
  return JSON.stringify(cs.error ? [] : cs.value);
}
function specsFromJson(text) {
  const cs = sanitizeSpecs(text);
  return cs.error ? [] : cs.value;
}

module.exports = {
  LINE_KINDS,
  LINE_KIND_DEFAULT,
  SPEC_PRESETS,
  MAX_COEF,
  MAX_SPECS,
  PER100G_KEY,
  PER100G_UNIT_G,
  MAX_PORTION_G,
  findPreset,
  isRetiredSpec,
  activeSpecPresets,
  kindOf,
  coefOf,
  isIdentityCoef,
  unitCoef,
  portionOf,
  uniformCoef,
  per100gFactor,
  deriveSpec,
  sanitizeCoef,
  sanitizeSpecs,
  specsToJson,
  specsFromJson,
};
