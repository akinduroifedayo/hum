import {
  MAX_REJECT_REASON_LENGTH,
  rejectReasonProblem,
  wasNowOf,
} from "@hum/session";
import { type FormEvent, useLayoutEffect, useRef, useState } from "react";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import { conflictsCopy as copy } from "../conflicts-copy.ts";
import {
  acceptLabel,
  acceptsAsNote,
  type RecordFilter,
  type ReviewItem,
  type WhyLateFilter,
  whyLate,
} from "../review-model.ts";
import { Icon } from "../shell/Icon.tsx";

function clock(iso: string | null, timeZone: string): string {
  const time = new Date(iso ?? "");
  if (!Number.isFinite(time.getTime())) return copy.timeUnavailable;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(time);
}

function recordName(item: ReviewItem): string {
  const sent = item.entry.fields.name;
  return (
    item.record?.name ?? (typeof sent === "string" ? sent : copy.newRecord)
  );
}

export function ReviewRows({
  items,
  selected,
  why,
  record,
  onWhy,
  onRecord,
  onSelect,
}: {
  items: ReviewItem[];
  selected: string | null;
  why: WhyLateFilter;
  record: RecordFilter;
  onWhy: (why: WhyLateFilter) => void;
  onRecord: (record: RecordFilter) => void;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="inbox-rows-wrap">
      <div className="review-filters">
        <label className="hum-field">
          <span>{copy.whyLate}</span>
          <select
            className="hum-input"
            value={why}
            onChange={(e) => onWhy(e.target.value as WhyLateFilter)}
          >
            <option value="any">{copy.anyReason}</option>
            <option value="retired">{copy.afterRetired}</option>
            <option value="access_ended">{copy.afterAccessEnded}</option>
            <option value="closed">{copy.afterClosed}</option>
            <option value="cancelled">{copy.afterCancelled}</option>
          </select>
        </label>
        <label className="hum-field">
          <span>{copy.record}</span>
          <select
            className="hum-input"
            value={record}
            onChange={(e) => onRecord(e.target.value as RecordFilter)}
          >
            <option value="any">{copy.anyRecord}</option>
            <option value="asset">{copy.assets}</option>
            <option value="location">{copy.locations}</option>
            <option value="work_order">{copy.workOrders}</option>
          </select>
        </label>
      </div>
      {items.length > 0 ? (
        <>
          <p className="inbox-group">
            {copy.lateEntries}{" "}
            <span className="inbox-count">
              {items.length.toLocaleString("en-GB")}
            </span>
          </p>
          <ul className="inbox-rows">
            {items.map((item) => (
              <li key={item.entry.id}>
                <button
                  type="button"
                  className={`inbox-row${item.entry.id === selected ? " is-selected" : ""}`}
                  aria-current={item.entry.id === selected ? "true" : undefined}
                  onClick={() => onSelect(item.entry.id)}
                >
                  <Icon
                    id={item.entry.table_name === "location" ? "pin" : "cube"}
                    size={16}
                  />
                  <span className="inbox-row-text">
                    {item.record?.code ? (
                      <span className="inbox-code">{item.record.code}</span>
                    ) : null}
                    <span className="inbox-name">{recordName(item)}</span>
                    <span className="inbox-meta">{edited(item)}</span>
                    <span className="late-chip">{copy.lateEntry}</span>
                    <span className="inbox-who">
                      {copy.rowWhy(
                        whyLate(item.entry.late_reason),
                        item.entry.client_name ?? copy.someone,
                      )}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function edited(item: ReviewItem): string {
  const rows = wasNowOf(item.entry);
  if (item.entry.op === "create") return copy.newRecord;
  const first = rows[0];
  if (item.entry.op === "choice" && first) return copy.valuePicked(first.field);
  return rows.length === 1 && first
    ? copy.fieldEdited(first.field)
    : copy.fieldsEdited(rows.length);
}

export function ReviewTimeline({
  item,
  timeZone,
  path,
}: {
  item: ReviewItem;
  timeZone: string;
  path: string;
}) {
  const { entry, retirement } = item;
  const name = entry.client_name ?? copy.someone;
  const made = entry.client_made_at ?? entry.client_received_at;
  const recorded =
    Date.parse(made) > Date.parse(entry.client_received_at)
      ? entry.client_received_at
      : made;
  const timeline = [
    {
      at: recorded,
      title:
        entry.op === "choice"
          ? (entry.client_device === "phone"
              ? copy.pickedOnPhone
              : copy.pickedOnDevice)(name)
          : (entry.client_device === "phone"
              ? copy.editedOnPhone
              : entry.client_device === "web"
                ? copy.editedOnWeb
                : copy.editedOnDevice)(name),
      detail: [entry.client_made_offline ? copy.lateNoSignal : null, path]
        .filter(Boolean)
        .join(" · "),
    },
    {
      at: entry.late_at,
      title:
        entry.late_reason === "retired"
          ? retirement
            ? copy.byRetirer(retirement.actor, recordName(item))
            : copy.assetWasRetired(recordName(item))
          : entry.late_reason === "closed"
            ? copy.workOrderWas(recordName(item), "Closed")
            : entry.late_reason === "cancelled"
              ? copy.workOrderWas(recordName(item), "Cancelled")
              : copy.authorAccessEnded(name),
      detail: retirement?.reason ? `“${retirement.reason}”` : null,
    },
    {
      at: entry.client_received_at,
      title: (entry.op === "choice" ? copy.choiceReceived : copy.editReceived)(
        name,
      ),
      detail: copy.editHeld,
    },
  ];
  return (
    <div className="inbox-rail-body review-rail-body">
      <h3 className="inbox-rail-title">{copy.whyItsLate}</h3>
      <ol className="review-timeline">
        {timeline.map(({ at, title, detail }) => (
          <li key={title}>
            <time dateTime={at} className="inbox-code">
              {clock(at, timeZone)}
            </time>
            <strong>{title}</strong>
            {detail ? <span className="inbox-meta">{detail}</span> : null}
          </li>
        ))}
      </ol>
      <section className="review-timeline-help">
        <h3 className="inbox-rail-title">{copy.lateEntries}</h3>
        <p>{copy.lateEntriesExplained}</p>
      </section>
    </div>
  );
}

export function ReviewSheet({
  item,
  position,
  timeZone,
  path,
  online,
  show,
  onMove,
  onAccept,
  onReject,
  onOpenRecord,
}: {
  item: ReviewItem;
  position: { at: number; total: number };
  timeZone: string;
  path?: string;
  online: boolean;
  show: (value: unknown) => string;
  onMove: (step: number) => void;
  onAccept: () => void;
  onReject: (reason: string) => Promise<boolean>;
  onOpenRecord: (table: string, id: string) => void;
}) {
  const { entry } = item;
  const [rejecting, setRejecting] = useState(false);
  const name = entry.client_name ?? copy.someone;
  const made = entry.client_made_at ?? entry.client_received_at;
  const madeLater =
    Date.parse(made) > Date.parse(entry.client_received_at)
      ? entry.client_received_at
      : made;
  const at = (iso: string | null) => clock(iso, timeZone);
  const rows = wasNowOf(entry);
  const isChoice = entry.op === "choice";
  const picked = isChoice ? rows[0] : undefined;
  const comparison = useRef<HTMLDivElement>(null);
  const comparisonField = picked?.field;
  useLayoutEffect(() => {
    const field = comparison.current;
    if (!comparisonField || !field) return;
    const labels = [
      ...field.querySelectorAll(".review-wasnow-row > span:first-child"),
    ];
    const fit = () => {
      const gap = Number.parseFloat(getComputedStyle(field).columnGap);
      const widest = Math.max(
        ...labels.map((label) => label.getBoundingClientRect().width),
      );
      field.toggleAttribute(
        "data-stacked",
        widest + gap > field.clientWidth * 0.4,
      );
    };
    let frame = 0;
    const resize = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    resize.observe(field);
    for (const label of labels) resize.observe(label);
    fit();
    return () => {
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [comparisonField]);
  const note = acceptsAsNote(item);
  const record = recordName(item);
  const noun = copy.noun(entry.table_name);
  const field = Object.keys(entry.fields)[0];
  const current = item.record?.current_fields;
  const showCurrent =
    entry.op === "choice" &&
    entry.status === "open" &&
    !!field &&
    !!current &&
    Object.hasOwn(current, field);
  const unchanged =
    rows.length === 1 &&
    rows[0] &&
    field &&
    current &&
    Object.hasOwn(current, field)
      ? copy.fieldRemains(rows[0].field, show(current[field]))
      : "";
  const stays =
    item.record?.state === "retired" ? copy.stateRemains(record) : "";
  const rejectHelp = [
    picked ? copy.rejectChoiceEffect : null,
    copy.rejectHelp(name, noun),
  ]
    .filter(Boolean)
    .join(" ");
  const authorNote =
    typeof entry.fields.reason === "string" ? entry.fields.reason : null;
  return (
    <article className="inbox-sheet-body" aria-labelledby={`late-${entry.id}`}>
      <header className="inbox-sheet-head">
        <div className="review-breadcrumb">
          {copy.reviewQueue} <span aria-hidden="true">›</span>{" "}
          <strong>{record}</strong>
        </div>
        <span className="inbox-position">
          {copy.of(position.at, position.total)}
        </span>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => onMove(-1)}
        >
          {copy.previous}
        </button>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => onMove(1)}
        >
          {copy.next}
        </button>
      </header>
      <div className="inbox-record">
        <Icon id={entry.table_name === "location" ? "pin" : "cube"} size={20} />
        <span className="inbox-record-text">
          {item.record?.code ? (
            <span className="inbox-code">{item.record.code}</span>
          ) : null}
          <span className="review-record-name">
            <span className="inbox-name">{record}</span>
            {item.record?.state === "retired" ? (
              <span className="review-retired">{copy.retired}</span>
            ) : null}
          </span>
          {path ? <span className="inbox-meta">{path}</span> : null}
        </span>
        {item.record && entry.table_name !== "request" ? (
          <button
            type="button"
            className="inbox-link"
            onClick={() => onOpenRecord(entry.table_name, entry.record_id)}
          >
            {copy.openRecord(copy.noun(entry.table_name))}
          </button>
        ) : null}
      </div>
      <span className="late-chip">{copy.lateEntry}</span>
      <h2 id={`late-${entry.id}`} className="inbox-sheet-title">
        {entry.late_reason === "retired"
          ? copy.lateTitleRetired(copy.noun(entry.table_name))
          : entry.late_reason === "closed"
            ? copy.lateTitleLocked("Closed")
            : entry.late_reason === "cancelled"
              ? copy.lateTitleLocked("Cancelled")
              : copy.lateTitleAccess(name)}
      </h2>
      <p className="inbox-who-line">
        {picked
          ? copy.lateChoiceBody(
              name,
              show(picked.now),
              at(madeLater),
              at(entry.client_received_at),
              true,
            )
          : copy.lateBody(name, at(madeLater), at(entry.client_received_at))}
      </p>
      <section
        className="review-wasnow"
        data-choice={isChoice ? "" : undefined}
        aria-label={copy.sent}
      >
        {rows.map((row) => {
          const was =
            showCurrent && field && current ? current[field] : row.was;
          const mono =
            /serial|code/i.test(row.field) ||
            typeof was === "number" ||
            typeof row.now === "number";
          return (
            <div
              key={row.field}
              ref={isChoice ? comparison : undefined}
              className="review-wasnow-field"
            >
              <strong>{row.field}</strong>
              <div className="review-wasnow-row">
                <span>{showCurrent ? copy.currentLabel : copy.wasLabel}</span>
                <span className={mono ? "review-value-mono" : undefined}>
                  {was === undefined ? copy.newRecord : show(was)}
                </span>
              </div>
              <div className="review-wasnow-row">
                <span>
                  {entry.op === "choice"
                    ? copy.pickedLabel(name)
                    : copy.nowLabel}
                </span>
                <strong className={mono ? "review-value-mono" : undefined}>
                  {show(row.now)}
                </strong>
              </div>
            </div>
          );
        })}
        {authorNote ? (
          <p className="inbox-meta">
            {copy.authorNote(name)} · “{authorNote}”
          </p>
        ) : null}
      </section>
      {online ? (
        <div className="review-decisions">
          <section className="inbox-card review-decision review-decision-primary">
            <div>
              <h3>{note ? copy.keepNoteTitle : copy.accept}</h3>
              <p>
                {note
                  ? [stays, unchanged, copy.noteHelp(name)]
                      .filter(Boolean)
                      .join(" ")
                  : picked
                    ? copy.acceptChoiceHelp(
                        name,
                        picked.field,
                        show(picked.now),
                      )
                    : copy.acceptHelp(name)}
              </p>
            </div>
            <button type="button" className="hum-btn" onClick={onAccept}>
              {acceptLabel(item)}
            </button>
          </section>
          <section className="inbox-card review-decision">
            <div>
              <h3>{copy.reject}</h3>
              <p>{rejectHelp}</p>
            </div>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => setRejecting(true)}
            >
              {copy.rejectWithReason}
            </button>
          </section>
        </div>
      ) : null}
      <p className="inbox-footer">
        <Icon id="lock" size={14} />
        {copy.reviewFooter(name)}
      </p>
      {rejecting ? (
        <RejectDialog
          name={name}
          record={record}
          choice={!!picked}
          intro={[unchanged, rejectHelp].filter(Boolean).join(" ")}
          onClose={() => setRejecting(false)}
          onReject={onReject}
        />
      ) : null}
    </article>
  );
}

function RejectDialog({
  name,
  record,
  choice,
  intro,
  onClose,
  onReject,
}: {
  name: string;
  record: string;
  choice: boolean;
  intro: string;
  onClose: () => void;
  onReject: (reason: string) => Promise<boolean>;
}) {
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const problem = rejectReasonProblem(reason);
  const error = !tried
    ? null
    : problem === "blank"
      ? copy.rejectProblem
      : problem === "too_long"
        ? copy.rejectTooLong
        : null;
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (problem) return;
    setBusy(true);
    const done = await onReject(reason);
    setBusy(false);
    if (done) onClose();
  };
  return (
    <Modal
      width={480}
      title={(choice ? copy.rejectChoiceTitle : copy.rejectTitle)(name, record)}
      intro={intro}
      busy={busy}
      onClose={onClose}
      onSubmit={(e) => void onSubmit(e)}
      body={
        <Row
          label={`${copy.rejectReason} ${copy.rejectReasonHint(name)}`}
          error={error}
        >
          {(control) => (
            <>
              <textarea
                {...control}
                className="hum-input at-input asset-reason"
                // biome-ignore lint/a11y/noAutofocus: Reject opens a native modal for this required field.
                autoFocus
                maxLength={MAX_REJECT_REASON_LENGTH * 2}
                value={reason}
                disabled={busy}
                onChange={(e) => setReason(e.target.value)}
              />
              <p className="review-reason-count">
                {copy.reasonCount(
                  [...reason.trim()].length,
                  MAX_REJECT_REASON_LENGTH,
                )}
              </p>
            </>
          )}
        </Row>
      }
      note={null}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={onClose}
          >
            {copy.cancel}
          </button>
          <button type="submit" className="hum-btn" disabled={busy}>
            {copy.rejectEntry}
          </button>
        </>
      }
    />
  );
}
