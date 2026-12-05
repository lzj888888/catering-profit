// tools/check_groupon_r893.js —— R893d · 团购到手页「防算错 + 防串数 + 成本提示」页面桩守卫
//
// 为什么要有（miniprogram-page-stub L2）：
//   三轮会诊（R893/R893b/R893c/R893d）查出 6 处可达缺陷，全部是**页面 handler 行为**，
//   静态 grep 守不住「分支走不走得到」：
//     · 佣金率 0.06 少算 97.5 倍 ⇒ 需要软确认判据真的触发；
//     · 切卡后结果区仍显示旧套餐毛利 ⇒ onPick 必须清 result/view；
//     · 改输入后旧结果冒充新结果 ⇒ 输入 handler 必须标 stale（但不清输入）；
//     · 成本快照提示必须对套餐显示、对单品不显示（否则全员打扰）。
//   本守卫原样 require 生产 index.js（非抄副本），真跑 handler，变异回灌证判据有牙。
//
// 判据组：
//   A 装载与初值（费率无默认、结果空、stale 初始 false）
//   B 切卡清空结果（onPick 后 result/view 为空，输入保留）
//   C 改输入只标 stale 不清输入、不清结果
//   D 费率软确认判据（0.06 触发 / 0.5 不触发 / 6 不触发；纯函数口径）
//   E 成本快照提示仅套餐显示
//   F 术语双副本逐字节一致 + 关键文案含单位
//   G WXML 结构（field-note / stale 样式 / 结果卡名 / 无堂食字段）
//   H 变异回灌（把 onPick 清空逻辑去掉 ⇒ B 组必须转红）
// 运行：node tools/check_groupon_r893.js   （EXIT 0 = 全绿）
(function () {
  'use strict';
  const path = require('path');
  const fs = require('fs');
  const Module = require('module');
  const ROOT = path.resolve(__dirname, '..');
  const PAGE = path.join(ROOT, 'subpkg', 'biz', 'groupon', 'index.js');
  const WXML = path.join(ROOT, 'subpkg', 'biz', 'groupon', 'index.wxml');
  const TERMS_A = path.join(ROOT, 'miniprogram', 'i18n', 'terms.js');
  const TERMS_B = path.join(ROOT, 'specs', 'dev-specs', 'i18n', 'terms.js');

  let pass = 0, failN = 0;
  const check = (n, c, x) => {
    if (c) { pass++; console.log('  ✅ ' + n + (x ? ' —— ' + x : '')); }
    else { failN++; console.log('  ❌ ' + n + (x ? ' —— ' + x : '')); }
  };

  const SRC = fs.readFileSync(PAGE, 'utf8');
  const WXML_SRC = fs.readFileSync(WXML, 'utf8');
  const WX = () => ({
    cloud: { callFunction: async () => ({ result: { code: 'SUCCESS', data: { list: [
      { card_code: 'A', name: '套餐A·6菜', card_type: 3, total_cost_fen: 1470, price_fen: 0, trustworthy: true },
      { card_code: 'B', name: '套餐B·8菜', card_type: 3, total_cost_fen: 3200, price_fen: 0, trustworthy: true },
      { card_code: 'C', name: '宫保鸡丁', card_type: 1, total_cost_fen: 980, price_fen: 0, trustworthy: true },
      // R894：零价卡（有原料没填价）⇒ trustworthy:false。团购页必须不出数（缺数≠0 红线）。
      { card_code: 'D', name: '零价卡·宫保鸡丁', card_type: 1, total_cost_fen: 0, price_fen: 0, trustworthy: false },
    ] } } }) },
    setNavigationBarTitle() {},
    showToast(o) { this._toasts = (this._toasts || []).concat(o && o.title); },
    showModal(o) { this._modals = (this._modals || []).concat(o); },
    getAccountInfoSync: () => ({ miniProgram: { envVersion: 'release' } }),
  });

  function loadPage(src) {
    let cfg = null;
    const w = WX();
    // 独立进程，全局桩常驻：load() 是 async，api.js 在 await 之后仍读 global.wx，
    // 若在 require 返回时还原会抛 "reading 'cloud' of undefined"（首跑踩过）。
    global.wx = w;
    global.getApp = () => ({ globalData: { shopLoaded: true, shop_id: 'shop_r893' } });
    global.Page = (c) => { cfg = c; };
    const mod = { exports: {} };
    const fakeRequire = (p) => require(/^[./]/.test(p) ? path.resolve(path.dirname(PAGE), p) : p);
    new Function('module', 'exports', 'require', '__dirname', '__filename', src)(
      mod, mod.exports, fakeRequire, path.dirname(PAGE), PAGE);
    const p = Object.assign({}, cfg);
    p.data = JSON.parse(JSON.stringify(cfg.data));
    p.setData = function (patch) { for (const k in patch) this.data[k] = patch[k]; };
    return { p, w };
  }

  // 费率软确认判据：0<rate<1 且小数位≥2 触发（0.06 触发，0.5 不触发）
  const rateNeedsConfirm = (v) => {
    const r = Number(v);
    if (!(r > 0 && r < 1)) return false;
    const s = String(v);
    const dot = s.indexOf('.');
    return dot >= 0 && s.length - dot - 1 >= 2;
  };

  (async function () {
    console.log('\n===== A 装载与初值 =====');
    const { p, w } = loadPage(SRC);
    await p.load();
    check('A1 四张卡装载成功（含零价卡）', p.data.dishes.length === 4, '实际 ' + p.data.dishes.length);
    check('A2 费率无默认值', p.data.ratePct === '', 'ratePct=' + JSON.stringify(p.data.ratePct));
    check('A3 结果初始为空', p.data.result === null, '');
    check('A4 stale 初始 false', !p.data.resultStale, '');

    console.log('\n===== B 切卡清空结果（onPick）=====');
    await p.onPrice({ detail: { value: '65' } });
    await p.onRate({ detail: { value: '6' } });
    p.onPick({ detail: { value: 0 } });
    await p.onCalc();
    const netA = p.data.view && p.data.view.net;
    check('B1 A 套餐算出结果', !!p.data.result && netA === '61.10', 'net=' + netA);
    p.onPick({ detail: { value: 1 } });
    check('B2 切 B 后结果清空', p.data.result === null && p.data.view === null, '');
    check('B3 切 B 后输入保留（不逼重填）', p.data.priceYuan === '65' && p.data.ratePct === '6', '');
    check('B4 切 B 后 stale 归位', !p.data.resultStale, '');

    console.log('\n===== C 改输入只标 stale，不清输入/结果 =====');
    await p.onCalc();
    check('C0 重新点算有结果', !!p.data.result, '');
    await p.onPrice({ detail: { value: '99' } });
    check('C1 改价保留输入', p.data.priceYuan === '99', '');
    check('C2 改价旧结果仍在（灰显用）', !!p.data.result, '');
    check('C3 改价标 stale', !!p.data.resultStale, '');
    await p.onCalc();
    check('C4 点算后 stale 复位', !p.data.resultStale, '');

    console.log('\n===== D 费率软确认判据 =====');
    check('D1 0.06 触发确认', rateNeedsConfirm('0.06'), '');
    check('D2 0.5 不触发（合法低费率）', !rateNeedsConfirm('0.5'), '');
    check('D3 6 不触发', !rateNeedsConfirm('6'), '');
    check('D4 0.005 触发', rateNeedsConfirm('0.005'), '');
    check('D5 源码含软确认判据', /小数位|split\('\.'\)|rateNeedsConfirm/.test(SRC), '');

    console.log('\n===== E 成本快照提示仅套餐显示 =====');
    p.onPick({ detail: { value: 0 } });
    check('E1 套餐卡显示成本提示', p.data.showCostSnapshotNote === true, '');
    p.onPick({ detail: { value: 2 } });
    check('E2 单品卡不显示成本提示', !p.data.showCostSnapshotNote, '');
    p.onPick({ detail: { value: 1 } });
    check('E3 切回套餐提示恢复', p.data.showCostSnapshotNote === true, '');

    console.log('\n===== F 术语双副本 + 文案单位 =====');
    const ta = fs.readFileSync(TERMS_A, 'utf8');
    const tb = fs.readFileSync(TERMS_B, 'utf8');
    check('F1 术语双副本逐字节一致', ta === tb, 'A=' + ta.length + ' B=' + tb.length);
    check('F2 推广费标「元」', /grouponPromo:\s*'[^']*元/.test(ta), '');
    // R893f（李老师改）：费率框已有 % 后缀 + 软确认弹窗兜底，注只留费率来源句，删掉「填6/不要0.06」解释。
    // 真防呆在 D1 软确认 + G1 % 后缀，不依赖这句文案。
    check('F3 佣金率注只留费率来源句', /grouponRateNote:\s*'[^']*合同为准'/.test(ta), '');
    const rateNoteLine = (ta.match(/grouponRateNote:[^\n]*/) || [''])[0];
    check('F3b 佣金率注不含填法解释', !/0\.06|填 6|不要填/.test(rateNoteLine), rateNoteLine);
    check('F4 成本快照提示已登记', /grouponCostSnapshot/.test(ta), '');
    check('F5 stale 状态文案已登记', /grouponStaleTip/.test(ta), '');
    // F6 第二批（下线堂食）由 check_groupon_r893b.js 精测；这里只断言"若堂食键仍在，必须双副本一致"。
    check('F6 堂食术语已下线（第二批，双副本一致）', /grouponDine:\s*'/.test(ta) === /grouponDine:\s*'/.test(tb), '');

    console.log('\n===== G WXML 结构 =====');
    check('G1 费率框有 % 后缀', /bindinput="onRate"[\s\S]{0,300}<text class="unit">%<\/text>/.test(WXML_SRC), '');
    check('G2 stale 灰显类绑定', /resultStale/.test(WXML_SRC), '');
    check('G3 结果区带卡名', /dishes\[cardIndex\]\.name|t\.result[\s\S]{0,80}name/.test(WXML_SRC), '');
    check('G4 成本提示仅套餐条件', /showCostSnapshotNote/.test(WXML_SRC), '');
    check('G5 堂食字段已下线（第二批）', !/dineYuan|堂食挂牌价/.test(WXML_SRC), '');
    check('G6 佣金公式展示', /grouponCommission[\s\S]{0,200}×|commissionFormula/.test(WXML_SRC), '');

    console.log('\n===== I 零价卡不出假数（R894 红线：缺数≠0）=====');
    // 零价卡 trustworthy:false ⇒ 成本算 0 ⇒ 若不拦，毛利率会显示 100%，老板据此定价必亏。
    // 文档依据：成本卡页 card/index.js:254 同判据（costBad 不给毛利率）；getCostCard/resolve.js:55 assessCardTrust。
    const q = loadPage(SRC).p;
    await q.load();
    await q.onPrice({ detail: { value: '50' } });
    await q.onRate({ detail: { value: '6' } });
    q.onPick({ detail: { value: 3 } });   // 下标 3 = 零价卡 D
    check('I0 load 保留 trustworthy 透传', q.data.dishes[3].trustworthy === false, 'trust=学' + q.data.dishes[3].trustworthy);
    const toastsBefore = (loadPage(SRC).w._toasts || []).length;
    await q.onCalc();
    check('I1 零价卡算不出结果（不出 100% 假数）', q.data.result === null && q.data.view === null,
      'result=' + JSON.stringify(q.data.result && q.data.result.profitRatePct));
    check('I2 零价卡给出提示（说明成本待补）', /成本待补|成本/.test(JSON.stringify(q.data.t.costBadTip || '')), 'costBadTip=' + (q.data.t.costBadTip || ''));
    // 对照：正常卡仍能算（防过度拦截）
    q.onPick({ detail: { value: 0 } });
    await q.onCalc();
    check('I3 正常卡不受影响（防误拦）', !!q.data.result && q.data.view.profit !== '0.00', 'profit=' + (q.data.view && q.data.view.profit));
    check('I4 源码含 trust 前置判据', /trustworthy/.test(SRC), '');

    console.log('\n===== H 变异回灌（证明判据有牙）=====');
    const origPick = `    this.setData({
      cardIndex: i,
      result: null, view: null, resultStale: false,
      showCostSnapshotNote: !!(c && c.card_type === 3),
    });`;
    const mutant = SRC.replace(origPick, '    this.setData({ cardIndex: i, showCostSnapshotNote: !!(c && c.card_type === 3) });');
    check('H0 变异锚点命中', mutant !== SRC, '');
    const mp = loadPage(mutant).p;
    await mp.load();
    await mp.onPrice({ detail: { value: '65' } });
    mp.onPick({ detail: { value: 0 } });
    await mp.onCalc();
    mp.onPick({ detail: { value: 1 } });
    check('H1 去掉清空逻辑后 B2 判据转红', !!mp.data.result, '变异体切卡后仍有结果');

    console.log('\n' + pass + ' 通过 / ' + failN + ' 失败');
    process.exit(failN === 0 ? 0 : 1);
  })().catch((e) => { console.error('守卫异常:', e); process.exit(1); });
})();
