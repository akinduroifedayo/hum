import {
  type PurchaseReceiptEntry,
  purchaseBasis,
  purchaseExceptionCopy,
  receivingCopy,
  spokenParts,
  purchaseCopy as w,
} from "@hum/session";
import { phoneSizes, spacing } from "@hum/tokens";
import type { ReactNode, Ref } from "react";
import { type HostInstance, StyleSheet, View } from "react-native";
import { PickRow, Section } from "../asset-types/ui";
import { Field } from "../auth/ui";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { LoadFailedNote } from "../shell/states";
import { HumText, useShell } from "../shell/ui";
import { ListRow, Panel, PanelRow, StatusLine } from "../work-orders/blocks";
import { withCode } from "./purchase-code.tsx";
import {
  type PurchaseTermsShown,
  purchaseFacts,
  purchaseTone,
} from "./purchase-look.ts";

/** One answer of a few, as a row of a `Panel`. */
export function PurchaseChoice({
  label,
  selected,
  choose,
  disabled = false,
  detail,
  hint,
}: {
  label: string;
  selected: boolean;
  choose: () => void;
  disabled?: boolean;
  /** Quiet words under the answer: what is wrong with it. */
  detail?: string | undefined;
  /** Spoken after the row: what is wrong with the answers together. */
  hint?: string | undefined;
}) {
  return (
    <PickRow
      hint={hint}
      label={detail ? spokenParts([label, detail]) : label}
      title={label}
      detail={detail}
      chosen={selected}
      disabled={disabled}
      onPress={choose}
    />
  );
}

export type FieldFocus = {
  ref: Ref<HostInstance>;
  onFocus: () => void;
  onBlur: () => void;
  onLayout: () => void;
};

export function PurchaseField({
  label,
  value,
  change,
  numeric = false,
  decimal = false,
  error,
  disabled = false,
  focus,
}: {
  label: string;
  value: string;
  change: (v: string) => void;
  focus?: FieldFocus | undefined;
  numeric?: boolean;
  decimal?: boolean;
  error?: string | undefined;
  disabled?: boolean;
}) {
  return (
    <View ref={focus?.ref} onLayout={focus?.onLayout}>
      <Field
        label={label}
        value={value}
        onChangeText={change}
        onFocus={focus?.onFocus}
        onBlur={focus?.onBlur}
        editable={!disabled}
        error={error}
        accessibilityHint={error}
        keyboardType={
          decimal ? "decimal-pad" : numeric ? "number-pad" : "default"
        }
        autoCorrect={false}
      />
    </View>
  );
}

/** A line under a row's name, with the purchase's code in it kept whole. */
export function PurchaseCodeLine({
  text,
  code,
}: {
  text: string;
  code: string | undefined;
}) {
  const { colors, type } = useShell();
  const style = {
    type: "body",
    text: type.rowMeta,
    color: colors.textSecondary,
  } as const;
  return <HumText {...style}>{withCode(text, code, style)}</HumText>;
}

/** Quiet words on the page or in a card. */
export function PurchaseWords({
  children,
  strong = false,
}: {
  children: ReactNode;
  strong?: boolean;
}) {
  const { colors, type } = useShell();
  return (
    <HumText
      type="body"
      text={strong ? type.rowTitle : type.rowMeta}
      color={strong ? colors.textPrimary : colors.textSecondary}
    >
      {children}
    </HumText>
  );
}

