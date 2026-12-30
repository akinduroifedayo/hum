import { t } from "@hum/i18n/web";
import {
  type BacklogCard,
  type BacklogPmGroup,
  type ConflictKind,
  conflictWord,
  weekConflictWords as conflictWords,
  creditedWords,
  estimateText,
  type JobConflict,
  type ReadinessCheckName,
  readinessCheckLabels,
  readinessChecks,
  type WeekGroupedPmTile,
  type WeekPmLines,
  type WeekPmReading,
  type WeekSingleTile,
  type WeekTile as WeekTileData,
  type WorkType,
  weekPmCardLines,
  weekPmGroupLines,
  weekPmKind,
  weekPmKindText,
  weekPmLines,
  weekPmMemberDue,
  weekPmSharedText,
  workTypeLabels,
} from "@hum/session";
import { iconSize } from "@hum/tokens";
import { type DragEvent, useContext, useState } from "react";
import { WordsBy } from "../people/WordsBy.tsx";
import { plannerWeekCopy as words } from "../planner-week-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import type { IconId } from "../shell-model.ts";
import {
  groupActionText,
  groupTileName,
  pmTileName,
  weekPmFormat,
} from "../week-pm-web.ts";
import {
  type ApprovalMark,
  approvalMark,
  approvalMarkOf,
} from "../work-order-approval-model.ts";
import {
  ApprovalWords,
  OrderStatePill,
} from "../work-orders/OrderApproval.tsx";
import { codeOf } from "../work-orders-model.ts";
import { BreakInMarker } from "./BreakIn.tsx";
import { ConflictCheck, ConflictList, WithConflicts } from "./Conflicts.tsx";

/**
 * The week's tiles and Backlog cards, shared by the grid and the day agenda
 * (#150). The head names the kind: the PM kind, or the work type on other
 * work. Only a PM carries an on-time reading (#533).
 */

export const READING_ICON: Record<WeekPmReading, IconId> = {
  on_time: "status-complete",
  early: "early",
  late: "late",
};

export const hoursText = estimateText;

/** The two reading lines: the status in its colour, then the reason muted. */
export function PmReading({
  reading,
  status,
  reason,
  noForecast,
}: {
  reading: WeekPmReading | null;
  status: string | null;
  reason: string;
  noForecast: boolean;
}) {
  return (
    <div className="pw-pm-reading">
      {reading && status ? (
        <span className={`pw-pm-status is-${reading}`}>
          <Icon id={READING_ICON[reading]} size={iconSize.compact} />
          <span>{status}</span>
        </span>
      ) : null}
      <NoForecastOr noForecast={noForecast} text={reason} />
    </div>
  );
}

/** The muted reason line; with no forecast it leads with its own icon, never amber. */
function NoForecastOr({
  noForecast,
  text,
}: {
  noForecast: boolean;
  text: string;
}) {
  return noForecast ? (
    <span className="pw-pm-reason pw-pm-none">
      <Icon id="no-forecast" size={iconSize.compact} />
      <span>{text}</span>
    </span>
  ) : (
    <span className="pw-pm-reason">{text}</span>
  );
}

function readinessText(labels: readonly string[]) {
  return labels.length ? `${words.notReady} · ${labels.join(", ")}` : undefined;
}

const permitFirst: readonly ReadinessCheckName[] = [
  "permit_or_lockout",
  ...readinessChecks,
];

/** The one check a narrow place names, permit or lockout first, and how many more. */
function firstCheck(
  labels: readonly string[],
  names: Record<ReadinessCheckName, string>,
) {
  const check = permitFirst.find((each) =>
    labels.includes(readinessCheckLabels[each]),
  );
  const first = check ? names[check] : labels[0];
  return labels.length > 1 ? `${first} +${labels.length - 1}` : first;
}

function NotReady({ labels }: { labels: readonly string[] }) {
  return (
    <div className="pw-not-ready">
      <Icon id="warning" size={iconSize.compact} />
      <span className="pw-checks-full">{readinessText(labels)}</span>
      <span className="pw-checks-short">
        {words.notReady}
        <span>{firstCheck(labels, readinessCheckLabels)}</span>
      </span>
    </div>
  );
}

