import { t } from "@hum/i18n/web";
import {
  type PmComplianceAnswer,
  type PmComplianceCycle,
  type PmComplianceCyclesAnswer,
  pmComplianceCycleLine,
  pmComplianceGroupCode,
  pmComplianceScopeCycles,
  pmDueText,
  pmMarkKind,
  pmMarkOpen,
  pmPageText,
} from "@hum/session";
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { pageHeading, restoreFocus } from "../focus-return.ts";
import { openModal } from "../modal-dialog.ts";
import {
  pmComplianceCycleMeta,
  pmComplianceDatesText,
  pmComplianceFloatsText,
  pmComplianceGroupLine,
  pmComplianceGroupText,
  pmComplianceQuote,
  pmComplianceRouteText,
  pmComplianceSheetNote,
  pmComplianceSheetSub,
  pmComplianceSheetTitle,
  pmComplianceStatusText,
} from "../pm-compliance-copy.ts";
import {
  type PmComplianceGroup,
  type PmComplianceScope,
  pmComplianceGroupTotals,
  pmComplianceRefused,
  pmComplianceScopeKey,
  pmComplianceSheetKey,
} from "../pm-compliance-model.ts";
import { pmCycleKey, pmMarkIcons } from "../pm-page-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, SkeletonLines } from "../shell/States.tsx";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "../ui/item.tsx";
import { CountedRows } from "./CountedRows.tsx";
import {
  openerPlace,
  recordPlace,
  returnToOpener,
  returnToRecord,
} from "./record-place.ts";
import type { PmCompliance } from "./usePmCompliance.ts";

const pageOf = (dialog: HTMLElement | null) => dialog?.closest("main") ?? null;

/** The page's heading, for an opener that is gone, without leaving the place. */
function headingInPlace() {
  const heading = pageHeading();
  return (
    heading && {
      isConnected: heading.isConnected,
      focus: () => heading.focus({ preventScroll: true }),
    }
  );
}

interface SheetCycles {
  scope: PmComplianceScope;
  count: number;
  saved: { value: PmComplianceCyclesAnswer } | undefined;
  failed: string | null;
  busy: boolean;
  reload: () => void;
}

/**
 * The cycles behind one number: a 440px side sheet over the scrim, the whole
 * screen under 768px. Each step takes focus on its title; closing gives focus
 * back to what opened the sheet.
 */
