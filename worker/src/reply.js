const json=(x,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{"content-type":"application/json","cache-control":"no-store"}});
async function gemini(env,prompt){
 const r=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+(env.GEMINI_MODEL||"gemini-1.5-flash")+":generateContent?key="+env.GEMINI_API_KEY,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{temperature:0.35}})});
 if(!r.ok)throw Error("Gemini reply generation failed: "+r.status);
 return (await r.json()).candidates?.[0]?.content?.parts?.map(p=>p.text||"").join("")||"Thank you for your message. A member of Umme Hiba will follow up shortly.";
}
async function send(env,to,subject,text){
 if(!env.RESEND_API_KEY)throw Error("RESEND_API_KEY is not configured");
 const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{authorization:"Bearer "+env.RESEND_API_KEY,"content-type":"application/json"},body:JSON.stringify({from:env.OUTREACH_FROM,to:[to],subject,text})});
 if(!r.ok)throw Error("Resend reply failed: "+r.status);
 return r.json();
}
const cleanDomain=value=>{let d=String(value||"").trim().toLowerCase().replace("https://","").replace("http://","").split("/")[0];return d.startsWith("www.")?d.slice(4):d};
export async function handleInbound(req,env){
 const body=await req.json();
 const id=body.message_id||body.id||body.email_id;
 const from=body.from?.email||body.from||body.sender;
 const text=String(body.text||body.text_body||body.html||body.body||"").slice(0,6000);
 if(!id||!from||!text)return json({error:"Expected message id, sender and text"},400);
 const sender=String(from).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/i)?.[0];
 if(!sender)return json({error:"A valid sender email is required"},400);
 const domain=cleanDomain(body.domain||sender.split("@")[1]);
 const inserted=await env.DB.prepare("INSERT OR IGNORE INTO inbound_messages(message_id,email,domain) VALUES(?,?,?)").bind(String(id),sender,domain).run();
 if(!inserted.meta?.changes)return json({status:"duplicate_ignored"});
 const highTicket=/(custom\\s+(portal|software|development)|portal\\s+development|booking\\s+(system|platform)|appointment\\s+(system|platform)|priority\\s+sprint|enterprise\\s+(project|deal|development)|retainer|bespoke\\s+(platform|system|portal))/i.test(text);
 let answer,subject;
 if(highTicket){
  const priority=/priority|sprint/i.test(text);
  const range=priority?"$2,250–$3,750":"$1,800–$3,000";
  const retainer=priority?2250:1800;
  const siteBase=String(env.SITE_URL||"https://ummehibatech.pages.dev");const paymentUrl=(siteBase.endsWith("/")?siteBase.slice(0,-1):siteBase)+"/api/payment/details?amount="+retainer;
  const prompt="Write a concise executive proposal email for Umme Hiba & Partners. The prospect domain is "+domain+". Their message is: "+text+". Include a practical scope breakdown for custom portal development, booking systems or priority engineering as applicable; discovery and confirmation milestones; deliverables; a realistic indicative timeline explicitly subject to discovery; review, QA and handover; standard delivery range $1,800–$3,000 USD or priority sprint range $2,250–$3,750 USD (choose the range based on whether priority/sprint was requested). Do not promise outcomes, invent a fixed delivery date, or imply work starts before written scope approval. Say the linked BSC USDT payment details are an indicative retainer starting amount only and payment should be made only after both parties approve the scope and retainer in writing. Return plain text only, no fabricated client details.";
  try{answer=await gemini(env,prompt)}catch{answer="Thank you for outlining your enterprise requirements. We can scope a bespoke solution with discovery, architecture, implementation, QA and handover. Indicative standard delivery is $1,800–$3,000 USD; priority sprint delivery is $2,250–$3,750 USD. Timeline and milestones depend on discovery and written scope approval. A member of our engineering team will confirm the deliverables and retainer before any payment is due."}
  subject="Executive engineering proposal for "+domain;
  answer+="\n\nIndicative BSC USDT retainer details (starting amount $"+retainer+"; please do not pay until the scope and retainer are confirmed in writing): "+paymentUrl;
  const hook=env.DISCORD_DEALS_URL;
  if(hook){
   try{
    const r=await fetch(hook,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({embeds:[{title:"🔥 HIGH-TICKET ENTERPRISE INQUIRY",description:"🔥 HIGH-TICKET ENTERPRISE INQUIRY from "+domain,color:15158332,fields:[{name:"Sender",value:sender,inline:true},{name:"Indicative scope",value:priority?"Priority sprint · $2,250–$3,750":"Standard delivery · $1,800–$3,000",inline:true},{name:"Message excerpt",value:text.slice(0,900),inline:false}],timestamp:new Date().toISOString()}],allowed_mentions:{parse:[]}})});
    if(!r.ok)throw Error("Discord deals alert failed: "+r.status);
   }catch(error){if(env.DISCORD_ERROR_URL)await fetch(env.DISCORD_ERROR_URL,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({content:"Enterprise alert delivery failed: "+String(error.message||error).slice(0,500),allowed_mentions:{parse:[]}})}).catch(()=>{});}
  }
 }else{
  subject="Re: your Umme Hiba website audit";
  try{answer=await gemini(env,"You are the polite customer support representative for Umme Hiba & Partners, senior systems and web performance engineering in London. Answer honestly and briefly. Explain website speed fixes are scoped after review and never guarantee a score. The standard diagnostic package is $199 USDT on BSC BEP-20. Payment details: "+(env.SITE_URL||"https://ummehibatech.pages.dev")+"/api/payment/details. Do not claim payment received. Do not add a signature. Customer message: "+text)}catch{answer="Thank you for your message. We have received your enquiry and a member of the engineering team will follow up shortly."}
 }
 const signed=answer+"\n\nBest regards,\nTechnical Audit Team | Umme Hiba & Partners\n71-75 Shelton Street, Covent Garden, London, WC2H 9JQ, United Kingdom";
 try{await send(env,sender,subject,signed)}catch(error){await env.DB.prepare("DELETE FROM inbound_messages WHERE message_id=?").bind(String(id)).run();throw error}
 return json({status:"replied",type:highTicket?"enterprise_proposal":"support"});
}
