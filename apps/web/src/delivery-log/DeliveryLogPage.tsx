import { iconSize } from "@hum/tokens";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { MenuSeparator } from "@/menu.tsx";
import {
  ChipMenu,
  ChipMenuGroup,
  ChipMenuRows,
  MenuOption,
} from "../audit/AuditTrailPage.tsx";
import { ANY, searchEscape } from "../audit/chip-menu.ts";
import {
  createDeliveryLogApi,
  type DeliveryChannel,
  type DeliveryEntry,
  type DeliveryFilters,
  type DeliveryLogApi,
  type DeliveryOutcome,
  type DeliveryRecipient,
  type DeliveryRecordTarget,
  type DeliverySchedule,
  deliveryOutcomes,
  NO_DELIVERY_FILTERS,
} from "../delivery-log-api.ts";
import { WordsBy } from "../people/WordsBy.tsx";
import { Icon } from "../shell/Icon.tsx";
import { deliveryLogCopy as words } from "./copy.ts";
import {
  activeFilterCount,
  channelChipLabel,
  channelIcon,
  channelText,
  clockText,
  countText,
  type DeliveryDay,
  deliveryDays,
  entryRecordView,
  eventText,
  logFooter,
  logView,
  matchText,
  monoSegments,
  type OutcomeView,
  outcomeChipLabel,
  outcomeIcon,
  outcomeView,
  personChipLabel,
  pickReport,
  type RecordView,
  recipientView,
  reportChipLabel,
  reportChoices,
  sameRecipient,
  scheduleChipLabel,
  scheduleChoices,
  scheduleText,
  showsChannelFilter,
  showsReportFilters,
  toggleOutcome,
} from "./model.ts";
import { useDeliveryLog } from "./useDeliveryLog.ts";

const SKELETON_AFTER_MS = 300;
const SEARCH_AFTER_MS = 200;

// Below 768px each row is a stacked entry, never a table.
const narrowQuery = "(max-width: 767px)";

function subscribeNarrow(onChange: () => void) {
  const media = window.matchMedia(narrowQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function useNarrow(): boolean {
  return useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(narrowQuery).matches,
  );
}

function useDelayed(on: boolean, ms: number): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!on) {
      setShown(false);
      return;
    }
    const timer = setTimeout(() => setShown(true), ms);
    return () => clearTimeout(timer);
  }, [on, ms]);
  return shown;
}

export interface DeliveryLogPageProps {
  siteId: string;
  siteName: string;
  /** Times and day headers read in the site's time zone. */
  timeZone: string;
  /** A mail service is set up at the site: the Channel chip shows. */
  emailAvailable: boolean;
  online: boolean;
  /** `email` when opened from the Mail service page's `Open delivery log`. */
  initialChannel?: DeliveryChannel | null;
  api?: DeliveryLogApi;
  /** Opens a row's record; rows link only when Hum says the Admin can open it. */
  onOpenRecord?: (target: DeliveryRecordTarget) => void;
  /** The narrow back link `Notifications`, and the breadcrumb's. */
  onBack?: () => void;
  onSignedOut?: () => void;
  onRefused?: () => void;
}

