import assert from "node:assert/strict";
import { it } from "node:test";
import { openingPmComplianceView } from "@hum/session";
import type { Fetch } from "../src/api-call.ts";
import { createHomePinsApi } from "../src/home-pins-api.ts";
import { createPmComplianceApi } from "../src/pm-compliance-api.ts";
import { createPmComplianceViewsApi } from "../src/pm-compliance-views-api.ts";

const crew = "10000000-0000-4000-8000-000000000001";
const saved = {
  id: "20000000-0000-4000-8000-000000000001",
  revision: 1,
  name: "Day crew",
  settings: {
    ...openingPmComplianceView,
    filters: { ...openingPmComplianceView.filters, crew },
  },
};
const { id, ...asked } = saved;

function server(status: number, body: unknown) {
  const calls: [method: string, path: string, body: unknown][] = [];
  const fetchImpl: Fetch = async (path, init) => {
    calls.push([
      init?.method ?? "GET",
      String(path),
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return new Response(body === null ? null : JSON.stringify(body), {
      status,
    });
  };
  return { fetchImpl, calls };
}

it("lists, saves and removes a person's PM compliance views at the open site", async () => {
  const list = server(200, { views: [saved] });
  assert.deepEqual(
    await createPmComplianceViewsApi(list.fetchImpl).list("s 1"),
    { ok: true, value: [saved] },
  );
  const save = server(200, saved);
  assert.deepEqual(
    await createPmComplianceViewsApi(save.fetchImpl).save("s 1", id, asked),
    { ok: true, value: saved },
  );
  const remove = server(204, null);
  assert.partialDeepStrictEqual(
    await createPmComplianceViewsApi(remove.fetchImpl).remove("s 1", id),
    { ok: true },
  );
  const path = "/api/sites/s%201/pm-compliance-views";
  assert.deepEqual(
    [...list.calls, ...save.calls, ...remove.calls],
    [
      ["GET", path, null],
      ["PUT", `${path}/${id}`, asked],
      ["DELETE", `${path}/${id}`, {}],
    ],
  );
});

it("tells a refusal from settings it can't read", async () => {
  for (const [status, error] of [
    [404, "not_found"],
    [409, "pm_compliance_view_changed"],
    [409, "pm_compliance_view_name_taken"],
  ] as const)
    assert.deepEqual(
      await createPmComplianceViewsApi(
        server(status, { error }).fetchImpl,
      ).save("s1", id, asked),
      { ok: false, error: { error } },
    );
  const broken = server(200, { views: [{ ...saved, settings: {} }] });
  assert.partialDeepStrictEqual(
    await createPmComplianceViewsApi(broken.fetchImpl).list("s1"),
    { ok: false, error: { error: "server_error" } },
  );
});

it("reads a PM compliance pin, and asks for its numbers by its own settings", async () => {
  const pin = {
    id: "30000000-0000-4000-8000-000000000001",
    kind: "pm_compliance",
    view_id: id,
    link: "linked",
    state: "available",
    name: saved.name,
    settings: saved.settings,
  };
  const listed = server(200, { pins: [pin] });
  assert.deepEqual(await createHomePinsApi(listed.fetchImpl).list("s1"), {
    ok: true,
    value: [pin],
  });

  const { fetchImpl, calls } = server(404, { error: "not_found" });
  const { range, filters } = saved.settings;
  const api = createPmComplianceApi(fetchImpl);
  await api.summary("s1", range, filters);
  await api.summary("s1", range);
  assert.deepEqual(
    calls.map(([, path]) => path),
    [
      `/api/sites/s1/pm-compliance?days=30&crew=${crew}`,
      "/api/sites/s1/pm-compliance?days=30",
    ],
  );
});
