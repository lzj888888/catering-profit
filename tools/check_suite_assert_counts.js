/**
 * check_suite_assert_counts.js —— 套件断言数口径守卫（R107，round73）
 *
 * 背景（同族病第 15 例，与 round69 第 13 例「验收自检通过数 48 vs 41」同型、且是它的**泛化**）：
 *   仓内多处 .md 把各套件的断言数写成**创建时**的值，而这些套件此后一直在加断言：
 *     · `tools/selftest_ui_fix.js`    文档 27  → 实跑 **31**
 *     · `tools/selftest_batch8b.js`   文档 48  → 实跑 **104**
 *     · `tools/selftest_batch8c.js`   文档 56  → 实跑 **57**
 *   （其余 `selftest_ad_gates` 24 / `check_ios_pay` 6 / `check_env_ready` 11 与文档一致 ⇒ 未漂移）
 *   round69 的 R105 只守住了 `verify_seed_data` **一个**脚本，其余套件仍是零守卫的人工面。
 *
 * 后果（为什么必须守，与第 13 例同）：断言数是**下界** —— 写成 27 而实跑 31 时，
 *   删掉 4 条断言文档仍说「27 条符合预期」 ⇒ 4 条断言静默丢失而门禁照旧判绿。
 *
 * 判据（四条腿）：
 *   ① 实算单源：**实跑**每个套件脚本并解析其 stdout 的 `N 通过 / M 失败`（不抄字面量，fail-closed，rc≠0 即红）。
 *   ② 唯一声明处：`★知识存储点` 内的语义标记 `套件断言数口径（唯一声明处）`，一行列出 `key`=N。
 *   ③ 声明 ≡ 实跑：逐个 key 比对（缺 key / 多 key / 值不符皆红）。
 *   ④ 前提守卫（证明本守卫不是恒真）：实跑集合非空且 ≥6 个；历史面确有旧值命中（排除面没打错）。
 *
 * ⚠️ 已知坑的对应处理：
 *   · 坑⑭/⑯ 裸扫数字必误杀：当前态引用面只作**弱面**打印 ⚠️ 明示、不判红；硬判据只认唯一声明处。
 *   · 坑⑱ `git ls-files` 只扫 index：扫描面一律**工作树递归**，不用 git。
 *   · 坑⑮ 标记词自指：声明行只允许 1 处（A7 单源不扩散），且扫描面排除 `tools/`（守卫自身）。
 *   · CJK 路径：重启键文件名以 `★知识存储点` 前缀在 `specs/dev-specs/` 下实找，不硬编码全名。
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const NODE = process.execPath;
const DECL_MARK = '套件断言数口径（唯一声明处）';
const SPEC_DIR = path.join(ROOT, 'specs', 'dev-specs');

// 受守套件：全部来自 verify_all.js 的 SUITES，实跑即取真值
const CASES = [
  { key: 'selftest_ui_fix', rel: 'tools/selftest_ui_fix.js' },
  { key: 'selftest_ad_gates', rel: 'tools/selftest_ad_gates.js' },
  { key: 'selftest_batch8b', rel: 'tools/selftest_batch8b.js' },
  { key: 'selftest_batch8c', rel: 'tools/selftest_batch8c.js' },
  { key: 'check_ios_pay', rel: 'tools/check_ios_pay.js' },
  { key: 'check_env_ready', rel: 'tools/check_env_ready.js' },
  // R85 扩面（round85）：外卖段自测原不在受守集合内 ⇒ 本轮实测 60 条而文档写 43 条、零守卫；
  //   与 round73 立本守卫的根因同族（文档写低 = 下界保护失效）⇒ 纳入。
  // R115 扩面（round86）：主题色单源守卫同批纳入 —— 该守卫初版 A3-③ 即被变异 M3 判出**恒真断言**
  //   （声称「防 EXTS 被改小」而实现恒真）⇒ 断言数必须受守，否则「改小扫描面/删断言」静默通过。
  { key: 'check_theme_color', rel: 'tools/check_theme_color.js' },
  // 坑⑱ 元守卫（round87）：SUITES 覆盖守卫自身**不在受守集合内** ⇒ 它 round86 断言数 8→10 无人校验，
  //   而它恰恰是「防判据漏挂 SUITES」的元守卫（第 4 例）；删它一条断言就少守一类漏挂 ⇒ 纳入下界保护。
  { key: 'check_suite_coverage', rel: 'tools/check_suite_coverage.js' },
  // R119 扩面（round92）：金额框同行守卫同批纳入 —— 它守「金额框被同层元素挤窄」这个已复发三次的布局病，
  //   而 A3 的下界护栏与 A4 的正负样本正是它的「非恒真」证明；断言数不受守则改小下界同样无人知。
  { key: 'check_amount_input_row', rel: 'tools/check_amount_input_row.js' },
  // R120 扩面（round93）：粘贴形态用例表守卫同批纳入 —— 它的 A0 表宽护栏（用例条数/B 组 ≥4/C 组 ≥3）
  //   与 A6 前提证明正是「非恒真」的凭据；断言数不受守则「删掉 A0 一道护栏 + 从表里删 5 条用例」
  //   就等于把守卫悄悄改小，而门禁照旧判绿（与 round73 立本守卫的根因同族）。
  // R121 扩面（round97）：费用项清单守卫同批纳入 —— 它的 E5 下界护栏（总项数 ≥20 / 每类 ≥2）与
  //   E6 前提证明正是「非恒真」的凭据；断言数不受守则「删掉下界 + 删一处副本比对」同样静默通过。
  // R298 扩面：新增 E8 语义锚点真单源（4 条：声明 / ∈ 清单 / 被引用 / 判据自证）⇒ 17 → 21。
  { key: 'check_expense_item_seed', rel: 'tools/check_expense_item_seed.js' },      // 21 条
  // R123 扩面（round100）：WXML 结构完整性守卫同批纳入 —— 它是**唯一有两个独立判据**的守卫
  //   （A 裸属性行 / B 标签配平），删掉其中任一条 ⇒ 实跑通过数 2→1，**仍 > 0**
  //   ⇒ A0-② 的「通过数为 0」下界抓不到，只有本守卫的 A2「声明 ≡ 实跑」能发现。
  //   （对照：R122 `check_js_syntax` 只有单一判据，删掉即 pass=0、A0-② 当场转红，故不必另立声明。）
  { key: 'check_wxml_structure', rel: 'tools/check_wxml_structure.js' },
  // R125 扩面（round109）：流程出口与折叠守卫同批纳入 —— 它的 S5 断言数下界（≥20）与 S2 四组
  //   正负样本互证正是「非恒真」的凭据；断言数不受守则「删掉两组正负样本」就等于把守卫悄悄改小
  //   （判据仍全绿而证明力归零），与 round73 立本守卫的根因同族。
  { key: 'check_flow_entry_and_fold', rel: 'tools/check_flow_entry_and_fold.js' },
  // R126 扩面（round110）：餐饮指标参考库口径守卫同批纳入 —— 它的 D-① 比较器 5 组正负样本互证、
  //   D-② 真实数据变异互证、D-③ 逐项比较对数下界、D-⑤ 断言数下界正是「非恒真」的凭据；
  //   而 A/B 两组是本库**核心权威值**的双向与三方比对 —— 断言数不受守则「删掉一个城市的系数比对
  //   或删掉一条红线三方腿」就等于把守卫悄悄改小（判据仍全绿而证明力归零），与 round73 同族。
  { key: 'check_indicator_ref', rel: 'tools/check_indicator_ref.js' },
  // R127 扩面（round111）：对外文案面「零食材成本率」守卫同批纳入 —— 它的 D-① 剥注释器 5 例、
  //   D-② 词族 5 例正负样本互证与 D-③~D-⑤ 三道下界正是「非恒真」的凭据；断言数不受守则
  //   「删掉 5 例正负样本」就等于把守卫悄悄改小（判据仍全绿而证明力归零），与 round73 同族。
  { key: 'check_m2_no_cost_rate', rel: 'tools/check_m2_no_cost_rate.js' },
  // round114 扩面：**云函数 selftest 的断言数此前零守卫**（`check_fn_selftest_counts.js` 只守
  //   POC2 七函数，calcSandbox 是后加的批次 4，不在其集合内）—— round113 它 46→53、
  //   round114 又 53→66，两次都无人校验。它满足「非恒真」条件：66 条里删掉一批仍 > 0 ⇒
  //   A0-② 的「通过数为 0」下界抓不到，只有本守卫的 A2「声明 ≡ 实跑」能发现。
  { key: 'calcSandbox_selftest', rel: 'cloudfunctions/calcSandbox/selftest.js' },  // 101 条（R556 加 L14/L15/L16：years=0 的两种语义）
  // R128 扩面（round114）：M2「参考值不预填」守卫同批纳入 —— 它的 D 段四组正负样本互证
  //   （剥注释器 / 判别器 / bodyOf 锚定义不锚调用 / value 提取器）与 E 段断言数下界正是
  //   「非恒真」的凭据；断言数不受守则「删掉两组正负样本」就等于把守卫悄悄改小
  //   （判据仍全绿而证明力归零），与 round73 立本守卫的根因同族。
  { key: 'check_m2_ref_not_prefill', rel: 'tools/check_m2_ref_not_prefill.js' },
  // R129 扩面（round115）：M1「台账细项 → 指标归属」守卫同批纳入 —— 它的 D 段 8 组正负样本互证
  //   （引号感知剥注释器 / 硬编码百分比判别器 / 细项名漏名比对器）与 E 段断言数下界正是「非恒真」的凭据；
  //   断言数不受守则「删掉几组样本 + 调低下界」就等于把守卫惄惄改小（判据仍全绿而证明力归零）。
  { key: 'check_m1_indicator_view', rel: 'tools/check_m1_indicator_view.js' },
  { key: 'check_doc_id_write', rel: 'tools/check_doc_id_write.js' },
  // R131 扩面（round129）：M3 引擎副本等价守卫纳入下界保护 —— 它的 D 段四条反恒真
  //   （输入敏感 ×2 / 变体偏移 1 分必须判不等 / mode 非法三副本均抛错）正是「非恒真」的凭据；
  //   断言数不受守则「删掉反恒真段 + 调低下界」就等于把守卫悄悄改小（判据仍全绿而证明力归零）。
  { key: 'check_m3_engine_parity', rel: 'tools/check_m3_engine_parity.js' },
  { key: 'check_modal_button_len', rel: 'tools/check_modal_button_len.js' }, // 15 条（A 解析器钉死样本 / B 真实扫描 ≤4 字 / C 反恒真 + R238 页面局部别名防腐化 / D 下界）
  { key: 'check_dish_category_free', rel: 'tools/check_dish_category_free.js' },
  { key: 'check_unit_convert', rel: 'tools/check_unit_convert.js' },   // 17 条（含 C2b 语义等价影子）
  // R150 扩面（round150）：多规格派生层守卫同批纳入 —— 它的 L3 三条腿恒等（全 1 / 压力样本 / 空系数表）、
  //   A-e 半份五项锚点与 C1~C4 反恒真正是「非恒真」的凭据；断言数不受守则「删掉压力样本腿 +
  //   删掉一条影子」就等于把守卫悄悄改小（判据仍全绿而证明力归零），与 round73 立本守卫的根因同族。
  { key: 'check_spec_derive', rel: 'tools/check_spec_derive.js' },     // 50 条（含 C1~C5 影子；R788 加 E 组 6 条：估算文案/准路径/结果标注/复制入口/单一实现/反恒真；R896nt 加 R 组 17 条：half/small retired 下线机制、写侧拒收/读侧容忍 split、前后端可新建键集一致、老卡提示不静默、chip/spec 只认 pro、反恒真×2）
  // R151 扩面（round151）：单位池 / 计量族 / 单价单位守卫同批纳入 —— 它的 L3 单源自洽
  //   （两池逐项同源 / 倍率表全覆盖 / 族表全覆盖）与 C1~C6 反恒真正是「非恒真」的凭据；
  //   断言数不受守则「删掉一条影子 + 调低下界」就等于把守卫悄悄改小（判据仍全绿而证明力归零）。
  { key: 'check_unit_family', rel: 'tools/check_unit_family.js' },   // 91 条（含 C1~C37 影子；R798 U-⑨~⑫ 原始录入留痕/防误报投影，R800 W 组两层损耗率口径R792 U 组 5 条，R793 U-⑥ 读侧透传+U-② 收紧，R794 U-⑦⑧ 提示单位词跟换算单位走：基准单位必须落库/回填优先/判跨族用基准单位；其余：含 C1~C37 影子；round152 加 ⑩~⑬ 与 C7~C12；round153 加 ⑭~⑳ 与 C13~C23；round155 加 ㉑~㉕/整包口径 与 C24~C37；R566 公式收归 units.js 后加「编辑页消费单源、无第二份实现」1 条）
  { key: 'check_list_query_limit', rel: 'tools/check_list_query_limit.js' }, // 22 条（R154：L1~L5 + S1~S3 + C1~C7 反恒真含替身正负样本；R157 加 L6/L7 + C8~C11：listAll 必须真的分页取全 + 调用点不得回退 list）
  { key: 'check_list_ux', rel: 'tools/check_list_ux.js' },               // 37 条（R156：L1~L6 + S1~S3 + C1~C6；R298 扩面：L6 通用正则+全仓扫描+剥注释，L6b 渲染源，C4b~C4f 互证）
  { key: 'check_index_field_alignment', rel: 'tools/check_index_field_alignment.js' }, // 11 条（R157：L1 化石索引 + L2 锚点对齐 + L3 字段真在用 + S1~S3 + C1~C3 反恒真）
  { key: 'check_snapshot_fields', rel: 'tools/check_snapshot_fields.js' }, // 19 条（R144：L1 读侧全集 + L2 写侧全集 + L3 两读侧集合≡ + L4 fail-soft + L5 Controller + L6 validate 区间 + S1~S2 + C1~C3 反恒真）
  { key: 'check_paywall_coverage', rel: 'tools/check_paywall_coverage.js' }, // 40 条（2026-11-23 加 L9-⑨ 售后客服入口文案禁"开通"+反恒真：门禁全绿但订单页真显示「联系客服开通」，L9-③ 只扫 paywall 文案扫不到页面级入口；R746：G1 禁词扫描扩到 ERR/card + 反恒真；R159：L1 三单源解析 + L2 能力⊆放行 + L3 放行有文案 + L4 四字段非空 + L5 影子正负 + L6 云函数双向 + L7 自失效护栏；R213 修假绿：L6-② 改「穷尽分类」+4 条；R443 扩面：L8 改按页面配清单，外卖 15 下界保留 + 团购 8 下界新增 + L8-⑥ 跨页隔离反恒真，22 → 26）
  // 2026-11-24（R1 修复配套）：订单流水「跨函数字段/状态契约」守卫。
  //   起因＝下单侧写 amount/'pending'、发货侧读 amount_fen/'PENDING' ⇒ 真回调必失败，
  //   而 xpayNotify 的 41 条 selftest 用大写夹具自测全绿 ⇒ 门禁发现不了。
  //   9 条 = S1 扫描面 + C1 金额兼容 + C2 状态归一化 + C3 落库转小写 + C4 前端认 delivered + C5 下单侧小写 + C-①~③ 三条坏样本反恒真。
  { key: 'check_pay_flow_contract', rel: 'tools/check_pay_flow_contract.js' },
  // round181c 扩面：M3.16 套餐（引用型卡）守卫同批纳入 —— 它的 A-a/A-b/A-c 三锚点（成本 1275 分 /
  //   锁子卡版本 1275→1508 / 禁嵌套与版本无效）与「把子卡成本当 net_unit_cost 喂同一个 `calcCostCard`、
  //   引擎一字不改」的入参变换证明，正是本守卫要求的「非恒真」凭据；而 17 条断言删掉一批仍 > 0
  //   ⇒ A0-② 的「通过数为 0」下界抓不到，只有 A2「声明 ≡ 实跑」能发现 ⇒ 断言数必须受守（与 round73 同族）。
  { key: 'selftest_m3_combo', rel: 'tools/selftest_m3_combo.js' },
  // round181g 扩面：M3.20 词库/模板（批次 B 收尾）守卫同批纳入 —— 与 m3-combo 同族理由：
  //   L-a~L-g 七组锚点（规模 67 / 必含 8 条 / 别名命中 / 绝不自动替换 / 单位池 ∈ PURCHASE_UNITS /
  //   模板 20 道无价格 / applyTemplate 只返回行名·用量·单位）是「非恒真」凭据；而 21 条删一批仍 > 0
  //   ⇒ A0-② 的「通过数为 0」下界抓不到，只有 A2「声明 ≡ 实跑」能发现。
  { key: 'selftest_m3_lexicon', rel: 'tools/selftest_m3_lexicon.js' }, // 21 条（M3.20：L-a~L-g）
  // round181h 扩面：M3.17 外卖单均试算（v1.2 批次 D）守卫同批纳入 —— 与 m3-combo / m3-lexicon 同族理由：
  //   T-a~T-g 七组锚点（佣金基数不含打包费 / 固定佣金保底不生效 / 到手≠总额双口径 / 反算挂牌价 /
  //   输出隔离 M1 月度字段）是「非恒真」凭据；而 21 条删掉一批仍 > 0
  //   ⇒ A0-② 的「通过数为 0」下界抓不到，只有 A2「声明 ≡ 实跑」能发现。
  { key: 'selftest_m3_takeaway', rel: 'tools/selftest_m3_takeaway.js' }, // 24 条（M3.17：T-a~T-h，含 H1 两口径勾稽）
  { key: 'selftest_m3_impact', rel: 'tools/selftest_m3_impact.js' }, // 17 条（M3.19：C-a/C-a2/C-b/dry-run）
  { key: 'selftest_m3_recon', rel: 'tools/selftest_m3_recon.js' }, // 53 条（R847 +4 表3 可加总性）（M3.21 原 33 + R728 加权 9 + 覆盖率上界 4）
  { key: 'check_recon_page_behavior', rel: 'tools/check_recon_page_behavior.js' }, // 33 条（对账页行为桩：S3 + A5 + B3 + C1 + F2 + 收尾1）

  { key: 'selftest_bill_parse', rel: 'tools/selftest_bill_parse.js' }, // 70 条（批次 F 15 + R245 P1 京东串味 5 + P2~P6 京东两形态/取数/日期 17 + 平台枚举三副本 2 + R250 平台自动判定逐候选行试签名 14 + R253 D 段多平台同时命中 17）
  { key: 'selftest_grade_gate', rel: 'tools/selftest_grade_gate.js' }, // 11 条（批次 F：甲级三门）
  // round181p 扩面：打包体积 / ignore 规则守卫同批纳入 —— 它的 S 段三道自失效护栏（扫描面非退化 / 关键入口在包内 / 匹配器四类正负样本互证）与 P-②「预算常量 < 微信硬上限」正是「非恒真」凭据；而 11 条删掉一批仍 > 0 ⇒ A0-② 的「通过数为 0」下界抓不到，只有 A2「声明 ≡ 实跑」能发现（与 round73 立本守卫的根因同族）。
  { key: 'check_pack_size', rel: 'tools/check_pack_size.js' }, // 11 条（R182：S1~S3 + P-①~③ + G-①~④）
  { key: 'selftest_m3_per100g', rel: 'tools/selftest_m3_per100g.js' }, // 7 条（M3.31：A-d 锚点 975/876 + 反例 + findPreset 键名严格）
  { key: 'check_spec_per100g_identity', rel: 'tools/check_spec_per100g_identity.js' }, // 6 条（R141：P1 存在 + P2 全1 + P3 反恒真 + P4 unit_label + 反向×2）
  // R194 扩面：鉴权返回形状守卫同批纳入 —— 它的 G1/G6 两条扫描面下界护栏正是「非恒真」凭据；
  //   断言数不受守则「把 20 处调用点判据改回 owner.code / 删掉 G2 分支遍历」同样静默通过。
  { key: 'check_auth_guard_shape', rel: 'tools/check_auth_guard_shape.js' }, // 20 条（R835 +3 反短路；R194：G1 扫描面非退化 / G2 分支带 error / G3 无 ok()·fail() / G4 派生同形 / G5 锚点在场 / G6 调用点形状）
  { key: 'check_tabbar', rel: 'tools/check_tabbar.js' },
  // R896j：净料成本的单位词必须随原料计量族（重量→克 / 体积→毫升 / 计数→个）。
  //   李老师实测「生抽最终单位是毫升，结果变成克」—— 改前所有文案硬写「元/克」。
  //   新增套件必须同时登记「声明行」与这里，否则 A5-② 判「声明行含未受守 key」。
  { key: 'check_unit_display', rel: 'tools/check_unit_display.js' },
  { key: 'check_material_convert_guard', rel: 'tools/check_material_convert_guard.js' },   // 10 条（Q-①~⑩）
  { key: 'check_material_tpl_export', rel: 'tools/check_material_tpl_export.js' },   // 17 条（S-①~⑥）
  { key: 'check_card_stale_tag', rel: 'tools/check_card_stale_tag.js' },   // 39 条（V-①~⑫ 单品 + C-①~⑪ 套餐 + D-①~⑨ 当前价 + E-①~⑥ 口径用词）
  { key: 'check_material_convert_display', rel: 'tools/check_material_convert_display.js' },   // 9 条（C-①~⑥）
  { key: 'check_convert_final', rel: 'tools/check_convert_final.js' },   // 22 条（A-①~⑩ + B-①~⑦ + C-①~④ 输入框入口/toast）
  { key: 'check_qty_unit_swap', rel: 'tools/check_qty_unit_swap.js' },   // 20 条（R896gl 用量单位守恒 + 3 条源码级防假守卫）   // 16 条（D-①~⑦，含反恒真）
  { key: 'check_material_batch', rel: 'tools/check_material_batch.js' }, // 34 条（R204：A 解析行为 9 / B 页面接线 8 / C 护栏 4 / D 正负样本 2；R211 补 3：带分隔符的空行必须按空行跳过——逗号 ⑩ / 分号 ⑪ / 40 行模板压力 ⑫；R443 补 8：菜品卡「粘贴配料表」解析 C2-①~⑧）；R705 补 15：粘错表整表拦（E-③④）/ 三列「名|规格|价」（E-①②）/ 不猜「68元」（E-⑥b）/ 全坏不给死按钮（E-⑨⑨b）/ 定宽类回归（E-⑩）/ disabled 属性选择器（E-⑪⑫）
  { key: 'check_home_ui_v3', rel: 'tools/check_home_ui_v3.js' }, // 32 条（R207：S 护栏 5 / A 头卡 13 / B 口径 4 / C 模块卡与入口保全 7 / D 全局单源 3；A-⑬~⑮=R298 hasProfit 必须以「有账本记录」为前置，否则新用户看到 ¥0.00）
  { key: 'check_shop_lifecycle', rel: 'tools/check_shop_lifecycle.js' }, // 29 条（R208：S 护栏 4 / A 配额语义 5（实跑 decideDelete）/ B 删空不死锁 6 / C 入口不藏 10 / D 文案对齐 4）
  { key: 'check_month_picker', rel: 'tools/check_month_picker.js' }, // 18 条（R209：S 护栏 4 / A handler 实跑 5 / B 后端实跑 4 / C 全仓回归 3 / D UI 一致 2）
  { key: 'check_shop_reset', rel: 'tools/check_shop_reset.js' }, // 53 条（R210：S 护栏 / A 实跑 decideReset / B 实跑 validateInput / C 范围恰三表不含资产 / D 前端三按钮 / E 文案量级 / F 写库纪律）
  { key: 'check_entitlement_flow', rel: 'tools/check_entitlement_flow.js' }, // 36 条（R842 +8 区间锁命中月纯函数化）（R213：E-A 实跑单源 9 / E-B 实跑配额 7 / E-C 链路在场 9 / E-D 护栏 3）
  { key: 'check_fn_public_surface', rel: 'tools/check_fn_public_surface.js' },
  { key: 'check_paid_quota_unlock', rel: 'tools/check_paid_quota_unlock.js' }, // 8 条（R215b：S 扫描面 2 / A 免费额度须被 paid 短路 1 / B 硬上限不得被 paid 豁免 1 / C 注入与单源 2 / D 解析器正负样本 2） // 17 条（R215：S 扫描面 5 / A 三分穷尽 2 / B 登记双向 4 / C 来源自保 4 / D 自失效 2）
  // R221 扩面（批次 M2v1.1）：M2 反推「房租不重复计租」守卫同批纳入 —— 它的 P/A/B/C/D 五段
  //   （函数体剥注释后主判据 + 生产引擎反恒真锚点 + 反证 + 剥注释器/判别器正负样本互证）正是
  //   「非恒真」的凭据；断言数不受守则「删掉正负样本或调低下界」同样静默通过，与 round73 同族。
  { key: 'check_m2_reverse_rent', rel: 'tools/check_m2_reverse_rent.js' },
  // M2v1.3 扩面（批次 第三期）：业态参数包守卫同批纳入 —— 它的 S 扫描面（预设数 ≥4 + 断言数下界）
  //   与 C 形态参数完备（缺一即 NaN）、D L1/L2 禁入、E 回本唯一出口正是「非恒真」的凭据；
  //   断言数不受守则「删掉反例 / 调低下界」静默通过，与 round73 立本守卫的根因同族。
  { key: 'check_biz_preset', rel: 'tools/check_biz_preset.js' }, // 42 条（S/A/B/C/D/E/F/G/H 八组 + 2026-11-05 增 I 组 9 条：净利率参考前端复刻 ≡ 云端单源，数据逐业态 + 行为 168 组 + 口径上界 ≤8 + 缺数不判 + 边界不误判 + 接线三件套）
  // R232 扩面：gradeGate 双副本等价守卫同批纳入 —— 它的 C 组两道自失效护栏（样本数下界 / 影子反例必须报差异）
  //   与 B-②「电池须同时产出过 pass=true 与 pass=false」正是「非恒真」凭据；
  //   12 条删掉一批仍 > 0 ⇒ A0-② 的「通过数为 0」下界抓不到，只有 A2「声明 ≡ 实跑」能发现（同 round73 立本守卫根因）。
  // ⚠️ 2026-10-06（R232 收口）断言数 12 → **13**：C-④ 的漂移样本由「concat(['pos'])」改为
  //   「从基线 enum 里**删**一项」——原实现前提是「两侧都还没有 pos」，而本批已正式给两侧加上
  //   `pos`（§5.4 目标态）⇒ concat 产生重复项、两份行为一致 ⇒ d=[] 判红（**反向伤害二型**：
  //   把正确实现当漂移样本 ⇒ 改对反红）。现补 C-④a「影子样本有效」自失效护栏（断言被删项确实
  //   存在于基线，防"删了个不存在的项 ⇒ 两份都没变 ⇒ 恒绿"）。
  { key: 'check_grade_gate_dual', rel: 'tools/check_grade_gate_dual.js' }, // 13 条（S1~3 + A1~3 + B1~2 + C1~4 + C-④a）
  { key: 'check_fn_deps', rel: 'tools/check_fn_deps.js' }, // 12 条（S1~3 + A1~4 + B1 + C1~4）
  // R231 扩面（批次 G · M3.33）：堂食菜品表解析守卫同批纳入 —— 它的 S 扫描面、R231-1/2/3 三组反例（纳入合计行⇒266 /
  //   BILL 形态⇒判红 / 3280.3 未 round⇒判红）与 R231-5 幂等+未匹配不归零正是「非恒真」凭据；
  //   23 条删掉一批仍 > 0 ⇒ A0-② 的「通过数为 0」下界抓不到，只有 A2「声明 ≡ 实跑」能发现（同 round73 立本守卫根因）。
  { key: 'check_m333_parse', rel: 'tools/check_m333_parse.js' }, // 23 条（S + R231-1/2/3/5 + 反例）
  // R232（批次 G 交付后端到端审查）：时间口径守卫 —— C-11 Excel 日期单元格失准 + C-10 月份 UTC 铁律。
  //   14 条 = ① 模块可达 3 + ② 日期闭环 2 + ③ 自失效护栏 3 + ④ 单源/行为 6（含真调 toMonth 的 UTC 边界）。
  { key: 'check_excel_date_utc', rel: 'tools/check_excel_date_utc.js' }, // 14 条（①+②+③+④）
  { key: 'check_dish_key_single_source', rel: 'tools/check_dish_key_single_source.js' }, // 12 条（①+②+③+④）
  { key: 'check_formc_shape', rel: 'tools/check_formc_shape.js' }, // 21 条（①+②+③+④+⑤ 美团真样例别名列名 6 条）
  // R232f：getDishReview 算法层守卫 —— 阶段②读侧原「零判据」（算法内联在 exports.main 里，无法 require）。
  //   32 条 = ⓪ 模块在场 4 + ① 真调生产 buildDishReview 16（含 C-10 回归 + 反恒真）+ ② 架构防退化 5 + ③ 单源 3 + ④ 自失效护栏 4。
  //   变异回灌 6/6 有效红（版本选取/未匹配归零/零除/漏项/本地时区/聚合覆盖），全部命中目标断言名。
  { key: 'check_dishreview_engine', rel: 'tools/check_dishreview_engine.js' }, // 139 条（R786 加 ⑰ 段 6 条：0 元成本卡不进排行/单列/合计/写入标记优先/反证/出参）（⓪~⑭；⑤=R249-B 页面消费契约；⑥=R251 平台块不得只留光标题；⑨=R259 外卖毛利率口径说明；⑩=R261 未匹配按营收降序；⑪=R262「卡不够挂」引导；⑫=R264 覆盖率按金额+行内去建卡预填+卡不够不给批量按钮；⑬=R298 跨端契约机器码：云端只回 high/low/ok、前端色号表 ⊆ 术语表键集）
  // H-1 扩面（M3.33 形态 C 解析层）：parseDishSalesC 守卫同批纳入 —— 它的 R-C2 三组反例（订单交易额 2974.91≠1823.08 /
  //   补零 357≠354 / 销量文本 isFinite("43")=false）与 R-C4 自失效护栏正是「非恒真」凭据；
  //   16 条删掉一批仍 > 0 ⇒ A0-② 的「通过数为 0」下界抓不到，只有 A2「声明 ≡ 实跑」能发现（同 round73 立本守卫根因）。
  { key: 'check_formc_parse', rel: 'tools/check_formc_parse.js' }, // 27 条（S + R-C1/2/3/4 + R-C5 美团真样例别名 7 + R-C6 紧凑日期 4）
  { key: 'check_shape_machine_value', rel: 'tools/check_shape_machine_value.js' }, // 27 条（V-1/2/3/4 契约 + E-R238 导入后下游引导 + F-R250 门禁失败原因透出 9）
  // R234/J1 扩面（R234）：行内提示折叠守卫同批纳入 —— 它的 V-1~V-4 四组负样本互证
  //   （旧平铺写法必解析出 0 折叠块 / key≠guide 可判红 / 缺 wx:if 判「折了但永远展开」 /
  //   cssBlock 对不存在类返 null）与 S1~S5 五条自失效护栏正是「非恒真」的凭据；
  //   断言数不受守则「删掉 V 组负样本 + 调低 S4/S5 下界」就等于把守卫悄悄改小
  //   （判据仍全绿而证明力归零），与 round73 立本守卫的根因同族。
  // 🔴 R234 修正：本行注释原写 24（照抄了计划稿的声明数），实测 29 ⇒ A2「声明 ≡ 实跑」判红（rc=1）。
  //   这是 R181i「守卫红里『我方判据错』占比极高」的又一例：先怀疑自己，不改代码迎合。
  //   声明数是本守卫的**受守锚点**，写错等于把哨兵调偏 ⇒ 以实跑现值 29 为准。
  { key: 'check_hint_fold', rel: 'tools/check_hint_fold.js' },          // 29 条（A/B/C/D/S/V 六组）
  // R234/M2v1.4：M2 小白输入面 —— 把 R223 **定案却零守卫**的铁律变成断言
  //   （专业指标不得进输入区 / 业态预设平铺 / 结论先给判定且不自造 / 术语餐饮化）。
  //   ⚠️ 不登记这里会被 A5-② 判「声明行含未受守 key」—— 新增套件的同步面之一。
  { key: 'check_m2_biz_inputs', rel: 'tools/check_m2_biz_inputs.js' },  // 69 条（P/A/B/C/D/V/T/U/W/E 十组；A-⑧=R237 唯一换算点白名单；V-⑧=#7 配套反假绿；T=R339 标题数字 ≡ 实际输入行数；U=R341 三项语义提示；W 组 R547b 反向改写 1→3 条：只剩文字 / 文案三要素禁假承诺 / 入口后置结果页）
  // R689/R690/R692（M3 优化三件套 + 易填性）：新增套件必须同时登记「声明行」与这里，
  //   否则 A5-② 判「声明行含未受守 key」—— 本条注释上方那行已写明这个坑，我还是踩了一次。
  { key: 'check_exp_struct', rel: 'tools/check_exp_struct.js' },        // 14 条（A/B/C/D 四组）
  { key: 'check_quadrant', rel: 'tools/check_quadrant.js' },            // 44 条（R781 换轴 + R782 审计六处 10 条 + R783 类目出口/纯外卖店 4 条；A/B 基础、C 分类目比 4、D 样本门槛、E 全亏、F 集中度 5、G 变异 3）
  { key: 'check_mom_explain', rel: 'tools/check_mom_explain.js' },      // 25 条（A/B/C/D/E 五组）
  { key: 'check_card_prefill', rel: 'tools/check_card_prefill.js' },    // 22 条（A/B/C/D/E 五组）
  { key: 'check_bill_realworld', rel: 'tools/check_bill_realworld.js' },  // 9 条（真实风格账单实测）
  { key: 'check_bill_realtables', rel: 'tools/check_bill_realtables.js' },  // 56 条（A8+B8+C7+D3+E6 出处 + R703 F12+G8+H4 全量真表）
  { key: 'check_import_paste_guard', rel: 'tools/check_import_paste_guard.js' },  // 21 条（A4 + B8 + C5 + D4）
  // R247：形态 C 平台 picker 一致性守卫 —— S 段三道下界护栏（picker ≥4 / enum ≥6 / 术语键 ≥4）
  //   + C 段 4 条合成样本自检是「非恒真」凭据；断言数不受守则「删掉 B 组两条」会静默通过。
  { key: 'check_picker_platform', rel: 'tools/check_picker_platform.js' },  // 15 条（S 4 + A 4 + B 3 + C 4）
  // R249：裸写文档必须注入 is_deleted —— P 组 16 条拼写器钉死样本是「非恒真」凭据
  //   （C-②/C-③ 正负样本互证）；S 组 8 条含三道下界 + 两条锚点在场护栏；断言数不受守则
  //   「删掉 C 组自检」会静默通过。
  { key: 'check_doc_write_isdeleted', rel: 'tools/check_doc_write_isdeleted.js' },  // 39 条（P 16 + S 8 + A 5 + B 5 + C 4 + E 1）
  // R252：已导入账单「查看+清除」——① 单源被两侧引用 5 + ② 形态解析行为 8（含 BUG-A 回归）
  //   + ③ 聚合行为 7 + ④ 清除匹配 7（含 BUG-B 回归）+ ⑤ index 源码形状 8 + ⑥ validate 形状 4
  //   + ⑦ 自检非退化 3。两个 BUG 都是本轮实现中真踩到的 ⇒ 断言数被删会静默通过的那类风险尤高。
  { key: 'check_salesbills', rel: 'tools/check_salesbills.js' },  // 47 条（R855 +4 列表分页取全）（①5+②8+③7+④7+⑤9+⑥4+⑦3）
  // R255：菜名映射写侧 —— S 扫描面 4 + A1 键双向同源 5 + A2 键三决定 5 + A3 五要素 6
  //   + A4 卡存在性/软删/前端接线 6 + B 反向 4 + C 自检 4（真调生产纯函数）。
  //   头号风险 = 写侧键与读侧 mapIndex 错位 ⇒ 用户挂了映射页面照旧 unmatched 且不报错。
  { key: 'check_dish_mapping_write', rel: 'tools/check_dish_mapping_write.js' },  // 50 条（R896nzz 撤 S-④：被守的 selftest_r85 已删，51→50）
  // R256：摊销归档锁 —— S 扫描面 8 + A 源码面 9 + B 行为面 8 + C 自失效 3。
  //   缺口由生产代码注释自己点名（此前只有删除路径上锁）⇒ 编辑/新增改得动已封账月份的数字。
  { key: 'check_amort_archive_lock', rel: 'tools/check_amort_archive_lock.js' },  // 28 条
  // R257：归档月开关快照 —— S 扫描面 5 + A 源码面 10 + A2 穷尽三条腿 4 + B 行为面 9 + C 自失效 5。
  //   缺口 = 回读重算的入参里唯独开关读实时 shop_switch ⇒ 归档后改开关，封账月利润就漂。
  { key: 'check_archive_switch_snapshot', rel: 'tools/check_archive_switch_snapshot.js' },  // 33 条
  // R259：账单导入开关 —— S 扫描面 4 + A 源码面 14 + B 行为面 6 + C 自失效 4。
  //   失效有**两个方向**：关多了（连形态 A/C 一起关 ⇒ 复盘没输入，页面上看不出）
  //   与关少了（开关被改回 true ⇒ 账单又能落库）。
  { key: 'check_bill_import_gate', rel: 'tools/check_bill_import_gate.js' },  // 48 条（R271 增 F 段 20 条：跨平台重复导入防护）
  { key: 'check_hub_guide', rel: 'tools/check_hub_guide.js' },  // 25 条（R263：枢纽页引导/分层/空状态；G2 空状态严格 === 0；R704 加 G7；R706 把「三步走独立块」折叠成卡片序号徽章 —— G1 改守徽章三态、G4 改守①②③顺序与首卡归属、G7 改为「不许有第二套入口 hub-flow/hub-quick」、新增 G8 徽章必须由 stepFlags 驱动（静态 ✓ 判红））
  { key: 'check_export_delivery', rel: 'tools/check_export_delivery.js' },  // 44 条（R265 导出投递 25 + R266 报表内容 18：E11 摊销在场 / E12~E14 表上加减对得上账 / E15~E16 摊销来源台账 / E18 两个开关状态）
  { key: 'check_page_card_width', rel: 'tools/check_page_card_width.js' },
  // R351：wxml class ↔ wxss 选择器集合比对。为什么值得受守：它守的是「用了但没定义样式」
  //   这一类**能编译、能跑、零报错**的问题（R351 实扫出 7 处，含活动卡最关键的告警块）。
  // R396 扩面（队列 #13）：异常核对清单规则层自测同批纳入 —— 它的 S 组自失效护栏
  //   （锚点样本非空 / 阈值自洽 / 清单非空）与 D 组五条反恒真（改阈值结论必须变）正是「非恒真」凭据；
  //   47 条删掉一批仍 > 0 ⇒ A0-② 的「通过数为 0」下界抓不到，只有 A2「声明 ≡ 实跑」能发现。
  { key: 'selftest_anomaly_rules', rel: 'tools/selftest_anomaly_rules.js' }, // 47 条（S4 + A20 + B7 + C4 + D5 + E5 + F2）
  { key: 'check_wxml_class_defined', rel: 'tools/check_wxml_class_defined.js' },   // 4 条（A-①未定义 / A-②白名单过期 / A-③文件面 / A-④动态前缀自检）  // 3 条（R296c 立 / R296d 拆雷反转：A-① 全局 app.wxss 必须零精确类名 `.card`（否则任何页面复用即继承 width:48% ⇒ 卡片半宽 ⇒ 标签逐字断行成竖排）+ A-② 页面用了 `class="card"` 就得自己声明 width + A-③ 负样本互证不误伤 .card2/.card-title/.mcard）
  // R298 金额精度：「元 → 分」十进制安全（x.xx5 半步静默少进 1 分）+ 前后端双副本等价。
  //   S 扫描面 6（S-⑤ 三形态桶 IDENT/PAREN/LITERAL 穷尽对账 —— 防"只扫命名像分的标识符"
  //   而漏 LITERAL 字面量与 PAREN 括号两种形态）+ A 行为穷举 4 + B 双副本等价 2
  //   + C 登记清单 fail-closed 10（未登记/登记失效/守恒/kind 合法/money 必安全/money 下界防批量改标/
  //     四类非空/理由非空/单源含 toFixed(10)/三副本同源）+ D 正负样本互证 8（D-⑤~D-⑦ 对账分辨力 + 断言数下界）。
  { key: 'check_money_precision', rel: 'tools/check_money_precision.js' },  // 30 条
  // R298·B3 导出件可回读：真写→真读回 + 内容保真（详见 tools/check_export_roundtrip.js 头注）
  { key: 'check_export_roundtrip', rel: 'tools/check_export_roundtrip.js' },  // 46 条
  // R324：开店资金测算（utils/openCash.js）—— 口径被李老师当场纠正过（预算不决定店面大小），
  //   纠正过的口径最容易漂回原样，故把 27 条行为判据纳入受守面。
  { key: 'selftest_opencash', rel: 'tools/selftest_opencash.js' },        // 27 条（A~G 七组 + 反恒真）
  // R330：促销影响测算（utils/promoImpact.js）—— 豆包第一版公式漏了分母（算 49%，正确 52.13%），
  //   且自称"代入算例验证过" ⇒ 这类「步骤自洽但数字错」的口径必须钉手算锚点，纳入受守面。
  { key: 'selftest_promo', rel: 'tools/selftest_promo.js' },              // 27 条（A~G 七组 + 反恒真；R370 加 A-④b 实收口径）
  // R437 · 队列 #6：M3 三页风格 B 外壳一致性。纳入受守面的理由同上 —— 三页"看起来一样"
  //   全靠共同引用一组声明，任何一页把底色/圆角/阴影写回自己 wxss 都是**零报错**漂移；
  //   18 条含 4 条反漂移（B 组）与 2 条合成负样本（C-③/C-④，证明 A/B 判据不恒真）。
  { key: 'check_m3_style_b', rel: 'tools/check_m3_style_b.js' },          // 18 条（A9 + B4 + C5）
  // R463 · PLAN_AI P0：AI 诊断包 + L0 判断。纳入受守面的理由同上 —— 这两件最容易写成
  //   「包能生成、文本能打印、门禁全绿」，而数字被重算 / 判断被下放给模型 / 缺板块静默留空。
  //   42 条含 2 条反恒真变异（⑤-1 亏损条件改 false / ⑤-2 金额白名单删一项）。
  { key: 'check_ai_pack', rel: 'tools/check_ai_pack.js' },                // 42 条（①7 + ②8 + ③18 + ④3 + ⑤2 + ⑥4）
  // R469 · 队列 #49：app.json 的 preloadRule（分包预下载）配置守卫。纳入受守面的理由：
  //   它的 5 条合成负样本（E-③~E-⑦）是本守卫"非恒真"的唯一凭据，而这 5 条又全在文件内、
  //   删掉后门禁照旧全绿（A~D 在真配置上本来就全绿）⇒ 断言数不受守就等于没人知道护栏少了。
  { key: 'check_preload_rule', rel: 'tools/check_preload_rule.js' },      // 14 条（A2 + B3 + C1 + D1 + E7）
  // R477：M1 双利润引擎三副本行为等价 —— 断言数不受守则「删掉 E 段口径专项」会静默通过
  //   （而那正是本轮改动的落点）；B 段 3000 组对拍若被改成 1 组也无人报警 ⇒ 必须受守。
  { key: 'check_m1_engine_parity', rel: 'tools/check_m1_engine_parity.js' }, // 33 条（R483 增 2；分段计数以实跑 pass 数为准）
  // R479：差异说明条件化 —— 断言数不受守则「把 A-⑥ 两条文案写成同值」会静默通过
  //   （分支留着、值一样 ⇒ 形同没条件化，正是本守卫要对付的假条件化）。
  // R493：H 段（摊销/依据三态行为面 21 条）+ I 段（真实盘点 5 跳链路 6 条）⇒ 33→60。
  { key: 'check_m1_diff_explain', rel: 'tools/check_m1_diff_explain.js' },   // 64 条（H21 + I6 为 R493 新增；分段计数以实跑 pass 数为准）
  // D1（2026-10-27 拍板 + 审计 H1 实证）：空表单 fail-closed 行为守卫 —— 19 条 = P4 + Q2 + A6 + B3 + C2 + E2
  { key: 'check_m2_forward_failclosed', rel: 'tools/check_m2_forward_failclosed.js' }, // 25 条（P/Q/A/B/C/E/F 七组；F=人效坪效缺项感知 6 条：空表单装配 rent/labor=0 + 引擎非空保本证门禁必要 + hasFixed(空)=false + 正控 hasFixed(填)=true + 变异 >0→>=0 可抓）
  // D3 + D3-C（2026-10-27 拍板/第二轮）：任一项>0 即采用 —— 20 条 = P3 + A9 + B1 + C5 + E2
  { key: 'check_m2_energy_split', rel: 'tools/check_m2_energy_split.js' }, // 22 条（P 前置 + A 单填/组合/energyYuan合并/向后兼容 + B 全空派生 + C 旧&&写法+energy+gas锚点 + D 前端两栏/合并开关/装配分流 + E 自失效）
  // D4（2026-10-27 拍板）：矩阵与单页管理费口径统一（manage 键，不再派生房租×占比）—— 19 条 = P4 + A6 + B3 + C4 + E2
  { key: 'check_m2_matrix_manage', rel: 'tools/check_m2_matrix_manage.js' }, // 19 条（P 前置 + A 键在空/填 + B 键缺失派生相异 + C 源锚锁 R533/单页收敛/删键回退 + E 自失效）
  // D6（2026-10-27 拍板）：透视表按人工过滤（fixLabor 生效，不再被覆盖）—— 11 条 = P2 + A4 + B1 + C2 + E2
  { key: 'check_m2_matrix_pivot', rel: 'tools/check_m2_matrix_pivot.js' }, // 11 条（P 前置加载 + A 真实 buildPivot 按人工过滤/cells 两态相异 + B 回退第一档 + C 源锚锁 R534/删条件回退 + E 自失效）
  { key: 'check_diag_engine', rel: 'tools/check_diag_engine.js' }, // 72 条（E/J/F/S 各组；R789 加 T 组 2 条：商圈/借贷枚举不许漏进 note —— 真机在「最该动的 3 件」里看到 heavy/slight_down）
  // 2-D 批次（2026-11-05）：M1 三字段 + A11 摊销三件套 + A20 补录通道 —— 32 条 = S2 + A7 + B7 + C4 + D9 + E1 + 下界自证 2
  { key: 'check_m1_extra_fields', rel: 'tools/check_m1_extra_fields.js' }, // 32 条（含 4 条反面断言：禁参考利润 / 禁 ?0 兜底 / 禁裸键 / 禁中文枚举进载荷；变异复核 3/3 点名转红）
  { key: 'check_three_cost', rel: 'tools/check_three_cost.js' }, // 25 条（A17/A18：两处阈值逐业态相等 5 + 三项刚性行为 6 + 会员占比 5 + 接线 7 + 派生防漂移 2）
  { key: 'check_copy_compliance', rel: 'tools/check_copy_compliance.js' }, // 24 条（A14/A15/A21：扫描器自证 4 + 禁词 5 + 必备文案 6 + 退款规则行为 9）
  { key: 'check_m1_new_cards', rel: 'tools/check_m1_new_cards.js' }, // 12 条（运行时：前置自证 3 + 基线全绿/断言数 2 + 5 条变异点名转红 5 + 自证 2；内含 18 条场景断言）
  { key: 'check_auto_queue', rel: 'tools/check_auto_queue.js' }, // 29 条（S 自证 4 + Q 自洽 6 + Y 语义 2 + M 鉴别力 10 + N 轮次编号 7（R748 增 N-⑦ CURRENT 防跳号）；判据全走纯函数 audit(text)）
  // R611：页面顶层绑定守卫 —— S 自证 3 + P 判据 2 + M 变异自证 4 = 9 条。
  //   非恒真凭据：M-① 合成 ghostBinding 必须被点名 / M-④ 补上该键后必须放行；
  //   断言数不受守则「删掉 M 组四条 + 放宽 S-③ 下界」会静默通过，与 round73 同族。
  { key: 'check_page_top_bindings', rel: 'tools/check_page_top_bindings.js' }, // 9 条（S 3 + P 2 + M 4）
  // R614 补丁（2026-11-06 真机事故后新增）：诊断补录「前端提交 ≡ 保存端白名单」守卫。
  //   它守的正是「前后端字段表必须同时改」这条缝 —— 自身断言数若不受守，
  //   删掉 A-③（漏字段必须点名）或 B-②（onShow 必须真调 load）就静默退回事故状态，
  //   而门禁照旧全绿。9 条 = A 4 + B 3 + C 2。
  { key: 'check_diag_facts_sync', rel: 'tools/check_diag_facts_sync.js' }, // 19 条（A 4 + B 3 + C 2 + D 7 + E 3）
  { key: 'check_redline_sync', rel: 'tools/check_redline_sync.js' },      // 19 条（A 抽取器自证 2 + B 逐条比对 6 + C 反向裸阈值 3 + D 覆盖面 4；R778 加 E 段 4 条分档文案）
  { key: 'check_diag_actions', rel: 'tools/check_diag_actions.js' },       // 52 条（A~F + G 7 + H 4；R789 加 G 组：前 3 件常显/折叠行说明条数/出路不许被藏/禁 pp；R789b 加 H 组：点开「为什么这么判」必须有判定口径、空态隐藏开关）
  { key: 'check_m2_input_box', rel: 'tools/check_m2_input_box.js' },       // 13 条（A 10 + B 4 去掉重复计数见实跑）
  { key: 'check_m2_semantic_diff', rel: 'tools/check_m2_semantic_diff.js' }, // 14 条（A 7 + B 7）
  { key: 'check_m3_entry_naming', rel: 'tools/check_m3_entry_naming.js' },  // 28 条（R615 入口归属/命名一致；R707 判据反转：A-① M3 不许有导入卡 + A-①b 反恒真、A-② 升级成守全部卡都有语、A-④/④b/④c 入口搬到排行榜并验首屏位置、B-② 反向断言死登记、B-③b goImport 悬空检测）   // 23 条（A 9 + B 7 + C 7 卡名≡页标题）
  { key: 'check_m3_decision', rel: 'tools/check_m3_decision.js' },           // 23 条（A 10 + B 13）
  { key: 'check_import_encoding', rel: 'tools/check_import_encoding.js' },   // 23 条（A 10 + B 8 + C 5）
  { key: 'check_revenue_daily', rel: 'tools/check_revenue_daily.js' },       // 54 条（A 4 + B 11 + C 3 + D 5 + E 11 + F 9 + G 11 覆盖范围算法）
  { key: 'check_revenue_page', rel: 'tools/check_revenue_page.js' },         // 42 条（A 12 + B 12 + C 6 + D 4 + F 8 覆盖范围装配）
  { key: 'check_revenue_store', rel: 'tools/check_revenue_store.js' },       // 35 条（A 5 结构 + B 18 行为 + C 4 红线 + D 8 接线）
  { key: 'check_revenue_manual', rel: 'tools/check_revenue_manual.js' },     // 59 条（A 5 结构 + B 10 口径真跑 + C 7 老板能力 + D 5 落库 + E 15 分次填与上月参考 + F 9 真跑分支 + G 8 拍照当参考）
  { key: 'check_card_live_cost', rel: 'tools/check_card_live_cost.js' },      // 86 条（R746：P-⑥ 变异体喂回判据 + P-⑦ 判据一致性；A 5 结构 + B 4 引擎单源 + C 8 不打扰 + D 5 接线 + E 11 还差哪个数 + F 6 团购价归位 + G 11 排第几 + H 5 真机实测 + I 6 品类模板 + J 4 二次实测 + K 5 排版 + L 5 单价口径 + M 5 进货价主显 + L 接缝拆 3（五层链路））
  { key: 'check_card_find', rel: 'tools/check_card_find.js' },          // 13 条（A 6 置顶入口 + B 5 搜索面 + C 2 上限前提）
  { key: 'check_orphan_handler', rel: 'tools/check_orphan_handler.js' },   // 7 条（扫描面 2 + 孤儿零命中 1 + 非恒真 1 + E 死链 2 + F 反向孤儿 1）
  { key: 'check_comment_safety', rel: 'tools/check_comment_safety.js' },     // 7 条（A/B 行注释 + C 兜底 + D-G 自证）
  { key: 'check_r714_decisions', rel: 'tools/check_r714_decisions.js' },  // 20 条（A 4 + B 7 + C 3 + D 6 加权算法层）
  { key: 'check_sales_sample_facts', rel: 'tools/check_sales_sample_facts.js' }, // 10 条（A 1 + B 3 + C 3 + D 3 反恒真）
  { key: 'check_r729_weighted_wiring', rel: 'tools/check_r729_weighted_wiring.js' }, // 27 条（A 8 + B 5 + C 3 + D 5 全渠道加权 + E 6 全渠道销量榜）
  // R731 新增时漏登记（本轮 R732 补记，诚实标注 —— 它此前不受断言数守卫保护）
  { key: 'check_island_back', rel: 'tools/check_island_back.js' }, // 25 条（A 判据行为面 + B 路由纯函数 + C 三页接线 + D 反恒真 + E 覆盖面）
  { key: 'check_amort_switch_matrix', rel: 'tools/check_amort_switch_matrix.js' }, // 48 条（A 引擎开关零影响 + B 台账 + C 快照 + D 导出 + E 沙盘 + F 11 页 + 入口可达性 + G 变异）
  { key: 'check_amort_display_caliber', rel: 'tools/check_amort_display_caliber.js' }, // 25 条（R741：H 页首恒等于台账应摊额 9 + I 归档快照 7 + L 归档金额维度 6 + J 变异回灌 3）
  { key: 'check_archive_no_fake', rel: 'tools/check_archive_no_fake.js' }, // 24 条（R845 +7 E 段留痕成对含资产留痕；R842 +2 D 段结账锁给出口；R839 +3 C 段一致性闸门；R741：S 扫描面 2 + A 归档不许造账 6 + B 反恒真 4）
  // R742 新增：摊销「万无一失」不变量守卫纳入断言数下界保护 —— 它的 A/B/C/D/E/F/G 七段 + 每条变异回灌，
  //   删掉任一段（如把 C 闭包撤掉、或把 D 可加性判据改假）判据仍全绿而证明力归零，只有本守卫能发现。
  { key: 'check_amort_invariants', rel: 'tools/check_amort_invariants.js' }, // 21 条（R742：A 同源 3 + B 时区一致 2 + C 闭包 5 + D 可加性 3 + E 重叠 3 + F 店铺纯度 1 + G 模拟对账 4）
  // R743：跨月数学性质守卫纳入断言数下界保护 —— 它有 6 段护栏与 4 条变异回灌，
  //   删掉任一段（或把随机样本数调小）判据仍全绿，只有本守卫能发现（与 round73 同族）。
  { key: 'check_amort_metamorphic', rel: 'tools/check_amort_metamorphic.js' }, // 16 条（R743：① 平移 2 + ② 叠加 2 + ③ 对拍 2 + ④ 闭包 2 + ⑤ 边界 4 + ⑥ 自失效 4）
  // R744：处置损失口径守卫纳入断言数下界保护 —— 它有归档冻结真跑与 4 条变异回灌，
  //   删掉任一段判据仍全绿，只有本守卫能发现（与 round73 同族）。
  { key: 'check_amort_disposal', rel: 'tools/check_amort_disposal.js' }, // 24 条（R744：A 金额 4 + B 时间 4 + C 闭包 2 + D 归档冻结 5 + E 同源 3 + F 自失效 3）
  // R746：元审计发现这 5 个 M3 守卫不在下界保护内 —— 删其反恒真护栏仍全绿（round73 同族）。
  { key: 'check_m3_card_roundtrip', rel: 'tools/check_m3_card_roundtrip.js' },    // 39 条（往返保真；R788 复制逻辑搬到 copyCardCore，扫描面随迁 +新增 ③-n 只许委托）
  { key: 'check_m3_margin_bands', rel: 'tools/check_m3_margin_bands.js' },        // 15 条（毛利率色阶单源）
  { key: 'check_m3_page_behavior', rel: 'tools/check_m3_page_behavior.js' },      // 29 条（编辑页行为）
  { key: 'check_m3_storage_isolation', rel: 'tools/check_m3_storage_isolation.js' }, // 40 条（本地存储隔离）
  { key: 'check_m3_chain_clarity', rel: 'tools/check_m3_chain_clarity.js' },      // 31 条（链条清晰度）
  { key: 'check_revenue_missing_cols', rel: 'tools/check_revenue_missing_cols.js' }, // 22 条（R746：营收缺列 fail-closed，含变异回灌）
  { key: 'check_bill_parse_prod_sync', rel: 'tools/check_bill_parse_prod_sync.js' }, // 18 条（R746：生产 parseBillMatrix 真表 9081 分 + 同源 + 变异）
  { key: 'check_net_unit_parity', rel: 'tools/check_net_unit_parity.js' }, // 13 条（R747：参数化对拍 5副本等价 + 差异可解释 + 误传陷阱 + 变异）
  { key: 'check_dsi1_error_channel', rel: 'tools/check_dsi1_error_channel.js' }, // 13 条（R747：行级错误走 ok diagnosis + api.js 全局不动 + 变异）
  { key: 'check_db_health_check', rel: 'tools/check_db_health_check.js' }, // 18 条（R748：备份四态 + 集合可读性 + 边界 + 自保 + 不越线声明 + 变异）
  // 2026-11-24（R752）：耗用核查。**为什么必须受守**：本套件的核心断言是
  //   ① 恒等式「耗用偏差 ≡ 采购偏差」（4 组数据）② 四种「算不了」必须拦住 ③ 文案键必须真实存在。
  //   其中任一条被删，都会让"给假数"重新变成可能，而门禁照绿 —— 正是本守卫存在的理由。
  { key: 'consume_derive', rel: 'utils/consumeDerive.selftest.js' }, // 60 条
  { key: 'material_usage', rel: 'utils/materialUsage.selftest.js' }, // 41 条（R754 第二期：出成率还原毛料 + 无理论值不给 0 + 页面接线）
  { key: 'price_variance', rel: 'utils/priceVariance.selftest.js' }, // 19 条（R755 第三期：量价恒等式 + 掩盖场景必须拆出来）
  { key: 'consume_store', rel: 'utils/consumeStore.selftest.js' }, // 32 条（R757 T1：坏数据不白屏 + 上云接线）（恒等式 + 四种算不了 + 反恒真 + 文案键存在性）
  { key: 'consume_dualwrite', rel: 'tools/check_consume_dualwrite.js' }, // 14 条（R757 交叉审计：三个真丢数据洞 + 变异回灌）
  // R897 新增：外卖净额录入两条守卫纳入断言数下界保护。
  //   为什么必须受守：外卖段是「钱」的入口，它的核心证明力全在变异腿（8 条）——
  //   删掉 I 组 4 条「草稿回填也必须过装配口」，`applyDraftFromStorage` 重新绕过装配口时
  //   判据仍全绿，而真机（带着旧草稿）必然复现「只有 2 行」。
  //   这正是 R897 真机事故的复发点，只有本守卫能发现。
  { key: 'check_takeaway_net', rel: 'tools/check_takeaway_net.js' }, // 22 条（N1-N7：导出面收口 + 18 个死函数不得复活 + 反向腿）
  { key: 'check_takeaway_net_behavior', rel: 'tools/check_takeaway_net_behavior.js' }, // 43 条（A-H 页面桩真跑 7 条装配路径 + I 草稿回填 4 + 8 条变异回灌）
  { key: 'promo_calc', rel: 'utils/promoCalc.selftest.js' }, // 106 条（R764 补 20：每满/封顶 + 赠品成本口径 + 第四段效果评估 + 页面接线；R763 补 4：满减客单价 note/推导式 + 页面接线；R761 补 18：券口径纠偏+限用提示+第三段反算）（R757 10 类折算 + R759 折扣换算独立入口/推导式 11 条；国外基准对拍 + 流水≠客流）
];

const HIST = ['原写', '此前', '曾写', '旧值', '历史', 'round', '轮次', '演进'];
const NEAR = 120;

let pass = 0, fail = 0;
const ok = (id, msg) => { pass++; console.log('  ✅ ' + id + ' ' + msg); };
const no = (id, msg) => { fail++; console.log('  ❌ ' + id + ' ' + msg); };
const section = (t) => console.log('\n===== ' + t + ' =====');
const readAbs = (abs) => fs.readFileSync(abs, 'utf8');

/** 工作树递归扫 .md（坑⑱：不用 git ls-files） */
function scanMd() {
  const out = [];
  const walk = (d) => {
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      const abs = path.join(d, e.name);
      if (e.isDirectory()) {
        if (['node_modules', '.git', 'tools', 'cloudfunctions', 'miniprogram'].includes(e.name)) continue;
        walk(abs);
      } else if (e.name.endsWith('.md')) out.push(abs);
    }
  };
  walk(ROOT);
  return out;
}

