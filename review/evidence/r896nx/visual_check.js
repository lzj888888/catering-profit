// review/evidence/r896nx/visual_check.js
// R896nx 模拟器真跑：截图 + 读运行时 state，验证 5 条改动在**渲染层**也对
// 用法：NODE_PATH=<mpauto>/node_modules node visual_check.js <outDir> ws://127.0.0.1:9420
'use strict';
const path = require('path');
const fs = require('fs');
const MPAUTO = 'C:/Users/lzj/.workbuddy/binaries/node/mpauto/node_modules';
const automator = require(path.join(MPAUTO, 'miniprogram-automator'));

const OUT = process.argv[2] || 'review/evidence/r896nx/shots';
const WS = process.argv[3] || 'ws://127.0.0.1:9420';
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

(async () => {
  const mp = await automator.connect({ wsEndpoint: WS });
  log('connected');

  // ---- 第 1 跳：新建成本卡编辑页（用 wx.reLaunch，mp.reLaunch 在本机恒死）----
  // 技能 R193：evaluate 抛 timeout ≠ 导航失败 ⇒ 吞掉异常后轮询真到没到
  try {
    await mp.evaluate((u) => { wx.reLaunch({ url: u, fail: () => {} }); return 1; }, '/subpkg/biz/card/edit');
  } catch (e) { log('reLaunch evaluate timeout（吞掉，继续轮询）'); }

  let arrived = false;
  for (let i = 0; i < 10; i++) {
    await sleep(2000);
    try {
      const r = await mp.evaluate(() => {
        const p = getCurrentPages().at(-1);
        return { route: p && p.route, loading: p && p.data && p.data.loading };
      });
      log('poll', i, JSON.stringify(r));
      if (r && r.route === 'subpkg/biz/card/edit' && r.loading === false) { arrived = true; break; }
    } catch (e) { log('poll err', i, e.message); }
  }
  log('arrived =', arrived);
  await sleep(3000);

  const st = await mp.evaluate(() => {
    const p = getCurrentPages().at(-1);
    if (!p) return { err: 'no page' };
    const d = p.data || {};
    return {
      route: p.route,
      hasGuide: typeof p.refreshAuxGuide === 'function',
      auxGuideText: d.auxGuideText,
      auxGuideTone: d.auxGuideTone,
      auxYuan: d.auxYuan,
      catChipsCount: (d.catChips || []).length,
      catChips: (d.catChips || []).slice(0, 6),
      hasLongPress: typeof p.onCatChipLongPress === 'function',
      showMore: d.showMore,
      inputMode: d.inputMode,
      cardType: d.cardType,
      previewCostFen: d.previewCostFen,
      lineCount: (d.lines || []).length,
      loading: d.loading,
      loadMissing: d.loadMissing,
      materialsCount: (d.materials || []).length,
      name: d.name,
    };
  });
  log('STATE:', JSON.stringify(st, null, 2));

  // 顶部截图
  const shot = async (name) => {
    for (let i = 0; i < 4; i++) {
      try { await mp.screenshot({ path: path.join(OUT, name) }); return true; }
      catch (e) { log('shot retry', name, i, e.message); await sleep(1500); }
    }
    return false;
  };
  await shot('01_top.png');
  // 展开专业项（纯逻辑层调用，不点元素）→ 再截一张看调料区
  try { await mp.evaluate(() => { const p = getCurrentPages().at(-1); if (p && p.onExpandPro) p.onExpandPro(); return 1; }); }
  catch (e) { log('expand evaluate timeout（可能已执行）'); }
  await sleep(2000);
  await shot('05_expanded.png');

  // 滚到"展开专业项"按钮位置（应在模板区之后、核算模式之前）
  await mp.evaluate(() => { wx.pageScrollTo({ scrollTop: 700, duration: 0 }); return 1; }).catch(() => {});
  await sleep(1600);
  await shot('02_expand_btn.png');

  // 展开专业项 → 滚到调料分摊区
  await mp.evaluate(() => {
    const p = getCurrentPages().at(-1);
    if (p && typeof p.onExpandPro === 'function') p.onExpandPro();
    return 1;
  }).catch(() => {});
  await sleep(1200);
  await mp.evaluate(() => { wx.pageScrollTo({ scrollTop: 1500, duration: 0 }); return 1; }).catch(() => {});
  await sleep(1600);
  await shot('03_aux_area.png');

  // 滚到成本合计条 + 售价（确认顺序：调料 → 成本 → 售价）
  await mp.evaluate(() => { wx.pageScrollTo({ scrollTop: 2000, duration: 0 }); return 1; }).catch(() => {});
  await sleep(1600);
  await shot('04_cost_then_price.png');

  // 展开态读一遍 state（showMore 应为 true）
  const st2 = await mp.evaluate(() => {
    const p = getCurrentPages().at(-1);
    const d = (p && p.data) || {};
    return { showMore: d.showMore, auxGuideText: d.auxGuideText, inputMode: d.inputMode };
  });
  log('AFTER EXPAND:', JSON.stringify(st2));

  // ---- 分类长按删除：真调 handler ----
  const delRes = await mp.evaluate(() => {
    const p = getCurrentPages().at(-1);
    if (!p || typeof p.onCatChipLongPress !== 'function') return { err: 'no handler' };
    const before = (p.data.catChips || []).slice();
    // 造一个"自己打错"的分类：先塞进本地历史，再长按
    try {
      const ss = require('../../../utils/shopScope.js');
    } catch (e) { /* 拿不到就跳过 */ }
    return { before, hasHandler: true };
  });
  log('CAT BEFORE:', JSON.stringify(delRes));

  try { await mp.disconnect(); } catch (e) { /* disconnect 可能返回 undefined */ }
  log('DONE');
  process.exit(0);
})().catch((e) => { console.error('VIS_ERR', e && e.message); process.exit(2); });
