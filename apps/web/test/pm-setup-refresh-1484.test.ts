import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, describe, it, mock } from "node:test";
import type { InstructionRow, Session } from "@hum/session";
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
import type { DocumentsApi } from "../src/documents-api.ts";
import type { LocationsApi } from "../src/locations-api.ts";
import type { PmMeters } from "../src/pms/usePmMeters.ts";
import type { Pms } from "../src/pms/usePms.ts";
import { type Drawn, elements, nameOf } from "./drive-component.ts";
import { PM_ID, pmBody, pmDetail, SITE } from "./pm-state-samples.ts";
import { ROUTE, routeAnswer } from "./routes-522-samples.ts";

// The real PM setup and its real reads under React itself, with every answer
// given by hand: an instruction approval must hold Save until a read asked for
// after it answers, however the answers interleave.

mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-28T15:00:00Z") });
const react = createRequire(import.meta.url)("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { usePmRead, usePms } = await import("../src/pms/usePms.ts");
const { PmsPage } = await import("../src/pms/PmScreens.tsx");
// After the screens: react-aria would take this small page for a whole browser.
const { mount, page } = await import("./client-root.ts");
Object.assign(window, {
  matchMedia: () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }),
});
/** Every field a late answer moved the focus to. */
const focused: string[] = [];
Object.assign(page, {
  body: { nodeType: 1 },
  getElementById: (id: string) => ({
    focus: () => focused.push(id),
    scrollIntoView() {},
  }),
});

const OTHER = "55555555-5555-4555-8555-555555555555";
const OTHER_SITE = "66666666-6666-4666-8666-666666666666";
/** The parts that hold the setup's state; the rest is only read. */
const LIVE = [
  "PmSetup",
  "PmDraftHost",
  "PmSetupForm",
  "PmContents",
  "InstructionsPanel",
  "RouteBuilder",
];

const drawn = new Map<string, unknown>();
type Portal = { children?: unknown };
const inside = (tree: unknown): Drawn[] =>
  elements(tree).length > 0
    ? elements(tree)
    : elements((tree as Portal | null)?.children);
const everything = (tree: unknown): Drawn[] =>
  elements(tree).flatMap((e) => [
    e,
    ...[e.props.children]
      .flat(9)
      .flatMap((child) =>
        child && typeof child === "object" && !("props" in child)
          ? inside(child)
          : [],
      ),
  ]);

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
      .map((e) =>
        createElement(Live, {
          of: e,
          key: `${nameOf(e)} ${(e as { key?: string }).key ?? ""}`,
        }),
      ),
  );
}

interface Asked {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
  /** Answers inside an `act` the test already has open. */
  send: (body: unknown, status?: number) => void;
  answer: (body: unknown, status?: number) => Promise<void>;
}

/** The PM as Hum answers it: its version number, its row version and due day. */
const answer = (
  number: number,
  { id = PM_ID, ...extra }: Record<string, unknown> = {},
) => ({
  pm: pmBody({
    id,
    version: number + 10,
    next_due_on: "2027-01-14",
    ...extra,
  }),
  version: { number },
  outcomes: [],
});
/** Approving an instruction left the imported PM off, with no due day. */
const approved = (number: number, extra: Record<string, unknown> = {}) =>
  answer(number, { switched_off: true, state: "switched_off", ...extra });

let root: Root | null = null;
async function close() {
  await act(async () => root?.unmount());
  root = null;
  drawn.clear();
  focused.length = 0;
}
afterEach(close);

