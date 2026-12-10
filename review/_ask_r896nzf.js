// R896nzf M3 活动模块重构 · 中立双裁（功夫侧）
// stream:true（非流式 70s 会被 nginx 504）；密钥从 credentials.json 现读，不打印、不进日志
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const credPath = path.join(os.homedir(), '.kungfu', 'auth', 'credentials.json');
const cred = JSON.parse(fs.readFileSync(credPath, 'utf8'));
const token = process.env.KUNGFU_AGENT_API_KEY ||
  (cred.references && cred.references.KUNGFU_AGENT_API_KEY) ||
  (cred.grant || {}).accessToken;
if (!token) { console.error('无可用凭据'); process.exit(2); }

const question = fs.readFileSync(
  path.join(ROOT, 'review/BRIEF_2026-12-08_R896nzf_M3活动模块重构_中立双裁.md'), 'utf8');

const body = {
  model: process.env.KF_MODEL || 'claude-sonnet-5-5',
  stream: true,
  messages: [
    { role: 'system', content: '你是资深餐饮 SaaS 产品经理 + 收银/促销系统专家，做过大量面向小店老板的轻工具。请给可落地、具体、能开工的方案；明确指出我方理解错的地方，不要泛泛而谈，不要附和。' },
    { role: 'user', content: question },
  ],
};

(async () => {
  const res = await fetch('https://api.kungfu.pub/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const t = await res.text();
    console.error('HTTP ' + res.status + '：' + t.slice(0, 300));
    process.exit(1);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let out = '', buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const ln of lines) {
      const s = ln.trim();
      if (!s.startsWith('data:')) continue;
      const payload = s.slice(5).trim();
      if (payload === '[DONE]') continue;
      try {
        const j = JSON.parse(payload);
        const ch = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
        if (ch) out += ch;
      } catch (e) { /* 跳过非 JSON 心跳 */ }
    }
  }
  const outFile = path.join(ROOT, 'review/evidence/r896nzf/KUNGFU_重构双裁.md');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, out, 'utf8');
  console.log('已写入 ' + outFile + '，字符数 ' + out.length);
})().catch((e) => { console.error('ERR ' + e.message); process.exit(1); });
