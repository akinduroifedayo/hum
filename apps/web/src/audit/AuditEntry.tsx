import {
  auditDisplayFields,
  auditEntryTitle,
  auditMonoValue,
} from "@hum/session";
import { useState } from "react";
import type { AuditEntryView, AuditField, AuditSource } from "../audit-api.ts";
import { auditCopy as words } from "../audit-copy.ts";
import {
  changeSummary,
  isLongValue,
  isPerson,
  shortWhen,
  shownTime,
  valueText,
  whoLine,
} from "../audit-model.ts";
import { Icon } from "../shell/Icon.tsx";
import type { IconId } from "../shell-model.ts";

// One entry anatomy for the site trail and every record's Activity
// (Foundation rule 13, DESIGN.md "Two surfaces, one entry anatomy").

const sourceIcon: Record<Exclude<AuditSource, "Person">, IconId> = {
  Hum: "brand",
  Import: "source-import",
  "Sensor feed": "source-sensor",
  Agent: "source-agent",
};

/** An automatic source's line glyph; a person has none (never drawn as a person). */
export function SourceGlyph({
  source,
  size = 14,
}: {
  source: AuditSource;
  size?: number;
}) {
  return source === "Person" ? null : (
    <Icon id={sourceIcon[source]} size={size} />
  );
}

export function SourceTile({ source }: { source: AuditSource }) {
  return (
    <span className="audit-source-tile" aria-hidden="true">
      <SourceGlyph source={source} size={16} />
    </span>
  );
}

/** `Made offline` and `Company-wide`: neutral chips, never signal colours. */
export function Marks({ entry }: { entry: AuditEntryView }) {
  if (!entry.offline && !entry.companyWide) return null;
  return (
    <span className="audit-marks">
      {entry.offline ? (
        <span className="audit-mark">
          <Icon id="phone" size={10} />
          {words.madeOffline}
        </span>
      ) : null}
      {entry.companyWide ? (
        <span className="audit-mark">{words.companyWide}</span>
      ) : null}
    </span>
  );
}

function Value({
  name,
  value,
  strong,
}: {
  name: string;
  value: string | null;
  strong: boolean;
}) {
  const [full, setFull] = useState(false);
  const shown = valueText(value);
  if (shown.empty) return <span className="audit-empty">{words.empty}</span>;
  const long = isLongValue(shown.text);
  return (
    <>
      <span
        className={`audit-value${auditMonoValue(name, shown.text) ? " is-mono" : ""}${strong ? " is-now" : ""}${long && !full ? " is-clamped" : ""}`}
      >
        {shown.text}
      </span>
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
 * Was / Now, each field under its label when there are several. A clash
 * names its field over `Already in Hum` / `Entered` at equal weight. Never
 * red and green.
 */
export function WasNow({
  fields,
  clash = false,
}: {
  fields: readonly AuditField[];
  clash?: boolean;
}) {
  if (fields.length === 0) return null;
  const labelled = clash || fields.length > 1;
  return (
    <div className={`audit-wasnow${clash ? " is-clash" : ""}`}>
      {fields.map((field) => (
        <div
          key={JSON.stringify([field.name, field.before, field.after])}
          className="audit-wasnow-field"
        >
          {labelled ? <p className="audit-field-label">{field.name}</p> : null}
          <dl>
            <div>
              <dt>{clash ? words.alreadyInHum : words.was}</dt>
              <dd>
                <Value name={field.name} value={field.before} strong={clash} />
              </dd>
            </div>
            <div>
              <dt>{clash ? words.entered : words.now}</dt>
              <dd>
                <Value name={field.name} value={field.after} strong />
              </dd>
            </div>
          </dl>
        </div>
      ))}
    </div>
  );
}

/** The table row's one line: `old → new`, the old value muted, then any hidden fields. */
export function InlineChange({ entry }: { entry: AuditEntryView }) {
  const { field, more } = changeSummary({
    ...entry,
    fields: [...auditDisplayFields(entry)],
  });
  if (!field) return <span>{words.noChangeValues}</span>;
  const before = valueText(field.before);
  const after = valueText(field.after);
  return (
    <span className="audit-inline">
      <span className="audit-inline-line">
        {entry.clash ? (
          <span className="sr-only">{words.alreadyInHum} </span>
        ) : null}
        {before.empty ? (
          <span className="audit-empty">{words.empty}</span>
        ) : (
          <span
            className={`${entry.clash ? "audit-inline-now" : "audit-inline-was"}${auditMonoValue(field.name, before.text) ? " is-mono" : ""}`}
          >
            {before.text}
          </span>
        )}
        <span aria-hidden="true">{entry.clash ? " · " : " → "}</span>
        <span className="sr-only">
          , {entry.clash ? words.entered : words.now}{" "}
        </span>
        {after.empty ? (
          <span className="audit-empty">{words.empty}</span>
        ) : (
          <span
            className={`audit-inline-now${auditMonoValue(field.name, after.text) ? " is-mono" : ""}`}
          >
            {after.text}
          </span>
        )}
      </span>
      {more ? <span className="audit-inline-more">{more}</span> : null}
    </span>
  );
}

const activityIcon: Record<string, IconId> = {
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

/** `<Name>, <Role> · <time>`, or `Sensor feed · <name> · 08:05` for an automatic source. */
export function metaLine(
  entry: AuditEntryView,
  timeZone: string,
  now: Date,
): string {
  const when = shortWhen(shownTime(entry), timeZone, now);
  return isPerson(entry)
    ? `${whoLine(entry)} · ${when}`
    : entry.source === "Hum"
      ? `Hum · ${when}`
      : `${entry.source} · ${entry.actorName} · ${when}`;
}

/** The record Activity entry: tray circle, title, marks, meta line, reason, Was/Now. */
export function ActivityEntry({
  entry,
  timeZone,
  now,
  note = null,
}: {
  entry: AuditEntryView;
  timeZone: string;
  now: Date;
  note?: string | null;
}) {
  return (
    <li className="audit-activity-entry">
      <span className="audit-activity-icon" aria-hidden="true">
        <Icon
          id={
            entry.created
              ? "plus"
              : (activityIcon[entry.activityKind] ?? "history")
          }
          size={13}
        />
      </span>
      <div className="audit-activity-body">
        <p className="audit-activity-title">{auditEntryTitle(entry)}</p>
        <Marks entry={entry} />
        <p className="audit-activity-meta">
          <SourceGlyph source={entry.source} size={12} />
          {metaLine(entry, timeZone, now)}
        </p>
        {entry.reason ? <p className="audit-reason">“{entry.reason}”</p> : null}
        <WasNow fields={auditDisplayFields(entry)} clash={entry.clash} />
        {note ? <p className="audit-activity-note">{note}</p> : null}
      </div>
    </li>
  );
}
