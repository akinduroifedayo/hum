import {
  type ConflictDetail,
  conflictFieldLabel,
  correctedValue,
  correctionFor,
  type Keep,
  type LocationTree,
} from "@hum/session";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { InboxChange } from "../conflicts-api.ts";
import { conflictsCopy as copy } from "../conflicts-copy.ts";
import {
  deviceLabel,
  type InboxItem,
  inboxKey,
  madeAt,
  okChange,
  pauseSettled,
  queueOf,
  refusalName,
  refusalReason,
  refusalText,
  resumeSettled,
  type Scope,
  type Settled,
  settleChange,
  settledLeft,
  startSettled,
  undoChange,
} from "../conflicts-model.ts";
import { Icon } from "../shell/Icon.tsx";
import type { Layout } from "../shell-model.ts";
import { RefusalSheet } from "./RefusalSheet.tsx";
import type { Conflicts } from "./useConflicts.ts";

type Clash = Extract<InboxItem, { kind: "clash" }>;
type Late = Extract<InboxItem, { kind: "settled_first" }>;

function clock(iso: string, timeZone: string): string {
  const time = new Date(iso);
  if (!Number.isFinite(time.getTime())) return copy.timeUnavailable;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(time);
}

function shown(
  value: unknown,
  nameOf: (id: string) => string | undefined,
): string {
  if (value === null || value === undefined || value === "") return copy.none;
  if (typeof value === "string") return nameOf(value) ?? value;
  if (typeof value === "object")
    return Object.entries(value)
      .map(([k, v]) => `${nameOf(k) ?? k}: ${shown(v, nameOf)}`)
      .join("\n");
  return String(value);
}

/**
 * The web Conflict Inbox (#76, DESIGN.md "Conflict Inbox (#57)"): queue
 * tray, work sheet and rail. Choices go through sync push, as on phones.
 */
