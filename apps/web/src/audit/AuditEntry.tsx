import { t } from "@hum/i18n/web";
import {
  auditDisplayFields,
  auditEntryTitle,
  auditMonoValue,
  auditProposedBy,
  auditSourceName,
  auditUnderGrant,
  humMarkTiles,
  type WordsBy as Program,
  type RequestState,
  siteClock,
} from "@hum/session";
import { type ReactNode, type Ref, useState } from "react";
import type { AuditEntryView, AuditSource } from "../audit-api.ts";
import { auditCopy as words } from "../audit-copy.ts";
import {
  auditFieldRows,
  briefChange,
  changeSummary,
  isLongValue,
  isPerson,
  shortWhen,
  showAuditFieldName,
  shownTime,
  splitAtName,
  valueText,
  whoLine,
} from "../audit-model.ts";
import { ProgramName } from "../people/ProgramBadge.tsx";
import { WordsBy } from "../people/WordsBy.tsx";
import { STATE_ICON } from "../requests/StatePill.tsx";
import { HumMark } from "../shell/HumMark.tsx";
import { Icon } from "../shell/Icon.tsx";
import type { IconId } from "../shell-model.ts";

// One entry anatomy for the site trail and every record's Activity
// (Foundation rule 13, DESIGN.md "Two surfaces, one entry anatomy").

const sourceIcon: Record<Exclude<AuditSource, "Person" | "Hum">, IconId> = {
  Import: "source-import",
  "Sensor feed": "source-sensor",
  Agent: "source-agent",
  Integration: "source-integration",
  "Automation rule": "source-automation",
};

/**
 * An automatic source's line glyph; a person has none (never drawn as a
 * person). `Hum` is its monochrome mark, always the 16px file.
 */
export function SourceGlyph({
  source,
  size = 14,
}: {
  source: AuditSource;
  size?: number;
}) {
  if (source === "Person") return null;
  if (source === "Hum") return <HumMark height={humMarkTiles.source.mark} />;
  return <Icon id={sourceIcon[source]} size={size} />;
}

export function SourceTile({ source }: { source: AuditSource }) {
  return (
    <span className="audit-source-tile" aria-hidden="true">
      <SourceGlyph source={source} size={16} />
    </span>
  );
}

/** `Made offline` and `Company-wide`: quiet words, never signal colours. */
export function Marks({ entry }: { entry: AuditEntryView }) {
  if (!entry.offline && !entry.companyWide) return null;
  return (
    <span className="audit-marks">
      {entry.offline ? (
        <span className="audit-mark">
          <Icon id="phone" size={14} />
          {words.madeOffline}
        </span>
      ) : null}
      {entry.companyWide ? (
        <span className="audit-mark">{words.companyWide}</span>
      ) : null}
    </span>
  );
}