/** A fact: its name, and the value at the right. Large text puts it below. */
export function PurchaseFact({
  label,
  value,
  warning = false,
  total = false,
}: {
  label: string;
  value: string;
  /** Damaged, or more than was asked for. The words say it, not the colour. */
  warning?: boolean;
  /** The total of the lines above it. */
  total?: boolean;
}) {
  const { colors, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const strong = total || warning;
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={spokenParts([label, value])}
      style={
        total
          ? [styles.total, { borderTopColor: colors.hairlineStrong }]
          : undefined
      }
    >
      <PanelRow style={large ? styles.stacked : styles.fact}>
        <HumText
          type="body-large"
          text={total ? type.rowTitle : type.fact}
          color={total ? colors.textPrimary : colors.textSecondary}
          style={large ? undefined : styles.name}
        >
          {label}
        </HumText>
        <View style={large ? styles.valueBelow : styles.value}>
          {warning ? (
            <Icon name="alert" size={16} color={colors.amberText} />
          ) : null}
          <HumText
            type="body-large"
            text={strong ? type.rowTitle : type.fact}
            tabular
            color={warning ? colors.amberText : colors.textPrimary}
            style={large ? undefined : styles.right}
          >
            {value}
          </HumText>
        </View>
      </PanelRow>
    </View>
  );
}

/**
 * The terms of a purchase. A record names its part, so its line stands in a
 * card of its own with the amount at the right and the total last. A form
 * shows the terms in one card, and a change shows what was approved beside
 * what is proposed.
 */
export function PurchaseQuoteView({
  quote,
  approved,
  part,
}: {
  quote: PurchaseTermsShown;
  approved?: PurchaseTermsShown | undefined;
  part?: string;
}) {
  const { colors, type } = useShell();
  const facts = purchaseFacts(quote);
  const total = facts.find(({ id }) => id === "total");
  const amount = total?.value ?? "";
  if (approved)
    return <PurchaseComparison before={purchaseFacts(approved)} now={facts} />;
  if (part === undefined)
    return (
      <Section flush title={w.terms}>
        {facts.map(({ id, ...fact }) => (
          <PurchaseFact key={id} {...fact} total={id === "total"} />
        ))}
      </Section>
    );
  const inTheLine = ["basis", "packPrice", "total"];
  const basis = facts.find(({ id }) => id === "basis");
  const price = facts.find(({ id }) => id === "packPrice");
  const line = [
    basis ? `${basis.label} ${purchaseBasis(quote.terms)}` : "",
    price ? `${price.label} ${price.value}` : "",
  ];
  return (
    <>
      <Panel>
        <ListRow
          title={part}
          titleLines="wrap"
          figure={amount}
          figureColor={colors.textPrimary}
          under={
            <HumText
              type="body"
              text={type.rowMeta}
              tabular
              color={colors.textSecondary}
            >
              {line.join(" · ")}
            </HumText>
          }
          label={spokenParts([part, ...line, amount])}
        />
        <PurchaseFact label={w.total} value={amount} total />
      </Panel>
      <Section flush title={w.terms}>
        {facts
          .filter(({ id }) => !inTheLine.includes(id))
          .map(({ id, ...fact }) => (
            <PurchaseFact key={id} {...fact} />
          ))}
      </Section>
    </>
  );
}

