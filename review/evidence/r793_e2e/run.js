// R793 端到端自测：原料「豆腐 1件=200元、1件=10公斤」→ 成本卡用豆腐 250g → 核对数据
// 走真实云函数（saveMaterial / getMaterial / saveCostCard / getCostCard），不手算。
const automator = require('miniprogram-automator');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SID = 'shop_u_mu6j87t1a283_sc_1792852528523';

(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9424' });
  const fired = await mp.evaluate((sid) => {
    wx.setStorageSync('__t793', 'running');
    (async () => {
      try {
        const st = Date.now();
        const r1 = await wx.cloud.callFunction({
          name: 'saveMaterial',
          data: {
            shop_id: sid,
            client_request_id: 't793m_' + st,
            material: {
              name: '豆腐E2E', purchase_unit: '件', base_unit: '克',
              purchase_price_fen: 20000, convert_factor: 10000, yield_rate: 100, category: '蔬菜',
            },
          },
        });
        const rr1 = r1.result || {};
        if (rr1.code && rr1.code !== 'SUCCESS') { wx.setStorageSync('__t793', 'ERR1:' + rr1.code + ':' + (rr1.msg || '')); return; }
        const mid = rr1.id || (rr1.data && rr1.data.id) || '';
        const r2 = await wx.cloud.callFunction({ name: 'getMaterial', data: { shop_id: sid } });
        const list = ((r2.result || {}).data || {}).list || [];
        const mat = list.filter((x) => x.id === mid)[0] || {};
        const r3 = await wx.cloud.callFunction({
          name: 'saveCostCard',
          data: {
            shop_id: sid,
            client_request_id: 't793c_' + st,
            card: {
              name: '豆腐测试E2E', mode: 'A', price_fen: 1000,
              lines: [{ material_id: mid, qty: '250', qty_unit: '克', line_kind: 'main' }],
            },
          },
        });
        const rr3 = r3.result || {};
        const cc = rr3.card_code || (rr3.data && rr3.data.card_code) || '';
        const r4 = await wx.cloud.callFunction({ name: 'getCostCard', data: { shop_id: sid, card_code: cc } });
        const card = ((((r4.result || {}).data || {}).list) || [])[0] || {};
        const line0 = (card.lines || [])[0] || {};
        wx.setStorageSync('__t793', [
          'mid=' + mid,
          'pu=' + mat.purchase_unit,
          'base=' + mat.base_unit,
          'cf=' + mat.convert_factor,
          'price=' + mat.purchase_price_fen,
          'net=' + mat.net_unit_cost,
          'qty=' + line0.quantity,
          'unit=' + line0.qty_unit,
          'lineCost=' + line0.net_unit_cost,
          'cardCost=' + card.total_cost,
          'cc=' + cc,
        ].join(';'));
      } catch (e) { wx.setStorageSync('__t793', 'ERR:' + String((e && e.message) || e).slice(0, 140)); }
    })();
    return 'fired';
  }, SID);
  console.log('step1=' + fired);
  await sleep(9000);
  await mp.disconnect();

  const mp2 = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9424' });
  const out = await mp2.evaluate(() => String(wx.getStorageSync('__t793') || ''));
  console.log('RESULT=' + out);
  await mp2.disconnect();
})().catch((e) => { console.log('FATAL ' + (e && e.message || e)); process.exit(1); });