async function open() {
  const asked: Asked[] = [];
  const approvals: { send: () => void; answer: () => Promise<void> }[] = [];
  globalThis.fetch = ((path: string, init: RequestInit) =>
    new Promise((done) => {
      const send = (body: unknown, status = 200) =>
        done(Response.json(body, { status }));
      asked.push({
        method: init.method ?? "GET",
        path,
        body: init.body ? JSON.parse(String(init.body)) : null,
        send,
        answer: (body, status) =>
          act(async () => {
            send(body, status);
            await new Promise((turn) => setTimeout(turn));
          }),
      });
    })) as typeof fetch;
  const instruction = {
    id: "doc",
    open: { id: "v2" },
    state: {
      kind: "unapproved",
      waiting: { version_id: "v2", number: 2, approve: true },
    },
  } as unknown as InstructionRow;
  const documentsApi = {
    forPm: async () => ({
      ok: true,
      value: { instructions: [instruction], powers: {}, max_file_bytes: 1 },
    }),
    approveOnPm: () =>
      new Promise((done) =>
        approvals.push({
          send: () => done({ ok: true }),
          answer: () => act(async () => done({ ok: true })),
        }),
      ),
  } as unknown as DocumentsApi;
  const session = {
    rolesAt: { D02: ["Planner"] },
    currentSiteCode: "D02",
  } as unknown as Session;
  const never = { list: () => new Promise(() => {}) };
  let signOuts = 0;
  const signedOut = () => void signOuts++;
  const notices: string[] = [];
  const notify = (message: string) => void notices.push(message);
  let dirty = false;
  const onDirty = (now: boolean) => {
    dirty = now;
  };
  const pmMeters = {
    assetId: "",
    setAssetId: () => {},
    meters: { list: { saved: undefined, failed: false }, actions: {} },
  } as unknown as PmMeters;
  let pms = {} as Pms;
  let moveTo = (_: string) => {};
  root = await mount(() => {
    const [siteId, setSiteId] = useState<string>(SITE);
    moveTo = setSiteId;
    pms = usePms({
      session,
      siteId,
      active: true,
      online: true,
      onSignedOut: signedOut,
      assetsApi: never as unknown as AssetsApi,
      locationsApi: never as unknown as LocationsApi,
      documentsApi,
    });
    const setup = PmsPage({
      pms,
      pmMeters,
      siteName: "Dallas Plant 02",
      timeZone: "America/Chicago",
      notify,
      onOpenWorkOrder: notify,
      onOpenAsset: notify,
      onDirty,
    }) as unknown as Drawn & { key: string };
    return LIVE.includes(nameOf(setup))
      ? createElement(Live, { of: setup, key: setup.key })
      : null;
  });
  const reads = (id = PM_ID) =>
    asked.filter((a) => a.method === "GET" && a.path.endsWith(`/pms/${id}`));
  const read = (at: number, id = PM_ID) => {
    const found = reads(id)[at];
    assert.ok(found, `read ${at} of ${reads(id).length}`);
    return found;
  };
  const find = (part: string, wanted: (e: Drawn) => boolean) => {
    const found = everything(drawn.get(part)).find(wanted);
    assert.ok(found, `not drawn in ${part}`);
    return found;
  };
  const html = () => {
    // A static render has no page, and reads the client's copy of a store with
    // no server one.
    const { window, document } = globalThis;
    Object.assign(globalThis, { window: undefined, document: undefined });
    const store = react.useSyncExternalStore;
    react.useSyncExternalStore = (
      subscribe: unknown,
      get: () => unknown,
      server?: () => unknown,
    ) => store(subscribe, get, server ?? get);
    try {
      return renderToStaticMarkup(drawn.get("PmSetupForm") as never);
    } finally {
      react.useSyncExternalStore = store;
      Object.assign(globalThis, { window, document });
    }
  };
  const press = (act_: () => unknown) => act(async () => void act_());
  const setup = async (id: string, number: number) => {
    await press(() => pms.openPm(id));
    await read(reads(id).length - 1, id).answer(answer(number, { id }));
    await press(() => pms.openSetup(id));
  };
  /** Submits a form and gives the request it sent. */
  const submit = async (part: string) => {
    const form = find(part, (e) => e.type === "form");
    const before = asked.length;
    const at = {};
    await press(() =>
      form.props.onSubmit({
        target: at,
        currentTarget: at,
        preventDefault() {},
      }),
    );
    return asked.slice(before).find((a) => a.method !== "GET") ?? null;
  };
  await setup(PM_ID, 7);
  return {
    asked,
    notices,
    submit,
    find,
    press,
    dirty: () => dirty,
    signOuts: () => signOuts,
    screen: () => pms.screen,
    detail: () => pms.detail.saved?.value,
    /** Presses Cancel; the detail read it sent, if any, waits. */
    async cancel() {
      const before = asked.length;
      await press(
        find("PmSetupForm", (e) => e.props.children === "Cancel").props.onClick,
      );
      return asked[before] ?? null;
    },
    approvals,
    reads,
    read,
    setup,
    go: (move: (pms: Pms) => void) => press(() => move(pms)),
    site: (id: string) => press(() => moveTo(id)),
    /** Opens the instruction and presses Approve; its answer waits. */
    async approve() {
      if (!drawn.has("InstructionsPanel"))
        await press(
          find("PmContents", (e) => e.props.id === "pm-edit-instructions").props
            .onClick,
        );
      await press(() =>
        find(
          "InstructionsPanel",
          (e) => nameOf(e) === "Instruction",
        ).props.onOpen(),
      );
      const dialog = find("InstructionsPanel", (e) => "approve" in e.props);
      await press(() => dialog.props.approve.onApprove("digest"));
    },
    title: (value: string) =>
      press(() =>
        find("PmSetupForm", (e) => e.props.value === state().title)
          .props //
          .onChange({ target: { value } }),
      ),
    save: () => submit("PmSetupForm"),
    retry: () =>
      press(
        find("PmSetupForm", (e) => nameOf(e) === "PreviewCard").props.onRetry,
      ),
    openCurrent: () =>
      press(
        find("PmSetupForm", (e) => e.props.children === "Open current PM").props
          .onClick,
      ),
    state,
  };

  function state() {
    const page = html();
    const save = page.match(/<button[^>]*type="submit"[^>]*>/)?.[0];
    assert.ok(save);
    return {
      save: !/\bdisabled=/.test(save),
      due: page.includes("14 Jan"),
      version: Number(page.match(/Current version · (\d+)/)?.[1] ?? 0),
      retry: page.includes("pm-preview-failed"),
      title: page.match(/id="pm-title"[^>]*value="([^"]*)"/)?.[1] ?? "",
    };
  }
}

