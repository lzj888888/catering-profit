// review/evidence/r896ny/apply_test.js
// 端到端验证「填入规格售价」：造一条试算结果 → 调回填 → 读 state → 截图看输入框
'use strict';
const path = require('path');
const fs = require('fs');
const MPAUTO = 'C:/Users/lzj/.workbuddy/binaries/node/mpauto/node_modules';
const automator = require(path.join(MPAUTO, 'miniprogram-automator'));
const OUT = process.argv[2] || 'review/evidence/r896ny/shots';
const WS = process.argv[3] || 'ws://127.0.0.1:9420';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const R = [];
const chk = (n, ok, d) => { R.push({ n, ok: !!ok, d: String(d == null ? '' : d) }); console.log((ok ? '  ✅ ' : '  ❌ ') + n + (d != null ? ' —— ' + d : '')); };

(async () => {
  const mp = await automator.connect({ wsEndpoint: WS });
  console.log('connected');
  const shot = async (name) => { for (let i = 0; i < 3; i++) { try { await mp.screenshot({ path: path.join(OUT, name) }); return true; } catch (e) { await sleep(1500); } } return false; };

  try { await mp.evaluate((u) => { wx.reLaunch({ url: u, fail: () => {} }); return 1; }, '/subpkg/biz/card/edit'); } catch (e) { console.log('reLaunch timeout（吞）'); }
  let ok = false;
  for (let i = 0; i < 12; i++) {
    await sleep(2000);
    try { const r = await mp.evaluate(() => { const p = getCurrentPages().at(-1); return { route: p && p.route, loading: p && p.data && p.data.loading }; }); if (r && r.route === 'subpkg/biz/card/edit' && r.loading === false) { ok = true; break; } } catch (e) {}
  }
  chk('页面到位', ok);
  if (!ok) process.exit(3);
  await sleep(2000);

  // 切专业模式 + 展开，让规格区可见（spec-box 只在 pro 显示）
  await mp.evaluate(() => {
    const p = getCurrentPages().at(-1);
    p.setData({ inputMode: 'pro', showMore: true, cardType: '1' });
    return 1;
  }).catch((e) => console.log('set mode:', e.message));
  await sleep(1800);
  await shot('A_spec_box_visible.png');

  // 造一条「试算已完成」的规格行（数据形态与 calcSpecs 产出完全一致）
  const before = await mp.evaluate(() => {
    const p = getCurrentPages().at(-1);
    const rows = [{
      spec_key: 'per100g', name: '每100克', enabled: true, portionG: '500', priceYuan: '',
      result: {
        spec_key: 'per100g', name: '每100克', coef: 0.2, price_fen: 0, unit_cost_fen: 3620,
        needPortion: false, costYuan: '36.20', marginPct: null, suggestYuan: '7.24',
        reverse_price_fen: 724,
      },
    }];
    p.setData({ specRows: rows });
    return { priceYuanBefore: p.data.specRows[0].priceYuan, hasResult: !!p.data.specRows[0].result };
  }).catch((e) => ({ err: e.message }));
  console.log('BEFORE:', JSON.stringify(before));
  chk('回填前：规格售价为空', before && before.priceYuanBefore === '', JSON.stringify(before));

  await sleep(1200);
  await shot('B_before_apply.png');

  // 真调回填（等于点那行蓝字）
  const after = await mp.evaluate(() => {
    const p = getCurrentPages().at(-1);
    p.useSpecSuggest({ currentTarget: { dataset: { spec: 'per100g' } } });
    return { priceYuanAfter: p.data.specRows[0].priceYuan, resultStillThere: !!p.data.specRows[0].result };
  }).catch((e) => ({ err: e.message }));
  console.log('AFTER:', JSON.stringify(after));
  chk('点「填入规格售价」后：该格 = 7.24', after && String(after.priceYuanAfter) === '7.24', JSON.stringify(after));

  await sleep(1500);
  const s2 = await shot('C_after_apply.png');
  chk('回填后截图', s2);

  const passN = R.filter((r) => r.ok).length;
  console.log('\n===== 回填端到端：' + passN + ' / ' + R.length + ' =====');
  fs.writeFileSync(path.join(OUT, 'apply_result.json'), JSON.stringify(R, null, 1));
  try { await mp.disconnect(); } catch (e) {}
  process.exit(passN === R.length ? 0 : 1);
})().catch((e) => { console.error('ERR', e && e.message); process.exit(2); });
