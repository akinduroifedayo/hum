import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { t } from "@hum/i18n/mobile";
import {
  type SessionView,
  type SimilarFix,
  type SimilarFixSummary,
  timeSheet,
} from "@hum/session";
import type { SyncedRow } from "@hum/sync";
import {
  DeviceStore,
  httpTransport,
  type Transport,
  TransportError,
} from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import type { Answer } from "../src/auth/api.ts";
import { signOut } from "../src/auth/copy.ts";
import * as machine from "../src/auth/machine.ts";
import { newProfile, type Profile } from "../src/auth/profile.ts";
import { phoneStorage } from "../src/auth/saved.ts";
import * as sessionLoss from "../src/auth/session-loss.ts";
import { addLocation } from "../src/locations/store.ts";
import { requestsCopy } from "../src/requests/copy.ts";
import { syncLane } from "../src/sync/lane.ts";
import { codeOf } from "../src/work-orders/model.ts";
import * as fixesModel from "../src/work-orders/similar-fixes.ts";
import * as model from "../src/work-orders/similar-summary.ts";
import { type WorkOrderNode, workOrdersOf } from "../src/work-orders/store.ts";
import { order } from "./phone-week-1359-samples.ts";
import { type Drawn, h, mount, standInHooks } from "./render-bar.ts";
import { similarSources, similarStandIns } from "./similar-fixes-draw.ts";

const SERVER = "https://hum.example.test";
const WRITTEN = "2026-08-20T07:58:00.000Z";
/** What each fixture's work took, and the lines a real Hum writes for two of them. */
const WORKED = 6 * 60_000;
const TEXT =
  "The same cause was recorded on 2 of 2 work orders. Work usually took about 6 min.";
const finished = "2026-08-12T10:00:00.000Z";

function job(n: number, extra: Partial<WorkOrderNode> = {}): WorkOrderNode {
  return {
    ...order(`40000000-0000-4000-8000-${String(n).padStart(12, "0")}`, {
      status: "closed",
      status_since: finished,
      title: "Belt slipping",
      code: `WO-${n}`,
      assignee_ids: ["reader"],
    }),
    sync: "synced",
    refusal: null,
    media: null,
    ...extra,
  };
}
const open = job(7, { status: "in_progress" });
const jobs = [job(2), job(1)];
const NOTES = { cause: "Worn roller", remedy: "Replaced roller" };
const fix = (w: WorkOrderNode, over: Partial<SimilarFix> = {}): SimilarFix => ({
  id: w.id,
  code: codeOf(w),
  problem: "Belt slipping",
  ...NOTES,
  parts: [],
  worked_ms: WORKED,
  completed_at: finished,
  other_asset: null,
  ...over,
});
const FIXES = jobs.map((w) => fix(w));

const written = (fixes = FIXES, text = TEXT): SimilarFixSummary => ({
  ai_on: true,
  ready: true,
  summary: {
    text,
    claims: [],
    counted: fixes.map(({ id }) => id),
    written_at: WRITTEN,
    fixes: structuredClone(fixes),
  },
});
const OFF: SimilarFixSummary = { ai_on: false, ready: false, summary: null };
/** AI is on, but the list has too little in common to say anything. */
const NOTHING_TO_SEND: SimilarFixSummary = {
  ai_on: true,
  ready: false,
  summary: null,
};
const UNWRITTEN: SimilarFixSummary = {
  ai_on: true,
  ready: true,
  summary: null,
};
const DOWN = "down";

function shelf(files = new Map<string, Map<string, string>>()) {
  return model.summaryShelf((name) => {
    const data = files.get(name) ?? new Map<string, string>();
    files.set(name, data);
    return {
      getItemSync: (key) => data.get(key) ?? null,
      setItemSync: (key, value) => void data.set(key, value),
      clearSync: () => data.clear(),
    };
  });
}
const SCOPE = {
  server: SERVER,
  personId: "reader",
  siteId: "site",
  access: "false/Technician",
};

const land = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
const words = (d: Drawn) =>
  d.parts
    .filter((p) => p.type === "HumText")
    .flatMap((p) => p.props.children)
    .join(" ");
const file = "work-orders/SimilarFixes.tsx";

interface SignedInProps {
  profile: Profile;
  onLost: (error: sessionLoss.LossReason) => Promise<void>;
  onSignOut: () => Promise<void>;
}
interface SignInProps {
  onSignedIn: (
    server: string,
    answer: { session: SessionView; token: string },
  ) => Promise<void>;
}
interface ChooseSiteProps {
  onChoose: (siteCode: string) => void;
  onSignOut: () => Promise<void> | undefined;
}

/**
 * What the shipped App stands on: a phone whose files and secure store outlive
 * a restart, with its real sign-in state, profile and token rules. Its screens
 * are stand-ins that hand a test the callbacks App gives them.
 */
function appOnPhone() {
  const disk = new Map<string, Map<string, string>>();
  const secure = new Map<string, string>();
  let profile: string | null = null;
  const storage = phoneStorage(
    {
      get: async (key) => secure.get(key) ?? null,
      set: async (key, value) => void secure.set(key, value),
      delete: async (key) => void secure.delete(key),
    },
    {
      get: () => profile,
      set: (text) => {
        profile = text;
      },
    },
  );
  let kept = shelf(disk);
  const at: {
    signedIn?: SignedInProps;
    signIn?: SignInProps;
    chooseSite?: ChooseSiteProps;
    sessionCheck?: SignedInProps["onLost"];
    alert?: { text: string; onPress?: () => Promise<void> }[];
  } = {};
  /** What sign-out waits for, when a test holds it. */
  const waits: { endPush?: Promise<void>; holdSignOut?: Promise<void> } = {};
  const says = (children: string) => h("HumText", { type: "body", children });
  const within = ({ children }: { children: unknown }) => children;
  const phone = {
    disk,
    secure,
    storage,
    at,
    waits,
    /** Whose kept approvals App forgot, in order (#1523). */
    approvalsCleared: [] as string[][],
    /** Whose first week list App forgot, in order (#1756). */
    firstWeeksForgotten: [] as string[][],
    /** Changes still to upload. */
    queued: 0,
    /** What Hum says when App asks once more why a session ended. */
    why: Promise.resolve<Answer<SessionView>>({ kind: "unreachable" }),
    open: ({ server, view, siteCode }: Profile) => {
      const site =
        view.sites.find(({ code }) => code === siteCode) ?? view.sites[0];
      assert.ok(site);
      return kept.open({
        server,
        personId: view.person.id,
        siteId: site.id,
        access: [Boolean(view.guest), ...site.roles].join("/"),
      });
    },
    /** Everything App.tsx imports, for a new process: only disks carry over. */
    launch() {
      kept = shelf(disk);
      for (const key of Object.keys(at)) delete at[key as keyof typeof at];
      return {
        ...machine,
        ...storage,
        loadSaved: storage.load,
        newProfile,
        signOut,
        phoneSummaries: kept,
        ...sessionLoss,
        phonePeople: { clear: () => {} },
        phoneCompliance: { clear: () => {} },
        phoneWeekPms: { clear: () => {} },
        phoneFirstWeek: {
          forgetList: (...who: string[]) => phone.firstWeeksForgotten.push(who),
        },
        phoneApprovals: {
          clear: (...who: string[]) => phone.approvalsCleared.push(who),
        },
        endPush: async () => waits.endPush,
        holdSignOut: async (who: Profile, token: string) => {
          await waits.holdSignOut;
          await storage.holdSignOut(who, token);
        },
        clearPushAccess: async () => {},
        authApi: () => ({
          signOut: async () => ({ kind: "ok" }),
          session: () => phone.why,
        }),
        openPhoneStore: () => ({ close: () => {} }),
        pendingOf: () => phone.queued,
        httpTransport: () => ({}),
        keepForReview: async () => {},
        credentialFetch: () => async () => assert.fail("App asked Hum"),
        devBuild: false,
        observeSession: (given: Pick<SignedInProps, "onLost">) => {
          at.sessionCheck = given.onLost;
          return { wake: () => {}, stop: () => {} };
        },
        checkSessionStatus: () => {},
        SESSION_STATUS_PATH: "",
        REQUEST_MS: 1000,
        humCloudUrl: SERVER,
        deviceId: async () => "phone",
        Alert: {
          alert: (_: string, __: string, buttons: typeof at.alert) => {
            at.alert = buttons;
          },
        },
        AppState: {
          currentState: "active",
          addEventListener: () => ({ remove: () => {} }),
        },
        Platform: { OS: "ios" },
        useFonts: () => [true, null],
        useHumAppearance: () => ({ scheme: "light", colors: {} }),
        Geist_400Regular: "",
        Geist_500Medium: "",
        Geist_600SemiBold: "",
        Geist_700Bold: "",
        GestureHandlerRootView: "View",
        SafeAreaProvider: within,
        ShellProvider: within,
        StatusBar: () => null,
        TokensSample: () => null,
        FirstRunScreen: () => null,
        CheckingSignIn: () => says("Checking"),
        SignInScreen: (given: SignInProps) => {
          at.signIn = given;
          return says("Sign in");
        },
        ChooseSiteScreen: (given: ChooseSiteProps) => {
          at.chooseSite = given;
          return says("Choose a site");
        },
      };
    },
  };
  return phone;
}

