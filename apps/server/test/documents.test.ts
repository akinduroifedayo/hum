import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { pseudo } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import {
  type DocumentOwnerKind,
  nameplateUploadTarget,
  parseAddAssetPartAnswer,
  parseAddAssetTypePartAnswer,
  parseAssetPartsView,
  parseAssetTypePartsView,
  type Role,
  roles,
} from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { createAuditService } from "../src/audit.ts";
import type { NotificationPage } from "../src/notification-inbox.ts";
import { dispatchEvents } from "../src/notifications.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

const PART = 64 * 1024;

// biome-ignore lint/suspicious/noExplicitAny: test answers are read loosely
type Answer = any;

let h: SyncHarness;
let organisationId = "";
const people = new Map<Role, string>();
const tokens = new Map<Role, string>();
let companyManager = "";
let companyPlanner = "";

const as = (role: Role) => tokens.get(role) ?? "";

async function call(
  token: string,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const raw = body instanceof Uint8Array;
  const res = await h.app.request(`http://hum.test${path}`, {
    method,
    headers: {
      ...h.bearer(token),
      ...(body === undefined
        ? {}
        : {
            "content-type": raw
              ? "application/octet-stream"
              : "application/json",
          }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: raw ? body : JSON.stringify(body) }),
  });
  const type = res.headers.get("content-type") ?? "";
  return {
    status: res.status,
    headers: res.headers,
    body: (type.includes("json") ? await res.json() : {}) as Answer,
    bytes: type.includes("json")
      ? new Uint8Array()
      : new Uint8Array(await res.arrayBuffer()),
  };
}

function fileOf(
  bytes: Uint8Array,
  file_name = "drive-manual.pdf",
  mime_type = "application/pdf",
) {
  const parts: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += PART)
    parts.push(bytes.subarray(at, at + PART));
  return {
    bytes,
    parts,
    meta: {
      version_id: randomUUID(),
      file_name,
      mime_type,
      byte_size: bytes.length,
      part_size: PART,
      part_count: parts.length,
      digest: mediaDigest(parts.map((p) => sha256(p))),
    },
  };
}

const hex = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

async function upload(
  token: string,
  versionId: string,
  file: ReturnType<typeof fileOf>,
) {
  let last: Awaited<ReturnType<typeof call>> | undefined;
  for (const [i, part] of file.parts.entries())
    last = await call(
      token,
      "PUT",
      `/api/document-versions/${versionId}/parts/${i}`,
      part,
      { "x-hum-part-sha256": hex(part) },
    );
  return last;
}

type Owner = { kind: DocumentOwnerKind; id: string };

/** Adds a document and uploads its first version; answers its ids. */
async function add(
  token: string,
  owner: Owner,
  title: string,
  file = fileOf(randomBytes(PART + 10)),
) {
  const made = await call(token, "POST", "/api/documents", {
    owner,
    title,
    file: file.meta,
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const done = await upload(token, made.body.version_id, file);
  assert.ok(done?.body.verified_at, JSON.stringify(done?.body));
  return {
    id: made.body.document_id as string,
    version: made.body.version_id as string,
    file,
  };
}

async function newVersion(
  token: string,
  documentId: string,
  file = fileOf(randomBytes(PART + 20), "drive-manual-v2.pdf"),
) {
  const made = await call(
    token,
    "POST",
    `/api/documents/${documentId}/versions`,
    file.meta,
  );
  assert.equal(made.status, 201, JSON.stringify(made.body));
  await upload(token, made.body.version_id, file);
  return made.body.version_id as string;
}

/** A site with one person in each role, a location, and two assets of one type, one under the other. */
async function site(name: string) {
  const made = await h.createSite(name, [], ["Viewer"]);
  return withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person] of people)
      await createRecord(tx, "site_member", {
        site_id: made.id,
        person_id: person,
        roles: [role],
      });
    const line = await createRecord(tx, "location", {
      site_id: made.id,
      name: "Line 3",
    });
    const type = await createRecord(tx, "asset_type", {
      organisation_id: organisationId,
      name: `Case packer ${name}`,
    });
    const parent = await createRecord(tx, "asset", {
      site_id: made.id,
      name: "Main Conveyor C-3",
      location_id: line.id,
    });
    const asset = await createRecord(tx, "asset", {
      site_id: made.id,
      name: "Case Packer CP-04",
      location_id: line.id,
      parent_id: parent.id,
      asset_type_id: type.id,
    });
    const twin = await createRecord(tx, "asset", {
      site_id: made.id,
      name: "Case Packer CP-05",
      location_id: line.id,
      asset_type_id: type.id,
    });
    return {
      id: made.id,
      line: line.id,
      type: type.id,
      parent: parent.id,
      asset: asset.id,
      twin: twin.id,
    };
  });
}

before(async () => {
  h = await startSyncHarness();
  organisationId = (
    await h.pool.query<{ id: string }>("SELECT id FROM organisation LIMIT 1")
  ).rows[0]?.id as string;
  for (const role of roles) people.set(role, await h.person(`${role} Person`));
  for (const [role, person] of people)
    tokens.set(role, (await h.signIn(person)).token);
  companyManager = (await h.signIn(await h.person("Kim Manager", "Manager")))
    .token;
  companyPlanner = (await h.signIn(await h.person("Lee Planner", "Planner")))
    .token;
});

after(() => h.close());

