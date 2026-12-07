import {expect,test} from "bun:test";
import {randomBytes} from "node:crypto";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {saveBackup,loadBackup,packBackup,unpackBackup} from "../services/backup-store";
test("persistent encrypted backup contains data and media, refuses overwrite and unsafe names",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"markbot-backup-fixture-")),key=randomBytes(32),path=join(dir,"fixture.mbk");
 const entries=[{name:"database.dump",bytes:Buffer.from("synthetic db")},{name:"media-fixture.png",bytes:Buffer.from("synthetic media")}];
 try{
  expect(await saveBackup(path,entries,key)).toBeGreaterThan(0);
  expect(await loadBackup(path,key)).toEqual(entries);
  await expect(saveBackup(path,entries,key)).rejects.toThrow();
  await expect(loadBackup(path,randomBytes(32))).rejects.toThrow();
  expect(()=>packBackup([{name:"../fixture",bytes:Buffer.alloc(0)}])).toThrow();
  expect(()=>packBackup([entries[0],entries[0]])).toThrow();
  const archive=JSON.parse(packBackup(entries).toString());archive.entries[0].sha256="0".repeat(64);
  expect(()=>unpackBackup(Buffer.from(JSON.stringify(archive)))).toThrow("BACKUP_INTEGRITY");
 }finally{key.fill(0);await rm(dir,{recursive:true,force:true});}
});
