import {createButton,createInput} from "./ui-adapter";
const $ = (id) => document.getElementById(id);
let token = "",
  actor = null,
  busy = false;
async function api(path, method = "GET", body) {
  const r = await fetch(path, {
    method,
    headers: {
      ...(token ? {Authorization: "Bearer " + token} : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || r.status);
  return data;
}
function el(tag, text, cls) {
  const x = document.createElement(tag);
  if (text !== undefined) x.textContent = text;
  if (cls) x.className = cls;
  return x;
}
function setStatusPill(id,label,variant){const node=$(id);node.className="badge z-badge integration-status z-badge-variant-"+variant;node.replaceChildren(el("span",undefined,"integration-status-dot"),document.createTextNode(label))}
function selectView(view){for(const name of ["connections","operations","conversation"]){$("view-"+name).hidden=name!==view;const b=document.querySelector('[data-view="'+name+'"]');b.setAttribute("aria-current",name===view?"page":"false")}}
function setTheme(theme){document.documentElement.dataset.johnbotColorScheme=theme;$("theme-toggle").textContent=theme==="dark"?"Tema claro":"Tema escuro";try{localStorage.setItem("markbot-theme",theme)}catch{}}
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>selectView(b.dataset.view)));
let initialTheme="light";try{initialTheme=localStorage.getItem("markbot-theme")??(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")}catch{}
setTheme(initialTheme==="dark"?"dark":"light");
$("theme-toggle").onclick=()=>setTheme(document.documentElement.dataset.johnbotColorScheme==="dark"?"light":"dark");
function bubble(t, me = false) {
  $("messages").append(el("div", t, "bubble " + (me ? "me" : "bot")));
  $("messages").scrollTop = $("messages").scrollHeight;
}
async function send(message) {
  if (busy) return;
  busy = true;
  bubble(message, true);
  try {
    const r = await api("/v1/chat", "POST", { message });
    bubble(r.reply);
    await refresh();
  } catch (e) {
    bubble("Erro: " + e.message);
  } finally {
    busy = false;
  }
}
function btn(name, fn) {
  const {host,button:b}=createButton(name);
  b.addEventListener("click", async () => {
    b.disabled = true;
    try {
      await fn();
      await refresh();
    } catch (e) {
      bubble("Erro: " + e.message);
    } finally {
      b.disabled = false;
    }
  });
  return host;
}
function record(title, data, actions = []) {
  const box = el("div", undefined, "record");
  box.append(el("strong", title));
  const fields=el("dl",undefined,"record-fields");
  const moneyKeys=new Set(["earnedCents","availableCents","orçamento","recebe","amount"]);
  for(const [key,value] of Object.entries(data)){const label=el("dt",key.replace(/([a-z])([A-Z])/g,"$1 $2").replaceAll("_"," "));const formatted=moneyKeys.has(key)&&typeof value==="number"?new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(value/100):value==null?"—":typeof value==="object"?JSON.stringify(value,null,2):String(value);fields.append(label,el("dd",formatted))}
  box.append(fields);
  const a = el("div", undefined, "row-actions");
  actions.forEach((x) => a.append(x));
  box.append(a);
  $("records").append(box);
}
async function refresh() {
  if (!actor) return;
  $("records").replaceChildren();
  $("actions").replaceChildren();
  try {
    if (actor.role === "ADVERTISER") {
      const data = await api("/v1/campaigns");
      for (const c of data)
        record(
          c.title + " · " + c.status,
          { id: c.id, orçamento: c.budget_cents, status: c.status },
          [
            btn("Status", () => send("STATUS " + c.id)),
            btn("Cotação", () => send("COTAÇÃO " + c.id)),
          ],
        );
    } else if (actor.role === "ADMIN") {
      const [groups, offers, earnings] = await Promise.all([
        api("/v1/admin/destinations"),
        api("/v1/proposals"),
        api("/v1/admin/earnings"),
      ]);
      record("Saldo de teste", earnings);
      for (const g of groups)
        record(
          g.name + " · " + g.state,
          { id: g.id, iap: g.iap, participação: g.share_bps / 100 + "%" },
          [
            btn("Pausar", () =>
              api("/v1/admin/destinations/" + g.id + "/pause", "POST"),
            ),
            btn("Revogar", () =>
              api("/v1/admin/destinations/" + g.id + "/revoke", "POST"),
            ),
          ],
        );
      for (const p of offers)
        record(
          p.title + " · " + p.status,
          {
            id: p.id,
            grupo: p.destination_name,
            recebe: p.admin_cents,
            preview: p.preview,
          },
          p.status === "OFFERED"
            ? [
                btn("Ler propostas", () => send("3")),
                btn("Aprovar", () =>
                  api("/v1/proposals/" + p.id + "/approve", "POST"),
                ),
                btn("Recusar", () =>
                  api("/v1/proposals/" + p.id + "/reject", "POST"),
                ),
              ]
            : [],
        );
    } else {
      const d = await api("/v1/operator/overview");
      $("actions").append(
        btn("Executar worker", () => api("/v1/operator/tick", "POST")),
      );
      for (const g of d.destinations)
        record(
          "Destino · " + g.name + " · " + g.state,
          { id: g.id, mode: g.mode },
          g.state === "PENDING"
            ? [
                btn("Verificar (sandbox)", () =>
                  api("/v1/operator/destinations/" + g.id + "/verify", "POST"),
                ),
              ]
            : [],
        );
      for (const p of d.payments)
        record(
          "Pagamento · " + p.status,
          { id: p.id, amount: p.amount_cents, ref: p.provider_ref },
          p.status === "PENDING"
            ? [
                btn("Confirmar sandbox", () =>
                  api("/v1/operator/payments/confirm", "POST", {
                    providerRef: p.provider_ref,
                    amountCents: p.amount_cents,
                    eventId: crypto.randomUUID(),
                  }),
                ),
              ]
            : [],
        );
      for (const l of d.deliveries)
        record(
          "Entrega · " + l.status,
          { id: l.id, evidence: l.evidence },
          l.status === "EVIDENCE_REVIEW"
            ? [
                btn("Aprovar evidência", () =>
                  api("/v1/operator/deliveries/" + l.id + "/review", "POST", {
                    approved: true,
                  }),
                ),
                btn("Recusar", () =>
                  api("/v1/operator/deliveries/" + l.id + "/review", "POST", {
                    approved: false,
                  }),
                ),
              ]
            : [],
        );
    }
  } catch (e) {
    $("records").append(el("p", e.message, "error"));
  }
}
let localLogin = false, pairTimer, pairUrl, pairGeneration = 0;
function stopPairingView(){
  pairGeneration++;
  clearTimeout(pairTimer);
  if(pairUrl){URL.revokeObjectURL(pairUrl);pairUrl=undefined;}
}
async function enterWorkspace(){
  stopPairingView();
  actor = await api("/v1/me");
  $("login").hidden = true;
  $("workspace").hidden = false;
  $("token").value = "";
  $("role").textContent = actor.role;
  $("name").textContent = actor.name;
  $("logout").textContent = localLogin ? "Desconectar e sair" : "Sair";
  $("messages").replaceChildren();
  $("connector-panel").hidden = actor.role !== "ADMIN";
  document.querySelector('[data-view="connections"]').hidden=actor.role!=="ADMIN";
  selectView(actor.role==="ADMIN"?"connections":"operations");
  if(actor.role === "ADMIN"){void refreshConnector();if(localLogin)void loadConnectorGroups().catch(()=>{});}
  await send("MENU");
}
async function localRequest(path){
  const r=await fetch(path,{method:"POST",headers:{"X-MarkBot-Onboarding":"1"},cache:"no-store"});
  const d=await r.json();if(!r.ok)throw new Error(d.error||r.status);return d;
}
async function showPairStatus(generation){
  if(generation!==pairGeneration)return;
  try{
    const s=await api("/v1/connector/whatsapp");
    if(generation!==pairGeneration)return;
    if(s.status==="CONNECTED"){localLogin=true;await enterWorkspace();return;}
    if(s.status==="FAILED"||s.status==="DISCONNECTED"||s.status==="IDLE"){
      $("pair-status").textContent="Não foi possível vincular. Gere um novo QR Code.";
      $("login-qr").replaceChildren(el("p",s.error||"Sessão encerrada"));
      $("pair-retry").hidden=false;return;
    }
    if(s.qrAvailable){
      const r=await fetch("/v1/connector/whatsapp/qr",{cache:"no-store"});
      if(r.ok){
        const blob=await r.blob();if(generation!==pairGeneration)return;
        if(pairUrl)URL.revokeObjectURL(pairUrl);
        pairUrl=URL.createObjectURL(blob);
        const img=el("img");img.src=pairUrl;img.alt="QR Code para vincular o WhatsApp";img.width=280;img.height=280;
        $("login-qr").replaceChildren(img);
        $("pair-status").textContent="Aguardando leitura do QR Code";
      }
    }else{
      $("pair-status").textContent=s.status==="RECONNECTING"?"Reconectando...":"Aguardando QR Code...";
    }
    if(generation===pairGeneration)pairTimer=setTimeout(()=>showPairStatus(generation),1600);
  }catch(e){
    if(generation!==pairGeneration)return;
    $("pair-status").textContent="Falha na conexão: "+e.message;$("pair-retry").hidden=false;
  }
}
async function startPairingView(){
  stopPairingView();const generation=pairGeneration;
  token="";localLogin=false;
  $("pair-retry").hidden=true;
  $("login-qr").replaceChildren(el("span",undefined,"qr-spinner"),el("p","Gerando QR Code..."));
  $("pair-status").textContent="Conectando ao WhatsApp...";
  try{await localRequest("/v1/local/qr");if(generation===pairGeneration)await showPairStatus(generation);}
  catch(e){if(generation!==pairGeneration)return;$("login-qr").replaceChildren(el("p","QR Code indisponível"));$("pair-status").textContent=e.message==="LOCAL_QR_DISABLED"?"Use o acesso de desenvolvimento abaixo.":e.message;$("pair-retry").hidden=false;}
}
$("pair-retry").onclick=startPairingView;
$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  stopPairingView();
  localLogin=false;
  token = $("token").value.trim();
  try {
    await enterWorkspace();
  } catch (e) {
    $("login-error").textContent = e.message;
    token = "";
  }
});
$("logout").onclick = async () => {
  if(localLogin){
    try{await localRequest("/v1/local/logout");}catch(e){bubble("Erro ao desconectar: "+e.message);return;}
  }
  stopConnectorPolling();
  $("connector-panel").hidden = true;
  $("connector-qr").replaceChildren();
  $("connector-groups").replaceChildren();
 $("connector-consent").checked = false;
  $("connector-phone").value = "";
  token = "";
  actor = null;
  $("workspace").hidden = true;
  $("login").hidden = false;
  $("records").replaceChildren();
  $("messages").replaceChildren();
  void startPairingView();
};
$("chat-form").onsubmit = (e) => {
  e.preventDefault();
  const v = $("message").value.trim();
  if (v && !busy) {
    $("message").value = "";
    send(v);
  }
};
$("menu").onclick = () => send("MENU");
$("refresh").onclick = refresh;
let connectorTimer, qrUrl, connectorRequest=false;
function stopConnectorPolling(){clearTimeout(connectorTimer);if(qrUrl){URL.revokeObjectURL(qrUrl);qrUrl=undefined}}
function connectorButton(name,fn){const {host,button:b}=createButton(name);b.onclick=async()=>{b.disabled=true;try{await fn();await refreshConnector()}catch(e){$("connector-note").textContent=e.message}finally{b.disabled=false}};return host}
async function refreshConnector(){
 if(actor?.role!=="ADMIN"||connectorRequest)return;
 connectorRequest=true;clearTimeout(connectorTimer);const owner=actor.id;
 try{
 const s=await api("/v1/connector/whatsapp");
 if(actor?.id!==owner)return;
 setStatusPill("connector-status",({CONNECTED:"Conectado",WAITING:"Aguardando",RECONNECTING:"Reconectando",PAUSED:"Pausado",IDLE:"Desconectado",FAILED:"Falha",DISCONNECTED:"Desconectado"})[s.status]??s.status,s.status==="CONNECTED"?"success-light":s.status==="FAILED"?"warning-light":"secondary");
 $("connector-note").textContent=!s.enabled?"Laboratório desabilitado no servidor.":s.error??"Sessão de laboratório; nenhum anúncio real será publicado automaticamente.";
 const actions=$("connector-actions");actions.replaceChildren();
 const agree=()=>{if(!$("connector-consent").checked)throw new Error("Confirme que é titular da conta de teste.");return true};
 if(s.enabled&&!["WAITING","CONNECTED","RECONNECTING"].includes(s.status)){
 actions.append(connectorButton("Conectar por QR",()=>api("/v1/connector/whatsapp/link","POST",{consent:agree()})),connectorButton("Conectar por código",()=>{const phone=$("connector-phone").value.replace(/\D/g,"");if(!/^\d{8,15}$/.test(phone))throw new Error("Informe seu número com código do país e DDD.");return api("/v1/connector/whatsapp/link","POST",{consent:agree(),phone})}),connectorButton("Reconectar sessão",()=>api("/v1/connector/whatsapp/link","POST",{consent:agree(),resume:true})),connectorButton("Esquecer sessão",()=>api("/v1/connector/whatsapp/disconnect","POST")));
 }
 if(s.status==="WAITING")actions.append(connectorButton("Cancelar",()=>api("/v1/connector/whatsapp/cancel","POST")));
 if(s.status==="CONNECTED")actions.append(connectorButton("Listar grupos",loadConnectorGroups),connectorButton("Pausar",()=>api("/v1/connector/whatsapp/pause","POST")),connectorButton("Desconectar",()=>api("/v1/connector/whatsapp/disconnect","POST")));
 if(s.status==="RECONNECTING")actions.append(connectorButton("Desconectar",()=>api("/v1/connector/whatsapp/disconnect","POST")));
 const qrBox=$("connector-qr");
 if(s.status==="WAITING"&&s.qrAvailable){
 const r=await fetch("/v1/connector/whatsapp/qr",{headers:token?{Authorization:"Bearer "+token}:{},cache:"no-store"});
 if(r.ok&&actor?.id===owner){if(qrUrl)URL.revokeObjectURL(qrUrl);qrUrl=URL.createObjectURL(await r.blob());const img=el("img");img.src=qrUrl;img.alt="QR de vinculação do WhatsApp";img.width=280;img.height=280;qrBox.replaceChildren(el("p","WhatsApp → Dispositivos conectados → Conectar dispositivo"),img)}
 }else{if(qrUrl){URL.revokeObjectURL(qrUrl);qrUrl=undefined}qrBox.replaceChildren();if(s.code)qrBox.append(el("strong",s.code))}
 if(s.status!=="CONNECTED")$("connector-groups").replaceChildren();
 $("connector-self").hidden=s.status!=="CONNECTED";
 if(s.status==="CONNECTED")await refreshSelf();
 }catch(e){if(actor?.id===owner)$("connector-note").textContent=e.message}finally{connectorRequest=false;if(actor?.id===owner)connectorTimer=setTimeout(refreshConnector,1800)}
}
let selfEnabled=false;
async function refreshSelf(){
 const s=await api("/v1/connector/whatsapp/self");
 selfEnabled=s.enabled;
 setStatusPill("self-status",s.enabled?"Ativado":"Desativado",s.enabled?"success-light":"secondary");
 $("self-toggle").textContent=s.enabled?"Desativar aprovações":"Ativar aprovações";
 $("self-test").hidden=!s.enabled;
 $("self-rich").hidden=!s.enabled;
 $("self-native-buttons").checked=s.nativeButtons;
 if(s.connected){const stats=await api("/v1/connector/whatsapp/self/metrics");$("self-metrics").textContent="Propostas aceitas pelo transporte: "+stats.accepted+" · confirmação do servidor: "+stats.serverAck+" · entregas reportadas: "+stats.deviceDelivered+" · leitura reportada: "+stats.readReported+" · incertas: "+stats.uncertain;}
}
$("self-toggle").onclick=async()=>{
 try{await api("/v1/connector/whatsapp/self/consent","POST",{enabled:!selfEnabled});await refreshSelf();$("self-note").textContent=selfEnabled?"Propostas de teste chegarão na conversa Você mesmo.":"Canal de aprovações desativado."}catch(e){$("self-note").textContent=e.message}
};
$("self-test").onclick=async()=>{
 $("self-test").disabled=true;
 try{await api("/v1/connector/whatsapp/self/test","POST");$("self-note").textContent="Mensagem enviada. Abra a conversa Você mesmo no WhatsApp."}catch(e){$("self-note").textContent=e.message}finally{$("self-test").disabled=false}
};
for(const [label,format] of [["Botões","BUTTONS"],["Lista","LIST"],["Link com botão","CTA"],["Carrossel","CAROUSEL"]]){
 const {host,button:b}=createButton("Testar "+label);b.onclick=async()=>{b.disabled=true;const variant=$("self-rich-variant").value;try{await api("/v1/connector/whatsapp/self/rich-test","POST",{format,variant});$("self-note").textContent="Teste "+label+" · "+variant+" encaminhado. Confira a exibição e a ação no celular."}catch(e){$("self-note").textContent="Teste não confirmado: "+e.message}finally{b.disabled=false}};$("self-rich-actions").append(host);
}
$("self-native-buttons").onchange=async()=>{try{await api("/v1/connector/whatsapp/self/native-consent","POST",{enabled:$("self-native-buttons").checked});await refreshSelf();}catch(e){$("self-note").textContent=e.message;await refreshSelf()}};
async function loadConnectorGroups(){
 const owner=actor?.id,groups=await api("/v1/connector/whatsapp/groups");if(actor?.id!==owner)return;const container=$("connector-groups");container.replaceChildren(el("h3","Destinos administrados"));
 const kindLabels={GROUP:"Grupo",COMMUNITY:"Comunidade",COMMUNITY_SUBGROUP:"Subgrupo",COMMUNITY_ANNOUNCEMENTS:"Avisos da comunidade",CHANNEL:"Canal"};
 const render=g=>{const row=el("div",undefined,"record");row.append(el("strong",g.name),el("p",(kindLabels[g.kind]??"Grupo")+" · "+g.members+" participantes potenciais"));
 if(g.kind==="COMMUNITY")row.append(el("small","Selecione um subgrupo ou grupo de avisos."));
 else {row.append(connectorButton(g.selected?"Remover seleção":"Selecionar",async()=>{await api("/v1/connector/whatsapp/groups/"+g.key,g.selected?"DELETE":"POST");await loadConnectorGroups()}));
 if(g.selected){row.append(connectorButton("Configurar inventário (teste)",()=>configureInventory(g,row)));const lab=el("details");lab.append(el("summary","Teste de publicação"));const label=el("label",undefined,"consent"),{host,input:check}=createInput("checkbox");label.append(host,el("span","Este é um destino de laboratório; tenho autorização para enviar uma mensagem de teste."));lab.append(label);let requestId;const sendButton=connectorButton("Enviar uma mensagem de teste",async()=>{if(!check.checked)throw new Error("Confirme a autorização dos participantes.");requestId??=crypto.randomUUID();const r=await api("/v1/connector/whatsapp/groups/"+g.key+"/test","POST",{requestId,consent:true});label.replaceChildren(el("span","Resultado: "+r.state+". Confira no WhatsApp; não é comprovação de leitura ou publicação."));sendButton.remove();});lab.append(sendButton);row.append(lab);}
 }container.append(row)};
 groups.forEach(render);
 const tests=await api("/v1/connector/whatsapp/lab-deliveries");if(actor?.id!==owner)return;if(tests.length){const box=el("details");box.append(el("summary","Histórico de testes de publicação"));for(const t of tests)box.append(el("p",new Date(t.created_at).toLocaleString("pt-BR")+" · "+t.state+" · confirmação técnica: "+(t.transport_status??"pendente")));container.append(box)}
 if(!groups.length)container.append(el("p","Nenhum destino administrado encontrado."));
 const lookup=el("form",undefined,"channel-lookup");const {host:inputHost,input}=createInput();input.placeholder="Link ou código do canal que administra";input.required=true;const {host:submitHost,button:submit}=createButton("Buscar canal",true,"submit");lookup.append(inputHost,submitHost);lookup.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{const code=input.value.trim().replace(/^https:\/\/whatsapp\.com\/channel\//,"").replace(/\/$/,"");const g=await api("/v1/connector/whatsapp/channels/discover","POST",{invite:code});render(g);input.value="";}catch(e){$("connector-note").textContent=e.message}finally{submit.disabled=false}};container.append(lookup);
}
function configureInventory(g,row){
 if(row.querySelector("form"))return;
 const form=el("form",undefined,"inventory-form");
 const field=(label,type,value)=>{const l=el("label",label);const {host,input:x}=createInput(type);x.value=value??"";x.required=true;l.append(host);form.append(l);return x};
 const select=el("select");for(const cat of ["FOOD","RETAIL","EDUCATION","TECH","JOBS","SPORT","EVENTS","SERVICES","REAL_ESTATE","AUTO"]){const o=el("option",cat);o.value=cat;select.append(o)}const catLabel=el("label","Categoria aceita");catLabel.append(select);form.append(catLabel);
 const geo=field("Localização: continente/país/estado/cidade/bairro ou *","text","*");
 const days=field("Dias (0=domingo, 6=sábado)","text","1,2,3,4,5");
 const start=field("Hora inicial (Brasília)","number","9"),end=field("Hora final","number","18"),weekly=field("Limite semanal","number","3"),minimum=field("Repasse mínimo em R$","number","0");
 const {host:buttonHost,button}=createButton("Cadastrar espaço sandbox",false,"submit");form.append(buttonHost);form.onsubmit=async e=>{e.preventDefault();button.disabled=true;try{const parts=geo.value==="*"?[]:geo.value.split("/").map(x=>x.trim());if(parts.length>5)throw new Error("Geografia inválida");const loc=Object.fromEntries(["continent","country","state","city","neighborhood"].slice(0,parts.length).map((k,i)=>[k,parts[i]]));
 const r=await api("/v1/connector/whatsapp/groups/"+g.key+"/inventory","POST",{category:select.value,geo:loc,rules:{categories:[select.value],days:days.value.split(",").map(Number),startHour:Number(start.value),endHour:Number(end.value),weeklyLimit:Number(weekly.value),minPayoutCents:Math.round(Number(minimum.value)*100)}});form.replaceChildren(el("p","Inventário "+r.state+" · aguardando verificação sandbox do operador. Nenhum envio real."));await refresh()}catch(e){$("connector-note").textContent=e.message}finally{button.disabled=false}};row.append(form);
}
void startPairingView();
