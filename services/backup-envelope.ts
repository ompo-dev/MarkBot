import {createCipheriv,createDecipheriv,randomBytes} from "node:crypto";
const magic=Buffer.from("MBK1");
export function sealBackup(bytes:Uint8Array,key:Uint8Array){
 if(key.byteLength!==32)throw Error("BACKUP_KEY_LENGTH");
 const nonce=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,nonce);
 cipher.setAAD(magic);
 const payload=Buffer.concat([cipher.update(bytes),cipher.final()]);
 return Buffer.concat([magic,nonce,cipher.getAuthTag(),payload]);
}
export function openBackup(bytes:Uint8Array,key:Uint8Array){
 const b=Buffer.from(bytes);
 if(key.byteLength!==32||b.length<32||!b.subarray(0,4).equals(magic))throw Error("INVALID_BACKUP");
 const decipher=createDecipheriv("aes-256-gcm",key,b.subarray(4,16));
 decipher.setAAD(magic);decipher.setAuthTag(b.subarray(16,32));
 return Buffer.concat([decipher.update(b.subarray(32)),decipher.final()]);
}
