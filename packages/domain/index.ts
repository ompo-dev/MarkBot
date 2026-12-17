import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";
import {brazilianState,isBrazil,normalizeLocation} from "./brazil";
export const id = () => randomUUID();
export const hash = (v: string) => createHash("sha256").update(v).digest("hex");
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value))
    return "[" + value.map(canonicalJson).join(",") + "]";
  const obj = value as Record<string, unknown>;
  return (
    "{" +
    Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort()
      .map((k) => JSON.stringify(k) + ":" + canonicalJson(obj[k]))
      .join(",") +
    "}"
  );
}
export class DomainError extends Error {
  constructor(
    public code: string,
    public status = 409,
  ) {
    super(code);
  }
}
export function requireThat(x: unknown, code: string, status = 409): asserts x {
  if (!x) throw new DomainError(code, status);
}
export const categories = [
  "FOOD",
  "RETAIL",
  "EDUCATION",
  "TECH",
  "JOBS",
  "SPORT",
  "EVENTS",
  "SERVICES",
  "REAL_ESTATE",
  "AUTO",
] as const;
export const Category = z.enum(categories);
export const geoKeys = [
  "continent",
  "country",
  "state",
  "city",
  "neighborhood",
  "street",
] as const;
export const Geo = z
  .object({
    continent: z.string().min(1).max(80).optional(),
    country: z.string().min(1).max(80).optional(),
    state: z.string().min(1).max(80).optional(),
    city: z.string().min(1).max(80).optional(),
    neighborhood: z.string().min(1).max(80).optional(),
    street: z.string().min(1).max(150).optional(),
  })
  .strict();
export type Geo = z.infer<typeof Geo>;
export const Mode = z.enum(["SIMULATED", "ASSISTED"]);
export const AdPresentation=z.enum(["TEXT","IMAGE","VIDEO","BUTTONS","LIST","CTA","CAROUSEL"]);
export const AdButton=z.discriminatedUnion("type",[
 z.object({type:z.literal("REPLY"),label:z.string().trim().min(1).max(20)}).strict(),
 z.object({type:z.literal("URL"),label:z.string().trim().min(1).max(20),url:z.url({protocol:/^https$/}).refine(s=>{const u=new URL(s);return !u.username&&!u.password},"INVALID_LINK")}).strict(),
 z.object({type:z.literal("COPY"),label:z.string().trim().min(1).max(20),code:z.string().min(1).max(2048).refine(s=>!!s.trim(),"INVALID_COPY_CODE")}).strict()
]);
export type AdButton=z.infer<typeof AdButton>;
export const MixedButtons=z.array(AdButton).min(1).max(3).refine(v=>new Set(v.map(b=>b.label)).size===v.length,"DUPLICATE_BUTTON");
export const Creative = z
  .object({
    text: z.string().trim().min(1).max(3000),
    link: z.url({ protocol: /^https$/ }).refine(s=>{const u=new URL(s);return !u.username&&!u.password},"INVALID_LINK").optional(),
    media: z
      .array(
        z.object({
          kind: z.enum(["IMAGE", "VIDEO"]),
          ref: z.string().regex(/^[a-f0-9]{64}$/),
        }),
      )
      .max(10)
      .default([]),
    format:z.enum(["STANDARD","CAROUSEL"]).optional(),
    presentation:AdPresentation.optional(),
    actions:z.array(z.string().trim().min(1).max(24)).max(10).optional(),
    cardTexts:z.array(z.string().trim().min(1).max(160)).max(10).optional(),
    cardLinks:z.array(z.url({protocol:/^https$/}).refine(s=>{const u=new URL(s);return !u.username&&!u.password},"INVALID_LINK")).min(2).max(5).optional(),
    cardLabels:z.array(z.string().trim().min(1).max(20)).min(2).max(5).optional(),
    ctaLabel:z.string().trim().min(1).max(20).optional(),
    ctaCopyCode:z.string().min(1).max(2048).refine(s=>s.trim().length>0,"INVALID_COPY_CODE").optional(),
    mixedButtons:MixedButtons.optional(),
  })
  .strict()
  .refine(x=>new Set(x.media.map(m=>m.ref)).size===x.media.length,"MEDIA_DUPLICADA")
  .refine(x=>!x.actions||new Set(x.actions).size===x.actions.length&&x.actions.length<=(x.presentation==="BUTTONS"?3:10)&&x.actions.every(v=>x.presentation!=="BUTTONS"||v.length<=20),"INVALID_ACTIONS")
  .refine(x=>!x.cardTexts||x.presentation==="CAROUSEL"&&x.cardTexts.length===x.media.length,"INVALID_CARDS")
  .refine(x=>!x.cardLinks||x.format==="CAROUSEL"&&x.cardLinks.length===x.media.length,"INVALID_CARD_LINKS")
  .refine(x=>!x.cardLabels||x.format==="CAROUSEL"&&x.cardLabels.length===x.media.length,"INVALID_CARD_LABELS")
  .refine(x=>x.presentation!=="IMAGE"||x.media.some(m=>m.kind==="IMAGE"),"IMAGE_REQUIRED")
  .refine(x=>x.presentation!=="VIDEO"||x.media.some(m=>m.kind==="VIDEO"),"VIDEO_REQUIRED")
  .refine(x=>!x.ctaCopyCode||x.presentation==="CTA"&&!x.link&&x.format!=="CAROUSEL","INVALID_COPY_ACTION")
  .refine(x=>!x.mixedButtons||x.presentation==="CTA"&&x.format!=="CAROUSEL"&&!x.link&&!x.ctaCopyCode&&!x.actions&&!x.ctaLabel,"INVALID_MIXED_BUTTONS")
  .refine(x=>x.presentation!=="CTA"||!!x.link||!!x.ctaCopyCode||!!x.mixedButtons,"CTA_DESTINATION_REQUIRED")
  .refine(x=>x.presentation!=="CAROUSEL"||x.format==="CAROUSEL","CAROUSEL_FORMAT_REQUIRED")
  .refine(x=>x.format!=="CAROUSEL"||x.media.length>=2&&x.media.length<=5&&x.media.every(m=>m.kind===x.media[0].kind)&&(!!x.link||!!x.cardLinks),"CAROUSEL_REQUIRES_MEDIA_AND_LINK");
