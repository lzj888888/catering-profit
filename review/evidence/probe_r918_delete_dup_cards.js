// review/evidence/probe_r918_delete_dup_cards.js —— 按计划软删重名成本卡（写操作，可恢复）
//
// 🔴 为什么是「软删」而不是物理删：saveCostCard 的 `_delete` 分支走 softDelete
//   （is_deleted=true，历史版本不物理删）⇒ 删错了能改回来。
// 🔴 为什么一次只删一张并立即复验：批量删失败时说不清删到第几张。
// 🔴 删前必须确认「这张卡没被套餐引用」—— 引用它的卡删了，套餐成本会算错。
//
// 用法：
//   node review/evidence/probe_r918_delete_dup_cards.js plan      # 只打印计划，不写
//   node review/evidence/probe_r918_delete_dup_cards.js run       # 真删
const automator = require('miniprogram-automator');
const fs = require('fs');

const PORT = process.argv[2] || '9430';
const MODE = process.argv[3] || 'plan';
const PLAN = JSON.parse(fs.readFileSync('review/evidence/r918_delete_plan.json', 'utf8'));

async function callFn(mp, name, data, tag) {
  const key = '__r918_' + tag;
  await mp.evaluate((k, fnName, d) => {
    const g = getApp().globalData || {};
    g[k] = { done: false, err: '', r: null };
    wx.cloud.callFunction({ name: fnName, data: d })
      .then((x) => { g[k].r = x && x.result; g[k].done = true; })
      .catch((e) => { g[k].err = String((e && e.message) || e); g[k].done = true; });
  }, key, name, data);
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const st = await mp.evaluate((k) => {
      const s = (getApp().globalData || {})[k] || {};
      return { done: !!s.done, err: s.err || '', r: s.done ? s.r : null };
    }, key);
    if (st.done) return st;
  }
  return { done: false, err: 'poll timeout', r: null };
}

(async () => {
  const all = [];
  for (const g of PLAN.plan) for (const d of g.dels) all.push({ name: g.name, code: d.code, ver: d.ver });
  console.log('待删 ' + all.length + ' 张（模式 ' + MODE + '）');
  for (const x of all) console.log('  - ' + x.name + '  ' + x.code + ' v' + x.ver);
  if (MODE !== 'run') { console.log('\n（plan 模式，未写入任何东西）'); return; }

  let mp;
  const results = [];
  try {
    mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + PORT });
    const shop = await mp.evaluate(() => ({ shopId: (getApp().globalData || {}).shop_id || '' }));
    console.log('\nshop_id = ' + shop.shopId + '\n');

    for (let i = 0; i < all.length; i++) {
      const x = all[i];
      const r = await callFn(mp, 'saveCostCard',
        { shop_id: shop.shopId, card: { _delete: true, card_code: x.code } }, 'd' + i);
      const okDel = !!(r.r && r.r.code === 'SUCCESS' && r.r.data && r.r.data.deleted);
      const nVer = (r.r && r.r.data && r.r.data.versions) || 0;
      results.push({ name: x.name, code: x.code, ok: okDel, versions: nVer, err: r.err || (r.r && r.r.msg) || '' });
      console.log('  [' + (i + 1) + '/' + all.length + '] ' + x.name + ' ' + x.code
        + ' => ' + (okDel ? 'OK 软删 ' + nVer + ' 个版本' : 'FAIL ' + (r.err || (r.r && r.r.msg))));
    }
  } finally {
    try { if (mp) await mp.disconnect(); } catch (e) { /* ignore */ }
  }
  fs.writeFileSync('review/evidence/r918_delete_result.json',
    JSON.stringify({ at: new Date().toISOString(), results }, null, 2), 'utf8');
  const okN = results.filter((r) => r.ok).length;
  console.log('\n===== 删除结果：' + okN + '/' + results.length + ' 成功 =====');
})();
