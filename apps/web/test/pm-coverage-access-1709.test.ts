import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { openingPmComplianceView, sampleSession } from "@hum/session";
import {
  type Drawn,
  elements,
  type Mounted,
  mount,
  nameOf,
  type Props,
  unmountAll,
} from "./drive-component.ts";
import {
  coverageOf,
  cycle,
  dueWork,
  machine,
  uuid,
} from "./pm-page-fixture.ts";

// Coverage whose read was refused or failed while a save was still out (#1709):
// no answer to what was asked before that brings it back, whichever comes first.

const { openingPmPage } = await import("../src/pm-page-model.ts");
const { usePmCoverage } = await import("../src/reports/usePmCoverage.ts");
const { usePmCompliance } = await import("../src/reports/usePmCompliance.ts");
const { PmComplianceReport } = await import(
  "../src/reports/PmComplianceReport.tsx"
);
const { PmExceptionDialog } = await import(
  "../src/reports/PmExceptionDialog.tsx"
);

const nothing = () => {};
const at = "2026-12-12T10:00:00.000Z";
type Reply = () => Response;
const no =
  (error: string, status: number, more = {}): Reply =>
  () =>
    Response.json({ error, ...more }, { status });
const ok =
  (...machines: ReturnType<typeof machine>[]): Reply =>
  () =>
    Response.json(coverageOf(machines));
const excepted = (n: number) =>
  machine(n, {
    cover: "excepted",
    exception: {
      id: uuid(60 + n),
      version: 1,
      reason: "Leased",
      by_name: "Sam Kim",
      at,
    },
  });
const request = (n: number) =>
  ({
    method: "POST",
    path: "",
    body: { id: uuid(60 + n), asset_id: uuid(100 + n), reason: "Leased" },
  }) as const;
const fresh = ok(machine(1), machine(2));
const landed = ok(excepted(1), machine(2));
const denied = no("role_refused", 403);
const down = no("server_error", 500);
const conflict = no("pm_exception_changed", 409, { by_name: "Dana Cole", at });

const SAVES: [string, Reply, boolean][] = [
  ["a save", landed, true],
  ["asset_covered", no("asset_covered", 409), false],
  ["pm_exception_changed", conflict, false],
  ["not_found", no("not_found", 404), false],
  ["role_refused", denied, false],
  ["no answer", down, false],
];
const LOSSES: [string, Reply, string][] = [
  ["a refused role", denied, "role_refused"],
  ["a lost site", no("not_found", 404), "not_found"],
  ["a server error", down, "server_error"],
  ["a session that ended", no("session_ended", 401), "session_ended"],
  ["a sign-out", no("signed_out", 401), "signed_out"],
];

/** As the shell writes it: who, their roles at the site, their company role. */
const PLANNER = "p1:Planner:null";
const SUPERVISOR = "p1:Supervisor:null";
const BOTH = "p1:Planner,Supervisor:null";
const STOREKEEPER = "p1:Supervisor,Storekeeper:null";
const COMPANY = "p1:Planner:Supervisor";
/** A planner can't except a machine; a supervisor can, here or company-wide. */
const mayExcept = (accessKey: string) => accessKey.includes("Supervisor");

const { fetch } = globalThis;
let held: { method: string; body: string; reply: (said: Response) => void }[] =
  [];
beforeEach(() => {
  held = [];
  globalThis.fetch = (_path, init) =>
    new Promise((reply) => {
      held.push({
        method: init?.method ?? "GET",
        body: String(init?.body ?? ""),
        reply,
      });
    });
});
afterEach(() => {
  unmountAll();
  globalThis.fetch = fetch;
});
const reads = () => held.filter(({ method }) => method === "GET").length;
/** Answers the nth read or save held, and nothing else yet. */
const reply = (method: string, said: Reply, nth = 0) => {
  const asked = held.filter((each) => each.method === method)[nth];
  assert.ok(asked, `no ${method} was asked`);
  held = held.filter((each) => each !== asked);
  asked.reply(said());
};

type Use = (props: never) => ReturnType<typeof usePmCoverage>;
/** The hook, with what draws from it drawn again after each answer. */
function hook(
  redraw: () => void = nothing,
  use: Use = usePmCoverage,
  accessKey = SUPERVISOR,
) {
  let coverage = {} as ReturnType<typeof usePmCoverage>;
  let given = {
    may: true,
    siteId: "s1",
    personId: "p1",
    accessKey,
    active: true,
    online: true,
  };
  let signedOut = 0;
  const onSignedOut = () => signedOut++;
  const drawn = mount(
    (props) => {
      coverage = use(props as never);
      return null;
    },
    { ...given, mayExcept: mayExcept(given.accessKey), onSignedOut },
  );
  const settle = async () => {
    for (let turn = 0; turn < 8; turn++) {
      drawn.tree();
      redraw();
      await new Promise((go) => setImmediate(go));
    }
    drawn.tree();
    redraw();
  };
  const answer = (method: string) => async (said: Reply, nth?: number) => {
    reply(method, said, nth);
    await settle();
  };
  return {
    now: () => coverage,
    given: () => given,
    settle,
    signedOut: () => signedOut,
    read: answer("GET"),
    save: answer("POST"),
    change: async (to: Partial<typeof given>) => {
      given = { ...given, ...to };
      drawn.update({
        ...given,
        mayExcept: mayExcept(given.accessKey),
        onSignedOut,
      });
      await settle();
    },
    retry: async () => {
      coverage.reload();
      await settle();
    },
  };
}
type Hook = ReturnType<typeof hook>;
async function both() {
  const page = hook();
  await page.settle();
  await page.read(fresh);
  await page.retry();
  const saved = page.now().write(request(1));
  return { ...page, saved };
}
const ends = (page: Hook, error: string, name = "") => {
  assert.equal(page.now().view, null, `${name} brings no view`);
  assert.equal(page.now().failed, error, name);
  assert.equal(reads(), 0, `${name} starts no read`);
};

