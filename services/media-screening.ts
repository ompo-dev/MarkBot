import {DomainError} from "../packages/domain";
// Additional structural checks, not an antivirus or full decoder.
const invalid=()=>{throw new DomainError("MEDIA_STRUCTURE_INVALID",400)};
function dimensions(w:number,h:number){if(!w||!h||w>8192||h>8192||w*h>32_000_000)invalid();}
export function screenMedia(data:Buffer,mime:string){
 if(mime==="image/png"){
  if(data.length<45||!data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))invalid();
  let offset=8,count=0,header=false,image=false,ended=false;
  while(offset+12<=data.length){
   if(++count>4096)invalid();
   const size=data.readUInt32BE(offset),type=data.toString("ascii",offset+4,offset+8),end=offset+12+size;
   if(end>data.length||!(/^[A-Za-z]{4}$/.test(type)))invalid();
   if(!header){if(type!=="IHDR"||size!==13)invalid();dimensions(data.readUInt32BE(offset+8),data.readUInt32BE(offset+12));header=true;}
   else if(type==="IHDR")invalid();
   if(type==="IDAT"&&size>0)image=true;
   if(type==="IEND"){if(size!==0||end!==data.length)invalid();ended=true;break;}
   offset=end;
  }
  if(!header||!image||!ended)invalid();
 }else if(mime==="image/jpeg"){
  if(data.length<16||data[0]!==255||data[1]!==216||data.at(-2)!==255||data.at(-1)!==217)invalid();
  let p=2,frame=false,scan=false,count=0;
  while(p<data.length-2){
   if(++count>4096||data[p++]!==255)invalid();
   while(data[p]===255)p++;
   const marker=data[p++];if(p+2>data.length)invalid();
   const size=data.readUInt16BE(p);if(size<2||p+size>data.length)invalid();
   if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)){if(size<8)invalid();dimensions(data.readUInt16BE(p+5),data.readUInt16BE(p+3));frame=true;}
   if(marker===0xda){scan=true;break;}p+=size;
  }
  if(!frame||!scan)invalid();
 }else if(mime==="video/mp4"){
  let offset=0,count=0,ftyp=false,media=false,meta=false;
  while(offset<data.length){
   if(++count>4096||offset+8>data.length)invalid();
   let size=data.readUInt32BE(offset),head=8;
   const type=data.toString("ascii",offset+4,offset+8);
   if(size===1){if(offset+16>data.length)invalid();const large=data.readBigUInt64BE(offset+8);if(large>BigInt(data.length))invalid();size=Number(large);head=16;}
   if(size===0)size=data.length-offset;
   if(size<head||offset+size>data.length)invalid();
   if(offset===0){if(type!=="ftyp"||size<head+8)invalid();ftyp=true;}
   if(type==="mdat"&&size>head)media=true;if(type==="moov"&&size>head)meta=true;offset+=size;
  }
  if(!ftyp||!media||!meta)invalid();
 }else invalid();
}
