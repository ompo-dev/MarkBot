import { createHash } from "node:crypto";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { requireThat } from "../domain";
import { one } from "../db";
import type { Market, Actor } from "./market";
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
  const ref = createHash("sha256").update(b).digest("hex"),
    kind = mime.startsWith("image") ? "IMAGE" : "VIDEO";
  await mkdir(root(), { recursive: true });
  await writeFile(join(root(), ref), b);
  await m.db.query(
    "INSERT INTO media(ref,user_id,kind,mime,bytes) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
    [ref, a.id, kind, mime, b.length],
  );
  return { ref, kind, mime, bytes: b.length };
}
export async function download(m: Market, a: Actor, ref: string) {
  requireThat(/^[a-f0-9]{64}$/.test(ref), "NOT_FOUND", 404);
  const r = await one(
    m.db,
    "SELECT mime FROM media WHERE ref=$1 AND user_id=$2",
    [ref, a.id],
  );
  requireThat(r, "NOT_FOUND", 404);
  return new Response(new Uint8Array(await readFile(join(root(), ref))), {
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
  const bytes=await readFile(join(root(),ref));
  requireThat(bytes.length===row.bytes&&createHash("sha256").update(bytes).digest("hex")===ref,"MEDIA_INTEGRITY_FAILED");
  return {bytes,mime:row.mime as string};
}
