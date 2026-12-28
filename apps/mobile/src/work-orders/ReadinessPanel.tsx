import { t } from "@hum/i18n/mobile";
import { spokenText } from "@hum/session";
import { phoneSizes, spacing } from "@hum/tokens";
import {
  type ComponentRef,
  type ReactNode,
  type RefObject,
  useRef,
  useState,
} from "react";
import { StyleSheet, View } from "react-native";
import { dotsAtLineEnd } from "../primitives.ts";
import { ActionButton } from "../shell/action-button";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import type { recordApprovalCheckOf } from "./approval.ts";
import { Panel, PanelRow } from "./blocks";
import { workOrderCopy as words } from "./copy.ts";
import { type CheckLine, steadyOrder } from "./readiness-lines.ts";
import { Lane } from "./step-blocks";
import type { WorkTarget } from "./WorkIndex";

/** Wide enough for each check button's words, so they share a width. */
const buttonWidth = 108;
interface RowAction {
  label: string;
  filled: boolean;
  onPress: () => void;
}

/**
 * The readiness checks. `panel` leads while one isn't met, `row` is the
 * one line once all are or none apply, and `section` is the list where a
 * finished record keeps it. One component, so a list opened from the row
 * stays open and its rows stay in place as checks are met.
 */
export function ReadinessPanel({
  kind,
  heading,
  approval,
  approvalAction,
  checks,
  added,
  target,
  headingRef,
  extra,
  onAct,
  onChoose,
}: {
  kind: "panel" | "row" | "section";
  /** What the panel counts. */
  heading: string | null;
  /** First in the panel while it stops the start. Nobody marks it by hand. */
  approval: ReturnType<typeof recordApprovalCheckOf>;
  approvalAction?: RowAction | null;
  checks: readonly CheckLine[];
  /** Who chose the checks, and when. */
  added: readonly string[];
  target: WorkTarget;
  headingRef: RefObject<ComponentRef<typeof HumText> | null>;
  /** More about a check under its reason, such as its bookings. */
  extra: (check: CheckLine) => ReactNode;
  onAct: (
    check: CheckLine["check"],
    does: NonNullable<CheckLine["button"]>["does"],
  ) => void;
  /** Null when this person may not choose which checks apply. */
  onChoose: (() => void) | null;
}) {
  const { colors, type } = useShell();
  const [open, setOpen] = useState(false);
  const shown = useRef<readonly CheckLine[] | null>(null);
  shown.current = steadyOrder(shown.current, checks);
  const rows = shown.current.map((check) => (
    <CheckRow
      key={check.check}
      check={
        approvalAction?.filled && check.button?.filled
          ? { ...check, button: { ...check.button, filled: false } }
          : check
      }
      onAct={(does) => onAct(check.check, does)}
    >
      {extra(check)}
    </CheckRow>
  ));
  const chooseRow = onChoose ? (
    <PanelRow key="choose" label={words.chooseChecks} onPress={onChoose}>
      <Lane icon="checklist" color={colors.link} line={type.fact.lineHeight} />
      <HumText
        type="body"
        text={type.rowTitle}
        color={colors.link}
        style={styles.fill}
      >
        {words.chooseChecks}
      </HumText>
    </PanelRow>
  ) : null;
  const addedRow =
    added.length > 0 ? (
      <PanelRow key="added" style={styles.added}>
        <Lane line={type.rowMeta.lineHeight} />
        <View style={styles.fill}>
          {added.map((line) => (
            <HumText
              key={line}
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
            >
              {line}
            </HumText>
          ))}
        </View>
      </PanelRow>
    ) : null;

  if (kind === "panel")
    return (
      <View {...target}>
        <Panel>
          <PanelRow
            key="heading"
            style={[styles.heading, { backgroundColor: colors.amberBg }]}
          >
            <Lane
              icon="warning"
              color={colors.amberText}
              line={type.rowTitle.lineHeight}
            />
            <HumText
              ref={headingRef}
              type="body"
              text={type.rowTitle}
              tabular
              color={colors.amberText}
              accessibilityRole="header"
              accessibilityLiveRegion="polite"
              style={styles.fill}
            >
              {heading}
            </HumText>
          </PanelRow>
          {approval ? (
            <CheckRow
              key="approval"
              action={approvalAction}
              check={{
                ...approval,
                icon: "approval",
                met: false,
                by: null,
                button: null,
              }}
            />
          ) : null}
          {rows}
          {chooseRow}
          {addedRow}
        </Panel>
      </View>
    );

  if (kind === "section")
    return checks.length === 0 && !onChoose ? null : (
      <View {...target} style={styles.section}>
        <HumText
          ref={headingRef}
          type="row-title"
          color={colors.textPrimary}
          accessibilityRole="header"
        >
          {words.readiness}
        </HumText>
        <Panel>
          {checks.length === 0 ? <NoChecks key="none" /> : null}
          {rows}
          {chooseRow}
          {addedRow}
        </Panel>
      </View>
    );

  if (checks.length === 0)
    return (
      <View {...target}>
        <Panel>
          <NoChecks key="none" headingRef={headingRef} />
          {chooseRow}
        </Panel>
      </View>
    );
  return (
    <View {...target}>
      <Panel>
        <Press
          key="ready"
          label={words.ready}
          state={{ expanded: open }}
          onPress={() => setOpen(!open)}
          style={styles.ready}
          pressedStyle={{ backgroundColor: colors.surfaceElevated }}
        >
          <Lane
            icon="check"
            color={colors.clearText}
            line={type.rowTitle.lineHeight}
          />
          <HumText
            ref={headingRef}
            type="body"
            text={type.rowTitle}
            color={colors.clearText}
            accessibilityLiveRegion="polite"
            style={styles.fill}
          >
            {words.ready}
          </HumText>
          <View style={open ? styles.turned : null}>
            <Icon name="chevron-down" size={16} color={colors.textSecondary} />
          </View>
        </Press>
        {open ? rows : null}
        {open ? chooseRow : null}
        {open ? addedRow : null}
      </Panel>
    </View>
  );
}