export type Creative = z.infer<typeof Creative>;
type CreativeFormatInput={presentation?:string;format?:string;media?:{kind?:string}[];link?:string};
export function adPresentation(creative:CreativeFormatInput){
  return creative.presentation??(creative.format==="CAROUSEL"?"CAROUSEL":creative.media?.[0]?.kind??(creative.link?"CTA":"TEXT"));
}
export const Rules = z
  .object({
    categories: z.array(Category).min(1).max(categories.length),
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    startHour: z.number().int().min(0).max(23),
    endHour: z.number().int().min(1).max(24),
    weeklyLimit: z.number().int().min(1).max(7),
    minPayoutCents: z.number().int().min(0).max(10000000),
    minNoticeHours: z.number().int().min(12).max(720).default(12),
    exclusive: z.boolean().default(false),
    formatRestriction: z.boolean().default(false),
    formats:z.array(AdPresentation).min(1).max(AdPresentation.options.length).optional(),
    extraReview: z.boolean().default(false),
    autoApprove: z.boolean().default(false),
    dailyLimit: z.number().int().min(1).max(3).default(1),
    gapHours: z.number().int().min(1).max(168).default(4),
  })
  .strict()
  .refine(
    (v) =>
      v.startHour < v.endHour &&
      new Set(v.categories).size === v.categories.length &&
      new Set(v.days).size === v.days.length &&
      (!v.formats||new Set(v.formats).size===v.formats.length),
    "Regras inválidas",
  );
export type Rules = z.infer<typeof Rules>;
// Web group enrollment exposes only category, format, location and schedule.
// Keep the shared Rules contract for historical versions and other workflows.
export const GroupSettingsInput=z.object({category:Category,geo:Geo,rules:Rules,enabled:z.boolean(),version:z.number().int().positive().optional()}).strict().transform(value=>({
  ...value,rules:{...value.rules,minPayoutCents:0,exclusive:false,extraReview:false,autoApprove:false},
}));
export const CampaignInput = z
  .object({
    title: z.string().trim().min(1).max(120),
    category: Category,
    geo: Geo,
    desiredAudience: z.number().int().min(1).max(1000000),
    budgetCents: z.number().int().min(1).max(100000000),
    scheduledAt: z.iso.datetime({ offset: true }),
    recurringSlots: z.array(z.iso.datetime({offset:true})).min(2).max(30).optional(),
    mode: Mode,
  })
  .strict();
export const DestinationInput = z
  .object({
    kind:z.enum(["GROUP","COMMUNITY_SUBGROUP","COMMUNITY_ANNOUNCEMENTS","CHANNEL"]).optional(),
    name: z.string().trim().min(1).max(120),
    externalId: z.string().trim().min(3).max(200),
    category: Category,
    geo: Geo,
    members: z.number().int().min(1).max(100000),
    mode: Mode,
    connectionId: z.uuid().optional(),
    rules: Rules,
  })
  .strict();
export function geoMatches(target: Geo, actual: Geo) {
  const brazil=!target.country||isBrazil(target.country);
  return geoKeys.every(key=>{
    const expected=target[key],found=actual[key];
    if(!expected)return true;
    if(key==="country"&&brazil)return found?isBrazil(found):!actual.continent||normalizeLocation(actual.continent)==="america do sul";
    if(key==="state"&&brazil&&found&&(!actual.country||isBrazil(actual.country))){
      const state=brazilianState(expected);
      if(state)return state.uf===brazilianState(found)?.uf;
    }
    return found!==undefined&&normalizeLocation(found)===normalizeLocation(expected);
  });
}
export function geoSearchKey(geo: Geo) {
  return Object.fromEntries(geoKeys.filter(k=>geo[k]).map(k=>[k,normalizeLocation(geo[k]!)]));
}
export function geoInventoryKeys(geo:Geo){
  const key=geoSearchKey(geo);
  // Brazil is implicit for legacy groups. State keys may contain a UF or its name.
  if(geo.country&&isBrazil(geo.country))delete key.country;
  const state=geo.state&&(!geo.country||isBrazil(geo.country))?brazilianState(geo.state):undefined;
  return state?[{...key,state:normalizeLocation(state.uf)},{...key,state:normalizeLocation(state.name)}]:[key,key];
}
export const hours = (n: number) => n * 3600000;
export const time = (v: string | Date) => new Date(v).getTime();
const localWindowFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    weekday: "short",
    hour: "numeric",
    hourCycle: "h23",
});
export function localWindow(at: Date, rules: Rules) {
  const parts = localWindowFormatter.formatToParts(at);
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
    parts.find((x) => x.type === "weekday")!.value,
  );
  const h = Number(parts.find((x) => x.type === "hour")!.value);
  return rules.days.includes(day) && h >= rules.startHour && h < rules.endHour;
}
