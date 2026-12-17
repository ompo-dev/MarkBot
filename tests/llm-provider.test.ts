import {expect,test} from "bun:test";
import {DeepSeek} from "../packages/conversations/deepseek";
import {Gemini} from "../packages/conversations/gemini";
import {defaultFlowProvider,guideTurn,publicDraft} from "../services/whatsapp-connector/flow-ai";

test("DeepSeek uses server-only credentials, JSON mode and the documented API endpoint",async()=>{
 const old=process.env.DEEPSEEK_MODEL;process.env.DEEPSEEK_MODEL="deepseek-flash";
 try{
  const client=new DeepSeek((async(url:unknown,init:RequestInit)=>{
   expect(url).toBe("https://api.deepseek.com/chat/completions");
   expect(new Headers(init.headers).get("Authorization")).toBe("Bearer fixture-only");
   const payload=JSON.parse(String(init.body));expect(payload.model).toBe("deepseek-flash");expect(payload.response_format.type).toBe("json_object");
   expect(payload.messages[0].content).toContain("Contrato JSON");expect(payload.messages[1].content).toContain("campanha");
   return Response.json({choices:[{message:{content:'{"kind":"FLOW"}'}}]});
  }) as typeof fetch,()=> "fixture-only");
  expect(await client.generate("Atenda em JSON",{request:"campanha"},{type:"object"})).toEqual({kind:"FLOW"});
 }finally{if(old===undefined)delete process.env.DEEPSEEK_MODEL;else process.env.DEEPSEEK_MODEL=old;}
});
test("provider selection and privacy allowlist keep credentials and private metadata out of model input",async()=>{
 const old=process.env.MARKBOT_LLM_PROVIDER;
 try{
  process.env.MARKBOT_LLM_PROVIDER="deepseek";expect(defaultFlowProvider()).toBeInstanceOf(DeepSeek);
  process.env.MARKBOT_LLM_PROVIDER="gemini";expect(defaultFlowProvider()).toBeInstanceOf(Gemini);
  expect(publicDraft({text:"Pão fresco",category:"FOOD",ctaCopyCode:"private",media:[{ref:"secret"}],identity:"owner",pending_code:"12345678",link:"https://example.com",title:"senha 1234"})).toEqual({text:"Pão fresco",category:"FOOD",link:"https://example.com"});
  let calls=0;const provider={generate:async()=>{calls++;return {kind:"QUESTION",reply:"Como posso ajudar?"}}};
  expect(await guideTurn(provider,"minha senha é 1234",null,"ROOT",{},[])).toBeNull();
  expect(await guideTurn(provider,"minha chave Pix",null,"ROOT",{},[])).toBeNull();
  expect(calls).toBe(0);
  expect((await guideTurn(provider,"Quais formatos existem?",null,"ROOT",{},[]))?.kind).toBe("QUESTION");
  expect(calls).toBe(1);
 }finally{if(old===undefined)delete process.env.MARKBOT_LLM_PROVIDER;else process.env.MARKBOT_LLM_PROVIDER=old;}
});
