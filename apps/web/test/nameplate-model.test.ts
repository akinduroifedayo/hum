import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AssetType, AssetTypeField, NameplateReading } from "@hum/session";
import { openAssetDraft } from "../src/assets-model.ts";
import { nameplateCopy as words } from "../src/nameplate-copy.ts";
import {
  awaitsReading,
  bannerOf,
  boxesOf,
  fieldMarkOf,
  marksOf,
  type NameplateAction,
  type NameplateForm,
  nameplateInputOf,
  nameplateReducer,
  openNameplateForm,
  panelViewOf,
  readValueText,
} from "../src/nameplate-model.ts";
import { assertNoBannedTerms } from "./glossary.ts";

function field(
  id: string,
  name: string,
  kind: AssetTypeField["kind"],
): AssetTypeField {
  return { id, name, kind, required: false, usedOn: 0, samples: [] };
}

const motor: AssetType = {
  id: "motor",
  name: "Motor",
  starter: true,
  drawing: null,
  archivedAt: null,
  updatedAt: "2026-12-05T10:00:00.000Z",
  siteCount: 0,
  totalCount: 0,
  version: 1,
  defaults: null,
  defaultPms: [],
  frequentCheck: false,
  fields: [
    { ...field("speed", "Speed", "number"), unit: "RPM" },
    {
      ...field("duty", "Duty", "choice"),
      options: [{ id: "s1", label: "S1 continuous", removed: false }],
    },
    field("frame", "Frame size", "text"),
  ],
  removedFields: [],
};

const typeOf = (id: string) => (id === motor.id ? motor : undefined);
const box = { x: 0.1, y: 0.1, w: 0.3, h: 0.1 };
const photo = { url: "blob:plate", base64: "/9j/", width: 1200, height: 900 };

const plate: NameplateReading = {
  id: "reading-1",
  site_id: "site",
  created_at: "2026-12-05T10:12:00.000Z",
  result: {
    outcome: "read",
    fields: [
      { n: 1, key: "asset_type", value: "motor", box: null },
      { n: 2, key: "make", value: "Northwind Motor Works", box },
      { n: 3, key: "model", value: "NW-200L", box },
      { n: 5, key: "field:speed", value: 1785, box },
      { n: 6, key: "field:duty", value: "s1", box },
    ],
    not_read: [
      { n: 4, key: "serial_number", reason: "glare", box },
      { n: 7, key: "field:frame", reason: "worn", box: null },
    ],
    also_on_plate: ["60 Hz"],
  },
};

const start = () =>
  openNameplateForm(
    openAssetDraft({
      kind: "create",
      id: "new",
      locationId: "room",
      parent: null,
    }),
  );

function run(form: NameplateForm, ...actions: NameplateAction[]) {
  return actions.reduce(nameplateReducer, form);
}

const answered = (
  reading: NameplateReading = plate,
  seq = 1,
): NameplateAction => ({ kind: "read_answered", seq, reading, typeOf });
const type = (key: string, value: string): NameplateAction => ({
  kind: "edit",
  update: (draft) =>
    key.startsWith("field:")
      ? { ...draft, fields: { ...draft.fields, [key.slice(6)]: value } }
      : { ...draft, nameplate: { ...draft.nameplate, [key]: value } },
});
const reading = (form = start()) =>
  run(form, { kind: "photo", photo }, { kind: "read_started", seq: 1 });

