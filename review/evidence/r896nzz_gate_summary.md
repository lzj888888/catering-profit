# R896nzz 门禁证据摘要（2026-12-09）

> 完整日志 `review/evidence/r896nzz_verify8.log`（15268 行）保留在本地、不入库（沿用本仓近期证据日志惯例）。
> 本文件只摘录机器输出原行，不改写结论。

- 命令：`node verify_all.js`
- **RC=0**，`===== 总览：375/375 套件通过 =====`，真 FAIL=0
- `  [suite-count-claims] ✅ PASS  (✅ 11 条 / 段 7)`
- `  [suite-assert-counts] ✅ PASS  (✅ 160 条 / 段 7)`
- `  [takeaway-net] ✅ PASS  (✅ 21 条 / 段 1)`
- `  [m1-indicator-view] ✅ PASS  (✅ 54 条 / 段 10)`
- `  [dish-mapping-write] ✅ PASS  (✅ 50 条 / 段 9)`
- `  [line-endings] ✅ PASS  (✅ 1 条 / 段 1)`
- `  [takeaway-net-behavior] ✅ PASS  (✅ 26 条 / 段 7)`

单独长跑复核（该套件逐个真跑上百个脚本，超过常规时限，故另跑一次）：
- `node tools/check_suite_assert_counts.js` → RC=0，`套件断言数口径守卫结果：160 通过 / 0 失败`
- 本地日志 `review/evidence/r896nzz_sac2.log`（328 行，不入库）

取证过程中的两次失败及修复（留痕，防后来人误判为一直绿）：
1. `r896nzz_verify6.log` → 373/375：`m1-indicator-view` B-② 红，因新增注释里写了「100%」触发「结果页禁止硬编码数字+%」；连带 `suite-assert-counts` 红。改注释措辞后转绿。
2. `r896nzz_verify7.log` → 374/375：仅 `suite-assert-counts` 红，4 条均为上轮撤测试时重启键「套件断言数口径（唯一声明处）」未同步（194→181 / 15→12 / 51→50 / 删两个已删 key）。同步后 160/0 绿。
3. `r896nzz_verify8.log` → **375/375 RC=0**（最终）。
