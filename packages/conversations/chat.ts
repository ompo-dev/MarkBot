import type { Market, Actor } from "../campaigns/market";
import { one } from "../db";
import { categories, Category, DomainError, requireThat } from "../domain";
import { brl } from "../pricing";
import { z } from "zod";
const help = {
  ADVERTISER:
    "1. Criar anúncio\n2. Minhas campanhas\n3. Caixa de entrada\nComandos: PRÉVIA id, APROVAR id, BUSCAR id, COTAÇÃO id, PAGAR id, STATUS id. MENU cancela o rascunho da conversa.",
  ADMIN:
    "1. Cadastrar grupo (teste/assistido)\n2. Meus grupos\n3. Propostas\n4. Saldo\nComandos: APROVAR id, RECUSAR id, ALTERAR id, PAUSAR id, REVOGAR id, EVIDÊNCIA id referência. MENU cancela o rascunho da conversa.",
  OPERATOR:
    "Use o painel/API de operações para verificar destinos e pagamentos sandbox.",
};
const money = (s: string) => Math.round(Number(s.replace(",", ".")) * 100);
const geo = (s: string) => {
  if (s === "*") return {};
  const values = s.split("/").map((x) => x.trim());
  requireThat(
    values.length <= 5 && values.every(Boolean),
    "GEOGRAFIA_INVALIDA",
    400,
  );
  return Object.fromEntries(
    ["continent", "country", "state", "city", "neighborhood"]
      .slice(0, values.length)
      .map((x, i) => [x, values[i]]),
  );
};
const requiredNumber = (s: string, min: number, max: number) =>
  z.coerce.number().int().min(min).max(max).parse(s);
const descGeo =
  "Informe continente/país/estado/cidade/bairro (até o nível desejado) ou * para qualquer local. Ex.: América do Sul/Brasil/RS/Porto Alegre.";
