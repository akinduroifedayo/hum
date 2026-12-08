import { t } from "@hum/i18n/mobile";
import {
  type OtherCostCategory,
  type OtherCostInput,
  spokenText,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useLayoutEffect, useRef, useState } from "react";
import {
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { useSafeWidth, useTopInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, useShell, useShellStatus } from "../shell/ui";
import { type PhoneMedia, PhotoCamera } from "./Attachments";
import { workOrderCopy as words } from "./copy.ts";
import { deleteFile } from "./media-files.ts";
import {
  type AddOtherCost,
  type OtherCostOrder,
  otherCostDraftInput,
} from "./other-cost.ts";
import { Choice, Input } from "./WorkOrdersScreen";

export interface PhoneOtherCost {
  currency: string;
  categories: readonly OtherCostCategory[];
  add: (order: OtherCostOrder, input: OtherCostInput) => AddOtherCost;
}

type ReceiptDraft =
  | { kind: "captured"; uri: string }
  | { kind: "queued"; uri: string; mediaId: string };

const removePreview = (uri: string) => void deleteFile(uri).catch(() => {});

export function AddOtherCostSheet({
  order,
  cost,
  mayAdd,
  media,
  onClose,
  onSaved,
}: {
  order: OtherCostOrder;
  cost: PhoneOtherCost;
  mayAdd: boolean;
  media?: PhoneMedia;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { colors, platform, fontScale, reduceMotion } = useShell();
  const { connection } = useShellStatus();
  const top = useTopInset();
  const narrow = useSafeWidth() < 340 || fontScale >= largeTextScale;
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ReceiptDraft | null>(null);
  const [camera, setCamera] = useState<{ open: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const current = useRef({ order, cost, mayAdd, media, onSaved });
  const live = useRef(false);
  useLayoutEffect(() => {
    current.current = { order, cost, mayAdd, media, onSaved };
  }, [order, cost, mayAdd, media, onSaved]);
  useLayoutEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const preview = receipt?.uri;
  useLayoutEffect(
    () => () => {
      if (preview) removePreview(preview);
    },
    [preview],
  );

  const cancel = () => {
    live.current = false;
    onClose();
  };
  const cameraClose = () => {
    if (camera) camera.open = false;
    setCamera(null);
  };
  const submit = async () => {
    if (!live.current || !mayAdd || submitting.current) return;
    const input = otherCostDraftInput(
      description,
      amount,
      category,
      cost.categories,
    );
    if (!input) {
      setProblem(t("mobile.work-orders.otherCost.invalid"));
      return;
    }
    submitting.current = true;
    setBusy(true);
    setProblem(null);
    Keyboard.dismiss();

    const stillAllowed = () =>
      current.current.mayAdd &&
      current.current.cost.categories.some(
        (choice) => choice.key === input.category_key,
      );
    try {
      let mediaId = receipt?.kind === "queued" ? receipt.mediaId : null;
      if (receipt?.kind === "captured") {
        if (!media) {
          setProblem(t("mobile.work-orders.otherCost.receiptUnavailable"));
          return;
        }
        const attached = await media.attach(
          order.id,
          { kind: "photo", uri: receipt.uri, durationMs: null },
          {
            mayQueue: () =>
              live.current && stillAllowed() && !!current.current.media,
          },
        );
        if (!live.current) return;
        if (!attached.ok) {
          setProblem(attached.problem);
          return;
        }
        mediaId = attached.media_id;
        setReceipt({ ...receipt, kind: "queued", mediaId });
      }
      if (!live.current) return;
      const latest = current.current;
      if (!stillAllowed()) {
        setProblem(t("mobile.work-orders.otherCost.unavailable"));
        return;
      }
      const result = latest.cost.add(latest.order, {
        ...input,
        receipt_media_id: mediaId,
      });
      if (result.ok) {
        live.current = false;
        latest.onSaved();
      } else setProblem(t("mobile.work-orders.otherCost.unavailable"));
    } catch {
      if (live.current) setProblem(t("mobile.work-orders.otherCost.failed"));
    } finally {
      submitting.current = false;
      if (live.current) setBusy(false);
    }
  };

  const receiptAction = receipt
    ? t("mobile.work-orders.otherCost.retake")
    : t("mobile.work-orders.otherCost.takePhoto");
  const add = t("mobile.work-orders.otherCost.add");
  const ios = platform === "ios";
  return (
    <Modal
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle={ios ? "formSheet" : "fullScreen"}
      onRequestClose={cancel}
    >
      <KeyboardAvoidingView
        behavior="padding"
        style={[
          styles.fill,
          {
            backgroundColor: colors.canvas,
            paddingTop: ios ? spacing.sm : top,
          },
        ]}
      >
        <View style={styles.header}>
          <TextButton label={words.cancel} onPress={cancel} />
          <HumText
            type="body-large"
            color={colors.textPrimary}
            accessibilityRole="header"
            style={styles.title}
          >
            {t("mobile.work-orders.otherCost.title")}
          </HumText>
        </View>
        <PinnedBarScope
          bar={
            <PinnedActionBar>
              <PrimaryButton
                label={add}
                loading={busy}
                disabled={!mayAdd}
                onPress={() => void submit()}
              />
            </PinnedActionBar>
          }
        >
          {(clearance) => (
            <ScrollView
              contentContainerStyle={[
                styles.body,
                clearance === null ? null : { paddingBottom: clearance },
              ]}
              keyboardShouldPersistTaps="handled"
            >
              <Input
                label={t("mobile.work-orders.otherCost.description")}
                value={description}
                onChange={setDescription}
                editable={!busy}
              />
              <View style={narrow ? styles.stack : styles.columns}>
                <View style={styles.fill}>
                  <Input
                    label={t("mobile.work-orders.otherCost.amount", {
                      currency: cost.currency,
                    })}
                    value={amount}
                    keyboard="decimal-pad"
                    onChange={setAmount}
                    editable={!busy}
                  />
                </View>
                <View style={styles.fill}>
                  <Choice
                    label={t("mobile.work-orders.otherCost.category")}
                    placeholder={t("mobile.work-orders.otherCost.choose")}
                    value={category}
                    options={cost.categories.map(({ key, name }) => ({
                      value: key,
                      label: name,
                    }))}
                    onChange={setCategory}
                    disabled={busy}
                  />
                </View>
              </View>
              {media || receipt ? (
                <View style={styles.stack}>
                  <HumText type="body" color={colors.textSecondary}>
                    {t("mobile.work-orders.otherCost.receipt")}
                  </HumText>
                  <View style={styles.actions}>
                    {preview ? (
                      <Image
                        accessibilityLabel={spokenText(
                          t("mobile.work-orders.otherCost.preview"),
                        )}
                        accessible
                        source={{ uri: preview }}
                        style={styles.preview}
                      />
                    ) : null}
                    {receipt?.kind === "queued" ? (
                      <HumText type="meta" color={colors.textSecondary}>
                        {t("mobile.work-orders.otherCost.receiptQueued")}
                      </HumText>
                    ) : (
                      <>
                        {media && mayAdd ? (
                          <PrimaryButton
                            label={receiptAction}
                            leading={
                              <Icon
                                name="camera"
                                size={20}
                                color={colors.textPrimary}
                              />
                            }
                            tone="secondary"
                            disabled={busy}
                            onPress={() => {
                              Keyboard.dismiss();
                              setCamera({ open: true });
                            }}
                          />
                        ) : null}
                        {receipt && !busy ? (
                          <TextButton
                            label={t("mobile.work-orders.otherCost.remove")}
                            onPress={() => setReceipt(null)}
                          />
                        ) : null}
                      </>
                    )}
                  </View>
                </View>
              ) : null}
              {connection === "offline" ? (
                <HumText type="body" color={colors.textSecondary}>
                  {t("mobile.work-orders.otherCost.offline")}
                </HumText>
              ) : null}
              {problem || !mayAdd ? (
                <View accessibilityLiveRegion="polite">
                  <HumText type="body" color={colors.redlineText}>
                    {mayAdd
                      ? problem
                      : t("mobile.work-orders.otherCost.unavailable")}
                  </HumText>
                </View>
              ) : null}
            </ScrollView>
          )}
        </PinnedBarScope>
      </KeyboardAvoidingView>
      {camera && media && mayAdd ? (
        <PhotoCamera
          onClose={cameraClose}
          onTaken={(uri) => {
            if (
              !live.current ||
              !camera.open ||
              !current.current.media ||
              !current.current.mayAdd
            ) {
              removePreview(uri);
              return;
            }
            cameraClose();
            setProblem(null);
            setReceipt({ kind: "captured", uri });
          }}
        />
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: screenMargin,
  },
  title: { flex: 1, fontWeight: "600" },
  body: { padding: screenMargin, gap: spacing.md },
  columns: { flexDirection: "row", gap: spacing.sm },
  stack: { gap: spacing.sm },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  preview: { width: 72, height: 72, borderRadius: radius.md },
});