describe("the nameplate photo panel", () => {
  it("walks empty, reading, proposal and Clear what Hum read", () => {
    const online = { reads: true, online: true };
    assert.deepEqual(panelViewOf(start(), online), {
      kind: "empty",
      undecodable: false,
      aiOff: false,
    });
    const busy = reading();
    assert.equal(panelViewOf(busy, online).kind, "reading");
    assert.equal(awaitsReading(busy, "make"), true);
    const proposal = run(busy, answered());
    assert.deepEqual(panelViewOf(proposal, online), {
      kind: "proposal",
      photo,
      cleared: false,
    });
    assert.deepEqual(nameplateInputOf(proposal), {
      reading_id: "reading-1",
      cleared: false,
    });
    const cleared = run(proposal, { kind: "clear" });
    assert.deepEqual(nameplateInputOf(cleared), {
      reading_id: "reading-1",
      cleared: true,
    });
    assert.equal(cleared.draft.typeId, "");
    assert.equal(cleared.draft.nameplate.make, "");
    assert.equal(marksOf(cleared).size, 0);
    assert.equal(bannerOf(cleared), null);
    assert.deepEqual(boxesOf(cleared), []);
  });

  it("fills only empty fields and never what was typed, even during the read", () => {
    const typedFirst = run(start(), type("model", "Typed before"));
    const form = run(
      reading(typedFirst),
      type("make", "Typed while reading"),
      answered(),
    );
    assert.equal(form.draft.nameplate.make, "Typed while reading");
    assert.equal(form.draft.nameplate.model, "Typed before");
    assert.equal(form.draft.typeId, "motor");
    assert.deepEqual(form.draft.fields, { speed: "1785", duty: "s1" });
    assert.deepEqual(
      [...marksOf(form)],
      [
        ["asset_type", 1],
        ["field:speed", 5],
        ["field:duty", 6],
      ],
    );
    assert.equal(fieldMarkOf(form, "make"), null);
  });

  it("keeps the type and manually edited ratings when removing suggestions", () => {
    const edited = run(reading(), answered(), type("field:speed", "1765"));
    const actions: NameplateAction[] = [
      { kind: "clear" },
      { kind: "remove" },
      { kind: "photo", photo },
    ];
    for (const action of actions) {
      const next = run(edited, action);
      assert.equal(next.draft.typeId, "motor");
      assert.equal(next.draft.fields.speed, "1765");
      assert.equal(next.draft.fields.duty, "");
      assert.equal(marksOf(next).size, 0);
    }
  });

  it("skips type fields when the person chose another type, and an unknown proposed type", () => {
    const pump = { ...motor, id: "pump", name: "Pump", fields: [] };
    const form = run(
      reading(),
      { kind: "edit", update: (d) => ({ ...d, typeId: "pump" }) },
      {
        kind: "read_answered",
        seq: 1,
        reading: plate,
        typeOf: (id) => (id === "pump" ? pump : undefined),
      },
    );
    assert.equal(form.draft.typeId, "pump");
    assert.deepEqual(form.draft.fields, {});
    assert.deepEqual([...marksOf(form).keys()], ["make", "model"]);
  });

  it("takes the mark away on an edit and gives it back when Hum's value is typed again", () => {
    const proposal = run(reading(), answered());
    const edited = run(proposal, type("field:speed", "1765"));
    assert.deepEqual(fieldMarkOf(edited, "field:speed"), {
      kind: "edited",
      n: 5,
      read: "1785",
    });
    assert.deepEqual(
      boxesOf(edited).find((b) => b.n === 5),
      { n: 5, box, look: "edited" },
    );
    assert.deepEqual(bannerOf(edited), { read: 5, marked: 4, changed: true });
    const back = run(edited, type("field:speed", "1785"));
    assert.deepEqual(fieldMarkOf(back, "field:speed"), { kind: "ai", n: 5 });
  });

  it("says why a field wasn't read until the person types it", () => {
    const proposal = run(reading(), answered());
    assert.deepEqual(fieldMarkOf(proposal, "serial_number"), {
      kind: "not_read",
      n: 4,
      reason: "glare",
    });
    assert.deepEqual(
      boxesOf(proposal).map((b) => [b.n, b.look]),
      [
        [2, "ai"],
        [3, "ai"],
        [4, "not_read"],
        [5, "ai"],
        [6, "ai"],
      ],
    );
    const typed = run(proposal, type("serial_number", "SN-1"));
    assert.equal(fieldMarkOf(typed, "serial_number"), null);
  });

  it("shows Hum's value in the form's words", () => {
    const name = (id: string) => (id === "motor" ? "Motor" : undefined);
    assert.equal(readValueText("asset_type", "motor", motor, name), "Motor");
    assert.equal(readValueText("field:speed", "1785", motor, name), "1785 RPM");
    assert.equal(
      readValueText("field:duty", "s1", motor, name),
      "S1 continuous",
    );
    assert.equal(readValueText("make", "NW", motor, name), "NW");
  });

  it("keeps an unreadable photo and empties nothing typed when it is removed or retaken", () => {
    const unreadable = run(
      reading(run(start(), type("make", "Mine"))),
      answered({
        ...plate,
        result: { outcome: "unreadable", reason: "out_of_focus" },
      }),
    );
    assert.deepEqual(panelViewOf(unreadable, { reads: true, online: true }), {
      kind: "unreadable",
      photo,
      reason: "out_of_focus",
    });
    assert.equal(nameplateInputOf(unreadable), undefined);
    const removed = run(unreadable, { kind: "remove" });
    assert.equal(removed.panel.kind, "empty");
    assert.equal(removed.draft.nameplate.make, "Mine");

    const proposal = run(reading(), answered(), type("model", "Mine too"));
    const retaken = run(proposal, { kind: "photo", photo });
    assert.equal(retaken.draft.nameplate.make, "");
    assert.equal(retaken.draft.nameplate.model, "Mine too");
    assert.equal(nameplateInputOf(retaken), undefined);
  });

  it("drops an answer after Stop reading or a newer photo", () => {
    const stopped = run(reading(), { kind: "stop" }, answered());
    assert.equal(stopped.draft.nameplate.make, "");
    assert.equal(
      panelViewOf(stopped, { reads: true, online: true }).kind,
      "ready",
    );
    const newer = run(
      reading(),
      { kind: "photo", photo },
      { kind: "read_started", seq: 2 },
      answered(plate, 1),
    );
    assert.equal(newer.draft.nameplate.make, "");
  });

  it("keeps the photo with no reading when AI is off or there is no connection", () => {
    const chosen = run(start(), { kind: "photo", photo });
    assert.deepEqual(panelViewOf(start(), { reads: false, online: true }), {
      kind: "empty",
      undecodable: false,
      aiOff: true,
    });
    assert.equal(
      panelViewOf(chosen, { reads: false, online: true }).kind,
      "ai_off",
    );
    assert.equal(
      panelViewOf(chosen, { reads: true, online: false }).kind,
      "offline",
    );
    const lost = run(reading(), { kind: "read_failed", seq: 1, offline: true });
    assert.equal(
      panelViewOf(lost, { reads: true, online: false }).kind,
      "offline",
    );
    assert.equal(
      panelViewOf(lost, { reads: true, online: true }).kind,
      "ready",
    );
    const failed = run(reading(), {
      kind: "read_failed",
      seq: 1,
      offline: false,
    });
    assert.equal(
      panelViewOf(failed, { reads: true, online: true }).kind,
      "failed",
    );
    assert.deepEqual(run(start(), { kind: "undecodable" }).panel, {
      kind: "empty",
      undecodable: true,
    });
  });
});

