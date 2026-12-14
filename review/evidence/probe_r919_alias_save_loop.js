// review/evidence/probe_r919_alias_save_loop.js —— R917 别名链路**真机闭环**：填→存→重进→还在
//
// 为什么必须单独一轮：上一轮 probe_r919_realdevice_alias.js 验到「别名区渲染、handler 在、真云出参带 aliases」，
//   但**没有真保存过**（D3 显示所有卡 aliases 都是空数组）。
//   R917 的核心承诺是「老板填的别名，下次进来还在、导入时真能对上」—— 这一条只能靠真写库验证。
//
// 🔴 安全性：写的是**测试店**（Abc / shop_u_mu6j87t1a283_sc_1792852528523）里**新建的一张卡**，
//   不碰已有 13 张卡（那些是老板真实数据）。验完删掉这张测试卡（软删）。
//
// 用法：node review/evidence/probe_r919_alias_save_loop.js [port]
const automator = require('miniprogram-automator');
const fs = require('fs');

const PORT = process.argv[2] || '9430';
const OUT = 'review/evidence/r919_realdevice';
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
  while (Date.now() - t0 < (waitMs || 20000)) {
    await sleep(1200);
    try {
      const r = await mp.evaluate(() => {
        const ps = getCurrentPages();
        const p = ps[ps.length - 1];
        return { route: (p && p.route) || '' };
      });
      if (r.route === want) return true;
    } catch (e) { /* 继续 */ }
  }
  return false;
}

