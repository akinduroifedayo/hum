import { t } from "@hum/i18n/session";
import {
  type PartKit as Kit,
  kitScope,
  kitVerifier,
  kitWords,
  mayWorkOnKit,
  PartKitEditor,
  partKitView,
  pickDraft,
  type ReservationHost,
  readyDraft,
  recoverKitEditor,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type ReactNode, useReducer, useRef, useState } from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  ScrollView,
  StyleSheet,
  type TextInputInstance,
  View,
} from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { useTopInset } from "../shell/frame";
import type { IconName } from "../shell/icons";
import { KeyboardRoom } from "../shell/keyboard-room";
import { screenMargin } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { useLeaveForm } from "../sites/leave-form.ts";
import { SheetHeader } from "../sites/ui";
import { PickBin } from "./PartCards";
import type { PickListTarget } from "./pick-list-arrival.ts";
import { StepInput, StepNote, StepRefButton } from "./step-blocks";

export function PartKit({
  host,
  pickList,
}: {
  host: ReservationHost;
  pickList?: PickListTarget | undefined;
}) {
  const [editor, setEditor] = useState<PartKitEditor | null>(null);
  const [message, setMessage] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [writeBlocked, setWriteBlocked] = useState(false);
  const ownHeading = useRef<HostInstance>(null);
  const heading = pickList?.ref ?? ownHeading;
  const opener = useRef<HostInstance | null>(null);
  const { colors } = useShell();
  const service = host.source.kit;
  if (!service) return null;
  if ("error" in service.result)
    return (
      <View>
        <Line live>
          {service.result.error === "unavailable"
            ? kitWords.unavailable
            : kitWords.failed}
        </Line>
        {service.result.error === "failed" && host.online && (
          <TextButton
            align="start"
            label={kitWords.refresh}
            onPress={host.source.refresh}
          />
        )}
      </View>
    );
  const kit = service.result.kit;
  const view = partKitView(kit, host.source.catalog);
  if (!view) return null;
  if (kit.reservations.length === 0 && !kit.non_stock_pending) return null;
  const mayWrite = mayWorkOnKit(host) && !writeBlocked;
  const pending = service.api.pending(kitScope(host));
  const canWrite =
    mayWrite &&
    (host.online ? !host.source.refreshing : !!host.queueKit) &&
    !pending &&
    !host.kitQueued;
  const verified = kitVerifier(kit, host);
  const compact =
    !!verified &&
    !view.split &&
    !view.blockers.length &&
    view.placements.length > 0 &&
    view.placements.every((p) =>
      p.rows.every((row) => row.held === 0 && row.shortage === 0),
    );
  const toggle = expanded
    ? t("session.part-kit.hideBins")
    : t("session.part-kit.showBins");
  const show = (next: PartKitEditor | null) => {
    setMessage("");
    setEditor(next);
  };
  const returnFocus = () => {
    const target = opener.current ?? heading.current;
    if (target) AccessibilityInfo.sendAccessibilityEvent(target, "focus");
  };
  const close = () => {
    setEditor(null);
    // Android doesn't send Modal's onDismiss event.
    requestAnimationFrame(returnFocus);
  };
  const pickButton = (row: { id: string; name: string; bin: string }) => (
    <KitButton
      label={kitWords.pick}
      spokenName={kitWords.openPick(row.name, row.bin)}
      open={(target) => {
        opener.current = target;
        show(new PartKitEditor(pickDraft(kit, row.id)));
      }}
    />
  );

  return (
    <View style={{ gap: spacing.sm }} onLayout={pickList?.onLayout}>
      <HumText
        ref={heading}
        accessibilityRole="header"
        type="title-section"
        color={colors.textPrimary}
      >
        {kitWords.title}
      </HumText>
      {kit.staging_spot && (
        <View style={{ gap: spacing.unit }}>
          <HumText type="meta" color={colors.textSecondary}>
            {kitWords.spot}
          </HumText>
          <HumText type="row-title" color={colors.textPrimary}>
            {kit.staging_spot}
          </HumText>
        </View>
      )}
      {verified ? (
        <StepNote icon="check" color={colors.clearText}>
          {verified}
        </StepNote>
      ) : null}

      {compact && (
        <TextButton
          align="start"
          label={toggle}
          onPress={() => setExpanded(!expanded)}
        />
      )}
      {(!compact || expanded) &&
        view.placements.map((placement) => (
          <PickBin
            key={placement.id}
            place={placement.name}
            rows={placement.rows}
            pick={(id) => {
              const row = view.rows.get(id);
              return row && canWrite && row.held > 0 ? pickButton(row) : null;
            }}
          />
        ))}

      {view.split && (
        <View>
          <Line>{kitWords.split}</Line>
          {view.spots.map(({ spot, unit, text }) => (
            <Line key={JSON.stringify([spot, unit])}>{text}</Line>
          ))}
        </View>
      )}

      {view.nothingHeld && (
        <Line warning icon="warning">
          {t("session.part-kit.nothingHeld")}
        </Line>
      )}
      {!view.autoCovered &&
        view.blockers.map((blocker) => (
          <Line key={blocker} icon="information">
            {blocker}
          </Line>
        ))}
      {!kit.kit_marked_ready && view.blockers.length === 0 && (
        <Line icon="clock">{t("session.part-kit.awaiting")}</Line>
      )}
      {view.autoCovered && (
        <Line icon="check">{t("session.part-kit.auto")}</Line>
      )}
      {canWrite && !kit.kit_marked_ready && (
        <KitButton
          label={kitWords.ready}
          disabled={view.blockers.length > 0}
          open={(target) => {
            opener.current = target;
            show(new PartKitEditor(readyDraft(kit)));
          }}
        />
      )}
      {host.kitQueued && (
        <Line live icon="clock">
          {kitWords.queued}
        </Line>
      )}
      {mayWrite && host.online && pending && (
        <KitButton
          label={kitWords.check}
          open={(target) => {
            opener.current = target;
            show(recoverKitEditor(host, kit));
          }}
        />
      )}
      {message !== "" && (
        <Line live icon="information">
          {message}
        </Line>
      )}
      {editor && mayWrite && (
        <KitSheet
          host={host}
          kit={kit}
          editor={editor}
          close={close}
          finished={(result) => {
            opener.current = null;
            setMessage(result);
            close();
          }}
          returnFocus={returnFocus}
          blockWrites={() => setWriteBlocked(true)}
        />
      )}
    </View>
  );
}

