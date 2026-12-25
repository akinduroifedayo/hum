import {
  type AssetType,
  type DefaultPm,
  defaultPmFormText,
  defaultPmSchedule,
  defaultPmShortLine,
  defaultPmText,
  showMore,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import { Panel, PanelRow, StatusLine } from "../work-orders/blocks";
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
  changed: { day: string; by: string } | null;
  onOpen: (pm: DefaultPm) => void;
  onMenu: (pm: DefaultPm) => void;
  onMove: (pm: DefaultPm, direction: "up" | "down") => void;
  onAdd: () => void;
  onRetry: () => void;
}) {
  const { colors, platform, type: roles } = useShell();
  const ios = platform === "ios";
  const [shown, setShown] = useState(10);
  const pms = type.defaultPms;
  const { visible, more } = showMore(pms, shown);
  const edge = ios ? null : styles.margin;
  const count = look === "list" || look === "empty" ? pms.length : undefined;

  const note = type.frequentCheck ? (
    <PanelRow key="frequent-check">
      <Icon name="info" size={20} color={colors.textSecondary} />
      <HumText
        type="body"
        text={roles.rowMeta}
        color={colors.textSecondary}
        style={styles.fill}
      >
        {defaultPmText.frequentCheck()}
      </HumText>
    </PanelRow>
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
      <Section title={defaultPmText.heading()} count={count} />
      {look === "loading" ? (
        <View style={edge}>
          <SkeletonRows rows={3} flush />
        </View>
      ) : look === "failed" ? (
        <View style={edge}>
          <Panel kind="lead">
            <View style={styles.words}>
              <HumText
                type="body-large"
                text={roles.rowTitle}
                color={colors.textPrimary}
                accessibilityRole="header"
              >
                {defaultPmFormText.loadFailedTitle()}
              </HumText>
              <StatusLine
                icon="alert"
                label={defaultPmFormText.loadFailedPill()}
                color={colors.redlineText}
              />
              <HumText
                type="body-large"
                text={roles.fact}
                color={colors.textSecondary}
              >
                {defaultPmFormText.loadFailedBody(type.name)}
              </HumText>
            </View>
            <SecondaryAction label={saveError.tryAgain} onPress={onRetry} />
          </Panel>
        </View>
      ) : look === "empty" ? (
        <>
          <Section>
            <PanelRow style={styles.wordsRow}>
              <HumText
                type="body-large"
                text={roles.rowTitle}
                color={colors.textPrimary}
              >
                {defaultPmText.emptyTitle()}
              </HumText>
              <HumText
                type="body"
                text={roles.rowMeta}
                color={colors.textSecondary}
              >
                {defaultPmText.emptyBody(type.name, { mayEdit })}
              </HumText>
            </PanelRow>
            {note}
          </Section>
          {add ? <View style={ios ? null : styles.margin}>{add}</View> : null}
        </>
      ) : (
        <>
          <Section>
            <PanelRow key="intro" style={styles.wordsRow}>
              <HumText
                type="body"
                text={roles.rowMeta}
                color={colors.textSecondary}
              >
                {defaultPmText.intro(type.name, { phone: true })}
              </HumText>
              <HumText
                type="body"
                text={roles.rowMeta}
                color={colors.textPrimary}
                style={styles.medium}
              >
                {defaultPmText.startingPoints()}
              </HumText>
            </PanelRow>
            {visible.map((pm) => {
              const index = pms.indexOf(pm);
              const { interval, lead, steps } = defaultPmSchedule(pm);
              const voice = editable ? defaultPmVoiceActions(pms, index) : [];
              return (
                <InfoRow
                  key={pm.id}
                  label={pm.title}
                  labelLines={{ normal: 2, large: "wrap" }}
                  detail={`${interval} · ${lead}`}
                  value={steps}
                  spoken={`${pm.title}, ${defaultPmShortLine(pm)}`}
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
  medium: { fontWeight: "500" },
  section: { gap: spacing.md },
  words: { gap: spacing.sm },
  wordsRow: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: spacing.sm,
  },
  margin: { marginHorizontal: spacing.lg },
});
