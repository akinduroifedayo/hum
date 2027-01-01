import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/session";
import * as panel from "@hum/session";
import { heldClock } from "../../../packages/session/test/held-clock.ts";
import {
  id,
  reservationFixture,
} from "../../../packages/session/test/reservation-fixture.ts";
import { weekApi } from "../src/work-orders/week-api.ts";
import { has, pressable, said, texts } from "./inbox-screen.ts";
import { heard } from "./phone-requests-1358-draw.ts";
import {
  backlog,
  lockedRows,
  type Over,
  openWeek,
  placed,
} from "./phone-week-1359-samples.ts";
import { h, mount } from "./render-bar.ts";

// #1704: a row keeps one mark and says which kind of conflict it has. Its own
// control below it opens every conflict, with a button for each affected job.

const FILTER = "wo-1007"; // Ready, alone on Thu 17.
const LEAK = "wo-1004"; // Not ready.
const PAIR = "wo-2556"; // One of two PMs placed together.
const named = (of: string) => {
  const found = [...placed, ...backlog].find((o) => o.id === of);
  assert.ok(found);
  return {
    id: of,
    code: found.code,
    title: found.title,
    status: found.status,
    scheduled_day: found.scheduled_day,
  };
};
const overlap = (...ids: [string, string]) => ({
  kind: "overlap" as const,
  person_id: "dana",
  work_order_ids: ids,
  from: "2026-12-16T15:00:00.000Z",
  to: "2026-12-16T16:30:00.000Z",
});
const conflicts: panel.WeekConflicts = {
  time: [overlap(FILTER, LEAK), overlap(PAIR, FILTER)],
  parts: [],
  work_orders: [FILTER, LEAK, PAIR].map(named),
  people: [{ id: "dana", name: "Dana Reyes" }],
};
/** All three kinds on `of`, with two overlaps, each listed out of order. */
const mixed = (of: string): panel.WeekConflicts => ({
  ...conflicts,
  time: [
    {
      kind: "uncertain",
      person_id: "dana",
      work_order_ids: [of, FILTER],
      unknown: [{ work_order_id: FILTER, start: true, estimate: false }],
    },
    overlap(of, FILTER),
    { ...overlap(of, FILTER), from: "2026-12-16T17:00:00.000Z" },
  ],
  parts: [
    {
      part_id: "seal",
      code: "MS-40",
      name: "Mechanical seal",
      stock_unit: "each",
      short: 1,
      available: 0,
      claims: [of, FILTER].map((job, i) => ({
        reservation_id: `hold-${job}`,
        work_order_id: job,
        part_id: "seal",
        part_bin_id: "bin",
        requested: 1,
        picked: 0,
        reserved: i,
        shortage: 1 - i,
      })),
    },
  ],
});
/** The conflict words a row speaks, in its order. */
const spoken = (label: string) =>
  label.match(/Possible overlap|Overlap|Part contested/g) ?? [];
const EVERY = ["Overlap", "Part contested", "Possible overlap"];
const THU = "Thu 17 Dec, 4 / 16 h";

