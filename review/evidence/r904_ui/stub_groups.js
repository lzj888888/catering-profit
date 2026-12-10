// R904 桩跑：确认新手/老手移除 + 单行化之后，组的注释装配/展开态仍然对
const fs=require('fs'),path=require('path');
const ROOT='C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const PAGE=path.join(ROOT,'subpkg/biz/month/input.js');
const {TERMS}=require(path.join(ROOT,'miniprogram/i18n/terms.js'));
let cfg=null;const store={};
const mockApi={call:async()=>({}),fenToYuan:(f,d)=>((Number(f)||0)/100).toFixed(d===undefined?2:d),yuanToFen:y=>Math.round((Number(y)||0)*100),toastError:()=>{},ensureShop:async()=>({shop_id:'s1'})};
const MOCKS={'../../../utils/api.js':mockApi,
 '../../../utils/ui.js':{nowMonth:()=>'2026-12',prevMonth:m=>m,recentMonths:()=>['2026-12'],setTitle:()=>{},withinGrace:()=>false},
 '../../../utils/entitlement.js':{fetchEntitlement:async()=>({expire_at:0,is_active:false,days_left:0}),isPaid:()=>false,expireSoonDays:()=>0},
 '../../../miniprogram/i18n/terms.js':{TERMS},
 '../../../utils/profitLabel.js':{pickProfitLabel:()=>({title:'',note:'',basis:'',tip:'',amortText:'',lumpText:'',closingFen:null})}};
function mr(b){return function(r){if(Object.prototype.hasOwnProperty.call(MOCKS,r))return MOCKS[r];if(r[0]==='.')return require(path.resolve(b,r));return require(r);};}
global.Page=c=>{cfg=c};global.getApp=()=>({globalData:{switches:{inv:true},shop_id:'s1'}});
global.getCurrentPages=()=>[{route:'subpkg/biz/month/input'}];
global.wx={getStorageSync:k=>store[k],setStorageSync:(k,v)=>{store[k]=v},removeStorageSync:k=>{delete store[k]},showModal:()=>{},showToast:()=>{},navigateTo:()=>{},navigateBack:()=>{},setNavigationBarTitle:()=>{},stopPullDownRefresh:()=>{},getSystemInfoSync:()=>({windowWidth:375,windowHeight:667,statusBarHeight:20}),createSelectorQuery:()=>({select:()=>({boundingClientRect:()=>({exec:()=>{}})}),in:()=>({select:()=>({boundingClientRect:()=>({exec:()=>{}})})})}),nextTick:f=>f&&f(),canIUse:()=>false,getFileSystemManager:()=>({}),showLoading:()=>{},hideLoading:()=>{}};
const src=fs.readFileSync(PAGE,'utf8');
new Function('module','exports','require','__dirname','__filename',src)({exports:{}},{},mr(path.dirname(PAGE)),path.dirname(PAGE),PAGE);
const p=Object.assign({},cfg);p.data=JSON.parse(JSON.stringify(cfg.data));p.setData=function(o){Object.assign(this.data,o)};
p.data.month='2026-12';p.data.dineMode='detail';p.initGroups();
// 首月真实场景：ensureRecurring 会把常规科目铺成行（并展开该组）
p.data.prevHasData=false; p.hasAnyFilled=()=>false; p.ensureRecurring();

let pass=0,fail=0;
const ok=(n,c,d)=>{ if(c){pass++;console.log('  ✅ '+n+(d?' — '+d:''));} else {fail++;console.log('  ❌ '+n+(d?' — '+d:''));} };

const inc=p.data.incomeGroups, exp=p.data.expenseGroups;
const all=inc.concat(exp);
console.log('=== 组装配 ===');
all.forEach(g=>console.log('  '+g.label.padEnd(10)+' core='+String(!!g.core).padEnd(5)+' expanded='+String(!!g.expanded).padEnd(5)
  +' rows='+(g.rows||[]).length+' hasNotes='+String(!!g.hasNotes).padEnd(5)+' noteList='+((g.noteList||[]).length)
  +' hasPromo='+!!g.hasPromo));

console.log('\n=== 断言 ===');
ok('共 7 组（3 收入 + 4 费用）', all.length===7, inc.length+'+'+exp.length);
ok('非核心组默认全部折叠', all.filter(g=>!g.core).every(g=>!g.expanded),
   all.filter(g=>!g.core).map(g=>g.label).join('/'));
ok('注释全部默认收起', all.every(g=>!g.notesOpen));
const dine=inc.find(g=>g.category==='dine_in');
ok('堂食组算出渠道说明（原来按 notesOn 判会漏）', !!dine && dine.hasNotes && (dine.noteList||[]).length>0,
   dine? (dine.noteList||[]).map(x=>x.name).join('、') : 'no dine');
const op=exp.find(g=>g.category==='operation');
ok('运营费用组算出说明', !!op && op.hasNotes && (op.noteList||[]).length>0,
   op? (op.noteList||[]).length+' 条' : 'no op');
const mk=exp.find(g=>g.category==='marketing');
ok('营销组标出 hasPromo（推广费折叠块随之搬过去）', !!mk && !!mk.hasPromo, mk? 'noteList '+((mk.noteList||[]).length) : 'no marketing');

console.log('\n=== 点「怎么填」：收入 / 费用各一次 ===');
const iDine=inc.indexOf(dine);
p.onToggleItemNotes({currentTarget:{dataset:{kind:'income',idx:iDine}}});
ok('收入侧 notesOpen 翻成 true', p.data.incomeGroups[iDine].notesOpen===true);
ok('费用侧不受影响（分侧正确）', p.data.expenseGroups.every(g=>!g.notesOpen));
p.onToggleItemNotes({currentTarget:{dataset:{kind:'income',idx:iDine}}});
ok('再点一次收回 false', p.data.incomeGroups[iDine].notesOpen===false);
const iOp=exp.indexOf(op);
p.onToggleItemNotes({currentTarget:{dataset:{kind:'expense',idx:iOp}}});
ok('费用侧 notesOpen 翻成 true', p.data.expenseGroups[iOp].notesOpen===true);

console.log('\n=== 首屏可见行数（折叠态每组 1 行）===');
let rows=0; all.forEach(g=>{ rows += g.expanded ? (g.rows||[]).length : Math.min(1,(g.rows||[]).length); });
console.log('  可见行 =', rows, '（7 组 × 1 行）');
ok('首屏 7 行（不展开时）', rows===7, String(rows));

console.log('\n'+pass+' 通过 / '+fail+' 失败');
process.exit(fail?1:0);
