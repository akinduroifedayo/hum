import { t } from "@hum/i18n/web";
import {
  type BinCountAssignmentCommand,
  type BinCountAssignmentOptions,
  binCountAssignmentPath,
  parseBinCountAssignmentOptions,
} from "@hum/session";
import { useEffect, useState } from "react";
import { Select } from "@/select.tsx";
import { humFetch } from "../api-call.ts";
import { Modal, Primary, Row, Secondary } from "../asset-types/TypeDialogs.tsx";
import { guestCopy } from "../guest-copy.ts";
import { partsCopy } from "../parts-copy.ts";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";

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
  const leave = useLeaveAsk({
    dirty: Boolean(guestId || binId),
    onClose: close,
  });
  const action = assigned ? copy.revoke : copy.confirm;
  async function send() {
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
  }
  return (
    <>
      <Modal
        width={480}
        className={`part-dialog${assigned ? " at-confirm-sheet" : ""}`}
        title={assigned ? copy.revoke : copy.assign}
        intro={label}
        busy={busy}
        onClose={leave.close}
        onSubmit={send}
        body={
          <>
            {assigned ? (
              <p>
                {assigned.guest_name} · {binLabel(assigned)}
              </p>
            ) : (
              <>
                <Row label={copy.pickGuest}>
                  {(control) => (
                    <Select
                      {...control}
                      disabled={busy}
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
                    </Select>
                  )}
                </Row>
                <Row label={copy.pickBin}>
                  {(control) => (
                    <Select
                      {...control}
                      disabled={busy}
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
                    </Select>
                  )}
                </Row>
                {guest && bin ? (
                  <p>
                    {guest.name} · {binLabel(bin)}
                  </p>
                ) : null}
              </>
            )}
            {failed ? (
              <p className="hum-field-error" role="alert">
                {copy.failed}
              </p>
            ) : null}
          </>
        }
        note=""
        actions={
          <>
            <Secondary
              busy={busy}
              label={partsCopy.addPartDialog.cancel}
              onClick={leave.close}
            />
            <Primary
              busy={busy}
              online={online}
              disabled={!command}
              label={action}
              busyLabel={action}
            />
          </>
        }
      />
      {leave.question}
    </>
  );
}
