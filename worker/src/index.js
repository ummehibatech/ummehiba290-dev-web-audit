import {ALL_AGENTS,Agent01Scout,Agent02Validator,Agent03Auditor,Agent04Filter,Agent05ZeroDup,Agent06Copywriter,Agent07Sender,Agent08Suppression,Agent09RateGuard,Agent10Priority,Agent11ReplyRouter,Agent12ObjectionHandler,Agent13Jitter,Agent14BatchSizer,Agent15PaymentWatcher,Agent16FixEngine,Agent17Delivery,Agent18Discord,Agent19Retry,Agent20DeliveryCheck} from "../../agents/index.js";
import {handleInbound} from "./reply.js";
const json=(x,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{"content-type":"application/json","cache-control":"no-store"}});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function gemini(env,prompt){const r=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+(env.GEMINI_MODEL||"gemini-1.5-flash")+":generateContent?key="+env.GEMINI_API_KEY,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:prompt}]}]})});if(!r.ok)throw Error("Gemini fulfillment failed "+r.status);return (await r.json()).candidates?.[0]?.content?.parts?.map(p=>p.text||"").join("")||""}
async function outreach(env){
 const c={env,leads:[]};for(const fn of [Agent01Scout,Agent02Validator,Agent03Auditor,Agent04Filter,Agent05ZeroDup,Agent08Suppression,Agent09RateGuard,Agent10Priority,Agent11ReplyRouter,Agent12ObjectionHandler,Agent14BatchSizer])await fn(c);
 if(c.leads.length!==3){await Agent18Discord(c,"Umme Hiba run skipped: "+c.leads.length+" eligible, opted-in, never-contacted prospects; exactly 3 required.","DISCORD_ERROR_URL");await Agent18Discord(c,"Umme Hiba run summary: 0 emails sent; "+c.leads.length+" eligible prospects available, 3 required.");return json({error:"Exactly 3 eligible prospects are not available; no emails sent.",eligible:c.leads.length,required:3},409)}
 const sent=[];
 for(let i=0;i<3;i++){
  const lead=c.leads[i];
  const claim=await env.DB.prepare("INSERT OR IGNORE INTO outreach_claims(domain) VALUES(?)").bind(lead.domain).run();
  if(!claim.meta.changes)throw Error("Zero-Dup claim rejected "+lead.domain);
  try{
   const msg=await Agent19Retry(()=>Agent06Copywriter(c,{...lead}));
   const result=await Agent19Retry(()=>Agent07Sender(c,lead,msg));await Agent20DeliveryCheck(result);
   await env.DB.prepare("INSERT INTO contacted_leads(domain,email,score,status,sent_at) VALUES(?,?,?,'sent',datetime('now'))").bind(lead.domain,lead.email,lead.score).run();
   sent.push({domain:lead.domain,id:result.id});
  }catch(e){await Agent18Discord(c,"Umme Hiba send error for "+lead.domain+": "+e.message,"DISCORD_ERROR_URL");throw e}
  if(i<2){await Agent13Jitter(c);await sleep(c.pauseMs)}
 }
 await Agent18Discord(c,"🚀 Umme Hiba run complete: 3 new sites audited, 3 personalized emails sent with paced delivery.");
 return json({status:"sent",count:sent.length,sent,agentsWired:ALL_AGENTS.length});
}
async function rpc(env,method,params){const r=await fetch(env.POLYGON_RPC_URL,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});if(!r.ok)throw Error("Polygon RPC unavailable");const j=await r.json();if(j.error)throw Error("Polygon RPC error");return j.result}
async function verifyPayment(req,env){
 const {auditId,txHash,domain,email}=await req.json();if(!auditId||!/^0x[0-9a-fA-F]{64}$/.test(txHash||""))return json({error:"Invalid payment data"},400);
 const prior=await env.DB.prepare("SELECT tx_hash FROM payments WHERE tx_hash=?").bind(txHash).first();if(prior)return json({error:"Transaction already used"},409);
 const receipt=await Agent19Retry(()=>rpc(env,"eth_getTransactionReceipt",[txHash]));if(!receipt||receipt.status!=="0x1")return json({status:"pending"});
 const head=BigInt(await rpc(env,"eth_blockNumber",[]));if(head-BigInt(receipt.blockNumber)<12n)return json({status:"pending",message:"Waiting for confirmations"});
 const recipient="0x"+env.POLYGON_RECEIVER.replace(/^0x/,"").toLowerCase().padStart(64,"0");
 const topic="0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
 const contract=(env.USDT_POLYGON_CONTRACT||"").toLowerCase();
 const valid=(receipt.logs||[]).some(l=>l.address?.toLowerCase()===contract&&l.topics?.[0]===topic&&l.topics?.[2]?.toLowerCase()===recipient&&BigInt(l.data)===(BigInt(env.PRICE_USD||"199")*1000000n));
 if(!valid)return json({error:"No exact $199 USDT transfer to configured wallet"},402);
 try{await env.DB.prepare("INSERT INTO payments(tx_hash,audit_id,domain,email,amount,status) VALUES(?,?,?,?,?,'confirmed')").bind(txHash,auditId,domain||"",email||"",env.PRICE_USD||"199").run()}catch{return json({error:"Transaction already recorded"},409)}
 await Agent15PaymentWatcher({env});await Agent16FixEngine({env});await Agent17Delivery({env});
 const generated=await Agent19Retry(()=>gemini(env,"Create a custom, reviewable website speed optimization package for "+(domain||auditId)+". Return plain text containing suggested .htaccess rules, safe minified CSS/JS examples, and asset configuration. Never invent access to the site, never include destructive rules, and label all code as staging-reviewed before deployment."));const packageText="Umme Hiba AI & Software Engineering\nSoftware engineering and AI automation for ambitious businesses.\nRegistered UK Office: 71-75 Shelton Street, Covent Garden, London, WC2H 9JQ, UK\n\nWebsite Speed Optimization Deliverable\nAudit: "+auditId+"\n\n"+generated+"\n\nBest regards,\nTechnical Audit Team | Umme Hiba\nSoftware engineering and AI automation for ambitious businesses.\nRegistered UK Office: 71-75 Shelton Street, Covent Garden, London, WC2H 9JQ, UK";
 if(email){const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{authorization:"Bearer "+env.RESEND_API_KEY,"content-type":"application/json"},body:JSON.stringify({from:env.OUTREACH_FROM,to:[email],subject:"Your Umme Hiba speed optimization package",text:"Umme Hiba AI & Software Engineering\nSoftware engineering and AI automation for ambitious businesses.\nRegistered UK Office: 71-75 Shelton Street, Covent Garden, London, WC2H 9JQ, UK\n\nPAYMENT CONFIRMATION\nThank you for your $199 USDT payment. Your generated, reviewable package is below. Please test in staging before production.\n\n"+packageText})});if(!r.ok)throw Error("Fulfillment email failed "+r.status);await Agent20DeliveryCheck(await r.json())}
 await Agent18Discord({env},"💰 DEAL LOCKED! $199 USDT received from "+(domain||auditId)+" | fulfillment email dispatched","DISCORD_DEALS_URL");
 return json({status:"confirmed",delivery:email?"emailed":"generated",package:email?undefined:packageText});
}
export default {async fetch(req,env){
 const u=new URL(req.url);
 try{
  if(u.pathname==="/api/health"&&req.method==="GET"){
   const checks={DB:!!env.DB,GEMINI_API_KEY:!!env.GEMINI_API_KEY,RESEND_API_KEY:!!env.RESEND_API_KEY,CRON_SECRET:!!env.CRON_SECRET,MY_CRYPTO_WALLET_or_POLYGON_RECEIVER:!!(env.MY_CRYPTO_WALLET||env.POLYGON_RECEIVER),POLYGON_RPC_URL:!!env.POLYGON_RPC_URL,POLYGON_USDT_CONTRACT_or_USDT_POLYGON_CONTRACT:!!(env.POLYGON_USDT_CONTRACT||env.USDT_POLYGON_CONTRACT),DISCORD_RUN_URL:!!env.DISCORD_RUN_URL,DISCORD_DEALS_URL:!!env.DISCORD_DEALS_URL,DISCORD_ERROR_URL:!!env.DISCORD_ERROR_URL};
   let tables={contacted_leads:false,deals:false};let dbError=null;
   try{const rows=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('contacted_leads','deals')").all();for(const row of rows.results||[])if(row.name in tables)tables[row.name]=true}catch(e){dbError=String(e.message||e)}
   return json({status:Object.values(checks).every(Boolean)&&Object.values(tables).every(Boolean)?"ok":"degraded",checks,tables,dbError},Object.values(checks).every(Boolean)&&Object.values(tables).every(Boolean)?200:503)
  }
  if((u.pathname==="/api/outreach/run"||u.pathname==="/api/cron")&&req.method==="POST"){if(req.headers.get("authorization")!=="Bearer "+env.CRON_SECRET)return json({error:"Unauthorized"},401);return await outreach(env)}
  if(u.pathname==="/api/unsubscribe"&&req.method==="POST"){const body=await req.json();const email=String(body.email||"").trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({error:"Valid email required"},400);await env.DB.prepare("INSERT OR IGNORE INTO unsubscribes(email) VALUES(?)").bind(email).run();return json({status:"unsubscribed"})}
  if(u.pathname==="/api/inbound/reply"&&req.method==="POST"){if(req.headers.get("authorization")!=="Bearer "+env.INBOUND_WEBHOOK_SECRET)return json({error:"Unauthorized"},401);return await handleInbound(req,env)}
  if(u.pathname==="/api/payment/details"&&req.method==="GET"){if(!env.POLYGON_RECEIVER)return json({error:"POLYGON_RECEIVER not configured"},503);const uri="ethereum:"+env.USDT_POLYGON_CONTRACT+"@137/transfer?address="+env.POLYGON_RECEIVER+"&uint256="+(BigInt(env.PRICE_USD||"199")*1000000n).toString();return json({network:"Polygon",token:"USDT",amount:env.PRICE_USD||"199",address:env.POLYGON_RECEIVER,qrUrl:"https://api.qrserver.com/v1/create-qr-code/?size=260x260&data="+encodeURIComponent(uri)})}
  if(u.pathname==="/api/payment/verify"&&req.method==="POST")return await verifyPayment(req,env);
  return json({error:"Not found"},404)
 }catch(e){await Agent18Discord({env},"Umme Hiba auto-healer: "+String(e.message||e).slice(0,1200),"DISCORD_ERROR_URL").catch(()=>{});return json({error:e.message||"Internal error"},500)}
},async scheduled(event,env,ctx){ctx.waitUntil(outreach(env))}};
