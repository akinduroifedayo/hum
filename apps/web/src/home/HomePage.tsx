import { t } from "@hum/i18n/web";
import {
  createHomeShortcuts,
  crewHomeView,
  currentSite,
  dayWithYear,
  type HoldReason,
  type HomeDestinations,
  homeSummary,
  type Monitor,
  type MonitorContext,
  type MonitorState,
  mayHere,
  monitorContext,
  monitorWidgets,
  openHomeLayout,
  openingBacklogView,
  type RequestReadMarks,
  type Session,
  siteToday,
  type TimeCategory,
} from "@hum/session";
import type { SiteApproval } from "@hum/session/site-home";
import {
  Fragment,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { automaticFetch } from "../api-call.ts";
import type { AskedChart } from "../ask/ask-model.ts";
import { createBacklogApi } from "../backlog-api.ts";
import { type HomeJobs, type HomeJobsInput, homeJobsOf } from "../home-jobs.ts";
import type { NewReport } from "../reports/library/report-library-model.ts";
import type { RequestsApi } from "../requests-api.ts";
import { Icon } from "../shell/Icon.tsx";
import { SkeletonLines, TryAgain } from "../shell/States.tsx";
import { createWorkOrdersApi, type WorkOrdersApi } from "../work-orders-api.ts";
import { type FirstWeekHome, FirstWeekPanel } from "./FirstWeek.tsx";
import { firstWeekStepShown } from "./first-week-store.ts";
import { BacklogAges, PmCard } from "./HomeBacklog.tsx";
import {
  ChooseHome,
  HomeFilterBar,
  LayoutMenu,
  NoHome,
  PublishedHome,
  Shortcuts,
} from "./HomeBar.tsx";
import { HomeDefaultsPanel } from "./HomeDefaultsPanel.tsx";
import {
  AdminSummary,
  PlannerSections,
  ShortageSections,
  SiteSections,
} from "./HomeDuties.tsx";
import { HomeInsight, HomeWarnings } from "./HomeInsight.tsx";
import {
  HomeCard,
  type HomeContext,
  HomeDutyGroups,
  Quiet,
  SlotBody,
  WidgetFailed,
} from "./HomeParts.tsx";
import { PinBoard } from "./HomePins.tsx";
import { RequestsHome } from "./HomeRequests.tsx";
import { HomeWidgetPanel } from "./HomeWidgetPanel.tsx";
import {
  CrewSections,
  GuestWork,
  type HomeWorks,
  recordsOf,
  ShiftSections,
  SiteWork,
} from "./HomeWork.tsx";
import { HomeAccessContext, useLostAccess } from "./home-access.ts";
import { defaultSourceOf } from "./home-default-author.ts";
import type { HomeEditorProblem } from "./home-editor.ts";
import {
  closesInsight,
  homeInsightOffer,
  homeInsightShown,
  type KeepInsightChoice,
  type SettledInsight,
  settledInsight,
  settleHomeInsight,
} from "./home-insight.ts";
import {
  filledButton,
  type HomeDuty,
  type HomeSectionId,
  homeButtons,
  homeDuties,
  homeSections,
  ownJobOf,
  type PinReport,
} from "./home-model.ts";
import {
  type HomeWidgetAsk,
  interruptedWidget,
  newHomeWidget,
} from "./home-widget-author.ts";
import { siteVisitKey } from "./site-visit.ts";
import {
  type HomeVisit,
  useHomeAccess,
  useHomeEditor,
  useHomeFilters,
  useHomeLayouts,
  useHomeMonitor,
  useMinute,
  useOpenInsight,
  useStore,
} from "./useHome.ts";
import "./home.css";

/** What Home needs from the shell. An opener left out hides its link. */
export interface HomePageProps {
  session: Session;
  personId: string;
  online: boolean;
  /** The site's work orders, read while Home is open. Null where the person has none. */
  works: HomeWorks | null;
  workOrdersApi: Pick<WorkOrdersApi, "timeCategories" | "holdReasons">;
  requestsApi: RequestsApi;
  marks: RequestReadMarks;
  /** Kept by the shell for one person at one site, so coming back finds the same Home. */
  visit: HomeVisit;
  destinations: HomeDestinations;
  /** The first Admin's setup list. Empty for everyone else. */
  firstWeek: FirstWeekHome;
  /** Reads the person's roles again. True once the server has confirmed them. */
  confirmAccess: () => Promise<boolean>;
  onOpenOrder?: ((id: string) => void) | undefined;
  onReports?: (() => void) | undefined;
  /** Opens the report builder on a copy of a standalone widget. */
  onStartReport?: ((report: NewReport) => void) | undefined;
  /** Opens Backlog with the filters behind the Home card, and the dates and view of its change. */
  onBacklogReport?:
    | ((from: MonitorContext | Pick<MonitorContext, "filters">) => void)
    | undefined;
  onPmReport?: (() => void) | undefined;
  /** Opens the report behind a pin, with the filters the pin shows. */
  onPinReport?: ((report: PinReport) => void) | undefined;
  onApproval?: ((approval: SiteApproval) => void) | undefined;
  onPickList?: ((workOrderId: string) => void) | undefined;
  onReceipt?: ((orderId: string, allocated: boolean) => void) | undefined;
  onDay?: ((day: string) => void) | undefined;
  onAsk?: ((from: MonitorContext | null) => void) | undefined;
  /** Opens Ask Hum on the jobs behind one pin. */
  onAskPin?: ((asked: AskedChart) => void) | undefined;
}

function useJobWords(
  api: HomePageProps["workOrdersApi"],
  siteId: string,
  wanted: boolean,
  now: Date,
) {
  const [categories, setCategories] = useState<readonly TimeCategory[] | null>(
    null,
  );
  const [reasons, setReasons] = useState<readonly HoldReason[] | null>(null);
  const missing = wanted && (!categories?.length || reasons === null);
  const attempt = missing ? now : null;
  const opened = useRef(false);
  useEffect(() => {
    if (!attempt) return;
    const from = opened.current ? createWorkOrdersApi(automaticFetch) : api;
    opened.current = true;
    let live = true;
    void from.timeCategories(siteId).then((res) => {
      // A read that failed says there are none, until the next minute's.
      if (live) setCategories((was) => (res.ok ? res.value : (was ?? [])));
    });
    void from.holdReasons(siteId).then((res) => {
      if (live && res.ok) setReasons(res.value.reasons);
    });
    return () => {
      live = false;
    };
  }, [api, siteId, attempt]);
  return { categories, reasons: reasons ?? [] };
}

/** Full-screen presentation for a shared display that someone is watching. */
function usePresent(target: RefObject<HTMLElement | null>) {
  const [presenting, setPresenting] = useState(false);
  useEffect(() => {
    const changed = () =>
      setPresenting(document.fullscreenElement === target.current);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, [target]);
  const toggle = () => {
    const done = presenting
      ? document.exitFullscreen()
      : target.current?.requestFullscreen();
    void done?.catch(() => setPresenting(false));
  };
  return { presenting, toggle };
}

function problemText(problem: HomeEditorProblem): string {
  switch (problem) {
    case "load":
      return t("web.home.problem.load");
    case "draft":
      return t("web.home.problem.draft");
    case "save":
      return t("web.home.problem.save");
    case "discard":
      return t("web.home.problem.discard");
    case "changed":
      return t("web.home.problem.changed");
  }
}

function PageHead({
  session,
  now,
  children,
}: {
  session: Session;
  now: Date;
  children?: ReactNode;
}) {
  const site = currentSite(session);
  return (
    <header className="home-head">
      <div>
        <h1 className="hum-type-title-page" tabIndex={-1}>
          {t("web.home.title")}
        </h1>
        <p>
          {t("web.home.where", {
            site: site.name,
            day: dayWithYear(siteToday(now, site.time_zone)),
          })}
        </p>
      </div>
      {children}
    </header>
  );
}

/** Home for the person signed in, at the current site. Key it with `siteVisitKey`, so a role change keeps none of its answers. */
export function HomePage(props: HomePageProps) {
  const { session, personId, online, works, visit, onOpenOrder } = props;
  const now = useMinute();
  const { access, refused } = useHomeAccess(props.confirmAccess, now);
  const site = currentSite(session);
  const sections = homeSections(session);
  const context: HomeContext = {
    siteId: site.id,
    timeZone: site.time_zone,
    online,
    now,
    openOrder:
      onOpenOrder && (session.guest || mayHere(session, "readSiteRecords"))
        ? onOpenOrder
        : undefined,
  };
  const [first] = sections;
  if (first && first !== "guest" && first !== "requests")
    return (
      <HomeAccessContext.Provider value={access}>
        <Workspace
          {...props}
          context={context}
          sections={sections}
          refused={refused}
        />
      </HomeAccessContext.Provider>
    );
  return (
    <main className="shell-sheet is-washed home-sheet">
      <div className="home-body">
        <PageHead session={session} now={now} />
        <div className="home-grid">
          {first === "guest" ? (
            <GuestWork
              personId={personId}
              works={works}
              visit={visit}
              context={context}
            />
          ) : first === "requests" ? (
            <RequestsHome
              api={props.requestsApi}
              marks={props.marks}
              visit={visit}
              filled="report"
              context={context}
            />
          ) : (
            <NoHome />
          )}
        </div>
      </div>
    </main>
  );
}

function Workspace({
  session,
  personId,
  online,
  works,
  workOrdersApi,
  requestsApi,
  marks,
  visit,
  destinations,
  firstWeek,
  onOpenOrder,
  onReports,
  onStartReport,
  onBacklogReport,
  onPmReport,
  onPinReport,
  onApproval,
  onPickList,
  onReceipt,
  onDay,
  onAsk,
  onAskPin,
  context,
  sections,
  refused,
}: HomePageProps & {
  context: HomeContext;
  sections: readonly HomeSectionId[];
  /** A card was refused and the person's roles aren't confirmed since. */
  refused: boolean;
}) {
  const { siteId, now } = context;
  const has = (id: HomeSectionId) => sections.includes(id);
  const quiet = useRef(false);
  const monitor = useHomeMonitor(siteId, visit, quiet);
  const state = useStore(monitor, () => monitor?.current() ?? null);
  const layouts = useHomeLayouts(siteId, visit);
  const { opened, shown } = layouts;
  const layoutId = shown?.kind === "own" ? shown.view.layout_id : null;
  const editor = useHomeEditor(siteId, layoutId);
  const edit = useStore(editor, () => editor?.current() ?? null);
  const filters = useHomeFilters(siteId, (next) => monitor?.setFilters(next));
  const words = useJobWords(workOrdersApi, siteId, has("my_shift"), now);
  const [chosenJob, setChosenJob] = useState(visit.job);
  const [asking, setAsking] = useState<{ layout: string | null } | null>(null);
  const resuming = asking !== null && asking.layout === layoutId;
  const [said, setSaid] = useState("");
  const [settled, setSettled] = useState<SettledInsight | null>(null);
  const offer = state && homeInsightOffer(state, settled);
  const insightJobs = useOpenInsight(siteId, visit);
  const { show: showInsightJobs } = insightJobs;
  const accessLost = Boolean(state?.lost || (edit?.lost && layoutId === null));
  useLostAccess(accessLost);
  const insight = homeInsightShown({
    offered: offer?.change ?? null,
    open: insightJobs.open,
    slot: insightJobs.slot,
    confirmed: Boolean(state?.widgets.backlog.value),
    lost: accessLost,
  });
  const keepInsightChoice = useCallback<KeepInsightChoice>(
    (choice, current) =>
      setSettled((was) => settledInsight(was, choice, current)),
    [],
  );
  const settleInsight = useCallback<KeepInsightChoice>(
    (choice, current) => {
      keepInsightChoice(choice, current);
      if (closesInsight(choice, visit.insight)) showInsightJobs(null);
    },
    [keepInsightChoice, showInsightJobs, visit],
  );
  const withdrawn = insight.kind === "withdrawn" ? insight.why : null;
  const openAsOf = insightJobs.open?.dates.to ?? null;
  useEffect(() => {
    if (accessLost) {
      if (openAsOf !== null) showInsightJobs(null);
      return;
    }
    if (!monitor || !withdrawn || openAsOf === null) return;
    void settleHomeInsight({
      monitor,
      write: async () => ({ ok: true }),
      choice:
        withdrawn === "dismissed"
          ? { kind: withdrawn, as_of: openAsOf }
          : { kind: withdrawn },
      keep: settleInsight,
    });
  }, [
    accessLost,
    monitor,
    withdrawn,
    openAsOf,
    settleInsight,
    showInsightJobs,
  ]);
  const visitKey = siteVisitKey(session, personId);
  const { store: weekStore } = firstWeek;
  const week = useStore(weekStore, weekStore.current);
  // Read again as Home opens, and on each of its minutes.
  const openedAt = useRef<Date | null>(null);
  useEffect(() => {
    if (!online) return;
    if (openedAt.current === null) weekStore.refresh();
    else if (openedAt.current !== now) weekStore.tick();
    openedAt.current = now;
  }, [weekStore, online, now]);
  const [widgetAsk, setWidgetAsk] = useState<HomeWidgetAsk | null>(() =>
    interruptedWidget(visit, visitKey),
  );
  useEffect(() => {
    if (visit.widget?.access === visitKey) visit.widget = null;
  }, [visit, visitKey]);
  const closeWidget = () => {
    visit.widget = null;
    setWidgetAsk(null);
  };
  const addWidgetButton = useRef<HTMLButtonElement>(null);

  const sheet = useRef<HTMLElement>(null);
  const { presenting, toggle: present } = usePresent(sheet);
  const customizeButton = useRef<HTMLButtonElement>(null);
  const resumeButton = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const editing = edit?.editing ?? null;
  const isEditing = editing !== null;
  const mayPublish = mayHere(session, "editSites");
  const [publishing, setPublishing] = useState(false);
  quiet.current = isEditing || widgetAsk !== null || publishing;
  const wasEditing = useRef(false);
  const wasResuming = useRef(false);
  useEffect(() => {
    const isFocusLost = document.activeElement === document.body;
    if (isEditing) saveButton.current?.focus();
    else if (resuming) resumeButton.current?.focus();
    else if (wasEditing.current || (wasResuming.current && isFocusLost))
      customizeButton.current?.focus();
    wasEditing.current = isEditing;
    wasResuming.current = resuming;
  }, [isEditing, resuming]);

  const ready =
    shown !== null && state !== null && state.widgets.pins.value !== null;
  const jobsLoading =
    insight.kind === "open" &&
    !insight.jobs.value &&
    !insight.jobs.failure &&
    !insight.jobs.expired;
  const restored = useRef(false);
  useEffect(() => {
    if (!ready || jobsLoading || restored.current) return;
    restored.current = true;
    if (sheet.current) sheet.current.scrollTop = visit.offset;
  }, [ready, jobsLoading, visit]);
  const offset = useCallback(() => sheet.current?.scrollTop ?? 0, []);

  const homeState = () => ({
    filters: state?.filters ?? openingBacklogView.filters,
    follows: monitorWidgets.filter((id) => state?.following[id].follows),
    position: { section: "assigned_work" as const, offset: offset() },
  });
  const access = {
    person_id: personId,
    session,
    destinations,
    openJob: onOpenOrder,
  };
  const latest = useRef(access);
  latest.current = access;
  const [shortcuts] = useState(() =>
    createHomeShortcuts({ read: () => latest.current }),
  );

  // A named layout the person removed elsewhere also reads as lost; the site isn't.
  const layoutGone = edit?.lost === true && layoutId !== null;
  if (accessLost)
    return (
      <main ref={sheet} className="shell-sheet is-washed home-sheet">
        <div className="home-body">
          <PageHead session={session} now={now} />
          <Quiet>{t("web.home.lost")}</Quiet>
        </div>
      </main>
    );

  const pins = state?.pins ?? [];
  const answer = state?.widgets.backlog.value?.data ?? null;
  const backlog = answer?.after ?? null;
  const change = state?.view.evidence ?? null;
  const ai = answer?.insight.ai === true;
  // Full screen shows this page alone, so the panel would open out of sight.
  const askHere = ai && !presenting ? onAsk : undefined;
  const position = () => ({ section: "backlog" as const, offset: offset() });

  const crewView =
    state && crewHomeView({ session, monitor: state, surface: "web", now });
  const shift: HomeJobsInput | null =
    works && has("my_shift")
      ? {
          session,
          personId,
          works,
          chosen: chosenJob,
          holdReasons: words.reasons,
          now,
        }
      : null;
  const jobs: HomeJobs = shift ? homeJobsOf(shift) : { state: "hidden" };
  const job = crewView?.state === "ready" ? ownJobOf(crewView.groups) : null;

  const customize = async () => {
    if (!editor) return;
    await editor.load();
    const { layout } = editor.current();
    if (!layout) return;
    if (layout.has_draft) setAsking({ layout: layout.layout_id });
    else editor.start(monitor?.current().pins ?? []);
  };
  const finish = async (work: () => Promise<boolean>, done: string) => {
    if (await work()) {
      setAsking(null);
      setSaid(done);
    }
  };
  const rereadWidget = async ({ id, revision }: HomeWidgetAsk["start"]) => {
    await monitor?.retry("pins");
    if (revision > 0) await monitor?.retryPin(id);
  };
  const publishSource = () =>
    shown?.kind === "own" &&
    edit?.layout &&
    edit.layout.layout_id === layoutId &&
    state?.widgets.pins.value
      ? defaultSourceOf(
          opened?.names.layouts.find(({ id }) => id === layoutId)?.name ?? "",
          pins,
          edit.layout,
        )
      : null;
  const shownRevision =
    shown?.kind === "default"
      ? opened?.start.defaults.find(({ id }) => id === shown.id)?.revision
      : undefined;
  const summary = has("admin") && state ? homeSummary(session, state) : null;
  const filled = filledButton(
    homeButtons({
      session,
      sections,
      // Until there is a monitor, a skeleton stands in for every card.
      jobs: state ? jobs : { state: "loading" },
      categories: words.categories,
      crew: crewView ?? { state: "loading" },
      opens: context.openOrder !== undefined,
      firstWeekStep: firstWeekStepShown(week, siteId),
    }),
    isEditing,
  );
  const besidePm = has("crew") && has("pm");
  const pmCard = has("pm")
    ? (rows?: number) => (
        <PmCard rows={rows} context={context} onReport={onPmReport} />
      )
    : null;
  const dutyCards = (duty: HomeDuty, from: Monitor, read: MonitorState) => {
    switch (duty.id) {
      case "my_shift":
        return (
          <ShiftSections
            works={works}
            input={shift}
            jobs={jobs}
            categories={words.categories ?? []}
            onChoose={(id) => {
              visit.job = id;
              setChosenJob(id);
            }}
            filled={filled}
            context={context}
          />
        );
      case "crew":
        return (
          <CrewSections
            show={duty.show}
            session={session}
            monitor={from}
            state={read}
            works={works}
            beside={pmCard}
            filled={filled}
            context={context}
          />
        );
      case "site":
        return (
          <>
            <SiteSections
              session={session}
              personId={personId}
              visit={visit}
              context={context}
              onApproval={onApproval}
            />
            {has("site_work") ? (
              <SiteWork
                monitor={from}
                state={read}
                visit={visit}
                context={context}
              />
            ) : null}
          </>
        );
      case "planner":
        return (
          <PlannerSections
            session={session}
            personId={personId}
            visit={visit}
            context={context}
            onDay={onDay}
          />
        );
      case "shortages":
        return (
          <ShortageSections
            session={session}
            personId={personId}
            visit={visit}
            offset={offset}
            context={context}
            onPickList={onPickList}
            onReceipt={onReceipt}
          />
        );
      case "admin":
        return summary ? <AdminSummary summary={summary} /> : null;
    }
  };

  const presentButton = (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      onClick={present}
    >
      <Icon id={presenting ? "shrink" : "expand"} size={14} />
      {presenting ? t("web.home.present.stop") : t("web.home.present.start")}
    </button>
  );
  return (
    <main
      ref={sheet}
      className="shell-sheet is-washed home-sheet"
      data-present={presenting || undefined}
      onScroll={(event) => {
        if (ready) visit.offset = event.currentTarget.scrollTop;
      }}
    >
      <p className="sr-only" role="status">
        {said}
      </p>
      {isEditing && editor ? (
        <div className="home-edit-bar">
          <p>{t("web.home.edit.hint")}</p>
          <div className="home-actions">
            {presenting ? presentButton : null}
            <button
              type="button"
              className="home-link"
              disabled={edit?.busy}
              onClick={() => {
                editor.reset();
                setSaid(t("web.home.edit.wasReset"));
              }}
            >
              {t("web.home.edit.reset")}
            </button>
            <button
              type="button"
              className="home-link"
              disabled={edit?.busy}
              onClick={() => {
                editor.leave();
                setSaid(t("web.home.edit.left"));
              }}
            >
              {t("web.home.edit.leave")}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={edit?.busy}
              onClick={() =>
                void finish(editor.discard, t("web.home.edit.wasDiscarded"))
              }
            >
              {t("web.home.edit.discard")}
            </button>
            <button
              ref={saveButton}
              type="button"
              className="hum-btn"
              aria-disabled={
                edit?.busy || edit?.problem === "changed" || undefined
              }
              aria-busy={edit?.busy || undefined}
              onClick={() =>
                void finish(editor.save, t("web.home.edit.wasSaved"))
              }
            >
              {t("web.home.edit.save")}
            </button>
          </div>
        </div>
      ) : null}
      <div className="home-body">
        <PageHead session={session} now={now}>
          {isEditing ? null : (
            <div className="home-actions">
              <LayoutMenu
                layouts={layouts}
                online={online}
                onSay={setSaid}
                onPublish={
                  mayPublish && !presenting
                    ? () => setPublishing(true)
                    : undefined
                }
              />
              {document.fullscreenEnabled ? presentButton : null}
              {shown?.kind === "own" && !presenting ? (
                <button
                  ref={addWidgetButton}
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={!online || !ready}
                  onClick={() =>
                    setWidgetAsk({
                      start: newHomeWidget(crypto.randomUUID()),
                      filters: filters.known ? filters.filters : null,
                    })
                  }
                >
                  <Icon id="plus" size={14} />
                  {t("web.home.widget.add")}
                </button>
              ) : null}
              {shown?.kind === "default" ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() =>
                    layouts.show({ kind: "own", view: openHomeLayout(null) })
                  }
                >
                  {t("web.home.layouts.openOwn")}
                </button>
              ) : (
                <button
                  ref={customizeButton}
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={
                    !online ||
                    !ready ||
                    shown?.kind !== "own" ||
                    edit?.busy ||
                    resuming
                  }
                  onClick={() => void customize()}
                >
                  <Icon id="gear" size={14} />
                  {t("web.home.edit.customize")}
                </button>
              )}
            </div>
          )}
        </PageHead>

        <HomeWarnings backlog={backlog} />
        <div className="home-first-week" inert={isEditing}>
          <FirstWeekPanel
            home={{ ...firstWeek, onAsk: askHere && firstWeek.onAsk }}
            state={week}
            filled={filled}
            visit={visit}
            context={context}
          />
        </div>
        {edit?.problem && shown?.kind === "own" ? (
          <div className="home-problem" role="alert">
            <p>{problemText(edit.problem)}</p>
            {edit.problem === "load" || edit.problem === "changed" ? (
              <TryAgain
                label={
                  edit.problem === "changed"
                    ? t("web.home.problem.reload")
                    : undefined
                }
                busy={edit.busy}
                onClick={() => void editor?.load()}
              />
            ) : null}
          </div>
        ) : null}
        {resuming && editor && !isEditing ? (
          <section
            className="home-resume"
            aria-label={t("web.home.resume.title")}
          >
            <p>{t("web.home.resume.body")}</p>
            <div className="home-actions">
              <button
                ref={resumeButton}
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={edit?.busy}
                onClick={() =>
                  void editor
                    .resume(monitor?.current().pins ?? [])
                    .then(() => setAsking(null))
                }
              >
                {t("web.home.resume.resume")}
              </button>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={edit?.busy}
                onClick={() =>
                  void finish(editor.discard, t("web.home.edit.wasDiscarded"))
                }
              >
                {t("web.home.edit.discard")}
              </button>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => setAsking(null)}
              >
                {t("web.home.resume.later")}
              </button>
            </div>
          </section>
        ) : null}

        <div className="home-grid" inert={isEditing}>
          {monitor && state ? (
            <>
              <HomeDutyGroups
                insight={
                  insight.kind === "open" || insight.kind === "closed" ? (
                    <HomeInsight
                      insight={insight}
                      monitor={monitor}
                      offset={offset}
                      context={context}
                      onJobs={showInsightJobs}
                      onRefresh={insightJobs.refresh}
                      onSettled={settleInsight}
                      onReport={onBacklogReport}
                      onAsk={askHere}
                    />
                  ) : null
                }
              >
                {homeDuties(sections, job).map((duty) => (
                  <Fragment
                    key={duty.id === "crew" ? `crew:${duty.show[0]}` : duty.id}
                  >
                    {dutyCards(duty, monitor, state)}
                  </Fragment>
                ))}
              </HomeDutyGroups>
              {besidePm ? null : pmCard?.()}
              {has("backlog") ? (
                <HomeCard
                  title={t("web.home.backlog.title")}
                  span={has("pm") && !besidePm ? "wide" : "full"}
                >
                  <SlotBody
                    slot={state.widgets.backlog}
                    name={t("web.home.backlog.title")}
                    context={context}
                    onRefresh={() => void monitor.retry("backlog")}
                  >
                    {({ after }) => (
                      <BacklogAges
                        backlog={after}
                        change={change}
                        records={recordsOf(works)}
                        context={context}
                        onReport={
                          onBacklogReport &&
                          (() =>
                            onBacklogReport(
                              change
                                ? monitorContext(change, "jobs", position())
                                : { filters: openingBacklogView.filters },
                            ))
                        }
                        onAsk={
                          askHere
                            ? () =>
                                askHere(
                                  change &&
                                    monitorContext(change, "ask", position()),
                                )
                            : undefined
                        }
                      />
                    )}
                  </SlotBody>
                </HomeCard>
              ) : null}
            </>
          ) : (
            <SkeletonLines
              label={t("web.home.loading", { name: t("web.home.title") })}
            />
          )}
          {has("requests") ? (
            <RequestsHome
              api={requestsApi}
              marks={marks}
              visit={visit}
              filled={filled}
              context={context}
            />
          ) : null}
        </div>

        {isEditing ? null : (
          <>
            <Shortcuts
              list={refused ? [] : shortcuts.list()}
              onOpen={(id) => shortcuts.open(id, homeState())}
            />
            <HomeFilterBar
              filters={filters.filters}
              failed={filters.failed}
              backlog={backlog}
              online={online}
              onChange={(next) => void filters.save(next)}
            />
            {offer?.hidden && monitor ? (
              <button
                type="button"
                className="home-link"
                disabled={!online}
                onClick={() =>
                  void settleHomeInsight({
                    monitor,
                    write: () => createBacklogApi().setInsights(siteId, false),
                    choice: { kind: "shown" },
                    keep: keepInsightChoice,
                  })
                }
              >
                {t("web.home.insight.show")}
              </button>
            ) : null}
          </>
        )}

        {layouts.failed && !opened ? (
          <WidgetFailed
            online={online}
            busy={false}
            onRetry={() => void layouts.load()}
          />
        ) : null}
        {layoutGone ? (
          <div className="home-failed" role="status">
            <p>{t("web.home.layouts.gone")}</p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => {
                visit.view = null;
                void layouts.load();
              }}
            >
              {t("web.home.layouts.openOwn")}
            </button>
          </div>
        ) : null}
        {shown?.kind === "choose" && opened?.start.start.kind === "choose" ? (
          <ChooseHome
            options={opened.start.start.options}
            layouts={layouts}
            backlog={backlog}
            context={context}
          />
        ) : null}
        {shown?.kind === "default" ? (
          <PublishedHome
            key={`${shown.id}:${shownRevision}`}
            id={shown.id}
            backlog={backlog}
            context={context}
          />
        ) : null}
        {shown?.kind === "own" && editor && edit?.layout && monitor && state ? (
          state.widgets.pins.value ? (
            <PinBoard
              editor={editor}
              layout={edit.layout}
              editing={editing}
              view={shown.view}
              onView={(view) => layouts.show({ kind: "own", view })}
              monitor={monitor}
              pins={pins}
              context={context}
              onReports={onReports}
              onOpenReport={onPinReport}
              onEditWidget={
                presenting
                  ? undefined
                  : ({ id, revision, chart, home }, homeFilters) =>
                      setWidgetAsk({
                        start: { id, revision, chart, home },
                        filters: homeFilters,
                      })
              }
              onStartReport={presenting ? undefined : onStartReport}
              onAsk={ai && !presenting ? onAskPin : undefined}
            />
          ) : state.widgets.pins.failure || state.widgets.pins.expired ? (
            <WidgetFailed
              online={online}
              busy={state.widgets.pins.refreshing}
              expired={state.widgets.pins.expired}
              onRetry={() => void monitor.retry("pins")}
            />
          ) : null
        ) : null}
      </div>
      {publishing && mayPublish ? (
        <HomeDefaultsPanel
          siteId={siteId}
          source={publishSource()}
          online={online}
          onChanged={(withdrawn) => void layouts.publishedChanged(withdrawn)}
          onClose={() => setPublishing(false)}
        />
      ) : null}
      {widgetAsk ? (
        <HomeWidgetPanel
          key={widgetAsk.start.id}
          siteId={siteId}
          timeZone={context.timeZone}
          ask={widgetAsk}
          access={visitKey}
          visit={visit}
          onClose={(stale) => {
            closeWidget();
            if (stale) void rereadWidget(widgetAsk.start);
          }}
          onSaved={({ chart: { title: name } }) => {
            const { start } = widgetAsk;
            const isNew = start.revision === 0;
            closeWidget();
            setSaid(
              isNew
                ? t("web.home.widget.added", { name })
                : t("web.home.widget.saved", { name }),
            );
            // A new widget lands on the first tab until the person moves it.
            if (isNew && shown?.kind === "own")
              layouts.show({
                kind: "own",
                view: { ...shown.view, tab_id: null },
              });
            void rereadWidget(start);
          }}
          onRemoved={(name) => {
            closeWidget();
            setSaid(t("web.home.widget.removed", { name }));
            void monitor?.retry("pins");
            // The card that opened the panel is going, and focus with it.
            requestAnimationFrame(() => addWidgetButton.current?.focus());
          }}
        />
      ) : null}
    </main>
  );
}