/** Text whose record codes (`WO-0004`) never break across lines. */
function Codes({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let end = 0;
  for (const { 0: code, index } of text.matchAll(
    /(?<![\p{L}\p{N}_-])[A-Z]+-\d+(?![\p{L}\p{N}_-])/gu,
  )) {
    parts.push(
      text.slice(end, index),
      <span className="audit-value-code" key={index}>
        {code}
      </span>,
    );
    end = index + code.length;
  }
  parts.push(text.slice(end));
  return <>{parts}</>;
}

function Value({
  name,
  value,
  by,
  strong,
  expanded = false,
}: {
  name: string;
  value: string | null;
  by: Program | undefined;
  strong: boolean;
  expanded?: boolean;
}) {
  const [full, setFull] = useState(false);
  const shown = valueText(value);
  if (shown.empty) return <span className="audit-empty">{words.empty}</span>;
  const long = !expanded && isLongValue(shown.text);
  return (
    <>
      <span
        className={`audit-value${auditMonoValue(name, shown.text) ? " is-mono" : ""}${strong ? " is-now" : ""}${long && !full ? " is-clamped" : ""}`}
      >
        <Codes text={shown.text} />
      </span>{" "}
      <WordsBy by={by} />
      {long && !full ? (
        <button
          type="button"
          className="audit-link"
          onClick={() => setFull(true)}
        >
          {words.showFull}
        </button>
      ) : null}
    </>
  );
}

/**
 * Dismissal facts and a restore's date sit under their own labels. Edits use
 * Was / Now, and clashes show `Already in Hum` / `Entered` at equal weight.
 */
export function AuditFields({
  entry,
  expanded = false,
}: {
  entry: AuditEntryView;
  expanded?: boolean;
}) {
  const fields = auditDisplayFields(entry);
  if (fields.length === 0) return null;
  if (entry.intervalDismissed || showAuditFieldName(entry))
    return (
      <div className="audit-wasnow">
        <dl className="audit-dismissal">
          {fields.map(({ name, after }) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>
                <Value
                  expanded={expanded}
                  name={name}
                  value={after}
                  by={undefined}
                  strong
                />
              </dd>
            </div>
          ))}
        </dl>
      </div>
    );
  const clash = entry.clash === true;
  const rows = auditFieldRows(fields, clash);
  const labelled =
    clash || fields.length > 1 || fields.some((f) => f.nameplate !== undefined);
  const main = rows.filter((r) => !r.also);
  const also = rows.filter((r) => r.also);
  const renderRow = (row: (typeof rows)[number]) => (
    <div
      key={JSON.stringify([
        row.field.name,
        row.field.before,
        row.field.after,
        row.field.nameplate,
      ])}
      className="audit-wasnow-field"
      data-inline={
        expanded &&
        !clash &&
        !row.field.nameplate &&
        row.beforeLabel !== null &&
        [row.field.before, row.field.after].every(
          (v) => v !== null && v.length <= 18 && !v.includes("\n"),
        )
      }
    >
      {labelled ? <p className="audit-field-label">{row.label}</p> : null}
      <dl>
        {row.beforeLabel !== null ? (
          <div>
            <dt>{row.beforeLabel}</dt>
            <dd>
              <Value
                expanded={expanded}
                name={row.field.name}
                value={row.field.before}
                by={row.field.before_by}
                strong={clash}
              />
            </dd>
          </div>
        ) : null}
        <div>
          <dt>{row.afterLabel}</dt>
          <dd>
            <Value
              expanded={expanded}
              name={row.field.name}
              value={row.field.after}
              by={row.field.after_by}
              strong
            />
          </dd>
        </div>
      </dl>
    </div>
  );
  return (
    <div className={`audit-wasnow${clash ? " is-clash" : ""}`}>
      {main.map(renderRow)}
      {also.length > 0 ? (
        <div className="audit-also-group">
          <p className="audit-also-heading">{words.alsoAdded}</p>
          {also.map(renderRow)}
        </div>
      ) : null}
    </div>
  );
}

/** How many more fields changed, then the first one's name: each shows whole or not at all. */
function MoreFields({ more }: { more: string | null }) {
  if (!more) return null;
  const [count, ...name] = more.split(/(?= · )/);
  return (
    <span className="audit-inline-more">
      <span>{count}</span>
      <span>{name.join("")}</span>
    </span>
  );
}

/** One value on that line. A program's name stays whole beside its cut words (#1475). */
function InlineValue({
  name,
  text,
  by,
  was = false,
}: {
  name: string;
  text: string;
  by: Program | undefined;
  was?: boolean;
}) {
  const value = (
    <span
      className={`${was ? "audit-inline-was" : "audit-inline-now"}${auditMonoValue(name, text) ? " is-mono" : ""}`}
    >
      {text}
    </span>
  );
  return by ? (
    <span className="audit-inline-credited">
      {value} <WordsBy by={by} />
    </span>
  ) : (
    value
  );
}

/**
 * The table row's one line: `old → new`, the old value muted, then any hidden
 * fields. A restore's date is never cut: it goes under its name instead.
 */
export function InlineChange({ entry }: { entry: AuditEntryView }) {
  if (entry.ai?.summary)
    return (
      <span className="audit-inline">
        <span className="audit-inline-line is-mono">{entry.ai.summary}</span>
      </span>
    );
  const { field, more } = changeSummary({
    ...entry,
    fields: [...auditDisplayFields(entry)],
  });
  if (!field) return <span>{words.noChangeValues}</span>;
  const before = valueText(field.before);
  const after = valueText(field.after);
  const named = showAuditFieldName(entry);
  if (!entry.clash && before.empty && !after.empty)
    return (
      <span className={`audit-inline${named ? " is-whole" : ""}`}>
        <span className="audit-inline-line">
          {named ? (
            <span className="audit-inline-was">{field.name} </span>
          ) : (
            <span className="sr-only">{words.now} </span>
          )}
          <InlineValue
            name={field.name}
            text={after.text}
            by={field.after_by}
          />
        </span>
        <MoreFields more={more} />
      </span>
    );
  return (
    <span className="audit-inline">
      <span className="audit-inline-line">
        {entry.clash ? (
          <span className="sr-only">{words.alreadyInHum} </span>
        ) : null}
        {before.empty ? (
          <span className="audit-empty">{words.empty}</span>
        ) : (
          <InlineValue
            name={field.name}
            text={before.text}
            by={field.before_by}
            was={!entry.clash}
          />
        )}
        <span className="audit-inline-next">
          <span aria-hidden="true">{entry.clash ? " · " : " → "}</span>
          <span className="sr-only">
            , {entry.clash ? words.entered : words.now}{" "}
          </span>
          {after.empty ? (
            <span className="audit-empty">{words.empty}</span>
          ) : (
            <InlineValue
              name={field.name}
              text={after.text}
              by={field.after_by}
            />
          )}
        </span>
      </span>
      <MoreFields more={more} />
    </span>
  );
}

