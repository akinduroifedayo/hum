import { type ActorTx, createRecord } from "@hum/db";
import { forReader, t } from "@hum/i18n/server";
import { type DefaultPm, siteToday } from "@hum/session";
import { asSystem } from "./close-out.ts";

const SYSTEM_PM = "system:pm";

/**
 * Gives a new asset its own copy of each of its type's default PMs, in list
 * order, inside the asset's create: made by Hum, switched off, and with no
 * schedule until someone switches each on. The start date is a filler until
 * a planner sets one or the first switch-on does.
 */
export async function copyDefaultPms(
  tx: ActorTx,
  assetId: string,
  now = new Date(),
): Promise<void> {
  const found = await tx.client.query<{
    site_id: string;
    id: string;
    name: string;
    default_pms: DefaultPm[];
    time_zone: string;
  }>(
    `SELECT a.site_id, t.id, t.name, t.default_pms, s.time_zone
      FROM asset a
      JOIN asset_type t ON t.id=a.asset_type_id
      JOIN site s ON s.id=a.site_id
      WHERE a.id=$1`,
    [assetId],
  );
  const type = found.rows[0];
  if (!type?.default_pms.length) return;
  const reason = forReader("en", () =>
    t("server.pm.copied_from_defaults", { type: type.name }),
  );
  const startOn = siteToday(now, type.time_zone);
  await asSystem(
    tx,
    "default_pm_copies",
    [SYSTEM_PM, "", "", "hum"],
    async (system) => {
      for (const [index, pm] of type.default_pms.entries())
        await createRecord(system, "pm", {
          site_id: type.site_id,
          asset_id: assetId,
          title: pm.title,
          mode: "fixed",
          interval_days: pm.interval_days,
          lead_days: pm.lead_days,
          start_on: startOn,
          start_on_chosen: false,
          urgency: "normal",
          checklist: JSON.stringify(
            pm.steps.map((title) => ({
              section: "",
              kind: "pass_fail",
              title,
              required: false,
              reading_min: null,
              reading_max: null,
              reading_unit: null,
            })),
          ),
          switched_off: true,
          switched_off_reason: reason,
          not_switched_on_yet: true,
          copied_from_type_id: type.id,
          copied_from_type_name: type.name,
          copied_position: index + 1,
        });
    },
  );
}
