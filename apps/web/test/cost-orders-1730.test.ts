import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { LabourView } from "@hum/session";
import { parseCostPageAnswer } from "@hum/session/cost-page";
import {
  answerOf,
  withoutLabour,
} from "../../../packages/session/test/cost-page-fixture.ts";
import {
  type CostReportRead,
  useCostReport,
} from "../src/reports/cost/useCostReport.ts";
import { askSessionStatus } from "../src/session-check.ts";
import { createWorkOrdersApi } from "../src/work-orders-api.ts";
import { mount, unmountAll } from "./drive-component.ts";

// Every order in which a Cost read, an export, session checks and a read of
// the site's labour setting can be asked, answered and arrive while the
// reader's access changes (#1730). The hook, its store, the check and
// `settle` are the real ones. Simulated: the server, which answers each
// question with an access that was in force while it was out; the network,
// which delivers in any order; and the press of `Export CSV`.

const SITE = "0c000000-0000-4000-8000-000000000001";
type Access = { stamp: string; labour: LabourView } | "refused";
type Kind = "read" | "export" | "check" | "setting";
/** The accesses a reader has had, oldest first. The tab opens with the first. */
const shut = (stamp: string): Access => ({ stamp, labour: "none" });
const open = (stamp: string): Access => ({ stamp, labour: "cost" });
/** And may know which hours have no rate, so they get a comparison too. */
const knows = (stamp: string): Access => ({ stamp, labour: "missing_rates" });

const few = (key: string, value: unknown) =>
  key === "postings" ? (value as unknown[]).slice(0, 2) : value;
const bodies = {
  none: JSON.stringify(withoutLabour(), few),
  cost: JSON.stringify(answerOf(), (key, value) =>
    key === "states_missing_rates" || key === "worked_ms"
      ? undefined
      : few(key, value),
  ),
  missing_rates: JSON.stringify(answerOf(), few),
};
/** An answer's own number is its definition, so what is drawn or saved says which it was. */
const bodyOf = (labour: LabourView, n: number) => {
  const body = JSON.parse(bodies[labour]);
  body.current.definition = `answer ${n}`;
  return body;
};
assert.equal(
  parseCostPageAnswer(bodyOf("none", 7)).current.definition,
  "answer 7",
);

interface Asked {
  kind: Kind;
  at: number;
  /** The newest access the tab had heard of by then, so Hum's answer is no older. */
  since: number;
  /** Asked by the page or an export itself, not by what the test does. */
  own: boolean;
  state?: number;
  arrived?: number;
  answer: (status: number, body: unknown, headers?: HeadersInit) => void;
}

const fetched = globalThis.fetch;
beforeEach(() => {
  const page = Object.assign(new EventTarget(), {
    visibilityState: "visible",
    querySelector: () => null,
    querySelectorAll: () => [],
  });
  Object.assign(globalThis, { document: page, window: new EventTarget() });
});
afterEach(() => {
  unmountAll();
  globalThis.fetch = fetched;
  Reflect.deleteProperty(globalThis, "document");
  Reflect.deleteProperty(globalThis, "window");
});
const onSignedOut = () => {};
/** Lets everything that was answered be taken. */
const settled = () => new Promise<void>((done) => setImmediate(done));

