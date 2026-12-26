import type { WebhookInstall } from "@hum/session";
import { iconSize } from "@hum/tokens";
import { useEffect, useMemo, useRef, useState } from "react";
import { Checkbox } from "@/checkbox.tsx";
import { MenuSeparator } from "@/menu.tsx";
import { Modal, Secondary } from "../../asset-types/TypeDialogs.tsx";
import {
  ChipMenu,
  ChipMenuGroup,
  ChipMenuRows,
  MenuOption,
} from "../../audit/AuditTrailPage.tsx";
import { ANY } from "../../audit/chip-menu.ts";
import { clockText, shortWhen } from "../../audit-model.ts";
import { deliveryLogCopy as log } from "../../delivery-log/copy.ts";
import { type DeliveryDay, deliveryDays } from "../../delivery-log/model.ts";
import type { DeliveryRecordTarget } from "../../delivery-log-api.ts";
import { Icon } from "../../shell/Icon.tsx";
import { useMedia } from "../../use-media.ts";
import {
  createWebhookLogApi,
  type WebhookLogApi,
  type WebhookLogFilters,
  webhookResults,
} from "./api.ts";
import { webhookLogCopy as words } from "./copy.ts";
import { DeliverySheet } from "./DeliverySheet.tsx";
import {
  eventText,
  isFiltered,
  NO_WEBHOOK_FILTERS,
  recordOf,
  resultView,
  sinceLabel,
  toggleResult,
  waitReason,
  webhookChoices,
  webhookLogView,
  webhookName,
} from "./model.ts";
import { RecordLink, ResendStatus, ResultLine, ResultMark } from "./parts.tsx";
import { useWebhookLog } from "./useWebhookLog.ts";
import "./webhook-log.css";

type Row = ReturnType<typeof useWebhookLog>["state"]["rows"][number];

const SKELETON_AFTER_MS = 300;

/** What `Settings › Webhooks` (#1490) hands over to open its log. */
export interface WebhookDeliveryLogPageProps {
  siteId: string;
  siteName: string;
  /** Whose unsettled send this browser may ask about again. */
  personId: string;
  timeZone: string;
  online: boolean;
  /** Hum Cloud words an address inside a private network differently. */
  install: WebhookInstall;
  /** A webhook's `Show its deliveries`, or its trouble or skipped line. */
  initial?: Partial<WebhookLogFilters>;
  api?: WebhookLogApi;
  /** Back to the webhooks list. */
  onBack: () => void;
  onOpenRecord?: (target: DeliveryRecordTarget) => void;
  onSignedOut?: () => void;
  /** No longer an Admin here. The page has already dropped what it showed. */
  onRefused?: () => void;
}

/** `Settings › Webhooks › Webhook delivery log` (Webhook rules 6 and 8), Admin only. */
export function WebhookDeliveryLogPage(props: WebhookDeliveryLogPageProps) {
  return <LogPage key={`${props.siteId}:${props.personId}`} {...props} />;
}

