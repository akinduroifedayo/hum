import {
  type AllocatedOrderRecord,
  allocatedPurchaseRows,
  type PurchaseRequestRecord,
} from "./purchase-requests.ts";
import { currentSite, mayHere, type Session } from "./sample-session.ts";
import {
  type ReadSiteFigure,
  SITE_FIGURES,
  SITE_MEASURES,
  type SiteBreakdown,
  type SiteFigure,
  type SiteFigureId,
  type SiteMeasure,
  type SitePerformance,
  siteExceptions,
} from "./site-performance.ts";

/** `lost`: access is gone, so nothing already shown may stay. */
export type SiteRead<T> =
  | { kind: "ok"; value: T }
  | { kind: "lost" }
  | { kind: "failed" };

const LOST_ACCESS: ReadonlySet<string> = new Set([
  "not_found",
  "role_refused",
  "signed_out",
  "session_ended",
  "guest_access_ended",
  "paused",
]);

export const siteReadRefused = (error: string): SiteRead<never> => ({
  kind: LOST_ACCESS.has(error) ? "lost" : "failed",
});

/** One purchase waiting for this person, by what the existing review opens. */
export interface SiteApproval {
  kind: "request" | "order" | "allocation";
  id: string;
  /** The request behind it; null for a combined order, which has several. */
  request_id: string | null;
  code: string | null;
  name: string | null;
  vendor: string;
  total: string;
  currency: string;
}

export interface SiteApprovals {
  rows: SiteApproval[];
  /** False when more of the queue was left unread. */
  complete: boolean;
}

export interface SiteApprovalReads {
  page(
    before?: string,
  ): Promise<SiteRead<{ rows: PurchaseRequestRecord[]; next?: string | null }>>;
  order(id: string): Promise<SiteRead<AllocatedOrderRecord>>;
}

const MAX_APPROVAL_PAGES = 10;

const decides = ({
  available_actions: actions,
}: {
  available_actions: readonly string[];
}) => actions.includes("approve") || actions.includes("reject");

function approvalOf(row: PurchaseRequestRecord): SiteApproval {
  const { order } = row;
  const { id, code, terms } = order ?? row;
  return {
    kind: order ? "order" : "request",
    id,
    request_id: row.id,
    code: code ?? null,
    name: row.part_name,
    vendor: row.vendor_name,
    total: terms.total_cost,
    currency: terms.currency,
  };
}

/**
 * The purchases this person may decide now. The list doesn't say who may
 * decide a combined order, so each pending one is opened to ask.
 */
export async function readSiteApprovals({
  page,
  order: open,
}: SiteApprovalReads): Promise<SiteRead<SiteApprovals>> {
  const requests: PurchaseRequestRecord[] = [];
  let next: string | null | undefined;
  for (let read = 0; read < MAX_APPROVAL_PAGES; read += 1) {
    const answer = await page(next ?? undefined);
    if (answer.kind !== "ok") return answer;
    requests.push(...answer.value.rows);
    next = answer.value.next;
    if (!next) break;
  }
  const rows = requests.filter(decides).map(approvalOf);
  for (const order of allocatedPurchaseRows(requests)) {
    if (order.status !== "pending") continue;
    const answer = await open(order.id);
    if (answer.kind === "failed") return answer;
    if (answer.kind === "lost" || !decides(answer.value)) continue;
    rows.push({
      kind: "allocation",
      id: order.id,
      request_id: null,
      code: order.code ?? null,
      name: order.first_part_name ?? null,
      vendor: order.vendor_name,
      total: order.total_cost,
      currency: order.currency,
    });
  }
  return { kind: "ok", value: { rows, complete: !next } };
}

export interface SiteHomeReads {
  performance(): Promise<SiteRead<SitePerformance>>;
  breakdown(measure: SiteMeasure): Promise<SiteRead<SiteBreakdown>>;
  approvals(): Promise<SiteRead<SiteApprovals>>;
}

export interface SiteHomeScope {
  /** Changes with the person, the site and the roles held there. */
  key: string;
  duty: "manager" | "viewer";
  approvals: boolean;
  reads: SiteHomeReads;
}

