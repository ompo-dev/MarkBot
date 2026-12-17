import React,{useCallback,useEffect,useRef,useState} from "react";
import {Plus,X,CheckCircle2,Copy} from "lucide-react";
import type {Geo} from "../../packages/domain";
import {brazilianStates} from "../../packages/domain/brazil";
import type {Municipality,PostalAddress} from "../../services/brazilian-locations";
import {formats,parseReais,type AdFormat} from "../../services/whatsapp-connector/ad-formats";
import {dataStore,useDashboardQuery,type Api} from "./data-store";
import {Button,Card,Heading,Text,Alert,AlertContent,AlertDescription} from "./johnbot-ui-exports";
import {WhatsAppAdPreview,type CreativePreview} from "./whatsapp-ad-preview";
import {SearchSelect} from "./johnbot/src/components/molecules/select";

const root="/v1/advertiser/web-campaigns";
const currency=new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"});
const money=(cents:number)=>currency.format(cents/100);
const locations="/v1/advertiser/locations";
const stateOptions=[{uf:"",name:"Todos os estados"},...brazilianStates];
const cloud=document.querySelector('meta[name="markbot-cloud"]')?.getAttribute("content")==="true";
const mediaFormats=["IMAGE","VIDEO","CAROUSEL"];
const mediaKind=(file:File)=>file.type.startsWith("video/")?"VIDEO" as const:"IMAGE" as const;
type CardInput={file:File|null;text:string;link:string;label:string};
const emptyCard=():CardInput=>({file:null,text:"",link:"",label:""});
type Saved={id:string;scheduledAt:string;preview:CreativePreview};
type PreviewStatus={whatsapp:string;status:string;revisionId:string;hash:string;payment?:{status:string;simulation:boolean}|null};
type Checkout={status:string;amountCents:number;expiresAt:string;code:string|null;qr:string|null;simulation:boolean};
type Price={centsPerThousand:number;estimatedCents:number};
type Estimate={key:string;price?:Price;error?:string};
type ActionOption={id:number;text:string};
type CampaignGeo=Pick<Geo,"state"|"city"|"neighborhood"|"street">;
const actionLimits={BUTTONS:{count:3,length:20,label:"Botão"},LIST:{count:10,length:24,label:"Item"}};
const formatOptions=formats.filter(format=>!cloud||!mediaFormats.includes(format.id));
const minimumNoticeMs=12*3600000;
const reachMessage="Informe uma meta entre 1 e 1.000.000 de pessoas.";
const messages:Record<string,string>={
  BOOKING_CUTOFF:"Escolha um horário com mais de 12 horas de antecedência.",
  INVALID_BRAZIL_STATE:"Selecione um estado brasileiro.",
  POSTAL_CODE_NOT_FOUND:"CEP não encontrado. Confira os 8 dígitos ou preencha o local manualmente.",
  SELF_CHAT_DISABLED:"Conecte seu WhatsApp e autorize o chat «Mensagem para você mesmo» para enviar a prévia.",
  INVALID_INPUT:"Confira os campos do anúncio, a programação e os links HTTPS.",
  INVALID_ACTIONS:"Informe opções diferentes para as respostas.",
  MEDIA_TYPE:"Use imagens JPG ou PNG e vídeos MP4.",
  MEDIA_SIZE:"Cada arquivo deve ter até 16 MB.",
  MEDIA_DUPLICADA:"Use um arquivo diferente em cada cartão.",
  COMMAND_IN_PROGRESS:"O anúncio está sendo salvo. Aguarde alguns segundos e tente novamente.",
  COMMAND_OUTCOME_UNCERTAIN:"Consulte Meus anúncios para confirmar se a campanha foi criada.",
  CONNECTOR_RESULT_UNCONFIRMED:"A resposta do conector demorou. Consulte Meus anúncios ou tente novamente com os mesmos dados.",
};
const errorText=(error:unknown)=>error instanceof Error?messages[error.message]??error.message:String(error);
function Field({label,optional,children}:{label:string;optional?:boolean;children:React.ReactElement<{id?:string}>|((labelId:string)=>React.ReactNode)}){
  const id=React.useId();
  const content=<>{label}{optional&&<span className="mb-compose-optional">Opcional</span>}</>;
  return <div className="mb-compose-field">{typeof children==="function"
    ?<><span id={id}>{content}</span>{children(id)}</>
    :<><label htmlFor={id}>{content}</label>{React.cloneElement(children,{id})}</>}</div>;
}
function ErrorMessage({message}:{message:string}){
  return message?<Alert tone="danger" role="alert"><AlertContent><AlertDescription>{message}</AlertDescription></AlertContent></Alert>:null;
}

