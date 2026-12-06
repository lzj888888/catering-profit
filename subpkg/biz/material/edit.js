// subpkg/biz/material/edit.js —— 批次 P0（M3 v1.2）· 原料新增/编辑表单页（独立成页，不用弹层）
//
// 写：api.call('saveMaterial', { material:{...} })。
// ⚠️ 金额铁律：采购单价「元」输入 → 前端 Math.round(元×100) 转「分」整数（后端不收字符串/小数元）。
// ⚠️ 三可选字段（M3.30）：category 下拉 6 类；aliases 逗号分隔 → JSON 数组字符串（仅检索）；remark 文本域。
// ⚠️ 虚拟原料（is_virtual=true）只读（列表页已拦编辑入口，此处兜底不给存）。
const api = require('../../../utils/api.js');
const ui = require('../../../utils/ui.js');
const units = require('../../../utils/units.js');
const AmountInput = require('../../../utils/amountInput.js');   // R426（队列 #32）：采购单价可读性体检
const { TERMS } = require('../../../miniprogram/i18n/terms.js');
const { suggestByName } = require('../../../utils/materialLexicon.js');   // M3.20 词库（只读建议）

// category 枚举（采购视角，独立于 M1 ITEM_TAGS，不建映射）
const CATEGORY_OPTIONS = [
  { value: 'meat', label: TERMS.card.catMeat },
  { value: 'veg', label: TERMS.card.catVeg },
  { value: 'dry', label: TERMS.card.catDry },
  { value: 'season', label: TERMS.card.catSeason },
  { value: 'pack', label: TERMS.card.catPack },
  { value: 'other', label: TERMS.card.catOther },
];

// 🔴 R406（队列 #19）：把「影响成本卡成本的三要素」拼成一个可比较的键。
//   三要素 = 采购单价(分) / 换算系数 / 出成率 —— 成本卡快照里存的净料单位成本 = 单价 ÷ 系数 ÷ 出成率。
//   ⚠️ 单源说明：这里只做**相等性比较**，不重算任何成本（引擎口径仍在 calcCostCard，本函数不碰）。
//   为什么不直接比 `this.data.priceYuan` 字符串：'20' 与 '20.00' 是同一个价，
//   字符串比较会误报「改了」⇒ 一路弹窗骚扰；统一折成「分」整数再比才对得上实际落库值。
function costKeyOf(priceFen, convertFactor, yieldRate) {
  return [Number(priceFen) || 0, Number(convertFactor) || 0, Number(yieldRate) || 0].join('|');
}

