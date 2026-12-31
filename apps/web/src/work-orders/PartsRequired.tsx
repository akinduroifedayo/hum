import { t } from "@hum/i18n/session";
import { t as words } from "@hum/i18n/web";
import {
  creditedWords,
  guardPartsBars,
  partsRights,
  pendingReservations,
  type ReservationChange,
  type ReservationClient,
  ReservationEditor,
  type ReservationHost,
  type ReservationSource,
  ReviewHold,
  reservationAccess,
  reservationOther,
  reservationResultLink,
  reservationRows,
  type ShortagePurchase,
  shortagePurchaseWords,
} from "@hum/session";
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { Menu, MenuItem, MenuTrigger } from "@/menu.tsx";
import { Select } from "@/select.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/table.tsx";
import { writeSignal } from "../api-call.ts";
import { Row } from "../asset-types/TypeDialogs.tsx";
import { useModalDialog } from "../modal-dialog.ts";
import { partsPulled } from "../readiness-model.ts";
import { changed } from "../shell/field-check.ts";
import { Icon } from "../shell/Icon.tsx";
import { TryAgain } from "../shell/States.tsx";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";

import { whenShown } from "./on-screen.ts";
import { PartKit } from "./PartKit.tsx";
import { liveSource, savingSignal } from "./saving-signal.ts";

