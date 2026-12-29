# -*- coding: utf-8 -*-
"""桌面豆包 R3：发送 v2 真机实拍图 + 终审意见"""
import sys, time
from PIL import Image
sys.path.insert(0, r'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/evidence/r1018_pay_probe')
from _doubao_desk_lib import *

D = r'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/evidence/r1018_pay_probe/'
a = Image.open(D + '92_showcase_v2_top.png').convert('RGB')
b = Image.open(D + '93_showcase_v2_fit.png').convert('RGB')
out = Image.new('RGB', (max(a.width, b.width), a.height + b.height), (247, 242, 230))
out.paste(a, (0, 0)); out.paste(b, (0, a.height))
comb = D + '94_showcase_v2_combined.png'
out.save(comb)

assert bring_front(get_main())
click(814, 101); time.sleep(1.0)          # 切回对话 tab

print('CLIP_IMG', set_clipboard_image(comb))
click(900, 850); time.sleep(0.85)
click(900, 850); time.sleep(0.5)
key(VK['V'], ctrl=True); time.sleep(1.6)  # 图片

txt = open(D + 'doubao_desk_payload_r3.txt', encoding='utf-8').read()
set_clipboard(txt)
cb = get_clipboard()
assert cb.replace('\r\n', '\n').strip() == txt.replace('\r\n', '\n').strip(), (len(cb), len(txt))
key(VK['V'], ctrl=True); time.sleep(1.6)  # 文字

p = D + '95_r3_pasted.png'
screenshot_screen(p)
im = Image.open(p).convert('RGB')
pts = [(x, y) for y in range(880, 990) for x in range(1380, 1500)
       if (lambda r, g, b: b > 170 and b - r > 60 and g > 80)(*im.getpixel((x, y)))]
assert len(pts) > 400, '蓝色发送钮未找到'
xs = sorted(q[0] for q in pts); ys = sorted(q[1] for q in pts)
cx, cy = xs[len(xs)//2], ys[len(ys)//2]
print('BTN', cx, cy, 'n=', len(pts))
click(cx, cy); time.sleep(2.5)
screenshot_screen(D + '96_r3_sent.png')
print('R3 SENT')
