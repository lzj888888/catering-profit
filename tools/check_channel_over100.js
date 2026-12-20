#!/usr/bin/env node
// tools/check_channel_over100.js —— R944（2026-12-20 · 三司终裁）：职责改写为「渠道抽成卡已下线 · 防回流」
//
// 背景（R944 终裁 B 案）：
//   本守卫原守的是「④ 渠道抽成」卡（外卖/团购 7 个输入加权 → var_items 三项，占比合计 >100% 必须提示）。
//   三司会诊裁定：全站统一「全店实际到手毛利率」（食材/打包/平台抽成/折扣都已在毛利率里扣完）⇒
//   **④ 渠道抽成整卡删除、口径二选一删除**，index 页不再 push takeawayComm / grouponComm / cardFee。
//   原行为判据的对象已不存在（留着 = 守一个不该存在的东西），故改写为「防回流」：
//     A 面：页面/脚本不得再出现渠道卡与三项 push（回流即判红）
//     B 面：utils/channelRule.js 纯函数仍可用（M3/外卖/团购其它页继续用），并带负样本自证（判据不恒真）
//
// 运行：node tools/check_channel_over100.js   （由 verify_all.js 的 [channel-over100] 套件调用）
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const read = (rel, dflt) => { try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return dflt || ''; } };

let pass = 0; let fail = 0;
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('✅ ' + name + (detail ? ' —— ' + detail : '')); return true; }
  fail++; console.log('❌ ' + name + (detail ? '：' + detail : ''));
  return false;
}

function stripJsComments(src) {
  const s = String(src == null ? '' : src);
  let out = ''; let i = 0;
  while (i < s.length) {
    const c = s.charAt(i); const c2 = i + 1 < s.length ? s.charAt(i + 1) : '';
    if (c === '/' && c2 === '/') { while (i < s.length && s.charAt(i) !== '\n') i++; continue; }
    if (c === '/' && c2 === '*') { i += 2; while (i < s.length && !(s.charAt(i) === '*' && s.charAt(i + 1) === '/')) i++; i += 2; continue; }
    if (c === '"' || c === "'" || c === '`') {
      const q = c; out += c; i++;
      while (i < s.length) { const ch = s.charAt(i); out += ch; i++; if (ch === '\\') { if (i < s.length) { out += s.charAt(i); i++; } continue; } if (ch === q) break; }
      continue;
    }
    out += c; i++;
  }
  return out;
}

const wxmlRaw = read('subpkg/tools/sandbox/index.wxml');
const wxml = wxmlRaw.replace(/<!--[\s\S]*?-->/g, '');
const jsRaw = read('subpkg/tools/sandbox/index.js');
const js = stripJsComments(jsRaw);
const tA = read('miniprogram/i18n/terms.js');
const tB = read('specs/dev-specs/i18n/terms.js');

const wxmlHasChannel = /secDeduct|onToggleChannel|onChannelInput|channel\.on|channelNote/.test(wxml);
ok('A-① index.wxml 无渠道抽成卡（secDeduct / onToggleChannel / onChannelInput / channel.on 均不存在）',
  !wxmlHasChannel, wxmlHasChannel ? '命中渠道卡残留' : '已删除');

const wxmlHasScope = /mscope|marginScopeLabel|onMarginScope/.test(wxml);
ok('A-② index.wxml 无「只算菜品／已扣平台抽成」二选一（mscope / marginScopeLabel 均不存在）',
  !wxmlHasScope, wxmlHasScope ? '命中二选一残留' : '已删除');

const jsHasFuncs = /recomputeChannel\s*\(|onToggleChannel\b|onChannelInput\b|onMarginScope\b/.test(js);
ok('A-③ index.js 无 recomputeChannel / onToggleChannel / onChannelInput / onMarginScope',
  !jsHasFuncs, jsHasFuncs ? '函数仍残留' : '已删除');

const jsPushComm = /addComm\('takeawayComm'|key:\s*'(takeawayComm|grouponComm|cardFee)'/.test(js);
ok('A-④ index.js 不再 push takeawayComm / grouponComm / cardFee（不再单独扣抽成）',
  !jsPushComm, jsPushComm ? '仍在 push 渠道三项' : '未 push');

// 负样本自证：把去过的文本塞回 sample，同一判据必须能检出（判据不是恒绿）
const sampleBad = '<view class="card2"><view class="sec">{{t.secDeduct}}</view><switch bindchange="onToggleChannel" /></view>';
ok('A-⑤ 负样本自证：合成样本含 secDeduct/onToggleChannel 时，判据会判红（非恒绿）',
  /secDeduct|onToggleChannel|onChannelInput|channel\.on|channelNote/.test(sampleBad));

const md5 = (s) => crypto.createHash('md5').update(s, 'utf8').digest('hex');
ok('B-① terms 双副本一致（K11）', !!tA && md5(tA) === md5(tB), md5(tA) === md5(tB) ? 'md5 相等' : 'md5 不一致');

let rule = null;
try { rule = require(path.join(ROOT, 'utils', 'channelRule.js')); } catch (e) { rule = null; }
ok('B-② utils/channelRule.js 仍可加载且 isChannelRatioOver100 行为正确（其它页继续用）',
  !!rule && typeof rule.isChannelRatioOver100 === 'function'
    && rule.isChannelRatioOver100(60, 60) === true
    && rule.isChannelRatioOver100(50, 50) === false
    && rule.isChannelRatioOver100(30, 20) === false);

console.log('\n===== R944 渠道抽成卡下线守卫（原 channel-over100）：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail ? 1 : 0);
