import React,{useId,useRef,useState} from 'react';
import type {Geo,Rules} from '../../packages/domain';
import {formats} from '../../services/whatsapp-connector/ad-formats';
import {dataStore,useDashboardQuery,type Api} from './data-store';
import {Alert,AlertContent,AlertDescription,Button,Checkbox,Settings,Text} from './johnbot-ui-exports';
import {SearchSelect} from './johnbot/src/components/molecules/select';

type Category=Rules['categories'][number];
type EditableGroup={key?:string|null;destinationId?:string|null;state:string};
type Settings={category:Category;rules:Rules;geo:Geo;enabled:boolean;version?:number};
const days=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const locationFields=[['state','Estado',80],['city','Cidade',80],['neighborhood','Bairro',80],['street','Rua',150]] as const;
const limits=[
 ['startHour','Hora inicial',0,23],
 ['endHour','Hora final',1,24],
 ['dailyLimit','Anúncios por dia',1,3],
 ['weeklyLimit','Anúncios por semana',1,7],
 ['gapHours','Intervalo mínimo (h)',1,168],
 ['minNoticeHours','Antecedência mínima (h)',12,720],
] as const;
const allFormats=formats.map(f=>f.id);
const checkList=<T,>(values:T[],value:T,checked:boolean)=>checked?[...values,value]:values.filter(item=>item!==value);

function defaults(categories:Category[]):Settings{
 return {category:categories[0],geo:{},enabled:true,rules:{
  categories,days:[0,1,2,3,4,5,6],startHour:0,endHour:24,dailyLimit:1,weeklyLimit:7,gapHours:4,
  minNoticeHours:12,minPayoutCents:0,exclusive:false,formatRestriction:false,extraReview:false,autoApprove:false,
 }};
}
const errors:Record<string,string>={
 GROUP_SETTINGS_CHANGED:'As configurações foram alteradas em outra sessão. Feche e abra o formulário para recarregar.',
 NOT_CONNECTED:'Reconecte esta conta do WhatsApp para salvar.',
 ADMIN_PERMISSION_REQUIRED:'A conta precisa ser administradora deste grupo no WhatsApp.',
 GROUP_NOT_AVAILABLE:'Este grupo está indisponível para alterações.',
 DESTINATION_UNAVAILABLE:'Este grupo não pode receber anúncios com os dados atuais.',
 DESTINATION_NOT_SELECTED:'Atualize a lista de grupos e tente salvar novamente.',
 DUPLICATE_DESTINATION:'Este grupo já está configurado por outro administrador.',
 INVALID_INPUT:'Revise as opções e os limites informados.',
 CONNECTOR_UNAVAILABLE:'Conector temporariamente indisponível. Tente novamente em instantes.',
};
function SettingsError({children}:{children:string}){
 return <Alert tone="danger" role="alert"><AlertContent><AlertDescription>{children}</AlertDescription></AlertContent></Alert>;
}

export function GroupSettingsEditor({api,group,categoryLabels,onSaved}:{api:Api;group:EditableGroup;categoryLabels:Record<string,string>;onSaved:()=>void}){
 const [open,setOpen]=useState(false),[notice,setNotice]=useState('');
 const panelId=useId();
 const destinationId=group.destinationId;
 const snapshot=useDashboardQuery<Settings>(api,open&&destinationId?'/v1/admin/destinations/'+encodeURIComponent(destinationId)+'/settings':null);
 const categories=Object.keys(categoryLabels) as Category[];
 return <section className="mb-group-settings">
  <Button type="button" variant="outline" size="sm" aria-expanded={open} aria-controls={panelId} disabled={group.state==='REVOKED'}
   onClick={()=>{setNotice('');setOpen(!open);if(!open&&destinationId)void dataStore(api).refresh('/v1/admin/destinations/'+encodeURIComponent(destinationId)+'/settings',undefined,true);}}>
   <Settings size={15}/> Configurar anúncios
  </Button>
  {notice&&<Text role="status" variant="caption">{notice}</Text>}
  <div id={panelId} hidden={!open}>
   {open&&(snapshot.error?<SettingsError>{errors[snapshot.error]??'Não foi possível carregar as configurações do grupo.'}</SettingsError>:destinationId&&!snapshot.value?
    <Text role="status" tone="muted">Carregando configurações…</Text>:
   <SettingsForm api={api} groupKey={group.key!} existing={!!destinationId} categoryLabels={categoryLabels}
     initial={snapshot.value??defaults(categories)} onSaved={()=>{setOpen(false);setNotice('Configurações salvas.');onSaved();}}/>)}
  </div>
 </section>;
}

