// review/evidence/probe_r916_export_table_stub.js —— R916 导出表 1「逐菜建议」结构实证
//
// 李老师原话：「导出表格 包括四个象限 菜品的处理意义和整改方法 这个要重新依托智库做三司会诊。
//   我觉得现在给的建议不适合，你原来提的什么 台柱子 等等也没有体现。」
//
// 两家会诊（豆包 议题C + 功夫）合起来的硬要求，逐条转成判据：
//   ① 7 列结构：菜名 / 角色 / 现状诊断 / 建议动作 / 调整原因 / 执行人 / 完成日期
//   ② 执行人、完成日期两列**系统恒留空**（严禁预填）
//   ③ 逐菜（不是整格一句话）：同一格里不同菜的动作必须不同
//   ④ 分层：只对重点菜逐菜给，其余给一行统计；且**明写**没给
//   ⑤ 本月结论**严禁无条件断言**（不许「建议本周主推」「优先处理 X」）
//   ⑥ 低样本必须带前提（「其中 N 道卖不到 10 份，分类仅供参考」）
//   ⑦ 用新名字（台柱子/忙活菜/潜力菜/鸡肋菜），不许残留明星/走量/占位
//   ⑧ 表 2 的动作列与表 1 同源（都走 _rowAdvice），不许还是格级 r.action
const path = require('path');
const Module = require('module');
const ROOT = path.join(__dirname, '..', '..');
const PAGE = path.join(ROOT, 'pages/m3/dishreview/index.js');

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('✅ ' + name + (extra ? ' —— ' + extra : '')); }
  else { fail++; console.log('🔴 ' + name + (extra ? ' —— ' + extra : '')); }
};

let captured = null;
let delivered = null;

global.wx = {
  showToast() {}, hideLoading() {}, showLoading() {}, showModal() {},
  setNavigationBarTitle() {}, reportAnalytics() {},
  getStorageSync() { return ''; }, setStorageSync() {}, setClipboardData() {},
  createSelectorQuery: () => ({ select: () => ({ boundingClientRect() {}, exec() {} }) }),
  nextTick: (f) => f && f(), onNetworkStatusChange() {}, getNetworkType() {},
  cloud: { callFunction: async () => ({ result: {} }), uploadFile: async () => ({ fileID: 'cloud://fake' }) },
};
global.getApp = () => ({ globalData: { shop_id: 'shop_test', tier: 'full', shop_name: '测试小馆' } });
let pageCfg = null;
global.Page = (cfg) => { pageCfg = cfg; };
global.Component = () => {};
global.getCurrentPages = () => [];

const PAGE_HOOKS = {
  '/utils/api.js': {
    call: async (name, payload) => { captured = { name, payload }; return { fileID: 'cloud://fake.xlsx' }; },
    say() {}, toastError() {}, ensureShop: async () => {},
  },
  '/utils/paywall.js': { openPaywall() {} },
  '/utils/exportFile.js': { deliver: (d) => { delivered = d; } },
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
  const p = Object.assign({}, pageCfg, { data: d, _alive: true });
  p.setData = function (o) {
    Object.keys(o).forEach((k) => {
      if (k.indexOf('.') > 0) {
        const seg = k.split('.');
        let cur = this.data;
        for (let i = 0; i < seg.length - 1; i++) cur = cur[seg[i]];
        cur[seg[seg.length - 1]] = o[k];
      } else this.data[k] = o[k];
    });
  };
  return p;
}

// —— 造数据 ——
//   ⚠️ 必须凑出四种角色**都有菜**，且**有一道低样本**（否则 ⑥ 的判据没有分辨力）。
const mkRow = (name, qty, cmYuan, amountYuan, marginPct, cat) => ({
  name, qty,
  grossFen: Math.round(cmYuan * qty * 100),
  amountFen: Math.round(amountYuan * 100),
  marginPct, hasMargin: true, category: cat || '热菜', dishKey: name,
});

