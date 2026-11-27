import makeWASocket, {
  initAuthCreds,
  DisconnectReason,
  areJidsSameUser,
  type AuthenticationState,
  type SignalDataTypeMap,
  type GroupMetadata,
  type Contact,
  type WASocket,
} from "baileys";
import pino from "pino";
import qr from "qrcode-terminal";
import { createInterface } from "node:readline/promises";
import { requireThat } from "../../packages/domain";

// Candidate C1/C2: credentials remain in memory; no history or message store.
// Deliberately not wired to the commercial scheduler. Use a voluntary lab account only.
export function memoryAuth(): AuthenticationState {
  const entries = new Map<string, unknown>();
  return {
    creds: initAuthCreds(),
    keys: {
      async get<T extends keyof SignalDataTypeMap>(type: T, ids: string[]) {
        const r: Record<string, SignalDataTypeMap[T]> = {};
        for (const id of ids) {
          const v = entries.get(type + ":" + id);
          if (v != null) r[id] = v as SignalDataTypeMap[T];
        }
        return r;
      },
      async set(data) {
        for (const [type, values] of Object.entries(data))
          for (const [id, value] of Object.entries(values ?? {})) {
            const key = type + ":" + id;
            if (value == null) entries.delete(key);
            else entries.set(key, value);
          }
      },
      async clear() {
        entries.clear();
      },
    },
  };
}
export function ownedGroup(meta: GroupMetadata, user: Contact | undefined) {
  if (
    !user ||
    !meta.id.endsWith("@g.us") ||
    meta.isCommunity ||
    meta.isCommunityAnnounce ||
    meta.linkedParent
  )
    return false;
  const own = [user.id, user.lid, user.phoneNumber].filter(
    (x): x is string => !!x,
  );
  return meta.participants.some(
    (p) =>
      (p.admin === "admin" ||
        p.admin === "superadmin" ||
        p.isAdmin ||
        p.isSuperAdmin) &&
      [p.id, p.lid, p.phoneNumber]
        .filter((x): x is string => !!x)
        .some((x) => own.some((y) => areJidsSameUser(x, y))),
  );
}
export async function connectLab(
  auth: AuthenticationState,
  onQr: (v: string) => void,
  retries = 0,
): Promise<WASocket> {
  const socket = makeWASocket({
    auth,
    logger: pino({ level: "silent" }),
    syncFullHistory: false,
    shouldSyncHistoryMessage: () => false,
    getMessage: async () => undefined,
    markOnlineOnConnect: false,
    generateHighQualityLinkPreview: false,
  });
  socket.ev.on("creds.update", (c) => Object.assign(auth.creds, c));
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.end(undefined);
      reject(new Error("PAIR_TIMEOUT"));
    }, 120000);
    socket.ev.on("connection.update", (u) => {
      if (u.qr) onQr(u.qr);
      if (u.connection === "open") {
        clearTimeout(timeout);
        resolve(socket);
      }
      if (u.connection === "close") {
        clearTimeout(timeout);
        const status = (
          u.lastDisconnect?.error as
            | { output?: { statusCode?: number } }
            | undefined
        )?.output?.statusCode;
        if (status === DisconnectReason.restartRequired && retries === 0) {
          connectLab(auth, onQr, 1).then(resolve, reject);
        } else reject(new Error("CONNECTION_CLOSED"));
      }
    });
  });
}
export async function main() {
  requireThat(
    process.env.MARKBOT_LAB_APPROVED === "I_HAVE_AUTHORIZATION" &&
      process.stdin.isTTY &&
      process.stdout.isTTY,
    "LAB_REQUIRES_EXPLICIT_AUTHORIZATION_AND_LOCAL_TTY",
    403,
  );
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let sock: WASocket | undefined;
  const auth = memoryAuth();
  try {
    const consent = await rl.question(
      "Use somente conta e grupo de laboratório autorizados. Digite AUTORIZO para vincular temporariamente: ",
    );
    requireThat(consent === "AUTORIZO", "CANCELLED");
    sock = await connectLab(auth, (value) =>
      qr.generate(value, { small: true }),
    );
    const groups = Object.values(await sock.groupFetchAllParticipating())
      .filter((g) => ownedGroup(g, sock!.user))
      .map((g) => ({
        id: g.id,
        name: g.subject,
        members: g.size ?? g.participants.length,
      }));
    if (!groups.length) {
      console.log("Nenhum grupo comum administrado encontrado.");
      return;
    }
    groups.forEach((g, i) =>
      console.log(
        i + 1 + ". " + g.name + " (" + g.members + " participantes potenciais)",
      ),
    );
    const selected = Number(
      await rl.question(
        "Escolha APENAS seu grupo de laboratório ou 0 para sair: ",
      ),
    );
    if (!Number.isInteger(selected) || selected < 1 || selected > groups.length)
      return;
    const g = groups[selected - 1],
      meta = await sock.groupMetadata(g.id);
    requireThat(ownedGroup(meta, sock.user), "ADMIN_PERMISSION_REQUIRED", 403);
    const confirm = await rl.question(
      "Grupo escolhido: " +
        g.name +
        ". Digite TESTAR para enviar uma única mensagem identificada de teste; qualquer outra resposta sai sem envio: ",
    );
    if (confirm !== "TESTAR") return;
    requireThat(
      ownedGroup(await sock.groupMetadata(g.id), sock.user),
      "ADMIN_PERMISSION_REVOKED",
      403,
    );
    const result = await sock.sendMessage(g.id, {
      text: "Publicidade de teste — MarkBot. Mensagem de laboratório autorizada pelo administrador; não é uma campanha comercial.",
    });
    console.log(
      result?.key.id
        ? "Envio solicitado; ID técnico recebido. Valide a postagem no aparelho."
        : "Resultado incerto. Não repetir automaticamente.",
    );
  } finally {
    rl.close();
    if (sock) {
      try {
        await sock.logout();
      } catch {
        sock.end(undefined);
        console.log("Desvincule o dispositivo manualmente no WhatsApp.");
      }
    }
    await auth.keys.clear?.();
  }
}
if (import.meta.main)
  main().catch((e) => {
    console.error(
      "Laboratório encerrado:",
      e instanceof Error ? e.message : "erro",
    );
    process.exitCode = 1;
  });
