#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""功夫共享大脑调用（R920 三司会诊用）
凭据：~/.kungfu/auth/credentials.json 的 references.KUNGFU_AGENT_API_KEY
🔴 必须 stream:true（非流式 70s 被 504）
"""
import json, io, sys, urllib.request

CRED = r'C:/Users/lzj/.kungfu/auth/credentials.json'
BRIEF = r'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/ASK_2026-12-14_菜单分析五处缺口_三司会诊brief.md'
OUT = r'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/KUNGFU_2026-12-14_菜单分析五处缺口.md'

d = json.load(io.open(CRED, encoding='utf-8'))
key = d['references']['KUNGFU_AGENT_API_KEY']
brief = io.open(BRIEF, encoding='utf-8').read()

body = {
    "model": "claude-sonnet-5-5",
    "stream": True,
    "max_tokens": 8000,
    "messages": [
        {"role": "system", "content": "你是餐饮 SaaS 产品总监，有 15 年餐饮门店经营与产品设计经验。请严格基于给定证据作答，不要臆测代码行为。对不确定处明确说「无证据需查」。请独立判断，不要被我方的优先级排序锚定。"},
        {"role": "user", "content": brief},
    ],
}
req = urllib.request.Request(
    "https://api.kungfu.pub/v1/chat/completions",
    data=json.dumps(body).encode("utf-8"),
    headers={"Content-Type": "application/json", "Authorization": "Bearer " + key},
    method="POST",
)
chunks = []
usage = None
try:
    with urllib.request.urlopen(req, timeout=1800) as r:
        for raw in r:
            line = raw.decode("utf-8", "replace").strip()
            if not line or not line.startswith("data:"):
                continue
            payload = line[5:].strip()
            if payload == "[DONE]":
                break
            try:
                j = json.loads(payload)
            except Exception:
                continue
            if j.get("usage"):
                usage = j["usage"]
            for ch in (j.get("choices") or []):
                piece = (ch.get("delta") or {}).get("content")
                if piece:
                    chunks.append(piece)
except Exception as e:
    sys.stderr.write("ERR: %s\n" % e)
    sys.exit(1)

text = "".join(chunks)
io.open(OUT, "w", encoding="utf-8").write(text)
sys.stderr.write("[usage] %s\n" % json.dumps(usage, ensure_ascii=False))
print("chars=%d -> %s" % (len(text), OUT))
