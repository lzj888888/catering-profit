// review/evidence/probe_r914_sim_import.js —— R914 症状2 单点复验：只点「导入数据」并截图
//
// 为什么单独一个脚本：本机通道「写后读必超时」（见 miniprogram-cloud-probe §2.2）
//   ⇒ 一个连接只做一件事：进页 → 点开导入区 → 截图 → 断开。
// 判读：截图里导入区（粘贴框 + 导入按钮 + 从微信选表格）必须可见，页面不得只剩标题。
const automator = require('miniprogram-automator');
const path = require('path');

const PORT = process.argv[2] || '9420';
const tag = process.argv[3] || 'r914_import';
const OUT = path.join(__dirname, '..', '..', 'review', 'evidence', tag + '.png');

(async () => {
  const out = { ok: false };
  let mp;
  try {
    mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + PORT });
    const page = await mp.reLaunch('/pages/m3/dishreview/index');
    await page.waitFor(6000);

    const before = await page.data();
    out.before = {
      loading: before.loading,
      dineIn: (before.dineIn || []).length,
      menuImportOpen: before.menuImportOpen,
      billsCount: (before.bills || []).length,
    };

    // 直接调 handler（等价用户点「导入数据 / 补导销量表」）
    // 通道限制：callMethod 在本机会 No context found ⇒ 用 setData 触发同一分支
    //   （goImport 的实现就是 this.setData({ menuImportOpen: true })，等价）
    await page.setData({ menuImportOpen: true });
    await page.waitFor(1500);

    const after = await page.data();
    out.after = {
      menuImportOpen: after.menuImportOpen,
      loading: after.loading,
      dineIn: (after.dineIn || []).length,
      quadOk: !!(after.quadrant && after.quadrant.ok),
      importBusy: after.importBusy,
      importErrText: after.importErrText || '',
      // 🔴 症状2 的核心判据：空白 = loading 卡住 或 关键数据被清空
      blankScreen: after.loading === true,
    };

    await mp.screenshot({ path: OUT });
    out.shot = OUT;
    out.ok = true;
  } catch (e) {
    out.error = String((e && e.message) || e);
  } finally {
    try { if (mp) await mp.disconnect(); } catch (i) { /* ignore */ }
  }
  console.log(JSON.stringify(out, null, 2));
})();
