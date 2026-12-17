import {z} from "zod";
import {DomainError,requireThat} from "../packages/domain";
import {brazilianState,normalizeLocation} from "../packages/domain/brazil";

const municipality=z.object({id:z.number().int(),nome:z.string().trim().min(1).max(80)});
const mirroredMunicipality=z.object({codigo_ibge:z.coerce.number().int(),nome:municipality.shape.nome});
const address=z.object({
  uf:z.string().length(2),
  localidade:z.string().trim().min(1).max(80),
  bairro:z.string().trim().max(80).nullish(),
  logradouro:z.string().trim().max(150).nullish(),
  ibge:z.coerce.number().int().optional(),
});
export type Municipality={id:number;name:string};
export type PostalAddress={state:string;city:string;neighborhood:string;street:string;source:"correios"|"viacep"};
type Cached<T>={until:number;value:Promise<T>};
const lowerCaseParts=new Set(["da","das","de","do","dos","e"]);
const municipalityName=(name:string)=>name.toLocaleLowerCase("pt-BR").replace(/(^|[\s'-])(\p{L}+)/gu,(part,separator:string,word:string)=>
  separator&&lowerCaseParts.has(word)?part:separator+word[0].toLocaleUpperCase("pt-BR")+word.slice(1));

export class BrazilianLocations {
  private municipalities=new Map<string,Cached<Municipality[]>>();
  private token?:Cached<string>;

  constructor(private http:(url:string,init?:RequestInit)=>Promise<Response>=fetch,private env:NodeJS.ProcessEnv=process.env){}

  async cities(state:string){
    const uf=brazilianState(state)?.uf;
    requireThat(uf,"INVALID_BRAZIL_STATE",400);
    const current=this.municipalities.get(uf);
    if(current&&current.until>Date.now())return current.value;
    const value=this.listCities(uf).catch(()=>{
      this.municipalities.delete(uf);
      throw new DomainError("CITY_DIRECTORY_UNAVAILABLE",503);
    });
    this.municipalities.set(uf,{until:Date.now()+86400000,value});
    return value;
  }

  private async listCities(uf:string):Promise<Municipality[]>{
    try{
      const response=await this.http("https://servicodados.ibge.gov.br/api/v1/localidades/estados/"+uf+"/municipios?orderBy=nome",{
        signal:AbortSignal.timeout(2000),
      });
      if(!response.ok)throw Error("IBGE_REQUEST_FAILED");
      return z.array(municipality).min(1).max(1000).parse(await response.json()).map(city=>({id:city.id,name:city.nome}));
    }catch{
      const response=await this.http("https://brasilapi.com.br/api/ibge/municipios/v1/"+uf,{
        signal:AbortSignal.timeout(4000),
      });
      if(!response.ok)throw Error("CITY_MIRROR_REQUEST_FAILED");
      return z.array(mirroredMunicipality).min(1).max(1000).parse(await response.json()).map(city=>({id:city.codigo_ibge,name:municipalityName(city.nome)}));
    }
  }

  private correiosToken(user:string,code:string,contract:string){
    if(this.token&&this.token.until>Date.now())return this.token.value;
    const value=this.http("https://api.correios.com.br/token/v1/autentica/contrato",{
      method:"POST",
      headers:{Authorization:"Basic "+Buffer.from(user+":"+code).toString("base64"),"Content-Type":"application/json"},
      body:JSON.stringify({numero:contract}),signal:AbortSignal.timeout(2500),
    }).then(async response=>{
      if(!response.ok)throw Error("CORREIOS_AUTH_UNAVAILABLE");
      return z.object({token:z.string().min(1)}).parse(await response.json()).token;
    }).catch(error=>{this.token=undefined;throw error;});
    this.token={until:Date.now()+5*60*1000,value};
    return value;
  }

  async postalCode(cep:string):Promise<PostalAddress>{
    requireThat(/^\d{8}$/.test(cep),"INVALID_POSTAL_CODE",400);
    const {MARKBOT_CORREIOS_USER:user,MARKBOT_CORREIOS_ACCESS_CODE:code,MARKBOT_CORREIOS_CONTRACT:contract}=this.env;
    let found:z.infer<typeof address>|undefined;
    let source:PostalAddress["source"]="viacep";
    if(user&&code&&contract){
      try{
        const token=await this.correiosToken(user,code,contract);
        const response=await this.http("https://api.correios.com.br/cp/v2/enderecos/"+cep,{
          headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(2500),
        });
        if(response.status===401)this.token=undefined;
        if(response.ok){found=address.parse(await response.json());source="correios";}
      }catch{/* Use the public lookup when the contracted service is unavailable. */}
    }
    if(!found){
      let response:Response;
      let data:unknown;
      try{
        response=await this.http("https://viacep.com.br/ws/"+cep+"/json/",{signal:AbortSignal.timeout(4500)});
        data=response.ok?await response.json():null;
      }catch{throw new DomainError("POSTAL_LOOKUP_UNAVAILABLE",503);}
      const missing=z.object({erro:z.union([z.literal(true),z.literal("true")])}).safeParse(data).success;
      if(response.status===404||missing)throw new DomainError("POSTAL_CODE_NOT_FOUND",404);
      const parsed=address.safeParse(data);
      requireThat(parsed.success,"POSTAL_LOOKUP_UNAVAILABLE",503);
      found=parsed.data;
    }
    const uf=brazilianState(found.uf)?.uf;
    requireThat(uf,"POSTAL_LOOKUP_UNAVAILABLE",503);
    const cities=await this.cities(uf).catch(()=>[]);
    const exact=cities.find(city=>city.id===found.ibge)||cities.find(city=>normalizeLocation(city.name)===normalizeLocation(found.localidade));
    return {
      state:uf,city:exact?.name??found.localidade,neighborhood:found.bairro??"",street:found.logradouro??"",source,
    };
  }
}
