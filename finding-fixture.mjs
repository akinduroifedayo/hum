// Invented data for #1701: an inspection with one finding of each answer.
// Run from a checkout root against a verify-hum run (see replay).
import { randomUUID } from "node:crypto";
import fs from "node:fs";
const server = process.env.HUM_URL ?? "http://127.0.0.1:4867";
const password = /const password = "([^"]+)"/.exec(fs.readFileSync("scripts/dev-fixture.mjs", "utf8"))[1];
const call = async (token, method, path, body, want = [200, 201]) => {
  const res = await fetch(server + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = JSON.parse((await res.text()) || "null");
  if (!want.includes(res.status)) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(json)}`);
  return json;
};
const signIn = async (email) =>
  call(null, "POST", "/api/auth/sign-in", { email, password, client: "phone", device_id: randomUUID() });
const { token: priya, sites } = await signIn("priya.nair@example.test");
const { token: dana } = await signIn("dana.reyes@example.test");
const { token: ada } = await signIn("ada.admin@example.test");
const site = sites[0].id;
const orders = await call(priya, "GET", `/api/sites/${site}/work-orders`);
const list = orders.work_orders ?? orders.items ?? orders.rows;
const find = (title) => list.find((w) => w.title === title);
const inspection = find("Replace bearing on M-304");
const repair = find("Check cooling fan F-304 vibration");
const wo = `/api/work-orders/${inspection.id}`;
const steps = [];
for (const title of ["Guard panels fitted and undamaged", "Light curtain stops the infeed"]) {
  await call(priya, "POST", `${wo}/checklist/steps`, { kind: "pass_fail", title, required: true });
}
const checklist = (await call(priya, "GET", `${wo}/checklist`)).steps;
if (inspection.status === "scheduled")
  await call(dana, "POST", `${wo}/start`, { from: inspection.status });
for (const step of checklist) {
  const id = randomUUID();
  await call(dana, "POST", `${wo}/checklist/results`, { id, step_id: step.id, outcome: "fail" });
  steps.push(id);
}
await call(dana, "POST", `${wo}/checklist/findings/${steps[0]}/responses`, {
  id: randomUUID(), kind: "no_action", reason: "Panel was off for cleaning and is refitted",
});
await call(priya, "POST", `${wo}/checklist/findings/${steps[1]}/responses`, {
  id: randomUUID(), kind: "link", linked_work_order_id: repair.id,
});
const audit = await call(ada, "GET", `/api/sites/${site}/audit?table=work_order&record=${inspection.id}`);
for (const e of audit.entries.filter((e) => e.table === "checklist_finding_response"))
  console.log(e.code, "|", e.action, "|", e.fields.filter((f) => f.after).map((f) => `${f.name}: ${f.after}`).join("; "));
