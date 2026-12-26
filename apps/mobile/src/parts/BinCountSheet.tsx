import {
  type BinCountInput,
  countQuantityValid,
  type PartBinView,
  countRegisterWords as shelf,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { newDeviceId } from "../auth/device-id.ts";
import { Field, Note, PrimaryButton } from "../auth/ui";
import { DetentSheet, SheetScrollView } from "../shell/DetentSheet";
import { SheetInsets } from "../shell/frame";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, useShell } from "../shell/ui";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import { SheetHeader } from "../sites/ui";
import type { PartsApi } from "./api.ts";
import { stockCopy } from "./copy.ts";
import { Quiet } from "./facts";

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
  const { colors, type } = useShell();
  const [leftQuantity, setLeftQuantity] = useState(false);
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState(false);
  const [attempt, setAttempt] = useState<BinCountInput>();
  const [attemptedOnline, setAttemptedOnline] = useState(false);
  const { changed, setSent } = useSentDraft({ quantity, reason });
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
          setSent(null);
          setRefused(true);
          setMessage(words.refused);
        }
      } else {
        setSent({ quantity, reason });
        setMessage(words.failed);
      }
    } catch {
      if (!active.current) return;
      if (online) setSent({ quantity, reason });
      setMessage(words.failed);
    } finally {
      started.current = false;
      if (active.current) setSaving(false);
    }
  };
  const leaveForm = useLeaveForm(!saving && changed, null);
  const close = () => {
    if (!started.current) leaveForm(onClose);
  };
  return (
    <DetentSheet
      background={colors.canvas}
      mayClose={() => {
        if (changed) close();
        return !changed && !started.current;
      }}
      onClose={onClose}
    >
      <SheetInsets top={0}>
        <PinnedBarScope
          style={styles.fill}
          bar={
            <PinnedActionBar>
              <PrimaryButton
                label={!online && queue ? shelf.queue : words.save}
                loadingLabel={stockCopy.saving}
                loading={saving}
                disabled={
                  !valid ||
                  (!online &&
                    (!queue ||
                      (assignmentId !== undefined && attemptedOnline))) ||
                  refused
                }
                onPress={() => void save()}
              />
            </PinnedActionBar>
          }
        >
          {(bottom) => (
            <SheetScrollView
              style={styles.fill}
              obscured={bottom}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[
                styles.body,
                { paddingBottom: (bottom ?? 0) + spacing.lg },
              ]}
            >
              <SheetHeader
                title={words.action}
                cancel={stockCopy.cancel}
                onClose={close}
              />
              <View>
                <Quiet>
                  {siteName} · {bin.storeroom_name}
                </Quiet>
                <HumText
                  type="body-large"
                  text={type.rowTitle}
                  color={colors.textPrimary}
                >
                  {bin.bin_name}
                </HumText>
                <HumText
                  type="body-large"
                  text={type.fact}
                  color={colors.textPrimary}
                >
                  {part}
                </HumText>
              </View>
              <Field
                label={words.quantity}
                unit={unit}
                inputMode="decimal"
                placeholder={shelf.quantityHint}
                editable={!attempt}
                value={quantity}
                onChangeText={setQuantity}
                onBlur={() => setLeftQuantity(true)}
                error={
                  leftQuantity && quantity && !countQuantityValid(quantity)
                    ? shelf.quantityError
                    : undefined
                }
              />
              <Field
                label={words.reason}
                editable={!attempt}
                maxLength={500}
                value={reason}
                onChangeText={setReason}
              />
              {message ? (
                <Note tone="redline" icon="alert" body={message} />
              ) : null}
            </SheetScrollView>
          )}
        </PinnedBarScope>
      </SheetInsets>
    </DetentSheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: {
    gap: spacing.xl,
    paddingTop: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
});
