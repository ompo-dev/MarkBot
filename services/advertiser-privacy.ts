// Explicit public projections: never serialize allocation records or destination metadata.
type Row=Record<string,any>;
const published=new Set(["PUBLISHED","SETTLED"]);
const active=new Set(["OFFERED","HELD","BOOKED","DISPATCHING","ASSISTED_PENDING"]);
export function campaignPublic(c:Row){
 return {id:c.id,title:c.title,status:c.status,mode:c.mode,category:c.category,geo:c.geo,desired_audience:c.desired_audience,budget_cents:Number(c.budget_cents??0),scheduled_at:c.scheduled_at,schedule_preference:c.schedule_preference??null,created_at:c.created_at};
}
export function distributionPublic(rows:Row[]){
 const allocated=new Set(rows.map(r=>r.destination_id??r.id));
 const done=rows.filter(r=>published.has(r.status));
 return {groupsTotal:allocated.size,groupsPublished:new Set(done.map(r=>r.destination_id??r.id)).size,groupsActive:new Set(rows.filter(r=>active.has(r.status)).map(r=>r.destination_id??r.id)).size,publicationsTotal:rows.length,publicationsPublished:done.length,actualViews:null,clicks:null,conversions:null};
}
export function reportPublic(r:Row){
 const p=r.payment;
 return {campaign:campaignPublic(r.campaign),creative:r.creative??null,occurrences:(r.occurrences??[]).map((s:Row)=>({scheduledAt:s.scheduledAt,budgetCents:s.budgetCents,publications:s.publications})),spentCents:r.spentCents??null,...distributionPublic(r.placements),potentialAudience:r.potentialAudience,simulatedPublications:r.simulatedPublications,verifiedRealPublications:r.verifiedRealPublications,actualViews:r.actualViews??null,clicks:r.clicks??null,conversions:r.conversions??null,conversionValueCents:r.conversionValueCents??null,clickScope:r.clickScope??null,conversionScope:r.conversionScope??null,payment:p?{provider_ref:p.provider_ref,amount_cents:p.amount_cents,status:p.status,expires_at:p.expires_at,local_demo:p.local_demo,unused_refund_cents:p.unused_refund_cents}:null};
}
export function quotePublic(q:Row){
 return {hash:q.hash,priceCents:q.priceCents,potentialAudience:q.potentialAudience,expiresAt:q.expiresAt,groupsTotal:q.placements.length,mode:q.mode};
}
