// AUDIT_R896NZZ_L8变异回灌.js —— 最严交叉审计 L8：审「守卫本身可不可信」
//
// 依据：R835-1（跨店守卫 9 条断言 100% 恒真，全绿是假的）/ R896nzg「判红先证伪测试脚本」
//      / engine-truth-audit §B（变异回灌：改坏实现必须转红，未命中锚点不许静默跳过）
// 手法：**内存注入**，不落盘、不改任何产品文件。给守卫注入变异后的源码文本（覆盖 fs.readFileSync
//      与 require），捕获其 stdout 与 process.exit，判断「是否转红」。
// 运行：node review/evidence/r896nzz_audit/AUDIT_R896NZZ_L8变异回灌.js

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const rel = (p) => path.join(ROOT, p);
const read = (p) => fs.readFileSync(rel(p), 'utf8');
const norm = (p) => path.relative(ROOT, path.resolve(ROOT, p)).replace(/\\/g, '/');

const GUARD_NET = 'tools/check_takeaway_net.js';
const GUARD_BEH = 'tools/check_takeaway_net_behavior.js';
const INPUT = 'subpkg/biz/month/input.js';
const RESULT = 'subpkg/biz/month/result.js';
const TERMS = 'miniprogram/i18n/terms.js';
const WXML = 'subpkg/biz/month/result.wxml';

// 在内存里跑一个「守卫脚本」，overrides 覆盖它读到的源码文本
function runGuard(guardRel, overrides) {
  const guardSrc = read(guardRel);
  const fakeFs = {
    readFileSync(p, enc) {
      const r = norm(String(p));
      if (Object.prototype.hasOwnProperty.call(overrides, r)) return overrides[r];
      return fs.readFileSync(p, enc);
    },
    existsSync: (p) => {
      const r = norm(String(p));
      if (Object.prototype.hasOwnProperty.call(overrides, r)) return true;
      return fs.existsSync(p);
    },
  };
  const fakeRequire = (id) => {
    if (id === 'fs') return fakeFs;
    if (id === 'path') return path;
    const resolved = id.startsWith('.')
      ? path.resolve(path.dirname(rel(guardRel)), id)
      : (path.isAbsolute(id) ? id : id);
    const r = norm(resolved);
    if (Object.prototype.hasOwnProperty.call(overrides, r)) {
      const m = { exports: {} };
      new Function('module', 'exports', 'require', '__dirname', '__filename',
        overrides[r])(m, m.exports, fakeRequire, path.dirname(resolved), resolved);
      return m.exports;
    }
    return require(id.startsWith('.') || path.isAbsolute(id) ? resolved : id);
  };
  let out = '';
  const fakeConsole = {
    log: (...a) => { out += a.join(' ') + '\n'; },
    error: (...a) => { out += 'ERR ' + a.join(' ') + '\n'; },
  };
  let exitCode = null;
  const fakeProcess = {
    exit: (c) => { exitCode = c; throw new Error('__GUARD_EXIT__'); },
    env: process.env, cwd: () => ROOT, platform: process.platform,
  };
  let threw = '';
  try {
    new Function('module', 'exports', 'require', '__dirname', '__filename', 'console', 'process', guardSrc)(
      { exports: {} }, {}, fakeRequire, path.dirname(rel(guardRel)), rel(guardRel), fakeConsole, fakeProcess);
  } catch (e) {
    if (e.message !== '__GUARD_EXIT__') threw = e.message;
  }
  const red = out.indexOf('❌') >= 0 || exitCode === 1 || !!threw;
  return { red, out, exitCode, threw, failLines: (out.match(/❌.*/g) || []).slice(0, 4) };
}

function mutate(base, oldStr, newStr, label) {
  if (base.indexOf(oldStr) < 0) {
    console.log('  ❌ FAIL-CLOSED 变异锚点未命中：' + label + '（不许静默跳过）');
    process.exitCode = 2;
    return null;
  }
  return base.replace(oldStr, newStr, 1);
}

