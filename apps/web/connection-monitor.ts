type Connection={status?:string;pairing?:boolean};
type Snapshot=Connection&{connections?:Connection[]};
export function connectionInterval(snapshot:Snapshot|null,failures=0,consentPending=false){
 if(failures>0)return Math.min(60000,2000*2**Math.min(failures-1,5));
 const list=snapshot?.connections??(snapshot?[snapshot]:[]);
 if(consentPending||list.some(c=>c.status==="WAITING"||c.status==="RECONNECTING"&&c.pairing))return 1800;
 if(list.some(c=>c.status==="RECONNECTING"))return 5000;
 return 60000;
}
export function qrNeedsDownload(current:string|null,connection:{id:string;qrRevision?:string|null}){
 return !connection.qrRevision||current!==connection.id+":"+connection.qrRevision;
}
// Only one status request in flight. Actions can request a trailing refresh
// even when a previous response has been fenced by a newer command.
export function createConnectionMonitor(refresh:()=>Promise<number>,canRun:()=>boolean){
 let timer:ReturnType<typeof setTimeout>|undefined,stopped=false,running=false,queued=false,lastStart=-Infinity;
 const pause=()=>{clearTimeout(timer);timer=undefined;};
 async function wake(force=false){
  if(stopped||!canRun())return;
  if(running){queued||=force;return;}
  if(!force&&Date.now()-lastStart<1000){if(timer===undefined)timer=setTimeout(()=>{timer=undefined;void wake();},1000-(Date.now()-lastStart));return;}
  pause();running=true;lastStart=Date.now();let next=60000;
  try{next=await refresh();}catch{next=5000;}
  finally{
   running=false;
   if(!stopped&&canRun()){
    if(queued){queued=false;void wake(true);}
    else timer=setTimeout(()=>{timer=undefined;void wake();},next);
   }else queued=false;
  }
 }
 return {wake,pause,stop(){stopped=true;pause();}};
}
