import {expect,test} from "bun:test";
import {randomBytes} from "node:crypto";
import {sealBackup,openBackup} from "../services/backup-envelope";
test("encrypted backup roundtrip and integrity verification",()=>{
 const key=randomBytes(32),data=Buffer.from("synthetic database fixture");
 const encrypted=sealBackup(data,key);
 expect(openBackup(encrypted,key)).toEqual(data);
 expect(sealBackup(data,key)).not.toEqual(encrypted);
 expect(()=>openBackup(encrypted,randomBytes(32))).toThrow();
 const corrupted=Buffer.from(encrypted);corrupted[corrupted.length-1]^=1;
 expect(()=>openBackup(corrupted,key)).toThrow();
 expect(()=>openBackup(encrypted.subarray(0,20),key)).toThrow();
});