/** A PM kind's head: `PM`, `Route PM`, `Meter PM`, `2 PMs`, with its icon. */
export function PmKind({ text }: { text: string }) {
  return (
    <span className="pw-pm-kind">
      <Icon id="pm-schedule" size={iconSize.compact} />
      <span>{text}</span>
    </span>
  );
}

function WorkKind({ type }: { type: WorkType }) {
  return <span className="pw-pm-kind">{workTypeLabels[type]}</span>;
}

/** A name whose codes, such as `GP-401`, don't break at their hyphen. */
function BlockName({ text }: { text: string }) {
  return (
    <span className="pw-block-name">
      {text.split(/(\S*-\d\S*)/).map((part, at) =>
        at % 2 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed text
          <span key={at} className="pw-code">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </span>
  );
}

/**
 * The one mark a compact block carries. The first that applies wins:
 * break-in, an approval that stops the start, not ready, the week's conflict
 * (#1704), late where it sits, then the PM's kind. Not ready is one short word
 * beside the warning, and is read out in full.
 */
function blockMark({
  isBreakIn = false,
  approval,
  unmetLabels,
  conflict,
  lines,
  kind,
}: {
  isBreakIn?: boolean;
  approval: ApprovalMark | null;
  unmetLabels: readonly string[];
  conflict: ConflictKind | null;
  lines: Pick<WeekPmLines, "reading" | "status"> | null;
  kind?: string | null;
}) {
  if (isBreakIn) return <BreakInMarker />;
  if (approval?.tone === "waiting")
    return (
      <span className="pw-block-mark is-amber">
        <Icon id="approval" size={iconSize.compact} />
        <span aria-hidden="true">{t("web.workOrderApproval.short")}</span>
        <span className="sr-only">{approval.spoken}</span>
      </span>
    );
  if (unmetLabels.length)
    return (
      <span className="pw-block-mark is-amber">
        <Icon id="warning" size={iconSize.compact} />
        <span aria-hidden="true">
          {firstCheck(unmetLabels, words.shortChecks)}
        </span>
        <span className="sr-only">
          {words.notReadyChecks(unmetLabels.join(", "))}
        </span>
      </span>
    );
  if (conflict)
    return (
      <span className="pw-block-mark is-amber">
        <Icon id="warning" size={iconSize.compact} />
        <span>{conflictWord(conflict)}</span>
      </span>
    );
  if (lines?.reading === "late")
    return (
      <span className="pw-block-mark is-amber">
        <Icon id={READING_ICON.late} size={iconSize.compact} />
        <span>{lines.status}</span>
      </span>
    );
  return kind ? (
    <span className="pw-block-mark">
      <Icon id="pm-schedule" size={iconSize.compact} />
      <span>{kind}</span>
    </span>
  ) : null;
}

/**
 * The mark's place in a block. A conflict that comes or goes late takes the
 * room of the mark drawn first, on one line, so no block under it moves
 * (#1704). While nothing is known, a block with no other mark says so.
 */
function BlockMark(mark: Parameters<typeof blockMark>[0]) {
  const { pending, late } = useContext(ConflictCheck);
  const [settled, settle] = useState(mark.conflict);
  if (!late && settled !== mark.conflict) settle(mark.conflict);
  const drawn = blockMark(mark);
  // What outranks a conflict stays, whatever the check finds.
  if (
    mark.isBreakIn ||
    mark.approval?.tone === "waiting" ||
    mark.unmetLabels.length
  )
    return drawn;
  const first = blockMark({ ...mark, conflict: settled });
  if (late && settled !== mark.conflict)
    return (
      <span
        className={`pw-block-late${first ? " is-over" : ""}`}
        title={mark.conflict ? conflictWord(mark.conflict) : undefined}
      >
        {first ? (
          <span className="pw-block-held" aria-hidden="true">
            {first}
          </span>
        ) : null}
        {drawn}
      </span>
    );
  if (pending && !drawn)
    return (
      <span className="pw-block-late">
        <span className="pw-block-mark pw-check-wait">
          {conflictWords.checkingMark()}
        </span>
      </span>
    );
  return drawn;
}

/**
 * One piece of work inside a shift of the week view. It is part of the shift's
 * button, so it is text only: no focus, no drag, and a height set by its words
 * and never by its hours.
 */
export function WeekBlock({
  tile,
  day,
  weekStart,
  isBreakIn,
  conflict = null,
}: {
  tile: WeekTileData;
  day: string;
  weekStart: string;
  isBreakIn: boolean;
  /** The surest conflict it is in; the full tile lists them all. */
  conflict?: ConflictKind | null;
}) {
  if (tile.kind === "pm_group")
    return (
      <span className="pw-block is-pm-group">
        <span className="pw-block-kind">
          {weekPmKindText("group", tile.orders.length)}
        </span>
        <BlockName text={tile.assetName} />
        <span className="pw-block-line">
          <span className="pw-hours">{hoursText(tile.hours)}</span>
          <BlockMark
            approval={approvalMarkOf(tile.orders)}
            unmetLabels={tile.unmetLabels}
            conflict={conflict}
            lines={weekPmGroupLines(tile.pms, tile.shared, day, { weekStart })}
          />
        </span>
      </span>
    );
  const pm = tile.pm;
  return (
    <span className="pw-block">
      <BlockName text={tile.order.title} />
      <WordsBy by={tile.order.title_by} />
      <span className="pw-block-line">
        <span className="pw-hours">{hoursText(tile.hours)}</span>
        <BlockMark
          isBreakIn={isBreakIn}
          approval={approvalMark(tile.order)}
          unmetLabels={tile.unmetLabels}
          conflict={conflict}
          lines={pm ? weekPmLines(pm, day, { weekStart }) : null}
          kind={pm ? weekPmKindText(weekPmKind(pm)) : null}
        />
      </span>
    </span>
  );
}

export interface TileDrag {
  draggable: boolean;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
}

export function WeekTile({
  tile,
  day,
  weekStart,
  breakInName,
  hoverTitle,
  dragging,
  drag,
  conflicts = [],
  onOpenOrder,
  onOpen,
}: {
  tile: WeekSingleTile;
  day: string;
  weekStart: string;
  /** The break-in name, when this tile is break-in work (#175). */
  breakInName: string | null;
  /** The grid shows the ID and title on hover; the agenda doesn't. */
  hoverTitle?: boolean;
  /** This tile is the one being dragged. */
  dragging?: boolean;
  drag?: TileDrag;
  /** Everything it clashes with this week (#1704). */
  conflicts?: readonly JobConflict[];
  /** Opens an affected job. */
  onOpenOrder: (id: string) => void;
  onOpen: () => void;
}) {
  const code = codeOf(tile.order);
  const pm = tile.pm;
  const lines = pm ? weekPmLines(pm, day, { weekStart }) : null;
  const kind = pm ? weekPmKindText(weekPmKind(pm)) : null;
  const approval = approvalMark(tile.order);
  const name =
    breakInName ??
    (pm && lines && kind
      ? pmTileName({
          kind,
          title: tile.order.title,
          code,
          hours: tile.hours,
          status: lines.status,
          reason: lines.reason,
        })
      : undefined);
  return (
    <WithConflicts conflicts={conflicts} onOpenOrder={onOpenOrder}>
      <button
        type="button"
        className="pw-tile"
        data-dragging={dragging || undefined}
        title={
          hoverTitle
            ? `${code} · ${creditedWords(tile.order.title, tile.order.title_by)}${approval ? ` · ${approval.spoken}` : ""}${tile.ready ? "" : ` · ${words.notReady}: ${tile.unmetLabels.join(", ")}`}`
            : undefined
        }
        aria-description={
          [name, approval?.spoken, readinessText(tile.unmetLabels)]
            .filter(Boolean)
            .join(", ") || undefined
        }
        {...(drag ?? {})}
        onClick={onOpen}
      >
        <div className="pw-card-top">
          {kind ? (
            <PmKind text={kind} />
          ) : (
            <WorkKind type={tile.order.work_type} />
          )}
          <span className="pw-hours">{hoursText(tile.hours)}</span>
        </div>
        <span className="pw-tile-title">{tile.order.title}</span>
        <WordsBy by={tile.order.title_by} />
        <span className="pw-pm-id">{code}</span>
        {breakInName ? <BreakInMarker /> : null}
        {approval ? (
          <ApprovalWords mark={approval} className="pw-approval" />
        ) : null}
        {!tile.ready ? <NotReady labels={tile.unmetLabels} /> : null}
        {lines ? <PmReading {...lines} /> : null}
      </button>
    </WithConflicts>
  );
}

/**
 * PM work orders on one asset, placed together: one tile (PM rule 6). The
 * narrow agenda draws it as a full-width card with every member and its
 * own `Open both work orders`.
 */
export function WeekGroupTile({
  tile,
  day,
  weekStart,
  agenda,
  conflicts = [],
  onOpenOrder,
  onOpen,
}: {
  tile: WeekGroupedPmTile;
  day: string;
  weekStart: string;
  agenda?: boolean;
  /** Everything its members clash with this week (#1704). */
  conflicts?: readonly JobConflict[];
  onOpenOrder: (id: string) => void;
  onOpen: (trigger: HTMLElement) => void;
}) {
  const count = tile.orders.length;
  const lines = weekPmGroupLines(tile.pms, tile.shared, day, { weekStart });
  const reason = lines?.reason ?? weekPmSharedText(tile.shared, { weekStart });
  // Two show whole; from three the tile shows the first and how many more.
  const shown = agenda || count === 2 ? tile.orders : tile.orders.slice(0, 1);
  const approval = approvalMarkOf(tile.orders);
  const waits =
    [approval?.spoken, readinessText(tile.unmetLabels)]
      .filter(Boolean)
      .join(", ") || undefined;
  const body = (
    <>
      <div className="pw-card-top">
        <PmKind text={weekPmKindText("group", count, agenda)} />
        <span className="pw-hours">{hoursText(tile.hours)}</span>
      </div>
      <span className="pw-tile-title">{tile.assetName}</span>
      {shown.map((order) => (
        <span key={order.id} className="pw-pm-member">
          <span className="pw-pm-member-title">{order.title}</span>
          <span className="pw-pm-id pw-pm-member-line">
            <span>{codeOf(order)}</span>
            <span>{hoursText(order.estimated_hours ?? 0)}</span>
          </span>
        </span>
      ))}
      {count > shown.length ? (
        <span className="pw-pm-more">
          {t("web.week-pm.more", { count: count - shown.length })}
        </span>
      ) : null}
      {approval ? (
        <ApprovalWords mark={approval} className="pw-approval" />
      ) : null}
      {!tile.ready ? <NotReady labels={tile.unmetLabels} /> : null}
      <PmReading
        reading={lines?.reading ?? null}
        status={lines?.status ?? null}
        reason={reason}
        noForecast={false}
      />
    </>
  );
  if (agenda)
    return (
      <article className="pw-tile is-pm-group is-card">
        {body}
        <ConflictList conflicts={conflicts} onOpenOrder={onOpenOrder} />
        <button
          type="button"
          className="pw-card-action pw-card-open"
          aria-haspopup="dialog"
          onClick={(e) => onOpen(e.currentTarget)}
        >
          {groupActionText("open", count)}
          <Icon id="chevron-right" size={14} />
        </button>
      </article>
    );
  return (
    <WithConflicts group conflicts={conflicts} onOpenOrder={onOpenOrder}>
      <button
        type="button"
        className="pw-tile is-pm-group"
        aria-haspopup="dialog"
        aria-description={waits}
        title={waits}
        aria-label={groupTileName({
          kind: weekPmKindText("group", count, true),
          asset: tile.assetName,
          hours: tile.hours,
          status: lines?.status ?? null,
          reason,
        })}
        onClick={(e) => onOpen(e.currentTarget)}
      >
        {body}
      </button>
    </WithConflicts>
  );
}

/** A work order waiting in the Backlog; a PM gives its due point and window, with no reading yet. */
export function BacklogCardView({
  card,
  weekStart,
  allowMutate,
  dragging,
  onDragStart,
  onDragEnd,
  onOpen,
  onPlace,
}: {
  card: BacklogCard;
  weekStart: string;
  allowMutate: boolean;
  /** This row is the one being dragged. */
  dragging: boolean;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
  onOpen: () => void;
  onPlace: (trigger: HTMLElement) => void;
}) {
  const pm = card.pm;
  const lines = pm ? weekPmCardLines(pm, { weekStart }, weekPmFormat) : null;
  const code = codeOf(card.order);
  return (
    <article
      className="pw-backlog-card"
      data-dragging={dragging || undefined}
      draggable={allowMutate}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
    >
      <div className="pw-card-top">
        <span className="pw-card-id-group">
          {allowMutate ? (
            <span className="pw-drag-grip" aria-hidden="true">
              ⋮⋮
            </span>
          ) : null}
          {pm ? (
            <PmKind text={weekPmKindText(weekPmKind(pm))} />
          ) : (
            <WorkKind type={card.order.work_type} />
          )}
        </span>
        <span className="pw-hours">{hoursText(card.hours)}</span>
      </div>
      <button
        type="button"
        className="pw-card-title"
        title={card.order.title}
        onClick={onOpen}
      >
        {card.order.title}
      </button>
      <WordsBy by={card.order.title_by} />
      {lines ? (
        <>
          <span className="pw-pm-id">
            {lines.dueAt ? `${code} · ${lines.dueAt}` : code}
          </span>
          <NoForecastOr noForecast={lines.noForecast} text={lines.reason} />
        </>
      ) : (
        <span className="pw-pm-id">{code}</span>
      )}
      <span className="pw-card-status">
        <OrderStatePill order={card.order} />
      </span>
      {!card.ready ? (
        <div className="pw-not-ready">
          <Icon id="warning" size={iconSize.compact} />
          <div className="pw-not-ready-list">
            <span>{words.notReady}</span>
            {card.unmetLabels.map((lbl) => (
              <span key={lbl}>{lbl}</span>
            ))}
          </div>
        </div>
      ) : null}
      {allowMutate ? (
        <button
          type="button"
          className="pw-card-action"
          onClick={(e) => onPlace(e.currentTarget)}
        >
          {card.needsPlanFirst ? words.planWorkOrder : words.chooseShift}
          <Icon id="chevron-right" size={14} />
        </button>
      ) : (
        <button type="button" className="pw-card-action" onClick={onOpen}>
          {words.openWorkOrder}
          <Icon id="chevron-right" size={14} />
        </button>
      )}
    </article>
  );
}

/** PM work orders on one asset due this week, waiting together: one card, one action. */
export function BacklogGroupCard({
  group,
  weekStart,
  allowMutate,
  onOpenOrder,
  onPlace,
}: {
  group: BacklogPmGroup;
  weekStart: string;
  allowMutate: boolean;
  onOpenOrder: (id: string) => void;
  onPlace: (trigger: HTMLElement) => void;
}) {
  const at = { weekStart };
  return (
    <article className="pw-backlog-card">
      <div className="pw-card-top">
        <PmKind text={weekPmKindText("group", group.cards.length, true)} />
        <span className="pw-hours">{hoursText(group.hours)}</span>
      </div>
      <span className="pw-tile-title">{group.assetName}</span>
      <ul className="pw-pm-members">
        {group.cards.map((card, i) => {
          const pm = group.pms[i];
          const due = pm ? weekPmMemberDue(pm, at, weekPmFormat) : null;
          return (
            <li key={card.order.id} className="pw-pm-member">
              <span className="pw-card-top">
                <button
                  type="button"
                  className="pw-card-title"
                  title={card.order.title}
                  onClick={() => onOpenOrder(card.order.id)}
                >
                  {card.order.title}
                </button>
                <span className="pw-hours">{hoursText(card.hours)}</span>
              </span>
              <span className="pw-pm-id">
                {due ? `${codeOf(card.order)} · ${due}` : codeOf(card.order)}
              </span>
            </li>
          );
        })}
      </ul>
      <span className="pw-pm-reason">{weekPmSharedText(group.shared, at)}</span>
      {allowMutate ? (
        <button
          type="button"
          className="pw-card-action"
          onClick={(e) => onPlace(e.currentTarget)}
        >
          {groupActionText("chooseShift", group.cards.length)}
          <Icon id="chevron-right" size={14} />
        </button>
      ) : null}
    </article>
  );
}
