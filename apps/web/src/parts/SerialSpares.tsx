import { t } from "@hum/i18n/session";
import {
  confirmSerialSpare,
  type PartSummary,
  type SerialSpare,
  type SerialSpareCommand,
  type SerialSpareOutcome,
  type SerialSpares,
  serialSpareCommand,
  serialSpareState,
} from "@hum/session";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Radio, RadioGroup } from "@/radio.tsx";
import { Modal, Primary, Secondary } from "../asset-types/TypeDialogs.tsx";
import type { PartsApi } from "../parts-api.ts";
import { useLeaveAsk } from "../shell/useLeaveAsk.tsx";

export function SerialSparesSection({
  api,
  site,
  part,
  online,
  onOpen,
  onOpenRepairOrder,
  onStockChanged,
  onSignedOut,
}: {
  api: PartsApi;
  site: string;
  part: PartSummary;
  online: boolean;
  onOpen: () => void;
  onOpenRepairOrder?: (id: string) => void;
  onStockChanged: () => void;
  onSignedOut: () => void;
}) {
  const [list, setList] = useState<SerialSpares | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const read = useCallback(
    async (signal?: AbortSignal) => {
      const result = await api.serialSpares?.(site, part.id, signal);
      if (!result || signal?.aborted) return false;
      setFailed(!result.ok);
      if (result.ok) setList(result.value);
      else {
        const code = result.error.error;
        if (code === "signed_out" || code === "session_ended") onSignedOut();
        if (
          code === "role_refused" ||
          code === "not_found" ||
          (code === "server_error" &&
            [401, 403, 404].includes(result.error.status))
        ) {
          setList(null);
          setOpen(null);
        }
      }
      return result.ok;
    },
    [api, site, part.id, onSignedOut],
  );

  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    void read(controller.signal);
    return () => controller.abort();
  }, [online, read]);

  if (!api.serialSpares || list?.tracked === false || (!online && !list))
    return null;
  const spare = list?.spares.find((row) => row.cycle.id === open);
  return (
    <section className="parts-bins-section serial-spares">
      <h3>{t("session.serial-spare.heading")}</h3>
      {failed ? (
        <p role="status">
          {t("session.serial-spare.unavailable")}{" "}
          {online && (
            <button
              type="button"
              className="hum-btn"
              onClick={() => void read()}
            >
              {t("session.serial-spare.retry")}
            </button>
          )}
        </p>
      ) : !list ? (
        <p role="status">{t("session.serial-spare.loading")}</p>
      ) : list.spares.length === 0 ? (
        <p>{t("session.serial-spare.empty")}</p>
      ) : null}
      {!online && <p role="status">{t("session.serial-spare.offline")}</p>}
      {list?.spares.map((row) => (
        <button
          key={row.cycle.id}
          type="button"
          className="serial-spare-row"
          onClick={() => {
            onOpen();
            setOpen(row.cycle.id);
            if (online) void read();
          }}
        >
          <span>
            <strong>{row.cycle.serial_number}</strong>
            {row.repair_order && <small>{row.repair_order.code}</small>}
          </span>
          <span>{t(`session.serial-spare.${serialSpareState(row)}`)}</span>
        </button>
      ))}
      {spare && (
        <SerialSpareDialog
          key={spare.cycle.id}
          part={part}
          onOpenRepairOrder={onOpenRepairOrder}
          spare={spare}
          online={online}
          close={() => setOpen(null)}
          save={async (command) => {
            const answer = await api.serialSpareAction?.(
              site,
              spare.cycle.id,
              command,
            );
            if (!answer) return "uncertain";
            if (answer.ok) {
              setList((value) =>
                confirmSerialSpare(value, spare.cycle.id, command),
              );
              if (command.kind === "release") onStockChanged();
              await read();
              return "saved";
            }
            const code = answer.error.error;
            if (code === "signed_out" || code === "session_ended")
              onSignedOut();
            if (
              code === "no_connection" ||
              (code === "server_error" && answer.error.status >= 500)
            )
              return "uncertain";
            await read();
            return "changed";
          }}
        />
      )}
    </section>
  );
}

