import {requireThat} from "../domain";
type Candidate={d:Record<string,any>;price:{gross:number}};
type State={cost:number;reach:number;prev?:State;index?:number};
function maximizeFrontier<T extends Candidate>(candidates:T[],budget:number,limit:number){
  let states:State[]=[{cost:0,reach:0}],optimal=true;
  for(let index=0;index<candidates.length;index++){
    const c=candidates[index],added:State[]=[];
    for(const s of states){
      const cost=s.cost+c.price.gross;
      if(cost>budget)break;
      added.push({cost,reach:s.reach+c.d.members,prev:s,index});
    }
    const next:State[]=[];let i=0,j=0,high=-1;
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
  const best=states[states.length-1],selected:T[]=[];
  for(let s:State|undefined=best;s?.index!==undefined;s=s.prev)selected.push(candidates[s.index]);
  return {selected:selected.reverse(),cost:best.cost,coverage:best.reach,optimal};
}
// Bounded Pareto frontier for 0/1 group allocation, deterministic and integer-cent safe.
// Exact while the frontier fits the cap. When pruned, report approximation explicitly.
export function selectInventory<T extends Candidate>(input:T[],budget:number,desired:number,maximize:boolean,limit=4096){
  requireThat(Number.isSafeInteger(budget)&&budget>=0&&Number.isSafeInteger(desired)&&desired>=1&&Number.isInteger(limit)&&limit>=16,"INVALID_INVENTORY_INPUT");
  const candidates=[...input].sort((a,b)=>a.d.id.localeCompare(b.d.id));
  requireThat(new Set(candidates.map(x=>x.d.id)).size===candidates.length&&candidates.every(x=>typeof x.d.id==="string"&&Number.isSafeInteger(x.d.members)&&x.d.members>0&&Number.isSafeInteger(x.price.gross)&&x.price.gross>0),"INVALID_INVENTORY_CANDIDATES");
  const feasible=candidates.filter(c=>c.price.gross<=budget);
  const totalCost=feasible.reduce((n,c)=>n+c.price.gross,0),totalReach=feasible.reduce((n,c)=>n+c.d.members,0);
  requireThat(Number.isSafeInteger(totalCost)&&Number.isSafeInteger(totalReach),"INVALID_INVENTORY_TOTAL");
  if(totalCost<=budget&&(maximize||totalReach<=desired))return {selected:feasible,cost:totalCost,coverage:totalReach,optimal:true};
  // Homogeneous inventory admits an exact greedy solution.
  if(feasible.length&&(feasible.every(c=>c.price.gross===feasible[0].price.gross)||feasible.every(c=>c.d.members===feasible[0].d.members))){
    const sameCost=feasible.every(c=>c.price.gross===feasible[0].price.gross);
    const ranked=[...feasible].sort((a,b)=>sameCost?b.d.members-a.d.members||a.d.id.localeCompare(b.d.id):a.price.gross-b.price.gross||a.d.id.localeCompare(b.d.id));
    const selected:T[]=[];let cost=0,coverage=0;
    for(const c of ranked){if(cost+c.price.gross>budget)break;selected.push(c);cost+=c.price.gross;coverage+=c.d.members;if(!maximize&&coverage>=desired)break;}
    return {selected,cost,coverage,optimal:true};
  }
  if(maximize)return maximizeFrontier(feasible,budget,limit);
  let states:State[]=[{cost:0,reach:0}],optimal=true;
  let bestTarget:State|undefined;
  // Only the minimum-cost target path uses target-cost pruning.
  for(let index=0;index<candidates.length;index++){
    const c=candidates[index],added:State[]=[];
    if(c.price.gross>budget)continue;
    const ceiling=bestTarget?Math.min(budget,bestTarget.cost):budget;
    for(const s of states){
      const cost=s.cost+c.price.gross,reach=s.reach+c.d.members;
      if(cost>ceiling)break;
      const candidate={cost,reach,prev:s,index};
      if(reach>=desired){
        if(!bestTarget||cost<bestTarget.cost||cost===bestTarget.cost&&reach>bestTarget.reach)bestTarget=candidate;
        continue;
      }
      added.push(candidate);
    }
    // Both frontiers are already ordered by increasing cost and reach.
    // Merge instead of sorting thousands of states for every destination.
    const next:State[]=[];
    let i=0,j=0,high=-1;
    const pruneAt=bestTarget?bestTarget.cost:Infinity;
    while(i<states.length||j<added.length){
      const a=states[i],b=added[j];
      const s=!b||(a&&(a.cost<b.cost||a.cost===b.cost&&a.reach>=b.reach))?states[i++]:added[j++];
      // Once a target has been found, partial solutions with equal or higher
      // cost cannot improve it: all remaining destinations have positive cost.
      if(s.cost>=pruneAt)break;
      if(s.reach>high){high=s.reach;next.push(s);}
    }
    states=next;
    if(states.length>limit){
      optimal=false;
      const full=states;
      states=Array.from({length:limit},(_,i)=>full[Math.floor(i*(full.length-1)/(limit-1))]);
    }
  }
  const best=bestTarget??states[states.length-1];
  const selected:T[]=[];
  for(let s:State|undefined=best;s?.index!==undefined;s=s.prev)selected.push(candidates[s.index]);
  return {selected:selected.reverse(),cost:best.cost,coverage:best.reach,optimal};
}
