import {
  type PartSummary,
  type Session,
  type Shipment,
  transferWords as w,
} from "@hum/session";
import { useEffect, useState } from "react";
import { FormSheet, SecondaryAction } from "../asset-types/ui";
import type { PartsApi } from "./api.ts";
import { Quiet } from "./facts";
import { TransferNote, Transfers } from "./Transfers.tsx";

export function TransferNotice({
  api,
  projectionId,
  site,
  session,
  online,
  onSignedOut,
  onClose,
}: {
  api: NonNullable<PartsApi["transferNotice"]>;
  projectionId: string;
  site: string;
  session: Session;
  online: boolean;
  onSignedOut: () => void;
  onClose: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [record, setRecord] = useState<{
    shipment: Shipment;
    part: PartSummary;
  } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!online || record) return;
    let current = true;
    async function load() {
      setError("");
      try {
        const shipment = await api.lookup(site, projectionId);
        const part = await api.transfers(site, shipment.part_id).detail();
        if (current) setRecord({ shipment, part });
      } catch (cause) {
        if (!current) return;
        const reason = cause instanceof Error ? cause.message : "";
        if (reason === "signed_out" || reason === "session_ended")
          onSignedOut();
        setError(reason === "unreachable" ? w.failed : w.unavailable);
      }
    }
    void load();
    return () => {
      current = false;
    };
  }, [api, site, projectionId, online, attempt, onSignedOut, record]);

  if (record)
    return (
      <Transfers
        api={api.transfers}
        site={site}
        session={session}
        part={record.part}
        record={{
          id: record.shipment.id,
          read: () => api.lookup(site, projectionId),
        }}
        online={online}
        signedOut={onSignedOut}
        updated={() => {}}
        history={false}
        onClose={onClose}
      />
    );
  const trouble = online ? error : w.offline;
  return (
    <FormSheet
      androidSystemInsets
      title={w.heading}
      dismiss={{ label: w.cancel }}
      onClose={onClose}
    >
      {trouble ? (
        <TransferNote
          action={
            online ? (
              <SecondaryAction
                label={w.retry}
                onPress={() => setAttempt((n) => n + 1)}
              />
            ) : undefined
          }
        >
          {trouble}
        </TransferNote>
      ) : (
        <Quiet live>{w.load}</Quiet>
      )}
    </FormSheet>
  );
}
