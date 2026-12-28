#!/usr/bin/env node
// tools/check_material_pages_stub.js —— R1-4（台账 P1）原料两页行为守卫
//
// 为什么需要它：`subpkg/biz/material/batch`（批量录入）与 `.../pick`（选原料）
//   此前只有**静态形状守卫**（check_material_batch.js 判的是「有没有这个按钮 / 有没有调纯函数」），
//   **没有一处真跑页面代码**。形状对不等于分支到得了：
//     · batch 的「整表拦截 / 全坏态 / 脏行默认不勾 / 重解析清旧提示」四个分支，
//       静态判据只能看到字符串在不在，看不到走没走到；
//     · batch 的 onSave 分批并发 + 单条失败不拖累其它 + 幂等键每组唯一，
//       这三件事只有真跑才验得出来；
//     · pick 的置顶顺序（严格按老板点选先后）+ 置顶项不在分类组重复出现，
//       是「筛选逻辑对不对」不是「代码写没写」。
//
// 本轮实测补到的真实风险点（不是猜测，是桩跑出来的）：
//   batch 的 `onToggleRow` 对脏行是 `if (!row || !row.ok) return;` —— 若哪天有人把
//   `!row.ok` 去掉，脏行可以被勾上并被 onSave 发出去（saveMaterial 会拒，但老板看到的是
//   「明明勾了却没导进去」）。静态守卫对这条零感知。
//
// 取证层级：L2 页面桩（Page/wx/getApp/api/ui 全桩，真跑页面源码，不复制判断逻辑）。
//   ⚠️ 不替代真机：验的是「数据怎么变成可操作的行 / 组」，不验视觉。
//
// 运行：node tools/check_material_pages_stub.js

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BATCH = path.join(ROOT, 'subpkg/biz/material/batch.js');
const PICK = path.join(ROOT, 'subpkg/biz/material/pick.js');
const { TERMS } = require(path.join(ROOT, 'miniprogram/i18n/terms.js'));

let pass = 0, failN = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name + (detail ? ' —— ' + detail : '')); }
  else { failN++; console.log('  ❌ ' + name + (detail ? ' —— ' + detail : '')); }
}
const sec = (t) => console.log('\n===== ' + t + ' =====');

// ---------- 桩 ----------
let cfg = null;
let calls = [];
let seen = {};            // 记录 wx 调用
let saveFailNames = [];   // 这些名字的 saveMaterial 会失败
let materialList = [];
let shopContext = {};
let shopContextThrows = false;
let getMaterialThrows = false;
let saveAction = null;
let globalData = {};

const mockApi = {
  call: async (name, params) => {
    calls.push({ name: name, params: params });
    if (name === 'getMaterial') {
      if (getMaterialThrows) throw new Error('stub: getMaterial fail');
      return { list: materialList };
    }
    if (name === 'getShopContext') { if (shopContextThrows) throw new Error('stub: 偏好读失败'); return shopContext; }
    if (name === 'saveMaterial') {
      const nm = (params && params.material && params.material.name) || '';
      if (saveFailNames.indexOf(nm) >= 0) throw new Error('stub: save fail');
      return saveAction ? { ok: true, action: saveAction } : { ok: true };
    }
    return {};
  },
  ensureShop: async () => ({ shop_id: 'shop_test' }),
  fenToYuan: (v, n) => (Number(v || 0) / 100).toFixed(n == null ? 2 : n),
  toastError: () => {},
};
const mockUi = { setTitle: (t) => { seen.title = t; } };

global.Page = (c) => { cfg = c; };
global.getApp = () => ({ globalData });
global.wx = {
  showToast: (o) => { seen.toast = o; },
  showLoading: () => { seen.loading = true; },
  hideLoading: () => { seen.loading = false; },
  setNavigationBarTitle: () => {},
  navigateBack: () => { seen.back = (seen.back || 0) + 1; },
  pageScrollTo: (o) => { seen.scrollTo = o; },
  stopPullDownRefresh: () => {},
  getStorageSync: () => '', setStorageSync: () => {},
  chooseMessageFile: (o) => { seen.pickFile = o; },
  getFileSystemManager: () => ({ readFile: (o) => { seen.readFile = o; } }),
};

const MOCKS = {
  '../../../utils/api.js': mockApi,
  '../../../utils/ui.js': mockUi,
};
function makeRequire(baseDir) {
  return function (req) {
    if (MOCKS[req]) return MOCKS[req];
    if (req[0] === '.') return require(path.resolve(baseDir, req));
    return require(req);
  };
}
function loadCfg(file, srcOverride) {
  const src = srcOverride || fs.readFileSync(file, 'utf8');
  cfg = null;
  const fn = new Function('module', 'exports', 'require', '__dirname', '__filename', src);
  const mod = { exports: {} };
  fn(mod, mod.exports, makeRequire(path.dirname(file)), path.dirname(file), file);
  if (!cfg) throw new Error('Page() 未被调用：' + path.basename(file));
  return cfg;
}
// setData 必须支持 'rows[0].checked' 这种路径写法（batch 里就是这么写的）
function applyPath(obj, key, val) {
  const parts = key.replace(/\[(\d+)\]/g, '.$1').split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    if (cur[k] == null) cur[k] = /^\d+$/.test(parts[i + 1]) ? [] : {};
    cur = cur[k];
  }
  cur[parts[parts.length - 1]] = val;
}
function fresh(c) {
  const p = Object.assign({}, c);
  p.data = JSON.parse(JSON.stringify(c.data));
  p.setData = function (patch) {
    Object.keys(patch).forEach((k) => {
      if (k.indexOf('.') >= 0 || k.indexOf('[') >= 0) applyPath(this.data, k, patch[k]);
      else this.data[k] = patch[k];
    });
  };
  return p;
}
function reset() {
  calls = []; seen = {}; saveFailNames = [];
  shopContextThrows = false; getMaterialThrows = false; saveAction = null; globalData = {};
}

