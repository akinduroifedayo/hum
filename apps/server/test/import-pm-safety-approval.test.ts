import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type DocumentDetail,
  type InstructionFile,
  type InstructionRow,
  isRole,
  parseMediaParts,
  type Role,
  roles,
  type WaitingVersion,
} from "@hum/session";
import { mediaDigest, sha256 } from "@hum/sync";
import { writeImportedPm } from "../src/import-pm-writes.ts";
import { mapPmRecord } from "../src/import-pms.ts";
import { isObject, refusalOf } from "./answers.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// #1484: a person reads and approves a PM's imported safety text, exactly as
// the file gave it. All names and steps are invented.

// The fields of Hum's answers these tests read, each checked before use.
type File = Pick<
  InstructionFile,
  "id" | "mime_type" | "digest" | "imported_text"
>;
type State =
  | {
      kind: "issued";
      issued: Pick<InstructionFile, "approval">;
      waiting: WaitingVersion | null;
    }
  | { kind: "unapproved"; waiting: WaitingVersion };
type Row = Pick<InstructionRow, "id"> & { open: File; state: State };
type Detail = Pick<DocumentDetail, "id"> & { versions: File[] };

const isImportedMark = (v: unknown) => v === undefined || v === true;
const isFile = (v: unknown): v is File =>
  isObject(v) &&
  typeof v.id === "string" &&
  typeof v.mime_type === "string" &&
  typeof v.digest === "string" &&
  isImportedMark(v.imported_text);
const isWaiting = (v: unknown): v is WaitingVersion =>
  isObject(v) &&
  typeof v.version_id === "string" &&
  typeof v.number === "number" &&
  (v.mime_type === undefined || typeof v.mime_type === "string") &&
  isImportedMark(v.imported_text) &&
  typeof v.approve === "boolean";
const isApproval = (v: unknown): v is InstructionFile["approval"] =>
  v === null ||
  (isObject(v) &&
    typeof v.at === "string" &&
    typeof v.by_name === "string" &&
    typeof v.role === "string" &&
    isRole(v.role));
const isState = (v: unknown): v is State =>
  isObject(v) &&
  (v.kind === "issued"
    ? isObject(v.issued) &&
      isApproval(v.issued.approval) &&
      (v.waiting === null || isWaiting(v.waiting))
    : v.kind === "unapproved" && isWaiting(v.waiting));
const isRow = (v: unknown): v is Row =>
  isObject(v) && typeof v.id === "string" && isFile(v.open) && isState(v.state);
const isRows = (v: unknown): v is Row[] => Array.isArray(v) && v.every(isRow);
const isDetail = (v: unknown): v is Detail =>
  isObject(v) &&
  typeof v.id === "string" &&
  Array.isArray(v.versions) &&
  v.versions.every(isFile);

const PART = 4_194_304;
const APPROVERS: Role[] = ["Supervisor", "Manager", "Admin"];
const READERS: Role[] = [
  "Technician",
  "Team lead",
  "Viewer",
  "Planner",
  "Storekeeper",
];

let h: SyncHarness;
let site: string;
let asset: string;
const people = new Map<Role, string>();
const tokens = new Map<Role, string>();
let outsider: string;

const as = (role: Role) => tokens.get(role) as string;

before(async () => {
  h = await startSyncHarness();
  site = (await h.createSite("Sample Works", [], ["Viewer"], "UTC")).id;
  const elsewhere = await h.createSite("Example Mill", [], ["Viewer"], "UTC");
  for (const role of roles) people.set(role, await h.person(`${role} Person`));
  const stranger = await h.person("Outside Supervisor");
  await withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person_id] of people)
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id,
        roles: [role],
      });
    await createRecord(tx, "site_member", {
      site_id: elsewhere.id,
      person_id: stranger,
      roles: ["Supervisor"],
    });
    const place = await createRecord(tx, "location", {
      site_id: site,
      name: "Coil Bay",
    });
    asset = (
      await createRecord(tx, "asset", {
        site_id: site,
        location_id: place.id,
        name: "Press",
      })
    ).id;
  });
  for (const [role, person] of people)
    tokens.set(role, (await h.signIn(person)).token);
  outsider = (await h.signIn(stranger)).token;
});
after(() => h?.close());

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
      "content-type": raw ? "application/octet-stream" : "application/json",
      ...headers,
    },
    ...(body === undefined ? {} : { body: raw ? body : JSON.stringify(body) }),
  });
  const bytes = Buffer.from(await res.arrayBuffer());
  const json = res.headers.get("content-type")?.includes("json");
  const answer: unknown = json ? JSON.parse(bytes.toString()) : {};
  return { status: res.status, headers: res.headers, bytes, body: answer };
}

