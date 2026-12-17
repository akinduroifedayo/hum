import { t } from "@hum/i18n/web";
import {
  type PurchaseAction,
  type PurchaseClient,
  type PurchaseDraft,
  type PurchaseEntry,
  type PurchaseFixturePort,
  type PurchaseQuote,
  type PurchaseRole,
  purchaseWrites,
  purchaseCopy as w,
} from "@hum/session";
import { Fragment, useMemo, useReducer, useRef, useState } from "react";
import "./purchases.css";

const link = "purchase-link";
const secondary = "hum-btn hum-btn--secondary";
const price = (value: string | null) =>
  value == null ? w.unknown : `$${value}`;
const stateLabel = (state: PurchaseEntry["status"]) =>
  state === "pending" ? t("web.purchases.needsApproval") : w[state];
const code = (row: PurchaseEntry) => row.orderId ?? row.id;
function values(quote: PurchaseQuote) {
  const q = quote.terms;
  return [
    quote.vendor,
    q.packs == null ? w.unknown : `${q.packs} × ${q.pack_size}`,
    q.stock_units,
    price(q.pack_price),
    (q.unit_price && !q.unit_price_exact ? "≈ " : "") + price(q.unit_price),
    q.expected_date ?? w.unknown,
    price(q.total_cost),
  ];
}
function Terms({
  quote,
  approved,
}: {
  quote: PurchaseQuote;
  approved?: PurchaseQuote | null;
}) {
  const current = values(quote);
  const previous = approved && values(approved);
  return (
    <>
      <dl className={`purchase-terms${previous ? " compare" : ""}`}>
        {previous && (
          <>
            <dt>{w.terms}</dt>
            <dd>{w.approved}</dd>
            <dd>{w.proposed}</dd>
          </>
        )}
        {[
          w.vendor,
          w.packs,
          w.stockUnits,
          w.packPrice,
          w.unitPrice,
          w.expected,
          w.total,
        ].map((label, i) => (
          <Fragment key={label}>
            <dt>{label}</dt>
            {previous && <dd>{previous[i]}</dd>}
            <dd>{current[i]}</dd>
          </Fragment>
        ))}
      </dl>
      <div className="purchase-line">
        <strong>
          {w.projected} · {quote.projected}
        </strong>
        <span className={quote.excess > 0 ? "purchase-warn" : ""}>
          {w.excess} · {quote.excess}
        </span>
      </div>
    </>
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
  amend,
}: {
  client: PurchaseClient;
  draft: PurchaseDraft;
  change: (draft: PurchaseDraft) => void;
  amend: boolean;
}) {
  return (
    <div className="purchase-fields">
      <label>
        {w.vendor}
        <select
          value={draft.offer}
          onChange={(e) => change({ ...draft, offer: e.target.value })}
        >
          {client.offers.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
              {o.preferred && ` · ${w.preferred}`}
            </option>
          ))}
        </select>
      </label>
      <label>
        {w.units}
        <input
          inputMode="numeric"
          value={draft.units}
          onChange={(e) => change({ ...draft, units: e.target.value })}
        />
      </label>
      <label>
        {client.job} · {w.jobUnits}
        <input
          inputMode="numeric"
          disabled={amend}
          value={draft.jobUnits}
          onChange={(e) => change({ ...draft, jobUnits: e.target.value })}
        />
      </label>
      {amend && (
        <label>
          {w.date}
          <input
            type="date"
            value={draft.date}
            onChange={(e) => change({ ...draft, date: e.target.value })}
          />
        </label>
      )}
    </div>
  );
}

