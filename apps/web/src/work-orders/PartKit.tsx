import { t } from "@hum/i18n/session";
import { t as words } from "@hum/i18n/web";
import {
  type PartKit as Kit,
  kitScope,
  kitVerifier,
  kitWords,
  mayWorkOnKit,
  PartKitEditor,
  partKitView,
  pickDraft,
  type ReservationHost,
  readyDraft,
  recoverKitEditor,
  reservationLocations,
} from "@hum/session";
import { useEffect, useReducer, useRef, useState } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/table.tsx";
import { lookIsNext } from "../look.ts";
import { useModalDialog } from "../modal-dialog.ts";
import { Icon } from "../shell/Icon.tsx";
import { TryAgain } from "../shell/States.tsx";

export function PartKit({
  host,
  focusParts,
}: {
  host: ReservationHost;
  focusParts: () => void;
}) {
  const [editor, setEditor] = useState<PartKitEditor | null>(null);
  const [message, setMessage] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [writeBlocked, setWriteBlocked] = useState(false);
  const service = host.source.kit;
  if (!service) return null;
  if ("error" in service.result) {
    if (lookIsNext() && service.result.error === "failed")
      return host.source.failed ? null : (
        <div className="nq-panel-failed" role="alert">
          <p>{kitWords.failed}</p>
          {host.online ? <TryAgain onClick={host.source.refresh} /> : null}
        </div>
      );
    return (
      <p role="status">
        {service.result.error === "unavailable"
          ? kitWords.unavailable
          : kitWords.failed}{" "}
        {service.result.error === "failed" && host.online && (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={host.source.refresh}
          >
            {kitWords.refresh}
          </button>
        )}
      </p>
    );
  }

  const kit = service.result.kit;
  const view = partKitView(kit, host.source.catalog);
  if (!view) return null;
  if (kit.reservations.length === 0 && !kit.non_stock_pending) return null;
  const mayWrite = mayWorkOnKit(host) && !writeBlocked;
  const pending = service.api.pending(kitScope(host));
  const canWrite =
    mayWrite && host.online && !host.source.refreshing && !pending;
  const verified = kitVerifier(kit, host);
  const compact =
    !!verified &&
    !view.split &&
    !view.blockers.length &&
    view.placements.length > 0 &&
    view.placements.every((p) =>
      p.rows.every((row) => row.held === 0 && row.shortage === 0),
    );
  const toggle = expanded
    ? t("session.part-kit.hideBins")
    : t("session.part-kit.showBins");
  const show = (next: PartKitEditor) => {
    setMessage("");
    setEditor(next);
  };

  return (
    <section className="wo-kit" aria-labelledby="wo-pick-list">
      <div className="wo-check-heading">
        <h3 className="hum-type-title-section" id="wo-pick-list">
          {kitWords.title}{" "}
          <span className="wo-code" title={host.order.title}>
            {host.order.code ?? host.order.id}
          </span>
        </h3>
        {compact && (
          <button
            type="button"
            className="wo-link"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {toggle}
          </button>
        )}
      </div>
      {kit.staging_spot && (
        <div className="wo-staging">
          <span>{kitWords.spot}</span>
          <strong>{kit.staging_spot}</strong>
        </div>
      )}
      {verified && (
        <p className="wo-check-state is-met">
          <Icon id="check-circle" size={16} />
          {verified}
        </p>
      )}
      {(!compact || expanded) &&
        (lookIsNext() ? (
          <PickTable
            kit={kit}
            catalog={host.source.catalog}
            onPick={
              canWrite
                ? (id) => show(new PartKitEditor(pickDraft(kit, id)))
                : undefined
            }
          />
        ) : (
          view.placements.map((placement) => (
            <div className="wo-kit-bin" key={placement.id}>
              <h4>{placement.name}</h4>
              {placement.rows.map((row) => (
                <div className="wo-kit-row" key={row.id}>
                  <div>
                    <strong>{row.name}</strong>
                    <p aria-live="polite">
                      {row.shortage > 0 && (
                        <span className="wo-needs-schedule">
                          <Icon id="warning" size={14} />{" "}
                        </span>
                      )}
                      {kitWords.progress(row.held, row.picked, row.shortage)}
                    </p>
                  </div>
                  {canWrite && row.held > 0 ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      aria-label={kitWords.openPick(row.name, row.bin)}
                      onClick={() =>
                        show(new PartKitEditor(pickDraft(kit, row.id)))
                      }
                    >
                      {kitWords.pick}
                    </button>
                  ) : row.held === 0 && row.shortage === 0 && row.picked > 0 ? (
                    <span>{kitWords.picked}</span>
                  ) : null}
                </div>
              ))}
            </div>
          ))
        ))}
      {view.split && (
        <div>
          <strong>{kitWords.split}</strong>
          {view.spots.map(({ spot, unit, text }) => (
            <p key={JSON.stringify([spot, unit])}>{text}</p>
          ))}
        </div>
      )}

      {view.nothingHeld && (
        <p className="wo-needs-schedule">{t("session.part-kit.nothingHeld")}</p>
      )}
      {!view.autoCovered &&
        view.blockers.map((blocker) => <p key={blocker}>{blocker}</p>)}
      {!kit.kit_marked_ready && view.blockers.length === 0 && (
        <p>{t("session.part-kit.awaiting")}</p>
      )}
      {view.autoCovered && <p>{t("session.part-kit.auto")}</p>}
      {canWrite && !kit.kit_marked_ready && (
        <button
          type="button"
          className={`hum-btn hum-btn--${lookIsNext() ? "secondary" : "primary"}`}
          disabled={view.blockers.length > 0}
          onClick={() => show(new PartKitEditor(readyDraft(kit)))}
        >
          {kitWords.ready}
        </button>
      )}
      {mayWrite && host.online && pending && (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => setEditor(recoverKitEditor(host, kit))}
        >
          {kitWords.check}
        </button>
      )}
      <p role="status">{message}</p>
      {editor && mayWrite && (
        <KitDialog
          host={host}
          kit={kit}
          editor={editor}
          close={() => setEditor(null)}
          finished={(result) => {
            setEditor(null);
            setMessage(result);
            requestAnimationFrame(focusParts);
          }}
          blockWrites={() => setWriteBlocked(true)}
        />
      )}
    </section>
  );
}