function SettingsForm({api,groupKey,existing,categoryLabels,initial,onSaved}:{api:Api;groupKey:string;existing:boolean;categoryLabels:Record<string,string>;initial:Settings;onSaved:()=>void}){
 const [settings,setSettings]=useState<Settings>(()=>({...initial,rules:{...defaults(initial.rules.categories).rules,...initial.rules}}));
 const [saving,setSaving]=useState(false),[error,setError]=useState('');
 const savingRef=useRef(false);
 const {rules,geo}=settings;
 const selectedFormats=rules.formats??allFormats;
 const primaryOptions=rules.categories.map(value=>({value,label:categoryLabels[value]}));
 const changeRules=(patch:Partial<Rules>)=>setSettings(previous=>({...previous,rules:{...previous.rules,...patch}}));
 const onCategory=(category:Category,checked:boolean)=>setSettings(previous=>{
  const categories=checkList(previous.rules.categories,category,checked);
  return {...previous,category:categories.includes(previous.category)?previous.category:categories[0],rules:{...previous.rules,categories}};
 });
 async function save(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(savingRef.current)return;
  const message=!rules.categories.length?'Selecione pelo menos uma categoria.':
   !selectedFormats.length?'Selecione pelo menos um formato.':
   !rules.days.length?'Selecione pelo menos um dia.':
   rules.startHour>=rules.endHour?'A hora final precisa ser posterior à hora inicial.':'';
  setError(message);
  if(message)return;
  const cleanGeo=Object.fromEntries(Object.entries(geo).map(([key,value])=>[key,value?.trim()]).filter(([,value])=>value));
  const request={
   category:settings.category,geo:cleanGeo,enabled:settings.enabled,version:settings.version,
   rules:{...rules,formatRestriction:false,formats:selectedFormats.length<allFormats.length?selectedFormats:undefined},
  };
  savingRef.current=true;
  setSaving(true);
  try{
   await dataStore(api).mutate('/v1/connector/whatsapp/groups/'+encodeURIComponent(groupKey)+'/settings','PUT',request);
   onSaved();
  }catch(e){
   setError(errors[e instanceof Error?e.message:String(e)]??'Não foi possível salvar as configurações do grupo.');
  }finally{
   savingRef.current=false;
   setSaving(false);
  }
 }
 return <form className="mb-section mb-compose mb-group-settings-form" onSubmit={save}>
  <fieldset disabled={saving}>
   <legend>Recebimento de anúncios</legend>
   <label className="mb-filter"><Checkbox checked={settings.enabled} onChange={e=>setSettings({...settings,enabled:e.currentTarget.checked})}/> Receber novas propostas neste grupo</label>
   <div className="mb-group-options" role="group" aria-label="Formatos aceitos">
    <Text variant="label">Formatos aceitos</Text>
    <div className="mb-group-options-grid">{formats.map(format=><label className="mb-filter" key={format.id}>
     <Checkbox checked={selectedFormats.includes(format.id)} onChange={e=>changeRules({formats:checkList(selectedFormats,format.id,e.currentTarget.checked),formatRestriction:false})}/>{format.label}
    </label>)}</div>
   </div>
   <div className="mb-group-options" role="group" aria-label="Categorias aceitas">
    <Text variant="label">Categorias aceitas</Text>
    <div className="mb-group-options-grid">{Object.entries(categoryLabels).map(([key,label])=><label className="mb-filter" key={key}>
     <Checkbox checked={rules.categories.includes(key as Category)} onChange={e=>onCategory(key as Category,e.currentTarget.checked)}/>{label}
    </label>)}</div>
   </div>
   <div className="mb-compose-field">
    <span>Categoria principal</span>
    <SearchSelect aria-label="Categoria principal" options={primaryOptions} value={primaryOptions.find(option=>option.value===settings.category)??null}
     optionValue={option=>option.value} label={option=>option.label} onChange={option=>{if(option)setSettings({...settings,category:option.value});}}/>
   </div>
  </fieldset>
  <fieldset disabled={saving}>
   <legend>Programação e frequência</legend>
   <Text tone="muted" variant="caption">Horário de Brasília. Use 24 como hora final para incluir até 23h59.</Text>
   <div className="mb-group-options-grid" role="group" aria-label="Dias de publicação">{days.map((label,day)=><label key={label} className="mb-filter">
    <Checkbox checked={rules.days.includes(day)} onChange={e=>changeRules({days:checkList(rules.days,day,e.currentTarget.checked)})}/>{label}
   </label>)}</div>
   <div className="mb-compose-fields">{limits.map(([key,label,min,max])=><label className="mb-compose-field" key={key}>
    {label}<input required type="number" min={min} max={max} value={Number.isFinite(rules[key])?rules[key]:''} onChange={e=>changeRules({[key]:e.currentTarget.valueAsNumber})}/>
   </label>)}</div>
  </fieldset>
  <fieldset disabled={saving}>
   <legend>Localização do público</legend>
   <div className="mb-compose-fields">{locationFields.map(([key,label,maxLength])=><label className="mb-compose-field" key={key}>
    <span>{label} <small className="mb-compose-optional">opcional</small></span>
    <input maxLength={maxLength} value={geo[key]??''} onChange={e=>setSettings({...settings,geo:{...geo,[key]:e.currentTarget.value}})}/>
   </label>)}</div>
  </fieldset>
  <fieldset disabled={saving}>
   <legend>Repasse e aprovação</legend>
   <div className="mb-compose-fields"><label className="mb-compose-field">
    Repasse mínimo por anúncio (R$)
    <input required type="number" min={0} max={100000} step="0.01" value={Number.isFinite(rules.minPayoutCents)?rules.minPayoutCents/100:''}
     onChange={e=>changeRules({minPayoutCents:Math.round(e.currentTarget.valueAsNumber*100)})}/>
   </label></div>
   <label className="mb-filter"><Checkbox checked={rules.exclusive} onChange={e=>changeRules({exclusive:e.currentTarget.checked})}/> Exigir exclusividade no dia da publicação</label>
   <label className="mb-filter"><Checkbox checked={rules.extraReview} onChange={e=>changeRules({extraReview:e.currentTarget.checked,...(e.currentTarget.checked?{autoApprove:false}:{})})}/> Exigir revisão adicional</label>
   <label className="mb-filter"><Checkbox checked={rules.autoApprove} onChange={e=>changeRules({autoApprove:e.currentTarget.checked,...(e.currentTarget.checked?{extraReview:false}:{})})}/> Aprovar automaticamente campanhas pré-pagas elegíveis</label>
  </fieldset>
  {error&&<SettingsError>{error}</SettingsError>}
  <div className="mb-actions"><Button type="submit" disabled={saving}>{saving?'Salvando…':!existing&&settings.enabled?'Ativar grupo e salvar':'Salvar configurações'}</Button></div>
 </form>;
}