export function ConflictInboxPage({
  conflicts,
  personId,
  deviceId,
  layout,
  timeZone,
  locationTree,
  siteName,
  online,
  opening,
  onOpened,
  nameOf,
  notify,
  onOpenRecord,
}: {
  conflicts: Conflicts;
  personId: string;
  deviceId: string;
  layout: Layout;
  timeZone: string;
  locationTree: LocationTree;
  siteName: string;
  online: boolean;
  /** The item a record's `Settle in Conflict Inbox` asked for. */
  opening: string | null;
  onOpened: () => void;
  nameOf: (id: string) => string | undefined;
  notify: (message: string) => void;
  onOpenRecord: (table: string, id: string) => void;
}) {
  const { load, view, send } = conflicts;
  const [scope, setScope] = useState<Scope>("everyone");
  const [selected, setSelected] = useState<string | null>(null);
  const [settled, setSettled] = useState<Settled | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [correcting, setCorrecting] = useState(false);
  const show = useCallback((v: unknown) => shown(v, nameOf), [nameOf]);
  const queue = useMemo(
    () => (view ? queueOf(view, personId, scope) : null),
    [view, personId, scope],
  );
  const items = queue?.items ?? [];
  const index = items.findIndex((i) => i.id === selected);
  const item = index >= 0 ? items[index] : items[0];

  useEffect(() => {
    if (opening === null) return;
    setScope(
      view?.refused?.some((refusal) => refusal.change_id === opening)
        ? "mine"
        : "everyone",
    );
    setSelected(opening);
    onOpened();
  }, [opening, onOpened, view]);

  // The settled row's Undo runs 10 seconds, paused on hover or focus.
  useEffect(() => {
    if (!settled || settled.startedAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [settled]);
  useEffect(() => {
    if (settled && settledLeft(settled, now) === 0) setSettled(null);
  }, [settled, now]);

  const move = (step: number) => {
    if (items.length === 0) return;
    const at = Math.max(0, index);
    const next = items[(at + step + items.length) % items.length];
    if (next) setSelected(next.id);
    setCorrecting(false);
  };

  const choose = async (clash: Clash, keep: Keep, value?: unknown) => {
    if (busy || !online) return;
    setBusy(true);
    const receipt = await send(settleChange(clash, keep, value));
    setBusy(false);
    setCorrecting(false);
    if (!receipt)
      return notify(copy.offline(clock(new Date().toISOString(), timeZone)));
    if (receipt.outcome === "refused") {
      if (receipt.reason === "settled_first") setSelected(receipt.change_id);
      else notify(refusalText(receipt.reason, receipt.detail));
      return;
    }
    const kept =
      keep === "device"
        ? show(clash.conflict.client_value)
        : keep === "server"
          ? show(clash.record.value)
          : show(value);
    setSettled(
      startSettled(
        clash.id,
        receipt.change_id,
        clash.conflict,
        copy.settled(kept, keep === "device" ? copy.fromDevice : copy.fromHum),
        Date.now(),
      ),
    );
    const next = items[index + 1] ?? items[index - 1];
    setSelected(next && next.id !== clash.id ? next.id : null);
  };

  const undo = async () => {
    if (!settled || busy) return;
    const { conflict, changeId, itemId } = settled;
    setSettled(null);
    setBusy(true);
    const receipt = await send(undoChange(conflict, changeId));
    setBusy(false);
    if (receipt?.outcome === "refused")
      return notify(refusalText(receipt.reason, receipt.detail));
    if (receipt) setSelected(itemId);
  };

  const ok = async (late: Late) => {
    setBusy(true);
    await send(okChange(late));
    setBusy(false);
  };

  const actOnRefusal = async (change: InboxChange) => {
    if (busy || !online) return;
    setBusy(true);
    const receipt = await send(change);
    setBusy(false);
    if (!receipt)
      notify(copy.offline(clock(new Date().toISOString(), timeZone)));
    else if (receipt.outcome === "refused") notify(copy.failed);
  };

  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    const key = inboxKey({
      key: e.key,
      metaKey: e.metaKey,
      ctrlKey: e.ctrlKey,
      target: e.target instanceof HTMLElement ? e.target : null,
    });
    if (!key) return;
    if (key === "undo") {
      if (!settled) return;
      e.preventDefault();
      void undo();
      return;
    }
    e.preventDefault();
    if (key === "next") return move(1);
    if (key === "previous") return move(-1);
    if (item?.kind !== "clash" || !online) return;
    if (key === "keep_device") void choose(item, "device");
    if (key === "keep_server") void choose(item, "server");
    if (key === "enter" && correctable(item)) setCorrecting(true);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyRef.current(e);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const tray = (
    <div className="inbox-tray">
      <div className="tray-head inbox-tray-head">
        <h1 className="inbox-title">{copy.title}</h1>
        <p className="inbox-intro">{copy.intro}</p>
        {view?.sees_all ? (
          <fieldset className="inbox-chips">
            <legend className="sr-only">{copy.needsReview}</legend>
            {(["everyone", "mine"] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={scope === s}
                className={`inbox-chip${scope === s ? " is-on" : ""}`}
                onClick={() => {
                  setScope(s);
                  setSelected(null);
                }}
              >
                {s === "everyone" ? copy.everyones : copy.mine}
                <span className="inbox-count">
                  {(s === "everyone"
                    ? queue?.everyone
                    : queue?.mine
                  )?.toLocaleString("en-GB")}
                </span>
              </button>
            ))}
          </fieldset>
        ) : (
          <p className="inbox-group">{copy.yours}</p>
        )}
      </div>
      {load.kind === "loading" ? (
        <ul className="inbox-rows" aria-hidden="true">
          {[0, 1, 2].map((n) => (
            <li key={n} className="inbox-row is-skeleton" />
          ))}
        </ul>
      ) : (
        <InboxRows
          items={items}
          selected={item?.id ?? null}
          settled={settled}
          timeZone={timeZone}
          onSelect={(id) => {
            setSelected(id);
            setCorrecting(false);
          }}
          onUndo={undo}
        />
      )}
    </div>
  );

  const sheet =
    load.kind === "failed" ? (
      <div className="inbox-empty">
        <h2>{copy.loadFailedTitle}</h2>
        <p>{copy.loadFailedBody}</p>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={conflicts.reload}
        >
          {copy.tryAgain}
        </button>
      </div>
    ) : load.kind === "loaded" && items.length === 0 ? (
      <div className="inbox-empty">
        <span className="inbox-empty-tile" aria-hidden="true">
          <Icon id="check" size={22} />
        </span>
        <h2>{copy.emptyTitle}</h2>
        <p>{copy.emptyBody}</p>
      </div>
    ) : item?.kind === "clash" ? (
      <ClashSheet
        key={item.id}
        item={item}
        position={{ at: Math.max(0, index) + 1, total: items.length }}
        deviceId={deviceId}
        timeZone={timeZone}
        locationTree={locationTree}
        siteName={siteName}
        online={online && !busy}
        correcting={correcting}
        setCorrecting={setCorrecting}
        show={show}
        onMove={move}
        onChoose={(keep, value) => void choose(item, keep, value)}
        onOpenRecord={onOpenRecord}
      />
    ) : item?.kind === "not_applied" ? (
      <RefusalSheet
        key={item.id}
        refusal={item.refusal}
        online={online && !busy}
        show={show}
        onAction={(change) => void actOnRefusal(change)}
        onOpenRecord={onOpenRecord}
      />
    ) : item?.kind === "settled_first" ? (
      <LateSheet
        key={item.id}
        item={item}
        timeZone={timeZone}
        show={show}
        onOk={() => void ok(item)}
        onOpenRecord={onOpenRecord}
      />
    ) : null;

  const rail =
    item && item.kind === "clash" ? (
      <aside
        className="shell-rail inbox-rail"
        aria-label={copy.history(
          conflictFieldLabel(item.conflict.table_name, item.conflict.field),
        )}
      >
        <History conflict={item.conflict} timeZone={timeZone} show={show} />
      </aside>
    ) : null;

  return (
    <>
      {layout === "wide" ? (
        <aside className="shell-tray inbox-tray-plane" aria-label={copy.title}>
          {tray}
        </aside>
      ) : null}
      <main className="shell-sheet inbox-sheet">
        {!online && load.kind === "loaded" ? (
          <p className="inbox-offline" role="status">
            {copy.offline(clock(new Date(load.at).toISOString(), timeZone))}
          </p>
        ) : null}
        {layout === "compact" ? tray : null}
        <div className="inbox-work">{sheet}</div>
        {layout === "compact" ? rail : null}
      </main>
      {layout === "wide"
        ? (rail ?? <aside className="shell-rail inbox-rail" />)
        : null}
      {settled ? (
        <div
          className="shell-toast-region inbox-toast-region"
          role="status"
          aria-live="polite"
        >
          {/* biome-ignore lint/a11y/noStaticElementInteractions: pausing the countdown, not an action */}
          <div
            className="shell-toast"
            data-theme="dark"
            onMouseEnter={() =>
              setSettled((s) => s && pauseSettled(s, Date.now()))
            }
            onMouseLeave={() =>
              setSettled((s) => s && resumeSettled(s, Date.now()))
            }
            onFocus={() => setSettled((s) => s && pauseSettled(s, Date.now()))}
            onBlur={() => setSettled((s) => s && resumeSettled(s, Date.now()))}
          >
            <Icon id="check-circle" size={16} />
            <span>{settled.text}</span>
            <button
              type="button"
              className="shell-toast-action"
              onClick={() => void undo()}
            >
              {copy.undo}
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

/** `On Pia’s phone` inside a sentence: only its first word drops the capital. */
function inSentence(label: string): string {
  return label.charAt(0).toLowerCase() + label.slice(1);
}

function correctable(item: Clash): boolean {
  return correctionFor(item.conflict.table_name, item.conflict.field) !== null;
}

function InboxRows({
  items,
  selected,
  settled,
  timeZone,
  onSelect,
  onUndo,
}: {
  items: InboxItem[];
  selected: string | null;
  settled: Settled | null;
  timeZone: string;
  onSelect: (id: string) => void;
  onUndo: () => void;
}) {
  const clashes = items.filter((i) => i.kind === "clash");
  const late = items.filter((i) => i.kind === "settled_first");
  const refusals = items.filter((i) => i.kind === "not_applied");
  const row = (i: InboxItem) => {
    const table =
      i.kind === "not_applied" ? i.refusal.table_name : i.conflict.table_name;
    const name =
      i.kind === "not_applied"
        ? refusalName(i.refusal)
        : (i.record?.name ?? "");
    const code =
      i.kind === "not_applied" ? i.refusal.record?.code : i.record?.code;
    const description =
      i.kind === "clash"
        ? copy.changedInTwo(conflictFieldLabel(table, i.conflict.field))
        : i.kind === "settled_first"
          ? copy.settledFirstPill
          : refusalReason(i.refusal);
    const when =
      i.kind === "not_applied" ? clock(i.refusal.received_at, timeZone) : null;
    return (
      <li key={i.id}>
        <button
          type="button"
          className={`inbox-row${i.id === selected ? " is-selected" : ""}`}
          aria-current={i.id === selected ? "true" : undefined}
          onClick={() => onSelect(i.id)}
        >
          <Icon id={table === "location" ? "pin" : "cube"} size={16} />
          <span className="inbox-row-text">
            {code ? <span className="inbox-code">{code}</span> : null}
            <span className="inbox-name">{name}</span>
            <span className="inbox-what">{description}</span>
            {i.kind === "clash" ? (
              <span className="inbox-who">
                {`${i.conflict.client_name ?? copy.someone} vs ${i.conflict.server_steps.at(-1)?.name ?? copy.alreadyInHum} · ${clock(i.conflict.created_at, timeZone)}`}
              </span>
            ) : when ? (
              <span className="inbox-who">{copy.reachedHum(when)}</span>
            ) : null}
          </span>
          <span
            className={`inbox-dot${i.kind === "settled_first" ? " is-neutral" : ""}`}
            aria-hidden="true"
          />
        </button>
      </li>
    );
  };
  return (
    <div className="inbox-rows-wrap">
      {settled ? (
        <div className="inbox-settled">
          <span>{settled.text}</span>
          <button type="button" className="inbox-link" onClick={onUndo}>
            {copy.undo}
          </button>
        </div>
      ) : null}
      {clashes.length > 0 ? (
        <>
          <p className="inbox-group">
            {copy.clashed}{" "}
            <span className="inbox-count">
              {clashes.length.toLocaleString("en-GB")}
            </span>
          </p>
          <ul className="inbox-rows">{clashes.map(row)}</ul>
        </>
      ) : null}
      {late.length > 0 ? (
        <>
          <p className="inbox-group">
            {copy.settledFirstGroup}{" "}
            <span className="inbox-count">{late.length}</span>
          </p>
          <ul className="inbox-rows">{late.map(row)}</ul>
        </>
      ) : null}
      {refusals.length > 0 ? (
        <>
          <p className="inbox-group">
            {copy.notAppliedYours}{" "}
            <span className="inbox-count">{refusals.length}</span>
          </p>
          <ul className="inbox-rows">{refusals.map(row)}</ul>
        </>
      ) : null}
    </div>
  );
}

function ClashSheet({
  item,
  position,
  deviceId,
  timeZone,
  locationTree,
  siteName,
  online,
  correcting,
  setCorrecting,
  show,
  onMove,
  onChoose,
  onOpenRecord,
}: {
  item: Clash;
  position: { at: number; total: number };
  deviceId: string;
  timeZone: string;
  locationTree: LocationTree;
  siteName: string;
  online: boolean;
  correcting: boolean;
  setCorrecting: (on: boolean) => void;
  show: (v: unknown) => string;
  onMove: (step: number) => void;
  onChoose: (keep: Keep, value?: unknown) => void;
  onOpenRecord: (table: string, id: string) => void;
}) {
  const c = item.conflict;
  const field = conflictFieldLabel(c.table_name, c.field);
  const made = madeAt(c.client_made_at, c.client_received_at);
  const last = c.server_steps.at(-1);
  const at = (iso: string) => clock(iso, timeZone);
  const kind = correctionFor(c.table_name, c.field);
  const [text, setText] = useState(
    typeof item.record.value === "string" ? item.record.value : "",
  );
  const [problem, setProblem] = useState(false);
  const save = () => {
    const value = correctedValue(
      c.table_name,
      c.field,
      kind === "location" ? text || null : text,
    );
    if (!value) return setProblem(true);
    onChoose("corrected", value.value);
  };
  const serverWas =
    c.server_steps.length > 1
      ? copy.wasThen(
          show(c.base_value),
          c.server_steps
            .slice(0, -1)
            .map((s) => copy.stepAt(show(s.value), at(s.at)))
            .join(", then "),
        )
      : copy.was(show(c.base_value));
  const deviceName = deviceLabel(c, deviceId);
  return (
    <article className="inbox-sheet-body" aria-labelledby={`clash-${c.id}`}>
      <header className="inbox-sheet-head">
        <span className="inbox-position">
          {copy.of(position.at, position.total)}
        </span>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => onMove(-1)}
        >
          {copy.previous}
        </button>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => onMove(1)}
        >
          {copy.next}
        </button>
      </header>
      <div className="inbox-record">
        <Icon id={c.table_name === "location" ? "pin" : "cube"} size={20} />
        <span className="inbox-record-text">
          {item.record.code ? (
            <span className="inbox-code">{item.record.code}</span>
          ) : null}
          <span className="inbox-name">{item.record.name}</span>
        </span>
        <button
          type="button"
          className="inbox-link"
          onClick={() => onOpenRecord(c.table_name, c.record_id)}
        >
          {copy.openRecord(copy.noun(c.table_name))}
        </button>
      </div>
      <span className="inbox-pill">{copy.needsReview}</span>
      <h2 id={`clash-${c.id}`} className="inbox-sheet-title">
        {copy.changedInTwo(field)}
      </h2>
      <p className="inbox-who-line">
        {`${c.client_name ?? copy.someone} changed it ${inSentence(deviceName)} at ${at(made.at)}${c.client_made_offline ? ` with ${copy.noSignal}` : ""}. ${last?.name ?? copy.someone} changed it in Hum at ${at(last?.at ?? c.created_at)}. ${copy.nothingChanges}`}
      </p>
      <div className="inbox-cards">
        <section className="inbox-card">
          <p className="inbox-card-head">
            <span>{deviceName}</span>
            <span className="inbox-tag">{copy.device}</span>
          </p>
          <p className="inbox-value">{show(c.client_value)}</p>
          <p className="inbox-meta">
            {copy.madeOnDevice(at(made.at))}
            {c.client_made_offline ? ` · ${copy.noSignal}` : ""}
            {made.clockAhead ? ` · ${copy.clockAhead}` : ""}
          </p>
          <p className="inbox-meta">
            {copy.reachedHum(at(c.client_received_at))}
          </p>
          <p className="inbox-was">{copy.was(show(c.base_value))}</p>
          {online ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => onChoose("device")}
            >
              {copy.keepDevice} <kbd>1</kbd>
            </button>
          ) : null}
        </section>
        <section className="inbox-card">
          <p className="inbox-card-head">
            <span>{copy.alreadyInHum}</span>
            <span className="inbox-tag">{copy.server}</span>
          </p>
          <p className="inbox-value">{show(item.record.value)}</p>
          {last ? (
            <p className="inbox-meta">{`${last.name ?? copy.someone} · ${at(last.at)}`}</p>
          ) : null}
          <p className="inbox-was">{serverWas}</p>
          {online ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => onChoose("server")}
            >
              {copy.keepServer} <kbd>2</kbd>
            </button>
          ) : null}
        </section>
      </div>
      {online && kind !== null ? (
        correcting ? (
          <form
            className="inbox-correct"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setCorrecting(false);
            }}
          >
            <label className="hum-field" htmlFor={`conflict-value-${c.id}`}>
              <span>{field}</span>
              {kind === "location" ? (
                <select
                  id={`conflict-value-${c.id}`}
                  className="hum-input"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                >
                  {locationTree.moveTargets(c.record_id).map(({ parent }) => (
                    <option key={parent?.id ?? ""} value={parent?.id ?? ""}>
                      {parent
                        ? [...locationTree.path(parent.id), parent]
                            .map((row) => row.name)
                            .join(" › ")
                        : siteName}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id={`conflict-value-${c.id}`}
                  className="hum-input"
                  // biome-ignore lint/a11y/noAutofocus: the person asked to enter it
                  autoFocus
                  value={text}
                  placeholder={kind === "date" ? "YYYY-MM-DD" : undefined}
                  aria-invalid={problem}
                  onChange={(e) => {
                    setText(e.target.value);
                    setProblem(false);
                  }}
                />
              )}
            </label>
            {problem ? (
              <p className="inbox-problem">{copy.correctedProblem}</p>
            ) : null}
            <p className="inbox-meta">{copy.correctedHelp}</p>
            <div className="inbox-actions">
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() => setCorrecting(false)}
              >
                {copy.cancel}
              </button>
              <button type="submit" className="hum-btn">
                {copy.saveCorrected}
              </button>
            </div>
          </form>
        ) : (
          <div className="inbox-neither">
            <span>
              <strong>{copy.neither}</strong> {copy.neitherHelp(field)}
            </span>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => setCorrecting(true)}
            >
              {copy.enterCorrected} <kbd>3</kbd>
            </button>
          </div>
        )
      ) : null}
      <p className="inbox-footer">
        <Icon id="lock" size={14} />
        {copy.footer(c.client_name ?? copy.someone, last?.name ?? copy.someone)}
      </p>
    </article>
  );
}