export function PartsRequired(
  host: ReservationHost & {
    renderPurchase?:
      | ((shortage: ShortagePurchase, close: () => void) => ReactNode)
      | undefined;
  },
) {
  const [purchase, setPurchase] = useState<ShortagePurchase | null>(null);
  const openPurchase = (part: { partId: string; units: number }) =>
    setPurchase({
      ...part,
      workOrderId: host.order.id,
      job:
        host.order.code ?? creditedWords(host.order.title, host.order.title_by),
    });
  // Closing the job out puts the parts away: a change in doubt waits in `kept`.
  const { kept } = host.source;
  const [draft, setEditor] = useState(() =>
    kept?.current?.awaits(host) ? kept.current : null,
  );
  const [saved, setSaved] = useState<string | null>(null);
  // Put away, a sheet that waits for the connection comes back with it.
  const [away, setAway] = useState(!!draft);
  const rights = partsRights(host.may);
  const [had, setHad] = useState(rights);
  const heading = useRef<HTMLHeadingElement>(null);
  // After a save, in the step that takes the sheet away: left on the page, focus
  // would go back to the opener, and the refreshed parts can take that away.
  const settled = useRef(false);
  useLayoutEffect(() => {
    if (!settled.current || draft) return;
    settled.current = false;
    heading.current?.focus();
    return guardPartsBars();
  }, [draft]);
  const access = reservationAccess(host);
  useLayoutEffect(() => {
    if (kept) kept.current = access && draft?.awaits(host) ? draft : null;
  });
  if (!access) {
    // Nothing of it stays for someone who may no longer read the site.
    if (draft) setEditor(null);
    if (away) setAway(false);
    return null;
  }
  if (host.source.lostSite && draft) setEditor(null);
  if (had !== rights) {
    setHad(rights);
    setPurchase(null);
    setSaved(null);
    if (!draft?.holds) setEditor(null);
  }
  if (purchase && !host.may("preparePurchases")) setPurchase(null);
  const recovered = draft?.recover(host);
  const editor = recovered ?? draft;
  if (recovered) setEditor(recovered);
  const ready = !!editor?.readyFor(host);
  const waiting = !!editor?.awaits(host) && !(ready && host.source.current());
  if (away && !waiting) setAway(false);
  /** Opens a sheet, or the one whose change is still in doubt: never both. */
  const start = (next: ReservationEditor) =>
    editor?.inDoubt && (ready || waiting) ? setAway(false) : setEditor(next);
  const failure = !host.source.failed ? null : (
    <div className="nq-panel-failed" role="alert">
      <p>{t("session.reservations.failed")}</p>
      {host.online ? <TryAgain onClick={host.source.refresh} /> : null}
    </div>
  );
  const rows = reservationRows(access);
  const link = reservationResultLink(host, saved);
  return (
    <section className="wo-plan" aria-labelledby="required-parts">
      <div className="wo-plan-head">
        <h2
          className="hum-type-title-section"
          id="required-parts"
          ref={heading}
          tabIndex={-1}
        >
          {words("web.orderPage.parts")}
        </h2>
        {access.rows?.length ? (
          <span className="nq-count">{partsPulled(access.rows)}</span>
        ) : null}
        {access.reserve && (
          <button
            className="hum-btn hum-btn--secondary"
            type="button"
            onClick={() => start(new ReservationEditor(host, null))}
          >
            <Icon id="plus" size={16} />
            {t("session.reservations.reserve")}
          </button>
        )}
      </div>
      {!host.online && !!rows && (
        <p className="nq-synced">{t("session.reservations.offline")}</p>
      )}
      {!host.online && waiting && away && (
        <p className="wo-reservation-pending" role="status">
          <span className="wo-reservation-pending-icon">
            <Icon id="alert" size={16} stroke={2} />
          </span>
          <span>{t("session.reservations.awaitingWindow")}</span>
        </p>
      )}
      {failure ??
        (!rows && !host.online ? (
          <p>{t("session.part-kit.noOfflineCopy")}</p>
        ) : !rows ? (
          <div
            role="status"
            aria-busy="true"
            aria-label={t("session.reservations.loading")}
          >
            <span
              className="hum-skeleton"
              style={{ width: "72%", animation: "none" }}
            />
          </div>
        ) : rows.length === 0 ? (
          <p className="nq-none">{words("web.orderPage.noneYet")}</p>
        ) : (
          <PartsTable
            rows={rows}
            onOrder={host.renderPurchase ? openPurchase : undefined}
            onMove={(id) => start(new ReservationEditor(host, id))}
            onFill={(part) => start(new ReservationEditor(host, null, part))}
          />
        ))}
      {access.fillsFailed && !failure ? (
        <div className="nq-panel-failed" role="alert">
          <p>{t("session.shortage-fill.sourcesFailed")}</p>
          <TryAgain onClick={() => void host.source.refreshFills?.()} />
        </div>
      ) : null}
      {host.source.kit && (
        <PartKit
          key={rights}
          host={host}
          focusParts={() => heading.current?.focus()}
        />
      )}
      {saved !== null && (
        <p role="status">
          {t("session.reservations.done")}{" "}
          {link && (
            <button
              type="button"
              className="nq-link"
              onClick={() => host.open(saved)}
            >
              {link}
            </button>
          )}
        </p>
      )}
      {/* Outside the job's sections: they change order when the job closes, and
          a browser drops a dialog it has to move from its top layer. Still in
          the page's root, whose styles place the sheet's notices. */}
      {editor && (ready || waiting) && !away
        ? createPortal(
            <ReservationDialog
              editor={editor}
              waiting={waiting}
              close={() => {
                if (waiting) return setAway(true);
                editor.close();
                setEditor(null);
              }}
              open={(id) => {
                editor.close();
                setEditor(null);
                if (id !== host.order.id) host.open(id);
              }}
              saved={(id) => {
                setEditor(null);
                setSaved(id);
                settled.current = true;
                host.source.refresh();
              }}
            />,
            // i18n-ignore: a CSS selector
            document.querySelector(".shell") ?? document.body,
          )
        : null}
      {purchase &&
        host.may("preparePurchases") &&
        host.renderPurchase?.(purchase, () => setPurchase(null))}
    </section>
  );
}

