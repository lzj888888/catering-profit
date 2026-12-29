// tools/check_m3_storage_isolation.js ——【R719】M3 本地存储隔离「横向全量排查」守卫
// 运行：node tools/check_m3_storage_isolation.js      （EXIT 0 = 全绿）
//
// 李老师 2026-11-12：「再跑一轮审计」⇒ 接着 R718 的尾巴做。
//   R718 只抽查了几个本地 key，报告里把 `DRAFT_PREFILL_DRAFT_ONE` / `m3_dish_cats` /
//   `m3_materials_cache_v1` 放进「修复建议」，**没有取证、没有列为缺陷**；
//   且上轮结论属于「自述」，按李老师红线（不采信任何自述，含我方上轮）必须独立重算。
//
// ===== 本轮回答两个问题 =====
//   ① 全仓逐个 storage 调用横向扫一遍，还有多少全局 key 会跨店串？（不是抽样；数量由扫描现场算，不写死）
//   ② R718 的两条红，脱离上轮报告重新真跑一遍，还成立吗？
//
// ===== 五段判据 =====
//   A 全量清单：守卫**自己扫产品源码**（pages/subpkg/utils/miniprogram/cloudfunctions，
//     只跳仓根的 tools/specs/review/evidence 与任意层级的 node_modules；数量现场算、不写死），
//     每个调用逐个提取第一参数；任何不在归类表里的新 key 直接判红
//     ⇒ 以后谁新增一个不带 shop 的全局 key 会被当场抓住，不是「我记得就登记」。
//   B 页面桩真跑：真 require 6 个页面源码，同一份本地 storage 里切店，取证 6 个场景
//     （S1 整批批次 / S2 月草稿 / S3 单菜预填 / S4 分类字典 / S5 原料缓存 / S6 对照组）。
//   C 结构判据：跨页同 key 字符串、常量纯字面量、切店不清理、对照 key 真带 shop、
//     报告必须如实登记每条缺陷。
//   D 反恒真：判据必须能对已知坏样本给出**相反**答案，防「恒真橡皮章」。
//   E 收尾：输出走完、末行汇总（R66/R69/R71 元守卫约束）。
//
// 🔴 R720（李老师 2026-11-12「继续」）：已按 R719 报告 §6 P0 落地修复。
//    utils/shopSwitcher.js 新增单源 shopKey(base)，7 类 key 的 18 个读写点全部按店拼；
//    m3_dish_cats 两页统一「读旧 + 合并去重 + 追加」写入语义（修掉跨页互踩）。
//    ⇒ B 组断言从「缺陷预期存在」**反转**为「修复后必须不串」；
//      真变异回灌相应改成「把 shopKey 改回裸 key / 去掉 shop 维度」，必须转红并点名。
//
// ⚠️ 桩只证逻辑，不证渲染：B 组证明 `setData({materials: 旧店原料})` 真被调用，
//    但「老板眼睛看见了几秒」属画面层（L3 模拟器/真机），不在本守卫射程内。

'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

let pass = 0;
const problems = [];
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('   ✅ ' + name); }
  else { problems.push(name); console.log('   ❌ ' + name + (extra ? '  → ' + extra : '')); }
}

// ============================================================
// A. 全量清单：守卫自己扫源码，不是抄一份清单
// ============================================================
console.log('\n===== A. 全量扫描（守卫自扫产品源码）=====');

const SCAN_DIRS = ['pages', 'subpkg', 'utils', 'miniprogram', 'cloudfunctions'];
// 🔴 R725（2026-11-13）修扫描面盲区：跳过名单原来按**目录名全树匹配**，
//   'tools' 这一条把产品目录 `subpkg/tools/`（算钱沙盘 / 场景矩阵 / 涨价影响页）整棵跳过了 ⇒
//   A-①/A-⑤/A-⑨ 一直在**不完整集合**上盖章：`SB_MATRIX_SEED_V1` 这个全局 key
//   （值里装房租/装修/加盟/面积/工资）从未被登记、也从未被判红。后果是真事故：
//   A 店点「生成矩阵」写入种子 → 切到 B 店进矩阵页，`applySeed(seed, true)` 静默应用
//   A 店的投入算矩阵，界面毫无提示。⇒ 跳过只对**仓根同名目录**生效（用相对路径精确判）。
const SKIP_TOP_REL = new Set(['tools', 'specs', 'review', 'evidence']);
const SKIP_ANY = new Set(['node_modules', 'miniprogram_npm', '__pycache__']);

function jsFiles(roots) {
  const out = [];
  for (const r of roots) {
    const abs = path.join(ROOT, r);
    if (!fs.existsSync(abs)) continue;
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) {
          const rel = path.relative(ROOT, path.join(d, e.name)).replace(/\\/g, '/');
          if (e.name.startsWith('.') || SKIP_ANY.has(e.name) || SKIP_TOP_REL.has(rel)) continue;
          walk(path.join(d, e.name));
        } else if (e.name.endsWith('.js')) out.push(path.join(d, e.name));
      }
    };
    walk(abs);
  }
  if (fs.existsSync(path.join(ROOT, 'app.js'))) out.push(path.join(ROOT, 'app.js'));
  return out;
}

