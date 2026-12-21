import {
  type BinCountInput,
  countQuantityValid,
  type PartBinView,
  countRegisterWords as shelf,
  spokenText,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { newDeviceId } from "../auth/device-id.ts";
import { DetentSheet, SheetScrollView } from "../shell/DetentSheet";
import { HumText, Press, useShell } from "../shell/ui";
import type { PartsApi } from "./api.ts";
import { stockCopy } from "./copy.ts";
import { VendorButton, VendorNote } from "./vendor-controls";

const words = stockCopy.binCount;

export function BinCountSheet({
  siteId,
  siteName,
  part,
  unit,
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
  unit?: string;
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
  const [leftQuantity, setLeftQuantity] = useState(false);
  const [focus, setFocus] = useState<"quantity" | "reason" | null>(null);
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
  const valid = countQuantityValid(quantity) && !!reason.trim();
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
        <View style={styles.head}>
          <HumText
            type="title-section"
            accessibilityRole="header"
            color={colors.textPrimary}
            style={styles.flex}
          >
            {words.action}
          </HumText>
          <Press
            label={stockCopy.cancel}
            onPress={saving ? undefined : onClose}
            state={{ disabled: saving }}
            style={styles.close}
          >
            <HumText type="body-large" color={colors.textSecondary}>
              {stockCopy.cancel}
            </HumText>
          </Press>
        </View>
        <HumText type="meta" color={colors.textSecondary}>
          {siteName} · {bin.storeroom_name}
        </HumText>
        <View
          style={[
            styles.head,
            styles.identity,
            { borderColor: colors.hairline },
          ]}
        >
          <HumText mono type="title-section" color={colors.textPrimary}>
            {bin.bin_name}
          </HumText>
          <HumText
            type="row-title"
            style={styles.flex}
            color={colors.textPrimary}
          >
            {part}
          </HumText>
        </View>
        <HumText type="row-title" color={colors.textPrimary}>
          {words.quantity}
          {unit ? ` · ${unit}` : ""}
        </HumText>
        <TextInput
          accessibilityLabel={spokenText(words.quantity)}
          inputMode="decimal"
          onFocus={() => setFocus("quantity")}
          onBlur={() => {
            setLeftQuantity(true);
            setFocus(null);
          }}
          placeholder={shelf.quantityHint}
          placeholderTextColor={colors.textMuted}
          editable={!attempt}
          value={quantity}
          onChangeText={setQuantity}
          style={[field, focus === "quantity" && { borderColor: colors.focus }]}
        />
        {leftQuantity && !!quantity && !countQuantityValid(quantity) && (
          <VendorNote error>{shelf.quantityError}</VendorNote>
        )}
        <HumText type="row-title" color={colors.textPrimary}>
          {words.reason}
        </HumText>
        <TextInput
          accessibilityLabel={spokenText(words.reason)}
          editable={!attempt}
          onFocus={() => setFocus("reason")}
          onBlur={() => setFocus(null)}
          maxLength={500}
          value={reason}
          onChangeText={setReason}
          style={[field, focus === "reason" && { borderColor: colors.focus }]}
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
          {saving
            ? stockCopy.saving
            : !online && queue
              ? shelf.queue
              : words.save}
        </VendorButton>
      </SheetScrollView>
    </DetentSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.sm, padding: spacing.lg },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  flex: { flex: 1 },
  close: { minHeight: 48, justifyContent: "center" },
  identity: {
    paddingBottom: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: spacing.sm,
    flexWrap: "wrap",
  },
  field: {
    fontSize: 16,
    borderWidth: 1,
    borderRadius: radius.sm,
    minHeight: 48,
    padding: spacing.sm,
  },
});
