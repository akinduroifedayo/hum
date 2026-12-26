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
  type ComponentProps,
  type FocusEventHandler,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Checkbox } from "@/checkbox.tsx";
import { DateField } from "@/date-field.tsx";
import { Modal, Row } from "../asset-types/TypeDialogs.tsx";
import { createLabourApi, type SiteLabour } from "../labour-api.ts";
import {
  announcesLostAccess,
  calendarWeekEnding,
  categoryInput,
  draftChanged,
  errorCode,
  labourInput,
  labourPermissions,
  personRates,
  rateDates,
  rosterRole,
  type WrongField,
  wrongField,
} from "../labour-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { SectionMenu } from "../shell/SectionMenu.tsx";
import {
  LoadFailed,
  OfflineNote,
  SkeletonLines,
  TryAgain,
} from "../shell/States.tsx";
import { copy } from "../shell-model.ts";
import { SettingsTray } from "../sites/SitesPage.tsx";
import { sitesCopy } from "../sites-copy.ts";
import { firstLoadView, loadFailureBody } from "../states-model.ts";
import type { TimeSheetSelection } from "../time-sheet-export-api.ts";
import { exportAnnouncement } from "../time-sheet-export-model.ts";
import { TimeSheetExportDialog } from "./TimeSheetExportDialog.tsx";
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
      aria-label={
        label && typeof children === "string" ? `${children}, ${label}` : label
      }
    >
      {children}
    </button>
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

