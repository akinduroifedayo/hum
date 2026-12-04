import {
  MAX_REJECT_REASON_LENGTH,
  rejectReasonProblem,
  wasNowOf,
} from "@hum/session";
import { type FormEvent, useState } from "react";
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

export function ReviewSheet({
  item,
  position,
  timeZone,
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
  const note = acceptsAsNote(item);
  return (
    <article className="inbox-sheet-body" aria-labelledby={`late-${entry.id}`}>
      <header className="inbox-sheet-head">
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
          <span className="inbox-name">{recordName(item)}</span>
        </span>
        {item.record ? (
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
          : copy.lateTitleAccess(name)}
      </h2>
      <p className="inbox-who-line">
        {copy.lateBody(name, at(madeLater), at(entry.client_received_at))}
      </p>
      <section className="review-wasnow" aria-label={copy.sent}>
        <div className="review-wasnow-head">
          <span />
          <span>{copy.wasLabel}</span>
          <span>{copy.nowLabel}</span>
        </div>
        {rows.map((row) => (
          <div key={row.field} className="review-wasnow-row">
            <span className="inbox-meta">{row.field}</span>
            <span className="inbox-value">
              {row.was === undefined ? copy.newRecord : show(row.was)}
            </span>
            <span className="inbox-value">{show(row.now)}</span>
          </div>
        ))}
      </section>
      <section className="review-why">
        <h3 className="inbox-rail-title">{copy.whyItsLate}</h3>
        <ol className="inbox-history">
          <li>
            <span className="inbox-meta">
              {entry.client_made_offline
                ? copy.recordedOffline(at(madeLater))
                : copy.recordedOnDevice(at(madeLater))}
            </span>
          </li>
          <li>
            <span className="inbox-meta">
              {entry.late_reason === "retired"
                ? copy.retiredAt(at(entry.late_at))
                : copy.accessEndedAt(at(entry.late_at))}
            </span>
          </li>
          <li>
            <span className="inbox-meta">
              {copy.receivedByHum(at(entry.client_received_at))}
            </span>
          </li>
        </ol>
      </section>
      {online ? (
        <div className="inbox-cards">
          <section className="inbox-card">
            <p className="inbox-meta">
              {note ? copy.noteHelp : copy.acceptHelp(name)}
            </p>
            <button type="button" className="hum-btn" onClick={onAccept}>
              {acceptLabel(item)}
            </button>
          </section>
          <section className="inbox-card">
            <p className="inbox-meta">{copy.rejectHelp(name)}</p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => setRejecting(true)}
            >
              {copy.reject}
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
          onClose={() => setRejecting(false)}
          onReject={onReject}
        />
      ) : null}
    </article>
  );
}

function RejectDialog({
  name,
  onClose,
  onReject,
}: {
  name: string;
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
      title={copy.rejectTitle}
      intro={copy.rejectHelp(name)}
      busy={busy}
      onClose={onClose}
      onSubmit={(e) => void onSubmit(e)}
      body={
        <Row
          label={`${copy.rejectReason} ${copy.rejectReasonHint(name)}`}
          error={error}
        >
          {(control) => (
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
