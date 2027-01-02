import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, describe, it, mock } from "node:test";
import type { Session } from "@hum/session";
import {
  act,
  createElement,
  Fragment,
  type ReactElement,
  useEffect,
  useState,
} from "react";
import type { Root } from "react-dom/client";
import type { AssetsApi } from "../src/assets-api.ts";
import type { LocationsApi } from "../src/locations-api.ts";
import type { PmMeters } from "../src/pms/usePmMeters.ts";
import type { Pms } from "../src/pms/usePms.ts";
import { type Drawn, elements, nameOf } from "./drive-component.ts";
import { SITE } from "./pm-state-samples.ts";

// New PM under React itself, with every answer given by hand: AI goes off
// while Draft with Hum is offered, and the form stays a form (#1800).

mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-28T15:00:00Z") });
const react = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { usePms } = await import("../src/pms/usePms.ts");
const { PmsPage } = await import("../src/pms/PmScreens.tsx");
// After the screens: react-aria would take this small page for a whole browser.
const { mount, page } = await import("./client-root.ts");
const matchMedia = () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
});
Object.assign(window, { matchMedia });
const focused: string[] = [];
Object.assign(page, {
  body: { nodeType: 1 },
  visibilityState: "visible",
  // Only what is drawn can be focused.
  getElementById: (id: string) =>
    markup().includes(`id="${id}"`)
      ? { focus: () => focused.push(id), scrollIntoView() {} }
      : null,
});

const LIVE = ["PmSetup", "PmDraftHost", "PmSetupForm"];
const drawn = new Map<string, unknown>();

/** Runs one part's own hooks in React and the live parts it draws. */
function Live({ of }: { of: Drawn }): ReactElement {
  const name = nameOf(of);
  const tree = (of.type as (props: unknown) => unknown)(of.props);
  drawn.set(name, tree);
  useEffect(() => () => void drawn.delete(name), [name]);
  return createElement(
    Fragment,
    null,
    ...elements(tree)
      .filter((e) => LIVE.includes(nameOf(e)))
      .map((e) => createElement(Live, { of: e, key: nameOf(e) })),
  );
}

function markup(): string {
  const tree = drawn.get("PmSetupForm");
  if (!tree) return "";
  // A static render has no page to draw on, and reads the client's copy of a store with
  // no server one.
  const { window, document } = globalThis;
  Object.assign(globalThis, { window: { matchMedia }, document: undefined });
  const store = react.useSyncExternalStore;
  react.useSyncExternalStore = (
    subscribe: unknown,
    get: () => unknown,
    server?: () => unknown,
  ) => store(subscribe, get, server ?? get);
  try {
    return renderToStaticMarkup(tree as never);
  } finally {
    react.useSyncExternalStore = store;
    Object.assign(globalThis, { window, document });
  }
}

interface Asked {
  method: string;
  path: string;
  answer: (body: unknown, status?: number) => Promise<void>;
}
const ON = { available: true, from_documents: true, drafts: [] };
const OFF = { ...ON, available: false };
const FIELDS = {
  title: "Inlet filter service",
  mode: "fixed",
  interval_days: 90,
  lead_days: 7,
  estimated_hours: 1.5,
  urgency: "normal",
};
const DRAFT = {
  id: "d1",
  state: "ready",
  pm_id: null,
  asset: { id: "a1", name: "Air compressor 2", code: "AC-02" },
  start_on: "2027-01-04",
  source: { kind: "description", text: "quarterly filter check" },
  language: "en",
  requested_by: "p1",
  requested_by_name: "Sam Sample",
  created_at: "2026-12-12T09:00:00.000Z",
  decided_by_name: null,
  decided_at: null,
  reject_reason: null,
  revision: 2,
  fields: Object.entries(FIELDS).map(([key, value]) => ({
    key,
    state: "ai",
    ai_value: value,
    value,
    why: "The manual says so.",
    source: { kind: "page", page: 42, heading: "Schedule", quote: "3 months" },
    decided_by_name: null,
    decided_at: null,
  })),
  counts: { drafted: 6, ai: 6, confirmed: 0, edited: 0, cleared: 0 },
  cited_pages: [],
  safety_left_out: [],
  procedure_id: null,
  procedures: [],
  may_decide: true,
};
const none = (reason: string) => ({ draft: null, reason });
const TITLE = "Grease the infeed bearings";
const PICK = { document: null, words: "Grease the bearings every month." };

let root: Root | null = null;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  drawn.clear();
  focused.length = 0;
});