function NoChecks({
  headingRef,
}: {
  headingRef?: RefObject<ComponentRef<typeof HumText> | null>;
}) {
  const { colors, type } = useShell();
  return (
    <PanelRow>
      <Lane icon="shield-check" line={type.fact.lineHeight} />
      <HumText
        ref={headingRef}
        type="body"
        text={type.fact}
        color={colors.textSecondary}
        style={styles.fill}
      >
        {t("mobile.work-orders.record.noChecks")}
      </HumText>
    </PanelRow>
  );
}

function CheckRow({
  check,
  action,
  onAct,
  children,
}: {
  check: Omit<CheckLine, "check">;
  action?: RowAction | null;
  onAct?: (does: NonNullable<CheckLine["button"]>["does"]) => void;
  children?: ReactNode;
}) {
  const { colors, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const { button } = check;
  const control = action
    ? { ...action, spoken: action.label }
    : button
      ? { ...button, onPress: () => onAct?.(button.does) }
      : null;
  return (
    <View style={[styles.check, large && styles.checkTall]}>
      <View style={[styles.words, !large && styles.fill]}>
        <Lane
          icon={check.icon}
          color={check.met ? colors.clearText : colors.textPrimary}
          line={type.checkTitle.lineHeight}
        />
        <View style={styles.fillText}>
          <View
            accessible
            accessibilityLabel={spokenText(check.spoken)}
            style={styles.lines}
          >
            <HumText
              type="body"
              text={type.checkTitle}
              color={colors.textPrimary}
            >
              {check.label}
            </HumText>
            {[check.reason, check.by].map((line) =>
              line ? (
                <HumText
                  key={line}
                  type="body"
                  text={type.checkReason}
                  tabular
                  color={colors.textSecondary}
                >
                  {dotsAtLineEnd(line)}
                </HumText>
              ) : null,
            )}
            {check.note ? (
              <HumText
                type="body"
                text={type.checkReason}
                color={colors.textPrimary}
              >
                {check.note}
              </HumText>
            ) : null}
          </View>
          {children}
        </View>
      </View>
      {control ? (
        <ActionButton
          label={control.label}
          spoken={control.spoken}
          tone={control.filled ? "primary" : "secondary"}
          size="list"
          style={large ? styles.buttonTall : { width: buttonWidth * fontScale }}
          onPress={control.onPress}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  fillText: { flex: 1, gap: spacing.unit },
  lines: { gap: 2 },
  section: { gap: spacing.sm },
  heading: { alignItems: "flex-start" },
  added: { alignItems: "flex-start" },
  ready: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: phoneSizes.fact.tappable.android,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  turned: { transform: [{ rotate: "180deg" }] },
  check: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: phoneSizes.check.minHeight,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: spacing.sm,
  },
  checkTall: {
    flexDirection: "column",
    alignItems: "stretch",
    paddingVertical: spacing.md,
  },
  words: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  // Under the words, clear of the icon column.
  buttonTall: { marginLeft: 24 + spacing.md },
});
