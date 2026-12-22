import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import {
  createShortageBoard,
  MONITOR_EXPIRES_MS,
  MONITOR_REFRESH_MS,
  MONITOR_STALE_MS,
  type MonitorRead,
  openingBacklogView,
  parseShortageReading,
  type Role,
  type Session,
  type Shortage,
  type ShortageAccess,
  type ShortageBoard,
  type ShortageDelivery,
  type ShortageJob,
  type ShortagePlace,
  sampleSession,
  shortageReturnRow,
  shortageRowKeys,
  shortageView,
} from "../src/index.ts";

const AT = "2026-12-22T15:00:00.000Z";
const TODAY = "2026-12-22";
const SITE = "site-1";
const PLACE: ShortagePlace = {
  row: "kit:job-1",
  expanded: ["shortage:seal:main"],
  offset: 320,
};
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

const job = (
  id: string,
  scheduled_day: string | null = TODAY,
): ShortageJob => ({
  id,
  code: `WO-${id}`,
  title: `Example ${id}`,
  status: "scheduled",
  scheduled_day,
  units: 2,
});

const shortage = (id: string, given: Partial<Shortage> = {}): Shortage => ({
  kind: "stockout",
  part: { id, code: `P-${id}`, name: `Example ${id}`, stock_unit: "each" },
  storeroom: { id: "main", name: "Main store" },
  bins: ["A1"],
  on_hand: 0,
  available: 0,
  on_order: 4,
  minimum: 5,
  jobs: [],
  ...given,
});

const delivery = (
  id: string,
  expected_date: string | null,
  line: Partial<ShortageDelivery["lines"][number]> = {},
): ShortageDelivery => ({
  id,
  kind: "order",
  code: `PO-${id}`,
  vendor: "Example Supply",
  lines: [
    { part_id: "seal", storeroom_id: "main", due: 4, expected_date, ...line },
  ],
});

const board = (given: Partial<ShortageBoard> = {}): ShortageBoard => ({
  today: TODAY,
  shortages: [shortage("seal", { jobs: [job("job-1"), job("job-2", null)] })],
  kits: [
    {
      work_order_id: "job-1",
      code: "WO-job-1",
      title: "Example job-1",
      status: "scheduled",
      scheduled_day: TODAY,
      lines: 2,
      short: 1,
    },
  ],
  deliveries: [delivery("order-1", TODAY)],
  ...given,
});

const firstRow = (given: Partial<ShortageBoard>) =>
  shortageView(board(given)).stockouts[0];

it("tells a known, an unknown, no and a withheld next delivery apart", () => {
  const cases: [ShortageDelivery[] | null, unknown][] = [
    [
      [delivery("later", "2027-01-09"), delivery("sooner", "2027-01-04")],
      { state: "expected", on: "2027-01-04" },
    ],
    [
      [delivery("undated", null), delivery("dated", "2027-01-04")],
      { state: "expected", on: "2027-01-04" },
    ],
    [[delivery("undated", null)], { state: "unknown" }],
    [[], { state: "none" }],
    [null, { state: "withheld" }],
  ];
  for (const [deliveries, expected] of cases)
    assert.deepEqual(firstRow({ deliveries })?.delivery, expected);
});

it("matches a delivery to its own part and storeroom, never a direct purchase", () => {
  const deliveries = [
    delivery("other-part", TODAY, { part_id: "belt" }),
    delivery("other-room", TODAY, { storeroom_id: "annex" }),
    delivery("direct", TODAY, { storeroom_id: null }),
  ];
  assert.deepEqual(firstRow({ deliveries })?.delivery, { state: "none" });
  const unplaced = [shortage("seal", { storeroom: null })];
  assert.deepEqual(
    firstRow({ shortages: unplaced, deliveries })?.orders?.map(({ id }) => id),
    ["other-room"],
  );
});

