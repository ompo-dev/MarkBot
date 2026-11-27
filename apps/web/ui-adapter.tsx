import React from "react";
import {createRoot,type Root} from "react-dom/client";
import {flushSync} from "react-dom";
import {Button} from "./johnbot/src/components/atoms/button";
import {Card,Spinner} from "./johnbot/src/components/atoms/surface";
import {Badge} from "./johnbot/src/components/atoms/badge";
import {Checkbox} from "./johnbot/src/components/atoms/checkbox";
import {Input,NativeSelect} from "./johnbot/src/components/molecules/form";
// Existing MarkBot controllers own their DOM fields. Each island uses the original JohnBot component,
// not a recreated markup or class-name imitation. Keep each React root attached to its host.
const roots=new Map<HTMLElement,Root>();
function mount(jsx:React.ReactNode){
 const host=document.createElement("span");host.className="johnbot-mount";
 const root=createRoot(host);roots.set(host,root);
 flushSync(()=>root.render(jsx));
 return {host,element:host.firstElementChild as HTMLElement};
}
function propsOf(el:HTMLElement){
 const p:Record<string,any>={};
 for(const a of el.attributes){const k=a.name==="class"?"className":a.name==="for"?"htmlFor":a.name==="autocomplete"?"autoComplete":a.name==="tabindex"?"tabIndex":a.name;
  if(["hidden","disabled","required","multiple"].includes(k))p[k]=true;
  else if(k==="checked")p.defaultChecked=true;
  else if(k==="value")p.defaultValue=a.value;
  else p[k]=a.value;
 }
 return p;
}
function childrenOf(el:Element):React.ReactNode[]{
 return Array.from(el.childNodes).map((node,n)=>{
  if(node.nodeType===Node.TEXT_NODE)return node.textContent;
  if(!(node instanceof Element))return null;
  const props:Record<string,any>={key:n};for(const a of node.attributes){const k=a.name==="class"?"className":a.name==="viewbox"?"viewBox":a.name==="stroke-width"?"strokeWidth":a.name==="stroke-linecap"?"strokeLinecap":a.name==="stroke-linejoin"?"strokeLinejoin":a.name;props[k]=a.value;}
  return React.createElement(node.localName,props,...childrenOf(node));
 });
}
export function createButton(text:string,secondary=true,type:"button"|"submit"="button"){
 const {host,element}=mount(<Button variant={secondary?"secondary":"default"} className={secondary?"secondary":undefined} type={type}>{text}</Button>);
 return {host,button:element as HTMLButtonElement};
}
export function createInput(type="text"){
 const {host,element}=mount(type==="checkbox"?<Checkbox/>:<Input type={type}/>);
 return {host,input:(type==="checkbox"?element.querySelector("input"):element) as HTMLInputElement};
}
export function installJohnBotUI(){
 // Card has no child state; controllers continue managing the existing subtree.
 for(const el of document.querySelectorAll<HTMLElement>(".card")){
  const {host,element}=mount(<Card {...propsOf(el)}/>);host.classList.add("johnbot-card-mount");el.replaceWith(host);element.append(...Array.from(el.childNodes));
 }
 for(const el of document.querySelectorAll<HTMLButtonElement>("button")){
  const {host}=mount(<Button {...propsOf(el)} type={el.getAttribute("type")??(el.closest("form")?"submit":"button")} variant={el.classList.contains("secondary")?"secondary":"default"}>{childrenOf(el)}</Button>);el.replaceWith(host);
 }
 for(const el of document.querySelectorAll<HTMLElement>(".badge")){
  const {host}=mount(<Badge {...propsOf(el)} variant="outline">{el.textContent}</Badge>);el.replaceWith(host);
 }
 for(const el of document.querySelectorAll<HTMLInputElement>("input")){
  const {host}=mount(el.type==="checkbox"?<Checkbox {...propsOf(el)}/>:<Input {...propsOf(el)}/>);el.replaceWith(host);
 }
 for(const el of document.querySelectorAll<HTMLSelectElement>("select")){
  const {host}=mount(<NativeSelect {...propsOf(el)} defaultValue={el.value}>{childrenOf(el)}</NativeSelect>);el.replaceWith(host);
 }
 for(const el of document.querySelectorAll<HTMLElement>(".qr-spinner")){const {host}=mount(<Spinner size="lg" label="Carregando"/>);el.replaceWith(host);}
 new MutationObserver(()=>{for(const [host,root] of roots)if(!host.isConnected){roots.delete(host);root.unmount();}}).observe(document.body,{subtree:true,childList:true});
}
