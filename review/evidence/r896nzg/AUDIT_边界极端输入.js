const P=require('../utils/promoCalc.js');
let bad=0;
const finite=(o,ks)=>ks.every(k=>o[k]==null||(typeof o[k]==='number'&&isFinite(o[k])));
console.log('=== 券等效 极端输入 ===');
for(const [a,f,t,l] of [[1,0.01,100,100],[1e12,39,100,2],[NaN,39,100,2],[Infinity,39,100,2],[-5,39,100,2],[100,100,100,2],[100,39,100,-1],[100,39,100,'abc'],[360,39,100,1.9]]){
  const r=P.promoEquivalent({avgPrice:a,face:f,threshold:t,limit:l});
  const okf=r.ok?finite(r,['d','cutTotal','used','faceDiscount']):true;
  const sane=!r.ok||(r.d>0&&r.d<=1&&r.cutTotal>0&&r.used>=1);
  if(!okf||!sane)bad++;
  console.log('  a='+a+' f='+f+' t='+t+' l='+l+' →',r.ok?('d='+r.d+' used='+r.used+' cut='+r.cutTotal):r.reason, (!okf||!sane)?'🔴':'');
}
console.log('=== 目标反推 极端输入 ===');
for(const [tg,g,p] of [[1,100,80],[1,0.0001,80],[1e12,50,80],[10000,50,0],[10000,50,-1],[10000,50,1e12],[10000,100,80]]){
  const r=P.targetRevenueForProfit({targetProfitYuan:tg,newMarginPct:g,avgPriceYuan:p});
  const okf=r.ok?finite(r,['revenueNeededYuan','ordersNeeded']):true;
  const sane=!r.ok||(r.revenueNeededYuan>0&&(r.ordersNeeded==null||r.ordersNeeded>=1));
  if(!okf||!sane)bad++;
  console.log('  target='+tg+' g='+g+' price='+p+' →',r.ok?('rev='+r.revenueNeededYuan+' orders='+r.ordersNeeded):r.reason, (!okf||!sane)?'🔴':'');
}
console.log('=== 结论：异常数='+bad+' ===');
process.exit(bad?1:0);