async function open() {
  const asked: Asked[] = [];
  globalThis.fetch = ((path: string, init: RequestInit = {}) =>
    new Promise((done) => {
      asked.push({
        method: init.method ?? "GET",
        path,
        answer: (body, status = 200) =>
          act(async () => {
            done(Response.json(body, { status }));
            await new Promise((turn) => setTimeout(turn));
          }),
      });
    })) as typeof fetch;
  const session = {
    rolesAt: { D02: ["Planner"] },
    currentSiteCode: "D02",
  } as unknown as Session;
  const never = { list: () => new Promise(() => {}) };
  let pms = {} as Pms;
  let dirty = false;
  let connect = (_: boolean) => {};
  const signedOut = () => {};
  const onDirty = (now: boolean) => {
    dirty = now;
  };
  root = await mount(() => {
    const [online, setOnline] = useState(true);
    connect = setOnline;
    pms = usePms({
      session,
      siteId: SITE,
      active: true,
      online,
      onSignedOut: signedOut,
      assetsApi: never as unknown as AssetsApi,
      locationsApi: never as unknown as LocationsApi,
    });
    const setup = PmsPage({
      pms,
      pmMeters: {
        assetId: "",
        setAssetId: () => {},
        meters: { list: { saved: undefined, failed: false }, actions: {} },
      } as unknown as PmMeters,
      siteName: "Example Mill",
      timeZone: "America/Chicago",
      notify: () => {},
      onOpenWorkOrder: () => {},
      onOpenAsset: () => {},
      onDirty,
    }) as unknown as Drawn & { key: string };
    return LIVE.includes(nameOf(setup))
      ? createElement(Live, { of: setup, key: setup.key })
      : null;
  });
  const press = (does: () => unknown) => act(async () => void does());
  const of = (method: string) =>
    asked.filter((a) => a.method === method && a.path.endsWith("/pm-drafts"));
  const at = (method: string, nth: number) => {
    const found = of(method)[nth];
    assert.ok(found, `${method} ${nth} of ${of(method).length}`);
    return found;
  };
  const within = (tree: unknown): Drawn[] => elements(tree);
  const panel = () =>
    within(drawn.get("PmSetupForm")).find(
      (e) => nameOf(e) === "PmDraftPanelView",
    );
  const shown = () => {
    const html = markup();
    return {
      button: html.includes('id="pmd-open"'),
      note: html.includes('role="note"'),
      title: html.match(/id="pm-title"[^>]*value="([^"]*)"/)?.[1] ?? "",
      panel: (panel()?.props.panel as { kind: string } | undefined)?.kind,
    };
  };
  await press(() => pms.openSetup(null));
  await press(() =>
    within(drawn.get("PmSetupForm"))
      .find((e) => nameOf(e) === "Row" && e.props.id === "pm-title")
      ?.props.children({})
      .props.onChange({ target: { value: TITLE } }),
  );
  return {
    press,
    shown,
    markup,
    dirty: () => dirty,
    screen: () => pms.screen.kind,
    lists: (nth: number) => at("GET", nth),
    creates: (nth: number) => at("POST", nth),
    counts: () => [of("GET").length, of("POST").length],
    online: (now: boolean) => press(() => connect(now)),
    /** The person comes back to the tab. */
    comeBack: () => press(() => window.dispatchEvent(new Event("focus"))),
    async choose() {
      await press(() =>
        within(drawn.get("PmSetupForm"))
          .find((e) => e.props.id === "pmd-open")
          ?.props.onClick(),
      );
      await press(() => panel()?.props.onPick(PICK));
    },
    draft: () => press(() => panel()?.props.onCreate(PICK, null, null)),
    dismiss: () => press(() => panel()?.props.onClose()),
    review: () =>
      within(drawn.get("PmDraftHost")).find(
        (e) => nameOf(e) === "PmDraftReview",
      ),
  };
}

const manual = { button: false, note: true, title: TITLE, panel: undefined };
const offered = { button: true, note: false, title: TITLE, panel: undefined };

