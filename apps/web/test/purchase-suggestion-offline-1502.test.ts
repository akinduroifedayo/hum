import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { purchaseCopy } from "@hum/session";
import {
  type Drawn,
  elements,
  type Mounted,
  mount,
  nameOf,
  type Props,
  unmountAll,
} from "./drive-component.ts";

const { LivePurchases } = await import("../src/LivePurchases.tsx");

/**
 * A rule's purchase suggestion while the connection drops and returns (#1502).
 * The page and its form run together here, as the page decides whether the
 * form, with what was typed in it, stays.
 */

const SITE = "a0000000-0000-4000-8000-000000000001";
const RUN = "b0000000-0000-4000-8000-000000000001";
const REQUEST = "b0000000-0000-4000-8000-000000000002";
const PART = "f0000000-0000-4000-8000-000000000001";
const BIN = "d0000000-0000-4000-8000-000000000001";
const OFFER = "c0000000-0000-4000-8000-000000000001";
const root = `/api/sites/${SITE}/purchase-requests`;
const suggestionPath = `/api/sites/${SITE}/purchase-suggestions/${RUN}`;
const alertPath = `/api/sites/${SITE}/stock-alerts/${RUN}`;

const suggestion = {
  id: RUN,
  site_id: SITE,
  part_id: PART,
  units: 7,
  suggested_by: { rule: "Seal kits", author: "Priya Sample" },
  request_id: null as string | null,
};
const terms = {
  vendor_id: OFFER,
  part_vendor_id: OFFER,
  stock_units: 10,
  packs: 2,
  pack_size: 5,
  pack_price: "50.00",
  total_cost: "100.00",
  whole_pack_only: true,
  currency: "USD",
  lead_time_days: 2,
  expected_date: "2026-12-26",
};
const request = {
  id: REQUEST,
  code: "PR-0012",
  site_id: SITE,
  version: 1,
  status: "pending",
  terms,
  part_id: PART,
  part_bin_id: BIN,
  part_name: "Shaft seal",
  part_unit: "each",
  bin_name: "A1",
  vendor_name: "Example Seal Trade",
  jobs: [],
  allocation_remaining: 10,
  available_actions: ["edit"],
  order: null,
};
const vendor = {
  id: OFFER,
  site_id: SITE,
  part_id: PART,
  vendor_id: OFFER,
  vendor_name: "Example Seal Trade",
  vendor_scope: "local",
  vendor_site_id: SITE,
  vendor_part_number: null,
  pack_unit: null,
  expected_arrival_date: "2026-12-26",
  is_preferred: true,
  pack_size: 5,
  whole_pack_only: true,
  last_price: "50.00",
  unit_price: "10.00",
  unit_price_exact: true,
  currency: "USD",
  lead_time_days: 2,
};
const bin = {
  id: BIN,
  bin_name: "A1",
  storeroom_name: "Main store",
  available: 3,
  on_hand: 3,
  on_order: 0,
};
const part = {
  id: PART,
  code: "P-7",
  name: "Shaft seal",
  stock_unit: "each",
  storerooms: [{ id: "room", name: "Main store", bins: [bin] }],
};

type Answer = Response | Promise<Response>;
/** Each request saved or asked for, never a preview, which saves nothing. */
let posts: { path: string; body: Record<string, unknown> }[] = [];
let reads: string[] = [];
let previews = 0;
let connected = true;
let answers: {
  suggestion: () => Answer;
  preview: () => Answer;
  save: () => Answer;
};
/** Hum's price for what is entered, as a preview answers it. */
const priced = (total_cost: string) =>
  Response.json({
    currency: "USD",
    terms: { ...terms, total_cost },
    demand: null,
    projection: null,
  });

