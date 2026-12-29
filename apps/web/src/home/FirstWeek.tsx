import { t } from "@hum/i18n/web";
import {
  type FirstWeek,
  type FirstWeekStep,
  type FirstWeekStepState,
  type FirstWeekSuggestion,
  firstWeekProgress,
  firstWeekSteps,
  siteClock,
} from "@hum/session";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import { automaticFetch } from "../api-call.ts";
import { createFirstWeekApi } from "../first-week-api.ts";
import { pageHeading } from "../focus-return.ts";
import { AiMark } from "../pms/pm-drafts/AiMark.tsx";
import { entryKey } from "../shell/activity-history.ts";
import { Icon } from "../shell/Icon.tsx";
import { TryAgain } from "../shell/States.tsx";
import {
  changeText,
  countText,
  type FirstWeekPlace,
  factText,
  newlyDone,
  panelEnd,
  type StepState,
  stepAction,
  stepLabel,
  stepPlace,
  stepTitle,
} from "./first-week-model.ts";
import { restoreLabelRow } from "./first-week-return.ts";
import {
  type FirstWeekState,
  type FirstWeekStore,
  firstWeekPanel,
} from "./first-week-store.ts";
import {
  createFirstWeekWriting,
  suggestionLines,
  suggestionSubject,
} from "./first-week-suggestion.ts";
import type { HomeContext } from "./HomeParts.tsx";
import { buttonClass } from "./HomeRow.tsx";
import type { FilledButton } from "./home-model.ts";
import type { HomeVisit } from "./useHome.ts";
import "./first-week.css";

type SuggestionSource = FirstWeekSuggestion["sources"][number];

/** What the panel needs from the shell. */
export interface FirstWeekHome {
  store: FirstWeekStore;
  onGo: (place: FirstWeekPlace) => void;
  /** Opens a record the AI suggestion counted. */
  onOpenSource: (source: SuggestionSource) => void;
  /** Opens Ask Hum about the list. Left out where the person can't ask. */
  onAsk?: (() => void) | undefined;
  onHidden: () => void;
  onNotSaved: () => void;
}

/** Focus for whoever just hid the list: the panel that is first now. */
function focusNextPanel() {
  const heading =
    document.querySelector<HTMLElement>(".home-grid h2") ?? pageHeading();
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus();
}

/** The mark, which says nothing the row's words don't. */
function Mark({ state, next }: { state: StepState; next: boolean }) {
  return (
    <span className="fw-mark" data-state={next ? "next" : state}>
      {state === "done" ? <Icon id="check" size={14} stroke={2.5} /> : null}
      {state === "unknown" ? <Icon id="warning" size={20} /> : null}
    </span>
  );
}

/** The AI's pick in Hum's words, with links to what it counted. */
function Suggestion({
  suggestion,
  context,
  onOpen,
}: {
  suggestion: FirstWeekSuggestion;
  context: HomeContext;
  onOpen: (source: SuggestionSource) => void;
}) {
  const { text, more, written } = suggestionLines(suggestion, context);
  return (
    <div className="fw-suggestion">
      <p>
        <AiMark>{t("web.firstWeek.suggestion.chip")}</AiMark> {text}
      </p>
      <p className="fw-from">
        <span>{t("web.firstWeek.suggestion.from")}</span>
        {suggestion.sources.map((source) => (
          <button
            key={source.id}
            type="button"
            className="home-link"
            onClick={() => onOpen(source)}
          >
            {source.code}
          </button>
        ))}
        {more ? <span>{more}</span> : null}
        <span>{written}</span>
      </p>
    </div>
  );
}

