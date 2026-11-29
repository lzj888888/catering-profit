// R793 端到端：原料「豆腐 1件=200元、1件=10公斤」→ 成本卡 250g → 核对数据（全走真实云函数）
const a = require('miniprogram-automator');
const SID = 'shop_u_mu6j87t1a283_sc_1792852528523';
(async () => {
  const mp = await a.connect({ wsEndpoint: 'ws://127.0.0.1:9424' });
  const out = await mp.evaluate(async () => {
    const SID2 = 'shop_u_mu6j87t1a283_sc_1792852528523';
    const log = [];
    try {
      // ① 先看有没有上次残留
      const r0 = await wx.cloud.callFunction({ name: 'getMaterial', data: { shop_id: SID2 } });
      const before = (((r0.result || {}).data || {}).list) || [];
      const dup = before.filter((x) => x.name === '豆腐E2E');
      if (dup.length) {
        for (const d of dup) {
          await wx.cloud.callFunction({ name: 'saveMaterial', data: {
            shop_id: SID2, client_request_id: 'del_' + Date.now() + Math.random(),
            material: { id: d.id, _delete: true },
          } });
        }
        log.push('cleaned=' + dup.length);
      }

      // ② 新增：1 件 = 200 元，1 件 = 10 公斤
      const r1 = await wx.cloud.callFunction({ name: 'saveMaterial', data: {
        shop_id: SID2, client_request_id: 't793m_' + Date.now(),
        material: {
          name: '豆腐E2E', purchase_unit: '件', base_unit: '克',
          purchase_price_fen: 20000,   // 200 元
          convert_factor: 10000,       // 10 公斤 = 10000 克
          yield_rate: 100, category: '蔬菜',
        },
      } });
      const rr1 = r1.result || {};
      if (rr1.code !== 'SUCCESS') { return 'ERR-saveMaterial:' + rr1.code + ':' + (rr1.msg || ''); }
      const mid = rr1.id || (rr1.data && rr1.data.id);
      log.push('mid=' + mid);

      // ③ 读回原料，看落库值
      const r2 = await wx.cloud.callFunction({ name: 'getMaterial', data: { shop_id: SID2 } });
      const mat = ((((r2.result || {}).data || {}).list) || []).filter((x) => x.id === mid)[0] || {};
      log.push('pu=' + mat.purchase_unit + '/base=' + mat.base_unit + '/cf=' + mat.convert_factor + '/price=' + mat.purchase_price_fen + '/net=' + mat.net_unit_cost + '/yr=' + mat.yield_rate);

      // ④ 建卡：豆腐 250 克，售价 10 元
      const r3 = await wx.cloud.callFunction({ name: 'saveCostCard', data: {
        shop_id: SID2, client_request_id: 't793c_' + Date.now(),
        card: { name: '豆腐测试E2E', mode: 'A', price_fen: 1000,
          lines: [{ material_id: mid, qty: '250', qty_unit: '克', line_kind: 'main' }] },
      } });
      const rr3 = r3.result || {};
      if (rr3.code !== 'SUCCESS') { return log.join(' | ') + ' || ERR-saveCostCard:' + JSON.stringify(rr3).slice(0, 200); }
      const cc = rr3.card_code || (rr3.data && rr3.data.card_code);
      log.push('cc=' + cc);

      // ⑤ 读回成本卡
      const r4 = await wx.cloud.callFunction({ name: 'getCostCard', data: { shop_id: SID2, card_code: cc } });
      const card = ((((r4.result || {}).data || {}).list) || [])[0] || {};
      const ln = (card.lines || [])[0] || {};
      log.push('qty=' + ln.quantity + ln.qty_unit + '/lineNet=' + ln.net_unit_cost + '/lineCost=' + ln.total_cost);
      log.push('cardCost=' + card.total_cost + '/price=' + card.price_fen + '/margin=' + card.gross_margin_pct);
      return log.join(' | ');
    } catch (e) { return 'EX:' + String((e && e.message) || e).slice(0, 200) + ' || ' + log.join(' | '); }
  });
  console.log('RESULT=' + out);
  await mp.disconnect();
})().catch((e) => { console.log('FATAL ' + (e && e.message || e)); process.exit(1); });