const netSrc = read(GUARD_NET);
const behSrc = read(GUARD_BEH);
const inputSrc = read(INPUT);
const resultSrc = read(RESULT);
const termsSrc = read(TERMS);
const wxmlSrc = read(WXML);

console.log('===== B 基线：两个守卫对真实源码必须全绿 =====');
const bNet = runGuard(GUARD_NET, {});
const bBeh = runGuard(GUARD_BEH, {});
console.log('  ' + (bNet.red ? '❌' : '✅') + ' check_takeaway_net 基线 rc=' + bNet.exitCode + (bNet.threw ? ' threw=' + bNet.threw : ''));
console.log('  ' + (bBeh.red ? '❌' : '✅') + ' check_takeaway_net_behavior 基线 rc=' + bBeh.exitCode + (bBeh.threw ? ' threw=' + bBeh.threw : ''));

console.log('===== A 变异回灌：改坏生产源码，守卫必须转红 =====');
const CASES = [
  {
    label: 'M1 占位符写回「结算金额（实际到账）」',
    guard: GUARD_NET,
    overrides: () => ({ [TERMS]: mutate(termsSrc, "netPh: '本月到手（元）'", "netPh: '结算金额（实际到账·净额）（元）'", 'M1') }),
    want: ['N5d', 'N6c'],
  },
  {
    label: 'M2 口径句改回收付实现制',
    guard: GUARD_NET,
    overrides: () => ({ [TERMS]: mutate(termsSrc,
      "netHint: '填本月卖出订单、平台扣完费用后到手的钱；不是营业额，也不按银行到账。自家餐盒、打包袋的成本记到费用里，不在这里扣。'",
      "netHint: '按实际到账金额填写，抄结算金额即可。'", 'M2') }),
    want: ['N5c', 'N6c'],
  },
  {
    label: 'M3 到手额再扣一次平台费',
    guard: GUARD_BEH,
    overrides: () => ({ [RESULT]: mutate(resultSrc, 'netFen: incomeFen,', 'netFen: incomeFen - 10000,', 'M3') }),
    want: ['D1'],
  },
  {
    label: 'M4 空行也送进云端',
    guard: GUARD_BEH,
    overrides: () => ({ [INPUT]: mutate(inputSrc,
      '.filter((r) => this._hasVal(r.amountYuan) || this._hasVal(r.qty))', '.filter(() => true)', 'M4') }),
    want: ['B1'],
  },
  {
    label: 'M5 恢复恒满值到手率行',
    guard: GUARD_BEH,
    overrides: () => ({ [WXML]: wxmlSrc + '\n<view>{{settle.netRate}}%</view>' }),
    want: ['D4'],
  },
  {
    label: 'M6 结果页重新显示平台扣费',
    guard: GUARD_BEH,
    overrides: () => ({ [RESULT]: mutate(resultSrc, 'showPlatformFee: false,', 'showPlatformFee: true,', 'M6') }),
    want: ['D2'],
  },
  {
    label: 'M7 跨月兜底句被删',
    guard: GUARD_NET,
    overrides: () => ({ [TERMS]: mutate(termsSrc,
      "totalAutoHint: '找不到现成合计就按本月订单汇总；每月照同一个位置取数，跨月差几天没关系。'",
      "totalAutoHint: '合计自动算出。'", 'M7') }),
    want: ['N6b'],
  },
];

let redCount = 0;
for (const c of CASES) {
  const ov = c.overrides();
  if (!ov) { continue; }
  const r = runGuard(c.guard, ov);
  const hit = c.want.some((k) => r.out.indexOf(k) >= 0);
  const ok = r.red && hit;
  if (ok) redCount++;
  console.log('  ' + (ok ? '✅' : '❌') + ' ' + c.label + ' → 转红=' + r.red +
    ' 命中判据=' + (hit ? c.want.filter((k) => r.out.indexOf(k) >= 0).join(',') : '无') +
    (r.threw ? ' threw=' + r.threw : '') +
    (r.failLines.length ? ' | ' + r.failLines[0].slice(0, 90) : ''));
}

