import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type HomePin,
  openingPmComplianceView,
  type PmComplianceAnswer,
  type PmComplianceFilters,
  parsePmComplianceAnswer,
  pmPinCard,
} from "@hum/session";
import type { Answer } from "../src/auth/api.ts";
import { homePinsApi } from "../src/home/pins-api.ts";
import {
  type ComplianceApi,
  type ComplianceError,
  complianceApi,
} from "../src/pm-compliance/api.ts";
import {
  type ComplianceFile,
  complianceCache,
} from "../src/pm-compliance/cache.ts";
import { PM_COMPLIANCE_START } from "../src/pm-compliance/model.ts";
import { complianceStore } from "../src/pm-compliance/store.ts";
import { complianceViewsApi } from "../src/pm-compliance/views-api.ts";

const SERVER = "https://hum.example.test";
const crew = "10000000-0000-4000-8000-000000000001";
const dayCrew: PmComplianceFilters = {
  ...openingPmComplianceView.filters,
  crew,
};
const saved = {
  id: "20000000-0000-4000-8000-000000000001",
  revision: 1,
  name: "Day crew",
  settings: { ...openingPmComplianceView, filters: dayCrew },
};
const { id, ...asked } = saved;
const pinOf = (filters: PmComplianceFilters) =>
  ({
    id: "30000000-0000-4000-8000-000000000001",
    kind: "pm_compliance",
    view_id: id,
    link: "linked",
    state: "available",
    name: saved.name,
    settings: { ...saved.settings, filters },
  }) satisfies HomePin;

function server(status: number, body: unknown) {
  const calls: [method: string, url: string, body: unknown][] = [];
  const options = {
    fetch: async (url: string, init: RequestInit) => {
      const sent = new Headers(init.headers);
      assert.equal(sent.get("authorization"), "Bearer token");
      calls.push([
        init.method ?? "GET",
        url,
        init.body ? JSON.parse(String(init.body)) : null,
      ]);
      return new Response(body === null ? null : JSON.stringify(body), {
        status,
      });
    },
  };
  return { options, calls };
}

it("lists, saves and removes a person's PM compliance views at the open site", async () => {
  const api = ({ options }: ReturnType<typeof server>) =>
    complianceViewsApi(SERVER, "token", "s 1", options);
  const list = server(200, { views: [saved] });
  assert.deepEqual(await api(list).list(), { kind: "ok", value: [saved] });
  const save = server(200, saved);
  assert.deepEqual(await api(save).save(id, asked), {
    kind: "ok",
    value: saved,
  });
  const remove = server(204, null);
  assert.partialDeepStrictEqual(await api(remove).remove(id), { kind: "ok" });
  const path = `${SERVER}/api/sites/s%201/pm-compliance-views`;
  assert.deepEqual(
    [...list.calls, ...save.calls, ...remove.calls],
    [
      ["GET", path, null],
      ["PUT", `${path}/${id}`, asked],
      ["DELETE", `${path}/${id}`, {}],
    ],
  );
  const stale = server(409, { error: "pm_compliance_view_changed" });
  assert.deepEqual(await api(stale).save(id, asked), {
    kind: "refused",
    error: { error: "pm_compliance_view_changed" },
  });
});

it("reads a PM compliance pin, and asks for its numbers by its own settings", async () => {
  const pin = pinOf(dayCrew);
  const listed = server(200, { pins: [pin] });
  assert.deepEqual(
    await homePinsApi(SERVER, "token", "s1", listed.options).list(),
    { kind: "ok", value: [pin] },
  );
  const { options, calls } = server(404, { error: "not_found" });
  const { range, filters } = pin.settings;
  await complianceApi(SERVER, "token", "s1", options).summary(range, filters);
  assert.equal(
    calls[0]?.[1],
    `${SERVER}/api/sites/s1/pm-compliance?days=30&crew=${crew}`,
  );
});

it("asks for the cycles behind a number inside the view's filters", async () => {
  const asset = "10000000-0000-4000-8000-000000000002";
  const { options, calls } = server(404, { error: "not_found" });
  const api = complianceApi(SERVER, "token", "s1", options);
  const both = { ...dayCrew, asset };
  await api.cycles(
    PM_COMPLIANCE_START,
    { number: "late", group: { kind: "site", part: true } },
    both,
  );
  await api.cycles(
    PM_COMPLIANCE_START,
    {
      number: "due",
      group: { kind: "asset", asset: { id: asset, name: "CS-3", code: null } },
    },
    both,
  );
  await api.cycles(PM_COMPLIANCE_START, {
    number: "due",
    group: { kind: "site" },
  });
  const path = `${SERVER}/api/sites/s1/pm-compliance/cycles?days=30`;
  assert.deepEqual(
    calls.map(([, url]) => url),
    [
      `${path}&outcome=late&crew=${crew}&asset=${asset}`,
      `${path}&asset=${asset}&crew=${crew}`,
      path,
    ],
  );
});