describe("who adds, opens and notes documents (Doc rule 4, #172)", () => {
  it("keys only an explicit asset nameplate photo, preserves manual titles, and checks the preset on upload retries", async () => {
    const s = await site("Nameplate Plant");
    const owner = { kind: "asset" as const, id: s.asset };
    const token = as("Planner");
    const file = fileOf(randomBytes(128), "nameplate.jpg", "image/jpeg");
    const { title, title_preset } = nameplateUploadTarget(s.asset);
    const body = { owner, title, title_preset, file: file.meta };
    const put = (input: unknown) =>
      call(token, "POST", "/api/documents", input);
    assert.equal(
      (await put({ ...body, owner: { kind: "location", id: s.line } })).status,
      400,
    );
    assert.equal(
      (await put({ ...body, file: fileOf(randomBytes(50)).meta })).status,
      400,
    );
    assert.equal(
      (await put({ ...body, title: "Inspection photo" })).status,
      400,
    );
    const made = await put(body);
    assert.equal(made.status, 201);
    assert.equal((await put(body)).body.document_id, made.body.document_id);
    const different = await put({ ...body, title_preset: undefined });
    assert.equal(different.body.error, "version_taken");
    await upload(token, made.body.version_id, file);
    // Older servers accepted the same upload and ignored the optional preset.
    const legacyFile = fileOf(randomBytes(128), "nameplate.jpg", "image/jpeg");
    const legacyBody = { ...body, file: legacyFile.meta };
    const legacy = await put({ ...legacyBody, title_preset: undefined });
    assert.equal(legacy.status, 201);
    const retry = await put(legacyBody);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.document_id, legacy.body.document_id);
    await upload(token, legacy.body.version_id, legacyFile);
    const read = (id: string) => call(token, "GET", `/api/documents/${id}`);
    await forReader("pseudo", async () => {
      assert.equal(
        (await read(made.body.document_id)).body.title,
        pseudo("Nameplate photo"),
      );
      const custom = (await read(legacy.body.document_id)).body;
      assert.equal(custom.title, "Nameplate photo");
      assert.equal(custom.title_message_key, undefined);
      const list = await call(token, "GET", `/api/assets/${s.asset}/documents`);
      assert.equal(
        list.body.groups[0].documents.find(
          (d: { id: string }) => d.id === made.body.document_id,
        ).title,
        pseudo("Nameplate photo"),
      );
      const activity = await call(
        token,
        "GET",
        `/api/sites/${s.id}/audit?table=asset&record=${s.asset}&activity=Documents`,
      );
      assert.equal(activity.status, 200);
      const titles = activity.body.entries.flatMap(
        (entry: { fields: { after: string | null }[] }) =>
          entry.fields.map((f) => f.after),
      );
      assert.ok(titles.includes(pseudo("Nameplate photo")));
      assert.ok(titles.includes("Nameplate photo"));
      const photos = await call(token, "GET", `/api/assets/${s.asset}/photos`);
      assert.equal(
        photos.body.photos.find(
          (p: { photo: { id: string } }) => p.photo.id === made.body.version_id,
        ).title,
        pseudo("Nameplate photo"),
      );
    });
    await withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "document", made.body.document_id, {
        title: "Rated load",
      });
      await updateRecord(tx, "document", made.body.document_id, {
        title: "Nameplate photo",
      });
    });
    const retitled = await forReader("pseudo", () =>
      read(made.body.document_id),
    );
    assert.equal(retitled.body.title, "Nameplate photo");
  });

  it("lets the five document roles add at the site, and everyone else only open", async () => {
    const s = await site("Roles Plant");
    for (const role of [
      "Planner",
      "Storekeeper",
      "Supervisor",
      "Manager",
      "Admin",
    ] as const)
      await add(as(role), { kind: "asset", id: s.asset }, `${role} manual`);
    for (const role of ["Technician", "Team lead", "Viewer"] as const) {
      const refused = await call(as(role), "POST", "/api/documents", {
        owner: { kind: "asset", id: s.asset },
        title: "Not mine",
        file: fileOf(randomBytes(100)).meta,
      });
      assert.equal(refused.status, 403, role);
    }
    const seen = await call(
      as("Viewer"),
      "GET",
      `/api/assets/${s.asset}/documents`,
    );
    assert.equal(seen.status, 200);
    assert.equal(seen.body.count, 5);
    assert.deepEqual(seen.body.powers, {
      open: true,
      edit: false,
      note: false,
      approve: false,
      use_version: false,
      keep_on_phones: false,
    });
    const tech = await call(
      as("Technician"),
      "GET",
      `/api/assets/${s.asset}/documents`,
    );
    assert.deepEqual(tech.body.powers, {
      open: true,
      edit: false,
      note: true,
      approve: false,
      use_version: false,
      keep_on_phones: false,
    });
    // Rows carry open notes only for someone who may change the document.
    assert.equal(seen.body.groups[0].documents[0].open_notes, null);
    const planner = await call(
      as("Planner"),
      "GET",
      `/api/assets/${s.asset}/documents`,
    );
    assert.equal(planner.body.groups[0].documents[0].open_notes, 0);
    // A Requester reads no site records, so the list does not exist for them.
    assert.equal(
      (await call(as("Requester"), "GET", `/api/assets/${s.asset}/documents`))
        .status,
      404,
    );
  });

  it("changes an asset type's documents only through a company-level role, and shows them on every asset of the type", async () => {
    const s = await site("Type Plant");
    const owner = { kind: "asset_type", id: s.type } as const;
    for (const token of [as("Manager"), as("Admin")]) {
      const refused = await call(token, "POST", "/api/documents", {
        owner,
        title: "Type manual",
        file: fileOf(randomBytes(100)).meta,
      });
      assert.equal(refused.status, 403);
    }
    const doc = await add(companyManager, owner, "Case packer service manual");
    await add(companyPlanner, owner, "Case packer wiring diagram");
    for (const asset of [s.asset, s.twin]) {
      const list = await call(
        as("Viewer"),
        "GET",
        `/api/assets/${asset}/documents`,
      );
      const group = list.body.groups.find(
        (g: Answer) => g.source === "asset_type",
      );
      assert.deepEqual(
        group.documents.map((d: Answer) => d.title),
        ["Case packer service manual", "Case packer wiring diagram"],
      );
    }
    const typeList = await call(
      as("Technician"),
      "GET",
      `/api/asset-types/${s.type}/documents`,
    );
    assert.equal(typeList.status, 200);
    assert.equal(typeList.body.documents.length, 2);
    assert.deepEqual(typeList.body.powers, {
      open: true,
      edit: false,
      note: true,
      approve: false,
      use_version: false,
      keep_on_phones: false,
    });
    const managerHere = await call(
      as("Manager"),
      "GET",
      `/api/documents/${doc.id}`,
    );
    assert.equal(managerHere.body.powers.edit, false);
    const company = await call(
      companyManager,
      "GET",
      `/api/documents/${doc.id}`,
    );
    assert.equal(company.body.powers.edit, true);
    // Anyone who may mark a document at a site of the organisation notes it.
    const noted = await call(
      as("Technician"),
      "POST",
      `/api/documents/${doc.id}/notes`,
      {
        version_id: doc.version,
        note: "Torque table is for the old gearbox",
      },
    );
    assert.equal(noted.status, 201);
  });

  it("notifies only the document's editors when it is marked Needs update", async () => {
    const s = await site("Document Review Plant");
    const outsider = await h.person("Planner at another plant");
    await h.createSite("Other Plant", [outsider], ["Planner"]);
    const outsiderToken = (await h.signIn(outsider)).token;
    const order = await call(
      as("Planner"),
      "POST",
      `/api/sites/${s.id}/work-orders`,
      {
        asset_id: s.asset,
        title: "Check the case packer",
        work_type: "corrective",
        urgency: "normal",
      },
    );
    assert.equal(order.status, 201, JSON.stringify(order.body));
    const owners: [Owner, string][] = [
      [{ kind: "asset", id: s.asset }, "Case packer manual"],
      [{ kind: "location", id: s.line }, "Line wiring diagram"],
      [
        { kind: "work_order", id: order.body.work_order.id },
        "Inspection steps",
      ],
      [{ kind: "asset_type", id: s.type }, "Case packer parts list"],
    ];
    const note = "Check the revised torque settings";
    const expected = new Map<string, { title: string; site: string | null }>();
    for (const [owner, title] of owners) {
      const isType = owner.kind === "asset_type";
      const doc = await add(
        isType ? companyManager : as("Planner"),
        owner,
        title,
      );
      const marked = await call(
        as("Technician"),
        "POST",
        `/api/documents/${doc.id}/notes`,
        {
          version_id: doc.version,
          note,
        },
      );
      assert.equal(marked.status, 201, JSON.stringify(marked.body));
      expected.set(doc.id, { title, site: isType ? null : s.id });
    }
    assert.deepEqual(await dispatchEvents(h.appPool), []);

    const notices = async (token: string) => {
      const res = await call(token, "GET", "/api/notifications");
      assert.equal(res.status, 200);
      assert.ok(
        !JSON.stringify(res.body).includes(note),
        "the inbox omits the note",
      );
      return (res.body as NotificationPage).notifications.filter((row) =>
        expected.has(row.record_id),
      );
    };
    const companyNotices = await notices(companyManager);
    assert.equal(companyNotices.length, expected.size);
    for (const notice of companyNotices) {
      assert.equal(notice.kind, "document_needs_update");
      assert.equal(notice.record_table, "document");
      assert.equal(notice.title, expected.get(notice.record_id)?.title);
      assert.equal(notice.site_id, expected.get(notice.record_id)?.site);
      assert.deepEqual(notice.what.params, {});
    }
    const siteNotices = await notices(as("Planner"));
    assert.deepEqual(
      new Set(siteNotices.map((row) => row.record_id)),
      new Set(
        [...expected].filter(([, doc]) => doc.site !== null).map(([id]) => id),
      ),
    );
    for (const token of [outsiderToken, as("Viewer"), as("Technician")])
      assert.deepEqual(await notices(token), []);

    await withActor(h.pool, h.admin, (tx) =>
      tx.client.query(
        "UPDATE site_member SET roles = ARRAY['Viewer'] WHERE site_id = $1 AND person_id = $2",
        [s.id, people.get("Planner")],
      ),
    );
    assert.deepEqual(await notices(as("Planner")), []);
  });

  it("lists an asset's own, parent's, type's and location's documents in source order, once each", async () => {
    const s = await site("Order Plant");
    await add(as("Planner"), { kind: "location", id: s.line }, "Line 3 layout");
    await add(
      as("Planner"),
      { kind: "asset", id: s.parent },
      "Conveyor drawing",
    );
    await add(
      companyManager,
      { kind: "asset_type", id: s.type },
      "Type manual",
    );
    await add(as("Planner"), { kind: "asset", id: s.asset }, "B own sheet");
    await add(as("Planner"), { kind: "asset", id: s.asset }, "A own sheet");
    const list = await call(
      as("Viewer"),
      "GET",
      `/api/assets/${s.asset}/documents`,
    );
    assert.deepEqual(
      list.body.groups.map((g: Answer) => [
        g.source,
        g.documents.map((d: Answer) => d.title),
      ]),
      [
        ["asset", ["A own sheet", "B own sheet"]],
        ["parent", ["Conveyor drawing"]],
        ["asset_type", ["Type manual"]],
        ["location", ["Line 3 layout"]],
      ],
    );
    assert.equal(list.body.count, 5);
    const row = list.body.groups[1].documents[0];
    assert.deepEqual(row.owner, {
      kind: "asset",
      id: s.parent,
      name: "Main Conveyor C-3",
    });
    assert.equal(row.newest.number, 1);
    const location = await call(
      as("Viewer"),
      "GET",
      `/api/locations/${s.line}/documents`,
    );
    assert.deepEqual(
      location.body.documents.map((d: Answer) => d.title),
      ["Line 3 layout"],
    );
  });
});

