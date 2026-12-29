# R1011 正式号 B prod 全量云函数部署证据

- 环境：cater-prod-d8ghfpb540d516bed
- 结果：**66/66 OK**（common 4 个单源改动已派生到全部函数目录，逐个带 -r）
- AppID：部署时临时切 B 号 `wxe6e6e769ce2b8b57`，完毕还原 A 号 `wx33c110dc57a9c8dc`
- `filesCount` 对账：66/66 本地≡云端；`info` 回读：66/66 `Active`，timeout 61×20 / 3×60 / 1×15 / 1×3(`initDb`)
- `initDb` 首次上 prod timeout=3s（平台默认），CI 抬到 30s 被 `-10008 invalid ip: 106.92.193.224` 拦；prod `gate()` 禁止调用 initDb，不影响业务，待控制台手抬或加 CI IP 白名单

| # | 函数 | try | 用时(s) | filesCount(本地) | packSize |
|---|---|---|---|---|---|
| 1 | adminExport | 1 | 19.9 | 30 (30) | 118.4 KB |
| 2 | adminGrantEntitlement | 1 | 16.4 | 30 (30) | 113.3 KB |
| 3 | adminInit | 1 | 18.3 | 29 (29) | 110.7 KB |
| 4 | adminLogin | 1 | 14.8 | 29 (29) | 113.2 KB |
| 5 | adminLogout | 1 | 19.8 | 29 (29) | 110.2 KB |
| 6 | adminManualOrder | 1 | 14.5 | 30 (30) | 113.4 KB |
| 7 | adminOrderList | 1 | 14.8 | 29 (29) | 109.3 KB |
| 8 | adminQueryUser | 1 | 15.9 | 30 (30) | 115.2 KB |
| 9 | adminRefreshToken | 1 | 17.1 | 29 (29) | 110.8 KB |
| 10 | adminRefundMark | 1 | 15.0 | 30 (30) | 118.1 KB |
| 11 | adminRevokeToken | 1 | 14.7 | 29 (29) | 110.3 KB |
| 12 | applyRefund | 1 | 20.1 | 29 (29) | 115.3 KB |
| 13 | archiveMonth | 1 | 17.3 | 29 (29) | 110.1 KB |
| 14 | calcAmortize | 1 | 13.6 | 30 (30) | 117.1 KB |
| 15 | calcBom | 1 | 14.3 | 30 (30) | 117.9 KB |
| 16 | calcMonthlyProfit | 1 | 14.1 | 30 (30) | 120.7 KB |
| 17 | calcSandbox | 1 | 16.2 | 30 (30) | 127.3 KB |
| 18 | checkQuota | 1 | 17.5 | 30 (30) | 110.2 KB |
| 19 | clearMonth | 1 | 14.7 | 29 (29) | 106.5 KB |
| 20 | clearSalesBills | 1 | 14.1 | 30 (30) | 110.3 KB |
| 21 | dbBackup | 1 | 14.6 | 29 (29) | 111.2 KB |
| 22 | dbHealthCheck | 1 | 14.8 | 29 (29) | 107.9 KB |
| 23 | deleteAccount | 1 | 14.7 | 28 (28) | 108.7 KB |
| 24 | detectCycle | 1 | 14.2 | 30 (30) | 108.4 KB |
| 25 | ensureCollections | 1 | 13.4 | 27 (27) | 105.7 KB |
| 26 | exportData | 1 | 26.7 | 29 (29) | 142.3 KB |
| 27 | getAiConsent | 1 | 15.9 | 30 (30) | 113.0 KB |
| 28 | getAmortSchedule | 1 | 124.4 | 30 (30) | 114.9 KB |
| 29 | getCardVersions | 1 | 14.6 | 30 (30) | 110.4 KB |
| 30 | getCostCard | 1 | 17.0 | 31 (31) | 123.3 KB |
| 31 | getDiagnosis | 1 | 17.5 | 31 (31) | 123.6 KB |
| 32 | getDishReview | 1 | 34.8 | 28 (28) | 128.0 KB |
| 33 | getLedger | 1 | 14.7 | 31 (31) | 130.8 KB |
| 34 | getMaterial | 1 | 17.5 | 30 (30) | 107.8 KB |
| 35 | getMonthList | 1 | 15.3 | 29 (29) | 106.4 KB |
| 36 | getPlan | 1 | 18.0 | 29 (29) | 108.1 KB |
| 37 | getSalesBills | 1 | 18.8 | 30 (30) | 111.9 KB |
| 38 | getShopContext | 1 | 15.1 | 30 (30) | 117.2 KB |
| 39 | getShopList | 1 | 16.3 | 28 (28) | 106.2 KB |
| 40 | grantAiConsent | 1 | 15.2 | 30 (30) | 113.8 KB |
| 41 | importSalesBill | 1 | 19.9 | 32 (32) | 176.1 KB |
| 42 | initDb | 2 | 18.8 | 29 (29) | 117.9 KB |
| 43 | manageShop | 1 | 15.2 | 30 (30) | 120.8 KB |
| 44 | memberAccept | 1 | 14.7 | 27 (27) | 104.4 KB |
| 45 | memberInvite | 1 | 15.2 | 27 (27) | 104.9 KB |
| 46 | memberManage | 1 | 13.7 | 27 (27) | 104.6 KB |
| 47 | payCallback | 1 | 16.5 | 30 (30) | 111.5 KB |
| 48 | payCreateOrder | 1 | 15.2 | 31 (31) | 110.3 KB |
| 49 | payExpireNotify | 1 | 16.6 | 30 (30) | 107.0 KB |
| 50 | payOrderList | 1 | 17.7 | 30 (30) | 106.1 KB |
| 51 | payQueryEntitlement | 1 | 17.0 | 30 (30) | 108.2 KB |
| 52 | payRenew | 1 | 14.0 | 30 (30) | 106.8 KB |
| 53 | purgeDeletedData | 1 | 16.0 | 29 (29) | 114.2 KB |
| 54 | revokeAiConsent | 1 | 17.8 | 30 (30) | 111.3 KB |
| 55 | saveAsset | 1 | 14.6 | 30 (30) | 118.8 KB |
| 56 | saveCostCard | 1 | 17.1 | 30 (30) | 136.0 KB |
| 57 | saveDishMapping | 1 | 16.6 | 30 (30) | 118.3 KB |
| 58 | saveLedger | 1 | 18.0 | 30 (30) | 123.2 KB |
| 59 | saveMaterial | 1 | 16.4 | 30 (30) | 110.5 KB |
| 60 | savePlan | 1 | 14.7 | 31 (31) | 121.6 KB |
| 61 | saveShopSetting | 1 | 14.4 | 30 (30) | 115.8 KB |
| 62 | smokeTest | 1 | 14.5 | 27 (27) | 109.1 KB |
| 63 | submitFeedback | 1 | 14.6 | 27 (27) | 104.2 KB |
| 64 | syncCostCard | 1 | 15.6 | 30 (30) | 123.7 KB |
| 65 | verifyTangshi | 1 | 14.4 | 27 (27) | 105.0 KB |
| 66 | xpayNotify | 1 | 15.0 | 30 (30) | 127.0 KB |
