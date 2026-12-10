// R900 完整走查：一条连接内 reLaunch → 读 t/state → 滚动截图 → 开「怎么填」截图
const fs = require('fs'), path = require('path');
const automator = require('miniprogram-automator');
const OUT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit/_probe_tmp/r900_ui';
const PAGE_URL = '/subpkg/biz/month/input';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  const rep = { checks: [], shots: [] };
  const ck = (n, c, d) => { rep.checks.push({ n, pass: !!c, d: String(d === undefined ? '' : d) }); console.log((c ? '✅ ' : '❌ ') + n + (d !== undefined ? ' — ' + d : '')); };
  const shot = async (name, wait) => {
    if (wait) await sleep(wait);
    const p = path.join(OUT, name + '.png');
    for (let i = 0; i < 4; i++) {
      try { await mp.screenshot({ path: p }); rep.shots.push(p); console.log('📷', name); return; }
      catch (e) { await sleep(1500); }
    }
    console.log('  ❌ shot fail', name);
  };

  console.log('connected');
  try { await mp.evaluate((u) => { wx.reLaunch({ url: u, fail: () => {} }); return 1; }, PAGE_URL); }
  catch (e) { console.log('reLaunch 抛错（吞掉）'); }
  await sleep(10000);

  let route = '';
  for (let i = 0; i < 8; i++) {
    try { route = await mp.evaluate(() => { const ps = getCurrentPages(); return ps.length ? ps[ps.length - 1].route : ''; }); } catch (e) {}
    if (route.indexOf('month/input') >= 0) break;
    await sleep(1500);
  }
  ck('已进入 M1 录入页', route.indexOf('month/input') >= 0, route);
  if (route.indexOf('month/input') < 0) { console.log('未进入，中止'); process.exit(1); }

  // === 读 t + state（关键：确认新键真的注入了）===
  const info = await mp.evaluate(() => {
    const p = getCurrentPages().at(-1);
    const t = p.data.t || {};
    const d = p.data;
    return {
      tKeys: Object.keys(t).length,
      itemNoteShow: t.itemNoteShow, itemNoteHide: t.itemNoteHide,
      amountPh: t.amountPh, amount: t.amount,
      hasItemNoteShow: 'itemNoteShow' in t,
      hasAmountPh: 'amountPh' in t,
      expense: (d.expenseGroups || []).map((g) => ({
        label: g.label, expanded: !!g.expanded, rows: (g.rows || []).length,
        hasNotes: !!g.hasNotes, notesOpen: !!g.notesOpen, noteCount: (g.noteList || []).length,
        hasPromo: !!g.hasPromo,
        row0sub: ((g.rows || [])[0] || {}).subItem,
        row0note: !!((g.rows || [])[0] || {}).note,
      })),
      income: (d.incomeGroups || []).map((g) => ({ label: g.label, expanded: !!g.expanded, rows: (g.rows || []).length })),
    };
  });
  console.log('\n=== t 注入检查 ===');
  console.log('  tKeys =', info.tKeys);
  ck('① t.itemNoteShow 已注入', info.hasItemNoteShow && !!info.itemNoteShow, JSON.stringify(info.itemNoteShow));
  ck('② t.amountPh 已注入', info.hasAmountPh && !!info.amountPh, JSON.stringify(info.amountPh));
  console.log('\n=== 费用组 ===');
  info.expense.forEach((g) => console.log(`  ${g.label}: expanded=${g.expanded} rows=${g.rows} hasNotes=${g.hasNotes} noteCount=${g.noteCount} hasPromo=${g.hasPromo} row0sub=${JSON.stringify(g.row0sub)} row0note=${g.row0note}`));
  ck('③ 运营费用 hasNotes 且有 noteList', info.expense.some((g) => g.label === '运营费用' && g.hasNotes && g.noteCount > 0),
    '运营: ' + JSON.stringify(info.expense.find((g) => g.label === '运营费用') || {}));
  ck('④ 注释默认全部收起', info.expense.every((g) => !g.notesOpen));

  await shot('01_input_top', 1500);

  // 滚到费用段
  for (const [y, nm] of [[900, '02_scroll900'], [1500, '03_scroll1500'], [2100, '04_scroll2100']]) {
    try { await mp.evaluate((yy) => { wx.pageScrollTo({ scrollTop: yy, duration: 0 }); return 1; }, y); } catch (e) {}
    await sleep(2000);
    await shot(nm, 0);
  }

  // 展开运营费用 + 打开「怎么填」
  try {
    await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      const gi = (p.data.expenseGroups || []).findIndex((g) => g.category === 'operation');
      if (gi >= 0) {
        const g0 = p.data.expenseGroups[gi];
        if (!g0.expanded) p.onToggleGroup({ currentTarget: { dataset: { kind: 'expense', idx: gi } } });
        p.onToggleItemNotes({ currentTarget: { dataset: { kind: 'expense', idx: gi } } });
      }
      return 1;
    });
  } catch (e) { console.log('  展开抛错（通道侧，可能已执行）:', e.message.slice(0, 60)); }
  await sleep(2500);
  const after = await mp.evaluate(() => {
    const p = getCurrentPages().at(-1);
    const g = (p.data.expenseGroups || []).find((x) => x.category === 'operation');
    return { expanded: g ? !!g.expanded : null, notesOpen: g ? !!g.notesOpen : null, noteCount: g ? (g.noteList || []).length : 0 };
  });
  ck('⑤ 点「怎么填」后 notesOpen=true', after && after.notesOpen === true, JSON.stringify(after));
  await shot('05_notes_open', 1200);
  try { await mp.evaluate(() => { wx.pageScrollTo({ scrollTop: 1500, duration: 0 }); return 1; }); } catch (e) {}
  await sleep(1800);
  await shot('06_notes_open_scrolled', 0);

  fs.writeFileSync(path.join(OUT, 'report_full.json'), JSON.stringify({ ...rep, info, after }, null, 2), 'utf8');
  const pass = rep.checks.filter((c) => c.pass).length;
  console.log(`\n===== 走查断言：${pass}/${rep.checks.length} 通过 =====`);
  process.exit(0);
})().catch((e) => { console.log('FATAL', e && e.message); process.exit(1); });