export function CyclesSheet({
  sheet,
  value,
  online,
  timeZone,
  onCycles,
  onBack,
  onClose,
  onOpenOrder,
  onOpenPm,
  place,
}: {
  sheet: {
    list: PmComplianceGroup | null;
    /** The one cycle to show, already on the page. */
    one: PmComplianceCycle | null;
    cycles: SheetCycles | null;
  } | null;
  value: PmComplianceAnswer;
  online: boolean;
  timeZone: string;
  onCycles: (scope: PmComplianceScope, count: number) => void;
  onBack: () => void;
  onClose: () => void;
  onOpenOrder?: ((id: string) => void) | undefined;
  onOpenPm: (id: string) => void;
  place: PmCompliance["place"];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  // Keep the current step on screen for the exit, while the report closes
  // its request scope immediately.
  const [last, setLast] = useState(() => ({ sheet, value, online, timeZone }));
  if (
    sheet &&
    (sheet !== last.sheet ||
      value !== last.value ||
      online !== last.online ||
      timeZone !== last.timeZone)
  )
    setLast({ sheet, value, online, timeZone });
  const leaving =
    (open: (id: string) => void) => (id: string, cycle: string) => {
      if (sheet) {
        const state = {
          ...(sheet.one && { one: pmCycleKey(sheet.one) }),
          list: sheet.list,
          cycles: sheet.cycles && {
            scope: sheet.cycles.scope,
            count: sheet.cycles.count,
          },
        };
        place.current.sheet = {
          state,
          // A sheet a record came back to was opened before this page was drawn.
          opener:
            place.current.sheet?.opener ??
            openerPlace(
              pageOf(ref.current),
              pmComplianceSheetKey(state),
              opener.current,
            ),
          cycle: recordPlace(ref.current, cycle),
        };
      }
      open(id);
    };
  const current = sheet ?? last.sheet;
  const list = current?.list;
  const cycles = current?.cycles;
  const shown = current?.one
    ? oneStep(
        current.one,
        value.range.today,
        timeZone,
        leaving(onOpenPm),
        onOpenOrder && leaving(onOpenOrder),
      )
    : cycles
      ? cyclesStep(
          sheet ? cycles : { ...cycles, saved: undefined },
          sheet ? value : last.value,
          sheet ? online : last.online,
          sheet ? timeZone : last.timeZone,
          leaving(onOpenPm),
          onOpenOrder && leaving(onOpenOrder),
        )
      : list
        ? listStep(list, sheet ? value : last.value, onCycles)
        : null;
  const active = sheet !== null && shown !== null;
  const step = cycles ? pmComplianceScopeKey(cycles.scope) : "list";
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (active) {
      openModal(dialog, opener);
      title.current?.focus();
    } else if (dialog?.open) {
      dialog.close();
      // The page was drawn again behind a sheet a record came back to.
      const { sheet: left } = place.current;
      if (left) opener.current = returnToOpener(pageOf(dialog), left.opener);
      restoreFocus(opener.current, document, headingInPlace);
      opener.current = null;
      place.current.sheet = null;
    }
  }, [active, step, place]);
  const ready = active && (!!current?.one || !!cycles?.saved);
  useEffect(() => {
    const { sheet: left } = place.current;
    if (!ready || !left) return;
    returnToRecord(ref.current, left.cycle);
    left.cycle = null;
  }, [ready, place]);
  useEffect(
    () => () => {
      if (opener.current)
        restoreFocus(opener.current, document, () => pageHeading());
    },
    [],
  );
  if (!shown) return null;
  return (
    <dialog
      ref={ref}
      className="wk-sheet pmc-cycles"
      aria-labelledby="pmc-cycles-title"
      inert={!active}
      onTransitionEnd={(event) => {
        if (
          !active &&
          event.target === event.currentTarget &&
          event.propertyName === "display"
        )
          setLast({ sheet: null, value, online, timeZone });
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="wk-sheet-head">
        <div className="wk-sheet-titles">
          {list && cycles ? (
            <button
              type="button"
              className="pmc-back"
              aria-label={t("web.pm-compliance.sheet.back", {
                group: pmComplianceGroupText(list),
              })}
              onClick={onBack}
            >
              <Icon id="chevron-right" size={16} />
              {pmComplianceGroupText(list)}
            </button>
          ) : null}
          <h2
            id="pmc-cycles-title"
            ref={title}
            tabIndex={-1}
            className="hum-type-title-section wk-sheet-title"
          >
            {shown.title}
          </h2>
          <p className="wk-sheet-subtitle">{shown.sub}</p>
        </div>
        <button
          type="button"
          className="site-form-close"
          aria-label={t("web.pm-compliance.sheet.close")}
          onClick={onClose}
        >
          <Icon id="close" size={16} />
        </button>
      </header>
      <div className="pmc-cycles-body" key={step}>
        {shown.note &&
          (cycles?.scope.number === "due" || cycles?.scope.number === "late" ? (
            <details className="pmc-cycles-note">
              <summary>
                <Icon id="info" size={15} />
                {t("web.pm-compliance.howCounted")}
                <Icon id="chevron-right" size={15} />
              </summary>
              <p>{shown.note}</p>
            </details>
          ) : (
            <p className="pmc-cycles-note">{shown.note}</p>
          ))}
        {active ? shown.body : null}
      </div>
      <footer className="wk-sheet-foot pmc-cycles-foot">
        {shown.foot ? <p>{shown.foot}</p> : null}
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onClose}
        >
          {t("web.pm-compliance.sheet.close")}
        </button>
      </footer>
    </dialog>
  );
}

interface Step {
  title: string;
  sub: string;
  note: string | null;
  body: ReactNode;
  foot?: string;
}

function listStep(
  group: PmComplianceGroup,
  value: PmComplianceAnswer,
  onCycles: (scope: PmComplianceScope, count: number) => void,
): Step | null {
  const totals = pmComplianceGroupTotals(value, group);
  if (!totals) return null;
  return {
    title: pmComplianceGroupText(group),
    sub: [
      pmComplianceGroupCode(group),
      pmComplianceGroupLine(totals),
      pmComplianceDatesText(value.range.from, value.range.to),
    ]
      .filter((part): part is string => part !== null)
      .join(" · "),
    note: null,
    body: (
      <CountedRows
        totals={totals}
        group={group}
        narrow
        onOpen={(number, count) => onCycles({ number, group }, count)}
      />
    ),
    foot: t("web.pm-compliance.sheet.listFoot"),
  };
}

