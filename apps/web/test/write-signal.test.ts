import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createCaller, observeWrites, writeSignal } from "../src/api-call.ts";
import { createAssetTypesApi } from "../src/asset-types-api.ts";
import { activityAsk, activityFilter, requestKey } from "../src/audit-model.ts";
import { createConflictsApi } from "../src/conflicts-api.ts";
import { createPeopleApi } from "../src/people-api.ts";
import { createPmRecoveryPlanApi } from "../src/pm-recovery-plan-api.ts";
import { createRequestsApi } from "../src/requests-api.ts";
import { createWorkOrdersApi } from "../src/work-orders-api.ts";

// Activity used to load again only when each screen passed and bumped a
// `version` (#232, #247, #254). Now Hum's answer to any write moves the one
// signal every record's Activity asks with, so a screen has nothing to pass.

const SCOPE = "org-1/person-1/site-1/regular";
const TYPE = "00000000-0000-4000-8000-0000000000a1";
const OWEN = "00000000-0000-4000-8000-0000000000c1";
const SITE = "00000000-0000-4000-8000-000000000d02";
const ORDER = "00000000-0000-4000-8000-0000000000e1";
const RECORDING = "00000000-0000-4000-8000-0000000000f1";

const answering =
  (status: number, body: unknown = {}): typeof fetch =>
  async () =>
    Response.json(body, { status });
const offline: typeof fetch = async () => {
  throw new TypeError("Failed to fetch");
};

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function moved(run: () => Promise<unknown>): Promise<number> {
  const before = writeSignal.current();
  return run().then(() => writeSignal.current() - before);
}

