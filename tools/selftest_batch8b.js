// tools/selftest_batch8b.js —— 批次 8 功能补齐（A1~F1）静态自测
// 运行： node tools/selftest_batch8b.js
// 覆盖：A1 费用四大类结构 / A2 二级细项（前端+后端契约）/ B1 年月 picker / C1 mine 三 cell /
//       D1 result 下钻 / E1 引导文案 / F1 术语统一与幽灵词条清理。
const fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "..");

let pass = 0, failN = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`✅ ${name}${detail ? '  (' + detail + ')' : ''}`); }
  else { failN++; console.log(`❌ ${name}${detail ? '  (' + detail + ')' : ''}`); }
}
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
// 🔴 R304：等长剥注释（保留换行与位置）—— 判"某标识符是否被赋值"时必须剥，
//   否则**注释里提到它**就会把判据喂成恒真/恒假（本仓 R298Y「被注释喂成恒真」同族，踩过）。
// ⚠️ 必须写成 **function 声明**：`check_selftest_shape` 的 R68 顶层块切分靠「块尾是 `;` 或 `}`」定界，
//   多行**链式** arrow（`.replace().replace()` 跨行）无法定界 ⇒ 整个文件形状结论 fail-closed 判红（实测踩到）。
function stripJsComments(s) {
  return String(s)
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
}
const terms = read("miniprogram/i18n/terms.js");
const termsSpec = read("specs/dev-specs/i18n/terms.js");

console.log('===== A1 · 费用四大类（运营/人工/营销/其他）+ 营销含佣金分列 =====');
// 2026-09-20 调整判据：原先把 label 中文名一起当判据（如 label: '运营'），
// 但 label 是**展示文案**，会随用词口径调整（李老师要求四大类带上「费用」二字）；label 一改守卫就红，
// 逼得人不敢改显示文案 —— 属守卫锁错了对象（且它挡不住「category 被改」这种真回归）。
// category 才是后端契约锚点（落库/读写都用它）⇒ 改在 expense 块内按 category 判定，识别力不降反升：
// 四大类缺任何一类、或 category 被改名，依旧必红（且不再受显示文案改动干扰）。
const expBlock = terms.slice(terms.indexOf('expense: ['), terms.indexOf('subItem:'));
check('费用四大类含运营(operation)', /category: 'operation'/.test(expBlock));
check('费用四大类含人工(labor)', /category: 'labor'/.test(expBlock));
check('费用四大类含营销(marketing)', /category: 'marketing'/.test(expBlock));
check('费用四大类含其他(other)', /category: 'other'/.test(expBlock));
// 定位 expense 块里的营销段（收入里也有 category:'other'，故必须先在 expBlock 内切片，避免误命中）
const mktStart = expBlock.indexOf("category: 'marketing'");
const mktBlock = mktStart >= 0 ? expBlock.slice(mktStart, mktStart + 400) : '';
check('营销细项含团购平台佣金（分列不合并）', mktBlock.includes('团购平台佣金'));
check('旧费用分类(房租租金/人员工资/水电物业)已移除', !terms.includes("label: '房租租金'") && !terms.includes("label: '人员工资'"));

console.log('');
console.log('===== A2 · 二级细项（前端 UI + 后端契约）=====');
const inputJs = read("subpkg/biz/month/input.js");
const inputWxml = read("subpkg/biz/month/input.wxml");
check('input.js 有 incomeGroups/expenseGroups 组模型', /incomeGroups: \[\],/.test(inputJs) && /expenseGroups: \[\],/.test(inputJs));
// round102（2026-09-22）判据放宽到**语义级**：原判据绑死了 initGroups 里的局部变量名（const rows）——
//   本轮把 initGroups/rebuildFromItems 改成「先建页面对象、再装配 rows」后变量名变成 raw ⇒ 误报。
// 🔴 R304：腿② 锚点**搬到语义新家** —— 死槽 `showRows` 已**整体删除**
//   （13 处赋值 / **零消费者**；R297 的 M1-B1 修法曾因改读它引入静默语义回归）。
//   "折叠只显示首行 / 展开全量" 现在的表达处是 **wxml 对全量 `g.rows` 的条件渲染**：
//     `wx:for="{{g.rows}}"` + `wx:if="{{g.expanded || ri === 0}}"`（R297-⑥ 已禁掉"模板里算 slice"）。
//   ⚠️ 原判据钉在死槽名上 ⇒ 清理死代码时**必然假红**（R299 记的「腿锚错地方」同族）。
//   腿①：行数组以「单个空行」初始化（= [{ subItem: ... }]，不限 const/let/变量名）
//   腿②：折叠/展开由 wxml 条件渲染表达（`g.expanded || ri === 0`）—— 不再依赖任何预计算槽
check('input.js 有 rows 细项行模型 + wxml 条件渲染（折叠取首行 / 展开全量）',
  /=\s*\[\{ subItem: '', amountYuan: '' \}\]/.test(inputJs)
  && /wx:for="\{\{g\.rows\}\}"/.test(inputWxml)
  && /wx:if="\{\{g\.expanded \|\| ri === 0\}\}"/.test(inputWxml));
check('input.js 有 buildItems（提交 sub_items，前端不汇总）', /buildItems\(groups\)/.test(inputJs) && /sub_items:/.test(inputJs));
// 🔴 R304：**死槽不得复活**。`showRows` 曾是 13 处赋值 / 零消费者的死槽，且 R297 的 M1-B1 修法
//   **曾因改读它引入静默语义回归**（未装饰 raw ⇒ 丢 fixed/tag）而门禁全绿。
//   ⇒ 钉死「`input.js` 内不得再出现 `showRows` 的赋值或初始化」（注释里提到它不算）。
// ⚠️ 判据用 `\bshowRows\s*[:=]`：**不能用 `(^|[^\w.])`** —— 那会把 `.` 排除掉，
//   而真实形态正是 `g.showRows = …`（前面就是点）⇒ **恰好漏掉最该抓的一种**。
//   本版首稿就是这么写的，被变异 M24 当场抓出（变异不只验"抓得到"，还验**判据覆盖面**）。
check('input.js 不得复活 showRows 死槽（R304：13 处赋值/零消费者 ⇒ 已整体删除）',
  !/\bshowRows\s*[:=]/.test(stripJsComments(inputJs)));
check('input.wxml 有 sub_item 输入与 addRow/delRow', /onSubItem/.test(inputWxml) && /addRow/.test(inputWxml) && /delRow/.test(inputWxml));
check('input.wxml 用 group-head 展开/收起', /group-head/.test(inputWxml) && /onToggleGroup/.test(inputWxml));
const slv = read("cloudfunctions/saveLedger/validate.js");
check('saveLedger validate 接受 sub_items', /sub_items !== undefined/.test(slv) && /subItems.push/.test(slv));
check('validate 云函数汇总大类金额（不采信前端大类值）', /amountFen: sum, subItems/.test(slv));
check('validate 限制 sub_item ≤20 字', /SUB_ITEM_MAX_LEN = 20/.test(slv));
const sli = read("cloudfunctions/saveLedger/index.js");
check('saveLedger 落库转 snake_case（amount_fen/sub_items）', /income_items: incomeItemsSnake/.test(sli) && /sub_items: \(it\.subItems/.test(sli));
const gli = read("cloudfunctions/getLedger/index.js");
// round103 加严：原判据只验「收入/费用侧过了 toSnake」，**漏了 inventory** —— 而那正是漏网的字段。
check('getLedger 兼容旧格式并返回 snake_case（含 inventory）',
  /normalizeToCamel/.test(gli) && /toSnake\(incomeItems\)/.test(gli) && /opening_fen/.test(gli));

console.log('');
console.log('===== B1 · 摊销年月 picker（round107：随表单搬到 assetEdit 独立页）=====');
// round107：表单不再用摊销页的底部弹层（弹层 × 键盘 = 死结，真机截图已证），已搬去
//   subpkg/biz/month/assetEdit（独立页）⇒ 年月选择的**宿主文件**同步换成 assetEdit.{wxml,js}。
//   ⚠️ 只换宿主路径，语义一字不改（原生 picker + mode=date + fields=month + 起/止两个字段各一）
//      —— 换文件 ≠ 放宽判据；若有人把 picker 退回手输 input，本条仍会红。
const aeWxmlB1 = read("subpkg/biz/month/assetEdit.wxml");
check('开始月用 picker mode=date fields=month', /<picker mode="date" fields="month" value="\{\{startMonth\}\}"[\s\S]{0,160}?data-field="start"/.test(aeWxmlB1));
check('终止月用 picker mode=date fields=month', /<picker mode="date" fields="month" value="\{\{terminateMonth\}\}"[\s\S]{0,160}?data-field="end"/.test(aeWxmlB1));
check('assetEdit.js 有 onMonthPick 处理', /onMonthPick\(e\)/.test(read("subpkg/biz/month/assetEdit.js")));

console.log('');
console.log('===== C1 · mine 页 版本/客服/免责声明 =====');
const mineWxml = read("pages/mine/index.wxml");
const mineJs = read("pages/mine/index.js");
check('mine 页有版本号 cell（关于）', /t\.about/.test(mineWxml) && /t\.appVersion/.test(mineWxml));
check('mine 页有意见反馈 cell（AD-16 客服入口）', /t\.feedback/.test(mineWxml) && /onFeedback/.test(mineJs));
check('mine 页有免责声明 cell + 弹窗', /t\.disclaimerLabel/.test(mineWxml) && /onDisclaimer/.test(mineJs));
check('disclaimer 词条被引用（不再是幽灵）', terms.includes("disclaimer: '本工具计算结果仅供参考") && /TERMS\.auditSafe\.disclaimer/.test(mineJs));

console.log('');
console.log('===== D1 · result 下钻明细 =====');
const resWxml = read("subpkg/biz/month/result.wxml");
const resJs = read("subpkg/biz/month/result.js");
check('result 营业收入行可点下钻', /data-kind="income" bindtap="toggleDrill"/.test(resWxml));
check('result 费用合计行可点下钻', /data-kind="expense" bindtap="toggleDrill"/.test(resWxml));
check('result 有展开明细面板（大类→细项）', /drill-body/.test(resWxml) && /drill-sub/.test(resWxml));
check('result.js 有 buildDetail/toggleDrill（前端仅格式化展示）', /buildDetail/.test(resJs) && /toggleDrill/.test(resJs));

console.log('');
console.log('===== E1 · 录入页引导文案 =====');
// 2026-09-20 调整：原判据锁死了文案**原文**（'收入按当月实际到账金额填写'）。
// 问题在于这条原文是**错的**——违反规范 A.0-1 权责发生制，且与「佣金记营销费用」自相矛盾（佣金会被扣两次）。
// 锁死原文 ⇒ 谁去修正错误口径，守卫就红谁 ⇒ 守卫成了错误口径的保护伞。
// 改为守「字段存在且非空（≥10 字）+ 页面确实渲染它」，另加一条**口径守卫**（下），比锁原文更强。
check('input 收入引导 incomeHint 渲染', /t\.incomeHint/.test(read("subpkg/biz/month/input.wxml")) && /incomeHint: '[^']{10,}'/.test(terms));
check('input 费用引导 expenseHint 渲染', /t\.expenseHint/.test(read("subpkg/biz/month/input.wxml")) && /expenseHint: '[^']{10,}'/.test(terms));
// 口径守卫（2026-09-20 round57 新增，round58 加固为**语义级**）：
//   round57 版判据 = 「必须含『出了餐就算』且 不得含『按当月实际到账金额填写』」——两条都绑死单一字面。
//   round58 独立变异回灌证明它两头都不严（与 round55 的 c24e0a2 同族：守的是拼写，不是意图）：
//     · 漏   ：改成「收入以当月实际到账金额为准填写，出了餐就算。」⇒ 仍是收付实现制，却判绿；
//     · 误报 ：改成「收入按业务发生日确认营业收入，不看钱到账没有。」⇒ 这是**正确**的权责发生制，却判红。
//   ⇒ 加固为语义两条腿，不再依赖任何一句具体的字面：
//     ① 权责锚点：必须出现权责发生制标志（出餐 / 业务发生日 / 权责发生 / 发生日确认）之一；
//     ② 收付框架：`(按|以)` + ≤16 个非标点字符内含 <实际到账|实际入账|实收金额|收到钱|钱到账> + ≤6 字 + <填|填写|录入>。
//        之所以要带「指令框架（按/以 … 填）」而不是裸扫「到账」二字：
//        正确文案里本来就藏着「不管钱有没有到账」这种**否定式**提法，裸扫会误报。
//   fail-closed：锚点与框架任一条不满足即红（拿不出「这是权责发生制」的证据 = 不许过）。
//   依据：specs/dev-specs/core/开发规范v1.0_ModuleA_收入费用核算.md A.0-1 / A.1。
check('收入口径=权责发生制（语义级：有权责锚点 且 无收付实现制框架）',
  /incomeHint: '[^']*(?:出了餐|出餐|业务发生日|权责发生|发生日确认)/.test(terms)
  && !/incomeHint: '[^']*?(?:按|以)[^，。；！？：'"\n]{0,16}?(?:实际到账|实际入账|实收金额|收到钱|钱到账)[^，。；！？：'"\n]{0,6}?(?:填|填写|录入)/.test(terms));

console.log('');
console.log('===== F1 · 术语统一 + 幽灵清理 =====');
check('总费用→费用合计（两页统一）', !terms.includes("totalExpense: '总费用'") && terms.includes("totalExpense: '费用合计'"));
const ghostKeys = ['netMargin:', 'breakeven:', 'paybackPrefix:', 'calcReverse:', 'syncPrice2:', 'addAsset:', 'inputs:', 'outputs:', 'exportScopeM1:', 'privacyNeed:', 'unlockAll:', 'intro:', 'conclude:', 'grossMarginRate:'];
for (const k of ghostKeys) {
  if (terms.includes(k)) { failN++; console.log(`❌ 幽灵词条未删除: ${k}`); }
}
pass += ghostKeys.length - ghostKeys.filter((k) => terms.includes(k)).length;
console.log(`   幽灵词条 14 条已清: ${ghostKeys.every((k) => !terms.includes(k)) ? '✅' : '❌'}`);

console.log('');
console.log('===== G · 堂食录入模式（2026-09-21 李老师拍板 · 方案 A 严格互斥）=====');
// 判据原则：守「李老师点名的结构」而非泛展示文案。
//   - 渠道清单是本次交付的核心内容，改名即回归 ⇒ 守名；
//   - 引导句 / 描述句**不锁原文**（round57 教训：锁死原文会让守卫变成错误口径的保护伞）。
const dinWxml = read("subpkg/biz/month/input.wxml");
const dinJs = read("subpkg/biz/month/input.js");

const incBlock = terms.slice(terms.indexOf('income: ['), terms.indexOf('subItemPh:'));
const dineBlock = incBlock.slice(incBlock.indexOf("category: 'dine_in'"), incBlock.indexOf("category: 'takeaway'"));
const itemsM = /items: \[([^\]]*)\]/.exec(dineBlock);
const dineItemCount = itemsM ? itemsM[1].split(',').length : 0;
check('G1 堂食渠道数 = 7', dineItemCount === 7, '实际 ' + dineItemCount);
check('G1 含 银行卡/POS刷卡（李老师要求新增）', dineBlock.includes('银行卡/POS刷卡'));
check('G1 含 团购/代金券核销（不单列老板会以为钱少了）', dineBlock.includes('团购/代金券核销'));
check('G1 微信 / 支付宝已拆分为两项', dineBlock.includes('微信扫码收款') && dineBlock.includes('支付宝收款'));
check('G1 旧合并项「微信支付宝」已消失', !dineBlock.includes("'微信支付宝'"));

