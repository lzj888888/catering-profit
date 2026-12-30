# -*- coding: utf-8 -*-
"""R1023：卤菜/火锅分摊口径统一为「按锅补料、按锅分摊」（双副本同步）"""
import io, json

P = r'C:\Users\lzj\WorkBuddy\Claw\catering-profit\miniprogram\i18n\terms.js'
S = r'C:\Users\lzj\WorkBuddy\Claw\catering-profit\specs\dev-specs\i18n\terms.js'

REPL = [
("{ q: '卤菜老汤怎么建卡？', a: '一锅卤水总成本 ÷ 你估的「能卤多少斤生货」＝每斤摊费；续料要同时改累计成本和预估总斤数，再两级同步。', btn: '看完整例子 ›', url: '/pages/help/index?case=lucai' },",
 "{ q: '卤菜老汤怎么建卡？', a: '起汤卡算一次底价（起汤成本÷预计总可卤生货斤数），以后续料不回头改它；每锅补的小料和料包摊销加在当锅批卡里，按锅分摊、不滚累计。', btn: '看完整例子 ›', url: '/pages/help/index?case=lucai' },"),
]
NEW = {
  "lucaiCore": '核心是「起汤底价 + 本锅续料」两段，不滚累计分母：起汤底价 = 起汤总成本 ÷ 预计可卤生货斤数（建一次不再改）；每锅续料 = 本锅实际补的小料 + 料包摊销，分子分母都是当锅确定值，成本不漂移。先守住三条：汤重恒定、每锅下货不超过汤重 2/3～3/4、小料按本锅货量等比补。',
  "lucaiFix": '原料进价、起汤实际投料、每锅下锅生货斤数、出锅熟货斤数、本锅实际补料金额',
  "lucaiEst": '起汤时预计总共能卤多少斤生货（例 150 斤，只估这一次）、出成率（鸡爪 85%）、每份卖多少克（200g）；香辛料包按 2～4 锅摊一次',
  "lucaiSteps": [
    {"no": "0", "title": "先把原料档案建好", "text": "建生鸡爪、生猪蹄、猪棒骨、鸡架、香料包、盐、姜，填真实进价和单位换算（1 斤 = 500g）。"},
    {"no": "1", "title": "起汤：建一次「五香卤水料」底价卡", "text": "选模板「五香卤水料」→ 模式 B；示例起汤成本 450 元、产出 150 份（1 份 = 1 斤生货起汤底价）⇒ 3 元/斤。这张卡建一次，续料时不再回头改它。"},
    {"no": "2", "title": "每锅卤制：起汤底价 + 本锅续料费", "text": "卤鸡爪批卡＝生鸡爪 15000g ＋ 卤水料 30 份（起汤底价 90 元）＋ 本锅续料费 ＋ 盐姜，产出熟货 25.5 斤（出成 85%）；卤猪蹄批卡＝生猪蹄 9000g ＋ 卤水料 18 份 ＋ 本锅续料费 ＋ 盐姜，产出 13.5 斤。续料费按本锅货量等比补小料，料包按 2～4 锅摊一次（如 150 元料包 ÷ 3 锅 = 50 元/锅），把本锅实际金额填进「本锅续料费」这一行。"},
    {"no": "3", "title": "续料不改起汤卡，汤重和下货量稳住", "text": "下一锅照旧只填自己的「本锅续料费」，起汤底价 3 元/斤不变。汤重保持恒定（蒸发就补水、汤多了烧浓或撇掉多余清液），每锅下货不超过汤重 2/3～3/4，补料比例才稳、成本才不漂移。"},
    {"no": "4", "title": "同步售卖卡才生效", "text": "保存卤制批卡后，同步对应的「卤鸡爪·200g」「卤猪蹄·200g」售卖卡——这是快照机制，不是 bug；不同步，新成本不进账。"},
  ],
  "lucaiTip": '换汤收尾：这锅汤倒掉/换新时，把起汤卡剩余未摊完的成本一次进最后一锅，老卡归档、新汤起新卡。月末只看「理论 vs 实际」差异，超 3 个百分点再查汤重是否恒定、每锅下货有没有超汤重 2/3、料包有没有按次摊销，不逐锅改标准价。火锅底料同样按「一批炒料/炼油 ÷ 实际产出 → 打锅按锅引用」，不滚累计预估。',
}

for p in (P, S):
    s = io.open(p, 'r', encoding='utf-8', newline='').read()
    eol = '\r\n' if '\r\n' in s else '\n'
    for a, b in REPL:
        assert s.count(a) == 1, (p, a[:40], s.count(a))
        s = s.replace(a, b, 1)
    lines = s.splitlines(True)
    for k, v in NEW.items():
        val = json.dumps(v, ensure_ascii=False) if isinstance(v, list) else "'" + v + "'"
        prefix = '      ' + k + ': '
        hit = [i for i, l in enumerate(lines) if l.startswith(prefix)]
        assert len(hit) == 1, (p, k, hit)
        lines[hit[0]] = prefix + val + eol
    s = ''.join(lines)
    io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('IDENTICAL', io.open(P, 'rb').read() == io.open(S, 'rb').read())
