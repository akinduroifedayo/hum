import { t } from "@hum/i18n/web";
import {
  type BinCountAssignmentCommand,
  type BinCountAssignmentOptions,
  binCountAssignmentPath,
  parseBinCountAssignmentOptions,
} from "@hum/session";
import { useEffect, useId, useRef, useState } from "react";
import { humFetch } from "../api-call.ts";
import { guestCopy } from "../guest-copy.ts";
import { useModalDialog } from "../modal-dialog.ts";
import { partsCopy } from "../parts-copy.ts";

const copy = {
  assign: t("web.work-orders.assignBinCount.open"),
  confirm: t("web.work-orders.assignBinCount.confirm"),
  revoke: t("web.work-orders.assignBinCount.revoke"),
  noGuest: t("web.work-orders.assignBinCount.noGuest"),
  noBin: t("web.work-orders.assignBinCount.noBin"),
  pickGuest: t("web.work-orders.assignBinCount.pickGuest"),
  pickBin: t("web.work-orders.assignBinCount.pickBin"),
  failed: t("web.work-orders.assignBinCount.failed"),
};
type Bin = BinCountAssignmentOptions["bins"][number];
const binLabel = (bin: Bin) =>
  `${bin.part_name} · ${bin.storeroom_name} · ${bin.bin_name}`;

export function AssignBinCount({
  order,
  label,
  online,
}: {
  order: string;
  label: string;
  online: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<BinCountAssignmentOptions>();
  const [failed, setFailed] = useState(false);
  const [revision, refresh] = useState(0);
  const path = binCountAssignmentPath(order);
  useEffect(() => {
    if (!online) return;
    const abort = new AbortController();
    setFailed(false);
    void (async () => {
      try {
        const answer = await humFetch(path, { signal: abort.signal });
        const data =
          answer.ok && parseBinCountAssignmentOptions(await answer.json());
        if (abort.signal.aborted) return;
        if (data) setOptions(data);
        else setFailed(true);
      } catch {
        if (!abort.signal.aborted) setFailed(true);
      }
    })();
    return () => abort.abort();
  }, [path, online, revision]);
  const assigned = options?.assignment;
  return (
    <section className="wo-plan" aria-label={guestCopy.assignedBinCount}>
      <div className="wo-plan-head">
        <h2 className="hum-type-title-section">{guestCopy.assignedBinCount}</h2>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={!online || (!options && !failed)}
          onClick={() => (failed ? refresh((n) => n + 1) : setOpen(true))}
        >
          {failed ? copy.failed : assigned ? copy.revoke : copy.assign}
        </button>
      </div>
      {assigned ? (
        <p>
          {assigned.guest_name} · {binLabel(assigned)}
        </p>
      ) : null}
      {open && options && !failed ? (
        <Confirmation
          options={options}
          label={label}
          online={online}
          close={() => setOpen(false)}
          save={async (command) => {
            const result = await humFetch(path, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(command),
            });
            if (!result.ok) return false;
            setOpen(false);
            refresh((n) => n + 1);
            return true;
          }}
        />
      ) : null}
    </section>
  );
}

function Confirmation({
  options,
  label,
  online,
  close,
  save,
}: {
  options: BinCountAssignmentOptions;
  label: string;
  online: boolean;
  close: () => void;
  save: (command: BinCountAssignmentCommand) => Promise<boolean>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  useModalDialog(ref);
  const [guestId, setGuest] = useState("");
  const [binId, setBin] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const guest = options.guests.find(({ id }) => id === guestId);
  const bin = options.bins.find(({ id }) => id === binId);
  const assigned = options.assignment;
  const command = assigned
    ? { kind: "revoke" as const, assignment_id: assigned.id }
    : guest && bin
      ? { kind: "assign" as const, guest_id: guest.id, bin_id: bin.id }
      : null;
  return (
    <dialog
      ref={ref}
      className="parts-dialog guest-bin-assignment-dialog"
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
    >
      <h2 id={title} className="hum-type-title-section">
        {assigned ? copy.revoke : copy.assign}
      </h2>
      <p>{label}</p>
      <form
        className="parts-form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!command || busy || !online) return;
          setBusy(true);
          setFailed(false);
          try {
            if (!(await save(command))) setFailed(true);
          } catch {
            setFailed(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        {assigned ? (
          <p>
            {assigned.guest_name} · {binLabel(assigned)}
          </p>
        ) : (
          <>
            <label className="parts-field">
              {copy.pickGuest}
              <select
                value={guestId}
                onChange={(event) => setGuest(event.target.value)}
              >
                <option value="">
                  {options.guests.length ? copy.pickGuest : copy.noGuest}
                </option>
                {options.guests.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="parts-field">
              {copy.pickBin}
              <select
                value={binId}
                onChange={(event) => setBin(event.target.value)}
              >
                <option value="">
                  {options.bins.length ? copy.pickBin : copy.noBin}
                </option>
                {options.bins.map((row) => (
                  <option key={row.id} value={row.id}>
                    {binLabel(row)}
                  </option>
                ))}
              </select>
            </label>
            {guest && bin ? (
              <p>
                {guest.name} · {binLabel(bin)}
              </p>
            ) : null}
          </>
        )}
        {failed ? <p role="alert">{copy.failed}</p> : null}
        <div className="parts-dialog-actions">
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={busy}
            onClick={close}
          >
            {partsCopy.addPartDialog.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={!command || busy || !online}
          >
            {assigned ? copy.revoke : copy.confirm}
          </button>
        </div>
      </form>
    </dialog>
  );
}
