import {createStore} from "zustand/vanilla";
import {useStore} from "zustand";
import {useEffect,useCallback} from "react";

export type Api=(path:string,method?:string,body?:unknown,requestKey?:string)=>Promise<any>;
type Entry={value:unknown;error:string;at:number;retainKey?:string;loading:boolean};
type State={entries:Record<string,Entry>;generation:number;connection:unknown;connectionError:string;authFailed:boolean};
const empty:Entry={value:null,error:"",at:0,loading:false};
const maxEntries=64;
const freshMs=3000;
export function createDataStore(api:Api){
 const store=createStore<State>(()=>({entries:{},generation:0,connection:null,connectionError:"",authFailed:false}));
 const pending=new Map<string,{generation:number;promise:Promise<void>}>();
 const put=(path:string,entry:Entry)=>store.setState(state=>{
  const entries={...state.entries,[path]:entry};
  const keys=Object.keys(entries);
  if(keys.length>maxEntries){const oldest=keys.filter(k=>k!==path&&!pending.has(k)).sort((a,b)=>entries[a].at-entries[b].at);for(const key of oldest.slice(0,keys.length-maxEntries))delete entries[key];}
  return {entries};
 });
 async function refresh(path:string,retainKey?:string,force=false){
  const state=store.getState(),generation=state.generation,previous=state.entries[path];
  const inFlight=pending.get(path);
  if(inFlight?.generation===generation)return inFlight.promise;
  if(!force&&previous?.value!=null&&Date.now()-previous.at<freshMs)return;
  put(path,{...(previous??empty),retainKey,loading:true,error:""});
  const task=(async()=>{
   try{
    const value=await api(path);
    if(store.getState().generation===generation){store.setState({authFailed:false});put(path,{value,error:"",at:Date.now(),retainKey,loading:false});}
   }catch(e){
    if(store.getState().generation!==generation)return;
    const message=e instanceof Error?e.message:String(e);
    const status=(e as {status?:number})?.status;
    if(status===401){if(!store.getState().authFailed)store.setState(s=>({entries:{},generation:s.generation+1,authFailed:true}));put(path,{...empty,error:message,retainKey});}
    else if(status===403)put(path,{...empty,error:message,retainKey});
    else put(path,{...previous??empty,error:message,retainKey,loading:false});
   }
  })();
  pending.set(path,{generation,promise:task});
  try{await task;}finally{if(pending.get(path)?.promise===task)pending.delete(path);}
 }
 const invalidate=(clear=false)=>store.setState(state=>({generation:state.generation+1,authFailed:false,entries:clear?{}:Object.fromEntries(Object.entries(state.entries).map(([path,e])=>[path,{...e,at:0,loading:false}]))}));
 type Account={id:string;status:string;saved?:boolean};
 const accounts=(snapshot:any):Account[]=>Array.isArray(snapshot?.connections)?snapshot.connections:[];
 const identities=(list:Account[])=>JSON.stringify(list.filter(c=>c.status==="CONNECTED"||c.saved||c.status==="PAUSED").map(c=>c.id).sort());
 const connected=(list:Account[])=>JSON.stringify(list.filter(c=>c.status==="CONNECTED").map(c=>c.id).sort());
 const connection=(value:unknown)=>{
  const old=accounts(store.getState().connection),next=accounts(value);
  if(identities(old)!==identities(next))invalidate(true);
  else if(connected(old)!==connected(next))invalidate();
  store.setState({connection:value,connectionError:""});
 };
 const mutate=async(path:string,method:string,body?:unknown,requestKey?:string)=>{try{const result=await api(path,method,body,requestKey);invalidate();return result;}catch(e){invalidate((e as {status?:number})?.status===401);throw e;}};
 return {store,refresh,mutate,invalidate,connection,connectionError:(message:string)=>store.setState({connectionError:message})};
}
export type DataStore=ReturnType<typeof createDataStore>;
const stores=new WeakMap<Api,DataStore>();
export function dataStore(api:Api){let store=stores.get(api);if(!store){store=createDataStore(api);stores.set(api,store);}return store;}
export function useConnection(api:Api){const data=dataStore(api);return useStore(data.store,s=>s.connection);}
export function useConnectionError(api:Api){return useStore(dataStore(api).store,s=>s.connectionError);}
export function useDashboardQuery<T>(api:Api,path:string|null,interval=12000,retainKey?:string){
 const data=dataStore(api);
 const generation=useStore(data.store,s=>s.generation);
 const entry=useStore(data.store,s=>path?s.entries[path]:undefined);
 const retained=useStore(data.store,s=>{
  if(!path||!retainKey||s.entries[path]?.value!=null)return undefined;
  let best:Entry|undefined;for(const e of Object.values(s.entries))if(e.retainKey===retainKey&&e.value!=null&&(!best||e.at>best.at))best=e;return best;
 });
 useEffect(()=>{
  if(!path)return;
  let active=true,timer:ReturnType<typeof setTimeout>|undefined;
  const poll=async(force=false)=>{
   if(!active)return;
   clearTimeout(timer);
   if(!document.hidden||force)await data.refresh(path,retainKey,force);
   if(active)timer=setTimeout(()=>void poll(),interval);
  };
  const onVisible=()=>{if(!document.hidden)void poll(true);};
  void poll();
  document.addEventListener("visibilitychange",onVisible);
  return()=>{active=false;clearTimeout(timer);document.removeEventListener("visibilitychange",onVisible);};
 },[data,path,interval,retainKey,generation]);
 const refresh=useCallback(()=>{if(path)void data.refresh(path,retainKey,true);},[data,path,retainKey]);
 return {value:(entry?.value??(entry?.error?null:retained?.value)??null) as T|null,error:entry?.error??"",refresh};
}