/** `Manage › Notifications › Delivery log` (Notifications rule 11), Admin only. */
export function DeliveryLogPage({
  siteId,
  siteName,
  timeZone,
  emailAvailable,
  online,
  initialChannel = null,
  api: apiProp,
  onOpenRecord,
  onBack,
  onSignedOut,
  onRefused,
}: DeliveryLogPageProps) {
  const api = useMemo(() => apiProp ?? createDeliveryLogApi(), [apiProp]);
  const initial = useMemo<DeliveryFilters>(
    () => ({ ...NO_DELIVERY_FILTERS, channel: initialChannel }),
    [initialChannel],
  );
  const log = useDeliveryLog({
    api,
    siteId,
    online,
    initial,
    ...(onSignedOut ? { onSignedOut } : {}),
    ...(onRefused ? { onRefused } : {}),
  });
  const { state } = log;
  const narrow = useNarrow();
  const view = logView(state, online);
  const showSkeleton = useDelayed(view === "loading", SKELETON_AFTER_MS);
  const days = deliveryDays(state.entries, timeZone, new Date());
  const foot = logFooter(state);
  const filtered = activeFilterCount(state.filters) > 0;
  const showChannel = showsChannelFilter(
    state.emailAvailable ?? emailAvailable,
    state.filters,
    state.entries,
  );
  const asOf =
    !online && state.loadedAt ? clockText(state.loadedAt, timeZone) : null;
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const focusFrom = useRef<number | null>(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  // After `Load older entries`, focus goes to the first new row.
  useEffect(() => {
    const from = focusFrom.current;
    if (from === null || state.more === "loading") return;
    focusFrom.current = null;
    list.current?.querySelector<HTMLElement>(`[data-index="${from}"]`)?.focus();
  }, [state.more]);

  const set = (patch: Partial<DeliveryFilters>) =>
    log.setFilters({ ...state.filters, ...patch });
  const clear = () => log.setFilters(NO_DELIVERY_FILTERS);
  const older = () => {
    focusFrom.current = state.entries.length;
    log.loadMore();
  };

  return (
    <main className="dlog-page">
      <header className="dlog-head">
        {narrow && onBack ? (
          <button type="button" className="dlog-back" onClick={onBack}>
            <Icon id="chevron-right" size={iconSize.compact} />
            {words.back()}
          </button>
        ) : (
          <nav aria-label={words.breadcrumb()}>
            <ol className="sheet-crumbs is-chevron">
              <li>{words.manage()}</li>
              <li>
                {onBack ? (
                  <button type="button" className="dlog-crumb" onClick={onBack}>
                    {words.notifications()}
                  </button>
                ) : (
                  words.notifications()
                )}
              </li>
              <li aria-current="page">{words.title()}</li>
            </ol>
          </nav>
        )}
      </header>
      <div className="dlog-body">
        <div className="dlog-title">
          <h1 ref={heading} tabIndex={-1} className="hum-type-title-page">
            {words.title()}
          </h1>
          {state.status === "loaded" && state.total > 0 ? (
            <span className="dlog-count">{countText(state)}</span>
          ) : null}
          {view === "empty" ? null : (
            <button
              type="button"
              className="hum-btn hum-btn--secondary dlog-refresh"
              disabled={!online || view === "loading"}
              onClick={log.reload}
            >
              <Icon id="refresh" size={iconSize.small} />
              {words.refresh()}
            </button>
          )}
        </div>
        <p className="dlog-subtitle">{words.subtitle(siteName)}</p>

        {asOf && view !== "offline" ? (
          <div className="audit-offline dlog-offline" role="status">
            <Icon id="wifi-off" size={16} />
            <p className="audit-strip-body">{words.offline(asOf)}</p>
          </div>
        ) : null}

        {view === "empty" || view === "offline" || view === "failed" ? null : (
          <Filters
            api={api}
            siteId={siteId}
            filters={state.filters}
            online={online}
            narrow={narrow}
            showChannel={showChannel}
            schedules={state.schedules}
            filtered={filtered}
            matchCount={
              filtered && state.status === "loaded" ? matchText(state) : null
            }
            onSet={set}
            onClear={clear}
          />
        )}

        {view === "failed" || view === "offline" ? (
          <div className="audit-state" role="alert">
            <p className="audit-state-title">{words.failedTitle()}</p>
            <p className="audit-state-body">
              {view === "offline" ? words.offlineNothing() : words.failedBody()}
            </p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online}
              onClick={log.reload}
            >
              {words.tryAgain()}
            </button>
          </div>
        ) : view === "empty" ? (
          <div className="audit-state dlog-empty">
            <Icon id="history" size={iconSize.large} />
            <p className="audit-state-title">{words.emptyTitle()}</p>
            <p className="audit-state-body">{words.emptyBody(siteName)}</p>
          </div>
        ) : view === "noMatches" ? (
          <>
            {narrow ? null : (
              <table
                className="audit-ledger dlog-ledger"
                aria-label={words.ledgerLabel(siteName)}
              >
                <LedgerHead />
              </table>
            )}
            <div className="audit-state">
              <p className="audit-state-body">{words.noMatches()}</p>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online}
                onClick={clear}
              >
                {words.clearFilters()}
              </button>
            </div>
          </>
        ) : (
          <div
            ref={list}
            className="dlog-list"
            aria-busy={view === "loading" ? true : undefined}
          >
            {view === "loading" ? (
              showSkeleton ? (
                <Skeleton narrow={narrow} />
              ) : (
                <span className="sr-only" role="status">
                  {words.loading()}
                </span>
              )
            ) : narrow ? (
              <StackedList
                days={days}
                schedules={state.schedules}
                siteName={siteName}
                timeZone={timeZone}
                onOpenRecord={onOpenRecord}
              />
            ) : (
              <Ledger
                days={days}
                schedules={state.schedules}
                siteName={siteName}
                timeZone={timeZone}
                onOpenRecord={onOpenRecord}
              />
            )}
          </div>
        )}

        {foot.kind === "none" ? null : (
          <div className="audit-foot dlog-foot">
            <span className="dlog-foot-count">{foot.text}</span>
            {foot.kind === "end" ? null : state.more === "failed" ? (
              <span className="dlog-foot-failed" role="alert">
                <OutcomeMark outcome="failed" />
                {words.olderFailed()}
                <button
                  type="button"
                  className="audit-link"
                  disabled={!online}
                  onClick={older}
                >
                  {words.tryAgain()}
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                aria-busy={state.more === "loading" ? true : undefined}
                disabled={!online || state.more === "loading"}
                onClick={older}
              >
                {state.more === "loading"
                  ? words.loadingOlder()
                  : words.loadOlder()}
              </button>
            )}
            {foot.kind === "end" ? (
              <p className="dlog-foot-end">{words.olderRemoved()}</p>
            ) : null}
          </div>
        )}
      </div>
    </main>
  );
}

