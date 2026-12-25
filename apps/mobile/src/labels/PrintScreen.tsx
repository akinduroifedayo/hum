import { t } from "@hum/i18n/mobile";
import {
  defaultLabelOptions,
  type LabelRecord,
  type LabelSize,
  type LabelStock,
  labelCount,
  labelKey,
  labelSizes,
  labelStocks,
  MAX_LABEL_COPIES,
  spokenText,
  type Units,
} from "@hum/session";
import { nativeMonoFallback, spacing } from "@hum/tokens";
import { type ComponentRef, useMemo, useRef, useState } from "react";
import {
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import {
  PrimaryButton,
  SearchField,
  SegmentedField,
  TextButton,
} from "../auth/ui";
import { switchLook } from "../primitives";
import { useBack } from "../shell/back-handler.ts";
import { filterOptions } from "../shell/filter-options.ts";
import { Screen, useBottomInset } from "../shell/frame";
import { KeyboardRoom } from "../shell/keyboard-room";
import { screenMargin, touchTarget } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { BarButton, ScreenBar, Snackbar } from "../sites/ui";
import { Panel, PanelRow } from "../work-orders/blocks";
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
  const { colors, platform, reduceMotion, type } = useShell();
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
  const body = useRef<ScrollViewInstance>(null);
  const bodyHeight = useRef(0);
  const search = useRef<ComponentRef<typeof View>>(null);
  const searching = useRef(false);
  /**
   * The keyboard and the bar over it leave the body a strip, and the matches
   * are under the search box: so the box goes to the strip's top.
   */
  const bodyResized = (height: number) => {
    const shrank = height < bodyHeight.current;
    bodyHeight.current = height;
    const content = body.current?.getInnerViewRef();
    if (!shrank || !searching.current || !content) return;
    search.current?.measureLayout(content, (_x, y) =>
      body.current?.scrollTo({
        y: y - spacing.sm,
        animated: !reduceMotion,
      }),
    );
  };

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

  const step = (label: string, mark: string, onPress?: () => void) => (
    <Press
      label={label}
      onPress={onPress}
      style={[styles.step, { width: target, height: target }]}
    >
      <HumText
        type="body-large"
        text={type.barButton}
        color={onPress ? colors.link : colors.textMuted}
      >
        {mark}
      </HumText>
    </Press>
  );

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
        <KeyboardRoom>
          <PinnedBarScope
            bar={
              <PinnedActionBar>
                <TextButton
                  label={words.share}
                  align="stretch"
                  disabled={!mayPrint}
                  onPress={() => void run("share")}
                />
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
                ref={body}
                keyboardShouldPersistTaps="handled"
                onLayout={(e) => bodyResized(e.nativeEvent.layout.height)}
                contentContainerStyle={[
                  styles.body,
                  clearance === null ? null : { paddingBottom: clearance },
                ]}
              >
                <SegmentedField<LabelSize>
                  label={words.labelSize}
                  choices={labelSizes.map((size) => ({
                    value: size,
                    label: words.sizes[size],
                  }))}
                  value={options.size}
                  onChange={(size) => setOptions((old) => ({ ...old, size }))}
                />
                {options.size === "sheet" ? (
                  <>
                    <SegmentedField<LabelStock>
                      label={words.paperStock}
                      choices={labelStocks.map((stock) => ({
                        value: stock,
                        label: words.stock[stock],
                      }))}
                      value={options.stock}
                      onChange={(stock) =>
                        setOptions((old) => ({ ...old, stock }))
                      }
                    />
                    <Panel>
                      <PanelRow>
                        <HumText
                          type="body-large"
                          text={type.fact}
                          color={colors.textPrimary}
                          style={styles.fill}
                          accessible={false}
                          accessibilityElementsHidden
                          importantForAccessibility="no-hide-descendants"
                        >
                          {words.cutGuides}
                        </HumText>
                        <Switch
                          accessibilityLabel={spokenText(words.cutGuides)}
                          value={options.cut_guides}
                          onValueChange={(cut_guides) =>
                            setOptions((old) => ({ ...old, cut_guides }))
                          }
                          {...switchLook(colors)}
                        />
                      </PanelRow>
                    </Panel>
                  </>
                ) : null}
                <View style={styles.preview}>
                  {first ? (
                    <View
                      style={[styles.paper, { borderColor: colors.hairline }]}
                    >
                      <PhoneLabel
                        record={first}
                        server={server}
                        size={options.size}
                        stock={options.stock}
                        width={options.size === "standard" ? 160 : 260}
                        monoFamily={nativeMonoFallback[platform]}
                      />
                    </View>
                  ) : (
                    <HumText
                      type="body"
                      text={type.fact}
                      color={colors.textSecondary}
                    >
                      {words.nothingChosen}
                    </HumText>
                  )}
                </View>
                {queued ? (
                  <HumText
                    type="meta"
                    text={type.rowMeta}
                    color={colors.textSecondary}
                  >
                    {words.queuedNote(queued.name)}
                  </HumText>
                ) : null}
                <TextButton
                  label={finding === null ? words.addMore : words.doneChoosing}
                  onPress={() => setFinding(finding === null ? "" : null)}
                />
                {finding !== null ? (
                  <View ref={search} collapsable={false}>
                    <SearchField
                      label={words.findLabel}
                      value={finding}
                      onChangeText={setFinding}
                      onFocus={() => {
                        searching.current = true;
                      }}
                      onBlur={() => {
                        searching.current = false;
                      }}
                    />
                  </View>
                ) : null}
                {finding !== null ? (
                  <HumText
                    type="meta"
                    text={type.rowMeta}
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
                {shown.length > 0 ? (
                  <Panel>
                    {shown.map((r) => {
                      const key = labelKey(r);
                      const n = copies.get(key) ?? 0;
                      return (
                        <PanelRow key={key} style={styles.row}>
                          <View style={styles.rowText}>
                            <HumText
                              type="body-large"
                              text={type.rowTitle}
                              color={colors.textPrimary}
                              lines={{ normal: 2, large: "wrap" }}
                            >
                              {r.name}
                            </HumText>
                            <HumText
                              type="meta"
                              text={type.rowMeta}
                              color={
                                r.code === null
                                  ? colors.amberText
                                  : colors.textSecondary
                              }
                              mono={r.code !== null}
                            >
                              {r.code ?? `${words.noCodeYet} · ${words.queued}`}
                            </HumText>
                          </View>
                          <View
                            style={styles.stepper}
                            accessibilityLabel={spokenText(
                              words.copiesOf(r.name),
                            )}
                          >
                            {step(
                              n <= 1 ? words.remove(r.name) : words.fewer,
                              words.fewerMark,
                              n > 0 ? () => setCount(key, n - 1) : undefined,
                            )}
                            <HumText
                              type="body"
                              text={type.fact}
                              color={colors.textPrimary}
                              tabular
                            >
                              {words.copies(n)}
                            </HumText>
                            {step(
                              words.more,
                              words.moreMark,
                              n >= MAX_LABEL_COPIES
                                ? undefined
                                : () => setCount(key, n + 1),
                            )}
                          </View>
                        </PanelRow>
                      );
                    })}
                  </Panel>
                ) : null}
              </ScrollView>
            )}
          </PinnedBarScope>
        </KeyboardRoom>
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
  body: { padding: screenMargin, gap: spacing.lg },
  preview: { alignItems: "center", justifyContent: "center", minHeight: 140 },
  paper: { borderWidth: 1 },
  row: { paddingRight: spacing.unit, paddingVertical: spacing.sm },
  rowText: { flex: 1, gap: 2 },
  stepper: { flexDirection: "row", alignItems: "center" },
  step: { alignItems: "center", justifyContent: "center" },
});
