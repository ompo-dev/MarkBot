import React,{useEffect,useRef,useState} from "react";
import type {Geo} from "../../packages/domain";
import {formats,parseReais,type AdFormat} from "../../services/whatsapp-connector/ad-formats";
import {dataStore,useDashboardQuery,type Api} from "./data-store";
import {Button,Card,Heading,Text,Alert,AlertContent,AlertDescription} from "./johnbot-ui-exports";
import {WhatsAppAdPreview,type CreativePreview} from "./whatsapp-ad-preview";

const root="/v1/advertiser/web-campaigns";
const currency=new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"});
const money=(cents:number)=>currency.format(cents/100);
const geoFields:[keyof Geo,string][]=[["continent","Continente"],["country","País"],["state","Estado"],["city","Cidade"],["neighborhood","Bairro"],["street","Rua"]];
const cloud=document.querySelector('meta[name="markbot-cloud"]')?.getAttribute("content")==="true";
const mediaFormats=["IMAGE","VIDEO","CAROUSEL"];
const mediaKind=(file:File)=>file.type.startsWith("video/")?"VIDEO" as const:"IMAGE" as const;
type CardInput={file:File|null;text:string;link:string;label:string};
const emptyCard=():CardInput=>({file:null,text:"",link:"",label:""});
type Saved={id:string;scheduledAt:string;preview:CreativePreview};
type PreviewStatus={whatsapp:string;status:string;revisionId:string;hash:string};
type Price={centsPerThousand:number;estimatedCents:number};
const messages:Record<string,string>={
  BOOKING_CUTOFF:"Escolha um horário com mais de 12 horas de antecedência.",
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
function Field({label,children}:{label:string;children:React.ReactElement<{id?:string}>}){
  const id=React.useId();
  return <div className="mb-compose-field"><label htmlFor={id}>{label}</label>{React.cloneElement(children,{id})}</div>;
}
function ErrorMessage({message}:{message:string}){
  return message?<Alert tone="danger" role="alert"><AlertContent><AlertDescription>{message}</AlertDescription></AlertContent></Alert>:null;
}

export function WebCampaignStatus({api,id,initial=false,onApproved}:{api:Api;id:string;initial?:boolean;onApproved?:()=>void}){
  const {value,error}=useDashboardQuery<PreviewStatus>(api,root+"/"+encodeURIComponent(id),6000);
  const [approved,setApproved]=useState(false),[busy,setBusy]=useState(false),[failure,setFailure]=useState("");
  const key=useRef<string|null>(null);
  const delivery=value?.whatsapp??(initial?"PENDING":null);
  const labels:Record<string,string>={
    PENDING:"A prévia está na fila do WhatsApp.",
    SENT:"Prévia enviada ao seu chat «Mensagem para você mesmo».",
    UNCERTAIN:"O WhatsApp não confirmou o envio da prévia. Confira seu chat.",
    EXPIRED:"O prazo para enviar a prévia terminou.",
    CONSENT_REQUIRED:"Autorize o chat com o número vinculado à campanha para receber a prévia.",
  };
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
  if(!delivery)return null;
  return <div className="mb-section">
    <Text as="p" aria-live="polite">{labels[delivery]}</Text>
    {initial&&error&&<ErrorMessage message={error}/>}
    <ErrorMessage message={failure}/>
    {approved?<Text role="status">Criativo aprovado. O Pix de teste será enviado ao seu WhatsApp.</Text>:value?.status==="PREVIEW_READY"&&delivery!=="CONSENT_REQUIRED"&&delivery!=="EXPIRED"&&<div>
      <Button type="button" variant="outline" disabled={busy} onClick={()=>void approve()}>{busy?"Aprovando…":"Aprovar e solicitar Pix de teste"}</Button>
    </div>}
  </div>;
}

export function AdvertiserComposer({api,categories,onClose,onCreated}:{api:Api;categories:Record<string,string>;onClose:()=>void;onCreated:()=>void}){
  const [title,setTitle]=useState(""),[text,setText]=useState(""),[category,setCategory]=useState("");
  const [format,setFormat]=useState<AdFormat>("TEXT"),[geo,setGeo]=useState<Geo>({});
  const [date,setDate]=useState(""),[hour,setHour]=useState(""),[reach,setReach]=useState("1000"),[budget,setBudget]=useState("");
  const [link,setLink]=useState(""),[cta,setCta]=useState(""),[options,setOptions]=useState("");
  const [file,setFile]=useState<File|null>(null),[cards,setCards]=useState<CardInput[]>(()=>[emptyCard(),emptyCard()]);
  const [assets,setAssets]=useState<NonNullable<CreativePreview["media"]>>([]);
  const [estimate,setEstimate]=useState<{key:string;price:Price}|null>(null),[saved,setSaved]=useState<Saved|null>(null);
  const [busy,setBusy]=useState(false),[failure,setFailure]=useState("");
  const request=useRef<{body:string;key:string}|null>(null);
  const scheduledAt=date&&hour?date+"T"+hour+":00-03:00":"";
  const geoSelection=Object.fromEntries(Object.entries(geo).map(([key,value])=>[key,value.trim()]).filter(([,value])=>value));
  const wantsMedia=mediaFormats.includes(format)||format==="CTA"&&!!file;
  const hasMedia=format==="CAROUSEL"?cards.some(card=>card.file!==null):wantsMedia&&!!file;
  const priceInput={geo:geoSelection,category:category||undefined,scheduledAt,desiredAudience:Number(reach),presentation:format,hasMedia};
  const priceKey=JSON.stringify(priceInput),currentPrice=estimate?.key===priceKey?estimate.price:null;
  const actions=format==="BUTTONS"||format==="LIST"?options.split("\n").map(line=>line.trim()).filter(Boolean):undefined;
  const creative:CreativePreview={
    text, presentation:format,
    ...(format==="CTA"?{link:link.trim()||undefined,ctaLabel:cta.trim()||undefined}:{}),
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

  function updateCard(index:number,patch:Partial<CardInput>){
    setCards(current=>current.map((card,i)=>i===index?{...card,...patch}:card));
  }
  function validatePriceInput(){
    if(!scheduledAt||Date.parse(scheduledAt)<=Date.now()+12*3600000)throw Error("BOOKING_CUTOFF");
    if(!Number.isInteger(Number(reach))||Number(reach)<1||Number(reach)>1000000)throw Error("Informe uma meta entre 1 e 1.000.000 de pessoas.");
  }
  async function calculate(){
    if(busy)return;
    setBusy(true);
    setFailure("");
    try{
      validatePriceInput();
      const price:Price=await api(root+"/estimate","POST",priceInput);
      setEstimate({key:priceKey,price});
    }catch(e){setFailure(errorText(e));}finally{setBusy(false);}
  }
  async function save(event:React.FormEvent){
    event.preventDefault();
    if(busy)return;
    setBusy(true);
    setFailure("");
    try{
      validatePriceInput();
      if(actions&&(!actions.length||actions.length>(format==="BUTTONS"?3:10)||new Set(actions).size!==actions.length||actions.some(action=>action.length>(format==="BUTTONS"?20:24))))throw Error("Informe até "+(format==="BUTTONS"?"3 opções com 20 caracteres.":"10 opções com 24 caracteres."));
      const attachments=format==="CAROUSEL"?cards.map(card=>card.file):wantsMedia&&file?[file]:[];
      if(format==="CAROUSEL"&&(attachments.some(item=>!item)||new Set(attachments.map(item=>item?.type.startsWith("video/"))).size!==1))throw Error("Preencha os cartões com imagens ou vídeos do mesmo tipo.");
      let price=currentPrice;
      if(!budget.trim()&&!price){
        price=await api(root+"/estimate","POST",priceInput) as Price;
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
      const body={campaign:{title,category,geo:geoSelection,desiredAudience:Number(reach),scheduledAt,budgetCents},creative:{...creative,media}};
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
          <Field label="Categoria"><select required value={category} onChange={e=>setCategory(e.target.value)}><option value="">Selecione</option>{Object.entries(categories).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></Field>
          <Field label="Formato"><select value={format} onChange={e=>{setFormat(e.target.value as AdFormat);setFile(null)}}>{formats.filter(x=>!cloud||!mediaFormats.includes(x.id)).map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></Field>
        </div>
        <Field label="Texto do anúncio"><textarea required rows={4} maxLength={1800} value={text} onChange={e=>setText(e.target.value)}/></Field>
        {actions&&<Field label={format==="BUTTONS"?"Botões de resposta (um por linha)":"Itens da lista (um por linha)"}><textarea required rows={3} maxLength={250} value={options} onChange={e=>setOptions(e.target.value)}/></Field>}
        {format==="CTA"&&<div className="mb-compose-fields">
          <Field label="Link HTTPS"><input type="url" pattern="https://.+" required value={link} onChange={e=>setLink(e.target.value)}/></Field>
          <Field label="Texto do botão"><input maxLength={20} placeholder="Abrir site" value={cta} onChange={e=>setCta(e.target.value)}/></Field>
        </div>}
        {["IMAGE","VIDEO"].includes(format)||format==="CTA"&&!cloud?<Field key={format} label={format==="CTA"?"Mídia opcional":format==="IMAGE"?"Imagem JPG ou PNG":"Vídeo MP4"}><input type="file" required={format!=="CTA"} accept={format==="IMAGE"?"image/jpeg,image/png":format==="VIDEO"?"video/mp4":"image/jpeg,image/png,video/mp4"} onChange={e=>setFile(e.target.files?.[0]??null)}/></Field>:null}
        {format==="CAROUSEL"&&<fieldset>
          <legend>Cartões do carrossel</legend>
          {cards.map((card,i)=><fieldset key={i}>
            <legend>Cartão {i+1}</legend>
            <div className="mb-compose-fields">
              <Field label="Imagem ou vídeo"><input required type="file" accept="image/jpeg,image/png,video/mp4" onChange={e=>updateCard(i,{file:e.target.files?.[0]??null})}/></Field>
              <Field label="Texto do cartão"><input required maxLength={160} value={card.text} onChange={e=>updateCard(i,{text:e.target.value})}/></Field>
              <Field label="Link HTTPS do cartão"><input required type="url" pattern="https://.+" value={card.link} onChange={e=>updateCard(i,{link:e.target.value})}/></Field>
              <Field label="Texto do botão"><input maxLength={20} placeholder="Ver detalhes" value={card.label} onChange={e=>updateCard(i,{label:e.target.value})}/></Field>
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
        <div className="mb-compose-fields">{geoFields.map(([key,label])=><Field key={key} label={label}><input maxLength={80} value={geo[key]??""} onChange={e=>setGeo({...geo,[key]:e.target.value})}/></Field>)}</div>
        <div className="mb-compose-fields">
          <Field label="Data da publicação"><input type="date" required value={date} onChange={e=>setDate(e.target.value)}/></Field>
          <Field label="Horário de Brasília"><input type="time" required value={hour} onChange={e=>setHour(e.target.value)}/></Field>
          <Field label="Meta de pessoas"><input type="number" min={1} max={1000000} required value={reach} onChange={e=>setReach(e.target.value)}/></Field>
          <Field label="Orçamento máximo (R$)"><input inputMode="decimal" value={budget} onChange={e=>setBudget(e.target.value)} placeholder="Usar o valor estimado"/></Field>
        </div>
        <Text as="p" tone="muted" variant="caption">Os campos de localização são opcionais. Segmentações mais específicas aumentam o preço por milheiro.</Text>
        <div className="mb-between mb-wrap">
          <Button type="button" variant="outline" disabled={busy} onClick={()=>void calculate()}>Calcular preço</Button>
          {currentPrice&&<Text as="p" aria-live="polite">{money(currentPrice.centsPerThousand)} por mil pessoas (referência) · {money(currentPrice.estimatedCents)} estimados para a meta</Text>}
        </div>
        {currentPrice&&<Text as="p" tone="muted" variant="caption">O valor final depende da disponibilidade e das condições dos grupos.</Text>}
      </fieldset>
      {text.trim()&&<div className="mb-section"><Heading as="h4" size="sm">Prévia do WhatsApp</Heading><WhatsAppAdPreview creative={creative} id="web-draft" scope="campaign" at={scheduledAt}/></div>}
      <ErrorMessage message={failure}/>
      <div className="mb-between mb-wrap">
        <Text tone="muted" variant="caption">A prévia será enviada ao seu chat «Mensagem para você mesmo».</Text>
        <Button type="submit" disabled={busy}>{busy?"Processando…":"Criar anúncio e enviar prévia"}</Button>
      </div>
    </form>
  </Card>;
}
