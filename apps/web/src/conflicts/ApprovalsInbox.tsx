import { t } from "@hum/i18n/web";
import type {
  ApprovalDecision,
  ApprovalDecisionInput,
  ApprovalFactChange,
  ApprovalItem,
} from "@hum/session";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import type { ApprovalFailure, ApprovalsApi } from "../approvals-api.ts";
import {
  type AnsweredRow,
  answeredRow,
  askedByText,
  costText,
  decidersText,
  footOf,
  nextWaiting,
  type QueueRow,
  queueRows,
  type SeenChange,
  seenChanges,
  startedText,
} from "../approvals-model.ts";
import { conflictsCopy } from "../conflicts-copy.ts";
import { inboxScreen } from "../conflicts-model.ts";
import { onChoice } from "../segments.ts";
import { Icon } from "../shell/Icon.tsx";
import { LoadFailed, OfflineNote, QuietLine } from "../shell/States.tsx";
import type { Layout } from "../shell-model.ts";
import { similarScopeOf } from "../similar-fixes-model.ts";
import { age } from "../triage-model.ts";
import { SimilarFixesPanel } from "../work-orders/SimilarFixesPanel.tsx";
import { codeOf } from "../work-orders-model.ts";
import { ApprovalBrief } from "./ApprovalBrief.tsx";
import { ReassignApproval, RejectApproval } from "./ApprovalDialogs.tsx";
import {
  ApprovalAside,
  ApprovalFoot,
  ApprovalItemView,
  UnsentReason,
} from "./ApprovalItemView.tsx";
import { SheetHead } from "./SheetParts.tsx";
import { useApprovalEvidence } from "./useApprovalEvidence.ts";
import type { Approvals } from "./useApprovals.ts";

/** Opens what a brief was read from, so Back returns to the approval. */
export type ApprovalSources = Partial<
  Record<"request" | "pm", (id: string, approvalId: string) => void>
>;

const POLL_MS = 15_000;
/** How long the item before stays while the next one loads. */
const KEEP_MS = 150;
/** After the facts move, a press meant for the ones before does nothing. */
const SETTLE_MS = 1_000;

type Shown = {
  item: ApprovalItem;
  changes: SeenChange[];
  /** A timer read it, not the person. */
  automatic: boolean;
};
/** Why there is no item: it couldn't be read, or it isn't theirs to read any more. */
type Trouble = { id: string; kind: "failed" | "lost" };

/**
 * Conflict Inbox › `Approvals` (#1488, DESIGN.md "Where a person decides"):
 * the queue in the tray, one work order in the sheet with the foot that
 * answers it, and why this person is asked in the rail.
 *
 * An answer is always for the item that was on screen when it was pressed: it
 * carries that item's facts, and a late reply only ever changes that item.
 */