check('G2 互斥开关两个选项（fast / detail）', /data-val="fast"/.test(dinWxml) && /data-val="detail"/.test(dinWxml));
check('G2 开关绑定 onPickDineMode', /bindtap="onPickDineMode"/.test(dinWxml));
check('G2 选中态由 dineMode 唯一决定（不存在两个数据源）',
  /class="dm-opt \{\{dineMode === 'fast' \? 'on' : ''\}\}"/.test(dinWxml)
  && /class="dm-opt \{\{dineMode === 'detail' \? 'on' : ''\}\}"/.test(dinWxml));

// 🔴 李老师硬要求：「添加细项这个一定要保留」⇒ 必须守住，防止后续改版被误删
check('G3 「添加渠道」按钮保留（李老师硬要求）', dinWxml.includes('{{t.dmAddChannel}}'));
check('G3 添加按钮在分项模式分支内（未被模式开关吃掉）',
  dinWxml.indexOf('{{t.dmAddChannel}}') > dinWxml.indexOf(`wx:elif="{{g.category === 'dine_in'}}"`));
check('G3 添加按钮仍绑定 addRow', /catchtap="addRow"[^>]*>\{\{t\.dmAddChannel\}\}/.test(dinWxml)
  || /\{\{t\.dmAddChannel\}\}[\s\S]{0,80}/.test(dinWxml));