it("counts each affected job once, and puts parts today's work needs first", () => {
  const view = shortageView(
    board({
      shortages: [
        shortage("belt", { jobs: [job("job-3", "2026-12-29")] }),
        shortage("seal", { jobs: [job("job-1"), job("job-3", "2026-12-29")] }),
        shortage("gasket", { kind: "low_stock", on_hand: 3 }),
        shortage("valve", { kind: "job_short", jobs: [job("job-1")] }),
      ],
    }),
  );
  assert.equal(view.affected_jobs, 2);
  assert.deepEqual(
    view.stockouts.map((row) => [row.part.id, row.jobs.length, row.jobs_today]),
    [
      ["seal", 2, 1],
      ["belt", 1, 0],
    ],
  );
  assert.deepEqual(
    [view.low_stock, view.job_short].map((rows) => rows.map((r) => r.part.id)),
    [["gasket"], ["valve"]],
  );
});

it("lists what is due by today and what has no date, one row for each order", () => {
  const combined: ShortageDelivery = {
    ...delivery("combined", "2026-12-20"),
    kind: "allocation",
    lines: [
      { part_id: "seal", storeroom_id: "main", due: 4, expected_date: null },
      { part_id: "belt", storeroom_id: "main", due: 6, expected_date: TODAY },
    ],
  };
  const { receipts } = shortageView(
    board({
      deliveries: [
        delivery("undated", null),
        delivery("tomorrow", "2026-12-23"),
        combined,
      ],
    }),
  );
  assert.deepEqual(
    receipts?.due.map(({ id, due, expected_date }) => [id, due, expected_date]),
    [["combined", 10, TODAY]],
  );
  assert.deepEqual(
    receipts?.undated.map(({ id }) => id),
    ["undated"],
  );
});

it("is empty only when everything was read and nothing is there", () => {
  const nothing = { shortages: [], kits: [], deliveries: [] };
  assert.equal(shortageView(board(nothing)).empty, true);
  assert.equal(
    shortageView(board({ ...nothing, deliveries: null })).empty,
    false,
  );
  assert.equal(shortageView(board()).empty, false);
});

it("reads only an answer for the site it asked about", () => {
  const body = {
    site_id: SITE,
    as_of: AT,
    filters: openingBacklogView.filters,
    data: board(),
  };
  assert.deepEqual(parseShortageReading(body, SITE), body);
  assert.throws(() => parseShortageReading(body, "site-2"));
  for (const data of [
    { ...board(), today: null },
    { ...board(), shortages: [{ ...shortage("seal"), kind: "missing" }] },
    { ...board(), shortages: [{ ...shortage("seal"), on_hand: "4" }] },
    { ...board(), deliveries: undefined },
  ])
    assert.throws(() => parseShortageReading({ ...body, data }, SITE));
});

const holding = (...held: Role[]): Session => ({
  ...sampleSession,
  rolesAt: { D02: held, T01: ["Storekeeper"] },
});

function open(
  t: TestContext,
  first: ShortageBoard = board(),
  answer: MonitorRead<never> | null = null,
) {
  t.mock.timers.enable({
    apis: ["setInterval", "setTimeout", "Date"],
    now: Date.parse(AT),
  });
  const opened: unknown[] = [];
  const access: ShortageAccess = {
    person_id: "person-1",
    session: holding("Storekeeper"),
    openPickList: (id) => opened.push(["pick_list", id]),
    openReceipt: (id, allocated) => opened.push(["receipt", id, allocated]),
  };
  const server: {
    data: ShortageBoard;
    answer: MonitorRead<never> | null;
    held: Promise<void> | null;
  } = { data: first, answer, held: null };
  let reads = 0;
  let write = () => {};
  const shortages = createShortageBoard({
    access: () => access,
    read: async () => {
      reads += 1;
      if (server.held) await server.held;
      return (
        server.answer ?? {
          kind: "ok",
          value: {
            site_id: SITE,
            as_of: new Date().toISOString(),
            filters: openingBacklogView.filters,
            data: server.data,
          },
        }
      );
    },
    dataChanged(listener) {
      write = listener;
      return () => {
        write = () => {};
      };
    },
  });
  t.after(() => shortages.close());
  return {
    access,
    opened,
    server,
    shortages,
    reads: () => reads,
    write: () => write(),
  };
}

const PICK = { kind: "pick_list", work_order_id: "job-1" } as const;
const RECEIPT = { kind: "receipt", order_id: "order-1" } as const;

