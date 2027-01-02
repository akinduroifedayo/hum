import { t } from "@hum/i18n/web";
import {
  newPmDraft,
  type PmDraft,
  type PmDraftList,
  pmAfterSave,
  pmDraftCreateBody,
  pmDraftErrorText,
  pmDraftNoneText,
  pmDraftReviewCopy,
  siteToday,
} from "@hum/session";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { PmDetail } from "../../pms-api.ts";
import { Icon } from "../../shell/Icon.tsx";
import type { Pms } from "../usePms.ts";
import { useStillOpen } from "../useStillOpen.ts";
import { PmDraftPanelView } from "./PmDraftPanel.tsx";
import { PmDraftReview } from "./PmDraftReview.tsx";
import { type PmDraftsApi, pmDraftsApi } from "./pm-drafts-api.ts";
import {
  noPick,
  type PmDraftPanel,
  type PmDraftPick,
  pagesRead,
  panelWhen,
  pickSource,
  pmDraftFailure,
} from "./pm-drafts-model.ts";
import "./pm-drafts.css";

/** What `Draft with Hum` adds to New PM; the form keeps its own state. */
export interface PmSetupEntry {
  /** While the review is open the form stays mounted, out of sight. */
  hidden: boolean;
  button: ReactNode;
  note: ReactNode;
  side: ReactNode;
  emptySteps: string;
  onForm: (form: PmDraft) => void;
}

/**
 * New PM with `Draft with Hum` (#525, review layout A): the panel beside the
 * form, then the review laid over it. The form stays mounted throughout, so
 * whatever the planner typed meanwhile is still there after a reject, and its
 * asset, start date, sub type and crew go with the approval.
 */
