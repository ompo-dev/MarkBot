import React,{useState,useEffect,useCallback,useRef} from "react";
import {createRoot} from "react-dom/client";
import {TextProvider} from "./johnbot/src/components/atoms/text";
import {loadLocale} from "./johnbot/src/i18n/lazy-catalogs";
import {SettingsPageFrame,SettingsDialogShell,WhatsAppIntegrationPanel} from "./johnbot-screens";
import {Button,Text,Alert,AlertContent,AlertTitle,AlertDescription,Spinner,Input} from "./johnbot-ui-exports";
import {MarketplaceDashboard} from './marketplace-dashboard';

const wa="/v1/connector/whatsapp";
type Api=(path:string,method?:string,body?:unknown)=>Promise<any>;
const failure=(e:unknown)=>e instanceof Error?e.message:String(e);
const errorBox=(message:string)=>message?<Alert tone="danger" role="alert"><AlertContent><AlertTitle>Não foi possível concluir</AlertTitle><AlertDescription>{message}</AlertDescription></AlertContent></Alert>:null;

function WhatsApp({api,readOnly=false,preview=false,access}:{api:Api;readOnly?:boolean;preview?:boolean;access?:React.ReactNode}){
 const [metricsTarget,setMetricsTarget]=useState<HTMLDivElement|null>(null);
 const [s,setState]=useState<any>(preview?{enabled:false,connections:[]}:null),[pendingId,setPendingId]=useState<string|null>(null),[readError,setReadError]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const [qr,setQr]=useState<string|null>(null),qrRef=useRef<string|null>(null),running=useRef(false),mounted=useRef(true),action=useRef(false),generation=useRef(0),pendingRef=useRef<string|null>(null);
 const selectPending=(id:string|null)=>{pendingRef.current=id;setPendingId(id)};
 const refresh=useCallback(async()=>{
  if(preview||running.current)return;running.current=true;const version=generation.current;
  const current=()=>mounted.current&&version===generation.current;
  try{const v=await api(wa);if(!current())return;setState(v);setReadError("");
   const list:any[]=Array.isArray(v.connections)?v.connections:[v];
   const target=pendingRef.current;
   const active=target?list.find(c=>c.id===target):list.find(c=>c.status==="WAITING"||(c.status==="RECONNECTING"&&c.pairing));
   if(active?.status==="WAITING"&&active.qrAvailable){const r=await fetch(wa+"/qr?connectionId="+encodeURIComponent(active.id),{cache:"no-store",signal:AbortSignal.timeout(10000)});if(r.ok){const blob=await r.blob();if(current()){const next=URL.createObjectURL(blob);if(qrRef.current)URL.revokeObjectURL(qrRef.current);qrRef.current=next;setQr(next);}}}
   else if(qrRef.current){URL.revokeObjectURL(qrRef.current);qrRef.current=null;setQr(null);}
   // The pairing confirmation includes consent to use the private self-chat.
   const consentId=sessionStorage.getItem("markbot-pair-consent");
   if(!readOnly&&current()&&!action.current&&consentId&&list.some(c=>c.id===consentId&&c.status==="CONNECTED")){
    try{await api(wa+"/self/consent","POST",{enabled:true,connectionId:consentId});if(sessionStorage.getItem("markbot-pair-consent")===consentId)sessionStorage.removeItem("markbot-pair-consent");if(current())setError("");}catch(e){if(current())setError(failure(e));}
   }
  }catch(e){if(current())setReadError(failure(e));}finally{running.current=false;}
 },[api,readOnly,preview]);
 useEffect(()=>{mounted.current=true;const poll=()=>{if(!document.hidden&&!action.current)void refresh()};poll();const timer=setInterval(poll,1800);document.addEventListener("visibilitychange",poll);return()=>{mounted.current=false;generation.current++;clearInterval(timer);document.removeEventListener("visibilitychange",poll);if(qrRef.current){URL.revokeObjectURL(qrRef.current);qrRef.current=null;}};},[refresh]);
 async function run(fn:()=>Promise<unknown>){if(action.current||readOnly)return;action.current=true;generation.current++;setBusy(true);setError("");try{await fn();}catch(e){if(mounted.current)setError(failure(e));}finally{action.current=false;if(mounted.current){setBusy(false);void refresh();}}}
 if(!s)return <div className="markbot-loading">{readError?<>{errorBox(readError)}<Button onClick={()=>void refresh()}>Tentar novamente</Button></>:<Spinner label="Carregando" size="lg"/>}</div>;
 const list:any[]=Array.isArray(s.connections)?s.connections:[s];
 const linkedList=list.filter(c=>c.status==="CONNECTED"||(!c.pairing&&c.status!=="WAITING"&&c.status!=="FAILED"&&(c.saved||["PAUSED","RECONNECTING"].includes(c.status))));
 const connections=linkedList.map(c=>({workspaceId:c.id??"local",workspaceName:[c.accountName||"WhatsApp",c.maskedNumber?"("+c.maskedNumber+")":""].filter(Boolean).join(" "),state:c.status==="CONNECTED"?"connected":c.status==="PAUSED"?"paused":c.status==="RECONNECTING"?"reconnecting":"error"}));
 const anyConnected=linkedList.some(c=>c.status==="CONNECTED"),anyConnecting=list.some(c=>c.status==="RECONNECTING"||c.status==="WAITING"),attention=linkedList.filter(c=>!["CONNECTED","RECONNECTING","PAUSED"].includes(c.status)).length;
 const state={status:anyConnected?"connected":anyConnecting?"connecting":linkedList.length||readError?"attention":"idle",label:anyConnected?"connector.whatsapp.statusConnected":anyConnecting?"markbot.waiting":linkedList.length?"markbot.reconnect":"marketplace.app.notConnected",attention};
 const pending=pendingId?list.find(c=>c.id===pendingId):list.find(c=>c.status==="WAITING"||c.status==="FAILED"||(c.status==="RECONNECTING"&&c.pairing));
 const link={status:pending?.status==="CONNECTED"?"linked":pending?.status==="WAITING"||(pending?.status==="RECONNECTING"&&pending.pairing)?"waiting":pending?.status==="FAILED"?"failed":"idle",qr,code:pending?.code??null,workspaceId:pending?.status==="CONNECTED"?pending.id:null,error:pending?.status==="FAILED"?"unavailable":null};

 const connect=(resume:boolean,connectionId?:string)=>void run(()=>api(wa+"/link","POST",{consent:true,resume,...(connectionId?{connectionId}:{})}));
 const disconnect=(connectionId?:string)=>void run(async()=>{if(connectionId==="all"||sessionStorage.getItem("markbot-pair-consent")===connectionId)sessionStorage.removeItem("markbot-pair-consent");if(connectionId===pendingId||connectionId==="all")selectPending(null);await api(wa+"/disconnect","POST",connectionId?{connectionId}:{});});
 return <div className="mb-workspace-grid"><div className="mb-workspace-connection"><WhatsAppIntegrationPanel state={state} connections={connections} accounts={linkedList.map(c=>({workspaceId:c.id??"local",ownNumber:true}))} agents={[]} busy={busy||!s.enabled||readOnly} loadError={readError||null} onRetry={()=>void refresh()} link={link}
 onStartLink={(input:any)=>void run(async()=>{const created=await api(wa+"/link","POST",{consent:true,...(input.method==="code"?{phone:input.phoneNumber}:{})});if(!created?.id)throw Error("Resposta de pareamento sem identificador");selectPending(created.id);sessionStorage.setItem("markbot-pair-consent",created.id);})}
 onEndLink={()=>{const target=pending;selectPending(null);if(target&&(target.status==="WAITING"||target.status==="FAILED"||(target.status==="RECONNECTING"&&target.pairing)))void run(async()=>{if(sessionStorage.getItem("markbot-pair-consent")===target.id)sessionStorage.removeItem("markbot-pair-consent");await api(wa+"/cancel","POST",{connectionId:target.id});});}}
 onReconnect={(id:string)=>connect(true,id)} onSetEnabled={(id:string,enabled:boolean)=>enabled?connect(true,id):void run(()=>api(wa+"/pause","POST",{connectionId:id}))} onDisconnectNumber={(id:string)=>disconnect(id)} onDisconnectAll={()=>disconnect("all")} onAddOrchestrator={()=>{}}
 intro={<>{preview?<>{access}<Text tone="muted">Pareamento real disponível após autenticação e configuração do conector.</Text></>:readOnly&&<Text tone="muted">Visualização remota · somente leitura · atualização automática.</Text>}{errorBox(error)}{!preview&&!s.enabled&&!readError&&<Text tone="muted">Conexão indisponível no servidor.</Text>}</>}
 /><div className="mb-workspace-metrics" ref={setMetricsTarget}/></div><main className="mb-workspace-marketplace" aria-label="Marketplace de anúncios"><MarketplaceDashboard api={api} readOnly={readOnly} preview={preview} connections={linkedList} metricsTarget={metricsTarget}/></main></div>;
}
const cloud=document.querySelector('meta[name="markbot-cloud"]')?.getAttribute("content")==="true";
let cloudToken="";
async function api(path:string,method="GET",body?:unknown){const mutation=!['GET','HEAD'].includes(method);const headers={...(body===undefined?{}:{"Content-Type":"application/json"}),...(mutation?{"Idempotency-Key":crypto.randomUUID()}: {}),...(cloud&&cloudToken?{Authorization:"Bearer "+cloudToken}:{})};let r:Response;try{r=await fetch(path,{method,cache:"no-store",headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)})}catch{throw Error(mutation?"Resultado da operação não confirmado. Atualize antes de tentar novamente.":"Não foi possível consultar o servidor. Tente novamente.")}const data=await r.json().catch(()=>null);if(!r.ok||data===null)throw Error(data?.error??("Resposta indisponível ("+r.status+")"));return data;}
async function local(path:string){const r=await fetch(path,{method:"POST",headers:{"X-MarkBot-Onboarding":"1"},cache:"no-store"});const data=await r.json();if(!r.ok)throw Error(data.error??String(r.status));return data;}
const remote=!cloud&&!["localhost","127.0.0.1","[::1]"].includes(window.location.hostname);
const remoteApi:Api=(path,method="GET")=>{if(method!=="GET")return Promise.reject(Error("REMOTE_READ_ONLY"));if(path===wa)return api("/v1/remote/preview");if(['/v1/advertiser/overview','/v1/dashboard/capabilities','/v1/owner/overview'].includes(path)||path.startsWith('/v1/admin/overview?connectionId='))return api(path);return Promise.reject(Error("REMOTE_READ_ONLY"));};