export class Chat {
  constructor(public m: Market) {}
  async receiveMedia(
    a: Actor,
    media: { ref: string; kind: "IMAGE" | "VIDEO" },
    caption?: string,
  ): Promise<string> {
    this.m.role(a, "ADVERTISER");
    const state = await one(
      this.m.db,
      "SELECT * FROM conversations WHERE user_id=$1",
      [a.id],
    );
    requireThat(
      state && ["ADV_TEXT", "PREVIEW"].includes(state.state),
      "INICIE_UMA_CAMPANHA_ANTES",
    );
    const d = state.data;
    let cid: string;
    let text: string;
    let link: string | undefined;
    let mediaItems:{ref:string;kind:"IMAGE"|"VIDEO"}[]=[];
    let format:"STANDARD"|"CAROUSEL"|undefined;
    if (state.state === "ADV_TEXT") {
      requireThat(caption?.trim(), "ADICIONE_LEGENDA", 400);
      const c = await this.m.createCampaign(a, d);
      cid = c.id;
      text = caption!.trim();
    } else {
      const p = await this.m.preview(a, d.id);
      requireThat(
        p.id === d.revisionId && p.hash === d.hash,
        "PREVIEW_CHANGED",
      );
      cid = d.id;
      text = caption?.trim() || p.preview.text;
      link = p.preview.link;
      mediaItems=p.preview.media??[];
      format=p.preview.format;
    }
    requireThat(!mediaItems.some(x=>x.ref===media.ref),"MEDIA_DUPLICADA");
    const p = await this.m.addCreative(a, cid, { text, link, media: [...mediaItems,media],format });
    await this.save(a, "PREVIEW", { id: cid, revisionId: p.id, hash: p.hash });
    return (
      "Prévia · Publicidade\n" +
      p.preview.text +
      "\nMídia: " +
      media.kind +
      "\nCampanha " +
      cid +
      "\nResponda APROVAR " +
      cid +
      " para congelar este criativo. Envie mais mídias, LINK https://... ou FORMATO CARROSSEL (2–10 mídias do mesmo tipo e link)."
    );
  }
  async save(a: Actor, state: string, data: object = {}) {
    await this.m.db.query(
      "INSERT INTO conversations(user_id,state,data) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET state=excluded.state,data=excluded.data,updated_at=now()",
      [a.id, state, JSON.stringify(data)],
    );
  }
  async inbox(a: Actor) {
    const ns = (await this.m.notifications(a)).filter((n) => !n.delivered_at);
    for (const n of ns) await this.m.ack(a, n.id);
    return ns.length
      ? ns.map((n) => n.text).join("\n\n")
      : "Nenhuma nova notificação.";
  }
  async receive(a: Actor, raw: string): Promise<string> {
    const s = raw.trim();
    requireThat(s.length > 0 && s.length <= 4000, "INVALID_MESSAGE", 400);
    const [cmd, ...args] = s.split(/\s+/);
    const c = cmd
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase(),
      key = args[0] ?? "";
    if (["MENU", "CANCELAR", "OI", "OLA", "INICIO", "HELP"].includes(c)&&!(c==="CANCELAR"&&key)) {
      await this.save(a, "MENU");
      return help[a.role];
    }
    const state = await one(
      this.m.db,
      "SELECT * FROM conversations WHERE user_id=$1",
      [a.id],
    );
    const d = state?.data ?? {},
      st = state?.state ?? "MENU";
    try {
      if (a.role === "ADVERTISER") {
        if(c==="CANCELAR"&&key){
          await this.m.cancelCampaign(a,key);
          await this.save(a,"MENU");
          return "Campanha cancelada.";
        }
        if(["LINK","FORMATO"].includes(c)&&st==="PREVIEW"){
          const p=await this.m.preview(a,d.id);requireThat(p.id===d.revisionId&&p.hash===d.hash,"PREVIEW_CHANGED");
          const {text,media}=p.preview;let link=p.preview.link,format=p.preview.format;
          if(c==="LINK")link=z.url({protocol:/^https$/}).parse(key);
          else {requireThat(["CARROSSEL","PADRAO","PADRÃO"].includes(key.toUpperCase()),"INVALID_FORMAT");format=key.toUpperCase()==="CARROSSEL"?"CAROUSEL":"STANDARD";}
          const rev=await this.m.addCreative(a,d.id,{text,media,link,format});
          await this.save(a,"PREVIEW",{id:d.id,revisionId:rev.id,hash:rev.hash});
          return "Prévia atualizada · "+(format??"STANDARD")+"\n"+text+"\n"+(link??"")+"\nMídias: "+media.length+"\nResponda APROVAR "+d.id+(link?"\nVERLINK "+d.id+" para testar o link na DM oficial.":"");
        }
        if (c === "PREVIA" && key) {
          const p = await this.m.preview(a, key);
          await this.save(a, "PREVIEW", {
            id: key,
            revisionId: p.id,
            hash: p.hash,
          });
          return (
            "Publicidade\n" +
            p.preview.text +
            "\n" +
            (p.preview.link ?? "") +
            "\nMídia: " +
            (p.preview.media?.length ?? 0) +
            "\nResponda APROVAR " +
            key
          );
        }
        if (c === "APROVAR" && key) {
          requireThat(st === "PREVIEW" && d.id === key, "CONSULTE_A_PREVIA");
          await this.m.approveCreative(a, key, d.revisionId, d.hash);
          await this.save(a, "MENU");
          return "Criativo aprovado. Responda BUSCAR " + key;
        }
        if (c === "BUSCAR" && key) {
          const r = await this.m.match(a, key);
          return (
            r.offers +
            " propostas enviadas para comunidades compatíveis. Quando aprovadas, consulte COTAÇÃO " +
            key
          );
        }
        if (c === "COTACAO" && key) {
          const q = await this.m.getQuote(a, key);
          await this.save(a, "QUOTE", { id: key, hash: q.hash });
          return (
            "Cotação: " +
            brl(q.priceCents) +
            " | " +
            q.potentialAudience +
            " participantes potenciais | " +
            q.placements.length +
            " espaços | modo " +
            q.mode +
            ". Responda PAGAR " +
            key +
            " para aceitar. Cobrança sandbox."
          );
        }
        if (c === "PAGAR" && key) {
          requireThat(st === "QUOTE" && d.id === key, "CONSULTE_A_COTACAO");
          const r = await this.m.checkout(a, key, d.hash);
          await this.save(a, "MENU");
          return (
            "Cobrança SANDBOX " +
            r.providerRef +
            " | " +
            brl(r.amountCents) +
            ". Nenhum Pix real será emitido. Confirmação pelo operador de teste."
          );
        }
        if (c === "STATUS" && key) {
          const r = await this.m.report(a, key);
          return (
            r.campaign.title +
            " | " +
            r.campaign.status +
            " | " +
            r.potentialAudience +
            " participantes potenciais | " +
            r.simulatedPublications +
            " publicações simuladas | publicações reais: " +
            r.verifiedRealPublications
          );
        }
        if (st === "ADV_TITLE") {
          await this.save(a, "ADV_CATEGORY", { title: s });
          return "Qual categoria? " + categories.join(", ");
        }
        if (st === "ADV_CATEGORY") {
          await this.save(a, "ADV_AUDIENCE", {
            ...d,
            category: Category.parse(s.toUpperCase()),
            geo: {},
          });
          return "Quantos participantes potenciais deseja alcançar? Localização opcional: LOCAL continente/país/estado/cidade/bairro.";
        }
        if (st === "ADV_GEO") {
          await this.save(a, "ADV_AUDIENCE", { ...d, geo: geo(s) });
          return "Quantos participantes potenciais deseja alcançar?";
        }
        if (st === "ADV_AUDIENCE") {
          if(c==="LOCAL"||s==="*"||s.includes("/")){
            await this.save(a,"ADV_AUDIENCE",{...d,geo:geo(c==="LOCAL"?args.join(" "):s)});
            return "Quantos participantes potenciais deseja alcançar?";
          }
          await this.save(a, "ADV_BUDGET", {
            ...d,
            desiredAudience: requiredNumber(s, 1, 1000000),
          });
          return "Orçamento máximo em reais? Ex.: 150";
        }
        if (st === "ADV_BUDGET") {
          const n = money(s);
          requireThat(Number.isSafeInteger(n) && n > 0, "ORCAMENTO_INVALIDO");
          await this.save(a, "ADV_DATE", { ...d, budgetCents: n });
          return "Data/hora no formato ISO com fuso. Ex.: 2026-12-03T15:00:00-03:00. Mínimo de 12h de antecedência.";
        }
        if (st === "ADV_DATE") {
          await this.save(a, "ADV_MODE", {
            ...d,
            scheduledAt: z.iso.datetime({ offset: true }).parse(s),
          });
          return "Modo: 1 para SIMULATED (nenhum envio real); 2 para ASSISTED (publicação manual de teste).";
        }
        if (st === "ADV_MODE") {
          requireThat(["1", "2"].includes(s), "MODO_INVALIDO");
          await this.save(a, "ADV_TEXT", {
            ...d,
            mode: s === "1" ? "SIMULATED" : "ASSISTED",
          });
          return "Envie o texto do anúncio. Links HTTPS podem estar no texto; upload de mídia está disponível no painel/API.";
        }
        if (st === "ADV_TEXT") {
          const r = await this.m.createCampaign(a, d);
          const p = await this.m.addCreative(a, r.id, { text: s, media: [] });
          await this.save(a, "PREVIEW", {
            id: r.id,
            revisionId: p.id,
            hash: p.hash,
          });
          return (
            "Prévia · Publicidade\n" +
            p.preview.text +
            "\nCampanha " +
            r.id +
            "\nResponda APROVAR " +
            r.id +
            " para congelar este criativo."
          );
        }
        if (s === "1") {
          await this.save(a, "ADV_TITLE");
          return "Qual o nome da sua campanha?";
        }
        if (s === "2")
          return (
            (await this.m.listCampaigns(a))
              .map((r) => r.title + " | " + r.status + " | " + r.id)
              .join("\n") || "Nenhuma campanha."
          );
        if (s === "3") return this.inbox(a);
      }
      if (a.role === "ADMIN") {
        if (["APROVAR", "RECUSAR", "ALTERAR"].includes(c) && key) {
          const r = await this.m.decide(
            a,
            key,
            c === "APROVAR" ? "APPROVE" : c === "RECUSAR" ? "REJECT" : "CHANGE",
          );
          return (
            "Proposta: " +
            r.status +
            (r.holdUntil ? " | reserva até " + r.holdUntil : "")
          );
        }
        if (["PAUSAR", "REVOGAR"].includes(c) && key) {
          const r = await this.m.pauseDestination(a, key, c === "REVOGAR");
          return "Destino " + r.state;
        }
        if (c === "EVIDENCIA" && key) {
          const r = await this.m.evidence(a, key, args.slice(1).join(" "));
          return r.status;
        }
        if (st === "ADMIN_NAME") {
          await this.save(a, "ADMIN_ID", { name: s });
          return "Identificador único do grupo de teste ou assistido. Não envie contatos particulares.";
        }
        if (st === "ADMIN_ID") {
          await this.save(a, "ADMIN_CAT", { ...d, externalId: s });
          return "Categoria: " + categories.join(", ");
        }
        if (st === "ADMIN_CAT") {
          await this.save(a, "ADMIN_GEO", {
            ...d,
            category: Category.parse(s.toUpperCase()),
          });
          return descGeo;
        }
        if (st === "ADMIN_GEO") {
          await this.save(a, "ADMIN_MEMBERS", { ...d, geo: geo(s) });
          return "Número de participantes potenciais?";
        }
        if (st === "ADMIN_MEMBERS") {
          await this.save(a, "ADMIN_DAYS", {
            ...d,
            members: requiredNumber(s, 1, 100000),
          });
          return "Dias permitidos: 0=domingo a 6=sábado, separados por vírgula.";
        }
        if (st === "ADMIN_DAYS") {
          const days = s.split(",").map((v) => requiredNumber(v, 0, 6));
          requireThat(new Set(days).size === days.length, "DIAS_DUPLICADOS");
          await this.save(a, "ADMIN_HOURS", { ...d, days });
          return "Janela de horas, ex.: 9-18 (horário de Brasília).";
        }
        if (st === "ADMIN_HOURS") {
          const p = s.split("-");
          requireThat(p.length === 2, "HORARIO_INVALIDO");
          const startHour = requiredNumber(p[0], 0, 23),
            endHour = requiredNumber(p[1], 1, 24);
          requireThat(startHour < endHour, "HORARIO_INVALIDO");
          await this.save(a, "ADMIN_LIMIT", { ...d, startHour, endHour });
          return "Máximo de anúncios por semana (1 a 7)?";
        }
        if (st === "ADMIN_LIMIT") {
          await this.save(a, "ADMIN_MIN", {
            ...d,
            weeklyLimit: requiredNumber(s, 1, 7),
          });
          return "Valor mínimo por publicação em reais? Ex.: 10";
        }
        if (st === "ADMIN_MIN") {
          const n = money(s);
          requireThat(Number.isSafeInteger(n) && n >= 0, "MINIMO_INVALIDO");
          await this.save(a, "ADMIN_MODE", { ...d, minPayoutCents: n });
          return "Modo: 1 para conexão simulada; 2 para publicação assistida de teste.";
        }
        if (st === "ADMIN_MODE") {
          requireThat(["1", "2"].includes(s), "MODO_INVALIDO");
          const {
            name,
            externalId,
            category,
            geo: loc,
            members,
            days,
            startHour,
            endHour,
            weeklyLimit,
            minPayoutCents,
          } = d;
          const connection =
            s === "1" ? await this.m.createConnection(a) : null;
          const r = await this.m.createDestination(a, {
            name,
            externalId,
            category,
            geo: loc,
            members,
            mode: s === "1" ? "SIMULATED" : "ASSISTED",
            connectionId: connection?.id,
            rules: {
              categories: [category],
              days,
              startHour,
              endHour,
              weeklyLimit,
              minPayoutCents,
            },
          });
          await this.save(a, "MENU");
          return (
            "Grupo " +
            r.id +
            " cadastrado para verificação SANDBOX. IAP " +
            r.iap +
            " | participação " +
            r.shareBps / 100 +
            "%. Nenhuma conta real foi vinculada."
          );
        }
        if (s === "1") {
          await this.save(a, "ADMIN_NAME");
          return "Qual o nome do grupo existente?";
        }
        if (s === "2")
          return (
            (await this.m.listDestinations(a))
              .map(
                (r) =>
                  r.name +
                  " | " +
                  r.state +
                  " | " +
                  r.share_bps / 100 +
                  "% | " +
                  r.id,
              )
              .join("\n") || "Nenhum destino."
          );
        if (s === "3") {
          const msg = await this.inbox(a);
          const ps = await this.m.proposals(a);
          return (
            msg +
            "\n" +
            ps
              .map(
                (p) =>
                  p.title +
                  " | " +
                  p.status +
                  " | " +
                  brl(p.admin_cents) +
                  " | " +
                  p.id,
              )
              .join("\n")
          );
        }
        if (s === "4") {
          const r = await this.m.earnings(a);
          return "Saldo SANDBOX: " + brl(r.availableCents);
        }
      }
      return help[a.role];
    } catch (e) {
      if (e instanceof DomainError || e instanceof z.ZodError)
        return (
          "Não foi possível: " +
          (e instanceof DomainError
            ? e.code
            : e.issues.map((x) => x.message).join("; ")) +
          ". Revise sua resposta ou envie MENU."
        );
      throw e;
    }
  }
}