describe("the write signal (api-call.ts)", () => {
  it("moves when Hum answers a write, refused or not", async () => {
    const call = createCaller(observeWrites(answering(200)), () => null);
    assert.equal(
      await moved(() => call("/api/x", { method: "POST" }, () => null)),
      1,
    );
    const refused = createCaller(
      observeWrites(answering(409, { error: "roles_changed" })),
      () => null,
    );
    assert.equal(
      await moved(() => refused("/api/x", { method: "PATCH" }, () => null)),
      1,
    );
  });

  it("stays put while a report looks for requests like it (#1693)", async () => {
    const api = createRequestsApi(
      observeWrites(answering(200, { matches: [] })),
    );
    assert.equal(
      await moved(() => api.matches("label", "Seal leaking", ORDER)),
      0,
    );
  });

  it("stays put for just those looks, and moves for the writes beside them (#1693, #1502, #1505)", async () => {
    const post = (
      path: string,
      method: "POST" | "PUT" | "PATCH" | "DELETE" = "POST",
      status = 200,
    ) =>
      moved(() =>
        createCaller(observeWrites(answering(status)), () => null)(
          path,
          { method },
          () => null,
        ),
      );
    const label = "/api/requester/labels/label-1";
    const rules = `/api/sites/${SITE}/automation-rules`;
    for (const look of [
      `${label}/matches`,
      `${rules}/preview`,
      `${rules}/draft`,
    ]) {
      assert.equal(await post(look), 0, look);
      // Only as a POST, and only that path to its end.
      assert.equal(await post(look, "PATCH"), 1, `PATCH ${look}`);
      assert.equal(await post(`${look}/x`), 1, `${look}/x`);
    }
    for (const write of [
      "/api/requester/requests",
      label,
      `/api/requester/labels/a/b/matches`,
      `/api/sites/${SITE}/matches`,
      rules,
      `${rules}/draft/decision`,
      `${rules}/rule-1/pause`,
      `${rules}/rule-1/preview`,
      `${rules}/rule-1/draft`,
      `/api/automation-rules/preview`,
    ]) {
      assert.equal(await post(write), 1, write);
      assert.equal(await post(write, "POST", 409), 1, `refused ${write}`);
    }
    assert.equal(await post(`${rules}/rule-1`, "PUT"), 1);
    assert.equal(await post(`${rules}/rule-1`, "DELETE"), 1);
  });

  it("stays put for a read and with no connection", async () => {
    const read = createCaller(observeWrites(answering(200)), () => null);
    assert.equal(
      await moved(() => read("/api/x", { method: "GET" }, () => null)),
      0,
    );
    const dropped = createCaller(observeWrites(offline), () => null);
    let answer: unknown;
    assert.equal(
      await moved(async () => {
        answer = await dropped("/api/x", { method: "POST" }, () => null);
      }),
      0,
    );
    assert.deepEqual(answer, {
      ok: false,
      error: { error: "no_connection" },
    });
  });

  it("tells subscribers, and stops once they leave", async () => {
    let told = 0;
    const leave = writeSignal.subscribe(() => told++);
    const call = createCaller(observeWrites(answering(200)), () => null);
    await call("/api/x", { method: "POST" }, () => null);
    leave();
    await call("/api/x", { method: "POST" }, () => null);
    assert.equal(told, 1);
  });

  it("keeps Activity current without reloading for Undo timer renewals", async () => {
    globalThis.fetch = answering(200, { left_ms: 5_000, held: true });
    const conflicts = createConflictsApi();
    assert.equal(
      await moved(async () => {
        assert.deepEqual(
          await conflicts.holdUndo("conflict-1", "change-1", true),
          {
            ok: true,
            value: { left_ms: 5_000, held: true },
          },
        );
      }),
      0,
    );
  });

  it("stays put for a move preview, and moves for the move itself (#1121)", async () => {
    const post = (
      path: string,
      status = 200,
      method: "POST" | "PATCH" = "POST",
    ) =>
      moved(() =>
        createCaller(observeWrites(answering(status)), () => null)(
          path,
          { method },
          () => null,
        ),
      );
    const move = `/api/work-orders/${ORDER}/part-reservations`;
    assert.equal(await post(`${move}/preview`), 0);
    assert.equal(await post(move), 1);
    assert.equal(await post(move, 409), 1);
    assert.equal(await post(`${move}/preview`, 200, "PATCH"), 1);
    // A review that moved the signal would reload the job and end itself (#1704).
    const fill = `/api/work-orders/${ORDER}/part-shortage-fills`;
    assert.equal(await post(`${fill}/preview`), 0);
    assert.equal(await post(fill), 1);
    for (const near of [
      `${move}/preview/x`,
      `/api/work-orders/a/b/part-reservations/preview`,
      `/api/sites/${SITE}/part-reservations/preview`,
    ])
      assert.equal(await post(near), 1, near);
  });

  it("stays put for a PM recovery review, and moves for its save (#1264)", async () => {
    const change = { kind: "plan" } as const;
    const api = createPmRecoveryPlanApi(
      SITE,
      observeWrites(answering(200, { rows: [], loads: [], saved: 1 })),
    );
    assert.equal(
      await moved(() => api.review({ work_order_ids: [ORDER], change })),
      0,
    );
    assert.equal(
      await moved(() =>
        api.confirm({
          orders: [{ work_order_id: ORDER, version: 1 }],
          change,
          reason: null,
        }),
      ),
      1,
    );
  });

  it("stays put for a question to Ask Hum (#1259)", async () => {
    const post = (path: string) =>
      moved(() =>
        createCaller(observeWrites(answering(200)), () => null)(
          path,
          { method: "POST" },
          () => null,
        ),
      );
    assert.equal(await post(`/api/sites/${SITE}/ask`), 0);
    assert.equal(await post(`/api/sites/${SITE}/ask/x`), 1);
    assert.equal(await post(`/api/sites/${SITE}/work-orders`), 1);
  });

  it("stays put for preparing report figures, and moves for a dismissal (#1300)", async () => {
    const send = (path: string, method: "POST" | "PUT" = "POST") =>
      moved(() =>
        createCaller(observeWrites(answering(200)), () => null)(
          `/api/sites/${SITE}/${path}`,
          { method },
          () => null,
        ),
      );
    assert.equal(await send("report-runs"), 0);
    assert.equal(await send(`report-runs/${ORDER}/cancel`), 0);
    assert.equal(await send(`report-runs/${ORDER}/exports`), 1);
    assert.equal(await send(`report-runs/${ORDER}/dismissal`, "PUT"), 1);
  });

  it("stays put for files sent beside an import, and moves when it runs (#1485)", async () => {
    const send = (path: string, method: "POST" | "PUT" = "POST") =>
      moved(() =>
        createCaller(observeWrites(answering(200)), () => null)(
          `/api/sites/${SITE}/imports${path}`,
          { method },
          () => null,
        ),
      );
    assert.equal(await send(`/attachments/${ORDER}`, "PUT"), 0);
    assert.equal(await send(`/attachments/${ORDER}/cancel`), 0);
    assert.equal(await send(""), 1);
  });

  it("stays put for Backlog history, and moves for Backlog's own writes", async () => {
    const send = (path: string, method: "POST" | "PUT" = "POST") =>
      moved(() =>
        createCaller(observeWrites(answering(200)), () => null)(
          `/api/sites/${SITE}/backlog/${path}`,
          { method },
          () => null,
        ),
      );
    assert.equal(await send("history"), 0);
    assert.equal(await send("history", "PUT"), 1);
    assert.equal(await send("history/x"), 1);
    assert.equal(await send("follow-up"), 1);
  });

  it("is what every API reaches Hum with when none is given", async () => {
    globalThis.fetch = answering(409, { error: "roles_changed" });
    assert.equal(
      await moved(() =>
        createPeopleApi().changeRoles(OWEN, {
          scope: "site",
          site_id: SITE,
          roles: ["Supervisor"],
          from: ["Technician"],
        }),
      ),
      1,
    );
    globalThis.fetch = answering(200, { people: [] });
    assert.equal(await moved(() => createPeopleApi().list(SITE)), 0);
  });
});