it("opens the exact pick list or receipt, and nothing the board doesn't show", async (t) => {
  const b = open(
    t,
    board({
      deliveries: [
        delivery("order-1", TODAY),
        { ...delivery("order-2", "2027-01-04"), kind: "allocation" },
      ],
    }),
  );
  assert.equal(b.shortages.open(PICK, PLACE), false);
  await settle();
  assert.equal(b.shortages.open(PICK, PLACE), true);
  assert.equal(b.shortages.open(RECEIPT, PLACE), true);
  assert.equal(
    b.shortages.open({ kind: "receipt", order_id: "order-2" }, PLACE),
    true,
  );
  assert.equal(
    b.shortages.open({ kind: "pick_list", work_order_id: "job-2" }, PLACE),
    true,
  );
  for (const hidden of [
    { kind: "pick_list", work_order_id: "job-hidden" },
    { kind: "receipt", order_id: "order-hidden" },
  ] as const) {
    assert.equal(b.shortages.canOpen(hidden), false);
    assert.equal(b.shortages.open(hidden, PLACE), false);
  }
  assert.deepEqual(b.opened, [
    ["pick_list", "job-1"],
    ["receipt", "order-1", false],
    ["receipt", "order-2", true],
    ["pick_list", "job-2"],
  ]);
});

it("offers no action whose screen isn't there", async (t) => {
  const b = open(t);
  await settle();
  b.access.openReceipt = undefined;
  assert.equal(b.shortages.canOpen(RECEIPT), false);
  assert.equal(b.shortages.open(RECEIPT, PLACE), false);
  assert.equal(b.shortages.canOpen(PICK), true);
});

it("returns to the same place once after a cancel, with fresh figures", async (t) => {
  const b = open(t);
  await settle();
  b.shortages.open(PICK, PLACE);
  const reads = b.reads();
  const visit = b.shortages.back();
  assert.deepEqual(visit?.place, PLACE);
  await settle();
  assert.equal(b.reads(), reads + 1);
  const { view } = b.shortages.current();
  assert.ok(visit && view);
  assert.equal(shortageReturnRow(visit, view), PLACE.row);
  assert.equal(b.shortages.back(), null);
});

it("returns to the nearest row left once a pick or receipt clears its own", async (t) => {
  const b = open(t);
  await settle();
  b.shortages.open(PICK, PLACE);
  b.server.data = board({ kits: [] });
  const visit = b.shortages.back();
  await settle();
  const { view } = b.shortages.current();
  assert.ok(visit && view);
  assert.equal(shortageReturnRow(visit, view), "receipt:order-1");

  const last = { ...visit, place: { ...PLACE, row: "receipt:order-1" } };
  const received = shortageView(board({ deliveries: [] }));
  assert.equal(shortageReturnRow(last, received), "kit:job-1");
  const cleared = shortageView(
    board({ shortages: [], kits: [], deliveries: [] }),
  );
  assert.deepEqual(shortageRowKeys(cleared), []);
  assert.equal(shortageReturnRow(last, cleared), null);
});

it("keeps the place and the earlier figures when the read after a return fails", async (t) => {
  const b = open(t);
  await settle();
  b.shortages.open(RECEIPT, PLACE);
  b.server.answer = { kind: "failed", reason: "no_connection" };
  assert.deepEqual(b.shortages.back()?.place, PLACE);
  await settle();
  const state = b.shortages.current();
  assert.equal(state.failure, "no_connection");
  assert.equal(state.stale, true);
  assert.equal(state.as_of, AT);
  assert.equal(state.view?.kits.length, 1);
});

it("tells a failed first read from an empty board, and recovers on retry", async (t) => {
  const b = open(t, board({ shortages: [], kits: [], deliveries: [] }), {
    kind: "failed",
    reason: "failed",
  });
  await settle();
  assert.partialDeepStrictEqual(b.shortages.current(), {
    lost: null,
    failure: "failed",
    view: null,
  });
  b.server.answer = null;
  await b.shortages.refresh();
  assert.partialDeepStrictEqual(b.shortages.current(), {
    failure: null,
    view: { empty: true },
  });
});

it("refreshes on its own and when data changes, and withholds what goes unconfirmed", async (t) => {
  const b = open(t);
  await settle();
  t.mock.timers.tick(MONITOR_REFRESH_MS);
  await settle();
  assert.equal(b.reads(), 2);
  b.write();
  await settle();
  assert.equal(b.reads(), 3);
  b.server.answer = { kind: "failed", reason: "no_connection" };
  for (let waited = 0; waited < MONITOR_EXPIRES_MS; waited += 60_000) {
    t.mock.timers.tick(MONITOR_REFRESH_MS);
    await settle();
  }
  assert.partialDeepStrictEqual(b.shortages.current(), {
    expired: true,
    view: null,
  });
});