/** What was approved and what is proposed, a column each. */
function PurchaseComparison({
  before,
  now,
}: {
  before: ReturnType<typeof purchaseFacts>;
  now: ReturnType<typeof purchaseFacts>;
}) {
  const { colors, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  return (
    <Section flush title={w.review}>
      {now.map((fact) => {
        const old = before.find(({ id }) => id === fact.id);
        const was = old?.value ?? w.unknown;
        const changed = was !== fact.value;
        const label = old && old.label !== fact.label ? w.basis : fact.label;
        return (
          <View
            key={fact.id}
            accessible
            accessibilityRole="text"
            accessibilityLabel={spokenParts([
              label,
              ...(changed ? [w.changedValue] : []),
              `${w.approved} ${was}`,
              `${w.proposed} ${fact.value}`,
            ])}
            style={styles.compared}
          >
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
            >
              {changed ? `${label} · ${w.changedValue}` : label}
            </HumText>
            <View style={large ? styles.columnsBelow : styles.columns}>
              {[
                { name: w.approved, value: was, strong: false },
                { name: w.proposed, value: fact.value, strong: changed },
              ].map(({ name, value, strong }) => (
                <View key={name} style={large ? undefined : styles.column}>
                  <HumText
                    type="body"
                    text={type.rowMeta}
                    color={colors.textSecondary}
                  >
                    {name}
                  </HumText>
                  <HumText
                    type="body-large"
                    text={strong ? type.rowTitle : type.fact}
                    tabular
                    color={colors.textPrimary}
                  >
                    {value}
                  </HumText>
                </View>
              ))}
            </View>
          </View>
        );
      })}
    </Section>
  );
}

/** A purchase's state under its title, with its version. */
export function PurchaseStatus({
  status,
  version,
  size = "line",
}: {
  status: keyof typeof w;
  version?: number;
  size?: "line" | "row";
}) {
  const { colors } = useShell();
  const tone = purchaseTone(status);
  return (
    <StatusLine
      size={size}
      icon={tone === "amber" ? "clock" : tone === "redline" ? "ban" : "check"}
      color={
        tone === "amber"
          ? colors.amberText
          : tone === "redline"
            ? colors.redlineText
            : colors.clearText
      }
      label={String(w[status])}
      note={version === undefined ? undefined : `${w.version} ${version}`}
    />
  );
}

/** A delivery already recorded: when, and what became of its units. */
export function PurchaseDelivery({
  entry,
  code,
  zone,
}: {
  entry: PurchaseReceiptEntry;
  /** The order's code, which an accepted amendment names. */
  code: string | undefined;
  zone: string;
}) {
  const { colors } = useShell();
  const settled =
    entry.supplier_return || entry.amendment?.status === "accepted";
  const accepted = entry.held_acceptance;
  return (
    <Panel>
      <PanelRow>
        <PurchaseWords strong>
          {new Intl.DateTimeFormat(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: zone,
          }).format(new Date(entry.received_at))}
        </PurchaseWords>
      </PanelRow>
      <PurchaseFact
        label={receivingCopy.accepted}
        value={String(entry.accepted)}
      />
      <PurchaseFact
        label={receivingCopy.damaged}
        value={String(entry.damaged)}
        warning={entry.damaged > 0}
      />
      <PurchaseFact
        label={receivingCopy.held}
        value={String(settled ? 0 : entry.held)}
      />
      <PurchaseFact label={receivingCopy.due} value={String(entry.due)} />
      {accepted?.actor ? (
        <PanelRow>
          <PurchaseWords>
            {code
              ? withCode(
                  purchaseExceptionCopy.acceptedByAmendmentTo(
                    accepted.actor,
                    code,
                  ),
                  code,
                  { type: "meta", color: colors.textSecondary },
                )
              : purchaseExceptionCopy.acceptedBy(
                  accepted.actor,
                  accepted.amendment_id,
                )}
          </PurchaseWords>
        </PanelRow>
      ) : null}
    </Panel>
  );
}

/** A page or a list that didn't arrive, or that this person may not see. */
export function PurchaseLoadProblem({
  refused,
  title,
  retry,
}: {
  refused: boolean;
  title: string;
  retry: () => void;
}) {
  return (
    <LoadFailedNote
      title={refused ? w.denied : title}
      action={{ label: w.retry, onPress: retry }}
    />
  );
}

const styles = StyleSheet.create({
  fact: { alignItems: "flex-start", justifyContent: "space-between" },
  stacked: { flexDirection: "column", alignItems: "flex-start", gap: 2 },
  name: { flexShrink: 0, maxWidth: "60%" },
  value: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: spacing.unit,
  },
  valueBelow: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  right: { flexShrink: 1, textAlign: "right" },
  total: { borderTopWidth: 1, marginTop: -1 },
  compared: {
    gap: spacing.unit,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: spacing.md,
  },
  columns: { flexDirection: "row", gap: spacing.lg },
  columnsBelow: { gap: spacing.sm },
  column: { flex: 1 },
});
