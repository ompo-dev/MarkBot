import {readFile} from "node:fs/promises";
import {z} from "zod";
import {requireThat,DomainError} from "../domain";
export async function geminiKey(){if(process.env.GEMINI_API_KEY)return process.env.GEMINI_API_KEY;try{return (await readFile(process.env.GEMINI_KEY_FILE??".data/gemini.key","utf8")).trim()}catch{return ""}}
export const modelName=()=>process.env.GEMINI_MODEL??"gemini-3.1-flash-lite";
export class Gemini {
 constructor(private http:typeof fetch=fetch,private key=geminiKey,private timeoutMs=25000){}
 async generate(system:string,input:object,responseJsonSchema?:object){
 const key=await this.key();requireThat(key,"GEMINI_NOT_CONFIGURED",503);
 const models=[...new Set([modelName(),process.env.GEMINI_FALLBACK_MODEL??"gemini-3.5-flash-lite"])];
 for(const [index,model] of models.entries()){
 try{return await this.request(key,model,system,input,responseJsonSchema)}catch(e){
  const recoverable=e instanceof DomainError&&["GEMINI_HTTP_429","GEMINI_HTTP_503","GEMINI_HTTP_502","GEMINI_HTTP_404"].includes(e.code)||e instanceof Error&&["TimeoutError","AbortError"].includes(e.name);
  if(!recoverable||index===models.length-1)throw e;
 }}
 throw new Error("GEMINI_UNAVAILABLE");
 }
 private async request(key:string,model:string,system:string,input:object,responseJsonSchema?:object){
 requireThat(/^gemini-[a-z0-9.\-]+$/.test(model),"GEMINI_MODEL_INVALID");
 const r=await this.http("https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent",{method:"POST",headers:{"x-goog-api-key":key,"Content-Type":"application/json"},redirect:"error",signal:AbortSignal.timeout(this.timeoutMs),body:JSON.stringify({systemInstruction:{parts:[{text:system}]},contents:[{role:"user",parts:[{text:JSON.stringify(input)}]}],generationConfig:{responseMimeType:"application/json",...(responseJsonSchema?{responseJsonSchema}:{}),maxOutputTokens:4096,temperature:0.4}})});
 requireThat(r.ok,"GEMINI_HTTP_"+r.status,502);
 const b=z.object({candidates:z.array(z.object({content:z.object({parts:z.array(z.object({text:z.string().optional(),thought:z.boolean().optional()}))})})).min(1)}).parse(await r.json());
 const raw=b.candidates[0].content.parts.filter(p=>!p.thought).map(p=>p.text??"").join("");
 return JSON.parse(raw);
 }
}

