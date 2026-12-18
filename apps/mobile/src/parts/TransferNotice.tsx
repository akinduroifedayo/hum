import {
  type PartSummary,
  type Session,
  type Shipment,
  transferWords as w,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useState } from "react";
import { Modal, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { HumText, useShell } from "../shell/ui";
import type { PartsApi } from "./api.ts";
import { Transfers } from "./Transfers.tsx";
import {
  VendorButton as Button,
  VendorNote as Note,
} from "./vendor-controls.tsx";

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
  const { colors } = useShell();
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

  return (
    <Modal presentationStyle="pageSheet" visible onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface }}>
        {record ? (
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
        ) : (
          <View style={{ padding: spacing.md, gap: spacing.md }}>
            <HumText type="title-section" color={colors.textPrimary}>
              {w.heading}
            </HumText>
            <Note>{!online ? w.offline : error || w.load}</Note>
            {online && error ? (
              <Button onPress={() => setAttempt((n) => n + 1)}>
                {w.retry}
              </Button>
            ) : null}
            <Button onPress={onClose}>{w.cancel}</Button>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}
