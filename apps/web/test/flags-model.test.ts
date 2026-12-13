import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Flag, type FlagsView, OPENING_FLAG_FILTER } from "@hum/session";
import { createFlagsApi, parseFlagError } from "../src/flags-api.ts";
import { flagErrorText, flagsCopy } from "../src/flags-copy.ts";
import {
  assetFlagsFor,
  flagListFor,
  flagsEmptyOf,
  flagsReducer,
  flagsScope,
  openFlags,
  parentFits,
  photoFromDataUrl,
  photoScale,
  selectedFlag,
  shownFlags,
} from "../src/flags-model.ts";
import { assertNoBannedTerms, designMd } from "./glossary.ts";

const SITE = "00000000-0000-4000-8000-0000000000a1";
const LINE = "00000000-0000-4000-8000-000000000001";
const ME = "00000000-0000-4000-8000-0000000000c1";
const HANDLER = { flag: true, handle: true };
const KEY = flagsScope(ME, SITE, HANDLER);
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
      key: KEY,
      flag: added,
      personId: ME,
      may: HANDLER,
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
      key: KEY,
      flag: mine,
      personId: ME,
      may: HANDLER,
    });
    assert.equal(own.list, "yours");
    assert.equal(own.filter.status, "waiting");
    assert.equal(selectedFlag(own)?.id, mine.id);
  });

  it("opens a fresh flag from its asset with no list loaded, and keeps it when the list lands", () => {
    const OTHER = "00000000-0000-4000-8000-0000000000c9";
    const theirs = flag(1, {
      status: "added",
      asset_id: LINE,
      raised_by: OTHER,
      raised_by_name: "Dana Ortiz",
    });
    for (const before of [
      initialFlags,
      flagsReducer(initialFlags, { type: "failed", key: KEY }),
    ]) {
      const shown = flagsReducer(before, {
        type: "show",
        key: KEY,
        flag: theirs,
        personId: ME,
        may: HANDLER,
      });
      assert.equal(selectedFlag(shown)?.name, "Pump 1");
      assert.equal(shown.list, "handle");
      assert.deepEqual(
        shown.load.kind === "loaded" && {
          ids: shown.load.view.flags.map((f) => f.id),
          may_handle: shown.load.view.may_handle,
          may_flag: shown.load.view.may_flag,
        },
        { ids: [theirs.id], may_handle: true, may_flag: true },
        "seeded with only the flag Hum sent, and this person's flag roles",
      );
      // The list asked for on the link lands: the selection and list stay.
      const landed = flagsReducer(shown, {
        type: "loaded",
        key: KEY,
        view: view([flag(2), theirs], true),
      });
      assert.equal(selectedFlag(landed)?.id, theirs.id);
      assert.equal(landed.list, "handle");
      assert.equal(landed.filter.status, "all");
    }
  });

  it("replaces a stale listed copy with the asset page's fresh flag", () => {
    const stale = flag(1, { name: "Old name", status: "waiting" });
    const loaded = flagsReducer(initialFlags, {
      type: "loaded",
      key: KEY,
      view: view([stale, flag(2)], true),
    });
    const fresh = flag(1, {
      name: "Booster pump",
      status: "added",
      asset_id: LINE,
      version: 3,
    });
    const shown = flagsReducer(loaded, {
      type: "show",
      key: KEY,
      flag: fresh,
      personId: ME,
      may: HANDLER,
    });
    assert.equal(selectedFlag(shown)?.name, "Booster pump");
    assert.equal(selectedFlag(shown)?.status, "added");
    assert.equal(shown.list, "yours", "the raiser's own flag opens in Yours");
    assert.equal(
      shown.load.kind === "loaded" && shown.load.view.waiting_count,
      1,
    );
  });

  it("ignores a flag opened in another scope, the same site with fewer roles included", () => {
    const OTHER = "00000000-0000-4000-8000-0000000000c9";
    const theirs = flag(1, { raised_by: OTHER, raised_by_name: "Dana Ortiz" });
    const loaded = flagsReducer(initialFlags, {
      type: "loaded",
      key: KEY,
      view: view([flag(2)], true),
    });
    const demoted = flagsScope(ME, SITE, { flag: true, handle: false });
    const now = flagsReducer(loaded, { type: "opened", key: demoted });
    const late = flagsReducer(now, {
      type: "show",
      key: KEY,
      flag: theirs,
      personId: ME,
      may: HANDLER,
    });
    assert.equal(late, now);
    assert.equal(selectedFlag(late), null);
    assert.equal(late.load.kind, "loading");
  });

  it("lists an asset's flags only while this person holds them, kept photos for every reader", () => {
    const OTHER = "00000000-0000-4000-8000-0000000000c9";
    const theirs = flag(1, {
      status: "added",
      asset_id: LINE,
      raised_by: OTHER,
      photo_id: "00000000-0000-4000-8000-0000000000d1",
      photo_on_asset: true,
    });
    const mine = flag(2, { status: "added", asset_id: LINE });
    const fromHum = {
      flags: [theirs, mine],
      kept_photos: ["00000000-0000-4000-8000-0000000000d1"],
    };
    const scope = (may: { flag: boolean; handle: boolean }, siteId = SITE) => ({
      personId: ME,
      siteId,
      may,
    });
    assert.deepEqual(assetFlagsFor(fromHum, scope(HANDLER)), fromHum);
    assert.deepEqual(
      assetFlagsFor(fromHum, scope({ flag: true, handle: false })),
      { flags: [mine], kept_photos: fromHum.kept_photos },
    );
    assert.deepEqual(
      assetFlagsFor(fromHum, scope({ flag: false, handle: false })),
      { flags: [], kept_photos: fromHum.kept_photos },
    );
    assert.deepEqual(
      assetFlagsFor(
        fromHum,
        scope(HANDLER, "00000000-0000-4000-8000-0000000000a2"),
      ).flags,
      [],
      "another site's answer opens nothing here",
    );
  });

  it("keeps a chosen parent only while it still takes a child in that location", () => {
    const OTHER_LINE = "00000000-0000-4000-8000-000000000002";
    const parent = "00000000-0000-4000-8000-0000000000b1";
    const row = (over: { location_id?: string; state?: string } = {}) => ({
      id: parent,
      location_id: LINE,
      state: "in_service",
      ...over,
    });
    assert.equal(parentFits(parent, LINE, [row()]), true);
    assert.equal(parentFits(parent, LINE, []), false, "removed");
    assert.equal(
      parentFits(parent, LINE, [row({ location_id: OTHER_LINE })]),
      false,
      "moved",
    );
    assert.equal(
      parentFits(parent, LINE, [row({ state: "retired" })]),
      false,
      "retired",
    );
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

  it("reads an empty list as all done only on the opening filters (#822)", () => {
    const empty = flagsReducer(initialFlags, {
      type: "loaded",
      key: KEY,
      view: view([], true),
    });
    const filterTo = (filter: Parameters<typeof flagsEmptyOf>[0]) =>
      flagsReducer(empty, { type: "filter", filter });
    // Status: Waiting, Location: All, nothing waiting.
    assert.deepEqual(shownFlags(empty, ME), { flat: [] });
    assert.equal(flagsEmptyOf(empty.filter), "allDone");
    // A place set: other places may still have flags.
    assert.equal(
      flagsEmptyOf(filterTo({ status: "waiting", location: LINE }).filter),
      "filtered",
    );
    assert.equal(
      flagsEmptyOf(filterTo({ status: "all", location: LINE }).filter),
      "filtered",
    );
    // Status: All, even with Location: All and no flags at all.
    const everything = filterTo({ status: "all", location: null });
    assert.deepEqual(shownFlags(everything, ME), { flat: [] });
    assert.equal(flagsEmptyOf(everything.filter), "filtered");
    // Clear filters puts both chips back, and the list is all done again.
    const cleared = flagsReducer(filterTo({ status: "all", location: LINE }), {
      type: "filter",
      filter: OPENING_FLAG_FILTER,
    });
    assert.deepEqual(cleared.filter, { status: "waiting", location: null });
    assert.equal(flagsEmptyOf(cleared.filter), "allDone");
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

  it("names filtered to nothing in the ruling's words, the hint from the chips' own (#822)", () => {
    assert.equal(flagsCopy.noFilterMatches, "No flags match these filters");
    assert.equal(flagsCopy.clearFilters, "Clear filters");
    assert.equal(
      flagsCopy.filterHint("waiting", "Line 2"),
      "Status: Waiting · Location: Line 2",
    );
    assert.equal(
      flagsCopy.filterHint("all", null),
      "Status: All · Location: All",
    );
  });

  it("says what Your flags will hold before the first flag", () => {
    assert.equal(flagsCopy.emptyYours, "You haven’t flagged anything yet.");
    assert.equal(
      flagsCopy.emptyYoursBody,
      "Flag something that isn’t in Hum yet, and you’ll see here whether it’s added or dismissed.",
    );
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
