import { t } from "@hum/i18n/web";
import {
  formatMinor,
  MAX_PURCHASE_UNITS,
  type PurchaseAction,
  type PurchaseClient,
  type PurchaseComment,
  type PurchaseDraft,
  type PurchaseEntry,
  type PurchaseFixturePort,
  type PurchaseOrderRecord,
  type PurchaseQuote,
  type PurchaseRole,
  purchaseBasis,
  purchaseWrites,
  type Session,
  purchaseCopy as w,
} from "@hum/session";
import { useEffect, useId, useMemo, useReducer, useRef, useState } from "react";
import { Checkbox } from "@/checkbox.tsx";
import { RadioChoice, RadioDot, RadioGroup } from "@/radio.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { ActivityKindSelect } from "./audit/RecordActivity.tsx";
import { auditCopy } from "./audit-copy.ts";
import { PurchaseBadge } from "./PurchaseBadge.tsx";
import { Dock } from "./shell/Dock.tsx";
import { Icon } from "./shell/Icon.tsx";
import { StatusBar } from "./shell/StatusBar.tsx";
import { layoutFor, navFor } from "./shell-model.ts";
import "./parts-catalogue.css";
import "./audit.css";
import "./parts/vendor-offers.css";
import "./purchases.css";

const link = "purchase-link";
const secondary = "hum-btn hum-btn--secondary";
const price = (value: string | null) =>
  value == null ? w.unknown : `$${value}`;
const stateLabel = (state: PurchaseEntry["status"]) =>
  state === "pending" ? t("web.purchases.needsApproval") : w[state];
const code = (row: PurchaseEntry) => row.orderId ?? row.id;
// The isolated purchasing fixture calculates offers from this site calendar day.
const fixtureDay = "2026-12-16";
const siteDate = (date: string | null) =>
  date
    ? new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
        dateStyle: "medium",
        timeZone: "UTC",
      })
    : w.unknown;
const leadEstimate = (date: string | null) => {
  if (!date) return w.unknown;
  const days = (Date.parse(date) - Date.parse(fixtureDay)) / 86_400_000;
  return days >= 0 ? t("web.purchases.leadDays", { count: days }) : w.unknown;
};
function values(quote: PurchaseQuote | PurchaseOrderRecord) {
  const q = quote.terms;
  const renderPrice = (value: string | null) =>
    value !== null && "currency" in quote
      ? `${value} ${quote.currency}`
      : price(value);
  return {
    vendor: quote.vendor,
    packs: purchaseBasis(q),
    units: String(q.stock_units),
    packPrice: renderPrice(q.pack_price),
    unitPrice:
      (q.unit_price && !q.unit_price_exact ? "≈ " : "") +
      renderPrice(q.unit_price),
    expected: siteDate(q.expected_date),
    lead:
      "lead_days" in quote
        ? quote.lead_days === null
          ? w.unknown
          : t("web.purchases.leadDays", { count: quote.lead_days })
        : leadEstimate(q.expected_date),
    total: renderPrice(q.total_cost),
  };
}

