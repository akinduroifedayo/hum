import assert from "node:assert/strict";
import { test } from "node:test";
import * as session from "@hum/session";
import { timeText } from "../src/audit/model.ts";
import * as inboxCopies from "../src/inbox/copy.ts";
import * as inboxModel from "../src/inbox/model.ts";
import { type Drawn, mount } from "./render-bar.ts";

// The phone's review queue, rendered as shipped (#1121 slot 46): a count held
// because its value met the site's approval limit is not late, so its row
// and sheet say Awaiting approval and why approval is needed, while a
// genuine late entry keeps Late entry and Why it's late.

const said = (frames: Drawn[]) =>
  (frames.at(-1)?.parts ?? [])
    .map((part) => [part.props.children].flat(9))
    .filter((kids) => kids.some((kid) => typeof kid === "string"))
    .map((kids) => kids.join(""));
const props = (frames: Drawn[], name: string) =>
  (frames.at(-1)?.parts ?? []).flatMap((part) =>
    part.props[name] === undefined ? [] : [part.props[name]],
  );

const world = {
  platform: "ios",
  fontScale: 1,
  width: 390,
  sync: { kind: "synced", ago: "just-now" },
} as const;

const entry = {
  id: "22222222-2222-4222-8222-222222222222",
  site_id: "33333333-3333-4333-8333-333333333333",
  table_name: "part_movement",
  record_id: "44444444-4444-4444-8444-444444444444",
  status: "open",
  version: 1,
  late_reason: "closed",
  late_at: "2026-12-20T07:00:00.000Z",
  late_was: null,
  op: "create",
  fields: { quantity: 1 },
  change_id: "late-return",
  client_person_id: "55555555-5555-4555-8555-555555555555",
  client_name: "Dana Example",
  client_device: "phone",
  client_made_at: "2026-12-20T07:06:00.000Z",
  client_made_offline: false,
  client_received_at: "2026-12-20T07:08:00.000Z",
  resolution: null,
  resolved_by: null,
  resolved_name: null,
  resolved_at: null,
  reject_reason: null,
  pending: false,
} as const;
const item = (late_reason: string, table_name: string = entry.table_name) => ({
  id: entry.id,
  entry: {
    ...entry,
    late_reason,
    table_name,
    ...(late_reason === "count_discrepancy" && {
      table_name: "part_bin_count",
      late_was: { expected_quantity: "10.000" },
      fields: { quantity: "8.000", proposed_adjustment: "-2.000" },
    }),
  },
  record: { code: "SEAL-1", name: "Example Seal" },
  now: { state: "closed", version: 1, fields: {} },
  decision: null,
});

const stands = {
  ...session,
  ...inboxModel,
  ...inboxCopies,
  copy: inboxCopies.inboxCopy,
  timeText,
  partText: (key: string) => key,
  t: (key: string) => key,
  Section: "View",
  InfoRow: "View",
  RowPill: "View",
  RecordLine: "View",
  DecisionBar: "View",
  WideButton: "View",
  SecondaryButton: "View",
  TextInput: "View",
  RecordTag: "View",
  KindMark: "View",
  RowCode: "View",
  Heading: "View",
  Footer: "View",
  QuietLine: "View",
  MovePicker: "View",
  DocumentField: "View",
};

function row(reason: string, table?: string) {
  return mount(world, "inbox/InboxTab.tsx", "LateRow", stands).show(() => ({
    item: item(reason, table),
    reviewer: true,
    timeZone: "America/Chicago",
    onOpen: () => {},
  }));
}

function sheet(reason: string, table?: string) {
  return mount(world, "inbox/InboxTab.tsx", "LateSheet", stands).show(() => ({
    item: item(reason, table),
    now: Date.parse("2026-12-20T08:00:00.000Z"),
    reviewer: true,
    timeZone: "America/Chicago",
    show: String,
    actions: {},
    onDone: () => {},
  }));
}

const pills = (frames: Drawn[]) =>
  props(frames, "pill").map((pill) => (pill as { label: string }).label);
