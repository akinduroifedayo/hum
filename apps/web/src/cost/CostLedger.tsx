import {
  type CategoryChange,
  type OtherCostChange,
  type OtherCostLine,
  siteClock,
} from "@hum/session";
import { type ReactNode, useId, useRef } from "react";
import { costCopy as words } from "../cost-copy.ts";
import {
  correctedFrom,
  formatMoney,
  type LedgerLine,
  type LedgerView,
} from "../cost-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { timeCategoryIcon } from "../work-orders/TimeCategoryControl.tsx";
import { mediaContentPath } from "../work-orders-api.ts";
import { COST_KIND_ICONS } from "./CostReadout.tsx";

const ROWS = [0, 1, 2];

export function CostLedgerSkeleton() {
  return (
    <ul className="cost-rows" aria-hidden="true">
      {ROWS.map((row) => (
        <li key={row} className="cost-row">
          <span className="hum-skeleton cost-skel-row" />
        </li>
      ))}
    </ul>
  );
}

/**
 * Cost lines oldest first under day headers, one amount each and no running
 * total (DESIGN.md "Labour and other cost", Work order ledger). The chip and
 * `All` above it clear the kind filter. `view` null shows static skeletons.
 */
export function CostLedger({
  view,
  onClearFilter,
  otherById,
  receiptIds,
  timeZone,
  onAdd,
  onCorrect,
}: {
  view: LedgerView | null;
  onClearFilter: () => void;
  otherById: ReadonlyMap<string, OtherCostLine>;
  receiptIds: ReadonlySet<string>;
  timeZone: string;
  onAdd?: (() => void) | undefined;
  onCorrect?: ((line: OtherCostLine) => void) | undefined;
}) {
  if (!view) return <CostLedgerSkeleton />;
  return (
    <div className="cost-ledger">
      <div className="cost-ledger-head">
        <h3 className="hum-type-title-section">{words.ledger}</h3>
        {onAdd ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onAdd}
          >
            <Icon id="plus" size={16} />
            {words.addOther}
          </button>
        ) : null}
      </div>
      {view.chip ? (
        <CostFilter chip={view.chip} onClear={onClearFilter} />
      ) : null}
      {view.empty ? (
        <p className="cost-empty">{view.empty}</p>
      ) : (
        <ul className="cost-days" aria-label={words.ledger}>
          {view.days.map((day) => (
            <li key={day.day} className="cost-day">
              <h3 className="cost-day-head">{day.label}</h3>
              <ul className="cost-rows">
                {day.lines.map((line) => (
                  <CostRow
                    key={`${line.kind}-${line.key}`}
                    line={line}
                    other={
                      line.kind === "other"
                        ? otherById.get(line.key)
                        : undefined
                    }
                    receiptIds={receiptIds}
                    timeZone={timeZone}
                    onCorrect={onCorrect}
                  />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The removable `Labour · 7 lines` chip and `All`; both clear the kind only. */
export function CostFilter({
  chip,
  onClear,
}: {
  chip: string;
  onClear: () => void;
}) {
  return (
    <div className="cost-filter">
      <button
        type="button"
        className="cost-chip"
        aria-label={words.removeFilter(chip)}
        onClick={onClear}
      >
        {chip}
        <Icon id="close" size={14} />
      </button>
      <button
        type="button"
        className="hum-btn hum-btn--secondary cost-all"
        onClick={onClear}
      >
        {words.all}
      </button>
    </div>
  );
}

export function CostRow({
  line,
  other,
  receiptIds,
  timeZone,
  onCorrect,
}: {
  line: LedgerLine;
  other?: OtherCostLine | undefined;
  receiptIds?: ReadonlySet<string>;
  timeZone?: string;
  onCorrect?: ((line: OtherCostLine) => void) | undefined;
}) {
  const action = other && onCorrect ? () => onCorrect(other) : null;
  return (
    <li className={action ? "cost-row cost-row--with-action" : "cost-row"}>
      <span className="cost-row-icon">
        <Icon id={COST_KIND_ICONS[line.kind]} size={16} />
      </span>
      <div className="cost-row-text">
        <span className="cost-row-title">
          {line.kind === "labour" ? line.person : line.description}
        </span>
        <span className="cost-row-meta">
          {line.kind === "labour" ? (
            <>
              {line.category ? (
                <TimeCategoryChip categoryKey={line.categoryKey ?? ""}>
                  {line.category}
                </TimeCategoryChip>
              ) : null}
              <span className={line.running ? undefined : "wo-mono-reading"}>
                {line.hours}
              </span>
            </>
          ) : (
            <>
              <span>{line.category}</span>
              {line.receipt ? (
                <Receipt
                  url={
                    other?.receipt_media_id &&
                    receiptIds?.has(other.receipt_media_id)
                      ? mediaContentPath(other.receipt_media_id)
                      : null
                  }
                />
              ) : null}
            </>
          )}
        </span>
        {line.kind === "labour" && timeZone && line.corrections.length > 0 ? (
          <CategoryHistory changes={line.corrections} timeZone={timeZone} />
        ) : null}
        {other && timeZone && other.corrections.length > 0 ? (
          <CorrectionHistory
            changes={other.corrections}
            timeZone={timeZone}
            receiptIds={receiptIds}
          />
        ) : null}
      </div>
      <span className="cost-row-amount">
        {line.kind === "labour" && line.noRate ? (
          <span className="cost-no-rate">
            <Icon id="warning" size={14} />
            {words.noRate}
          </span>
        ) : line.amount === null ? (
          <span className="wo-mono-reading">
            <span aria-hidden="true">—</span>
            <span className="sr-only">{words.notCosted}</span>
          </span>
        ) : (
          <span className="wo-mono-reading">{line.amount}</span>
        )}
      </span>
      {other && action ? (
        <CorrectMenu description={other.description} onCorrect={action} />
      ) : null}
    </li>
  );
}

function Receipt({ url }: { url: string | null }) {
  return url ? (
    <a
      className="cost-receipt"
      href={url}
      target="_blank"
      rel="noopener"
      aria-label={words.receipt}
    >
      <Icon id="receipt" size={14} />
    </a>
  ) : (
    <span className="cost-receipt" role="img" aria-label={words.receipt}>
      <Icon id="receipt" size={14} />
    </span>
  );
}

export function TimeCategoryChip({
  categoryKey,
  children,
}: {
  categoryKey: string;
  children: ReactNode;
}) {
  return (
    <span className="cost-category-chip cost-category-icon">
      <Icon id={timeCategoryIcon(categoryKey)} size={14} />
      <span>{children}</span>
    </span>
  );
}

/**
 * A time category's corrections, newest first: who, when and why, over the
 * struck original (rule 8), its cost only where rule 7 sent it.
 */
export function CategoryHistory({
  changes,
  timeZone,
}: {
  changes: readonly CategoryChange[];
  timeZone: string;
}) {
  return (
    <ul className="cost-row-history" aria-label={words.correctionHistory}>
      {[...changes].reverse().map((change) => {
        const was = correctedFrom(change);
        return (
          <li key={change.id}>
            <p>
              {words.correction(
                change.by_name,
                siteClock(change.at, timeZone),
                change.reason,
              )}
            </p>
            {was.category || was.amount ? (
              <div className="cost-row-meta">
                <Icon id="history" size={14} />
                {was.category ? (
                  <del className="cost-category-icon">
                    <Icon
                      id={timeCategoryIcon(change.from_category_key ?? "")}
                      size={14}
                    />
                    <span>{was.category}</span>
                  </del>
                ) : null}
                {was.amount ? (
                  <del className="wo-mono-reading">{was.amount}</del>
                ) : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function CorrectionHistory({
  changes,
  timeZone,
  receiptIds,
}: {
  changes: OtherCostChange[];
  timeZone: string;
  receiptIds: ReadonlySet<string> | undefined;
}) {
  return (
    <ul className="cost-row-history" aria-label={words.correctionHistory}>
      {[...changes].reverse().map((change) => (
        <li key={change.id}>
          <p>
            {words.correction(
              change.by_name,
              siteClock(change.at, timeZone),
              change.reason,
            )}
          </p>
          <div className="cost-row-meta">
            <Icon id="history" size={14} />
            <del>{change.was.description}</del>
            <del>{change.was.category_name}</del>
            <del className="wo-mono-reading">
              {formatMoney(change.was.amount)}
            </del>
            {change.was.receipt_media_id ? (
              <Receipt
                url={
                  receiptIds?.has(change.was.receipt_media_id)
                    ? mediaContentPath(change.was.receipt_media_id)
                    : null
                }
              />
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function CorrectMenu({
  description,
  onCorrect,
}: {
  description: string;
  onCorrect: () => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const firstAction = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="hum-btn hum-btn--secondary cost-correct-trigger"
        aria-label={words.otherActions(description)}
        aria-haspopup="menu"
        popoverTarget={id}
      >
        <Icon id="more" size={16} />
      </button>
      <div
        id={id}
        popover="auto"
        className="wo-popover wo-more-menu cost-correct-menu"
        role="menu"
        aria-label={words.otherActions(description)}
        onToggle={(event) => {
          if (event.newState === "open")
            firstAction.current?.focus({ preventScroll: true });
        }}
        onBeforeToggle={(event) => {
          if (event.newState !== "open" || !trigger.current) return;
          const { top, bottom, right } =
            trigger.current.getBoundingClientRect();
          const panel = event.currentTarget;
          const above = window.innerHeight - bottom < 80 && top > 80;
          panel.style.top = above
            ? "auto"
            : `calc(${bottom}px + var(--space-unit))`;
          panel.style.bottom = above
            ? `calc(${window.innerHeight - top}px + var(--space-unit))`
            : "auto";
          panel.style.right = `max(var(--space-sm), ${window.innerWidth - right}px)`;
        }}
      >
        <button
          type="button"
          role="menuitem"
          className="wo-popover-item"
          ref={firstAction}
          onClick={(event) => {
            event.currentTarget
              .closest<HTMLElement>("[popover]")
              ?.hidePopover();
            trigger.current?.focus({ preventScroll: true });
            onCorrect();
          }}
        >
          {words.correct}
        </button>
      </div>
    </>
  );
}
