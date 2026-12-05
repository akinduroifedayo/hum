import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Flag, FlagsView } from "@hum/session";
import { createFlagsApi, parseFlagError } from "../src/flags-api.ts";
import { flagErrorText, flagsCopy } from "../src/flags-copy.ts";
import {
  flagListFor,
  flagsReducer,
  flagsScope,
  openFlags,
  photoFromDataUrl,
  photoScale,
  selectedFlag,
  shownFlags,
} from "../src/flags-model.ts";
import { assertNoBannedTerms, designMd } from "./glossary.ts";

const SITE = "00000000-0000-4000-8000-0000000000a1";
const LINE = "00000000-0000-4000-8000-000000000001";
const ME = "00000000-0000-4000-8000-0000000000c1";
const KEY = flagsScope(ME, SITE, { flag: true, handle: true });
const initialFlags = openFlags(KEY);

function flag(n: number, over: Partial<Flag> = {}): Flag {
  return {
    id: `00000000-0000-4000-8000-0000000000f${n}`,
    site_id: SITE,
    name: `Pump ${n}`,
    location_id: LINE,
    near_asset_id: null,
    note: null,
    photo_id: null,
    status: "waiting",
    asset_id: null,
    added_new: false,
    photo_on_asset: false,
    reason: null,
    withdrawn: false,
    raised_by: ME,
    raised_by_name: "Marcus Bell",
    raised_at: `2026-12-0${n}T09:00:00.000Z`,
    handled_by: null,
    handled_by_name: null,
    handled_role: null,
    handled_at: null,
    version: 1,
    ...over,
  };
}

const view = (flags: Flag[], may_handle: boolean): FlagsView => ({
  flags,
  waiting_count: may_handle
    ? flags.filter((f) => f.status === "waiting").length
    : 0,
  may_flag: true,
  may_handle,
});

describe("the flags panel", () => {
  it("opens handlers on Flags to handle with waiting flags, raisers on Your flags", () => {
    const handled = flag(2, { status: "dismissed", reason: "Dup" });
    const handler = flagsReducer(initialFlags, {
      type: "loaded",
      key: KEY,
      view: view([flag(1), handled], true),
    });
    assert.equal(handler.list, "handle");
    assert.deepEqual(
      "flat" in shownFlags(handler, ME)
        ? (shownFlags(handler, ME) as { flat: Flag[] }).flat.map((f) => f.name)
        : [],
      ["Pump 1"],
    );
    const all = flagsReducer(handler, {
      type: "filter",
      filter: { status: "all" },
    });
    assert.equal((shownFlags(all, ME) as { flat: Flag[] }).flat.length, 2);

    const raiser = flagsReducer(initialFlags, {
      type: "loaded",
      key: KEY,
      view: view([flag(1), handled], false),
    });
    assert.equal(raiser.list, "yours");
    const groups = shownFlags(raiser, ME) as {
      waiting: Flag[];
      handled: Flag[];
    };
    assert.equal(groups.waiting.length, 1);
    assert.equal(groups.handled.length, 1);
  });

  it("puts a saved flag first, recounts and opens it", () => {
    const loaded = flagsReducer(initialFlags, {
      type: "loaded",
      key: KEY,
      view: view([flag(1)], true),
    });
    const saved = flagsReducer(loaded, {
      type: "saved",
      key: KEY,
      flag: flag(1, { status: "added", asset_id: LINE }),
    });
    assert.equal(
      saved.load.kind === "loaded" && saved.load.view.waiting_count,
      0,
    );
    assert.equal(selectedFlag(saved)?.status, "added");
    assert.equal(saved.dialog.kind, "none");
  });

  it("keeps a refused handler's asset on the refusal card until they choose", () => {
    const loaded = flagsReducer(initialFlags, {
      type: "loaded",
      key: KEY,
      view: view([flag(1)], true),
    });
    const refused = flagsReducer(loaded, {
      type: "refused",
      key: KEY,
      refusal: {
        flag_id: flag(1).id,
        asset: { id: LINE, code: "AST-0492", name: "CIP Booster Pump BP-2" },
      },
      flag: flag(1, { status: "dismissed", reason: "Dup", handled_by: ME }),
    });
    assert.equal(refused.refusal?.asset?.code, "AST-0492");
    assert.equal(selectedFlag(refused)?.status, "dismissed");
    assert.equal(flagsReducer(refused, { type: "refusal_done" }).refusal, null);
  });

  it("opens an asset's flag in the list it belongs to, added flags shown", () => {
    const OTHER = "00000000-0000-4000-8000-0000000000c9";
    const added = flag(1, {
      status: "added",
      asset_id: LINE,
      raised_by: OTHER,
      raised_by_name: "Dana Ortiz",
    });
    const mine = flag(2, { status: "added", asset_id: LINE });
    assert.equal(flagListFor(added, ME), "handle");
    assert.equal(flagListFor(mine, ME), "yours");
    const loaded = flagsReducer(initialFlags, {
      type: "loaded",
      key: KEY,
      view: view([added, mine], true),
    });
    const shown = flagsReducer(loaded, {
      type: "show",
      flag: added,
      personId: ME,
    });
    assert.equal(shown.list, "handle");
    assert.equal(shown.filter.status, "all");
    assert.equal(selectedFlag(shown)?.id, added.id);
    assert.ok(
      (shownFlags(shown, ME) as { flat: Flag[] }).flat.some(
        (f) => f.id === added.id,
      ),
    );
    const own = flagsReducer(loaded, {
      type: "show",
      flag: mine,
      personId: ME,
    });
    assert.equal(own.list, "yours");
    assert.equal(own.filter.status, "waiting");
    assert.equal(selectedFlag(own)?.id, mine.id);
  });

  it("drops answers asked at another site or with other flag roles", () => {
    const OTHER = "00000000-0000-4000-8000-0000000000a2";
    const handlerHere = flagsReducer(initialFlags, {
      type: "loaded",
      key: KEY,
      view: view([flag(1), flag(2)], true),
    });
    const withDialog = flagsReducer(
      flagsReducer(handlerHere, { type: "select", id: flag(1).id }),
      { type: "dialog", dialog: { kind: "dismiss", flag: flag(1) } },
    );
    // A Technician at the other site: only their own flags, no handling.
    const there = flagsScope(ME, OTHER, { flag: true, handle: false });
    const opened = flagsReducer(withDialog, { type: "opened", key: there });
    assert.equal(opened.load.kind, "loading");
    assert.equal(opened.dialog.kind, "none");
    assert.equal(opened.selected, null);
    assert.equal(opened.refusal, null);

    // Late answers from the first site change nothing here.
    let late = flagsReducer(opened, {
      type: "loaded",
      key: KEY,
      view: view([flag(1), flag(2)], true),
    });
    late = flagsReducer(late, { type: "saved", key: KEY, flag: flag(3) });
    late = flagsReducer(late, {
      type: "refused",
      key: KEY,
      refusal: { flag_id: flag(1).id, asset: null },
      flag: flag(1, { status: "dismissed" }),
    });
    late = flagsReducer(late, { type: "failed", key: KEY });
    assert.deepEqual(late, opened);

    const own = flagsReducer(late, {
      type: "loaded",
      key: there,
      view: view([flag(4, { site_id: OTHER })], false),
    });
    assert.equal(own.list, "yours");
    assert.deepEqual(
      own.load.kind === "loaded" && own.load.view.flags.map((f) => f.id),
      [flag(4).id],
    );

    // The same site after a role change is a new scope too.
    const demoted = flagsScope(ME, SITE, { flag: true, handle: false });
    assert.notEqual(demoted, KEY);
    assert.equal(
      flagsReducer(handlerHere, { type: "opened", key: demoted }).load.kind,
      "loading",
    );
    assert.equal(
      flagsReducer(handlerHere, { type: "opened", key: KEY }),
      handlerHere,
      "opening the same scope keeps it",
    );
  });

  it("shrinks photos and sends only base64 JPEG", () => {
    assert.equal(photoScale(4000, 3000), 0.4);
    assert.equal(photoScale(800, 600), 1);
    assert.equal(
      photoFromDataUrl("data:image/jpeg;base64,/9j/AA=="),
      "/9j/AA==",
    );
    assert.equal(photoFromDataUrl("data:image/png;base64,iVBO"), null);
  });
});

