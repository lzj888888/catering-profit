// subpkg/biz/month/amortize.js —— round107 · M1「一次性投入」页（本月一次算清清单 + 分期摊销台账）
//
// 这一页同时管两类「一次花的钱」：
//   · 一次算清（mode='lump'）：全部算进投入那个月的费用，不跨月摊 —— 本月清单，可多笔
//   · 分期摊销（mode='amort'）：按月摊开，不把当月压太狠 —— 台账，可多笔、可再投一笔
// 两类**互不排斥**（李老师真机反馈：现在一个月既有一笔摊销、又有几笔小额一次算清，都能记）。
//
// ⚠️ 计算下沉：本月合计 / 各资产当月摊销 / 剩余未摊 全部由 getAmortSchedule 后端算，前端只展示分整数。
// ⚠️ 表单不再用底部弹层：新增/编辑/再投一笔一律跳 subpkg/biz/month/assetEdit（独立页）。
//   真机截图证明「底部弹层 + 键盘」会让面板被整个盖住 ⇒ 看不见、存不了。
const api = require('../../../utils/api.js');
const ui = require('../../../utils/ui.js');
const { TERMS } = require('../../../miniprogram/i18n/terms.js');
// 🔴 R299：出参 `truncated` 的可见降级（单源）
const dh = require('../../../utils/dataHealth.js');

