import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type AssetRow, MAX_ROUTE_STOPS, routePreview } from "@hum/session";
import { createPmsApi, isRouteDetail } from "../src/pms-api.ts";
import { builderStopText, routeProblemText } from "../src/routes-copy.ts";
import {
  addRouteAssets,
  checkRouteDraft,
  moveRouteStop,
  newRouteDraft,
  type RouteDraft,
  routeAssetChoices,
  routeDraftOf,
  routeLocations,
  routeMoreIsSet,
  routePreviewProblem,
  routeRefusal,
  routeSaveBody,
  stopAfterRemoval,
} from "../src/routes-model.ts";
import {
  assets as assetBodies,
  assetId,
  LINE,
  locations,
  METER,
  OTHER,
  ROUTE,
  routeAnswer,
  routeDetail,
  SITE,
  step,
  stopBody,
  uuid,
} from "./routes-522-samples.ts";

const assets = assetBodies as unknown as AssetRow[];
const at = { today: "2026-12-12", siteShare: 0.1 };

const ready = (more: Partial<RouteDraft> = {}): RouteDraft => ({
  ...newRouteDraft("2026-12-12"),
  title: "Line 3 weekly walk",
  location_id: LINE,
  interval_days: "7",
  lead_days: "2",
  stops: addRouteAssets([], assets.slice(0, 2)),
  ...more,
});

/** Every message the builder would show for this draft. */
const said = (draft: RouteDraft) =>
  checkRouteDraft(draft, at).problems.map((p) =>
    routeProblemText(p, draft.stops),
  );

describe("opening a route by its PM id (#522)", () => {
  const answering = async (body: unknown) => {
    const real = globalThis.fetch;
    const asked: string[] = [];
    globalThis.fetch = (async (url: string | URL | Request) => {
      asked.push(String(url));
      return Response.json(body);
    }) as typeof fetch;
    try {
      const result = await createPmsApi().detail(SITE, ROUTE);
      return { asked, result };
    } finally {
      globalThis.fetch = real;
    }
  };

  it("reads a route from the one PM address", async () => {
    const { asked, result } = await answering(routeAnswer());
    assert.equal(asked.length, 1);
    assert.match(asked[0] ?? "", new RegExp(`/pms/${ROUTE}$`));
    assert.ok(result.ok && isRouteDetail(result.value));
    assert.equal(result.value.pm.title, "Line 3 weekly walk");
    assert.equal(result.value.pm.stops.length, 4);
  });
});

describe("the walk order", () => {
  const order = ["a", "b", "c"];
  it("moves one place, and stops at either end", () => {
    assert.deepEqual(moveRouteStop(order, 1, 0), ["b", "a", "c"]);
    assert.deepEqual(moveRouteStop(order, 1, 2), ["a", "c", "b"]);
    assert.deepEqual(moveRouteStop(order, 0, -1), order);
    assert.deepEqual(moveRouteStop(order, 2, 3), order);
  });

  it("drops a row anywhere, the rest keeping their order", () => {
    assert.deepEqual(moveRouteStop(order, 0, 2), ["b", "c", "a"]);
    assert.deepEqual(moveRouteStop(order, 2, 0), ["c", "a", "b"]);
  });

  it("adds picked assets at the end, each once", () => {
    const stops = addRouteAssets(
      addRouteAssets([], assets.slice(1, 2)),
      assets.slice(0, 2),
    );
    assert.deepEqual(
      stops.map((stop) => stop.asset_code),
      ["AC-2", "CV-3"],
    );
  });

  it("shows the next checkpoint once one is removed, or the one before the end", () => {
    const stops = addRouteAssets([], assets.slice(0, 3));
    assert.equal(stopAfterRemoval(stops, 0), assetId(1));
    assert.equal(stopAfterRemoval(stops, 2), assetId(1));
    assert.equal(stopAfterRemoval(stops.slice(0, 1), 0), null);
  });

  it("says a paused asset's checkpoint is left out", () => {
    const [paused] = addRouteAssets([], assets.slice(3, 4));
    assert.ok(paused);
    assert.equal(
      builderStopText({
        ...paused,
        checklist: routeDetail().pm.stops[1]?.checklist ?? [],
      }),
      "2 steps · Left out · asset paused",
    );
  });
});

describe("Add assets", () => {
  const choices = (query = "", location_id = LINE) =>
    routeAssetChoices(
      {
        assets,
        locations,
        location_id,
        stops: addRouteAssets([], assets.slice(0, 1)),
      },
      query,
    );

  it("offers assets in the location or below it, and never a Retired one", () => {
    assert.deepEqual(
      choices().map(({ asset }) => asset.code),
      ["CS-4", "CV-3", "GB-12", "PZ-1", "AC-2"],
    );
    assert.deepEqual(
      choices("", OTHER).map(({ asset }) => asset.code),
      ["FP-7"],
    );
  });

  it("marks what is on the route and what is paused", () => {
    const by = (code: string) =>
      choices().find(({ asset }) => asset.code === code);
    assert.equal(by("CV-3")?.onRoute, true);
    assert.equal(by("GB-12")?.onRoute, false);
    assert.equal(by("CS-4")?.paused, true);
  });

  it("searches by name or code", () => {
    assert.deepEqual(
      choices("gb-12").map(({ asset }) => asset.name),
      ["Gearbox"],
    );
    assert.deepEqual(choices("boiler"), []);
  });

  it("lists every location with its path, in tree order", () => {
    assert.deepEqual(
      routeLocations(locations).map(({ path }) => path.join(" › ")),
      [
        "Packaging",
        "Packaging › Line 3",
        "Packaging › Line 3 › Compressor bay",
        "Utilities",
      ],
    );
  });
});

