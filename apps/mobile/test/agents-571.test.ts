import assert from "node:assert/strict";
import { register } from "node:module";
import { beforeEach, describe, it } from "node:test";
import type { AgentDetail, AgentKey, AgentRow, Role } from "@hum/session";
import { assertNoBannedTerms } from "../../web/test/glossary.ts";

// #571: the phone reads agents and revokes their keys. The confirm runs the
// real `ask-revoke` files with `react-native` swapped for a recording
// `Alert` and `ActionSheetIOS`.

type Button = { text: string; style?: string; onPress?: () => void };
type Options = { cancelable?: boolean; onDismiss?: () => void };
type AlertCall = [string, string, Button[], Options | undefined];
type SheetOptions = {
  title: string;
  message: string;
  options: string[];
  destructiveButtonIndex: number;
  cancelButtonIndex: number;
};
type SheetCall = [SheetOptions, (index: number) => void];

const alerts: AlertCall[] = [];
const sheets: SheetCall[] = [];
Object.assign(globalThis, { __alerts: alerts, __sheets: sheets });

const fake = `
  export const Alert = { alert: (...a) => globalThis.__alerts.push(a) };
  export const Platform = { OS: "ios" };
  export const ActionSheetIOS = {
    showActionSheetWithOptions: (...a) => globalThis.__sheets.push(a),
  };`;
register(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, next) {
      if (specifier === "react-native")
        return { shortCircuit: true, url: ${JSON.stringify(`data:text/javascript,${encodeURIComponent(fake)}`)} };
      return next(specifier, context);
    }`)}`,
);
const android = await import("../src/agents/ask-revoke.ts");
const ios = await import("../src/agents/ask-revoke.ios.ts");
const { systemWindows } = await import("../src/shell/system-window.ts");
const { agentsApi } = await import("../src/agents/api.ts");
const copy = await import("../src/agents/copy.ts");
const model = await import("../src/agents/model.ts");
const { sheetGroups } = await import("../src/shell/sheet.ts");
const { previewAs } = await import("../src/shell/session.ts");

const SERVER = "https://hum.example";
const TZ = "UTC";
const NOW = new Date("2026-12-04T15:00:00Z");
const D02 = { id: "s-d02", code: "D02", name: "Riverside Plant" };
const FW1 = { id: "s-fw1", code: "FW1", name: "Eastgate Works" };

function row(over: Partial<AgentRow>): AgentRow {
  return {
    id: "a-1",
    name: "Plant Copilot",
    acts_for: null,
    company_role: null,
    roles: ["Planner"],
    key_endings: ["7Q2m"],
    may_act: true,
    ...over,
  };
}

function key(over: Partial<AgentKey>): AgentKey {
  return {
    id: "k-1",
    last_four: "7Q2m",
    issued_at: "2026-12-02T10:00:00Z",
    issued_by_name: "Priya Natarajan",
    last_used_at: "2026-12-04T09:12:00Z",
    ...over,
  };
}

function detail(over: Partial<AgentDetail>): AgentDetail {
  return {
    id: "a-1",
    name: "Plant Copilot",
    acts_for: null,
    added_by: "Priya Natarajan",
    added_at: "2026-12-02T10:00:00Z",
    company_role: null,
    sites: [{ ...D02, roles: ["Planner"], may_edit: true }],
    keys: [key({})],
    revoked: null,
    may_act: true,
    may_edit_company_role: true,
    addable_sites: [],
    sign_in_sites: [D02.id],
    admins: { sites: [D02], hidden_sites: 0, company: false, yours: [D02] },
    ...over,
  };
}

