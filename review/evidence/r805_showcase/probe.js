// R805：四屏亮点页行为验证（页面桩真跑）
const path = require('path');
const ROOT = path.resolve(__dirname, '../../..');
let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) { pass++; console.log('  ✅ ' + n + (d ? ' —— ' + d : '')); } else { fail++; console.log('  ❌ ' + n + (d ? ' —— ' + d : '')); } };

const navs = [];
global.wx = { switchTab: (o) => navs.push(o.url), navigateTo: (o) => navs.push(o.url) };
let cfg = null;
global.Page = (c) => { cfg = c; };
require(path.join(ROOT, 'pages/showcase/index.js'));
const s = Object.assign({}, cfg, { data: JSON.parse(JSON.stringify(cfg.data)) });
s.setData = (p) => Object.assign(s.data, p);
s.onLoad();

console.log('=== 四屏内容 ===');
ok('① 4 屏', s.data.slides.length === 4, String(s.data.slides.length));
ok('② 每屏 3 条亮点', s.data.slides.every((x) => x.points.length === 3));
ok('③ 首屏从第 1 屏开始', s.data.cur === 0);

console.log('\n=== 翻页 ===');
s.onNext(); ok('④ 下一屏 → 1', s.data.cur === 1, String(s.data.cur));
s.onPrev(); ok('⑤ 上一屏 → 0', s.data.cur === 0, String(s.data.cur));
s.onPrev(); ok('⑥ 首屏再上一屏不越界', s.data.cur === 0, String(s.data.cur));
s.onNext(); s.onNext(); s.onNext(); ok('⑦ 末屏停在 3', s.data.cur === 3, String(s.data.cur));
s.onNext(); ok('⑧ 末屏再下一屏不越界', s.data.cur === 3, String(s.data.cur));

console.log('\n=== 开始使用 ===');
s.onStart(); ok('⑨ 回首页', navs[navs.length - 1] === '/pages/index/index', navs.join(','));

console.log('\n=== 无竞品名 ===');
const all = JSON.stringify(s.data.slides);
ok('⑩ 文案未点名竞品', !/美团|银豹|客如云|天财商龙/.test(all));

console.log('\n===== R805 探针：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail === 0 ? 0 : 1);