/** What the import runner does around the writes: the batch and its audit source. */
async function importing<T>(work: (tx: ActorTx) => Promise<T>): Promise<T> {
  const batch = randomUUID();
  return withActor(h.appPool, h.admin, async (tx) => {
    await setAuditContext(tx, {
      role: { role: "Admin", company: true },
      source: {
        kind: "import",
        id: batch,
        name: "sample-pms.csv",
        by: { personId: h.admin, role: { role: "Admin", company: true } },
      },
    });
    const last = await tx.client.query(
      "SELECT coalesce(max(number), 0) + 1 AS n FROM import_batch WHERE site_id = $1",
      [site],
    );
    await createRecord(tx, "import_batch", {
      id: batch,
      site_id: site,
      number: last.rows[0].n,
      kind: "pm",
      file_name: "sample-pms.csv",
      headers: "[]",
      columns: "[]",
      digest: "0".repeat(64),
    });
    return work(tx);
  });
}

/** A PM imported with `steps` as its one safety cell, as Hum's answer shows it. */
async function imported(steps: string) {
  const mapped = mapPmRecord(
    {
      source_id: "X1",
      rows: [2],
      origins: [{ source: "sample-pms.csv", row: 2 }],
      values: {
        kind: "pm",
        asset: "a",
        title: "Oil drive",
        interval_days: "7",
        steps,
      },
    },
    {
      now: new Date(),
      timeZone: "UTC",
      siteShare: 0.1,
      assets: new Map([["a", [asset]]]),
      meters: new Map(),
    },
  );
  assert.ok(mapped.kind === "pm", JSON.stringify(mapped));
  const made = await importing((tx) =>
    writeImportedPm(tx, site, mapped, new Date()),
  );
  assert.ok("id" in made, JSON.stringify(made));
  const row = await firstRow(made.id);
  return { pm: made.id, document: row.id, file: row.open };
}

const instructions = async (pm: string, token = as("Supervisor")) => {
  const answer = await call(token, "GET", `/api/pms/${pm}/documents`);
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  const rows = isObject(answer.body) ? answer.body.instructions : null;
  assert.ok(isRows(rows), `not instructions: ${JSON.stringify(answer.body)}`);
  return rows;
};
async function firstRow(pm: string, token?: string) {
  const [row] = await instructions(pm, token);
  assert.ok(row, "the PM shows no instruction");
  return row;
}
/** The version `row` shows as waiting for approval. */
function waitingIn({ state }: Row) {
  assert.ok(state.waiting, `nothing waits: ${JSON.stringify(state)}`);
  return state.waiting;
}

const content = (token: string, version: string) =>
  call(token, "GET", `/api/document-versions/${version}/content`);

const digestOf = (bytes: Uint8Array) => mediaDigest([sha256(bytes)]);

const approve = (token: string, version: string, digest: string) =>
  call(token, "POST", `/api/document-versions/${version}/approve`, { digest });

async function refused(
  answer: Awaited<ReturnType<typeof approve>>,
  status: number,
  error: string,
  version: string,
) {
  assert.equal(answer.status, status, JSON.stringify(answer.body));
  assert.equal(refusalOf(answer.body), error);
  const { rows } = await h.pool.query(
    "SELECT approved_at FROM document_version WHERE id = $1",
    [version],
  );
  assert.equal(rows[0].approved_at, null, "nothing was approved");
}

