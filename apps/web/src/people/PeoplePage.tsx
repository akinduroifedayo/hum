import {
  type AgentDetail,
  type AgentRow,
  type AgentWithKey,
  currentSite,
  type NotInvitedPerson,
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
  useMemo,
  useRef,
  useState,
} from "react";
import { Badge } from "@/badge.tsx";
import { Checkbox } from "@/checkbox.tsx";
import { Empty, EmptyDescription, EmptyTitle } from "@/empty.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { agentRowMeta } from "../agent-grants-model.ts";
import {
  type AgentFailure,
  type AgentsApi,
  createAgentsApi,
} from "../agents-api.ts";
import { agentsCopy } from "../agents-copy.ts";
import {
  agentCount,
  agentFailureEffect,
  agentFilterRoles,
  agentRoles,
  agentRowSubLine,
  filterAgents,
  type PeopleKind,
  programSource,
  rowKeyEnding,
} from "../agents-model.ts";
import { SourceTile } from "../audit/AuditEntry.tsx";
import {
  ChipMenu,
  ChipMenuRows,
  MenuOption,
} from "../audit/AuditTrailPage.tsx";
import { ActivityPanel } from "../audit/RecordActivity.tsx";
import { SheetNote } from "../auth/Field.tsx";
import { authCopy } from "../auth-copy.ts";
import { pageHeading } from "../focus-return.ts";
import type { OffSinceRestore } from "../full-export/useOffSinceRestore.ts";
import type { Ticked } from "../not-invited-model.ts";
import {
  agentOff,
  agentOffText,
  isRestoreFilter,
  landingOn,
  marksOf,
  type PersonOff,
  personOff,
  personOffText,
  type RestoreFilter,
  type RestoreLanding,
  type RestoreMarks,
  restoreFilters,
} from "../off-since-restore-model.ts";
import type { PeopleApi, PeopleFailure } from "../people-api.ts";
import { notInvitedCopy, peopleCopy, refusedAction } from "../people-copy.ts";
import {
  clockTime,
  type FailureEffect,
  failureEffect,
  filterNotInvited,
  filterPeople,
  filterRoles,
  filtersSet,
  type ListAccess,
  NO_FILTER,
  onlyYou,
  type PeopleFilter,
  type PeopleList,
  peopleByName,
  rowMeta,
} from "../people-model.ts";
import { onChoice } from "../segments.ts";
import { FilterFold, useFolded } from "../shell/FilterFold.tsx";
import { Icon } from "../shell/Icon.tsx";
import { RecordSearch } from "../shell/RecordSearch.tsx";
import { LoadFailed } from "../shell/States.tsx";
import { copy, type Layout } from "../shell-model.ts";
import { statesCopy } from "../states-copy.ts";
import { AddAgent, type AgentAddOutcome } from "./AddAgent.tsx";
import { type AddOutcome, AddPerson, PersonAdded } from "./AddPerson.tsx";
import { AgentActivity } from "./AgentLastActivity.tsx";
import { AgentPage } from "./AgentPage.tsx";
import { InviteDialog, NotInvitedPage } from "./NotInvited.tsx";
import {
  AccessPill,
  Avatar,
  PersonPage,
  PersonSkeleton,
  useLockExpiry,
} from "./PersonPage.tsx";
import { ProgramBadge } from "./ProgramBadge.tsx";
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
  /**
   * The server refused `action`: read their roles again, then resolve. If
   * those close this page, whoever closes it says what was refused instead.
   */
  onRefused: (action?: string) => Promise<unknown>;
  /** A person to show first, when the audit trail opened them. */
  openPerson?: string | null;
  /** Starts on Add person (#1493). */
  adding?: boolean;
  /** The `Kind` filter to start with: Manage › Agents opens `Agents` (#552). */
  kind?: PeopleKind;
  agentsApi?: AgentsApi;
  /** Opens the audit trail filtered to an agent; unset when the trail can't open. */
  openAgentTrail?: (agentId: string) => void;
  /** What a restore left off at this site (#1487); null where nobody asked. */
  restore?: OffSinceRestore | null;
  /** The line of the list after a restore that opened this page. */
  landing?: RestoreLanding | null;
}

