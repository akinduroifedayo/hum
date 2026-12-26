import { t } from "@hum/i18n/web";
import { currentSite, mayHere, type Session } from "@hum/session";
import {
  RESTORED_KINDS,
  type Restored,
  type RestoredKind,
} from "./full-export-api.ts";
import { type Clock, count, moment, onDay } from "./full-export-model.ts";

/** The list after a restore (#1487). Words follow DESIGN.md › Full export and restore. */

export interface RestoredRow {
  kind: RestoredKind;
  label: string;
  line: string;
}

const WORDS: Record<RestoredKind, (n: number) => Omit<RestoredRow, "kind">> = {
  webhooks: (n) => ({
    label: t("web.restored.webhooks", { n: count(n) }),
    line: t("web.restored.webhooks.line"),
  }),
  automations: (n) => ({
    label: t("web.restored.automations", { n: count(n) }),
    line: t("web.restored.automations.line"),
  }),
  agents: (n) => ({
    label: t("web.restored.agents", { n: count(n) }),
    line: t("web.restored.agents.line"),
  }),
  invitations: (n) => ({
    label: t("web.restored.invitations", { n: count(n) }),
    line: t("web.restored.invitations.line"),
  }),
  mail: (n) => ({
    label: t("web.restored.mail", { count: n, n: count(n) }),
    line: t("web.restored.mail.line"),
  }),
  passwords: (n) => ({
    label: t("web.restored.passwords", { n: count(n) }),
    line: t("web.restored.passwords.line"),
  }),
  ai: () => ({
    label: t("web.restored.ai"),
    line: t("web.restored.ai.line"),
  }),
};

const left = (restored: Restored): RestoredKind[] =>
  RESTORED_KINDS.filter((kind) => restored.remaining[kind] > 0);

/** How many lines are left, for the page and the settings menu. */
export const toFinish = (restored: Restored | null): number =>
  restored ? left(restored).length : 0;

export const toFinishText = (lines: number): string =>
  t("web.restored.toFinish", { n: count(lines) });

const OFF: readonly RestoredKind[] = [
  "webhooks",
  "automations",
  "agents",
  "invitations",
];

export interface RestoredView {
  title: string;
  lede: string;
  back: string;
  finished: string;
  /** `Came back switched off`, then `Set up again`; one with no line is absent. */
  groups: { title: string; rows: RestoredRow[] }[];
}

export function restoredView(restored: Restored, clock: Clock): RestoredView {
  const { records, files, remaining } = restored;
  const rows = left(restored).map((kind) => ({
    kind,
    ...WORDS[kind](remaining[kind]),
  }));
  return {
    title: t("web.restored.title", { organisation: restored.organisation }),
    lede: t("web.restored.lede", {
      moment: onDay(restored.made_at, clock.timeZone),
    }),
    back: t("web.restored.back", {
      records: t("web.restored.records", { count: records, n: count(records) }),
      files: t("web.restored.files", { count: files, n: count(files) }),
    }),
    finished: t("web.restored.finished", {
      moment: moment(restored.finished_at, clock),
    }),
    groups: [
      {
        title: t("web.restored.off.title"),
        rows: rows.filter((row) => OFF.includes(row.kind)),
      },
      {
        title: t("web.restored.again.title"),
        rows: rows.filter((row) => !OFF.includes(row.kind)),
      },
    ].filter((group) => group.rows.length > 0),
  };
}

/**
 * Which of the sites `left` names to open: the open one, or else the first
 * where this person is Admin. Null when there is none.
 */
export function siteToSettle(
  session: Session,
  left: readonly string[],
): string | null {
  const mine = left.filter((id) =>
    session.sites.some(
      (site) =>
        site.id === id &&
        mayHere({ ...session, currentSiteCode: site.code }, "editSites"),
    ),
  );
  const here = currentSite(session).id;
  return mine.includes(here) ? here : (mine[0] ?? null);
}
