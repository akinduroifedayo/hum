import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, afterEach, before, describe, it } from "node:test";
import { type Role, sampleSession, stockTargetWords } from "@hum/session";
import { partsCopy as words } from "../src/parts-copy.ts";
import { cssRules } from "./css-rules.ts";
import {
  button,
  type Drawn,
  elements,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";

const { PartsPage } = await import("../src/parts/PartsPage.tsx");
const { PartFigures, PartRecordSkeleton, PartStorerooms } = await import(
  "../src/parts/PartStock.tsx"
);
const { MovementRow, plainQuantity, signedQuantity } = await import(
  "../src/parts/PartMovementActivity.tsx"
);

const noop = () => {};
const never = () => new Promise(noop);
const settle = () => new Promise((done) => setImmediate(done));

const page = globalThis as Record<string, unknown>;
const list = { scrollHeight: 4000, clientHeight: 700, scrollTop: 0 };
const body = { isConnected: true };
before(() => {
  page.document = { activeElement: body, body };
  page.matchMedia = () => ({ matches: false });
  page.getComputedStyle = () => ({ overflowY: "auto" });
});
afterEach(unmountAll);
after(() => {
  delete page.document;
  delete page.matchMedia;
  delete page.getComputedStyle;
});

/** What a drawn piece says, in reading order. */
function says(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return `${node}`;
  if (Array.isArray(node)) return node.map(says).join("");
  if (!node || typeof node !== "object" || !("props" in node)) return "";
  return says((node as Drawn).props.children);
}
const read = (node: unknown) => says(node).replace(/\s+/g, " ").trim();
const all = (tree: unknown, type: string) =>
  elements(tree).filter((element) => element.type === type);
const draw = (type: unknown, props: Props) =>
  mount(type as Drawn["type"], props).tree();

const counts = (
  available: number,
  on_hand: number,
  reserved: number,
  on_order: number,
) => ({ available, on_hand, reserved, on_order });
const bin = (id: string, bin_name: string, held = counts(0, 0, 0, 0)) => ({
  id,
  bin_id: id,
  bin_name,
  ...held,
});
const LONG_BIN = "HIGH-BAY-RACKING-AISLE-14-LEVEL-07-POSITION-0032";
const seal = {
  id: "part-1",
  scope: "local",
  site_id: "site",
  code: "PRT-0403",
  qr_token: "token-1",
  name: "Gearbox output shaft seal",
  description: null,
  manufacturer: "Example Seals",
  manufacturer_part_number: "ES-85120-R",
  stock_unit: "each",
  totals: counts(9, 13, 4, 12),
  storerooms: [
    {
      id: "main",
      name: "Main store",
      totals: counts(9, 12, 3, 12),
      bins: [bin("b1", "C-01-1", counts(9, 12, 3, 12)), bin("b2", LONG_BIN)],
      stock_targets: { minimum: 6, maximum: 20, version: 1 },
    },
    {
      id: "cage",
      name: "Hall cage",
      totals: counts(0, 1, 1, 0),
      bins: [bin("b3", "Cage 2", counts(0, 1, 1, 0))],
      stock_targets: { minimum: null, maximum: null, version: 1 },
    },
  ],
};
const ORDER = [
  words.metricAvailable,
  words.metricOnHand,
  words.metricReserved,
  words.metricOnOrder,
];

describe("A part's figures (#1356)", () => {
  const figures = (totals = seal.totals) =>
    draw(PartFigures, { siteName: "Dallas Plant 02", part: seal, totals });

  it("stand together in one order, each with the part's unit", () => {
    const tree = figures();
    assert.deepEqual(all(tree, "dt").map(read), ORDER);
    assert.deepEqual(all(tree, "dd").map(read), [
      "9 each",
      "13 each",
      "4 each",
      "12 each",
    ]);
  });

  it("say 0 for zero, and mark only a part with none free", () => {
    const tree = figures(counts(0, 0, 0, 0));
    assert.deepEqual(all(tree, "dd").map(read), Array(4).fill("0 each"));
    const marked = elements(tree).filter((e) => e.props["data-short"]);
    assert.deepEqual(
      marked.map((e) => read(all(e, "dt"))),
      [words.metricAvailable],
    );
    assert.ok(!elements(figures()).some((e) => e.props["data-short"]));
  });

  it("have no share bar", () => {
    for (const file of ["parts/PartsPage.tsx", "parts/PartStock.tsx"])
      assert.doesNotMatch(
        readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"),
        /parts-share|StockBar|role="img"|role="meter"/,
        file,
      );
  });
});

describe("A part's storerooms and bins (#1356)", () => {
  const rooms = (props: Props = {}) =>
    draw(PartStorerooms, { part: seal, online: true, ...props });
  const rowsOf = (tree: unknown) =>
    all(tree, "tr").map((row) =>
      elements(row)
        .filter((cell) => cell.type === "th" || cell.type === "td")
        .map(read),
    );

  it("lead every row with the bin and keep every column", () => {
    const rows = rowsOf(rooms());
    assert.deepEqual(rows[0], [words.colBin, words.colStoreroom, ...ORDER]);
    assert.deepEqual(rows[2], ["C-01-1", "Main store", "9", "12", "3", "12"]);
    assert.deepEqual(rows[3], [LONG_BIN, "Main store", "0", "0", "0", "0"]);
  });

  it("give each storeroom a heading row with its subtotal", () => {
    const headings = all(rooms(), "th").filter(
      (cell) => cell.props.scope === "rowgroup",
    );
    assert.deepEqual(headings.map(read), ["Main store", "Hall cage"]);
    assert.deepEqual(rowsOf(rooms())[1], [
      "Main store",
      "",
      "9",
      "12",
      "3",
      "12",
    ]);
  });

  it("say in words when a target was never set", () => {
    const targets = all(rooms(), "dl").map((list) => all(list, "dd").map(read));
    assert.deepEqual(targets, [
      [stockTargetWords.value(6, "each"), stockTargetWords.value(20, "each")],
      [
        stockTargetWords.value(null, "each"),
        stockTargetWords.value(null, "each"),
      ],
    ]);
    assert.notEqual(
      stockTargetWords.value(null, "each"),
      stockTargetWords.value(0, "each"),
    );
  });

  it("offer Add bin and Edit only to someone who may, and only online", () => {
    const edited: string[] = [];
    const may = {
      onAddBin: noop,
      onEditTargets: (id: string) => edited.push(id),
    };
    const tree = rooms(may);
    const edits = all(tree, "button").filter(
      (b) => read(b) === stockTargetWords.edit(),
    );
    assert.equal(edits.length, 2);
    edits[1]?.props.onClick();
    assert.deepEqual(edited, ["cage"]);
    const add = (drawn: unknown) =>
      all(drawn, "button").find((b) => read(b) === words.addBin);
    assert.equal(add(tree)?.props.disabled, false);

    assert.deepEqual(all(rooms(), "button"), []);
    const offline = rooms({ ...may, online: false });
    assert.deepEqual(all(offline, "button").map(read), [words.addBin]);
    assert.equal(add(offline)?.props.disabled, true);
  });

  it("say so when no bin holds the part", () => {
    const tree = rooms({ part: { ...seal, storerooms: [] } });
    assert.deepEqual(all(tree, "table"), []);
    assert.equal(read(all(tree, "h4")), words.noBinsTitle);
  });

  it("keep the bin in view when the figures scroll, and never cut it", () => {
    const rules = cssRules(
      readFileSync(new URL("../src/part-record.css", import.meta.url), "utf8"),
    );
    const of = (selector: string) =>
      Object.fromEntries(
        rules
          .filter((r) => !r.within.length && r.selectors.includes(selector))
          .flatMap((r) => r.declarations),
      );
    const kept = of(".part-record .part-bins tr > th:first-child");
    assert.equal(kept.position, "sticky");
    assert.equal(kept["inset-inline-start"], "0");
    const label = of(".part-record .part-bins :is(th, td) > span");
    assert.equal(label["overflow-wrap"], "anywhere");
    assert.equal(label["white-space"], "normal");
    assert.equal(label.overflow, undefined);
    assert.equal(label["text-overflow"], undefined);
  });
});

describe("Stock movements (#1356)", () => {
  const issue = {
    id: "m1",
    kind: "issue",
    place: "Main store",
    binId: "b1",
    bin: "C-01-1",
    madeAt: "2026-12-20T15:00:00Z",
    postedAt: "2026-12-20T15:00:00Z",
    quantity: "2.000",
    amount: null,
    currency: null,
    originalIssue: null,
    workOrderId: "order-1",
    workOrderCode: "WO-0038",
    assetId: null,
    assetName: null,
    sourceRef: null,
    countedInId: null,
    pending: false,
  };
  const row = (change: Props = {}) =>
    draw(MovementRow, {
      row: { ...issue, ...change },
      zone: "America/Chicago",
      unit: "each",
      onOpenWorkOrder: noop,
    });
  const quantity = (tree: unknown) =>
    read(
      elements(tree).filter(
        (e) => e.props.className === "part-movement-quantity",
      ),
    );

  it("carry the sign of what left or came in, with the unit", () => {
    assert.equal(quantity(row()), "−2 each");
    assert.equal(quantity(row({ kind: "return" })), "+2 each");
    assert.equal(quantity(row({ kind: "receipt" })), "+2 each");
  });

  it("keep the exact quantity: only spare zeros go", () => {
    assert.equal(plainQuantity("4.000"), "4");
    assert.equal(plainQuantity("4.250"), "4.25");
    assert.equal(plainQuantity("400"), "400");
    assert.equal(plainQuantity("1234567.125"), "1234567.125");
    const signed = (quantity: string, kind = "receipt") =>
      signedQuantity({ quantity, kind } as Parameters<
        typeof signedQuantity
      >[0]);
    assert.equal(signed("0.000"), "0");
    assert.equal(signed("-3.000"), "−3");
  });

  it("open the work order they belong to, outside the folded details", () => {
    const opened: unknown[] = [];
    const tree = draw(MovementRow, {
      row: issue,
      zone: "America/Chicago",
      unit: "each",
      onOpenWorkOrder: (id: string) => opened.push(id),
    });
    const link = all(tree, "button").find((b) => read(b) === "WO-0038");
    assert.ok(link);
    assert.ok(
      all(tree, "details").every((fold) => !elements(fold).includes(link)),
    );
    link.props.onClick({ currentTarget: null });
    assert.deepEqual(opened, ["order-1"]);
  });
});

describe("The part record on the Parts page (#1356)", () => {
  const site = sampleSession.sites.find(
    (each) => each.code === sampleSession.currentSiteCode,
  );
  const as = (role: Role) => ({
    ...sampleSession,
    rolesAt: { [sampleSession.currentSiteCode]: [role] },
  });
  const inList =
    (...parts: unknown[]) =>
    async () => ({ ok: true, value: { parts } });
  /** The page with one part opened from its row, or by a link before the list
   * has answered. */
  async function open(
    detail: (site: string, id: string) => Promise<unknown>,
    {
      session = sampleSession,
      link = false,
      listed = link ? never : inList(seal),
      nodeOf,
    }: Props = {},
  ) {
    const mounted = mount(
      PartsPage as Drawn["type"],
      {
        siteId: site?.id,
        siteName: site?.name,
        session,
        initialPartId: link ? seal.id : null,
        api: {
          listParts: listed,
          detail,
          listStorerooms: never,
        },
        online: true,
        notify: noop,
        onSignedOut: noop,
      },
      nodeOf,
    );
    mounted.tree();
    await settle();
    if (!link)
      elements(mounted.tree())
        .find((e) => e.props.title === seal.name)
        ?.props.onClick({
          currentTarget: { parentElement: list, focus: noop },
        });
    mounted.tree();
    await settle();
    return mounted;
  }
  const loaded = async () => ({ ok: true, value: { part: seal } });
  const failed = (error: string) => async () => ({
    ok: false,
    error: { error },
  });
  const alert = (tree: unknown) =>
    elements(tree).find((e) => e.props.className === "part-missing");
  const named = (tree: unknown, name: string) =>
    elements(tree).filter((element) => nameOf(element) === name);

  it("is the page's one main area", async () => {
    const tree = (await open(loaded)).tree();
    assert.equal(one(tree, "main").props["data-testid"], "parts-page");
  });

  it("tells an empty catalogue from one the person may not read", async () => {
    const empty = inList();
    const said = async (props: Props) =>
      all((await open(loaded, props)).tree(), "h2").map(read);
    assert.deepEqual(await said({ listed: empty }), [
      words.emptyCatalogueTitle,
    ]);
    const kept = [words.listRefusedTitle];
    assert.deepEqual(await said({ session: as("Requester") }), kept);
    for (const refusal of ["role_refused", "not_found"])
      assert.deepEqual(await said({ listed: failed(refusal) }), kept, refusal);
  });

  it("lists exact free stock with its unit, and what is on hand", async () => {
    const tree = (await open(loaded)).tree();
    const row = all(tree, "button").find((b) => b.props.title === seal.name);
    const said = (className: string) =>
      elements(row)
        .filter((e) => e.props.className === className)
        .map((e) => [read(e), e.props["aria-hidden"]]);
    const held = words.onHandShort(13);
    assert.deepEqual(said("parts-result-avail"), [["9 each", "true"]]);
    assert.deepEqual(said("parts-result-held"), [[held, "true"]]);
    assert.deepEqual(said("sr-only"), [
      [`${words.availableShort(9, "each")}, ${held}`, undefined],
    ]);
  });

  it("says one thing when the part fails, and reads it again on request", async () => {
    let answer: () => Promise<unknown> = failed("internal");
    let reads = 0;
    const mounted = await open(
      () => {
        reads++;
        return answer();
      },
      { link: true },
    );
    const said = alert(mounted.tree());
    assert.equal(said?.props.role, "alert");
    assert.equal(read(all(said, "h2")), words.recordFailedTitle);
    const before = reads;
    answer = loaded;
    button(said, words.tryAgain).props.onClick();
    mounted.tree();
    await settle();
    assert.equal(reads, before + 1);
    assert.equal(alert(mounted.tree()), undefined);
    assert.equal(named(mounted.tree(), "PartFigures").length, 1);
  });

  it("says that it reads again, and keeps the button until it has", async () => {
    let answer: () => Promise<unknown> = failed("internal");
    let reads = 0;
    const focused: string[] = [];
    const mounted = await open(
      () => {
        reads++;
        return answer();
      },
      {
        link: true,
        nodeOf: (element: Drawn) => ({
          isConnected: true,
          scrollIntoView: noop,
          focus: () => focused.push(read(element)),
        }),
      },
    );
    const said = () => read(all(alert(mounted.tree()), "p"));
    const again = () => button(alert(mounted.tree()), words.tryAgain);
    let done: (result: unknown) => void = noop;
    const waiting = () => new Promise((settled) => (done = settled));

    answer = waiting;
    again().props.onClick();
    mounted.tree();
    assert.equal(said(), words.recordLoading);
    assert.equal(again().props["aria-busy"], true);
    const asked = reads;
    again().props.onClick();
    mounted.tree();
    assert.equal(reads, asked, "one reading at a time");
    done(await failed("internal")());
    await settle();
    assert.equal(said(), words.loadFailedBody, "and it says it failed again");
    assert.equal(again().props["aria-busy"], undefined);
    assert.deepEqual(focused, []);

    again().props.onClick();
    mounted.tree();
    done(await loaded());
    await settle();
    mounted.tree();
    assert.equal(alert(mounted.tree()), undefined);
    assert.deepEqual(focused, [seal.name], "the button has gone");
  });

  it("goes on to the words that say no when the part is refused after all", async () => {
    for (const refusal of ["not_found", "role_refused"]) {
      let answer = failed("internal");
      const focused: string[] = [];
      const mounted = await open(() => answer(), {
        link: true,
        nodeOf: (element: Drawn) => ({
          isConnected: true,
          scrollIntoView: noop,
          focus: () => focused.push(read(element)),
        }),
      });
      const said = alert(mounted.tree());
      answer = failed(refusal);
      button(said, words.tryAgain).props.onClick();
      mounted.tree();
      await settle();
      mounted.tree();
      assert.deepEqual(all(alert(mounted.tree()), "button"), [], refusal);
      assert.deepEqual(focused, [words.recordRefusedTitle], refusal);
    }
  });

  it("never shows another part in place of the linked one", async () => {
    const other = { ...seal, id: "part-2", name: "Drive belt" };
    const opened = (tree: unknown) => all(tree, "h2").map(read);
    for (const [error, title] of [
      ["not_found", words.recordRefusedTitle],
      ["role_refused", words.recordRefusedTitle],
      ["internal", words.recordFailedTitle],
    ] as const)
      for (const first of ["part", "list"]) {
        let answer: (result: unknown) => void = noop;
        const later = () => new Promise((settled) => (answer = settled));
        const isPart = first === "part";
        const page = await open(isPart ? failed(error) : later, {
          link: true,
          listed: isPart ? later : inList(other),
        });
        if (!isPart) one(page.tree(), "PartRecordSkeleton");
        answer(await (isPart ? inList(other) : failed(error))());
        await settle();
        page.tree();
        await settle();
        const tree = page.tree();
        assert.deepEqual(opened(tree), [title], `${error}, ${first} first`);
        assert.ok(
          all(tree, "button").some((b) => b.props.title === other.name),
        );
      }
  });

  it("says who can help when the part is not theirs to read", async () => {
    for (const refusal of ["not_found", "role_refused"]) {
      const said = alert((await open(failed(refusal), { link: true })).tree());
      assert.equal(read(all(said, "h2")), words.recordRefusedTitle);
      assert.equal(read(all(said, "p")), words.recordRefusedBody);
      assert.deepEqual(all(said, "button"), [], "asking again cannot help");
    }
  });

  it("says that it is loading, with a way back to the list", async () => {
    const tree = (await open(never, { link: true })).tree();
    one(tree, "PartRecordSkeleton");
    button(tree, words.backToList);
    const [status, spoken] = elements(draw(PartRecordSkeleton, {}));
    assert.equal(status?.props.role, "status");
    assert.equal(read(spoken), words.recordLoading);
  });

  it("names its tabs' one panel after the open tab", async () => {
    const mounted = await open(loaded);
    const tabs = () =>
      elements(mounted.tree()).filter((e) => e.props.role === "tab");
    const panel = () =>
      elements(mounted.tree()).find((e) => e.props.role === "tabpanel");
    for (const at of [0, 1]) {
      tabs()[at]?.props.onClick();
      const [open, shut] = at ? tabs().reverse() : tabs();
      assert.equal(open?.props["aria-selected"], true);
      assert.equal(open?.props["aria-controls"], panel()?.props.id);
      assert.equal(panel()?.props["aria-labelledby"], open?.props.id);
      assert.equal(shut?.props["aria-controls"], undefined);
      assert.equal(shut?.props.tabIndex, -1);
    }
    assert.equal(named(mounted.tree(), "PartMovementActivity").length, 1);
    assert.equal(named(mounted.tree(), "PartFigures").length, 0);
  });

  it("offers stock changes by the same permissions as before", async () => {
    const offered = async (role: Role) => {
      const rooms = one(
        (await open(loaded, { session: as(role) })).tree(),
        "PartStorerooms",
      ).props;
      return [!!rooms.onAddBin, !!rooms.suggestionFor];
    };
    assert.deepEqual(await offered("Manager"), [true, true]);
    assert.deepEqual(await offered("Storekeeper"), [true, false]);
    assert.deepEqual(await offered("Viewer"), [false, false]);
  });
});
