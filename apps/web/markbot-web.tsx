import React,{useState,useEffect,useCallback,useRef} from "react";
import {createRoot} from "react-dom/client";
import {TextProvider} from "./johnbot/src/components/atoms/text";
import {loadLocale} from "./johnbot/src/i18n/lazy-catalogs";
import {SettingsPageFrame,SettingsDialogShell,WhatsAppIntegrationPanel} from "./johnbot-screens";
import {Button,Text,Alert,AlertContent,AlertTitle,AlertDescription,Spinner,Skeleton} from "./johnbot-ui-exports";
import {MarketplaceDashboard} from './marketplace-dashboard';
import {dataStore,useConnection,useConnectionError} from './data-store';
import {connectionInterval,createConnectionMonitor,qrNeedsDownload} from './connection-monitor';
import {homeLinks,homeIntro,legalLinks} from './seo/content';

const wa="/v1/connector/whatsapp";
type Api=(path:string,method?:string,body?:unknown)=>Promise<any>;
const failure=(e:unknown)=>e instanceof Error?e.message:String(e);
const errorBox=(message:string)=>message?<Alert tone="danger" role="alert"><AlertContent><AlertTitle>Não foi possível concluir</AlertTitle><AlertDescription>{message}</AlertDescription></AlertContent></Alert>:null;
function ConnectionSkeleton(){return <div className="mb-connection-skeleton" role="status" aria-label="Carregando conexão WhatsApp" aria-busy="true"><div className="mb-between" aria-hidden="true"><Skeleton className="mb-skeleton-logo"/><div className="mb-skeleton-copy"><Skeleton className="mb-skeleton-line"/><Skeleton className="mb-skeleton-line-short"/></div><Skeleton className="mb-skeleton-button"/></div><Skeleton className="mb-skeleton-account"/></div>}

