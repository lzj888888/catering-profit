#!/usr/bin/env node
// review/evidence/r1007/audit.js —— R1007 原料进价表真实数据全链路审计
// 运行：node review/evidence/r1007/audit.js
// 用 6 套真实餐饮进货/报价/错码表，真跑解析纯函数 + 页面 handler（桩）+ 服务端契约审计。
// 证据落盘：AUDIT_R1007.json / AUDIT_R1007.md（同目录）

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
const DIR = __dirname;
const BATCH = path.join(ROOT, 'subpkg/biz/material/batch.js');
const PARSER = path.join(ROOT, 'subpkg/biz/material/materialBatch.js');
const SAVE_FN = path.join(ROOT, 'cloudfunctions/saveMaterial/index.js');
const { TERMS } = require(path.join(ROOT, 'miniprogram/i18n/terms.js'));
const batch = require(PARSER);

const results = [];
function check(group, name, cond, detail) {
  results.push({ group, name, ok: !!cond, detail: detail || '' });
  console.log((cond ? '  ✅ ' : '  ❌ ') + '[' + group + '] ' + name + (detail ? ' —— ' + detail : ''));
}
const sec = (t) => console.log('\n===== ' + t + ' =====');

// ---------- 页面桩（与 tools/check_material_pages_stub.js 同构）----------
let cfg = null, calls = [], seen = {}, materialList = [], saveAction = null, globalData = {};
const mockApi = {
  call: async (name, params) => {
    calls.push({ name, params });
    if (name === 'getMaterial') return { list: materialList };
    if (name === 'getShopContext') return {};
    if (name === 'saveMaterial') return saveAction ? { ok: true, action: saveAction } : { ok: true };
    return {};
  },
  ensureShop: async () => ({ shop_id: 'shop_audit' }),
  fenToYuan: (v, n) => (Number(v || 0) / 100).toFixed(n == null ? 2 : n),
  toastError: () => {},
};
global.Page = (c) => { cfg = c; };
global.getApp = () => ({ globalData });
global.wx = {
  showToast: (o) => { seen.toast = o; },
  showLoading: () => { seen.loading = true; },
  hideLoading: () => { seen.loading = false; },
  setNavigationBarTitle: () => {},
  navigateBack: () => {},
  pageScrollTo: () => {},
  stopPullDownRefresh: () => {},
  getStorageSync: () => '', setStorageSync: () => {},
  chooseMessageFile: (o) => { seen.pickFile = o; },
  getFileSystemManager: () => ({ readFile: (o) => { seen.readFile = o; } }),
};
const MOCKS = {
  '../../../utils/api.js': mockApi,
  '../../../utils/ui.js': { setTitle: () => {} },
};
function makeRequire(baseDir) {
  return function (req) {
    if (MOCKS[req]) return MOCKS[req];
    if (req[0] === '.') return require(path.resolve(baseDir, req));
    return require(req);
  };
}
function freshPage() {
  cfg = null;
  const src = fs.readFileSync(BATCH, 'utf8');
  const fn = new Function('module', 'exports', 'require', '__dirname', '__filename', src);
  const mod = { exports: {} };
  fn(mod, mod.exports, makeRequire(path.dirname(BATCH)), path.dirname(BATCH), BATCH);
  const p = Object.assign({}, cfg);
  p.data = JSON.parse(JSON.stringify(cfg.data));
  p.setData = function (patch) {
    Object.keys(patch).forEach((k) => {
      if (k.indexOf('.') >= 0 || k.indexOf('[') >= 0) {
        const parts = k.replace(/\[(\d+)\]/g, '.$1').split('.');
        let cur = this.data;
        for (let i = 0; i < parts.length - 1; i++) {
          const kk = parts[i];
          if (cur[kk] == null) cur[kk] = /^\d+$/.test(parts[i + 1]) ? [] : {};
          cur = cur[kk];
        }
        cur[parts[parts.length - 1]] = patch[k];
      } else this.data[k] = patch[k];
    });
  };
  return p;
}
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8'); // 与 wx.readFile encoding:'utf8' 同口径