(async () => {
  console.log('[R1-4] 原料两页行为守卫（batch 批量录入 / pick 选原料）');

  const BATCH_SRC = fs.readFileSync(BATCH, 'utf8');
  const PICK_SRC = fs.readFileSync(PICK, 'utf8');

  // =====================================================
  // 一、batch（批量录入）
  // =====================================================
  sec('B · 批量录入：粘贴 → 解析 → 预览 → 勾选 → 导入');
  loadCfg(BATCH);

  const MIXED = '名称,采购单价\n炸鸡腿,18.5\n坏行,,斤,abc\n牛腩,42';

  reset();
  let p = fresh(cfg);
  p.data.text = MIXED;
  await p.onParse();
  const rows = p.data.rows || [];
  check('B-① 三行解析：2 条合格 / 1 条脏行，计数文案同步',
    rows.length === 3 && p.data.okCount === 2 && p.data.badCount === 1,
    'rows=' + rows.length + ' ok=' + p.data.okCount + ' bad=' + p.data.badCount);
  check('B-② 🔴 脏行默认不勾，合格行默认勾（fail-closed：脏数据不许混进去）',
    rows.length === 3 && rows[0].checked === true && rows[1].checked === false && rows[2].checked === true,
    rows.map((r) => r.ok + '/' + r.checked).join(' '));

  // 脏行即使被点也不许勾
  let before = rows[1].checked;
  p.onToggleRow({ currentTarget: { dataset: { i: 1 } } });
  check('B-③ 🔴 脏行点了也不许勾（否则老板以为勾上了、保存却静默失败）',
    p.data.rows[1].checked === before && before === false,
    'click 后=' + p.data.rows[1].checked);

  p.onToggleRow({ currentTarget: { dataset: { i: 0 } } });
  check('B-④ 🔴 第一行能切换（data-i 是 wx:for 的 0 起索引，`0 || -1` 会把第一行吞成 -1 ⇒ 点不动）',
    p.data.rows[0].checked === false && p.data.checkedCount === 1,
    'checked=' + p.data.rows[0].checked + ' count=' + p.data.checkedCount);

  p.onSelectAll();
  check('B-⑤ 全选只勾合格行（脏行永远不勾），选中数=合格数',
    p.data.rows[1].checked === false && p.data.checkedCount === 2,
    'count=' + p.data.checkedCount);

  p.onUnselect();
  check('B-⑥ 全不选：一个不剩', p.data.checkedCount === 0 && p.data.rows.every((r) => !r.checked));

  // 整表拦截：把菜品销售表当原料表粘了
  reset();
  p = fresh(cfg);
  p.data.text = '重庆小面\t堂食\t12\t216\n卤牛肉\t堂食\t3\t135';
  await p.onParse();
  check('B-⑦ 🔴 整表拦截（销售表）：不产红行、blocked=true、把读到的第一行摆给老板看',
    p.data.blocked === true && (p.data.rows || []).length === 0 && !!p.data.blockSample && p.data.okCount === 0,
    'blocked=' + p.data.blocked + ' rows=' + (p.data.rows || []).length + ' sample=' + p.data.blockSample);

  // 全坏态：表是对的，但一条可导行都没有
  reset();
  p = fresh(cfg);
  p.data.text = '名称,采购单价\n甲,,斤,abc\n乙,,斤,xyz';
  await p.onParse();
  check('B-⑧ 全坏态：rows 有内容但 okCount=0 ⇒ 给一句「为什么全灰」的说明',
    (p.data.rows || []).length === 2 && p.data.okCount === 0 && !!p.data.allBadTitle,
    'rows=' + (p.data.rows || []).length + ' allBadTitle=' + p.data.allBadTitle);

  // 改对了再解析：旧提示必须清掉
  p.data.text = '名称,采购单价\n甲,12.5';
  await p.onParse();
  check('B-⑨ 🔴 改对后再解析，必须清掉上次的 blocked / allBadTitle（否则改对了还挂着旧提示）',
    p.data.blocked === false && p.data.allBadTitle === '' && p.data.okCount === 1,
    'blocked=' + p.data.blocked + ' allBadTitle=' + (p.data.allBadTitle || '(空)'));

  // 空文本
  reset();
  p = fresh(cfg);
  p.data.text = '   ';
  await p.onParse();
  check('B-⑩ 空粘贴 ⇒ 只提示、不进入预览态', p.data.parsed !== true && !!seen.toast,
    'parsed=' + p.data.parsed + ' toast=' + (seen.toast && seen.toast.title));

  // 保存：只发勾选的合格行
  reset();
  p = fresh(cfg);
  p.data.text = '名称,采购单价\n炸鸡腿,18.5\n坏行,,斤,abc\n牛腩,42';
  await p.onParse();
  await p.onSave();
  const saves = calls.filter((c) => c.name === 'saveMaterial');
  check('B-⑪ 只发「已勾 且 合格」的行（脏行绝不上行）',
    saves.length === 2 && saves.every((c) => c.params.material.name !== '坏行'),
    '发出=' + saves.map((c) => c.params.material.name).join(','));
  const ids = saves.map((c) => c.params.client_request_id);
  // 🔴 R896b 翻向（原判据：`matb_<时间戳>_<序号>`）—— 实测该形态跨批次不幂等，同表重导会堆同名原料。
  //   现在键 = 内容指纹；判据改为「两条内容不同 ⇒ 指纹不同」+「不再依赖时间戳」。
  check('B-⑫ 🔴 幂等键=内容指纹（内容不同则键不同；不再用时间戳）',
    ids.length === 2 && ids[0] !== ids[1] && ids.every((x) => x.indexOf('matb_') === 0) && !/matb_\d+_\d+$/.test(ids[0]),
    ids.join(' | '));
  check('B-⑬ 成功回执说清条数', !!p.data.doneText && p.data.failText === '' && !seen.loading,
    'done=' + p.data.doneText);

  // 单条失败不拖累其它
  reset();
  p = fresh(cfg);
  p.data.text = '名称,采购单价\n炸鸡腿,18.5\n牛腩,42';
  await p.onParse();
  saveFailNames = ['牛腩'];
  await p.onSave();
  // 🔴 R896b 翻向：回执改为「新增 X 条 · 更新 Y 条 · 跳过 Z 条」（三家一致：不许只说"成功 N 条"），
  //   所以判据改为「新增 1 条被点名」+「失败名单点名」，不再断言裸数字 1。
  check('B-⑭ 🔴 单条失败不拖累其它：新增 1 条 + 失败名单点名',
    /新增 1 条/.test(p.data.doneText) && /牛腩/.test(p.data.failText),
    'done=' + p.data.doneText + ' fail=' + p.data.failText);

  // 重入
  reset();
  p = fresh(cfg);
  p.data.text = '名称,采购单价\n炸鸡腿,18.5';
  await p.onParse();
  p.data.saving = true;
  await p.onSave();
  check('B-⑮ saving 时重入不再发请求（防连点重复导入）',
    calls.filter((c) => c.name === 'saveMaterial').length === 0,
    '发出=' + calls.filter((c) => c.name === 'saveMaterial').length);

  // 一个都没勾
  reset();
  p = fresh(cfg);
  p.data.text = '名称,采购单价\n炸鸡腿,18.5';
  await p.onParse();
  p.onUnselect();
  await p.onSave();
  check('B-⑯ 一个都没勾 ⇒ 不发请求、不弹 loading',
    calls.filter((c) => c.name === 'saveMaterial').length === 0 && !seen.loading);

  // 回顶部（R705 的回头路）
  reset();
  p = fresh(cfg);
  p.onBackTop();
  check('B-⑰ 「回顶部改」真有动作（不是个死按钮）', !!seen.scrollTo && seen.scrollTo.scrollTop === 0,
    JSON.stringify(seen.scrollTo));

  // =====================================================
  // 二、pick（选原料）
  // =====================================================
  sec('P · 选原料：分组 / 置顶顺序 / 搜索 / 回传哨兵');
  loadCfg(PICK);

  materialList = [
    { id: 'm1', name: '牛腩', category: 'meat', purchase_unit: '斤', purchase_price_fen: 4200, net_unit_cost: 4200, aliases: '["牛腩肉","beef"]' },
    { id: 'm2', name: '土豆', category: 'veg', purchase_unit: '斤', purchase_price_fen: 300, net_unit_cost: 300, aliases: '[]' },
    { id: 'm3', name: '八角', category: 'season', purchase_unit: '克', purchase_price_fen: 0, net_unit_cost: 0, aliases: '[]' },
    { id: 'm4', name: '打包盒', category: 'pack', purchase_unit: '个', purchase_price_fen: 50, net_unit_cost: 50, aliases: '[]' },
  ];
  shopContext = { pinned_materials: ['m3', 'm1'] };

  reset();
  let q = fresh(cfg);
  q.onLoad({ idx: '2' });
  await q.load();
  check('P-① 物料映射：价格>0 显示元、=0 显示破折号；净成本 4 位小数',
    q.data.all.length === 4 && q.data.all[0].purchase_price === '42.00' && q.data.all[2].purchase_price === '—'
    && q.data.all[0].net_cost === '0.4200' && q.data.all[2].net_cost === '0.0000',
    q.data.all.map((x) => x.name + ':' + x.purchase_price + '/' + x.net_cost).join(' '));
  check('P-② 分类标签走词表（不是英文 key）',
    q.data.all[0].category_label === TERMS.card.catMeat && q.data.all[2].category_label === TERMS.card.catSeason,
    q.data.all.map((x) => x.category_label).join(','));

  const pinGroup = (q.data.groups || []).find((g) => g.key === '__pin__');
  check('P-③ 🔴 置顶组顺序严格按老板点选先后（m3 在前、m1 在后），不按名称/分类重排',
    !!pinGroup && pinGroup.items.length === 2 && pinGroup.items[0].id === 'm3' && pinGroup.items[1].id === 'm1',
    pinGroup ? pinGroup.items.map((x) => x.name).join('→') : '无置顶组');

  const inCats = (q.data.groups || []).filter((g) => g.key !== '__pin__')
    .reduce((acc, g) => acc.concat(g.items.map((x) => x.id)), []);
  check('P-④ 🔴 置顶项不在分类组重复出现（否则同一原料出现两次）',
    pinGroup && inCats.indexOf('m1') < 0 && inCats.indexOf('m3') < 0,
    '分类组里=' + inCats.join(','));

  const catOrder = (q.data.groups || []).filter((g) => g.key !== '__pin__').map((g) => g.key);
  check('P-⑤ 分类组顺序＝采购动线（肉→菜→干货→调料→包材→其他）',
    catOrder.join(',') === 'veg,pack', '实际=' + catOrder.join(','));

  // 搜索：名称
  q.data.keyword = '土豆';
  q.buildGroups();
  check('P-⑥ 按名称搜索命中', (q.data.groups || []).some((g) => g.items.some((x) => x.id === 'm2'))
    && !(q.data.groups || []).some((g) => g.items.some((x) => x.id === 'm1')),
    JSON.stringify((q.data.groups || []).map((g) => g.key + ':' + g.items.map((i) => i.name).join('/'))));

  // 搜索：别名
  q.data.keyword = 'beef';
  q.buildGroups();
  check('P-⑦ 🔴 按别名搜索命中（老板记不住自己起的别名就白存了）',
    (q.data.groups || []).some((g) => g.items.some((x) => x.id === 'm1')));

  // 搜索：大小写
  q.data.keyword = 'BEEF';
  q.buildGroups();
  check('P-⑧ 搜索大小写不敏感',
    (q.data.groups || []).some((g) => g.items.some((x) => x.id === 'm1')));

  // 无命中
  q.data.keyword = '不存在的东西xyz';
  q.buildGroups();
  check('P-⑨ 无命中 ⇒ 组为空（不是把全部倒出来）', (q.data.groups || []).length === 0,
    '组数=' + (q.data.groups || []).length);

  // 偏好读失败不阻断
  shopContextThrows = true;
  reset();
  q = fresh(cfg);
  q.onLoad({ idx: '' });
  let pErr = null;
  try { await q.load(); } catch (e) { pErr = e; }
  check('P-⑩ 🔴 置顶偏好读失败不阻断选原料（它只是排序偏好，不是数据）',
    pErr === null && q.data.all.length === 4 && q.data.loading === false && (q.data.groups || []).length > 0,
    pErr ? (pErr.message || String(pErr)) : 'all=' + q.data.all.length + ' 组=' + (q.data.groups || []).length);

  // 回传：globalData + 哨兵
  shopContext = { pinned_materials: [] };
  reset();
  q = fresh(cfg);
  q.onLoad({ idx: '3' });
  await q.load();
  const t0 = Date.now();
  q.onPick({ currentTarget: { dataset: { m: { id: 'm1', name: '牛腩' } } } });
  const pm = globalData.pickMaterial;
  check('P-⑪ 🔴 选中写 globalData.pickMaterial：带 id/name/idx + at 哨兵（防「没选就返回」被误当选中）',
    !!pm && pm.id === 'm1' && pm.name === '牛腩' && pm.idx === '3' && typeof pm.at === 'number' && pm.at >= t0,
    JSON.stringify(pm));
  check('P-⑫ 选中后返回上一页', seen.back === 1, 'back=' + seen.back);

  reset();
  q = fresh(cfg);
  q.onPick({ currentTarget: { dataset: {} } });
  check('P-⑬ 点到空数据不写脏值、也不跳走',
    globalData.pickMaterial === undefined && !seen.back, JSON.stringify(globalData));

  // 别名是坏 JSON 不崩
  materialList = [{ id: 'mx', name: 'X', category: 'other', aliases: '不是JSON' }];
  shopContext = {};
  reset();
  q = fresh(cfg);
  q.onLoad({});
  let aErr = null;
  try { await q.load(); } catch (e) { aErr = e; }
  check('P-⑭ 别名不是合法 JSON ⇒ 不崩，当空别名处理',
    aErr === null && q.data.all.length === 1 && Array.isArray(q.data.all[0].aliases) && q.data.all[0].aliases.length === 0,
    aErr ? (aErr.message || String(aErr)) : JSON.stringify(q.data.all[0] && q.data.all[0].aliases));

  // =====================================================
  // 三、变异回灌
  // =====================================================
  sec('D · 变异回灌（把关键判据改坏，对应断言必须真的转红）');

  async function mut(label, file, src, from, to, expect, runFn) {
    if (src.indexOf(from) < 0) {
      console.log('  ❌ ' + label + ' 变异锚点漂移：' + from); failN++; return;
    }
    const mutated = src.replace(from, to);
    if (mutated === src) { console.log('  ❌ ' + label + ' 变异未生效'); failN++; return; }
    let mc = null;
    try { mc = loadCfg(file, mutated); }
    catch (e) { console.log('  ❌ ' + label + ' 变异后加载失败（FATAL）：' + (e && e.message)); failN++; return; }
    let degraded = false, detail = '';
    try {
      const r = await runFn(mc);
      degraded = !!r.degraded; detail = r.detail || '';
    } catch (e) { degraded = true; detail = '变异后抛错：' + ((e && e.message) || e); }
    check(label + ' ⇒ 检出「' + expect + '」退化', degraded, detail);
    loadCfg(file);
  }

  // D-1 脏行默认勾选
  await mut('D-1 脏行默认也勾', BATCH, BATCH_SRC, 'checked: defaultChecked,', 'checked: true,',
    'B-② 脏行默认不勾', async (mc) => {
      reset();
      const mp = fresh(mc);
      mp.data.text = '名称,采购单价\n炸鸡腿,18.5\n坏行,,斤,abc';
      await mp.onParse();
      return { degraded: mp.data.rows[1].checked === true, detail: '脏行 checked=' + mp.data.rows[1].checked };
    });

  // D-2 去掉脏行禁勾
  await mut('D-2 去掉脏行禁勾', BATCH, BATCH_SRC,
    'if (!row || !row.ok || row.dupOf || row.priceConflict) return;', 'if (!row) return;',
    'B-③ 脏行点了不许勾', async (mc) => {
      reset();
      const mp = fresh(mc);
      mp.data.text = '名称,采购单价\n炸鸡腿,18.5\n坏行,,斤,abc';
      await mp.onParse();
      mp.onToggleRow({ currentTarget: { dataset: { i: 1 } } });
      return { degraded: mp.data.rows[1].checked === true, detail: '脏行 checked=' + mp.data.rows[1].checked };
    });

  // D-3 去掉整表拦截
  await mut('D-3 去掉整表拦截', BATCH, BATCH_SRC, "if (r.blocked === 'sales_table') {", 'if (false) {',
    'B-⑦ 销售表整表拦截', async (mc) => {
      reset();
      const mp = fresh(mc);
      mp.data.text = '重庆小面\t堂食\t12\t216';
      await mp.onParse();
      return { degraded: mp.data.blocked !== true, detail: 'blocked=' + mp.data.blocked + ' rows=' + (mp.data.rows || []).length };
    });

  // D-4 置顶顺序反转
  await mut('D-4 置顶顺序反转', PICK, PICK_SRC, 'for (const id of pinnedIds) {', 'for (const id of pinnedIds.slice().reverse()) {',
    'P-③ 置顶严格按点选先后', async (mc) => {
      materialList = [
        { id: 'm1', name: '牛腩', category: 'meat', aliases: '[]' },
        { id: 'm3', name: '八角', category: 'season', aliases: '[]' },
      ];
      shopContext = { pinned_materials: ['m3', 'm1'] };
      reset();
      const mq = fresh(mc);
      mq.onLoad({});
      await mq.load();
      const g = (mq.data.groups || []).find((x) => x.key === '__pin__');
      return { degraded: !!g && g.items[0].id !== 'm3', detail: g ? g.items.map((x) => x.id).join('→') : '无置顶组' };
    });

  // D-5 置顶项在分类组重复
  await mut('D-5 置顶项重复出现', PICK, PICK_SRC, 'matched.filter((m) => m.category === c && !isPinned(m.id))', 'matched.filter((m) => m.category === c)',
    'P-④ 置顶不重复', async (mc) => {
      materialList = [
        { id: 'm1', name: '牛腩', category: 'meat', aliases: '[]' },
        { id: 'm3', name: '八角', category: 'season', aliases: '[]' },
      ];
      shopContext = { pinned_materials: ['m1'] };
      reset();
      const mq = fresh(mc);
      mq.onLoad({});
      await mq.load();
      const inCats = (mq.data.groups || []).filter((g) => g.key !== '__pin__')
        .reduce((a, g) => a.concat(g.items.map((x) => x.id)), []);
      return { degraded: inCats.indexOf('m1') >= 0, detail: '分类组=' + inCats.join(',') };
    });

  // D-6 保存不筛合格行
  await mut('D-6 保存不筛合格行', BATCH, BATCH_SRC,
    'const targets = this.data.rows.filter((x) => {\n      if (!x.checked || !x.ok) return false;',
    'const targets = this.data.rows.filter((x) => {\n      if (!x.checked) return false;',
    'B-⑪ 只发勾选且合格的行', async (mc) => {
      reset();
      const mp = fresh(mc);
      mp.data.text = '名称,采购单价\n炸鸡腿,18.5\n坏行,,斤,abc';
      await mp.onParse();
      mp.data.rows[1].checked = true;   // 强行勾上脏行
      await mp.onSave();
      const n = calls.filter((c) => c.name === 'saveMaterial' && c.params.material.name === '坏行').length;
      return { degraded: n > 0, detail: '脏行发出=' + n };
    });

  // D-7 🔴 R724 实锤缺陷回灌：把 i 解析改回「0 被 || 当假值」⇒ 第一行必须点不动
  await mut('D-7 第一行索引被 0||-1 吞掉', BATCH, BATCH_SRC, 'if (!Number.isInteger(i) || i < 0) return;', 'if (!i || i < 0) return;',
    'B-④ 第一行能切换', async (mc) => {
      reset();
      const mp = fresh(mc);
      mp.data.text = '名称,采购单价\n炸鸡腿,18.5\n牛腩,42';
      await mp.onParse();
      mp.onToggleRow({ currentTarget: { dataset: { i: 0 } } });
      return { degraded: mp.data.rows[0].checked === true, detail: '第一行 checked=' + mp.data.rows[0].checked };
    });

  // ===== R896e：计数族纯数字 ⇒ 标黄 + 默认不勾 + 批量按钮（三家一致 改动2） =====
  sec('E · R896e 计数族纯数字（标黄/默认不勾/批量按钮）');
  reset();
  let e = fresh(cfg);
  e.data.text = '巴沙鱼\t箱装\t件\t195\t24000\t95';
  await e.onParse();
  const er = (e.data.rows || [])[0] || {};
  check('E-① 计数族纯数字 ⇒ 标黄（needsUnit=true + 文案）',
    er.needsUnit === true && !!er.needsUnitText, 'needsUnit=' + er.needsUnit + ' 文案=' + er.needsUnitText);
  check('E-② 🔴 计数族纯数字 ⇒ **默认不勾**（不点就不导，堵住静默错 1000 倍）',
    er.checked === false, 'checked=' + er.checked);
  check('E-③ 页面有批量按钮文案（含条数与基准词）',
    !!e.data.needUnitBtn && /1/.test(e.data.needUnitBtn), e.data.needUnitBtn);
  e.onSelectNeedUnit();
  check('E-④ 点批量按钮 ⇒ 勾上（老板主动确认后才导）',
    e.data.rows[0].checked === true, 'checked=' + e.data.rows[0].checked);

  reset();
  e = fresh(cfg);
  e.data.text = '巴沙鱼\t箱装\t件\t195\t20公斤\t95';
  await e.onParse();
  const er2 = (e.data.rows || [])[0] || {};
  check('E-⑤ 写了单位（20公斤）⇒ 不标黄 + 默认勾',
    er2.needsUnit === false && er2.checked === true, 'needsUnit=' + er2.needsUnit + ' checked=' + er2.checked);
  check('E-⑥ 回显分两行（convLine + priceLine 都有内容）',
    !!er2.convLine && !!er2.priceLine, (er2.convLine || '') + ' || ' + (er2.priceLine || ''));

  reset();
  e = fresh(cfg);
  e.data.text = '品名\t规格\t单位\t每件克重\t单价\t出成率\n巴沙鱼\t箱装\t件\t20000\t195\t95';
  await e.onParse();
  check('E-⑦ 表头「每件克重」在前 ⇒ 价195/换算20000（不再是价20000/换算195）',
    e.data.rows[0].material.purchase_price_fen === 19500 && e.data.rows[0].material.convert_factor === 20000,
    '价=' + (e.data.rows[0].material.purchase_price_fen / 100) + ' conv=' + e.data.rows[0].material.convert_factor);
  check('E-⑧ 表头映射说明送到页面（老板能自查）',
    !!e.data.colMapNote, e.data.colMapNote);

  reset();
  e = fresh(cfg);
  e.data.text = '巴沙鱼\t箱装\t件\t\t24000\t95';
  await e.onParse();
  check('E-⑨ 单价空 ⇒ 判红且默认不勾（缺数≠0）',
    e.data.rows[0].ok === false && e.data.rows[0].checked === false,
    'ok=' + e.data.rows[0].ok + ' 错误=' + (e.data.rows[0].errors || []).join('/'));

  // ===== R1003 三司终裁：两段预览 / 重复去重 / 同规格价格冲突 / 导入前去重 =====
  sec('R · R1003 两段预览与重复冲突收口（行为级）');
  reset();
  let r3 = fresh(cfg);
  r3.data.text = '名称,单价\n炸鸡腿,18.5\n炸鸡腿,18.5\n鸡腿肉,22';
  await r3.onParse();
  check('R-① 表内完全重复：首条勾、重复行默认不勾并标出首次出现的行号',
    r3.data.rows[0].checked === true && r3.data.rows[1].checked === false
    && r3.data.rows[1].dupOf === r3.data.rows[0].index
    && (r3.data.rows[1].dupSkipText || '').indexOf('第 ' + (r3.data.rows[0].index + 1) + ' 行') >= 0
    && r3.data.dupCount === 1 && !!r3.data.dedupNote,
    'dup=' + r3.data.dupCount + ' direct=' + r3.data.directCount + ' review=' + r3.data.reviewCount
    + ' skip=' + (r3.data.rows[1].dupSkipText || ''));
  check('R-② 预览两段分流：正常行进 directRows、重复行进 reviewRows',
    r3.data.directCount === 2 && r3.data.reviewCount === 1
    && r3.data.directRows.every((x) => !x.dupOf) && r3.data.reviewRows.every((x) => !!x.dupOf),
    'direct=' + r3.data.directCount + ' review=' + r3.data.reviewCount);

  reset();
  r3 = fresh(cfg);
  r3.data.text = '名称,单价\n冻虾,28\n冻虾,30';
  await r3.onParse();
  check('R-③ 同名同规格不同价：两条都不勾、集中进「需要你看一眼」并给冲突文案',
    r3.data.rows.every((x) => x.priceConflict === true && x.checked === false)
    && r3.data.conflictCount === 2 && r3.data.directCount === 0 && r3.data.reviewCount === 2
    && !!r3.data.rows[0].conflictText,
    'conflict=' + r3.data.conflictCount + ' 文案=' + (r3.data.rows[0].conflictText || ''));

  reset();
  r3 = fresh(cfg);
  r3.data.text = '名称,单价\n青菜,4.2\n青菜,4.2';
  await r3.onParse();
  r3.data.rows[1].checked = true;   // 强行勾上重复行（模拟用户/脚本绕过默认）
  await r3.onSave();
  const sent = calls.filter((c) => c.name === 'saveMaterial');
  check('R-④ 导入前按指纹再去重：同指纹两行只发 1 次 saveMaterial（堵 5 并发双建）',
    sent.length === 1, '实发 ' + sent.length + ' 次');

  // ===== R1004：只更新价格受限模式（严格匹配 / 不新建 / 补齐既有全字段 / 快照提示） =====
  sec('R1004 · 只更新价格受限模式（行为级）');
  reset();
  materialList = [{
    id: 'mat_1', name: '冻虾', brand_spec: '', purchase_unit: '斤',
    purchase_price_fen: 2800, convert_factor: 500, yield_rate: 100, category: 'meat',
    base_unit: '克', entry_qty: 1, entry_unit: '斤', aliases: '', remark: '', std_key: '',
  }];
  r3 = fresh(cfg);
  r3.data.mode = 'priceOnly';
  r3.data.text = '名称,单价\n冻虾,32\n鸡腿,18';
  await r3.onParse();
  check('R-⑤ 只改价严格匹配：旧价→新价对照、默认不勾、未匹配不新建',
    r3.data.priceDiffCount === 1 && r3.data.reviewRows.length === 2
    && r3.data.reviewRows[0].kind === 'priceDiff'
    && /28\.00/.test(r3.data.reviewRows[0].priceLine || '')
    && /32\.00/.test(r3.data.reviewRows[0].priceLine || '')
    && r3.data.reviewRows[0].checked === false
    && r3.data.reviewRows[1].kind === 'noMatch' && r3.data.reviewRows[1].checked === false,
    '对照=' + (r3.data.reviewRows[0].priceLine || '') + ' / 未匹配=' + (r3.data.reviewRows[1].kind || ''));

  r3.data.rows[0].checked = true;
  await r3.onSave();
  const priceCalls = calls.filter((c) => c.name === 'saveMaterial');
  const priceParam = priceCalls[0] && priceCalls[0].params;
  check('R-⑥ 只改价提交补齐既有全字段（防覆写为空）+ id+新价幂等 + 成本卡快照提示',
    priceCalls.length === 1 && priceParam.material.id === 'mat_1'
    && priceParam.material.purchase_price_fen === 3200 && priceParam.material.convert_factor === 500
    && priceParam.material.category === 'meat' && priceParam.material.yield_rate === 100
    && /matb_p_mat_1_3200/.test(priceParam.client_request_id || '')
    && r3.data.priceNote === TERMS.card.matPriceSnapshotNote,
    '实发=' + priceCalls.length + ' 幂等=' + (priceParam && priceParam.client_request_id)
    + ' 换算=' + (priceParam && priceParam.material.convert_factor));

  reset();
  getMaterialThrows = true;
  r3 = fresh(cfg);
  r3.data.mode = 'priceOnly';
  r3.data.text = '名称,单价\n冻虾,32';
  await r3.onParse();
  const dbFailTitle = r3.data.priceDbFailed;
  await r3.onSave();
  check('R-⑦ 只改价读库失败 ⇒ fail-closed：给可见提示、可导数为 0、不发任何保存',
    !!dbFailTitle && r3.data.priceDiffCount === 0 && r3.data.reviewCount === 0
    && r3.data.checkedCount === 0
    && calls.filter((c) => c.name === 'saveMaterial').length === 0,
    '提示=' + (dbFailTitle || '(空)'));

  // ===== R1005：微信聊天 CSV/TXT 直读 + 服务端真动作回执 =====
  sec('R1005 · 文件直读体检与真回执（行为级）');
  reset();
  r3 = fresh(cfg);
  const norm = r3.normalizeFileText('\uFEFF名称,单价\n炸鸡腿,18.5');
  check('R-⑧ CSV 直读体检：BOM 剥离 / UTF-8 乱码整表拦 / 大小上限',
    norm.ok && norm.text.indexOf('\uFEFF') !== 0
    && !r3.normalizeFileText('名称,单价\n\uFFFD\uFFFD\uFFFD,18.5').ok
    && !r3.normalizeFileText('x'.repeat(5 * 1024 * 1024 + 10)).ok,
    'BOM=' + (norm.ok ? '已剥' : '异常') + ' 乱码拦=' + (!r3.normalizeFileText('\uFFFD\uFFFD').ok));

  await r3.onFileText('\uFEFF名称,单价\n炸鸡腿,18.5', '价目表.csv');
  check('R-⑧b 选文件后自动填入粘贴框并解析（复用同一套解析器）',
    r3.data.parsed === true && r3.data.rows.length === 1 && r3.data.fileNote.indexOf('价目表.csv') >= 0,
    'rows=' + r3.data.rows.length + ' note=' + r3.data.fileNote);

  reset();
  saveAction = 'skipped';
  r3 = fresh(cfg);
  r3.data.text = '名称,单价\n炸鸡腿,18.5';
  await r3.onParse();
  await r3.onSave();
  check('R-⑨ 服务端 action=skipped ⇒ 真回执说「重复跳过 1 条」（不靠前端猜）',
    /重复跳过 1 条/.test(r3.data.doneText || ''), 'done=' + r3.data.doneText);

  reset();
  r3 = fresh(cfg);
  r3.onPickFile();
  check('R-⑩ 从微信聊天选表只放行 csv/txt（不承诺任意 Excel）',
    !!seen.pickFile && (seen.pickFile.extension || []).join(',') === 'csv,txt',
    'extension=' + (seen.pickFile && (seen.pickFile.extension || []).join(',')));

  // ===== R1006：导出模板「示范-」行默认不勾（不静默跳过，也不混进真原料） =====
  sec('R1006 · 系统示范行默认不导（行为级）');
  reset();
  r3 = fresh(cfg);
  r3.data.text = '名称,单价\n示范-巴沙鱼,195\n鸡腿肉,22';
  await r3.onParse();
  check('R-⑪ 示范行默认不勾、进「需要你看一眼」并标 isDemo',
    r3.data.rows[0].isDemo === true && r3.data.rows[0].checked === false
    && r3.data.directCount === 1 && r3.data.reviewCount === 1
    && r3.data.reviewRows[0].isDemo === true,
    'direct=' + r3.data.directCount + ' review=' + r3.data.reviewCount);
  r3.onSelectAll();
  check('R-⑪b 全选也不勾示范行（只勾老板自己的真实原料）',
    r3.data.rows[0].checked === false && r3.data.rows[1].checked === true,
    '示范=' + r3.data.rows[0].checked + ' 真实=' + r3.data.rows[1].checked);

  // ===== R1007：真实表审计抓到的两处财务安全回归 =====
  sec('R1007 · 警告行默认不勾 + 导出改价回导补齐全字段（行为级）');
  reset();
  materialList = [
    { id: 'mat_1', name: '鸡腿', brand_spec: '冻品', purchase_unit: '箱', purchase_price_fen: 38000,
      convert_factor: 10000, base_unit: '克', yield_rate: 85, category: 'meat', aliases: '["琵琶腿"]', remark: '冻品', is_virtual: false },
  ];
  r3 = fresh(cfg);
  r3.data.text = '名称,采购单位,单价,换算,出成率\n牛肉,斤,42,500克,0.95';
  await r3.onParse();
  check('R-⑫ 出成率 0.95 警告行默认不勾且全选也不勾（防净料价放大 100 倍）',
    r3.data.rows.length === 1 && /0\.95/.test(r3.data.rows[0].warnText || '')
    && r3.data.rows[0].checked === false,
    'warn=' + (r3.data.rows[0] && r3.data.rows[0].warnText) + ' checked=' + (r3.data.rows[0] && r3.data.rows[0].checked));
  r3.onSelectAll();
  check('R-⑫b 全选也不勾带警告的行', r3.data.rows[0].checked === false);

  reset();
  r3 = fresh(cfg);
  r3.data.text = '原料名称,规格,采购单位,单价,换算,出成率\n鸡腿,冻品,箱,398,20斤,85';
  await r3.onParse();
  const diffRow = r3.data.rows[0];
  r3.onToggleRow({ currentTarget: { dataset: { i: 0 } } });
  await r3.onSave();
  const dcall = calls.filter((c) => c.name === 'saveMaterial')[0];
  check('R-⑬ 建档模式 diff 更新以既有档案为底，保留分类/别名/备注不被默认分类覆盖',
    !!diffRow && diffRow.kind === 'diff' && !!dcall
    && dcall.params.material.id === 'mat_1' && dcall.params.material.category === 'meat'
    && dcall.params.material.aliases === '["琵琶腿"]' && dcall.params.material.remark === '冻品'
    && dcall.params.material.purchase_price_fen === 39800,
    dcall ? JSON.stringify(dcall.params.material) : 'NO CALL');

  console.log('\n' + (failN ? '❌ ' + failN + ' 失败 / ' : '✅ ') + pass + ' 通过');
  process.exit(failN ? 1 : 0);
})().catch((e) => { console.log('ERR', (e && e.stack) || e); process.exit(1); });