/** One tab under one order. `pick` says which of `n` things happens next. */
async function run(
  states: readonly Access[],
  tokens: readonly Kind[],
  pick: (n: number) => number,
) {
  unmountAll();
  const broken = new Set<string>();
  const asked: Asked[] = [];
  const log: string[] = [];
  let tick = 0;
  let heard = 0;
  let own = true;
  let kind: Kind = "read";
  // The rule in words, kept apart from the code: when a conflict was last
  // heard, and the access agreed on since, if any.
  let conflict = 0;
  let agreed: { state: number; since: number } | null = null;
  const met = new Set<number>();
  function hearRule(one: Asked, state: number, access: Access) {
    const at = one.arrived ?? 0;
    const was = agreed && (states[agreed.state] as Access);
    if (one.kind === "setting") {
      // It has no stamp: it can raise a doubt, and never settles one.
      if (was === "refused" || access === "refused") return;
      if (was?.labour === access.labour) return;
      conflict = at;
      agreed = null;
      return;
    }
    const news = access === "refused" || !met.has(state);
    met.add(state);
    const settles = agreed === null || was === "refused";
    if (access === "refused") {
      conflict = at;
      agreed = { state, since: at };
    } else if (settles && one.at > conflict) {
      if (was === "refused") conflict = at;
      agreed = { state, since: at };
    } else if (news && agreed?.state !== state) {
      const dated = agreed !== null && !settles && one.at > agreed.since;
      conflict = at;
      if (was !== "refused") agreed = dated ? { state, since: at } : null;
    }
  }
  globalThis.fetch = ((url: string) =>
    new Promise((resolve) => {
      const path = String(url);
      const is: Kind = path.startsWith("/api/session/status")
        ? "check"
        : path.includes("cost-report")
          ? own
            ? "read"
            : kind
          : "setting";
      asked.push({
        kind: is,
        at: ++tick,
        since: heard,
        own,
        answer: (status, body, headers) =>
          resolve({
            status,
            ok: status < 300,
            headers: new Headers(headers),
            json: async () => body,
          } as Response),
      });
      log.push(`${is} ${asked.length - 1} asked`);
    })) as typeof fetch;

  let report: CostReportRead | undefined;
  const shell = mount(() => {
    report = useCostReport({
      may: true,
      siteId: SITE,
      accessKey: "supervisor",
      seesLabour: false,
      active: true,
      online: true,
      opening: null,
      onSignedOut,
    });
    return null;
  }, {});
  const now = () => {
    shell.tree();
    assert.ok(report);
    return report;
  };
  /** Nothing drawn or saved may be older than anything this tab has heard. */
  const judge = (value: { current: { definition: string } }, how: string) => {
    const from = asked[Number(value.current.definition.slice(7))];
    assert.ok(from);
    if ((from.state ?? 0) < heard)
      broken.add(`b: ${how} though newer was heard`);
    if (from.at <= conflict && from.arrived !== conflict)
      broken.add(`a: ${how} though asked before a conflict was heard`);
  };
  const look = () => {
    const { shown } = now();
    if (shown) judge(shown.value, "drawn");
    if (heardState() === "refused" && shown)
      broken.add("a: drawn when refused");
  };
  const heardState = () => (agreed === null ? null : states[agreed.state]);
  const saved: number[] = [];
  const exports: { done: boolean }[] = [];

  async function ask(what: Kind) {
    own = false;
    kind = what;
    if (what === "read") {
      now().retry();
      now();
    } else if (what === "export") {
      const file = { done: false };
      exports.push(file);
      void now()
        .settle()
        .then((value) => {
          file.done = true;
          if (!value) return;
          judge(value, "saved");
          saved.push(exports.indexOf(file));
        });
    } else if (what === "check")
      void askSessionStatus(new AbortController().signal);
    else void createWorkOrdersApi().timeCategories(SITE);
    own = true;
    await settled();
    look();
  }
  /** Hum's answer arrives, given under `state`. */
  async function arrive(n: number, state: number) {
    const one = asked[n] as Asked;
    const access = states[state] as Access;
    one.state = state;
    one.arrived = ++tick;
    log.push(`${one.kind} ${n} arrives, from ${state}`);
    hearRule(one, state, access);
    if (one.kind !== "setting") heard = Math.max(heard, state);
    else if (access !== "refused") {
      // The setting only says what labour is open, so it dates only that.
      const level = access.labour;
      const older = states.findLastIndex(
        (was, i) => i < state && was !== "refused" && was.labour !== level,
      );
      if (older >= 0) heard = Math.max(heard, older + 1);
    }
    if (one.kind === "check")
      one.answer(204, null, {
        "x-hum-labour": access === "refused" ? access : access.labour,
        ...(access !== "refused" && { "x-hum-cost-access": access.stamp }),
      });
    else if (access === "refused") one.answer(404, { error: "not_found" });
    else if (one.kind === "setting")
      one.answer(200, {
        labour_cost_open: access.labour === "cost",
        version: 2,
        categories: [],
        name_keys: {},
      });
    else
      one.answer(200, bodyOf(access.labour, n), {
        "x-hum-cost-access": access.stamp,
      });
    await settled();
    now();
    await settled();
    look();
  }
  const waiting = () =>
    asked.flatMap((one, n) => (one.arrived === undefined ? [n] : []));

  now();
  await arrive(0, 0);
  const first = now().shown;
  assert.ok(first, "opened");
  const left = [...tokens];
  while (left.length > 0 || waiting().some((n) => !asked[n]?.own)) {
    const steps: (() => Promise<void>)[] = [];
    for (const what of new Set(left))
      if (what !== "export" || now().shown)
        steps.push(() => {
          left.splice(left.indexOf(what), 1);
          return ask(what);
        });
    for (const n of waiting())
      for (let s = asked[n]?.since ?? 0; s < states.length; s++)
        if (asked[n]?.kind !== "setting" || states[s] !== "refused")
          steps.push(() => arrive(n, s));
    // No figures to export and nothing on its way: the button stays off.
    if (steps.length === 0) break;
    await steps[pick(steps.length)]?.();
  }
  // Access is steady from here: Hum gives every answer under the last one.
  const last = states.length - 1;
  const drain = async () => {
    for (let n = waiting()[0], i = 0; n !== undefined; n = waiting()[0]) {
      if (++i > 30) return void broken.add("e: it never stops asking");
      await arrive(n, last);
    }
  };
  await drain();
  const before = asked.length;
  await ask("check");
  await drain();
  const reads = asked.length - before - 1;
  if (reads > 1) broken.add(`c: ${reads} reads once steady`);
  const end = now();
  const stamp = asked[Number(end.shown?.value.current.definition.slice(7))];
  if (states[last] === "refused") {
    if (end.may || end.shown) broken.add("c: not refused in the end");
  } else if (!end.may || stamp?.state !== last)
    broken.add("c: not the true figures in the end");
  if (exports.some((file) => !file.done)) broken.add("e: a file never ends");
  const settledAt = asked.length;
  const drawn = end.shown;
  await ask("check");
  await drain();
  if (asked.length !== settledAt + 1 || now().shown !== drawn)
    broken.add("d: an unchanged check did something");
  return {
    broken,
    log,
    saved,
    exports: exports.length,
    reads: asked.filter((one) => one.kind === "read" || one.kind === "export")
      .length,
    drew: first === now().shown,
  };
}

