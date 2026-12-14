// cloudfunctions/common/dishCardIndex.js
// 菜品名 → 成本卡号 索引**单源**（R917）。
//
// 为什么需要这个文件（本仓第二次遇到同类病）：
//   · 读侧 `getDishReview/service.js` 自 R913q 起在建索引时**读 `c.aliases`**，
//     而写侧 `importSalesBill` 的 `checkCardMatch`（导入预览卡「几行没卡」那段）
//     自己内联了一份「只读 `c.name`」的实现
//     ⇒ **同一份数据、两个界面对同一句话说法不一致**：预览说「3 行没卡」，分析页却算得出来。
//   · 这正是 dishKey.js 头注警告过的形态：同逻辑函数两份内联、环上零守卫 ⇒ 静默分叉。
//
// 🔴 口径（与 dishKey.js 一致，不许在这里另立一套）：
//   · 归一用 `dishKey.normalizeDishName`（trim + NFKC，**保留括号与规格**）
//   · 别名来源是成本卡文档的 `aliases` 字段，库内**两种形态都可能存在**：
//       - JSON 字符串 `'["本店红烧肉"]'`（历史/saveMaterial 契约形态）
//       - 真正的数组 `['本店红烧肉']`（新写侧的形态）
//     两种都要容错吃下 —— 只认一种，另一种就是「填了但永不生效」。
//   · 重名（两卡归一后同名，或卡名与别名撞车）**先到先得 + 记入 dupNames**，
//     ❗绝不后来覆盖先来 —— 覆盖的后果是销量静默算到错的那道菜上（不报错、数还像对的）。
//
// ⚠️ 本文件是纯函数层：不得 require 任何外部包、不碰 db、不碰 wx-server-sdk。
//    它要被「纯计算层 service.js」与「云函数 index.js」同时直接 require。
'use strict';

const { normalizeDishName } = require('./cx_dishKey');

/**
 * 解析成本卡的 aliases 字段（容错三种输入）。
 * @param {*} raw 字符串 / 数组 / 空
 * @returns {string[]} 归一后的别名列表（已去空、去重，且**排除与卡名本身相同**的项）
 */
function parseAliases(raw, selfName) {
  let arr = [];
  if (Array.isArray(raw)) arr = raw;
  else if (typeof raw === 'string' && raw.trim()) {
    try {
      const p = JSON.parse(raw);
      if (Array.isArray(p)) arr = p;
    } catch (e) {
      // 不是合法 JSON：可能是老板手填的「红烧肉,本店红烧肉」这种逗号串
      //   —— 容忍它比丢掉好（丢掉 = 填了等于没填，且无任何提示）
      arr = raw.split(/[,，;；、]/);
    }
  }
  const self = normalizeDishName(selfName);
  const out = [];
  const seen = new Set();
  for (const a of arr) {
    const nm = normalizeDishName(a);
    if (!nm) continue;
    if (nm === self) continue;     // 别名等于卡名 = 冗余，不当作第二条
    if (seen.has(nm)) continue;
    seen.add(nm);
    out.push(nm);
  }
  return out;
}

/**
 * 建「归一菜名 → card_code」索引。
 *
 * @param {Array} cards 成本卡（可含多版本；本函数自己取每个 card_code 的最新版本）
 * @param {{normalizeDishName?:Function}} [deps] 归一函数注入（默认用单源）
 * @returns {{nameToCode:Map<string,string>, latestByCode:Map<string,Object>, dupNames:Array<Object>, aliasCount:number}}
 *   dupNames: [{ name, keep_code, keep_name, conflict_code, conflict_name, kind }]
 *     kind = 'name'（两卡主名撞车）/ 'alias'（别名撞上了别人）/ 'alias-vs-name'
 */
