#!/usr/bin/env node
/**
 * Late evidence about temporary fixes, waiting in the review queue (#1726).
 * Every name is made up. It adds to the base fixture at Dallas Plant 02:
 *
 *   HUM_FIXTURE=late-fixes pnpm dev:fixture    (after the base fixture)
 *   HUM_URL=<api> node scripts/dev-fixture-late-fixes.mjs    (on a live run, once)
 *
 * Everything goes through Hum's public routes and the phone's sync push, so
 * Hum itself decides what is late. Then it reads the review queue back, fails
 * if an entry isn't as the table in
 * .agents/skills/verify-hum/features/review-queue.md says, and prints it.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const { parseReviewRow } = await import("../packages/session/src/review.ts");
// The web's own comparison, so the script reads the rows a reviewer does.
const { comparisonOf } = await import("../apps/web/src/review-model.ts");

const server = process.env.HUM_URL ?? "http://localhost:4000";
const password = /const password = "([^"]+)"/.exec(
  fs.readFileSync(new URL("./dev-fixture.mjs", import.meta.url), "utf8"),
)?.[1];
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

const sessions = new Map();
/** Signs a fixture person in as a phone, once. */
async function session(name) {
  if (!sessions.has(name)) {
    const res = await fetch(`${server}/api/auth/sign-in`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: `${name.toLowerCase().replace(" ", ".")}@example.test`,
        password,
        client: "phone",
        device_id: randomUUID(),
      }),
    });
    if (!res.ok) throw new Error(`sign-in for ${name} failed: ${res.status}`);
    sessions.set(name, (await res.json()).token);
  }
  return sessions.get(name);
}