const before = {
  document: globalThis.document,
  matchMedia: globalThis.matchMedia,
  fetch: globalThis.fetch,
};
beforeEach(() => {
  posts = [];
  reads = [];
  previews = 0;
  connected = true;
  answers = {
    suggestion: () => Response.json({ suggestion }),
    preview: () => priced("100.00"),
    save: () => Response.json({ request }),
  };
  Object.assign(globalThis, {
    document: {
      addEventListener() {},
      removeEventListener() {},
      querySelectorAll: () => [],
      visibilityState: "visible",
      activeElement: null,
      body: null,
    },
    matchMedia: () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }),
    fetch: async (
      input: unknown,
      init?: { method?: string; body?: string },
    ) => {
      const { pathname } = new URL(String(input), "http://hum.test");
      if (!connected) throw new TypeError("Failed to fetch");
      if (pathname === suggestionPath || pathname === alertPath) {
        reads.push(pathname);
        return answers.suggestion();
      }
      if (pathname.endsWith("/vendors"))
        return Response.json({
          order_date: "2026-12-24",
          vendors: [vendor],
          can_manage: false,
        });
      if (pathname.endsWith("/preview")) {
        previews += 1;
        return answers.preview();
      }
      if ((init?.method ?? "GET") === "GET")
        return Response.json({ requests: [request], next: null });
      posts.push({ path: pathname, body: JSON.parse(String(init?.body)) });
      return answers.save();
    },
  });
});
afterEach(() => {
  unmountAll();
  Object.assign(globalThis, before);
});

const words = (value: unknown): string =>
  Array.isArray(value)
    ? value.map(words).join("")
    : value && typeof value === "object" && "props" in value
      ? words((value as Drawn).props.children)
      : typeof value === "string" || typeof value === "number"
        ? String(value)
        : "";

async function open(over: Props = {}) {
  const opened: string[] = [];
  let returned = 0;
  let now: Props = {
    site: { id: SITE, name: "North plant", currency: "USD", time_zone: "UTC" },
    online: true,
    viewer: {},
    prepare: true,
    parts: { listParts: async () => ({ ok: true, value: { parts: [part] } }) },
    stockAlert: RUN,
    fromRule: true,
    onOpenRequest: (id: string) => opened.push(id),
    onReturnToInbox: () => {
      returned += 1;
    },
    ...over,
  };
  const page = mount(LivePurchases as Drawn["type"], now);
  /** The form the page draws, kept while its key stays and it is still drawn. */
  let form: { key: unknown; page: Mounted } | undefined;
  const event = { preventDefault() {} };
  const draw = () => {
    const drawn = elements(page.tree()).find(
      (element) => nameOf(element) === "LivePurchaseDraft",
    );
    if (!drawn) {
      form = undefined;
      return undefined;
    }
    const key = (drawn as unknown as { key: unknown }).key;
    if (form && form.key === key) form.page.update(drawn.props);
    else
      form = {
        key,
        page: mount(drawn.type, drawn.props, ({ type, props }) =>
          type === "form"
            ? { requestSubmit: () => props.onSubmit(event) }
            : null,
        ),
      };
    return form.page.tree();
  };
  const settle = async () => {
    for (let i = 0; i < 12; i++) {
      draw();
      await new Promise((done) => setImmediate(done));
    }
  };
  await settle();
  const inForm = (match: (element: Drawn) => boolean) => {
    const found = elements(draw()).find(match);
    assert.ok(found, "nothing in the form matches");
    return found;
  };
  const units = () =>
    inForm((e) => e.type === "input" && e.props.inputMode === "numeric");
  const offers = () => inForm((e) => nameOf(e) === "RadioGroup");
  const place = () => inForm((e) => nameOf(e) === "Select");
  return {
    settle,
    opened,
    returned: () => returned,
    shown: () => draw() !== undefined,
    /** What is entered: how many, from which vendor, into which bin. */
    entered: () => [
      units().props.value,
      offers().props.value,
      place().props.value,
    ],
    vendor: () => offers().props.value,
    pick: (id: string) => offers().props.onChange(id),
    async fill() {
      units().props.onChange({ target: { value: "10" } });
      offers().props.onChange(OFFER);
      place().props.onChange({ target: { value: BIN } });
      await settle();
    },
    choosePart: (id: string) =>
      inForm((e) => nameOf(e) === "RecordPicker").props.onChange(id),
    async press(text: string) {
      const found = elements(page.tree()).find(
        (e) => e.type === "button" && words(e.props.children).trim() === text,
      );
      assert.ok(found, `no ${text} button`);
      found.props.onClick({ currentTarget: {} });
      await settle();
    },
    async change(next: Props) {
      now = { ...now, ...next };
      page.update(now);
      await settle();
    },
    async drop() {
      connected = false;
      await this.change({ online: false });
    },
    async reconnect() {
      connected = true;
      await this.change({ online: true });
    },
    submit: () =>
      inForm((e) => e.type === "button" && e.props.type === "submit").props,
    async send() {
      void inForm((e) => e.type === "form").props.onSubmit(event);
      await settle();
    },
    /** The total the foot shows, beside Submit. */
    total: () =>
      words(
        elements(
          inForm((e) => e.type === "p" && e.props["aria-live"] === "polite"),
        ).find((e) => e.type === "strong"),
      ),
    async units(value: string) {
      units().props.onChange({ target: { value } });
      await settle();
    },
    again: () => inForm((e) => nameOf(e) === "TryAgain").props,
    problems: () =>
      elements(draw())
        .filter((e) => e.props.role === "alert")
        .map((e) => words(elements(e).find((p) => p.type === "p"))),
    says: (text: string) =>
      [...elements(page.tree()), ...elements(draw())].some(
        (e) => words(e.props.children) === text,
      ),
  };
}
const FILLED = ["10", OFFER, BIN];