/** The parts table: one line per part, so the figures read down the column. */
function PartsTable({
  rows,
  onOrder,
  onMove,
  onFill,
}: {
  rows: NonNullable<ReturnType<typeof reservationRows>>;
  onOrder: ((part: { partId: string; units: number }) => void) | undefined;
  onMove: (allocationId: string) => void;
  onFill: (partId: string) => void;
}) {
  const actions = rows.some(
    (row) =>
      (row.purchase && onOrder) ||
      row.fill ||
      row.allocations.some((a) => a.move),
  );
  return (
    <Table role="table" className="nq-parts" aria-live="polite">
      <TableHeader role="rowgroup">
        <TableRow role="row">
          <TableHead role="columnheader">
            {words("web.orderPage.part")}
          </TableHead>
          <TableHead role="columnheader">
            {words("web.orderPage.bin")}
          </TableHead>
          {rows[0]?.quantities.map((q) => (
            <TableHead role="columnheader" className="is-number" key={q.label}>
              {q.label}
            </TableHead>
          ))}
          {actions ? (
            <TableHead role="columnheader">
              <span className="sr-only">{words("web.orderPage.actions")}</span>
            </TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody role="rowgroup">
        {rows.map((row) => {
          const moves = row.allocations.filter((a) => a.move);
          return (
            <TableRow role="row" key={row.id}>
              <TableHead role="rowheader" scope="row">
                <span className="nq-part-name">{row.part}</span>
                <span className="nq-part-meta">
                  <span className="nq-code">{row.code}</span> · {row.unit}
                </span>
              </TableHead>
              <TableCell role="cell" className="nq-bin">
                {row.allocations.length === 0
                  ? "—"
                  : row.allocations.map((a) => (
                      <span key={a.id}>
                        {row.allocations.length === 1 ? a.place : a.text}
                      </span>
                    ))}
              </TableCell>
              {row.quantities.map((q) => (
                <TableCell
                  role="cell"
                  key={q.label}
                  data-label={q.label}
                  className={`is-number${q.warning ? " is-short" : ""}`}
                >
                  {q.warning ? <Icon id="warning" size={14} /> : null}
                  {q.value}
                </TableCell>
              ))}
              {actions ? (
                <TableCell role="cell" className="nq-part-actions">
                  {row.fill ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      aria-label={row.fill}
                      aria-haspopup="dialog"
                      onClick={() => onFill(row.id)}
                    >
                      {t("session.shortage-fill.title")}
                    </button>
                  ) : null}
                  {row.purchase && onOrder ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      onClick={() => row.purchase && onOrder(row.purchase)}
                    >
                      {shortagePurchaseWords.open()}
                    </button>
                  ) : null}
                  {moves.length > 0 ? (
                    <MenuTrigger>
                      <button
                        type="button"
                        className="nq-icon-button"
                        aria-label={words("web.orderPage.partActions", {
                          part: row.name,
                        })}
                      >
                        <Icon id="more" size={18} />
                      </button>
                      <Menu
                        aria-label={words("web.orderPage.partActions", {
                          part: row.name,
                        })}
                        placement="bottom end"
                      >
                        {moves.map((a) => (
                          <MenuItem key={a.id} onAction={() => onMove(a.id)}>
                            {a.move}
                          </MenuItem>
                        ))}
                      </Menu>
                    </MenuTrigger>
                  ) : null}
                </TableCell>
              ) : null}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function ReservationDialog({
  editor,
  waiting,
  close,
  open,
  saved,
}: {
  editor: ReservationEditor;
  /** Its change can't be checked until a new load arrives. */
  waiting: boolean;
  close: () => void;
  open: (id: string) => void;
  saved: (id: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useModalDialog(ref);
  useEffect(() => title.current?.focus(), []);
  const [, render] = useReducer((n) => n + 1, 0);
  /** Saved, and about to close: a press before it does sends nothing more. */
  const finished = useRef<ReservationEditor | null>(null);
  const main = useRef<HTMLButtonElement>(null);
  const confirmLabel = useRef<HTMLSpanElement>(null);
  const warning = useRef<HTMLElement>(null);
  const [hold] = useState(() => new ReviewHold(render));
  const entered = { choice: editor.choice, quantity: editor.quantity };
  const [opened] = useState(entered);
  const leave = useLeaveAsk({
    dirty: changed(entered, opened),
    onClose: close,
  });
  // A sheet that waits is kept, so there is nothing to ask about leaving.
  const put = waiting ? close : leave.close;
  const view = editor.view;
  /** The review to confirm; null when the next step is anything else. */
  const review =
    view?.command && !editor.stale && !editor.uncertain && !waiting
      ? editor.review
      : null;
  // The button pressed for a review goes when the review comes. Focus goes to
  // what must be read first, unless the person has moved to another control.
  useLayoutEffect(() => {
    const label = confirmLabel.current;
    if (!review || !label) return;
    let callOff = () => {};
    // Confirm's words are drawn in the same frame as the review.
    const show = () => {
      if (!document.hidden)
        callOff = whenShown(label, (at) => hold.show(review, at));
    };
    const hide = () => {
      callOff();
      hold.drop();
    };
    show();
    // Time in another tab isn't time to read it, so coming back starts it again.
    const turned = () => {
      if (hold.isOn(review)) return;
      hide();
      show();
    };
    document.addEventListener("visibilitychange", turned);
    return () => {
      document.removeEventListener("visibilitychange", turned);
      hide();
    };
  }, [review, hold]);
  useLayoutEffect(() => {
    if (!ref.current?.open) return;
    const at = document.activeElement;
    const dropped = !at || at === document.body || at === ref.current;
    if (review) {
      if (dropped || at === main.current)
        (warning.current ?? title.current)?.focus();
    } else if (dropped) main.current?.focus();
  }, [review]);
  if (!view) return null;
  const locked = editor.busy || editor.uncertain;
  const canLeave = !locked || waiting;
  // A focused control that turns `disabled` drops focus onto the page, so what
  // can lock under focus is only marked unavailable, and its press is ignored.
  // After a refresh that leaves nothing to take, focus is still on the button.
  const unavailable =
    editor.busy || waiting || (editor.refreshed && !view.command);
  const follow = async (pending: Promise<ReservationChange | undefined>) => {
    render();
    const result = await pending;
    if (result) {
      finished.current = editor;
      saved(reservationOther(result));
    } else render();
  };
  const idle = () => waiting || finished.current === editor;
  /** What the form drawn now does, short of confirming a review. */
  const { step } = editor;
  const next = () => {
    if (review || idle()) return;
    void follow(
      step === "refresh"
        ? editor.refreshReview()
        : step === "check"
          ? editor.checkOutcome()
          : step === "reserve"
            ? editor.reserveNow()
            : editor.reviewChange(),
    );
  };
  /**
   * The confirm button stands where the review button was. A press meant for
   * that one is not for this: the second of a double click or double tap (its
   * count carries over), and any press that began before this one came on.
   */
  const stray = ({ detail }: { detail: number }) =>
    detail > 1 || !hold.takes(review, detail ? "pointer" : "key");
  const confirmOff = unavailable || !hold.isOn(review);
  /** The only way to confirm. */
  const confirm = () => {
    if (review && !idle()) void follow(editor.confirmReview(review));
  };
  return (
    <>
      <dialog
        ref={ref}
        className="at-dialog is-480 wo-kit-dialog"
        aria-labelledby="reserve-title"
        onCancel={(event) => {
          event.preventDefault();
          if (canLeave) put();
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            next();
          }}
          onPointerDownCapture={(e) =>
            hold.press("pointer", e.nativeEvent?.timeStamp ?? e.timeStamp)
          }
          onPointerCancel={() => hold.lift("pointer")}
          onClick={(e) => {
            if (e.detail) hold.done("pointer");
          }}
          onKeyUp={() => hold.lift("key")}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            // A held key is one press, whatever the button becomes.
            if (!e.repeat)
              hold.press("key", e.nativeEvent?.timeStamp ?? e.timeStamp);
            else if (e.key === "Enter") e.preventDefault();
          }}
        >
          <header className="at-dialog-head">
            <h2
              id="reserve-title"
              className="hum-type-title-section"
              tabIndex={-1}
              ref={title}
            >
              {view.title}
            </h2>
          </header>
          <div
            className={`at-dialog-body${locked ? " is-busy" : ""}`}
            style={{ overflowWrap: "anywhere" }}
          >
            {view.options.length > 0 && (
              <Row label={view.field}>
                {(control) => (
                  <Select
                    {...control}
                    className="hum-input at-input"
                    disabled={locked}
                    value={editor.choice}
                    onChange={(e) => {
                      editor.select(e.target.value);
                      render();
                    }}
                  >
                    <option value="">{t("session.reservations.choose")}</option>
                    {view.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Row>
            )}
            {view.unit && (
              <Row label={t("session.reservations.qty", { unit: view.unit })}>
                {(control) => (
                  <input
                    {...control}
                    className="hum-input at-input"
                    inputMode="decimal"
                    readOnly={locked}
                    value={editor.quantity}
                    onChange={(e) => {
                      editor.quantity = e.target.value;
                      render();
                    }}
                  />
                )}
              </Row>
            )}
            <div aria-live="polite">
              {view.details.map((d, i) => (
                <p key={`${d}-${i}`}>{d}</p>
              ))}
              {view.sides.map((side) => (
                <section
                  key={side.id}
                  className="wo-fill-side"
                  aria-label={[side.heading, side.job].join(" · ")}
                >
                  <p>
                    {side.heading}{" "}
                    <button
                      type="button"
                      className="nq-link"
                      aria-label={side.open}
                      disabled={locked}
                      onClick={() => open(side.id)}
                    >
                      {side.job}
                    </button>
                  </p>
                  {side.lines.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </section>
              ))}
              {view.warning && (
                <strong
                  ref={warning}
                  tabIndex={-1}
                  data-reservation-warning={editor.kind}
                >
                  {view.warningText}
                </strong>
              )}
              {(editor.stale || editor.refreshed) && (
                <p>
                  {editor.stale
                    ? t("session.reservations.retry")
                    : view.refreshedText}
                </p>
              )}
              {(editor.uncertain || waiting) && (
                <p>
                  {waiting
                    ? t("session.shortage-fill.waiting")
                    : t("session.reservations.uncertain")}
                </p>
              )}
            </div>
          </div>
          <footer className="at-dialog-foot">
            <button
              className={`hum-btn hum-btn--secondary${canLeave ? "" : " is-locked"}`}
              type="button"
              aria-disabled={!canLeave || undefined}
              onClick={() => {
                if (canLeave) put();
              }}
            >
              {t("session.reservations.cancel")}
            </button>
            {review ? (
              <button
                key="confirm"
                ref={main}
                className={`hum-btn hum-btn--primary${confirmOff ? " is-locked" : ""}`}
                type="button"
                aria-disabled={confirmOff || undefined}
                onMouseDown={(e) => {
                  // It doesn't take focus off the review either.
                  if (stray(e)) e.preventDefault();
                }}
                onClick={(e) => {
                  if (!stray(e)) confirm();
                }}
              >
                <span ref={confirmLabel}>{view.action}</span>
              </button>
            ) : (
              <button
                key="next"
                ref={main}
                className={`hum-btn hum-btn--primary${unavailable ? " is-locked" : ""}`}
                type="submit"
                aria-disabled={unavailable || undefined}
                disabled={!view.command && !unavailable}
              >
                {editor.stale
                  ? t("session.reservations.refresh")
                  : editor.uncertain || waiting
                    ? t("session.reservations.check")
                    : view.action}
              </button>
            )}
          </footer>
        </form>
      </dialog>
      {leave.question}
    </>
  );
}

export function useLiveReservations(
  client: ReservationClient | undefined,
  orderId: string | undefined,
  siteId: string,
  personId: string,
  online: boolean,
  orders: ReservationSource["accessibleOrders"],
  changed?: () => void,
  /** May fill a shortage, so the panel asks who can give the part. */
  mayFill = false,
): ReservationSource | undefined {
  const [epoch, reload] = useReducer((n) => n + 1, 0);
  const [signal] = useState(() => savingSignal(writeSignal));
  const syncRevision = useSyncExternalStore(signal.subscribe, signal.current);
  // A close-out can temporarily unmount the panel. A change of reader,
  // site or job (including losing read access) must retire the entire slot.
  // A late write through the previous source can then never repopulate it.
  const kept = useMemo(
    () => ({
      current: null as ReservationEditor | null,
      client,
      orderId,
      siteId,
      personId,
    }),
    [client, orderId, siteId, personId],
  );
  const [loaded, setLoaded] = useState<{
    client: ReservationClient;
    personId: string;
    source: ReservationSource;
  }>();
  useEffect(() => {
    if (!client || !orderId) {
      setLoaded(undefined);
      return;
    }
    if (!online) return;
    const abort = new AbortController();
    const matches = (previous: typeof loaded) =>
      previous?.client === client &&
      previous.personId === personId &&
      previous.source.siteId === siteId &&
      previous.source.orderId === orderId;
    const refresh = () => reload();
    let lostSite = false;
    const read = (): Promise<ReservationSource> =>
      client(siteId, orderId, abort.signal, refresh, personId, mayFill, put);
    // Only the newest look-up of who can give a part may be shown.
    let lookUp = 0;
    const put = (source: ReservationSource) => {
      if (abort.signal.aborted || lostSite) return;
      // The site read can be refused before the page learns of a role
      // change, even while close-out has unmounted the panel.
      if (source.lostSite) {
        lostSite = true;
        kept.current = null;
      }
      lookUp++;
      // Refresh only the reservation data. A page reload would close the sheet.
      const screen = { signal, read, put, reload };
      setLoaded({
        client,
        personId,
        source: {
          ...liveSource(source, screen),
          async refreshFills() {
            const mine = ++lookUp;
            const fills = await source.fills?.reread();
            if (!fills || abort.signal.aborted || mine !== lookUp) return;
            const live = liveSource({ ...source, fills }, screen).fills;
            setLoaded(
              (previous) =>
                previous && {
                  ...previous,
                  source: { ...previous.source, ...(live && { fills: live }) },
                },
            );
          },
        },
      });
    };
    setLoaded((previous) =>
      matches(previous) && previous
        ? { ...previous, source: { ...previous.source, refreshing: true } }
        : previous,
    );
    void read().then(put, () => {
      if (abort.signal.aborted || lostSite) return;
      setLoaded((previous) => {
        const priorKit = matches(previous) ? previous?.source.kit : undefined;
        return {
          client,
          personId,
          source: {
            ...pendingReservations(siteId, orderId, refresh),
            ...(priorKit && {
              kit: { api: priorKit.api, result: { error: "failed" } },
            }),
            failed: true,
          },
        };
      });
    });
    return () => abort.abort();
  }, [
    client,
    orderId,
    siteId,
    personId,
    online,
    mayFill,
    epoch,
    syncRevision,
    signal,
    kept,
  ]);
  if (!client || !orderId) return undefined;
  const active =
    loaded?.client === client &&
    loaded.personId === personId &&
    loaded.source.siteId === siteId &&
    loaded.source.orderId === orderId
      ? loaded.source
      : undefined;
  const source =
    online ||
    (active && !active.failed && active.kit && "kit" in active.kit.result)
      ? active
      : (client.cached?.(siteId, orderId, personId) ?? active);
  if (!source) return pendingReservations(siteId, orderId, reload);
  return {
    ...source,
    viewerId: personId,
    kept,

    acceptKit: (kit) => {
      setLoaded((previous) => {
        const service = previous?.source.kit;
        if (
          !previous ||
          !service ||
          previous.client !== client ||
          previous.personId !== personId ||
          previous.source.siteId !== siteId ||
          previous.source.orderId !== orderId
        )
          return previous;
        return {
          ...previous,
          source: {
            ...previous.source,
            lines: kit.reservations,
            kit: { api: service.api, result: { kit } },
          },
        };
      });
    },
    accessibleOrders: orders,
    refresh: () => {
      setLoaded(
        (previous) =>
          previous && {
            ...previous,
            source: { ...previous.source, refreshing: true },
          },
      );
      reload();
      changed?.();
    },
  };
}
