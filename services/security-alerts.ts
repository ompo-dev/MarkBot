type Counters={rateLimited:number;rejectedAuth:number;bodyRejected:number;crossOrigin:number;cooldownActivated:number;distributed?:{denied:number;unavailable:number}|null};
export class SecurityAlerts {
 private previous:Record<string,number>={};
 private started:number;
 private current:{at:number;windowMs:number;signals:string[]}={at:0,windowMs:0,signals:[]};
 constructor(private now=()=>Date.now()){this.started=now();}
 sample(c:Counters){
  const now=this.now(),elapsed=now-this.started;
  if(elapsed<60000)return this.current;
  const next={auth:c.rejectedAuth,limited:c.rateLimited+(c.distributed?.denied??0),invalid:c.bodyRejected+c.crossOrigin,dependency:c.distributed?.unavailable??0,cooldown:c.cooldownActivated};
  const perMinute=(k:keyof typeof next)=>Math.max(0,next[k]-(this.previous[k]??0))*60000/elapsed;
  const signals:string[]=[];
  if(perMinute("auth")>=30)signals.push("AUTH_FAILURE_SPIKE");
  if(perMinute("limited")>=100)signals.push("ADMISSION_PRESSURE");
  if(perMinute("invalid")>=20)signals.push("INVALID_INPUT_SPIKE");
  if(perMinute("cooldown")>=3)signals.push("AUTH_COOLDOWN_PRESSURE");
  if(perMinute("dependency")>0)signals.push("ADMISSION_DEPENDENCY_UNAVAILABLE");
  this.previous=next;this.started=now;
  return this.current={at:now,windowMs:elapsed,signals};
 }
}