describe("a rule's suggestion when the connection drops (#1502)", () => {
  it("keeps the units, vendor and bin entered, twice over, and sends nothing", async () => {
    const page = await open();
    assert.deepEqual(page.entered(), ["7", null, ""]);
    await page.fill();
    assert.equal(page.submit().disabled, false);
    for (const time of ["first", "second"]) {
      await page.drop();
      assert.ok(page.shown(), `${time} drop closed the form`);
      assert.deepEqual(page.entered(), FILLED, `${time} drop`);
      assert.equal(page.submit().disabled, true, "nothing is sent offline");
      await page.send();
      await page.reconnect();
      assert.deepEqual(page.entered(), FILLED, `${time} reconnect`);
      assert.equal(page.submit().disabled, false);
    }
    assert.equal(reads.length, 3, "each reconnect reads the suggestion again");
    assert.equal(posts.length, 0);
    await page.send();
    assert.deepEqual(
      posts.map(({ path, body }) => [
        path,
        body.operation_id,
        body.units,
        body.part_vendor_id,
        body.part_bin_id,
      ]),
      [[root, RUN, 10, OFFER, BIN]],
    );
    assert.equal(page.returned(), 1);
  });

  it("keeps what is entered while offline too", async () => {
    const page = await open();
    await page.drop();
    await page.fill();
    await page.reconnect();
    assert.deepEqual(page.entered(), FILLED);
    assert.deepEqual(posts, []);
  });

  it("waits for Hum's answer about the suggestion before it can be sent", async () => {
    const page = await open();
    await page.fill();
    await page.drop();
    let answer = (_: Response) => {};
    answers.suggestion = () =>
      new Promise<Response>((done) => {
        answer = done;
      });
    await page.reconnect();
    assert.deepEqual(page.entered(), FILLED);
    assert.equal(page.submit().disabled, true);
    await page.send();
    assert.deepEqual(posts, []);
    answer(Response.json({ suggestion }));
    await page.settle();
    assert.equal(page.submit().disabled, false);
  });

  it("keeps the form when that read fails, and Try again reads it again", async () => {
    const page = await open();
    await page.fill();
    await page.drop();
    answers.suggestion = () => Response.json({}, { status: 503 });
    await page.reconnect();
    assert.deepEqual(page.entered(), FILLED);
    assert.equal(page.submit().disabled, true);
    assert.equal(page.problems().length, 1);
    answers.suggestion = () => Response.json({ suggestion });
    page.again().onClick();
    await page.settle();
    assert.deepEqual(page.entered(), FILLED);
    assert.deepEqual(page.problems(), []);
    assert.equal(page.submit().disabled, false);
    assert.deepEqual(posts, []);
  });

  it("opens the request when someone submitted it meanwhile", async () => {
    const page = await open();
    await page.fill();
    await page.drop();
    answers.suggestion = () =>
      Response.json({ suggestion: { ...suggestion, request_id: REQUEST } });
    await page.reconnect();
    assert.deepEqual(page.opened, [REQUEST]);
    assert.equal(page.submit().disabled, true, "until the request opens");
    assert.deepEqual(posts, []);
  });

  it("takes the form and what was typed away once Hum refuses the person", async () => {
    for (const status of [401, 403, 404]) {
      answers.suggestion = () => Response.json({ suggestion });
      const page = await open();
      await page.fill();
      await page.drop();
      answers.suggestion = () => Response.json({}, { status });
      await page.reconnect();
      assert.equal(page.shown(), false, String(status));
      assert.ok(page.says(purchaseCopy.denied), String(status));
    }
    assert.deepEqual(posts, []);
  });

  it("takes them away at once when the role is lost, and starts over if it returns", async () => {
    const page = await open();
    await page.fill();
    await page.drop();
    await page.change({ prepare: false });
    assert.equal(page.shown(), false);
    await page.change({ prepare: true });
    await page.reconnect();
    assert.deepEqual(page.entered(), ["7", null, ""]);
    assert.deepEqual(posts, []);
  });

  it("drops an answer that was still on its way when the connection dropped", async () => {
    const page = await open();
    await page.fill();
    await page.drop();
    const late: ((reply: Response) => void)[] = [];
    answers.suggestion = () =>
      new Promise<Response>((done) => {
        late.push(done);
      });
    await page.reconnect();
    await page.drop();
    late[0]?.(
      Response.json({ suggestion: { ...suggestion, request_id: REQUEST } }),
    );
    await page.settle();
    assert.deepEqual(page.opened, []);
    assert.deepEqual(page.entered(), FILLED);
    answers.suggestion = () => Response.json({ suggestion });
    await page.reconnect();
    assert.deepEqual(page.entered(), FILLED);
  });

  it("never sends again by itself after a lost answer, and finds what was saved", async () => {
    const page = await open();
    await page.fill();
    let lose = (_: Error) => {};
    answers.save = () =>
      new Promise<Response>((_, fail) => {
        lose = fail;
      });
    await page.send();
    assert.equal(posts.length, 1);
    await page.drop();
    lose(new TypeError("Failed to fetch"));
    await page.settle();
    assert.deepEqual(page.entered(), FILLED);
    assert.equal(page.again().disabled, true, "offline it can only fail");
    // Hum had saved it, so the suggestion now names that request.
    answers.suggestion = () =>
      Response.json({ suggestion: { ...suggestion, request_id: REQUEST } });
    await page.reconnect();
    assert.deepEqual(page.opened, [REQUEST]);
    assert.equal(posts.length, 1);
  });

  it("sends once more, as the same request, only when asked after a lost answer", async () => {
    const page = await open();
    await page.fill();
    answers.save = () => {
      throw new TypeError("Failed to fetch");
    };
    await page.send();
    await page.drop();
    await page.reconnect();
    assert.equal(posts.length, 1);
    answers.save = () => Response.json({ request });
    page.again().onClick();
    await page.settle();
    assert.equal(posts.length, 2);
    assert.deepEqual(posts[1], posts[0]);
    assert.equal(page.returned(), 1);
  });
});