for (const platform of ["ios", "android"] as const) {
  const week = (over: Over = {}) => openWeek({ platform }, over);

  describe(`conflicts in the phone's week, ${platform} (#1704)`, () => {
    it("marks ready work with one word, then opens every conflict and its jobs", async () => {
      const at = await (await week({ conflicts })).tap(THU);
      const closed = heard(at.drawn).join("\n");
      assert.match(closed, /Swap the labeller belt.*Overlap/);
      assert.doesNotMatch(closed, /Dana Reyes is planned/);
      await at.tap("Show 2 conflicts, WO-1007");
      const open = heard(at.drawn).join("\n");
      assert.equal(open.match(/Dana Reyes is planned on both/g)?.length, 2);
      assert.match(open, /Hide 2 conflicts, WO-1007/);
      await at.tap("Open WO-1004, Fix the leak on the filler");
      assert.ok(at.said.includes(`(opened ${LEAK})`));
    });

    it("keeps the readiness warning first, and still opens the conflict", async () => {
      const at = await week({ conflicts });
      const row = heard(at.drawn).find(
        (l) => l.includes("Fix the leak") && !l.includes("conflict"),
      );
      assert.ok(row);
      assert.match(row, /not ready: .*Overlap/);
      await at.tap("Show 1 conflict, WO-1004");
      assert.match(heard(at.drawn).join("\n"), /Dana Reyes is planned on both/);
    });

    describe("draws one mark on a row, the first that applies", () => {
      const approved = { state: "approved" } as never;
      const waits = {
        state: "waiting",
        started_before: false,
        waits_for: { kind: "nobody" },
      } as never;
      const MARKS =
        /^(Break-in|Approved|Waiting for approval|Not ready.*|Overlap|Part contested|Possible overlap|.*on time|On time|Late here.*)$/;
      const rowOf = async (
        of: string,
        change: Partial<panel.WorkOrder>,
        over: Over = {},
        name = placed.find((o) => o.id === of)?.title ?? "",
      ) => {
        const at = await week({
          conflicts,
          orders: placed.map((o) => (o.id === of ? { ...o, ...change } : o)),
          ...over,
        });
        const row = pressable(at.drawn).find((p) =>
          String(p.props.label).includes(name),
        );
        assert.ok(row, name);
        return {
          marks: texts(at.drawn)
            .filter((p) => has(row, p))
            .map(said)
            .filter((l) => MARKS.test(l)),
          label: String(row.props.label),
        };
      };
      it("says Overlap, not Approved, on ready approved work", async () => {
        const { marks, label } = await rowOf(LEAK, {
          readiness: [],
          approval: approved,
        });
        assert.deepEqual(marks, ["Overlap"]);
        assert.match(label, /Approved.*Overlap/);
      });
      it("keeps an approval that stops the start before not ready", async () => {
        const { marks, label } = await rowOf(LEAK, { approval: waits });
        assert.deepEqual(marks, ["Waiting for approval"]);
        assert.match(label, /not ready: Parts kitted, Permit or lockout/);
      });
      it("keeps a break-in before all of them", async () => {
        const { marks, label } = await rowOf(
          LEAK,
          { approval: waits },
          { rows: lockedRows },
        );
        assert.deepEqual(marks, ["Break-in"]);
        assert.match(label, /not ready: .*break-in/);
      });
      describe("and its label still says each kind of conflict once", () => {
        const say = { conflicts: mixed(LEAK) };
        for (const [name, change, over, mark, warned] of [
          ["alone", { readiness: [] }, {}, "Overlap", /./],
          [
            "beside a quiet approval",
            { readiness: [], approval: approved },
            {},
            "Overlap",
            /Approved/,
          ],
          ["behind not ready", {}, {}, /^Not ready/, /not ready: Parts/],
          [
            "behind an approval, not ready too",
            { approval: waits },
            {},
            "Waiting for approval",
            /Waiting for approval.*not ready: Parts/,
          ],
          [
            "behind a break-in, an approval and not ready",
            { approval: waits },
            { rows: lockedRows },
            "Break-in",
            /Waiting for approval.*not ready: Parts.*break-in/,
          ],
        ] as [
          string,
          Partial<panel.WorkOrder>,
          Over,
          string | RegExp,
          RegExp,
        ][])
          it(name, async () => {
            const { marks, label } = await rowOf(LEAK, change, {
              ...say,
              ...over,
            });
            assert.equal(marks.length, 1, marks.join());
            assert.match(String(marks[0]), new RegExp(mark));
            assert.match(label, warned);
            assert.deepEqual(spoken(label), EVERY);
          });
      });
      describe("and so does a PM group's", () => {
        const missing = placed.find((o) => o.id === LEAK)?.readiness ?? [];
        for (const [name, change, mark] of [
          ["alone", {}, "Overlap"],
          ["behind not ready", { readiness: missing }, /^Not ready/],
          [
            "behind an approval, not ready too",
            { readiness: missing, approval: waits },
            "Waiting for approval",
          ],
        ] as [string, Partial<panel.WorkOrder>, string | RegExp][])
          it(name, async () => {
            const { marks, label } = await rowOf(
              PAIR,
              change,
              { conflicts: mixed(PAIR) },
              "2 PMs on one asset",
            );
            assert.equal(marks.length, 1, marks.join());
            assert.match(String(marks[0]), new RegExp(mark));
            assert.deepEqual(spoken(label), EVERY);
          });
      });
      it("still says Approved when nothing else applies", async () => {
        const { marks } = await rowOf(
          LEAK,
          { readiness: [], approval: approved },
          { conflicts: { ...conflicts, time: [] } },
        );
        assert.deepEqual(marks, ["Approved"]);
      });
    });

    it("lists a PM group's conflicts under its row and in its sheet", async () => {
      const at = await week({ conflicts });
      const lines = heard(at.drawn);
      assert.ok(
        lines.some(
          (l) => l.includes("2 PMs on one asset") && /Overlap/.test(l),
        ),
      );
      await at.tap("Show 1 conflict, Case Sealer CS-3");
      assert.match(
        heard(at.drawn).join("\n"),
        /Open WO-1007, Swap the labeller belt/,
      );
    });

    it("says when conflicts weren't checked, and asks again only online", async () => {
      const failed = await week({ conflictsNote: "failed" });
      const text = heard(failed.drawn).join("\n");
      assert.match(
        text,
        new RegExp(panel.weekConflictWords.unchecked("failed")),
      );
      await failed.tap("Try again");
      assert.deepEqual(failed.asked.at(-1), ["check for conflicts again"]);
      const offline = heard((await week({ conflictsNote: "offline" })).drawn);
      assert.ok(
        offline.some((l) =>
          l.includes(panel.weekConflictWords.unchecked("offline")),
        ),
      );
      assert.ok(!offline.includes("[Try again]"));
    });
  });

  describe(`Fill shortage on the phone, ${platform} (#1704)`, () => {
    const HELD = "00000000-0000-4000-8000-0000000000a1";
    const short = () => {
      const host = reservationFixture();
      const [line] = host.source.lines ?? [];
      assert.ok(line);
      host.source.lines = [
        { ...line, requested: 1, reserved: 0, picked: 0, shortage: 1 },
      ];
      const sent: panel.ReviewedShortageFill[] = [];
      const jobs = (pump: number, vent: number) =>
        [
          [id(3), HELD, vent],
          [id(1), line.id, pump],
        ].map(([job, of, reserved]) => ({
          id: job,
          readiness: panel.readinessOf({
            parts_kitted: { met: Number(reserved) > 0 },
          }),
          reservations: [
            {
              ...line,
              id: of,
              work_order_id: job,
              requested: 1,
              picked: 0,
              reserved,
              shortage: 1 - Number(reserved),
            },
          ],
        }));
      host.source.fills = {
        failed: false,
        reread: () => Promise.reject(Error("not asked")),
        sources: [
          {
            demand_id: line.id,
            source_id: HELD,
            part_bin_id: line.part_bin_id,
            reserved: 1,
            quantity: 1,
            work_order: { id: id(3), code: "WO-2", title: "Repair vent" },
          },
        ],
        preview: async () =>
          ({
            work_orders: jobs(1, 0),
            before: { work_orders: jobs(0, 1) },
            review_token: "a".repeat(64),
          }) as never,
        commit: async (command) => {
          sent.push(command);
          return "saved";
        },
        outcome: async () => "unknown",
      };
      return { host, sent };
    };
    const screen = (host: ReturnType<typeof reservationFixture>, more = {}) => {
      const tree = mount(
        {
          platform,
          fontScale: 1,
          width: 375,
          sync: { kind: "synced", ago: "just-now" },
        },
        "work-orders/PartsRequired.tsx",
        "PartsRequired",
        {
          ...panel,
          t,
          TextButton: "Press",
          PrimaryButton: "Press",
          Choice: "Press",
          Modal: "View",
          KeyboardRoom: "View",
          SheetHeader: "View",
          ScrollView: "View",
          PinnedActionBar: "View",
          PinnedBarScope: ({
            bar,
            children,
          }: {
            bar: unknown;
            children: () => unknown;
          }) => h("View", { children: [bar, children()] }),
        },
      );
      const draw = () => {
        const frames = tree.show(() => ({ ...host, ...more }));
        const parts = frames.at(-1)?.parts.map((p) => p.props) ?? [];
        for (const frame of frames) frame.root.freeRecursive();
        return parts;
      };
      const button = (label: string) =>
        draw().find(
          (p) =>
            (p.accessibilityLabel ?? p.label) === label &&
            typeof p.onPress === "function",
        );
      const press = (label: string) => {
        const found = button(label);
        assert.ok(found && !found.disabled, label);
        (found.onPress as () => void)();
      };
      return { draw, button, press, unmount: tree.unmount };
    };
    const FILL = "Fill shortage of Filter";
    const tick = () => new Promise<void>((done) => setImmediate(done));

    it("reviews both jobs before it sends, and links to the other one", async () => {
      const { host, sent } = short();
      let opened = "";
      host.open = (job) => {
        opened = job;
      };
      const clock = heldClock();
      const at = screen(host);
      try {
        at.press(FILL);
        const choice = at
          .draw()
          .find((p) => typeof p.onChange === "function" && !p.onPress);
        if (choice) (choice.onChange as (v: string) => void)(HELD);
        at.press(t("session.shortage-fill.review"));
        await tick();
        const text = JSON.stringify(at.draw());
        assert.match(text, /WO-1/);
        assert.match(text, /WO-2/);
        assert.match(text, /Before/);
        assert.match(text, /After/);
        assert.equal(sent.length, 0);
        const link = at
          .draw()
          .find((p) =>
            String(p.accessibilityLabel ?? "").includes("Open WO-2"),
          );
        assert.ok(link && typeof link.onPress === "function");
        // A review can't be confirmed until it has been up for 600 ms.
        clock.pass(panel.REVIEW_HOLD_MS);
        at.press(t("session.shortage-fill.title"));
        await tick();
        assert.equal(sent[0]?.source_id, HELD);
        assert.equal(sent[0]?.quantity, 1);
        link.onPress();
        assert.equal(opened, id(3));
      } finally {
        at.unmount();
        clock.restore();
      }
    });

    it("isn't offered when the web alone may change either job's parts", () => {
      for (const job of [id(1), id(3)]) {
        const at = screen(short().host, { webOnly: new Set([job]) });
        try {
          assert.equal(at.button(FILL), undefined);
        } finally {
          at.unmount();
        }
      }
    });
  });
}

describe("the phone's conflicts call (#1704)", () => {
  const ask = (body: unknown) => {
    const urls: string[] = [];
    const api = weekApi("https://hum.example.test", "t0ken", "site", {
      fetch: async (url: string) => {
        urls.push(url);
        return Response.json(body);
      },
    } as never);
    return { urls, answer: api.conflicts("2026-12-14") };
  };
  it("reads the week, and an answer it can't read isn't an all-clear", async () => {
    const good = ask(conflicts);
    assert.deepEqual(await good.answer, { kind: "ok", value: conflicts });
    assert.match(good.urls[0] ?? "", /\/weeks\/2026-12-14\/conflicts$/);
    assert.notEqual(
      (await ask({ ...conflicts, people: [] }).answer).kind,
      "ok",
    );
  });
});
