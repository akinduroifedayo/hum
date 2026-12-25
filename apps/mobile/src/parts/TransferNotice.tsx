import { type Session, transferView, transferWords as w } from "@hum/session";
import { type Ref, useEffect, useImperativeHandle, useState } from "react";
import { SecondaryAction } from "../asset-types/ui";
import { useWindowLeave, type WindowHandle } from "../shell/window-leave.ts";
import type { PartsApi } from "./api.ts";
import { Quiet } from "./facts";
import {
  type OpenTransfer,
  TransferNote,
  TransferSheet,
  useTransferForm,
} from "./Transfers.tsx";

export function TransferNotice({
  ref,
  api,
  projectionId,
  site,
  session,
  online,
  onSignedOut,
  onClose,
}: {
  ref?: Ref<WindowHandle>;
  api: NonNullable<PartsApi["transferNotice"]>;
  projectionId: string;
  site: string;
  session: Session;
  online: boolean;
  onSignedOut: () => void;
  onClose: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [record, setRecord] = useState<OpenTransfer | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!online || record) return;
    let current = true;
    async function load() {
      setError("");
      try {
        const shipment = await api.lookup(site, projectionId);
        const part = await api.transfers(site, shipment.part_id).detail();
        if (!current) return;
        const view = transferView({
          api: api.transfers,
          site,
          session,
          part,
          record: {
            id: shipment.id,
            read: () => api.lookup(site, projectionId),
          },
          online,
          signedOut: onSignedOut,
          updated: () => {},
        });
        setRecord({ view, part });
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
  }, [api, site, session, projectionId, online, attempt, onSignedOut, record]);

  const form = useTransferForm(record, {
    siteName: session.sites.find(({ id }) => id === site)?.name ?? "",
    online,
    alone: true,
  });
  const { modal, leave } = useWindowLeave(onClose);
  useImperativeHandle(ref, () => ({
    dismiss(then) {
      if (!form?.sending) leave(then);
      return !form?.sending;
    },
  }));
  const trouble = online ? error : w.offline;
  const waiting = trouble ? (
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
  );
  // One sheet from the first moment to the last: an iPhone doesn't open a
  // second one while the first is still sliding away.
  return (
    <TransferSheet
      modal={modal}
      close={onClose}
      {...(form ?? { children: waiting })}
    />
  );
}
