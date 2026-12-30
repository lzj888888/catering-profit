# -*- coding: utf-8 -*-
"""R1028：卤菜两锅真账 + 折扣压力测试 8 折例子（terms 双副本逐字节一致）"""
import io, json

P = r'C:\Users\lzj\WorkBuddy\Claw\catering-profit\miniprogram\i18n\terms.js'
S = r'C:\Users\lzj\WorkBuddy\Claw\catering-profit\specs\dev-specs\i18n\terms.js'

LUCAI_KEYS = {
    'lucaiTitle': '卤菜老汤怎么建卡？看两锅真账',
    'lucaiBadge': '只读示范 · 样例数字不进你的店',
    'lucaiCore': '起汤只算一次底价，每锅只填本锅续料——两锅真账摆出来，就知道每个框填什么。',
    'lucaiLedger': [
        {'title': '起汤卡（建一次，续料不回头改）', 'rows': [
            {'label': '猪棒骨 5 斤 × 22 元', 'val': '220 元'},
            {'label': '鸡架 6 斤 × 12 元', 'val': '72 元'},
            {'label': '姜葱 1.2 斤 × 10 元', 'val': '12 元'},
            {'label': '起汤香料包 0.8 斤 × 150 元', 'val': '120 元'},
            {'label': '料酒冰糖', 'val': '26 元'},
            {'label': '水 30L（单价填 0）', 'val': '0 元'},
        ], 'result': '起汤 450 元 ÷ 150 份 = 3.00 元/斤底价（1 份 = 1 斤生货，只估这一次）'},
        {'title': '第一锅：卤鸡爪 30 斤生货（套 5 行骨架）', 'rows': [
            {'label': '生鸡爪 15000g（30 斤 × 15 元）', 'val': '450 元'},
            {'label': '卤水料 30 份 × 3.00 元', 'val': '90 元'},
            {'label': '本锅续料费（糖/生抽/老卤膏 38 + 料包 150÷3锅 50）', 'val': '88 元'},
            {'label': '盐', 'val': '3 元'},
            {'label': '姜', 'val': '4 元'},
        ], 'result': '合计 635 元 ⇒ 出锅熟货 25.5 斤（出成 85%）⇒ 24.90 元/斤 ⇒ 同步「卤鸡爪·200g」= 9.96 元/份'},
        {'title': '第二锅：续汤再卤 30 斤（起汤卡不动）', 'rows': [
            {'label': '生鸡爪仍是 30 斤', 'val': '450 元'},
            {'label': '卤水料 30 份 × 3.00 元（起汤卡不动）', 'val': '90 元'},
            {'label': '本锅续料费仍 95 元（88 + 盐 3 + 姜 4）', 'val': '95 元'},
        ], 'result': '合计仍 635 元 ⇒ 24.90 元/斤 ⇒ 9.96 元/份，两锅一模一样、不漂移'},
        {'title': '换锅改卤猪蹄 18 斤（下货变，补料等比）', 'rows': [
            {'label': '生猪蹄 9000g（18 斤 × 25 元）', 'val': '450 元'},
            {'label': '卤水料 18 份 × 3.00 元', 'val': '54 元'},
            {'label': '本锅续料费 53 + 盐 2 + 姜 2（按 18/30 等比）', 'val': '57 元'},
        ], 'result': '合计 561 元 ⇒ 出锅 13.5 斤（出成 75%）⇒ 41.56 元/斤'},
    ],
    'lucaiRule': '守住三条：汤重恒定（蒸发补水、汤多烧浓）、每锅下货不超汤重 2/3～3/4、小料按本锅货量等比补、料包按 2～4 锅摊。',
    'lucaiTip': '老办法反例：把累计 550 元改除以新预估 200 斤 ⇒ 底价跳到 2.75；误把 100 元只除新增 50 斤 ⇒ 虚高到 11.00 元/斤。换汤时把起汤卡剩余未摊成本一次进最后一锅、老卡归档；月末只看「理论 vs 实际」差异，超 3 个百分点再查汤重/下货量/料包摊销，不逐锅改标准价。火锅底料同一口径：一批炒料÷实际产出，打锅按锅引用。',
    'lucaiGo': '去建成本卡 ›',
}

PROMO_KEYS = {
    'promoCaseTitle': '看一个完整例子：打 8 折，要多来一半客人才不亏',
    'promoCaseBody': '一天流水 8,000 元、毛利率 55%、每单 80 元 ⇒ 现在一天 100 单、毛利 4,400 元。打 8 折：折后毛利率 43.75%（每卖 100 元赚 43.8 元）。想保住 4,400 元，活动日流水要做到 10,057 元（+26%）——但每单从 80 降到 64 元，单量得从 100 单涨到 158 单（+57%）。流水只多四分之一，客人却要多来一半以上；越往下越吓人：5 折要一天卖 1,100 单（+1000%）才保住原毛利。',
    'promoCaseNote': '仅填入本页试算，不写进你的店铺和账目；点「去压力测试」看各档并排对比',
}

def emit(d):
    out = []
    for k, v in d.items():
        val = json.dumps(v, ensure_ascii=False) if isinstance(v, (list, dict)) else "'" + v + "'"
        out.append('      ' + k + ': ' + val + ',')
    return '\n'.join(out)

for path in (P, S):
    s = io.open(path, 'r', encoding='utf-8', newline='').read()
    eol = '\r\n' if '\r\n' in s else '\n'
    a = s.index('      // 🔴 R1022：卤菜建卡完整例子')
    b = s.index("      lucaiGo: '去建成本卡 ›',", a) + len("      lucaiGo: '去建成本卡 ›',")
    block = ('      // 🔴 R1028：卤菜两锅真账（起汤+第一锅卤鸡爪 / 第二锅续汤），只读可整块摘除' + eol
             + emit(LUCAI_KEYS).replace('\n', eol))
    s = s[:a] + block + s[b:]
    for k, v in PROMO_KEYS.items():
        import re
        pat = re.compile(r"^    " + k + r": '[^']*',", re.M)
        assert len(pat.findall(s)) == 1, (path, k, len(pat.findall(s)))
        s = pat.sub("    " + k + ": '" + v + "',", s, count=1)
    io.open(path, 'w', encoding='utf-8', newline='').write(s)

print('IDENTICAL', io.open(P, 'rb').read() == io.open(S, 'rb').read())
