# 交叉审计裁定 · 独立双裁意见

## 疑点 B：券未填每单金额时回本段用券面折扣

### 裁定
- **是不是真问题**：✅ 是，且严重  
- **该不该修**：✅ 必修  
- **怎么修**：**方案 A**（券缺每单金额时 `back=null`）  
- **优先级**：**P0**（发版阻断级）

### 理由（来源：代码逻辑 + 场景模拟，置信度：高）

1. **逻辑矛盾已坐实**  
   - `index.js:292-306` 明确判断券无每单金额 ⇒ `equiv.ok=false` ⇒ 页面显示「需填每单金额」（正确 fail-closed）  
   - 但 `index.js:319` 在 `equiv.ok=false` 时回退到 `cv.discount`（券面折扣），**绕过了前置校验的防线**  
   - 这不是"保守估算"，而是**用错误输入（券面折扣 ≠ 实际折扣）得出方向相反的结论**

2. **业务后果不可接受**  
   - 同一活动：填 360 元 ⇒ 可做（新毛利 31.93%）；不填 ⇒ 卖越多亏越多（新毛利 −15.38%）  
   - 商户若信任「不填也能算」的默认行为，会**直接误判活动可行性**，造成实际损失  
   - `undefined` 临界值暴露了代码路径未被测试覆盖

3. **方案 B（标注"保守估算"）不可行**  
   - 券面 3.9 折 ≠ 实际 6.61 折，这不是"保守"，是**方向性错误**（本应盈利却显示巨亏）  
   - 给错误结果加免责声明，不如不给结果

### 具体改法

**代码修改**（`subpkg/tools/promo/index.js`）
```javascript
// 原 :319
const calcDiscount = (d.kind === 'voucher' && equiv && equiv.ok) ? equiv.d : cv.discount;

// 改为
const calcDiscount = (d.kind === 'voucher' && equiv && equiv.ok) 
  ? equiv.d 
  : (d.kind === 'voucher' ? null : cv.discount); // 券类缺每单金额时断路

// 原 :321-350 回本计算段
if (calcDiscount !== null) {
  const res = promoCalc({ ... });
  back = { ... };
} else {
  back = null; // 显式赋值
}
```

**守卫钉住**（`tools/check_promo_rebuild.js`）
```javascript
// 新增 A-⑥-b：券缺每单金额时回本必须为空
{
  name: 'A-⑥-b 券缺每单金额 → 回本断路',
  voucher: { face: 39, pay: 100, limit: 2 }, // 不填 avgPrice
  margin: 55,
  revenue: 8000,
  assert: (r) => {
    if (!r.equiv || !r.equiv.ok) {
      if (r.back !== null) {
        throw new Error(`券缺每单金额时 back 应为 null，实际 ${JSON.stringify(r.back)}`);
      }
    }
    return true;
  }
}
```

**变异回灌验证**：把 `calcDiscount` 强制改回 `cv.discount`，守卫应红 A-⑥-b。

---

## 疑点 C：保本 vs 保原利润流水差 0.02–0.09 元

### 裁定
- **是不是真问题**：✅ 是（显示层一致性缺陷）  
- **该不该修**：✅ 应修  
- **怎么修**：**方案 A**（保原利润档复用 `r.revenueNeededYuan`）  
- **优先级**：**P2**（非阻断，但影响专业性）

### 理由（来源：取整逻辑差异，置信度：高）

1. **一致性原则**  
   - 同档两个数字（保本流水 vs 保原利润流水）在**数学上应相等**（都是毛利率回到 g0 的临界点）  
   - 显示 31856.72 vs 31856.65 会让用户怀疑计算准确性，即使实际差额无关紧要

2. **根因清晰**  
   - `stress.js:114` 先对 `originalGross` 取整 2 位  
   - `newMarginPctExact` 是 4 位精度（`round4(g1)`）  
   - `targetRevenueForProfit` 用 4 位精度反推，遇非整除时与 `promoCalc` 的 2 位逻辑产生微小偏差

