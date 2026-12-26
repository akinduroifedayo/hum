// After a restore: each CHECK still refuses what only the nested function refuses.
import { check, say } from "./lib.mjs";
import { HELPERS } from "./helpers.mjs";

const blankName = (list) => [{ ...list[0], name: " " }, ...list.slice(1)];
const BAD = {
  hum_closeout_lists_ok: ["lists", (v) => ({ ...v, safety: { ...v.safety, cause: blankName(v.safety.cause) } }), "site_closeout_setting_lists_check"],
  hum_closeout_pick_ok: [null, (v) => ({ ...v, text: " padded" })],
  hum_closeout_parts_ok: ["parts_used", blankName, "work_order_closeout_parts_used_check"],
  hum_closeout_proposal_ok: ["proposal", (v) => ({ ...v, follow_up: { title: "" } }), "closeout_draft_proposal_check"],
  hum_time_categories_ok: ["categories", (v) => v.map((c) => ({ ...c, multiplier: "11" })), "site_labour_setting_categories_check"],
  hum_pm_checkpoints_ok: ["checkpoints", (v) => v.map((s) => ({ ...s, checklist: s.checklist.map((c) => ({ ...c, title: "" })) })), "pm_kind_shape"],
};

export async function refusals(db) {
  const client = await db.connect();
  for (const path of ["public", ""]) {
    for (const { helper, what, table, where = "true", keep } of HELPERS) {
      const [column = keep, spoil, constraint = `${table}_${keep}_check`] = BAD[helper].map((x) => x ?? undefined);
      const { rows } = await client.query(`SELECT id, ${column} AS value FROM ${table} WHERE ${where} LIMIT 1`);
      const write = async (value) => {
        await client.query("BEGIN");
        // The CHECK alone, as during a restore: Hum's triggers use bare names too.
        await client.query("SET LOCAL session_replication_role = replica");
        await client.query("SELECT set_config('search_path', $1, true)", [path]);
        const err = await client.query(`UPDATE public.${table} SET ${column} = $1 WHERE id = $2`, [JSON.stringify(value), rows[0].id]).then(() => null, (e) => e);
        await client.query("ROLLBACK");
        return err;
      };
      const good = await write(rows[0].value);
      const bad = await write(spoil(rows[0].value));
      check(!good && bad?.code === "23514" && bad.constraint === constraint,
        `search_path '${path}', ${what}: saved value ${good ? good.message : "accepted"}; invalid value -> ${bad?.code} ${bad?.message}`);
    }
  }
  const { rows } = await client.query("SELECT count(*) FILTER (WHERE NOT convalidated)::int AS open, count(*)::int AS checks FROM pg_constraint WHERE connamespace = 'public'::regnamespace");
  check(rows[0].open === 0, `${rows[0].checks} constraints, ${rows[0].open} NOT VALID`);
  await client.end();
}

/** What a person reads back, from a server signed in to the database as hum_app. */
export async function readBack(hum, db) {
  const site = (await db.query("SELECT id FROM site WHERE code = 'D02'")).rows[0].id;
  const wo = (await db.query("SELECT id FROM work_order_closeout")).rows[0].id;
  const route = (await db.query("SELECT id FROM pm WHERE kind = 'route'")).rows[0].id;
  const order = await hum.api("dana.reyes", "GET", `/api/work-orders/${wo}`);
  const out = {
    settings: await hum.api("dana.reyes", "GET", `/api/sites/${site}/close-out-settings`),
    closeout: order.closeout,
    draft: order.closeout_draft,
    categories: await hum.api("dana.reyes", "GET", `/api/sites/${site}/time-categories`),
    labour: (await hum.api("ada.admin", "GET", `/api/sites/${site}/labour`)).setting,
    route: (await hum.api("priya.nair", "GET", `/api/sites/${site}/routes/${route}`)),
  };
  say(`  close-out: ${JSON.stringify(out.closeout)}`);
  say(`  own list entry: ${JSON.stringify(out.settings.lists.corrective.remedy.at(-1))}`);
  say(`  time categories: ${JSON.stringify(out.categories)}`);
  return out;
}