describe("nameplate words", () => {
  it("counts the banner and the confirm note", () => {
    assert.equal(
      words.bannerTitle(8),
      "Hum read 8 fields from the nameplate photo",
    );
    assert.equal(
      words.bannerTitle(1),
      "Hum read 1 field from the nameplate photo",
    );
    assert.match(words.bannerMarked(6), /^6 are still marked AI\./);
    assert.match(words.bannerMarked(1), /^1 is still marked AI\./);
    assert.equal(
      words.confirmNote(8),
      "8 fields marked AI. Confirm and add asset accepts them as you see them, in your name. Edit a field and its AI mark goes.",
    );
    assert.equal(
      words.notReadHelp("serial number", "glare"),
      "Hum couldn’t read the serial number: glare covers it. Type it from the plate, or leave it empty.",
    );
    assert.equal(
      words.unreadableBody("out_of_focus"),
      "The plate is out of focus, so nothing was filled in. Hum doesn’t guess. Take it again, or fill in the fields yourself.",
    );
  });

  it("never promises the photo stays on the asset, says auto-fill, or uses a banned term", () => {
    const texts = Object.values(words).flatMap((value) =>
      typeof value === "string"
        ? [value]
        : [
            String(
              (value as (...a: unknown[]) => string)(
                2,
                "glare",
                "out_of_focus",
              ),
            ),
          ],
    );
    for (const text of texts) {
      assert.doesNotMatch(text, /stays on the asset|auto-?fill/i);
    }
    assertNoBannedTerms(texts);
  });
});
