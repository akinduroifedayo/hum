import {
  currentSite,
  type PersonAccess,
  type PersonDetail,
  type PersonRow,
  type PersonWithLink,
  type Role,
  roleMatrixCopy,
  roles,
  type Session,
  type Site,
  signInLockedUntil,
  siteClock,
  withPerson,
} from "@hum/session";
import { iconSize, peopleStyle } from "@hum/tokens";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { ActivityPanel } from "../audit/RecordActivity.tsx";
import { SheetNote } from "../auth/Field.tsx";
import { authCopy } from "../auth-copy.ts";
import type { PeopleApi, PeopleFailure } from "../people-api.ts";
import { peopleCopy } from "../people-copy.ts";
import {
  clockTime,
  type FailureEffect,
  failureEffect,
  filterPeople,
  filterRoles,
  filtersSet,
  NO_FILTER,
  onlyYou,
  type PeopleFilter,
  type PeopleList,
  rowMeta,
} from "../people-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed } from "../shell/States.tsx";
import { copy, type Layout } from "../shell-model.ts";
import { statesCopy } from "../states-copy.ts";
import { type AddOutcome, AddPerson, PersonAdded } from "./AddPerson.tsx";
import {
  AccessPill,
  Avatar,
  PersonPage,
  PersonSkeleton,
  useLockExpiry,
} from "./PersonPage.tsx";
import { RolesMatrix } from "./RolesMatrix.tsx";

export interface PeoplePageProps {
  session: Session;
  organisation: string;
  online: boolean;
  api: PeopleApi;
  /** Sites where the signed-in person may add people and give roles. */
  sites: readonly Site[];
  layout: Layout;
  notify: (message: string) => void;
  /** Their roles or session may have changed: read the session again. */
  onPeopleChanged: () => void;
  /** A person to show first, when the audit trail opened them. */
  openPerson?: string | null;
}

/** What the sheet shows; `null` is the first person, or 51-06 when nobody else is here. */
type SheetView =
  | { kind: "person"; id: string; issued: PersonWithLink | null }
  | { kind: "add" }
  | { kind: "added"; answer: PersonWithLink }
  | null;

type PeopleTab = "people" | "roles";

const accessStates: readonly PersonAccess[] = ["active", "invited", "ended"];

function PersonListRow({
  row,
  lockedTime,
  selected,
  onPick,
}: {
  row: PersonRow;
  lockedTime: string | null;
  selected: boolean;
  onPick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        className={`person-row is-${row.access}`}
        aria-current={selected ? "true" : undefined}
        title={row.name}
        onClick={onPick}
      >
        <Avatar initials={row.initials} access={row.access} />
        <span className="person-row-text">
          <span className="person-row-name">
            <span className="person-row-full">{row.name}</span>
            {row.you ? (
              <span className="person-row-you"> {peopleCopy.you}</span>
            ) : null}
          </span>
          <span className="person-row-meta">{rowMeta(row)}</span>
        </span>
        {row.login === "guest" ? (
          <span className="access-pill guest-pill">
            {peopleCopy.guestBadge}
          </span>
        ) : null}
        {row.access === "invited" ? <AccessPill access="invited" /> : null}
        {lockedTime ? (
          <span className="access-pill lock-pill">
            <Icon id="lock" size={iconSize.compact} />
            <span aria-hidden="true">{peopleCopy.lockedBadge}</span>
            <span className="sr-only">
              {peopleCopy.lockedUntil(lockedTime)}
            </span>
          </span>
        ) : null}
      </button>
    </li>
  );
}

function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | "all";
  options: readonly { value: T; label: string }[];
  onChange: (value: T | "all") => void;
}) {
  const shown = options.find((o) => o.value === value)?.label ?? peopleCopy.all;
  return (
    <label className="people-select">
      <span className="people-select-text" aria-hidden="true">
        {label} <strong>{shown}</strong>
      </span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value as T | "all")}
      >
        <option value="all">{peopleCopy.all}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon id="chevron-down" size={iconSize.compact} />
    </label>
  );
}