/** A person's own upload: a new document on the PM, or a new version of `document`. */
async function upload(
  target: { pm: string } | { document: string },
  bytes: Uint8Array,
  mime_type = "text/plain",
) {
  const file = {
    version_id: randomUUID(),
    file_name: "steps.txt",
    mime_type,
    byte_size: bytes.length,
    part_size: PART,
    part_count: 1,
    digest: digestOf(bytes),
  };
  const made =
    "pm" in target
      ? await call(as("Planner"), "POST", "/api/documents", {
          owner: { kind: "pm", id: target.pm },
          title: "Steps",
          safety: true,
          file,
        })
      : await call(
          as("Planner"),
          "POST",
          `/api/documents/${target.document}/versions`,
          file,
        );
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const sent = await call(
    as("Planner"),
    "PUT",
    `/api/document-versions/${file.version_id}/parts/0`,
    bytes,
    { "x-hum-part-sha256": Buffer.from(sha256(bytes)).toString("hex") },
  );
  assert.ok(parseMediaParts(sent.body)?.verified_at, JSON.stringify(sent.body));
  return file;
}

const CELLS = {
  "spaces, tabs, CRLF and scripts": "  1. Isolate Ω\r\n\t2. 锁定  \r\n\r\n",
  "markup literals": '<script>alert("x")</script>\n<b>Lock</b> &amp; tag',
  "a byte order mark and an emoji": "\ufeff\n  Réviser 🛠️\n",
  "braille with blank cells": "\u2800⠠⠇⠕⠉⠅\u2800⠕⠥⠞\u2800\n",
  "old line ends": "1. Stop\r2. Lock\r3. Try",
  "blank edges": "\u00a0\t\r\n1. Lock out\r \u200b",
  "long prose": "Check the guard, then the next one.  ".repeat(4000),
};
for (const [name, cell] of Object.entries(CELLS))
  it(`an approver reads and approves the exact cell: ${name}`, async () => {
    const { pm, document, file } = await imported(cell);
    assert.equal(file.mime_type, "text/plain");
    assert.equal(file.imported_text, true);
    const waiting = await firstRow(pm);
    assert.deepEqual(waiting.state, {
      kind: "unapproved",
      waiting: {
        version_id: file.id,
        number: 1,
        mime_type: "text/plain",
        imported_text: true,
        approve: true,
      },
    });

    const got = await content(as("Supervisor"), file.id);
    assert.equal(got.bytes.toString("hex"), Buffer.from(cell).toString("hex"));
    assert.equal(got.headers.get("x-content-type-options"), "nosniff");
    assert.match(got.headers.get("content-disposition") ?? "", /^attachment/);

    const answer = await approve(
      as("Supervisor"),
      file.id,
      digestOf(got.bytes),
    );
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const detail = answer.body;
    assert.ok(isDetail(detail), `not a document: ${JSON.stringify(detail)}`);
    assert.equal(detail.id, document);
    assert.equal(detail.versions[0]?.imported_text, true);
    const { state } = await firstRow(pm);
    assert.ok(state.kind === "issued", JSON.stringify(state));
    assert.equal(state.issued.approval?.role, "Supervisor");
    assert.equal(state.waiting, null);
    const { rows } = await h.pool.query(
      `SELECT source, actor_role, created_by, after_value ->> 'approved_role' AS role
       FROM audit_entry WHERE table_name = 'document_version' AND record_id = $1
       ORDER BY id DESC LIMIT 1`,
      [file.id],
    );
    assert.deepEqual(rows[0], {
      source: "person",
      actor_role: "Supervisor",
      created_by: people.get("Supervisor"),
      role: "Supervisor",
    });
  });

