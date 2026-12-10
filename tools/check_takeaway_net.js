// tools/check_takeaway_net.js —— R896nzz · 外卖录入「只填实收」守卫（替代 selftest_r85）
//
// 背景：R896nzz 删掉 gross 三框 / 智能粘贴 / 订单数，外卖收入 = 本月卖出订单、平台扣完费用后
//   商家应得的净收入（不按银行到账）。旧的 selftest_r85（171 条）在测已删的分项模式，已撤。
//   ⚠️ 上一版注释写「三家定稿」不成立：豆包主张分平台说明、功夫主张统一说，当时两家对立；
//      2026-12-09 实证复核后收敛为「统一口径 + 跨月兜底 + 不写死平台导航」。
//   本文件只守**静态口径**：平台名单源、net 单框、统一文案、粘贴/费用项已删；
//   保存回读与净额不双扣由 check_takeaway_net_behavior.js 真跑页面源码验证。
//
// 运行：node tools/check_takeaway_net.js

const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
let pass = 0, failN = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`✅ ${name}${detail ? '  (' + detail + ')' : ''}`); }
  else { failN++; console.log(`❌ ${name}${detail ? '  (' + detail + ')' : ''}`); }
}

const { TERMS } = require(path.join(ROOT, "miniprogram/i18n/terms.js"));
const tw = TERMS.ledger.income.find((g) => g.category === "takeaway");
const PLATFORMS = (tw && tw.items) || [];
const TM = TERMS.ledger.takeawayMode || {};
const inputJs = fs.readFileSync(path.join(ROOT, "subpkg/biz/month/input.js"), "utf8");
const inputWxml = fs.readFileSync(path.join(ROOT, "subpkg/biz/month/input.wxml"), "utf8");
const takeawaySrc = fs.readFileSync(path.join(ROOT, "utils/takeaway.js"), "utf8");

// ── N1 平台名单源 ──
check("N1 平台清单 = 4 个（美团/淘宝闪购/京东/其他外卖）", PLATFORMS.length === 4, PLATFORMS.join("/"));
check("N1b 页面不硬编码平台字面量（除 terms）",
  !/美团外卖|淘宝闪购|京东外卖/.test(inputJs.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "")));

// ── N2 net 是唯一录入方式 ──
check("N2 录入页有 net 净额框（onSubAmount + twNetPh）",
  inputWxml.includes('bindinput="onSubAmount"') && inputWxml.includes("t.twNetPh"));
check("N2b gross 三框已删（无 goods/pack/subsidy 输入）",
  !/data-field="goods"|data-field="pack"|data-field="subsidy"/.test(inputWxml));
check("N2c 模式选择器已删（无 takeoutTrack 分支）",
  !inputWxml.includes("takeoutTrack") && !inputJs.includes("this.data.takeoutTrack"));
check("N2d 订单数输入框已删（无 dine-qty）",
  !inputWxml.includes("dine-qty") && !inputWxml.includes("twOrdersPh"));

// ── N3 智能粘贴已删 ──
check("N3 粘贴入口已删（无 paste-btn / openPaste）",
  !inputWxml.includes("paste-btn") && !inputJs.includes("openPaste"));
// 🔴 R897：判据从「导出面收口」升级为「函数体也不许复活」。
//   原判据只查 `module.exports` 之后那段里没有 extractPaste / pasteFillValue ——
//   但 R896nzz 之后那 19 个函数**整体已无调用方**，`settleSummary` 也不再被 result.js 调，
//   留着函数体就是"读代码以为分项/粘贴还在"的假象（李老师真机反馈"好多都没实现"的同族根因）。
//   ⇒ R897 把函数体物理删除，本判据改为**全文不得出现这些符号**（含注释以外的代码），
//     并加一条反向腿：filledLabel 必须仍在（防删过头把唯一在用的函数也删了）。
const TAKEAWAY_DEAD_FNS = [
  "pickTakeawayMode", "takeawayModeKey", "snapshotDetail", "restoreDetail",
  "subtotalOf", "qtyTotal", "perOrderYuan", "extractPaste", "stripNonMoney",
  "firstNumber", "pasteFillValue", "pasteFilledFromTotal", "subsidyTotal",
  "expectedReceivable", "reconcile", "mkByPlatTotal", "mkByPlatFilled", "settleSummary",
];
const revived = TAKEAWAY_DEAD_FNS.filter((fn) => new RegExp("\\b" + fn + "\\b").test(takeawaySrc));
check("N3b 外卖分项/粘贴/配平函数体已物理删除（不得复活）",
  revived.length === 0, revived.length ? "复活: " + revived.join(",") : "18 个全无");
