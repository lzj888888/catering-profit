// R885 三方咨询：node _ask_r885.js doubao|kungfu
const fs = require('fs');
const os = require('os');
const path = require('path');
const tag = process.argv[2];
const BASE = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/';
const BRIEF = BASE + 'evidence/r885_consult_brief.md';
const OUT = {
  doubao: BASE + 'DOUBAO_2026-12-04_文件抓取定案_R885.md',
  kungfu: BASE + 'KUNGFU_2026-12-04_文件抓取定案_R885.md',
};
const SYS = {
  doubao: '你是餐饮 SaaS 产品负责人，熟悉老板的数据录入习惯。按 brief 的 3+1 个问题作答，中文，1000 字以内，给可直接复制的指令原文，不堆可能性。',
  kungfu: '你是微信小程序技术专家，熟悉解析链路与平台规则。按 brief 的 3+1 个问题作答，中文，1000 字以内，明确说可行性与改动面，不确定就说不确定。',
};
if (!OUT[tag]) { console.error('usage: node _ask_r885.js doubao|kungfu'); process.exit(2); }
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
const body = { model, stream: true, temperature: 0.3,
  messages: [{ role: 'system', content: SYS[tag] }, { role: 'user', content: '下面是背景与问题，请作答：\n\n' + question }] };
(async () => {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify(body) });
  if (!res.ok) { console.error(tag + ' HTTP ' + res.status + ': ' + (await res.text()).slice(0, 300)); process.exit(1); }
  const reader = res.body.getReader(); const dec = new TextDecoder();
  let out = '', buf = '';
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop() || '';
    for (const ln of lines) {
      const s = ln.trim(); if (!s.startsWith('data:')) continue;
      const payload = s.slice(5).trim(); if (payload === '[DONE]') continue;
      try { const j = JSON.parse(payload); const ch = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content; if (ch) out += ch; } catch (e) { /* 心跳 */ }
    }
  }
  if (!out.trim()) { console.error(tag + ' empty reply'); process.exit(1); }
  fs.writeFileSync(OUT[tag], out, 'utf8');
  console.log(tag + ' OK -> ' + OUT[tag] + ' (' + out.length + ' chars)');
})().catch((e) => { console.error(tag + ' ERR ' + e.message); process.exit(1); });
