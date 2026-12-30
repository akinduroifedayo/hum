import { t } from "@hum/i18n/session";
import {
  kitWords,
  type reservationRows,
  shortagePurchaseWords,
  spokenText,
} from "@hum/session";
import { phoneSizes, spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { TextButton } from "../auth/ui";
import { Icon } from "../shell/icons";
import { countRowScale, largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { Panel, PanelRow, StatusLine } from "./blocks";
import { partStateOf, placeParts } from "./step-model.ts";

// The parts of a job. PartsRequired.tsx, PartKit.tsx and
// PartIssues.tsx keep the reads, the rules and what each action does.

type PartRow = NonNullable<ReturnType<typeof reservationRows>>[number];

/**
 * A name on the left and what it comes to on the right; they never overlap.
 * At large text the name has the line to itself.
 */
export function PartLine({
  name,
  children,
}: {
  name: string;
  /** The amount or the state. */
  children?: ReactNode;
}) {
  const { colors, type, fontScale } = useShell();
  return (
    <View style={styles.split}>
      <HumText
        type="body-large"
        text={type.rowTitle}
        color={colors.textPrimary}
        style={fontScale >= largeTextScale ? styles.nameAlone : styles.name}
      >
        {name}
      </HumText>
      {children}
    </View>
  );
}

/** A room, then its bin's code in the codes' face, whole at every text size. */
export function BinLine({ place, text }: { place: string; text?: string }) {
  const { colors, type } = useShell();
  const { room, bin, rest } = placeParts(place, text);
  const quiet = { type: "body" as const, text: type.rowMeta };
  return (
    <View
      accessible
      accessibilityLabel={spokenText(text ?? place)}
      style={styles.bin}
    >
      <View style={{ paddingTop: 1 }}>
        <Icon name="pin" size={16} color={colors.textSecondary} />
      </View>
      <HumText {...quiet} color={colors.textSecondary} style={styles.fill}>
        {room ? `${room} · ` : ""}
        <HumText {...quiet} mono color={colors.textPrimary}>
          {bin}
        </HumText>
        {rest}
      </HumText>
    </View>
  );
}

/**
 * One part of the job. Its four counts sit in four equal columns, so they line
 * up down the card and nothing moves when one of them changes.
 */
function PartCard({
  row,
  open,
  onActions,
  onMove,
  onFill,
  onPurchase,
}: {
  row: PartRow;
  open: boolean;
  onActions: () => void;
  onMove: (allocation: string) => void;
  onFill: () => void;
  onPurchase?: () => void;
}) {
  const { colors, type, fontScale } = useShell();
  const state = partStateOf(row.quantities.map(({ value }) => value));
  const short = row.quantities.find(({ warning }) => warning);
  const quiet = { type: "body" as const, text: type.rowMeta };
  return (
    <View style={styles.part}>
      <PartLine name={row.part}>
        <View style={styles.state}>
          <StatusLine
            size="row"
            icon={
              state === "short"
                ? "warning"
                : state === "picked"
                  ? "check"
                  : "cube"
            }
            label={
              state === "short"
                ? t("session.reservations.short", { count: short?.value ?? 0 })
                : t(
                    state === "picked"
                      ? "session.reservations.pickedCount"
                      : "session.reservations.heldCount",
                  )
            }
            color={
              state === "short"
                ? colors.amberText
                : state === "picked"
                  ? colors.clearText
                  : colors.textSecondary
            }
          />
        </View>
      </PartLine>
      {row.allocations.map((a) => (
        <BinLine
          key={a.id}
          place={a.place}
          text={row.allocations.length === 1 ? undefined : a.text}
        />
      ))}
      <HumText {...quiet} color={colors.textSecondary}>
        <HumText {...quiet} mono color={colors.textSecondary}>
          {row.code}
        </HumText>
        {` · ${row.unit} · ${row.cover}`}
      </HumText>
      <View style={styles.counts} accessibilityLiveRegion="polite">
        {row.quantities.map((q) => (
          <View
            key={q.label}
            accessible
            accessibilityLabel={spokenText(`${q.label}, ${q.value}`)}
            style={
              fontScale >= countRowScale
                ? styles.countRow
                : fontScale >= largeTextScale
                  ? styles.half
                  : styles.quarter
            }
          >
            <HumText
              {...quiet}
              color={q.warning ? colors.amberText : colors.textSecondary}
            >
              {q.label}
            </HumText>
            <HumText
              type="body-large"
              text={type.rowTitle}
              tabular
              color={q.warning ? colors.amberText : colors.textPrimary}
            >
              {q.value}
            </HumText>
          </View>
        ))}
      </View>
      {row.fill ? (
        <TextButton
          align="start"
          label={t("session.shortage-fill.title")}
          accessibilityLabel={spokenText(row.fill)}
          onPress={onFill}
        />
      ) : null}
      {onPurchase ? (
        <TextButton
          align="start"
          label={shortagePurchaseWords.open()}
          onPress={onPurchase}
        />
      ) : null}
      {row.allocations.some((a) => a.move) ? (
        <TextButton
          align="start"
          label={t("session.reservations.actions", { part: row.name })}
          onPress={onActions}
        />
      ) : null}
      {open
        ? row.allocations.map((a) =>
            a.move ? (
              <TextButton
                key={a.id}
                align="start"
                label={a.move}
                onPress={() => onMove(a.id)}
              />
            ) : null,
          )
        : null}
    </View>
  );
}

export function PartCards({
  rows,
  menu,
  onMenu,
  onMove,
  onFill,
  onPurchase,
}: {
  rows: readonly PartRow[];
  /** The part whose moves are open. */
  menu: string | null;
  onMenu: (id: string | null) => void;
  onMove: (allocation: string) => void;
  onFill: (part: string) => void;
  onPurchase?: (part: NonNullable<PartRow["purchase"]>) => void;
}) {
  return (
    <Panel>
      {rows.map((row) => (
        <PartCard
          key={row.id}
          row={row}
          open={menu === row.id}
          onActions={() => onMenu(menu === row.id ? null : row.id)}
          onMove={onMove}
          onFill={() => onFill(row.id)}
          onPurchase={
            row.purchase && onPurchase
              ? () => row.purchase && onPurchase(row.purchase)
              : undefined
          }
        />
      ))}
    </Panel>
  );
}

/** One bin of the pick list, with what is held in it and picked from it. */
export function PickBin({
  place,
  rows,
  pick,
}: {
  place: string;
  rows: readonly {
    id: string;
    name: string;
    held: number;
    picked: number;
    shortage: number;
  }[];
  /** The button that confirms this pick, where this person may. */
  pick: (id: string) => ReactNode;
}) {
  const { colors, type } = useShell();
  return (
    <Panel>
      <PanelRow>
        <View accessibilityRole="header" style={styles.fill}>
          <BinLine place={place} />
        </View>
      </PanelRow>
      {rows.map((row) => {
        const done = row.held === 0 && row.shortage === 0 && row.picked > 0;
        return (
          <View key={row.id} style={styles.part}>
            <HumText
              type="body-large"
              text={type.rowTitle}
              color={colors.textPrimary}
            >
              {row.name}
            </HumText>
            <View accessibilityLiveRegion="polite" style={styles.progress}>
              <Icon
                name={row.shortage > 0 ? "warning" : done ? "check" : "cube"}
                size={16}
                color={
                  row.shortage > 0
                    ? colors.amberText
                    : done
                      ? colors.clearText
                      : colors.textSecondary
                }
              />
              <HumText
                type="body"
                text={type.rowMeta}
                tabular
                color={
                  row.shortage > 0 ? colors.amberText : colors.textSecondary
                }
                style={styles.fill}
              >
                {kitWords.progress(row.held, row.picked, row.shortage)}
              </HumText>
            </View>
            {pick(row.id)}
          </View>
        );
      })}
    </Panel>
  );
}

/** What a choice or a figure comes to, one line each. */
export function DetailCard({ lines }: { lines: readonly string[] }) {
  const { colors, type } = useShell();
  return lines.length ? (
    <Panel>
      {lines.map((line, i) => (
        <PanelRow key={`${line}-${i}`}>
          <HumText
            type="body-large"
            text={type.fact}
            tabular
            color={colors.textPrimary}
            style={styles.fill}
          >
            {line}
          </HumText>
        </PanelRow>
      ))}
    </Panel>
  ) : null;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  split: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    justifyContent: "space-between",
    columnGap: spacing.md,
    rowGap: 2,
  },
  name: { flex: 1, minWidth: 150 },
  nameAlone: { width: "100%" },
  // Centres the state on the first line of the name.
  state: { paddingTop: 2 },
  part: {
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
    gap: 6,
  },
  bin: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  progress: { flexDirection: "row", alignItems: "center", gap: 6 },
  counts: { flexDirection: "row", flexWrap: "wrap", rowGap: spacing.sm },
  quarter: { width: "25%" },
  half: { width: "50%" },
  countRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: spacing.md,
  },
});
