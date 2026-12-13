// review/evidence/probe_r915_preview_stub.js —— R915 导入前预览：页面桩真跑
//
// 验什么（每条都要有反例对照，否则等于自说自话）：
//   ① 点「导入并看结果」后**不许落库**（confirm 必须为 false）
//   ② 预览必须报出：几行、几天、几行对不上卡、会不会覆盖
//   ③ 点「确认导入」才落库（confirm 必须为 true），且复用预览时的 rows（不重解析）
//   ④ diagnosis（表认不出）不得假装预览成功
//   ⑤ 选文件通道口径一致（也是先 false 后 true），且确认时不重复上传
//   ⑥ 反恒真：把 confirm 硬写成 true ⇒ ① 必须判红
const path = require('path');
const fs = require('fs');
const Module = require('module');
const ROOT = path.join(__dirname, '..', '..');
const PAGE = path.join(ROOT, 'pages/m3/dishreview/index.js');

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('✅ ' + name + (extra ? ' —— ' + extra : '')); }
  else { fail++; console.log('🔴 ' + name + (extra ? ' —— ' + extra : '')); }
};

const CALLS = [];
let MOCK = null;
let pageCfg = null;

// ---- 全局桩（必须在 require 页面之前全部就位）----
global.wx = {
  showToast() {}, hideLoading() {}, showLoading() {}, showModal() {},
  setNavigationBarTitle() {}, reportAnalytics() {},
  getStorageSync() { return ''; }, setStorageSync() {}, setClipboardData() {},
  createSelectorQuery: () => ({ select: () => ({ boundingClientRect() {}, exec() {} }) }),
  nextTick: (f) => f && f(), onNetworkStatusChange() {}, getNetworkType() {},
  cloud: { callFunction: async () => ({ result: {} }), uploadFile: async () => ({ fileID: 'cloud://fake' }) },
  chooseMessageFile: async () => ({ tempFiles: [{ name: 'a.xlsx', size: 1024, path: '/tmp/a.xlsx' }] }),
};
global.getApp = () => ({ globalData: { shop_id: 'shop_test', tier: 'full' } });
global.Page = (cfg) => { pageCfg = cfg; };
global.Component = () => {};
global.getCurrentPages = () => [];

const PAGE_HOOKS = {
  '/utils/api.js': {
    call: async (name, data) => { CALLS.push({ name, data }); return MOCK; },
    say() {}, toastError() {}, ensureShop: async () => {},
  },
  '/utils/paywall.js': { openPaywall() {} },
};
const origLoad = Module._load;
Module._load = function (req, parent) {
  if (parent && parent.filename === PAGE) {
    for (const k of Object.keys(PAGE_HOOKS)) if (req.endsWith(k)) return PAGE_HOOKS[k];
  }
  return origLoad.apply(this, arguments);
};
delete require.cache[PAGE];
require(PAGE);
Module._load = origLoad;

function mkPage() {
  const d = JSON.parse(JSON.stringify(pageCfg.data || {}));
  const p = Object.assign({}, pageCfg, { data: d, _alive: true, load: async () => {} });
  p.setData = function (o) { Object.assign(this.data, o); };
  return p;
}

