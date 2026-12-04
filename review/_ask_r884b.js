// R884b 双裁：node _ask_r884b.js doubao|kungfu
const fs = require('fs');
const os = require('os');
const path = require('path');

const tag = process.argv[2];
const BASE = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/';
const BRIEF = BASE + 'evidence/r884b_consult_brief.md';
const OUT = {
  doubao: BASE + 'DOUBAO_2026-12-04_导入路径新证据复核_R884b.md',
  kungfu: BASE + 'KUNGFU_2026-12-04_导入路径新证据复核_R884b.md',
};
const SYS = {
  doubao: '你是餐饮 SaaS 产品负责人。本轮是第二轮复核，请严格按 brief 的 4 个问题作答，每题先给「对/错/部分对」再给理由。不要重复第一轮内容。中文，1000 字以内。',
  kungfu: '你是微信小程序与 WorkBuddy 能力边界专家。本轮是第二轮复核，请严格按 brief 的 4 个问题作答，每题先给「对/错/部分对」再给理由。不要重复第一轮内容。不确定的能力明说「不确定」。中文，1000 字以内。',
};
if (!OUT[tag]) { console.error('usage: node _ask_r884b.js doubao|kungfu'); process.exit(2); }

let key, url, model;
if (tag === 'doubao') {
  key = fs.readFileSync('C:/Users/lzj/.workbuddy/.ark_key', 'utf8').trim();
  url = 'https://ark.cn-beijing.volces.com/api/v3/chat/completions';
  model = 'ep-20261011210929-mgqd6';
} else {
  const cred = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.kungfu', 'auth', 'credentials.json'), 'utf8'));
  key = process.env.KUNGFU_AGENT_API_KEY || (cred.references && cred.references.KUNGFU_AGENT_API_KEY);
  url = 'https://api.kungfu.pub/v1/chat/completions';
  model = process.env.KF_MODEL || 'claude-sonnet-5-5';
}
if (!key) { console.error('no key'); process.exit(2); }

const question = fs.readFileSync(BRIEF, 'utf8');
const body = {
  model, stream: true, temperature: 0.3,
  messages: [
    { role: 'system', content: SYS[tag] },
    { role: 'user', content: '下面是背景与问题，请作答：\n\n' + question },
  ],
};

(async () => {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const t = await res.text();
    console.error(tag + ' HTTP ' + res.status + ': ' + t.slice(0, 300));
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
      } catch (e) { /* 心跳跳过 */ }
    }
  }
  if (!out.trim()) { console.error(tag + ' empty reply'); process.exit(1); }
  fs.writeFileSync(OUT[tag], out, 'utf8');
  console.log(tag + ' OK -> ' + OUT[tag] + ' (' + out.length + ' chars)');
})().catch((e) => { console.error(tag + ' ERR ' + e.message); process.exit(1); });