describe("the price when the connection returns (#1502)", () => {
  /** Filled in at 100.00, then the vendor's price rose while offline. */
  async function dropped() {
    const page = await open();
    await page.fill();
    assert.equal(page.total(), "100.00 USD");
    assert.equal(page.submit().disabled, false);
    await page.drop();
    return page;
  }
  /** Each preview waits here until a test answers it. */
  function held() {
    const waiting: ((reply: Response) => void)[] = [];
    answers.preview = () => new Promise<Response>((done) => waiting.push(done));
    return waiting;
  }
  const noneSent = async (page: Awaited<ReturnType<typeof open>>) => {
    assert.equal(page.submit().disabled, true);
    assert.notEqual(page.total(), "100.00 USD", "the old price is gone");
    await page.send();
    assert.deepEqual(posts, []);
    assert.deepEqual(page.entered(), FILLED);
  };

  it("waits for a slow new price, then sends once at that price", async () => {
    const page = await dropped();
    const waiting = held();
    await page.reconnect();
    await noneSent(page);
    waiting.at(-1)?.(priced("150.00"));
    await page.settle();
    assert.equal(page.total(), "150.00 USD");
    assert.deepEqual(page.entered(), FILLED);
    assert.equal(page.submit().disabled, false);
    await page.send();
    assert.deepEqual(
      posts.map(({ body }) => [body.operation_id, body.units]),
      [[RUN, 10]],
    );
  });

  it("can't be sent when the new price fails, until Try again brings it", async () => {
    const page = await dropped();
    answers.preview = () => Response.json({}, { status: 503 });
    await page.reconnect();
    await noneSent(page);
    assert.equal(page.problems().length, 1);
    page.again().onClick();
    await page.settle();
    await noneSent(page);
    answers.preview = () => priced("150.00");
    page.again().onClick();
    await page.settle();
    assert.deepEqual(page.problems(), []);
    assert.equal(page.total(), "150.00 USD");
    assert.equal(page.submit().disabled, false);
    assert.deepEqual(page.entered(), FILLED);
    assert.deepEqual(posts, []);
  });

  it("ignores a price from before a second drop, whenever it comes", async () => {
    const page = await dropped();
    const waiting = held();
    await page.reconnect();
    const first = waiting.at(-1);
    await page.drop();
    await page.reconnect();
    const second = waiting.at(-1);
    assert.notEqual(first, second);
    first?.(priced("120.00"));
    await page.settle();
    await noneSent(page);
    assert.notEqual(page.total(), "120.00 USD");
    second?.(priced("150.00"));
    await page.settle();
    assert.equal(page.total(), "150.00 USD");
    assert.equal(page.submit().disabled, false);
    assert.deepEqual(posts, []);
  });

  it("asks again for units entered before, after others were priced", async () => {
    const page = await open();
    await page.fill();
    const waiting = held();
    await page.units("20");
    const other = waiting.at(-1);
    await page.units("10");
    await noneSent(page);
    other?.(priced("300.00"));
    await page.settle();
    await noneSent(page);
    waiting.at(-1)?.(priced("150.00"));
    await page.settle();
    assert.equal(page.total(), "150.00 USD");
    assert.equal(page.submit().disabled, false);
  });

  it("asks for one price each time the connection returns", async () => {
    const page = await dropped();
    const asked = previews;
    await page.reconnect();
    assert.equal(previews, asked + 1);
  });
});

