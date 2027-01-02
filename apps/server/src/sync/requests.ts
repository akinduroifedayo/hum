import { parseTriageDecision } from "@hum/session";
import { PULLED_RAISED_BY_SQL } from "../agent-fields.ts";
import { holdAiSettings } from "../ai.ts";
import { applyTriageDecision } from "../triage.ts";
import { lockLateChoice } from "./shared.ts";
import { defineTableAdapter, type TableAdapterMap } from "./types.ts";

export const REQUEST_ADAPTERS = {
  request: defineTableAdapter("request", {
    pull: {
      // A phone with no signal names the program too (#1475).
      more: () => PULLED_RAISED_BY_SQL,
      requester: {
        where: "x.site_id = $1 AND x.created_by = $5::text",
        row: `jsonb_build_object('requester_update_id', (
          SELECT e.id FROM hum_event e
          WHERE e.site_id = x.site_id AND e.record_id = x.id AND e.kind = 'request_decided'
          ORDER BY e.created_at DESC, e.id DESC LIMIT 1))`,
      },
    },
    push: {
      // Triage (#168): the request's row lock lets the first decision stand.
      command: (fields) => {
        const decision = parseTriageDecision(fields);
        return (
          decision && {
            kind: decision.kind,
            apply: (tx, person, id, site, at) =>
              applyTriageDecision(tx, person, id, decision, site, at),
          }
        );
      },
      // An offline report (#287).
      exactReplay: (change) => change.op === "create",
    },
    review: {
      late: true,
      commandShows: ["state"],
      lockBeforeAccept: async (tx, conflict, sent) => {
        if (await lockLateChoice(tx, conflict, sent)) return;
        if (sent.op !== "command") return;
        const decision = parseTriageDecision(sent.fields);
        if (decision?.suggestion_id)
          await holdAiSettings(tx.client, conflict.site_id);
        if (decision?.kind === "merge" && decision.related_request_id)
          await tx.client.query(
            `SELECT id FROM request WHERE site_id = $1 AND id = ANY($2::uuid[])
           ORDER BY id FOR NO KEY UPDATE`,
            [conflict.site_id, [sent.record_id, decision.related_request_id]],
          );
      },
    },
    inbox: {
      recordSql: `(
    SELECT jsonb_build_object('id', r.id, 'name', r.description, 'state', r.state,
                              'location_id', r.location_id, 'version', r.version)
    FROM request r WHERE r.id = c.record_id AND r.site_id = c.site_id)`,
      recordWithDetailOnly: true,
    },
  }),
} satisfies Partial<TableAdapterMap>;
