// A stand-in sheet for after-m2-focus-reveal.test.ts (P6): Close-out's frame
// (DetentSheet at full, SheetScrollView, the pinned action) around its Add a
// part row and a second field, with plain space where its sections are. The
// sheet itself needs too much of the app to mount here.
import { spacing } from "@hum/tokens";
import { StyleSheet, TextInput, View } from "react-native";
import { PrimaryButton } from "../src/auth/ui";
import { DetentSheet, SheetScrollView } from "../src/shell/DetentSheet";
import { SheetInsets } from "../src/shell/frame";
import { PinnedActionBar, PinnedBarScope } from "../src/shell/pinned-bar";

export function FocusProbe({ above }: { above: number }) {
  return (
    <DetentSheet full background="#000" onClose={() => {}}>
      <SheetInsets>
        <View style={styles.fill}>
          <PinnedBarScope
            bar={
              <PinnedActionBar>
                <PrimaryButton label="Done" onPress={() => {}} />
              </PinnedActionBar>
            }
          >
            {(bottom) => (
              <SheetScrollView
                style={styles.fill}
                obscured={bottom}
                contentContainerStyle={{
                  paddingBottom: (bottom ?? 0) + spacing.lg,
                }}
              >
                <View style={{ height: above }} />
                <View testID="row" style={styles.row}>
                  <TextInput accessibilityLabel="Add a part" />
                </View>
                <View style={styles.gap} />
                <View style={styles.row}>
                  <TextInput accessibilityLabel="Note" />
                </View>
                <View style={styles.below} />
              </SheetScrollView>
            )}
          </PinnedBarScope>
        </View>
      </SheetInsets>
    </DetentSheet>
  );
}

/** The same scroll view on a page of its own, opened part of the way down. */
export function PageProbe({ from }: { from: number }) {
  return (
    <View style={styles.page}>
      <SheetScrollView style={styles.fill} contentOffset={{ x: 0, y: from }}>
        <View style={styles.below} />
        <View style={styles.row}>
          <TextInput accessibilityLabel="Add a part" />
        </View>
        <View style={styles.below} />
      </SheetScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { height: 700 },
  fill: { flex: 1 },
  row: { height: 56, justifyContent: "center", paddingHorizontal: spacing.lg },
  gap: { height: 380 },
  below: { height: 600 },
});
