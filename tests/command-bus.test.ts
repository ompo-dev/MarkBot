import {afterAll,beforeAll,expect,test} from 'bun:test';
import {openDb,type Database} from '../packages/db';
import {Market} from '../packages/campaigns/market';
import {CommandBus} from '../packages/domain/command-bus';
import {DomainError} from '../packages/domain';
import {canViewRemote,remoteProof} from '../services/remote-view';
let db:Database,bus:CommandBus,a:string,b:string;
beforeAll(async()=>{db=await openDb({dir:'memory://',url:''});bus=new CommandBus(db);const m=new Market(db);a=(await m.createUser('A','ADMIN')).id;b=(await m.createUser('B','ADMIN')).id;},30000);
afterAll(async()=>{await db?.close()});
test('replays persisted result without repeating the command',async()=>{
 let calls=0;const command={name:'create',payload:{b:2,a:1},execute:async()=>({calls:++calls})};
 expect(await bus.dispatch(a,'replay',command)).toEqual({calls:1});
 expect(await new CommandBus(db).dispatch(a,'replay',{...command,payload:{a:1,b:2}})).toEqual({calls:1});
 expect(calls).toBe(1);
 await expect(bus.dispatch(a,'replay',{...command,payload:{a:2}})).rejects.toThrow('IDEMPOTENCY_KEY_CONFLICT');
 expect(await bus.dispatch(b,'replay',command)).toEqual({calls:2});
});
test('concurrent duplicate cannot run while original command is running',async()=>{
 let release!:()=>void,started!:()=>void;const gate=new Promise<void>(r=>release=r),entered=new Promise<void>(r=>started=r);let calls=0;
 const command={name:'send',payload:null,execute:async()=>{calls++;started();await gate;return {ok:true}}};
 const first=bus.dispatch(a,'parallel',command);await entered;
 try{await expect(bus.dispatch(a,'parallel',command)).rejects.toThrow('COMMAND_IN_PROGRESS');}finally{release()}
 expect(await first).toEqual({ok:true});expect(calls).toBe(1);
});
test('external uncertainty and rejected commands remain fail closed',async()=>{
 let calls=0;const cmd={name:'send',payload:null,execute:async()=>{calls++;throw Error('transport failed')}};
 await expect(bus.dispatch(a,'uncertain',cmd)).rejects.toThrow('transport failed');
 await expect(bus.dispatch(a,'uncertain',cmd)).rejects.toThrow('COMMAND_OUTCOME_UNCERTAIN');expect(calls).toBe(1);
 const rejected={name:'reject',payload:null,execute:async()=>{calls++;throw new DomainError('DENIED',403)}};
 await expect(bus.dispatch(a,'rejected',rejected)).rejects.toThrow('DENIED');await expect(bus.dispatch(a,'rejected',rejected)).rejects.toThrow('DENIED');expect(calls).toBe(2);
});
test('remote preview requires configured private proxy identity and rejects cross-site access',()=>{
 const config={host:'test.example:8443',login:'owner@example.com',adminId:'test',proxySecret:'synthetic-proof-for-test-only-123456789'};
 const at=String(Date.now());
 const headers=new Headers({host:config.host,'x-markbot-local-proxy':'1','tailscale-user-login':config.login,'x-markbot-remote-mfa-at':at,'x-markbot-remote-proof':remoteProof(config.proxySecret,config.host,config.login,config.adminId,at)});
 expect(canViewRemote(headers,config)).toBe(true);
 headers.set('tailscale-user-login','other@example.com');expect(canViewRemote(headers,config)).toBe(false);
 headers.set('tailscale-user-login',config.login);headers.set('sec-fetch-site','cross-site');expect(canViewRemote(headers,config)).toBe(false);
 headers.delete('sec-fetch-site');headers.delete('x-markbot-local-proxy');expect(canViewRemote(headers,config)).toBe(false);
 headers.set('x-markbot-local-proxy','1');expect(canViewRemote(headers,config,Number(at)+301000)).toBe(false);
 expect(canViewRemote(headers,{...config,adminId:'different'})).toBe(false);
 headers.set('x-markbot-remote-mfa-at',String(Number(at)+1000));expect(canViewRemote(headers,config)).toBe(false);
});
