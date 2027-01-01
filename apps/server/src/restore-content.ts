import { createHash } from "node:crypto";
import { type PmState, pmDay, pmPlanError } from "@hum/session";
import type { PoolClient } from "pg";
import type { PackageFile } from "./full-export-build.ts";
import { EXPORT_RECORDS, LEFT_OUT } from "./full-export-records.ts";
import { tokenFor } from "./requests.ts";
import { parseObject, uuid } from "./restore-manifest.ts";
import type { RestoreCheck } from "./restore-reader.ts";
import { ident, insist, LoadRefusal } from "./restore-stage.ts";

interface Column {
  name: string;
  generated: boolean;
  bytes: boolean;
}
type Checked = Extract<RestoreCheck, { ok: true }>;
// i18n-ignore: SQL hash expression
const randomHash = "encode(sha256(uuid_send(gen_random_uuid())), 'hex')";
// Marks webhook history as another install's, so the log never offers it again.
const NO_EPOCH = "'00000000-0000-0000-0000-000000000000'::uuid";
const queued = (then: string, kept: string) =>
  // i18n-ignore: SQL condition
  `CASE WHEN r.state IN ('waiting','retry') THEN ${then} ELSE ${kept} END`;
// Values that cannot wait until after INSERT because of CHECK or NOT NULL.
export const replacements: Record<string, Record<string, string>> = {
  login: {
    link_kind: "NULL",
    link_expires_at: "NULL",
    link_emailed_at: "NULL",
  },
  request: {
    token_hash: "($2::text[])[src.n]",
    device_hash: randomHash,
    ip_hash: randomHash,
  },
  agent_key: { key_hash: randomHash },
  // A mail service with a username had a password. One without comes back on.
  site_mail_setting: {
    ...Object.fromEntries(
      ["host", "port", "security", "from_name", "from_address"].map((name) => [
        name,
        // i18n-ignore: SQL condition
        `CASE WHEN r.username IS NULL THEN r.${ident(name)} END`,
      ]),
    ),
    username: "NULL",
    password_generation: "NULL",
    deleted_at:
      "CASE WHEN r.username IS NULL THEN r.deleted_at ELSE coalesce(r.deleted_at,now()) END",
  },
  site_ai_setting: {
    // An unused credential can share a row with Hum's AI or an off site.
    mode: "CASE WHEN r.mode IN ('own_key','own_agent') THEN 'off' ELSE r.mode END",
    resume_mode:
      "CASE WHEN r.mode IN ('own_key','own_agent') THEN r.mode ELSE r.resume_mode END",
    ...Object.fromEntries(
      ["slot_mode", "profile_id", "profile_label", "secret_replaced_at"].map(
        (name) => [
          name,
          // i18n-ignore: SQL enum expression
          `CASE WHEN r.slot_mode IN ('own_key','own_agent') THEN NULL ELSE r.${ident(name)} END`,
        ],
      ),
    ),
  },
  // No package holds an address, and one without it must be off.
  webhook: {
    off_reason:
      "CASE WHEN r.deleted_at IS NULL THEN 'restore' ELSE r.off_reason END",
    off_since: "CASE WHEN r.deleted_at IS NULL THEN now() ELSE r.off_since END",
  },
  // Each waits for an Admin to turn it on here. Its integration's key is refused too.
  machine_feed: {
    state: "CASE WHEN r.state = 'on' THEN 'restored' ELSE r.state END",
    state_since: "CASE WHEN r.state = 'on' THEN now() ELSE r.state_since END",
    state_by: "CASE WHEN r.state = 'on' THEN NULL ELSE r.state_by END",
  },
  webhook_delivery: {
    // i18n-ignore: SQL codes
    state: queued("'skipped'", "r.state"),
    // i18n-ignore: SQL codes
    skipped: queued("'off'", "r.skipped"),
    // i18n-ignore: SQL codes
    stopped_by: queued("'restore'", "r.stopped_by"),
    test_epoch: `CASE WHEN r.event_id IS NULL THEN ${NO_EPOCH} END`,
    // Not in the package. `settle` finds the runs of a call with no try written down.
    by_rule: "false",
    rule_runs: "'{}'",
  },
};

