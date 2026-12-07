// Owner is an additional capability, not a replacement for marketplace roles.
export function isOwner(actor:{id:string;role:string},configuredId?:string):boolean{
 return !!configuredId&&actor.role==='ADMIN'&&actor.id===configuredId;
}
