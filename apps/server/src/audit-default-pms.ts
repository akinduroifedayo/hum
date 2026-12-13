import { t } from "@hum/i18n/server";
import type { AuditField, DefaultPm } from "@hum/session";
import { defaultPmChange } from "./asset-types.ts";

interface TypeRow {
  before_value: Record<string, unknown> | null;
  after_value: Record<string, unknown>;
}

function change(row: TypeRow) {
  return defaultPmChange(
    (row.before_value?.default_pms ?? []) as DefaultPm[],
    row.after_value.default_pms as DefaultPm[],
  );
}

/** A type entry that changed its default PMs, as `Added default PM` and the rest. */
export function defaultPmAction(row: TypeRow): string {
  switch (change(row).action) {
    case "add-default-pm":
      return t("server.audit.defaultPm.added");
    case "remove-default-pm":
      return t("server.audit.defaultPm.removed");
    case "move-default-pm":
      return t("server.audit.defaultPm.moved");
    default:
      return t("server.audit.defaultPm.edited");
  }
}

const every = (days: number) =>
  t("server.audit.defaultPm.days", { count: days });
const opens = (days: number) =>
  t("server.audit.defaultPm.opensBefore", { count: days });
const steps = (pm: DefaultPm) =>
  pm.steps.length ? pm.steps.join("\n") : t("server.audit.defaultPm.noSteps");

function place(position: number): string {
  const words = [
    t("server.audit.defaultPm.place1"),
    t("server.audit.defaultPm.place2"),
    t("server.audit.defaultPm.place3"),
    t("server.audit.defaultPm.place4"),
    t("server.audit.defaultPm.place5"),
    t("server.audit.defaultPm.place6"),
    t("server.audit.defaultPm.place7"),
    t("server.audit.defaultPm.place8"),
    t("server.audit.defaultPm.place9"),
    t("server.audit.defaultPm.place10"),
  ];
  return (
    words[position - 1] ?? t("server.audit.defaultPm.placeN", { position })
  );
}

const copies = (after: string): AuditField => ({
  name: t("server.audit.defaultPm.copies"),
  before: null,
  after,
});

/** Was and now for one default PM, in the words of the type page's Activity. */
export function defaultPmFields(row: TypeRow): AuditField[] {
  const { action, before, after } = change(row);
  const was = before as DefaultPm | null;
  const now = after as DefaultPm | null;
  if (action === "add-default-pm" && now)
    return [
      {
        name: t("server.audit.defaultPm.title"),
        before: null,
        after: now.title,
      },
      {
        name: t("server.audit.defaultPm.repeats"),
        before: null,
        after: every(now.interval_days),
      },
      {
        name: t("server.audit.defaultPm.opens"),
        before: null,
        after: opens(now.lead_days),
      },
      {
        name: t("server.audit.defaultPm.steps"),
        before: null,
        after: steps(now),
      },
    ];
  if (action === "remove-default-pm" && was)
    return [
      {
        name: was.title,
        before: [
          t("server.audit.defaultPm.every", { count: was.interval_days }),
          t("server.audit.defaultPm.opensShort", { count: was.lead_days }),
          was.steps.length
            ? t("server.pm.checklist_steps", { count: was.steps.length })
            : t("server.audit.defaultPm.noSteps"),
        ].join(" · "),
        after: null,
      },
      copies(t("server.audit.defaultPm.stay")),
    ];
  if (action === "move-default-pm") {
    const from = before as { title: string; position: number };
    const to = after as { title: string; position: number };
    return [
      {
        name: to.title,
        before: place(from.position),
        after: place(to.position),
      },
    ];
  }
  if (!was || !now) return [];
  const fields: AuditField[] = [];
  if (was.title === now.title)
    fields.push({
      name: t("server.audit.defaultPm.pm"),
      before: null,
      after: now.title,
    });
  const edit = (name: string, from: string, to: string) => {
    if (from !== to) fields.push({ name, before: from, after: to });
  };
  edit(t("server.audit.defaultPm.title"), was.title, now.title);
  edit(
    t("server.audit.defaultPm.repeats"),
    every(was.interval_days),
    every(now.interval_days),
  );
  edit(
    t("server.audit.defaultPm.opens"),
    opens(was.lead_days),
    opens(now.lead_days),
  );
  edit(t("server.audit.defaultPm.steps"), steps(was), steps(now));
  fields.push(
    copies(
      was.interval_days !== now.interval_days
        ? t("server.audit.defaultPm.keep", { value: every(was.interval_days) })
        : t("server.audit.defaultPm.keepOwn"),
    ),
  );
  return fields;
}

/**
 * A new asset's copies read on its own Activity as one entry by Hum, on the
 * first copy's create: `Copied 3 PMs from Pump defaults`.
 */
export function copiedPmsEntry(
  after: Record<string, unknown>,
  count: number,
): { action: string; fields: AuditField[] } {
  const type = String(after.copied_from_type_name ?? "");
  return {
    action: t("server.audit.defaultPm.copied", { count, type }),
    fields: [
      {
        name: t("server.pm.switch"),
        before: null,
        after: t("server.audit.defaultPm.noneOn", { count }),
      },
    ],
  };
}
