import {
  currentSite,
  dayWithYear,
  type GuestWorkRow,
  type Session,
  type WorkOrderDetail,
  workOrderStatusLabels,
} from "@hum/session";
import { useCallback, useEffect, useState } from "react";
import type { GuestsApi } from "../guest-api.ts";
import { guestCopy } from "../guest-copy.ts";
import {
  type GuestAction,
  guestActions,
  guestMinutes,
  guestToday,
} from "../guest-model.ts";
import type { WorkOrdersApi } from "../work-orders-api.ts";
import "../guest.css";

type Page = "today" | "account";
type Load<T> =
  | { kind: "loading" }
  | { kind: "failed"; offline: boolean }
  | { kind: "ready"; value: T };

/**
 * A contractor guest's web (#176): two destinations, Today and Your
 * account. Today lists only the work orders assigned to them; one opens to
 * start it, run their own timer and mark it Complete. The close-out and
 * photos are on the phone.
 */
export function GuestShell({
  session,
  personId,
  guests,
  works,
  onSignOut,
}: {
  session: Session & { guest: { ends_on: string } };
  personId: string;
  guests: GuestsApi;
  works: WorkOrdersApi;
  onSignOut: () => void;
}) {
  const [page, setPage] = useState<Page>("today");
  const [open, setOpen] = useState<string | null>(null);
  const site = currentSite(session);
  return (
    <div className="guest-shell">
      <nav className="guest-dock" aria-label={site.name}>
        <span className="guest-site">{site.name}</span>
        {(["today", "account"] as const).map((p) => (
          <button
            key={p}
            type="button"
            className="guest-tab"
            aria-current={page === p ? "page" : undefined}
            onClick={() => {
              setPage(p);
              setOpen(null);
            }}
          >
            {p === "today" ? guestCopy.today : guestCopy.account}
          </button>
        ))}
      </nav>
      <main className="guest-main">
        {page === "account" ? (
          <Account session={session} onSignOut={onSignOut} />
        ) : open ? (
          <Work
            id={open}
            personId={personId}
            works={works}
            onBack={() => setOpen(null)}
          />
        ) : (
          <Today guests={guests} onOpen={setOpen} />
        )}
      </main>
    </div>
  );
}

