const path=require('path');
const ROOT=require('path').resolve(__dirname,'../..');
const svc=require(path.join(ROOT,'cloudfunctions/getDishReview/service.js'));
const {normalizeDishName}=require(path.join(ROOT,'cloudfunctions/common/dishKey.js'));
const {buildDishCardIndex,matchDishName,parseAliases}=require(path.join(ROOT,'cloudfunctions/common/dishCardIndex.js'));
const {sanitizeAliases}=require(path.join(ROOT,'cloudfunctions/saveCostCard/validate.js'));
const toMonth=(s)=>String(s).slice(0,7);
let pass=0,fail=0;
const ck=(n,c,d)=>{ if(c){pass++;console.log('  ✅ '+n)} else {fail++;console.log('  ❌ '+n+'  → '+(d===undefined?'':JSON.stringify(d)))} };

console.log('\n=== ① 写侧清洗 sanitizeAliases ===');
ck('逗号串拆开', JSON.stringify(sanitizeAliases('本店红烧肉,红烧肉(大份)','红烧肉'))===JSON.stringify(['本店红烧肉','红烧肉(大份)']), sanitizeAliases('本店红烧肉,红烧肉(大份)','红烧肉'));
ck('中文逗号也拆', sanitizeAliases('A，B','x').length===2, sanitizeAliases('A，B','x'));
ck('排除与卡名相同', sanitizeAliases(['红烧肉','本店红烧肉'],'红烧肉').length===1, sanitizeAliases(['红烧肉','本店红烧肉'],'红烧肉'));
ck('去重', sanitizeAliases(['甲','甲'],'x').length===1);
ck('空串丢弃', sanitizeAliases(['','  ',null],'x').length===0);
ck('JSON 串形态', sanitizeAliases('["甲","乙"]','x').length===2, sanitizeAliases('["甲","乙"]','x'));
ck('上限 20 条', sanitizeAliases(Array.from({length:30},(_,i)=>'名'+i),'x').length===20);

console.log('\n=== ② 真实落库形态（saveCostCard 存 JSON 字符串）能否被读出 ===');
const cardsSaved=[{card_code:'c1',version:1,name:'红烧肉',total_cost:2000,
  aliases: JSON.stringify(['本店红烧肉','红烧肉(大份)'])}];
const idx=buildDishCardIndex(cardsSaved);
ck('主名可匹配', matchDishName(idx,'红烧肉').matched);
ck('别名1可匹配', matchDishName(idx,'本店红烧肉').matched, matchDishName(idx,'本店红烧肉'));
ck('别名2可匹配', matchDishName(idx,'红烧肉(大份)').matched);
ck('真值：都指向 c1', idx.nameToCode.get('本店红烧肉')==='c1');
ck('不同名的菜仍不匹配', !matchDishName(idx,'宫保鸡丁').matched);

console.log('\n=== ③ 读侧 rankReview 端到端（销量表写别名能否算出来）===');
const sales=[{dish_key:'本店红烧肉',qty:10,amount:50000}];
const r=svc.rankReview(sales,cardsSaved,{normalizeDishName,toMonth});
ck('销量表用别名 ⇒ 匹配到 1 道', r.ranked.length===1, {ranked:r.ranked.length,unmatched:r.unmatched.length});
ck('未匹配为 0', r.unmatched.length===0);
ck('毛利算得对（500-200=300 元）', Math.round(r.ranked[0].grossFen/100)===300, r.ranked[0]&&r.ranked[0].grossFen);

console.log('\n=== ④ 预览与读侧同口径（同一份卡、同一个菜名）===');
// 预览用同一 index + matchDishName；读侧用 rankReview —— 两者必须同答
const probes=['红烧肉','本店红烧肉','红烧肉(大份)','宫保鸡丁'];
probes.forEach((nm)=>{
  const pv=matchDishName(buildDishCardIndex(cardsSaved),nm).matched;
  const rr=svc.rankReview([{dish_key:nm,qty:1,amount:1000}],cardsSaved,{normalizeDishName,toMonth});
  const rd=rr.ranked.length===1;
  ck('同口径：'+nm+' → 预览='+pv+' 读侧='+rd, pv===rd);
});

console.log('\n=== ⑤ 重名先到先得（不静默覆盖）===');
const dup=[{card_code:'a',version:1,name:'红烧肉',total_cost:100},
           {card_code:'b',version:1,name:'红烧肉',total_cost:200}];
const di=buildDishCardIndex(dup);
ck('重名记入 dupNames', di.dupNames.length===1, di.dupNames);
ck('先到先得（保留 a，不覆盖）', di.nameToCode.get('红烧肉')==='a', di.nameToCode.get('红烧肉'));

console.log('\n=== ⑥ 别名抢别人主名 → kind=alias-vs-name ===');
const cross=[{card_code:'a',version:1,name:'红烧肉',total_cost:100},
             {card_code:'b',version:1,name:'梅菜扣肉',total_cost:200,aliases:JSON.stringify(['红烧肉'])}];
const ci=buildDishCardIndex(cross);
ck('主名优先于别名（红烧肉归 a）', ci.nameToCode.get('红烧肉')==='a', ci.nameToCode.get('红烧肉'));
ck('冲突被记下且标明类型', ci.dupNames.length===1 && ci.dupNames[0].kind==='alias-vs-name', ci.dupNames);

console.log('\n=== ⑦ 旧格式兼容：别名存的是数组而非字符串 ===');
const arrForm=[{card_code:'c9',version:1,name:'酸菜鱼',total_cost:500,aliases:['老坛酸菜鱼']}];
ck('数组形态也能读', matchDishName(buildDishCardIndex(arrForm),'老坛酸菜鱼').matched);

console.log('\n=== ⑧ 无别名时行为不变（回归）===');
const plain=[{card_code:'p',version:1,name:'番茄蛋汤',total_cost:100}];
const pi=buildDishCardIndex(plain);
ck('主名匹配', matchDishName(pi,'番茄蛋汤').matched);
ck('aliasCount=0', pi.aliasCount===0);

console.log('\n===== R917 链路探针：'+pass+' 通过 / '+fail+' 失败 =====');
process.exit(fail?1:0);
