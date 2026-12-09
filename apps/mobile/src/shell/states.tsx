import { spokenText } from "@hum/session";
import { spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { Banner, Snackbar } from "../sites/ui";
import {
  loadFailedLook,
  type SkeletonShape,
  skeletonBar,
  skeletonRows,
} from "./states-model.ts";
import { useShell } from "./ui";

// The phone's load and error states (DESIGN.md "Empty, Loading, Error and
// Offline"). Offline is NoConnectionBanner in sites/ui.

/**
 * A static skeleton for a first load online: `--bg-tray` bars shaped like
 * what is coming, never a spinner on a blank page. It reads as one busy
 * element named by `label`.
 */
export function SkeletonBars({
  shape,
  label,
}: {
  shape: SkeletonShape;
  label: string;
}) {
  const { colors } = useShell();
  return (
    <View
      accessible
      accessibilityLabel={spokenText(label)}
      accessibilityLiveRegion="polite"
      accessibilityState={{ busy: true }}
      style={styles.bars}
    >
      {skeletonRows(shape).map((width, index) => (
        <View
          key={index}
          style={[
            styles.bar,
            {
              width: width as `${number}%`,
              backgroundColor: colors.surfaceSubtle,
            },
          ]}
        />
      ))}
    </View>
  );
}

/**
 * A load error: `Couldn’t load X`, what to know, and a text action. iOS shows
 * an inset plate under the header with the alert glyph; Android shows the
 * actionable Snackbar when the screen gives it a bottom edge to sit on.
 */
export function LoadFailedNote({
  title,
  body = "",
  action,
  snackbarBottom,
}: {
  title: string;
  body?: string;
  action: { label: string; onPress: () => void };
  /** Android only: where the Snackbar sits above the screen's bottom edge. */
  snackbarBottom?: number;
}) {
  const { platform } = useShell();
  if (loadFailedLook(platform, snackbarBottom) === "snackbar")
    return (
      <Snackbar
        text={body ? `${title}. ${body}` : title}
        action={action}
        bottom={snackbarBottom ?? 0}
      />
    );
  return (
    <Banner
      icon="alert"
      lead={title}
      body={body}
      inset
      stacked
      action={action}
    />
  );
}

const styles = StyleSheet.create({
  bars: { gap: spacing.sm, paddingVertical: spacing.sm },
  bar: { height: skeletonBar.height, borderRadius: skeletonBar.radius },
});