function PeopleTray({
  list,
  filter,
  siteName,
  timeZone,
  selectedId,
  tab,
  onTab,
  onFilter,
  onPick,
  onClose,
}: {
  list: PeopleList;
  filter: PeopleFilter;
  siteName: string;
  timeZone: string;
  selectedId: string | null;
  tab: PeopleTab;
  onTab: (tab: PeopleTab) => void;
  onFilter: (filter: PeopleFilter) => void;
  onPick: (id: string) => void;
  onClose?: () => void;
}) {
  const view = list.kind === "loaded" ? list.view : null;
  const alone = view ? onlyYou(view) : false;
  const rows = view ? filterPeople(view.people, filter) : [];
  const now = new Date();
  const locked = (view?.people ?? []).flatMap((p) => {
    const until = signInLockedUntil(p, now);
    return until ? [{ id: p.id, until }] : [];
  });
  useLockExpiry(locked.map((l) => l.until).sort()[0] ?? null);
  const lockedTime = new Map(
    locked.map((l) => [l.id, siteClock(l.until, timeZone)]),
  );
  return (
    <>
      <div className="settings-head">
        <h2 className="hum-type-title-section">{peopleCopy.peopleAndRoles}</h2>
        {onClose ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary tray-close"
            aria-label={peopleCopy.closePeopleTray}
            onClick={onClose}
          >
            <Icon id="close" size={iconSize.small} />
          </button>
        ) : null}
      </div>
      <fieldset
        className="hum-segmented people-tabs"
        aria-label={peopleCopy.peopleAndRoles}
      >
        <button
          type="button"
          aria-pressed={tab === "people"}
          onClick={() => onTab("people")}
        >
          {roleMatrixCopy.people}
          {view ? ` · ${view.people.length}` : ""}
        </button>
        <button
          type="button"
          aria-pressed={tab === "roles"}
          onClick={() => onTab("roles")}
        >
          {roleMatrixCopy.roles}
        </button>
      </fieldset>
      {tab === "roles" ? (
        <ul className="people-role-counts" aria-label={roleMatrixCopy.roles}>
          {roles.map((role) => (
            <li className="people-role-count" key={role}>
              {role}
              {view ? (
                <span>
                  {
                    view.people.filter(
                      (person) =>
                        person.access !== "ended" &&
                        (person.roles.includes(role) ||
                          person.company_role === role),
                    ).length
                  }
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <>
          {alone || list.kind === "failed" ? null : (
            <div className="people-filters">
              <div className="tray-filter">
                <Icon id="search" size={iconSize.compact} />
                <input
                  className="hum-input"
                  type="search"
                  placeholder={peopleCopy.filter}
                  aria-label={peopleCopy.filter}
                  value={filter.query}
                  onChange={(e) =>
                    onFilter({ ...filter, query: e.target.value })
                  }
                />
              </div>
              {view ? (
                <div className="people-selects">
                  <Select<Role | "guest">
                    label={peopleCopy.role}
                    value={filter.role}
                    options={[
                      ...filterRoles(view).map((r) => ({
                        value: r,
                        label: r,
                      })),
                      { value: "guest" as const, label: peopleCopy.guests },
                    ]}
                    onChange={(role) => onFilter({ ...filter, role })}
                  />
                  <Select<PersonAccess>
                    label={peopleCopy.access}
                    value={filter.access}
                    options={accessStates.map((a) => ({
                      value: a,
                      label: peopleCopy.accessStates[a],
                    }))}
                    onChange={(access) => onFilter({ ...filter, access })}
                  />
                </div>
              ) : null}
            </div>
          )}
          <div className="people-list">
            {list.kind === "loading" ? (
              <ul aria-busy="true" aria-label={peopleCopy.loading}>
                {peopleStyle.web.skeleton.rowWidths.map((w) => (
                  <li key={w} className="person-row is-skeleton">
                    <span className="hum-skeleton is-avatar-row" />
                    <span className="person-row-text">
                      <span
                        className="hum-skeleton"
                        style={{ width: `${w}%` }}
                      />
                      <span
                        className="hum-skeleton"
                        style={{
                          width: `${w - peopleStyle.web.skeleton.rowMetaWidthOffset}%`,
                        }}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            ) : view && rows.length === 0 ? (
              <div className="people-empty" role="status">
                {filter.query.trim() ? (
                  <>
                    <p className="hum-type-title-section people-empty-title">
                      {peopleCopy.noMatches(filter.query.trim())}
                    </p>
                    <p className="hum-type-body">
                      {peopleCopy.searchScope(siteName)}
                    </p>
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      onClick={() => onFilter({ ...filter, query: "" })}
                    >
                      {peopleCopy.resetSearch}
                    </button>
                  </>
                ) : (
                  <>
                    <p className="hum-type-title-section people-empty-title">
                      {peopleCopy.noFilterMatches}
                    </p>
                    {filtersSet(filter) ? (
                      <button
                        type="button"
                        className="hum-btn hum-btn--secondary"
                        onClick={() => onFilter(NO_FILTER)}
                      >
                        {peopleCopy.clearFilters}
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            ) : (
              <ul aria-label={peopleCopy.peopleAt(siteName)}>
                {rows.map((row) => (
                  <PersonListRow
                    key={row.id}
                    row={row}
                    lockedTime={lockedTime.get(row.id) ?? null}
                    selected={row.id === selectedId}
                    onPick={() => onPick(row.id)}
                  />
                ))}
              </ul>
            )}
          </div>
          {view ? (
            <div className="tray-foot">
              <span>{peopleCopy.peopleAt(siteName)}</span>
              <span className="tray-foot-count">{view.people.length}</span>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}

function OnlyYou({
  siteName,
  online,
  onAdd,
}: {
  siteName: string;
  online: boolean;
  onAdd: () => void;
}) {
  return (
    <div className="only-you">
      <span className="only-you-tile" aria-hidden="true">
        <Icon id="person-plus" size={iconSize.prominent} />
      </span>
      <h1 className="only-you-title">{peopleCopy.onlyYouTitle}</h1>
      <p className="hum-type-body only-you-body">
        {peopleCopy.onlyYouBody(siteName)}
      </p>
      <ol className="only-you-steps">
        {peopleCopy.onlyYouSteps.map((step, i) => (
          <li key={step}>
            <span className="only-you-step">{i + 1}</span>
            {step}
          </li>
        ))}
      </ol>
      {online ? (
        <button
          type="button"
          className="hum-btn hum-btn--primary"
          onClick={onAdd}
        >
          <Icon id="plus" size={iconSize.compact} />
          {peopleCopy.addPerson}
        </button>
      ) : null}
    </div>
  );
}

/** Settings › People & roles: the open site's people, a person, adding one. */
export function PeoplePage({
  session,
  organisation,
  online,
  api,
  sites,
  layout,
  notify,
  onPeopleChanged,
  openPerson = null,
}: PeoplePageProps) {
  const compact = layout === "compact";
  const site = currentSite(session);
  const [list, setList] = useState<PeopleList>({ kind: "loading" });
  const [filter, setFilter] = useState(NO_FILTER);
  const [tab, setTab] = useState<PeopleTab>("people");
  const [sheet, setSheet] = useState<SheetView>(
    openPerson ? { kind: "person", id: openPerson, issued: null } : null,
  );
  const [refused, setRefused] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const listRequest = useRef(0);

  const react = useCallback(
    (effect: FailureEffect, action?: string) => {
      switch (effect) {
        case "refused":
          setRefused(peopleCopy.refusedBody(site.name, action));
          onPeopleChanged();
          break;
        case "last_admin":
          notify(peopleCopy.lastAdmin);
          break;
        case "signed_out":
          onPeopleChanged();
          break;
        case "no_connection":
          notify(peopleCopy.offlineChange);
          break;
        case "server_error":
          notify(authCopy.serverErrorTitle);
          break;
        case "stale":
          break;
      }
    },
    [notify, onPeopleChanged, site.name],
  );
  const onFailure = useCallback(
    (failure: PeopleFailure, action?: string) =>
      react(failureEffect(failure), action),
    [react],
  );

  const load = useCallback(() => {
    const request = ++listRequest.current;
    api.list(site.id).then((result) => {
      if (request !== listRequest.current) return;
      if (result.ok) {
        setList({ kind: "loaded", view: result.value, at: new Date() });
        return;
      }
      const effect = failureEffect(result.error);
      if (effect === "refused" || effect === "signed_out")
        onFailure(result.error);
      setList((was) =>
        was.kind === "loaded" ? was : { kind: "failed", failure: result.error },
      );
    });
  }, [api, site.id, onFailure]);

  useEffect(load, [load]);

  // Loads again on reconnecting; offline it keeps what it saved.
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) load();
    wasOnline.current = online;
  }, [online, load]);

  const view = list.kind === "loaded" ? list.view : null;
  const alone = view ? onlyYou(view) : false;
  const firstId = view?.people[0]?.id ?? null;
  const shown: SheetView =
    sheet ??
    (firstId && !alone ? { kind: "person", id: firstId, issued: null } : null);
  // Activity · N sits beside the person page (Foundation rule 13).
  const personShown =
    shown?.kind === "person"
      ? (view?.people.find((p) => p.id === shown.id) ?? null)
      : null;
  const selectedId =
    shown?.kind === "person"
      ? shown.id
      : shown?.kind === "added"
        ? shown.answer.person.id
        : null;
  const selectedRow = view?.people.find((p) => p.id === selectedId) ?? null;

  const show = (next: SheetView) => {
    setSheet(next);
    setDrawerOpen(false);
    bodyRef.current?.scrollTo({ top: 0 });
  };

  const onAddDone = useCallback(
    (outcome: AddOutcome) => {
      if (outcome.kind === "failed") {
        react(outcome.effect);
        setSheet(null);
        return;
      }
      setSheet(
        outcome.kind === "added"
          ? { kind: "added", answer: outcome.answer }
          : {
              kind: "person",
              id: outcome.answer.person.id,
              issued: outcome.answer,
            },
      );
      load();
    },
    [load, react],
  );

  const tray = (
    <PeopleTray
      list={list}
      filter={filter}
      siteName={site.name}
      timeZone={site.time_zone}
      selectedId={selectedId}
      tab={tab}
      onTab={(next) => {
        setTab(next);
        setDrawerOpen(false);
        bodyRef.current?.scrollTo({ top: 0 });
      }}
      onFilter={setFilter}
      onPick={(id) => {
        show({ kind: "person", id, issued: null });
        load();
      }}
      onClose={
        compact
          ? () => {
              setDrawerOpen(false);
              triggerRef.current?.focus();
            }
          : undefined
      }
    />
  );

  const crumb =
    tab === "roles"
      ? roleMatrixCopy.roles
      : shown?.kind === "add"
        ? peopleCopy.addPerson
        : shown?.kind === "added"
          ? shown.answer.person.name
          : (selectedRow?.name ?? null);
  const showAdd =
    tab === "people" &&
    online &&
    !alone &&
    list.kind !== "failed" &&
    shown?.kind !== "add" &&
    shown?.kind !== "added";
  const addIsSecondary =
    selectedRow?.access === "invited" && selectedRow.link?.expired === true;

  let body: ReactNode;
  if (tab === "roles") body = <RolesMatrix />;
  else if (list.kind === "failed")
    body = (
      <LoadFailed
        className="sites-failed"
        level={1}
        title={online ? peopleCopy.loadFailedTitle : peopleCopy.offlineTitle}
        body={online ? statesCopy.serverBody : peopleCopy.loadNoConnection}
        offline={!online}
        onRetry={() => {
          setList({ kind: "loading" });
          load();
        }}
      />
    );
  else if (list.kind === "loading") body = <PersonSkeleton />;
  else if (shown?.kind === "add" && online)
    body = (
      <AddPerson
        site={site}
        sites={sites}
        organisation={organisation}
        mayGiveCompanyRole={view?.may_give_company_role ?? false}
        signInSites={view?.sign_in_sites ?? []}
        online={online}
        api={api}
        onDone={onAddDone}
        onOpen={(id) => show({ kind: "person", id, issued: null })}
        onCancel={() => show(null)}
      />
    );
  else if (shown?.kind === "added")
    body = (
      <PersonAdded
        answer={shown.answer}
        onAddAnother={() => show({ kind: "add" })}
        onOpen={() =>
          show({ kind: "person", id: shown.answer.person.id, issued: null })
        }
      />
    );
  else if (shown?.kind === "person")
    body = (
      <PersonPage
        key={`person:${shown.id}`}
        id={shown.id}
        issued={shown.issued}
        api={api}
        site={site}
        online={online}
        compact={compact}
        notify={notify}
        onFailure={onFailure}
        onChanged={(person: PersonDetail) => {
          setList((was) =>
            was.kind === "loaded"
              ? { ...was, view: withPerson(was.view, person) }
              : was,
          );
          load();
        }}
        onRolesChanged={(person) => {
          // Their own roles, or a person now out of sight: what the
          // signed-in person may do can have changed too.
          if (!person || person.you) onPeopleChanged();
          if (!person) setSheet(null);
          load();
        }}
      />
    );
  else
    body = (
      <OnlyYou
        siteName={site.name}
        online={online}
        onAdd={() => show({ kind: "add" })}
      />
    );

  return (
    <>
      {compact ? (
        <>
          <div
            className={`tray-scrim${drawerOpen ? " is-open" : ""}`}
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
          />
          <aside
            id={drawerId}
            className={`shell-tray settings-tray people-tray is-drawer${drawerOpen ? " is-open" : ""}`}
            aria-label={peopleCopy.peopleAndRoles}
            inert={!drawerOpen}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setDrawerOpen(false);
                triggerRef.current?.focus();
              }
            }}
          >
            {tray}
          </aside>
        </>
      ) : (
        <aside
          className="shell-tray settings-tray people-tray"
          aria-label={peopleCopy.peopleAndRoles}
        >
          {tray}
        </aside>
      )}
      <main className="shell-sheet sites-sheet people-sheet">
        <header className="sheet-head">
          {compact ? (
            <button
              ref={triggerRef}
              type="button"
              className="hum-btn hum-btn--secondary sites-tray-button"
              aria-label={peopleCopy.openPeopleTray}
              aria-expanded={drawerOpen}
              aria-controls={drawerId}
              onClick={() => setDrawerOpen(true)}
            >
              <Icon id="sidebar" size={iconSize.small} />
            </button>
          ) : null}
          <nav aria-label={copy.breadcrumb}>
            <ol className="sheet-crumbs is-chevron">
              <li aria-current={crumb ? undefined : "page"}>
                {peopleCopy.peopleAndRoles}
              </li>
              {crumb ? <li aria-current="page">{crumb}</li> : null}
            </ol>
          </nav>
          {showAdd ? (
            <button
              type="button"
              className={`hum-btn ${addIsSecondary ? "hum-btn--secondary" : "hum-btn--primary"} sites-new`}
              onClick={() => show({ kind: "add" })}
            >
              <Icon id="plus" size={iconSize.compact} />
              {peopleCopy.addPerson}
            </button>
          ) : null}
        </header>
        <div ref={bodyRef} className="people-body">
          {refused ? (
            <div className="sites-banner" role="alert">
              <div>
                <p className="sites-banner-title">{peopleCopy.refusedTitle}</p>
                <p>{refused}</p>
              </div>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => setRefused(null)}
              >
                {peopleCopy.ok}
              </button>
            </div>
          ) : null}
          {!online && list.kind === "loaded" ? (
            <div className="people-offline">
              <SheetNote
                tone="neutral"
                icon="wifi-off"
                title={peopleCopy.offlineTitle}
                body={peopleCopy.offlineSaved(clockTime(list.at))}
              />
            </div>
          ) : null}
          {body}
          {compact && personShown ? (
            <ActivityPanel
              key={`activity:${personShown.id}`}
              table="person"
              recordId={personShown.id}
              label={personShown.name}
              rail={false}
            />
          ) : null}
        </div>
      </main>
      {!compact && personShown ? (
        <ActivityPanel
          key={personShown.id}
          table="person"
          recordId={personShown.id}
          label={personShown.name}
          rail
        />
      ) : null}
    </>
  );
}
