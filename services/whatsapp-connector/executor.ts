import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { requireThat, hash } from "../../packages/domain";
export const Command = z
  .object({
    deliveryId: z.uuid(),
    placementId: z.uuid(),
    connectionId: z.uuid(),
    adminId: z.uuid(),
    destinationId: z.uuid(),
    consentRevision: z.number().int().positive(),
    fencingToken: z.number().int().positive(),
    contentHash: z.string().length(64),
    notBefore: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    content: z.string().min(1).max(16000),
  })
  .strict();
export type Command = z.infer<typeof Command>;
export const sign = (c: Command, key: string) =>
  createHmac("sha256", key)
    .update(JSON.stringify(Command.parse(c)))
    .digest("hex");
export interface LocalPolicy {
  connectionId: string;
  adminId: string;
  consentRevision: number;
  fencingToken: number;
  allowlist: Set<string>;
  active: boolean;
}
export interface Journal {
  claim(id: string): Promise<boolean>;
  complete(id: string, status: "SIMULATED" | "UNCERTAIN"): Promise<void>;
}
export class LocalSandboxExecutor {
  constructor(
    private policy: LocalPolicy,
    private key: string,
    private journal: Journal,
    private revalidate: (c: Command) => Promise<boolean>,
    private now = () => Date.now(),
  ) {}
  async execute(input: unknown, signature: string) {
    const c = Command.parse(input),
      expected = sign(c, this.key);
    requireThat(
      this.key.length >= 32 &&
        signature.length === expected.length &&
        timingSafeEqual(Buffer.from(signature), Buffer.from(expected)),
      "INVALID_COMMAND_SIGNATURE",
      403,
    );
    requireThat(
      this.policy.active &&
        c.connectionId === this.policy.connectionId &&
        c.adminId === this.policy.adminId &&
        c.consentRevision === this.policy.consentRevision &&
        c.fencingToken === this.policy.fencingToken &&
        this.policy.allowlist.has(c.destinationId),
      "DESTINATION_NOT_AUTHORIZED",
      403,
    );
    requireThat(
      this.now() >= Date.parse(c.notBefore) &&
        this.now() <= Date.parse(c.expiresAt) &&
        hash(c.content) === c.contentHash,
      "INVALID_COMMAND_WINDOW_OR_CONTENT",
    );
    requireThat(await this.revalidate(c), "AUTHORIZATION_REVOKED", 403);
    if (!(await this.journal.claim(c.deliveryId)))
      return { status: "ALREADY_CLAIMED", simulated: true };
    try {
      requireThat(
        this.policy.active &&
          this.policy.allowlist.has(c.destinationId) &&
          (await this.revalidate(c)),
        "AUTHORIZATION_REVOKED",
        403,
      );
      await this.journal.complete(c.deliveryId, "SIMULATED");
      return { status: "SIMULATED", simulated: true };
    } catch (e) {
      await this.journal.complete(c.deliveryId, "UNCERTAIN");
      throw e;
    }
  }
}
