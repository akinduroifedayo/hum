import { t } from "@hum/i18n/mobile";
import { spokenText, workOrderStatusLabels } from "@hum/session";
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import { type ReactNode, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { choiceLook } from "../primitives.ts";
import { ActionButton } from "../shell/action-button";
import {
  DetentSheet,
  type DetentSheetHandle,
  SheetFirstField,
  SheetScrollView,
} from "../shell/DetentSheet";
import { SheetInsets } from "../shell/frame";
import { Icon } from "../shell/icons";
import { screenMargin } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, useShell } from "../shell/ui";
import {
  activeFilters,
  type ListChoice,
  listSorts,
  sortNames,
  type WorkList,
  withoutFilters,
  withSort,
} from "./list.ts";

function Choice({
  label,
  count,
  on,
  role,
  onPress,
}: {
  label: string;
  count?: number;
  on: boolean;
  /** One of a set, or on and off by itself. */
  role: "radio" | "checkbox";
  onPress: () => void;
}) {
  const { colors, type, platform } = useShell();
  const ios = platform === "ios";
  const ink = on ? colors.link : colors.textPrimary;
  return (
    <Press
      role={role}
      label={count === undefined ? label : `${label}, ${count}`}
      state={{ checked: on }}
      onPress={onPress}
      style={[
        styles.choice,
        choiceLook(colors, on, { x: spacing.lg, y: spacing.sm }),
        { minHeight: phoneSizes.target[platform] },
      ]}
    >
      {on && !ios ? (
        <Icon name="check" size={iconSize.compact} color={ink} />
      ) : null}
      <HumText
        type="body"
        text={type.checkReason}
        color={ink}
        style={[styles.shrink, styles.medium]}
      >
        {label}
        {count === undefined ? null : (
          <HumText
            type="body"
            text={type.checkReason}
            tabular
            color={on ? ink : colors.textSecondary}
          >
            {` ${count}`}
          </HumText>
        )}
      </HumText>
    </Press>
  );
}

function Group({
  title,
  radios = false,
  children,
}: {
  title: string;
  radios?: boolean;
  children: ReactNode;
}) {
  const { colors, type } = useShell();
  return (
    <View style={styles.group}>
      <HumText
        type="body-large"
        text={type.rowTitle}
        color={colors.textPrimary}
        accessibilityRole="header"
      >
        {title}
      </HumText>
      <View
        {...(radios && {
          accessibilityRole: "radiogroup",
          accessibilityLabel: spokenText(title),
        })}
        style={styles.choices}
      >
        {children}
      </View>
    </View>
  );
}

/** Sort and filters. Each choice applies at once; the button only closes. */
export function WorkFilterSheet({
  choice,
  list,
  onChange,
  onClose,
}: {
  choice: ListChoice;
  list: WorkList;
  onChange: (choice: ListChoice) => void;
  onClose: () => void;
}) {
  const { colors, type, platform } = useShell();
  const sheet = useRef<DetentSheetHandle>(null);
  const [bar, setBar] = useState<number | null>(null);
  const names = sortNames();
  const any = activeFilters(choice).length > 0;
  return (
    <DetentSheet
      ref={sheet}
      firstField
      background={colors.canvas}
      onClose={onClose}
    >
      <SheetInsets top={0}>
        <PinnedBarScope
          style={styles.fill}
          onBarHeight={setBar}
          bar={
            <PinnedActionBar>
              <ActionButton
                label={t("mobile.work-orders.list.showJobs", {
                  count: list.rows.length,
                })}
                onPress={() => sheet.current?.dismiss()}
              />
            </PinnedActionBar>
          }
        >
          {(bottom) => (
            <SheetScrollView
              style={styles.fill}
              obscured={bottom}
              contentContainerStyle={[
                styles.body,
                { paddingBottom: (bottom ?? 0) + spacing.lg },
              ]}
            >
              <SheetFirstField bar={bar}>
                <View style={styles.groups}>
                  <View style={styles.top}>
                    <HumText
                      type="title-page"
                      text={type.recordTitle}
                      color={colors.textPrimary}
                      accessibilityRole="header"
                      style={styles.title}
                    >
                      {t("mobile.work-orders.list.filter")}
                    </HumText>
                    <Press
                      label={t("mobile.work-orders.list.clearSpoken")}
                      onPress={
                        any ? () => onChange(withoutFilters(choice)) : undefined
                      }
                      style={[
                        styles.clear,
                        { minHeight: phoneSizes.target[platform] },
                      ]}
                    >
                      <HumText
                        type="body-large"
                        text={type.rowTitle}
                        color={any ? colors.focus : colors.textMuted}
                      >
                        {t("mobile.work-orders.list.clear")}
                      </HumText>
                    </Press>
                  </View>
                  <Group title={t("mobile.work-orders.list.sort")} radios>
                    {listSorts.map((sort) => (
                      <Choice
                        key={sort}
                        role="radio"
                        label={names[sort]}
                        on={list.sort === sort}
                        onPress={() => onChange(withSort(choice, sort))}
                      />
                    ))}
                  </Group>
                  <Group title={t("mobile.work-orders.list.show")}>
                    {list.offers.mine ? (
                      <Choice
                        role="checkbox"
                        label={t("mobile.work-orders.list.mine")}
                        count={list.mine}
                        on={choice.mine}
                        onPress={() =>
                          onChange({ ...choice, mine: !choice.mine })
                        }
                      />
                    ) : null}
                    {list.offers.unplanned ? (
                      <Choice
                        role="checkbox"
                        label={t("mobile.work-orders.list.unplanned")}
                        count={list.unplanned}
                        on={choice.unplanned}
                        onPress={() =>
                          onChange({ ...choice, unplanned: !choice.unplanned })
                        }
                      />
                    ) : null}
                    {list.offers.complete ? (
                      <Choice
                        role="checkbox"
                        label={workOrderStatusLabels.complete}
                        count={list.complete}
                        on={choice.complete}
                        onPress={() =>
                          onChange({ ...choice, complete: !choice.complete })
                        }
                      />
                    ) : null}
                    <Choice
                      role="checkbox"
                      label={t("mobile.work-orders.list.plan")}
                      on={choice.plan}
                      onPress={() =>
                        onChange({ ...choice, plan: !choice.plan })
                      }
                    />
                  </Group>
                </View>
              </SheetFirstField>
            </SheetScrollView>
          )}
        </PinnedBarScope>
      </SheetInsets>
    </DetentSheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  medium: { fontWeight: "500" },
  body: { paddingHorizontal: screenMargin, paddingTop: spacing.sm },
  groups: { gap: spacing.xl },
  top: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.md,
  },
  title: { flexGrow: 1, flexShrink: 1 },
  clear: { justifyContent: "center", paddingLeft: spacing.md },
  group: { gap: spacing.md },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm - 2,
    maxWidth: "100%",
  },
});
