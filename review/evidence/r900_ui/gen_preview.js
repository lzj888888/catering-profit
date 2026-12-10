// 按真实 WXSS 数值离线还原「改前 vs 改后」费用段版面（1rpx = 0.5px，375px 屏）
const fs = require('fs'), path = require('path');
const { TERMS } = require('../miniprogram/i18n/terms.js');
const L = TERMS.ledger;
const NOTES = L.expenseItemNotes || {};
const ROWS = [
  { name: '房租', amt: '5000.00' },
  { name: '物业费', amt: '800.00' },
  { name: '水费', amt: '320.00' },
  { name: '电费', amt: '1,280' },   // 故意带逗号，演示就地标红
];

const page = (title, body, note) => `
<div class="col">
  <div class="cap">${title}</div>
  ${note ? `<div class="sub">${note}</div>` : ''}
  <div class="phone">${body}</div>
</div>`;

// —— 改前（R899 两行 + 行内注释）——
const oldBody = `
<div class="grp">
  <div class="ghead"><span class="glabel">运营费用</span><span class="gtog">▾</span></div>
  ${ROWS.map((r) => `
  <div class="sb">
    <div class="l1"><span class="fixed">${r.name}</span></div>
    <div class="l2">
      <span class="amtlbl">金额（元）</span>
      <span class="box${r.amt.indexOf(',') >= 0 ? ' bad' : ''}">${r.amt}</span>
    </div>
    ${NOTES[r.name] ? `<div class="expnote">${NOTES[r.name]}</div>` : ''}
  </div>`).join('')}
  <div class="ops"><span class="pill">+ 添加细项</span><span class="pill">- 删除细项</span></div>
</div>`;

// —— 改后（R900 单行 + 注释收进组头）——
const newBody = `
<div class="grp">
  <div class="ghead">
    <span class="glabel">运营费用</span>
    <span class="noteentry">怎么填</span>
    <span class="gtog">▾</span>
  </div>
  ${ROWS.map((r) => `
  <div class="sb1">
    <div class="srow">
      <span class="name">${r.name}</span>
      <span class="box1${r.amt.indexOf(',') >= 0 ? ' bad' : ''}">${r.amt || '金额'}</span>
    </div>
    ${r.amt.indexOf(',') >= 0 ? `<div class="badtip">带逗号，改成纯数字</div>` : ''}
  </div>`).join('')}
  <div class="ops"><span class="pill">+ 添加细项</span><span class="pill">- 删除细项</span></div>
</div>`;

const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>
  body { margin:0; background:#f4f1ea; font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif; }
  .wrap { display:flex; gap:28px; padding:24px; align-items:flex-start; }
  .col { width:375px; }
  .cap { font-size:14px; font-weight:600; color:#1e3a5f; margin-bottom:6px; }
  .sub { font-size:11px; color:#8a7f6d; margin-bottom:8px; line-height:1.5; }
  .phone { width:375px; background:#FBF8F1; border:1px solid #E7DFD0; border-radius:10px; padding:12px; box-sizing:border-box; }

  /* 组标题：app.wxss .g-label 30rpx/600, .group-head */
  .ghead { display:flex; align-items:center; gap:8px; padding:6px 0; }
  .glabel { font-size:15px; font-weight:600; color:#222; }
  .gtog { font-size:14px; color:#1e3a5f; margin-left:auto; }
  .noteentry { font-size:13px; color:#1e3a5f; margin-left:auto; }   /* 26rpx */

  /* ===== 改前：sub-block 两行（input.wxss 原值）===== */
  .sb { padding:5px 0; border-top:1px solid #F3ECDF; }              /* 10rpx */
  .l1 { display:flex; align-items:center; gap:5px; }
  .fixed { flex:1; font-size:15px; color:#2B2620; padding:5px 0; }  /* 30rpx, padding 10rpx */
  .l2 { display:flex; align-items:center; gap:7px; margin-top:4px; }/* gap14 margin8 */
  .amtlbl { font-size:14px; color:#776C5E; }                        /* 28rpx */
  .box { flex:1; text-align:right; font-size:17px; padding:6px 9px;  /* 34rpx, 12/18rpx */
         border:1px solid #DCD2C0; border-radius:5px; background:#FFFDF8; }
  .expnote { font-size:14px; color:#776C5E; padding:1px 0 3px 10px; line-height:1.5; }

  /* ===== 改后：sub-block-1line 单行 ===== */
  .sb1 { padding:3px 0; }                                           /* 6rpx */
  .srow { display:flex; align-items:center; gap:6px; min-height:44px; } /* 88rpx 触控红线 */
  .name { flex:1 1 auto; min-width:0; font-size:15px; color:#2B2620; padding:5px 0; }
  .box1 { flex:0 0 115px; text-align:right; font-size:17px; padding:6px 9px;  /* 230rpx=115px */
          border:1px solid #DCD2C0; border-radius:5px; background:#FFFDF8; }
  .box.bad, .box1.bad { border-color:#c0392b; background:#fdf1ef; }
  .badtip { font-size:13px; color:#c0392b; padding:1px 0 3px 10px; }

  .ops { display:flex; gap:8px; padding:4px 0 8px; }
  .pill { flex:1; text-align:center; font-size:13px; color:#1e3a5f;
          border:1px solid #d8e0ea; border-radius:22px; padding:8px 0; background:#fff; }
</style></head><body>
<div class="wrap">
  ${page('改前 · R899', oldBody, '每项 2 行（名字 / 金额），再挂 1-2 行注释')}
  ${page('改后 · R900', newBody, '每项 1 行（名字 + 金额并排），注释收进组头「怎么填」')}
</div></body></html>`;

const out = path.join(__dirname, 'r900_preview.html');
fs.writeFileSync(out, html, 'utf8');
console.log('written', out);
