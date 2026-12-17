// MarkBot-owned identity and inbound routing rules; no transport dependency.
export function directAddress(value:unknown):string|null {
  if(typeof value!=="string")return null;
  const m=/^(\d+)(?::\d+)?@(s\.whatsapp\.net|lid)$/.exec(value);
  return m?`${m[1]}@${m[2]}`:null;
}
export function selfAddresses(...values:unknown[]):ReadonlySet<string>{
  return new Set(values.map(directAddress).filter((v):v is string=>v!==null));
}
export function isSelfAddress(aliases:ReadonlySet<string>,primary:unknown,alternate?:unknown):boolean{
  const p=directAddress(primary);if(!p)return false;
  if(aliases.has(p))return true;
  const a=directAddress(alternate);
  // A transport-provided PN/LID mapping is only valid across namespaces.
  return !!a&&p.split('@')[1]!==a.split('@')[1]&&aliases.has(a);
}
export function isFreshSelfMessage(input:{fromMe?:boolean|null;id?:string|null;remoteJid?:string|null;remoteJidAlt?:string|null;timestamp:unknown},aliases:ReadonlySet<string>,now:number,outgoing:ReadonlySet<string>):boolean{
  if(input.fromMe!==true||!input.id||outgoing.has(input.id)||!isSelfAddress(aliases,input.remoteJid,input.remoteJidAlt))return false;
  const timestamp=Number(input.timestamp)*1000;
  return Number.isFinite(timestamp)&&timestamp>0&&Math.abs(now-timestamp)<=120000;
}
// Offline recovery must never replay approval, payment or other action commands.
// Only a fresh explicit greeting can reopen the assistant from an append batch.
export function allowSelfUpsert(type:string,text:unknown,requestId?:unknown):boolean{
  if(requestId!=null)return false;
  return type==='notify'||type==='append'&&typeof text==='string'&&/^\s*markbot\s*[!?]?\s*$/i.test(text);
}
// Only new, inbound, one-to-one messages. Never process history, groups,
// broadcasts or messages sent by the connected account.
export function officialInboundPeer(input:{fromMe?:boolean|null;id?:string|null;remoteJid?:string|null;remoteJidAlt?:string|null;timestamp:unknown},aliases:ReadonlySet<string>,now:number,type:string,requestId?:unknown){
 if(type!=="notify"||requestId!=null||input.fromMe!==false||!input.id||isSelfAddress(aliases,input.remoteJid,input.remoteJidAlt))return null;
 const ts=Number(input.timestamp)*1000;
 if(!Number.isFinite(ts)||ts<=0||Math.abs(now-ts)>120000)return null;
 return directAddress(input.remoteJid);
}