describe("web coverage that was lost under a save (#1709)", () => {
  for (const [loss, lost, error] of LOSSES)
    for (const [name, said, good] of SAVES)
      it(`stays away after ${loss}, then ${name}`, async () => {
        const page = await both();
        await page.read(lost);
        ends(page, error);
        await page.save(said);
        ends(page, error, name);
        const result = await page.saved;
        assert.equal(result.ok, good, "the form hears what happened");
        if (!result.ok) assert.equal(result.now, null);
        await page.retry();
        await page.read(landed);
        assert.equal(page.now().view?.counts.excepted, 1);
        assert.equal(page.now().failed, null);
      });

  for (const [loss, lost, error] of LOSSES)
    it(`goes with ${loss} that comes after the save`, async () => {
      const page = await both();
      await page.save(landed);
      assert.equal(page.now().view?.counts.excepted, 1);
      await page.read(lost);
      ends(page, error);
    });

  for (const [name, said] of SAVES)
    it(`counts from the answer, not the next drawing: a denial and ${name} at once`, async () => {
      const page = await both();
      reply("GET", denied);
      reply("POST", said);
      await page.settle();
      ends(page, "role_refused", name);
      await page.saved;
    });

  for (const [name, said] of SAVES.slice(1, 4))
    it(`goes when either read is denied after ${name}`, async () => {
      for (const [first, then] of [
        [0, denied],
        [0, fresh],
        [1, denied],
        [1, fresh],
      ] as const) {
        const page = await both();
        await page.save(said);
        assert.equal(reads(), 2, "the save's own read is out too");
        await page.read(denied, first);
        assert.equal(page.now().view, null);
        assert.equal(page.now().failed, "role_refused");
        await page.read(then);
        ends(page, "role_refused");
        const result = await page.saved;
        assert.ok(!result.ok && result.now === null);
        unmountAll();
        held = [];
      }
    });

  it("goes when a save says the session ended, and its read can't undo it", async () => {
    for (const error of ["session_ended", "signed_out"]) {
      const page = await both();
      await page.save(no(error, 401));
      assert.equal((await page.saved).ok, false);
      assert.equal(page.signedOut(), 1);
      assert.equal(page.now().view, null);
      assert.equal(page.now().failed, error);
      await page.read(fresh);
      ends(page, error);
      unmountAll();
      held = [];
    }
  });

  it("isn't brought back by either of two saves", async () => {
    for (const lost of [denied, down])
      for (const order of [
        [0, 0],
        [1, 0],
      ]) {
        const page = await both();
        const other = page.now().write(request(2));
        await page.read(lost);
        for (const nth of order) {
          await page.save(nth ? ok(machine(1), excepted(2)) : conflict, nth);
          assert.equal(page.now().view, null);
          assert.equal(reads(), 0);
        }
        await page.saved;
        await other;
        unmountAll();
        held = [];
      }
  });

  it("shows what was asked for once access is back, whatever comes late", async () => {
    const ways: [string, (page: Hook) => Promise<void>][] = [
      [
        "a denied read",
        async (page) => {
          await page.read(denied);
          await page.retry();
        },
      ],
      [
        "the page's own access",
        async (page) => {
          await page.change({ may: false });
          held = held.filter(({ method }) => method !== "GET");
          await page.change({ may: true });
        },
      ],
    ];
    for (const [way, lose] of ways)
      for (const [name, said] of SAVES)
        for (const late of ["before", "after"]) {
          const which = `${way}, ${name} ${late}`;
          const page = await both();
          await lose(page);
          if (late === "before") {
            await page.save(said);
            assert.equal(page.now().view, null, which);
            assert.equal(reads(), 1, `${which}: only the new read`);
          }
          await page.read(fresh);
          if (late === "after") await page.save(said);
          assert.equal(page.now().view?.counts.excepted, 0, which);
          assert.equal(page.now().failed, null);
          assert.equal(reads(), 0, `${which} starts no read`);
          await page.saved;
          unmountAll();
          held = [];
        }
  });

  it("still never shows a retry that misses a save that landed", async () => {
    const page = await both();
    await page.read(down);
    await page.retry();
    await page.save(landed);
    assert.equal(page.now().view, null);
    await page.read(fresh);
    assert.equal(page.now().view, null, "from before the save");
    await page.read(landed);
    assert.equal(page.now().view?.counts.excepted, 1);
  });
});

/** The page over the hook, with the form it opens, as a browser has them. */
async function draft(
  use?: Use,
  accessKey = SUPERVISOR,
  { kind = "write", of = machine(1), send = true } = {},
) {
  const said: string[] = [];
  let report: Mounted | undefined;
  let dialog: { drawn: Mounted; key: unknown } | undefined;
  /** How many forms were ever put on the page. */
  let forms = 0;
  let page: Hook | undefined;
  const props = (): Props => {
    const coverage = (page as Hook).now();
    const { may, online } = (page as Hook).given();
    return {
      pmc: {
        place: {
          current: { ask: "", tables: {}, top: null, sheet: null, row: null },
        },
        may,
        online,
        range: openingPmComplianceView.range,
        settings: openingPmComplianceView,
        filtered: false,
        choices: { crew: [], asset: [], location: [], plan: [] },
        filterResets: 0,
        page: openingPmPage,
        setPage: nothing,
        coverage,
        report: {
          site: "s1",
          ...openingPmComplianceView,
          ...dueWork([cycle(1, "2026-12-01", { outcome: "late" })]),
          at,
        },
        recovery: {},
        loading: false,
        failed: null,
        askFailed: null,
        refreshFailed: null,
        announced: "",
        sheet: null,
        retry: nothing,
      },
      timeZone: "UTC",
      narrow: false,
      views: null,
      recoveryPlan: () => null,
      onExport: nothing,
      notify: (words: string) => said.push(words),
      onOpenPm: nothing,
      onOpenOrder: nothing,
      onOpenAsset: nothing,
    };
  };
  const found = (name: string) =>
    elements(report?.tree()).find((e) => nameOf(e) === name);
  const part = (name: string) => found(name)?.props;
  const draw = () => {
    if (!page) return;
    report ??= mount(PmComplianceReport as Drawn["type"], props());
    report.update(props());
    const form = found("PmExceptionDialog") as
      | (Drawn & { key?: unknown })
      | undefined;
    // As React has it: another key is another form, with nothing of the last.
    if (dialog && (!form || form.key !== dialog.key)) {
      dialog.drawn.unmount();
      dialog = undefined;
    }
    if (form && dialog) dialog.drawn.update(form.props);
    else if (form) {
      forms++;
      dialog = {
        drawn: mount(PmExceptionDialog as Drawn["type"], form.props),
        key: form.key,
      };
    }
    dialog?.drawn.tree();
  };
  page = hook(draw, use, accessKey);
  const live = page;
  await live.settle();
  await live.read(fresh);
  const open = async (next = { kind, machine: of }) => {
    part("PmMachinesNow")?.onExcept(next);
    await live.settle();
  };
  const modal = () =>
    elements(dialog?.drawn.tree()).find((e) => nameOf(e) === "Modal")?.props;
  const field = () =>
    elements(modal()?.body).find((e) => e.type === "textarea")?.props;
  const submit = async () => {
    modal()?.onSubmit({
      preventDefault: nothing,
      currentTarget: { elements: [] },
      target: null,
    });
    await live.settle();
  };
  const press = (type: string) =>
    elements(modal()?.actions).find((e) => e.props.type === type)?.props;
  await open();
  field()?.onChange({ target: { value: "Leased out" } });
  if (send) {
    await live.change({ online: false });
    await live.change({ online: true });
    await submit();
    assert.equal(held.length, 2, "a read and the save are out");
  } else await live.settle();
  return {
    ...live,
    said,
    /** Access is back: no button asks for it, the page's own reads do. */
    returns: async () => {
      await live.change({ online: false });
      await live.change({ online: true });
    },
    leave: () => {
      page = undefined;
      report?.unmount();
      dialog?.drawn.unmount();
    },
    open,
    submit,
    /** The list's own action as drawn now. */
    opener: (next: { kind: string; machine: typeof of }) => {
      const except = part("PmMachinesNow")?.onExcept;
      return () => except(next);
    },
    /** The form's Save as drawn now, to press before or after any redraw. */
    sender: () => {
      const send = modal()?.onSubmit;
      return () =>
        send({
          preventDefault: nothing,
          currentTarget: { elements: [] },
          target: null,
        });
    },
    forms: () => forms,
    /** Cancel and open again, before the page is drawn in between. */
    reopen: async () => {
      const except = part("PmMachinesNow")?.onExcept;
      part("PmExceptionDialog")?.onClose();
      except({ kind, machine: of });
      await live.settle();
    },
    /** What the form lets a person do, and what it says by its buttons. */
    state: () => ({
      field: field() && !field()?.disabled,
      cancel: !press("button")?.disabled,
      busy: press("submit")?.["aria-busy"] === true,
      save: press("submit")?.["aria-disabled"] !== true,
      locked: press("submit")?.className.includes("is-locked"),
      notice: elements(modal()?.note).some((e) => e.props.role === "alert"),
    }),
    type: async (value: string) => {
      field()?.onChange({ target: { value } });
      await live.settle();
    },
    words: () => field()?.value,
    form: () => part("PmExceptionDialog") !== undefined,
    failed: () => part("LoadFailed"),
    cover: () => part("PmMachinesNow") !== undefined,
    may: () => part("PmMachinesNow")?.shown.may_except,
    due: () => part("PmDueWork") !== undefined,
  };
}

