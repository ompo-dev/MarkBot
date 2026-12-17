import {expect,test} from "bun:test";
import {BrazilianLocations} from "../services/brazilian-locations";

test("city lookup uses the IBGE mirror on provider failure and caches each state",async()=>{
 const requests:string[]=[];
 const provider=new BrazilianLocations(async input=>{
  const url=new URL(input);
  requests.push(url.host);
  if(url.hostname==="servicodados.ibge.gov.br")return new Response(null,{status:503});
  expect(url.pathname).toBe("/api/ibge/municipios/v1/RS");
  return Response.json([{codigo_ibge:"4309209",nome:"GRAVATAÍ"},{codigo_ibge:"4305108",nome:"CAXIAS DO SUL"}]);
 },{});
 const expected=[{id:4309209,name:"Gravataí"},{id:4305108,name:"Caxias do Sul"}];
 expect(await Promise.all([provider.cities("RS"),provider.cities("Rio Grande do Sul")])).toEqual([expected,expected]);
 expect(requests).toEqual(["servicodados.ibge.gov.br","brasilapi.com.br"]);
 await expect(provider.cities("XX")).rejects.toThrow("INVALID_BRAZIL_STATE");
});

test("postal lookup prefers contracted Correios and uses the public lookup when necessary",async()=>{
 const credentials={MARKBOT_CORREIOS_USER:"example",MARKBOT_CORREIOS_ACCESS_CODE:"local-test",MARKBOT_CORREIOS_CONTRACT:"12345"};
 let authCalls=0;
 const service=new BrazilianLocations(async (input,options)=>{
  const url=new URL(input);
  if(url.pathname==="/token/v1/autentica/contrato"){
   authCalls++;
   expect(JSON.parse(String(options?.body))).toEqual({numero:"12345"});
   expect(new Headers(options?.headers).get("Authorization")).toBe("Basic "+Buffer.from("example:local-test").toString("base64"));
   return Response.json({token:"fixture"});
  }
  if(url.pathname==="/cp/v2/enderecos/01001000"){
   expect(new Headers(options?.headers).get("Authorization")).toBe("Bearer fixture");
   return Response.json({uf:"SP",localidade:"SAO PAULO",bairro:"Sé",logradouro:"Praça da Sé"});
  }
  if(url.hostname==="servicodados.ibge.gov.br")return Response.json([{id:3550308,nome:"São Paulo"}]);
  if(url.hostname==="viacep.com.br")return Response.json({uf:"SP",localidade:"São Paulo",ibge:"3550308"});
  return new Response(null,{status:503});
 },credentials);
 expect(await service.postalCode("01001000")).toEqual({state:"SP",city:"São Paulo",neighborhood:"Sé",street:"Praça da Sé",source:"correios"});
 expect(await service.postalCode("01000000")).toEqual({state:"SP",city:"São Paulo",neighborhood:"",street:"",source:"viacep"});
 expect(authCalls).toBe(1);
 await expect(service.postalCode("01001")).rejects.toThrow("INVALID_POSTAL_CODE");
 const missing=new BrazilianLocations(async()=>Response.json({erro:"true"}),{});
 await expect(missing.postalCode("99999999")).rejects.toThrow("POSTAL_CODE_NOT_FOUND");
});