// 在页面上下文发起云调用 + 轮询结果（避免 evaluate 内 await 超时）
async function callFn(mp, name, data, tag) {
  const key = '__r919_' + tag;
  try {
    await mp.evaluate((k, n, d) => {
      const g = getApp().globalData || {};
      g[k] = { done: false, err: '', r: null };
      wx.cloud.callFunction({ name: n, data: d })
        .then((x) => { g[k].r = x && x.result; g[k].done = true; })
        .catch((e) => { g[k].err = String((e && e.message) || e); g[k].done = true; });
    }, key, name, data);
  } catch (e) { return { done: false, err: 'evaluate:' + String(e.message).slice(0, 60), r: null }; }
  for (let i = 0; i < 50; i++) {
    await sleep(500);
    try {
      const st = await mp.evaluate((k) => {
        const s = (getApp().globalData || {})[k] || {};
        return { done: !!s.done, err: s.err || '', r: s.done ? s.r : null };
      }, key);
      if (st.done) return st;
    } catch (e) { /* 继续 */ }
  }
  return { done: false, err: 'poll timeout', r: null };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + PORT });
  const report = { at: new Date().toISOString(), port: PORT };
  const TEST_NAME = '别名验收测试菜_R919';

  try {
    // ===== 1. 进编辑页并展开专业项 =====
    console.log('\n===== A · 进编辑页 → 展开专业项 → 别名区可见 =====');
    const okNav = await goto(mp, '/subpkg/biz/card/edit', 'subpkg/biz/card/edit', 25000);
    check('A1 进入成本卡编辑页', okNav);
    await sleep(2500);

    const expanded = await mp.evaluate(() => {
      const p = getCurrentPages().at(-1);
      const d0 = p.data || {};
      const before = { showMore: !!d0.showMore, mode: d0.inputMode };
      if (p.onExpandPro) p.onExpandPro({});
      const d1 = p.data || {};
      return { before, after: { showMore: !!d1.showMore }, hasExpand: typeof p.onExpandPro === 'function' };
    });
    report.expanded = expanded;
    check('A2 有「展开专业项」入口', expanded.hasExpand, JSON.stringify(expanded.before));
    check('A3 展开后 showMore=true（别名区 wx:if 条件满足）', expanded.after.showMore === true,
      'showMore=' + expanded.after.showMore);

    // ===== 2. 填菜名 + 售价 + 别名，走页面自己的保存 =====
    console.log('\n===== B · 填菜名/售价/别名 → 调页面保存 =====');
    const filled = await mp.evaluate((nm) => {
      const p = getCurrentPages().at(-1);
      p.setData({ name: nm, priceYuan: '28.00', price: '28.00' });
      // 确保别名区有 1 条并填值
      let al = Array.isArray(p.data.aliases) ? p.data.aliases.slice() : [];
      if (!al.length) { if (p.onAliasAdd) p.onAliasAdd({}); al = (p.data.aliases || []).slice(); }
      p.onAliasInput({ currentTarget: { dataset: { idx: 0 } }, detail: { value: '本店别名菜' } });
      const d = p.data || {};
      return {
        name: d.name, aliases: JSON.parse(JSON.stringify(d.aliases || [])),
        hasSave: typeof p.onSave === 'function',
        saving: !!d.saving,
      };
    }, TEST_NAME);
    report.filled = filled;
    check('B1 菜名已填入', filled.name === TEST_NAME, filled.name);
    check('B2 别名已填入', (filled.aliases[0] || {}).v === '本店别名菜',
      JSON.stringify(filled.aliases));
    check('B3 有 onSave 方法', filled.hasSave);

    // 真保存：**直接调云函数**，不走页面 onSave。
    //   为什么绕开 UI 保存：`onSave` 前面有 4 道拦截（loadMissing / 菜名空 / 跨单位确认 / 金额读不成），
    //   任何一道都会 `wx.showModal` 卡住 automator（弹窗要人点）。
    //   本轮要验的是「别名能不能落库并回显」这条**数据链**，不是 UI 校验；
    //   UI 那条由 check_dish_card_index_single_source A8b 守着（保存时真的送 aliases）。
    console.log('  （直接调 saveCostCard 验数据链，不走 UI 的 4 道拦截）');
    const shopId = await mp.evaluate(() => (getApp().globalData || {}).shop_id || '');
    const saveRes = await callFn(mp, 'saveCostCard', {
      shop_id: shopId,
      card: {
        name: TEST_NAME,
        mode: 'A',
        lines: [{ input_type: 2, name: '测试主料', qty: 100, net_unit_cost: 500 }],
        loss_pct: 0,
        aux_fen: 0,
        price_fen: 2800,
        card_type: 1,
        aliases: ['本店别名菜'],
      },
    }, 'save');
    report.saveRes = { ok: !!(saveRes && saveRes.r && saveRes.r.code === 'SUCCESS'), err: (saveRes && saveRes.err) || '', r: (saveRes && saveRes.r) };
    check('B4 保存调用成功（云端返回 SUCCESS）', report.saveRes.ok,
      report.saveRes.ok ? ('card_code=' + ((saveRes.r.data || {}).card_code)) : JSON.stringify(report.saveRes).slice(0, 200));
    await sleep(2500);

    // ===== 3. 从真云读回：这张卡的 aliases 是否真落库 =====
    console.log('\n===== C · 真云读回：别名是否落库 =====');
    const got = await callFn(mp, 'getCostCard', { shop_id: (await mp.evaluate(() => (getApp().globalData || {}).shop_id || '')) }, 'c');
    const list = (got && got.r && got.r.data && got.r.data.list) || [];
    const testCard = list.filter((c) => c.name === TEST_NAME);
    report.cloudRead = {
      ok: !!(got && got.r && got.r.code === 'SUCCESS'),
      cardCount: list.length,
      testCards: testCard.map((c) => ({ code: c.card_code, ver: c.version, aliases: c.aliases })),
    };
    check('C1 云调用成功', report.cloudRead.ok, 'cardCount=' + list.length);
    check('C2 测试卡已落库（说明保存真的成功了）', testCard.length > 0,
      'testCards=' + JSON.stringify(report.cloudRead.testCards).slice(0, 200));
    check('C3 🔴 别名真的落库了（R917 核心承诺）',
      testCard.length > 0 && Array.isArray(testCard[0].aliases) && testCard[0].aliases.length > 0,
      'aliases=' + JSON.stringify((testCard[0] || {}).aliases));

    // ===== 4. 重进编辑页，确认别名回显 =====
    console.log('\n===== D · 重进编辑页：别名是否回显 =====');
    const cardCode = (testCard[0] || {}).card_code || '';
    if (cardCode) {
      const okNav2 = await goto(mp, '/subpkg/biz/card/edit?card_code=' + cardCode, 'subpkg/biz/card/edit', 25000);
      check('D1 重新进入该卡编辑页', okNav2);
      await sleep(4000);
      const echoed = await mp.evaluate(() => {
        const p = getCurrentPages().at(-1);
        const d = p.data || {};
        return {
          name: d.name || '',
          aliases: JSON.parse(JSON.stringify(d.aliases || [])),
          isEdit: !!d.isEdit,
        };
      });
      report.echoed = echoed;
      check('D2 菜名回显正确', echoed.name === TEST_NAME, echoed.name);
      check('D3 🔴 别名回显（重进还在 = R917 的验收判据）',
        (echoed.aliases[0] || {}).v === '本店别名菜',
        JSON.stringify(echoed.aliases));
    } else {
      check('D1 重新进入该卡编辑页', false, '上一步没拿到 card_code，跳过');
      check('D2 菜名回显正确', false, 'skip');
      check('D3 别名回显', false, 'skip');
    }

    // ===== 5. 清理：软删这张测试卡 =====
    console.log('\n===== E · 清理测试卡（软删，不动老板 13 张真卡）=====');
    if (cardCode) {
      const del = await callFn(mp, 'saveCostCard', {
        shop_id: (await mp.evaluate(() => (getApp().globalData || {}).shop_id || '')),
        card: { _delete: true, card_code: cardCode },
      }, 'd');
      const delOk = !!(del && del.r && del.r.code === 'SUCCESS' && del.r.data && del.r.data.deleted);
      check('E1 测试卡已软删（不污染老板数据）', delOk,
        delOk ? ('versions=' + del.r.data.versions) : JSON.stringify(del.r || del.err).slice(0, 150));
      report.cleanup = { ok: delOk, cardCode };
    } else {
      check('E1 测试卡已软删', false, '无 card_code，需人工确认');
    }

    // ===== 6. 截图 =====
    try { await mp.screenshot({ path: OUT + '/03_alias_echoed.png' }); } catch (e) { /* ignore */ }

  } catch (e) {
    report.fatal = String((e && e.message) || e);
    console.log('\n💥 致命异常：' + report.fatal);
  } finally {
    try { await mp.disconnect(); } catch (e) { /* ignore */ }
  }

  report.results = results;
  report.pass = results.filter((r) => r.ok).length;
  report.fail = results.filter((r) => !r.ok).length;
  fs.writeFileSync(OUT + '/report_alias_loop.json', JSON.stringify(report, null, 2), 'utf8');
  console.log('\n===== R917 别名闭环（填→存→重进→回显）：' + report.pass + ' 通过 / ' + report.fail + ' 失败 =====');
  process.exit(report.fail ? 1 : 0);
})();