/** 找重启键（CJK 文件名，按前缀实找） */
function findRestartDoc() {
  let ents = [];
  try { ents = fs.readdirSync(SPEC_DIR); } catch (e) { return null; }
  const hit = ents.filter((n) => n.startsWith('★知识存储点'));
  return hit.length ? path.join(SPEC_DIR, hit[0]) : null;
}

// ============ A0 实算单源：真跑每个套件 ============
section('A0 实算单源（逐个真跑套件脚本，不抄字面量）');
const actual = {};
let runErr = 0;
for (const c of CASES) {
  try {
    const out = execFileSync(NODE, [path.join(ROOT, c.rel)], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const m = /(\d+)\s*通过\s*\/\s*(\d+)\s*失败/.exec(out);
    if (!m) { no('A0-' + c.key, `stdout 里解析不到「N 通过 / M 失败」(${c.rel})`); runErr++; continue; }
    actual[c.key] = Number(m[1]);
    console.log(`  · ${c.rel} → ${actual[c.key]} 通过`);
  } catch (e) {
    no('A0-' + c.key, `实跑失败 rc≠0（${c.rel}）`); runErr++;
  }
}
if (runErr === 0) ok('A0-①', `${CASES.length} 个套件全部实跑成功（rc=0）且解析到通过数`);
if (Object.values(actual).every((v) => v > 0)) ok('A0-②', '各套件通过数均 > 0（下界非空）');
else no('A0-②', '存在通过数为 0 的套件 ⇒ 实算不可信');

// ============ A1 唯一声明处 ============
section('A1 唯一声明处（重启键内的语义标记行）');
const restartAbs = findRestartDoc();
if (!restartAbs) { no('A1-①', '未找到 ★知识存储点_*.md（CJK 路径解析失败）'); }
const restartTxt = restartAbs ? readAbs(restartAbs) : '';
const declLines = restartTxt.split(/\r?\n/).filter((l) => l.includes(DECL_MARK));
if (restartAbs) {
  if (declLines.length === 1) ok('A1-①', `唯一声明处存在且仅 1 行（${path.basename(restartAbs)}）`);
  else no('A1-①', `声明行数为 ${declLines.length}（须恰为 1）`);
}

// 解析 `key`=N
const decl = {};
if (declLines.length === 1) {
  const re = /`?([A-Za-z0-9_]+)`?\s*=\s*(\d+)/g;
  let m;
  while ((m = re.exec(declLines[0])) !== null) decl[m[1]] = Number(m[2]);
}
section('A2 声明 ≡ 实跑（逐 key 比对）');
for (const c of CASES) {
  if (!(c.key in decl)) { no('A2-' + c.key, `声明行缺少 \`${c.key}\` 的断言数`); continue; }
  if (decl[c.key] === actual[c.key]) ok('A2-' + c.key, `声明 ${decl[c.key]} ≡ 实跑 ${actual[c.key]}`);
  else no('A2-' + c.key, `声明 ${decl[c.key]} ≠ 实跑 ${actual[c.key]}`);
}

// ============ A5 前提守卫（非恒真）============
section('A5 前提守卫（证明本守卫不是恒真）');
if (CASES.length >= 6) ok('A5-①', `受守套件 ${CASES.length} 个 ≥ 6（集合被改小即转红）`);
else no('A5-①', `受守套件仅 ${CASES.length} 个 < 6 ⇒ 覆盖面不足`);
const extra = Object.keys(decl).filter((k) => !CASES.some((c) => c.key === k));
if (extra.length === 0) ok('A5-②', '声明行无受守集合外的多余 key');
else no('A5-②', `声明行含未受守 key：${extra.join(', ')}`);

// A6 历史面非空（证明 HIST/排除面确实放过旧值，排除面写错会转红）
const allMd = restartAbs ? scanMd() : [];
let histHits = 0;
for (const abs of allMd) {
  if (abs === restartAbs) continue;          // 声明处自身不计
  if (!/review[\\/]/.test(abs)) continue;    // 历史陈述集中在 review/
  const t = readAbs(abs);
  for (const line of t.split(/\r?\n/)) {
    if (!/selftest_ui_fix|selftest_batch8b/.test(line)) continue;
    if (/27\s*(条|\s*\/\s*27)|48\s*条/.test(line)) { histHits++; break; }
  }
}
if (histHits >= 1) ok('A6-①', `历史面命中 ${histHits} 份旧值陈述（HIST 排除确实生效）`);
else no('A6-①', '历史面零命中 ⇒ 排除面可能打错，守卫前提失效');

// ============ A7 单源不扩散 ============
section('A7 单源不扩散');
// 🔴 P2 审计收口：原判据扫全仓 .md（含 .workbuddy/ 工作区记忆、review/evidence/ 临时证据），
//   任何本机临时文档原样引用声明标记都会让全量门禁复红。单源约束管的是**仓库真相源**，
//   故收窄到「已入库 .md」；前提（集合非空且含重启键）并入本条断言，不新增断言数。
const trackedMd = new Set(
  execFileSync('git', ['-c', 'core.quotepath=false', 'ls-files'], { cwd: ROOT, encoding: 'utf8' })
    .split(/\r?\n/).filter((f) => f.endsWith('.md')));
const restartRel = restartAbs ? path.relative(ROOT, restartAbs).replace(/\\/g, '/') : '';
const trackedOk = trackedMd.size > 0 && trackedMd.has(restartRel);
const spread = allMd.filter((abs) => {
  if (abs === restartAbs) return false;
  const r = path.relative(ROOT, abs).replace(/\\/g, '/');
  return trackedMd.has(r) && readAbs(abs).includes(DECL_MARK);
});
if (spread.length === 0 && trackedOk) ok('A7-①', '仅重启键一处自称本口径单源（已入库面）');
else no('A7-①', `另有 ${spread.length} 处自称本口径单源：${spread.map((a) => path.relative(ROOT, a).replace(/\\/g, '/')).join(', ')}`);

// ============ W 弱面（只明示，不判红）============
section('W 弱面：specs 内当前态引用与实跑不符（明示，不判红）');
let weak = 0;
for (const abs of allMd) {
  if (!/specs[\\/]/.test(abs)) continue;
  const rel = path.relative(ROOT, abs).replace(/\\/g, '/');
  const t = readAbs(abs);
  t.split(/\r?\n/).forEach((line, i) => {
    if (line.includes(DECL_MARK)) return;
    if (HIST.some((w) => line.includes(w))) return;
    for (const c of CASES) {
      const kp = line.indexOf(c.key);
      if (kp < 0) continue;
      const m = /(\d+)\s*(?:条|通过|\s*\/\s*\d+\s*全绿)/.exec(line.slice(kp, kp + NEAR));
      if (!m) continue;
      // 「新增 N 条」是**增量**口径，不是全集 ⇒ 跳过（坑⑭ 同族：裸扫数字必误杀）
      if (/新增/.test(line.slice(Math.max(0, kp - 30), kp + m.index))) continue;
      const v = Number(m[1]);
      if (v !== actual[c.key]) {
        weak++;
        console.log(`  ⚠️ ${rel}:${i + 1} ${c.key} 写 ${v} / 实跑 ${actual[c.key]}`);
      }
    }
  });
}
if (weak === 0) console.log('  （无不符）');
console.log(`  · 弱面共 ${weak} 条（只明示，不判红 —— 可能是子集/另一口径）`);
ok('W-①', `弱面扫描完成：${weak} 条明示（弱面只提示、不判红）`);

console.log(`\n===== 套件断言数口径守卫结果：${pass} 通过 / ${fail} 失败 =====`);
process.exit(fail === 0 ? 0 : 1);
