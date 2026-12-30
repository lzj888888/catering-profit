// 按真实 terms.js + pages/showcase/index.wxss 渲染最终「一封信 + 适合谁」样图
// rpx 按 375pt 屏宽换算：1rpx = 0.5px
const fs = require('fs');
const path = require('path');
const { chromium } = require('C:/Users/lzj/.workbuddy/binaries/node/workspace/node_modules/playwright');

const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const D = ROOT + '/review/evidence/r1018_pay_probe';
const TERMS = require(ROOT + '/miniprogram/i18n/terms.js').TERMS.card;
let css = fs.readFileSync(ROOT + '/pages/showcase/index.wxss', 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/([\d.]+)rpx/g, (_, n) => (Number(n) * 0.5).toFixed(2) + 'px');

const letter = TERMS.showcaseLetter;
const fit = TERMS.showcaseFit;
const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const paras = letter.paras.map((p, i) => {
  const cls = 'sc-letter-p' + (i === 0 ? ' sc-letter-lead' : (i === 2 ? ' sc-letter-pull' : ''));
  return `<view class="${cls}">${p.strong ? `<text class="sc-letter-strong">${esc(p.strong)}</text>` : ''}${esc(p.text)}</view>`;
}).join('');
const items = fit.items.map((x) =>
  `<view class="sc-fit-item"><text class="sc-fit-no">${esc(x.no)}</text><view class="sc-fit-bd"><view class="sc-fit-tag">${esc(x.tag)}</view><view class="sc-fit-desc">${esc(x.desc)}</view></view></view>`
).join('');

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;background:#F7F2E6;color:#3A332B}
view,text{display:block}
.sc-letter-wrap{padding:0 18px}
${css}
</style></head><body>
<div class="sc-letter-wrap" style="padding-top:14px">
  <div class="sc-letter">
    <div class="sc-eyebrow">${esc(letter.eyebrow)}</div>
    <div class="sc-letter-cap">${esc(letter.cap)}</div>
    ${paras}
    <div class="sc-letter-sign">${esc(letter.sign)}</div>
  </div>
  <div class="sc-fit">
    <div class="sc-eyebrow">${esc(fit.eyebrow)}</div>
    <div class="sc-fit-cap">${esc(fit.cap)}</div>
    ${items}
  </div>
</div>
</body></html>`;
fs.writeFileSync(D + '/131_showcase_sample.html', html, 'utf8');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 375, height: 900 }, deviceScaleFactor: 2 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.locator('.sc-letter-wrap').screenshot({ path: D + '/131_showcase_final_sample.png' });
  await browser.close();
  console.log('RENDER OK', D + '/131_showcase_final_sample.png');
})().catch((e) => { console.error('FATAL', e.message); process.exit(1); });
