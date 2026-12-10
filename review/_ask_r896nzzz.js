const fs=require('fs'),os=require('os'),path=require('path');
const ROOT='C:/Users/lzj/WorkBuddy/Claw/catering-profit';
const cred=JSON.parse(fs.readFileSync(path.join(os.homedir(),'.kungfu','auth','credentials.json'),'utf8'));
const token=process.env.KUNGFU_AGENT_API_KEY||(cred.references&&cred.references.KUNGFU_AGENT_API_KEY)||(cred.grant||{}).accessToken;
if(!token){console.error('无可用凭据');process.exit(2);}
const q=fs.readFileSync(path.join(ROOT,'review/BRIEF_2026-12-09_R896nzz_外卖月度口径实证_双裁.md'),'utf8');
const body={model:process.env.KF_MODEL||'claude-sonnet-5-5',stream:true,messages:[
 {role:'system',content:'你是资深餐饮 SaaS 数据口径与财务核算复审专家。独立、严格按 brief 五问逐条作答，逐条回应对我方不利的事实，主动反证题面倾向。严禁编造平台菜单/字段名/数值样例，每条结论标来源类别与置信度四档。不要附和。'},
 {role:'user',content:q}]};
(async()=>{
 const res=await fetch('https://api.kungfu.pub/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body)});
 if(!res.ok){console.error('HTTP '+res.status+'：'+(await res.text()).slice(0,300));process.exit(1);}
 const reader=res.body.getReader(),dec=new TextDecoder();let out='',buf='';
 for(;;){const {done,value}=await reader.read();if(done)break;buf+=dec.decode(value,{stream:true});const lines=buf.split('\n');buf=lines.pop()||'';
  for(const ln of lines){const s=ln.trim();if(!s.startsWith('data:'))continue;const p=s.slice(5).trim();if(p==='[DONE]')continue;
   try{const j=JSON.parse(p);const ch=j.choices&&j.choices[0]&&j.choices[0].delta&&j.choices[0].delta.content;if(ch)out+=ch;}catch(e){}}}
 const f=path.join(ROOT,'review/evidence/r896nzzz_kungfu_外卖月度口径实证.md');fs.writeFileSync(f,out,'utf8');
 console.log('已写入 '+f+'，字符数 '+out.length);
})().catch(e=>{console.error('ERR '+e.message);process.exit(1);});