function SerialSpareDialog({
  part,
  spare,
  onOpenRepairOrder,
  online,
  close,
  save,
}: {
  part: PartSummary;
  spare: SerialSpare;
  onOpenRepairOrder?: (id: string) => void;
  online: boolean;
  close: () => void;
  save: (
    command: SerialSpareCommand,
  ) => Promise<"saved" | "uncertain" | "changed">;
}) {
  const group = useId();
  const [choice, setChoice] = useState<SerialSpareOutcome | null>(null);
  const [retry, setRetry] = useState<SerialSpareCommand | null>(null);
  const [message, setMessage] = useState<"uncertain" | "changed" | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const inspect = spare.eligibility.inspect && !spare.inspection_pending;
  const release = spare.eligibility.release;
  const actionable = online && (inspect || release);
  const label = inspect ? "inspect" : release ? "release" : "details";
  const leaving = useLeaveAsk({ dirty: choice !== null, onClose: close });
  async function submit() {
    if (running.current || !online) return;
    const next = serialSpareCommand(
      spare,
      retry?.id ?? crypto.randomUUID(),
      choice,
      online,
    );
    if (!next) return;
    running.current = true;
    setBusy(true);
    const result = await save(retry ?? next);
    setBusy(false);
    running.current = false;
    setMessage(result === "saved" ? null : result);
    setRetry(result === "uncertain" ? (retry ?? next) : null);
    if (result === "saved") close();
    if (result === "changed") setChoice(null);
  }
  const action = t(
    retry ? "session.serial-spare.retry" : `session.serial-spare.${label}`,
  );
  return (
    <>
      <Modal
        width={480}
        // Only an inspection has something to fill in.
        className={
          inspect && online ? "part-dialog" : "part-dialog at-confirm-sheet"
        }
        title={t(`session.serial-spare.${label}`)}
        intro={`${part.name} · ${spare.cycle.serial_number}`}
        busy={busy}
        onClose={leaving.close}
        onSubmit={() => void submit()}
        body={
          <>
            {spare.repair_order &&
              (onOpenRepairOrder ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary serial-spare-order"
                  disabled={busy}
                  onClick={() => {
                    close();
                    if (spare.repair_order)
                      onOpenRepairOrder(spare.repair_order.id);
                  }}
                >
                  {t("session.serial-spare.openOrder", {
                    code: spare.repair_order.code,
                  })}
                </button>
              ) : (
                <p>
                  {t("session.serial-spare.order")} · {spare.repair_order.code}
                </p>
              ))}
            <p role="status">
              {t(`session.serial-spare.${serialSpareState(spare)}`)}
            </p>
            {spare.inspector && (
              <p>
                {t("session.serial-spare.inspector", {
                  name: spare.inspector.name,
                  at: new Date(spare.inspector.at).toLocaleString(),
                })}
              </p>
            )}
            {spare.state.kind === "passed" && (
              <dl>
                <dt>{t("session.serial-spare.bin")}</dt>
                <dd>{spare.return_bin}</dd>
                <dt>{t("session.serial-spare.projected")}</dt>
                <dd>{spare.projected_available}</dd>
              </dl>
            )}
            {spare.state.kind === "failed" && (
              <p>{t("session.serial-spare.failedHelp")}</p>
            )}
            {!online && (
              <p role="status">
                {t(
                  release
                    ? "session.serial-spare.releaseOffline"
                    : "session.serial-spare.offline",
                )}
              </p>
            )}
            {inspect && online && (
              <RadioGroup
                aria-label={t("session.serial-spare.result")}
                label={t("session.serial-spare.result")}
                name={group}
                orientation="horizontal"
                value={choice}
                isDisabled={busy || Boolean(retry)}
                onChange={(value) => {
                  if (value === "pass" || value === "fail") setChoice(value);
                }}
                optionsClassName="serial-spare-result-options"
              >
                {(["pass", "fail"] as const).map((outcome) => (
                  <Radio key={outcome} value={outcome}>
                    {t(`session.serial-spare.${outcome}`)}
                  </Radio>
                ))}
              </RadioGroup>
            )}
            {message && (
              <p className="hum-field-error" role="alert">
                {t(`session.serial-spare.${message}`)}
              </p>
            )}
          </>
        }
        note=""
        actions={
          <>
            <Secondary
              busy={busy}
              label={t(
                actionable
                  ? "session.serial-spare.cancel"
                  : "session.serial-spare.done",
              )}
              onClick={leaving.close}
            />
            {actionable && (
              <Primary
                busy={busy}
                online={online}
                disabled={inspect && !choice}
                label={action}
                busyLabel={action}
              />
            )}
          </>
        }
      />
      {leaving.question}
    </>
  );
}
