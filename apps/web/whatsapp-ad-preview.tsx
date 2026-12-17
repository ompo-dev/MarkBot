import type {AdButton} from '../../packages/domain';
import React,{useRef,useState} from 'react';
import {Button} from './johnbot-ui-exports';
import {BubbleGroup,Bubble,BubbleContent} from './johnbot/src/components/molecules/bubble';
import {ArrowUpRight,CornerUpLeft,List,ChevronLeft,ChevronRight,X,Check,Copy} from 'lucide-react';

export type CreativePreview={text?:string;presentation?:string;format?:string;media?:{kind:'IMAGE'|'VIDEO';ref:string;demoImage?:string}[];actions?:string[];cardTexts?:string[];cardLinks?:string[];cardLabels?:string[];ctaLabel?:string;ctaCopyCode?:string;mixedButtons?:AdButton[];link?:string};
export function creativeFormat(v:CreativePreview){return v.presentation??(v.format==='CAROUSEL'?'CAROUSEL':v.media?.[0]?.kind??(v.link?'CTA':'TEXT'));}
type Media=NonNullable<CreativePreview['media']>[number];
type PreviewProps={creative:CreativePreview;id:string;scope:'proposal'|'campaign';at?:string};
type Interaction={kind:'list'}|{kind:'link';label:string;url:string}|{kind:'reply';label:string}|{kind:'copy';label:string;code:string};
// Only local presentation and interactions; never send, open destinations or mutate a campaign.
function MediaHeader({media,id,scope,card=false}:{media:Media;id:string;scope:PreviewProps['scope'];card?:boolean}){
 const [failed,setFailed]=useState(false);
 const src=media.demoImage??('/v1/dashboard/creative-media/'+scope+'/'+encodeURIComponent(id)+'/'+encodeURIComponent(media.ref));
 if(failed)return <div className="wa-media-unavailable">Mídia indisponível</div>;
 return <div className={'wa-media'+(card?' wa-card-media':'')}>{media.kind==='VIDEO'?<video controls playsInline preload="none" src={src} onError={()=>setFailed(true)}/>:<img src={src} alt="Imagem do anúncio" loading="lazy" onError={()=>setFailed(true)}/>}</div>;
}
// React nodes, not HTML injection. WhatsApp's inline emphasis and line breaks.
function MessageText({value}:{value:string}){
 const parts=value.split(/(```[\s\S]+?```|`[^\n`]+`|\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|https?:\/\/[^\s]+)/g);
 return <div className="wa-message-text">{parts.map((s,i)=>s.startsWith('```')&&s.endsWith('```')?<code key={i}>{s.slice(3,-3)}</code>:s.startsWith('`')&&s.endsWith('`')?<code key={i}>{s.slice(1,-1)}</code>:s.startsWith('*')&&s.endsWith('*')&&s.length>2?<strong key={i}>{s.slice(1,-1)}</strong>:s.startsWith('_')&&s.endsWith('_')&&s.length>2?<em key={i}>{s.slice(1,-1)}</em>:s.startsWith('~')&&s.endsWith('~')&&s.length>2?<s key={i}>{s.slice(1,-1)}</s>:/^https?:\/\//.test(s)?<span key={i} className="wa-inline-link">{s}</span>:s)}</div>;
}
export function WhatsAppAdPreview({creative:v,id,scope,at}:PreviewProps){
 const format=creativeFormat(v),media=v.media??[],actions=v.actions??[],text=v.text??'';
 const isCarousel=format==='CAROUSEL',isList=format==='LIST',isButtons=format==='BUTTONS',isCTA=format==='CTA';
 const asset=isCTA?media[0]:format==='IMAGE'||format==='VIDEO'?media.find(m=>m.kind===format):undefined;
 const body=isCarousel&&v.cardTexts?.[0]===text?'':text;
 const time=at&&!Number.isNaN(Date.parse(at))?new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(at)):null;
 const dialog=useRef<HTMLDialogElement>(null),rail=useRef<HTMLDivElement>(null);
 const [interaction,setInteraction]=useState<Interaction|null>(null),[selection,setSelection]=useState<number|null>(null),[copied,setCopied]=useState(false);
 function show(next:Interaction){setInteraction(next);setSelection(null);setCopied(false);dialog.current?.showModal();}
 function close(){dialog.current?.close();}
 const stamp=time&&<span className="wa-time">{time}</span>;
 const action=(label:string,kind:'link'|'reply'|'list'|'copy',url?:string)=><Button type="button" variant="ghost" className="wa-action" onClick={()=>show(kind==='link'?{kind,label,url:url??''}:kind==='list'?{kind}:kind==='copy'?{kind,label,code:url??''}:{kind,label})}>{kind==='link'?<ArrowUpRight size={17}/>:kind==='copy'?<Copy size={17}/>:kind==='list'?<List size={18}/>:<CornerUpLeft size={17}/>}<span>{label}</span></Button>;
 const message=(content:React.ReactNode,buttons?:React.ReactNode,header?:Media,heading?:string)=><Bubble align="start" variant="secondary" className="wa-bubble"><BubbleContent className="wa-bubble-content">{header&&<MediaHeader key={header.ref} media={header} id={id} scope={scope}/>}<div className="wa-body">{heading&&<strong className="wa-header-title">{heading}</strong>}{content}{!isCarousel&&stamp}</div>{buttons&&<div className="wa-actions">{buttons}</div>}</BubbleContent></Bubble>;
 return <div className="wa-preview" data-format={format}>
   <BubbleGroup className="wa-thread">
    {isCarousel?<>{body&&message(<MessageText value={body}/>)}<div className="wa-carousel-wrap"><div className="wa-carousel" ref={rail} tabIndex={0} aria-label="Cartões do carrossel">{media.map((m,i)=>{const url=v.cardLinks?.[i]??v.link;return <Bubble key={m.ref} align="start" variant="secondary" className="wa-bubble wa-card"><BubbleContent className="wa-bubble-content"><MediaHeader media={m} id={id} scope={scope} card/><div className="wa-body"><MessageText value={v.cardTexts?.[i]??text.slice(0,160)}/></div>{url&&<div className="wa-actions">{action(v.cardLabels?.[i]??'Ver detalhes','link',url)}</div>}</BubbleContent></Bubble>})}</div>{media.length>1&&<div className="wa-carousel-navigation"><Button type="button" variant="ghost" aria-label="Cartão anterior" onClick={()=>rail.current?.scrollBy({left:-242,behavior:'smooth'})}><ChevronLeft size={16}/></Button><Button type="button" variant="ghost" aria-label="Próximo cartão" onClick={()=>rail.current?.scrollBy({left:242,behavior:'smooth'})}><ChevronRight size={16}/></Button></div>}</div>{stamp&&<div className="wa-carousel-time">{stamp}</div>}</>:message(<MessageText value={text}/>,isButtons&&actions.length?actions.map((a,i)=><React.Fragment key={i}>{action(a,'reply')}</React.Fragment>):isList&&actions.length?action('Selecionar','list'):isCTA&&v.mixedButtons?.length?v.mixedButtons.map((b,i)=><React.Fragment key={i}>{b.type==='REPLY'?action(b.label,'reply'):b.type==='URL'?action(b.label,'link',b.url):action(b.label,'copy',b.code)}</React.Fragment>):isCTA&&v.ctaCopyCode?action(v.ctaLabel??'Copiar código','copy',v.ctaCopyCode):isCTA&&v.link?action(v.ctaLabel??'Abrir site','link',v.link):undefined,asset,(isButtons||isList||isCTA&&!asset)?'MarkBot':undefined)}
   </BubbleGroup>
   <dialog ref={dialog} className="wa-dialog" onClose={()=>{setInteraction(null);setSelection(null)}} aria-label={interaction?.kind==='list'?'Opções do anúncio':'Simulação de ação'} onClick={e=>{if(e.target===e.currentTarget)close()}}><div className="wa-sheet"><div className="wa-sheet-heading"><strong>{interaction?.kind==='list'?'Selecionar':interaction?.kind==='link'||interaction?.kind==='copy'?interaction.label:'Resposta rápida'}</strong><Button type="button" variant="ghost" aria-label="Fechar prévia" onClick={close}><X size={19}/></Button></div>{interaction?.kind==='list'?<><div className="wa-sheet-options"><span className="wa-muted">Opções</span>{actions.map((a,i)=><label key={i} className="wa-option"><span>{a}</span><input type="radio" name={'wa-option-'+id} checked={selection===i} onChange={()=>setSelection(i)}/></label>)}</div><Button className="wa-confirm" disabled={selection===null} onClick={()=>{setInteraction({kind:'reply',label:actions[selection!]})}}>Enviar <Check size={16}/></Button></>:interaction?.kind==='link'?<><p className="wa-destination">{interaction.url}</p><p className="wa-muted">Destino do botão. Nenhum site será aberto nesta prévia.</p><Button className="wa-confirm" onClick={close}>Fechar</Button></>:interaction?.kind==='copy'?<><p className="wa-muted">Conteúdo copiado pelo botão:</p><textarea aria-label="Código para copiar" className="mb-copy-code-preview" readOnly value={interaction.code} rows={3} onFocus={e=>e.currentTarget.select()}/><Button className="wa-confirm" onClick={async()=>{try{await navigator.clipboard.writeText(interaction.code);setCopied(true)}catch{setCopied(false)}}}>{copied?'Copiado!':'Copiar conteúdo'} <Copy size={16}/></Button><p className="wa-muted" role="status">{copied?'Conteúdo copiado.':'Você também pode selecionar o conteúdo manualmente.'} Nenhuma mensagem será enviada.</p></>:interaction?.kind==='reply'?<><p>{interaction.label}</p><p className="wa-muted">Simulação da resposta. Nenhuma mensagem foi enviada.</p><Button className="wa-confirm" onClick={close}>OK</Button></>:null}</div></dialog>
 </div>;
}
