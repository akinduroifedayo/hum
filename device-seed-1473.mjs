// The sample data for device-plan-1473.md. Invented names only.
// HUM_URL=http://127.0.0.1:4000 node device-seed-1473.mjs <step>
// Run it from the root of the checkout, after `pnpm dev:fixture`, whose sample
// password it reads. The programs' keys stay in device-seed-state.json
// beside this file, readable by you alone: delete it when you are done.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const URL_ = process.env.HUM_URL ?? "http://127.0.0.1:4000", FILE = `${import.meta.dirname}/device-seed-state.json`, STEP = process.argv[2];
const password = /const password = "([^"]+)"/.exec(readFileSync("scripts/dev-fixture.mjs", "utf8"))[1];
const s = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};
const save = () => writeFileSync(FILE, JSON.stringify(s), { mode: 0o600 });
const api = async (token, method, path, body, want = [200, 201, 202]) => {
  const r = await fetch(URL_ + path, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "x-hum-request-id": randomUUID(), "x-hum-agent-writes": "meter_reading,comment,comment_edit" }, body: body && JSON.stringify(body) });
  const text = await r.text(); if (!want.includes(r.status)) throw new Error(`${method} ${path}: ${r.status} ${text}`); return text ? JSON.parse(text) : null;
};
const signIn = async (who) => (await api("", "POST", "/api/auth/sign-in", { email: `${who}@example.test`, password, client: "phone", device_id: randomUUID() })).token;
const ada = await signIn("ada.admin"), priya = await signIn("priya.nair");
const words = (body, reason) => ({ body, reason, mentions: [...body.matchAll(/@Dana Reyes/g)].map((m) => ({ kind: "person", id: s.dana, label: "Dana Reyes", at: m.index })) });
const comments = (c = "") => `/api/work-orders/${s.order.id}/comments${c}`;
const grant = (agent, on) => api(ada, "PUT", `/api/agents/${agent.id}/grants`, { site_id: s.site, action: "commentOnWorkOrders", on });
const direct = async (agent, method, path, body) => { await grant(agent, true); try { return (await api(agent.key, method, path, body)).written.comment.id; } finally { await grant(agent, false); } };
const confirm = async (id, extra = {}) => { const { proposal } = await api(priya, "GET", `/api/agent-proposals/${id}`); await api(priya, "POST", `/api/agent-proposals/${id}/confirm`, { seen: proposal.seen, ...extra }); console.log("Confirmed by Priya Nair. Hum posts it after the 10 second Undo; waiting 15 s."); await new Promise((r) => setTimeout(r, 15000)); const now = (await api(priya, "GET", `/api/agent-proposals/${id}`)).proposal; console.log("It is", now.state); };
const propose = async (text) => (await api(s.watch.key, "POST", comments(), words(text, "Seen in the alarm list."))).proposal.id;
const STEPS = {
  async setup() {
    const all = await api(ada, "GET", "/api/sites"); s.site = (all.sites ?? all).find((x) => x.code === "D02").id;
    s.dana = (await api(ada, "GET", `/api/people?site=${s.site}`)).people.find((p) => p.name === "Dana Reyes").id;
    const add = async (name, kind, role) => { const m = await api(ada, "POST", "/api/agents", { name, kind, acts_for_id: null, sites: [{ site_id: s.site, roles: [role] }], company_role: null }); return { id: m.agent.id, key: m.key.key }; };
    s.copilot = await add("Plant Copilot", "agent", "Planner"); s.watch = await add("Line Watch", "integration", "Technician");
    const list = Object.values(await api(priya, "GET", `/api/sites/${s.site}/work-orders`)).find(Array.isArray); const at = (await api(priya, "GET", `/api/work-orders/${list[0].id}`)).work_order;
    const { work_order } = await api(priya, "POST", `/api/sites/${s.site}/work-orders`, { asset_id: at.asset_id ?? null, location_id: at.asset_id ? null : at.location_id, title: "Belt speed low on line 3", work_type: "corrective", sub_type_id: null, description: null, estimated_hours: null, urgency: "normal" });
    s.order = { id: work_order.id, code: work_order.code }; save();
    const dana = await signIn("dana.reyes"); await api(dana, "POST", "/api/comments", { id: randomUUID(), table: "work_order", record: s.order.id, body: "Checked at the start of the shift. It still slips.", mentions: [] });
    console.log("Use work order", s.order.code, "Belt speed low on line 3, at D02");
  },
  granted: () => direct(s.copilot, "POST", comments(), words("Speed fell to 40 m/min at 05:10.", "Seen in the run log.")),
  confirmed: async () => confirm(await propose("The drive tripped twice last night.")),
  "confirmed-edited": async () => confirm(await propose("Belt slips at start."), { edits: { comment: "Belt slips at start, line 3 only." }, mentions: [] }),
  async edited() { s.latest = await direct(s.watch, "POST", comments(), words("Guard switch tripped twice.", "Seen in the log.")); save(); await direct(s.watch, "PATCH", comments(`/${s.latest}`), words("Guard switch tripped three times.", "Counted again.")); },
  async withdraw() { if (!s.latest) throw new Error("Run `edited` first"); await api(s.watch.key, "POST", comments(`/${s.latest}/withdraw`), {}); },
  mention: () => direct(s.watch, "POST", comments(), words("@Dana Reyes can you look at the belt?", "It slipped again.")),
  async many() { for (const n of [1, 2]) await direct(s.watch, "POST", comments(), words(`@Dana Reyes stop ${n} of 2 tonight.`, "Counted.")); },
};
if (!STEPS[STEP]) { console.error("Steps:", Object.keys(STEPS).join(", ")); process.exit(2); }
await STEPS[STEP](); console.log(STEP, "done");
