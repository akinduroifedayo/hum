import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { openingPmComplianceView } from "@hum/session";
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

const { fetch } = globalThis;
let held: { method: string; reply: (said: Response) => void }[] = [];
beforeEach(() => {
  held = [];
  globalThis.fetch = (_path, init) =>
    new Promise((reply) => {
      held.push({ method: init?.method ?? "GET", reply });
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

/** The hook, with what draws from it drawn again after each answer. */
function hook(redraw: () => void = nothing) {
  let coverage = {} as ReturnType<typeof usePmCoverage>;
  let given = { may: true, siteId: "s1", active: true, online: true };
  let signedOut = 0;
  const onSignedOut = () => signedOut++;
  const drawn = mount(
    (props) => {
      coverage = usePmCoverage(props as never);
      return null;
    },
    { ...given, onSignedOut },
  );
  const settle = async () => {
    for (let turn = 0; turn < 8; turn++) {
      drawn.tree();
      redraw();
      await new Promise((go) => setTimeout(go));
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
      drawn.update({ ...given, onSignedOut });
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

describe("the web page when coverage is lost under a save (#1709)", () => {
  /** The page over the hook, with the form it opens, as a browser has them. */
  async function draft() {
    const said: string[] = [];
    let report: Mounted | undefined;
    let dialog: { drawn: Mounted; props: Props } | undefined;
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
    const part = (name: string) =>
      elements(report?.tree()).find((e) => nameOf(e) === name)?.props;
    const draw = () => {
      if (!page) return;
      report ??= mount(PmComplianceReport as Drawn["type"], props());
      report.update(props());
      const form = part("PmExceptionDialog");
      if (!form) {
        dialog?.drawn.unmount();
        dialog = undefined;
      } else if (dialog) dialog.drawn.update(form);
      else
        dialog = {
          drawn: mount(PmExceptionDialog as Drawn["type"], form),
          props: form,
        };
      dialog?.drawn.tree();
    };
    page = hook(draw);
    const live = page;
    await live.settle();
    await live.read(fresh);
    const open = async () => {
      part("PmMachinesNow")?.onExcept({ kind: "write", machine: machine(1) });
      await live.settle();
    };
    const modal = () =>
      elements(dialog?.drawn.tree()).find((e) => nameOf(e) === "Modal")?.props;
    const field = () =>
      elements(modal()?.body).find((e) => e.type === "textarea")?.props;
    await open();
    field()?.onChange({ target: { value: "Leased out" } });
    await live.change({ online: false });
    await live.change({ online: true });
    modal()?.onSubmit({
      preventDefault: nothing,
      currentTarget: { elements: [] },
      target: null,
    });
    await live.settle();
    assert.equal(held.length, 2, "a read and the save are out");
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
      words: () => field()?.value,
      form: () => part("PmExceptionDialog") !== undefined,
      failed: () => part("LoadFailed"),
      cover: () => part("PmMachinesNow") !== undefined,
      due: () => part("PmDueWork") !== undefined,
    };
  }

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