(async () => {
  // ===== ① 粘贴通道：点导入必须只预览 =====
  const p1 = mkPage();
  const TEXT = '日期\t商品名称\t销量\t销售额\n'
    + '2026-12-01\t红烧肉\t30\t300\n2026-12-01\t宫保鸡丁\t20\t250\n'
    + '2026-12-02\t红烧肉\t28\t280\n2026-12-02\t新菜藤椒鱼\t5\t150';
  p1.setData({ importPasteText: TEXT });

  CALLS.length = 0;
  MOCK = {
    preview: { periodFrom: '2026-12-01', periodTo: '2026-12-02', bizDate: '2026-12-02',
      granularity: { days: 2 }, totals: { rows: 4 }, rows: [], unmatched: [] },
    cardCheck: { total: 3, matched: 2, missing: ['新菜藤椒鱼'], noCard: false },
    existing: { rows: 9, qty: 100, amountFen: 100000, from: '2026-12-01', to: '2026-12-02' },
  };
  await p1.onMenuImport();

  const first = CALLS[0] || {};
  check('① 点「导入并看结果」只预览，不落库（confirm=false）',
    CALLS.length === 1 && first.data && first.data.confirm === false,
    '调用 ' + CALLS.length + ' 次, confirm=' + (first.data && first.data.confirm));

  // ===== ② 预览必须报出四件事 =====
  const pv = p1.data.pv || {};
  check('② 预览报出「几行」', pv.rows === 4, 'rows=' + pv.rows);
  check('② 预览报出「几天」', pv.days === 2, 'days=' + pv.days);
  check('② 预览报出「几行对不上卡」', pv.missingN === 1, 'missingN=' + pv.missingN);
  check('② 预览报出「会不会覆盖」', pv.isCover === true && /9/.test(String(pv.coverText || '')),
    'isCover=' + pv.isCover + ', text=' + String(pv.coverText).slice(0, 34));
  check('② 文案里不得残留 {n} {d} 占位符（wxml 不替换，会原样漏屏）',
    !/\{[a-z]\}/i.test([pv.scaleText, pv.matchText, pv.coverText, pv.goText, pv.namesText].join('')),
    'scale="' + pv.scaleText + '" match="' + pv.matchText + '"');

  // ===== ③ 确认后才落库 =====
  CALLS.length = 0;
  MOCK = { written: 4 };
  await p1.onMenuConfirm();
  const cd = CALLS[0] || {};
  check('③ 点「确认导入」才落库（confirm=true）',
    CALLS.length === 1 && cd.data && cd.data.confirm === true,
    'confirm=' + (cd.data && cd.data.confirm));
  check('③ 落库复用预览时的行（不重新解析，行数一致）',
    !!(cd.data && cd.data.matrix && cd.data.matrix.rows && cd.data.matrix.rows.length === 5),
    'matrix.rows=' + (cd.data && cd.data.matrix && cd.data.matrix.rows && cd.data.matrix.rows.length));
  check('③ 落库成功后清掉预览（pv=null）', p1.data.pv === null, 'pv=' + p1.data.pv);

  // ===== ④ diagnosis 不得假装预览成功 =====
  const p2 = mkPage();
  p2.setData({ importPasteText: TEXT });
  CALLS.length = 0;
  MOCK = { diagnosis: { reason: 'missing_cols' } };
  await p2.onMenuImport();
  check('④ 表认不出（diagnosis）时不显示预览、给报错',
    p2.data.pv === null && !!p2.data.importErrText,
    'pv=' + p2.data.pv + ', err=' + String(p2.data.importErrText).slice(0, 22));

  // ===== ⑤ 选文件通道口径一致 =====
  const p3 = mkPage();
  CALLS.length = 0;
  MOCK = {
    preview: { periodFrom: '2026-12-01', periodTo: '2026-12-01', bizDate: '2026-12-01',
      granularity: { days: 1 }, totals: { rows: 3 }, rows: [] },
    cardCheck: { total: 3, matched: 3, missing: [], noCard: false },
    existing: null,
  };
  await p3.onMenuChooseFile();
  check('⑤ 选文件通道也是先预览（confirm=false）',
    CALLS.length === 1 && CALLS[0].data && CALLS[0].data.confirm === false,
    'confirm=' + (CALLS[0] && CALLS[0].data && CALLS[0].data.confirm));
  check('⑤ 选文件通道预览也落到了页面（pv 有值）', !!p3.data.pv, 'pv=' + !!p3.data.pv);
  check('⑤ 无旧数据时是「新增」而不是覆盖警告',
    p3.data.pv && p3.data.pv.isCover === false, 'isCover=' + (p3.data.pv && p3.data.pv.isCover));
  check('⑤ 单日表不显示「跨 N 天」（说"就这 N 天"）',
    /就这\s*1\s*天/.test(String((p3.data.pv || {}).scaleText || '')),
    'scaleText="' + ((p3.data.pv || {}).scaleText) + '"');

  CALLS.length = 0;
  MOCK = { written: 3 };
  // 🔴 R915b：这里**故意调 onMenuConfirm（预览卡上那颗唯一按钮）**，不直接调 onMenuConfirmFile。
  //   踩过的坑：wxml 只绑了 onMenuConfirm，而它当时只认粘贴通道的 _pendingRows ⇒
  //   老板「选文件 → 点确认」必然报"导入失败"（rows 是空的），文件通道实际走不通。
  //   从按钮入口真跑，才能证明"分发"这件事是通的。
  await p3.onMenuConfirm();
  check('⑤ 选文件通道点预览卡确认 ⇒ 自动分发到文件通道（不是粘贴通道）',
    CALLS.length === 1 && CALLS[0].data && CALLS[0].data.fileID === 'cloud://fake'
      && CALLS[0].data.confirm === true,
    'fileID=' + (CALLS[0] && CALLS[0].data && CALLS[0].data.fileID)
      + ', confirm=' + (CALLS[0] && CALLS[0].data && CALLS[0].data.confirm));

  // ⑤b：粘贴通道开工必须清掉文件通道暂存，否则下次粘贴会顶着上一张表的 fileID 走文件通道
  {
    const p4 = mkPage();
    p4._pendingFileID = 'cloud://stale';           // 模拟上一张表留下的残渣
    p4.setData({ importPasteText: TEXT });
    CALLS.length = 0;
    MOCK = {
      preview: { periodFrom: '2026-12-01', periodTo: '2026-12-01', granularity: { days: 1 },
        totals: { rows: 1 }, rows: [] },
      cardCheck: { total: 1, matched: 1, missing: [] }, existing: null,
    };
    await p4.onMenuImport();
    CALLS.length = 0;
    MOCK = { written: 1 };
    await p4.onMenuConfirm();
    check('⑤b 粘贴通道不会被上一张表的 fileID 串走（走 matrix 而不是 fileID）',
      !!(CALLS[0] && CALLS[0].data && CALLS[0].data.matrix) && !(CALLS[0] && CALLS[0].data && CALLS[0].data.fileID),
      'data 键=' + Object.keys((CALLS[0] && CALLS[0].data) || {}).join(','));
  }

  // ===== ⑥ 反恒真：把 confirm 硬改成 true ⇒ ① 必须判红 =====
  {
    const src = fs.readFileSync(PAGE, 'utf8');
    const GOOD = 'Object.assign({ confirm: false }, callData)';
    const BAD = 'Object.assign({ confirm: true }, callData)';
    const mutated = src.replace(GOOD, BAD);
    check('⑥ 反恒真锚点存在（confirm: false 唯一）',
      src.indexOf(GOOD) >= 0 && mutated !== src);

    // 判据必须锚在**方法定义体**里（`async _runPreview(` 之后），
    // 不能锚首次出现处 —— 首次是 onMenuImport 里的**调用**，压根不含 confirm。
    // （首版就踩了这个坑：切片从调用处开始，变异后照样判绿 = 假通过）
    const anchor = 'async _runPreview(';
    const okSrc = src.slice(src.indexOf(anchor), src.indexOf(anchor) + 900);
    check('⑥ 锚点取到的是方法定义体（含 confirm: false）',
      src.indexOf(anchor) > 0 && /confirm:\s*false/.test(okSrc),
      '锚位置=' + src.indexOf(anchor));
    const mutSeg = mutated.slice(mutated.indexOf(anchor), mutated.indexOf(anchor) + 900);
    check('⑥ 变异后「只预览」判据必须转红（守卫有分辨力）', !/confirm:\s*false/.test(mutSeg));
  }

  console.log('\n===== R915 预览页面桩：' + pass + ' 通过 / ' + fail + ' 失败 =====');
  process.exit(fail ? 1 : 0);
})();