/** Runs every order there is, by counting through the choices. */
async function every(
  states: readonly Access[],
  tokens: readonly Kind[],
  each: (order: Awaited<ReturnType<typeof run>>) => void,
) {
  const path: [at: number, of: number][] = [];
  let orders = 0;
  do {
    let depth = 0;
    const order = await run(states, tokens, (n) => {
      path[depth] ??= [0, n];
      return path[depth++]?.[0] ?? 0;
    });
    path.length = depth;
    orders += 1;
    each(order);
    while (path.length > 0) {
      const top = path[path.length - 1] as [number, number];
      if (++top[0] < top[1]) break;
      path.pop();
    }
  } while (path.length > 0);
  return orders;
}

const TOKENS: readonly Kind[] = ["read", "export", "check"];
const CASES: Record<string, [readonly Access[], readonly Kind[]]> = {
  "access lost and given back unheard": [[shut("s1"), shut("s2")], TOKENS],
  "the same, with two checks": [
    [shut("s1"), shut("s2")],
    ["export", "check", "check"],
  ],
  "two exports": [
    [shut("s1"), shut("s2")],
    ["export", "export", "check"],
  ],
  "labour closed": [[open("s1"), shut("s2")], TOKENS],
  "labour opened": [[shut("s1"), open("s2")], TOKENS],
  "a comparison lost": [
    [knows("s1"), open("s2")],
    ["export", "check"],
  ],
  "a comparison gained": [
    [open("s1"), knows("s2")],
    ["export", "check"],
  ],
  "access lost": [[open("s1"), "refused"], TOKENS],
  "access lost, then given back": [
    [shut("s1"), "refused", shut("s3")],
    ["export", "check"],
  ],
  "changed twice": [
    [shut("s1"), shut("s2"), shut("s3")],
    ["read", "check"],
  ],
  "labour closed, then opened": [
    [open("s1"), shut("s2"), open("s3")],
    ["export", "check"],
  ],
  "labour closed, with Home's setting": [
    [open("s1"), shut("s2")],
    ["export", "check", "setting"],
  ],
};

describe("every order of Cost's questions and answers", () => {
  let all = 0;
  for (const [name, [states, tokens]] of Object.entries(CASES))
    it(`keeps nothing it can't date: ${name}`, async (t) => {
      const failed = new Map<string, { orders: number; example: string[] }>();
      let bad = 0;
      let most = 0;
      const orders = await every(states, tokens, ({ broken, log, reads }) => {
        most = Math.max(most, reads);
        if (broken.size > 0) bad += 1;
        for (const why of broken) {
          const was = failed.get(why);
          failed.set(why, {
            orders: (was?.orders ?? 0) + 1,
            example:
              was && was.example.length <= log.length ? was.example : [...log],
          });
        }
      });
      all += orders;
      t.diagnostic(`${orders} orders, ${bad} broken, at most ${most} reads`);
      assert.deepEqual(Object.fromEntries(failed), {});
      assert.ok(most <= 12, `${most} reads`);
    });

  it("does nothing extra in any order while access stays", async (t) => {
    let orders = 0;
    for (const state of [shut("s1"), open("s1")])
      orders += await every(
        [state],
        ["read", "export", "check", "setting"],
        ({ broken, log, reads, saved, exports }) => {
          assert.deepEqual([...broken], [], log.join("\n"));
          assert.equal(reads, 3, log.join("\n"));
          assert.equal(saved.length, exports, log.join("\n"));
        },
      );
    t.diagnostic(`${orders} orders; ${all + orders} in all`);
  });
});
