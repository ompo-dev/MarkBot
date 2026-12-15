import {expect,test} from "bun:test";
import {connectionInterval,createConnectionMonitor,qrNeedsDownload} from "../apps/web/connection-monitor";

test("stable and idle WhatsApp connections need only one status check per minute",()=>{
 for(const status of ["CONNECTED","IDLE","PAUSED","DISCONNECTED","FAILED"]){
  expect(connectionInterval({connections:[{status}]})).toBe(60000);
 }
 expect(connectionInterval({connections:[]})).toBe(60000);
 expect(connectionInterval({connections:[{status:"CONNECTED"},{status:"WAITING"}]})).toBe(1800);
 expect(connectionInterval({status:"RECONNECTING",pairing:true})).toBe(1800);
 expect(connectionInterval({status:"RECONNECTING"})).toBe(5000);
 expect(connectionInterval({status:"CONNECTED"},0,true)).toBe(1800);
 expect([1,2,3,4,5,6,10].map(n=>connectionInterval(null,n))).toEqual([2000,4000,8000,16000,32000,60000,60000]);
});
test("QR download is keyed by connection and opaque revision",()=>{
 expect(qrNeedsDownload(null,{id:"a",qrRevision:"one"})).toBe(true);
 expect(qrNeedsDownload("a:one",{id:"a",qrRevision:"one"})).toBe(false);
 expect(qrNeedsDownload("a:one",{id:"a",qrRevision:"two"})).toBe(true);
 expect(qrNeedsDownload("a:one",{id:"b",qrRevision:"one"})).toBe(true);
 expect(qrNeedsDownload("a:one",{id:"a"})).toBe(true);
});
test("monitor coalesces overlapping refreshes and queues one trailing action refresh",async()=>{
 let visible=true,calls=0;const releases:Array<(ms:number)=>void>=[];
 const monitor=createConnectionMonitor(()=>{calls++;return new Promise(resolve=>releases.push(resolve));},()=>visible);
 try{
  const first=monitor.wake();
  await monitor.wake();await monitor.wake(true);await monitor.wake(true);
  expect(calls).toBe(1);
  releases.shift()!(60000);await first;
  expect(calls).toBe(2);
  visible=false;monitor.pause();releases.shift()!(60000);await Promise.resolve();
  await monitor.wake(true);expect(calls).toBe(2);
  visible=true;const next=monitor.wake(true);expect(calls).toBe(3);
  releases.shift()!(60000);await next;
 }finally{monitor.stop();}
});
