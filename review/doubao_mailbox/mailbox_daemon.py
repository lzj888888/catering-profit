# -*- coding: utf-8 -*-
"""桌面豆包文件信箱 · 主动抓取守护

通信协议（替代长文粘贴 + 截图 OCR 苦等）：
  1) 我方把任务全文写入 TO_DOBAO/<TASK_ID>.md，末尾附输出路径与 [DONE:<TASK_ID>] 要求；
  2) 给桌面豆包发一条短指令，只含任务文件路径；
  3) 豆包把结果写入 FROM_DOBAO/<TASK_ID>.md；
  4) 本守护每 interval 秒扫一次 FROM_DOBAO，按 sha256 去重，落 logs/inbox.jsonl
     与 logs/latest.md，状态写 logs/status.json —— 全程不碰 GUI、不抢前台。

用法：
  python mailbox_daemon.py --once
  python mailbox_daemon.py --interval 30 --duration 28800
"""
import argparse, hashlib, io, json, os, time
from datetime import datetime

ROOT = os.path.dirname(os.path.abspath(__file__))
TO = os.path.join(ROOT, 'TO_DOBAO')
FR = os.path.join(ROOT, 'FROM_DOBAO')
LOG = os.path.join(ROOT, 'logs')
INBOX = os.path.join(LOG, 'inbox.jsonl')
LATEST = os.path.join(LOG, 'latest.md')
STATUS = os.path.join(LOG, 'status.json')
SEEN = os.path.join(LOG, 'seen.json')


def now_iso():
    return datetime.now().isoformat(timespec='seconds')


def load_json(path, default):
    if not os.path.isfile(path):
        return default
    try:
        with io.open(path, 'r', encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return default


def save_json(path, obj):
    tmp = path + '.tmp'
    with io.open(tmp, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def sha(path):
    with open(path, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()[:16]


def scan(seen):
    """返回本次抓取条数"""
    found = []
    for name in sorted(os.listdir(FR)):
        if not name.lower().endswith('.md'):
            continue
        p = os.path.join(FR, name)
        if not os.path.isfile(p):
            continue
        h = sha(p)
        if seen.get(name) == h:
            continue
        with io.open(p, 'r', encoding='utf-8', errors='replace') as f:
            text = f.read()
        st = os.stat(p)
        rec = {
            'task_id': os.path.splitext(name)[0],
            'file': name,
            'hash': h,
            'bytes': st.st_size,
            'mtime': datetime.fromtimestamp(st.st_mtime).isoformat(timespec='seconds'),
            'captured_at': now_iso(),
            'done_marker': ('[DONE:' + os.path.splitext(name)[0] + ']') in text,
            'chars': len(text),
        }
        found.append((rec, text))
        seen[name] = h
    for rec, text in found:
        with io.open(INBOX, 'a', encoding='utf-8') as f:
            f.write(json.dumps(rec, ensure_ascii=False) + '\n')
    if found:
        rec, text = found[-1]
        with io.open(LATEST, 'w', encoding='utf-8') as f:
            f.write('# 最新抓取：%s\n\n- 抓取时间：%s\n- 文件：%s\n- 长度：%d 字\n- 结束标记：%s\n\n---\n\n%s\n'
                    % (rec['task_id'], rec['captured_at'], rec['file'], rec['chars'],
                       '是' if rec['done_marker'] else '否', text))
    save_json(SEEN, seen)
    tasks = sorted(n for n in os.listdir(TO) if n.lower().endswith('.md'))
    done = {os.path.splitext(r['task_id'])[0] for r in
            (json.loads(l) for l in io.open(INBOX, encoding='utf-8') if l.strip())} if os.path.isfile(INBOX) else set()
    save_json(STATUS, {
        'updated_at': now_iso(),
        'pending_tasks': [t for t in tasks if os.path.splitext(t)[0] not in done],
        'done_tasks': sorted(done),
        'last_capture': found[-1][0] if found else (load_json(STATUS, {}).get('last_capture')),
        'total_captures': sum(1 for _ in io.open(INBOX, encoding='utf-8') if _.strip()) if os.path.isfile(INBOX) else 0,
    })
    return len(found)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--interval', type=int, default=30)
    ap.add_argument('--duration', type=int, default=3600)
    ap.add_argument('--once', action='store_true')
    a = ap.parse_args()
    for d in (TO, FR, LOG):
        os.makedirs(d, exist_ok=True)
    seen = load_json(SEEN, {})
    end = time.time() + a.duration
    cycles = 0
    while True:
        cycles += 1
        try:
            n = scan(seen)
            if n:
                print('[%s] CAPTURED %d reply(s)' % (now_iso(), n), flush=True)
            elif a.once or cycles % 10 == 1:
                print('[%s] poll#%d idle' % (now_iso(), cycles), flush=True)
        except Exception as e:
            print('[%s] ERROR %s' % (now_iso(), e), flush=True)
        if a.once or time.time() >= end:
            print('[%s] DAEMON END' % now_iso(), flush=True)
            break
        time.sleep(a.interval)


if __name__ == '__main__':
    main()
