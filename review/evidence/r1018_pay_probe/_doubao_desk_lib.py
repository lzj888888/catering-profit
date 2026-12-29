# -*- coding: utf-8 -*-
"""桌面豆包投喂公共库：置前、剪贴板图片(CF_DIB)、蓝色发送钮定位"""
import sys, time, ctypes
from PIL import Image
sys.path.insert(0, r'C:/Users/lzj/.workbuddy/skills/win-desktop-control/scripts')
from win_gui import (find_windows, rect, key, click, scroll, drag, screenshot_screen,
                     set_clipboard, get_clipboard, VK)

u = ctypes.windll.user32
k32 = ctypes.windll.kernel32
GMEM_MOVEABLE = 0x0002
CF_DIB = 8


def get_main():
    ws = [x for x in find_windows(title='豆包') if rect(x)[2] - rect(x)[0] > 1000]
    if not ws:
        raise RuntimeError('桌面豆包主窗未找到')
    return ws[0]


def bring_front(h):
    if rect(h)[0] == -32000:
        u.ShowWindow(h, 9)
    u.SetWindowPos(h, -1, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040)
    fg = u.GetForegroundWindow()
    tf = u.GetWindowThreadProcessId(fg, None)
    tt = u.GetWindowThreadProcessId(h, None)
    cur = k32.GetCurrentThreadId()
    u.AttachThreadInput(cur, tf, True)
    u.AttachThreadInput(cur, tt, True)
    u.SetForegroundWindow(h)
    u.AttachThreadInput(cur, tt, False)
    u.AttachThreadInput(cur, tf, False)
    time.sleep(0.6)
    return u.GetForegroundWindow() == h


def combine_top():
    """把首屏信纸图与适合谁信息卡图上下拼成一张长图"""
    base = r'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/evidence/r1018_pay_probe/'
    a = Image.open(base + '60_showcase_top.png').convert('RGB')
    b = Image.open(base + '61_showcase_fit.png').convert('RGB')
    w = max(a.width, b.width)
    out = Image.new('RGB', (w, a.height + b.height), (247, 242, 230))
    out.paste(a, (0, 0))
    out.paste(b, (0, a.height))
    p = base + '71_showcase_combined.png'
    out.save(p)
    return p


def set_clipboard_image(png_path):
    """把 PNG 以 CF_DIB 写进 Windows 剪贴板（无需 pywin32）"""
    im = Image.open(png_path).convert('RGB')
    w, h = im.size
    # BITMAPINFOHEADER (40 bytes) + bottom-up BGR rows (DWORD aligned)
    row = ((w * 3 + 3) // 4) * 4
    buf = bytearray(40 + row * h)
    import struct
    struct.pack_into('<IiiHHIIiiII', buf, 0, 40, w, h, 1, 24, 0, row * h, 0, 0, 0, 0)
    px = im.load()
    for y in range(h):
        src_y = h - 1 - y
        off = 40 + y * row
        for x in range(w):
            r, g, b = px[x, src_y]
            buf[off + x * 3] = b
            buf[off + x * 3 + 1] = g
            buf[off + x * 3 + 2] = r
    hmem = k32.GlobalAlloc(GMEM_MOVEABLE, len(buf))
    ptr = k32.GlobalLock(hmem)
    ctypes.memmove(ptr, bytes(buf), len(buf))
    k32.GlobalUnlock(hmem)
    if not u.OpenClipboard(0):
        raise RuntimeError('OpenClipboard 失败')
    try:
        u.EmptyClipboard()
        if not u.SetClipboardData(CF_DIB, hmem):
            raise RuntimeError('SetClipboardData(CF_DIB) 失败')
    finally:
        u.CloseClipboard()
    return (w, h, len(buf))


def find_send_round(png):
    """蓝色实心圆发送钮，限定输入框右下角 x 1380..1600, y 820..999"""
    from PIL import Image
    im = Image.open(png).convert('RGB')
    xs, ys = [], []
    for y in range(820, 999):
        for x in range(1380, 1600):
            r, g, b = im.getpixel((x, y))
            if b > 170 and b - r > 60 and g > 80:
                xs.append(x); ys.append(y)
    if len(xs) < 400:
        return None
    cx, cy = (min(xs) + max(xs)) // 2, (min(ys) + max(ys)) // 2
    return (len(xs), cx, cy, min(xs), min(ys), max(xs), max(ys))