describe("a stock alert when the connection drops (#1121)", () => {
  const alert = {
    part_id: PART,
    storeroom_id: "room",
    part_bin_id: BIN,
    minimum: 4,
    maximum: 12,
    available: 2,
    onOrder: 0,
    matchingPending: 0,
    jobShortages: 0,
    moreToRequest: 10,
    jobs: [],
  };

  it("keeps the vendor chosen, as it opens the same form", async () => {
    answers.suggestion = () => Response.json({ suggestion: alert });
    const page = await open({ fromRule: undefined });
    page.pick(OFFER);
    await page.drop();
    assert.equal(page.vendor(), OFFER);
    assert.equal(page.submit().disabled, true);
    await page.reconnect();
    assert.equal(page.vendor(), OFFER);
    assert.equal(reads.length, 2);
    assert.deepEqual(posts, []);
  });
});

describe("the ordinary new request when the connection drops", () => {
  it("still closes, unsent, and reads no suggestion", async () => {
    const page = await open({ stockAlert: undefined, fromRule: undefined });
    await page.press("New request");
    assert.ok(page.shown());
    await page.drop();
    assert.equal(page.shown(), false);
    await page.reconnect();
    assert.equal(page.shown(), false);
    assert.deepEqual([reads, posts], [[], []]);
  });

  it("can be sent without waiting for a suggestion", async () => {
    const page = await open({ stockAlert: undefined, fromRule: undefined });
    await page.press("New request");
    page.choosePart(PART);
    await page.settle();
    await page.fill();
    assert.equal(page.submit().disabled, false);
    await page.send();
    assert.equal(posts.length, 1);
    assert.notEqual(posts[0]?.body.operation_id, RUN);
  });
});
