import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { humMarkTiles } from "@hum/session";
import {
  type SyncPill,
  type SyncState,
  shellSyncPill,
  syncPill,
} from "../src/shell/sync.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";

// #821 (X6): a bar or header shows the sync pill only while sync needs
// attention. In sync, the five places that draw the shell's pill (the main
// tab header, the Inbox item bar, `<ScreenBar kind="screen">`, the asset
// level bar and the scanner bar) draw none, and each fits and draws the same
// pill it resolved once. Each bar renders as shipped (render-bar.ts).

const SYNCED: SyncState[] = [
  { kind: "synced", ago: "just-now" },
  { kind: "synced", ago: { seconds: 125 } },
];
const ATTENTION: SyncState[] = [
  { kind: "no-connection" },
  { kind: "saved-on-device" },
  { kind: "queued", count: 2 },
  { kind: "uploading", done: 0, total: 2 },
  { kind: "needs-review", count: 1 },
];
const noop = () => {};

const session = {
  currentSiteCode: "D02",
  person: { initials: "MO", name: "Mara Okafor" },
};
const site = { code: "D02", name: "Dunmore Works" };

/** Names a bar's own file imports that render-bar's bar files don't hold. */
const extra = {
  currentSite: () => site,
  header: {
    hum: "Hum",
    scan: "Scan a label",
    siteChip: (name: string) => `Site ${name}`,
  },
  HumMarkTile: function HumMarkTile({ size }: { size: number }) {
    return h("View", { style: { width: size, height: size } });
  },
  humMarkTiles,
  words: { scan: "Scan QR label", close: "Close" },
  primitives: { white: "#fff" },
  humTheme: { dark: { inverseBg: "#000" } },
};

type Bar = (component: (name: string) => unknown) => Record<string, unknown>;
const BARS: Record<string, { file: string; name: string; props: Bar }> = {
  "main tab header": {
    file: "shell/PhoneShell.tsx",
    name: "HeaderBar",
    props: () => ({ session, onOpenSheet: noop, onScan: noop }),
  },
  "inbox item bar": {
    file: "shell/PhoneShell.tsx",
    name: "InboxBar",
    props: () => ({ back: "Inbox", background: "#fff", onBack: noop }),
  },
  "screen bar": {
    file: "sites/ui.tsx",
    name: "ScreenBar",
    props: (component) => ({
      kind: "screen",
      title: "Notifications",
      back: { label: "Inbox", onPress: noop },
      trailing: h(component("MoreControl"), { label: "More", onPress: noop }),
    }),
  },
  "asset level bar": {
    file: "locations/AssetsTab.tsx",
    name: "LevelBar",
    props: () => ({ back: "Main Pump Bay", onBack: noop, onActions: noop }),
  },
  "scanner bar": {
    file: "labels/ScanScreen.tsx",
    name: "ScannerBar",
    props: () => ({ siteName: site.name, onClose: noop }),
  },
};

const named = (type: unknown) =>
  typeof type === "function" ? type.name : String(type);
const live = (d: Drawn, name: string) =>
  d.parts.filter(
    (p) => named(p.type) === name && !p.path.includes("/MeasureLayer"),
  );

const draw = (
  bar: (typeof BARS)[string],
  world: Omit<World, "sync">,
  sync: SyncState,
  props: Bar = bar.props,
) => mount({ ...world, sync }, bar.file, bar.name, extra).show(props);

const phones: Omit<World, "sync">[] = [
  { platform: "ios", fontScale: 1, width: 375 },
  { platform: "ios", fontScale: 3.1, width: 375 },
  { platform: "android", fontScale: 1, width: 360 },
  { platform: "android", fontScale: 2, width: 412 },
];

describe("shellSyncPill (#821)", () => {
  it("is null in sync and the pill's own words for every attention state", () => {
    for (const state of SYNCED) assert.equal(shellSyncPill(state), null);
    for (const state of ATTENTION)
      assert.deepEqual(shellSyncPill(state), syncPill(state));
  });

  it("leaves syncPill's Synced words for the places that still say them", () => {
    assert.equal(syncPill(SYNCED[0] as SyncState).word, "Synced");
  });
});

describe("bars show the pill only while sync needs attention (#821)", () => {
  it("draws no pill in any bar while in sync, at every size", () => {
    const out: string[] = [];
    for (const [label, bar] of Object.entries(BARS))
      for (const world of phones)
        for (const state of SYNCED)
          for (const frame of draw(bar, world, state)) {
            const at = `${label}, ${world.platform} ${world.fontScale}×`;
            if (live(frame, "BarPill").length > 0) out.push(`${at}: a pill`);
            // No room held for it: nothing in the measuring layer either.
            if (
              frame.parts.some(
                (p) =>
                  p.path.includes("/MeasureLayer") &&
                  p.type === "HumText" &&
                  /Synced/.test(String(p.props.children)),
              )
            )
              out.push(`${at}: a measured Synced`);
          }
    assert.deepEqual(out, []);
  });

  it("draws one pill, the one it fitted, for each attention state", () => {
    const out: string[] = [];
    for (const [label, bar] of Object.entries(BARS))
      for (const world of phones)
        for (const state of ATTENTION) {
          const settled = draw(bar, world, state).at(-1) as Drawn;
          const pills = live(settled, "BarPill");
          const at = `${label}, ${world.platform} ${world.fontScale}× ${state.kind}`;
          if (pills.length !== 1) {
            out.push(`${at}: ${pills.length} pills`);
            continue;
          }
          const shown = pills[0]?.props.pill as SyncPill;
          assert.deepEqual(shown, syncPill(state), at);
          assert.ok(["full", "word"].includes(String(pills[0]?.props.fit)));
        }
    assert.deepEqual(out, []);
  });

  it("keeps the Inbox's Fetching pill in the slot while the shell is in sync", () => {
    const fetching: SyncPill = {
      label: "Fetching · WO-1042",
      word: "Fetching",
      tone: "focus",
      spokenLabel: "Fetching · WO-1042",
    };
    const bar = BARS["inbox item bar"] as (typeof BARS)[string];
    for (const world of phones) {
      const settled = draw(bar, world, SYNCED[0] as SyncState, () => ({
        ...bar.props(() => null),
        pill: fetching,
      })).at(-1) as Drawn;
      const pills = live(settled, "BarPill");
      assert.equal(pills.length, 1);
      assert.equal(pills[0]?.props.pill, fetching);
    }
  });

  it("keeps a screen bar's layout with no pill: Back, the title and More stay", () => {
    const bar = BARS["screen bar"] as (typeof BARS)[string];
    for (const world of phones) {
      const synced = draw(bar, world, SYNCED[0] as SyncState).at(-1) as Drawn;
      const queued = draw(bar, world, ATTENTION[2] as SyncState).at(
        -1,
      ) as Drawn;
      for (const name of ["BackControl", "MoreControl"])
        assert.equal(
          live(synced, name).length,
          live(queued, name).length,
          `${world.platform} ${world.fontScale}× ${name}`,
        );
      const headers = (d: Drawn) =>
        d.parts.filter(
          (p) =>
            !p.path.includes("/MeasureLayer") &&
            p.props.accessibilityRole === "header",
        ).length;
      assert.equal(headers(synced), headers(queued));
    }
  });
});
