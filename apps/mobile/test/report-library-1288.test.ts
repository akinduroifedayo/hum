import assert from "node:assert/strict";
import { it } from "node:test";
import { reportLibraryApi } from "../src/reports/library-api.ts";

const SERVER = "https://hum.example.test";
const report = "20000000-0000-4000-8000-000000000001";
const folder = "20000000-0000-4000-8000-000000000002";
const person = "20000000-0000-4000-8000-000000000003";
const owner = { person_id: person, name: "Sample Owner" };
const item = {
  report_id: report,
  name: "Backlog",
  access: "owner",
  owner,
  favorite: false,
  tags: [],
  opened_at: "2026-12-21T08:00:00.000Z",
  folder_ids: [],
};
const saved = {
  id: folder,
  revision: 1,
  name: "Weekly",
  access: "owner",
  owner,
  shared: true,
};

function api(status: number, body: unknown) {
  const calls: [method: string, url: string, body: unknown][] = [];
  const library = reportLibraryApi(SERVER, "token", "s 1", {
    fetch: async (url, init) => {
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
  });
  return { library, calls };
}

it("finds, organizes and shares from a phone", async () => {
  const reading = api(200, { reports: [item], folders: [saved] });
  assert.deepEqual(await reading.library.read(), {
    kind: "ok",
    value: { reports: [item], folders: [saved] },
  });
  const changing = api(200, item);
  assert.deepEqual(await changing.library.change(report, { opened: true }), {
    kind: "ok",
    value: item,
  });
  const saving = api(200, saved);
  const asked = { name: "Weekly", revision: 0 };
  assert.deepEqual(await saving.library.saveFolder(folder, asked), {
    kind: "ok",
    value: saved,
  });
  const removing = api(204, null);
  assert.partialDeepStrictEqual(await removing.library.removeFolder(folder), {
    kind: "ok",
  });
  const sharing = api(200, { people: [owner] });
  const listed = { kind: "ok", value: [owner] };
  assert.deepEqual(await sharing.library.people(folder), listed);
  assert.deepEqual(await sharing.library.share(folder, person), listed);
  assert.deepEqual(await sharing.library.unshare(folder, person), listed);
  const previewing = api(200, { people: null });
  assert.deepEqual(await previewing.library.rights(folder, report), {
    kind: "ok",
    value: null,
  });

  const site = `${SERVER}/api/sites/s%201`;
  const one = `${site}/report-folders/${folder}`;
  assert.deepEqual(
    [reading, changing, saving, removing, sharing, previewing].flatMap(
      ({ calls }) => calls,
    ),
    [
      ["GET", `${site}/report-library`, null],
      ["PATCH", `${site}/report-library/${report}`, { opened: true }],
      ["PUT", one, asked],
      ["DELETE", one, {}],
      ["GET", `${one}/people`, null],
      ["PUT", `${one}/people/${person}`, {}],
      ["DELETE", `${one}/people/${person}`, {}],
      ["GET", `${one}/reports/${report}/rights`, null],
    ],
  );
});

it("tells a refusal from an answer it can't read", async () => {
  for (const [status, error] of [
    [401, "session_ended"],
    [403, "access_refused"],
    [404, "not_found"],
  ] as const)
    assert.deepEqual(await api(status, { error }).library.read(), {
      kind: "refused",
      error: { error },
    });
  assert.deepEqual(
    await api(200, {
      reports: [{ ...item, access: "all" }],
      folders: [],
    }).library.read(),
    { kind: "unreachable" },
  );
});
