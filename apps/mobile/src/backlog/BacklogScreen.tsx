import {
  type Backlog,
  type BacklogFilterField,
  type BacklogGroup,
  type BacklogMeasure,
  type BacklogOrder,
  type BacklogPresentation,
  backlogCellText,
  backlogChoices,
  backlogChoiceText,
  backlogCopy,
  backlogCountText,
  backlogFilterFields,
  backlogGroupText,
  backlogListHead,
  backlogMeasureTexts,
  backlogMissingText,
  backlogNoneMissingText,
  backlogOrderCells,
  backlogOrderFacts,
  backlogPresentations,
  backlogPriorityText,
  backlogRefreshedText,
  backlogReport,
  backlogReportCopy,
  backlogSelectionDefinition,
  backlogTargetLines,
  backlogTargetText,
  clearBacklogFilters,
  creditedWords,
  filterBacklog,
  isBacklogClear,
  judgeBacklogSelection,
  measureBacklogBy,
  openBacklogGroup,
  type Priority,
  showBacklogAs,
  spokenText,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { AskParts } from "../ask/AskHum";
import {
  InfoRow,
  OptionSheet,
  SearchEmpty,
  Section,
  Segments,
  SkeletonRows,
} from "../asset-types/ui";
import { Note } from "../auth/ui";
import {
  LoadFailed,
  OfflineLines,
  RefreshFailed,
  useComplianceStore,
} from "../pm-compliance/PmComplianceScreens";
import { Layer, PushedPage, usePad } from "../pms/PmPages";
import { tabLabels } from "../shell/copy.ts";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { QuietLine } from "../shell/parts";
import { HumText, Press, useShell } from "../shell/ui";
import { codeOf } from "../work-orders/model.ts";
import type { BacklogStore } from "./store.ts";

interface BacklogProps {
  store: BacklogStore;
  timeZone: string;
  online: boolean;
  covered: boolean;
  openable: ReadonlySet<string> | null;
  change?: ReactNode;
  onOpenOrder: (id: string) => void;
}

/** Backlog pushed over a Manager's Home or the Reports overview. */
export function BacklogScreen({
  siteName,
  ask,
  backLabel = tabLabels.home,
  onClose,
  ...view
}: BacklogProps & {
  siteName: string;
  ask?: AskParts | null;
  /** The tab it opened over, which Back returns to. */
  backLabel?: string;
  onClose: () => void;
}) {
  const { store, online, covered } = view;
  useComplianceStore(store);
  const { platform } = useShell();
  const { saved, status } = store.read();
  return (
    <Layer covered={covered}>
      <PushedPage
        title={backlogCopy.title}
        detail={siteName}
        back={{ label: backLabel, onPress: onClose }}
        trailing={ask?.trigger(true)}
        underBar={ask?.strip}
        hasField
      >
        <BacklogBody {...view} />
      </PushedPage>
      {platform === "android" && online && saved && status === "failed" ? (
        <RefreshFailed
          title={backlogCopy.loadFailed}
          body={backlogCopy.errorBody}
          onRetry={() => void store.load()}
        />
      ) : null}
    </Layer>
  );
}

/**
 * Backlog under its title on the pushed page. It loads
 * only while it shows. Android's host says a failed refresh in its Snackbar.
 */
export function BacklogBody({
  store,
  timeZone,
  online,
  covered,
  openable,
  change,
  onOpenOrder,
}: BacklogProps) {
  useComplianceStore(store);
  const { platform } = useShell();
  const pad = usePad();
  useEffect(() => {
    if (online && !covered) void store.load();
  }, [store, online, covered]);
  const { saved, status } = store.read();
  const failed = online && status === "failed";
  const snackbar = platform === "android" && saved !== null;
  return (
    <>
      {!online && saved ? (
        <View style={pad}>
          <OfflineLines savedAt={saved.savedAt} timeZone={timeZone} />
        </View>
      ) : null}
      {failed && !snackbar ? (
        <View style={pad}>
          <LoadFailed
            title={backlogCopy.loadFailed}
            body={backlogCopy.errorBody}
            onRetry={() => void store.load()}
          />
        </View>
      ) : null}
      {status === "gone" ? (
        <View style={pad}>
          <Note
            tone="redline"
            icon="alert"
            title={backlogCopy.accessTitle}
            body={backlogCopy.accessBody}
          />
        </View>
      ) : saved ? (
        <Population
          store={store}
          backlog={saved.value}
          timeZone={timeZone}
          openable={openable}
          change={change}
          onOpenOrder={onOpenOrder}
        />
      ) : !online ? (
        <View style={pad}>
          <LoadFailed
            title={backlogCopy.loadFailed}
            body={backlogCopy.offlineNothing}
          />
        </View>
      ) : failed ? null : (
        <SkeletonRows rows={5} />
      )}
    </>
  );
}

function Population({
  store,
  backlog,
  timeZone,
  openable,
  change,
  onOpenOrder,
}: Pick<
  BacklogProps,
  "store" | "timeZone" | "openable" | "change" | "onOpenOrder"
> & {
  backlog: Backlog;
}) {
  const { colors } = useShell();
  const pad = usePad();
  const view = store.view();
  const { show } = store;
  const shown = backlogReport(backlog.orders, view);
  const { open, evidence } = shown;
  const { title, action } = backlogListHead(view, shown);
  const [first, second] = backlogMeasureTexts(shown, view.measure);
  const judgement = judgeBacklogSelection(shown, backlog.limits);
  const clear = {
    label: backlogReportCopy.clearFilters,
    onPress: () => show(clearBacklogFilters(view)),
  };
  return (
    <>
      <View style={pad}>
        <Segments
          label={backlogCopy.measure}
          choices={[
            { value: "count", label: backlogCopy.measureCount },
            { value: "hours", label: backlogCopy.measureHours },
          ]}
          value={view.measure}
          onChange={(measure: BacklogMeasure) =>
            show(measureBacklogBy(view, measure))
          }
          stackLarge
        />
      </View>
      <Section foot={backlogSelectionDefinition(backlog, shown.scope)}>
        <InfoRow
          plain
          label={first}
          detail={[
            second,
            backlogMissingText(shown.orders),
            ...(judgement ? [] : [backlogReportCopy.targetSubset]),
            backlogRefreshedText(backlog, timeZone),
          ].join(" · ")}
        />
        {(judgement ? backlogTargetLines(judgement) : []).map((line) => (
          <InfoRow
            key={line.measure}
            plain
            label={line.label}
            detail={backlogTargetText(line)}
            trailing={
              line.tone ? (
                <Icon
                  name={line.tone === "amber" ? "warning" : "check"}
                  size={16}
                  color={
                    line.tone === "amber" ? colors.amberText : colors.clearText
                  }
                />
              ) : undefined
            }
          />
        ))}
      </Section>
      {change}
      {isBacklogClear(shown) ? (
        <View style={pad}>
          <QuietLine text={backlogCopy.clear} spaceAbove={0} />
        </View>
      ) : (
        <>
          <Filters
            store={store}
            orders={backlog.orders}
            action={
              shown.scope === "subset" && shown.orders.length > 0
                ? clear
                : undefined
            }
          />
          <View style={pad}>
            <Segments
              label={backlogReportCopy.showAs}
              choices={backlogPresentations.map((value) => ({
                value,
                label: backlogReportCopy.presentations[value],
              }))}
              value={view.presentation}
              onChange={(as: BacklogPresentation) =>
                show(showBacklogAs(view, as))
              }
              stackLarge
            />
          </View>
          {shown.orders.length === 0 ? (
            <View style={pad}>
              <SearchEmpty
                title={backlogReportCopy.noMatches}
                body={backlogReportCopy.noMatchesBody}
                reset={clear}
              />
            </View>
          ) : (
            <>
              {view.presentation === "bars" ? (
                <Section
                  title={backlogReportCopy.byPriority}
                  foot={backlogReportCopy.targetSubset}
                >
                  {shown.groups.map((group) => (
                    <PriorityBar
                      key={group.priority}
                      group={group}
                      maxOrderCount={Math.max(
                        ...shown.groups.map((each) => each.orders.length),
                      )}
                      open={group.priority === open?.priority}
                      onOpen={(priority) =>
                        show(openBacklogGroup(view, priority))
                      }
                    />
                  ))}
                </Section>
              ) : null}
              <Section
                title={title}
                action={
                  action
                    ? { label: action.label, onPress: () => show(action.view) }
                    : undefined
                }
              >
                {evidence.orders.length === 0 ? (
                  <InfoRow plain label={backlogNoneMissingText(shown.scope)} />
                ) : null}
                {evidence.orders.map((order) => {
                  const opens = openable?.has(order.id) ?? false;
                  const facts = [
                    codeOf(order),
                    ...(view.presentation === "table"
                      ? backlogOrderCells(order, view.columns).map(
                          backlogCellText,
                        )
                      : backlogOrderFacts(order)),
                  ];
                  return (
                    <InfoRow
                      key={order.id}
                      plain={!opens}
                      label={order.title}
                      by={order.title_by}
                      detail={facts.join(
                        view.presentation === "table" ? "\n" : " · ",
                      )}
                      spoken={[
                        creditedWords(order.title, order.title_by),
                        ...facts,
                      ].join(", ")}
                      onPress={opens ? () => onOpenOrder(order.id) : undefined}
                    />
                  );
                })}
              </Section>
            </>
          )}
        </>
      )}
    </>
  );
}

function Filters({
  store,
  orders,
  action,
}: {
  store: BacklogStore;
  orders: readonly BacklogOrder[];
  action?: { label: string; onPress: () => void };
}) {
  const every = "";
  const [picking, setPicking] = useState<BacklogFilterField | null>(null);
  const view = store.view();
  const choices = backlogChoices(orders, view.filters);
  const chosen = (field: BacklogFilterField) =>
    choices[field].find((choice) => choice.id === view.filters[field]);
  return (
    <>
      <Section title={backlogReportCopy.filters} action={action}>
        {backlogFilterFields.map((field) => {
          const choice = chosen(field);
          return (
            <InfoRow
              key={field}
              label={backlogReportCopy.fields[field]}
              detail={
                choice
                  ? backlogChoiceText(choice)
                  : backlogReportCopy.all[field]
              }
              onPress={() => setPicking(field)}
            />
          );
        })}
      </Section>
      {picking ? (
        <OptionSheet
          title={backlogReportCopy.fields[picking]}
          selected={view.filters[picking] ?? every}
          options={[
            { id: every, label: backlogReportCopy.all[picking] },
            ...choices[picking].map((choice) => ({
              id: choice.id,
              label: backlogChoiceText(choice),
              detail: choice.detail,
            })),
          ]}
          onPick={(id) => {
            store.show(filterBacklog(view, picking, id === every ? null : id));
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      ) : null}
    </>
  );
}

function PriorityBar({
  group,
  maxOrderCount,
  open,
  onOpen,
}: {
  group: BacklogGroup;
  maxOrderCount: number;
  open: boolean;
  onOpen: (priority: Priority | null) => void;
}) {
  const { colors, type, platform } = useShell();
  const count = group.orders.length;
  const color = count > 0 ? colors.textPrimary : colors.textMuted;
  const row = [styles.bar, { minHeight: touchTarget[platform].size }];
  const body = (
    <>
      <View style={styles.barText}>
        {/* The chosen group's line, held as room while it isn't chosen. */}
        <View
          style={[
            styles.barName,
            { borderBottomColor: open ? colors.dataSeries1 : "transparent" },
          ]}
        >
          <HumText
            type="body"
            text={type.fact}
            color={color}
            style={open && styles.chosen}
          >
            {backlogPriorityText(group.priority)}
          </HumText>
        </View>
        <HumText type="body" text={type.fact} tabular color={color}>
          {backlogCountText(group)}
        </HumText>
      </View>
      {count > 0 ? (
        <View
          style={[
            styles.mark,
            {
              width: `${Math.max(1, Math.round((100 * count) / maxOrderCount))}%`,
              backgroundColor: colors.dataSeries1,
            },
          ]}
        />
      ) : null}
    </>
  );
  return count > 0 ? (
    <Press
      label={backlogGroupText(group)}
      state={{ selected: open }}
      onPress={() => onOpen(open ? null : group.priority)}
      style={row}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      {body}
    </Press>
  ) : (
    <View
      accessible
      accessibilityLabel={spokenText(backlogGroupText(group))}
      accessibilityRole="text"
      style={row}
    >
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  barText: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  barName: { borderBottomWidth: 2 },
  chosen: { fontWeight: "600" },
  mark: { height: 8 },
});
