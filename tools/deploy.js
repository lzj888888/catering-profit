#!/usr/bin/env node
/**
 * R868 · 双账号云函数部署（miniprogram-ci + ci-key，免 IDE 扫码）
 *
 * 用法：
 *   node tools/deploy.js test  [--dry-run] [--only=fn1,fn2]
 *   node tools/deploy.js prod  [--dry-run] [--only=fn1,fn2]
 *   node tools/deploy.js btest [--dry-run] [--only=fn1,fn2]   # R928f：B 号测试环境（体验版用，R928e 终裁）
 *
 * 硬约束（R868 裁定）：
 *   1. 配置只从本地 .env.test / .env.prod 读；ci-key 私钥文件放仓库外，绝不进 git/日志/命令行。
 *   2. appid 显式传给 ci.Project —— 官方源码实证「显式 appid 优先于 project.config.json」，
 *      所以仓库里的 project.config.json（写死旧号）无需改动、也不做临时目录注入。
 *   3. prod 门禁：main 分支 + 干净工作区 + 存在 Git tag + 打印 AppID/envId 二次确认。
 *   4. 数据库结构（33 集合/55 索引/种子）不在此脚本内，低频变更走 apply_indexes.js / db-sync。
 *   5. prod 全量部署自动排除 initDb（R856/RUNBOOK 环境门禁政策：该函数带 DEV_ENV_ID 白名单，
 *      禁止在 prod 部署执行）；dev 全量仍含它。--only 显式点名也不能突破该排除。
 */
'use strict';

// 微信 CI 只认 IPv4 来源；本机双栈默认走 IPv6 会报 -10008 invalid ip。
// 沙箱/系统代理的出口 IP 是 IPv6，必须清空代理环境变量 + ci.proxy(null) 强制直连。
delete process.env.HTTP_PROXY;
delete process.env.HTTPS_PROXY;
delete process.env.http_proxy;
delete process.env.https_proxy;
require('dns').setDefaultResultOrder('ipv4first');

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const ENV_FILES = { test: '.env.test', prod: '.env.prod', btest: '.env.btest' };
const EXPECTED_ENV_IDS = {
  test: 'cloud1-d4gphpoxy337f2a25',
  prod: 'cater-prod-d8ghfpb540d516bed',
  btest: '', // R942：腾讯云个人版 env-d5g... 不能直接给小程序用（需账号关联+开发者工具导入）；待从 B号小程序云开发入口新建真正的 btest 再填（且必须 ≡ env.js::ENV_MAP.btest）
};
const EXPECTED_APPIDS = {
  test: 'wx33c110dc57a9c8dc',
  prod: 'wxe6e6e769ce2b8b57',
  btest: 'wxe6e6e769ce2b8b57', // B 号测试环境挂在 B 号 AppID 下（与正式版同主体）
};
// 环境 key → env.js::ENV_MAP 键（test 对应 dev）
const ENV_MAP_KEY = { test: 'dev', prod: 'prod', btest: 'btest' };
const RESERVED_ENV_IDS = ['cloud1-d4gphpoxy337f2a25', 'cater-prod-d8ghfpb540d516bed'];

// miniprogram-ci 2.1.31 自带的最小函数包（index.main），空环境预创建函数壳用。
// 来源：node_modules/miniprogram-ci/dist/ci/cloud/uploadFunction.js 的 HelloWordCode。
const HELLO_FN_ZIP = 'UEsDBBQACAAIALB+WU4AAAAAAAAAAAAAAAAIABAAaW5kZXguanNVWAwAAZ9zXPuec1z1ARQAdY7BCsIwEETv+Yoll6ZQ+wOhnv0DD+IhxkWC664kWwmI/27V3IpzGuYNw3RzQSiaU9TOG6x3yVrGW0gMEzh8IOsAUVixfkwgOoV47WHawtPAooUVIRxJLs7ukEhgL5nOtl/h79qf+GBZeIM1FbXHdac9aKC9cDwTDfCb9eblzRtQSwcI6+pcr4AAAADOAAAAUEsBAhUDFAAIAAgAsH5ZTuvqXK+AAAAAzgAAAAgADAAAAAAAAAAAQKSBAAAAAGluZGV4LmpzVVgIAAGfc1z7nnNcUEsFBgAAAAABAAEAQgAAAMYAAAAAAA==';