describe("the web page when coverage is lost under a save (#1709)", () => {
  it("starts from a draft with both answers out", async () => {
    const page = await draft();
    assert.deepEqual(
      [page.form(), page.words(), page.cover(), page.due()],
      [true, "Leased out", false, true],
    );
  });

  for (const [name, answer, good] of SAVES) {
    it(`closes for good, and ${name} after it says and shows nothing`, async () => {
      for (const order of ["away", "before", "after"]) {
        const page = await draft();
        await page.read(denied);
        assert.equal(page.form(), false);
        if (order !== "away") await page.returns();
        if (order === "after") await page.read(fresh);
        await page.save(answer);
        if (order === "before") await page.read(fresh);
        assert.equal(page.form(), false, order);
        assert.deepEqual(page.said, [], `${name} ${order}`);
        assert.equal(page.cover(), order !== "away");
        assert.equal(page.due(), true);
        assert.equal(reads(), 0);
        unmountAll();
        held = [];
      }
    });

    it(`keeps coverage away after a failed read, then ${name}`, async () => {
      const page = await draft();
      await page.read(down);
      assert.equal(page.words(), "Leased out");
      await page.save(answer);
      assert.equal(page.cover(), false);
      assert.equal(page.now().failed, "server_error");
      assert.equal(reads(), 0);
      assert.equal(page.form(), !good, "a save that landed is done");
      assert.equal(page.said.length, good ? 1 : 0);
      if (!good) assert.equal(page.words(), "Leased out");
    });
  }

  it("says nothing of a save once the session or the page's access is over", async () => {
    for (const end of ["session_ended", "signed_out", "may", "site"]) {
      const page = await draft();
      if (end === "may") await page.change({ may: false });
      else if (end === "site") await page.change({ siteId: "s2" });
      else await page.read(no(end, 401));
      page.leave();
      await page.save(landed);
      assert.deepEqual(page.said, [], end);
      assert.equal(page.now().view, null);
      unmountAll();
      held = [];
    }
  });

  it("still says a save landed when only the page was left", async () => {
    const page = await draft();
    page.leave();
    await page.save(landed);
    assert.equal(page.said.length, 1);
  });

  it("says who can help when coverage alone is refused, not to try again", async () => {
    for (const [error, status] of [
      ["role_refused", 403],
      ["not_found", 404],
    ] as const) {
      const page = await draft();
      await page.read(no(error, status));
      assert.equal(page.due(), true, "due work is still there");
      const card = page.failed();
      assert.equal(card?.title, "Couldn’t load coverage");
      assert.equal(
        card?.body,
        "Ask an Admin for a role that reads site records.",
      );
      assert.equal(card?.onRetry, undefined);
      await page.returns();
      await page.read(fresh);
      assert.deepEqual([page.cover(), page.failed()], [true, undefined]);
      unmountAll();
      held = [];
    }
  });

  it("still offers to try again when coverage only failed", async () => {
    const page = await draft();
    await page.read(down);
    assert.match(page.failed()?.body, /Try again in a moment/);
    page.failed()?.onRetry();
    await page.settle();
    await page.read(fresh);
    assert.equal(page.cover(), true);
  });

  it("closes when the denial comes after the save", async () => {
    const page = await draft();
    await page.save(landed);
    assert.equal(page.said.length, 1);
    await page.read(denied);
    assert.deepEqual([page.form(), page.cover()], [false, false]);
  });

  it("keeps a form opened since through a lost connection", async () => {
    const page = await draft();
    await page.read(denied);
    await page.save(conflict);
    await page.returns();
    await page.read(fresh);
    await page.open();
    await page.change({ online: false });
    await page.change({ online: true });
    assert.equal(page.form(), true);
    await page.read(fresh);
    assert.deepEqual([page.form(), page.cover()], [true, true]);
  });

  it("keeps a new form that was opened before the old one is answered", async () => {
    const page = await draft();
    await page.read(denied);
    await page.returns();
    await page.read(fresh);
    await page.open();
    await page.save(landed);
    assert.equal(page.form(), true);
    assert.deepEqual(page.said, []);
  });
});