function KitButton({
  label,
  spokenName = label,
  open,
  disabled = false,
}: {
  label: string;
  spokenName?: string;
  disabled?: boolean;
  open: (target: HostInstance | null) => void;
}) {
  const ref = useRef<HostInstance>(null);
  return (
    <StepRefButton
      ref={ref}
      label={label}
      spoken={spokenName}
      disabled={disabled}
      onPress={() => open(ref.current)}
    />
  );
}

function Line({
  children,
  live,
  warning,
  icon,
}: {
  children: ReactNode;
  live?: boolean;
  warning?: boolean;
  /** The mark in front of the words. */
  icon?: IconName;
}) {
  const { colors } = useShell();
  return (
    <StepNote
      icon={icon}
      polite={!!live}
      color={warning ? colors.amberText : undefined}
    >
      {children}
    </StepNote>
  );
}

function KitSheet({
  host,
  kit,
  editor,
  close,
  finished,
  returnFocus,
  blockWrites,
}: {
  host: ReservationHost;
  kit: Kit;
  editor: PartKitEditor;
  close: () => void;
  finished: (message: string) => void;
  returnFocus: () => void;
  blockWrites: () => void;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const Field = StepInput;
  const top = useTopInset();
  const [, render] = useReducer((n) => n + 1, 0);
  const title = useRef<HostInstance>(null);
  const spot = useRef<TextInputInstance>(null);
  const draft = editor.draft;
  const pending = host.source.kit?.api.pending(kitScope(host));
  const row =
    draft.kind === "pick"
      ? partKitView(kit, host.source.catalog)?.rows.get(draft.reservationId)
      : undefined;
  const needsSpot =
    draft.kind === "pick" || draft.consolidate || kit.staging_spot === null;
  const submit = async () => {
    const task = editor.submit(host, kit);
    render();
    const result = await task;
    render();
    if (result === "saved")
      finished(
        draft.kind === "pick"
          ? t("session.part-kit.savedPick")
          : t("session.part-kit.savedReady"),
      );
    else if (result === "queued") finished("");
    else if (
      editor.outcome === "denied" ||
      editor.outcome === "unavailable" ||
      editor.outcome === "locked"
    ) {
      blockWrites();
      finished(editor.message ?? "");
    } else if (editor.outcome === "consolidate") {
      requestAnimationFrame(() => spot.current?.focus());
    }
  };
  const [draftAtOpen] = useState(() => JSON.stringify(draft));
  const leaveForm = useLeaveForm(
    !pending && JSON.stringify(draft) !== draftAtOpen,
    null,
  );
  const cancel = () => {
    if (editor.busy) return;
    leaveForm(close);
  };
  return (
    <Modal
      animationType={reduceMotion ? "fade" : "slide"}
      presentationStyle={platform === "ios" ? "formSheet" : "fullScreen"}
      onRequestClose={cancel}
      onDismiss={returnFocus}
      onShow={() => {
        if (title.current)
          AccessibilityInfo.sendAccessibilityEvent(title.current, "focus");
      }}
    >
      <KeyboardRoom
        style={{
          flex: 1,
          backgroundColor: colors.canvas,
          paddingTop: platform === "ios" ? spacing.sm : top,
        }}
      >
        <SheetHeader
          title={editor.title}
          titleRef={title}
          cancel={kitWords.cancel}
          fullScreen
          style={styles.sheetHead}
          onClose={cancel}
        />
        <PinnedBarScope
          bar={
            <PinnedActionBar>
              <PrimaryButton
                label={
                  pending
                    ? pending.phase === "retry"
                      ? kitWords.retry
                      : kitWords.check
                    : editor.title
                }
                loading={editor.busy}
                disabled={!editor.canSubmit(host, kit)}
                onPress={() => void submit()}
              />
            </PinnedActionBar>
          }
        >
          {(clearance) => (
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{
                gap: spacing.sm,
                padding: spacing.md,
                paddingBottom: clearance ?? spacing.md,
              }}
            >
              {row && (
                <Line>
                  {row.name} · {row.location}
                </Line>
              )}
              {row && draft.kind === "pick" && (
                <Field
                  label={kitWords.quantity(row.unit)}
                  help={`${kitWords.maximum(row.held)} · ${t("session.part-kit.quantityHelp")}`}
                  keyboard="decimal-pad"
                  value={draft.quantity}
                  editable={!editor.busy && !pending}
                  onChange={(value) => {
                    draft.quantity = value;
                    render();
                  }}
                />
              )}
              {needsSpot ? (
                <Field
                  inputRef={spot}
                  preserveCase
                  label={
                    draft.kind === "pick" ? kitWords.spot : kitWords.consolidate
                  }
                  help={t("session.part-kit.spotHelp")}
                  value={draft.spot}
                  editable={!editor.busy && !pending}
                  onChange={(value) => {
                    draft.spot = value;
                    render();
                  }}
                />
              ) : (
                <Line>
                  {kitWords.spot} · {kit.staging_spot}
                </Line>
              )}
              {!host.online && host.queueKit && <Line>{kitWords.offline}</Line>}
              {editor.message && <Line live>{editor.message}</Line>}
            </ScrollView>
          )}
        </PinnedBarScope>
      </KeyboardRoom>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheetHead: { paddingHorizontal: screenMargin },
});
