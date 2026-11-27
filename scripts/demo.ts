import { openDb } from "../packages/db";
import { Market } from "../packages/campaigns/market";
import { categories } from "../packages/domain";
const db = await openDb({ dir: "memory://", url: "" });
let now = Date.now();
const m = new Market(db, () => now);
try {
  const adv = await m.createUser("Anunciante demo", "ADVERTISER"),
    admin = await m.createUser("Admin demo", "ADMIN"),
    op = await m.createUser("Operador demo", "OPERATOR");
  const conn = await m.createConnection(admin);
  const geo = {
    continent: "América do Sul",
    country: "Brasil",
    state: "RS",
    city: "Porto Alegre",
  };
  const d = await m.createDestination(admin, {
    name: "Grupo fictício",
    externalId: "demo-group",
    category: "FOOD",
    geo,
    members: 1000,
    mode: "SIMULATED",
    connectionId: conn.id,
    rules: {
      categories: [...categories],
      days: [0, 1, 2, 3, 4, 5, 6],
      startHour: 0,
      endHour: 24,
      weeklyLimit: 7,
      minPayoutCents: 0,
    },
  });
  await m.verifyDestination(op, d.id);
  const at = new Date(now + 48 * 3600000).toISOString();
  const c = await m.createCampaign(adv, {
    title: "Pizzaria demo",
    category: "FOOD",
    geo,
    desiredAudience: 1000,
    budgetCents: 15000,
    scheduledAt: at,
    mode: "SIMULATED",
  });
  const r = await m.addCreative(adv, c.id, {
    text: "Publicidade de teste: pizza!",
    media: [],
  });
  await m.approveCreative(adv, c.id, r.id, r.hash);
  console.log("Matching", await m.match(adv, c.id));
  const n = (await m.notifications(admin))[0];
  await m.ack(admin, n.id);
  await m.decide(admin, n.proposal_id, "APPROVE");
  const q = await m.getQuote(adv, c.id);
  const p = await m.checkout(adv, c.id, q.hash);
  console.log(
    "Pagamento",
    await m.payment(op, p.providerRef, p.amountCents, "demo-payment"),
  );
  now = Date.parse(at);
  console.log("Publicação", await m.tick());
  now += 73 * 3600000;
  console.log("Liquidação", await m.tick());
  console.log("Saldo", await m.earnings(admin));
  console.log("Relatório", JSON.stringify(await m.report(adv, c.id), null, 2));
} finally {
  await db.close();
}
