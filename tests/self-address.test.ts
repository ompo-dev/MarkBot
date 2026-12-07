import {test,expect} from 'bun:test';
import {directAddress,selfAddresses,isSelfAddress,isFreshSelfMessage,allowSelfUpsert} from '../services/whatsapp-connector/self-address';

test('MarkBot identity normalizes device-qualified PN and LID without a transport library',()=>{
  expect(directAddress('123:4@s.whatsapp.net')).toBe('123@s.whatsapp.net');
  expect(directAddress('456:7@lid')).toBe('456@lid');
  expect(directAddress('123@g.us')).toBeNull();
  expect(directAddress('123@broadcast')).toBeNull();
});
test('trusted alternate identity matches only direct PN/LID addressing',()=>{
  const aliases=selfAddresses('123@s.whatsapp.net');
  expect(isSelfAddress(aliases,'888@lid','123@s.whatsapp.net')).toBe(true);
  expect(isSelfAddress(aliases,'888@s.whatsapp.net','123@s.whatsapp.net')).toBe(false);
  expect(isSelfAddress(aliases,'888@g.us','123@s.whatsapp.net')).toBe(false);
  expect(isSelfAddress(aliases,'888@lid','999@s.whatsapp.net')).toBe(false);
});
test('self routing rejects historical messages, echoes and unrelated messages',()=>{
  const now=Date.now(),aliases=selfAddresses('123@s.whatsapp.net'),outgoing=new Set(['echo']);
  const input={fromMe:true,id:'own',remoteJid:'888@lid',remoteJidAlt:'123@s.whatsapp.net',timestamp:now/1000};
  expect(isFreshSelfMessage(input,aliases,now,outgoing)).toBe(true);
  expect(isFreshSelfMessage({...input,id:'echo'},aliases,now,outgoing)).toBe(false);
  expect(isFreshSelfMessage({...input,fromMe:false},aliases,now,outgoing)).toBe(false);
  expect(isFreshSelfMessage({...input,timestamp:(now-300000)/1000},aliases,now,outgoing)).toBe(false);
  expect(isFreshSelfMessage({...input,remoteJid:'999@g.us'},aliases,now,outgoing)).toBe(false);
});
test('offline recovery only accepts explicit greeting, never replays approval or requested history',()=>{
  expect(allowSelfUpsert('append','markbot')).toBe(true);
  expect(allowSelfUpsert('append','MARKBOT AJUDA')).toBe(false);
  expect(allowSelfUpsert('append','MARKBOT APROVAR id')).toBe(false);
  expect(allowSelfUpsert('append','markbot','history-request')).toBe(false);
  expect(allowSelfUpsert('notify','markbot','history-request')).toBe(false);
  expect(allowSelfUpsert('notify','MARKBOT AJUDA')).toBe(true);
});
