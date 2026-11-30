// R815 探针：验证结果页「这笔钱怎么算出来的」五行等式在「一次性投入 > 0」时是否算得平
const { calcMonthlyProfit } = require('../cloudfunctions/saveLedger/service.js');

function run(name, clean) {
  const r = calcMonthlyProfit(clean);
  // 页面五行现在显示的算法（result.wxml:66-87）：收入 − 食材 − 费用 − 摊销 = 利润
  const pageSum = r.incomeTotalFen - r.realConsumeFen - r.expenseTotalFen - r.effectiveAmortizeFen;
  const real = r.totalFactorRealProfitFen;
  const diff = pageSum - real;
  console.log('---', name);
  console.log('  收入', r.incomeTotalFen, '食材', r.realConsumeFen, '费用', r.expenseTotalFen,
    '摊销', r.effectiveAmortizeFen, '一次性投入', r.effectiveLumpSumFen);
  console.log('  页面五行算出来 =', pageSum, ' 落库利润 =', real, ' 差额 =', diff,
    diff === 0 ? '✅ 平' : '❌ 算不平');
  console.log('  含一次性投入后 =', pageSum - r.effectiveLumpSumFen,
    (pageSum - r.effectiveLumpSumFen) === real ? '✅' : '❌');
  return { pageSum, real, diff };
}

const base = {
  incomeItems: [{ amountFen: 1000000 }],
  expenseItems: [{ amountFen: 200000 }],
  directConsumeFen: 300000,
  inventorySwitchOn: false,
  amortizeFen: 0,
  lumpSumFen: 0,
};
run('A 普通月（无一次性投入）', { ...base });
run('B 有一次性投入 5 万', { ...base, lumpSumFen: 500000 });
run('C 有摊销 3 万 + 一次性投入 5 万', { ...base, amortizeFen: 300000, lumpSumFen: 500000 });
run('D 盘点模式 + 一次性投入', { ...base, inventorySwitchOn: true, inventory: { openingFen: 100000, purchaseFen: 400000, closingFen: 150000 }, lumpSumFen: 500000 });