function answer(due: number, part = false): PmComplianceAnswer {
  const none = { early: 0, late: 0, overdue: 0, skipped: 0 };
  return parsePmComplianceAnswer({
    ...(part && { scope: "subset" }),
    range: { from: "2026-11-13", to: "2026-12-12", today: "2026-12-12" },
    site: {
      due,
      left_out: 0,
      rate: 100,
      counts: { ...none, on_time: due, paused: 0, switched_off: 0 },
      shares: { ...none, on_time: 100 },
      target: part ? null : 95,
      state: part ? "no_target_set" : "on_target",
      more_on_time_needed: null,
    },
    crews: [],
    assets: [],
    switched_off: { pms: 0, cycles: 0, list: [] },
    assets_with_cycles: 0,
    definition: { metric: "Counted.", target: null, route: "By asset." },
  });
}

describe("PM compliance pins from the phone's report store", () => {
  const files = () => {
    const map = new Map<string, string>();
    const file: ComplianceFile = {
      get: (key) => map.get(key) ?? null,
      set: (key, value) => {
        map.set(key, value);
      },
      clear: () => map.clear(),
    };
    return complianceCache(file, {
      server: SERVER,
      personId: "p-1",
      siteId: "s-1",
    });
  };
  function open(cache = files()) {
    const answers: Answer<PmComplianceAnswer, ComplianceError>[] = [];
    const api: ComplianceApi = {
      summary: async () => answers.shift() ?? { kind: "unreachable" },
      cycles: async () => ({ kind: "unreachable" }),
      recovery: async () => ({ kind: "unreachable" }),
    };
    const store = complianceStore({
      api,
      cache,
      now: () => 42,
      onLost: () => assert.fail("signed out"),
    });
    const card = (filters: PmComplianceFilters) =>
      pmPinCard(
        pinOf(filters),
        (asks) => store.summary(asks.range, asks.filters).saved?.value ?? null,
      );
    return { store, answers, card, cache };
  }
  const whole = openingPmComplianceView.filters;

  it("shows a whole-site pin from the copy Reports shows, target and state included", async () => {
    const { store, answers, card } = open();
    answers.push({ kind: "ok", value: answer(120) });
    await store.loadSummary(PM_COMPLIANCE_START);
    const shown = card(whole);
    assert.ok(shown.state === "shown");
    assert.equal(shown.answer, store.summary(PM_COMPLIANCE_START).saved?.value);
    assert.deepEqual(shown.judgement, { target: 95, state: "on_target" });
    assert.equal(card(dayCrew).state, "unread");
  });

  it("keeps part of the site apart from the whole, offline too", async () => {
    const first = open();
    first.answers.push(
      { kind: "ok", value: answer(120) },
      { kind: "ok", value: answer(28, true) },
    );
    await first.store.loadSummary(PM_COMPLIANCE_START);
    await first.store.loadSummary(PM_COMPLIANCE_START, dayCrew);
    const later = open(first.cache);
    assert.equal(
      await later.store.loadSummary(PM_COMPLIANCE_START, dayCrew),
      "failed",
    );
    const part = later.card(dayCrew);
    assert.ok(part.state === "shown");
    assert.equal(part.answer.site.due, 28);
    assert.equal(part.judgement, null);
    assert.equal(part.targetNote, "Targets apply to the whole site");
    const site = later.card(whole);
    assert.ok(site.state === "shown");
    assert.equal(site.answer.site.due, 120);
  });

  it("keeps a filtered view's cycles apart from the whole site's", async () => {
    const cache = files();
    const store = complianceStore({
      api: {
        summary: async () => ({ kind: "unreachable" }),
        recovery: async () => ({ kind: "unreachable" }),
        cycles: async (_range, _scope, filters) => {
          const { range, definition } = answer(1);
          const target = filters?.crew ? null : 95;
          return {
            kind: "ok",
            value: { range, definition, target, cycles: [] },
          };
        },
      },
      cache,
      now: () => 42,
      onLost: () => assert.fail("signed out"),
    });
    const scope = { number: "due", group: { kind: "site" } } as const;
    await store.loadCycles(PM_COMPLIANCE_START, scope);
    await store.loadCycles(PM_COMPLIANCE_START, scope, dayCrew);
    const later = open(cache).store;
    for (const each of [store, later]) {
      const read = (filters?: PmComplianceFilters) =>
        each.cycles(PM_COMPLIANCE_START, scope, filters).saved?.value.target;
      assert.equal(read(), 95);
      assert.equal(read(dayCrew), null);
    }
  });

  it("drops every pin's copy when Hum refuses one read", async () => {
    const { store, answers, card, cache } = open();
    answers.push(
      { kind: "ok", value: answer(120) },
      { kind: "ok", value: answer(28, true) },
      { kind: "refused", error: { error: "not_found" } },
    );
    await store.loadSummary(PM_COMPLIANCE_START);
    await store.loadSummary(PM_COMPLIANCE_START, dayCrew);
    assert.equal(await store.loadSummary(PM_COMPLIANCE_START), "gone");
    for (const each of [whole, dayCrew]) {
      assert.equal(card(each).state, "unread");
      assert.equal(open(cache).card(each).state, "unread");
    }
  });
});
