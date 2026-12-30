// 按真实 terms.js + pages/help/index.wxss 渲染 R1022「卤菜案例 + FAQ 分组」样图
const fs = require('fs');
const { chromium } = require('C:/Users/lzj/.workbuddy/binaries/node/workspace/node_modules/playwright');
const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const D = ROOT + '/review/evidence/r1018_pay_probe';
const HP = require(ROOT + '/miniprogram/i18n/terms.js').TERMS.card.helpPage;
let css = fs.readFileSync(ROOT + '/pages/help/index.wxss', 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/([\d.]+)rpx/g, (_, n) => (Number(n) * 0.5).toFixed(2) + 'px');
const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const faqHtml = HP.faqGroups.map((g, i) =>
  `<div class="hp-faq-gh"><span>${esc(g.name)}（${g.items.length}）</span>${i === 1 ? '▴' : '▾'}</div>` +
  (i === 1 ? g.items.map((qa) =>
    `<div class="hp-faq-item"><div class="hp-faq-q">${esc(qa.q)}</div><div class="hp-faq-a">${esc(qa.a)}</div>` +
    (qa.btn ? `<div class="hp-faq-go">${esc(qa.btn)}</div>` : '') + '</div>').join('') : '')
).join('');

const stepsHtml = HP.lucaiSteps.map((s) =>
  `<div class="hp-lc-step"><text class="hp-lc-no">${esc(s.no)}</text><div class="hp-lc-sbd">` +
  `<div class="hp-lc-st">${esc(s.title)}</div><div class="hp-lc-sx">${esc(s.text)}</div></div></div>`
).join('');

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;background:#F6F3EC;color:#3A332B}
view,text{display:block}
.wrap{padding:12px 0 16px}
${css}
</style></head><body><div class="wrap">
<div class="hp-faq-head"><span>${esc(HP.faqTitle)}</span><span class="hp-faq-arrow">▴</span></div>
<div class="hp-faq-body" style="margin:6px 16px 0">${faqHtml}</div>
<div class="hp-lc" style="margin-top:14px">
  <div class="hp-lc-head"><div class="hp-lc-title">${esc(HP.lucaiTitle)}</div><span class="hp-lc-close">${esc(HP.lucaiClose)} ▴</span></div>
  <div class="hp-lc-body">
    <div class="hp-lc-badge">${esc(HP.lucaiBadge)}</div>
    <div class="hp-lc-core">${esc(HP.lucaiCore)}</div>
    <div class="hp-lc-two">
      <div class="hp-lc-col"><div class="hp-lc-ct">${esc(HP.lucaiFixTitle)}</div><div class="hp-lc-cv">${esc(HP.lucaiFix)}</div></div>
      <div class="hp-lc-col"><div class="hp-lc-ct">${esc(HP.lucaiEstTitle)}</div><div class="hp-lc-cv">${esc(HP.lucaiEst)}</div></div>
    </div>
    ${stepsHtml}
    <div class="hp-lc-tip">${esc(HP.lucaiTip)}</div>
    <div class="hp-lc-go">${esc(HP.lucaiGo)}</div>
  </div>
</div>
</div></body></html>`;
fs.writeFileSync(D + '/150_help_faq_lucai.html', html, 'utf8');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 375, height: 900 }, deviceScaleFactor: 2 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.locator('.wrap').screenshot({ path: D + '/150_help_faq_lucai.png' });
  await browser.close();
  console.log('RENDER OK');
})().catch((e) => { console.error('FATAL', e.message); process.exit(1); });
