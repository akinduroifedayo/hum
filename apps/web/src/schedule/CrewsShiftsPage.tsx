import {
  currentSite,
  type ScheduleSetup,
  type Session,
  type SiteCrew,
  type SiteShift,
  siteToday,
  WEEKDAY_SHORT,
} from "@hum/session";
import {
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Checkbox } from "@/checkbox.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import type { ScheduleApi, ScheduleFailure } from "../schedule-api.ts";
import { scheduleCopy as words } from "../schedule-copy.ts";
import {
  addCycleDay,
  type CrewDraft,
  crewChanges,
  crewErrors,
  crewGroups,
  crewInputOf,
  crewLines,
  crewsAccess,
  draftOfCrew,
  draftOfShift,
  emptyCrewDraft,
  emptyShiftDraft,
  leadChoices,
  memberChoices,
  type PreviewCell,
  previewOf,
  removeCycleDay,
  type ShiftDraft,
  type ShiftErrors,
  scheduleFailureEffect,
  scheduleFailureText,
  setCycleDay,
  shiftChanges,
  shiftErrors,
  shiftGroups,
  shiftInputOf,
  shiftLines,
  shiftWeek,
  toggleDay,
  toggleLead,
  toggleMember,
} from "../schedule-model.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { SectionMenu } from "../shell/SectionMenu.tsx";
import { LoadFailed, OfflineNote } from "../shell/States.tsx";
import { copy, type Layout } from "../shell-model.ts";
import { siteTimeZoneName } from "../site-fields.ts";
import { type SettingsLinks, SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { statesCopy } from "../states-copy.ts";

export interface CrewsShiftsPageProps {
  session: Session;
  organisation: string;
  api: ScheduleApi;
  online: boolean;
  layout: Layout;
  notify: (message: string, done?: boolean) => void;
  nav: SettingsLinks;
  /** The server refused: the person's roles changed; refresh the session. */
  onRefused: () => void;
}

type Load =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; setup: ScheduleSetup };

type Editing =
  | { kind: "shift"; shift: SiteShift | null }
  | { kind: "crew"; crew: SiteCrew | null }
  | null;

/**
 * Settings › Crews & shifts (#157, #150 150-09 to 150-11; Sites rule 10): the
 * site's shifts with their rotation and a 14-day preview, and its crews. A
 * Planner, Supervisor, Manager or Admin edits; anyone else at the site reads.
 * Mount per site.
 */