describe("the flags client", () => {
  it("posts each command to its own route, with an edit's photo beside it", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const api = createFlagsApi(async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ error: "flag_handled" }), {
        status: 409,
      });
    });
    const answer = await api.command(
      "f1",
      { kind: "edit", changes: { name: "Pump" } },
      "/9j/AA==",
    );
    assert.deepEqual(calls[0], {
      url: "/api/flags/f1/edit",
      body: { changes: { name: "Pump" }, photo: "/9j/AA==" },
    });
    assert.deepEqual(answer, { ok: false, error: { error: "flag_handled" } });
    assert.deepEqual(
      parseFlagError({ error: "invalid", field: "reason", problem: "blank" }),
      { error: "invalid", field: "reason", problem: "blank" },
    );
  });
});

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "function") {
    const fn = value as (...args: unknown[]) => string;
    return [fn("Home Plant", "Marcus Bell", 3)];
  }
  if (value && typeof value === "object")
    return Object.values(value).flatMap(strings);
  return [];
}

describe("flags copy", () => {
  const all = [
    ...strings(flagsCopy),
    flagErrorText({ error: "flag_handled" }),
    flagErrorText({ error: "invalid", field: "reason", problem: "blank" }),
  ];

  it("says equipment only in the flag's own lines, word for word from DESIGN.md", () => {
    const own = all.filter((line) => /equipment/i.test(line));
    for (const line of own)
      assert.ok(
        designMd.includes(
          line.replace("Home Plant", "<site>").replaceAll("’", "'"),
        ),
        `"${line}" is not in DESIGN.md`,
      );
    assertNoBannedTerms(all.filter((line) => !/equipment/i.test(line)));
  });

  it("uses the glossary's flag words and typographic quotes", () => {
    assert.equal(flagsCopy.addFromFlag, "Add asset from this flag");
    assert.equal(flagsCopy.attach, "Attach to an asset already added");
    assert.equal(flagsCopy.dismissWithReason, "Dismiss with a reason");
    assert.equal(
      flagsCopy.withdrawnBy("Marcus Bell"),
      "Withdrawn by Marcus Bell",
    );
    for (const line of all) assert.doesNotMatch(line, /['"]/, line);
    for (const line of all)
      assert.doesNotMatch(line, /draft asset|pending asset|asset request/i);
  });
});
