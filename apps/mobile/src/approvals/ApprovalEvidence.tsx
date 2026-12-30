import { t } from "@hum/i18n/mobile";
import { type ApprovalItem, pmDraftReviewCopy, spokenText } from "@hum/session";
import { phoneSizes, spacing } from "@hum/tokens";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { WordsBy } from "../agents/WordsBy";
import { ItemButton } from "../inbox/ItemButton";
import { AiMark } from "../pms/drafts/ui";
import { largeTextScale } from "../shell/layout.ts";
import { SkeletonBars } from "../shell/states";
import { HumText, Press, useShell } from "../shell/ui";
import { Panel } from "../work-orders/blocks";
import { fixText, type PhoneFix } from "../work-orders/similar-fixes.ts";
import {
  fetchedText,
  heldWords,
  noSimilar,
  similarText,
  writtenText,
} from "./copy.ts";
import type { EvidenceView } from "./evidence.ts";

type OpenOrder = (id: string, code: string) => void;
/** `Brief` (AI rule 13): Hum’s words and attributed quotes, and where it was read. */
export function ApprovalBrief({
  brief,
  zone,
  online,
  onOrder,
  order,
}: {
  brief: EvidenceView["brief"];
  zone: string;
  online: boolean;
  onOrder: OpenOrder;
  order: ApprovalItem["work_order"];
}) {
  const { colors } = useShell();
  if (!brief) return null;
  if (brief === "awaited")
    return (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <SkeletonBars shape="lines" label={t("mobile.approvals.brief")} />
      </View>
    );
  const sources = [
    order,
    ...brief.past.fixes.filter(
      (fix) => fix.worked_ms >= 60_000 || fix.cost !== null,
    ),
  ];
  return (
    <Panel style={styles.card}>
      <View>
        <AiMark label={pmDraftReviewCopy.aiChip} />
        <HumText
          type="title-section"
          accessibilityRole="header"
          color={colors.textPrimary}
        >
          {t("mobile.approvals.brief")}
        </HumText>
      </View>
      <View style={styles.words}>
        {brief.lines.map((line, index) => (
          <View key={`${line.source}/${index}`}>
            {line.source && line.source !== brief.lines[index - 1]?.source ? (
              <HumText type="meta" color={colors.textSecondary}>
                {line.source === "title"
                  ? t("mobile.work-orders.copy.workOrderCopy.title")
                  : t("mobile.approvals.why")}
              </HumText>
            ) : null}
            <HumText type="body" color={colors.textPrimary}>
              {line.source
                ? t("mobile.work-orders.approval.quoted", { reason: line.text })
                : line.text}
            </HumText>
            <WordsBy by={line.by} />
          </View>
        ))}
      </View>
      <View>
        <View style={styles.sources}>
          <HumText type="body" color={colors.textSecondary}>
            {t("mobile.approvals.from")}
          </HumText>
          {sources.map(({ id, code }) => {
            const name = code ?? t("mobile.approvals.sourceOrder");
            return (
              <Source key={id} name={name} open={() => onOrder(id, name)} />
            );
          })}
        </View>
        <HumText type="meta" color={colors.textSecondary}>
          {writtenText(brief, zone, online)}
        </HumText>
      </View>
    </Panel>
  );
}

function Source({ name, open }: { name: string; open: () => void }) {
  const { colors, platform } = useShell();
  const size = phoneSizes.fact.tappable[platform];
  return (
    <Press
      label={spokenText(name)}
      role="link"
      onPress={open}
      style={[styles.source, { minHeight: size, minWidth: size }]}
    >
      <HumText type="body" color={colors.link} style={styles.link}>
        {name}
      </HumText>
    </Press>
  );
}

