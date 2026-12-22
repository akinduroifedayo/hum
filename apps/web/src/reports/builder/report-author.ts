import {
  type ReportContent,
  type ReportDefinition,
  type ReportResult,
  type ReportRunSource,
  resolvedReportDefinition,
  type SavedReport,
  type SavedReportDraft,
  sameReportContent,
} from "@hum/session";
import type { createReportBuilderApi } from "../../report-builder-api.ts";
import {
  createReportDraftSession,
  type ReportDraftState,
} from "../../report-draft-session.ts";
import {
  type ReportContentProblem,
  reportContentProblem,
  reportPreviewKey,
} from "./builder-edits.ts";

export type ReportAuthorApi = Pick<
  ReturnType<typeof createReportBuilderApi>,
  | "ask"
  | "open"
  | "drafts"
  | "saveDraft"
  | "discardDraft"
  | "publish"
  | "start"
  | "run"
  | "cancel"
>;

/** What to edit. A template or a copy starts as `new`, with its own definition. */
export type ReportAuthorTarget =
  | { kind: "new"; name: string; definition: ReportDefinition }
  | { kind: "report"; id: string }
  | { kind: "draft"; id: string };

export interface ReportAuthorStart {
  report_id: string;
  /** Null for a report nobody has published. */
  published: SavedReport | null;
  /** Unpublished changes from an earlier session. */
  draft: SavedReportDraft | null;
  content: ReportContent;
}

export type ReportSaveProblem =
  /** The same draft changed in another window or device. */
  | "changed"
  /** Someone published the report after this draft began. */
  | "published_since"
  | "name_taken"
  | "record_not_here"
  | "chart_unresolved"
  | "access_refused"
  | "no_connection"
  | "server_error";

export type ReportPreviewProblem =
  | "unsaved"
  | "chart_unresolved"
  | "record_not_here"
  | "run_active"
  | "failed"
  | "cancelled"
  | "expired"
  | "access_refused"
  | "no_connection"
  | "server_error";

export interface ReportPreview {
  readonly running: boolean;
  readonly progress: { done: number; total: number } | null;
  /** The last finished results, kept while newer ones are on the way. */
  readonly results: readonly ReportResult[] | null;
  readonly finished_at: string | null;
  /** The report changed after these results. */
  readonly outdated: boolean;
  readonly problem: ReportPreviewProblem | null;
}

export interface ReportAuthorState {
  readonly draft: ReportDraftState;
  readonly published: SavedReport | null;
  /** Everything on screen is in the private draft or published. */
  readonly saved: boolean;
  /** It differs from what readers see. */
  readonly changed: boolean;
  readonly saving: boolean;
  readonly publishing: boolean;
  /** This session began with changes left unpublished earlier. */
  readonly recovered: boolean;
  readonly incomplete: ReportContentProblem | null;
  readonly problem: ReportSaveProblem | null;
  /** The other side of a conflict moved on before the author's choice, so it needs making again. */
  readonly conflict_moved: boolean;
  readonly preview: ReportPreview;
  /** The person can't open the report any more: everything here is gone. */
  readonly closed: boolean;
}

type Own = Pick<
  ReportAuthorState,
  | "published"
  | "saving"
  | "publishing"
  | "recovered"
  | "problem"
  | "conflict_moved"
> & { readonly preview: Omit<ReportPreview, "outdated"> };

/** What the server holds for this report now: the person's open draft, and what readers see. */
interface Rival {
  draft: SavedReportDraft | null;
  report: SavedReport | null;
}
const sameDraft = (a: Rival, b: Rival) =>
  a.draft?.id === b.draft?.id && a.draft?.revision === b.draft?.revision;
const sameReport = (a: Rival, b: Rival) =>
  a.report?.revision === b.report?.revision;

const SAVE_AFTER_MS = 800;
const POLL_MS = 500;
const RUN_TRIES = 6;
const POLL_MISSES = 3;
const NO_PREVIEW: Own["preview"] = {
  running: false,
  progress: null,
  results: null,
  finished_at: null,
  problem: null,
};

const contentOf = ({ name, definition }: ReportContent): ReportContent => ({
  name,
  definition,
});

const known = <T extends string>(
  error: string,
  problems: readonly T[],
): T | "server_error" =>
  problems.find((problem) => problem === error) ?? "server_error";

const saveProblemOf = (error: string): ReportSaveProblem =>
  known(error, [
    "changed",
    "name_taken",
    "record_not_here",
    "chart_unresolved",
    "access_refused",
    "no_connection",
  ]);

