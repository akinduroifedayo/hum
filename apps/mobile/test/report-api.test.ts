import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { labelToken } from "@hum/session";
import { requesterReportApi } from "../src/requests/report-api.ts";

const server = "https://hum.example";
const label = { kind: "location", id: randomUUID() } as const;
const site = randomUUID();
const form = {
  site: "Lakeside Plant",
  place: {
    kind: "location",
    name: "Line 3",
    code: "L-03",
    path: ["North hall"],
  },
  photo_limit: 5,
  emails: false,
} as const;

test("a Requester resolves a label through the authenticated app route", async () => {
  const api = requesterReportApi(server, "test-session", {
    fetch: async (url, init) => {
      assert.equal(url, `${server}/api/requester/labels/${labelToken(label)}`);
      assert.equal(
        new Headers(init.headers).get("authorization"),
        "Bearer test-session",
      );
      return Response.json({ outcome: "requester_form", site_id: site, form });
    },
  });
  assert.deepEqual(await api.label(label), {
    kind: "ok",
    value: { outcome: "requester_form", siteId: site, form },
  });
});

test("a rate refusal keeps its limit rather than appearing offline", async () => {
  const error = {
    error: "device_limit",
    limit: 5,
    free_at: "2026-12-08T16:45:00Z",
  };
  const api = requesterReportApi(server, "test-session", {
    fetch: async () => Response.json(error, { status: 429 }),
  });
  assert.deepEqual(
    await api.send({
      id: randomUUID(),
      label: labelToken(label),
      description: "Guard loose",
      photos: [],
    }),
    { kind: "refused", error },
  );
});

test("a gateway 503 leaves the outcome of the POST unknown", async () => {
  const api = requesterReportApi(server, "test-session", {
    fetch: async () => new Response("Service unavailable", { status: 503 }),
  });
  assert.deepEqual(
    await api.send({
      id: randomUUID(),
      label: labelToken(label),
      description: "Guard loose",
      photos: [],
    }),
    { kind: "unreachable" },
  );
});

test("open requests like a staff draft come from the authenticated route (#1693)", async () => {
  const draftId = randomUUID();
  const match = {
    id: randomUUID(),
    description: "Water leaking from the seal",
    sent_at: "2026-12-30T14:00:00.000Z",
  };
  const api = requesterReportApi(server, "test-session", {
    fetch: async (url, init) => {
      assert.equal(
        url,
        `${server}/api/requester/labels/${labelToken(label)}/matches`,
      );
      assert.equal(
        new Headers(init.headers).get("authorization"),
        "Bearer test-session",
      );
      assert.deepEqual(JSON.parse(String(init.body)), {
        description: "Seal leaking",
        draft_id: draftId,
      });
      return Response.json({ matches: [match] });
    },
  });
  assert.deepEqual(await api.matches(label, "Seal leaking", draftId), {
    kind: "ok",
    value: [match],
  });
  const refused = requesterReportApi(server, "test-session", {
    fetch: async () => Response.json({ error: "not_found" }, { status: 404 }),
  });
  assert.notEqual(
    (await refused.matches(label, "Seal leaking", draftId)).kind,
    "ok",
  );
});