it("only a Supervisor, Manager or Admin of the PM's own site approves it, and a role taken away stops at once", async () => {
  const { pm, file } = await imported("1. Lock out the drive");
  for (const role of READERS)
    await refused(
      await approve(as(role), file.id, file.digest),
      403,
      "not_allowed",
      file.id,
    );
  await refused(
    await approve(as("Requester"), file.id, file.digest),
    404,
    "not_found",
    file.id,
  );
  await refused(
    await approve(outsider, file.id, file.digest),
    404,
    "not_found",
    file.id,
  );
  assert.equal((await content(outsider, file.id)).status, 404);
  assert.equal((await content(as("Technician"), file.id)).status, 404);
  assert.deepEqual(await instructions(pm, as("Technician")), []);
  const planner = await firstRow(pm, as("Planner"));
  assert.equal(waitingIn(planner).approve, false);
  for (const role of APPROVERS)
    assert.equal(waitingIn(await firstRow(pm, as(role))).approve, true);

  const person = await h.person("Former Supervisor");
  const member = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "site_member", {
      site_id: site,
      person_id: person,
      roles: ["Supervisor"],
    }),
  );
  const { token } = await h.signIn(person);
  assert.equal((await content(token, file.id)).status, 200);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "site_member", member.id, { roles: ["Technician"] }),
  );
  await refused(
    await approve(token, file.id, file.digest),
    403,
    "not_allowed",
    file.id,
  );
});

it("approves only the bytes Hum holds: another file's digest or none is refused", async () => {
  const { file } = await imported("1. Lock out the drive");
  for (const digest of [digestOf(Buffer.from("1. Lock out")), ""])
    await refused(
      await approve(as("Supervisor"), file.id, digest),
      409,
      "document_digest_mismatch",
      file.id,
    );
  assert.equal(
    (await approve(as("Supervisor"), file.id, file.digest)).status,
    200,
  );
});