function WhatsApp({api,readOnly=false}:{api:Api;readOnly?:boolean}){
 const [metricsTarget,setMetricsTarget]=useState<HTMLDivElement|null>(null);
 const store=dataStore(api),snapshot=useConnection(api) as any,readError=useConnectionError(api);
 const setState=store.connection,setReadError=store.connectionError;
 const [pendingId,setPendingId]=useState<string|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const s=snapshot??{enabled:false,connections:[]};
 const loading=snapshot===null&&!readError;
 const [qr,setQr]=useState<string|null>(null),qrRef=useRef<string|null>(null),qrVersion=useRef<string|null>(null),mounted=useRef(true),action=useRef(false),generation=useRef(0),pendingRef=useRef<string|null>(null),failures=useRef(0),monitor=useRef<ReturnType<typeof createConnectionMonitor>|null>(null);
 const selectPending=(id:string|null)=>{pendingRef.current=id;setPendingId(id)};
 const loadConnection=useCallback(async()=>{
  const version=generation.current;
  const current=()=>mounted.current&&version===generation.current;
  try{const v=await api(wa);if(!current())return 1800;if(v.reason==="PERSISTENT_CONNECTOR_REQUIRED")throw Error("Conector temporariamente indisponível. Tentando novamente…");setState(v);setReadError("");failures.current=0;
   const list:any[]=Array.isArray(v.connections)?v.connections:[v];
   const target=pendingRef.current;
   const active=target?list.find(c=>c.id===target):list.find(c=>c.status==="WAITING"||(c.status==="RECONNECTING"&&c.pairing));
   if(active?.status==="WAITING"&&active.qrAvailable){
    if(qrNeedsDownload(qrVersion.current,active)){
     if(qrRef.current){URL.revokeObjectURL(qrRef.current);qrRef.current=null;qrVersion.current=null;setQr(null);}
     const r=await fetch(wa+"/qr?connectionId="+encodeURIComponent(active.id),{cache:"no-store",signal:AbortSignal.timeout(10000)});
     if(r.ok){const blob=await r.blob();if(current()){const next=URL.createObjectURL(blob);qrRef.current=next;qrVersion.current=active.qrRevision?active.id+":"+active.qrRevision:null;setQr(next);}}
    }
   }else if(qrRef.current){URL.revokeObjectURL(qrRef.current);qrRef.current=null;qrVersion.current=null;setQr(null);}
   // The pairing confirmation includes consent to use the private self-chat.
   const consentId=sessionStorage.getItem("markbot-pair-consent");
   if(!readOnly&&current()&&!action.current&&consentId&&list.some(c=>c.id===consentId&&c.status==="CONNECTED")){
    try{await store.mutate(wa+"/self/consent","POST",{enabled:true,connectionId:consentId});if(sessionStorage.getItem("markbot-pair-consent")===consentId)sessionStorage.removeItem("markbot-pair-consent");if(current())setError("");}catch(e){if(current())setError(failure(e));}
   }
   return connectionInterval(v,0,!!sessionStorage.getItem("markbot-pair-consent")&&list.some(c=>c.id===consentId&&c.status==="CONNECTED"));
  }catch(e){if(current()){setReadError(failure(e));failures.current++;}return connectionInterval(null,Math.max(1,failures.current));}
 },[api,readOnly]);
 const refresh=()=>monitor.current?.wake(true);
 useEffect(()=>{
  mounted.current=true;
  const controller=createConnectionMonitor(loadConnection,()=>!document.hidden&&navigator.onLine&&!action.current);
  monitor.current=controller;
  const wake=()=>{if(document.hidden||!navigator.onLine)controller.pause();else void controller.wake();};
  wake();
  document.addEventListener("visibilitychange",wake);window.addEventListener("focus",wake);window.addEventListener("online",wake);window.addEventListener("offline",wake);
  return()=>{mounted.current=false;generation.current++;controller.stop();monitor.current=null;document.removeEventListener("visibilitychange",wake);window.removeEventListener("focus",wake);window.removeEventListener("online",wake);window.removeEventListener("offline",wake);if(qrRef.current){URL.revokeObjectURL(qrRef.current);qrRef.current=null;qrVersion.current=null;}};
 },[loadConnection]);
 async function run(fn:()=>Promise<unknown>){if(action.current||readOnly)return;action.current=true;monitor.current?.pause();generation.current++;setBusy(true);setError("");try{await fn();}catch(e){if(mounted.current)setError(failure(e));}finally{action.current=false;if(mounted.current){setBusy(false);void refresh();}}}
 const list:any[]=Array.isArray(s.connections)?s.connections:[s];
 const linkedList=list.filter(c=>c.status==="CONNECTED"||(!c.pairing&&c.status!=="WAITING"&&c.status!=="FAILED"&&(c.saved||["PAUSED","RECONNECTING"].includes(c.status))));
 const connections=linkedList.map(c=>({workspaceId:c.id??"local",workspaceName:[c.accountName||"WhatsApp",c.maskedNumber?"("+c.maskedNumber+")":""].filter(Boolean).join(" "),state:c.status==="CONNECTED"?"connected":c.status==="PAUSED"?"paused":c.status==="RECONNECTING"?"reconnecting":"error"}));
 const anyConnected=linkedList.some(c=>c.status==="CONNECTED"),anyConnecting=list.some(c=>c.status==="RECONNECTING"||c.status==="WAITING"),attention=linkedList.filter(c=>!["CONNECTED","RECONNECTING","PAUSED"].includes(c.status)).length;
 const state={status:anyConnected?"connected":anyConnecting?"connecting":linkedList.length||readError?"attention":"idle",label:anyConnected?"connector.whatsapp.statusConnected":anyConnecting?"markbot.waiting":linkedList.length?"markbot.reconnect":"marketplace.app.notConnected",attention};
 const pending=pendingId?list.find(c=>c.id===pendingId):list.find(c=>c.status==="WAITING"||c.status==="FAILED"||(c.status==="RECONNECTING"&&c.pairing));
 const link={status:pending?.status==="CONNECTED"?"linked":pending?.status==="WAITING"||(pending?.status==="RECONNECTING"&&pending.pairing)?"waiting":pending?.status==="FAILED"?"failed":"idle",qr,code:pending?.code??null,workspaceId:pending?.status==="CONNECTED"?pending.id:null,error:pending?.status==="FAILED"?"unavailable":null};

 const connect=(resume:boolean,connectionId?:string)=>void run(()=>store.mutate(wa+"/link","POST",{consent:true,resume,...(connectionId?{connectionId}:{})}));
 const disconnect=(connectionId?:string)=>void run(async()=>{if(connectionId==="all"||sessionStorage.getItem("markbot-pair-consent")===connectionId)sessionStorage.removeItem("markbot-pair-consent");if(connectionId===pendingId||connectionId==="all")selectPending(null);await store.mutate(wa+"/disconnect","POST",connectionId?{connectionId}:{});});
 return <div className="mb-workspace-grid"><div className="mb-workspace-connection">{loading?<ConnectionSkeleton/>:snapshot===null?<div className="mb-section">{errorBox(readError)}<Button onClick={()=>void refresh()}>Tentar novamente</Button></div>:<WhatsAppIntegrationPanel state={state} connections={connections} accounts={linkedList.map(c=>({workspaceId:c.id??"local",ownNumber:true}))} agents={[]} busy={busy||!s.enabled||readOnly} loadError={readError||null} onRetry={()=>void refresh()} link={link}
 onStartLink={(input:any)=>void run(async()=>{const created=await store.mutate(wa+"/link","POST",{consent:true,...(input.method==="code"?{phone:input.phoneNumber}:{})});if(!created?.id)throw Error("Resposta de pareamento sem identificador");selectPending(created.id);sessionStorage.setItem("markbot-pair-consent",created.id);})}
 onEndLink={()=>{const target=pending;selectPending(null);if(target&&(target.status==="WAITING"||target.status==="FAILED"||(target.status==="RECONNECTING"&&target.pairing)))void run(async()=>{if(sessionStorage.getItem("markbot-pair-consent")===target.id)sessionStorage.removeItem("markbot-pair-consent");await store.mutate(wa+"/cancel","POST",{connectionId:target.id});});}}
 onReconnect={(id:string)=>connect(true,id)} onSetEnabled={(id:string,enabled:boolean)=>enabled?connect(true,id):void run(()=>store.mutate(wa+"/pause","POST",{connectionId:id}))} onDisconnectNumber={(id:string)=>disconnect(id)} onDisconnectAll={()=>disconnect("all")} onAddOrchestrator={()=>{}}
 intro={<>{readOnly&&<Text tone="muted">Visualização remota · somente leitura · atualização automática.</Text>}{errorBox(error)}{!s.enabled&&!readError&&<Text tone="muted">{s.reason==="PERSISTENT_CONNECTOR_REQUIRED"?"O servidor ainda não possui um conector WhatsApp persistente. O QR Code ficará disponível quando o conector estiver ativo.":"Conexão indisponível no servidor."}</Text>}</>}
 />}<div className="mb-workspace-metrics" ref={setMetricsTarget}/></div><main className="mb-workspace-marketplace" aria-label="Marketplace de anúncios"><MarketplaceDashboard api={api} readOnly={readOnly} connections={linkedList} connectionLoading={snapshot===null} metricsTarget={metricsTarget}/></main><footer className="mb-public-intro">{cloud&&<><p>{homeIntro}</p><nav aria-label="Conheça o MarkBot">{homeLinks.map(link=><a key={link.href} href={link.href}>{link.label}</a>)}</nav></>}<nav aria-label="Termos e privacidade">{legalLinks.map(link=><a key={link.href} href={link.href}>{link.label}</a>)}</nav></footer></div>;
}
const cloud=document.querySelector('meta[name="markbot-cloud"]')?.getAttribute("content")==="true";
async function api(path:string,method="GET",body?:unknown,requestKey?:string){const mutation=!['GET','HEAD'].includes(method);const headers={...(body===undefined||body instanceof FormData?{}:{"Content-Type":"application/json"}),...(mutation?{"Idempotency-Key":requestKey??crypto.randomUUID()}: {})};let r:Response;try{r=await fetch(path,{method,cache:"no-store",headers,body:body instanceof FormData?body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)})}catch{throw Error(mutation?"Resultado da operação não confirmado. Atualize antes de tentar novamente.":"Não foi possível consultar o servidor. Tente novamente.")}const data=await r.json().catch(()=>null);if(!r.ok||data===null){throw Object.assign(Error(cloud&&r.status===401?"Sessão WhatsApp ainda não autenticada.":cloud&&r.status===503?"Serviço real temporariamente indisponível.":data?.error??("Resposta indisponível ("+r.status+")")),{status:r.status});}return data;}
async function local(path:string){const r=await fetch(path,{method:"POST",headers:{"X-MarkBot-Onboarding":"1"},cache:"no-store"});const data=await r.json();if(!r.ok)throw Error(data.error??String(r.status));return data;}
const remote=!cloud&&!["localhost","127.0.0.1","[::1]"].includes(window.location.hostname);
const remoteApi:Api=(path,method="GET")=>{if(method!=="GET")return Promise.reject(Error("REMOTE_READ_ONLY"));if(path===wa)return api("/v1/remote/preview");if(['/v1/advertiser/overview','/v1/dashboard/capabilities','/v1/owner/overview'].includes(path)||path.startsWith('/v1/admin/overview?connectionId='))return api(path);return Promise.reject(Error("REMOTE_READ_ONLY"));};

