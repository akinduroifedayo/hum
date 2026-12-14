import {
  type AssetType,
  type DefaultPm,
  defaultPmFormText,
  defaultPmShortLine,
  defaultPmText,
  showMore,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { RowPill } from "../locations/LocationRow";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import { saveError } from "./copy.ts";
import {
  type DefaultPmsLook,
  defaultPmFootLine,
  defaultPmVoiceActions,
} from "./default-pms.ts";
import {
  InfoRow,
  SecondaryAction,
  Section,
  SkeletonRows,
  TextAction,
} from "./ui";

/**
 * The type's default PMs, first on the type page. Editing is offered only
 * when `editable`; everyone else can still open a PM to read it.
 */
export function DefaultPmsSection({
  type,
  look,
  mayEdit,
  editable,
  changed,
  onOpen,
  onMenu,
  onMove,
  onAdd,
  onRetry,
}: {
  type: AssetType;
  look: DefaultPmsLook;
  mayEdit: boolean;
  editable: boolean;
  /** `defaultPmsChanged` with its day already formatted. */
  changed: { day: string; by: string } | null;
  onOpen: (pm: DefaultPm) => void;
  onMenu: (pm: DefaultPm) => void;
  onMove: (pm: DefaultPm, direction: "up" | "down") => void;
  onAdd: () => void;
  onRetry: () => void;
}) {
  const { colors, platform } = useShell();
  const ios = platform === "ios";
  const [shown, setShown] = useState(10);
  const pms = type.defaultPms;
  const { visible, more } = showMore(pms, shown);
  const edge = ios ? styles.block : styles.margin;
  const count = look === "list" || look === "empty" ? pms.length : undefined;

  const note = type.frequentCheck ? (
    <View key="frequent-check" accessible style={styles.noteRow}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Icon name="info" size={20} color={colors.textSecondary} />
      </View>
      <HumText type="body" color={colors.textSecondary} style={styles.fill}>
        {defaultPmText.frequentCheck()}
      </HumText>
    </View>
  ) : null;

  const add = editable ? (
    <SecondaryAction
      label={defaultPmText.add()}
      align="stretch"
      onPress={onAdd}
    />
  ) : null;

  return (
    <View style={styles.section}>
      <Section title={defaultPmText.heading()} count={count} inset />
      {look === "loading" ? (
        <View style={edge}>
          <SkeletonRows rows={3} />
        </View>
      ) : look === "failed" ? (
        <View style={[edge, styles.gap]}>
          <HumText
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {defaultPmFormText.loadFailedTitle()}
          </HumText>
          <RowPill
            pill={{
              label: defaultPmFormText.loadFailedPill(),
              tone: "redline",
              reason: null,
            }}
            fit
            style={styles.start}
          />
          <HumText type="body" color={colors.textSecondary}>
            {defaultPmFormText.loadFailedBody(type.name)}
          </HumText>
          <SecondaryAction label={saveError.tryAgain} onPress={onRetry} />
        </View>
      ) : look === "empty" ? (
        <>
          <View style={[edge, styles.gap]}>
            <HumText type="body-large" color={colors.textPrimary}>
              {defaultPmText.emptyTitle()}
            </HumText>
            <HumText type="body" color={colors.textSecondary}>
              {defaultPmText.emptyBody(type.name, { mayEdit })}
            </HumText>
          </View>
          {note ? <Section inset>{note}</Section> : null}
          {add ? <View style={ios ? null : styles.margin}>{add}</View> : null}
        </>
      ) : (
        <>
          <View style={[edge, styles.gap]}>
            <HumText type="body" color={colors.textSecondary}>
              {defaultPmText.intro(type.name, { phone: true })}
            </HumText>
            <HumText
              type="body"
              color={colors.textPrimary}
              style={styles.medium}
            >
              {defaultPmText.startingPoints()}
            </HumText>
          </View>
          <Section inset>
            {visible.map((pm) => {
              const index = pms.indexOf(pm);
              const line = defaultPmShortLine(pm);
              const voice = editable ? defaultPmVoiceActions(pms, index) : [];
              return (
                <InfoRow
                  key={pm.id}
                  label={pm.title}
                  labelLines={{ normal: 2, large: "wrap" }}
                  detail={line}
                  spoken={`${pm.title}, ${line}`}
                  onPress={() => onOpen(pm)}
                  onLongPress={ios && editable ? () => onMenu(pm) : undefined}
                  actions={
                    voice.length > 0
                      ? {
                          list: voice,
                          on: (name) =>
                            name === "up" || name === "down"
                              ? onMove(pm, name)
                              : undefined,
                        }
                      : undefined
                  }
                  menu={
                    !ios && editable
                      ? {
                          label: defaultPmFormText.rowActions(pm.title),
                          onPress: () => onMenu(pm),
                        }
                      : undefined
                  }
                />
              );
            })}
            {note}
          </Section>
          {more > 0 ? (
            <View style={ios ? null : styles.margin}>
              <TextAction
                label={defaultPmText.showMore(more)}
                onPress={() => setShown((n) => n + more)}
              />
            </View>
          ) : null}
          {add ? <View style={ios ? null : styles.margin}>{add}</View> : null}
          <HumText type="body" color={colors.textSecondary} style={edge}>
            {defaultPmFootLine({ platform, mayEdit, changed })}
          </HumText>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  start: { alignSelf: "flex-start" },
  medium: { fontWeight: "500" },
  section: { gap: spacing.md },
  block: { paddingHorizontal: spacing.lg },
  gap: { gap: spacing.sm },
  margin: { marginHorizontal: spacing.lg },
  noteRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    minHeight: 56,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
});