function LateSheet({
  item,
  timeZone,
  show,
  onOk,
  onOpenRecord,
}: {
  item: Late;
  timeZone: string;
  show: (v: unknown) => string;
  onOk: () => void;
  onOpenRecord: (table: string, id: string) => void;
}) {
  const c = item.conflict;
  const field = conflictFieldLabel(c.table_name, c.field);
  const name = c.resolved_name ?? copy.someone;
  const choice =
    item.keep === "device"
      ? copy.keepDevice
      : item.keep === "server"
        ? copy.keepServer
        : copy.enterCorrected;
  const value =
    item.keep === "device"
      ? show(c.client_value)
      : item.keep === "corrected"
        ? show(item.value)
        : show(c.server_value);
  return (
    <article className="inbox-sheet-body">
      <span className="inbox-pill is-neutral">{copy.settledFirstPill}</span>
      <h2 className="inbox-sheet-title">{copy.settledFirstTitle(name)}</h2>
      <p className="inbox-who-line">
        {copy.settledFirstBody(choice, name, value)}
      </p>
      <div className="inbox-cards">
        <section className="inbox-card">
          <p className="inbox-card-head">
            <span>{copy.kept}</span>
          </p>
          <p className="inbox-value">{show(c.resolved_value)}</p>
          <p className="inbox-meta">
            {[
              name,
              c.resolved_device,
              c.resolved_at ? clock(c.resolved_at, timeZone) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </section>
        <section className="inbox-card">
          <p className="inbox-card-head">
            <span>{copy.notApplied}</span>
            <span className="inbox-tag">{choice}</span>
          </p>
          <p className="inbox-value is-struck">{value}</p>
          <p className="inbox-meta">{clock(item.made_at, timeZone)}</p>
        </section>
      </div>
      <div className="inbox-actions">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => onOpenRecord(c.table_name, c.record_id)}
        >
          {copy.edit(field)}
        </button>
        <button type="button" className="hum-btn" onClick={onOk}>
          {copy.ok}
        </button>
      </div>
      <p className="inbox-footer">{copy.bothInTrail}</p>
    </article>
  );
}

function History({
  conflict: c,
  timeZone,
  show,
}: {
  conflict: ConflictDetail;
  timeZone: string;
  show: (v: unknown) => string;
}) {
  const field = conflictFieldLabel(c.table_name, c.field);
  return (
    <div className="inbox-rail-body">
      <h3 className="inbox-rail-title">{copy.history(field)}</h3>
      <ol className="inbox-history">
        {c.server_steps.map((s) => (
          <li key={s.at}>
            <span className="inbox-meta">{`${s.name ?? copy.someone} · ${clock(s.at, timeZone)}`}</span>
            <span className="inbox-mono">{show(s.value)}</span>
          </li>
        ))}
        <li>
          <span className="inbox-meta">{`${c.client_name ?? copy.someone} · ${clock(c.client_received_at, timeZone)}`}</span>
          <span className="inbox-mono">{`${show(c.base_value)} → ${show(c.client_value)}`}</span>
        </li>
      </ol>
      <p className="inbox-meta">{copy.whoCanSettle}</p>
      <h3 className="inbox-rail-title">{copy.keys}</h3>
      <p className="inbox-meta">{copy.keyChoices}</p>
      <p className="inbox-meta">{copy.keyMove}</p>
      <p className="inbox-meta">{copy.keyUndo}</p>
    </div>
  );
}
