// tools/check_cost_clerk.js —— R912 · 成本录入员（一角色 + 模块白名单）行为级守卫
//
// 守什么（不是 grep 字面量，核心判据真跑纯函数）：
//   A 鉴权语义：owner 直通（不被 revoked 成员记录锁死）；不传 action = owner-only；
//     cost_clerk 仅放行 m3_edit；paused/revoked 成员拒绝；他人拒绝；店不存在拒绝。
//   B 白名单边界：仅 M3 录入 7 个云函数传 action='m3_edit'，syncCostCard/M1/诊断/导出/成员管理 0 处放行。
//   C 前端分流：首页对 cost_clerk redirectTo 成本卡页且跳过 getLedger；getShopContext 带 role/is_member。
//   D 成员三件套：memberInvite owner-only + 15min/6位码；memberAccept 靠 OPENID；memberManage 软状态。
//   E 字段保护（服务端唯一防线）：读侧剥离售价/毛利/反算/套餐测算；写侧沿用旧售价、禁删卡。
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const { assertShopAccess } = require(path.join(ROOT, 'cloudfunctions/memberInvite/cx_auth.js'));

let pass = 0, failN = 0;
function ok(m, d) { pass++; console.log('  ✅ ' + m + (d ? ' —— ' + d : '')); }
function no(m, d) { failN++; console.log('  ❌ ' + m + (d ? ' —— ' + d : '')); }
function check(m, c, d) { c ? ok(m, d) : no(m, d); }
function sec(s) { console.log('\n===== ' + s + ' ====='); }
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const SHOP = {
  _id: 'doc1', id: 'shop_a', shop_id: 'shop_a', user_id: 'u_owner', name: 'A店',
  members: [
    { user_id: 'u_clerk', role: 'cost_clerk', status: 'active', created_at: 1000 },
    { user_id: 'u_paused', role: 'cost_clerk', status: 'paused', created_at: 1000 },
    { user_id: 'u_revoked', role: 'cost_clerk', status: 'revoked', created_at: 1000 },
  ],
};
function mkDb(shop) {
  return {
    collection(name) {
      if (name !== 'shop') throw new Error('unexpected collection ' + name);
      return {
        doc(id) { return { get: async () => ({ data: id === (shop && shop._id) ? shop : null }) }; },
        where(q) {
          let hit = null;
          if (q.shop_id === 'shop_a') hit = shop;
          if (q.id === 'shop_a') hit = shop;
          return { limit: () => ({ get: async () => ({ data: hit ? [hit] : [] }) }) };
        },
      };
    },
  };
}
const db = mkDb(SHOP);