const TITLE = "Inspect air intake and filters";
const before = { save: true, due: true, version: 7, retry: false };
const waiting = { save: false, due: false, version: 0, retry: false };
const failed = { ...waiting, retry: true };
const settled = (version: number) => ({
  save: true,
  due: false,
  version,
  retry: false,
});

describe("PM setup after an instruction approval (#1484)", () => {
  it("waits when an earlier refresh lands while the approval is out", async () => {
    const page = await open();
    assert.deepEqual(page.state(), { ...before, title: TITLE });
    await page.title("Unsaved title");
    await page.approve();
    // An earlier refresh replaces the displayed detail, with the same facts.
    await page.go((pms) => pms.detail.reload());
    await page.read(1).answer(answer(7));
    await page.approvals[0]?.answer();
    const title = "Unsaved title";
    assert.deepEqual(page.state(), { ...waiting, title });
    assert.equal(await page.save(), null);

    await page.read(2).answer({ error: "failed" }, 500);
    assert.deepEqual(page.state(), { ...failed, title });
    assert.equal(await page.save(), null);
    await page.retry();
    assert.deepEqual(page.state(), { ...waiting, title });
    await page.read(3).answer(approved(8));
    assert.deepEqual(page.state(), { ...settled(8), title });

    const sent = await page.save();
    assert.equal(sent?.body?.version, 18);
    assert.equal(sent?.body?.title, title);
    assert.equal("switched_off" in (sent?.body ?? {}), false);
  });

  it("drops an earlier refresh that answers after the approval", async () => {
    const page = await open();
    await page.approve();
    await page.go((pms) => pms.detail.reload());
    await page.approvals[0]?.answer();
    assert.deepEqual(page.state(), { ...waiting, title: TITLE });
    await page.read(1).answer(answer(7));
    assert.deepEqual(page.state(), { ...waiting, title: TITLE });
    await page.read(2).answer(approved(8));
    assert.deepEqual(page.state(), { ...settled(8), title: TITLE });
  });

  it("does not count an earlier refresh that lands with the approval", async () => {
    for (const refreshed of [answer(7), null]) {
      const page = await open();
      await page.approve();
      await page.go((pms) => pms.detail.reload());
      await act(async () => {
        page.approvals[0]?.send();
        page.read(1).send(refreshed, refreshed ? 200 : 500);
        await new Promise((turn) => setTimeout(turn));
      });
      assert.deepEqual(page.state(), { ...waiting, title: TITLE });
      await page.read(2).answer(approved(8));
      assert.deepEqual(page.state(), { ...settled(8), title: TITLE });
      await close();
    }
  });

  it("waits for the read after the second of two approvals", async () => {
    const page = await open();
    await page.approve();
    await page.approvals[0]?.answer();
    await page.approve();
    await page.read(1).answer(approved(8));
    assert.deepEqual(page.state(), { ...settled(8), title: TITLE });
    await page.approvals[1]?.answer();
    assert.deepEqual(page.state(), { ...waiting, title: TITLE });
    await page.read(2).answer({ error: "failed" }, 500);
    assert.deepEqual(page.state(), { ...failed, title: TITLE });
    await page.retry();
    await page.read(3).answer(approved(9));
    assert.deepEqual(page.state(), { ...settled(9), title: TITLE });
  });

  it("keeps the opened version on a save over another person's edit", async () => {
    const page = await open();
    await page.title("Unsaved title");
    await page.approve();
    await page.approvals[0]?.answer();
    await page.read(1).answer(approved(9, { title: "Changed elsewhere" }));
    assert.deepEqual(page.state(), { ...settled(9), title: "Unsaved title" });
    const sent = await page.save();
    assert.equal(sent?.body?.version, 17);
    assert.equal("switched_off" in (sent?.body ?? {}), false);
  });

  it("reads again when Open current PM was asked for before the approval", async () => {
    const page = await open();
    const sent = await page.save();
    await sent?.answer({ error: "pm_changed" }, 409);
    await page.openCurrent();
    await page.approve();
    await page.approvals[0]?.answer();
    // Read 1 is Open current PM's own; read 2 follows the approval.
    await page.read(2).answer(approved(9));
    await page.read(1).answer(answer(8));
    assert.deepEqual(page.state(), { ...waiting, title: TITLE });
    await page.read(3).answer(approved(9));
    assert.deepEqual(page.state(), { ...settled(9), title: TITLE });
    assert.equal((await page.save())?.body?.version, 19);
  });

  it("leaves another PM's draft alone when the approval answers late", async () => {
    const page = await open();
    await page.approve();
    await page.go((pms) => pms.closeSetup());
    await page.setup(OTHER, 3);
    await page.title("Other draft");
    await page.approvals[0]?.answer();
    const other = { ...before, version: 3, title: "Other draft" };
    assert.deepEqual(page.state(), other);
    assert.equal(page.reads(OTHER).length, 1);
    assert.equal((await page.save())?.body?.version, 13);

    // Back on the approved PM, its kept copy is from before the approval.
    await page.go((pms) => pms.openPm(PM_ID));
    await page.go((pms) => pms.openSetup(PM_ID));
    assert.deepEqual(page.state(), { ...waiting, title: TITLE });
    await page.read(1).answer(approved(8));
    assert.deepEqual(page.state(), { ...settled(8), title: TITLE });
    assert.equal((await page.save())?.body?.version, 18);
  });

  it("holds the same PM's setup opened again before the approval answers", async () => {
    const page = await open();
    await page.approve();
    await page.go((pms) => pms.closeSetup());
    await page.go((pms) => pms.openSetup(PM_ID));
    await page.title("Second draft");
    await page.approvals[0]?.answer();
    const title = "Second draft";
    assert.deepEqual(page.state(), { ...waiting, title });
    await page.read(1).answer(approved(8));
    assert.deepEqual(page.state(), { ...settled(8), title });
  });

  for (const site of [SITE, OTHER_SITE])
    it(`leaves another PM's refresh alone when Open current PM answers late, ${site === SITE ? "same" : "another"} site`, async () => {
      const page = await open();
      const sent = await page.save();
      await sent?.answer({ error: "pm_changed" }, 409);
      await page.openCurrent();
      await page.approve();
      await page.approvals[0]?.answer();
      await page.go((pms) => pms.closeSetup());

      if (site !== SITE) await page.site(site);
      await page.setup(OTHER, 3);
      await page.title("Other draft");
      await page.approve();
      await page.approvals[1]?.answer();
      const title = "Other draft";
      assert.deepEqual(page.state(), { ...waiting, title });

      await page.read(1).answer(answer(8));
      assert.equal(page.reads(OTHER).length, 2);
      assert.deepEqual(page.state(), { ...waiting, title });
      await page.read(1, OTHER).answer(approved(4, { id: OTHER }));
      assert.deepEqual(page.state(), { ...settled(4), title });
      const saved = await page.save();
      assert.equal(saved?.body?.version, 14);
      assert.equal("switched_off" in (saved?.body ?? {}), false);
    });

  it("leaves another PM's refresh alone when an earlier PM asks to reload late", async () => {
    const page = await open();
    let reload = () => {};
    await page.go((pms) => {
      reload = pms.detail.reload;
    });
    await page.go((pms) => pms.closeSetup());
    await page.setup(OTHER, 3);
    await page.approve();
    await page.approvals[0]?.answer();
    await page.go(() => reload());
    assert.equal(page.reads(OTHER).length, 2);
    await page.read(1, OTHER).answer(approved(4, { id: OTHER }));
    assert.deepEqual(page.state(), { ...settled(4), title: TITLE });
  });

  it("keeps a newer confirmed answer over a late one from before the approval", async () => {
    const page = await open();
    const shown = async () => {
      let version = 0;
      await page.go((pms) => {
        version = pms.detail.saved?.value.version?.number ?? 0;
      });
      return version;
    };
    const sent = await page.save();
    await sent?.answer({ error: "pm_changed" }, 409);
    await page.openCurrent();
    await page.approve();
    await page.approvals[0]?.answer();
    await page.read(2).answer(approved(9));
    await page.read(1).answer(answer(8));
    assert.equal(await shown(), 9);
    // Save still waits for a read asked for after the late answer.
    assert.deepEqual(page.state(), { ...waiting, title: TITLE });
    await page.read(3).answer({ error: "failed" }, 500);
    assert.deepEqual(page.state(), { ...failed, title: TITLE });
    assert.equal(await shown(), 9);
    await page.retry();
    await page.read(4).answer(approved(9));
    assert.deepEqual(page.state(), { ...settled(9), title: TITLE });
  });

  it("ignores an answer from an earlier access to the same record", async () => {
    type Load = Parameters<typeof usePmRead<string>>[3];
    const answers: ((value: string) => Promise<void>)[] = [];
    const load: Load = () =>
      new Promise((done) =>
        answers.push((value) => act(async () => done({ ok: true, value }))),
      );
    const signedOut = () => {};
    let read = {} as ReturnType<typeof usePmRead<string>>;
    let reopen = (_: { cache: object }) => {};
    root = await mount(() => {
      const [opening, setOpening] = useState<{ cache: object }>({ cache: {} });
      reopen = setOpening;
      read = usePmRead("record", true, true, load, signedOut, opening);
      return null;
    });
    await answers[0]?.("first");
    const { put } = read;
    await act(async () => read.invalidate());
    await act(async () => reopen({ cache: {} }));
    const asked = answers.length;
    await act(async () => put("late"));
    assert.equal(answers.length, asked);
    await answers[asked - 1]?.("second");
    assert.equal(read.saved?.value, "second");
    await act(async () => put("late"));
    assert.equal(read.saved?.value, "second");
    assert.equal(answers.length, asked);
  });
});

