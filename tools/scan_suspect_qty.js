/**
 * R896gl · 存量可疑用量只读扫描（三司终审：只读、不自动改）
 *
 * ⚠️ 这不是全量证明：只列"高度可疑"的定向清单。
 *    会漏掉 qty>=5、高单价原料等情况；也不分得清 qty=1克 是真 1 克（香精）还是切错的 1 斤。
 *    **交李老师人工核对，脚本绝不写库。**
 *
 * 用法（在云函数环境 / 有 db 句柄处）：
 *   const { scan } = require('./tools/scan_suspect_qty');
 *   const rows = await scan(db);
 *   console.table(rows);
 *
 * 本地无 db 时可用 --selftest 验证判据本身。
 */
'use strict';
const SUSPECT = {
  // 重量/体积单位下数量极小 + 行成本极低 ⇒ 疑似「1斤切克后没改数字」
  qtyMax: 5,
  lineCostMaxFen: 10,      // 0.10 元
  // 功夫建议：排除本次修复之后新建的卡片（修复日 2026-12-06）
  beforeTs: Date.parse('2026-12-07T00:00:00+08:00'),
};

function isSuspect(line, card) {
  const q = Number(line.qty);
  const u = String(line.qty_unit || '');
  const cost = Number(line.line_cost_fen != null ? line.line_cost_fen : line.lineNetCostFen || 0);
  if (!Number.isFinite(q) || q <= 0) return false;
  if (['克', '毫升'].indexOf(u) < 0) return false;
  if (q >= SUSPECT.qtyMax) return false;
  if (!(cost >= 0 && cost < SUSPECT.lineCostMaxFen)) return false;
  if (card && card.created_at && Number(card.created_at) >= SUSPECT.beforeTs) return false;
  return true;
}

/** 只读扫描：返回定位字段齐全的清单，不写任何库 */
async function scan(db) {
  const out = [];
  let cards = [];
  try {
    const r = await db.collection('cost_cards').where({ is_deleted: false })
      .limit(1000).get();
    cards = (r && r.data) || [];
  } catch (e) {
    return [{ error: '读取 cost_cards 失败：' + (e && e.message ? e.message : String(e)) }];
  }
  for (const card of cards) {
    let lines = [];
    try {
      const r = await db.collection('cost_card_lines')
        .where({ card_row_id: card._id || card.card_row_id, is_deleted: false })
        .limit(1000).get();
      lines = (r && r.data) || [];
    } catch (e) { continue; }
    for (const line of lines) {
      if (!isSuspect(line, card)) continue;
      // 豆包要求：补齐定位字段
      out.push({
        card_id: card._id || card.card_row_id || '',
        line_id: line._id || line.line_id || '',
        material_id: line.material_id || '',
        card_name: card.name || '',
        material_name: line.material_name || '',
        qty: line.qty,
        qty_unit: line.qty_unit,
        line_cost_yuan: (Number(line.line_cost_fen != null ? line.line_cost_fen : line.lineNetCostFen || 0) / 100).toFixed(2),
        created_at: card.created_at || 0,
        note: '定向可疑：请人工核对是否应为 斤（×500）',
      });
    }
  }
  return out;
}

// 自测：判据行为 + 脚本只读（无写库调用）
function selftest() {
  let pass = 0, failN = 0;
  const ck = (n, c) => { if (c) { pass++; console.log('  ✅ ' + n); } else { failN++; console.log('  ❌ ' + n); } };
  ck('1克 + 成本¥0.02 ⇒ 可疑', isSuspect({ qty: 1, qty_unit: '克', line_cost_fen: 2 }, {}));
  ck('500克 + 成本¥8 ⇒ 不可疑', !isSuspect({ qty: 500, qty_unit: '克', line_cost_fen: 800 }, {}));
  ck('1个 + 成本¥0.02 ⇒ 不可疑（非重量/体积）', !isSuspect({ qty: 1, qty_unit: '个', line_cost_fen: 2 }, {}));
  ck('修复后新建的卡 ⇒ 不扫（时间过滤）',
    !isSuspect({ qty: 1, qty_unit: '克', line_cost_fen: 2 }, { created_at: Date.parse('2026-12-08T00:00:00+08:00') }));
  // 去掉注释后再判（否则注释里提到这些词会命中自己）
  // 只查真实写库调用：用拼接避免断言自身的正则字面量被扫到
  const src = require('fs').readFileSync(__filename, 'utf8')
    .split('\n').filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*')
      && l.indexOf('const src') < 0 && l.indexOf('ck(') < 0).join('\n');
  const bad = new RegExp('db\\.(update|set|remove)' + '\\s*\\(', 'g').test(src)
    || new RegExp('\\.remove' + '\\s*\\(', 'g').test(src);
  ck('脚本只读：无写库调用', !bad);
  console.log('\n===== 存量扫描自测：' + pass + ' 通过 / ' + failN + ' 失败 =====');
  console.log('⚠️ 定向清单，不是全量证明；不改数据，交人工核对。');
  if (failN) process.exit(1);
}

if (require.main === module && process.argv.indexOf('--selftest') >= 0) selftest();
module.exports = { scan, isSuspect, selftest, SUSPECT };
