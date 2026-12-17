import {readFile} from "node:fs/promises";
import {z} from "zod";
import {requireThat,DomainError} from "../domain";
export async function geminiKey(){if(process.env.GEMINI_API_KEY)return process.env.GEMINI_API_KEY;try{return (await readFile(process.env.GEMINI_KEY_FILE??".data/gemini.key","utf8")).trim()}catch{return ""}}
export const modelName=()=>process.env.GEMINI_MODEL??"gemini-3.1-flash-lite";
export const geminiModels=()=>[...new Set([modelName(),...(process.env.GEMINI_TEXT_MODELS??process.env.GEMINI_FALLBACK_MODEL??"gemini-3.5-flash-lite").split(",").map(x=>x.trim()).filter(Boolean)])].filter(x=>/^gemini-[a-z0-9.\-]+$/.test(x));
type QuotaState={minute:number[];day:number[];blockedUntil:number;failures:number};
// Shared across Gemini instances in the single persistent daemon. Reserve
// before awaiting HTTP so concurrent users cannot overshoot the local budget.
export class GeminiQuota {
 private models=new Map<string,QuotaState>();
 constructor(private clock=Date.now){}
 private state(model:string){let s=this.models.get(model);if(!s){s={minute:[],day:[],blockedUntil:0,failures:0};this.models.set(model,s);}return s;}
 private limit(name:string,fallback:number){const n=Number(process.env[name]??fallback);return Number.isInteger(n)&&n>0?n:fallback;}
 reserve(model:string){const now=this.clock(),s=this.state(model);s.minute=s.minute.filter(t=>t>now-60000);s.day=s.day.filter(t=>t>now-86400000);if(s.blockedUntil>now||s.minute.length>=this.limit("GEMINI_RPM_PER_MODEL",15)||s.day.length>=this.limit("GEMINI_RPD_PER_MODEL",500))return false;s.minute.push(now);s.day.push(now);return true;}
 success(model:string){this.state(model).failures=0;}
 block(model:string,status:number,retryMs=0){const s=this.state(model);s.failures++;const base=status===429?60000:status===404?300000:5000;const delay=Math.max(retryMs,Math.min(300000,base*2**Math.min(s.failures-1,5)));s.blockedUntil=Math.max(s.blockedUntil,this.clock()+delay);}
}
const sharedQuota=new GeminiQuota();
class GeminiHttpError extends DomainError{constructor(public httpStatus:number,public retryMs:number){super("GEMINI_HTTP_"+httpStatus,502);}}
export class Gemini {
 constructor(private http:typeof fetch=fetch,private key=geminiKey,private timeoutMs=25000,private quota=sharedQuota){}
 async generate(system:string,input:object,responseJsonSchema?:object){
 const key=await this.key();requireThat(key,"GEMINI_NOT_CONFIGURED",503);
 const models=geminiModels();let last:unknown;
 for(const model of models){
 if(!this.quota.reserve(model))continue;
 try{const result=await this.request(key,model,system,input,responseJsonSchema);this.quota.success(model);return result;}catch(e){
  const recoverable=e instanceof GeminiHttpError&&[429,500,502,503,504,404].includes(e.httpStatus)||e instanceof Error&&["TimeoutError","AbortError","TypeError","SyntaxError","ZodError"].includes(e.name);
  if(!recoverable)throw e;
  this.quota.block(model,e instanceof GeminiHttpError?e.httpStatus:503,e instanceof GeminiHttpError?e.retryMs:0);last=e;
  console.warn("[markbot:gemini] model temporarily unavailable",model,e instanceof GeminiHttpError?e.httpStatus:e instanceof Error?e.name:"UNKNOWN");
 }}
 throw last??new DomainError("GEMINI_MODELS_BUSY",503);
 }
 private async request(key:string,model:string,system:string,input:object,responseJsonSchema?:object){
 requireThat(/^gemini-[a-z0-9.\-]+$/.test(model),"GEMINI_MODEL_INVALID");
 const r=await this.http("https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent",{method:"POST",headers:{"x-goog-api-key":key,"Content-Type":"application/json"},redirect:"error",signal:AbortSignal.timeout(this.timeoutMs),body:JSON.stringify({systemInstruction:{parts:[{text:system}]},contents:[{role:"user",parts:[{text:JSON.stringify(input)}]}],generationConfig:{responseMimeType:"application/json",...(responseJsonSchema?{responseJsonSchema}:{}),maxOutputTokens:4096,temperature:0.4}})});
 if(!r.ok){const header=r.headers.get("retry-after");let retryMs=header?(Number.isFinite(Number(header))?Number(header)*1000:Math.max(0,Date.parse(header)-Date.now())):0;
  if(r.status===429||r.status===503){try{const body=await r.json() as {error?:{details?:{retryDelay?:string}[]}};for(const detail of body.error?.details??[]){const n=/^(\d+(?:\.\d+)?)s$/.exec(detail.retryDelay??"");if(n)retryMs=Math.max(retryMs,Number(n[1])*1000);}}catch{}}
  throw new GeminiHttpError(r.status,Number.isFinite(retryMs)?Math.max(0,retryMs):0);}
 const b=z.object({candidates:z.array(z.object({content:z.object({parts:z.array(z.object({text:z.string().optional(),thought:z.boolean().optional()}))})})).min(1)}).parse(await r.json());
 const raw=b.candidates[0].content.parts.filter(p=>!p.thought).map(p=>p.text??"").join("");
 return JSON.parse(raw);
 }
}