/** Null for anyone whose Home has no site performance. */
export function siteHomeScope(
  session: Session,
  person: string,
  reads: SiteHomeReads,
): SiteHomeScope | null {
  const held = session.rolesAt[session.currentSiteCode] ?? [];
  const duty = held.includes("Manager")
    ? "manager"
    : held.includes("Viewer")
      ? "viewer"
      : null;
  if (!duty || session.guest || !mayHere(session, "readSiteRecords"))
    return null;
  return {
    key: JSON.stringify([person, currentSite(session).id, [...held].sort()]),
    duty,
    approvals: duty === "manager" && mayHere(session, "decidePurchases"),
    reads,
  };
}

export interface SiteSlot<T> {
  /** The last answer in this scope; kept while a refresh runs or fails. */
  value: T | null;
  status: "loading" | "ready" | "failed" | "lost";
}

export interface SiteHomeState {
  duty: SiteHomeScope["duty"] | null;
  performance: SiteSlot<SitePerformance>;
  /** Null when this person has no approvals to see. */
  approvals: SiteSlot<SiteApprovals> | null;
  breakdown: (SiteSlot<SiteBreakdown> & { measure: SiteMeasure }) | null;
  /** The measure whose breakdown closed last, for focus on return. */
  returnTo: SiteMeasure | null;
}

const empty = (scope: SiteHomeScope | null): SiteHomeState => ({
  duty: scope?.duty ?? null,
  performance: { value: null, status: "loading" },
  approvals: scope?.approvals ? { value: null, status: "loading" } : null,
  breakdown: null,
  returnTo: null,
});

type Dated = Pick<SitePerformance, "as_of" | "range">;

const newer = (a: Dated, b: Dated) => Date.parse(a.as_of) > Date.parse(b.as_of);
const sameDays = ({ range: a }: Dated, { range: b }: Dated) =>
  a.from === b.from && a.to === b.to;

const figuresOf = ({ figures }: SitePerformance, measure: SiteMeasure) =>
  figures.filter(({ id }) => SITE_FIGURES[id].measure === measure);

type Fact = `${SiteFigureId}:${"target" | "labour"}`;

/** The targets and labour these figures withhold, or the ones they show. */
const factsOf = (
  figures: readonly SiteFigure[],
  which: "hidden" | "shown",
): Fact[] =>
  figures.flatMap((figure) => {
    if (figure.state !== "read") return [];
    const { id, target, money } = figure;
    const hidden = which === "hidden";
    const facts: Fact[] = [];
    if ((target === null) === hidden) facts.push(`${id}:target`);
    if (money?.excludes_labour === hidden) facts.push(`${id}:labour`);
    return facts;
  });

/** Whether `now` withholds labour or a target that `before` showed. */
function hidesMore(
  now: readonly SiteFigure[],
  before: readonly SiteFigure[],
): boolean {
  const shown = new Set(factsOf(before, "shown"));
  return factsOf(now, "hidden").some((fact) => shown.has(fact));
}

export type SiteHome = ReturnType<typeof createSiteHome>;