export function PmDraftHost({
  pms,
  siteName,
  timeZone,
  me,
  notify,
  onDirty,
  form: renderForm,
  api = pmDraftsApi,
}: {
  pms: Pms;
  siteName: string;
  timeZone: string;
  me?: string;
  notify: (message: string) => void;
  onDirty: (dirty: boolean) => void;
  form: (entry: PmSetupEntry, onDirty: (dirty: boolean) => void) => ReactNode;
  api?: PmDraftsApi;
}) {
  const copy = pmDraftReviewCopy;
  const stillOpen = useStillOpen();
  const today = siteToday(new Date(), timeZone);
  const [list, setList] = useState<PmDraftList | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [panel, setPanel] = useState<PmDraftPanel>({ kind: "closed" });
  const [form, setForm] = useState<PmDraft>(() => newPmDraft(today));
  const [formDirty, setFormDirty] = useState(false);
  /** Page counts learned from drafts made here, beside the waiting ones. */
  const [readHere, setReadHere] = useState<ReadonlyMap<string, number>>(
    new Map(),
  );
  const drafting = useRef<AbortController | null>(null);
  const focusNext = useRef<"entry" | "panel" | null>(null);
  /** The newest read of the list, and how often Hum has said if AI is on. */
  const reads = useRef({ newest: 0, told: 0 });
  const { online, siteId, onSignedOut } = pms;
  const mayBuild = pms.may.build;

  /** Shows what Hum says of AI here. What the focus is on may go with it. */
  const settle = useCallback((available: boolean) => {
    reads.current.told += 1;
    const at = document.activeElement;
    if (at?.id === "pmd-open") focusNext.current = "entry";
    else if (at?.closest?.("#pmd-panel")) focusNext.current = "panel";
    setPanel((was) => panelWhen(available, was));
  }, []);

  /** Reads the list, and gives whether AI is on, or null when it can't say. */
  const readList = useCallback(async (): Promise<boolean | null> => {
    const read = ++reads.current.newest;
    const { told } = reads.current;
    const result = await api.list(siteId);
    const available = result.ok ? result.value.available : null;
    if (read !== reads.current.newest) return available;
    // Hum said so after this was asked: it may be from before, so ask again.
    if (told !== reads.current.told) return readList();
    if (result.ok) {
      setList(result.value);
      setListFailed(false);
      settle(result.value.available);
    } else if (pmDraftFailure(result.error).kind === "signed_out")
      onSignedOut();
    else setListFailed(true);
    return available;
  }, [api, siteId, onSignedOut, settle]);

  // AI can go off or on while the form is open: read again on coming back.
  useEffect(() => {
    if (!online || !mayBuild) return;
    const refresh = () => void readList();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    const { current } = reads;
    return () => {
      current.newest += 1;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [online, mayBuild, readList]);

  useEffect(
    () =>
      onDirty(
        formDirty || panel.kind === "drafting" || panel.kind === "review",
      ),
    [onDirty, formDirty, panel.kind],
  );
  useEffect(
    () => () => {
      drafting.current?.abort();
      onDirty(false);
    },
    [onDirty],
  );
  const aiOff = list !== null && !list.available;
  // Offline, or with the list unknown, the button stays: the panel says why.
  const offered = list ? list.available : !online || listFailed;
  useEffect(() => {
    const next = focusNext.current;
    if (next === "panel" && panel.kind !== "closed")
      document.getElementById("pmd-panel-title")?.focus();
    // With no button to go back to, the form's first field.
    else if (next === "entry" && panel.kind === "closed")
      document.getElementById(offered ? "pmd-open" : "pm-title")?.focus();
  }, [panel.kind, offered]);
  // Nothing changed: the focus stays where it is, now and later.
  useEffect(() => {
    focusNext.current = null;
  });

  const read = new Map([...(list ? pagesRead(list.drafts) : []), ...readHere]);

  async function create(
    pick: PmDraftPick,
    title: string | null,
    pages: number | null,
  ) {
    const from = pickSource(pick);
    if (!from || !online) return;
    drafting.current?.abort();
    const abort = new AbortController();
    drafting.current = abort;
    setPanel({ kind: "drafting", pick, title, pages });
    const { told } = reads.current;
    const result = await api.create(
      siteId,
      pmDraftCreateBody(form, from, newPmDraft(today)),
      abort.signal,
    );
    if (abort.signal.aborted) return;
    drafting.current = null;
    if (result.ok) {
      const created = result.value;
      if (created.kind === "none") {
        setPanel({ kind: "none", pick, reason: created.reason });
        if (created.reason !== "ai_off") return;
        const overlapped = told !== reads.current.told;
        setList((was) => ({
          ...(was ?? { from_documents: false, drafts: [] }),
          available: false,
        }));
        settle(false);
        // A list read meanwhile may be the later word.
        if (overlapped) void readList();
        return;
      }
      const { source } = created.draft;
      if (
        source.kind === "document" &&
        source.document_id &&
        source.pages_total !== null
      ) {
        const { document_id, pages_total } = source;
        setReadHere((was) => new Map(was).set(document_id, pages_total));
      }
      setPanel({ kind: "review", view: created.draft });
      return;
    }
    const failure = pmDraftFailure(result.error);
    if (failure.kind === "signed_out") return onSignedOut();
    if (failure.kind === "refused" && failure.error.error === "role_refused") {
      pms.deny("build");
      pms.openList();
      return;
    }
    setPanel({
      kind: "failed",
      pick,
      text: failure.kind === "refused" ? pmDraftErrorText(failure.error) : null,
    });
  }

  function stop() {
    drafting.current?.abort();
    drafting.current = null;
    if (panel.kind === "drafting")
      setPanel({ kind: "choosing", pick: panel.pick });
  }

  function close() {
    drafting.current?.abort();
    drafting.current = null;
    focusNext.current = "entry";
    setPanel({ kind: "closed" });
  }

  function approved(saved: PmDetail) {
    pms.list.reload();
    pms.detail.put(saved);
    notify(t("web.pms.created", { code: saved.pm.code ?? saved.pm.title }));
    if (!stillOpen()) return;
    onDirty(false);
    const outcome = pmAfterSave(saved, { apply: pms.may.apply });
    pms.setAfterSave(
      outcome.kind === "none" ? null : { pmId: saved.pm.id, outcome },
    );
    pms.openPm(saved.pm.id);
  }

  async function gone() {
    // AI off hides a draft: what was typed in the form is still the person's.
    if ((await readList()) === false) return stillOpen() && close();
    if (!stillOpen()) return;
    onDirty(false);
    pms.openList();
  }

  const open = panel.kind !== "closed" && panel.kind !== "review";

  const entry: PmSetupEntry = {
    hidden: panel.kind === "review",
    button: offered ? (
      <button
        type="button"
        id="pmd-open"
        className="hum-btn hum-btn--secondary pmd-open"
        aria-expanded={open}
        aria-controls={open ? "pmd-panel" : undefined}
        onClick={() =>
          open
            ? document.getElementById("pmd-panel-title")?.focus()
            : setPanel({ kind: "choosing", pick: noPick })
        }
      >
        <Icon id="sparkles" size={14} />
        {copy.draftWithHum}
      </button>
    ) : null,
    note: aiOff ? (
      <div className="pm-form-note" role="note">
        <Icon id="info" size={16} />
        <p>{pmDraftNoneText("ai_off", siteName).body}</p>
      </div>
    ) : null,
    side: open ? (
      <PmDraftPanelView
        pms={pms}
        form={form}
        panel={panel}
        read={read}
        siteName={siteName}
        onPick={(pick) => setPanel({ kind: "choosing", pick })}
        onCreate={(pick, title, pages) => void create(pick, title, pages)}
        onStop={stop}
        onClose={close}
      />
    ) : null,
    emptySteps: aiOff ? copy.emptyChecklistAiOff : copy.emptyChecklist,
    onForm: setForm,
  };

  return (
    <>
      {renderForm(entry, setFormDirty)}
      {panel.kind === "review" ? (
        <PmDraftReview
          pms={pms}
          api={api}
          view={panel.view}
          form={form}
          me={me ?? null}
          timeZone={timeZone}
          notify={notify}
          onView={(view) => setPanel({ kind: "review", view })}
          onApproved={approved}
          onRejected={close}
          onGone={() => void gone()}
          onLeave={() => {
            // A late refusal leaves too.
            if (!stillOpen()) return;
            onDirty(false);
            pms.openList();
          }}
        />
      ) : null}
    </>
  );
}
