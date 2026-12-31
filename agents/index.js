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
 const threshold=Math.max(3,Math.min(500,Number.parseInt(c.env.PROSPECT_LOW_WATERMARK||"3",10)||3));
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
const fallbackCopy=lead=>{
 const name=String(lead.name||"there").trim().split(/\\s+/)[0]||"there";
 const domain=String(lead.domain||"your website").trim();
 const score=Number.isFinite(Number(lead.score))?String(lead.score):"not provided";
 return {subject:"A quick website performance opportunity for "+domain,body:"Hi "+name+",\n\nI’m reaching out from Umme Hiba AI & Software Engineering. We review public website performance signals and noticed that "+domain+" has a PageSpeed score of "+score+". That score can point to opportunities to improve loading speed and the experience visitors have on your site.\n\nWe can share a concise, no-obligation review highlighting the biggest areas worth checking first. Would it be useful if I sent over the findings for "+domain+"?\n\nIf this isn’t relevant, just reply “no thanks” and we won’t contact you again."};
};
export const Agent06Copywriter=async (c,lead)=>{
 const fallback=fallbackCopy(lead);
 try{
  if(!c.env.GEMINI_API_KEY)throw Error("Gemini API key is not configured");
  const prompt="Write one original plain-text B2B email (80-130 words) from Umme Hiba AI & Software Engineering. Be candid, polite, specific only to supplied facts, never claim unverified technical findings. Include a clear low-pressure question and an opt-out sentence. Contact name: "+(lead.name||"there")+". Domain: "+lead.domain+". PageSpeed score: "+lead.score+". Return only valid JSON with string fields subject and body.";
  const url=`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash-latest:generateContent?key=${c.env.GEMINI_API_KEY}`;
  const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:prompt}]}]}),signal:AbortSignal.timeout(12000)});
  const responseText=await response.text();
  let payload;
  try{payload=JSON.parse(responseText)}catch{throw Error("Gemini returned malformed JSON (HTTP "+response.status+")")}
  if(!response.ok)throw Error("Gemini copywriter HTTP "+response.status+": "+String(payload?.error?.message||"request failed").slice(0,160));
  const raw=payload?.candidates?.[0]?.content?.parts?.map(part=>typeof part?.text==="string"?part.text:"").join("").trim();
  if(!raw)throw Error("Gemini returned an empty draft");
  let parsed;
  try{parsed=JSON.parse(raw)}catch{
   const match=raw.match(/\\{[\\s\\S]*\\}/);
   if(!match)throw Error("Gemini response was not valid JSON");
   parsed=JSON.parse(match[0]);
  }
  if(typeof parsed.subject!=="string"||typeof parsed.body!=="string"||!parsed.subject.trim()||!parsed.body.trim())throw Error("Gemini draft missing subject or body");
  return {subject:parsed.subject.trim().slice(0,150),body:parsed.body.trim().slice(0,5000),usedFallback:false};
 }catch(error){
  return {...fallback,usedFallback:true,fallbackReason:String(error?.message||error).slice(0,200)};
 }
};
export const Agent07Sender=async(c,lead,msg)=>{
 if(!c.env.RESEND_API_KEY)throw Error("RESEND_API_KEY is not configured");
 const recipient=String(lead?.email||"").trim();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))throw Error("Resend recipient email is invalid");
 const payload={from:String(c.env.OUTREACH_FROM||"Umme Hiba Tech <onboarding@resend.dev>").trim(),to:[recipient],subject:String(msg?.subject||"Website performance opportunity"),text:String(msg?.body||"")+"\n\nBest regards,\nTechnical Audit Team | Umme Hiba\nSoftware engineering and AI automation for ambitious businesses.\nRegistered UK Office: 71-75 Shelton Street, Covent Garden, London, WC2H 9JQ, UK\nWebsite: https://audit.ummehibatech.workers.dev\n[Unsubscribe from speed audits] https://audit.ummehibatech.workers.dev/api/unsubscribe?email="+encodeURIComponent(recipient),...(c.env.OUTREACH_REPLY_TO?{reply_to:c.env.OUTREACH_REPLY_TO}:{}),headers:{"List-Unsubscribe":"<https://audit.ummehibatech.workers.dev/api/unsubscribe?email="+encodeURIComponent(recipient)+">","List-Unsubscribe-Post":"List-Unsubscribe=One-Click"}};
 const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{authorization:"Bearer "+c.env.RESEND_API_KEY,"content-type":"application/json","Idempotency-Key":"ummehiba-"+lead.domain},body:JSON.stringify(payload)});
 const responseBody=await response.text();
 if(response.status!==200&&response.status!==201){
  throw Error("Resend HTTP "+response.status+" response: "+(responseBody||"<empty response body>").slice(0,1500));
 }
 let result;
 try{result=JSON.parse(responseBody)}catch{throw Error("Resend returned HTTP "+response.status+" with an invalid JSON response")}
 return result;
};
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
