# R926k 字段落地扫描（技能 E 法）：写文件跑，别内联——bash 吞反斜杠
import os, io
ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit'
KEYS = ['showResults', 'billsOpen', 'qtActionWhere', 'menuImportAnchor',
        'reviewShowResults', 'qtRows', 'marginPct', 'aliases', 'dish_key', 'truncated']
SKIP = {'node_modules', '.git', 'tools', 'review', '_bak_r70', '_归档_过程件_202610', 'admin-h5'}
res = {k: [] for k in KEYS}
for dp, dns, fs in os.walk(ROOT):
    dns[:] = [d for d in dns if d not in SKIP]
    for f in fs:
        if not f.endswith(('.js', '.wxml', '.wxss')):
            continue
        p = os.path.join(dp, f)
        s = io.open(p, encoding='utf-8', errors='ignore').read()
        for k in KEYS:
            if k in s:
                res[k].append(os.path.relpath(p, ROOT).replace(os.sep, '/'))
for k in KEYS:
    files = res[k]
    print('%-20s %2d 文件  %s' % (k, len(files), ', '.join(sorted(files)[:4])))
