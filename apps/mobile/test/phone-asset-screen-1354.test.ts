import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import { buildAssetTree, fieldReviewFor } from "@hum/session";
import { assetCopy, lifecycleCopy } from "../src/assets/copy.ts";
import { equipmentIndex } from "../src/assets/equipment.ts";
import * as recordPage from "../src/locations/record-page.ts";
import { screenMargin } from "../src/shell/layout.ts";
import { sampleStatus } from "../src/shell/sync.ts";
import { unbroken } from "../src/work-orders/model.ts";
import {
  recordBarControls,
  recordBarFit,
} from "../src/work-orders/record-view.ts";
import { type Look, type Part, platforms } from "./draw-part.ts";
import { does, isIn, placeRows, shows, tree } from "./phone-assets-scene.ts";
import {
  assets as assetTree,
  inner,
  NOW,
  placeRecord,
  spare,
  TZ,
  tank,
  tankType,
  tap,
} from "./phone-record-scene.ts";
import { type Drawn, h } from "./render-bar.ts";

// The whole page of an asset, and of a place with nothing in it, on phones
// (#1354): who gets which way to change it, and what each tab brings.

mock.timers.enable({ apis: ["Date"], now: NOW });

const none = () => {};
const nothing = () => null;

/** The Assets screen where `at` says, with what it asks the app to open. */
const screen = (
  look: Look = {},
  at: object = {},
  props: object = {},
  data: object = {},
) => {
  const opened: unknown[] = [];
  const show = placeRecord(
    "locations/AssetsTab.tsx",
    "AssetsTab",
    {
      ...look,
      more: [
        "work-orders/RecordTop.tsx",
        "work-orders/RecordBar.tsx",
        "assets/AssetHead.tsx",
        "assets/Lifecycle.tsx",
        "labels/LabelActions.tsx",
        "locations/AssetSections.tsx",
      ],
    },
    {
      ...recordPage,
      equipmentIndex,
      fieldReviewFor,
      screenMargin,
      unbroken,
      recordBarControls,
      recordBarFit,
      provenanceByField: () => ({}),
      useRecordProposals: () => ({ fields: [], grantFields: [] }),
      useRecordActivity: () => ({ all: 3, onScroll: none, setKind: none }),
      useArrivalFocus: () => ({ title: undefined }),
      useShellStatus: () => sampleStatus,
      activityTabLabel: () => "Activity",
      ActivityPanel: function ActivityPanel() {
        return h("View", {});
      },
      ReviewBanner: nothing,
      OpenClashes: nothing,
      Sections: {
        Provider: (p: { children: unknown }) =>
          h("View", { children: p.children }),
      },
      LargeTitle: (p: { text: string }) =>
        h("HumText", { type: "body", children: p.text }),
    },
  );
  const draw = () =>
    show({
      assets: {
        tree: tree(),
        assetTree,
        types: new Map([["t1", tankType]]),
        site: { id: "s1", name: "Lakeside Plant" },
        level: "l2",
        asset: tank,
        query: null,
        browse: "all",
        overlay: null,
        show: (what: unknown) => opened.push(what),
        open: none,
        openAsset: none,
        search: none,
        choose: none,
        ...at,
      },
      orders: [],
      data: {
        nodes: [],
        assets: [tank, inner, spare],
        types: [tankType],
        loading: false,
        edit: none,
        editAsset: none,
        commandAsset: none,
        events: [],
        nameOf: () => "",
        mayMove: true,
        mayRetire: true,
        mayScore: true,
        personName: "Sam Ortiz",
        timeZone: TZ,
        audit: { maySee: true },
        review: () => null,
        clashes: () => [],
        ...data,
      },
      mayEdit: true,
      ask: null,
      rootHeader: null,
      rootTitle: null,
      top: 0,
      bottom: 0,
      scrollEndInset: 0,
      onMessage: none,
      ...props,
    });
  return { draw, opened };
};
/** Someone who may look and change nothing. */
const reader = [
  { mayEdit: false },
  { commandAsset: null, mayMove: false, mayRetire: false, mayScore: false },
] as const;

const named = (drawn: Drawn, name: string) =>
  drawn.parts.filter(
    (p) => typeof p.type === "function" && p.type.name === name,
  );
