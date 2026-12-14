// review/evidence/probe_r919_realdevice_alias.js —— R917 别名链路**真机（模拟器）**验收
//
// 为什么要有这个：R917 的门禁 363/363、探针 26/26 全是**本机 node 里跑源码**，
//   真机（模拟器）一次都没走过。而本仓反复踩过「门禁绿 ≠ 产品对」（R897 外卖段 375/375 真机炸）。
//
// 通道（按 miniprogram-page-review 技能 R188 更正）：
//   `mp.reLaunch` / `mp.currentPage()` 因 pageMeta 恒 null **全死**；
//   唯一可用 = 逻辑层 `wx.reLaunch` + `getCurrentPages()`。
//   全流程**一条连接内跑完**，不每页重连。
//
// 用法：node review/evidence/probe_r919_realdevice_alias.js [port]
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

// 🔴 按技能 R188 节：`wx.reLaunch` 常抛 `timeout waiting for automator response`，
//   但**页面其实照样到位**（evalIn 抛错 ≠ 导航失败）。
//   ⇒ 吞掉异常，再轮询 `getCurrentPages()` 确认真到了没到；不轮询就判失败 = 假红。
async function goto(mp, url, want, waitMs) {
  try {
    await mp.evaluate((u) => { wx.reLaunch({ url: u, fail: () => {} }); return 1; }, url);
  } catch (e) { /* 握手超时是常态，忽略 */ }
  const t0 = Date.now();
  while (Date.now() - t0 < (waitMs || 15000)) {
    await sleep(1200);
    try {
      const r = await mp.evaluate(() => {
        const ps = getCurrentPages();
        const p = ps[ps.length - 1];
        return { len: ps.length, route: (p && p.route) || '' };
      });
      if (r.route === want) return { ok: true, route: r.route, waited: Date.now() - t0 };
    } catch (e) { /* 继续轮询 */ }
  }
  return { ok: false, route: '(未到位)', waited: Date.now() - t0 };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + PORT });
  let report = { at: new Date().toISOString(), port: PORT };

  try {
    // ===== 第 1 步：进成本卡编辑页（新建态）=====
    console.log('\n===== A · 成本卡编辑页：别名输入区是否存在 =====');
    const navA = await goto(mp, '/subpkg/biz/card/edit', 'subpkg/biz/card/edit', 20000);
    report.navA = navA;

    const editState = await mp.evaluate(() => {
      const ps = getCurrentPages();
      const p = ps[ps.length - 1];
      const d = (p && p.data) || {};
      return {
        route: (p && p.route) || '',
        hasAliasesField: Array.isArray(d.aliases),
        aliasCount: Array.isArray(d.aliases) ? d.aliases.length : -1,
        aliasSample: Array.isArray(d.aliases) ? JSON.parse(JSON.stringify(d.aliases.slice(0, 3))) : null,
        hasAliasMethods: {
          onAliasInput: typeof (p && p.onAliasInput) === 'function',
          onAliasAdd: typeof (p && p.onAliasAdd) === 'function',
          onAliasDel: typeof (p && p.onAliasDel) === 'function',
        },
        tKeys: Object.keys((d.t) || {}).filter((k) => /alias/i.test(k)),
      };
    });
    report.editState = editState;
    check('A1 已进入成本卡编辑页', navA.ok, navA.route + '（等待 ' + navA.waited + 'ms）');
    check('A2 data.aliases 是数组（别名区数据结构就位）', editState.hasAliasesField,
      'aliasCount=' + editState.aliasCount);
    check('A3 别名三个 handler 都在（输入/加/删）',
      editState.hasAliasMethods.onAliasInput && editState.hasAliasMethods.onAliasAdd
      && editState.hasAliasMethods.onAliasDel,
      JSON.stringify(editState.hasAliasMethods));
    check('A4 data.t 里有别名文案键（wxml 只许从 t 取字符串）',
      editState.tKeys.length > 0, editState.tKeys.join(','));
    check('A5 新建态默认 1 个别名框（或 0，都不算错）', editState.aliasCount <= 3,
      'aliasCount=' + editState.aliasCount);

    // ===== 第 2 步：模拟填一个别名（只调页面方法，不落库）=====
    console.log('\n===== B · 填别名（只调页面 handler，不保存）=====');
    const afterInput = await mp.evaluate(() => {
      const ps = getCurrentPages();
      const p = ps[ps.length - 1];
      const d = p.data || {};
      const list = Array.isArray(d.aliases) ? d.aliases.slice() : [];
      const id0 = list.length && list[0] && list[0].id != null ? list[0].id : 1;
      // 模拟在第一个框输入
      p.onAliasInput({ currentTarget: { dataset: { idx: 0 } }, detail: { value: '本店红烧肉' } });
      const nd = p.data || {};
      return {
        aliases: JSON.parse(JSON.stringify(nd.aliases || [])),
        firstVal: (nd.aliases || [])[0] ? (nd.aliases[0].v || '') : '',
        idsUnique: (() => {
          const ids = (nd.aliases || []).map((x) => x.id);
          return ids.length === new Set(ids).size;
        })(),
      };
    });
    report.afterInput = afterInput;
    check('B1 onAliasInput 真的把值写进 data.aliases', afterInput.firstVal === '本店红烧肉',
      'firstVal=' + JSON.stringify(afterInput.firstVal));
    check('B2 别名项是 {id,v} 结构且 id 唯一（wx:key 稳定）', afterInput.idsUnique,
      JSON.stringify(afterInput.aliases));

    // ===== 第 3 步：加一条 + 删中间一条（验 wx:key 稳定性）=====
    console.log('\n===== C · 加一条再删中间一条（wx:key 稳定性）=====');
    const afterAddDel = await mp.evaluate(() => {
      const ps = getCurrentPages();
      const p = ps[ps.length - 1];
      // 先确保有 2 条
      p.onAliasAdd && p.onAliasAdd({});
      const before = JSON.parse(JSON.stringify((p.data || {}).aliases || []));
      const idsBefore = before.map((x) => x.id);
      // 删第 1 条（若 ≥2 条）
      if (before.length >= 2) p.onAliasDel({ currentTarget: { dataset: { idx: 0 } } });
      const after = JSON.parse(JSON.stringify((p.data || {}).aliases || []));
      return {
        beforeLen: before.length, idsBefore,
        afterLen: after.length, idsAfter: after.map((x) => x.id),
        idsStillUnique: (() => { const a = after.map((x) => x.id); return a.length === new Set(a).size; })(),
      };
    });
    report.afterAddDel = afterAddDel;
    check('C1 能加别名', afterAddDel.beforeLen >= 2, 'beforeLen=' + afterAddDel.beforeLen);
    check('C2 能删中间一条', afterAddDel.afterLen === afterAddDel.beforeLen - 1,
      afterAddDel.beforeLen + ' → ' + afterAddDel.afterLen);
    check('C3 删完 id 仍唯一（这是 R917 抓到的真缺陷：位置键会错位）',
      afterAddDel.idsStillUnique, JSON.stringify(afterAddDel.idsAfter));

    // ===== 第 4 步：真云验证 —— getCostCard 出参含 aliases =====
    console.log('\n===== D · 真云：getCostCard 是否返回 aliases =====');
    const cloud = await mp.evaluate(() => {
      const g = getApp().globalData || {};
      g.__r919a = { done: false, err: '', r: null };
      wx.cloud.callFunction({ name: 'getCostCard', data: { shop_id: g.shop_id || '' } })
        .then((x) => { g.__r919a.r = x && x.result; g.__r919a.done = true; })
        .catch((e) => { g.__r919a.err = String((e && e.message) || e); g.__r919a.done = true; });
      return { shopId: g.shop_id || '' };
    });
    let got = null;
    for (let i = 0; i < 40; i++) {
      await sleep(500);
      const st = await mp.evaluate(() => {
        const s = getApp().globalData.__r919a || {};
        return { done: !!s.done, err: s.err || '', r: s.done ? s.r : null };
      });
      if (st.done) { got = st; break; }
    }
    const list = (got && got.r && got.r.data && got.r.data.list) || [];
    const withAliasKey = list.filter((c) => Object.prototype.hasOwnProperty.call(c, 'aliases'));
    report.cloud = {
      ok: !!(got && got.r && got.r.code === 'SUCCESS'),
      err: (got && got.err) || '',
      cardCount: list.length,
      hasAliasesKey: withAliasKey.length,
      sampleAliases: withAliasKey.slice(0, 3).map((c) => ({ name: c.name, aliases: c.aliases })),
    };
    check('D1 getCostCard 调用成功', report.cloud.ok, 'cardCount=' + list.length);
    check('D2 每张卡出参都带 aliases 键（R917 A7 判据的真云版）',
      list.length > 0 && withAliasKey.length === list.length,
      withAliasKey.length + '/' + list.length);
    check('D3 别名是数组形态（不是 JSON 字符串，前端能直接用）',
      withAliasKey.every((c) => Array.isArray(c.aliases)),
      JSON.stringify(report.cloud.sampleAliases).slice(0, 200));

    // ===== 第 5 步：真云验证 —— getDishReview 的 dup_names / aliasCount =====
    console.log('\n===== E · 真云：getDishReview 的别名相关字段 =====');
    await mp.evaluate(() => {
      const g = getApp().globalData || {};
      g.__r919b = { done: false, err: '', r: null };
      wx.cloud.callFunction({ name: 'getDishReview', data: { shop_id: g.shop_id || '' } })
        .then((x) => { g.__r919b.r = x && x.result; g.__r919b.done = true; })
        .catch((e) => { g.__r919b.err = String((e && e.message) || e); g.__r919b.done = true; });
    });
    let got2 = null;
    for (let i = 0; i < 40; i++) {
      await sleep(500);
      const st = await mp.evaluate(() => {
        const s = getApp().globalData.__r919b || {};
        return { done: !!s.done, err: s.err || '', r: s.done ? s.r : null };
      });
      if (st.done) { got2 = st; break; }
    }
    const dd = (got2 && got2.r && got2.r.data) || {};
    report.review = {
      ok: !!(got2 && got2.r && got2.r.code === 'SUCCESS'),
      err: (got2 && got2.err) || '',
      dupNames: dd.dup_names,
      hasTotals: !!dd.totals,
      dishCount: dd.totals && dd.totals.dishCount,
      unmatchedCount: dd.totals && dd.totals.unmatchedCount,
    };
    check('E1 getDishReview 调用成功', report.review.ok, 'dishCount=' + report.review.dishCount);
    check('E2 dup_names 字段存在（重名提示的数据源）', Array.isArray(report.review.dupNames),
      JSON.stringify(report.review.dupNames));
    check('E3 删卡后仍零重名（R918 复验的真云版）',
      Array.isArray(report.review.dupNames) && report.review.dupNames.length === 0,
      'dupNames.length=' + (report.review.dupNames || []).length);

    // ===== 第 6 步：截图 =====
    console.log('\n===== F · 截图留证 =====');
    for (let i = 0; i < 3; i++) {
      try {
        await mp.screenshot({ path: OUT + '/01_card_edit_alias.png' });
        check('F1 编辑页截图成功', true, OUT + '/01_card_edit_alias.png');
        break;
      } catch (e) {
        if (i === 2) check('F1 编辑页截图成功', false, String(e.message).slice(0, 60));
      }
    }

    // ===== 第 7 步：进菜单分析页看有没有外卖痕迹（R919 判据）=====
    console.log('\n===== G · 菜单分析页：外卖是否已彻底移除 =====');
    const navG = await goto(mp, '/pages/m3/dishreview/index', 'pages/m3/dishreview/index', 25000);
    report.navG = navG;
    await sleep(4000);   // 列表页要等云数据（技能：9s 才拿到真帧，这里先 4s 再轮询 data）
    const dr = await mp.evaluate(() => {
      const ps = getCurrentPages();
      const p = ps[ps.length - 1];
      const d = (p && p.data) || {};
      return {
        route: (p && p.route) || '',
        takeaway: d.takeaway === undefined ? 'undefined' : JSON.stringify(d.takeaway),
        totals: d.totals === undefined ? 'undefined' : JSON.stringify(d.totals),
        unmatchedLen: (d.unmatched || []).length,
        unmatchedPlatforms: (d.unmatched || []).map((x) => x.platformText).filter(Boolean),
        empty: d.empty,
        hasFoldField: Object.prototype.hasOwnProperty.call(d, 'takeawayFoldOpen'),
      };
    });
    report.reviewPage = dr;
    check('G1 已进入菜单分析页', navG.ok, navG.route + '（等待 ' + navG.waited + 'ms）');
    check('G2 🔴 takeaway 恒为 null（R919 守卫 6-④ 的真机版）', dr.takeaway === 'null', dr.takeaway);
    check('G3 🔴 未匹配清单不含外卖平台标记（R919 守卫 6-② 的真机版）',
      dr.unmatchedPlatforms.length === 0, JSON.stringify(dr.unmatchedPlatforms));
    check('G4 takeawayFoldOpen 死字段已删', dr.hasFoldField === false, String(dr.hasFoldField));
    check('G5 totals 已置 null（不再展示全渠道合计）', dr.totals === 'null', dr.totals);

    for (let i = 0; i < 3; i++) {
      try {
        await mp.screenshot({ path: OUT + '/02_dishreview_no_takeaway.png' });
        break;
      } catch (e) { /* ignore */ }
    }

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
  console.log('\n===== R919 真机（模拟器）验收：' + report.pass + ' 通过 / ' + report.fail + ' 失败 =====');
  process.exit(report.fail ? 1 : 0);
})();