function LogPage({
  siteId,
  siteName,
  personId,
  timeZone,
  online,
  install,
  initial,
  api: given,
  onBack,
  onOpenRecord,
  onSignedOut,
  onRefused,
}: WebhookDeliveryLogPageProps) {
  const api = useMemo(() => given ?? createWebhookLogApi(), [given]);
  const { state, dispatch, loadMore, sender, resend, lost } = useWebhookLog({
    api,
    siteId,
    personId,
    online,
    initial: { ...NO_WEBHOOK_FILTERS, ...initial },
    onSignedOut,
    onRefused,
  });
  const narrow = useMedia("(max-width: 767px)");
  const [opened, setOpened] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const focusFrom = useRef<number | null>(null);

  useEffect(() => heading.current?.focus(), []);
  useEffect(() => {
    const from = focusFrom.current;
    if (from === null || state.more === "loading") return;
    focusFrom.current = null;
    list.current?.querySelector<HTMLElement>(`[data-index="${from}"]`)?.focus();
  }, [state.more]);
  // Settling a send can take away the button that had focus.
  useEffect(() => {
    if (resend.kind !== "sending" && document.activeElement === document.body)
      (dock.current ?? heading.current)?.focus({ preventScroll: true });
  }, [resend.kind]);

  const view = webhookLogView(state, online);
  const filtered = isFiltered(state.filters);
  const days = deliveryDays(state.rows, timeZone, new Date());
  const chosen = state.rows.filter(({ id }) => state.chosen.has(id));
  const reasonFor = (rows: readonly Row[]) =>
    waitReason({
      rows,
      webhooks: state.webhooks,
      online,
      readOnly: state.readOnly,
      resend,
    });
  const reload = () => {
    sender.dismiss();
    dispatch({ type: "reload" });
  };
  const setFilters = (filters: WebhookLogFilters) =>
    dispatch({ type: "filters", filters });
  const older = () => {
    focusFrom.current = state.rows.length;
    loadMore();
  };
  const listProps: ListProps = {
    days,
    siteName,
    timeZone,
    install,
    chosen: state.chosen,
    onChoose: (ids, on) => dispatch({ type: "choose", ids, on }),
    onOpen: setOpened,
    onOpenRecord,
  };
  const openRow = state.rows.find(({ id }) => id === opened);

  return (
    <main className="dlog-page whlog-page">
      <header className="dlog-head">
        {narrow ? (
          <button type="button" className="dlog-back" onClick={onBack}>
            <Icon id="chevron-right" size={iconSize.compact} />
            {words.webhooks()}
          </button>
        ) : (
          <nav aria-label={log.breadcrumb()}>
            <ol className="sheet-crumbs is-chevron">
              <li>{words.settings()}</li>
              <li>
                <button type="button" className="dlog-crumb" onClick={onBack}>
                  {words.webhooks()}
                </button>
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
          {view === "list" && !filtered ? (
            <span className="dlog-count">{log.entries(state.total)}</span>
          ) : null}
          {view === "empty" || view === "refused" ? null : (
            <button
              type="button"
              className="hum-btn hum-btn--secondary dlog-refresh"
              disabled={!online || view === "loading"}
              onClick={reload}
            >
              <Icon id="refresh" size={iconSize.small} />
              {log.refresh()}
            </button>
          )}
        </div>
        {view === "refused" ? null : (
          <p className="dlog-subtitle">{words.subtitle(siteName)}</p>
        )}

        {!online && state.loadedAt ? (
          <div className="audit-offline dlog-offline" role="status">
            <Icon id="wifi-off" size={16} />
            <p className="audit-strip-body">
              {words.offline(clockText(state.loadedAt, timeZone))}
            </p>
          </div>
        ) : null}

        {view === "loading" || view === "noMatches" || view === "list" ? (
          <Filters
            filters={state.filters}
            webhooks={webhookChoices(state)}
            timeZone={timeZone}
            online={online}
            narrow={narrow}
            matches={
              filtered && view !== "loading" ? log.matches(state.total) : null
            }
            onSet={(patch) => setFilters({ ...state.filters, ...patch })}
            onClear={() => setFilters(NO_WEBHOOK_FILTERS)}
          />
        ) : null}

        {view === "refused" ? (
          <div className="audit-state" role="alert">
            <p className="audit-state-title">{words.refusedTitle(siteName)}</p>
          </div>
        ) : view === "failed" || view === "offline" ? (
          <div className="audit-state" role="alert">
            <p className="audit-state-title">{words.failedTitle()}</p>
            <p className="audit-state-body">
              {view === "offline" ? log.offlineNothing() : log.failedBody()}
            </p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online}
              onClick={reload}
            >
              {log.tryAgain()}
            </button>
          </div>
        ) : view === "empty" ? (
          <div className="audit-state dlog-empty">
            <Icon id="history" size={iconSize.large} />
            <p className="audit-state-title">{words.emptyTitle()}</p>
            <p className="audit-state-body">{words.emptyBody(siteName)}</p>
          </div>
        ) : view === "noMatches" ? (
          <div className="audit-state">
            <p className="audit-state-body">{words.noMatches()}</p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online}
              onClick={() => setFilters(NO_WEBHOOK_FILTERS)}
            >
              {log.clearFilters()}
            </button>
          </div>
        ) : (
          <div
            ref={list}
            className="dlog-list"
            aria-busy={view === "loading" || undefined}
          >
            {view === "loading" ? (
              <Loading narrow={narrow} />
            ) : narrow ? (
              <StackedList {...listProps} />
            ) : (
              <Ledger {...listProps} />
            )}
          </div>
        )}

        {view === "list" ? (
          <Footer
            shown={state.rows.length}
            total={state.total}
            last={state.next === null}
            more={state.more}
            online={online}
            onOlder={older}
          />
        ) : null}
      </div>

      {view !== "refused" &&
      opened === null &&
      (chosen.length > 0 || resend.kind !== "idle") ? (
        <div ref={dock} className="whlog-dock" tabIndex={-1}>
          <ResendStatus
            state={resend}
            rows={state.rows}
            timeZone={timeZone}
            online={online}
            onAgain={sender.again}
            onRelease={sender.release}
            onDismiss={sender.dismiss}
            onOpen={setOpened}
          />
          {chosen.length > 0 ? (
            <SendChosen
              count={chosen.length}
              sending={resend.kind === "sending"}
              waits={reasonFor(chosen)}
              onSend={() =>
                chosen.length > 1
                  ? setConfirming(true)
                  : sender.start(chosen.map(({ id }) => id))
              }
              onClear={() =>
                dispatch({
                  type: "choose",
                  ids: [...state.chosen],
                  on: false,
                })
              }
            />
          ) : null}
        </div>
      ) : null}

      {confirming && view === "list" && chosen.length > 1 ? (
        <Modal
          width={480}
          title={words.confirmTitle(chosen.length)}
          intro={words.confirmBody()}
          busy={false}
          onClose={() => setConfirming(false)}
          onSubmit={() => {
            setConfirming(false);
            sender.start(chosen.map(({ id }) => id));
          }}
          body={null}
          note={reasonFor(chosen)}
          actions={
            <>
              <Secondary
                busy={false}
                label={words.cancel()}
                onClick={() => setConfirming(false)}
              />
              <button
                type="submit"
                className="hum-btn hum-btn--primary"
                disabled={reasonFor(chosen) !== null}
              >
                {words.sendCount(chosen.length)}
              </button>
            </>
          }
        />
      ) : null}

      {opened !== null && view !== "refused" ? (
        <DeliverySheet
          key={opened}
          id={opened}
          row={openRow}
          api={api}
          siteId={siteId}
          timeZone={timeZone}
          install={install}
          online={online}
          resend={resend}
          rows={state.rows}
          reasonFor={reasonFor}
          onSend={() => sender.start([opened])}
          onAgain={sender.again}
          onRelease={sender.release}
          onDismiss={sender.dismiss}
          onOpen={setOpened}
          onOpenRecord={onOpenRecord}
          onLost={lost}
          onClose={() => setOpened(null)}
        />
      ) : null}
    </main>
  );
}

