import {ALL_AGENTS,Agent01Scout,Agent02Validator,Agent03Auditor,Agent04Filter,Agent05ZeroDup,Agent06Copywriter,Agent07Sender,Agent08Suppression,Agent09RateGuard,Agent10Priority,Agent11ReplyRouter,Agent12ObjectionHandler,Agent13Jitter,Agent14BatchSizer,Agent15PaymentWatcher,Agent16FixEngine,Agent17Delivery,Agent18Discord,Agent19Retry,Agent20DeliveryCheck} from "../../agents/index.js";
import {handleInbound} from "./reply.js";
const json=(x,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{"content-type":"application/json","cache-control":"no-store"}});
const base64Utf8=value=>{const bytes=new TextEncoder().encode(String(value));let binary="";for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(binary)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const D1_SCHEMA=`
CREATE TABLE IF NOT EXISTS contacted_leads (domain TEXT PRIMARY KEY,email TEXT NOT NULL,score INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'sent',sent_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS deals (id TEXT PRIMARY KEY,audit_id TEXT NOT NULL,domain TEXT,email TEXT,amount TEXT NOT NULL,currency TEXT NOT NULL DEFAULT 'USDT',network TEXT NOT NULL,tx_hash TEXT UNIQUE,status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL DEFAULT (datetime('now')),updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS payments (tx_hash TEXT PRIMARY KEY,audit_id TEXT NOT NULL,domain TEXT,email TEXT,amount TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS outreach_claims (domain TEXT PRIMARY KEY,claimed_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS prospects (domain TEXT PRIMARY KEY,email TEXT NOT NULL,name TEXT,score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 100),consent INTEGER NOT NULL DEFAULT 0 CHECK(consent IN (0,1)),consented_at TEXT,status TEXT NOT NULL DEFAULT 'NEW');
CREATE INDEX IF NOT EXISTS idx_prospects_eligible ON prospects(consent,score,consented_at);
CREATE TABLE IF NOT EXISTS agent_events (id INTEGER PRIMARY KEY AUTOINCREMENT,agent TEXT,event TEXT NOT NULL,created_at TEXT DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS unsubscribes (email TEXT PRIMARY KEY,created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS inbound_messages (message_id TEXT PRIMARY KEY,email TEXT NOT NULL,domain TEXT,received_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS audit_requests (audit_id TEXT PRIMARY KEY,domain TEXT NOT NULL,name TEXT,email TEXT,performance_score INTEGER,metrics_json TEXT NOT NULL,marketing_consent INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS delivery_tokens (token_hash TEXT PRIMARY KEY,audit_id TEXT NOT NULL,package_text TEXT NOT NULL,expires_at TEXT NOT NULL,used_at TEXT,created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS orchestrator_runs (run_date TEXT NOT NULL,run_no INTEGER NOT NULL,started_at TEXT NOT NULL DEFAULT (datetime('now')),status TEXT NOT NULL DEFAULT 'running',PRIMARY KEY(run_date,run_no));
`;
async function ensureD1Schema(env){
 if(!env.DB)throw Error("D1 binding env.DB is not configured");
 await env.DB.exec(D1_SCHEMA);
 // CREATE TABLE IF NOT EXISTS does not upgrade an older agent_events table.
 // Inspect its live columns and add only the missing fields, preserving prior rows.
 const prospectInfo=await env.DB.prepare("PRAGMA table_info(prospects)").all();
 const prospectColumns=new Set((prospectInfo.results||[]).map(row=>row.name));
 if(!prospectColumns.has("status"))await env.DB.exec("ALTER TABLE prospects ADD COLUMN status TEXT NOT NULL DEFAULT 'NEW'");
 const info=await env.DB.prepare("PRAGMA table_info(agent_events)").all();
 const columns=new Set((info.results||[]).map(row=>row.name));
 for(const [name,type] of [["agent","TEXT"],["event","TEXT"],["created_at","TEXT"]]){
  if(!columns.has(name)){
   await env.DB.exec("ALTER TABLE agent_events ADD COLUMN "+name+" "+type);
  }
 }
 await env.DB.exec("CREATE INDEX IF NOT EXISTS idx_agent_events_created_at ON agent_events(created_at)");
}

const normalizeDomain=value=>String(value||"").trim().toLowerCase().replace(/^https?:\/\//,"").split("/")[0].replace(/^www\./,"");
async function runAudit(req,env){
 const body=await req.json();let target;
 try{target=new URL(String(body.url||""))}catch{return json({error:"Enter a valid website URL"},400)}
 if(!["http:","https:"].includes(target.protocol)||!target.hostname.includes(".")||target.username||target.password)return json({error:"Enter a public HTTP or HTTPS website URL"},400);
 const domain=normalizeDomain(target.hostname),name=String(body.name||"").trim().slice(0,120),email=String(body.email||"").trim().toLowerCase(),marketingConsent=body.marketingConsent===true;
 if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({error:"Enter a valid email address"},400);
 if(marketingConsent&&!email)return json({error:"An email is required for optional marketing consent"},400);
 const key=String(env.PAGESPEED_API_KEY||"");
 const endpoint="https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url="+encodeURIComponent(target.toString())+"&strategy=mobile&category=performance"+(key?"&key="+encodeURIComponent(key):"");
 const response=await fetch(endpoint,{signal:AbortSignal.timeout(45000)});
 if(!response.ok)throw Error("PageSpeed Insights returned HTTP "+response.status);
 const data=await response.json(),lh=data.lighthouseResult||{},audits=lh.audits||{},rawScore=lh.categories?.performance?.score;
 const score=rawScore==null?null:Math.round(rawScore*100);
 const metrics={performance:score,lcp:audits["largest-contentful-paint"]?.numericValue==null?null:Math.round(audits["largest-contentful-paint"].numericValue/100)/10,inp:audits["interaction-to-next-paint"]?.numericValue==null?null:Math.round(audits["interaction-to-next-paint"].numericValue),cls:audits["cumulative-layout-shift"]?.numericValue==null?null:Number(audits["cumulative-layout-shift"].numericValue.toFixed(3))};
 const findings=Object.values(audits).filter(a=>a.scoreDisplayMode==="numeric"&&a.score!==null&&a.score<0.9&&a.title).sort((a,b)=>(a.score??1)-(b.score??1)).slice(0,6).map(a=>({title:a.title,priority:a.score<0.5?"HIGH":"MEDIUM",explanation:a.description||"Review this Lighthouse opportunity."}));
 let analysis={summary:score===null?"PageSpeed returned no performance score. Review the available Lighthouse opportunities.":score<50?"The mobile score indicates significant opportunities to improve loading and interaction experience.":score<90?"The site has measurable opportunities to improve mobile performance and Core Web Vitals.":"The mobile performance score is strong; targeted refinement may still improve user experience.",findings};
 try{if(env.GEMINI_API_KEY){const prompt="Explain this measured mobile PageSpeed audit as concise JSON with summary and findings array of {title,priority,explanation}. Do not invent metrics. URL "+target.toString()+" Metrics "+JSON.stringify(metrics)+" Findings "+JSON.stringify(findings);const raw=await gemini(env,prompt);const match=raw.match(/\{[\s\S]*\}/);if(match){const candidate=JSON.parse(match[0]);if(typeof candidate.summary==="string"&&Array.isArray(candidate.findings))analysis=candidate}}}catch{}
 const auditId=crypto.randomUUID();
 await env.DB.prepare("INSERT INTO audit_requests(audit_id,domain,name,email,performance_score,metrics_json,marketing_consent) VALUES(?,?,?,?,?,?,?)").bind(auditId,domain,name||null,email||null,score,JSON.stringify(metrics),marketingConsent?1:0).run();
 if(marketingConsent){const outreachScore=score===null?100:Math.max(0,100-score);await env.DB.prepare("INSERT INTO prospects(domain,email,name,score,consent,consented_at,status) VALUES(?,?,?,?,1,datetime('now'),'NEW') ON CONFLICT(domain) DO UPDATE SET email=excluded.email,name=excluded.name,score=excluded.score,consent=1,consented_at=excluded.consented_at,status=CASE WHEN prospects.status='SENT' THEN prospects.status ELSE 'NEW' END").bind(domain,email,name||null,outreachScore).run()}
 await Agent18Discord({env},"🧭 New inbound website audit: "+domain+" | PageSpeed "+(score===null?"N/A":score+"/100")+" | marketing opt-in: "+(marketingConsent?"yes":"no")+" | audit "+auditId,"DISCORD_RUN_URL").catch(()=>{});
 return json({auditId,url:target.toString(),metrics,analysis,marketingOptInStored:marketingConsent});
}
async function importProspects(req,env){
 const body=await req.json(),items=Array.isArray(body.prospects)?body.prospects:[];
 if(!items.length||items.length>100)return json({error:"Provide 1–100 prospects"},400);
 let inserted=0,skipped=0;
 for(const item of items){
  const domain=normalizeDomain(item.domain||item.website),email=String(item.email||"").trim().toLowerCase(),name=String(item.name||"").trim().slice(0,200),consent=item.consent===true||item.consent===1,consentedAt=String(item.consented_at||"").trim(),score=Number(item.score);
  if(!domain||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(domain)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!consent||!consentedAt||!Number.isFinite(Date.parse(consentedAt))||!Number.isInteger(score)||score<0||score>100){skipped++;continue}
  const result=await env.DB.prepare("INSERT OR IGNORE INTO prospects(domain,email,name,score,consent,consented_at,status) VALUES(?,?,?,?,1,?,'NEW')").bind(domain,email,name||null,score,new Date(consentedAt).toISOString()).run();
  inserted+=Number(result.meta?.changes||0);if(!result.meta?.changes)skipped++;
 }
 return json({status:"imported",inserted,skipped,received:items.length});
}

async function gemini(env,prompt){
 const url=`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash-latest:generateContent?key=${env.GEMINI_API_KEY}`;
 const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:prompt}]}]}),signal:AbortSignal.timeout(20000)});
 const responseText=await response.text();
 let payload;
 try{payload=JSON.parse(responseText)}catch{throw Error("Gemini returned malformed JSON (HTTP "+response.status+")")}
 if(!response.ok)throw Error("Gemini fulfillment failed HTTP "+response.status+": "+String(payload?.error?.message||"request failed").slice(0,200));
 const generated=payload?.candidates?.[0]?.content?.parts?.map(part=>typeof part?.text==="string"?part.text:"").join("").trim();
 if(!generated)throw Error("Gemini response did not contain generated text");
 return generated;
}