async function api(name, method, path, body) {
  const res = await fetch(`${server}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${await session(name)}`,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  if (!res.ok)
    throw new Error(`${name}: ${method} ${path}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

/** Lets corrective work be completed without close-out answers, as an Admin can in Settings. */
async function noAnswersNeeded(site) {
  const path = `/api/sites/${site}/close-out-settings`;
  const { version, rules, lists } = await api("Ada Admin", "GET", path);
  const entry = ({ key, name, retired_at }) => ({
    key,
    name,
    retired: retired_at !== null,
  });
  await api("Ada Admin", "PUT", path, {
    version,
    rules: {
      ...rules,
      corrective: { required: [], close_automatically: false },
    },
    lists: Object.fromEntries(
      Object.entries(lists).map(([type, three]) => [
        type,
        Object.fromEntries(
          Object.entries(three).map(([which, list]) => [
            which,
            list.filter(({ key }) => key !== "other").map(entry),
          ]),
        ),
      ]),
    ),
  });
}

export async function runLateFixes() {
  if (!LOOPBACK.has(new URL(server).hostname))
    throw new Error(
      "The late fixes fixture runs only against Hum on this computer.",
    );
  const { sites } = await api("Ada Admin", "GET", "/api/sites");
  const site = sites.find((s) => s.code === "D02")?.id;
  if (!site) throw new Error("run pnpm dev:fixture first (no D02 site)");
  const { assets } = await api(
    "Priya Nair",
    "GET",
    `/api/sites/${site}/assets`,
  );
  const { shifts, people } = await api(
    "Priya Nair",
    "GET",
    `/api/sites/${site}/schedule-setup`,
  );
  const shift = shifts.find((s) => s.name === "Day shift").id;
  const dana = people.find((p) => p.name === "Dana Reyes").id;
  await noAnswersNeeded(site);

  const day = new Date();
  while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);

  const jobs = new Map();
  const move = (who, job, kind, from, reason) =>
    api(who, "POST", `/api/work-orders/${job.id}/${kind}`, {
      from,
      ...(reason && { reason }),
    });
  /** A corrective job Dana leads, under way. */
  async function job(title, assetName) {
    const asset = assets.find((a) => a.name === assetName);
    assert.ok(asset, `no ${assetName}`);
    const { work_order: made } = await api(
      "Priya Nair",
      "POST",
      `/api/sites/${site}/work-orders`,
      {
        asset_id: asset.id,
        location_id: asset.location_id,
        title,
        work_type: "corrective",
        sub_type_id: null,
        description: null,
        estimated_hours: 1,
        urgency: "normal",
      },
    );
    const own = { id: made.id, code: made.code, title, asset: assetName };
    jobs.set(made.id, own);
    await api("Priya Nair", "PATCH", `/api/work-orders/${made.id}`, {
      lead_id: dana,
      assignee_ids: [],
    });
    await move("Priya Nair", own, "plan", "approved");
    await api("Priya Nair", "PATCH", `/api/work-orders/${made.id}`, {
      scheduled_day: day.toISOString().slice(0, 10),
      scheduled_shift_id: shift,
    });
    await move("Priya Nair", own, "schedule", "planned");
    await move("Sam Kim", own, "start", "scheduled");
    return own;
  }
  const close = async (own) => {
    await move("Dana Reyes", own, "complete", "in_progress");
    await move("Sam Kim", own, "close", "complete");
  };

  /** One statement, as the phone sends it when it finds a signal. */
  async function says(who, outcome, fix, round, said) {
    const at = new Date().toISOString();
    const {
      receipts: [receipt],
    } = await api(who, "POST", "/api/sync/push", {
      changes: [
        {
          change_id: randomUUID(),
          table: "temporary_fix_record",
          record_id: randomUUID(),
          site_id: site,
          op: "create",
          fields: { work_order_id: fix.id, round, decided_at: at, ...said },
          base: {},
          made_at: at,
          made_offline: true,
        },
      ],
    });
    assert.equal(receipt.outcome, outcome, JSON.stringify(receipt));
    return receipt.review_id;
  }
  const mark = (fix, round = 0) =>
    says("Dana Reyes", "applied", fix, round, { kind: "mark" });
  const link = (fix, repair, round = 0) =>
    says("Priya Nair", "applied", fix, round, {
      kind: "link",
      repair_id: repair.id,
    });
  const answered = (repair, answer, repair_round = 0) => ({
    kind: "answer",
    repair_id: repair.id,
    repair_round,
    answer,
    replaces: [],
  });

  const expected = [];
  const late = async (who, fix, said, text, on, state, round = 0) =>
    expected.push({
      id: await says(who, "late", fix, round, said),
      who,
      on,
      state,
      fix: round ? `${fix.code}, after it was reopened` : fix.code,
      code: fix.code,
      text,
      reason: said.reason,
      times: said.repair_round ? `${on.code} · ${said.repair_round}` : null,
    });
  const YES = "This work resolved it";

  // One repair for two fixes, whose own jobs have another status and asset.
  const clamp = await job("Clamp leaking air line", "Drive Motor M-304");
  const tape = await job("Tape torn infeed belt", "Cooling Fan F-304");
  const repair = await job("Replace air line and belt", "Palletizer PZ-1");
  for (const fix of [clamp, tape]) {
    await mark(fix);
    await link(fix, repair);
  }
  await move("Dana Reyes", tape, "complete", "in_progress");
  await close(repair);
  await late(
    "Dana Reyes",
    clamp,
    answered(repair, "yes"),
    YES,
    repair,
    "closed",
  );
  await late(
    "Dana Reyes",
    tape,
    answered(repair, "yes"),
    YES,
    repair,
    "closed",
  );

  // A late mark, and the late resolution that waits for it.
  const shim = await job("Shim dock leveller lip", "Dock Leveller DL-1");
  await close(shim);
  await late(
    "Dana Reyes",
    shim,
    { kind: "mark" },
    "This fix was temporary",
    shim,
    "closed",
  );
  await late(
    "Mei Tanaka",
    shim,
    { kind: "resolve", reason: "Lip replaced by the maker" },
    "Resolved elsewhere",
    shim,
    "closed",
  );

  // A late link: its repair was Closed first.
  const hose = await job("Replace cooling hose", "Cooling Fan F-304");
  await close(hose);
  await late(
    "Priya Nair",
    clamp,
    { kind: "link", repair_id: hose.id },
    "Linked to work that will fix it for good",
    hose,
    "closed",
  );

  // A late No and a late "unsure", each against a Yes already counted.
  for (const [answer, text, title] of [
    ["no", "This work didn’t resolve it", "Wedge loose guard"],
    ["unsure", "Not sure this work resolved it", "Tie back loose cable"],
  ]) {
    const fix = await job(title, "Drive Motor M-304");
    const lasting = await job(`${title}: lasting repair`, "Palletizer PZ-1");
    await mark(fix);
    await link(fix, lasting);
    await says("Dana Reyes", "applied", fix, 0, answered(lasting, "yes"));
    await close(lasting);
    await late(
      "Dana Reyes",
      fix,
      answered(lasting, answer),
      text,
      lasting,
      "closed",
    );
  }

  // Two rounds of one fix on one repair.
  const twice = await job("Pack leaking gland", "Drive Motor M-304");
  const gland = await job("Replace gland", "Palletizer PZ-1");
  await mark(twice);
  await link(twice, gland);
  await move("Dana Reyes", twice, "complete", "in_progress");
  await move("Sam Kim", twice, "back", "complete", "It leaks again");
  await mark(twice, 1);
  await link(twice, gland, 1);
  await close(gland);
  for (const round of [0, 1])
    await late(
      "Dana Reyes",
      twice,
      answered(gland, "yes"),
      YES,
      gland,
      "closed",
      round,
    );

  // A repair brought back twice before it was Closed: the count is its own.
  const rail = await job("Shim worn guide rail", "Drive Motor M-304");
  const newRail = await job("Replace guide rail", "Palletizer PZ-1");
  await mark(rail);
  await link(rail, newRail);
  for (const why of ["Rail sits crooked", "One bolt is missing"]) {
    await move("Dana Reyes", newRail, "complete", "in_progress");
    await move("Sam Kim", newRail, "back", "complete", why);
  }
  await close(newRail);
  await late(
    "Dana Reyes",
    rail,
    answered(newRail, "yes", 2),
    YES,
    newRail,
    "closed",
  );

  const { review } = await api(
    "Sam Kim",
    "GET",
    `/api/sites/${site}/conflicts`,
  );
  for (const e of expected) {
    const found = review.find(({ row }) => row.id === e.id);
    assert.ok(found, `${e.text} isn't in the review queue`);
    const { record } = found;
    assert.deepEqual(
      [record.work_order_id, record.code, record.name, record.state],
      [e.on.id, e.on.code, e.on.title, e.state],
    );
    assert.equal(record.asset_retired, false);
    assert.equal(record.current_fields.temporary_fix_code, e.code);
    const entry = parseReviewRow(found.row);
    assert.deepEqual(
      comparisonOf({ entry, record }).map(({ field, now }) => [field, now]),
      [
        ["Temporary fix", e.text],
        ["Repair job", e.fix],
        ...(e.times ? [["Times reopened", e.times]] : []),
        ...(e.reason ? [["Reason", e.reason]] : []),
      ],
    );
    const { work_order: opened } = await api(
      "Sam Kim",
      "GET",
      `/api/work-orders/${record.work_order_id}`,
    );
    assert.equal(
      assets.find((a) => a.id === opened.asset_id)?.name,
      e.on.asset,
    );
  }
  console.log(
    `${expected.length} late entries wait. Review them as sam.kim@example.test, password "${password}".`,
  );
  console.table(
    expected.map(({ who, on, state, text, fix, times }) => ({
      author: who,
      "job, and Open": `${on.code} ${on.title}`,
      status: state,
      asset: on.asset,
      "Temporary fix": text,
      "Repair job": fix,
      "Times reopened": times ?? "",
    })),
  );
}

// Run as a command (not imported), from any path, spaces and links included.
if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])
)
  await runLateFixes();