Page({
  data: {
    t: {
      title: TERMS.card.materialListTitle,
      matName: TERMS.card.matName,
      matNamePh: TERMS.card.matNamePh,
      matBrand: TERMS.card.matBrand,
      matUnit: TERMS.card.matUnit,
      matUnitDefault: TERMS.card.matUnitDefault,
      matPrice: TERMS.card.matPrice,
      // 🔴 R896j：按当前编辑的原料算（毫升原料显示元/毫升）。页面初始化时用 baseWordOf 重算，见 onLoad
      matNetCost: TERMS.card.matNetCostOf('克'),
      matCategory: TERMS.card.matCategory,
      matAliases: TERMS.card.matAliases,
      matAliasesHint: TERMS.card.matAliasesHint,
      matRemark: TERMS.card.matRemark,
      matConvert: TERMS.card.matConvert,
      matUnitHint: TERMS.card.matUnitHint,
      matYield: TERMS.card.matYield,
      matEdit: TERMS.card.matEdit,
      matAdd: TERMS.card.matAdd,
      save: TERMS.buttons.save,
      cancel: TERMS.buttons.cancel,
      cur: '¥',
      loading: TERMS.ui.loading,
      amountBadTip: TERMS.ui.amountBadTip,
      // round156：连续录入横幅
      savedOk: TERMS.card.savedOk,
      savedHint: TERMS.card.savedHint,
      backToList: TERMS.card.backToList,
      // M3.20 词库建议
      matLexiconHint: TERMS.card.matLexiconHint,
      // ── R234/J4e 行内长提示折叠（本页 1 处）──
      // 🔴 三处登记的第二处：漏映射 ⇒ 页面渲染成**空白**且零报错（R124 同族）
      // ⚠️ 引导语在 `TERMS.ledger` 组（跨页复用的通用模式引导语）。
      hintFoldShow: TERMS.ledger.hintFoldShow,
      hintFoldHide: TERMS.ledger.hintFoldHide,
    },
    // R234/J4e：行内长提示折叠（本页 1 处，默认收起）。仓内统一实现。
    hintFold: {},
    id: '',            // '' = 新增；非空 = 编辑
    isEdit: false,
    name: '',
    brand_spec: '',
    purchase_unit: TERMS.card.matUnitDefault,
    // 采购单位建议池：**只许追加**（旧档案里是自由文本，删值会让老数据找不到对应项）
    unitChips: units.PURCHASE_UNITS.slice(),
    // round152：建议池 chips 的展开态。**默认收起** —— round151 把池从 4 项扩到 14 项 ⇒
    //   chips 由 1 行涨到 2~3 行，常驻展开会把下方「换算系数 / 出成率」顶下去（真机实测反馈：
    //   老板以为换算系数是系统算出的死值）。收起后由 ▾ 随时展开，选完即收。
    unitChipsOpen: false,
    // round152：换算系数**是否已被手改**。立起后 pickUnit 不再用建议值覆盖老板敲的数
    //   （改前：手改 480 → 再点单位「斤」 ⇒ 被 500 冲掉，表现为"改了存不住"）。
    convertTouched: false,
    convertHint: '',    // 动态：1 <采购单位> = <换算系数> <基准单位词>（归一化口径，恒回克/毫升/个）
    // round151：换算系数标签的基准词随**计量族**走。
    // round155：改为随**右侧所选单位**走 —— 「1 件 = [20] [公斤▾]」时标签读作「换算系数（→公斤）」，
    //   它现在真的在说"这个系数用哪个单位表达"（改前恒回克 ⇒ 按个/箱买的老板字面上对不上）。
    convertLabel: '',
    // round153：句子式组合行的左短句「1 斤 =」。取 `terms.matConvertLeftOf(u)`（拼串在术语表），
    //   ⚠️ 页面不自己写死单位词 —— 那是第二份口径（守卫 check_unit_family.js 反查）。
    convertLeft: TERMS.card.matConvertLeftOf(TERMS.card.matUnitDefault),
    // round155：右侧 =「值 + 单位」二元组 —— 「1 件 = [ 20 ] [ 公斤 ▾ ]」。
    //   由来（李老师真机反馈）：店里大量按**整包**采买（一件 20 公斤 195 元），而换算系数原只收克数
    //   ⇒ 老板被迫先心算 20×1000=20000。右侧给出单位后直接填「20 公斤」，零心算。
    //   ⚠️ 落库口径**一字不改**：convert_factor 仍是「1 个采购单位 = ? 克」那个数（引擎不动）。
    convQty: String(units.suggestConvert(TERMS.card.matUnitDefault) || 1),
    convUnit: units.baseWordOf(TERMS.card.matUnitDefault),
    // 🔴 R896gg（定稿8条·两家确认）：**原始留痕**与**当前显示值**分开。
    //   convQty/convUnit = 当前输入框（切单位会跟着变）；
    //   enteredQty/enteredUnit = 老板手填的那一句（或系统建议值固化），**纯切单位永不更新**。
    //   老板复核「我当初录的是不是 230 斤」看的是后者。
    enteredQty: String(units.suggestConvert(TERMS.card.matUnitDefault) || 1),
    enteredUnit: units.baseWordOf(TERMS.card.matUnitDefault),
    // 🔴 R896gg：跨量纲提示状态（切单位时置位，保存时阻断或显式放行）
    crossFamilyPending: false,
    crossFamilyOk: false,
    convUnits: units.QTY_UNITS.slice(),
    // ⚠️ picker 的 `value` 只决定**展开时的选中项**，显示的字仍是 {{convUnit}}
    //   ⇒ 索引必须与 convUnit **同源派生**；写死 0 时格子显示「克」而展开高亮「斤」（round155 自查抓到的自伤）。
    convUnitIndex: Math.max(0, units.QTY_UNITS.indexOf(units.baseWordOf(TERMS.card.matUnitDefault))),
    // round155：单价标签带上采购单位（「采购单价（元/件）」）—— 一件多少钱，一眼看清。
    priceLabel: TERMS.card.matPriceOf(TERMS.card.matUnitDefault),
    priceYuan: '',
    // R426（队列 #32）：采购单价读不成金额的栏数（0 = 正常）。只驱动横幅与保存拦截，不参与计算。
    badAmountCount: 0,
    // 🔴 R406（队列 #19）：编辑态记下「影响成本卡成本的三要素」原值，保存时比对。
    //   三要素 = 采购单价 / 换算系数 / 出成率 —— 成本卡快照里存的净料单位成本就是
    //   「单价 ÷ 换算系数 ÷ 出成率」。
    //   为什么不只盯价格：老板把「1 件 = 20 公斤」改成「= 25 公斤」，单价一分没动，
    //   但每克成本已经变了 ⇒ 只比价格就会漏提醒（漏提醒 = 他按旧成本去定价）。
    //   只改别名 / 备注 / 分类时不打扰（那些不进成本）。
    origCostKey: '',
    // 默认换算系数 = 「默认采购单位（斤）」的建议值，取自单源 units.js（页面不写死 500）
    convert_factor: String(units.suggestConvert(TERMS.card.matUnitDefault) || 1),
    yield_rate: '100',
    categoryIndex: 5,   // 默认 other
    categoryOptions: CATEGORY_OPTIONS,
    aliasesYuan: '',    // 逗号分隔原始输入
    remark: '',
    loading: true,
    // round156：连续录入 —— 顶部「已保存」横幅记录刚存下的原料名；非空即显示（含返回列表出口）
    savedName: '',
    saving: false,      // 防重复提交
    // M3.20（批次 B 收尾）：词库建议 chips（只建议、绝不自动改写 name）+ 选中的词库条目 key
    lexiconSuggests: [],
    std_key: '',
  },

  // R234/J4e：行内提示折叠开关（仓内统一形态 —— 多页同一实现，不各写一套）。
  onToggleHintFold(e) {
    const key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || '';
    if (!key) return;                       // 无 key ⇒ 静默返回（不误翻别人的状态）
    const cur = this.data.hintFold || {};
    const next = Object.assign({}, cur);
    next[key] = !cur[key];
    this.setData({ hintFold: next });
  },

  onLoad(q) {
    const id = (q && q.id) || '';
    this.setData({ id, isEdit: !!id });
    this.load();
  },

  async load() {
    try {
      await api.ensureShop();
      ui.setTitle(this.data.isEdit ? TERMS.card.matEdit : TERMS.card.matAdd);
      if (this.data.isEdit) {
        const d = await api.call('getMaterial', {});
        const m = (d.list || []).find((x) => x.id === this.data.id);
        if (m) {
          let aliasesYuan = '';
          try { aliasesYuan = (JSON.parse(m.aliases || '[]') || []).join(','); } catch (e) { aliasesYuan = ''; }
          const ci = CATEGORY_OPTIONS.findIndex((c) => c.value === m.category);
          const pu = m.purchase_unit || TERMS.card.matUnitDefault;
          const cf = String(m.convert_factor || units.suggestConvert(pu) || 1);
          // round155：把库里存的「克数」还原成右侧二元组（右单位默认取该采购单位的基准词）
          // 🔴 R792：回填优先用库里存的基准单位（老板当时选的克/个），老数据才回落按采购单位推
          // 🔴 R795：库里的 base_unit 若还是「斤」这类非基准词（老版本存的），先归一成基准词，
          //   否则回填会把 25000 当成 25000 斤去显示。
          // 🔴 R798：老板当时填的「20 斤」优先回填；老数据没留痕才回落成折算后的克数
          const eu = m.entry_unit || units.baseWordOf(pu);
          const eq = (m.entry_qty > 0) ? String(m.entry_qty) : String(cf);
          // 🔴 R406：原值快照取**表单即将呈现的值**（而不是库里的裸值）——
          //   库里缺字段时表单会回落成 100/建议换算，若拿裸值做基线，老板什么都没改也会被判成"改了"。
          const yr0 = String(m.yield_rate || 100);
          this.setData({
            name: m.name || '',
            brand_spec: m.brand_spec || '',
            purchase_unit: pu,
            priceYuan: m.purchase_price_fen > 0 ? api.fenToYuan(m.purchase_price_fen, 2) : '',
            origCostKey: costKeyOf(m.purchase_price_fen, cf, yr0),
            convert_factor: cf,
            convUnit: eu,
            convQty: eq,
            // 🔴 R896gg：编辑回显 = 完整原始句子（采购单位 + entry_qty + entry_unit），
            //   不是裸的换算后数字 —— 老板要能复核「我当初录的是不是 230 斤」。
            enteredQty: eq,
            enteredUnit: eu,
            convUnitIndex: Math.max(0, units.QTY_UNITS.indexOf(eu)),
            priceLabel: TERMS.card.matPriceOf(pu),
            yield_rate: yr0,
            categoryIndex: ci >= 0 ? ci : 5,
            aliasesYuan,
            remark: m.remark || '',
            std_key: m.std_key || '',
          });
        }
      }
      this.setData({ loading: false });
      this.refreshUnitHint();
    } catch (e) {
      this.setData({ loading: false });
      api.toastError(e);
    }
  },

  onName(e) {
    const v = e.detail.value;
    // M3.20：输入过程中**绝不自动改写 name**，只更新建议 chips；手改名字 ⇒ 清掉 std_key（不再是词库条目）
    this.setData({ name: v, std_key: '', lexiconSuggests: suggestByName(v, 5).map((it) => ({ std_key: it.std_key, std_name: it.std_name })) });
  },
  // M3.20：点 chip 才把标准名填进输入框并记下 std_key（**只建议、绝不自动替换**）
  pickLexicon(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    if (!ds.name) return;
    this.setData({ name: ds.name, std_key: ds.key || '', lexiconSuggests: [] });
  },
  onBrand(e) { this.setData({ brand_spec: e.detail.value }); },
  // 🔴 R896gj（李老师真机反馈「问题依旧」）：输入框改采购单位与 chips 走**同一套**重算逻辑。
  //   上一版只改了 pickUnit（chips），漏了这个高频入口 ⇒ 输入框把「桶」改成「斤」时
  //   只换标签不重算，出现 1斤=25公斤（错 50 倍）。真机已复现。
  onUnit(e) {
    const u = String((e && e.detail && e.detail.value) || '').trim();
    if (!u || u === this.data.purchase_unit) return;
    this.pickUnit({ currentTarget: { dataset: { unit: u } } });
  },
  onPrice(e) { this.setData({ priceYuan: e.detail.value }); this.checkAmounts(); },
  // round152/155：手改右侧的**值** ⇒ 立 `convertTouched`（此后换采购单位也不再被建议值覆盖），
  //   并把「值 × 单位」折算回 `convert_factor`（引擎口径仍是克数）。
  onConvQty(e) {
    const q = e.detail.value;
    // 🔴 R896gg（定稿#2）：**只有手填数字才更新原始留痕**。
    this.setData({
      convQty: q,
      enteredQty: q,                 // 留痕 = 这次手填的数
      enteredUnit: this.data.convUnit,
      convertTouched: true,
      convert_factor: String(units.toBase(q, this.data.convUnit)),
    }, () => this.refreshUnitHint());
  },
  // 🔴 R799（李老师真机反馈，与 R798 成本卡用量同一条规则）：切换算单位 = **数字不变、只换单位**。
  //   现象（改前）：默认「克」，老板输 20 想表达「20 公斤」，切到公斤后被等量换算成 0.02 ——
  //   他要的是 20 公斤，得先把单位调好再输数字，顺序反了就出错，且看不出到底折算成了多少克。
  //   现在：数字保持 20，按新单位重算克数（20 公斤 = 20000 克），并弹一句把这个克数说出来。
  //   ⚠️ 代价：若原本填的是 2000 克、切到公斤，会变成 2000 公斤 = 2000000 克（差 1000 倍）。
  //      所以提示必须把折算后的克数亮出来（＝让老板当场发现不对），这是刻意的可见信号。
  onConvUnit(e) {
    const i = Number(e.detail.value);
    const u = this.data.convUnits[i] || this.data.convUnit;
    const oldU = this.data.convUnit;
    if (u === oldU) return;

    // 🔴 R896gg（定稿#3）：跨量纲（计数↔计量）只提示 + **阻断保存**，不静默落库、不弹窗。
    //   「按物料类型判断，不一律拦件→毫升」——件装液体（油/饮料）是真实场景，
    //   故这里只提示并要求老板显式确认「这料按什么单位用」，由 confirmCrossFamily 处理。
    // 🔴 R896gi：跨族时 factor 全为 1 ⇒ convertQtyText 根本换不动，数字会原样跳过去
    //   （真机：1袋=30克 切「个」⇒ 显示 1袋=30个，其实什么都没算，最危险）。
    //   正解：**切换直接拒绝、单位回退**，不把无意义的数字摆给老板看。
    //   老板如果真要按「个」记，请手填数字 —— 手填是明确的意图，切换不是。
    const cross = units.isCrossFamily(u, oldU);
    if (cross) {
      wx.showToast({ title: TERMS.card.matCrossUnitReject(u), icon: 'none', duration: 3000 });
      return;   // 单位/数字都不动
    }

    // 🔴 R896gg（定稿#1）：切单位 = **换说法，不换物理量**。
    //   接上 R149 就写好的 units.convertQtyText：从底层基准量换算，不是拿显示文本连乘
    //   （连乘会在「克→两→克」反复切时累积误差）。
    //   🔴 定稿#2：**纯切单位绝不更新 enteredQty/enteredUnit** —— 老板的原始留痕保住。
    const kept = String(this.data.convQty || '');   // 切换前的原值（toast 要用，不能用 setData 后的新值）
    const baseQty = units.toBase(kept, oldU);
    const newQty = units.convertQtyText(String(baseQty), units.baseWordOf(oldU), u);
    const cf = String(baseQty);   // convert_factor 恒为基准单位量（定稿 I3）
    this.setData({
      convUnit: u, convUnitIndex: i,
      convQty: newQty,
      convert_factor: cf,
      convertTouched: true,
      // enteredQty / enteredUnit **不动**
    }, () => this.refreshUnitHint());
    // 🔴 R896gj：toast 必须用**切换前**的原值 —— setData 后 this.data.convQty 已是新值，
    //   旧代码打出「已换算：0.025 克 = 0.025 公斤」（旧侧也写成新值）= 提示说谎。
    wx.showToast({
      title: TERMS.card.convUnitSwappedHint(kept, oldU, newQty, u),
      icon: 'none', duration: 2500,
    });
  },

  // 采购单位 chips（round149）：点一下填入 + **自动带出建议换算系数**（斤→500 / 千克→1000 / 克→1）。
  //   ⚠️ 只对建议池里有的单位带出；「箱/桶/件」这类没有通用换算 ⇒ 不动用户已填的值（不许瞎猜）。
  //   带出的是**建议值**，用户随后可在换算系数里手改（仍是原料档案里那个可编辑数字，引擎口径不变）。
  // round152 两处修正（真机实测反馈）：
  //   ① 选完**立即收起** chips —— 14 项常驻会把下方字段顶下去，且收起动作不该让用户再做一遍。
  //   ② 已手改过系数（convertTouched）⇒ **不再覆盖**，与「不许静默改掉老板敲的数」同一条纪律
  //      （对齐 `onManualPriceUnit` 只换标签不反算）。此时 hint 会显示成「1 千克 = 500 克」这种
  //      自相矛盾的口径，反而提醒他该改 —— 这正是我们要的可见信号，不是 bug。
  pickUnit(e) {
    const u = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.unit) || '';
    if (!u) return;
    const sug = units.suggestConvert(u);
    const patch = { purchase_unit: u, unitChipsOpen: false };
    // 🔴 R896bb（李老师真机反馈）：改采购单位时**必须重算换算系数**。
    //   改前逻辑：`if (sug != null && !convertTouched)` —— 只要老板动过一次换算单位，
    //     这里就静默跳过 ⇒ 出现「1 千克 = 500 克」这种自相矛盾的口径（旧注释称它是"刻意的
    //     可见信号"，但真机实测：老板读到的只有"乱"，不会把它当提示）。
    //   现在的做法：只要新单位有建议值就重算，并用 toast **明确告知**（不静默改数）。
    //   为什么不连手填的特殊换算一起保护：改采购单位本身就是重大变更，留着旧系数只会让这张
    //     卡的净料成本悄悄错下去（比"要多改一次"严重得多）。
    // 🔴 R896gi（李老师真机反馈「改采购单位后换算不变」）：**改采购单位 = 买法变了，换算必须重算**。
    //   旧逻辑（R896bb）只在「系统标准值」或「没手改过」时才重算 ⇒
    //   手填过 1桶=25公斤 再改成「斤」，会保留 1斤=25公斤（错 50 倍）—— 真机已复现。
    //   现在：只要有建议值就按新单位重算；无建议值（桶/袋/件）则**清空**，逼老板重填，
    //     绝不留着上一个单位的数字（留着就是静默错账）。
    //   同时更新原始留痕 —— 这是老板重新声明了买法，属于「新的手填」，不是纯切单位。
    let recomputed = false;
    let cleared = false;
    if (sug != null) {
      patch.convert_factor = String(sug);
      patch.convQty = String(sug);
      patch.convUnit = units.baseWordOf(u);
      patch.convUnitIndex = Math.max(0, units.QTY_UNITS.indexOf(patch.convUnit));
      patch.enteredQty = String(sug);
      patch.enteredUnit = patch.convUnit;
      patch.crossFamilyPending = false;
      patch.crossFamilyOk = false;
      recomputed = true;
    } else {
      patch.convQty = '';
      patch.enteredQty = '';
      patch.enteredUnit = '';
      patch.convert_factor = '';
      patch.crossFamilyPending = false;
      patch.crossFamilyOk = false;
      cleared = true;
    }
    this.setData(patch, () => {
      this.refreshUnitHint();
      if (recomputed) {
        wx.showToast({ title: '已按「' + u + '」重算换算：1 ' + u + ' = ' + sug + ' ' + patch.convUnit, icon: 'none', duration: 2500 });
      } else if (cleared) {
        wx.showToast({ title: TERMS.card.matPickUnitCleared(u), icon: 'none', duration: 3000 });
      }
    });
  },
  // round151：▾ 展开/收起建议池。与 pickUnit 分开两件事 —— 点单位是选中，点箭头是收放。
  toggleUnitChips() { this.setData({ unitChipsOpen: !this.data.unitChipsOpen }); },
  // 动态换算说明：1 <采购单位> = <换算系数> <基准单位词>（把口径写在用户眼前，不靠他猜）
  //   round151：基准词由 `units.baseWordOf()` 单源给出（重量→克 / 体积→毫升 / 计数→个）。
  //   页面**不得**自己写「克」—— 那是第二份口径表（守卫 tools/check_unit_family.js 反查）。
  refreshUnitHint() {
    const u = String(this.data.purchase_unit || TERMS.card.matUnitDefault).trim() || TERMS.card.matUnitDefault;
    const f = Number(this.data.convert_factor) || 0;
    const cu = this.data.convUnit || units.baseWordOf(u);
    // 🔴 R794（真机截图为证）：提示里的「结果单位」必须跟着**换算那一栏选的单位**走。
    //   反例：采购单位「件」、换算填「20 斤」⇒ 实际是 10000 **克**（20×500），
    //   旧代码用 baseWordOf(件)=个 去写，页面显示成「1 件 = 10000 个」——老板以为按个算。
    const w = units.baseWordOf(cu);
    // 🔴 R896gi：无建议值的包装单位（桶/袋/件）刚选时会清空换算框 ——
    //   此时**不显示**「1 桶 = 0 克」这种假数字（缺数≠0，本仓红线），改显示「请填写」。
    const noFactor = !(Number(this.data.convert_factor) > 0);
    this.setData({
      // 🔴 R896（三家一致）：标签改问句式「1 件 = 多少克？」—— 老板看不懂「换算系数」四个字，
      //   哪怕控件形态早就人话了。传采购单位 u + 基准词 w，页面不自己拼串。
      convertLabel: TERMS.card.matConvertOf(u, w),
      // 提示说**归一化后**的口径：1 件 = 20000 克（净料口径 · 可手改）—— 老板据此复核
      convertHint: noFactor ? TERMS.card.matConvertNeedFill(u) : TERMS.card.matConvertHintOf(u, f, w),
      convertLeft: TERMS.card.matConvertLeftOf(u),
      priceLabel: TERMS.card.matPriceOf(u),
    });
  },
  // 🔴 R426（队列 #32）：采购单价的金额体检 —— 与 M1 录入页 / M3 成本卡页**同一个** `utils/amountInput`。
  //   为什么原料页最怕读错：单价是**所有**用到它的菜品成本的源头（净料成本 = 单价 ÷ 系数 ÷ 出成率），
  //   而保存走的是 `Number(priceYuan) || 0`（不走 `yuanToFen`）：粘贴「12,000」⇒ `Number` = NaN ⇒
  //   `Math.round(NaN * 100)` = NaN ⇒ 上云的 `purchase_price_fen` 是 null/0，而 0 是合法金额 ⇒
  //   云端校验无从拒 ⇒ 这个原料按 0 元/斤存库，**全店用到它的菜成本一起变 0**，零报错。
  //   🔴 只判定、只暴露，不替老板清洗（`1,5` 可能是 15 也可能是 1.5，猜错比不猜更糟）。
  //   返回读不成的栏数（onSave 据此拦提交）。
  checkAmounts() {
    const n = AmountInput.classifyAmount(this.data.priceYuan).readable ? 0 : 1;
    if (n !== this.data.badAmountCount) this.setData({ badAmountCount: n });
    return n;
  },
  onYield(e) { this.setData({ yield_rate: e.detail.value }); },
  onCategory(e) { this.setData({ categoryIndex: Number(e.detail.value) }); },
  onAliases(e) { this.setData({ aliasesYuan: e.detail.value }); },
  onRemark(e) { this.setData({ remark: e.detail.value }); },

  async onSave() {
    if (!this.data.name.trim()) { wx.showToast({ title: TERMS.card.matName, icon: 'none' }); return; }
    // 🔴 R426（队列 #32）：单价读不成 ⇒ 拦在提交前（横幅只能提醒，0 元/斤照样能存下去 = 全店成本归零）
    if (this.checkAmounts() > 0) {
      wx.showModal({ content: TERMS.ui.amountBadTip, showCancel: false, confirmText: TERMS.buttons.gotIt });
      return;
    }
    // round155：换算系数必须 >0 —— **不再静默兜底**（改前 `|| suggestConvert() || 1` 会把老板
    //   清空的系数悄悄换回 500，正是「不许静默改掉老板敲的数」要禁的行为）。
    const cf = Number(this.data.convert_factor) || 0;
    if (!(cf > 0)) { wx.showToast({ title: TERMS.card.matConvert, icon: 'none' }); return; }
    // 🔴 R896gg（定稿#3）：跨量纲**阻断保存** —— 只 toast 不够，脏值会落库。
    //   不弹窗（两家一致：弹窗会被点成肌肉记忆）；改单位或把单位切回同族即可继续。
    //   ⚠️ 「件装液体」（油/饮料）是真实场景 ⇒ 老板可在提示里选「这个料按毫升用」显式放行，
    //   点放行后本轮存库记 crossFamilyOk=true，不作为默认行为。
    if (this.data.crossFamilyPending && !this.data.crossFamilyOk) {
      wx.showModal({
        title: TERMS.card.matCrossUnitTitle,
        content: TERMS.card.matCrossUnitBody,
        confirmText: TERMS.card.matCrossUnitGo,
        cancelText: TERMS.card.matCrossUnitBack,
        success: (r) => {
          if (r.confirm) {
            this.setData({ crossFamilyOk: true }, () => this.onSave());   // 显式放行后重进
          } else {
            this.setData({ crossFamilyPending: false });
          }
        },
      });
      return;
    }
    // 🔴 R297：出成率**上界**也在这里前置拦（与菜品卡手工行同一入口 `units.yieldRateOf`）。
    //   云端 `saveMaterial/validate.js` 有 (0,100] 校验 ⇒ 不会静默算错；但它的 msg 到不了用户眼前
    //   （R271：`utils/api.js` 把 fail 的 msg 覆盖成通用文案）⇒ 老板只会看到一句"出错了"、
    //   不知道是哪一格。这里前置给**人话**，让他在点保存当场就知道改哪。
    const yr = units.yieldRateOf(this.data.yield_rate);
    if (yr === null) { wx.showToast({ title: TERMS.card.yieldRangeErr, icon: 'none' }); return; }
    // 元 → 分整数（前端换算，禁止字符串/小数元透传）
    const purchasePriceFen = Math.round(Number(((Number(this.data.priceYuan) || 0) * 100).toFixed(10)));
    // aliases：逗号分隔 → JSON 数组字符串（仅检索，不替换原料名）
    const aliases = this.data.aliasesYuan.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
    const material = {
      id: this.data.id,                        // '' = 新增
      name: this.data.name.trim(),
      brand_spec: this.data.brand_spec,
      purchase_unit: String(this.data.purchase_unit || '').trim() || TERMS.card.matUnitDefault,
      // 🔴 R792：把「换算那一栏选的是什么单位」一起存 —— 否则老板填的「克」回来变成「个」
      // 🔴 R795：base_unit 表示「convert_factor 这个数的单位」，必须是**基准词**（斤→克、个→个）。
      //   存成老板选的那个单位（斤）会和 convert_factor（25000 克）对不上 ⇒ 列表显示「1 件 = 25000 斤」。
      base_unit: units.baseWordOf(String(this.data.convUnit || '').trim()),
      // 🔴 R798：原始录入留痕（20 斤），供原料库列表显示、供老板复核是否输错
      // 🔴 R896gg（定稿#2）：存**原始留痕**，不存切单位后那一行显示值。
      //   纯切单位时 entered* 不动 ⇒ 老板下次打开看到的还是他当初填的那一句。
      entry_qty: Number(this.data.enteredQty) || 0,
      entry_unit: String(this.data.enteredUnit || '').trim(),
      purchase_price_fen: purchasePriceFen,
      convert_factor: cf,
      yield_rate: yr,
      is_virtual: false,
      category: this.data.categoryOptions[this.data.categoryIndex].value,
      aliases: JSON.stringify(aliases),
      remark: this.data.remark,
      // M3.20：本料取自词库哪一条（可选，空 = 未取自词库）
      std_key: this.data.std_key,
    };
    if (this.data.saving) return;   // 连击保护
    // ⚠️ 必须在 afterSaved 之前取：afterSaved 会把 isEdit 清成 false（转新建态）
    const wasEdit = this.data.isEdit;
    // 🔴 R406（队列 #19）：保存后的成本三要素键 vs 加载时的基线（origCostKey）。
    //   只有它们变了才提醒 —— 老板只改个别名/备注时不该被弹窗打断。
    const origCostKey = this.data.origCostKey;
    const newCostKey = costKeyOf(purchasePriceFen, cf, yr);
    this.setData({ saving: true });
    try {
      await api.call('saveMaterial', { material, client_request_id: 'mat_' + Date.now() });
      if (wasEdit) {
        // 编辑态：**改完即走**。老板修的是一个具体的原料（改个价、补个别名），不是要连录一批；
        //   停下来反而让他对着一个不该再填的表单发愣。
        // 🔴 R406：但「改的正好是进成本的那三个字段」时，走之前必须把真相说清 ——
        //   成本卡是快照隔离，不点「同步至最新价」它不会跟着变（见云函数头注）。
        //   改前这里只有一句「已保存」，老板会顺手按旧成本去定价 = 静默算错。
        if (newCostKey !== origCostKey) {
          // 兜底 catch：保存**已经成功**，此处任何异常都不许冒到外层
          // （外层 catch 会把它渲染成"保存失败"，那是假话）。
          await this.tellPriceImpact().catch(() => {});
        } else {
          wx.showToast({ title: TERMS.ui.savedDone, icon: 'success' });
          setTimeout(() => wx.navigateBack(), 600);
        }
      } else {
        // round156（新增态）：**不跳走**。改前 `setTimeout(navigateBack, 600)` 每存一个原料就回列表。
        //   原料页尤其需要连续录入：进价表一次要录一批（"一件 20 公斤 195 元"这种整包采买），
        //   来回跳转是最费手的一环。
        this.afterSaved(material.name);
      }
    } catch (e) { this.setData({ saving: false }); api.toastError(e); }
  },

  // 🔴 R406（队列 #19）：改价后如实告知「成本卡不会自己跟着变」，并给一条直达影响面的路。
  //
  //   为什么不能照豆包 O5 的原话（「所有用该原料的菜成本已自动更新」）：
  //     本仓成本卡是**快照隔离** —— 改原料价后旧卡成本不变，只有手动走 `syncCostCard`
  //     才生成新版本（`cloudfunctions/syncCostCard/index.js:4-5`）。
  //     落那句原文 = 承诺一件没发生的事 ⇒ 老板按没变的成本定价，比不提示更贵。
  //
  //   为什么先探一次 `dry_run`：没有菜用到这个原料时不该弹（批量调价会变成一路骚扰）。
  //     `dry_run` 是**只读预览**：零写库、零新版本、不计写限额（同文件 index.js:51-53），探一次无副作用。
  //
  //   fail-soft 的边界（想清楚才敢这么写）：
  //     探数失败 ⇒ 仍弹**不带数量**的通用版。「成本卡不会自己跟着变」这句话与影响数无关、
  //     永远成立 ⇒ 宁可多说一句，也不许让老板误以为已自动更新。
  //     唯一「不弹」的分支是**确实为 0 道菜**（读成功了才算数，读失败不当成 0）。
  async tellPriceImpact() {
    let n = -1;   // -1 = 没读到（不等于 0）
    try {
      const d = await api.call('syncCostCard', {
        material_id: this.data.id,
        dry_run: true,
        client_request_id: 'mimp_' + Date.now(),
      });
      n = (d.affected || []).length;
    } catch (e) { n = -1; }

    if (n === 0) {   // 真的没有菜用到它 ⇒ 不值得打断（此时说"成本卡不会变"是废话）
      wx.showToast({ title: TERMS.ui.savedDone, icon: 'success' });
      setTimeout(() => wx.navigateBack(), 600);
      return;
    }

    const content = n > 0 ? TERMS.card.matImpactAsk(n) : TERMS.card.matImpactAskUnknown;
    const materialId = this.data.id;
    const materialName = String(this.data.name || '').trim();
    wx.showModal({
      title: TERMS.card.matPriceSaved,
      content,
      // ⚠️ 平台硬限制 ≤4 字符（2026-09-26 真机事故 showmodal:fail confirm text length），
      //   由 tools/check_modal_button_len.js 守着。
      confirmText: TERMS.card.matImpactGo,
      cancelText: TERMS.card.matImpactSkip,
      confirmColor: '#1e3a5f',
      success: (r) => {
        if (!r.confirm) { wx.navigateBack(); return; }
        // 用 redirectTo 而非 navigateTo：把编辑页从栈里**换掉**。
        //   这张表单已经存过了，留在栈里只会让"返回"退回到一个不该再填的页面
        //   （与 round156「改完即走」同一条纪律）。
        wx.redirectTo({
          url: '/subpkg/tools/metrics/impact?material_id=' + materialId
            + '&name=' + encodeURIComponent(materialName),
        });
      },
      // modal 起不来也不能把老板困在「已保存但仍显示为编辑中」的表单上
      fail: () => { wx.navigateBack(); },
    });
  },

  // round156：连续录入 —— 保存成功后**留在本页**，清掉这个原料特有的字段，接着录下一个。
  //   🔴 必须清 `id` + `isEdit`：否则第二个原料会被当成「编辑第一个」⇒ **把第一个原料覆盖掉**。
  //      这是数据正确性问题，不是手感问题。
  //   ✅ 刻意保留 `categoryIndex`（同一批原料分类往往相同，连续录入时不用重选）。
  afterSaved(name) {
    this.setData({
      savedName: name || '',
      saving: false,
      // —— 这个原料特有的：清 ——
      name: '',
      brand_spec: '',
      priceYuan: '',
      aliasesYuan: '',
      remark: '',
      lexiconSuggests: [],
      std_key: '',
      // 换算/单位回默认。新原料的采购单位大概率与上一条不同 ⇒ 留着是最容易填错的一格，
      //   宁可让老板重选（单位池 chips 就在手边），也不让他在"上一条的单位"上填下一条的数。
      //   ⚠️ 表达式与 data 初值同源（都取 units/TERMS 单源，页面不写死 500 /「斤」）。
      purchase_unit: TERMS.card.matUnitDefault,
      convert_factor: String(units.suggestConvert(TERMS.card.matUnitDefault) || 1),
      convQty: String(units.suggestConvert(TERMS.card.matUnitDefault) || 1),
      convUnit: units.baseWordOf(TERMS.card.matUnitDefault),
      convUnitIndex: Math.max(0, units.QTY_UNITS.indexOf(units.baseWordOf(TERMS.card.matUnitDefault))),
      convertTouched: false,
      yield_rate: '100',
      unitChipsOpen: false,
      // —— 编辑态 → 新建态（见上 🔴）——
      id: '',
      isEdit: false,
    }, () => this.refreshUnitHint());   // 换算提示/标签依赖采购单位与所选单位 ⇒ 重置后必须重算
    wx.showToast({ title: TERMS.card.savedOk, icon: 'success' });
    wx.pageScrollTo({ scrollTop: 0, duration: 200 });
  },

  // 连续录入的显式出口（横幅上的「返回列表」）
  backToList() { wx.navigateBack(); },
});