export function ApprovalsInbox({
  api,
  approvals,
  siteId,
  access,
  assetTypeOf,
  personId,
  siteName,
  timeZone,
  layout,
  online,
  segments,
  opening,
  onOpened,
  notify,
  onOpenOrder,
  openSource,
  onSignedOut,
}: {
  api: ApprovalsApi;
  approvals: Approvals;
  siteId: string;
  /** The reader and the roles they hold here, as one text. */
  access: string;
  /** The name of an asset's type, when this page knows it. */
  assetTypeOf: (assetId: string) => string | undefined;
  personId: string;
  siteName: string;
  timeZone: string;
  layout: Layout;
  online: boolean;
  /** The tray's queue switch, shared with the other queues. */
  segments: ReactNode;
  /** The item a work order's `Review` asked for, or the queue alone. */
  opening: { id: string | null } | null;
  onOpened: () => void;
  notify: (text: string, done?: boolean) => void;
  onOpenOrder: (orderId: string, approvalId: string) => void;
  openSource: ApprovalSources;
  onSignedOut: () => void;
}) {
  const { queue, scope, reload, answered, hold, reasons, setReason } =
    approvals;
  const compact = layout === "compact";
  const [selected, setSelected] = useState<string | null>(null);
  const [pushed, setPushed] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [done, setDone] = useState<readonly AnsweredRow[]>([]);
  const [sending, setSending] = useState<ReadonlySet<string>>(new Set());
  const [unknown, setUnknown] = useState<ReadonlySet<string>>(new Set());
  // Refused answers whose items weren't read again since, and what Hum said changed.
  const [refusals, setRefusals] = useState<
    Readonly<Record<string, readonly ApprovalFactChange[]>>
  >({});
  const [checking, setChecking] = useState(false);
  const [settling, setSettling] = useState(false);
  // Each dialog keeps the item it was opened on, facts and all.
  const [rejecting, setRejecting] = useState<ApprovalItem | null>(null);
  const [reassigning, setReassigning] = useState<ApprovalItem | null>(null);
  const [reassignProblem, setReassignProblem] = useState<string | null>(null);
  const [said, setSaid] = useState("");

  // Rows only ever show under the words of the scope they were read for.
  const listed = queue?.scope === scope ? queue : null;
  const rows = queueRows(listed?.items ?? [], done);
  const waiting = rows.filter(({ decision }) => decision === null);
  const openId = compact && !pushed ? null : selected;
  const screen = inboxScreen(layout, pushed, selected !== null);
  const item = shown?.item ?? null;
  const itemId = item?.approval_id ?? null;
  const current = item !== null && itemId === openId ? item : null;
  const now = new Date();
  const foot = current && footOf(current, personId, timeZone, now);
  const typed = (openId && reasons[openId]?.trim()) || "";
  const canAnswer = foot?.kind === "decide";

  const mainRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const listScroll = useRef(0);
  const openNow = useRef(openId);
  openNow.current = openId;
  const shownNow = useRef(shown);
  shownNow.current = shown;
  const refusalsNow = useRef(refusals);
  refusalsNow.current = refusals;
  const rowsNow = useRef(rows);
  rowsNow.current = rows;
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      hold(false);
    };
  }, [hold]);

  const forget = (id: string) => setReason(id, null);
  const without = (id: string) => (was: ReadonlySet<string>) =>
    new Set([...was].filter((other) => other !== id));

  /** Takes in what Hum says of an item once nobody is asked about it. */
  const learn = (next: ApprovalItem) => {
    if (next.state === "waiting") return;
    const id = next.approval_id;
    answered(id);
    setUnknown(without(id));
    const { decided } = next;
    if (!decided) return;
    // They may have answered in another tab: only a reason that was recorded goes.
    if (
      decided.by.id === personId &&
      decided.reason?.trim() === reasons[id]?.trim()
    )
      forget(id);
    setDone((was) => [
      ...was.filter(({ row }) => row.approval_id !== id),
      answeredRow(next, decided),
    ]);
  };
  const learnNow = useRef(learn);
  learnNow.current = learn;

  const signedOut = useRef(onSignedOut);
  signedOut.current = onSignedOut;
  const itemAsked = useRef(0);
  const read = useCallback(
    async (id: string, automatic = false): Promise<ApprovalItem | null> => {
      const mine = ++itemAsked.current;
      const result = await api.item(id, automatic);
      if (mine !== itemAsked.current || openNow.current !== id) return null;
      if (result.ok) {
        const next = result.value;
        learnNow.current(next);
        const told = refusalsNow.current[id] ?? [];
        setRefusals(({ [id]: _, ...rest }) => rest);
        setTrouble(null);
        setShown((was) => {
          const before = was?.item.approval_id === id ? was : null;
          return {
            item: next,
            automatic,
            changes:
              next.state === "waiting"
                ? seenChanges(before?.item ?? null, next, told, before?.changes)
                : [],
          };
        });
        return next;
      }
      const { error } = result.error;
      if (error === "signed_out" || error === "session_ended")
        signedOut.current();
      else if (error === "role_refused" || error === "not_found") {
        // It isn't theirs to read any more, so its facts go at once.
        setShown(null);
        setTrouble({ id, kind: "lost" });
      } else if (shownNow.current?.item.approval_id !== id) {
        setShown(null);
        setTrouble({ id, kind: "failed" });
      }
      return null;
    },
    [api],
  );

  const evidence = useApprovalEvidence({
    api,
    shown,
    open: current !== null,
    access: JSON.stringify([siteId, access, scope]),
    reread: async (id, automatic) => (await read(id, automatic)) !== null,
  });

  useEffect(() => {
    if (!openId) return;
    setSettling(false);
    void read(openId);
    const late = setTimeout(
      () => setShown((was) => (was?.item.approval_id === openId ? was : null)),
      KEEP_MS,
    );
    return () => clearTimeout(late);
  }, [openId, read]);

  // Wide web always has one open. It stays open when the list moves under it.
  const first = nextWaiting(rows, null);
  useEffect(() => {
    if (!compact && selected === null && first) setSelected(first);
  }, [compact, selected, first]);
  useEffect(() => {
    if (!compact) setPushed(false);
  }, [compact]);
  useEffect(() => {
    if (!opening) return;
    if (opening.id !== null) {
      setSelected(opening.id);
      if (compact) setPushed(true);
    }
    onOpened();
  }, [opening, onOpened, compact]);

  useEffect(() => {
    if (!online || !openId) return;
    void openId;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && openNow.current)
        void read(openNow.current, true);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [online, openId, read]);
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current && openNow.current)
      void read(openNow.current);
    wasOnline.current = online;
  }, [online, read]);

  // The rows and the item of one scope may not be theirs to read in the other.
  const scopeWas = useRef(scope);
  useEffect(() => {
    if (scopeWas.current === scope) return;
    scopeWas.current = scope;
    setDone([]);
    if (openNow.current) void read(openNow.current);
  }, [scope, read]);

  const facts = current?.facts_version ?? null;
  const factsWere = useRef<{ id: string | null; facts: string | null }>({
    id: null,
    facts: null,
  });
  useLayoutEffect(() => {
    const was = factsWere.current;
    factsWere.current = { id: itemId, facts };
    if (!facts || !was.facts || was.id !== itemId || was.facts === facts)
      return;
    setSettling(true);
    const timer = setTimeout(() => setSettling(false), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [facts, itemId]);

  // A dialog can't outlast the chance to answer. What was typed stays below it.
  const dialogOver =
    openId !== null &&
    (trouble?.id === openId || (current !== null && !canAnswer));
  useEffect(() => {
    if (dialogOver) setRejecting(null);
  }, [dialogOver]);
  useEffect(() => {
    if (trouble?.id === openId || (current && !current.reassign))
      setReassigning(null);
  }, [trouble, openId, current]);

  const holding = rejecting !== null || typed !== "";
  useEffect(() => hold(holding), [hold, holding]);

  /** Where focus goes next: an item's title once it shows, or the queue's. */
  const focusNext = useRef<{ id: string | null } | null>(null);
  useEffect(() => {
    const next = focusNext.current;
    if (!next || document.querySelector("dialog[open]")) return;
    if (next.id === null) headingRef.current?.focus();
    else if (next.id === itemId && titleRef.current) titleRef.current.focus();
    else return;
    focusNext.current = null;
  });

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
      const row = [...(listRef.current?.querySelectorAll("button") ?? [])].find(
        (button) => button.dataset.rowId === selected,
      );
      (row ?? headingRef.current)?.focus({ preventScroll: true });
    }
  });

  const open = (id: string, focusTitle = false) => {
    if (focusTitle) focusNext.current = { id };
    setSelected(id);
    if (!compact || pushed) return;
    listScroll.current = mainRef.current?.scrollTop ?? 0;
    setPushed(true);
  };
  /** On to the next one that waits, or back to the calm line when none does. */
  const goOn = (from: string) => {
    const next = nextWaiting(rowsNow.current, from);
    focusNext.current = { id: next };
    setSelected(next);
    if (!next) {
      setPushed(false);
      setShown(null);
    }
  };
  const move = (step: number) => {
    const at = waiting.findIndex(({ row }) => row.approval_id === selected);
    const from = at < 0 && step > 0 ? -1 : Math.max(at, 0);
    const next =
      waiting[(from + step + waiting.length) % Math.max(waiting.length, 1)];
    if (next) open(next.row.approval_id);
  };

  /** Says how an answer went once its item is no longer the one on screen. */
  const away = (id: string) => !here.current || openNow.current !== id;

  const refused = async (asked: ApprovalItem, failure: ApprovalFailure) => {
    const id = asked.approval_id;
    const { title } = asked.work_order;
    switch (failure.error) {
      case "signed_out":
      case "session_ended":
        return onSignedOut();
      case "no_connection":
      case "server_error":
      case "bad_request":
        setUnknown((was) => new Set([...was, id]));
        if (away(id)) notify(t("web.approvals.lateUnknown", { title }));
        return;
      case "approval_decided": {
        const { decided } = failure;
        const over = { ...asked, state: decided.decision, decided };
        learn(over);
        if (!away(id)) setShown({ item: over, changes: [], automatic: false });
        break;
      }
      case "approval_ended":
        answered(id);
        break;
      default:
        break;
    }
    if (away(id)) notify(t("web.approvals.lateRefused", { title }));
    else {
      if (failure.error !== "approval_decided") {
        const told =
          failure.error === "approval_work_changed" ? failure.changes : [];
        refusalsNow.current = { ...refusalsNow.current, [id]: told };
        setRefusals(refusalsNow.current);
      }
      setChecking(true);
      const next = await read(id);
      setChecking(false);
      // The pressed button went with the facts it was for.
      if (next || (!away(id) && refusalsNow.current[id]))
        focusNext.current = { id };
    }
    reload();
  };

  const decide = async (asked: ApprovalItem, input: ApprovalDecisionInput) => {
    const id = asked.approval_id;
    if (!online || sending.has(id) || refusals[id]) return;
    setSending((was) => new Set([...was, id]));
    const result = await api.decide(id, input);
    // A read asked before this answer would show the item as it was.
    if (openNow.current === id) itemAsked.current += 1;
    setSending(without(id));
    setRejecting((was) => (was?.approval_id === id ? null : was));
    if (!result.ok) return refused(asked, result.error);
    finish(asked, result.value);
  };
  const finish = (asked: ApprovalItem, decision: ApprovalDecision) => {
    learn({ ...asked, state: decision.decision, decided: decision });
    forget(asked.approval_id);
    setSaid(
      `${asked.work_order.title}. ${
        decision.decision === "approved"
          ? t("web.approvals.approved")
          : t("web.approvals.rejected")
      }`,
    );
    reload();
    if (openNow.current === asked.approval_id) goOn(asked.approval_id);
  };

  const checkAgain = async () => {
    if (!openId || checking) return;
    setChecking(true);
    const next = await read(openId);
    setChecking(false);
    if (!next) return;
    setUnknown(without(openId));
    focusNext.current = { id: openId };
    reload();
  };

  const reassign = async (asked: ApprovalItem, person: string) => {
    const id = asked.approval_id;
    if (!online || sending.has(id)) return;
    setSending((was) => new Set([...was, id]));
    setReassignProblem(null);
    const result = await api.reassign(id, {
      version: asked.version,
      approver_person_id: person,
    });
    setSending(without(id));
    if (result.ok) {
      setReassigning(null);
      notify(
        t("web.approvals.reassigned", { who: result.value.approver.name }),
        true,
      );
    } else {
      const failure = result.error;
      if (failure.error === "signed_out" || failure.error === "session_ended")
        return onSignedOut();
      if (failure.error === "invalid" && failure.field === "approver") {
        setReassignProblem(
          failure.problem === "cannot_decide"
            ? t("web.approvals.cannotDecide")
            : failure.problem === "already_decides"
              ? t("web.approvals.personDecides")
              : t("web.approvals.personAsked"),
        );
        return;
      }
      setReassigning(null);
      if (failure.error === "approval_reassigned")
        notify(t("web.approvals.reassignedFirst"));
      else if (
        failure.error === "no_connection" ||
        failure.error === "server_error" ||
        failure.error === "bad_request"
      )
        notify(t("web.approvals.reassignFailed"));
    }
    if (openNow.current === id) await read(id);
    reload();
  };

  const at = waiting.findIndex(({ row }) => row.approval_id === openId);
  const position = at < 0 ? undefined : { at: at + 1, total: waiting.length };
  const mover = waiting.some(({ row }) => row.approval_id !== openId)
    ? { onMove: move }
    : {};
  const next = nextWaiting(rows, openId);
  const lost = trouble?.id === openId && trouble?.kind === "lost";

  const onArrow = (e: React.KeyboardEvent<HTMLUListElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const buttons = [...e.currentTarget.querySelectorAll("button")];
    const from = buttons.indexOf(e.target as HTMLButtonElement);
    const to = buttons[from + (e.key === "ArrowDown" ? 1 : -1)];
    e.preventDefault();
    if (!to) return;
    to.focus();
    if (!compact && to.dataset.rowId) setSelected(to.dataset.rowId);
  };

  const tray = (
    <div className="inbox-tray">
      <div className="tray-head inbox-tray-head">
        <h1
          ref={headingRef}
          className="hum-type-title-page inbox-title"
          tabIndex={-1}
        >
          {t("web.approvals.title")}
        </h1>
        <p className="inbox-intro">
          {scope === "everyone"
            ? t("web.approvals.introEveryone", { site: siteName })
            : t("web.approvals.intro", { site: siteName })}
        </p>
        {segments}
        {queue?.may_see_everyone ? (
          <div className="apv-scope">
            <span id="apv-scope">{t("web.approvals.waitingFor")}</span>
            <SegmentedControl
              aria-labelledby="apv-scope"
              selectedKeys={[scope]}
              onSelectionChange={onChoice<typeof scope>(approvals.setScope)}
            >
              <SegmentedControlItem id="me">
                {t("web.approvals.me")}
              </SegmentedControlItem>
              <SegmentedControlItem id="everyone">
                {t("web.approvals.everyone")}
              </SegmentedControlItem>
            </SegmentedControl>
          </div>
        ) : null}
      </div>
      {!listed && (approvals.failed || !online) ? (
        <LoadFailed
          className="apv-queue-failed"
          title={t("web.approvals.queueFailed")}
          body={
            online
              ? conflictsCopy.loadFailedBody
              : conflictsCopy.loadOfflineBody
          }
          offline={!online}
          onRetry={reload}
        />
      ) : null}
      <ul className="inbox-rows" ref={listRef} onKeyDown={onArrow}>
        {rows.map((row) => (
          <li key={row.row.approval_id}>
            <Row
              row={row}
              everyone={scope === "everyone"}
              on={!compact && row.row.approval_id === openId}
              onOpen={open}
            />
          </li>
        ))}
      </ul>
    </div>
  );

  const back = compact
    ? { back: { onBack: () => setPushed(false), ref: backRef } }
    : {
        crumbs: [
          conflictsCopy.title,
          t("web.approvals.title"),
          item ? codeOf(item.work_order) : null,
        ],
      };
  const head = (
    <SheetHead {...back} {...(position && { position })} {...mover} />
  );
  const aside = item ? <ApprovalAside item={item} timeZone={timeZone} /> : null;

  const sheet = lost ? (
    <div className="inbox-sheet-body">
      {compact ? null : head}
      <div role="status" className="apv-lost">
        <h2 className="hum-type-title-section">{t("web.approvals.lost")}</h2>
        <p>{t("web.approvals.lostBody")}</p>
        {typed ? <UnsentReason reason={typed} /> : null}
      </div>
      {next && openId ? (
        <div>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={() => {
              forget(openId);
              goOn(openId);
            }}
          >
            {t("web.approvals.next")}
          </button>
        </div>
      ) : null}
    </div>
  ) : trouble?.id === openId && openId ? (
    <div className="inbox-sheet-body">
      {compact ? null : head}
      <LoadFailed
        title={t("web.approvals.itemFailed")}
        body={t("web.approvals.itemFailedBody")}
        offline={!online}
        onRetry={() => {
          setTrouble(null);
          void read(openId);
        }}
      />
    </div>
  ) : item && openId ? (
    <ApprovalItemView
      key={item.approval_id}
      item={item}
      timeZone={timeZone}
      pushed={compact}
      titleRef={titleRef}
      head={compact ? null : head}
      aside={compact ? aside : null}
      brief={
        evidence.view ? (
          <ApprovalBrief
            brief={evidence.view.brief}
            siteId={siteId}
            timeZone={timeZone}
            onOpenOrder={(id) => onOpenOrder(id, item.approval_id)}
            onOpenSource={(kind) => {
              const open = openSource[kind];
              return open && ((id) => open(id, item.approval_id));
            }}
          />
        ) : null
      }
      similar={
        evidence.view ? (
          <SimilarFixesPanel
            level={3}
            className="apv-panel"
            load={evidence.view.similar}
            siteId={siteId}
            scope={similarScopeOf(
              { asset_id: item.asset?.id ?? null },
              item.asset ? assetTypeOf(item.asset.id) : undefined,
            )}
            timeZone={timeZone}
            online={online}
            onOpen={(id) => onOpenOrder(id, item.approval_id)}
            onRetry={evidence.retry}
          />
        ) : null
      }
      onOpenOrder={() => onOpenOrder(item.work_order.id, item.approval_id)}
    />
  ) : openId ? (
    <div className="inbox-sheet-body inbox-skeleton" aria-hidden="true">
      <span className="inbox-skel is-title" />
      <span className="inbox-skel" />
      <span className="inbox-skel" />
    </div>
  ) : listed && waiting.length === 0 ? (
    <QuietLine
      text={
        scope === "everyone"
          ? t("web.approvals.noneAnyone")
          : t("web.approvals.none")
      }
    />
  ) : null;

  const nothing = sheet === null || (screen === "list" && openId !== null);
  return (
    <>
      {layout === "wide" ? (
        <aside
          className="shell-tray inbox-tray-plane"
          aria-label={t("web.approvals.title")}
        >
          {tray}
        </aside>
      ) : null}
      <main
        ref={mainRef}
        className={`shell-sheet inbox-sheet apv-sheet${screen === "split" ? "" : ` is-${screen}`}`}
      >
        {online ? null : <OfflineNote body={t("web.approvals.offline")} />}
        {screen === "list" ? tray : null}
        {screen === "detail" ? (
          <div className="inbox-pushed-head">{head}</div>
        ) : null}
        {nothing ? null : <div className="inbox-work">{sheet}</div>}
        {/* The answer comes with the facts it is about, never before them. */}
        {current && foot ? (
          <ApprovalFoot
            item={current}
            foot={foot}
            changes={shown?.changes ?? []}
            unsent={canAnswer ? "" : typed}
            timeZone={timeZone}
            online={online}
            sending={sending.has(current.approval_id)}
            unknown={unknown.has(current.approval_id)}
            notRecorded={refusals[current.approval_id] !== undefined}
            checking={checking}
            settling={settling}
            mayReassign={current.reassign !== null}
            onApprove={() =>
              void decide(current, {
                facts_version: current.facts_version,
                decision: "approved",
              })
            }
            onReject={() => setRejecting(current)}
            onReassign={() => {
              setReassignProblem(null);
              setReassigning(current);
            }}
            onCheck={() => void checkAgain()}
            onNext={
              next
                ? () => {
                    forget(current.approval_id);
                    goOn(current.approval_id);
                  }
                : null
            }
          />
        ) : null}
        <p className="sr-only" role="status">
          {said}
        </p>
      </main>
      {layout === "wide" ? (
        <aside className="shell-rail inbox-rail">
          {aside && !lost ? (
            <div className="inbox-rail-body">{aside}</div>
          ) : null}
        </aside>
      ) : null}
      {rejecting ? (
        <RejectApproval
          item={rejecting}
          personId={personId}
          reason={reasons[rejecting.approval_id] ?? ""}
          busy={sending.has(rejecting.approval_id)}
          online={online}
          onReason={(reason) => setReason(rejecting.approval_id, reason)}
          onClose={() => setRejecting(null)}
          onReject={() =>
            void decide(rejecting, {
              facts_version: rejecting.facts_version,
              decision: "rejected",
              reason: (reasons[rejecting.approval_id] ?? "").trim(),
            })
          }
        />
      ) : null}
      {reassigning ? (
        <ReassignApproval
          item={reassigning}
          siteName={siteName}
          problem={reassignProblem}
          busy={sending.has(reassigning.approval_id)}
          online={online}
          onPicked={() => setReassignProblem(null)}
          onClose={() => setReassigning(null)}
          onReassign={(person) => void reassign(reassigning, person)}
        />
      ) : null}
    </>
  );
}

