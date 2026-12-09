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
import { saveFile } from "../audit/useAuditExport.ts";
import {
  createLabourApi,
  type SiteLabour,
  type TimeSheetScope,
} from "../labour-api.ts";
import {
  calendarWeekEnding,
  categoryInput,
  type ExportCount,
  exportAction,
  labourInput,
  labourPermissions,
  personRates,
  rateDates,
  rosterRole,
  validPeriod,
} from "../labour-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { copy } from "../shell-model.ts";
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
  | { kind: "export"; scope: TimeSheetScope };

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
  narrow,
  online,
  locale,
  onManage,
  onAccessChange,
}: {
  session: Session;
  narrow: boolean;
  online: boolean;
  locale: string;
  onManage: () => void;
  onAccessChange: () => void;
}) {
  const site = currentSite(session);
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
  const today = data ? dayIn(data.time_zone, new Date()) : "";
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
        {data && permissions.export ? (
          <Button
            onClick={() =>
              setDraft({
                kind: "export",
                scope: {
                  from: calendarWeekEnding(today),
                  to: today,
                  person: null,
                },
              })
            }
          >
            <Icon id="download" size={16} />
            {exportTitle()}
          </Button>
        ) : null}
      </header>
      <div className="labour-body">
        <h1 className="hum-type-title-page">{title()}</h1>
        <p className="labour-secondary">
          {t("web.labour.siteCurrency", {
            site: site.name,
            currency: currencyLabel(data?.currency ?? site.currency, locale),
          })}
        </p>
        {!online ? <p role="status">{offline()}</p> : null}
        {loadIssue ? (
          <p role="status">
            {failed(loadIssue)}{" "}
            {online ? (
              <Button onClick={() => void reload()} disabled={loading}>
                {t("web.labour.retry")}
              </Button>
            ) : null}
          </p>
        ) : null}
        {!data && loading ? (
          <p role="status">{t("web.labour.loading")}</p>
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
                    <p role="status">{t("web.labour.loading")}</p>
                  ) : null}
                  {otherIssue ? (
                    <p role="status">
                      {failed(otherIssue)}{" "}
                      {online ? (
                        <Button
                          disabled={loadingOther}
                          onClick={() => void loadOther()}
                        >
                          {t("web.labour.retry")}
                        </Button>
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
      {draft && data && (draft.kind === "export" || admin) ? (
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
}: {
  initial: Draft;
  data: SiteLabour;
  other: OtherCostCategories | null;
  siteName: string;
  siteId: string;
  signal: AbortSignal | undefined;
  online: boolean;
  ready: boolean;
  onClose: () => void;
  onSaved: (data: SiteLabour) => void;
  onOtherSaved: (data: OtherCostCategories) => void;
  onRefused: (code: string) => void;
  reload: () => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(initial);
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
  const exportScope = draft.kind === "export" ? draft.scope : null;
  const [count, setCount] = useState<ExportCount>(null);
  // Count the scope's entries before export; a later scope's answer wins.
  useEffect(() => {
    if (!exportScope || !online || !validPeriod(exportScope)) {
      setCount(null);
      return;
    }
    const controller = new AbortController();
    setIssue((was) => (was === "empty" ? "" : was));
    setCount("counting");
    void api
      .timeSheetCount(siteId, exportScope, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted)
          setCount(result.ok ? result.value : null);
      });
    return () => controller.abort();
  }, [exportScope, online, siteId]);
  const exporting = exportAction(count);

  async function submit() {
    if (!online || !ready || !signal || pending.current || stale) return;
    setIssue("");
    pending.current = true;
    setBusy(true);
    try {
      if (draft.kind === "export") {
        if (!validPeriod(draft.scope)) {
          setIssue("period");
          return;
        }
        const result = await api.timeSheet(siteId, draft.scope, signal);
        if (signal.aborted || !mounted.current) return;
        if (!result.ok) {
          fail(errorCode(result.error));
          return;
        }
        if (result.value.empty) {
          setIssue("empty");
          return;
        }
        saveFile(result.value);
      } else if (draft.kind === "other") {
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
    case "export":
      heading = exportTitle();
      body = (
        <>
          <Field name={t("web.labour.people")}>
            <select
              className="hum-input"
              value={draft.scope.person ?? ""}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  scope: { ...draft.scope, person: e.target.value || null },
                })
              }
            >
              <option value="">
                {t("web.labour.everyone", {
                  site: siteName,
                  count: data.people.length,
                })}
              </option>
              {data.people.map((person) => (
                <option key={person.person_id} value={person.person_id}>
                  {person.name}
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
                  max={draft.scope.to || undefined}
                  value={draft.scope.from}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      scope: { ...draft.scope, from: e.target.value },
                    })
                  }
                />
              </Field>
              <Field name={t("web.labour.through")}>
                <input
                  className="hum-input"
                  type="date"
                  min={draft.scope.from || undefined}
                  value={draft.scope.to}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      scope: { ...draft.scope, to: e.target.value },
                    })
                  }
                />
              </Field>
            </div>
          </fieldset>
          <p className="labour-note">
            <Icon id="receipt" size={16} />
            {t("web.labour.csvHelp")}
          </p>
        </>
      );
      break;
  }

  const note = !online
    ? offline()
    : stale
      ? t(reloadFailed ? "web.labour.reloadFailed" : "web.labour.stale")
      : issue === "period"
        ? t("web.labour.periodInvalid")
        : issue === "empty" || (draft.kind === "export" && exporting.empty)
          ? t("web.labour.emptyExport")
          : issue === "rate"
            ? t("web.labour.rateInvalid")
            : issue
              ? failed(issue)
              : "";
  const action =
    draft.kind === "export"
      ? exporting.label
      : draft.kind === "rate"
        ? t("web.labour.saveRate")
        : t("web.labour.save");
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
              disabled={
                busy ||
                !online ||
                !ready ||
                (draft.kind === "export" && exporting.empty)
              }
            >
              {busy ? t("web.labour.working") : action}
            </button>
          )}
        </>
      }
    />
  );
}
