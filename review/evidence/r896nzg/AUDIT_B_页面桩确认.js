// 坐实 B：券未填每单金额时，回本段是否给出错误结论
const fs=require('fs'),vm=require('vm'),path=require('path');
const file=path.resolve('subpkg/tools/promo/index.js');
const req=require('module').createRequire(file);
function page(){
  let cfg=null;
  const s={require:req,module:{exports:{}},exports:{},Page:o=>{cfg=o},getApp:()=>({globalData:{}}),wx:{}};
  vm.createContext(s);vm.runInContext(fs.readFileSync(file,'utf8'),s);
  const p=Object.assign({},cfg);p.data=JSON.parse(JSON.stringify(cfg.data));
  p.setData=function(patch,cb){for(const k in patch)this.data[k]=patch[k];if(cb)cb();};
  p.onLoad();return p;
}
function pickVoucher(p){const i=['off','threshold','gift','bogo','nth','voucher'].indexOf('voucher');p.onKindChange({detail:{value:i}});return p;}
for(const [label,rule,margin] of [
  ['券39代100 未填每单金额 毛利55%', {face:'39',threshold:'100',limit:'2'}, '55'],
  ['券39代100 填每单360 毛利55%', {face:'39',threshold:'100',limit:'2',avgPrice:'360'}, '55'],
  ['券80代100 未填每单金额 毛利55%', {face:'80',threshold:'100',limit:'2'}, '55'],
]){
  const p=pickVoucher(page());
  p.data.rule=rule;p.data.marginPct=margin;p.data.revenueYuan='8000';p.data.avgPriceYuan=rule.avgPrice||'';
  p.recalc();
  const d=p.data;
  console.log('\n# '+label);
  console.log('  equiv=',JSON.stringify(d.equiv));
  console.log('  back =',d.back?{ok:d.back.ok,reason:d.back.reason,newMarginPct:d.back.newMarginPct,revenueNeededYuan:d.back.revenueNeededYuan}:null);
  console.log('  ==> 页面回本段渲染:', !d.back?'空提示':(!d.back.ok?'❌「卖越多亏越多/临界'+d.back.criticalShow+'」':'✅ 保本'+d.back.revenueNeededYuan+' 新毛利'+d.back.newMarginPct+'%'));
}
