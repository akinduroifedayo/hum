import { createHash, randomUUID } from "node:crypto";
import { createRecord, withActor } from "@hum/db";
import type { AgentProposalKind } from "@hum/session";
import { applyComment } from "../src/comments.ts";
import type { SyncHarness } from "./sync-harness.ts";

type Send = (method: string, path: string, body: object) => Promise<unknown>;
/** Sends a change with an agent's key; gives the proposal's ID. */
type Propose = (method: string, path: string, body: object) => Promise<string>;

/**
 * One proposal of every kind an agent can make, by kind, each with the record
 * it links. A new kind doesn't compile until it is here.
 */
export async function everyKindOfProposal(
  h: SyncHarness,
  {
    site,
    location,
    asset,
    order,
    asker,
    agent,
    asPlanner,
    propose,
  }: {
    site: string;
    location: string;
    asset: string;
    order: string;
    asker: string;
    /** The agent that proposes. */
    agent: string;
    asPlanner: Send;
    propose: Propose;
  },
) {
  const { priority } = (
    await h.pool.query<{ priority: number }>(
      "SELECT priority FROM work_order WHERE id = $1",
      [order],
    )
  ).rows[0] as { priority: number };
  const [fan, bay, filler] = await withActor(h.appPool, h.admin, async (tx) => [
    await createRecord(tx, "asset", {
      site_id: site,
      name: "Packer fan",
      location_id: location,
    }),
    await createRecord(tx, "location", { site_id: site, name: "Packing bay" }),
    await createRecord(tx, "asset", {
      site_id: site,
      name: "Filler",
      location_id: location,
    }),
  ]);
  const { meter } = (await asPlanner(
    "POST",
    `/api/sites/${site}/assets/${filler.id}/meters`,
    {
      name: "Strokes",
      kind: "counter",
      unit: "strokes",
    },
  )) as { meter: { id: string } };
  const request = randomUUID();
  await withActor(h.appPool, asker, (tx) =>
    createRecord(tx, "request", {
      id: request,
      site_id: site,
      asset_id: asset,
      location_id: location,
      description: "Guard is loose",
      token_hash: createHash("sha256").update(request).digest("hex"),
      device_hash: "b".repeat(64),
      ip_hash: "b".repeat(64),
    }),
  );
  const note = randomUUID();
  const obsolete = randomUUID();
  await withActor(h.appPool, agent, async (tx) => {
    for (const [id, body] of [
      [note, "Seal is dry"],
      [obsolete, "Duplicate guard note"],
    ] as const)
      await applyComment(tx, {
        id,
        site,
        madeAt: null,
        offline: false,
        fields: { work_order_id: order, body, mentions: [] },
      });
  });
  const at = `/api/sites/${site}`;
  const work = { asset_id: asset, location_id: null, work_type: "corrective" };
  const ask = async (
    table: string | null,
    linked: string | null,
    ...proposed: Parameters<Propose>
  ) => ({ table, linked, id: await propose(...proposed) });
  return {
    create: await ask(null, null, "POST", `${at}/work-orders`, {
      ...work,
      accept_proposal: true,
      title: "Replace the gearbox",
      urgency: "normal",
    }),
    change: await ask(
      "work_order",
      order,
      "PATCH",
      `/api/work-orders/${order}`,
      {
        accept_proposal: true,
        estimated_hours: 7,
      },
    ),
    priority: await ask(
      "work_order",
      order,
      "POST",
      `/api/work-orders/${order}/priority`,
      { accept_proposal: true, from: priority, to: priority === 2 ? 3 : 2 },
    ),
    asset_create: await ask(null, null, "POST", `${at}/assets`, {
      id: randomUUID(),
      name: "Labeller L-9",
      location_id: location,
    }),
    asset_change: await ask("asset", fan.id, "PATCH", `/api/assets/${fan.id}`, {
      model: "PF-20",
    }),
    location_create: await ask(null, null, "POST", `${at}/locations`, {
      id: randomUUID(),
      name: "Bay 7",
      parent_id: location,
    }),
    location_change: await ask(
      "location",
      bay.id,
      "PATCH",
      `/api/locations/${bay.id}`,
      { name: "Packing bay A" },
    ),
    triage: await ask(
      "request",
      request,
      "POST",
      `/api/requests/${request}/decision`,
      {
        accept_proposal: true,
        kind: "approve",
        title: "Refit the guard",
        work_type: "corrective",
      },
    ),
    meter_reading: await ask(
      "asset",
      filler.id,
      "POST",
      `${at}/meters/${meter.id}/readings`,
      { value: 120, recorded_at: new Date(Date.now() - 60_000).toISOString() },
    ),
    comment: await ask(
      "work_order",
      order,
      "POST",
      `/api/work-orders/${order}/comments`,
      { body: "Belt is worn at the edge", mentions: [] },
    ),
    comment_edit: await ask(
      "work_order",
      order,
      "PATCH",
      `/api/work-orders/${order}/comments/${note}`,
      { body: "Seal is dry and cracked", mentions: [] },
    ),
    comment_withdraw: await ask(
      "work_order",
      order,
      "POST",
      `/api/work-orders/${order}/comments/${obsolete}/withdraw`,
      {},
    ),
    status_move: await ask(
      "work_order",
      order,
      "POST",
      `/api/work-orders/${order}/plan`,
      { accept_proposal: true, from: "to_plan" },
    ),
    request_create: await ask(null, null, "POST", `${at}/requests`, {
      accept_proposal: true,
      asset_id: asset,
      location_id: null,
      description: "Outfeed bearing is running hot",
    }),
  } satisfies Record<AgentProposalKind, object>;
}
