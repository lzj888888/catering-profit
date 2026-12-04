// R883 双裁：node _ask_r883.js doubao|kungfu
// 密钥只从本地读，不打印、不进日志；回复落 R883 独立新文件（不覆盖 R882/R882b/R882c 旧档）
const fs = require('fs');
const os = require('os');
const path = require('path');

const tag = process.argv[2];
const BASE = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/';
const BRIEF = BASE + 'evidence/r883_consult_brief.md';
const OUT = {
  doubao: BASE + 'DOUBAO_2026-12-04_简化堂食表与导出设计_R883.md',
  kungfu: BASE + 'KUNGFU_2026-12-04_简化堂食表与导出设计_R883.md',
};
const SYS = {
  doubao: '你是餐饮 SaaS 产品负责人，带过门店财务与 POS 数据接入。回答要直说结论，只给可执行方案，不要堆可能性，不要客套。中文回答，1000 字以内。',
  kungfu: '你是微信小程序产品与数据一致性专家，做过 POS 销量导入、表型识别与幂等设计。回答要直说结论，只给可执行方案，不要堆可能性，不要客套。中文回答，1000 字以内。',
};
if (!OUT[tag]) { console.error('usage: node _ask_r883.js doubao|kungfu'); process.exit(2); }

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