describe("versions, notes and archive (Doc rules 5 and 8)", () => {
  it("starts one upload for concurrent retries and rejects changed input", async () => {
    const s = await site("Retry Plant");
    const input = {
      owner: { kind: "asset", id: s.asset },
      title: "Drive manual",
      file: fileOf(randomBytes(32)).meta,
    };
    const start = () => call(as("Planner"), "POST", "/api/documents", input);
    const attempts = await Promise.all([start(), start()]);
    assert.deepEqual(
      attempts.map((result) => result.status).sort(),
      [200, 201],
    );
    assert.deepEqual(attempts[0].body, attempts[1].body);
    for (const changed of [
      { ...input, title: "Changed title" },
      { ...input, owner: { kind: "asset", id: s.twin } },
    ]) {
      const result = await call(
        as("Planner"),
        "POST",
        "/api/documents",
        changed,
      );
      assert.equal(result.body.error, "version_taken");
    }
  });

  it("keeps old versions, shows the newest, and settles open notes with a new one", async () => {
    const s = await site("Version Plant");
    const doc = await add(
      as("Planner"),
      { kind: "asset", id: s.asset },
      "Drive manual",
    );
    // An unverified upload is not a version anyone sees.
    const pending = fileOf(randomBytes(PART * 2));
    const started = await call(
      as("Planner"),
      "POST",
      `/api/documents/${doc.id}/versions`,
      pending.meta,
    );
    assert.equal(started.status, 201);
    const again = await call(
      as("Planner"),
      "POST",
      `/api/documents/${doc.id}/versions`,
      pending.meta,
    );
    assert.equal(again.status, 200);
    assert.equal(again.body.version_id, started.body.version_id);
    assert.equal(
      (
        await call(
          as("Supervisor"),
          "POST",
          `/api/documents/${doc.id}/versions`,
          pending.meta,
        )
      ).body.error,
      "version_taken",
    );
    let detail = await call(as("Viewer"), "GET", `/api/documents/${doc.id}`);
    assert.deepEqual(
      detail.body.versions.map((v: Answer) => v.number),
      [1],
    );

    const note = await call(
      as("Technician"),
      "POST",
      `/api/documents/${doc.id}/notes`,
      {
        version_id: doc.version,
        note: "  Bearing part number changed  ",
      },
    );
    assert.equal(note.status, 201);
    assert.deepEqual(note.body.notes, [], "a Technician sees no notes box");
    assert.equal(
      (
        await call(as("Viewer"), "POST", `/api/documents/${doc.id}/notes`, {
          version_id: doc.version,
          note: "Viewer note",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call(as("Technician"), "POST", `/api/documents/${doc.id}/notes`, {
          version_id: doc.version,
          note: "   ",
        })
      ).body.problem,
      "required",
    );
    const editor = await call(as("Planner"), "GET", `/api/documents/${doc.id}`);
    assert.equal(editor.body.notes.length, 1);
    assert.equal(editor.body.notes[0].note, "Bearing part number changed");
    assert.equal(editor.body.notes[0].version_number, 1);
    assert.equal(editor.body.notes[0].created_by_name, "Technician Person");
    const listed = await call(
      as("Planner"),
      "GET",
      `/api/assets/${s.asset}/documents`,
    );
    assert.equal(listed.body.groups[0].documents[0].open_notes, 1);

    const second = await newVersion(as("Supervisor"), doc.id);
    detail = await call(as("Planner"), "GET", `/api/documents/${doc.id}`);
    assert.deepEqual(
      detail.body.versions.map((v: Answer) => v.number),
      [2, 1],
    );
    assert.equal(detail.body.versions[0].id, second);
    assert.deepEqual(detail.body.notes, []);
    const old = await call(
      as("Viewer"),
      "GET",
      `/api/document-versions/${doc.version}/content`,
    );
    assert.equal(old.status, 200);
    assert.deepEqual(old.bytes, new Uint8Array(doc.file.bytes));
  });

  it("archives a document out of everyday views, keeps its versions openable, and refuses changes after", async () => {
    const s = await site("Archive Plant");
    const doc = await add(
      as("Planner"),
      { kind: "location", id: s.line },
      "Old layout",
    );
    assert.equal(
      (
        await call(
          as("Technician"),
          "POST",
          `/api/documents/${doc.id}/archive`,
          {},
        )
      ).status,
      403,
    );
    const archived = await call(
      as("Manager"),
      "POST",
      `/api/documents/${doc.id}/archive`,
      {},
    );
    assert.equal(archived.status, 200, JSON.stringify(archived.body));
    assert.ok(archived.body.archived_at);
    assert.equal(
      (
        await call(
          as("Manager"),
          "POST",
          `/api/documents/${doc.id}/archive`,
          {},
        )
      ).status,
      200,
    );
    const list = await call(
      as("Viewer"),
      "GET",
      `/api/locations/${s.line}/documents`,
    );
    assert.deepEqual(list.body.documents, []);
    assert.equal(
      (await call(as("Viewer"), "GET", `/api/assets/${s.asset}/documents`)).body
        .count,
      0,
    );
    assert.equal(
      (
        await call(
          as("Viewer"),
          "GET",
          `/api/document-versions/${doc.version}/content`,
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await call(
          as("Planner"),
          "POST",
          `/api/documents/${doc.id}/versions`,
          fileOf(randomBytes(10)).meta,
        )
      ).body.error,
      "document_archived",
    );
    assert.equal(
      (
        await call(as("Technician"), "POST", `/api/documents/${doc.id}/notes`, {
          version_id: doc.version,
          note: "Too late",
        })
      ).body.error,
      "document_archived",
    );
    const kept = await h.pool.query(
      "SELECT count(*)::int AS n FROM document_part WHERE version_id = $1",
      [doc.version],
    );
    assert.equal(kept.rows[0].n, doc.file.parts.length);
  });
});

describe("the site's file size limit (Doc rule 9)", () => {
  it("refuses a file over the live cap and says what the cap is; an asset type takes the smallest site's", async () => {
    const s = await site("Small Plant");
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site", s.id, { max_file_bytes: 1024 * 1024 }),
    );
    const big = fileOf(randomBytes(1024 * 1024 + 1));
    const refused = await call(as("Planner"), "POST", "/api/documents", {
      owner: { kind: "asset", id: s.asset },
      title: "Huge drawing",
      file: big.meta,
    });
    assert.equal(refused.status, 413);
    assert.deepEqual(refused.body, {
      error: "file_too_large",
      max_file_bytes: 1024 * 1024,
    });
    const type = await call(companyManager, "POST", "/api/documents", {
      owner: { kind: "asset_type", id: s.type },
      title: "Huge type drawing",
      file: big.meta,
    });
    assert.equal(type.body.max_file_bytes, 1024 * 1024);
    const shown = await call(
      as("Planner"),
      "GET",
      `/api/asset-types/${s.type}/documents`,
    );
    assert.equal(shown.body.max_file_bytes, 1024 * 1024);
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "site", s.id, { max_file_bytes: 100 * 1024 * 1024 }),
    );
  });
});