function SendChosen({
  count,
  sending,
  waits,
  onSend,
  onClear,
}: {
  count: number;
  sending: boolean;
  waits: string | null;
  onSend: () => void;
  onClear: () => void;
}) {
  return (
    <div className="whlog-chosen">
      <span className="dlog-match" role="status">
        {words.chosen(count)}
      </span>
      <button
        type="button"
        className="audit-link"
        disabled={sending}
        onClick={onClear}
      >
        {words.clearChosen()}
      </button>
      {waits ? (
        <span id="whlog-chosen-waits" className="whlog-waits">
          {waits}
        </span>
      ) : null}
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        disabled={waits !== null}
        aria-describedby={waits ? "whlog-chosen-waits" : undefined}
        aria-busy={sending || undefined}
        aria-disabled={sending || undefined}
        onClick={sending ? undefined : onSend}
      >
        {sending ? words.sending() : words.sendCount(count)}
      </button>
    </div>
  );
}

function Filters({
  filters,
  webhooks,
  timeZone,
  online,
  narrow,
  matches,
  onSet,
  onClear,
}: {
  filters: WebhookLogFilters;
  webhooks: readonly { id: string; name: string }[];
  timeZone: string;
  online: boolean;
  narrow: boolean;
  matches: string | null;
  onSet: (patch: Partial<WebhookLogFilters>) => void;
  onClear: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { results, webhookId, since } = filters;
  const sinceText = since && sinceLabel(since, timeZone, new Date());
  const chips = [
    {
      active: results.length > 0,
      chip: (
        <ChipMenu
          key="result"
          label={log.filter.chip(
            words.columns.result(),
            results.length > 0
              ? results.map((r) => words.result[r]()).join(", ")
              : log.filter.all(),
          )}
          name={words.columns.result()}
          active={results.length > 0}
          onClear={() => onSet({ results: [] })}
          choice="multiple"
        >
          <ChipMenuRows>
            <ChipMenuGroup
              choice="single"
              selected={results.length === 0 ? [ANY] : []}
            >
              <MenuOption
                id={ANY}
                label={words.allResults()}
                onPick={() => onSet({ results: [] })}
              />
            </ChipMenuGroup>
            <MenuSeparator />
            <ChipMenuGroup choice="multiple" selected={results}>
              {webhookResults.map((choice) => (
                <MenuOption
                  key={choice}
                  id={choice}
                  label={words.result[choice]()}
                  icon={<ResultMark result={choice} />}
                  onPick={() =>
                    onSet({ results: toggleResult(results, choice) })
                  }
                />
              ))}
            </ChipMenuGroup>
          </ChipMenuRows>
        </ChipMenu>
      ),
    },
    {
      active: webhookId !== null,
      chip: (
        <ChipMenu
          key="webhook"
          label={log.filter.chip(
            words.columns.webhook(),
            webhookId
              ? (webhooks.find(({ id }) => id === webhookId)?.name ??
                  log.filter.unavailable())
              : log.filter.all(),
          )}
          name={words.columns.webhook()}
          active={webhookId !== null}
          onClear={() => onSet({ webhookId: null })}
          choice="single"
        >
          <ChipMenuRows selected={[webhookId ?? ANY]}>
            <MenuOption
              id={ANY}
              label={words.allWebhooks()}
              onPick={() => onSet({ webhookId: null })}
            />
            {webhooks.map(({ id, name }) => (
              <MenuOption
                key={id}
                id={id}
                label={name}
                onPick={() => onSet({ webhookId: id })}
              />
            ))}
          </ChipMenuRows>
        </ChipMenu>
      ),
    },
    ...(since && sinceText
      ? [
          {
            active: true,
            chip: (
              <ChipMenu
                key="since"
                label={sinceText}
                name={log.columns.when()}
                active
                onClear={() => onSet({ since: null })}
                choice="single"
              >
                <ChipMenuRows selected={[since]}>
                  <MenuOption
                    id={ANY}
                    label={words.anyTime()}
                    onPick={() => onSet({ since: null })}
                  />
                  <MenuOption
                    id={since}
                    label={sinceText}
                    onPick={() => onSet({ since })}
                  />
                </ChipMenuRows>
              </ChipMenu>
            ),
          },
        ]
      : []),
  ];
  const folded = narrow && !expanded;
  const hidden = folded ? chips.filter(({ active }) => !active).length : 0;
  return (
    <fieldset className="audit-filters" disabled={!online}>
      <legend className="sr-only">{log.filters()}</legend>
      {chips.filter(({ active }) => !folded || active).map(({ chip }) => chip)}
      {narrow && (hidden > 0 || expanded) ? (
        <button
          type="button"
          className="audit-chip dlog-more"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? log.filter.fewer() : log.filter.more(hidden)}
        </button>
      ) : null}
      {isFiltered(filters) ? (
        <span className="dlog-filter-end">
          <button type="button" className="audit-link" onClick={onClear}>
            {log.clearFilters()}
          </button>
          {matches ? (
            <span className="dlog-match" role="status">
              {matches}
            </span>
          ) : null}
        </span>
      ) : null}
    </fieldset>
  );
}