/**
 * The narrow list's Was and Now (below 768px): the row's first field
 * stacked, a first value as Now alone, then `+N more fields`. Long values
 * clamp; the entry's rail shows them in full.
 */
export function StackedChange({ entry }: { entry: AuditEntryView }) {
  if (entry.ai?.summary)
    return <p className="audit-stacked-more is-mono">{entry.ai.summary}</p>;
  const { field, more } = changeSummary({
    ...entry,
    fields: [...auditDisplayFields(entry)],
  });
  const row = field ? auditFieldRows([field], entry.clash)[0] : undefined;
  if (!row) return null;
  const named = showAuditFieldName(entry);
  const value = (
    text: string | null,
    by: Program | undefined,
    strong: boolean,
  ) => {
    const shown = valueText(text);
    return shown.empty ? (
      <span className="audit-empty">{words.empty}</span>
    ) : (
      <>
        <span
          className={`audit-value is-clamped${auditMonoValue(row.field.name, shown.text) ? " is-mono" : ""}${strong ? " is-now" : ""}`}
        >
          {shown.text}
        </span>
        <WordsBy by={by} />
      </>
    );
  };
  return (
    <div className={`audit-stacked${entry.clash ? " is-clash" : ""}`}>
      {entry.clash || row.field.nameplate !== undefined ? (
        <p className="audit-field-label">{row.label}</p>
      ) : null}
      <dl className={named ? "audit-dismissal" : undefined}>
        {row.beforeLabel !== null ? (
          <div>
            <dt>{row.beforeLabel}</dt>
            <dd>
              {value(
                row.field.before,
                row.field.before_by,
                entry.clash === true,
              )}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>{named ? row.field.name : row.afterLabel}</dt>
          <dd>{value(row.field.after, row.field.after_by, true)}</dd>
        </div>
      </dl>
      {more ? <p className="audit-stacked-more">{more}</p> : null}
    </div>
  );
}

const activityIcon: Record<string, IconId> = {
  Work: "work-order",
  Readings: "reading",
  "Field edits": "pencil",
  Fields: "pencil",
  Details: "pencil",
  "State and moves": "move",
  Flags: "flag",
  Conflicts: "alert",
  "Roles and access": "key",
  "Defaults and drawing": "cad-motor",
  Archive: "archive",
};

export function whoText(entry: AuditEntryView): string {
  return isPerson(entry)
    ? whoLine(entry)
    : entry.source === "Hum"
      ? t("web.audit.AuditEntry.whoText")
      : `${auditSourceName(entry.source)} · ${entry.actorName}`;
}

export function MetaLine({
  entry,
  timeZone,
  now,
}: {
  entry: AuditEntryView;
  timeZone: string;
  now: Date;
}) {
  return (
    <>
      {entry.source === "Integration" ? (
        <ProgramName kind="integration" name={entry.actorName} />
      ) : (
        whoText(entry)
      )}{" "}
      ·{" "}
      <span className="audit-time">
        {shortWhen(shownTime(entry), timeZone, now)}
      </span>
    </>
  );
}

/** `Proposed by` with an integration's badge and name (#1462); an agent's name as before. */
export function ProposedBy({ entry }: { entry: AuditEntryView }) {
  const text = auditProposedBy(entry);
  if (!text) return null;
  return (
    <p className="audit-reason">
      {entry.proposedBy && entry.proposedByKind ? (
        <>
          {words.proposedBy}{" "}
          <ProgramName kind={entry.proposedByKind} name={entry.proposedBy} />
        </>
      ) : (
        text
      )}
    </p>
  );
}

/** The record Activity entry: tray circle, title, marks, meta line, reason, Was/Now. */
/**
 * A decided request on its own Activity (#410, #827): one quiet line between
 * comments, `Priya Nair merged it into WO-0004 · 05:41`, with no Was/Now.
 */
export function ChangeEntry({
  entry,
  state,
  timeZone,
}: {
  entry: AuditEntryView;
  state: RequestState;
  timeZone: string;
}) {
  return (
    <li className="audit-change-entry">
      <span className="audit-change-icon" aria-hidden="true">
        <Icon id={STATE_ICON[state]} size={15} />
      </span>
      <p className="audit-change-line">
        {auditEntryTitle(entry)} · {siteClock(shownTime(entry), timeZone)}
      </p>
    </li>
  );
}

/** An automation rule's name, which opens the rule (#1494). */
export function RuleLink({
  name,
  entryId,
  ref,
  onOpen,
}: {
  name: string;
  ref?: Ref<HTMLButtonElement>;
  /** The Activity entry it sits in, which Going back (#768) finds it by. */
  entryId?: string;
  onOpen: (link: HTMLElement) => void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the rule opens in the app and has no URL; DESIGN.md names it a link.
    <button
      ref={ref}
      type="button"
      role="link"
      className="rule-way-in"
      data-entry={entryId}
      onClick={(event) => onOpen(event.currentTarget)}
    >
      <span>{name}</span>
    </button>
  );
}

function ActivityTitle({
  entry,
  title,
  onOpenRule,
}: {
  entry: AuditEntryView;
  title: string;
  onOpenRule: ((ruleId: string, link: HTMLElement) => void) | undefined;
}) {
  const { ruleId, actorName } = entry;
  const split = ruleId && onOpenRule ? splitAtName(title, actorName) : null;
  if (!ruleId || !onOpenRule || !split) return <Codes text={title} />;
  const [before, quoted, after] = split;
  return (
    <>
      <Codes text={before} />
      <RuleLink
        name={quoted}
        entryId={entry.id}
        onOpen={(link) => onOpenRule(ruleId, link)}
      />
      <Codes text={after} />
    </>
  );
}

export function ActivityEntry({
  entry,
  timeZone,
  now,
  related,
  note = null,
  link = null,
  onOpenRule,
  brief = false,
}: {
  entry: AuditEntryView;
  timeZone: string;
  now: Date;
  related: boolean;
  note?: string | null;
  /** A decided request on its asset (#764): the title opens the request. */
  link?: { name: string; onOpen: () => void } | null;
  /** Opens the rule in the title, for who may build them; `link` is its name there. */
  onOpenRule?: ((ruleId: string, link: HTMLElement) => void) | undefined;
  /** Names what changed in one line, in place of what each field was and is. */
  brief?: boolean;
}) {
  const title = auditEntryTitle(entry);
  const underGrant = auditUnderGrant(entry);
  const change = brief ? briefChange(entry) : null;
  return (
    <li className="audit-activity-entry">
      <span className="audit-activity-icon" aria-hidden="true">
        <Icon
          id={
            entry.request
              ? STATE_ICON[entry.request.state]
              : entry.created
                ? "plus"
                : (activityIcon[entry.activityKind] ?? "history")
          }
          size={13}
        />
      </span>
      <div className="audit-activity-body">
        <p className="audit-activity-title">
          {link ? (
            // biome-ignore lint/a11y/useSemanticElements: the request view opens in the app and has no URL; #764 names it a link.
            <button
              type="button"
              role="link"
              className="request-way-in"
              aria-label={link.name}
              onClick={link.onOpen}
            >
              {/* One span: the 44px inline-flex link keeps the words together. */}
              <span>
                <Codes text={title} />
              </span>
            </button>
          ) : (
            <ActivityTitle
              entry={entry}
              title={title}
              onOpenRule={onOpenRule}
            />
          )}
        </p>
        {related && entry.code && !title.includes(entry.code) ? (
          <p className="activity-record">
            <span className="activity-code">{entry.code}</span>
            {entry.name && entry.name !== entry.code
              ? ` · ${entry.name} `
              : null}
            {entry.name === entry.code ? null : <WordsBy by={entry.name_by} />}
          </p>
        ) : null}
        {change ? <p className="activity-record is-change">{change}</p> : null}
        <Marks entry={entry} />
        <p className="audit-activity-meta">
          {entry.source === "Integration" ? null : (
            <SourceGlyph source={entry.source} size={12} />
          )}
          <MetaLine entry={entry} timeZone={timeZone} now={now} />
        </p>
        {entry.ai?.line ? (
          <p className="audit-reason">{entry.ai.line}</p>
        ) : null}
        <ProposedBy entry={entry} />
        {underGrant ? <p className="audit-reason">{underGrant}</p> : null}
        {entry.reason ? <p className="audit-reason">“{entry.reason}”</p> : null}
        {brief ? null : <AuditFields entry={entry} expanded />}
        {note ? <p className="audit-activity-note">{note}</p> : null}
      </div>
    </li>
  );
}
