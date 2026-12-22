#!/usr/bin/env node
/**
 * R928i · 小程序代码上传（体验版/开发版）—— miniprogram-ci + ci-key（免 IDE 扫码）
 *
 * 用法：
 *   node tools/upload_miniprogram.js test  [--version=0.1.0] [--desc="说明"] [--dry-run]
 *   node tools/upload_miniprogram.js prod  [--version=0.1.0] [--desc="说明"] [--dry-run]
 *
 * 约束（同 deploy.js）：
 *   1. 配置只从本地 .env.test / .env.prod 读；ci-key 在仓库外、绝不入库/打印。
 *   2. prod 上传要求 main 分支 + 干净工作区 + 存在 Git tag（回滚锚点），与 deploy:prod 同一道门禁。
 *   3. 显式 appid 传 ci.Project（覆盖 project.config.json 的 A 号 appid）—— 上传的是 B 号体验版。
 *   4. 只上传代码，**不提交审核**；在 mp 后台「版本管理」里设为体验版并加体验成员（人工）。
 */
'use strict';

delete process.env.HTTP_PROXY;
delete process.env.HTTPS_PROXY;
delete process.env.http_proxy;
delete process.env.https_proxy;
require('dns').setDefaultResultOrder('ipv4first');

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const ENV_FILES = { test: '.env.test', prod: '.env.prod' };
const EXPECTED_APPIDS = { test: 'wx33c110dc57a9c8dc', prod: 'wxe6e6e769ce2b8b57' };

function die(msg) {
  console.error('[UPLOAD-FAIL] ' + msg);
  process.exit(1);
}

function parseArgs(argv) {
  const env = argv[0];
  if (!ENV_FILES[env]) die('用法: node tools/upload_miniprogram.js test|prod [--version=x.y.z] [--desc="..."] [--dry-run]');
  const opts = { env, version: '', desc: '', dryRun: false };
  for (const a of argv.slice(1)) {
    if (a === '--dry-run') opts.dryRun = true;
    else if (a.startsWith('--version=')) opts.version = a.slice(10).trim();
    else if (a.startsWith('--desc=')) opts.desc = a.slice(7).trim();
    else die('未知参数: ' + a);
  }
  if (!/^\d+\.\d+\.\d+$/.test(opts.version)) die('--version 必须是 x.y.z（如 0.1.0-window1 不接受；用三段数字）');
  return opts;
}

function loadEnvFile(file) {
  const full = path.join(ROOT, file);
  if (!fs.existsSync(full)) die('缺少配置 ' + file);
  const out = {};
  for (const raw of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    out[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
  }
  return out;
}

function git(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (e) {
    return '';
  }
}

function prodGate() {
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch !== 'main') die('prod 上传只允许从 main 分支，当前=' + branch);
  const dirty = git(['status', '--porcelain']);
  if (dirty) die('prod 上传要求干净工作区，请先提交/清理：\n' + dirty.split('\n').slice(0, 10).join('\n'));
  const tag = git(['describe', '--tags', '--exact-match', 'HEAD']);
  if (!tag) die('prod 上传要求 HEAD 有 Git tag（回滚锚点），请先 git tag');
  console.log('[门禁] prod branch=main, worktree=clean, tag=' + tag);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cfg = loadEnvFile(ENV_FILES[opts.env]);
  if (!cfg.APPID || cfg.APPID !== EXPECTED_APPIDS[opts.env]) {
    die('APPID 与预期不符: ' + cfg.APPID + '（' + opts.env + ' 应为 ' + EXPECTED_APPIDS[opts.env] + '）');
  }
  if (!cfg.CI_KEY_PATH || !fs.existsSync(cfg.CI_KEY_PATH)) die('ci-key 不存在: ' + cfg.CI_KEY_PATH);
  if (git(['ls-files', '--error-unmatch', path.relative(ROOT, cfg.CI_KEY_PATH)])) die('ci-key 被 git 跟踪，拒绝上传');
  if (opts.env === 'prod') prodGate();

  console.log('========================================================');
  console.log('上传目标 : ' + opts.env.toUpperCase() + ' / 小程序代码（体验版候选，不提审）');
  console.log('AppID    : ' + cfg.APPID);
  console.log('版本/说明: ' + opts.version + ' / ' + (opts.desc || '(空)'));
  console.log('代码目录 : ' + ROOT);
  console.log('========================================================');
  if (opts.dryRun) {
    console.log('[DRY-RUN] 配置校验通过，未上传。');
    return;
  }

  let ci;
  try { ci = require('miniprogram-ci'); } catch (e) { die('未安装 miniprogram-ci'); }
  ci.proxy(null);
  const project = new ci.Project({
    appid: cfg.APPID,
    type: 'miniProgram',
    projectPath: ROOT,
    privateKeyPath: cfg.CI_KEY_PATH,
    ignores: ['node_modules/**/*', '_probe_tmp/**/*', '_归档_过程件_*/**/*'],
  });
  const res = await ci.upload({
    project,
    version: opts.version,
    desc: opts.desc || ('R928i ' + opts.env),
    setting: {
      es6: true, es7: true, minify: true, minifyJS: true, minifyWXML: true, minifyWXSS: true,
      uglifyFileName: true, autoPrefixWXSS: true,
      // 🔴 R963（上线前防反编译/抄袭）：开启微信「代码保护」（JS 混淆），不再用 false 关掉
      codeProtect: true,
    },
    onProgressUpdate: (info) => {
      if (info && typeof info === 'string') console.log('  ' + info);
      else if (info && info._msg) console.log('  ' + info._msg);
    },
  });
  console.log('[DONE] 代码已上传（未提审）：' + JSON.stringify(res && (res.subPackageInfo || res) || {}).slice(0, 400));
  console.log('下一步：mp 后台 → 版本管理 → 把该版本设为体验版 → 添加体验成员（公司微信）。');
}

main().catch((e) => die((e && e.message) || String(e)));
