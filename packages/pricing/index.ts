import {
  categories,
  geoKeys,
  type Geo,
  type Rules,
  requireThat,
} from "../domain";
export function openness(r: Rules) {
  const C = (100 * r.categories.length) / categories.length,
    D = (100 * r.days.length) / 7,
    H = 100 * Math.min(1, (r.days.length * (r.endHour - r.startHour)) / 40),
    Q = 100 * Math.min(1, r.weeklyLimit / 7);
  const E = Math.max(
    0,
    100 -
      (r.exclusive ? 30 : 0) -
      (r.minNoticeHours > 72 ? 20 : 0) -
      (r.formatRestriction ? 15 : 0) -
      (r.extraReview ? 20 : 0),
  );
  const iap = Math.round(0.25 * C + 0.2 * D + 0.2 * H + 0.2 * Q + 0.15 * E);
  return { iap, shareBps: 1000 + 80 * iap, components: { C, D, H, Q, E } };
}
export function quote(
  members: number,
  geo: Geo,
  shareBps: number,
  minPayoutCents: number,
) {
  const factor = [7000, 7500, 8500, 9000, 10000, 14500, 17000][
    geoKeys.filter((k) => geo[k]).length
  ];
  const denom = 10000 - shareBps - 600;
  requireThat(denom > 0, "PLACEMENT_INVIAVEL");
  const floor = Math.max(
    Math.ceil((350 * 10000) / denom),
    Math.ceil((minPayoutCents * 10000) / shareBps),
  );
  const gross = Math.max(
    Math.round((((15000 * members) / 1000) * factor) / 10000),
    floor,
  );
  const admin = Math.floor((gross * shareBps) / 10000),
    platform = gross - admin,
    cost = 150 + Math.ceil((gross * 600) / 10000);
  return {
    gross,
    admin,
    platform,
    cost,
    shareBps,
    floor,
    contribution: platform - cost,
    viable: admin >= minPayoutCents && platform - cost >= 200,
  };
}
export const brl = (n: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    n / 100,
  );