/** What the sheet shows; `null` is the first person, or 51-06 when nobody else is here. */
type SheetView =
  | { kind: "person"; id: string; issued: PersonWithLink | null }
  | { kind: "add" }
  | { kind: "added"; answer: PersonWithLink }
  | { kind: "agent"; id: string; issued: AgentWithKey | null }
  | { kind: "add-agent" }
  | null;

type PeopleTab = "people" | "roles";

const accessStates: readonly ListAccess[] = [
  "active",
  "invited",
  "not_invited",
  "ended",
];
const NOBODY: readonly NotInvitedPerson[] = [];

function PersonListRow({
  row,
  lockedTime,
  off,
  offDay,
  selected,
  onPick,
}: {
  row: PersonRow;
  lockedTime: string | null;
  off: PersonOff;
  offDay: string;
  selected: boolean;
  onPick: () => void;
}) {
  const guest = row.login === "guest";
  const access = off === "password" ? "active" : row.access;
  const invited = access === "invited";
  const offText = off && personOffText(off, offDay);
  return (
    <li>
      <button
        type="button"
        className={`person-row is-${access}`}
        aria-current={selected ? "true" : undefined}
        title={[row.name, rowMeta(row), offText].filter(Boolean).join(" · ")}
        onClick={onPick}
      >
        <Avatar initials={row.initials} access={access} />
        <span className="person-row-text">
          <span className="person-row-name">
            <span className="person-row-full">{row.name}</span>
            {row.you ? (
              <span className="person-row-you"> {peopleCopy.you}</span>
            ) : null}
          </span>
          <span className="person-row-meta">{rowMeta(row)}</span>
          {offText ? <span className="person-row-off">{offText}</span> : null}
        </span>
        {guest || invited || lockedTime ? (
          <span className="person-row-badges">
            {guest ? <Badge>{peopleCopy.guestBadge}</Badge> : null}
            {invited ? <AccessPill access="invited" /> : null}
            {lockedTime ? (
              <Badge icon="lock">
                <span aria-hidden="true">{peopleCopy.lockedBadge}</span>
                <span className="sr-only">
                  {peopleCopy.lockedUntil(lockedTime)}
                </span>
              </Badge>
            ) : null}
          </span>
        ) : null}
      </button>
    </li>
  );
}

/** Someone an import brought in: the Invited row with other words (#1483). */
function NotInvitedListRow({
  person,
  selected,
  ticked,
  onTick,
  onPick,
}: {
  person: NotInvitedPerson;
  selected: boolean;
  ticked: Ticked;
  /** Unset without a connection: nobody can be invited then. */
  onTick?: () => void;
  onPick: () => void;
}) {
  const meta = notInvitedCopy.meta(person.import_number, person.email !== null);
  const reason = ticked.get(person.id);
  return (
    <li>
      {onTick ? (
        <Checkbox
          className="person-tick"
          aria-label={notInvitedCopy.choose(person.name)}
          isSelected={ticked.has(person.id)}
          onChange={onTick}
        />
      ) : null}
      <button
        type="button"
        className="person-row"
        aria-current={selected ? "true" : undefined}
        title={`${person.name} · ${meta}`}
        onClick={onPick}
      >
        <Avatar initials={person.initials} access={person.access} />
        <span className="person-row-text">
          <span className="person-row-name">
            <span className="person-row-full">{person.name}</span>
          </span>
          <span className="person-row-meta">{meta}</span>
          {reason ? (
            <span className="person-row-reason">
              {notInvitedCopy.reasons[reason]}
            </span>
          ) : null}
        </span>
        <span className="person-row-badges">
          <AccessPill access={person.access} />
        </span>
      </button>
    </li>
  );
}

