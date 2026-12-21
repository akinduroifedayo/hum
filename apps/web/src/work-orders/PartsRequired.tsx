import { t } from "@hum/i18n/session";
import {
  pendingReservations,
  type ReservationClient,
  ReservationEditor,
  type ReservationHost,
  type ReservationSource,
  reservationAccess,
  reservationResultLink,
  reservationRows,
  type ShortagePurchase,
  shortagePurchaseWords,
} from "@hum/session";
import {
  type ReactNode,
  useEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { writeSignal } from "../api-call.ts";
import { useModalDialog } from "../modal-dialog.ts";
import { Icon } from "../shell/Icon.tsx";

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
      job: host.order.code ?? host.order.title,
    });
  const [draft, setEditor] = useState<ReservationEditor | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const access = reservationAccess(host);
  if (!access) return null;
  if (purchase && !host.may("preparePurchases")) setPurchase(null);
  const recovered = draft?.recover(host);
  const editor = recovered ?? draft;
  if (recovered) setEditor(recovered);
  const failure = host.source.failed ? (
    <div role="alert">
      {t("session.reservations.failed")}
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        onClick={host.source.refresh}
      >
        {t("session.reservations.refresh")}
      </button>
    </div>
  ) : null;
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
          {t("session.reservations.title")}
        </h2>
        {access.reserve && (
          <button
            className="hum-btn hum-btn--secondary"
            type="button"
            onClick={() => setEditor(new ReservationEditor(host, null))}
          >
            {t("session.reservations.reserve")}
          </button>
        )}
      </div>
      {!host.online && <p>{t("session.reservations.offline")}</p>}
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
          <p>{t("session.reservations.empty")}</p>
        ) : (
          rows.map((row) => (
            <div key={row.id} className="wo-required-part">
              <div className="wo-required-identity">
                <strong>{row.part}</strong>
                <span>
                  <span className="wo-code">{row.code}</span> · {row.unit} ·{" "}
                  {row.cover}
                </span>
                {row.allocations.map((a) => (
                  <span className="wo-required-place" key={a.id}>
                    <Icon id="pin" size={14} />
                    {row.allocations.length === 1 ? a.place : a.text}
                  </span>
                ))}
              </div>
              <dl className="wo-stock-figures" aria-live="polite">
                {row.quantities.map((q) => (
                  <div
                    key={q.label}
                    className={q.warning ? "is-low" : undefined}
                  >
                    <dt>{q.label}</dt>
                    <dd>
                      {q.warning && <Icon id="warning" size={15} />}
                      {q.value}
                    </dd>
                  </div>
                ))}
              </dl>
              {row.purchase && host.renderPurchase && (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() => row.purchase && openPurchase(row.purchase)}
                >
                  {shortagePurchaseWords.open()}
                </button>
              )}
              {row.allocations.some((a) => a.move) && (
                <details>
                  <summary style={{ minHeight: 44 }}>
                    {t("session.reservations.actions", { part: row.name })}
                  </summary>
                  {row.allocations.map(
                    (a) =>
                      a.move && (
                        <button
                          type="button"
                          className="hum-btn hum-btn--secondary"
                          key={a.id}
                          onClick={() =>
                            setEditor(new ReservationEditor(host, a.id))
                          }
                        >
                          {a.move}
                        </button>
                      ),
                  )}
                </details>
              )}
            </div>
          ))
        ))}
      {host.source.kit && (
        <PartKit host={host} focusParts={() => heading.current?.focus()} />
      )}
      {saved !== null && (
        <p role="status">
          {t("session.reservations.done")}{" "}
          {link && (
            <button type="button" onClick={() => host.open(saved)}>
              {link}
            </button>
          )}
        </p>
      )}
      {editor &&
        editor.host.source.revision === host.source.revision &&
        (editor.sourceId ? access.move : access.reserve) && (
          <ReservationDialog
            editor={editor}
            close={() => setEditor(null)}
            saved={(id) => {
              setEditor(null);
              setSaved(id);
              host.source.refresh();
              requestAnimationFrame(() => heading.current?.focus());
            }}
          />
        )}
      {purchase &&
        host.may("preparePurchases") &&
        host.renderPurchase?.(purchase, () => setPurchase(null))}
    </section>
  );
}

function ReservationDialog({
  editor,
  close,
  saved,
}: {
  editor: ReservationEditor;
  close: () => void;
  saved: (id: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useModalDialog(ref);
  useEffect(() => title.current?.focus(), []);
  const [, render] = useReducer((n) => n + 1, 0);
  const view = editor.view;
  if (!view) return null;
  const locked = editor.busy || editor.uncertain;
  const submit = async () => {
    if (editor.stale) {
      const pending = editor.refreshReview();
      render();
      await pending;
      render();
      return;
    }
    const pending = editor.submit();
    render();
    const result = await pending;
    if (result)
      saved(
        result.kind === "reserve_part" ? "" : result.destination_work_order_id,
      );
    else render();
  };
  return (
    <dialog
      ref={ref}
      className="at-dialog is-480 wo-kit-dialog"
      aria-labelledby="reserve-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!locked) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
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
        <div className="at-dialog-body" style={{ overflowWrap: "anywhere" }}>
          {view.options.length > 0 && (
            <label>
              {view.field}
              <select
                style={{ width: "100%", minHeight: 44 }}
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
              </select>
            </label>
          )}
          {view.unit && (
            <label>
              {t("session.reservations.qty", { unit: view.unit })}
              <input
                inputMode="decimal"
                disabled={locked}
                value={editor.quantity}
                onChange={(e) => {
                  editor.quantity = e.target.value;
                  render();
                }}
              />
            </label>
          )}
          <div aria-live="polite">
            {view.details.map((d, i) => (
              <p key={`${d}-${i}`}>{d}</p>
            ))}
            {view.warning && (
              <strong>{t("session.reservations.warning")}</strong>
            )}
            {(editor.stale || editor.refreshed) && (
              <p role="status">
                {t(
                  editor.stale
                    ? "session.reservations.retry"
                    : "session.reservations.refreshed",
                )}
              </p>
            )}
            {editor.uncertain && <p>{t("session.reservations.uncertain")}</p>}
          </div>
        </div>
        <footer className="at-dialog-foot">
          <button
            className="hum-btn hum-btn--secondary"
            type="button"
            disabled={locked}
            onClick={close}
          >
            {t("session.reservations.cancel")}
          </button>
          <button
            className="hum-btn hum-btn--primary"
            type="submit"
            disabled={!view.command || editor.busy}
          >
            {editor.stale
              ? t("session.reservations.refresh")
              : editor.uncertain
                ? t("session.reservations.check")
                : view.action}
          </button>
        </footer>
      </form>
    </dialog>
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
): ReservationSource | undefined {
  const [epoch, reload] = useReducer((n) => n + 1, 0);
  const [signal] = useState(() => savingSignal(writeSignal));
  const syncRevision = useSyncExternalStore(signal.subscribe, signal.current);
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
    const read = () => client(siteId, orderId, abort.signal, refresh, personId);
    const put = (source: ReservationSource) => {
      if (abort.signal.aborted) return;
      // Refresh only the reservation data. A page reload would close the sheet.
      setLoaded({
        client,
        personId,
        source: liveSource(source, { signal, read, put, reload }),
      });
    };
    setLoaded((previous) =>
      matches(previous) && previous
        ? { ...previous, source: { ...previous.source, refreshing: true } }
        : previous,
    );
    void read().then(put, () => {
      if (abort.signal.aborted) return;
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
  }, [client, orderId, siteId, personId, online, epoch, syncRevision, signal]);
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