const sections = (frames: Drawn[]) =>
  (frames.at(-1)?.parts ?? [])
    .filter((part) => part.type === "View" && "title" in part.props)
    .map((part) => ({ title: part.props.title, foot: part.props.foot }));

test("a held count's row on the phone says Awaiting approval, never Late entry", () => {
  const held = row("count_discrepancy");
  assert.deepEqual(pills(held), [inboxCopies.inboxCopy.awaitingApproval]);
  const [label] = props(held, "label") as string[];
  assert.ok(label?.endsWith(", Awaiting approval"), label);
  assert.doesNotMatch(label ?? "", /Late entry/);

  const late = row("closed");
  assert.deepEqual(pills(late), ["Late entry"]);
  assert.ok((props(late, "label")[0] as string).endsWith(", Late entry"));
});

test("a held count's sheet on the phone says why approval is needed", () => {
  const held = sheet("count_discrepancy");
  assert.deepEqual(pills(held), ["Awaiting approval"]);
  assert.deepEqual(sections(held), [
    {
      title: "Why approval is needed",
      foot: "The value of this adjustment meets or exceeds the site’s approval limit.",
    },
  ]);
  const words = said(held).join("\n");
  assert.doesNotMatch(words, /Late entr|Why it’s late/);

  const late = sheet("closed");
  assert.deepEqual(pills(late), ["Late entry"]);
  assert.deepEqual(sections(late), [
    { title: "Why it’s late", foot: undefined },
  ]);
});

test("an expired guest's count on the phone awaits approval for its own reason", () => {
  const listed = row("access_ended", "part_bin_count");
  assert.deepEqual(pills(listed), ["Awaiting approval"]);
  const [label] = props(listed, "label") as string[];
  assert.match(label ?? "", /After access ended.*, Awaiting approval$/);

  const opened = sheet("access_ended", "part_bin_count");
  assert.deepEqual(pills(opened), ["Awaiting approval"]);
  assert.deepEqual(sections(opened), [
    {
      title: "Why approval is needed",
      foot: "Waiting for a Supervisor · guest access ended",
    },
  ]);
  const words = said(opened).join("\n");
  assert.match(words, /Arrived after Dana Example’s access ended/);
  assert.doesNotMatch(words, /Late entr|Why it’s late|approval limit/);

  // Anything else sent after access ended is still late.
  assert.deepEqual(pills(row("access_ended")), ["Late entry"]);
  assert.deepEqual(sections(sheet("access_ended")), [
    { title: "Why it’s late", foot: undefined },
  ]);
});

test("a record's banner counts late entries and held counts apart", () => {
  const records = new Map<string, { data: unknown }[]>();
  const store = {
    record: () => undefined,
    records: (table: string) => records.get(table) ?? [],
  };
  const open = (reason: string, id: string) => ({
    data: {
      ...item(reason).entry,
      route: "review_queue",
      detail: true,
      entry_op: "create",
      id,
      table_name: "work_order",
      record_id: "wo",
    },
  });
  const empty = { review: [], sent: [] } as unknown as inboxModel.Inbox;
  records.set("sync_conflict", [open("count_discrepancy", "a")]);
  assert.equal(
    inboxModel.lateOf(store as never, empty, "work_order", "wo")?.held,
    1,
  );
  records.set("sync_conflict", [
    open("count_discrepancy", "a"),
    open("closed", "b"),
  ]);
  const mixed = inboxModel.lateOf(store as never, empty, "work_order", "wo");
  assert.equal(mixed?.open, 2);
  assert.equal(mixed?.held, 1);
  const banner = (late: unknown) =>
    said(
      mount(world, "inbox/ReviewBanner.tsx", "LateBanner", stands).show(() => ({
        late,
      })),
    );
  assert.deepEqual(banner(mixed), [
    "A late entry is waiting in the review queue",
    "Awaiting approval",
  ]);
  assert.deepEqual(banner({ ...mixed, open: 1 }), ["Awaiting approval"]);
  assert.deepEqual(banner({ ...mixed, open: 2, held: 0 }), [
    "2 late entries are waiting in the review queue",
  ]);
});