/** An outside agent among the people (#552): its tile, never initials. */
function AgentListRow({
  row,
  offText,
  selected,
  onPick,
}: {
  row: AgentRow;
  /** That a restore switched it off, in place of what else its key says. */
  offText: string | null;
  selected: boolean;
  onPick: () => void;
}) {
  const ending = rowKeyEnding(row);
  const roles = agentRoles(row);
  const meta = offText ? null : agentRowMeta(row, agentsCopy.keyRevoked);
  return (
    <li>
      <button
        type="button"
        className="person-row agent-row"
        aria-current={selected ? "true" : undefined}
        title={[
          row.name,
          agentRowSubLine(row, new Date()),
          roles,
          offText ?? meta?.text,
        ]
          .filter(Boolean)
          .join(" · ")}
        onClick={onPick}
      >
        <SourceTile source={programSource(row)} />
        <span className="person-row-text">
          <span className="person-row-name agent-row-name">
            <ProgramBadge kind={row.kind} />
            <span className="person-row-full">{row.name}</span>
          </span>
          <span className="person-row-meta">
            {agentRowSubLine(row, new Date())}
          </span>
          {/* The trailing meta rides the last line: in the narrow tray it
              would otherwise squeeze the name out. */}
          <span className="agent-row-foot">
            <span className="person-row-meta agent-row-roles">{roles}</span>
            {meta?.kind === "pill" ? (
              <Badge icon={meta.icon}>{meta.text}</Badge>
            ) : meta ? (
              <span className="agent-row-key agent-row-writes">
                {meta.text}
              </span>
            ) : null}
            <span className="agent-row-key">{ending ?? agentsCopy.noKey}</span>
          </span>
          {offText ? <span className="person-row-off">{offText}</span> : null}
        </span>
      </button>
    </li>
  );
}

