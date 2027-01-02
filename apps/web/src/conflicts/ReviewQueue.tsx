import { t } from "@hum/i18n/session";
import {
  creditedWords,
  isApprovalHold,
  isWorkOrderStatus,
  MAX_REJECT_REASON_LENGTH,
  type PartRecharge,
  partRecharge,
  pendingStockReview,
  recheckReview,
  rejectReasonProblem,
  recheckWords as rw,
  WORK_ORDER_ENTRY_TABLES,
  workOrderStatusLabels,
} from "@hum/session";
import {
  type FormEvent,
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Select } from "@/select.tsx";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import { createAssetsApi } from "../assets-api.ts";
import {
  ChipMenu,
  ChipMenuRows,
  MenuOption,
} from "../audit/AuditTrailPage.tsx";
import { conflictsCopy as copy } from "../conflicts-copy.ts";
import { conflictTime as clock } from "../conflicts-model.ts";
import { AssetStatePill } from "../locations/AssetStatePill.tsx";
import { WordsBy } from "../people/WordsBy.tsx";
import {
  acceptLabel,
  acceptsAsNote,
  authorLine,
  comparisonOf,
  isLateCheckpoint,
  lateCheckpointLine,
  lateCheckpointNote,
  openTarget,
  type RecordFilter,
  type ReviewItem,
  type WhyLateFilter,
  whyLate,
} from "../review-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { useFieldCheck } from "../shell/useFieldCheck.ts";
import { useSender } from "../shell/useSender.ts";
import type { IconId } from "../shell-model.ts";
import {
  LateChip,
  NoCode,
  RowSecond,
  SaveProblem,
  SheetHead,
  SheetTitle,
} from "./SheetParts.tsx";

function recordIcon(table: string): IconId {
  if (table === "document_note") return "doc";
  if (table === "checkpoint_result") return "route";
  return table === "location" ? "pin" : table === "work_order" ? "doc" : "cube";
}

const WHY_CHOICES: ReadonlyArray<[WhyLateFilter, string]> = [
  ["any", copy.anyReason],
  ["retired", copy.afterRetired],
  ["access_ended", copy.afterAccessEnded],
  ["closed", copy.afterClosed],
  ["cancelled", copy.afterCancelled],
  ["completed", copy.afterCompleted],
  ["count_discrepancy", copy.countDiscrepancy],
  ["count_timing", copy.countTiming],
  ["count_replayed", copy.countReplayed],
];

const RECORD_CHOICES: ReadonlyArray<[RecordFilter, string]> = [
  ["any", copy.anyRecord],
  ["asset", copy.assets],
  ["location", copy.locations],
  ["work_order", copy.workOrders],
];

/**
 * One filter as the audit trail's chip and menu. The first choice is `any`:
 * the chip reads `All` until something else is picked, and `×` goes back to it.
 */
function FilterChip<T extends string>({
  name,
  value,
  choices,
  onPick,
}: {
  name: string;
  value: T;
  choices: ReadonlyArray<[T, string]>;
  onPick: (value: T) => void;
}) {
  const all = choices[0]?.[0];
  const picked =
    value === all ? null : (choices.find(([v]) => v === value)?.[1] ?? null);
  return (
    <ChipMenu
      label={copy.filterChip(name, picked)}
      name={name}
      active={picked !== null}
      onClear={() => {
        if (all !== undefined) onPick(all);
      }}
      choice="single"
    >
      <ChipMenuRows selected={[value]}>
        {choices.map(([v, label]) => (
          <MenuOption key={v} id={v} label={label} onPick={() => onPick(v)} />
        ))}
      </ChipMenuRows>
    </ChipMenu>
  );
}

function recordName(item: ReviewItem): string {
  const sent =
    item.entry.table_name === "document_note"
      ? item.entry.fields.title
      : item.entry.fields.name;
  return (
    item.record?.name ?? (typeof sent === "string" ? sent : copy.newRecord)
  );
}

