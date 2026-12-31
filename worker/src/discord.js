export async function discord(env,key,payload){const url=env[key];if(!url)return;const r=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});if(!r.ok)throw Error("Discord webhook "+key+" returned "+r.status)}
export const discordText=content=>({content,allowed_mentions:{parse:[]}});
