import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { t } from "@hum/i18n/mobile";
import type { Json, Receipt, SyncedRow } from "@hum/sync";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import {
  inboxCopy,
  notAppliedReason,
  notAppliedRowTitle,
} from "../src/inbox/copy.ts";
import {
  discardedWith,
  type InboxItem,
  inboxOf,
  notAppliedChoices,
} from "../src/inbox/model.ts";
import { stage } from "./draw-part.ts";
import { files, phone, ZONE } from "./inbox-1352.ts";
import { screen } from "./inbox-screen.ts";

// One Inbox with both kinds of refusal (#1734, #1701): a stop of its own and
// its restart, an answer to an inspection's finding, and a second follow-up
// with time and a stop recorded on it.

const id = (n: number) =>
  `0b000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [site, step, inspection, kept, alex, mixer, motor] = [
  1, 2, 3, 4, 5, 6, 7,
].map(id) as [string, string, string, string, string, string, string];
const at = "2026-12-07T15:52:00.000Z";

const row = (table: string, record: string, more: Record<string, unknown>) =>
  ({
    table,
    row: {
      id: record,
      site_id: site,
      created_at: at,
      deleted_at: null,
      version: 1,
      field_versions: {},
      ...more,
    },
  }) as unknown as SyncedRow;

type NotApplied = Extract<InboxItem, { kind: "not_applied" }>;

function both() {
  const store = DeviceStore.open(nodeSqliteDriver(":memory:"), () => true);
  const rows = [
    row("asset", mixer, { code: "MX-2", name: "Mixer 2", state: "active" }),
    row("asset", motor, { code: "M-304", name: "Drive motor" }),
    row("work_order", inspection, {
      code: "WO-1056",
      title: "Inspect drive motor",
      status: "approved",
      asset_id: motor,
    }),
    row("work_order", kept, {
      code: "WO-1060",
      title: "Refit guard",
      status: "approved",
      asset_id: motor,
      follow_up_step_id: step,
    }),
  ];
  const pull = (...sites: string[]) =>
    store.applyPull({
      sites,
      pages: sites.map((site_id) => ({
        site_id,
        cursor: "next",
        more: false,
        rows,
      })),
    });
  pull(site);
  const make = (table: string, fields: Record<string, Json>) =>
    store.create(table, site, fields).record_id;
  const stop = make("asset_downtime", {
    asset_id: mixer,
    work_order_id: null,
    stopped_at: "2026-12-07T14:00:00.000Z",
    restarted_at: null,
    planned: "unplanned",
    start_uncertain: false,
  });
  store.command("asset_downtime", stop, {
    kind: "downtime_restart",
    restarted_at: "2026-12-07T14:30:00.000Z",
  });
  const answer = make("checklist_finding_response", {
    work_order_id: inspection,
    result_id: id(8),
    kind: "no_action",
    reason: "Guard is on order",
    decided_at: at,
  });
  const followUp = make("work_order", {
    title: "Guard loose",
    status: "approved",
    asset_id: motor,
    follow_up_of: inspection,
    follow_up_step_id: step,
  });
  make("work_order_time", {
    work_order_id: followUp,
    person_id: alex,
    kind: "manual",
    started_at: "2026-12-07T14:00:00.000Z",
    ended_at: "2026-12-07T15:00:00.000Z",
  });
  const its = make("asset_downtime", {
    asset_id: motor,
    work_order_id: followUp,
    stopped_at: "2026-12-07T15:10:00.000Z",
    restarted_at: null,
    planned: "unknown",
    start_uncertain: true,
  });
  store.applyReceipts(
    store.outbox().map(({ change }): Receipt => {
      const no = (reason: "invalid" | "unknown_record", detail?: string) => ({
        change_id: change.change_id,
        outcome: "refused" as const,
        reason,
        ...(detail && { detail }),
      });
      if (change.record_id === stop)
        return change.op === "create"
          ? no("invalid", "downtime_asset_retired")
          : no("unknown_record");
      if (change.record_id === answer)
        return no("invalid", "checklist_finding_linked");
      if (change.record_id === followUp)
        return {
          ...no("invalid", "checklist_finding_linked"),
          accepted_id: kept,
        };
      return no("unknown_record");
    }),
  );
  const items = () =>
    inboxOf(store, site, ["Technician"], new Map(), alex).items as NotApplied[];
  return {
    store,
    pull,
    items,
    records: { stop, answer, followUp, its },
    item: (record: string, op = "create") => {
      const found = items().find(
        ({ refusal: { change } }) =>
          change.record_id === record && change.op === op,
      );
      assert.ok(found, `${op} ${record}`);
      return found;
    },
  };
}

/** What a sheet for one item says, top to bottom. */
const sheetOf = (item: NotApplied) => {
  const staged = stage("inbox/InboxTab.tsx", "NotAppliedSheet", {
    extra: phone,
    more: files,
  });
  return screen(
    staged({
      item,
      timeZone: ZONE,
      discardOnly: false,
      show: (value: unknown) => String(value),
      actions: { discard: () => {}, move: () => {}, jobsToChoose: () => [] },
      onChanged: () => {},
      leave: (go: () => void) => go(),
      onDone: () => {},
    }),
  );
};

describe("a refused stop and a refused finding in one Inbox", () => {
  it("gives each its own words, record and actions", () => {
    const { item, items, records } = both();
    assert.equal(items().length, 6);

    const stop = item(records.stop);
    assert.equal(
      notAppliedReason(stop.refusal),
      t("mobile.stops.refused.asset_retired"),
    );
    assert.equal(stop.record?.code, "MX-2");
    assert.equal(stop.move, undefined, "it goes to no job");
    assert.equal(item(records.stop, "command").record?.code, "MX-2");

    const answer = item(records.answer);
    assert.equal(
      notAppliedReason(answer.refusal),
      notAppliedReason(item(records.followUp).refusal),
    );
    assert.notEqual(
      notAppliedReason(answer.refusal),
      notAppliedReason(stop.refusal),
    );
    assert.equal(answer.record?.code, "WO-1056");
    assert.deepEqual(notAppliedChoices(answer.refusal, true), {
      correct: false,
    });

    const followUp = item(records.followUp);
    assert.deepEqual(
      followUp.move?.destinations.map((job) => job.code),
      ["WO-1060"],
    );
    assert.equal(followUp.move?.entries.length, 2, "its time and its stop");
    const its = item(records.its);
    assert.deepEqual(
      its.move?.entries.map((e) => e.change.record_id),
      [records.its],
      "never the stop of its own",
    );
    assert.equal(notAppliedRowTitle(its), "This downtime record wasn’t added");
  });

  it("shows what was entered once, in the form's words, with no ids", () => {
    const { item, records } = both();
    for (const [record, time] of [
      [records.stop, "8:00"],
      [records.its, "9:10"],
      [records.answer, "Guard is on order"],
      [records.followUp, "Guard loose"],
    ] as const) {
      const said = sheetOf(item(record));
      const heads = said.filter((line) => line === inboxCopy.whatYouEntered);
      assert.equal(heads.length, 1, said.join("\n"));
      assert.ok(
        said.some((line) => line.includes(time)),
        said.join("\n"),
      );
      assert.doesNotMatch(said.join("\n"), /[0-9a-f]{8}-|T1[45]:|_id/);
    }
    const move = inboxCopy.moveTo("WO-1060");
    const offers = (record: string) =>
      sheetOf(item(record)).some((line) => line.includes(move));
    assert.equal(offers(records.stop), false);
    assert.equal(offers(records.answer), false);
    assert.equal(offers(records.its), true);
    assert.equal(offers(records.followUp), true);
  });

  for (const lost of [false, true])
    it(`drops only what is discarded${lost ? ", after the site is lost" : ""}`, () => {
      const kinds = ["stop", "followUp", "its", "answer"] as const;
      for (const kind of kinds) {
        const { store, pull, item, records } = both();
        const drop = item(records[kind]);
        if (lost) {
          pull();
          pull();
        }
        const waiting = () =>
          store
            .notApplied()
            .map(({ change }) => change.change_id)
            .sort();
        const before = waiting();
        // An answer to a finding goes with the site, as every other change
        // does; the stops and what is on the follow-up are nowhere else.
        assert.equal(before.length, lost ? 5 : 6);
        if (!before.includes(drop.id)) continue;
        for (const change of discardedWith(drop)) store.discard(change);
        store.applyReceipts(
          store.outbox().flatMap(({ change, receipt }): Receipt[] =>
            receipt
              ? []
              : [
                  {
                    change_id: change.change_id,
                    outcome: "applied",
                    record_version: 0,
                    field_versions: {},
                    conflicts: [],
                  },
                ],
          ),
        );
        if (lost) pull();
        assert.deepEqual(
          waiting(),
          before.filter((change) => change !== drop.id),
          kind,
        );
        assert.equal(
          store.recoveries()[0]?.entries.length,
          kind === "its" ? 1 : 2,
        );
      }
    });

  it("moves the follow-up's stop to the job Hum kept, and leaves the other", () => {
    const { store, item, records } = both();
    store.moveEntries(
      item(records.followUp).move?.entries.map((e) => e.change.change_id) ?? [],
      kept,
    );
    const sent = store
      .outbox()
      .flatMap(({ change, receipt }) => (receipt ? [] : [change]));
    const moved = sent.find((change) => change.record_id === records.its);
    assert.equal(sent.length, 2);
    assert.deepEqual(moved?.fields, {
      asset_id: motor,
      work_order_id: kept,
      stopped_at: "2026-12-07T15:10:00.000Z",
      restarted_at: null,
      planned: "unknown",
      start_uncertain: true,
    });
    assert.ok(item(records.stop), "still here");
  });
});