function CampaignLocation({api,value,onChange,onLookup,busy}:{api:Api;value:CampaignGeo;onChange:(geo:CampaignGeo)=>void;onLookup:(pending:boolean)=>void;busy:boolean}){
  const [cep,setCep]=useState("");
  const [postal,setPostal]=useState<{cep:string;error?:string}|null>(null);
  const [cityDirectory,setCityDirectory]=useState<{state:string;cities:Municipality[];error?:boolean}|null>(null);
  const [retryCities,setRetryCities]=useState(0);
  const state=value.state??"";
  const cepDigits=cep.replace(/\D/g,"");
  const currentPostal=postal?.cep===cepDigits?postal:null;
  const directory=cityDirectory?.state===state?cityDirectory:null;
  const cityNames=directory?.cities.map(city=>city.name)??[];
  if(value.city&&!cityNames.includes(value.city))cityNames.unshift(value.city);
  const cityPlaceholder=!state?"Selecione um estado":!directory?"Carregando cidades…":directory.error&&!value.city?"Cidades indisponíveis":"Todas as cidades";

  useEffect(()=>{
    if(!state)return;
    let active=true;
    void api(locations+"/cities/"+encodeURIComponent(state)).then(
      (cities:Municipality[])=>{if(active)setCityDirectory({state,cities});},
      ()=>{if(active)setCityDirectory({state,cities:[],error:true});},
    );
    return ()=>{active=false;};
  },[api,state,retryCities]);

  useEffect(()=>{
    if(cepDigits.length!==8)return;
    let active=true;
    const timer=window.setTimeout(()=>{
      void api(locations+"/cep","POST",{cep:cepDigits}).then(
        (address:PostalAddress)=>{
          if(!active)return;
          onChange({state:address.state,city:address.city,neighborhood:address.neighborhood,street:address.street});
          setPostal({cep:cepDigits});
          onLookup(false);
        },
        error=>{
          if(!active)return;
          setPostal({cep:cepDigits,error:messages[error?.message]??"Não foi possível consultar o CEP. Você pode preencher o local manualmente."});
          onLookup(false);
        },
      );
    },350);
    return ()=>{active=false;window.clearTimeout(timer);};
  },[api,cepDigits,onChange,onLookup]);

  function editCep(input:string){
    const digits=input.replace(/\D/g,"").slice(0,8);
    if(digits!==cepDigits){
      setPostal(null);
      onLookup(digits.length===8);
    }
    setCep(digits.length>5?digits.slice(0,5)+"-"+digits.slice(5):digits);
  }
  function selectState(uf:string){
    if(uf===state)return;
    editCep("");
    setCityDirectory(null);
    onChange({state:uf||undefined});
  }
  function selectCity(city:string){
    if(city===(value.city??""))return;
    editCep("");
    onChange({state,city:city||undefined});
  }
  function editAddress(key:"neighborhood"|"street",text:string){
    if(cepDigits.length===8&&!currentPostal)editCep("");
    onChange({...value,[key]:text});
  }
  const cities=["",...cityNames];
  return <>
    <Text as="p" tone="muted" variant="caption">Brasil incluído no preço-base.</Text>
    <div className="mb-compose-fields">
      <Field label="CEP" optional><input inputMode="numeric" autoComplete="off" maxLength={9} placeholder="00000-000" value={cep} onChange={e=>editCep(e.target.value)}/></Field>
      <Field label="Estado" optional>{labelId=><SearchSelect aria-labelledby={labelId} options={stateOptions}
        value={stateOptions.find(option=>option.uf===state)??null} disabled={busy}
        label={option=>option.uf?option.name+" ("+option.uf+")":option.name}
        optionValue={option=>option.uf||"all"} onChange={option=>selectState(option.uf)}/>}</Field>
      <Field label="Cidade" optional>{labelId=><SearchSelect aria-labelledby={labelId} options={cities}
        value={value.city??""} disabled={busy||!state||!directory||cityNames.length===0}
        label={city=>city||cityPlaceholder}
        optionValue={city=>city||"all"} onChange={selectCity}/>}</Field>
    </div>
    {cepDigits.length===8&&<Text as="p" tone={currentPostal?.error?"danger":"muted"} variant="caption" role="status">
      {currentPostal?.error??(currentPostal?"Endereço preenchido pelo CEP.":"Consultando CEP…")}
    </Text>}
    {directory?.error&&<div className="mb-between mb-wrap">
      <Text as="p" tone="muted" variant="caption">Não foi possível carregar as cidades.</Text>
      <Button type="button" size="sm" variant="outline" onClick={()=>{setCityDirectory(null);setRetryCities(n=>n+1);}}>Tentar novamente</Button>
    </div>}
    <div className="mb-compose-fields">
      <Field label="Bairro" optional><input maxLength={80} value={value.neighborhood??""} onChange={e=>editAddress("neighborhood",e.target.value)}/></Field>
      <Field label="Rua" optional><input maxLength={150} value={value.street??""} onChange={e=>editAddress("street",e.target.value)}/></Field>
    </div>
  </>;
}

