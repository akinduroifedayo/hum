import { mock } from "node:test";
import { defaultCloseOutSetting, type Role } from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";
import type { NativePlatform } from "@hum/tokens";
import * as store from "../src/work-orders/store.ts";
import { jobs, page, closeOut as sheet } from "./form-cases-1363-work.ts";
import { openForm } from "./form-exits-1363.ts";
import { heard } from "./phone-requests-1358-draw.ts";
import { answer, asked } from "./phone-settings-1361-draw.ts";
import { h } from "./render-bar.ts";
import { shellCase, shellNames } from "./shell-over-job-1725.ts";

// The shipped work order page and Close out over one phone's own store, as
// SignedIn hands them to it (#1725). A sync redraws it only when told to, so
// a test can press what was on screen before.

// The samples stop the clock as they load, and a real Hum answers this phone.
// The page's own tick stays stopped, or the tests never end, and a message
// leaves only when a test moves the clock, however slowly the test runs.
mock.timers.reset();
mock.timers.enable({ apis: ["setInterval", "setTimeout"] });

export async function jobOn(
  phone: { store: DeviceStore },
  id: string,
  who: {
    site: { id: string; code: string; name: string };
    person: { id: string; name: string };
    people: { id: string; name: string }[];
    roles: Role[];
    /** Whose voice note Hum drafted from; this person's unless told. */
    speaker?: string;
    /** What they may do here; everything unless told. */
    may?: (action: string) => boolean;
    /** The shipped shell opens the job, as from Work, and shows its messages. */
    shell?: true;
    shellProps?: Record<string, unknown>;
    /** More of what the phone holds for its work orders, read on each draw. */
    data?: () => object;
    fontScale?: number;
    /** Stand-ins over the page's own. */
    names?: Record<string, unknown>;
  },
  platform: NativePlatform = "ios",
) {
  const actor = { ...who.person, role: who.roles[0] ?? null };
  const work = () => store.workOrdersOf(phone.store, who.site.id, actor, []);
  type Write<K extends keyof typeof store> = (typeof store)[K] extends (
    device: DeviceStore,
    ...rest: infer Rest
  ) => unknown
    ? Rest
    : never;
  const closeOut = {
    ...(jobs.closeOut as object),
    listsKnown: true,
    setting: defaultCloseOutSetting,
    lateOf: () => false,
    ledger: () => [],
    components: (...a: Write<"componentsKnownOf">) =>
      store.componentsKnownOf(phone.store, ...a),
    shown: (order: string) => store.closeOutShown(phone.store, order),
    takes: (...a: Write<"takesConfirm">) =>
      store.takesConfirm(phone.store, ...a),
    unchanged: (...a: Write<"closeOutUnchanged">) =>
      store.closeOutUnchanged(phone.store, ...a),
    recordingOf: () => ({
      speaker: who.speaker ?? who.person.id,
      durationMs: 42_000,
      verifiedAt: null,
    }),
    draft: (order: string) => store.closeOutDraftShown(phone.store, order),
    dismissDraft: (...a: Write<"dismissCloseOutDraft">) =>
      store.dismissCloseOutDraft(phone.store, ...a),
    confirmDraft: (
      order: Write<"confirmCloseOutDraft">[0],
      expected: Write<"confirmCloseOutDraft">[3],
      reviewed: Write<"confirmCloseOutDraft">[4],
      edits: Write<"confirmCloseOutDraft">[1],
      standIn: Write<"confirmCloseOutDraft">[2],
    ) =>
      store.confirmCloseOutDraft(
        phone.store,
        order,
        edits,
        standIn,
        expected,
        reviewed,
      ),
    state: (order: Write<"closeOutStateOf">[0], now: string) =>
      store.closeOutStateOf(phone.store, order, [], now),
    save: (...a: Write<"saveCloseOut">) =>
      store.saveCloseOut(phone.store, ...a),
    complete: (
      order: Write<"completeWithCloseOut">[0],
      reviewed: Write<"completeWithCloseOut">[1],
      changes: Write<"completeWithCloseOut">[2],
      now: string,
      known: Write<"completeWithCloseOut">[5],
    ) =>
      store.completeWithCloseOut(
        phone.store,
        order,
        reviewed,
        changes,
        [],
        now,
        known,
      ),
    confirmTyped: (
      order: Write<"confirmWithCloseOut">[0],
      reviewed: Write<"confirmWithCloseOut">[1],
      changes: Write<"confirmWithCloseOut">[2],
      now: string,
      known: Write<"confirmWithCloseOut">[5],
    ) =>
      store.confirmWithCloseOut(
        phone.store,
        order,
        reviewed,
        changes,
        [],
        now,
        known,
      ),
    confirmFor: (...a: Write<"confirmCloseOutFor">) =>
      store.confirmCloseOutFor(phone.store, ...a),
  };
  const told: string[] = [];
  let onScreen = id;
  let left = 0;
  const drawn = page(undefined);
  const { CloseOutBlock: _, closeOutViewFor: __, ...names } = drawn.names;
  const props = () => ({
    ...drawn.props(() => {
      left += 1;
    }),
    open: { kind: "page", id: onScreen },
    onMessage: (text: string | null) => {
      if (text !== null) told.push(text);
    },
    data: {
      ...jobs,
      orders: work().orders,
      holds: work().holds,
      restorePending: phone.store.restorePending(),
      removed: (id: string) => store.workOrderRemoved(phone.store, id),
      personId: who.person.id,
      personName: who.person.name,
      roles: who.roles,
      ...(who.may ? { may: who.may } : {}),
      timeSheetOf: (order: string, now: string) =>
        store.timeSheetOf(phone.store, order, [], now),
      schedule: {
        ...jobs.schedule,
        people: who.people.map((p) => ({ ...p, roles: [], active: true })),
      },
      closeOut,
      ...who.data?.(),
    },
  });
  const record = {
    ...drawn,
    name: "WorkOrderScreens",
    change: async () => {},
    body: "",
    props,
    names: {
      ...names,
      ...sheet.names,
      CompleteBar: (bar: { onComplete: () => void; onButton: () => void }) => [
        h("Press", { label: "Slide", onPress: bar.onComplete }),
        h("Press", { label: "Complete", onPress: bar.onButton }),
      ],
    },
  };
  const form = who.shell
    ? {
        ...drawn,
        ...shellCase({
          site: who.site,
          person: who.person,
          roles: who.roles,
          job: id,
          workOrders: () => props().data,
        }),
        given: who.shellProps,
        start: async () => {},
        names: { ...record.names, ...shellNames(id), ...who.names },
      }
    : record;
  const look = { platform, fontScale: who.fontScale ?? 1 };
  let { screen, exits } = await openForm(form, look);
  const says = () => heard(screen.drawn());
  const find = (words: string) => {
    const line = says().find((said) => said.startsWith(`[${words}`));
    if (!line) throw new Error(`no ${words} in ${says().join(" | ")}`);
    return line.slice(1, line.lastIndexOf("]"));
  };
  return {
    says,
    drawn: () => screen.drawn(),
    /** Presses what is on screen, before the page hears of any sync. */
    press: (words: string) => screen.tap(find(words)),
    /** The page draws what the phone holds now. */
    refresh: (changes: Record<string, unknown> = {}) =>
      screen.with(
        who.shell ? { workOrders: props().data, ...changes } : props(),
      ),
    type: (label: string, text: string) => screen.type(label, text),
    /** Presses the last one drawn, as when Close out covers the page. */
    pressOnTop: (words: string) => screen.last(find(words)),
    /** A swipe down on iPhone, Back on Android. */
    goBack: async () => {
      const way =
        platform === "ios"
          ? "a swipe down or Back in its window"
          : "Android Back";
      const leave = exits()[way];
      if (!leave) throw new Error(`no ${way}`);
      leave();
      await screen.with({});
    },
    /** The person leaves the job, then opens it again from the list. */
    reopen: async () => {
      const before = left;
      await screen.tap(find("Back to Work orders"));
      if (left !== before + 1) throw new Error("the job is still open");
      ({ screen, exits } = await openForm(form, look));
    },
    /** The same page draws another job. */
    show: (order: string) => {
      onScreen = order;
      return screen.with(props());
    },
    /** The same page again, which has heard of no sync. */
    idle: (changes: Record<string, unknown> = {}) => screen.with(changes),
    /** What the page said since the last time this was asked. */
    told: () => told.splice(0),
    /** Answers the dialog that is open, as it was when it opened. */
    answer,
    asked: () => asked.length,
  };
}
