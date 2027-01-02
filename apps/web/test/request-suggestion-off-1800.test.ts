import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import type {
  PrioritySetting,
  RequestSuggestion,
  SiteRequest,
  TriageDecision,
  WorkOrder,
} from "@hum/session";
import { defaultPrioritySetting } from "@hum/session";
import type { ReactElement } from "react";
import type { TriageApi, TriageFailure } from "../src/triage-api.ts";
import { asksNobody } from "./approval-asker.ts";
import {
  type Drawn,
  elements,
  type Mounted,
  mount,
  nameOf,
  one,
  unmountAll,
} from "./drive-component.ts";

// Request triage on web while an Admin withdraws Hum's suggestions (#1800):
// the page, its list and an open form, over the shipped hooks. Invented data.

const { renderToStaticMarkup } = await import("react-dom/server");
const { TriagePage } = await import("../src/requests/TriagePage.tsx");
const { createTriageApi } = await import("../src/triage-api.ts");
const { observeWrites, writeSignal } = await import("../src/api-call.ts");

const uuid = (n: number) =>
  `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [OLD, NEW, MATCH, OTHER] = [uuid(1), uuid(2), uuid(80), uuid(81)];
const waiting = (id: string, minute: number): SiteRequest => ({
  id,
  site_id: "s1",
  asset_id: null,
  location_id: "l1",
  description: `Dock leveller ${minute} stops halfway`,
  state: "sent",
  work_order_id: null,
  reject_reason: null,
  decided_at: null,
  decided_by: null,
  decided_by_name: null,
  created_at: `2026-12-21T14:${minute}:00.000Z`,
  created_by: null,
  photos: [],
});
const suggestion: RequestSuggestion = {
  id: uuid(90),
  request_id: NEW,
  request_version: 1,
  urgency: { value: "high", reason: "The dock is blocked." },
  duplicate: { work_order_id: MATCH, reason: "Both name the leveller." },
  related_request_id: OLD,
};
const order = {
  id: MATCH,
  code: "WO-0042",
  title: "Leveller lip check",
  created_at: "2026-12-20T14:00:00.000Z",
  status: "scheduled",
  priority: 3,
  asset_id: null,
  location_id: "l1",
} as unknown as WorkOrder;

const words = (tree: unknown) =>
  renderToStaticMarkup(tree as ReactElement).replace(/<[^>]+>/g, " ");

describe("request triage while suggestions are withdrawn", () => {
  const page = Object.assign(new EventTarget(), {
    body: {},
    activeElement: null as unknown,
    visibilityState: "visible",
    querySelector: () => null,
    querySelectorAll: () => [],
  });
  const names = {
    document: page,
    requestAnimationFrame: () => 0,
  };
  const was = Object.keys(names).map(
    (name) =>
      [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  beforeEach(() => {
    mock.timers.enable({ apis: ["setInterval"] });
    Object.assign(globalThis, names);
  });
  afterEach(() => {
    unmountAll();
    mock.timers.reset();
    for (const [name, old] of was)
      if (old) Object.defineProperty(globalThis, name, old);
      else Reflect.deleteProperty(globalThis, name);
  });

  /** The workbench on the newer request, which Hum suggests something for. */
  async function open() {
    const hum = {
      on: true,
      down: false,
      hold: false,
      reads: [] as string[],
      refuse: null as TriageFailure | null,
    };
    const held: (() => void)[] = [];
    const sent: TriageDecision[] = [];
    const api: TriageApi = {
      list: async () => ({
        ok: true,
        value: [waiting(OLD, 12), waiting(NEW, 20)],
      }),
      async suggest(_site, id) {
        hum.reads.push(id);
        const value = hum.on && id === NEW ? suggestion : null;
        const { down } = hum;
        if (hum.hold) await new Promise<void>((go) => held.push(go));
        return down
          ? { ok: false, error: { error: "no_connection" } }
          : { ok: true, value };
      },
      async decide(_id, decision) {
        sent.push(decision);
        return { ok: false, error: hum.refuse ?? { error: "no_connection" } };
      },
    };
    const props = {
      board: "requests",
      asker: asksNobody,
      api,
      siteId: "s1",
      siteName: "Sample Works",
      timeZone: "America/Chicago",
      orders: [order, { ...order, id: OTHER, code: "WO-0043" }],
      setting: defaultPrioritySetting as unknown as PrioritySetting,
      assets: [],
      places: [{ id: "l1", name: "Dock 3", path: null }],
      online: true,
      layout: "wide",
      narrow: false,
      filterRef: { current: null },
      drawer: { open: false, onOpen: () => {}, onClose: () => {} },
      notify: () => {},
      onDecided: () => {},
      onOpenOrder: () => {},
      initialRequestId: NEW,
    };
    const workbench = mount(TriagePage as Drawn["type"], props, () => ({
      focus: () => {},
      querySelector: () => null,
    }));
    let sheet: Mounted | undefined;
    let tree: unknown;
    let form: unknown;
    const draw = async () => {
      for (let turn = 0; turn < 6; turn += 1) {
        tree = workbench.tree();
        const found = elements(tree).find((e) => nameOf(e) === "RequestSheet");
        if (found) {
          if (sheet) sheet.update(found.props);
          else sheet = mount(found.type, found.props);
          form = sheet.tree();
        }
        await new Promise((resolve) => setImmediate(resolve));
      }
    };
    await draw();
    const part = (name: string) =>
      elements(form).filter((e) => nameOf(e) === name);
    const at = {
      hum,
      sent,
      draw,
      /** The list is read again, as it is every five seconds. */
      async poll() {
        mock.timers.tick(5_000);
        await draw();
      },
      async release() {
        for (const go of held.splice(0)) go();
        await draw();
      },
      async online(online: boolean) {
        workbench.update({ ...props, online });
        await draw();
      },
      async panel(name: "approve" | "merge" | "reject") {
        one(tree, "RequestSheet").props.onPanel(name);
        await draw();
      },
      /** What the sheet reads as. */
      sheet: () => words(form),
      /** The errors on screen. Merge's button says what to pick too. */
      alerts: () =>
        elements(form)
          .filter((e) => e.props.role === "alert")
          .map(words)
          .join("\n"),
      /** The error that isn't any field's. */
      problem: () => {
        const given = one(tree, "RequestSheet").props.problem;
        return given ? words(given) : null;
      },
      list: () =>
        elements(tree)
          .filter((e) => nameOf(e) === "RequestCard")
          .map(words),
      /** The page's own words, not those of the parts it draws. */
      page: () =>
        elements(tree)
          .flatMap((e) => [e.props.children].flat(9))
          .filter((child) => typeof child === "string")
          .join(" "),
      chosen: () => part("RadioGroup")[0]?.props.value,
      /** As the browser tells it: a radio already chosen changes nothing. */
      async pick(value: string) {
        const radio = part("Radio").find((r) => r.props.value === value);
        assert.ok(radio, `no radio ${value}`);
        radio.props.onPress?.();
        const group = part("RadioGroup")[0]?.props;
        if (group?.value !== value) group?.onChange(value);
        await draw();
      },
      async field(change: string) {
        const input = elements(form).find((e) => nameOf(e) === "Row");
        const control = input?.props.children({});
        control.props.onChange({ target: { value: change } });
        await draw();
      },
      tick: async () => {
        part("Checkbox")[0]?.props.onChange(true);
        await draw();
      },
      async submit() {
        const on = elements(form).find((e) => e.type === "form");
        on?.props.onSubmit({
          preventDefault() {},
          currentTarget: { querySelector: () => null },
        });
        await draw();
        return sent.splice(0);
      },
    };
    return at;
  }
  const SUGGESTED = /Hum.s suggestion|The dock is blocked/;
  const PRIORITY = /Priority \d · Crit/;

  it("takes it out of the list, its order and the open request", async () => {
    const on = await open();
    assert.match(on.sheet(), SUGGESTED);
    assert.match(on.list()[0] ?? "", /leveller 20[\s\S]*High/);
    on.hum.on = false;
    await on.poll();
    assert.doesNotMatch(on.sheet(), SUGGESTED);
    assert.match(on.list()[0] ?? "", /leveller 12/, "oldest first");
    assert.doesNotMatch(on.list().join(), /High|Likely/);
    assert.match(on.page(), /Oldest first/);
  });

  it("empties an urgency nobody picked, and needs a person's", async () => {
    const on = await open();
    await on.panel("approve");
    await on.field("Free the leveller");
    assert.equal(on.chosen(), "high");
    assert.match(on.sheet(), PRIORITY);
    on.hum.on = false;
    await on.poll();
    assert.equal(on.chosen(), null);
    assert.doesNotMatch(on.sheet(), PRIORITY);
    assert.deepEqual(await on.submit(), []);
    assert.match(on.sheet(), /Pick an urgency to approve/);
    await on.pick("low");
    const [sent] = await on.submit();
    assert.ok(sent?.kind === "approve");
    assert.deepEqual(
      [sent.title, sent.urgency, sent.suggestion_id],
      ["Free the leveller", "low", undefined],
    );
  });

  it("keeps the same urgency when the person picked it, and says it was theirs", async () => {
    const on = await open();
    await on.panel("approve");
    await on.pick("high");
    const [beside] = await on.submit();
    assert.deepEqual(
      [beside?.suggestion_id, beside?.own_choice],
      [suggestion.id, true],
    );
    on.hum.on = false;
    await on.poll();
    assert.equal(on.chosen(), "high");
    const [alone] = await on.submit();
    assert.ok(alone?.kind === "approve");
    assert.deepEqual(
      [alone.urgency, alone.suggestion_id, alone.own_choice],
      ["high", undefined, undefined],
    );
  });

  it("empties a target and a related request only Hum suggested, and keeps the person's", async () => {
    const on = await open();
    await on.panel("merge");
    assert.equal(on.chosen(), MATCH);
    await on.tick();
    const [both] = await on.submit();
    assert.ok(both?.kind === "merge");
    assert.deepEqual(
      [both.related_request_id, both.own_choice],
      [OLD, undefined],
    );
    on.hum.on = false;
    await on.poll();
    assert.equal(on.chosen(), null);
    assert.doesNotMatch(on.sheet(), /Also merge/);
    assert.deepEqual(await on.submit(), []);

    const own = await open();
    await own.panel("merge");
    await own.pick(MATCH);
    own.hum.on = false;
    await own.poll();
    assert.equal(own.chosen(), MATCH);
    assert.deepEqual(await own.submit(), [
      { kind: "merge", work_order_id: MATCH },
    ]);
  });

  it("explains a refused joint merge while both requests are still waiting", async () => {
    const on = await open();
    await on.panel("merge");
    await on.tick();
    on.hum.on = false;
    on.hum.refuse = { error: "related_request_unavailable" };

    const [both] = await on.submit();
    assert.ok(both?.kind === "merge");
    assert.equal(both.related_request_id, OLD);
    assert.equal(
      on.problem()?.trim(),
      "You can’t merge the two requests together. You can still merge this request.",
    );

    assert.doesNotMatch(on.sheet(), /Also merge/);
    assert.deepEqual(on.sent, [], "nothing is retried by itself");
    await on.pick(MATCH);
    assert.deepEqual(await on.submit(), [
      { kind: "merge", work_order_id: MATCH },
    ]);
  });

  it("returns when AI is back, and replaces nobody's choice", async () => {
    const on = await open();
    await on.panel("approve");
    on.hum.on = false;
    await on.poll();
    await on.pick("low");
    on.hum.on = true;
    await on.poll();
    assert.match(on.sheet(), SUGGESTED);
    assert.equal(on.chosen(), "low");
  });

  it("isn't brought back by an answer from before, and is unsure when Hum doesn't say", async () => {
    const on = await open();
    await on.panel("approve");
    on.hum.hold = true;
    await on.poll();
    on.hum.on = false;
    await on.poll();
    await on.release();
    await on.release();
    assert.equal(on.chosen(), null);
    on.hum.hold = false;
    on.hum.on = true;
    await on.poll();
    assert.equal(on.chosen(), "high");
    on.hum.down = true;
    await on.poll();
    assert.equal(on.chosen(), null);
    on.hum.down = false;
    await on.poll();
    assert.equal(on.chosen(), "high", "a failed read isn't for good");
  });

  it("checks a saved suggestion and retries one empty read on refresh and return", async () => {
    const on = await open();
    assert.deepEqual(on.hum.reads.splice(0).sort(), [OLD, NEW]);
    await on.poll();
    assert.deepEqual(on.hum.reads.splice(0), [NEW, OLD]);
    page.dispatchEvent(new Event("visibilitychange"));
    await on.draw();
    assert.deepEqual(on.hum.reads.splice(0), [NEW, OLD]);
  });

  it("drops it with no connection, until Hum has answered", async () => {
    const on = await open();
    await on.panel("approve");
    await on.online(false);
    assert.equal(on.chosen(), null);
    await on.online(true);
    assert.equal(on.chosen(), "high");
  });

  /** How often the open form says it, at its field or above its buttons. */
  const times = (text: string, of: string) => text.split(of).length - 1;
  const FORMS = [
    {
      form: "approve",
      field: "urgency",
      hums: "high",
      other: "low",
      says: "Pick an urgency to approve.",
    },
    {
      form: "merge",
      field: "work_order_id",
      hums: MATCH,
      other: OTHER,
      says: "Pick the work order to merge into.",
    },
  ] as const;
  for (const { form, field, hums, other, says } of FORMS)
    describe(`when Hum refuses to ${form} on a value only it filled in`, () => {
      /** Refused before the page had heard of the switch. */
      async function refused() {
        const on = await open();
        await on.panel(form);
        if (form === "approve") await on.field("Free the leveller");
        assert.equal(on.chosen(), hums);
        on.hum.refuse = { error: "invalid", field, problem: "required" };
        on.hum.on = false;
        on.hum.hold = true;
        assert.equal((await on.submit()).length, 1);
        return on;
      }

      it("says so once, at the field, before the suggestion's own check is back", async () => {
        const on = await refused();
        assert.equal(on.chosen(), null, "Hum's value is let go of");
        assert.equal(times(on.alerts(), says), 1);
        assert.equal(on.problem(), null);
        await on.release();
        await on.poll();
        assert.equal(on.chosen(), null);
        assert.equal(times(on.alerts(), says), 1);
        assert.deepEqual(on.sent, [], "nothing is sent by itself");
      });

      for (const [what, value] of [
        ["another", other],
        ["the same", hums],
      ] as const)
        it(`takes ${what} value the person picks, and says nothing more`, async () => {
          const on = await refused();
          await on.pick(value);
          assert.equal(times(on.alerts(), says), 0);
          assert.equal(on.chosen(), value);
          assert.deepEqual(on.sent, []);
          const [sent] = await on.submit();
          assert.ok(sent && sent.kind !== "reject");
          assert.equal(
            sent.kind === "approve" ? sent.urgency : sent.work_order_id,
            value,
          );
          // Theirs alone: no suggestion is named, so nothing needs telling apart.
          assert.equal(sent.suggestion_id, undefined);
          if (sent.kind === "approve")
            assert.equal(sent.title, "Free the leveller");
        });

      it("marks the same value as the person's once AI is back", async () => {
        const on = await refused();
        await on.pick(hums);
        on.hum.on = true;
        on.hum.hold = false;
        await on.release();
        await on.poll();
        const [sent] = await on.submit();
        assert.deepEqual(
          [sent?.suggestion_id, sent?.own_choice],
          [suggestion.id, true],
        );
      });

      it("keeps any other error through a choice", async () => {
        const on = await open();
        await on.panel(form);
        for (const error of [
          { error: "no_connection" },
          { error: "related_request_unavailable" },
          { error: "invalid", field: "title", problem: "blank" },
        ] as const) {
          on.hum.refuse = error;
          await on.submit();
          const said = on.problem();
          assert.ok(said, error.error);
          await on.pick(other);
          await on.pick(hums);
          assert.equal(on.problem(), said);
        }
      });
    });

  it("reads Hum's refusal, and its question is no write", async () => {
    const before = writeSignal.current();
    const api = createTriageApi(
      observeWrites(async (url) =>
        String(url).endsWith("/suggestion")
          ? Response.json({ suggestion: null })
          : Response.json(
              { error: "invalid", field: "work_order_id", problem: "required" },
              { status: 400 },
            ),
      ),
    );
    await api.suggest?.("s1", NEW);
    assert.equal(writeSignal.current(), before);
    assert.deepEqual(
      await api.decide(NEW, { kind: "merge", work_order_id: MATCH }),
      {
        ok: false,
        error: {
          error: "invalid",
          field: "work_order_id",
          problem: "required",
        },
      },
    );
  });
});
