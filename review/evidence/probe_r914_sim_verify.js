// review/evidence/probe_r914_sim_verify.js —— R914 模拟器端复验：打开菜单分析页，截两态
//
// 判读规则：
//   ① 首次进入（无操作）：页面必须出现「四象限」或「导入区」，不得只剩标题
//   ② 点「导入数据」后：下方不得变空白（本次真机症状 2）
//   ③ 全程不得出现「系统异常」提示
//   ⚠️ 一个连接只做少量操作；截图在连接期间完成（断开后页面重置）。
const automator = require('miniprogram-automator');
const fs = require('fs');
const path = require('path');

const PORT = process.argv[2] || '9420';
const OUTDIR = path.join(__dirname, '..', '..', 'review', 'evidence');
const tag = process.argv[3] || 'r914';

(async () => {
  const out = { ok: false };
  let mp;
  try {
    mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + PORT });
    out.connected = true;

    const page = await mp.reLaunch('/pages/m3/dishreview/index');
    out.pageLoaded = !!page;

    // 等渲染（load 走真云，给足时间）
    await page.waitFor(6000);

    // -------- 状态 1：首屏 --------
    const s1 = await page.data();
    out.state1 = {
      loading: s1.loading,
      empty: s1.empty,
      dineInCount: (s1.dineIn || []).length,
      quadOk: !!(s1.quadrant && s1.quadrant.ok),
      quadCells: (s1.quadrant && s1.quadrant.cells || []).length,
      candCount: (s1.quadrant && s1.quadrant.candidates || []).length,
      restText: (s1.decision && s1.decision.restText) || '',
      rangeText: s1.rangeText || '',
      hasErrorText: !!(s1.importErrText || '').length,
    };

    // 首屏截图
    const shot1 = path.join(OUTDIR, tag + '_1_first.png');
    await mp.screenshot({ path: shot1 });
    out.shot1 = shot1;

    // -------- 状态 2：点「导入数据 / 补导销量表」-------
    // 先找按钮：wxml 里是 toggleMenuImport（.btn-small ghost）与 goImport
    let tapped = false;
    try {
      const btns = await page.$$('.btn-small');
      if (btns && btns.length) {
        // 点最后一个（底部「补导销量表」/「导入销量表」）
        await btns[btns.length - 1].tap();
        tapped = true;
      }
    } catch (e) { out.tapErr = String((e && e.message) || e); }

    if (!tapped) {
      // 兜底：直接调 handler（等价于用户点击）
      await page.callMethod('goImport');
    }
    await page.waitFor(2500);

    const s2 = await page.data();
    out.state2 = {
      menuImportOpen: s2.menuImportOpen,
      loading: s2.loading,
      dineInCount: (s2.dineIn || []).length,
    };
    const shot2 = path.join(OUTDIR, tag + '_2_after_import.png');
    await mp.screenshot({ path: shot2 });
    out.shot2 = shot2;

    // -------- 状态 3：回到首屏（onShow 重载路径）--------
    // 通过 setData 收起导入区，模拟"返回页面"
    await page.setData({ menuImportOpen: false });
    await page.waitFor(800);
    const shot3 = path.join(OUTDIR, tag + '_3_back.png');
    await mp.screenshot({ path: shot3 });
    out.shot3 = shot3;

    out.ok = true;
  } catch (e) {
    out.error = String((e && e.message) || e);
  } finally {
    try { if (mp) await mp.disconnect(); } catch (i) { /* ignore */ }
  }
  console.log(JSON.stringify(out, null, 2));
})();
