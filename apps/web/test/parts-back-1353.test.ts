import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { sampleSession } from "@hum/session";
import { partsCopy as words } from "../src/parts-copy.ts";
import {
  button,
  type Drawn,
  elements,
  mount,
  one,
  unmountAll,
} from "./drive-component.ts";

const { PartsPage } = await import("../src/parts/PartsPage.tsx");

const noop = () => {};
const never = () => new Promise(noop);
const page = globalThis as Record<string, unknown>;
const list = { scrollHeight: 4000, clientHeight: 700, scrollTop: 0 };

before(() => {
  page.matchMedia = () => ({ matches: false });
  page.getComputedStyle = () => ({ overflowY: "auto" });
  page.requestAnimationFrame = (run: () => void) => setImmediate(run);
});
afterEach(unmountAll);
after(() => {
  delete page.matchMedia;
  delete page.getComputedStyle;
  delete page.requestAnimationFrame;
});

const part = (n: number) => ({
  id: `part-${n}`,
  scope: "local",
  site_id: "site",
  code: `PRT-000${n}`,
  qr_token: `token-${n}`,
  name: `Bearing ${n}`,
  description: null,
  manufacturer: null,
  manufacturer_part_number: null,
  stock_unit: "each",
  totals: { on_hand: 4, reserved: 1, available: 3, on_order: 2 },
  storerooms: [],
});

it("goes Back to the part's row, where the list was, still searched and filtered (#1353)", async () => {
  const site = sampleSession.sites.find(
    (site) => site.code === sampleSession.currentSiteCode,
  );
  const mounted = mount(PartsPage as Drawn["type"], {
    siteId: site?.id,
    siteName: site?.name,
    session: sampleSession,
    api: {
      listParts: async () => ({
        ok: true,
        value: { parts: [part(1), part(2)] },
      }),
      detail: never,
      listStorerooms: never,
    },
    online: true,
    notify: noop,
    onSignedOut: noop,
  });
  mounted.tree();
  await new Promise(setImmediate);
  const narrowed = () => [
    one(mounted.tree(), "RecordSearch").props.query,
    ...one(mounted.tree(), "SegmentedControl").props.selectedKeys,
  ];
  one(mounted.tree(), "RecordSearch").props.onChange("bearing");
  mounted.tree();
  await new Promise(setImmediate);
  one(mounted.tree(), "SegmentedControl").props.onSelectionChange(
    new Set(["ordered"]),
  );
  assert.deepEqual(narrowed(), ["bearing", "ordered"]);

  const focused: unknown[] = [];
  const row = {
    parentElement: list,
    focus: (options: unknown) => focused.push(options),
  };
  list.scrollTop = 640;
  elements(mounted.tree())
    .find(({ props }) => props.title === "Bearing 2")
    ?.props.onClick({ currentTarget: row });
  // The open part takes the list's place, so the area starts at the top.
  list.scrollTop = 0;
  button(mounted.tree(), words.backToList).props.onClick();
  await new Promise(setImmediate);

  assert.equal(list.scrollTop, 640);
  assert.deepEqual(focused, [{ preventScroll: true }]);
  assert.deepEqual(narrowed(), ["bearing", "ordered"]);
});

describe("a part or a count opened from a list (#1353)", () => {
  const due = (n: number, bins: number[]) => ({
    ...part(n),
    storerooms: [
      {
        id: "room",
        name: "Main",
        totals: part(n).totals,
        bins: bins.map((bin) => ({
          id: `bin-${bin}`,
          bin_id: `place-${bin}`,
          bin_name: `A${bin}`,
          storeroom_id: "room",
          storeroom_name: "Main",
          on_hand: 4,
          reserved: 1,
          available: 3,
          on_order: 2,
          needs_count: true,
          balance_version: 1,
        })),
      },
    ],
  });
  const site = sampleSession.sites.find(
    (each) => each.code === sampleSession.currentSiteCode,
  );
  async function parts(listParts: () => Promise<unknown>) {
    const mounted = mount(PartsPage as Drawn["type"], {
      siteId: site?.id,
      siteName: site?.name,
      session: { ...sampleSession, rolesAt: { D02: ["Storekeeper"] } },
      api: { listParts, detail: never, listStorerooms: never },
      online: true,
      notify: noop,
      onSignedOut: noop,
    });
    mounted.tree();
    await new Promise(setImmediate);
    return mounted;
  }
  const answer = (list: unknown[]) => ({ ok: true, value: { parts: list } });

  it("starts the part at its name when it takes the list's place", async () => {
    page.matchMedia = () => ({
      matches: true,
      addEventListener: noop,
      removeEventListener: noop,
    });
    const mounted = await parts(async () => answer([part(1), part(2)]));
    list.scrollTop = 640;
    elements(mounted.tree())
      .find(({ props }) => props.title === "Bearing 2")
      ?.props.onClick({ currentTarget: { parentElement: list } });
    mounted.tree();
    await new Promise(setImmediate);
    assert.equal(list.scrollTop, 0);
  });

  it("keeps the bins on screen while a saved count is read again", async () => {
    let reads = 0;
    const mounted = await parts(() => {
      reads += 1;
      return reads === 1
        ? Promise.resolve(answer([due(1, [1, 2])]))
        : (never() as Promise<unknown>);
    });
    button(mounted.tree(), words.counts).props.onClick();
    const counts = () =>
      elements(mounted.tree()).filter(
        ({ type, props }) =>
          type === "button" && props.children === words.binCount.action,
      );
    assert.equal(counts().length, 2);
    counts()[0]?.props.onClick();
    one(mounted.tree(), "BinCountDialog").props.onSaved(false);
    assert.equal(counts().length, 2);
    assert.equal(reads, 2);
  });

  it("goes on to Try again when a saved count can't be read again", async () => {
    let reads = 0;
    const mounted = await parts(async () => {
      reads += 1;
      return reads === 1
        ? answer([due(1, [1, 2])])
        : { ok: false, error: { error: "server_error" } };
    });
    button(mounted.tree(), words.counts).props.onClick();
    elements(mounted.tree())
      .find(
        ({ type, props }) =>
          type === "button" && props.children === words.binCount.action,
      )
      ?.props.onClick();
    one(mounted.tree(), "BinCountDialog").props.onSaved(false);
    await new Promise(setImmediate);
    let focused = 0;
    const tryAgain = button(mounted.tree(), words.tryAgain);
    (tryAgain.props.ref as { current: unknown }).current = {
      isConnected: true,
      focus: () => {
        focused += 1;
      },
    };
    // Each try that fails draws the button again.
    tryAgain.props.onClick();
    mounted.tree();
    await new Promise(setImmediate);
    mounted.tree();
    assert.equal(focused, 1);
  });
});