/** One of the list's filters, on the chip every other list filters with. */
function ListFilter<T extends string>({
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
  const choices = [
    { value: "all" as const, label: peopleCopy.all },
    ...options,
  ];
  const shown = choices.find((o) => o.value === value)?.label ?? peopleCopy.all;
  return (
    <ChipMenu
      label={`${label} ${shown}`}
      name={label}
      active={value !== "all"}
      onClear={() => onChange("all")}
      choice="single"
    >
      <ChipMenuRows selected={[value]}>
        {choices.map((o) => (
          <MenuOption
            key={o.value}
            id={o.value}
            label={o.label}
            onPick={() => onChange(o.value)}
          />
        ))}
      </ChipMenuRows>
    </ChipMenu>
  );
}

function PeopleTray({
  list,
  filter,
  marks,
  siteName,
  timeZone,
  selectedId,
  tab,
  kind,
  ticked,
  onTab,
  onKind,
  onFilter,
  onPick,
  onTick,
  onInvite,
  onPickAgent,
  onClose,
}: {
  list: PeopleList;
  filter: PeopleFilter;
  marks: RestoreMarks | null;
  siteName: string;
  timeZone: string;
  selectedId: string | null;
  tab: PeopleTab;
  kind: PeopleKind;
  ticked: Ticked;
  onTab: (tab: PeopleTab) => void;
  onKind: (kind: PeopleKind) => void;
  onFilter: (filter: PeopleFilter) => void;
  onPick: (id: string) => void;
  /** Both unset without a connection. */
  onTick?: (id: string) => void;
  onInvite?: () => void;
  onPickAgent: (id: string) => void;
  onClose?: () => void;
}) {
  const view = list.kind === "loaded" ? list.view : null;
  const agentsShown = kind === "agents";
  const alone = view && !agentsShown ? onlyYou(view) : false;
  const people =
    view && !agentsShown ? filterPeople(view.people, filter, marks) : [];
  const notInvited =
    view && !agentsShown ? filterNotInvited(view.not_invited, filter) : [];
  const rows = peopleByName(people, notInvited);
  const agentRows =
    view && agentsShown ? filterAgents(view.agents, filter, marks) : [];
  const offFilters = view
    ? restoreFilters(
        kind,
        agentsShown ? view.agents : view.people,
        marks,
        filter.access,
      )
    : [];
  const noAgents = agentsShown && view?.agents.length === 0;
  const shownCount = agentsShown ? agentRows.length : people.length;
  const [filterRow, folded] = useFolded();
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
      <SegmentedControl
        className="people-tabs"
        aria-label={peopleCopy.peopleAndRoles}
        selectedKeys={[tab === "roles" ? tab : kind]}
        onSelectionChange={onChoice<PeopleKind | "roles">((next) => {
          if (next !== "roles" && next !== kind) onKind(next);
          if (next === "roles" || tab === "roles")
            onTab(next === "roles" ? "roles" : "people");
        })}
      >
        <SegmentedControlItem id="people" fitLabel>
          {roleMatrixCopy.people}
        </SegmentedControlItem>
        <SegmentedControlItem
          id="agents"
          className="people-tab-programs"
          fitLabel
        >
          {agentsCopy.programsTab}
        </SegmentedControlItem>
        <SegmentedControlItem id="roles" fitLabel>
          {roleMatrixCopy.roles}
        </SegmentedControlItem>
      </SegmentedControl>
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
          {list.kind === "failed" || alone || noAgents ? null : (
            <div ref={filterRow} className="people-filters">
              <RecordSearch
                label={peopleCopy.filter}
                query={filter.query}
                onChange={(query) => onFilter({ ...filter, query })}
              />
              {view ? (
                <FilterFold
                  kind="filter"
                  folded={folded}
                  on={
                    Number(
                      filter.role !== "all" &&
                        !(agentsShown && filter.role === "guest"),
                    ) + Number(filter.access !== "all")
                  }
                >
                  <div className="people-selects">
                    {agentsShown ? (
                      <>
                        <ListFilter<Role>
                          label={peopleCopy.role}
                          value={filter.role === "guest" ? "all" : filter.role}
                          options={agentFilterRoles(view.agents).map((r) => ({
                            value: r,
                            label: r,
                          }))}
                          onChange={(role) => onFilter({ ...filter, role })}
                        />
                        {offFilters.length > 0 ? (
                          <ListFilter<PeopleFilter["access"]>
                            label={peopleCopy.access}
                            value={filter.access}
                            options={offFilters}
                            onChange={(access) =>
                              onFilter({ ...filter, access })
                            }
                          />
                        ) : null}
                      </>
                    ) : (
                      <>
                        <ListFilter<Role | "guest">
                          label={peopleCopy.role}
                          value={filter.role}
                          options={[
                            ...filterRoles(view).map((r) => ({
                              value: r,
                              label: r,
                            })),
                            {
                              value: "guest" as const,
                              label: peopleCopy.guests,
                            },
                          ]}
                          onChange={(role) => onFilter({ ...filter, role })}
                        />
                        <ListFilter<ListAccess | RestoreFilter>
                          label={peopleCopy.access}
                          value={filter.access}
                          options={[
                            ...accessStates.map((a) => ({
                              value: a,
                              label: peopleCopy.accessStates[a],
                            })),
                            ...offFilters,
                          ]}
                          onChange={(access) => onFilter({ ...filter, access })}
                        />
                      </>
                    )}
                  </div>
                </FilterFold>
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
            ) : noAgents ? null : view &&
              shownCount + notInvited.length === 0 ? (
              <div className="people-empty" role="status">
                {filter.query.trim() ? (
                  <>
                    <p className="hum-type-title-section people-empty-title">
                      {peopleCopy.noMatches(filter.query.trim())}
                    </p>
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      onClick={() => onFilter(NO_FILTER)}
                    >
                      {peopleCopy.clearFilters}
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
            ) : agentsShown ? (
              <ul aria-label={agentsCopy.programs}>
                {agentRows.map((row) => (
                  <AgentListRow
                    key={row.id}
                    row={row}
                    offText={
                      marks && agentOff(marks, row.id)
                        ? agentOffText(marks.day)
                        : null
                    }
                    selected={row.id === selectedId}
                    onPick={() => onPickAgent(row.id)}
                  />
                ))}
              </ul>
            ) : (
              <ul
                className={
                  onTick && view && view.not_invited.length > 0
                    ? "has-ticks"
                    : undefined
                }
                aria-label={peopleCopy.peopleAt(siteName)}
              >
                {rows.map((row) =>
                  row.access === "not_invited" ? (
                    <NotInvitedListRow
                      key={row.id}
                      person={row}
                      selected={row.id === selectedId}
                      ticked={ticked}
                      onTick={onTick ? () => onTick(row.id) : undefined}
                      onPick={() => onPick(row.id)}
                    />
                  ) : (
                    <PersonListRow
                      key={row.id}
                      row={row}
                      lockedTime={lockedTime.get(row.id) ?? null}
                      off={personOff(marks, row)}
                      offDay={marks?.day ?? ""}
                      selected={row.id === selectedId}
                      onPick={() => onPick(row.id)}
                    />
                  ),
                )}
              </ul>
            )}
          </div>
          {!agentsShown && onInvite && ticked.size > 0 ? (
            <div className="people-invite">
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={onInvite}
              >
                {notInvitedCopy.inviteCount(ticked.size)}
              </button>
            </div>
          ) : null}
          {view ? (
            <div className="tray-foot">
              <span>
                {agentsShown
                  ? agentCount(view.agents)
                  : peopleCopy.peopleAt(siteName)}
              </span>
              {agentsShown && shownCount === view.agents.length ? null : (
                <span className="tray-foot-count">
                  {shownCount !==
                  (agentsShown ? view.agents.length : view.people.length)
                    ? `${shownCount} / `
                    : ""}
                  {agentsShown ? view.agents.length : view.people.length}
                  {agentsShown || view.not_invited.length === 0
                    ? null
                    : ` · ${
                        notInvited.length === view.not_invited.length
                          ? ""
                          : `${notInvited.length} / `
                      }${notInvitedCopy.count(view.not_invited.length)}`}
                </span>
              )}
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

/** No programs yet (DESIGN.md "States"): the header's `Add agent or integration` stays the one primary. */
function AgentsEmpty() {
  return (
    <Empty>
      <EmptyTitle>{agentsCopy.emptyTitle}</EmptyTitle>
      <EmptyDescription>{agentsCopy.emptyBody}</EmptyDescription>
    </Empty>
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
  onRefused,
  openPerson = null,
  adding = false,
  kind: startKind = "people",
  agentsApi: givenAgentsApi,
  openAgentTrail,
  restore = null,
  landing: opened = null,
}: PeoplePageProps) {
  const compact = layout === "compact";
  const site = currentSite(session);
  const agentsApi = useMemo(
    () => givenAgentsApi ?? createAgentsApi(),
    [givenAgentsApi],
  );
  const [list, setList] = useState<PeopleList>({ kind: "loading" });
  const [chosenFilter, setFilter] = useState(NO_FILTER);
  const marks = useMemo(
    () => marksOf(restore?.off ?? null, site.time_zone),
    [restore?.off, site.time_zone],
  );
  // Without its marks, a restore's filter would hide everyone.
  const filter =
    marks === null && isRestoreFilter(chosenFilter.access)
      ? { ...chosenFilter, access: NO_FILTER.access }
      : chosenFilter;
  /** Kept until Hum has said what is off here, or the person moves first. */
  const [landing, setLanding] = useState(opened);
  const [tab, setTab] = useState<PeopleTab>("people");
  const [kind, setKind] = useState<PeopleKind>(startKind);
  // The agent page's detail, for the Last activity rail beside it.
  const [agentShown, setAgentShown] = useState<AgentDetail | null>(null);
  const [sheet, setSheet] = useState<SheetView>(
    openPerson
      ? { kind: "person", id: openPerson, issued: null }
      : adding
        ? { kind: "add" }
        : null,
  );
  const [ticks, setTicks] = useState<Ticked>(new Map());
  // Who the open invite dialog is for, as they were when it opened.
  const [inviting, setInviting] = useState<readonly NotInvitedPerson[] | null>(
    null,
  );
  const [refused, setRefused] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const trayRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const listRequest = useRef(0);

  const react = useCallback(
    (effect: FailureEffect, action?: string, at = site.name) => {
      switch (effect) {
        case "refused":
          void onRefused(action).then(() =>
            setRefused(peopleCopy.refusedBody(at, action)),
          );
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
    [notify, onPeopleChanged, onRefused, site.name],
  );
  const onFailure = useCallback(
    (failure: PeopleFailure, action?: string, at?: string) =>
      react(failureEffect(failure), action, at),
    [react],
  );
  const onAgentFailure = useCallback(
    (failure: AgentFailure, action?: string) =>
      react(agentFailureEffect(failure), action),
    [react],
  );

  /** True once this read is the list shown. `action`: what they were doing, if a refusal should name it. */
  const load = useCallback(
    async (action?: string) => {
      const request = ++listRequest.current;
      const result = await api.list(site.id);
      if (request !== listRequest.current) return false;
      if (result.ok) {
        setList({ kind: "loaded", view: result.value, at: new Date() });
        return true;
      }
      const effect = failureEffect(result.error);
      // A site they can't open any more is `not_found`.
      if (effect === "refused" || effect === "stale") react("refused", action);
      else if (effect === "signed_out") react(effect);
      setList((was) =>
        was.kind === "loaded" ? was : { kind: "failed", failure: result.error },
      );
      return false;
    },
    [api, site.id, react],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Loads again on reconnecting; offline it keeps what it saved.
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current) load();
    wasOnline.current = online;
  }, [online, load]);

  // One settled somewhere else, such as by the person setting a password,
  // makes this list older than the marks beside it.
  const lastMarks = useRef(marks);
  useEffect(() => {
    const was = lastMarks.current;
    lastMarks.current = marks;
    if (
      was &&
      marks &&
      (["agents", "invitations", "passwords"] as const).some((kind) =>
        [...was[kind]].some((id) => !marks[kind].has(id)),
      )
    )
      load();
  }, [marks, load]);

  const view = list.kind === "loaded" ? list.view : null;
  if (landing && view && !restore?.checking) {
    setLanding(null);
    const match = landingOn(landing, view, marks);
    if (match) {
      setFilter({ ...NO_FILTER, access: match.filter });
      // Named here, so it stays open once settling it takes it off the list.
      setSheet({
        kind: landing === "agents" ? "agent" : "person",
        id: match.id,
        issued: null,
      });
      setDrawerOpen(compact);
    }
  }
  const alone = view ? onlyYou(view) : false;
  const notInvited = view?.not_invited ?? NOBODY;
  // Someone invited meanwhile, here or by another Admin, is no longer ticked.
  const waiting = notInvited.filter((p) => ticks.has(p.id));
  const ticked: Ticked = new Map(
    waiting.map((p) => [p.id, ticks.get(p.id) ?? null]),
  );
  const firstId = view?.people[0]?.id ?? null;
  const firstAgentId = view?.agents[0]?.id ?? null;
  // Coming from the list after a restore, focus fell to the page with `Open`.
  const landed = opened !== null && landing === null && view !== null;
  useEffect(() => {
    if (!landed || document.activeElement !== document.body) return;
    const row = trayRef.current?.querySelector<HTMLElement>(
      '.person-row[aria-current="true"]',
    );
    row?.focus();
    if (document.activeElement === document.body) pageHeading()?.focus();
  }, [landed]);
  // The audit trail can open an agent by its id, as it opens a person.
  const openedAgent =
    sheet?.kind === "person" && view?.agents.some((a) => a.id === sheet.id)
      ? sheet.id
      : null;
  useEffect(() => {
    if (!openedAgent) return;
    setKind("agents");
    setSheet({ kind: "agent", id: openedAgent, issued: null });
  }, [openedAgent]);
  const shown: SheetView = openedAgent
    ? { kind: "agent", id: openedAgent, issued: null }
    : (sheet ??
      (kind === "agents"
        ? firstAgentId
          ? { kind: "agent", id: firstAgentId, issued: null }
          : null
        : firstId && !alone
          ? { kind: "person", id: firstId, issued: null }
          : null));
  const notInvitedShown =
    shown?.kind === "person"
      ? (notInvited.find((p) => p.id === shown.id) ?? null)
      : null;
  // Activity · N sits beside the person page (Foundation rule 13). The server
  // has none to give for someone Not invited, who has no role at any site.
  const personShown =
    tab !== "roles" && shown?.kind === "person"
      ? (view?.people.find((p) => p.id === shown.id) ?? null)
      : null;
  const selectedId =
    shown?.kind === "person" || shown?.kind === "agent"
      ? shown.id
      : shown?.kind === "added"
        ? shown.answer.person.id
        : null;
  const selectedRow = view?.people.find((p) => p.id === selectedId) ?? null;
  const selectedAgent = view?.agents.find((a) => a.id === selectedId) ?? null;
  const railAgent =
    tab !== "roles" && shown?.kind === "agent" && agentShown?.id === shown.id
      ? agentShown
      : null;

  const show = (next: SheetView) => {
    setLanding(null);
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

  const onAgentAdded = useCallback(
    (outcome: AgentAddOutcome) => {
      if (outcome.kind === "failed") {
        react(outcome.effect);
        setSheet(null);
        return;
      }
      setSheet({
        kind: "agent",
        id: outcome.answer.agent.id,
        issued: outcome.answer,
      });
      load();
    },
    [load, react],
  );
  // Once the agent page holds the new key, this page keeps no copy of it.
  const onKeyTaken = useCallback(
    () =>
      setSheet((was) =>
        was?.kind === "agent" && was.issued ? { ...was, issued: null } : was,
      ),
    [],
  );
  const onAgentGone = useCallback(() => {
    setSheet(null);
    load();
  }, [load]);

  const tray = (
    <PeopleTray
      list={list}
      filter={filter}
      marks={marks}
      siteName={site.name}
      timeZone={site.time_zone}
      selectedId={selectedId}
      tab={tab}
      kind={kind}
      ticked={ticked}
      onTab={(next) => {
        setLanding(null);
        setTab(next);
        setDrawerOpen(false);
        bodyRef.current?.scrollTo({ top: 0 });
      }}
      onKind={(next) => {
        setLanding(null);
        setKind(next);
        setFilter(NO_FILTER);
        setSheet(null);
        bodyRef.current?.scrollTo({ top: 0 });
      }}
      onFilter={(next) => {
        setLanding(null);
        setFilter(next);
      }}
      onPick={(id) => {
        show({ kind: "person", id, issued: null });
        load();
      }}
      onTick={
        online
          ? (id) =>
              setTicks((was) => {
                const next = new Map(was);
                if (!next.delete(id)) next.set(id, null);
                return next;
              })
          : undefined
      }
      onInvite={online ? () => setInviting(waiting) : undefined}
      onPickAgent={(id) => {
        show({ kind: "agent", id, issued: null });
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
        : shown?.kind === "add-agent"
          ? agentsCopy.addTitle
          : shown?.kind === "added"
            ? shown.answer.person.name
            : shown?.kind === "agent"
              ? (selectedAgent?.name ?? railAgent?.name ?? agentsCopy.programs)
              : kind === "agents"
                ? agentsCopy.programs
                : (selectedRow?.name ?? notInvitedShown?.name ?? null);
  const showAdd =
    tab === "people" &&
    online &&
    (kind === "agents" || !alone) &&
    list.kind !== "failed" &&
    shown?.kind !== "add" &&
    shown?.kind !== "add-agent" &&
    shown?.kind !== "added";
  const addIsSecondary =
    kind === "people" &&
    (notInvitedShown !== null ||
      (selectedRow?.access === "invited" &&
        (selectedRow.link?.expired === true ||
          personOff(marks, selectedRow) === "link")));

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
  else if (shown?.kind === "add-agent" && online)
    body = (
      <AddAgent
        site={site}
        sites={sites}
        people={view?.people ?? []}
        mayGiveCompanyRole={view?.may_give_company_role ?? false}
        signInSites={view?.sign_in_sites ?? []}
        online={online}
        api={agentsApi}
        onDone={onAgentAdded}
        onCancel={() => show(null)}
      />
    );
  else if (shown?.kind === "agent")
    body = (
      <AgentPage
        key={`agent:${shown.id}`}
        id={shown.id}
        issued={shown.issued}
        api={agentsApi}
        site={site}
        online={online}
        compact={compact}
        notify={notify}
        onFailure={onAgentFailure}
        onTaken={onKeyTaken}
        onShown={setAgentShown}
        onChanged={load}
        onGone={onAgentGone}
        onOpenTrail={
          openAgentTrail ? () => openAgentTrail(shown.id) : undefined
        }
        offSince={marks && agentOff(marks, shown.id) ? marks.day : null}
        onKeyIssued={() => restore?.settled("agents", shown.id)}
      />
    );
  else if (kind === "agents") body = <AgentsEmpty />;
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
  else if (notInvitedShown)
    body = (
      <NotInvitedPage
        key={`not-invited:${notInvitedShown.id}`}
        person={notInvitedShown}
        site={site}
        organisation={organisation}
        online={online}
        api={api}
        onInvite={() => setInviting([notInvitedShown])}
        onEmail={(email) => {
          setList((was) =>
            was.kind === "loaded"
              ? {
                  ...was,
                  view: {
                    ...was.view,
                    not_invited: was.view.not_invited.map((p) =>
                      p.id === notInvitedShown.id ? { ...p, email } : p,
                    ),
                  },
                }
              : was,
          );
          load();
        }}
        onStale={(gone) => {
          // Hum also says so to an Admin who just lost the site: the list tells.
          void load(refusedAction.addEmail).then((loaded) => {
            if (!gone || !loaded) return;
            notify(notInvitedCopy.noLongerWaiting(notInvitedShown.name));
            setSheet(null);
          });
        }}
        onFailure={(failure) => onFailure(failure, refusedAction.addEmail)}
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
        off={selectedRow && personOff(marks, selectedRow)}
        offDay={marks?.day}
        onSettled={() =>
          restore?.settled(
            marks?.passwords.has(shown.id) ? "passwords" : "invitations",
            shown.id,
          )
        }
        onChanged={(person: PersonDetail) => {
          setList((was) =>
            was.kind === "loaded"
              ? {
                  ...was,
                  view: {
                    ...withPerson(was.view, person),
                    agents: was.view.agents,
                    not_invited: was.view.not_invited,
                  },
                }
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
            ref={trayRef}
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
          ref={trayRef}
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
              onClick={() =>
                show({ kind: kind === "agents" ? "add-agent" : "add" })
              }
            >
              <Icon id="plus" size={iconSize.compact} />
              {kind === "agents" ? agentsCopy.addProgram : peopleCopy.addPerson}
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
      {!compact && railAgent ? (
        <AgentActivity
          agent={railAgent}
          timeZone={site.time_zone}
          rail
          onOpenTrail={
            openAgentTrail ? () => openAgentTrail(railAgent.id) : undefined
          }
        />
      ) : null}
      {inviting ? (
        <InviteDialog
          people={inviting}
          site={site}
          sites={sites}
          signInSites={view?.sign_in_sites ?? []}
          online={online}
          api={api}
          onAnswered={(left) => {
            // One person's invite from their page leaves the other ticks alone.
            setTicks((was) => {
              const next = new Map(was);
              for (const { id } of inviting) next.delete(id);
              for (const [id, reason] of left) next.set(id, reason);
              return next;
            });
            load();
          }}
          onStale={() => void load()}
          onFailure={(failure, at) =>
            onFailure(failure, refusedAction.invite, at)
          }
          onClose={() => {
            setInviting(null);
            load();
          }}
        />
      ) : null}
    </>
  );
}
