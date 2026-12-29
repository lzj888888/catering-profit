# -*- coding: utf-8 -*-
"""桌面豆包 R2 投喂：切回对话 tab → 粘贴修改意见 → 精确蓝钮发送"""
import sys, time
from PIL import Image
sys.path.insert(0, r'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/evidence/r1018_pay_probe')
from _doubao_desk_lib import *

D = r'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/evidence/r1018_pay_probe/'
assert bring_front(get_main())
click(814, 101); time.sleep(1.2)          # 切回对话 tab「智库底座项目规划」

txt = open(D + 'doubao_desk_payload_r2.txt', encoding='utf-8').read()
set_clipboard(txt)
cb = get_clipboard()
assert cb.replace('\r\n', '\n').strip() == txt.replace('\r\n', '\n').strip(), (len(cb), len(txt))

click(900, 850); time.sleep(0.85)
click(900, 850); time.sleep(0.5)
key(VK['V'], ctrl=True); time.sleep(1.5)
p = D + '84_r2_pasted.png'
screenshot_screen(p)

im = Image.open(p).convert('RGB')
pts = [(x, y) for y in range(880, 990) for x in range(1380, 1500)
       if (lambda r, g, b: b > 170 and b - r > 60 and g > 80)(*im.getpixel((x, y)))]
assert len(pts) > 400, '蓝色发送钮未找到'
xs = sorted(q[0] for q in pts); ys = sorted(q[1] for q in pts)
cx, cy = xs[len(xs)//2], ys[len(ys)//2]
print('BTN', cx, cy, 'n=', len(pts))
click(cx, cy); time.sleep(2.5)
screenshot_screen(D + '85_r2_sent.png')
print('R2 SENT')
