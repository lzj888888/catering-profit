// R894 审计桩：原样 require 生产 groupon/index.js，跑「零价卡」与「正常卡」对照
const path=require('path'),fs=require('fs');
const ROOT=path.resolve(__dirname,'../../..');
const PAGE=path.join(ROOT,'subpkg/biz/groupon/index.js');
function mk(list){
  let cfg=null;
  global.wx={
    cloud:{callFunction:async()=>({result:{code:'SUCCESS',data:{list}}})},
    setNavigationBarTitle(){},showToast(){},showModal(o){ if(o.success) o.success({confirm:true}); },
    getAccountInfoSync:()=>({miniProgram:{envVersion:'release'}}),
  };
  global.getApp=()=>({globalData:{shopLoaded:true,shop_id:'s'}});
  global.Page=c=>{cfg=c};
  const m={exports:{}};
  new Function('module','exports','require','__dirname','__filename',fs.readFileSync(PAGE,'utf8'))(
    m,m.exports,p=>require(/^[./]/.test(p)?path.resolve(path.dirname(PAGE),p):p),path.dirname(PAGE),PAGE);
  const pg=Object.assign({},cfg); pg.data=JSON.parse(JSON.stringify(cfg.data));
  pg.setData=function(x){for(const k in x)this.data[k]=x[k]};
  return pg;
}
(async()=>{
  // 场景1：零价卡（total_cost_fen=0，真实情况=有行原料没填价）
  const p1=mk([{card_code:'Z',name:'零价卡·宫保鸡丁',card_type:1,total_cost_fen:0,price_fen:5000}]);
  await p1.load(); p1.onPick({detail:{value:0}});
  p1.data.priceYuan='50'; p1.data.ratePct='6';
  await p1.onCalc();
  console.log('零价卡 → 成本=' + p1.data.dishes[0].unit_cost_fen + ' 分');
  console.log('  到手=' + p1.data.view.net + ' 毛利=' + p1.data.view.profit + ' 毛利率=' + p1.data.view.profitRate + '%');
  console.log('  有"亏损"提示吗:', p1.data.result.profitFen < 0);

  // 场景2：正常卡对照
  const p2=mk([{card_code:'N',name:'正常卡',card_type:1,total_cost_fen:1470,price_fen:5000}]);
  await p2.load(); p2.onPick({detail:{value:0}});
  p2.data.priceYuan='50'; p2.data.ratePct='6';
  await p2.onCalc();
  console.log('\n正常卡 → 成本=' + p2.data.dishes[0].unit_cost_fen + ' 分');
  console.log('  到手=' + p2.data.view.net + ' 毛利=' + p2.data.view.profit + ' 毛利率=' + p2.data.view.profitRate + '%');

  console.log('\n判据：零价卡毛利率 =', p1.data.view.profitRate, '| 正常卡 =', p2.data.view.profitRate);
  console.log('⇒ 零价卡若显示 100% 且无任何提示 = 缺口坐实');
})();