function die(msg) {
  console.error('[DEPLOY-FAIL] ' + msg);
  process.exit(1);
}

function parseArgs(argv) {
  const env = argv[0];
  if (!ENV_FILES[env]) die('用法: node tools/deploy.js test|prod|btest [--dry-run] [--only=a,b]');
  const opts = { env, dryRun: false, only: null };
  for (const a of argv.slice(1)) {
    if (a === '--dry-run') opts.dryRun = true;
    else if (a.startsWith('--only=')) opts.only = a.slice(7).split(',').filter(Boolean);
    else die('未知参数: ' + a);
  }
  return opts;
}

/** 极简 .env 解析：KEY=VALUE，# 注释；值内不解释变量，避免复杂依赖。 */
function loadEnvFile(file) {
  const full = path.join(ROOT, file);
  if (!fs.existsSync(full)) die('缺少配置 ' + file + '（复制 .env.example 并填写，切勿入库）');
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

/** 安全门禁：密钥文件不能被 git 跟踪；.env.* 必须被忽略。 */
function securityCheck(cfg, envFile) {
  const ignored = git(['check-ignore', envFile]);
  if (!ignored) die(envFile + ' 未被 .gitignore 排除，拒绝部署（密钥入库风险）');
  const tracked = git(['ls-files', '--error-unmatch', envFile]);
  if (tracked) die(envFile + ' 已被 git 跟踪，拒绝部署');
  if (!cfg.CI_KEY_PATH) die('配置缺少 CI_KEY_PATH');
  if (!fs.existsSync(cfg.CI_KEY_PATH)) die('ci-key 私钥文件不存在: ' + cfg.CI_KEY_PATH);
  const keyTracked = git(['ls-files', '--error-unmatch', path.relative(ROOT, cfg.CI_KEY_PATH)]);
  if (keyTracked) die('ci-key 私钥位于仓库内且被跟踪，拒绝部署');
}

/** prod 额外门禁：main 分支 + 干净工作区 + tag。 */
function prodGate() {
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch !== 'main') die('prod 只允许从 main 分支部署，当前=' + branch);
  const dirty = git(['status', '--porcelain']);
  if (dirty) die('prod 要求干净工作区，请先提交/清理：\n' + dirty.split('\n').slice(0, 10).join('\n'));
  const tag = git(['describe', '--tags', '--exact-match', 'HEAD']);
  if (!tag) die('prod 要求 HEAD 有 Git tag（回滚锚点），请先 git tag');
  console.log('[门禁] prod branch=main, worktree=clean, tag=' + tag);
}

// R856/RUNBOOK：prod 环境禁止部署执行 initDb（带 DEV_ENV_ID 白名单）。
// 口径单源 = check_release_checklist.js D6「部署数 = 函数数 − 1」；此前脚本只靠人工 --only 规避，
// 全量会误部署。这里在 listFunctions 层硬排除，dev 不受影响。
// 🔴 R928f：B 号测试环境（btest）同样不部署 initDb（白名单只放 dev；B 号建库走受控导入）。
const PROD_EXCLUDED = ['initDb'];
const NO_INITDB_ENVS = ['prod', 'btest'];

function listFunctions(only, env) {
  const dir = path.join(ROOT, 'cloudfunctions');
  let names = fs.readdirSync(dir).filter((n) => fs.existsSync(path.join(dir, n, 'index.js')));
  if (NO_INITDB_ENVS.includes(env)) {
    names = names.filter((n) => !PROD_EXCLUDED.includes(n));
  }
  if (only) {
    const forbidden = only.filter((n) => PROD_EXCLUDED.includes(n) && NO_INITDB_ENVS.includes(env));
    if (forbidden.length) die('prod 禁止部署的函数不能用 --only 指定: ' + forbidden.join(','));
    const miss = only.filter((n) => !names.includes(n));
    if (miss.length) die('--only 指定不存在的函数: ' + miss.join(','));
    names = only;
  }
  return names.sort();
}

/**
 * 空环境预创建云函数壳。
 * miniprogram-ci 2.1.31 的 uploadFunction 先 waitFuncDeploy 检查函数存在性，
 * 全新环境函数不存在 ⇒ 抛 ResourceNotFound.Function，走不到内部 scfCreateFunction 分支。
 * 这里复用官方内部 API（与 miniprogram-ci 源码同一套请求签名）先建 HelloWorld 函数壳，
 * 等 Active 后 uploadFunction 就能走 update 分支覆盖真代码。
 */
