// subpkg/biz/material/batch.js —— round204 · 原料批量录入（粘贴 → 解析 → 预览 → 导入）
//
// 为什么有这一页（李老师 2026-10-04 追问「能不能导出空表让客户填，再导入」）：
//   原料库首建要录几十上百种，手机逐条填一条约 40 秒 ⇒ 60 种一小时；而老板手边本来就有
//   采购价目表（电脑 Excel）⇒ 复制过来最快。本页就是这条最短链路。
//   ⚠️ 与 round156 的「连续录入」是**两条并存的路**：连续录入解决零散补 1~3 条，本页解决首建一批。
//
// 形态（对齐既有 `importSalesBill` 的 preview/confirm 两段式，不落库直到用户点头）：
//   粘贴 → 解析（纯函数 `material/materialBatch.js`，可单测）→ 逐行预览（有问题的行标红且默认不选）
//   → 勾选 → 导入（分批并发调 `saveMaterial`，单条失败不影响其它条，最后报成功/失败条数）。
//
// 🔴🔴 为什么不新增云函数做「批量保存」：新增云函数在本仓牵动四处（A15 白名单 / core-10 全集与契约 /
//   隐私收集项 / 幂等契约），成本远高于收益；`saveMaterial` 本身已幂等（client_request_id）
//   ⇒ 前端分批并发调用即可，引擎与服务端**零改动**。
// 🔴 解析出的错误**不静默兜底**：缺单位/缺换算系数一律标红要求老板补，与 edit.js「不许静默改掉老板敲的数」同律。
// ⚠️ 计数族（箱/桶/件…）没有通用换算 ⇒ 解析层直接判「换算系数必填」，绝不替老板猜。

const api = require('../../../utils/api.js');
const units = require('../../../utils/units.js');
const batch = require('./materialBatch.js');
// R896r（三司会诊 S3）：导出投递单源（落盘 + 打开 + 打不开时转发兜底）
const exportFile = require('../../../utils/exportFile.js');
const { TERMS } = require('../../../miniprogram/i18n/terms.js');
// 🔴 R299：出参 `truncated` 的可见降级（单源）
const dh = require('../../../utils/dataHealth.js');

// 并发批次：一次 5 条。太大 ⇒ 云函数并发超限；太小 ⇒ 60 条要等太久
const CONCURRENCY = 5;

// R896：分类枚举 → 中文（预览行回显用）。与 material/index.js 的 CATEGORY_LABELS 同源语义，
//   但这里不能直接 require 页面文件（页面不是模块）⇒ 从 TERMS 取同一份文案。
const CAT_LABEL = {
  meat: TERMS.card.catMeat,
  veg: TERMS.card.catVeg,
  dry: TERMS.card.catDry,
  season: TERMS.card.catSeason,
  pack: TERMS.card.catPack,
  other: TERMS.card.catOther,
};

