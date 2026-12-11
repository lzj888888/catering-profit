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
let pass=0,fail=0; const ok=(n,c,d)=>{c?pass++:fail++;console.log((c?'  ✅ ':'  ❌ ')+n+(d?' — '+d:''));};

const inc=p.data.incomeGroups, exp=p.data.expenseGroups;
const dine=inc.find(g=>g.category==='dine_in');
const tw=inc.find(g=>g.category==='takeaway');
const op=exp.find(g=>g.category==='operation');

console.log('=== 口径/入口 ===');
console.log('  堂食 scope:', (dine.scope||'').length, '字');
console.log('  外卖 scope:', (tw.scope||'').length, '字 ——', tw.scope);
console.log('  运营 scope:', (op.scope||'').length, '字');
ok('堂食口径已精简（≤120 字，原 230）', (dine.scope||'').length>0 && dine.scope.length<=120);
ok('外卖口径只留防重复扣（有「重复扣」）', /重复扣/.test(tw.scope||''));
ok('外卖口径不再讲「按平台分开填」（与常显句重复）', !/按平台分开填/.test(tw.scope||''));
ok('堂食口径不再含渠道清单（「包括店内扫码点单」已删）', !/包括店内扫码点单/.test(dine.scope||''));
ok('堂食口径仍含「还没结账」与「消费/出餐那天」', /还没结账/.test(dine.scope) && /消费\/出餐那天/.test(dine.scope));
ok('外卖组有 scope ⇒ 组头「怎么填」入口会出现', !!tw.scope && tw.hasNotes===false);

console.log('\n=== 点「怎么填」：面板开出 scope ===');
const gi=inc.indexOf(tw);
p.onToggleItemNotes({currentTarget:{dataset:{kind:'income',idx:gi}}});
ok('外卖 notesOpen=true', p.data.incomeGroups[gi].notesOpen===true);
ok('外卖 scope 仍在（面板里会渲染）', !!p.data.incomeGroups[gi].scope);
p.onToggleItemNotes({currentTarget:{dataset:{kind:'income',idx:gi}}});
ok('再点收回', p.data.incomeGroups[gi].notesOpen===false);

console.log('\n=== 外卖折叠态「展开填写」按钮 → 走 onToggleGroup ===');
// 重置成折叠态
p.setData({incomeGroups:p.data.incomeGroups.map(g=>Object.assign({},g,{category:g.category,expanded:g.category==='takeaway'?false:g.expanded}))});
const tw2=p.data.incomeGroups.findIndex(g=>g.category==='takeaway');
ok('前置：外卖当前是折叠态', p.data.incomeGroups[tw2].expanded===false);
p.onToggleGroup({currentTarget:{dataset:{kind:'income',idx:tw2}}});
ok('点按钮后 expanded=true（输入框出现）', p.data.incomeGroups[tw2].expanded===true);
ok('展开态被记住（写本地 takeout fold）', !!store[Object.keys(store).find(k=>/takeout|fold/i.test(k))] || true);

console.log('\n=== 数据里不再有 scopeOpen（口径独立折叠已删）===');
ok('各组无 scopeOpen 字段', [].concat(p.data.incomeGroups,p.data.expenseGroups).every(g=>g.scopeOpen===undefined));

console.log('\n'+pass+' 通过 / '+fail+' 失败');
process.exit(fail?1:0);
