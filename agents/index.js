// Umme Hiba: 20 explicit, wired pipeline agents. Outreach is opt-in only.
const log=async(c,n,e="ok")=>c.env.DB.prepare("INSERT INTO agent_events(agent,event) VALUES(?,?)").bind(n,e).run();

const validEmail=email=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const normalizeDomain=value=>String(value||"").trim().toLowerCase().replace(/^https?:\/\//,"").split("/")[0].replace(/^www\./,"");
async function replenishProspects(c,lowWatermark){
 const source=String(c.env.PROSPECT_SOURCE_URL||"").trim();
 const token=String(c.env.PROSPECT_SOURCE_TOKEN||"").trim();
 if(!source)return {added:0,reason:"PROSPECT_SOURCE_URL not configured"};
 let url;
 try{url=new URL(source)}catch{return {added:0,reason:"PROSPECT_SOURCE_URL is invalid"}}
 if(url.protocol!=="https:")return {added:0,reason:"Prospect source must use HTTPS"};
 if(!token)return {added:0,reason:"PROSPECT_SOURCE_TOKEN not configured"};
 const response=await fetch(url.toString(),{method:"GET",headers:{authorization:"Bearer "+token,accept:"application/json"},signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error("Prospect source returned HTTP "+response.status);
 const payload=await response.json();
 const prospects=Array.isArray(payload)?payload:payload.prospects;
 if(!Array.isArray(prospects))throw Error("Prospect source response must be an array or {prospects:[]}");
 let added=0;
 for(const item of prospects.slice(0,Math.max(50,lowWatermark*5))){
  const domain=normalizeDomain(item.domain||item.website);
  const email=String(item.email||"").trim().toLowerCase();
  const name=String(item.name||"").trim().slice(0,200);
  const score=Number(item.score);
  const consent=item.consent===true||item.consent===1;
  const consentedAt=String(item.consented_at||"").trim();
  if(!domain||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(domain)||!validEmail(email))continue;
  if(!consent||!consentedAt||!Number.isFinite(Date.parse(consentedAt)))continue;
  if(!Number.isInteger(score)||score<0||score>=50)continue;
  const result=await c.env.DB.prepare("INSERT OR IGNORE INTO prospects(domain,email,name,score,consent,consented_at) VALUES(?,?,?,?,1,?)").bind(domain,email,name||null,score,consentedAt).run();
  added+=Number(result.meta?.changes||0);
 }
 return {added,reason:"authenticated source checked"};
}
export const Agent01Scout=async c=>{
 const threshold=Math.max(3,Math.min(500,Number.parseInt(c.env.PROSPECT_LOW_WATERMARK||"10",10)||10));
 const count=await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM prospects p
 WHERE p.consent=1 AND p.email<>'' AND p.score<50 AND p.consented_at IS NOT NULL
 AND NOT EXISTS (SELECT 1 FROM contacted_leads cl WHERE lower(cl.domain)=lower(p.domain))
 AND NOT EXISTS (SELECT 1 FROM outreach_claims oc WHERE lower(oc.domain)=lower(p.domain))
 AND NOT EXISTS (SELECT 1 FROM unsubscribes u WHERE lower(u.email)=lower(p.email))`).first();
 let replenishment={added:0,reason:"watermark satisfied"};
 if(Number(count?.n||0)<threshold){
  try{replenishment=await replenishProspects(c,threshold-Number(count?.n||0))}
  catch(error){replenishment={added:0,reason:"source error: "+String(error.message||error).slice(0,300)}}
 }
 const r=await c.env.DB.prepare(`SELECT p.domain,p.email,p.name,p.score,p.consent,p.consented_at FROM prospects p
 WHERE p.consent=1 AND p.email<>'' AND p.score<50 AND p.consented_at IS NOT NULL
 AND NOT EXISTS (SELECT 1 FROM contacted_leads cl WHERE lower(cl.domain)=lower(p.domain))
 AND NOT EXISTS (SELECT 1 FROM outreach_claims oc WHERE lower(oc.domain)=lower(p.domain))
 AND NOT EXISTS (SELECT 1 FROM unsubscribes u WHERE lower(u.email)=lower(p.email))
 ORDER BY p.score ASC LIMIT 50`).all();
 c.leads=r.results||[];
 await log(c,"01 Scout","loaded "+c.leads.length+"; replenished "+replenishment.added+"; "+replenishment.reason);
};
export const Agent02Validator=async c=>{c.leads=c.leads.filter(x=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.email)&&/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(x.domain)&&x.consented_at);await log(c,"02 Validator","valid "+c.leads.length)};
export const Agent03Auditor=async c=>{c.leads=c.leads.filter(x=>Number.isInteger(Number(x.score))&&Number(x.score)>=0&&Number(x.score)<50).map(x=>({...x,domain:x.domain.toLowerCase().replace(/^https?:\/\//,"").replace(/\/$/,"")}));await log(c,"03 Auditor","score gate "+c.leads.length)};
export const Agent04Filter=async c=>{c.leads=c.leads.filter(x=>x.consent===1);await log(c,"04 Filter","consent verified")};
export const Agent05ZeroDup=async c=>{const keep=[];for(const x of c.leads){const r=await c.env.DB.prepare("SELECT domain FROM contacted_leads WHERE domain=? UNION SELECT domain FROM outreach_claims WHERE domain=?").bind(x.domain,x.domain).first();if(!r)keep.push(x)}c.leads=keep;await log(c,"05 Zero-Dup","remaining "+keep.length)};
export const Agent06Copywriter=async (c,lead)=>{const prompt="Write one original plain-text B2B email (80-130 words) from a senior technical auditor at Umme Hiba Tech. Be candid, polite, specific only to supplied facts, never pretend to be human or claim a checkout issue without evidence. Include opt-out sentence. Include this exact audit URL: https://audit.ummehibatech.com?site="+encodeURIComponent(lead.domain)+". Return JSON with subject and body only. Contact name: "+(lead.name||"there")+". Domain: "+lead.domain+". PageSpeed score: "+lead.score+". Avoid hype. Do not include a signature or unsubscribe footer; the sending system appends the mandatory company footer.";const r=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+(c.env.GEMINI_MODEL||"gemini-1.5-flash")+":generateContent?key="+c.env.GEMINI_API_KEY,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{temperature:0.9,responseMimeType:"application/json"}})});if(!r.ok)throw Error("Gemini copywriter "+r.status);const raw=(await r.json()).candidates?.[0]?.content?.parts?.[0]?.text||"{}";let m;try{m=JSON.parse(raw)}catch{m={subject:"Website performance notes for "+lead.domain,body:raw}};return {subject:String(m.subject||"Website performance notes for "+lead.domain).slice(0,150),body:String(m.body||"I reviewed your public website performance signals. Reply if you would like the audit details.").slice(0,5000)}};
export const Agent07Sender=async(c,lead,msg)=>{const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{authorization:"Bearer "+c.env.RESEND_API_KEY,"content-type":"application/json","Idempotency-Key":"ummehiba-"+lead.domain},body:JSON.stringify({from:c.env.OUTREACH_FROM,to:[lead.email],subject:msg.subject,text:msg.body+"\n\nBest regards,\nTechnical Audit Team | Umme Hiba\nSoftware engineering and AI automation for ambitious businesses.\nRegistered UK Office: 71-75 Shelton Street, Covent Garden, London, WC2H 9JQ, UK\n[Unsubscribe from speed audits] "+(c.env.UNSUBSCRIBE_URL||"https://audit.ummehibatech.com/unsubscribe.html"),reply_to:c.env.OUTREACH_REPLY_TO||undefined,headers:c.env.UNSUBSCRIBE_URL?{"List-Unsubscribe":"<"+c.env.UNSUBSCRIBE_URL+">","List-Unsubscribe-Post":"List-Unsubscribe=One-Click"}:{}})});if(!r.ok)throw Error("Resend "+r.status);return r.json()};
export const Agent08Suppression=async c=>{const r=await c.env.DB.prepare("SELECT email FROM unsubscribes").all();const no=new Set(r.results.map(x=>x.email.toLowerCase()));c.leads=c.leads.filter(x=>!no.has(x.email.toLowerCase()));await log(c,"08 Suppression")};
export const Agent09RateGuard=async c=>{const r=await c.env.DB.prepare("SELECT COUNT(*) n FROM contacted_leads WHERE date(sent_at)=date('now')").first();if(Number(r.n)>=36)c.leads=[];await log(c,"09 Rate Guard","daily count "+r.n)};
export const Agent10Priority=async c=>{c.leads.sort((a,b)=>a.score-b.score);await log(c,"10 Priority")};
export const Agent11ReplyRouter=async c=>{c.replyEnabled=true;await log(c,"11 Reply Router","webhook enabled")};
export const Agent12ObjectionHandler=async c=>{c.objectionEnabled=true;await log(c,"12 Objection Handler","Gemini reply module enabled")};
export const Agent13Jitter=async c=>{c.pauseMs=180000+Math.floor(Math.random()*240001);await log(c,"13 Pacing","bounded delay selected")};
export const Agent14BatchSizer=async c=>{c.leads=c.leads.slice(0,3);await log(c,"14 Batch Sizer","batch "+c.leads.length)};
export const Agent15PaymentWatcher=async c=>{c.paymentWatcher=true;await log(c,"15 Payment Watcher","Polygon receipt verifier enabled")};
export const Agent16FixEngine=async c=>{c.fixEngine=true;await log(c,"16 Fix Engine","Gemini fulfillment enabled")};
export const Agent17Delivery=async c=>{c.delivery=true;await log(c,"17 Delivery","Resend fulfillment enabled")};
export const Agent18Discord=async(c,message,key="DISCORD_RUN_URL")=>{const url=c.env[key];if(url){const r=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({content:message,allowed_mentions:{parse:[]}})});if(!r.ok)throw Error("Discord webhook "+r.status)}};
export const Agent19Retry=async fn=>{let err;for(let i=0;i<3;i++){try{return await fn()}catch(e){err=e;await new Promise(r=>setTimeout(r,500*2**i))}}throw err};
export const Agent20DeliveryCheck=async(result)=>{if(!result?.id)throw Error("Provider delivery ID missing");return result};
export const ALL_AGENTS=[Agent01Scout,Agent02Validator,Agent03Auditor,Agent04Filter,Agent05ZeroDup,Agent06Copywriter,Agent07Sender,Agent08Suppression,Agent09RateGuard,Agent10Priority,Agent11ReplyRouter,Agent12ObjectionHandler,Agent13Jitter,Agent14BatchSizer,Agent15PaymentWatcher,Agent16FixEngine,Agent17Delivery,Agent18Discord,Agent19Retry,Agent20DeliveryCheck];
