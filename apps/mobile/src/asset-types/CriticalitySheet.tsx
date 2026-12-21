import { t } from "@hum/i18n/mobile";
import {
  type AssetType,
  type AssetTypeCommand,
  type CriticalityAnswers,
  type CriticalityQuestion,
  criticalityAnchors,
  criticalityLabels,
  criticalityQuestions,
  spokenText,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Note } from "../auth/ui";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { criticality, saveError } from "./copy.ts";
import { critSummary } from "./page.ts";
import { LevelBanner, type Outcome } from "./TypeScreen";
import { FormSheet, OfflineFormNote, Tag } from "./ui";

type Draft = Partial<CriticalityAnswers>;

const complete = (draft: Draft): CriticalityAnswers | null =>
  criticalityQuestions.every((q) => draft[q] !== undefined)
    ? (draft as CriticalityAnswers)
    : null;

/** Default criticality answers: the four 1 to 5 questions, level set by the highest. */
export function CriticalitySheet({
  type,
  run,
  online,
  onDone,
  onClose,
}: {
  type: AssetType;
  run: (command: AssetTypeCommand) => Promise<Outcome>;
  online: boolean;
  onDone: () => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const [draft, setDraft] = useState<Draft>(() => ({ ...type.defaults }));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // A failure from before the drop must not come back on reconnect.
  useEffect(() => {
    if (!online) setFailed(null);
  }, [online]);
  const answers = complete(draft);
  const summary = critSummary(answers);

  const save = () => {
    if (!answers) return setFailed(criticality.incomplete);
    setSaving(true);
    setFailed(null);
    run({ kind: "set-defaults", defaults: answers }).then((outcome) => {
      setSaving(false);
      if (outcome.kind === "ok") return onDone();
      if (outcome.kind === "unreachable")
        return setFailed(saveError.noConnection);
      if (outcome.refusal.kind !== "lost") setFailed(outcome.refusal.text);
    });
  };

  return (
    <FormSheet
      title={criticality.title}
      confirm={{
        label: criticality.save,
        disabled: !answers || !online,
        busy: saving,
        onPress: save,
      }}
      onClose={onClose}
    >
      {!online ? (
        <OfflineFormNote />
      ) : failed ? (
        <Note tone="redline" icon="alert" body={failed} />
      ) : null}
      {summary ? (
        <LevelBanner level={summary.level} body={summary.body} />
      ) : (
        <Note
          tone="neutral"
          title={criticality.unsetTitle}
          body={criticality.unsetBody}
        />
      )}
      <HumText type="body" color={colors.textSecondary}>
        {criticality.info(type.name, type.totalCount)}
      </HumText>
      <CriticalityQuestions
        draft={draft}
        setsLevel={summary?.question ?? null}
        onAnswer={(q, n) => setDraft((d) => ({ ...d, [q]: n }))}
      />
    </FormSheet>
  );
}

export function CriticalityQuestions({
  draft,
  setsLevel,
  onAnswer,
  origin,
}: {
  draft: Partial<CriticalityAnswers>;
  setsLevel: CriticalityQuestion | null;
  onAnswer: (question: CriticalityQuestion, answer: number) => void;
  origin?: (question: CriticalityQuestion) => string | null;
}) {
  const { colors, platform, scheme } = useShell();
  return (
    <>
      <HumText
        type="meta"
        accessibilityLiveRegion="polite"
        color={colors.textSecondary}
      >
        {t("mobile.review.answered", {
          done: criticalityQuestions.filter((q) => draft[q] !== undefined)
            .length,
          total: criticalityQuestions.length,
        })}
      </HumText>
      {criticalityQuestions.map((q) => {
        const label = criticalityLabels[q];
        return (
          <View
            key={q}
            style={[
              styles.card,
              {
                backgroundColor:
                  scheme === "dark" ? colors.surfaceElevated : colors.surface,
                borderColor: colors.hairline,
              },
            ]}
          >
            <View style={styles.head}>
              <HumText
                type="body-large"
                color={colors.textPrimary}
                accessibilityRole="header"
                style={styles.strong}
              >
                {label}
              </HumText>
              {setsLevel === q ? <Tag label={criticality.setsLevel} /> : null}
            </View>
            {origin?.(q) ? (
              <HumText type="meta" color={colors.textMuted}>
                {origin(q)}
              </HumText>
            ) : null}
            <HumText type="body" color={colors.textSecondary}>
              {criticality.questions[q]}
            </HumText>
            <View
              accessibilityRole="radiogroup"
              accessibilityLabel={spokenText(label)}
              style={styles.scale}
            >
              {[1, 2, 3, 4, 5].map((n) => {
                const chosen = draft[q] === n;
                return (
                  <Press
                    key={n}
                    label={criticality.answer(label, n)}
                    role="radio"
                    state={{ checked: chosen }}
                    onPress={() => onAnswer(q, n)}
                    style={[
                      styles.answer,
                      {
                        minHeight: touchTarget[platform].size,
                        backgroundColor: chosen
                          ? colors.surfaceElevated
                          : undefined,
                        borderColor: chosen
                          ? colors.textPrimary
                          : colors.hairlineStrong,
                      },
                    ]}
                  >
                    <HumText
                      type="body-large"
                      color={colors.textPrimary}
                      style={chosen ? styles.strong : undefined}
                    >
                      {String(n)}
                    </HumText>
                  </Press>
                );
              })}
            </View>
            <View style={styles.anchors}>
              <HumText type="meta" color={colors.textSecondary}>
                {criticality.anchor(1, criticalityAnchors[q][1])}
              </HumText>
              <HumText type="meta" color={colors.textSecondary}>
                {criticality.anchor(5, criticalityAnchors[q][5])}
              </HumText>
            </View>
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  strong: { fontWeight: "600" },
  card: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
  },
  head: {
    flexWrap: "wrap",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  scale: { flexDirection: "row", gap: spacing.sm },
  answer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    borderWidth: 1,
  },
  anchors: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    columnGap: spacing.md,
  },
});