function buildDishCardIndex(cards, deps) {
  const norm = (deps && deps.normalizeDishName) || normalizeDishName;

  // ===== 1. 各 card_code 取最新版本（version 最大者）=====
  const latestByCode = new Map();
  for (const c of (cards || [])) {
    const cc = c && c.card_code;
    if (!cc) continue;
    const cur = latestByCode.get(cc);
    if (!cur || (Number(c.version) || 0) > (Number(cur.version) || 0)) latestByCode.set(cc, c);
  }

  // ===== 2. 注册名称（先到先得）=====
  const nameToCode = new Map();
  const dupNames = [];
  let aliasCount = 0;
  // 🔴 R921（三司会诊两家共同要求）：**多候选索引**。
  //   原 `nameToCode` 只留先到的那一张（先到先得），冲突只记进 dupNames。
  //   问题：老板看到「有 3 组重名」却不知道**是哪几张卡**，也无法确认该用哪张
  //   ⇒ 只能改菜名（重、且可能不想改）。会诊两家都要「点名确认」。
  //   ⇒ 另建 `candidatesByKey`：同一个归一菜名 → **所有**能匹配上的 card_code（含别名命中）。
  //   ⚠️ 不动 `nameToCode` 的语义（先到先得）：读侧算毛利仍走它，改了会动存量数据结果。
  const candidatesByKey = new Map();
  const addCand = (nm, cc) => {
    const arr = candidatesByKey.get(nm) || [];
    if (arr.indexOf(cc) < 0) arr.push(cc);
    candidatesByKey.set(nm, arr);
  };

  // 第一轮：所有卡的主名先占位。
  //   🔴 顺序很重要：若先注册别名，一张卡的别名可能抢走另一张卡的**主名**，
  //     而主名的可信度显然高于别名（老板改菜名是主动行为，填别名是补充）。
  for (const [cc, c] of latestByCode) {
    const nm = norm(c.name);
    if (!nm) continue;
    // 🔴 R921：候选必须**在冲突判断之前**登记 —— 否则重名时第二张卡被 `continue` 跳过，
    //   `candidatesByKey` 里永远只有先到那一张，`ambiguous` 恒为 false（本轮首版即此 bug，
    //   真云 3 张同名卡实测只返回 1 个候选，当场抓到）。
    addCand(nm, cc);
    if (nameToCode.has(nm)) {
      const keep = nameToCode.get(nm);
      if (keep !== cc) {
        const kc = latestByCode.get(keep) || {};
        dupNames.push({
          name: nm, kind: 'name',
          keep_code: keep, keep_name: kc.name || nm,
          conflict_code: cc, conflict_name: c.name || nm,
        });
      }
      continue;                        // 先到先得，不覆盖（仅影响 nameToCode，不影响 candidates）
    }
    nameToCode.set(nm, cc);
  }

  // 第二轮：别名。
  for (const [cc, c] of latestByCode) {
    const al = parseAliases(c.aliases, c.name);
    if (!al.length) continue;
    aliasCount += al.length;
    for (const nm of al) {
      // 🔴 R921：别名也要进候选表 —— 不管它是否已被别人占了主名。
      //   否则「A 卡的别名 = B 卡的主名」这种冲突在候选表里看不出来。
      addCand(nm, cc);
      if (nameToCode.has(nm)) {
        const keep = nameToCode.get(nm);
        if (keep !== cc) {
          const kc = latestByCode.get(keep) || {};
          const isMainName = norm(kc.name) === nm;
          dupNames.push({
            name: nm, kind: isMainName ? 'alias-vs-name' : 'alias',
            keep_code: keep, keep_name: kc.name || nm,
            conflict_code: cc, conflict_name: c.name || nm,
          });
        }
        continue;                      // 同上：不覆盖
      }
      nameToCode.set(nm, cc);
    }
  }

  return { nameToCode, candidatesByKey, latestByCode, dupNames, aliasCount };
}

/**
 * 连带确认一个菜名能否匹配到成本卡（导入预览与读侧共用同一句判据）。
 *
 * 🔴 R921（三司会诊两家共同要求「点名确认」）：除 `matched`/`card_code` 外，
 *   再返回 `candidates`（所有能匹配上的卡，含别名命中）与 `ambiguous`（候选 > 1）。
 *   ⚠️ `card_code` 仍是**先到先得**那一张 —— 与改动前逐字一致，不改变存量读侧结果。
 *      `candidates` 只是**多给一份信息**，供预览卡点名让老板确认。
 * @returns {{matched:boolean, card_code:string, candidates:Array<{card_code:string,name:string,card_type:number}>, ambiguous:boolean}}
 */
function matchDishName(idx, dishKey, deps) {
  const norm = (deps && deps.normalizeDishName) || normalizeDishName;
  const nk = norm(dishKey);
  if (!nk) return { matched: false, card_code: '', candidates: [], ambiguous: false };
  const cc = (idx && idx.nameToCode) ? idx.nameToCode.get(nk) : '';
  const codes = (idx && idx.candidatesByKey) ? (idx.candidatesByKey.get(nk) || []) : (cc ? [cc] : []);
  const latestByCode = (idx && idx.latestByCode) || new Map();
  const candidates = codes.map((code) => {
    const c = latestByCode.get(code) || {};
    return { card_code: code, name: c.name || code, card_type: Number(c.card_type) === 3 ? 3 : 1 };
  });
  return {
    matched: !!cc,
    card_code: cc || '',
    candidates,
    ambiguous: candidates.length > 1,
  };
}

module.exports = { buildDishCardIndex, parseAliases, matchDishName };