function cyclesStep(
  loaded: SheetCycles,
  value: PmComplianceAnswer,
  online: boolean,
  timeZone: string,
  onOpenPm: OpenRecord,
  onOpenOrder: OpenRecord | undefined,
): Step {
  const { number, group } = loaded.scope;
  const cycles = loaded.saved
    ? pmComplianceScopeCycles(loaded.saved.value.cycles, number)
    : null;
  return {
    title: pmComplianceSheetTitle(number),
    sub: pmComplianceSheetSub(
      cycles?.length ?? loaded.count,
      group,
      loaded.scope.period ?? value.range,
    ),
    note: pmComplianceSheetNote(number, value.definition.metric),
    body: pmComplianceRefused(loaded.failed) ? (
      <LoadFailed
        title={t("web.pm-compliance.accessTitle")}
        body={t("web.pm-compliance.accessBody")}
      />
    ) : cycles ? (
      cycles.length === 0 ? (
        <p className="pmc-cycles-none">{t("web.pm-compliance.sheet.none")}</p>
      ) : (
        <ItemGroup className="pmc-cycle-rows">
          {cycles.map((c) => (
            <CycleRow
              key={cycleKey(c)}
              cycle={c}
              timeZone={timeZone}
              onOpenPm={onOpenPm}
              onOpenOrder={onOpenOrder}
            />
          ))}
        </ItemGroup>
      )
    ) : loaded.failed || !online ? (
      <LoadFailed
        title={t("web.pm-compliance.sheet.failed")}
        body={
          online
            ? t("web.pm-compliance.sheet.failedBody")
            : t("web.pm-compliance.sheet.offlineBody")
        }
        offline={!online}
        onRetry={loaded.reload}
        busy={loaded.busy}
      />
    ) : (
      <SkeletonLines rows={6} label={t("web.pm-compliance.sheet.loading")} />
    ),
  };
}

function oneStep(
  cycle: PmComplianceCycle,
  today: string,
  timeZone: string,
  onOpenPm: OpenRecord,
  onOpenOrder: OpenRecord | undefined,
): Step {
  return {
    title: cycle.asset.name,
    sub: [cycle.asset.code, pmPageText.dueDates(pmDueText(cycle, today))]
      .filter(Boolean)
      .join(" · "),
    note: null,
    body: (
      <ItemGroup className="pmc-cycle-rows">
        <CycleRow
          cycle={cycle}
          timeZone={timeZone}
          onOpenPm={onOpenPm}
          onOpenOrder={onOpenOrder}
        />
      </ItemGroup>
    ),
  };
}

type OpenRecord = (id: string, cycle: string) => void;

const cycleKey = (c: PmComplianceCycle) =>
  `${c.pm.id}/${c.asset.id}/${c.cycle}`;

function CycleRow({
  cycle,
  timeZone,
  onOpenPm,
  onOpenOrder,
}: {
  onOpenPm: OpenRecord;
  onOpenOrder: OpenRecord | undefined;
  cycle: PmComplianceCycle;
  timeZone: string;
}) {
  const line = pmComplianceCycleLine(cycle);
  const kind = pmMarkKind(cycle);
  const status = line.status;
  const reason = status.kind === "act" ? status.reason : null;
  return (
    <Item className="pmc-cycle-record" data-record={cycleKey(cycle)}>
      <button
        type="button"
        className="pmc-cycle"
        onClick={() => onOpenPm(cycle.pm.id, cycleKey(cycle))}
      >
        <ItemContent>
          <span className="pmc-off-title">
            <ItemTitle className="hum-type-row-title">
              {cycle.pm.name}
            </ItemTitle>
            <span className="pmc-code">{cycle.pm.number}</span>
          </span>
          <ItemDescription className="pmc-meta">
            {pmComplianceCycleMeta(cycle)}
          </ItemDescription>
          {line.checkpoint ? (
            <span className="pmc-cycle-extra">
              {pmComplianceRouteText(line.checkpoint.name)}
            </span>
          ) : null}
          <span
            className={`pmc-cycle-status${pmMarkOpen(kind) ? " is-open" : ""}`}
          >
            <Icon id={pmMarkIcons[kind]} size={14} />
            <span>{pmComplianceStatusText(status, timeZone)}</span>
          </span>
          {status.kind === "late_open" && status.floats ? (
            <span className="pmc-cycle-extra">{pmComplianceFloatsText()}</span>
          ) : null}
          {reason ? (
            <span className="pmc-quote">{pmComplianceQuote(reason)}</span>
          ) : null}
        </ItemContent>
        <Icon id="chevron-right" size={15} />
      </button>
      {cycle.work_order && onOpenOrder ? (
        <ItemActions>
          <button
            type="button"
            className="hum-btn hum-btn--secondary pmc-order-link"
            aria-label={t("web.pm-compliance.sheet.openOrder", {
              code: cycle.work_order.number,
            })}
            onClick={() =>
              cycle.work_order &&
              onOpenOrder(cycle.work_order.id, cycleKey(cycle))
            }
          >
            <Icon id="work-order" size={15} /> {cycle.work_order.number}
          </button>
        </ItemActions>
      ) : null}
    </Item>
  );
}
