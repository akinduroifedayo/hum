// Merges the two runs and checks each behaviour. node check.mjs <dir with results-*.json> <results.json>
import { readFileSync, writeFileSync } from "node:fs";
const [dir, out] = process.argv.slice(2);
const read = (n) => JSON.parse(readFileSync(`${dir}/${n}.json`, "utf8"));
const before = read("results-before"), after = read("results-after");
const DOCK = "Dock Leveller DL-1", MOTOR = "Drive Motor M-304";
const asks = (s, field = "34") => s.leave_dialog && s.estimate_sheet && s.field === field;
const at = (s, i, h) => !s.leave_dialog && !s.estimate_sheet && s.history_index === i && s.visible_heading === h;
const kept = (s, i) => !s.leave_dialog && s.estimate_sheet && s.field === "34" && s.history_index === i;
const same = (r) => r.work_order_writes === 0 && JSON.stringify(r.saved_before) === JSON.stringify(r.saved_after);
const refused = (r) => { const [a, b] = r.steps; return kept(a, 1) && a.save_disabled && /is locked\. Nothing was changed\./.test(a.refusal[0]) && r.saved_after.estimated_cost === 123.45 && r.saved_after.cost_audit_rows === 1 && asks(b); };
const rules = {
  core: ["Back asks; Keep editing keeps 34; Discard goes to the asset; nothing saved", (r) => asks(r.steps[2]) && kept(r.steps[3], 1) && asks(r.steps[4]) && at(r.steps[5], 0, DOCK) && same(r)],
  "typed-control": ["Typed 987.65, Back asks", (r) => asks(r.steps[0], "987.65") && at(r.steps[1], 0, DOCK) && same(r)],
  unchanged: ["Opened, Back: no question", (r) => at(r.steps[0], 0, DOCK) && same(r)],
  "equal-to-saved": ["Suggestion equals saved: no question", (r) => at(r.steps[1], 0, DOCK) && same(r)],
  reload: ["Reload asks through beforeunload; staying keeps 34", (r) => r.steps[0].note === "beforeunload=1" && kept(r.steps[0], 1) && same(r)],
  ...Object.fromEntries(["cancel", "escape", "close-x"].map((k) => [k, [`${k} closes without a question; so does Back after it`, (r) => !r.steps[0].leave_dialog && !r.steps[0].estimate_sheet && at(r.steps[1], 0, DOCK) && same(r)]])),
  "back-back-discard": ["Back twice, Discard: entry 0", (r) => asks(r.steps[1]) && at(r.steps[2], 0, MOTOR) && same(r)],
  "back-back-keep": ["Back twice, Keep editing: back on entry 2 with 34", (r) => asks(r.steps[0]) && kept(r.steps[1], 2) && same(r)],
  "back-forward": ["Back then Forward closes the question and keeps 34; next Back asks, Discard: entry 1", (r) => asks(r.steps[0]) && kept(r.steps[1], 2) && asks(r.steps[2]) && at(r.steps[3], 1, DOCK) && same(r)],
  "back-back-forward-discard": ["Back, Back, Forward, Discard: entry 1", (r) => asks(r.steps[0]) && at(r.steps[1], 1, DOCK) && same(r)],
  "queued-burst": ["Two queued history.back(), Discard: entry 0", (r) => asks(r.steps[0]) && at(r.steps[1], 0, MOTOR) && same(r)],
  save: ["Save changes saves 34 with one audit row; no question then or on Back", (r) => !r.steps[0].leave_dialog && !r.steps[0].estimate_sheet && at(r.steps[1], 0, DOCK) && r.work_order_writes === 1 && r.saved_after.estimated_cost === 34 && r.saved_after.cost_audit_rows === r.saved_before.cost_audit_rows + 1],
  "closed-by-someone-else": ["Closed by Sam: refusal, Save disabled, 34 kept, not saved; Back asks", refused],
  "cancelled-by-someone-else": ["Cancelled by Sam: same", refused],
};
const checks = [];
for (const run of [before, after]) for (const [width, { scenarios }] of Object.entries(run.widths)) for (const [name, [behaviour, ok]] of Object.entries(rules)) {
  let holds = false; try { holds = !scenarios[name].error && Boolean(ok(scenarios[name])); } catch {}
  checks.push({ run: run.label, width: Number(width), scenario: name, behaviour, holds });
}
const note = "On both revisions typed-back-to-saved asks: typing marks the window until it closes (typedInWindow), whatever the value.";
writeFileSync(out, `${JSON.stringify({ note, not_run: ["Pressing the browser's own toolbar button: Back is Playwright goBack/goForward (CDP history navigation) and history.back()", "Firefox and WebKit"], checks, before, after }, null, 2)}\n`);
for (const c of checks) console.log(c.run, c.width, c.holds ? "holds" : "DOES NOT HOLD", c.scenario);