export const previewProblemOf = (error: string): ReportPreviewProblem =>
  known(error, [
    "chart_unresolved",
    "record_not_here",
    "run_active",
    "access_refused",
    "no_connection",
  ]);

const mayHaveLanded = (error: string) =>
  error === "no_connection" || error === "server_error";

/** Reads what the person may edit, with any changes they left unpublished. */
export async function openReportAuthor({
  site,
  target,
  api,
  newId = () => crypto.randomUUID(),
}: {
  site: string;
  target: ReportAuthorTarget;
  api: Pick<ReportAuthorApi, "open" | "drafts">;
  newId?: () => string;
}): Promise<
  { ok: true; start: ReportAuthorStart } | { ok: false; error: string }
> {
  if (target.kind === "new")
    return {
      ok: true,
      start: {
        report_id: newId(),
        published: null,
        draft: null,
        content: contentOf(target),
      },
    };
  const drafts = await api.drafts(site);
  if (!drafts.ok) return { ok: false, error: drafts.error.error };
  const draft =
    drafts.value.find((each) =>
      target.kind === "draft"
        ? each.id === target.id
        : each.report_id === target.id,
    ) ?? null;
  if (target.kind === "draft" && !draft)
    return { ok: false, error: "not_found" };
  const report_id = draft?.report_id ?? target.id;
  if (draft?.base === 0)
    return {
      ok: true,
      start: { report_id, published: null, draft, content: contentOf(draft) },
    };
  const report = await api.open(site, report_id);
  if (!report.ok) return { ok: false, error: report.error.error };
  if (report.value.access === "viewer")
    return { ok: false, error: "access_refused" };
  return {
    ok: true,
    start: {
      report_id,
      published: report.value,
      draft,
      content: contentOf(draft ?? report.value),
    },
  };
}

/**
 * One author's editing session. Each change is kept in a private draft on the
 * server, and readers see nothing until `publish`. Previews run from that
 * draft. Every write waits for the one before it.
 */
