#!/usr/bin/env node
// tools/check_env_routing.js —— B 号环境路由守卫（R928f · R928e 三司终裁）
//
// 为什么立：
//   R928e 三司一致裁定：B 号体验版与正式版默认共用 prod ⇒ 改为「AppID + envVersion 运行时自动路由」
//   （A 号任意版本→dev；B 号 develop/trial→btest；B 号 release→prod），不靠上传前手改 ACTIVE_ENV。
//   这条规则一旦错（路由表写反、btest 指向 prod/dev、取不到版本时崩），后果是**体验版写生产库**
//   或正式版连测试库 —— 全是静默串库，必须机器守。
//
// 判据：
//   A 路由表结构：两号 AppID 全登记、映射与终裁一致；路由目标都在 ENV_MAP；btest 若已填不得等于 dev/prod
//   B 行为真跑：resolveTarget 注入 {appId,envVersion} 逐格验证；wx 取不到/抛异常 ⇒ 回落 ACTIVE_ENV（不崩）
//   C getEnv 实跑：B 号 trial 且 btest 占位符 ⇒ 临时回落 prod + console.warn；btest 填好后 ⇒ 返回 btest ID；
//     B 号 release ⇒ prod；A 号 develop ⇒ dev
//   D deploy.js 接线：有 btest 目标、appid=B 号、env.js::ENV_MAP.btest 必须 ≡ .env.btest、btest 排除 initDb 且拒 dev/prod ID
//
// 运行：node tools/check_env_routing.js

'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ENV_PATH = path.join(ROOT, 'miniprogram/config/env.js');

let pass = 0, failN = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { failN++; console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}
const sec = (t) => console.log('\n===== ' + t + ' =====');

const A_APPID = 'wx33c110dc57a9c8dc';
const B_APPID = 'wxe6e6e769ce2b8b57';

function freshEnv() {
  delete require.cache[require.resolve(ENV_PATH)];
  return require(ENV_PATH);
}

