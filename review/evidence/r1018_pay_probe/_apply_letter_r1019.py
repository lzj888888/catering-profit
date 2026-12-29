# -*- coding: utf-8 -*-
"""R1019 致餐饮老板的一封信 + 适合谁（双副本逐字节一致，保留原行尾）"""
import io

P = r"C:\Users\lzj\WorkBuddy\Claw\catering-profit\miniprogram\i18n\terms.js"
SPEC = r"C:\Users\lzj\WorkBuddy\Claw\catering-profit\specs\dev-specs\i18n\terms.js"
s = io.open(P, "r", encoding="utf-8", newline="").read()
eol = "\r\n" if "\r\n" in s else "\n"

old = (
    "    // 一封信：品牌价值段（数据 → 决策 → 思考），短、交心、不夸大" + eol +
    "    showcaseLetter: {" + eol +
    "      cap: '致餐饮老板的一封信'," + eol +
    "      paras: [" + eol +
    "        { strong: '', text: '开一家店，起早贪黑。流水看着不少，月底一算，钱却不知去哪了。' }," + eol +
    "        { strong: '', text: '我们懂这本糊涂账。' }," + eol +
    "        { strong: '餐饮智算不做收银，只帮你把账算清：', text: '这个月到底剩多少，每道菜赚几块，开店要花多少，跟同行比合不合适。' }," + eol +
    "        { strong: '', text: '账算清了，下一步怎么走，你心里有底。' }," + eol +
    "      ]," + eol +
    "      sign: '—— 餐饮智算'," + eol +
    "    },"
)
new = (
    "    // R1019：一封信先给「为什么要算账」的理由（少漏钱、少做错决定），不重复首屏「不做收银」定位" + eol +
    "    showcaseLetter: {" + eol +
    "      cap: '致餐饮老板的一封信'," + eol +
    "      paras: [" + eol +
    "        { strong: '', text: '开一家店，起早贪黑。流水看着不少，月底一算，钱却不知去哪了。' }," + eol +
    "        { strong: '', text: '很多老板不是不想算，是觉得「算不算都差不多」，也没那个空。' }," + eol +
    "        { strong: '算清账，不是为了记账，是为了少漏钱、少做错决定：', text: '卖得多却不赚的菜早一步调整，原料多耗一点下月就能收住，房租、人工压不压得住，签合同前先看清。' }," + eol +
    "        { strong: '', text: '账有数了，涨价、上活动、开分店，你拍板就不用靠感觉。不用懂会计，也不用天天记流水——填几次数，手机上随时翻，像身边多了个懂算账的帮手，小白也能把账看明白。' }," + eol +
    "      ]," + eol +
    "      sign: '—— 餐饮智算'," + eol +
    "    }," + eol +
    "    // R1019：让老板对号入座 —— 按「处境」分 5 类，不按功能罗列；口径逐条对齐真实实现" + eol +
    "    showcaseFit: {" + eol +
    "      cap: '如果你是这几种情况，用得上'," + eol +
    "      items: [" + eol +
    "        { no: '01', tag: '怕麻烦 · 没时间', desc: '身边没专业财务：这个月到底剩多少、买进的料和用掉的料对不对得上，填几次数就有数。' }," + eol +
    "        { no: '02', tag: '在意财务隐私', desc: '又想找人帮着录：账只存在你自己的微信云账号里，不向第三方提供；请员工帮录菜品和原料成本，他也看不到你的营业额和利润。' }," + eol +
    "        { no: '03', tag: '想控成本 · 怕浪费', desc: '哪道菜在白忙、哪样料多耗了、损耗有没有超标，早看出来早收一手。' }," + eol +
    "        { no: '04', tag: '要拍板 · 做活动', desc: '选新店址、算前期投入；满减打几折还有没有赚头、盈亏平衡点和毛利率怎么变，改一个数当场重算，近几个月的走势也在。' }," + eol +
    "        { no: '05', tag: '随时看 · 交数', desc: '手机随时翻每道菜和每月的账，报表能导出发给合伙人或会计；想做诊断，基础数据也现成。' }," + eol +
    "      ]," + eol +
    "    },"
)
assert s.count(old) == 1, "目标段未唯一命中: %d" % s.count(old)
s = s.replace(old, new, 1)
io.open(P, "w", encoding="utf-8", newline="").write(s)
io.open(SPEC, "w", encoding="utf-8", newline="").write(s)
print("terms 双副本已更新, identical=%s, eol=%r" % (io.open(P, "rb").read() == io.open(SPEC, "rb").read(), eol))
