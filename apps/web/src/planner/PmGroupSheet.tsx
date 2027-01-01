import { t } from "@hum/i18n/web";
import {
  type JobConflict,
  type WeekGroupedPmTile,
  weekPmGroupLines,
  weekPmKind,
  weekPmKindText,
  weekPmSheetLines,
} from "@hum/session";
import { type FormEvent, useState } from "react";
import { flushSync } from "react-dom";
import { plannerWeekCopy } from "../planner-week-copy.ts";
import { focusFirstWrong } from "../shell/field-check.ts";
import { Icon } from "../shell/Icon.tsx";
import {
  countedOnceText,
  groupActionText,
  groupNoteText,
  pmIdOf,
  weekPmFormat,
} from "../week-pm-web.ts";
import { OrderStatePill } from "../work-orders/OrderApproval.tsx";
import { workOrdersCopy } from "../work-orders-copy.ts";
import { codeOf, reasonError } from "../work-orders-model.ts";
import { ConflictList } from "./Conflicts.tsx";
import { WeekDialog } from "./WeekLockDialogs.tsx";
import { hoursText, PmKind, READING_ICON } from "./WeekPmTiles.tsx";
import { WeekSheet } from "./WeekSheet.tsx";

/**
 * The opened group (#533): every member with its own due and on-time line.
 * They stay separate work orders; the group moves only while every member
 * is Scheduled.
 */