function Today({
  guests,
  onOpen,
}: {
  guests: GuestsApi;
  onOpen: (id: string) => void;
}) {
  const [rows, setRows] = useState<Load<GuestWorkRow[]>>({ kind: "loading" });
  const load = useCallback(async () => {
    setRows({ kind: "loading" });
    const got = await guests.work();
    setRows(
      got.ok
        ? { kind: "ready", value: got.value.work_orders }
        : { kind: "failed", offline: got.error.error === "no_connection" },
    );
  }, [guests]);
  useEffect(() => {
    void load();
  }, [load]);

  if (rows.kind === "loading")
    return (
      <p className="guest-note" aria-busy="true">
        {guestCopy.loading}
      </p>
    );
  if (rows.kind === "failed")
    return (
      <div className="guest-note">
        <p>{rows.offline ? guestCopy.reconnect : guestCopy.loadFailed}</p>
        <button
          type="button"
          className="guest-button"
          onClick={() => void load()}
        >
          {guestCopy.retry}
        </button>
      </div>
    );
  const today = guestToday(rows.value);
  const groups = [
    [guestCopy.working, today.working],
    [guestCopy.upNext, today.upNext],
    [guestCopy.waiting, today.waiting],
  ] as const;
  return (
    <>
      <h1 className="guest-title">{guestCopy.today}</h1>
      {groups.every(([, list]) => list.length === 0) ? (
        <p className="guest-note">{guestCopy.none}</p>
      ) : (
        groups.map(([title, list]) =>
          list.length === 0 ? null : (
            <section key={title} className="guest-group" aria-label={title}>
              <h2 className="guest-group-title">{title}</h2>
              <ul className="guest-list">
                {list.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      className="guest-row"
                      onClick={() => onOpen(row.id)}
                    >
                      <span className="guest-row-title">{row.title}</span>
                      <span className="guest-row-meta">
                        {[
                          row.code,
                          row.place,
                          workOrderStatusLabels[row.status],
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ),
        )
      )}
    </>
  );
}

function Work({
  id,
  personId,
  works,
  onBack,
}: {
  id: string;
  personId: string;
  works: WorkOrdersApi;
  onBack: () => void;
}) {
  const [detail, setDetail] = useState<Load<WorkOrderDetail>>({
    kind: "loading",
  });
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const got = await works.detail(id);
    setDetail(
      got.ok
        ? { kind: "ready", value: got.value }
        : { kind: "failed", offline: got.error.error === "no_connection" },
    );
  }, [works, id]);
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (action: GuestAction, from: WorkOrderDetail) => {
    setBusy(true);
    setNote(null);
    const got =
      action.kind === "move"
        ? await works.move(from.work_order.id, action.move)
        : await works.logTime(from.work_order.id, { kind: action.entry });
    setBusy(false);
    if (got.ok) setDetail({ kind: "ready", value: got.value });
    else
      setNote(
        got.error.error.startsWith("work_order_closeout")
          ? guestCopy.closeOutOnPhone
          : got.error.error === "no_connection"
            ? guestCopy.reconnect
            : guestCopy.refused,
      );
  };

  const back = (
    <button type="button" className="guest-link" onClick={onBack}>
      {guestCopy.back}
    </button>
  );
  if (detail.kind === "loading")
    return (
      <>
        {back}
        <p className="guest-note" aria-busy="true">
          {guestCopy.loading}
        </p>
      </>
    );
  if (detail.kind === "failed")
    return (
      <>
        {back}
        <div className="guest-note">
          <p>{detail.offline ? guestCopy.reconnect : guestCopy.loadFailed}</p>
          <button
            type="button"
            className="guest-button"
            onClick={() => void load()}
          >
            {guestCopy.retry}
          </button>
        </div>
      </>
    );
  const value = detail.value;
  const order = value.work_order;
  const now = new Date().toISOString();
  const label = (action: GuestAction) =>
    action.kind === "timer"
      ? action.entry === "start"
        ? guestCopy.startTimer
        : guestCopy.stopTimer
      : action.move.kind === "start"
        ? guestCopy.start
        : guestCopy.complete;
  return (
    <>
      {back}
      <h1 className="guest-title">{order.title}</h1>
      <p className="guest-row-meta">
        {[order.code, workOrderStatusLabels[order.status]]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {order.description ? (
        <p className="guest-body">{order.description}</p>
      ) : null}
      <p className="guest-body">
        {guestCopy.yourTime(guestMinutes(value, personId, now))}
      </p>
      <div className="guest-actions">
        {guestActions(value, personId, now).map((action) => (
          <button
            key={label(action)}
            type="button"
            className="guest-button"
            disabled={busy}
            onClick={() => void act(action, value)}
          >
            {label(action)}
          </button>
        ))}
      </div>
      {note ? (
        <p className="guest-note" role="status">
          {note}
        </p>
      ) : null}
    </>
  );
}

function Account({
  session,
  onSignOut,
}: {
  session: Session & { guest: { ends_on: string } };
  onSignOut: () => void;
}) {
  return (
    <>
      <h1 className="guest-title">{guestCopy.account}</h1>
      <p className="guest-body">
        <span className="guest-row-title">{session.person.name}</span>{" "}
        <span className="guest-badge">{guestCopy.badge}</span>
      </p>
      <p className="guest-body">{guestCopy.site(currentSite(session).name)}</p>
      <p className="guest-body">
        {guestCopy.endsOn(dayWithYear(session.guest.ends_on))}
      </p>
      <p className="guest-body">{guestCopy.boundary}</p>
      <button type="button" className="guest-button" onClick={onSignOut}>
        {guestCopy.signOut}
      </button>
    </>
  );
}