describe("a record's Activity asks again after a write (#247, #254)", () => {
  const ask = (table: "asset_type" | "person" | "work_order", id: string) =>
    activityAsk(
      requestKey(SCOPE, activityFilter(table, id, null)),
      writeSignal.current(),
    );

  it("a saved asset type field changes its Activity's ask (#247)", async () => {
    globalThis.fetch = answering(200, {});
    const before = ask("asset_type", TYPE);
    await createAssetTypesApi().change(SITE, TYPE, 4, {
      kind: "move-field",
      fieldId: "f-stroke",
      direction: "up",
    });
    assert.notEqual(ask("asset_type", TYPE), before);
  });

  it("a role change changes the person's Activity ask (#254)", async () => {
    globalThis.fetch = answering(200, { person: null });
    const before = ask("person", OWEN);
    await createPeopleApi().changeRoles(OWEN, {
      scope: "company",
      role: "Manager",
      from: null,
    });
    assert.notEqual(ask("person", OWEN), before);
  });

  // A file's entries show on its work order's Activity, though the write
  // names the file and leaves the work order's version alone (#282).
  it("deleting a recording changes its work order's Activity ask (#282)", async () => {
    globalThis.fetch = answering(200, { ok: true });
    const before = ask("work_order", ORDER);
    assert.deepEqual(await createWorkOrdersApi().deleteRecording(RECORDING), {
      ok: true,
      value: true,
    });
    assert.notEqual(ask("work_order", ORDER), before);
  });

  it("reading the record leaves its Activity's ask alone", async () => {
    globalThis.fetch = answering(200, {});
    const before = ask("asset_type", TYPE);
    await createAssetTypesApi().detail(SITE, TYPE);
    assert.equal(ask("asset_type", TYPE), before);
  });
});
