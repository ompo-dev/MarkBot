type Row=Record<string,any>;
type Params={get:(key:string)=>string|null}|Record<string,unknown>;
function param(q:Params,k:string){const v=typeof q.get==="function"?q.get(k):(q as Record<string,unknown>)[k];return typeof v==="string"?v:"";}
const dateFormatter=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"});
const collator=new Intl.Collator("pt-BR");
function options(q:Params){
 const requested=Number(param(q,"limit")||50);
 return {limit:Number.isInteger(requested)?Math.max(1,Math.min(5000,requested)):50,search:param(q,"search").slice(0,200).toLocaleLowerCase("pt-BR"),sort:param(q,"sort"),filter:param(q,"filter")};
}
export function adminDashboardPage<T extends {groups:Row[]}>(data:T,q:Params){
 const o=options(q),pendingSeries=new Map<string,number>(),scheduledSeries=new Map<string,number>(),dates=new Map<string,string>();
 let earned=0,scheduled=0,pending=0,published=0,members=0,groupsWithPending=0;
 function add(series:Map<string,number>,p:Row){
  const at=String(p.slot_at);let day=dates.get(at);
  if(!day){const time=Date.parse(at);if(!Number.isFinite(time))return;day=dateFormatter.format(time);dates.set(at,day);}
  series.set(day,(series.get(day)??0)+Number(p.admin_cents??0));
 }
 const rows=data.groups.map(g=>{
  const offers=g.pendingProposals??[],past=g.pastProposals??[];
  earned+=Number(g.earnedCents??0);scheduled+=Number(g.scheduledCents??0);pending+=offers.length;members+=Number(g.members??0);if(offers.length)groupsWithPending++;
  for(const p of offers)add(pendingSeries,p);
  for(const p of past){if(["PUBLISHED","SETTLED"].includes(p.status))published++;if(["BOOKED","DISPATCHING","ASSISTED_PENDING","PUBLISHED"].includes(p.status))add(scheduledSeries,p);}
  return {id:g.id,destinationId:g.destinationId??null,key:g.key??null,name:g.name,members:g.members,kind:g.kind,state:g.state,earnedCents:g.earnedCents,scheduledCents:g.scheduledCents,pendingCents:g.pendingCents,pendingCount:offers.length,pastCount:past.length,pendingProposals:[],pastProposals:[]};
 });
 const filtered=rows.filter(g=>String(g.name).toLocaleLowerCase("pt-BR").includes(o.search)&&(o.filter!=="pending"||g.pendingCount>0));
 filtered.sort((a,b)=>o.sort==="members"?b.members-a.members:o.sort==="name"?collator.compare(a.name,b.name):b.pendingCount-a.pendingCount||collator.compare(a.name,b.name));
 const points=(m:Map<string,number>)=>[...m].sort(([a],[b])=>a.localeCompare(b)).map(([day,cents])=>({day,cents}));
 return {...data,groups:filtered.slice(0,o.limit),page:{total:rows.length,filtered:filtered.length,more:filtered.length>o.limit},summary:{earned,scheduled,pending,published,members,groupsWithPending,pendingSeries:points(pendingSeries),scheduledSeries:points(scheduledSeries)}};
}
export function advertiserDashboardPage<T extends {campaigns:Row[]}>(data:T,q:Params){
 const o=options(q);
 const rows=data.campaigns.filter(c=>String(c.title).toLocaleLowerCase("pt-BR").includes(o.search)&&(!o.filter||o.filter==="all"||(o.filter==="published"?c.groupsPublished>0:o.filter==="active"?c.groupsActive>0:["DRAFT","PREVIEW_READY"].includes(c.status??c.state))));
 rows.sort((a,b)=>o.sort==="budget"?b.budget_cents-a.budget_cents:o.sort==="reach"?b.potentialReach-a.potentialReach:collator.compare(a.title,b.title));
 return {...data,page:{total:data.campaigns.length,filtered:rows.length,more:rows.length>o.limit},campaigns:rows.slice(0,o.limit).map(c=>({id:c.id,title:c.title,status:c.status??c.state,mode:c.mode,budget_cents:c.budget_cents,groupsTotal:c.groupsTotal,groupsPublished:c.groupsPublished,groupsActive:c.groupsActive,potentialReach:c.potentialReach}))};
}
