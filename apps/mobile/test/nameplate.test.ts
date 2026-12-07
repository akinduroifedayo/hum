import assert from "node:assert/strict";
import { it } from "node:test";
import type { NameplateReading } from "@hum/session";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { type PlateForm, plateReducer } from "../src/assets/nameplate.ts";

const photo = { uri: "data:image/jpeg;base64,sample", width: 120, height: 80 };
const empty: PlateForm = {
  photo: null,
  read: { kind: "idle" },
  draft: {
    typeId: "",
    nameplate: {
      make: "Typed make",
      model: "",
      serial_number: "",
      installed_on: "",
    },
    fields: {},
  },
};
const reading: NameplateReading = {
  id: "Sample.CaseSensitive",
  site_id: "sample-site",
  created_at: "2026-12-05T00:00:00.000Z",
  result: {
    outcome: "read",
    fields: [
      { n: 1, key: "make", value: "Read make", box: null },
      { n: 2, key: "model", value: "Read model", box: null },
      { n: 3, key: "serial_number", value: "Read serial", box: null },
    ],
    not_read: [],
    also_on_plate: [],
  },
};
const start = (form: PlateForm, request: number) =>
  plateReducer(plateReducer(form, { kind: "photo", photo }), {
    kind: "start",
    request,
  });
const answer = (form: PlateForm, request: number) =>
  plateReducer(form, { kind: "answer", request, reading, types: [] });

it("ignores answers from a replaced photo and from a stopped reading", () => {
  const readingAgain = start(start(empty, 1), 2);
  assert.equal(answer(readingAgain, 1), readingAgain);
  const stopped = plateReducer(readingAgain, { kind: "stop" });
  assert.equal(answer(stopped, 2), stopped);
});

it("fills empty fields and preserves typing when clearing, removing or retaking", () => {
  const proposed = answer(start(empty, 1), 1);
  assert.equal(proposed.draft.nameplate.make, "Typed make");
  assert.equal(proposed.draft.nameplate.model, "Read model");
  assert.equal(proposed.read.kind, "review");
  if (proposed.read.kind !== "review") throw new Error("Expected review");
  assert.equal(proposed.read.readingId, reading.id);
  assert.deepEqual(proposed.read.filled, {
    model: "Read model",
    serial_number: "Read serial",
  });
  const edited = plateReducer(proposed, {
    kind: "edit",
    key: "model",
    update: (draft) => ({
      ...draft,
      nameplate: { ...draft.nameplate, model: "Typed model" },
    }),
  });
  const cleared = plateReducer(edited, { kind: "clear" });
  for (const next of [
    cleared,
    plateReducer(edited, { kind: "remove" }),
    start(edited, 2),
  ]) {
    assert.deepEqual(next.draft.nameplate, {
      ...empty.draft.nameplate,
      model: "Typed model",
    });
  }
  assert.equal(cleared.read.kind === "review" && cleared.read.cleared, true);
  assert.equal(plateReducer(edited, { kind: "remove" }).photo, null);
});

it("keeps a confirmed proof apart from record fields and resends the reviewed values manually after verification fails", () => {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"));
  try {
    const nameplate = { reading_id: reading.id, cleared: false };
    const fields = { name: "Feed pump", make: "Typed make" };
    const made = store.create("asset", reading.site_id, fields, nameplate);
    const first = store.outbox()[0]?.change;
    assert.deepEqual(first?.nameplate, nameplate);
    assert.deepEqual(first?.fields, fields);
    store.applyReceipts([
      {
        change_id: made.change_id,
        outcome: "refused",
        reason: "invalid",
        detail: "nameplate_read_not_found",
      },
    ]);
    const resendId = store.resend(made.change_id, {});
    const resent = store
      .outbox()
      .find(({ change }) => change.change_id === resendId)?.change;
    assert.equal(resent?.record_id, made.record_id);
    assert.deepEqual(resent?.fields, fields);
    assert.equal(resent?.nameplate, undefined);
  } finally {
    store.close();
  }
});
