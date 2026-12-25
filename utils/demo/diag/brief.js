// cloudfunctions/getDiagnosis/brief.js —— 免费简诊层（R928a · R927f/R927g 终裁）
//
// 为什么单独成文件：`getDiagnosis` 的完整出参（11 项逐项分数/结论/依据、全部信号、短板 Top3、
//   行动建议、近三月利润明细）在收费期只该给已开通（订阅/单次额度/24h 缓存）的店。
//   R927f 终裁：**免费简诊 = 等级 + 分数 + 覆盖率 + 最严重 1 条风险信号；最多展示 11 项标题不给结论**。
//   「未付费只靠前端藏 UI」是终裁点名的漏锁 ⇒ 服务端必须先裁掉字段，再让页面按 tier 渲染。
//
// 口径（与页面三条对外口径一致，改这里前先读 result.js 头注）：
//   · redlineHit 只留第 1 条（最严重）；anchors（短板 Top3）/plan/basis/display 一律不下发；
//   · metrics 只留「标题 + 权重 + 有没有数据」——分数、note、basis 全部删掉；
//   · derived 只留 monthsUsed/month（让「只记了 1 个月账」的出路仍说得清），
//     连亏月数 / 月均净亏损属趋势证据 ⇒ 完整报告。
// 纯函数、零 IO，便于 selftest / 守卫直接构造边界。

function buildBrief(out) {
  const o = out || {};
  const dg = o.diagnosis || {};
  const dv = o.derived || {};
  const hits = Array.isArray(dg.redlineHit) ? dg.redlineHit : [];
  const metrics = Array.isArray(dg.metrics) ? dg.metrics : [];
  const first = hits[0] || null;

  return {
    diagnosis: {
      level: dg.level || 'insufficient',
      score: (dg.score === undefined) ? null : dg.score,
      coverage: (dg.coverage === undefined) ? null : dg.coverage,
      // 最严重 1 条（只给 code/label/evidence；evidence 是这一条信号自己的数字）
      redlineHit: first ? [{ code: first.code || '', label: first.label || '', evidence: first.evidence || '' }] : [],
      // 最多展示 11 项标题：不给分数/结论/判定依据（hasData 决定「待补」占位与缺项引导）
      metrics: metrics.map((m) => ({
        key: m.key || '',
        label: m.label || '',
        weight: m.weight || 0,
        kind: m.kind || 'manual',
        hasData: !!m.hasData,
      })),
    },
    derived: {
      monthsUsed: (dv.monthsUsed === undefined) ? 0 : dv.monthsUsed,
      month: dv.month || '',
    },
  };
}

module.exports = { buildBrief };
