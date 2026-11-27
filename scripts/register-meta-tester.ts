import { openDb } from "../packages/db";
import { Market } from "../packages/campaigns/market";
import { requireThat } from "../packages/domain";
import { mkdir, writeFile } from "node:fs/promises";
const phone = process.env.META_TESTER_PHONE ?? "",
  role = process.env.META_TESTER_ROLE;
requireThat(
  process.env.META_TESTER_CONSENT === "YES" &&
    /^\d{8,15}$/.test(phone) &&
    (role === "ADVERTISER" || role === "ADMIN"),
  "TESTER_CONSENT_AND_VALID_PHONE_REQUIRED",
  403,
);
const db = await openDb();
try {
  const result = await new Market(db).createUser(
    "Testador voluntário",
    role,
    phone,
  );
  await mkdir(".data", { recursive: true });
  await writeFile(
    ".data/meta-tester-" + result.id + ".json",
    JSON.stringify(result, null, 2),
    { mode: 0o600, flag: "wx" },
  );
  console.log("Testador cadastrado. Token salvo localmente; não compartilhe.");
} finally {
  await db.close();
}
