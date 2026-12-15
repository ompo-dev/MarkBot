import type {Query} from "../../packages/db";
import type {SealedStorage} from "./session-store";

export class PostgresSessionStorage implements SealedStorage{
 constructor(private db:Query,readonly key:Buffer){}
 async list(owner:string){return (await this.db.query("SELECT connection_id FROM cloud_connector_sessions WHERE owner_id=$1 ORDER BY connection_id",[owner])).rows.map(row=>String(row.connection_id));}
 async read(owner:string,cid:string){const row=(await this.db.query("SELECT sealed FROM cloud_connector_sessions WHERE owner_id=$1 AND connection_id=$2",[owner,cid])).rows[0];return row?Buffer.from(String(row.sealed),"base64"):null;}
 async write(owner:string,cid:string,blob:Buffer){await this.db.query("INSERT INTO cloud_connector_sessions(owner_id,connection_id,sealed) VALUES($1,$2,$3) ON CONFLICT(owner_id,connection_id) DO UPDATE SET sealed=excluded.sealed,updated_at=now()",[owner,cid,blob.toString("base64")]);}
 async remove(owner:string,cid:string){await this.db.query("DELETE FROM cloud_connector_sessions WHERE owner_id=$1 AND connection_id=$2",[owner,cid]);}
 async setResumeEnabled(owner:string,cid:string,enabled:boolean){await this.db.query("UPDATE cloud_connector_sessions SET resume_enabled=$3 WHERE owner_id=$1 AND connection_id=$2",[owner,cid,enabled]);}
 async resumable(owner:string){return (await this.db.query("SELECT connection_id FROM cloud_connector_sessions WHERE owner_id=$1 AND resume_enabled=true ORDER BY connection_id",[owner])).rows.map(row=>String(row.connection_id));}
}
