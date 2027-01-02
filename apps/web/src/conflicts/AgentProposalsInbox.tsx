import {
  type AgentProposalDetail,
  type AgentProposalQueueRow,
  type AgentProposalSource,
  type AgentProposalView,
  agentGrantCopy,
  agentGrantCount,
  auditSourceName,
  isCreateProposal,
  type ProposalTarget,
  proposalTarget,
  rejectNeedsNewLook,
  siteClock,
  type WorkOrdersView,
  whatChanges,
} from "@hum/session";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Select } from "@/select.tsx";
import type {
  AgentProposalsApi,
  ProposalFailure,
} from "../agent-proposals-api.ts";
import { proposalsCopy as copy } from "../agent-proposals-copy.ts";
import {
  barredView,
  confirmBody,
  createTitle,
  decisionToast,
  earlierWord,
  keepOpen,
  lateLine,
  madeRecord,
  makesRecord,
  mayEdit,
  newRecordWord,
  nextAfter,
  openMadeWord,
  openWord,
  type ProposalAct,
  type ProposalPick,
  proposalKey,
  proposers,
  queueChange,
  refusalOf,
  roleText,
  rowTitle,
  staleCommentDecision,
  startUndo,
  stillHidden,
  trayRows,
  undoLine,
  whenText,
  withDecided,
} from "../agent-proposals-model.ts";
import { agentsCopy } from "../agents-copy.ts";
import { programSource } from "../agents-model.ts";
import { SourceGlyph } from "../audit/AuditEntry.tsx";
import { conflictsCopy } from "../conflicts-copy.ts";
import { inboxScreen } from "../conflicts-model.ts";
import { ProgramBadge } from "../people/ProgramBadge.tsx";
import { WordsBy } from "../people/WordsBy.tsx";
import { Icon } from "../shell/Icon.tsx";
import { EmptyView, LoadFailed } from "../shell/States.tsx";
import type { NotifyStaleProposal, ToastAction } from "../shell/Toast.tsx";
import type { IconId, Layout } from "../shell-model.ts";
import { age } from "../triage-model.ts";
import type { WorkOrdersApi } from "../work-orders-api.ts";
import {
  type BlockKeys,
  type DecideAnswer,
  ProposalBlock,
} from "./ProposalBlock.tsx";
import { RowSecond, SheetHead, SheetTitle } from "./SheetParts.tsx";
import { UndoToast } from "./UndoToast.tsx";
import { useProposalUndo } from "./useProposalUndo.ts";

const POLL_MS = 15_000;

type Queue =
  | { kind: "loading" }
  | {
      kind: "loaded";
      rows: AgentProposalQueueRow[];
      at: number;
      kept: AgentProposalQueueRow | undefined;
    }
  | { kind: "failed" };

type Detail =
  | { kind: "loading"; id: string }
  | { kind: "loaded"; id: string; detail: AgentProposalDetail }
  | { kind: "failed"; id: string };

/** Records a source can open from here. */
const OPENS: ReadonlySet<AgentProposalSource["kind"]> = new Set([
  "work_order",
  "asset",
  "location",
  "request",
]);

const RECORD_ICONS: Record<ProposalTarget, IconId> = {
  work_order: "work-order",
  asset: "cube",
  location: "pin",
  request: "flag",
};

/**
 * Conflict Inbox › `Agent proposals` (DESIGN.md #554, layout B): the
 * `From` select and rows oldest first in the tray, one proposal in the sheet, and
 * the agent in the 260px rail. Compact web pushes the sheet over the list.
 * A decision leaves the list at once; Undo brings it back.
 */
