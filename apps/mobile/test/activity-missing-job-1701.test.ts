import assert from "node:assert/strict";
import { beforeEach, it, mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import type { PullResponse, SyncedRow } from "@hum/sync";
import { type DeviceStore, TransportError } from "@hum/sync/device";
import type { NativePlatform } from "@hum/tokens";
import type { AuditAnswer } from "../src/audit/api.ts";
import * as auditCopy from "../src/audit/copy.ts";
import { auditMemory } from "../src/audit/memory.ts";
import { type SyncLane, syncLane } from "../src/sync/lane.ts";
import { jobOn } from "./close-out-race-1725.ts";
import { platforms } from "./draw-part.ts";
import { settle } from "./phone-settings-1361-draw.ts";
import { asShipped, type Drawn, everyFrame, h } from "./render-bar.ts";
import {
  me,
  ORDER,
  openStore,
  orderRow,
  row,
  SITE,
  uuid,
} from "./route-phone-522-samples.ts";
import { hiddenBecause, messageCards } from "./shell-over-job-1725.ts";

// The open job's own Activity says the job isn't available (#1701) while a
// download decides whether it is still there (#1790): one phone's shell, job
// page, Activity, store and sync lane, as shipped. The test answers for Hum.

const TITLE = "Line 3 weekly checks";
const GONE = t("mobile.inbox.copy.notAppliedReason.gone");
const WORDS = "Bearing hums";
const PHOTO = uuid(901);
const AT = "2026-12-12T16:00:00.000Z";
const jobRows = (): SyncedRow[] => [
  orderRow(),
  row("comment", {
    id: uuid(900),
    work_order_id: ORDER,
    asset_id: null,
    request_id: null,
    purchase_order_id: null,
    body: null,
    mentions: [],
    to_requester: false,
    created_by: me.id,
    author_name: me.name,
    author_role: "Technician",
    made_at: AT,
    made_offline: false,
    created_at: AT,
  }),
  row("comment_version", {
    id: uuid(902),
    comment_id: uuid(900),
    number: 1,
    kind: "post",
    body: WORDS,
    mentions: [],
    created_by: me.id,
    author_name: me.name,
    made_at: AT,
    made_offline: false,
    created_at: AT,
  }),
  row("media", {
    id: PHOTO,
    comment_id: uuid(900),
    work_order_id: ORDER,
    kind: "photo",
    verified_at: AT,
    purged_at: null,
    created_by: me.id,
    created_at: AT,
  }),
];
const page = (rows: SyncedRow[], more = false): PullResponse => ({
  sites: [SITE],
  pages: [{ site_id: SITE, cursor: more ? "part" : "next", more, rows }],
});
const removed = () => page([orderRow({ version: 2, deleted_at: AT })]);
const refusedCursor = () =>
  new TransportError("refused", 400, "cursor_refused", [SITE]);

type Answer = PullResponse | Error;
beforeEach(() => auditMemory.clear());

async function phone(platform: NativePlatform) {
  const store: DeviceStore = openStore([]);
  store.beginSession("original");
  store.applyPull(page(jobRows()));
  let says: "has it" | "refuses" | "nothing" = "has it";
  let reads = 0;
  let writes = 0;
  let pulls = 0;
  let connection = "online";
  let waiting: ((answer: Answer) => void)[] = [];
  const answers: Answer[] = [];
  const ok = {
    kind: "ok",
    value: {
      entries: [],
      total: 2,
      nextCursor: null,
      timeZone: "UTC",
      people: [],
      activityCounts: { Status: 2 },
    },
  };
  const lane: SyncLane = syncLane({
    store,
    transport: {
      push: async () => ({ receipts: [] }) as never,
      pull: async () => {
        pulls += 1;
        const answer =
          answers.shift() ??
          (await new Promise<Answer>((done) => waiting.push(done)));
        if (answer instanceof Error) throw answer;
        return answer;
      },
    } as never,
    linkUp: true,
    active: true,
    onStatus: (status) => {
      connection = status.connection;
    },
    onSynced: () => {},
    onLost: () => {},
  });
  const api = {
    page: async () => {
      reads += 1;
      if (says === "nothing") return { kind: "unreachable" };
      return (
        says === "has it"
          ? ok
          : { kind: "refused", error: { error: "not_found" } }
      ) as AuditAnswer<never>;
    },
  };
  const access = () => ({
    api,
    scope: { server: "s", personId: me.id, siteId: SITE, access: "-|T" },
    siteName: "Line Three",
    timeZone: "UTC",
    online: connection === "online",
    maySee: true,
    writes,
    onOpenTrail: null,
    unsent: () => false,
    onGone: () => lane.sync(),
    onLost() {},
  });
  const job = await jobOn(
    { store },
    ORDER,
    {
      site: { id: SITE, code: "L3", name: "Line Three" },
      person: me,
      people: [me],
      roles: ["Technician", "Storekeeper"],
      shell: true,
      data: () => ({ audit: access() }),
      names: {
        defaultTab: "work",
        useRecordActivity: asShipped,
        ActivityPanel: asShipped,
        activityTabLabel: asShipped,
        activityCopy: auditCopy.activity,
        PhoneComments: {
          current: {
            store,
            viewer: { ...me, roles: ["Technician"] },
            siteId: SITE,
            zone: "UTC",
            write() {},
            attach: async () => ({ ok: true, media_id: "" }),
            content: (id: string) => ({ uri: `hum:${id}`, headers: {} }),
          },
        },
        Image: ({ source }: { source: { uri: string } }) =>
          h("View", { testID: "photo", uri: source.uri }),
        PhotoCamera: ({ onTaken }: { onTaken: (uri: string) => void }) =>
          h("Press", {
            label: "Take it",
            onPress: () => onTaken("file:///taken.jpg"),
          }),
      },
    },
    platform,
  );
  /** The phone draws what it holds until nothing more comes of it. */
  const hear = async () => {
    for (let turn = 0; turn < 4; turn += 1) {
      await settle();
      await job.refresh();
    }
  };
  /** Hum answers the sync that waits for it. */
  const answer = async (said: Answer) => {
    await settle();
    const [next, ...rest] = waiting;
    assert.ok(next, "no sync is waiting");
    waiting = rest;
    next(said);
    await hear();
  };
  const isOpen = () => job.drawn().parts.some(isJobPage);
  const reachable = (label: string) => {
    const drawn = job.drawn();
    const row = drawn.parts.find(
      (p) => p.props.label === label && p.props.onPress,
    );
    assert.ok(row, `no ${label}`);
    assert.equal(hiddenBecause(drawn, row), null);
  };
  return {
    store,
    job,
    lane,
    hear,
    answer,
    isOpen,
    pulls: () => pulls,
    reads: () => reads,
    waits: () => waiting.length,
    messages: () => messageCards(job.drawn()).length,
    says: (next: typeof says) => {
      says = next;
    },
    /** Opens the job, and its Activity with everything Hum confirmed. */
    async openActivity() {
      await job.press("Open the job");
      await job.press("Activity");
    },
    /** Hum refuses the Activity that is open, which starts one sync. */
    async refuse() {
      const before = pulls;
      says = "refuses";
      writes += 1;
      await hear();
      assert.equal(pulls, before + 1, "the refusal starts one sync");
      held(job.drawn());
      assert.ok(job.says().includes(auditCopy.trail.gone));
      assert.ok(isOpen());
      assert.equal(messageCards(job.drawn()).length, 0);
    },
    /** The shell is in front with one message, and nothing more happens. */
    async closedOnce() {
      assert.ok(!isOpen());
      const cards = messageCards(job.drawn());
      assert.equal(cards.length, 1);
      assert.ok(
        job.says().some((line) => line.includes(GONE)),
        job.says().join(" | "),
      );
      reachable("Open the job");
      reachable("Home");
      const was = { pulls, reads };
      await hear();
      assert.deepEqual({ pulls, reads }, was);
      assert.equal(messageCards(job.drawn()).length, 1);
      assert.ok(!isOpen());
    },
  };
}

type Part = Drawn["parts"][number];
const isJobPage = ({ type }: Part) =>
  typeof type === "function" && type.name === "WorkOrderPage";
/** What Hum had confirmed on the job, drawn anywhere. */
const confirmed = ({ parts }: Drawn) =>
  parts.filter(
    ({ type, props }) =>
      (type === "HumText" && JSON.stringify(props.children)?.includes(WORDS)) ||
      (props.testID === "photo" && props.uri === `hum:${PHOTO}`),
  ).length;
const held = (drawn: Drawn) =>
  assert.equal(confirmed(drawn), 0, "a confirmed comment or photo shows");
const shows = (drawn: Drawn) => assert.equal(confirmed(drawn), 2);
/** Every frame a phone could paint while `run` goes on. */
async function watching(run: () => Promise<unknown>) {
  const frames: { open: boolean; confirmed: number; cards: number }[] = [];
  const was = everyFrame.see;
  everyFrame.see = (frame) =>
    frames.push({
      open: frame.parts.some(isJobPage),
      confirmed: confirmed(frame),
      cards: messageCards(frame).length,
    });
  try {
    await run();
  } finally {
    everyFrame.see = was;
  }
  assert.ok(frames.length > 0);
  return frames;
}
/** How many times what is counted turns from true to false. */
const ends = (seen: boolean[]) =>
  seen.filter((now, i) => i > 0 && !now && seen[i - 1]).length;

for (const platform of platforms) {
  for (const how of ["a deleted row", "a full download that omits it"]) {
    for (const refused of [true, false])
      it(`${platform} closes the open job once on ${how}${refused ? " after Activity was refused" : ", never refused"}`, async () => {
        const p = await phone(platform);
        await p.openActivity();
        shows(p.job.drawn());
        if (refused) await p.refuse();
        else p.lane.sync();
        const frames = await watching(async () => {
          if (how === "a deleted row") return p.answer(removed());
          await p.answer(refusedCursor());
          assert.ok(p.isOpen(), "the old copy still shows");
          await p.answer(page([]));
        });
        assert.equal(ends([true, ...frames.map((f) => f.open)]), 1);
        assert.ok(!frames.at(-1)?.open);
        assert.ok(frames.every((f) => f.cards <= 1));
        if (refused) assert.ok(frames.every((f) => f.confirmed === 0));
        await p.closedOnce();
        assert.equal(p.pulls(), how === "a deleted row" ? 1 : 2);
        assert.equal(p.waits(), 0);
      });
  }

  for (const [why, error] of [
    ["no signal", () => new TransportError("no answer")],
    ["a failing server", () => new TransportError("failed", 500, "internal")],
  ] as const)
    it(`${platform} keeps a refused job open and usable through ${why}`, async () => {
      const p = await phone(platform);
      await p.openActivity();
      await p.refuse();
      const usable = async () => {
        assert.ok(p.isOpen());
        assert.equal(p.messages(), 0);
        held(p.job.drawn());
        assert.ok(p.job.says().includes(auditCopy.trail.gone));
      };
      await p.answer(error());
      await usable();
      // The lane's own retry, and no other sync.
      assert.equal(p.pulls(), 1);
      mock.timers.tick(5_000);
      await p.hear();
      assert.equal(p.pulls(), 2);
      await p.answer(error());
      await usable();
      // Its page still works, and Activity says the same when opened again.
      await p.job.press("Back to");
      assert.ok(p.job.says().some((line) => line.includes(TITLE)));
      held(p.job.drawn());
      await p.job.press("Activity");
      await usable();
      // A sync that brings nothing about the job proves nothing either way.
      // Activity asks again once Hum answers, and that refusal starts no more.
      const before = { pulls: p.pulls(), reads: p.reads() };
      p.lane.sync();
      await p.answer(page([]));
      await usable();
      assert.equal(p.pulls(), before.pulls + 1);
      assert.equal(p.waits(), 0);
      if (why === "no signal") assert.equal(p.reads(), before.reads + 1);
      p.says("nothing");
      await p.job.press("Back to");
      await p.job.press("Back to Work orders");
      assert.ok(!p.isOpen());
      assert.equal(p.messages(), 0);
      await p.openActivity();
      await usable();
    });

  for (const kept of [true, false])
    it(`${platform} holds a refused job until a redownload ${kept ? "with" : "without"} it is whole`, async () => {
      const p = await phone(platform);
      await p.openActivity();
      await p.refuse();
      p.says("nothing");
      const frames = await watching(async () => {
        await p.answer(refusedCursor());
        await p.answer(page(kept ? jobRows() : [], true));
      });
      assert.ok(frames.every((f) => f.open && !f.confirmed && !f.cards));
      assert.ok(p.job.says().includes(auditCopy.trail.gone));
      await p.answer(page([]));
      assert.equal(p.pulls(), 3);
      if (!kept) return p.closedOnce();
      assert.ok(p.isOpen());
      assert.equal(p.messages(), 0);
      assert.ok(!p.job.says().includes(auditCopy.trail.gone));
      shows(p.job.drawn());
    });

  for (const then of ["returns", "returns after the person left", "is gone"])
    it(`${platform} waits for a restore when the refused job ${then}`, async () => {
      const p = await phone(platform);
      await p.openActivity();
      await p.refuse();
      await p.answer(new TransportError("no answer"));
      p.says("nothing");
      const back = then !== "is gone";
      const frames = await watching(async () => {
        p.store.beginSession("restored");
        p.lane.sync();
        await p.hear();
        assert.ok(p.store.restorePending());
        assert.ok(!p.isOpen());
        // The first part has nothing of the job.
        await p.answer(page([], true));
        assert.ok(!p.isOpen());
        if (then === "returns after the person left") {
          await p.job.press("Home");
          await p.job.press("Work");
        }
        await p.answer(page(back ? jobRows() : [], true));
        assert.ok(p.store.restorePending());
        assert.equal(p.isOpen(), then === "returns");
        if (then === "returns") {
          await p.job.press("Activity");
          assert.ok(p.job.says().includes(auditCopy.trail.gone));
        }
      });
      assert.ok(frames.every((f) => !f.confirmed && !f.cards));
      await p.answer(page([]));
      assert.ok(!p.store.restorePending());
      if (!back) return p.closedOnce();
      assert.equal(p.messages(), 0);
      assert.equal(p.isOpen(), then === "returns");
      if (then !== "returns") await p.openActivity();
      assert.ok(!p.job.says().includes(auditCopy.trail.gone));
      shows(p.job.drawn());
    });

  for (const refused of [true, false])
    it(`${platform} keeps the words of an open comment when the job goes${refused ? " after a refusal" : ""}`, async () => {
      const p = await phone(platform);
      const typed = "Seal is worn";
      // The whole label: Android's is also how the Comments filter starts.
      const write = platform === "ios" ? "Write a comment…]" : "Comment]";
      const field = () =>
        p.job.says().find((line) => line.startsWith("Write a comment… = "));
      await p.openActivity();
      await p.job.press(write);
      await p.job.type("Write a comment…", typed);
      await p.job.press("Attach a photo");
      await p.job.press("Take it");
      const taken = () =>
        p.job.drawn().parts.filter((x) => x.props.uri === "file:///taken.jpg")
          .length;
      assert.equal(taken(), 1);
      if (refused) {
        await p.refuse();
        // A refusal leaves the sheet, its words and its photo.
        assert.equal(field(), `Write a comment… = ${typed}`);
        assert.equal(taken(), 1);
      } else p.lane.sync();
      await p.answer(removed());
      await p.closedOnce();
      assert.equal(field(), undefined);
      // The job comes back: the words are there, the photo went with the sheet.
      p.says("has it");
      p.lane.sync();
      await p.answer(page([orderRow({ version: 3 })]));
      await p.openActivity();
      await p.job.press(write);
      assert.equal(field(), `Write a comment… = ${typed}`);
      assert.equal(taken(), 0);
    });
}