console.log('===== C 判据脆弱性探针（黄级观察，不自动判红）=====');
// R85 同族：判据扫源码全文时，注释里出现被禁词会不会「被注释喂红」
const commentOnly = inputSrc.replace('const DRAFT_KEY',
  '// platformHints 已在 R896nzz 删除\nconst DRAFT_KEY');
const cNet = runGuard(GUARD_NET, { [INPUT]: commentOnly });
console.log('  ⚠️ 在 input.js 加一行**纯注释**提到 platformHints → N5b ' +
  (cNet.red ? '转红（判据过严：注释也能喂红，属测试元数据脆弱性，非产品缺陷）' : '仍绿（判据能区分注释与代码）'));
console.log('     实际命中：' + (cNet.failLines.join(' | ') || '无'));

console.log('===== D 审计脚本自身有牙（判红先证伪测试脚本）=====');
// 把独立探针的独立重算公式改坏，若探针反而变全绿 ⇒ 探针恒绿，不可信
const probeRel = 'review/evidence/r896nzz_audit/AUDIT_R896NZZ_独立探针.js';
const probeSrc = read(probeRel);
const badProbe = probeSrc.replace(
  'return { inc, exp, profit: inc - exp - material };',
  'return { inc, exp, profit: inc - exp - material };')  // 占位，下面用真变异
  .replace('const eng = calcMonthlyProfit({ incomeItems: c.inc, expenseItems: c.exp, directConsumeFen: c.material });',
    'const eng = { incomeTotalFen: ind.inc, expenseTotalFen: ind.exp, totalFactorRealProfitFen: ind.profit };');
// 上面把「引擎真跑」换成「直接抄独立公式」⇒ L1 双路取证退化为自证。
// 更硬的证伪：把独立公式改坏，探针必须转红。
const brokenProbe = probeSrc.replace(
  'return { inc, exp, profit: inc - exp - material };',
  'return { inc, exp, profit: inc - exp };');
function runProbe(src) {
  let out = '', code = null;
  const fc = { log: (...a) => { out += a.join(' ') + '\n'; }, error: (...a) => { out += 'ERR ' + a.join(' ') + '\n'; } };
  const fp = { exit: (c) => { code = c; throw new Error('__P_EXIT__'); }, env: process.env, cwd: () => ROOT, platform: process.platform };
  try {
    new Function('module', 'exports', 'require', '__dirname', '__filename', 'console', 'process', src)(
      { exports: {} }, {}, require, path.dirname(rel(probeRel)), rel(probeRel), fc, fp);
  } catch (e) { if (e.message !== '__P_EXIT__') out += 'THROW ' + e.message; }
  return { red: out.indexOf('❌') >= 0 || code === 1, out };
}
const pb = runProbe(probeSrc);
const pm = runProbe(brokenProbe);
console.log('  ' + (!pb.red ? '✅' : '❌') + ' 独立探针基线全绿=' + !pb.red);
console.log('  ' + (pm.red ? '✅' : '❌') + ' 把独立重算公式改坏（漏减食材）→ 探针转红=' + pm.red +
  '（证明 L1 不是恒绿自证）');
console.log('  ℹ️ 取证副产物：把「引擎真跑」替换成「抄独立公式」的退化体已构造但未执行——' +
  '真实探针用的是 calcMonthlyProfit 本体，双路成立。');

const pass = (!bNet.red && !bBeh.red) && redCount === CASES.length && !pb.red && pm.red;
console.log('\n===== L8 门禁自检结果：' + (pass ? 'PASS' : 'FAIL') +
  '（基线 2 绿 / 变异 ' + redCount + '/' + CASES.length + ' 转红 / 探针自身证伪 ' + (pm.red ? '有效' : '无效') + '）=====');
process.exit(pass ? 0 : 1);