describe("agent rows (#571)", () => {
  it("says who an agent acts for", () => {
    assert.equal(
      model.agentSubLine(row({})),
      "Service account · acts for nobody",
    );
    assert.equal(
      model.agentSubLine(row({ acts_for: { id: "p-1", name: "Lena Okafor" } })),
      "Acts for Lena Okafor · own key",
    );
  });

  it("shows the newest key's ending, or a dash once every key is revoked", () => {
    assert.deepEqual(model.rowKey(row({ key_endings: ["aa11", "7Q2m"] })), {
      ending: "…7Q2m",
      revoked: false,
    });
    assert.deepEqual(model.rowKey(row({ key_endings: [] })), {
      ending: "—",
      revoked: true,
    });
  });

  it("lists roles at the site, or the company role at every site", () => {
    assert.equal(
      model.agentRowRoles(row({ roles: ["Planner", "Storekeeper"] })),
      "Planner · Storekeeper",
    );
    assert.equal(
      model.agentRowRoles(row({ company_role: "Manager", roles: [] })),
      "Manager · Every site",
    );
    assert.equal(
      model.agentRowRoles(
        row({ company_role: "Viewer", roles: ["Planner", "Viewer"] }),
      ),
      "Planner · Viewer · Every site",
    );
  });

  it("filters by the agent's name or the person it acts for", () => {
    const rows = [
      row({ id: "a-1", name: "Plant Copilot" }),
      row({
        id: "a-2",
        name: "Stores Helper",
        acts_for: { id: "p-1", name: "Lena Okafor" },
      }),
    ];
    assert.deepEqual(
      model.filterAgents(rows, " copilot ").map((r) => r.id),
      ["a-1"],
    );
    assert.deepEqual(
      model.filterAgents(rows, "okafor").map((r) => r.id),
      ["a-2"],
    );
    assert.equal(model.filterAgents(rows, "").length, 2);
  });

  it("opens an agent online, or offline only when its page was loaded", () => {
    const saved = new Map([["a-1", detail({})]]);
    assert.equal(model.mayOpenAgent("a-2", true, new Map()), true);
    assert.equal(model.mayOpenAgent("a-1", false, saved), true);
    assert.equal(model.mayOpenAgent("a-2", false, saved), false);
  });
});

describe("agent screen (#571)", () => {
  it("puts the company role first and skips sites with no role", () => {
    const roles = model.agentRoles(
      detail({
        company_role: "Viewer",
        sites: [
          { ...D02, roles: ["Planner"], may_edit: true },
          { ...FW1, roles: [], may_edit: true },
        ],
      }),
    );
    assert.equal(roles.company, "Viewer");
    assert.deepEqual(
      roles.sites.map((s) => s.code),
      ["D02"],
    );
  });

  it("shows the time on the site's day, else the day", () => {
    assert.equal(model.whenText("2026-12-04T09:12:00Z", TZ, NOW), "09:12");
    assert.equal(model.whenText("2026-12-02T09:12:00Z", TZ, NOW), "2 Dec");
  });

  it("describes each active key: it works for the API and the MCP server, never expires", () => {
    assert.deepEqual(model.keyLine(key({}), TZ, NOW), {
      lead: "Key ending in",
      lastFour: "7Q2m",
      off: null,
      meta: "Issued 2 Dec by Priya Natarajan · no expiry · works for the API and the MCP server · Last used 09:12",
    });
    assert.equal(
      model.keyLine(key({ issued_by_name: null, last_used_at: null }), TZ, NOW)
        .meta,
      "Issued 2 Dec · no expiry · works for the API and the MCP server · Not used yet",
    );
  });

  it("says when each key was last used", () => {
    assert.deepEqual(model.keyLastUsed(key({}), TZ, NOW), {
      ending: "…7Q2m",
      used: "09:12",
    });
    assert.deepEqual(model.keyLastUsed(key({ last_used_at: null }), TZ, NOW), {
      ending: "…7Q2m",
      used: "Not used yet",
    });
  });

  it("says who revoked the last key and that its calls are refused", () => {
    assert.equal(
      model.revokedLine(
        { at: "2026-12-04T09:52:00Z", by_name: "Priya Natarajan" },
        TZ,
        NOW,
      ),
      "Key revoked · Priya Natarajan · 09:52 · its calls are refused.",
    );
    assert.equal(
      model.revokedLine({ at: "2026-12-04T09:52:00Z", by_name: null }, TZ, NOW),
      "Key revoked · 09:52 · its calls are refused.",
    );
  });

  it("tells an Admin who may not act which Admin may", () => {
    assert.equal(model.onlyAdminLine(detail({})), null);
    const blocked = (admins: AgentDetail["admins"]) =>
      model.onlyAdminLine(detail({ may_act: false, admins }));
    assert.equal(
      blocked({
        sites: [D02, FW1],
        hidden_sites: 0,
        company: false,
        yours: [D02],
      }),
      "Only an Admin at D02 and FW1 can change Plant Copilot’s key. You’re Admin at D02.",
    );
    assert.equal(
      blocked({ sites: [FW1], hidden_sites: 2, company: false, yours: [] }),
      "Only an Admin at FW1 and 2 sites you can’t see can change Plant Copilot’s key.",
    );
    assert.equal(
      blocked({ sites: [], hidden_sites: 1, company: false, yours: [] }),
      "Only an Admin at 1 site you can’t see can change Plant Copilot’s key.",
    );
    assert.equal(
      blocked({ sites: [], hidden_sites: 0, company: true, yours: [] }),
      "Only a company-level Admin can change Plant Copilot’s key.",
    );
  });

  it("joins three or more sites with commas and a final and", () => {
    assert.equal(model.andList(["D02", "FW1", "N03"]), "D02, FW1 and N03");
  });

  it("offers revoke online, to an Admin who may act, for an active key", () => {
    assert.equal(model.mayRevoke(detail({}), "k-1", true), true);
    assert.equal(model.mayRevoke(detail({}), "k-1", false), false);
    assert.equal(
      model.mayRevoke(detail({ may_act: false }), "k-1", true),
      false,
    );
    assert.equal(model.mayRevoke(detail({}), "k-gone", true), false);
  });

  it("maps refusals as the people screens do", () => {
    const refused = (error: string) =>
      model.agentOutcome({
        kind: "refused",
        error: { error } as never,
      }).kind;
    assert.equal(refused("not_allowed"), "refused");
    assert.equal(refused("not_found"), "stale");
    assert.equal(refused("signed_out"), "lost");
    assert.deepEqual(model.agentOutcome({ kind: "unreachable" }), {
      kind: "unreachable",
    });
  });
});

