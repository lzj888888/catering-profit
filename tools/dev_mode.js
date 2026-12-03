#!/usr/bin/env node
/**
 * tools/dev_mode.js —— DEV 调试模式一键核验 / 确保（触发语：「我要调试小程序」）
 *
 * 解决什么：双账号后 dev/prod 两套身份容易混。本脚本把「调试 = DEV + A 号」的判据
 *   做成可复现的机器检查：读 6 项单源，输出逐项结论；--ensure 时只允许把 env.js 的
 *   ACTIVE_ENV 精确改回 'dev'，appid / 环境 ID / git 分支不符一律拒绝自动改（人工面）。
 *
 * 纪律：
 *   - 默认只读，不改任何文件。
 *   - --ensure 只改 ACTIVE_ENV 一行（命中必须 = 1），改前整文件备份，改后跑环境守卫。
 *   - 绝不碰 main / tag / B 号 / prod 部署 / 提审 —— 那是上线面，须李老师明确授权。
 *
 * 用法：
 *   node tools/dev_mode.js             # 只读核验
 *   node tools/dev_mode.js --ensure    # 仅把 ACTIVE_ENV 确保为 dev
 */

'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const EXPECT = {
  appid: 'wx33c110dc57a9c8dc',        // A 号「餐饮店算」
  devEnv: 'cloud1-d4gphpoxy337f2a25', // A 号 dev 环境
  active: 'dev',
  branch: 'dev',
};

function readRel(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}
function pick(src, re, label) {
  const m = src.match(re);
  return m ? m[1] : '(未命中:' + label + ')';
}
function gitBranch() {
  try {
    return cp.execFileSync('git', ['branch', '--show-current'], { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch (e) {
    return '(git 不可用)';
  }
}

function collect() {
  const pj = readRel('project.config.json');
  const ej = readRel('miniprogram/config/env.js');
  const ic = readRel('cloudfunctions/initDb/config.json');
  const testEnv = fs.existsSync(path.join(ROOT, '.env.test'))
    ? fs.readFileSync(path.join(ROOT, '.env.test'), 'utf8') : '';
  const kv = (txt, key) => pick(txt, new RegExp('^' + key + '=(.*)$', 'm'), key);

  return {
    appid: pick(pj, /"appid"\s*:\s*"([^"]+)"/, 'appid'),
    active: pick(ej, /ACTIVE_ENV\s*:\s*'([^']+)'/, 'ACTIVE_ENV'),
    devEnv: pick(ej, /(?:^[ \t]*dev:\s*')([^']+)(?:')/m, 'ENV_MAP.dev'),
    prodEnv: pick(ej, /(?:^[ \t]*prod:\s*')([^']+)(?:')/m, 'ENV_MAP.prod'),
    devWhitelist: pick(ic, /"DEV_ENV_ID"\s*:\s*"([^"]+)"/, 'DEV_ENV_ID'),
    testAppid: kv(testEnv, 'APPID'),
    testEnvId: kv(testEnv, 'ENV_ID'),
    branch: gitBranch(),
  };
}

function evaluate(s) {
  const rows = [
    ['开发者工具 AppID（project.config.json）', s.appid, EXPECT.appid],
    ['小程序激活环境（env.js::ACTIVE_ENV）', s.active, EXPECT.active],
    ['dev 环境 ID（env.js::ENV_MAP.dev）', s.devEnv, EXPECT.devEnv],
    ['云函数 dev 白名单（initDb/config.json）', s.devWhitelist, EXPECT.devEnv],
    ['.env.test APPID', s.testAppid, EXPECT.appid],
    ['.env.test ENV_ID', s.testEnvId, EXPECT.devEnv],
    ['当前 git 分支', s.branch, EXPECT.branch],
  ];
  return rows.map(([name, actual, expect]) => ({ name, actual, expect, ok: actual === expect }));
}

function ensureActive() {
  const rel = 'miniprogram/config/env.js';
  const src = readRel(rel);
  const re = /(ACTIVE_ENV\s*:\s*')([^']+)(')/;
  const hits = (src.match(new RegExp(re.source, 'g')) || []).length;
  if (hits !== 1) {
    console.error('拒绝自动改：ACTIVE_ENV 命中 ' + hits + ' 处（应为 1），源码形态已变');
    process.exit(1);
  }
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const bakDir = path.join(ROOT, '_bak_dev_mode_' + stamp);
  fs.mkdirSync(bakDir, { recursive: true });
  const bak = path.join(bakDir, 'env.js');
  fs.writeFileSync(bak, src, 'utf8');
  const after = src.replace(re, '$1' + EXPECT.active + '$3');
  fs.writeFileSync(path.join(ROOT, rel), after, 'utf8');
  console.log('已把 ACTIVE_ENV 改回 dev；备份：' + path.relative(ROOT, bak));
  const guard = cp.spawnSync(process.execPath, [path.join(__dirname, 'check_env_ready.js')],
    { cwd: ROOT, encoding: 'utf8' });
  console.log((guard.stdout || '') + (guard.stderr || ''));
  if (guard.status !== 0) {
    console.error('环境守卫失败，请按备份回滚或修复');
    process.exit(1);
  }
}

(function main() {
  const ensure = process.argv.includes('--ensure');
  if (ensure) {
    const before = collect();
    if (before.active !== EXPECT.active) ensureActive();
    else console.log('ACTIVE_ENV 已是 dev，无需改动（--ensure 未写盘）');
    console.log('');
  }

  const s = collect();
  const rows = evaluate(s);
  console.log('===== DEV 调试模式核验（A 号 / dev 环境）=====');
  rows.forEach(r => {
    console.log((r.ok ? '  [OK]   ' : '  [FAIL] ') + r.name + ' = ' + r.actual +
      (r.ok ? '' : '（期望 ' + r.expect + '）'));
  });
  console.log('  [INFO]  prod 环境 ID = ' + s.prodEnv + '（仅记录，调试时不得切换）');
  const bad = rows.filter(r => !r.ok);
  console.log('\n===== 结论：' + (bad.length === 0
    ? 'DEV 模式就绪，可开始调试'
    : 'DEV 模式未就绪（' + bad.length + ' 项不符），先处理再动手') + ' =====');
  if (bad.length === 0) {
    console.log('  下一步：开发者工具用【千云微信】登 A 号；mp 后台/云开发控制台也登 A 号 dev。');
    console.log('  禁止：合 main、打 prod-ready tag、部署 prod、切 ACTIVE_ENV=prod、提审。');
  } else {
    console.log('  appid / 环境 ID / 分支不符属人工面，请按 START_HERE.md 核对，不要盲改。');
  }
  process.exit(bad.length ? 1 : 0);
})();