it("ages the board by the clock while timers are suspended, and opens nothing once expired", async (t) => {
  const b = open(t);
  await settle();
  const at = (age: number) => {
    t.mock.timers.setTime(Date.parse(AT) + age);
    const state = b.shortages.current();
    assert.equal(b.shortages.current(), state);
    return state;
  };
  const fresh = b.shortages.current();
  assert.equal(at(MONITOR_STALE_MS - 1), fresh);
  const stale = at(MONITOR_STALE_MS);
  assert.deepEqual(
    [stale.stale, stale.expired, stale.as_of, stale.view?.kits.length],
    [true, false, AT, 1],
  );
  t.mock.timers.setTime(Date.parse(AT) + MONITOR_EXPIRES_MS);
  assert.equal(b.shortages.canOpen(PICK), false);
  assert.equal(b.shortages.open(PICK, PLACE), false);
  assert.partialDeepStrictEqual(at(MONITOR_EXPIRES_MS), {
    stale: false,
    expired: true,
    as_of: null,
    view: null,
  });
  assert.deepEqual([b.reads(), b.opened], [1, []]);

  await b.shortages.refresh();
  assert.partialDeepStrictEqual(b.shortages.current(), {
    stale: false,
    expired: false,
  });
  assert.equal(b.shortages.canOpen(PICK), true);
});

const losses: [what: string, change: (access: ShortageAccess) => void][] = [
  [
    "the Storekeeper role goes",
    (access) => {
      access.session = holding("Viewer");
    },
  ],
  [
    "the site changes",
    (access) => {
      access.session = { ...access.session, currentSiteCode: "T01" };
    },
  ],
  [
    "another person signs in",
    (access) => {
      access.person_id = "person-2";
    },
  ],
];
for (const [what, change] of losses)
  it(`shows, opens and returns to nothing once ${what}`, async (t) => {
    const b = open(t);
    await settle();
    b.shortages.open(PICK, PLACE);
    change(b.access);
    assert.partialDeepStrictEqual(b.shortages.current(), {
      lost: "access",
      as_of: null,
      view: null,
    });
    assert.equal(b.shortages.canOpen(RECEIPT), false);
    assert.equal(b.shortages.open(RECEIPT, PLACE), false);
    assert.equal(b.shortages.back(), null);
    assert.deepEqual(b.opened, [["pick_list", "job-1"]]);
    const reads = b.reads();
    await b.shortages.refresh();
    assert.equal(b.reads(), reads);
  });

for (const [what, change] of losses)
  it(`sends no queued read once ${what} during a read`, async (t) => {
    const b = open(t);
    await settle();
    let release = () => {};
    b.server.held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reading = b.shortages.refresh();
    await b.shortages.refresh();
    assert.equal(b.reads(), 2);
    change(b.access);
    b.server.held = null;
    release();
    await reading;
    assert.equal(b.reads(), 2);
    assert.partialDeepStrictEqual(b.shortages.current(), {
      lost: "access",
      view: null,
    });
  });

it("clears everything when the server says access or the session is gone", async (t) => {
  for (const loss of ["access", "session"] as const)
    await t.test(loss, async (t) => {
      const b = open(t);
      await settle();
      b.shortages.open(PICK, PLACE);
      b.server.answer = { kind: "lost", loss };
      await b.shortages.refresh();
      assert.partialDeepStrictEqual(b.shortages.current(), {
        lost: loss,
        as_of: null,
        view: null,
      });
      assert.equal(b.shortages.back(), null);
    });
});

it("reads nothing for someone who can't pick", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"] });
  let reads = 0;
  const shortages = createShortageBoard({
    access: () => ({ person_id: "person-1", session: holding("Manager") }),
    read: async () => {
      reads += 1;
      return { kind: "failed", reason: "failed" };
    },
  });
  await settle();
  assert.equal(shortages.current().lost, "access");
  assert.equal(reads, 0);
  shortages.close();
});