const advisoryCors={"access-control-allow-origin":"*","access-control-allow-methods":"POST, OPTIONS","access-control-allow-headers":"content-type","access-control-max-age":"86400","vary":"Origin"};
function advisoryJson(payload,status=200){return new Response(JSON.stringify(payload),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store",...advisoryCors}})}
async function askAdvisory(req,env){
 let body;
 try{body=await req.json()}catch{return advisoryJson({success:false,error:"A valid JSON request body is required."},400)}
 const question=typeof body?.question==="string"?body.question.trim():"";
 if(!question||question.length>500)return advisoryJson({success:false,error:"Question must contain between 1 and 500 characters."},400);
 const fallback=()=>{
  const q=question.toLowerCase();
  if(/checkout|conversion|4g|mobile/.test(q))return "Instrument the complete mobile checkout with real-user monitoring, then correlate INP, LCP, JavaScript long tasks and network waterfall data on constrained 4G profiles. Prioritise server response time, third-party script isolation, responsive media and payment-step resilience; validate changes with controlled conversion experiments rather than Lighthouse scores alone.";
  if(/inp|interaction to next paint|ranking|google/.test(q))return "INP is a Core Web Vital assessed from field interactions, so slow event handlers, main-thread contention and expensive rendering can materially degrade user experience signals. Profile representative journeys, break up long tasks, defer non-critical execution and verify the 75th-percentile field distribution; rankings remain multi-factorial and no single metric guarantees position.";
  if(/wordpress|shopify|pagespeed|rebuild/.test(q))return "A full rebuild is not a prerequisite for a 95+ Lighthouse mobile score, but the achievable ceiling depends on theme architecture, app/plugin overhead, hosting and third-party execution. Establish a reproducible baseline, remove or defer non-critical payloads, optimise image delivery and fonts, then validate checkout and analytics in staging before production rollout.";
  return "Begin with reproducible field and lab measurements, then isolate the dominant constraint across server response, critical rendering, JavaScript execution and data-layer dependencies. Select the smallest reversible intervention, validate it against real-user telemetry and business-critical journeys, and promote only after staging evidence confirms stability.";
 };
 let answer=fallback();
 try{
  if(env.GEMINI_API_KEY){
   const response=await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash-latest:generateContent?key="+encodeURIComponent(env.GEMINI_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({systemInstruction:{parts:[{text:"You are the Senior Technical Director at Umme Hiba & Partners, an elite London digital systems and web performance advisory firm (71-75 Shelton Street, Covent Garden, London). Answer the client's website/speed/architecture question in 2-3 precise, authoritative, highly technical British engineering sentences. No fluff, no generic AI tone, no greetings or signoffs."}]},contents:[{role:"user",parts:[{text:question}]}],generationConfig:{temperature:0.25,maxOutputTokens:240}}),signal:AbortSignal.timeout(12000)});
   if(!response.ok)throw Error("Gemini HTTP "+response.status);
   const data=await response.json();
   const generated=data?.candidates?.[0]?.content?.parts?.map(p=>typeof p?.text==="string"?p.text:"").join("").trim();
   if(generated)answer=generated;
  }
 }catch(error){/* Deterministic advisory fallback intentionally keeps this public endpoint available. */}
 return advisoryJson({success:true,answer});
}

async function notifyCEO(env,runNo,status,targets,sent){
 const revenue=await env.DB.prepare("SELECT COALESCE(SUM(CAST(amount AS REAL)),0) AS total FROM payments WHERE date(created_at)=date('now') AND status='confirmed'").first();
 const targetLines=(targets||[]).slice(0,8).map(x=>String(x.domain||"unknown")+" — "+(x.score??"N/A")+"/100").join("\n")||"No eligible targets this run";
 const embed={title:"Umme Hiba & Partners · CEO Run Report",description:"🚀 Run #"+runNo+" / 12 · "+status,color:status==="complete"?5763719:status==="idle"?9807270:15548997,fields:[
  {name:"🌐 Discovered targets & prospect scores",value:targetLines.slice(0,1024),inline:false},
  {name:"✉️ Emails dispatched",value:String((sent||[]).length)+" · simulated human jitter 180–420s",inline:true},
  {name:"💰 Revenue generated today",value:"$"+Number(revenue?.total||0).toFixed(2),inline:true}
 ],timestamp:new Date().toISOString(),footer:{text:"Autonomous operations · UTC daily run cap 12"}};
 await env.DB.prepare("INSERT INTO agent_events(agent,event) VALUES(?,?)").bind("20 CEO","run "+runNo+"/12 "+status).run();
 await env.DB.prepare("UPDATE orchestrator_runs SET status=? WHERE run_date=date('now') AND run_no=?").bind(status,runNo).run();
 if(env.DISCORD_RUN_URL){const r=await fetch(env.DISCORD_RUN_URL,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({embeds:[embed],allowed_mentions:{parse:[]}})});if(!r.ok)throw Error("Discord CEO summary HTTP "+r.status)}
}
async function outreach(env){
 if(String(env.OUTREACH_ENABLED||"false").toLowerCase()!=="true")return json({status:"disabled",message:"Live outreach dispatch is disabled. Set OUTREACH_ENABLED=true only after owner approval and controlled validation."},503);
 const slot=await env.DB.prepare("INSERT INTO orchestrator_runs(run_date,run_no) SELECT date('now'),COALESCE(MAX(run_no),0)+1 FROM orchestrator_runs WHERE run_date=date('now') HAVING COALESCE(MAX(run_no),0)<12 RETURNING run_no").first();
 if(!slot?.run_no)return json({status:"daily_limit",limit:12,message:"The 12 scheduled runs for today have already been claimed."},429);
 const runNo=Number(slot.run_no);
 const c={env,leads:[]};for(const fn of [Agent01Scout,Agent02Validator,Agent03Auditor,Agent04Filter,Agent05ZeroDup,Agent08Suppression,Agent09RateGuard,Agent10Priority,Agent11ReplyRouter,Agent12ObjectionHandler,Agent14BatchSizer])await fn(c);
 if(c.leads.length===0){await Agent18Discord(c,"Umme Hiba run idle: no eligible, opted-in prospects. No emails sent; Scout will retry on the next scheduled run.","DISCORD_ERROR_URL").catch(()=>{});await notifyCEO(env,runNo,"idle",[],[]);return json({status:"idle",runNo,reason:"No eligible, opted-in prospects; no emails sent.",eligible:0,required:3,retry:"next scheduled run"},202)}
 if(c.leads.length<3){await Agent18Discord(c,"Umme Hiba run deferred: "+c.leads.length+" eligible prospects; 3 required. No emails sent.","DISCORD_ERROR_URL").catch(()=>{});await notifyCEO(env,runNo,"deferred",c.leads,[]);return json({status:"deferred",runNo,reason:"Insufficient eligible, opted-in prospects; no emails sent.",eligible:c.leads.length,required:3,retry:"next scheduled run"},202)}
 const sent=[];
 for(let i=0;i<3;i++){
  const lead=c.leads[i];
  const claim=await env.DB.prepare("INSERT OR IGNORE INTO outreach_claims(domain) VALUES(?)").bind(lead.domain).run();
  if(!claim.meta.changes)throw Error("Zero-Dup claim rejected "+lead.domain);
  await env.DB.prepare("UPDATE prospects SET status='CLAIMED' WHERE lower(domain)=lower(?)").bind(lead.domain).run();
  try{
   const msg=await Agent06Copywriter(c,{...lead});
   if(msg.usedFallback)await Agent18Discord(c,"Gemini unavailable; used the human fallback template for "+lead.domain+" ("+String(msg.fallbackReason||"API error").slice(0,120)+")","DISCORD_ERROR_URL").catch(()=>{});
   const result=await Agent19Retry(()=>Agent07Sender(c,lead,msg));await Agent20DeliveryCheck(result);
   await env.DB.prepare("INSERT INTO contacted_leads(domain,email,score,status,sent_at) VALUES(?,?,?,'sent',datetime('now'))").bind(lead.domain,lead.email,lead.score).run();
   await env.DB.prepare("UPDATE prospects SET status='SENT' WHERE lower(domain)=lower(?)").bind(lead.domain).run();
   sent.push({domain:lead.domain,id:result.id,usedFallback:Boolean(msg.usedFallback)});
  }catch(e){
   await env.DB.prepare("UPDATE prospects SET status='NEW' WHERE lower(domain)=lower(?)").bind(lead.domain).run();
   await env.DB.prepare("DELETE FROM outreach_claims WHERE lower(domain)=lower(?)").bind(lead.domain).run();
   await Agent18Discord(c,"Umme Hiba send error for "+lead.domain+": "+e.message,"DISCORD_ERROR_URL").catch(()=>{});
   throw e;
  }
  if(i<2){await Agent13Jitter(c);await sleep(c.pauseMs)}
 }
 await Agent18Discord(c,"🚀 Umme Hiba run complete: 3 new sites audited, 3 personalized emails sent with paced delivery.");
 await notifyCEO(env,runNo,"complete",c.leads,sent);
 await env.DB.prepare("UPDATE orchestrator_runs SET status='complete' WHERE run_date=date('now') AND run_no=?").bind(runNo).run();
 return json({status:"sent",runNo,count:sent.length,sent,agentsWired:ALL_AGENTS.length});
}
const BSC_RPC="https://bsc-dataseed.binance.org/";
const BSC_USDT="0x55d398326f99059fF775485246999027B3197955";
async function rpc(method,params){const r=await fetch(BSC_RPC,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});if(!r.ok)throw Error("BSC RPC unavailable");const j=await r.json();if(j.error)throw Error("BSC RPC error");return j.result}
async function verifyPayment(req,env){
 if(String(env.LIVE_FULFILLMENT_ENABLED||"false").toLowerCase()!=="true")return json({error:"Live payment verification and fulfilment are disabled pending owner approval and controlled validation."},503);
 const {auditId,txHash}=await req.json();const audit=await env.DB.prepare("SELECT domain,email FROM audit_requests WHERE audit_id=?").bind(auditId||"").first();const domain=audit?.domain||"",email=audit?.email||"";if(!auditId||!/^0x[0-9a-fA-F]{64}$/.test(txHash||""))return json({error:"Invalid payment data"},400);if(!audit)return json({error:"Audit reference not found"},404);
 const wallet=String(env.MY_CRYPTO_WALLET||"");if(!/^0x[0-9a-fA-F]{40}$/.test(wallet))return json({error:"MY_CRYPTO_WALLET is not configured correctly"},503);
 const prior=await env.DB.prepare("SELECT tx_hash,audit_id FROM payments WHERE tx_hash=?").bind(txHash.toLowerCase()).first();if(prior&&prior.audit_id!==auditId)return json({error:"Transaction already associated with another audit"},409);
 const receipt=await Agent19Retry(()=>rpc("eth_getTransactionReceipt",[txHash]));if(!receipt||receipt.status!=="0x1")return json({status:"pending"});
 const head=BigInt(await rpc("eth_blockNumber",[]));if(head-BigInt(receipt.blockNumber)<12n)return json({status:"pending",message:"Waiting for 12 BSC confirmations"});
 const recipient="0x"+wallet.slice(2).toLowerCase().padStart(64,"0");
 const topic="0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
 const valid=(receipt.logs||[]).some(l=>l.address?.toLowerCase()===BSC_USDT.toLowerCase()&&l.topics?.[0]===topic&&l.topics?.[2]?.toLowerCase()===recipient&&BigInt(l.data)===(BigInt(env.PRICE_USD||"199")*10n**18n));
 if(!valid)return json({error:"No exact $199 BSC USDT transfer to configured wallet"},402);
 if(!prior)await env.DB.prepare("INSERT INTO payments(tx_hash,audit_id,domain,email,amount,status) VALUES(?,?,?,?,?,'confirmed')").bind(txHash.toLowerCase(),auditId,domain||"",email||"",env.PRICE_USD||"199").run();
 await env.DB.prepare("INSERT OR IGNORE INTO deals(id,audit_id,domain,email,amount,currency,network,tx_hash,status) VALUES(?,?,?,?,?,'USDT','BSC',?,'confirmed')").bind(crypto.randomUUID(),auditId,domain||"",email||"",env.PRICE_USD||"199",txHash.toLowerCase()).run();
 await Agent15PaymentWatcher({env});await Agent16FixEngine({env});await Agent17Delivery({env});
 const metricsRow=await env.DB.prepare("SELECT metrics_json,performance_score FROM audit_requests WHERE audit_id=?").bind(auditId).first();
 const generated=await Agent19Retry(()=>gemini(env,"Create a custom, reviewable website speed optimization package for "+(domain||auditId)+". Use only these measured audit metrics: "+(metricsRow?.metrics_json||"unavailable")+"; performance score: "+(metricsRow?.performance_score??"N/A")+". Include site-specific recommendations, safe minified critical CSS and JavaScript examples, .htaccess rules, Nginx rules, Cloudflare Cache Rules, and flag any assumptions. Never invent access to the site, never include destructive rules, and label all code as staging-reviewed before deployment."));
 const packageText="UMME HIBA & PARTNERS — EXECUTIVE ENGINEERING PACKAGE\nAudit: "+auditId+"\nWebsite: "+domain+"\nMeasured metrics: "+(metricsRow?.metrics_json||"unavailable")+"\nPerformance score: "+(metricsRow?.performance_score??"N/A")+"\n\n"+generated+"\n\nPLATFORM SETUP GUIDES\nWordPress: back up and clone to staging; defer non-critical scripts; optimize responsive images; test plugins, forms, checkout and cache purge.\nShopify: duplicate the theme; defer non-critical scripts; preserve checkout and app dependencies; test cart, payment and analytics flows.\nWebflow: optimize image dimensions and formats; reduce third-party embeds; defer non-critical custom code; validate forms and interactions.\nCustom HTML: inline only measured critical CSS; defer non-critical JS; set image dimensions; cache fingerprinted assets.\n\nSERVER ACCELERATION GUIDANCE\nApache/.htaccess: enable compression; set long-lived caching only for fingerprinted static assets; never cache authenticated, cart or checkout responses.\nNginx: enable gzip/brotli where available; set expires for versioned static assets; bypass cache for authorization, session cookies and checkout paths.\nCloudflare: cache static extensions; respect origin cache-control; bypass authenticated, cart and checkout paths; validate rules in staging and purge deliberately.\n\nAll code and configuration suggestions require review and staging validation. No production website changes were performed.";
 await env.DB.prepare("UPDATE delivery_tokens SET used_at=datetime('now') WHERE audit_id=? AND used_at IS NULL").bind(auditId).run();
 const rawToken=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
 const tokenHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(rawToken))),b=>b.toString(16).padStart(2,"0")).join("");
 await env.DB.prepare("INSERT INTO delivery_tokens(token_hash,audit_id,package_text,expires_at) VALUES(?,?,?,datetime('now','+7 days'))").bind(tokenHash,auditId,packageText).run();
 const siteBase=String(env.SITE_URL||"https://audit.ummehibatech.workers.dev");const downloadUrl=(siteBase.endsWith("/")?siteBase.slice(0,-1):siteBase)+"/api/delivery/download?token="+rawToken;
 const receiptText="PAYMENT RECEIPT — NOT A VAT INVOICE\nSupplier trading name: Umme Hiba & Partners\nCorrespondence address: 71-75 Shelton Street, Covent Garden, London, WC2H 9JQ, United Kingdom\nReference: "+auditId+"\nDate: "+new Date().toISOString().slice(0,10)+"\nService: Executive Engineering Package\nAmount received: 199 USDT (BSC BEP-20), agreed USD price $199\nTransaction: "+txHash+"\nVAT: This receipt does not state a VAT registration number or VAT amount and is not a statutory VAT invoice.";
 let emailDelivered=false;
 if(email&&env.RESEND_API_KEY){
  try{
   const attachments=[{filename:"executive-engineering-package.txt",content:base64Utf8(packageText)},{filename:"payment-receipt-not-vat-invoice.txt",content:base64Utf8(receiptText)}];
   const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{authorization:"Bearer "+env.RESEND_API_KEY,"content-type":"application/json"},body:JSON.stringify({from:env.OUTREACH_FROM,to:[email],subject:"Your Umme Hiba Executive Engineering Package",text:"Your $199 USDT payment has been confirmed on BSC BEP-20.\n\nOne-time download link (expires in 7 days): "+downloadUrl+"\n\nThe optimization package and payment receipt are attached.",attachments})});
   if(!r.ok)throw Error("Fulfillment email failed "+r.status);
   await Agent20DeliveryCheck(await r.json());emailDelivered=true;
  }catch(error){await Agent18Discord({env},"Payment confirmed; delivery email needs retry for "+(domain||auditId)+": "+String(error.message||error).slice(0,500),"DISCORD_ERROR_URL").catch(()=>{});}
 }else if(email){await Agent18Discord({env},"Payment confirmed; RESEND_API_KEY unavailable for "+(domain||auditId)+". Client download link is available in the response.","DISCORD_ERROR_URL").catch(()=>{});}

 if(env.DISCORD_DEALS_URL){
  try{const alert=await fetch(env.DISCORD_DEALS_URL,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({embeds:[{title:"💰 Payment confirmed · package unlocked",description:"$199 USDT received on BSC BEP-20 from "+(domain||auditId),color:5763719,fields:[{name:"Audit reference",value:auditId,inline:true},{name:"Delivery",value:emailDelivered?"Email sent":"Secure one-time link issued",inline:true}],timestamp:new Date().toISOString()}],allowed_mentions:{parse:[]}})});if(!alert.ok)throw Error("Discord payment embed HTTP "+alert.status)}catch(error){await Agent18Discord({env},"Payment confirmed; Discord celebration alert failed: "+String(error.message||error).slice(0,400),"DISCORD_ERROR_URL").catch(()=>{});}
 }
 return json({status:"confirmed",network:"BSC BEP-20",token:BSC_USDT,delivery:emailDelivered?"emailed":email?"email_failed":"generated",downloadUrl,package:emailDelivered?undefined:packageText});
}
export default {async fetch(req,env){
 const u=new URL(req.url);
 // Keep Worker-bundled public assets aligned with the latest main-branch landing page.
// Serve the public landing page and its static assets without API auth.
 if(req.method==="GET"&&u.pathname==="/sitemap.xml"){
  const base=String(env.SITE_URL||"https://audit.ummehibatech.workers.dev").replace(/\/$/,"");
  const paths=["/","/privacy.html","/terms.html","/audit/harley-street-clinics-london","/audit/dubai-luxury-real-estate","/audit/manhattan-dental-practices"];
  const xml='<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+paths.map(p=>'<url><loc>'+base+p+'</loc><changefreq>weekly</changefreq><priority>'+(p==="/"?"1.0":"0.7")+'</priority></url>').join("")+'</urlset>';
  return new Response(xml,{headers:{"content-type":"application/xml; charset=utf-8","cache-control":"public, max-age=3600"}});
 }
 if(req.method==="GET"&&u.pathname.startsWith("/audit/")){
  const pages={
   "/audit/harley-street-clinics-london":["Website Performance Audits for Harley Street Clinics, London","Core Web Vitals and mobile performance diagnostics for private healthcare websites."],
   "/audit/dubai-luxury-real-estate":["Dubai Luxury Real Estate Website Performance Engineering","Mobile speed, property media delivery and conversion-path diagnostics for luxury real estate."],
   "/audit/manhattan-dental-practices":["Manhattan Dental Practice Website Performance Audits","Mobile rendering, Core Web Vitals and appointment journey diagnostics for dental practices."]
  };
  const page=pages[u.pathname];if(page)return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+page[0]+' | Umme Hiba &amp; Partners</title><meta name="description" content="'+page[1]+'"><link rel="canonical" href="'+String(env.SITE_URL||"https://audit.ummehibatech.workers.dev")+u.pathname+'"></head><body style="background:#09090b;color:#f4f4f5;font:16px system-ui;max-width:850px;margin:12vh auto;padding:24px"><p style="color:#a7f3d0">UMME HIBA &amp; PARTNERS · LONDON</p><h1>'+page[0]+'</h1><p style="color:#a1a1aa">'+page[1]+'</p><p>Request a measured website audit and receive a diagnostic based on available PageSpeed Insights data.</p><a style="color:#a7f3d0" href="/#audit-form">Run an executive performance audit →</a></body></html>',{headers:{"content-type":"text/html; charset=utf-8","cache-control":"public, max-age=1800"}});
 }
 if(req.method==="GET"&&(u.pathname==="/"||!u.pathname.startsWith("/api/"))&&env.ASSETS){
  return env.ASSETS.fetch(req);
 }
 // Only these three operational endpoints require the GitHub CRON secret.
 const protectedRoute=req.method==="POST"&&[
  "/api/cron",
  "/api/outreach/run",
  "/api/prospects/import"
 ].includes(u.pathname);
 if(protectedRoute&&req.headers.get("authorization")!=="Bearer "+env.CRON_SECRET){
  return json({error:"Unauthorized"},401);
 }
 try{
  if(u.pathname==="/sitemap.xml"&&req.method==="GET"){
   const base=String(env.SITE_URL||"https://audit.ummehibatech.workers.dev").replace(/\/$/,"");
   const paths=["/","/privacy.html","/terms.html","/audit/harley-street-clinics-london","/audit/dubai-luxury-real-estate","/audit/manhattan-dental-practices"];
   const xml='<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+paths.map(p=>'<url><loc>'+base+p+'</loc><changefreq>weekly</changefreq><priority>'+(p==="/"?"1.0":"0.7")+'</priority></url>').join("")+'</urlset>';
   return new Response(xml,{headers:{"content-type":"application/xml; charset=utf-8","cache-control":"public, max-age=3600"}});
  }
  if(u.pathname==="/"&&req.method==="GET"){
   const site=String(env.SITE_URL||"https://audit.ummehibatech.workers.dev").replace(/\/$/,"");
   return Response.redirect(site+"/",302);
  }
  if(u.pathname==="/api/ask-advisory"){
   if(req.method==="OPTIONS")return new Response(null,{status:204,headers:advisoryCors});
   if(req.method==="POST")return await askAdvisory(req,env);
  }
  await ensureD1Schema(env);
  if(u.pathname==="/api/health"&&req.method==="GET"){
   let bsc_rpc=false;
   const tablesQuery=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
   const tableNames=(tablesQuery.results||[]).map(r=>r.name);
   const required=["contacted_leads","deals","payments","outreach_claims","prospects","agent_events","unsubscribes","inbound_messages","audit_requests","delivery_tokens","orchestrator_runs"];
   const missing=required.filter(name=>!tableNames.includes(name));
   const d1Status=missing.length===0;
   const d1Details={tables:tableNames,missing};
   try{bsc_rpc=(await rpc("eth_chainId",[]))==="0x38"}catch{}
   const healthy=d1Status&&bsc_rpc;
   return json({status:healthy?"HEALTHY":"UNHEALTHY",d1:d1Status,d1Details,bsc_rpc},healthy?200:503)
  }
  if(u.pathname==="/api/delivery/download"&&req.method==="GET"){
   const token=u.searchParams.get("token")||"";
   if(!/^[a-f0-9]{64}$/.test(token))return json({error:"Invalid or expired access token"},404);
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("");
   const item=await env.DB.prepare("SELECT package_text FROM delivery_tokens WHERE token_hash=? AND used_at IS NULL AND expires_at>datetime('now')").bind(hash).first();
   if(!item)return json({error:"This one-time download link has expired or already been used."},410);
   const claimed=await env.DB.prepare("UPDATE delivery_tokens SET used_at=datetime('now') WHERE token_hash=? AND used_at IS NULL AND expires_at>datetime('now')").bind(hash).run();
   if(!claimed.meta?.changes)return json({error:"This one-time download link has already been used."},410);
   return new Response(item.package_text,{headers:{"content-type":"text/plain; charset=utf-8","content-disposition":"attachment; filename=executive-engineering-package.txt","cache-control":"no-store"}});
  }
  if(u.pathname==="/api/audit"&&req.method==="POST")return await runAudit(req,env);
  if(u.pathname==="/api/prospects/import"&&req.method==="POST")return await importProspects(req,env);
  if((u.pathname==="/api/outreach/run"||u.pathname==="/api/cron")&&req.method==="POST")return await outreach(env);
  if(u.pathname==="/api/unsubscribe"&&(req.method==="GET"||req.method==="POST")){let requestedEmail="";if(req.method==="GET")requestedEmail=u.searchParams.get("email")||"";else{try{const body=await req.json();requestedEmail=body.email||""}catch{return json({error:"Valid JSON body required"},400)}}const email=String(requestedEmail).trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({error:"Valid email required"},400);await env.DB.prepare("INSERT OR IGNORE INTO unsubscribes(email) VALUES(?)").bind(email).run();return req.method==="GET"?new Response("You have been unsubscribed.",{headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}}):json({status:"unsubscribed"})}
  if(u.pathname==="/api/inbound/reply"&&req.method==="POST"){if(req.headers.get("authorization")!=="Bearer "+env.INBOUND_WEBHOOK_SECRET)return json({error:"Unauthorized"},401);return await handleInbound(req,env)}
  if(u.pathname==="/api/payment/details"&&req.method==="GET"){
   const wallet=String(env.MY_CRYPTO_WALLET||"");if(!/^0x[0-9a-fA-F]{40}$/.test(wallet))return json({error:"MY_CRYPTO_WALLET not configured"},503);
   const requested=Number(u.searchParams.get("amount")||env.PRICE_USD||"199");const allowed=[199,1800,2250,3000,3750];if(!allowed.includes(requested))return json({error:"Unsupported quote amount"},400);const amount=BigInt(requested)*10n**18n;
   const uri="ethereum:"+BSC_USDT+"@56/transfer?address="+wallet+"&uint256="+amount.toString();
   return json({network:"BSC BEP-20",token:"USDT",amount:String(requested),address:wallet,paymentLabel:"Pay "+requested+" USDT (BEP-20 BSC Network)",qrUrl:"https://api.qrserver.com/v1/create-qr-code/?size=260x260&data="+encodeURIComponent(uri)})
  }
  if((u.pathname==="/api/verify-payment"||u.pathname==="/api/payment/verify")&&req.method==="POST")return await verifyPayment(req,env);
  return json({error:"Not found"},404)
 }catch(e){if(["/api/cron","/api/outreach/run"].includes(u.pathname)&&env.DB)await env.DB.prepare("UPDATE orchestrator_runs SET status='failed' WHERE run_date=date('now') AND run_no=(SELECT MAX(run_no) FROM orchestrator_runs WHERE run_date=date('now') AND status='running')").run().catch(()=>{});await Agent18Discord({env},"Umme Hiba auto-healer: "+String(e.message||e).slice(0,1800),"DISCORD_ERROR_URL").catch(()=>{});return json({error:e.message||"Internal error"},500)}
},async scheduled(event,env,ctx){ctx.waitUntil((async()=>{await ensureD1Schema(env);return outreach(env)})())}};