export function createReportAuthor({
  site,
  start,
  api,
  newId = () => crypto.randomUUID(),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: {
  site: string;
  start: ReportAuthorStart;
  api: ReportAuthorApi;
  newId?: () => string;
  wait?: (ms: number) => Promise<void>;
}) {
  const session = createReportDraftSession({
    site,
    start: start.content,
    api,
    newId,
    wait,
  });
  const listeners = new Set<() => void>();
  let draft = {
    id: start.draft?.id ?? newId(),
    revision: start.draft?.revision ?? 0,
  };
  let base = start.draft?.base ?? start.published?.revision ?? 0;
  let kept: ReportContent | null =
    start.draft || start.published ? start.content : null;
  let shown = start.published && contentOf(start.published);
  /** Sent, but no answer came back: it goes again before anything newer. */
  let unanswered: ReportContent | null = null;
  let publishUnanswered: ReportContent | null = null;
  /** What the conflict on screen is about: `Keep mine` replaces this and nothing newer. */
  let faced: Rival | null = null;

  let seen = session.current().edits.present;
  let edits = 0;
  let disposed = false;
  let forgone = false;
  let queue: Promise<unknown> = Promise.resolve();

  let wanted = 0;
  let forced = false;
  let cancelled = false;
  let looping: Promise<void> | null = null;
  let ranKey: string | null = null;
  let unansweredRun: string | null = null;

  let own: Own = {
    published: start.published,
    saving: false,
    publishing: false,
    recovered: start.draft !== null,
    problem: null,
    conflict_moved: false,
    preview: NO_PREVIEW,
  };

  const present = () => session.current().edits.present;
  const closed = () => session.current().closed;
  const unsaved = (): boolean => {
    if (closed()) return false;
    if (kept === null) return session.current().edits.past.length > 0;
    return unanswered !== null || !sameReportContent(kept, present());
  };

  function build(): ReportAuthorState {
    const current = session.current();
    const content = current.edits.present;
    return {
      ...own,
      draft: current,
      saved: kept !== null && sameReportContent(kept, content),
      changed: shown === null || !sameReportContent(shown, content),
      incomplete: reportContentProblem(content),
      preview: {
        ...own.preview,
        outdated:
          own.preview.results !== null && reportPreviewKey(content) !== ranKey,
      },
      closed: current.closed,
    };
  }
  let state = build();

  function set(change: Partial<Own> = {}) {
    own = { ...own, ...change };
    state = build();
    for (const listener of listeners) listener();
  }
  const setPreview = (change: Partial<Own["preview"]>) =>
    set({ preview: { ...own.preview, ...change } });

  session.subscribe(() => {
    if (closed()) {
      set({
        published: null,
        saving: false,
        publishing: false,
        problem: null,
        preview: NO_PREVIEW,
      });
      return;
    }
    const next = present();
    if (next !== seen) {
      seen = next;
      forgone = false;
      saveSoon();
    }
    set();
  });

  function saveSoon() {
    edits += 1;
    const turn = edits;
    void wait(SAVE_AFTER_MS).then(() => {
      if (turn === edits && !closed() && !disposed) preview();
    });
  }

  function exclusive<T>(work: () => Promise<T>): Promise<T> {
    const next = queue.then(work);
    queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  function refuse(error: string): false {
    faced = null;
    if (error === "not_found") session.close();
    else
      set({
        saving: false,
        publishing: false,
        problem: saveProblemOf(error),
        ...(error === "access_refused" && { preview: NO_PREVIEW }),
      });
    return false;
  }

  /** Null when it couldn't be read, or the person may no longer edit it: that is then the problem shown. */
  async function readRival(): Promise<Rival | null> {
    const listed = await api.drafts(site);
    if (closed()) return null;
    if (!listed.ok) {
      refuse(listed.error.error);
      return null;
    }
    const opened = await api.open(site, start.report_id);
    if (closed()) return null;
    if (!opened.ok && (own.published || opened.error.error !== "not_found")) {
      refuse(opened.error.error);
      return null;
    }
    const report = opened.ok ? opened.value : null;
    if (report?.access === "viewer") {
      refuse("access_refused");
      return null;
    }
    return {
      draft:
        listed.value.find(({ report_id }) => report_id === start.report_id) ??
        null,
      report,
    };
  }

  function face(
    rival: Rival,
    problem: "changed" | "published_since",
    conflict_moved = false,
  ): false {
    faced = rival;
    set({ saving: false, publishing: false, problem, conflict_moved });
    return false;
  }

  /** `not_found` is a draft finished elsewhere, whose words here are kept, or lost access. */
  async function refuseWrite(
    error: string,
    conflict_moved = false,
  ): Promise<false> {
    if (error !== "not_found" && error !== "changed") return refuse(error);
    kept = null;
    const rival = await readRival();
    return rival ? face(rival, "changed", conflict_moved) : false;
  }

  function adopt(report: SavedReport, content: ReportContent) {
    draft = { id: newId(), revision: 0 };
    base = report.revision;
    kept = content;
    shown = content;
    unanswered = null;
    publishUnanswered = null;
    set({
      published: report,
      saving: false,
      publishing: false,
      recovered: false,
      problem: null,
    });
  }

  /**
   * Settles a publication that got no answer. Its draft being gone doesn't
   * show it landed, so the server is asked about that exact revision again: a
   * draft that is gone can't be published anew. False leaves the author's
   * words unsaved here, with the problem shown.
   */
  async function settlePublication(content: ReportContent): Promise<boolean> {
    const listed = await api.drafts(site);
    if (closed()) return false;
    if (!listed.ok) return refuse(listed.error.error);
    if (listed.value.some(({ id }) => id === draft.id)) {
      publishUnanswered = null;
      return true;
    }
    const answer = await api.publish(site, draft.id, draft.revision);
    if (closed()) return false;
    if (answer.ok) {
      adopt(answer.value, content);
      return true;
    }
    const { error } = answer.error;
    if (!mayHaveLanded(error)) publishUnanswered = null;
    return refuseWrite(error);
  }

  const stopped = () =>
    own.problem === "changed" ||
    own.problem === "published_since" ||
    own.problem === "access_refused";

  async function sendDraft(content: ReportContent) {
    const answer = await api.saveDraft(site, draft.id, {
      ...contentOf(content),
      report_id: start.report_id,
      base,
      revision: draft.revision,
    });
    if (closed()) return answer;
    if (answer.ok) {
      unanswered = null;
      draft = { id: draft.id, revision: answer.value.revision };
      kept = content;
    } else if (mayHaveLanded(answer.error.error)) unanswered = content;
    return answer;
  }

  /** True once the draft or the published report holds everything on screen. */
  async function saveAll(): Promise<boolean> {
    if (closed() || stopped()) return false;
    if (publishUnanswered && !(await settlePublication(publishUnanswered)))
      return false;
    while (
      unanswered !== null ||
      kept === null ||
      !sameReportContent(kept, present())
    ) {
      const content = unanswered ?? present();
      if (reportContentProblem(content)) {
        set({ saving: false });
        return false;
      }
      set({ saving: true, problem: null });
      const answer = await sendDraft(content);
      if (closed()) return false;
      if (!answer.ok) return refuseWrite(answer.error.error);
    }
    set({ saving: false, problem: null });
    return true;
  }
  const flush = () => exclusive(saveAll);

  async function publishNow(): Promise<SavedReport | null> {
    if (closed() || reportContentProblem(present())) return null;
    set({ publishing: true });
    const ready = await saveAll();
    if (!ready || draft.revision === 0) {
      if (!closed()) set({ publishing: false });
      return ready ? own.published : null;
    }
    const content = kept ?? present();
    if (!resolvedReportDefinition(content.definition)) {
      refuse("chart_unresolved");
      return null;
    }
    const answer = await api.publish(site, draft.id, draft.revision);
    if (closed()) return null;
    if (answer.ok) {
      adopt(answer.value, content);
      if (!sameReportContent(content, present())) saveSoon();
      return answer.value;
    }
    const { error } = answer.error;
    if (mayHaveLanded(error)) publishUnanswered = content;
    if (error !== "changed") {
      await refuseWrite(error);
      return null;
    }
    kept = null;
    const rival = await readRival();
    if (!rival) return null;
    const same =
      rival.draft?.id === draft.id && rival.draft.revision === draft.revision;
    if (same) kept = content;
    face(rival, same ? "published_since" : "changed");
    return null;
  }

  function show(content: ReportContent) {
    session.change(content);
    edits += 1;
    preview();
  }

  /**
   * Back to what readers see. False when nothing was ever published, and the
   * session ends. A newer draft saved elsewhere stays, as a `changed` problem.
   * A save with no answer goes again first, to learn the revision it made.
   */
  async function discardNow(): Promise<boolean> {
    if (closed()) return false;
    edits += 1;
    const onServer = draft.revision > 0 || unanswered !== null;
    if (onServer) {
      set({ saving: true });
      const resent = unanswered && (await sendDraft(unanswered));
      if (closed()) return false;
      const gone =
        resent && !resent.ok
          ? resent
          : await api.discardDraft(site, draft.id, draft.revision);
      if (closed()) return false;
      if (!gone.ok && gone.error.error !== "not_found") {
        await refuseWrite(gone.error.error);
        return true;
      }
    }
    if (!own.published || !shown) {
      session.close();
      return false;
    }
    if (!onServer) {
      const content = shown;
      adopt(own.published, content);
      show(content);
      return true;
    }
    const report = await api.open(site, start.report_id);
    if (closed()) return false;
    if (!report.ok) {
      refuse(report.error.error);
      return true;
    }
    adopt(report.value, contentOf(report.value));
    show(contentOf(report.value));
    return true;
  }

  async function settleConflict(keep: "mine" | "theirs"): Promise<boolean> {
    const published_since = own.problem === "published_since";
    const before = faced;
    const rival = await readRival();
    if (!rival) return false;
    const { draft: other, report } = rival;
    const unseen =
      other !== null &&
      (other.id !== draft.id || other.revision !== draft.revision);
    if (keep === "theirs" && published_since && unseen)
      return face(rival, "changed", true);
    if (
      keep === "mine" &&
      !(before && sameDraft(before, rival) && sameReport(before, rival))
    ) {
      const draftMoved = !before || (other && !sameDraft(before, rival));
      const reportMoved = before && !sameReport(before, rival);
      return face(
        rival,
        !draftMoved && reportMoved && !unseen ? "published_since" : "changed",
        true,
      );
    }

    faced = null;
    unanswered = null;
    publishUnanswered = null;
    if (keep === "mine") {
      draft = other
        ? { id: other.id, revision: other.revision }
        : { id: newId(), revision: 0 };
      base = report?.revision ?? 0;
      kept = null;
      shown = report && contentOf(report);
      set({ published: report, problem: null });
      return saveAll();
    }
    if (other && !published_since) {
      draft = { id: other.id, revision: other.revision };
      base = other.base;
      kept = contentOf(other);
      shown = report && contentOf(report);
      set({ published: report, saving: false, problem: null });
      show(contentOf(other));
      return true;
    }
    if (!report) {
      session.close();
      return false;
    }
    if (other) {
      const gone = await api.discardDraft(site, other.id, other.revision);
      if (closed()) return false;
      if (!gone.ok && gone.error.error !== "not_found")
        return refuseWrite(gone.error.error, true);
    }
    adopt(report, contentOf(report));
    show(contentOf(report));
    return true;
  }

  async function runOnce(turn: number, again: boolean): Promise<void> {
    const stale = () => turn !== wanted || cancelled || disposed || closed();
    const saved = await flush();
    if (stale()) return;
    const content = present();
    if (reportContentProblem(content)) {
      setPreview({ running: false, progress: null, problem: null });
      return;
    }
    if (!saved) {
      setPreview({ running: false, progress: null, problem: "unsaved" });
      return;
    }
    if (!resolvedReportDefinition(content.definition)) {
      setPreview({
        running: false,
        progress: null,
        problem: "chart_unresolved",
      });
      return;
    }
    const key = reportPreviewKey(content);
    if (!again && key === ranKey && own.preview.results) {
      setPreview({ running: false, progress: null, problem: null });
      return;
    }
    setPreview({ running: true, progress: null, problem: null });
    if (unansweredRun) {
      await api.cancel(site, unansweredRun);
      unansweredRun = null;
      if (stale()) return;
    }
    const id = newId();
    const from = draft.id;
    const source = (): ReportRunSource =>
      draft.revision > 0
        ? { kind: "draft", draft_id: draft.id }
        : { kind: "report", report_id: start.report_id, view_id: null };
    let answer = await api.start(site, id, source());
    for (
      let tries = 0;
      tries < RUN_TRIES &&
      !stale() &&
      !answer.ok &&
      answer.error.error === "run_active";
      tries += 1
    ) {
      await wait(POLL_MS);
      if (!stale()) answer = await api.start(site, id, source());
    }
    let misses = 0;
    while (!stale() && answer.ok && answer.value.state === "running") {
      setPreview({ progress: answer.value.progress });
      await wait(POLL_MS);
      if (stale()) break;
      const next = await api.run(site, id);
      if (
        !next.ok &&
        next.error.error === "no_connection" &&
        misses < POLL_MISSES
      )
        misses += 1;
      else answer = next;
    }
    if (!answer.ok && mayHaveLanded(answer.error.error)) unansweredRun = id;
    if (stale()) {
      if (answer.ok && answer.value.state === "running")
        await api.cancel(site, id);
      return;
    }
    if (!answer.ok) {
      const { error } = answer.error;
      if (error === "not_found" && draft.id !== from) {
        wanted += 1;
        return;
      }
      if (error === "not_found") await exclusive(() => refuseWrite(error));
      if (!closed())
        setPreview({
          running: false,
          progress: null,
          problem: previewProblemOf(error),
        });
      return;
    }
    const { state: ended, results, finished_at } = answer.value;
    if (ended === "ready" && results) {
      ranKey = key;
      setPreview({
        running: false,
        progress: null,
        results,
        finished_at,
        problem: null,
      });
      return;
    }
    setPreview({
      running: false,
      progress: null,
      problem: ended === "cancelled" || ended === "expired" ? ended : "failed",
    });
  }

  async function runWanted() {
    let turn: number;
    do {
      turn = wanted;
      const again = forced;
      forced = false;
      await runOnce(turn, again);
    } while (turn !== wanted && !disposed && !closed());
    looping = null;
  }

  /** Saves, then runs the report again if its figures could have changed. */
  function preview(again = false) {
    if (closed() || disposed) return;
    wanted += 1;
    cancelled = false;
    forced ||= again;
    looping ??= runWanted();
  }

  function cancelPreview() {
    if (!own.preview.running) return;
    cancelled = true;
    setPreview({ running: false, progress: null, problem: "cancelled" });
  }

  return {
    session,
    current: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    preview,
    cancelPreview,

    /** Tries the save, publication check and preview again after a failure. */
    retry() {
      if (!stopped()) set({ problem: null });
      preview();
    },

    /** Makes the draft what readers see; null when it couldn't be. */
    publish: () => exclusive(publishNow),
    discard: () => exclusive(discardNow),
    /** Settles a `changed` or `published_since` problem. Neither publishes. */
    settle: (keep: "mine" | "theirs") => exclusive(() => settleConflict(keep)),

    /** A person has one run at a time, so the report's own preview makes way. */
    async previewFormula(): Promise<void> {
      cancelPreview();
      if (looping) await looping;
      await session.previewFormula();
    },

    /** Whether leaving now would lose a change. */
    unsaved,

    /** Saves the latest change, and stays open. False when leaving would lose it. */
    async finish(): Promise<boolean> {
      await flush();
      return !unsaved();
    },

    /** The person agreed to lose what couldn't be saved. A new change takes it back. */
    forgo() {
      forgone = true;
    },

    /**
     * Leaves the screen: the last change is still saved, and no run is left
     * going. False when a change was lost that the person didn't agree to lose.
     */
    async leave(): Promise<boolean> {
      edits += 1;
      disposed = true;
      await flush();
      return forgone || !unsaved();
    },

    /** Forgets everything, for a sign-out or a change of site. */
    close() {
      disposed = true;
      session.close();
    },
  };
}

export type ReportAuthor = ReturnType<typeof createReportAuthor>;
