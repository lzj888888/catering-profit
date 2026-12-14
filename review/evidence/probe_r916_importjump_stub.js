// review/evidence/probe_r916_importjump_stub.js —— R916「导入后自动跳转」实证
//
// 李老师原话：「对于已经导入的数据，会自动跳转，这个不用自动跳转，因为有些数据日期倒错了，
//   自动跳转看的数据也不是自己想要的。」
//
// 我方假设（必须先证伪再动手）：**页面从来没调用过任何跳转 API**（已用 grep 核实：
//   pageScrollTo 只有 gotoQuadTable / gotoUnmatched 两处，都是用户点「还有 N 道」才触发）。
//   老板感受到的"自动跳转"其实是**布局骤变**：
//     导入前 bills.length===0 ⇒ 顶部导入区（一大块）显示；
//     导入后 bills.length>0  ⇒ 该块 wx:if="{{!bills.length || menuImportOpen}}" 为 false ⇒ **整块消失**
//     而 importDoneText「已导入 N 行」**正好渲染在这块里面** ⇒ 连成功提示也一起没了。
//   老板视角：点确认 → 屏幕内容整体上移（"跳了"）→ 想看的那张预览和自己的表都没了 → 只剩四象限。
//
// 验什么：
//   ① 导入成功后 bills 从 0→N 时，导入区会不会消失（消失 ⇒ 这就是"跳"的机制）
//   ② importDoneText 是否在导入区内部（在里面 ⇒ 会被一起吞掉，老板看不到"已导入 N 行"）
//   ③ month 会不会被自动改成当前月（会 ⇒ "看到的数据不是自己想要的"）
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('✅ ' + name + (extra ? ' —— ' + extra : '')); }
  else { fail++; console.log('🔴 ' + name + (extra ? ' —— ' + extra : '')); }
};

const WXML = fs.readFileSync(path.join(ROOT, 'pages/m3/dishreview/index.wxml'), 'utf8');
const JS = fs.readFileSync(path.join(ROOT, 'pages/m3/dishreview/index.js'), 'utf8');

// ① 导入区的显示条件
const gate = (WXML.match(/<view class="card2" wx:if="\{\{([^}]*bills\.length[^}]*)\}\}"/) || [])[1];
check('① 导入区的 wx:if 条件取到了', !!gate, 'wx:if="' + gate + '"');
check('① 导入区在「有账单」时默认收起（!bills.length || menuImportOpen ⇒ 导完即消失）',
  !!gate && /!bills\.length/.test(gate) && /menuImportOpen/.test(gate),
  '条件=' + gate);

// ② importDoneText 是不是渲染在这块里面
//   取法：从导入区开头到下一个 card2 结束，看 importDoneText 在不在这段里
const gateIdx = WXML.indexOf('<view class="card2" wx:if="{{!bills.length || menuImportOpen}}">');
const nextCard = WXML.indexOf('<view class="card2"', gateIdx + 10);
const block = gateIdx >= 0 ? WXML.slice(gateIdx, nextCard > 0 ? nextCard : gateIdx + 4000) : '';
check('② 「已导入 N 行」渲染在导入区**内部**（⇒ 导入区一收起，成功提示同步消失）',
  /importDoneText/.test(block),
  '块内出现 importDoneText=' + /importDoneText/.test(block));

// ③ 导入成功后 month 有没有被改
//   ⚠️ 判据必须先**剥掉注释**：本仓注释习惯写「现状：没有 …」「修法：menuImportOpen:true」，
//   裸正则会被注释里的示例代码骗成"已经改了"。这是本仓守卫的老坑（R915 踩过）。
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const confirmSeg = stripComments((JS.match(/async onMenuConfirm\(\)\s*\{[\s\S]*?\n  \},/) || [''])[0]);
const confirmFileSeg = stripComments((JS.match(/async onMenuConfirmFile\(\)\s*\{[\s\S]*?\n  \},/) || [''])[0]);
check('③ 导入成功后不擅自改 month（改了就是"看到的数据不是自己想要的"）',
  !/setData\(\{[^}]*month\s*:/.test(confirmSeg) && !/setData\(\{[^}]*month\s*:/.test(confirmFileSeg),
  'confirm 段=' + /month\s*:/.test(confirmSeg) + ', file 段=' + /month\s*:/.test(confirmFileSeg));

// ④ 页面有没有"导入成功后自动滚动/跳转"的调用
//   判据必须只看**导入那两个方法体**（全文件正则会把 gotoQuadTable 的 pageScrollTo 误算进来）
const autoScroll = /pageScrollTo/.test(confirmSeg) || /pageScrollTo/.test(confirmFileSeg);
check('④ 导入成功后没有自动滚动调用（证明"跳"不是滚动 API 造成的）',
  !autoScroll,
  'confirm 段有 pageScrollTo=' + /pageScrollTo/.test(confirmSeg)
    + ', file 段=' + /pageScrollTo/.test(confirmFileSeg));

// ⑤ 导入成功后导入区展开态是否被主动保持（不保持 ⇒ 块消失 ⇒ 界面骤变）
//   ⚠️ 正则不能要求 `setData({` 紧跟键名 —— 实际 setData 里还有 importBusy/importRows 等好几个键
const opensAfter = /menuImportOpen\s*:\s*true/.test(confirmSeg)
  || /menuImportOpen\s*:\s*true/.test(confirmFileSeg);
check('⑤ 导入成功后主动保持导入区展开（menuImportOpen:true）—— 否则整块消失 = "跳"',
  opensAfter, opensAfter ? '两条通道都已保持' : '没有 ⇒ 导入区整块消失，这就是"跳"');

console.log('\n===== R916 导入跳转页面桩：' + pass + ' 通过 / ' + fail + ' 失败 =====');
process.exit(fail ? 1 : 0);
