import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { t } from "@hum/i18n/web";
import {
  type CloseOutValues,
  defaultCloseOutSetting,
  draftConfirmation,
  normaliseCloseOutChanges,
  seenMatches,
} from "@hum/session";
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
  cancelAnimationFrame: (frame: NodeJS.Immediate) => clearImmediate(frame),
});
const { HoldPlace } = await import("../src/guest/HoldPlace.tsx");
const { GuestShell } = await import("../src/guest/GuestShell.tsx");
const { closeOutCopy: words } = await import("../src/close-out-copy.ts");
const { RowEditor } = await import("../src/work-orders/CloseOutProposal.tsx");
const { reveal, roomFor } = await import("../src/guest/check-result.ts");
const { authCopy } = await import("../src/auth-copy.ts");
const { closeOutRefusal } = await import("../src/close-out-model.ts");
const { guestCopy } = await import("../src/guest-copy.ts");
const { createNotices } = await import("../src/guest/notices.ts");
const { clockFor } = await import("../src/shell/Toast.tsx");
const { partsCopy } = await import("../src/parts-copy.ts");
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
const CHANGED: Answer = {
  ok: false,
  error: { error: "work_order_closeout_changed" },
};
const GONE: Answer = { ok: false, error: { error: "not_found" } };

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
    reviews: [] as unknown[],
    attempts: [] as Props[],
    patches: [] as Props[],
    get stored() {
      return closeout;
    },
    get status() {
      return status;
    },
    waiting,
    /** Whether the guest is on the work order: each request is judged as it is processed. */
    allowed: true,
    /** Requests not processed yet, in the order asked, while `queue` is on. */
    queue: false,
    requests: [] as { call: string; process: () => Promise<void> }[],
    /** Detail reads asked for. */
    reads: 0,
    /** A bin the planner asked this guest to count. */
    count: null as Props | null,
    /** Parts of the answer that no version counts, by name. */
    extra: {} as Props,
    /** Whether an approval holds the work, which its version doesn't count. */
    approval: null as Props | null,
    /** Who wrote the title, which the version doesn't count either. */
    credit: null as Props | null,
    /** A supervisor sends the work back, or the guest completes it. */
    become(next: string) {
      status = next;
      version += 1;
    },
    /** Nothing is on the close-out, as on another job. */
    blank() {
      closeout = null;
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
          approval: at.approval,
          title_by: at.credit,
        },
        media: [],
        time,
        holds: [],
        late_closeout: [],
        closeout,
        ...(at.count && { assigned_bin_count: at.count }),
        ...at.extra,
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
    async editCloseOut(_: string, changes: Props, reviewed?: unknown) {
      at.reviews.push(reviewed);
      at.attempts.push(structuredClone(changes));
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
    async retryDraft() {
      return failed("retryDraft") ?? at.now();
    },
    async move(_ = "", { kind } = { kind: "complete" }) {
      const no = failed("move");
      if (no) return no;
      at.become(kind === "start" ? "in_progress" : "complete");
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
  /** Each call waits its turn, then is judged and answered in one step. */
  for (const [call, run] of Object.entries(works)) {
    const doIt = run as (...args: unknown[]) => Promise<Answer>;
    const judged = async (...args: unknown[]) =>
      at.allowed || at.fail[call] ? doIt(...args) : GONE;
    Object.assign(works, {
      [call]: (...args: unknown[]) => {
        if (call === "detail") at.reads += 1;
        return at.queue
          ? new Promise<Answer>((done) =>
              at.requests.push({
                call,
                process: async () => done(await judged(...args)),
              }),
            )
          : judged(...args);
      },
    });
  }
  return Object.assign(at, { works, guests });
}

/** What a person can see and press: a hidden `Activity` keeps its parts, unseen. */
function seen(tree: unknown): Drawn[] {
  const hidden = new Set(
    elements(tree)
      .filter((e) => e.props.mode === "hidden")
      .flatMap((e) => elements(e.props.children)),
  );
  return elements(tree).filter((e) => !hidden.has(e));
}

/** The guest's work order page as the browser keeps it: one editor per key. */
async function open(
  server: ReturnType<typeof hum>,
  nodeOf?: Parameters<typeof mount>[2],
) {
  // A link another test followed stays in the address.
  history.replaceState(null, "", "/");
  const signedIn = {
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
  };
  let shell = mount(GuestShell as Drawn["type"], signedIn);
  one(shell.tree(), "Today").props.onOpen(WO);
  const drawWork = () => {
    const { type, props } = one(shell.tree(), "Work");
    return mount(type, props);
  };
  let work = drawWork();
  let editor: { key: unknown; at: Mounted } | null = null;
  const drawn = () => {
    const given = elements(shell.tree()).find((e) => nameOf(e) === "Work");
    if (given) work.update(given.props);
    const found = elements(work.tree()).find(
      (e) => nameOf(e) === "CloseOutEditor",
    ) as (Drawn & { key: unknown }) | undefined;
    if (!found) {
      editor = null;
      return null;
    }
    const same = editor?.key === found.key ? editor : null;
    same?.at.update(found.props);
    editor = same ?? {
      key: found.key,
      at: mount(found.type, found.props, nodeOf),
    };
    return editor.at.tree();
  };
  /** A form the guest can use now, not one kept out of sight. */
  const usable = () => {
    const tree = drawn();
    return seen(work.tree()).some((e) => nameOf(e) === "CloseOutEditor")
      ? tree
      : null;
  };
  const settled = async () => {
    for (let i = 0; i < 12; i++) {
      drawn();
      await land();
    }
    return drawn();
  };
  const field = (label: string) => {
    const tree = usable();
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
  const partInput = (label: string) => {
    const input = elements(usable()).find(
      (e) => e.type === "input" && e.props["aria-label"] === label,
    );
    assert.ok(input, label);
    return input.props;
  };
  const COMPONENT = words.optionalLabel("Failed component");
  const NOTES = words.optionalLabel(words.note);
  const button = (text: string) => {
    const found = elements(usable()).find(
      (e) => e.type === "button" && [e.props.children].flat().includes(text),
    );
    assert.ok(found, `no ${text} button`);
    return found;
  };
  await settled();
  return {
    settled,
    control: (label: string) => button(label).props,
    choice: (field: string, value = "mine") => {
      const isRadio = (e: Drawn) =>
        e.props["data-field"] === field && e.props.value === value;
      const rows = elements(usable());
      const radio = rows.find(isRadio);
      // The group holds the choice and says when it changes.
      const group = rows.find(
        (e) => nameOf(e) === "RadioGroup" && elements(e).some(isRadio),
      )?.props;
      assert.ok(radio && group, field);
      return {
        checked: group.value === value,
        disabled: !!(group.isDisabled || radio.props.isDisabled),
        onChange: () => group.onChange(value),
      };
    },
    /** The tick that accepts a repeated part name, if it is asked for. */
    consent: () => {
      const box = elements(usable()).find((e) => nameOf(e) === "Checkbox");
      return (
        box && {
          checked: box.props.isSelected,
          disabled: !!box.props.isDisabled,
          onChange: box.props.onChange as (on: boolean) => void,
        }
      );
    },

    rows: () => elements(usable()),
    input: partInput,
    press: async (text: string) => {
      button(text).props.onClick();
      await settled();
    },
    tap: (text: string) => button(text).props.onClick(),
    proposal: () => one(usable(), "CloseOutProposal").props,
    /** Confirm all, Dismiss or Try again, on Hum's draft of the close-out. */
    draft: (press: "ConfirmAll" | "Dismiss" | "Retry") =>
      one(usable(), "CloseOutProposal").props[`on${press}`](),
    /** What a completed job shows in place of the form. */
    summary: () => {
      const { type, props } = one(work.tree(), "CloseOutSummary");
      return mount(type, props).tree();
    },
    /** Presses the page's own timer button. */
    timer: (text: string) => {
      const found = seen(work.tree()).find(
        (e) => e.type === "button" && e.props.children === text,
      );
      assert.ok(found, `no ${text} button`);
      found.props.onClick();
    },
    /** What the page offers to press: the form, and Start or the timer. */
    get offers() {
      return seen(work.tree())
        .filter(
          (e) =>
            nameOf(e) === "CloseOutEditor" ||
            (e.type === "button" &&
              /^Start work$|my timer$/.test(e.props.children)),
        )
        .map((e) => (e.type === "button" ? e.props.children : words.heading));
    },
    /** The page reads the work order again, as a refusal makes it. */
    reload: async () => {
      one(work.tree(), "CloseOutSummary").props.onRefused();
      await settled();
    },
    /** The key and id the shell gives the open work order's page. */
    get page() {
      const { key, props } = one(shell.tree(), "Work") as Drawn & {
        key: unknown;
      };
      return { key, id: props.id };
    },
    // The mounted driver reads useSyncExternalStore snapshots without
    // subscribing. Render again to read a reply received by the editor.
    renderShell: () => shell.update(signedIn),
    discardIntro: () => {
      shell.update(signedIn);
      return one(shell.tree(), "LeaveDialog").props.intro;
    },
    dialog: () => one(shell.tree(), "LeaveDialog").props,
    discard: () => one(shell.tree(), "LeaveDialog").props.onLeave(),
    alert: () => {
      const alert = elements(usable()).find((e) => e.props.role === "alert");
      return elements(alert).find((e) => e.type === "p")?.props.children;
    },
    follow: (id: string) => one(shell.tree(), "Work").props.onFollow(id),
    /** The notice up now, if any: the page has one, outside the job. */
    get notice(): Props | null {
      return one(shell.tree(), "Toast").props.message;
    },
    /** The notice's time runs out, or the guest dismisses it. */
    dismiss: () => one(shell.tree(), "Toast").props.onDone(),
    /** Today reads its list, as it does each time it opens. */
    list: () => {
      const { type, props } = one(shell.tree(), "Today");
      mount(type, props).tree();
    },
    /** Raises a notice as the job's page would, or as another one's. */
    raise: (text: string, job?: string) =>
      one(shell.tree(), "Work").props.notify(text, true, job),
    /** What the shell gives the job page open now. */
    get given(): Props {
      return one(shell.tree(), "Work").props;
    },
    /** Picks a photo, as from the file window. */
    pick: async (file: File) => {
      // Observe completion even when preparation must end without a send.
      const { props } = one(shell.tree(), "Work");
      let outcome: Promise<unknown> | undefined;
      work.update({
        ...props,
        addPhoto: (site: string, job: string, picked: File) => {
          const sending = props.addPhoto(site, job, picked);
          outcome = sending?.outcome;
          return sending;
        },
      });
      const input = seen(work.tree()).find((e) => e.props.type === "file");
      assert.ok(input, "a photo can be picked");
      input.props.onChange({ target: { files: [file], value: "" } });
      await settled();
      return { outcome };
    },
    /** The photo button: its words, `off` while it can't be pressed. */
    get photo() {
      const found = seen(work.tree()).find(
        (e) =>
          e.type === "button" &&
          [guestCopy.addPhoto, guestCopy.retryPhoto].includes(e.props.children),
      );
      return (
        found && `${found.props.children}${found.props.disabled ? " off" : ""}`
      );
    },
    again: async () => {
      const found = seen(work.tree()).find(
        (e) => e.props.children === guestCopy.retryPhoto,
      );
      assert.ok(found && !found.props.disabled, "Try again is offered");
      found.props.onClick();
      await settled();
    },
    /** Signs out, then someone signs in on the same page. */
    signIn: (personId: string) => {
      const props = { ...signedIn, personId };
      shell.unmount();
      editor = null;
      work = mount(() => null, {});
      history.replaceState(null, "", "/");
      shell = mount(GuestShell as Drawn["type"], props);
    },
    changeSite: (id: string) => {
      const session = {
        ...signedIn.session,
        sites: signedIn.session.sites.map((site) => ({ ...site, id })),
      };
      shell.update({ ...signedIn, session });
    },
    /** Another tab changed who is signed in, and this page follows. */
    become: async (personId: string) => {
      shell.update({ ...signedIn, personId });
      await settled();
    },
    /** Back to Today. What the closed page sent is still on its way. */
    leave: () => {
      one(shell.tree(), "Work").props.onBack();
      one(shell.tree(), "Today");
      editor?.at.unmount();
      editor = null;
      work.unmount();
      work = mount(() => null, {});
    },
    /** Opens a job from Today, and says what a person sees there. */
    reopen: async (id = WO) => {
      one(shell.tree(), "Today").props.onOpen(id);
      work = drawWork();
      await settled();
      return seen(work.tree()).map(nameOf);
    },
    /** One more read, asked for as a refused press does. */
    ask: () => one(work.tree(), "CloseOutEditor").props.onRefused(),
    retry: async () => {
      one(work.tree(), "Retry").props.onRetry();
      await settled();
    },
    /** Names of the parts a person can see on the page. */
    get parts() {
      return seen(work.tree()).map(nameOf);
    },
    work: () => work.tree(),
    problem: (v: string) => set("Problem", v),
    cause: (v: string) => set("Cause", v),
    remedy: (v: string) => set("Remedy", v),
    component: (v: string) => set(COMPONENT, v),
    partKey: () =>
      (
        elements(usable()).find((e) => e.props.className === "co-part-row") as
          | (Drawn & { key: unknown })
          | undefined
      )?.key,
    partNames: () =>
      elements(usable())
        .filter((e) => e.props.className === "co-part-name")
        .map((_, i) => partInput(words.partNameLabel(i + 1)).value),
    partValue: (label: string) => partInput(label).value,
    removePart: (part: string, row: number) => {
      const remove = elements(usable()).find(
        (e) =>
          e.type === "button" &&
          e.props["aria-label"] === words.removePart(part, row),
      );
      assert.ok(remove);
      remove.props.onClick();
      drawn();
    },
    part: (label: string, value: string) => {
      partInput(label).onChange({ target: { value } });
      drawn();
    },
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
/** The job out of sight while Hum is asked again; `check` answers that. */
async function checking(guest: Guest, server: ReturnType<typeof hum>) {
  server.queue = true;
  for (let i = 0; i < 2; i++)
    one(guest.work(), "CloseOutEditor").props.onRefused();
  await guest.settled();
  const [older, newer] = server.requests.splice(0);
  await newer?.process();
  await guest.settled();
  server.allowed = false;
  await older?.process();
  await guest.settled();
  assert.ok(!guest.parts.includes("header"));
  assert.ok(!guest.parts.includes("Retry"));
  return async (allowed: boolean) => {
    server.allowed = allowed;
    await server.requests.shift()?.process();
    await guest.settled();
  };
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
    server.fail.detail = GONE;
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
    server.fail.detail = GONE;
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

describe("a guest's reads that answer out of order", () => {
  afterEach(unmountAll);

  /** A page with `n` reads asked for and none answered; `answers[0]` is the oldest. */
  async function reading(n: number, server = hum()) {
    const guest = await saved(server);
    server.hold = true;
    for (let i = 0; i < n; i++) guest.ask();
    await guest.settled();
    const answers = server.waiting.splice(0);
    assert.equal(answers.length, n);
    server.hold = false;
    const land = async (at: number, answer?: Answer) => {
      answers[at]?.(answer);
      await guest.settled();
    };
    return { server, guest, land };
  }
  const gone = (guest: Guest) => {
    assert.ok(guest.parts.includes("Retry"), "the load error shows");
    assert.ok(!guest.parts.includes("header"), "the job is off the page");
    assert.deepEqual(guest.offers, []);
  };
  const there = (guest: Guest) => {
    assert.ok(!guest.parts.includes("Retry"));
    assert.deepEqual(guest.shows, SAVED);
  };

  it("keeps the load error when an older read succeeds after access is lost", async () => {
    const { guest, land } = await reading(2);
    await land(1, GONE);
    gone(guest);
    await land(0);
    gone(guest);
  });

  it("keeps it over every read under way, one asked for later too", async () => {
    const { guest, land } = await reading(3);
    await land(1, GONE);
    await land(2);
    gone(guest);
    await land(0);
    gone(guest);
  });

  it("loads the job on a Retry once access is back, and no older answer undoes it", async () => {
    const { guest, land } = await reading(3);
    await land(1, GONE);
    await guest.retry();
    there(guest);
    await land(0, GONE);
    there(guest);
    await land(2);
    there(guest);
  });

  it("doesn't take an older read for a Retry still on its way", async () => {
    const { server, guest, land } = await reading(2);
    await land(1, GONE);
    server.hold = true;
    await guest.retry();
    await land(0);
    gone(guest);
    server.hold = false;
    for (const answer of server.waiting.splice(0)) answer();
    await guest.settled();
    there(guest);
  });

  it("keeps the job when an older refusal lands after a newer read", async () => {
    const { guest, land } = await reading(2);
    guest.note("Seal replaced");
    await land(1);
    await land(0, GONE);
    assert.ok(!guest.parts.includes("Retry"));
    assert.deepEqual(guest.shows, { ...SAVED, note: "Seal replaced" });
  });

  it("keeps the job when an older refusal lands after a newer timer press", async () => {
    const { guest, land } = await reading(1);
    guest.timer("Start my timer");
    await guest.settled();
    await land(0, GONE);
    there(guest);
    assert.deepEqual(guest.offers, ["Stop my timer", words.heading]);
  });

  it("goes when a read asked for after a press is refused, though the press answers last", async () => {
    const server = hum();
    const guest = await saved(server);
    const { logTime } = server.works;
    let late = () => {};
    server.works.logTime = async (id, input) => {
      const answer = await logTime(id, input);
      return new Promise((done) => {
        late = () => done(answer);
      });
    };
    guest.timer("Start my timer");
    server.fail.detail = GONE;
    guest.ask();
    await guest.settled();
    gone(guest);
    late();
    await guest.settled();
    gone(guest);
  });

  it("takes a Retry's answer though a Complete under way went on after it was asked for", async () => {
    const server = hum();
    const guest = await saved(server);
    const { editCloseOut } = server.works;
    let late = () => {};
    server.works.editCloseOut = async (id, changes) => {
      await new Promise<void>((done) => {
        late = done;
      });
      return editCloseOut(id, changes);
    };
    const under = complete(guest);
    await land();
    server.fail.detail = GONE;
    guest.ask();
    await under;
    gone(guest);
    server.hold = true;
    await guest.retry();
    late();
    await guest.settled();
    assert.equal(server.status, "complete");
    gone(guest);
    server.waiting[0]?.();
    await guest.settled();
    assert.ok(!guest.parts.includes("Retry"), "the job is back");
  });

  it("takes an older read when the newer one couldn't be made", async () => {
    const { server, guest, land } = await reading(2);
    await land(1, DOWN);
    there(guest);
    server.write({ note: "Isolated at the pump" });
    await land(0, server.now());
    assert.equal(guest.shows.note, "Isolated at the pump");
  });

  const bin = {
    id: "count-1",
    bin_id: "bin-1",
    part_name: "Seal kit",
    storeroom_name: "Main store",
    bin_name: "A1",
    balance_version: 1,
    state: "ready",
  };
  const pressCount = (guest: Guest) => {
    const found = elements(guest.work()).find(
      (e) =>
        e.type === "button" && e.props.children === partsCopy.binCount.action,
    );
    assert.ok(found, "the count button");
    found.props.onClick();
  };

  it("opens no count from a read that access was lost under", async () => {
    const server = hum();
    server.count = bin;
    const guest = await saved(server);
    server.hold = true;
    pressCount(guest);
    guest.ask();
    await guest.settled();
    const [count, newer] = server.waiting.splice(0);
    server.hold = false;
    newer?.(GONE);
    await guest.settled();
    count?.();
    await guest.settled();
    gone(guest);
    await guest.retry();
    there(guest);
    assert.ok(!guest.parts.includes("BinCountDialog"));
    pressCount(guest);
    await guest.settled();
    assert.ok(guest.parts.includes("BinCountDialog"));
  });

  it("gives each work order a page of its own, which another's read can't reach", async () => {
    const { guest, land } = await reading(1);
    const other = "b0000000-0000-4000-8000-00000000000b";
    assert.deepEqual(guest.page, { key: WO, id: WO });
    guest.follow(other);
    assert.deepEqual(guest.page, { key: other, id: other });
    await land(0, GONE);
    assert.deepEqual(guest.page, { key: other, id: other });
  });
});

// The order requests are sent in says nothing of the order Hum processes them.
// So these process each request by hand, in either order, and Hum judges
// access and reads the work order at that moment.
describe("a guest's requests that Hum processes in any order", () => {
  afterEach(unmountAll);

  const TYPED = { ...SAVED, note: "Seal replaced" };
  const gone = (guest: Guest) => {
    assert.ok(guest.parts.includes("Retry"), "the load error shows");
    assert.ok(!guest.parts.includes("header"), "the job is off the page");
    assert.deepEqual(guest.offers, []);
  };
  const checking = (guest: Guest) => {
    assert.ok(!guest.parts.includes("Retry"), "it says it is loading");
    assert.ok(!guest.parts.includes("header"), "the job is out of sight");
    assert.deepEqual(guest.offers, []);
  };
  const there = (guest: Guest, shows: Props = TYPED) => {
    assert.ok(guest.parts.includes("header"), "the job shows");
    assert.ok(!guest.parts.includes("Retry"));
    assert.deepEqual(guest.shows, shows);
  };
  const completed = (guest: Guest) => {
    assert.ok(guest.parts.includes("CloseOutSummary"), "it shows as complete");
    assert.ok(!guest.parts.includes("CloseOutEditor"), "the editor is gone");
  };

  /** A page with an edit typed, and `sent` asked for in order, none processed. */
  async function sending(...sent: ("read" | "timer")[]) {
    const server = hum();
    const guest = await saved(server);
    guest.note(TYPED.note);
    server.queue = true;
    for (const press of sent)
      if (press === "read") guest.ask();
      else guest.timer("Start my timer");
    await guest.settled();
    const asked = server.requests.splice(0);
    assert.equal(asked.length, sent.length);
    const process = async (at: number) => {
      await asked[at]?.process();
      await guest.settled();
    };
    /** Processes everything asked for since, one at a time. */
    const rest = async () => {
      let count = 0;
      for (let next = server.requests.shift(); next; count++) {
        assert.ok(count < 20, "it stops asking");
        await next.process();
        await guest.settled();
        next = server.requests.shift();
      }
      return count;
    };
    server.reads = 0;
    return { server, guest, process, rest };
  }

  const PAIRS = [
    ["read", "read"],
    ["read", "timer"],
    ["timer", "read"],
  ] as const;
  for (const pair of PAIRS)
    for (const [first, second] of [
      [0, 1],
      [1, 0],
    ] as const) {
      const name = `${pair.join(" then ")}, ${first ? "the second" : "the first"} processed first`;

      it(`takes the job away when access is lost between: ${name}`, async () => {
        const { server, guest, process, rest } = await sending(...pair);
        await process(first);
        there(guest);
        server.allowed = false;
        await process(second);
        checking(guest);
        assert.equal(await rest(), 1, "one fresh read");
        gone(guest);
        // Access lost for good drops what was typed.
        server.allowed = true;
        server.queue = false;
        await guest.retry();
        there(guest, SAVED);
      });

      it(`brings the job and the typing back when access is restored: ${name}`, async () => {
        const { server, guest, process, rest } = await sending(...pair);
        await process(first);
        server.allowed = false;
        await process(second);
        checking(guest);
        server.allowed = true;
        assert.equal(await rest(), 1, "one fresh read");
        there(guest);
      });

      it(`shows it complete when it is completed between: ${name}`, async () => {
        const { server, guest, process, rest } = await sending(...pair);
        await process(first);
        there(guest);
        server.become("complete");
        await process(second);
        completed(guest);
        assert.equal(await rest(), 0, "no fresh read");
      });

      it(`takes no restored job from a request already sent: ${name}`, async () => {
        const { server, guest, process, rest } = await sending(...pair);
        server.allowed = false;
        await process(first);
        server.allowed = true;
        const wrote = pair[first] === "timer";
        await process(second);
        // A refused write asks once itself; a refused read is final.
        if (wrote) checking(guest);
        else gone(guest);
        assert.equal(await rest(), wrote ? 1 : 0);
        if (!wrote) {
          server.queue = false;
          await guest.retry();
        }
        there(guest, wrote ? TYPED : SAVED);
      });
    }

  it("takes the newest of each part when two reads each hold one", async () => {
    // Hum reads the order first and the time after it, so reads can cross.
    const { server, guest } = await sending();
    server.queue = false;
    server.hold = true;
    const crossed = server.now();
    guest.ask();
    guest.ask();
    await guest.settled();
    const [early, late] = server.waiting.splice(0);
    server.hold = false;
    crossed.value?.time.push(entry("start", "2026-12-30T11:00:00.000Z"));
    early?.(crossed);
    await guest.settled();
    assert.deepEqual(guest.offers, ["Stop my timer", words.heading]);
    server.become("complete");
    late?.(server.now());
    await guest.settled();
    completed(guest);
    assert.equal(
      one(guest.work(), "CloseOutSummary").props.detail.time.length,
      crossed.value?.time.length,
    );
  });

  it("keeps the job and typing out of sight, not lost, when the check can't be made", async () => {
    const { server, guest, process } = await sending("read", "read");
    await process(1);
    server.allowed = false;
    await process(0);
    server.fail.detail = DOWN;
    await server.requests.shift()?.process();
    await guest.settled();
    gone(guest);
    // Retry fails the same way, then access is confirmed.
    server.queue = false;
    server.fail.detail = DOWN;
    await guest.retry();
    gone(guest);
    server.allowed = true;
    await guest.retry();
    there(guest);
  });

  it("drops the typing when a Retry after a failed check is refused", async () => {
    const { server, guest, process } = await sending("read", "read");
    await process(1);
    server.allowed = false;
    await process(0);
    server.fail.detail = DOWN;
    await server.requests.shift()?.process();
    await guest.settled();
    server.queue = false;
    await guest.retry();
    gone(guest);
    server.allowed = true;
    await guest.retry();
    there(guest, SAVED);
  });

  it("asks again when another refusal lands during the check", async () => {
    const { server, guest, process, rest } = await sending(
      "read",
      "read",
      "read",
    );
    await process(2);
    server.allowed = false;
    await process(1);
    checking(guest);
    await process(0);
    checking(guest);
    assert.equal(server.reads, 1, "one check at a time");
    server.allowed = true;
    // The first check was sent before the second refusal landed.
    assert.equal(await rest(), 2);
    there(guest);
  });

  it("stops asking after a run of refusals", async () => {
    const { server, guest, process, rest } = await sending(
      "read",
      "read",
      "read",
      "read",
      "read",
      "read",
    );
    await process(5);
    server.allowed = false;
    for (const at of [4, 3, 2, 1, 0]) await process(at);
    assert.equal(server.reads, 1, "one check for them all");
    assert.equal(await rest(), 1, "its refusal is the last word");
    gone(guest);
    await guest.settled();
    assert.equal(server.requests.length, 0);
  });

  it("asks at most once for each refusal when access flickers", async () => {
    const { server, guest, process } = await sending(
      "read",
      "read",
      "read",
      "read",
    );
    await process(3);
    for (const at of [2, 1, 0]) {
      server.allowed = false;
      await process(at);
      checking(guest);
      server.allowed = true;
      await server.requests.shift()?.process();
      await guest.settled();
      there(guest);
    }
    assert.equal(server.reads, 3);
    assert.equal(server.requests.length, 0);
  });

  it("takes a Retry's word again after an old refusal lands on it", async () => {
    const { server, guest, process, rest } = await sending("read", "read");
    server.allowed = false;
    await process(0);
    gone(guest);
    await guest.retry();
    await process(1);
    server.allowed = true;
    assert.equal(await rest(), 2, "the Retry, then one read after the refusal");
    there(guest, SAVED);
  });

  it("keeps the first load off the page until Hum answers for it", async () => {
    const server = hum();
    server.queue = true;
    const guest = await open(server);
    checking(guest);
    server.allowed = false;
    await server.requests.shift()?.process();
    await guest.settled();
    gone(guest);
    assert.equal(server.requests.length, 0);
  });

  it("closes a window left open over the job, so Retry can be pressed", async () => {
    const { server, guest, process } = await sending("read", "read");
    await process(1);
    let shut = 0;
    const { querySelectorAll } = document;
    document.querySelectorAll = ((what: string) => {
      assert.equal(what, ".guest-main dialog[open]");
      return [{ close: () => shut++ }];
    }) as unknown as typeof querySelectorAll;
    server.allowed = false;
    await process(0);
    checking(guest);
    document.querySelectorAll = querySelectorAll;
    assert.equal(shut, 1);
  });

  it("opens the count only from a read sent after the refusal", async () => {
    const { server, guest, rest } = await sending();
    server.count = {
      id: "count-1",
      bin_id: "bin-1",
      part_name: "Seal kit",
      storeroom_name: "Main store",
      bin_name: "A1",
      balance_version: 1,
      state: "ready",
    };
    guest.ask();
    await guest.settled();
    await rest();
    const press = () => {
      const found = seen(guest.work()).find(
        (e) =>
          e.type === "button" && e.props.children === partsCopy.binCount.action,
      );
      assert.ok(found, "the count button");
      found.props.onClick();
    };
    press();
    guest.ask();
    await guest.settled();
    const [count, newer] = server.requests.splice(0);
    await newer?.process();
    await guest.settled();
    server.allowed = false;
    await count?.process();
    await guest.settled();
    checking(guest);
    await rest();
    gone(guest);
    server.allowed = true;
    server.queue = false;
    await guest.retry();
    assert.ok(!guest.parts.includes("BinCountDialog"));
    press();
    await guest.settled();
    assert.ok(guest.parts.includes("BinCountDialog"));
  });
});

// Hum's versions count the order's own row, the close-out and the timer. The
// rest of the answer comes from other tables: a planner can take a count away
// and none of the three moves. Two overlapping answers can't settle those.
describe("a guest's answers that differ where no version counts", () => {
  afterEach(unmountAll);

  const BIN = {
    id: "count-1",
    bin_id: "bin-1",
    part_name: "Seal kit",
    storeroom_name: "Main store",
    bin_name: "A1",
    balance_version: 1,
    state: "ready",
  };
  const TYPED = { ...SAVED, note: "Seal replaced" };
  const countButton = (guest: Guest) =>
    seen(guest.work()).find(
      (e) =>
        e.type === "button" && e.props.children === partsCopy.binCount.action,
    );
  const offered = (guest: Guest) => Boolean(countButton(guest));
  const windowOpen = (guest: Guest) => guest.parts.includes("BinCountDialog");
  /** What the page itself holds, seen or not. */
  const held = (guest: Guest): Props =>
    one(guest.work(), "CloseOutEditor").props.detail;

  /** An edit typed, then these asked for. Hum has answered none of them. */
  async function sending(
    setup: (server: ReturnType<typeof hum>) => void,
    ...sent: ("read" | "timer")[]
  ) {
    const server = hum();
    setup(server);
    const guest = await saved(server);
    guest.note(TYPED.note);
    server.queue = true;
    server.reads = 0;
    const answers: (() => Promise<void>)[] = [];
    /** Asks, and lets Hum judge it at once or later. Its answer waits. */
    const ask = async (what: "read" | "timer") => {
      if (what === "read") guest.ask();
      else guest.timer("Start my timer");
      await guest.settled();
      const asked = server.requests.pop();
      assert.ok(asked);
      return async () => {
        await asked.process();
        await guest.settled();
      };
    };
    for (const what of sent) answers.push(await ask(what));
    /** Processes what was asked for since, and says how many there were. */
    const rest = async () => {
      let count = 0;
      for (let next = server.requests.shift(); next; count++) {
        assert.ok(count < 20, "it stops asking");
        await next.process();
        await guest.settled();
        next = server.requests.shift();
      }
      return count;
    };
    return { server, guest, answers, ask, rest };
  }

  /** Holds `n` reads judged now, each answered when its turn is called. */
  async function judged(server: ReturnType<typeof hum>, guest: Guest, n = 1) {
    const queue = server.queue;
    server.queue = false;
    server.hold = true;
    for (let i = 0; i < n; i++) guest.ask();
    await guest.settled();
    const answers = server.waiting.splice(0);
    assert.equal(answers.length, n);
    server.hold = false;
    server.queue = queue;
    return answers.map((answer) => async () => {
      answer();
      await guest.settled();
    });
  }

  it("review probe: a delayed old GET does not restore a revoked count", async () => {
    const server = hum();
    server.count = BIN;
    const guest = await saved(server);
    assert.ok(offered(guest));
    const [stale] = await judged(server, guest);
    server.count = null;
    guest.ask();
    await guest.settled();
    assert.ok(!offered(guest), "the fresh GET removes the count");
    await stale?.();
    assert.ok(!offered(guest), "the old GET must not revive it");
  });

  it("review probe: a GET from before access was lost does not restore it after Retry", async () => {
    const server = hum();
    server.count = BIN;
    const guest = await saved(server);
    const [stale] = await judged(server, guest);
    server.allowed = false;
    guest.ask();
    await guest.settled();
    assert.ok(guest.parts.includes("Retry"));
    server.count = null;
    server.allowed = true;
    await guest.retry();
    assert.ok(!offered(guest));
    server.reads = 0;
    await stale?.();
    assert.ok(!offered(guest));
    assert.equal(server.reads, 0, "it isn't even worth asking about");
  });

  const FIELDS: [string, Props, Props][] = [
    ["assigned_bin_count", {}, { assigned_bin_count: BIN }],
    [
      "assigned_bin_count state",
      { assigned_bin_count: BIN },
      { assigned_bin_count: { ...BIN, state: "review" } },
    ],
    ["media", { media: [] }, { media: [{ id: "m1", kind: "photo" }] }],
    [
      "guest_rejections",
      { guest_rejections: [] },
      { guest_rejections: [{ id: "r1", reason: "Wrong bin" }] },
    ],
    [
      "late_closeout",
      { late_closeout: [] },
      { late_closeout: [{ review_id: "l1", kind: "edit" }] },
    ],
    [
      "late_time",
      { late_time: [] },
      { late_time: [{ review_id: "l2", kind: "start" }] },
    ],
    [
      "closeout_draft",
      { closeout_draft: null },
      { closeout_draft: null, closeout_ai_fields: [{ field: "note" }] },
    ],
  ];
  for (const [name, less, more] of FIELDS)
    for (const [change, before, after] of [
      ["added", less, more],
      ["taken away", more, less],
    ] as const)
      for (const [order, newestLast] of [
        ["the newer answer last", true],
        ["the older answer last", false],
      ] as const)
        it(`settles ${name} ${change} with one fresh read: ${order}`, async () => {
          const { server, guest, rest } = await sending((s) => {
            s.extra = before;
          });
          const [old] = await judged(server, guest);
          server.extra = after;
          const [fresh] = await judged(server, guest);
          const [first, last] = newestLast ? [old, fresh] : [fresh, old];
          await first?.();
          const stood = structuredClone(held(guest));
          server.reads = 0;
          await last?.();
          const kept = structuredClone(held(guest));
          assert.deepEqual(kept, stood, "nothing changes on its word alone");
          assert.ok(guest.parts.includes("header"), "the job stays");
          assert.deepEqual(guest.shows, TYPED);
          if ("assigned_bin_count" in more) assert.ok(!offered(guest));
          assert.equal(await rest(), 1, "one fresh read");
          assert.deepEqual(held(guest), server.now().value);
          assert.deepEqual(guest.shows, TYPED);
        });

  it("takes a change from a read asked for after the last answer, with no other read", async () => {
    const { server, guest, ask, rest } = await sending(() => {});
    server.count = BIN;
    await (await ask("read"))();
    assert.ok(offered(guest));
    server.count = null;
    await (await ask("read"))();
    assert.ok(!offered(guest));
    assert.equal(await rest(), 0);
  });

  for (const pair of [
    ["read", "timer"],
    ["timer", "read"],
  ] as const)
    for (const [first, second] of [
      [0, 1],
      [1, 0],
    ] as const)
      for (const revoked of [true, false])
        it(`settles a count ${revoked ? "taken away" : "assigned"} between ${pair.join(" and ")}, ${first ? "the second" : "the first"} processed first`, async () => {
          const { server, guest, answers, rest } = await sending(
            (s) => {
              s.count = revoked ? BIN : null;
            },
            ...pair,
          );
          await answers[first]?.();
          server.count = revoked ? null : BIN;
          server.reads = 0;
          await answers[second]?.();
          assert.ok(!offered(guest), "not offered while in doubt");
          assert.deepEqual(guest.offers, ["Stop my timer", words.heading]);
          assert.deepEqual(guest.shows, TYPED);
          assert.equal(await rest(), 1);
          assert.equal(offered(guest), !revoked);
        });

  it("takes a newer order's own fields, and still asks about the rest", async () => {
    const { server, guest, answers, rest } = await sending(
      (s) => {
        s.count = BIN;
      },
      "read",
      "read",
    );
    await answers[1]?.();
    server.become("complete");
    server.count = null;
    await answers[0]?.();
    assert.ok(guest.parts.includes("CloseOutSummary"));
    assert.ok(!offered(guest));
    assert.equal(await rest(), 1);
    assert.ok(!offered(guest));
  });

  it("won't have the work started while its approval is in doubt", async () => {
    const server = hum();
    server.count = BIN;
    server.become("scheduled");
    const guest = await open(server);
    const start = () =>
      seen(guest.work()).find(
        (e) => e.type === "button" && e.props.children === "Start work",
      )?.props.disabled;
    assert.equal(start(), false);
    server.queue = true;
    // The count button reads the work order again.
    countButton(guest)?.props.onClick();
    countButton(guest)?.props.onClick();
    await guest.settled();
    const [older, newer] = server.requests.splice(0);
    await newer?.process();
    await guest.settled();
    server.approval = { state: "held" };
    await older?.process();
    await guest.settled();
    assert.equal(start(), true);
    server.approval = null;
    await server.requests.shift()?.process();
    await guest.settled();
    assert.equal(start(), false);
    assert.equal(server.requests.length, 0);
  });

  for (const moved of [false, true])
    it(`settles who wrote the title ${moved ? "on a newer order" : "on the same order"} with one fresh read`, async () => {
      const { server, guest, answers, rest } = await sending(
        () => {},
        "read",
        "read",
      );
      await answers[1]?.();
      server.credit = { kind: "agent", name: "Line helper" };
      if (moved) server.become("in_progress");
      await answers[0]?.();
      const { version, title_by } = held(guest).work_order;
      assert.equal(version, moved ? 2 : 1, "the row is the newest");
      assert.equal(title_by, null, "the credit waits");
      assert.equal(await rest(), 1);
      assert.deepEqual(held(guest), server.now().value);
    });

  it("asks once for a run of answers that differ, and again only if one lands on the check", async () => {
    const { server, guest, rest } = await sending((s) => {
      s.count = BIN;
    });
    const old = await judged(server, guest, 5);
    server.count = null;
    const [fresh] = await judged(server, guest);
    await fresh?.();
    server.reads = 0;
    for (const answer of old) await answer();
    assert.equal(server.reads, 1, "one check at a time");
    assert.ok(!offered(guest));
    // Four of them landed while the check was out, so it can't settle it alone.
    assert.equal(await rest(), 2);
    assert.ok(!offered(guest));
    assert.equal(server.requests.length, 0);
  });

  it("keeps the count back, and the job there, when the check can't be made", async () => {
    const { server, guest, answers, rest } = await sending(
      (s) => {
        s.count = BIN;
      },
      "read",
      "read",
    );
    await answers[1]?.();
    server.count = null;
    await answers[0]?.();
    server.fail.detail = DOWN;
    server.reads = 0;
    assert.equal(await rest(), 1);
    assert.equal(server.reads, 0, "it doesn't keep trying");
    assert.ok(!offered(guest));
    assert.deepEqual(guest.shows, TYPED);
    server.count = BIN;
    guest.ask();
    await guest.settled();
    assert.equal(await rest(), 1);
    assert.ok(offered(guest));
  });

  it("goes when the check finds access lost", async () => {
    const { server, guest, answers, rest } = await sending(
      (s) => {
        s.count = BIN;
      },
      "read",
      "read",
    );
    await answers[1]?.();
    server.count = null;
    await answers[0]?.();
    server.allowed = false;
    assert.equal(await rest(), 1);
    assert.ok(guest.parts.includes("Retry"));
    assert.ok(!guest.parts.includes("header"));
  });

  it("takes nothing at all from a read sent before access was lost", async () => {
    const server = hum();
    const guest = await saved(server);
    const [stale] = await judged(server, guest);
    server.allowed = false;
    guest.ask();
    await guest.settled();
    server.allowed = true;
    server.count = BIN;
    server.extra = { media: [{ id: "m1", kind: "photo" }] };
    server.write({ note: "Isolated at the pump" });
    await guest.retry();
    const stood = structuredClone(held(guest));
    await stale?.();
    assert.deepEqual(held(guest), stood);
    assert.ok(offered(guest));
  });

  it("asks Hum when a Complete from before access was lost lands after Retry", async () => {
    const { server, guest, rest } = await sending(() => {});
    server.queue = false;
    const { editCloseOut } = server.works;
    let late = () => {};
    server.works.editCloseOut = async (id, changes) => {
      await new Promise<void>((done) => {
        late = done;
      });
      return editCloseOut(id, changes);
    };
    const under = complete(guest);
    await land();
    server.allowed = false;
    guest.ask();
    await under;
    server.allowed = true;
    await guest.retry();
    late();
    await guest.settled();
    await rest();
    assert.equal(server.status, "complete");
    assert.ok(guest.parts.includes("CloseOutSummary"));
    assert.ok(!guest.parts.includes("CloseOutEditor"));
  });

  async function counting() {
    const at = await sending((s) => {
      s.count = BIN;
    });
    countButton(at.guest)?.props.onClick();
    await at.guest.settled();
    await at.rest();
    assert.ok(windowOpen(at.guest));
    const [old] = await judged(at.server, at.guest);
    return { ...at, old };
  }

  it("keeps an open count window, out of sight, until the count is confirmed", async () => {
    const { server, guest, ask, old, rest } = await counting();
    const { count } = server;
    server.count = null;
    const odd = await judged(server, guest);
    server.count = count;
    await old?.();
    await odd[0]?.();
    assert.ok(!windowOpen(guest), "out of sight");
    assert.ok(
      elements(guest.work()).some((e) => nameOf(e) === "BinCountDialog"),
      "but kept, with what is typed",
    );
    assert.equal(await rest(), 1);
    assert.ok(windowOpen(guest));
    assert.ok(ask);
  });

  it("closes it for good when the count is taken away", async () => {
    const { server, guest, ask, old, rest } = await counting();
    server.count = null;
    await (await ask("read"))();
    assert.ok(!windowOpen(guest));
    await old?.();
    await rest();
    assert.ok(!windowOpen(guest));
    server.count = BIN;
    await (await ask("read"))();
    assert.ok(offered(guest));
    assert.ok(!windowOpen(guest), "it doesn't open by itself");
  });
});

// The notice sits outside the job's page, so it outlives it: hovered, it
// stayed for good, with the job's code, after the job was taken away.
describe("a guest's notice that names a job", () => {
  afterEach(unmountAll);
  const DONE = words.completed("WO-0008");

  /** Complete pressed and done by Hum, which `answer` lets it say. */
  async function completing() {
    const server = hum();
    const guest = await saved(server);
    const { move } = server.works;
    let answer: (instead?: Answer) => void = () => {};
    server.works.move = async () => {
      const got = await move();
      return new Promise((done) => {
        answer = (instead) => done(instead ?? got);
      });
    };
    const pressed = complete(guest);
    await pressed;
    assert.equal(guest.notice?.text, SAVED_NOTICE);
    return {
      server,
      guest,
      answer: async (instead?: Answer) => {
        answer(instead);
        await guest.settled();
      },
    };
  }
  const SAVED_NOTICE = words.savedForLater;

  it("says a job is Complete once, and leaves it up, while it is still theirs", async () => {
    const { guest, answer } = await completing();
    await answer();
    const first = guest.notice;
    assert.equal(first?.text, DONE);
    assert.equal(first?.done, true);
    await guest.reload();
    // The same message, so it is said once and its time runs on.
    assert.equal(guest.notice, first);
  });

  it("goes when the next read finds the job taken away", async () => {
    const { server, guest, answer } = await completing();
    const read = server.works.detail;
    server.works.detail = async (...args) => {
      // The planner acts between the Complete and this read.
      assert.equal(guest.notice?.text, DONE);
      server.allowed = false;
      return read(...args);
    };
    await answer();
    assert.ok(guest.parts.includes("Retry"), "the load error shows");
    assert.equal(guest.notice, null);
  });

  it("isn't raised by a Complete that answers after the job was taken away", async () => {
    const { server, guest, answer } = await completing();
    server.allowed = false;
    guest.ask();
    await guest.settled();
    assert.ok(guest.parts.includes("Retry"));
    // A later notice than the one it would have cleared.
    guest.raise("Something else");
    await answer();
    assert.equal(server.status, "complete");
    assert.equal(guest.notice?.text, "Something else");
    server.allowed = true;
    await guest.retry();
    assert.equal(guest.notice?.text, "Something else", "nor by a Retry later");
  });

  it("goes as soon as access is in doubt, and isn't said twice once confirmed", async () => {
    const server = hum();
    const guest = await saved(server);
    guest.raise(DONE, WO);
    const check = await checking(guest, server);
    assert.equal(guest.notice, null);
    await check(true);
    assert.ok(guest.parts.includes("header"));
    assert.equal(guest.notice, null);
  });

  for (const theirs of [true, false])
    it(`waits when raised during the check, then ${theirs ? "is said once" : "goes with the job"}`, async () => {
      const { server, guest, answer } = await completing();
      const check = await checking(guest, server);
      await answer();
      assert.equal(guest.notice, null);
      await check(theirs);
      const said = guest.notice as Props | null;
      assert.equal(said?.text, theirs ? DONE : undefined);
    });

  it("leaves another job's notice, and one that names no job", async () => {
    for (const job of ["b0000000-0000-4000-8000-00000000000b", undefined]) {
      const server = hum();
      const guest = await saved(server);
      guest.raise("Something else", job);
      server.fail.detail = GONE;
      guest.ask();
      await guest.settled();
      assert.ok(guest.parts.includes("Retry"));
      assert.equal(guest.notice?.text, "Something else");
      unmountAll();
    }
  });

  // A closed page can't judge what may show: it knows nothing of what the page
  // open now has learned. So it has no say, whatever it is answered.
  const OTHER = "b0000000-0000-4000-8000-00000000000b";
  const REFUSED: Answer = {
    ok: false,
    error: { error: "work_order_closeout_draft_changed" },
  };

  it("independent: late Complete after leaving and reopening a revoked job is silent", async () => {
    const { server, guest, answer } = await completing();
    guest.leave();
    server.allowed = false;
    assert.ok((await guest.reopen()).includes("Retry"));
    assert.equal(guest.notice, null);
    server.queue = true;
    await answer();
    const lateNotice = guest.notice;
    assert.equal(server.requests.length, 1, "the old instance asked again");
    await server.requests.shift()?.process();
    await guest.settled();
    assert.equal(
      lateNotice,
      null,
      "the closed Work must not post to the live shell after access was denied",
    );
  });

  it("review probe: leaving still reports that Complete was refused", async () => {
    const { server, guest, answer } = await completing();
    // `completing` has Hum do it. A refusal leaves the job as it was, or the
    // next read would show it Complete and there would be nothing to report.
    server.become("in_progress");
    guest.leave();
    await guest.reopen();
    await answer(REFUSED);
    assert.ok(
      guest.notice?.text && guest.notice.text !== SAVED_NOTICE,
      "the refusal is visible after leaving",
    );
  });

  const ANSWERS: [string, Answer | undefined][] = [
    ["is done", undefined],
    ["is refused", REFUSED],
    ["finds the job taken away", GONE],
    ["never got through", DOWN],
  ];
  for (const [how, got] of ANSWERS) {
    it(`names no job when a closed page's Complete ${how} and access was lost`, async () => {
      const { server, guest, answer } = await completing();
      guest.leave();
      server.allowed = false;
      await guest.reopen();
      server.queue = true;
      await answer(got);
      assert.notEqual(
        guest.notice?.text,
        DONE,
        "not even until it reads again",
      );
      server.queue = false;
      for (const { process } of server.requests.splice(0)) await process();
      await guest.settled();
      // The shell's own notice names no job, so it is safe to say.
      // Its answers were saved before it was refused.
      const late =
        got === undefined
          ? undefined
          : got === DOWN
            ? guestCopy.closeOutUnanswered
            : guestCopy.closeOutPartly;
      assert.equal(guest.notice?.text, late);
      assert.ok(guest.parts.includes("Retry"));
      guest.dismiss();
      server.allowed = true;
      await guest.retry();
      assert.equal(guest.notice, null, "nor by a Retry later");
    });

    it(`is left to the page open now when a closed page's Complete ${how}`, async () => {
      for (const path of [[WO], [OTHER], [OTHER, WO]]) {
        const { guest, answer } = await completing();
        for (const job of path) {
          guest.leave();
          await guest.reopen(job);
        }
        const job = path.at(-1);
        guest.raise("From the open page", job);
        const { notice } = guest;
        await answer(got);
        assert.equal(guest.notice, notice, path.join());
        assert.equal(guest.page.id, job);
        assert.ok(guest.parts.includes("header"), "the job still shows");
        unmountAll();
      }
    });
  }

  it("goes when the guest leaves the job, but one that names no job stays", async () => {
    const server = hum();
    const guest = await saved(server);
    guest.raise(DONE, WO);
    guest.leave();
    assert.equal(guest.notice, null);
    await guest.reopen();
    guest.raise("Something else");
    guest.leave();
    const left = guest.notice as Props | null;
    assert.equal(left?.text, "Something else");
  });

  it("works as usual on a job left and opened again", async () => {
    const server = hum();
    const guest = await saved(server);
    guest.leave();
    await guest.reopen(OTHER);
    guest.leave();
    await guest.reopen();
    await complete(guest);
    assert.equal(guest.notice?.text, DONE);
    server.allowed = false;
    await guest.reload();
    assert.equal(guest.notice, null, "and goes with the job");
  });

  it("can't be touched by anything a closed page was given", async () => {
    const guest = await open(hum());
    const { given } = guest;
    guest.leave();
    await guest.reopen();
    guest.raise(DONE, WO);
    const { notice } = guest;
    const { photos } = guest.given;
    const calls: Record<string, unknown[]> = {
      notify: ["Too late", true, WO],
      hide: [WO],
      reveal: [WO],
      retract: [WO],
      settled: [WO, "timer", 0],
      onStanding: [WO, null],
      addPhoto: [SITE, WO, new File(["x"], "a.jpg", { type: "image/jpeg" })],
      retryPhoto: ["p1"],
      dropPhoto: ["p1"],
      onBack: [],
      onFollow: [OTHER],
      onRead: [WO, { status: "complete" }, 0],
      // These two outlive the page, and say nothing of themselves.
      begin: [WO, "start", { at: 0 }],
      now: [],
    };
    assert.deepEqual(
      Object.keys(given)
        .filter((name) => typeof given[name] === "function")
        .sort(),
      Object.keys(calls).sort(),
      "every callback the job page gets is tried here",
    );
    for (const [name, args] of Object.entries(calls)) {
      given[name](...args);
      assert.equal(guest.notice, notice, name);
      assert.equal(guest.page.id, WO, name);
      assert.deepEqual(guest.given.photos, photos, name);
    }
    guest.given.retract(WO);
    assert.equal(guest.notice, null);
  });

  it("isn't raised in a closed page's words by its timer or count", async () => {
    for (const press of ["timer", "count"]) {
      const server = hum();
      server.count = {
        id: "count-1",
        bin_id: "bin-1",
        part_name: "Seal kit",
        storeroom_name: "Main store",
        bin_name: "A1",
        balance_version: 1,
        state: "ready",
      };
      const guest = await open(server);
      server.queue = true;
      if (press === "timer") guest.timer("Start my timer");
      else
        seen(guest.work())
          .find((e) => e.props.children === partsCopy.binCount.action)
          ?.props.onClick();
      const [late] = server.requests.splice(0);
      assert.ok(late);
      server.queue = false;
      guest.leave();
      await guest.reopen();
      server.fail[press === "timer" ? "logTime" : "detail"] = DOWN;
      await late.process();
      await guest.settled();
      // The timer's failure is the shell's to say, in its own words.
      assert.equal(
        guest.notice?.text,
        press === "timer" ? guestCopy.timerUnanswered : undefined,
      );
      assert.ok(!guest.parts.includes("BinCountDialog"));
      unmountAll();
    }
  });
});

// An assignment's id says which count a window was opened for, never whether it
// can still be made: another tab can record it under the same id.
describe("a guest's bin count window", () => {
  const real = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = real;
    unmountAll();
  });

  const BIN = {
    id: "count-1",
    bin_id: "bin-1",
    part_name: "Seal kit",
    storeroom_name: "Main store",
    bin_name: "A1",
    balance_version: 1,
    state: "ready",
  };
  const POSTED = { status: 200, body: { outcome: "posted", id: "count-1" } };
  const TAKEN = { status: 409, body: { error: "id_taken" } };
  const offered = (guest: Guest) =>
    seen(guest.work()).find(
      (e) =>
        e.type === "button" && e.props.children === partsCopy.binCount.action,
    );
  const shown = (guest: Guest) => guest.parts.includes("BinCountDialog");
  const element = (guest: Guest) =>
    elements(guest.work()).find((e) => nameOf(e) === "BinCountDialog");

  /** The window open with a count typed, and what it sends to Hum. */
  async function counting() {
    const server = hum();
    server.count = BIN;
    const guest = await saved(server);
    offered(guest)?.props.onClick();
    await guest.settled();
    assert.ok(shown(guest));
    const sent: Props[] = [];
    let answer: (got: typeof POSTED | typeof TAKEN | null) => void = () => {};
    globalThis.fetch = (async (_: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return new Promise((done, fail) => {
        answer = (got) =>
          got
            ? done(
                new Response(JSON.stringify(got.body), { status: got.status }),
              )
            : fail(new TypeError("no answer"));
      });
    }) as typeof fetch;
    const opened = element(guest) as Drawn;
    const box = mount(opened.type, opened.props);
    const draw = () => {
      const now = element(guest);
      if (now) box.update(now.props);
      return box.tree();
    };
    const type = (kind: string, value: string) => {
      const field = elements(draw()).find((e) =>
        kind === "textarea" ? e.type === kind : nameOf(e) === kind,
      );
      assert.ok(field, kind);
      field.props.onChange({ target: { value } });
    };
    type("InputGroupInput", "7");
    type("textarea", "Shelf recount");
    const press = async () => {
      one(draw(), "Modal").props.onSubmit({ preventDefault() {} });
      await guest.settled();
      draw();
    };
    const typed = () =>
      elements(draw()).find((e) => nameOf(e) === "InputGroupInput")?.props
        .value;
    /** A read asked for now, answered at once. */
    const read = async () => {
      guest.ask();
      await guest.settled();
    };
    /** A read Hum judges now, answered when called. */
    const judged = async () => {
      server.hold = true;
      guest.ask();
      await guest.settled();
      const [done] = server.waiting.splice(0);
      server.hold = false;
      return async () => {
        done?.();
        await guest.settled();
      };
    };
    /** Two overlapping answers that differ, and the fresh read held back. */
    const doubt = async (next: Props | null) => {
      const old = await judged();
      server.count = next;
      const newer = await judged();
      await old();
      server.queue = true;
      await newer();
      return async () => {
        server.queue = false;
        await server.requests.shift()?.process();
        await guest.settled();
      };
    };
    return {
      server,
      guest,
      sent,
      press,
      typed,
      read,
      doubt,
      answer: async (got: Parameters<typeof answer>[0]) => {
        answer(got);
        await guest.settled();
        draw();
        await guest.settled();
      },
    };
  }

  const GONE_WAYS: [string, Props | null, boolean][] = [
    ["recorded in another tab", { ...BIN, state: "recorded" }, false],
    ["sent for review in another tab", { ...BIN, state: "review" }, false],
    ["rejected", { ...BIN, state: "rejected" }, false],
    ["taken away", null, false],
    ["assigned anew", { ...BIN, id: "count-2" }, true],
    ["moved to another bin", { ...BIN, bin_id: "bin-2", bin_name: "B4" }, true],
  ];
  for (const [how, next, anew] of GONE_WAYS)
    for (const overlaps of [true, false])
      it(`goes for good once its count is ${how}, ${overlaps ? "after a check" : "by a plain read"}`, async () => {
        const { server, guest, sent, press, read, doubt } = await counting();
        if (overlaps) {
          const settle = await doubt(next);
          assert.ok(!shown(guest), "out of sight while in doubt");
          assert.ok(!offered(guest));
          await press();
          assert.equal(sent.length, 0, "nothing goes from a window in doubt");
          await settle();
        } else {
          server.count = next;
          await read();
        }
        assert.equal(element(guest), undefined);
        assert.equal(Boolean(offered(guest)), anew);
        await press();
        assert.equal(sent.length, 0, "nor from one whose count is gone");
        server.count = BIN;
        await read();
        assert.ok(offered(guest));
        assert.ok(!shown(guest), "it doesn't open by itself");
      });

  it("comes back with what was typed when the count is still ready", async () => {
    const { server, guest, sent, press, typed, doubt } = await counting();
    const settle = await doubt({ ...BIN, state: "recorded" });
    server.count = BIN;
    await settle();
    assert.ok(shown(guest));
    assert.equal(typed(), "7");
    await press();
    assert.equal(sent.length, 1);
  });

  it("stays when only stock or the bin's name changed, and says which stock it saw", async () => {
    const { server, guest, sent, press, typed, read } = await counting();
    server.count = { ...BIN, balance_version: 2, bin_name: "A1 left" };
    await read();
    assert.ok(shown(guest));
    assert.equal(typed(), "7");
    assert.equal(element(guest)?.props.bin.bin_name, "A1 left");
    await press();
    // Hum replays the moves since, or asks for a recount. A newer number here
    // would claim a count of stock the guest never saw.
    assert.equal(sent[0]?.balance_version, 1);
  });

  for (const overlaps of [true, false])
    it(`lets its own save land when a read says Recorded first, ${overlaps ? "by a check" : "plainly"}`, async () => {
      const at = await counting();
      await at.press();
      assert.equal(at.sent.length, 1);
      const recorded = { ...BIN, state: "recorded" };
      if (overlaps) await (await at.doubt(recorded))();
      else {
        at.server.count = recorded;
        await at.read();
      }
      assert.ok(!shown(at.guest), "out of sight");
      assert.ok(element(at.guest), "but there for its answer");
      const { notice } = at.guest;
      at.server.reads = 0;
      await at.answer(POSTED);
      assert.equal(element(at.guest), undefined);
      assert.equal(at.server.reads, 1, "saved: it reads the job again");
      assert.equal(at.guest.notice, notice, "nothing says it failed");
    });

  it("says nothing failed when its save's answer is lost but a read says Recorded", async () => {
    const at = await counting();
    await at.press();
    at.server.count = { ...BIN, state: "recorded" };
    await at.read();
    const { notice } = at.guest;
    await at.answer(null);
    assert.equal(element(at.guest), undefined);
    assert.equal(at.guest.notice, notice);
  });

  for (const first of ["the read", "the refusal"])
    it(`says its count wasn't taken when another tab's was, ${first} first`, async () => {
      const at = await counting();
      await at.press();
      const settle = await at.doubt({ ...BIN, state: "recorded" });
      if (first === "the read") await settle();
      await at.answer(TAKEN);
      if (first !== "the read") await settle();
      assert.equal(element(at.guest), undefined);
      assert.equal(at.guest.notice?.text, partsCopy.binCount.blocked);
    });

  it("goes with the job, its save under way too, and stays gone after Retry", async () => {
    const at = await counting();
    await at.press();
    at.server.allowed = false;
    await at.read();
    assert.ok(at.guest.parts.includes("Retry"));
    assert.equal(element(at.guest), undefined);
    await at.answer(TAKEN);
    assert.ok(at.guest.parts.includes("Retry"));
    at.server.allowed = true;
    await at.guest.retry();
    assert.ok(offered(at.guest));
    assert.ok(!shown(at.guest));
  });
});

// A notice belongs to one visit. A photo is the guest's own, so it belongs to
// its job, for as long as they are signed in.
describe("a guest's unsent photo", () => {
  afterEach(unmountAll);
  const OTHER = "b0000000-0000-4000-8000-00000000000b";
  const ADD = guestCopy.addPhoto;
  const AGAIN = guestCopy.retryPhoto;
  const refused = (reason: string) => ({
    ok: false,
    error: { error: "refused", reason },
  });

  /** A photo whose preparing waits for `ready`. */
  function photo(words: string) {
    const file = new File([words], `${words}.jpg`, { type: "image/jpeg" });
    const read = file.arrayBuffer.bind(file);
    let ready = () => {};
    const wait = new Promise<void>((done) => {
      ready = done;
    });
    file.arrayBuffer = () => wait.then(read);
    return { file, ready: () => ready() };
  }

  async function bounded(event: Promise<unknown>, description: string) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        event,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`Timed out waiting for ${description}`)),
            5000,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** The job open, and each upload Hum was asked for, answered by hand. */
  async function shooting() {
    const server = hum();
    const guest = await open(server);
    const sent: {
      job: string;
      id: string;
      words: string;
      answer: (got: unknown) => Promise<void>;
    }[] = [];
    let recorded = () => {};
    Object.assign(server.guests, {
      addPhoto: async (_: string, job: string, { id, file }: Props) => {
        const words = await file.text();
        return new Promise((done) => {
          sent.push({
            job,
            id,
            words,
            answer: async (got) => {
              done(got);
              await guest.settled();
            },
          });
          recorded();
        });
      },
    });
    const waitForSends = async (count: number) => {
      if (sent.length < count) {
        await bounded(
          new Promise<void>((done) => {
            recorded = () => {
              if (sent.length >= count) done();
            };
          }),
          `photo send ${count}`,
        );
      }
      await guest.settled();
      assert.equal(sent.length, count);
    };
    /** Picks a photo and lets it be prepared. */
    const shoot = async (words: string) => {
      const expected = sent.length + 1;
      const { file, ready } = photo(words);
      await guest.pick(file);
      ready();
      await waitForSends(expected);
    };
    return { server, guest, sent, waitForSends, shoot };
  }

  it("is kept when it fails after the guest left while it was being prepared", async () => {
    const { guest, sent, waitForSends } = await shooting();
    const { file, ready } = photo("casing");
    await guest.pick(file);
    assert.equal(guest.photo, `${ADD} off`);
    guest.leave();
    ready();
    await waitForSends(1);
    assert.equal(sent.length, 1);
    await sent[0]?.answer(DOWN);
    assert.equal(guest.notice, null);
    await guest.reopen();
    assert.equal(guest.photo, AGAIN);
    await guest.again();
    await waitForSends(2);
    assert.deepEqual(
      sent.map((s) => [s.job, s.words, s.id]),
      [
        [WO, "casing", sent[0]?.id],
        [WO, "casing", sent[0]?.id],
      ],
    );
    await sent[1]?.answer({ ok: true });
    assert.equal(guest.photo, ADD);
    const said = guest.notice as Props | null;
    assert.equal(said?.text, guestCopy.photoAdded);
  });

  it("is kept when it fails after the guest left while it was being sent", async () => {
    const { guest, sent, shoot } = await shooting();
    await shoot("casing");
    guest.leave();
    await sent[0]?.answer(DOWN);
    await guest.reopen();
    assert.equal(guest.photo, AGAIN);
    assert.equal(guest.notice, null);
  });

  it("is done, and not offered again, when it is sent after the guest left", async () => {
    const { guest, sent, shoot } = await shooting();
    await shoot("casing");
    guest.leave();
    await sent[0]?.answer({ ok: true });
    await guest.reopen();
    assert.equal(guest.photo, ADD);
    assert.equal(guest.notice, null);
    assert.equal(sent.length, 1);
  });

  for (const [how, got, then] of [
    ["is stored", { ok: true }, ADD],
    ["fails", DOWN, AGAIN],
  ] as const)
    it(`can't be sent twice when the guest is back before it ${how}`, async () => {
      const { guest, sent, waitForSends } = await shooting();
      const { file, ready } = photo("casing");
      await guest.pick(file);
      guest.leave();
      await guest.reopen();
      assert.equal(guest.photo, `${ADD} off`, "being prepared");
      ready();
      await waitForSends(1);
      assert.equal(guest.photo, `${ADD} off`, "being sent");
      assert.equal(sent.length, 1);
      await sent[0]?.answer(got);
      assert.equal(guest.photo, then);
      assert.equal(guest.notice, null);
    });

  it("stays with its own job", async () => {
    const { guest, sent, shoot, waitForSends } = await shooting();
    await shoot("casing");
    guest.leave();
    await guest.reopen(OTHER);
    assert.equal(guest.photo, ADD);
    await shoot("motor");
    await sent[0]?.answer(DOWN);
    assert.equal(guest.photo, `${ADD} off`, "the other job's own photo");
    await sent[1]?.answer({ ok: true });
    assert.equal(guest.photo, ADD);
    guest.leave();
    await guest.reopen();
    await guest.again();
    await waitForSends(3);
    assert.deepEqual(
      sent.map((s) => [s.job, s.words]),
      [
        [WO, "casing"],
        [OTHER, "motor"],
        [WO, "casing"],
      ],
    );
  });

  it("is dropped once Hum turns out to hold it, though its answer was lost", async () => {
    const { server, guest, sent, shoot } = await shooting();
    await shoot("casing");
    guest.leave();
    await sent[0]?.answer(DOWN);
    const held = { id: sent[0]?.id, verified_at: "2026-12-30T10:00:00.000Z" };
    server.extra = { media: [held] };
    await guest.reopen();
    assert.equal(guest.photo, ADD);
    // A supervisor deletes it: it was sent, so it doesn't come back.
    server.extra = { media: [] };
    guest.ask();
    await guest.settled();
    assert.equal(guest.photo, ADD);
  });

  it("is kept when refused while the guest was away, to say why, then goes", async () => {
    const { guest, sent, shoot, waitForSends } = await shooting();
    await shoot("casing");
    guest.leave();
    await sent[0]?.answer(refused("file_too_large"));
    await guest.reopen();
    assert.equal(guest.notice, null);
    await guest.again();
    await waitForSends(2);
    await sent[1]?.answer(refused("file_too_large"));
    const said = guest.notice as Props | null;
    assert.equal(said?.text, guestCopy.photoTooLarge);
    assert.equal(guest.photo, ADD);
  });

  it("isn't shown or sent once access is lost, and comes back with it", async () => {
    const { server, guest, sent, waitForSends } = await shooting();
    const { file, ready } = photo("casing");
    const { outcome } = await guest.pick(file);
    guest.leave();
    server.allowed = false;
    assert.ok((await guest.reopen()).includes("Retry"));
    ready();
    assert.ok(outcome);
    assert.equal(await bounded(outcome, "photo preparation"), null);
    await guest.settled();
    assert.equal(sent.length, 0, "Hum is known to refuse it");
    assert.equal(guest.photo, undefined);
    assert.equal(guest.notice, null);
    server.allowed = true;
    await guest.retry();
    assert.equal(guest.photo, AGAIN);
    await guest.again();
    await waitForSends(1);
    assert.equal(sent.length, 1);
  });

  it("gets a new id once Hum refused it for want of access", async () => {
    // Hum answers a refused id the same way for good.
    const { server, guest, sent, shoot, waitForSends } = await shooting();
    await shoot("casing");
    server.allowed = false;
    await sent[0]?.answer(refused("not_allowed"));
    assert.equal(guest.photo, undefined);
    server.allowed = true;
    await guest.retry();
    await guest.again();
    await waitForSends(2);
    assert.equal(sent[1]?.words, "casing");
    assert.notEqual(sent[1]?.id, sent[0]?.id);
  });

  for (const how of ["signs out", "is changed by another tab"])
    it(`goes, unsent, when the person ${how}`, async () => {
      const { guest, sent, shoot } = await shooting();
      await shoot("casing");
      await sent[0]?.answer(DOWN);
      assert.equal(guest.photo, AGAIN);
      guest.leave();
      await guest.reopen(OTHER);
      const { file, ready } = photo("motor");
      const { outcome } = await guest.pick(file);
      guest.leave();
      if (how === "signs out") guest.signIn("g2");
      else await guest.become("g2");
      ready();
      assert.ok(outcome);
      assert.equal(await bounded(outcome, "photo preparation"), null);
      await guest.settled();
      assert.equal(sent.length, 1, "nothing goes out as someone else");
      for (const job of [WO, OTHER]) {
        await guest.reopen(job);
        assert.equal(guest.photo, ADD);
        guest.leave();
      }
    });

  const NONE = guestCopy.noPhotos;
  const DONE = guestCopy.photoAdded;
  type Shot = Awaited<ReturnType<typeof shooting>>;
  const says = (guest: Guest) => guest.notice?.text as string | undefined;
  /** The photos the page shows, or that it says there are none. */
  const shows = (guest: Guest) => {
    const parts = seen(guest.work());
    const list = parts.find((e) => nameOf(e) === "Attachments");
    return list
      ? list.props.detail.media.map((m: Props) => m.id)
      : parts.some((e) => e.props.children === NONE)
        ? NONE
        : [];
  };
  const stored = (...ids: (string | undefined)[]) => ({
    media: ids.map((id) => ({
      id,
      kind: "photo",
      verified_at: "2026-12-30T10:00:00.000Z",
    })),
  });
  /** A photo on its way, with the guest back on its job. */
  async function back(at?: Shot) {
    const shot = at ?? (await shooting());
    await shot.shoot("casing");
    shot.guest.leave();
    await shot.guest.reopen();
    assert.equal(shot.guest.photo, `${ADD} off`);
    const { sent, server } = shot;
    const last = sent.at(-1);
    return {
      ...shot,
      id: last?.id,
      /** Hum holds it, and says so. */
      land: async () => {
        server.extra = stored(...sent.map((s) => s.id));
        await last?.answer({ ok: true });
      },
    };
  }

  it("shows on the job opened again, once Hum has it, and says so once", async () => {
    const { server, guest, sent, id, land } = await back();
    const { reads } = server;
    await land();
    assert.deepEqual(shows(guest), [id]);
    assert.equal(server.reads, reads + 1);
    assert.equal(says(guest), DONE);
    assert.equal(guest.notice?.done, true);
    guest.dismiss();
    guest.ask();
    await guest.settled();
    assert.equal(guest.notice, null);
    assert.equal(guest.photo, ADD);
    assert.equal(sent.length, 1);
  });

  it("isn't denied, or offered again, while the read after it fails", async () => {
    const { server, guest, id, land } = await back();
    guest.note("Half a note");
    const { reads } = server;
    server.fail.detail = DOWN;
    await land();
    assert.equal(server.reads, reads + 1, "asked once");
    assert.deepEqual(shows(guest), []);
    assert.equal(guest.photo, ADD);
    assert.equal(guest.notice, null);
    assert.equal(guest.shows.note, "Half a note");
    guest.ask();
    await guest.settled();
    assert.deepEqual(shows(guest), [id]);
    assert.equal(says(guest), DONE);
    assert.equal(guest.shows.note, "Half a note");
  });

  it("says and shows nothing once access is lost", async () => {
    const { server, guest, land } = await back();
    server.allowed = false;
    await land();
    assert.ok(guest.parts.includes("Retry"));
    assert.ok(!guest.parts.includes("header"));
    assert.equal(guest.notice, null);
    assert.equal(guest.photo, undefined);
  });

  for (const where of ["on another job", "on the list"])
    it(`is not spoken of while the guest is ${where}`, async () => {
      const { server, guest, sent, land, id } = await back();
      guest.leave();
      if (where === "on another job") await guest.reopen(OTHER);
      const { reads } = server;
      server.queue = true;
      await land();
      assert.equal(guest.notice, null);
      assert.equal(server.reads, reads, "no page asks for it");
      if (where === "on another job") {
        assert.equal(shows(guest), NONE);
        assert.equal(guest.photo, ADD);
        guest.leave();
      }
      server.queue = false;
      await guest.reopen();
      assert.deepEqual(shows(guest), [id]);
      assert.equal(guest.notice, null, "it was there when the job opened");
      assert.equal(sent.length, 1);
    });

  it("leaves what is typed, and shows two sent one after another", async () => {
    const shot = await shooting();
    const first = await back(shot);
    const { guest, server, sent } = first;
    fill(guest);
    await first.land();
    assert.deepEqual(guest.shows, SAVED);
    guest.dismiss();
    const second = await back(shot);
    fill(guest);
    const { reads } = server;
    await second.land();
    assert.deepEqual(
      shows(guest),
      sent.map((s) => s.id),
    );
    assert.equal(server.reads, reads + 1);
    assert.equal(says(guest), DONE);
    assert.deepEqual(guest.shows, SAVED);
    assert.equal(sent.length, 2);
  });

  it("shows two that finish together", async () => {
    // One failed and is tried again beside a new one: both are on their way.
    const { server, guest, sent, shoot, waitForSends } = await shooting();
    await shoot("casing");
    await sent[0]?.answer(DOWN);
    const again = guest.given.photos[0].id;
    guest.given.addPhoto(
      SITE,
      WO,
      new File(["motor"], "motor.jpg", { type: "image/jpeg" }),
    );
    guest.given.retryPhoto(again);
    await waitForSends(3);
    guest.leave();
    await guest.reopen();
    assert.deepEqual(
      sent
        .slice(1)
        .map((s) => s.words)
        .sort(),
      ["casing", "motor"],
    );
    server.extra = stored(sent[1]?.id, sent[2]?.id);
    await Promise.all([
      sent[1]?.answer({ ok: true }),
      sent[2]?.answer({ ok: true }),
    ]);
    assert.equal(shows(guest).length, 2);
    assert.equal(says(guest), DONE);
    guest.dismiss();
    guest.ask();
    await guest.settled();
    assert.equal(guest.notice, null);
  });

  for (const first of ["the read", "the upload"])
    it(`shows when it ends beside the page's first read, ${first} first`, async () => {
      const { server, guest, sent, shoot } = await shooting();
      await shoot("casing");
      guest.leave();
      // Hum judged the first read before it had the photo.
      server.hold = true;
      await guest.reopen();
      assert.equal(server.waiting.length, 1);
      server.hold = false;
      server.extra = stored(sent[0]?.id);
      const read = async () => {
        server.waiting.splice(0)[0]?.();
        await guest.settled();
      };
      if (first === "the read") await read();
      await sent[0]?.answer({ ok: true });
      if (first === "the upload") await read();
      assert.deepEqual(shows(guest), [sent[0]?.id]);
      assert.equal(says(guest), DONE);
      guest.dismiss();
      guest.ask();
      await guest.settled();
      assert.equal(guest.notice, null);
      assert.equal(guest.photo, ADD);
    });

  it("is said once when a read has it before its upload is answered", async () => {
    const { server, guest, id, land } = await back();
    server.extra = stored(id);
    guest.ask();
    await guest.settled();
    assert.deepEqual(shows(guest), [id]);
    assert.equal(says(guest), DONE);
    guest.dismiss();
    const { reads } = server;
    await land();
    assert.equal(guest.notice, null);
    assert.equal(server.reads, reads, "nothing left to ask");
  });

  it("waits for Hum to verify it before it is called added", async () => {
    const { server, guest, id, sent } = await back();
    const { reads } = server;
    server.extra = { media: [{ id, kind: "photo", verified_at: null }] };
    await sent[0]?.answer({ ok: true });
    assert.equal(guest.notice, null);
    assert.equal(guest.photo, ADD);
    assert.notEqual(shows(guest), NONE);
    assert.equal(server.reads, reads + 1, "no loop");
    server.extra = stored(id);
    guest.ask();
    await guest.settled();
    assert.equal(says(guest), DONE);
  });

  it("is forgotten when Hum no longer has it by the read after", async () => {
    const { guest, sent } = await back();
    await sent[0]?.answer({ ok: true });
    assert.equal(shows(guest), NONE);
    assert.deepEqual(guest.given.photos, []);
    assert.equal(guest.notice, null);
  });

  it("leaves an open count window, and what is typed in it", async () => {
    const shot = await shooting();
    shot.server.count = {
      id: "count-1",
      bin_id: "bin-1",
      part_name: "Seal kit",
      storeroom_name: "Main store",
      bin_name: "A1",
      balance_version: 1,
      state: "ready",
    };
    const { guest, land } = await back(shot);
    guest.ask();
    await guest.settled();
    seen(guest.work())
      .find(
        (e) =>
          e.type === "button" && e.props.children === partsCopy.binCount.action,
      )
      ?.props.onClick();
    await guest.settled();
    const box = () =>
      elements(guest.work()).find((e) => nameOf(e) === "KeptWindow") as
        | (Drawn & { key: unknown })
        | undefined;
    const { key } = box() ?? {};
    assert.ok(key);
    await land();
    assert.equal(box()?.key, key, "the same window, so its count stays");
    assert.equal(box()?.props.mode, "visible");
  });

  it("review probe: a late upload appears on an already reopened job", async () => {
    const { server, guest, sent, shoot } = await shooting();
    await shoot("seal");
    const id = sent[0]?.id;
    assert.ok(id, "upload has started");
    // The probe was cut off here; the rest follows its description.
    guest.leave();
    await guest.reopen();
    assert.equal(shows(guest), NONE);
    server.extra = stored(id);
    await sent[0]?.answer({ ok: true });
    assert.deepEqual(shows(guest), [id]);
    assert.equal(says(guest), DONE);
  });
});

// A closed page can't speak. What the guest started there is still theirs, so
// the shell says if it failed, in words that name no work order.
describe("a failure after the guest left", () => {
  afterEach(unmountAll);
  const OTHER = "b0000000-0000-4000-8000-00000000000b";
  // Each of these is one Hum gives (`guest-late-answers-1725.test.ts`).
  const no = (error: string): Answer => ({ ok: false, error: { error } });
  const CHANGED = no("work_order_closeout_draft_changed");
  const DECIDED = no("work_order_closeout_draft_decided");
  const LOCKED = no("work_order_locked");
  const WAITING = no("work_order_waiting_approval");
  const START = "Start my timer";
  const STOP = "Stop my timer";
  const WORK = "Start work";
  /** Confirms the answers on a completed job, where no form is open. */
  const confirmOwn = (guest: Guest) => {
    const found = elements(guest.summary()).find(
      (e) => e.type === "button" && e.props.children === words.confirmOwn,
    );
    assert.ok(found, "it can be confirmed");
    found.props.onClick();
  };
  type Way = {
    how: string;
    press:
      | "work"
      | "start"
      | "stop"
      | "draft"
      | "dismiss"
      | "retry"
      | "confirm"
      | "complete";
    got: Answer;
    text: string;
    /** The open page says it beside the form, with no notice. */
    inline?: boolean;
  };
  const WAYS: Way[] = [
    {
      how: "a refused Start work",
      press: "work",
      got: no("work_order_status_changed"),
      text: guestCopy.startRefused,
    },
    {
      how: "a Start work held for approval",
      press: "work",
      got: WAITING,
      text: guestCopy.startRefused,
    },
    {
      how: "an unanswered Start work",
      press: "work",
      got: DOWN,
      text: guestCopy.startUnanswered,
    },
    {
      how: "a refused Dismiss",
      press: "dismiss",
      got: DECIDED,
      text: guestCopy.draftRefused,
    },
    {
      how: "a refused Try again on a draft",
      press: "retry",
      got: no("work_order_closeout_draft_ai_off"),
      text: guestCopy.draftRefused,
    },
    {
      how: "a refused Confirm on a completed job",
      press: "confirm",
      got: no("work_order_closeout_changed"),
      text: guestCopy.closeOutRefused,
    },
    ...(["start", "stop"] as const).flatMap((press) => [
      {
        how: `a refused timer ${press}`,
        press,
        got: LOCKED,
        text: guestCopy.timerRefused,
      },
      {
        how: `an unanswered timer ${press}`,
        press,
        got: DOWN,
        text: guestCopy.timerUnanswered,
      },
    ]),
    {
      how: "a Confirm all refused for Hum's draft",
      press: "draft",
      got: CHANGED,
      text: guestCopy.closeOutRefused,
    },
    // Its answers were saved and confirmed by the steps before.
    {
      how: "a Complete refused for Hum's draft",
      press: "complete",
      got: CHANGED,
      text: guestCopy.closeOutPartly,
    },
    {
      how: "a Complete refused at its last step",
      press: "complete",
      got: LOCKED,
      text: guestCopy.closeOutPartly,
      inline: true,
    },
    {
      how: "an unanswered Complete",
      press: "complete",
      got: DOWN,
      text: guestCopy.closeOutUnanswered,
      inline: true,
    },
    {
      how: "an unanswered Confirm on a completed job",
      press: "confirm",
      got: DOWN,
      text: guestCopy.closeOutUnanswered,
      inline: true,
    },
    {
      how: "an unanswered Confirm all",
      press: "draft",
      got: DOWN,
      text: guestCopy.closeOutUnanswered,
      inline: true,
    },
    {
      how: "an unanswered Dismiss",
      press: "dismiss",
      got: DOWN,
      text: guestCopy.draftUnanswered,
      inline: true,
    },
    {
      how: "an unanswered Try again on a draft",
      press: "retry",
      got: DOWN,
      text: guestCopy.draftUnanswered,
      inline: true,
    },
  ];

  /** Hum's draft of the close-out, from a recording on the job. */
  const drafted = (
    state: "drafting" | "ready" | "failed" | "confirmed" | "dismissed",
  ) => ({
    media: [
      { id: "rec-1", kind: "recording", created_by: "g1", verified_at: "x" },
    ],
    closeout_draft: {
      id: WO,
      state,
      failed_reason: state === "failed" ? "unreachable" : null,
      source_media_id: "rec-1",
      transcript: "It leaked at the seal.",
      proposal: {
        problem: leaking,
        cause: wear,
        remedy: null,
        parts_used: null,
        note: null,
        follow_up: null,
      },
    },
  });

  it("owns a pending Save across visits, even for callbacks captured before rendering", async () => {
    const { server, guest } = await at("draft");
    guest.note(NOTE);
    server.queue = true;
    const save = guest.control(words.saveForLater).onClick;
    const complete = guest.control(words.complete).onClick;
    const proposal = guest.proposal();
    save();
    save();
    complete();
    proposal.onConfirmAll();
    proposal.onDismiss();
    await guest.settled();
    guest.leave();
    server.queue = false;
    assert.equal(server.requests.length, 1);
    const [patch] = server.requests.splice(0);
    assert.equal(patch?.call, "editCloseOut");
    for (let i = 0; i < 2; i++) {
      await guest.reopen();
      assert.equal(guest.shows.note, NOTE);
      assert.equal(guest.control(words.draft.saving)["aria-busy"], true);
      assert.equal(guest.proposal().online, false);
      server.queue = true;
      for (const label of [words.draft.saving, words.complete, words.cancel]) {
        assert.equal(guest.control(label).disabled, true);
        guest.tap(label);
      }
      guest.draft("ConfirmAll");
      guest.draft("Dismiss");
      guest.draft("Retry");
      save();
      complete();
      proposal.onConfirmAll();
      await guest.settled();
      assert.deepEqual(server.requests, []);
      server.queue = false;
      if (!i) guest.leave();
    }
    await patch.process();
    await guest.settled();
    assert.equal(server.attempts.length, 1);
    assert.equal(guest.control(words.saveForLater).disabled, false);
    assert.equal(guest.proposal().online, true);
    assert.equal(server.stored?.confirmed_at, null);
  });

  for (const action of ["save", "complete", "draft"]) {
    it(`sends the reviewed values before ${action} and stops on a stale PATCH`, async () => {
      const server = hum();
      const parts_used =
        action === "draft" ? null : [{ name: "Seal", quantity: 2 }];
      if (parts_used) server.write({ parts_used });
      if (action === "draft") server.extra = drafted("ready");
      const guest = await open(server);
      guest.note(NOTE);
      const edits = {
        cause: { key: "other", text: "Inspect bearing face" },
        parts_used: [{ name: "Seal", quantity: 9 }],
      };
      if (action === "draft") guest.proposal().onEdits(edits);
      if (action === "save") guest.part(words.quantityLabel(1), "7");
      server.write({ parts_used: [{ name: "Seal", quantity: 5 }] });
      server.fail.edit = no("work_order_closeout_changed");
      if (action === "complete") await complete(guest);
      else if (action === "draft") guest.draft("ConfirmAll");
      else await guest.press(words.saveForLater);
      await guest.settled();
      assert.deepEqual(server.reviews, [
        {
          problem: null,
          cause: null,
          remedy: null,
          parts_used,
          note: null,
        },
      ]);
      assert.equal(server.status, "in_progress");
      assert.equal(server.stored?.confirmed_at, null);
      assert.equal(guest.shows.note, NOTE);
      if (action === "draft") assert.deepEqual(guest.proposal().edits, edits);
      if (action === "save") {
        assert.deepEqual(guest.partNames(), ["Seal", "Seal"]);
        assert.equal(guest.partValue(words.quantityLabel(1)), "5");
        assert.equal(guest.partValue(words.quantityLabel(2)), "7");
      }
      assert.equal(unsavedDraft(), "close-out");
    });
  }

  for (const action of ["save", "complete", "draft"]) {
    it(`holds the note after a timer refresh through repeated ${action} refusals`, async () => {
      const server = hum();
      if (action === "draft") server.extra = drafted("ready");
      server.write({ note: "First inspection" });
      const guest = await open(server);
      guest.note(NOTE);
      guest.component(CASING);
      const edits = { cause: wear };
      if (action === "draft") guest.proposal().onEdits(edits);
      server.write({ note: "Staff inspection", problem: leaking });
      guest.timer("Start my timer");
      await guest.settled();
      guest.timer("Stop my timer");
      await guest.settled();
      assert.equal(guest.shows.note, NOTE);
      assert.equal(guest.shows.problem, "leaking");
      for (let attempt = 0; attempt < 2; attempt++) {
        assert.equal(guest.choice("note").checked, false);
        assert.equal(guest.control(words.saveForLater).disabled, true);
        assert.equal(guest.control(words.complete).disabled, true);
        if (action === "draft") guest.draft("ConfirmAll");
        else
          await guest.press(
            action === "complete" ? words.complete : words.saveForLater,
          );
        await guest.settled();
        assert.equal(server.reviews.length, 0);
        assert.equal(guest.shows.note, NOTE);
        assert.equal(guest.shows.component, CASING);
        assert.equal(server.stored?.note, "Staff inspection");
        if (action === "draft") assert.deepEqual(guest.proposal().edits, edits);
      }
      await guest.press(words.cancel);
      assert.equal(guest.shows.note, "Staff inspection");
      guest.note("Reviewed both");
      await guest.press(words.saveForLater);
      assert.equal((server.reviews.at(-1) as Props).note, "Staff inspection");
    });
  }

  async function openParts(keepSaved = false) {
    const server = hum();
    const ready = drafted("ready");
    server.extra = {
      ...ready,
      closeout_draft: {
        ...ready.closeout_draft,
        proposal: {
          ...ready.closeout_draft.proposal,
          parts_used: [
            { name: "Seal", quantity: 2 },
            { name: "Pin", quantity: 1 },
          ],
        },
      },
    };
    const setting = server.guests.closeOutSetting;
    server.guests.closeOutSetting = async () => {
      const result = await setting();
      const none = { required: [], close_automatically: false };
      result.value.rules = { ...result.value.rules, breakdown: none };
      return result;
    };
    const guest = await open(server);
    if (keepSaved) {
      guest.note(NOTE);
      server.write({ note: "Staff inspection" });
      guest.ask();
      await guest.settled();
      guest.choice("note", "saved").onChange();
      await guest.settled();
    }
    const given = guest.proposal();
    const rowOf = (guestRow: boolean) =>
      mount(
        RowEditor as never,
        {
          row: given.view.rows.find((r: Props) => r.field === "parts_used"),
          current: given.view.offer.parts_used,
          lists: given.lists,
          onDone: (parts_used: unknown) => given.onEdits({ parts_used }),
          onLeaveOut: () => {},
          onCancel: () => {},
          ...(guestRow && { guestRow: given.guestRow }),
        } as never,
      );
    const input = (row: ReturnType<typeof rowOf>, label: string) =>
      elements(row.tree()).find((e) => e.props["aria-label"] === label)
        ?.props ?? assert.fail(label);
    const row = rowOf(true);
    return { server, guest, row, rowOf, input };
  }

  for (const press of [words.saveForLater, words.complete]) {
    it(`keeps an open proposal quantity once after refused ${press}`, async () => {
      const { server, guest, row, input } = await openParts();
      guest.note(NOTE);
      input(row, words.quantityLabel(2)).onChange({ target: { value: "7" } });
      row.tree();
      server.write({ note: "Staff inspection" });
      server.fail.edit = CHANGED;
      await guest.press(press);
      await guest.settled();
      assert.equal(server.reviews.length, 1);
      assert.deepEqual(guest.partNames(), ["Seal", "Pin"]);
      assert.equal(guest.partValue(words.quantityLabel(2)), "7");
      guest.ask();
      await guest.settled();
      assert.deepEqual(guest.partNames(), ["Seal", "Pin"]);
    });
  }

  it("keeps an open proposal quantity when Keep saved leaves no PATCH", async () => {
    const { server, guest, row, input } = await openParts(true);
    input(row, words.quantityLabel(2)).onChange({ target: { value: "7" } });
    row.tree();
    await guest.press(words.saveForLater);
    row.unmount();
    const parts = [
      { name: "Seal", quantity: 2 },
      { name: "Pin", quantity: 7 },
    ];
    assert.equal(server.attempts.length, 0);
    assert.equal(guest.shows.note, "Staff inspection");
    assert.equal(
      guest.rows().some((e) => e.props["data-field"] === "note"),
      false,
    );
    assert.deepEqual(guest.proposal().edits.parts_used, parts);
    await guest.press(words.saveForLater);
    guest.leave();
    await guest.reopen();
    assert.deepEqual(guest.proposal().edits.parts_used, parts);
    assert.deepEqual(guest.partNames(), []);
    guest.follow(OTHER);
    guest.discard();
    guest.leave();
    await guest.reopen();
    assert.deepEqual(guest.proposal().edits, {});
    assert.equal(guest.shows.note, "Staff inspection");
    assert.equal(server.attempts.length, 0);
  });

  for (const keepSaved of [false, true])
    it(`keeps an edited proposal pick without a PATCH, Keep saved=${keepSaved}`, async () => {
      const { server, guest, row } = await openParts(keepSaved);
      row.unmount();
      const edits = { cause: { key: "other", text: "Loose fitting" } };
      guest.proposal().onEdits(edits);
      await guest.press(words.saveForLater);
      assert.deepEqual(guest.proposal().edits, edits);
      assert.equal(server.attempts.length, 0);
      await guest.press(words.cancel);
      assert.deepEqual(guest.proposal().edits, {});
    });

  it("keeps a proposal-only quantity local on Save for later", async () => {
    const { server, guest, row, input } = await openParts();
    input(row, words.quantityLabel(2)).onChange({ target: { value: "7" } });
    row.tree();
    await guest.press(words.saveForLater);
    assert.deepEqual(guest.proposal().edits.parts_used, [
      { name: "Seal", quantity: 2 },
      { name: "Pin", quantity: 7 },
    ]);
    assert.equal(server.patches.length, 0);
  });

  it("keeps an unnamed proposal quantity on Done", async () => {
    const { row, input, guest } = await openParts();
    const name = words.partNameLabel(2);
    input(row, words.quantityLabel(2)).onChange({ target: { value: "7" } });
    input(row, name).onChange({ target: { value: "" } });
    elements(row.tree())
      .find((e) => e.props.children === words.draft.done)
      ?.props.onClick();
    assert.equal(input(row, name)["aria-invalid"], true);
    assert.equal(input(row, words.quantityLabel(2)).value, "7");
    assert.deepEqual(guest.proposal().edits, {});
  });

  for (const press of [words.saveForLater, words.complete])
    it(`keeps a bad quantity in an open row of Hum's draft on ${press}`, async () => {
      const { server, guest, row, rowOf, input } = await openParts();
      const second = words.quantityLabel(2);
      input(row, second).onChange({ target: { value: "0" } });
      row.tree();
      await guest.press(press);
      assert.equal(guest.alert(), words.quantity);
      assert.deepEqual(
        [server.patches.length, server.status],
        [0, "in_progress"],
      );
      assert.equal(input(row, second).value, "0");
      const tied = input(row, second)["aria-describedby"];
      assert.equal(
        elements(row.tree()).find((e) => e.props.id === tied)?.props.children,
        words.quantity,
      );
      for (const other of [
        words.partNameLabel(1),
        words.quantityLabel(1),
        words.partNameLabel(2),
      ])
        assert.equal(input(row, other)["aria-invalid"], undefined, other);
      input(row, second).onChange({ target: { value: "3" } });
      row.tree();
      assert.equal(guest.alert(), undefined);
      assert.equal(input(row, second)["aria-invalid"], undefined);
      // Staff keep their row as it was.
      const staff = rowOf(false);
      input(staff, second).onChange({ target: { value: "0" } });
      elements(staff.tree())
        .find((e) => e.props.children === words.draft.done)
        ?.props.onClick();
      assert.ok(
        elements(staff.tree()).some((e) => e.props.className === "co-error"),
      );
      assert.equal(input(staff, second)["aria-invalid"], undefined);
    });

  it("moves edited suggestions once and keeps them after dismissal", async () => {
    const server = hum();
    const ready = drafted("ready");
    const parts_used = [{ name: "Packing ring", quantity: 4 }];
    server.extra = {
      ...ready,
      closeout_draft: {
        ...ready.closeout_draft,
        proposal: { ...ready.closeout_draft.proposal, parts_used },
      },
    };
    const guest = await open(server);
    guest.note(NOTE);
    guest.proposal().onEdits({ cause: wear, parts_used });
    server.write({
      cause: { key: "other", text: "Pressure" },
      parts_used: [{ name: "Seal", quantity: 2 }],
      note: "Staff inspection",
    });
    guest.ask();
    await guest.settled();
    assert.deepEqual(guest.proposal().moved, ["cause", "parts_used"]);
    assert.equal(guest.proposal().choiceLocked, true);
    assert.equal(guest.shows.cause, "wear");
    assert.deepEqual(guest.partNames(), ["Seal", "Packing ring"]);
    guest.draft("Dismiss");
    await guest.settled();
    assert.equal(guest.shows.note, NOTE);
    assert.equal(guest.shows.cause, "wear");
    assert.deepEqual(guest.partNames(), ["Seal", "Packing ring"]);
    assert.equal(guest.control(words.complete).disabled, true);
  });

  it("reloads a lost confirmation before another deliberate Complete", async () => {
    const server = hum();
    const guest = await open(server);
    const move = server.works.move;
    let moves = 0;
    server.works.move = async (...args) => {
      if (++moves === 1) {
        assert.ok(server.stored?.confirmed_at);
        server.write({ note: "Staff inspection", confirmed_at: null });
        return no("work_order_closeout_unconfirmed");
      }
      assert.ok(server.stored?.confirmed_at);
      return move(...args);
    };
    await complete(guest);
    assert.equal(moves, 1);
    assert.equal(guest.shows.note, "");
    assert.ok(guest.alert());
    assert.equal(guest.control(words.complete).disabled, true);
    guest.choice("note", "saved").onChange();
    await guest.press(words.complete);
    assert.equal(server.stored?.note, "Staff inspection");
    assert.equal(server.status, "complete");
    assert.equal(moves, 2);
  });

  it("never confirms unseen parts returned by a note PATCH", async () => {
    const { server, guest } = await at("draft");
    guest.note(NOTE);
    const edit = server.works.editCloseOut;
    server.works.editCloseOut = async (...args) => {
      await edit(...args);
      server.write({ parts_used: [{ name: "Gasket", quantity: 1 }] });
      return server.now();
    };
    guest.draft("ConfirmAll");
    await guest.settled();
    assert.equal(server.stored?.confirmed_at, null);
    assert.equal(server.attempts.length, 1);
    assert.equal(guest.shows.note, NOTE);
    assert.deepEqual(guest.partNames(), ["Gasket"]);
  });

  /** One press on its way from the job page; `answer` lets Hum say `got`. */
  async function pressing(
    press: Way["press"],
    from?: Awaited<ReturnType<typeof at>>,
  ) {
    const { server, guest } = from ?? (await at(press));
    const call = {
      work: "move",
      start: "logTime",
      stop: "logTime",
      draft: "confirmCloseOut",
      dismiss: "confirmCloseOut",
      retry: "retryDraft",
      confirm: "confirmCloseOut",
      complete: "move",
    }[press];
    const works = server.works as Record<string, unknown>;
    const real = works[call] as () => Promise<Answer>;
    let done: (got: Answer) => void = () => {};
    works[call] = () =>
      new Promise((answer) => {
        done = answer;
      });
    if (press === "complete") await complete(guest);
    else if (press === "draft") guest.draft("ConfirmAll");
    else if (press === "dismiss") guest.draft("Dismiss");
    else if (press === "retry") guest.draft("Retry");
    else if (press === "confirm") confirmOwn(guest);
    else guest.timer({ work: WORK, start: START, stop: STOP }[press]);
    await guest.settled();
    works[call] = real;
    return {
      server,
      guest,
      answer: async (got: Answer) => {
        done(got);
        await guest.settled();
      },
    };
  }
  async function at(press: Way["press"]) {
    const server = hum();
    if (press === "draft" || press === "dismiss")
      server.extra = drafted("ready");
    if (press === "retry") server.extra = drafted("failed");
    if (press === "work") server.become("scheduled");
    if (press === "confirm") {
      server.write({ problem: leaking });
      server.become("complete");
    }
    const guest = await open(server);
    if (press === "stop") {
      guest.timer(START);
      await guest.settled();
    }
    return { server, guest };
  }
  const says = (guest: Guest) => guest.notice?.text as string | undefined;

  for (const { how, press, got, text, inline } of WAYS) {
    it(`says ${how} on the list, once, and names nothing`, async () => {
      const { guest, answer } = await pressing(press);
      guest.leave();
      await answer(got);
      assert.equal(says(guest), text);
      assert.deepEqual(
        Object.keys(guest.notice ?? {}).sort(),
        ["id", "text"],
        "no job, action or code beside it",
      );
      assert.doesNotMatch(text, /WO-|[Rr]eload|Pump|locked|_/);
      guest.dismiss();
      assert.equal(guest.notice, null);
      await guest.reopen();
      assert.equal(guest.notice, null);
    });

    it(`says ${how} on another work order`, async () => {
      const { guest, answer } = await pressing(press);
      guest.leave();
      await guest.reopen(OTHER);
      await answer(got);
      assert.equal(says(guest), text);
      assert.equal(guest.page.id, OTHER);
    });

    it(`says ${how} once on the same work order, after it reads again`, async () => {
      const { server, guest, answer } = await pressing(press);
      guest.leave();
      await guest.reopen();
      const { reads } = server;
      await answer(got);
      // A close-out's closed page asks too, as before, and can't show it.
      const asked =
        got === DOWN ||
        ["start", "stop"].includes(press) ||
        (press === "work" && got !== WAITING)
          ? 1
          : 2;
      assert.equal(server.reads, reads + asked);
      assert.equal(says(guest), text);
      assert.deepEqual(
        guest.offers,
        press === "work"
          ? [WORK]
          : press === "confirm"
            ? []
            : [press === "stop" ? STOP : START, words.heading],
      );
      guest.dismiss();
      await guest.settled();
      assert.equal(guest.notice, null);
    });

    it(`says ${how} though access was lost since`, async () => {
      const { server, guest, answer } = await pressing(press);
      guest.leave();
      server.allowed = false;
      assert.ok((await guest.reopen()).includes("Retry"));
      await answer(got);
      assert.equal(says(guest), text);
      assert.ok(guest.parts.includes("Retry"));
    });

    it(`waits with ${how} until a notice already up is done`, async () => {
      const { guest, answer } = await pressing(press);
      guest.leave();
      await guest.reopen(OTHER);
      guest.raise("Newer");
      const { notice } = guest;
      await answer(got);
      assert.equal(guest.notice, notice);
      guest.dismiss();
      assert.equal(says(guest), text);
      // One raised over it takes its place, and it comes back after.
      guest.raise("Newer still");
      assert.equal(says(guest), "Newer still");
      guest.dismiss();
      assert.equal(says(guest), text);
      guest.dismiss();
      assert.equal(guest.notice, null);
    });

    for (const who of ["signs out", "is changed by another tab"])
      it(`says nothing of ${how} once the person ${who}`, async () => {
        for (const first of ["the answer", "the person"]) {
          const { guest, answer } = await pressing(press);
          guest.leave();
          if (first === "the answer") await answer(got);
          if (who === "signs out") guest.signIn("g2");
          else await guest.become("g2");
          if (first === "the person") await answer(got);
          assert.equal(guest.notice, null, first);
          await guest.reopen();
          assert.equal(guest.notice, null);
          unmountAll();
        }
      });

    it(`says ${how} on the open page as before, and only there`, async () => {
      const { guest, answer } = await pressing(press);
      await answer(got);
      const said = says(guest);
      if (inline) assert.equal(said, undefined);
      else assert.ok(said);
      assert.notEqual(said, text);
      guest.dismiss();
      guest.leave();
      await guest.settled();
      assert.equal(guest.notice, null);
    });

    it(`drops ${how} when the job was completed since`, async () => {
      for (const order of ["before", "after"]) {
        const { server, guest, answer } = await pressing(press);
        guest.leave();
        if (order === "before") await answer(got);
        await guest.reopen();
        if (press === "confirm") {
          confirmOwn(guest);
          await guest.settled();
        } else if (press === "complete" && order === "after") {
          // A second guest move is blocked while the first is pending.
          // Another authorized person can still complete the job.
          assert.equal(guest.control(words.completing).disabled, true);
          server.become("complete");
          guest.ask();
          await guest.settled();
          assert.ok(guest.parts.includes("CloseOutSummary"));
        } else if (press === "complete") await guest.press(words.complete);
        else {
          if (press === "work") {
            guest.timer(WORK);
            await guest.settled();
          }
          await complete(guest);
        }
        assert.equal(server.status, "complete");
        if (order === "after") await answer(got);
        guest.dismiss();
        assert.equal(guest.notice, null, order);
        unmountAll();
      }
    });

    // A refusal was Hum's answer, so a read adds nothing to it.
    const settles = got === DOWN;
    it(`${settles ? "drops" : "keeps"} ${how} when a read shows it was done all the same`, async () => {
      const { server, guest, answer } = await pressing(press);
      guest.leave();
      await guest.reopen();
      if (press === "work") server.become("in_progress");
      else if (press === "dismiss") server.extra = drafted("dismissed");
      else if (press === "retry") server.extra = drafted("drafting");
      else if (press === "confirm") server.write({ confirmed_at: "x" });
      else if (press === "complete") server.become("complete");
      else if (press === "draft") server.extra = drafted("confirmed");
      else await server.works.logTime("", { kind: press });
      await answer(got);
      assert.equal(says(guest), settles ? undefined : text);
      assert.deepEqual(
        guest.offers,
        press === "complete" || press === "confirm"
          ? []
          : [press === "start" ? STOP : START, words.heading],
        "and the page shows it",
      );
    });
  }

  it("drops a timer failure once the timer was changed from another page", async () => {
    for (const order of ["before", "after"]) {
      const { guest, answer } = await pressing("start");
      guest.leave();
      if (order === "before") await answer(DOWN);
      await guest.reopen();
      guest.timer(START);
      await guest.settled();
      if (order === "after") {
        guest.timer(STOP);
        await guest.settled();
        await answer(DOWN);
      }
      assert.equal(guest.notice, null, order);
      unmountAll();
    }
  });

  it("lets a newer press on the same timer speak for an older one", async () => {
    for (const newer of ["is done", "fails", "fails on its open page"]) {
      const older = await pressing("start");
      const { server, guest } = older;
      guest.leave();
      await guest.reopen();
      const second = await pressing("start", { server, guest });
      if (newer !== "fails on its open page") guest.leave();
      await older.answer(DOWN);
      assert.equal(says(guest), guestCopy.timerUnanswered);
      await second.answer(
        newer === "is done"
          ? await server.works.logTime("", { kind: "start" })
          : LOCKED,
      );
      assert.equal(
        says(guest),
        {
          "is done": undefined,
          fails: guestCopy.timerRefused,
          "fails on its open page": guestCopy.refused,
        }[newer],
      );
      guest.dismiss();
      assert.equal(guest.notice, null, "one notice for both");
      unmountAll();
    }
  });

  it("drops an unanswered Complete when the list shows the job complete", async () => {
    // One Hum refused stays: that was its answer.
    for (const [got, text, after] of [
      [DOWN, guestCopy.closeOutUnanswered, undefined],
      [CHANGED, guestCopy.closeOutPartly, guestCopy.closeOutPartly],
    ] as const) {
      const { server, guest, answer } = await pressing("complete");
      guest.leave();
      await answer(got);
      await guest.reopen(OTHER);
      guest.leave();
      assert.equal(says(guest), text);
      server.guests.work = async () => ({
        ok: true,
        value: { work_orders: [{ id: WO, status: "complete" }] as never[] },
      });
      guest.list();
      await guest.settled();
      assert.equal(says(guest), after);
      unmountAll();
    }
  });

  it("says a Complete refused at a step sent after the guest left", async () => {
    const { server, guest } = await at("complete");
    server.queue = true;
    await complete(guest);
    guest.leave();
    server.fail.confirm = CHANGED;
    server.fail.move = CHANGED;
    while (server.requests.length > 0) {
      await server.requests.shift()?.process();
      await guest.settled();
    }
    assert.equal(says(guest), guestCopy.closeOutPartly);
  });

  it("says nothing to the next person of a press on a page still open", async () => {
    const { guest, answer } = await pressing("start");
    await guest.become("g2");
    await answer(DOWN);
    assert.equal(guest.notice, null);
  });

  it("says two different failures in turn, and the same words once", async () => {
    const timer = await pressing("start");
    const { server, guest } = timer;
    const closing = await pressing("complete", { server, guest });
    guest.leave();
    await guest.reopen(OTHER);
    const there = await pressing("start", { server, guest });
    guest.leave();
    await timer.answer(LOCKED);
    await closing.answer(CHANGED);
    await there.answer(LOCKED);
    assert.equal(says(guest), guestCopy.timerRefused);
    guest.dismiss();
    assert.equal(says(guest), guestCopy.closeOutPartly);
    guest.dismiss();
    assert.equal(guest.notice, null);
  });

  it("doesn't call a timer unchanged when Hum says it already runs", async () => {
    for (const [press, error] of [
      ["start", "work_order_timer_running"],
      ["stop", "work_order_timer_not_running"],
    ] as const) {
      const { guest, answer } = await pressing(press);
      guest.leave();
      await answer({ ok: false, error: { error } });
      assert.equal(guest.notice, null);
      unmountAll();
    }
  });

  it("stays silent when it worked", async () => {
    for (const press of [
      "work",
      "start",
      "stop",
      "draft",
      "dismiss",
      "retry",
      "confirm",
      "complete",
    ] as const) {
      const { server, guest, answer } = await pressing(press);
      guest.leave();
      await answer(server.now());
      assert.equal(guest.notice, null, press);
      unmountAll();
    }
  });

  it("says a press on Hum's draft refused because the job was locked", async () => {
    for (const [press, text] of [
      ["draft", guestCopy.closeOutRefused],
      ["dismiss", guestCopy.draftRefused],
      ["retry", guestCopy.draftRefused],
    ] as const) {
      const { guest, answer } = await pressing(press);
      guest.leave();
      await answer(LOCKED);
      assert.equal(says(guest), text);
      unmountAll();
    }
  });

  // Complete saves what is typed, confirms it, then moves the job.
  for (const [got, call, text] of [
    [LOCKED, "edit", guestCopy.closeOutRefused],
    [LOCKED, "confirm", guestCopy.closeOutPartly],
    [LOCKED, "move", guestCopy.closeOutPartly],
    [GONE, "edit", guestCopy.closeOutRefused],
    [DOWN, "edit", guestCopy.closeOutUnanswered],
    [DOWN, "confirm", guestCopy.closeOutUnanswered],
    [DOWN, "move", guestCopy.closeOutUnanswered],
  ] as const)
    it(`says what is true of a Complete ${got === DOWN ? "unanswered" : `refused (${got.error?.error})`} at its ${call}`, async () => {
      const { server, guest } = await at("complete");
      server.queue = true;
      await complete(guest);
      guest.leave();
      server.fail[call] = got;
      while (server.requests.length > 0) {
        await server.requests.shift()?.process();
        await guest.settled();
      }
      assert.equal(says(guest), text);
      assert.equal(server.status, "in_progress");
      guest.dismiss();
      assert.equal(guest.notice, null);
    });

  it("says what is true of a Confirm all that saved what was typed first", async () => {
    for (const [call, text] of [
      ["edit", guestCopy.closeOutRefused],
      ["confirm", guestCopy.closeOutPartly],
    ] as const) {
      const { server, guest } = await at("draft");
      server.queue = true;
      guest.note(NOTE);
      guest.draft("ConfirmAll");
      await guest.settled();
      guest.leave();
      server.fail[call] = CHANGED;
      while (server.requests.length > 0) {
        await server.requests.shift()?.process();
        await guest.settled();
      }
      assert.equal(says(guest), text);
      unmountAll();
    }
  });

  it("says a Save and confirm that failed on a job already complete", async () => {
    for (const [call, got, text] of [
      ["edit", DOWN, guestCopy.closeOutUnanswered],
      ["edit", LOCKED, guestCopy.closeOutRefused],
      ["confirm", LOCKED, guestCopy.closeOutPartly],
    ] as const) {
      const server = hum();
      server.become("complete");
      server.extra = drafted("ready");
      const guest = await open(server);
      one(guest.work(), "CloseOutSummary").props.onTypeInstead();
      await guest.settled();
      guest.problem("leaking");
      guest.cause("wear");
      guest.remedy("replaced_part");
      guest.tap(words.noPartsUsed);
      server.queue = true;
      await guest.press(words.draft.saveAndConfirm);
      guest.leave();
      server.fail[call] = got;
      while (server.requests.length > 0) {
        await server.requests.shift()?.process();
        await guest.settled();
      }
      assert.equal(says(guest), text, call);
      server.queue = false;
      await guest.reopen();
      assert.equal(says(guest), text, "complete isn't confirmed");
      unmountAll();
    }
  });

  it("still says nothing of a failed Save for later", async () => {
    for (const got of [DOWN, LOCKED]) {
      const { server, guest } = await at("complete");
      server.queue = true;
      guest.note(NOTE);
      await guest.press(words.saveForLater);
      guest.leave();
      server.fail.edit = got;
      await server.requests.shift()?.process();
      await guest.settled();
      assert.equal(guest.notice, null);
      unmountAll();
    }
  });

  it("doesn't repeat beside a newer notice what the open form says", async () => {
    const { guest, answer } = await pressing("dismiss");
    guest.raise("Newer");
    await answer(DOWN);
    guest.dismiss();
    assert.equal(guest.notice, null);
  });

  for (const then of ["leaves", "stays", "loses it", "signs out"])
    it(`keeps an unanswered press told during an access check, and the guest ${then}`, async () => {
      const { server, guest, answer } = await pressing("dismiss");
      const check = await checking(guest, server);
      await answer(DOWN);
      assert.equal(guest.notice, null);
      if (then === "leaves") {
        guest.leave();
        await guest.settled();
        assert.equal(says(guest), guestCopy.draftUnanswered);
        return;
      }
      if (then === "signs out") {
        guest.signIn("g2");
        await guest.settled();
        assert.equal(guest.notice, null);
        return;
      }
      await check(then === "stays");
      server.queue = false;
      assert.equal(guest.notice, null, "the form says it");
      guest.leave();
      await guest.settled();
      assert.equal(guest.notice, null);
    });

  it("drops a failed Start work when the list shows the job started", async () => {
    for (const status of ["scheduled", "in_progress"]) {
      const { server, guest, answer } = await pressing("work");
      guest.leave();
      await answer(DOWN);
      server.guests.work = async () => ({
        ok: true,
        value: { work_orders: [{ id: WO, status }] as never[] },
      });
      guest.list();
      await guest.settled();
      assert.equal(
        says(guest),
        status === "scheduled" ? guestCopy.startUnanswered : undefined,
      );
      unmountAll();
    }
  });

  it("drops a failed press on Hum's draft once another one is taken", async () => {
    const { server, guest, answer } = await pressing("retry");
    guest.leave();
    await answer(no("work_order_closeout_draft_ai_off"));
    await guest.reopen();
    assert.equal(says(guest), guestCopy.draftRefused);
    guest.draft("Dismiss");
    server.extra = drafted("dismissed");
    await guest.settled();
    guest.dismiss();
    assert.equal(guest.notice, null);
  });

  // Someone else confirmed the draft first. A refusal is Hum's answer, so the
  // read that shows why ends nothing; one with no answer, it settles.
  for (const press of ["dismiss", "draft", "retry"] as const) {
    const decidedElsewhere = async () => {
      const pressed = await pressing(press);
      pressed.server.extra = drafted("confirmed");
      return pressed;
    };
    const page = closeOutRefusal({
      error: "work_order_closeout_draft_decided",
    } as never);
    const late =
      press === "draft" ? guestCopy.closeOutRefused : guestCopy.draftRefused;
    const readAgain = async (guest: Guest) => {
      guest.given.reader.current.read();
      await guest.settled();
    };

    it(`keeps a refused ${press} up when the read shows the draft decided`, async () => {
      const { server, guest, answer } = await decidedElsewhere();
      const { reads } = server;
      await answer(DECIDED);
      assert.ok(server.reads > reads, "the page read again");
      assert.equal(says(guest), page);
      const { notice } = guest;
      await readAgain(guest);
      assert.equal(guest.notice, notice, "the same one, with its own time");
      guest.dismiss();
      assert.equal(guest.notice, null);
    });

    it(`says a refused ${press} next when a timer's notice was up`, async () => {
      const { server, guest, answer } = await decidedElsewhere();
      const timer = await pressing("start", { server, guest });
      await timer.answer(LOCKED);
      assert.equal(says(guest), guestCopy.refused);
      const first = guest.notice;
      await answer(DECIDED);
      await readAgain(guest);
      assert.equal(guest.notice, first);
      guest.dismiss();
      assert.equal(says(guest), late);
      const { notice } = guest;
      await readAgain(guest);
      assert.equal(guest.notice, notice);
      guest.dismiss();
      assert.equal(guest.notice, null);
    });

    it(`says a refused ${press} once its page has closed`, async () => {
      for (const then of ["is on Today", "opened the job again"]) {
        const { server, guest, answer } = await decidedElsewhere();
        guest.leave();
        if (then === "opened the job again") await guest.reopen();
        await answer(DECIDED);
        assert.equal(says(guest), late, then);
        if (then === "is on Today") await guest.reopen();
        else await readAgain(guest);
        assert.ok(server.reads > 1);
        assert.equal(says(guest), late, then);
        guest.dismiss();
        assert.equal(guest.notice, null);
        unmountAll();
      }
    });

    it(`says a refused ${press} told while the job was out of sight`, async () => {
      const { server, guest, answer } = await decidedElsewhere();
      const check = await checking(guest, server);
      await answer(DECIDED);
      assert.equal(guest.notice, null);
      await check(true);
      assert.equal(says(guest), page);
    });

    it(`lets the read settle a ${press} that had no answer`, async () => {
      for (const then of ["is on Today", "opened the job again"]) {
        const { guest, answer } = await decidedElsewhere();
        guest.leave();
        if (then === "opened the job again") await guest.reopen();
        await answer(DOWN);
        if (then === "is on Today") {
          assert.ok(says(guest));
          await guest.reopen();
        }
        assert.equal(guest.notice, null, then);
        unmountAll();
      }
      // A read before Hum's silence counts too, with the job closed since.
      const early = await decidedElsewhere();
      early.guest.leave();
      await early.guest.reopen();
      early.guest.leave();
      await early.answer(DOWN);
      assert.equal(early.guest.notice, null);
      unmountAll();
      // It waits behind a timer's notice, and is settled there.
      const { server, guest, answer } = await decidedElsewhere();
      guest.leave();
      await guest.reopen();
      const timer = await pressing("start", { server, guest });
      await timer.answer(LOCKED);
      await answer(DOWN);
      assert.equal(says(guest), guestCopy.refused);
      guest.dismiss();
      assert.equal(guest.notice, null);
    });
  }

  // The toast's own clock, which goes by the message it is given.
  it("gives a refusal its full time in the toast, on screen, after a wait and pushed aside", async () => {
    const FULL = 4000;
    let clock: ReturnType<typeof clockFor> | null = null;
    /** What is left for the notice up now. `ms` of it then go by. */
    const left = (guest: Guest, ms: number) => {
      assert.ok(guest.notice);
      clock = clockFor(clock, guest.notice as Parameters<typeof clockFor>[1]);
      const was = clock.ms;
      clock.ms -= ms;
      return was;
    };
    const { server, guest, answer } = await pressing("dismiss");
    server.extra = drafted("confirmed");
    const timer = await pressing("start", { server, guest });
    await timer.answer(LOCKED);
    assert.equal(left(guest, 3000), FULL);
    await answer(DECIDED);
    assert.equal(left(guest, 0), FULL - 3000, "the timer's keeps its own");
    guest.dismiss();
    assert.equal(says(guest), guestCopy.draftRefused);
    assert.equal(left(guest, 1000), FULL, "after its wait");
    guest.given.reader.current.read();
    await guest.settled();
    assert.equal(left(guest, 1000), FULL - 1000, "a read is no new notice");
    guest.raise("Newer");
    assert.equal(left(guest, 1000), FULL);
    guest.dismiss();
    assert.equal(says(guest), guestCopy.draftRefused);
    assert.equal(left(guest, 0), FULL, "pushed aside, then back");
  });

  it("keeps a refusal beside an unanswered press in the same words", () => {
    for (const first of ["refused", "unanswered"]) {
      let shown: { id: number; text: string } | null = null;
      let clock = 0;
      const now = () => ++clock;
      const notices = createNotices({
        now,
        show: (notice) => {
          shown = notice;
        },
        reread: () => null,
      });
      notices.signIn();
      for (const refused of first === "refused" ? [true, false] : [false, true])
        notices.raise("a", "The same words", false, undefined, {
          at: now(),
          about: refused ? "dismiss" : "start",
          refused,
        });
      const seen = { status: "in_progress", running: true, draft: "confirmed" };
      notices.saw("a", seen, now());
      assert.equal(
        (shown as { text: string } | null)?.text,
        "The same words",
        `${first} first`,
      );
    }
  });

  // The completed job's page says every refusal, not only the draft's own.
  for (const press of ["ConfirmAll", "Dismiss", "Retry"] as const)
    it(`says a ${press} refused on a completed job taken away`, async () => {
      const server = hum();
      server.extra = drafted(press === "Retry" ? "failed" : "ready");
      server.become("complete");
      const guest = await open(server);
      server.queue = true;
      one(guest.summary(), "CloseOutProposal").props[`on${press}`]();
      await guest.settled();
      server.queue = false;
      guest.leave();
      server.allowed = false;
      await server.requests.shift()?.process();
      await guest.settled();
      assert.equal(
        says(guest),
        press === "ConfirmAll"
          ? guestCopy.closeOutRefused
          : guestCopy.draftRefused,
      );
      guest.dismiss();
      assert.equal(guest.notice, null);
    });

  for (const press of ["draft", "dismiss", "retry"] as const)
    for (const then of ["leaves", "stays", "loses it", "signs out"])
      it(`keeps a refused ${press} told during an access check, and the guest ${then}`, async () => {
        const { server, guest, answer } = await pressing(press);
        const check = await checking(guest, server);
        await answer(DECIDED);
        assert.equal(guest.notice, null, "not while access is in doubt");
        const text =
          press === "draft"
            ? guestCopy.closeOutRefused
            : guestCopy.draftRefused;
        if (then === "leaves") {
          guest.leave();
          await guest.settled();
          assert.equal(says(guest), text);
        } else if (then === "signs out") {
          guest.signIn("g2");
          await guest.settled();
          assert.equal(guest.notice, null);
          return;
        } else {
          await check(then === "stays");
          const said = says(guest);
          if (then === "stays") assert.ok(said && said !== text);
          else assert.equal(said, undefined);
          server.queue = false;
          guest.dismiss();
          guest.leave();
          await guest.settled();
        }
        guest.dismiss();
        assert.equal(guest.notice, null, "said once");
      });

  it("leaves an unsent photo to try again", async () => {
    const { server, guest, answer } = await pressing("start");
    Object.assign(server.guests, { addPhoto: async () => DOWN });
    guest.leave();
    await guest.reopen();
    const file = new File(["x"], "a.jpg", { type: "image/jpeg" });
    const { outcome } = guest.given.addPhoto(SITE, WO, file);
    assert.equal(await outcome, "unreachable");
    await answer(DOWN);
    assert.equal(says(guest), guestCopy.timerUnanswered);
    assert.equal(guest.photo, guestCopy.retryPhoto);
    guest.dismiss();
    guest.leave();
    await guest.reopen();
    assert.equal(guest.photo, guestCopy.retryPhoto);
  });
});

// A notice may take the place of one about something the guest did before it,
// never of one about something they did since.
describe("a guest's notice of something they started earlier", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    unmountAll();
  });
  const START = "Start my timer";
  const DONE = guestCopy.photoAdded;
  const no = (error: string): Answer => ({ ok: false, error: { error } });
  const OFF = no("work_order_closeout_draft_ai_off");
  const says = (guest: Guest) => guest.notice?.text as string | undefined;
  const shows = (guest: Guest) =>
    elements(guest.work())
      .find((e) => nameOf(e) === "Attachments")
      ?.props.detail.media.map((m: Props) => m.id) ?? [];
  const stored = (...ids: string[]) => ({
    media: ids.map((id) => ({ id, kind: "photo", verified_at: "x" })),
  });

  /** The job open, with each upload answered by hand. */
  async function job(extra: Props = {}, at = hum()) {
    const server = at;
    server.extra = extra;
    const guest = await open(server);
    const sent: { id: string; answer: (got: unknown) => Promise<void> }[] = [];
    Object.assign(server.guests, {
      addPhoto: (_: string, __: string, { id }: Props) =>
        new Promise((done) =>
          sent.push({
            id,
            answer: async (got) => {
              done(got);
              await guest.settled();
            },
          }),
        ),
    });
    const shoot = async () => {
      const before = sent.length;
      await guest.pick(new File(["seal"], "seal.jpg", { type: "image/jpeg" }));
      for (let i = 0; sent.length === before && i < 40; i++)
        await new Promise((done) => setTimeout(done, 5));
      const upload = sent.at(-1);
      assert.ok(upload && sent.length > before, "upload has started");
      return {
        ...upload,
        /** Hum holds every photo sent so far, and says so. */
        land: async () => {
          server.extra = { ...extra, ...stored(...sent.map((s) => s.id)) };
          await upload.answer({ ok: true });
        },
      };
    };
    /** The timer fails, on the open page. */
    const fails = async () => {
      server.fail.logTime = DOWN;
      guest.timer(START);
      await guest.settled();
      assert.equal(says(guest), guestCopy.reconnect);
      return guest.notice;
    };
    /** The next call of this name waits for its answer. */
    const slow = (call: string) => {
      const works = server.works as Record<string, unknown>;
      const real = works[call];
      let done: (got: Answer) => void = () => {};
      works[call] = () => {
        works[call] = real;
        return new Promise((answer) => {
          done = answer;
        });
      };
      return async (got: Answer) => {
        done(got);
        await guest.settled();
      };
    };
    const save = async () => {
      guest.note("Half a note");
      await guest.press(words.saveForLater);
      assert.equal(says(guest), words.savedForLater);
      return guest.notice;
    };
    return { server, guest, shoot, fails, slow, save };
  }
  type Job = Awaited<ReturnType<typeof job>>;
  /** A photo on its way, with the guest back on its job. */
  async function back(at?: Job) {
    const here = at ?? (await job());
    const photo = await here.shoot();
    here.guest.leave();
    await here.guest.reopen();
    return { ...here, photo };
  }
  const failedDraft = {
    closeout_draft: {
      id: WO,
      state: "failed",
      failed_reason: "unreachable",
      source_media_id: "rec-1",
      transcript: null,
      proposal: null,
    },
    media: [
      { id: "rec-1", kind: "recording", created_by: "g1", verified_at: "x" },
    ],
  };

  it("review probe: a late upload preserves the newer notice on the reopened job", async () => {
    const { guest, photo, fails } = await back();
    const newer = await fails();
    await photo.land();
    assert.deepEqual(shows(guest), [photo.id]);
    assert.equal(guest.notice, newer, "the newer notice stays");
    guest.dismiss();
    assert.equal(guest.notice, null, "the photo already shows");
    guest.ask();
    await guest.settled();
    assert.equal(guest.notice, null);
  });

  it("says the same photo once with no notice in between", async () => {
    const { guest, photo } = await back();
    await photo.land();
    assert.deepEqual(shows(guest), [photo.id]);
    assert.equal(says(guest), DONE);
    guest.dismiss();
    guest.ask();
    await guest.settled();
    assert.equal(guest.notice, null);
  });

  // Its time running out and the guest's own Dismiss are one call.
  it("says the photo, and only that, once a newer notice is dismissed or timed out", async () => {
    const { guest, photo, fails } = await back();
    await fails();
    guest.dismiss();
    await photo.land();
    assert.equal(says(guest), DONE);
    guest.dismiss();
    assert.equal(guest.notice, null, "the newer one doesn't come back");
  });

  it("puts a photo picked during a failure's notice first, then that again", async () => {
    for (const reopened of [true, false]) {
      const here = await job();
      await here.fails();
      const photo = await here.shoot();
      if (reopened) {
        here.guest.leave();
        await here.guest.reopen();
      }
      assert.equal(says(here.guest), guestCopy.reconnect);
      await photo.land();
      assert.equal(says(here.guest), DONE);
      here.guest.dismiss();
      assert.equal(says(here.guest), guestCopy.reconnect);
      here.guest.dismiss();
      assert.equal(here.guest.notice, null);
      unmountAll();
    }
  });

  it("judges a photo tried again by when it was tried again", async () => {
    const here = await job();
    const first = await here.shoot();
    await first.answer(DOWN);
    here.guest.dismiss();
    await here.fails();
    await here.guest.again();
    here.guest.leave();
    await here.guest.reopen();
    const again = here.server;
    again.extra = stored(first.id);
    here.guest.ask();
    await here.guest.settled();
    assert.equal(says(here.guest), DONE);
  });

  it("keeps the notice of a save made while a photo was sent from the open page", async () => {
    const here = await job();
    const photo = await here.shoot();
    const newer = await here.save();
    await photo.land();
    assert.deepEqual(shows(here.guest), [photo.id]);
    assert.equal(here.guest.notice, newer);
    here.guest.dismiss();
    assert.equal(here.guest.notice, null);
  });

  for (const [reason, text] of [
    ["file_too_large", guestCopy.photoTooLarge],
    [null, guestCopy.reconnect],
  ] as const)
    it(`says a photo's failure (${reason ?? "no answer"}) after the newer notice, on the open page`, async () => {
      const here = await job();
      const photo = await here.shoot();
      const newer = await here.save();
      await photo.answer(
        reason ? { ok: false, error: { error: "refused", reason } } : DOWN,
      );
      assert.equal(here.guest.notice, newer);
      here.guest.dismiss();
      assert.equal(says(here.guest), text);
      here.guest.dismiss();
      assert.equal(here.guest.notice, null);
    });

  it("says a photo's failure at once when nothing newer is up", async () => {
    const here = await job();
    const photo = await here.shoot();
    await photo.answer(DOWN);
    assert.equal(says(here.guest), guestCopy.reconnect);
  });

  for (const [how, got] of [
    ["unanswered", DOWN],
    ["taken away", GONE],
  ] as const)
    it(`says a timer press ${how} after the newer save's notice, once`, async () => {
      const here = await job();
      const answer = here.slow("logTime");
      here.guest.timer(START);
      await here.guest.settled();
      const newer = await here.save();
      await answer(got);
      if (got === DOWN) {
        assert.equal(here.guest.notice, newer);
        here.guest.dismiss();
      }
      assert.equal(
        says(here.guest),
        // The save's notice went with the job, so the page says it at once.
        got === DOWN ? guestCopy.timerUnanswered : guestCopy.refused,
      );
      here.guest.dismiss();
      assert.equal(here.guest.notice, null);
    });

  it("drops a waiting timer failure once the timer is changed", async () => {
    const here = await job();
    const answer = here.slow("logTime");
    here.guest.timer(START);
    await here.guest.settled();
    await here.save();
    await answer(DOWN);
    here.guest.timer(START);
    await here.guest.settled();
    here.guest.dismiss();
    assert.equal(here.guest.notice, null);
  });

  it("says a Start work's failure after a newer count's", async () => {
    const server = hum();
    server.become("scheduled");
    server.count = { id: "c", bin_id: "b", part_name: "Seal", state: "ready" };
    const here = await job({}, server);
    const answer = here.slow("move");
    here.guest.timer("Start work");
    await here.guest.settled();
    server.fail.detail = DOWN;
    here.guest.timer(partsCopy.binCount.action);
    await here.guest.settled();
    const newer = here.guest.notice;
    assert.equal(newer?.text, guestCopy.reconnect);
    await answer(no("work_order_status_changed"));
    assert.equal(here.guest.notice, newer);
    here.guest.dismiss();
    assert.equal(says(here.guest), guestCopy.startRefused);
  });

  it("says that a count couldn't open after a newer save's notice", async () => {
    const server = hum();
    server.count = { id: "c", bin_id: "b", part_name: "Seal", state: "ready" };
    const here = await job({}, server);
    server.hold = true;
    here.guest.timer(partsCopy.binCount.action);
    await here.guest.settled();
    server.hold = false;
    const newer = await here.save();
    server.waiting.shift()?.(DOWN);
    await here.guest.settled();
    assert.equal(here.guest.notice, newer);
    here.guest.dismiss();
    assert.equal(says(here.guest), guestCopy.reconnect);
  });

  it("says a count's refusal after the notice of a newer press", async () => {
    const server = hum();
    const BIN = {
      id: "c",
      bin_id: "b",
      part_name: "Seal",
      storeroom_name: "Main store",
      bin_name: "A1",
      balance_version: 1,
      state: "ready",
    };
    server.count = BIN;
    const here = await job({}, server);
    here.guest.timer(partsCopy.binCount.action);
    await here.guest.settled();
    const { send } = one(here.guest.work(), "BinCountDialog").props;
    assert.ok(send.begin());
    server.count = { ...BIN, state: "recorded" };
    here.guest.ask();
    await here.guest.settled();
    const newer = await here.fails();
    send.end(partsCopy.binCount.blocked);
    await here.guest.settled();
    assert.equal(here.guest.notice, newer);
    here.guest.dismiss();
    assert.equal(says(here.guest), partsCopy.binCount.blocked);
    here.guest.dismiss();
    assert.equal(here.guest.notice, null);
  });

  it("says a draft's failed Try again after the newer save's notice", async () => {
    const here = await job(failedDraft);
    const answer = here.slow("retryDraft");
    here.guest.draft("Retry");
    await here.guest.settled();
    const newer = await here.save();
    await answer(OFF);
    assert.equal(here.guest.notice, newer);
    here.guest.dismiss();
    assert.equal(says(here.guest), guestCopy.draftRefused);
    here.guest.dismiss();
    assert.equal(here.guest.notice, null);
  });

  it("says a slow save after the newer timer's failure", async () => {
    const here = await job();
    const answer = here.slow("editCloseOut");
    here.guest.note("Half a note");
    here.guest.tap(words.saveForLater);
    await here.guest.settled();
    const newer = await here.fails();
    here.server.write({ note: "Half a note" });
    await answer(here.server.now());
    assert.equal(here.guest.notice, newer);
    here.guest.dismiss();
    assert.equal(says(here.guest), words.savedForLater);
  });

  it("judges Complete by its press, not by its last step", async () => {
    const here = await job();
    const answer = here.slow("confirmCloseOut");
    await complete(here.guest);
    const photo = await here.shoot();
    await photo.answer(DOWN);
    const newer = here.guest.notice;
    assert.equal(newer?.text, guestCopy.reconnect);
    here.server.write({ confirmed_at: "x" });
    await answer(here.server.now());
    assert.equal(here.server.status, "complete");
    assert.equal(here.guest.notice, newer);
    here.guest.dismiss();
    assert.equal(says(here.guest), words.completed("WO-0008"));
    here.guest.dismiss();
    assert.equal(here.guest.notice, null);
  });

  it("drops a timer's failure once the job is complete, which stops it", async () => {
    const here = await job();
    const answer = here.slow("confirmCloseOut");
    await complete(here.guest);
    await here.fails();
    assert.equal(says(here.guest), guestCopy.reconnect);
    here.server.write({ confirmed_at: "x" });
    await answer(here.server.now());
    assert.equal(says(here.guest), words.completed("WO-0008"));
    here.guest.dismiss();
    assert.equal(here.guest.notice, null);
  });

  it("goes with its job when the guest leaves, if it may name it", async () => {
    const here = await job();
    const answer = here.slow("editCloseOut");
    here.guest.note("Half a note");
    here.guest.tap(words.saveForLater);
    await here.guest.settled();
    await here.fails();
    await answer(here.server.now());
    here.guest.leave();
    here.guest.dismiss();
    assert.equal(here.guest.notice, null);
  });

  it("says both of two answers held during an access check, the newer first", async () => {
    const here = await job(failedDraft);
    const { guest, server } = here;
    const retried = here.slow("retryDraft");
    guest.draft("Retry");
    await guest.settled();
    const saved = here.slow("editCloseOut");
    guest.note("Half a note");
    guest.tap(words.saveForLater);
    await guest.settled();
    const check = await checking(guest, server);
    await saved(server.now());
    await retried(OFF);
    assert.equal(guest.notice, null);
    server.queue = false;
    await check(true);
    assert.equal(says(guest), words.savedForLater);
    guest.dismiss();
    assert.ok(says(guest), "and the draft's");
    guest.dismiss();
    assert.equal(guest.notice, null);
  });

  it("keeps a newer notice when a held one is said after it", async () => {
    const here = await job(failedDraft);
    const { guest, server } = here;
    const retried = here.slow("retryDraft");
    guest.draft("Retry");
    await guest.settled();
    const timed = here.slow("logTime");
    guest.timer(START);
    await guest.settled();
    const check = await checking(guest, server);
    await retried(OFF);
    await timed(DOWN);
    const newer = guest.notice;
    assert.equal(newer?.text, guestCopy.reconnect);
    server.queue = false;
    await check(true);
    assert.equal(guest.notice, newer);
    guest.dismiss();
    assert.ok(says(guest));
    assert.notEqual(says(guest), guestCopy.reconnect);
  });

  it("says each of two uploads in turn, and not over a notice between them", async () => {
    for (const between of [false, true]) {
      const here = await back();
      await here.photo.land();
      assert.equal(says(here.guest), DONE);
      const { id } = here.guest.notice ?? {};
      const second = await back(here);
      const newer = between ? await here.fails() : null;
      await second.photo.land();
      assert.equal(shows(here.guest).length, 2);
      if (between) assert.equal(here.guest.notice, newer);
      else {
        assert.equal(says(here.guest), DONE);
        assert.notEqual(here.guest.notice?.id, id, "said for the second");
      }
      unmountAll();
    }
  });

  for (const newer of [true, false])
    it(`keeps a late failure of a ${newer ? "newer" : "older"} press when the photo lands`, async () => {
      const here = await job();
      const { guest } = here;
      const answer = here.slow("logTime");
      const press = async () => {
        guest.timer(START);
        await guest.settled();
      };
      let photo: Awaited<ReturnType<Job["shoot"]>>;
      if (newer) {
        photo = await here.shoot();
        guest.leave();
        await guest.reopen();
        await press();
        guest.leave();
      } else {
        await press();
        guest.leave();
        await guest.reopen();
        photo = await here.shoot();
        guest.leave();
      }
      await guest.reopen();
      await answer(DOWN);
      assert.equal(says(guest), guestCopy.timerUnanswered);
      await photo.land();
      assert.deepEqual(shows(guest), [photo.id]);
      assert.equal(says(guest), guestCopy.timerUnanswered);
      guest.dismiss();
      assert.equal(guest.notice, null);
    });

  it("two late failures keep the newer notice in place", async () => {
    const here = await job(failedDraft);
    const { guest } = here;
    const retry = here.slow("retryDraft");
    guest.draft("Retry");
    await guest.settled();
    const timer = here.slow("logTime");
    guest.timer(START);
    await guest.settled();
    guest.leave();
    await timer(DOWN);
    const newer = guest.notice;
    assert.equal(newer?.text, guestCopy.timerUnanswered);
    await retry(DOWN);
    assert.equal(guest.notice, newer);
    guest.dismiss();
    assert.equal(says(guest), guestCopy.draftUnanswered);
    guest.dismiss();
    assert.equal(guest.notice, null);
  });

  it("leaves nothing waiting for the next person", async () => {
    const here = await job();
    const photo = await here.shoot();
    await here.save();
    await photo.answer(DOWN);
    await here.guest.become("g2");
    here.guest.dismiss();
    assert.equal(here.guest.notice, null);
  });
});

// Every pair of notices that two presses can raise, in both orders of pressing
// and of answers. A press is named by its action and how it failed:
//   P photo, S timer start, E timer stop, W Start work, N count, C Complete,
//   F Confirm on a completed job, D Dismiss, R Try again on Hum's draft;
//   ! refused, ? no answer, ~ refused after a step was taken, + went well.
describe("two notices at once", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    unmountAll();
  });
  const OTHER = "b0000000-0000-4000-8000-00000000000b";
  const no = (error: string): Answer => ({ ok: false, error: { error } });
  const LOCKED = no("work_order_locked");
  const BIN = {
    id: "count-1",
    bin_id: "bin-1",
    part_name: "Seal kit",
    storeroom_name: "Main store",
    bin_name: "A1",
    balance_version: 1,
    state: "ready",
  };
  type Server = ReturnType<typeof hum>;
  /** One more read of the job. */
  const ask = (guest: Guest) => void guest.given.reader.current.read();
  type Land = () => Promise<void>;
  /** The work order as it must be for each action to be offered. */
  const ready: Record<string, (server: Server) => void> = {
    P: () => {},
    N: () => {},
    S: () => {},
    E: () => {},
    C: () => {},
    W: (server) => server.become("scheduled"),
    F: (server) => {
      server.write({ problem: leaking, confirmed_at: null });
      server.become("complete");
    },
    D: (server) => draft(server, "ready"),
    R: (server) => draft(server, "failed"),
  };
  const draft = (server: Server, state: string) => {
    server.extra = {
      media: [
        { id: "rec-1", kind: "recording", created_by: "g1", verified_at: "x" },
      ],
      closeout_draft: {
        id: WO,
        state,
        failed_reason: state === "failed" ? "unreachable" : null,
        source_media_id: "rec-1",
        transcript: "It leaked at the seal.",
        proposal:
          state === "failed"
            ? null
            : {
                problem: leaking,
                cause: wear,
                remedy: null,
                parts_used: null,
                note: null,
                follow_up: null,
              },
      },
    };
  };
  const RUNS = { S: "stop", E: "start" } as const;

  /** Presses it, and answers with what lets Hum answer. */
  async function press(
    kind: string,
    server: Server,
    guest: Guest,
    holdConfirmation = false,
  ) {
    const slow = (call: string, got: Answer): Land => {
      const works = server.works as Record<string, unknown>;
      const real = works[call];
      let done: (got: Answer) => void = () => {};
      works[call] = () => {
        works[call] = real;
        return new Promise((answer) => {
          done = answer;
        });
      };
      return async () => {
        done(got);
        await guest.settled();
      };
    };
    const [action, how] = [...kind];
    const got = how === "?" ? DOWN : LOCKED;
    const timer = (label: string, call: string) => {
      const land = slow(call, got);
      guest.timer(label);
      return land;
    };
    const pressed = async (): Promise<Land> => {
      switch (action) {
        case "S":
          return timer("Start my timer", "logTime");
        case "E":
          return timer("Stop my timer", "logTime");
        case "W":
          return timer("Start work", "move");
        case "D":
        case "R": {
          const land = slow(
            action === "D" ? "confirmCloseOut" : "retryDraft",
            how === "?"
              ? DOWN
              : no(
                  action === "D"
                    ? "work_order_closeout_draft_decided"
                    : "work_order_closeout_draft_ai_off",
                ),
          );
          const name = action === "D" ? "onDismiss" : "onRetry";
          if (guest.parts.includes("CloseOutEditor"))
            guest.draft(action === "D" ? "Dismiss" : "Retry");
          else one(guest.summary(), "CloseOutProposal").props[name]();
          return land;
        }
        case "F": {
          const land = slow(
            "confirmCloseOut",
            how === "?" ? DOWN : no("work_order_closeout_changed"),
          );
          const parts = elements(guest.summary());
          const own = parts.find((e) => e.props.children === words.confirmOwn);
          // With Hum's draft there, confirming is of the draft.
          if (own) own.props.onClick();
          else one(guest.summary(), "CloseOutProposal").props.onConfirmAll();
          return land;
        }
        case "C": {
          const land = slow(
            how === "!"
              ? "editCloseOut"
              : holdConfirmation
                ? "confirmCloseOut"
                : "move",
            how === "?" ? DOWN : no("work_order_closeout_draft_changed"),
          );
          guest.note(`${NOTE}, ${server.patches.length}`);
          if (server.stored) await guest.press(words.complete);
          else await complete(guest);
          return land;
        }
        case "N": {
          server.count = BIN;
          ask(guest);
          await guest.settled();
          guest.timer(partsCopy.binCount.action);
          await guest.settled();
          const { send } = one(guest.work(), "BinCountDialog").props;
          assert.ok(send.begin());
          // Recorded in another tab, so this one's window is out of sight.
          server.count = { ...BIN, state: "recorded" };
          ask(guest);
          await guest.settled();
          return async () => {
            send.end(partsCopy.binCount.blocked);
            await guest.settled();
          };
        }
        default: {
          let id = "";
          let done: (got: unknown) => void = () => {};
          Object.assign(server.guests, {
            addPhoto: (_: string, __: string, photo: Props) => {
              id = photo.id;
              return new Promise((answer) => {
                done = answer;
              });
            },
          });
          await guest.pick(
            new File(["seal"], "seal.jpg", { type: "image/jpeg" }),
          );
          for (let i = 0; !id && i < 40; i++)
            await new Promise((later) => setTimeout(later, 5));
          return async () => {
            const { media = [] } = server.extra;
            if (how === "+")
              server.extra = {
                ...server.extra,
                media: [...media, { id, kind: "photo", verified_at: "x" }],
              };
            done(how === "+" ? { ok: true } : DOWN);
            await guest.settled();
          };
        }
      }
    };
    const land = await pressed();
    await guest.settled();
    return land;
  }
  async function prepare(server: Server, ...kinds: string[]) {
    server.become("in_progress");
    server.extra = {};
    server.blank();
    for (const [action] of kinds) {
      if (action === "S" || action === "E")
        await server.works.logTime("", { kind: RUNS[action] });
      ready[action ?? ""]?.(server);
    }
  }

  /** What each says at once on its open page, and what it says later. */
  const changed = closeOutRefusal({
    error: "work_order_closeout_draft_changed",
  } as never);
  const PAGE: Record<string, string> = {
    "P+": guestCopy.photoAdded,
    "P-": guestCopy.reconnect,
    "S!": guestCopy.refused,
    "S?": guestCopy.reconnect,
    "E!": guestCopy.refused,
    "E?": guestCopy.reconnect,
    "W!": guestCopy.refused,
    "W?": guestCopy.reconnect,
    "N!": partsCopy.binCount.blocked,
    "C!": changed ?? "",
    "C~": changed ?? "",
    "F!":
      closeOutRefusal({ error: "work_order_closeout_changed" } as never) ?? "",
    "D!":
      closeOutRefusal({
        error: "work_order_closeout_draft_decided",
      } as never) ?? "",
    "R!":
      closeOutRefusal({ error: "work_order_closeout_draft_ai_off" } as never) ??
      "",
  };
  const LATER: Record<string, string> = {
    ...PAGE,
    "S!": guestCopy.timerRefused,
    "S?": guestCopy.timerUnanswered,
    "E!": guestCopy.timerRefused,
    "E?": guestCopy.timerUnanswered,
    "W!": guestCopy.startRefused,
    "W?": guestCopy.startUnanswered,
    "C!": guestCopy.closeOutRefused,
    "C~": guestCopy.closeOutPartly,
    "C?": guestCopy.closeOutUnanswered,
    "F!": guestCopy.closeOutRefused,
    "F?": guestCopy.closeOutUnanswered,
    "D!": guestCopy.draftRefused,
    "D?": guestCopy.draftUnanswered,
    "R!": guestCopy.draftRefused,
    "R?": guestCopy.draftUnanswered,
  };

  // On screen after the first answer, after the second, once that notice is
  // dismissed, and once the next is. A is the row, pressed first, and B the
  // column; in small letters, in the words it has after a wait.
  const CELLS: Record<string, { inOrder: string; crossed: string }> = {
    // Unrelated: the one on screen stays, and the other is said after it.
    f: { inOrder: "A A b -", crossed: "B B a -" },
    // Unrelated, in the same words: one notice says both.
    w: { inOrder: "A A - -", crossed: "B B - -" },
    // The same thing on the same job: the newer press speaks for both.
    n: { inOrder: "A B - -", crossed: "B B - -" },
    // A photo that went well shows on the page, so it doesn't wait.
    p: { inOrder: "A A b -", crossed: "B B - -" },
    q: { inOrder: "A A - -", crossed: "B B a -" },
  };

  // Pressed on two jobs, and both left. A photo or a count says nothing once
  // its page is closed (the photo stays on its job, to try again), as on main.
  const APART = [
    //     S! S? E! E? W! W? C! C~ C? F! F? D! D? R! R?
    "S! w  f  w  f  f  f  f  f  f  f  f  f  f  f  f",
    "S? f  w  f  w  f  f  f  f  f  f  f  f  f  f  f",
    "E! w  f  w  f  f  f  f  f  f  f  f  f  f  f  f",
    "E? f  w  f  w  f  f  f  f  f  f  f  f  f  f  f",
    "W! f  f  f  f  w  f  f  f  f  f  f  f  f  f  f",
    "W? f  f  f  f  f  w  f  f  f  f  f  f  f  f  f",
    "C! f  f  f  f  f  f  w  f  f  w  f  f  f  f  f",
    "C~ f  f  f  f  f  f  f  w  f  f  f  f  f  f  f",
    "C? f  f  f  f  f  f  f  f  w  f  w  f  f  f  f",
    "F! f  f  f  f  f  f  w  f  f  w  f  f  f  f  f",
    "F? f  f  f  f  f  f  f  f  w  f  w  f  f  f  f",
    "D! f  f  f  f  f  f  f  f  f  f  f  w  f  w  f",
    "D? f  f  f  f  f  f  f  f  f  f  f  f  w  f  w",
    "R! f  f  f  f  f  f  f  f  f  f  f  w  f  w  f",
    "R? f  f  f  f  f  f  f  f  f  f  f  f  w  f  w",
  ];
  // Pressed on one job, left and opened again between. Left out: S with E, D
  // with R, and W or a Complete with what is offered only after it, as the
  // read that offers the second settles the first. S and E need a job under
  // way, and F a completed one.
  const AGAIN = [
    //     S! S? E! E? W! W? C! C~ C? F! F? D! D? R! R?
    "S! n  n  .  .  .  .  f  f  f  .  .  f  f  f  f",
    "S? n  n  .  .  .  .  f  f  f  .  .  f  f  f  f",
    "E! .  .  n  n  .  .  f  f  f  .  .  f  f  f  f",
    "E? .  .  n  n  .  .  f  f  f  .  .  f  f  f  f",
    "W! .  .  .  .  n  n  .  .  .  .  .  .  .  .  .",
    "W? .  .  .  .  n  n  .  .  .  .  .  .  .  .  .",
    "C! f  f  f  f  .  .  n  n  n  .  .  f  f  f  f",
    "C~ f  f  f  f  .  .  n  n  n  .  .  f  f  f  f",
    "C? f  f  f  f  .  .  n  n  n  .  .  f  f  f  f",
    "F! .  .  .  .  .  .  .  .  .  n  n  f  f  f  f",
    "F? .  .  .  .  .  .  .  .  .  n  n  f  f  f  f",
    "D! f  f  f  f  .  .  f  f  f  f  f  n  n  .  .",
    "D? f  f  f  f  .  .  f  f  f  f  f  n  n  .  .",
    "R! f  f  f  f  .  .  f  f  f  f  f  .  .  n  n",
    "R? f  f  f  f  .  .  f  f  f  f  f  .  .  n  n",
  ];
  // Pressed on one open page. Left out: P, S, E and W together, as each turns
  // the others off; C, F and D together, and C after R, likewise; those that
  // need the job in another status; and C?, F?, D? and R?, which the page says
  // beside the form.
  const OPEN = [
    //     P+ P- S! S? E! E? W! W? N! C! C~ F! D! R!
    "P+ .  .  .  .  .  .  .  .  p  p  p  p  p  p",
    "P- .  .  .  .  .  .  .  .  f  f  f  f  f  f",
    "S! .  .  .  .  .  .  .  .  f  f  f  .  f  f",
    "S? .  .  .  .  .  .  .  .  f  f  f  .  f  f",
    "E! .  .  .  .  .  .  .  .  f  f  f  .  f  f",
    "E? .  .  .  .  .  .  .  .  f  f  f  .  f  f",
    "W! .  .  .  .  .  .  .  .  f  .  .  .  .  .",
    "W? .  .  .  .  .  .  .  .  f  .  .  .  .  .",
    "N! q  f  f  f  f  f  f  f  .  f  f  f  f  f",
    "C! q  f  f  f  f  f  .  .  f  .  .  .  .  f",
    "C~ q  f  f  f  f  f  .  .  f  .  .  .  .  f",
    "F! q  f  .  .  .  .  .  .  f  .  .  .  .  .",
    "D! q  f  f  f  f  f  .  .  f  .  .  .  .  .",
    "R! q  f  f  f  f  f  .  .  f  .  .  .  .  .",
  ];

  const kindsOf = (grid: string[]) => grid.map((row) => row.slice(0, 2));
  const rows = (grid: string[], columns = kindsOf(grid)) =>
    grid.flatMap((row) => {
      const [a = "", ...cells] = row.split(/ +/);
      assert.equal(cells.length, columns.length, row);
      return columns.map((b, i) => ({ a, b, cell: cells[i] ?? "" }));
    });
  async function check(
    { a, b, cell }: ReturnType<typeof rows>[number],
    where: "apart" | "again" | "open",
  ) {
    const expected = CELLS[cell];
    assert.ok(expected, `${a} ${b}: ${cell}`);
    for (const order of ["inOrder", "crossed"] as const) {
      const server = hum();
      await prepare(server, a, ...(where === "apart" ? [] : [b]));
      const guest = await open(server);
      // A final move now locks the guest editor across visits. For two
      // close-out notices on this job, overlap at confirmation instead:
      // the PATCH has succeeded and the same partial failure is possible.
      const first = await press(
        a,
        server,
        guest,
        where !== "apart" && /^[CDR]/.test(b),
      );
      if (where !== "open") guest.leave();
      if (where === "apart") await prepare(server, b);
      if (where !== "open") await guest.reopen(where === "apart" ? OTHER : WO);
      const second = await press(b, server, guest);
      if (where !== "open") guest.leave();
      const said: (string | undefined)[] = [];
      const look = () => said.push(guest.notice?.text);
      await (order === "inOrder" ? first : second)();
      look();
      const { notice } = guest;
      await (order === "inOrder" ? second : first)();
      look();
      if (said[0] === said[1])
        assert.equal(guest.notice, notice, `${a} ${b} ${order}: the same one`);
      guest.dismiss();
      look();
      guest.dismiss();
      look();
      const at = (words: Record<string, string>, kind: string) => words[kind];
      const now = where === "open" ? PAGE : LATER;
      assert.deepEqual(
        said,
        expected[order].split(" ").map(
          (who) =>
            ({
              A: at(now, a),
              B: at(now, b),
              a: at(LATER, a),
              b: at(LATER, b),
            })[who],
        ),
        `${a} then ${b}, answered ${order}`,
      );
      unmountAll();
    }
  }
  for (const [where, grid] of [
    ["apart", APART],
    ["again", AGAIN],
    ["open", OPEN],
  ] as const)
    for (const kind of kindsOf(grid))
      it(`${where}: ${kind} beside each other`, async () => {
        for (const row of rows(grid))
          if (row.a === kind && row.cell !== ".") await check(row, where);
      });

  // The second is pressed while the notice of the first is up.
  for (const [a, b, screens] of [
    ["S!", "S!", "A B - -"],
    ["S?", "D!", "A B A -"],
    ["W!", "N!", "A B A -"],
    ["D!", "S?", "A B A -"],
    ["R!", "C!", "A B A -"],
    // Part of Complete went through, but it failed, and a read ends no refusal.
    ["R!", "C~", "A B A -"],
    ["N!", "S!", "A B A -"],
    ["S?", "P+", "A B A -"],
    ["P+", "S!", "A B - -"],
    ["P+", "P+", "A B - -"],
  ] as const)
    it(`gives way to what the guest does while it is up: ${a} then ${b}`, async () => {
      const server = hum();
      await prepare(server, a, b);
      const guest = await open(server);
      const said: (string | undefined)[] = [];
      for (const kind of [a, b]) {
        await (await press(kind, server, guest))();
        said.push(guest.notice?.text);
      }
      for (let i = 0; i < 2; i++) {
        guest.dismiss();
        said.push(guest.notice?.text);
      }
      const text: Record<string, string | undefined> = {
        A: PAGE[a],
        B: PAGE[b],
      };
      assert.deepEqual(
        said,
        screens.split(" ").map((who) => text[who]),
      );
    });

  // Near misses: what went well is about something else, so it settles nothing.
  for (const [failed, went, where] of [
    ["S?", "S+", "another job"],
    ["E?", "S+", "another job"],
    ["C~", "R+", "the same job"],
    ["P-", "P+", "the same page"],
  ] as const)
    it(`keeps ${failed} beside ${went} on ${where}`, async () => {
      const server = hum();
      await prepare(server, failed);
      const guest = await open(server);
      const first = await press(failed, server, guest);
      if (where !== "the same page") guest.leave();
      if (where === "another job") await prepare(server, went);
      if (where === "the same job") draft(server, "failed");
      if (where !== "the same page")
        await guest.reopen(where === "another job" ? OTHER : WO);
      if (went === "P+") {
        const photo = await press(went, server, guest);
        await first();
        assert.equal(guest.notice?.text, PAGE[failed]);
        await photo();
        assert.equal(guest.notice?.text, PAGE[failed]);
      } else {
        await first();
        assert.equal(guest.notice?.text, LATER[failed]);
        const { notice } = guest;
        if (went === "S+") guest.timer("Start my timer");
        else guest.draft("Retry");
        await guest.settled();
        if (went === "S+") assert.equal(guest.notice, notice);
        else assert.equal(guest.notice?.text, LATER[failed]);
      }
      guest.dismiss();
      assert.equal(guest.notice, null);
    });

  // And what does settle it, shown or waiting.
  for (const waits of [false, true])
    it(`drops a ${waits ? "waiting" : "shown"} failure once its own thing went well`, async () => {
      const server = hum();
      await prepare(server, "S?");
      const guest = await open(server);
      const timer = await press("S?", server, guest);
      guest.leave();
      await prepare(server, "C?");
      await guest.reopen(OTHER);
      const other = await press("C?", server, guest);
      guest.leave();
      await (waits ? other : timer)();
      await (waits ? timer : other)();
      await prepare(server, "S+");
      await guest.reopen(WO);
      guest.timer("Start my timer");
      await guest.settled();
      assert.equal(guest.notice?.text, LATER["C?"]);
      guest.dismiss();
      assert.equal(guest.notice, null);
    });

  // Timer, close-out, then draft are pressed on three jobs. What is on screen
  // after each answer, then after each is dismissed.
  for (const [answered, screens] of [
    ["S C D", "S S S D C -"],
    ["S D C", "S S S D C -"],
    ["C S D", "C C C D S -"],
    ["C D S", "C C C D S -"],
    ["D S C", "D D D C S -"],
    ["D C S", "D D D C S -"],
  ] as const)
    it(`says each of three failures once, answered ${answered}`, async () => {
      const server = hum();
      await prepare(server, "S?");
      const guest = await open(server);
      guest.leave();
      const lands: Record<string, Land> = {};
      for (const [kind, id] of [
        ["S", WO],
        ["C", OTHER],
        ["D", "b0000000-0000-4000-8000-00000000000c"],
      ] as const) {
        await prepare(server, `${kind}?`);
        await guest.reopen(id);
        lands[kind] = await press(`${kind}?`, server, guest);
        guest.leave();
      }
      const said: (string | undefined)[] = [];
      for (const kind of answered.split(" ")) {
        await lands[kind]?.();
        said.push(guest.notice?.text);
      }
      for (let i = 0; i < 3; i++) {
        guest.dismiss();
        said.push(guest.notice?.text);
      }
      assert.deepEqual(
        said,
        screens.split(" ").map((kind) => LATER[`${kind}?`]),
      );
    });

  it("drops the shown, the waiting and those on their way for someone else", async () => {
    const server = hum();
    await prepare(server, "S?");
    const guest = await open(server);
    const lands = [await press("S?", server, guest)];
    guest.leave();
    await prepare(server, "C?");
    await guest.reopen(OTHER);
    lands.push(await press("C?", server, guest));
    guest.leave();
    await prepare(server, "D?");
    await guest.reopen(WO);
    const late = await press("D?", server, guest);
    guest.leave();
    for (const land of lands) await land();
    assert.ok(guest.notice);
    await guest.become("g2");
    assert.equal(guest.notice, null);
    await late();
    assert.equal(guest.notice, null);
  });
});

describe("guest recovery across visits", () => {
  const OTHER = "b0000000-0000-4000-8000-00000000000b";
  afterEach(unmountAll);

  function checkedResult(guest: Awaited<ReturnType<typeof open>>) {
    assert.equal(
      guest.notice,
      null,
      "Check again must not cover the close-out actions",
    );
    const status = guest
      .rows()
      .find((e) => e.props.className === "co-recovery-result");
    assert.equal(status?.props.role, "status");
    assert.equal(status?.props["aria-live"], "polite");
    return status?.props.children?.props?.children;
  }

  async function left(server = hum(), finishing = false) {
    const guest = await open(server);
    fill(guest);
    return submitAndLeave(server, guest, finishing);
  }

  async function submitAndLeave(
    server: ReturnType<typeof hum>,
    guest: Guest,
    finishing: boolean | "parts" = false,
  ) {
    server.queue = true;
    if (finishing === "parts") await guest.press(words.complete);
    else if (finishing) await complete(guest);
    else await guest.press(words.saveForLater);
    guest.leave();
    server.queue = false;
    const [patch] = server.requests.splice(0);
    assert.equal(patch?.call, "editCloseOut");
    const answer = async (got?: Answer) => {
      server.fail.edit = got;
      await patch?.process();
      await guest.settled();
    };
    return { server, guest, answer };
  }

  // Premise under test: equality with a recovered answer means untouched
  // and can be treated as a server acknowledgement. Neither follows.
  for (const field of ["note", "problem", "quantity", "new row"])
    it(`retains recovered typing across a timer read: ${field}`, async () => {
      const server = hum();
      const guest = await open(server);
      const name = words.partNameLabel(1);
      const qty = words.quantityLabel(1);
      fill(guest);
      await guest.press(words.addPart);
      guest.part(name, "Seal");
      guest.part(qty, "2");
      const { answer } = await submitAndLeave(server, guest);
      await answer(DOWN);
      await guest.reopen();
      if (field === "note") {
        guest.note(`${NOTE}x`);
        guest.note(NOTE);
      } else if (field === "problem") {
        guest.problem("noisy");
        guest.problem("leaking");
      } else if (field === "quantity") {
        guest.part(qty, "3");
        guest.part(qty, "2");
      } else await guest.press(words.addPart);
      guest.timer("Start my timer");
      await guest.settled();
      assert.deepEqual(guest.shows, SAVED);
      assert.equal(guest.partValue(name), "Seal");
      assert.equal(guest.partValue(qty), "2");
      if (field === "new row")
        assert.equal(guest.partValue(words.partNameLabel(2)), "");
      assert.equal(server.stored, null);
    });

  it("keeps the original inline failure while recovered answers are unsaved", async () => {
    const { guest, answer } = await left();
    await answer(DOWN);
    await guest.reopen();
    const { refusalText } = await import("../src/work-orders-model.ts");
    const message = refusalText({ error: "no_connection" }, "WO-0008", null);
    assert.equal(guest.alert(), message);
    guest.note("New gasket");
    guest.ask();
    await guest.settled();
    assert.equal(guest.alert(), message);
    await guest.press(words.saveForLater);
    assert.equal(guest.alert(), undefined);
  });

  it("accepts server changes only for untouched recovery fields", async () => {
    const { server, guest, answer } = await left();
    await answer(DOWN);
    await guest.reopen();
    guest.note("New gasket");
    guest.note(NOTE);
    server.write({
      note: "Planner note",
      problem: { key: "noisy", text: "Noisy" },
    });
    guest.ask();
    await guest.settled();
    assert.deepEqual(guest.shows, { ...SAVED, problem: "noisy" });
    guest.choice("note").onChange();
    await guest.press(words.saveForLater);
    assert.equal(server.patches[0]?.note, NOTE);
    assert.ok(!("problem" in (server.patches[0] ?? {})));
  });

  // A dirty form alone says nothing about which failed fields remain unresolved.
  it("clears the alert for confirmed failed fields while unrelated typing stays dirty", async () => {
    const server = hum();
    const guest = await open(server);
    guest.note(NOTE);
    const { answer } = await submitAndLeave(server, guest);
    await answer(DOWN);
    await guest.reopen();
    assert.equal(guest.shows.note, NOTE);
    assert.ok(guest.alert());
    guest.problem("noisy");
    server.write({ note: NOTE });
    guest.ask();
    await guest.settled();
    assert.equal(guest.shows.note, NOTE);
    assert.equal(guest.shows.problem, "noisy");
    assert.equal(unsavedDraft(), "close-out");
    assert.equal(guest.alert(), undefined);
  });

  it("tracks failed fields independently of later typing in the same input", async () => {
    const server = hum();
    const guest = await open(server);
    guest.note(NOTE);
    const { answer } = await submitAndLeave(server, guest);
    await answer(DOWN);
    await guest.reopen();
    guest.note("New gasket");
    guest.ask();
    await guest.settled();
    assert.ok(guest.alert());
    server.write({ note: NOTE });
    guest.ask();
    await guest.settled();
    assert.equal(guest.shows.note, "New gasket");
    assert.equal(unsavedDraft(), "close-out");
    assert.equal(guest.alert(), undefined);
  });

  it("keeps the alert through partial and stale reads of failed fields", async () => {
    const server = hum();
    server.write({ note: NOTE, problem: leaking });
    const stale = server.now();
    server.write({ note: null, problem: null });
    const guest = await open(server);
    guest.note(NOTE);
    guest.problem("leaking");
    const { answer } = await submitAndLeave(server, guest);
    await answer(DOWN);
    await guest.reopen();
    const warning = guest.alert();
    assert.ok(warning);
    guest.cause("wear");
    server.write({ note: NOTE });
    guest.ask();
    await guest.settled();
    assert.equal(guest.alert(), warning);
    server.hold = true;
    guest.ask();
    await guest.settled();
    server.hold = false;
    const release = server.waiting.shift();
    assert.ok(release);
    release(stale);
    await guest.settled();
    assert.equal(guest.alert(), warning);
    guest.note("New gasket");
    server.write({ problem: leaking });
    guest.ask();
    await guest.settled();
    assert.equal(guest.alert(), undefined);
    assert.equal(guest.shows.note, "New gasket");
    assert.equal(guest.shows.cause, "wear");
    assert.equal(unsavedDraft(), "close-out");
    assert.equal(server.patches.length, 0);
  });

  it("doesn't warn about an acknowledged save when typing again", async () => {
    const { server, guest, answer } = await left();
    server.write({
      problem: leaking,
      cause: wear,
      component: casing,
      note: NOTE,
    });
    await answer(DOWN);
    await guest.reopen();
    guest.note("Later");
    assert.equal(guest.alert(), undefined);
  });

  it("Discard on leaving forgets the recovery", async () => {
    const { guest, answer } = await left();
    await answer(DOWN);
    await guest.reopen();
    guest.follow(OTHER);
    assert.equal(guest.discardIntro(), ordinaryDiscard);
    guest.discard();
    guest.leave();
    await guest.reopen();
    assert.equal(guest.shows.note, "");
    assert.equal(unsavedDraft(), null);
  });

  // Premise 1: does an edit on this visit replace the last failed submission?
  for (const undo of [false, true])
    it(`keeps the latest note after leaving a later ${undo ? "edit and undo" : "edit"}`, async () => {
      const { server, guest, answer } = await left();
      await answer(DOWN);
      await guest.reopen();
      guest.note("Another note");
      if (undo) guest.note(NOTE);
      guest.leave();
      await guest.reopen();
      assert.deepEqual(guest.shows, {
        ...SAVED,
        note: undo ? NOTE : "Another note",
      });
      assert.ok(guest.alert());
      assert.equal(server.patches.length, 0);
    });

  describe("guest parts recovery", () => {
    const name = words.partNameLabel(1);
    const qty = words.quantityLabel(1);

    // A reopened Save is now read-only. Exercise overlapping typing on
    // Complete's separate preliminary PATCH, with only parts required.
    async function openForComplete(
      server: ReturnType<typeof hum>,
      required: ("parts" | "remedy")[] = ["parts"],
    ) {
      const setting = server.guests.closeOutSetting;
      server.guests.closeOutSetting = async () => {
        const result = await setting();
        result.value.rules = {
          ...result.value.rules,
          breakdown: { required, close_automatically: false },
        };
        return result;
      };
      return open(server);
    }

    // Invariant: absence from a draft is not a removal. Only rows the guest
    // saw and removed may be omitted from the refreshed server list.
    describe("guest parts refresh", () => {
      const pin = { name: "Pin", quantity: 1 };
      const seal = (quantity: number) => ({ name: "Seal", quantity });
      const gasket = { name: "Gasket", quantity: 1 };
      async function read(guest: Guest) {
        guest.ask();
        await guest.settled();
      }
      for (const where of ["appends", "prepends"])
        for (const how of ["success", "retry", "newer quantity"])
          it(`keeps the part staff ${where} on ${how}`, async () => {
            const server = hum();
            server.write({ parts_used: [pin, seal(2)] });
            const guest = await openForComplete(server);
            guest.removePart("Pin", 1);
            const last = where === "appends";
            const held = last ? [pin, seal(2), gasket] : [gasket, pin, seal(2)];
            const expected = (n: number) =>
              last ? [seal(n), gasket] : [gasket, seal(n)];
            server.write({ parts_used: held });
            const names = expected(2).map((p) => p.name);
            for (let i = 0; i < 2; i++) {
              await read(guest);
              assert.deepEqual(guest.partNames(), names);
            }
            guest.choice("parts_used").onChange();
            const newer = how === "newer quantity";
            if (how !== "success") {
              const { answer } = await submitAndLeave(server, guest, "parts");
              await guest.reopen();
              if (newer) guest.part(words.quantityLabel(last ? 2 : 3), "7");
              await answer(DOWN);
              assert.deepEqual(server.stored?.parts_used, held);
              assert.deepEqual(guest.partNames(), names);
              assert.ok(guest.alert());
            }
            await guest.press(words.saveForLater);
            const final = { parts_used: expected(newer ? 7 : 2) };
            assert.deepEqual(server.stored?.parts_used, final.parts_used);
            assert.deepEqual(
              server.attempts,
              how === "success"
                ? [final]
                : [{ parts_used: expected(2) }, final],
            );
            assert.deepEqual(server.patches, [final]);
          });

      for (const choice of ["mine", "saved"]) {
        it(`offers the removed ring separately from the staff quantity: ${choice}`, async () => {
          const { server } = guardedHum();
          const insert = { name: "Coupling insert", quantity: 1 };
          const ring = { name: "Packing ring", quantity: 4 };
          const latest = [insert, { ...ring, quantity: 9 }];
          server.write({ parts_used: [insert, ring] });
          const guest = await open(server);
          guest.removePart(ring.name, 2);
          server.write({ parts_used: latest });
          if (choice === "mine") await guest.press(words.saveForLater);
          else await read(guest);
          assert.equal(guest.choice("parts_used").checked, false);
          assert.equal(guest.control(words.saveForLater).disabled, true);
          assert.deepEqual(guest.partNames(), [insert.name]);
          // The saved list and the counted omissions each show the new quantity.
          assert.equal(
            guest
              .rows()
              .filter((e) => e.props.children === words.partLine(ring.name, 9))
              .length,
            2,
          );
          assert.deepEqual(server.stored?.parts_used, latest);
          guest.choice("parts_used", choice).onChange();
          await guest.press(words.saveForLater);
          assert.deepEqual(
            server.stored?.parts_used,
            choice === "mine" ? [insert] : latest,
          );
        });
      }

      it("keeps a separate addition when the removed occurrence is still saved", async () => {
        const server = hum();
        server.write({ parts_used: [pin, seal(4)] });
        const guest = await open(server);
        guest.removePart("Seal", 2);
        server.write({ parts_used: [seal(9), pin, seal(4), gasket] });
        await read(guest);
        assert.deepEqual(guest.partNames(), ["Seal", "Pin", "Gasket"]);
        assert.equal(guest.partValue(qty), "9");
      });

      it("keeps duplicate staff additions and honors a subsequent explicit removal", async () => {
        const server = hum();
        server.write({ parts_used: [pin, seal(2)] });
        const guest = await open(server);
        guest.removePart("Pin", 1);
        server.write({ parts_used: [pin, seal(2), gasket, gasket] });
        await read(guest);
        assert.deepEqual(guest.partNames(), ["Seal", "Gasket", "Gasket"]);
        guest.removePart("Gasket", 2);
        await read(guest);
        guest.choice("parts_used").onChange();
        await guest.press(words.saveForLater);
        assert.deepEqual(server.stored?.parts_used, [seal(2), gasket]);
      });

      it("does not re-add a draft already confirmed by a full-list read", async () => {
        const server = hum();
        server.write({ parts_used: [pin, seal(2)] });
        const guest = await open(server);
        guest.removePart("Pin", 1);
        guest.part(qty, "7");
        server.write({ parts_used: [seal(7)] });
        await read(guest);
        assert.deepEqual(guest.partNames(), ["Seal"]);
        assert.equal(guest.partValue(qty), "7");
        assert.equal(unsavedDraft(), null);
        assert.equal(server.attempts.length, 0);
      });

      it("takes staff edits and removals on untouched rows alongside local changes", async () => {
        const server = hum();
        server.write({ parts_used: [pin, seal(2), gasket] });
        const guest = await open(server);
        guest.part(qty, "4");
        server.write({ parts_used: [pin, seal(5)] });
        await read(guest);
        guest.choice("parts_used").onChange();
        await guest.press(words.saveForLater);
        assert.deepEqual(server.stored?.parts_used, [
          { ...pin, quantity: 4 },
          seal(5),
        ]);
      });
    });

    it("keeps a newer single quantity when the same part has trailing space", async () => {
      const { server, guest, answer } = await overlap();
      await guest.press(words.addPart);
      guest.part(name, "Seal ");
      guest.part(qty, "7");
      await answer(DOWN);
      await guest.press(words.saveForLater);
      assert.deepEqual(server.patches, [
        { parts_used: [{ name: "Seal ", quantity: 7 }] },
      ]);
    });

    // Premise under test: a trimmed name identifies a row. The retry must
    // distinguish additions, survivors and removals even with identical names.
    describe("duplicate part origins", () => {
      const seal = (quantity: number) => ({ name: "Seal", quantity });
      const gasket = { name: "Gasket", quantity: 1 };
      async function add(
        guest: Guest,
        row: number,
        part: ReturnType<typeof seal>,
      ) {
        await guest.press(words.addPart);
        guest.part(words.partNameLabel(row), part.name);
        guest.part(words.quantityLabel(row), String(part.quantity));
      }

      for (const [held, added, retry] of [
        [[], [2, 3], [gasket, seal(2), seal(3)]],
        [[1], [2], [seal(1), gasket, seal(2)]],
        [[], [2, 2], [gasket, seal(2), seal(2)]],
      ] as const)
        it(`retries [${added}] after [${held}] alongside a new part`, async () => {
          const server = hum();
          if (held.length) server.write({ parts_used: held.map(seal) });
          const guest = await openForComplete(server);
          let row = held.length;
          for (const quantity of added) await add(guest, ++row, seal(quantity));
          const { answer } = await submitAndLeave(server, guest, "parts");
          await guest.reopen();
          await add(guest, held.length + 1, gasket);
          await answer(DOWN);
          guest.ask();
          await guest.settled();
          const warning = guest.alert();
          await guest.press(words.saveForLater);
          assert.deepEqual(server.patches, [{ parts_used: retry }]);
          assert.ok(warning);
          assert.equal(guest.alert(), undefined);
        });

      it("retries one Seal once after reopening during Save for later", async () => {
        const { server, guest, answer } = await overlap(hum(), true);
        const pending = guest.partNames();
        if (pending.length) {
          assert.equal(guest.input(qty).disabled, true);
          assert.equal(guest.partValue(qty), "2");
          assert.equal(guest.control(words.addPart).disabled, true);
        }
        if (!pending.length) await add(guest, 1, seal(2));
        await answer(DOWN);
        await guest.press(words.saveForLater);
        assert.deepEqual(server.stored?.parts_used, [seal(2)]);
        assert.deepEqual(pending, ["Seal"]);
      });

      it("keeps identical new rows independently entered on both visits", async () => {
        const { server, guest, answer } = await overlap(hum(), true);
        await answer(DOWN);
        await add(guest, 2, seal(2));
        await guest.press(words.saveForLater);
        assert.deepEqual(server.patches, [{ parts_used: [seal(2), seal(2)] }]);
      });

      it("keeps the survivor's origin through another failed submission", async () => {
        const server = hum();
        server.write({ parts_used: [seal(1), seal(2)] });
        const guest = await openForComplete(server);
        guest.removePart("Seal", 1);
        const first = await submitAndLeave(server, guest, "parts");
        await first.answer(DOWN);
        await guest.reopen();
        guest.part(qty, "4");
        const second = await submitAndLeave(server, guest, "parts");
        await guest.reopen();
        guest.part(words.quantityLabel(2), "7");
        await second.answer(DOWN);
        await guest.press(words.saveForLater);
        assert.deepEqual(server.patches, [{ parts_used: [seal(7)] }]);
      });

      it("rebases a confirmed removal without losing the survivor's newer quantity", async () => {
        const server = hum();
        server.write({ parts_used: [seal(1), seal(2)] });
        const guest = await openForComplete(server);
        guest.removePart("Seal", 1);
        const first = await submitAndLeave(server, guest, "parts");
        await guest.reopen();
        guest.part(words.quantityLabel(2), "7");
        await first.answer(DOWN);
        assert.ok(guest.alert());
        server.write({ parts_used: [seal(2)] });
        guest.ask();
        await guest.settled();
        assert.equal(guest.alert(), undefined);
        assert.equal(guest.partValue(qty), "7");
        const second = await submitAndLeave(server, guest, "parts");
        await guest.reopen();
        await add(guest, 2, gasket);
        await second.answer(DOWN);
        await guest.press(words.saveForLater);
        assert.deepEqual(server.patches, [{ parts_used: [seal(7), gasket] }]);
      });

      it("keeps the local key when restoring an untouched quantity", async () => {
        const server = hum();
        server.write({ parts_used: [seal(1)] });
        const guest = await open(server);
        guest.part(qty, "2");
        const { answer } = await submitAndLeave(server, guest);
        await guest.reopen();
        const key = guest.partKey();
        assert.ok(key);
        await answer(DOWN);
        assert.equal(guest.partValue(qty), "2");
        assert.equal(guest.partKey(), key);
      });

      it("removes the first and edits the surviving second row", async () => {
        const server = hum();
        server.write({ parts_used: [seal(1), seal(2)] });
        const guest = await openForComplete(server);
        guest.removePart("Seal", 1);
        const { answer } = await submitAndLeave(server, guest, "parts");
        await guest.reopen();
        guest.part(words.quantityLabel(2), "7");
        await answer(DOWN);
        const warning = guest.alert();
        await guest.press(words.saveForLater);
        assert.deepEqual(server.patches, [{ parts_used: [seal(7)] }]);
        assert.ok(warning);
        assert.equal(guest.alert(), undefined);
      });
    });

    // Premise 2: does adding one row replace all the submitted parts?
    async function overlap(server = hum(), save = false) {
      const guest = save ? await open(server) : await openForComplete(server);
      await guest.press(words.addPart);
      const row = server.stored?.parts_used?.length ? 2 : 1;
      guest.part(words.partNameLabel(row), "Seal");
      guest.part(words.quantityLabel(row), "2");
      const { answer } = await submitAndLeave(
        server,
        guest,
        save ? false : "parts",
      );
      await guest.reopen();
      return { server, guest, answer };
    }

    it("keeps distinct additions once across repeated reads and saves", async () => {
      const { server, guest, answer } = await overlap();
      await guest.press(words.addPart);
      guest.part(name, "Gasket");
      await answer(DOWN);
      guest.ask();
      await guest.settled();
      assert.equal(guest.partValue(name), "Gasket");
      assert.equal(guest.partValue(words.partNameLabel(2)), "Seal");
      assert.equal(guest.partValue(words.quantityLabel(2)), "2");
      assert.ok(guest.alert());
      assert.equal(server.patches.length, 0);
      await guest.press(words.saveForLater);
      await guest.press(words.saveForLater);
      assert.deepEqual(server.patches, [
        {
          parts_used: [
            { name: "Gasket", quantity: 1 },
            { name: "Seal", quantity: 2 },
          ],
        },
      ]);
    });

    it("keeps the newer quantity for the same name, without duplicating it", async () => {
      const { server, guest, answer } = await overlap();
      await guest.press(words.addPart);
      guest.part(name, "Seal");
      guest.part(qty, "7");
      await answer(DOWN);
      assert.equal(guest.partValue(qty), "7");
      await guest.press(words.saveForLater);
      assert.deepEqual(server.patches, [
        { parts_used: [{ name: "Seal", quantity: 7 }] },
      ]);
    });

    it("keeps a newer baseline edit alongside the recovered addition", async () => {
      const server = hum();
      server.write({ parts_used: [{ name: "Pin", quantity: 1 }] });
      const { guest, answer } = await overlap(server);
      guest.part(qty, "4");
      await answer(DOWN);
      await guest.press(words.saveForLater);
      assert.deepEqual(server.patches, [
        {
          parts_used: [
            { name: "Pin", quantity: 4 },
            { name: "Seal", quantity: 2 },
          ],
        },
      ]);
    });

    it("doesn't attach a removed Seal's warning to a new Gasket", async () => {
      const { guest, answer } = await overlap();
      await answer(DOWN);
      assert.ok(guest.alert());
      await guest.press(words.addPart);
      guest.part(words.partNameLabel(2), "Gasket");
      guest.removePart("Seal", 1);
      guest.ask();
      await guest.settled();
      assert.equal(guest.partValue(name), "Gasket");
      assert.equal(unsavedDraft(), "close-out");
      assert.equal(guest.alert(), undefined);
      guest.leave();
      await guest.reopen();
      assert.deepEqual(guest.partNames(), ["Gasket"]);
      assert.equal(guest.alert(), undefined);
    });

    it("drops the warning when a recovered quantity returns to its baseline beside a new part", async () => {
      const server = hum();
      server.write({ parts_used: [{ name: "Pin", quantity: 1 }] });
      const guest = await openForComplete(server);
      guest.part(qty, "2");
      const { answer } = await submitAndLeave(server, guest, "parts");
      await guest.reopen();
      await guest.press(words.addPart);
      guest.part(words.partNameLabel(2), "Gasket");
      await answer(DOWN);
      assert.equal(guest.partValue(qty), "2");
      assert.ok(guest.alert());
      guest.part(qty, "1");
      assert.equal(guest.alert(), undefined);
      assert.equal(unsavedDraft(), "close-out");
      await guest.press(words.saveForLater);
      assert.deepEqual(server.patches, [
        {
          parts_used: [
            { name: "Pin", quantity: 1 },
            { name: "Gasket", quantity: 1 },
          ],
        },
      ]);
    });

    it("respects No parts used across visits after the earlier submission fails", async () => {
      const { guest, answer } = await overlap();
      await guest.press(words.noPartsUsed);
      await answer(DOWN);
      assert.equal(guest.alert(), undefined);
      guest.leave();
      await guest.reopen();
      assert.deepEqual(guest.partNames(), []);
      assert.equal(guest.alert(), undefined);
    });

    it("keeps a removed baseline row out of the merged parts", async () => {
      const server = hum();
      server.write({ parts_used: [{ name: "Pin", quantity: 1 }] });
      const { guest, answer } = await overlap(server);
      guest.removePart("Pin", 1);
      await answer(DOWN);
      assert.equal(guest.partValue(name), "Seal");
      await guest.press(words.saveForLater);
      assert.deepEqual(server.patches, [
        { parts_used: [{ name: "Seal", quantity: 2 }] },
      ]);
    });

    it("ties a save's part error to its input until that is corrected", async () => {
      const server = hum();
      const guest = await openForComplete(server);
      const input = (label: string) =>
        guest
          .rows()
          .find((e) => e.type === "input" && e.props["aria-label"] === label)
          ?.props ?? assert.fail(label);
      const tied = (label: string) => {
        const { "aria-invalid": invalid, "aria-describedby": by } =
          input(label);
        if (!invalid) return null;
        const line = guest.rows().find((e) => e.props.id === by);
        return line?.props.children;
      };
      await guest.press(words.addPart);
      guest.part(name, "Seal");
      await guest.press(words.addPart);
      guest.part(words.quantityLabel(2), "3");
      await guest.press(words.saveForLater);
      assert.equal(guest.alert(), words.partBlank);
      assert.equal(tied(words.partNameLabel(2)), words.partBlank);
      for (const other of [name, qty, words.quantityLabel(2)])
        assert.equal(tied(other), null, other);
      guest.part(words.partNameLabel(2), "Gasket");
      assert.equal(tied(words.partNameLabel(2)), null);
      guest.part(qty, "0");
      await guest.press(words.saveForLater);
      assert.equal(tied(qty), words.quantity);
      assert.equal(tied(name), null);
      guest.part(qty, "1");
      assert.equal(tied(qty), null);
    });

    it("marks for Complete exactly what it marks for a save", async () => {
      const rows: [string, string, string, string[]][] = [
        ["Seal", "1", "0", [words.quantityLabel(2)]],
        ["Seal", "0", "0", [qty, words.quantityLabel(2)]],
      ];
      for (const [name1, qty1, qty2, wrong] of rows) {
        const marked = async (press: string) => {
          const guest = await openForComplete(hum());
          await guest.press(words.addPart);
          guest.part(name, name1);
          guest.part(qty, qty1);
          await guest.press(words.addPart);
          guest.part(words.partNameLabel(2), "Gasket");
          guest.part(words.quantityLabel(2), qty2);
          await guest.press(press);
          return guest.rows().flatMap((e) => {
            if (e.type !== "input" || !e.props["aria-invalid"]) return [];
            const by = e.props["aria-describedby"];
            const line = guest.rows().find((row) => row.props.id === by);
            assert.equal(line?.props.children, words.quantity);
            return [e.props["aria-label"]];
          });
        };
        assert.deepEqual(await marked(words.saveForLater), wrong);
        assert.deepEqual(await marked(words.complete), wrong);
      }
    });

    for (const named of [false, true])
      it(`marks a quantity with no part name for Complete as for a save${named ? ", beside a named part" : ""}`, async () => {
        const marked = async (press: string) => {
          // With the part named, an answer still due shows the summary.
          const guest = await openForComplete(hum(), [
            "parts",
            ...(named ? (["remedy"] as const) : []),
          ]);
          await guest.press(words.addPart);
          guest.part(qty, "2");
          if (named) {
            await guest.press(words.addPart);
            guest.part(words.partNameLabel(2), "Gasket");
          }
          await guest.press(press);
          const said = guest
            .rows()
            .filter((e) => e.props.children === words.partBlank);
          assert.equal(said.length, 1);
          return guest.rows().flatMap((e) => {
            if (e.type !== "input" || !e.props["aria-invalid"]) return [];
            assert.equal(e.props["aria-describedby"], said[0]?.props.id);
            return [e.props["aria-label"]];
          });
        };
        assert.deepEqual(await marked(words.saveForLater), [name]);
        assert.deepEqual(await marked(words.complete), [name]);
      });

    it("saves both named parts and the recovered note while another quantity waits", async () => {
      const server = hum();
      const guest = await openForComplete(server);
      guest.note(NOTE);
      await guest.press(words.addPart);
      guest.part(name, "Seal");
      const { answer } = await submitAndLeave(server, guest, "parts");
      await guest.reopen();
      await guest.press(words.addPart);
      guest.part(qty, "7");
      await guest.press(words.addPart);
      guest.part(words.partNameLabel(2), "Gasket");
      await answer(DOWN);
      assert.equal(guest.partValue(name), "");
      assert.equal(guest.partValue(qty), "7");
      assert.equal(guest.partValue(words.partNameLabel(2)), "Gasket");
      assert.equal(guest.partValue(words.partNameLabel(3)), "Seal");
      assert.equal(guest.shows.note, NOTE);
      assert.equal(server.patches.length, 0);
      await guest.press(words.saveForLater);
      assert.notEqual(guest.notice?.text, words.savedForLater);
      assert.equal(guest.alert(), words.partBlank);
      await guest.press(words.saveForLater);
      assert.equal(guest.partValue(qty), "7");
      assert.equal(unsavedDraft(), "close-out");
      assert.deepEqual(server.patches, [
        {
          note: NOTE,
          parts_used: [
            { name: "Gasket", quantity: 1 },
            { name: "Seal", quantity: 1 },
          ],
        },
      ]);
      guest.part(name, "Pin");
      await guest.press(words.saveForLater);
      assert.equal(server.patches.length, 2);
      assert.equal(guest.alert(), undefined);
      assert.equal(unsavedDraft(), null);
    });

    for (const [action, part, quantity] of [
      ["untouched", "Seal", "2"],
      ["renamed", "Gasket", "7"],
      ["quantity only", "", "7"],
      ["quantity cleared", "", ""],
    ] as const)
      it(`keeps the right row after a late failure: ${action}`, async () => {
        const server = hum();
        const guest = await openForComplete(server);
        guest.note(NOTE);
        await guest.press(words.addPart);
        guest.part(name, "Seal");
        guest.part(qty, "2");
        const { answer } = await submitAndLeave(server, guest, "parts");
        await guest.reopen();
        if (action !== "untouched") {
          await guest.press(words.addPart);
          if (part) guest.part(name, part);
          guest.part(qty, "7");
          if (!quantity) guest.part(qty, "");
        }
        await answer(DOWN);
        assert.deepEqual(
          [guest.partValue(name), guest.partValue(qty)],
          [part, quantity],
        );
        assert.equal(guest.shows.note, NOTE);
        assert.equal(server.patches.length, 0);
        await guest.press(words.saveForLater);
        assert.deepEqual(server.patches, [
          {
            note: NOTE,
            parts_used: [
              ...(part && part !== "Seal"
                ? [{ name: part, quantity: Number(quantity) }]
                : []),
              { name: "Seal", quantity: 2 },
            ],
          },
        ]);
      });
  });

  it("does not carry the pending answers or lock to another site", async () => {
    const { guest, answer } = await left();
    guest.changeSite("50000000-0000-4000-8000-000000000002");
    await guest.reopen();
    assert.equal(guest.shows.note, "");
    guest.note("Other site");
    await answer(DOWN);
    assert.equal(guest.shows.note, "Other site");
    assert.equal(guest.control(words.saveForLater).disabled, false);
  });

  // Premise under test: recording just the last submission after awaiting
  // PATCH suffices, even if a read wins or another write never arrives.
  function guardedHum() {
    const server = hum();
    const accepted = server.works.editCloseOut;
    const outcomes: ("commit-and-lose" | "drop")[] = [];
    const supplied: CloseOutValues[][] = [];
    Object.assign(server.works, {
      async editCloseOut(
        id: string,
        changes: Props,
        seen: CloseOutValues,
        submitted?: CloseOutValues | CloseOutValues[],
      ) {
        const candidates = !submitted
          ? []
          : Array.isArray(submitted)
            ? submitted
            : [submitted];
        supplied.push(candidates);
        const outcome = outcomes.shift();
        if (outcome === "drop") return DOWN;
        const normalized = normaliseCloseOutChanges(
          changes,
          defaultCloseOutSetting.lists.breakdown,
        );
        const expected = { ...seen, ...normalized };
        const held = server.stored as CloseOutValues | null;
        if (!seenMatches(seen, held)) {
          if (seenMatches(expected, held)) return server.now();
          if (
            !candidates.some(
              (candidate) =>
                seenMatches(candidate, held) &&
                seenMatches(expected, { ...candidate, ...normalized }),
            )
          )
            return {
              ok: false,
              error: { error: "work_order_closeout_changed" },
            };
        }
        const got = await accepted(id, normalized, seen);
        return outcome === "commit-and-lose" ? DOWN : got;
      },
    });
    return { server, outcomes, supplied };
  }

  // Premise: the same submission history should recover the same guest
  // intent with or without unrelated writes, a remount or a separate Save.
  for (const unrelated of [false, true])
    for (const reopen of [false, true]) {
      it(`recovers C over B, staff Cause=${unrelated}, reopen=${reopen}`, async () => {
        const { server, outcomes, supplied } = guardedHum();
        const guest = await open(server);
        server.hold = true;
        outcomes.push("commit-and-lose", "commit-and-lose", "drop");
        for (const note of "ABC") {
          guest.note(note);
          await guest.press(words.saveForLater);
        }
        assert.equal(server.stored?.note, "B");
        if (unrelated) server.write({ cause: wear });
        server.hold = false;
        if (reopen) {
          guest.leave();
          await guest.reopen();
        } else {
          guest.ask();
          await guest.settled();
        }
        assert.equal(guest.shows.cause, unrelated ? "wear" : "");
        assert.equal(guest.shows.note, "C");
        assert.equal(supplied.length, 3);
        await guest.press(words.saveForLater);
        assert.equal(server.stored?.note, "C");
        assert.deepEqual(server.stored?.cause, unrelated ? wear : null);
        assert.equal(supplied.length, 4);
      });
    }

  // The staff list can contain both the original and the unanswered
  // quantity. A guest edit follows the surviving original occurrence.
  for (const { label, original, row, saved, expected, added } of [
    {
      label: "prepend",
      original: [2],
      row: 1,
      saved: [5, 2],
      expected: [5, 7],
    },
    { label: "append", original: [2], row: 1, saved: [2, 5], expected: [7, 5] },
    {
      label: "reordered",
      original: [2, 3],
      row: 1,
      saved: [3, 5, 2],
      expected: [3, 5, 7],
    },
    {
      label: "repeated originals",
      original: [2, 2],
      row: 2,
      saved: [5, 2, 2],
      expected: [5, 2, 7],
    },
    {
      label: "separate addition",
      original: [2],
      row: 1,
      saved: [5, 3, 2],
      expected: [5, 3, 7],
      added: true,
    },
    {
      label: "two fives",
      original: [2, 5],
      row: 1,
      saved: [5, 2, 5],
      expected: [5, 7, 5],
    },
  ]) {
    for (const outcome of ["drop", "commit-and-lose"] as const) {
      it(`reserves surviving original parts before submitted rows: ${label}, ${outcome}`, async () => {
        const { server, outcomes, supplied } = guardedHum();
        const parts = (values: number[]) =>
          values.map((quantity) => ({ name: "Seal", quantity }));
        server.write({ parts_used: parts(original) });
        const guest = await open(server);
        server.hold = true;
        outcomes.push(outcome);
        guest.part(words.quantityLabel(row), "5");
        if (added) {
          await guest.press(words.addPart);
          guest.part(words.partNameLabel(2), "Seal");
          guest.part(words.quantityLabel(2), "3");
        }
        await guest.press(words.saveForLater);
        assert.equal(server.waiting.length, 1);
        if (outcome === "drop")
          assert.deepEqual(server.stored?.parts_used, parts(original));
        guest.part(words.quantityLabel(row), "7");
        server.write({ parts_used: parts(saved) });
        server.hold = false;
        guest.ask();
        await guest.settled();
        server.waiting.shift()?.();
        await guest.settled();
        assert.equal(guest.choice("parts_used").checked, false);
        guest.choice("parts_used").onChange();
        const consent = guest.consent();
        assert.ok(consent);
        assert.equal(consent.checked, false);
        await guest.press(words.saveForLater);
        assert.equal(supplied.length, 1);
        assert.deepEqual(server.stored?.parts_used, parts(saved));
        consent.onChange(true);
        await guest.press(words.saveForLater);
        assert.equal(supplied.length, 2);
        assert.deepEqual(server.stored?.parts_used, parts(expected));
      });
    }
  }

  for (const history of [
    "prepend",
    "prepend before reread",
    "prepend after failed read",
    "drop",
    "two staff writes",
    "staff correction",
  ]) {
    it(`keeps distinct quantities through an unanswered guest save: ${history}`, async () => {
      const { server, outcomes, supplied } = guardedHum();
      const guest = await open(server);
      const seal = { name: "Seal", quantity: 2 };
      const five = { ...seal, quantity: 5 };
      const oil = { name: "Oil", quantity: 1 };
      const gasket = { name: "Gasket", quantity: 1 };
      const add = async (n: number, row: typeof seal) => {
        await guest.press(words.addPart);
        guest.part(words.partNameLabel(n), row.name);
        guest.part(words.quantityLabel(n), String(row.quantity));
      };
      const prepend = history.startsWith("prepend");
      if (history === "prepend after failed read") server.fail.detail = DOWN;
      // The two histories ending at a single Seal ×5 have the same visible versions and values.
      server.hold =
        history === "prepend before reread" ||
        history === "two staff writes" ||
        history === "staff correction";
      outcomes.push(
        history === "drop" || history === "two staff writes"
          ? "drop"
          : "commit-and-lose",
      );
      await add(1, seal);
      if (history === "drop") guest.note("Guest inspected the casing");
      await guest.press(words.saveForLater);
      if (prepend) guest.part(words.quantityLabel(1), "7");
      else await add(2, oil);
      if (history === "prepend after failed read") delete server.fail.detail;
      if (history === "two staff writes") server.write({ parts_used: [seal] });
      const saved = prepend
        ? [five, seal]
        : history === "drop"
          ? [five, gasket]
          : [five];
      server.write({ parts_used: saved });
      server.hold = false;
      guest.ask();
      await guest.settled();
      if (history === "prepend before reread") {
        assert.equal(server.waiting.length, 1);
        server.waiting.shift()?.();
        await guest.settled();
      }
      assert.equal(guest.choice("parts_used").checked, false);
      guest.choice("parts_used").onChange();
      const consent = guest.consent();
      assert.ok(consent);
      await guest.press(words.saveForLater);
      assert.equal(supplied.length, 1);
      assert.deepEqual(server.stored?.parts_used, saved);
      consent.onChange(true);
      await guest.press(words.saveForLater);
      assert.deepEqual(
        server.stored?.parts_used,
        prepend ? [five, { ...seal, quantity: 7 }] : [...saved, seal, oil],
      );
    });
  }

  for (const change of [
    "none",
    "append",
    "prepend",
    "quantity",
    "deliberate",
  ]) {
    it(`keeps only entered rows after a lost append: ${change}`, async () => {
      const { server, outcomes, supplied } = guardedHum();
      const guest = await open(server);
      const seal = { name: "Seal", quantity: 2 },
        oil = { name: "Oil", quantity: 1 },
        gasket = { name: "Gasket", quantity: 1 };
      const add = async (p: typeof seal) => {
        const n = guest.partNames().length + 1;
        await guest.press(words.addPart);
        guest.part(words.partNameLabel(n), p.name);
        guest.part(words.quantityLabel(n), String(p.quantity));
      };
      outcomes.push("commit-and-lose");
      await add(seal);
      await guest.press(words.saveForLater);
      const extra = change === "deliberate" ? [seal, oil] : [oil];
      for (const p of extra) await add(p);
      const saved =
        change === "none"
          ? [seal]
          : change === "quantity"
            ? [{ ...seal, quantity: 5 }]
            : change === "prepend"
              ? [gasket, seal]
              : [seal, gasket];
      if (change !== "none") server.write({ parts_used: saved });
      guest.ask();
      await guest.settled();
      assert.deepEqual(server.stored?.parts_used, saved);
      if (change !== "none") {
        assert.equal(guest.choice("parts_used").checked, false);
        assert.equal(guest.control(words.saveForLater).disabled, true);
        guest.choice("parts_used").onChange();
      }
      const expected = [...saved, ...extra];
      assert.deepEqual(
        guest.partNames().map((name, i) => ({
          name: name.trim(),
          quantity: Number(guest.partValue(words.quantityLabel(i + 1))),
        })),
        expected,
      );
      const consent = guest.consent();
      assert.equal(!!consent, change === "deliberate");
      if (consent) {
        await guest.press(words.saveForLater);
        await guest.press(words.complete);
        consent.onChange(true);
      }
      assert.equal(supplied.length, 1);
      await guest.press(words.saveForLater);
      assert.deepEqual(server.stored?.parts_used, expected);
      assert.equal(server.patches.length, 2);
    });
  }

  it("does not replay C over a staff return to A after observing B", async () => {
    const { server, outcomes } = guardedHum();
    const guest = await open(server);
    server.hold = true;
    outcomes.push("commit-and-lose", "commit-and-lose", "drop");
    for (const note of "ABC") {
      guest.note(note);
      await guest.press(words.saveForLater);
    }
    server.hold = false;
    guest.ask();
    await guest.settled();
    assert.equal(guest.shows.note, "C");
    guest.leave();
    server.write({ note: "A" });
    await guest.reopen();
    assert.equal(guest.shows.note, "C");
    assert.equal(guest.choice("note", "saved").checked, false);
    assert.equal(guest.control(words.saveForLater).disabled, true);
    assert.equal(server.stored?.note, "A");
    guest.choice("note", "saved").onChange();
    await guest.press(words.saveForLater);
    assert.equal(guest.shows.note, "A");
  });

  // Can a read during a pending request retire a submitted answer?
  for (const timing of ["before", "after", "stay", "delayed"])
    for (const ai of [false, true])
      for (const failure of [
        DOWN,
        { ok: false, error: { error: "server_error", status: 500 } },
        { ok: false, error: { error: "work_order_closeout_changed" } },
      ]) {
        it(`pending staff comparison ${timing}, proposal=${ai}, ${failure.error?.error}`, async () => {
          const server = hum();
          if (ai) server.extra = independentProposal();
          const seal = { name: "Seal", quantity: 2 };
          server.write({ parts_used: [seal] });
          const guest = await open(server);
          guest.note(NOTE);
          guest.cause("wear");
          guest.part(words.quantityLabel(1), "7");
          server.queue = true;
          await guest.press(words.saveForLater);
          const patch = server.requests.shift();
          assert.equal(patch?.call, "editCloseOut");
          server.queue = false;
          if (timing !== "stay") guest.leave();
          if (timing === "after" || timing === "delayed") await guest.reopen();
          server.hold = timing === "delayed";
          server.write({
            note: "Staff",
            cause: { key: "other", text: "Loose fitting" },
            parts_used: [{ ...seal, quantity: 5 }],
          });
          if (timing === "before") await guest.reopen();
          else {
            guest.ask();
            await guest.settled();
          }
          assert.equal(guest.shows.note, NOTE);
          server.fail.edit = failure;
          await patch?.process();
          await guest.settled();
          server.hold = false;
          for (const release of server.waiting.splice(0)) release();
          await guest.settled();
          for (const again of [false, true]) {
            if (again) {
              guest.leave();
              await guest.reopen();
            }
            assert.equal(guest.shows.note, NOTE);
            assert.equal(guest.shows.cause, "wear");
            assert.deepEqual(
              guest
                .partNames()
                .map((_, i) => guest.partValue(words.quantityLabel(i + 1))),
              ["5", "7"],
            );
            for (const field of ["note", "cause", "parts_used"])
              assert.equal(guest.choice(field).checked, false);
            assert.equal(guest.control(words.saveForLater).disabled, true);
          }
          assert.equal(server.attempts.length, 1);
          assert.equal(server.stored?.note, "Staff");
        });
      }
  it("checks only the changed note after a lost three-field comparison", async () => {
    const { server, outcomes, supplied } = guardedHum();
    const guest = await open(server);
    guest.note(NOTE);
    guest.cause("wear");
    await guest.press(words.addPart);
    guest.part(words.partNameLabel(1), "Seal");
    guest.part(words.quantityLabel(1), "2");
    server.write({
      note: "Staff",
      cause: { key: "other", text: "Loose fitting" },
      parts_used: [{ name: "Gasket", quantity: 1 }],
    });
    guest.ask();
    await guest.settled();
    for (const key of ["note", "cause", "parts_used"])
      guest.choice(key).onChange();
    outcomes.push("commit-and-lose");
    await guest.press(words.saveForLater);
    server.write({ note: "Later" });
    await guest.press("Check again");
    assert.equal(supplied.length, 1);
    assert.equal(guest.shows.note, NOTE);
    assert.deepEqual(
      guest
        .rows()
        .filter((e) => e.props.value === "mine")
        .map((e) => e.props["data-field"]),
      ["note"],
    );
    assert.equal(guest.choice("note").checked, false);
    assert.ok(
      !guest
        .rows()
        .some((e) => [e.props.children].flat().includes("Nothing was saved")),
    );
  });

  for (const change of [
    "none",
    "same",
    "omit",
    "replace",
    "parts",
    "follow-up",
    "combined",
    "combined denied",
    "combined saved",
    "reopen",
    "denied",
  ]) {
    it(`checks the submitted proposal separately from later edits: ${change}`, async () => {
      const server = hum();
      server.extra = independentProposal();
      server.extra.closeout_draft.proposal.remedy = replaced;
      server.extra.closeout_draft.proposal.follow_up = {
        title: "Inspect guard",
      };
      const guest = await open(server);
      guest.note(NOTE);
      server.write({ note: "Staff" });
      guest.ask();
      await guest.settled();
      guest.choice("note").onChange();
      let calls = 0;
      Object.assign(server.works, {
        confirmCloseOut: async (_: string, command: Props) => {
          calls++;
          const result = draftConfirmation(
            command.proposal,
            server.stored as CloseOutValues,
            command.edits,
            defaultCloseOutSetting.lists.breakdown,
          );
          assert.ok("values" in result);
          server.extra.closeout_draft.state = "confirmed";
          server.write({
            ...result.values,
            confirmed_at: "2026-12-30T09:05:00.000Z",
          });
          return DOWN;
        },
      });
      guest.draft("ConfirmAll");
      await guest.settled();
      server.hold = true;
      guest.tap("Check again");
      await guest.settled();
      assert.equal(server.waiting.length, 1);
      const edits = guest.proposal().edits;
      const newer = { key: "other", text: "Reset the guard" };
      if (change === "follow-up")
        guest
          .proposal()
          .onEdits({ ...edits, follow_up: { title: "Check guard fit." } });
      else if (change !== "none")
        guest
          .proposal()
          .onEdits(
            change === "same"
              ? { ...edits }
              : change === "parts"
                ? { ...edits, parts_used: null }
                : { ...edits, remedy: change === "replace" ? newer : null },
          );
      const combined = change.startsWith("combined");
      if (combined)
        guest.proposal().onEdits({
          ...guest.proposal().edits,
          follow_up: { title: "Check guard fit." },
        });
      const warnings = () =>
        guest
          .rows()
          .filter(
            (row) =>
              row.type === "p" &&
              String(row.props.children).includes("Check guard fit."),
          ).length;
      server.hold = false;
      if (change === "reopen") {
        await guest.settled();
        guest.leave();
        await guest.reopen();
      }
      server.waiting.shift()?.(change.endsWith("denied") ? GONE : undefined);
      await guest.settled();
      assert.equal(calls, 1);
      assert.equal(server.patches.length, 1);
      assert.deepEqual(server.stored?.remedy, replaced);
      if (change.endsWith("denied")) {
        assert.equal(warnings(), 0);
        assert.ok(guest.parts.includes("Retry"));
        assert.ok(!guest.parts.includes("CloseOutEditor"));
        return;
      }
      if (change === "none" || change === "same") {
        assert.equal(checkedResult(guest), words.draft.confirmedToast);
        assert.equal(unsavedDraft(), null);
        return;
      }
      if (change !== "reopen")
        assert.match(checkedResult(guest) ?? "", /newer edits aren’t saved/);
      if (change === "combined saved" || change === "follow-up") {
        const saved = change === "combined saved";
        if (!saved) assert.match(String(guest.alert()), /Check guard fit/);
        if (saved) {
          guest.choice("remedy", "saved").onChange();
          await guest.settled();
          assert.equal(checkedResult(guest), undefined);
        }
        let previous: unknown = null;
        for (const first of [true, false, false]) {
          await guest.press(words.saveForLater);
          assert.ok(
            !guest
              .rows()
              .some((e) => e.props.className === "co-choice-summary"),
          );
          assert.equal(
            guest.notice,
            null,
            "Save must not float over the actions",
          );
          const status = guest
            .rows()
            .find((e) => e.props.className === "co-follow-up-result");
          assert.equal(checkedResult(guest), undefined);
          assert.equal(status?.props.role, "status");
          const answer = status?.props.children;
          assert.ok(answer?.key != null);
          assert.notEqual(answer.key, previous);
          previous = answer.key;
          assert.equal(
            answer.props.children,
            first && saved
              ? "Kept what’s saved. Save for later can’t change an existing follow-up."
              : "Save for later can’t change an existing follow-up.",
          );
          assert.equal(server.patches.length, 1);
          assert.equal(calls, 1);
          assert.equal(warnings(), 1);
          assert.deepEqual(server.stored?.remedy, replaced);
          assert.equal(unsavedDraft(), "close-out");
        }
        guest.leave();
        await guest.reopen();
        assert.match(String(guest.alert()), /Check guard fit/);
        assert.equal(warnings(), 1);
        assert.ok(
          !guest.rows().some((e) => e.props.className === "co-choice-summary"),
        );
        return;
      }
      assert.equal(warnings(), combined ? 1 : 0);
      if (combined) {
        assert.equal(guest.choice("remedy").checked, false);
        guest.choice("remedy").onChange();
        await guest.settled();
        assert.equal(warnings(), 1);
        assert.equal(calls, 1);
        assert.equal(server.patches.length, 1);
        assert.deepEqual(server.stored?.remedy, replaced);
        return;
      }
      const field = change === "parts" ? "parts_used" : "remedy";
      assert.equal(guest.choice(field).checked, false);
      assert.equal(guest.control(words.saveForLater).disabled, true);
      assert.equal(unsavedDraft(), "close-out");
      guest.leave();
      await guest.reopen();
      assert.equal(guest.choice(field).checked, false);
      guest.choice(field).onChange();
      assert.equal(checkedResult(guest), undefined);
      await guest.press(words.saveForLater);
      assert.deepEqual(
        server.stored?.[field],
        change === "parts" ? [] : change === "replace" ? newer : null,
      );
      assert.equal(calls, 1);
    });
  }
  it("checks a lost proposal confirmation against the decision", async () => {
    const server = hum();
    server.extra = independentProposal();
    const guest = await open(server);
    guest.note(NOTE);
    server.write({ note: "Staff" });
    guest.ask();
    await guest.settled();
    guest.choice("note").onChange();
    let calls = 0;
    Object.assign(server.works, {
      confirmCloseOut: async () => {
        calls++;
        server.extra.closeout_draft.state = "confirmed";
        server.write({ cause: wear, confirmed_at: "2026-12-30T09:05:00.000Z" });
        return DOWN;
      },
    });
    guest.draft("ConfirmAll");
    await guest.settled();
    await guest.press("Check again");
    assert.equal(calls, 1);
    assert.ok(
      !guest.rows().some((e) => e.props.className === "co-choice-summary"),
    );
    assert.equal(checkedResult(guest), words.draft.confirmedToast);
  });

  it("review probe: a failed Check again blocks Dismiss after a lost Confirm all reply", async () => {
    const server = hum();
    server.extra = independentProposal();
    const guest = await open(server);
    guest.note(NOTE);
    server.write({ note: "Staff" });
    guest.ask();
    await guest.settled();
    guest.choice("note").onChange();
    const commands: string[] = [];
    Object.assign(server.works, {
      confirmCloseOut: async (_id: string, command: { kind: string }) => {
        commands.push(command.kind);
        return DOWN;
      },
    });
    guest.draft("ConfirmAll");
    await guest.settled();
    assert.deepEqual(commands, ["confirm_draft"]);
    server.hold = true;
    guest.tap("Check again");
    await guest.settled();
    assert.equal(server.waiting.length, 1);
    server.hold = false;
    server.waiting.shift()?.(DOWN);
    await guest.settled();
    assert.equal(guest.control("Check again").disabled, false);
    assert.equal(guest.control(words.complete).disabled, true);
    assert.equal(guest.control(words.saveForLater).disabled, true);
    const proposal = guest
      .rows()
      .find((element) => nameOf(element) === "CloseOutProposal");
    assert.ok(proposal);
    const dismiss = elements(mount(proposal.type, proposal.props).tree()).find(
      (element) =>
        element.type === "button" &&
        element.props.onClick === proposal.props.onDismiss,
    );
    assert.ok(dismiss);
    const { disabled } = dismiss.props;
    dismiss.props.onClick();
    await guest.settled();
    assert.deepEqual(
      { disabled, commands },
      { disabled: true, commands: ["confirm_draft"] },
      "no writes while the check failed",
    );
  });

  describe("writes while a check is unresolved", () => {
    const CHECK = "Check again";
    const WRITES = [
      words.complete,
      words.saveForLater,
      words.draft.confirmAll,
      words.draft.dismiss,
      words.draft.tryAgain,
    ];
    type Button = { disabled: boolean; onClick: () => void };
    /** Every button drawn now, the ones inside Hum's draft included. */
    const buttons = (guest: Guest) => {
      const rows = guest.rows();
      const draft = rows.find((e) => nameOf(e) === "CloseOutProposal");
      return [
        ...rows,
        ...(draft ? elements(mount(draft.type, draft.props).tree()) : []),
      ].filter((e) => e.type === "button");
    };
    const find = (guest: Guest, label: string) =>
      buttons(guest).find((e) => [e.props.children].flat().includes(label))
        ?.props as (Button & Props) | undefined;
    const offered = (guest: Guest) =>
      WRITES.flatMap((label) => {
        const button = find(guest, label);
        return button ? [{ label, ...button } as Button & Props] : [];
      });
    /** Which writes can be pressed now. */
    const open_ = (guest: Guest) =>
      offered(guest)
        .filter((b) => !b.disabled)
        .map((b) => b.label);

    const connection = async (guest: Guest, value: boolean) => {
      Object.defineProperty(navigator, "onLine", { value, configurable: true });
      guest.renderShell();
      await guest.settled();
    };
    afterEach(() => {
      Object.defineProperty(navigator, "onLine", {
        value: true,
        configurable: true,
      });
    });

    const failedDraft = () => ({
      closeout_draft: {
        ...independentProposal().closeout_draft,
        state: "failed",
        failed_reason: "provider",
      },
    });
    /** Hum, with every write it is sent by name. */
    function recorded(draft: "ready" | "failed" = "ready") {
      const server = hum();
      server.extra = independentProposal();
      if (draft === "failed") Object.assign(server.extra, failedDraft());
      server.write({
        problem: leaking,
        cause: wear,
        remedy: replaced,
        parts_used: [],
      });
      const sent: string[] = [];
      for (const call of ["editCloseOut", "move", "retryDraft"] as const) {
        const run = server.works[call] as (...a: unknown[]) => unknown;
        Object.assign(server.works, {
          [call]: (...a: unknown[]) => {
            sent.push(call);
            return run(...a);
          },
        });
      }
      Object.assign(server.works, {
        confirmCloseOut: async (_: string, { kind }: { kind: string }) => {
          sent.push(kind);
          const lost = server.fail.confirm;
          server.fail.confirm = undefined;
          if (lost) return lost;
          if (kind === "dismiss_draft") server.extra.closeout_draft = null;
          else server.write({ confirmed_at: "2026-12-30T09:05:00.000Z" });
          return server.now();
        },
      });
      return { server, sent };
    }
    /** The guest's note against a staff one. */
    async function compared(server: ReturnType<typeof hum>) {
      const guest = await open(server);
      guest.note(NOTE);
      server.write({ note: "Staff" });
      guest.ask();
      await guest.settled();
      return guest;
    }
    async function lose(
      guest: Guest,
      server: ReturnType<typeof hum>,
      press: string,
    ) {
      if (press === "move") server.fail.move = DOWN;
      else if (press === "confirm") server.fail.confirm = DOWN;
      else server.fail.edit = DOWN;
      await guest.settled();
      if (press === "confirm") guest.draft("ConfirmAll");
      else guest.tap(press === "save" ? words.saveForLater : words.complete);
      await guest.settled();
      assert.ok(find(guest, CHECK), "the check is unresolved");
    }

    for (const press of ["save", "complete", "confirm", "move"])
      for (const draft of ["ready", "turns failed", "failed"] as const) {
        if (press === "confirm" && draft === "failed") continue;
        it(`sends none after a lost ${press}, with Hum's draft ${draft}`, async () => {
          const { server, sent } = recorded(
            draft === "failed" ? "failed" : "ready",
          );
          const guest = await compared(server);
          guest.choice("note").onChange();
          await guest.settled();
          // What an earlier render handed out must be refused as well.
          const stale = offered(guest);
          assert.ok(stale.length >= 3);
          assert.deepEqual(
            stale.map((b) => b.disabled),
            stale.map(() => false),
          );
          await lose(guest, server, press);
          const before = [...sent];
          const locked = async (state: string) => {
            const now = offered(guest);
            const labels = now.map((b) => b.label);
            const inDraft =
              press === "move"
                ? []
                : draft === "ready" || state.startsWith("first")
                  ? draft === "failed"
                    ? [words.draft.tryAgain]
                    : [words.draft.confirmAll, words.draft.dismiss]
                  : [words.draft.tryAgain];
            assert.deepEqual(
              labels,
              [words.complete, words.saveForLater, ...inDraft],
              state,
            );
            assert.deepEqual(open_(guest), [], state);
            for (const b of [...now, ...stale]) {
              b.onClick();
              await guest.settled();
              assert.deepEqual(sent, before, `${b.label}, ${state}`);
            }
          };
          await locked("first, after the lost reply");
          if (draft === "turns failed") {
            Object.assign(server.extra, failedDraft());
            if (press !== "move") {
              guest.ask();
              await guest.settled();
              await locked("after a refresh");
            }
          }
          server.hold = true;
          guest.tap(CHECK);
          await guest.settled();
          assert.equal(server.waiting.length, 1);
          const pending = draft === "turns failed" && press === "move";
          await locked(pending ? "first, reading" : "reading");
          server.waiting.shift()?.(DOWN);
          await guest.settled();
          await locked("after the read failed");
          await connection(guest, false);
          await locked("offline");
          await connection(guest, true);
          assert.equal(server.waiting.length, 1, "the reconnect reads");
          await locked("the reconnect's read");
          server.waiting.shift()?.(DOWN);
          await guest.settled();
          await locked("after the reconnect's read failed");
          // Then a read succeeds, and the draft can be decided again.
          server.hold = false;
          await guest.press(CHECK);
          assert.equal(find(guest, CHECK), undefined);
          assert.deepEqual(sent, before);
          const now =
            draft === "ready" ? words.draft.dismiss : words.draft.tryAgain;
          assert.ok(open_(guest).includes(now));
          find(guest, now)?.onClick();
          await guest.settled();
          assert.deepEqual(sent.slice(before.length), [
            draft === "ready" ? "dismiss_draft" : "retryDraft",
          ]);
          assert.equal(guest.shows.note, NOTE);
        });
      }

    it("checks a lost Dismiss before it can be sent again", async () => {
      const { server, sent } = recorded();
      const guest = await compared(server);
      server.fail.confirm = DOWN;
      const dismiss = () => find(guest, words.draft.dismiss);
      dismiss()?.onClick();
      await guest.settled();
      assert.ok(find(guest, CHECK));
      assert.equal(dismiss()?.disabled, true);
      dismiss()?.onClick();
      await guest.settled();
      assert.deepEqual(sent, ["dismiss_draft"]);
      await guest.press(CHECK);
      dismiss()?.onClick();
      await guest.settled();
      assert.deepEqual(sent, ["dismiss_draft", "dismiss_draft"]);
      assert.equal(guest.shows.note, NOTE);
      assert.equal(dismiss(), undefined);
    });

    /** The result as it's read: words with a dot also have a spoken form. */
    const resultOf = (guest: Guest) => {
      const says = checkedResult(guest);
      return says?.props ? says.props.children[0].props.children : says;
    };
    const silent = (guest: Guest) =>
      guest
        .rows()
        .some((e) => [e.props.children].flat().includes(SERVER_SILENT));
    const OTHER_SOURCE = "0190aaaa-0000-7000-8000-0000000000ff";
    const DIFFERENT = t("web.guestChoice.checkedDifferent");
    const SERVER_SILENT = authCopy.serverErrorTitle;

    // The comparison belongs to the press before it. The check is Dismiss's.
    for (const first of ["save", "confirm"] as const)
      for (const [end, says, left] of [
        ["dismissed", words.draft.dismissedToast, false],
        ["never got it", t("web.guestChoice.stillProposed"), true],
        ["confirmed by someone", words.draft.confirmedToast, false],
        ["a different proposal", words.draft.heading, true],
      ] as const)
        it(`judges a lost Dismiss by the draft alone: ${end}, after ${first}`, async () => {
          const { server, sent } = recorded();
          const guest = await open(server);
          guest.note(NOTE);
          server.write({ note: "Staff" });
          if (first === "save") guest.ask();
          else {
            server.fail.edit = CHANGED;
            guest.draft("ConfirmAll");
          }
          await guest.settled();
          sent.length = 0;
          server.fail.confirm = DOWN;
          find(guest, words.draft.dismiss)?.onClick();
          await guest.settled();
          assert.ok(find(guest, CHECK));
          assert.ok(silent(guest), "the warning makes no claim about a save");
          const draft = server.extra.closeout_draft;
          if (end === "dismissed")
            server.extra.closeout_draft = { ...draft, state: "dismissed" };
          if (end === "confirmed by someone")
            server.extra.closeout_draft = { ...draft, state: "confirmed" };
          if (end === "a different proposal")
            server.extra.closeout_draft = {
              ...draft,
              source_media_id: OTHER_SOURCE,
            };
          await guest.press(CHECK);
          assert.equal(resultOf(guest), says);
          assert.notEqual(resultOf(guest), DIFFERENT);
          assert.equal(find(guest, CHECK), undefined);
          assert.deepEqual(sent, ["dismiss_draft"]);
          assert.equal(guest.shows.note, NOTE);
          assert.equal(!!find(guest, words.draft.dismiss), left);
          if (!left) return;
          assert.equal(find(guest, words.draft.dismiss)?.disabled, false);
          find(guest, words.draft.dismiss)?.onClick();
          await guest.settled();
          assert.deepEqual(sent, ["dismiss_draft", "dismiss_draft"]);
          assert.equal(guest.shows.note, NOTE);
        });

    for (const press of ["dismiss", "tryAgain"] as const)
      it(`keeps the check while Hum can't be reached, and when the job is reopened: ${press}`, async () => {
        const { server, sent } = recorded(
          press === "dismiss" ? "ready" : "failed",
        );
        const guest = await compared(server);
        if (press === "dismiss") server.fail.confirm = DOWN;
        else Object.assign(server.works, { retryDraft: lostRetry(sent) });
        find(guest, words.draft[press])?.onClick();
        await guest.settled();
        const before = [...sent];
        server.fail.detail = DOWN;
        await guest.press(CHECK);
        assert.ok(find(guest, CHECK));
        assert.deepEqual(open_(guest), []);
        assert.equal(resultOf(guest), undefined);
        assert.equal(guest.shows.note, NOTE);
        server.fail.detail = undefined;
        guest.leave();
        await guest.reopen();
        await guest.settled();
        if (find(guest, CHECK)) await guest.press(CHECK);
        assert.notEqual(resultOf(guest), DIFFERENT);
        assert.equal(find(guest, words.draft[press])?.disabled, false);
        assert.deepEqual(sent, before);
        assert.equal(guest.shows.note, NOTE);
      });

    for (const applied of [false, true])
      it(`leaves the page alone when a reconnect settles a lost Dismiss, applied=${applied}`, async (test) => {
        const { server, sent } = recorded();
        const guest = await open(server);
        guest.note(NOTE);
        server.write({ note: "Staff" });
        server.fail.edit = CHANGED;
        await guest.press(words.saveForLater);
        delete server.fail.edit;
        guest.choice("note").onChange();
        server.fail.confirm = DOWN;
        find(guest, words.draft.dismiss)?.onClick();
        await guest.settled();
        assert.ok(find(guest, CHECK));
        if (applied)
          server.extra.closeout_draft = {
            ...server.extra.closeout_draft,
            state: "dismissed",
          };
        const body = {};
        const focused: string[] = [];
        const pane = {
          clientHeight: 463,
          scrollHeight: 4000,
          scrollTop: 0,
          getBoundingClientRect: () => ({ top: 0 }),
        };
        Object.assign(document, {
          body,
          activeElement: body,
          scrollingElement: pane,
          getElementById: (id: string) => ({
            focus: () => focused.push(id),
            parentElement: pane,
            getBoundingClientRect: () => ({ top: 2027, bottom: 2093 }),
          }),
        });
        Object.assign(globalThis, {
          getComputedStyle: () => ({ overflowY: "auto" }),
        });
        test.after(() =>
          Reflect.deleteProperty(globalThis, "getComputedStyle"),
        );
        await connection(guest, false);
        await connection(guest, true);
        assert.equal(
          checkedResult(guest),
          applied
            ? words.draft.dismissedToast
            : t("web.guestChoice.stillProposed"),
        );
        assert.deepEqual(focused, []);
        assert.equal(pane.scrollTop, 0);
        assert.deepEqual(sent.slice(-1), ["dismiss_draft"]);
      });

    it("stops saying a proposal hasn't been dismissed once it has", async () => {
      const { server, sent } = recorded();
      const guest = await compared(server);
      server.fail.confirm = DOWN;
      find(guest, words.draft.dismiss)?.onClick();
      await guest.settled();
      await guest.press(CHECK);
      assert.equal(resultOf(guest), t("web.guestChoice.stillProposed"));
      // The lost Dismiss reaches Hum after the read.
      server.extra.closeout_draft = {
        ...server.extra.closeout_draft,
        state: "dismissed",
      };
      await connection(guest, false);
      await connection(guest, true);
      assert.equal(resultOf(guest), words.draft.dismissedToast);
      assert.deepEqual(sent, ["dismiss_draft"]);
    });

    const lostRetry = (sent: string[]) => async () => {
      sent.push("retryDraft");
      return DOWN;
    };
    // Choices are still due, so no check is open and Try again can be pressed.
    for (const [end, says] of [
      ["redid it", words.draft.heading],
      ["is drafting", words.draft.drafting(null, true)],
      ["failed again or never got it", words.draft.failed(true)],
    ] as const)
      it(`shows a lost Try again and what became of it: Hum ${end}`, async () => {
        const { server, sent } = recorded("failed");
        const guest = await compared(server);
        sent.length = 0;
        Object.assign(server.works, { retryDraft: lostRetry(sent) });
        const again = find(guest, words.draft.tryAgain);
        assert.equal(again?.disabled, false);
        again?.onClick();
        await guest.settled();
        assert.ok(find(guest, CHECK));
        assert.ok(silent(guest));
        assert.deepEqual(open_(guest), []);
        const draft = server.extra.closeout_draft;
        if (end === "redid it")
          server.extra.closeout_draft = {
            ...draft,
            state: "ready",
            failed_reason: null,
          };
        if (end === "is drafting")
          server.extra.closeout_draft = {
            ...draft,
            state: "drafting",
            failed_reason: null,
          };
        await guest.press(CHECK);
        assert.equal(resultOf(guest), says);
        assert.equal(find(guest, CHECK), undefined);
        assert.deepEqual(sent, ["retryDraft"]);
        assert.equal(guest.shows.note, NOTE);
        assert.equal(
          find(guest, words.draft.tryAgain)?.disabled,
          end.startsWith("failed") ? false : undefined,
        );
      });

    it("shows a refused Try again while choices are due", async () => {
      const { server } = recorded("failed");
      const guest = await compared(server);
      const refused = { kind: "error", status: 409, error: "draft_not_failed" };
      Object.assign(server.works, {
        retryDraft: async () => ({ ok: false, error: refused }),
      });
      find(guest, words.draft.tryAgain)?.onClick();
      await guest.settled();
      const shown = guest
        .rows()
        .find((e) => e.props.className === "wo-note is-redline");
      assert.ok(shown, "the refusal is on screen");
      assert.equal(find(guest, CHECK), undefined);
    });

    it("refuses a write from the lost reply on, before the page redraws", async () => {
      const { server, sent } = recorded();
      const guest = await compared(server);
      guest.choice("note").onChange();
      await guest.settled();
      const stale = offered(guest);
      server.fail.edit = DOWN;
      guest.tap(words.saveForLater);
      // Nothing is drawn while the reply arrives.
      for (let i = 0; i < 12; i++) await land();
      for (const b of stale) b.onClick();
      await guest.settled();
      assert.deepEqual(sent, ["editCloseOut"]);
      assert.ok(find(guest, CHECK));
    });

    for (const press of ["save", "complete", "confirm"])
      it(`keeps Try again shut until a check ends, on a job reopened after a lost ${press}`, async () => {
        const { server, sent } = recorded();
        const guest = await compared(server);
        guest.choice("note").onChange();
        await lose(guest, server, press);
        Object.assign(server.extra, failedDraft());
        guest.leave();
        await guest.reopen();
        const before = [...sent];
        const unresolved = !!find(guest, CHECK);
        const again = find(guest, words.draft.tryAgain);
        assert.ok(again);
        assert.equal(again.disabled, unresolved);
        if (unresolved) {
          again.onClick();
          await guest.settled();
          assert.deepEqual(sent, before);
          await guest.press(CHECK);
        }
        find(guest, words.draft.tryAgain)?.onClick();
        await guest.settled();
        assert.deepEqual(sent.slice(before.length), ["retryDraft"]);
        assert.equal(guest.shows.note, NOTE);
      });

    const DECIDE = [words.draft.confirmAll, words.draft.dismiss];
    const ALL = [words.complete, words.saveForLater, ...DECIDE];
    for (const [check, unmade, open] of [
      [false, false, ALL],
      [false, true, [words.draft.dismiss]],
      [true, false, []],
      [true, true, []],
    ] as const)
      it(`opens ${open.length} writes with unresolved check=${check}, unmade choice=${unmade}`, async () => {
        const { server, sent } = recorded();
        const guest = await compared(server);
        if (check || !unmade) {
          guest.choice("note").onChange();
          await guest.settled();
        }
        if (check) await lose(guest, server, "confirm");
        if (check && unmade) {
          server.write({ note: "Staff again" });
          guest.ask();
          await guest.settled();
        }
        assert.equal(!!find(guest, CHECK), check);
        assert.equal(guest.choice("note").checked, !unmade);
        assert.deepEqual(open_(guest), open);
        if (check) {
          // The check ends. Only a choice not made still holds the others.
          await guest.press(CHECK);
          assert.ok(open_(guest).includes(words.draft.dismiss));
          assert.equal(open_(guest).includes(words.saveForLater), !unmade);
        }
        const before = sent.length;
        find(guest, words.draft.dismiss)?.onClick();
        await guest.settled();
        assert.deepEqual(sent.slice(before), ["dismiss_draft"]);
        assert.equal(guest.shows.note, NOTE);
        assert.equal(
          (guest.notice as Props | null)?.text,
          words.draft.dismissedToast,
        );
        assert.equal(find(guest, words.draft.dismiss), undefined);
      });

    it("takes a whole press on Dismiss during the pause, but not one begun on Check again", async () => {
      const { server, sent } = recorded();
      const guest = await compared(server);
      guest.choice("note").onChange();
      await lose(guest, server, "confirm");
      const section = () => {
        const found = guest.rows().find((e) => e.props.onClickCapture);
        assert.ok(found);
        return found.props;
      };
      const at = (label: string) => {
        const target = {
          closest: () => target,
          getAttribute: () =>
            find(guest, label)?.["aria-disabled"] ? "true" : null,
        };
        return target;
      };
      const dismiss = at(words.draft.dismiss);
      /** Whether the click gets through to the button. */
      const click = (target: object) => {
        let through = true;
        const stop = () => {
          through = false;
        };
        section().onClickCapture({
          target,
          detail: 1,
          preventDefault: stop,
          stopPropagation: stop,
        });
        return through;
      };
      section().onPointerDownCapture({ target: at(CHECK) });
      await guest.press(CHECK);
      const before = sent.length;
      const paused = () =>
        [words.complete, words.cancel].map(
          (label) => find(guest, label)?.["aria-disabled"],
        );
      assert.deepEqual(paused(), [true, true]);
      assert.equal(click(dismiss), false, "the press began on Check again");
      section().onPointerDownCapture({ target: dismiss });
      const button = find(guest, words.draft.dismiss);
      assert.equal(button?.disabled, false);
      assert.equal(button?.["aria-disabled"], undefined);
      assert.deepEqual(paused(), [true, true], "still inside the pause");
      assert.equal(click(dismiss), true);
      button?.onClick();
      await guest.settled();
      assert.deepEqual(sent.slice(before), ["dismiss_draft"]);
      assert.equal(guest.shows.note, NOTE);
    });

    for (const screen of ["CloseOutEditor", "CloseOutSummary"])
      it(`changes nothing for staff in the ${screen}`, async () => {
        for (const draft of ["ready", "failed"] as const) {
          const { server } = recorded(draft);
          if (screen === "CloseOutSummary") server.become("complete");
          const guest = await open(server);
          const { type, props } = one(guest.work(), screen);
          const commands: unknown[] = [];
          const lost = (command: unknown) => {
            commands.push(command);
            return Promise.resolve(DOWN);
          };
          const staff = mount(type, {
            ...props,
            saveForLater: undefined,
            guest: undefined,
            memory: undefined,
            recovery: undefined,
            onPress: undefined,
            onCheck: undefined,
            canSubmit: undefined,
            works: {
              ...props.works,
              confirmCloseOut: (_: string, command: unknown) => lost(command),
              retryDraft: () => lost("retry"),
            },
          });
          const controls = () => {
            const proposal = one(staff.tree(), "CloseOutProposal");
            const drawn = elements(
              mount(proposal.type, proposal.props).tree(),
            ).filter(
              (e) => e.type === "button" && /hum-btn/.test(e.props.className),
            );
            return drawn.map((e) => e.props as Button & Props);
          };
          const expected =
            draft === "ready" ? ["confirm_draft", "dismiss_draft"] : ["retry"];
          for (const round of [0, 1])
            for (const [i, want] of expected.entries()) {
              const now = controls();
              assert.deepEqual(
                now.map((b) => b.disabled),
                expected.map(() => false),
                `${draft} ${round}`,
              );
              now[i]?.onClick();
              assert.ok(controls().every((b) => b.disabled));
              for (let n = 0; n < 6; n++) await land();
              const got = commands.at(-1) as Props | string;
              assert.equal(typeof got === "string" ? got : got.kind, want);
            }
          assert.equal(commands.length, expected.length * 2);
          unmountAll();
        }
      });
  });

  it("keeps an explicitly retyped ring against a staff quantity", async () => {
    const { server, supplied } = guardedHum();
    server.write({ parts_used: [{ name: "Ring", quantity: 4 }] });
    const guest = await open(server);
    guest.removePart("Ring", 1);
    await guest.press(words.addPart);
    guest.part(words.partNameLabel(1), "Ring");
    guest.part(words.quantityLabel(1), "4");
    server.write({ parts_used: [{ name: "Ring", quantity: 9 }] });
    await guest.press(words.saveForLater);
    assert.equal(guest.partValue(words.quantityLabel(1)), "4");
    assert.equal(guest.choice("parts_used").checked, false);
    assert.equal(server.stored?.parts_used[0].quantity, 9);
    assert.equal(supplied.length, 1);
  });
  for (const read of ["before", "during", "after", "after stale"])
    it(`protects a submitted note when staff read lands ${read} failure`, async () => {
      const server = hum();
      const guest = await open(server);
      guest.note(NOTE);
      const { answer } = await submitAndLeave(server, guest);
      await guest.reopen();
      if (read === "after stale") {
        server.hold = true;
        guest.ask();
        await guest.settled();
      }
      server.write({ note: "Staff" });
      server.hold = read !== "before";
      guest.ask();
      await guest.settled();
      if (read === "during") {
        const done = answer(DOWN);
        server.waiting.shift()?.();
        await done;
      } else await answer(DOWN);
      if (read === "after stale") {
        server.waiting.shift()?.();
        await guest.settled();
      }
      server.hold = false;
      for (const release of server.waiting.splice(0)) release();
      await guest.settled();
      assert.equal(guest.shows.note, NOTE);
      assert.equal(guest.choice("note").checked, false);
      guest.leave();
      await guest.reopen();
      assert.equal(guest.shows.note, NOTE);
      assert.equal(server.attempts.length, 1);
    });
  for (const action of ["complete", "confirm"])
    it(`checks a matched preliminary save before ${action}`, async () => {
      const { server, outcomes, supplied } = guardedHum();
      if (action === "confirm") server.extra = independentProposal();
      const guest = await open(server);
      guest.note(NOTE);
      server.write({ note: "Staff" });
      guest.ask();
      await guest.settled();
      guest.choice("note").onChange();
      outcomes.push("commit-and-lose");
      if (action === "complete") await complete(guest);
      else {
        guest.draft("ConfirmAll");
        await guest.settled();
      }
      await guest.press("Check again");
      assert.equal(supplied.length, 1);
      assert.equal(server.stored?.note, NOTE);
      assert.equal(server.stored?.confirmed_at, null);
      assert.equal(
        checkedResult(guest),
        action === "complete"
          ? "Your close-out was saved. The work order isn’t complete."
          : "Your note was saved. The proposal wasn’t confirmed.",
      );
      assert.ok(
        !guest.rows().some((e) => e.props.className === "co-choice-summary"),
      );
    });
  for (const action of ["complete", "confirm"])
    it(`distinguishes newer edits from the earlier ${action} receipt`, async () => {
      const { server, outcomes, supplied } = guardedHum();
      if (action === "confirm") server.extra = independentProposal();
      const guest = await open(server);
      guest.note(NOTE);
      server.write({ note: "Staff" });
      guest.ask();
      await guest.settled();
      guest.choice("note").onChange();
      outcomes.push("commit-and-lose");
      if (action === "complete") await complete(guest);
      else {
        guest.draft("ConfirmAll");
        await guest.settled();
      }
      server.hold = true;
      guest.tap("Check again");
      await guest.settled();
      guest.note("Check the gasket");
      server.hold = false;
      server.waiting.shift()?.();
      await guest.settled();
      assert.equal(supplied.length, 1);
      assert.equal(server.stored?.note, NOTE);
      assert.equal(guest.shows.note, "Check the gasket");
      assert.match(checkedResult(guest) ?? "", /newer edits aren’t saved/);
      assert.match(
        checkedResult(guest) ?? "",
        action === "complete" ? /isn’t complete/ : /wasn’t confirmed/,
      );
    });
  it("does not repeat the stale refusal once the guest makes the requested choice", async () => {
    const { server } = guardedHum();
    const guest = await open(server);
    guest.note(NOTE);
    server.write({ note: "Staff inspection" });
    await guest.press(words.saveForLater);
    guest.choice("note").onChange();
    assert.equal(guest.alert(), undefined);
  });
  it("names each ordinary group and its comparison for assistive technology", async () => {
    const { server } = guardedHum();
    const guest = await open(server);
    const groupNames = () =>
      guest
        .rows()
        .filter(
          (e) =>
            nameOf(e) === "RadioGroup" &&
            e.props.className?.startsWith("co-choice"),
        )
        .map((e) => e.props["aria-label"]);
    const before = groupNames();
    assert.ok(before.length >= 5);
    assert.ok(before.every(Boolean));
    guest.note(NOTE);
    server.write({ note: "Other" });
    await guest.press(words.saveForLater);
    assert.deepEqual(groupNames(), before);
  });
  describe("repeating Check again", () => {
    it("reports the automatic reconnect read of an unanswered comparison once", async () => {
      const { server, outcomes, supplied } = guardedHum();
      const guest = await open(server);
      guest.note(NOTE);
      server.write({ note: "Staff" });
      guest.ask();
      await guest.settled();
      guest.choice("note").onChange();
      outcomes.push("commit-and-lose");
      await guest.press(words.saveForLater);
      const reads = server.reads;
      for (const value of [false, true]) {
        Object.defineProperty(navigator, "onLine", {
          value,
          configurable: true,
        });
        guest.renderShell();
        await guest.settled();
      }
      assert.equal(server.reads, reads + 1);
      assert.equal(supplied.length, 1);
      assert.equal(checkedResult(guest), words.savedForLater);
    });

    it("automatically checks when a pre-reconnect manual read fails after reconnect", async () => {
      const { server, outcomes, supplied } = guardedHum();
      const guest = await open(server);
      guest.note(NOTE);
      server.write({ note: "Staff" });
      guest.ask();
      await guest.settled();
      guest.choice("note").onChange();
      outcomes.push("commit-and-lose");
      await guest.press(words.saveForLater);
      server.hold = true;
      guest.tap("Check again");
      await guest.settled();
      const fail = server.waiting.shift();
      assert.ok(fail);
      const reads = server.reads;
      for (const value of [false, true]) {
        Object.defineProperty(navigator, "onLine", {
          value,
          configurable: true,
        });
        guest.renderShell();
        await guest.settled();
      }
      server.hold = false;
      fail(DOWN);
      for (const accept of server.waiting.splice(0)) accept();
      await guest.settled();
      assert.equal(supplied.length, 1);
      assert.equal(server.stored?.note, NOTE);
      assert.equal(
        server.reads,
        reads + 1,
        JSON.stringify({
          warningStillVisible: guest
            .rows()
            .some((e) => [e.props.children].flat().includes("Check again")),
          receipt: checkedResult(guest) ?? null,
        }),
      );
      assert.equal(checkedResult(guest), words.savedForLater);
    });

    describe("a reconnect while a check is pending", () => {
      const connection = async (guest: Guest, ...states: boolean[]) => {
        for (const value of states) {
          Object.defineProperty(navigator, "onLine", {
            value,
            configurable: true,
          });
          guest.renderShell();
          await guest.settled();
        }
      };
      afterEach(() => {
        Object.defineProperty(navigator, "onLine", {
          value: true,
          configurable: true,
        });
      });
      const warned = (guest: Guest) =>
        guest
          .rows()
          .some((e) => [e.props.children].flat().includes("Check again"));
      /** A save Hum took but never answered, with Check again pressed. */
      async function pendingCheck() {
        const { server, outcomes, supplied } = guardedHum();
        const guest = await open(server);
        guest.note(NOTE);
        server.write({ note: "Staff" });
        guest.ask();
        await guest.settled();
        guest.choice("note").onChange();
        outcomes.push("commit-and-lose");
        await guest.press(words.saveForLater);
        server.hold = true;
        guest.tap("Check again");
        await guest.settled();
        assert.equal(server.waiting.length, 1);
        const before = server.reads;
        return {
          server,
          supplied,
          guest,
          /** Detail reads since Check again was pressed. */
          more: () => server.reads - before,
          /** Answers the oldest pending read. Later ones aren't held. */
          answer: async (got?: Answer, hold = false) => {
            server.hold = hold;
            const settle = server.waiting.shift();
            assert.ok(settle);
            settle(got);
            await guest.settled();
          },
        };
      }

      it("reads once for several reconnects, only after the pending read fails", async () => {
        const { guest, server, supplied, more, answer } = await pendingCheck();
        await connection(guest, false, true, false, true, false, true);
        assert.equal(more(), 0);
        await answer(DOWN);
        assert.equal(more(), 1);
        assert.equal(supplied.length, 1);
        assert.equal(server.stored?.note, NOTE);
        assert.equal(checkedResult(guest), words.savedForLater);
        assert.equal(warned(guest), false);
      });

      it("reads no more when the pending read succeeds", async () => {
        const { guest, supplied, more, answer } = await pendingCheck();
        await connection(guest, false, true, false, true);
        await answer();
        assert.equal(more(), 0);
        assert.equal(supplied.length, 1);
        assert.equal(checkedResult(guest), words.savedForLater);
        // The reconnect was used up: only a new one reads again.
        await guest.settled();
        assert.equal(more(), 0);
        await connection(guest, false, true);
        assert.equal(more(), 1);
        assert.equal(supplied.length, 1);
      });

      it("reads no more when another read finds the job complete first", async () => {
        const { guest, server, supplied, more, answer } = await pendingCheck();
        await connection(guest, false, true);
        server.hold = false;
        server.become("complete");
        guest.ask();
        await guest.settled();
        assert.ok(!guest.parts.includes("CloseOutEditor"));
        await answer(DOWN);
        assert.equal(more(), 1);
        assert.equal(supplied.length, 1);
        assert.ok(!guest.parts.includes("CloseOutEditor"));
      });

      for (const by of ["reconnect", "Check again"])
        it(`recovers by ${by} after the follow-up fails too`, async () => {
          const { guest, server, supplied, more, answer } =
            await pendingCheck();
          await connection(guest, false, true);
          server.fail.detail = DOWN;
          await answer(DOWN);
          // One follow-up for one reconnect, then it stops.
          assert.equal(more(), 1);
          assert.equal(warned(guest), true);
          assert.equal(guest.control("Check again").disabled, false);
          assert.equal(checkedResult(guest), undefined);
          if (by === "reconnect") await connection(guest, false, true);
          else await guest.press("Check again");
          assert.equal(more(), 2);
          assert.equal(supplied.length, 1);
          assert.equal(checkedResult(guest), words.savedForLater);
        });

      it("follows up again for a reconnect during the follow-up", async () => {
        const { guest, supplied, more, answer } = await pendingCheck();
        await connection(guest, false, true);
        await answer(DOWN, true);
        assert.equal(more(), 1);
        await connection(guest, false, true);
        assert.equal(more(), 1);
        await answer(DOWN);
        assert.equal(more(), 2);
        assert.equal(supplied.length, 1);
        assert.equal(checkedResult(guest), words.savedForLater);
      });

      for (const states of [[false], [false, true, false]])
        it(`sends nothing offline, then recovers on the next reconnect: ${states}`, async () => {
          const { guest, supplied, more, answer } = await pendingCheck();
          await connection(guest, ...states);
          await answer(DOWN);
          assert.equal(more(), 0);
          assert.equal(warned(guest), true);
          await connection(guest, true);
          assert.equal(more(), 1);
          assert.equal(supplied.length, 1);
          assert.equal(checkedResult(guest), words.savedForLater);
        });

      it("reads once when the failure and the reconnect render together", async () => {
        const { guest, server, supplied, more } = await pendingCheck();
        await connection(guest, false, true, false);
        server.hold = false;
        server.waiting.shift()?.(DOWN);
        // No render until both have landed.
        for (let i = 0; i < 4; i++) await land();
        await connection(guest, true);
        assert.equal(more(), 1);
        assert.equal(supplied.length, 1);
        assert.equal(checkedResult(guest), words.savedForLater);
      });

      for (const to of ["job", "guest"])
        it(`reads nothing for an editor left for another ${to}`, async () => {
          const { guest, server, supplied, more, answer } =
            await pendingCheck();
          await connection(guest, false, true);
          server.hold = false;
          server.blank();
          if (to === "job") guest.leave();
          else guest.signIn("g2");
          await guest.reopen(to === "job" ? OTHER : WO);
          assert.equal(more(), 1);
          guest.note("Other typing");
          await answer(DOWN);
          assert.equal(more(), 1);
          assert.equal(supplied.length, 1);
          assert.equal(guest.shows.note, "Other typing");
          assert.equal(checkedResult(guest), undefined);
        });

      for (const end of ["complete", "cancelled", "revoked"])
        it(`adds no read or result when the check finds the job ${end}`, async () => {
          const { guest, server, supplied, more, answer } =
            await pendingCheck();
          await connection(guest, false, true);
          if (end === "revoked") await answer(GONE);
          else {
            server.become(end);
            await answer(server.now());
          }
          assert.equal(more(), 0);
          assert.equal(supplied.length, 1);
          assert.ok(!guest.parts.includes("CloseOutEditor"));
          assert.equal(guest.parts.includes("Retry"), end === "revoked");
        });

      it("shows the job complete when only the follow-up finds it so", async () => {
        const { guest, server, supplied, more, answer } = await pendingCheck();
        await connection(guest, false, true);
        server.become("complete");
        await answer(DOWN);
        assert.equal(more(), 1);
        assert.equal(supplied.length, 1);
        assert.ok(guest.parts.includes("CloseOutSummary"));
      });

      for (const on of ["a field", "the page"])
        it(`keeps newer typing, and the focus on ${on}`, async () => {
          const { guest, server, supplied, more, answer } =
            await pendingCheck();
          const body = {};
          const field = { id: "note", matches: () => true };
          Object.assign(document, {
            body,
            activeElement: field,
            getElementById: (id: string) => ({
              focus: () => Object.assign(document, { activeElement: { id } }),
            }),
          });
          await connection(guest, false, true);
          guest.note("Check the gasket");
          await answer(DOWN, true);
          assert.equal(more(), 1);
          assert.equal(document.activeElement, field);
          assert.equal(guest.shows.note, "Check the gasket");
          // The guest pressed Check again, so the follow-up that answers it
          // owes them the focus. Focus they moved to a field stays there.
          const focused = on === "a field" ? field : body;
          Object.assign(document, { activeElement: focused });
          await answer();
          if (on === "a field") assert.equal(document.activeElement, field);
          else
            assert.equal(
              document.activeElement?.id,
              guest
                .rows()
                .find((e) => e.props.className === "co-recovery-result")?.props
                .id,
            );
          assert.equal(guest.shows.note, "Check the gasket");
          assert.equal(server.stored?.note, NOTE);
          assert.equal(supplied.length, 1);
          assert.match(checkedResult(guest) ?? "", /newer edits aren’t saved/);
        });

      it("keeps an edit to Hum's proposal typed while the first check was pending", async () => {
        const { server, supplied } = guardedHum();
        server.extra = independentProposal();
        let confirms = 0;
        Object.assign(server.works, {
          confirmCloseOut: async () => {
            confirms++;
            return DOWN;
          },
        });
        const guest = await open(server);
        guest.note(NOTE);
        server.write({ note: "Staff" });
        guest.ask();
        await guest.settled();
        guest.choice("note").onChange();
        guest.draft("ConfirmAll");
        await guest.settled();
        const sent = supplied.length;
        server.hold = true;
        guest.tap("Check again");
        await guest.settled();
        const reads = server.reads;
        await connection(guest, false, true);
        guest.proposal().onEdits({ cause: { key: "other", text: "Grit" } });
        server.hold = false;
        server.waiting.shift()?.(DOWN);
        await guest.settled();
        assert.equal(server.reads, reads + 1);
        assert.equal(supplied.length, sent);
        assert.equal(confirms, 1);
        assert.equal(
          checkedResult(guest),
          "Your note was saved. The proposal wasn’t confirmed.",
        );
        assert.deepEqual(guest.proposal().edits.cause, {
          key: "other",
          text: "Grit",
        });
      });
    });

    it("reports a dropped move when reconnect releases the editor before the check callback", async () => {
      const server = hum();
      const guest = await open(server);
      guest.note(NOTE);
      server.fail.move = DOWN;
      await complete(guest);
      server.hold = true;
      guest.tap("Check again");
      await guest.settled();
      server.hold = false;
      guest.ask();
      await guest.settled();
      assert.match(checkedResult(guest) ?? "", /still in progress/);
      guest.note("Later");
      server.waiting.shift()?.();
      await guest.settled();
      assert.equal(guest.shows.note, "Later");
      assert.equal(server.attempts.length, 1);
    });

    for (const status of ["complete", "cancelled"])
      for (const press of ["save", "complete", "proposal"]) {
        it(`announces staff status ${status} after an unanswered ${press}`, async () => {
          const { server, outcomes, supplied } = guardedHum();
          if (press === "proposal") server.extra = independentProposal();
          if (press === "complete")
            server.write({
              problem: leaking,
              cause: wear,
              remedy: replaced,
              parts_used: [],
            });
          const guest = await open(server);
          guest.note(NOTE);
          server.write({ note: "Staff" });
          guest.ask();
          await guest.settled();
          guest.choice("note").onChange();
          if (press === "proposal") {
            Object.assign(server.works, {
              confirmCloseOut: async () => {
                server.extra.closeout_draft.state = "confirmed";
                return DOWN;
              },
            });
            guest.draft("ConfirmAll");
            await guest.settled();
          } else {
            outcomes.push("commit-and-lose");
            await guest.press(
              press === "save" ? words.saveForLater : words.complete,
            );
          }
          server.become(status);
          await guest.press("Check again");
          assert.equal(supplied.length, 1);
          assert.ok(!guest.parts.includes("CloseOutEditor"));
          assert.ok(
            elements(guest.work()).some(
              (row) =>
                row.props.role === "status" &&
                String(row.props.children).toLowerCase().includes(status),
            ),
          );
        });
      }
    for (const moved of [false, true]) {
      it(`restores lost focus after a failed check, moved focus=${moved}`, async () => {
        const { server, outcomes, supplied } = guardedHum();
        const guest = await open(server);
        guest.note(NOTE);
        server.write({ note: "Staff" });
        guest.ask();
        await guest.settled();
        guest.choice("note").onChange();
        outcomes.push("commit-and-lose");
        await guest.press(words.saveForLater);
        const summary = guest
          .rows()
          .find((e) => e.props.className === "co-choice-summary");
        assert.ok(summary);
        const body = {},
          elsewhere = { id: "note" };
        Object.assign(document, {
          body,
          activeElement: guest.control("Check again"),
          getElementById: (id: string) => ({
            focus: (options?: FocusOptions) =>
              Object.assign(document, { activeElement: { id, ...options } }),
          }),
        });
        server.hold = true;
        guest.tap("Check again");
        await guest.settled();
        assert.equal(guest.control("Check again").disabled, true);
        assert.equal(server.waiting.length, 1);
        // Disabling the button blurs it. The guest may then focus another field.
        Object.assign(document, { activeElement: moved ? elsewhere : body });
        server.hold = false;
        server.waiting.shift()?.(DOWN);
        await guest.settled();
        assert.equal(guest.control("Check again").disabled, false);
        assert.equal(guest.control(words.complete).disabled, true);
        assert.equal(guest.control(words.saveForLater).disabled, true);
        assert.equal(supplied.length, 1);
        if (moved) assert.equal(document.activeElement, elsewhere);
        else {
          assert.equal(document.activeElement?.id, summary.props.id);
          assert.ok(document.activeElement);
          assert.equal(
            Reflect.get(document.activeElement, "preventScroll"),
            true,
          );
          assert.equal(summary.props.tabIndex, -1);
          assert.equal(summary.type, "div");
        }
      });
    }
    // A model of the page: a comparison above the actions that closes with the
    // check, and a scroll position the page's end can cut. It proves the
    // correction, not the layout: only a browser shows where a tap lands.
    for (const press of [words.saveForLater, words.complete])
      for (const [place, rest, fromEnd, reconnect] of [
        ["at the end of the page", 1600, 0],
        ["65px from the end", 1600, 65],
        ["far from the end", 1600, 500],
        ["off screen on reconnect", 1600, 1500, true],
        ["visible on reconnect", 1600, 0, true],
        ["on a page too short to scroll back", 300, 65],
      ] as const)
        it(`keeps the actions in place when a check after ${press} closes the comparison, ${place}`, async () => {
          const { server, outcomes, supplied } = guardedHum();
          server.write({
            problem: leaking,
            cause: wear,
            remedy: replaced,
            parts_used: [],
          });
          const view = 460;
          const below = 150;
          const space = { minHeight: "" };
          const page = {
            compared: false,
            at: 0,
            get region() {
              const made = Number.parseFloat(space.minHeight) || 0;
              return Math.max(made, this.compared ? 187 : 0);
            },
          };
          const region = {
            style: space,
            dataset: {},
            get offsetHeight() {
              return page.region;
            },
          };
          const above = () => rest + (page.compared ? 287 : 0);
          const furthest = () =>
            Math.max(0, above() + page.region + below - view);
          const scroll = new EventTarget();
          const pane = {
            addEventListener: scroll.addEventListener.bind(scroll),
            removeEventListener: scroll.removeEventListener.bind(scroll),
            clientHeight: view,
            getBoundingClientRect: () => ({ top: 0 }),
            get scrollHeight() {
              return above() + page.region + below;
            },
            get scrollTop() {
              page.at = Math.min(page.at, furthest());
              return page.at;
            },
            set scrollTop(to: number) {
              page.at = Math.max(0, Math.min(to, furthest()));
            },
          };
          const actions = () => above() + page.region - pane.scrollTop;
          let place: { at: InstanceType<typeof HoldPlace>; was: Props } | null =
            null;
          const button = {
            parentElement: {
              parentElement: pane,
              querySelectorAll: () => [button],
              getBoundingClientRect: () => button.getBoundingClientRect(),
            },
            focus: () => {},
            getBoundingClientRect: (): object => ({
              top: actions(),
              bottom: actions() + 44,
            }),
          } as Props;
          const guest = await open(server, (element) => {
            if (element.props.className === "co-check-region") {
              // As React calls it: before this change to the page, and after.
              const next = elements(element).find(
                (e) => nameOf(e) === "HoldPlace",
              )?.props as InstanceType<typeof HoldPlace>["props"];
              const was = place?.was as typeof next;
              const at = place?.at ?? new HoldPlace(next);
              (at as { props: unknown }).props = next;
              const top = was ? at.getSnapshotBeforeUpdate(was) : null;
              place = { at, was: next };
              const inside = elements(element).map((e) => e.props.className);
              page.compared = inside.includes("co-choice-summary");
              next.region.current = region as unknown as HTMLElement;
              if (was) at.componentDidUpdate(was, null, top);
              return region;
            }
            return button;
          });
          Object.assign(globalThis, {
            getComputedStyle: () => ({ overflowY: "auto" }),
          });
          Object.assign(document, {
            body: {},
            activeElement: null,
            getElementById: (id: string) =>
              id.endsWith("-complete")
                ? button
                : {
                    focus: () => {},
                    parentElement: pane,
                    getBoundingClientRect: () => ({ top: -900, bottom: -856 }),
                  },
          });
          try {
            guest.note(NOTE);
            server.write({ note: "Staff" });
            guest.ask();
            await guest.settled();
            guest.choice("note").onChange();
            outcomes.push("commit-and-lose");
            await guest.press(press);
            guest.rows();
            assert.equal(page.compared, true);
            pane.scrollTop = furthest() - fromEnd;
            const before = actions();
            const sent = supplied.length;
            const scrollBefore = pane.scrollTop;
            const focusBefore = document.activeElement;
            if (reconnect) {
              for (const value of [false, true]) {
                Object.defineProperty(navigator, "onLine", {
                  value,
                  configurable: true,
                });
                guest.renderShell();
                await guest.settled();
              }
              assert.equal(document.activeElement, focusBefore);
            } else await guest.press("Check again");
            guest.rows();
            // The inline live region is the only recovery feedback.
            guest.renderShell();
            await guest.settled();
            assert.ok(checkedResult(guest));
            assert.equal(page.compared, false);
            // Off screen where it was, so it goes against the actions, if
            // those are on screen.
            const result = guest
              .rows()
              .find((e) => e.props.className === "co-recovery-result");
            assert.equal(
              result?.props["data-near"],
              before < view ? true : undefined,
            );
            if (before < view) assert.equal(actions(), before);
            else {
              assert.equal(pane.scrollTop, scrollBefore);
              assert.ok(actions() >= view, "no action under a second tap");
            }
            assert.equal(supplied.length, sent);
            // A later press on Complete still works at once.
            assert.equal(guest.control(words.complete).disabled, false);
          } finally {
            Reflect.deleteProperty(globalThis, "getComputedStyle");
          }
        });
    for (const path of ["save", "complete", "confirm"] as const)
      for (const retry of ["overlapping", "after the failure"])
        for (const where of ["the page", "a field"])
          it(`gives a manual check's ${retry} reconnect its focus: ${path}, focus on ${where}`, async () => {
            const { server, outcomes } = guardedHum();
            server.write({
              problem: leaking,
              cause: wear,
              remedy: replaced,
              parts_used: [],
            });
            if (path === "confirm") {
              server.extra = independentProposal();
              server.works.confirmCloseOut = async () => {
                server.extra.closeout_draft.state = "confirmed";
                server.write({ confirmed_at: "2026-12-30T09:05:00.000Z" });
                return DOWN;
              };
            }
            const guest = await open(server);
            guest.note(NOTE);
            server.write({ note: "Staff" });
            guest.ask();
            await guest.settled();
            guest.choice("note").onChange();
            if (path !== "confirm") outcomes.push("commit-and-lose");
            if (path === "confirm") {
              guest.draft("ConfirmAll");
              await guest.settled();
            } else
              await guest.press(
                path === "save" ? words.saveForLater : words.complete,
              );
            const body = {};
            const field = { id: "elsewhere", matches: () => true };
            const connect = async (value: boolean) => {
              Object.defineProperty(navigator, "onLine", {
                value,
                configurable: true,
              });
              guest.renderShell();
              await guest.settled();
            };
            Object.assign(document, {
              body,
              activeElement: body,
              getElementById: (id: string) => ({
                focus: () => Object.assign(document, { activeElement: { id } }),
              }),
            });
            server.hold = true;
            guest.tap("Check again");
            await guest.settled();
            await connect(false);
            if (retry === "overlapping") await connect(true);
            server.waiting.shift()?.(DOWN);
            await guest.settled();
            if (retry === "after the failure") await connect(true);
            // The warning leaves the page, and its focus with it.
            Object.assign(document, {
              activeElement: where === "a field" ? field : body,
            });
            server.hold = false;
            server.waiting.shift()?.();
            await guest.settled();
            assert.ok(checkedResult(guest));
            const id = guest
              .rows()
              .find((e) => e.props.className === "co-recovery-result")
              ?.props.id;
            assert.equal(
              document.activeElement?.id,
              where === "a field" ? field.id : id,
            );
          });

    // A model of one long page with Hum's proposal far above the actions. Each
    // step is one change to the page, as React reports it to HoldPlace.
    describe("holds what the guest can see", () => {
      const VIEW = { top: 50, height: 700 };
      function page(start: {
        check: number | null;
        action: number;
        scroll: number;
        length?: number;
        atProposal?: boolean;
      }) {
        const at = { ...start, length: start.length ?? 9000 };
        const style = { minHeight: "" };
        const reserved = () => Number.parseFloat(style.minHeight) || 0;
        const pane = new (class extends EventTarget {
          clientHeight = VIEW.height;
          get scrollHeight() {
            return (
              at.length +
              reserved() +
              (Number.parseFloat(row.style.paddingBottom) || 0)
            );
          }
          get scrollTop() {
            return at.scroll;
          }
          set scrollTop(to: number) {
            const end = Math.max(0, this.scrollHeight - this.clientHeight);
            at.scroll = Math.max(0, Math.min(to, end));
          }
          getBoundingClientRect = () => ({ top: VIEW.top });
        })();
        const box = (y: () => number) => ({
          parentElement: pane as unknown,
          getBoundingClientRect: () => ({
            top: VIEW.top + y() - at.scroll,
            bottom: VIEW.top + y() - at.scroll + 44,
          }),
        });
        const row = { parentElement: pane, style: { paddingBottom: "" } };
        const button = {
          ...box(() => at.action + reserved()),
          parentElement: row,
        };
        const spot = Object.assign(
          new EventTarget(),
          box(() => at.check ?? 0),
          {
            scrollIntoView: () => {
              pane.scrollTop = at.check ?? 0;
            },
          },
        );
        const region = {
          style,
          dataset: {},
          get offsetHeight() {
            return reserved();
          },
        };
        let props = {
          holding: true,
          edits: 0,
          action: { current: button },
          region: { current: region },
          check: "check",
          result: "result",
          atProposal: start.atProposal ?? false,
          shown: false,
        } as unknown as InstanceType<typeof HoldPlace>["props"];
        const hold = new HoldPlace(props);
        const top = (e: typeof spot) => e.getBoundingClientRect().top;
        Object.assign(globalThis, {
          getComputedStyle: () => ({ overflowY: "auto" }),
        });
        Object.assign(document, {
          getElementById: () => (at.check === null ? null : spot),
        });
        return {
          at,
          reserved,
          hold,
          pane,
          result: spot as unknown as HTMLElement,
          row,
          scrollTo: (y: number) => {
            pane.scrollTop = y;
          },
          action: () => top(button as unknown as typeof spot),
          check: () => top(spot),
          step(change: () => void, next: Partial<typeof props> = {}) {
            const last = props;
            props = { ...last, ...next };
            (hold as { props: unknown }).props = props;
            const was = hold.getSnapshotBeforeUpdate(last);
            change();
            hold.componentDidUpdate(last, null, was);
          },
        };
      }
      let real: Document | undefined;
      beforeEach(() => {
        real = globalThis.document;
        const scrollingElement = { clientHeight: 750, scrollHeight: 750 };
        Object.assign(globalThis, { document: { scrollingElement } });
      });
      afterEach(() => {
        if (real) Object.assign(globalThis, { document: real });
        else Reflect.deleteProperty(globalThis, "document");
        Reflect.deleteProperty(globalThis, "getComputedStyle");
      });
      const grow = (p: ReturnType<typeof page>, by: number) => () => {
        p.at.action += by;
        p.at.length += by;
        if (p.at.check !== null) p.at.check += by;
      };

      for (const atProposal of [false, true])
        for (const [what, by] of [
          ["the offline note leaves", -95],
          ["the offline note comes", 95],
          ["the lists load again", 8],
        ] as const)
          it(`keeps the actions when ${what}, the check ${atProposal ? "in the proposal" : "above them"}`, () => {
            const p = page({
              check: 900,
              action: 2000,
              scroll: 1500,
              atProposal,
            });
            const before = p.action();
            p.step(grow(p, by));
            assert.equal(p.action(), before);
          });

      it("keeps the actions through both changes of a proposal's result, Check again off screen", () => {
        const p = page({
          check: 900,
          action: 2000,
          scroll: 1500,
          atProposal: true,
        });
        const before = p.action();
        p.step(() => {
          grow(p, -508)();
          p.at.check = null;
        });
        assert.equal(p.action(), before);
        p.step(
          () => {
            grow(p, 64)();
            p.at.check = 900;
          },
          { shown: true, atProposal: false },
        );
        assert.equal(p.action(), before);
      });

      it("lets the actions win when Check again is on screen too", () => {
        const p = page({
          check: 1600,
          action: 2000,
          scroll: 1500,
          atProposal: true,
        });
        const before = p.action();
        p.step(grow(p, -257));
        assert.equal(p.action(), before);
      });

      it("puts a proposal's result where Check again was, the actions off screen", () => {
        const p = page({
          check: 1300,
          action: 3000,
          scroll: 1000,
          atProposal: true,
        });
        const before = p.check();
        p.step(() => {
          grow(p, -207)();
          p.at.check = null;
        });
        p.step(
          () => {
            p.at.check = 1120;
          },
          { shown: true, atProposal: false },
        );
        assert.equal(p.check(), before);
      });

      it("leaves the page alone when neither was on screen", () => {
        const p = page({
          check: 300,
          action: 3000,
          scroll: 1000,
          atProposal: true,
        });
        p.step(grow(p, -207));
        assert.equal(p.at.scroll, 1000);
        assert.equal(p.row.style.paddingBottom, "");
        assert.equal(p.reserved(), 0);
      });

      for (const reached of [true, false])
        it(`keeps the reading position and Save for later out of a second tap on reconnect, reached=${reached}`, () => {
          const p = page({
            check: 2127,
            action: 2200,
            scroll: 1280,
            length: 2357,
          });
          const bottom = VIEW.top + VIEW.height;
          assert.equal(p.action(), bottom + 220);
          assert.ok(p.check() > bottom);
          const reading = p.at.scroll;
          p.step(() => {
            // A committed save closes the comparison before its result mounts.
            if (reached) {
              grow(p, -489)();
              p.at.length -= 52;
              p.scrollTo(reading); // The browser clamps at the new end.
            }
            p.at.check = null;
          });
          assert.equal(p.at.scroll, reading);
          assert.ok(p.action() >= bottom);
          p.step(() => {}, { shown: true });
          assert.equal(p.at.scroll, reading);
          assert.ok(p.action() >= bottom);
          if (!reached) assert.equal(p.reserved(), 0);
          // Scrolling down deliberately still brings Save into reach.
          p.scrollTo(p.pane.scrollHeight);
          const afterScroll = p.action();
          assert.ok(afterScroll < bottom);
          p.step(() => {}, { holding: false });
          assert.equal(p.action(), afterScroll);
        });

      it("adds to the space it already made at the page's end", () => {
        const p = page({
          check: null,
          action: 2000,
          scroll: 1500,
          length: 2200,
        });
        const before = p.action();
        // The end stops a scroll up by the height the page gained below it.
        p.step(() => {
          p.at.action -= 100;
          p.at.length -= 100;
          p.at.scroll = Math.min(p.at.scroll, p.at.length - VIEW.height);
        });
        assert.equal(p.action(), before);
        p.step(() => {
          p.at.action += 52;
        });
        assert.equal(p.action(), before);
        assert.equal(p.row.style.paddingBottom, "52px");
        p.step(() => {
          p.at.action += 64;
        });
        assert.equal(p.action(), before);
        assert.equal(p.row.style.paddingBottom, "116px");
      });

      it("makes the space the page's start lacks, and takes it back first", () => {
        const p = page({ check: null, action: 500, scroll: 30 });
        const before = p.action();
        p.step(grow(p, -100));
        assert.equal(p.action(), before);
        assert.equal(p.reserved(), 70);
        p.step(grow(p, 100));
        assert.equal(p.action(), before);
        assert.equal(p.reserved(), 0);
      });

      it("keeps the guest's scroll made before the result shows", () => {
        const p = page({
          check: 1300,
          action: 3000,
          scroll: 1000,
          atProposal: true,
        });
        p.step(() => {
          grow(p, -207)();
          p.at.check = null;
        });
        p.scrollTo(1600);
        p.step(
          () => {
            p.at.check = 1120;
          },
          { shown: true, atProposal: false },
        );
        assert.equal(p.at.scroll, 1600);
      });

      it("keeps the guest's scroll made after the page made space", () => {
        const p = page({ check: null, action: 500, scroll: 30 });
        p.step(grow(p, -100));
        p.scrollTo(240);
        p.step(() => {});
        assert.equal(p.at.scroll, 240);
      });

      for (const where of ["end", "start"])
        it(`makes no more space each time the connection goes, the guest at the ${where}`, () => {
          // The notes above and below the actions come and go together.
          const p = page({ check: null, action: 500, scroll: 0, length: 1000 });
          const spaces: number[] = [];
          for (let i = 0; i < 6; i++)
            for (const by of [95, -95]) {
              p.scrollTo(where === "end" ? 1e6 : 0);
              const before = p.action();
              p.step(() => {
                p.at.action += by;
                p.at.length += 2 * by;
                p.scrollTo(p.at.scroll);
              });
              assert.equal(p.action(), before);
              spaces.push(
                p.reserved() +
                  (Number.parseFloat(p.row.style.paddingBottom) || 0),
              );
            }
          assert.ok(Math.max(...spaces) <= 190, spaces.join());
        });

      it("keeps the actions when the page was too short to scroll until then", () => {
        const p = page({ check: null, action: 300, scroll: 0, length: 600 });
        const before = p.action();
        p.step(grow(p, 95));
        assert.equal(p.action(), before);
        p.step(grow(p, -95));
        assert.equal(p.action(), before);
      });

      it("lets the guest's own edit move the page, and no later change", () => {
        const p = page({ check: null, action: 2000, scroll: 1500 });
        p.step(grow(p, 60), { edits: 1 });
        assert.equal(p.at.scroll, 1500);
        const before = p.action();
        p.step(grow(p, 60));
        assert.equal(p.action(), before);
      });

      it("keeps visible actions through connection changes after the pause ends", () => {
        const p = page({ check: 1700, action: 1800, scroll: 1500 });
        p.step(() => {}, { holding: false, shown: true });
        const before = p.action();
        for (const by of [72, -25, -47]) {
          p.step(grow(p, by));
          assert.equal(p.action(), before);
        }
        p.scrollTo(0);
        p.step(grow(p, 72));
        assert.equal(p.at.scroll, 0);
      });

      it("holds nothing once the check is over", () => {
        const p = page({ check: null, action: 2000, scroll: 1500 });
        p.step(() => {}, { holding: false });
        p.step(grow(p, 60));
        assert.equal(p.at.scroll, 1500);
      });

      it("keeps a message under the finger that pressed for it", () => {
        page({ check: null, action: 500, scroll: 0 });
        const view = { top: 58, height: 463 };
        for (const height of [106, 300, 600])
          for (let top = view.top; top < view.top + view.height; top += 7) {
            const pane = {
              clientHeight: view.height,
              scrollHeight: 9000,
              scrollTop: 1000,
              getBoundingClientRect: () => ({ top: view.top }),
            };
            const at = () => top - (pane.scrollTop - 1000);
            reveal({
              parentElement: pane,
              getBoundingClientRect: () => ({
                top: at(),
                bottom: at() + height,
              }),
            } as unknown as Element);
            // The button was where the message is now, and all on screen.
            const spot = Math.min(top + 22, view.top + view.height - 5);
            assert.ok(
              spot >= at() && spot <= at() + height,
              `${height} ${top}`,
            );
            assert.ok(at() + height <= view.top + view.height || height > 400);
          }
      });

      it("holds the visible actions when the viewport grows at the page end", () => {
        const p = page({
          check: 1690,
          action: 1800,
          scroll: 1300,
          length: 1900,
        });
        p.pane.clientHeight = 600;
        p.step(() => {}, { shown: true, holding: false });
        const before = p.action();
        p.step(() => {
          p.pane.clientHeight = VIEW.height;
          // The browser clamps the scroll when the viewport grows.
          p.scrollTo(p.at.scroll);
        });
        assert.equal(p.action(), before);
        assert.equal(p.row.style.paddingBottom, "100px");
      });

      it("puts a result with no room to show on the side of the actions that has it", () => {
        page({ check: null, action: 500, scroll: 0 });
        const box = (top: number, height: number) => ({
          getBoundingClientRect: () => ({ top, bottom: top + height, height }),
        });
        const where = (
          result: [number, number],
          tops: number[],
          view = 463,
        ) => {
          const pane = {
            ...box(0, view),
            clientHeight: view,
            scrollHeight: 9000,
          };
          const row = {
            parentElement: pane,
            querySelectorAll: () => tops.map((top) => box(top, 44)),
          };
          return roomFor(
            { parentElement: pane, ...box(...result) } as unknown as Element,
            { parentElement: row } as unknown as Element,
          );
        };
        // Firefox at 320px with text at 200%: 186px, and 112px above.
        assert.equal(where([-90, 186], [112, 162, 212]), "below");
        // Dismiss's result, in a proposal far above the actions.
        assert.equal(where([-766, 66], [191, 191, 241]), "above");
        assert.equal(where([10, 66], [112, 162, 212]), null);
        assert.equal(where([-766, 66], [900, 900, 950]), null);
        // Neither side fits: the side that shows more.
        assert.equal(where([-90, 300], [170, 220, 270]), "above");
      });

      function follow(p: ReturnType<typeof page>) {
        Object.assign(document, { activeElement: p.result });
        let resize = () => {};
        Object.assign(globalThis, {
          ResizeObserver: class {
            constructor(run: () => void) {
              resize = run;
            }
            observe() {}
            disconnect() {
              resize = () => {};
            }
          },
        });
        try {
          p.hold.follow(p.result);
          return () => resize();
        } finally {
          Reflect.deleteProperty(globalThis, "ResizeObserver");
        }
      }

      it("keeps the focused result after Hum holds actions during reconnect and earlier content loads", () => {
        const p = page({ check: 1750, action: 1910, scroll: 1500 });
        p.step(() => {}, { shown: true, holding: false });
        const resize = follow(p);
        const before = p.action();
        for (const change of [251, -243]) {
          p.step(grow(p, change));
          resize();
          assert.equal(p.action(), before);
        }
        grow(p, 750)();
        resize();
        assert.ok(
          p.check() >= VIEW.top && p.check() + 44 <= VIEW.top + VIEW.height,
        );
      });

      for (const input of ["wheel", "touchmove", "pointerdown", "PageUp"])
        it(`respects ${input} before the first scroll event even with result focus`, () => {
          const p = page({ check: 1750, action: 1910, scroll: 1500 });
          const resize = follow(p);
          p.pane.dispatchEvent(
            input === "PageUp"
              ? Object.assign(new Event("keydown"), { key: input })
              : new Event(input),
          );
          p.scrollTo(0);
          grow(p, 750)();
          resize();
          assert.equal(document.activeElement, p.result);
          assert.equal(p.at.scroll, 0);
        });

      it("moves no action on screen to reveal a result", () => {
        const p = page({ check: 900, action: 2000, scroll: 1500 });
        const resize = follow(p);
        assert.equal(p.at.scroll, 1500);
        resize();
        p.at.action = 4000;
        resize();
        assert.equal(p.at.scroll, 900);
      });
    });

    it("takes no focus for a reconnect check nobody pressed, and keeps its result through typing", async () => {
      const { server, outcomes, supplied } = guardedHum();
      const guest = await open(server);
      guest.note(NOTE);
      server.write({ note: "Staff" });
      guest.ask();
      await guest.settled();
      guest.choice("note").onChange();
      outcomes.push("commit-and-lose");
      await guest.press(words.saveForLater);
      const body = {};
      Object.assign(document, { body, activeElement: body });
      for (const value of [false, true]) {
        Object.defineProperty(navigator, "onLine", {
          value,
          configurable: true,
        });
        guest.renderShell();
        await guest.settled();
      }
      assert.equal(checkedResult(guest), words.savedForLater);
      assert.equal(document.activeElement, body);
      guest.note(`${NOTE}.`);
      guest.note(`${NOTE}..`);
      assert.equal(checkedResult(guest), words.savedForLater);
      assert.equal(supplied.length, 1);
      // The next action clears it.
      await guest.press(words.saveForLater);
      assert.ok(
        !guest.rows().some((e) => e.props.children === words.savedForLater),
      );
    });

    for (const typed of [false, true])
      it(`says newer edits aren't saved only for the guest's own: typed=${typed}`, async () => {
        const { server, outcomes } = guardedHum();
        const guest = await open(server);
        guest.note(NOTE);
        server.write({ note: "Staff" });
        guest.ask();
        await guest.settled();
        guest.choice("note").onChange();
        outcomes.push("commit-and-lose");
        await guest.press(words.saveForLater);
        server.write({ note: "Staff rewrote it", cause: wear });
        if (typed) guest.note("Check the gasket");
        await guest.press("Check again");
        const says = checkedResult(guest) ?? "";
        assert.match(says, /saved answers differ/);
        assert.equal(/newer edits aren’t saved/.test(says), typed);
        // Their answer is still offered beside the saved one.
        assert.equal(guest.shows.note, typed ? "Check the gasket" : NOTE);
        assert.equal(guest.choice("note").checked, false);
      });

    for (const compared of [false, true])
      it(`keeps the final move's result when staff changed an answer, comparison first: ${compared}`, async () => {
        const { server } = guardedHum();
        server.write({
          problem: leaking,
          cause: wear,
          remedy: replaced,
          parts_used: [],
        });
        const guest = await open(server);
        guest.note(NOTE);
        if (compared) {
          server.write({ note: "Staff" });
          guest.ask();
          await guest.settled();
          guest.choice("note").onChange();
        }
        server.fail.move = DOWN;
        await guest.press(words.complete);
        server.write({ note: "Staff changed this" });
        await guest.press("Check again");
        assert.match(checkedResult(guest) ?? "", /still in progress/);
        assert.equal(guest.shows.note, "Staff changed this");
        server.write({ cause: leaking });
        guest.ask();
        await guest.settled();
        assert.match(checkedResult(guest) ?? "", /still in progress/);
      });

    it("doesn't tell a screen reader that an answer is unavailable while only its choice is", async () => {
      const { server, outcomes } = guardedHum();
      const guest = await open(server);
      guest.note(NOTE);
      server.write({ note: "Staff" });
      guest.ask();
      await guest.settled();
      guest.choice("note").onChange();
      outcomes.push("commit-and-lose");
      await guest.press(words.saveForLater);
      const group = guest
        .rows()
        .find((e) => String(e.props.id).endsWith("-choice-note"));
      assert.equal(group?.props.isDisabled, true);
      // The note sits in the group, and aria-disabled covers all it holds.
      const drawn = group?.props.render({
        role: "radiogroup",
        "aria-disabled": true,
        children: null,
      });
      assert.equal(drawn.props["aria-disabled"], undefined);
      guest.note("Check the gasket");
      assert.equal(guest.shows.note, "Check the gasket");
    });

    it("still says a follow-up edit Hum can't save is unsaved after a lost save", async () => {
      const { server, outcomes } = guardedHum();
      server.extra = independentProposal();
      server.extra.closeout_draft.proposal.follow_up = {
        title: "Inspect guard",
      };
      server.works.confirmCloseOut = async () => {
        server.extra.closeout_draft.state = "confirmed";
        server.write({ confirmed_at: "2026-12-30T09:05:00.000Z" });
        return DOWN;
      };
      const guest = await open(server);
      guest.note(NOTE);
      server.write({ note: "Staff" });
      guest.ask();
      await guest.settled();
      guest.choice("note").onChange();
      guest.draft("ConfirmAll");
      await guest.settled();
      guest.proposal().onEdits({
        ...guest.proposal().edits,
        follow_up: { title: "Check guard fit." },
      });
      await guest.press("Check again");
      assert.match(String(guest.alert()), /Check guard fit/);
      guest.note("Check the gasket");
      server.write({ note: "Staff again" });
      guest.ask();
      await guest.settled();
      guest.choice("note").onChange();
      outcomes.push("commit-and-lose");
      await guest.press(words.saveForLater);
      await guest.press("Check again");
      assert.match(checkedResult(guest) ?? "", /newer edits aren’t saved/);
    });
    describe("the 500 ms after a result", () => {
      const ACTIONS = [words.complete, words.cancel];
      /** What the page's two guarded buttons say at each render. */
      type Seen = { held: boolean[]; off: boolean[]; result: boolean };
      async function lost(
        path: "save" | "complete" | "move",
        renders: Seen[] = [],
      ) {
        const { server, outcomes, supplied } = guardedHum();
        server.write({
          problem: leaking,
          cause: wear,
          remedy: replaced,
          parts_used: [],
        });
        let moves = 0;
        const move = server.works.move;
        server.works.move = async () => {
          moves++;
          return move();
        };
        const guest = await open(server, (element, drawn, discarded) => {
          if (!discarded && element.props.className === "co-check-region") {
            const all = elements(drawn);
            const buttons = ACTIONS.map((name) =>
              all.find(
                (e) =>
                  e.type === "button" &&
                  [e.props.children].flat().includes(name),
              ),
            );
            if (buttons.every(Boolean))
              renders.push({
                held: buttons.map((b) => b?.props["aria-disabled"] === true),
                off: buttons.map((b) => !!b?.props.disabled),
                result: !!all.find(
                  (e) => e.props.className === "co-recovery-result",
                )?.props.children,
              });
          }
          return null;
        });
        guest.note(NOTE);
        if (path === "move") server.fail.move = DOWN;
        const lose = async () => {
          server.write({ note: "Staff" });
          guest.ask();
          await guest.settled();
          guest.choice("note").onChange();
          outcomes.push("commit-and-lose");
          await guest.press(
            path === "complete" ? words.complete : words.saveForLater,
          );
        };
        if (path === "move") await guest.press(words.complete);
        else await lose();
        const held = () =>
          ACTIONS.map((name) => guest.control(name)["aria-disabled"] === true);
        return { guest, server, supplied, held, lose, moves: () => moves };
      }
      const connect = async (
        guest: Awaited<ReturnType<typeof open>>,
        ...states: boolean[]
      ) => {
        for (const value of states) {
          Object.defineProperty(navigator, "onLine", {
            value,
            configurable: true,
          });
          guest.renderShell();
          await guest.settled();
        }
      };
      const both = [true, true];
      const neither = [false, false];

      for (const path of ["save", "complete", "move"] as const)
        for (const by of ["Check again", "a reconnect"])
          it(`holds Complete and Cancel after ${path} by ${by}, then lets a new press through`, async (t) => {
            const renders: Seen[] = [];
            const { guest, supplied, held, moves } = await lost(path, renders);
            t.mock.timers.enable({ apis: ["setTimeout"] });
            renders.length = 0;
            if (by === "Check again") await guest.press("Check again");
            else await connect(guest, false, true);
            assert.ok(checkedResult(guest));
            // Every render that shows the result, and the one that ends the
            // check, already holds both.
            const first = renders.findIndex((r) => r.result);
            assert.ok(first >= 0);
            for (const r of renders.slice(first))
              assert.deepEqual(r.held, both);
            assert.ok(
              renders.slice(0, first).every((r) => r.off[0] || r.held[0]),
              "Complete is off or held until the result shows",
            );
            // The focus stays: neither is a natively disabled button.
            for (const name of ACTIONS)
              assert.equal(guest.control(name).disabled, false);
            assert.match(
              guest.control(words.complete).className,
              /hum-btn--secondary is-locked/,
            );
            const save = guest.control(words.saveForLater);
            assert.equal(save.disabled, false);
            assert.equal(save["aria-disabled"], undefined);
            const sent = { patches: supplied.length, moves: moves() };
            t.mock.timers.tick(499);
            await guest.settled();
            assert.deepEqual(held(), both);
            await guest.press(words.complete);
            await guest.press(words.cancel);
            assert.ok(guest.parts.includes("CloseOutEditor"));
            const says = checkedResult(guest);
            t.mock.timers.tick(1);
            await guest.settled();
            assert.deepEqual(held(), neither);
            // Nothing was kept for later, and the result stays.
            assert.deepEqual(
              { patches: supplied.length, moves: moves() },
              sent,
            );
            assert.ok(guest.parts.includes("CloseOutEditor"));
            assert.equal(checkedResult(guest), says);
            await guest.press(words.complete);
            assert.equal(moves(), sent.moves + 1);
          });

      it("lets Cancel through on the first press after the pause", async (t) => {
        const { guest } = await lost("save");
        t.mock.timers.enable({ apis: ["setTimeout"] });
        await guest.press("Check again");
        await guest.press(words.cancel);
        assert.ok(guest.parts.includes("CloseOutEditor"));
        t.mock.timers.tick(500);
        await guest.settled();
        assert.ok(checkedResult(guest));
        // Cancel leaves this editor, and its result goes with it.
        await guest.press(words.cancel);
        assert.equal(checkedResult(guest), undefined);
      });

      it("keeps the other reasons a button is off, and isn't cut short by them", async (t) => {
        const { guest, held } = await lost("save");
        t.mock.timers.enable({ apis: ["setTimeout"] });
        await guest.press("Check again");
        t.mock.timers.tick(200);
        await connect(guest, false);
        assert.equal(guest.control(words.complete).disabled, true);
        t.mock.timers.tick(200);
        await connect(guest, true);
        assert.deepEqual(held(), both);
        t.mock.timers.tick(99);
        await guest.settled();
        assert.deepEqual(held(), both);
        await connect(guest, false);
        t.mock.timers.tick(1);
        await guest.settled();
        assert.deepEqual(held(), neither);
        assert.equal(guest.control(words.complete).disabled, true);
        await connect(guest, true);
      });

      it("starts again for the next result, even with the same words", async (t) => {
        const { guest, held, lose } = await lost("save");
        t.mock.timers.enable({ apis: ["setTimeout"] });
        await guest.press("Check again");
        const first = checkedResult(guest);
        t.mock.timers.tick(300);
        await guest.settled();
        guest.note("Later inspection");
        await lose();
        await guest.press("Check again");
        assert.equal(checkedResult(guest), first);
        t.mock.timers.tick(499);
        await guest.settled();
        assert.deepEqual(held(), both);
        t.mock.timers.tick(1);
        await guest.settled();
        assert.deepEqual(held(), neither);
      });

      it("keeps typing and Save for later open, and ends with the job", async (t) => {
        const { guest, supplied, held } = await lost("save");
        t.mock.timers.enable({ apis: ["setTimeout"] });
        await guest.press("Check again");
        guest.note("Check the gasket");
        t.mock.timers.tick(500);
        await guest.settled();
        assert.equal(guest.shows.note, "Check the gasket");
        assert.ok(checkedResult(guest));
        const sent = supplied.length;
        await guest.press(words.saveForLater);
        assert.equal(supplied.length, sent + 1);
        guest.leave();
        await guest.reopen();
        assert.deepEqual(held(), neither);
      });

      it("stops its clock when the guest leaves the job", async (t) => {
        const { guest, held } = await lost("save");
        t.mock.timers.enable({ apis: ["setTimeout"] });
        await guest.press("Check again");
        t.mock.timers.tick(100);
        guest.leave();
        await guest.reopen();
        assert.deepEqual(held(), neither);
        t.mock.timers.tick(1000);
        await guest.settled();
        assert.deepEqual(held(), neither);
      });

      for (const path of ["save", "complete", "move"] as const)
        it(`doesn't hold them after a failed check of ${path}, which leaves every write locked`, async (t) => {
          const { guest, server, supplied, held, moves } = await lost(path);
          t.mock.timers.enable({ apis: ["setTimeout"] });
          const sent = { patches: supplied.length, moves: moves() };
          server.fail.detail = DOWN;
          await guest.press("Check again");
          assert.equal(guest.control("Check again").disabled, false);
          assert.deepEqual(held(), neither);
          assert.equal(guest.control(words.complete).disabled, true);
          assert.equal(guest.control(words.saveForLater).disabled, true);
          await guest.press(words.complete);
          await guest.press(words.saveForLater);
          assert.deepEqual({ patches: supplied.length, moves: moves() }, sent);
        });
    });
    // A read finishing must not turn a repeated activation into a write.
    // The browser checks separately cover hit testing and scroll clamping.
    for (const path of ["proposal", "preliminary save", "final move"]) {
      for (const moved of [false, true]) {
        it(`keeps the next activation safe after ${path}, moved focus=${moved}`, async () => {
          const { server, outcomes, supplied } = guardedHum();
          server.write({
            problem: leaking,
            cause: wear,
            remedy: replaced,
            parts_used: [],
          });
          if (path === "proposal") {
            server.extra = independentProposal();
            server.extra.closeout_draft.proposal.follow_up = {
              title: "Inspect guard",
            };
            server.works.confirmCloseOut = async () => {
              server.extra.closeout_draft.state = "confirmed";
              server.write({ confirmed_at: "2026-12-30T09:05:00.000Z" });
              return DOWN;
            };
          }
          let moves = 0;
          const move = server.works.move;
          server.works.move = async () => {
            moves++;
            return move();
          };
          const guest = await open(server);
          guest.note(NOTE);
          if (path === "final move") server.fail.move = DOWN;
          else {
            server.write({ note: "Staff" });
            guest.ask();
            await guest.settled();
            guest.choice("note").onChange();
          }
          if (path === "preliminary save") outcomes.push("commit-and-lose");
          if (path === "proposal") {
            guest.draft("ConfirmAll");
            await guest.settled();
            guest
              .proposal()
              .onEdits({ follow_up: { title: "Check guard fit." } });
          } else await guest.press(words.complete);
          const before = { moves, patches: supplied.length };
          assert.equal(before.moves, path === "final move" ? 1 : 0);
          const completeId = guest.control(words.complete).id;
          const body = {};
          const elsewhere = { id: "elsewhere" };
          // Model the browser dropping focus when Check again disappears.
          Object.assign(document, {
            body,
            activeElement: guest.control("Check again"),
            getElementById: (id: string) => ({
              focus: () => Object.assign(document, { activeElement: { id } }),
            }),
          });
          server.hold = true;
          guest.tap("Check again");
          await guest.settled();
          assert.equal(server.waiting.length, 1);
          Object.assign(document, { activeElement: moved ? elsewhere : body });
          server.hold = false;
          server.waiting.shift()?.();
          await guest.settled();
          assert.deepEqual({ moves, patches: supplied.length }, before);
          if (moved) assert.equal(document.activeElement, elsewhere);
          if (path === "proposal")
            assert.match(String(guest.alert()), /Check guard fit/);
          const focused = document.activeElement;
          if (
            focused?.id === completeId &&
            !guest.control(words.complete).disabled
          )
            await guest.press(words.complete);
          assert.deepEqual(
            { moves, patches: supplied.length },
            before,
            "a repeated key must not complete the job",
          );
          if (!moved) {
            assert.notEqual(focused, body);
            const target = guest
              .rows()
              .find((row) => row.props.id === focused?.id);
            assert.ok(
              target,
              `focus target ${focused?.id} must remain on the page`,
            );
            assert.notEqual(target.type, "button");
            assert.equal(target.props.role, "status");
            assert.equal(target.props.tabIndex, -1);
          }
        });
      }
    }

    for (const path of ["final move", "Save", "Complete"]) {
      it(`reports the read outcome for ${path} even without an exact receipt`, async () => {
        const { server, outcomes, supplied } = guardedHum();
        server.write({
          problem: leaking,
          cause: wear,
          remedy: replaced,
          parts_used: [],
        });
        const guest = await open(server);
        guest.note(NOTE);
        if (path === "final move") server.fail.move = DOWN;
        else {
          server.write({ note: "Staff" });
          guest.ask();
          await guest.settled();
          guest.choice("note").onChange();
          outcomes.push("commit-and-lose");
        }
        await guest.press(
          path === "Save" ? words.saveForLater : words.complete,
        );
        if (path !== "final move")
          server.write({ parts_used: [{ name: "Ring", quantity: 2 }] });
        await guest.press("Check again");
        assert.equal(supplied.length, 1);
        assert.equal(guest.shows.note, NOTE);
        assert.equal(server.stored?.note, NOTE);
        if (path !== "final move")
          assert.deepEqual(guest.partNames(), ["Ring"]);
        assert.ok(
          !guest.rows().some((e) => e.props.className === "co-choice-summary"),
        );
        assert.equal(
          checkedResult(guest),
          path === "final move"
            ? "The work order is still in progress. Review your answers before you complete it."
            : "The saved answers differ from what you sent. The work order is still in progress.",
        );
      });
    }
  });

  describe("guest final Complete reply", () => {
    const locked = (guest: Guest) => {
      assert.equal(guest.shows.note, NOTE);
      assert.equal(
        guest.rows().find((e) => e.type === "textarea")?.props.disabled,
        true,
      );
      assert.equal(guest.control(words.saveForLater).disabled, true);
    };

    for (const conflict of [false, true])
      for (const committed of [false, true])
        it(`checks without writing after a lost move, conflict=${conflict}, committed=${committed}`, async () => {
          const server = hum();
          const guest = await open(server);
          guest.note(NOTE);
          if (conflict) {
            server.write({ note: "Staff note" });
            guest.ask();
            await guest.settled();
            guest.choice("note").onChange();
          }
          const move = server.works.move;
          let moves = 0;
          server.works.move = async () => {
            moves++;
            if (committed) await move();
            return DOWN;
          };
          const save = guest.control(words.saveForLater).onClick;
          await complete(guest);
          assert.equal(moves, 1);
          locked(guest);
          const reads = server.reads;
          server.fail.detail = DOWN;
          await guest.press("Check again");
          locked(guest);
          guest.note("New typing");
          save();
          await guest.press(words.complete);
          assert.equal(guest.shows.note, NOTE);
          await guest.press("Check again");
          assert.equal(server.reads, reads + 2);
          assert.equal(server.attempts.length, 1);
          assert.equal(moves, 1);
          if (committed) assert.ok(guest.parts.includes("CloseOutSummary"));
          else {
            assert.equal(guest.control(words.complete).disabled, false);
            assert.equal(guest.shows.note, NOTE);
            guest.note("Now editable");
            assert.equal(guest.shows.note, "Now editable");
          }
        });

    it("does not revive an unselected note after checking a dropped final move", async () => {
      const server = hum();
      server.write({
        problem: leaking,
        cause: wear,
        remedy: replaced,
        parts_used: [],
      });
      const guest = await open(server);
      guest.note("Not chosen");
      server.write({ note: NOTE });
      guest.ask();
      await guest.settled();
      guest.choice("note", "saved").onChange();
      server.fail.move = DOWN;
      await guest.press(words.complete);
      locked(guest);
      assert.equal(unsavedDraft(), null);
      await guest.press("Check again");
      assert.equal(guest.shows.note, NOTE);
      assert.equal(server.attempts.length, 0);
    });

    it("a failed check cannot reveal submitted answers after revocation", async () => {
      const server = hum();
      const guest = await open(server);
      guest.note(NOTE);
      server.fail.move = DOWN;
      await complete(guest);
      server.fail.detail = { ok: false, error: { error: "role_refused" } };
      await guest.press("Check again");
      assert.ok(guest.parts.includes("Retry"));
      assert.equal(one(guest.work(), "Retry").props.denied, true);
      assert.ok(!guest.parts.includes("CloseOutEditor"));
      server.blank();
      await guest.retry();
      assert.equal(guest.shows.note, "");
    });

    it("a delayed check from another visit cannot resolve a later move", async () => {
      const server = hum();
      const guest = await open(server);
      guest.note(NOTE);
      server.fail.move = DOWN;
      await complete(guest);
      server.hold = true;
      guest.tap("Check again");
      await guest.settled();
      guest.leave();
      server.hold = false;
      await guest.reopen();
      server.fail.move = DOWN;
      await guest.press(words.complete);
      server.waiting.shift()?.();
      await guest.settled();
      locked(guest);
      await guest.press("Check again");
      assert.equal(guest.control(words.complete).disabled, false);
      assert.equal(server.attempts.length, 1);
    });

    it("locks a lost move after Retry accepts the preliminary save", async () => {
      const server = hum();
      const guest = await open(server);
      const edit = server.works.editCloseOut;
      let release!: () => void;
      server.works.editCloseOut = async (...args) => {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return edit(...args);
      };
      guest.note(NOTE);
      await complete(guest);
      server.fail.detail = GONE;
      guest.ask();
      await guest.settled();
      await guest.retry();
      server.fail.move = DOWN;
      release();
      await guest.settled();
      locked(guest);
      await guest.press("Check again");
      assert.equal(guest.control(words.complete).disabled, false);
      assert.equal(server.patches.length, 1);
    });

    it("a detail read started before the move cannot unlock a lost Complete", async () => {
      const server = hum();
      const guest = await open(server);
      server.hold = true;
      guest.ask();
      await guest.settled();
      guest.note(NOTE);
      server.fail.move = DOWN;
      await complete(guest);
      server.waiting.shift()?.();
      await guest.settled();
      locked(guest);
      server.hold = false;
      guest.leave();
      await guest.reopen();
      assert.equal(guest.control(words.complete).disabled, false);
      assert.equal(guest.shows.note, NOTE);
    });

    for (const end of ["lost", "success", "revoked"])
      it(`keeps a pending move read-only across visits until ${end}`, async () => {
        const server = hum();
        const guest = await open(server);
        let answer!: (got: Answer) => void;
        const move = server.works.move;
        server.works.move = () =>
          new Promise<Answer>((resolve) => {
            answer = resolve;
          });
        guest.note(NOTE);
        await complete(guest);
        guest.leave();
        await guest.reopen();
        locked(guest);
        if (end === "revoked") {
          server.allowed = false;
          guest.ask();
          await guest.settled();
          assert.ok(guest.parts.includes("Retry"));
          answer(DOWN);
          await guest.settled();
          assert.ok(!guest.parts.includes("CloseOutEditor"));
          server.allowed = true;
          await guest.retry();
          assert.equal(guest.control(words.complete).disabled, false);
        } else {
          server.hold = true;
          guest.ask();
          await guest.settled();
          answer(end === "success" ? await move() : DOWN);
          await guest.settled();
          server.waiting.shift()?.();
          await guest.settled();
          if (!guest.parts.includes("CloseOutSummary")) locked(guest);
          server.hold = false;
          while (server.waiting.length) server.waiting.shift()?.();
          await guest.settled();
          if (end === "success")
            assert.ok(guest.parts.includes("CloseOutSummary"));
          else assert.equal(guest.control(words.complete).disabled, false);
        }
        assert.equal(server.patches.length, 1);
      });
  });

  it("reports a confirmed close-out separately from an unfinished job after Check again", async () => {
    const server = hum();
    const guest = await open(server);
    guest.note(NOTE);
    server.write({ note: "Staff" });
    guest.ask();
    await guest.settled();
    guest.choice("note").onChange();
    const confirm = server.works.confirmCloseOut;
    let confirmations = 0;
    Object.assign(server.works, {
      confirmCloseOut: async () => {
        confirmations++;
        await confirm();
        return DOWN;
      },
    });
    await complete(guest);
    await guest.press("Check again");
    assert.equal(
      checkedResult(guest),
      "Close-out saved and confirmed. The work order isn’t complete.",
    );
    assert.equal(server.patches.length, 1);
    assert.equal(confirmations, 1);
    assert.equal(guest.control(words.complete).disabled, false);
    await guest.press(words.complete);
    assert.equal(server.patches.length, 1);
    assert.equal(confirmations, 1);
  });
  it("keeps the remaining count when a chosen part list changes again", async () => {
    const { server } = guardedHum();
    server.extra = independentProposal();
    const guest = await open(server);
    guest
      .proposal()
      .onEdits({ cause: wear, parts_used: [{ name: "Seal", quantity: 2 }] });
    guest.note(NOTE);
    server.write({
      cause: { key: "lubrication", text: "Lubrication" },
      parts_used: [{ name: "Ring", quantity: 4 }],
      note: "Staff",
    });
    guest.draft("ConfirmAll");
    await guest.settled();
    for (const k of ["cause", "parts_used", "note"]) guest.choice(k).onChange();
    server.write({ parts_used: [{ name: "Ring", quantity: 9 }] });
    guest.ask();
    await guest.settled();
    const rows = elements(guest.proposal().choiceSummary);
    assert.ok(
      rows.some((e) =>
        [e.props.children]
          .flat()
          .includes("1 field still to choose. Your choices aren’t saved yet."),
      ),
    );
    assert.ok(
      rows.some((e) => e.props.children === "Changed again. Not chosen"),
    );
    assert.equal(guest.choice("parts_used").checked, false);
    assert.equal(guest.choice("note").checked, true);
  });

  it("places the choice instruction with Confirm all and holds the completion advice", async () => {
    const { server } = guardedHum();
    server.extra = independentProposal();
    server.extra = {
      ...server.extra,
      media: server.extra.media.map((m: Props) => ({ ...m, deleted_at: null })),
    };
    const guest = await open(server);
    guest.note(NOTE);
    server.write({ note: "Staff" });
    guest.draft("ConfirmAll");
    await guest.settled();
    const { CloseOutProposal } = await import(
      "../src/work-orders/CloseOutProposal.tsx"
    );
    const panel = mount(CloseOutProposal as Drawn["type"], guest.proposal());
    const actions = elements(panel.tree()).find(
      (e) => e.props.className === "co-actions co-proposal-actions",
    );
    assert.ok(
      elements(actions).some(
        (e) => e.props.children === "Choose in Note first.",
      ),
    );
    assert.ok(
      !guest.rows().some((e) => e.props.children === words.draft.completeLine),
    );
    guest.choice("note").onChange();
    assert.ok(
      guest.rows().some((e) => e.props.children === words.draft.completeLine),
    );
  });

  it("keeps the saved omissions heading and puts Failed component before Note", async () => {
    const server = hum();
    server.write({
      component: casing,
      parts_used: [{ name: "Ring", quantity: 1 }],
    });
    const guest = await open(server);
    guest.note(NOTE);
    guest.component("");
    guest.removePart("Ring", 1);
    server.write({
      note: "Staff",
      component: { kind: "entry", key: "bearing", text: "Bearing" },
      parts_used: [{ name: "Ring", quantity: 5 }],
    });
    guest.ask();
    await guest.settled();
    const links = elements(
      guest.rows().find((e) => e.props.className === "co-choice-summary"),
    )
      .filter((e) => e.type === "button" && e.props.className === "co-goto")
      .map((e) => e.props.children);
    assert.deepEqual(
      links.slice(0, 3),
      ["Failed component", "Parts used", "Note"].map((k) => words.goTo(k)),
    );
    assert.ok(
      guest
        .rows()
        .some((e) => e.props.children === "Saved parts this list leaves out"),
    );
  });

  it("uses singular refusal copy for one changed answer", async () => {
    const { server } = guardedHum();
    const guest = await open(server);
    guest.note(NOTE);
    server.write({ note: "Staff" });
    await guest.press(words.saveForLater);
    assert.ok(
      guest
        .rows()
        .some(
          (e) =>
            e.type === "p" &&
            String(e.props.children).startsWith(
              "This changed in Hum while you were editing.",
            ),
        ),
    );
  });

  it("names unsent edits on a passive comparison before any submission", async () => {
    const server = hum();
    const guest = await open(server);
    guest.note(NOTE);
    server.write({ note: "Staff" });
    guest.ask();
    await guest.settled();
    assert.equal(server.attempts.length, 0);
    assert.ok(
      guest
        .rows()
        .some((e) =>
          String(e.props.children).includes("You haven’t sent anything."),
        ),
    );
  });

  it("avoids claiming a guest sent nothing after a failed save", async () => {
    const server = hum();
    const guest = await open(server);
    guest.note(NOTE);
    const { answer } = await submitAndLeave(server, guest);
    await guest.reopen();
    server.write({ note: "Staff" });
    await answer(DOWN);
    guest.ask();
    await guest.settled();
    assert.equal(guest.choice("note").checked, false);
    assert.ok(
      !guest
        .rows()
        .some((e) =>
          String(e.props.children).includes("You haven’t sent anything"),
        ),
    );
  });

  it("keeps Check again first beside both blocked action groups", async () => {
    const { server, outcomes } = guardedHum();
    server.extra = independentProposal();
    const guest = await open(server);
    guest.note(NOTE);
    server.write({ note: "Staff" });
    guest.ask();
    await guest.settled();
    guest.choice("note").onChange();
    outcomes.push("commit-and-lose");
    guest.draft("ConfirmAll");
    await guest.settled();
    assert.equal(guest.proposal().choiceInstruction, "Check again first.");
    assert.equal(guest.control("Check again first.").disabled ?? false, false);
  });

  it("labels a cleared component inside its comparison", async () => {
    const server = hum();
    server.write({ component: casing });
    const guest = await open(server);
    guest.component("");
    server.write({
      component: { kind: "entry", key: "bearing", text: "Bearing" },
    });
    guest.ask();
    await guest.settled();
    assert.equal(guest.choice("component").checked, false);
    assert.ok(
      guest
        .rows()
        .some(
          (e) =>
            e.type === "option" &&
            e.props.value === "" &&
            e.props.children === "Empty. You cleared it.",
        ),
    );
  });
  function independentProposal() {
    return {
      media: [
        { id: "rec", kind: "recording", created_by: "g1", verified_at: "x" },
      ],
      closeout_draft: {
        id: WO,
        state: "ready",
        failed_reason: null,
        source_media_id: "rec",
        proposal: {
          problem: leaking,
          cause: wear,
          remedy: null,
          parts_used: [{ name: "Seal", quantity: 2 }],
          note: null,
          follow_up: null,
        },
      },
    };
  }

  it("leaves staff's edits to Hum's proposal alone when its draft changes", async () => {
    const server = hum();
    server.extra = independentProposal();
    const guest = await open(server);
    const { type, props } = one(guest.work(), "CloseOutEditor");
    const { detail } = props;
    // The staff screen passes none of what a guest's page adds.
    const staff = {
      ...props,
      saveForLater: undefined,
      guest: undefined,
      memory: undefined,
      recovery: undefined,
      onPress: undefined,
      onCheck: undefined,
      canSubmit: undefined,
    };
    const editor = mount(type, staff);
    const draft = () => one(editor.tree(), "CloseOutProposal").props;
    const edits = { cause: null };
    draft().onEdits(edits);
    assert.deepEqual(draft().edits, edits);
    editor.update({
      ...staff,
      detail: {
        ...detail,
        closeout_draft: { ...detail.closeout_draft, source_media_id: "rec2" },
      },
    });
    assert.deepEqual(draft().edits, edits);
  });

  const ordinaryDiscard =
    "What you entered in this close-out isn’t saved. Leaving discards it.";
  for (const action of ["typing", "complete", "confirm"]) {
    it(`keeps the ordinary Discard wording during ${action}`, async () => {
      const server = hum();
      if (action === "confirm") server.extra = independentProposal();
      const guest = await open(server);
      guest.note(NOTE);
      server.queue = true;
      if (action === "complete") await complete(guest);
      if (action === "confirm") {
        guest.draft("ConfirmAll");
        await guest.settled();
      }
      if (action !== "typing")
        assert.equal(server.requests[0]?.call, "editCloseOut");
      guest.follow(OTHER);
      assert.equal(guest.discardIntro(), ordinaryDiscard);
    });
  }

  async function leaveWhileSaving() {
    const server = hum();
    server.extra = independentProposal();
    const guest = await open(server);
    guest.note(NOTE);
    server.queue = true;
    await guest.press(words.saveForLater);
    guest.proposal().onEdits({ problem: null });
    await guest.settled();
    guest.follow(OTHER);
    const dialog = guest.dialog();
    assert.notEqual(dialog.intro, ordinaryDiscard);
    server.queue = false;
    const reply = async (failed: boolean) => {
      if (failed) server.fail.edit = DOWN;
      await server.requests.shift()?.process();
    };
    return { server, guest, dialog, reply };
  }

  for (const ended of ["complete", "revoked"]) {
    it(`withdraws pending recovery wording if the job is ${ended}`, async () => {
      const { guest, server, reply } = await leaveWhileSaving();
      assert.match(guest.discardIntro(), /in progress.*access/);
      assert.equal(guest.dialog().announceIntro, true);
      if (ended === "complete") server.become("complete");
      else server.allowed = false;
      guest.ask();
      await guest.settled();
      await reply(true);
      await guest.settled();
      assert.equal(
        guest.discardIntro(),
        "Discard removes only unsent changes. The answers you sent are no longer available to recover here.",
      );
      assert.equal(server.patches.length, 0);
    });
  }

  it("keeps a saved toast off the open Discard dialog", async () => {
    const { guest, reply } = await leaveWhileSaving();
    await reply(false);
    await guest.settled();
    assert.equal(guest.notice, null);
    guest.dialog().onStay();
    await guest.settled();
    assert.equal((guest.notice as Props | null)?.text, words.savedForLater);
  });

  for (const redraw of [false, true]) {
    for (const failed of [true, false]) {
      it(`keeps Discard scoped to the submitted note across settlement, failed=${failed}, redraw=${redraw}`, async () => {
        const { server, guest, dialog, reply } = await leaveWhileSaving();
        await reply(failed);
        if (redraw) await guest.settled();
        else await land(); // Let the reply settle without rendering the dialog again.
        const current = redraw ? guest.discardIntro() : undefined;
        if (redraw) guest.discard();
        else dialog.onLeave();
        guest.leave();
        await guest.reopen();
        assert.equal(guest.shows.note, NOTE);
        assert.equal(guest.proposal().edits.problem, undefined);
        assert.equal(server.attempts.length, 1);
        assert.equal(server.stored?.note, failed ? undefined : NOTE);
        if (redraw)
          assert.equal(
            current,
            failed
              ? "Discard removes only unsent changes. To recover your answers, reopen this job in this tab while it’s in progress and you still have access."
              : "The answers you sent were saved. Discard removes only unsent changes.",
          );
        if (!failed) assert.equal(unsavedDraft(), null);
      });
    }
  }

  it("ends the original Discard scope on Keep editing and ignores stale callbacks", async () => {
    const { server, guest, dialog, reply } = await leaveWhileSaving();
    await reply(true);
    await guest.settled();
    dialog.onStay();
    assert.equal(guest.shows.note, NOTE);
    assert.equal(guest.proposal().edits.problem, null);
    guest.note("Later edit");
    guest.follow(OTHER);
    assert.equal(guest.discardIntro(), ordinaryDiscard);
    dialog.onLeave();
    assert.equal(guest.page.id, WO);
    guest.discard();
    guest.leave();
    await guest.reopen();
    assert.equal(guest.shows.note, "");
    assert.equal(guest.proposal().edits.problem, undefined);
    assert.equal(server.attempts.length, 1);
  });

  it("a stale Discard cannot navigate away from another job", async () => {
    const { guest, dialog, reply, server } = await leaveWhileSaving();
    dialog.onLeave();
    guest.leave();
    const third = "c0000000-0000-4000-8000-00000000000c";
    await guest.reopen(third);
    await reply(true);
    await guest.settled();
    guest.note("Other job");
    dialog.onLeave();
    assert.equal(guest.page.id, third);
    assert.equal(guest.shows.note, "Other job");
    guest.leave();
    await guest.reopen();
    assert.equal(guest.shows.note, NOTE);
    assert.equal(server.attempts.length, 1);
  });

  for (const discard of [false, true])
    for (const reply of ["failed", "success", "delayed", "delayed failure"]) {
      it(`pending manual save with proposal omission, discard=${discard}, reply=${reply}`, async () => {
        const server = hum();
        server.extra = independentProposal();
        const guest = await open(server);
        guest.proposal().onEdits({ cause: null });
        guest.note(NOTE);
        server.queue = true;
        guest.tap(words.saveForLater);
        await guest.settled();
        assert.equal(server.requests[0]?.call, "editCloseOut");
        assert.equal(guest.proposal().edits.cause, null);
        assert.equal(unsavedDraft(), "close-out");
        guest.proposal().onEdits({ cause: null, problem: null });
        await guest.settled();
        assert.equal(guest.proposal().edits.problem, null);
        if (discard) {
          guest.follow(OTHER);
          assert.equal(
            guest.discardIntro(),
            "Discard removes only unsent changes. Your save may still go through. If it fails, reopen this job in this tab while it’s in progress and you still have access.",
          );
          guest.discard();
        }
        guest.leave();
        server.queue = false;
        const failed = reply === "failed" || reply === "delayed failure";
        const delayed = reply.startsWith("delayed");
        if (failed) server.fail.edit = DOWN;
        if (delayed) {
          await guest.reopen();
          assert.equal(guest.control(words.draft.saving).disabled, true);
          assert.equal(guest.shows.note, NOTE);
          await guest.press(words.draft.saving);
          assert.equal(server.attempts.length, 0);
        }
        await server.requests.shift()?.process();
        await guest.settled();
        if (!delayed) await guest.reopen();
        assert.equal(server.attempts.length, 1);
        assert.equal(guest.control(words.saveForLater).disabled, false);
        assert.equal(guest.proposal().edits.cause, discard ? undefined : null);
        assert.equal(
          guest.proposal().edits.problem,
          discard ? undefined : null,
        );
        assert.equal(guest.shows.note, NOTE);
        assert.equal(server.stored?.note, failed ? undefined : NOTE);
      });
    }

  for (const field of ["cause", "parts_used"] as const)
    it(`keeps Leave out for ${field} across saving a note and reopening`, async () => {
      const { server } = guardedHum();
      server.extra = independentProposal();
      let sent: Props | undefined;
      Object.assign(server.works, {
        confirmCloseOut: async (_: string, command: Props) => {
          sent = command.edits;
          return server.now();
        },
      });
      const guest = await open(server);
      guest.proposal().onEdits({ [field]: null });
      guest.note(NOTE);
      await guest.press(words.saveForLater);
      guest.leave();
      await guest.reopen();
      guest.draft("ConfirmAll");
      await guest.settled();
      assert.equal(sent?.[field], null);
    });

  it("compares a pending dropped Seal against a staff addition on verified reopen", async () => {
    const server = hum();
    const guest = await open(server);
    await guest.press(words.addPart);
    guest.part(words.partNameLabel(1), "Seal");
    guest.part(words.quantityLabel(1), "2");
    const { answer } = await submitAndLeave(server, guest);
    server.write({ parts_used: [{ name: "Gasket", quantity: 1 }] });
    await guest.reopen();
    await answer(DOWN);
    assert.deepEqual(guest.partNames(), ["Gasket", "Seal"]);
    assert.equal(guest.choice("parts_used").checked, false);
    assert.equal(server.attempts.length, 1);
  });

  it("keeps local typing only until Cancel or access loss", async () => {
    const server = hum();
    const guest = await open(server);
    guest.note(NOTE);
    guest.leave();
    await guest.reopen();
    assert.equal(guest.shows.note, NOTE);
    await guest.press(words.cancel);
    guest.leave();
    await guest.reopen();
    assert.equal(guest.shows.note, "");
    guest.note("Further checks");
    guest.leave();
    server.allowed = false;
    await guest.reopen();
    server.allowed = true;
    await guest.retry();
    assert.equal(guest.shows.note, "");
  });

  it("keeps typing past the retry bound on same-tab reopen", async () => {
    const { server, outcomes, supplied } = guardedHum();
    const guest = await open(server);
    server.hold = true;
    for (const value of "ABCDE") {
      if (value !== "E") outcomes.push("drop");
      guest.note(value);
      await guest.press(words.saveForLater);
    }
    server.hold = false;
    guest.leave();
    await guest.reopen();
    assert.equal(supplied.length, 4);
    assert.equal(guest.shows.note, "E");
    await guest.press(words.saveForLater);
    assert.equal(server.stored?.note, "E");
  });

  it("retains newer words and reopens the choice after a second staff edit", async () => {
    const { server } = guardedHum();
    const guest = await open(server);
    guest.note(NOTE);
    server.write({ note: "Staff" });
    await guest.press(words.saveForLater);
    guest.note("Newest");
    guest.choice("note").onChange();
    guest.leave();
    server.write({ note: "Staff again" });
    await guest.reopen();
    assert.equal(guest.shows.note, "Newest");
    assert.equal(guest.choice("note").checked, false);
    assert.equal(guest.control(words.saveForLater).disabled, true);
  });

  for (const removed of [true, false])
    it(`keeps independent parts across a dropped PATCH and reopen, removed=${removed}`, async () => {
      const { server, outcomes } = guardedHum();
      const seal = { name: "Seal", quantity: 2 };
      if (removed)
        server.write({ parts_used: [seal, { name: "Pin", quantity: 1 }] });
      const guest = await open(server);
      if (removed) guest.removePart("Pin", 2);
      else {
        await guest.press(words.addPart);
        guest.part(words.partNameLabel(1), "Seal");
        guest.part(words.quantityLabel(1), "2");
      }
      outcomes.push("drop");
      await guest.press(words.saveForLater);
      await guest.press(words.addPart);
      guest.part(words.partNameLabel(2), "Oil");
      guest.leave();
      server.write({
        parts_used: [
          ...(server.stored?.parts_used ?? []),
          { name: "Gasket", quantity: 1 },
        ],
      });
      await guest.reopen();
      assert.deepEqual(
        guest.partNames(),
        removed ? ["Seal", "Gasket", "Oil"] : ["Gasket", "Seal", "Oil"],
      );
      assert.equal(guest.choice("parts_used").checked, false);
    });

  for (const action of ["save", "confirm"] as const) {
    for (const quantity of ["0", "1.23456"]) {
      it(`checks selected parts before ${action} with quantity ${quantity}`, async () => {
        const { server, supplied } = guardedHum();
        if (action === "confirm") server.extra = independentProposal();
        const insert = { name: "Insert", quantity: 1 };
        const ring = { name: "Ring", quantity: 7 };
        server.write({ parts_used: [insert] });
        const guest = await open(server);
        await guest.press(words.addPart);
        guest.part(words.partNameLabel(2), "Ring");
        guest.part(words.quantityLabel(2), "4");
        server.write({ parts_used: [insert, ring] });
        await guest.press(words.saveForLater);
        guest.part(words.quantityLabel(1), quantity);
        guest.choice("parts_used").onChange();
        const consent = () => guest.consent();
        consent()?.onChange(true);
        if (action === "confirm") {
          guest.draft("ConfirmAll");
          await guest.settled();
        } else await guest.press(words.saveForLater);
        assert.equal(supplied.length, 1);
        assert.equal(guest.alert(), words.quantity);
        assert.equal(guest.choice("parts_used").checked, true);
        assert.equal(consent()?.checked, true);
        assert.equal(guest.partValue(words.quantityLabel(1)), quantity);
        guest.choice("parts_used", "saved").onChange();
        guest.note(NOTE);
        await guest.press(words.saveForLater);
        assert.equal(supplied.length, 2);
        assert.deepEqual(server.stored?.parts_used, [insert, ring]);
        assert.equal(server.stored?.note, NOTE);
      });
    }
  }

  for (const receipt of ["direct", "full", "partial"] as const) {
    it(`edits saved part occurrences independently after a ${receipt} receipt`, async () => {
      const { server, outcomes, supplied } = guardedHum();
      const insert = { name: "Coupling insert", quantity: 1 };
      const ring = { name: "Packing ring", quantity: 5 };
      server.write({ parts_used: [insert] });
      const guest = await open(server);
      guest.part(words.quantityLabel(1), "3");
      guest.note(NOTE);
      server.write({ parts_used: [insert, ring, ring] });
      await guest.press(words.saveForLater);
      guest.choice("parts_used", "saved").onChange();
      if (receipt !== "direct") outcomes.push("commit-and-lose");
      await guest.press(words.saveForLater);
      if (receipt !== "direct") {
        if (receipt === "partial") server.write({ note: "Staff again" });
        await guest.press("Check again");
      }
      assert.equal(supplied.length, 2);
      assert.deepEqual(server.stored?.parts_used, [insert, ring, ring]);
      const key = guest.partKey();
      guest.part(words.quantityLabel(1), "7");
      assert.equal(guest.partValue(words.quantityLabel(2)), "5");
      guest.part(words.partNameLabel(2), "Oil");
      assert.deepEqual(guest.partNames(), [insert.name, "Oil", ring.name]);
      guest.removePart("Oil", 2);
      assert.deepEqual(guest.partNames(), [insert.name, ring.name]);
      await guest.press(words.addPart);
      guest.part(words.partNameLabel(3), "Seal");
      assert.equal(guest.partKey(), key);
      if (receipt === "partial") guest.choice("note", "saved").onChange();
      await guest.press(words.saveForLater);
      const saved = [
        { ...insert, quantity: 7 },
        ring,
        { name: "Seal", quantity: 1 },
      ];
      assert.deepEqual(server.stored?.parts_used, saved);
      // A second comparison and later addition must not reuse row IDs.
      guest.note("Checked clearance");
      guest.part(words.quantityLabel(1), "8");
      server.write({ parts_used: [...saved, ring] });
      guest.ask();
      await guest.settled();
      guest.choice("parts_used", "saved").onChange();
      await guest.press(words.saveForLater);
      guest.part(words.quantityLabel(4), "9");
      await guest.press(words.saveForLater);
      assert.deepEqual(server.stored?.parts_used, [
        ...saved,
        { ...ring, quantity: 9 },
      ]);
    });
  }

  // Matching the selected saved answer acknowledges only the press. The
  // guest may already be editing the alternative before the read starts.
  for (const partial of [true, false]) {
    for (const when of ["before", "during"] as const) {
      it(`keeps new typing ${when} Check again on a ${partial ? "partial" : "full"} match`, async () => {
        const { server, outcomes, supplied } = guardedHum();
        const guest = await open(server);
        guest.note("Old guest note");
        guest.cause("wear");
        server.write({
          note: "Staff",
          cause: { key: "other", text: "Loose fitting" },
        });
        guest.ask();
        await guest.settled();
        guest.choice("note", "saved").onChange();
        guest.choice("cause").onChange();
        outcomes.push("commit-and-lose");
        await guest.press(words.saveForLater);
        assert.equal(server.stored?.note, "Staff");
        assert.deepEqual(server.stored?.cause, wear);
        if (partial)
          server.write({ cause: { key: "other", text: "Corrosion" } });
        const newer = "New note typed during check";
        if (when === "before") guest.note(newer);
        server.hold = true;
        guest.tap("Check again");
        await guest.settled();
        assert.equal(server.waiting.length, 1);
        assert.equal(
          guest.rows().find((e) => e.type === "textarea")?.props.disabled,
          false,
        );
        if (when === "during") guest.note(newer);
        assert.equal(guest.shows.note, newer);
        server.hold = false;
        server.waiting.shift()?.();
        await guest.settled();
        assert.equal(supplied.length, 1);
        assert.equal(guest.shows.note, newer);
        assert.match(checkedResult(guest) ?? "", /newer edits aren’t saved/);
        if (partial) {
          assert.equal(guest.choice("cause").checked, false);
          assert.equal(guest.control(words.saveForLater).disabled, true);
          guest.choice("cause", "saved").onChange();
        }
        await guest.press(words.saveForLater);
        assert.equal(supplied.length, 2);
        assert.equal(server.stored?.note, newer);
        assert.equal(
          server.stored?.cause?.text,
          partial ? "Corrosion" : "Wear",
        );
      });
    }
  }

  for (const partial of [true, false]) {
    it(`keeps changed controls and retires untouched alternatives on a ${partial ? "partial" : "full"} check`, async () => {
      const { server, outcomes, supplied } = guardedHum();
      const guest = await open(server);
      guest.note(NOTE);
      guest.cause("wear");
      guest.problem("leaking");
      guest.remedy("replaced_part");
      guest.component(CASING);
      await guest.press(words.addPart);
      guest.part(words.partNameLabel(1), "Seal");
      guest.part(words.quantityLabel(1), "2");
      const other = { key: "other", text: "Inspect" };
      server.write({
        note: "Staff",
        cause: other,
        problem: other,
        remedy: other,
        component: { kind: "entry", key: "bearing", text: "Bearing" },
        parts_used: [{ name: "Oil", quantity: 1 }],
      });
      guest.ask();
      await guest.settled();
      for (const field of [
        "cause",
        "problem",
        "remedy",
        "component",
        "parts_used",
      ])
        guest.choice(field, "saved").onChange();
      guest.choice("note").onChange();
      outcomes.push("commit-and-lose");
      await guest.press(words.saveForLater);
      if (partial) server.write({ note: "Staff again" });
      guest.part(words.quantityLabel(2), "7");
      guest.component("");
      server.hold = true;
      guest.tap("Check again");
      await guest.settled();
      guest.cause("");
      guest.problem("noisy");
      server.hold = false;
      server.waiting.shift()?.();
      await guest.settled();
      assert.equal(supplied.length, 1);
      assert.equal(guest.shows.cause, "");
      assert.equal(guest.shows.problem, "noisy");
      assert.equal(guest.shows.component, "");
      assert.deepEqual(guest.partNames(), ["Oil", "Seal"]);
      assert.equal(guest.partValue(words.quantityLabel(2)), "7");
      if (partial) {
        assert.equal(guest.choice("note").checked, false);
        guest.choice("note", "saved").onChange();
      }
      await guest.press(words.saveForLater);
      assert.equal(supplied.length, 2);
      assert.equal(server.stored?.note, partial ? "Staff again" : NOTE);
      assert.deepEqual(server.stored?.remedy, other);
      assert.deepEqual(server.stored?.parts_used, [
        { name: "Oil", quantity: 1 },
        { name: "Seal", quantity: 7 },
      ]);
    });
  }

  it("checks a committed conflict submission without a second write", async () => {
    const { server, outcomes, supplied } = guardedHum();
    const guest = await open(server);
    guest.note(NOTE);
    server.write({ note: "Staff inspection" });
    guest.ask();
    await guest.settled();
    guest.choice("note").onChange();
    outcomes.push("commit-and-lose");
    await guest.press(words.saveForLater);
    assert.equal(guest.control(words.saveForLater).disabled, true);
    assert.equal(guest.control(words.complete).disabled, true);
    await guest.press("Check again");
    assert.equal(supplied.length, 1);
    assert.equal(server.patches.length, 1);
    assert.equal(server.stored?.note, NOTE);
    assert.equal(checkedResult(guest), words.savedForLater);
    assert.equal(guest.shows.note, NOTE);
    // Typing keeps the result, so the actions don't move up under a tap.
    guest.note("Later inspection");
    assert.equal(checkedResult(guest), words.savedForLater);
    assert.equal(supplied.length, 1);
    assert.ok(
      !guest.rows().some((e) => e.props.className === "co-choice-summary"),
    );
  });

  for (const save of [
    "direct",
    "note",
    "unchanged",
    "manual",
    "inflight",
    "lost",
    "lost-reopen",
  ]) {
    it(`keeps a saved empty Cause through Confirm all: ${save}`, async () => {
      const { server, supplied, outcomes } = guardedHum();
      server.extra = {
        media: [
          {
            id: "rec-1",
            kind: "recording",
            created_by: "g1",
            verified_at: "x",
          },
        ],
        closeout_draft: {
          id: WO,
          state: "ready",
          failed_reason: null,
          source_media_id: "rec-1",
          transcript: "It leaked at the seal.",
          proposal: {
            problem: leaking,
            cause: wear,
            remedy: null,
            parts_used: null,
            note: null,
            follow_up: null,
          },
        },
      };
      const confirms: Props[] = [];
      Object.assign(server.works, {
        confirmCloseOut: async (_: string, command: Props) => {
          confirms.push(command);
          assert.ok(
            seenMatches(command.seen, server.stored as CloseOutValues | null),
          );
          const confirmation = draftConfirmation(
            command.proposal,
            server.stored as CloseOutValues | null,
            command.edits,
            defaultCloseOutSetting.lists.breakdown,
          );
          assert.ok("values" in confirmation, JSON.stringify(confirmation));
          server.write(confirmation.values);
          return server.now();
        },
      });
      const guest = await open(server);
      const lost = save.startsWith("lost");
      const manual = lost || save === "manual" || save === "inflight";
      if (manual) guest.cause("wear");
      else
        guest
          .proposal()
          .onEdits({ cause: { key: "other", text: "Loose fitting" } });
      if (save !== "unchanged") guest.note(NOTE);
      server.write({
        cause: manual ? { key: "other", text: "Loose fitting" } : wear,
      });
      guest.ask();
      await guest.settled();
      assert.deepEqual(guest.proposal().moved, manual ? [] : ["cause"]);
      server.write({ cause: null });
      guest.ask();
      await guest.settled();
      guest.choice("cause", "saved").onChange();
      if (lost) outcomes.push("commit-and-lose");
      if (save === "inflight") {
        const { CloseOutProposal } = await import(
          "../src/work-orders/CloseOutProposal.tsx"
        );
        server.queue = true;
        guest.tap(words.saveForLater);
        await guest.settled();
        assert.equal(server.requests[0]?.call, "editCloseOut");
        const panel = mount(
          CloseOutProposal as Drawn["type"],
          guest.proposal(),
        );
        const row = elements(panel.tree()).find(
          (node) =>
            nameOf(node) === "RowLine" && node.props.row.field === "problem",
        );
        assert.ok(row?.props.editable);
        const line = mount(row.type, row.props);
        one(line.tree(), "button").props.onClick();
        const editor = one(panel.tree(), "RowEditor");
        const control = mount(editor.type, editor.props);
        const leave = elements(control.tree()).find(
          (node) =>
            node.type === "button" &&
            node.props.children === words.draft.leaveOut,
        );
        assert.ok(leave);
        leave.props.onClick();
        assert.equal(guest.proposal().edits.problem, null);
        server.queue = false;
        await server.requests.shift()?.process();
        await guest.settled();
      } else if (save !== "direct") await guest.press(words.saveForLater);
      if (save === "unchanged") await guest.press(words.saveForLater);
      if (lost) {
        await guest.press("Check again");
        assert.equal(server.stored?.note, NOTE);
        assert.equal(server.patches.length, 1);
        assert.ok(
          !guest.rows().some((e) => e.props.className === "co-choice-summary"),
        );
        if (save === "lost-reopen") {
          guest.leave();
          await guest.reopen();
        }
      }
      assert.equal(server.stored?.cause, null);
      if (save === "note") assert.equal(server.stored?.note, NOTE);
      guest.draft("ConfirmAll");
      await guest.settled();
      assert.equal(confirms.length, 1);
      assert.equal(
        server.stored?.cause,
        null,
        JSON.stringify(confirms[0]?.edits),
      );
      assert.equal(confirms[0]?.edits.cause, null);
      if (save === "inflight") {
        assert.equal(server.stored?.problem, null);
        assert.equal(confirms[0]?.edits.problem, null);
      }
      assert.equal(supplied.length, save === "unchanged" ? 0 : 1);
    });
  }

  for (const read of [false, true])
    it(`keeps a committed note through a dropped revision, refresh=${read}`, async () => {
      const { server, outcomes, supplied } = guardedHum();
      const guest = await open(server);
      guest.note(NOTE);
      outcomes.push("commit-and-lose", "drop");
      await guest.press(words.saveForLater);
      guest.note(`${NOTE} twice`);
      await guest.press(words.saveForLater);
      assert.equal(supplied[1]?.[0]?.note, NOTE);
      if (read) {
        guest.ask();
        await guest.settled();
      }
      assert.equal(supplied.length, 2);
      await guest.press(words.saveForLater);
      await guest.press(words.saveForLater);
      assert.equal(server.stored?.note, `${NOTE} twice`);
      assert.equal(server.patches.length, 2);
    });

  // Premise: one alternate suffices. These histories look identical to
  // the guest until a read succeeds, but leave different rows under lock.
  for (const second of ["commit-and-lose", "drop"] as const)
    it(`saves C in three manual requests with held reads after B: ${second}`, async () => {
      const { server, outcomes, supplied } = guardedHum();
      const guest = await open(server);
      server.hold = true;
      outcomes.push("commit-and-lose", second);
      for (const note of ["Note A", "Note B", "Note C"]) {
        guest.note(note);
        await guest.press(words.saveForLater);
      }
      assert.equal(server.stored?.note, "Note C");
      assert.equal(server.patches.length, second === "drop" ? 2 : 3);
      assert.equal(supplied.length, 3);
      guest.note("Unsent inspection");
      server.hold = false;
      for (const finish of server.waiting.splice(0)) finish();
      await guest.settled();
      assert.equal(guest.shows.note, "Unsent inspection");
      assert.equal(supplied.length, 3);
    });
  for (const reopen of [true, false])
    it(`recovers over a middle commit after failed reads, reopen=${reopen}`, async () => {
      const { server, outcomes, supplied } = guardedHum();
      const guest = await open(server);
      outcomes.push("commit-and-lose", "commit-and-lose", "drop");
      for (const note of ["Note A", "Note B", "Note C"]) {
        server.fail.detail = DOWN;
        guest.note(note);
        await guest.press(words.saveForLater);
      }
      assert.equal(server.stored?.note, "Note B");
      if (reopen) {
        guest.leave();
        await guest.reopen();
      }
      assert.equal(guest.shows.note, "Note C");
      guest.note("Note D");
      await guest.press(words.saveForLater);
      assert.equal(server.stored?.note, "Note D");
      assert.equal(supplied.length, 4);
    });

  it("bounds unresolved submissions and preserves the next edit until a fresh read", async () => {
    const { server, outcomes, supplied } = guardedHum();
    const guest = await open(server);
    server.hold = true;
    outcomes.push("commit-and-lose", "commit-and-lose", "drop", "drop");
    for (const note of ["A", "B", "C", "D", "E"]) {
      guest.note(note);
      await guest.press(words.saveForLater);
    }
    assert.equal(supplied.length, 4);
    assert.equal(server.stored?.note, "B");
    assert.ok(guest.alert());
    assert.equal(
      guest.alert(),
      "Hum didn’t answer. Some or all of it may be saved.",
    );
    server.hold = false;
    for (const finish of server.waiting.splice(0)) finish();
    await guest.settled();
    assert.equal(guest.shows.note, "E");
    assert.equal(supplied.length, 4);
    await guest.press(words.saveForLater);
    assert.equal(server.stored?.note, "E");
  });

  it("retains newer possible commits when an older read arrives", async () => {
    const { server, outcomes, supplied } = guardedHum();
    const guest = await open(server);
    server.hold = true;
    outcomes.push("commit-and-lose", "commit-and-lose", "commit-and-lose");
    for (const note of ["A", "B", "C"]) {
      guest.note(note);
      await guest.press(words.saveForLater);
    }
    server.waiting.shift()?.();
    await guest.settled();
    guest.note("D");
    await guest.press(words.saveForLater);
    assert.equal(server.stored?.note, "D");
    assert.equal(supplied.length, 4);
  });
  it("keeps duplicate parts once each after reopening over a middle commit", async () => {
    const { server, outcomes } = guardedHum();
    const guest = await open(server);
    outcomes.push("commit-and-lose", "commit-and-lose", "drop");
    for (const row of [1, 2, 3]) {
      await guest.press(words.addPart);
      guest.part(words.partNameLabel(row), "Seal kit");
      guest.part(words.quantityLabel(row), "2");
      server.fail.detail = DOWN;
      await guest.press(words.saveForLater);
    }
    guest.leave();
    await guest.reopen();
    assert.deepEqual(guest.partNames(), ["Seal kit", "Seal kit", "Seal kit"]);
    await guest.press(words.saveForLater);
    const kit = { name: "Seal kit", quantity: 2 };
    assert.deepEqual(server.stored?.parts_used, [kit, kit, kit]);
  });
  // A read may finish after every PATCH even though it saw none of them.
  for (const staleFirst of [false, true]) {
    it(`retains recovery at the limit, pre-save read released first=${staleFirst}`, async () => {
      const { server, outcomes, supplied } = guardedHum();
      const guest = await open(server);
      server.hold = true;
      guest.ask();
      await guest.settled();
      assert.equal(server.waiting.length, 1);
      outcomes.push(
        "commit-and-lose",
        "commit-and-lose",
        "commit-and-lose",
        "commit-and-lose",
      );
      for (const note of "ABCDE") {
        guest.note(note);
        await guest.press(words.saveForLater);
      }
      assert.equal(supplied.length, 4);
      assert.equal(server.stored?.note, "D");
      if (staleFirst) server.waiting.shift()?.();
      await guest.settled();
      assert.equal(guest.shows.note, "E");
      server.hold = false;
      guest.ask();
      await guest.settled();
      assert.equal(guest.shows.note, "E");
      assert.equal(supplied.length, 4);
      await guest.press(words.saveForLater);
      assert.equal(
        server.stored?.note,
        "E",
        JSON.stringify({ supplied, alert: guest.alert() }),
      );
      assert.equal(server.patches.length, 5);
      if (!staleFirst) server.waiting.shift()?.();
      await guest.settled();
      assert.equal(guest.shows.note, "E");
      assert.equal(supplied.length, 5);
    });
  }

  for (const committed of [0, 2, 4]) {
    it(`waits for a read sent after the last loss, committed=${committed}`, async () => {
      const { server, outcomes, supplied } = guardedHum();
      const guest = await open(server);
      server.hold = true;
      guest.ask();
      await guest.settled();
      for (const note of "ABCD") {
        outcomes.push(supplied.length < committed ? "commit-and-lose" : "drop");
        guest.note(note);
        await guest.press(words.saveForLater);
      }
      guest.note("E");
      server.waiting.shift()?.();
      await guest.settled();
      await guest.press(words.saveForLater);
      assert.equal(supplied.length, 4);
      assert.equal(guest.shows.note, "E");
      server.hold = false;
      guest.ask();
      await guest.settled();
      assert.equal(supplied.length, 4);
      if (committed === 4) server.write({ note: "Staff inspection" });
      await guest.press(words.saveForLater);
      assert.equal(supplied.length, 5);
      assert.deepEqual(supplied[4], []);
      assert.equal(
        server.stored?.note,
        committed === 4 ? "Staff inspection" : "E",
      );
      if (committed === 4) {
        assert.equal(guest.shows.note, "E");
        assert.equal(guest.choice("note").checked, false);
      }
    });
  }

  it("releases the limit when a fresh read shows no row after four drops", async () => {
    const { server, outcomes, supplied } = guardedHum();
    const guest = await open(server);
    outcomes.push("drop", "drop", "drop", "drop");
    server.hold = true;
    for (const note of ["A", "B", "C", "D", "E"]) {
      guest.note(note);
      await guest.press(words.saveForLater);
    }
    assert.equal(supplied.length, 4);
    server.hold = false;
    for (const finish of server.waiting.splice(0)) finish();
    await guest.settled();
    await guest.press(words.saveForLater);
    assert.equal(server.stored?.note, "E");
  });

  for (const saved of [true, false])
    it(`keeps an independent list through later edits and counts duplicates, saved=${saved}`, async () => {
      const server = hum();
      const ring = (quantity: number) => ({ name: "Packing ring", quantity });
      const bolt = { name: "Bolt", quantity: 1 };
      server.write({ parts_used: [bolt] });
      const guest = await open(server);
      guest.removePart("Bolt", 1);
      await guest.press(words.addPart);
      guest.part(words.partNameLabel(1), "Packing ring");
      guest.part(words.quantityLabel(1), "4");
      guest.note(NOTE);
      server.write({ note: "Staff", parts_used: [bolt, ring(5)] });
      guest.ask();
      await guest.settled();
      assert.deepEqual(guest.partNames(), ["Packing ring", "Packing ring"]);
      const tick = () => guest.consent();
      guest.choice("note").onChange();
      guest.choice("parts_used").onChange();
      assert.equal(guest.control(words.saveForLater).disabled, true);
      tick()?.onChange(true);
      assert.equal(guest.control(words.saveForLater).disabled, false);
      const latest = [ring(7), ring(7), bolt];
      server.write({ parts_used: latest });
      guest.ask();
      await guest.settled();
      assert.equal(guest.choice("note").checked, true);
      assert.equal(guest.choice("parts_used").checked, false);
      assert.equal(tick()?.checked, false);
      assert.equal(
        guest.rows().filter((e) => e.props.children === "Packing ring × 7")
          .length,
        4,
      );
      assert.equal(guest.partValue(words.quantityLabel(1)), "5");
      guest.choice("parts_used", saved ? "saved" : "mine").onChange();
      if (!saved) tick()?.onChange(true);
      assert.equal(guest.control(words.saveForLater).disabled, false);
      assert.equal(server.attempts.length, 0);
      await guest.press(words.saveForLater);
      assert.deepEqual(
        server.stored?.parts_used,
        saved ? latest : [ring(5), ring(4)],
      );
      assert.equal(server.stored?.note, NOTE);
    });

  it("preserves No parts used through two staff changes", async () => {
    const server = hum();
    const guest = await open(server);
    await guest.press(words.noPartsUsed);
    for (const quantity of [1, 2]) {
      server.write({ parts_used: [{ name: "Oil", quantity }] });
      guest.ask();
      await guest.settled();
      assert.deepEqual(guest.partNames(), []);
      assert.ok(
        !guest
          .rows()
          .some(
            (e) =>
              e.type === "button" &&
              [e.props.children].flat().includes(words.noPartsUsed),
          ),
      );
      assert.ok(
        guest
          .rows()
          .some((e) =>
            [e.props.children].flat().includes("No parts used, not saved"),
          ),
      );
      assert.ok(
        guest
          .rows()
          .some((e) => e.props.children === "Saved parts this leaves out"),
      );
      assert.equal(guest.control(words.addPart).disabled, false);
      assert.equal(guest.choice("parts_used").checked, false);
      guest.choice("parts_used").onChange();
    }
    await guest.press(words.saveForLater);
    assert.deepEqual(server.stored?.parts_used, []);
  });

  it("never sends repeated edits over a hidden staff answer without a choice", async () => {
    const { server, supplied } = guardedHum();
    const guest = await open(server);
    guest.note("A");
    server.write({ note: "Staff inspection" });
    guest.ask();
    await guest.settled();
    for (const letter of "ABCDE") {
      guest.note(letter);
      await guest.press(words.saveForLater);
    }
    assert.equal(supplied.length, 0);
    assert.equal(guest.shows.note, "E");
    assert.equal(server.stored?.note, "Staff inspection");
  });

  it("requires a read after losing a conflict save reply without sending on Check again", async () => {
    const { server, outcomes, supplied } = guardedHum();
    const guest = await open(server);
    guest.note("Guest typing");
    server.write({ note: "Staff inspection" });
    guest.ask();
    await guest.settled();
    guest.choice("note").onChange();
    outcomes.push("drop");
    await guest.press(words.saveForLater);
    assert.equal(guest.control(words.saveForLater).disabled, true);
    assert.equal(guest.control(words.complete).disabled, true);
    server.fail.detail = DOWN;
    await guest.press("Check again");
    assert.equal(guest.control(words.saveForLater).disabled, true);
    await guest.press("Check again");
    assert.equal(guest.shows.note, "Guest typing");
    assert.equal(supplied.length, 1);
    assert.equal(guest.control(words.saveForLater).disabled, false);
    await guest.press(words.saveForLater);
    assert.equal(server.stored?.note, "Guest typing");
  });

  it("recognizes the earlier note after a dropped revision and a staff Cause edit", async () => {
    const { server, outcomes, supplied } = guardedHum();
    const guest = await open(server);
    outcomes.push("commit-and-lose", "drop");
    guest.note("A");
    await guest.press(words.saveForLater);
    server.write({ cause: wear });
    guest.note("B");
    server.fail.detail = DOWN;
    await guest.press(words.saveForLater);
    guest.note("C");
    await guest.press(words.saveForLater);
    assert.equal(server.stored?.note, "A");
    assert.equal(guest.shows.cause, "wear");
    assert.equal(guest.shows.note, "C");
    await guest.press(words.saveForLater);
    assert.equal(server.stored?.note, "C");
    assert.deepEqual(server.stored?.cause, wear);
    assert.equal(supplied.length, 4);
  });

  for (const change of ["append", "quantity", "duplicate"]) {
    it(`replays only edits after the lost rename when staff change parts: ${change}`, async () => {
      const { server, outcomes } = guardedHum();
      const kit = { name: "Seal kit", quantity: 2 };
      const oil = { name: "Oil", quantity: 1 };
      const gasket = { name: "Gasket", quantity: 1 };
      server.write({ parts_used: [{ name: "Seal", quantity: 2 }] });
      const guest = await open(server);
      guest.part(words.partNameLabel(1), " Seal kit ");
      outcomes.push("commit-and-lose");
      await guest.press(words.saveForLater);
      const additions = change === "duplicate" ? [kit, oil] : [oil];
      for (const [i, row] of additions.entries()) {
        await guest.press(words.addPart);
        guest.part(words.partNameLabel(i + 2), row.name);
        guest.part(words.quantityLabel(i + 2), String(row.quantity));
      }
      const staff =
        change === "quantity" ? [{ ...kit, quantity: 5 }] : [kit, gasket];
      server.write({ parts_used: staff });
      await guest.press(words.saveForLater);
      assert.deepEqual(server.stored?.parts_used, staff);
      assert.equal(guest.choice("parts_used").checked, false);
      const expected = [...staff, ...additions];
      assert.deepEqual(
        guest.partNames().map((name, i) => ({
          name: name.trim(),
          quantity: Number(guest.partValue(words.quantityLabel(i + 1))),
        })),
        expected,
      );
      guest.choice("parts_used").onChange();
      if (change === "duplicate") {
        assert.equal(guest.control(words.saveForLater).disabled, true);
        guest.consent()?.onChange(true);
      }
      await guest.press(words.saveForLater);
      assert.deepEqual(server.stored?.parts_used, expected);
    });
  }

  for (const moved of [false, true]) {
    it(`restores focus lost to a disabled Save only when focus stayed, moved=${moved}`, async () => {
      const server = hum();
      const guest = await open(server);
      guest.note(NOTE);
      const body = {};
      const button = {
        id: guest.control(words.saveForLater).id,
        focus: (options?: FocusOptions) => {
          // A scroll could put Cancel under a finger still on the button.
          assert.equal(options?.preventScroll, true);
          Object.assign(document, { activeElement: button });
        },
      };
      const elsewhere = {};
      Object.assign(document, { body, activeElement: button });
      server.works.editCloseOut = async () => {
        Object.assign(document, { activeElement: moved ? elsewhere : body });
        return DOWN;
      };
      await guest.press(words.saveForLater);
      assert.ok(guest.alert());
      assert.equal(document.activeElement, moved ? elsewhere : button);
    });
  }

  it("keeps the revised draft on reopening over the first committed note", async () => {
    const { server, outcomes } = guardedHum();
    const guest = await open(server);
    guest.note(NOTE);
    outcomes.push("commit-and-lose", "drop");
    await guest.press(words.saveForLater);
    guest.note(`${NOTE} twice`);
    await guest.press(words.saveForLater);
    guest.leave();
    await guest.reopen();
    assert.equal(guest.shows.note, `${NOTE} twice`);
    await guest.press(words.saveForLater);
    assert.equal(server.stored?.note, `${NOTE} twice`);
  });

  it("rebases identical row origins when the revision never reached Hum", async () => {
    const { server, outcomes } = guardedHum();
    const guest = await open(server);
    const add = async (row: number) => {
      await guest.press(words.addPart);
      guest.part(words.partNameLabel(row), "Seal kit");
      guest.part(words.quantityLabel(row), "2");
    };
    await add(1);
    outcomes.push("commit-and-lose", "drop");
    await guest.press(words.saveForLater);
    await add(2);
    await guest.press(words.saveForLater);
    guest.leave();
    await guest.reopen();
    assert.deepEqual(guest.partNames(), ["Seal kit", "Seal kit"]);
    await guest.press(words.saveForLater);
    const kit = { name: "Seal kit", quantity: 2 };
    assert.deepEqual(server.stored?.parts_used, [kit, kit]);
    assert.equal(server.patches.length, 2);
  });

  it("does not accept the earlier note over an unseen staff change to parts", async () => {
    const { server, outcomes } = guardedHum();
    const guest = await open(server);
    guest.note(NOTE);
    outcomes.push("commit-and-lose", "drop");
    await guest.press(words.saveForLater);
    guest.note(`${NOTE} twice`);
    server.hold = true;
    await guest.press(words.saveForLater);
    const staff = [{ name: "Oil", quantity: 1 }];
    server.write({ parts_used: staff });
    await guest.press(words.saveForLater);
    assert.equal(server.patches.length, 1);
    assert.equal(server.stored?.note, NOTE);
    assert.deepEqual(server.stored?.parts_used, staff);
    assert.ok(guest.alert());
    server.hold = false;
    for (const finish of server.waiting.splice(0)) finish();
    await guest.settled();
    assert.equal(guest.shows.note, `${NOTE} twice`);
  });

  it("allows manual retry through repeated drops while reads are held", async () => {
    const { server, outcomes, supplied } = guardedHum();
    const guest = await open(server);
    guest.note(NOTE);
    outcomes.push("commit-and-lose", "drop", "drop");
    await guest.press(words.saveForLater);
    server.hold = true;
    for (const suffix of ["twice", "again"]) {
      guest.note(`${NOTE} ${suffix}`);
      await guest.press(words.saveForLater);
      assert.ok(guest.alert());
      assert.equal(guest.control(words.saveForLater).disabled, false);
    }
    assert.ok(server.waiting.length);
    assert.equal(supplied.length, 3);
    assert.equal(server.patches.length, 1);
    server.hold = false;
    await guest.press(words.saveForLater);
    assert.equal(server.stored?.note, `${NOTE} again`);
    for (const finish of server.waiting.splice(0)) finish();
    await guest.settled();
    assert.equal(guest.shows.note, `${NOTE} again`);
    assert.equal(server.patches.length, 2);
    assert.equal(supplied.length, 4);
  });

  for (const early of [true, false])
    it(`matches a trimmed part while losing the reply, early read=${early}`, async () => {
      const { server } = guardedHum();
      const retry = server.works.editCloseOut;
      let finish!: (answer: Answer) => void;
      const kit = { name: "Seal kit", quantity: 2 };
      Object.assign(server.works, {
        async editCloseOut() {
          server.works.editCloseOut = retry;
          server.write({ parts_used: [kit] });
          return new Promise<Answer>((resolve) => {
            finish = resolve;
          });
        },
      });
      const guest = await open(server);
      await guest.press(words.addPart);
      guest.part(words.partNameLabel(1), " Seal kit ");
      guest.part(words.quantityLabel(1), "2");
      guest.tap(words.saveForLater);
      if (early) {
        guest.ask();
        await guest.settled();
      }
      finish(DOWN);
      await guest.settled();
      if (!early) {
        guest.ask();
        await guest.settled();
      }
      await guest.press(words.saveForLater);
      assert.deepEqual(server.stored?.parts_used, [kit]);
      assert.equal(server.patches.length, 0);
    });

  // The edited draft, original review and latest read alone cannot tell
  // which row was submitted before Oil was added.
  for (const reopen of [false, true])
    it(`preserves edits over a normalized lost save, reopened=${reopen}`, async () => {
      const server = hum();
      server.write({ parts_used: [{ name: "Seal", quantity: 2 }] });
      const guest = await open(server);
      guest.note(NOTE);
      guest.part(words.partNameLabel(1), " Seal kit ");
      server.fail.edit = DOWN;
      await guest.press(words.saveForLater);
      if (reopen) {
        guest.leave();
        await guest.reopen();
      }
      guest.note(`${NOTE} twice`);
      await guest.press(words.addPart);
      guest.part(words.partNameLabel(2), "Oil");
      guest.part(words.quantityLabel(2), "1");
      server.write({
        note: NOTE,
        parts_used: [{ name: "Seal kit", quantity: 2 }],
      });
      guest.ask();
      await guest.settled();
      assert.deepEqual(guest.partNames(), ["Seal kit", "Oil"]);
      assert.equal(guest.shows.note, `${NOTE} twice`);
      assert.equal(server.attempts.length, 1);
      await guest.press(words.saveForLater);
      assert.equal((server.reviews[1] as Props).note, NOTE);
      assert.deepEqual(server.stored?.parts_used, [
        { name: "Seal kit", quantity: 2 },
        { name: "Oil", quantity: 1 },
      ]);
    });

  it("settles a trimmed note on exact retry after a lost reply", async () => {
    const server = hum();
    const guest = await open(server);
    guest.note(`  ${NOTE}  `);
    server.fail.edit = DOWN;
    await guest.press(words.saveForLater);
    server.write({ note: NOTE });
    await guest.press(words.saveForLater);
    assert.equal(guest.shows.note, NOTE);
    assert.equal(unsavedDraft(), null);
  });

  it("keeps a normalized part once when staff change another field after a lost reply", async () => {
    const server = hum();
    const guest = await open(server);
    await guest.press(words.addPart);
    guest.part(words.partNameLabel(1), " Seal kit ");
    guest.part(words.quantityLabel(1), "2");
    server.fail.edit = DOWN;
    await guest.press(words.saveForLater);
    server.write({
      note: "Staff inspection",
      parts_used: [{ name: "Seal kit", quantity: 2 }],
    });
    guest.ask();
    await guest.settled();
    assert.deepEqual(guest.partNames(), ["Seal kit"]);
    assert.equal(guest.shows.note, "Staff inspection");
    guest.problem("noisy");
    await guest.press(words.saveForLater);
    assert.deepEqual(Object.keys(server.attempts[1] ?? {}), ["problem"]);
  });

  it("carries the review into a pending save reopened over a hidden staff note", async () => {
    const server = hum();
    const guest = await open(server);
    guest.note(NOTE);
    server.write({ note: "Staff inspection" });
    guest.ask();
    await guest.settled();
    guest.choice("note").onChange();
    const { answer } = await submitAndLeave(server, guest);
    await guest.reopen();
    assert.equal(guest.shows.note, NOTE);
    await answer({
      ok: false,
      error: { error: "work_order_closeout_changed" },
    });
    assert.equal(guest.shows.note, NOTE);
    server.fail.edit = {
      ok: false,
      error: { error: "work_order_closeout_changed" },
    };
    await guest.press(words.saveForLater);
    assert.deepEqual(
      server.reviews.map((r) => (r as Props).note),
      ["Staff inspection", "Staff inspection"],
    );
    assert.equal(server.stored?.note, "Staff inspection");
  });

  it("keeps the submitted note visible over staff changes and recovers it once", async () => {
    const { server, guest, answer } = await left();
    server.write({ problem: { key: "noisy", text: "Noisy" } });
    await guest.reopen();
    assert.deepEqual(guest.shows, SAVED);
    await answer({
      ok: false,
      error: { error: "work_order_closeout_changed" },
    });
    assert.deepEqual(guest.shows, SAVED);
    assert.equal(guest.choice("problem").checked, false);
    guest.choice("problem", "saved").onChange();
    assert.equal(server.attempts.length, 1);
    await guest.press(words.saveForLater);
    assert.equal(server.patches.length, 1);
    assert.ok(!("problem" in (server.patches[0] ?? {})));
  });

  for (const failure of [
    DOWN,
    { ok: false, error: { error: "server_error", status: 503 } },
  ])
    it(`releases a failed save while its detail reread is outstanding: ${failure.error?.error}`, async () => {
      const { server, guest, answer } = await left();
      await guest.reopen();
      server.hold = true;
      await answer(failure);
      assert.equal(server.waiting.length, 1);
      assert.deepEqual(guest.shows, SAVED);
      assert.ok(guest.alert(), "show the failure before the GET settles");
      assert.equal(guest.control(words.saveForLater).disabled, false);
      assert.equal(server.attempts.length, 1);
      server.hold = false;
      server.waiting.shift()?.(DOWN);
      await guest.settled();
      assert.equal(guest.control(words.saveForLater).disabled, false);
      assert.ok(guest.alert());
      assert.deepEqual(guest.shows, SAVED);
    });

  it("hides recovered answers if the outstanding read finds access ended", async () => {
    const { server, guest, answer } = await left();
    await guest.reopen();
    server.hold = true;
    await answer(DOWN);
    assert.ok(guest.alert());
    assert.equal(guest.control(words.saveForLater).disabled, false);
    guest.note("Newer inspection");
    server.hold = false;
    server.waiting.shift()?.(GONE);
    await guest.settled();
    assert.ok(!guest.parts.includes("CloseOutEditor"));
    assert.ok(guest.parts.includes("Retry"));
    await guest.retry();
    assert.equal(guest.shows.note, "");
  });

  for (const success of [true, false])
    it(`a held read after ${success ? "success" : "failure"} cannot undo typing or duplicate a retried part`, async () => {
      const server = hum();
      const guest = await open(server);
      guest.note(NOTE);
      await guest.press(words.addPart);
      guest.part(words.partNameLabel(1), "Seal");
      guest.part(words.quantityLabel(1), "2");
      const { answer } = await submitAndLeave(server, guest);
      await guest.reopen();
      server.hold = true;
      await answer(success ? undefined : DOWN);
      const release = server.waiting.shift();
      assert.ok(release);
      server.hold = false;
      assert.equal(guest.control(words.saveForLater).disabled, false);
      assert.equal(Boolean(guest.alert()), !success);
      assert.equal(guest.shows.note, NOTE);
      assert.deepEqual(guest.partNames(), ["Seal"]);
      assert.equal(guest.partValue(words.quantityLabel(1)), "2");
      assert.equal(server.attempts.length, 1);
      guest.note("Checked twice");
      if (!success) await guest.press(words.saveForLater);
      release();
      await guest.settled();
      assert.equal(guest.shows.note, "Checked twice");
      assert.deepEqual(guest.partNames(), ["Seal"]);
      assert.equal(unsavedDraft(), success ? "close-out" : null);
      assert.equal(server.attempts.length, success ? 1 : 2);
      assert.equal(server.patches.length, 1);
      assert.deepEqual(server.stored?.parts_used, [
        { name: "Seal", quantity: 2 },
      ]);
      assert.equal(server.stored?.note, success ? NOTE : "Checked twice");
    });

  it("keeps the original review when the held read finds a staff note under newer typing", async () => {
    const { server, guest, answer } = await left();
    await guest.reopen();
    server.write({ note: "Staff inspection" });
    server.hold = true;
    await answer(DOWN);
    assert.equal(guest.control(words.saveForLater).disabled, false);
    guest.note("Guest inspection");
    server.hold = false;
    server.waiting.shift()?.();
    await guest.settled();
    assert.equal(guest.shows.note, "Guest inspection");
    server.fail.edit = {
      ok: false,
      error: { error: "work_order_closeout_changed" },
    };
    await guest.press(words.saveForLater);
    assert.equal(server.attempts.length, 1);
    assert.equal(guest.choice("note").checked, false);
    guest.choice("note").onChange();
    await guest.press(words.saveForLater);
    assert.equal(server.attempts.length, 2);
    assert.equal((server.reviews[1] as Props).note, "Staff inspection");
    assert.equal(guest.shows.note, "Guest inspection");
    assert.equal(server.stored?.note, "Staff inspection");
  });

  for (const success of [true, false])
    it(`unlocks after late ${success ? "success" : "failure"} even when the reread fails`, async () => {
      const { server, guest, answer } = await left();
      await guest.reopen();
      assert.deepEqual(guest.shows, SAVED);
      assert.equal(guest.control(words.draft.saving).disabled, true);
      server.fail.detail = DOWN;
      await answer(success ? undefined : DOWN);
      assert.deepEqual(guest.shows, SAVED);
      assert.equal(guest.control(words.saveForLater).disabled, false);
      assert.equal(unsavedDraft(), success ? null : "close-out");
      assert.equal(server.attempts.length, 1);
      if (!success) {
        assert.ok(guest.alert());
        await guest.press(words.saveForLater);
      }
      assert.equal(server.patches.length, 1);
    });

  it("releases a rejected request and a rejected reread for a manual retry", async () => {
    const server = hum();
    const guest = await open(server);
    const edit = server.works.editCloseOut;
    const detail = server.works.detail;
    let reject = () => {};
    server.works.editCloseOut = () =>
      new Promise<Answer>((_, fail) => {
        reject = () => fail(new Error("offline"));
      });
    guest.note(NOTE);
    await guest.press(words.saveForLater);
    guest.leave();
    await guest.reopen();
    server.works.detail = async () => {
      throw new Error("offline");
    };
    reject();
    await guest.settled();
    assert.equal(guest.shows.note, NOTE);
    assert.ok(guest.alert());
    assert.equal(guest.control(words.saveForLater).disabled, false);
    server.works.editCloseOut = edit;
    server.works.detail = detail;
    await guest.press(words.saveForLater);
    assert.equal(server.stored?.note, NOTE);
  });

  it("never reveals a pending save before access or after access ends", async () => {
    const { server, guest, answer } = await left();
    server.hold = true;
    await guest.reopen();
    assert.ok(!guest.parts.includes("CloseOutEditor"));
    server.hold = false;
    server.waiting.shift()?.();
    await guest.settled();
    assert.equal(guest.shows.note, NOTE);
    server.fail.detail = DOWN;
    await answer(GONE);
    assert.ok(!guest.parts.includes("CloseOutEditor"));
    await guest.retry();
    assert.equal(guest.shows.note, "");
    assert.equal(guest.control(words.saveForLater).disabled, false);
  });

  for (const early of [false, true])
    it(`recovers a guest save reopened ${early ? "before" : "after"} failure`, async () => {
      const { server, guest, answer } = await left();
      if (early) await guest.reopen();
      await answer(DOWN);
      if (!early) await guest.reopen();
      assert.deepEqual(guest.shows, SAVED);
      assert.equal(server.stored, null);
      assert.equal(unsavedDraft(), "close-out");
      await guest.press(words.saveForLater);
      assert.equal(server.patches.length, 1);
      assert.equal(unsavedDraft(), null);
    });

  it("keeps newer typing, including an explicit clear, and takes concurrent server edits", async () => {
    const { server, guest, answer } = await left();
    await guest.reopen();
    server.write({ component: casing });
    await answer(DOWN);
    guest.note("New gasket");
    guest.problem("noisy");
    guest.problem("");
    assert.deepEqual(guest.shows, {
      ...SAVED,
      note: "New gasket",
      problem: "",
    });
    server.write({ component: null, cause: { key: "other", text: "Rust" } });
    guest.ask();
    await guest.settled();
    await guest.press(words.saveForLater);
    assert.deepEqual(server.patches, [{ note: "New gasket" }]);
  });

  it("recovers a submitted clear and forgets it on Cancel", async () => {
    const server = hum();
    server.write({ note: NOTE, component: casing });
    const guest = await open(server);
    guest.note("");
    guest.component("");
    server.queue = true;
    await guest.press(words.saveForLater);
    guest.leave();
    server.queue = false;
    server.fail.edit = DOWN;
    await server.requests.shift()?.process();
    await guest.reopen();
    assert.equal(guest.shows.note, "");
    assert.equal(guest.shows.component, "");
    await guest.press(words.cancel);
    guest.leave();
    await guest.reopen();
    assert.equal(guest.shows.note, NOTE);
    assert.equal(guest.shows.component, CASING);
  });

  for (const action of ["cancel", "save", "sign in", "lose access"])
    it(`ignores a late failure after a newer action: ${action}`, async () => {
      const { server, guest, answer } = await left(
        hum(),
        action === "cancel" || action === "save",
      );
      await guest.reopen(OTHER);
      assert.equal(guest.shows.note, "");
      guest.leave();
      if (action === "sign in") guest.signIn("g1");
      if (action === "lose access") server.allowed = false;
      await guest.reopen();
      if (action === "cancel") await guest.press(words.cancel);
      if (action === "save") {
        guest.note("New gasket");
        await guest.press(words.saveForLater);
      }
      await answer(DOWN);
      if (!server.allowed) assert.ok(!guest.parts.includes("CloseOutEditor"));
      server.allowed = true;
      guest.leave();
      await guest.reopen();
      assert.equal(guest.shows.note, action === "save" ? "New gasket" : "");
      assert.equal(guest.shows.problem, "");
    });

  for (const lost of [true, false])
    it(`reads back a successful save with a ${lost ? "lost" : "late"} answer`, async () => {
      const { server, guest, answer } = await left();
      await guest.reopen();
      if (lost)
        server.write({
          problem: leaking,
          cause: wear,
          component: casing,
          note: NOTE,
        });
      await answer(lost ? DOWN : undefined);
      assert.deepEqual(guest.shows, SAVED);
      assert.equal(unsavedDraft(), null);
      await guest.press(words.saveForLater);
      assert.equal(server.patches.length, lost ? 0 : 1);
    });

  it("recovers Complete's failed PATCH without retrying the move", async () => {
    const { server, guest, answer } = await left(hum(), true);
    await guest.reopen();
    await answer(DOWN);
    assert.deepEqual(guest.shows, SAVED);
    assert.equal(server.status, "in_progress");
    await guest.press(words.complete);
    assert.equal(server.patches.length, 1);
    assert.equal(server.status, "complete");
  });
});