3. **方案 A 更优**  
   - `promoCalc` 已算出 `revenueNeededYuan`（保本流水），保原利润档在毛利率定义下**就是保本**  
   - 复用同一变量 ⇒ 天然一致，无需维护两套取整逻辑

### 具体改法

**代码修改**（`subpkg/tools/promo/stress.js`）
```javascript
// 原 :145-149
{
  goal: '保原利润',
  targetRevenueYuan: targetRevenueForProfit(originalGross, r.newMarginPctExact),
  ...
}

// 改为
{
  goal: '保原利润',
  targetRevenueYuan: r.revenueNeededYuan, // 直接复用保本流水
  targetRevenue: formatYuan(r.revenueNeededYuan),
  ...
}
```

**守卫补丁**（`tools/check_promo_rebuild.js` 或新建压力测试守卫）
```javascript
// 断言：保原利润档流水 === 保本流水
stress.results.forEach(r => {
  const keepProfitRow = r.scenarios.find(s => s.goal === '保原利润');
  if (keepProfitRow && keepProfitRow.targetRevenueYuan !== r.revenueNeededYuan) {
    throw new Error(`保原利润 ${keepProfitRow.targetRevenueYuan} ≠ 保本 ${r.revenueNeededYuan}`);
  }
});
```

---

## 疑点 D：恰好 10% 归 warn 还是 danger

### 裁定
- **是不是真问题**：⚠️ 半真半假（边界口径问题，非逻辑错误）  
- **该不该修**：✅ 应统一口径  
- **怎么修**：**改 `< 10` 为 `<= 10`**（恰好 10% 归 danger）  
- **优先级**：**P3**（体验优化）

### 理由（来源：风险管理惯例，置信度：中）

1. **10% 是安全阈值的边界**  
   - 原设计意图："毛利率越低越危险，留 10% 安全边际"  
   - 恰好 10% 意味着**已无额外安全边际**，应归入更严重档位

2. **餐饮实操参考**  
   - 行业普遍认为净利润 5-10% 为合理区间，毛利率 10% 对应的净利润已接近 0（扣除人力、租金、损耗）  
   - 恰好 10% 时商户**无缓冲空间**应对食材涨价、损耗等，应标记"很危险"引起重视

3. **代码层面无风险**  
   - 改 `<=` 只影响 1 个边界值的分类，不涉及计算逻辑  
   - 若保持现状也不算错，但 `<= 10` 更符合"10% 是底线"的语义

### 具体改法

**代码修改**（`subpkg/tools/promo/stress.js:136`）
```javascript
// 原
else if (r.newMarginPct < 10) verdict = danger;

// 改为
else if (r.newMarginPct <= 10) verdict = danger;
```

**守卫补丁**
```javascript
// 新增边界用例：恰好 10% → danger
{
  name: 'D-边界 新毛利恰好10%',
  discount: 50, // 假设某组合算出恰好 10%
  margin: 55,
  revenue: 8000,
  assert: (stress) => {
    const row = stress.results.find(r => r.newMarginPct === 10);
    if (row && row.verdict !== 'danger') {
      throw new Error(`新毛利 10% 应归 danger，实际 ${row.verdict}`);
    }
    return true;
  }
}
```

---

## 优先级汇总

| 疑点 | 优先级 | 阻断发版 | 修复成本 |
|------|--------|----------|----------|
| B    | P0     | ✅ 是    | 低（1 处条件 + 1 条守卫） |
| C    | P2     | ❌ 否    | 低（复用已有变量） |
| D    | P3     | ❌ 否    | 极低（1 个符号） |

**建议修复顺序**：B（立即）→ C（本轮）→ D（随版本）

---

## 分歧声明

无分歧。三条疑点均为实际缺陷，B 属逻辑严重错误（方向性误判），C/D 属体验与口径问题。若你方认为 C（< 0.1 元）或 D（边界值）"不值得改"，可单独讨论，但 **B 必须修，无商量余地**。