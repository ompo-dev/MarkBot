import {createCipheriv,createDecipheriv,hkdfSync,randomBytes} from "node:crypto";

export function cloudKey(value:string|undefined,purpose:string){
 if(!value||!/^[a-f0-9]{64}$/.test(value))throw Error("CLOUD_KEY_REQUIRED");
 return Buffer.from(hkdfSync("sha256",Buffer.from(value,"hex"),Buffer.from("markbot-cloud-v1"),Buffer.from(purpose),32));
}
export function sealCloud(key:Buffer,aad:string,value:unknown){
 const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,iv);
 cipher.setAAD(Buffer.from(aad));
 const data=Buffer.concat([cipher.update(JSON.stringify(value)),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),data]).toString("base64");
}
export function openCloud<T>(key:Buffer,aad:string,value:string):T{
 const data=Buffer.from(value,"base64");
 if(data.length<29)throw Error("INVALID_ENVELOPE");
 const cipher=createDecipheriv("aes-256-gcm",key,data.subarray(0,12));
 cipher.setAAD(Buffer.from(aad));cipher.setAuthTag(data.subarray(12,28));
 return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString("utf8")) as T;
}