// 热菜组（6 道，够 MIN_QUAD_N）：销量中位数与每份毛利额中位数决定四种角色
const ROWS = [
  mkRow('红烧肉', 120, 18, 120 * 48, 38),      // 高销 + 高毛利 ⇒ 台柱子
  mkRow('宫保鸡丁', 110, 16, 110 * 42, 38),    // 台柱子
  mkRow('酸辣土豆丝', 200, 3, 200 * 12, 25),   // 高销 + 低毛利 ⇒ 忙活菜
  mkRow('番茄蛋汤', 180, 2, 180 * 8, 25),      // 忙活菜
  mkRow('松鼠鳜鱼', 6, 60, 6 * 150, 40),       // 低销 + 高毛利 + 低样本 ⇒ 潜力菜
  mkRow('凉拌黄瓜', 5, 1, 5 * 6, 17),          // 低销 + 低毛利 + 低样本 ⇒ 鸡肋菜
];

const p = mkPage();
p.setData({ dineIn: ROWS, unmatched: [] });
const quad = p.buildQuadrant(ROWS);
p.setData({ quadrant: quad });

(async () => {
  await p.onExportQuadrant();

  const ok = !!captured && captured.name === 'exportData';
  check('① 导出确实发出去了（api.call 收到 exportData）', ok,
    ok ? '表数=' + (captured.payload.sheets || []).length : '没发出去');
  const s1 = (captured.payload.sheets || [])[0] || { header: [], rows: [] };
  const H = s1.header;
  const body = s1.rows;

  // ① 7 列结构
  check('① 表1 是 7 列，且列名与会诊定稿一致',
    H.length === 7 && H[0] === '菜名' && H[1] === '角色' && H[2] === '现状诊断'
      && H[3] === '建议动作' && H[4] === '调整原因' && H[5] === '执行人' && H[6] === '完成日期',
    'H=[' + H.join('|') + ']');

  // ② 每行长度必须是 7（长度不齐 ⇒ Excel 列会错位，打印出来串行）
  const badLen = body.filter((r) => r.length !== 7).length;
  check('② 每行都是 7 列（长度不齐会让 Excel 串列）', body.length > 0 && badLen === 0,
    body.length + ' 行，长度不对 ' + badLen + ' 行');

  // ③ 执行人 / 完成日期 恒留空（会诊死口径：系统严禁预填）
  const filledExec = body.filter((r) => String(r[5] || '') !== '' || String(r[6] || '') !== '').length;
  check('③ 执行人、完成日期两列全部留空（系统严禁预填）', filledExec === 0,
    '被填了的行数=' + filledExec);

  // ④ 新名字：四个区块头必须用台柱子/忙活菜/潜力菜/鸡肋菜
  const flat = body.map((r) => String(r[0] || '') + '|' + String(r[1] || '') + '|'
    + String(r[2] || '') + '|' + String(r[3] || '') + '|' + String(r[4] || '')).join('\n');
  const hasNew = /台柱子/.test(flat) && /忙活菜/.test(flat) && /潜力菜/.test(flat) && /鸡肋菜/.test(flat);
  check('④ 四个角色用会诊定名（台柱子/忙活菜/潜力菜/鸡肋菜）', hasNew,
    hasNew ? '四名全在' : '缺名（见下）');
  const oldNames = ['明星', '走量', '占位菜'].filter((w) => flat.indexOf(w) >= 0);
  check('④b 不残留旧名（明星/走量/占位菜）', oldNames.length === 0,
    oldNames.length ? '残留：' + oldNames.join('、') : '无残留');

  // ⑤ 逐菜：**诊断句必须逐菜不同**（这是旧版与新版最本质的差别）
  //   ⚠️ 注意口径：动作句是**按角色固定的文案**（豆包议题C 列4：「逐菜匹配固定动作…不允许动态生成」）
  //     ⇒ 同格的菜拿到同一句动作是**设计意图**，不是缺陷。真正的"逐菜"体现在诊断与原因带各自的数字。
  //     我最初把判据写成"动作必须各不相同"，那是把会诊要求读反了，已按原文修正。
  const diagCells = body.filter((r) => String(r[2] || '').length > 10).map((r) => String(r[2]));
  const diagUniq = new Set(diagCells);
  check('⑤ 现状诊断逐菜不同（旧版同格 20 道菜共用一句格级文案）',
    diagCells.length >= 2 && diagUniq.size === diagCells.length,
    diagCells.length + ' 条诊断，去重后 ' + diagUniq.size + ' 条');

  // ⑤c 动作按角色固定（防有人日后改成"AI 现编"）—— 同角色动作必须完全一致
  //   ⚠️ 只比较**非低样本**行：低样本菜的动作刻意与同角色正常菜不同（「先不动，再看一个月」），
  //     把它算进来必然假红 —— 这不是代码缺陷，是判据没区分两类行。
  const actByRole = {};
  let actFixed = true;
  body.forEach((r) => {
    const role = String(r[1] || ''); const act = String(r[3] || '');
    if (!role || !act) return;
    if (/^（本月卖不到/.test(act)) return;          // 低样本行走自己的规则，不参与本判据
    if (!actByRole[role]) actByRole[role] = act;
    else if (actByRole[role] !== act) actFixed = false;
  });
  check('⑤c 同角色的动作句完全一致（固定文案库，禁止动态生成）', actFixed,
    '角色数=' + Object.keys(actByRole).length);

  // ⑤d 低样本菜的动作必须带"先观察"前缀（不能跟正常菜给同样的强动作）
  const lowRows1 = body.filter((r) => /^（本月卖不到/.test(String(r[3] || '')));
  check('⑤d 低样本菜的动作带「先观察」前缀（不改结论只标前提）', lowRows1.length > 0,
    '带前缀 ' + lowRows1.length + ' 道');
  const withQty = diagCells.filter((s) => /卖\s*\d+\s*份/.test(s)).length;
  const withCm = diagCells.filter((s) => /每份赚\s*-?\d+(?:\.\d+)?\s*元/.test(s)).length;
  check('⑤b 现状诊断带真实数字（卖 N 份 / 每份赚 X 元）',
    diagCells.length > 0 && withQty === diagCells.length && withCm === diagCells.length,
    diagCells.length + ' 条诊断，带份数 ' + withQty + ' 条，带每份毛利 ' + withCm + ' 条');
  // ⑥ 严禁无条件断言
  const banned = ['建议本周主推', '优先处理', '长期不赚钱'];
  const hit = banned.filter((w) => flat.indexOf(w) >= 0);
  check('⑥ 没有无条件主推/砍菜断言（建议本周主推 / 优先处理 / 长期不赚钱）',
    hit.length === 0, hit.length ? '命中：' + hit.join('、') : '三句旧断言全无');

  // ⑦ 低样本必须带前提（造的数据里有 2 道卖不到 10 份）
  const lowLine = body.filter((r) => /卖不到\s*10\s*份|卖出不到\s*10\s*份|样本/.test(String(r[0] || ''))).length;
  check('⑦ 低样本带前提（造的数据里 2 道卖不到 10 份，结论必须点出来）', lowLine > 0,
    '命中低样本提示行 ' + lowLine + ' 行');

  // ⑧ 表 2 动作列必须与表 1 同源（_rowAdvice），不是格级 r.action
  const s2 = (captured.payload.sheets || [])[1] || { header: [], rows: [] };
  const advActs = new Set(s2.rows.map((r) => String(r[5] || '')));
  check('⑧ 表2「建议动作」列与表1 同源（_rowAdvice，同口径不同表）',
    s2.rows.length > 0 && [...advActs].every((a) => /^(（本月卖不到|放菜单头版|挪到|换实拍图|先挪到)/.test(a)),
    s2.rows.length + ' 行，distinct 动作 ' + advActs.size + ' 种');

  // ⑨ 表 2 的备注列必须把低样本写出来（不许只在表 1 说）
  const noteLow = s2.rows.filter((r) => /样本不足/.test(String(r[7] || ''))).length;
  check('⑨ 表2 备注列写明低样本（一菜一行全量给的那张也要标）', noteLow > 0,
    '备注里标了 ' + noteLow + ' 道');

  // ⑩ 每个出现的角色区块都必须有"处理意见"（不许出现只报数量、一句建议都没有的格）
  //   这条是自我复核发现的真缺陷：focusPool = cut10+potential3+traffic2 ⇒ 台柱子一道都不进池，
  //   原样上线老板会看到「【台柱子（8 道）】本格另有 8 道未逐条给建议」—— 最挣钱的格反而最空白。
  const roleBlocks = ['台柱子', '忙活菜', '潜力菜', '鸡肋菜'];
  const blockNoAdvice = roleBlocks.filter((role) => {
    const i = body.findIndex((r) => String(r[0] || '').indexOf('【' + role) === 0);
    if (i < 0) return false;                       // 该角色本批没菜，跳过
    // 从区块头往下找到下一个区块头/空行分隔
    let j = i + 1;
    while (j < body.length && String(body[j][0] || '').indexOf('【') !== 0
      && String(body[j][0] || '') !== '') j++;
    const seg = body.slice(i + 1, j);
    // 有内容 = 逐菜行（第4列有动作）或整体原则行
    return !seg.some((r) => String(r[3] || '').length > 10
      || /整体处理原则/.test(String(r[0] || '')));
  });
  check('⑩ 每个有菜的象限都给了处理意见（不许只有数量、没有结论）',
    blockNoAdvice.length === 0,
    blockNoAdvice.length ? '没意见的格：' + blockNoAdvice.join('、') : '四格都有');

  // ⑤e 金额量纲：文案里的「每份赚 X 元」必须带两位小数（分→元的证据）
  //   🔴 这是 R916 自查抓到的真 bug：cmFen/cmMid 单位是**分**，直接拼进文案会印出
  //     「每份赚 300 元」（实际 3.00 元）—— 差 100 倍。整数元恰好只在少数情况下出现，
  //     所以判据用「必须匹配 \d+\.\d{2}」，整数形式一律判红。
  const cmTexts = diagCells.map((s) => (s.match(/每份赚\s*(-?\d+(?:\.\d+)?)\s*元/g) || [])).flat();
  const badCm = cmTexts.filter((t) => !/\d+\.\d{2}\s*元/.test(t));
  check('⑤e 「每份赚 X 元」的量纲是元且保留两位小数（分→元只转一次）',
    cmTexts.length > 0 && badCm.length === 0,
    cmTexts.length + ' 处金额，量纲可疑 ' + badCm.length + ' 处'
      + (badCm.length ? '：' + badCm.slice(0, 3).join(' / ') : ''));

  // ⑤f 低样本菜不许"自相矛盾"：说了「先不动」就不能再给动作
  //   🔴 也是 R916 自查抓到的：原写法是「（卖不到 10 份）先观察，暂不做调整。」**再拼**正常动作
  //     ⇒ 同一格前后两句打架。低样本只许给观察句。
  const lowActs = body.filter((r) => /样本太少|卖不到\s*\d+\s*份/.test(String(r[3] || '')))
    .map((r) => String(r[3]));
  const contradictory = lowActs.filter((a) => /(换实拍图|挪到菜单|放菜单头版|进下架评审)/.test(a));
  check('⑤f 低样本菜的动作不自相矛盾（说了"先不动"就不再给具体动作）',
    contradictory.length === 0,
    lowActs.length + ' 条低样本动作，自相矛盾 ' + contradictory.length + ' 条');

  console.log('\n===== R916 导出表结构页面桩：' + pass + ' 通过 / ' + fail + ' 失败 =====');
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.log('🔴 探针自身异常：' + (e && e.message));
  console.log(e && e.stack);
  process.exit(1);
});