/** Manager and Viewer site performance on Home, for any screen to subscribe to. */
export function createSiteHome() {
  let scope: SiteHomeScope | null = null;
  let state = empty(null);
  /** As sent, less any `withheld` figure; `state` adds figures read since. */
  let summary: SitePerformance | null = null;
  const evidence = new Map<SiteMeasure, SiteBreakdown>();
  /** The last breakdown read, until a refresh of it fails. */
  let current: SiteBreakdown | null = null;
  /** The open breakdown as read; `state` withholds it while its days differ. */
  let opened: SiteHomeState["breakdown"] = null;
  const turns = { performance: 0, approvals: 0, breakdown: 0 };
  const listeners = new Set<() => void>();
  /** Changes whenever everything is cleared, so no earlier answer counts after. */
  let generation = 0;
  let arrivals = 0;
  /** The arrival that last hid each fact; only a read asked for since may show it. */
  const hiddenAt = new Map<Fact, number>();
  const withheld = new Set<SiteMeasure>();

  function dropEvidence(measure: SiteMeasure) {
    if (current?.measure === measure) current = null;
    evidence.delete(measure);
  }

  function recordHidden(figures: readonly SiteFigure[]) {
    arrivals += 1;
    for (const fact of factsOf(figures, "hidden")) hiddenAt.set(fact, arrivals);
  }

  const showsHidden = (figures: readonly SiteFigure[], asked: number) =>
    factsOf(figures, "shown").some((fact) => asked < (hiddenAt.get(fact) ?? 0));

  function withholdSummary(from: SitePerformance, measure: SiteMeasure) {
    withheld.add(measure);
    return {
      ...from,
      figures: from.figures.map(
        (figure): SiteFigure =>
          SITE_FIGURES[figure.id].measure === measure
            ? { id: figure.id, state: "failed" }
            : figure,
      ),
    };
  }

  function acceptSummary(answer: SitePerformance, asked: number) {
    recordHidden(answer.figures);
    withheld.clear();
    summary = answer;
    for (const measure of SITE_MEASURES) {
      const figures = figuresOf(answer, measure);
      const found = evidence.get(measure);
      if (found && hidesMore(figures, found.figures)) dropEvidence(measure);
      if (showsHidden(figures, asked))
        summary = withholdSummary(summary, measure);
    }
  }

  function acceptBreakdown(answer: SiteBreakdown, asked: number) {
    const { measure, figures } = answer;
    recordHidden(figures);
    if (summary && hidesMore(figures, figuresOf(summary, measure)))
      summary = withholdSummary(summary, measure);
    if (showsHidden(figures, asked)) {
      dropEvidence(measure);
      return;
    }
    evidence.set(measure, answer);
    current = answer;
  }

  /** A replaced read's answer is never shown, but what it hides stays hidden. */
  function heedReplaced(figures: readonly SiteFigure[]) {
    if (factsOf(figures, "hidden").length === 0) return;
    recordHidden(figures);
    for (const measure of SITE_MEASURES) {
      const found = evidence.get(measure);
      const hides =
        summary !== null && hidesMore(figures, figuresOf(summary, measure));
      if (summary && hides) summary = withholdSummary(summary, measure);
      if (
        found &&
        (hidesMore(figures, found.figures) ||
          (hides && opened?.value !== found))
      )
        dropEvidence(measure);
    }
    update({});
  }

  function permitted(
    open: SiteHomeState["breakdown"],
  ): SiteHomeState["breakdown"] {
    if (!open?.value || evidence.has(open.measure)) return open;
    return {
      measure: open.measure,
      value: null,
      status: open.status === "ready" ? "failed" : open.status,
    };
  }

  /** An open breakdown and its headline agree; otherwise the newer read wins. */
  function headline(open: SiteHomeState["breakdown"]): SitePerformance | null {
    if (!summary) return null;
    const from = summary;
    return {
      ...from,
      figures: from.figures.map((figure): SiteFigure => {
        const { measure } = SITE_FIGURES[figure.id];
        const found = evidence.get(measure);
        const read = found?.figures.find(({ id }) => id === figure.id);
        if (!found || !read || !sameDays(found, from)) return figure;
        const behind = found === current && open?.value === found;
        return behind || withheld.has(measure) || newer(found, from)
          ? read
          : figure;
      }),
    };
  }

  /** Whether a breakdown withholds the summary's figure, or a newer one differs. */
  function outdated(measure: SiteMeasure): boolean {
    if (withheld.has(measure)) return true;
    const found = evidence.get(measure);
    if (!summary || !found || !newer(found, summary)) return false;
    return (
      !sameDays(found, summary) ||
      JSON.stringify(found.figures) !==
        JSON.stringify(figuresOf(summary, measure))
    );
  }

  /** Withholds evidence for other days than the summary's, until both agree. */
  function matching(
    summaryStatus: SiteHomeState["performance"]["status"],
  ): SiteHomeState["breakdown"] {
    if (!opened?.value || !summary || sameDays(opened.value, summary))
      return opened;
    const loading = opened.status === "loading" || summaryStatus === "loading";
    return {
      measure: opened.measure,
      value: null,
      status: loading ? "loading" : "failed",
    };
  }

  function show(next: SiteHomeState) {
    opened = permitted(next.breakdown);
    state = {
      ...next,
      performance: { ...next.performance, value: headline(opened) },
      breakdown: matching(next.performance.status),
    };
    for (const listener of listeners) listener();
  }

  const update = (change: Partial<SiteHomeState>) =>
    show({ ...state, breakdown: opened, ...change });

  /** Stops every answer still on its way, then drops what was shown. */
  function clear(next: SiteHomeState) {
    turns.performance += 1;
    turns.approvals += 1;
    turns.breakdown += 1;
    generation += 1;
    summary = null;
    current = null;
    evidence.clear();
    hiddenAt.clear();
    withheld.clear();
    show(next);
  }

  function lose() {
    const gone = empty(scope);
    clear({
      ...gone,
      performance: { value: null, status: "lost" },
      approvals: null,
    });
  }

  /**
   * Resolves to whether this read's answer is now the one shown. A read
   * replaced by a later one can still lose access, or hide through `replaced`.
   */
  async function load<T>(
    name: keyof typeof turns,
    last: () => T | null,
    read: () => Promise<SiteRead<T>>,
    put: (slot: SiteSlot<T>, asked: number) => void,
    lost: () => void,
    replaced?: (value: T) => void,
  ): Promise<boolean> {
    turns[name] += 1;
    const turn = turns[name];
    const started = generation;
    const asked = arrivals;
    put({ value: last(), status: "loading" }, asked);
    let answer: SiteRead<T>;
    try {
      answer = await read();
    } catch {
      answer = { kind: "failed" };
    }
    if (started !== generation) return false;
    if (answer.kind === "lost") lost();
    else if (turn !== turns[name]) {
      if (answer.kind === "ok") replaced?.(answer.value);
      return false;
    } else if (answer.kind === "failed")
      put({ value: last(), status: "failed" }, asked);
    else put({ value: answer.value, status: "ready" }, asked);
    return answer.kind === "ok";
  }

  const loadSummary = (reads: SiteHomeReads) =>
    load(
      "performance",
      () => summary,
      reads.performance,
      (slot, asked) => {
        if (slot.status === "ready" && slot.value)
          acceptSummary(slot.value, asked);
        update({ performance: slot });
      },
      lose,
      ({ figures }) => heedReplaced(figures),
    );

  const loadBreakdown = (reads: SiteHomeReads, measure: SiteMeasure) =>
    load(
      "breakdown",
      () => (opened?.measure === measure ? opened.value : null),
      () => reads.breakdown(measure),
      (slot, asked) => {
        if (slot.status === "ready" && slot.value)
          acceptBreakdown(slot.value, asked);
        else if (slot.status === "failed") current = null;
        update({ breakdown: { ...slot, measure } });
      },
      lose,
      ({ figures }) => heedReplaced(figures),
    );

  async function refresh(from?: SiteHomeReads): Promise<void> {
    if (!scope || state.performance.status === "lost") return;
    const reads = from ?? scope.reads;
    const { approvals, breakdown } = state;
    await Promise.all([
      loadSummary(reads),
      approvals &&
        load(
          "approvals",
          () => state.approvals?.value ?? null,
          reads.approvals,
          (slot) => update({ approvals: slot }),
          () => {
            turns.approvals += 1;
            update({ approvals: null });
          },
        ),
      breakdown && loadBreakdown(reads, breakdown.measure),
    ]);
  }

  return {
    state: () => state,

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /**
     * Another key clears what was shown before anything loads. `measure` is the
     * breakdown to start with, read afresh; an unchanged key keeps its own.
     */
    async open(
      next: SiteHomeScope | null,
      measure: SiteMeasure | null = null,
    ): Promise<void> {
      const same = next !== null && next.key === scope?.key;
      scope = next;
      if (!same || state.performance.status === "lost")
        clear({
          ...empty(next),
          breakdown:
            next && measure
              ? { measure, value: null, status: "loading" }
              : null,
        });
      await refresh();
    },

    /** Reads everything shown again. A timer passes `from`, the same site's automatic reads. */
    refresh,

    /** Reads the summary again too when the breakdown shows it has changed. */
    async openBreakdown(measure: SiteMeasure): Promise<void> {
      if (!scope || state.performance.status === "lost") return;
      const { reads } = scope;
      if ((await loadBreakdown(reads, measure)) && outdated(measure))
        await loadSummary(reads);
    },

    closeBreakdown() {
      if (!state.breakdown) return;
      turns.breakdown += 1;
      update({ breakdown: null, returnTo: state.breakdown.measure });
    },
  };
}