/** Changes stored media as only the database's owner can, past the rule that a part never changes. */
async function damage(statement: string, version: string) {
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    const { rowCount } = await client.query(statement, [version]);
    assert.equal(rowCount, 1, statement);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

const ALTERED = "convert_to('1. Lock out the DRIVE', 'UTF8')";
const SHORTER = "convert_to('1. Lock out', 'UTF8')";
const storing = (data: string) =>
  `UPDATE document_part SET data = ${data}, byte_size = length(${data}),
     sha256 = encode(sha256(${data}), 'hex') WHERE version_id = $1`;

for (const [name, statement] of Object.entries({
  altered: storing(ALTERED),
  "cut short": storing(SHORTER),
  missing: "DELETE FROM document_part WHERE version_id = $1",
  "a different length from its record":
    "UPDATE document_version SET byte_size = byte_size + 1 WHERE id = $1",
}))
  it(`the recorded digest can't approve text whose stored copy is ${name}`, async () => {
    const { file } = await imported("1. Lock out the drive");
    await damage(statement, file.id);
    await refused(
      await approve(as("Supervisor"), file.id, file.digest),
      409,
      "document_digest_mismatch",
      file.id,
    );
    const { rows } = await h.pool.query(
      `SELECT 1 FROM audit_entry WHERE table_name = 'document_version'
         AND record_id = $1 AND after_value ->> 'approved_at' IS NOT NULL`,
      [file.id],
    );
    assert.equal(rows.length, 0, "no approval in the audit trail");
  });

it("the stored bytes are hashed, not the hash kept beside them", async () => {
  const { file } = await imported("1. Lock out the drive");
  const { rows } = await h.pool.query(
    "SELECT pg_get_constraintdef(oid) AS rule FROM pg_constraint WHERE conname = 'document_part_bytes'",
  );
  await h.pool.query(
    "ALTER TABLE document_part DROP CONSTRAINT document_part_bytes",
  );
  try {
    await damage(
      `UPDATE document_part SET data = ${ALTERED} WHERE version_id = $1`,
      file.id,
    );
    await refused(
      await approve(as("Supervisor"), file.id, file.digest),
      409,
      "document_digest_mismatch",
      file.id,
    );
  } finally {
    await damage("DELETE FROM document_part WHERE version_id = $1", file.id);
    await h.pool.query(
      `ALTER TABLE document_part ADD CONSTRAINT document_part_bytes ${rows[0].rule}`,
    );
  }
});

it("a replacement sent while the text is open needs its own PDF or image, and the text on screen is what gets approved", async () => {
  const { pm, document, file } = await imported("1. Lock out the drive");
  const text = await upload({ document }, Buffer.from("1. Skip the lock"));
  const waiting = waitingIn(await firstRow(pm));
  assert.equal(waiting.version_id, text.version_id);
  assert.equal("imported_text" in waiting, false);
  await refused(
    await approve(as("Supervisor"), text.version_id, text.digest),
    409,
    "document_not_approvable",
    text.version_id,
  );
  await refused(
    await approve(as("Supervisor"), file.id, text.digest),
    409,
    "document_digest_mismatch",
    file.id,
  );

  const pdf = await upload(
    { document },
    Buffer.from("%PDF-sample"),
    "application/pdf",
  );
  const both = await Promise.all([
    approve(as("Supervisor"), pdf.version_id, pdf.digest),
    approve(as("Manager"), file.id, file.digest),
  ]);
  assert.equal(both[0].status, 200, JSON.stringify(both[0].body));
  const stale = both[1];
  if (stale.status !== 200)
    assert.equal(refusalOf(stale.body), "document_version_not_waiting");
  const after = await firstRow(pm);
  assert.equal(after.open.id, pdf.version_id);

  const next = await imported("1. Lock out the drive");
  const newer = await upload(
    { document: next.document },
    Buffer.from("%PDF-next"),
    "application/pdf",
  );
  await approve(as("Supervisor"), newer.version_id, newer.digest);
  await refused(
    await approve(as("Supervisor"), next.file.id, next.file.digest),
    409,
    "document_version_not_waiting",
    next.file.id,
  );
});

it("only the import's own text counts, whatever a file is called or says it is", async () => {
  const { pm, document } = await imported("1. Lock out the drive");
  await withActor(h.pool, h.admin, async (tx) => {
    await updateRecord(tx, "document", document, { title: "Renamed" });
    await updateRecord(tx, "pm", pm, { title: "Renamed" });
  });
  const uploaded = await upload({ pm }, Buffer.from("1. Skip the lock"));

  /** Written on the PM as the import writes, with one thing different. */
  const lookalike = async (tx: ActorTx, mime_type: string) => {
    const data = Buffer.from("1. Skip the lock");
    const scope = (
      await tx.client.query(
        "SELECT organisation_id, id AS site_id FROM site WHERE id = $1",
        [site],
      )
    ).rows[0];
    const doc = await createRecord(tx, "document", {
      ...scope,
      id: randomUUID(),
      pm_id: pm,
      kind: "instruction",
      safety: true,
      title: "Lookalike",
    });
    const version = await createRecord(tx, "document_version", {
      ...scope,
      id: randomUUID(),
      document_id: doc.id,
      file_name: "steps.txt",
      mime_type,
      byte_size: data.length,
      part_size: PART,
      part_count: 1,
      digest: digestOf(data),
    });
    await createRecord(tx, "document_part", {
      ...scope,
      version_id: version.id,
      part_index: 0,
      byte_size: data.length,
      sha256: Buffer.from(sha256(data)).toString("hex"),
      data,
    });
    await updateRecord(tx, "document_version", version.id, {
      verified_at: new Date(),
    });
    return { version_id: version.id, digest: digestOf(data) };
  };
  const html = await importing((tx) => lookalike(tx, "text/html"));
  const unnamed = await withActor(h.appPool, h.admin, async (tx) => {
    await setAuditContext(tx, {
      role: { role: "Admin", company: true },
      source: "import",
    });
    return lookalike(tx, "text/plain");
  });

  const rows = await instructions(pm);
  assert.deepEqual(
    rows.filter((r) => r.open.imported_text).map((r) => r.id),
    [document],
  );
  for (const { version_id, digest } of [uploaded, html, unnamed])
    await refused(
      await approve(as("Admin"), version_id, digest),
      409,
      "document_not_approvable",
      version_id,
    );
});

it("an archived procedure can't be approved", async () => {
  const { document, file } = await imported("1. Lock out the drive");
  const archived = await call(
    as("Planner"),
    "POST",
    `/api/documents/${document}/archive`,
    {},
  );
  assert.equal(archived.status, 200, JSON.stringify(archived.body));
  await refused(
    await approve(as("Supervisor"), file.id, file.digest),
    409,
    "document_version_not_waiting",
    file.id,
  );
});
