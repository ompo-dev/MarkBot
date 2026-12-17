import {z} from "zod";
import {requireThat} from "../domain";

// JSON mode is portable across providers. Validation and execution remain local.
export class DeepSeek {
 constructor(private http:typeof fetch=fetch,private key=()=>process.env.DEEPSEEK_API_KEY??"",private timeoutMs=12000){}
 async generate(system:string,input:object,responseJsonSchema?:object){
  const key=this.key(),model=process.env.DEEPSEEK_MODEL??"deepseek-flash";
  requireThat(key,"DEEPSEEK_NOT_CONFIGURED",503);
  requireThat(/^deepseek-[a-z0-9.\-]+$/.test(model),"DEEPSEEK_MODEL_INVALID");
  const r=await this.http("https://api.deepseek.com/chat/completions",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},redirect:"error",signal:AbortSignal.timeout(this.timeoutMs),body:JSON.stringify({model,messages:[{role:"system",content:system+"\nResponda exclusivamente em JSON."+ (responseJsonSchema?"\nContrato JSON: "+JSON.stringify(responseJsonSchema):"")},{role:"user",content:JSON.stringify(input)}],response_format:{type:"json_object"},thinking:{type:"disabled"},max_tokens:2048,temperature:0.3})});
  requireThat(r.ok,"DEEPSEEK_HTTP_"+r.status,502);
  const body=z.object({choices:z.array(z.object({message:z.object({content:z.string().min(1)})})).min(1)}).parse(await r.json());
  return JSON.parse(body.choices[0].message.content);
 }
}
