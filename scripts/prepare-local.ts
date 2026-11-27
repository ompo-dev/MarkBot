import { openDb } from "../packages/db";
import { Market } from "../packages/campaigns/market";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
const dest = join(".data", "demo-credentials.json");
let existing = false;
try {
  await readFile(dest);
  existing = true;
} catch {}
if (existing) {
  console.log(
    "Credenciais de teste já existem em " + dest + "; não serão substituídas.",
  );
} else {
  const db = await openDb();
  try {
    const m = new Market(db),
      result = [];
    for (const [name, role] of [
      ["Anunciante Demo", "ADVERTISER"],
      ["Administrador Demo", "ADMIN"],
      ["Operador Demo", "OPERATOR"],
    ] as const)
      result.push(await m.createUser(name, role));
    await mkdir(".data", { recursive: true });
    await writeFile(dest, JSON.stringify(result, null, 2), {
      mode: 0o600,
      flag: "wx",
    });
    console.log("Credenciais de teste salvas localmente em " + dest);
  } finally {
    await db.close();
  }
}
