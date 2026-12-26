import {
  pmPartChoiceCopy as copy,
  type DraftPartSuggestion,
  type LinkedPlannedPart,
  pmPartChoice,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { FormSheet, InfoRow, SecondaryAction } from "../asset-types/ui";
import { Field, Note, SearchField } from "../auth/ui";
import { HumText, useShell } from "../shell/ui";
import { useLeaveForm } from "../sites/leave-form.ts";
import { Panel } from "../work-orders/blocks";
import type { PhonePms } from "./PmsScreen";

export function PmPartChoice({
  data,
  initial,
  quantity: originalQuantity,
  original,
  searchFirst,
  sent = null,
  busy = false,
  onCancel,
  onConfirm,
}: {
  data: PhonePms;
  initial: DraftPartSuggestion | null;
  quantity: string;
  original?: string | null;
  searchFirst?: boolean;
  /** What a save that Hum never answered sent. */
  sent?: LinkedPlannedPart | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (value: LinkedPlannedPart) => void;
}) {
  const { colors } = useShell();
  const { siteId, partsApi, online, onLost } = data;
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(searchFirst || !initial);
  const [initialId] = useState(initial?.part_id);
  const [choice, setChoice] = useState(initial);
  const [quantityAtOpen] = useState(originalQuantity);
  const [quantity, setQuantity] = useState(quantityAtOpen);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    items: DraftPartSuggestion[] | null;
  } | null>(null);
  const key = JSON.stringify([siteId, query, retry]);
  const items = result?.key === key ? result.items : undefined;
  const value = choice && pmPartChoice(choice, quantity);
  const changed =
    (choice?.part_id !== initialId || quantity !== quantityAtOpen) &&
    (!sent ||
      value?.part_id !== sent.part_id ||
      value.quantity !== sent.quantity);

  useEffect(() => {
    if (!online || !searching) return;
    let current = true;
    const timer = setTimeout(async () => {
      const answer = await partsApi.listParts(siteId, query);
      if (!current) return;
      if (
        answer.kind === "refused" &&
        (answer.error.error === "signed_out" ||
          answer.error.error === "session_ended")
      ) {
        onLost(answer.error.error);
      }
      setResult({
        key,
        items:
          answer.kind === "ok"
            ? answer.value.parts.map((part) => ({
                part_id: part.id,
                part_code: part.code,
                name: part.name,
                stock_unit: part.stock_unit,
              }))
            : null,
      });
    }, 180);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key, siteId, query, online, searching, partsApi, onLost]);

  const leaveForm = useLeaveForm(!busy && changed, sent?.name ?? null);
  return (
    <FormSheet
      title={copy.choose}
      fullScreenOnIOS
      onClose={() => {
        if (!busy) leaveForm(onCancel);
      }}
      confirm={
        searching
          ? undefined
          : {
              label: copy.confirm,
              disabled: !value || !online || busy,
              busy,
              onPress: () => {
                if (value) onConfirm(value);
              },
            }
      }
    >
      <View style={styles.body}>
        {original ? (
          <HumText type="body" color={colors.textSecondary}>
            {copy.original} · {original}
          </HumText>
        ) : null}
        {!online ? (
          <Note tone="neutral" icon="no-connection" body={copy.offline} />
        ) : searching ? (
          <>
            <SearchField
              label={copy.search}
              value={query}
              onChangeText={setQuery}
            />
            {items === undefined ? (
              <HumText
                type="body"
                color={colors.textSecondary}
                accessibilityLiveRegion="polite"
              >
                {copy.loading}
              </HumText>
            ) : items === null ? (
              <>
                <Note tone="amber" icon="alert" body={copy.unavailable} />
                <SecondaryAction
                  label={copy.retry}
                  onPress={() => setRetry(retry + 1)}
                />
              </>
            ) : items.length === 0 ? (
              <HumText type="body" color={colors.textSecondary}>
                {copy.noResults}
              </HumText>
            ) : (
              <Panel>
                {items.map((item) => (
                  <InfoRow
                    key={item.part_id}
                    label={item.name}
                    detail={[item.part_code, item.stock_unit].join(" · ")}
                    onPress={() => {
                      setChoice(item);
                      setSearching(false);
                    }}
                  />
                ))}
              </Panel>
            )}
          </>
        ) : choice ? (
          <>
            <Panel>
              <InfoRow label={choice.name} detail={choice.part_code} plain />
            </Panel>
            <Field
              label={[copy.quantity, choice.stock_unit].join(" · ")}
              value={quantity}
              onChangeText={setQuantity}
              keyboardType="decimal-pad"
              error={
                quantity !== "" && !value ? copy.invalidQuantity : undefined
              }
            />
            {!busy ? (
              <SecondaryAction
                label={copy.change}
                onPress={() => setSearching(true)}
              />
            ) : null}
          </>
        ) : null}
      </View>
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.sm },
});
