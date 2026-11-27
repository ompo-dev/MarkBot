import { openDb } from "../packages/db";
import { Market } from "../packages/campaigns/market";
const db = await openDb();
try {
  const m = new Market(db);
  for (const [name, role] of [
    ["Anunciante Demo", "ADVERTISER"],
    ["Administrador Demo", "ADMIN"],
    ["Operador Demo", "OPERATOR"],
  ] as const) {
    const r = await m.createUser(name, role);
    console.log(role + " token: " + r.token);
  }
  console.log("Tokens locais de teste. Não compartilhar.");
} finally {
  await db.close();
}