function Activity({
  row,
  client,
  refresh,
}: {
  row: PurchaseEntry;
  client: PurchaseClient;
  refresh: () => void;
}) {
  const [commentsOnly, filter] = useState(false);
  const [text, write] = useState("");
  const [editing, edit] = useState<string>();
  const [refusal, refuse] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const comments = row.orderId ? client.comments(row) : [];
  const events = [...comments, ...(commentsOnly ? [] : row.history)].sort(
    (a, b) => Date.parse(b.at) - Date.parse(a.at),
  );
  const restricted = client.role === "Manager" || client.role === "Admin";
  function clear() {
    edit(undefined);
    write("");
    refuse("");
    input.current?.focus();
  }
  function save() {
    if (!client.online) return;
    if (client.comment(row, text, refusal ? undefined : editing)) clear();
    else if (editing && client.notice === w.late) refuse(w.late);
    refresh();
  }
  return (
    <aside className="purchase-activity purchase-stack" aria-label={w.activity}>
      <div className="purchase-line">
        <h2 className="hum-type-title-section">{w.activity}</h2>
        {row.orderId && (
          <button
            type="button"
            className={link}
            aria-pressed={commentsOnly}
            onClick={() => filter(!commentsOnly)}
          >
            {w.comments} · {comments.length}
          </button>
        )}
      </div>
      {row.orderId && (
        <form
          className="purchase-compose"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <label>
            {editing ? w.editComment : w.comments}
            <textarea
              ref={input}
              rows={3}
              required
              value={text}
              onChange={(e) => write(e.target.value)}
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
              disabled={!client.online || !text.trim()}
            >
              {refusal ? w.postNew : editing ? w.save : w.postComment}
            </button>
          </div>
        </form>
      )}
      {commentsOnly && !events.length && <small>{w.empty}</small>}
      {events.map((event) => {
        const time = (
          <time dateTime={event.at}>
            {new Date(event.at).toLocaleString(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </time>
        );
        if ("action" in event)
          return (
            <article key={event.at + event.version + event.action}>
              <strong>{event.action}</strong>
              <div>{event.actor}</div>
              <small>
                {time} · {w.version} {event.version}
              </small>
            </article>
          );
        return (
          <article className="purchase-comment" key={event.id}>
            <strong>{event.author}</strong>
            <small>
              {time}
              {event.queued && <> · {w.queued}</>}
            </small>
            <p>{event.withdrawn ? w.withdrawn : event.body}</p>
            {restricted && event.previous.length > 0 && (
              <details>
                <summary>{w.previous}</summary>
                <ol>
                  {event.previous.map((body, index) => (
                    <li key={`${event.id}-${index + 1}`}>{body}</li>
                  ))}
                </ol>
              </details>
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
                  disabled={!client.online || editing === event.id}
                  onClick={() => {
                    client.withdraw(row, event.id);
                    refresh();
                  }}
                >
                  {w.withdraw}
                </button>
              </div>
            )}
          </article>
        );
      })}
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
  const body = useRef<HTMLDivElement>(null);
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
    if (!open) {
      anchor.current = document.activeElement as HTMLElement;
      scroll.current = body.current?.scrollTop ?? 0;
    }
    setOpen(true);
    requestAnimationFrame(() => heading.current?.focus());
  }
  function back() {
    reset();
    setOpen(false);
    requestAnimationFrame(() => {
      if (body.current) body.current.scrollTop = scroll.current;
      const target = anchor.current?.isConnected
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
    <main className="purchase">
      <nav className="purchase-nav">
        <strong>{c.site}</strong>
        <button
          type="button"
          className={link}
          aria-pressed={parts}
          onClick={() => {
            setConfirm(null);
            setParts(true);
          }}
        >
          {t("web.parts-copy.partsCopy.pageTitle")}
        </button>
        <button
          type="button"
          className={link}
          aria-pressed={!parts}
          onClick={() => setParts(false)}
        >
          {w.title}
        </button>
        <label>
          {w.fixture} · {c.actor}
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
      </nav>
      {parts ? (
        <section className="purchase-detail purchase-stack">
          <h1>{c.part}</h1>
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
        <>
          <div className="purchase-tools">
            <div className="purchase-line">
              <button
                type="button"
                className={link}
                aria-pressed={!orders}
                onClick={() => section(false)}
              >
                {w.requests}
              </button>
              <button
                type="button"
                className={link}
                aria-pressed={orders}
                onClick={() => section(true)}
              >
                {w.orders}
              </button>
            </div>
            <div className="purchase-line">
              {c.inbox.length > 0 && <strong>{w.inbox}</strong>}
              {c.rows
                .filter((r) => c.inbox.includes(r.id))
                .map((r) => (
                  <button
                    type="button"
                    className={link}
                    key={r.id}
                    onClick={() => show(r, true)}
                  >
                    {code(r)}
                  </button>
                ))}
              <label className="purchase-line">
                <input
                  type="checkbox"
                  checked={!c.online}
                  onChange={() => {
                    c.online = !c.online;
                    setConfirm(null);
                    refresh();
                  }}
                />
                {w.offline}
              </label>
            </div>
          </div>
          <div role="status">
            {!c.online && w.live} {c.notice}
          </div>
          <div
            ref={body}
            className={`purchase-body${open ? " open" : ""}${row?.orderId ? " has-activity" : ""}`}
          >
            <section className="purchase-queue purchase-stack">
              <h2 className="hum-type-title-section">
                {orders ? w.orders : w.requests}
              </h2>
              {c.role === "Admin" && <Settings client={c} refresh={refresh} />}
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
                type="search"
                aria-label={w.search}
                placeholder={w.search}
                value={query}
                onChange={(e) => {
                  reset();
                  setQuery(e.target.value);
                }}
              />
              {!rows.length ? (
                <small>{w.empty}</small>
              ) : !matches.length ? (
                <div>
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
                <div>
                  {matches.map((r) => (
                    <button
                      type="button"
                      key={r.id}
                      aria-current={r === row}
                      className="purchase-row"
                      onClick={() => show(r)}
                    >
                      <span className="purchase-line">
                        <b>{code(r)}</b>
                        {price(r.quote.terms.total_cost)}
                      </span>
                      <strong>{r.quote.vendor}</strong>
                      <small>{stateLabel(r.status)}</small>
                    </button>
                  ))}
                </div>
              )}
            </section>
            {(row || editing) && (
              <section className="purchase-detail purchase-stack">
                <button
                  type="button"
                  className={`${link} purchase-back`}
                  onClick={back}
                >
                  ‹ {w.back}
                </button>
                <header className="purchase-section purchase-line">
                  <div>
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
                    <span className="purchase-badge" data-state={row.status}>
                      {stateLabel(row.status)}
                    </span>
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
                  <p>
                    {w.need} {demand.needed} · {w.pending} {demand.pending} ·{" "}
                    {w.remaining} {demand.remaining} · {w.onOrder} {c.onOrder}
                  </p>
                </div>
                {editing && (
                  <Fields
                    client={c}
                    draft={editing.draft}
                    change={(draft) => edit({ ...editing, draft })}
                    amend={!!row}
                  />
                )}
                {quote ? (
                  <Terms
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
                {row?.orderId && row.status === "pending" && (
                  <strong>{w.reapproval}</strong>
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
                    ) : confirm && confirm === row && available("dispatch") ? (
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
                              if (action === "edit")
                                edit({ source: row, draft: c.draft(row) });
                              else if (action === "dispatch") setConfirm(row);
                              else act(action);
                            }}
                          >
                            {w[action]}
                          </button>
                        ))
                    )}
                  </div>
                </footer>
                {row && !row.orderId && (
                  <Activity
                    key={row.id + c.actor}
                    row={row}
                    client={c}
                    refresh={refresh}
                  />
                )}
              </section>
            )}
            {row?.orderId && (
              <Activity
                key={row.id + c.actor}
                row={row}
                client={c}
                refresh={refresh}
              />
            )}
          </div>
        </>
      )}
    </main>
  );
}
