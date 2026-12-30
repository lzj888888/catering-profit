# -*- coding: utf-8 -*-
"""桌面豆包文件信箱 · 短指令发送器

相比旧版长文粘贴：
  - 按 Doubao.exe 进程定位窗口（标题随会话变也不丢）
  - 显式切到专用会话「智库底座项目规划」，并校验窗口标题，绝不误发到用户其它会话
  - 只发一行任务文件路径，正文与图片全走文件信箱
  - 发送钮按窗口矩形动态扫描，不写死坐标
"""
import argparse, ctypes, os, sys, time
from ctypes import wintypes
from PIL import Image

sys.path.insert(0, r'C:/Users/lzj/.workbuddy/skills/win-desktop-control/scripts')
from win_gui import (enum_windows, key, click, screenshot_screen,
                     set_clipboard, get_clipboard, VK, find_windows, rect)

u = ctypes.windll.user32
k = ctypes.windll.kernel32
ROOT = os.path.dirname(os.path.abspath(__file__))
TO = os.path.join(ROOT, 'TO_DOBAO')
OCR = r'C:/Users/lzj/.workbuddy/skills/win-desktop-control/scripts/ocr_screen.py'
PY = r'C:/Users/lzj/.workbuddy/binaries/python/envs/default/Scripts/python.exe'
CONV = '智库底座项目规划'


def title_of(h):
    b = ctypes.create_unicode_buffer(512)
    u.GetWindowTextW(h, b, 512)
    return b.value


def find_doubao():
    cands = []
    for h, c, t, w, hh in enum_windows():
        pid = wintypes.DWORD()
        u.GetWindowThreadProcessId(h, ctypes.byref(pid))
        ph = k.OpenProcess(0x1000, False, pid.value)
        if not ph:
            continue
        b = ctypes.create_unicode_buffer(1024)
        sz = wintypes.DWORD(1024)
        k.QueryFullProcessImageNameW(ph, 0, b, ctypes.byref(sz))
        k.CloseHandle(ph)
        if 'Doubao.exe' in b.value and w > 500:
            cands.append((w * hh, h))
    if not cands:
        raise RuntimeError('Doubao.exe 主窗未找到')
    return max(cands)[1]


def bring_front(h):
    u.ShowWindow(h, 3)             # SW_MAXIMIZE，不还原成小窗
    u.SetWindowPos(h, -1, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040)
    fg = u.GetForegroundWindow()
    tf = u.GetWindowThreadProcessId(fg, None)
    tt = u.GetWindowThreadProcessId(h, None)
    cur = k.GetCurrentThreadId()
    u.AttachThreadInput(cur, tf, True)
    u.AttachThreadInput(cur, tt, True)
    u.SetForegroundWindow(h)
    u.AttachThreadInput(cur, tt, False)
    u.AttachThreadInput(cur, tf, False)
    time.sleep(0.7)
    return u.GetForegroundWindow() == h, rect(h)


def ocr_center(png, phrase):
    import subprocess
    r = subprocess.run([PY, OCR, 'find', png, phrase, '--scale', '2'],
                       capture_output=True, text=True, encoding='utf-8', errors='replace')
    out = r.stdout or ''
    if 'HIT' not in out:
        return None
    import re
    m = re.search(r'center=\(\s*([\d.]+)\s*,\s*([\d.]+)\s*\)', out)
    return (int(float(m.group(1))), int(float(m.group(2)))) if m else None


def find_send_button(png, bounds):
    l, t, r_, b_ = bounds
    x0, x1 = max(0, r_ - 560), min(Image.open(png).width, r_ - 260)
    y0, y1 = max(0, b_ - 220), min(Image.open(png).height, b_ - 30)
    im = Image.open(png).convert('RGB')
    pts = []
    for y in range(y0, y1):
        for x in range(x0, x1):
            rr, gg, bb = im.getpixel((x, y))
            if bb > 170 and bb - rr > 60 and gg > 80:
                pts.append((x, y))
    if len(pts) < 300:
        return None
    xs = sorted(p[0] for p in pts)
    ys = sorted(p[1] for p in pts)
    return (xs[len(xs) // 2], ys[len(ys) // 2], len(pts))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('task_id')
    a = ap.parse_args()
    task_path = os.path.join(TO, a.task_id + '.md').replace('\\', '/')
    out_path = os.path.join(ROOT, 'FROM_DOBAO', a.task_id + '.md').replace('\\', '/')
    assert os.path.isfile(task_path), task_path

    h = find_doubao()
    ok, bounds = bring_front(h)
    assert ok, '置前失败'
    if CONV not in title_of(h):
        png = os.path.join(ROOT, 'logs', 'before_switch.png')
        screenshot_screen(png)
        pos = ocr_center(png, CONV)
        assert pos, '侧栏未找到专用会话：' + CONV
        click(*pos)
        time.sleep(1.2)
    assert CONV in title_of(h), '会话校验失败，拒绝发送：' + title_of(h)

    msg = ('[TASK:%s] 请读取任务文件 %s，按其中要求把完整回答写入 %s，'
           '并在文件末尾单独一行写 [DONE:%s]；这里只需回一句「已写入」。'
           % (a.task_id, task_path, out_path, a.task_id))
    set_clipboard(msg)
    assert get_clipboard().replace('\r\n', '\n').strip() == msg

    l, t, r_, b_ = bounds
    # 输入框：窗口右下偏中，避免点到侧栏
    click(int(l + (r_ - l) * 0.65), int(b_ - 150))
    time.sleep(0.5)
    key(VK['V'], ctrl=True)
    time.sleep(1.0)
    png = os.path.join(ROOT, 'logs', 'before_send_%s.png' % a.task_id)
    screenshot_screen(png)
    btn = find_send_button(png, bounds)
    assert btn, '蓝色发送钮未找到'
    print('BTN', btn, 'TITLE', title_of(h), flush=True)
    click(btn[0], btn[1])
    time.sleep(2.0)
    screenshot_screen(os.path.join(ROOT, 'logs', 'after_send_%s.png' % a.task_id))
    print('SENT', a.task_id, flush=True)


if __name__ == '__main__':
    main()