describe("opening files (Doc rule 3)", () => {
  it("serves PDFs and images inline, anything else and any download as an attachment, never sniffed", async () => {
    const s = await site("Open Plant");
    const pdf = await add(
      as("Planner"),
      { kind: "asset", id: s.asset },
      "Manual",
    );
    const png = await add(
      as("Planner"),
      { kind: "asset", id: s.asset },
      "Photo",
      fileOf(randomBytes(500), "nameplate.png", "image/png"),
    );
    const xlsx = await add(
      as("Planner"),
      { kind: "asset", id: s.asset },
      "Spares",
      fileOf(
        randomBytes(500),
        "spares list é.xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ),
    );
    const html = await add(
      as("Planner"),
      { kind: "asset", id: s.asset },
      "Page",
      fileOf(randomBytes(500), "page.html", "text/html"),
    );
    const svg = await add(
      as("Planner"),
      { kind: "asset", id: s.asset },
      "Drawing",
      fileOf(randomBytes(500), "drawing.svg", "image/svg+xml"),
    );
    const open = (v: string, q = "") =>
      call(as("Viewer"), "GET", `/api/document-versions/${v}/content${q}`);

    const p = await open(pdf.version);
    assert.equal(p.headers.get("content-type"), "application/pdf");
    assert.match(
      p.headers.get("content-disposition") ?? "",
      /^inline; filename="drive-manual.pdf"/,
    );
    assert.equal(p.headers.get("x-content-type-options"), "nosniff");
    assert.match(
      (await open(png.version)).headers.get("content-disposition") ?? "",
      /^inline/,
    );
    assert.match(
      (await open(pdf.version, "?download=1")).headers.get(
        "content-disposition",
      ) ?? "",
      /^attachment/,
    );
    const x = await open(xlsx.version);
    assert.equal(
      x.headers.get("content-disposition"),
      `attachment; filename="spares list _.xlsx"; filename*=UTF-8''spares%20list%20%C3%A9.xlsx`,
    );
    for (const v of [html.version, svg.version])
      assert.match(
        (await open(v)).headers.get("content-disposition") ?? "",
        /^attachment/,
      );

    const range = await open(pdf.version, "");
    assert.equal(range.headers.get("accept-ranges"), "bytes");
    const check = await call(
      as("Viewer"),
      "HEAD",
      `/api/document-versions/${pdf.version}/content`,
      undefined,
      { range: "bytes=0-0" },
    );
    assert.equal(check.status, 206);
    assert.equal(check.headers.get("content-type"), "application/pdf");
    assert.equal(check.bytes.length, 0);
    const part = await call(
      as("Viewer"),
      "GET",
      `/api/document-versions/${pdf.version}/content`,
      undefined,
      { range: "bytes=65530-65545" },
    );
    assert.equal(part.status, 206);
    assert.equal(
      part.headers.get("content-range"),
      `bytes 65530-65545/${pdf.file.bytes.length}`,
    );
    assert.deepEqual(
      part.bytes,
      new Uint8Array(pdf.file.bytes.subarray(65530, 65546)),
    );
  });

  it("answers a version only to people who may open it, and only once verified", async () => {
    const s = await site("Hidden Plant");
    const other = await h.person("Outsider Person");
    const outsider = (await h.signIn(other)).token;
    const doc = await add(
      as("Planner"),
      { kind: "asset", id: s.asset },
      "Manual",
    );
    assert.equal(
      (
        await call(
          outsider,
          "GET",
          `/api/document-versions/${doc.version}/content`,
        )
      ).status,
      404,
    );
    assert.equal(
      (await call(outsider, "GET", `/api/documents/${doc.id}`)).status,
      404,
    );
    const file = fileOf(randomBytes(PART + 5));
    const started = await call(
      as("Planner"),
      "POST",
      `/api/documents/${doc.id}/versions`,
      file.meta,
    );
    assert.equal(
      (
        await call(
          as("Planner"),
          "GET",
          `/api/document-versions/${started.body.version_id}/content`,
        )
      ).status,
      404,
    );
    const [first] = file.parts as [Uint8Array];
    const wrongAuthor = await call(
      as("Supervisor"),
      "PUT",
      `/api/document-versions/${started.body.version_id}/parts/0`,
      first,
      { "x-hum-part-sha256": hex(first) },
    );
    assert.equal(wrongAuthor.body.error, "document_version_unknown");
    const parts = await call(
      as("Planner"),
      "GET",
      `/api/document-versions/${started.body.version_id}/parts`,
    );
    assert.deepEqual(parts.body, { received: [], verified_at: null });
  });
});

describe("the audit trail (Doc rule 8, Foundation rule 13)", () => {
  it("records each step under Documents on the owner's Activity, without file bytes", async () => {
    const s = await site("Audit Plant");
    const doc = await add(
      as("Planner"),
      { kind: "asset", id: s.asset },
      "Drive manual",
    );
    await call(as("Technician"), "POST", `/api/documents/${doc.id}/notes`, {
      version_id: doc.version,
      note: "Wrong torque",
    });
    await newVersion(as("Planner"), doc.id);
    await call(as("Planner"), "POST", `/api/documents/${doc.id}/archive`, {});
    const activity = await call(
      as("Admin"),
      "GET",
      `/api/sites/${s.id}/audit?table=asset&record=${s.asset}&activity=Documents`,
    );
    assert.equal(activity.status, 200, JSON.stringify(activity.body));
    const entries = activity.body.entries as Answer[];
    assert.ok(entries.length > 0);
    assert.ok(
      entries.every(
        (e) => e.kind === "Documents" && e.activityKind === "Documents",
      ),
    );
    const actions = entries.map((e) => e.action);
    for (const action of [
      "Document added",
      "Version uploaded and verified",
      "Marked Needs update",
      "Needs update settled by a new version",
      "Document archived",
    ])
      assert.ok(actions.includes(action), `${action} in ${actions}`);
    const added = entries.find((e) => e.action === "Document added");
    assert.equal(added.table, "asset");
    assert.equal(added.recordId, s.asset);
    assert.deepEqual(added.fields, [
      { name: "Title", before: null, after: "Drive manual" },
    ]);
    assert.equal(added.actorRole, "Planner");
    const noted = entries.find((e) => e.action === "Marked Needs update");
    assert.equal(noted.actorRole, "Technician");
    assert.deepEqual(noted.fields, [
      { name: "Note", before: null, after: "Wrong torque" },
    ]);
    const viewer = await call(
      as("Viewer"),
      "GET",
      `/api/sites/${s.id}/audit?table=asset&record=${s.asset}&activity=Documents`,
    );
    assert.equal(viewer.status, 200);
    assert.ok(
      (viewer.body.entries as Answer[]).some(
        (e) => e.action === "Document added",
      ),
    );
    assert.ok(!JSON.stringify(viewer.body).includes("Wrong torque"));
    const trail = await call(
      as("Admin"),
      "GET",
      `/api/sites/${s.id}/audit?kind=Documents`,
    );
    assert.equal(trail.status, 200);
    assert.ok(!JSON.stringify(trail.body).includes("document_part"));
    const stored = await h.pool.query(
      "SELECT count(*)::int AS n FROM audit_entry WHERE table_name = 'document_part' AND after_value ->> 'data' <> '[redacted]'",
    );
    assert.equal(stored.rows[0].n, 0);
  });

  it("shows an asset type's document entries on the type, company-wide", async () => {
    const s = await site("Type Audit Plant");
    const doc = await add(
      companyManager,
      { kind: "asset_type", id: s.type },
      "Type sheet",
    );
    const note = await call(
      as("Technician"),
      "POST",
      `/api/documents/${doc.id}/notes`,
      {
        version_id: doc.version,
        note: "Model number corrected",
      },
    );
    assert.equal(note.status, 201);
    const admin = (await h.signIn(h.admin)).token;
    const trail = await call(
      admin,
      "GET",
      `/api/sites/${s.id}/audit?kind=Documents`,
    );
    const added = (trail.body.entries as Answer[]).find(
      (e) => e.action === "Document added" && e.recordId === s.type,
    );
    assert.ok(
      added,
      JSON.stringify(trail.body.entries.map((e: Answer) => [e.action, e.name])),
    );
    assert.equal(added.table, "asset_type");
    assert.equal(added.companyWide, true);
    assert.equal(added.companyRole, true);
    assert.ok(JSON.stringify(trail.body).includes("Model number corrected"));
    const siteAdmin = await call(
      as("Admin"),
      "GET",
      `/api/sites/${s.id}/audit?kind=Documents`,
    );
    assert.equal(siteAdmin.status, 200);
    assert.ok(
      (siteAdmin.body.entries as Answer[]).some(
        (e) => e.action === "Document added",
      ),
    );
    assert.ok(
      !JSON.stringify(siteAdmin.body).includes("Model number corrected"),
    );
  });

  it("refuses a prepared export after its requester loses company document access", async () => {
    const s = await site("Export Plant");
    const doc = await add(
      companyManager,
      { kind: "asset_type", id: s.type },
      "Type sheet",
    );
    const note = await call(
      as("Technician"),
      "POST",
      `/api/documents/${doc.id}/notes`,
      {
        version_id: doc.version,
        note: "Export note",
      },
    );
    assert.equal(note.status, 201);
    const reader = await h.person("Export Person", "Planner");
    await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: s.id,
        person_id: reader,
        roles: ["Admin"],
      });
    });
    const audit = createAuditService({ pool: h.appPool, backgroundAbove: 0 });
    const started = await audit.startExport(reader, s.id, {
      kind: "Documents",
    });
    assert.ok("job" in started);
    await audit.idle();
    const before = await audit.download(reader, s.id, started.job.id);
    assert.ok("csv" in before);
    assert.match(before.csv, /Export note/);
    await withActor(h.pool, h.admin, async (tx) => {
      await updateRecord(tx, "person", reader, { company_role: null });
    });
    assert.deepEqual(await audit.download(reader, s.id, started.job.id), {
      error: "not_allowed",
    });
  });
});