export function PmGroupSheet({
  tile,
  day,
  place,
  weekStart,
  actions,
  conflicts,
  onClose,
  onOpenOrder,
  onOpenPm,
  onMove,
  onBack,
}: {
  tile: WeekGroupedPmTile;
  day: string;
  /** `Wed 16 · Day shift · Crew A · Lead Dana Reyes`. */
  place: string;
  weekStart: string;
  /** `Back to backlog` and `Move both`: hidden, never disabled. */
  actions: boolean;
  /** Everything its members clash with this week (#1704). */
  conflicts: readonly JobConflict[];
  onClose: (from: HTMLElement | null) => void;
  onOpenOrder: (id: string) => void;
  onOpenPm?: (id: string) => void;
  onMove: () => void;
  onBack: () => void;
}) {
  const count = tile.orders.length;
  const lines = weekPmGroupLines(tile.pms, tile.shared, day, { weekStart });
  const footer = actions ? (
    <div className="wk-row-actions">
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        aria-haspopup="dialog"
        onClick={onBack}
      >
        {t("web.week-pm.backToBacklog")}
      </button>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        aria-haspopup="dialog"
        onClick={onMove}
      >
        {groupActionText("move", count)}
      </button>
    </div>
  ) : undefined;
  return (
    <WeekSheet
      labelledBy="pw-group-title"
      title={weekPmKindText("group", count, true)}
      subtitle={
        <>
          <span className="pw-group-asset">{tile.assetName}</span>
          <span className="pw-group-place">{place}</span>
        </>
      }
      onClose={onClose}
      footer={footer}
    >
      <div className="pw-group-note">
        <div className="pw-card-top">
          {lines ? (
            <span className={`pw-pm-status is-${lines.reading}`}>
              <Icon id={READING_ICON[lines.reading]} size={16} />
              <span>{lines.status}</span>
            </span>
          ) : (
            <span />
          )}
          <span className="pw-hours">{hoursText(tile.hours)}</span>
        </div>
        <p>{groupNoteText(tile.pms, tile.shared, day, weekStart)}</p>
        <p>{countedOnceText(tile.orders.map((o) => o.estimated_hours ?? 0))}</p>
      </div>
      <ConflictList conflicts={conflicts} onOpenOrder={onOpenOrder} />
      <section className="wk-section">
        <h3 className="wk-section-title">
          {t("web.week-pm.workOrders", { count })}
        </h3>
        <ul className="wk-list">
          {tile.orders.map((order, i) => {
            const pm = tile.pms[i];
            const sheet = pm
              ? weekPmSheetLines(pm, weekPmFormat, weekStart)
              : null;
            const pmId = pmIdOf(order);
            return (
              <li key={order.id} className="wk-draft-row pw-group-row">
                <div className="wk-change-title">
                  <span className="hum-tag-id">{codeOf(order)}</span>
                  {pm ? <PmKind text={weekPmKindText(weekPmKind(pm))} /> : null}
                  <span className="wk-figures">
                    {hoursText(order.estimated_hours ?? 0)}
                  </span>
                </div>
                <span className="pw-group-row-title">{order.title}</span>
                <span className="pw-card-status">
                  <OrderStatePill order={order} />
                </span>
                {sheet?.due ? (
                  <span className="pw-pm-reason">{sheet.due}</span>
                ) : null}
                {sheet?.onTime ? (
                  sheet.noForecast ? (
                    <span className="pw-pm-reason pw-pm-none">
                      <Icon id="no-forecast" size={16} />
                      <span>{sheet.onTime}</span>
                    </span>
                  ) : (
                    <span className="pw-pm-reason">{sheet.onTime}</span>
                  )
                ) : null}
                <div className="wk-row-actions">
                  <button
                    type="button"
                    className="wk-link"
                    onClick={() => onOpenOrder(order.id)}
                  >
                    {plannerWeekCopy.openWorkOrder}
                  </button>
                  {pmId && onOpenPm ? (
                    <button
                      type="button"
                      className="wk-link"
                      onClick={() => onOpenPm(pmId)}
                    >
                      {t("web.week-pm.openPm")}
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      <p className="wk-meta">{t("web.week-pm.separate")}</p>
    </WeekSheet>
  );
}

/**
 * Move back (WO rule 24), asked once for the whole group: the one reason
 * goes into each work order's Activity, and a Locked week's changes.
 */
export function MoveBackDialog({
  title,
  body,
  onMove,
  onClose,
}: {
  title: string;
  body: string;
  /** Null when every member moved; otherwise why nothing did. */
  onMove: (reason: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const missing = reasonError(reason);
    flushSync(() => setProblem(missing));
    if (missing) {
      focusFirstWrong(event.currentTarget as HTMLFormElement);
      return;
    }
    setSending(true);
    setFailed(null);
    const why = await onMove(reason.trim());
    setSending(false);
    setFailed(why);
  };
  return (
    <WeekDialog labelledBy="pw-back-title" busy={sending} onClose={onClose}>
      <form onSubmit={submit}>
        <h2
          id="pw-back-title"
          className="hum-type-title-section wk-dialog-title"
        >
          {title}
        </h2>
        <p className="wk-dialog-body">{body}</p>
        <label className="hum-field wk-reason">
          <span className="hum-label">{workOrdersCopy.reason}</span>
          <textarea
            className="hum-input wk-textarea"
            value={reason}
            readOnly={sending}
            maxLength={500}
            aria-invalid={problem !== null}
            aria-describedby={problem ? "pw-back-error" : "pw-back-help"}
            onChange={(e) => {
              setReason(e.target.value);
              if (e.target.value.trim() !== "") setProblem(null);
            }}
          />
          {problem ? (
            <span id="pw-back-error" className="hum-field-error" role="alert">
              {problem}
            </span>
          ) : (
            <span id="pw-back-help" className="hum-field-help">
              {workOrdersCopy.requiresReason}
            </span>
          )}
        </label>
        {failed ? (
          <p className="wk-inline-error" role="alert">
            {failed}
          </p>
        ) : null}
        <div className="wk-dialog-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={sending}
            onClick={onClose}
          >
            {workOrdersCopy.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn"
            aria-busy={sending || undefined}
            disabled={sending}
          >
            {sending ? workOrdersCopy.saving : workOrdersCopy.moveBack}
          </button>
        </div>
      </form>
    </WeekDialog>
  );
}