export function PurchaseSummaryTerms({
  quote,
  destination,
}: {
  quote: PurchaseOrderRecord;
  destination: { label: string; value: string };
}) {
  const value = values(quote);
  const units = quote.part_unit
    ? `${value.units} ${quote.part_unit}`
    : value.units;
  const group = (title: string, rows: [string, string][]) => (
    <section>
      <h3 className="hum-type-title-section">{title}</h3>
      <dl>
        {rows.map(([label, text]) => (
          <div className="purchase-term-row" key={label}>
            <dt>{label}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
  return (
    <div className="purchase-facts">
      {group(t("web.purchases.pricing"), [
        [quote.destination ? w.units : w.stockUnits, units],
        [quote.terms.packs != null ? w.packs : w.basis, value.packs],
        [w.packPrice, value.packPrice],
        [w.unitPrice, value.unitPrice],
      ])}
      {group(t("web.purchases.deliveryTerms"), [
        [w.vendor, value.vendor],
        [destination.label, destination.value],
        [t("web.purchases.leadEstimate"), value.lead],
        [w.expected, value.expected],
      ])}
    </div>
  );
}
export function PurchaseRecordTerms({
  quote,
  approved,
}: {
  quote: PurchaseQuote | PurchaseOrderRecord;
  approved?: PurchaseQuote | PurchaseOrderRecord | null;
}) {
  const current = values(quote);
  const previous = approved && values(approved);
  const names: Record<keyof typeof current, string> = {
    vendor: w.vendor,
    packs:
      quote.terms.packs != null && (!approved || approved.terms.packs != null)
        ? w.packs
        : w.basis,
    units: w.stockUnits,
    packPrice: w.packPrice,
    unitPrice: w.unitPrice,
    expected: w.expected,
    lead: t("web.purchases.leadEstimate"),
    total: w.total,
  };
  return (
    <>
      <section className="purchase-terms-section">
        <h2 className="hum-type-title-section">{w.terms}</h2>
        <div className={`purchase-terms${previous ? " compare" : ""}`}>
          {previous && (
            <div
              className="purchase-term-row purchase-term-head"
              aria-hidden="true"
            >
              <span />
              <span>{w.approved}</span>
              <span>{w.proposed}</span>
            </div>
          )}
          <dl>
            {(Object.keys(names) as (keyof typeof current)[]).map((key) => {
              const changed = previous && previous[key] !== current[key];
              const numberClass =
                key === "vendor" ||
                key === "expected" ||
                (key === "packs" && names.packs === w.basis)
                  ? undefined
                  : "part-vendors-number";
              return (
                <div
                  className="purchase-term-row"
                  key={key}
                  data-changed={changed || undefined}
                >
                  <dt>
                    {names[key]}{" "}
                    {changed && (
                      <span className="purchase-changed">{w.changedValue}</span>
                    )}
                  </dt>
                  {previous && (
                    <dd>
                      <span className="purchase-term-label">{w.approved}</span>
                      <span className={numberClass}>{previous[key]}</span>
                    </dd>
                  )}
                  <dd>
                    {previous && (
                      <span className="purchase-term-label">{w.proposed}</span>
                    )}
                    <span className={numberClass}>{current[key]}</span>
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      </section>
      {"projected" in quote && (
        <div className="purchase-line">
          <div>
            <strong>
              {w.projected} · {quote.projected}
            </strong>
            <p className="purchase-projection-detail">
              {w.projectionBreakdown(
                quote.projected - quote.terms.stock_units,
                quote.terms.stock_units,
              )}
            </p>
          </div>
          <span className={quote.excess > 0 ? "purchase-warn" : ""}>
            {w.excess} · {quote.excess}
          </span>
        </div>
      )}
    </>
  );
}

function Reapproval({
  approved,
  quote,
}: {
  approved: PurchaseQuote | null;
  quote: PurchaseQuote;
}) {
  if (!approved) return <p className="purchase-warn">{w.reapproval}</p>;
  const before = approved.terms;
  const after = quote.terms;
  const reasons = [
    before.vendor_id !== after.vendor_id && t("web.purchases.vendorChanged"),
    after.stock_units > before.stock_units && t("web.purchases.unitsIncreased"),
    BigInt(after.total_minor) > BigInt(before.total_minor) &&
      t("web.purchases.costIncreased", {
        amount: price(
          formatMinor(BigInt(after.total_minor) - BigInt(before.total_minor)),
        ),
      }),
    BigInt(after.pack_price.replace(".", "")) * BigInt(before.pack_size) >
      BigInt(before.pack_price.replace(".", "")) * BigInt(after.pack_size) &&
      t("web.purchases.unitCostIncreased"),
  ].filter(Boolean);
  return (
    <p className="purchase-warn">
      {w.reapproval}
      {reasons.length > 0 && <> · {reasons.join(" · ")}</>}
    </p>
  );
}

function Settings({
  client,
  refresh,
}: {
  client: PurchaseClient;
  refresh: () => void;
}) {
  const [limit, setLimit] = useState(client.limit);
  const [manager, setManager] = useState(client.escalation);
  return (
    <details>
      <summary>{w.settings}</summary>
      <div className="purchase-stack">
        <label>
          {w.limit}
          <input
            inputMode="decimal"
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
          />
        </label>
        <small>{w.limitsOff}</small>
        <label>
          {w.escalation}
          <select value={manager} onChange={(e) => setManager(e.target.value)}>
            <option value="">—</option>
            <option value={client.escalation}>{client.escalation}</option>
          </select>
        </label>
        <button
          type="button"
          className="hum-btn"
          disabled={!client.online}
          onClick={() => {
            client.configure(limit, manager);
            refresh();
          }}
        >
          {w.save}
        </button>
      </div>
    </details>
  );
}

function Fields({
  client,
  draft,
  change,
  source,
}: {
  client: PurchaseClient;
  draft: PurchaseDraft;
  change: (draft: PurchaseDraft) => void;
  source?: PurchaseEntry;
}) {
  const amend = !!source;
  const prefix = useId();
  const units = Number(draft.units);
  const unitsValid =
    /^\d+$/.test(draft.units) &&
    Number.isSafeInteger(units) &&
    units > 0 &&
    units <= MAX_PURCHASE_UNITS;
  const jobValid =
    /^(?:\d+)?$/.test(draft.jobUnits) &&
    Number.isSafeInteger(Number(draft.jobUnits)) &&
    Number(draft.jobUnits) <= units;
  const unitsError =
    !unitsValid ||
    !client.preview({ ...draft, date: "", jobUnits: "0" }, source);
  const dateError =
    amend &&
    !!draft.date &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) ||
      !Number.isFinite(Date.parse(draft.date)) ||
      new Date(draft.date).toISOString().slice(0, 10) !== draft.date);
  const fields = [
    { key: "units", label: w.units, invalid: unitsError },
    {
      key: "jobUnits",
      label: `${client.job} · ${w.jobUnits}`,
      invalid: !amend && !jobValid,
    },
  ] as const;
  return (
    <div className="purchase-fields">
      <RadioGroup
        label={w.vendor}
        aria-label={w.vendor}
        name={prefix}
        value={draft.offer}
        onChange={(offer) => change({ ...draft, offer })}
        className="purchase-offers"
        optionsClassName="purchase-offer-list"
      >
        {client.offers.map((o) => (
          <RadioChoice key={o.id} value={o.id} className="purchase-offer">
            {({ isSelected, isFocusVisible }) => (
              <>
                <RadioDot selected={isSelected} focusVisible={isFocusVisible} />
                <span>{o.name}</span>
                {o.preferred && <small>{w.preferred}</small>}
              </>
            )}
          </RadioChoice>
        ))}
      </RadioGroup>
      {fields.map(({ key, label, invalid }) => (
        <div key={key} className="parts-field">
          <label htmlFor={`${prefix}-${key}`}>{label}</label>
          <input
            id={`${prefix}-${key}`}
            inputMode="numeric"
            disabled={key === "jobUnits" && amend}
            value={draft[key]}
            aria-invalid={invalid}
            aria-describedby={invalid ? `${prefix}-${key}-error` : undefined}
            onChange={(e) => change({ ...draft, [key]: e.target.value })}
          />
          {invalid && (
            <p
              id={`${prefix}-${key}-error`}
              className="parts-field-error"
              role="alert"
            >
              {key === "units"
                ? t("web.purchases.invalidUnits")
                : t("web.purchases.invalidJobUnits")}
            </p>
          )}
        </div>
      ))}
      {amend && (
        <div className="parts-field">
          <label htmlFor={`${prefix}-date`}>{w.date}</label>
          <input
            id={`${prefix}-date`}
            type="date"
            value={draft.date}
            aria-invalid={dateError}
            aria-describedby={dateError ? `${prefix}-date-error` : undefined}
            onChange={(e) => change({ ...draft, date: e.target.value })}
          />
          {dateError && (
            <p
              id={`${prefix}-date-error`}
              className="parts-field-error"
              role="alert"
            >
              {w.invalid}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Activity({
  row,
  client,
  refresh,
  writes,
}: {
  row: PurchaseEntry;
  client: PurchaseClient;
  refresh: () => void;
  writes: ReturnType<typeof purchaseWrites>;
}) {
  const [kind, filter] = useState<string | null>(null);
  const [text, write] = useState("");
  const [editing, edit] = useState<string>();
  const [refusal, refuse] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const [thread, setThread] = useState<{
    comments: PurchaseComment[];
    mayComment: boolean;
  }>();
  const [unavailable, setUnavailable] = useState(false);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const online = client.online;
  const persistent = writes.persistentComments;
  useEffect(() => {
    setThread(undefined);
    setUnavailable(false);
    if (!persistent || !row.orderId || !online) return;
    let active = true;
    void writes.orderComments(row).then(
      (value) => {
        if (active) setThread(value);
      },
      () => {
        if (active) setUnavailable(true);
      },
    );
    return () => {
      active = false;
    };
  }, [persistent, row, online, writes, retry]);
  const comments = row.orderId
    ? persistent
      ? online
        ? (thread?.comments ?? [])
        : []
      : client.comments(row)
    : [];
  async function change(
    change: NonNullable<Parameters<typeof writes.orderComments>[1]>,
  ) {
    if (!online || busy) return false;
    setBusy(true);
    try {
      setThread(await writes.orderComments(row, change));
      return true;
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      refuse(
        code === "comment_edit_window"
          ? w.late
          : code === "not_found"
            ? w.denied
            : w.badComment,
      );
      if (code === "not_found") {
        setThread(undefined);
        setUnavailable(true);
      }
      return false;
    } finally {
      setBusy(false);
    }
  }
  const kinds = [
    ...new Set(row.history.map((event) => event.action)),
    ...(row.orderId ? ["comments"] : []),
  ];
  const events = [
    ...(kind === null || kind === "comments" ? comments : []),
    ...row.history.filter((event) => kind === null || event.action === kind),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const restricted = client.role === "Manager" || client.role === "Admin";
  function clear() {
    edit(undefined);
    write("");
    refuse("");
    input.current?.focus();
  }
  async function save() {
    if (!client.online) return;
    if (persistent) {
      const id = refusal === w.late ? undefined : editing;
      if (await change({ body: text, ...(id ? { id } : {}) })) clear();
      return;
    }
    if (client.comment(row, text, refusal === w.late ? undefined : editing))
      clear();
    else {
      refuse(client.notice || w.badComment);
      client.notice = "";
    }
    refresh();
  }
  return (
    <aside className="purchase-activity purchase-stack" aria-label={w.activity}>
      <div className="purchase-activity-head">
        <h2 className="hum-type-title-section">
          {auditCopy.activityCount(row.history.length + comments.length)}
        </h2>
        <div className="audit-activity-head">
          <ActivityKindSelect
            kind={kind}
            kinds={kinds}
            kindName={(value) => (value === "comments" ? w.comments : value)}
            label={(value) =>
              value === null
                ? auditCopy.all
                : value === "comments"
                  ? `${w.comments} · ${comments.length}`
                  : value
            }
            onChange={filter}
          />
        </div>
      </div>
      <div className="purchase-events">
        {persistent && row.orderId && (unavailable || !online) && (
          <p role="status">
            {!online ? w.live : w.denied}
            {online && (
              <button
                type="button"
                className={link}
                onClick={() => setRetry((n) => n + 1)}
              >
                {w.retry}
              </button>
            )}
          </p>
        )}
        {!events.length && (!persistent || !row.orderId || thread) && (
          <p>{w.empty}</p>
        )}
        <ol className="audit-activity">
          {events.map((event) => {
            const time = (
              <time dateTime={event.at}>
                {new Date(event.at).toLocaleString(undefined, {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </time>
            );
            if ("action" in event) {
              const changes = event.termsChange;
              const terms = changes
                ? [
                    [w.vendor, changes.before.vendor, changes.after.vendor],
                    [
                      w.packPrice,
                      price(changes.before.terms.pack_price),
                      price(changes.after.terms.pack_price),
                    ],
                    [
                      w.unitPrice,
                      values(changes.before).unitPrice,
                      values(changes.after).unitPrice,
                    ],
                    [
                      w.total,
                      price(changes.before.terms.total_cost),
                      price(changes.after.terms.total_cost),
                    ],
                  ].filter(([, before, after]) => before !== after)
                : [];
              return (
                <li
                  className="audit-activity-entry"
                  key={event.at + event.version + event.action}
                >
                  <span className="audit-activity-icon">
                    <Icon
                      id={
                        event.action === w.approved
                          ? "check"
                          : event.action === w.rejected
                            ? "close"
                            : event.action === w.recorded
                              ? "send"
                              : "history"
                      }
                      size={13}
                    />
                  </span>
                  <div className="audit-activity-body">
                    <p className="audit-activity-title">{event.action}</p>
                    <p className="audit-activity-meta">
                      {event.actor} · {time} · {w.version} {event.version}
                    </p>
                    {terms.length > 0 && (
                      <div className="audit-wasnow">
                        <dl className="audit-dismissal">
                          {terms.map(([label, before, after]) => (
                            <div key={label}>
                              <dt>{label}</dt>
                              <dd>
                                <span className="audit-value">{before}</span>
                                {" → "}
                                <span className="audit-value is-now">
                                  {after}
                                </span>
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    )}
                  </div>
                </li>
              );
            }
            return (
              <li className="audit-activity-entry" key={event.id}>
                <span className="audit-activity-icon">
                  <Icon id="comment" size={13} />
                </span>
                <div className="audit-activity-body purchase-comment">
                  <p className="audit-activity-title">{event.author}</p>
                  <p className="audit-activity-meta">
                    {time}
                    {event.queued && <> · {w.queued}</>}
                  </p>
                  <p>{event.withdrawn ? w.withdrawn : event.body}</p>
                  {(persistent || restricted) && event.previous.length > 0 && (
                    <details>
                      <summary>{w.previous}</summary>
                      <ol>
                        {event.previous.map((body, index) => (
                          <li key={`${event.id}-${index + 1}`}>{body}</li>
                        ))}
                      </ol>
                    </details>
                  )}
                  {event.refusedEdit && (
                    <div className="purchase-warn">
                      <p>{w.late}</p>
                      <p>{event.refusedEdit}</p>
                      <div className="purchase-line">
                        <button
                          className={link}
                          type="button"
                          onClick={() => {
                            client.resolveEdit(row, event.id, false);
                            refresh();
                          }}
                        >
                          {w.discard}
                        </button>
                        <button
                          className={secondary}
                          type="button"
                          disabled={!client.online}
                          onClick={() => {
                            client.resolveEdit(row, event.id, true);
                            refresh();
                          }}
                        >
                          {w.postNew}
                        </button>
                      </div>
                    </div>
                  )}
                  {event.mine && !event.withdrawn && (
                    <div className="purchase-line">
                      {event.editable && (
                        <button
                          type="button"
                          className={link}
                          disabled={!!editing || !!text}
                          onClick={() => {
                            write(event.body);
                            edit(event.id);
                            input.current?.focus();
                          }}
                        >
                          {w.editComment}
                        </button>
                      )}
                      <button
                        type="button"
                        className={link}
                        disabled={
                          !client.online || busy || editing === event.id
                        }
                        onClick={() => {
                          if (persistent) {
                            void change({ withdraw: event.id });
                            return;
                          }
                          client.withdraw(row, event.id);
                          refresh();
                        }}
                      >
                        {w.withdraw}
                      </button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
      {row.orderId &&
        (!persistent ||
          (online && (thread?.mayComment || editing || text))) && (
          <form
            className="purchase-compose"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label>
              {editing ? w.editComment : w.comments}
              <textarea
                ref={input}
                rows={3}
                required
                value={text}
                onChange={(e) => {
                  write(e.target.value);
                  if (refusal !== w.late) refuse("");
                }}
              />
            </label>
            {refusal && (
              <p className="purchase-warn" role="alert">
                {refusal}
              </p>
            )}
            <div className="purchase-line">
              {(editing || text.length > 0) && (
                <button type="button" className={link} onClick={clear}>
                  {w.discard}
                </button>
              )}
              <button
                type="submit"
                className={secondary}
                disabled={
                  !client.online ||
                  busy ||
                  (persistent && !thread?.mayComment) ||
                  !text.trim()
                }
              >
                {refusal === w.late
                  ? w.postNew
                  : editing
                    ? w.save
                    : w.postComment}
              </button>
            </div>
          </form>
        )}
    </aside>
  );
}

export function Purchases({
  client: c,
  port,
}: {
  client: PurchaseClient;
  port?: PurchaseFixturePort;
}) {
  const writes = useMemo(() => purchaseWrites(c, port), [c, port]);
  const [, refresh] = useReducer((n) => n + 1, 0);
  const [orders, setOrders] = useState(c.rows.some((r) => r.orderId));
  const [parts, setParts] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, select] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, edit] = useState<{
    source?: PurchaseEntry;
    draft: PurchaseDraft;
  } | null>(null);
  const [confirm, setConfirm] = useState<PurchaseEntry | null>(null);
  const body = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const layout = layoutFor(width);
  const nav = navFor(width);
  const session: Session = {
    person: { name: c.actor, initials: c.actor.slice(0, 1) },
    sites: [
      {
        id: port?.siteId ?? c.site,
        code: c.site,
        name: c.site,
        time_zone: "America/Chicago",
        currency: "USD",
      },
    ],
    rolesAt: { [c.site]: [c.role] },
    currentSiteCode: c.site,
    companyRole: null,
  };
  const statusBar = (
    <StatusBar
      sync={{ kind: "synced" }}
      online={c.online}
      siteName={c.site}
      siteId={session.sites[0]?.id ?? c.site}
      personName={c.actor}
      layout={layout}
      narrow={nav === "bar"}
    />
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const scroll = useRef(0);
  const rows = orders
    ? c.rows.filter((r) => r.orderId)
    : c.rows.map((r) =>
        r.orderId
          ? {
              ...r,
              quote: r.original,
              status: r.requestStatus,
              orderId: null,
              approved: null,
            }
          : r,
      );
  const matches = rows.filter((r) =>
    [code(r), r.id, r.quote.vendor, stateLabel(r.status), c.part]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const row = editing
    ? editing.source
    : (matches.find((r) => r.id === selected) ?? matches[0]);
  const quote = editing ? c.preview(editing.draft, row) : row?.quote;
  const converted =
    row && !orders
      ? c.rows.find((r) => r.id === row.id && r.orderId)
      : undefined;
  const actions = row && !converted ? c.actions(row) : [];
  const available = (action: PurchaseAction) => actions.includes(action);
  const demand = c.demand;
  function reset() {
    edit(null);
    setConfirm(null);
    c.notice = "";
  }
  function section(next: boolean) {
    reset();
    setOrders(next);
    select("");
    setQuery("");
    setOpen(false);
  }
  function enter() {
    if (body.current?.getClientRects().length) {
      anchor.current = document.activeElement as HTMLElement;
      scroll.current = body.current.scrollTop;
    }
    setOpen(true);
    requestAnimationFrame(() => heading.current?.focus());
  }
  function back() {
    reset();
    setOpen(false);
    requestAnimationFrame(() => {
      if (body.current) body.current.scrollTop = scroll.current;
      const target =
        anchor.current?.isConnected && anchor.current.getClientRects().length
          ? anchor.current
          : body.current?.querySelector<HTMLElement>("[aria-current=true]");
      target?.focus({ preventScroll: true });
    });
  }
  function show(r: PurchaseEntry, fromInbox = false) {
    reset();
    setOrders(!!r.orderId);
    select(r.id);
    if (fromInbox) setQuery("");
    enter();
  }
  async function act(action: PurchaseAction) {
    if (!row) return;
    if (await writes.act(row, action, editing?.draft)) {
      edit(null);
      setConfirm(null);
      select(row.id);
      if (action === "create") {
        setOrders(true);
        setQuery("");
      }
    }
    refresh();
  }
  async function submit() {
    if (!editing) return;
    const id = await writes.submit(editing.draft);
    if (id) {
      setOrders(false);
      select(id);
      setQuery("");
      edit(null);
    }
    refresh();
  }
  return (
    <div
      className={`shell is-${layout}${nav === "bar" ? " is-narrow" : ""} purchase-shell`}
    >
      <Dock
        session={session}
        organisation={c.site}
        page="parts"
        nav={nav}
        inbox={false}
        notify={() => {}}
        onPage={() => {
          setConfirm(null);
          setParts(true);
        }}
        onSwitchSite={() => {}}
        onSignOut={() => {}}
        fixture={{ purchases: !parts, onPurchases: () => setParts(false) }}
        narrowStatus={nav === "bar" ? statusBar : undefined}
      />
      <main className="purchase">
        {parts ? (
          <section className="purchase-detail purchase-stack">
            <h1 className="hum-type-title-page">{c.part}</h1>
            <p>
              {w.bin} · {c.bin}
            </p>
            {c.offers.map((o) => (
              <div key={o.id}>
                {o.name}
                {o.preferred && ` · ${w.preferred}`}
              </div>
            ))}
            <button
              type="button"
              className={secondary}
              onClick={() => setParts(false)}
            >
              {w.title}
            </button>
          </section>
        ) : (
          <div
            className={`purchase-body${open && (row || editing) ? " open" : ""}`}
          >
            <section
              ref={body}
              className="parts-list-pane purchase-queue"
              aria-label={w.title}
            >
              <div className="parts-list-head">
                <h1 className="hum-type-title-page">{w.title}</h1>
              </div>
              <div className="purchase-queue-controls">
                <p>{c.site}</p>
                <SegmentedControl
                  aria-label={w.title}
                  selectedKeys={[orders ? "orders" : "requests"]}
                  onSelectionChange={(keys) => section(keys.has("orders"))}
                >
                  <SegmentedControlItem id="requests" fitLabel>
                    {w.requests}
                  </SegmentedControlItem>
                  <SegmentedControlItem id="orders" fitLabel>
                    {w.orders}
                  </SegmentedControlItem>
                </SegmentedControl>
                {c.role === "Storekeeper" && (
                  <button
                    type="button"
                    className={secondary}
                    onClick={() => {
                      reset();
                      setOrders(false);
                      edit({ draft: c.draft() });
                      enter();
                    }}
                  >
                    {w.newRequest}
                  </button>
                )}
                <input
                  className="parts-search-input"
                  type="search"
                  aria-label={w.search}
                  placeholder={w.search}
                  value={query}
                  onChange={(e) => {
                    reset();
                    setQuery(e.target.value);
                  }}
                />
              </div>
              {!rows.length ? (
                <div className="parts-empty-state">{w.empty}</div>
              ) : !matches.length ? (
                <div className="parts-empty-state">
                  {w.noMatches}
                  <button
                    type="button"
                    className={link}
                    onClick={() => setQuery("")}
                  >
                    {w.clear}
                  </button>
                </div>
              ) : (
                <ul className="parts-results">
                  {matches.map((r) => (
                    <li key={r.id} className="parts-result-item">
                      <button
                        type="button"
                        aria-current={r.id === row?.id ? "true" : undefined}
                        className="parts-result-btn purchase-row"
                        title={[
                          r.quote.vendor,
                          price(r.quote.terms.total_cost),
                          code(r),
                          stateLabel(r.status),
                        ].join(" · ")}
                        onClick={() => show(r)}
                      >
                        <Icon id={orders ? "receipt" : "doc"} size={16} />
                        <span className="parts-result-main">
                          <span className="purchase-line">
                            <span className="parts-result-name">
                              {r.quote.vendor}
                            </span>
                            <span className="parts-result-avail">
                              {price(r.quote.terms.total_cost)}
                            </span>
                          </span>
                          <span className="parts-result-meta">
                            <span className="part-vendors-number">
                              {code(r)}
                            </span>
                            <span>{stateLabel(r.status)}</span>
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {(row || editing) && (
              <div className="purchase-record">
                <section className="parts-detail-pane purchase-detail purchase-stack">
                  <button
                    type="button"
                    className={`${link} purchase-back`}
                    onClick={back}
                  >
                    ‹ {t("web.purchases.backToPurchases")}
                  </button>
                  <header className="purchase-section purchase-line">
                    <div className="parts-detail-title-group">
                      <small>{c.site}</small>
                      <small>
                        {row
                          ? `${orders ? w.order : w.request} / ${code(row)} · ${w.version} ${row.version}`
                          : w.newRequest}
                      </small>
                      <h1
                        ref={heading}
                        tabIndex={-1}
                        className="hum-type-title-page"
                      >
                        {quote?.vendor ?? w.terms}
                      </h1>
                    </div>
                    {row && (
                      <PurchaseBadge state={row.status}>
                        {stateLabel(row.status)}
                      </PurchaseBadge>
                    )}
                  </header>

                  <div className="purchase-section">
                    <h2 className="hum-type-title-section">{c.part}</h2>
                    <small>
                      {w.bin} · {c.bin}{" "}
                      {row && (
                        <>
                          {" "}
                          · {row.id} · {row.requester}
                        </>
                      )}
                    </small>
                    {converted && (
                      <button
                        type="button"
                        className={link}
                        onClick={() => show(converted, true)}
                      >
                        {w.order} · {converted.orderId} ↗
                      </button>
                    )}
                    {row?.jobs.map((j) => (
                      <p key={j.work_order_id}>
                        {j.work_order_id} · {w.jobUnits} {j.units}
                      </p>
                    ))}
                    <div className="parts-totals-grid">
                      {[
                        [w.need, demand.needed],
                        [w.pending, demand.pending],
                        [w.remaining, demand.remaining],
                        [w.onOrder, c.onOrder],
                      ].map(([label, value]) => (
                        <div className="parts-metric" key={label}>
                          <span className="parts-metric-label">{label}</span>
                          <span className="parts-metric-value">{value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  {editing && (
                    <Fields
                      client={c}
                      draft={editing.draft}
                      change={(draft) => edit({ ...editing, draft })}
                      source={row}
                    />
                  )}
                  {quote ? (
                    <PurchaseRecordTerms
                      quote={quote}
                      approved={
                        editing || row?.status === "pending"
                          ? row?.approved
                          : null
                      }
                    />
                  ) : (
                    <p role="alert">{w.invalid}</p>
                  )}
                  {row?.orderId && row.status === "pending" && quote && (
                    <Reapproval approved={row.approved} quote={quote} />
                  )}
                  {row && !converted && !editing && c.blocked(row) && (
                    <p className="purchase-warn">{c.blocked(row)}</p>
                  )}
                  {available("dispatch") && !editing && (
                    <div>
                      <strong>
                        {w.afterDispatch} · {quote?.terms.stock_units}
                      </strong>
                      <p>{w.dispatchHelp}</p>
                      {confirm === row && (
                        <p>{t("web.purchases.confirmExternalDispatch")}</p>
                      )}
                    </div>
                  )}
                  {row?.status === "dispatched" && (
                    <p>
                      {w.recorded} · {w.onOrder} {row.quote.terms.stock_units}
                    </p>
                  )}
                  <footer className="purchase-actions purchase-line">
                    <div>
                      <small>{w.total}</small>
                      <p className="hum-type-title-page">
                        {price(quote?.terms.total_cost ?? null)}
                      </p>
                    </div>
                    <div className="purchase-line">
                      {editing ? (
                        <>
                          <button
                            type="button"
                            className={secondary}
                            onClick={() => (row ? edit(null) : back())}
                          >
                            {w.cancel}
                          </button>
                          <button
                            type="button"
                            className="hum-btn"
                            disabled={!quote || !c.online}
                            onClick={() => (row ? act("edit") : submit())}
                          >
                            {row ? w.save : w.submit}
                          </button>
                        </>
                      ) : confirm &&
                        confirm === row &&
                        available("dispatch") ? (
                        <>
                          <button
                            type="button"
                            className={secondary}
                            onClick={() => setConfirm(null)}
                          >
                            {w.cancel}
                          </button>
                          <button
                            type="button"
                            className="hum-btn"
                            disabled={!c.online}
                            onClick={() => act("dispatch")}
                          >
                            {w.confirm} · {w.dispatch}
                          </button>
                        </>
                      ) : (
                        row &&
                        (
                          [
                            "edit",
                            "reject",
                            "approve",
                            "create",
                            "dispatch",
                          ] as const
                        )
                          .filter(available)
                          .map((action) => (
                            <button
                              type="button"
                              key={action}
                              className={
                                action === "edit" || action === "reject"
                                  ? secondary
                                  : "hum-btn"
                              }
                              disabled={!c.online}
                              onClick={() => {
                                if (action === "edit") {
                                  c.notice = "";
                                  edit({ source: row, draft: c.draft(row) });
                                } else if (action === "dispatch")
                                  setConfirm(row);
                                else act(action);
                              }}
                            >
                              {w[action]}
                            </button>
                          ))
                      )}
                    </div>
                  </footer>
                </section>
                {row && (
                  <Activity
                    key={code(row) + c.actor}
                    row={row}
                    client={c}
                    refresh={refresh}
                    writes={writes}
                  />
                )}
              </div>
            )}
          </div>
        )}
        <div role="status" className="purchase-notice">
          {[!c.online && w.live, c.notice].filter(Boolean).join(" ")}
        </div>
        <details className="purchase-fixture">
          <summary>
            {w.fixture} · {c.actor} · {w[c.role]}
          </summary>
          <div className="purchase-fixture-controls">
            <label>
              {t("web.purchases.fixtureActor")}
              <select
                value={c.actor === c.escalation ? c.escalation : c.role}
                onChange={(e) => {
                  const value = e.target.value;
                  if (value === c.escalation) c.escalate();
                  else c.as(value as PurchaseRole);
                  reset();
                  refresh();
                }}
              >
                <option value="Storekeeper">{w.Storekeeper}</option>
                <option value="Manager">
                  {w.Manager} · {t("web.purchases.exampleManager")}
                </option>
                <option value={c.escalation}>
                  {w.Manager} · {c.escalation}
                </option>
                <option value="Admin">{w.Admin}</option>
              </select>
            </label>
            <div className="purchase-line">
              {c.inbox.length > 0 && <strong>{w.inbox}</strong>}
              {c.rows
                .filter((r) => c.inbox.includes(r.id))
                .map((r) => (
                  <button
                    type="button"
                    className={link}
                    key={r.id}
                    onClick={() => {
                      setParts(false);
                      show(r, true);
                    }}
                  >
                    {code(r)}
                  </button>
                ))}
              <Checkbox
                isSelected={!c.online}
                onChange={(offline) => {
                  c.online = !offline;
                  setConfirm(null);
                  refresh();
                }}
              >
                {w.offline}
              </Checkbox>
            </div>
            {c.role === "Admin" && (
              <Settings key={c.actor} client={c} refresh={refresh} />
            )}
          </div>
        </details>
      </main>
      {nav !== "bar" && statusBar}
    </div>
  );
}