async function precreateFunction(project, appid, envId, name) {
  const cloudapi = require('miniprogram-ci/dist/common/cloud-api');
  const ciCloud = require('miniprogram-ci/dist/ci/cloud/cloudapi');
  const extAppid = (await project.getExtAppid()) || appid;
  ciCloud.initCloudAPI(extAppid);
  const req = () => ({ request: ciCloud.boundTransactRequest(project), transactType: cloudapi.TransactType.IDE });

  const { envList } = await cloudapi.tcbGetEnvironments({}, req());
  const env = envList.find((e) => e.envId === envId);
  if (!env) throw new Error('env not found: ' + envId);
  const region = env.functions[0].region;
  const cls = env.logServices && env.logServices[0];
  const codeSecret = await ciCloud.get3rdCloudCodeSecret(project);

  await cloudapi.scfCreateFunction({
    functionName: name,
    code: { zipFile: HELLO_FN_ZIP },
    handler: 'index.main', description: '', memorySize: 256, timeout: 3,
    environment: { variables: [] }, role: 'TCB_QcsRole', runtime: 'Nodejs8.9',
    namespace: envId, region, stamp: 'MINI_QCBASE', installDependency: false,
    codeSecret, clsLogsetId: cls && cls.logsetId, clsTopicId: cls && cls.topicId,
  }, req());

  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    const info = await cloudapi.scfGetFunctionInfo(
      { namespace: envId, region, functionName: name, codeSecret }, req());
    if (info.status === 'Active') return;
    if (/Failed/.test(info.status)) throw new Error('create failed: ' + info.status + ' ' + (info.statusDesc || ''));
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error('timeout waiting function Active: ' + name);
}

function isFunctionNotFound(e) {
  return !!(e && (e.code === 'ResourceNotFound.Function' ||
    /ResourceNotFound\.Function|未找到指定的Function/.test(e.message || '')));
}