(async () => {
  console.log('[R928f] B 号环境路由守卫（AppID + envVersion 自动路由）');
  const env = freshEnv();

  sec('A · 路由表结构（终裁映射写死，不许漂）');
  check('A-① ENV_MAP 含 dev / prod / btest 三个键（btest 为 B 号测试环境）',
    !!env.ENV_MAP && typeof env.ENV_MAP.dev === 'string' && typeof env.ENV_MAP.prod === 'string'
    && typeof env.ENV_MAP.btest === 'string', Object.keys(env.ENV_MAP || {}).join(','));
  const R = env.ROUTE_BY_VERSION || {};
  check('A-② A 号三个版本全走 dev（开发版/体验版/正式版都不碰 prod）',
    !!R[A_APPID] && R[A_APPID].develop === 'dev' && R[A_APPID].trial === 'dev' && R[A_APPID].release === 'dev',
    JSON.stringify(R[A_APPID] || null));
  check('A-③ 🔴 B 号 develop/trial → btest，release → prod（体验版不碰生产库）',
    !!R[B_APPID] && R[B_APPID].develop === 'btest' && R[B_APPID].trial === 'btest' && R[B_APPID].release === 'prod',
    JSON.stringify(R[B_APPID] || null));
  const targets = [];
  Object.keys(R).forEach((a) => Object.keys(R[a]).forEach((v) => targets.push(R[a][v])));
  check('A-④ 路由目标全部在 ENV_MAP 内（写错 key ⇒ 占位符回落）',
    targets.length > 0 && targets.every((t) => Object.prototype.hasOwnProperty.call(env.ENV_MAP, t)),
    [...new Set(targets)].join(','));
  check('A-⑤ 🔴 btest 若已填真实 ID，不得等于 dev 或 prod（防把测试环境指到生产库）',
    env.isPlaceholder(env.ENV_MAP.btest) || (env.ENV_MAP.btest !== env.ENV_MAP.dev && env.ENV_MAP.btest !== env.ENV_MAP.prod),
    env.isPlaceholder(env.ENV_MAP.btest) ? '当前仍是占位符（待建 test 环境后填真实 ID）' : env.ENV_MAP.btest);

  sec('B · resolveTarget 行为（注入 AppID+envVersion，逐格真跑）');
  const cases = [
    [A_APPID, 'develop', 'dev'], [A_APPID, 'trial', 'dev'], [A_APPID, 'release', 'dev'],
    [B_APPID, 'develop', 'btest'], [B_APPID, 'trial', 'btest'], [B_APPID, 'release', 'prod'],
  ];
  let gridOk = true, gridBad = [];
  for (const [appId, envVersion, want] of cases) {
    const got = env.resolveTarget({ appId, envVersion });
    if (got !== want) { gridOk = false; gridBad.push(appId + '/' + envVersion + '→' + got + '(want ' + want + ')'); }
  }
  check('B-① 6 格路由全对（A 三版本→dev；B develop/trial→btest、release→prod）', gridOk, gridOk ? '6/6' : gridBad.join(' ; '));
  check('B-② 未知 AppID / 未知 envVersion ⇒ 回落 ACTIVE_ENV（dev），不抛异常',
    env.resolveTarget({ appId: 'wx_unknown', envVersion: 'trial' }) === env.ACTIVE_ENV
    && env.resolveTarget({ appId: B_APPID, envVersion: 'weird' }) === env.ACTIVE_ENV
    && env.resolveTarget({}) === env.ACTIVE_ENV);

  // wx 取不到 / 抛异常 ⇒ 回落 ACTIVE_ENV
  const origWx = global.wx;
  global.wx = undefined;
  const noWx = env.resolveTarget();
  global.wx = { getAccountInfoSync() { throw new Error('stub: 取不到版本'); } };
  const throws = env.resolveTarget();
  global.wx = origWx;
  check('B-③ 取不到 wx 或 getAccountInfoSync 抛异常 ⇒ 回落 ACTIVE_ENV（不崩、不猜 prod）',
    noWx === env.ACTIVE_ENV && throws === env.ACTIVE_ENV, 'noWx=' + noWx + ' throws=' + throws);

  sec('C · getEnv 实跑（B 号 trial 占位符回落 prod；btest 填好后自动切 btest）');
  const origErr = console.error, origWarn = console.warn;
  let errN = 0, warnN = 0;
  console.error = () => { errN++; };
  console.warn = () => { warnN++; };
  let gotTrial, gotRelease, gotA;
  try {
    global.wx = { getAccountInfoSync() { return { miniProgram: { appId: B_APPID, envVersion: 'trial' } }; } };
    gotTrial = env.getEnv();
    global.wx = { getAccountInfoSync() { return { miniProgram: { appId: B_APPID, envVersion: 'release' } }; } };
    gotRelease = env.getEnv();
    global.wx = { getAccountInfoSync() { return { miniProgram: { appId: A_APPID, envVersion: 'develop' } }; } };
    gotA = env.getEnv();
  } finally { console.error = origErr; console.warn = origWarn; global.wx = origWx; }

  if (env.isPlaceholder(env.ENV_MAP.btest)) {
    check('C-① 🔴 btest 未建（占位符）时：B 号体验版（trial）临时回落 prod 并告警（窗口 1 用）',
      gotTrial === env.ENV_MAP.prod && warnN > 0, 'trial→' + gotTrial + ' warn=' + warnN);
  } else {
    check('C-① btest 已配置：B 号体验版（trial）连 btest（不是 prod）',
      gotTrial === env.ENV_MAP.btest && gotTrial !== env.ENV_MAP.prod, 'trial→' + gotTrial);
  }
  check('C-② B 号正式版（release）永远连 prod；A 号开发版连 dev（且无 error 告警）',
    gotRelease === env.ENV_MAP.prod && gotA === env.ENV_MAP.dev && errN === 0,
    'release→' + gotRelease + ' A→' + gotA + ' err=' + errN);

  // btest 填好后：trial 必须自动切 btest（不改代码）
  const env2 = freshEnv();
  env2.ENV_MAP.btest = 'cater-test-stub123';
  global.wx = { getAccountInfoSync() { return { miniProgram: { appId: B_APPID, envVersion: 'trial' } }; } };
  let gotTrial2;
  try { gotTrial2 = env2.getEnv(); } finally { global.wx = origWx; }
  check('C-③ 反恒真：ENV_MAP.btest 填入真实 ID 后，同一份代码 B 号 trial 自动连 btest（无需改路由）',
    gotTrial2 === 'cater-test-stub123', 'trial→' + gotTrial2);

  sec('D · deploy.js 接线（btest 目标 + 防串库校验）');
  const DEP = fs.readFileSync(path.join(ROOT, 'tools/deploy.js'), 'utf8');
  check('D-① deploy.js 有 btest 目标（ENV_FILES / EXPECTED_APPIDS.btest = B 号）',
    /ENV_FILES\s*=\s*\{[^}]*btest:\s*'\.env\.btest'/.test(DEP)
    && /btest:\s*'wxe6e6e769ce2b8b57'/.test(DEP));
  check('D-② btest 部署要求 .env.btest 的 ENV_ID ≡ env.js::ENV_MAP.btest（否则体验版连到别的环境）',
    /ENV_MAP_KEY\.btest/.test(DEP) && /env\.js::ENV_MAP\.btest=/.test(DEP));
  check('D-③ btest 拒绝 dev/prod 环境 ID + 排除 initDb（白名单只放 dev）',
    /RESERVED_ENV_IDS\.includes\(cfg\.ENV_ID\)/.test(DEP)
    && /NO_INITDB_ENVS\s*=\s*\['prod',\s*'btest'\]/.test(DEP));
  check('D-④ 解析器/校验可解析（parseArgs 接受 btest；非 btest/prod 不误触发 main/tag 门禁）',
    /test\|prod\|btest/.test(DEP) && /opts\.env === 'prod'\) prodGate\(\)/.test(DEP));

  console.log('\n===== R928f 环境路由守卫结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
  process.exit(failN ? 1 : 0);
})().catch((e) => { console.error('守卫异常：', (e && e.stack) || e); process.exit(1); });