function Filters({
  api,
  siteId,
  filters,
  online,
  narrow,
  showChannel,
  schedules,
  filtered,
  matchCount,
  onSet,
  onClear,
}: {
  api: DeliveryLogApi;
  siteId: string;
  filters: DeliveryFilters;
  online: boolean;
  narrow: boolean;
  showChannel: boolean;
  schedules: readonly DeliverySchedule[];
  filtered: boolean;
  matchCount: string | null;
  onSet: (patch: Partial<DeliveryFilters>) => void;
  onClear: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const outcome = (
    <ChipMenu
      key="outcome"
      label={outcomeChipLabel(filters.outcomes)}
      name={words.filter.outcome()}
      active={filters.outcomes.length > 0}
      onClear={() => onSet({ outcomes: [] })}
      choice="multiple"
    >
      <ChipMenuRows>
        <ChipMenuGroup
          choice="single"
          selected={filters.outcomes.length === 0 ? [ANY] : []}
        >
          <MenuOption
            id={ANY}
            label={words.filter.allOutcomes()}
            onPick={() => onSet({ outcomes: [] })}
          />
        </ChipMenuGroup>
        <MenuSeparator />
        <ChipMenuGroup choice="multiple" selected={filters.outcomes}>
          {deliveryOutcomes.map((o) => (
            <MenuOption
              key={o}
              id={o}
              label={words.outcome[o]()}
              icon={<OutcomeMark outcome={o} />}
              onPick={() =>
                onSet({ outcomes: toggleOutcome(filters.outcomes, o) })
              }
            />
          ))}
        </ChipMenuGroup>
      </ChipMenuRows>
    </ChipMenu>
  );
  const channel = showChannel ? (
    <ChipMenu
      key="channel"
      label={channelChipLabel(filters.channel)}
      name={words.filter.channel()}
      active={filters.channel !== null}
      onClear={() => onSet({ channel: null })}
      choice="single"
    >
      <ChipMenuRows selected={[filters.channel ?? ANY]}>
        {([null, "push", "email"] as const).map((c) => (
          <MenuOption
            key={c ?? ANY}
            id={c ?? ANY}
            label={c ? channelText(c) : words.filter.all()}
            icon={c ? <Icon id={channelIcon(c)} size={14} /> : undefined}
            onPick={() => onSet({ channel: c })}
          />
        ))}
      </ChipMenuRows>
    </ChipMenu>
  ) : null;
  const person = (
    <ChipMenu
      key="person"
      label={personChipLabel(filters.recipient)}
      name={words.filter.person()}
      active={filters.recipient !== null}
      onClear={() => onSet({ recipient: null })}
      choice="single"
    >
      <PersonMenu
        api={api}
        siteId={siteId}
        online={online}
        picked={filters.recipient}
        onPick={(recipient) => onSet({ recipient })}
      />
    </ChipMenu>
  );
  const report = (
    <ChipMenu
      key="report"
      label={reportChipLabel(filters.reportId, schedules)}
      name={words.filter.report()}
      active={filters.reportId !== null}
      onClear={() => onSet({ reportId: null })}
      choice="single"
    >
      <ChipMenuRows selected={[filters.reportId ?? ANY]}>
        <MenuOption
          id={ANY}
          label={words.filter.allReports()}
          onPick={() => onSet({ reportId: null })}
        />
        {reportChoices(schedules).map(({ id, name }) => (
          <MenuOption
            key={id}
            id={id}
            label={name}
            onPick={() => onSet(pickReport(filters, schedules, id))}
          />
        ))}
      </ChipMenuRows>
    </ChipMenu>
  );
  const schedule = (
    <ChipMenu
      key="schedule"
      label={scheduleChipLabel(filters.scheduleId, schedules)}
      name={words.filter.schedule()}
      active={filters.scheduleId !== null}
      onClear={() => onSet({ scheduleId: null })}
      choice="single"
    >
      <ChipMenuRows selected={[filters.scheduleId ?? ANY]}>
        <MenuOption
          id={ANY}
          label={words.filter.allSchedules()}
          onPick={() => onSet({ scheduleId: null })}
        />
        {scheduleChoices(schedules, filters.reportId).map((s) => (
          <MenuOption
            key={s.id}
            id={s.id}
            label={scheduleText(s)}
            onPick={() => onSet({ scheduleId: s.id })}
          />
        ))}
      </ChipMenuRows>
    </ChipMenu>
  );
  const chips = [
    { chip: outcome, active: filters.outcomes.length > 0 },
    ...(channel ? [{ chip: channel, active: filters.channel !== null }] : []),
    { chip: person, active: filters.recipient !== null },
    ...(showsReportFilters(filters, schedules)
      ? [
          { chip: report, active: filters.reportId !== null },
          { chip: schedule, active: filters.scheduleId !== null },
        ]
      : []),
  ];
  // Narrow web keeps the active chips and folds the rest under More filters.
  const folded = narrow && !expanded;
  const hidden = folded ? chips.filter((c) => !c.active).length : 0;
  return (
    <fieldset className="audit-filters" disabled={!online}>
      <legend className="sr-only">{words.filters()}</legend>
      {chips.filter((c) => !folded || c.active).map((c) => c.chip)}
      {narrow && (hidden > 0 || expanded) ? (
        <button
          type="button"
          className="audit-chip dlog-more"
          aria-expanded={expanded}
          onClick={() => setExpanded((was) => !was)}
        >
          {expanded ? words.filter.fewer() : words.filter.more(hidden)}
        </button>
      ) : null}
      {filtered ? (
        <span className="dlog-filter-end">
          <button type="button" className="audit-link" onClick={onClear}>
            {words.clearFilters()}
          </button>
          {matchCount ? (
            <span className="dlog-match" role="status">
              {matchCount}
            </span>
          ) : null}
        </span>
      ) : null}
    </fieldset>
  );
}

interface Search {
  status: "searching" | "found" | "failed";
  found: DeliveryRecipient[];
}

function PersonMenu({
  api,
  siteId,
  online,
  picked,
  onPick,
}: {
  api: DeliveryLogApi;
  siteId: string;
  online: boolean;
  picked: DeliveryRecipient | null;
  onPick: (recipient: DeliveryRecipient | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<Search>({
    status: "searching",
    found: [],
  });
  const [attempt, setAttempt] = useState(0);
  // The menu opens on the search field (`focusOnOpen` in chip-menu.ts).
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  useEffect(() => {
    if (!online) return;
    const request = new AbortController();
    setSearch((was) => ({ status: "searching", found: was.found }));
    // `attempt` asks again after a failed search.
    const timer = setTimeout(
      () => {
        void api.recipients(siteId, query.trim(), request.signal).then((r) => {
          if (request.signal.aborted) return;
          setSearch(
            r.ok
              ? { status: "found", found: r.value }
              : { status: "failed", found: [] },
          );
        });
      },
      query === "" && attempt === 0 ? 0 : SEARCH_AFTER_MS,
    );
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [api, siteId, online, query, attempt]);

  const choices = [
    ...(picked && !search.found.some((r) => sameRecipient(r, picked))
      ? [picked]
      : []),
    ...search.found,
  ];
  const key = (r: DeliveryRecipient) =>
    r.kind === "person" ? r.id : "@outside";
  return (
    <>
      <label className="audit-search dlog-person-search">
        <Icon id="search" size={14} />
        <span className="sr-only">{words.filter.search()}</span>
        <input
          ref={field}
          type="search"
          placeholder={words.filter.search()}
          value={query}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || searchEscape(query) !== "clear-query")
              return;
            e.preventDefault();
            e.stopPropagation();
            setQuery("");
          }}
        />
      </label>
      <ChipMenuRows search selected={[picked ? key(picked) : ANY]}>
        <MenuOption
          id={ANY}
          label={words.filter.anyone()}
          icon={<Icon id="person" size={14} />}
          onPick={() => onPick(null)}
        />
        {choices.map((r) => (
          <MenuOption
            key={key(r)}
            id={key(r)}
            label={
              r.kind === "person"
                ? r.address
                  ? `${r.name} · ${r.address}`
                  : r.name
                : words.outsideHum()
            }
            onPick={() => onPick(r)}
          />
        ))}
      </ChipMenuRows>
      <p className="dlog-person-note" role="status">
        {search.status === "searching"
          ? words.filter.searching()
          : search.status === "failed"
            ? words.filter.searchFailed()
            : search.found.length === 0
              ? words.filter.noPeople()
              : ""}
      </p>
      {search.status === "failed" ? (
        <button
          type="button"
          className="audit-link dlog-person-retry"
          onClick={() => setAttempt((n) => n + 1)}
        >
          {words.tryAgain()}
        </button>
      ) : null}
    </>
  );
}

function OutcomeMark({ outcome }: { outcome: DeliveryOutcome }) {
  return (
    <span className={`dlog-mark is-${outcome}`}>
      <Icon id={outcomeIcon[outcome]} size={iconSize.small} />
    </span>
  );
}

function OutcomeLine({ outcome }: { outcome: OutcomeView }) {
  return (
    <span className="dlog-outcome">
      <OutcomeMark outcome={outcome.outcome} />
      <span className="dlog-outcome-text">
        <span className="dlog-outcome-word">{outcome.word}</span>
        {outcome.detail ? (
          <span className="dlog-outcome-detail">
            {" · "}
            {monoSegments(outcome.detail, outcome.mono).map((s, i) =>
              s.mono ? (
                <span key={i} className="is-mono">
                  {s.text}
                </span>
              ) : (
                s.text
              ),
            )}
          </span>
        ) : null}
        {outcome.tried ? (
          <span className="dlog-tried"> {outcome.tried}</span>
        ) : null}
        {outcome.sealed ? (
          <span className="dlog-sealed">{words.sealed()}</span>
        ) : null}
      </span>
    </span>
  );
}

function RecordCell({
  record,
  onOpenRecord,
}: {
  record: RecordView | null;
  onOpenRecord: ((target: DeliveryRecordTarget) => void) | undefined;
}) {
  if (!record) return <span className="dlog-muted">{words.noRecord()}</span>;
  const body = (
    <>
      <Icon id={record.icon} size={14} />
      {record.kind ? (
        <span className="dlog-record-id">{record.kind}</span>
      ) : null}
      {record.code ? (
        <span className="dlog-record-id is-mono">{record.code}</span>
      ) : null}
      {record.title ? (
        <span className="dlog-record-title">{record.title}</span>
      ) : null}
      <WordsBy by={record.by} />
    </>
  );
  const target = record.target;
  return target && onOpenRecord ? (
    <button
      type="button"
      className="dlog-record is-link"
      title={record.label}
      onClick={() => onOpenRecord(target)}
    >
      {body}
    </button>
  ) : (
    <span className="dlog-record" title={record.label}>
      {body}
    </span>
  );
}

function RecipientCell({ entry }: { entry: DeliveryEntry }) {
  const who = recipientView(entry);
  return (
    <span className="dlog-recipient">
      <span className="dlog-recipient-name" title={who.name}>
        {who.name}
      </span>
      {who.address ? (
        <span className="dlog-address" title={who.address}>
          {who.address}
        </span>
      ) : null}
    </span>
  );
}

interface ListProps {
  days: DeliveryDay[];
  schedules: readonly DeliverySchedule[];
  siteName: string;
  timeZone: string;
  onOpenRecord: ((target: DeliveryRecordTarget) => void) | undefined;
}

function LedgerHead() {
  return (
    <thead>
      <tr>
        <th scope="col" className="dlog-col-when">
          {words.columns.when()}
        </th>
        <th scope="col" className="dlog-col-channel">
          {words.columns.channel()}
        </th>
        <th scope="col" className="dlog-col-event">
          {words.columns.event()}
        </th>
        <th scope="col" className="dlog-col-recipient">
          {words.columns.recipient()}
        </th>
        <th scope="col" className="dlog-col-record">
          {words.columns.record()}
        </th>
        <th scope="col">
          <span className="dlog-outcome-head">
            {words.columns.outcome()}
            <span
              className="dlog-info"
              role="img"
              aria-label={words.outcomeTip()}
              title={words.outcomeTip()}
            >
              <Icon id="information" size={14} />
            </span>
          </span>
        </th>
      </tr>
    </thead>
  );
}

function Ledger({
  days,
  schedules,
  siteName,
  timeZone,
  onOpenRecord,
}: ListProps) {
  let index = 0;
  return (
    <table
      className="audit-ledger dlog-ledger"
      aria-label={words.ledgerLabel(siteName)}
    >
      <LedgerHead />
      {days.map((day) => (
        <tbody key={day.key}>
          <tr className="audit-day">
            <th scope="rowgroup" colSpan={6}>
              {day.label}
            </th>
          </tr>
          {day.entries.map((entry) => {
            const event = eventText(entry);
            const at = index++;
            return (
              <tr
                key={`${entry.channel}:${entry.id}`}
                className="dlog-row"
                data-index={at}
                tabIndex={-1}
              >
                <td className="dlog-when">
                  <time dateTime={entry.created_at}>
                    {clockText(entry.created_at, timeZone)}
                  </time>
                </td>
                <td>
                  <span className="dlog-channel">
                    <Icon id={channelIcon(entry.channel)} size={14} />
                    {channelText(entry.channel)}
                  </span>
                </td>
                <td>
                  <span className="dlog-trunc" title={event}>
                    {event}
                  </span>
                </td>
                <td>
                  <RecipientCell entry={entry} />
                </td>
                <td>
                  <RecordCell
                    record={entryRecordView(entry, schedules)}
                    onOpenRecord={onOpenRecord}
                  />
                </td>
                <td>
                  <OutcomeLine outcome={outcomeView(entry)} />
                </td>
              </tr>
            );
          })}
        </tbody>
      ))}
    </table>
  );
}

function StackedList({
  days,
  schedules,
  siteName,
  timeZone,
  onOpenRecord,
}: ListProps) {
  let index = 0;
  return (
    <section className="dlog-stacked" aria-label={words.ledgerLabel(siteName)}>
      {days.map((day) => (
        <section
          key={day.key}
          className="dlog-stacked-day"
          aria-labelledby={`dlog-day-${day.key}`}
        >
          <h2 id={`dlog-day-${day.key}`} className="dlog-day">
            {day.label}
          </h2>
          <ol className="dlog-stacked-list">
            {day.entries.map((entry) => {
              const at = index++;
              return (
                <li
                  key={`${entry.channel}:${entry.id}`}
                  className="dlog-entry"
                  data-index={at}
                  tabIndex={-1}
                >
                  <OutcomeLine outcome={outcomeView(entry)} />
                  <span className="dlog-entry-line">
                    <time dateTime={entry.created_at}>
                      {words.stackedLine(
                        clockText(entry.created_at, timeZone),
                        channelText(entry.channel),
                        eventText(entry),
                      )}
                    </time>
                  </span>
                  <RecipientCell entry={entry} />
                  <RecordCell
                    record={entryRecordView(entry, schedules)}
                    onOpenRecord={onOpenRecord}
                  />
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </section>
  );
}

function Skeleton({ narrow }: { narrow: boolean }) {
  const rows = Array.from({ length: 6 }, (_, i) => i);
  return narrow ? (
    <ol className="dlog-stacked-list" aria-hidden="true">
      {rows.map((i) => (
        <li key={i} className="dlog-entry is-skeleton">
          <span className="hum-skeleton" style={{ width: 160 }} />
          <span className="hum-skeleton" style={{ width: 220 }} />
          <span className="hum-skeleton" style={{ width: 120 }} />
        </li>
      ))}
    </ol>
  ) : (
    <table className="audit-ledger dlog-ledger" aria-hidden="true">
      <LedgerHead />
      <tbody>
        {rows.map((i) => (
          <tr key={i} className="dlog-row is-skeleton">
            <td className="dlog-col-when">
              <span className="hum-skeleton" style={{ width: 36 }} />
            </td>
            <td className="dlog-col-channel">
              <span className="hum-skeleton" style={{ width: 56 }} />
            </td>
            <td className="dlog-col-event">
              <span className="hum-skeleton" style={{ width: 170 }} />
            </td>
            <td className="dlog-col-recipient">
              <span className="hum-skeleton" style={{ width: 120 }} />
            </td>
            <td className="dlog-col-record">
              <span className="hum-skeleton" style={{ width: 140 }} />
            </td>
            <td>
              <span className="hum-skeleton" style={{ width: 160 }} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
