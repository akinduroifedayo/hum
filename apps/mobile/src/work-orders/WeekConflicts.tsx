import {
  type ConflictKind,
  conflictWord,
  type JobConflict,
  spokenText,
  weekConflictWords as words,
} from "@hum/session";
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { TextButton } from "../auth/ui";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { StatusLine } from "./blocks";

// The week's conflicts on a phone (#1704): one word in a row, and every
// conflict with its reason and jobs once the row's own control opens them.

/** The surest conflict's word, amber with the warning icon. */
export function ConflictMark({ kind }: { kind: ConflictKind }) {
  const { colors } = useShell();
  return (
    <StatusLine
      icon="warning"
      label={conflictWord(kind)}
      color={colors.amberText}
      size="row"
    />
  );
}

/** Every conflict: its word, why, and a button for each affected job. */
export function ConflictItems({
  conflicts,
  onOpenOrder,
}: {
  conflicts: readonly JobConflict[];
  onOpenOrder: (id: string) => void;
}) {
  const { colors, type } = useShell();
  const quiet = (text: string) => (
    <HumText type="meta" text={type.rowMeta} color={colors.textSecondary}>
      {text}
    </HumText>
  );
  return (
    <View style={styles.items}>
      {conflicts.map((conflict) => (
        <View key={conflict.key} style={styles.item}>
          <ConflictMark kind={conflict.kind} />
          {quiet(conflict.reason)}
          {conflict.own ? quiet(conflict.own) : null}
          {conflict.jobs.map((job) => (
            <View key={job.id}>
              <TextButton
                align="start"
                label={job.label}
                accessibilityLabel={spokenText(words.open(job.label))}
                onPress={() => onOpenOrder(job.id)}
              />
              {job.detail ? quiet(job.detail) : null}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** Under a row of the agenda: `Show 2 conflicts`, then all of them in place. */
export function RowConflicts({
  name,
  conflicts,
  onOpenOrder,
}: {
  /** The row's work, so each control says whose conflicts it opens. */
  name: string;
  conflicts: readonly JobConflict[];
  onOpenOrder: (id: string) => void;
}) {
  const { colors, type, platform } = useShell();
  const [open, setOpen] = useState(false);
  if (!conflicts.length) return null;
  const label = (open ? words.hide : words.show)(conflicts.length);
  return (
    <View style={styles.under}>
      <Press
        label={`${label}, ${name}`}
        state={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={[styles.toggle, { minHeight: touchTarget[platform].size }]}
      >
        <HumText
          type="body"
          text={type.rowMeta}
          color={colors.link}
          style={styles.fill}
        >
          {label}
        </HumText>
        <Icon
          name={open ? "chevron-down" : "chevron-right"}
          size={iconSize.small}
          color={colors.textSecondary}
        />
      </Press>
      {open ? (
        <ConflictItems conflicts={conflicts} onOpenOrder={onOpenOrder} />
      ) : null}
    </View>
  );
}

/** The week wasn't checked, so no mark doesn't mean no conflict. */
export function ConflictsUnchecked({
  note,
  onRetry,
}: {
  note: "failed" | "offline";
  onRetry: () => void;
}) {
  const { colors } = useShell();
  return (
    <View>
      <StatusLine
        icon={note === "failed" ? "warning" : "no-connection"}
        label={words.unchecked(note)}
        color={note === "failed" ? colors.amberText : colors.textSecondary}
        size="row"
      />
      {note === "failed" ? (
        <TextButton align="start" label={words.tryAgain()} onPress={onRetry} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  under: {
    paddingHorizontal: phoneSizes.panel.padding,
    paddingBottom: spacing.unit,
  },
  toggle: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  items: { gap: spacing.md, paddingBottom: spacing.sm },
  item: { gap: spacing.unit },
});
