import { t } from "@hum/i18n/web";
import {
  currencyLabel,
  currentSite,
  dayIn,
  type LabourRateTarget,
  NORMAL_CATEGORY,
  type OtherCostCategories,
  parseLabourRateInput,
  parseLabourSettingInput,
  parseOtherCostCategoriesInput,
  type Session,
  type TimeCategoryInput,
} from "@hum/session";
import {
  cloneElement,
  type FocusEventHandler,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import { createLabourApi, type SiteLabour } from "../labour-api.ts";
import {
  calendarWeekEnding,
  categoryInput,
  draftChanged,
  exportAction,
  labourInput,
  labourPermissions,
  personRates,
  rateDates,
  rosterRole,
  validPeriod,
} from "../labour-model.ts";
import { Icon } from "../shell/Icon.tsx";
import {
  LoadFailed,
  OfflineNote,
  SkeletonLines,
  TryAgain,
} from "../shell/States.tsx";
import { copy } from "../shell-model.ts";
import { firstLoadView, loadFailureBody } from "../states-model.ts";
import type { TimeSheetSelection } from "../time-sheet-export-api.ts";
import { exportAnnouncement } from "../time-sheet-export-model.ts";
import {
  exportStripCopy,
  TimeSheetExportStrip,
} from "./TimeSheetExportStrip.tsx";
import type { TimeSheetExports } from "./useTimeSheetExport.ts";
import "./labour-settings.css";

const api = createLabourApi();
const title = () => t("web.labour.title");
const exportTitle = () => t("web.labour.export");
const defaultRate = () => t("web.labour.siteDefault");
const guestDefault = () => t("web.labour.guestDefault");
const otherTitle = () => t("web.labour.otherCategories");
const openTitle = () => t("web.labour.open");
const openLabel = () => t("web.labour.openLabel");
const fixed = () => t("web.labour.fixed");
const offline = () => t("web.labour.offline");

type Draft =
  | {
      kind: "rate";
      target: LabourRateTarget;
      name: string;
      rate: string;
      from: string;
      clear: boolean;
    }
  | { kind: "time"; category: TimeCategoryInput }
  | { kind: "other"; category: Omit<TimeCategoryInput, "multiplier"> }
  | { kind: "visibility"; open: boolean }
  | { kind: "export"; scope: TimeSheetSelection };

function Button({
  children,
  onClick,
  disabled,
  label,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      className="hum-btn hum-btn--secondary"
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
    >
      {children}
    </button>
  );
}

function Field({
  name,
  children,
}: {
  name: string;
  children: ReactElement<{ id?: string }>;
}) {
  const id = useId();
  return (
    <label className="labour-field" htmlFor={id}>
      <span>{name}</span>
      {cloneElement(children, { id })}
    </label>
  );
}

function announcesLostAccess(error: string) {
  return (
    error === "signed_out" ||
    error === "session_ended" ||
    error === "role_refused" ||
    error === "labour_rate_role_refused" ||
    error === "not_found" ||
    error === "401" ||
    error === "403" ||
    error === "404"
  );
}

function failed(error: string) {
  switch (error) {
    case "signed_out":
    case "session_ended":
    case "401":
      return t("web.labour.signedOut");
    case "role_refused":
    case "labour_rate_role_refused":
    case "not_found":
    case "403":
    case "404":
      return t("web.labour.refused");
    case "no_connection":
      return offline();
    case "labour_rate_backdated":
      return t("web.labour.backdated");
    case "labour_rate_person_invalid":
      return t("web.labour.personUnavailable");
    case "time_category_name_taken":
    case "other_cost_category_name_taken":
      return t("web.labour.nameTaken");
    case "other_cost_categories_none_live":
      return t("web.labour.keepOther");
    case "invalid":
      return t("web.labour.categoryInvalid");
    default:
      return t("web.labour.tryAgain");
  }
}

function errorCode(error: { error: string; status?: number }): string {
  return error.error === "server_error" ? String(error.status) : error.error;
}

export function LabourSettingsPage({
  session,
  exports,
  narrow,
  online,
  locale,
  onManage,
  onDirty,
  onAccessChange,
}: {
  session: Session;
  exports: TimeSheetExports;
  narrow: boolean;
  online: boolean;
  locale: string;
  onManage: () => void;
  /** An open edit or export with changed values; the Shell asks before leaving (#669). */
  onDirty: (dirty: boolean) => void;
  onAccessChange: () => void;
}) {
  const site = currentSite(session);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    onDirty(dirty);
    if (!dirty) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const [saved, setSaved] = useState<SiteLabour | null>(null);
  const [other, setOther] = useState<OtherCostCategories | null>(null);
  const [loadIssue, setLoadIssue] = useState<string | null>(null);
  const [otherIssue, setOtherIssue] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingOther, setLoadingOther] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const scopeRef = useRef<AbortController | null>(null);
  const siteId = site.id;
  const loadVersion = useRef(0);
  const otherLoadVersion = useRef(0);
  const canRead = labourPermissions(session, null, online).read;

  useLayoutEffect(() => {
    const controller = new AbortController();
    scopeRef.current = controller;
    return () => controller.abort();
  }, []);

  const reload = useCallback(async () => {
    const signal = scopeRef.current?.signal;
    if (!signal) return false;
    const request = ++loadVersion.current;
    setLoading(true);
    const result = await api.read(siteId, signal);
    if (signal.aborted || request !== loadVersion.current) return false;
    setLoading(false);
    if (!result.ok) {
      const error = errorCode(result.error);
      setLoadIssue(error);
      if (announcesLostAccess(error)) setBlocked(true);
      return false;
    }
    setSaved(result.value);
    setLoadIssue(null);
    setBlocked(false);
    return true;
  }, [siteId]);

  const loadOther = useCallback(async () => {
    const signal = scopeRef.current?.signal;
    if (!signal) return false;
    const request = ++otherLoadVersion.current;
    setLoadingOther(true);
    const result = await api.readOther(siteId, signal);
    if (signal.aborted || request !== otherLoadVersion.current) return false;
    setLoadingOther(false);
    if (!result.ok) {
      setOtherIssue(errorCode(result.error));
      return false;
    }
    setOther(result.value);
    setOtherIssue(null);
    return true;
  }, [siteId]);

  const permissions = labourPermissions(
    session,
    blocked ? null : saved,
    online,
  );
  const admin = permissions.admin;
  useEffect(() => {
    if (online && canRead) void reload();
  }, [online, canRead, reload]);
  useEffect(() => {
    if (online && admin) void loadOther();
  }, [online, admin, loadOther]);

  const data = permissions.read && !blocked ? saved : null;
  // DESIGN.md Loading: the skeleton only on the first online load; offline
  // before anything loaded is the load error view.
  const firstView = canRead
    ? firstLoadView({
        loaded: data !== null,
        failed: loadIssue !== null,
        online,
      })
    : "ready";
  const today = data ? dayIn(data.time_zone, new Date()) : "";
  const strip = exportStripCopy(
    exports.view,
    site.name,
    site.time_zone,
    locale,
  );
  const exportOpen = draft?.kind === "export" && !exports.lost && canRead;
  const stripTitle = useRef<HTMLParagraphElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const exportTrigger = useRef<HTMLButtonElement | null>(null);
  const exportFocus = useRef<HTMLElement | null>(null);
  const nextFocus = useRef<"press" | "strip" | "trigger" | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const trackExportFocus: {
    onFocus: FocusEventHandler<HTMLElement>;
    onBlur: FocusEventHandler<HTMLElement>;
  } = {
    onFocus: (event) => {
      exportFocus.current = event.currentTarget;
    },
    onBlur: (event) => {
      if (event.relatedTarget) exportFocus.current = null;
    },
  };

  function openExport(
    selection: TimeSheetSelection,
    trigger: HTMLButtonElement,
  ) {
    exportTrigger.current = trigger;
    setDraft({
      kind: "export",
      scope: {
        from: selection.from,
        to: selection.to,
        people: selection.people,
      },
    });
  }

  function closeExport(focus: "press" | "trigger") {
    nextFocus.current = focus;
    setDraft(null);
  }

  const stripTitleText = strip?.title ?? "";
  const downloadFailed = exports.view.downloadFailed;
  // What the page shows on arrival isn't a change, so it isn't spoken.
  const spoken = useRef({ title: stripTitleText, failed: downloadFailed });
  const accessLost = exports.lost || !canRead;
  useLayoutEffect(() => {
    if (accessLost) {
      if (exportFocus.current || draft?.kind === "export")
        heading.current?.focus();
      if (draft?.kind === "export") setDraft(null);
      spoken.current = { title: "", failed: false };
      setAnnouncement("");
      return;
    }
    if (exportOpen) return;
    const focused = exportFocus.current;
    const focusRemoved =
      focused &&
      !focused.isConnected &&
      document.activeElement === document.body;
    const pressed = nextFocus.current === "press";
    let target: HTMLElement | null = null;
    if (nextFocus.current === "trigger" && exportTrigger.current?.isConnected)
      target = exportTrigger.current;
    else if (nextFocus.current || focusRemoved)
      target = stripTitle.current ?? heading.current;
    nextFocus.current = null;
    target?.focus();
    const was = spoken.current;
    spoken.current = { title: stripTitleText, failed: downloadFailed };
    const said = exportAnnouncement(was, spoken.current, {
      pressed,
      titleFocused: target !== null && target === stripTitle.current,
      failureText: t("web.labour.exportDownloadFailed"),
    });
    if (said !== null) setAnnouncement(said);
  }, [
    accessLost,
    draft,
    exportOpen,
    downloadFailed,
    stripTitleText,
    online,
    exports.available,
  ]);

  const edit = permissions.edit && !loading;
  const money = (rate: string) =>
    new Intl.NumberFormat(locale, {
      style: "currency",
      currency: data?.currency ?? site.currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(rate));
  const date = (day: string) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeZone: "UTC",
    }).format(new Date(`${day}T00:00:00Z`));
  const scheduled = (next: ReturnType<typeof rateDates>["next"]) =>
    next
      ? t("web.labour.scheduled", {
          rate:
            next.rate === null
              ? t(
                  next.kind === "person"
                    ? "web.labour.useDefault"
                    : "web.labour.unset",
                )
              : money(next.rate),
          date: date(next.from),
        })
      : "—";
  const onRate = (
    target: LabourRateTarget,
    name: string,
    rate: string | null,
  ) => {
    if (data && edit)
      setDraft({
        kind: "rate",
        target,
        name,
        rate: rate ?? "",
        from: dayIn(data.time_zone, new Date()),
        clear: false,
      });
  };

  function refusal(code: string) {
    if (announcesLostAccess(code)) {
      loadVersion.current++;
      otherLoadVersion.current++;
      setLoading(false);
      setLoadingOther(false);
      setBlocked(true);
      setLoadIssue(code);
      setDraft(null);
      onAccessChange();
    }
  }

  const rateRows = data
    ? data.people.map((person) => {
        const target = { kind: "person", person_id: person.person_id } as const;
        const { current, next, usesDefault } = personRates(
          data.rates,
          person,
          today,
        );
        const currentRate = current?.rate ?? null;
        const from = current?.rate != null ? date(current.from) : "—";
        const upcoming = scheduled(next);
        const role = rosterRole(person);
        const rate =
          currentRate === null && admin ? (
            <span className="cost-no-rate">
              <Icon id="alert" size={14} />
              {t("web.labour.noRate")}
            </span>
          ) : (
            <>
              <span className="wo-mono-reading">
                {money(currentRate ?? person.rate)}
              </span>
              {currentRate !== null && usesDefault ? (
                <small className="labour-secondary">
                  {person.guest ? guestDefault() : defaultRate()}
                </small>
              ) : null}
            </>
          );
        const action = edit ? (
          <Button
            label={t("web.labour.changeRate", { name: person.name })}
            onClick={() => onRate(target, person.name, currentRate)}
          >
            {t("web.labour.edit")}
          </Button>
        ) : null;
        return narrow ? (
          <li key={person.person_id} className="labour-rate-card">
            <div className="labour-rate-card-head">
              <strong>
                {person.name}
                {role ? (
                  <small className="labour-secondary">{role}</small>
                ) : null}
              </strong>
              {action}
            </div>
            <dl className="labour-rate-card-details">
              <div>
                <dt>{t("web.labour.hourly")}</dt>
                <dd>{rate}</dd>
              </div>
              <div>
                <dt>{t("web.labour.from")}</dt>
                <dd className="wo-mono-reading">{from}</dd>
              </div>
              <div className="labour-rate-card-next">
                <dt>{t("web.labour.next")}</dt>
                <dd className="wo-mono-reading">{upcoming}</dd>
              </div>
            </dl>
          </li>
        ) : (
          <tr key={person.person_id}>
            <th scope="row">{person.name}</th>
            <td>{role}</td>
            <td>{rate}</td>
            <td className="wo-mono-reading">{from}</td>
            <td className="wo-mono-reading">{upcoming}</td>
            {action ? <td>{action}</td> : null}
          </tr>
        );
      })
    : [];

  return (
    <section className="shell-sheet labour-sheet">
      <header className="sheet-head">
        <ol className="sheet-crumbs is-chevron at-crumbs">
          <li>
            <button type="button" className="at-crumb" onClick={onManage}>
              {copy.manage}
            </button>
          </li>
          <li aria-current="page">{title()}</li>
        </ol>
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {announcement}
        </div>
        {strip?.chip ? (
          <span className="audit-preparing">
            <span className="audit-ring" aria-hidden="true" />
            {strip.chip}
          </span>
        ) : data && permissions.export && !exports.lost && exports.available ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary audit-export-button"
            {...trackExportFocus}
            onClick={(event) =>
              openExport(
                {
                  from: calendarWeekEnding(today),
                  to: today,
                  people: "everyone",
                },
                event.currentTarget,
              )
            }
          >
            <Icon id="download" size={16} />
            {exportTitle()}
          </button>
        ) : null}
      </header>
      <div className="labour-body">
        <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
          {title()}
        </h1>
        {strip ? (
          <TimeSheetExportStrip
            copy={strip}
            titleRef={stripTitle}
            focus={trackExportFocus}
            exports={exports}
            open={openExport}
            online={online}
            retry={() => {
              if (exports.retry()) nextFocus.current = "strip";
            }}
          />
        ) : null}
        <p className="labour-secondary">
          {t("web.labour.siteCurrency", {
            site: site.name,
            currency: currencyLabel(data?.currency ?? site.currency, locale),
          })}
        </p>
        {data && !online ? (
          <OfflineNote body={t("web.labour.offlineBody")} />
        ) : null}
        {data && loadIssue ? (
          <p role="status">
            {failed(loadIssue)}{" "}
            {online ? (
              <TryAgain onClick={() => void reload()} busy={loading} />
            ) : null}
          </p>
        ) : null}
        {firstView === "failed" ? (
          <LoadFailed
            title={t("web.labour.loadFailedTitle")}
            body={
              loadFailureBody(
                online,
                loadIssue ? { error: loadIssue } : undefined,
              ) === "offline"
                ? t("web.labour.offlineBody")
                : failed(loadIssue ?? "")
            }
            offline={
              loadFailureBody(
                online,
                loadIssue ? { error: loadIssue } : undefined,
              ) === "offline"
            }
            onRetry={online ? () => void reload() : undefined}
            busy={loading}
          />
        ) : firstView === "skeleton" ? (
          <SkeletonLines label={t("web.labour.loadingLabel")} />
        ) : null}
        {data ? (
          <div className="labour-columns">
            <section>
              <h2 className="hum-type-title-section">
                {t("web.labour.rates")}{" "}
                <small className="labour-secondary">
                  {t("web.labour.peopleCount", { count: data.people.length })}
                </small>
              </h2>
              {data.people.length === 0 ? (
                <p>{t("web.labour.noPeople")}</p>
              ) : narrow ? (
                <ul
                  className="labour-rate-cards"
                  aria-label={t("web.labour.rates")}
                >
                  {rateRows}
                </ul>
              ) : (
                <div className="labour-rate-table">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">{t("web.labour.person")}</th>
                        <th scope="col">{t("web.labour.role")}</th>
                        <th scope="col">{t("web.labour.hourly")}</th>
                        <th scope="col">{t("web.labour.from")}</th>
                        <th scope="col">{t("web.labour.next")}</th>
                        {edit ? (
                          <th
                            scope="col"
                            aria-label={t("web.labour.actions")}
                          />
                        ) : null}
                      </tr>
                    </thead>
                    <tbody>{rateRows}</tbody>
                  </table>
                </div>
              )}
              <div className="labour-defaults">
                {(["site_default", "guest_default"] as const).map((kind) => {
                  const target = { kind };
                  const { current, next } = rateDates(
                    data.rates,
                    target,
                    today,
                  );
                  const name =
                    kind === "site_default" ? defaultRate() : guestDefault();
                  return (
                    <div key={kind}>
                      <h3>{name}</h3>
                      <p className="wo-mono-reading">
                        {current?.rate != null
                          ? t("web.labour.scheduled", {
                              rate: money(current.rate),
                              date: date(current.from),
                            })
                          : t("web.labour.unset")}
                      </p>
                      {next ? (
                        <p className="labour-secondary">
                          {t("web.labour.defaultNext", {
                            change: scheduled(next),
                          })}
                        </p>
                      ) : null}
                      {edit ? (
                        <Button
                          label={t("web.labour.changeRate", { name })}
                          onClick={() =>
                            onRate(target, name, current?.rate ?? null)
                          }
                        >
                          {t("web.labour.edit")}
                        </Button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
            <div className="labour-settings">
              <section>
                <h2 className="hum-type-title-section">
                  {t("web.labour.timeCategories")}
                </h2>
                <ul className="labour-list">
                  {data.setting.categories.map((row) => (
                    <li key={row.key}>
                      <Icon id="clock" size={16} />
                      <span>
                        {row.name}
                        {row.retired_at ? (
                          <small className="labour-secondary">
                            {t("web.labour.retired")}
                          </small>
                        ) : row.key === NORMAL_CATEGORY ? (
                          <small className="labour-secondary">
                            {t("web.labour.default")}
                          </small>
                        ) : null}
                      </span>
                      <span className="wo-mono-reading">
                        {t("web.labour.multiplierValue", {
                          value: row.multiplier,
                        })}
                      </span>
                      {edit ? (
                        <Button
                          label={t("web.labour.editCategory", {
                            name: row.name,
                          })}
                          onClick={() =>
                            setDraft({
                              kind: "time",
                              category: {
                                ...categoryInput(row),
                                multiplier: row.multiplier,
                              },
                            })
                          }
                        >
                          {t("web.labour.edit")}
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {edit ? (
                  <Button
                    onClick={() =>
                      setDraft({
                        kind: "time",
                        category: {
                          key: null,
                          name: "",
                          multiplier: "1",
                          retired: false,
                        },
                      })
                    }
                  >
                    {t("web.labour.addCategory")}
                  </Button>
                ) : null}
              </section>
              {admin ? (
                <section>
                  <h2 className="hum-type-title-section">{otherTitle()}</h2>
                  {other ? (
                    <ul className="labour-list">
                      {other.categories.map((row) => (
                        <li key={row.key}>
                          <span>
                            {row.name}
                            {row.retired_at ? (
                              <small className="labour-secondary">
                                {t("web.labour.retired")}
                              </small>
                            ) : null}
                          </span>
                          {edit && !loadingOther ? (
                            <Button
                              label={t("web.labour.editCategory", {
                                name: row.name,
                              })}
                              onClick={() =>
                                setDraft({
                                  kind: "other",
                                  category: categoryInput(row),
                                })
                              }
                            >
                              {t("web.labour.edit")}
                            </Button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {loadingOther ? (
                    <SkeletonLines
                      rows={2}
                      label={t("web.labour.loadingOther")}
                    />
                  ) : null}
                  {otherIssue ? (
                    <p role="status">
                      {failed(otherIssue)}{" "}
                      {online ? (
                        <TryAgain
                          busy={loadingOther}
                          onClick={() => void loadOther()}
                        />
                      ) : null}
                    </p>
                  ) : null}
                  {edit && other && !loadingOther ? (
                    <Button
                      onClick={() =>
                        setDraft({
                          kind: "other",
                          category: { key: null, name: "", retired: false },
                        })
                      }
                    >
                      {t("web.labour.addCategory")}
                    </Button>
                  ) : null}
                </section>
              ) : null}
              {admin ? (
                <section>
                  <h2 className="hum-type-title-section">{openTitle()}</h2>
                  <p>
                    {t(
                      data.setting.labour_cost_open
                        ? "web.labour.visibilityOn"
                        : "web.labour.visibilityOff",
                    )}
                  </p>
                  {edit ? (
                    <Button
                      onClick={() =>
                        setDraft({
                          kind: "visibility",
                          open: data.setting.labour_cost_open,
                        })
                      }
                    >
                      {t("web.labour.editVisibility")}
                    </Button>
                  ) : null}
                </section>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
      {data && draft?.kind === "export" && exportOpen ? (
        <TimeSheetExportDialog
          initial={draft.scope}
          data={data}
          siteName={site.name}
          siteId={site.id}
          online={online}
          available={exports.available && exports.pressable}
          locale={locale}
          onClose={() => closeExport("trigger")}
          onSubmit={(selection) => {
            if (exports.start(selection)) closeExport("press");
          }}
          onRefused={exports.loseAccess}
          onDirty={setDirty}
        />
      ) : data && draft && draft.kind !== "export" && admin ? (
        <LabourDialog
          initial={draft}
          data={data}
          siteName={site.name}
          siteId={site.id}
          other={other}
          signal={scopeRef.current?.signal}
          online={online}
          ready={draft.kind === "other" ? !loadingOther : !loading}
          onClose={() => setDraft(null)}
          onSaved={(value) => {
            loadVersion.current++;
            setLoading(false);
            setLoadIssue(null);
            setSaved(value);
          }}
          onOtherSaved={(value) => {
            otherLoadVersion.current++;
            setLoadingOther(false);
            setOtherIssue(null);
            setOther(value);
          }}
          onRefused={refusal}
          reload={draft.kind === "other" ? loadOther : reload}
          onDirty={setDirty}
        />
      ) : null}
    </section>
  );
}

function LabourDialog({
  initial,
  data,
  other,
  siteName,
  siteId,
  signal,
  online,
  ready,
  onClose,
  onSaved,
  onOtherSaved,
  onRefused,
  reload,
  onDirty,
}: {
  initial: Exclude<Draft, { kind: "export" }>;
  data: SiteLabour;
  siteName: string;
  other: OtherCostCategories | null;
  siteId: string;
  signal: AbortSignal | undefined;
  online: boolean;
  ready: boolean;
  onClose: () => void;
  onSaved: (data: SiteLabour) => void;
  onOtherSaved: (data: OtherCostCategories) => void;
  onRefused: (code: string) => void;
  reload: () => Promise<boolean>;
  onDirty: (dirty: boolean) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const dirty = draftChanged(initial, draft);
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const [openedSnapshot] = useState(() => ({ setting: data.setting, other }));
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const [reloadFailed, setReloadFailed] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const today = dayIn(data.time_zone, new Date());
  const stale =
    issue === "labour_changed" || issue === "other_cost_categories_changed";
  async function submit() {
    if (!online || !ready || !signal || pending.current || stale) return;
    setIssue("");
    pending.current = true;
    setBusy(true);
    try {
      if (draft.kind === "other") {
        if (!openedSnapshot.other) return;
        const category = draft.category;
        const categories = openedSnapshot.other.categories.map((row) =>
          row.key === category.key ? category : categoryInput(row),
        );
        if (category.key === null) categories.push(category);
        const input = parseOtherCostCategoriesInput({
          version: openedSnapshot.other.version,
          categories,
        });
        if (!input || !category.name.trim()) {
          setIssue("invalid");
          return;
        }
        const result = await api.saveOther(siteId, input, signal);
        if (signal.aborted || !mounted.current) return;
        if (!result.ok) {
          fail(errorCode(result.error));
          return;
        }
        onOtherSaved(result.value);
      } else {
        let result: Awaited<ReturnType<typeof api.save>>;
        if (draft.kind === "rate") {
          const input = parseLabourRateInput({
            target: draft.target,
            rate: draft.clear ? null : draft.rate.trim(),
            from: draft.from,
          });
          if (!input) {
            setIssue("rate");
            return;
          }
          if (input.from < dayIn(data.time_zone, new Date())) {
            setIssue("labour_rate_backdated");
            return;
          }
          result = await api.rate(siteId, input, signal);
        } else {
          const input = parseLabourSettingInput(
            labourInput(
              openedSnapshot.setting,
              draft.kind === "time"
                ? { category: draft.category }
                : { open: draft.open },
            ),
          );
          if (
            !input ||
            (draft.kind === "time" && !draft.category.name.trim())
          ) {
            setIssue("invalid");
            return;
          }
          result = await api.save(siteId, input, signal);
        }
        if (signal.aborted || !mounted.current) return;
        if (!result.ok) {
          fail(errorCode(result.error));
          return;
        }
        onSaved(result.value);
      }
      onClose();
    } finally {
      pending.current = false;
      if (!signal.aborted && mounted.current) setBusy(false);
    }
  }

  function fail(code: string) {
    setIssue(code);
    onRefused(code);
  }

  let heading: string;
  let intro = siteName;
  let body: ReactNode;
  switch (draft.kind) {
    case "rate":
      heading = t("web.labour.changeRate", { name: draft.name });
      body = (
        <>
          <div className="labour-fields">
            <Field name={t("web.labour.newRate", { currency: data.currency })}>
              <input
                className="hum-input"
                inputMode="decimal"
                value={draft.rate}
                disabled={draft.clear}
                onChange={(e) => setDraft({ ...draft, rate: e.target.value })}
              />
            </Field>
            <Field name={t("web.labour.appliesFrom")}>
              <input
                className="hum-input"
                type="date"
                min={today}
                value={draft.from}
                onChange={(e) => setDraft({ ...draft, from: e.target.value })}
              />
            </Field>
          </div>
          <label className="labour-check">
            <input
              type="checkbox"
              checked={draft.clear}
              onChange={(e) => setDraft({ ...draft, clear: e.target.checked })}
            />
            {t(
              draft.target.kind === "person"
                ? "web.labour.useDefault"
                : "web.labour.clearDefault",
            )}
          </label>
          <p className="labour-note">
            <Icon id="lock" size={16} />
            {fixed()}
          </p>
        </>
      );
      break;
    case "time":
    case "other": {
      const category = draft.category;
      heading =
        category.key === null
          ? t("web.labour.addCategory")
          : t("web.labour.editCategory", { name: category.name });
      intro =
        draft.kind === "other" ? otherTitle() : t("web.labour.timeCategories");
      const patch = (
        fields: Partial<Pick<TimeCategoryInput, "name" | "retired">>,
      ) => {
        if (draft.kind === "time") {
          setDraft({ ...draft, category: { ...draft.category, ...fields } });
        } else {
          setDraft({ ...draft, category: { ...draft.category, ...fields } });
        }
      };
      body = (
        <>
          <Field name={t("web.labour.categoryName")}>
            <input
              className="hum-input"
              value={category.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </Field>
          {draft.kind === "time" ? (
            <Field name={t("web.labour.multiplier")}>
              <input
                className="hum-input"
                inputMode="decimal"
                value={draft.category.multiplier}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    category: { ...draft.category, multiplier: e.target.value },
                  })
                }
              />
            </Field>
          ) : null}
          {category.key &&
          (draft.kind === "other" || category.key !== NORMAL_CATEGORY) ? (
            <label className="labour-check">
              <input
                type="checkbox"
                checked={category.retired}
                onChange={(e) => patch({ retired: e.target.checked })}
              />
              {t("web.labour.retire")}
            </label>
          ) : null}
        </>
      );
      break;
    }
    case "visibility":
      heading = openTitle();
      body = (
        <>
          <label className="labour-check">
            <input
              type="checkbox"
              checked={draft.open}
              onChange={(e) => setDraft({ ...draft, open: e.target.checked })}
            />
            {openLabel()}
          </label>
          <p>
            {t(
              draft.open
                ? "web.labour.visibilityOn"
                : "web.labour.visibilityOff",
            )}
          </p>
        </>
      );
      break;
  }

  const note = !online
    ? offline()
    : stale
      ? t(reloadFailed ? "web.labour.reloadFailed" : "web.labour.stale")
      : issue === "rate"
        ? t("web.labour.rateInvalid")
        : issue
          ? failed(issue)
          : "";
  const action = t(
    draft.kind === "rate" ? "web.labour.saveRate" : "web.labour.save",
  );
  return (
    <Modal
      width={480}
      title={heading}
      intro={intro}
      busy={busy}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      body={
        <fieldset
          className="labour-form"
          disabled={busy || !online || !ready || stale}
        >
          {body}
        </fieldset>
      }
      note={note}
      actions={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t("web.labour.cancel")}
          </Button>
          {stale ? (
            <Button
              disabled={busy || !online || !ready}
              onClick={() => {
                setBusy(true);
                void reload().then((ok) => {
                  if (signal?.aborted) return;
                  if (ok) onClose();
                  else {
                    setBusy(false);
                    setReloadFailed(true);
                  }
                });
              }}
            >
              {t("web.labour.reload")}
            </Button>
          ) : (
            <button
              className="hum-btn hum-btn--primary"
              type="submit"
              disabled={busy || !online || !ready}
            >
              {busy ? t("web.labour.working") : action}
            </button>
          )}
        </>
      }
    />
  );
}

function TimeSheetExportDialog({
  initial,
  data,
  siteName,
  siteId,
  online,
  available,
  locale,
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
  locale: string;
  onClose: () => void;
  onSubmit: (selection: TimeSheetSelection) => void;
  onRefused: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const [selection, select] = useState(initial);
  const dirty = draftChanged(initial, selection);
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const { from, to, people } = selection;
  const person =
    people === "everyone" ? null : people.length === 1 ? people[0] : undefined;
  const periodValid = validPeriod(selection);
  const countKey = JSON.stringify([from, to, person]);
  const [answer, putAnswer] = useState<{
    key: string;
    count: number | null;
  } | null>(null);
  const count = answer?.key === countKey ? answer.count : "counting";
  const hasCount = typeof count === "number";
  const canCount = periodValid && person !== undefined;
  const large = hasCount && count > 5000;
  const canPress = online && available && canCount && hasCount && count > 0;
  const peopleFocus = useRef<HTMLSelectElement>(null);
  const cancelFocus = useRef<HTMLButtonElement>(null);
  const primaryFocused = useRef(false);
  const selectedLabel = people === "everyone" ? "" : people.join(",");
  const rosterContainsPick =
    people === "everyone" ||
    (people.length === 1 &&
      data.people.some((row) => row.person_id === people[0]));

  useEffect(() => {
    peopleFocus.current?.focus();
  }, []);
  useLayoutEffect(() => {
    if (!online && primaryFocused.current) cancelFocus.current?.focus();
  }, [online]);
  useEffect(() => {
    if (!online || !canCount || person === undefined || hasCount) return;
    const controller = new AbortController();
    const retry = setTimeout(() => {
      void api
        .timeSheetCount(siteId, { from, to, person }, controller.signal)
        .then((result) => {
          if (controller.signal.aborted) return;
          if (!result.ok && announcesLostAccess(errorCode(result.error))) {
            onRefused();
            return;
          }
          putAnswer({ key: countKey, count: result.ok ? result.value : null });
        });
    }, 300);
    return () => {
      clearTimeout(retry);
      controller.abort();
    };
  }, [
    canCount,
    online,
    hasCount,
    countKey,
    from,
    to,
    person,
    siteId,
    onRefused,
  ]);

  const note = !online
    ? t("web.labour.exportNeedsConnection")
    : !periodValid
      ? t("web.labour.periodInvalid")
      : count === 0
        ? t("web.labour.emptyExport")
        : canCount && count === "counting"
          ? t("web.labour.exportCountingNote")
          : count === null
            ? t("web.labour.tryAgain")
            : "";
  const button = large
    ? t("web.labour.exportPrepareEntries", {
        entries: count.toLocaleString(locale),
      })
    : exportAction(count ?? "counting").label;

  return (
    <Modal
      width={480}
      title={exportTitle()}
      intro=""
      busy={false}
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        if (canPress) onSubmit(selection);
      }}
      body={
        <fieldset className="labour-form">
          <Field name={t("web.labour.people")}>
            <select
              ref={peopleFocus}
              className="hum-input"
              value={selectedLabel}
              onChange={(event) => {
                const pick = event.target.value;
                if (pick !== selectedLabel) {
                  putAnswer(null);
                  select({ ...selection, people: pick ? [pick] : "everyone" });
                }
              }}
            >
              <option value="">
                {t("web.labour.everyone", {
                  site: siteName,
                  count: data.people.length,
                })}
              </option>
              {!rosterContainsPick ? (
                <option value={selectedLabel}>
                  {t("web.labour.peopleCount", { count: people.length })}
                </option>
              ) : null}
              {data.people.map((row) => (
                <option key={row.person_id} value={row.person_id}>
                  {row.name}
                </option>
              ))}
            </select>
          </Field>
          <fieldset className="labour-period">
            <legend>{t("web.labour.period")}</legend>
            <div className="labour-fields">
              <Field name={t("web.labour.from")}>
                <input
                  className="hum-input"
                  type="date"
                  max={to || undefined}
                  value={from}
                  onChange={(event) => {
                    putAnswer(null);
                    select({ ...selection, from: event.target.value });
                  }}
                />
              </Field>
              <Field name={t("web.labour.through")}>
                <input
                  className="hum-input"
                  type="date"
                  min={from || undefined}
                  value={to}
                  onChange={(event) => {
                    putAnswer(null);
                    select({ ...selection, to: event.target.value });
                  }}
                />
              </Field>
            </div>
          </fieldset>
          <p className="labour-note">
            <Icon id="receipt" size={16} />
            {t(large ? "web.labour.exportLargeHelp" : "web.labour.csvHelp")}
          </p>
        </fieldset>
      }
      note={note}
      actions={
        <>
          <button
            ref={cancelFocus}
            className="hum-btn hum-btn--secondary"
            type="button"
            onClick={onClose}
          >
            {t("web.labour.cancel")}
          </button>
          {online ? (
            <button
              className="hum-btn hum-btn--primary"
              type="submit"
              disabled={!canPress}
              onFocus={() => {
                primaryFocused.current = true;
              }}
              onBlur={(event) => {
                if (event.relatedTarget) primaryFocused.current = false;
              }}
            >
              {button}
            </button>
          ) : null}
        </>
      }
    />
  );
}
