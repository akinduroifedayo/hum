import { t } from "@hum/i18n/mobile";
import {
  type ApprovalItem,
  type EvidenceSource,
  pmDraftReviewCopy,
  spokenText,
} from "@hum/session";
import { phoneSizes, spacing } from "@hum/tokens";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { ItemButton } from "../inbox/ItemButton";
import { AiMark } from "../pms/drafts/ui";
import { largeTextScale } from "../shell/layout.ts";
import { SkeletonBars } from "../shell/states";
import { HumText, Press, useShell } from "../shell/ui";
import { Panel } from "../work-orders/blocks";
import { fixText, type PhoneFix } from "../work-orders/similar-fixes.ts";
import {
  briefSources,
  fetchedText,
  heldWords,
  noSimilar,
  similarText,
  sourceName,
  writtenText,
} from "./copy.ts";
import type { EvidenceView } from "./evidence.ts";

type OpenOrder = (id: string, code: string) => void;
/** What opens a PM, or nothing when this phone can't. */
export type PmLink = (id: string) => (() => void) | undefined;

/** `Brief` (AI rule 13): what the AI picked, said by Hum, and where it was read. */
export function ApprovalBrief({
  brief,
  zone,
  online,
  onOrder,
  pmLink,
}: {
  brief: EvidenceView["brief"];
  zone: string;
  online: boolean;
  onOrder: OpenOrder;
  pmLink: PmLink | undefined;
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
  // A phone has no page for a decided request (#764).
  const linkOf = ({ kind, id, code }: EvidenceSource) =>
    kind === "work_order"
      ? () => onOrder(id, code ?? t("mobile.approvals.sourceOrder"))
      : kind === "pm"
        ? pmLink?.(id)
        : undefined;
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
        {brief.lines.map((line) => (
          <HumText key={line.fact} type="body" color={colors.textPrimary}>
            {line.text}
          </HumText>
        ))}
      </View>
      <View>
        <View style={styles.sources}>
          <HumText type="body" color={colors.textSecondary}>
            {t("mobile.approvals.from")}
          </HumText>
          {briefSources(brief).map((source) => (
            <Source
              key={`${source.kind}:${source.id}`}
              name={sourceName(source)}
              open={linkOf(source)}
            />
          ))}
        </View>
        <HumText type="meta" color={colors.textSecondary}>
          {writtenText(brief, zone, online)}
        </HumText>
      </View>
    </Panel>
  );
}

function Source({
  name,
  open,
}: {
  name: string;
  open: (() => void) | undefined;
}) {
  const { colors, platform } = useShell();
  if (!open)
    return (
      <HumText type="body" color={colors.textSecondary}>
        {name}
      </HumText>
    );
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
  evidence: { similar, fetched_at },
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
  const works = typeof similar === "string" ? null : similar;
  const local = similar === "missing" && !online ? held() : null;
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
      {similar === "loading" ? (
        <SkeletonBars
          shape="lines"
          label={t("mobile.approvals.similarLoading")}
        />
      ) : similar === "failed" ? (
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
      ) : similar === "missing" ? (
        <HumText type="body" color={colors.textSecondary}>
          {t("mobile.approvals.similarMissing")}
        </HumText>
      ) : similar.length === 0 ? (
        <View style={styles.words}>
          <HumText type="row-title" color={colors.textPrimary}>
            {t("mobile.approvals.noneYet")}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {noSimilar(type)}
          </HumText>
        </View>
      ) : (
        similar.map((work) => (
          <SimilarRow
            key={work.id}
            work={work}
            words={similarText(work, item, type, zone)}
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