describe("web coverage when roles change at the same site (#1709)", () => {
  const WAYS = [
    ["Planner to Supervisor", PLANNER, SUPERVISOR],
    ["Supervisor to Planner", SUPERVISOR, PLANNER],
    ["Planner added to Supervisor", SUPERVISOR, BOTH],
  ] as const;
  const answer =
    (accessKey: string, ...machines: ReturnType<typeof machine>[]): Reply =>
    () =>
      Response.json(
        coverageOf(
          machines.length ? machines : [machine(1), machine(2)],
          mayExcept(accessKey),
        ),
      );
  const READS: [string, (was: string) => Reply][] = [
    ["a success", (was) => answer(was, excepted(1), machine(2))],
    ["a role refusal", () => denied],
    ["a lost site", () => no("not_found", 404)],
    ["a server error", () => down],
    ["a session that ended", () => no("session_ended", 401)],
    ["a sign-out", () => no("signed_out", 401)],
  ];
  const LATE = ["before", "after"] as const;

  /** Every coverage request sent, and what each render since `mark` showed. */
  let paths: string[] = [];
  let frames: { view: unknown; failed: string | null }[] = [];
  beforeEach(() => {
    paths = [];
    frames = [];
    const hold = globalThis.fetch;
    // Due work answers by itself: only coverage is held.
    globalThis.fetch = (path, init) => {
      if (String(path).includes("/pm-coverage")) {
        paths.push(String(path));
        return hold(path, init);
      }
      const { value, work } = dueWork([cycle(1, "2026-12-01")]);
      return Promise.resolve(
        Response.json(String(path).includes("/cycles") ? work : value),
      );
    };
  });
  /** As the shell does it, so what the report hands on is tested too. */
  const handed: Use = (props) => {
    const { coverage } = usePmCompliance(props);
    frames.push({ view: coverage.view, failed: coverage.failed });
    return coverage;
  };
  const clean = (name: string) => {
    for (const frame of frames)
      assert.deepEqual(frame, { view: null, failed: null }, name);
  };
  const settled = (page: Hook, accessKey: string, name = "", excepted = 0) => {
    assert.equal(
      page.now().view?.may_except,
      mayExcept(accessKey),
      `${name} leaves the new access's controls`,
    );
    assert.equal(page.now().view?.counts.excepted, excepted, name);
    assert.equal(page.now().failed, null, name);
    assert.equal(reads(), 0, `${name} starts no read`);
  };
  /** The current roles' own answer, with the save in it. */
  const withSave = (accessKey: string) =>
    answer(accessKey, excepted(1), machine(2));
  /** Nothing is shown, and the current roles are asked once. */
  const asksAgain = (page: Hook, name = "") => {
    assert.equal(page.now().view, null, `${name} ends the view without it`);
    assert.equal(page.now().failed, null, name);
    assert.equal(reads(), 1, `${name} reads once`);
  };
  async function opened(accessKey: string) {
    const page = hook(nothing, handed, accessKey);
    await page.settle();
    await page.read(answer(accessKey));
    settled(page, accessKey);
    return page;
  }
  const each = () => {
    unmountAll();
    held = [];
  };

  for (const [way, from, to] of WAYS) {
    it(`drops the old view at once and reads once, ${way}`, async () => {
      const page = await opened(from);
      paths = [];
      frames = [];
      await page.change({ accessKey: to });
      clean("until the new answer");
      assert.deepEqual(paths, ["/api/sites/s1/pm-coverage"]);
      await page.read(answer(to));
      settled(page, to);
      await page.change({});
      assert.equal(paths.length, 1, "and no more");
    });

    it(`takes no read from before, ${way}`, async () => {
      for (const [name, said] of READS)
        for (const late of LATE) {
          const which = `${name} ${late}`;
          const page = await opened(from);
          await page.retry();
          frames = [];
          await page.change({ accessKey: to });
          assert.equal(reads(), 2, "the old one and the new");
          if (late === "before") {
            await page.read(said(from));
            clean(which);
            assert.equal(reads(), 1, `${which} starts no read`);
            await page.read(answer(to));
          } else {
            await page.read(answer(to), 1);
            await page.read(said(from));
          }
          settled(page, to, which);
          assert.equal(page.signedOut(), 0, which);
          each();
        }
    });

    /** A right that stays keeps its form, which then hears of its save. */
    const lost = mayExcept(from) && !mayExcept(to);
    it(`shows no save from before, and reads again only for one that landed, ${way}`, async () => {
      for (const [name, said, good] of SAVES)
        for (const late of LATE) {
          const which = `${name} ${late}`;
          const page = await opened(from);
          const saved = page.now().write(request(1));
          frames = [];
          await page.change({ accessKey: to });
          if (late === "before") {
            await page.save(said);
            clean(which);
            assert.equal(reads(), 1, `${which} starts no read`);
            await page.read(answer(to));
          } else {
            await page.read(answer(to));
            await page.save(said);
          }
          // What was read may be from before a save that landed.
          if (good) {
            asksAgain(page, which);
            await page.read(withSave(to));
          }
          settled(page, to, which, good ? 1 : 0);
          const result = await saved;
          if (result.ok)
            assert.deepEqual([good, result.lost === true], [true, lost], which);
          else assert.equal(result.now, null, which);
          assert.ok(paths.every((path) => path.startsWith("/api/sites/s1/")));
          each();
        }
    });

    it(`never shows the first view again there and back, ${way}`, async () => {
      for (const first of [answer(from), denied, down])
        for (const last of [answer(from), denied, down]) {
          const page = await opened(from);
          await page.retry();
          await page.read(first);
          frames = [];
          await page.change({ accessKey: to });
          await page.change({ accessKey: from });
          clean("while the third read waits");
          assert.equal(reads(), 2);
          await page.read(answer(to));
          clean("after the second's late answer");
          await page.read(last);
          if (last !== denied && last !== down) settled(page, from);
          else {
            assert.ok(frames.every(({ view }) => view === null));
            assert.equal(
              page.now().failed,
              last === denied ? "role_refused" : "server_error",
            );
          }
          assert.equal(reads(), 0);
          each();
        }
    });

    it(`waits offline with nothing old and reads once after, ${way}`, async () => {
      for (const last of [answer(from), denied, down]) {
        const page = await opened(from);
        await page.retry();
        await page.read(last);
        await page.change({ online: false });
        paths = [];
        frames = [];
        await page.change({ accessKey: to });
        clean("offline");
        assert.deepEqual(paths, []);
        await page.change({ online: true });
        clean("while it is read");
        assert.equal(paths.length, 1);
        await page.read(answer(to));
        settled(page, to);
        each();
      }
    });
  }

  it("drops a refusal that came just before the change was drawn", async () => {
    const page = await opened(PLANNER);
    await page.retry();
    reply("GET", denied);
    await new Promise((go) => setTimeout(go));
    frames = [];
    await page.change({ accessKey: SUPERVISOR });
    clean("with the change");
    assert.equal(reads(), 1);
    await page.read(answer(SUPERVISOR));
    settled(page, SUPERVISOR);
  });

  it("reads nothing again for the same access", async () => {
    const page = await opened(SUPERVISOR);
    const { view } = page.now();
    paths = [];
    for (let turn = 0; turn < 3; turn++)
      await page.change({ accessKey: ["p1", "Supervisor", "null"].join(":") });
    assert.deepEqual(paths, []);
    assert.equal(page.now().view, view);
  });

  it("rereads after a delayed save when the roles change but may_except stays true", async () => {
    const page = hook(nothing, usePmCoverage, SUPERVISOR);
    await page.settle();
    await page.read(fresh);
    const saving = page.now().write(request(1));
    await page.change({ accessKey: BOTH });
    await page.read(fresh);
    assert.equal(page.now().view?.counts.excepted, 0);
    await page.save(landed);
    assert.ok((await saving).ok);
    assert.equal(
      reads(),
      1,
      "the earlier snapshot must be refreshed under the current roles",
    );
    await page.read(landed);
    assert.equal(page.now().view?.counts.excepted, 1);
  });

  for (const [way, from, to] of WAYS) {
    const lost = mayExcept(from) && !mayExcept(to);
    it(`reads nothing more when the current answer has the save, ${way}`, async () => {
      for (const late of LATE) {
        const page = await opened(from);
        const saving = page.now().write(request(1));
        await page.change({ accessKey: to });
        if (late === "before") await page.save(landed);
        await page.read(withSave(to));
        const { view } = page.now();
        if (late === "after") await page.save(landed);
        settled(page, to, late, 1);
        assert.equal(page.now().view, view);
        assert.deepEqual(
          await saving,
          lost ? { ok: true, lost } : { ok: true },
        );
        each();
      }
    });

    it(`asks once for a save, also when the second answer lacks it, ${way}`, async () => {
      for (const late of LATE) {
        const page = await opened(from);
        void page.now().write(request(1));
        paths = [];
        await page.change({ accessKey: to });
        if (late === "before") await page.save(landed);
        await page.read(answer(to));
        if (late === "after") await page.save(landed);
        asksAgain(page, late);
        await page.read(answer(to));
        settled(page, to, late);
        assert.equal(paths.length, 2, "the change's read and one more");
        each();
      }
    });

    it(`asks once for each of two saves, ${way}`, async () => {
      const second = ok(excepted(1), excepted(2));
      for (const late of ["before", "between", "after"]) {
        const page = await opened(from);
        void page.now().write(request(1));
        void page.now().write(request(2));
        paths = [];
        await page.change({ accessKey: to });
        if (late === "before") {
          await page.save(landed);
          await page.save(second);
          await page.read(answer(to));
        } else {
          await page.read(answer(to));
          await page.save(landed);
          asksAgain(page, late);
          if (late === "after") {
            await page.read(withSave(to));
            settled(page, to, late, 1);
          }
          await page.save(second);
          if (late === "between") await page.read(withSave(to));
        }
        asksAgain(page, late);
        await page.read(answer(to));
        settled(page, to, `${late}, still without them`);
        assert.equal(paths.length, late === "before" ? 2 : 3, late);
        each();
      }
    });

    it(`reads again for a save from two changes ago, ${way}`, async () => {
      for (const last of [PLANNER, SUPERVISOR, BOTH].filter((k) => k !== to))
        for (const late of LATE) {
          const which = `${last} ${late}`;
          const page = await opened(from);
          void page.now().write(request(1));
          await page.change({ accessKey: to });
          await page.read(answer(to));
          await page.change({ accessKey: last });
          if (late === "before") await page.save(landed);
          await page.read(answer(last));
          if (late === "after") await page.save(landed);
          asksAgain(page, which);
          await page.read(withSave(last));
          settled(page, last, which, 1);
          each();
        }
    });

    it(`owes a save nothing once coverage was denied, ${way}`, async () => {
      for (const [loss, lost] of LOSSES.filter(([, said]) => said !== down))
        for (const when of ["old", "old, heard late", "new"]) {
          const which = `${loss}, ${when}`;
          const page = await opened(from);
          await page.retry();
          void page.now().write(request(1));
          if (when === "old") await page.read(lost);
          await page.change({ accessKey: to });
          if (when === "old, heard late") await page.read(lost);
          if (when === "new") {
            await page.read(lost, 1);
            held = held.filter(({ method }) => method !== "GET");
            await page.save(landed);
            assert.equal(page.now().view, null, which);
            assert.equal(reads(), 0, which);
            each();
            continue;
          }
          await page.read(answer(to));
          await page.save(landed);
          settled(page, to, which);
          each();
        }
    });

    it(`owes a save nothing after a denial the new roles came back from, ${way}`, async () => {
      for (const late of LATE) {
        const page = await opened(from);
        void page.now().write(request(1));
        await page.change({ accessKey: to });
        await page.read(denied);
        await page.change({ online: false });
        await page.change({ online: true });
        if (late === "before") await page.save(landed);
        await page.read(answer(to));
        if (late === "after") await page.save(landed);
        settled(page, to, late);
        each();
      }
    });

    it(`owes a save nothing once another said the session ended, ${way}`, async () => {
      for (const when of ["old", "new"]) {
        const page = await opened(from);
        void page.now().write(request(1));
        void page.now().write(request(2));
        if (when === "old") await page.save(no("session_ended", 401), 1);
        await page.change({ accessKey: to });
        if (when === "new") await page.save(no("session_ended", 401), 1);
        await page.read(answer(to));
        await page.save(landed);
        settled(page, to, when);
        each();
      }
    });

    it(`starts nothing once coverage can't be read, ${way}`, async () => {
      for (const back of [false, true]) {
        const page = await opened(from);
        void page.now().write(request(1));
        await page.change({ accessKey: to, may: false });
        if (back) {
          await page.change({ may: true });
          await page.read(answer(to));
        }
        await page.save(landed);
        if (back) settled(page, to);
        else assert.deepEqual([page.now().view, reads()], [null, 0]);
        each();
      }
    });

    it(`sends nothing while offline or away, then reads once, ${way}`, async () => {
      for (const gone of [{ online: false }, { active: false }])
        for (const pending of [false, true]) {
          const which = `${JSON.stringify(gone)} ${pending}`;
          const page = await opened(from);
          void page.now().write(request(1));
          await page.change({ accessKey: to });
          if (!pending) await page.read(answer(to));
          await page.change(gone);
          paths = [];
          await page.save(landed);
          if (pending) await page.read(answer(to));
          assert.deepEqual(paths, [], which);
          assert.equal(page.now().view, null, which);
          await page.change({ online: true, active: true });
          asksAgain(page, which);
          await page.read(answer(to));
          settled(page, to, which);
          assert.equal(paths.length, 1, which);
          each();
        }
    });
  }

  it("takes nothing from another person's save or another site's", async () => {
    const other = { personId: "p2", accessKey: "p2:Supervisor:null" };
    const first = { personId: "p1", accessKey: SUPERVISOR };
    for (const [name, to, back] of [
      ["person", other, first],
      ["site", { siteId: "s2" }, { siteId: "s1" }],
    ] as const)
      for (const returns of [false, true])
        for (const late of LATE) {
          const which = `${name} ${returns} ${late}`;
          const page = await opened(SUPERVISOR);
          const saving = page.now().write(request(1));
          await page.change(to);
          if (returns) {
            await page.read(answer(SUPERVISOR));
            await page.change(back);
          }
          if (late === "before") await page.save(landed);
          await page.read(answer(SUPERVISOR));
          if (late === "after") await page.save(landed);
          settled(page, SUPERVISOR, which);
          assert.deepEqual(await saving, { ok: true, lost: true });
          each();
        }
  });

  it("reads again for a save sent after a denial was over", async () => {
    const page = await opened(SUPERVISOR);
    await page.retry();
    await page.read(denied);
    await page.change({ online: false });
    await page.change({ online: true });
    await page.read(answer(SUPERVISOR));
    void page.now().write(request(1));
    await page.change({ accessKey: BOTH });
    await page.read(answer(BOTH));
    await page.save(landed);
    asksAgain(page);
    await page.read(withSave(BOTH));
    settled(page, BOTH, "", 1);
  });

  it("still takes a save of the current roles after an old denial", async () => {
    const page = await opened(SUPERVISOR);
    await page.retry();
    await page.change({ accessKey: BOTH });
    await page.read(answer(BOTH), 1);
    const saving = page.now().write(request(1));
    await page.read(denied);
    await page.save(landed);
    assert.deepEqual(await saving, { ok: true });
    settled(page, BOTH, "", 1);
  });

  /** A form with words in it, opened as `from`, with a read and its save out. */
  const typedAs = (from: string) => draft(handed, from);
  /** The same with nothing out. */
  const typing = (from: string, kind = "write", of = machine(1)) =>
    draft(handed, from, { kind, of, send: false });
  const FORMS = [
    ["typing", "write", machine(1)],
    ["editing", "write", excepted(1)],
    ["withdrawing", "withdraw", excepted(1)],
  ] as const;
  const free = {
    cancel: true,
    busy: false,
    save: true,
    locked: false,
    notice: false,
  };
  const saves = () => held.filter(({ method }) => method !== "GET");

  const LOST = [
    ["Supervisor to Planner", SUPERVISOR, PLANNER],
    ["Supervisor lost, Planner kept", BOTH, PLANNER],
    ["a company Supervisor's role lost", COMPANY, PLANNER],
  ] as const;
  for (const [way, from, to] of LOST) {
    it(`closes the form without a word, whatever comes late, ${way}`, async () => {
      for (const [name, said, good] of SAVES)
        for (const late of LATE) {
          const which = `${name} ${late}`;
          const page = await typedAs(from);
          await page.change({ accessKey: to });
          const gone = () =>
            assert.deepEqual([page.form(), page.said], [false, []], which);
          gone();
          assert.equal(page.cover(), false);
          await page.read(answer(from));
          gone();
          assert.equal(page.cover(), false, "the old read");
          if (late === "before") await page.save(said);
          gone();
          await page.read(answer(to));
          if (late === "after") await page.save(said);
          gone();
          if (good) {
            assert.equal(page.cover(), false, which);
            assert.equal(reads(), 1, which);
            await page.read(withSave(to));
            gone();
          }
          assert.equal(page.may(), mayExcept(to), which);
          assert.equal(page.due(), true);
          assert.equal(reads(), 0);
          each();
        }
    });

    it(`doesn't open the form again on the way back, ${way}`, async () => {
      for (const [, kind, of] of FORMS) {
        const page = await typing(from, kind, of);
        await page.change({ accessKey: to });
        await page.change({ accessKey: from });
        assert.equal(page.form(), false);
        held = held.slice(-1);
        await page.read(answer(from));
        assert.deepEqual([page.form(), page.cover()], [false, true]);
        each();
      }
    });

    it(`closes the form offline too, ${way}`, async () => {
      const page = await typedAs(from);
      await page.change({ online: false });
      assert.equal(page.words(), "Leased out");
      await page.change({ accessKey: to });
      assert.deepEqual([page.form(), page.said], [false, []]);
    });

    it(`leaves a newer form alone, whatever the old save says, ${way}`, async () => {
      for (const [name, said, good] of SAVES)
        for (const other of [machine(1), machine(2)])
          for (const sent of [false, true]) {
            const which = `${name}, ${other.asset.name}, ${sent}`;
            const page = await typedAs(from);
            await page.change({ accessKey: to });
            await page.change({ accessKey: from });
            held = held.filter((h) => h.method === "POST" || h === held.at(-1));
            await page.read(answer(from));
            await page.open({ kind: "write", machine: other });
            assert.equal(page.words(), "", "nothing of the old form");
            await page.type("Kept for parts");
            if (sent) await page.submit();
            const before = page.state();
            assert.equal(before.busy, sent);
            await page.save(said);
            assert.deepEqual(page.state(), before, which);
            assert.deepEqual(
              [page.form(), page.words(), page.said, page.forms()],
              [true, "Kept for parts", [], 2],
              which,
            );
            assert.equal(reads(), good ? 1 : 0, which);
            if (good) await page.read(answer(from));
            assert.deepEqual(page.state(), before, which);
            assert.equal(reads(), 0);
            each();
          }
    });
  }

  const KEPT = [
    ["Storekeeper added", SUPERVISOR, STOREKEEPER],
    ["Storekeeper removed", STOREKEEPER, SUPERVISOR],
    ["Planner added", SUPERVISOR, BOTH],
    ["Supervisor moved to the company", BOTH, COMPANY],
    // Hum's answer can be ahead of the session: the form was already allowed.
    ["Planner to Supervisor", PLANNER, SUPERVISOR],
  ] as const;
  for (const [way, from, to] of KEPT) {
    it(`keeps the form and its words, and waits to send, ${way}`, async () => {
      for (const [name, kind, of] of FORMS) {
        const which = `${name}`;
        const field = kind === "write" ? true : undefined;
        const page = await typing(from, kind, of);
        assert.deepEqual(page.state(), { ...free, field }, which);
        await page.change({ accessKey: to });
        await page.change({ accessKey: to === BOTH ? STOREKEEPER : BOTH });
        await page.change({ accessKey: to });
        held = held.slice(-1);
        const waits = { ...free, field, save: false, locked: true };
        assert.deepEqual(page.state(), waits, which);
        await page.submit();
        assert.equal(saves().length, 0, `${which} sends nothing yet`);
        if (field) await page.type("Leased out until May");
        await page.read(answer(to));
        assert.deepEqual(page.state(), { ...free, field }, which);
        assert.equal(page.forms(), 1, "the same form throughout");
        await page.submit();
        assert.equal(saves().length, 1, which);
        if (field) assert.match(saves()[0]?.body ?? "", /Leased out until May/);
        assert.deepEqual(page.said, []);
        each();
      }
    });

    it(`closes the form when the answer takes the right away, ${way}`, async () => {
      for (const [name, said] of [
        ["may_except false", answer(PLANNER)],
        ["a role refusal", denied],
        ["a lost site", no("not_found", 404)],
      ] as const)
        for (const failed of [false, true]) {
          const which = `${name} ${failed}`;
          const page = await typing(from);
          await page.change({ accessKey: to });
          if (failed) {
            await page.read(down);
            assert.deepEqual(page.state(), { ...free, field: true });
            assert.equal(page.words(), "Leased out");
            page.failed()?.onRetry();
            await page.settle();
          }
          await page.read(said);
          assert.deepEqual([page.form(), page.said], [false, []], which);
          await page.change({ accessKey: from });
          await page.read(answer(SUPERVISOR));
          assert.equal(page.form(), false, which);
          each();
        }
    });

    it(`keeps the form offline and sends once its own answer is in, ${way}`, async () => {
      const page = await typing(from);
      await page.change({ online: false });
      await page.change({ accessKey: to });
      assert.equal(page.words(), "Leased out");
      await page.change({ online: true });
      assert.equal(page.state().save, false);
      await page.submit();
      assert.equal(saves().length, 0);
      await page.read(answer(to));
      assert.deepEqual(page.state(), { ...free, field: true });
    });

    it(`keeps a save that is out busy, then says what came of it, ${way}`, async () => {
      for (const [name, said, good] of SAVES)
        for (const late of LATE) {
          const which = `${name} ${late}`;
          const page = await typedAs(from);
          const out = page.state();
          assert.deepEqual(
            [out.field, out.cancel, out.busy, out.save],
            [false, false, true, false],
          );
          await page.change({ accessKey: to });
          assert.deepEqual(page.state(), out, which);
          await page.read(down);
          assert.deepEqual(page.state(), out, `${which}, the old read`);
          if (late === "after") {
            await page.read(answer(to));
            assert.deepEqual(page.state(), out, `${which}, the new read`);
          }
          assert.deepEqual([page.forms(), page.words()], [1, "Leased out"]);
          await page.save(said);
          if (good) {
            assert.deepEqual([page.form(), page.said.length], [false, 1]);
            assert.equal(page.cover(), false, which);
            if (late === "before") await page.read(answer(to));
            await page.read(withSave(to));
            assert.equal(page.cover(), true);
            assert.equal(page.said.length, 1, "said once");
          } else {
            const back = page.state();
            assert.deepEqual(
              [page.words(), back.field, back.cancel, back.busy, back.notice],
              ["Leased out", true, true, false, true],
              which,
            );
            if (late === "before") {
              // A refusal that ends the form leaves Close, which sends nothing.
              const ended = ["asset_covered", "not_found", "role_refused"];
              assert.equal(back.save, ended.includes(name), which);
              await page.read(answer(to));
            }
            assert.equal(page.state().save, true, which);
            assert.deepEqual([page.forms(), page.said], [1, []]);
          }
          assert.equal(reads(), 0, which);
          each();
        }
    });
  }

  it("says nothing of a save when the right went and came back meanwhile", async () => {
    for (const late of LATE) {
      const page = await typedAs(SUPERVISOR);
      await page.change({ accessKey: PLANNER });
      await page.change({ accessKey: STOREKEEPER });
      held = held.filter((h) => h.method === "POST" || h === held.at(-1));
      if (late === "before") await page.save(landed);
      await page.read(answer(STOREKEEPER));
      if (late === "after") await page.save(landed);
      assert.deepEqual([page.form(), page.said], [false, []]);
      assert.equal(reads(), 1);
      each();
    }
  });

  it("opens a new form for each press, also before the last is drawn away", async () => {
    const page = await typing(SUPERVISOR);
    await page.reopen();
    assert.deepEqual([page.words(), page.forms()], ["", 2]);
  });

  it("knows who may except as the server counts roles, here or company-wide", async () => {
    const { mayExceptPm } = await import("../src/pm-compliance-model.ts");
    const held = (here: string[], companyRole: string | null = null) =>
      mayExceptPm(
        {
          ...sampleSession,
          rolesAt: { D02: here, T01: ["Supervisor"] },
          companyRole,
        } as typeof sampleSession,
        "D02",
      );
    assert.equal(held(["Supervisor"]), true);
    assert.equal(held(["Storekeeper", "Supervisor"]), true);
    assert.equal(held(["Planner"], "Supervisor"), true);
    assert.equal(held([], "Supervisor"), true);
    assert.equal(held(["Planner", "Admin"]), false, "no other role stands in");
    assert.equal(held(["Technician"], "Admin"), false);
    assert.equal(held([]), false, "nor the role at another site");
  });

  for (const [way, from, to] of WAYS)
    it(`keeps the Admin card to the access it was refused under, ${way}`, async () => {
      const page = await typedAs(from);
      await page.read(denied);
      assert.match(page.failed()?.body, /^Ask an Admin/);
      await page.change({ accessKey: to });
      assert.equal(page.failed(), undefined, "while it is read");
      await page.read(answer(to));
      assert.deepEqual([page.failed(), page.cover()], [undefined, true]);
      await page.returns();
      await page.read(denied);
      assert.match(page.failed()?.body, /^Ask an Admin/);
      assert.equal(page.failed()?.onRetry, undefined);
    });

  it("keeps a form opened since through the extra read", async () => {
    for (const second of [withSave(BOTH), answer(BOTH)]) {
      const page = await typedAs(SUPERVISOR);
      await page.change({ accessKey: PLANNER });
      await page.change({ accessKey: BOTH });
      await page.read(answer(BOTH), 2);
      await page.open();
      await page.type("Kept for parts");
      const still = () =>
        assert.deepEqual([page.words(), page.said], ["Kept for parts", []]);
      await page.save(landed);
      still();
      assert.equal(page.cover(), false);
      assert.equal(reads(), 3, "two old ones and the extra one");
      await page.read(second, 2);
      still();
      assert.equal(page.cover(), true);
      each();
    }
  });

  it("keeps an open draft while the access is the same", async () => {
    const page = await typedAs(SUPERVISOR);
    for (let turn = 0; turn < 3; turn++)
      await page.change({ accessKey: ["p1", "Supervisor", "null"].join(":") });
    assert.equal(page.words(), "Leased out");
    assert.equal(held.length, 2, "only what was already out");
  });
});

