import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { withActor } from "@hum/db";
import type { WebhookInstall, WebhookSettings } from "@hum/session";
import { emitEvent } from "../src/events.ts";
import type { WebhookQueue } from "../src/webhook-delivery.ts";
import type { createWebhookSaveCheck } from "../src/webhook-send.ts";
import { createWebhookSetup } from "../src/webhook-setup.ts";
import type { SyncHarness } from "./sync-harness.ts";

type Io = Partial<Pick<WebhookQueue, "maySend" | "send" | "webhookPayload">> & {
  install?: WebhookInstall;
};

/** One site with the queue behind it, an invented payload and a clock to move. */
export async function webhookFixture(h: SyncHarness, io: Io = {}) {
  const site = (await h.createSite(`Maple ${randomUUID()}`, [])).id;
  let clock = Date.now();
  const now = () => new Date(clock);
  const sent: Parameters<WebhookQueue["send"]>[0][] = [];
  const delivery = {
    maySend: async () => true,
    webhookPayload: async () => ({ invented: "record" }) as object | null,
    send: async (request) => {
      sent.push(request);
      return { outcome: "accepted", status: 204 };
    },
    ...io,
  } as Pick<WebhookQueue, "maySend" | "send"> &
    Partial<Pick<WebhookQueue, "webhookPayload">>;
  const using = (
    install: WebhookInstall,
    check: ReturnType<typeof createWebhookSaveCheck> = async () => ({
      outcome: "ok",
      needs: "nothing",
    }),
    send?: WebhookQueue["send"],
  ) =>
    createWebhookSetup({
      pool: h.appPool,
      statement: { stated: install === "unstated" ? null : install },
      secretKey: key,
      now,
      delivery: send ? { ...delivery, send } : delivery,
      check,
    });
  const key = randomBytes(32);
  const setup = using(io.install ?? "self_host");
  const settings = (address: string): WebhookSettings => ({
    name: "Line board",
    address,
    events: ["work_reopened"],
    account: { role: "Planner" },
  });
  const add = async (
    address = "https://hooks.example.test/in",
    name?: string,
  ) => {
    const id = randomUUID();
    const saved = await setup.create(h.admin, site, {
      intent: id,
      ...settings(address),
      ...(name && { name }),
    });
    assert.ok("webhook" in saved, JSON.stringify(saved));
    return id;
  };
  const emit = () =>
    withActor(h.appPool, h.admin, (tx) =>
      emitEvent(tx, {
        siteId: site,
        kind: "work_reopened",
        recordId: randomUUID(),
      }),
    );
  const log = async (query = {}) => {
    const answer = await setup.deliveries(h.admin, site, query);
    assert.ok("deliveries" in answer, JSON.stringify(answer));
    return answer;
  };
  const view = async (id: string) => {
    const answer = await setup.detail(h.admin, site, id);
    assert.ok("webhook" in answer, JSON.stringify(answer));
    return answer.webhook;
  };
  return {
    now,
    view,
    site,
    setup,
    using,
    delivery,
    settings,
    sent,
    add,
    emit,
    log,
    by: (version = 1) => ({ intent: randomUUID(), version }),
    advance: (ms: number) => {
      clock += ms;
    },
  };
}
