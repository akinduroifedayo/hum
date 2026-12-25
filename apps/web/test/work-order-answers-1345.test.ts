import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { sampleSession, type WorkOrder } from "@hum/session";
import { layoutFor } from "../src/shell-model.ts";
import { shownDetail } from "../src/work-orders-model.ts";
import {
  type Drawn,
  elements,
  mount,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";
import { order } from "./week-fixtures.ts";

// An answer from the server belongs to the work order it was asked for (#1345),
// also when the person has another one open by the time it comes.

const { WorkOrdersPage } = await import(
  "../src/work-orders/WorkOrdersPage.tsx"
);

const site = sampleSession.sites[0];
const job = (id: string): WorkOrder =>
  order({
    id,
    code: `WO-${id}`,
    title: `Job ${id}`,
    site_id: site?.id,
    status: "scheduled",
  });
const jobs = [job("A"), job("B")];
const nothing = () => {};
const land = () => new Promise((done) => setImmediate(done));

const names = [
  "window",
  "document",
  "HTMLElement",
  "requestAnimationFrame",
  "CSS",
] as const;
const had = names.map(
  (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
);

describe("an answer that comes after the person moved on", () => {
  /** Answers one request by hand, by the name of the call. */
  let answer: Map<string, (result: unknown) => void>;
  let told: string[];

  beforeEach(() => {
    answer = new Map();
    told = [];
    const listens = {
      addEventListener: nothing,
      removeEventListener: nothing,
    };
    const stand: Record<(typeof names)[number], unknown> = {
      window: {
        ...listens,
        innerWidth: 1440,
        location: new URL("https://hum.test/"),
        matchMedia: () => ({ ...listens, matches: false }),
        setInterval: () => 0,
        clearInterval: nothing,
        setTimeout: () => 0,
        clearTimeout: nothing,
      },
      document: {
        ...listens,
        hidden: false,
        activeElement: null,
        documentElement: {},
        querySelector: () => null,
        querySelectorAll: () => [],
        getElementById: () => null,
      },
      HTMLElement: class {},
      requestAnimationFrame: () => 0,
      CSS: { escape: (text: string) => text },
    };
    for (const name of names)
      Object.defineProperty(globalThis, name, {
        value: stand[name],
        configurable: true,
        writable: true,
      });
  });
  afterEach(() => {
    unmountAll();
    for (const [name, was] of had)
      if (was) Object.defineProperty(globalThis, name, was);
      else Reflect.deleteProperty(globalThis, name);
  });

  const later = (name: string) => () =>
    new Promise((done) => answer.set(name, done));
  const open = async () => {
    const api = {
      list: async () => ({
        ok: true,
        value: {
          work_orders: jobs,
          sub_types: [],
          shifts: [],
          crews: [],
          people: [],
          break_in_work_order_ids: [],
        },
      }),
      detail: async (id: string) => ({
        ok: true,
        value: shownDetail(
          undefined,
          jobs.find((each) => each.id === id),
        ),
      }),
      checklist: async () => ({ ok: false, error: "offline" }),
      closeOutSetting: async () => ({ ok: false, error: "offline" }),
      holdReasons: async () => ({ ok: false, error: "offline" }),
      move: later("move"),
    };
    const props: Props = {
      session: sampleSession,
      personId: "p-1",
      api,
      assets: [],
      assetTypes: new Map(),
      places: [],
      online: true,
      layout: layoutFor(1440),
      filterRef: { current: null },
      drawer: { open: false, onOpen: nothing, onClose: nothing },
      notify: (text: string) => told.push(text),
      onRefused: nothing,
      opening: "A",
      onOpened: nothing,
      kept: {
        ref: {
          current: {
            siteId: site?.id ?? "",
            replays: 0,
            choices: {
              board: "work_orders",
              shown: "open",
              query: "",
              chosen: [],
              filters: {
                mine: false,
                statuses: [],
                notReady: false,
                unplanned: false,
                sort: null,
              },
              dense: false,
              display: { hidden: [], group: null, folded: [] },
              kind: null,
              scroll: { list: 0, queue: 0 },
            },
          },
        },
        replays: 1,
      },
      onHome: nothing,
      onOpenAsset: nothing,
      onDowntimeChanged: nothing,
    };
    const { tree, update } = mount(WorkOrdersPage as Drawn["type"], props);
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        tree();
        await land();
      }
      return tree();
    };
    await settle();
    return {
      settle,
      goTo: async (id: string) => {
        update({ ...props, opening: id });
        return settle();
      },
    };
  };
  const problems = (tree: unknown) =>
    elements(tree)
      .filter(({ props }) => props.className === "wo-note is-redline")
      .flatMap((note) => elements(note.props.children))
      .filter(({ type }) => type === "p")
      .map(({ props }) => props.children);

  it("says a refused move on the job it was asked for", async () => {
    const { settle } = await open();
    const menu = one(await settle(), "StatusPopover").props;
    assert.equal(menu.order.id, "A");
    menu.onPick(menu.options.find(({ kind }: Props) => kind !== "hold"));
    answer.get("move")?.({ ok: false, error: "offline" });
    assert.equal(problems(await settle()).length, 1);
    assert.deepEqual(told, []);
  });

  it("doesn't say it on the job that is open by then", async () => {
    const { settle, goTo } = await open();
    const menu = one(await settle(), "StatusPopover").props;
    menu.onPick(menu.options.find(({ kind }: Props) => kind !== "hold"));
    await goTo("B");
    answer.get("move")?.({ ok: false, error: "offline" });
    assert.deepEqual(problems(await settle()), []);
    assert.equal(told.length, 1, "the job that was left isn't left in silence");
    assert.match(told[0] ?? "", /WO-A/);
  });
});
