// Twenty small, composable agents. All outreach is restricted to explicit opt-in records.
export const ScoutAgent=async(db)=>db.prepare("SELECT domain,email,score,consent,consented_at FROM prospects WHERE consent=1 AND email IS NOT NULL AND email<>'' AND score<50 ORDER BY score ASC LIMIT 30").all();
export const ValidatorAgent=async(rows)=>rows.results.filter(x=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.email)&&/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(x.domain)&&x.consented_at);
export const AuditorAgent=async(rows)=>rows.map(x=>({...x,score:Number(x.score)})).filter(x=>Number.isInteger(x.score)&&x.score>=0&&x.score<50);
export const FilterAgent=async(rows)=>rows.filter(x=>x.consent===1);
export const DedupAgent=async(db,rows)=>{const out=[];for(const x of rows){const r=await db.prepare("SELECT domain FROM contacted_leads WHERE domain=? UNION SELECT domain FROM outreach_claims WHERE domain=?").bind(x.domain,x.domain).first();if(!r)out.push(x)}return out};
export const CopywriterAgent=async(env,lead)=>{const fallback=`<p>Hi,</p><p>You opted in to receive website performance insights. We reviewed publicly available performance signals for ${lead.domain} and can share an audit if useful.</p><p><a href="${env.SITE_URL}">Run your website speed audit</a></p><p>Reply “unsubscribe” to stop future messages.</p>`;if(!env.GEMINI_API_KEY)return fallback;const r=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+(env.GEMINI_MODEL||"gemini-2.5-flash")+":generateContent?key="+env.GEMINI_API_KEY,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:"Write concise, factual, non-deceptive opt-in B2B audit invitation HTML. Do not claim measured results. Include opt-out. Website: "+lead.domain+"; audit link: "+env.SITE_URL}]}]})});if(!r.ok)throw Error("Gemini copywriting failed");return r.json().then(d=>d.candidates?.[0]?.content?.parts?.[0]?.text||fallback)};
export const SenderAgent=async(env,lead,html,key)=>{const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{authorization:"Bearer "+env.RESEND_API_KEY,"content-type":"application/json","Idempotency-Key":key},body:JSON.stringify({from:env.OUTREACH_FROM,to:[lead.email],subject:"Your website performance audit",html,reply_to:env.OUTREACH_REPLY_TO||undefined})});if(!r.ok)throw Error("Resend send failed: "+r.status);return r.json()};
export const agents=[
["Scout",ScoutAgent],["Validator",ValidatorAgent],["Auditor",AuditorAgent],["Filter",FilterAgent],["Dedup",DedupAgent],["Copywriter",CopywriterAgent],["Sender",SenderAgent],
["Normalizer",async x=>x.map(v=>({...v,domain:v.domain.toLowerCase()}))],
["ConsentGuard",async x=>x.filter(v=>v.consent===1&&v.consented_at)],
["ScoreGate",async x=>x.filter(v=>v.score<50)],
["EmailSyntax",async x=>x.filter(v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email))],
["DomainSyntax",async x=>x.filter(v=>/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(v.domain))],
["Suppression",async(db,x)=>{const s=await db.prepare("SELECT email FROM unsubscribes").all();const blocked=new Set(s.results.map(v=>v.email.toLowerCase()));return x.filter(v=>!blocked.has(v.email.toLowerCase()))}],
["RateLimit",async(db,x)=>{const r=await db.prepare("SELECT COUNT(*) n FROM contacted_leads WHERE sent_at=date('now')").first();return Number(r.n)<36?x:[]}],
["Priority",async x=>x.sort((a,b)=>a.score-b.score)],
["BatchSizer",async x=>x.slice(0,3)],
["TemplateSafety",async html=>html.replace(/<script[\s\S]*?<\/script>/gi,"")],
["RetryPolicy",async(fn,attempts=3)=>{let err;for(let i=0;i<attempts;i++){try{return await fn()}catch(e){err=e;await new Promise(r=>setTimeout(r,250*2**i))}}throw err}],
["AuditLogger",async(db,event)=>db.prepare("INSERT INTO agent_events(event,created_at) VALUES(?,datetime('now'))").bind(event).run()],
["DeliveryVerifier",async result=>{if(!result?.id)throw Error("Email provider did not return an id");return result}]
];
