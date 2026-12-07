import {canonicalJson,hash,requireThat,DomainError} from './index';
import type {Database} from '../db';

export interface Command<T>{name:string;payload:unknown;execute():Promise<T>}

// Durable at-most-once dispatch by actor and caller-supplied key. A crash after
// the side effect but before recording success requires reconciliation, not retry.
export class CommandBus{
 constructor(private db:Database){}
 async dispatch<T>(actorId:string,key:string,command:Command<T>):Promise<T>{
  requireThat(/^[A-Za-z0-9._:-]{1,128}$/.test(key),'INVALID_IDEMPOTENCY_KEY',400);
  const fingerprint=hash(canonicalJson([command.name,command.payload??null]));
  const claim=await this.db.query("INSERT INTO command_receipts(actor_id,request_key,command_name,fingerprint,state) VALUES($1,$2,$3,$4,'RUNNING') ON CONFLICT DO NOTHING RETURNING request_key",[actorId,key,command.name,fingerprint]);
  if(!claim.rows.length){
   const saved=(await this.db.query("SELECT * FROM command_receipts WHERE actor_id=$1 AND request_key=$2",[actorId,key])).rows[0];
   requireThat(saved&&saved.fingerprint===fingerprint,'IDEMPOTENCY_KEY_CONFLICT');
   if(saved.state==='SUCCEEDED')return saved.result as T;
   if(saved.state==='REJECTED')throw new DomainError(saved.error_code,saved.error_status);
   if(saved.state==='UNCERTAIN'||Date.now()-new Date(saved.created_at).getTime()>120000)throw new DomainError('COMMAND_OUTCOME_UNCERTAIN');
   throw new DomainError('COMMAND_IN_PROGRESS');
  }
  let result:T;
  try{result=await command.execute();}catch(error){
   // Never release a claimed key after dispatch, even for a domain error.
   const known=error instanceof DomainError;
   try{await this.db.query("UPDATE command_receipts SET state=$3,error_code=$4,error_status=$5,finished_at=now() WHERE actor_id=$1 AND request_key=$2 AND state='RUNNING'",[actorId,key,known?'REJECTED':'UNCERTAIN',known?error.code:'COMMAND_OUTCOME_UNCERTAIN',known?error.status:409]);}catch{/* retained RUNNING is fail-closed */}
   throw error;
  }
  try{await this.db.query("UPDATE command_receipts SET state='SUCCEEDED',result=$3::jsonb,finished_at=now() WHERE actor_id=$1 AND request_key=$2 AND state='RUNNING'",[actorId,key,JSON.stringify(result??null)]);}catch{throw new DomainError('COMMAND_OUTCOME_UNCERTAIN');}
  return result;
 }
}
