// i18n-ignore-file: development builds only (__DEV__ group and the design tokens page)
import {
  type ButtonVariant,
  buttonVariants,
  controlStates,
  type InputState,
  nativeTextStyle,
  primitives,
  radius,
  spacing,
  type TypeRole,
} from "@hum/tokens";
import { type ReactNode, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { type HumAppearance, useHumAppearance } from "./appearance";
import {
  buttonLook,
  inputLook,
  type PhoneButtonState,
  phoneButtonStates,
} from "./primitives";

const platform = Platform.OS === "android" ? "android" : "ios";
const type = (role: TypeRole | "body-large") => nativeTextStyle(platform, role);

const sampleText: Record<TypeRole | "body-large", string> = {
  "title-page": "WO-1042 Replace drive belt",
  "title-section": "Drive Motor M-304",
  "row-title": "Parts kitted",
  body: "Lock out the isolator, then check belt tension.",
  "body-large": "Check belt tension at both pulleys.",
  meta: "BIN C-14 · LEAD TIME 2D",
  pill: "Ready",
  telemetry: "00:42:18 · 68.4 °C",
};

const labels: Record<ButtonVariant, string> = {
  primary: "Mark met",
  secondary: "Dismiss",
};

function Section({
  title,
  a,
  children,
}: {
  title: string;
  a: HumAppearance;
  children: ReactNode;
}) {
  return (
    <View
      style={[
        styles.section,
        {
          backgroundColor: a.colors.surface,
          borderColor: a.scheme === "dark" ? a.colors.hairline : "transparent",
        },
      ]}
    >
      <Text style={[type("title-section"), { color: a.colors.textPrimary }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

function Swatch({
  a,
  color,
  label,
}: {
  a: HumAppearance;
  color: string;
  label: string;
}) {
  return (
    <View style={styles.swatchRow}>
      <View
        style={[
          styles.swatch,
          { backgroundColor: color, borderColor: a.colors.hairline },
        ]}
      />
      <Text
        style={[type("meta"), { color: a.colors.textSecondary, flexShrink: 1 }]}
      >
        {label} · {color}
      </Text>
    </View>
  );
}

function SampleButton({
  a,
  variant,
  state,
}: {
  a: HumAppearance;
  variant: ButtonVariant;
  state: PhoneButtonState;
}) {
  const look = buttonLook(a.colors, a.scheme, variant, state, a.motion);
  const scale = useRef(
    new Animated.Value(state === "active" ? look.pressedScale : 1),
  ).current;
  const press = (to: number) =>
    Animated.timing(scale, {
      toValue: to,
      duration: a.motion.pressDuration,
      useNativeDriver: true,
    }).start();
  const inert = state === "disabled" || state === "loading";
  return (
    <View style={styles.stateCell}>
      <View
        style={[
          styles.focusRing,
          { borderColor: look.focusRing ?? "transparent" },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: inert, busy: state === "loading" }}
          disabled={inert}
          onPressIn={() => press(look.pressedScale)}
          onPressOut={() => press(state === "active" ? look.pressedScale : 1)}
        >
          <Animated.View
            style={[
              styles.button,
              {
                backgroundColor: look.backgroundColor,
                borderColor: look.borderColor,
                borderWidth: look.borderWidth,
                borderRadius: look.borderRadius,
                minHeight: look.minHeight,
                paddingHorizontal: look.paddingHorizontal,
                opacity: look.opacity,
                transform: [{ scale }],
              },
            ]}
          >
            {state === "loading" ? (
              <ActivityIndicator size="small" color={look.color} />
            ) : null}
            <Text style={[type("body"), { color: look.color }]}>
              {state === "loading" ? "Saving…" : labels[variant]}
            </Text>
          </Animated.View>
        </Pressable>
      </View>
      <Text style={[type("meta"), { color: a.colors.textMuted }]}>{state}</Text>
    </View>
  );
}

function SampleInput({ a, state }: { a: HumAppearance; state: InputState }) {
  const look = inputLook(a.colors, state);
  return (
    <View style={styles.field}>
      <Text style={[type("meta"), { color: a.colors.textMuted }]}>
        Meter reading ({state})
      </Text>
      <View
        style={[
          styles.focusRing,
          { borderColor: look.focusRing ?? "transparent" },
        ]}
      >
        <TextInput
          editable={state !== "disabled"}
          defaultValue={
            state === "error" ? "-14" : state === "default" ? "" : "14,280"
          }
          placeholder="Hours"
          placeholderTextColor={a.colors.textMuted}
          accessibilityLabel={`Meter reading, ${state}`}
          style={[
            type("body"),
            styles.input,
            {
              borderColor: look.borderColor,
              borderWidth: look.borderWidth,
              borderRadius: look.borderRadius,
              minHeight: look.minHeight,
              backgroundColor: look.backgroundColor,
              color: look.color,
              opacity: look.opacity,
            },
          ]}
        />
      </View>
      {look.errorColor ? (
        <Text style={[type("meta"), { color: look.errorColor }]}>
          Enter a reading of 0 or more
        </Text>
      ) : null}
    </View>
  );
}

/** Every token and core primitive state on the phone, to compare with web /tokens. */
export function TokensSample({ onClose }: { onClose: () => void }) {
  const a = useHumAppearance();
  const [tab, setTab] = useState<"Details" | "Activity">("Details");
  const c = a.colors;
  return (
    <ScrollView
      style={{ backgroundColor: c.canvas }}
      contentContainerStyle={styles.content}
    >
      <View style={styles.header}>
        <Text style={[type("title-page"), { color: c.textPrimary }]}>
          Design tokens
        </Text>
        <Pressable accessibilityRole="button" onPress={onClose} hitSlop={12}>
          <Text style={[type("body"), { color: c.focus }]}>Close</Text>
        </Pressable>
      </View>
      <Text style={[type("meta"), { color: c.textMuted }]}>
        {a.scheme === "dark" ? "OLED dark" : "Light"} · Reduce Motion{" "}
        {a.reduceMotion ? "on" : "off"}
      </Text>

      <Section title="Theme colours" a={a}>
        {Object.entries(c).map(([key, value]) => (
          <Swatch key={key} a={a} color={value} label={key} />
        ))}
      </Section>

      <Section title="Primitives" a={a}>
        {Object.entries(primitives).map(([key, value]) => (
          <Swatch key={key} a={a} color={value} label={key} />
        ))}
      </Section>

      <Section title="Type" a={a}>
        {(Object.keys(sampleText) as (TypeRole | "body-large")[]).map(
          (role) => (
            <View key={role}>
              <Text style={[type("meta"), { color: c.textMuted }]}>{role}</Text>
              <Text style={[type(role), { color: c.textPrimary }]}>
                {sampleText[role]}
              </Text>
            </View>
          ),
        )}
      </Section>

      <Section title="Radius and spacing" a={a}>
        <View style={styles.wrap}>
          {Object.entries(radius).map(([name, px]) => (
            <View key={name} style={styles.stateCell}>
              <View
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: Math.min(px, 22),
                  backgroundColor: c.surfaceElevated,
                  borderWidth: 1,
                  borderColor: c.hairlineStrong,
                }}
              />
              <Text style={[type("meta"), { color: c.textMuted }]}>
                {name} · {px}
              </Text>
            </View>
          ))}
        </View>
        {Object.entries(spacing).map(([name, px]) => (
          <View key={name} style={styles.swatchRow}>
            <Text style={[type("meta"), { color: c.textMuted, width: 64 }]}>
              {name} · {px}
            </Text>
            <View style={{ width: px, height: 12, backgroundColor: c.focus }} />
          </View>
        ))}
      </Section>

      <Section title="Buttons" a={a}>
        {buttonVariants.map((variant) => (
          <View key={variant} style={styles.wrap}>
            {phoneButtonStates.map((state) => (
              <SampleButton key={state} a={a} variant={variant} state={state} />
            ))}
          </View>
        ))}
      </Section>

      <Section title="Inputs and segmented control" a={a}>
        {controlStates.input.map((state) => (
          <SampleInput key={state} a={a} state={state} />
        ))}
        <View
          accessibilityRole="tablist"
          style={[
            styles.segmented,
            { backgroundColor: c.surfaceSubtle, borderColor: c.hairline },
          ]}
        >
          {(["Details", "Activity"] as const).map((label) => (
            <Pressable
              key={label}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === label }}
              onPress={() => setTab(label)}
              style={[
                styles.segment,
                tab === label ? { backgroundColor: c.surface } : null,
              ]}
            >
              <Text
                style={[
                  type("body"),
                  { color: tab === label ? c.textPrimary : c.textSecondary },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      </Section>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
    paddingTop: spacing["3xl"] * 2,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  section: {
    borderRadius: radius.sheet,
    borderWidth: 1,
    padding: spacing.lg,
    gap: spacing.md,
  },
  swatchRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  swatch: { width: 28, height: 28, borderRadius: radius.sm, borderWidth: 1 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  stateCell: { gap: spacing.unit, alignItems: "flex-start" },
  focusRing: { borderWidth: 2, borderRadius: radius.md + 4, padding: 2 },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
  },
  field: { gap: spacing.unit },
  input: { paddingHorizontal: spacing.md },
  segmented: {
    flexDirection: "row",
    alignSelf: "flex-start",
    padding: 2,
    gap: 2,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  segment: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
  },
});
