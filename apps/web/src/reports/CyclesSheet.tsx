import { t } from "@hum/i18n/web";
import {
  type PmComplianceAnswer,
  type PmComplianceCycle,
  type PmComplianceCyclesAnswer,
  pmComplianceCycleLine,
  pmComplianceScopeCycles,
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
  pmComplianceOutcomeIcons as outcomeIcons,
  type PmComplianceGroup,
  type PmComplianceScope,
  pmComplianceGroupTotals,
  pmComplianceScopeKey,
} from "../pm-compliance-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, SkeletonLines } from "../shell/States.tsx";
import { CountedRows } from "./CountedRows.tsx";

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
  onOpenPm,
}: {
  sheet: { list: PmComplianceGroup | null; cycles: SheetCycles | null } | null;
  value: PmComplianceAnswer;
  online: boolean;
  timeZone: string;
  onCycles: (scope: PmComplianceScope, count: number) => void;
  onBack: () => void;
  onClose: () => void;
  onOpenPm: (id: string) => void;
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
  const list = last.sheet?.list;
  const cycles = last.sheet?.cycles;
  const shown = cycles
    ? cyclesStep(cycles, last.value, last.online, last.timeZone, onOpenPm)
    : list
      ? listStep(list, last.value, onCycles)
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
      restoreFocus(opener.current, document, () => pageHeading());
      opener.current = null;
    }
  }, [active, step]);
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
      {shown.note ? <p className="pmc-cycles-note">{shown.note}</p> : null}
      <div className="pmc-cycles-body">{shown.body}</div>
      <footer className="wk-sheet-foot pmc-cycles-foot">
        <p>{shown.foot}</p>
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
  foot: string;
}

/** A crew's or asset's counted list, under 768px only. */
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
      pmComplianceGroupLine(totals),
      pmComplianceDatesText(value.range.from, value.range.to),
    ].join(" · "),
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
  onOpenPm: (id: string) => void,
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
      value.range,
    ),
    note: pmComplianceSheetNote(number, value.definition.metric),
    body: cycles ? (
      cycles.length === 0 ? (
        <p className="pmc-cycles-none">{t("web.pm-compliance.sheet.none")}</p>
      ) : (
        <ul className="pmc-cycle-rows">
          {cycles.map((c) => (
            <CycleRow
              key={`${c.pm.id}/${c.asset.id}/${c.cycle}`}
              cycle={c}
              timeZone={timeZone}
              onOpen={() => onOpenPm(c.pm.id)}
            />
          ))}
        </ul>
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
    foot: t("web.pm-compliance.sheet.foot"),
  };
}

function CycleRow({
  cycle,
  timeZone,
  onOpen,
}: {
  cycle: PmComplianceCycle;
  timeZone: string;
  onOpen: () => void;
}) {
  const line = pmComplianceCycleLine(cycle);
  const status = line.status;
  const reason = status.kind === "act" ? status.reason : null;
  return (
    <li>
      <button type="button" className="pmc-cycle" onClick={onOpen}>
        <span className="pmc-off-title">
          <span className="hum-type-row-title">{cycle.pm.name}</span>
          <span className="pmc-code">{cycle.pm.number}</span>
        </span>
        <span className="pmc-meta">{pmComplianceCycleMeta(cycle)}</span>
        {line.checkpoint ? (
          <span className="pmc-cycle-extra">
            {pmComplianceRouteText(line.checkpoint.name)}
          </span>
        ) : null}
        <span className="pmc-cycle-status">
          <Icon id={outcomeIcons[cycle.outcome]} size={14} />
          <span>{pmComplianceStatusText(status, timeZone)}</span>
        </span>
        {status.kind === "late_open" && status.floats ? (
          <span className="pmc-cycle-extra">{pmComplianceFloatsText()}</span>
        ) : null}
        {reason ? (
          <span className="pmc-quote">{pmComplianceQuote(reason)}</span>
        ) : null}
      </button>
    </li>
  );
}