describe("an agent whose person's access ended (#1008)", () => {
  const lena = {
    id: "p-1",
    name: "Lena Okafor",
    access_ended_at: "2026-12-03T15:00:00Z",
  };
  const off = (over: Partial<AgentDetail> = {}) =>
    detail({ name: "Lena’s assistant", acts_for: lena, ...over });

  it("says on the row when access ended, and pills Key off or Keys off after Key revoked", () => {
    assert.equal(
      model.agentRowSubLine(row({ acts_for: lena }), TZ),
      "Acts for Lena Okafor · access ended 3 Dec",
    );
    assert.equal(
      model.agentRowSubLine(
        row({ acts_for: { ...lena, access_ended_at: null } }),
        TZ,
      ),
      "Acts for Lena Okafor · own key",
    );
    assert.deepEqual(model.rowMeta(row({ acts_for: lena, read_only: true })), {
      kind: "pill",
      icon: "people",
      label: "Key off",
    });
    assert.deepEqual(
      model.rowMeta(row({ acts_for: lena, key_endings: ["aa11", "7Q2m"] })),
      { kind: "pill", icon: "people", label: "Keys off" },
    );
    assert.deepEqual(model.rowMeta(row({ acts_for: lena, key_endings: [] })), {
      kind: "pill",
      icon: "lock",
      label: "Key revoked",
    });
  });

  it("writes a key as off until access is restored, under its ending", () => {
    assert.deepEqual(model.keyLine(key({}), TZ, NOW, off()), {
      lead: "Key ending in",
      lastFour: "7Q2m",
      off: "Off until Lena’s access is restored",
      meta: "Issued 2 Dec by Priya Natarajan · no expiry · Last used 09:12",
    });
    assert.equal(model.keyLine(key({}), TZ, NOW, detail({})).off, null);
  });

  it("writes the screen's note for one key, many keys, a revoked key and waiting proposals", () => {
    assert.deepEqual(model.agentKeyOffNote(off(), TZ), {
      title: "Key off: Lena Okafor’s access ended 3 Dec",
      body: "Calls from Lena’s assistant are refused. The same key works again if an Admin restores Lena’s access.",
    });
    assert.deepEqual(
      model.agentKeyOffNote(
        off({
          keys: [key({}), key({ id: "k-2", last_four: "aa11" })],
          revoked_keys: true,
          waiting_proposals: 3,
        }),
        TZ,
      ),
      {
        title: "Keys off: Lena Okafor’s access ended 3 Dec",
        body: "Calls from Lena’s assistant are refused. The same keys work again if an Admin restores Lena’s access. Revoked keys stay revoked. 3 proposals still wait for a person.",
      },
    );
    assert.equal(
      model.agentKeyOffNote(off({ waiting_proposals: 1 }), TZ)?.body,
      "Calls from Lena’s assistant are refused. The same key works again if an Admin restores Lena’s access. 1 proposal still waits for a person.",
    );
    assert.equal(model.agentKeyOffNote(off({ keys: [] }), TZ), null);
    assert.equal(model.agentKeyOffNote(detail({}), TZ), null);
  });
});

