import { randomBytes } from "node:crypto";
import {
  LocalSandboxExecutor,
  sign,
  type Command,
  type Journal,
  type LocalPolicy,
} from "./executor";
// Simulated executor has no WhatsApp credentials and never transmits messages.
export type PublishCommand = Command;
export interface PublishResult {
  state: "SIMULATED" | "UNCERTAIN";
  externalId?: string;
}
export class FakeConnector {
  private key = randomBytes(32).toString("hex");
  async publish(
    command: PublishCommand,
    policy: LocalPolicy,
    journal: Journal,
    revalidate: (c: Command) => Promise<boolean>,
    now: () => number,
  ): Promise<PublishResult> {
    const ex = new LocalSandboxExecutor(
      policy,
      this.key,
      journal,
      revalidate,
      now,
    );
    const r = await ex.execute(command, sign(command, this.key));
    return r.status === "SIMULATED"
      ? { state: "SIMULATED", externalId: "simulated:" + command.deliveryId }
      : { state: "UNCERTAIN" };
  }
}
