import {readFile} from "node:fs/promises";
const files=process.argv.slice(2);
if(!files.length)throw Error("Provide the benchmark JSON file paths");
let failures=0;
for(const file of files){
 const data=JSON.parse(await readFile(file,"utf8"));
 for(const r of data.results??[]){
  const indices=Array.from({length:r.users/2},(_,i)=>i);
  const active=indices.filter(i=>i%13!==0);
  const rejected=active.filter(i=>Math.floor(i/7)%7===0);
  const revised=active.filter(i=>Math.floor(i/7)%7===1);
  const paid=active.filter(i=>Math.floor(i/7)%7!==0);
  const deliveries=paid.reduce((sum,i)=>sum+(i%11===0?2:1),0);
  const checks:Record<string,[unknown,unknown]>={
   "cohort":[r.cohort,active.length],
   "campaigns_created":[r.journeys.campaigns_created,indices.length],
   "groups_created":[r.journeys.groups_created,indices.length],
   "groups_verified":[r.journeys.groups_verified,indices.length],
   "groups_paused_or_revoked":[r.journeys.groups_paused_or_revoked,indices.length],
   "creatives_approved":[r.journeys.creatives_approved,active.length],
   "campaigns_cancelled":[r.journeys.campaigns_cancelled,indices.length-active.length],
   "rejected_reconciled":[r.journeys.rejected_reconciled,rejected.length],
   "changes_resubmitted":[r.journeys.changes_resubmitted,revised.length],
   "paid":[r.journeys.paid,paid.length],
   "published_campaigns":[r.journeys.published_campaigns,paid.length],
   "completed":[r.checks.completed,paid.length],
   "deliveries":[r.checks.deliveries,deliveries],
   "settled":[r.checks.settled,deliveries],
   "unexpected":[r.unexpected,0],
   "expected_duplicate_rejections":[r.expectedErrors,(r.journeys.reject??0)+(r.journeys["request-changes"]??0)+(r.journeys.approve??0)],
   "phase_rejections":[r.phases.reduce((sum:number,p:any)=>sum+p.rejected,0),0],
   "privacy_violation":[r.journeys.privacy_violation??0,0],
   "error_types":[Object.keys(data.errors??{}).length,0],
  };
  for(const k of ["invalid_money","unbalanced_ledger","duplicate_reservations","real_publications","queued_outbox","stuck_wait_admin","failed_jobs"])checks[k]=[r.checks[k],0];
  if("projection_mismatch" in r.checks)checks.projection_mismatch=[r.checks.projection_mismatch,0];
  const invalid=Object.entries(checks).filter(([,v])=>v[0]!==v[1]);
  failures+=invalid.length;
  console.log(JSON.stringify({file,users:r.users,assertions:Object.keys(checks).length,passed:invalid.length===0,invalid}));
 }
 if(!data.results?.length){failures++;console.error("NO_RESULTS",file);}
}
if(failures)process.exitCode=1;