describe("revoke confirm (#571, #1046)", () => {
  beforeEach(() => {
    alerts.length = 0;
    sheets.length = 0;
  });

  it("asks on Android with Keep key and a destructive Revoke key", () => {
    let revoked = 0;
    android.askRevoke("Plant Copilot", 8, () => {
      revoked += 1;
    });
    const [title, body, buttons, options] = alerts[0] as AlertCall;
    assert.equal(title, "Revoke Plant Copilot’s key?");
    assert.equal(
      body,
      "Its next call is refused, on the API and the MCP server. Its 8 waiting proposals stay for a person to decide. You can issue a new key later.",
    );
    assert.deepEqual(
      buttons.map((b) => [b.text, b.style]),
      [
        ["Keep key", "cancel"],
        ["Revoke key", "destructive"],
      ],
    );
    buttons[0]?.onPress?.();
    options?.onDismiss?.();
    assert.equal(options?.cancelable, true);
    assert.equal(revoked, 0, "Keep key, Back or a tap outside keeps it");
    buttons[1]?.onPress?.();
    assert.equal(revoked, 1);
  });

  it("asks on iOS with an action sheet, Revoke key destructive", async () => {
    let revoked = 0;
    const ask = () => {
      ios.askRevoke("Plant Copilot", 1, () => {
        revoked += 1;
      });
      return sheets.at(-1) as SheetCall;
    };
    const [options, pick] = ask();
    assert.equal(options.title, "Revoke Plant Copilot’s key?");
    assert.equal(
      options.message,
      "Its next call is refused, on the API and the MCP server. Its 1 waiting proposal stays for a person to decide. You can issue a new key later.",
    );
    assert.equal(options.options[options.destructiveButtonIndex], "Revoke key");
    assert.equal(options.options[options.cancelButtonIndex], "Keep key");
    // Hum knows the sheet is up until it is answered (#1363).
    assert.equal(systemWindows.size, 1);
    pick(options.cancelButtonIndex);
    await new Promise(setImmediate);
    assert.equal(revoked, 0);
    assert.equal(systemWindows.size, 0);
    const [, pickAgain] = ask();
    pickAgain(options.destructiveButtonIndex);
    await new Promise(setImmediate);
    assert.equal(revoked, 1);
  });
});

describe("agents API client (#571)", () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const answer = (status: number, body: unknown) => ({
    fetch: async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    },
  });

  it("reads an agent and revokes a key on their own routes", async () => {
    calls.length = 0;
    const agent = detail({});
    assert.deepEqual(
      await agentsApi(SERVER, "t-1", answer(200, agent)).detail("a-1"),
      { kind: "ok", value: agent },
    );
    const after = detail({
      keys: [],
      revoked: { at: "2026-12-04T09:52:00Z", by_name: "Priya Natarajan" },
    });
    assert.deepEqual(
      await agentsApi(SERVER, "t-1", answer(200, { agent: after })).revoke(
        "a-1",
        "k-1",
      ),
      { kind: "ok", value: { agent: after } },
    );
    assert.equal(calls[0]?.url, `${SERVER}/api/agents/a-1`);
    assert.equal(calls[0]?.init.method, "GET");
    assert.equal(calls[1]?.url, `${SERVER}/api/agents/a-1/keys/k-1/revoke`);
    assert.equal(calls[1]?.init.method, "POST");
    for (const { init } of calls)
      assert.equal(
        new Headers(init.headers).get("x-hum-agent-writes"),
        "meter_reading,comment,comment_edit,comment_withdraw,status_move,request_create",
      );
  });
});

describe("Manage › Agents (#571)", () => {
  const manage = (role: Role) =>
    sheetGroups(previewAs(role))
      .find((g) => g.id === "manage")
      ?.rows.flatMap((r) => (r.kind === "screen" ? [r.id] : [])) ?? [];

  it("shows the Agents row to an Admin only, after People & roles", () => {
    const admin = manage("Admin");
    assert.equal(admin.indexOf("agents"), admin.indexOf("people") + 1);
    for (const role of ["Manager", "Supervisor", "Planner"] as const)
      assert.equal(manage(role).includes("agents"), false, role);
  });
});

describe("agents words (#571)", () => {
  const words = (value: unknown): string[] => {
    if (typeof value === "string") return [value];
    if (typeof value === "function")
      return [String(value("Plant Copilot", "09:12", "D02"))];
    return Object.values(value as object).flatMap(words);
  };
  const all = words(copy);

  it("keeps the glossary's banned words out", () => {
    assertNoBannedTerms(all);
  });

  // #573 brings read-only to phones: agents-573.test.ts covers its words.
  it("never offers a grant, end access or an audit link here", () => {
    for (const text of all)
      assert.doesNotMatch(
        text,
        /proposals only|never granted|end access|remove agent|last change|open in audit|copy|issue new key/i,
        text,
      );
  });
});
