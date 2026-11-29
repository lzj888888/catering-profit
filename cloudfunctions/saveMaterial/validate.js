// cloudfunctions/saveMaterial/validate.js —— 入参校验（纯函数）。
// 契约（core/10 §3）：saveMaterial 入参 { shop_id, material:{...}, client_request_id }。
// 金额铁律（R27）：purchase_price_fen 必须 JSON number（整数分），字符串一律 INVALID_PARAM。
const { ERROR_CODES } = require('./common');

function validateInput(event) {
  const err = (m) => ({ error: ERROR_CODES.INVALID_PARAM, msg: m });
  if (!event || typeof event !== 'object') return err('event 必须是对象');
  const src = event.input || event;
  if (typeof src.shop_id !== 'string' || !src.shop_id) return err('shop_id 必须是非空字符串');

  const m = src.material;
  if (!m || typeof m !== 'object') return err('material 必须是对象');

  // M3.7/M3.2（批次 P0）：软删分支 —— _delete=true 时只校验 id，跳过 name/价格等必填。
  if (m._delete === true) {
    if (typeof m.id !== 'string' || !m.id) return err('删除原料需提供 material.id');
    return {
      error: null,
      shop_id: src.shop_id,
      material: { id: m.id, _delete: true, name: '', purchase_price_fen: 0, convert_factor: 1, yield_rate: 100, is_virtual: false },
      input: { client_request_id: src.client_request_id || '' },
    };
  }

  if (typeof m.name !== 'string' || !m.name.trim()) return err('material.name 必须是非空字符串');

  // 采购单价：分整数
  const purchasePriceFen = m.purchase_price_fen;
  if (typeof purchasePriceFen !== 'number' || !Number.isInteger(purchasePriceFen) || purchasePriceFen < 0) {
    return err('material.purchase_price_fen 必须是非负整数分（JSON number，字符串不接受）');
  }
  // 换算系数：>0 的有限数
  const convertFactor = m.convert_factor;
  if (typeof convertFactor !== 'number' || !(convertFactor > 0) || !isFinite(convertFactor)) {
    return err('material.convert_factor 必须是 >0 的有限 number');
  }
  // 出成率：>0
  const yieldRate = m.yield_rate;
  if (typeof yieldRate !== 'number' || !(yieldRate > 0) || !isFinite(yieldRate) || yieldRate > 100) {
    return err('material.yield_rate 必须是 (0,100] 的 number（%）');
  }

  return {
    error: null,
    shop_id: src.shop_id,
    material: {
      id: (typeof m.id === 'string' && m.id) ? m.id : '',   // 为空 → 新增；非空 → 编辑
      name: m.name.trim(),
      brand_spec: (typeof m.brand_spec === 'string') ? m.brand_spec : '',
      purchase_unit: (typeof m.purchase_unit === 'string') ? m.purchase_unit : '斤',
      // 🔴 R792：基准单位（老板换算那一栏选的是克还是个）—— 库里原来只有 convert_factor，
      //   单位信息无处可存 ⇒ 回填只能拿 baseWordOf(采购单位) 猜，把「件」硬当成「个」。
      //   缺省空串 = 老数据，回填回落原逻辑（行为不变）。
      base_unit: (typeof m.base_unit === 'string') ? String(m.base_unit).trim() : '',
      // 🔴 R798：老板原始录入的「20 斤」留痕（convert_factor 只是折算后的 10000 克）。
      //   没有它，老板回头没法核对「当时到底填的是 20 斤还是 2 斤」。
      entry_qty: (typeof m.entry_qty === 'number' && isFinite(m.entry_qty) && m.entry_qty > 0) ? m.entry_qty : 0,
      entry_unit: (typeof m.entry_unit === 'string') ? String(m.entry_unit).trim() : '',
      purchase_price_fen: purchasePriceFen,
      convert_factor: convertFactor,
      yield_rate: yieldRate,
      is_virtual: !!m.is_virtual,
      // M3.30（批次 P0）：三可选字段，类型兜底，不设必填
      category: (typeof m.category === 'string') ? m.category : '',
      aliases: (typeof m.aliases === 'string') ? m.aliases : '[]',
      remark: (typeof m.remark === 'string') ? m.remark : '',
      // M3.20（批次 B 收尾）：std_key 可选、原样接受（云端不校验词库；类型兜底，不设必填）
      std_key: (typeof m.std_key === 'string') ? m.std_key : '',
    },
    input: { client_request_id: src.client_request_id || '' },
  };
}

module.exports = { validateInput, ERROR_CODES };