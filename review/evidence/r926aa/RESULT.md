# R926aa 数据核实：批量预制 → 引用 → 单位换算（全链路真跑）

日期：2026-12-16 01:30 · 提交基线 c2f7cbf · 生产模块直调（validate / service / units / dishTemplates），不手写第二套公式。

## 跑法
```
node review/evidence/r926aa/_probe_unit_chain.js    # 28 项：保存校验→快照→算成本→虚拟原料→引用→换算→改价
node review/evidence/r926aa/_probe_page_apply.js    # 8 项：页面真跑套用 7 个新模板，单位自动带出
node cloudfunctions/saveCostCard/selftest.js        # 44/44
node cloudfunctions/syncCostCard/selftest.js        # 9/9
node cloudfunctions/getCardVersions/selftest.js     # 38/38
```

## 结果（全绿）

### 1) 260 斤牛油底料（模板 15 行 ×26 倍）
- validate 通过：`mode=B`、`batchUnit=斤`、`batchOutput=260`
- 快照 15 行均有 net_unit_cost / convert_factor（原料按 元/斤 convert=500）
- 整批成本 **5540.60 元** ÷ 260 斤 = **21.31 元/斤**
- 虚拟原料字段：`purchase_unit=斤`、`convert_factor=500`、`base_unit=克`、`net_unit_cost=426 万分/g`（=21.30元/斤）
- **旧「份」不再出现**（已部署 R926z 后的 saveCostCard/getCostCard/getCardVersions/syncCostCard/exportData 5/5）

### 2) 新卡引用虚拟原料（单位换算）
| 引用用量 | 折算基准克 | 算得成本 |
|---|---|---|
| 1 斤 | 500g | 21.30 元 |
| 10 两 | 500g | 21.30 元 |
| 500 克 | 500g | 21.30 元 |
| 0.5 斤 | 250g | 10.65 元 |
| 1 两 | 50g | 2.13 元 |

1斤 = 10两 = 500克 完全一致；与整批每斤成本 21.31 元仅 1 分舍入差。

### 3) 毫升类：自制复合调味油 2500ml
- 整批 37.14 元 → 虚拟原料 `purchase_unit=毫升`、`convert=1`、`base_unit=毫升`、`net=149 万分/ml`
- 引用 **300ml = 4.47 元**（与整批比例一致）

### 4) 旧口径 & 边界
- 缺 `batch_unit`（旧卡）→ `purchase_unit=份`、`net=unitCostFen×100`（旧行为不变）；validate 回传 `batchUnit=份`
- 非法单位「吨」→ `INVALID_PARAM`
- 改价重存：整批 5540.60→6580.60 元，net 426→506，引用 1 斤 21.30→25.30 元
- 精度：3000.12 元 / 500 斤（克价 120 万分/g）→ 引用 250g = 3.00 元（按份取整会错，现已对）

### 5) 页面真跑（edit.js stub 原样 require）
- 套用 自制牛油底料/自制火锅油/自制番茄底料/自制辣椒油 → calcMode=B、单位=斤、产出量自动带出
- 套用 自制羊肉汤/自制复合调味油 → 单位=毫升、产出量自动带出
- 套用 重庆火锅打锅 → calcMode=A（一锅一份），12 行手工行、价格全空（R138 红线）
