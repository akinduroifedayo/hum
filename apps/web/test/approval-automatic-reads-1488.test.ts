import assert from "node:assert/strict";
import { after, afterEach, before, it, type TestContext } from "node:test";
import { AUTOMATIC_READ_HEADER, approvalPaths } from "@hum/session";
import type { Fetch } from "../src/api-call.ts";
import { createApprovalsApi } from "../src/approvals-api.ts";
import type { Approvals } from "../src/conflicts/useApprovals.ts";
import { createWorkOrdersApi } from "../src/work-orders-api.ts";
import { GRACE, item, queue, SAM } from "./approval-items.ts";
import { elements, mount, nameOf, one, unmountAll } from "./drive-component.ts";
import { settle } from "./drive-form.ts";

// Only the Approvals page's timers say a read is automatic, so an unattended
// page signs out and one in use doesn't (#1488).
const { ApprovalsInbox } = await import("../src/conflicts/ApprovalsInbox.tsx");
const { useApprovals } = await import("../src/conflicts/useApprovals.ts");

const POLL_MS = 15_000;
const page = globalThis as { document?: unknown };
before(() => {
  page.document = {
    visibilityState: "visible",
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
});
afterEach(unmountAll);
after(() => {
  delete page.document;
});

/** The page and the shell's copy of its queue, over what they really send. */
async function opened(t: TestContext) {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const asked: string[] = [];
  let answers: "all" | "no decision" | "none" = "all";
  const items = Object.fromEntries(
    ["a1", "a2"].map((id) => [
      id,
      item(id, { reassign: { people: [SAM], rule: null } as never }),
    ]),
  );
  const fetchImpl: Fetch = async (input, init) => {
    const path = String(input);
    const by = new Headers(init?.headers).get(AUTOMATIC_READ_HEADER);
    asked.push(`${by === "1" ? "timer" : "person"} ${init?.method} ${path}`);
    if (answers === "none")
      return Response.json({ error: "session_ended" }, { status: 401 });
    if (init?.method === "POST") throw new TypeError("no answer");
    if (path.includes("/sites/"))
      return Response.json({
        ...queue(Object.values(items)),
        may_see_everyone: true,
        scope: path.includes("everyone") ? "everyone" : "me",
      });
    return Response.json(items[path.split("/").at(-1) ?? ""]);
  };
  const api = createApprovalsApi(fetchImpl);
  const left: string[] = [];
  let approvals!: Approvals;
  const shell = mount(
    (given) => {
      approvals = useApprovals(given as never);
      return null;
    },
    { api, siteId: "s1", online: true, onSignedOut: () => left.push("shell") },
  );
  shell.tree();
  await settle();
  shell.tree();
  const props = () => ({
    api,
    approvals,
    personId: GRACE.id,
    siteName: "Dallas Plant 02",
    timeZone: "America/Chicago",
    layout: "wide",
    online: true,
    segments: null,
    opening: null,
    onOpened() {},
    notify() {},
    onOpenOrder() {},
    counts: { reloadCounts() {}, answeringApproval: () => () => {} },
    onSignedOut: () => left.push("page"),
  });
  const inbox = mount(ApprovalsInbox as never, props());
  const settled = async () => {
    for (let turn = 0; turn < 4; turn++) {
      shell.tree();
      inbox.update(props());
      inbox.tree();
      await settle();
    }
  };
  await settled();
  return {
    left,
    settled,
    approvals: () => approvals,
    find: (name: string) => one(inbox.tree(), name).props,
    row: (id: string) =>
      elements(inbox.tree()).find(
        (e) => nameOf(e) === "Row" && e.props.row?.row.approval_id === id,
      )?.props,
    expire: () => {
      answers = "none";
    },
    /** What was asked for since the last look. The past work follows the item (#1492). */
    asked: () => {
      const all = asked.splice(0);
      const follows = all.filter((a) => /similar-fixes$|brief$/.test(a));
      for (const a of follows) assert.match(a, /^timer /);
      return all.filter((a) => !follows.includes(a));
    },
    async tick() {
      t.mock.timers.tick(POLL_MS);
      await settled();
    },
  };
}
const read = (by: "timer" | "person", ...paths: string[]) =>
  paths.map((path) => `${by} GET ${path}`);
const QUEUE = approvalPaths.queue("s1", "me");
const EVERYONE = approvalPaths.queue("s1", "everyone");
const A1 = approvalPaths.item("a1");
const A2 = approvalPaths.item("a2");

it("marks what the timers read, not opening an item or changing whose", async (t) => {
  const at = await opened(t);
  assert.deepEqual(at.asked(), read("person", QUEUE, A1));
  await at.tick();
  assert.deepEqual(at.asked().sort(), read("timer", A1, QUEUE).sort());
  at.row("a2")?.onOpen("a2", false);
  await at.settled();
  assert.deepEqual(at.asked(), read("person", A2));
  at.approvals().setScope("everyone");
  await at.settled();
  assert.deepEqual(at.asked().sort(), read("person", A2, EVERYONE).sort());
  await at.tick();
  assert.deepEqual(at.asked().sort(), read("timer", A2, EVERYONE).sort());
});

it("marks no answer, and no Check again after one that was lost", async (t) => {
  const at = await opened(t);
  at.asked();
  at.find("ApprovalFoot").onApprove();
  await at.settled();
  assert.deepEqual(at.asked(), [`person POST ${approvalPaths.decision("a1")}`]);
  at.find("ApprovalFoot").onCheck();
  await at.settled();
  assert.deepEqual(at.asked().sort(), read("person", A1, QUEUE).sort());
  at.find("ApprovalFoot").onReassign();
  at.find("ReassignApproval").onReassign(SAM.id);
  await at.settled();
  assert.deepEqual(at.asked(), [
    `person POST ${approvalPaths.reassign("a1")}`,
    ...read("person", A1, QUEUE),
  ]);
});

it("marks no Submit again", async () => {
  const asked: (string | null)[] = [];
  const api = createWorkOrdersApi(async (_, init) => {
    asked.push(new Headers(init?.headers).get(AUTOMATIC_READ_HEADER));
    return Response.json({ error: "not_found" }, { status: 404 });
  });
  await api.submitApproval("w1", "a1");
  assert.deepEqual(asked, [null]);
});

it("signs out when a timer finds the session ended", async (t) => {
  const at = await opened(t);
  assert.deepEqual(at.left, []);
  at.expire();
  await at.tick();
  assert.deepEqual(at.left.sort(), ["page", "shell"]);
});
