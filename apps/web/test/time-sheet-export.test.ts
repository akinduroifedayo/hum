import assert from "node:assert/strict";
import test from "node:test";
import {
  createTimeSheetExportApi,
  type TimeSheetExportRecord,
  type TimeSheetPress,
} from "../src/time-sheet-export-api.ts";
import {
  emptyExport,
  exportAnnouncement,
  pressable,
  pressOutcome,
  receiveExport,
  visibleExport,
} from "../src/time-sheet-export-model.ts";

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
    local: { kind: "unconfirmed" as const, press, since: null },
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

const earlier: TimeSheetExportRecord = {
  ...ready,
  pressId: "0b0f6a51-7f0e-4d8e-9a43-0b5a3c1f2e11",
  version: "41",
};
const repeat: TimeSheetPress = {
  ...press,
  pressId: "e2d7b1c4-55a0-4b8e-8f61-3c2a9d7e6f10",
};

test("a press over a finished strip hides it, and it does not come back for that press (#692)", () => {
  const finished = {
    ...receiveExport(emptyExport, earlier),
    downloadFailed: true,
  };
  assert.equal(pressable(finished), true);
  const starting = pressOutcome(finished, "starting", repeat);
  assert.equal(pressable(starting), false);
  const shown = visibleExport(starting);
  assert.equal(shown.record, null);
  assert.equal(shown.local?.kind, "starting");
  assert.equal(shown.downloadFailed, false);
  // The same earlier record on reconnect is not a change.
  assert.equal(receiveExport(starting, earlier), starting);
  // A refusal or no answer still keeps the earlier strip away.
  for (const kind of ["refused", "unconfirmed"] as const)
    assert.equal(
      visibleExport(pressOutcome(starting, kind, repeat)).record,
      null,
    );
});

test("the newest outcome since the press shows, and a live record always wins (#692)", () => {
  const starting = pressOutcome(
    receiveExport(emptyExport, earlier),
    "starting",
    repeat,
  );
  const otherLive = { ...counting, pressId: earlier.pressId, version: "42" };
  const live = receiveExport(starting, otherLive);
  assert.equal(visibleExport(live).record, otherLive);
  // The press is still unanswered, so its later refusal still counts...
  const refused = pressOutcome(live, "refused", repeat);
  assert.equal(visibleExport(refused).record, otherLive);
  // A newer record outranks the refusal.
  const settled = receiveExport(refused, {
    ...ready,
    pressId: earlier.pressId,
    version: "43",
  });
  assert.equal(visibleExport(settled).record?.version, "43");
  // A refusal arriving after the settled record shows Couldn't start.
  assert.equal(
    visibleExport(pressOutcome(settled, "refused", repeat)).local?.kind,
    "refused",
  );
  // The press's own record answers it.
  const own = receiveExport(starting, {
    ...counting,
    pressId: repeat.pressId,
    version: "44",
  });
  assert.equal(own.local, null);
});

test("on reconnect an unanswered press yields to a record that changed since the press (#692)", () => {
  const starting = pressOutcome(
    receiveExport(emptyExport, earlier),
    "starting",
    repeat,
  );
  const unanswered = pressOutcome(
    starting,
    "unconfirmed",
    repeat,
    starting.local?.since,
  );
  assert.equal(visibleExport(unanswered).local?.kind, "unconfirmed");
  const changed = receiveExport(starting, {
    ...earlier,
    state: "expired",
    version: "42",
  });
  const reconnected = pressOutcome(
    changed,
    "unconfirmed",
    repeat,
    starting.local?.since,
  );
  assert.equal(visibleExport(reconnected).record?.state, "expired");
});

test("a late answer clears Couldn't confirm, and the earlier strip stays away (#692)", () => {
  // The hook's sequence: press over a finished strip, 15 seconds with no
  // answer, then the press's answer arrives late.
  const starting = pressOutcome(
    receiveExport(emptyExport, earlier),
    "starting",
    repeat,
  );
  const unanswered = pressOutcome(starting, "unconfirmed", repeat);
  assert.equal(visibleExport(unanswered).local?.kind, "unconfirmed");
  assert.equal(pressable(unanswered), true);
  // Accepted: the press's own record answers it and shows.
  const own = { ...counting, pressId: repeat.pressId, version: "42" };
  const accepted = receiveExport(unanswered, own);
  assert.equal(accepted.local, null);
  assert.equal(visibleExport(accepted).record, own);
  assert.equal(pressable(accepted), false);
  // A replay of the earlier record cannot bring back Couldn't confirm or the old strip.
  assert.equal(receiveExport(accepted, earlier), accepted);
  // Refused with the record the tab already holds: Couldn't start replaces
  // Couldn't confirm, and the earlier strip stays hidden.
  const sameRecord = receiveExport(unanswered, earlier);
  assert.equal(sameRecord, unanswered);
  const refused = visibleExport(pressOutcome(sameRecord, "refused", repeat));
  assert.equal(refused.local?.kind, "refused");
  assert.equal(refused.record, null);
});

test("with no press in this tab the record shows, and leaving the page drops the press (#692 step 3)", () => {
  const finished = receiveExport(emptyExport, earlier);
  assert.equal(visibleExport(finished).record, earlier);
  assert.equal(visibleExport(emptyExport).record, null);
  const starting = pressOutcome(finished, "starting", repeat);
  const left = { ...starting, local: null };
  assert.equal(visibleExport(left).record, earlier);
});

test("another tab sees only records, never this tab's press (#692)", () => {
  // The other tab holds no local press, so each record of this tab's press shows as it arrives.
  const other = receiveExport(emptyExport, earlier);
  const live = { ...counting, pressId: repeat.pressId, version: "42" };
  const seen = visibleExport(receiveExport(other, live));
  assert.equal(seen.record, live);
  assert.equal(seen.local, null);
  // Before that record arrives it keeps the earlier result, download link included.
  assert.equal(visibleExport(other).record?.state, "ready");
});

test("a press drops held speech, and only new titles or failures speak", () => {
  const options = { pressed: false, titleFocused: false, failureText: "fail" };
  const held = { title: "Your export is ready", failed: true };
  const now = { title: "Starting your export", failed: false };
  assert.equal(
    exportAnnouncement(held, now, { ...options, pressed: true }),
    "",
  );
  assert.equal(exportAnnouncement(held, held, options), null);
  assert.equal(
    exportAnnouncement({ ...held, failed: false }, held, options),
    "fail",
  );
  assert.equal(exportAnnouncement(held, now, options), "Starting your export");
  assert.equal(
    exportAnnouncement(held, now, { ...options, titleFocused: true }),
    "",
  );
  assert.equal(
    exportAnnouncement(held, { ...held, failed: false }, options),
    "",
  );
});
