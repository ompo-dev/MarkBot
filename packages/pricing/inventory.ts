import {requireThat} from "../domain";
type Candidate={d:Record<string,any>;price:{gross:number}};
type State={cost:number;reach:number;prev?:State;index?:number};
// Bounded Pareto frontier for 0/1 group allocation, deterministic and integer-cent safe.
// Exact while the frontier fits the cap. When pruned, report approximation explicitly.
export function selectInventory<T extends Candidate>(input:T[],budget:number,desired:number,maximize:boolean,limit=4096){
  requireThat(Number.isSafeInteger(budget)&&budget>=0&&Number.isSafeInteger(desired)&&desired>=1&&Number.isInteger(limit)&&limit>=16,"INVALID_INVENTORY_INPUT");
  const candidates=[...input].sort((a,b)=>a.d.id.localeCompare(b.d.id));
  requireThat(new Set(candidates.map(x=>x.d.id)).size===candidates.length&&candidates.every(x=>typeof x.d.id==="string"&&Number.isSafeInteger(x.d.members)&&x.d.members>0&&Number.isSafeInteger(x.price.gross)&&x.price.gross>0),"INVALID_INVENTORY_CANDIDATES");
  let states:State[]=[{cost:0,reach:0}],optimal=true;
  let bestTarget:State|undefined;
  for(let index=0;index<candidates.length;index++){
    const c=candidates[index],added:State[]=[];
    for(const s of states){
      const cost=s.cost+c.price.gross,reach=s.reach+c.d.members;
      if(cost>budget)continue;
      const candidate={cost,reach,prev:s,index};
      if(!maximize&&reach>=desired){
        if(!bestTarget||cost<bestTarget.cost||cost===bestTarget.cost&&reach>bestTarget.reach)bestTarget=candidate;
        continue;
      }
      added.push(candidate);
    }
    // Both frontiers are already ordered by increasing cost and reach.
    // Merge instead of sorting thousands of states for every destination.
    const next:State[]=[];
    let i=0,j=0,high=-1;
    while(i<states.length||j<added.length){
      const a=states[i],b=added[j];
      const s=!b||(a&&(a.cost<b.cost||a.cost===b.cost&&a.reach>=b.reach))?states[i++]:added[j++];
      if(s.reach>high){high=s.reach;next.push(s);}
    }
    states=next;
    if(states.length>limit){
      optimal=false;
      const full=states;
      states=Array.from({length:limit},(_,i)=>full[Math.floor(i*(full.length-1)/(limit-1))]);
    }
  }
  const best=!maximize&&bestTarget?bestTarget:states[states.length-1];
  const selected:T[]=[];
  for(let s:State|undefined=best;s?.index!==undefined;s=s.prev)selected.push(candidates[s.index]);
  return {selected:selected.reverse(),cost:best.cost,coverage:best.reach,optimal};
}