describe("compatible spares and part documents (#1104)", () => {
  it("combines direct and inherited fit, enforces site access, and preserves drawing history", async () => {
    const s = await site("Spares Plant");
    const other = await h.person("Other Site Planner");
    await h.createSite("Other Spares Plant", [other], ["Planner"]);
    const outsider = (await h.signIn(other)).token;
    const { shared, local } = await withActor(h.pool, h.admin, async (tx) => {
      const values = { organisation_id: organisationId, stock_unit: "each" };
      const shared = await createRecord(tx, "part", {
        ...values,
        name: "Shared impeller",
      });
      const local = await createRecord(tx, "part", {
        ...values,
        site_id: s.id,
        name: "Local seal",
      });
      return { shared: shared.id, local: local.id };
    });
    const planner = as("Planner");
    const technician = as("Technician");
    const fits = `/api/sites/${s.id}/assets/${s.asset}/parts`;
    const typeFits = `/api/sites/${s.id}/asset-types/${s.type}/parts`;
    const link = (
      token: string,
      path: string,
      part_id: string,
      notes?: string,
    ) => call(token, "POST", path, { part_id, notes });
    assert.equal((await link(technician, fits, shared)).status, 403);
    assert.equal(
      (await link(companyManager, typeFits, local)).body.error,
      "part_not_shared",
    );
    const inherited = await link(
      companyManager,
      typeFits,
      shared,
      "Standard fit",
    );
    assert.equal(inherited.status, 201, JSON.stringify(inherited.body));
    const typeLink = parseAddAssetTypePartAnswer(inherited.body);
    assert.equal(
      typeLink.parts[0]?.asset_type_part_id,
      typeLink.asset_type_part_id,
    );
    const typeList = parseAssetTypePartsView(
      (await call(technician, "GET", typeFits)).body,
    );
    assert.equal(typeList.can_edit_type_parts, false);
    assert.equal(typeList.parts[0]?.notes, "Standard fit");
    const direct = await link(planner, fits, shared, "Checked on this asset");
    assert.equal(direct.status, 201, JSON.stringify(direct.body));
    const linked = parseAddAssetPartAnswer(direct.body);
    assert.equal(linked.parts.length, 1);
    assert.equal(linked.parts[0]?.asset_part_id, linked.asset_part_id);
    assert.deepEqual(linked.parts[0]?.fit_sources, ["asset", "asset_type"]);
    assert.equal((await link(planner, fits, shared)).status, 409);
    assert.equal((await link(planner, fits, local)).status, 201);
    assert.equal((await call(outsider, "GET", fits)).status, 404);

    const doc = await add(planner, { kind: "part", id: local }, "Seal drawing");
    const list = `/api/parts/${local}/documents`;
    const detail = `/api/documents/${doc.id}`;
    const content = `/api/document-versions/${doc.version}/content`;
    const note = { version_id: doc.version, note: "Dimension has changed" };
    const fit = await call(technician, "GET", fits);
    assert.equal(fit.status, 200, JSON.stringify(fit.body));
    const technicianView = parseAssetPartsView(fit.body);
    assert.equal(technicianView.can_edit_asset_parts, false);
    assert.equal(technicianView.parts.length, 2);
    assert.equal(
      technicianView.parts.find((part) => part.id === local)?.documents[0]
        ?.newest.id,
      doc.version,
    );
    const both = fit.body.parts.find((part: Answer) => part.id === shared);
    assert.deepEqual(both.fit_sources, ["asset", "asset_type"]);
    assert.equal(both.asset_notes, "Checked on this asset");
    assert.equal(both.asset_type_notes, "Standard fit");
    const localFit = fit.body.parts.find((part: Answer) => part.id === local);
    assert.equal(localFit.documents[0].phone_availability, "online_only");
    assert.equal(
      (await call(planner, "PUT", `${detail}/keep-on-phones`, { keep: true }))
        .status,
      200,
    );
    assert.equal(
      (await call(technician, "GET", list)).body.documents[0].keep_on_phones,
      true,
    );
    assert.equal(
      (await call(technician, "GET", fits)).body.parts.find(
        (part: Answer) => part.id === local,
      ).documents[0].phone_availability,
      "kept_on_phones",
    );
    assert.equal((await call(outsider, "GET", list)).status, 404);
    assert.equal((await call(outsider, "GET", content)).status, 404);
    assert.equal(
      (await call(outsider, "GET", `${content}?download`)).status,
      404,
    );
    assert.equal(
      (await call(outsider, "POST", `${detail}/notes`, note)).status,
      404,
    );
    assert.match(
      (await call(technician, "GET", content)).headers.get(
        "content-disposition",
      ) ?? "",
      /^inline/,
    );
    assert.match(
      (await call(technician, "GET", `${content}?download`)).headers.get(
        "content-disposition",
      ) ?? "",
      /^attachment/,
    );
    assert.equal(
      (await call(technician, "POST", `${detail}/notes`, note)).status,
      201,
    );
    assert.equal(
      (await call(planner, "GET", list)).body.documents[0].open_notes,
      1,
    );
    assert.equal(
      (await call(technician, "GET", list)).body.documents[0].open_notes,
      null,
    );

    assert.deepEqual(await dispatchEvents(h.appPool), []);
    assert.deepEqual(await dispatchEvents(h.appPool), []);
    const notices = async (token: string) => {
      const inbox = await call(token, "GET", `/api/notifications?site=${s.id}`);
      assert.equal(inbox.status, 200);
      return (inbox.body as NotificationPage).notifications.filter(
        (row) => row.record_id === doc.id,
      );
    };
    const editorNotices = await notices(planner);
    assert.deepEqual(
      editorNotices.map((row) => row.kind),
      ["document_needs_update"],
    );
    assert.equal(editorNotices[0]?.title, "Seal drawing");
    assert.ok(!JSON.stringify(editorNotices).includes(note.note));
    assert.deepEqual(await notices(technician), []);
    const otherInbox = await call(outsider, "GET", "/api/notifications");
    assert.equal(otherInbox.status, 200);
    assert.ok(
      !(otherInbox.body as NotificationPage).notifications.some(
        (row) => row.record_id === doc.id,
      ),
    );

    const made = await call(planner, "POST", `/api/sites/${s.id}/work-orders`, {
      asset_id: s.asset,
      location_id: null,
      title: "Replace seal",
      work_type: "corrective",
      sub_type_id: null,
      description: null,
      estimated_hours: 2,
      urgency: "normal",
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const assignment = await call(
      planner,
      "PATCH",
      `/api/work-orders/${made.body.work_order.id}`,
      { lead_id: people.get("Technician") },
    );
    assert.equal(assignment.status, 200, JSON.stringify(assignment.body));
    const kept = async (token: string) => {
      const phone = await call(token, "GET", "/api/phone-documents");
      assert.equal(phone.status, 200);
      return phone.body.keep
        .filter((file: Answer) => file.document_id === doc.id)
        .map((file: Answer) => file.version_id);
    };
    assert.deepEqual(await kept(technician), [doc.version]);
    assert.deepEqual(await kept(outsider), []);

    const replacement = await newVersion(planner, doc.id);
    assert.equal(
      (await call(planner, "GET", list)).body.documents[0].newest.id,
      replacement,
    );
    assert.equal(
      (await call(planner, "GET", list)).body.documents[0].open_notes,
      0,
    );
    assert.equal(
      (await call(planner, "POST", `${detail}/archive`, {})).status,
      200,
    );
    assert.deepEqual((await call(technician, "GET", list)).body.documents, []);
    assert.deepEqual(await kept(technician), []);
    assert.deepEqual(
      (await call(technician, "GET", content)).bytes,
      new Uint8Array(doc.file.bytes),
    );
    assert.deepEqual(
      (await call(technician, "GET", detail)).body.versions.map(
        (v: Answer) => v.id,
      ),
      [replacement, doc.version],
    );

    const removed = await Promise.all(
      [planner, planner].map((token) =>
        call(token, "DELETE", `${fits}/${shared}`, {}),
      ),
    );
    assert.deepEqual(
      removed.map((response) => response.status).sort(),
      [200, 404],
    );
    const events = await h.pool.query(
      `SELECT kind, site_id FROM hum_event
       WHERE record_table = 'asset' AND record_id = $1 AND payload ->> 'part_id' = $2
       ORDER BY created_at, id`,
      [s.asset, shared],
    );
    assert.deepEqual(events.rows, [
      { kind: "part_fit_linked", site_id: s.id },
      { kind: "part_fit_removed", site_id: s.id },
    ]);
    const unlinked = removed.find((result) => result.status === 200);
    assert.ok(unlinked);
    const retained = parseAssetPartsView(unlinked.body).parts.find(
      (part) => part.id === shared,
    );
    assert.deepEqual(retained?.fit_sources, ["asset_type"]);
    assert.equal(retained?.asset_notes, null);
    assert.equal(retained?.asset_type_notes, "Standard fit");
    const remaining = (await call(technician, "GET", fits)).body.parts.find(
      (part: Answer) => part.id === shared,
    );
    assert.deepEqual(remaining.fit_sources, ["asset_type"]);
    const audit = await call(
      as("Admin"),
      "GET",
      `/api/sites/${s.id}/audit?table=part&record=${local}&activity=Documents`,
    );
    assert.equal(audit.status, 200, JSON.stringify(audit.body));
    const actions = audit.body.entries.map((entry: Answer) => entry.action);
    for (const action of [
      "Document added",
      "Marked Needs update",
      "Version uploaded and verified",
      "Needs update settled by a new version",
      "Document archived",
    ])
      assert.ok(actions.includes(action), JSON.stringify(actions));
  });
});