function Step({
  step,
  next,
  suggestion,
  filled,
  busy,
  context,
  onGo,
  onOpenSource,
  onSkip,
  onRetry,
}: {
  step: FirstWeekStepState;
  next: boolean;
  suggestion: FirstWeekSuggestion | "waiting" | null;
  filled: boolean;
  busy: boolean;
  context: HomeContext;
  onGo: (place: FirstWeekPlace, step: FirstWeekStep) => void;
  onOpenSource: (source: SuggestionSource, step: FirstWeekStep) => void;
  onSkip: (step: FirstWeekStep, skipped: boolean) => void;
  onRetry: () => void;
}) {
  const fact = useId();
  const { online } = context;
  const title = stepTitle(step.step);
  const skipped = step.known && !step.done && step.skipped;
  const state = !step.known
    ? "unknown"
    : step.done
      ? "done"
      : skipped
        ? "skipped"
        : "to_do";
  const action = next && step.known ? stepAction(step) : null;
  return (
    <li className="fw-step" data-next={next || undefined}>
      <Mark state={state} next={next} />
      <div className="fw-words">
        <button
          type="button"
          className="fw-open"
          data-first-week-step={step.step}
          aria-label={stepLabel(step.step, state, next)}
          aria-describedby={fact}
          onClick={() => onGo(stepPlace[step.step], step.step)}
        >
          {title}
        </button>
        <p id={fact}>
          {step.known
            ? factText(step, context)
            : t("web.firstWeek.countFailed")}
        </p>
      </div>
      {step.known ? null : (
        <div className="fw-side">
          <TryAgain disabled={!online} busy={busy} onClick={onRetry} />
        </div>
      )}
      {step.known && !step.done ? (
        <div className="fw-side">
          <button
            type="button"
            className="home-link fw-skip"
            disabled={!online}
            aria-label={
              skipped
                ? t("web.firstWeek.putBackStep", { title })
                : t("web.firstWeek.skipStep", { title })
            }
            onClick={() => onSkip(step.step, !skipped)}
          >
            {skipped ? t("web.firstWeek.putBack") : t("web.firstWeek.skip")}
          </button>
        </div>
      ) : null}
      <span className="fw-chevron">
        <Icon id="chevron-right" size={16} />
      </span>
      {suggestion === "waiting" ? (
        <div className="fw-suggestion" aria-hidden="true">
          <span className="hum-skeleton" />
          <span className="hum-skeleton" />
        </div>
      ) : suggestion ? (
        <Suggestion
          suggestion={suggestion}
          context={context}
          onOpen={(source) => onOpenSource(source, step.step)}
        />
      ) : null}
      {action ? (
        <div className="fw-actions">
          <div>
            <button
              type="button"
              className={buttonClass(filled)}
              disabled={!online}
              onClick={() => onGo(action.go, step.step)}
            >
              {action.label}
            </button>
            {step.step === "data" ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online}
                onClick={() => onGo("new_asset", step.step)}
              >
                {t("web.firstWeek.data.addAsset")}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** Says what changed while the list is open, once. */
function useSaid(list: FirstWeek | null) {
  const [said, setSaid] = useState("");
  const was = useRef(list);
  useEffect(() => {
    const before = was.current;
    was.current = list;
    if (!before || !list || before === list) return;
    const done = newlyDone(before, list);
    if (done.length > 0) setSaid(changeText("done", done, list));
  }, [list]);
  return { said, say: setSaid };
}

/** Back from a step: the same row, where nothing else has taken focus. */
function useReturn(
  panel: RefObject<HTMLElement | null>,
  visit: HomeVisit,
  ready: boolean,
) {
  // Back can unmount the label studio in this same commit. Give the row
  // first claim before the dialog's passive cleanup falls back to Home's h1.
  useLayoutEffect(() => {
    if (visit.firstWeek?.step !== "labels") return;
    const { entry } = visit.firstWeek;
    visit.firstWeek = null;
    const row = panel.current?.querySelector<HTMLElement>(
      '[data-first-week-step="labels"]',
    );
    restoreLabelRow(entry, entryKey(), row ?? null, document);
  }, [panel, visit]);

  useEffect(() => {
    if (!ready || visit.firstWeek === null) return;
    const { step } = visit.firstWeek;
    const row = panel.current?.querySelector<HTMLElement>(
      `[data-first-week-step="${step}"]`,
    );
    const frame = requestAnimationFrame(() => {
      visit.firstWeek = null;
      row?.scrollIntoView({ block: "nearest" });
      const active = document.activeElement;
      if (!active || active === document.body)
        row?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [panel, ready, visit]);
}

/** The next step's suggestion while the panel is open. */
function useSuggestion(
  state: FirstWeekState,
  context: HomeContext,
  store: FirstWeekStore,
) {
  const { siteId, online } = context;
  const writing = useMemo(
    () =>
      createFirstWeekWriting(
        createFirstWeekApi(),
        createFirstWeekApi(automaticFetch),
        store.recheckOwnership,
      ),
    [store],
  );
  const subject = useMemo(
    () => suggestionSubject(state, { siteId, online }),
    [state, siteId, online],
  );
  useLayoutEffect(
    () => writing.follow(subject, state),
    [writing, subject, state],
  );
  useLayoutEffect(() => writing.stop, [writing]);
  return useSyncExternalStore(
    writing.subscribe,
    writing.current,
    writing.current,
  );
}

/** Tells Hum the six ticks were seen once they are really on the screen. */
function useFinishedShown(
  end: RefObject<HTMLElement | null>,
  finished: boolean,
  online: boolean,
  onShown: () => void,
) {
  const latest = useRef(onShown);
  latest.current = onShown;
  useEffect(() => {
    const target = end.current;
    if (!finished || !online || !target) return;
    let onScreen = false;
    const check = () => {
      if (onScreen && document.visibilityState === "visible") latest.current();
    };
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry?.isIntersecting === true;
      check();
    });
    observer.observe(target);
    document.addEventListener("visibilitychange", check);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", check);
    };
  }, [end, finished, online]);
}

function Panel({
  controls,
  count,
  asOf,
  heading,
  panel,
  children,
}: {
  controls?: ReactNode;
  count?: string | null;
  asOf?: string | null;
  heading?: RefObject<HTMLHeadingElement | null>;
  panel?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section ref={panel} className="fw-panel" aria-labelledby={id}>
      <header className="fw-head">
        <h2 id={id} ref={heading} tabIndex={-1}>
          {t("web.firstWeek.title")}
        </h2>
        {count || asOf ? (
          <p>
            {count ? <span>{count}</span> : null}
            {asOf ? (
              <span>{t("web.firstWeek.asOf", { time: asOf })}</span>
            ) : null}
          </p>
        ) : null}
        {controls ? <div className="fw-controls">{controls}</div> : null}
      </header>
      {children}
    </section>
  );
}

/** The first Admin's list, the first panel on Home (DESIGN.md › Your first week). */
export function FirstWeekPanel({
  home,
  state,
  filled,
  visit,
  context,
}: {
  home: FirstWeekHome;
  state: FirstWeekState;
  /** The page's one filled button. */
  filled: FilledButton | null;
  visit: HomeVisit;
  context: HomeContext;
}) {
  const { store, onGo, onOpenSource, onAsk, onHidden, onNotSaved } = home;
  const { list, counted, asked } = state;
  const { online, now, siteId, timeZone } = context;
  const shows = firstWeekPanel(state, siteId);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const end = useRef<HTMLParagraphElement>(null);
  const listed = shows === "list";
  const progress = listed && list ? firstWeekProgress(list.steps) : null;
  const ending = progress && panelEnd(progress);
  const { said, say } = useSaid(listed ? list : null);
  const suggestion = useSuggestion(state, context, store);
  useReturn(panel, visit, listed);
  useFinishedShown(end, ending === "finished", online, store.finishedShown);

  // The menu gives focus back to its button first, so this comes after it.
  const answered = useRef(visit.firstWeekAsked);
  useEffect(() => {
    if (!listed || asked === answered.current) return;
    answered.current = asked;
    visit.firstWeekAsked = asked;
    const timer = setTimeout(() => {
      heading.current?.focus();
      panel.current?.scrollIntoView({ block: "nearest" });
    }, 50);
    return () => clearTimeout(timer);
  }, [asked, listed, visit]);

  if (shows === null) return null;
  if (shows === "loading")
    return (
      <Panel>
        <div role="status" aria-busy="true">
          <span className="sr-only">{t("web.firstWeek.loading")}</span>
          <ol className="fw-steps" aria-hidden="true">
            {firstWeekSteps.map((step, at) => (
              <li key={step} className="fw-step">
                <span className="hum-skeleton fw-mark" />
                <div className="fw-words">
                  <span className="hum-skeleton" />
                  <span className="hum-skeleton" />
                </div>
                {/* One row is the next step, with its button. */}
                {at === 0 ? (
                  <div className="fw-actions">
                    <div>
                      <span className="hum-skeleton" />
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      </Panel>
    );
  if (shows === "failed" || !list || !progress)
    return (
      <Panel>
        <div className="fw-failed" role="status">
          <p>{t("web.firstWeek.failed")}</p>
          <TryAgain
            disabled={!online}
            busy={state.reading}
            onClick={store.refresh}
          />
        </div>
      </Panel>
    );

  const rememberRow = (step: FirstWeekStep) => {
    visit.firstWeek = { step, entry: step === "labels" ? entryKey() : null };
  };
  const go = (place: FirstWeekPlace, step: FirstWeekStep) => {
    rememberRow(step);
    onGo(place);
  };
  const skip = async (step: FirstWeekStep, skipped: boolean) => {
    const saved = store.skip(step, skipped);
    const after = store.current().list;
    if (after) say(changeText(skipped ? "skipped" : "put_back", [step], after));
    if (await saved) return;
    say("");
    onNotSaved();
  };
  const hide = async () => {
    const saved = store.setHidden(true);
    onHidden();
    // After the menu has closed and given focus back to a button that has gone.
    setTimeout(focusNextPanel, 50);
    if (!(await saved)) onNotSaved();
  };
  const old = (!online || state.failed) && state.readAt;
  return (
    <Panel
      panel={panel}
      heading={heading}
      count={counted && countText(counted)}
      asOf={old ? siteClock(old, timeZone) : null}
      controls={
        <>
          {onAsk ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online}
              onClick={onAsk}
            >
              {t("web.ask.title")}
            </button>
          ) : null}
          <MenuTrigger>
            <button
              type="button"
              className="home-icon"
              aria-label={t("web.firstWeek.options")}
            >
              <Icon id="more" size={16} />
            </button>
            <Menu
              placement="bottom end"
              aria-label={t("web.firstWeek.options")}
            >
              <MenuItem
                id="hide"
                icon="eye-off"
                isDisabled={!online}
                onAction={() => void hide()}
              >
                {t("web.firstWeek.hide")}
              </MenuItem>
            </Menu>
          </MenuTrigger>
        </>
      }
    >
      <p className="sr-only" role="status">
        {said}
      </p>
      <ol className="fw-steps">
        {list.steps.map((step) => (
          <Step
            key={step.step}
            step={step}
            next={step.step === progress.next}
            filled={filled === "first_week"}
            suggestion={step.step === progress.next ? suggestion : null}
            busy={state.reading}
            context={{ ...context, now }}
            onGo={go}
            onOpenSource={(source, from) => {
              rememberRow(from);
              onOpenSource(source);
            }}
            onSkip={(each, skipped) => void skip(each, skipped)}
            onRetry={store.refresh}
          />
        ))}
      </ol>
      {ending ? (
        <div className="fw-end">
          <p ref={end}>
            {ending === "finished"
              ? t("web.firstWeek.finished")
              : t("web.firstWeek.onlySkipped")}
          </p>
          {ending === "skipped" ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online}
              onClick={() => void hide()}
            >
              {t("web.firstWeek.hide")}
            </button>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}
