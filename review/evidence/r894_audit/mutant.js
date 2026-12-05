// 变异回灌：内存里给团购页接上 trustworthy 判据，证明零价卡能被挡住（判据有分辨力）
const path=require('path'),fs=require('fs');
const ROOT=path.resolve(__dirname,'../../..');
const PAGE=path.join(ROOT,'subpkg/biz/groupon/index.js');
let src=fs.readFileSync(PAGE,'utf8');
// 变异1：load 时保留 trustworthy
src=src.replace("unit_cost_fen: c.total_cost_fen || 0,","unit_cost_fen: c.total_cost_fen || 0, trustworthy: c.trustworthy,");
// 变异2：doCalc 前置 —— 不可信就拒绝出数
src=src.replace("  doCalc(idx) {","  doCalc(idx) {\n    if (this.data.dishes[idx] && this.data.dishes[idx].trustworthy === false) { wx.showToast({title:'成本未补全' }); return; }");
let cfg=null;
global.wx={
  cloud:{callFunction:async()=>({result:{code:'SUCCESS',data:{list:[{card_code:'Z',name:'零价卡',card_type:1,total_cost_fen:0,trustworthy:false,price_fen:5000}]}}})},
  setNavigationBarTitle(){},showToast(o){this._t=(this._t||[]).concat(o&&o.title)},
  showModal(o){if(o.success)o.success({confirm:true})},
  getAccountInfoSync:()=>({miniProgram:{envVersion:'release'}}),
};
global.getApp=()=>({globalData:{shopLoaded:true,shop_id:'s'}});
global.Page=c=>{cfg=c};
const m={exports:{}};
new Function('module','exports','require','__dirname','__filename',src)(
  m,m.exports,p=>require(/^[./]/.test(p)?path.resolve(path.dirname(PAGE),p):p),path.dirname(PAGE),PAGE);
const pg=Object.assign({},cfg); pg.data=JSON.parse(JSON.stringify(cfg.data));
pg.setData=function(x){for(const k in x)this.data[k]=x[k]};
(async()=>{
  await pg.load(); pg.onPick({detail:{value:0}});
  pg.data.priceYuan='50'; pg.data.ratePct='6';
  await pg.onCalc();
  console.log('变异后（接了 trust）零价卡 → result=', pg.data.result, ' view=', pg.data.view);
  console.log('判据：变异后不出 100% 假数 ⇒', pg.data.result === null ? 'TRUE（缺口可修）' : 'FALSE');
})();
