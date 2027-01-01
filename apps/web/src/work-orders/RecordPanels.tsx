import { t } from "@hum/i18n/web";
import {
  type Action,
  dayWithYear,
  directPurchaseCopy,
  hoursText,
  labourCopy,
  labourEstimateText,
  oldClosedDay,
  type Priority,
  purchaseCopy,
  type ReadinessCheckName,
  readinessChoiceOpen,
  siteDayTime,
  siteStepTime,
  stepperOf,
  urgencyLabels,
  type WorkOrder,
  type WorkOrderDetail,
  type WorkSubType,
  workOrderStatusLabels,
  workTypeLine,
} from "@hum/session";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import {
  RecordActivity,
  type RecordActivityState,
} from "../audit/RecordActivity.tsx";
import { FieldMark, OpenClashes } from "../conflicts/FieldReview.tsx";
import {
  closedText,
  finishText,
  hasFinish,
  raisedText,
} from "../imported-work-model.ts";
import { AssetStatePill } from "../locations/AssetStatePill.tsx";
import { ProgramName } from "../people/ProgramBadge.tsx";
import { WordsBy } from "../people/WordsBy.tsx";
import { readinessCopy } from "../readiness-copy.ts";
import {
  checkIcon,
  mayChooseChecks,
  readinessRows,
  unmetReason,
} from "../readiness-model.ts";
import { firstToMark } from "../record-page-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { useUnsavedDraft } from "../unsaved-draft.ts";
import {
  approvalAgainLine,
  approvalCheckLine,
  approvalHolds,
} from "../work-order-approval-model.ts";
import { workOrdersCopy as words } from "../work-orders-copy.ts";
import {
  activityNote,
  codeOf,
  estimatedCostFact,
  type planBlock,
  priorityHeader,
} from "../work-orders-model.ts";
import { OrderApproval } from "./OrderApproval.tsx";
import { finishMark, isLate } from "./queue-groups.ts";
import { finishWords } from "./row-words.ts";
import { StatusPill } from "./WorkOrderStatusPill.tsx";

/** The page title: the name, then code, status, priority and finish. */
export function RecordTitle({
  order,
  detail,
  breakIn,
  timeZone,
  onActivity,
}: {
  order: WorkOrder;
  detail: WorkOrderDetail | null;
  breakIn: boolean;
  timeZone: string;
  onActivity: () => void;
}) {
  const now = new Date();
  const header = priorityHeader(order, timeZone);
  const mark = finishMark(order, now, timeZone);
  return (
    <div className="nq-record-title">
      <h1 className="wo-title" title={order.title} tabIndex={-1}>
        {order.title}
      </h1>
      <p className="nq-record-meta">
        {order.title_by ? (
          <ProgramName
            kind={order.title_by.kind}
            name={order.title_by.agent_name}
          />
        ) : null}
        <span className="nq-code">{codeOf(order)}</span>
        <StatusPill status={order.status} />
        <OrderApproval order={order} />
        <span className={order.priority === 1 ? "is-first" : undefined}>
          {header.chip}
        </span>
        {hasFinish(order) ? (
          <span
            className={isLate(order, now) ? "is-late" : undefined}
            title={header.finish}
          >
            {mark.kind === "late" ? finishWords(mark) : header.finish}
          </span>
        ) : null}
        {order.imported ? <span>{t("web.imported.mark")}</span> : null}
        {order.unplanned ? <span>{t("web.workOrders.unplanned")}</span> : null}
        {breakIn ? <span>{t("web.orderPage.breakIn")}</span> : null}
        {detail ? (
          <FieldMark
            table="work_order"
            id={order.id}
            field="title"
            onOpen={onActivity}
          />
        ) : null}
      </p>
    </div>
  );
}

/** What a booked service still waits for, and the purchase order behind it. */
function BookingLines({
  bookings,
  online,
  onOpenPurchaseOrder,
}: {
  bookings: WorkOrderDetail["service_bookings"];
  online: boolean;
  onOpenPurchaseOrder: ((id: string, allocated: boolean) => void) | undefined;
}) {
  return bookings?.map((booking) => (
    <span className="purchase-stack" key={booking.key}>
      {!booking.dispatched && <span>{directPurchaseCopy.waitingDispatch}</span>}
      {!booking.dated && <span>{directPurchaseCopy.waitingDate}</span>}
      {booking.order_id && online && onOpenPurchaseOrder && (
        <button
          type="button"
          className="wo-link"
          onClick={() =>
            booking.order_id &&
            onOpenPurchaseOrder(booking.order_id, booking.allocated)
          }
        >
          {purchaseCopy.orders}
          {booking.order_code ? (
            <>
              {" · "}
              <span className="wo-code">{booking.order_code}</span>
            </>
          ) : null}
        </button>
      )}
    </span>
  ));
}

