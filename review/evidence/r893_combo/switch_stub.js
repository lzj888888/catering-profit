// R893 追加：团购页「算完 A 套餐 → 切到 B 套餐」状态残留真跑（页面桩）
// 生产源码原样 require，只在内存里跑，不落盘、不改业务代码。
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '../../../');
const PAGE = path.join(ROOT, 'subpkg/biz/groupon/index.js');

const toasts = [];
function makeEnv(variant) {
  let cfg = null;
  const g = {
    Page: (c) => { cfg = c; },
    getApp: () => ({ globalData: { shopLoaded: true, shop_id: 'shop_test' } }),
    wx: {
      cloud: { callFunction: async () => ({
        result: { code: 'SUCCESS', data: { list: [
          { card_code: 'A', name: '套餐A·6菜', card_type: 3, total_cost_fen: 1470, price_fen: 0 },
          { card_code: 'B', name: '套餐B·8菜', card_type: 3, total_cost_fen: 3200, price_fen: 0 },
        ] } },
      }) },
      setNavigationBarTitle: () => {},
      showToast: (o) => toasts.push(o.title),
      getAccountInfoSync: () => ({ miniProgram: { envVersion: 'release' } }),
    },
  };
  Object.assign(global, g);

  // variant='fixed' 时在内存里把 onPick 改成"切卡即清结果"，作为对照判据
  let src = fs.readFileSync(PAGE, 'utf8');
  if (variant === 'fixed') {
    const needle = 'this.setData({ cardIndex: i });';
    if (!src.includes(needle)) throw new Error('变异锚点未找到');
    src = src.replace(needle, 'this.setData({ cardIndex: i, result: null, view: null });');
  }
  const mod = { exports: {} };
  const fakeRequire = (p) => require(/^[./]/.test(p) ? path.resolve(path.dirname(PAGE), p) : p);
  new Function('module', 'exports', 'require', '__dirname', '__filename', src)(
    mod, mod.exports, fakeRequire, path.dirname(PAGE), PAGE);

  const p = Object.assign({}, cfg);
  p.data = JSON.parse(JSON.stringify(cfg.data));
  p.setData = function (patch) { for (const k in patch) this.data[k] = patch[k]; };
  return p;
}

async function scenario(variant) {
  const p = makeEnv(variant);
  await p.load();
  await p.onPrice({ detail: { value: '65' } });
  await p.onRate({ detail: { value: '6' } });

  p.onPick({ detail: { value: 0 } });           // 选套餐 A
  await p.onCalc();
  const afterA = { cost: p.data.dishes[p.data.cardIndex].unit_cost_fen,
                   net: p.data.view && p.data.view.net,
                   profit: p.data.view && p.data.view.profit,
                   hasResult: !!p.data.result };

  p.onPick({ detail: { value: 1 } });           // 切到套餐 B（没有重新点算）
  const afterPickB = { picked: p.data.dishes[p.data.cardIndex].name,
                       cost: p.data.dishes[p.data.cardIndex].unit_cost_fen,
                       net: p.data.view && p.data.view.net,
                       profit: p.data.view && p.data.view.profit,
                       hasResult: !!p.data.result };

  await p.onCalc();                             // 点算 B
  const afterCalcB = { net: p.data.view && p.data.view.net,
                       profit: p.data.view && p.data.view.profit,
                       hasResult: !!p.data.result };
  return { afterA, afterPickB, afterCalcB };
}

(async () => {
  const cur = await scenario('current');
  const fix = await scenario('fixed');
  console.log('=== 当前生产源码 ===');
  console.log(JSON.stringify(cur, null, 2));
  console.log('=== 对照：内存变异 onPick 清结果 ===');
  console.log(JSON.stringify(fix, null, 2));

  const stale = cur.afterPickB.hasResult && cur.afterPickB.net === cur.afterA.net;
  const fixedOk = !fix.afterPickB.hasResult;
  // 退出重进 = 新建 Page 实例 → onLoad 重新拉卡，data 回到初始（无残留）
  const fresh = makeEnv('current');
  const freshHasResult = !!fresh.data.result;

  console.log('\n判据1 当前切卡后仍显示A的结果（残留）:', stale ? 'TRUE  ← 缺陷坐实' : 'FALSE');
  console.log('判据2 修复版切卡后无结果:', fixedOk ? 'TRUE  ← 测试有分辨力' : 'FALSE');
  // 🔴 到手额与成本无关（只由团购价/佣金/推广费决定），切卡前后都是 61.10 属正确；
  //    真正随成本变化的是毛利：A 46.40 → B 29.10，差 17.30 元。
  console.log('判据3 点算B后毛利按B成本重算:', cur.afterCalcB.profit !== cur.afterA.profit ? 'TRUE' : 'FALSE',
              '(A 毛利=', cur.afterA.profit, ' B 毛利=', cur.afterCalcB.profit, ')');
  console.log('判据4 到手额切卡后未变（正确，与成本无关）:', cur.afterCalcB.net === cur.afterA.net ? 'TRUE' : 'FALSE');
  console.log('判据5 退出重进新建实例无残留:', !freshHasResult ? 'TRUE' : 'FALSE');
})();
