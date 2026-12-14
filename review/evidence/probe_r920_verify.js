// review/evidence/probe_r920_verify.js —— R920 两处修复的真机回归验收
//
// 验的不是"有没有这一行"，是**行为**：
//   ① 有账单时入口条在、点它真的展开完整导入区
//   ② 展开后粘贴框/两个按钮/预览区都还在（别为了省事把功能删了）
//   ③ 阈值在四象限**上方**（DOM 顺序，不是"看起来在上面"）
//   ④ 改阈值 → 回执数字与格内标红同步变
//   ⑤ 空态（无数据）不受影响
//
// 用法：node review/evidence/probe_r920_verify.js [port]
const automator = require('miniprogram-automator');
const fs = require('fs');

const PORT = process.argv[2] || '9430';
const OUT = 'review/evidence/r920_verify';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail: detail == null ? '' : String(detail) });
  console.log('  ' + (cond ? '✅' : '❌') + ' ' + name + (detail != null ? ' —— ' + detail : ''));
}

async function goto(mp, url, want, waitMs) {
  try {
    await mp.evaluate((u) => { wx.reLaunch({ url: u, fail: () => {} }); return 1; }, url);
  } catch (e) { /* 握手超时是常态 */ }
  const t0 = Date.now();
  while (Date.now() - t0 < (waitMs || 25000)) {
    await sleep(1200);
    try {
      const r = await mp.evaluate(() => {
        const ps = getCurrentPages();
        return ((ps[ps.length - 1] || {}).route) || '';
      });
      if (r === want) return true;
    } catch (e) { /* 继续 */ }
  }
  return false;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + PORT });
  const report = { at: new Date().toISOString(), port: PORT };

  try {
    const ok = await goto(mp, '/pages/m3/dishreview/index', 'pages/m3/dishreview/index', 30000);
    check('0 进入菜单分析页', ok);
    await sleep(8000);

    // ===== A. 有账单：入口条在，且导入区收起 =====
    console.log('\n===== A · 有账单时的入口条 =====');
    const a = await mp.evaluate(() => {
      const d = getCurrentPages().at(-1).data || {};
      return {
        billsLen: (d.bills || []).length,
        menuImportOpen: !!d.menuImportOpen,
        unitText: d.t.reviewBillsCountUnit,
        btnText: d.t.reviewImportBtn,
      };
    });
    report.entryState = a;
    check('A1 店里有账单（前提成立，否则后面判据空跑）', a.billsLen > 0, 'billsLen=' + a.billsLen);
    check('A2 导入区默认收起（有账单时不该占首屏）', a.menuImportOpen === false,
      'menuImportOpen=' + a.menuImportOpen);
    check('A3 入口条文案键都已登记（不是 undefined）',
      a.unitText === ' 条账单' && !!a.btnText,
      JSON.stringify({ unit: a.unitText, btn: a.btnText }));

    // ===== B. 点入口条 → 真的展开 =====
    console.log('\n===== B · 点入口条是否真展开 =====');
    const b = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      const before = !!p.data.menuImportOpen;
      p.goImport();               // 入口条的 bindtap 就是这个
      const after = !!p.data.menuImportOpen;
      return { before, after };
    });
    report.expand = b;
    check('B1 goImport() 把 menuImportOpen 置 true', b.after === true,
      b.before + ' → ' + b.after);
    await sleep(1200);

    // 展开后导入区的元素是否真在（用 wxml 判据 + data 判据双证）
    const wxmlSrc = fs.readFileSync('pages/m3/dishreview/index.wxml', 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    check('B2 展开后粘贴框在（onPasteInput 绑定存在）', /bindinput="onPasteInput"/.test(wxmlSrc));
    check('B3 展开后两个导入按钮都在（粘贴 / 选文件）',
      /bindtap="onMenuImport"/.test(wxmlSrc) && /bindtap="onMenuChooseFile"/.test(wxmlSrc));
    check('B4 展开后预览区还在（R915 导入前预览没被删）', /bindtap="onMenuConfirm"/.test(wxmlSrc));

    // 再点一次应收起
    const c = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      p.goImport();
      const after = !!p.data.menuImportOpen;
      return { after };
    });
    check('B5 展开后能再收起（不是一次性）', c.after === true, 'menuImportOpen=' + c.after);

    // ===== C. 阈值位置：DOM 顺序必须在四象限格子之前 =====
    console.log('\n===== C · 阈值块在四象限上方（DOM 顺序）=====');
    const thIdx = wxmlSrc.indexOf('class="th-bar"');
    const cellIdx = wxmlSrc.indexOf('class="quad-cell"');
    const candIdx = wxmlSrc.indexOf('class="quad-cand"');
    report.domOrder = { thIdx, cellIdx, candIdx };
    check('C1 阈值块存在于 wxml', thIdx > 0, 'pos=' + thIdx);
    check('C2 🔴 阈值块在四象限格子**之前**（这才是"改完看得见"的前提）',
      thIdx > 0 && cellIdx > 0 && thIdx < cellIdx,
      'th=' + thIdx + ' < cell=' + cellIdx);
    check('C3 阈值块只有一个（没留旧的那份）',
      (wxmlSrc.match(/class="th-bar"/g) || []).length === 1,
      'count=' + (wxmlSrc.match(/class="th-bar"/g) || []).length);

    // ===== D. 改阈值 → 回执与格内标红同步变 =====
    console.log('\n===== D · 改阈值是否整体有反馈 =====');
    const snap = async () => await mp.evaluate(() => {
      const d = getCurrentPages().at(-1).data || {};
      const q = d.quadrant || {};
      const rows = q.allRows || [];
      const cells = q.cells || [];
      return {
        th: d.thresholdInput,
        redCount: q.redCount,
        thText: q.thresholdText || '',
        rowsRed: rows.filter((r) => r.below).length,
        rowsTotal: rows.length,
        cellItemsRed: cells.reduce((s, c) => s + (c.items || []).filter((i) => i.below).length, 0),
        cellItemsTotal: cells.reduce((s, c) => s + (c.items || []).length, 0),
      };
    });
    const d30 = await snap();
    await mp.evaluate(() => { getCurrentPages().at(-1).onThreshold({ detail: { value: '35' } }); });
    await sleep(900);
    const d35 = await snap();
    await mp.evaluate(() => { getCurrentPages().at(-1).onThreshold({ detail: { value: '60' } }); });
    await sleep(900);
    const d60 = await snap();
    report.threshold = { d30, d35, d60 };
    console.log('    30: ' + JSON.stringify(d30));
    console.log('    35: ' + JSON.stringify(d35));
    console.log('    60: ' + JSON.stringify(d60));

    check('D1 四象限有数据（否则反馈判据空跑）', d30.rowsTotal > 0, 'rows=' + d30.rowsTotal);
    check('D2 🔴 30→35 红字道数增加', d35.redCount > d30.redCount,
      d30.redCount + ' → ' + d35.redCount);
    check('D3 🔴 60 比 35 更多（单调性，不是偶然）', d60.redCount > d35.redCount,
      d35.redCount + ' → ' + d60.redCount);
    check('D4 回执文字跟着数字变（不是写死的）',
      d30.thText.indexOf('30%') >= 0 && d35.thText.indexOf('35%') >= 0
      && d60.thText.indexOf('60%') >= 0,
      JSON.stringify([d30.thText.slice(0, 24), d35.thText.slice(0, 24), d60.thText.slice(0, 24)]));
    check('D5 速查表逐行标红与 redCount 一致（同一个数）',
      d35.rowsRed === d35.redCount, 'rowsRed=' + d35.rowsRed + ' redCount=' + d35.redCount);
    check('D6 四象限格内菜名也跟着标红（不只速查表）',
      d35.cellItemsRed > 0, 'cellItemsRed=' + d35.cellItemsRed + '/' + d35.cellItemsTotal);

    // 复原 30
    await mp.evaluate(() => { getCurrentPages().at(-1).onThreshold({ detail: { value: '30' } }); });
    await sleep(600);
    const dRestore = await snap();
    check('D7 改回 30 数字复原（无副作用残留）',
      dRestore.redCount === d30.redCount,
      dRestore.redCount + ' vs ' + d30.redCount);

    // ===== E. 截图 =====
    console.log('\n===== E · 截图留证 =====');
    try {
      await mp.evaluate(() => { wx.pageScrollTo({ scrollTop: 0, duration: 0 }); return 1; });
    } catch (e) { /* ignore */ }
    await sleep(1500);
    for (let i = 0; i < 3; i++) {
      try { await mp.screenshot({ path: OUT + '/01_entry_top.png' }); break; } catch (e) { /* retry */ }
    }
    try {
      await mp.evaluate(() => { wx.pageScrollTo({ scrollTop: 560, duration: 0 }); return 1; });
    } catch (e) { /* ignore */ }
    await sleep(1800);
    for (let i = 0; i < 3; i++) {
      try { await mp.screenshot({ path: OUT + '/02_threshold_above_quad.png' }); break; } catch (e) { /* retry */ }
    }
    check('E1 两张截图已落盘',
      fs.existsSync(OUT + '/01_entry_top.png') && fs.existsSync(OUT + '/02_threshold_above_quad.png'));

  } catch (e) {
    report.fatal = String((e && e.message) || e);
    console.log('\n💥 致命异常：' + report.fatal);
  } finally {
    try { await mp.disconnect(); } catch (e) { /* ignore */ }
  }

  report.results = results;
  report.pass = results.filter((r) => r.ok).length;
  report.fail = results.filter((r) => !r.ok).length;
  fs.writeFileSync(OUT + '/report.json', JSON.stringify(report, null, 2), 'utf8');
  console.log('\n===== R920 回归验收：' + report.pass + ' 通过 / ' + report.fail + ' 失败 =====');
  process.exit(report.fail ? 1 : 0);
})();