function App(){
 const [mounts,setMounts]=useState<any>(undefined),[error,setError]=useState(""),[ready,setReady]=useState(cloud);
 async function prepare(){setError("");try{if(remote)await remoteApi(wa);else{await local("/v1/local/session");const actor=await api("/v1/me");if(actor.role!=="ADMIN")throw Error("Sessão administrativa indisponível");}setReady(true);}catch(e){setError(failure(e));}}
 useEffect(()=>{document.documentElement.dataset.johnbotColorScheme="dark";if(!cloud)void prepare();if(!remote)return;const initial=document.querySelector('meta[name="markbot-build"]')?.getAttribute('content');if(!initial)return;const timer=setInterval(async()=>{try{const r=await fetch('/build-version.json',{cache:'no-store'});if(r.ok&&(await r.json()).version!==initial)window.location.reload()}catch{}},3000);return()=>clearInterval(timer);},[]);
 if(!cloud&&!ready)return <div className="markbot-loading">{error?<>{errorBox(error)}<Button onClick={()=>void prepare()}>Tentar novamente</Button></>:<Spinner size="lg" label="Carregando"/>}</div>;
 const activeApi=remote?remoteApi:api;
 return <div id="workspace" className="markbot-app-frame">
 <SettingsPageFrame heading={<h1 className="settings-page-title" tabIndex={-1}><img className="mb-brand-lockup" src="/markbot-logo.svg" alt="MarkBot" width={110} height={32}/></h1>} sectionsHidden onMounts={setMounts} onEscape={()=>{}}/>
 <SettingsDialogShell open page={mounts} title="MarkBot" description="Conecte seu WhatsApp para acessar o MarkBot." contentKey="whatsapp" sidebar={null}><WhatsApp api={activeApi} readOnly={remote}/></SettingsDialogShell></div>;
}
export async function mountMarkBot(){await loadLocale("pt");const host=document.getElementById("markbot-root");if(!host)throw Error("Missing app mount");createRoot(host).render(<TextProvider locale="pt" formatLocale="pt-BR"><App/></TextProvider>);}