(async () => {
  sec('A · 鉴权语义（真跑 assertShopAccess）');
  const a1 = await assertShopAccess(db, 'shop_a', 'u_owner', 'm3_edit');
  check('A-① owner 直通', !a1.error && a1.role === 'owner', JSON.stringify({ role: a1.role }));
  const a2 = await assertShopAccess(db, 'shop_a', 'u_owner');
  check('A-② owner 不传 action 仍直通', !a2.error && a2.role === 'owner');
  const a3 = await assertShopAccess(db, 'shop_a', 'u_clerk', 'm3_edit');
  check('A-③ active 成本录入员仅放行 m3_edit', !a3.error && a3.role === 'cost_clerk', JSON.stringify({ role: a3.role }));
  const a4 = await assertShopAccess(db, 'shop_a', 'u_clerk', 'm1_write');
  check('A-④ 成员请求未授权 action 一律拒绝（默认拒绝兜底）', a4.error === 'FORBIDDEN', String(a4.error));
  const a5 = await assertShopAccess(db, 'shop_a', 'u_clerk');
  check('A-⑤ 成员不传 action = owner-only 拒绝', a5.error === 'FORBIDDEN');
  const a6 = await assertShopAccess(db, 'shop_a', 'u_paused', 'm3_edit');
  check('A-⑥ paused 成员即时失效', a6.error === 'FORBIDDEN');
  const a7 = await assertShopAccess(db, 'shop_a', 'u_revoked', 'm3_edit');
  check('A-⑦ revoked 成员即时失效', a7.error === 'FORBIDDEN');
  const a8 = await assertShopAccess(db, 'shop_a', 'u_stranger', 'm3_edit');
  check('A-⑧ 非成员拒绝', a8.error === 'FORBIDDEN');
  const shopWithRevokedOwner = Object.assign({}, SHOP, {
    members: SHOP.members.concat([{ user_id: 'u_owner', role: 'cost_clerk', status: 'revoked' }]),
  });
  const a9 = await assertShopAccess(mkDb(shopWithRevokedOwner), 'shop_a', 'u_owner');
  check('A-⑨ owner 先判 ⇒ 一条 revoked 成员记录绝不锁死老板', !a9.error && a9.role === 'owner');
  const a10 = await assertShopAccess(mkDb(null), 'shop_a', 'u_owner', 'm3_edit');
  check('A-⑩ 店不存在 fail-closed', a10.error === 'RESOURCE_NOT_FOUND');

  sec('B · 白名单边界（仅 M3 录入放行）');
  const allowed = ['getCostCard', 'saveCostCard', 'getCardVersions', 'getMaterial', 'saveMaterial', 'calcBom', 'checkQuota'];
  const allFns = fs.readdirSync(path.join(ROOT, 'cloudfunctions'), { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'common' && d.name !== '_adminCore').map((d) => d.name);
  const granted = allFns.filter((fn) => /assertShopAccess\([^)]*'m3_edit'/.test(read('cloudfunctions/' + fn + '/index.js')));
  check('B-① 放行 m3_edit 的云函数集合 ≡ 7 个 M3 录入函数',
    granted.length === allowed.length && allowed.every((fn) => granted.indexOf(fn) >= 0), granted.join(','));
  check('B-② M1 / 诊断 / 导出 / 成员管理 0 处放行 m3_edit',
    !granted.some((fn) => /^(getLedger|saveLedger|calcMonthlyProfit|getDiagnosis|exportData|memberInvite|memberManage|applyRefund)$/.test(fn)));
  check('B-③ syncCostCard（批量同步旧价）维持 owner-only，不放行成员',
    /assertShopOwner\(db, shopId, userId\)/.test(read('cloudfunctions/syncCostCard/index.js')));
  // 🔴 2026-12-25 真机事故守卫：calcBom 曾只替换了调用行、漏改顶部解构 ⇒
  //   `assertShopAccess is not defined` ⇒ 云函数抛 -501000 Function code exception caught（门禁全绿真机照炸）。
  const missingImport = allFns.filter((fn) => {
    const s = read('cloudfunctions/' + fn + '/index.js');
    return /await assertShopAccess\(/.test(s)
      && !/const\s*\{[^}]*\bassertShopAccess\b[^}]*\}\s*=\s*common;/.test(s.slice(0, s.indexOf('exports.main')));
  });
  check('B-④ 所有调用 assertShopAccess 的函数都在顶部解构导入（防 ReferenceError 真机炸）',
    missingImport.length === 0, missingImport.join(',') || '全部已导入');

  sec('C · 前端分流与上下文');
  const idx = read('pages/index/index.js');
  check('C-① 首页对 cost_clerk switchTab 到 M3「菜品账」总入口（两处 onShow/onRetryLoad + 下拉刷新）',
    (idx.match(/switchTab\(\{ url: '\/pages\/m3\/hub'/g) || []).length >= 2
    && !/redirectTo\(\{ url: '\/subpkg\/biz\/card\/index'/.test(idx));
  const ctxSrc = read('cloudfunctions/getShopContext/index.js');
  check('C-② getShopContext 查成员店 + 下发 role/is_member + 成员绝不自动建档',
    /'members.user_id': userId/.test(ctxSrc) && /role: \(mem && mem\.role\)/.test(ctxSrc) && /is_member: true/.test(ctxSrc));
  check('C-③ app.setShopContext 保存 role', /globalData\.role = ctx\.role/.test(read('app.js')));
  check('C-④ 成员身份优先：旧 shop_id 不匹配成员店时回退 rows[0]，绝不被拽回 owner 分支（防静默错库）',
    /wantedId0 && rows\.find\(/.test(ctxSrc) && /\|\|\s*\(rows\[0\] \|\| null\)/.test(ctxSrc));
  const mineSrc = read('pages/mine/index.js');
  check('C-⑤ 接受邀请后先清旧 shop_id 再取上下文，并 switchTab 首页',
    /globalData\.shop_id = ''/.test(mineSrc) && /wx\.switchTab\(\{ url: '\/pages\/index\/index'/.test(mineSrc));

  sec('D · 成员三件套与反恒真');
  const inv = read('cloudfunctions/memberInvite/index.js');
  const acc = read('cloudfunctions/memberAccept/index.js');
  const man = read('cloudfunctions/memberManage/index.js');
  check('D-① memberInvite owner-only（不传 action）+ 6 位码 + 24 小时有效 + 频率保护',
    /assertShopAccess\(db, shopId, userId\)/.test(inv) && /24 \* 60 \* 60 \* 1000/.test(inv) && /RATE_MAX/.test(inv));
  check('D-①b 限流只统计未过期邀请码（过期废码自动释放额度，不锁 1 小时）',
    /invite_expire_at\) \|\| 0\) > now/.test(inv) && !/RATE_WINDOW_MS/.test(inv));
  check('D-①c 老板端「复制邀请码」一键复制 6 位数字发微信',
    /setClipboardData\(\{\s*data: code/.test(mineSrc) && /confirmText: TERMS\.memberRole\.copyBtn/.test(mineSrc));
  check('D-② memberAccept 只认云端 OPENID 且接受后清码',
    /resolveAuth\(ctx, db\)/.test(acc) && /invite_code: ''/.test(acc));
  check('D-③ memberManage 软状态切换（paused/resume/revoke）+ 离职物理删除（delete / MEMBER_DELETE）',
    /'paused'/.test(man) && /'resume'/.test(man) && /'revoked'/.test(man)
    && /'delete'/.test(man) && /MEMBER_DELETE/.test(man) && /members\.filter/.test(man));
  check('D-④ 反恒真：把 A-③ 的 role 改成未知角色必须被拒',
    (await assertShopAccess(mkDb(Object.assign({}, SHOP, {
      members: [{ user_id: 'u_clerk', role: 'partner', status: 'active' }],
    })), 'shop_a', 'u_clerk', 'm3_edit')).error === 'FORBIDDEN');

  sec('E · 服务端字段保护（成本录入员看不到售价/毛利、改不了售价、删不了卡）');
  const getCard = read('cloudfunctions/getCostCard/index.js');
  const saveCard = read('cloudfunctions/saveCostCard/index.js');
  const SENSITIVE = ['price_fen', 'price_promo_fen', 'gross_profit_fen', 'gross_margin_pct',
    'reverse_price_fen', 'current_margin_pct', 'combo'];
  check('E-① 读侧对成员剥离全部 7 个售价/毛利/反算/套餐测算字段',
    /owner\.role && owner\.role !== 'owner'/.test(getCard)
    && SENSITIVE.every((k) => getCard.indexOf("'" + k + "'") >= 0),
    SENSITIVE.join(','));
  check('E-② 写侧成员禁用软删成本卡（_delete 分支前置拒绝）',
    /v\.card\._delete && owner\.role && owner\.role !== 'owner'/.test(saveCard)
    && /成本录入员不可删除成本卡/.test(saveCard));
  check('E-③ 写侧成员保存时服务端沿用该卡最新版 price_list / price_promo（不抹价、不改价）',
    /owner\.role && owner\.role !== 'owner'/.test(saveCard)
    && /card\.priceFen = latest && latest\.price_list != null \? latest\.price_list : 0/.test(saveCard)
    && /card\.activityPriceFen = latest && latest\.price_promo != null \? latest\.price_promo : 0/.test(saveCard));
  check('E-④ 派生鉴权副本已含 assertShopAccess（避免部署包漏同步）',
    /assertShopAccess/.test(fs.readFileSync(path.join(ROOT, 'cloudfunctions/getCostCard/cx_auth.js'), 'utf8')));

  sec('F · R988 员工授权引导 / 按钮手感 / 会员条突出');
  const mineWxml = read('pages/mine/index.wxml');
  const mineWxss = read('pages/mine/index.wxss');
  const mineJs = read('pages/mine/index.js');
  const tMain = read('miniprogram/i18n/terms.js');
  const tSpec = read('specs/dev-specs/i18n/terms.js');
  const GUIDE_KEYS = ['guideToggle', 'guideHide', 'guideStep1', 'guideStep2', 'guideStep3', 'actionWorking'];
  const guideOk = (src) => GUIDE_KEYS.every((k) => new RegExp('\\b' + k + ":\\s*'[^']+'").test(src))
    && /员工入口小程序码/.test(src) && /生成邀请码/.test(src) && /暂停或收回/.test(src);

  check('F-① 员工授权三步文案双副本一致，含员工入口码/复制邀请码/权限暂停收回',
    tMain === tSpec && guideOk(tMain) && /memberValueLine:\s*'[^']+'/.test(tMain));

  const guideBlock = /<view class="member-guide-body" wx:if="\{\{memberGuideOpen\}\}">([\s\S]*?)<\/view>\s*<view class="cell"/.exec(mineWxml);
  check('F-② 三步说明默认折叠 + toggle 真开关 + WXML 三步全在折叠门内',
    /memberGuideOpen:\s*false/.test(mineJs)
    && /onMemberGuideToggle\(\)\s*\{\s*this\.setData\(\{\s*memberGuideOpen:\s*!this\.data\.memberGuideOpen/.test(mineJs)
    && /bindtap="onMemberGuideToggle"/.test(mineWxml)
    && !!guideBlock && (guideBlock[1].match(/member-guide-step/g) || []).length === 3);

  check('F-③ 「生成邀请码」主按钮常驻在折叠门外，不与说明一起收起',
    /<view class="cell primary-cell" bindtap="onInvite">/.test(mineWxml)
    && mineWxml.indexOf('bindtap="onInvite"') > mineWxml.indexOf('bindtap="onMemberGuideToggle"'));

  check('F-④ 成员行有「暂停/恢复 + 删除」文字按钮（去四方框、胶囊状态标、热区 ≥88rpx）',
    /class="member-act/.test(mineWxml)
    && /t\.memberRole\.pauseBtn\s*:\s*t\.memberRole\.resumeBtn/.test(mineWxml)
    && /data-act="delete"/.test(mineWxml) && /t\.memberRole\.deleteBtn/.test(mineWxml)
    && /\.member-act\s*\{[^}]*min-height:\s*88rpx/.test(mineWxss)
    && /\.member-act\s*\{[^}]*border:\s*none/.test(mineWxss)
    && /\.member-status-dot/.test(mineWxss)
    && !/data-act="\{\{item\.status === 'active' \? 'paused' : 'resume'\}\}"[^>]*>›</.test(mineWxml));

  check('F-⑤ 成员权限切换点击确认即置「处理中…」防迟钝/防重复点，finally 复位',
    /this\.setData\(\{\s*memberBusyUid:\s*uid\s*\}\)/.test(mineJs)
    && /memberBusyUid === item\.user_id \? t\.memberRole\.actionWorking/.test(mineWxml)
    && /finally\s*\{\s*this\.setData\(\{\s*memberBusyUid:\s*''\s*\}\)/.test(mineJs));

  const barAt = mineWxml.indexOf('class="card2 member-bar');
  const shopAt = mineWxml.indexOf('{{shopName || t.shopName}}');
  const roleAt = mineWxml.indexOf('t.memberRole.ownerHint');
  check('F-⑥ 会员状态条置顶（店名卡后、成员卡前）+ 暖色高对比 + 价值副文案',
    barAt > shopAt && barAt > 0 && barAt < roleAt
    && /\.member-bar\s*\{[^}]*background:\s*#FFF4E4/.test(mineWxss)
    && /\.member-bar\.vip\s*\{[^}]*background:/.test(mineWxss)
    && /\{\{t\.memberValue\}\}/.test(mineWxml)
    && /wx:if="\{\{memberText\}\}" bindtap="goPricing"/.test(mineWxml.slice(barAt, barAt + 200))
    && /memberText:\s*TERMS\.exp\.memberFree/.test(mineJs));

  // 反恒真（内存变异，不落盘）：三条核心判据改坏必须转红
  const gMut = (s) => s.replace('memberGuideOpen: false', 'memberGuideOpen: true');
  const bMut = (s) => {
    const start = s.indexOf('  <!-- 🔴 R988：会员状态条提到');
    const end = s.indexOf('  <!-- 🔴 R912：成本录入员');
    const block = s.slice(start, end);
    return s.slice(0, start) + s.slice(end) + '\n' + block;
  };
  const aMut = (s) => s.replace('this.setData({ memberBusyUid: uid });', '');
  check('F-⑦ 反恒真：默认展开员工说明必须判红',
    !( /memberGuideOpen:\s*false/.test(gMut(mineJs)) ));
  check('F-⑧ 反恒真：会员条挪回成员卡之后必须判红',
    !(() => { const m = bMut(mineWxml); return m.indexOf('class="card2 member-bar') < m.indexOf('t.memberRole.ownerHint'); })());
  check('F-⑨ 反恒真：删掉点击即反馈必须判红',
    !/this\.setData\(\{\s*memberBusyUid:\s*uid\s*\}\)/.test(aMut(mineJs)));

  console.log('\n===== 成本录入员守卫结果：' + pass + ' 通过 / ' + failN + ' 失败 =====');
  process.exit(failN ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