async function plans(c: PoolClient, check: Checked) {
  const tables = new Map<string, Column[]>();
  const result = await c.query<
    Column & { table_name: string }
  >(`SELECT relname AS table_name,attname AS name,attgenerated<>'' AS generated,atttypid='bytea'::regtype AS bytes
    FROM pg_class JOIN pg_attribute ON attrelid=pg_class.oid
    WHERE relnamespace='public'::regnamespace AND relkind='r' AND attnum>0 AND NOT attisdropped ORDER BY relname,attnum`);
  for (const col of result.rows) {
    const name = col.table_name;
    if (Object.hasOwn(LEFT_OUT, name)) continue;
    insist(Object.hasOwn(EXPORT_RECORDS, name));
    if (!tables.has(name)) tables.set(name, []);
    tables.get(name)?.push(col);
  }
  insist(tables.size === Object.keys(check.manifest.records).length);
  return new Map(
    [...tables].map(([table, cols]) => {
      const rule = EXPORT_RECORDS[table],
        info = check.manifest.records[table];
      insist(rule && info);
      const excluded = new Set([
        ...Object.keys(rule.withheld ?? {}),
        ...Object.keys(rule.inFiles ?? {}),
        ...cols
          .map((col) => col.name)
          .filter((name) => rule.history && !rule.history.includes(name)),
      ]);
      const expected = cols.filter((col) => !excluded.has(col.name));
      const generated = cols.filter((col) => col.generated);
      const insert = cols.filter((col) => !col.generated);
      const select = insert.map(({ name, bytes }) => {
        const fixed = replacements[table]?.[name];
        if (fixed) return fixed;
        if (excluded.has(name)) return "NULL";
        if (bytes)
          // i18n-ignore: SQL binary conversion
          return `decode(convert_from(r.${ident(name)},'UTF8'),'base64')`;
        // SQL NULL and a JSON null both export as null. The conflict route
        // determines which fields must carry an explicit JSON value.
        if (
          table === "sync_conflict" &&
          [
            "base_value",
            "server_value",
            "client_value",
            "resolved_value",
          ].includes(name)
        ) {
          const condition =
            name === "resolved_value"
              ? "r.status='resolved'"
              : "r.route='conflict_inbox'";
          return `CASE WHEN ${condition} THEN coalesce(r.${ident(name)},'null'::jsonb) ELSE r.${ident(name)} END`;
        }
        return `r.${ident(name)}`;
      });
      const sql = `INSERT INTO ${ident(table)} (${insert.map((col) => ident(col.name)).join(",")}) OVERRIDING SYSTEM VALUE
      SELECT ${select.join(",")} FROM json_array_elements($1::json) WITH ORDINALITY src(doc,n)
      CROSS JOIN LATERAL json_populate_record(NULL::${ident(table)},src.doc) r
      ${generated.length ? `RETURNING ${generated.map((col) => ident(col.name)).join(",")}` : ""}`;
      return [table, { sql, expected, generated, remaining: info.count }];
    }),
  );
}

function fileWriter(c: PoolClient) {
  let part: Buffer | undefined,
    used = 0,
    index = 0,
    remaining = 0,
    partSize = 0;
  let current: string | undefined;
  async function write(file: PackageFile, chunk: Uint8Array) {
    const owner = file.record;
    insist(owner);
    const flag = owner.type === "equipment_flag_photo";
    const media = owner.type === "media";
    if (current !== file.path) {
      insist(!remaining);
      current = file.path;
      remaining = file.bytes;
      index = owner.part_index ?? 0;
      if (flag) {
        insist(remaining > 0 && remaining <= 1050000);
        partSize = remaining;
      } else {
        const { rows } = await c.query<{ part_size: number }>(
          media
            ? "SELECT part_size FROM media WHERE id=$1 AND purged_at IS NULL"
            : "SELECT part_size FROM document_version WHERE id=$1",
          [owner.id],
        );
        insist(rows[0]);
        partSize = rows[0].part_size;
      }
    }
    for (let pos = 0; pos < chunk.length; ) {
      insist(remaining > 0);
      part ??= Buffer.allocUnsafe(Math.min(partSize, remaining));
      const n = Math.min(chunk.length - pos, part.length - used);
      part.set(chunk.subarray(pos, pos + n), used);
      used += n;
      pos += n;
      remaining -= n;
      if (used === part.length) {
        const result = flag
          ? await c.query(
              "UPDATE equipment_flag_photo SET data=$2 WHERE id=$1 AND octet_length(decode($2,'base64'))=$3",
              [owner.id, part.toString("base64"), file.bytes],
            )
          : await c.query(
              media
                ? "UPDATE media_part SET data=$3 WHERE media_id=$1 AND part_index=$2"
                : "UPDATE document_part SET data=$3 WHERE version_id=$1 AND part_index=$2",
              [owner.id, index, part],
            );
        insist(result.rowCount === 1);
        index++;
        used = 0;
        part = undefined;
      }
    }
  }
  return {
    write,
    async finish() {
      insist(!remaining);
      insist(
        !(
          await c.query(`SELECT FROM media_part p JOIN media m ON m.id=p.media_id
      WHERE (m.purged_at IS NULL)<>(p.data IS NOT NULL) OR octet_length(p.data)<>p.byte_size OR p.site_id<>m.site_id
      UNION ALL SELECT FROM document_part p JOIN document_version v ON v.id=p.version_id
      WHERE p.data IS NULL OR octet_length(p.data)<>p.byte_size OR p.site_id IS DISTINCT FROM v.site_id OR p.organisation_id<>v.organisation_id
      UNION ALL SELECT FROM equipment_flag_photo WHERE data IS NULL LIMIT 1`)
        ).rowCount,
      );
    },
  };
}

