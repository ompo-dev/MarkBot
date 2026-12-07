import {expect,test} from "bun:test";
import {screenMedia} from "../services/media-screening";
const pixel=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG0kAAAAASUVORK5CYII=","base64");
test("PNG structural screening rejects oversized dimensions, truncation and trailing content",()=>{
 expect(()=>screenMedia(pixel,"image/png")).not.toThrow();
 const oversized=Buffer.from(pixel);oversized.writeUInt32BE(100000,16);
 expect(()=>screenMedia(oversized,"image/png")).toThrow("MEDIA_STRUCTURE_INVALID");
 expect(()=>screenMedia(pixel.subarray(0,20),"image/png")).toThrow();
 expect(()=>screenMedia(Buffer.concat([pixel,Buffer.from("fixture")]),"image/png")).toThrow();
 expect(()=>screenMedia(Buffer.from([255,216,255,217]),"image/jpeg")).toThrow();
 expect(()=>screenMedia(Buffer.from("0000ftyp0000"),"video/mp4")).toThrow();
});