/** What was closed or cancelled: the work order, also for one of its checkpoints. */
function lockedName(item: ReviewItem): string {
  const movementOrder = item.record?.current_fields?.work_order_code;
  return (
    (item.entry.table_name === "part_movement" &&
      typeof movementOrder === "string" &&
      movementOrder) ||
    (isLateCheckpoint(item) && item.record?.code) ||
    creditedWords(recordName(item), item.record?.name_by)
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
      <fieldset className="review-filters">
        <legend className="sr-only">{copy.reviewFilters}</legend>
        <FilterChip
          name={copy.whyLate}
          value={why}
          choices={WHY_CHOICES}
          onPick={onWhy}
        />
        <FilterChip
          name={copy.record}
          value={record}
          choices={RECORD_CHOICES}
          onPick={onRecord}
        />
      </fieldset>
      {[
        {
          title: copy.lateEntries,
          group: items.filter(({ entry }) => !isApprovalHold(entry)),
        },
        {
          title: copy.awaitingApproval,
          group: items.filter(({ entry }) => isApprovalHold(entry)),
        },
      ].map(({ title, group }) =>
        group.length > 0 ? (
          <Fragment key={title}>
            <p className="inbox-group">
              {title}{" "}
              <span className="inbox-count">
                {group.length.toLocaleString("en-GB")}
              </span>
            </p>
            <ul className="inbox-rows">
              {group.map((item) => (
                <li key={item.entry.id}>
                  <button
                    type="button"
                    className={`inbox-row${item.entry.id === selected ? " is-selected" : ""}`}
                    aria-current={
                      item.entry.id === selected ? "true" : undefined
                    }
                    data-row-id={item.entry.id}
                    onClick={() => onSelect(item.entry.id)}
                  >
                    <span className="inbox-row-line">
                      <Icon id={recordIcon(item.entry.table_name)} size={16} />
                      {item.record?.code ? (
                        <span className="hum-tag-id is-tray">
                          {item.record.code}
                        </span>
                      ) : (
                        <NoCode table={item.entry.table_name} />
                      )}
                    </span>
                    <span className="inbox-row-text">
                      <span className="inbox-name">{recordName(item)}</span>
                      <WordsBy by={item.record?.name_by} />
                      <RowSecond
                        title={[
                          rowWhat(item),
                          lateLabel(item.entry),
                          rowWho(item),
                        ].join(" · ")}
                      >
                        <span className="inbox-meta">{rowWhat(item)}</span>
                        <LateChip label={lateLabel(item.entry)} />
                        <span className="inbox-who">{rowWho(item)}</span>
                      </RowSecond>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Fragment>
        ) : null,
      )}
    </div>
  );
}

const lateLabel = (entry: ReviewItem["entry"]) =>
  isApprovalHold(entry) ? copy.awaitingApproval : copy.lateEntry;

const inspectionOf = (item: ReviewItem) =>
  recheckReview(item.entry.fields, item.record?.current_fields?.inspection);
const rowWhat = (item: ReviewItem) =>
  inspectionOf(item)?.title ?? rowDescription(item);
const rowDescription = (item: ReviewItem) =>
  item.entry.table_name === "part_movement" ? lockedName(item) : edited(item);

const rowWho = ({ entry }: ReviewItem) =>
  copy.rowWhy(whyLate(entry.late_reason), entry.client_name ?? copy.someone);

function edited(item: ReviewItem): string {
  const rows = comparisonOf(item);
  if (isLateCheckpoint(item) && rows[0]) return String(rows[0].now);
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
          ? entry.table_name === "part_movement" ||
            WORK_ORDER_ENTRY_TABLES.includes(entry.table_name)
            ? copy.workOrderAssetRetired(lockedName(item))
            : retirement
              ? copy.byRetirer(retirement.actor, recordName(item))
              : copy.assetWasRetired(recordName(item))
          : entry.late_reason === "closed"
            ? copy.workOrderWas(lockedName(item), "closed")
            : entry.late_reason === "cancelled"
              ? copy.workOrderWas(lockedName(item), "cancelled")
              : entry.late_reason === "completed"
                ? copy.workOrderCompleted(lockedName(item))
                : entry.late_reason === "count_replayed"
                  ? copy.countReplayed
                  : entry.late_reason === "count_timing"
                    ? copy.countTiming
                    : entry.late_reason === "count_discrepancy"
                      ? copy.countDiscrepancy
                      : copy.authorAccessEnded(name),
      detail: retirement?.reason ? `“${retirement.reason}”` : null,
    },
    {
      at: entry.client_received_at,
      title: (entry.op === "choice" ? copy.choiceReceived : copy.editReceived)(
        name,
      ),
      detail:
        entry.table_name === "part_movement"
          ? t("session.part-issue.stockAwaitingDecision")
          : copy.editHeld,
    },
  ];
  timeline.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const hold = isApprovalHold(entry);
  return (
    <div className="inbox-rail-body review-rail-body">
      <h3 className="inbox-rail-title">
        {hold ? copy.whyApprovalIsNeeded : copy.whyItsLate}
      </h3>
      <ol className="review-timeline">
        {timeline.map(({ at, title, detail }) => (
          <li key={title}>
            <time dateTime={at} className="inbox-time">
              {clock(at, timeZone)}
            </time>
            <strong>{title}</strong>
            {detail ? <span className="inbox-meta">{detail}</span> : null}
          </li>
        ))}
      </ol>
      <section className="review-timeline-help">
        <h3 className="inbox-rail-title">
          {hold ? copy.awaitingApproval : copy.lateEntries}
        </h3>
        <p>
          {!hold
            ? copy.lateEntriesExplained
            : entry.late_reason === "access_ended"
              ? copy.guestAccessEnded
              : copy.approvalNeededExplained}
        </p>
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
  busy = false,
  headless = false,
  problem,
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
  /** A decision is on its way: no second one until its answer. */
  busy?: boolean;
  /** A compact pushed detail: the page draws the `‹ Inbox` header instead. */
  headless?: boolean;
  /** Why the last decision wasn't saved. */
  problem?: string | null;
  show: (value: unknown) => string;
  onMove: (step: number) => void;
  onAccept?: () => void;
  onReject?: (reason: string, recharge?: PartRecharge) => Promise<boolean>;
  onOpenRecord: (table: string, id: string, step?: string) => void;
}) {
  const { entry } = item;
  const [rejecting, setRejecting] = useState(false);
  const inspection = inspectionOf(item);
  const mayReview = !!onAccept && !!onReject;
  const { sending, sends } = useSender(busy);
  const name = entry.client_name ?? copy.someone;
  const made = entry.client_made_at ?? entry.client_received_at;
  const madeLater =
    Date.parse(made) > Date.parse(entry.client_received_at)
      ? entry.client_received_at
      : made;
  const at = (iso: string | null) => clock(iso, timeZone);
  const stock =
    entry.table_name === "part_movement"
      ? pendingStockReview(item.record?.current_fields)
      : null;
  const orderCode = item.record?.current_fields?.work_order_code;
  const stockOrder =
    stock && typeof orderCode === "string"
      ? t("session.part-issue.jobCharge", { code: orderCode })
      : null;
  const stockSummary = stock
    ? [
        stockOrder,
        isWorkOrderStatus(item.record?.state)
          ? workOrderStatusLabels[item.record.state]
          : null,
        t("session.part-issue.stockRecorded"),
        `${stock.movement} · ${stock.quantity}`,
        stock.charge === null ? null : `${stock.chargeLabel} · ${stock.charge}`,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;
  const rows = comparisonOf(item);
  const author = authorLine(item);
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
  const checkpointNote = lateCheckpointNote(item);
  const record = recordName(item);
  const target = openTarget(item);
  const noun = copy.noun(target?.table ?? entry.table_name);
  const field = Object.keys(entry.fields)[0];
  const current = item.record?.current_fields;
  const showCurrent =
    entry.op === "choice" &&
    entry.status === "open" &&
    !!field &&
    !!current &&
    Object.hasOwn(current, field);
  const unchanged =
    !stock &&
    rows.length === 1 &&
    rows[0] &&
    field &&
    current &&
    Object.hasOwn(current, field) &&
    current[field] != null &&
    current[field] !== ""
      ? copy.fieldRemains(rows[0].field, show(current[field]))
      : "";
  const stays =
    item.record?.state === "retired" ? copy.stateRemains(record) : "";
  const rejectHelp = [
    picked ? copy.rejectChoiceEffect : null,
    stock
      ? t("session.part-issue.stockSettlementHelp")
      : copy.rejectHelp(name, noun),
  ]
    .filter(Boolean)
    .join(" ");
  // A skipped checkpoint's reason is already in its own row.
  const authorNote =
    typeof entry.fields.reason === "string" && !isLateCheckpoint(item)
      ? entry.fields.reason
      : null;
  return (
    <article className="inbox-sheet-body" aria-labelledby={`late-${entry.id}`}>
      {headless ? null : (
        <SheetHead
          crumbs={[
            mayReview ? copy.reviewQueue : copy.sentForReview,
            item.record?.code ?? record,
          ]}
          position={position}
          onMove={onMove}
        />
      )}
      <div className="inbox-record">
        <span className="inbox-record-tile" aria-hidden="true">
          <Icon id={recordIcon(entry.table_name)} size={22} />
        </span>
        <span className="inbox-record-text">
          <span className="inbox-record-name review-record-name">
            {item.record?.code ? (
              <span className="hum-tag-id">{item.record.code}</span>
            ) : null}
            <span className="inbox-name">{record}</span>
            <WordsBy by={item.record?.name_by} />
            {item.record?.state === "retired" ||
            (stock && item.record?.asset_retired) ? (
              <AssetStatePill state="retired" />
            ) : null}
          </span>
          {path ? <span className="inbox-meta">{path}</span> : null}
          {target ? (
            <button
              type="button"
              className="inbox-link"
              onClick={() =>
                onOpenRecord(target.table, target.id, inspection?.step)
              }
            >
              {inspection ? rw.step(inspection.number) : copy.openRecord(noun)}
            </button>
          ) : null}
        </span>
      </div>
      {stockSummary ? <p className="inbox-meta">{stockSummary}</p> : null}
      {inspection ? (
        <section className="inbox-card">
          <h3>{inspection.title}</h3>
          <p>{rw.heldText}</p>
          {inspection.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </section>
      ) : null}
      <LateChip label={lateLabel(entry)} />
      <SheetTitle id={`late-${entry.id}`} pushed={headless}>
        {entry.late_reason === "retired"
          ? entry.table_name === "part_movement" ||
            WORK_ORDER_ENTRY_TABLES.includes(entry.table_name)
            ? copy.lateTitleAssetRetired
            : copy.lateTitleRetired(copy.noun(entry.table_name))
          : entry.late_reason === "closed"
            ? copy.lateTitleLocked("closed")
            : entry.late_reason === "cancelled"
              ? copy.lateTitleLocked("cancelled")
              : entry.late_reason === "completed"
                ? copy.lateTitleCompleted(name)
                : entry.late_reason === "count_replayed"
                  ? copy.countReplayed
                  : entry.late_reason === "count_timing"
                    ? copy.countTiming
                    : entry.late_reason === "count_discrepancy"
                      ? copy.countDiscrepancy
                      : copy.lateTitleAccess(name)}
      </SheetTitle>
      <p className="inbox-who-line">
        {picked
          ? copy.lateChoiceBody(
              name,
              show(picked.now),
              at(madeLater),
              at(entry.client_received_at),
              true,
            )
          : entry.table_name === "part_movement"
            ? t("session.part-issue.stockArrival", {
                name,
                made: at(madeLater),
                received: at(entry.client_received_at),
              })
            : (lateCheckpointLine(item, timeZone) ??
              copy.lateBody(name, at(madeLater), at(entry.client_received_at)))}
      </p>
      {rows.length > 0 || author || authorNote ? (
        <section
          className="review-wasnow"
          data-choice={isChoice ? "" : undefined}
          aria-label={copy.sent}
        >
          {rows.map((row) => {
            const was =
              showCurrent && field && current ? current[field] : row.was;
            const mono = /serial|code/i.test(row.field);
            return (
              <div
                key={row.field}
                ref={isChoice ? comparison : undefined}
                className="review-wasnow-field"
              >
                <strong>{row.field}</strong>
                {!showCurrent && (was === null || was === "") ? null : (
                  <div className="review-wasnow-row">
                    <span>
                      {showCurrent ? copy.currentLabel : copy.wasLabel}
                    </span>
                    <span className={mono ? "review-value-mono" : undefined}>
                      {was === undefined ? copy.newRecord : show(was)}
                    </span>
                  </div>
                )}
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
          {author ? <p className="inbox-meta">{author}</p> : null}
          {authorNote ? (
            <p className="inbox-meta">
              {copy.authorNote(name)} · “{authorNote}”
            </p>
          ) : null}
        </section>
      ) : null}
      <SaveProblem text={rejecting ? null : problem} />
      {online && mayReview ? (
        <div className="review-decisions">
          {inspection ? <h3>{rw.decision}</h3> : null}
          <section className="inbox-card review-decision">
            <div>
              <h3>
                {note && !checkpointNote ? copy.keepNoteTitle : copy.accept}
              </h3>
              <p>
                {inspection?.accept ??
                  checkpointNote ??
                  (note
                    ? [stays, unchanged, copy.noteHelp(name)]
                        .filter(Boolean)
                        .join(" ")
                    : picked
                      ? copy.acceptChoiceHelp(
                          name,
                          picked.field,
                          show(picked.now),
                        )
                      : entry.table_name === "part_movement"
                        ? t("session.part-issue.acceptStockHelp")
                        : copy.acceptHelp(name))}
              </p>
            </div>
            <button
              type="button"
              className="hum-btn"
              disabled={busy}
              aria-busy={sending || undefined}
              onClick={(event) => {
                sends(event.currentTarget);
                onAccept?.();
              }}
            >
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
              disabled={busy}
              onClick={() => setRejecting(true)}
            >
              {copy.rejectWithReason}
            </button>
          </section>
        </div>
      ) : null}
      <p className="inbox-footer">
        <Icon id="lock" size={14} />
        {mayReview ? copy.reviewFooter(name) : copy.sentFooter}
      </p>
      {mayReview && rejecting ? (
        <RejectDialog
          recheck={entry.table_name === "checklist_finding_recheck"}
          name={name}
          record={record}
          choice={!!picked}
          intro={[
            inspection?.title,
            stock && record,
            stockSummary,
            unchanged,
            inspection ? rw.rejectEffect : rejectHelp,
          ]
            .filter(Boolean)
            .join(" ")}
          unsaved={problem}
          onClose={() => setRejecting(false)}
          onReject={onReject}
          stockTargetLabel={stock?.targetLabel}
          movementSite={
            entry.table_name === "part_movement" ? entry.site_id : undefined
          }
        />
      ) : null}
    </article>
  );
}

function RejectDialog({
  recheck,
  name,
  record,
  choice,
  intro,
  movementSite,
  stockTargetLabel,
  unsaved,
  onClose,
  onReject,
}: {
  name: string;
  record: string;
  choice: boolean;
  intro: string;
  recheck: boolean;
  movementSite: string | undefined;
  stockTargetLabel?: string;
  unsaved: string | null | undefined;
  onClose: () => void;
  onReject: (reason: string, recharge?: PartRecharge) => Promise<boolean>;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [target, setTarget] = useState<"asset" | "centre" | "">("");
  const [targetName, setTargetName] = useState("");
  const [assets, setAssets] = useState<readonly { id: string; name: string }[]>(
    [],
  );
  useEffect(() => {
    if (!movementSite) return;
    let active = true;
    void createAssetsApi()
      .list(movementSite)
      .then((answer) => {
        if (active && answer.ok)
          setAssets(
            answer.value.assets.filter(({ state }) => state !== "retired"),
          );
      });
    return () => {
      active = false;
    };
  }, [movementSite]);
  const recharge =
    movementSite && target ? partRecharge(target, targetName) : null;
  const chargeError =
    movementSite && !recharge
      ? t("session.part-issue.rechargeRequired")
      : undefined;
  const reasonProblem = rejectReasonProblem(reason);
  const { problems, leave, askAll } = useFieldCheck({
    reason:
      reasonProblem === "blank"
        ? copy.rejectProblem
        : reasonProblem === "too_long"
          ? copy.rejectTooLong
          : undefined,
    target: target ? undefined : chargeError,
    name: target ? chargeError : undefined,
  });
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (askAll()) return;
    setBusy(true);
    setFailed(false);
    const done = await onReject(reason, recharge ?? undefined);
    setBusy(false);
    if (done) onClose();
    else setFailed(true);
  };
  return (
    <Modal
      width={480}
      title={
        recheck
          ? rw.reject
          : (choice ? copy.rejectChoiceTitle : copy.rejectTitle)(name, record)
      }
      intro={recheck ? [intro, rw.audit, rw.sees(name)].join(" ") : intro}
      busy={busy}
      onClose={onClose}
      onSubmit={(e) => void onSubmit(e)}
      body={
        <>
          <Row
            label={
              recheck
                ? rw.reason
                : `${copy.rejectReason} ${copy.rejectReasonHint(name)}`
            }
            error={problems.reason}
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
                  onBlur={(e) => leave("reason", e, reason)}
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
          {movementSite && (
            <>
              <Row
                label={
                  stockTargetLabel ?? t("session.part-issue.rechargeTarget")
                }
                error={problems.target}
              >
                {(control) => (
                  <Select
                    {...control}
                    className="hum-input at-input"
                    value={target}
                    disabled={busy}
                    onChange={(event) => {
                      setTarget(
                        event.target.value === "asset" ||
                          event.target.value === "centre"
                          ? event.target.value
                          : "",
                      );
                      setTargetName("");
                    }}
                  >
                    <option value="">{t("session.part-issue.choose")}</option>
                    <option value="asset">
                      {t("session.part-issue.asset")}
                    </option>
                    <option value="centre">
                      {t("session.part-issue.centre")}
                    </option>
                  </Select>
                )}
              </Row>
              {target === "asset" ? (
                <Row
                  label={t("session.part-issue.asset")}
                  error={problems.name}
                >
                  {(control) => (
                    <Select
                      {...control}
                      className="hum-input at-input"
                      value={targetName}
                      disabled={busy}
                      onChange={(event) => setTargetName(event.target.value)}
                    >
                      <option value="">{t("session.part-issue.choose")}</option>
                      {assets.map(({ id, name }) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Row>
              ) : target === "centre" ? (
                <Row
                  label={t("session.part-issue.centre")}
                  error={problems.name}
                >
                  {(control) => (
                    <input
                      {...control}
                      className="hum-input at-input"
                      maxLength={120}
                      value={targetName}
                      disabled={busy}
                      onChange={(event) => setTargetName(event.target.value)}
                    />
                  )}
                </Row>
              ) : null}
            </>
          )}
          <SaveProblem text={failed ? unsaved : null} />
        </>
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
          <button
            type="submit"
            className="hum-btn"
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {copy.rejectEntry}
          </button>
        </>
      }
    />
  );
}
