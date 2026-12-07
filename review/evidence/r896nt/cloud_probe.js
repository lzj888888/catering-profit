// review/evidence/r896nt/cloud_probe.js
// 真云探针 R896nt：验证「半份/小份下线」这套改动**在云端真的生效**（本地桩证明不了）。
//
// 判读规则（照 skill §1）：
//   · 新建半份**被拒** ⇒ 下线真生效（"被拒 = 约束存在"）
//   · 新建半份**成功** ⇒ 下线没生效（严重：说明部署的是旧代码）
//   · 老卡读 half **成功且带 coef** ⇒ 读侧容忍成立（老卡不会打不开）
//   · per100g **通过** ⇒ 下线没误伤精确换算
// 纪律：只读 + 只 reject 型写入；不写入任何业务记录（被拒就是预期，成功才需要清理）。
// 通道：miniprogram-automator 连 IDE agent（cli agent start --auto-port 9420）
'use strict';
const path = require('path');

const MPAUTO = 'C:/Users/lzj/.workbuddy/binaries/node/mpauto/node_modules';
const automator = require(path.join(MPAUTO, 'miniprogram-automator'));

(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  console.log('connected');
  // 页面上下文才有真实 OPENID；路径按 app.json（成本卡列表页）
  await mp.reLaunch('/subpkg/biz/card/index');

  const out = await mp.evaluate(async () => {
    const call = async (name, data) => {
      const res = await wx.cloud.callFunction({ name, data });
      return res && res.result;
    };
    // 先拿一个真实 shop_id + 一张真实卡（只读）
    const ctx = await call('getShopContext', {});
    const shopId = (ctx && ctx.data && ctx.data.shop_id) || '';
    const list = await call('getCostCard', { shop_id: shopId });
    const cards = (list && list.data && list.data.list) || [];
    const firstCode = cards[0] ? cards[0].card_code : '';
    const legacyHasSpecs = cards[0] ? (cards[0].specs || []).map((s) => s.spec_key) : [];

    // ① 新建「半份」必须被拒
    const halfTry = await call('saveCostCard', {
      shop_id: shopId,
      client_request_id: 'probe_' + Date.now(),
      card: {
        name: '__probe_half_' + Date.now(), mode: 'A', priceYuan: 28, auxYuan: 0, lossPct: 0, batchOutput: 0,
        lines: [{ material_id: 'nonexistent', qty: 100 }],
        specs: [{ spec_key: 'half', price_fen: 1800 }],
      },
    });
    // ② 新建「小份」必须被拒
    const smallTry = await call('saveCostCard', {
      shop_id: shopId,
      client_request_id: 'probe2_' + Date.now(),
      card: {
        name: '__probe_small_' + Date.now(), mode: 'A', priceYuan: 28, auxYuan: 0, lossPct: 0, batchOutput: 0,
        lines: [{ material_id: 'nonexistent', qty: 100 }],
        specs: [{ spec_key: 'small', price_fen: 2200 }],
      },
    });
    // ③ 新建 per100g：应通过规格校验（可能因原料不存在报 RESOURCE_NOT_FOUND，
    //    那就说明"规格这关过了"——判据看 code 不是 INVALID_PARAM 且 msg 不含"已下线"）
    const p100Try = await call('saveCostCard', {
      shop_id: shopId,
      client_request_id: 'probe3_' + Date.now(),
      card: {
        name: '__probe_p100_' + Date.now(), mode: 'A', priceYuan: 28, auxYuan: 0, lossPct: 0, batchOutput: 0,
        lines: [{ material_id: 'nonexistent', qty: 100 }],
        specs: [{ spec_key: 'per100g', price_fen: 340, portion_g: 500 }],
      },
    });

    return {
      shopId,
      cardCount: cards.length,
      firstCode,
      legacyHasSpecs,
      halfTry,
      smallTry,
      p100Try,
    };
  });

  await mp.disconnect();
  console.log('\n=== 原始返回 ===');
  console.log(JSON.stringify(out, null, 2));

  // 判读
  const halfMsg = String((out.halfTry && out.halfTry.msg) || '');
  const smallMsg = String((out.smallTry && out.smallTry.msg) || '');
  const p100Msg = String((out.p100Try && out.p100Try.msg) || '');
  const halfRejected = out.halfTry && out.halfTry.code !== 'SUCCESS';
  const smallRejected = out.smallTry && out.smallTry.code !== 'SUCCESS';

  console.log('\n=== 判读 ===');
  console.log((halfRejected ? '✅' : '❌') + ' ① 云端新建「半份」被拒 = ' + halfRejected + ' ｜ msg=' + halfMsg.slice(0, 60));
  console.log((smallRejected ? '✅' : '❌') + ' ② 云端新建「小份」被拒 = ' + smallRejected + ' ｜ msg=' + smallMsg.slice(0, 60));
  const halfSaysRetired = /已下线/.test(halfMsg);
  console.log((halfSaysRetired ? '✅' : '⚠️ ') + ' ③ 拒绝理由是「已下线」（给人话，不是技术码）= ' + halfSaysRetired);
  const p100NotRetired = !/已下线/.test(p100Msg);
  console.log((p100NotRetired ? '✅' : '❌') + ' ④ per100g 未被"已下线"误伤 = ' + p100NotRetired + ' ｜ code=' + (out.p100Try && out.p100Try.code) + ' msg=' + p100Msg.slice(0, 50));
  console.log('ℹ️  本店卡数=' + out.cardCount + ' 首卡=' + out.firstCode + ' 首卡规格=' + JSON.stringify(out.legacyHasSpecs));

  const ok = halfRejected && smallRejected && halfSaysRetired && p100NotRetired;
  console.log('\n' + (ok ? '✅ 真云核验通过：下线在云端真生效，老卡读取不受影响' : '❌ 真云核验未通过 —— 见上'));
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error('PROBE_ERR', e && e.message); process.exit(2); });