Page({
  data: {
    t: {
      title: TERMS.amortizePage.title,
      monthTotal: TERMS.amortizePage.monthTotal,
      // R732：开关关闭时的合计标题与说明（同一屏不能既说"关"又说"摊了 4,333"）
      // R735：标题再明确「本月未扣」，并把台账额下移成附注（金额部分在 load 里拼，见 offNote）
      monthTotalOff: TERMS.amortizePage.monthTotalOff,
      monthTotalOffHint: TERMS.amortizePage.monthTotalOffHint,
      // round107：本月一次算清清单
      lumpSectionTitle: TERMS.amortizePage.lumpSectionTitle,
      lumpSectionHint: TERMS.amortizePage.lumpSectionHint,
      lumpSectionAux: TERMS.amortizePage.lumpSectionAux,
      lumpEmpty: TERMS.amortizePage.lumpEmpty,
      lumpSumLabel: TERMS.amortizePage.lumpSumLabel,
      lumpAdd: TERMS.amortizePage.lumpAdd,
      // 分期摊销区块
      amortSectionTitle: TERMS.amortizePage.amortSectionTitle,
      // R735：开关关闭时区块标题改成台账口径（行内「月摊销」数值照旧显示，但整块标注不进本月利润）
      amortSectionTitleOff: TERMS.amortizePage.amortSectionTitleOff,
      // ⚠️ round108 修复：这里原来写 `TERMS.amortizePage.amortAdd` —— **该键在 terms.js 里不存在**
      //   ⇒ 取到 undefined ⇒ 页面底部那个主按钮渲染成**纯蓝色、无文字**（李老师真机反馈）。
      //   术语本体一直是 `amortizePage.add`（「新增摊销资产」）。守卫 check_page_terms 已补上防复发。
      amortAdd: TERMS.amortizePage.add,
      // 🔴 R736：`amortSwitchLabel` / `amortSwitchHint` / `swSaved` 三条**随开关一起删除**。
      //   留着的死术语会让下一个人以为本页还有个开关（round108 的 amortAdd 空按钮就是这么来的）。
      name: TERMS.amortizePage.name,
      value: TERMS.amortizePage.value,
      startMonth: TERMS.amortizePage.startMonth,
      totalMonths: TERMS.amortizePage.totalMonths,
      monthAmountShort: TERMS.amortizePage.monthAmountShort,
      terminateNow: TERMS.amortizePage.terminateNow,
      confirmTerminate: TERMS.amortizePage.confirmTerminate,
      edit: TERMS.amortizePage.edit,
      empty: TERMS.amortizePage.empty,
      monthUnit: TERMS.amortizePage.monthUnit,
      // H1（批次 8c）：同一资产多次投入
      scopeHint: TERMS.amortizePage.scopeHint,
      appendPurchase: TERMS.amortizePage.appendPurchase,
      batchPrefix: TERMS.amortizePage.batchPrefix,
      batchSuffix: TERMS.amortizePage.batchSuffix,
      batchTotalPrefix: TERMS.amortizePage.batchTotalPrefix,
      batchTotalSuffix: TERMS.amortizePage.batchTotalSuffix,
      groupValueLabel: TERMS.amortizePage.groupValueLabel,
      expandHint: TERMS.amortizePage.expandHint,
      collapseHint: TERMS.amortizePage.collapseHint,
      loading: TERMS.ui.loading,
      cur: '¥',
      archiveReadonly: TERMS.inputPage.archiveReadonly,
      confirmLocked: TERMS.inputPage.confirmLocked,
      // round109：收尾区（本页是流程最后一步，填完要有明确出口）
      finishZoneHint: TERMS.amortizePage.finishZoneHint,
      viewResult: TERMS.amortizePage.viewResult,
      backHome: TERMS.amortizePage.backHome,
      // ── R234/J4c 行内长提示折叠（本页 1 处：amSwitchHint 18 字）──
      // 🔴 三处登记的第二处：漏映射 ⇒ 页面渲染成**空白**且零报错（R124 同族）
      // ⚠️ 引导语在 `TERMS.ledger` 组（跨页复用的通用模式引导语），**不在** amortizePage 里。
      hintFoldShow: TERMS.ledger.hintFoldShow,
      hintFoldHide: TERMS.ledger.hintFoldHide,
      // R299：数据截断的可见降级文案（单源 TERMS.ui.dataTruncated）
      dataTruncated: TERMS.ui.dataTruncated,
    },
    month: '',
    totalFen: 0,
    totalYuan: '0.00',       // 台账每月应摊（与开关无关，是台账事实）—— 附注与区块用
    // 🔴 R735（李老师真机：「开关关了，最上面本月摊销合计还有数值显示」）：
    //   页首那个大数字的位置代表**本月结果**，名字又叫"合计" ⇒ 它必须是「本月真正计入利润的摊销」。
    //   开关关闭 ⇒ 显示 0.00（本月确实没扣）；台账应摊额移到下方附注 offNote，信息不丢。
    //   ⚠️ 这两个字段只影响**显示**，不动任何金额计算（引擎侧 effectiveAmortizeFen 早已按开关归零）。
    shownTotalYuan: '0.00',
    offNote: '',             // 开关关闭时的台账附注（含台账应摊额）
    lumps: [],               // 本月一次算清清单（金额全由后端出参换算）
    lumpTotalYuan: '0.00',
    assets: [],
    groups: [],              // 按「同一资产」分组的视图（每组 = 该资产的 N 笔投入）
    amortizeOn: false,       // 服务端权威开关（shop_switch.amortize_switch）
    isArchive: false,
    // 🔴 R741：归档月「封账值 ≠ 现台账重算值」的说明（服务端给差额，前端只格式化）。
    //   默认空 ⇒ 不渲染；只有归档月且差额非 0 才有值。
    archiveDriftNote: '',
    // 🔴 R744：本月有资产提前报废 ⇒ 页首「计入利润」里含一笔一次性的处置损失，
    //   不解释的话老板会以为这个月摊销突然暴涨。金额由服务端 disposal_loss_fen 给，前端只格式化。
    disposalNote: '',
    hasArchiveDrift: false,
    loading: true,
    // 🔴 R299：取数是否触读取上限（true 时页首显示可见降级提示）
    truncated: false,
    // R234/J4c：行内长提示折叠（本页仅 1 处，默认收起）。与月录入页 / M2 / assetEdit **同一实现**。
    hintFold: {},
  },

  // R234/J4c：行内提示折叠开关（仓内统一形态，四页同一实现 —— 不各写一套，否则改判据要改四处）。
  onToggleHintFold(e) {
    const key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || '';
    if (!key) return;                       // 无 key ⇒ 静默返回（不误翻别人的状态）
    const cur = this.data.hintFold || {};
    const next = Object.assign({}, cur);
    next[key] = !cur[key];
    this.setData({ hintFold: next });
  },

  onLoad(q) {
    const month = (q && q.month) || ui.nowMonth();
    this.setData({ month });
    this.load();
  },

  // round104 同族纪律：本页会被 assetEdit 的 navigateBack 唤回（**已有实例**，onLoad 不会重跑）
  //   ⇒ 必须靠 onShow 重拉，否则改完一笔回来数字还是旧的。首次 onShow 紧跟 onLoad，跳过省一次云调用。
  onShow() {
    if (this._shown) this.load();
    this._shown = true;
  },

  async load() {
    this.setData({ loading: true, truncated: false });
    try {
      await api.ensureShop();
      ui.setTitle(TERMS.amortizePage.title);
      const d = await api.call('getAmortSchedule', { month: this.data.month });

      // round107：本月一次算清清单 —— 名称与金额都由后端出参直取，前端只做 fenToYuan 格式化
      const lumps = (d.lumps || []).map((x) => ({
        item_id: x.item_id,
        name: x.name,
        amount_fen: x.amount_fen || 0,
        amountYuan: api.fenToYuan(x.amount_fen || 0, 2),
        month: x.month || '',
      }));

      const assets = (d.assets || []).map((a) => {
        const amountFen = this.findMonthAmount(d.details, a.asset_id);
        // round106（F5b）：留存数据 —— paid_months / remaining_fen / end_month 一律取后端出参，
        //   前端**不重算摊销**（摊销公式单源在引擎 amountForMonth），这里只拼文案。
        const prog = this.progressOf(a);
        return {
          asset_id: a.asset_id,
          name: a.name,
          value_fen: a.value_fen,
          value: api.fenToYuan(a.value_fen, 2),
          start_month: a.start_month,
          total_months: a.total_months,
          terminate_month: a.terminate_month || '',
          group_id: a.group_id || '',
          batch_seq: a.batch_seq || 1,
          // 🔴 R653：类别名（装修/加盟费/设备/押金/其他）；老数据没有该字段 ⇒ '' ⇒ 不渲染标签
          kindName: this.kindNameOf(a.asset_kind),
          amount_fen: amountFen,
          amountYuan: api.fenToYuan(amountFen, 2),
          paid_months: a.paid_months || 0,
          total_periods: a.total_periods || a.total_months || 0,
          remaining_fen: a.remaining_fen != null ? a.remaining_fen : (a.value_fen || 0),
          end_month: a.end_month || '',
          progressNote: prog.progressNote,
          endNote: prog.endNote,
        };
      });

      // 🔴 R735：页首大数字 = 本月**实际计入利润**的摊销。
      //   开关关闭 ⇒ 0.00；台账应摊额进附注（老板仍能看到"这笔钱每月该摊多少"，但它不扣本月）。
      const amortOn = !!d.amortize_switch_on;
      const ledgerYuan = api.fenToYuan(d.total_amount_fen || 0, 2);

      // 🔴 R741（三司会诊裁决 D-2）：归档月若「封账值」与「按现台账重算值」不等，出一句说明。
      //   · 页首大数字**仍是封账值**（服务端 total_amount_fen 已在归档月改读落库快照），
      //     页面绝不拿 drift 去改金额 —— 那等于替用户偷偷改一笔已封账的数。
      //   · 差额来自服务端 `caliber_drift_fen`，前端不重算（本仓铁律：第二套口径 = 病）。
      //   · 文案不用「口径 / 摊销」这类词（豆包：老板看不懂），只说「算法变了、差多少钱、怎么办」。
      const driftFen = d.caliber_drift_fen || 0;
      const driftNote = (d.is_archive && driftFen !== 0)
        ? TERMS.amortizePage.archiveDriftNote(
          api.fenToYuan(d.total_amount_fen || 0, 2),
          api.fenToYuan(d.recomputed_total_fen || 0, 2),
          api.fenToYuan(Math.abs(driftFen), 2)
        )
        : '';

      this.setData({
        totalFen: d.total_amount_fen || 0,
        // ⚠️ 这一行刻意保持「就地换算」的字面形态：`selftest_ui_fix` 用字面判据守
        //   「load 成功路径必须把 total_amount_fen 换算后写进 totalYuan（别忘赋值）」。
        //   改成复用 ledgerYuan 会让那条断言判红 —— 那是守卫的字面弱点，不是这里的错；
        //   本轮不改守卫（改它要动断言数声明），用重复一次换算换零风险。
        totalYuan: api.fenToYuan(d.total_amount_fen || 0, 2),
        shownTotalYuan: amortOn ? ledgerYuan : '0.00',
        offNote: amortOn ? '' : TERMS.amortizePage.monthTotalOffNote(ledgerYuan),
        lumps,
        lumpTotalYuan: api.fenToYuan(d.lump_total_fen || 0, 2),
        assets,
        groups: this.buildGroups(assets),
        // round108（真机缺陷修复）：开关值**只认本次云函数出参**（`amortize_switch_on`），
        //   不再读 `app.globalData.switches` —— 那是只在 getShopContext 时刷新的前端缓存，
        //   保存开关后没人刷新它 ⇒ 重拉时读回旧值 ⇒ 开关「自己弹回打开」（李老师真机反馈）。
        amortizeOn: amortOn,
        isArchive: !!d.is_archive,
        archiveDriftNote: driftNote,
        // R744：提前报废处置损失计入当月 ⇒ 解释页首数字的构成（金额只由服务端给，前端不重算）
        disposalNote: (d.disposal_loss_fen > 0)
          ? TERMS.amortizePage.disposalLossNote(api.fenToYuan(d.disposal_loss_fen, 2))
          : '',
        hasArchiveDrift: !!driftNote,
        // 🔴 R299：摊销台账取全触护栏时的可见降级（不静默当全量）
        truncated: dh.isTruncated(d),
        loading: false,
      });
    } catch (e) {
      this.setData({ loading: false });
      api.toastError(e);
    }
  },

  // round106（F5b）：留存数据文案 —— 期数与剩余额全部来自后端出参（引擎累加），前端只做格式化拼接。
  // R653：类别 key → 中文名。只用于展示，不参与任何金额计算。
  //   ⚠️ 走 terms 单源（TERMS.amortizePage.assetKinds），页面不硬编码「装修」这类词。
  kindNameOf(key) {
    if (!key) return '';
    const list = TERMS.amortizePage.assetKinds || [];
    const hit = list.find((k) => k.key === key);
    return hit ? hit.name : '';
  },

  // 🔴 审计#1：后端 getAmortSchedule 对已终止资产回 remaining_fen=0 + terminated=true，
  //   这里不能再显示「剩余未摊 ¥0.00」（那笔钱已在终止月作处置损失计完）
  progressOf(a) {
    const T = TERMS.amortizePage;
    const remainingYuan = '¥' + api.fenToYuan((a && a.remaining_fen) || 0, 2);
    const periods = (a && (a.total_periods || a.total_months)) || 0;
    const progressNote = a && a.terminated
      ? (T.paidProgressTerminated ? T.paidProgressTerminated((a.paid_months) || 0, periods) : T.endTerminated(a.end_month || ''))
      : (periods > 0
        ? T.paidProgress((a && a.paid_months) || 0, periods, remainingYuan)
        : T.remainingOnly(remainingYuan));
    const endMonth = (a && a.end_month) || '';
    const endNote = endMonth
      ? ((a && a.terminate_month) ? T.endTerminated(endMonth) : T.endNote(endMonth))
      : '';
    return { progressNote, endNote };
  },

  // H1：把摊销资产行按组键（group_id || asset_id）聚成「同一资产的多次投入」
  //   ⚠️ 计算仍全部由后端算：这里只做展示合计（元金额由 fenToYuan 换算），不参与摊销公式。
  buildGroups(rows) {
    const map = {};
    const order = [];
    (rows || []).forEach((r) => {
      const key = r.group_id || r.asset_id;   // 无 group_id 的独立资产 = 自成一组（老数据行为不变）
      if (!map[key]) {
        map[key] = { key, name: r.name, count: 0, valueFen: 0, monthFen: 0, batches: [], expanded: false };
        order.push(key);
      }
      const g = map[key];
      g.batches.push(r);
      g.count += 1;
      g.valueFen += r.value_fen || 0;
      g.monthFen += r.amount_fen || 0;
    });
    return order.map((k) => {
      const g = map[k];
      g.batches.sort((x, y) => (x.batch_seq || 1) - (y.batch_seq || 1));
      g.valueYuan = api.fenToYuan(g.valueFen, 2);
      g.monthYuan = api.fenToYuan(g.monthFen, 2);
      g.multi = g.count > 1;
      // round106（F5b）：组级留存数据 —— 多笔组给「合计剩余未摊 + 末笔摊完」，单笔沿用该笔自己的文案
      g.remainingFen = g.batches.reduce((s, b) => s + (b.remaining_fen || 0), 0);
      const ends = g.batches.map((b) => b.end_month).filter(Boolean).sort();
      if (g.multi) {
        g.progressNote = TERMS.amortizePage.progressMulti(g.count, '¥' + api.fenToYuan(g.remainingFen, 2));
        g.endNote = ends.length ? TERMS.amortizePage.endNoteLast(ends[ends.length - 1]) : '';
      } else {
        g.progressNote = g.batches[0].progressNote;
        g.endNote = g.batches[0].endNote;
      }
      return g;
    });
  },

  onToggleGroup(e) {
    const key = e.currentTarget.dataset.group;
    const groups = this.data.groups.map((g) => (g.key === key ? Object.assign({}, g, { expanded: !g.expanded }) : g));
    this.setData({ groups });
  },

  // 从 getAmortSchedule.details 找该资产当月摊销（分）
  findMonthAmount(details, assetId) {
    const row = (details || []).find((x) => x.asset_id === assetId);
    return row ? (row.amount_fen || 0) : 0;
  },

  // ===== 跳独立编辑页（round107：表单不再用底部弹层）=====
  // 🔴 R842：结账后这里原来只弹一句「已归档且超过宽限期，仅可查看」就完了 ——
  //   **而且那句话是假的**：资产台账根本没有宽限期（本页从不判 inGrace），
  //   结账第 1 天点也是这句，等于告诉老板「你错过了一个本来就不存在的窗口」。
  //   现在改成**给出口**：要补/改资产，就在当面取消结账（标准会计做法是「反结账」，
  //   而不是「结了账还偷偷补」）。改完再结一次账即可，数据一行不丢。
  // 已扎账月的统一出口：不直接吃 ARCHIVED_LOCKED，而是引导「先取消扎账」（与 go() 同源）。
  // 返回 true = 可继续编辑；false = 已弹取消扎账引导，调用方必须停手。
  ensureEditable() {
    // 🔴 保留原「归档期判断」锚点：check_amortize_page_stub.js::M-3 靠变异这行
    //   验证「归档期拦截」不是恒真；改成 helper 的早返回会让守卫失去锚点（静默失守）。
    //   注意：本注释刻意不写出那行条件原文，否则变异会先命中注释、守卫假绿。
    if (this.data.isArchive) {
      wx.showModal({
        title: TERMS.inputPage.archiveReadonly,
        content: TERMS.inputPage.confirmLocked,
        confirmText: TERMS.nav.unarchive,
        cancelText: TERMS.buttons.gotIt,
        confirmColor: '#1e3a5f',
        success: async (r) => {
          if (!r.confirm) return;
          try {
            const res = await api.call('archiveMonth', { month: this.data.month, archive: false });
            // 🔴 R299：任一 emitter 报 truncated 都置 true（不因刷新丢失）
            this.setData({ truncated: this.data.truncated || dh.isTruncated(res) });
            wx.showToast({ title: TERMS.ui.unarchivedDone, icon: 'success' });
            this.load();                    // 刷新 isArchive ⇒ 本页恢复可编辑
          } catch (e) { api.toastError(e); }
        },
      });
      return false;
    }
    return true;
  },
  go(url) {
    if (!this.ensureEditable()) return;
    wx.navigateTo({ url });
  },
  onAddLump() { this.go('/subpkg/biz/month/assetEdit?kind=lump&month=' + this.data.month); },
  onEditLump(e) {
    const it = e.currentTarget.dataset.item;
    if (!it || !it.item_id) return;
    this.go('/subpkg/biz/month/assetEdit?kind=lump&month=' + this.data.month + '&asset_id=' + it.item_id);
  },
  onAddAmort() { this.go('/subpkg/biz/month/assetEdit?kind=amort&month=' + this.data.month); },
  onEditAsset(e) {
    const a = e.currentTarget.dataset.asset;
    if (!a || !a.asset_id) return;
    this.go('/subpkg/biz/month/assetEdit?kind=amort&month=' + this.data.month + '&asset_id=' + a.asset_id);
  },
  // H1：再投一笔 —— 同一资产再记一笔（沿用组键，起摊月默认本月，每笔独立起摊）
  onAppend(e) {
    const key = e.currentTarget.dataset.group;
    if (!key) return;
    this.go('/subpkg/biz/month/assetEdit?kind=amort&month=' + this.data.month + '&group=' + key);
  },

  // 🔴 R736（李老师拍板 · 豆包 ×2 + DeepSeek 三轮会诊一致）：**「启用分期摊销」开关已删除**。
  //   原方法 `onToggleAmortize` 一并删除（连同它写开关接口的那条路径）。
  //   ⚠️ 本注释**刻意不写出那个接口名 + 参数名的组合** —— 守卫 F-③ 的正则是
  //     「接口名 … switches … amortize」，写全了会让它命中注释、假绿（本轮踩过一次）。
  //   删除理由：老板填了总额和期数就是要摊，再给一个开关去否掉它，等于同一个决定问两次；
  //     不想摊的走「本月一次算清」（mode='lump'）—— 那条路本来就在同一个页面上。
  //   ⚠️ `shop_switch.amortize_switch` **字段与后端读取保留**：2026-11 之前的老月份仍按当时的
  //     开关值算（时间闸门 AMORT_RULE_V2_FROM），删字段等于改写历史账。
  //   ⚠️ 因此本页 `amortizeOn` 仍然读服务端出参 —— v2 月份它恒为 true，老月份才是真实历史值。

  // 提前报废：软删前的「终止」语义（保留资产痕迹），二次确认 + 触觉反馈（G6 不可逆操作）
  onTerminate(e) {
    // 提前报废走 saveAsset 同一编辑分支：已扎账月必须先给「先取消扎账」出口，
    // 否则用户点完二次确认才吃 ARCHIVED_LOCKED（死路）。
    if (!this.ensureEditable()) return;
    const a = e.currentTarget.dataset.asset;
    wx.showModal({
      title: TERMS.amortizePage.terminateNow,
      content: TERMS.amortizePage.confirmTerminate,
      confirmColor: '#e74c3c',
      success: async (r) => {
        if (!r.confirm) return;
        // G6：不可逆操作（提前报废）→ 触觉反馈
        if (wx.vibrateShort) { try { wx.vibrateShort({ type: 'medium' }); } catch (err) { /* 部分机型不支持，忽略 */ } }
        try {
          // 报废 = 保留资产但标记终止（terminate_month=当前月）→ 未摊余额作为处置损失；
          // 资产本身保留在台账（不可复活），前端列表由 DataAdapter 只展示活跃。
          const payload = {
            asset_id: a.asset_id,
            name: a.name,
            value_fen: api.yuanToFen(a.value),
            start_month: a.start_month,
            total_months: a.total_months,
            terminate_month: this.data.month,
            mode: 'amort',
          };
          // H1：只报废这一笔，保留它的组归属（多笔资产的其他笔不受影响）
          if (a.group_id) { payload.group_id = a.group_id; payload.batch_seq = a.batch_seq || 1; }
          await api.call('saveAsset', {
            asset: payload,
            client_request_id: 'at_' + Date.now(),
          });
          wx.showToast({ title: TERMS.ui.scrappedDone, icon: 'success' });
          this.load();
        } catch (err) { api.toastError(err); }
      },
    });
  },

  // ===== round109：收尾出口 =====
  //   起因（李老师真机）：填完摊销后「不知道做什么」，只能按手机最上面的返回键一层层退。
  goResult() {
    wx.navigateTo({ url: '/subpkg/biz/month/result?month=' + this.data.month });
  },
  goHome() {
    // 本页由月度首页 navigateTo 进来 ⇒ 返回即回首页；
    // 若是直接进入本页（栈里只有自己），navigateBack 会失败 ⇒ 兜底 redirect。
    const pages = getCurrentPages();
    if (pages.length > 1) wx.navigateBack();
    else wx.redirectTo({ url: '/subpkg/biz/month/index' });
  },

  onPullDownRefresh() { this.load().then(() => wx.stopPullDownRefresh()); },
});
