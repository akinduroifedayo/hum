import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { t } from "@hum/i18n/web";
import type { SimilarFix } from "@hum/session";
import { recordSectionsOf } from "../src/record-page-model.ts";
import {
  closedWithoutNotes,
  completedDay,
  noSimilarFixes,
  similarFixRows,
  similarScopeOf,
  similarVisits,
} from "../src/similar-fixes-model.ts";
import { createWorkOrdersApi } from "../src/work-orders-api.ts";
import {
  elements,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";

const { SimilarFixes } = await import("../src/work-orders/SimilarFixes.tsx");

const conveyor = { kind: "type", name: "conveyor" } as const;
const ID = "0d5b8f5e-1f0a-4a86-9d9e-5b6c7d8e9f01";
const SITE = "50000000-0000-4000-8000-000000000001";
const fix = (over: Partial<SimilarFix> = {}): SimilarFix => ({
  id: ID,
  code: "WO-1012",
  problem: "Belt slips under load",
  cause: "Worn bearing",
  remedy: "Bearing replaced",
  parts: [
    { name: "Bearing 6208", quantity: 2 },
    { name: "Shaft seal", quantity: 1 },
  ],
  worked_ms: 200 * 60_000,
  completed_at: "2026-08-12T23:30:00.000Z",
  other_asset: null,
  ...over,
});

describe("one similar past fix", () => {
  it("labels what was recorded, in the design's words", () => {
    assert.deepEqual(
      similarFixRows(fix(), conveyor).map((row) => [row.label, row.value]),
      [
        ["Cause", "Worn bearing"],
        ["Remedy", "Bearing replaced"],
        ["Parts", "2 × Bearing 6208, 1 × Shaft seal"],
        ["Time", "3 h 20 min"],
        ["Where", "This conveyor"],
      ],
    );
  });

  it("leaves out empty labels, and says when it was closed without notes", () => {
    const bare = fix({ cause: null, remedy: null, parts: [], worked_ms: 0 });
    assert.deepEqual(
      similarFixRows(bare, conveyor).map((row) => row.label),
      ["Where"],
    );
    assert.ok(closedWithoutNotes(bare));
    assert.ok(!closedWithoutNotes({ ...bare, remedy: "Belt tightened" }));
  });

  it("says where: this asset, this place, or another of the type", () => {
    const where = (
      over: Partial<SimilarFix>,
      asset: string | null,
      type?: string,
    ) =>
      similarFixRows(fix(over), similarScopeOf({ asset_id: asset }, type)).at(
        -1,
      )?.value;
    const other = { code: "C-09", name: "Conveyor C-09" };
    assert.equal(
      where({ other_asset: other }, "a", "Conveyor"),
      "C-09, same type",
    );
    assert.equal(
      where({ other_asset: { ...other, code: null } }, "a", "Conveyor"),
      "Conveyor C-09, same type",
    );
    assert.equal(where({}, "a", "AHU"), "This AHU");
    assert.equal(where({}, "a"), "This asset");
    assert.equal(where({}, null), "This location");
  });

  it("gives the day it was completed at the site, with the year", () => {
    assert.equal(completedDay(fix(), "America/Chicago"), "12 Aug 2026");
    assert.equal(completedDay(fix(), "Europe/Berlin"), "13 Aug 2026");
  });

  it("says what it looked through when it finds nothing", () => {
    assert.equal(
      noSimilarFixes(similarScopeOf({ asset_id: "a" }, "Pump")),
      "Nothing complete or closed on this pump, or on another of its type at this site.",
    );
    for (const asset_id of [null, "a"])
      assert.equal(
        noSimilarFixes(similarScopeOf({ asset_id }, undefined)),
        "Nothing complete or closed here yet.",
      );
  });
});

it("comes straight after the machine, whatever the status", () => {
  for (const status of [
    "requested",
    "approved",
    "planned",
    "scheduled",
    "in_progress",
    "on_hold",
    "complete",
    "closed",
    "cancelled",
  ] as const)
    for (const closing of [false, true]) {
      const sections = recordSectionsOf({
        status,
        closing,
        checks: 2,
        unmet: 1,
      });
      assert.equal(sections[sections.indexOf("machine") + 1], "similar");
    }
});

describe("the panel", () => {
  afterEach(unmountAll);

  const land = () => new Promise((done) => setImmediate(done));
  function open() {
    const asked: { id: string; answer: (result: unknown) => Promise<void> }[] =
      [];
    const opened: string[] = [];
    const props: Props = {
      api: {
        similarFixes: (id: string) =>
          new Promise((done) =>
            asked.push({
              id,
              answer: (result) => {
                done(result);
                return land() as Promise<void>;
              },
            }),
          ),
      },
      workOrderId: "A",
      siteId: SITE,
      scope: conveyor,
      timeZone: "America/Chicago",
      online: true,
      onOpen: (id: string) => opened.push(id),
    };
    const panel = mount(SimilarFixes as (props: Props) => unknown, props);
    panel.tree();
    return { asked, opened, panel, props };
  }
  const words = (tree: unknown) =>
    elements(tree).flatMap(({ props }) =>
      [props.children].flat().filter((child) => typeof child === "string"),
    );

  it("counts and lists what it found", async () => {
    const { asked, panel } = open();
    assert.equal(one(panel.tree(), "section").props["aria-busy"], true);
    await asked[0]?.answer({ ok: true, value: [fix()] });
    const tree = panel.tree();
    assert.equal(
      elements(tree).find((e) => e.props.className === "nq-count")?.props
        .children,
      1,
    );
    assert.equal(one(tree, "h3").props.children, "Belt slips under load");
  });

  it("makes the code the one link, to the fix's own address", async () => {
    const { asked, panel } = open();
    await asked[0]?.answer({ ok: true, value: [fix()] });
    const link = one(panel.tree(), "a").props;
    assert.equal(link.href, `/?work-order=${ID}&site=${SITE}`);
    assert.equal(link.children, "WO-1012");
    assert.ok(!elements(panel.tree()).some((e) => nameOf(e) === "button"));
  });

  it("opens in Hum on a plain click, and leaves every other click to the browser", async () => {
    const { asked, opened, panel } = open();
    await asked[0]?.answer({ ok: true, value: [fix()] });
    const click = (over: object) => {
      let prevented = false;
      one(panel.tree(), "a").props.onClick({
        button: 0,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        preventDefault: () => {
          prevented = true;
        },
        ...over,
      });
      return prevented;
    };
    for (const over of [
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
    ])
      assert.equal(click(over), false, JSON.stringify(over));
    assert.deepEqual(opened, []);
    assert.equal(click({}), true);
    assert.deepEqual(opened, [ID]);
  });

  it("says none was found only when the answer was empty", async () => {
    const { asked, panel } = open();
    await asked[0]?.answer({ ok: true, value: [] });
    assert.ok(words(panel.tree()).includes(t("web.similarFixes.none")));
  });

  for (const [why, error] of [
    ["the work order is out of reach", { error: "not_found" }],
    ["the network fails", { error: "no_connection" }],
  ] as const)
    it(`offers Try again when ${why}, never the empty words`, async () => {
      const { asked, panel } = open();
      await asked[0]?.answer({ ok: false, error });
      const tree = panel.tree();
      assert.ok(!words(tree).includes(t("web.similarFixes.none")));
      const failed = one(tree, "SectionLoadFailed").props;
      assert.equal(failed.title, "Couldn’t look for similar work");
      failed.onRetry();
      assert.equal(one(panel.tree(), "section").props["aria-busy"], true);
      await asked[1]?.answer({ ok: true, value: [fix()] });
      assert.ok(elements(panel.tree()).some((e) => nameOf(e) === "h3"));
    });

  it("drops an answer that comes after another work order was opened", async () => {
    const { asked, panel, props } = open();
    panel.update({ ...props, workOrderId: "B" });
    panel.tree();
    await asked[1]?.answer({ ok: true, value: [fix({ problem: "B's own" })] });
    await asked[0]?.answer({ ok: true, value: [fix({ problem: "A's late" })] });
    assert.equal(one(panel.tree(), "h3").props.children, "B's own");
  });
});

it("reads the server's answer, and refuses one it can't read", async () => {
  const reading = (body: unknown) =>
    createWorkOrdersApi(async (path) => {
      assert.equal(path, `/api/work-orders/${ID}/similar-fixes`);
      return Response.json(body);
    }).similarFixes(ID);
  assert.deepEqual(await reading({ fixes: [fix()] }), {
    ok: true,
    value: [fix()],
  });
  assert.equal((await reading({ fixes: [{ id: "x" }] })).ok, false);
});

describe("focus after following earlier work", () => {
  it("returns to the opened link even before the destination renders", () => {
    const visits = similarVisits();
    visits.follow("one", "two", "open", "earlier");
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(visits.replay("one", "open"), {
        order: "open",
        link: "earlier",
      });
      assert.deepEqual(visits.replay("two", "earlier"), {
        order: "earlier",
        link: null,
      });
    }
  });

  it("distinguishes Back from Forward through the same middle order", () => {
    const visits = similarVisits();
    visits.follow("one", "two", "a", "b");
    visits.follow("two", "three", "b", "c");
    assert.deepEqual(visits.replay("two", "b"), { order: "b", link: "c" });
    assert.deepEqual(visits.replay("one", "a"), { order: "a", link: "b" });
    assert.deepEqual(visits.replay("two", "b"), { order: "b", link: null });
    assert.equal(visits.replay("other", "a"), null);
  });

  it("ignores an unrelated record or a tab without entry keys", () => {
    const visits = similarVisits();
    visits.follow("one", "two", "a", "b");
    assert.equal(visits.replay("one", "other"), null);
    visits.follow(null, null, "a", "b");
    assert.equal(visits.replay(null, "a"), null);
  });
});
