const path=require('path');const ROOT=path.resolve(__dirname,'../../..');
global.getApp=()=>({globalData:{shop_id:'x'}});
global.wx={getStorageSync:()=>'',setStorageSync:()=>{},removeStorageSync:()=>{},showToast:()=>{},showModal:()=>{},navigateBack:()=>{},setNavigationBarTitle:()=>{},pageScrollTo:()=>{},showLoading:()=>{},hideLoading:()=>{},cloud:{callFunction:async()=>({result:{code:'SUCCESS',data:{}}})}};
let cfg=null;global.Page=c=>{cfg=c;};
for(const m of ['utils/api.js','utils/ui.js']){const p=require.resolve(path.join(ROOT,m));require.cache[p]={id:p,filename:p,loaded:true,exports:{ensureShop:async()=>{},call:async()=>({list:[]}),toastError:()=>{},fenToYuan:n=>String(n/100),yuanToFen:y=>Math.round(y*100),setTitle:()=>{}}};}
require(path.join(ROOT,'subpkg/biz/material/edit.js'));const mk=()=>{const s=Object.assign({},cfg,{data:JSON.parse(JSON.stringify(cfg.data))});s.setData=function(o,cb){Object.assign(this.data,o);if(cb)cb();};return s;};
const s=mk();
s.onUnit({detail:{value:'斤'}});
console.log('输入框改「斤」后：');
console.log('  purchase_unit='+s.data.purchase_unit+' convQty='+s.data.convQty+' '+s.data.convUnit+' cf='+s.data.convert_factor+' 留痕='+s.data.enteredQty+' '+s.data.enteredUnit);
console.log('  提示: '+s.data.convertHint);
