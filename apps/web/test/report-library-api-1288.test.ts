import assert from "node:assert/strict";
import { it } from "node:test";
import { createReportLibraryApi } from "../src/report-library-api.ts";

const report = "20000000-0000-4000-8000-000000000001";
const folder = "20000000-0000-4000-8000-000000000002";
const person = "20000000-0000-4000-8000-000000000003";
const owner = { person_id: person, name: "Sample Owner" };
const item = {
  report_id: report,
  name: "Backlog",
  access: "viewer",
  owner,
  favorite: true,
  tags: ["Line 3"],
  opened_at: null,
  folder_ids: [folder],
};
const saved = {
  id: folder,
  revision: 1,
  name: "Weekly",
  access: "owner",
  owner,
  shared: false,
};

function api(status: number, body: unknown) {
  const calls: [method: string, path: string, body: unknown][] = [];
  const library = createReportLibraryApi(async (path, init) => {
    calls.push([
      init?.method ?? "GET",
      String(path),
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return new Response(body === null ? null : JSON.stringify(body), {
      status,
    });
  });
  return { library, calls };
}

it("reads the library and changes one report's place in it", async () => {
  const reading = api(200, { reports: [item], folders: [saved] });
  assert.deepEqual(await reading.library.read("s 1"), {
    ok: true,
    value: { reports: [item], folders: [saved] },
  });
  const changing = api(200, item);
  assert.deepEqual(
    await changing.library.change("s 1", report, { favorite: true }),
    { ok: true, value: item },
  );
  assert.deepEqual(
    [...reading.calls, ...changing.calls],
    [
      ["GET", "/api/sites/s%201/report-library", null],
      [
        "PATCH",
        `/api/sites/s%201/report-library/${report}`,
        { favorite: true },
      ],
    ],
  );
});

it("saves, removes and shares a folder, and previews rights", async () => {
  const one = `/api/sites/s1/report-folders/${folder}`;
  const saving = api(200, saved);
  assert.deepEqual(
    await saving.library.saveFolder("s1", folder, {
      name: "Weekly",
      revision: 0,
    }),
    { ok: true, value: saved },
  );
  const removing = api(204, null);
  assert.deepEqual(await removing.library.removeFolder("s1", folder), {
    ok: true,
    value: undefined,
  });
  const sharing = api(200, { people: [owner] });
  const listed = { ok: true, value: [owner] };
  assert.deepEqual(await sharing.library.people("s1", folder), listed);
  assert.deepEqual(await sharing.library.share("s1", folder, person), listed);
  assert.deepEqual(await sharing.library.unshare("s1", folder, person), listed);
  const previewing = api(200, { people: null });
  assert.deepEqual(await previewing.library.rights("s1", folder, report), {
    ok: true,
    value: null,
  });
  assert.deepEqual(
    [
      ...saving.calls,
      ...removing.calls,
      ...sharing.calls,
      ...previewing.calls,
    ],
    [
      ["PUT", one, { name: "Weekly", revision: 0 }],
      ["DELETE", one, {}],
      ["GET", `${one}/people`, null],
      ["PUT", `${one}/people/${person}`, {}],
      ["DELETE", `${one}/people/${person}`, {}],
      ["GET", `${one}/reports/${report}/rights`, null],
    ],
  );
});

it("passes on why a change was refused", async () => {
  for (const [status, error] of [
    [403, "access_refused"],
    [404, "not_found"],
    [409, "name_taken"],
  ] as const)
    assert.deepEqual(
      await api(status, { error }).library.saveFolder("s1", folder, {
        name: "Weekly",
        revision: 0,
      }),
      { ok: false, error: { error } },
    );
});
