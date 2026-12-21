import { t } from "@hum/i18n/mobile";
import {
  defaultLabelOptions,
  type LabelRecord,
  type LabelSize,
  labelCount,
  labelKey,
  labelSizes,
  labelStocks,
  MAX_LABEL_COPIES,
  spokenText,
  type Units,
} from "@hum/session";
import { nativeMonoFallback, radius, spacing } from "@hum/tokens";
import { useMemo, useState } from "react";
import { Modal, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { PrimaryButton } from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { filterOptions } from "../shell/filter-options.ts";
import { Screen, useBottomInset } from "../shell/frame";
import { screenMargin, touchTarget } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, useShell } from "../shell/ui";
import { BarButton, ScreenBar, Snackbar } from "../sites/ui";
import { labelCopy as words } from "./copy.ts";
import { PhoneLabel } from "./PhoneLabel";
import {
  mayHandOff,
  type PhoneHandoff,
  type PhonePrint,
  printOrder,
} from "./print.ts";

export function PrintScreen({
  records,
  initial,
  units,
  server,
  onPrint,
  onClose,
}: {
  records: readonly LabelRecord[];
  initial: readonly LabelRecord[];
  units: Units;
  server: string;
  /** Makes the PDF, records the print and hands it off; throws when it can't. */
  onPrint: (print: PhonePrint) => Promise<void>;
  onClose: () => void;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const bottomInset = useBottomInset();
  const target = touchTarget[platform].size;
  const [options, setOptions] = useState(() => defaultLabelOptions(units));
  const [copies, setCopies] = useState<ReadonlyMap<string, number>>(
    () => new Map(initial.map((r) => [labelKey(r), 1])),
  );
  const [finding, setFinding] = useState<string | null>(null);
  const [busy, setBusy] = useState<PhoneHandoff | null>(null);
  const [failed, setFailed] = useState<PhoneHandoff | null>(null);
  useBack(onClose, busy === null);

  const chosen = useMemo(
    () =>
      printOrder(records).flatMap((r) => {
        const n = copies.get(labelKey(r));
        return n ? [{ ...r, copies: n }] : [];
      }),
    [records, copies],
  );
  const matches =
    finding === null
      ? chosen
      : printOrder([
          ...filterOptions(records, finding, (record) =>
            [record.code, record.name].join(" "),
          ),
        ]);
  const shown = finding === null ? chosen : matches.slice(0, 40);
  const mayPrint = mayHandOff(chosen) && busy === null;
  const labels = labelCount(chosen);
  const queued = chosen.find((r) => r.code === null);
  const first = chosen[0];

  const setCount = (key: string, n: number) =>
    setCopies((was) => {
      const next = new Map(was);
      if (n <= 0) next.delete(key);
      else next.set(key, Math.min(MAX_LABEL_COPIES, n));
      return next;
    });

  const run = async (handoff: PhoneHandoff) => {
    if (!mayPrint) return;
    setBusy(handoff);
    setFailed(null);
    try {
      await onPrint({ records: chosen, options, handoff });
    } catch {
      setFailed(handoff);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <Screen style={[styles.fill, { backgroundColor: colors.canvas }]}>
        <ScreenBar
          kind="screen"
          title={words.printTitle}
          leading={
            <BarButton label={words.back} icon="close" onPress={onClose} />
          }
        />
        <PinnedBarScope
          bar={
            <PinnedActionBar>
              <Press
                label={words.share}
                onPress={mayPrint ? () => run("share") : undefined}
                style={[
                  styles.step,
                  { minHeight: target, opacity: mayPrint ? 1 : 0.45 },
                ]}
              >
                <HumText type="body" color={colors.textPrimary}>
                  {words.share}
                </HumText>
              </Press>
              <PrimaryButton
                label={words.print(labels)}
                loadingLabel={words.preparing}
                loading={busy === "print"}
                disabled={!mayPrint}
                onPress={() => run("print")}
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
            >
              <View style={styles.chips} accessibilityRole="radiogroup">
                {labelSizes.map((size: LabelSize) => {
                  const on = options.size === size;
                  return (
                    <Press
                      key={size}
                      label={words.sizes[size]}
                      role="radio"
                      state={{ selected: on }}
                      onPress={() => setOptions((o) => ({ ...o, size }))}
                      style={[
                        styles.chip,
                        {
                          minHeight: target,
                          borderColor: on
                            ? colors.textPrimary
                            : colors.hairline,
                          backgroundColor: on
                            ? colors.surfaceElevated
                            : colors.surface,
                        },
                      ]}
                    >
                      <HumText
                        type="body"
                        color={on ? colors.textPrimary : colors.textPrimary}
                      >
                        {words.sizes[size]}
                      </HumText>
                    </Press>
                  );
                })}
              </View>
              {options.size === "sheet" ? (
                <View style={styles.chips}>
                  {labelStocks.map((stock) => (
                    <Press
                      key={stock}
                      label={words.stock[stock]}
                      role="radio"
                      state={{ selected: options.stock === stock }}
                      onPress={() => setOptions((old) => ({ ...old, stock }))}
                      style={[
                        styles.chip,
                        {
                          minHeight: target,
                          borderColor:
                            options.stock === stock
                              ? colors.textPrimary
                              : colors.hairline,
                        },
                      ]}
                    >
                      <HumText type="meta" color={colors.textPrimary}>
                        {words.stock[stock]}
                      </HumText>
                    </Press>
                  ))}
                  <Press
                    label={words.cutGuides}
                    role="checkbox"
                    state={{ checked: options.cut_guides }}
                    onPress={() =>
                      setOptions((old) => ({
                        ...old,
                        cut_guides: !old.cut_guides,
                      }))
                    }
                    style={[
                      styles.chip,
                      {
                        minHeight: target,
                        borderColor: options.cut_guides
                          ? colors.textPrimary
                          : colors.hairline,
                      },
                    ]}
                  >
                    <HumText type="meta" color={colors.textPrimary}>
                      {words.cutGuides}
                    </HumText>
                  </Press>
                </View>
              ) : null}
              <View
                style={[
                  styles.preview,
                  { backgroundColor: colors.surfaceSubtle },
                ]}
              >
                {first ? (
                  <PhoneLabel
                    record={first}
                    server={server}
                    size={options.size}
                    stock={options.stock}
                    width={options.size === "standard" ? 160 : 260}
                    monoFamily={nativeMonoFallback[platform]}
                  />
                ) : (
                  <HumText type="body" color={colors.textMuted}>
                    {words.nothingChosen}
                  </HumText>
                )}
              </View>
              {queued ? (
                <HumText type="meta" color={colors.textSecondary}>
                  {words.queuedNote(queued.name)}
                </HumText>
              ) : null}
              <Press
                label={finding === null ? words.addMore : words.doneChoosing}
                onPress={() => setFinding(finding === null ? "" : null)}
                style={[styles.step, { minHeight: target }]}
              >
                <HumText type="body" color={colors.textPrimary}>
                  {finding === null ? words.addMore : words.doneChoosing}
                </HumText>
              </Press>
              {finding !== null ? (
                <TextInput
                  accessibilityLabel={spokenText(words.findLabel)}
                  placeholder={words.findLabel}
                  placeholderTextColor={colors.textMuted}
                  value={finding}
                  returnKeyType="search"
                  clearButtonMode="while-editing"
                  onChangeText={setFinding}
                  autoCorrect={false}
                  spellCheck={false}
                  style={{
                    minHeight: target,
                    color: colors.textPrimary,
                    backgroundColor: colors.surface,
                    paddingHorizontal: spacing.md,
                  }}
                />
              ) : null}
              {finding !== null ? (
                <HumText
                  type="meta"
                  color={colors.textSecondary}
                  accessibilityLiveRegion="polite"
                >
                  {matches.length
                    ? t("mobile.review.labels", {
                        shown: shown.length,
                        total: matches.length,
                      })
                    : t("mobile.review.noLabels")}
                </HumText>
              ) : null}
              {shown.map((r) => {
                const key = labelKey(r);
                const n = copies.get(key) ?? 0;
                return (
                  <View
                    key={key}
                    style={[
                      styles.row,
                      {
                        borderColor:
                          r.code === null ? colors.amber : colors.hairline,
                      },
                    ]}
                  >
                    <View style={styles.rowText}>
                      <HumText
                        type="body"
                        color={colors.textPrimary}
                        lines={{ normal: 2, large: "wrap" }}
                      >
                        {r.name}
                      </HumText>
                      <HumText
                        type="meta"
                        color={colors.textSecondary}
                        mono={r.code !== null}
                      >
                        {r.code ?? `${words.noCodeYet} · ${words.queued}`}
                      </HumText>
                    </View>
                    <View
                      style={styles.stepper}
                      accessibilityLabel={spokenText(words.copiesOf(r.name))}
                    >
                      <Press
                        label={n <= 1 ? words.remove(r.name) : words.fewer}
                        onPress={n > 0 ? () => setCount(key, n - 1) : undefined}
                        style={[styles.step, { width: target, height: target }]}
                      >
                        <HumText type="body" color={colors.textPrimary}>
                          {words.fewerMark}
                        </HumText>
                      </Press>
                      <HumText type="body" color={colors.textPrimary} mono>
                        {words.copies(n)}
                      </HumText>
                      <Press
                        label={words.more}
                        onPress={
                          n >= MAX_LABEL_COPIES
                            ? undefined
                            : () => setCount(key, n + 1)
                        }
                        style={[styles.step, { width: target, height: target }]}
                      >
                        <HumText type="body" color={colors.textPrimary}>
                          {words.moreMark}
                        </HumText>
                      </Press>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          )}
        </PinnedBarScope>
        {failed ? (
          <Snackbar
            text={words.failed}
            action={{ label: words.tryAgain, onPress: () => run(failed) }}
            bottom={bottomInset + 120}
          />
        ) : null}
      </Screen>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: { padding: screenMargin, gap: spacing.md },
  chips: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  chip: {
    paddingHorizontal: spacing.md,
    justifyContent: "center",
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  preview: {
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
    borderRadius: radius.lg,
    minHeight: 140,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
  },
  rowText: { flex: 1, gap: 2 },
  stepper: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  step: {
    alignItems: "center",
    justifyContent: "center",
  },
});
