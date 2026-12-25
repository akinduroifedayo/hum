// Export time sheets: the dialog and its People picker (#416; DESIGN.md ›
// Export time sheets: People picker). Wide web hangs a popover under the
// People field; narrow web and 200% text push a People view inside the
// full-screen sheet. The words and the winning state come from the model.
import { t } from "@hum/i18n/web";
import { dayIn } from "@hum/session";
import { settle } from "@hum/tokens";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Badge } from "@/badge.tsx";
import { Checkbox } from "@/checkbox.tsx";
import { DateField } from "@/date-field.tsx";
import { markMotion } from "@/menu.tsx";
import { assetTypesCopy } from "../asset-types-copy.ts";
import { createLabourApi, type SiteLabour } from "../labour-api.ts";
import {
  announcesLostAccess,
  draftChanged,
  errorCode,
  validPeriod,
} from "../labour-model.ts";
import { useModalDialog } from "../modal-dialog.ts";
import { Icon } from "../shell/Icon.tsx";
import { LongWaitLoader, SkeletonLines } from "../shell/States.tsx";
import type { TimeSheetSelection } from "../time-sheet-export-api.ts";
import {
  type AnswerState,
  answerFor,
  answerToKeep,
  everyoneLabel,
  exportState,
  fieldSummary,
  heldAnswer,
  type KnownPerson,
  knownNames,
  longWaitLeft,
  type MenuState,
  matchesSpoken,
  menuSpoken,
  menuState,
  newAsk,
  type PickerRow,
  type Picks,
  periodChanged,
  periodKey,
  pickerFooter,
  pickerRows,
  RECOUNT_DELAY_MS,
  rowLabel,
  SEARCH_SETTLE_MS,
  type Sent,
  sentAt,
  toggleEveryone,
  togglePerson,
} from "../time-sheet-people-model.ts";

const api = createLabourApi();
/** The popover's exit, as the filter popover's (DESIGN.md › Motion). */
const MENU_EXIT_MS = settle.popover.exit;

/** A live region that says the same words again when asked to. */
function useSpoken(): [string, (words: string) => void] {
  const [said, setSaid] = useState("");
  const say = useCallback(
    (words: string) =>
      setSaid((was) =>
        words === "" ? "" : was === words ? `${words}\u00a0` : words,
      ),
    [],
  );
  return [said, say];
}

/**
 * True once the count asked for at `askedAt` has waited past 2s; false with
 * none. The clock is the request's, so a picker opened late catches up at once.
 */
function useLongWait(askedAt: number | null): boolean {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (askedAt === null) return;
    const left = longWaitLeft(askedAt, Date.now());
    const timer = setTimeout(() => setNow(Date.now()), left);
    return () => clearTimeout(timer);
  }, [askedAt]);
  return askedAt !== null && longWaitLeft(askedAt, now) === 0;
}