check("N3c 反向腿：filledLabel 仍在（防删过头）",
  /function\s+filledLabel\s*\(/.test(takeawaySrc)
  && /module\.exports\s*=\s*\{\s*filledLabel\s*,?\s*\}/.test(takeawaySrc));

// ── N4 费用项已删（防双扣） ──
const expNames = TERMS.ledger.expense.flatMap((g) => g.items || []);
["外卖平台佣金", "外卖配送服务费", "外卖活动补贴", "外卖配送补贴"].forEach((n) => {
  check(`N4 费用项「${n}」已删（净额口径下不得再扣一次）`, expNames.indexOf(n) < 0);
});
check("N4b 「包装耗材」已加（外卖餐盒/打包袋）", expNames.indexOf("包装耗材") >= 0);

// ── N5 统一口径（R896nzz 实证收敛：不写死平台菜单 / 字段名）──
const SHOWN = [TM.secTitle, TM.netPh, TM.netHint, TM.totalAutoHint, TM.boundaryNote, TM.periodNote];
// 🔴 P2 审计收口：原 N5b 扫源码全文，纯注释里出现 platformHints 也会被喂红（R85 已证伪短语同族）。
//   改成剥注释后扫，只判「代码里还有没有真的引用」；断言数不变。
const stripJsComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
const inputJsCode = stripJsComments(inputJs);
const inputWxmlCode = inputWxml.replace(/<!--[\s\S]*?-->/g, '');
check("N5 platformHints 已删（4 段未核验的平台导航）", TM.platformHints === undefined);
check("N5b 页面不再逐平台挂「去哪儿抄」提示（剥注释后扫）",
  !/platformHints/.test(inputJsCode) && !/tw-plat-hint|r\.hint/.test(inputWxmlCode));
check("N5c 统一口径句含四要素（本月卖出 / 扣完费用 / 不按到账 / 耗材走费用端）",
  /本月卖出/.test(TM.netHint || "") && /扣完/.test(TM.netHint || "") &&
  /不按银行到账/.test(TM.netHint || "") && /费用里/.test(TM.netHint || ""));
check("N5d 占位符中性（不含「结算 / 到账」）且仍绑定 twNetPh",
  !/结算|到账/.test(TM.netPh || "") && inputWxml.includes("t.twNetPh"));

// ── N6 归月与跨月兜底（不串月）──
check("N6 归月句按本月卖出、不按银行到账",
  /本月卖出/.test(TM.periodNote || "") && /不按银行到账/.test(TM.periodNote || ""));
check("N6b 兜底句要求每月取数位置一致 + 允许跨月差几天",
  /同一个位置取数/.test(TM.totalAutoHint || "") && /跨月/.test(TM.totalAutoHint || ""));
check("N6c 所有对客展示文案不得再出现「结算金额 / 实际到账」",
  SHOWN.every((t) => typeof t === "string" && !/结算金额|实际到账/.test(t)));

// ── N7 net 铺全平台（修「只给一行空」的 bug）──
check("N7 mk() 对 takeaway 铺全平台",
  /d\.category === 'takeaway'/.test(inputJs) && /d\.items \|\| \[\]\)\.map/.test(inputJs));

console.log(`\n===== 外卖 net 口径守卫：${pass} 通过 / ${failN} 失败 =====`);
process.exit(failN === 0 ? 0 : 1);