/** A PM Hum drafted from typed words, waiting for its review. */
const DRAFT = {
  id: "d1",
  state: "ready",
  pm_id: null,
  asset: { id: "a1", name: "Drive Motor M-304", code: "AST-0304" },
  start_on: "2027-01-04",
  source: { kind: "description", text: "belts" },
  language: "en",
  requested_by: "p1",
  requested_by_name: "Priya Nair",
  created_at: "2026-12-28T09:00:00.000Z",
  decided_by_name: null,
  decided_at: null,
  reject_reason: null,
  revision: 1,
  fields: [],
  counts: { drafted: 0, ai: 0, confirmed: 0, edited: 0, cleared: 0 },
  cited_pages: [],
  safety_left_out: [],
  procedure_id: null,
  procedures: [],
  may_decide: true,
};

type Page = Awaited<ReturnType<typeof open>>;

describe("an answer to a PM setup that was left (#1484)", () => {
  /** What the person opens next, and the draft they type there. */
  const next = {
    "another PM": async (page: Page) => page.setup(OTHER, 3),
    "another PM at another site": async (page: Page) => {
      await page.site(OTHER_SITE);
      await page.setup(OTHER, 3);
    },
    "the same PM again": async (page: Page) =>
      page.go((pms) => pms.openSetup(PM_ID)),
  };
  /** Leaves the first setup and types in the next; gives its untouched check. */
  async function moveOn(page: Page, to: keyof typeof next) {
    await page.go((pms) => pms.closeSetup());
    await next[to](page);
    await page.title("Other draft");
    const screen = page.screen();
    focused.length = 0;
    page.notices.length = 0;
    return () => {
      assert.deepEqual(page.screen(), screen);
      assert.equal(page.state().title, "Other draft");
      assert.equal(page.dirty(), true);
      assert.deepEqual(focused, []);
      assert.deepEqual(page.notices, []);
    };
  }
  const places = Object.keys(next) as (keyof typeof next)[];

  for (const to of places) {
    for (const [body, status] of [
      [approved(8), 200],
      [{ error: "failed" }, 500],
    ] as const)
      it(`leaves ${to} alone when Cancel answers ${status} late`, async () => {
        const page = await open();
        await page.approve();
        await page.approvals[0]?.answer();
        const cancelled = await page.cancel();
        assert.equal(cancelled?.method, "GET");
        const untouched = await moveOn(page, to);
        await page.read(1).answer(approved(8));
        await cancelled?.answer(body, status);
        untouched();
        assert.equal(page.state().save, true);
      });

    it(`leaves ${to} alone when a save lands late`, async () => {
      const page = await open();
      const sent = await page.save();
      const untouched = await moveOn(page, to);
      await sent?.answer(answer(8));
      untouched();
      // What was saved still shows on the PM it belongs to.
      if (to === "another PM") {
        await page.go((pms) => pms.openPm(PM_ID));
        assert.equal(page.detail()?.version?.number, 8);
      }
    });

    it(`leaves ${to} alone when a save is refused late`, async () => {
      const page = await open();
      const sent = await page.save();
      const untouched = await moveOn(page, to);
      await sent?.answer({ error: "bad_request", field: "title" }, 400);
      untouched();
    });

    for (const [body, status] of [
      [answer(8), 200],
      [{ error: "failed" }, 500],
    ] as const)
      it(`leaves ${to} alone when Open current PM answers ${status} late`, async () => {
        const page = await open();
        await (await page.save())?.answer({ error: "pm_changed" }, 409);
        await page.openCurrent();
        const untouched = await moveOn(page, to);
        const before = page.state();
        await page.read(1).answer(body, status);
        untouched();
        assert.deepEqual(page.state(), before);
      });
  }

  it("still ends the session when a late save finds it over", async () => {
    const page = await open();
    const sent = await page.save();
    const untouched = await moveOn(page, "another PM");
    await sent?.answer({ error: "session_ended" }, 401);
    assert.equal(page.signOuts(), 1);
    untouched();
  });

  it("goes back to the PM on Cancel, read again or not", async () => {
    for (const [body, status, version] of [
      [approved(9), 200, 9],
      [{ error: "failed" }, 500, 8],
    ] as const) {
      const page = await open();
      await page.approve();
      await page.approvals[0]?.answer();
      await page.read(1).answer(approved(8));
      const cancelled = await page.cancel();
      assert.equal(page.screen().kind, "setup");
      await cancelled?.answer(body, status);
      assert.deepEqual(page.screen(), { kind: "page", id: PM_ID });
      assert.equal(page.detail()?.version?.number, version);
      await close();
    }
    const page = await open();
    assert.equal(await page.cancel(), null);
    assert.deepEqual(page.screen(), { kind: "page", id: PM_ID });
  });

  it("goes back to the PM on Save, and says so", async () => {
    const page = await open();
    await page.title("New title");
    await (await page.save())?.answer(answer(8, { title: "New title" }));
    assert.deepEqual(page.screen(), { kind: "page", id: PM_ID });
    assert.deepEqual(page.notices, ["PM saved"]);
    assert.equal(page.dirty(), false);
  });

  it("leaves another PM alone when a route's save lands late", async () => {
    for (const [body, status] of [
      [routeAnswer({ site_id: SITE }), 200],
      [{ error: "failed" }, 500],
    ] as const) {
      const page = await open();
      await page.go((pms) => pms.openPm(ROUTE));
      await page.read(0, ROUTE).answer(routeAnswer({ site_id: SITE }));
      await page.go((pms) => pms.openSetup(ROUTE));
      const sent = await page.submit("RouteBuilder");
      assert.equal(sent?.method, "PATCH");
      const untouched = await moveOn(page, "another PM");
      await sent?.answer(body, status);
      untouched();
      await close();
    }
  });

  for (const late of ["onApproved", "onLeave"])
    it(`leaves another PM alone when a draft's review calls ${late} late`, async () => {
      const page = await open();
      await page.go((pms) => pms.openSetup(null));
      const entry = () =>
        page.find("PmDraftHost", (e) => "entry" in e.props).props.entry;
      // With the list unknown, New PM still offers the draft.
      await page.asked.at(-1)?.answer({ error: "failed" }, 500);
      await page.press(entry().button.props.onClick);
      await page.press(() =>
        entry().side.props.onCreate(
          { document: null, words: "belts" },
          null,
          0,
        ),
      );
      const created = page.asked.at(-1);
      assert.equal(created?.method, "POST");
      await created?.answer({ draft: DRAFT }, 201);
      // The callback a slow approval or refusal still holds once it answers.
      const review = page.find("PmDraftHost", (e) => late in e.props).props;
      const untouched = await moveOn(page, "another PM");
      await page.press(() => review[late](pmDetail({ code: "PM-0150" })));
      assert.deepEqual(
        page.notices.splice(0),
        late === "onApproved" ? ["PM-0150 created"] : [],
      );
      untouched();
    });
});

