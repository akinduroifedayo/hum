// The pages an iPhone's keyboard covers from below, for
// keyboard-pages-1363.test.ts: PhoneShell's frame round an Inbox page and
// WorkOrdersScreen's round a checklist step, with plain space where the rest
// of the page is. The shell and the work order's page need too much of the app
// to mount here; what a person types in is drawn as shipped.
import { spacing } from "@hum/tokens";
import type { ComponentType } from "react";
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { FormSheet } from "../src/asset-types/ui";
import { Field } from "../src/auth/ui";
import { SheetScrollView } from "../src/shell/DetentSheet";
import { PinnedActionBar, PinnedBarScope } from "../src/shell/pinned-bar";

type Props = Record<string, unknown>;
// Their files keep these to themselves; render-bar finds them by name.
declare const LateSheet: ComponentType<Props>;
declare const ClashSheet: ComponentType<Props>;
declare const ChecklistRow: ComponentType<Props>;

export function InboxPage({ late, clash }: { late?: Props; clash?: Props }) {
  return (
    <View style={styles.page}>
      <View style={styles.header} />
      <SheetScrollView
        automaticallyAdjustKeyboardInsets
        style={styles.fill}
        contentContainerStyle={styles.body}
      >
        {late ? <LateSheet {...late} /> : null}
        {clash ? <ClashSheet {...clash} /> : null}
      </SheetScrollView>
    </View>
  );
}

export function StepPage({
  step,
  above,
  plain = false,
  action = 52,
}: {
  step: Props;
  above: number;
  /** How tall what the bar holds is. */
  action?: number;
  /** In React Native's own scroll view, as the page was before #1363. */
  plain?: boolean;
}) {
  const Body = plain ? ScrollView : SheetScrollView;
  return (
    <View style={styles.page}>
      <View style={styles.header} />
      <PinnedBarScope
        bar={
          <PinnedActionBar>
            <View style={{ height: action }} />
          </PinnedActionBar>
        }
      >
        {(clearance) => (
          <Body
            automaticallyAdjustKeyboardInsets
            scrollEventThrottle={64}
            style={styles.fill}
            contentContainerStyle={[
              styles.body,
              { paddingBottom: clearance ?? spacing["3xl"] },
            ]}
          >
            <View style={{ height: above }} />
            <ChecklistRow {...step} />
            <View style={styles.rest} />
          </Body>
        )}
      </PinnedBarScope>
    </View>
  );
}

/** A page with a window open over it, and a field in the window. */
export function CoveredPage() {
  return (
    <View style={styles.page}>
      <SheetScrollView automaticallyAdjustKeyboardInsets style={styles.fill}>
        <View style={styles.rest} />
        <Modal>
          <View style={styles.rest} />
          <Field label="Find a part" value="" />
        </Modal>
        <View style={styles.rest} />
      </SheetScrollView>
    </View>
  );
}

/** The sheet a new asset is typed in, down to its last field. */
export function LongForm() {
  return (
    <FormSheet title="New asset" onClose={() => {}}>
      <View style={styles.rest} />
      <Field label="Model" value="" />
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  page: { height: 874 },
  header: { height: 118 },
  fill: { flex: 1 },
  body: { paddingHorizontal: spacing.lg, paddingBottom: spacing["3xl"] },
  rest: { height: 700 },
});
