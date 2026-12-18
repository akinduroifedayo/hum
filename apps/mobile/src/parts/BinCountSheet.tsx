import { type BinCountInput, type PartBinView, spokenText } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, TextInput } from "react-native";
import { newDeviceId } from "../auth/device-id.ts";
import { DetentSheet, SheetScrollView } from "../shell/DetentSheet";
import { HumText, useShell } from "../shell/ui";
import type { PartsApi } from "./api.ts";
import { stockCopy } from "./copy.ts";
import { VendorButton, VendorNote } from "./vendor-controls";

const words = stockCopy.binCount;

export function BinCountSheet({
  siteId,
  siteName,
  part,
  bin,
  version,
  assignmentId,
  send,
  queue,
  online,
  onClose,
  onSaved,
  onSignedOut,
}: {
  siteId: string;
  siteName: string;
  part: string;
  bin: Pick<PartBinView, "id" | "storeroom_name" | "bin_name">;
  assignmentId?: string;
  version: number;
  send: NonNullable<PartsApi["submitBinCount"]>;
  queue?: PartsApi["queueBinCount"];
  online: boolean;
  onClose: () => void;
  onSaved: (outcome: "posted" | "awaiting_approval" | "pending") => void;
  onSignedOut: () => void;
}) {
  const { colors } = useShell();
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState(false);
  const [attempt, setAttempt] = useState<BinCountInput>();
  const [attemptedOnline, setAttemptedOnline] = useState(false);
  const started = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const valid =
    /^(?:0|[1-9][0-9]{0,10})(?:\.[0-9]{1,3})?$/.test(quantity) &&
    !!reason.trim();
  const save = async () => {
    if (
      !valid ||
      (!online &&
        (!queue || (assignmentId !== undefined && attemptedOnline))) ||
      refused ||
      started.current
    )
      return;
    started.current = true;
    setSaving(true);
    setMessage("");
    const request = attempt ?? {
      id: assignmentId ?? newDeviceId(),
      counted_at: new Date().toISOString(),
      balance_version: version,
      quantity,
      reason: reason.trim(),
    };
    setAttempt(request);
    try {
      if (!online) {
        if (queue?.(siteId, bin.id, request)) onSaved("pending");
        else setMessage(words.failed);
        return;
      }
      setAttemptedOnline(true);
      const response = await send(siteId, bin.id, request);
      if (!active.current) return;
      if (response.kind === "ok") {
        onSaved(response.value);
      } else if (response.kind === "refused") {
        if (
          response.error.error === "signed_out" ||
          response.error.error === "session_ended"
        )
          onSignedOut();
        else {
          setRefused(true);
          setMessage(words.refused);
        }
      } else {
        setMessage(words.failed);
      }
    } catch {
      if (active.current) setMessage(words.failed);
    } finally {
      started.current = false;
      if (active.current) setSaving(false);
    }
  };
  const field = [
    styles.field,
    { color: colors.textPrimary, borderColor: colors.controlLine },
  ];
  return (
    <DetentSheet
      background={colors.surface}
      mayClose={() => !started.current}
      onClose={onClose}
    >
      <SheetScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.body}
      >
        <HumText type="title-section" color={colors.textPrimary}>
          {words.action}
        </HumText>
        <VendorNote>
          {siteName} · {part} · {bin.storeroom_name} · {bin.bin_name}
        </VendorNote>
        <HumText type="row-title" color={colors.textPrimary}>
          {words.quantity}
        </HumText>
        <TextInput
          accessibilityLabel={spokenText(words.quantity)}
          inputMode="decimal"
          editable={!attempt}
          value={quantity}
          onChangeText={setQuantity}
          style={field}
        />
        <HumText type="row-title" color={colors.textPrimary}>
          {words.reason}
        </HumText>
        <TextInput
          accessibilityLabel={spokenText(words.reason)}
          editable={!attempt}
          maxLength={500}
          value={reason}
          onChangeText={setReason}
          style={field}
        />
        {message && <VendorNote error>{message}</VendorNote>}
        <VendorButton
          disabled={
            !valid ||
            (!online &&
              (!queue || (assignmentId !== undefined && attemptedOnline))) ||
            saving ||
            refused
          }
          onPress={save}
        >
          {words.save}
        </VendorButton>
      </SheetScrollView>
    </DetentSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.sm, padding: spacing.md },
  field: {
    borderWidth: 1,
    borderRadius: radius.sm,
    minHeight: 48,
    padding: spacing.sm,
  },
});