Page({
  data: {
    t: {
      title: TERMS.card.matBatchTitle,
      guide: TERMS.card.matBatchGuide,
      ph: TERMS.card.matBatchPh,
      cols: TERMS.card.matBatchCols,
      quick: TERMS.card.matBatchQuick,
      headerAuto: TERMS.card.matBatchHeaderAuto,
      pasteTip: TERMS.card.matBatchPasteTip,
      parse: TERMS.card.matBatchParse,
      reparse: TERMS.card.matBatchReparse,
      preview: TERMS.card.matBatchPreview,
      ok: TERMS.card.matBatchOk,
      bad: TERMS.card.matBatchBad,
      selectAll: TERMS.card.matBatchSelectAll,
      unselect: TERMS.card.matBatchUnselect,
      save: TERMS.card.matBatchSave,
      saving: TERMS.card.matBatchSaving,
      empty: TERMS.card.matBatchEmpty,
      none: TERMS.card.matBatchNone,
      needConv: TERMS.card.matBatchNeedConv,
      unnamed: TERMS.card.matBatchUnnamed,
      checked: TERMS.card.matBatchChecked,
      back: TERMS.card.backToList,
      blockTitle: TERMS.card.matBatchBlockTitle,
      blockBody: TERMS.card.matBatchBlockBody,
      allBadBody: TERMS.card.matBatchAllBadBody,
      backTop: TERMS.card.matBatchBackTop,
      // 🔴 R896（三家一致）：分类列 + 本批默认分类 + 一键复制模板
      catLabel: TERMS.card.matBatchCatLabel,
      batchCatLabel: TERMS.card.matBatchDefaultCat,
      catHint: TERMS.card.matBatchCatHint,
      tplCopy: TERMS.card.matBatchTplCopy,
      // R896r（S3）：导出 Excel 模板（WXML 用到即须注册，缺键 = 真机静默空白）
      tplExport: TERMS.card.matBatchTplExport,
      // R896b：WXML 用到即须在 t 里注册（check_page_terms 判据：缺键 = 真机静默空白）
      selectDiff: TERMS.card.matBatchSelectDiff,
      priceNote: TERMS.card.matBatchPriceNote,
      tplCopied: TERMS.card.matBatchTplCopied,
      // 🔴 R1003：两步引导 / 分段预览 / 重复与冲突文案
      quickTitle: TERMS.card.matBatchQuickTitle,
      quick1: TERMS.card.matBatchQuick1,
      quick2: TERMS.card.matBatchQuick2,
      alwaysHint: TERMS.card.matBatchAlwaysHint,
      countHint: TERMS.card.matBatchCountHint,
      moreTitle: TERMS.card.matBatchMoreTitle,
      moreHide: TERMS.card.matBatchMoreHide,
      directTitle: TERMS.card.matBatchDirectTitle,
      reviewTitle: TERMS.card.matBatchReviewTitle,
      conflictTitle: TERMS.card.matBatchConflictTitle,
      sameSpecDiff: TERMS.card.matBatchSameSpecDiff,
      convExplain: TERMS.card.matBatchConvExplain,
      yieldExplain: TERMS.card.matBatchYieldExplain,
      dedupNote: TERMS.card.matBatchDedupNote,
      // 🔴 R1004：只更新价格受限模式
      createMode: TERMS.card.matCreateMode,
      priceMode: TERMS.card.matPriceMode,
      priceLead: TERMS.card.matPriceLead,
      priceSame: TERMS.card.matPriceSame,
      priceNoMatch: TERMS.card.matPriceNoMatch,
      priceSave: TERMS.card.matPriceSave,
      priceSnapshotNote: TERMS.card.matPriceSnapshotNote,
      priceIgnoreFields: TERMS.card.matPriceIgnoreFields,
      priceDbFailed: TERMS.card.matPriceDbFailed,
      // 🔴 R1005：微信聊天 CSV/TXT 直读
      filePick: TERMS.card.matFilePick,
      fileExtHint: TERMS.card.matFileExtHint,
      demoRowHint: TERMS.card.matDemoRowHint,
      cur: '¥',
      // R299：数据截断的可见降级文案（单源 TERMS.ui.dataTruncated）
      dataTruncated: TERMS.ui.dataTruncated,
    },
    text: '',
    // 🔴 R299：出参是否触读取上限（true 时页首显示可见降级提示）
    truncated: false,
    parsed: false,
    parseBtn: TERMS.card.matBatchParse,
    rows: [],
    countText: '',
    checkedCount: 0,
    saveBtn: TERMS.card.matBatchSave,
    saving: false,
    doneText: '',
    priceNote: '',   // R896b：更新了价后的成本卡提示
    failText: '',
    // 🔴 R896：本批默认分类（枚举值，'' = 不设，仅对未写分类列的行生效）
    catOptions: [
      { value: '', label: TERMS.card.matBatchCatNone },
      { value: 'meat', label: TERMS.card.catMeat },
      { value: 'veg', label: TERMS.card.catVeg },
      { value: 'dry', label: TERMS.card.catDry },
      { value: 'season', label: TERMS.card.catSeason },
      { value: 'pack', label: TERMS.card.catPack },
      { value: 'other', label: TERMS.card.catOther },
    ],
    catIndex: 0,
    // 🔴 R705：三种"导不进"的状态分开表达，别让老板自己去猜
    blocked: false,      // 整表拦下（这是销售表，不是原料表）
    blockSample: '',     // 拦下时把我们读到的第一行摆给他看
    allBadTitle: '',     // 表是对的，但一条可导行都没有
    // 🔴 R1003：更多用法折叠 + 预览两段
    moreOpen: false,
    directRows: [],
    reviewRows: [],
    directCount: 0,
    reviewCount: 0,
    dupCount: 0,
    conflictCount: 0,
    dedupNote: '',
    // 🔴 R1004：模式切换（create 批量建档 / priceOnly 只更新价格）
    mode: 'create',
    priceDiffCount: 0,
    fileNote: '',
  },

  onLoad() {
    wx.setNavigationBarTitle({ title: TERMS.card.matBatchTitle });
  },

  onText(e) { this.setData({ text: e.detail.value }); },

  // 🔴 R1003：更多用法折叠（入门两步外露，6 列/分类/导出改价收进来）
  onToggleMore() { this.setData({ moreOpen: !this.data.moreOpen }); },

  // 🔴 R1005：文件文本体检（纯函数口径，可被桩测真跑）—— BOM 剥离 / 乱码整表拦 / 大小与行数上限
  normalizeFileText(raw) {
    const s = String(raw == null ? '' : raw);
    if (s.length > 5 * 1024 * 1024) return { ok: false, msg: TERMS.card.matFileTooBig };
    const clean = s.replace(/^\uFEFF/, '');
    if (clean.split(/\r?\n/).length > 5000) return { ok: false, msg: TERMS.card.matFileTooMany };
    const bad = (clean.match(/\uFFFD/g) || []).length;
    if (bad >= 2 || (bad > 0 && bad / Math.max(1, clean.length) > 0.01)) {
      return { ok: false, msg: TERMS.card.matFileBadUtf8 };
    }
    return { ok: true, text: clean };
  },

  // 收到文件文本 → 体检 → 填进粘贴框并自动解析（复用同一套解析器与预览）
  async onFileText(raw, name) {
    const res = this.normalizeFileText(raw);
    if (!res.ok) {
      this.setData({ fileNote: res.msg, parsed: false, rows: [], directRows: [], reviewRows: [] });
      return false;
    }
    this.setData({ text: res.text, fileNote: name ? TERMS.card.matFileLoaded.replace('{name}', name) : '' });
    await this.onParse();
    return true;
  },

  // 从微信聊天直选 CSV/TXT —— 只放行标准纯文本表，不另写一套列识别逻辑
  onPickFile() {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['csv', 'txt'],
      success: (res) => {
        const f = res && res.tempFiles && res.tempFiles[0];
        if (!f) return;
        wx.getFileSystemManager().readFile({
          filePath: f.path,
          encoding: 'utf8',
          success: (r) => this.onFileText(r.data, f.name),
          fail: () => this.setData({ fileNote: TERMS.card.matFileReadFail }),
        });
      },
      fail: () => {}, // 老板取消选文件，不弹打扰
    });
  },

  // 🔴 R1004：模式切换 —— 只改价是受限模式，清掉上一模式预览，不沿用勾选态
  onMode(e) {
    const mode = e && e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.mode : '';
    if (mode !== 'create' && mode !== 'priceOnly') return;
    if (mode === this.data.mode) return;
    this.setData({
      mode,
      parsed: false,
      rows: [], directRows: [], reviewRows: [],
      directCount: 0, reviewCount: 0, dupCount: 0, conflictCount: 0,
      dedupNote: '', doneText: '', priceNote: '', failText: '', priceDbFailed: '',
      blocked: false, blockSample: '', allBadTitle: '', countText: '',
      checkedCount: 0, priceDiffCount: 0, saveBtn: TERMS.card.matBatchSave,
    });
  },

  // R896：本批默认分类（只对未写分类列的行生效；行级优先）
  onBatchCat(e) {
    const i = Number(e.detail.value);
    if (!Number.isInteger(i) || i < 0 || i >= this.data.catOptions.length) return;
    this.setData({ catIndex: i });
  },

  // R896：一键复制标准空表（含示例行 + 填写规则）。老板最难的是"不知道该怎么排"，
  //   给一张能照着改的表，比十句说明有效（豆包/功夫一致首选）。
  onCopyTemplate() {
    const tpl = TERMS.card.matBatchTemplateText(
      TERMS.card.matBatchDefaultCat, TERMS.card.catMeat, TERMS.card.catVeg);
    wx.setClipboardData({
      data: tpl,
      success: () => wx.showToast({ title: this.data.t.tplCopied, icon: 'none', duration: 3000 }),
    });
  },

  // 🔴 R896r（三司会诊 S3 定案）：**导出 Excel 模板**（带现有原料 + 测试示例 + 填写说明）。
  //   为什么必须有：现状「改价」只能在小程序里一条条点（50 条原料 = 点 50 次）。
  //   导出 → Excel 里改价/加新品 → 粘回这个页面（onParse→onSave）= 批量改价闭环。
  //   设计要点（两家审过）：
  //     · 表 1「原料导入」= 老板**真实原料**（含原料ID，仅供核对/追溯；导入不依赖它，
  //       现有导入靠「名称+规格+单价」指纹匹配，已能正确识别改价/新增/异规格）
  //     · 表 2「填写说明」= 2 条 `测试-` 前缀示例 + 填写规则。**示例放说明页、不混进数据表**
  //       —— 豆包反对「按 `测试-` 前缀跳过」：老板真有一条原料叫「测试-牛肉」会被静默漏导。
  //     · 换算拆三列（每采购单位数量 / 规格单位 / 出成率），不写自然语言单元格，
  //       从格式上杜绝「20公斤」vs「20kg」vs「20斤」的歧义。
  //     · 免费（这是把老板自己的数据还给他；锁住等于数据绑架，也断了批量改价的路）
  async onExportTpl() {
    wx.showLoading({ title: TERMS.exp.exportIng, mask: true });   // 转圈标题必须走 terms（S6 判据）
    try {
      const r = await api.call('getMaterial', {});
      const list = (r && (r.list || (r.data && r.data.list))) || [];
      const HEAD = [
        '原料ID（勿改）', '原料名称', '规格', '采购单位', '单价(元/采购单位)',
        '每采购单位数量', '规格单位', '出成率(%)', '净料成本(元/规格单位)',
      ];
      const rows = list.map((m) => {
        const net = (m.net_unit_cost || 0) / 10000;
        return [
          m.id || m._id || '',
          m.name || '',
          m.brand_spec || '',
          m.purchase_unit || '',
          ((m.purchase_price_fen || 0) / 100).toFixed(2),
          m.convert_factor || '',
          m.base_unit || units.baseWordOf(m.purchase_unit || '斤'),
          m.yield_rate || 100,
          net > 0 ? net.toFixed(6) : '',
        ];
      });
      // 🔴 R1006：系统示范行直接摆在第一张「原料导入」表顶部 —— 小白打开就会填。
      //   用「示范-」前缀 + 默认不勾（解析层标 isDemo），不静默跳过、也绝不混进真实原料库。
      const DEMO_ROWS = [
        ['', '示范-巴沙鱼', '箱装', '件', '195.00', '20', 'kg', '95', ''],
        ['', '示范-小葱', '本地', '斤', '3.50', '500', '克', '80', ''],
        ['', '示范-生抽', '瓶装', '桶', '120.00', '5000', 'ml', '100', ''],
      ];
      const sheets = [{
        name: '原料导入',
        header: HEAD,
        rows: DEMO_ROWS.concat(rows),
      }, {
        name: '填写说明',
        header: ['项目', '怎么填', '说明'],
        rows: [
          ['一行一种货', '进货单 7 种货就填 7 行；同一种买 7 件只填 1 行', '别按件数拆行，也别把 1 件拆成 20 行'],
          ['单价', '只填「买 1 个采购单位花多少钱」', '例：2 箱 760 元 ⇒ 填 380 元/箱；别写「2箱760」'],
          ['换算', '填「1 个采购单位 = 多少规格单位」', '例：1 件 = 20 kg ⇒ 数量填 20、规格单位填 kg；只填数字和单位'],
          ['出成率', '填 95 表示 95%', '⚠️ 别填 0.95（那是 0.95%，会差 100 倍，系统会拦你确认）'],
          ['示范行', '表 1 顶部 3 行「示范-」照着改，或整行删掉', '示范行默认不导入，不会进你的原料库'],
          ['导回方法', '改完保存 → 从微信聊天选表（或全选复制粘回批量录入页）', '小程序：原料 → 批量录入 → 解析 → 导入'],
        ],
      }];
      const d = await api.call('exportData', {
        scope: 'm3_material_tpl',
        format: 'xlsx',
        sheets,
        client_request_id: 'mtpl_' + Date.now(),
      });
      wx.hideLoading();
      // 🔴 R299：导出触读取上限时不能当"全量模板"投递，先把事实透传到页面
      this.setData({ truncated: this.data.truncated || dh.isTruncated(d) });
      exportFile.deliver(d);
    } catch (e) {
      wx.hideLoading();
      api.toastError(e);
    }
  },

  // 🔴 R1004 只更新价格：严格「名称 + 规格 + 采购单位」匹配库内唯一档案。
  //   不新建、不默认勾、不改任何非价字段；提交时由 onSave 补齐 existing 全字段再带 id 更新。
  buildPriceRows(r) {
    const db = this._dbList || [];
    const keyOf = (m) => String(m.name || '').trim() + '|'
      + String(m.brand_spec || '').trim() + '|'
      + String(m.purchase_unit || '').trim();
    const byKey = {};
    for (const m of db) {
      if (!m || m.is_virtual || !String(m.name || '').trim()) continue;
      const k = keyOf(m);
      if (!byKey[k]) byKey[k] = [];
      byKey[k].push(m);
    }
    // 表内同规格两个新价：不自动选一个（防止两次并发更新同一原料、结果看运气）
    const conflictKeys = {};
    const byRowKey = {};
    for (const x of (r.rows || [])) {
      const k = keyOf(x.row || {});
      if (!byRowKey[k]) byRowKey[k] = [];
      byRowKey[k].push(x);
    }
    Object.keys(byRowKey).forEach((k) => {
      const prices = {};
      byRowKey[k].forEach((x) => { prices[String((x.row || {}).purchase_price_fen)] = true; });
      if (Object.keys(prices).length > 1) conflictKeys[k] = true;
    });
    return (r.rows || []).map((x) => {
      const row = x.row || {};
      const k = keyOf(row);
      const hits = byKey[k] || [];
      let kind = 'noMatch', existing = null, oldFen = 0, priceLine = TERMS.card.matPriceNoMatch;
      if (conflictKeys[k]) {
        kind = 'priceConflict';
        priceLine = TERMS.card.matBatchConflictTitle;
      } else if (hits.length > 1) {
        kind = 'ambiguous';
        priceLine = TERMS.card.matPriceAmbiguous.replace('{n}', String(hits.length));
      } else if (hits.length === 1) {
        existing = hits[0];
        oldFen = existing.purchase_price_fen != null ? existing.purchase_price_fen : existing.purchase_price;
        const oldTxt = api.fenToYuan(oldFen, 2);
        const newTxt = api.fenToYuan(row.purchase_price_fen, 2);
        kind = Number(oldFen) === Number(row.purchase_price_fen) ? 'priceSame' : 'priceDiff';
        priceLine = kind === 'priceDiff'
          ? TERMS.card.matPriceDiff.replace('{old}', oldTxt).replace('{new}', newTxt)
          : TERMS.card.matPriceSame;
      }
      return {
        index: x.index,
        ok: !!x.ok,
        errors: (x.errors || []).slice(),
        name: row.name || TERMS.card.matBatchUnnamed,
        priceText: api.fenToYuan(row.purchase_price_fen, 2),
        convLine: TERMS.card.matBatchConvLine(row.purchase_unit, row.entry_qty, row.entry_unit,
          row.convert_factor, row.base_unit),
        priceLine,
        kind,
        targetId: existing ? (existing.id || '') : '',
        existing,
        checked: false,
        material: row,
        src: (x.cells || []).join(' · '),
      };
    });
  },

  async onParse() {
    const text = this.data.text;
    if (!String(text || '').trim()) {
      wx.showToast({ title: TERMS.card.matBatchEmpty, icon: 'none' });
      return;
    }
    const bc = (this.data.catOptions[this.data.catIndex] || {}).value || '';
    const r = batch.parsePaste(text, TERMS.card.matUnitDefault, bc);
    // 每次解析都清掉上一次的拦截/全坏态，否则改对了内容还挂着旧提示
    const reset = {
      parsed: true,
      parseBtn: TERMS.card.matBatchReparse,
      saveBtn: TERMS.card.matBatchSave,
      doneText: '',
      priceNote: '',
      failText: '',
      blocked: false,
      blockSample: '',
      allBadTitle: '',
      directRows: [],
      reviewRows: [],
      directCount: 0,
      reviewCount: 0,
      dupCount: 0,
      conflictCount: 0,
      dedupNote: '',
      priceDbFailed: '',
    };
    // 🔴 R705：整表拦截 —— 老板把菜品销售表当原料表粘了。
    //   为什么不产出行：红行会让他以为「要一条条补单位」，真实原因是**表选错了**，
    //   方向错了他怎么补都补不完（12 条 vs 60 道菜）。
    if (r.blocked === 'sales_table') {
      this.setData(Object.assign({}, reset, {
        rows: [],
        okCount: 0,
        badCount: 0,
        checkedCount: 0,
        countText: '',
        blocked: true,
        blockSample: TERMS.card.matBatchBlockSample(r.sample),
      }));
      return;
    }
    // 🔴 R896（三家一致 D+C）：与**库内已有原料**比对 —— 判 same/diff/dupSpec/new。
    //   为什么要拉一次：老板每月导新价目表时，同名同规格价格变了（跨月涨价）如果照样新建，
    //   库里会出现两条同名同规格不同价的原料，成本卡按 id 取价 ⇒ 同一道菜两个成本、零报错。
    //   ⇒ diff 行**默认不勾选**，让老板显式决定"更新价 / 另建 / 跳过"（不静默改他的档案）。
    //   ⚠️ 读失败不阻断解析（比对是增强信息，不是解析前提）：失败则全部按 new 处理。
    let cls = [];
    this._dbList = [];
    let dbFailed = false;
    try {
      const dm = await api.call('getMaterial', {});
      this._dbList = (dm && dm.list) || [];
      cls = batch.classifyAgainstDb(r.rows, this._dbList);
    } catch (e) { dbFailed = true; this._dbList = []; cls = []; }
    // 🔴 R1004 只更新价格：严格匹配库内唯一档案，不新建、不默认勾；
    //   读库失败也必须给出可见提示（不能静默变成"库里没有"或停在空预览）
    if (this.data.mode === 'priceOnly') {
      const prows = dbFailed ? [] : this.buildPriceRows(r);
      const diffN = prows.filter((x) => x.ok && x.kind === 'priceDiff').length;
      this.setData(Object.assign({}, reset, {
        rows: prows,
        okCount: diffN,
        priceDiffCount: diffN,
        badCount: prows.length - diffN,
        checkedCount: 0,
        directRows: [],
        reviewRows: prows,
        directCount: 0,
        reviewCount: prows.length,
        saveBtn: TERMS.card.matPriceSave,
        priceDbFailed: dbFailed ? TERMS.card.matPriceDbFailed : '',
        countText: TERMS.card.matBatchCountOf(diffN, prows.length - diffN),
      }));
      return;
    }
    const clsByIndex = {};
    for (const c of cls) clsByIndex[c.index] = c;
    // 展示态在 js 里算好 —— WXML 里不得调方法（check_list_ux 判据）
    // 🔴 R896e（三家一致 改动2）：计数族 + 纯数字换算 ⇒ 标黄 + **默认不勾**。
    //   为什么：纯数字无法表达"20 是 20 克还是 20 个"（实测填 20 想表达 20 公斤 ⇒ 错 1000 倍、零报错）。
    //   为什么不判红：会把存量老表（计数族 + 纯数字）全部卡死。折中 = 不拦但默认不勾，老板点了批量按钮才导。
    const PACK_LIKE = ['件', '箱', '桶', '包', '份', '个', '只', '条', '瓶'];
    const rows = r.rows.map((x) => {
      const c = clsByIndex[x.index] || { kind: 'new', targetId: '' };
      // 🔴 R896e：纯数字判据必须由解析层给（`conv_was_plain`）——
      //   改前我在页面里取 `x.cells[3]` 当换算列，实际那是**单价列** ⇒ 所有行都被标黄（自伤）。
      const convPlain = !!x.row.conv_was_plain;
      const puFamily = units.familyOf(x.row.purchase_unit);
      const needsUnit = convPlain && puFamily === 'count' && PACK_LIKE.indexOf(x.row.purchase_unit) >= 0;
      // 🔴 默认勾选规则（三家一致）：
      //   · new（库里没有）⇒ 勾（这是老板最常见意图）
      //   · diff（同名同规格但价格/换算/出成率变了）⇒ **不勾**（必须老板显式确认）
      //   · same（完全相同）⇒ **不勾**（幂等会挡，勾了也是白跑）
      //   · dupSpec（同名不同规格）⇒ 勾（合法两条）
      //   · needsUnit（计数族纯数字，单位不明）⇒ **不勾**（R896e）
      // 🔴 R1006：导出模板顶部的「示范-」行默认不勾（照着改或删掉，不静默跳过）
      const isDemo = String(x.row.name || '').trim().indexOf('示范-') === 0;
      // 🔴 R1007 真实表审计抓到：出成率 0.95 这类警告行此前默认勾上并发出去（净料成本放大 100 倍）。
      //   与 isDirect 同口径：带警告的行一律默认不勾，等老板确认。
      const defaultChecked = x.ok && !needsUnit && !isDemo && !(x.warns && x.warns.length)
        && (c.kind === 'new' || c.kind === 'dupSpec');
      // 回显分两行（豆包/功夫都说一行挤不下 375px）
      const convLine = TERMS.card.matBatchConvLine(
        x.row.purchase_unit, x.row.entry_qty, x.row.entry_unit, x.row.convert_factor, x.row.base_unit);
      // 🔴 R896j：末尾的净料价单位跟着原料基准单位（毫升/个/克），不再写死「元/克」
      const priceLine = TERMS.card.matBatchPriceLine(
        api.fenToYuan(x.row.purchase_price_fen, 2), x.row.purchase_unit,
        x.row.yield_rate, x.row.convert_factor > 0
          ? (((x.row.purchase_price_fen / 100) / x.row.convert_factor) / (x.row.yield_rate / 100 || 1)).toFixed(4)
          : '—',
        x.row.base_unit || units.baseWordOf(x.row.purchase_unit));
      return {
        index: x.index,
        ok: x.ok,
        errors: x.errors.slice(),
        warns: (x.warns || []).slice(),
        warnText: (x.warns || []).join('；'),
        name: x.row.name || TERMS.card.matBatchUnnamed,
        priceText: api.fenToYuan(x.row.purchase_price_fen, 2),
        // 回显两行（R896e 改动6）
        convLine,
        priceLine,
        specText: TERMS.card.matConvertHintOf(
          x.row.purchase_unit,
          x.row.convert_factor,
          units.baseWordOf(x.row.purchase_unit),
        ),
        yieldText: String(x.row.yield_rate),
        // R896：分类回显（枚举 → 中文）。老板必须看得见"这条会归到哪类"。
        catText: CAT_LABEL[x.row.category] || TERMS.card.catOther,
        // R896e：计数族纯数字 ⇒ 标黄说明「按 X 算」。
        //   ⚠️ 只对**合格行**标黄：判红的行已经在报红字，再叠一条黄提示是双重噪音。
        needsUnit: needsUnit && x.ok,
        needsUnitText: (needsUnit && x.ok)
          ? TERMS.card.matBatchNeedUnit(x.row.convert_factor, units.baseWordOf(x.row.purchase_unit))
          : '',
        // R896：本表内同名（多半是粘了两遍）—— 只提示，不删行、不擅自合并
        dupInBatch: !!x.dupInBatch,
        dupText: x.dupInBatch ? TERMS.card.matBatchDupInBatch : '',
        fingerprint: x.fingerprint || '',
        // R896：与库内比对结果
        kind: c.kind,
        targetId: c.targetId || '',
        dbText: (c.kind === 'diff' || c.kind === 'same')
          ? TERMS.card.matBatchDbHas(api.fenToYuan(x.row.purchase_price_fen, 2))
          : '',
        src: (x.cells || []).join(' · '),
        isDemo,
        // 🔴 R1007：diff 行的库内既有档案 —— 提交时以其为底补齐全字段，防 saveMaterial 覆写分类/别名/备注
        existing: c.targetId ? ((this._dbList || []).find((m) => m.id === c.targetId) || null) : null,
        checked: defaultChecked,       // 有问题的行**默认不选**（fail-closed：不把脏数据混进去）
        material: x.row,
      };
    });
    const okCount = rows.filter((x) => x.ok).length;
    const badCount = rows.length - okCount;
    const diffCount = rows.filter((x) => x.kind === 'diff').length;

    // 🔴 R1003 三司终裁：表内完全重复去重 + 同名同规格价格冲突 + 预览两段分流
    //   ① 完全重复（指纹相同）：首条保留默认勾选，其余默认不勾并标「与第 X 行完全相同」
    const seenFp = {};
    let dupCount = 0;
    for (const x of rows) {
      if (!x.ok || !x.fingerprint) continue;
      if (seenFp[x.fingerprint] !== undefined) {
        x.dupOf = seenFp[x.fingerprint];
        x.dupSkipText = TERMS.card.matBatchDupSkip(seenFp[x.fingerprint] + 1);
        x.checked = false;
        dupCount += 1;
      } else {
        seenFp[x.fingerprint] = x.index;
        x.dupOf = 0;
      }
    }
    //   ② 同名同规格不同价：两条都不勾，集中到「需要你看一眼」；同名不同规格只灰字提示
    const specKey = (x) => String(x.material.name || '').trim() + '|'
      + String(x.material.brand_spec || '').trim() + '|'
      + String(x.material.purchase_unit || '').trim();
    const bySpec = {};
    const byName = {};
    for (const x of rows) {
      if (!x.ok) continue;
      const sk = specKey(x);
      if (!bySpec[sk]) bySpec[sk] = [];
      bySpec[sk].push(x);
      const nm = String(x.material.name || '').trim();
      if (!byName[nm]) byName[nm] = [];
      byName[nm].push(x);
    }
    let conflictCount = 0;
    Object.keys(bySpec).forEach((k) => {
      const g = bySpec[k];
      const prices = {};
      g.forEach((x) => { prices[String(x.material.purchase_price_fen)] = true; });
      if (Object.keys(prices).length > 1) {
        const sorted = g.slice().sort((a, b) => a.material.purchase_price_fen - b.material.purchase_price_fen);
        const lo = api.fenToYuan(sorted[0].material.purchase_price_fen, 2);
        const hi = api.fenToYuan(sorted[sorted.length - 1].material.purchase_price_fen, 2);
        g.forEach((x) => {
          x.priceConflict = true;
          x.conflictText = TERMS.card.matBatchConflictBody(x.name, lo, hi);
          x.checked = false;
        });
        conflictCount += g.length;
      }
    });
    Object.keys(byName).forEach((n) => {
      const g = byName[n];
      if (g.length > 1 && new Set(g.map(specKey)).size > 1) {
        g.forEach((x) => { x.sameSpecDiff = true; });
      }
    });
    //   ③ 两段分流：无错、无重复、无冲突、无警告、非 diff/same/needsUnit ⇒ 紧凑「可直接导入」
    const isDirect = (x) => x.ok && !x.isDemo && !x.dupOf && !x.priceConflict && !x.warnText
      && !x.needsUnit && (x.kind === 'new' || x.kind === 'dupSpec');
    const directRows = rows.filter(isDirect);
    const reviewRows = rows.filter((x) => !isDirect(x));
    const checkedCount = rows.filter((x) => x.checked).length;
    // 🔴 R896e：只统计**合格行**里的纯数字行 —— 判红的行已经在报错了，
    //   再算进"按个算"的提示里是双重噪音（全维度桩测抓到：3 行里 1 坏行，needUnitCount 却报了 2）。
    const needUnitCount = rows.filter((x) => x.needsUnit && x.ok).length;
    this.setData(Object.assign({}, reset, {
      rows,
      okCount,
      badCount,
      checkedCount,
      directRows,
      reviewRows,
      directCount: directRows.length,
      reviewCount: reviewRows.length,
      dupCount,
      conflictCount,
      dedupNote: dupCount > 0 ? TERMS.card.matBatchDedupNote : '',
      countText: TERMS.card.matBatchCountOf(okCount, badCount),
      // R896：有 diff 就提示"这些是库里已有的，价格不一样，默认没勾"
      diffCount,
      diffTip: diffCount > 0 ? TERMS.card.matBatchDiffTip(diffCount) : '',
      // 🔴 R896e（改动2）：计数族纯数字 —— 标黄 + 默认不勾 + 一条批量按钮
      needUnitCount,
      needUnitTip: needUnitCount > 0 ? TERMS.card.matBatchNeedUnitTip(needUnitCount) : '',
      needUnitBtn: needUnitCount > 0
        ? TERMS.card.matBatchNeedUnitBtn(needUnitCount, units.baseWordOf('件'))
        : '',
      // R896e（改动3）：表头映射说明
      colMapNote: r.colMapNote || '',
      // 🔴 R705：一条可导行都没有 ⇒ 界面上不再出现「全选/全不选/导入」，
      //   改为一句话说明 + 一个「回顶部改」的按钮。原来那排按钮点下去毫无反应，
      //   李老师的描述是「都点不动」——那不是按钮坏了，是**没有可操作对象**。
      allBadTitle: rows.length > 0 && okCount === 0
        ? TERMS.card.matBatchAllBadTitle(badCount)
        : '',
    }));
  },

  // 行选中切换：有问题的行**不许勾**（勾了也是保存失败，不如当场说清）
  onToggleRow(e) {
    // 🔴 R724：`data-i="{{index}}"` 是 wx:for 的**内置索引，从 0 起**。
    //   改前写成 `Number(dataset.i || -1)` ⇒ 第一行 i=0 被 `||` 当假值吃成 -1 ⇒ rows[-1] 为 undefined
    //   ⇒ 直接 return。表现是「第一行点上去没反应」（李老师反复报过的「点不动」同型）。
    //   这里改成显式判整数，非法输入（undefined/NaN/负数）一律忽略。
    const raw = e && e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.i : undefined;
    const i = Number(raw);
    if (!Number.isInteger(i) || i < 0) return;
    const row = this.data.rows[i];
    // 🔴 R1003：完全重复行 / 同规格价格冲突行不许勾（避免重复建档与自造冲突）
    if (!row || !row.ok || row.dupOf || row.priceConflict) return;
    // 🔴 R1004：只改价模式只允许勾「库内唯一命中且价格有变」的行
    if (this.data.mode === 'priceOnly' && !(row.kind === 'priceDiff' && row.targetId)) return;
    const key = 'rows[' + i + '].checked';
    const checkedCount = this.data.rows.filter((x, k) => (k === i ? !row.checked : x.checked)).length;
    this.setData({ [key]: !row.checked, checkedCount });
  },

  onSelectAll() {
    let n = 0;
    const patch = {};
    this.data.rows.forEach((x, i) => {
      const v = this.data.mode === 'priceOnly'
        ? (x.ok && x.kind === 'priceDiff' && !!x.targetId)
        // 🔴 R1007：带警告的行（如出成率 0.95 会差 100 倍）全选也不勾，必须老板逐条确认
        : (x.ok && !x.isDemo && !x.dupOf && !x.priceConflict && !x.warnText);
      patch['rows[' + i + '].checked'] = v;
      if (v) n += 1;
    });
    patch.checkedCount = n;
    this.setData(patch);
  },

  onUnselect() {
    const patch = {};
    this.data.rows.forEach((x, i) => { patch['rows[' + i + '].checked'] = false; });
    patch.checkedCount = 0;
    this.setData(patch);
  },

  // 🔴 R896e（三家一致 改动2）：一键勾上「计数族 + 纯数字」的行。
  //   语义 = 「我知道这几条按『个』算，照原样导」——**默认不勾这条底线不放**，必须老板主动点。
  //   ⚠️ 不是「强制改成克」：想按重量算的老板要回顶部把原文改成 `24000克`。
  onSelectNeedUnit() {
    let n = 0;
    const patch = {};
    this.data.rows.forEach((x, i) => {
      const next = x.checked || (x.ok && x.needsUnit);
      patch['rows[' + i + '].checked'] = next;
      if (next) n += 1;
    });
    patch.checkedCount = n;
    this.setData(patch);
  },

  // 🔴 R896（三家一致 C）：一键勾上所有「库里已有但价格变了」的行。
  //   为什么需要：老板月初导整张新价目表时，几十条 diff 一条条点太累；
  //   但仍要他**主动点这一下**才更新 —— 默认不勾这条底线不能破（不静默改他的档案）。
  onSelectDiff() {
    let n = 0;
    const patch = {};
    this.data.rows.forEach((x, i) => {
      const canDiff = this.data.mode === 'priceOnly'
        ? (x.ok && x.kind === 'priceDiff' && !!x.targetId)
        : (x.ok && x.kind === 'diff' && !x.priceConflict && !x.dupOf && !x.warnText);
      if (canDiff) { patch['rows[' + i + '].checked'] = true; }
      if (x.checked || canDiff) n += 1;
    });
    patch.checkedCount = n;
    this.setData(patch);
  },

  async onSave() {
    if (this.data.saving) return;
    // 🔴 R1003：导入前按指纹再去重一次 —— 堵住 5 并发下同指纹两行同时过幂等预检的双建风险。
    //   服务端 saveMaterial 是「先查后写 + 事后登记」非原子，前端去重是这一轮的安全底线。
    const priceMode = this.data.mode === 'priceOnly';
    const seenSend = {};
    const targets = this.data.rows.filter((x) => {
      if (!x.checked || !x.ok) return false;
      if (priceMode && !(x.kind === 'priceDiff' && x.targetId)) return false;
      const dedupKey = priceMode
        ? ('p_' + x.targetId + '_' + x.material.purchase_price_fen)
        : (x.fingerprint || '');
      if (dedupKey) {
        if (seenSend[dedupKey]) return false;
        seenSend[dedupKey] = true;
      }
      return true;
    });
    if (targets.length === 0) return;
    this.setData({ saving: true, doneText: '', priceNote: '', failText: '' });
    wx.showLoading({ title: TERMS.card.matBatchSaving, mask: true });
    const stamp = Date.now();
    let okN = 0;
    let actionSeen = false;
    let createdReal = 0, updatedReal = 0, skippedDup = 0;
    const failed = [];
    const okNew = [];
    const okUpd = [];
    for (let i = 0; i < targets.length; i += CONCURRENCY) {
      const group = targets.slice(i, i + CONCURRENCY);
      const tasks = group.map((r) => api.call('saveMaterial', {
        // 🔴 R896（三家一致）：diff 行（库里已有同规格、但价格变了）老板勾了 ⇒ **走更新分支**，
        //   即把库里那条的 id 带上（saveMaterial 带 id = 更新既有档案，不带 = 新建）。
        //   ⚠️ 只有老板勾了才会走到这里；默认不勾 ⇒ 绝不静默改他的档案。
        //   ⚠️ 更新后写库用的是新价，但**成本卡仍是旧快照**（导入完成后另行提示，不自动同步）。
        // 🔴 R1004：只改价必须**补齐既有档案全字段**再带 id 更新 ——
        //   saveMaterial 更新分支会把未传字段覆写为空/0，只传「名称+新价」会清掉规格/单位/换算/分类。
        material: priceMode
          ? Object.assign({}, r.existing, {
            id: r.targetId,
            purchase_price_fen: r.material.purchase_price_fen,
          })
          : ((r.kind === 'diff' && r.targetId)
            // 🔴 R1007 真实导出表回导审计抓到：此前直接用 r.material 覆盖，分类列空时会被默认分类
            //   （other）顶掉库里的 meat，且 aliases/remark 被覆写为空 ⇒ 改个价把分品类核算污染了。
            ? Object.assign({}, r.existing || {}, r.material, {
              id: r.targetId,
              category: (r.existing && r.existing.category) || r.material.category,
              aliases: (r.existing && r.existing.aliases) || r.material.aliases,
              remark: (r.existing && r.existing.remark) || r.material.remark,
            })
            : r.material),
        // 🔴 R896（李老师问「再导一次有没有影响」）：幂等键 = **内容指纹**，不是时间戳。
        //   改前是 'matb_' + Date.now() + '_' + i ⇒ 每次点导入都是新键 ⇒ 同一份表重导
        //   会在库里堆出同名原料（实测 1→2→3 条，成本卡按 id 取价会拿到两个价）。
        //   改成指纹后：同表重导 = 同键 = 幂等命中 = 不重复建档；
        //   同名但规格/价格不同 = 指纹不同 = 仍会新建（那是合法的两条，不替老板合并）。
        // 🔴 R1004：只改价幂等键含「原料 id + 规范化新价（分）」，避免同名不同规格撞键。
        client_request_id: priceMode
          ? ('matb_p_' + r.targetId + '_' + r.material.purchase_price_fen)
          : ('matb_' + (r.fingerprint || (stamp + '_' + r.index))),
      }).then((d) => {
        okN += 1;
        // 🔴 R1005：服务端返回真实动作（created/updated/skipped）⇒ 真回执，不靠前端猜幂等
        const act = d && d.action;
        if (act) {
          actionSeen = true;
          if (act === 'skipped') skippedDup += 1;
          else if (act === 'updated') updatedReal += 1;
          else createdReal += 1;
        }
        // 🔴 R896b：按**实际成功**的条目统计（不是按勾选数）——否则失败 1 条仍报"新增 2 条"，
        //   等于给老板一个假回执（check_material_pages_stub B-⑭ 真跑抓到）。
        if (r.kind === 'diff' || priceMode) okUpd.push(r); else okNew.push(r);
      }).catch(() => { failed.push(r.name); }));
      await Promise.all(tasks);
    }
    wx.hideLoading();
    // 🔴 R896（三家一致）：回执必须分清「新增 / 更新 / 跳过」，不许再出现"导入 0 条成功"。
    //   改前同一份表重导会静默多建一条；现在同键幂等 ⇒ 会返回首次结果 ⇒ 实际没新增，
    //   但界面若只说"成功 N 条"，老板会以为又建了一份。这里按 kind 分开报。
    const nNew = okNew.length;
    const nDiff = okUpd.length;
    const skipped = this.data.rows.filter((r) => r.ok && !r.checked).length;
    this.setData({
      saving: false,
      doneText: actionSeen
        ? TERMS.card.matBatchDoneReal(createdReal, updatedReal, skippedDup, failed.length)
        : (priceMode ? TERMS.card.matPriceDone(nDiff) : TERMS.card.matBatchDoneSplit(nNew, nDiff, skipped)),
      // 🔴 R896b（三家一致）：更新了价就必须说清"成本卡不会自动跟着变"。
      //   本仓成本卡是**快照隔离**（有意的财务设计：3 月成本不能用 4 月价重算），
      //   所以只提示、绝不自动同步 —— 自动改历史成本卡等于篡改已确认的财务数据。
      priceNote: priceMode
        ? TERMS.card.matPriceSnapshotNote
        : (nDiff > 0 ? TERMS.card.matBatchPriceNote : ''),
      failText: failed.length ? TERMS.card.matBatchFailOf(failed.length) + '：' + failed.slice(0, 5).join('、') : '',
    });
  },

  // 🔴 R705：回到顶部改粘贴内容 —— 回答李老师那句「是不是只能按左上角退出去重进」：
  //   **不用退**。粘贴框和预览区是同一页，滚回去改完再点「重新解析」即可。
  //   之前没这条路，是因为页面长、又没任何提示告诉他还能这么干。
  onBackTop() {
    wx.pageScrollTo({ scrollTop: 0, duration: 300 });
  },

  // 导入完回原料库（列表页 `onShow` 会重新拉，新原料立刻可见）
  backToList() { wx.navigateBack(); },
});
