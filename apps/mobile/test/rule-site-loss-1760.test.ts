import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  currentSite,
  type Role,
  type Session,
  type SessionView,
  sessionFromView,
} from "@hum/session";
import ts from "typescript";
import { purchaseTargetOf } from "../src/parts/purchase-target.ts";
import type { TapTarget } from "../src/push/receive.ts";
import { tapPlan } from "../src/push/tap.ts";
import { screenLost } from "../src/shell/sheet.ts";
import { drawAutomation } from "./automation-1518-draw.ts";

// A pause notice's rule when its site is lost (#1760). SignedIn's own state,
// closing and openers run with PhoneShell's own tap, as each file ships them.

const A = { id: "5e1f2a3b-4c5d-4e6f-8a7b-9c0d1e2f3a4b", code: "DAL02" };
const B = { id: "8c7b6a59-4d3e-4f2a-9b1c-0d9e8f7a6b5c", code: "TUL01" };

const parsed = (path: string) =>
  ts.createSourceFile(
    path,
    readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
const signedIn = parsed("SignedIn.tsx");
const phoneShell = parsed("shell/PhoneShell.tsx");

/** The one node of `source` that `wanted` picks. */
function only(
  source: ts.SourceFile,
  what: string,
  wanted: (node: ts.Node) => boolean,
): ts.Node {
  const found: ts.Node[] = [];
  const look = (node: ts.Node) => {
    if (wanted(node)) found.push(node);
    ts.forEachChild(node, look);
  };
  look(source);
  assert.equal(found.length, 1, what);
  return found[0] as ts.Node;
}
/** Whether `node` is a statement of the component itself, not of a handler. */
const own = (node: ts.Node) =>
  ts.isBlock(node.parent) &&
  ts.isFunctionDeclaration(node.parent.parent) &&
  /^(SignedIn|Frame)$/.test(node.parent.parent.name?.text ?? "");
/** `const name = …`, or the state `[name, …]`. */
const made = (source: ts.SourceFile, name: string) =>
  only(source, name, (node) => {
    if (!ts.isVariableStatement(node) || !own(node)) return false;
    const to = node.declarationList.declarations[0]?.name;
    return (
      to?.getText() === name ||
      (!!to &&
        ts.isArrayBindingPattern(to) &&
        to.elements[0]?.getText() === name)
    );
  }).getText();
/** The effect whose body has `part` in it. */
const effect = (source: ts.SourceFile, part: string) =>
  only(
    source,
    part,
    (node) =>
      ts.isExpressionStatement(node) &&
      own(node) &&
      /^use(Layout)?Effect\(/.test(node.getText()) &&
      node.getText().includes(part),
  ).getText();
/** What `<Tag name={…}>` is given. */
const given = (tag: string, name: string) => {
  const attribute = only(
    signedIn,
    `${tag} ${name}`,
    (node) =>
      ts.isJsxAttribute(node) &&
      node.name.getText() === name &&
      node.parent.parent.getChildAt(1).getText() === tag,
  ) as ts.JsxAttribute;
  const value = attribute.initializer;
  assert.ok(value && ts.isJsxExpression(value));
  return `(${value.expression?.getText()})`;
};
const compile = (body: string, names: Record<string, unknown>) =>
  new Function(
    ...Object.keys(names),
    ts.transpile(body, { target: ts.ScriptTarget.ES2022 }),
  )(...Object.values(names));

type Effect = { run: () => void; layout: boolean };
/** A component's hooks. `due` holds what its last draw's effects still owe. */
function hooks(changed: () => void) {
  const slots: unknown[] = [];
  let at = 0;
  const due: Effect[] = [];
  const effects = (layout: boolean) => (run: () => void, deps: unknown[]) => {
    const i = at++;
    const was = slots[i] as unknown[] | undefined;
    if (was && deps.every((d, n) => Object.is(d, was[n]))) return;
    slots[i] = deps;
    due.push({ run, layout });
  };
  return {
    begin: () => {
      at = 0;
    },
    due,
    useRef: (current: unknown) => {
      const i = at++;
      slots[i] ??= { current };
      return slots[i];
    },
    useState: (first: unknown) => {
      const i = at++;
      if (!(i in slots)) slots[i] = first;
      return [
        slots[i],
        (next: unknown) => {
          const value =
            typeof next === "function" ? next(slots[i]) : (next as unknown);
          if (Object.is(value, slots[i])) return;
          slots[i] = value;
          changed();
        },
      ];
    },
    useEffect: effects(false),
    useLayoutEffect: effects(true),
  };
}

interface Shown {
  site: string;
  /** The Manage screen over the shell. */
  over: string | null;
  rule?: { site: string; key: string; openRule?: string; onClose: () => void };
  openManage: (screen: string) => void;
  openRow: (id: string) => void;
}

const view = (rolesAt: { a: Role[]; b: Role[] }): SessionView => ({
  person: { id: "p1", name: "Priya Nair", email: "priya@plant.invalid" },
  organisation: { id: "o1", name: "Northfield Foods", units: "us" },
  company_role: null,
  sites: [
    { ...A, name: "Dallas", roles: rolesAt.a },
    { ...B, name: "Tulsa", roles: rolesAt.b },
  ].map((site) => ({
    ...site,
    time_zone: "America/Chicago",
    currency: "USD",
  })),
});

/** A phone signed in at `at`, with these roles at the two sites. */
function phone(at: typeof A, rolesAt: { a: Role[]; b: Role[] }) {
  let dirty = true;
  const changed = () => {
    dirty = true;
  };
  const parent = hooks(changed);
  const child = hooks(changed);
  const opened: string[] = [];
  /** Every draw's screen, so a wrong one that lasts one draw counts too. */
  const drawn: string[] = [];
  const nothing = () => {};
  let profile = { view: view(rolesAt), siteCode: at.code };
  let pressed: TapTarget | null = null;

  const SignedIn = compile(
    `return () => {
      ${made(signedIn, "screen")}
      ${made(signedIn, "pausedRule")}
      ${effect(signedIn, "setPausedRule(null)")}
      ${made(signedIn, "session")}
      ${made(signedIn, "siteId")}
      ${made(signedIn, "previewed")}
      ${made(signedIn, "lostScreen")}
      ${effect(signedIn, "if (lostScreen)")}
      ${made(signedIn, "fellBack")}
      ${effect(signedIn, "if (fellBack)")}
      ${made(signedIn, "held")}
      ${made(signedIn, "openSite")}
      ${made(signedIn, "noticeRule")}
      ${made(signedIn, "visibleManageScreen")}
      return {
        session,
        screen: visibleManageScreen,
        onSiteChange: openSite,
        onOpenRule: ${given("PhoneShell", "onOpenRule")},
        onOpenScreen: ${given("PhoneShell", "onOpenScreen")},
        onPushTapOpened: ${given("PhoneShell", "onPushTapOpened")},
        rule: visibleManageScreen === "automation" ? {
          site: ${given("AutomationScreen", "site")}.id,
          key: ${given("AutomationScreen", "key")},
          openRule: ${given("AutomationScreen", "openRule")},
          onClose: ${given("AutomationScreen", "onClose")},
        } : undefined,
      };
    }`,
    {
      ...parent,
      sessionFromView,
      currentSite,
      screenLost,
      profile: new Proxy({} as typeof profile, {
        get: (_, key) => profile[key as keyof typeof profile],
      }),
      onProfile: (next: (was: typeof profile) => typeof profile) => {
        profile = next(profile);
        changed();
      },
      role: null,
      __DEV__: false,
      previewAs: nothing,
      recordAudit: null,
      server: "https://plant.invalid",
      personId: "p1",
      store: { current: { record: () => ({}) } },
      mayOpenSite: () => true,
      connection: "online",
      refresh: { current: nothing },
      Alert: { alert: () => assert.fail("asked something") },
      notOnDevice: {},
      setAuditRecord: nothing,
      setPeopleBack: nothing,
      setLabelScreen: nothing,
      clearPushTap: () => {
        pressed = null;
        changed();
      },
      notifications: { open: () => opened.push("feed, by Back") },
    },
  ) as () => {
    session: Session;
    screen: string | null;
    onOpenScreen: (screen: string) => void;
    rule: Shown["rule"];
  };

  const inboxOnly = [
    "setSheetOpen",
    "setWorkOrderOpen",
    "setFlagsOpen",
    "setInboxNav",
    "setPmTrailIn",
    "setMyRequestsSite",
    "setComplianceSite",
    "setBacklogSite",
    "setWorkReportIn",
    "setCustomIn",
    "setScannedStockActive",
    "setPresses",
    "openTappedApproval",
    "setFirstWeekIn",
    "setReadyWork",
    "setScrollTopAsked",
    "leaveInbox",
  ];
  const PhoneShell = compile(
    `return ({ session, onSiteChange, onOpenRule, onPushTapOpened, pressedTap }) => {
      // As useTapInTheClear, with no window in the way: the next draw has it.
      const [pushTap, setClear] = useState(null);
      useEffect(() => setClear(pressedTap), [pressedTap]);
      const site = currentSite(session);
      ${made(phoneShell, "openInboxRecord")}
      ${made(phoneShell, "openTarget")}
      ${made(phoneShell, "tapSwitching")}
      ${effect(phoneShell, "tapPlan(pushTap, here)")}
      return { openTarget };
    }`,
    {
      ...child,
      currentSite,
      purchaseTargetOf,
      tapPlan,
      ...Object.fromEntries(inboxOnly.map((name) => [name, nothing])),
      setTab: (tab: string) => opened.push(tab),
      setFetching: () => assert.fail("waited for a sync"),
      feed: { state: { saved: { rows: [] } }, recordOnPhone: () => false },
      feedOpened: () => opened.push("feed"),
      inboxShown: true,
      inboxList: null,
      inbox: {},
      customOpen: false,
      reader: null,
      parts: undefined,
      assets: { show: nothing },
    },
  ) as (props: Record<string, unknown>) => {
    openTarget: (target: object) => void;
  };

  /** Draws until nothing changes. As React does, a commit runs every layout
   * effect before any other, and in each round the shell's before SignedIn's. */
  const show = (): Shown => {
    for (let pass = 0; pass < 10; pass++) {
      dirty = false;
      parent.begin();
      const props = SignedIn();
      child.begin();
      const shell = PhoneShell({ ...props, pressedTap: pressed });
      const { rule } = props;
      const site = currentSite(props.session).id;
      drawn.push(
        props.screen === null
          ? "Inbox"
          : `${props.screen} at ${site === A.id ? "A" : "B"}${rule?.openRule ? ` on ${rule.openRule}` : ""}`,
      );
      const due = [child, parent].flatMap((c) => c.due.splice(0));
      for (const layout of [true, false])
        for (const e of due) if (e.layout === layout) e.run();
      if (!dirty)
        return {
          site,
          over: props.screen,
          ...(rule && { rule }),
          openManage: props.onOpenScreen,
          openRow: (id) =>
            shell.openTarget({
              kind: "open",
              table: "automation_rule",
              id,
              code: null,
              name: "",
            }),
        };
    }
    return assert.fail("never settled");
  };
  return {
    show,
    opened,
    drawn: () => drawn.splice(0),
    /** Hum's answer to a session check. */
    hears(next: { a: Role[]; b: Role[] }) {
      profile = { ...profile, view: view(next) };
      return show();
    },
    /** A pause's push, tapped. */
    taps(id: string, siteId: string | null) {
      pressed = {
        kind: "record",
        table: "automation_rule",
        id,
        siteId,
        code: null,
      };
      return show();
    },
    waiting: () => pressed,
  };
}

const planner = { a: ["Planner"], b: ["Planner"] } satisfies {
  a: Role[];
  b: Role[];
};
const lostA = { a: [], b: ["Planner"] } satisfies { a: Role[]; b: Role[] };

test("a pause's push for a site the person lost opens the Inbox where they are, and no rule", () => {
  for (const siteId of [A.id, null]) {
    const p = phone(B, lostA);
    p.show();
    p.drawn();
    const after = p.taps("rule-a", siteId);
    assert.deepEqual([...new Set(p.drawn())], ["Inbox"]);
    assert.equal(after.site, B.id);
    assert.deepEqual(p.opened, ["inbox", "feed"]);
    assert.equal(p.waiting(), null);
    // It left nothing for a later visit from Manage.
    after.openManage("automation");
    assert.equal(p.show().rule?.openRule, undefined);
  }
});

test("a pause's push for another site the person has opens that site, then its rule", () => {
  const p = phone(B, planner);
  p.show();
  p.drawn();
  const after = p.taps("rule-a", A.id);
  assert.equal(after.site, A.id);
  assert.deepEqual([after.rule?.site, after.rule?.openRule], [A.id, "rule-a"]);
  assert.ok(!p.drawn().some((d) => d.includes("at B")));
  after.rule?.onClose();
  assert.equal(p.show().over, null);
  assert.deepEqual(p.opened, ["inbox", "feed, by Back"]);
});

test("a push for another site's pause replaces the rule or the Manage screen already open", () => {
  // A Planner has no AI screen, so the switch to B closes that one too.
  for (const from of ["rule", "ai", "automation"]) {
    const p = phone(A, { a: ["Admin"], b: ["Planner"] });
    if (from === "rule") p.show().openRow("rule-a");
    else p.show().openManage(from);
    assert.equal(p.show().over, from === "ai" ? "ai" : "automation");
    const after = p.taps("rule-b", B.id);
    assert.deepEqual(
      [after.rule?.site, after.rule?.openRule],
      [B.id, "rule-b"],
      from,
    );
  }
});

for (const how of ["row", "push"])
  test(`losing the site of a rule opened from its ${how} closes it to the Inbox at the next site`, () => {
    const p = phone(A, planner);
    if (how === "row") p.show().openRow("rule-a");
    else p.taps("rule-a", A.id);
    assert.equal(p.show().rule?.openRule, "rule-a");
    p.drawn();
    p.opened.splice(0);
    const after = p.hears(lostA);
    // Not B's list for one draw.
    assert.deepEqual([...new Set(p.drawn())], ["Inbox"]);
    assert.equal(after.site, B.id);
    // Nobody pressed anything, so Hum isn't told that they looked.
    assert.deepEqual(p.opened, []);
    // Getting the site back, or an older answer that still has it, opens nothing.
    assert.deepEqual(
      [p.hears(planner).site, p.show().over],
      [B.id, null],
      "stays at B",
    );
    p.show().openManage("automation");
    const list = p.show().rule;
    assert.deepEqual([list?.site, list?.openRule], [B.id, undefined]);
  });

test("a site the phone still lists opens its rule, and closes to the Inbox once Hum says it is gone", () => {
  const p = phone(B, planner);
  p.show();
  assert.equal(p.taps("rule-a", A.id).rule?.site, A.id);
  p.drawn();
  const after = p.hears(lostA);
  assert.deepEqual([after.site, after.over], [B.id, null]);
  assert.deepEqual([...new Set(p.drawn())], ["Inbox"]);
});

test("losing the role at the rule's own site closes it to the Inbox there", () => {
  const p = phone(A, planner);
  p.show().openRow("rule-a");
  p.show();
  const after = p.hears({ a: ["Technician"], b: ["Planner"] });
  assert.deepEqual([after.site, after.over], [A.id, null]);
  // Another role that builds rules keeps it, and so does losing the other site.
  const q = phone(A, planner);
  q.show().openRow("rule-a");
  q.show();
  for (const next of [
    { a: ["Manager"], b: ["Planner"] },
    { a: ["Manager"], b: [] },
  ] satisfies { a: Role[]; b: Role[] }[])
    assert.equal(q.hears(next).rule?.openRule, "rule-a");
});

test("Automation rules opened from Manage has no rule, stays through a site loss and closes without the feed", () => {
  const p = phone(A, planner);
  p.show().openManage("automation");
  assert.deepEqual(
    [p.show().rule?.site, p.show().rule?.openRule],
    [A.id, undefined],
  );
  const after = p.hears(lostA);
  assert.deepEqual([after.rule?.site, after.rule?.openRule], [B.id, undefined]);
  after.rule?.onClose();
  assert.equal(p.show().over, null);
  assert.deepEqual(p.opened, []);
});

for (const late of [
  { rules: [] },
  { error: "not_found" },
  { error: "session_ended" },
])
  test(`${"rules" in late ? "the lost site's rules" : late.error} arriving after the rule closed does nothing`, async () => {
    const answer = Promise.withResolvers<void>();
    let signal: AbortSignal | undefined;
    const screen = drawAutomation(
      async (_url, init) => {
        signal = init?.signal ?? undefined;
        await answer.promise;
        return Response.json(late, { status: "error" in late ? 401 : 200 });
      },
      {
        server: "https://plant.invalid",
        token: "key-1",
        site: { ...A, name: "Dallas", time_zone: "America/Chicago" },
        admin: false,
        online: true,
        openRule: "rule-a",
      },
      { platform: "ios" },
    );
    screen.show();
    assert.equal(signal?.aborted, false);
    screen.unmount();
    assert.equal(signal?.aborted, true);
    answer.resolve();
    for (let i = 0; i < 5; i++) await new Promise((go) => setImmediate(go));
    assert.deepEqual([screen.lost, screen.closed], [[], []]);
  });