interface ListProps {
  days: DeliveryDay<Row>[];
  siteName: string;
  timeZone: string;
  install: WebhookInstall;
  chosen: ReadonlySet<string>;
  onChoose: (ids: readonly string[], on: boolean) => void;
  onOpen: (id: string) => void;
  onOpenRecord: ((target: DeliveryRecordTarget) => void) | undefined;
}

/** Rows of a removed webhook can't be sent again, so they have no tick box. */
const sendable = (days: ListProps["days"]) =>
  days.flatMap(({ entries }) => entries).filter(({ removed }) => !removed);

function ChooseAll({
  days,
  chosen,
  onChoose,
  labelled,
}: Pick<ListProps, "days" | "chosen" | "onChoose"> & { labelled: boolean }) {
  const ids = sendable(days).map(({ id }) => id);
  const on = ids.filter((id) => chosen.has(id)).length;
  if (ids.length === 0) return null;
  return (
    <Checkbox
      isSelected={on === ids.length}
      isIndeterminate={on > 0 && on < ids.length}
      onChange={(next) => onChoose(ids, next)}
      aria-label={labelled ? undefined : words.chooseAll()}
    >
      {labelled ? words.chooseAll() : undefined}
    </Checkbox>
  );
}

function ChooseRow({
  row,
  timeZone,
  chosen,
  onChoose,
}: { row: Row } & Pick<ListProps, "timeZone" | "chosen" | "onChoose">) {
  return row.removed ? null : (
    <Checkbox
      isSelected={chosen.has(row.id)}
      onChange={(next) => onChoose([row.id], next)}
      aria-label={words.chooseRow(
        words.row(
          row.name,
          eventText(row.event),
          clockText(row.created_at, timeZone),
        ),
      )}
    />
  );
}

