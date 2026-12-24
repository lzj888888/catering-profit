// tools/check_ios_pay.js —— R45 → R966 全终端虚拟支付守卫
// 运行： node tools/check_ios_pay.js
//
// 背景与口径变更：
//   · R45（2026-09-19）：当时 iOS 不得在小程序内卖虚拟商品 ⇒ 一律拦 iOS。
//   · R966（2026-12-24）：0.1.27 因「提供虚拟商品购买服务但 iOS 未接官方虚拟支付」被微信驳回
//     （审核失败原因1：官方虚拟支付已支持包括 iOS 端在内的全终端能力）。
//     mp 后台已开通「苹果 IAP 支付」+ 小程序简称「餐饮智算」+ 现网 env=0，
//     ⇒ iOS 与安卓统一走 wx.requestVirtualPayment，不再一律拦截。
//
// 规则（P1 + S1/S2 + N1/N2）：
//   P1 前端层文件一旦出现**发起支付**动作（payCreateOrder / payRenew），
//      该文件必须带 `/* ios-pay-ok: <理由> */` 声明全终端虚拟支付已开通，
//      且不得出现 `if (isIOS()) ... return / showIOSBlocked` 这类一律拦截。
//   S1 扫描面非空；S2 支付入口命中数 ≥ 1（防改名/删光导致守卫空跑）。
//   N1/N2 正负样本互证（防恒绿/恒红）。
(function () {
  const fs = require('fs');
  const path = require('path');
  const ROOT = path.resolve(__dirname, '..');

  let pass = 0, failN = 0;
  const bad = [];
  function check(name, cond, detail) {
    if (cond) { pass++; console.log('✅ ' + name + (detail ? ' · ' + detail : '')); }
    else { failN++; bad.push(name + (detail ? ' · ' + detail : '')); console.log('❌ ' + name + (detail ? ' · ' + detail : '')); }
  }

  const SCAN_DIRS = ['pages', 'subpkg', 'utils'];
  const SCAN_FILES = ['app.js'];
  const PAY_ACT = [
    { name: 'payCreateOrder', re: /(api\.call\(\s*['"]payCreateOrder|name\s*:\s*['"]payCreateOrder|\bpayCreateOrder\s*\()/ },
    { name: 'payRenew', re: /(api\.call\(\s*['"]payRenew|name\s*:\s*['"]payRenew|\bpayRenew\s*\()/ },
  ];
  const IOS_OK_RE = /ios-pay-ok\s*:\s*\S+/;
  const IOS_BLOCK_RE = /if\s*\(\s*!?\s*isIOS\s*\(\s*\)\s*\)[\s\S]{0,180}?(return\b|showIOSBlocked\b)/;

  const indentOf = (s) => (s.match(/^\s*/) || [''])[0].length;
  function enclosingStart(lines, idx) {
    const cur = indentOf(lines[idx]);
    for (let i = idx - 1; i >= 0; i--) {
      const l = lines[i];
      const isCtrl = /^\s*(if|for|while|switch|catch|else|with)\b/.test(l);
      const isHead = !isCtrl && (/\bfunction\b/.test(l)
        || /(async\s+)?[\w$]+\s*\([^)]*\)\s*\{/.test(l)
        || /=>\s*\{/.test(l));
      if (isHead && indentOf(l) < cur) return i;
    }
    return 0;
  }

  function judge(src) {
    const lines = src.split(/\r?\n/);
    let hit = 0, ok = true, why = '';
    if (IOS_BLOCK_RE.test(src)) {
      ok = false;
      why = '仍存在 if (isIOS()) return / showIOSBlocked 一律拦截（与官方全终端虚拟支付合规要求冲突）';
    }
    lines.forEach((line, i) => {
      const act = PAY_ACT.find((a) => a.re.test(line));
      if (!act) return;
      hit++;
      const from = enclosingStart(lines, i);
      const scope = lines.slice(from, i + 1).join('\n');
      if (IOS_OK_RE.test(scope)) return;
      ok = false;
      why = why || `${act.name} 调用于第 ${i + 1} 行，其所在函数体（第 ${from + 1}~${i + 1} 行）未见 ios-pay-ok 全终端虚拟支付声明`;
    });
    return { hit, ok, why };
  }

  console.log('===== N · 规则自证（正负样本互证）=====');
  const posSample = [
    '/* ios-pay-ok: 已开通官方虚拟支付 iOS Apple IAP */',
    "async function onBuy() { await api.call('payCreateOrder', { plan_id: 'plan_basic_month' }); }",
  ].join('\n');
  const negSample = [
    'function onBuy() {',
    '  if (isIOS()) return;',
    "  await api.call('payCreateOrder', { plan_id: 'plan_basic_month' });",
    '}',
  ].join('\n');
  const posRes = judge(posSample);
  const negRes = judge(negSample);
  check('N1 正面样本（全终端虚拟支付声明）应放行', posRes.hit > 0 && posRes.ok === true,
    '命中支付动作 ' + posRes.hit + ' 处，判定 = 放行');
  check('N2 负面样本（iOS 一律拦截）应判红', negRes.hit > 0 && negRes.ok === false,
    '理由：' + negRes.why);

  function walk(dir, out) {
    if (!fs.existsSync(dir)) return out;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, out);
      else if (/\.(js|wxml|json)$/.test(e.name)) out.push(p);
    }
    return out;
  }
  const files = [];
  for (const d of SCAN_DIRS) walk(path.join(ROOT, d), files);
  for (const f of SCAN_FILES) {
    const abs = path.join(ROOT, f);
    if (fs.existsSync(abs)) files.push(abs);
  }
  const rel = (f) => path.relative(ROOT, f).replace(/\\/g, '/');

  console.log('\n===== S · 自失效护栏 =====');
  check('S1 扫描面非空', files.length >= 1, 'pages/ + subpkg/ + utils/ + app.js 共 ' + files.length + ' 个文件');

  const hitFiles = [];
  for (const f of files) {
    let txt;
    try { txt = fs.readFileSync(f, 'utf8'); } catch (e) { continue; }
    const r = judge(txt);
    if (r.hit > 0) hitFiles.push({ rel: rel(f), ...r });
  }
  check('S2 支付入口命中数 ≥ 1（防支付动作改名/被删导致守卫空跑）', hitFiles.length >= 1,
    '实测命中 ' + hitFiles.length + ' 个文件：' + hitFiles.map((x) => x.rel).join(' , '));

  console.log('\n===== P1 · 全终端虚拟支付（iOS Apple IAP 已开通）=====');
  for (const h of hitFiles) {
    check('P1 ' + h.rel + ' 未拦截 iOS 且声明全终端虚拟支付', h.ok, h.ok ? '含 ios-pay-ok 声明，无 iOS 一律拦截' : h.why);
  }

  console.log('\n===== iOS 虚拟支付守卫结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
  if (failN) {
    bad.forEach((b) => console.log('   ❌ ' + b));
    process.exit(1);
  }
  process.exit(0);
})();