export function CrewsShiftsPage({
  session,
  organisation,
  api,
  online,
  layout,
  notify,
  nav,
  onRefused,
}: CrewsShiftsPageProps) {
  const compact = layout === "compact";
  const site = currentSite(session);
  const mayEdit = crewsAccess(session) === "edit";
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [editing, setEditing] = useState<Editing>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerId = useId();
  const drawerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    if (drawerOpen) drawerRef.current?.querySelector("button")?.focus();
  }, [drawerOpen]);

  const fetchSetup = useCallback(() => {
    void api.setup(site.id).then((result) => {
      if (!live.current) return;
      if (result.ok) setLoad({ kind: "loaded", setup: result.value });
      else if (scheduleFailureEffect(result.error) === "refused") onRefused();
      else setLoad({ kind: "failed" });
    });
  }, [api, site.id, onRefused]);
  useEffect(fetchSetup, [fetchSetup]);

  const refused = (failure: ScheduleFailure) => {
    const effect = scheduleFailureEffect(failure);
    if (effect === "refused") onRefused();
    if (effect !== "shown") fetchSetup();
  };

  const open = (next: Editing) => {
    returnTo.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setProblem(null);
    setEditing(next);
  };
  const close = () => {
    setEditing(null);
    returnTo.current?.focus();
  };
  const saved = (setup: ScheduleSetup) => {
    setLoad({ kind: "loaded", setup });
    close();
  };

  const archive = async (
    item: { kind: "shift"; row: SiteShift } | { kind: "crew"; row: SiteCrew },
    archived: boolean,
  ) => {
    if (load.kind !== "loaded") return;
    setProblem(null);
    const change = { version: item.row.version, archived };
    const result =
      item.kind === "shift"
        ? await api.updateShift(site.id, item.row.id, change)
        : await api.updateCrew(site.id, item.row.id, change);
    if (!live.current) return;
    if (!result.ok) {
      setProblem(scheduleFailureText(result.error).text);
      refused(result.error);
      return;
    }
    setLoad({
      kind: "loaded",
      setup: replaced(load.setup, item.kind, result.value),
    });
    notify(
      archived
        ? words.archivedToast(item.row.name)
        : words.restoredToast(item.row.name),
      true,
    );
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    triggerRef.current?.focus();
  };
  const onDrawerKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeDrawer();
    }
  };
  const navigate = (go: (() => void) | undefined) =>
    go
      ? () => {
          setDrawerOpen(false);
          go();
        }
      : undefined;
  const tray = (
    <SettingsTray
      current="crews"
      organisation={organisation}
      siteName={site.name}
      count={null}
      notify={notify}
      onPurchasing={navigate(nav.onPurchasing)}
      onSites={navigate(nav.onSites)}
      onAssetTypes={navigate(nav.onAssetTypes) ?? nav.onAssetTypes}
      onPeople={navigate(nav.onPeople)}
      onAudit={navigate(nav.onAudit)}
      onAi={navigate(nav.onAi)}
      onPriority={navigate(nav.onPriority)}
      onHoldReasons={navigate(nav.onHoldReasons)}
      onCloseOut={navigate(nav.onCloseOut)}
      onRequestLinks={navigate(nav.onRequestLinks)}
      onLabour={navigate(nav.onLabour)}
      onNotificationDefaults={navigate(nav.onNotificationDefaults)}
      onClose={compact ? closeDrawer : undefined}
    />
  );

  const setup = load.kind === "loaded" ? load.setup : null;
  const today = siteToday(new Date(), setup?.time_zone ?? site.time_zone);
  const writes = mayEdit && online;

  return (
    <>
      {compact ? (
        <>
          <div
            className={`tray-scrim${drawerOpen ? " is-open" : ""}`}
            aria-hidden="true"
            onClick={closeDrawer}
          />
          <aside
            ref={drawerRef}
            id={drawerId}
            className={`shell-tray settings-tray is-drawer${drawerOpen ? " is-open" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={sitesCopy.settings}
            inert={!drawerOpen}
            onKeyDown={onDrawerKey}
          >
            {tray}
          </aside>
        </>
      ) : (
        <aside
          className="shell-tray settings-tray"
          aria-label={sitesCopy.settings}
        >
          {tray}
        </aside>
      )}
      <main className="shell-sheet sites-sheet ai-sheet">
        <header className="sheet-head">
          {compact ? (
            <button
              ref={triggerRef}
              type="button"
              className="hum-btn hum-btn--secondary sites-tray-button"
              aria-label={sitesCopy.openSettingsTray}
              aria-expanded={drawerOpen}
              aria-controls={drawerId}
              onClick={() => setDrawerOpen(true)}
            >
              <Icon id="sidebar" size={16} />
            </button>
          ) : null}
          <nav aria-label={copy.breadcrumb}>
            <ol className="sheet-crumbs is-chevron">
              <li>{site.name}</li>
              <li aria-current="page">{words.crewsAndShifts}</li>
            </ol>
          </nav>

          <SectionMenu scope=".sites-sheet" headings=".sch-section-head h2" />
        </header>
        <div className="sites-body ai-body">
          {setup && !online ? <OfflineNote body={words.offlineBody} /> : null}
          <div className="sites-title">
            <h1 className="hum-type-title-page">{words.crewsAndShifts}</h1>
            <p className="hum-type-body">{words.scope(site.name)}</p>
            <p className="sch-zone">
              {words.timeZone(
                siteTimeZoneName(setup?.time_zone ?? site.time_zone),
              )}
            </p>
            {mayEdit ? null : <p className="sch-muted">{words.readOnly}</p>}
          </div>
          {problem ? (
            <p className="hum-field-error ai-inline-error" role="alert">
              {problem}
            </p>
          ) : null}
          {load.kind === "failed" ? (
            <div className="ai-section">
              <LoadFailed
                title={words.loadFailed}
                body={online ? statesCopy.serverBody : words.loadOfflineBody}
                offline={!online}
                onRetry={() => {
                  setLoad({ kind: "loading" });
                  fetchSetup();
                }}
              />
            </div>
          ) : !setup ? (
            <div
              className="ai-section pri-skeleton"
              role="status"
              aria-busy="true"
            >
              <span className="sr-only">{words.loading}</span>
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className="hum-skeleton" />
              ))}
            </div>
          ) : (
            <>
              <ShiftsSection
                setup={setup}
                today={today}
                mayEdit={mayEdit}
                writes={writes}
                onAdd={() => open({ kind: "shift", shift: null })}
                onEdit={(shift) => open({ kind: "shift", shift })}
                onArchive={(row, archived) =>
                  void archive({ kind: "shift", row }, archived)
                }
              />
              <CrewsSection
                setup={setup}
                mayEdit={mayEdit}
                writes={writes}
                onAdd={() => open({ kind: "crew", crew: null })}
                onEdit={(crew) => open({ kind: "crew", crew })}
                onArchive={(row, archived) =>
                  void archive({ kind: "crew", row }, archived)
                }
              />
            </>
          )}
        </div>
      </main>
      {setup && editing?.kind === "shift" ? (
        <ShiftDialog
          api={api}
          siteId={site.id}
          setup={setup}
          shift={editing.shift}
          today={today}
          online={online}
          notify={notify}
          onRefused={refused}
          onSaved={saved}
          onClose={close}
        />
      ) : null}
      {setup && editing?.kind === "crew" ? (
        <CrewDialog
          api={api}
          siteId={site.id}
          setup={setup}
          crew={editing.crew}
          online={online}
          notify={notify}
          onRefused={refused}
          onSaved={saved}
          onClose={close}
        />
      ) : null}
    </>
  );
}

function replaced(
  setup: ScheduleSetup,
  kind: "shift" | "crew",
  row: SiteShift | SiteCrew,
): ScheduleSetup {
  if (kind === "shift") {
    const shift = row as SiteShift;
    const others = setup.shifts.filter((s) => s.id !== shift.id);
    return { ...setup, shifts: [...others, shift] };
  }
  const crew = row as SiteCrew;
  const others = setup.crews.filter((c) => c.id !== crew.id);
  return { ...setup, crews: [...others, crew] };
}

function RowActions({
  archived,
  mayEdit,
  writes,
  onEdit,
  onArchive,
}: {
  archived: boolean;
  mayEdit: boolean;
  writes: boolean;
  onEdit: () => void;
  onArchive: (archived: boolean) => void;
}) {
  if (!mayEdit) return null;
  return (
    <div className="sch-actions">
      {archived ? null : (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={!writes}
          onClick={onEdit}
        >
          {words.edit}
        </button>
      )}
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        disabled={!writes}
        onClick={() => onArchive(!archived)}
      >
        {archived ? words.restore : words.archive}
      </button>
    </div>
  );
}

function ShiftDates({
  cells,
  today,
}: {
  cells: readonly PreviewCell[];
  today: string;
}) {
  return (
    <ol aria-hidden="true" className="sch-strip sch-dates">
      {cells.map((cell) => (
        <li
          key={cell.day}
          className={cell.day === today ? "is-today" : undefined}
        >
          {cell.weekday}
          <span>{cell.date}</span>
        </li>
      ))}
    </ol>
  );
}

function ShiftCalendar({
  shift,
  today,
  page,
  setPage,
}: {
  shift: SiteShift;
  today: string;
  page: number;
  setPage: (next: number) => void;
}) {
  const week = shiftWeek(shift, today, page);
  return (
    <div className="sch-calendar">
      <div className="sch-preview">
        <ShiftDates cells={previewOf(shift, today)} today={today} />
      </div>
      <div className="sch-week">
        <div className="sch-pager">
          <button
            type="button"
            className="hum-btn hum-btn--secondary sch-page"
            aria-label={words.previousWeek}
            disabled={!week.back}
            onClick={() => setPage(page - 1)}
          >
            <Icon id="chevron-right" size={17} />
          </button>
          <p className="sch-range" aria-live="polite">
            {week.range}
          </p>
          <button
            type="button"
            className="hum-btn hum-btn--secondary sch-page"
            aria-label={words.nextWeek}
            disabled={!week.next}
            onClick={() => setPage(page + 1)}
          >
            <Icon id="chevron-right" size={17} />
          </button>
        </div>

        <ShiftDates cells={week.cells} today={today} />
      </div>
    </div>
  );
}

function StripCells({
  cells,
  label,
  className,
}: {
  cells: readonly PreviewCell[];
  label: string;
  className: string;
}) {
  return (
    <ol className={`sch-strip ${className}`} aria-label={label}>
      {cells.map((cell) => (
        <li
          key={cell.day}
          className={`sch-cell${cell.works ? " is-on" : ""}`}
          title={cell.label}
        >
          <span className="sr-only">{cell.label}</span>
          <span aria-hidden="true">{cell.works ? words.works : words.off}</span>
        </li>
      ))}
    </ol>
  );
}

function ShiftStrip({
  shift,
  today,
  page,
}: {
  shift: SiteShift;
  today: string;
  page: number;
}) {
  const week = shiftWeek(shift, today, page);
  return (
    <>
      <StripCells
        className="sch-preview"
        cells={previewOf(shift, today)}
        label={words.previewLabel(shift.name)}
      />
      <StripCells
        className="sch-week"
        cells={week.cells}
        label={words.weekLabel(shift.name, week.range)}
      />
    </>
  );
}

function ShiftsSection({
  setup,
  today,
  mayEdit,
  writes,
  onAdd,
  onEdit,
  onArchive,
}: {
  setup: ScheduleSetup;
  today: string;
  mayEdit: boolean;
  writes: boolean;
  onAdd: () => void;
  onEdit: (shift: SiteShift) => void;
  onArchive: (shift: SiteShift, archived: boolean) => void;
}) {
  const groups = shiftGroups(setup.shifts);
  const [page, setPage] = useState(0);
  const first = groups.live[0];
  const row = (shift: SiteShift, archived: boolean) => {
    const lines = shiftLines(shift);
    return (
      <li key={shift.id} className={`sch-row${archived ? " is-archived" : ""}`}>
        <div className="sch-row-head">
          <div className="sch-row-text">
            <p className="sch-name">{shift.name}</p>
            <p className="sch-meta">
              <span className="sch-mono">{lines.hours}</span>
              {` · ${lines.rotation} · ${lines.effective}`}
            </p>
          </div>
          <RowActions
            archived={archived}
            mayEdit={mayEdit}
            writes={writes}
            onEdit={() => onEdit(shift)}
            onArchive={(next) => onArchive(shift, next)}
          />
        </div>
        {archived ? null : (
          <ShiftStrip shift={shift} today={today} page={page} />
        )}
      </li>
    );
  };
  return (
    <section className="ai-section sch-section" aria-labelledby="sch-shifts">
      <div className="sch-section-head">
        <h2 id="sch-shifts" className="hum-type-title-section">
          <span className="row-quantity">{groups.live.length}</span>
          {words.shifts}
        </h2>
        {mayEdit ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={!writes}
            onClick={onAdd}
          >
            <Icon id="plus" size={14} />
            {words.addShift}
          </button>
        ) : null}
      </div>
      {!first ? (
        <div className="sch-empty">
          <p className="sch-name">{words.noShifts}</p>
          <p className="sch-muted">{words.noShiftsBody}</p>
        </div>
      ) : (
        <div className="sch-rotation">
          <ShiftCalendar
            shift={first}
            today={today}
            page={page}
            setPage={setPage}
          />
          <ul className="sch-list">{groups.live.map((s) => row(s, false))}</ul>
        </div>
      )}
      {groups.archived.length > 0 ? (
        <>
          <p className="ai-group">{words.archived}</p>
          <ul className="sch-list">
            {groups.archived.map((s) => row(s, true))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

function CrewsSection({
  setup,
  mayEdit,
  writes,
  onAdd,
  onEdit,
  onArchive,
}: {
  setup: ScheduleSetup;
  mayEdit: boolean;
  writes: boolean;
  onAdd: () => void;
  onEdit: (crew: SiteCrew) => void;
  onArchive: (crew: SiteCrew, archived: boolean) => void;
}) {
  const groups = crewGroups(setup.crews);
  const row = (crew: SiteCrew, archived: boolean) => {
    const lines = crewLines(crew, setup.shifts, setup.people);
    return (
      <li key={crew.id} className={`sch-row${archived ? " is-archived" : ""}`}>
        <div className="sch-row-head">
          <div className="sch-row-text">
            <p className="sch-name">{crew.name}</p>
            <p className="sch-meta">{`${lines.shift} · ${lines.count}`}</p>
            <p className="sch-members">{lines.members}</p>
          </div>
          <RowActions
            archived={archived}
            mayEdit={mayEdit}
            writes={writes}
            onEdit={() => onEdit(crew)}
            onArchive={(next) => onArchive(crew, next)}
          />
        </div>
      </li>
    );
  };
  return (
    <section className="ai-section sch-section" aria-labelledby="sch-crews">
      <div className="sch-section-head">
        <h2 id="sch-crews" className="hum-type-title-section">
          <span className="row-quantity">{groups.live.length}</span>
          {words.crews}
        </h2>
        {mayEdit ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={!writes}
            onClick={onAdd}
          >
            <Icon id="plus" size={14} />
            {words.addCrew}
          </button>
        ) : null}
      </div>
      {groups.live.length === 0 ? (
        <div className="sch-empty">
          <p className="sch-name">{words.noCrews}</p>
          <p className="sch-muted">{words.noCrewsBody}</p>
        </div>
      ) : (
        <ul className="sch-list">{groups.live.map((c) => row(c, false))}</ul>
      )}
      {groups.archived.length > 0 ? (
        <>
          <p className="ai-group">{words.archived}</p>
          <ul className="sch-list">
            {groups.archived.map((c) => row(c, true))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

interface DialogShared {
  api: ScheduleApi;
  siteId: string;
  setup: ScheduleSetup;
  online: boolean;
  notify: (message: string, done?: boolean) => void;
  onRefused: (failure: ScheduleFailure) => void;
  onSaved: (setup: ScheduleSetup) => void;
  onClose: () => void;
}

function dialogNote(
  note: { text: string; refusal: boolean } | null,
  online: boolean,
) {
  if (note?.refusal) {
    return (
      <span className="hum-field-error at-error-icon" role="alert">
        <Icon id="alert" size={14} />
        <span>{note.text}</span>
      </span>
    );
  }
  if (note) return note.text;
  return online ? "" : words.problems.noConnection;
}

function ShiftDialog({
  api,
  siteId,
  setup,
  shift,
  today,
  online,
  notify,
  onRefused,
  onSaved,
  onClose,
}: DialogShared & { shift: SiteShift | null; today: string }) {
  const [draft, setDraft] = useState<ShiftDraft>(
    shift ? draftOfShift(shift) : emptyShiftDraft(today),
  );
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [server, setServer] = useState<{
    errors: ShiftErrors;
    note: { text: string; refusal: boolean } | null;
  }>({ errors: {}, note: null });
  const local = shiftErrors(draft);
  const errors = { ...(tried ? local : {}), ...server.errors };
  const overnight = draft.end_time < draft.start_time;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (busy || !online || Object.keys(local).length > 0) return;
    setBusy(true);
    setServer({ errors: {}, note: null });
    const result = shift
      ? await api.updateShift(siteId, shift.id, {
          ...shiftChanges(draft, shift),
          version: shift.version,
        })
      : await api.createShift(siteId, shiftInputOf(draft));
    setBusy(false);
    if (!result.ok) {
      const { field, text } = scheduleFailureText(result.error);
      setServer(
        field
          ? { errors: { [field]: text }, note: null }
          : {
              errors: {},
              note: { text, refusal: result.error.error !== "no_connection" },
            },
      );
      onRefused(result.error);
      return;
    }
    const others = setup.shifts.filter((s) => s.id !== result.value.id);
    onSaved({ ...setup, shifts: [...others, result.value] });
    notify(words.saved(result.value.name), true);
  };

  return (
    <Modal
      width={560}
      title={shift ? words.shiftTitleEdit(shift.name) : words.shiftTitleNew}
      intro={words.shiftIntro}
      busy={busy}
      onClose={onClose}
      onSubmit={(e) => void onSubmit(e)}
      body={
        <div className="sch-form">
          <Row label={words.name} error={errors.name}>
            {(control) => (
              <input
                {...control}
                className="hum-input at-input"
                value={draft.name}
                disabled={busy}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            )}
          </Row>
          <div className="sch-times">
            <Row label={words.starts} error={errors.start_time}>
              {(control) => (
                <input
                  {...control}
                  type="time"
                  className="hum-input at-input sch-mono"
                  value={draft.start_time}
                  disabled={busy}
                  onChange={(e) =>
                    setDraft({ ...draft, start_time: e.target.value })
                  }
                />
              )}
            </Row>
            <Row
              label={words.ends}
              help={overnight ? words.nextDay : null}
              error={errors.end_time}
            >
              {(control) => (
                <input
                  {...control}
                  type="time"
                  className="hum-input at-input sch-mono"
                  value={draft.end_time}
                  disabled={busy}
                  onChange={(e) =>
                    setDraft({ ...draft, end_time: e.target.value })
                  }
                />
              )}
            </Row>
          </div>
          <fieldset className="sch-kind">
            <legend className="hum-label">{words.rotation}</legend>
            <SegmentedControl
              aria-label={words.rotation}
              isDisabled={busy}
              selectedKeys={[draft.rotation_kind]}
              onSelectionChange={onChoice<"weekly" | "cycle">((kind) =>
                setDraft({ ...draft, rotation_kind: kind }),
              )}
            >
              {(["weekly", "cycle"] as const).map((kind) => (
                <SegmentedControlItem key={kind} id={kind}>
                  {kind === "weekly" ? words.weekly : words.cycle}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
          </fieldset>
          {draft.rotation_kind === "weekly" ? (
            <fieldset className="sch-days">
              <legend className="hum-label">{words.days}</legend>
              {WEEKDAY_SHORT.map((label, i) => (
                <Checkbox
                  key={label}
                  className="sch-day"
                  isSelected={draft.days.includes(i + 1)}
                  isDisabled={busy}
                  onChange={() => setDraft(toggleDay(draft, i + 1))}
                >
                  {label}
                </Checkbox>
              ))}
              {errors.days_of_week ? (
                <p className="hum-field-error at-error">
                  {errors.days_of_week}
                </p>
              ) : null}
            </fieldset>
          ) : (
            <fieldset className="sch-days">
              <legend className="hum-label">{words.cycleDays}</legend>
              <p className="at-help">{words.cycleHelp}</p>
              {draft.pattern.map((on, i) => (
                <Checkbox
                  key={words.cycleDay(i + 1)}
                  className="sch-day"
                  isSelected={on}
                  isDisabled={busy}
                  onChange={(next) => setDraft(setCycleDay(draft, i, next))}
                >
                  {words.cycleDay(i + 1)}
                </Checkbox>
              ))}
              <div className="sch-actions">
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={busy || draft.pattern.length >= 28}
                  onClick={() => setDraft(addCycleDay(draft))}
                >
                  {words.addDay}
                </button>
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={busy || draft.pattern.length <= 2}
                  onClick={() => setDraft(removeCycleDay(draft))}
                >
                  {words.removeDay}
                </button>
              </div>
              {errors.cycle_pattern ? (
                <p className="hum-field-error at-error">
                  {errors.cycle_pattern}
                </p>
              ) : null}
            </fieldset>
          )}
          <Row label={words.effectiveOn} error={errors.effective_on}>
            {(control) => (
              <input
                {...control}
                type="date"
                className="hum-input at-input sch-mono"
                value={draft.effective_on}
                disabled={busy}
                onChange={(e) =>
                  setDraft({ ...draft, effective_on: e.target.value })
                }
              />
            )}
          </Row>
        </div>
      }
      note={dialogNote(server.note, online)}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={onClose}
          >
            {words.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || !online}
          >
            {busy ? words.saving : words.save}
          </button>
        </>
      }
    />
  );
}

function CrewDialog({
  api,
  siteId,
  setup,
  crew,
  online,
  notify,
  onRefused,
  onSaved,
  onClose,
}: DialogShared & { crew: SiteCrew | null }) {
  const [draft, setDraft] = useState<CrewDraft>(
    crew ? draftOfCrew(crew) : emptyCrewDraft(),
  );
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [server, setServer] = useState<{
    errors: ShiftErrors;
    note: { text: string; refusal: boolean } | null;
  }>({ errors: {}, note: null });
  const local = crewErrors(draft);
  const errors = { ...(tried ? local : {}), ...server.errors };
  const shifts = shiftGroups(setup.shifts).live;
  const choices = memberChoices(setup.people, draft.member_ids);
  const leads = leadChoices(draft, crew, setup.people);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (busy || !online || Object.keys(local).length > 0) return;
    setBusy(true);
    setServer({ errors: {}, note: null });
    const result = crew
      ? await api.updateCrew(siteId, crew.id, {
          ...crewChanges(draft, crew),
          version: crew.version,
        })
      : await api.createCrew(siteId, crewInputOf(draft));
    setBusy(false);
    if (!result.ok) {
      const { field, text } = scheduleFailureText(result.error);
      setServer(
        field
          ? { errors: { [field]: text }, note: null }
          : {
              errors: {},
              note: { text, refusal: result.error.error !== "no_connection" },
            },
      );
      onRefused(result.error);
      return;
    }
    const others = setup.crews.filter((c) => c.id !== result.value.id);
    onSaved({ ...setup, crews: [...others, result.value] });
    notify(words.saved(result.value.name), true);
  };

  return (
    <Modal
      width={520}
      title={crew ? words.crewTitleEdit(crew.name) : words.crewTitleNew}
      intro={words.crewIntro}
      busy={busy}
      onClose={onClose}
      onSubmit={(e) => void onSubmit(e)}
      body={
        <div className="sch-form">
          <Row label={words.name} error={errors.name}>
            {(control) => (
              <input
                {...control}
                className="hum-input at-input"
                value={draft.name}
                disabled={busy}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            )}
          </Row>
          <Row label={words.shift}>
            {(control) => (
              <select
                {...control}
                className="hum-input at-input"
                value={draft.shift_id ?? ""}
                disabled={busy}
                onChange={(e) =>
                  setDraft({ ...draft, shift_id: e.target.value || null })
                }
              >
                <option value="">{words.none}</option>
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </Row>
          <fieldset className="sch-people">
            <legend className="hum-label">{words.membersLabel}</legend>
            {choices.map((p) => (
              <Checkbox
                key={p.id}
                className="sch-person"
                isSelected={draft.member_ids.includes(p.id)}
                isDisabled={busy}
                onChange={() => setDraft(toggleMember(draft, p.id))}
              >
                {p.name}
              </Checkbox>
            ))}
            {errors.member_ids ? (
              <p className="hum-field-error at-error">{errors.member_ids}</p>
            ) : null}
          </fieldset>
          <fieldset className="sch-people">
            <legend className="hum-label">{words.leadsLabel}</legend>
            <p className="at-help">
              {leads.length > 0 ? words.leadsHelp : words.noLeadChoices}
            </p>
            {leads.map((p) => (
              <Checkbox
                key={p.id}
                className="sch-person"
                isSelected={draft.lead_ids.includes(p.id)}
                isDisabled={busy}
                hint={p.eligible ? undefined : words.leadIneligible}
                onChange={() => setDraft(toggleLead(draft, p.id))}
              >
                {p.name}
              </Checkbox>
            ))}
            {errors.lead_ids ? (
              <p className="hum-field-error at-error">{errors.lead_ids}</p>
            ) : null}
          </fieldset>
        </div>
      }
      note={dialogNote(server.note, online)}
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={onClose}
          >
            {words.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={busy || !online}
          >
            {busy ? words.saving : words.save}
          </button>
        </>
      }
    />
  );
}