function App(){
 const [mounts,setMounts]=useState<any>(undefined),[error,setError]=useState(""),[ready,setReady]=useState(false),[token,setToken]=useState(""),[signing,setSigning]=useState(false);
 async function prepare(){setError("");try{if(remote)await remoteApi(wa);else{if(!cloud)await local("/v1/local/session");const actor=await api("/v1/me");if(actor.role!=="ADMIN")throw Error("Sessão administrativa indisponível");}setReady(true);}catch(e){if(cloud)cloudToken="";setError(failure(e));}}
 useEffect(()=>{document.documentElement.dataset.johnbotColorScheme="dark";if(!cloud)void prepare();if(!remote)return;const initial=document.querySelector('meta[name="markbot-build"]')?.getAttribute('content');if(!initial)return;const timer=setInterval(async()=>{try{const r=await fetch('/build-version.json',{cache:'no-store'});if(r.ok&&(await r.json()).version!==initial)window.location.reload()}catch{}},3000);return()=>clearInterval(timer);},[]);
 const preview=cloud&&!ready;
 const access=preview?<details className="mb-cloud-access"><summary>Acessar dados reais</summary><form className="mb-section" onSubmit={async e=>{e.preventDefault();if(!/^[a-f0-9]{64}$/.test(token)||signing)return;setSigning(true);cloudToken=token;try{await prepare();}finally{setToken("");setSigning(false);}}}><Text tone="muted">Use sua credencial administrativa para conectar sua conta.</Text><label htmlFor="cloud-token">Credencial de acesso</label><Input id="cloud-token" type="password" autoComplete="off" value={token} onChange={e=>setToken(e.target.value)} required pattern="[a-f0-9]{64}"/><Button type="submit" disabled={signing||!/^[a-f0-9]{64}$/.test(token)}>{signing?"Conectando…":"Entrar"}</Button>{errorBox(error)}</form></details>:null;
 if(!cloud&&!ready)return <div className="markbot-loading">{error?<>{errorBox(error)}<Button onClick={()=>void prepare()}>Tentar novamente</Button></>:<Spinner size="lg" label="Carregando"/>}</div>;
 const activeApi=remote?remoteApi:api;
 return <div id="workspace" className="markbot-app-frame">
 <SettingsPageFrame heading={<h1 className="settings-page-title" tabIndex={-1}>MarkBot</h1>} sectionsHidden onMounts={setMounts} onEscape={()=>{}}/>
 <SettingsDialogShell open page={mounts} title="MarkBot" description="Conecte seu WhatsApp para acessar o MarkBot." contentKey="whatsapp" sidebar={null}><WhatsApp key={preview?"preview":"live"} api={activeApi} readOnly={remote||preview} preview={preview} access={access}/></SettingsDialogShell></div>;
}
export async function mountMarkBot(){await loadLocale("pt");const host=document.getElementById("markbot-root");if(!host)throw Error("Missing app mount");createRoot(host).render(<TextProvider locale="pt" formatLocale="pt-BR"><App/></TextProvider>);}