/** The longest of `options` that fits the field on one line, never clipped. */
function FitText({
  options,
  className,
}: {
  options: readonly string[];
  className: string;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const ruler = useRef<HTMLSpanElement>(null);
  const [index, setIndex] = useState(0);
  const key = options.join("\n");
  useLayoutEffect(() => {
    const field = box.current;
    const measure = ruler.current;
    if (!field || !measure) return;
    const words = key.split("\n");
    const fit = () => {
      const room = field.clientWidth;
      let pick = words.length - 1;
      for (const [at, text] of words.entries()) {
        measure.textContent = text;
        if (measure.scrollWidth <= room) {
          pick = at;
          break;
        }
      }
      setIndex(pick);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(field);
    return () => watch.disconnect();
  }, [key]);
  return (
    <span ref={box} className={className}>
      {options[index] ?? options[0]}
      <span ref={ruler} className="tsp-ruler" aria-hidden="true" />
    </span>
  );
}

function Count({ entries }: { entries: number | null }) {
  return (
    <span
      className={`tsp-count${entries === null || entries === 0 ? " is-quiet" : ""}`}
      aria-hidden="true"
    >
      {entries === null
        ? t("web.labour.pickerNoCount")
        : entries.toLocaleString()}
    </span>
  );
}

/** `↑` and `↓` move between the checkboxes shown: a shortcut, never the only way. */
function moveAmongChecks(event: {
  key: string;
  currentTarget: Element;
  preventDefault: () => void;
  continuePropagation: () => void;
}) {
  // The part stops a key it handles; Escape and Tab still travel up.
  event.continuePropagation();
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const list = event.currentTarget.closest(".tsp-scroll");
  const boxes = [
    ...(list?.querySelectorAll<HTMLInputElement>("input[type=checkbox]") ?? []),
  ];
  const at = boxes.indexOf(event.currentTarget as HTMLInputElement);
  if (at < 0) return;
  event.preventDefault();
  boxes[
    event.key === "ArrowDown"
      ? Math.min(at + 1, boxes.length - 1)
      : Math.max(at - 1, 0)
  ]?.focus();
}

function PersonRow({
  row,
  onToggle,
}: {
  row: PickerRow;
  onToggle: (id: string) => void;
}) {
  return (
    <Checkbox
      className="tsp-row"
      isSelected={row.picked}
      aria-label={rowLabel(row)}
      onChange={() => onToggle(row.id)}
      onKeyDown={moveAmongChecks}
    >
      <span className="tsp-row-body">
        <span className="tsp-row-text">
          <span className="tsp-row-name">{row.name}</span>
          {row.guest ? (
            <Badge>{t("web.labour.roleGuest")}</Badge>
          ) : row.detail ? (
            <span className="tsp-row-role">{row.detail}</span>
          ) : null}
        </span>
        <Count entries={row.entries} />
      </span>
    </Checkbox>
  );
}

interface PickerProps {
  variant: "menu" | "view";
  picks: Picks;
  answer: AnswerState;
  names: ReadonlyMap<string, KnownPerson>;
  online: boolean;
  /** Admin now: only an Admin's search matches email. */
  admin: boolean;
  /** When the count now loading was asked for; null with none asked. */
  askedAt: number | null;
  site: string;
  labelId: string;
  searchRef: RefObject<HTMLInputElement | null>;
  onPicks: (picks: Picks) => void;
  onRetry: () => void;
  /** The narrow view's `Done`; the wide menu has none. */
  onDone?: () => void;
}

/** The list both the wide menu and the narrow People view show. */
function PeopleList({
  variant,
  picks,
  answer,
  names,
  online,
  admin,
  askedAt,
  site,
  labelId,
  searchRef,
  onPicks,
  onRetry,
  onDone,
}: PickerProps) {
  const [query, setQuery] = useState("");
  const held = heldAnswer(answer);
  const { everyone, rows } = pickerRows({
    answer: held,
    picks,
    names,
    query,
    admin,
  });
  const state = menuState({ online, answer, query, shown: rows.length });
  const footer = pickerFooter(picks);
  const longWait = useLongWait(state === "loading" ? askedAt : null);
  const [said, say] = useSpoken();
  const lastState = useRef<MenuState | null>(null);

  // Each menu state speaks once when it appears.
  useEffect(() => {
    const was = lastState.current;
    lastState.current = state;
    const words = menuSpoken(state);
    const offline = (s: MenuState | null) =>
      s === "offline-held" || s === "offline-none";
    if (words && !(offline(state) && offline(was)) && state !== was) say(words);
  }, [state, say]);
  // The matches speak after a search settles, never on every key.
  const matches = rows.length;
  useEffect(() => {
    if (!query.trim() || !held) return;
    const settle = setTimeout(
      () => say(matchesSpoken(matches)),
      SEARCH_SETTLE_MS,
    );
    return () => clearTimeout(settle);
  }, [query, held, matches, say]);

  const offlineLine =
    state === "offline-held" || state === "offline-none" ? (
      <p className="tsp-state tsp-offline">
        <Icon id="wifi-off" size={16} />
        {t("web.labour.pickerOffline")}
      </p>
    ) : null;

  return (
    <>
      <div className="tsp-search">
        <Icon id="search" size={16} />
        <input
          ref={searchRef}
          className="hum-input"
          type="search"
          aria-label={t("web.labour.pickerSearch")}
          placeholder={t("web.labour.pickerSearch")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          // The search sits in the export form: Enter here never exports.
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
        />
      </div>
      {offlineLine}
      <div className="tsp-scroll">
        {everyone ? (
          <>
            <Checkbox
              className="tsp-row tsp-everyone"
              isSelected={picks === "everyone"}
              aria-label={everyoneLabel(site, held?.total ?? null)}
              onChange={() => onPicks(toggleEveryone(picks))}
              onKeyDown={moveAmongChecks}
            >
              <span className="tsp-row-body">
                <span className="tsp-row-text">
                  <span className="tsp-row-name">
                    {t("web.labour.pickerEveryoneAt", { site })}
                  </span>
                </span>
                <Count entries={held?.total ?? null} />
              </span>
            </Checkbox>
            {rows.length > 0 || state === "loading" ? (
              <hr className="audit-menu-rule" />
            ) : null}
          </>
        ) : null}
        {rows.length > 0 ? (
          <fieldset aria-labelledby={labelId} className="tsp-rows">
            {rows.map((row) => (
              <PersonRow
                key={row.id}
                row={row}
                onToggle={(id) => onPicks(togglePerson(picks, id))}
              />
            ))}
          </fieldset>
        ) : null}
        {state === "loading" ? (
          <div className="tsp-loading">
            <SkeletonLines rows={5} label={t("web.labour.pickerLoading")} />
            {longWait ? <LongWaitLoader /> : null}
          </div>
        ) : state === "failed" ? (
          <p className="tsp-state">
            {t("web.labour.pickerFailed")}
            <button type="button" className="audit-link" onClick={onRetry}>
              {t("web.labour.retry")}
            </button>
          </p>
        ) : state === "offline-none" ? (
          <p className="tsp-state">{t("web.labour.pickerNeedsConnection")}</p>
        ) : state === "no-match" ? (
          <div className="tsp-state tsp-no-match">
            <p>{t("web.labour.pickerNoResults", { query: query.trim() })}</p>
            <p className="tsp-quiet">{t("web.labour.pickerScope", { site })}</p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => {
                setQuery("");
                searchRef.current?.focus();
              }}
            >
              {t("web.labour.pickerResetSearch")}
            </button>
          </div>
        ) : null}
      </div>
      <div className="tsp-foot">
        <span className="tsp-picked">
          {footer.count === null ? (
            footer.text
          ) : (
            <>
              <span className="labour-figures">{footer.count}</span>
              {footer.text.replace(String(footer.count), "")}
            </>
          )}
        </span>
        {footer.clear ? (
          <button
            type="button"
            className="audit-link"
            onClick={() => {
              onPicks([]);
              searchRef.current?.focus();
            }}
          >
            {t("web.labour.pickerClear")}
          </button>
        ) : null}
        {variant === "view" && onDone ? (
          <button
            type="button"
            className="hum-btn hum-btn--primary tsp-done"
            onClick={onDone}
          >
            {t("web.labour.pickerDone")}
          </button>
        ) : null}
      </div>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </>
  );
}

/** The export's button: N set in mono, the label otherwise as written. */
function PrimaryLabel({
  label,
  entries,
}: {
  label: string;
  entries: string | null;
}) {
  const at = entries === null ? -1 : label.indexOf(entries);
  if (entries === null || at < 0) return <>{label}</>;
  // One span, so the button's flex gap doesn't split the words apart.
  return (
    <span>
      {label.slice(0, at)}
      <span className="labour-figures">{entries}</span>
      {label.slice(at + entries.length)}
    </span>
  );
}

function Message({
  message,
}: {
  message: NonNullable<ReturnType<typeof exportState>["message"]>;
}): ReactNode {
  return (
    <>
      {message.offline ? <Icon id="wifi-off" size={16} /> : null}
      {message.text}
    </>
  );
}

export function TimeSheetExportDialog({
  initial,
  data,
  siteName,
  siteId,
  online,
  available,
  admin,
  locale,
  narrow,
  onClose,
  onSubmit,
  onRefused,
  onDirty,
}: {
  initial: TimeSheetSelection;
  data: SiteLabour;
  siteName: string;
  siteId: string;
  online: boolean;
  available: boolean;
  /** The person is an Admin here now; it follows access changes. */
  admin: boolean;
  locale: string;
  /** Below 768px and at 200% text: a full-screen sheet with a People view. */
  narrow: boolean;
  onClose: () => void;
  onSubmit: (selection: TimeSheetSelection) => void;
  onRefused: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useModalDialog(ref);
  const titleId = useId();
  const peopleLabelId = useId();
  const viewTitleId = useId();
  const menuId = useId();
  const fromId = useId();
  const toId = useId();

  const today = dayIn(data.time_zone, new Date());
  const [selection, select] = useState(initial);
  const dirty = draftChanged(initial, selection);
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const { from, to, people: picks } = selection;
  const periodValid = validPeriod(selection);
  const key = periodKey(selection);

  // The Period answer: one request, keyed by the Period alone.
  const [kept, keep] = useState<{ key: string; state: AnswerState } | null>(
    null,
  );
  // A Period change forgets the old answer, so returning to it recounts.
  useEffect(() => keep((was) => periodChanged(was, key)), [key]);
  const answer = answerFor(kept, key);
  const held = heldAnswer(answer);
  const [names, setNames] = useState(() =>
    knownNames(new Map(), data.people, admin),
  );
  // The role now, for whatever an answer stores when it lands.
  const adminNow = useRef(admin);
  adminNow.current = admin;
  const asking = online && periodValid && answer.kind === "pending";
  // The live ask: a new one each time a count starts. The long wait runs from
  // its own send and is worked out from it, so an ask that ended (answered,
  // refused, offline, a date cleared, another Period) can't leave a stale time.
  const ask = useMemo(() => (asking ? newAsk(key) : null), [asking, key]);
  const [sent, setSent] = useState<Sent | null>(null);
  useEffect(() => {
    if (!ask) return;
    const controller = new AbortController();
    const wait = setTimeout(() => {
      setSent({ ask, at: Date.now() });
      void api
        .timeSheetPeople(siteId, { from, to }, controller.signal)
        .then((result) => {
          // An answer for an older Period is dropped (DESIGN.md › Recount).
          if (controller.signal.aborted) return;
          if (!result.ok && announcesLostAccess(errorCode(result.error))) {
            onRefused();
            return;
          }
          // Kept under the role as it lands, not as it was asked for.
          const asAdmin = adminNow.current;
          if (result.ok)
            setNames((was) => knownNames(was, result.value.people, asAdmin));
          keep({
            key,
            state: answerToKeep(
              result.ok
                ? { kind: "held", answer: result.value }
                : { kind: "failed" },
              asAdmin,
            ),
          });
        });
    }, RECOUNT_DELAY_MS);
    return () => {
      clearTimeout(wait);
      controller.abort();
    };
  }, [ask, key, from, to, siteId, onRefused]);
  // On reconnect a failed answer is asked for again once; a held one stands.
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current && kept?.state.kind === "failed")
      keep(null);
    wasOnline.current = online;
  }, [online, kept]);
  const retry = () => keep(null);
  // Once Admin access ends, the emails held for Admin search go too.
  useEffect(() => {
    if (admin) return;
    setNames((was) => knownNames(was, [], false));
    keep((was) => was && { ...was, state: answerToKeep(was.state, false) });
  }, [admin]);

  const state = exportState({
    online,
    periodValid,
    picks,
    answer,
    site: siteName,
    locale,
  });
  const canPress =
    available && !state.primary.disabled && !state.primary.hidden;
  const summary = fieldSummary({ picks, answer: held, names, site: siteName });
  const setPicks = (people: Picks) =>
    select((was) => ({
      ...was,
      people: people === "everyone" ? people : [...people],
    }));

  // The wide menu and the narrow People view.
  const [menu, setMenu] = useState<"closed" | "open" | "closing">("closed");
  const [view, setView] = useState<"export" | "people">("export");
  const fieldRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuFocused = useRef(false);
  const returning = useRef(false);
  const pendingAnnounce = useRef(false);
  const menuOpen = menu === "open";
  useEffect(() => {
    fieldRef.current?.focus();
  }, []);
  // Leaving narrow while the People view is open returns to the export view.
  useEffect(() => {
    if (!narrow) setView("export");
    else setMenu("closed");
  }, [narrow]);

  const closeMenu = (focusField: boolean) => {
    if (menu === "closed") return;
    setMenu("closing");
    menuFocused.current = false;
    if (focusField) fieldRef.current?.focus();
  };
  useEffect(() => {
    if (menu !== "closing") return;
    const done = setTimeout(() => setMenu("closed"), MENU_EXIT_MS);
    return () => clearTimeout(done);
  }, [menu]);
  // Search takes focus as the menu opens.
  useLayoutEffect(() => {
    if (menu !== "closed") markMotion(menuRef.current);
    if (menu === "open") searchRef.current?.focus();
  }, [menu]);
  useEffect(() => {
    if (!menuOpen) return;
    const outside = (event: PointerEvent) => {
      if (
        !(event.target instanceof Node) ||
        !wrapRef.current?.contains(event.target)
      )
        closeMenu(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  });
  // A control that disappears (hidden by search, Clear hidden by Everyone)
  // hands focus to the search field.
  useLayoutEffect(() => {
    const active = document.activeElement;
    const box = view === "people" ? ref.current : menuRef.current;
    if (
      (menuOpen || view === "people") &&
      menuFocused.current &&
      (active === document.body || active === null || !box?.contains(active))
    )
      searchRef.current?.focus();
  });

  const openPeopleView = () => {
    setView("people");
    menuFocused.current = true;
  };
  const leavePeopleView = () => {
    setView("export");
    menuFocused.current = false;
    returning.current = true;
    // The winning row is announced once, except going offline meanwhile.
    pendingAnnounce.current = true;
  };
  useLayoutEffect(() => {
    if (view === "people") searchRef.current?.focus();
    else if (returning.current) {
      returning.current = false;
      fieldRef.current?.focus();
    }
  }, [view]);

  // The export view's live region speaks only the winning row.
  const [said, say] = useSpoken();
  // The region starts empty, so the first row (Counting entries…) is said.
  const lastSpoken = useRef("");
  useEffect(() => {
    if (view === "people") return;
    if (pendingAnnounce.current) {
      pendingAnnounce.current = false;
      lastSpoken.current = state.spoken;
      say(state.row === 2 ? "" : state.spoken);
      return;
    }
    if (state.spoken === lastSpoken.current) return;
    lastSpoken.current = state.spoken;
    if (state.row === 2 && menu !== "closed") return;
    say(state.spoken);
  }, [state.spoken, state.row, view, menu, say]);

  // Offline hides the primary; focus on it moves to Cancel.
  const cancelRef = useRef<HTMLButtonElement>(null);
  const primaryFocused = useRef(false);
  useLayoutEffect(() => {
    if (!online && primaryFocused.current) cancelRef.current?.focus();
  }, [online]);

  const menuKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }
    if (event.key !== "Tab") return;
    const shown = [
      ...event.currentTarget.querySelectorAll<HTMLElement>(
        "input, button:not(:disabled)",
      ),
    ];
    const first = shown[0];
    const last = shown[shown.length - 1];
    if (
      (event.shiftKey && document.activeElement === first) ||
      (!event.shiftKey && document.activeElement === last)
    ) {
      event.preventDefault();
      closeMenu(true);
    }
  };

  const message = (where: "fields" | "people" | "period" | "primary") =>
    state.message?.where === where ? (
      <p className={`tsp-message${state.message.muted ? " is-quiet" : ""}`}>
        <Message message={state.message} />
        {state.message.retry ? (
          <button type="button" className="audit-link" onClick={retry}>
            {t("web.labour.retry")}
          </button>
        ) : null}
      </p>
    ) : null;

  const picker: Omit<PickerProps, "variant"> = {
    picks,
    answer,
    names,
    online,
    admin,
    askedAt: sentAt(ask, sent),
    site: siteName,
    labelId: peopleLabelId,
    searchRef,
    onPicks: setPicks,
    onRetry: retry,
  };

  const field = (
    <div className="labour-field tsp-field-wrap" ref={wrapRef}>
      <span id={peopleLabelId} className="hum-label">
        {t("web.labour.people")}
      </span>
      <button
        ref={fieldRef}
        type="button"
        className="hum-input tsp-field"
        aria-label={summary.label}
        aria-haspopup={narrow ? undefined : "dialog"}
        aria-expanded={narrow ? undefined : menuOpen}
        aria-controls={!narrow && menuOpen ? menuId : undefined}
        onClick={() => {
          if (narrow) openPeopleView();
          else if (menuOpen) closeMenu(true);
          else setMenu("open");
        }}
        onKeyDown={(event) => {
          if (!narrow && event.key === "ArrowDown" && !menuOpen) {
            event.preventDefault();
            setMenu("open");
          }
        }}
      >
        <FitText
          options={summary.options}
          className={`tsp-field-text${summary.muted ? " is-quiet" : ""}`}
        />
        <Icon id={narrow ? "chevron-right" : "chevron-down"} size={16} />
      </button>
      {!narrow && menu !== "closed" ? (
        <div
          ref={menuRef}
          id={menuId}
          role="dialog"
          aria-modal="false"
          aria-label={t("web.labour.people")}
          // Out of the tab order for its whole exit, not just once unmounted.
          inert={menu === "closing"}
          className={`audit-menu tsp-menu${menu === "closing" ? " is-closing" : ""}`}
          onKeyDown={menuKeys}
          onFocus={() => {
            menuFocused.current = true;
          }}
        >
          <PeopleList variant="menu" {...picker} />
        </div>
      ) : null}
    </div>
  );

  return (
    <dialog
      ref={ref}
      className={`at-dialog is-480 tsp-dialog${narrow ? " is-sheet" : ""}`}
      aria-labelledby={view === "people" ? viewTitleId : titleId}
      onCancel={(event) => {
        event.stopPropagation();
        event.preventDefault();
        if (menu !== "closed") closeMenu(true);
        else if (view === "people") leavePeopleView();
        else onClose();
      }}
    >
      <form
        noValidate
        inert={view === "people"}
        onSubmit={(event) => {
          event.preventDefault();
          if (canPress) onSubmit(selection);
        }}
      >
        <header className="at-dialog-head">
          <div>
            <h2 id={titleId} className="hum-type-title-section at-dialog-title">
              {t("web.labour.export")}
            </h2>
          </div>
          <button
            type="button"
            className="site-form-close"
            aria-label={assetTypesCopy.close}
            onClick={onClose}
          >
            <Icon id="close" size={16} />
          </button>
        </header>
        <div className="at-dialog-body tsp-body">
          <fieldset className="labour-form">
            {field}
            {message("people")}
            <fieldset className="labour-period">
              <legend className="hum-label">{t("web.labour.period")}</legend>
              <div className="labour-fields">
                <div className="labour-field">
                  <label className="hum-label" htmlFor={fromId}>
                    {t("web.labour.from")}
                  </label>
                  <DateField
                    id={fromId}
                    max={to || undefined}
                    from={from}
                    to={to}
                    today={today}
                    value={from}
                    onChange={(event) => {
                      const day = event.target.value;
                      select((was) => ({ ...was, from: day }));
                    }}
                  />
                </div>
                <div className="labour-field">
                  <label className="hum-label" htmlFor={toId}>
                    {t("web.labour.through")}
                  </label>
                  <DateField
                    id={toId}
                    min={from || undefined}
                    from={from}
                    to={to}
                    today={today}
                    value={to}
                    onChange={(event) => {
                      const day = event.target.value;
                      select((was) => ({ ...was, to: day }));
                    }}
                  />
                </div>
              </div>
            </fieldset>
            {message("period")}
            <p className="labour-note">
              <Icon id="receipt" size={16} />
              {t(
                state.primary.prepare
                  ? "web.labour.exportLargeHelp"
                  : "web.labour.csvHelp",
              )}
            </p>
            {message("fields")}
          </fieldset>
        </div>
        <footer className="at-dialog-foot tsp-foot-actions">
          <button
            ref={cancelRef}
            className="hum-btn hum-btn--secondary"
            type="button"
            onClick={onClose}
          >
            {t("web.labour.cancel")}
          </button>
          {state.primary.hidden ? null : (
            <button
              className="hum-btn hum-btn--primary tsp-primary"
              type="submit"
              disabled={!canPress}
              onFocus={() => {
                primaryFocused.current = true;
              }}
              onBlur={(event) => {
                if (event.relatedTarget) primaryFocused.current = false;
              }}
            >
              <PrimaryLabel
                label={state.primary.label}
                entries={state.primary.entries}
              />
            </button>
          )}
          {message("primary")}
        </footer>
        <p className="sr-only" aria-live="polite">
          {said}
        </p>
      </form>
      {narrow && view === "people" ? (
        <section
          className="tsp-view"
          aria-labelledby={viewTitleId}
          onFocus={() => {
            menuFocused.current = true;
          }}
        >
          <header className="tsp-view-head">
            <button
              type="button"
              className="hum-btn hum-btn--secondary tsp-back"
              onClick={leavePeopleView}
            >
              <Icon id="chevron-right" size={16} />
              {t("web.labour.pickerBack")}
            </button>
            <h2 id={viewTitleId} className="hum-type-title-section">
              {t("web.labour.people")}
            </h2>
          </header>
          <PeopleList variant="view" {...picker} onDone={leavePeopleView} />
        </section>
      ) : null}
    </dialog>
  );
}
