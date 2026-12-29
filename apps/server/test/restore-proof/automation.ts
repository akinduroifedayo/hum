import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { type AutomationRuleInput, MOST_RUNS_AN_HOUR } from "@hum/session";
import { createWebhookSetup } from "../../src/webhook-setup.ts";
import { automationPlant } from "../automation-plant.ts";
import { sampleDrafts } from "../restore-automation.ts";
import { type SyncHarness, services } from "../sync-harness.ts";

function saved<T extends object>(answer: T): Exclude<T, { error: unknown }> {
  if ("error" in answer) assert.fail(JSON.stringify(answer));
  return answer as Exclude<T, { error: unknown }>;
}

/** Other outcomes at a second mill, before Notices delivers its events. */
export async function seedAutomationHistory(h: SyncHarness) {
  const at = await automationPlant(h, "Spindle Mill");
  const { site, planner } = at;
  let requests = 0;
  const drafts = sampleDrafts(
    h,
    () => {
      requests++;
    },
    "Breakdowns",
    at.service,
  );
  for (const decision of ["accepted", "edited"]) {
    const reply = saved(
      await drafts.draft(
        planner,
        site,
        "When a breakdown is created, tell every Planner",
      ),
    );
    assert.ok(reply.kind === "draft" && reply.preview);
    const rule = {
      id: randomUUID(),
      ...(decision === "accepted"
        ? (reply.draft as AutomationRuleInput)
        : at.rule({
            name: "Reopened jobs",
            event: "work_reopened",
            conditions: [],
          })),
    };
    const { key } = saved(await at.service.preview(planner, site, rule));
    assert.equal(
      saved(
        await drafts.decide(planner, site, {
          proof: reply.proof,
          rule,
          preview_key: key,
        }),
      ).decision,
      decision,
    );
  }
  assert.equal(requests, 2);

  const manager = (await at.member("Mo Sample", "Manager")).person;
  await at.addOn(manager, site, at.rule({ name: "Busy line" }));
  const orders: string[] = [];
  for (let n = 0; n <= MOST_RUNS_AN_HOUR; n++)
    orders.push(await at.raise(`Busy line ${n}`));
  await at.run(orders);

  await at.member("Stan Sample", "Storekeeper");
  const { rows } = await h.pool.query(
    "SELECT organisation_id FROM site WHERE id=$1",
    [site],
  );
  const part = await at.make("part", {
    site_id: site,
    organisation_id: rows[0].organisation_id,
    name: "Drive belt",
    stock_unit: "each",
  });
  await at.addOn(
    planner,
    site,
    at.rule({
      name: "Order belts",
      actions: [{ kind: "suggest_purchase", part, quantity: 2 }],
    }),
  );

  let needs: "private" | "private_http" = "private";
  const hooks = createWebhookSetup({
    pool: h.appPool,
    statement: { stated: "self_host" },
    secretKey: randomBytes(32),
    check: async () => ({ outcome: "ok", needs }),
    delivery: {
      maySend: async () => true,
      webhookPayload: async () => ({}),
      send: async () =>
        needs === "private"
          ? { outcome: "no_answer" }
          : { outcome: "refused", reason: "certificate", problem: "untrusted" },
    },
  });
  const old = await h.createSite("Old Spindle Mill", []);
  for (const [id, private_addresses] of [
    [site, "http"],
    [old.id, "refused"],
  ] as const)
    saved(
      await hooks.changePrivateAddresses(h.admin, id, {
        intent: randomUUID(),
        private_addresses,
        version: 0,
      }),
    );
  for (const reason of ["failures", "paused", "restore"]) {
    needs = reason === "paused" ? "private_http" : "private";
    const id = randomUUID();
    const protocol = needs === "private" ? "https" : "http";
    const { webhook } = saved(
      await hooks.create(h.admin, site, {
        intent: id,
        name: `Board ${reason}`,
        address: `${protocol}://board.example.test/${reason}`,
        events: [],
        account: { role: "Planner" },
      }),
    );
    if (reason !== "restore") {
      const test = saved(
        await hooks.test(h.admin, site, id, {
          intent: randomUUID(),
          version: webhook.version,
        }),
      );
      // A refused try is shown to the caller as not accepted.
      assert.equal(
        test.outcome,
        reason === "paused" ? "not_accepted" : "no_answer",
      );
    }
    if (reason === "paused") {
      await at.addOn(
        planner,
        site,
        at.rule({
          name: "Send to board",
          actions: [{ kind: "webhook", webhook: id }],
        }),
      );
      const { version } = saved(await hooks.detail(h.admin, site, id)).webhook;
      saved(
        await hooks.changeState(
          h.admin,
          site,
          id,
          { intent: randomUUID(), version },
          "pause",
        ),
      );
      continue;
    }
    // Historical switch-offs, as in the webhook delivery fixture.
    await at.edit("webhook", id, {
      off_reason: reason,
      off_since: new Date(),
      ...(reason === "restore" ? { address: null, address_host: null } : {}),
    });
  }
  await at.run([await at.raise("Broken belt")]);
  saved(
    await services(h.appPool).people.changeRoles(h.admin, planner, {
      scope: "site",
      site_id: site,
      from: ["Planner"],
      roles: ["Technician"],
    }),
  );
}
