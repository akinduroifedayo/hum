import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type {
  CloseOut,
  CloseOutAiField,
  CloseOutDraft,
  Role,
  WorkOrderDetail,
} from "@hum/session";
import { type Change, mediaDigest, type Receipt, sha256 } from "@hum/sync";
import { type AiConfig, parseAiConfig } from "../src/ai.ts";
import { readyToSchedule, startSyncHarness } from "./sync-harness.ts";

// A site that drafts close-outs from a recording (#165), for the draft's
// tests. Sample: WO-1048 Pneumatic gripper air leak at manifold, Case
// Packer CP-04; Dana Reyes leads, Marco Velez works with her, Ahmed
// Siddiqui isn't on it, Priya Nair plans, Sam Kim supervises. The provider
// is a fake `fetch` whose next answer each test sets.

export const MANAGED: AiConfig = parseAiConfig(
  {
    install: "cloud",
    managed: {
      id: "hum-managed",
      label: "Managed sample",
      base_url: "https://managed.example.test",
      check_path: "/check",
      request_path: "/run",
      no_training: true,
    },
  },
  { HUM_AI_MANAGED_KEY: "managed-sample-key" },
);

export const GOOD_ANSWER = {
  transcript: "La pinza perdía aire en el colector. Cambié la junta tórica.",
  spoken_language: "es",
  problem: { key: "leaking" },
  cause: { key: "wear" },
  remedy: { key: "replaced" },
  parts_used: [{ name: "O-ring 12 mm", quantity: 2 }],
  follow_up: { title: "Check manifold seals on CP-03" },
};

export type Reply =
  | { status: number; body: unknown }
  | "unreachable"
  /** Held until `release()`: a call cut off mid-way. */
  | "hold";

export type Answer = Partial<WorkOrderDetail> & {
  error?: string;
  field?: string;
  problem?: string;
  closeout?: CloseOut | null;
  closeout_draft?: CloseOutDraft | null;
  closeout_ai_fields?: CloseOutAiField[];
};

const PART = 64 * 1024;