function LedgerHead({ choose }: { choose?: React.ReactNode }) {
  return (
    <thead>
      <tr>
        <th scope="col" className="whlog-col-choose">
          {choose ?? <span className="sr-only">{words.columns.choose()}</span>}
        </th>
        <th scope="col" className="dlog-col-when">
          {log.columns.when()}
        </th>
        <th scope="col" className="whlog-col-webhook">
          {words.columns.webhook()}
        </th>
        <th scope="col" className="whlog-col-event">
          {log.columns.event()}
        </th>
        <th scope="col" className="whlog-col-record">
          {log.columns.record()}
        </th>
        <th scope="col">{words.columns.result()}</th>
        <th scope="col" className="whlog-col-next">
          {words.columns.nextTry()}
        </th>
      </tr>
    </thead>
  );
}

function Ledger({
  days,
  siteName,
  timeZone,
  install,
  chosen,
  onChoose,
  onOpen,
  onOpenRecord,
}: ListProps) {
  let index = 0;
  return (
    <table
      className="audit-ledger dlog-ledger"
      aria-label={words.ledgerLabel(siteName)}
    >
      <LedgerHead
        choose={
          <ChooseAll
            days={days}
            chosen={chosen}
            onChoose={onChoose}
            labelled={false}
          />
        }
      />
      {days.map((day) => (
        <tbody key={day.key}>
          <tr className="audit-day">
            <th scope="rowgroup" colSpan={7}>
              {day.label}
            </th>
          </tr>
          {day.entries.map((row) => (
            <tr
              key={row.id}
              className="dlog-row whlog-row"
              data-index={index++}
              tabIndex={-1}
            >
              <td className="whlog-choose">
                <ChooseRow
                  row={row}
                  timeZone={timeZone}
                  chosen={chosen}
                  onChoose={onChoose}
                />
              </td>
              <td className="dlog-when">
                <time dateTime={row.created_at}>
                  {clockText(row.created_at, timeZone)}
                </time>
              </td>
              <td>
                <span className="whlog-name">{webhookName(row)}</span>
              </td>
              <td>
                <OpenButton row={row} timeZone={timeZone} onOpen={onOpen}>
                  {eventText(row.event)}
                </OpenButton>
              </td>
              <td>
                <RecordLink record={recordOf(row)} onOpen={onOpenRecord} />
              </td>
              <td>
                <ResultLine view={resultView(row, install)} />
              </td>
              <td className="dlog-when">
                {row.next_try
                  ? shortWhen(row.next_try, timeZone, new Date())
                  : null}
              </td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

function OpenButton({
  row,
  timeZone,
  onOpen,
  children,
}: {
  row: Row;
  timeZone: string;
  onOpen: (id: string) => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className="whlog-open"
      aria-haspopup="dialog"
      aria-label={words.row(
        webhookName(row),
        eventText(row.event),
        clockText(row.created_at, timeZone),
      )}
      onClick={() => onOpen(row.id)}
    >
      {children}
    </button>
  );
}

function StackedList({
  days,
  siteName,
  timeZone,
  install,
  chosen,
  onChoose,
  onOpen,
  onOpenRecord,
}: ListProps) {
  let index = 0;
  return (
    <section className="dlog-stacked" aria-label={words.ledgerLabel(siteName)}>
      <div className="whlog-choose-all">
        <ChooseAll days={days} chosen={chosen} onChoose={onChoose} labelled />
      </div>
      {days.map((day) => (
        <section
          key={day.key}
          className="dlog-stacked-day"
          aria-labelledby={`whlog-day-${day.key}`}
        >
          <h2 id={`whlog-day-${day.key}`} className="dlog-day">
            {day.label}
          </h2>
          <ol className="dlog-stacked-list">
            {day.entries.map((row) => (
              <li
                key={row.id}
                className="dlog-entry whlog-row whlog-entry"
                data-index={index++}
                tabIndex={-1}
              >
                <span className="whlog-choose">
                  <ChooseRow
                    row={row}
                    timeZone={timeZone}
                    chosen={chosen}
                    onChoose={onChoose}
                  />
                </span>
                <span className="whlog-entry-body">
                  <ResultLine view={resultView(row, install)} />
                  <OpenButton row={row} timeZone={timeZone} onOpen={onOpen}>
                    {words.entryLine(
                      clockText(row.created_at, timeZone),
                      webhookName(row),
                      eventText(row.event),
                    )}
                  </OpenButton>
                  {row.next_try ? (
                    <span className="dlog-entry-line">
                      {words.nextTry(
                        shortWhen(row.next_try, timeZone, new Date()),
                      )}
                    </span>
                  ) : null}
                  <RecordLink record={recordOf(row)} onOpen={onOpenRecord} />
                </span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </section>
  );
}

function Footer({
  shown,
  total,
  last,
  more,
  online,
  onOlder,
}: {
  shown: number;
  total: number;
  last: boolean;
  more: "idle" | "loading" | "failed";
  online: boolean;
  onOlder: () => void;
}) {
  return (
    <div className="audit-foot dlog-foot">
      <span className="dlog-foot-count">{log.showing(shown, total)}</span>
      {last ? (
        <p className="dlog-foot-end">{words.olderRemoved()}</p>
      ) : more === "failed" ? (
        <span className="dlog-foot-failed" role="alert">
          <ResultMark result="failed" />
          {log.olderFailed()}
          <button
            type="button"
            className="audit-link"
            disabled={!online}
            onClick={onOlder}
          >
            {log.tryAgain()}
          </button>
        </span>
      ) : (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          aria-busy={more === "loading" || undefined}
          disabled={!online || more === "loading"}
          onClick={onOlder}
        >
          {more === "loading" ? log.loadingOlder() : log.loadOlder()}
        </button>
      )}
    </div>
  );
}

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5];
const SKELETON_CELLS = [16, 36, 96, 170, 80, 160, 72];

function Loading({ narrow }: { narrow: boolean }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SKELETON_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <span className="sr-only" role="status">
        {words.loading()}
      </span>
      {!shown ? null : narrow ? (
        <ol className="dlog-stacked-list" aria-hidden="true">
          {SKELETON_ROWS.map((row) => (
            <li key={row} className="dlog-entry is-skeleton">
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
            {SKELETON_ROWS.map((row) => (
              <tr key={row} className="dlog-row is-skeleton">
                {SKELETON_CELLS.map((width) => (
                  <td key={width}>
                    <span className="hum-skeleton" style={{ width }} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