// 提取一行里所有 xxxStorageSync( 的第一个实参（括号感知，能处理 this.fooKey() 内层括号）
function firstArgsOfLine(line) {
  const out = [];
  const needle = 'StorageSync(';
  let from = 0;
  while (true) {
    const i = line.indexOf(needle, from);
    if (i < 0) break;
    const start = i + needle.length;
    let depth = 1, buf = '';
    for (let k = start; k < line.length; k++) {
      const c = line[k];
      if (c === '(') { depth++; buf += c; continue; }
      if (c === ')') { depth--; if (depth === 0) { out.push(buf.trim()); break; } buf += c; continue; }
      if (c === ',' && depth === 1) { out.push(buf.trim()); break; }
      buf += c;
    }
    from = start;
  }
  return out;
}

const STORAGE_RE = /\b(get|set|remove|clear)StorageSync\s*\(/;
const allCalls = [];
for (const f of jsFiles(SCAN_DIRS)) {
  const s = fs.readFileSync(f, 'utf8');
  s.split(/\r?\n/).forEach((line, idx) => {
    if (!STORAGE_RE.test(line)) return;
    for (const a of firstArgsOfLine(line)) allCalls.push({ file: path.relative(ROOT, f).replace(/\\/g, '/'), line: idx + 1, arg: a.replace(/^['"]|['"]$/g, '') });
  });
}
const byTop = {};
for (const c of allCalls) { const t = c.file.split('/')[0]; byTop[t] = (byTop[t] || 0) + 1; }

ok('A-① 全量扫到 ≥40 个 storage 调用（当前 ' + allCalls.length + '），且 pages/subpkg/utils 三处都有',
  allCalls.length >= 40 && ['pages', 'subpkg', 'utils'].every((d) => byTop[d] > 0),
  JSON.stringify(byTop));
// 🔴 R725 反回归：上面那个跳过名单的 bug 一旦被改回去，subpkg/tools 的调用会**静默消失**，
//   而 A-①（≥40）和 A-⑤（无未登记 key）照样全绿 —— 必须有一条断言专门钉住「扫描面覆盖沙盘目录」。
ok('A-①b 🔴 R725 反回归：扫描面必须覆盖 subpkg/tools（曾因跳过名单按目录名全树匹配而整棵漏扫）',
  allCalls.some((c) => c.file.indexOf('subpkg/tools/') === 0)
  && allCalls.filter((c) => c.file.indexOf('subpkg/tools/') === 0).length >= 5,
  'subpkg/tools 命中 ' + allCalls.filter((c) => c.file.indexOf('subpkg/tools/') === 0).length + ' 处');
ok('A-② 扫描面非退化：产品 js 文件数 ≥ 1000（防把目录名写错扫成空集合）',
  jsFiles(SCAN_DIRS).length >= 1000, String(jsFiles(SCAN_DIRS).length));
ok('A-③ 反恒真：只扫 pages 一个目录 ⇒ 调用数明显变少（判据不是恒真）',
  (() => {
    let n = 0;
    for (const f of jsFiles(['pages'])) {
      fs.readFileSync(f, 'utf8').split(/\r?\n/).forEach((l) => { if (STORAGE_RE.test(l)) n++; });
    }
    return n < allCalls.length / 4;
  })(), 'pages 子集未明显小于全集');

// 归类表（单源）：第一参数 → 类别。任何不在表里的新 key 会被 A-⑤ 抓到。
const CLASSES = {
  USER: ['user_avatar', 'user_nickname'],                    // 跟着微信号走，本就该全局
  SHOP_STATE: ['PERSIST_KEY', 'lastPlatformKey()', 'this.inputModeKey()'], // 当前店/偏好，已按 shop
  // R896nzz: takeoutModeKey / takeoutTrackKey 随 gross 模式一并删除（只剩 net 单一口径）
  SCOPED: ['this.dineModeKey()', 'this.takeoutFoldKey()', 'this.missingWarnKey()'],  // shop + month
  // 🔴 R720：7 类全局 key 全部收敛到单源 shopKey（原来是 GLOBAL_DEFECT 类）
  SHOP_KEY: ['ss.shopKey(DRAFT_PREFILL_KEY)', 'ss.shopKey(DI.DRAFT_PREFILL_KEY)',
    'ss.shopKey(MAT_CACHE)', 'ss.shopKey(EDIT_CATS_KEY)', 'ss.shopKey(LIST_CATS_KEY)',
    'ss.shopKey(DI.BATCH_CACHE_KEY)', 'ss.shopKey(DRAFT_KEY + this.data.month)'],
  // 🔴 R725：沙盘（subpkg/tools/）两处全局 key 补进 shop 维度 —— 这两处此前因扫描面盲区
  //   （跳过名单按目录名全树匹配，'tools' 误杀产品目录 subpkg/tools/）长期没被登记也没被判红。
  //   种子: A 店「生成矩阵」写的房租/装修/加盟/面积/工资，B 店进矩阵页会被静默沿用；
  //   草稿: 全局一格 ⇒ A 店草稿被 B 店保存覆盖丢失。
  SHOP_KEY_SANDBOX: ['matrixSeed.seedKey()', 'ss.shopKey(SANDBOX_DRAFT_KEY)'],
  // 🔴 2026-11-24：对账页「非销售耗用」（员工餐/试吃/报损，按月存）。已走单源 shopKey 按店隔离
  //   ⇒ 归 SHOP_KEY 而不是 GLOBAL_DEFECT。两处读/写都登记（loadNonsales 读、onNonsales 写）。
  //   ⚠️ 为什么不并进 shop_monthly_account：那是云函数写入路径，改它要部署；
  //     上线前选"零云函数改动"，代价是换设备会丢（页面已提示重填），第二期再迁。
  SHOP_KEY_MATINV: ['ss.shopKey(\'matinv_\' + month)'],
  // R757 T1：云同步水位线（记录本地已同步到的云端 updatedAt，防把刚填的覆盖成旧的）。按店按月隔离。
  SHOP_KEY_SYNC_AT: ['ss.shopKey(\'consume_sync_at_\' + month)'],
  // R896nt：卡编辑页的「普通/专业」录入模式记忆（按店隔离）。
  //   🔴 为什么不用 `ss.shopKey()`：编辑页从 R566 起就用 `'card_input_mode_' + shopId` 这个键，
  //      改成 shopKey 的 `_shop_` 格式会让**老用户已选的专业模式偏好失效**（升级后回到普通）。
  //      ⇒ 保持原键不变，两处（subpkg/biz/card/edit.js::inputModeKey、index.js::isProMode）**必须同拼法**，
  //      由 tools/check_spec_derive.js R-⑱ 逐字比对防漂移。
  SHOP_KEY_INPUT_MODE: ["card_input_mode_' + shopId"],
  // T1 诊断痕迹：上传失败时留一条原因（便于排查本地有、云端没有）。按店隔离。
  SHOP_KEY_UPLOAD_ERR: ['ss.shopKey(\'consume_upload_err\')'],   // R754 第二期：原料盘点（按店按月，已走单源 shopKey）
  SHOP_KEY_CONSUME: ['ss.shopKey(\'nonsales_\' + month)',
    'ss.shopKey(\'nonsales_\' + this.data.curMonth)'],
  // R723：会话级导出清单（注销时按它删文件）；不是店铺业务数据，故不按 shop 拼。
  // consumeStore.BUCKET_KEY：云存储的 env/bucket 缓存（**与店无关**，同一环境所有店共用）。
  //   为什么必须缓存：getTempFileURL 只认 fileID，而 fileID 要靠 env/bucket 拼。
  // R978：首页首次欢迎卡「本机只显示一次」标记——设备级偏好，与店铺无关，故不按 shop 拼
  //   （切店不该重弹欢迎卡；欢迎卡也不展示任何店铺数据）。
  // R1018：会员状态首屏同步初值的设备级临时缓存（每次 onShow 均拉真云覆盖，不承载店铺业务数据）
  SESSION_SCOPE: ['EXPORTED_FILES_KEY', 'BUCKET_KEY', 'welcome_shown_r978', 'ENT_CACHE', 'mine_entitlement_cache'],
  CLEAR: [''],                                                   // clearStorageSync()
  // R972 示范店退出清理：只遍历删 key 含 `_shop_demo_shop` 的示范店命名空间缓存（真实店 key 不匹配、永不触碰），
  //   由 check_demo_page E6-⑧ 真跑验证「只清 demo 的、真实店 key 仍在」。
  DEMO_SWEEP: ['k'],
};
const ALLOWED = new Set(Object.values(CLASSES).flat());
function normArg(a) { return String(a).trim(); }
const unknown = [...new Set(allCalls.map((c) => normArg(c.arg)).filter((a) => !ALLOWED.has(a)))];

ok('A-④ 归类表覆盖全部扫描结果（每类都有条目、无空类）',
  Object.values(CLASSES).every((v) => v.length > 0) && ALLOWED.size >= 18, 'ALLOWED=' + ALLOWED.size);
ok('A-⑤ 🔴 横向防漏：扫描结果里没有「未登记的新 storage key」',
  unknown.length === 0, '未登记参数: ' + JSON.stringify(unknown));
ok('A-⑥ 🔴 R720：7 类 key 全部收敛到 SHOP_KEY 类，每个形态都真含 shopKey',
  CLASSES.SHOP_KEY.length === 7 && CLASSES.SHOP_KEY.every((k) => k.indexOf('shopKey') >= 0)
  && !Object.prototype.hasOwnProperty.call(CLASSES, 'GLOBAL_DEFECT'),
  String(CLASSES.SHOP_KEY.length));
ok('A-⑦ 对照组：SCOPED 类 3 个 key 的拼法函数体都真含 shopId（不是硬编码）',
  (() => {
    const s = fs.readFileSync(path.join(ROOT, 'subpkg/biz/month/input.js'), 'utf8');
    const names = ['dineModeKey', 'takeoutFoldKey', 'missingWarnKey'];  // R896nzz: 删两个 gross 模式记忆 key
    return names.every((n) => {
      const i = s.indexOf(n + '() {');
      return i > 0 && /shopId/.test(s.slice(i, i + 320));
    });
  })());

// ============================================================
// B. 页面桩：真 require 生产源码，同一份 storage 里切店
// ============================================================
ok('A-⑧ 产品源码里 shopKey 调用只传 1 个实参（第二参仅守卫/单测可用）',
  (() => {
    const src = ['subpkg/biz/card/edit.js', 'subpkg/biz/card/import.js', 'subpkg/biz/card/index.js',
      'subpkg/biz/month/input.js', 'subpkg/biz/month/inventory.js']
      .map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
    return !/ss\.shopKey\([^),]*,/.test(src);
  })());
ok('A-⑨ 🔴 R720：18 个读写点无残留裸 key（每个 StorageSync 都走 shopKey）',
  (() => {
    const re = /StorageSync\s*\(/;
    const names = /(BATCH_CACHE_KEY|DRAFT_PREFILL_KEY|MAT_CACHE|EDIT_CATS_KEY|LIST_CATS_KEY|DRAFT_KEY)/;
    let bare = 0;
    for (const f of ['subpkg/biz/card/edit.js', 'subpkg/biz/card/import.js', 'subpkg/biz/card/index.js',
      'subpkg/biz/month/input.js', 'subpkg/biz/month/inventory.js']) {
      for (const l of fs.readFileSync(path.join(ROOT, f), 'utf8').split(/\r?\n/)) {
        if (re.test(l) && names.test(l) && l.indexOf('shopKey') < 0) bare++;
      }
    }
    return bare === 0;
  })());
// 🔴 R725：A-⑨ 的清单是写死的 5 个文件 ⇒ 沙盘目录天然不在其中。这条改成**从扫描结果反推**
//   （不写死文件名）：subpkg/tools/ 下每一个 storage 调用都必须带 shopKey/seedKey。
//   ⇒ 以后沙盘页再新增一个 storage 调用，不按店拼会当场判红，不需要有人记得来加文件名。
ok('A-⑩ 🔴 R725：沙盘目录（subpkg/tools/）无裸 key —— 每处都按店拼（判据从扫描结果反推，不写死文件名）',
  (() => {
    const sb = allCalls.filter((c) => c.file.indexOf('subpkg/tools/') === 0);
    return sb.length >= 5 && sb.every((c) => /shopKey\(|seedKey\(/.test(c.arg));
  })(),
  allCalls.filter((c) => c.file.indexOf('subpkg/tools/') === 0 && !/shopKey\(|seedKey\(/.test(c.arg))
    .map((c) => c.file + ':' + c.line + '=' + c.arg).join(' | '));

console.log('\n===== B. 页面桩真跑（R720 修复后必须不串）=====');

const DI = require(path.join(ROOT, 'utils/dishImport.js'));
const SS = require(path.join(ROOT, 'utils/shopSwitcher.js'));
const A_SHOP = 'shop_guanyinqiao';
const B_SHOP = 'shop_jiefangbei';
const MONTH = '2026-09';

function makeWx(store, cloudPayload, log) {
  const base = {
    getStorageSync: (k) => { log.push(['get', String(k)]); return store.has(String(k)) ? store.get(String(k)) : ''; },
    setStorageSync: (k, v) => { log.push(['set', String(k)]); store.set(String(k), JSON.parse(JSON.stringify(v === undefined ? '' : v))); },
    removeStorageSync: (k) => { log.push(['rm', String(k)]); store.delete(String(k)); },
    clearStorageSync: () => { log.push(['clear']); store.clear(); },
    showToast() {}, hideToast() {}, showLoading() {}, hideLoading() {},
    showModal(o) { if (o && typeof o.success === 'function') o.success({ confirm: true }); },
    navigateTo(o) { log.push(['nav', o && o.url]); }, redirectTo() {}, reLaunch() {}, navigateBack() {},
    setNavigationBarTitle() {}, stopPullDownRefresh() {}, pageScrollTo() {},
    cloud: { callFunction: (arg) => {
      const name = arg && arg.name; log.push(['cloud', name]);
      return Promise.resolve({ result: { code: 'SUCCESS', data: (cloudPayload && cloudPayload[name]) || {} } });
    } },
  };
  return new Proxy(base, { get(t, k) { return (k in t) ? t[k] : () => {}; } });
}

function loadPage(rel, store, shopId, cloudPayload) {
  const log = [];
  let cfg = null;
  global.Page = (c) => { cfg = c; };
  global.getApp = () => ({ globalData: { shop_id: shopId, shopLoaded: true }, setShopContext() {} });
  global.wx = makeWx(store, cloudPayload, log);
  global.App = global.App || (() => {});
  global.Component = global.Component || (() => {});
  const abs = path.join(ROOT, rel);
  delete require.cache[require.resolve(abs)];
  require(abs);
  const p = Object.assign({}, cfg);
  p.data = JSON.parse(JSON.stringify(cfg.data || {}));
  const setCalls = [];
  p.setData = function (patch) { setCalls.push(patch); for (const k in patch) this.data[k] = patch[k]; };
  p._log = log; p._setCalls = setCalls;
  return p;
}

function draftOf(name, price) {
  const parsed = DI.parseDishLines(name + ' ' + price);
  const arr = Array.isArray(parsed) ? parsed : (parsed && parsed.lines) || [];
  return DI.buildDraftCard(arr[0] || { name: name, priceYuan: Number(price), category: '' });
}
const aCard = (name, cat) => ({ card_code: 'C_' + name, version: 1, name, category: cat, tags: '',
  price_fen: 1200, gross_margin_pct: 62.5, card_type: 1, calc_mode: 'normal', updated_at: 1, combo: null });
const aMat = (n, price) => ({ id: 'm_' + n, name: n, is_virtual: false, net_unit_cost: price,
  purchase_unit: '斤', purchase_price_fen: price * 100, convert_factor: 500, yield_rate: 0.92 });

const d1 = draftOf('A店秘制小面', '12');
const d2 = draftOf('A店红烧牛肉面', '24');

// ---- S1 复核 R718 红①：整批批次跨店 ----
const s1 = new Map();
const A1 = loadPage('subpkg/biz/card/import.js', s1, A_SHOP, {});
A1.data.text = 'A店秘制小面 12\nA店红烧牛肉面 24';
A1.data.rows = [{ name: 'A店秘制小面', draft: d1, saved: false }, { name: 'A店红烧牛肉面', draft: d2, saved: false }];
A1.persistBatch();
const B1 = loadPage('subpkg/biz/card/import.js', s1, B_SHOP, {});
B1.restoreBatch();
const s1Names = (B1.data.rows || []).map((r) => r.name);
ok('B-① 🔴 R720：B 店 restoreBatch() 读不到 A 店批次（两店各占一格）',
  s1Names.length === 0 && B1.data.parsed !== true
  && SS.shopKey(DI.BATCH_CACHE_KEY, A_SHOP) !== SS.shopKey(DI.BATCH_CACHE_KEY, B_SHOP),
  JSON.stringify(s1Names));
ok('B-② S1 连带：B 店界面不再出现「还有 2 道没补完」的续做提示',
  B1.data.parsed !== true && !/没补完/.test(String(B1.data.resumeTip)), String(B1.data.resumeTip));
// 🔴 R721 唱反调复核：原 B-③ 被误标「反恒真」—— isBatchFresh=false 只证明坏缓存
//   结构触发兜底，与 A/B 两店 key 是否隔离无关。真正能给相反答案的是 B-① 的
//   shopKey 退化判据（M1 变异已真跑过），换样本零新增证伪力 ⇒ 这里只改名 + 补缺失的反向腿。
ok('B-③ 前提：坏缓存（缺 draft 骨架）isBatchFresh=false ⇒ 不把过期兜底误读成隔离成功',
  DI.isBatchFresh({ text: 'x', rows: [{ name: 'n' }], ts: Date.now() - 1000 }, Date.now()) === false);
ok('B-③b 反恒真：结构合规的**好样本** isBatchFresh=true（判据不是恒假）',
  DI.isBatchFresh({ text: 'x', rows: [{ name: 'n', draft: {} }], ts: Date.now() - 1000 }, Date.now()) === true);

// ---- S2 复核 R718 红②：月草稿覆盖 ----
const s2 = new Map();
const A2 = loadPage('subpkg/biz/month/input.js', s2, A_SHOP, {});
A2.data.month = MONTH;
A2.data.incomeGroups = [{ subItem: 'A店堂食', amountYuan: '5580', fixed: false, note: '' }];
A2.onHide();
const aDraftKey = SS.shopKey('draft_month_input_' + MONTH, A_SHOP);
const bDraftKey = SS.shopKey('draft_month_input_' + MONTH, B_SHOP);
const aDraft = s2.get(aDraftKey);
const B2 = loadPage('subpkg/biz/month/input.js', s2, B_SHOP, {});
B2.data.month = MONTH;
B2.data.incomeGroups = [{ subItem: 'B店堂食', amountYuan: '2472', fixed: false, note: '' }];
B2.onHide();
const afterB = s2.get(bDraftKey);
const A3 = loadPage('subpkg/biz/month/input.js', s2, A_SHOP, {});
A3.data.month = MONTH;
A3.applyDraftFromStorage();
ok('B-④ 🔴 R720：A/B 两店草稿各占一格，B 店写入不再覆盖 A 店',
  aDraftKey !== bDraftKey && aDraft && aDraft.shop_id === A_SHOP && afterB && afterB.shop_id === B_SHOP
  && JSON.stringify(aDraft.incomeGroups) !== JSON.stringify(afterB.incomeGroups),
  JSON.stringify({ a: aDraftKey, b: bDraftKey }));
ok('B-⑤ 🔴 R720：切回 A 店 applyDraftFromStorage 真能恢复 A 店草稿（不再丢）',
  JSON.stringify(A3.data.incomeGroups || []).indexOf('A店堂食') >= 0
  && JSON.stringify(A3.data.incomeGroups || []).indexOf('B店堂食') < 0,
  JSON.stringify(A3.data.incomeGroups));

// ---- S3 新（R718 只在建议里提、无取证）：单菜预填跨店带菜名与售价 ----
const s3 = new Map();
const A4 = loadPage('subpkg/biz/card/import.js', s3, A_SHOP, {});
A4.data.rows = [{ name: 'A店秘制小面', draft: d1 }];
A4.onGoFill({ currentTarget: { dataset: { idx: 0 } } });
const aOneKey = SS.shopKey(DI.DRAFT_PREFILL_KEY, A_SHOP);
const written = s3.get(aOneKey);
const B4 = loadPage('subpkg/biz/card/edit.js', s3, B_SHOP, {});
B4.loadDraftPrefill();
const pre = B4._draftPrefill;
ok('B-⑥ 🔴 R720：B 店新建卡 loadDraftPrefill() 不再带出 A 店菜名',
  written && written.name === 'A店秘制小面' && !pre,
  JSON.stringify({ wrote: written && written.name, got: pre && pre.name }));
ok('B-⑦ 🔴 R720：A 店预填仍写对售价 12 元，但 B 店拿不到任何售价',
  written && Number(written.priceYuan) === 12 && !pre,
  JSON.stringify({ wrote: written && written.priceYuan, got: pre && pre.priceYuan }));
ok('B-⑧ 反恒真：A 店自己读一次能拿到预填且「读完即删」（一次性语义仍在）',
  s3.has(aOneKey) === true && (() => {
    const A4b = loadPage('subpkg/biz/card/edit.js', s3, A_SHOP, {});
    A4b.loadDraftPrefill();
    return !!A4b._draftPrefill && A4b._draftPrefill.name === 'A店秘制小面' && !s3.has(aOneKey);
  })());

// ---- S4 新：分类字典跨页同 key + 跨店 ----
const s4 = new Map();
let s4loadErr = '';
(async () => {})(); // 占位，真正 async 在下方 collectAsync()
const asyncResults = {};

function collectAsync() {
  return (async () => {
    const A5 = loadPage('subpkg/biz/card/index.js', s4, A_SHOP, {
      getCostCard: { list: [aCard('A店秘制小面', 'A店专属锅底'), aCard('A店凉糕', '凉菜')] },
      getShopContext: { pinned_cards: [] },
    });
    try { await A5.load(); } catch (e) { s4loadErr = String(e.message).slice(0, 120); }
    const catsWritten = s4.get(SS.shopKey('m3_dish_cats', A_SHOP));
    const B5 = loadPage('subpkg/biz/card/edit.js', s4, B_SHOP, {});
    const chips = B5.buildCatChips('');
    asyncResults.S4 = { catsWritten, chips, bSees: Array.isArray(chips) && chips.indexOf('A店专属锅底') >= 0, err: s4loadErr };

    // ---- S5 新：原料缓存跨店首屏 ----
    const s5 = new Map();
    const A6 = loadPage('subpkg/biz/card/edit.js', s5, A_SHOP, {
      getMaterial: { list: [aMat('A店专用花椒', 0.08), aMat('A店菜籽油', 0.012)] }, getCostCard: { list: [] },
    });
    let e5a = '';
    try { await A6.load(); } catch (e) { e5a = String(e.message).slice(0, 120); }
    const matCache = s5.get(SS.shopKey('m3_materials_cache_v1', A_SHOP));
    const B6 = loadPage('subpkg/biz/card/edit.js', s5, B_SHOP, {
      getMaterial: { list: [aMat('B店专用豆瓣', 0.02)] }, getCostCard: { list: [] },
    });
    let e5b = '';
    try { await B6.load(); } catch (e) { e5b = String(e.message).slice(0, 120); }
    const matSets = B6._setCalls.filter((c) => c && Array.isArray(c.materials));
    asyncResults.S5 = {
      aNames: matCache && Array.isArray(matCache.materials) ? matCache.materials.map((m) => m.name) : null,
      bSets: matSets.map((c) => c.materials.map((m) => m.name)),
      errA: e5a, errB: e5b,
    };
  })();
}

// ---- S6 对照组：带 shop 的 key 正确隔离（别误伤） ----
const s6 = new Map();
const A7 = loadPage('subpkg/biz/month/input.js', s6, A_SHOP, {});
A7.data.month = MONTH;
// 🔴 R903：M1 的新手/老手模式已移除（input_mode_ 键连同 saveInputMode/loadInputMode 一起删）
//   ⇒ 这里的对照组从 4 个按 shop 拼的 key 变 **3 个**（dineMode / takeoutFold / missWarn）。
//   ⚠️ 不是"少测一个"就放过：3 个都仍逐项断言 B 店读不到、A 店原样读回，隔离语义不变。
A7.saveDineMode('detail');
A7.saveTakeoutFold(true); A7.markMissingWarned();
const B7 = loadPage('subpkg/biz/month/input.js', s6, B_SHOP, {});
B7.data.month = MONTH;
const bVals = [B7.loadDineMode(), B7.loadTakeoutFold(), B7.missingWarned()];
const A8 = loadPage('subpkg/biz/month/input.js', s6, A_SHOP, {});
A8.data.month = MONTH;
const aBack = [A8.loadDineMode(), A8.loadTakeoutFold(), A8.missingWarned()];
ok('B-⑨ S6 对照组：3 个按 shop 拼的 key，B 店一个都读不到（不误伤）',
  bVals[0] === null && bVals[1] === false && bVals[2] === false,
  JSON.stringify(bVals));
ok('B-⑩ S6 对照：切回 A 店 3 个值原样读回（证明修法现成、不是新设计）',
  JSON.stringify(aBack) === JSON.stringify(['detail', true, true]), JSON.stringify(aBack));

// ============================================================
// C. 结构判据
// ============================================================
console.log('\n===== C. 结构判据与报告登记 =====');
const editSrc = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/edit.js'), 'utf8');
const indexSrc = fs.readFileSync(path.join(ROOT, 'subpkg/biz/card/index.js'), 'utf8');
const dishSrc = fs.readFileSync(path.join(ROOT, 'utils/dishImport.js'), 'utf8');
const switchSrc = fs.readFileSync(path.join(ROOT, 'utils/shopSwitcher.js'), 'utf8');

ok('C-① 🔴 R720：两页仍共用同一个 base（单源），但已靠 shopKey 按店隔离',
  /const\s+EDIT_CATS_KEY\s*=\s*'m3_dish_cats'/.test(editSrc)
  && /const\s+LIST_CATS_KEY\s*=\s*'m3_dish_cats'/.test(indexSrc)
  && (editSrc.match(/ss\.shopKey\(EDIT_CATS_KEY\)/g) || []).length >= 3
  && (indexSrc.match(/ss\.shopKey\(LIST_CATS_KEY\)/g) || []).length >= 2);
ok('C-② 🔴 R720：分类 base 仍是字面量，但**所有读写点**都走 shopKey（不再有裸 base 落盘）',
  /const\s+EDIT_CATS_KEY\s*=\s*'[^']+';/.test(editSrc) && /const\s+LIST_CATS_KEY\s*=\s*'[^']+';/.test(indexSrc)
  && !/getStorageSync\(EDIT_CATS_KEY\)|setStorageSync\(EDIT_CATS_KEY,/.test(editSrc)
  && !/setStorageSync\(LIST_CATS_KEY,/.test(indexSrc));
ok('C-③ 🔴 R720：跨页互踩已修 —— 列表页改「读旧+合并去重+追加」，与编辑页同款语义',
  /const oldCats = wx\.getStorageSync\(ss\.shopKey\(LIST_CATS_KEY\)\)/.test(indexSrc)
  && /merged\.slice\(-40\)/.test(indexSrc)
  && !/setStorageSync\(LIST_CATS_KEY,\s*Array\.from\(catSeen\)/.test(indexSrc)
  && /arr\.slice\(-40\)/.test(editSrc));
ok('C-④ 设计选择：修复靠 key 加维度（不靠清缓存）⇒ switchShop() 仍不清 storage',
  /shopLoaded\s*=\s*false/.test(switchSrc)
  && !/removeStorageSync|clearStorageSync/.test(switchSrc.slice(switchSrc.indexOf('function switchShop'), switchSrc.indexOf('function restoreLastShop'))));
ok('C-⑤ 7 个 base 常量仍是固定字面量（单源 shopKey 只加后缀，防悄悄改名绕过登记）',
  [["const BATCH_CACHE_KEY = 'DISH_IMPORT_BATCH';", dishSrc],
   ["const DRAFT_PREFILL_KEY = 'DISH_IMPORT_DRAFT_ONE';", dishSrc],
   ["const DRAFT_KEY = 'draft_month_input_';", fs.readFileSync(path.join(ROOT, 'subpkg/biz/month/input.js'), 'utf8')],
   ["const MAT_CACHE = 'm3_materials_cache_v1';", editSrc],
   ["const EDIT_CATS_KEY = 'm3_dish_cats';", editSrc],
   ["const LIST_CATS_KEY = 'm3_dish_cats';", indexSrc],
   ["const DRAFT_KEY = 'draft_month_inv_';", fs.readFileSync(path.join(ROOT, 'subpkg/biz/month/inventory.js'), 'utf8')]]
    .every(([lit, src]) => src.indexOf(lit) >= 0));

const REPORT = path.join(ROOT, 'review/AUDIT_M3_R719_本地存储横向审计.md');
const report = fs.existsSync(REPORT) ? fs.readFileSync(REPORT, 'utf8') : '';
const NEED = ['DISH_IMPORT_BATCH', 'DISH_IMPORT_DRAFT_ONE', 'm3_dish_cats', 'm3_materials_cache_v1',
  'draft_month_input_', 'draft_month_inv_', '跨页同 key', 'R720', '已修复'];
ok('C-⑥ 报告在场且如实登记 7 类缺陷 + R720 修复状态（防改完代码忘更新文档）',
  NEED.every((k) => report.indexOf(k) >= 0),
  '缺: ' + NEED.filter((k) => report.indexOf(k) < 0).join(','));
ok('C-⑦ 反恒真：坏报告（删掉缺陷登记）必须被 C-⑥ 判红',
  (() => {
    const bad = report.replace(/DISH_IMPORT_BATCH/g, '___X___');
    return NEED.every((k) => bad.indexOf(k) >= 0) === false;
  })());

// ============================================================
// D. 反恒真
// ============================================================
console.log('\n===== D. 反恒真 =====');
ok('D-① 坏样本：假清单（漏扫 subpkg）会被 A-① 判红',
  jsFiles(['pages', 'utils', 'miniprogram', 'cloudfunctions']).length < jsFiles(SCAN_DIRS).length);
ok('D-② 坏样本：把归类表清空 ⇒ A-⑤ 必红（判据不是恒真）',
  (() => { const empty = new Set(); return allCalls.some((c) => !empty.has(normArg(c.arg))); })());
// R903：对照组由 4 key 变 3 key（M1 input_mode_ 已删）⇒ 下界跟着改成 3，语义不变
//   （要求"每一个都给出与全局 key 相反的结论"，不是"凑够 3 个"）。
ok('D-③ 好样本：3 个按 shop 的 key 全部给出与全局 key 相反的结论（B-⑨ 不是摆设）',
  bVals.filter((v) => v === null || v === false).length === 3);
ok('D-④ 反恒真：无店态 shopKey 落 __NO_SHOP__ 独立格，与任何真实店都不互串',
  SS.shopKey('X', '') !== SS.shopKey('X', A_SHOP)
  && SS.shopKey('X', '').indexOf('__NO_SHOP__') >= 0);

// ============================================================
// 收尾（异步场景先跑完）
// ============================================================
collectAsync().then(() => {
  console.log('\n===== B′. 异步场景（列表页 / 编辑页 load 真跑）=====');
  const S4 = asyncResults.S4 || {}, S5 = asyncResults.S5 || {};
  ok('B-⑪ 🔴 R720：A 店列表页只写进 A 店的 key（含「A店专属锅底」）',
    Array.isArray(S4.catsWritten) && S4.catsWritten.indexOf('A店专属锅底') >= 0,
    JSON.stringify({ cats: S4.catsWritten, err: S4.err }));
  ok('B-⑫ 🔴 R720：B 店编辑页 buildCatChips() 候选里不再出现 A 店专属分类',
    S4.bSees === false, JSON.stringify(S4.chips));
  ok('B-⑬ 🔴 R720：A 店原料缓存只写进 A 店的 key（含两条 A 店原料）',
    Array.isArray(S5.aNames) && S5.aNames.length === 2 && S5.aNames.every((n) => n.indexOf('A店') === 0),
    JSON.stringify({ names: S5.aNames, errA: S5.errA }));
  ok('B-⑭ 🔴 R720：B 店每一次 setData(materials) 都不含 A 店原料（首屏串店消失）',
    Array.isArray(S5.bSets) && S5.bSets.length >= 1
    && S5.bSets.every((arr) => arr.every((n) => n.indexOf('A店') < 0)),
    JSON.stringify(S5.bSets));
  ok('B-⑮ 反恒真：B 店最终确实拿到自己的原料（不是「什么都不显示」的假绿）',
    Array.isArray(S5.bSets) && S5.bSets.some((arr) => arr.indexOf('B店专用豆瓣') >= 0),
    JSON.stringify(S5.bSets));

  // ---- S7（R725）：沙盘 → 场景矩阵 的种子跨店串用 ----
  //   A 店填房租 12000 / 面积 80 → 「生成矩阵」写种子 → 切 B 店进矩阵页 readSeed()。
  //   修前矩阵页读全局 SB_MATRIX_SEED_V1 ⇒ 拿到的就是 A 店这份，且 onLoad 会 applySeed(seed,true)
  //   静默应用 —— 界面看不出异常，老板拿 A 店成本给 B 店做决策。
  let s7Err = null, bSeed = null, aSeed = null;
  try {
    const s7 = new Map();
    const A7 = loadPage('subpkg/tools/sandbox/index.js', s7, A_SHOP, {});
    A7.data.mode = 'single';
    A7.data.rentYuan = '12000';
    A7.data.areaNum = '80';
    A7.goMatrix();
    bSeed = loadPage('subpkg/tools/sandbox/matrix.js', s7, B_SHOP, {}).readSeed();
    aSeed = loadPage('subpkg/tools/sandbox/matrix.js', s7, A_SHOP, {}).readSeed();
  } catch (e) { s7Err = (e && e.message) || String(e); }
  ok('B-⑯ 🔴 R725：B 店 matrix.readSeed() 读不到 A 店的种子（切店不再静默沿用上家店投入）',
    bSeed === null && !s7Err, JSON.stringify({ bSeed, err: s7Err }));
  // 反恒真：若种子路径根本是死的，B-⑯ 也会绿（「永远读不到」）。必须证明 A 店自己读得到。
  // ⚠️ 这两条**必须成对看**，实测（M-1 变异）已证明：只把读侧改回全局 key 时，B-⑯ 仍绿
  //   （写侧已按店，全局那格本来就是空的 ⇒ B 读不到是真话但不是隔离的功劳），是 B-⑰ 转红
  //   才点出「读路径已与写路径分叉」。⇒ 谁删掉 B-⑰，B-⑯ 立刻退化成橡皮章。
  ok('B-⑰ 反恒真：A 店自己读得到同一份种子（房租 12000 / 面积 80）⇒ B-⑯ 不是假绿',
    !!aSeed && Number(aSeed.rent) === 12000 && Number(aSeed.area) === 80, JSON.stringify(aSeed));

  console.log('\n============================================================');
  console.log('===== M3 本地存储隔离守卫（R720 修复后）：' + pass + ' 通过 / ' + problems.length + ' 失败 =====');
  if (problems.length) {
    problems.forEach((p) => console.log('   ❌ ' + p));
    process.exit(1);
  }
  process.exit(0);
}).catch((e) => {
  console.error('FATAL', e && e.stack || e);
  process.exit(2);
});