/** `Similar past fixes` on an approval: Hum's records only, with or without AI. */
export function ApprovalSimilar({
  evidence: { past, fetched_at },
  item,
  type,
  zone,
  online,
  onOrder,
  held,
  retry,
}: {
  evidence: EvidenceView;
  item: ApprovalItem;
  /** The name of the asset's type, if it has one. */
  type: string | undefined;
  zone: string;
  online: boolean;
  onOrder: OpenOrder;
  /** Earlier work from this phone's own records, or null when it can't look. */
  held: () => PhoneFix[] | null;
  retry: () => void;
}) {
  const { colors } = useShell();
  const works = typeof past === "string" ? null : past.fixes;

  const here = heldWords(
    [],
    item,
    typeof past === "string" ? type : (past.asset_type ?? undefined),
  ).here;
  const local = past === "missing" && !online ? held() : null;
  const words = local && heldWords(local, item, type);
  const count = (works ?? local)?.length;
  return (
    <Panel style={styles.card}>
      <View style={styles.words}>
        <HumText
          type="title-section"
          accessibilityRole="header"
          color={colors.textPrimary}
        >
          {t("mobile.approvals.similar")}
          {count ? ` ${count}` : ""}
        </HumText>
        {works && fetched_at && !online ? (
          <HumText type="meta" color={colors.textSecondary}>
            {fetchedText(fetched_at, zone)}
          </HumText>
        ) : null}
      </View>
      {past === "loading" ? (
        <SkeletonBars
          shape="lines"
          label={t("mobile.approvals.similarLoading")}
        />
      ) : past === "failed" ? (
        <View style={styles.words}>
          <HumText type="body" color={colors.textPrimary}>
            {t("mobile.approvals.similarFailed")}
          </HumText>
          <ItemButton label={t("mobile.approvals.retry")} onPress={retry} />
        </View>
      ) : local && words ? (
        <>
          <HumText type="body" color={colors.textSecondary}>
            {words.limit}
          </HumText>
          {local.map((fix) => {
            const { label, ...said } = fixText(fix, words.here, zone);
            return (
              <SimilarRow
                key={fix.id}
                work={fix}
                words={{ ...said, spoken: label }}
                onPress={() => onOrder(fix.id, fix.code)}
              />
            );
          })}
        </>
      ) : past === "missing" ? (
        <HumText type="body" color={colors.textSecondary}>
          {t("mobile.approvals.similarMissing")}
        </HumText>
      ) : past.fixes.length === 0 ? (
        <View style={styles.words}>
          <HumText type="row-title" color={colors.textPrimary}>
            {t("mobile.approvals.noneYet")}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {noSimilar(past.asset_type ?? undefined)}
          </HumText>
        </View>
      ) : (
        past.fixes.map((work) => (
          <SimilarRow
            key={work.id}
            work={work}
            words={similarText(work, past, here, zone)}
            onPress={() => onOrder(work.id, work.code)}
          />
        ))
      )}
    </Panel>
  );
}

/** One earlier work order: the whole row opens its record. */
function SimilarRow({
  work,
  words: { where, date, fields, note, spoken },
  onPress,
}: {
  work: { problem: string; code: string };
  words: Omit<ReturnType<typeof similarText>, "date"> & { date: string | null };
  onPress: () => void;
}) {
  const { colors, fontScale } = useShell();
  const { width } = useWindowDimensions();
  const across = width >= 768 && fontScale < largeTextScale;
  return (
    <Press
      label={spokenText(spoken)}
      onPress={onPress}
      style={styles.words}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      <HumText type="row-title" color={colors.textPrimary}>
        {work.problem}
      </HumText>
      <View style={styles.meta}>
        <HumText type="meta" mono color={colors.link} style={styles.link}>
          {work.code}
        </HumText>
        <HumText type="meta" color={colors.textSecondary}>
          {where}
        </HumText>
        {date ? (
          <HumText type="meta" color={colors.textSecondary}>
            {date}
          </HumText>
        ) : null}
      </View>
      {note ? (
        <HumText type="body" color={colors.textSecondary}>
          {note}
        </HumText>
      ) : null}
      {fields.map(({ label, value }) => (
        <View key={label} style={across ? styles.across : null}>
          <HumText
            type="meta"
            color={colors.textSecondary}
            style={across ? styles.label : undefined}
          >
            {label}
          </HumText>
          <HumText
            type="body"
            color={colors.textPrimary}
            style={across ? styles.value : undefined}
          >
            {value}
          </HumText>
        </View>
      ))}
    </Press>
  );
}

const styles = StyleSheet.create({
  card: { padding: spacing.md, gap: spacing.sm },
  words: { gap: spacing.sm },
  sources: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.md,
  },
  source: { justifyContent: "center" },
  link: { textDecorationLine: "underline" },
  meta: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  across: { flexDirection: "row", gap: spacing.sm },
  label: { flex: 1 },
  value: { flex: 3 },
});