describe("web coverage that says the right is gone, on any read (#1709)", () => {
  const may: Reply = ok(machine(1), excepted(2));
  const mayNot: Reply = () =>
    Response.json(coverageOf([machine(1), excepted(2)], false));
  const FORMS = [
    ["write", machine(1)],
    ["write", excepted(2)],
    ["withdraw", excepted(2)],
  ] as const;
  type Page = Awaited<ReturnType<typeof draft>>;
  const typing = (kind = "write", of = machine(1)) =>
    draft(undefined, SUPERVISOR, { kind, of, send: false });
  const closed = (page: Page, name = "") =>
    assert.deepEqual([page.form(), page.said], [false, []], name);
  /** Answers the save that is out, whichever way the form sends it. */
  const saved = async (page: Page, said: Reply) => {
    reply(held.find(({ method }) => method !== "GET")?.method ?? "save", said);
    await page.settle();
  };
  const clear = () => {
    unmountAll();
    held = [];
  };

  it("closes a draft kept through Planner being added", async () => {
    const page = await typing();
    await page.change({ accessKey: BOTH });
    await page.read(fresh);
    assert.equal(page.words(), "Leased out", "the same draft");
    await page.returns();
    await page.read(mayNot);
    assert.equal(page.may(), false);
    closed(page);
  });

  const WAYS: [string, (page: Page) => Promise<void>][] = [
    ["a reconnect", (page) => page.returns()],
    [
      "Try again",
      async (page) => {
        await page.returns();
        await page.read(down);
        assert.ok(page.form(), "a failed read takes nothing");
        page.failed()?.onRetry();
        await page.settle();
      },
    ],
    [
      "a return to the page",
      async (page) => {
        await page.change({ active: false });
        await page.change({ active: true });
      },
    ],
    [
      "the read after a refusal",
      async (page) => {
        await page.submit();
        await saved(page, conflict);
      },
    ],
  ];
  for (const [name, again] of WAYS)
    it(`closes the form with no change of roles: ${name}`, async () => {
      for (const [kind, of] of FORMS) {
        const page = await typing(kind, of);
        await again(page);
        assert.ok(page.form(), "a read on its way takes nothing");
        assert.equal(reads(), 1);
        await page.read(mayNot);
        closed(page, kind);
        assert.equal(reads(), 0, "and starts no read");
        await page.returns();
        await page.read(may);
        closed(page, "the right is back");
        await page.open({ kind: "write", machine: machine(1) });
        assert.deepEqual([page.form(), page.words()], [true, ""], "a new form");
        assert.equal(page.state().save, true);
        clear();
      }
    });

  it("closes a form that says who changed it first, by a later read", async () => {
    const page = await typing();
    await page.submit();
    await page.save(conflict);
    await page.read(may);
    assert.equal(page.state().notice, true);
    await page.returns();
    await page.read(mayNot);
    closed(page);
  });

  it("closes a newer form by the read after an older save", async () => {
    const page = await typing();
    await page.submit();
    await page.change({ accessKey: PLANNER });
    await page.read(mayNot);
    await page.change({ accessKey: SUPERVISOR });
    await page.read(may);
    await page.open();
    await page.save(ok(excepted(1), excepted(2)));
    assert.ok(page.form());
    assert.equal(reads(), 1);
    await page.read(() =>
      Response.json(coverageOf([excepted(1), excepted(2)], false)),
    );
    closed(page);
  });

  it("closes the form with a save out, and its late answer says nothing", async () => {
    for (const [name, said] of SAVES) {
      const page = await draft();
      await page.read(mayNot);
      closed(page, name);
      await page.save(said);
      while (reads()) await page.read(mayNot);
      closed(page, name);
      clear();
    }
  });

  it("counts only the newest answer", async () => {
    for (const newest of [may, mayNot])
      for (const first of [0, 1]) {
        const older = newest === may ? mayNot : may;
        const page = await typing();
        await page.retry();
        await page.retry();
        assert.equal(reads(), 2);
        await page.read(first ? newest : older, first);
        await page.read(first ? older : newest);
        assert.equal(page.form(), newest === may, `${first} first`);
        assert.equal(page.may(), newest === may);
        clear();
      }
    for (const to of [{ online: false }, { accessKey: BOTH }]) {
      const page = await typing();
      await page.returns();
      await page.change(to);
      await page.change({ online: true });
      await page.read(mayNot);
      assert.ok(page.form(), "an earlier life or role takes nothing away");
      await page.read(may);
      assert.ok(page.form());
      clear();
    }
  });

  for (const [name, said, stays] of [
    ["no right", mayNot, true],
    ["the right", may, true],
    ["no answer", down, true],
    // As before: coverage that is refused itself closes the form.
    ["a refusal", denied, false],
  ] as const)
    it(`lets a refused role say why until it is closed, then ${name}`, async () => {
      for (const [kind, of] of FORMS) {
        const page = await typing(kind, of);
        await page.submit();
        await saved(page, denied);
        assert.equal(reads(), 1);
        await page.read(said);
        if (stays) {
          const ends = () => {
            assert.deepEqual([page.form(), page.state().notice], [true, true]);
            assert.equal(page.state().save, true, "Close");
          };
          ends();
          assert.equal(reads(), 0);
          await page.returns();
          await page.read(mayNot);
          ends();
          await page.submit();
          assert.equal(held.length, 0, "Close sends nothing");
        }
        closed(page, kind);
        clear();
      }
    });

  it("closes a refused form too for anyone or anywhere else", async () => {
    for (const to of [{ personId: "p2" }, { siteId: "s2" }]) {
      const page = await typing();
      await page.submit();
      await page.save(denied);
      await page.read(may);
      assert.ok(page.form());
      await page.change(to);
      closed(page);
      clear();
    }
  });

  it("says why when the role is refused after other roles came", async () => {
    const page = await typing();
    await page.submit();
    await page.change({ accessKey: BOTH });
    await page.read(may);
    await page.save(denied);
    assert.equal(page.state().notice, true);
    assert.equal(reads(), 0);
    await page.returns();
    await page.read(mayNot);
    assert.deepEqual([page.form(), page.state().notice], [true, true]);
    await page.submit();
    closed(page);
  });

  it("doesn't let an older save's refused role keep a newer form", async () => {
    const page = await typing();
    await page.submit();
    await page.change({ accessKey: PLANNER });
    await page.read(mayNot);
    await page.change({ accessKey: SUPERVISOR });
    await page.read(may);
    await page.open();
    await page.save(denied);
    assert.equal(page.state().notice, false);
    await page.returns();
    await page.read(mayNot);
    closed(page);
  });
});

