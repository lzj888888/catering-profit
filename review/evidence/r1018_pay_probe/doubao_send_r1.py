# -*- coding: utf-8 -*-
"""桌面豆包 R1 投喂：粘贴图片+文字，先截图核验，不发送"""
import sys, time, os
sys.path.insert(0, r'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/evidence/r1018_pay_probe')
from _doubao_desk_lib import *

D = r'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/evidence/r1018_pay_probe/'
h = get_main()
assert bring_front(h), '置前失败'
print('HWND', h, 'RECT', rect(h))

img = combine_top()
print('COMBINED', img)
print('CLIP_IMG', set_clipboard_image(img))

# 输入框两次点击才落焦（R218/R223）：首次激活窗口，第二次进输入框
click(900, 850); time.sleep(0.85)
click(900, 850); time.sleep(0.5)
key(VK['V'], ctrl=True); time.sleep(1.6)     # 粘贴图片

txt = open(D + 'doubao_desk_payload_r1.txt', encoding='utf-8').read()
set_clipboard(txt)
assert get_clipboard() == txt, '文本剪贴板回读不一致'
key(VK['V'], ctrl=True); time.sleep(1.6)     # 粘贴文字

screenshot_screen(D + '72_doubao_pasted_r1.png')
print('PASTED SHOT OK')