export function WebCampaignStatus({api,id,initial=false,onApproved}:{api:Api;id:string;initial?:boolean;onApproved?:()=>void}){
  const path=root+"/"+encodeURIComponent(id);
  const {value,error,refresh}=useDashboardQuery<PreviewStatus>(api,path,6000);
  const [approved,setApproved]=useState(false),[busy,setBusy]=useState(false),[failure,setFailure]=useState("");
  const [checkout,setCheckout]=useState<Checkout|null>(null),[copied,setCopied]=useState(false),[paid,setPaid]=useState(false),[loadingPayment,setLoadingPayment]=useState(false);
  const key=useRef<string|null>(null);
  const payKey=useRef<string|null>(null),checkoutStarted=useRef(false),payLock=useRef(false);
  const paymentStatus=paid?"PAID":value?.payment?.status??checkout?.status;
  const ready=approved||!!value&&(["CREATIVE_APPROVED","NO_INVENTORY","WAIT_PAYMENT"].includes(value.status)||!!value.payment);
  const delivery=value?.whatsapp??(initial?"PENDING":null);
  const labels:Record<string,string>={
    PENDING:"A prévia está na fila do WhatsApp.",
    SENT:"Prévia enviada ao seu chat «Mensagem para você mesmo».",
    UNCERTAIN:"O WhatsApp não confirmou o envio da prévia. Confira seu chat.",
    EXPIRED:"O prazo para enviar a prévia terminou.",
    CONSENT_REQUIRED:"Autorize o chat com o número vinculado à campanha para receber a prévia.",
    BOT:"Campanha criada pelo WhatsApp.",
  };
  const loadCheckout=useCallback(async()=>{
    if(checkoutStarted.current)return;
    checkoutStarted.current=true;setLoadingPayment(true);setFailure("");
    try{setCheckout(await dataStore(api).mutate(path+"/checkout","POST",{},crypto.randomUUID()));}
    catch(e){setFailure(errorText(e));}finally{setLoadingPayment(false);}
  },[api,path]);
  useEffect(()=>{
    if(ready&&!paid&&!checkout&&(!paymentStatus||paymentStatus==="PENDING")&&value?.payment?.simulation!==false)void loadCheckout();
  },[ready,paid,checkout,paymentStatus,value?.payment?.simulation,loadCheckout]);
  async function approve(){
    if(busy||!value)return;
    setBusy(true);
    setFailure("");
    key.current??=crypto.randomUUID();
    try{
      await dataStore(api).mutate(root+"/"+encodeURIComponent(id)+"/approve","POST",{revisionId:value.revisionId,hash:value.hash},key.current);
      setApproved(true);
      onApproved?.();
    }catch(e){setFailure(errorText(e));}finally{setBusy(false);}
  }
  async function pay(){
    if(payLock.current||!checkout||!checkout.simulation||paymentStatus!=="PENDING")return;
    payLock.current=true;setBusy(true);setFailure("");payKey.current??=crypto.randomUUID();
    try{
      const result=await dataStore(api).mutate(path+"/pay-demo","POST",{},payKey.current);
      if(result.status!=="PAID")throw Error("PAYMENT_NOT_AVAILABLE");
      setPaid(true);setCheckout(null);onApproved?.();refresh();
    }catch(e){setFailure(errorText(e));refresh();}finally{payLock.current=false;setBusy(false);}
  }
  if(!delivery)return null;
  return <div className="mb-section">
    <Text as="p" aria-live="polite">{labels[delivery]}</Text>
    {initial&&error&&<ErrorMessage message={error}/>}
    <ErrorMessage message={failure}/>
    {!ready&&value?.status==="PREVIEW_READY"&&delivery!=="CONSENT_REQUIRED"&&delivery!=="EXPIRED"&&<div>
      <Button type="button" disabled={busy} onClick={()=>void approve()}>{busy?"Aprovando…":"Aprovar e continuar para pagamento"}</Button>
    </div>}
    {ready&&<Card className="mb-pix-checkout mb-section">
      <Heading size="md">Pagamento via Pix</Heading>
      {paymentStatus==="PAID"||checkout?.status==="PAID"?<div className="mb-pix-success" role="status"><CheckCircle2 size={28}/><Heading size="sm">Pagamento aprovado</Heading><Text tone="muted">Campanha encaminhada para distribuição. Nenhum valor foi cobrado.</Text></div>
      :paymentStatus==="EXPIRED"||checkout?.status==="EXPIRED"?<Text role="status">Código expirado. Crie uma nova campanha para continuar.</Text>
      :value?.payment?.simulation===false?<Text>Esta cobrança não permite confirmação simulada. Consulte o WhatsApp.</Text>
      :checkout&&checkout.status==="PENDING"&&checkout.qr&&checkout.code?<><div className="mb-pix-total"><Text tone="muted" variant="caption">Valor da campanha</Text><Heading size="lg">{money(checkout.amountCents)}</Heading></div>
        <div className="whatsapp-link-qr"><div className="ui-qr-code" role="img" aria-label="QR Code Pix de demonstração"><img src={checkout.qr} width={196} height={196} alt="QR Code Pix de demonstração"/></div></div>
        <Field label="Pix copia e cola"><input readOnly value={checkout.code} onFocus={e=>e.currentTarget.select()}/></Field>
        <Button type="button" variant="outline" onClick={async()=>{try{await navigator.clipboard.writeText(checkout.code!);setCopied(true)}catch{setFailure("Selecione e copie o código manualmente.")}}}><Copy size={16}/>{copied?"Copiado!":"Copiar código Pix"}</Button>
        <Text tone="muted" variant="caption">Válido até {new Date(checkout.expiresAt).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})}.</Text>
        <Button type="button" disabled={busy} onClick={()=>void pay()}>{busy?"Confirmando…":"Pagar (fake)"}</Button>
        <Text tone="muted" variant="caption">Experimente gratuitamente. Este QR Code não é pagável em bancos e a confirmação não movimenta dinheiro real.</Text>
      </>:loadingPayment?<Text role="status">Gerando Pix…</Text>:<Button type="button" variant="outline" onClick={()=>{checkoutStarted.current=false;void loadCheckout()}}>Gerar Pix</Button>}
    </Card>}
  </div>;
}