/** The new look's pick list: the parts table's rows in bin order, each with its pick at the end. */
function PickTable({
  kit,
  catalog,
  onPick,
}: {
  kit: Kit;
  catalog: ReservationHost["source"]["catalog"];
  onPick: ((reservationId: string) => void) | undefined;
}) {
  const rows =
    partKitView(kit, catalog)?.placements.flatMap((place) => place.rows) ?? [];
  const locations = reservationLocations(catalog);
  const partOf = new Map(
    kit.reservations.map((line) => [
      line.id,
      locations.get(line.part_bin_id)?.part,
    ]),
  );
  const canPick = (row: (typeof rows)[number]) => !!onPick && row.held > 0;
  const isPicked = (row: (typeof rows)[number]) =>
    row.held === 0 && row.shortage === 0 && row.picked > 0;
  const actions = rows.some((row) => canPick(row) || isPicked(row));
  return (
    <Table role="table" className="nq-parts" aria-labelledby="wo-pick-list">
      <TableHeader role="rowgroup">
        <TableRow role="row">
          <TableHead role="columnheader">
            {words("web.orderPage.part")}
          </TableHead>
          <TableHead role="columnheader">
            {words("web.orderPage.bin")}
          </TableHead>
          <TableHead role="columnheader" className="is-number">
            {t("session.reservations.heldCount")}
          </TableHead>
          <TableHead role="columnheader" className="is-number">
            {t("session.reservations.pickedCount")}
          </TableHead>
          <TableHead role="columnheader" className="is-number">
            {t("session.reservations.shortCount")}
          </TableHead>
          {actions ? (
            <TableHead role="columnheader">
              <span className="sr-only">{words("web.orderPage.actions")}</span>
            </TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody role="rowgroup" aria-live="polite">
        {rows.map((row) => {
          const part = partOf.get(row.id);
          return (
            <TableRow role="row" key={row.id}>
              <TableHead role="rowheader" scope="row">
                <span className="nq-part-name">{part?.name ?? row.name}</span>
                {part ? (
                  <span className="nq-part-meta">
                    <span className="nq-code">{part.code}</span> · {row.unit}
                  </span>
                ) : null}
              </TableHead>
              <TableCell role="cell" className="nq-bin">
                <span>{row.location}</span>
              </TableCell>
              <TableCell
                role="cell"
                className="is-number"
                data-label={t("session.reservations.heldCount")}
              >
                {row.held}
              </TableCell>
              <TableCell
                role="cell"
                className="is-number"
                data-label={t("session.reservations.pickedCount")}
              >
                {row.picked}
              </TableCell>
              <TableCell
                role="cell"
                className={`is-number${row.shortage > 0 ? " is-short" : ""}`}
                data-label={t("session.reservations.shortCount")}
              >
                {row.shortage > 0 ? <Icon id="warning" size={14} /> : null}
                {row.shortage}
              </TableCell>
              {actions ? (
                <TableCell role="cell" className="nq-part-actions">
                  {canPick(row) ? (
                    <button
                      type="button"
                      className="hum-btn hum-btn--secondary"
                      aria-label={kitWords.openPick(row.name, row.bin)}
                      onClick={() => onPick?.(row.id)}
                    >
                      {kitWords.pick}
                    </button>
                  ) : isPicked(row) ? (
                    kitWords.picked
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

function KitDialog({
  host,
  kit,
  editor,
  close,
  finished,
  blockWrites,
}: {
  host: ReservationHost;
  kit: Kit;
  editor: PartKitEditor;
  close: () => void;
  finished: (message: string) => void;
  blockWrites: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const spot = useRef<HTMLInputElement>(null);
  useModalDialog(dialog);
  useEffect(() => title.current?.focus(), []);
  const [, render] = useReducer((n) => n + 1, 0);
  const pending = host.source.kit?.api.pending(kitScope(host));
  const draft = editor.draft;
  const row =
    draft.kind === "pick"
      ? partKitView(kit, host.source.catalog)?.rows.get(draft.reservationId)
      : undefined;
  const needsSpot =
    draft.kind === "pick" || draft.consolidate || kit.staging_spot === null;
  const submit = async () => {
    const task = editor.submit(host, kit);
    render();
    const result = await task;
    render();
    if (result === "saved") {
      finished(
        draft.kind === "pick"
          ? t("session.part-kit.savedPick")
          : t("session.part-kit.savedReady"),
      );
    } else if (
      editor.outcome === "denied" ||
      editor.outcome === "unavailable" ||
      editor.outcome === "locked"
    ) {
      blockWrites();
      finished(editor.message ?? "");
    } else if (editor.outcome === "consolidate") {
      requestAnimationFrame(() => spot.current?.focus());
    }
  };

  return (
    <dialog
      ref={dialog}
      className="at-dialog is-480 wo-kit-dialog"
      aria-labelledby="wo-kit-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!editor.busy) close();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <header className="at-dialog-head">
          <h2
            className="hum-type-title-section"
            tabIndex={-1}
            ref={title}
            id="wo-kit-dialog-title"
          >
            {editor.title}
          </h2>
        </header>
        <div className="at-dialog-body">
          {row && (
            <p>
              {row.name} · {row.location}
            </p>
          )}
          {draft.kind === "pick" && row && (
            <label>
              {kitWords.quantity(row.unit)}
              <input
                className="hum-input"
                inputMode="decimal"
                disabled={editor.busy || !!pending}
                value={draft.quantity}
                aria-describedby="wo-kit-maximum"
                onChange={(event) => {
                  draft.quantity = event.target.value;
                  render();
                }}
              />
              <span id="wo-kit-maximum">
                {kitWords.maximum(row.held)} ·{" "}
                {t("session.part-kit.quantityHelp")}
              </span>
            </label>
          )}
          {needsSpot ? (
            <label>
              {draft.kind === "pick" ? kitWords.spot : kitWords.consolidate}
              <input
                className="hum-input"
                ref={spot}
                required
                disabled={editor.busy || !!pending}
                value={draft.spot}
                aria-describedby="wo-kit-spot-help"
                onChange={(event) => {
                  draft.spot = event.target.value;
                  render();
                }}
              />
              <span id="wo-kit-spot-help">
                {t("session.part-kit.spotHelp")}
              </span>
            </label>
          ) : (
            <p>
              {kitWords.spot} · {kit.staging_spot}
            </p>
          )}
          {editor.message && <p role="status">{editor.message}</p>}
        </div>
        <footer className="at-dialog-foot">
          <button
            className="hum-btn hum-btn--secondary"
            type="button"
            disabled={editor.busy}
            onClick={close}
          >
            {kitWords.cancel}
          </button>
          <button
            className="hum-btn hum-btn--primary"
            type="submit"
            disabled={!editor.canSubmit(host, kit)}
          >
            {pending
              ? pending.phase === "retry"
                ? kitWords.retry
                : kitWords.check
              : editor.title}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
