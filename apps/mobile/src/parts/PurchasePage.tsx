import { transferWords } from "@hum/session";
import { spacing } from "@hum/tokens";
import type { ComponentProps, ReactNode, RefObject } from "react";
import { type ScrollViewInstance, StyleSheet, View } from "react-native";
import { BusyForm, Note } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { SheetScrollView } from "../shell/DetentSheet";
import { AndroidModalFrame, SheetInsets, useBottomInset } from "../shell/frame";
import { KeyboardRoom } from "../shell/keyboard-room";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { NoConnectionBanner, PageTitle, ScreenBar } from "../sites/ui";
import { PurchaseWords } from "./PurchaseParts.tsx";

/** The way out of a page: back to the one it names, or closing them all. */
export type PurchaseLeave = { to: string | null; onPress: () => void };

/** What came of the last change. */
export type PurchaseMessage = { text: string; problem?: boolean };

export type PurchaseBarAction = {
  id: string;
  label: string;
  /** The page's one filled button. The rest are outlined. */
  filled?: boolean;
  /** Turns a purchase down: outlined, its words in red. */
  rejects?: boolean;
  disabled?: boolean;
  busy?: boolean;
  onPress: () => void;
};

/**
 * A page of purchases: its top bar, what stands on the ground, and a solid
 * bar at the foot with the decisions and why one of them is off.
 */
export function PurchasePage({
  top,
  leave,
  name,
  title,
  state,
  site,
  offline,
  busy = false,
  message,
  notes = [],
  foot,
  actions = [],
  room = 0,
  scroll,
  children,
}: {
  /** The page's own title, on the ground, where it isn't the bar's. */
  title?: string;
  /** Under the title: what state it is in. */
  state?: ReactNode;
  site?: string;
  /** No signal: what can't be done until it is back. */
  offline?: string | undefined;
  /** A change is on its way: what is typed keeps still. */
  busy?: boolean;
  message?: PurchaseMessage | null | undefined;
  /** Above the buttons, why one is off. */
  notes?: readonly (string | null | undefined)[];
  /** Above the buttons: the reason box, or the sum of what is chosen. */
  foot?: ReactNode;
  actions?: readonly PurchaseBarAction[];
  /** What a floating button covers at the end of the page. */
  room?: number;
  /** For a page that moves to a part of itself. */
  scroll?: RefObject<ScrollViewInstance | null>;
  children: ReactNode;
} & (
  | {
      /** A page over the shell brings its own bar, with the sync pill. */
      top: ReactNode;
      leave?: never;
      name?: never;
    }
  | {
      top?: never;
      leave: PurchaseLeave;
      /** In the top bar: a record's code, or what the page is. */
      name: string | null;
    }
)) {
  const { colors, platform } = useShell();
  const bottomInset = useBottomInset();
  const said = notes.filter((note): note is string => Boolean(note));
  const bar =
    message || foot || said.length > 0 || actions.length > 0 ? (
      <PinnedActionBar>
        {message ? (
          <Note
            tone={message.problem ? "redline" : "neutral"}
            icon={message.problem ? "alert" : "check"}
            body={message.text}
          />
        ) : null}
        {said.map((note) => (
          <PurchaseWords key={note}>{note}</PurchaseWords>
        ))}
        {foot}
        <PurchaseButtons actions={actions} />
      </PinnedActionBar>
    ) : null;
  return (
    <View
      accessibilityViewIsModal
      style={[styles.fill, { backgroundColor: colors.canvas }]}
    >
      {leave ? (
        <ScreenBar
          kind="sheet"
          title={name}
          titleIsLabel={title !== undefined}
          {...(leave.to
            ? { back: { label: leave.to, onPress: leave.onPress } }
            : {
                dismiss: {
                  cancel: transferWords.cancel,
                  close: transferWords.cancel,
                  onPress: leave.onPress,
                },
              })}
        />
      ) : (
        top
      )}
      <KeyboardRoom>
        <BusyForm value={busy}>
          <PinnedBarScope bar={bar}>
            {(clearance) => (
              <SheetScrollView
                ref={scroll}
                obscured={clearance}
                keyboardDismissMode={
                  platform === "ios" ? "interactive" : "on-drag"
                }
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={[
                  styles.body,
                  {
                    paddingBottom:
                      (clearance ?? bottomInset + spacing["2xl"]) + room,
                  },
                ]}
              >
                {offline ? <NoConnectionBanner inset body={offline} /> : null}
                {title || site ? (
                  <View style={styles.head}>
                    {title ? <PageTitle>{title}</PageTitle> : null}
                    {state}
                    {site ? <PurchaseWords>{site}</PurchaseWords> : null}
                  </View>
                ) : null}
                {children}
              </SheetScrollView>
            )}
          </PinnedBarScope>
        </BusyForm>
      </KeyboardRoom>
    </View>
  );
}

/** The window the pages stand in: a sheet, or the whole display. */
export function PurchaseWindow({
  whole = false,
  modal = { visible: true },
  onBack,
  children,
}: {
  whole?: boolean;
  /** From `useWindowLeave`, for one that makes way for another. */
  modal?: Pick<
    ComponentProps<typeof Modal>,
    "visible" | "onDismiss" | "window"
  >;
  onBack: () => void;
  children: ReactNode;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const android = platform === "android";
  return (
    <Modal
      {...modal}
      animationType={reduceMotion ? "fade" : "slide"}
      presentationStyle={whole ? "fullScreen" : "pageSheet"}
      statusBarTranslucent={android}
      navigationBarTranslucent={android}
      onRequestClose={onBack}
    >
      {android ? (
        <AndroidModalFrame style={{ backgroundColor: colors.canvas }}>
          {children}
        </AndroidModalFrame>
      ) : whole ? (
        children
      ) : (
        <SheetInsets top={0}>{children}</SheetInsets>
      )}
    </Modal>
  );
}

/** Two short ones stand side by side; long ones, large text or more stack. */
export function PurchaseButtons({
  actions,
  size = "bar",
}: {
  actions: readonly PurchaseBarAction[];
  /** `list`: in a card on the page. */
  size?: "bar" | "list";
}) {
  const { fontScale } = useShell();
  const side =
    actions.length === 2 &&
    actions.every(({ label }) => label.length <= 20) &&
    fontScale < largeTextScale;
  if (actions.length === 0) return null;
  return (
    <View style={side ? styles.side : styles.stack}>
      {actions.map(({ id, filled, rejects, ...action }) => (
        <ActionButton
          key={id}
          {...action}
          size={size}
          tone={rejects ? "danger" : filled ? "primary" : "secondary"}
          style={side ? styles.fill : undefined}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: {
    gap: spacing.lg,
    paddingHorizontal: screenMargin,
    paddingTop: spacing.lg,
  },
  head: { gap: spacing.unit },
  side: { flexDirection: "row", gap: spacing.sm },
  stack: { gap: spacing.sm },
});