export function AdvertiserComposer({api,categories,onClose,onCreated}:{api:Api;categories:Record<string,string>;onClose:()=>void;onCreated:()=>void}){
  const [title,setTitle]=useState(""),[text,setText]=useState(""),[category,setCategory]=useState("");
  const [format,setFormat]=useState<AdFormat>("TEXT"),[geo,setGeo]=useState<CampaignGeo>({});
  const [date,setDate]=useState(""),[hour,setHour]=useState(""),[reach,setReach]=useState("1000"),[budget,setBudget]=useState("");
  const [link,setLink]=useState(""),[cta,setCta]=useState("");
  const [ctaType,setCtaType]=useState<"URL"|"COPY">("URL"),[copyCode,setCopyCode]=useState("");
  const [options,setOptions]=useState<Record<keyof typeof actionLimits,ActionOption[]>>({
    BUTTONS:[{id:0,text:""}],LIST:[{id:0,text:""}],
  });
  const [file,setFile]=useState<File|null>(null),[cards,setCards]=useState<CardInput[]>(()=>[emptyCard(),emptyCard()]);
  const [assets,setAssets]=useState<NonNullable<CreativePreview["media"]>>([]);
  const [estimate,setEstimate]=useState<Estimate|null>(null),[saved,setSaved]=useState<Saved|null>(null);
  const [busy,setBusy]=useState(false),[failure,setFailure]=useState("");
  const [quoteAttempt,setQuoteAttempt]=useState(0);
  const [lookingUpCep,setLookingUpCep]=useState(false);
  const request=useRef<{body:string;key:string}|null>(null);
  const quoteRequest=useRef<{api:Api;key:string;promise:Promise<Price>}|null>(null);
  const nextOptionId=useRef(1),optionFocus=useRef<number|null>(null);
  const scheduledAt=date&&hour?date+"T"+hour+":00-03:00":"";
  const scheduleReady=Date.parse(scheduledAt)>Date.now()+minimumNoticeMs;
  const audience=Number(reach),hasValidReach=Number.isInteger(audience)&&audience>=1&&audience<=1000000;
  const geoSelection=Object.fromEntries(Object.entries(geo).map(([key,value])=>[key,value.trim()]).filter(([,value])=>value));
  const wantsMedia=mediaFormats.includes(format)||format==="CTA"&&!!file;
  const hasMedia=format==="CAROUSEL"?cards.some(card=>card.file!==null):wantsMedia&&!!file;
  const priceKey=hasValidReach?JSON.stringify({geo:geoSelection,category:category||undefined,scheduledAt:scheduleReady?scheduledAt:undefined,desiredAudience:audience,presentation:format,hasMedia}):null;
  const currentQuote=estimate?.key===priceKey?estimate:null;
  const actionMode=format==="BUTTONS"||format==="LIST"?format:null;
  const limits=actionMode?actionLimits[actionMode]:null;
  const actionOptions=actionMode?options[actionMode]:[];
  const actions=actionMode?actionOptions.map(option=>option.text.trim()).filter(Boolean):undefined;
  const categoryOptions=Object.entries(categories).map(([value,label])=>({value,label}));
  const creative:CreativePreview={
    text, presentation:format,
    ...(format==="CTA"?{...(ctaType==="COPY"?{ctaCopyCode:copyCode.trim()?copyCode:undefined}:{link:link.trim()||undefined}),ctaLabel:cta.trim()||(ctaType==="COPY"?"Copiar código":undefined)}:{}),
    ...(actions?{actions}:{}),
    ...(format==="CAROUSEL"?{format:"CAROUSEL",cardTexts:cards.map(card=>card.text),cardLinks:cards.map(card=>card.link.trim()),cardLabels:cards.map(card=>card.label.trim()||"Ver detalhes")}:{}),
    media:assets,
  };

  useEffect(()=>{
    const files=format==="CAROUSEL"?cards.map(card=>card.file):[file];
    const next=files.map((item,i)=>item&&{kind:mediaKind(item),ref:"local-"+i,demoImage:URL.createObjectURL(item)}).filter(item=>item!==null);
    setAssets(next);
    return ()=>next.forEach(item=>URL.revokeObjectURL(item.demoImage));
  },[format,file,cards]);

  const getEstimate=useCallback((key:string)=>{
    const current=quoteRequest.current;
    if(current?.api===api&&current.key===key)return current.promise;
    const promise:Promise<Price>=api(root+"/estimate","POST",JSON.parse(key)).catch(error=>{
      if(quoteRequest.current?.promise===promise)quoteRequest.current=null;
      throw error;
    });
    quoteRequest.current={api,key,promise};
    return promise;
  },[api]);
  useEffect(()=>{
    if(!priceKey||saved)return;
    let active=true;
    const timer=window.setTimeout(()=>{
      void getEstimate(priceKey).then(
        price=>{if(active)setEstimate({key:priceKey,price});},
        error=>{if(active)setEstimate({key:priceKey,error:errorText(error)});},
      );
    },550);
    return ()=>{active=false;window.clearTimeout(timer);};
  },[getEstimate,priceKey,quoteAttempt,saved]);

  function updateCard(index:number,patch:Partial<CardInput>){
    setCards(current=>current.map((card,i)=>i===index?{...card,...patch}:card));
  }
  function addOption(){
    if(!actionMode||!limits||actionOptions.length>=limits.count)return;
    const id=nextOptionId.current++;
    optionFocus.current=id;
    setOptions(current=>({...current,[actionMode]:[...current[actionMode],{id,text:""}]}));
  }
  async function save(event:React.FormEvent){
    event.preventDefault();
    if(busy||lookingUpCep)return;
    setBusy(true);
    setFailure("");
    try{
      if(!category)throw Error("Selecione uma categoria para a campanha.");
      if(!(Date.parse(scheduledAt)>Date.now()+minimumNoticeMs))throw Error("BOOKING_CUTOFF");
      if(!priceKey)throw Error(reachMessage);
      if(format==="CTA"&&ctaType==="COPY"&&!copyCode.trim())throw Error("Informe o conteúdo que o botão deve copiar.");
      if(actions&&limits&&(!actions.length||actions.length>limits.count||new Set(actions).size!==actions.length||actions.some(action=>action.length>limits.length)))throw Error("Informe de 1 a "+limits.count+" opções diferentes, com até "+limits.length+" caracteres cada.");
      const attachments=format==="CAROUSEL"?cards.map(card=>card.file):wantsMedia&&file?[file]:[];
      if(format==="CAROUSEL"&&(attachments.some(item=>!item)||new Set(attachments.map(item=>item?.type.startsWith("video/"))).size!==1))throw Error("Preencha os cartões com imagens ou vídeos do mesmo tipo.");
      let price=currentQuote?.price;
      if(!budget.trim()&&!price){
        price=await getEstimate(priceKey);
        setEstimate({key:priceKey,price});
      }
      const budgetCents=budget.trim()?parseReais(budget):price?.estimatedCents;
      if(!budgetCents||budgetCents>100000000)throw Error("Informe um orçamento de até R$ 1.000.000,00.");
      const media=[];
      for(const item of attachments){
        if(!item)continue;
        const data=new FormData();
        data.append("file",item);
        const uploaded=await api("/v1/media","POST",data);
        media.push({kind:uploaded.kind,ref:uploaded.ref});
      }
      if(new Set(media.map(item=>item.ref)).size!==media.length)throw Error("MEDIA_DUPLICADA");
      const body={campaign:{title,category,geo:geoSelection,desiredAudience:audience,scheduledAt,budgetCents},creative:{...creative,media}};
      const fingerprint=JSON.stringify(body);
      if(request.current?.body!==fingerprint)request.current={body:fingerprint,key:crypto.randomUUID()};
      const result:Saved=await dataStore(api).mutate(root,"POST",body,request.current.key);
      setSaved(result);
      onCreated();
    }catch(e){setFailure(errorText(e));}finally{setBusy(false);}
  }
  if(saved)return <Card className="settings-modal-card mb-compose mb-section">
    <div className="mb-between mb-wrap"><Heading as="h3" size="md">Anúncio criado</Heading><Button type="button" variant="ghost" onClick={onClose}>Fechar</Button></div>
    <WhatsAppAdPreview creative={saved.preview} id={saved.id} scope="campaign" at={saved.scheduledAt}/>
    <WebCampaignStatus api={api} id={saved.id} initial onApproved={onCreated}/>
  </Card>;
  return <Card className="settings-modal-card mb-compose mb-section">
    <div className="mb-between mb-wrap"><Heading as="h3" size="md">Novo anúncio</Heading><Button type="button" variant="ghost" disabled={busy} onClick={onClose}>Fechar</Button></div>
    <form className="mb-section" onSubmit={save}>
      <fieldset disabled={busy}>
        <div className="mb-compose-fields">
          <Field label="Nome da campanha"><input required maxLength={120} value={title} onChange={e=>setTitle(e.target.value)}/></Field>
          <Field label="Categoria">{labelId=><SearchSelect aria-labelledby={labelId}
            options={categoryOptions} value={categoryOptions.find(option=>option.value===category)??null}
            optionValue={option=>option.value} label={option=>option.label}
            onChange={option=>setCategory(option.value)} disabled={busy}>
            {category?undefined:<span className="ui-select-value mb-compose-optional">Selecione</span>}
          </SearchSelect>}</Field>
          <Field label="Formato">{labelId=><SearchSelect aria-labelledby={labelId}
            options={formatOptions} value={formatOptions.find(option=>option.id===format)??null}
            optionValue={option=>option.id} label={option=>option.label}
            onChange={option=>{if(option.id!==format){setFormat(option.id);setFile(null);}}} disabled={busy}/>}</Field>
        </div>
        <Field label="Texto do anúncio"><textarea required rows={4} maxLength={1800} value={text} onChange={e=>setText(e.target.value)}/></Field>
        {actionMode&&limits&&<fieldset>
          <legend>{actionMode==="BUTTONS"?"Botões de resposta":"Itens da lista"}</legend>
          {actionOptions.map((option,i)=><div key={option.id} className="mb-compose-option">
            <Field label={limits.label+" "+(i+1)} optional={i>0}>
              <input value={option.text} required={i===0} maxLength={limits.length}
                onChange={e=>{
                  const text=e.target.value;
                  setOptions(current=>({...current,[actionMode]:current[actionMode].map(row=>row.id===option.id?{...row,text}:row)}));
                }}
                ref={input=>{if(input&&optionFocus.current===option.id){optionFocus.current=null;input.focus();}}}/>
            </Field>
            <div className="mb-compose-option-tools">
              {actionOptions.length>1&&<Button type="button" variant="ghost" size="icon-sm" aria-label={"Remover "+limits.label.toLowerCase()+" "+(i+1)} onClick={()=>setOptions(current=>({...current,[actionMode]:current[actionMode].filter(row=>row.id!==option.id)}))}><X size={16}/></Button>}
              {i===actionOptions.length-1&&<Button type="button" variant="outline" size="icon-sm" aria-label={"Adicionar "+limits.label.toLowerCase()} disabled={actionOptions.length===limits.count} onClick={addOption}><Plus size={17}/></Button>}
            </div>
          </div>)}
          <Text as="p" tone="muted" variant="caption">Até {limits.count} opções com {limits.length} caracteres cada.</Text>
        </fieldset>}
        {format==="CTA"&&<fieldset>
          <legend>Personalização do botão</legend>
          <Field label="Tipo de botão">{labelId=><SearchSelect aria-labelledby={labelId}
            options={["URL","COPY"] as const} value={ctaType} optionValue={v=>v}
            label={v=>v==="URL"?"Abrir link":"Copiar e colar"} onChange={v=>{if(v!==ctaType){setCtaType(v);setCta("");}}} disabled={busy}/>}</Field>
          <Field label="Texto do botão" optional><input maxLength={20} placeholder={ctaType==="COPY"?"Copiar código":"Abrir site"} value={cta} onChange={e=>setCta(e.target.value)}/></Field>
          {ctaType==="URL"?<Field label="Link HTTPS"><input type="url" pattern="https://.+" required value={link} onChange={e=>setLink(e.target.value)}/></Field>:<>
            <Field label="Conteúdo para copiar"><textarea required rows={3} maxLength={2048} placeholder="Ex.: VERAO20" value={copyCode} onChange={e=>setCopyCode(e.target.value)}/></Field>
            <Text as="p" tone="muted" variant="caption">O destinatário poderá copiar exatamente este conteúdo, como um cupom ou código Pix. Não inclua senhas ou dados privados.</Text>
          </>}
        </fieldset>}
        {["IMAGE","VIDEO"].includes(format)||format==="CTA"&&!cloud?<Field key={format} label={format==="CTA"?"Mídia":format==="IMAGE"?"Imagem JPG ou PNG":"Vídeo MP4"} optional={format==="CTA"}><input type="file" required={format!=="CTA"} accept={format==="IMAGE"?"image/jpeg,image/png":format==="VIDEO"?"video/mp4":"image/jpeg,image/png,video/mp4"} onChange={e=>setFile(e.target.files?.[0]??null)}/></Field>:null}
        {format==="CAROUSEL"&&<fieldset>
          <legend>Cartões do carrossel</legend>
          {cards.map((card,i)=><fieldset key={i}>
            <legend>Cartão {i+1}</legend>
            <div className="mb-compose-fields">
              <Field label="Imagem ou vídeo"><input required type="file" accept="image/jpeg,image/png,video/mp4" onChange={e=>updateCard(i,{file:e.target.files?.[0]??null})}/></Field>
              <Field label="Texto do cartão"><input required maxLength={160} value={card.text} onChange={e=>updateCard(i,{text:e.target.value})}/></Field>
              <Field label="Link HTTPS do cartão"><input required type="url" pattern="https://.+" value={card.link} onChange={e=>updateCard(i,{link:e.target.value})}/></Field>
              <Field label="Texto do botão" optional><input maxLength={20} placeholder="Ver detalhes" value={card.label} onChange={e=>updateCard(i,{label:e.target.value})}/></Field>
            </div>
          </fieldset>)}
          <div className="mb-between mb-wrap">
            <Button type="button" variant="outline" disabled={cards.length===5} onClick={()=>setCards(current=>[...current,emptyCard()])}>Adicionar cartão</Button>
            {cards.length>2&&<Button type="button" variant="ghost" onClick={()=>setCards(current=>current.slice(0,-1))}>Remover último cartão</Button>}
          </div>
        </fieldset>}
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Segmentação e programação</legend>
        <CampaignLocation api={api} value={geo} onChange={setGeo} onLookup={setLookingUpCep} busy={busy}/>
        <div className="mb-compose-fields">
          <Field label="Data da publicação"><input type="date" required value={date} onChange={e=>setDate(e.target.value)}/></Field>
          <Field label="Horário de Brasília"><input type="time" required value={hour} onChange={e=>setHour(e.target.value)}/></Field>
          <Field label="Meta de pessoas"><input type="number" min={1} max={1000000} required value={reach} onChange={e=>setReach(e.target.value)}/></Field>
          <Field label="Orçamento máximo (R$)" optional><input inputMode="decimal" value={budget} onChange={e=>setBudget(e.target.value)} placeholder="Usar o valor estimado"/></Field>
        </div>
        <div className="mb-compose-estimate" role="status" aria-atomic="true">
          {currentQuote?.price?<dl>
            <div><dt>Preço por mil pessoas</dt><dd>{money(currentQuote.price.centsPerThousand)}</dd></div>
            <div><dt>{scheduleReady?"Estimativa para a meta":"Estimativa inicial"}</dt><dd>{money(currentQuote.price.estimatedCents)}</dd></div>
          </dl>:<Text as="p">{!hasValidReach?reachMessage:currentQuote?.error??"Calculando estimativa…"}</Text>}
        </div>
        {currentQuote?.error&&<div><Button type="button" size="sm" variant="outline" onClick={()=>{setEstimate(null);setQuoteAttempt(n=>n+1);}}>Tentar outra vez</Button></div>}
        <Text as="p" tone="muted" variant="caption">{scheduleReady
          ?"O valor final depende da disponibilidade e das condições dos grupos."
          :scheduledAt?messages.BOOKING_CUTOFF:"Preencha a data e o horário para incluir as condições de publicação na estimativa."}</Text>
      </fieldset>
      {text.trim()&&<div className="mb-section"><Heading as="h4" size="sm">Prévia do WhatsApp</Heading><WhatsAppAdPreview creative={creative} id="web-draft" scope="campaign" at={scheduledAt}/></div>}
      <ErrorMessage message={failure}/>
      <div className="mb-between mb-wrap">
        <Text tone="muted" variant="caption">A prévia será enviada ao seu chat «Mensagem para você mesmo».</Text>
        <Button type="submit" disabled={busy||lookingUpCep}>{busy?"Processando…":"Criar anúncio e enviar prévia"}</Button>
      </div>
    </form>
  </Card>;
}