describe("checking a route before it saves", () => {
  it("finds nothing wrong with a full route", () => {
    assert.deepEqual(said(ready()), []);
  });

  it("gives an empty route's problems in the page's order", () => {
    assert.deepEqual(said(ready({ title: " ", location_id: "", stops: [] })), [
      "Enter a name.",
      "Choose a location.",
      "Add at least one asset",
    ]);
  });

  it("refuses a lead time that is not shorter than the interval", () => {
    assert.deepEqual(said(ready({ lead_days: "7" })), [
      "Lead time must be shorter than the interval",
    ]);
  });

  it("distinguishes an invalid daily lead from missing schedule fields", () => {
    const daily = ready({ interval_days: "1", lead_days: "1" });
    const problem = (draft: RouteDraft) =>
      routePreviewProblem(draft, checkRouteDraft(draft, at).schedule.problems);
    assert.equal(problem(daily), "dailyLead");
    assert.equal(routePreview(daily, at).kind, "none");
    assert.equal(problem({ ...daily, lead_days: "" }), null);
    assert.equal(
      problem({ ...daily, interval_days: "2", lead_days: "2" }),
      "invalid",
    );
    const onDueDay = { ...daily, lead_days: "0" };
    assert.equal(problem(onDueDay), null);
    assert.equal(routePreview(onDueDay, at).kind, "ready");
  });

  it("refuses a name that is too long", () => {
    assert.deepEqual(said(ready({ title: "x".repeat(500) })), [
      "Use a shorter name.",
    ]);
  });

  it("names the checkpoint and the step that can't be saved", () => {
    const draft = ready();
    const [first, second] = draft.stops;
    assert.ok(first && second);
    const blank = step(" ") as unknown as (typeof second.checklist)[number];
    const [message] = said({
      ...draft,
      stops: [first, { ...second, checklist: [blank] }],
    });
    assert.match(message ?? "", /^Air Compressor AC-2, step 1: /);
  });

  it("puts a server refusal on the checkpoint it names", () => {
    const { stops } = ready();
    const refused = (problem: string, index?: number) => {
      const found = routeRefusal({
        error: "bad_request",
        field: "checkpoints",
        problem,
        ...(index !== undefined && { index }),
      });
      assert.ok(found);
      return routeProblemText(found, stops);
    };
    assert.equal(
      refused("asset_retired", 0),
      "Conveyor CV-3 is Retired. Remove it from the route.",
    );
    assert.equal(
      refused("asset_outside_location", 1),
      "Air Compressor AC-2 isn’t in this location any more. Remove it from the route.",
    );
    assert.equal(
      refused("meter_not_on_asset", 1),
      "A meter to read at Air Compressor AC-2 is no longer on it. Remove that reading.",
    );
    assert.equal(
      refused("too_many_stops"),
      `Use ${MAX_ROUTE_STOPS} checkpoints or fewer.`,
    );
    assert.equal(routeRefusal({ error: "role_refused" }), null);
  });
});

describe("what a save sends", () => {
  it("sends the location and the walk, and nothing of one asset", () => {
    const body = routeSaveBody(ready(), { editTolerance: false });
    assert.equal(body.location_id, LINE);
    assert.deepEqual(body.checkpoints, [
      { asset_id: assetId(0), checklist: [], readings: [] },
      { asset_id: assetId(1), checklist: [], readings: [] },
    ]);
    for (const key of ["asset_id", "checklist", "parts", "version"])
      assert.ok(!(key in body), key);
  });

  it("sends the tolerance only for the role that may set it", () => {
    const draft = ready({ tolerance: "pm", tolerance_percent: "20" });
    assert.ok(
      !("tolerance_share" in routeSaveBody(draft, { editTolerance: false })),
    );
    assert.equal(
      routeSaveBody(draft, { editTolerance: true }).tolerance_share,
      0.2,
    );
  });

  it("keeps an edited route's version and drops the stop of a Retired asset", () => {
    const { pm } = routeDetail(
      {},
      {
        stops: [
          stopBody(0, { readings: [{ meter_id: METER, required: false }] }),
          stopBody(6, { retired_at: "2026-12-02T08:00:00.000Z" }),
        ],
      },
    );
    const draft = routeDraftOf(pm);
    const body = routeSaveBody(draft, { editTolerance: false, current: pm });
    assert.equal(body.version, 4);
    const stops = body.checkpoints as { asset_id: string; readings: unknown }[];
    assert.deepEqual(
      stops.map((stop) => stop.asset_id),
      [assetId(0)],
    );
    assert.deepEqual(stops[0]?.readings, [
      { meter_id: METER, required: false },
    ]);
  });

  it("opens the closed fields only when one of them is set", () => {
    assert.equal(routeMoreIsSet(ready()), false);
    assert.equal(routeMoreIsSet(ready({ default_crew_id: uuid(7) })), true);
  });
});