/** The phone's own screen, alone or inside the app, over a Hum that answers when a test says so. */
function phone(
  kept = shelf(),
  app?: ReturnType<typeof appOnPhone>,
  platform: "ios" | "android" = "ios",
) {
  const asked: {
    call: string;
    signal: AbortSignal;
    answer: (with_: SimilarFixSummary | "down") => Promise<void>;
  }[] = [];
  const ask = (call: string) => (_: string, signal: AbortSignal) =>
    new Promise((done) =>
      asked.push({
        call,
        signal,
        answer: (value) => {
          done(
            value === DOWN ? { kind: "unreachable" } : { kind: "ok", value },
          );
          return land();
        },
      }),
    );
  const api = {
    read: ask("read"),
    write: ask("write"),
  } as unknown as model.Summaries["api"];
  const summariesFor = (scope: Partial<model.SummaryScope> = {}) => ({
    api,
    open: () => kept.open({ ...SCOPE, ...scope }),
  });
  let list: SimilarFix[] | null = FIXES;
  let arrival = Promise.resolve<SimilarFix[] | undefined>(undefined);
  let reads = 0;
  const reader = async () => {
    reads++;
    const early = await arrival;
    if (early) return { kind: "ok", value: structuredClone(early) };
    if (!list) return { kind: "unreachable" };
    return { kind: "ok", value: structuredClone(list) };
  };
  const notes = new Map<string, typeof NOTES>(jobs.map((w) => [w.id, NOTES]));
  const opened: string[] = [];
  const data = {
    orders: [open, ...jobs],
    personId: "reader",
    roles: ["Technician"],
    may: () => true,
    guest: false,
    assets: [{ id: open.asset_id, asset_type_id: "belt", code: "C-14" }],
    assetTypes: [{ id: "belt", name: "Conveyor" }],
    places: [],
    timeZone: "UTC",
    timeSheetOf: () => ({
      ...timeSheet([], [], finished),
      worked_ms: WORKED,
      people: [{ person_id: "reader", total_ms: WORKED }],
    }),
    closeOut: {
      shown: (id: string) => {
        const own = notes.get(id);
        return own
          ? { cause: { text: own.cause }, remedy: { text: own.remedy } }
          : null;
      },
    },
    similar: {
      reader,
      completions: () => new Map<string, string>(),
      summaries: summariesFor(),
    },
  };
  const props = {
    data,
    order: open,
    reader,
    online: true,
    onRecordOpen: () => {},
    record: (id: string, close: () => void) => {
      opened.push(id);
      return h("Press", {
        testID: "record",
        label: "Close earlier work",
        onPress: close,
      });
    },
  };
  const announced: string[] = [];
  const listeners = new Set<(state: string) => void>();
  const AppState = {
    currentState: "active" as string | null,
    addEventListener: (_event: "change", listener: (state: string) => void) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
  const appState = (state: string) => {
    AppState.currentState = state;
    for (const listener of listeners) listener(state);
  };
  const AccessibilityInfo = {
    announceForAccessibility: (message: string) => announced.push(message),
  };
  const world = {
    platform,
    fontScale: 1,
    width: 320,
    sync: { kind: "synced", ago: "just-now" },
  } as const;
  // The app builds `data` again on every render.
  const own = () => ({ ...props, data: { ...data } });
  const start = () => {
    if (app) {
      let list: unknown;
      const view = mount(
        world,
        "../App.tsx",
        "App",
        {
          ...similarStandIns,
          AccessibilityInfo,
          ...app.launch(),
          // Stands in for the shell: the shipped list, for whom App says is in.
          SignedIn: (given: SignedInProps) => {
            app.at.signedIn = given;
            const [summaries] = standInHooks.useState(() => ({
              api,
              open: () => app.open(given.profile),
            }));
            const similar = { ...data.similar, summaries };
            return h(list, { ...props, data: { ...data, similar } });
          },
        },
        similarSources,
      );
      return {
        draw: () =>
          view
            .show((part) => {
              list = part("SimilarFixes");
              return {};
            })
            .at(-1) as Drawn,
        unmount: view.unmount,
      };
    }
    const view = mount(
      world,
      "../test/similar-fixes-probe.tsx",
      "SimilarFixes",
      { ...similarStandIns, AccessibilityInfo, AppState },
      similarSources,
    );
    return {
      draw: () => view.show(own).at(-1) as Drawn,
      unmount: view.unmount,
    };
  };
  let screen = start();
  const tap = (label: string) => {
    const part = screen
      .draw()
      .parts.find((p) => p.props.label === label || p.props.spoken === label);
    assert.ok(part, label);
    (part.props.onPress as () => void)();
  };
  return {
    announced,
    AppState,
    appState,
    listeners,
    asked,
    data,
    props,
    kept,
    notes,
    opened,
    summariesFor,
    tap,
    lists: (fixes: SimilarFix[]) => {
      list = fixes;
    },
    /** Hum can't be reached for the list. */
    fails: () => {
      list = null;
    },
    /** How often Hum was asked for the list. */
    reads: () => reads,
    /** Hum's next lists wait for the returned call, which can give them as they were then. */
    holdLists: () => {
      let release: (early?: SimilarFix[]) => void = () => {};
      arrival = new Promise((done) => {
        release = (early) => {
          arrival = Promise.resolve(undefined);
          done(early);
        };
      });
      return release;
    },
    draw: () => screen.draw(),
    text: () => words(screen.draw()),
    bars: () =>
      screen
        .draw()
        .parts.filter(
          (p) =>
            p.path.includes("/SummaryBars") &&
            p.props.accessibilityElementsHidden,
        ).length,
    unmount: () => {
      screen.unmount();
      screen.unmount();
    },
    /** Opens the screen of the list, as tapping the record's row does. */
    async show() {
      screen.draw();
      await land();
      const row = screen
        .draw()
        .parts.find((p) =>
          String(p.props.spoken).startsWith("Similar past fixes, "),
        );
      assert.ok(row);
      (row.props.onPress as () => void)();
      screen.draw();
      await land();
      return screen.draw();
    },
    /** The app closed and opened again: only what is on disk is left. */
    restart() {
      screen.unmount();
      screen.unmount();
      screen = start();
    },
  };
}

/** Fetches the lines, then loses the signal. */
async function fetched() {
  const p = phone();
  await p.show();
  await p.asked[0]?.answer(written());
  assert.match(p.text(), /The same cause/);
  p.props.online = false;
  return p;
}

/** Another work order over the same earlier work. */
const later = job(8, { status: "in_progress" });
/** One on another asset, and the earlier work there. */
const elsewhere = job(9, { status: "in_progress", asset_id: "other" });
const before = [
  job(5, { asset_id: "other" }),
  job(4, { asset_id: "other" }),
] as const;
const NOTED = before.map((w) => fix(w));
/** One work order is no pattern. */
const LONE = [fix(before[0])];
const BARE = before.map((w) =>
  fix(w, { cause: null, remedy: null, worked_ms: 0 }),
);

/** Opens a work order's list online while Hum gives these answers, then loses the signal. */
async function visit(
  p: ReturnType<typeof phone>,
  order: WorkOrderNode,
  list: SimilarFix[],
  answers: readonly (SimilarFixSummary | "down")[],
  after = 0,
) {
  p.data.orders = [open, later, elsewhere, ...jobs, ...before];
  p.props.order = order;
  p.props.online = true;
  p.lists(list);
  p.restart();
  const asked = p.asked.length;
  await p.show();
  for (const answer of answers) {
    mock.timers.tick(after);
    await p.asked.at(-1)?.answer(answer);
    p.draw();
  }
  assert.equal(p.asked.length - asked, answers.length);
  p.props.online = false;
}

/** What a work order's list says with no signal, after the app restarts. */
async function offline(p: ReturnType<typeof phone>, order = open) {
  p.props.order = order;
  p.restart();
  const text = words(await p.show());
  assert.match(text, /No signal .* Replaced roller/);
  return text;
}
const KEPT = /AI The same cause/;

beforeEach(() =>
  mock.timers.enable({
    apis: ["setTimeout", "Date"],
    now: Date.parse(WRITTEN),
  }),
);
afterEach(() => mock.timers.reset());

describe("online", () => {
  it("reads AI, then the words, then each listed code as a link and when, above the list", async () => {
    const p = phone();
    await p.show();
    assert.match(p.text(), /Replaced roller/, "the list doesn't wait");
    assert.equal(p.bars(), 0);
    await p.asked[0]?.answer(written());
    assert.equal(p.asked.length, 1, "nothing is asked of the AI");
    const shown = p.draw();
    assert.match(
      words(shown),
      /AI The same cause was recorded on 2 of 2 work orders\. Work usually took about 6 min\. From WO-2 WO-1 Written today, 07:58 Belt slipping/,
    );
    assert.ok(
      shown.parts.some(
        (part) =>
          part.props.accessible &&
          part.props.accessibilityLabel === `AI. ${TEXT}`,
      ),
    );
    const links = shown.parts.filter(
      (part) => part.type === "Press" && part.props.role === "link",
    );
    assert.deepEqual(
      links.map((part) => part.props.label),
      ["WO-2", "WO-1"],
    );
    assert.ok(links.every(({ node }) => node.getComputedHeight() >= 44));
    p.tap("WO-1");
    p.draw();
    assert.equal(p.opened.at(-1), jobs[1]?.id);
  });

  it("keeps the local list without asking for AI while the work order waits to sync", async () => {
    const p = phone();
    p.props.order = { ...open, version: 0 };
    p.data.orders = [p.props.order, ...jobs];
    const shown = words(await p.show());
    assert.match(shown, /Waiting to send/);
    assert.match(shown, /Replaced roller/);
    assert.equal(p.asked.length, 0);
  });

  it("asks nothing until the list is opened, or when nothing similar was found", async () => {
    const p = phone();
    p.draw();
    await land();
    p.draw();
    assert.equal(p.asked.length, 0);
    const none = phone();
    none.lists([]);
    assert.match(words(await none.show()), /No similar work finished yet/);
    assert.equal(none.asked.length, 0);
  });

  it("holds the place with two bars for three seconds at most, and drops a late answer", async () => {
    const p = phone();
    await p.show();
    mock.timers.tick(1000);
    await p.asked[0]?.answer(UNWRITTEN);
    assert.equal(p.bars(), 1);
    const bars = p
      .draw()
      .parts.find(
        (part) =>
          part.path.includes("/SummaryBars") &&
          part.props.accessibilityElementsHidden,
      );
    assert.equal(bars?.kids.length, 2);
    assert.deepEqual(
      p.asked.map(({ call }) => call),
      ["read", "write"],
    );
    mock.timers.tick(model.SUMMARY_WAIT_MS - 1001);
    assert.equal(p.bars(), 1);
    mock.timers.tick(1);
    assert.equal(p.bars(), 0);
    assert.ok(p.asked[1]?.signal.aborted);
    await p.asked[1]?.answer(written());
    assert.doesNotMatch(p.text(), /same cause/);
    p.props.online = false;
    assert.doesNotMatch(p.text(), /same cause/, "nor is it kept");
  });

  for (const [why, answers] of [
    ["AI is off", [OFF]],
    ["Hum can't be reached, or refuses", [DOWN]],
    ["the AI gives nothing", [UNWRITTEN, UNWRITTEN]],
    ["AI is switched off meanwhile", [UNWRITTEN, OFF]],
    ["the provider or signal drops meanwhile", [UNWRITTEN, DOWN]],
    ["they are of a list with other work", [written(FIXES.slice(1))]],
    [
      "they are of the same work as it read before",
      [written([fix(job(2)), fix(job(1), { cause: "Pulley out of line" })])],
    ],
  ] as const)
    it(`leaves the list as it is without AI when ${why}`, async () => {
      const plain = phone();
      plain.data.similar.summaries = undefined as never;
      const without = words(await plain.show());
      const p = phone();
      await p.show();
      for (const [at, answer] of answers.entries()) {
        p.draw();
        await p.asked[at]?.answer(answer);
      }
      assert.equal(p.text(), without);
      assert.equal(p.bars(), 0);
      assert.equal(p.asked.length, answers.length);
    });

  it("shows no words over a list the person can no longer see whole", async () => {
    const p = phone();
    await p.show();
    await p.asked[0]?.answer(written());
    p.data.orders = [open, ...jobs.slice(1)];
    assert.doesNotMatch(p.text(), /same cause/);
    await p.asked[1]?.answer(written());
    assert.doesNotMatch(p.text(), /same cause/);
  });

  for (const [what, change] of [
    [
      "sign-in",
      (p) => {
        p.data.similar.summaries = p.summariesFor();
      },
    ],
    [
      "connection",
      (p) => {
        p.props.online = false;
      },
    ],
    [
      "role",
      (p) => {
        p.data.roles = ["Viewer"];
        p.data.similar.summaries = p.summariesFor({ access: "false/Viewer" });
      },
    ],
    [
      "work order",
      (p) => {
        p.props.order = job(8, { status: "in_progress", asset_id: "other" });
        p.data.orders = [p.props.order, open, ...jobs];
      },
    ],
    ["screen", (p) => p.unmount()],
  ] as [string, (p: ReturnType<typeof phone>) => void][])
    it(`drops an answer to the ${what} before`, async () => {
      const p = phone();
      await p.show();
      const before = p.asked[0];
      change(p);
      if (what !== "screen") p.draw();
      assert.ok(before?.signal.aborted);
      await before?.answer(written());
      if (what === "screen") p.restart();
      assert.doesNotMatch(p.text(), /same cause/);
      const scope = what === "role" ? { access: "false/Viewer" } : {};
      const held = fixesModel.heldFixes(p.data as never, open, finished);
      assert.equal(
        p.kept
          .open({ ...SCOPE, ...scope })
          .read(open.id, model.heldCopy(held, p.data.orders)),
        null,
      );
    });
});

describe("when the work it lists changes on the phone", () => {
  type Phone = ReturnType<typeof phone>;
  const reopened = job(2, { status: "in_progress", version: 9 });
  const ONLY = [fix(job(1))];
  /** The phone's store after a write or a sync. */
  const holds = (p: Phone, ...orders: WorkOrderNode[]) => {
    p.data.orders = [open, ...orders];
  };

  for (const when of ["shown", "being read", "being written"] as const)
    it(`drops a reopened work order and lines ${when}, and asks Hum for the list again`, async () => {
      const p = phone();
      await p.show();
      if (when !== "being read")
        await p.asked[0]?.answer(when === "shown" ? written() : UNWRITTEN);
      if (when === "shown") assert.match(p.text(), KEPT);
      if (when === "being written") assert.equal(p.bars(), 1);
      const asked = p.asked.length;
      const release = p.holdLists();
      holds(p, reopened, job(1));
      const text = p.text();
      assert.match(text, /^Similar past fixes {3}1 .*WO-1/);
      assert.doesNotMatch(text, /WO-2|same cause/);
      assert.equal(p.bars(), 0);
      if (when !== "shown") {
        assert.ok(p.asked.at(-1)?.signal.aborted);
        await p.asked.at(-1)?.answer(written());
        assert.doesNotMatch(p.text(), /WO-2|same cause/);
      }
      assert.equal(
        p.asked.length,
        asked,
        "none are asked for over an old list",
      );
      p.lists(ONLY);
      release();
      await land();
      assert.doesNotMatch(p.text(), /WO-2|same cause/);
      assert.equal(p.reads(), 2);
      await p.asked.at(-1)?.answer(NOTHING_TO_SEND);
      p.draw();
      await land();
      assert.equal(p.reads(), 2, "once it has settled it asks no more");
      p.props.online = false;
      assert.doesNotMatch(p.text(), /WO-2|same cause/);
      p.restart();
      assert.doesNotMatch(words(await p.show()), /WO-2|same cause/);
      p.props.online = true;
      p.restart();
      assert.doesNotMatch(words(await p.show()), /WO-2|same cause/);
    });

  it("lists it again with its lines once it is closed again", async () => {
    const p = await fetched();
    p.props.online = true;
    p.draw();
    await land();
    await p.asked.at(-1)?.answer(written());
    p.lists(ONLY);
    holds(p, reopened, job(1));
    p.draw();
    await land();
    await p.asked.at(-1)?.answer(NOTHING_TO_SEND);
    assert.doesNotMatch(p.text(), /WO-2|same cause/);
    p.lists(FIXES);
    holds(p, job(2, { version: 10 }), job(1));
    assert.doesNotMatch(p.text(), /same cause/);
    await land();
    assert.match(p.text(), /WO-2/);
    assert.doesNotMatch(p.text(), /same cause/, "not the lines from before");
    await p.asked.at(-1)?.answer(written());
    assert.match(p.text(), /AI The same cause.* From WO-2 WO-1 /);
  });

  it("drops a list that was still on its way when a source was reopened", async () => {
    const p = phone();
    const release = p.holdLists();
    await p.show();
    holds(p, reopened, job(1));
    p.draw();
    assert.equal(p.reads(), 1, "one request at a time");
    p.lists(ONLY);
    release(FIXES);
    await land();
    assert.doesNotMatch(p.text(), /WO-2/);
    await land();
    assert.equal(p.reads(), 2);
    assert.equal(p.asked.length, 1, "lines only over the new list");
  });

  it("asks once more, not once for each change, however many arrive meanwhile", async () => {
    const p = phone();
    await p.show();
    const release = p.holdLists();
    for (let version = 20; version < 30; version++) {
      holds(p, job(2, { version }), job(1));
      p.draw();
      await land();
    }
    assert.equal(p.reads(), 2);
    release();
    await land();
    p.draw();
    await land();
    p.draw();
    await land();
    assert.equal(p.reads(), 3);
    assert.equal(p.asked.length, 2);
  });

  for (const [what, change] of [
    ["was removed", (p) => holds(p, job(1))],
    [
      "was cancelled",
      (p) => holds(p, job(2, { status: "cancelled", version: 9 }), job(1)),
    ],
    ["left the site", (p) => holds(p, job(2, { site_id: "second" }), job(1))],
  ] as [string, (p: Phone) => void][])
    it(`drops one that ${what}`, async () => {
      const p = phone();
      await p.show();
      await p.asked[0]?.answer(written());
      change(p);
      p.lists(ONLY);
      assert.doesNotMatch(p.text(), /WO-2|same cause/);
      await land();
      assert.match(p.text(), /WO-1/);
      assert.equal(p.reads(), 2);
    });

  for (const when of ["shown", "being read", "on its way"] as const)
    it(`sends a corrected close-out before it asks again, over a list ${when}`, async () => {
      const p = phone();
      let synced = () => {};
      let syncs = 0;
      Object.assign(p.data.similar, {
        sync: () => {
          syncs++;
          return new Promise<boolean>((done) => {
            synced = () => done(true);
          });
        },
      });
      const release = when === "on its way" ? p.holdLists() : () => {};
      await p.show();
      if (when === "shown") await p.asked[0]?.answer(written());
      p.notes.set(job(2).id, { ...NOTES, cause: "Pulley loose" });
      holds(p, ...jobs);
      p.draw();
      release();
      await land();
      assert.doesNotMatch(p.text(), /same cause/);
      await p.asked[0]?.answer(written());
      assert.doesNotMatch(p.text(), /same cause/);
      assert.deepEqual([syncs, p.reads()], [1, 1]);
      const corrected = [fix(job(2), { cause: "Pulley loose" }), fix(job(1))];
      p.lists(corrected);
      synced();
      await land();
      assert.match(p.text(), /Pulley loose/);
      assert.equal(p.reads(), 2);
      await p.asked.at(-1)?.answer(written(corrected, "Fresh lines."));
      assert.match(p.text(), /AI Fresh lines\./);
      assert.equal(syncs, 1);
    });

  describe("a correction that doesn't reach Hum", () => {
    /** A phone whose syncs end when a test says so, its list and lines shown. */
    const correcting = async (platform: "ios" | "android" = "ios") => {
      const p = phone(shelf(), undefined, platform);
      const syncs: {
        trigger: string | undefined;
        signal: AbortSignal;
        end: (sent: boolean | null) => Promise<void>;
      }[] = [];
      Object.assign(p.data.similar, {
        sync: (signal: AbortSignal, trigger?: string, onFailure?: () => void) =>
          new Promise<boolean | null>((done) => {
            const end = (sent: boolean | null) => {
              if (sent === false && !signal.aborted) onFailure?.();
              done(sent);
              return land();
            };
            syncs.push({ trigger, signal, end });
          }),
      });
      await p.show();
      await p.asked[0]?.answer(written());
      assert.match(p.text(), KEPT);
      const correct = (cause: string) => {
        p.notes.set(job(2).id, { ...NOTES, cause });
        holds(p, job(2, { details_unsent: true }), job(1));
        p.draw();
      };
      const arrives = async () => {
        holds(p, ...jobs);
        p.draw();
        await land();
      };
      const still = async () => {
        for (let i = 0; i < 4; i++) {
          p.draw();
          await land();
        }
        return p.text();
      };
      return { p, syncs, correct, arrives, still };
    };

    it("offers Try again once, tries only when tapped, and brings no old lines back", async () => {
      const { p, syncs, correct, still } = await correcting();
      correct("Pulley loose");
      const failureText = "Couldn’t look for similar work";
      const before = p.draw().parts;
      const survivor = (part: Drawn["parts"][number]) =>
        part.type === "Press" && String(part.props.label).includes("WO-1.");
      const rowBefore = before.find(survivor);
      assert.ok(rowBefore);
      assert.deepEqual(p.announced, []);
      await syncs[0]?.end(false);
      const failed = await still();
      const after = p.draw().parts;
      const notice = after.find((part) => part.props.children === failureText);
      assert.ok(notice);
      const slot = before.find((part) => part.path === notice.path);
      assert.ok(slot, "the refusal updates a mounted paragraph");
      const hidden = before.find(
        (part) =>
          part.kids.includes(slot.node) && part.props.collapsable === false,
      );
      assert.ok(hidden?.props.accessibilityElementsHidden);
      assert.equal(hidden.node.getComputedHeight(), 0);
      const visible = after.find((part) => part.path === hidden.path);
      assert.ok(visible && !visible.props.accessibilityElementsHidden);
      assert.ok(visible.node.getComputedHeight() > 0);
      const retry = after.find((part) => part.props.label === "Try again");
      const rowAfter = after.find(survivor);
      assert.ok(retry && rowAfter);
      assert.ok(visible.kids.includes(notice.node));
      assert.ok(visible.kids.includes(retry.node));
      assert.equal(rowAfter.path, rowBefore.path);
      assert.equal(rowAfter.props.label, rowBefore.props.label);
      assert.ok(after.indexOf(notice) < after.indexOf(retry));
      assert.ok(after.indexOf(retry) < after.indexOf(rowAfter));
      assert.deepEqual(p.announced, [failureText]);
      assert.match(failed, /Couldn’t look/);
      assert.doesNotMatch(failed, /same cause/);
      assert.deepEqual([syncs.length, p.reads(), p.asked.length], [1, 1, 1]);
      p.tap("Try again");
      assert.doesNotMatch(await still(), /Couldn’t look|same cause/);
      await p.asked[0]?.answer(written());
      assert.deepEqual(
        syncs.map(({ trigger }) => trigger),
        ["sync", "try-again"],
      );
      await syncs[1]?.end(false);
      assert.match(await still(), /Couldn’t look/);
      assert.deepEqual([syncs.length, p.reads(), p.asked.length], [2, 1, 1]);
      assert.deepEqual(p.announced, [failureText, failureText]);
    });

    for (const [atSettlement, atRender] of [
      ["background", "background"],
      ["inactive", "inactive"],
      ["background", "active"],
      ["active", "inactive"],
      [null, "active"],
    ] as const)
      it(`keeps a refusal silent with AppState ${atSettlement} at settlement and ${atRender} at render`, async () => {
        const { p, syncs, correct, still } = await correcting();
        const failureText = "Couldn’t look for similar work";
        correct("Pulley loose");
        assert.equal(syncs.length, 1);
        p.AppState.currentState = atSettlement;
        await syncs[0]?.end(false);
        p.AppState.currentState = atRender;
        assert.match(await still(), /Couldn’t look.*Belt slipping/);
        assert.deepEqual(p.announced, []);

        p.AppState.currentState = "active";
        assert.match(await still(), /Couldn’t look/);
        assert.deepEqual(p.announced, []);

        p.tap("Try again");
        await still();
        assert.equal(syncs.length, 2);
        await syncs[1]?.end(false);
        assert.match(await still(), /Couldn’t look/);
        assert.deepEqual(p.announced, [failureText]);
      });

    it("keeps an unanswered sheet sync silent when a session check reconnects before commit", async () => {
      const p = phone();
      const store = DeviceStore.open(nodeSqliteDriver(":memory:"));
      assert.ok(addLocation(store, "site", "Line 3", null).ok);
      let pushes = 0;
      const offline = Promise.withResolvers<void>();
      const reconnected = Promise.withResolvers<void>();
      const lane = syncLane({
        store,
        transport: httpTransport({
          baseUrl: SERVER,
          token: () => "fixture-token",
          fetch: async (url) => {
            assert.equal(new URL(url).pathname, "/api/sync/push");
            if (++pushes === 1) throw new TypeError("signal lost");
            return Response.json({ error: "conflict" }, { status: 409 });
          },
        }),
        linkUp: true,
        active: true,
        onStatus: ({ connection, failureId }) => {
          p.props.online = connection === "online";
          if (!p.props.online) offline.resolve();
          if (p.props.online && failureId) reconnected.resolve();
        },
        onSynced: () => assert.fail("neither push succeeds"),
        onLost: () => assert.fail("the session is still valid"),
      });
      try {
        Object.assign(p.data.similar, { sync: fixesModel.fixSync(lane.sync) });
        await p.show();
        p.notes.set(job(2).id, { ...NOTES, cause: "Pulley loose" });
        holds(p, job(2, { details_unsent: true }), job(1));
        p.draw();
        await offline.promise;
        lane.serverAnswered();
        await reconnected.promise;
        assert.equal(pushes, 2);
        mock.timers.tick(1);
        await land();
        assert.match(p.text(), /Couldn’t look.*Belt slipping/);
        assert.deepEqual(p.announced, []);
      } finally {
        p.unmount();
        lane.retire();
        store.close();
      }
    });

    for (const when of ["before the timer", "before the effect"] as const)
      it(`drops a settled 409 when iOS leaves and resumes ${when}`, async () => {
        const p = phone();
        const store = DeviceStore.open(nodeSqliteDriver(":memory:"));
        assert.ok(addLocation(store, "site", "Line 3", null).ok);
        const lane = syncLane({
          store,
          transport: httpTransport({
            baseUrl: SERVER,
            token: () => "fixture-token",
            fetch: async (url) => {
              assert.equal(new URL(url).pathname, "/api/sync/push");
              return Response.json({ error: "conflict" }, { status: 409 });
            },
          }),
          linkUp: true,
          active: true,
          onStatus: () => {},
          onSynced: () => assert.fail("expected a refusal"),
          onLost: () => assert.fail("the session is still valid"),
        });
        try {
          let settled = Promise.withResolvers<void>();
          Object.assign(p.data.similar, {
            sync: fixesModel.fixSync((trigger, done) => {
              lane.sync(trigger, (success, kind) => {
                assert.equal(success, false);
                assert.equal(kind, "failed");
                done?.(success, kind);
                settled.resolve();
              });
            }),
          });
          await p.show();
          p.notes.set(job(2).id, { ...NOTES, cause: "Pulley loose" });
          holds(p, job(2, { details_unsent: true }), job(1));
          p.draw();
          await settled.promise;
          const leaveAndResume = () => {
            p.appState("inactive");
            p.appState("background");
            p.appState("active");
          };
          if (when === "before the timer") leaveAndResume();
          mock.timers.tick(1);
          await land();
          if (when === "before the effect") leaveAndResume();
          assert.match(p.text(), /Couldn’t look.*Belt slipping/);
          assert.deepEqual(p.announced, []);

          settled = Promise.withResolvers<void>();
          p.tap("Try again");
          p.draw();
          await settled.promise;
          mock.timers.tick(1);
          await land();
          assert.match(p.text(), /Couldn’t look.*Belt slipping/);
          const spoken = ["Couldn’t look for similar work"];
          assert.deepEqual(p.announced, spoken);
          leaveAndResume();
          leaveAndResume();
          assert.match(p.text(), /Couldn’t look.*Belt slipping/);
          assert.deepEqual(p.announced, spoken);
        } finally {
          p.unmount();
          lane.retire();
          store.close();
        }
        assert.equal(p.listeners.size, 0);
      });

    it("keeps a background refusal silent when its sync timer runs after resume", async () => {
      const p = phone();
      let finish: Parameters<Parameters<typeof fixesModel.fixSync>[0]>[1];
      Object.assign(p.data.similar, {
        sync: fixesModel.fixSync((_trigger, done) => {
          finish = done;
        }),
      });
      await p.show();
      p.notes.set(job(2).id, { ...NOTES, cause: "Pulley loose" });
      holds(p, job(2, { details_unsent: true }), job(1));
      p.draw();
      assert.ok(finish);
      p.AppState.currentState = "background";
      finish(false, "failed");
      p.AppState.currentState = "active";
      mock.timers.tick(1);
      await land();
      assert.match(p.text(), /Couldn’t look.*Belt slipping/);
      assert.deepEqual(p.announced, []);
    });

    it("drops speech when the sheet closes and reopens after settlement", async () => {
      const { p, syncs, correct, still } = await correcting();
      correct("Pulley loose");
      const header = p
        .draw()
        .parts.find(({ props }) => props.cancel === "Close");
      assert.ok(header);
      assert.equal(p.listeners.size, 1);
      // The sheet closes before the settled request reaches the speech effect.
      void syncs[0]?.end(false);
      (header.props.onClose as () => void)();
      p.draw();
      assert.equal(p.listeners.size, 0);
      await p.show();
      assert.match(await still(), /Couldn’t look.*Belt slipping/);
      assert.deepEqual(p.announced, []);
    });

    it("delivers a foreground refusal once across a wall clock change", async () => {
      const { p, syncs, correct, still } = await correcting();
      correct("Pulley loose");
      await syncs[0]?.end(false);
      mock.timers.setTime(Date.now() - 60_000);
      assert.match(await still(), /Couldn’t look.*Belt slipping/);
      assert.deepEqual(p.announced, ["Couldn’t look for similar work"]);
    });

    it("does not replay a failure that settled under an earlier record", async () => {
      const { p, syncs, correct, still } = await correcting();
      const failureText = "Couldn’t look for similar work";
      correct("Pulley loose");
      await syncs[0]?.end(false);
      assert.match(await still(), /Couldn’t look/);
      p.tap("Try again");
      const survivor = p
        .draw()
        .parts.find(
          ({ type, props }) =>
            type === "Press" && String(props.label).includes("WO-1."),
        );
      assert.ok(survivor);
      p.tap(String(survivor.props.label));
      await still();
      await syncs[1]?.end(false);
      await still();
      assert.deepEqual(p.announced, [failureText]);
      p.tap("Close earlier work");
      assert.match(await still(), /Couldn’t look/);
      assert.deepEqual(p.announced, [failureText]);
      p.tap("Try again");
      await still();
      await syncs[2]?.end(false);
      assert.match(await still(), /Couldn’t look/);
      assert.deepEqual(p.announced, [failureText, failureText]);
    });

    it("keeps Retry before the surviving button on Android without posting a speech event", async () => {
      const { p, syncs, correct } = await correcting("android");
      assert.equal(p.listeners.size, 0);
      correct("Pulley loose");
      await syncs[0]?.end(false);
      const labels = p
        .draw()
        .parts.filter(({ type }) => type === "Press")
        .map(({ props }) => String(props.label))
        .filter((label) => label === "Try again" || label.includes("WO-1."));
      assert.deepEqual(
        labels.map((label) => label.split(" WO-1.")[0]),
        ["Try again", "Belt slipping."],
      );
      assert.deepEqual(p.announced, []);
    });

    it("preserves visual retry when a sync was skipped without announcing a failure", async () => {
      const { p, syncs, correct, still } = await correcting();
      correct("Pulley loose");
      await syncs[0]?.end(null);
      assert.match(await still(), /Couldn’t look/);
      assert.deepEqual(p.announced, []);
      p.tap("Try again");
      await still();
      await syncs[1]?.end(false);
      assert.match(await still(), /Couldn’t look/);
      assert.deepEqual(p.announced, ["Couldn’t look for similar work"]);
    });

    it("ignores a refusal that arrives after the record unmounts", async () => {
      const { p, syncs, correct } = await correcting();
      correct("Pulley loose");
      p.unmount();
      assert.ok(syncs[0]?.signal.aborted);
      await syncs[0]?.end(false);
      assert.deepEqual(p.announced, []);
    });

    it("asks once more by itself when the correction gets there later", async () => {
      const { p, syncs, correct, arrives, still } = await correcting();
      correct("Pulley loose");
      await syncs[0]?.end(false);
      await still();
      const corrected = [fix(job(2), { cause: "Pulley loose" }), fix(job(1))];
      p.lists(corrected);
      await arrives();
      await syncs[1]?.end(true);
      await still();
      assert.deepEqual([syncs.length, p.reads(), p.asked.length], [2, 2, 2]);
      await p.asked[1]?.answer(written(corrected, "Fresh lines."));
      assert.match(await still(), /AI Fresh lines\./);
    });

    it("shows none while a newer correction waits, though the sync before it worked", async () => {
      const { p, syncs, correct, arrives, still } = await correcting();
      correct("Pulley loose");
      correct("Pulley cracked");
      correct("Pulley missing");
      assert.equal(syncs.length, 1, "one at a time");
      assert.doesNotMatch(await still(), /Couldn’t look/);
      assert.deepEqual(p.announced, []);
      await syncs[0]?.end(true);
      assert.doesNotMatch(await still(), /same cause/);
      assert.deepEqual(p.announced, []);
      assert.deepEqual([syncs.length, p.reads(), p.asked.length], [1, 1, 1]);
      const corrected = [fix(job(2), { cause: "Pulley missing" }), fix(job(1))];
      p.lists(corrected);
      await arrives();
      await syncs[1]?.end(true);
      await still();
      await p.asked[1]?.answer(written(corrected, "Fresh lines."));
      assert.match(await still(), /AI Fresh lines\./);
      assert.deepEqual(p.announced, []);
      assert.deepEqual([syncs.length, p.reads(), p.asked.length], [2, 2, 2]);
    });

    it("sends it first when the signal comes back", async () => {
      const { p, syncs, correct, still } = await correcting();
      correct("Pulley loose");
      p.props.online = false;
      assert.doesNotMatch(await still(), /same cause/);
      assert.ok(syncs[0]?.signal.aborted);
      await syncs[0]?.end(false);
      assert.deepEqual(p.announced, []);
      p.props.online = true;
      assert.doesNotMatch(await still(), /same cause|Couldn’t look/);
      assert.deepEqual([syncs.length, p.reads()], [2, 1]);
      await syncs[1]?.end(false);
      assert.match(await still(), /Couldn’t look/);
      assert.equal(p.announced.length, 1);
      p.props.online = false;
      assert.doesNotMatch(await still(), /same cause/);
      p.props.online = true;
      await still();
      assert.deepEqual([syncs.length, p.reads()], [3, 1]);
    });

    it("keeps only current sources and no AI for another role while a correction waits", async () => {
      const { p, syncs, correct, arrives, still } = await correcting();
      correct("Pulley loose");
      await syncs[0]?.end(false);
      p.data.roles = ["Planner"];
      await still();
      const text = words(await p.show());
      assert.match(text, /WO-1/);
      assert.doesNotMatch(text, /WO-2|same cause/);
      assert.equal(p.asked.length, 1);
      const reads = p.reads();
      await arrives();
      await syncs[1]?.end(true);
      await still();
      assert.deepEqual([p.reads(), p.asked.length], [reads + 1, 2]);
    });
  });

  it("waits for a change to a listed work order to be sent before it shows lines", async () => {
    const p = phone();
    holds(p, job(2, { sync: "queued" }), job(1));
    await p.show();
    assert.equal(p.asked.length, 0);
    assert.match(p.text(), /WO-2/);
    holds(p, job(2, { version: 2 }), job(1));
    p.draw();
    await land();
    p.draw();
    await p.asked[0]?.answer(written());
    assert.match(p.text(), KEPT);
    assert.equal(p.reads(), 2);
  });

  it("asks again when newer work is finished, or another asset's type changes", async () => {
    const other = { code: "C-09", name: "Sorter" };
    const p = phone();
    const asset = { id: "other", asset_type_id: "belt", code: "C-09" };
    p.data.assets.push(asset);
    const typed = job(3, { asset_id: "other" });
    p.lists([...FIXES, fix(typed, { other_asset: other })]);
    holds(p, ...jobs, typed);
    await p.show();
    assert.match(p.text(), /WO-3/);
    p.lists(FIXES);
    p.data.assets = [
      p.data.assets[0] as typeof asset,
      { ...asset, asset_type_id: "pump" },
    ];
    p.draw();
    await land();
    assert.doesNotMatch(p.text(), /WO-3/);
    p.lists([fix(job(4)), ...FIXES]);
    holds(p, job(4), ...jobs, typed);
    p.draw();
    await land();
    assert.match(p.text(), /WO-4/);
    assert.equal(p.reads(), 3);
  });

  it("asks nothing again for work it could not list", async () => {
    const p = phone();
    p.data.assets.push({ id: "other", asset_type_id: "pump", code: "P-1" });
    await p.show();
    await p.asked[0]?.answer(written());
    for (const orders of [
      jobs.map((w) => ({ ...w })),
      [...jobs, job(5, { asset_id: "other" })],
      [...jobs, job(5, { status: "in_progress" })],
      [...jobs, job(5, { site_id: "second" })],
    ]) {
      holds(p, ...orders);
      p.draw();
      await land();
      assert.match(p.text(), KEPT);
    }
    assert.deepEqual([p.reads(), p.asked.length], [1, 1]);
  });

  it("drops one no longer assigned to a guest", async () => {
    const p = phone();
    Object.assign(p.data, { guest: true, roles: [] });
    await p.show();
    await p.asked[0]?.answer(written());
    assert.match(p.text(), KEPT);
    holds(p, job(2, { assignee_ids: [], version: 9 }), job(1));
    p.lists(ONLY);
    assert.doesNotMatch(p.text(), /WO-2|same cause/);
    await land();
    assert.match(p.text(), /WO-1/);
  });

  it("offers Try again when Hum can't be asked again", async () => {
    const p = phone();
    await p.show();
    await p.asked[0]?.answer(written());
    p.fails();
    holds(p, reopened, job(1));
    p.draw();
    await land();
    assert.match(p.text(), /Couldn’t look/);
    p.draw();
    await land();
    assert.equal(p.reads(), 2, "it doesn't keep trying by itself");
    p.lists(ONLY);
    p.tap("Try again");
    p.draw();
    await land();
    assert.match(p.text(), /WO-1/);
    assert.equal(p.reads(), 3);
  });
});

describe("when the signal drops and comes back", () => {
  it("asks again over the same list, and ignores the answer from before", async () => {
    const p = phone();
    await p.show();
    p.props.online = false;
    assert.match(p.text(), /No signal/);
    p.props.online = true;
    const release = p.holdLists();
    assert.match(p.text(), /Replaced roller/, "the list stays");
    assert.ok(p.asked[0]?.signal.aborted);
    await p.asked[0]?.answer(written());
    assert.doesNotMatch(p.text(), /same cause/);
    release();
    await land();
    await p.asked[1]?.answer(written());
    assert.match(p.text(), /AI The same cause was recorded on 2 of 2/);
    assert.equal(p.asked.length, 2);
  });

  it("shows no lines over a list they weren't written from, when it changed meanwhile", async () => {
    const p = phone();
    await p.show();
    await p.asked[0]?.answer(written());
    assert.match(p.text(), /AI The same cause was recorded on 2 of 2/);
    p.props.online = false;
    assert.match(p.text(), /AI The same cause was recorded on 2 of 2/);

    const newer = job(3);
    const changed = [fix(newer), ...FIXES];
    const fresh = written(
      changed,
      "The same cause was recorded on 3 of 3 work orders.",
    );
    p.notes.set(newer.id, NOTES);
    p.data.orders = [open, newer, ...jobs];
    p.lists(changed);
    p.props.online = true;
    const release = p.holdLists();
    p.draw();
    // The old list is still on screen, and no lines are asked for over it.
    await land();
    assert.match(p.text(), /Replaced roller/);
    assert.doesNotMatch(p.text(), /WO-3|same cause/);
    release();
    await land();
    assert.match(p.text(), /WO-3/);
    assert.doesNotMatch(p.text(), /same cause/);
    assert.equal(p.asked.length, 2);
    await p.asked[1]?.answer(fresh);
    assert.match(
      p.text(),
      /AI The same cause was recorded on 3 of 3 work orders\. From WO-3 WO-2 WO-1/,
    );
    p.props.online = false;
    assert.match(p.text(), /AI The same cause was recorded on 3 of 3/);
  });
});

describe("with no signal", () => {
  it("shows the lines it fetched, with when, also after the app restarts", async () => {
    const p = await fetched();
    assert.match(
      p.text(),
      /No signal .* AI The same cause.* From WO-2 WO-1 Written and fetched today, 07:58 /,
    );
    p.restart();
    mock.timers.tick(26 * 3600_000);
    assert.match(
      words(await p.show()),
      /From WO-2 WO-1 Written and fetched 20 Aug 2026, 07:58 /,
    );
    assert.equal(p.asked.length, 1);
  });

  it("shows none that it never fetched, and mentions no AI", async () => {
    const p = phone();
    p.props.online = false;
    const text = words(await p.show());
    assert.match(text, /Replaced roller/);
    assert.doesNotMatch(text, /AI|Written/);
    assert.equal(p.asked.length, 0);
  });

  for (const [why, change] of [
    [
      "a listed work order left the phone",
      (p) => {
        p.data.orders = [open, ...jobs.slice(1)];
      },
    ],
    [
      "newer work was finished",
      (p) => {
        p.data.orders = [open, job(3), ...jobs];
      },
    ],
    [
      "a listed close-out changed",
      (p) => {
        p.notes.set(jobs[0]?.id ?? "", { ...NOTES, remedy: "New belt" });
      },
    ],
    [
      "a listed work order has a change still to sync",
      (p) => {
        p.data.orders = [
          open,
          job(2, { sync: "saved_on_device" as WorkOrderNode["sync"] }),
          job(1),
        ];
      },
    ],
    [
      "newer work it leaves out has an edit still to send",
      (p) => {
        p.data.orders = [open, job(3, { details_unsent: true }), ...jobs];
      },
    ],
    [
      "the work order moved to another asset",
      (p) => {
        p.props.order = { ...open, asset_id: "other" };
        p.data.orders = [p.props.order, ...jobs, job(5, { asset_id: "other" })];
      },
    ],
    [
      "the person's roles changed",
      (p) => {
        p.data.similar.summaries = p.summariesFor({ access: "false/Viewer" });
      },
    ],
    [
      "another person signed in",
      (p) => {
        p.data.similar.summaries = p.summariesFor({ personId: "second" });
      },
    ],
    [
      "it is another site",
      (p) => {
        p.data.similar.summaries = p.summariesFor({ siteId: "second" });
      },
    ],
    [
      "it is another server",
      (p) => {
        p.data.similar.summaries = p.summariesFor({
          server: "https://other.example.test",
        });
      },
    ],
    ["the person signed out", (p) => p.kept.clear(SERVER, "reader")],
  ] as [string, (p: ReturnType<typeof phone>) => void][])
    it(`keeps the list and hides the lines once ${why}`, async () => {
      const p = await fetched();
      change(p);
      p.restart();
      const text = words(await p.show());
      assert.match(text, /No signal/);
      assert.match(text, /Belt slipping/);
      assert.doesNotMatch(text, /same cause|AI/);
    });

  it("keeps none whose sources its own list doesn't hold", async () => {
    const other = { code: "C-09", name: "Sorter" };
    const p = phone();
    const mixed = [fix(job(2)), fix(job(1), { other_asset: other })];
    p.data.orders = [open, job(2), job(1, { asset_id: "other" })];
    p.lists(mixed);
    await p.show();
    await p.asked[0]?.answer(written(mixed));
    assert.match(p.text(), /same cause/);
    p.props.online = false;
    assert.doesNotMatch(p.text(), /same cause/);
  });

  for (const [why, list, answers, after] of [
    ["has no lines written", NOTED, [UNWRITTEN, UNWRITTEN]],
    ["gets no answer from the provider", NOTED, [UNWRITTEN, DOWN]],
    ["gets an answer the phone can't read", NOTED, [DOWN]],
    ["hears too late that AI is off", NOTED, [OFF], model.SUMMARY_WAIT_MS],
    ["has nothing similar", [], []],
    ["has too little to go on", LONE, [NOTHING_TO_SEND]],
    ["lists work without notes", BARE, [NOTHING_TO_SEND]],
  ] as [string, SimilarFix[], (SimilarFixSummary | "down")[], number?][])
    it(`still shows them after another work order ${why}`, async () => {
      const p = await fetched();
      await visit(p, elsewhere, list, answers, after);
      assert.match(await offline(p), KEPT);
    });

  it("forgets a work order's own lines once Hum has nothing to send for it", async () => {
    const p = await fetched();
    assert.match(await offline(p), KEPT);
    await visit(p, open, FIXES, [NOTHING_TO_SEND]);
    assert.doesNotMatch(await offline(p), KEPT);
  });

  for (const [why, list, answers] of [
    ["with notes", NOTED, [OFF]],
    ["without a cause, remedy or part", BARE, [OFF]],
    ["it was about to sum up", NOTED, [UNWRITTEN, OFF]],
  ] as const)
    it(`forgets every kept line of the site, and no other site's, once Hum says AI is off over work ${why}`, async () => {
      const p = await fetched();
      await visit(p, later, FIXES, [written()]);
      const [here, there] = [
        p.data.similar.summaries,
        p.summariesFor({ siteId: "second" }),
      ];
      p.data.similar.summaries = there;
      await visit(p, open, FIXES, [written()]);
      p.data.similar.summaries = here;
      assert.match(await offline(p), KEPT);
      assert.match(await offline(p, later), KEPT);
      await visit(p, elsewhere, list, answers);
      assert.doesNotMatch(await offline(p), KEPT);
      assert.doesNotMatch(await offline(p, later), KEPT);
      p.data.similar.summaries = there;
      assert.match(await offline(p), KEPT);
    });
});

describe("inside the shipped app", () => {
  const siteAt = (id: string, code: string, roles = ["Technician"]) => ({
    id,
    code,
    name: code,
    time_zone: "UTC",
    currency: "EUR",
    roles,
  });
  const view = (over: object = {}) =>
    ({
      person: {
        id: "reader",
        name: "Sample Reader",
        email: "reader@northside.example",
      },
      organisation: { id: "org", name: "Sample Works", units: "metric" },
      company_role: null,
      sites: [siteAt("site", "LAK")],
      ...over,
    }) as SessionView;
  const SYNC_IDENTITY = `${"a".repeat(64)}.${"b".repeat(64)}`;
  const ONE = view();
  const TWO = view({ sites: [siteAt("site", "LAK"), siteAt("second", "NOR")] });
  const GUEST = view({
    sites: [siteAt("site", "LAK", [])],
    guest: { site_id: "site", ends_on: "2099-12-31" },
  });

  /** App open on this phone, its person signed in with signal and the list up, its answer still on the way. */
  async function asking(who = ONE) {
    const app = appOnPhone();
    await app.storage.saveSignIn(newProfile(SERVER, who), "test-token");
    const p = phone(undefined, app);
    if (who.guest) Object.assign(p.data, { guest: true, roles: [] });
    await p.show();
    assert.equal(p.asked.length, 1);
    return { p, app, who, reply: () => p.asked[0]?.answer(written()) };
  }
  type Asking = Awaited<ReturnType<typeof asking>>;

  /** As `asking`, once the lines are here and kept through a restart. */
  async function reading(who = ONE) {
    const it = await asking(who);
    await it.reply();
    it.p.props.online = false;
    assert.match(await offline(it.p), KEPT);
    return it;
  }

  async function signIn({ p, app }: Asking, who: SessionView) {
    assert.match(p.text(), /^Sign in$/);
    await app.at.signIn?.onSignedIn(SERVER, {
      session: who,
      token: "next-token",
    });
    p.draw();
  }

  /** Nobody can see or read the lines now, nor once the same person is back, also after a restart. */
  async function gone(it: Asking) {
    const { p, app, who } = it;
    p.props.online = false;
    assert.match(p.text(), /^Sign in$/);
    assert.deepEqual(app.approvalsCleared.at(-1), [SERVER, who.person.id]);
    assert.deepEqual(app.firstWeeksForgotten.at(-1), [SERVER, who.person.id]);
    assert.doesNotMatch(onDisk(it), /same cause/);
    await signIn(it, who);
    if (who.sites.length > 1) {
      app.at.chooseSite?.onChoose("LAK");
      p.draw();
    }
    const back = words(await p.show());
    assert.match(back, /No signal .* Replaced roller/);
    assert.doesNotMatch(back, KEPT);
    assert.doesNotMatch(await offline(p), KEPT);
    assert.doesNotMatch(onDisk(it), /same cause/);
  }

  const ways: [string, SessionView, (it: Asking) => unknown][] = [
    ["the person signs out", ONE, ({ app }) => app.at.signedIn?.onSignOut()],
    [
      "their session ends",
      ONE,
      ({ app }) => app.at.signedIn?.onLost("session_ended"),
    ],
    [
      "a guest's access ends",
      GUEST,
      ({ app }) => app.at.signedIn?.onLost({ guest_access_ended: "end_date" }),
    ],
    [
      "the session check finds them signed out",
      ONE,
      ({ app }) => app.at.sessionCheck?.("signed_out"),
    ],
  ];
  for (const [why, who, leave] of ways) {
    it(`forgets the lines when ${why}`, async () => {
      const it = await reading(who);
      await leave(it);
      await gone(it);
    });
    for (const when of ["before", "after"])
      it(`keeps no reply that lands just ${when} the list goes, when ${why}`, async () => {
        const it = await asking(who);
        await leave(it);
        if (when === "after") it.p.draw();
        assert.equal(it.p.asked[0]?.signal.aborted, when === "after");
        await it.reply();
        await gone(it);
      });
  }

  const onDisk = ({ app }: Asking) =>
    JSON.stringify([...app.disk.values()].map((file) => [...file]));

  it("forgets the lines at once while Hum is asked whether it was restored", async () => {
    const it = await reading(view({ sync_identity: SYNC_IDENTITY }));
    const { p, app } = it;
    let answer!: (why: Answer<SessionView>) => void;
    app.why = new Promise((done) => {
      answer = done;
    });
    const ending = app.at.signedIn?.onLost("signed_out");
    assert.doesNotMatch(onDisk(it), /same cause/);
    assert.match(p.text(), /^Checking$/);
    answer({
      kind: "refused",
      error: { error: "session_ended", restored: true },
    });
    await ending;
    await gone(it);
  });

  it("keeps no reply that lands while Hum is asked why the session ended", async () => {
    const it = await asking(view({ sync_identity: SYNC_IDENTITY }));
    const { p, app } = it;
    let answer!: (why: Answer<SessionView>) => void;
    app.why = new Promise((done) => {
      answer = done;
    });
    const ending = app.at.sessionCheck?.("session_ended");
    await it.reply();
    assert.match(p.text(), /^Checking$/);
    assert.equal(p.asked[0]?.signal.aborted, true);
    assert.doesNotMatch(onDisk(it), /same cause/);
    answer({ kind: "unreachable" });
    await ending;
    await gone(it);
  });

  it("forgets the lines when the session ends during a sign-out that then fails", async () => {
    const it = await reading();
    const { p, app } = it;
    let fail!: (error: Error) => void;
    app.waits.holdSignOut = new Promise((_, no) => {
      fail = no;
    });
    const left = app.at.signedIn?.onSignOut();
    await land();
    await app.at.signedIn?.onLost("session_ended");
    assert.doesNotMatch(onDisk(it), /same cause/);
    assert.equal(p.text(), "");
    fail(new Error("no keychain"));
    await assert.rejects(async () => left, /no keychain/);
    await land();
    delete app.waits.holdSignOut;
    await gone(it);
  });

  /** Holds one step of sign-out until the returned call. */
  const hold = ({ app }: Asking, step: "endPush" | "holdSignOut") => {
    let release = () => {};
    app.waits[step] = new Promise((done) => {
      release = done;
    });
    return release;
  };
  const STEPS = ["endPush", "holdSignOut"] as const;

  for (const step of STEPS)
    it(`keeps no reply that lands while sign-out waits for ${step}`, async () => {
      const it = await asking();
      const release = hold(it, step);
      const left = it.app.at.signedIn?.onSignOut();
      await land();
      await it.reply();
      assert.match(it.p.text(), KEPT, "still signed in, still theirs");
      release();
      await left;
      await gone(it);
    });

  /** A phone that kept the lines but lost its token, signed in again and asking for the site. */
  async function choosing() {
    const it = await reading(TWO);
    it.app.secure.clear();
    it.p.restart();
    it.p.draw();
    await land();
    await signIn(it, TWO);
    assert.match(it.p.text(), /^Choose a site$/);
    return it;
  }
  const press = ({ app }: Asking, label: string) => {
    const button = app.at.alert?.find(({ text }) => text === label);
    assert.ok(button, label);
    return button.onPress?.();
  };

  it("forgets the lines on sign-out from choosing a site", async () => {
    const it = await choosing();
    await it.app.at.chooseSite?.onSignOut();
    assert.equal(it.app.at.alert, undefined);
    await gone(it);
  });

  it("asks first when work is queued there: cancel keeps the lines, confirm forgets them", async () => {
    const it = await choosing();
    const { p, app } = it;
    app.queued = 2;
    app.at.chooseSite?.onSignOut();
    await press(it, signOut.cancel);
    await land();
    assert.match(p.text(), /^Choose a site$/);
    app.at.chooseSite?.onChoose("LAK");
    p.draw();
    assert.match(words(await p.show()), KEPT);

    const other = await choosing();
    other.app.queued = 2;
    other.app.at.chooseSite?.onSignOut();
    await land();
    assert.match(other.p.text(), /^Choose a site$/, "nothing goes unasked");
    await press(other, signOut.confirm);
    await gone(other);
  });

  for (const step of STEPS)
    it(`keeps no earlier reply that lands while sign-out there waits for ${step}`, async () => {
      const it = await asking(TWO);
      await it.app.at.signedIn?.onLost("signed_out");
      it.p.draw();
      await signIn(it, TWO);
      const release = hold(it, step);
      const left = it.app.at.chooseSite?.onSignOut();
      await land();
      await it.reply();
      release();
      await left;
      await gone(it);
    });

  for (const step of STEPS)
    for (const [how, stuck] of [
      ["fails", () => Promise.reject(new Error("no keychain"))],
      ["never answers", () => new Promise<void>(() => {})],
    ] as const)
      it(`leaves the person signed in with their lines when ${step} ${how}, and forgets them once sign-out works`, async () => {
        const it = await reading();
        const { p, app } = it;
        app.waits[step] = stuck();
        let ended = "";
        void app.at.signedIn?.onSignOut().then(
          () => {
            ended = "done";
          },
          () => {
            ended = "failed";
          },
        );
        await land();
        assert.equal(ended, how === "fails" ? "failed" : "");
        assert.match(p.text(), KEPT);
        assert.match(await offline(p), KEPT);
        delete app.waits[step];
        await app.at.signedIn?.onSignOut();
        await gone(it);
      });
});

describe("the kept lines", () => {
  const entry = (id: string) => ({
    id,
    text: TEXT,
    written_at: WRITTEN,
    fetched_at: WRITTEN,
    copy: "[1]",
  });

  it("stay out of reach of an answer that lands after sign-out", () => {
    const kept = shelf();
    const before = kept.open(SCOPE);
    before.save(entry("a"));
    kept.clear(SERVER, "reader");
    before.save(entry("a"));
    assert.equal(kept.open(SCOPE).read("a", "[1]"), null);
    kept.open(SCOPE).save(entry("a"));
    assert.ok(kept.open(SCOPE).read("a", "[1]"));
  });

  it("go unread while an import's undo hides work they came from, and the list with them (#1489)", () => {
    const { data } = phone();
    const store = DeviceStore.open(nodeSqliteDriver(":memory:"));
    const kept = shelf().open(SCOPE);
    const site = "5a1e0000-0000-4000-8000-000000000001";
    const at = {
      site_id: site,
      asset_id: "5a1e0000-0000-4000-8000-000000000003",
      location_id: "5a1e0000-0000-4000-8000-000000000002",
    };
    const mine = { ...open, ...at };
    let cursor = 0;
    /** Hum sends each work order as it is now, and the phone looks again. */
    const hear = (
      version: number,
      deleted_at: string | null,
      ...sent: WorkOrderNode[]
    ) => {
      store.applyPull({
        sites: [site],
        pages: [
          {
            site_id: site,
            cursor: `c${++cursor}`,
            more: false,
            rows: sent.map(
              ({ sync, refusal, media, details_unsent, ...row }) => ({
                table: "work_order" as const,
                row: {
                  ...row,
                  ...at,
                  readiness: {},
                  version,
                  field_versions: {},
                  deleted_at,
                },
              }),
            ) as unknown as SyncedRow[],
          },
        ],
      });
      const actor = {
        id: "reader",
        name: "Reader",
        role: "Technician",
      } as const;
      const { orders } = workOrdersOf(store, site, actor, []);
      const now = { ...data, orders } as unknown as Parameters<
        typeof fixesModel.basisOf
      >[0];
      const held = fixesModel.heldFixes(now, mine, finished);
      const copy = model.heldCopy(held, orders);
      return { now, copy, ids: held.map(({ id }) => id) };
    };
    try {
      const before = hear(1, null, open, ...jobs);
      const both = [job(2).id, job(1).id];
      assert.deepEqual(before.ids, both);
      assert.ok(before.copy);
      kept.save({ ...entry(open.id), copy: before.copy });
      const basis = fixesModel.basisOf(before.now, mine, FIXES);
      const changed = (now: typeof before.now) =>
        fixesModel.changedSince(basis, now, mine, FIXES);
      assert.equal(changed(before.now), null);

      const undone = hear(2, WRITTEN, job(1));
      assert.deepEqual(undone.ids, [job(2).id]);
      assert.equal(kept.read(open.id, undone.copy), null);
      assert.equal(changed(undone.now), "sources");
      assert.deepEqual(
        fixesModel.liveFixes(undone.now, mine, FIXES).map(({ id }) => id),
        [job(2).id],
      );

      const back = hear(3, null, job(1));
      assert.deepEqual(back.ids, both);
      assert.equal(kept.read(open.id, back.copy)?.text, TEXT);
      assert.equal(changed(back.now), "sources");
    } finally {
      store.close();
    }
  });

  it("are the last fifty, and a file that can't be read is no lines", () => {
    const kept = shelf().open(SCOPE);
    for (let n = 0; n <= 50; n++) kept.save(entry(String(n)));
    assert.equal(kept.read("0", "[1]"), null);
    assert.ok(kept.read("1", "[1]"));
    const logged = mock.method(console, "error", () => {});
    const broken = model
      .summaryShelf(() => {
        throw new Error("disk full");
      })
      .open(SCOPE);
    broken.save(entry("a"));
    assert.equal(broken.read("a", "[1]"), null);
    assert.ok(logged.mock.callCount() > 0);
    logged.mock.restore();
  });

  it("go when Hum refuses a cursor, as after a restore, and not on a lost connection", async () => {
    let failure = new TransportError("no answer");
    let forgot = 0;
    const transport = model.onCursorRefused(
      {
        push: async () => assert.fail(),
        pull: async () => {
          throw failure;
        },
      } as Transport,
      () => forgot++,
    );
    await assert.rejects(transport.pull({ cursors: {} }), failure);
    assert.equal(forgot, 0);
    failure = new TransportError("refused", 400, "cursor_refused", ["site"]);
    await assert.rejects(transport.pull({ cursors: {} }), failure);
    assert.equal(forgot, 1);
  });

  it("say when they were written and fetched, at the site", () => {
    const now = new Date("2026-08-21T12:00:00.000Z");
    const times = (fetched: string | null, zone = "UTC") =>
      model.summaryTimes(WRITTEN, fetched, zone, now);
    assert.deepEqual(times(null, "America/Chicago"), [
      "Written 20 Aug 2026, 02:58",
    ]);
    assert.deepEqual(times("2026-08-21T09:10:00.000Z"), [
      "Written 20 Aug 2026, 07:58",
      "Fetched today, 09:10",
    ]);
  });
});

it("wraps whole and grows at the largest text on both phones", () => {
  for (const platform of ["ios", "android"] as const) {
    const heights = [1, 2.5].map((fontScale) => {
      const lines = mount(
        {
          platform,
          fontScale,
          width: 320,
          sync: { kind: "synced", ago: "just-now" },
        },
        file,
        "SummaryLines",
        { t, requestsCopy },
        [file, "requests/AiMark.tsx", "pms/drafts/ui.tsx"],
      ).show(() => ({
        text: TEXT,
        times: ["Written today, 07:58"],
        fixes: FIXES,
        select: () => {},
      }))[0];
      assert.ok(lines);
      assert.ok(lines.parts.every((p) => !p.props.lines));
      return lines.root.getComputedHeight();
    });
    assert.ok(Number(heights[1]) > Number(heights[0]));
  }
});

it("reads and writes at the list's own address, as this person", async () => {
  const seen: unknown[] = [];
  const api = (body: unknown, status = 200) =>
    model.summaryApi(SERVER, "test-token", {
      fetch: async (url, init) => {
        const sent = new Headers(init.headers);
        seen.push([init.method, url, sent.get("authorization"), init.body]);
        return Response.json(body, { status });
      },
    });
  const { signal } = new AbortController();
  assert.deepEqual(await api(written()).read(open.id, signal), {
    kind: "ok",
    value: written(),
  });
  await api(OFF).write(open.id, signal);
  const url = `${SERVER}/api/work-orders/${open.id}/similar-fixes/summary`;
  assert.deepEqual(seen, [
    ["GET", url, "Bearer test-token", undefined],
    ["POST", url, "Bearer test-token", "{}"],
  ]);
  for (const odd of [
    { ai_on: true, ready: true, summary: { text: 1 } },
    { ready: false, summary: null },
  ])
    assert.equal((await api(odd).read(open.id, signal)).kind, "unreachable");
  const refused = api({ error: "not_found" }, 404);
  for (const ask of [refused.read, refused.write])
    assert.deepEqual(await ask(open.id, signal), {
      kind: "refused",
      error: "not_found",
    });
});