function Row({
  row: { row, decision },
  everyone,
  on,
  onOpen,
}: {
  row: QueueRow;
  everyone: boolean;
  on: boolean;
  onOpen: (id: string, focusTitle: boolean) => void;
}) {
  const who = everyone ? decidersText(row) : null;
  const second = [
    startedText(row.started),
    everyone
      ? who
        ? t("web.approvals.waitsFor", { who })
        : t("web.approvals.waitsForNobody")
      : askedByText(row),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <button
      type="button"
      className={`inbox-row apv-row${on ? " is-selected" : ""}`}
      aria-current={on ? "true" : undefined}
      data-row-id={row.approval_id}
      // Enter goes into the item; a press only shows it.
      onClick={(e) => onOpen(row.approval_id, e.detail === 0)}
    >
      <span className="apv-tile" aria-hidden="true">
        <Icon id="asset" size={16} />
      </span>
      <span className="inbox-name" title={row.work_order.title}>
        {row.work_order.title}
      </span>
      <span className="apv-row-end">
        {decision ? (
          <span className="wo-approval">
            <Icon id={`status-${decision}`} size={14} />
            {decision === "approved"
              ? t("web.approvals.approved")
              : t("web.approvals.rejected")}
          </span>
        ) : (
          <span className="ap-age">{age(row.asked_at, new Date())}</span>
        )}
      </span>
      <span className="apv-row-second" title={second}>
        {second}
      </span>
      <span className="apv-row-end">
        {row.estimated_cost === null
          ? t("web.approvals.noEstimate")
          : costText(row)}
      </span>
    </button>
  );
}