describe("PM detail work instructions", async () => {
  const { PmCarries } = await import("../src/pms/PmVersions.tsx");
  const { pendingPmInstructions } = await import("../src/pm-contents-model.ts");
  const { pmCapabilities, documentPowers, pmInstructionRows } = await import(
    "@hum/session"
  );
  type SiteRole = Parameters<typeof pmCapabilities>[0][number];
  const fixture = (role: SiteRole, state: "pending" | "empty" | "approved") => {
    const approval =
      state === "approved"
        ? {
            at: "2026-12-26T00:00:00Z",
            by_name: "River",
            role: "Supervisor" as const,
          }
        : null;
    const file = {
      id: "file",
      number: 1,
      file_name: "steps.txt",
      mime_type: "text/plain",
      imported_text: true as const,
      byte_size: 12,
      verified_at: "2026-12-25T00:00:00Z",
      created_by_name: "Lake",
      digest: "a".repeat(64),
      part_size: 1048576,
      approval,
    };
    const record = {
      id: "doc",
      title: "Isolate the drive",
      safety: true,
      archived_at: null,
      issued_version_id: null,
      versions: [file],
    };
    const powers = documentPowers("site", [role], null);
    return {
      powers,
      instructions: pmInstructionRows(
        state === "empty" ? [] : [record],
        powers,
      ),
      issued: approval
        ? [
            {
              ...file,
              document_id: record.id,
              title: record.title,
              safety: true,
              version_id: file.id,
              approved_at: approval.at,
              approved_by_name: approval.by_name,
            },
          ]
        : [],
    };
  };
  const render = (
    role: SiteRole,
    state: "pending" | "empty" | "approved",
    online = true,
  ) => {
    const may = pmCapabilities([role]);
    const { instructions, issued } = fixture(role, state);
    return renderToStaticMarkup(
      createElement(PmCarries, {
        checklist: [],
        parts: [],
        instructions: issued,
        pending: pendingPmInstructions(may.build, instructions, online),
        onEdit: may.build && online ? () => {} : undefined,
      }),
    );
  };

  it("refreshes Review on a mounted PM when approval access changes and ignores late replies", async () => {
    const { PmDetailCarries } = await import("../src/pms/PmContents.tsx");
    const replies: Array<(role: SiteRole) => void> = [];
    const documentsApi = {
      forPm: () =>
        new Promise((done) =>
          replies.push((role) =>
            done({ ok: true, value: fixture(role, "pending") }),
          ),
        ),
    } as unknown as DocumentsApi;
    const never = { list: () => new Promise<never>(() => {}) };
    const issued = fixture("Supervisor", "approved").issued.map((row) => ({
      ...row,
      document_id: "guide",
      title: "Issued guide",
      number: 3,
    }));
    let change = (_role: SiteRole) => {};
    let html = "";
    root = await mount(() => {
      const [role, setRole] = useState<SiteRole>("Supervisor");
      change = setRole;
      const session = {
        rolesAt: { D02: [role] },
        currentSiteCode: "D02",
      } as unknown as Session;
      const pms = usePms({
        session,
        siteId: SITE,
        active: false,
        online: true,
        assetsApi: never,
        locationsApi: never,
        documentsApi,
        onSignedOut: () => {},
      });
      html = renderToStaticMarkup(
        PmDetailCarries({
          pms,
          id: PM_ID,
          checklist: [],
          parts: [],
          instructions: issued,
          onEdit: () => {},
        }),
      );
      return null;
    });
    const switchTo = (role: SiteRole) => act(async () => change(role));
    const answer = (index: number, role: SiteRole) =>
      act(async () => replies[index]?.(role));
    const check = (review: boolean) => {
      assert.equal(html.includes("Review v1"), review);
      assert.match(html, /Waiting for approval/);
      assert.match(html, /Issued guide/);
      assert.match(html, /v3|Version 3/i);
    };
    await answer(0, "Supervisor");
    check(true);
    await switchTo("Manager");
    await switchTo("Supervisor");
    check(true);
    assert.equal(replies.length, 1);
    await switchTo("Planner");
    check(false);
    await answer(1, "Planner");
    check(false);
    await switchTo("Supervisor");
    check(false);
    await switchTo("Planner");
    await answer(3, "Planner");
    await answer(2, "Supervisor");
    check(false);
    await switchTo("Supervisor");
    check(false);
    await answer(4, "Supervisor");
    check(true);
    // Regaining access before the downgrade answers must not revive v1
    // from the previous grant. The current server offer still decides.
    await switchTo("Planner");
    await switchTo("Supervisor");
    check(false);
    await answer(6, "Planner");
    check(false);
    await answer(5, "Planner");
    check(false);
    await switchTo("Viewer");
    assert.doesNotMatch(html, /Waiting for approval|Review v1/);
    assert.match(html, /Issued guide/);
    assert.equal(replies.length, 7);
  });
  it("points approvers to review without offering approval on the summary", () => {
    for (const role of ["Supervisor", "Manager", "Admin"] as const) {
      const html = render(role, "pending");
      assert.match(html, /Waiting for approval/);
      assert.match(html, /Review v1/);
      assert.doesNotMatch(html, /No work instructions|Approve v1|steps.txt/);
    }
    assert.doesNotMatch(render("Admin", "pending", false), /Review v1/);
  });
  it("keeps the Planner status only and omits drafts outside PM management", () => {
    assert.match(render("Planner", "pending"), /Waiting for approval/);
    assert.doesNotMatch(render("Planner", "pending"), /Review v1/);
    for (const role of [
      "Viewer",
      "Technician",
      "Team lead",
      "Storekeeper",
      "Requester",
    ] as const)
      assert.doesNotMatch(
        render(role, "pending"),
        /Isolate the drive|Waiting for approval|Review v1/,
      );
  });
  it("keeps empty and issued summaries distinct", () => {
    assert.match(render("Admin", "empty"), /No work instructions/);
    const html = render("Admin", "approved");
    assert.equal(html.match(/Isolate the drive/g)?.length, 1);
    assert.doesNotMatch(
      html,
      /Waiting for approval|Review v1|No work instructions/,
    );
  });
});
