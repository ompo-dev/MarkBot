import { createHash } from "node:crypto";
import { mkdir, writeFile, readFile,stat } from "node:fs/promises";
import { join } from "node:path";
import { requireThat } from "../domain";
import { one } from "../db";
import type { Market, Actor } from "./market";
import {screenMedia} from "../../services/media-screening";
import {scanMedia} from "../../services/media-antivirus";
const root = () => join(process.env.MEDIA_DIR ?? ".data/media");
export async function upload(m: Market, a: Actor, file: File) {
  m.role(a, "ADVERTISER");
  requireThat(
    file.size > 0 && file.size <= 16 * 1024 * 1024,
    "MEDIA_SIZE",
    400,
  );
  const b = Buffer.from(await file.arrayBuffer());
  let mime: string | undefined;
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) mime = "image/jpeg";
  else if (
    b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    mime = "image/png";
  else if (b.subarray(4, 8).toString() === "ftyp") mime = "video/mp4";
  requireThat(mime && mime === file.type, "MEDIA_TYPE", 400);
  if(process.env.MARKBOT_MEDIA_STRICT==="true")screenMedia(b,mime);
  await scanMedia(b);
  const ref = createHash("sha256").update(b).digest("hex"),
    kind = mime.startsWith("image") ? "IMAGE" : "VIDEO";
  // Serialize storage reservations with the DB fence: quotas cannot be
  // bypassed by simultaneous uploads or by switching between accounts.
  await m.db.tx(async q=>{
    const existing=await one(q,"SELECT ref FROM media WHERE ref=$1 AND user_id=$2",[ref,a.id]);
    if(!existing){
      const quota=await one(q,"SELECT count(*) FILTER(WHERE user_id=$1)::int AS files,COALESCE(sum(bytes) FILTER(WHERE user_id=$1),0)::bigint AS account_bytes,COALESCE(sum(bytes),0)::bigint AS total_bytes FROM media",[a.id]);
      requireThat(quota.files<1000&&Number(quota.account_bytes)+b.length<=128*1024*1024&&Number(quota.total_bytes)+b.length<=2*1024*1024*1024,"MEDIA_QUOTA_EXCEEDED",413);
    }
    await mkdir(root(),{recursive:true});
    const path=join(root(),ref);
    try{await writeFile(path,b,{flag:"wx"});}catch(e){
      if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;
      const info=await stat(path);
      requireThat(info.isFile()&&info.size===b.length&&createHash("sha256").update(await readFile(path)).digest("hex")===ref,"MEDIA_INTEGRITY_FAILED");
    }
    await q.query("INSERT INTO media(ref,user_id,kind,mime,bytes) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",[ref,a.id,kind,mime,b.length]);
  });
  return { ref, kind, mime, bytes: b.length };
}
export async function download(m: Market, a: Actor, ref: string) {
  requireThat(/^[a-f0-9]{64}$/.test(ref), "NOT_FOUND", 404);
  const r = await one(
    m.db,
    "SELECT mime,kind FROM media WHERE ref=$1 AND user_id=$2",
    [ref, a.id],
  );
  requireThat(r, "NOT_FOUND", 404);
  const media=await readOwnedMedia(m,a.id,ref,r.kind);
  return new Response(new Uint8Array(media.bytes), {
    headers: {
      "Content-Type": r.mime,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
export async function readOwnedMedia(m:Market,userId:string,ref:string,kind:"IMAGE"|"VIDEO"){
  requireThat(/^[a-f0-9]{64}$/.test(ref),"MEDIA_NOT_FOUND",404);
  const row=await one(m.db,"SELECT mime,bytes FROM media WHERE ref=$1 AND user_id=$2 AND kind=$3",[ref,userId,kind]);
  requireThat(row&&row.bytes<=16*1024*1024,"MEDIA_NOT_FOUND",404);
  const path=join(root(),ref),info=await stat(path).catch(()=>null);
  requireThat(info?.isFile()&&info.size===row.bytes,"MEDIA_INTEGRITY_FAILED");
  const bytes=await readFile(path);
  requireThat(bytes.length===row.bytes&&createHash("sha256").update(bytes).digest("hex")===ref,"MEDIA_INTEGRITY_FAILED");
  return {bytes,mime:row.mime as string};
}