/** 输出云函数用到的环境变量名（只列名，不取值），供两号人工核对。 */
function scanEnvVars(names) {
  const vars = new Set();
  for (const n of names) {
    const f = path.join(ROOT, 'cloudfunctions', n, 'index.js');
    const txt = fs.readFileSync(f, 'utf8');
    for (const m of txt.matchAll(/process\.env\.([A-Z0-9_]+)/g)) vars.add(n + ':' + m[1]);
    // 🔴 2026-12-24 教训：applyRefund 通过 common.xpaySign.readConfig() 间接读这三个变量，
    //    只扫 process.env 字面量会漏报 ⇒ 自动退款准入一直 fail-closed 转人工。
    //    凡调用 readConfig() 的函数，打印清单时一并列出隐含变量供人工核对。
    if (/readConfig\s*\(/.test(txt)) {
      for (const k of ['WX_XPAY_OFFER_ID', 'WX_XPAY_APPKEY', 'WX_XPAY_ENV']) vars.add(n + ':' + k);
    }
  }
  return [...vars];
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cfg = loadEnvFile(ENV_FILES[opts.env]);

  if (!cfg.APPID || !cfg.ENV_ID) die('配置缺少 APPID 或 ENV_ID');
  if (cfg.APPID !== EXPECTED_APPIDS[opts.env]) {
    die('APPID 与预期不符: ' + cfg.APPID + '（' + opts.env + ' 应为 ' + EXPECTED_APPIDS[opts.env] + '）');
  }
  if (opts.env === 'btest') {
    // 🔴 R928f：B 号测试环境 ID 不写死——但必须是真实 ID、不得等于 dev/prod、且必须与 env.js::ENV_MAP.btest 一致
    //   （否则体验版路由指向的环境 ≠ 刚部署的环境 ⇒ 回归测的是旧代码/生产库）。
    if (!cfg.ENV_ID || /xxxxxxxx/.test(cfg.ENV_ID)) die('btest ENV_ID 仍是占位符（先在 B 号控制台新建测试环境并填 .env.btest）');
    if (RESERVED_ENV_IDS.includes(cfg.ENV_ID)) die('btest ENV_ID 不得等于 dev/prod 环境 ID: ' + cfg.ENV_ID);
    const envJs = fs.readFileSync(path.join(ROOT, 'miniprogram/config/env.js'), 'utf8');
    const m = new RegExp(ENV_MAP_KEY.btest + ":\\s*'([^']+)'").exec(envJs);
    if (!m || m[1] !== cfg.ENV_ID) {
      die('env.js::ENV_MAP.btest=' + (m ? m[1] : '(未找到)') + ' ≠ .env.btest ENV_ID=' + cfg.ENV_ID + '（体验版会连到别的环境）');
    }
  } else if (cfg.ENV_ID !== EXPECTED_ENV_IDS[opts.env]) {
    die('ENV_ID 与预期不符: ' + cfg.ENV_ID + '（' + opts.env + ' 应为 ' + EXPECTED_ENV_IDS[opts.env] + '）');
  }

  securityCheck(cfg, ENV_FILES[opts.env]);
  if (opts.env === 'prod') prodGate();
  if (opts.env === 'btest') {
    const dirty = git(['status', '--porcelain']);
    if (dirty) die('btest 要求干净工作区，请先提交/清理：\n' + dirty.split('\n').slice(0, 10).join('\n'));
    console.log('[门禁] btest worktree=clean（分支 ' + (git(['rev-parse', '--abbrev-ref', 'HEAD']) || '?') + '，不要求 main/tag）');
  }

  const funcs = listFunctions(opts.only, opts.env);
  console.log('========================================================');
  console.log('目标环境: ' + opts.env.toUpperCase());
  console.log('AppID   : ' + cfg.APPID);
  console.log('EnvID   : ' + cfg.ENV_ID);
  console.log('云函数  : ' + funcs.length + ' 个' + (opts.only ? '（增量）' : '（全量）')
    + (NO_INITDB_ENVS.includes(opts.env) ? '（' + opts.env + ' 已排除 ' + PROD_EXCLUDED.join(',') + '）' : ''));
  console.log('ci-key  : ' + cfg.CI_KEY_PATH + '（内容不打印）');
  console.log('========================================================');
  console.log('待人工核对的环境变量名（本脚本不读取/不修改其值）:');
  console.log('  ' + (scanEnvVars(funcs).join(', ') || '(无)'));

  if (opts.dryRun) {
    console.log('[DRY-RUN] 仅校验配置与身份，未上传任何代码。');
    return;
  }

  let ci;
  try {
    ci = require('miniprogram-ci');
  } catch (e) {
    die('未安装 miniprogram-ci，请先 npm install（版本锁 2.1.31）');
  }

  ci.proxy(null); // 显式禁用代理，强制直连 IPv4（否则微信看到代理 IPv6 出口 ⇒ -10008）

  // 显式 appid 优先于 project.config.json（miniprogram-ci 2.1.31 源码实证）。
  const project = new ci.Project({
    projectPath: ROOT,
    type: 'miniProgram',
    appid: cfg.APPID,
    privateKeyPath: cfg.CI_KEY_PATH,
    ignores: ['node_modules/**/*', '_probe_tmp/**/*', '_归档_过程件_*/**/*'],
  });

  const uploadOne = (name) => ci.cloud.uploadFunction({
    project, env: cfg.ENV_ID, name,
    path: path.join(ROOT, 'cloudfunctions', name),
    remoteNpmInstall: true,
  });

  let ok = 0;
  for (const name of funcs) {
    try {
      let r;
      try {
        r = await uploadOne(name);
      } catch (e) {
        if (!isFunctionNotFound(e)) throw e;
        // 空环境：函数还不存在 ⇒ 先建 HelloWorld 函数壳，等 Active 后重试上传真代码。
        console.log('[PRECREATE] ' + name + ' 不存在，创建函数壳后重试');
        await precreateFunction(project, cfg.APPID, cfg.ENV_ID, name);
        r = await uploadOne(name);
      }
      ok++;
      console.log('[OK] ' + name + ' (' + r.filesCount + ' files, ' + r.packSize + ' bytes)');
    } catch (e) {
      die('上传失败 ' + name + ': ' + (e && e.message ? e.message : String(e)) + '\n已成功 ' + ok + '/' + funcs.length + '，请修复后重跑（支持 --only）');
    }
  }
  console.log('[DONE] ' + opts.env + ' 部署完成: ' + ok + '/' + funcs.length);
}

main().catch((e) => die(e && e.message ? e.message : String(e)));