export interface SiteMeasureView {
  measure: SiteMeasure;
  figures: SiteFigure[];
}

export interface SiteHomeView {
  duty: SiteHomeState["duty"];
  status: SiteSlot<SitePerformance>["status"];
  as_of: string | null;
  range: SitePerformance["range"] | null;
  comparison: SitePerformance["comparison"] | null;
  /** In reading order on phones; beside each other on web. */
  sections: ("measures" | "approvals")[];
  /** The Manager's largest miss, taken out of `measures` so it shows once. */
  lead: (SiteMeasureView & { leading: SiteFigureId }) | null;
  measures: SiteMeasureView[];
  /** Largest miss first. */
  exceptions: ReadSiteFigure[];
  approvals:
    | (SiteApprovals & {
        status: SiteSlot<SiteApprovals>["status"];
        /** The whole queue was read and nothing waits. */
        quiet: boolean;
      })
    | null;
  breakdown: SiteHomeState["breakdown"];
  returnTo: SiteMeasure | null;
  /** What may ask for Home's one lift; a running personal job still wins it. */
  lifts: ("offTarget" | "approval")[];
}

export function siteHomeView({
  duty,
  performance: { value, status },
  approvals: queue,
  breakdown,
  returnTo,
}: SiteHomeState): SiteHomeView {
  const figures = value?.figures ?? [];
  const exceptions = siteExceptions(figures);
  const all = value
    ? SITE_MEASURES.map((measure) => ({
        measure,
        figures: figures.filter(
          ({ id }) => SITE_FIGURES[id].measure === measure,
        ),
      }))
    : [];
  const leading = duty === "manager" ? exceptions[0]?.id : undefined;
  const led = leading && SITE_FIGURES[leading].measure;
  const pulled = all.find(({ measure }) => measure === led);
  const lead = leading && pulled ? { ...pulled, leading } : null;
  const approvals = queue && {
    rows: queue.value?.rows ?? [],
    complete: queue.value?.complete ?? false,
    status: queue.status,
    quiet:
      queue.status === "ready" &&
      queue.value?.complete === true &&
      queue.value.rows.length === 0,
  };
  const lifts: SiteHomeView["lifts"] = [];
  if (lead && status === "ready") lifts.push("offTarget");
  if (approvals?.status === "ready" && approvals.rows.length > 0)
    lifts.push("approval");
  return {
    duty,
    status,
    as_of: value?.as_of ?? null,
    range: value?.range ?? null,
    comparison: value?.comparison ?? null,
    sections: !duty ? [] : approvals ? ["measures", "approvals"] : ["measures"],
    lead,
    measures: all.filter((each) => each !== pulled || !lead),
    exceptions,
    approvals,
    breakdown,
    returnTo,
    lifts,
  };
}

/** What no figure has, so Home says it once under the panel's title. */
export function sharedSiteNotes(figures: readonly SiteFigure[]): {
  /** No figure has a target. */
  noTargets: boolean;
  /** No figure has an earlier period. `since` is what most say; the rest say their own day. */
  noEarlier: { since: string | null } | null;
} {
  const read = figures.filter((figure) => figure.state === "read");
  if (read.length < 2 || read.length < figures.length)
    return { noTargets: false, noEarlier: null };
  const days = read.flatMap(({ change }) =>
    change.state === "missing_history" ? [change.recorded_from] : [],
  );
  const often = (day: string | null) => days.filter((d) => d === day).length;
  const [since = null] = [...days].sort((a, b) => often(b) - often(a));
  return {
    noTargets: read.every(({ target }) => target?.state === "no_target_set"),
    noEarlier: days.length === read.length ? { since } : null,
  };
}
