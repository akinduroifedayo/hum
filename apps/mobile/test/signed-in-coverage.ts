import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as session from "@hum/session";
import type { NativePlatform } from "@hum/tokens";
import ts from "typescript";
import type { Answer } from "../src/auth/api.ts";
import { backlogScope } from "../src/backlog/store.ts";
import * as coverage from "../src/pm-compliance/coverage-store.ts";
import type { ComplianceStore } from "../src/pm-compliance/store.ts";
import {
  complianceProps,
  coverageOf,
  machines,
} from "./phone-reports-1350-compliance.ts";
import { at, settle } from "./phone-reports-1350-draw.ts";
import { uuid } from "./phone-reports-1350-samples.ts";
import {
  dimmed,
  heard,
  holds,
  isPress,
  tap,
  typeIn,
} from "./phone-requests-1358-draw.ts";
import { type Drawn, everyFrame } from "./render-bar.ts";

// The phone's PM compliance page under SignedIn's own lines, as shipped: from
// the session Hum last answered with, through the scope and the memos, to the
// stores. SignedIn itself opens a device store and can't be drawn here.

const source = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

const NAMES = [
  "session",
  "siteId",
  "held",
  "backlogFor",
  "compliance",
  "readsCoverage",
  "coverageHere",
  "mayExceptPm",
  "pmCoverage",
];
/** The statements of SignedIn that make the page's stores, in their order. */
function shippedLines(): string {
  const tree = ts.createSourceFile(
    "SignedIn.tsx",
    source("SignedIn.tsx"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const body = tree.statements.find(
    (each): each is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(each) && each.name?.text === "SignedIn",
  )?.body;
  const lines = (body?.statements ?? []).filter((each) =>
    ts.isVariableStatement(each)
      ? each.declarationList.declarations.some(({ name }) =>
          NAMES.includes(name.getText()),
        )
      : /^useEffect\(\(\) => \(\) => (compliance|pmCoverage)\?\.close\(\)/.test(
          each.getText(),
        ),
  );
  // Five values and the two closes, whatever else a fix adds between them.
  assert.ok(lines.length >= 8, "SignedIn no longer makes them this way");
  return ts.transpile(lines.map((each) => each.getText()).join("\n"), {
    target: ts.ScriptTarget.ES2022,
  });
}

/** PhoneShell keeps the page through all of this, by these two lines. */
export function shellKeepsThePage() {
  const shell = source("shell/PhoneShell.tsx").replace(/\s+/g, " ");
  for (const line of [
    "const readsCompliance = compliance !== null; const complianceOpen = readsCompliance && complianceSite === site.id;",
    "<PmComplianceReport key={`compliance:${site.id}`}",
  ])
    assert.equal(shell.split(line).length, 2, line);
}

/** React's memos and effects for the one component. */
function hooks() {
  const slots: { deps?: unknown[]; value?: unknown; undo?: () => void }[] = [];
  let at = 0;
  let due: (() => void)[] = [];
  const same = (was: unknown[] | undefined, deps: unknown[]) =>
    was?.length === deps.length && deps.every((d, i) => Object.is(d, was[i]));
  const slot = () => {
    const k = at++;
    slots[k] ??= {};
    return slots[k];
  };
  return {
    names: {
      useMemo: (make: () => unknown, deps: unknown[]) => {
        const mine = slot();
        if (!same(mine.deps, deps)) {
          mine.value = make();
          mine.deps = deps;
        }
        return mine.value;
      },
      useEffect: (run: () => () => void, deps: unknown[]) => {
        const mine = slot();
        if (same(mine.deps, deps)) return;
        mine.deps = deps;
        due.push(() => {
          mine.undo?.();
          mine.undo = run();
        });
      },
    },
    begin: () => {
      at = 0;
    },
    commit: () => {
      for (const run of due.splice(0)) run();
    },
    unmount: () => {
      for (const { undo } of slots) undo?.();
      due = [];
    },
  };
}

export type Said = Answer<session.PmCoverageAnswer, { error: string }>;
export const ok = (value: session.PmCoverageAnswer): Said => ({
  kind: "ok",
  value,
});
export const no = (error: string, more = {}): Said => ({
  kind: "refused",
  error: { error, ...more },
});
export const down: Said = { kind: "unreachable" };

export const GAP = machines[0] as session.PmCoverageMachine;
export const OTHER = machines[1] as session.PmCoverageMachine;
export const EXCEPTED = machines[5] as session.PmCoverageMachine;
export const view = (may_except = true) => coverageOf(machines, { may_except });
/** The view once `machine` has an exception of its own. */
export const savedFor = (
  machine: session.PmCoverageMachine,
  may_except = true,
) =>
  coverageOf(
    machines.map((each) =>
      each.asset.id === machine.asset.id
        ? {
            ...each,
            cover: "excepted" as const,
            exception: {
              id: uuid(91),
              version: 3,
              reason: "Standby boiler only",
              by_name: "Site supervisor",
              at: "2026-12-22T15:03:00.000Z",
            },
          }
        : each,
    ),
    { may_except },
  );
export const conflict = no("pm_exception_changed", {
  by_name: "Robin Vale",
  at: "2026-12-22T15:03:00.000Z",
});

interface Who {
  server: string;
  token: string;
  person: string;
  site: string;
  roles: session.Role[];
  company: session.Role | null;
}
const D02 = {
  id: uuid(2),
  code: "D02",
  name: "Dallas Plant 02",
  time_zone: "America/Chicago",
  currency: "USD",
};
const T01 = { ...D02, id: uuid(3), code: "T01", name: "Tulsa Plant 01" };

export type Kind = "write" | "edit" | "withdraw";

/** Reads and saves each wait until the test answers them. */
export async function signedIn(
  platform: NativePlatform,
  kind: Kind | null = "write",
) {
  let who: Who = {
    server: "https://hum.example.test",
    token: "t1",
    person: "p1",
    site: "D02",
    roles: ["Supervisor"],
    company: null,
  };
  const reads: ((said: Said) => void)[] = [];
  const saves: ((said: Said) => void)[] = [];
  const messages: string[] = [];
  const lost: string[] = [];
  const react = hooks();
  const names: Record<string, unknown> = {
    ...session,
    ...coverage,
    ...react.names,
    backlogScope,
    complianceApi: () => null,
    phoneCompliance: { cache: () => null },
    complianceStore: () => complianceProps({}).store,
    coverageApi: () => ({
      read: () => new Promise<Said>((done) => reads.push(done)),
      write: () => new Promise<Said>((done) => saves.push(done)),
    }),
    callbacks: { current: { onLost: (why: string) => lost.push(why) } },
  };
  const run = new Function(
    "names",
    `with (names) { ${shippedLines()}; return { siteId, compliance, pmCoverage }; }`,
  ) as (of: object) => {
    siteId: string;
    compliance: ComplianceStore | null;
    pmCoverage: coverage.CoverageStore | null;
  };
  const shared = {
    ...complianceProps({}),
    onMessage: (said: string) => messages.push(said),
  };
  let given = { online: true, covered: false };
  let page: { key: string; draw: (props: object) => Drawn } | null = null;
  let drawn: Drawn | null = null;
  let store: coverage.CoverageStore | null = null;
  /** Every frame a person could see since this was last emptied. */
  let frames: Drawn[] = [];
  const once = () => {
    react.begin();
    // What a sync or a return to the app puts in the profile.
    const profile = {
      siteCode: who.site,
      view: {
        person: { id: who.person, name: "Robin Vale", email: "" },
        company_role: who.company,
        sites: [
          { ...D02, roles: who.roles },
          { ...T01, roles: who.roles.length ? ["Supervisor"] : [] },
        ],
      },
    };
    const made = run({
      ...names,
      profile,
      server: who.server,
      token: who.token,
      personId: who.person,
    });
    store = made.pmCoverage;
    const key = made.compliance && made.siteId;
    if (!key) page = drawn = null;
    else {
      if (page?.key !== key)
        page = {
          key,
          draw: at(
            "pm-compliance/PmComplianceScreens.tsx",
            "PmComplianceReport",
            { platform },
          ) as never,
        };
      everyFrame.see = (frame) => frames.push(frame);
      try {
        drawn = page.draw({
          ...shared,
          ...given,
          store: made.compliance,
          coverage: made.pmCoverage,
        });
      } finally {
        everyFrame.see = null;
      }
    }
    // The page is up with the new store before React closes the old one.
    react.commit();
  };
  const show = async () => {
    for (let turn = 0; turn < 3; turn++) {
      once();
      await settle();
    }
    once();
  };
  const answer =
    (from: typeof reads) =>
    async (said: Said, nth = 0) => {
      const [reply] = from.splice(nth, 1);
      assert.ok(reply, "nothing was asked");
      reply(said);
      await show();
    };
  const part = (name: string, of = drawn) =>
    of?.parts.find(
      ({ type }) => typeof type === "function" && type.name === name,
    );
  /** What the form lets a person do, in one frame. */
  const formIn = (frame: Drawn | null) => {
    const sheet = part("PmExceptionSheet", frame);
    if (!frame || !sheet) return null;
    const within = frame.parts.filter((p) => holds(sheet.path, p.path));
    const field = within.find(
      ({ type }) => typeof type === "function" && type.name === "TextInput",
    );
    const button = within
      .filter(isPress)
      .find(
        ({ props }) =>
          props.label === part("PmControlSheet", frame)?.props.action,
      );
    return {
      path: sheet.path,
      words: field?.props.value,
      field: field ? field.props.editable !== false : null,
      save: button !== undefined && !dimmed(button),
      notice: (part("PmControlSheet", frame)?.props.notice ?? null) as {
        text: string;
        closeOnly: boolean;
      } | null,
      button,
    };
  };
  const open = async (
    of: session.PmCoverageMachine,
    how: "write" | "withdraw" = "write",
    words = "Standby boiler only",
  ) => {
    const except = part("PmMachinesCard")?.props.onExcept as (
      act: object,
    ) => void;
    except({ kind: how, machine: of });
    await show();
    if (how === "write" && drawn) typeIn(drawn, "Reason (required)", words);
    await show();
  };
  const pressed = (what: "onConfirm" | "onClose") => {
    const sheet = part("PmControlSheet");
    assert.ok(sheet, "no form is open");
    (sheet.props[what] as () => void)();
  };
  const self = {
    messages,
    lost,
    reads: () => reads.length,
    saves: () => saves.length,
    read: answer(reads),
    save: answer(saves),
    settle: show,
    store: () => store as coverage.CoverageStore,
    /** The phone's next session answer, or another sign-in. */
    change: async (to: Partial<Who>) => {
      who = { ...who, ...to };
      frames = [];
      await show();
    },
    roles: (...roles: session.Role[]) => self.change({ roles, company: null }),
    give: async (to: Partial<typeof given>) => {
      given = { ...given, ...to };
      await show();
    },
    reconnect: async () => {
      await self.give({ online: false });
      await self.give({ online: true });
    },
    open,
    form: () => formIn(drawn),
    /** The list's own action as drawn now, to press before or after a redraw. */
    opener: (machine: session.PmCoverageMachine) => {
      const except = part("PmMachinesCard")?.props.onExcept as (
        act: object,
      ) => void;
      return () => except({ kind: "write", machine });
    },
    /** The form's Save as drawn now, to press before or after any redraw. */
    sender: () => {
      const sheet = part("PmControlSheet");
      assert.ok(sheet, "no form is open");
      return sheet.props.onConfirm as () => void;
    },
    /** An answer that has arrived, and no redraw. */
    arrives: async (said: Said) => {
      const reply = reads.shift();
      assert.ok(reply, "nothing was asked");
      reply(said);
      await settle();
    },
    /** Presses the form's own button, even one that is dimmed. */
    send: async () => {
      pressed("onConfirm");
      await show();
    },
    press: async (label: string) => {
      tap(drawn as Drawn, label);
      await show();
    },
    close: async () => {
      pressed("onClose");
      await show();
    },
    frames: () => frames,
    frameForms: () => frames.map(formIn),
    /** The machines on show in a frame; null while coverage has no view. */
    shown: (of = drawn) =>
      (part("PmMachinesCard", of)?.props.shown ??
        null) as session.PmCoverageAnswer | null,
    lines: () => (drawn ? heard(drawn) : []),
    page: () => drawn !== null,
    leave: () => react.unmount(),
  };
  await show();
  await self.read(ok(view()));
  if (kind)
    await open(
      kind === "write" ? GAP : EXCEPTED,
      kind === "withdraw" ? "withdraw" : "write",
    );
  return self;
}
export type Page = Awaited<ReturnType<typeof signedIn>>;