export function LabourSettingsPage({
  session,
  exports,
  narrow,
  online,
  locale,
  onManage,
  settingsTray,
  onDirty,
  onAccessChange,
}: {
  session: Session;
  exports: TimeSheetExports;
  narrow: boolean;
  online: boolean;
  locale: string;
  onManage: () => void;
  settingsTray?: Omit<
    ComponentProps<typeof SettingsTray>,
    "current" | "onClose"
  >;
  /** An open edit or export with changed values; the Shell asks before leaving (#669). */
  onDirty: (dirty: boolean) => void;
  onAccessChange: () => void;
}) {
  const site = currentSite(session);
  const [findPerson, setFindPerson] = useState("");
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
    ? data.people
        .filter((person) =>
          [person.name, rosterRole(person)]
            .join(" ")
            .toLocaleLowerCase()
            .includes(findPerson.trim().toLocaleLowerCase()),
        )
        .map((person) => {
          const target = {
            kind: "person",
            person_id: person.person_id,
          } as const;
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
              <span className="labour-secondary">{t("web.labour.noRate")}</span>
            ) : (
              <>
                <span className="labour-figures">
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
                  <dd className="labour-figures">{from}</dd>
                </div>
                <div className="labour-rate-card-next">
                  <dt>{t("web.labour.next")}</dt>
                  <dd className="labour-figures">{upcoming}</dd>
                </div>
              </dl>
            </li>
          ) : (
            <tr key={person.person_id}>
              <th scope="row">{person.name}</th>
              <td>{role}</td>
              <td>{rate}</td>
              <td className="labour-figures">{from}</td>
              <td className="labour-figures">{upcoming}</td>
              {action ? <td>{action}</td> : null}
            </tr>
          );
        })
    : [];

  const drawerId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const closeDrawer = () => {
    setDrawerOpen(false);
    trigger.current?.focus();
  };
  const hasTray = !!settingsTray;
  useLayoutEffect(() => {
    if (!hasTray) setDrawerOpen(false);
    else if (drawerOpen) drawer.current?.querySelector("button")?.focus();
  }, [hasTray, drawerOpen]);

  const sheet = (
    <section className="shell-sheet labour-sheet">
      <header className="sheet-head">
        {settingsTray ? (
          <button
            ref={trigger}
            type="button"
            className="hum-btn hum-btn--secondary sites-tray-button"
            aria-label={sitesCopy.openSettingsTray}
            aria-expanded={drawerOpen}
            aria-controls={drawerOpen ? drawerId : undefined}
            onClick={() => setDrawerOpen(true)}
          >
            <Icon id="sidebar" size={16} />
          </button>
        ) : null}
        <ol className="sheet-crumbs is-chevron at-crumbs">
          <li>
            <button type="button" className="at-crumb" onClick={onManage}>
              {copy.manage}
            </button>
          </li>
          <li aria-current="page">{title()}</li>
        </ol>
        <SectionMenu scope=".labour-sheet" headings=".labour-columns h2" />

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
        <div className="labour-title">
          <h1 className="hum-type-title-page" tabIndex={-1} ref={heading}>
            {title()}
          </h1>
          <p className="labour-secondary">
            {t("web.labour.siteCurrency", {
              site: site.name,
              currency: currencyLabel(data?.currency ?? site.currency, locale),
            })}
          </p>
        </div>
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
        {data && !online ? (
          <OfflineNote body={t("web.labour.offlineBody")} />
        ) : null}
        {data && loadIssue ? (
          <p className="labour-issue" role="status">
            {failed(loadIssue)}{" "}
            {online ? (
              <TryAgain onClick={() => void reload()} busy={loading} />
            ) : null}
          </p>
        ) : null}
        {firstView === "failed" ? (
          <div className="form-panel">
            <LoadFailed
              title={t("web.labour.loadFailedTitle")}
              body={
                loadFailureBody(online) === "offline"
                  ? t("web.labour.offlineBody")
                  : failed(loadIssue ?? "")
              }
              offline={!online}
              onRetry={online ? () => void reload() : undefined}
              busy={loading}
            />
          </div>
        ) : firstView === "skeleton" ? (
          <section className="form-panel">
            <h2>{t("web.labour.rates")}</h2>
            <SkeletonLines label={t("web.labour.loadingLabel")} />
          </section>
        ) : null}
        {data ? (
          <div className="labour-columns settings-page is-wide">
            <section className="form-panel">
              <div className="form-panel-head">
                <h2>{t("web.labour.rates")}</h2>
                <p className="labour-figures">
                  {t("web.labour.peopleCount", { count: rateRows.length })}
                </p>
              </div>
              {data.people.length > 0 && (
                <input
                  className="hum-input labour-search"
                  type="search"
                  placeholder={t("web.labour.find")}
                  aria-label={t("web.labour.find")}
                  value={findPerson}
                  onChange={(e) => setFindPerson(e.target.value)}
                />
              )}
              {rateRows.length === 0 && data.people.length > 0 ? (
                <p className="labour-none" role="status">
                  {t("web.labour.noMatch")}
                </p>
              ) : data.people.length === 0 ? (
                <p className="labour-none">{t("web.labour.noPeople")}</p>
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
              {(["site_default", "guest_default"] as const).map((kind) => {
                const target = { kind };
                const { current, next } = rateDates(data.rates, target, today);
                const name =
                  kind === "site_default" ? defaultRate() : guestDefault();
                return (
                  <div key={kind} className="ai-row">
                    <div className="ai-row-text">
                      <h3 className="ai-row-label">{name}</h3>
                      <p className="ai-row-detail labour-figures">
                        {current?.rate != null
                          ? t("web.labour.scheduled", {
                              rate: money(current.rate),
                              date: date(current.from),
                            })
                          : t("web.labour.unset")}
                      </p>
                      {next ? (
                        <p className="ai-row-detail labour-figures">
                          {t("web.labour.defaultNext", {
                            change: scheduled(next),
                          })}
                        </p>
                      ) : null}
                    </div>
                    {edit ? (
                      <div className="ai-lane">
                        <Button
                          label={t("web.labour.changeRate", { name })}
                          onClick={() =>
                            onRate(target, name, current?.rate ?? null)
                          }
                        >
                          {t("web.labour.edit")}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </section>
            <div className="labour-settings">
              <section className="form-panel">
                <h2>{t("web.labour.timeCategories")}</h2>
                <ul className="labour-list">
                  {data.setting.categories.map((row) => (
                    <li key={row.key}>
                      <Icon id="clock" size={16} />
                      <span className="labour-name">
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
                      <span className="labour-figures">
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
                <section className="form-panel">
                  <h2>{otherTitle()}</h2>
                  {other ? (
                    <ul className="labour-list">
                      {other.categories.map((row) => (
                        <li key={row.key}>
                          <span className="labour-name">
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
                    <p className="labour-text" role="status">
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
                <section className="form-panel">
                  <h2>{openTitle()}</h2>
                  <p className="labour-text">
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
          admin={admin}
          locale={locale}
          narrow={narrow}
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

  return (
    <>
      {settingsTray ? (
        <div
          className={`tray-scrim${drawerOpen ? " is-open" : ""}`}
          aria-hidden="true"
          onClick={closeDrawer}
        />
      ) : null}
      {settingsTray && drawerOpen ? (
        <aside
          ref={drawer}
          id={drawerId}
          className="shell-tray settings-tray is-drawer is-open"
          aria-label={sitesCopy.settings}
          onKeyDown={(event) => {
            if (event.key === "Escape") closeDrawer();
          }}
        >
          <SettingsTray
            {...settingsTray}
            current="labour"
            onClose={closeDrawer}
          />
        </aside>
      ) : null}
      {sheet}
    </>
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
  const locked = busy || !online || !ready || stale;
  const wrong = draft.kind === "visibility" ? null : wrongField(issue, draft);
  /** The sentence for a field the last answer was about. */
  const fault = (field: WrongField) =>
    wrong !== field
      ? null
      : issue === "rate"
        ? t("web.labour.rateInvalid")
        : failed(issue);
  /** A changed answer is no longer the one that was refused. */
  const change = (next: typeof draft) => {
    setDraft(next);
    if (wrong) setIssue("");
  };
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
            <Row
              label={t("web.labour.newRate", { currency: data.currency })}
              error={fault("rate")}
            >
              {(control) => (
                <input
                  {...control}
                  className="hum-input"
                  inputMode="decimal"
                  value={draft.rate}
                  disabled={draft.clear}
                  onChange={(e) => change({ ...draft, rate: e.target.value })}
                />
              )}
            </Row>
            <Row label={t("web.labour.appliesFrom")} error={fault("from")}>
              {(control) => (
                <DateField
                  {...control}
                  min={today}
                  today={today}
                  value={draft.from}
                  disabled={locked}
                  onChange={(e) => change({ ...draft, from: e.target.value })}
                />
              )}
            </Row>
          </div>
          <Checkbox
            isSelected={draft.clear}
            onChange={(on) => change({ ...draft, clear: on })}
          >
            {t(
              draft.target.kind === "person"
                ? "web.labour.useDefault"
                : "web.labour.clearDefault",
            )}
          </Checkbox>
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
          change({ ...draft, category: { ...draft.category, ...fields } });
        } else {
          change({ ...draft, category: { ...draft.category, ...fields } });
        }
      };
      body = (
        <>
          <Row label={t("web.labour.categoryName")} error={fault("name")}>
            {(control) => (
              <input
                {...control}
                className="hum-input"
                value={category.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            )}
          </Row>
          {draft.kind === "time" ? (
            <Row label={t("web.labour.multiplier")} error={fault("multiplier")}>
              {(control) => (
                <input
                  {...control}
                  className="hum-input labour-number"
                  inputMode="decimal"
                  value={draft.category.multiplier}
                  onChange={(e) =>
                    change({
                      ...draft,
                      category: {
                        ...draft.category,
                        multiplier: e.target.value,
                      },
                    })
                  }
                />
              )}
            </Row>
          ) : null}
          {category.key &&
          (draft.kind === "other" || category.key !== NORMAL_CATEGORY) ? (
            <Checkbox
              isSelected={category.retired}
              onChange={(on) => patch({ retired: on })}
            >
              {t("web.labour.retire")}
            </Checkbox>
          ) : null}
        </>
      );
      break;
    }
    case "visibility":
      heading = openTitle();
      body = (
        <>
          <Checkbox
            isSelected={draft.open}
            onChange={(on) => setDraft({ ...draft, open: on })}
          >
            {openLabel()}
          </Checkbox>
          <p className="labour-text">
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
      : issue && !wrong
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
        <fieldset className="labour-form" disabled={locked}>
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
              aria-busy={busy || undefined}
              disabled={busy || !online || !ready}
            >
              {busy ? (
                <>
                  <span className="hum-spinner" aria-hidden="true" />
                  {t("web.labour.working")}
                </>
              ) : (
                action
              )}
            </button>
          )}
        </>
      }
    />
  );
}