/** Start work, on the checks it waits for. */
export interface StartHere {
  action: (describedBy: string | undefined) => ReactNode;
  /** Why it can't be pressed yet, in full, for a screen reader. */
  blockedReason: string | null;
  /** An approval is the reason, which shows beside the button. */
  waitsForApproval: boolean;
}

/** True once work started on the order while its record was on screen. */
export function useJustStarted({ id, status }: WorkOrder): boolean {
  const [seen, setSeen] = useState({ id, status, started: false });
  if (seen.id === id && seen.status === status) return seen.started;
  const started =
    seen.id === id &&
    status === "in_progress" &&
    readinessChoiceOpen(seen.status);
  setSeen({ id, status, started });
  return started;
}

/**
 * The checks a job waits for, each with its reason. Once all are met they
 * fold to one row, and stay a press away.
 */
export function ChecksPanel({
  order,
  startable,
  start,
  note,
  filled,
  bookings,
  onOpenPurchaseOrder,
  may,
  online,
  timeZone,
  currency,
  onMarkMet,
  onSetBack,
  onChooseChecks,
  waitsOn,
  onOpenParts,
  approval,
}: {
  order: WorkOrder;
  /** Starting is this person's next step. */
  startable: boolean;
  start: StartHere | null;
  /** What emergency work says of its approval. */
  note: string | null;
  /** The view has its one filled button elsewhere. */
  filled: boolean;
  bookings: WorkOrderDetail["service_bookings"];
  onOpenPurchaseOrder: ((id: string, allocated: boolean) => void) | undefined;
  may: (action: Action) => boolean;
  online: boolean;
  timeZone: string;
  currency: string;
  onMarkMet: (check: ReadinessCheckName) => void;
  onSetBack: (check: ReadinessCheckName) => void;
  onChooseChecks: () => void;
  waitsOn: Parameters<typeof unmetReason>[1];
  /** Absent when the record has no Parts panel. */
  onOpenParts: (() => void) | undefined;
  /** What the reader can do about a waiting approval, in the Inbox (#1488). */
  approval: { action: "review" | "reassign"; onOpen: () => void } | null;
}) {
  const rows = readinessRows(order, may, timeZone);
  const choose = mayChooseChecks(order, may);
  // The approval is no readiness check: nobody marks it met, and it goes once decided.
  const held = approvalHolds(order);
  const again = approvalAgainLine(order, currency);
  const total = rows.length + Number(held);
  const unmet = rows.filter((row) => !row.met).length + Number(held);
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState(unmet);
  const [folding, setFolding] = useState(false);
  if (last !== unmet) {
    setLast(unmet);
    setFolding(unmet === 0);
    setOpen(false);
  }
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // The pressed button went with its row.
    if (folding && document.activeElement === document.body)
      heading.current?.focus({ preventScroll: true });
  }, [folding]);
  const listId = useId();
  const reasonId = useId();
  if (total === 0 && !choose) return null;
  const waiting = unmet > 0;
  const met = total > 0 && unmet === 0;
  const counted =
    waiting && (order.status === "in_progress" || order.status === "on_hold");
  const headingId = `wo-readiness-${order.id}`;
  const first = firstToMark(
    rows.filter(
      (row) =>
        row.check !== "tools_or_contractor_booked" ||
        order.purchase_services_booked === undefined,
    ),
    filled || (held && approval?.action === "review"),
  );
  return (
    <section
      className={`wo-plan nq-checks${folding ? " is-folding" : ""}`}
      aria-labelledby={headingId}
    >
      <div className="wo-plan-head">
        <h2
          ref={heading}
          id={headingId}
          tabIndex={-1}
          className="hum-type-title-section"
        >
          {met && (startable || order.status === "scheduled") ? (
            <>
              <Icon id="check-circle" size={16} />
              {t("web.orderPage.ready")}
            </>
          ) : waiting && (held || readinessChoiceOpen(order.status)) ? (
            t("web.orderPage.beforeStart")
          ) : counted ? (
            t("web.orderPage.checksNotMet", { count: unmet })
          ) : (
            readinessCopy.heading
          )}
        </h2>
        {total > 0 ? (
          <p
            className={counted && !held ? "sr-only" : "nq-count"}
            aria-live="polite"
          >
            {t("web.orderPage.checksMet", {
              met: total - unmet,
              total,
            })}
          </p>
        ) : null}
        <div className="nq-head-end">
          {met ? (
            <button
              type="button"
              className="nq-link"
              aria-expanded={open}
              aria-controls={open ? listId : undefined}
              onClick={() => setOpen(!open)}
            >
              {open
                ? t("web.orderPage.hideChecks")
                : t("web.orderPage.showChecks")}
            </button>
          ) : null}
          {choose ? (
            <button
              type="button"
              className="nq-link"
              disabled={!online}
              onClick={onChooseChecks}
            >
              {readinessCopy.choose}
            </button>
          ) : null}
          {start?.blockedReason ? (
            <p
              id={reasonId}
              className={start.waitsForApproval ? "wo-held" : "sr-only"}
            >
              {start.blockedReason}
            </p>
          ) : null}
          {start?.action(start.blockedReason ? reasonId : undefined)}
        </div>
      </div>
      {note ? <p className="wo-approval-note">{note}</p> : null}
      {total === 0 ? (
        <p className="nq-none">{t("web.orderPage.noneYet")}</p>
      ) : waiting || open ? (
        <ul id={listId} className="nq-check-list">
          {held ? (
            <li data-met="false">
              <Icon id="approval" size={18} />
              <strong>{t("web.workOrderApproval.check")}</strong>
              <div className="nq-check-why">
                <span className="nq-check-state">
                  {approvalCheckLine(order, timeZone)}
                </span>
                {again ? <span>{again}</span> : null}
              </div>
              {approval ? (
                <button
                  type="button"
                  className={`hum-btn hum-btn--${approval.action === "review" && !filled ? "primary" : "secondary"}`}
                  aria-label={`${approval.action === "review" ? t("web.workOrderApproval.review") : t("web.approvals.reassign")} · ${t("web.workOrderApproval.check")}`}
                  onClick={approval.onOpen}
                >
                  {approval.action === "review"
                    ? t("web.workOrderApproval.review")
                    : t("web.approvals.reassign")}
                </button>
              ) : null}
            </li>
          ) : null}
          {rows.map((row, index) => {
            const marked = Boolean(order.readiness[index]?.marked_at);
            const permit = row.check === "permit_or_lockout";
            const booked =
              row.check === "tools_or_contractor_booked" &&
              order.purchase_services_booked !== undefined;
            return (
              <li key={row.check} data-met={row.met}>
                <Icon id={checkIcon(row.check)} size={18} />
                <strong>{row.label}</strong>
                <div className="nq-check-why">
                  <span
                    className="nq-check-state"
                    title={marked ? undefined : (row.by ?? undefined)}
                  >
                    {row.met ? <Icon id="check-circle" size={14} /> : null}
                    {permit && !row.met && startable
                      ? t("web.record-page.confirmFirst")
                      : row.met
                        ? marked && row.by
                          ? row.by
                          : row.state
                        : unmetReason(row.check, waitsOn)}
                  </span>
                  {row.check === "tools_or_contractor_booked" ? (
                    <BookingLines
                      bookings={bookings}
                      online={online}
                      onOpenPurchaseOrder={onOpenPurchaseOrder}
                    />
                  ) : null}
                  {marked && row.by && !row.met ? <span>{row.by}</span> : null}
                  {row.note ? <span>{row.note}</span> : null}
                </div>
                {row.action && !booked ? (
                  <button
                    type="button"
                    className={`hum-btn hum-btn--${row === first ? "primary" : "secondary"}`}
                    disabled={!online}
                    aria-label={`${row.action === "mark" ? readinessCopy.markMet : readinessCopy.setBack} · ${row.label}`}
                    onClick={() =>
                      row.action === "mark"
                        ? onMarkMet(row.check)
                        : onSetBack(row.check)
                    }
                  >
                    {row.action === "mark"
                      ? readinessCopy.markMet
                      : readinessCopy.setBack}
                  </button>
                ) : row.check === "parts_kitted" && !row.met && onOpenParts ? (
                  <button
                    type="button"
                    className="hum-btn hum-btn--secondary"
                    onClick={onOpenParts}
                  >
                    {t("web.orderPage.openParts")}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

/** The machine or route the job is on, and the last work done there. */
export function MachinePanel({
  children,
  last,
  timeZone,
  onOpen,
}: {
  children: ReactNode;
  last: WorkOrder | null;
  timeZone: string;
  onOpen: (id: string) => void;
}) {
  const headingId = useId();
  return (
    <section className="nq-machine" aria-labelledby={headingId}>
      <h2 id={headingId} className="sr-only">
        {t("web.orderPage.machine")}
      </h2>
      {children}
      {last ? (
        <p className="nq-last-order">
          <Icon id="history" size={16} />
          <span>{t("web.orderPage.lastOrder")}</span>
          <button
            type="button"
            className="nq-link"
            title={last.title}
            onClick={() => onOpen(last.id)}
          >
            <span className="nq-code">{codeOf(last)}</span> {last.title}
          </button>
          <WordsBy by={last.title_by} />
          <span>{closedText(last, timeZone, siteDayTime)}</span>
        </p>
      ) : null}
    </section>
  );
}

export function NeedsSchedule({ children }: { children: ReactNode }) {
  return (
    <span className="wo-needs-schedule">
      <Icon id="warning" size={14} />
      {children}
    </span>
  );
}

function RailValue({
  label,
  children,
  action,
}: {
  label: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className={action ? "nq-fact-actions" : undefined}>
        {action ? <span>{children}</span> : children}
        {action}
      </dd>
    </div>
  );
}

const LATEST = 3;

/** Details and Activity in one column: six facts, then the latest lines. */
export function RecordDetails({
  id,
  record,
  order,
  detail,
  loading,
  schedule,
  given,
  subTypes,
  timeZone,
  currency,
  placeText,
  assetRetired,
  inColumn,
  onEdit,
  onEditEstimate,
  offline,
  onActivity,
}: {
  id: string;
  record: RecordActivityState | null;
  order: WorkOrder;
  detail: WorkOrderDetail | null;
  loading: boolean;
  schedule: ReturnType<typeof planBlock>;
  given: Priority | null;
  subTypes: readonly WorkSubType[];
  timeZone: string;
  currency: string;
  placeText: string;
  assetRetired: boolean;
  inColumn: boolean;
  onEdit: (() => void) | undefined;
  onEditEstimate: (() => void) | undefined;
  offline: boolean;
  onActivity: () => void;
}) {
  const [history, setHistory] = useState(false);
  const [everything, setEverything] = useState(false);
  const [all, setAll] = useState(false);
  const drafts = record?.thread?.drafts;
  const [typed, setTyped] = useState(() => (drafts?.size ?? 0) > 0);
  const [composing, setComposing] = useState(() => drafts?.has("new") ?? false);
  const commentLink = useRef<HTMLButtonElement>(null);
  useUnsavedDraft("record", typed);
  const stepsId = useId();
  const sub = subTypes.find((s) => s.id === order.sub_type_id);
  const mark = (field: string) => (
    <FieldMark
      table="work_order"
      id={order.id}
      field={field}
      onOpen={onActivity}
    />
  );
  const more: { label: string; value: ReactNode }[] = [
    { label: words.with, value: schedule.with },
    {
      label: t("web.orderPage.estimate"),
      value:
        order.estimated_hours === null
          ? words.none
          : hoursText(order.estimated_hours),
    },
    {
      label: words.workType,
      value: (
        <>
          {workTypeLine({ work_type: order.work_type, sub_type_id: null }, [])}
          {mark("work_type")}
        </>
      ),
    },
    ...(sub
      ? [
          {
            label: words.subType,
            value: (
              <>
                {sub.name}
                {mark("sub_type_id")}
              </>
            ),
          },
        ]
      : []),
    { label: words.urgency, value: urgencyLabels[order.urgency] },
    {
      label: order.asset_id ? words.asset : words.location,
      value: (
        <>
          {placeText}
          {assetRetired ? <AssetStatePill state="retired" /> : null}
        </>
      ),
    },
    { label: words.created, value: raisedText(order, timeZone, siteDayTime) },
  ];
  return (
    <section
      id={id}
      className={inColumn ? "nq-details is-column" : "nq-details"}
      aria-label={words.railLabel(codeOf(order))}
    >
      <div className="nq-details-head">
        <h2 className="hum-type-title-section">{words.details}</h2>
        {onEdit ? (
          <button
            type="button"
            className="nq-link"
            disabled={offline}
            onClick={onEdit}
          >
            {words.edit}
          </button>
        ) : null}
      </div>
      <dl className="nq-facts">
        <div>
          <dt>{t("web.orderPage.status")}</dt>
          <dd className="nq-fact-status">
            <span
              title={
                oldClosedDay(order) === null
                  ? undefined
                  : words.since(closedText(order, timeZone, siteDayTime))
              }
            >
              {workOrderStatusLabels[order.status]}
              {order.status === "closed" ? ` · ${words.locked}` : null}
            </span>
            {detail && order.status !== "cancelled" ? (
              <button
                type="button"
                className="nq-link"
                aria-expanded={history}
                aria-controls={history ? stepsId : undefined}
                onClick={() => setHistory(!history)}
              >
                {t("web.job.history")}
              </button>
            ) : null}
          </dd>
          {history && detail ? (
            <dd id={stepsId} className="nq-steps">
              <ol aria-label={words.stepper}>
                {stepperOf(order.status, detail.events, order.imported).map(
                  (step) => (
                    <li
                      key={step.status}
                      className={`is-${step.state}`}
                      aria-current={
                        step.state === "current" ? "step" : undefined
                      }
                    >
                      <span>{workOrderStatusLabels[step.status]}</span>
                      <span>
                        {loading && step.state !== "future"
                          ? ""
                          : step.at
                            ? siteStepTime(step.at, timeZone)
                            : step.old_day
                              ? dayWithYear(step.old_day)
                              : step.old_day === null
                                ? t("web.imported.notInFile")
                                : words.notReached}
                      </span>
                    </li>
                  ),
                )}
              </ol>
            </dd>
          ) : null}
        </div>
        <RailValue label={t("web.orderPage.planned")}>
          {schedule.needsDayAndShift ? (
            <NeedsSchedule>{schedule.dayAndShift}</NeedsSchedule>
          ) : (
            schedule.dayAndShift
          )}
        </RailValue>
        <RailValue label={t("web.orderPage.finishBy")}>
          <span className={isLate(order, new Date()) ? "is-late" : undefined}>
            {finishText(order, timeZone, siteDayTime)}
          </span>
        </RailValue>
        <RailValue label={words.lead}>{schedule.lead}</RailValue>
        <RailValue label={labourCopy.hours}>
          {labourEstimateText(order)}
        </RailValue>
        <RailValue
          label={t("web.estimatedCost.label")}
          action={
            onEditEstimate ? (
              <button
                type="button"
                className="nq-link"
                disabled={offline}
                onClick={onEditEstimate}
              >
                {t("web.estimatedCost.edit")}
              </button>
            ) : null
          }
        >
          {estimatedCostFact(order, currency)}
        </RailValue>
        {everything
          ? more.map((fact) => (
              <RailValue key={fact.label} label={fact.label}>
                {fact.value}
              </RailValue>
            ))
          : null}
      </dl>
      <button
        type="button"
        className="nq-link"
        aria-expanded={everything}
        onClick={() => setEverything(!everything)}
      >
        {everything
          ? t("web.orderPage.fewerFacts")
          : t("web.orderPage.moreFacts", { count: more.length })}
      </button>
      <div className="nq-activity">
        <div className="nq-details-head">
          <h2
            id={`${id}-activity`}
            tabIndex={-1}
            className="hum-type-title-section"
          >
            {t("web.orderPage.activity")}
            {record?.total ? (
              <span className="nq-count">{record.total}</span>
            ) : null}
          </h2>
          {record?.thread?.rows?.viewer.may_comment ? (
            <button
              ref={commentLink}
              type="button"
              className="nq-link"
              aria-expanded={composing}
              disabled={offline}
              onClick={() => setComposing(!composing || typed)}
            >
              {t("web.comments.comment")}
            </button>
          ) : null}
        </div>
        <OpenClashes table="work_order" id={order.id} />
        {record ? (
          <>
            <RecordActivity
              activity={record}
              noteOf={(entry) => activityNote(entry.action, given)}
              requestSource={codeOf(order)}
              limit={all ? undefined : LATEST}
              onUnfold={() => setAll(true)}
              onDraftChange={setTyped}
              composing={composing}
              onComposed={() => {
                setComposing(drafts?.has("new") ?? false);
                setTyped((drafts?.size ?? 0) > 0);
                commentLink.current?.focus();
              }}
            />
            {record.gone ? null : (
              <button
                type="button"
                className="nq-link"
                aria-expanded={all || record.kind !== null}
                onClick={() => {
                  const showing = all || record.kind !== null;
                  if (showing) record.setKind(null);
                  setAll(!showing);
                }}
              >
                {all || record.kind !== null
                  ? t("web.orderPage.lessActivity")
                  : t("web.orderPage.allActivity")}
              </button>
            )}
          </>
        ) : null}
      </div>
    </section>
  );
}