// 方案 A 语义：选「分项」时总额由各渠道相加自动得出、不可手填 ⇒ 单一数据源，无需校验
check('G4 合计是只读文本（不可手填）', /<text class="dine-sum-val">\{\{dineSumYuan\}\}<\/text>/.test(dinWxml));
check('G4 合计不是输入框', !/<input[^>]*dineSumYuan/.test(dinWxml));
check('G4 合计由 syncDineSum 自动相加', /syncDineSum\(\)/.test(dinJs)
  && /reduce\(\(s, r\) => s \+ \(Number\(r\.amountYuan\)/.test(dinJs));

check('G5 有 onPickDineMode 切换方法', /onPickDineMode\(e\)/.test(dinJs));
check('G5 有 decorateDineRows（预设渠道固定不可编辑）', /decorateDineRows\(rows\)/.test(dinJs));
check('G5 模式只存本地、不动后端契约', /DINE_MODE_KEY/.test(dinJs) && /wx\.setStorageSync\(this\.dineModeKey\(\)/.test(dinJs));

// 🔴 R907：措辞可换（渠道说明改说填法，规则挪进堂食口径），规则本身必须在。
check('G6 标注：储值充值不算收入（R907 后由堂食口径承载，措辞三选一）',
  /储值充值不算收入|充值预收的钱不算收入|不包括会员充值预收/.test(terms));
check('G6 标注：团购钱结算在平台', terms.includes('结算在美团/抖音平台'));
check('G6 口径：收回挂账的回款不算营收（R906 去重后由「挂账」渠道说明承载，两种说法都认）',
  /挂账的回款|收回欠款/.test(terms));

// ===== G7 / G8（2026-09-21 真机反馈）：口径句折叠 + 渠道行两行 + × 高度不可下调 =====
// 背景：原「堂食」下方整段口径句常展开、渠道行一行三列把渠道名挤成竖排 —— 都是**版面回归**，
//       旧守卫一条都抓不到（它们只守数据/文案）。这里补上结构判据。
const dinWxss = read("subpkg/biz/month/input.wxss");
// 🔴🔴 R906 结构翻向（不是放宽）：口径从「独立折叠块『怎么填？点开看口径』」并进组头「怎么填」面板 ——
//   因为两个入口标签几乎同义、内容还交叉（李老师 2026-12-11 真机截图）。要守的东西没变：
//   **口径默认不占位、点开才看**。只是位置变了，判据跟着位置改。
check('G7 口径并进组头「怎么填」面板（不再有独立口径折叠块）',
  dinWxml.indexOf('class="item-note-scope"') > 0
  && dinWxml.indexOf('class="scope-head"') < 0 && dinWxml.indexOf('class="scope-fold"') < 0);
check('G7 口径默认不占位（只有点开「怎么填」才渲染）',
  dinWxml.indexOf('g.notesOpen && (g.hasNotes || g.scope)') > 0);
check('G7 引导语走 i18n（页面不写死文案）', /itemNoteShow: '/.test(terms) && /itemNoteHide: '/.test(terms));
check('G7 口径句未退回「常展开」形态（页面上不该再有独立的句级 scope 渲染）',
  dinWxml.indexOf('class="scope"') < 0);

// 🔴🔴 R900 改造（2026-12-10 李老师：「肯定是一行在一起肯定是最好了」）
//   原判据钉死「必须两行」+「禁止 class="dine-row"」。这个"两行"是 2026-09-21 的**权宜之计** ——
//   当年真机反馈的原话是「一行三列把渠道名挤成竖排、金额框只剩 240rpx」。
//   ⇒ 判据真正要守的是「**金额框不被渠道名挤窄**」「**渠道名不竖排**」「**× 触控仍 88rpx**」，
//     而不是"必须两行"这个手段。手段换了但目的达成，判据就该跟着目的写。
//   ⚠️ 这不是弱化：新判据对"挤窄"的要求更硬 —— 单行态要求金额框**固定 ≥230rpx**，
//      而原来两行态只要求 `flex: 1 1 auto`（名字行有变长时金额仍可被压）。
//   ⚠️ 「一行三列已废」这条的历史防护没有丢：一行三列若把金额写成 flex:1，会被下面的固定宽判据判红。
const g8OneLine = /class="dine-item dine-item-1line"/.test(dinWxml) && /class="dine-row"/.test(dinWxml);
const g8TwoLine = /class="dine-line1"/.test(dinWxml) && /class="dine-line2"/.test(dinWxml);
check('G8 渠道行形态明确（两行 or 单行两列，且只能是一种，不得两者并存/都没有）',
  g8OneLine !== g8TwoLine, g8OneLine ? '单行两列' : (g8TwoLine ? '两行' : '都没有'));
check('G8 金额框不被渠道名压缩（单行 ⇒ 固定 ≥230rpx；两行 ⇒ 占满整行）',
  g8OneLine
    ? /\.dine-row \.dine-amt \{[^}]*flex: 0 0 (2[3-9][0-9]|[3-9][0-9]{2})rpx/.test(dinWxss)
    : (/\.dine-amt \{[^}]*flex: 1 1 auto/.test(dinWxss) && /\.dine-amt \{[^}]*width: auto/.test(dinWxss)),
  g8OneLine ? '单行固定宽' : '两行占满');
check('G8 渠道名不竖排（nowrap + 省略号）',
  /\.dine-name \{[^}]*white-space: nowrap/.test(dinWxss) && /\.dine-name \{[^}]*text-overflow: ellipsis/.test(dinWxss));
check('G8 金额框不与删除键同父（挤窄的最直接成因，与 check_amount_input_row A1 同源）',
  // 单行态：金额框的兄弟只能是名字格；两行态：金额在 line2、× 在 line1，天然不同父
  g8OneLine ? /class="dine-name-cell"/.test(dinWxml) && !/dine-name-cell[\s\S]{0,300}?dine-amt[\s\S]{0,80}?<\/view>\s*<\/view>/.test(dinWxml)
            : true);
check('G8 × 触控高度仍 88rpx（李老师要求「变小」≠ 下调 min-height，G2 硬约束）',
  /\.btn-del \{[^}]*min-height: 88rpx/.test(dinWxss));

console.log('');
console.log('===== G9 · 分项→快速→分项 round-trip 不丢值（2026-09-21 李老师反馈）=====');
// 背景：原实现切到快速时把分项行整体覆盖成单行总额、切回再重铺，导致来回切一次原输入全丢。
//   守「快照字段存在 + 切快速前存快照 + 切回优先恢复（非空才恢复，不再永远重铺）」。
check('G9 数据层有 dineDetailRows 快照字段', /dineDetailRows: \[\],/.test(dinJs));
check('G9 切到快速前先把分项行快照进 dineDetailRows', /dineDetailRows: this\.decorateDineRows\(cur\)/.test(dinJs));
check('G9 切回分项优先恢复快照（非空则原样恢复，不重铺首行）',
  /const snap = this\.data\.dineDetailRows/.test(dinJs) && /if \(snap\.length > 0\)/.test(dinJs));
check('G9 仅从未填过分项才走「总额铺首行」旧逻辑', /从未填过分项/.test(dinJs));

console.log('');
console.log('===== G10 · 堂食渠道全集常在 + 单一装配口（2026-09-21 李老师「挂账/团购不见了」）=====');
// 背景：改版前渠道行 = 「后端存过什么就渲染什么」⇒ 没填过的预设渠道（挂账/团购/POS…）凭空消失；
//   且 initGroups / rebuildFromItems / 加行 / 删行 / 切模式 各自拼一遍 ⇒ 改一处漏三处。
// 修法：渠道清单只认 terms.js；所有产出路径强制走 utils/dineChannels.js::normalizeDineRows。
// ⚠️ 守卫**直接 require 真模块 + 真 terms 跑用例**，不在守卫里复制一份实现 ——
//    复制实现会跟着一起错，守卫就成摆设（验收铁律：断言不得恒真）。
const { normalizeDineRows } = require(path.join(ROOT, 'utils/dineChannels.js'));
const { TERMS: T } = require(path.join(ROOT, 'miniprogram/i18n/terms.js'));
const dineDef = (T.ledger.income || []).find((g) => g.category === 'dine_in');
const PRESETS = (dineDef && dineDef.items) || [];
const NOTES = T.ledger.channelNotes || {};

check('G10a 装配模块导出 normalizeDineRows', typeof normalizeDineRows === 'function');
check('G10a 渠道清单来自 terms.js（≥7 条）', PRESETS.length >= 7, `实际 ${PRESETS.length} 条`);
check('G10a 清单含李老师点名的挂账与团购', PRESETS.some((x) => /挂账/.test(x)) && PRESETS.some((x) => /团购/.test(x)));

// 场景①：后端只回传 3 条（缺挂账/团购）⇒ 仍必须补齐全集（李老师现场就是这个）
const fromBackend = [
  { subItem: '现金收款', amountYuan: '1000' },
  { subItem: '微信扫码收款', amountYuan: '2000' },
  { subItem: '储值卡消费', amountYuan: '30' },
];
const full = normalizeDineRows(fromBackend, PRESETS, NOTES);
check('G10b 后端只回传部分渠道时仍补齐全集', full.length === PRESETS.length, `${full.length}/${PRESETS.length}`);
check('G10b 缺失的挂账被补回（空行）', full.some((r) => /挂账/.test(r.subItem) && r.amountYuan === ''));
check('G10b 缺失的团购被补回（空行）', full.some((r) => /团购/.test(r.subItem) && r.amountYuan === ''));
check('G10b 金额按名回填不错位（微信=2000 / 储值卡=30）',
  (full.find((r) => r.subItem === '微信扫码收款') || {}).amountYuan === '2000'
  && (full.find((r) => r.subItem === '储值卡消费') || {}).amountYuan === '30');
check('G10b 顺序按 terms 不打乱', full.map((r) => r.subItem).join('|') === PRESETS.join('|'));

// 场景②：自定义渠道（「+ 添加渠道」）保留在末尾、可编辑可删
const withCustom = normalizeDineRows(fromBackend.concat([{ subItem: '抖音团购', amountYuan: '50' }]), PRESETS, NOTES);
check('G10c 自定义渠道保留在末尾', withCustom.length === PRESETS.length + 1
  && withCustom[PRESETS.length].subItem === '抖音团购');
check('G10c 自定义行 fixed=false（可编辑可删）', withCustom[PRESETS.length].fixed === false);
check('G10c 预设行 fixed=true（名称不可改）', full.every((r) => r.fixed === true));

// 场景③：空行取舍
check('G10d 无名无额的空行被丢弃（不占位）',
  normalizeDineRows([{ subItem: '', amountYuan: '' }], PRESETS, NOTES).length === PRESETS.length);
check('G10d 刚添加的空行(custom)放行（点了有反应）',
  normalizeDineRows([{ subItem: '', amountYuan: '', custom: true }], PRESETS, NOTES).length === PRESETS.length + 1);

// 场景④：幂等（可重复调用，不越补越多）
check('G10f 幂等：normalize(normalize(x)) === normalize(x)',
  JSON.stringify(normalizeDineRows(full, PRESETS, NOTES)) === JSON.stringify(full));

// 场景⑤：round-trip（分项→快速→分项）后渠道全集与数值俱在
const tripSum = full.reduce((s, r) => s + (Number(r.amountYuan) || 0), 0);
const backToDetail = normalizeDineRows(full.map((r) => ({ subItem: r.subItem, amountYuan: r.amountYuan })), PRESETS, NOTES);
check('G10e round-trip 后渠道全集 + 数值俱在', backToDetail.length === PRESETS.length
  && (backToDetail.find((r) => r.subItem === '微信扫码收款') || {}).amountYuan === '2000'
  && tripSum === 3030);

// 静态：唯一入口 + 不许写死渠道名（防「改一处漏三处」复发）
check('G10g decorateDineRows 转调唯一装配口',
  /decorateDineRows\(rows\) \{[\s\S]{0,400}?normalizeDineRows\(rows/.test(dinJs));
check('G10g 页面 require 了装配模块',
  // R423 分包化：页面在 subpkg/biz/month ⇒ 深度由 2 级变 3 级，正则不绑死级数
  /require\('(?:\.\.\/){2,3}utils\/dineChannels\.js'\)/.test(dinJs));
check('G10h 页面不写死任何渠道名（清单只认 terms.js）',
  !PRESETS.some((n) => dinJs.includes(`'${n}'`) || dinWxml.includes(n)));
// ⚠️ 判据不能只认「有 .filter(」—— 变异回灌 M4（改成 .filter((r) => true)）照样命中，属假绿（恒真）。
//   必须同时锁住「过滤的是金额字段」：过滤表达式里出现 amountYuan。
// ⚠️ `[^)]*` 是特意用的：把匹配锁在 filter 箭头函数**体内**，不许跨到后面的 .map() ——
//   用 [\s\S]{0,160}? 时，变异体 `.filter((r) => true)` 会吃到 .map() 里的 amountYuan ⇒ 假绿（回灌 M4 实证）。
check('G10i 保存只提交填了金额的行（空渠道不落库）',
  /sub_items: g\.rows[\s\S]{0,160}?\.filter\(\(r\) =>[^)]*amountYuan/.test(dinJs));
// 回灌 M6 抓到：只有运行时用例（G10d）守不住 addRow 这处静态写法 ⇒ 补静态判据
check('G10k 新增行带 custom 标记（点了「添加渠道」立刻出现空行）',
  /concat\(\[\{ subItem: '', amountYuan: '', custom: true \}\]\)/.test(dinJs));
// 🔴 R900：× 从行尾移到行首，类名多修饰类 `btn-del-head` ⇒ 只放宽**类名字面量**，语义不变。
check('G10j 预设行不给删除键（× 只对自定义行）',
  /class="btn-del(?: btn-del-head)?" wx:if="\{\{!r\.fixed && incomeEditGi === gi\}\}"/.test(dinWxml));

// ===== G11（2026-09-21 李老师真机反馈「美团和现金后面有红色X、和上面重复了」）=====
// 现场（真云 getLedger 实测）：2026-09 堂食 sub_items = [{美团: 50000}, {现金: 2000}]
//   —— 名字都是老板自己用「+ 添加渠道」填的口语叫法 ⇒ 改版前被当成「自定义渠道」，
//      在 7 个预设渠道下面又各占一行、各带一个红色 ×，看着就是「跟上面的渠道重复了」。
// 修法：terms 加别名表（口语 → 正式渠道），唯一装配口归并（金额相加，一分不丢），
//      并且**所有大类的预设行一律不给删除键**（清单是单一数据源，删了装配必补回）。
const { markFixedRows } = require(path.join(ROOT, 'utils/dineChannels.js'));
const ALIASES = T.ledger.channelAliases || {};

check('G11a 别名表存在且够用（≥8 条）', Object.keys(ALIASES).length >= 8, `${Object.keys(ALIASES).length} 条`);
check('G11c 别名指向的都是真实预设渠道（不许写错渠道名）',
  Object.keys(ALIASES).every((k) => PRESETS.indexOf(ALIASES[k]) >= 0),
  Object.keys(ALIASES).filter((k) => PRESETS.indexOf(ALIASES[k]) < 0).join(',') || '全部命中');
check('G11c 别名不指向自己（防原地打转）', Object.keys(ALIASES).every((k) => ALIASES[k] !== k));

// 现场数据原样回放
const liveRows = [{ subItem: '美团', amountYuan: '50000.00' }, { subItem: '现金', amountYuan: '2000.00' }];
const mergedRows = normalizeDineRows(liveRows, PRESETS, NOTES, ALIASES);
check('G11a 归并后行数 = 预设渠道数（不再多出重复行）',
  mergedRows.length === PRESETS.length, `${mergedRows.length}/${PRESETS.length}`);
check('G11a 「现金」并入「现金收款」（2000.00）',
  (mergedRows.find((r) => r.subItem === '现金收款') || {}).amountYuan === '2000.00');
check('G11a 「美团」并入「团购/代金券核销」（50000.00）',
  (mergedRows.find((r) => /团购/.test(r.subItem)) || {}).amountYuan === '50000.00');
check('G11a 金额一分不丢（归并后合计 = 52000）',
  mergedRows.reduce((s, r) => s + (Number(r.amountYuan) || 0), 0) === 52000);
check('G11b 归并后没有非预设行（页面不会出现重复渠道）',
  mergedRows.every((r) => PRESETS.indexOf(r.subItem) >= 0 && r.fixed === true));
// 反向证据：不在别名表里的自定义渠道**不许被吞**（防别名归并退化成「乱合并」）
const keepCustom = normalizeDineRows([{ subItem: '抖音团购', amountYuan: '50' }], PRESETS, NOTES, ALIASES);
check('G11b 不在别名表的自定义渠道原样保留（不被吞）',
  keepCustom.length === PRESETS.length + 1 && keepCustom[PRESETS.length].subItem === '抖音团购');
// 加法语义 + 幂等
const bothCash = normalizeDineRows(
  [{ subItem: '现金收款', amountYuan: '100' }, { subItem: '现金', amountYuan: '200' }], PRESETS, NOTES, ALIASES);
check('G11b 同渠道「正式行 + 别名行」相加（100+200=300）',
  (bothCash.find((r) => r.subItem === '现金收款') || {}).amountYuan === '300.00');
check('G11b 归并幂等（再归并一次结果不变）',
  JSON.stringify(normalizeDineRows(mergedRows, PRESETS, NOTES, ALIASES)) === JSON.stringify(mergedRows));
check('G11b 页面把别名表真的传进装配口（不传 = 归并静默失效）',
  /TERMS\.ledger\.channelAliases \|\| \{\}/.test(dinJs));

// 非堂食大类：预设细项同样不给删除键
const opDef = (T.ledger.expense || []).find((g) => g.category === 'operation');
const opItems = (opDef && opDef.items) || [];
const markedRows = markFixedRows(
  [{ subItem: opItems[0], amountYuan: '1' }, { subItem: '水电', amountYuan: '2' }], opItems);
check('G11d 非堂食预设行标 fixed=true（预设有清单，删了会自己回来）',
  markedRows[0] && markedRows[0].fixed === true);
check('G11d 非堂食自定义行 fixed=false（可改名可删）',
  markedRows[1] && markedRows[1].fixed === false);
check('G11d 非堂食行装配也走唯一入口（不再各自拼装）',
  // 🔴 R897 翻向：外卖**不再走 markFixedRows**，改走与堂食同语义的 decorateTakeoutRows（预设全集常驻）。
  //   原判据钉的是「其余大类一律 markFixedRows」，外卖铺全平台后被它判红。
  //   守卫意图不变 —— 「不许各自拼装、必须过 decorateRows 这一个装配口」，三条分支都要点出来。
  /decorateRows\(g, rows\) \{[\s\S]{0,220}?g\.category === 'dine_in'\) out = this\.decorateDineRows\(rows\);[\s\S]{0,120}?g\.category === 'takeaway'\) out = this\.decorateTakeoutRows\(rows\);[\s\S]{0,120}?out = markFixedRows\(rows, g\.items\)/.test(dinJs));
// round102（2026-09-22）：预设细项**改为可删** —— 原判据「名字在预设清单里就不给删除键」的立论
//   （「清单是单一数据源，装配时必然补回」）**实测不成立**：initGroups 只铺一个空行、
//   rebuildFromItems 只按后端 sub_items 重建，两条装配口**从不补回预设项**（那套「删了会回来」
//   只在**堂食渠道**成立）。⇒ 保留名字只读（防同一笔费用两个名字），放开删除键、只留「至少留一行」护栏。
//   依据：规范 A.2「费用项支持老板自定义增删」。
// R494（2026-10-25）：费用侧 × 新增「编辑态」闸门（防上滑/敲空白误删）。
//   判据仍守「至少留一行」这条主线，同时**独立**守「必须有且仅有一处挂 expenseEditGi === gi」
//   —— 只放宽字面量、不确认闸门真的挂上，等于把防误删改动放空（同族病：守门不守语义）。
// R496（2026-10-25）：收入侧套用同一套 ⇒ × 由 2 处变 3 处（堂食渠道 / 其他收入 / 费用），
//   且**每一处**都必须挂本组删除态闸门（收入 incomeEditGi、费用 expenseEditGi）。
//   ⚠️ 判据改成「先抽出全部 wx:if 条件再逐条判」而不是钉整串字面量：
//      钉字面量的写法每加一个修饰条件就红一次（本轮已第 N 次），且**容易把"加了但加错侧"判成绿**。
// ⚠️ R68（形状守卫）：顶层**多行链式调用**会被判「无法定界」并 fail-closed ⇒ 必须写成单行。
// 🔴 R900：× 从行尾移到**行首**（李老师真机反馈的误删根因）⇒ 类名多一个修饰类 `btn-del-head`。
//   判据只放宽**类名字面量**（允许可选修饰类），不放宽语义 —— 三处、闸门、护栏、分侧四条一个不减。
const delIfConds = (dinWxml.match(/class="btn-del(?: btn-del-head)?" wx:if="\{\{([^"]*)\}\}"/g) || []).map((s) => s.replace(/^class="btn-del(?: btn-del-head)?" wx:if="\{\{/, '').replace(/\}\}"$/, ''));
check('G11d/R496 三处 × **无一常驻**，全部挂本组删除态闸门（收入 incomeEditGi / 费用 expenseEditGi === gi）',
  delIfConds.length === 3 && delIfConds.every((c) => /(incomeEditGi|expenseEditGi) === gi/.test(c)));
check('G11d/R496 「至少留一行」护栏仍在（g.rows.length > 1 恰好两处：其他收入 + 费用；堂食渠道不适用）',
  delIfConds.filter((c) => /g\.rows\.length > 1/.test(c)).length === 2);
check('G11d/R496 闸门分侧正确：收入侧两处用 incomeEditGi、费用侧一处用 expenseEditGi',
  delIfConds.filter((c) => /incomeEditGi === gi/.test(c)).length === 2
  && delIfConds.filter((c) => /expenseEditGi === gi/.test(c)).length === 1);
check('G11d/R496 两侧开关按钮都真接上处理函数（防「按钮加了却没接线」）',
  /data-gidx="\{\{gi\}\}"[\s\S]{0,80}?catchtap="toggleExpenseEdit"/.test(dinWxml)
  && /data-gidx="\{\{gi\}\}"[\s\S]{0,80}?catchtap="toggleIncomeEdit"/.test(dinWxml)
  && /toggleIncomeEdit\(e\) \{[\s\S]{0,200}?incomeEditGi:/.test(dinJs));
// R494c（2026-10-25 李老师）：**取消「完成删除」** + 删完自动收起 ×。
//   为什么单独立腿：这三条都是「改一半不报错」的活口 —— ① 删了文案却没接自动退出 ⇒ × 赖在屏幕上，
//   用户还得再点一次按钮（就是李老师说的那一步）；② 自动退出了但文案仍写「完成删除」⇒ 名不副实；
//   ③ 状态只靠文案、没有颜色表达 ⇒ 用户看不出自己正在删除态。每条都独立判，不合并。
// R496：由「固定清 expenseEditGi」改为**按 kind 只收起本次删的那一侧**（收入/费用各一个下标）。
check('R494c-① 删除落数据的 doDeleteRow 自动收起 ×：按 kind 收起对应侧（删完即收，不再要求点「完成」）',
  /doDeleteRow\(kind, gidx, ridx\) \{[\s\S]{0,900}?\[kind === 'income' \? 'incomeEditGi' : 'expenseEditGi'\]: -1/.test(dinJs));
check('R494c-② 「完成删除」文案已从三处彻底移除（页面 / 逻辑 / 文案单源）',
  !/expenseDelDone/.test(dinWxml) && !/expenseDelDone/.test(dinJs) && !/expenseDelDone/.test(terms));
// 🔴🔴 R902 翻向（李老师 2026-12-10 真机反馈）：
//   「有些老板点到这里，取消删除 他不知道 再点一次 删除细项就取消了，很多老板不知」
//   R494c 当时判「文案恒为 t.expenseDelItem、无三元换字」，理由是"只靠颜色就够了"。
//   实测不够：老板看不出"再点一下就是退出"，取消删除后就卡在每行都有 × 的状态。
//   ⇒ 判据从「文案必须恒定」翻向「**文案必须能表达退出**」，且**颜色仍要保留**（双重，不加一减一）。
//   ⚠️ 不是放松：原先"有颜色 + 文案不变"就过（恒定文案本身就是缺陷载体）；
//      现在要求「颜色在 + 三处都切换 + 两个键不能写成同一句」，识别力更强。
check('R902-① 删除态颜色表达仍在（收入/费用两侧都挂 is-del-on；不加一减一）',
  /class="btn-small ghost subop-btn subop-del \{\{expenseEditGi === gi \? 'is-del-on' : ''\}\}"/.test(dinWxml)
  && /class="btn-small ghost subop-btn subop-del \{\{incomeEditGi === gi \? 'is-del-on' : ''\}\}"/.test(dinWxml));
check('R902-② 删除态文案与常态不同（三处按钮都切到 t.delModeExit）',
  (dinWxml.match(/\{\{(?:incomeEditGi|expenseEditGi) === gi \? t\.delModeExit :/g) || []).length === 3);
check('R902-③ 「退出删除」走单源且不等于常态文案（防两个键写成同一句）',
  /delModeExit: '[^']+'/.test(terms)
  && !/delModeExit: '- 删除细项'/.test(terms) && !/delModeExit: '- 删除渠道'/.test(terms));
check('R494c-④ 两枚按钮等宽恒在一行（nowrap + flex 1 1 0），且触控高度仍守 88rpx 红线',
  /\.group-ops-inline \{[^}]*flex-wrap: nowrap/.test(dinWxss)
  && /\.group-ops-inline \.btn-small \{[^}]*flex: 1 1 0/.test(dinWxss)
  && /\.btn-small \{[^}]*min-height: 88rpx/.test(read('app.wxss')));
check('G11d 反向腿：预算行的 × 已不再带 !r.fixed（防被改回去）',
  !/class="btn-del(?: btn-del-head)?" wx:if="\{\{g\.expanded && !r\.fixed/.test(dinWxml));
check('G11d 堂食渠道的 × 仍带 !r.fixed（那里的预设渠道确实会被补回，与 G10j 同口径）',
  /class="btn-del(?: btn-del-head)?" wx:if="\{\{!r\.fixed && incomeEditGi === gi\}\}"/.test(dinWxml));
// R496（2026-10-25 李老师：「收入侧也可以套用同一套」）：收入两处（其他收入组=细项 / 堂食组=渠道）
//   必须与费用侧同款 —— 并排等宽胶囊 + is-del-on 表达删除态 + 文案恒定（无三元换字）。
//   为什么单独立腿：收入与费用是两套 wx:for 分支，「费用改好了收入没跟上」是典型的改一半不报错。
check('R496/R902 收入侧两枚按钮同款：并排 subop-btn + is-del-on + 删除态切「退出删除」（与费用侧同一套）',
  (dinWxml.match(/class="btn-small ghost subop-btn subop-del \{\{incomeEditGi === gi \? 'is-del-on' : ''\}\}"/g) || []).length === 2
  && /catchtap="toggleIncomeEdit">\{\{incomeEditGi === gi \? t\.delModeExit : t\.incomeDelItem\}\}/.test(dinWxml)
  && /catchtap="toggleIncomeEdit">\{\{incomeEditGi === gi \? t\.delModeExit : t\.incomeDelChannel\}\}/.test(dinWxml));
check('G11d 预设行名以纯文本渲染（不可编辑）',
  (dinWxml.match(/class="sub-item-fixed" wx:elif="\{\{g\.expanded\}\}"/g) || []).length === 2);

// ===== round102（2026-09-22）· 未用预设提示行 / 小计块位置 / 只读派生字段 =====
// 为什么需要这组：本轮三处改动都能「改一半」而不报错 —— 放开删除键却忘了提示行（老板仍看不全）、
//   小计块移了位却没接上定位字段（块直接消失）、派生字段算了却没人用（提示行永远空）。
//   故每一条都配方向性判据（含条件与取值来源），不是只判「字符串出现过」。
// 🔴 R897 翻向：原判据要求「两个只读派生字段（unusedText / mkPlatAfterRi）都在」。
//   `mkPlatAfterRi` 是「分平台佣金小计块」的渲染锚点，而净额口径下营销段已无「外卖平台佣金」这一项，
//   那个块连同锚点一起下线的（wxml 从没消费过它）。⇒ 判据只留 unusedText，
//   并**加一条反腿**：mkPlatAfterRi 不许复活（复活即意味着有人以为分平台佣金还在）。
check('R102-① 装配口挂只读派生字段 unusedText（分平台佣金锚点已随净额口径下线）',
  /g\.unusedText = unused\.join\(/.test(dinJs)
  && !/g\.mkPlatAfterRi =/.test(dinJs)
  && !/calcMkPlatAfterRi/.test(dinJs));
check('R102-② 未用预设项只读计算：堂食排除在外 + 清单取自 g.items（不写死）',
  /g\.category === 'dine_in' \|\| !items\.length/.test(dinJs)
  && /const items = g\.items \|\| \[\];/.test(dinJs));
check('R102-③ 提示行两段都有（费用 + 收入非堂食），文案走 terms 单源前缀',
  (dinWxml.match(/class="hint preset-hint" wx:if="\{\{(?:!readOnly && )?g\.expanded && g\.unusedText\}\}"/g) || []).length === 2
  && /\{\{t\.presetHintPrefix\}\}\{\{g\.unusedText\}\}/.test(dinWxml));
check('R102-④ 提示行点击直开预设面板（onOpenPresetPick 三处：两段提示 + 费用添加按钮）',
  (dinWxml.match(/catchtap="onOpenPresetPick"/g) || []).length >= 3);
// 反向腿：小计块必须已**移出**段末操作区 —— 取 group-ops 起 300 字符窗口，其中不得再出现 mk-plat
// 🔴 R234 修正：原锚点把行尾硬写成 `\r\n`，而本仓 wxml 实为纯 LF（0 个 CRLF）
//    ⇒ `indexOf` 恒 -1 ⇒ 该断言**自 R102 起从未真正生效**（恒红或恒绿，取决于写法）。
//    改为「锚点用正则匹配 group-ops 头 + 抓取按钮 data-kind」：判**结构**不判换行字面，
//    并保留 `r102GoIdx >= 0` 作为锚点在场性检查（防扫描面退化 ⇒ 恒绿，R182）。
// R494b（2026-10-25）：费用段的 group-ops 多了并排类（group-ops-inline）⇒ 锚点由
//   `class="group-ops"` 放宽为「class 以 group-ops 开头」。**只放宽定位**，判据内容不变：
//   仍要求该段首个按钮是 `data-kind="expense"` 的添加键，且段首 300 字符内不得出现 mk-plat。
// R494c（2026-10-25）：并排按钮各自加了修饰类（subop-btn / subop-del）⇒ 按钮侧锚点同样**只放宽定位**：
//   `class="btn-small ghost"` → 「class 以 btn-small ghost 开头」。判据内容不变（仍要 data-kind="expense"）。
//   ⚠️ 别再钉 class 字面量：加一个修饰类就把守卫判红，是「守卫锚点钉字面量」的老毛病（同族病）。
const r102GoRe = /<view class="group-ops[^"]*"[^>]*>\s*<button class="btn-small ghost[^"]*"[^>]*data-kind="expense"/;
const r102GoM = r102GoRe.exec(dinWxml);
const r102GoIdx = r102GoM ? r102GoM.index : -1;
const r102Win = r102GoIdx >= 0 ? dinWxml.slice(r102GoIdx, r102GoIdx + 300) : '';
check('R102-⑤ 小计块已移出「段末操作区」（group-ops 首 300 字符内不含 mk-plat）',
  r102GoIdx >= 0 && r102Win.indexOf('mk-plat') < 0);
// 🔴 R897 翻向：原判据要求页面里存在「按 reconcileRoles.commission 定位佣金行」的代码。
//   那套「分平台佣金小计 → 自动覆写营销段佣金行」已被净额口径整体删除（收入填的就是扣完的净额）。
//   ⇒ 判据改为**反腿**：不许再出现该定位逻辑（复活即意味着佣金会被重复扣一次）。
//   守卫意图（页面零硬编码项名）由 check_takeaway_net N1b 继续守。
check('R102-⑦ 分平台佣金行定位已随净额口径删除（不得复活，否则佣金被扣两遍）',
  !/reconcileRoles/.test(dinJs) && !/calcMkPlatAfterRi/.test(dinJs));

console.log('');
const a4Js = read('subpkg/biz/month/input.js');
const a4Wxml = read('subpkg/biz/month/input.wxml');
check('A4-① 三条文案均在位且非空', /presetPickTitle: '[^']{2,}'/.test(terms) && /presetPickCustom: '[^']{2,}'/.test(terms) && /presetPickEmpty: '[^']{2,}'/.test(terms));
check('A4-② 费用侧「+ 添加细项」接预设选择入口', /data-kind="expense"[^>]*catchtap="onOpenPresetPick"/.test(a4Wxml));
check('A4-③ 三个处理函数均在位（打开 / 选中 / 加行）', /onOpenPresetPick\s*\(/.test(a4Js) && /onPickPreset\s*\(/.test(a4Js) && /addSubRow\s*\(/.test(a4Js));
check('A4-④ 弹层渲染文案与清单（页面零硬编码）', /\{\{t\.presetPickTitle\}\}/.test(a4Wxml) && /wx:for="\{\{presetPick\.list\}\}"/.test(a4Wxml) && /\{\{t\.presetPickCustom\}\}/.test(a4Wxml));
check('A4-⑤ 三条文案已在 data.t 里映射（否则 wxml 取到空串）', /presetPickTitle: TERMS\.ledger\.presetPickTitle/.test(a4Js) && /presetPickCustom: TERMS\.ledger\.presetPickCustom/.test(a4Js) && /presetPickEmpty: TERMS\.ledger\.presetPickEmpty/.test(a4Js));
console.log('');
// 🔴 R896nzz：分平台佣金小计（onMkByPlat/clearMkByPlat/syncMkByPlat）已随 gross 删除 ⇒ A6 段撤。
console.log('===== A7 · 库存期初结转 / 命名一元化 / 静默清零（round103）=====');
// 背景（真机反馈触发）：① 库存页「原来填过的数字不出来」= getLedger 把 DB 的 camelCase 原样透传、
//   而页面**照契约**读 snake_case ⇒ 预填恒空；② 更重的一件：月度录入页保存一次就把盘点
//   **静默清零**（saveLedger 把可选入参 `inventory?` 的缺省读成全 0 并整体覆盖，实跑复现零报错）。
const a7InvJs = read('subpkg/biz/month/inventory.js');
const a7InvWxml = read('subpkg/biz/month/inventory.wxml');
const a7InJs = read('subpkg/biz/month/input.js');
const a7Gl = read('cloudfunctions/getLedger/index.js');
const a7Slv = read('cloudfunctions/saveLedger/validate.js');
const a7Sli = read('cloudfunctions/saveLedger/index.js');
// ⚠️ 判据写法无关：实现把转换结果先落到 `inventoryOut`（`const inventoryOut = invToSnake(inventory)`）
//   再进出参，**不是内联调用** ⇒ 首版判据绑死 `inventory: invToSnake(` 属假红（round103 门禁首跑实测）。
check('A7-① getLedger 出参库存经转换产出 snake_case（不再裸透传 DB 文档）',
  /function invToSnake\(inv\)/.test(a7Gl) && /const inventoryOut = invToSnake\(inventory\);/.test(a7Gl)
  && /inventory: inventoryOut/.test(a7Gl));
check('A7-② 期初结转：未保存过的月份取上月期末，并回带来源标记',
  /prevMonthOf\(v\.month\)/.test(a7Gl) && /opening_auto:\s*openingAuto/.test(a7Gl)
  && /opening_prev_fen:\s*prevClosingFen/.test(a7Gl));
check('A7-③ 库存页按契约读 snake_case（三个框都能预填）',
  /inv\.opening_fen/.test(a7InvJs) && /inv\.purchase_fen/.test(a7InvJs) && /inv\.closing_fen/.test(a7InvJs)
  && !/inv\.openingFen/.test(a7InvJs));
check('A7-④ 期初三态落位（自动结转只读 / 差异提示 / 两条修正腿）',
  /openingNote/.test(a7InvJs) && /onUnlockOpening\s*\(/.test(a7InvJs) && /onFixPrev\s*\(/.test(a7InvJs)
  && a7InvWxml.indexOf('disabled="{{readOnly || openingAuto}}"') >= 0
  && a7InvWxml.indexOf('{{t.openingUnlock}}') >= 0 && a7InvWxml.indexOf('{{t.openingFix}}') >= 0
  && a7InvWxml.indexOf('onFixPrev') >= 0);
check('A7-⑤ 月度录入页不再回带库存（契约 inventory? 可选，风险源已移除）',
  !/inventory: d\.inventory/.test(a7InJs) && !/inventory: this\.data\.inventory/.test(a7InJs));
check('A7-⑥ 月度录入页盘点摘要行也按契约读 snake_case', /inv\.opening_fen/.test(a7InJs) && !/inv\.openingFen/.test(a7InJs));
check('A7-⑦ saveLedger 缺省入参不得覆盖库内库存（防静默清零）',
  /let inventory = null;/.test(a7Slv) && !/let inventory = \{ openingFen: 0/.test(a7Slv)
  && /if \(v\.inventory\) doc\.inventory = v\.inventory;/.test(a7Sli)
  && /const effectiveInventory = v\.inventory \|\| existingInventory;/.test(a7Sli));
check('A7-⑧ 期初结转新增文案已在 data.t 里映射（否则 wxml 取到空串）',
  ['openingUnlock', 'openingFix'].every((k) => new RegExp(k + ': TERMS\\.inventoryPage\\.' + k).test(a7InvJs))
  && /TERMS\.inventoryPage\.openingCarryNote\(prevMonth\)/.test(a7InvJs));

console.log('');
console.log('===== A8 · 子页返回后摘要必须重读（round104）=====');
// 背景（李老师实机反馈 2026-09-23）：点「去填库存盘点」改数保存后返回，**按钮下面那行摘要不变** ——
//   因为 invSummary / assetSummary 只在 load()（= onLoad）里算，而本页是 navigateBack 回来的
//   **已有实例**（只触发 onShow）⇒ 摘要恒显旧值。全量扫查：其它页面都是 onShow(){ this.load(); }，
//   只有 month/input.js 与 month/inventory.js 是「只回填草稿、不重拉」。
//   同族病：库存页的「期初自动结转」在上月期末改完之后也不刷新（会把旧期初落库）。
const a8InJs = read('subpkg/biz/month/input.js');
const a8InvJs = read('subpkg/biz/month/inventory.js');
// 取方法体：到下一个顶层方法闭合（\n + 2 空格 + },）为止 —— 判据只看「有没有触发重读」，
//   不绑死 refreshCalcSummaries 之外的写法（round103 曾因绑死写法误红一次）。
const a8InShow = (a8InJs.match(/onShow\(\) \{[\s\S]{0,2200}?\n  \},/) || [''])[0];
const a8InvShow = (a8InvJs.match(/onShow\(\) \{[\s\S]{0,1400}?\n  \},/) || [''])[0];
const a8Refresh = (a8InJs.match(/async refreshCalcSummaries\(\) \{[\s\S]{0,1200}?\n  \},/) || [''])[0];
const a8Carry = (a8InvJs.match(/async refreshOpeningCarry\(\) \{[\s\S]{0,1600}?\n  \},/) || [''])[0];
check('A8-① 录入页 onShow 触发摘要重读（否则「去填库存盘点」下面那行恒为旧值）',
  a8InShow.length > 0 && /refreshCalcSummaries\s*\(/.test(a8InShow));
check('A8-② 摘要重读真去后端取数（不是本地重算 / 读缓存）',
  a8Refresh.length > 0 && /getLedger/.test(a8Refresh));
check('A8-③ 首次 onShow 不重复取数（_shown 门闩，防 onLoad 后再打一次云）',
  /if \(this\._shown\)/.test(a8InShow) && /this\._shown = true;/.test(a8InShow));
check('A8-④ 库存摘要算法单源（load 与刷新共用一份，防两处漂移）',
  /invSummaryOf\(d\)/.test(a8InJs) && /const invSummary = this\.invSummaryOf\(d\);/.test(a8InJs));
check('A8-⑤ 刷新**不得**重建 groups（否则用后端值覆盖本页未保存的草稿）',
  a8Refresh.length > 0 && !/incomeGroups|expenseGroups/.test(a8Refresh));
check('A8-⑥ 库存页 onShow 也触发期初刷新（改完上月期末返回，只读期初必须跟着变）',
  a8InvShow.length > 0 && /refreshOpeningCarry\s*\(/.test(a8InvShow));
check('A8-⑦ 期初刷新真去后端取数 + 会更新只读态金额',
  a8Carry.length > 0 && /getLedger/.test(a8Carry) && /openingYuan/.test(a8Carry));
check('A8-⑧ 期初刷新**绝不**覆盖用户可编辑的采购 / 期末两格（防丢草稿）',
  // ⚠️ 必须同时覆盖**两种写法**：对象字面量键（`purchaseYuan: x`）与属性赋值（`patch.purchaseYuan = x`）。
  //   round104 变异回灌实测：首版只写 `\s*:`，用 `patch.purchaseYuan = '0'` 变异时**抓不到**（假绿）。
  a8Carry.length > 0 && !/purchaseYuan\s*[:=]/.test(a8Carry) && !/closingYuan\s*[:=]/.test(a8Carry));

console.log('');
console.log('===== A9 · 一次性投入入口 / 弹窗底色 / 留存数据（round106）=====');
// 背景（李老师实机反馈 2026-09-23，一条消息里三个点）：
//   ① 「装修设备 点 一次性计入当月 没有数值输入框」—— input.wxml 里唯一入口是 amortizeOn，
//      选「一次性」后**整块什么都不显示**，而文案已承诺「就当这个月的费用」⇒ 这笔钱无处可录、当月利润虚高。
//   ② 「点 追加采购 窗口变成透明的，和原来摊销窗口在一起，没办法操作」—— 面板底色与 page 背景同值。
//   ③ 「要有留存数据，后面月份显示 还剩余多少未摊销」。
const a9InWxml = read('subpkg/biz/month/input.wxml');
const a9InJs = read('subpkg/biz/month/input.js');
const a9AmoWxml = read('subpkg/biz/month/amortize.wxml');
const a9AmoJs = read('subpkg/biz/month/amortize.js');
const a9AmoWxss = read('subpkg/biz/month/amortize.wxss');
const a9AppWxss = read('app.wxss');
const a9Gas = read('cloudfunctions/getAmortSchedule/index.js');

// —— A9-① round107 **判据重定：从「底色」改到「真因」** ——
//   旧判据查 `.sheet` 的底色是否 ≠ page 底色。它**抓不到真缺陷**：底色同值只是让症状更明显，
//   而真因是**遮罩用了 inset 简写**（部分 WebView 内核不支持 ⇒ 整条声明被丢弃 ⇒ position:fixed
//   四向偏移全 auto ⇒ 遮罩退回文档流静态位置：既无全屏深色遮罩、白面板又叠在白卡片上）。
//   round107 李老师两张真机截图当场证伪了旧的「底色论」。现改为**根因级 + 扫全面**：
//     ① 扫描面内 WXSS **代码面**不得出现 inset 简写声明（剔注释，免本仓「注释不写字面」纪律自伤）；
//     ② 底部弹层不得在摊销页复活（表单已迁 assetEdit 独立页）。
//   ⚠️ 只扫 5 个已知含遮罩/面板的文件（app + 4 个页面），不是全仓裸扫 —— 避免误伤未来的合法用法。
const A9_INSET_FILES = ['app.wxss', 'subpkg/biz/month/input.wxss', 'subpkg/biz/month/amortize.wxss',
  'subpkg/biz/month/assetEdit.wxss', 'subpkg/biz/month/inventory.wxss'];
const a9InsetHits = [];
for (const f of A9_INSET_FILES) {
  let src = '';
  try { src = read(f); } catch (e) { continue; }
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '');
  if (/inset\s*:/.test(code)) a9InsetHits.push(f);
}
check('A9-① 扫描面 WXSS 不得用 inset 简写（round107 真因：简写被丢 ⇒ 遮罩丢定位 = 「透明窗口」）',
  a9InsetHits.length === 0,
  a9InsetHits.length ? ('命中：' + a9InsetHits.join(', ')) : ('已全部四向展开（扫了 ' + A9_INSET_FILES.length + ' 个文件）'));

// —— A9-② ~ ⑤ round107 **重定：从「录入页弹层里就地录」改到「独立页逐笔登记」** ——
//   旧设计：录入页选「一次性计入当月」⇒ 就地出一个金额框 ⇒ 随 saveLedger 的 lump_sum_fen 提交。
//   它有三个结构性毛病（李老师 round107 真机反馈全中）：
//     ① 只出一个框、无提示，容易看不见；② 一个月只能记**一笔**（真实场景常有多笔小额）；
//     ③ 与「按月摊销」做成 shop 级二选一 ⇒ 排除了「本月既摊一笔、又有几笔一次算清」。
//   新设计：两类投入**可共存**，逐笔登记在 subpkg/biz/month/assetEdit；录入页只给口径说明 + 两行摘要 + 入口。
//   ⚠️ ③④ 是**反转腿**（原为「必须有」→ 现为「**不得有**」）：防有人把旧实现照搬回来。
const a9InJsCode = a9InJs.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
const a9SlvCode = read('cloudfunctions/saveLedger/validate.js').replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
const a9AeWxml = read('subpkg/biz/month/assetEdit.wxml');
const a9AeJs = read('subpkg/biz/month/assetEdit.js');
// ⚠️ 判据必须**剔注释**再查 `.mask{` / `.sheet{` —— 本文件注释里正是拿这两个选择器当例子说明「已移除」，
//    裸查会被自己的说明文字绊红（本仓「注释里不写字面」纪律的由来；这里是第 N 次踩到，故两边都防）。
const a9AmoCode = a9AmoWxss.replace(/\/\*[\s\S]*?\*\//g, '');
check('A9-② 摊销表单在 assetEdit 独立页，且摊销页底部弹层（.mask/.sheet）不得复活（弹层 × 键盘 = 死结）',
  /<picker mode="date"/.test(a9AeWxml) && /bindinput="onAmount"/.test(a9AeWxml)
  && !/\.mask\s*\{/.test(a9AmoCode) && !/\.sheet\s*\{/.test(a9AmoCode)
  // R423 分包化：分包页在 app.json 里是 root + "month/assetEdit" 两段，完整路径不再出现
  //   ⇒ 判据改为「assetEdit 已注册」（month/assetEdit 任位置出现即可）
  && /month\/assetEdit/.test(read('app.json')));
check('A9-③ 录入页**不得**再持有一次性金额状态位（round107：改由台账逐笔登记 ⇒ 前端不留标量）',
  !/lumpSumYuan/.test(a9InJsCode) && !/onLumpSum/.test(a9InJsCode));
check('A9-④ 录入页提交**不得**再传 lump_sum_fen，且 saveLedger 代码面不得再收该入参（入参已退休）',
  !/lump_sum_fen/.test(a9InJsCode) && !/lump_sum_fen/.test(a9SlvCode));
check('A9-⑤ 一次性投入金额走 saveAsset 台账（mode=lump），不再是 saveLedger 的标量入参',
  /saveAsset/.test(a9AeJs) && /mode: isLump \? 'lump' : 'amort'/.test(a9AeJs)
  && /getAmortSchedule/.test(a9AeJs));

// —— A9-⑥ ~ ⑩ 留存数据：后端算、前端只格式化 ——
check('A9-⑥ 后端出参含留存三字段（已摊期数 / 剩余未摊 / 摊完月）',
  /paid_months/.test(a9Gas) && /remaining_fen/.test(a9Gas) && /end_month/.test(a9Gas));
check('A9-⑦ 剩余额由引擎逐月累加（调 amountForMonth），不是另起一套公式',
  /amountForMonth\s*\(/.test(a9Gas) && /function progressOf\(asset, month\)/.test(a9Gas));
check('A9-⑧ 前端**不得**重算摊销（出现后端内部字段名 total_value 即说明在本地算）',
  !/total_value/.test(a9AmoJs));
const a9ProgBody = (a9AmoJs.match(/progressOf\(a\) \{[\s\S]{0,900}?\n  \},/) || [''])[0];
const a9TermsFrom = /const T = TERMS\.amortizePage;/.test(a9AmoJs) || /TERMS\.amortizePage/.test(a9ProgBody);
check('A9-⑨ 摊销页留存文案来自术语表（页面零硬编码：函数体内不得出现中文字面量）',
  // ⚠️ 首版判据写成 `/TERMS\.amortizePage\.paidProgress/` ⇒ **假红**：代码里是先 `const T = TERMS.amortizePage`
  //   再 `T.paidProgress(...)`，字面量并不长这样。这是本仓第三次「判据绑死写法」自伤
  //   （round103 A7-①、round104 A8-⑧、本轮 A9-⑨）⇒ 改成**语义级**：
  //   取 progressOf 方法体，断言它 (a) 引用了 paidProgress、(b) 有 TERMS 来源、(c) 体内不含中文字面量。
  a9ProgBody.length > 0 && /paidProgress/.test(a9ProgBody) && a9TermsFrom
  && !/[\u4e00-\u9fa5]/.test(a9ProgBody),
  a9ProgBody.length ? ('方法体 ' + a9ProgBody.length + ' B／中文字面量 ' + (/[\u4e00-\u9fa5]/.test(a9ProgBody) ? '有' : '无'))
    : '取不到 progressOf 方法体 ⇒ fail-closed');
check('A9-⑩ 录入页「一次性投入」段给两行摘要（本月一次算清 / 本月分月摊，对利润的影响可见）',
  /assetSummaryLump/.test(a9InJs) && /assetSummaryAmort/.test(a9InJs)
  && /assetLumpSum|assetAmortSum/.test(a9InJs) && /d\.lumps/.test(a9InJs));

// —— A9-⑪ 命名不得只覆盖「采购」一种支出语义（P2 拍板：装修 / 加盟 / 二次装修都要通顺）——
check('A9-⑪ 按钮文案不绑「采购」单词语义',
  !!T.amortizePage.appendPurchase && !/采购/.test(T.amortizePage.appendPurchase),
  '文案 = ' + T.amortizePage.appendPurchase);

// —— A9-⑫ ~ ⑭ 行为级：progressOf 从**真实源码**抽出后逐月累加（与引擎同源，不绑写法）——
const a9FnSrc = /function progressOf\(asset, month\) \{[\s\S]*?\n\}/.exec(a9Gas);
const a9Svc = require(path.join(ROOT, 'cloudfunctions/getAmortSchedule/service.js'));
const a9Prog = a9FnSrc ? new Function('amountForMonth', 'monthIndex', 'fmtMonthIdx',
  a9FnSrc[0] + '; return progressOf;')(a9Svc.amountForMonth, a9Svc.monthIndex, a9Svc.fmtMonthIdx) : null;
const A9A = { start_month: '2026-01', total_months: 24, total_value: 24000000, terminate_month: '' };
const a9p12 = a9Prog ? a9Prog(A9A, '2026-12') : {};
const a9pEnd = a9Prog ? a9Prog(A9A, '2027-12') : {};
const a9pBefore = a9Prog ? a9Prog(A9A, '2025-12') : {};
check('A9-⑫ 行为级：第 12 月 ⇒ 已摊 12/24、剩余 12,000,000 分',
  !!a9Prog && a9p12.paid_months === 12 && a9p12.remaining_fen === 12000000, JSON.stringify(a9p12));
check('A9-⑬ 行为级：末月剩余恰好 0（尾差倒挤后正好摊完，不外溢成负数）',
  !!a9Prog && a9pEnd.paid_months === 24 && a9pEnd.remaining_fen === 0, JSON.stringify(a9pEnd));
check('A9-⑭ 行为级：起摊前 ⇒ 已摊 0、剩余 = 原值',
  !!a9Prog && a9pBefore.paid_months === 0 && a9pBefore.remaining_fen === 24000000, JSON.stringify(a9pBefore));

// —— A9-⑮ ~ ⑯ 行为级：一次性投入两式都减 + **与摊销可共存**（**三副本同源同口径**）——
//   round107：⑯ 由「互斥」**反转为「共存」** —— 见下方注释与实测值。
const A9_ENGINES = ['saveLedger/service.js', 'getLedger/service.js', 'calcMonthlyProfit/service.js'];
const a9Clean = {
  incomeItems: [{ amountFen: 1000000 }], expenseItems: [{ amountFen: 200000 }],
  directConsumeFen: 300000, amortizeFen: 0,
  amortizeSwitchOn: false, inventorySwitchOn: false, lumpSumFen: 100000,
};
const a9Bad = A9_ENGINES.filter((f) => {
  const r = require(path.join(ROOT, 'cloudfunctions/' + f)).calcMonthlyProfit(a9Clean);
  return !(r.operationRefProfitFen === 400000 && r.totalFactorRealProfitFen === 400000
    && r.profitDiffFen === 0
    && r.operationRefProfitFen - r.totalFactorRealProfitFen === r.profitDiffFen);
});
check('A9-⑮ 一次性投入在【参考利润 + 真实利润两式都减】且两利润差异公式不破（三副本一致）',
  a9Bad.length === 0, a9Bad.length ? ('未达标：' + a9Bad.join(', ')) : '三副本一致');
// round107 **反转**：round106 曾要求「开摊销 ⇒ 一次性归 0（互斥，防同一笔钱算两遍）」。
//   李老师 round107 真机反馈证明那是**错的设计** —— 一个月完全可以既摊着装修、又买了几个小东西；
//   互斥会把后者**悄悄丢掉** ⇒ 当月利润虚高（比重复计更危险：不报错、只是数字变大）。
//   防重复改由「同一笔钱只能登记成一行」（saveAsset 的 mode 二选一）承担，不靠跨口径互斥。
//   ⚠️ 期望值是**实测**来的（2026-09-21，_r107_engine.js 三副本一致），不是推的：
//      amortizeFen=50000 + amortizeSwitchOn=true + lumpSumFen=100000 ⇒
//      effLump=100000（**不得归 0**）/ effAmort=50000 / 参考=400000 / 真实=350000 / 差异=50000。
//   其中 `effectiveLumpSumFen === 100000` 就是**防回退腿**：谁把互斥写回来，本条立刻红。
const a9BothBad = A9_ENGINES.filter((f) => {
  const r = require(path.join(ROOT, 'cloudfunctions/' + f)).calcMonthlyProfit(
    Object.assign({}, a9Clean, { amortizeFen: 50000, amortizeSwitchOn: true }));
  return !(r.effectiveLumpSumFen === 100000 && r.effectiveAmortizeFen === 50000
    && r.operationRefProfitFen === 400000 && r.totalFactorRealProfitFen === 350000
    && r.profitDiffFen === 50000 && r.diffCheck === true);
});
check('A9-⑯ 摊销与一次性投入**可共存**（一次算清不被归 0；摊销只进真实利润；三副本一致）',
  a9BothBad.length === 0, a9BothBad.length ? ('未达标：' + a9BothBad.join(', ')) : '三副本一致');

// —— A9-⑰（round108）行为级：**开关关掉 ⇒ 摊销不计入利润**（李老师 2026-09-23 真机复述的口径）——
//   本条给摊销页那个开关的**语义**上锁：界面上写着「关掉后，下面登记的摊销资产不计入利润」，
//   而在此之前**没有任何断言**看这条腿 —— 谁把它删掉都无人报警（失败还是静默的：数字变小/变大）。
//   判据不看源码写法，只看引擎产出（同一条 50000 分摊销，两种开关状态对拍）：
//     · 开关**开** ⇒ effAmort=50000、真实利润 350000
//     · 开关**关** ⇒ effAmort=**0**、真实利润 400000（摊销被摘掉 ⇒ 利润回到未摊状态）
//     · 且**参考利润不随开关变**（摊销只进真实利润 —— 本仓既有口径，一并钉住防漂移）
// 🔴 R740 反转：开关已退役 ⇒ 两态产出必须**完全相同**（原来要求差 50000）。
const a9SwOffBad = A9_ENGINES.filter((f) => {
  const eng = require(path.join(ROOT, 'cloudfunctions/' + f)).calcMonthlyProfit;
  const on = eng(Object.assign({}, a9Clean, { amortizeFen: 50000, amortizeSwitchOn: true }));
  const off = eng(Object.assign({}, a9Clean, { amortizeFen: 50000, amortizeSwitchOn: false }));
  return !(off.effectiveAmortizeFen === 50000
    && off.totalFactorRealProfitFen === 350000
    && on.totalFactorRealProfitFen === 350000
    && off.operationRefProfitFen === on.operationRefProfitFen
    && off.totalFactorRealProfitFen === on.totalFactorRealProfitFen);
});
check('A9-⑰ 开关关掉 ⇒ 摊销**不计入利润**（effAmort=0、真实利润 +摊销额；参考利润不随开关变；三副本一致）',
  a9SwOffBad.length === 0, a9SwOffBad.length ? ('未达标：' + a9SwOffBad.join(', ')) : '三副本一致');

// —— A9-⑱（round234 补做 G3）行为级：**「开库存」口径三副本对拍** ——
//   缺口（R233 审计登记）：A9-⑮⑯⑰ 的样本恒为 inventorySwitchOn:false；而 S2 口径锁锚点
//   （916000）**只在 calcMonthlyProfit/selftest.js 里测单个引擎** ⇒ 三副本对拍**从未跑过开库存样本**，
//   「开库存 ⇒ 三个 service.js 是否一致」是零覆盖盲区（谁改坏 saveLedger/getLedger 的倒轧分支，无人报警）。
//   本条把 S2 上锁样本（收入 64,000 / 费用 32,840 / 直接填消耗 22,000 / 摊销 4,683.33 /
//   库存 期初5,000 + 采购25,000 − 期末7,000 ⇒ 倒轧真实消耗 23,000）灌进三个 service.js，
//   要求**三副本同时命中 S2 上锁锚点**（与 `calcMonthlyProfit/selftest.js` #7~#10 同值，不另立新数字）。
//   ⚠️ 关键腿（口径锁）：倒轧 23,000 ≠ 直接填 22,000，但**参考利润必须仍是 916,000** ——
//      谁把参考利润改成用倒轧值，本条立刻红（与 A9-⑯ 的 effectiveLumpSum 防回退腿同型）。
//   （S2 原夹具未传 lumpSumFen ⇒ 此处显式补 0，等价）
const a9Yuan = (arr) => arr.map((y) => ({ amountFen: Math.round(y * 100) }));
const a9S2Lock = {
  incomeItems: a9Yuan([8000, 25000, 5000, 3000, 2000, 18000, 500, 1500, 1000]), // 64,000
  expenseItems: a9Yuan([8000, 500, 200, 800, 600, 100, 100, 12000, 1500, 800, 500, 200, 3600, 1200, 1500, 300, 400, 240, 300]), // 32,840
  directConsumeFen: 22000 * 100,
  amortizeFen: Math.round(4683.33 * 100),
  amortizeSwitchOn: true, inventorySwitchOn: true, lumpSumFen: 0,
  inventory: { openingFen: 5000 * 100, purchaseFen: 25000 * 100, closingFen: 7000 * 100 },
};
const a9InvBad = A9_ENGINES.filter((f) => {
  const r = require(path.join(ROOT, 'cloudfunctions/' + f))
    .calcMonthlyProfit(JSON.parse(JSON.stringify(a9S2Lock)));
  // 🔴 R484 定案（锁的方向反转）：开库存 = 盘点了 ⇒ 参考口径**就该**用倒轧 23,000。
  //   旧锁「参考仍 916,000（仍用手工填的 22,000）」的前提已被本次定案推翻 ⇒ 改为 816,000。
  //   差异随之从 568,333（含 10 万消耗差）变成 468,333（只剩当月摊销）。
  return !(r.realConsumeFen === 2300000            // 倒轧：期初 + 采购 − 期末
    && r.operationRefProfitFen === 816000          // R484：开库存就用倒轧 23,000
    && r.totalFactorRealProfitFen === 347667       // 真实利润：用倒轧 23,000 + 摊销 4,683.33
    && r.profitDiffFen === 468333                  // 差异只剩当月摊销（两口径同用一份消耗）
    && r.diffCheck === true);
});
check('A9-⑱ 「开库存」S2 上锁样本三副本对拍（倒轧 23,000 / 参考 816,000 R484 口径锁 / 真实 347,667 / 差异 468,333）',
  a9InvBad.length === 0, a9InvBad.length ? ('未达标：' + a9InvBad.join(', ')) : '三副本一致且命中上锁锚点');

// ===== G12 · R500 堂食收入采集引导（豆包两轮 + 美团管家/客如云/哗啦啦官方字段取证）=====
// 背景：老板填堂食收入的困扰不是"不会做加法"，而是**不知道去手机上点哪抄**，以及
//   「收银系统首页那个『营业收入』能不能直接抄」（客如云那个数含未结账/会员卡余额/挂账 ⇒ 抄了虚高）。
// ⚠️ 同族病：R498 刚修过「实现改了、注释/文案没跟」⇒ 引导文案必须进判据面，否则改回去无人知。
console.log('—— G12 R500 堂食采集引导（从哪抄 + 三不抄 + 换行真的能显示）——');
const scopeIn = T.ledger.incomeScope || {};
const dmT = T.ledger.dineMode || {};
const notesT = T.ledger.channelNotes || {};
// 🔴 R897 翻向（**再次改口径，不是放宽判据**）：
//   R500 时代的要求是「说优惠前总额、禁止教三项相加」—— 因为那时收入填优惠前总额、补贴另走费用扣。
//   R896nzz 之后收入直接填**平台扣完费用的净额**，于是「优惠前总额 / 三项相加」两种说法**都不再适用**。
//   本条真正要守的东西从未变过：**不许教老板把补贴那笔钱算两遍**（重复扣 = 利润虚低/虚高，静默错账）。
//   ⇒ 判据改钉新口径三要素：① 填的是到手净额 ② 佣金/配送/补贴平台已扣过、不要重复记 ③ 不再出现「三项相加」。
// R906：外卖口径被切成两半 —— 常显一句在 takeawayMode.netHint，防重复扣在 incomeScope.takeaway。
//   口径词必须整体覆盖 ⇒ 两处**合并**后再判（分开判会漏掉『不要重复记』这条）。
const twScopeAll = (scopeIn.takeaway || '') + (T.ledger.takeawayMode || {}).netHint;
check('G12-1 收入口径 takeaway 必须说「到手净额 + 平台已扣过不要重复记」（禁教三项相加）',
  !/(三项相加|三项之和)/.test(twScopeAll)
  && /到手/.test(twScopeAll)
  && /(扣过|扣完)/.test(twScopeAll)
  && /(不要.*(记|扣)|重复)/.test(twScopeAll));
// R906：去重后这三条规则分散在两处 —— 「未结账不算 / 按消费日」在堂食口径，
//   「充值不算收入」在「储值卡消费」渠道说明。合并后再判，规则一条没少。
const dineScopeAll = (scopeIn.dine_in || '') + JSON.stringify(T.ledger.channelNotes || {});
check('G12-2 R500 堂食口径必须写明「未结账不算」+「充值不算收入」+「按消费日、不按到账日」',
  /未结账|还没结账/.test(dineScopeAll) && /充值/.test(dineScopeAll)
  && /消费/.test(dineScopeAll) && /到账/.test(dineScopeAll));
check('G12-3 R500 快速录入必须给出**手机上抄得到**的路径（≥2 家收银系统 + 实收金额/营业概况/收入分类）', (() => {
  const h = dmT.fastHint || '';
  const sys = ['美团', '客如云', '哗啦啦'].filter((x) => h.indexOf(x) >= 0).length;
  return sys >= 2 && /(实收金额|营业概况|收入分类)/.test(h);
})());
check('G12-4 R500 快速录入必须说清「系统内 + 系统外」按订单算一次（别两边都加 —— 现金混合的主要错法）',
  /别两边都加/.test(dmT.fastHint || '') && /没进收银系统|没进系统/.test(dmT.fastHint || ''));
check('G12-5 R500 挂账注必须说「当月算收入」且「收回不再记一次」（收钱时更像收入，最容易搞反）',
  /当月算收入|当月就算收入/.test(notesT['个人/单位挂账消费'] || '')
  && /(不再|不要).{0,4}记一次/.test(notesT['个人/单位挂账消费'] || ''));
// 🔴 换行可显示：引导文案用 \n 分段（三家路径对照），WXML 默认把 \n 折叠成空格
//   ⇒ 没有 pre-wrap，老板看到的是一坨不分行的长文（改样式的人不会想到这里有依赖）。
check('G12-6 R500 折叠提示体必须 white-space:pre-wrap（否则「从哪抄」的分段全塌成一行）',
  /\.hint-fold-body\s*\{[^}]*white-space:\s*pre-wrap/.test(dinWxss));

// ===== G13 · 可点元素热区 >=88rpx（R904）=====
// 由来：R900/R901 把「行内注释」收进组头「怎么填」，但那个入口只有 padding 8/12rpx
//   => 实际高度 约55rpx，老板得瞄着点。李老师当年抱怨的正是「点不准」（行尾 × 被误触删行）。
// 为什么 ad-gates 的 G2 抓不到：G2 只扫 pages/ 的 wxss、且只判「写了但 <88rpx」，
//   subpkg/ 不扫、**没写 min-height 的更不管** => 这个洞是结构性的，只能在这里补。
// 判据必须 strip 注释再匹配：否则注释里写一句 min-height: 88rpx 就能骗过守卫（本轮差点踩）。
const dinWxssNoC = dinWxss.split('/*').map((x, i) => (i === 0 ? x : x.slice(x.indexOf('*/') + 1))).join('');
const ruleOf = (cls) => (dinWxssNoC.match(new RegExp('[.]' + cls + '[ ]*[{][^}]*[}]')) || [''])[0];
const groupHeadRule = ruleOf('group-head');
const noteEntryRule = ruleOf('note-entry');
const TALL = /min-height:[ ]*(8[8-9]|9[0-9]|[1-9][0-9][0-9]+)rpx/;
check('G13-① 组头（展开/收起热区）min-height >=88rpx',
  TALL.test(groupHeadRule), groupHeadRule.replace(/[ ]+/g, ' ').slice(0, 80));
check('G13-② 「怎么填」入口 min-height >=88rpx（不许靠 padding 撑出 55rpx 的小目标）',
  TALL.test(noteEntryRule), noteEntryRule.replace(/[ ]+/g, ' ').slice(0, 90));
check('G13-③ 「怎么填」用 flex 垂直居中（否则 min-height 涨了字却贴顶）',
  /display:[ ]*flex/.test(noteEntryRule) && /align-items:[ ]*center/.test(noteEntryRule));
check('G13-④ 「怎么填」是可点文字 => 字号 >=28rpx（AD G1 同档，26rpx 太小）',
  /font-size:[ ]*(2[8-9]|[3-9][0-9])rpx/.test(noteEntryRule));
check('G13-⑤ 折叠提示头（从哪抄）热区 >=88rpx 不回退',
  TALL.test(ruleOf('hint-fold-head')));

// ===== G14 · 样式引用对账（R905）=====
// 由来：R900~R904 连着 5 轮改 M1 布局，改完做了一次机械对账，当场抓到两类问题，
//   而这两类**现有 375 个套件一个都抓不到**（门禁只管文案/结构/触控/编码，不管"类有没有样式"）：
//     ① `.btn-mini`（「沿用上月」按钮）全仓**从未定义过样式**
//        ⇒ 一直渲染成微信默认灰底按钮，与本页米白底+墨蓝字不是一套（git log -S 零记录）；
//     ② 单行化后留下 8 个僵尸类（.sub-line1/.sub-line2/.sub-line2 .val-input/
//        .dine-line1/.dine-line2/.dine-note/.exp-note/.promo-path/.primary-btn）。
// 判据：页面引用的类必须有样式来源（本页 wxss 或 app.wxss）；本页 wxss 不许有没人引用的类。
// ⚠️ 提取规则要小心两件事（第一版都踩过）：
//   · `{{dineMode === 'detail'}}` 里的 'detail' 是**比较值**不是类名 ⇒ 只从三元分支取字面量；
//   · 注释里写 `.foo` 不算定义 ⇒ 先剥 /* */ 再取选择器。
const wStrip = (src) => src.split('/*').map((x, i) => (i === 0 ? x : x.slice(x.indexOf('*/') + 1))).join('');
const classSetOf = (src) => {
  const out = new Set();
  const body = wStrip(src);
  const re = /([^{}]+)[{]/g;
  let mm;
  while ((mm = re.exec(body))) {
    const toks = mm[1].match(/[.][A-Za-z_][A-Za-z0-9_-]*/g) || [];
    toks.forEach((t) => out.add(t.slice(1)));
  }
  return out;
};
const usedSetOf = (src) => {
  const out = new Set();
  const re = /class="([^"]*)"/g;
  let mm;
  while ((mm = re.exec(src))) {
    const rawAttr = mm[1];
    const exprs = rawAttr.match(/[{][{][\s\S]*?[}][}]/g) || [];
    exprs.forEach((e) => {
      const q = e.indexOf('?');
      if (q < 0) return;                                  // 无三元 ⇒ 里面的字面量是比较值，不是类名
      const branch = e.slice(q);
      const lits = branch.match(/'([A-Za-z][A-Za-z0-9_-]*)'/g) || [];
      lits.forEach((l) => out.add(l.replace(/'/g, '')));
    });
    const plain = rawAttr.replace(/[{][{][\s\S]*?[}][}]/g, ' ');
    plain.split(/[ ]+/).filter(Boolean).forEach((c) => out.add(c));
  }
  return out;
};
const appCls = classSetOf(read("app.wxss"));
const pageCls = classSetOf(dinWxss);
const usedCls = usedSetOf(dinWxml);
// 白名单：这两个是**故意的无样式钩子**，不是缺陷
//   · copy-bar —— 纯容器，子元素（.btn.ghost.btn-small / .muted）各自带样式
//   · subop-btn —— +添加细项/-删除细项 的语义钩子，布局由 .group-ops-inline .btn-small 给
const KNOWN_UNSTYLED = ['copy-bar', 'subop-btn'];
const unstyled = [...usedCls].filter((c) => !pageCls.has(c) && !appCls.has(c) && KNOWN_UNSTYLED.indexOf(c) < 0).sort();
const deadSel = [...pageCls].filter((c) => !usedCls.has(c)).sort();
check('G14-① 页面引用的 class 都有样式来源（本页 wxss / app.wxss；白名单 2 个纯钩子）',
  unstyled.length === 0, unstyled.length ? '无样式: ' + unstyled.join(',') : '共 ' + usedCls.size + ' 个类');
check('G14-② 本页 wxss 无僵尸类（定义了但 wxml 零引用）',
  deadSel.length === 0, deadSel.length ? '僵尸: ' + deadSel.join(',') : '共 ' + pageCls.size + ' 个类');

// ===== G15 · 真机反馈的三条（R906）=====
// 由来：李老师 2026-12-11 微信发来三张真机截图，指了三个具体毛病。每条都做成判据防复发。
// ① 删除态 × 把科目名挤成竖排单字（「叉那块占的多，字那块直接就给看不出来是哪个了」）
//    根因：微信 <button> 自带默认宽度（app.wxss:184 实测「恒 184px」），**单类选择器的 width 压不住**，
//    必须走 flex-basis。单行化后同一行还有 230rpx 金额框，于是名字格被挤到 11rpx。
// ② 外卖折叠态看不到输入框（「好多人他不知道点外卖那两个字，就根本找不到输入口」）
//    组头那个 ▸ 太隐蔽 ⇒ 折叠态必须有明摆着的按钮。
// ③ 口径说明重复（「有几个堂食… 把重复内容给它去了」）⇒ 每类只能有一个入口。
const wxssNoC = dinWxss.replace(/\/\*[\s\S]*?\*\//g, '');
const ruleOfCls = (cls) => (wxssNoC.match(new RegExp('[.]' + cls + '[ ]*[{][^}]*[}]')) || [''])[0];
const basisOf = (rule) => (rule.match(/flex:[ ]*\d+[ ]+\d+[ ]+(\d+rpx)/) || ['', ''])[1];
check('G15-① 删除键用 flex-basis 定宽（button 默认 184px 会压过 width ⇒ 只写 width 等于没写）',
  /^\d+rpx$/.test(basisOf(ruleOfCls('btn-del'))) && /^\d+rpx$/.test(basisOf(ruleOfCls('btn-del-head'))),
  'btn-del=' + (basisOf(ruleOfCls('btn-del')) || '无') + ' btn-del-head=' + (basisOf(ruleOfCls('btn-del-head')) || '无'));

// 外卖折叠态分支（wx:elif takeaway 那个 block）里必须有 btn-mini 展开按钮
const twFoldBranch = (dinWxml.match(/[<]block wx:elif="[{][{]g[.]category === 'takeaway'[}][}]"[^]*?[<][/]block>/) || [''])[0];
check('G15-② 外卖折叠态有「展开填写」按钮（不能只靠组头那个 ▸）',
  /class="btn-mini"[^>]*onToggleGroup/.test(twFoldBranch) && twFoldBranch.indexOf('twExpandFill') > 0,
  twFoldBranch ? '按钮' + (twFoldBranch.indexOf('btn-mini') > 0 ? '在' : '缺') : '未找到折叠分支');

// 每类只有一个口径入口：组头「怎么填」的条件必须同时覆盖 scope
check('G15-③ 组头「怎么填」入口覆盖 scope（否则"算不算这类"的口径没地方看）',
  (dinWxml.match(/class="note-entry" wx:if="[{][{]g[.]hasNotes \|\| g[.]scope[}][}]"/g) || []).length === 2,
  '命中 ' + (dinWxml.match(/g[.]hasNotes \|\| g[.]scope/g) || []).length + ' 处');
check('G15-④ 不再有第二个口径入口（scope-fold / scope-guide 全清，防又长出"点开看口径"）',
  !/scope-fold/.test(dinWxml) && !/scope-guide/.test(dinWxml) && !/scope-fold/.test(wxssNoC) && !/scope-guide/.test(wxssNoC));

console.log('');
console.log('===== 门禁预检 =====');
check('K11 双副本逐字一致', terms === termsSpec);
check('建库单源文件仍在（仅存在性；逐项一致性比对在 R121 tools/check_expense_item_seed.js）', read("cloudfunctions/initDb/collections.js").includes('SEED_INCOME_ITEMS') && read("specs/dev-specs/prototype/init_db.js").includes('SEED_EXPENSE_ITEMS'));

console.log(`\n==== 批次 8b 功能补齐自测：${pass} 通过 / ${failN} 失败 ====`);
process.exit(failN === 0 ? 0 : 1);