export async function setUpDrafts(
  options: {
    ai?: boolean;
    now?: () => number;
    reviewOutsideWrites?: (siteId: string) => boolean;
  } = {},
) {
  const reply: { next: Reply } = { next: { status: 200, body: GOOD_ANSWER } };
  const sent: Array<{ feature: string; data: Record<string, unknown> }> = [];
  let release = () => {};
  const fakeFetch: typeof fetch = async (_url, init) => {
    if (!init?.body) return new Response(null, { status: 204 });
    const current = reply.next;
    sent.push(JSON.parse(String(init.body)));
    if (current === "unreachable") throw new TypeError("fetch failed");
    if (current === "hold")
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    const answer = current === "hold" ? GOOD_ANSWER : current.body;
    return Response.json(answer, {
      status: current === "hold" ? 200 : current.status,
    });
  };
  const h = await startSyncHarness({
    now: options.now,
    reviewOutsideWrites: options.reviewOutsideWrites,
    ...(options.ai === false
      ? {}
      : { ai: { config: MANAGED, fetch: fakeFetch } }),
  });
  const people = new Map<string, string>();
  const roleOf: Record<string, Role> = {
    Planner: "Planner",
    Supervisor: "Supervisor",
    Manager: "Manager",
    Viewer: "Viewer",
    Dana: "Technician",
    Marco: "Team lead",
    Ahmed: "Technician",
  };
  const names: Record<string, string> = {
    Planner: "Priya Nair",
    Supervisor: "Sam Kim",
    Manager: "Mia Manager",
    Viewer: "Vic Viewer",
    Dana: "Dana Reyes",
    Marco: "Marco Velez",
    Ahmed: "Ahmed Siddiqui",
  };
  for (const who of Object.keys(roleOf))
    people.set(who, await h.person(names[who] as string));
  const site = await h.createSite("Dallas Plant 02", []);
  const made = await withActor(h.pool, h.admin, async (tx) => {
    for (const [who, person] of people)
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [roleOf[who]],
      });
    const line = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Line 3",
    });
    const packer = await createRecord(tx, "asset", {
      site_id: site.id,
      name: "Case Packer CP-04",
      location_id: line.id,
    });
    return { packer };
  });
  const tokens = new Map<string, string>();
  for (const [who, person] of people)
    tokens.set(who, (await h.signIn(person)).token);
  const id = (who: string) => people.get(who) as string;
  const token = (who: string) => tokens.get(who) as string;

  const call = async (
    who: string,
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const raw = body instanceof Uint8Array;
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: {
        ...h.bearer(token(who)),
        ...(body === undefined
          ? {}
          : {
              "content-type": raw
                ? "application/octet-stream"
                : "application/json",
            }),
        ...headers,
      },
      ...(body === undefined
        ? {}
        : { body: raw ? body : JSON.stringify(body) }),
    });
    const text = await res.text();
    return {
      status: res.status,
      body: (text ? JSON.parse(text) : {}) as Answer,
    };
  };

  /** A Breakdown work order In progress, Dana leading, Marco with her, an hour logged. */
  const inProgress = async (workType = "breakdown"): Promise<string> => {
    const created = await call(
      "Planner",
      "POST",
      `/api/sites/${site.id}/work-orders`,
      {
        asset_id: made.packer.id,
        location_id: null,
        title: "Pneumatic gripper air leak at manifold",
        work_type: workType,
        sub_type_id: null,
        description: null,
        estimated_hours: 1,
        urgency: "high",
      },
    );
    const wo = created.body.work_order?.id as string;
    await call("Planner", "PATCH", `/api/work-orders/${wo}`, {
      lead_id: id("Dana"),
      assignee_ids: [id("Marco")],
    });
    await call("Planner", "POST", `/api/work-orders/${wo}/plan`, {
      from: "approved",
    });
    await readyToSchedule(h.pool, h.admin, wo);
    await call("Planner", "POST", `/api/work-orders/${wo}/schedule`, {
      from: "planned",
    });
    const started = await call("Dana", "POST", `/api/work-orders/${wo}/start`, {
      from: "scheduled",
    });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const logged = await call("Dana", "POST", `/api/work-orders/${wo}/time`, {
      kind: "manual",
      started_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
      ended_at: new Date(Date.now() - 3_600_000).toISOString(),
    });
    assert.equal(logged.status, 201, JSON.stringify(logged.body));
    return wo;
  };

  let changes = 0;
  /** Dana's recording on the work order: its create through sync, then (unless `upload` is false) its bytes. */
  const record = async (
    wo: string,
    {
      upload = true,
      kind = "recording",
      size = 3000,
      outcome = "applied",
    }: {
      upload?: boolean;
      kind?: string;
      size?: number;
      outcome?: string;
    } = {},
  ): Promise<string> => {
    const bytes = randomBytes(size);
    const parts: Uint8Array[] = [];
    for (let at = 0; at < bytes.length; at += PART)
      parts.push(bytes.subarray(at, at + PART));
    const media = randomUUID();
    const change: Change = {
      change_id: `draft-media-${++changes}-${media}`,
      table: "media",
      record_id: media,
      site_id: site.id,
      op: "create",
      fields: {
        work_order_id: wo,
        kind,
        mime_type: kind === "recording" ? "audio/mp4" : "image/jpeg",
        byte_size: bytes.length,
        part_size: PART,
        part_count: parts.length,
        duration_ms: kind === "recording" ? 42_000 : null,
        digest: mediaDigest(parts.map((p) => sha256(p))),
      },
      base: {},
      made_at: new Date().toISOString(),
    };
    const pushed = await call("Dana", "POST", "/api/sync/push", {
      changes: [change],
    });
    const receipt = (pushed.body as { receipts?: Receipt[] }).receipts?.[0];
    assert.equal(receipt?.outcome, outcome, JSON.stringify(receipt));
    if (upload)
      for (const [i, part] of parts.entries()) {
        const put = await call(
          "Dana",
          "PUT",
          `/api/media/${media}/parts/${i}`,
          part,
          {
            "x-hum-part-sha256": Buffer.from(sha256(part)).toString("hex"),
          },
        );
        assert.equal(put.status, 200, JSON.stringify(put.body));
      }
    await h.closeOutDrafts.idle();
    return media;
  };

  const draftOf = async (wo: string) =>
    (await call("Dana", "GET", `/api/work-orders/${wo}`)).body.closeout_draft ??
    null;

  /** Switches Structured close-out off or on at the site (AI rule 8). */
  const feature = (on: boolean) =>
    withActor(h.pool, h.admin, async (tx) => {
      const row = await tx.client.query<{ id: string; features: object }>(
        "SELECT id, features FROM site_ai_setting WHERE site_id = $1",
        [site.id],
      );
      const features = { structured_close_out: on };
      if (row.rows[0])
        await updateRecord(tx, "site_ai_setting", row.rows[0].id, {
          features: { ...row.rows[0].features, ...features },
        });
      else
        await createRecord(tx, "site_ai_setting", {
          site_id: site.id,
          mode: "on",
          features,
        });
    });

  return {
    h,
    site,
    reply,
    sent,
    waitForRequest: async (before: number) => {
      const deadline = performance.now() + 10_000;
      while (sent.length === before) {
        assert.ok(
          performance.now() < deadline,
          "provider did not receive the draft request",
        );
        await new Promise((r) => setTimeout(r, 20));
      }
    },
    release: () => release(),
    id,
    token,
    call,
    inProgress,
    record,
    draftOf,
    feature,
    packer: made.packer.id,
  };
}

export type DraftFixture = Awaited<ReturnType<typeof setUpDrafts>>;
