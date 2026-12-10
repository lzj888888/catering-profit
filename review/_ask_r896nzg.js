const fs=require('fs'),os=require('os'),path=require('path');
const ROOT='C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const cred=JSON.parse(fs.readFileSync(path.join(os.homedir(),'.kungfu','auth','credentials.json'),'utf8'));
const token=process.env.KUNGFU_AGENT_API_KEY||(cred.references&&cred.references.KUNGFU_AGENT_API_KEY)||(cred.grant||{}).accessToken;
if(!token){console.error('无可用凭据');process.exit(2);}
const q=fs.readFileSync(path.join(ROOT,'review/BRIEF_2026-12-08_R896nzg_活动模块交叉审计_中立双裁.md'),'utf8');
const body={model:process.env.KF_MODEL||'claude-sonnet-5-5',stream:true,messages:[
 {role:'system',content:'你是资深餐饮 SaaS 产品经理与核算引擎复审专家。针对 brief 三条疑点逐条给可落地裁定：是不是真问题、修不修、怎么修、优先级，标来源与置信度。不要附和，不要泛泛而谈。'},
 {role:'user',content:q}]};
(async()=>{
 const res=await fetch('https://api.kungfu.pub/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body)});
 if(!res.ok){console.error('HTTP '+res.status+'：'+(await res.text()).slice(0,300));process.exit(1);}
 const reader=res.body.getReader(),dec=new TextDecoder();let out='',buf='';
 for(;;){const {done,value}=await reader.read();if(done)break;buf+=dec.decode(value,{stream:true});const lines=buf.split('\n');buf=lines.pop()||'';
  for(const ln of lines){const s=ln.trim();if(!s.startsWith('data:'))continue;const p=s.slice(5).trim();if(p==='[DONE]')continue;
   try{const j=JSON.parse(p);const ch=j.choices&&j.choices[0]&&j.choices[0].delta&&j.choices[0].delta.content;if(ch)out+=ch;}catch(e){}}}
 const f=path.join(ROOT,'review/evidence/r896nzg/KUNGFU_交叉审计双裁.md');fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,out,'utf8');
 console.log('已写入 '+f+'，字符数 '+out.length);
})().catch(e=>{console.error('ERR '+e.message);process.exit(1);});
