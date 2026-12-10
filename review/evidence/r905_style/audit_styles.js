// M1 录入页样式对账：wxml 用到的 class vs wxss 定义的类
const fs = require('fs'), path = require('path');
const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const wxml = fs.readFileSync(path.join(ROOT, 'subpkg/biz/month/input.wxml'), 'utf8');
const wxssRaw = fs.readFileSync(path.join(ROOT, 'subpkg/biz/month/input.wxss'), 'utf8');

// 1) wxml 里出现的类名（含三元里的字面量，如 'is-del-on' / 'is-bad' / 'promo' / 'on'）
const used = new Set();
// class="a b {{cond ? 'c' : ''}}"
const attrRe = /class="([^"]*)"/g;
let m;
while ((m = attrRe.exec(wxml))) {
  const raw = m[1];
  // 去掉 {{ }} 里的表达式，但先把其中的字符串字面量捞出来
  const exprs = raw.match(/\{\{[\s\S]*?\}\}/g) || [];
  exprs.forEach((e) => {
    const lits = e.match(/'([\w-]+)'/g) || [];
    lits.forEach((l) => used.add(l.replace(/'/g, '')));
  });
  const plain = raw.replace(/\{\{[\s\S]*?\}\}/g, ' ');
  plain.split(/\s+/).filter(Boolean).forEach((c) => used.add(c));
}

// 2) wxss 里定义的类（剥注释）
const wxss = wxssRaw.split('/*').map((x, i) => (i === 0 ? x : x.slice(x.indexOf('*/') + 1))).join('');
const defined = new Set();
const selRe = /([^{}]+)\{/g;
while ((m = selRe.exec(wxss))) {
  const sel = m[1];
  (sel.match(/\.[A-Za-z_][\w-]*/g) || []).forEach((c) => defined.add(c.slice(1)));
}

const missing = [...used].filter((c) => !defined.has(c)).sort();
const dead = [...defined].filter((c) => !used.has(c)).sort();
console.log('wxml 用到 class 数 =', used.size, '| wxss 定义类数 =', defined.size);
console.log('\n=== ❌ wxml 用了但 wxss 没定义（可能有视觉缺陷）===');
if (!missing.length) console.log('  （无）');
missing.forEach((c) => {
  // 出现在哪一行
  const idx = wxml.split('\n').findIndex((l) => l.indexOf(c) >= 0);
  console.log('  .' + c.padEnd(20), '首次出现行', idx + 1);
});
console.log('\n=== 🗑 wxss 定义了但 wxml 没引用（僵尸样式）===');
if (!dead.length) console.log('  （无）');
dead.forEach((c) => {
  const idx = wxssRaw.split('\n').findIndex((l) => new RegExp('[.]' + c + '[ ,{:]').test(l));
  console.log('  .' + c.padEnd(20), '定义行', idx + 1);
});
