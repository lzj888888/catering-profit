// 按真实 WXSS 数值还原组头热区（1rpx = 0.5px，375pt 屏），画改前 vs 改后
const fs = require('fs'), path = require('path');
const { TERMS } = require('../miniprogram/i18n/terms.js');
const L = TERMS.ledger;
const show = L.itemNoteShow || '怎么填';

const panel = (title, note, head, tap) => `
<div class="col">
  <div class="cap">${title}</div>
  <div class="sub">${note}</div>
  <div class="phone">
    <div class="grp">
      <div class="ghead" style="height:${head}px">
        <span class="glabel">运营费用</span>
        <span class="noteentry" style="height:${tap}px">${show}<i class="tapbox"></i></span>
        <span class="gtog">▸</span>
      </div>
      <div class="row"><span class="name">房租</span><span class="box">22000.00</span></div>
      <div class="row"><span class="name">物业费</span><span class="box">600.00</span></div>
    </div>
  </div>
</div>`;

const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  body { margin:0; background:#f4f1ea; font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif; }
  .wrap { display:flex; gap:26px; padding:22px; align-items:flex-start; }
  .col { width:375px; }
  .cap { font-size:14px; font-weight:600; color:#1e3a5f; }
  .sub { font-size:11px; color:#8a7f6d; margin:4px 0 8px; line-height:1.5; }
  .phone { width:375px; background:#FBF8F1; border:1px solid #E7DFD0; border-radius:10px; padding:8px 12px; box-sizing:border-box; }
  .grp { background:#FFFDF8; border-radius:6px; padding:4px 12px; }
  .ghead { display:flex; align-items:center; position:relative; }
  .glabel { font-size:15px; font-weight:600; color:#2B2620; }
  .noteentry { position:relative; display:flex; align-items:center; margin-left:auto; font-size:14px; color:#1e3a5f; padding:0 8px; }
  .gtog { font-size:14px; color:#1e3a5f; }
  .tapbox { position:absolute; left:0; right:0; top:0; bottom:0; background:rgba(192,57,43,.10); border:1px dashed #c0392b; border-radius:4px; pointer-events:none; font-style:normal; }
  .row { display:flex; align-items:center; gap:6px; height:44px; border-top:1px solid #F3ECDF; }
  .name { flex:1; font-size:15px; color:#2B2620; }
  .box { width:115px; text-align:right; font-size:17px; padding:6px 9px; border:1px solid #DCD2C0; border-radius:5px; background:#FFFDF8; }
  .legend { padding:0 22px 18px; font-size:12px; color:#6b6157; }
  .legend b { color:#c0392b; }
</style></head><body>
<div class="wrap">
  ${panel('改前（R900~R903）', '组头 ≈95px，「怎么填」只有 55rpx≈27px 高', 47.5, 27.5)}
  ${panel('改后（R904）', '组头 88rpx≈44px，整个 44px 都是热区', 44, 44)}
</div>
<div class="legend">红色虚框 = 手指实际能点到的范围（<b>27px vs 44px</b>，微信建议 ≥44px）。组头总高度反而略降 3px，页面不会变长。</div>
</body></html>`;

fs.writeFileSync(path.join(__dirname, 'r904_tap.html'), html, 'utf8');
console.log('html written');