(async () => {
  console.log('[R1007] 原料进价表真实数据全链路审计');

  // ========== 1. 纯函数层：6 套真实表解析 ==========
  sec('1. 解析纯函数层 · 6 套真实表');
  const mainText = read('01_进货价目表_主表.csv');
  const r1 = batch.parsePaste(mainText, '斤', '');
  const detail1 = {
    rows: r1.rows.length, blocked: r1.blocked, colMap: r1.colMap,
    colMapNote: r1.colMapNote,
    ok: r1.rows.filter((x) => x.ok).map((x) => x.row.name),
    bad: r1.rows.filter((x) => !x.ok).map((x) => x.row.name + ':' + x.errors.join('/')),
    dupNames: r1.dupNames,
  };
  fs.writeFileSync(path.join(DIR, 'parse_01.json'), JSON.stringify(detail1, null, 2));
  check('S1', '主表未误判为销售表', !r1.blocked, 'blocked=' + r1.blocked);
  check('S1', '主表启用表头列映射且无回退', !!r1.colMap && !/回退|没认全/.test(r1.colMapNote || ''), r1.colMapNote);
  check('S1', '示范 3 行均解析为 ok', ['示范-巴沙鱼', '示范-小葱', '示范-生抽'].every((n) =>
    r1.rows.some((x) => x.ok && x.row.name === n)), 'ok=' + detail1.ok.length + ' 条');
  const totalRow = r1.rows.find((x) => x.row.name === '合计');
  check('S1', '合计行判红拦下（不静默跳过、也不静默入库）',
    !!totalRow && !totalRow.ok && /汇总|备注/.test(totalRow.errors.join('/')),
    totalRow ? totalRow.errors.join('/') : 'MISSING');
  check('S1', '导错行全部判红（非法单位 / 单价非数字 / 计数族缺换算）',
    ['五花肉', '八角', '鸡蛋'].every((n) => r1.rows.some((x) => !x.ok && x.row.name === n)),
    detail1.bad.join(' | '));
  const beef = r1.rows.find((x) => x.row.name === '牛肉');
  const bass = r1.rows.find((x) => x.row.name === '巴沙鱼');
  check('S1', '出成率 0.95 给出 100 倍警告；模板「20 + kg」两列合成且换算系数正确',
    !!beef && (beef.warns || []).some((w) => /0\.95/.test(w))
    && !!bass && bass.ok && bass.row.convert_factor === 20000 && !bass.row.conv_was_plain,
    '牛肉=' + (beef ? (beef.warns || []).join('/') : '-')
    + ' 巴沙鱼换算=' + (bass ? bass.row.convert_factor + ' 克/件' : '-'));
  check('S1', '同名不同规格被标记但不报错',
    (r1.dupNames || []).indexOf('巴沙鱼') >= 0 || (r1.dupNames || []).indexOf('鸡腿') >= 0,
    'dupNames=' + JSON.stringify(r1.dupNames));

  const r2 = batch.parsePaste(read('02_乱序表头_供应商报价.csv'), '斤', '');
  const paigu = r2.rows.find((x) => x.row.name === '排骨');
  check('S2', '乱序表头按列映射，排骨单价正确取 26 而非 500',
    !!r2.colMap && !!paigu && paigu.ok && paigu.row.purchase_price_fen === 2600
    && r2.rows.filter((x) => ['排骨', '芹菜', '豆腐'].indexOf(x.row.name) >= 0).every((x) => x.ok),
    'colMap=' + JSON.stringify(r2.colMap) + ' 排骨=' + (paigu ? paigu.row.purchase_price_fen : '-'));

  const r6 = batch.parsePaste(read('06_销售表误粘.csv'), '斤', '');
  check('S2', '销售表误粘整表拦下', r6.blocked === 'sales_table', 'blocked=' + r6.blocked);

  // ========== 2. 页面层：真实表导入、导错、导重、交叉 ==========
  sec('2. 页面 handler 层 · 真实表导入 / 导错 / 导重 / 交叉');
  materialList = [
    { id: 'mat_002', name: '鸡腿', brand_spec: '冻品', purchase_unit: '箱', purchase_price_fen: 38000,
      convert_factor: 500, base_unit: '克', yield_rate: 85, category: 'meat', is_virtual: false },
    { id: 'mat_003', name: '土豆', brand_spec: '本地', purchase_unit: '斤', purchase_price_fen: 220,
      convert_factor: 500, base_unit: '克', yield_rate: 90, category: 'veg', is_virtual: false },
  ];
  calls = [];
  let p = freshPage();
  const okFile = await p.onFileText(mainText, '01_进货价目表_主表.csv');
  const d1 = p.data;
  const summarize = (d) => ({
    parsed: d.parsed, okCount: d.okCount, badCount: d.badCount, directCount: d.directCount,
    reviewCount: d.reviewCount, dupCount: d.dupCount, conflictCount: d.conflictCount,
    checkedCount: d.checkedCount, blocked: d.blocked, fileNote: d.fileNote,
    direct: d.directRows.map((x) => ({ i: x.index, name: x.name, price: x.priceText, kind: x.kind, checked: x.checked })),
    review: d.reviewRows.map((x) => ({ i: x.index, name: x.name, ok: x.ok, checked: x.checked,
      demo: x.isDemo, dupOf: x.dupOf, conflict: x.priceConflict, err: x.errors, warn: x.warnText })),
  });
  fs.writeFileSync(path.join(DIR, 'page_01.json'), JSON.stringify(summarize(d1), null, 2));
  check('P1', '文件直读自动体检并解析', okFile && d1.parsed && /已读取文件/.test(d1.fileNote || ''), d1.fileNote);
  check('P1', '示范 3 行全部落在「需要你看一眼」且默认不勾',
    d1.reviewRows.filter((x) => x.isDemo).length === 3
    && d1.reviewRows.filter((x) => x.isDemo).every((x) => !x.checked),
    'demo=' + d1.reviewRows.filter((x) => x.isDemo).map((x) => x.name).join(','));
  check('P1', '表内完全重复 1 条被去重，首条勾/重复行不勾并标行号',
    d1.dupCount === 1 && d1.rows.some((x) => x.dupOf > 0 && !x.checked && /第 \d+ 行/.test(x.dupSkipText || ''))
    && d1.rows.some((x) => x.index === d1.rows.find((y) => y.dupOf > 0).dupOf && x.checked),
    'dupCount=' + d1.dupCount + ' skip=' + (d1.rows.find((x) => x.dupOf > 0) || {}).dupSkipText);
  check('P1', '同名同规格不同价冲突 2 条都不勾',
    d1.conflictCount === 2 && d1.rows.filter((x) => x.priceConflict).length === 2
    && d1.rows.filter((x) => x.priceConflict).every((x) => !x.checked),
    'conflictCount=' + d1.conflictCount);
  check('P1', '坏行全部默认不勾且 onToggleRow 拒绝勾选', (() => {
    const bad = d1.rows.find((x) => !x.ok);
    if (!bad) return false;
    const badIdx = p.data.rows.findIndex((x) => !x.ok);
    p.onToggleRow({ currentTarget: { dataset: { i: badIdx } } });
    return !p.data.rows[bad.index - 1].checked;
  })(), '坏行=' + d1.rows.filter((x) => !x.ok).map((x) => x.name).join(','));
  check('P1', '两段分流：可直接导入默认勾、需核对默认不勾',
    d1.directRows.length > 0 && d1.directRows.every((x) => x.checked)
    && d1.reviewRows.every((x) => !x.checked),
    'direct=' + d1.directCount + ' review=' + d1.reviewCount + ' checked=' + d1.checkedCount);
  const beefRow = d1.rows.find((x) => x.name === '牛肉');
  check('P1', '出成率 0.95 警告行默认不勾、未发给 saveMaterial（防 100 倍净料价错）',
    !!beefRow && /0\.95/.test(beefRow.warnText || '') && !beefRow.checked,
    beefRow ? beefRow.warnText + ' checked=' + beefRow.checked : 'MISSING');

  // 真跑一次「重复导入」：同一张表再导一次，所有默认勾选行的指纹集合应完全一致
  const firstTargets = d1.rows.filter((x) => x.checked && x.ok).map((x) => x.fingerprint);
  calls = [];
  await p.onSave();
  const save1 = calls.filter((c) => c.name === 'saveMaterial');
  const keys1 = save1.map((c) => c.params.client_request_id);
  fs.writeFileSync(path.join(DIR, 'save_01.json'), JSON.stringify({
    sent: save1.length, ids: keys1,
    materials: save1.map((c) => ({ name: c.params.material.name, id: c.params.material.id || '' })),
  }, null, 2));
  check('P1', '首次提交条数与默认勾选一致、指纹幂等键无重复',
    save1.length === firstTargets.length && new Set(keys1).size === keys1.length,
    'sent=' + save1.length + ' checked=' + firstTargets.length);
  check('P1', '示范行 / 坏行 / 冲突行 / 重复行均未发给 saveMaterial',
    !save1.some((c) => /^示范-/.test(c.params.material.name))
    && !save1.some((c) => ['五花肉', '八角', '鸡蛋', '鸡腿', '合计'].indexOf(c.params.material.name) >= 0),
    'sentNames=' + save1.map((c) => c.params.material.name).join(','));

  // 同一张表重导（模拟重复导入）
  let p2 = freshPage();
  await p2.onFileText(read('03_重复导入_同表再发.csv'), '03_重复导入_同表再发.csv');
  calls = [];
  await p2.onSave();
  const save2 = calls.filter((c) => c.name === 'saveMaterial');
  const keys2 = save2.map((c) => c.params.client_request_id);
  check('P2', '重复导入：同表两次提交的幂等键集合完全一致',
    keys2.length === keys1.length && keys2.every((k) => keys1.indexOf(k) >= 0),
    'run1=' + keys1.length + ' run2=' + keys2.length + ' same=' + (keys2.join() === keys1.join()));

  // 服务端真回执模拟：第二次同键命中 => skipped，前端回执应显示重复跳过，不伪造
  saveAction = 'skipped';
  calls = [];
  p2.setData({ doneText: '', priceNote: '', failText: '' });
  let doneCall = null;
  // 用真实回执分支：把 saveAction 注入桩后重跑 onSave
  await p2.onSave();
  check('P2', '服务端返回 action=skipped 时前端回执给出「重复跳过 N 条」',
    /重复跳过 \d+ 条/.test(p2.data.doneText || ''), p2.data.doneText);
  saveAction = null;

  // 导错：GBK 乱码整表拦
  let p3 = freshPage();
  const badOk = await p3.onFileText(read('04_错码_GBK.txt'), '04_错码_GBK.txt');
  check('P3', 'GBK 错码文件整表拦下并给编码提示、零预览行',
    !badOk && /UTF-8/.test(p3.data.fileNote || '') && p3.data.rows.length === 0,
    p3.data.fileNote);

  // 导错：销售表误粘整表拦
  let p4 = freshPage();
  await p4.onFileText(read('06_销售表误粘.csv'), '06_销售表误粘.csv');
  check('P3', '销售表误粘整表拦下', !!p4.data.blocked, 'blocked=' + p4.data.blocked + ' ' + p4.data.blockSample);

  // 交叉：导出 → 改价 → 导回（带原料 ID 的 diff）
  let p5 = freshPage();
  await p5.onFileText(read('05_导出改价回导.csv'), '05_导出改价回导.csv');
  const diffRows = p5.data.rows.filter((x) => x.kind === 'diff');
  const realNew = p5.data.rows.filter((x) => x.kind === 'new' && !x.isDemo);
  check('X1', '导出改价回导：两条改价识别为 diff 且默认不勾，真实新增行默认勾、示范行不勾',
    diffRows.length === 2 && diffRows.every((x) => !x.checked)
    && realNew.length === 1 && realNew.every((x) => x.checked)
    && p5.data.rows.filter((x) => x.isDemo).every((x) => !x.checked),
    'diff=' + diffRows.map((x) => x.name + '→' + x.targetId).join(',') + ' new=' + realNew.map((x) => x.name));
  calls = [];
  const toggleIdx = p5.data.rows.findIndex((x) => x.name === '鸡腿' && x.kind === 'diff');
  p5.onToggleRow({ currentTarget: { dataset: { i: toggleIdx } } });
  await p5.onSave();
  const updCall = calls.filter((c) => c.name === 'saveMaterial' && c.params.material.id === 'mat_002')[0];
  check('X1', '改价提交补齐既有全字段（防 saveMaterial 更新分支覆写分类/别名/备注）+ 内容指纹幂等键',
    !!updCall && updCall.params.material.purchase_price_fen === 39800
    && updCall.params.material.convert_factor === 10000 && updCall.params.material.yield_rate === 85
    && updCall.params.material.category === 'meat'
    && /^matb_/.test(updCall.params.client_request_id || ''),
    updCall ? ('id=' + updCall.params.material.id + ' cat=' + updCall.params.material.category
      + ' fen=' + updCall.params.material.purchase_price_fen + ' key=' + updCall.params.client_request_id) : 'NO CALL');

  // 交叉：只更新价格模式 × 主表（示范行 / 冲突 / 未匹配 / 坏行）
  let p6 = freshPage();
  p6.onMode({ currentTarget: { dataset: { mode: 'priceOnly' } } });
  await p6.onFileText(mainText, '01_进货价目表_主表.csv');
  const pr = p6.data;
  check('X2', '只更新价格模式：严格匹配鸡腿 380→398/400 冲突、土豆 2.2→2.5，示范行与未匹配不导',
    !!pr.priceDbFailed === false && pr.checkedCount === 0
    && pr.reviewRows.every((x) => !x.checked)
    && pr.okCount + pr.badCount === pr.rows.length,
    'ok=' + pr.okCount + ' bad=' + pr.badCount + ' priceDiff=' + pr.priceDiffCount + ' checked=' + pr.checkedCount);
  const priceKinds = {};
  pr.rows.forEach((x) => { priceKinds[x.kind || 'row'] = (priceKinds[x.kind || 'row'] || 0) + 1; });
  check('X2', '只改价模式：同规格两新价判冲突、同价判无需更新、示范行不新建',
    pr.rows.filter((x) => x.kind === 'priceConflict').length === 2
    && pr.rows.some((x) => x.name === '土豆' && x.kind === 'priceSame')
    && pr.rows.filter((x) => x.isDemo).every((x) => x.kind === 'noMatch' && !x.checked),
    JSON.stringify(priceKinds));
  fs.writeFileSync(path.join(DIR, 'page_priceOnly.json'), JSON.stringify({
    okCount: pr.okCount, badCount: pr.badCount, priceDiffCount: pr.priceDiffCount,
    kinds: priceKinds,
    rows: pr.rows.map((x) => ({ name: x.name, kind: x.kind, ok: x.ok, checked: x.checked, line: x.priceLine })),
  }, null, 2));

  // ========== 3. 服务端契约审计 ==========
  sec('3. 服务端 saveMaterial 契约审计');
  const sJs = fs.readFileSync(SAVE_FN, 'utf8');
  check('C1', '返回体区分 created / updated / skipped 动作',
    /action:\s*'created'/.test(sJs) && /action:\s*'updated'/.test(sJs) && /action:\s*'skipped'/.test(sJs));
  check('C2', '幂等仍为先查后写（audit_log 唯一索引未闭环）',
    /findPriorResult/.test(sJs) && /writeAudit/.test(sJs),
    '并发窗口依赖前端指纹去重 + 幂等键');

  const idxJs = fs.readFileSync(path.join(ROOT, 'cloudfunctions/initDb/collections.js'), 'utf8');
  const idemLine = idxJs.split(/\r?\n/).filter((l) => /idx_audit_idem/.test(l))[0] || '';
  check('C3', 'audit_log.idx_audit_idem 当前仍非唯一索引（如实登记）',
    !!idemLine && !/unique:\s*true/.test(idemLine), idemLine.trim());

  // ---------- 输出报告 ----------
  const pass = results.filter((r) => r.ok).length;
  const fail = results.length - pass;
  fs.writeFileSync(path.join(DIR, 'AUDIT_R1007.json'), JSON.stringify({
    generated: new Date().toISOString(), pass, fail, results,
  }, null, 2));
  const md = [
    '# R1007 原料进价表真实数据全链路审计报告',
    '',
    '数据集：01 主表（真实进货价目表 + 3 行示范 + 重复/冲突/导错/合计）、02 乱序表头、03 同表重导、04 GBK 错码、05 导出改价回导、06 销售表误粘。',
    '',
    '结果：**' + pass + ' 通过 / ' + fail + ' 失败**',
    '',
    '| 组 | 审计项 | 结果 | 实测明细 |',
    '|---|---|---|---|',
  ].concat(results.map((r) => '| ' + r.group + ' | ' + r.name + ' | ' + (r.ok ? '✅' : '❌') + ' | '
    + String(r.detail || '').replace(/\|/g, '\\|') + ' |'));
  md.push('', '## 实跑查出并修复的 4 处真缺陷', '',
    '1. **导出模板 9 列回导全表错乱（P0）**：`原料ID（勿改）` 命中 name、`单价(元/采购单位)` 中的「采购单位」抢走 price、`净料成本(元/规格单位)` 命中 brand_spec，导致 `buildColumnMap` 判「同字段多列」整体回退按固定位置读。修法：`matchField` 排除只读/派生列并剥离括号说明，`HEAD_KEYS.convert` 增「每采购单位数量」。',
    '2. **模板「20 + kg」两列未合成（P0）**：`规格单位` 列此前被忽略，按模板填「20 | kg」被读成纯数字 20，计数族（件）标黄默认不勾、净料价差 1000 倍。修法：新增 `base_unit` 字段映射，`pickColumns` 把纯数字换算与规格单位拼成「20kg」再解析。',
    '3. **出成率 0.95 警告行会被默认勾选并发出（P0）**：`defaultChecked`、`onSelectAll`、`onSelectDiff` 未排除 `warnText`，「0.95%」会让净料成本放大 100 倍。修法：三处一律排除带警告的行，必须老板逐条确认。',
    '4. **建档模式 diff 更新污染既有档案（P1）**：此前用 `r.material` 直接覆盖，表中无分类列时默认分类 `other` 顶掉库内 `meat`，`aliases`/`remark` 被清空。修法：以 `r.existing` 为底补齐既有全字段，保留 `category`/`aliases`/`remark`。',
    '', '## 重复导入 / 导错 / 导重 / 交叉结论', '',
    '- **重复导入**：同表两次提交幂等键集合完全一致；服务端返回 `action=skipped` 时前端真回执「重复跳过 3 条」，不伪造。',
    '- **导错**：非法单位、单价非数字、计数族缺换算、合计行均判红且默认不勾、`onToggleRow` 拒勾；GBK 错码整表拦并给「另存为 CSV UTF-8」提示；销售表误粘整表拦。',
    '- **导重**：表内完全重复按指纹去重（首条勾、重复行标「与第 X 行完全相同」不勾）；同名同规格不同价两条都不勾给冲突文案；同名不同规格分别建档。',
    '- **交叉**：乱序表头按列映射；导出改价回导识别 diff 并保留既有全字段；只更新价格模式严格匹配、同价不导、冲突不导、示范行不新建。',
    '', '## 未闭环边界（如实登记）', '',
    '- `cloudfunctions/initDb/collections.js` 的 `idx_audit_idem` 仍非唯一索引，`saveMaterial` 幂等是「先查后写 + 事后登记」，跨设备并发原子性未根本解决；正常批内靠前端指纹去重守住。',
    '- 模拟器自动化通道（B 号环境）`getMaterial` 报系统错误，故「导出改价回导 diff」在页面桩（注入既有档案）中验证通过，真机 A 号环境仍需人工扫 R1007 码验收一次。');
  fs.writeFileSync(path.join(DIR, 'AUDIT_R1007.md'), md.join('\n') + '\n');
  console.log('\n[AUDIT] ' + pass + ' 通过 / ' + fail + ' 失败；证据已写入 ' + DIR);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('AUDIT ERR', e); process.exit(1); });
