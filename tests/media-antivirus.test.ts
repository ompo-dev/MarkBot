import {expect,test} from "bun:test";
import {scanMedia} from "../services/media-antivirus";
test("mandatory local media scanner fails closed without configured service",async()=>{
 const old=process.env.MARKBOT_ANTIVIRUS_REQUIRED,socket=process.env.MARKBOT_CLAMD_SOCKET;
 try{
  process.env.MARKBOT_ANTIVIRUS_REQUIRED="true";delete process.env.MARKBOT_CLAMD_SOCKET;
  await expect(scanMedia(Buffer.from("benign fixture"))).rejects.toThrow("MEDIA_SCANNER_UNAVAILABLE");
  await expect(scanMedia(Buffer.from("benign fixture"),"/nonexistent-markbot-fixture.sock")).rejects.toThrow("MEDIA_SCANNER_UNAVAILABLE");
 }finally{
  if(old===undefined)delete process.env.MARKBOT_ANTIVIRUS_REQUIRED;else process.env.MARKBOT_ANTIVIRUS_REQUIRED=old;
  if(socket===undefined)delete process.env.MARKBOT_CLAMD_SOCKET;else process.env.MARKBOT_CLAMD_SOCKET=socket;
 }
});