export async function loadContent(
  c: PoolClient,
  check: Checked,
  epoch: string,
  admin: string,
  checkpoint: () => void,
  read: (table: string, row: Record<string, unknown>) => void,
) {
  const tables = await plans(c, check);
  const writer = fileWriter(c);
  let table = "",
    bytes = 0,
    records = 0;
  const lines: string[] = [],
    tokens: string[] = [],
    generated: Record<string, unknown>[] = [];
  async function flush() {
    if (!lines.length) return;
    const plan = tables.get(table);
    insist(plan);
    const params: unknown[] = [`[${lines.join(",")}]`];
    if (table === "request") params.push(tokens);
    const result = await c.query(plan.sql, params);
    insist(result.rowCount === lines.length);
    for (const [i, row] of generated.entries())
      for (const { name } of plan.generated)
        insist(row[name] === result.rows[i]?.[name]);
    lines.length = tokens.length = generated.length = bytes = 0;
  }
  const result = await check.replay({
    async record(name, line) {
      checkpoint();
      if (
        table !== name ||
        bytes + Buffer.byteLength(line) > 1024 * 1024 ||
        lines.length >= 1000
      )
        await flush();
      table = name;
      const plan = tables.get(name);
      insist(plan && plan.remaining-- > 0);
      let row: Record<string, unknown>;
      try {
        row = parseObject(line);
      } catch {
        throw new LoadRefusal({ kind: "invalid_data" });
      }
      insist(
        Object.keys(row).length === plan.expected.length &&
          plan.expected.every((col) => Object.hasOwn(row, col.name)),
      );
      if (
        name === "login" &&
        row.person_id === admin &&
        row.deleted_at === null
      )
        insist(
          row.link_kind === null || row.link_kind === "reset",
          "admin_not_eligible",
        );
      if (name === "pm" && row.schedule !== null) {
        // The scheduler advances a day or a grid interval at a time.
        const state = row.schedule as PmState;
        insist(
          state?.plan &&
            Array.isArray(state.plan.asset_ids) &&
            !pmPlanError(state.plan) &&
            Number.isSafeInteger(state.day) &&
            state.day >= -719162 /* 0001-01-01 in Unix days */ &&
            state.day <= pmDay("9999-12-31") &&
            typeof state.ended === "boolean" &&
            state.assets &&
            typeof state.assets === "object",
        );
        if (state.open?.next_grid != null) {
          const interval =
            state.plan.time?.interval_days ?? state.plan.meter?.interval;
          insist(
            interval &&
              Number.isFinite(state.open.next_grid) &&
              state.open.next_grid + interval > state.open.next_grid,
          );
        }
      }
      if (name === "request") {
        insist(uuid(row.id));
        tokens.push(
          createHash("sha256").update(tokenFor(epoch, row.id)).digest("hex"),
        );
      }
      read(name, row);
      if (plan.generated.length) generated.push(row);
      lines.push(line);
      bytes += Buffer.byteLength(line);
      records++;
    },
    async file(file, chunk) {
      checkpoint();
      await flush();
      await writer.write(file, chunk);
    },
  });
  if (!result.ok) throw new LoadRefusal(result.failure);
  await flush();
  insist([...tables.values()].every((p) => p.remaining === 0));
  await writer.finish();
  // A delivery names its event through a table no package holds. Nobody is
  // subscribed to these, so nothing is queued for them.
  if (tables.has("webhook_delivery"))
    await c.query(`INSERT INTO webhook_event(event_id,epoch,subscribed,switched_off,captured_at)
      SELECT event_id,${NO_EPOCH},'{}','{}',min(created_at) FROM webhook_delivery
      WHERE event_id IS NOT NULL GROUP BY event_id`);
  return records;
}