/** No asset stands anywhere. */
const bare = buildAssetTree(placeRows(), []);
const go = t("mobile.assetSections.go");
const code = "AST\u20110001";
/** The card that says `words`. */
const cardOf = (drawn: Drawn, words: string): Part | undefined =>
  named(drawn, "Panel").find((panel) => {
    const inside = drawn.parts.filter(isIn(panel));
    return shows({ ...drawn, parts: inside }).includes(words);
  });

describe("an asset's whole page (#1354)", () => {
  for (const platform of platforms) {
    it(`${platform}: the bar, then the head, then the tabs`, () => {
      const drawn = screen({ platform }).draw();
      assert.deepEqual(does(drawn).slice(0, 7), [
        "Back to Wash line",
        go,
        assetCopy.actions,
        "Lakeside Plant › Packing hall › Wash line",
        assetCopy.chooseMainPhoto,
        lifecycleCopy.details,
        "Activity",
      ]);
      assert.deepEqual(shows(drawn).slice(0, 5), [
        code,
        "Wash tank",
        "In service",
        "Not scored",
        "Tank",
      ]);
    });

    it(`${platform}: opens its actions and its photo choices`, () => {
      const { draw, opened } = screen({ platform });
      tap(draw(), assetCopy.actions);
      tap(draw(), assetCopy.chooseMainPhoto);
      assert.deepEqual(opened, [
        { kind: "asset-actions" },
        { kind: "main-photo" },
      ]);
    });

    it(`${platform}: a reader gets neither`, () => {
      const drawn = screen({ platform }, {}, ...reader).draw();
      const can = does(drawn);
      assert.ok(!can.includes(assetCopy.actions));
      assert.ok(!can.includes(assetCopy.chooseMainPhoto));
      assert.ok(can.includes(go));
      assert.ok(shows(drawn).includes("Wash tank"));
    });

    it(`${platform}: Activity has no sections to go to`, () => {
      const { draw } = screen({ platform });
      assert.equal(named(draw(), "ActivityPanel").length, 0);
      tap(draw(), "Activity");
      assert.equal(named(draw(), "ActivityPanel").length, 1);
      assert.ok(!does(draw()).includes(go));
      assert.ok(does(draw()).includes(assetCopy.actions));
      tap(draw(), lifecycleCopy.details);
      assert.equal(named(draw(), "ActivityPanel").length, 0);
      assert.ok(does(draw()).includes(go));
    });

    it(`${platform}: an empty place says so in the card its rows would have`, () => {
      const empty = screen(
        { platform },
        { level: "l4", asset: undefined, assetTree: bare },
      );
      const drawn = empty.draw();
      const words = assetCopy.empty("Dock");
      assert.ok(shows(drawn).includes(words), shows(drawn).join(" | "));
      assert.ok(cardOf(drawn, words), "not in a card");
    });
  }

  it("goes back to the page that linked to it, and only from there (#1522)", () => {
    const went: string[] = [];
    const linked = {
      id: tank.id,
      back: "Your first week",
      onBack: () => went.push("list"),
    };
    const at = { open: () => went.push("place"), openAsset: () => {} };
    tap(screen({}, at, { linked }).draw(), "Back to Your first week");
    assert.deepEqual(went, ["list"]);
    const other = { ...linked, id: inner.id };
    tap(screen({}, at, { linked: other }).draw(), "Back to Wash line");
    assert.deepEqual(went, ["list", "place"]);
  });

  it("shows the ID once: in the bar, or over the name when it is too long", () => {
    const ids = (look: Look) =>
      shows(screen(look).draw()).filter((words) => words === code);
    assert.equal(ids({}).length, 1);
    assert.equal(ids({ fontScale: 3 }).length, 1);
  });

  it("an asset with nothing inside says so in a card", () => {
    const drawn = screen({}, { asset: inner }).draw();
    assert.ok(cardOf(drawn, assetCopy.noChildren));
  });

  it("gives the page to the search while someone searches", () => {
    const drawn = screen({}, { query: "" }).draw();
    assert.equal(named(drawn, "SearchBar").length, 1);
    assert.equal(named(drawn, "RecordBar").length, 0);
  });
});
