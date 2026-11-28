// R786 交叉审计 · 探针2（v2）：两条写入路径的明细行字段集对照
//
// v1 版解析器有 bug（把对象字面量里的行内注释当成代码 ⇒ 漏掉 brand_spec / line_kind）。
// v2 先剥注释再解析，并断言抽取结果里必须出现已知两键，否则报「解析器自身坏了」——
//   免得一个坏解析器给出「字段集一致」的假绿（这正是本仓最忌讳的守卫空转）。
//
// 跑法：node review/evidence/r786_costcard_audit/probe_fields.js
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// 剥掉 // 与 /* */ 注释（字符串内的 // 不动）
function stripComments(src) {
  let out = '', s = null;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i], nx = src[i + 1];
    if (s) { out += ch; if (ch === '\\') { out += src[i + 1]; i++; continue; } if (ch === s) s = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { s = ch; out += ch; continue; }
    if (ch === '/' && nx === '/') { while (i < src.length && src[i] !== '\n') i++; out += '\n'; continue; }
    if (ch === '/' && nx === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++; i++; continue; }
    out += ch;
  }
  return out;
}

// 取 marker 之后第一个 { 的**顶层键**
function keysOfBlock(rawSrc, marker) {
  const src = stripComments(rawSrc);
  const i = src.indexOf(marker);
  if (i < 0) return { error: 'marker not found: ' + marker };
  let p = src.indexOf('{', i);
  let depth = 0, end = -1, s = null;
  for (let q = p; q < src.length; q++) {
    const ch = src[q];
    if (s) { if (ch === '\\') { q++; continue; } if (ch === s) s = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { s = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) { end = q; break; } }
  }
  const body = src.slice(p + 1, end);
  const keys = [];
  let d = 0, str = null, token = '';
  for (let q = 0; q < body.length; q++) {
    const ch = body[q];
    if (str) { if (ch === '\\') { q++; continue; } if (ch === str) str = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { str = ch; continue; }
    if (ch === '{' || ch === '(' || ch === '[') { d++; continue; }
    if (ch === '}' || ch === ')' || ch === ']') { d--; continue; }
    if (d > 0) continue;
    if (ch === ':') { const k = token.trim(); if (/^[A-Za-z_$][\w$]*$/.test(k)) keys.push(k); token = ''; continue; }
    if (ch === ',') { token = ''; continue; }
    token += ch;
  }
  return { keys };
}

const SAVE = read('cloudfunctions/saveCostCard/index.js');
const SYNC = read('cloudfunctions/syncCostCard/index.js');
const GETS = read('cloudfunctions/getCostCard/service.js');

const out = {};
out.manual_save = keysOfBlock(SAVE, 'manualLines.push({');
out.manual_sync = keysOfBlock(SYNC, 'const manualLines = existingLines.filter((l) => l.input_type === 2).map((l) => ({');
out.insert_save = keysOfBlock(SAVE, "await da.insert('shop_cost_card_line', {");
out.insert_sync = keysOfBlock(SYNC, "await da.insert('shop_cost_card_line', {");
out.projection = keysOfBlock(GETS, 'function lineToOutput(doc) {');

// 解析器自检：这两个键一定在，否则说明抽取坏了（不许假绿）
out._parser_sanity = {
  manual_save_has_line_kind: out.manual_save.keys.includes('line_kind'),
  manual_save_has_brand_spec: out.manual_save.keys.includes('brand_spec'),
  projection_has_price_unit: out.projection.keys.includes('price_unit'),
};

const diff = (a, b) => a.filter((x) => b.indexOf(x) < 0);
out.diff = {
  manual_save_only: diff(out.manual_save.keys, out.manual_sync.keys),
  insert_save_only: diff(out.insert_save.keys, out.insert_sync.keys),
  insert_sync_only: diff(out.insert_sync.keys, out.insert_save.keys),
};
console.log(JSON.stringify(out, null, 2));