export function AgentProposalsInbox({
  api,
  workOrders,
  siteId,
  siteName,
  timeZone,
  layout,
  online,
  segments,
  notify,
  notifyStale = () => (_saved, text) => {
    if (text) notify(text);
  },
  onOpenRecord,
  waiting,
  onCountsChanged,
}: {
  api: AgentProposalsApi;
  /** The site's people, shifts and crews, read once Edit needs them. */
  workOrders?: Pick<WorkOrdersApi, "list">;
  siteId: string;
  siteName: string;
  timeZone: string;
  layout: Layout;
  online: boolean;
  /** The tray's segmented control, shared with the other segments. */
  segments: ReactNode;
  notifyStale?: NotifyStaleProposal | undefined;
  notify: (text: string, done?: boolean, action?: ToastAction) => void;
  onOpenRecord: (table: string, id: string) => void;
  /** The tab's count, polled apart from the queue. */
  waiting: number | null;
  onCountsChanged: () => void;
}) {
  const [queue, setQueue] = useState<Queue>({ kind: "loading" });
  const [from, setFrom] = useState<string | null>(null);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const [unsaved, setUnsaved] = useState<{ id: string; text: string } | null>(
    null,
  );
  const [options, setOptions] = useState<WorkOrdersView | null>(null);
  const [pushed, setPushed] = useState(false);
  const blockKeys = useRef<BlockKeys>(null);
  const mainRef = useRef<HTMLElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const listScroll = useRef(0);
  const counts = useRef(onCountsChanged);
  counts.current = onCountsChanged;

  const all = queue.kind === "loaded" ? queue.rows : [];
  const kept = queue.kind === "loaded" ? queue.kept : undefined;
  const programs = useMemo(
    () => proposers(trayRows(kept ? [...all, kept] : all, null, gone)),
    [all, kept, gone],
  );
  // A program with nothing left to decide leaves the select, so everyone's show.
  const agent = programs.some((p) => p.id === from) ? from : null;
  const rows = useMemo(() => trayRows(all, agent, gone), [all, agent, gone]);
  const index = rows.findIndex((r) => r.id === selected);
  const compact = layout === "compact";
  const showingKept =
    kept &&
    !gone.has(kept.id) &&
    (!compact || pushed) &&
    (selected === null || selected === kept.id) &&
    (agent === null || agent === kept.agent.id);
  const row =
    index >= 0
      ? rows[index]
      : showingKept
        ? kept
        : compact
          ? undefined
          : rows[0];
  const screen = inboxScreen(layout, pushed, row !== undefined);

  const queueAsked = useRef(0);
  const listed = useRef<number | null>(null);
  const closed = useRef(new Set<string>());
  const openId = useRef<string | null>(null);
  openId.current = compact && !pushed ? null : (row?.id ?? null);
  // Once the page is gone, a late answer speaks from a toast that outlives it.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      openId.current = null;
    };
  }, []);
  const reloadQueue = useCallback(() => {
    const ask = ++queueAsked.current;
    void api.queue(siteId).then((result) => {
      if (ask !== queueAsked.current) return;
      if (result.ok) {
        const read = result.value.proposals;
        const open = openId.current;
        if (listed.current !== null && listed.current !== read.length)
          counts.current();
        listed.current = read.length;
        setQueue((was) => ({
          kind: "loaded",
          rows: read,
          kept:
            was.kind === "loaded"
              ? keepOpen(
                  was.kept ? [...was.rows, was.kept] : was.rows,
                  read,
                  open,
                )
              : undefined,
          at: Date.now(),
        }));
        setGone((was) =>
          stillHidden(was, result.value.proposals, closed.current),
        );
      } else if (result.error.error !== "no_connection")
        setQueue((was) => (was.kind === "loaded" ? was : { kind: "failed" }));
    });
  }, [api, siteId]);

  const detailAsked = useRef(0);
  const detailOf = useRef<string | null>(null);
  const loadDetail = useCallback(
    (id: string, quiet = false) => {
      // A quiet read only freshens: it never takes over from another proposal.
      if (quiet && detailOf.current !== id) return;
      detailOf.current = id;
      const ask = ++detailAsked.current;
      if (!quiet) setDetail({ kind: "loading", id });
      void api.detail(id).then((result) => {
        if (ask !== detailAsked.current) return;
        if (result.ok) setDetail({ kind: "loaded", id, detail: result.value });
        // This read replaced any before it, so what is still loading has failed.
        else
          setDetail((was) =>
            quiet && was?.kind === "loaded" ? was : { kind: "failed", id },
          );
      });
    },
    [api],
  );

  useEffect(() => {
    reloadQueue();
  }, [reloadQueue]);
  useEffect(() => {
    if (listed.current !== null && waiting !== listed.current) reloadQueue();
  }, [waiting, reloadQueue]);
  const shownId = row?.id ?? null;
  useEffect(() => {
    if (shownId) loadDetail(shownId);
    else setDetail(null);
  }, [shownId, loadDetail]);
  const quietRef = useRef(() => {});
  quietRef.current = () => {
    reloadQueue();
    if (shownId && detail?.kind === "loaded") loadDetail(shownId, true);
  };
  useEffect(() => {
    if (!online) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") quietRef.current();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [online]);

  useEffect(() => {
    if (pushed && (!compact || (queue.kind !== "loading" && !row)))
      setPushed(false);
  }, [pushed, compact, queue.kind, row]);
  const screenWas = useRef(screen);
  useLayoutEffect(() => {
    const was = screenWas.current;
    screenWas.current = screen;
    const main = mainRef.current;
    if (!main || was === screen) return;
    if (screen === "detail") {
      main.scrollTop = 0;
      backRef.current?.focus();
    } else if (screen === "list" && was === "detail") {
      main.scrollTop = listScroll.current;
      const listed = selected
        ? main.querySelector<HTMLElement>(
            `[data-row-id="${CSS.escape(selected)}"]`,
          )
        : null;
      (listed ?? main.querySelector<HTMLElement>(".inbox-title"))?.focus({
        preventScroll: true,
      });
    }
  });

  const optionsAsked = useRef(false);
  const needOptions = () => {
    if (options || !workOrders || optionsAsked.current) return;
    optionsAsked.current = true;
    // Only for its pickers: nobody sees a work order here.
    void workOrders.list(siteId, true).then((result) => {
      optionsAsked.current = false;
      if (result.ok) setOptions(result.value);
    });
  };

  const undoing = useProposalUndo({
    api,
    online,
    notify,
    onClosed: (id) => {
      closed.current.add(id);
      reloadQueue();
      if (shownId) loadDetail(shownId, true);
      counts.current();
    },
    onFinished: (saved) => {
      if (saved) return;
      reloadQueue();
      counts.current();
    },
  });

  const view = detail?.kind === "loaded" ? detail.detail.proposal : null;
  const put = (next: AgentProposalView, expected?: AgentProposalView) =>
    setDetail((was) =>
      was?.kind === "loaded" &&
      was.id === next.id &&
      (!expected || was.detail.proposal === expected)
        ? { ...was, detail: { ...was.detail, proposal: next } }
        : was,
    );
  const leave = (id: string) => {
    closed.current.delete(id);
    setGone((was) => new Set([...was, id]));
    // Late, the proposal the person has opened since stays as it is.
    if (openId.current !== id) return;
    const next = nextAfter(rows, id);
    setSelected(next);
    // After the reject dialog has closed and handed focus back.
    requestAnimationFrame(() => {
      const listed = next
        ? document.querySelector<HTMLElement>(
            `.ap-row[data-row-id="${CSS.escape(next)}"]`,
          )
        : null;
      (listed ?? backRef.current)?.focus();
    });
  };

  const refused = (
    shown: AgentProposalView,
    failure: ProposalFailure,
    act: ProposalAct,
  ) => {
    const refusal = refusalOf(failure, act);
    // The answer can come after the person opened another proposal or left the
    // page: a toast then names the one it is about.
    if (openId.current !== shown.id) notify(lateLine(shown, failure));
    else if (refusal.kind === "toast" || refusal.kind === "barred")
      setUnsaved({ id: shown.id, text: refusal.text });
    else if (refusal.kind === "gone") notify(refusal.text);
    else if (refusal.kind !== "decided" && refusal.toast) notify(refusal.toast);

    if (refusal.kind === "replace") put(refusal.view);
    else if (refusal.kind === "decided")
      put(
        withDecided(shown, refusal.state, refusal.decided, refusal.closed_as),
      );
    else if (refusal.kind === "barred") {
      put(barredView(shown));
      loadDetail(shown.id, true);
    } else if (refusal.kind === "gone") {
      leave(shown.id);
      setQueue((was) =>
        was.kind === "loaded"
          ? { ...was, rows: was.rows.filter((r) => r.id !== shown.id) }
          : was,
      );
      // The next read has the last word on whether it is listed.
      closed.current.add(shown.id);
    } else if (refusal.kind === "reload") loadDetail(shown.id, true);
    reloadQueue();
    counts.current();
  };

  const decide = async (
    shown: AgentProposalView,
    decision:
      | { kind: "confirm"; pick: ProposalPick }
      | { kind: "reject"; reason: string; seen: number | undefined },
  ): Promise<DecideAnswer> => {
    if (busy || !online) return "unsaved";
    setBusy(true);
    setUnsaved(null);
    const finish = notifyStale(shown.id);
    const result =
      decision.kind === "confirm"
        ? await api.confirm(shown.id, confirmBody(shown, decision.pick))
        : await api.reject(shown.id, decision.reason, decision.seen);
    setBusy(false);
    if (!result.ok) {
      const stale = staleCommentDecision(shown, result.error, decision.kind);
      const visible = openId.current === shown.id;
      const warning = stale ? lateLine(shown, result.error) : undefined;
      finish(false, visible ? undefined : warning);
      if (stale) {
        if (visible && warning) setUnsaved({ id: shown.id, text: warning });
        // A newer read may already have overtaken the refusal.
        if (here.current) {
          if (openId.current === shown.id) {
            put(stale, shown);
            loadDetail(shown.id, true);
          }
          reloadQueue();
          counts.current();
        }
      } else if (
        result.error.error === "no_connection" &&
        openId.current === shown.id
      )
        setUnsaved({
          id: shown.id,
          text: copy.offline(siteClock(new Date().toISOString(), timeZone)),
        });
      else refused(shown, result.error, decision.kind);
      if (
        decision.kind !== "reject" ||
        !rejectNeedsNewLook(result.error, decision.seen)
      )
        return "unsaved";
      if (!stale) loadDetail(shown.id, true);
      return "look";
    }
    finish(true);
    const made = madeRecord(result.value);
    const text = decisionToast(shown, decision, made ?? undefined);
    leave(shown.id);
    if (decision.kind === "confirm" && makesRecord(shown) && made) {
      notify(text, true, {
        label: openMadeWord(made),
        run: () => onOpenRecord(made.target, made.id),
      });
      reloadQueue();
    } else if (here.current) undoing.start(startUndo(shown, text, Date.now()));
    else notify(text, true);
    counts.current();
    return "done";
  };

  const undo = async () => {
    const u = undoing.take();
    if (!u || busy) return;
    setBusy(true);
    const finish = notifyStale(u.id);
    const result = await api.undo(u.id);
    finish(result.ok);
    setBusy(false);
    if (result.ok) {
      setGone((was) => new Set([...was].filter((id) => id !== u.id)));
      setSelected(u.id);
      if (compact) setPushed(true);
      reloadQueue();
      counts.current();
    } else {
      notify(undoLine(u.view, result.error));
      closed.current.add(u.id);
      reloadQueue();
      counts.current();
    }
  };

  const move = (step: number) => {
    if (rows.length === 0) return;
    setUnsaved(null);
    const ordered =
      showingKept && kept ? trayRows([...rows, kept], agent, gone) : rows;
    const at = showingKept ? ordered.indexOf(kept) : Math.max(0, index);
    const next = ordered[(at + step + ordered.length) % ordered.length];
    if (next) setSelected(next.id);
  };

  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (document.querySelector("dialog[open]")) return;
    const key = proposalKey(e);
    if (!key) return;
    if (key === "next" || key === "previous") {
      e.preventDefault();
      move(key === "next" ? 1 : -1);
      return;
    }
    // The list shows no values, so C and E act only where the block shows.
    if (screen === "list") return;
    e.preventDefault();
    if (key === "confirm") blockKeys.current?.confirm();
    else blockKeys.current?.edit();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyRef.current(e);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const open = (id: string) => {
    setUnsaved(null);
    setSelected(id);
    if (!compact) return;
    listScroll.current = mainRef.current?.scrollTop ?? 0;
    setPushed(true);
  };
  const openSource = (s: AgentProposalSource) => onOpenRecord(s.kind, s.id);
  const position = showingKept
    ? undefined
    : { at: Math.max(0, index) + 1, total: rows.length };
  const dismissKept = () =>
    setQueue((was) =>
      was.kind === "loaded" && was.kept ? { ...was, kept: undefined } : was,
    );
  const crumb = row?.record?.code ?? newRecordWord(row?.kind ?? "create");

  const tray = (
    <div className="inbox-tray">
      <div className="tray-head inbox-tray-head">
        <h1 className="hum-type-title-page inbox-title" tabIndex={-1}>
          {conflictsCopy.title}
        </h1>
        <p className="inbox-intro">{copy.intro(siteName)}</p>
        {segments}
        {programs.length > 0 ? (
          <Select
            aria-label={copy.from}
            className="ap-from"
            value={agent ?? ""}
            onChange={(e) => {
              dismissKept();
              setFrom(e.target.value || null);
              setSelected(null);
            }}
          >
            <option value="">{copy.fromEveryone}</option>
            {programs.map((p) => (
              <option key={p.id} value={p.id}>
                {copy.fromProgram(p.name)}
              </option>
            ))}
          </Select>
        ) : null}
      </div>
      {queue.kind === "loading" ? (
        <ul className="inbox-rows" aria-hidden="true">
          {[0, 1, 2].map((n) => (
            <li key={n} className="inbox-row is-skeleton" />
          ))}
        </ul>
      ) : (
        <ul className="inbox-rows">
          {rows.map((r) => {
            const on = !compact && r.id === row?.id;
            return (
              <li key={r.id}>
                <button
                  type="button"
                  className={`inbox-row ap-row${on ? " is-selected" : ""}`}
                  aria-current={on ? "true" : undefined}
                  data-row-id={r.id}
                  onClick={() => open(r.id)}
                >
                  <span className="inbox-row-line">
                    <Icon id={RECORD_ICONS[proposalTarget(r.kind)]} size={16} />
                    {r.record ? (
                      <span className="hum-tag-id is-tray">
                        {r.record.code}
                      </span>
                    ) : r.kind === "request_create" ? null : (
                      <span className="ap-new">{copy.newChip}</span>
                    )}
                    <span className="ap-age">
                      {age(r.created_at, new Date())}
                    </span>
                  </span>
                  <span className="inbox-row-text">
                    <span className="inbox-name">{rowTitle(r)}</span>
                    <WordsBy by={r.record?.title_by} />
                    <RowSecond title={`${queueChange(r)} · ${r.agent.name}`}>
                      <span className="inbox-what">{queueChange(r)}</span>
                      <span className="inbox-who ap-who" title={r.agent.name}>
                        <SourceGlyph
                          source={programSource(r.agent)}
                          size={12}
                        />
                        {r.agent.kind === "integration" ? (
                          <span className="sr-only">
                            {agentsCopy.integrationBadge}{" "}
                          </span>
                        ) : null}
                        <span>{r.agent.name}</span>
                      </span>
                    </RowSecond>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  const head = (
    <SheetHead
      crumbs={[conflictsCopy.title, copy.segment, crumb]}
      {...(position && { position })}
      {...(rows.length > 0 && { onMove: move })}
    />
  );
  const sheet =
    queue.kind === "failed" ? (
      <LoadFailed
        title={copy.queueFailed}
        body={
          online ? conflictsCopy.loadFailedBody : conflictsCopy.loadOfflineBody
        }
        offline={!online}
        onRetry={reloadQueue}
      />
    ) : queue.kind === "loaded" && rows.length === 0 && !row ? (
      <EmptyView title={copy.emptyTitle} body={copy.emptyBody} />
    ) : compact && queue.kind === "loaded" && !row ? null : !row ||
      !detail ||
      detail.kind === "loading" ? (
      <SheetSkeleton />
    ) : detail.kind === "failed" ? (
      <article className="inbox-sheet-body">
        {compact ? null : head}
        <LoadFailed
          title={copy.oneFailed}
          body={
            row.record
              ? copy.oneFailedRecord(row.record.code)
              : copy.oneFailedCreate
          }
          offline={!online}
          onRetry={() => loadDetail(row.id)}
          actions={
            row.record ? (
              <button
                type="button"
                className="inbox-link"
                onClick={() =>
                  row.record &&
                  onOpenRecord(proposalTarget(row.kind), row.record.id)
                }
              >
                {openWord(proposalTarget(row.kind))}
              </button>
            ) : null
          }
        />
      </article>
    ) : view ? (
      <article
        className="inbox-sheet-body"
        aria-labelledby={`ap-title-${view.id}`}
      >
        {compact ? null : head}
        <RecordHeader
          view={view}
          siteName={siteName}
          pushed={compact}
          onOpen={onOpenRecord}
        />
        <ProposalBlock
          key={view.id}
          view={view}
          online={online}
          offlineSince={siteClock(
            new Date(
              queue.kind === "loaded" ? queue.at : Date.now(),
            ).toISOString(),
            timeZone,
          )}
          timeZone={timeZone}
          busy={busy}
          problem={unsaved?.id === view.id ? unsaved.text : null}
          options={options}
          keys={blockKeys}
          onNeedOptions={needOptions}
          onConfirm={async (pick) =>
            (await decide(view, { kind: "confirm", pick })) === "done"
          }
          onReject={(reason, seen) =>
            decide(view, { kind: "reject", reason, seen })
          }
          onOpenSource={openSource}
          canOpen={(s) => OPENS.has(s.kind)}
        />
        {compact && detail.kind === "loaded" ? (
          <AgentRail detail={detail.detail} timeZone={timeZone} />
        ) : null}
      </article>
    ) : null;

  const rail =
    !compact && detail?.kind === "loaded" && row ? (
      <aside
        className="shell-rail inbox-rail ap-rail"
        aria-label={copy.about(detail.detail.proposal.agent.kind)}
      >
        <AgentRail detail={detail.detail} timeZone={timeZone} />
      </aside>
    ) : null;

  const queueAt = queue.kind === "loaded" ? queue.at : null;
  return (
    <>
      {layout === "wide" ? (
        <aside
          className="shell-tray inbox-tray-plane"
          aria-label={conflictsCopy.title}
        >
          {tray}
        </aside>
      ) : null}
      <main
        ref={mainRef}
        className={`shell-sheet inbox-sheet${screen === "split" ? "" : ` is-${screen}`}`}
      >
        {/* A shown block carries the same sentence in place of its buttons. */}
        {!online && queueAt !== null && !view ? (
          <p className="inbox-offline" role="status">
            <Icon id="wifi-off" size={16} />
            <span>
              {copy.offline(
                siteClock(new Date(queueAt).toISOString(), timeZone),
              )}
            </span>
          </p>
        ) : null}
        {screen === "list" ? (
          <>
            {tray}
            {queue.kind === "loading" || row ? null : (
              <div className="inbox-work">{sheet}</div>
            )}
          </>
        ) : screen === "detail" ? (
          <>
            <div className="inbox-pushed-head">
              <SheetHead
                back={{
                  onBack: () => {
                    dismissKept();
                    setPushed(false);
                  },
                  ref: backRef,
                }}
                {...(position && { position })}
                {...(rows.length > 0 && { onMove: move })}
              />
            </div>
            <div className="inbox-work">{sheet}</div>
          </>
        ) : (
          <div className="inbox-work">{sheet}</div>
        )}
      </main>
      {layout === "wide"
        ? (rail ?? <aside className="shell-rail inbox-rail" />)
        : null}
      {undoing.undo ? (
        <UndoToast
          text={undoing.undo.text}
          onUndo={() => void undo()}
          onHold={undoing.hold}
        />
      ) : null}
    </>
  );
}

/** The record the proposal is for, or a create's preview header. */
function RecordHeader({
  view,
  siteName,
  pushed,
  onOpen,
}: {
  view: AgentProposalView;
  siteName: string;
  pushed: boolean;
  onOpen: (target: ProposalTarget, id: string) => void;
}) {
  const place = view.place;
  const target = proposalTarget(view.kind);
  const path = [
    siteName,
    ...(place?.path ?? []),
    ...(place?.asset ? [place.asset.name] : []),
  ].join(" › ");
  const create = isCreateProposal(view.kind);
  const title = create ? createTitle(view) : (view.record?.title ?? "");
  return (
    <div className="inbox-record ap-record-head">
      <span className="inbox-record-tile" aria-hidden="true">
        <Icon id={RECORD_ICONS[target]} size={22} />
      </span>
      <span className="inbox-record-text">
        <span className="inbox-record-name">
          {view.kind === "request_create" ? null : create ? (
            <span className="ap-new">{copy.newChip}</span>
          ) : view.record ? (
            <span className="hum-tag-id">{view.record.code}</span>
          ) : null}
          <SheetTitle id={`ap-title-${view.id}`} pushed={pushed}>
            <span className="inbox-name">{title}</span>
          </SheetTitle>
        </span>
        <WordsBy by={view.record?.title_by} />
        <span className="inbox-meta">{path}</span>
        {view.record ? (
          <button
            type="button"
            className="inbox-link"
            onClick={() => view.record && onOpen(target, view.record.id)}
          >
            {openWord(target)}
          </button>
        ) : null}
      </span>
    </div>
  );
}

/** `About this agent`, `Earlier from this agent` and `Keys`. */
function AgentRail({
  detail,
  timeZone,
}: {
  detail: AgentProposalDetail;
  timeZone: string;
}) {
  const { proposal } = detail;
  const earlier = detail.earlier.filter((e) => earlierWord(e.state) !== null);
  const now = new Date();
  return (
    <div className="inbox-rail-body ap-rail-body">
      <h3 className="inbox-rail-title">{copy.about(proposal.agent.kind)}</h3>
      <dl className="inbox-kv is-rail">
        <div>
          <dt>{auditSourceName(programSource(proposal.agent))}</dt>
          <dd className="ap-rail-agent">
            <ProgramBadge kind={proposal.agent.kind} />
            <span>{proposal.agent.name}</span>
          </dd>
        </div>
        <div>
          <dt>{copy.role}</dt>
          <dd>{roleText(proposal)}</dd>
        </div>
        {proposal.agent.read_only ||
        detail.effective_grant_count !== undefined ? (
          <div>
            <dt>{copy.canWrite}</dt>
            <dd>
              {proposal.agent.read_only
                ? agentGrantCopy.readOnly
                : agentGrantCount(detail.effective_grant_count ?? 0)}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>{copy.key}</dt>
          <dd className="wo-mono">
            {proposal.agent.key_ending
              ? copy.keyEnding(proposal.agent.key_ending)
              : conflictsCopy.none}
          </dd>
        </div>
      </dl>
      {earlier.length > 0 ? (
        <>
          <h3 className="inbox-rail-title">
            {copy.earlier(proposal.agent.kind)}
          </h3>
          <ul className="ap-earlier">
            {earlier.map((e) => (
              <li key={e.id}>
                <span className="ap-earlier-line">
                  {e.record ? (
                    <span className="hum-tag-id is-tray">{e.record.code}</span>
                  ) : null}
                  <span>{whatChanges(e.fields, e.kind)}</span>
                </span>
                <span className="inbox-meta">
                  {earlierWord(e.state)} ·{" "}
                  <time className="wo-mono" dateTime={e.at}>
                    {whenText(e.at, now, timeZone)}
                  </time>
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <h3 className="inbox-rail-title">{conflictsCopy.keys}</h3>
      <p className="inbox-meta">{conflictsCopy.keyMove}</p>
      <p className="inbox-meta">{copy.keyConfirm}</p>
      {mayEdit(proposal) ? <p className="inbox-meta">{copy.keyEdit}</p> : null}
    </div>
  );
}

function SheetSkeleton() {
  return (
    <div className="inbox-sheet-body inbox-skeleton" aria-hidden="true">
      <span className="inbox-skel is-pill" />
      <span className="inbox-skel is-title" />
      <span className="inbox-skel" />
      <span className="ap-block is-skeleton" />
    </div>
  );
}
