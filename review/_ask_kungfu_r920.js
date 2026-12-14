// 调功夫网关做三司会诊（stream:true，非流式 70s 会被 nginx 504）
// 密钥从 credentials.json 现读，不打印、不进日志
const fs = require('fs');
const os = require('os');
const path = require('path');

const credPath = path.join(os.homedir(), '.kungfu', 'auth', 'credentials.json');
const cred = JSON.parse(fs.readFileSync(credPath, 'utf8'));
const grant = cred.grant || {};
// 正解在 references.KUNGFU_AGENT_API_KEY；grant.accessToken 是设备授权 token，对 chat 接口无效（401）
const token = process.env.KUNGFU_AGENT_API_KEY || (cred.references && cred.references.KUNGFU_AGENT_API_KEY) || grant.accessToken;
if (!token) { console.error('无可用凭据'); process.exit(2); }

const reqFile = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/_kf_brief_short.md';
const question = fs.readFileSync(reqFile, 'utf8');
const outFile = 'C:/Users/lzj/WorkBuddy/Claw/catering-profit/review/KUNGFU_2026-12-14_菜单分析五处缺口.md';

const body = {
  model: process.env.KF_MODEL || 'claude-sonnet-5-5',
  stream: true,
  messages: [
    { role: 'system', content: '你是餐饮 SaaS 产品总监，有 15 年餐饮门店经营与产品设计经验。请严格基于给定证据作答，不要臆测代码行为。对不确定处明确说「无证据需查」。请独立判断，不要被我方的优先级排序锚定。' },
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
  let out = '';
  let buf = '';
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
  fs.writeFileSync(outFile, out, 'utf8');
  console.log('chars=' + out.length + ' -> ' + outFile);
})();
