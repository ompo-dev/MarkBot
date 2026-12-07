import React,{createContext,useContext,useEffect,useId,useState} from 'react';
import {createPortal} from 'react-dom';
import {useCompatibleRef} from './react-ref-compat';

const Context=createContext<any>(null);
const field=(o:any,k:any)=>typeof k==='function'?k(o):k?o?.[k]:o;
export function Root({options=[],optionValue,optionTextValue,optionLabel,itemComponent,onInputChange,onChange,onOpenChange,children,className,...rest}:any){
 const id=useId(),[query,setQuery]=useState(''),[active,setActive]=useState<string|null>(null);
 const items=options.map((rawValue:any)=>({rawValue,key:String(field(rawValue,optionValue)),textValue:String(field(rawValue,optionTextValue??optionLabel)??'')}));
 const choose=(item:any)=>{if(item)onChange?.(item.rawValue)};
 const context={id,items,query,active,setActive,itemComponent,choose,close:()=>onOpenChange?.(false),change:(v:string)=>{setQuery(v);setActive(null);onInputChange?.(v)}};
 useEffect(()=>{if(active!=null&&!items.some((i:any)=>i.key===active))setActive(null)},[active,options]);
 return <Context.Provider value={context}><div className={className}>{children}</div></Context.Provider>;
}
export function useComboboxContext(){const c=useContext(Context);return {...c,listState:()=>({selectionManager:()=>({setFocusedKey:(key:string)=>c?.setActive(key)})})}}
export function Input({as:Tag='input',ref,onKeyDown,...props}:any){
 const c=useContext(Context),domRef=useCompatibleRef(ref);
 return <Tag {...props} ref={domRef} role="combobox" aria-autocomplete="list" aria-expanded={true} aria-controls={c.id+'-list'} aria-activedescendant={c.active==null?undefined:c.id+'-'+c.active} value={c.query} onChange={(e:any)=>c.change(e.currentTarget.value)} onKeyDown={(e:any)=>{
  const i=c.items.findIndex((x:any)=>x.key===c.active);
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const n=c.items.length;if(n)c.setActive(c.items[(i<0?(e.key==='ArrowDown'?0:n-1):(i+(e.key==='ArrowDown'?1:-1)+n)%n)].key);return}
  if(e.key==='Enter'&&!e.isComposing&&c.items.length){e.preventDefault();c.choose(c.items[Math.max(0,i)]);return}
  if(e.key==='Escape'){e.preventDefault();c.close();return}onKeyDown?.(e);
 }}/>;
}
export function Listbox({children,...props}:any){const c=useContext(Context);return <ul {...props} id={c.id+'-list'} role="listbox">{children??c.items.map((item:any)=><React.Fragment key={item.key}>{c.itemComponent?.({item})}</React.Fragment>)}</ul>}
export function Item({item,children,...props}:any){const c=useContext(Context);const highlighted=c.active===item.key;return <li {...props} id={c.id+'-'+item.key} role="option" data-highlighted={highlighted?'':undefined} onPointerMove={()=>c.setActive(item.key)} onMouseDown={e=>e.preventDefault()} onClick={()=>c.choose(item)}>{children}</li>}
export const Control=(props:any)=><div {...props}/>;
export const Trigger=(props:any)=><button {...props}/>;
export const HiddenSelect=()=>null;
export const Portal=({mount,children}:any)=>createPortal(children,mount??document.body);
export const Content=(props:any)=><div {...props}/>;
export const Label=(props:any)=><label {...props}/>;
export const Description=(props:any)=><p {...props}/>;
export const ErrorMessage=(props:any)=><p role="alert" {...props}/>;
export const ItemLabel=(props:any)=><span {...props}/>;
export const ItemIndicator=(props:any)=><span {...props}/>;
export const Section=(props:any)=><li {...props}/>;
