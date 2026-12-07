import {expect,test} from "bun:test";
import {checkJsonShape,readBoundedBody,secureEqual} from "../services/request-security";
import {Creative,Geo,Rules} from "../packages/domain";
test("deterministic generated inputs never escape schema or shape checks",()=>{
 let seed=20261207;const rnd=(n:number)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n};
 const atoms:unknown[]=[null,true,false,0,-1,1e100,"", "fixture",[],{}, "é", "x".repeat(3001)];
 const generate=(depth:number):unknown=>depth===0||rnd(3)===0?atoms[rnd(atoms.length)]:rnd(2)?Array.from({length:rnd(6)},()=>generate(depth-1)):{text:generate(depth-1),geo:generate(depth-1),media:generate(depth-1)};
 for(let i=0;i<1000;i++){
  const value=generate(4);checkJsonShape(value);
  for(const schema of [Creative,Geo,Rules]){
   const r=schema.safeParse(value);expect(typeof r.success).toBe("boolean");
  }
 }
});
test("streaming body boundaries apply without trusting a length header",async()=>{
 for(const n of [0,1,255,256]){
  const r=new Request("http://fixture.invalid",{method:"POST",body:new Uint8Array(n)});
  expect((await readBoundedBody(r,256)).byteLength).toBe(n);
 }
 const r=new Request("http://fixture.invalid",{method:"POST",body:new Uint8Array(257)});
 await expect(readBoundedBody(r,256)).rejects.toThrow("PAYLOAD_TOO_LARGE");
});
test("constant comparison handles varied Unicode input safely",()=>{
 for(const x of ["","a","á","😀","\u0000","a".repeat(128)])for(const y of ["","a","á","😀","\u0000","a".repeat(128)])expect(secureEqual(x,y)).toBe(x===y);
});
