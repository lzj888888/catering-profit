# -*- coding: utf-8 -*-
"""R1031：删除不存在的「售卖卡」术语，改为真实规格区每100g/复制成独立卡；补称重边界（双副本一致）"""
import io, json, re

P = r'C:\Users\lzj\WorkBuddy\Claw\catering-profit\miniprogram\i18n\terms.js'
S = r'C:\Users\lzj\WorkBuddy\Claw\catering-profit\specs\dev-specs\i18n\terms.js'

STEP4 = {
    'no': '4',
    'title': '定份量：用「每100g」规格试算，或复制成独立卡',
    'how': '不用另建新卡：打开上面卤鸡爪/猪蹄/鸭脖的批卡 → 规格区启用「每100g」→ 填「这一份多少克」（示例 200g，150g/350g/1斤随你改）→ 填每100g售价 → 点「规格试算」。想按实际称重更准，点「复制成独立卡（更准）」，复制后只改主料用量即可。按斤/按两论卖的，新建卡时产出单位直接选「斤」或「两」。',
    'fill': '填：这一份 200g（0.4 斤）+ 每100g售价 ⇒ 这份成本 鸡爪 9.68 元 · 猪蹄 16.30 元 · 鸭脖 11.19 元',
    'out': '这是快照机制：批卡改了要同步规格/独立卡，新成本才进账；每单现称、份量不固定的店，按「每100g单位成本 × 当月售出斤数」月底折算',
}
RULE = '一锅多品种怎么分：卤水料按各品种生货斤数（1 份 = 1 斤）、小料按斤数等比、香料包 150 元按 3 锅摊再按斤分、盐姜按斤——全按斤走，混几个品种都不串账。三条硬约束：汤重恒定 · 每锅下货 ≤ 汤重 2/3～3/4 · 料包按 2～4 锅摊。称重边界：系统不按每单实际克数自动扣减，现称店按「每100g成本×当月售出斤数」折算，或按常见重量复制成独立卡。'

for path in (P, S):
    s = io.open(path, 'r', encoding='utf-8', newline='').read()
    eol = '\r\n' if '\r\n' in s else '\n'
    # 1) lucaiSteps 行整体 JSON 解析替换 index 4
    m = re.search(r'^      lucaiSteps: (\[.*\]),\r?$', s, re.M)
    assert m, (path, 'lucaiSteps line not found')
    steps = json.loads(m.group(1))
    assert len(steps) == 7 and steps[4]['no'] == '4', len(steps)
    steps[4] = STEP4
    s = s[:m.start()] + '      lucaiSteps: ' + json.dumps(steps, ensure_ascii=False) + ',' + s[m.end():]
    # 2) lucaiRule 行整体替换
    m2 = re.search(r"^      lucaiRule: '[^']*',\r?$", s, re.M)
    assert m2, (path, 'lucaiRule line not found')
    s = s[:m2.start()] + "      lucaiRule: '" + RULE + "'," + s[m2.end():]
    assert '售卖卡' not in s, 'terms still has 售卖卡'
    io.open(path, 'w', encoding='utf-8', newline='').write(s)
print('IDENTICAL', io.open(P, 'rb').read() == io.open(S, 'rb').read())
