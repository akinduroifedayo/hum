import assert from "node:assert/strict";
import test from "node:test";
import {
  createTimeSheetExportApi,
  type TimeSheetExportRecord,
  type TimeSheetPress,
} from "../src/time-sheet-export-api.ts";
import { emptyExport, receiveExport } from "../src/time-sheet-export-model.ts";

const press: TimeSheetPress = {
  pressId: "664f5c5b-1fa0-4347-b050-1f70f55b972b",
  from: "2026-11-30",
  to: "2026-12-06",
  people: [
    "51b5a061-7127-414c-8ae6-c64660af573d",
    "6678c745-5946-4749-9ee1-dafd3a05865f",
  ],
};
const counting: TimeSheetExportRecord = {
  ...press,
  state: "counting",
  count: null,
  version: "9007199254740992",
  startedAt: "2026-12-07T15:40:00.000Z",
  finishedAt: null,
};
const ready: TimeSheetExportRecord = {
  ...counting,
  state: "ready",
  count: 214,
  version: "9007199254740993",
  finishedAt: "2026-12-07T15:46:00.000Z",
};

test("an accepted record clears the local press, and stale reads cannot replace it", () => {
  const local = {
    ...emptyExport,
    local: { kind: "unconfirmed" as const, press },
  };
  const current = receiveExport(local, counting);
  assert.equal(current.local, null);
  const settled = receiveExport(current, ready);
  assert.equal(settled.record, ready);
  assert.equal(receiveExport(settled, counting), settled);
  assert.equal(receiveExport(settled, null), settled);
});

test("the latest export route sends the record directly and keeps the whole selection", async () => {
  const api = createTimeSheetExportApi(async (path) => {
    assert.equal(path, "/api/sites/site/time-sheet/exports");
    return Response.json(ready);
  });
  assert.deepEqual(await api.latest("site", new AbortController().signal), {
    ok: true,
    value: ready,
  });
});

test("a resend carries the same selection and UUID, and a refusal can carry another record", async () => {
  const other = {
    ...counting,
    pressId: "6ed5a809-951b-47fb-800b-c6e46a76c823",
  };
  const sent: unknown[] = [];
  const api = createTimeSheetExportApi(async (_, init) => {
    assert.equal(init?.method, "POST");
    assert.equal(typeof init?.body, "string");
    sent.push(JSON.parse(String(init?.body)));
    return Response.json(
      { decision: "refused", record: other },
      { status: 409 },
    );
  });
  const first = await api.press("site", press);
  assert.deepEqual(await api.press("site", press), first);
  assert.deepEqual(sent, [press, press]);
  assert.deepEqual(first, {
    ok: true,
    value: { decision: "refused", record: other },
  });
});

test("only an explicit download reads CSV, and expiry is reported by the server", async () => {
  const api = createTimeSheetExportApi(async (path, init) => {
    assert.equal(path, `/api/sites/site/time-sheet/exports/${press.pressId}`);
    assert.equal(init?.method ?? "GET", "GET");
    return Response.json({ error: "expired" }, { status: 410 });
  });
  assert.deepEqual(
    await api.download("site", ready, new AbortController().signal),
    {
      ok: false,
      error: { error: "expired" },
    },
  );
});
