const json = ["problem", "cause", "remedy", "parts_used", "note"];
const table = "work_order_closeout";
export const HELPERS = [
  { helper: "hum_closeout_lists_ok", what: "a site's own close-out lists", table: "site_closeout_setting", where: "lists::text LIKE '%Fitted a new guard%'" },
  { helper: "hum_closeout_lists_ok", what: "Hum's default lists, saved", table: "site_closeout_setting", where: "lists::text NOT LIKE '%Fitted a new guard%'" },
  { helper: "hum_closeout_pick_ok", what: "a close-out's problem", table, keep: "problem", json },
  { helper: "hum_closeout_pick_ok", what: "a close-out's cause", table, keep: "cause", json },
  { helper: "hum_closeout_pick_ok", what: "a close-out's remedy", table, keep: "remedy", json },
  { helper: "hum_closeout_parts_ok", what: "a close-out's parts used", table, keep: "parts_used", json, alone: true },
  { helper: "hum_closeout_proposal_ok", what: "an AI close-out draft", table: "closeout_draft", where: "proposal IS NOT NULL" },
  { helper: "hum_time_categories_ok", what: "time categories with a multiplier", table: "site_labour_setting" },
  { helper: "hum_pm_checkpoints_ok", what: "a route's stops with checklists", table: "pm", where: "kind = 'route'" },
];
