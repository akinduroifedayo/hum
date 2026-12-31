import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { defaultCloseOutSetting } from "@hum/session";
import {
  type Drawn,
  elements,
  type Mounted,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";
import { fakeTab } from "./fake-tab.ts";

fakeTab();
Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
Object.assign(globalThis, {
  requestAnimationFrame: (run: () => void) => setImmediate(run),
});
const { GuestShell } = await import("../src/guest/GuestShell.tsx");
const { closeOutCopy: words } = await import("../src/close-out-copy.ts");
const { unsavedDraft } = await import("../src/unsaved-draft.ts");

// A contractor guest's `Save for later`, then Complete or a later visit, on a
// Breakdown (#1725). Sample: a casing that leaks.

const WO = "a0000000-0000-4000-8000-00000000000a";
const SITE = "50000000-0000-4000-8000-000000000001";
const land = () => new Promise((done) => setImmediate(done));
const leaking = { key: "leaking", text: "Leaking" };
const wear = { key: "wear", text: "Wear" };
const replaced = { key: "replaced_part", text: "Replaced part" };
const casing = { kind: "entry", key: "casing", text: "Casing" };
const NOTE = "Seal weeps when hot";

type Answer = { ok: boolean; value?: Props; error?: { error: string } };
const DOWN: Answer = { ok: false, error: { error: "no_connection" } };

const entry = (kind: string, at: string) => ({
  id: at,
  person_id: "g1",
  person_name: "Noor Haddad",
  kind,
  work_order_id: WO,
  started_at: kind === "start" ? at : null,
  ended_at: kind === "stop" ? at : null,
  hold_id: null,
  stop_reason: null,
  created_at: at,
});

/** Hum with one Breakdown under way, holding the close-out as the server does. */
function hum() {
  let status = "in_progress";
  /** Counts each change to the work order itself, which a timer isn't. */
  let version = 1;
  const time = [
    entry("start", "2026-12-30T08:00:00.000Z"),
    entry("stop", "2026-12-30T09:00:00.000Z"),
  ];
  let closeout: Props | null = null;
  /** Detail reads wait here while `hold` is on. */
  const waiting: ((answer?: Answer) => void)[] = [];
  const at = {
    hold: false,
    /** The next call of this name gets this answer, and Hum does nothing. */
    fail: {} as Record<string, Answer | undefined>,
    /** Runs while a PATCH is on its way. */
    during: null as null | (() => void),
    patches: [] as Props[],
    get stored() {
      return closeout;
    },
    get status() {
      return status;
    },
    waiting,
    /** A supervisor sends the work back, or the guest completes it. */
    become(next: string) {
      status = next;
      version += 1;
    },
    /** Someone else types on the same close-out. */
    write(changes: Props) {
      closeout = {
        id: WO,
        site_id: SITE,
        problem: null,
        cause: null,
        remedy: null,
        parts_used: null,
        note: null,
        component: null,
        confirmed_at: null,
        ...closeout,
        ...structuredClone(changes),
        version: (closeout?.version ?? 0) + 1,
      };
    },
    now: (): Answer => ({
      ok: true,
      value: structuredClone({
        work_order: {
          id: WO,
          site_id: SITE,
          asset_id: "c14",
          code: "WO-0008",
          title: "Pump casing leaks",
          work_type: "breakdown",
          status,
          version,
          description: null,
        },
        media: [],
        time,
        holds: [],
        late_closeout: [],
        closeout,
      }),
    }),
  };
  const failed = (call: string) => {
    const answer = at.fail[call];
    at.fail[call] = undefined;
    return answer;
  };
  const list = (...picks: { key: string; text: string }[]) =>
    picks.map(({ key, text }) => ({
      key,
      name: text,
      retired_at: null,
      retired_by: null,
    }));
  const works = {
    async detail() {
      const answer = failed("detail") ?? at.now();
      // A read takes longer than a redraw.
      await land();
      await land();
      return at.hold
        ? new Promise<Answer>((done) =>
            waiting.push((later = answer) => done(later)),
          )
        : answer;
    },
    async editCloseOut(_: string, changes: Props) {
      const no = failed("edit");
      if (no) return no;
      at.patches.push(structuredClone(changes));
      // Hum trims a note, as the server does.
      at.write(
        typeof changes.note === "string"
          ? { ...changes, note: changes.note.trim() }
          : changes,
      );
      const answer = at.now();
      at.during?.();
      return answer;
    },
    async confirmCloseOut() {
      const no = failed("confirm");
      if (no) return no;
      at.write({ confirmed_at: "2026-12-30T09:05:00.000Z" });
      return at.now();
    },
    async move() {
      const no = failed("move");
      if (no) return no;
      at.become("complete");
      return at.now();
    },
    async logTime(_: string, { kind }: { kind: string }): Promise<Answer> {
      const no = failed("logTime");
      if (no) return no;
      time.push(entry(kind, `2026-12-30T10:0${time.length}:00.000Z`));
      return at.now();
    },
  };
  const guests = {
    work: async () => ({ ok: true, value: { work_orders: [] } }),
    closeOutSetting: async () => ({
      ok: true,
      value: {
        ...defaultCloseOutSetting,
        lists: {
          ...defaultCloseOutSetting.lists,
          breakdown: {
            problem: list(leaking, { key: "noisy", text: "Noisy" }),
            cause: list(wear),
            remedy: list(replaced),
          },
        },
        components: list(casing),
      },
    }),
  };
  return Object.assign(at, { works, guests });
}

/** The guest's work order page as the browser keeps it: one editor per key. */
async function open(server: ReturnType<typeof hum>) {
  const shell = mount(GuestShell as Drawn["type"], {
    session: {
      guest: { ends_on: "2027-01-15" },
      person: { id: "g1", name: "Noor Haddad", email: "noor@example.test" },
      sites: [{ id: SITE, code: "D02", name: "Plant", time_zone: "UTC" }],
      rolesAt: {},
      currentSiteCode: "D02",
    },
    personId: "g1",
    guests: server.guests,
    works: server.works,
    onSignOut: () => {},
  });
  one(shell.tree(), "Today").props.onOpen(WO);
  const { type, props } = one(shell.tree(), "Work");
  const work = mount(type, props);
  let editor: { key: unknown; at: Mounted } | null = null;
  const drawn = () => {
    const found = elements(work.tree()).find(
      (e) => nameOf(e) === "CloseOutEditor",
    ) as (Drawn & { key: unknown }) | undefined;
    if (!found) {
      editor = null;
      return null;
    }
    const same = editor?.key === found.key ? editor : null;
    same?.at.update(found.props);
    editor = same ?? { key: found.key, at: mount(found.type, found.props) };
    return editor.at.tree();
  };
  const settled = async () => {
    for (let i = 0; i < 12; i++) {
      drawn();
      await land();
    }
    return drawn();
  };
  const field = (label: string) => {
    const tree = drawn();
    assert.ok(tree, "the form is on screen");
    const id = elements(tree).find(
      (e) => e.type === "label" && [e.props.children].flat().join("") === label,
    )?.props.htmlFor;
    const found = elements(tree).find(
      (e) => e.props.id === id && e.type !== "label",
    );
    assert.ok(found, `no ${label}`);
    return found;
  };
  const set = (label: string, value: string) => {
    field(label).props.onChange({ target: { value } });
    drawn();
  };
  const COMPONENT = words.optionalLabel("Failed component");
  const NOTES = words.optionalLabel(words.note);
  const button = (text: string) => {
    const found = elements(drawn()).find(
      (e) => e.type === "button" && [e.props.children].flat().includes(text),
    );
    assert.ok(found, `no ${text} button`);
    return found;
  };
  await settled();
  return {
    settled,
    press: async (text: string) => {
      button(text).props.onClick();
      await settled();
    },
    tap: (text: string) => button(text).props.onClick(),
    /** Presses the page's own timer button. */
    timer: (text: string) => {
      const found = elements(work.tree()).find(
        (e) => e.type === "button" && e.props.children === text,
      );
      assert.ok(found, `no ${text} button`);
      found.props.onClick();
    },
    /** What the page offers to press: the form, and the timer as it stands. */
    get offers() {
      return elements(work.tree())
        .filter(
          (e) =>
            nameOf(e) === "CloseOutEditor" ||
            (e.type === "button" && /my timer$/.test(e.props.children)),
        )
        .map((e) => (e.type === "button" ? e.props.children : words.heading));
    },
    /** The page reads the work order again, as a refusal makes it. */
    reload: async () => {
      one(work.tree(), "CloseOutSummary").props.onRefused();
      await settled();
    },
    work: () => work.tree(),
    problem: (v: string) => set("Problem", v),
    cause: (v: string) => set("Cause", v),
    remedy: (v: string) => set("Remedy", v),
    component: (v: string) => set(COMPONENT, v),
    note: (v: string) => set(NOTES, v),
    get shows() {
      return {
        problem: field("Problem").props.value,
        cause: field("Cause").props.value,
        component: field(COMPONENT).props.value,
        note: field(NOTES).props.value,
      };
    },
  };
}
type Guest = Awaited<ReturnType<typeof open>>;

const CASING = "entry:casing";
const SAVED = {
  problem: "leaking",
  cause: "wear",
  component: CASING,
  note: NOTE,
};
function fill(guest: Guest) {
  guest.problem("leaking");
  guest.cause("wear");
  guest.component(CASING);
  guest.note(NOTE);
}
async function saved(server: ReturnType<typeof hum>) {
  const guest = await open(server);
  fill(guest);
  await guest.press(words.saveForLater);
  return guest;
}
/** What is still required after `fill`, then Complete. */
async function complete(guest: Guest) {
  guest.problem("leaking");
  guest.cause("wear");
  guest.remedy("replaced_part");
  guest.tap(words.noPartsUsed);
  await guest.press(words.complete);
}
function kept(server: ReturnType<typeof hum>, over: Props = {}) {
  const { problem, cause, remedy, component, note } = server.stored ?? {};
  assert.deepEqual(
    { status: server.status, problem, cause, remedy, component, note },
    {
      status: "complete",
      problem: leaking,
      cause: wear,
      remedy: replaced,
      component: casing,
      note: NOTE,
      ...over,
    },
  );
}

describe("a guest's Save for later", () => {
  afterEach(unmountAll);

  it("shows the saved answers, with nothing left to save", async () => {
    const guest = await saved(hum());
    assert.deepEqual(guest.shows, SAVED);
    assert.equal(unsavedDraft(), null);
  });

  it("isn't erased by Complete, which sends only what is new", async () => {
    const server = hum();
    const guest = await saved(server);
    await complete(guest);
    kept(server);
    assert.deepEqual(Object.keys(server.patches[1] ?? {}).sort(), [
      "parts_used",
      "remedy",
    ]);
  });

  it("shows them again when the work order is reopened", async () => {
    const server = hum();
    await saved(server);
    unmountAll();
    const again = await open(server);
    assert.deepEqual(again.shows, SAVED);
    await complete(again);
    kept(server);
  });

  it("still sends a field emptied on purpose as cleared", async () => {
    const server = hum();
    const guest = await saved(server);
    guest.note("");
    guest.component("");
    await complete(guest);
    kept(server, { note: null, component: null });
    const again = hum();
    const second = await saved(again);
    second.note("");
    await second.press(words.saveForLater);
    assert.deepEqual(again.patches[1], { note: null });
    assert.equal(second.shows.note, "");
    assert.equal(again.stored?.note, null);
    assert.deepEqual(again.stored?.component, casing);
  });

  it("keeps the form and its answers when the reload fails", async () => {
    const server = hum();
    const guest = await open(server);
    fill(guest);
    server.fail.detail = DOWN;
    await guest.press(words.saveForLater);
    assert.deepEqual(guest.shows, SAVED);
    await complete(guest);
    kept(server);
  });

  it("keeps the answers while the reload is late, and Complete doesn't wait for it", async () => {
    const server = hum();
    const guest = await open(server);
    fill(guest);
    server.hold = true;
    await guest.press(words.saveForLater);
    assert.deepEqual(guest.shows, SAVED);
    guest.note("Seal replaced");
    server.hold = false;
    for (const answer of server.waiting.splice(0)) answer();
    await guest.settled();
    assert.deepEqual(guest.shows, { ...SAVED, note: "Seal replaced" });
    await complete(guest);
    kept(server, { note: "Seal replaced" });
  });

  it("ignores a read made before the save that lands after it", async () => {
    const server = hum();
    const guest = await open(server);
    const before = server.now();
    fill(guest);
    server.hold = true;
    await guest.press(words.saveForLater);
    server.hold = false;
    for (const answer of server.waiting.splice(0)) answer(before);
    await guest.settled();
    assert.deepEqual(guest.shows, SAVED);
    await complete(guest);
    kept(server);
  });

  it("ignores a timer's answer from before the save", async () => {
    const server = hum();
    const guest = await open(server);
    const before = server.now();
    let answer = (_: Answer) => {};
    server.works.logTime = () =>
      new Promise((done) => {
        answer = done;
      });
    guest.timer("Start my timer");
    fill(guest);
    await guest.press(words.saveForLater);
    answer(before);
    await guest.settled();
    assert.deepEqual(guest.shows, SAVED);
    await complete(guest);
    kept(server);
  });

  it("keeps what is typed while the save is on its way", async () => {
    const server = hum();
    const guest = await open(server);
    fill(guest);
    server.during = () => guest.note("Seal weeps, casing cracked");
    await guest.press(words.saveForLater);
    server.during = null;
    assert.equal(server.stored?.note, NOTE);
    assert.deepEqual(guest.shows, {
      ...SAVED,
      note: "Seal weeps, casing cracked",
    });
    assert.equal(unsavedDraft(), "close-out");
    await complete(guest);
    kept(server, { note: "Seal weeps, casing cracked" });
  });

  it("takes the note as Hum stored it, so nothing looks unsaved", async () => {
    const server = hum();
    const guest = await open(server);
    fill(guest);
    guest.note(`${NOTE}  `);
    await guest.press(words.saveForLater);
    assert.deepEqual(guest.shows, SAVED);
    assert.equal(unsavedDraft(), null);
  });

  it("keeps everything typed when the save itself fails", async () => {
    const server = hum();
    const guest = await open(server);
    fill(guest);
    server.fail.edit = DOWN;
    await guest.press(words.saveForLater);
    assert.equal(server.stored, null);
    assert.deepEqual(guest.shows, SAVED);
    await complete(guest);
    kept(server);
  });
});

describe("a guest's close-out form under other reloads", () => {
  afterEach(unmountAll);

  it("doesn't erase or undo what someone else saved in a field left alone", async () => {
    const server = hum();
    const guest = await saved(server);
    guest.component("");
    server.write({ note: "Isolated at the pump", component: casing });
    // The count dialog, a photo and a refusal all read the work order again.
    server.fail.edit = {
      ok: false,
      error: { error: "work_order_closeout_changed" },
    };
    await guest.press(words.saveForLater);
    assert.deepEqual(guest.shows, {
      ...SAVED,
      component: "",
      note: "Isolated at the pump",
    });
    await complete(guest);
    kept(server, { note: "Isolated at the pump", component: null });
  });

  it("clears a field emptied after Complete saved it and then couldn't confirm", async () => {
    const server = hum();
    const guest = await open(server);
    fill(guest);
    server.fail.confirm = DOWN;
    await complete(guest);
    assert.equal(server.stored?.note, NOTE);
    assert.equal(server.status, "in_progress");
    guest.note("");
    await guest.press(words.complete);
    kept(server, { note: null });
  });

  it("goes when the work order is no longer theirs", async () => {
    const server = hum();
    const guest = await saved(server);
    guest.note("");
    server.fail.edit = {
      ok: false,
      error: { error: "work_order_not_assigned" },
    };
    server.fail.detail = { ok: false, error: { error: "not_found" } };
    await guest.press(words.saveForLater).catch(() => {});
    assert.ok(elements(guest.work()).some((e) => nameOf(e) === "Retry"));
  });
});

describe("a guest's timer answer that comes late", () => {
  afterEach(unmountAll);

  /** The guest presses the timer while Complete is on its way; its answer waits. */
  async function completed(press: string) {
    const server = hum();
    const guest = await open(server);
    if (press === "Stop my timer") {
      guest.timer("Start my timer");
      await guest.settled();
    }
    fill(guest);
    const { logTime, move } = server.works;
    let late = () => {};
    server.works.logTime = async (id, input) => {
      const answer = await logTime(id, input);
      return new Promise((done) => {
        late = () => done(answer);
      });
    };
    server.works.move = async () => {
      guest.timer(press);
      await land();
      return move();
    };
    await complete(guest);
    server.works.logTime = logTime;
    assert.deepEqual(guest.offers, []);
    return {
      server,
      guest,
      land: async () => {
        late();
        await guest.settled();
      },
    };
  }

  for (const press of ["Stop my timer", "Start my timer"])
    it(`doesn't bring back the form or the timer after Complete (${press})`, async () => {
      const { server, guest, land } = await completed(press);
      await land();
      assert.deepEqual(guest.offers, []);
      kept(server);
    });

  it("leaves the form to come back when the work is reopened", async () => {
    const { server, guest, land } = await completed("Stop my timer");
    await land();
    server.become("in_progress");
    await guest.reload();
    assert.deepEqual(guest.offers, ["Start my timer", words.heading]);
    assert.deepEqual(guest.shows, SAVED);
  });

  it("leaves the load error when the work is no longer theirs", async () => {
    const { server, guest, land } = await completed("Stop my timer");
    server.fail.detail = { ok: false, error: { error: "not_found" } };
    await guest.reload();
    await land();
    assert.ok(elements(guest.work()).some((e) => nameOf(e) === "Retry"));
    assert.deepEqual(guest.offers, []);
  });

  it("keeps the timer as pressed when an older read lands, and what is typed", async () => {
    const server = hum();
    const guest = await open(server);
    fill(guest);
    server.hold = true;
    await guest.press(words.saveForLater);
    server.hold = false;
    guest.timer("Start my timer");
    await guest.settled();
    guest.note("Seal replaced");
    assert.deepEqual(guest.offers, ["Stop my timer", words.heading]);
    for (const answer of server.waiting.splice(0)) answer();
    await guest.settled();
    assert.deepEqual(guest.offers, ["Stop my timer", words.heading]);
    assert.deepEqual(guest.shows, { ...SAVED, note: "Seal replaced" });
  });
});
