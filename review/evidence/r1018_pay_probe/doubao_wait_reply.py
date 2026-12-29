# -*- coding: utf-8 -*-
"""等待桌面豆包本轮回答完成：滚到底 + OCR 尾部 + 连续稳定判据"""
import sys, time, subprocess
sys.path.insert(0, r'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/evidence/r1018_pay_probe')
from _doubao_desk_lib import *

D = r'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/evidence/r1018_pay_probe/'
OCR = r'C:/Users/lzj/.workbuddy/skills/win-desktop-control/scripts/ocr_screen.py'
PY = r'C:/Users/lzj/.workbuddy/binaries/python/envs/default/Scripts/python.exe'

def tail_text(tag):
    bring_front(get_main())
    for _ in range(4):
        scroll(1000, 500, -900)   # 向下滚到底，避免视口不跟随生成
        time.sleep(0.3)
    p = D + '80_wait_%s.png' % tag
    screenshot_screen(p)
    r = subprocess.run([PY, OCR, 'read', p], capture_output=True, text=True, encoding='utf-8', errors='replace')
    t = (r.stdout or '').strip()
    return p, t[-400:].replace('\n', ' | ')

prev, stable = '', 0
for i in range(12):
    p, tail = tail_text(i)
    print('[%02d] %s' % (i, tail), flush=True)
    stable = stable + 1 if tail == prev and tail else 0
    prev = tail
    if stable >= 2:
        print('STABLE at round', i, flush=True)
        break
    time.sleep(25)
print('DONE_WAIT')