describe("Draft with Hum when AI goes off (#1800)", () => {
  it("isn't offered after Hum says AI is off and the person dismisses it", async () => {
    const page = await open();
    await page.lists(0).answer(ON);
    assert.deepEqual(page.shown(), offered);
    await page.choose();
    await page.draft();
    await page.creates(0).answer(none("ai_off"));
    assert.deepEqual(page.shown(), { ...manual, panel: "none" });
    await page.dismiss();
    assert.deepEqual(page.shown(), manual);
    assert.match(page.markup(), /AI/);
    assert.deepEqual(focused, ["pm-title"]);
    assert.equal(page.dirty(), true);
    assert.deepEqual(page.counts(), [1, 1]);
  });

  it("stays offered, with the focus back on it, for any other answer", async () => {
    for (const reason of ["unavailable", "document_no_text"]) {
      const page = await open();
      await page.lists(0).answer(ON);
      await page.choose();
      await page.draft();
      await page.creates(0).answer(none(reason));
      assert.deepEqual(page.shown(), { ...offered, panel: "none" }, reason);
      await page.dismiss();
      assert.deepEqual(page.shown(), offered, reason);
      assert.deepEqual(focused.splice(0), ["pmd-open"], reason);
      await page.choose();
      await page.draft();
      await page.creates(1).answer({}, 500);
      await page.dismiss();
      assert.deepEqual(page.shown(), offered, `${reason}, then a failure`);
      await act(async () => root?.unmount());
      root = null;
      focused.length = 0;
    }
  });

  it("is offered again once AI is on, when the person comes back or reconnects", async () => {
    const page = await open();
    await page.lists(0).answer(ON);
    await page.choose();
    await page.draft();
    await page.creates(0).answer(none("ai_off"));
    await page.dismiss();
    await page.comeBack();
    await page.lists(1).answer(OFF);
    assert.deepEqual(page.shown(), manual, "still off");
    await page.comeBack();
    await page.lists(2).answer({}, 500);
    assert.deepEqual(page.shown(), manual, "not known");
    await page.comeBack();
    await page.lists(3).answer(ON);
    assert.deepEqual(page.shown(), offered);
    assert.equal(page.dirty(), true);

    await page.comeBack();
    await page.lists(4).answer(OFF);
    assert.deepEqual(page.shown(), manual, "off again");
    await page.online(false);
    await page.online(true);
    await page.lists(5).answer(ON);
    assert.deepEqual(page.shown(), offered, "reconnected");
  });

  it("moves the focus only when what had it is gone", async () => {
    const page = await open();
    const on = (id: string | null) =>
      Object.assign(document, { activeElement: id ? { id } : null });
    try {
      await page.lists(0).answer(ON);
      on("pmd-open");
      await page.comeBack();
      await page.lists(1).answer(ON);
      on("pm-estimated_hours");
      await page.comeBack();
      await page.lists(2).answer(OFF);
      assert.deepEqual(focused, [], "typing in another field");
      await page.comeBack();
      await page.lists(3).answer(ON);
      on("pmd-open");
      await page.comeBack();
      await page.lists(4).answer(OFF);
      assert.deepEqual(focused, ["pm-title"], "the button went");
    } finally {
      on(null);
    }
  });

  it("can't send from a panel that was open when AI went off, and keeps its words", async () => {
    const page = await open();
    await page.lists(0).answer(ON);
    await page.choose();
    await page.comeBack();
    await page.lists(1).answer(OFF);
    assert.deepEqual(page.shown(), { ...manual, panel: "none" });
    await page.comeBack();
    await page.lists(2).answer(ON);
    assert.deepEqual(page.shown(), { ...offered, panel: "choosing" });
    assert.match(page.markup(), /Grease the bearings every month\./);
    assert.deepEqual(page.counts(), [3, 0]);
  });

  it("isn't brought back by a list asked for before AI went off", async () => {
    const page = await open();
    await page.lists(0).answer(ON);
    await page.choose();
    await page.draft();
    await page.comeBack();
    await page.creates(0).answer(none("ai_off"));
    await page.lists(1).answer(ON);
    assert.deepEqual(page.shown(), { ...manual, panel: "none" });
    // Hum may have read it on either side of the switch, so it is asked again.
    await page.lists(2).answer(OFF);
    await page.dismiss();
    assert.deepEqual(page.shown(), manual);
  });

  it("isn't kept away by a refusal from before AI was back on", async () => {
    const page = await open();
    await page.lists(0).answer(ON);
    await page.choose();
    await page.draft();
    await page.comeBack();
    await page.lists(1).answer(ON);
    await page.creates(0).answer(none("ai_off"));
    assert.equal(page.shown().button, false, "off at once");
    await page.lists(2).answer(ON);
    assert.equal(page.shown().button, true);
    assert.equal(page.shown().title, TITLE);
  });

  it("takes only the newest of two lists", async () => {
    const page = await open();
    await page.comeBack();
    await page.lists(1).answer(OFF);
    await page.lists(0).answer(ON);
    assert.deepEqual(page.shown(), manual);
  });

  it("goes back to the form when the draft under review is gone because AI is off", async () => {
    for (const [answer, screen] of [
      [OFF, "setup"],
      [ON, "list"],
    ] as const) {
      const page = await open();
      await page.lists(0).answer(ON);
      await page.choose();
      await page.draft();
      await page.creates(0).answer({ draft: DRAFT });
      const review = page.review();
      assert.ok(review, "the review is open");
      await page.press(() => review.props.onGone());
      await page.lists(1).answer(answer);
      assert.equal(page.screen(), screen);
      if (screen === "setup") {
        assert.deepEqual(page.shown(), manual);
        assert.deepEqual(focused.splice(0), ["pm-title"]);
      }
      await act(async () => root?.unmount());
      root = null;
      focused.length = 0;
    }
  });
});
