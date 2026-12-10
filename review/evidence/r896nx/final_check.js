// review/evidence/r896nx/final_check.js
// R896nx 最终验收：模拟器真跑（读 state + 真触发 + 截图）
// 顺序原则（技能登记）：写操作之后的 screenshot 必超时 ⇒ 截图尽量前置，写操作放后。
'use strict';
const path = require('path');
const fs = require('fs');
const MPAUTO = 'C:/Users/lzj/.workbuddy/binaries/node/mpauto/node_modules';
const automator = require(path.join(MPAUTO, 'miniprogram-automator'));

const OUT = process.argv[2] || 'review/evidence/r896nx/final';
const WS = process.argv[3] || 'ws://127.0.0.1:9420';
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const chk = (name, ok, detail) => {
  results.push({ name, ok: !!ok, detail: detail == null ? '' : String(detail) });
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail != null ? ' —— ' + detail : ''));
};

(async () => {
  const mp = await automator.connect({ wsEndpoint: WS });
  console.log('connected');

  const shot = async (name) => {
    for (let i = 0; i < 3; i++) {
      try { await mp.screenshot({ path: path.join(OUT, name) }); return true; }
      catch (e) { await sleep(1500); }
    }
    return false;
  };

  // ---- 导航（evaluate 超时≠失败，轮询确认）----
  try { await mp.evaluate((u) => { wx.reLaunch({ url: u, fail: () => {} }); return 1; }, '/subpkg/biz/card/edit'); }
  catch (e) { console.log('reLaunch timeout（吞掉）'); }
  let ok = false;
  for (let i = 0; i < 12; i++) {
    await sleep(2000);
    try {
      const r = await mp.evaluate(() => { const p = getCurrentPages().at(-1); return { route: p && p.route, loading: p && p.data && p.data.loading }; });
      if (r && r.route === 'subpkg/biz/card/edit' && r.loading === false) { ok = true; break; }
    } catch (e) { /* 继续轮询 */ }
  }
  chk('A. 页面到位且加载完成', ok);
  if (!ok) { console.log('导航失败，终止'); process.exit(3); }
  await sleep(2500);

  // ---- 截图 1：初始态（看按钮位置 + 顶部文案）----
  const s1 = await shot('01_initial.png');
  chk('B. 初始态截图', s1);

  // ---- 读初始 state ----
  const st = await mp.evaluate(() => {
    const p = getCurrentPages().at(-1); const d = p.data || {};
    return {
      route: p.route, loading: d.loading, loadMissing: d.loadMissing,
      auxGuideText: d.auxGuideText, auxGuideTone: d.auxGuideTone, auxYuan: d.auxYuan,
      catChips: d.catChips, lineCount: (d.lines || []).length, materialsCount: (d.materials || []).length,
      showMore: d.showMore, inputMode: d.inputMode, cardType: d.cardType,
      hasLongPress: typeof p.onCatChipLongPress === 'function',
      hasRefresh: typeof p.refreshAuxGuide === 'function',
    };
  });
  console.log('STATE:', JSON.stringify(st, null, 1));

  chk('C. 调料提示已显示（无调料行 ⇒ 填这）', /葱姜蒜辣椒/.test(st.auxGuideText || ''), st.auxGuideText);
  chk('D. 初始不警示（tone 非 warn）', st.auxGuideTone !== 'warn', st.auxGuideTone);
  chk('E. 分类候选已加载', (st.catChips || []).length > 0, (st.catChips || []).length + ' 个');
  chk('F. 长按删除方法存在', st.hasLongPress);
  chk('G. 原料档案已加载', st.materialsCount > 0, st.materialsCount + ' 个');
  chk('H. 默认新手模式、未展开', st.inputMode === 'novice' && st.showMore === false, st.inputMode + '/' + st.showMore);

  // ---- 真触发：加一行"盐" → 提示应变成"填 0" ----
  const r1 = await mp.evaluate(() => {
    const p = getCurrentPages().at(-1);
    const lines = (p.data.lines || []).slice();
    lines[0] = Object.assign({}, lines[0], { material_name: '盐', qty: 5 });
    p.setData({ lines });
    if (p.refreshAuxGuide) p.refreshAuxGuide();
    return { text: p.data.auxGuideText, tone: p.data.auxGuideTone };
  }).catch((e) => ({ err: e.message }));
  chk('I. 录了「盐」⇒ 提示改「填 0 就行」', /填 0 就行/.test(r1.text || ''), JSON.stringify(r1));

  // ---- 真触发：再填调料金额 → 应警示"会算两遍" ----
  const r2 = await mp.evaluate(() => {
    const p = getCurrentPages().at(-1);
    p.setData({ auxYuan: '2.5' });
    if (p.refreshAuxGuide) p.refreshAuxGuide();
    return { text: p.data.auxGuideText, tone: p.data.auxGuideTone };
  }).catch((e) => ({ err: e.message }));
  chk('J. 有调料又填了钱 ⇒ 橙字「会算两遍」', /会算两遍/.test(r2.text || '') && r2.tone === 'warn', JSON.stringify(r2));

  // ---- 真触发：分类长按删除（自己打错的）----
  const r3 = await mp.evaluate(() => {
    const p = getCurrentPages().at(-1);
    if (!p.onCatChipLongPress) return { err: 'no handler' };
    // 先塞一个"自己打错"的分类进本地历史，再长按删它
    const key = 'm3_dish_cats_shop_' + ((getApp().globalData && getApp().globalData.shop_id) || '');
    let hist = [];
    try { hist = wx.getStorageSync(key) || []; } catch (e) { hist = []; }
    if (!Array.isArray(hist)) hist = [];
    const fake = '凉蔡（测试）';
    if (hist.indexOf(fake) < 0) hist.push(fake);
    try { wx.setStorageSync(key, hist); } catch (e) { /* ignore */ }
    p.setData({ catChips: p.buildCatChips ? p.buildCatChips(p.data.category) : p.data.catChips });
    // ⚠️ 首版这里判红过一次，是**脚本的错**不是功能的错：
    //   `onCatChipLongPress` 里弹 `wx.showModal`，确认回调是**异步**的 ⇒ 同一 tick 读 storage 必然还在。
    //   ⇒ 临时把 showModal 换成同步确认，再读（真机上用户点「删除」走的就是这个 success 分支）。
    const origModal = wx.showModal;
    let modalCalled = false;
    wx.showModal = (o) => { modalCalled = true; if (o && o.success) o.success({ confirm: true }); };
    try { p.onCatChipLongPress({ currentTarget: { dataset: { cat: fake } } }); }
    finally { wx.showModal = origModal; }
    let after = [];
    try { after = wx.getStorageSync(key) || []; } catch (e) { after = []; }
    return { inHistAfter: (after || []).indexOf(fake) >= 0, key, modalCalled };
  }).catch((e) => ({ err: e.message }));
  chk('K. 长按弹确认 + 确认后从历史移除', r3 && r3.modalCalled === true && r3.inHistAfter === false, JSON.stringify(r3));

  // ---- 展开专业项（写操作，放最后）----
  const r4 = await mp.evaluate(() => {
    const p = getCurrentPages().at(-1);
    if (p.onExpandPro) p.onExpandPro();
    return { showMore: p.data.showMore };
  }).catch((e) => ({ err: e.message }));
  chk('L. 展开专业项生效（开关）', r4 && r4.showMore === true, JSON.stringify(r4));

  // 展开后尝试截图（可能超时，失败不判红）
  await sleep(1800);
  const s2 = await shot('02_expanded.png');
  console.log('   （展开态截图 ' + (s2 ? '成功' : '超时——技能登记的硬限制，用 state 为准') + '）');

  const passN = results.filter((r) => r.ok).length;
  console.log('\n===== 模拟器验收：' + passN + ' / ' + results.length + ' =====');
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 1));

  try { await mp.disconnect(); } catch (e) { /* disconnect 可能返回 undefined */ }
  process.exit(passN === results.length ? 0 : 1);
})().catch((e) => { console.error('ERR', e && e.message); process.exit(2); });