/**
 * A coverage answer says two things: whether this person may document
 * exceptions, and which rows there are. Rows too old to show are still the
 * latest word on the right.
 */
describe("web permission and rows, each decided by itself (#1709)", () => {
  const rows = (fresh: boolean, mayExcept: boolean): Reply => {
    const first = fresh ? excepted(1) : machine(1);
    return () =>
      Response.json(coverageOf([first, machine(2), excepted(3)], mayExcept));
  };
  const FORMS = [
    ["write", machine(2)],
    ["write", excepted(3)],
    ["withdraw", excepted(3)],
  ] as const;
  type Page = Awaited<ReturnType<typeof draft>>;
  const start = () => draft(undefined, SUPERVISOR, { send: false });
  const saves = () => held.filter(({ method }) => method !== "GET").length;
  /** Time for an answer to arrive, and no redraw. */
  const arrives = async (said: Reply) => {
    reply("GET", said);
    for (let turn = 0; turn < 8; turn++)
      await new Promise((go) => setImmediate(go));
  };
  const regain = async (page: Page) => {
    await page.change({ accessKey: PLANNER });
    await page.read(rows(false, false));
    await page.change({ accessKey: SUPERVISOR });
    await page.read(rows(false, true));
  };
  const reopen = async (page: Page) => {
    await page.change({ active: false });
    await page.change({ active: true });
  };
  /** Each leaves a draft open, a save landed and a read out from before it. */
  const WAYS: [
    string,
    (page: Page, form: () => Promise<void>) => Promise<void>,
  ][] = [
    [
      "an older save after the role came back",
      async (page, form) => {
        await page.submit();
        await regain(page);
        await form();
        await page.returns();
        await page.save(rows(true, true));
      },
    ],
    [
      "a save just before, no change of roles and a view on show",
      async (page, form) => {
        await reopen(page);
        await page.submit();
        await page.save(rows(true, true));
        assert.equal(page.form(), false);
        await form();
        assert.equal(page.may(), true, "the view is on show");
      },
    ],
  ];
  const RETRIES: [string, Reply | null][] = [
    ["true", rows(true, true)],
    ["false", rows(true, false)],
    ["old rows and true", rows(false, true)],
    ["old rows and false", rows(false, false)],
    ["failed", down],
    ["refused", denied],
    ["pending", null],
  ];
  const clear = () => {
    unmountAll();
    held = [];
  };

  for (const [way, prepare] of WAYS)
    for (const may of [true, false])
      for (const isFresh of [true, false])
        for (const [name, retry] of isFresh
          ? ([["none", null]] as [string, Reply | null][])
          : RETRIES)
          it(`${way}: ${may}, ${isFresh ? "fresh" : "old"} rows, retry ${name}`, async () => {
            for (const [kind, of] of FORMS) {
              const page = await start();
              await prepare(page, () => page.open({ kind, machine: of }));
              assert.equal(reads(), 1);
              const said = page.said.length;
              const send = page.sender();
              const unsendable = (when: string) => {
                send();
                assert.equal(saves(), 0, `${kind}: nothing is sent ${when}`);
              };
              await arrives(rows(isFresh, may));
              if (!may) unsendable("before the page is drawn again");
              await page.settle();
              assert.equal(page.form(), may, "the draft");
              assert.equal(reads(), isFresh ? 0 : 1, "one read more at most");
              if (!may) {
                unsendable("after it is");
                assert.notEqual(page.may(), true, "no action is offered");
                if (!isFresh) assert.equal(page.cover(), false, "no old rows");
              }
              if (retry) {
                if (name.endsWith("false") || name === "refused") {
                  await arrives(retry);
                  unsendable("in the turn the retry says no");
                  await page.settle();
                } else await page.read(retry);
                const yes = name.endsWith("true");
                const no = name.endsWith("false");
                assert.equal(
                  page.form(),
                  may && (yes || name === "failed"),
                  "after the retry",
                );
                assert.equal(reads(), 0, "no second retry");
                assert.equal(page.may(), yes ? true : no ? false : undefined);
                assert.equal(page.failed() !== undefined, !yes && !no);
              }
              if (!may) unsendable("at the end");
              assert.equal(page.said.length, said, "nothing is said");
              if (!may && page.may()) {
                await page.open({ kind: "write", machine: machine(2) });
                assert.deepEqual([page.form(), page.words()], [true, ""]);
                assert.equal(page.state().save, true, "a new form works");
              }
              clear();
            }
          });

  for (const isFresh of [true, false])
    it(`lets no save that was out give the right back, ${isFresh ? "with" : "without"} it in the rows`, async () => {
      for (const after of [true, false]) {
        const page = await start();
        await reopen(page);
        await page.submit();
        await page.read(rows(isFresh, false));
        assert.equal(page.form(), false);
        assert.equal(page.may(), false);
        await page.save(rows(true, true));
        assert.notEqual(page.may(), true, "its reply is not an answer to this");
        assert.equal(reads(), isFresh ? 0 : 1);
        if (!isFresh) await page.read(rows(true, after));
        assert.equal(page.may(), !isFresh && after);
        assert.equal(reads(), 0);
        assert.equal(page.form(), false);
        assert.deepEqual(page.said, []);
        clear();
      }
    });

  it("takes a denial that comes while the page is away", async () => {
    for (const isFresh of [true, false]) {
      const page = await start();
      await reopen(page);
      await page.change({ active: false });
      const send = page.sender();
      await arrives(rows(isFresh, false));
      send();
      assert.equal(saves(), 0);
      await page.settle();
      assert.equal(reads(), 0, "nothing is read for a page that is away");
      await page.change({ active: true });
      assert.equal(page.form(), false);
      assert.notEqual(page.may(), true, "the old view offers nothing");
      assert.equal(reads(), 1);
      await page.read(rows(true, true));
      assert.deepEqual([page.form(), page.may()], [false, true]);
      clear();
    }
  });

  it("keeps no form opened from rows that were just denied", async () => {
    for (const isFresh of [true, false]) {
      const page = await start();
      await reopen(page);
      await page.submit();
      await page.save(rows(true, true));
      const open = page.opener({ kind: "write", machine: machine(2) });
      await arrives(rows(isFresh, false));
      open();
      await page.settle();
      assert.equal(page.form(), false);
      while (reads()) await page.read(rows(true, true));
      assert.equal(page.form(), false);
      clear();
    }
  });

  it("sends nothing in the turn coverage itself is refused", async () => {
    for (const lost of [denied, no("not_found", 404)]) {
      const page = await start();
      await page.returns();
      const send = page.sender();
      await arrives(lost);
      send();
      assert.equal(saves(), 0);
      await page.settle();
      assert.deepEqual([page.form(), page.said], [false, []]);
      clear();
    }
  });

  it("reads once more for two saves that landed and one denial", async () => {
    for (const after of [true, false]) {
      const page = await start();
      await page.submit();
      await regain(page);
      await page.open({ kind: "write", machine: machine(2) });
      await page.type("Kept for parts");
      await page.submit();
      await regain(page);
      await page.open({ kind: "write", machine: machine(2) });
      await page.returns();
      await page.save(rows(true, true));
      await page.save(rows(true, true));
      await page.read(rows(false, false));
      assert.deepEqual([page.form(), page.cover(), reads()], [false, false, 1]);
      await page.read(rows(false, after));
      assert.deepEqual([page.may(), reads()], [after, 0]);
      assert.deepEqual([page.form(), page.said], [false, []]);
      clear();
    }
  });

  it("closes a form with its own save out on old rows, and its reply says nothing", async () => {
    for (const [name, said] of SAVES) {
      const page = await start();
      await page.submit();
      await regain(page);
      await page.open({ kind: "write", machine: machine(2) });
      await page.type("Kept for parts");
      await page.returns();
      await page.submit();
      await page.save(rows(true, true));
      await page.read(rows(false, false));
      assert.equal(page.form(), false, name);
      await page.save(said);
      await page.read(rows(true, false));
      while (reads()) await page.read(rows(true, false));
      assert.deepEqual([page.form(), page.said], [false, []], name);
      assert.equal(page.may(), false);
      clear();
    }
  });

  it("keeps a refused save's reason through a denial with old rows", async () => {
    for (const [name, retry] of RETRIES) {
      const page = await start();
      await page.submit();
      await regain(page);
      await page.open({ kind: "write", machine: machine(2) });
      await page.type("Kept for parts");
      await page.submit();
      await page.save(denied, 1);
      await page.save(rows(true, true));
      await page.read(rows(false, false));
      const ends = () =>
        assert.deepEqual(
          [page.form(), page.state().notice],
          [true, true],
          name,
        );
      ends();
      assert.equal(reads(), 1);
      if (retry) await page.read(retry);
      if (name === "refused") assert.equal(page.form(), false);
      else {
        ends();
        await page.submit();
        assert.equal(saves(), 0, "Close sends nothing");
        assert.equal(page.form(), false);
      }
      assert.deepEqual(page.said, []);
      clear();
    }
  });
});
