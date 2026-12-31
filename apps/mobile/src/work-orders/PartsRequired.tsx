import { t as mobileText } from "@hum/i18n/mobile";
import { t } from "@hum/i18n/session";
import {
  creditedWords,
  guardPartsBars,
  partsRights,
  pendingReservations,
  type ReservationChange,
  type ReservationClient,
  ReservationEditor,
  type ReservationHost,
  type ReservationSource,
  ReviewHold,
  reservationAccess,
  reservationOther,
  reservationResultLink,
  reservationRows,
  type ShortagePurchase,
  spokenText,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { AppState, ScrollView, StyleSheet, View } from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { useTopInset } from "../shell/frame";
import { KeyboardRoom } from "../shell/keyboard-room";
import { screenMargin } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { SheetHeader } from "../sites/ui";
import { whenShown } from "./on-screen.ts";
import { DetailCard, PartCards } from "./PartCards";
import { PartKit } from "./PartKit";
import type { PickListTarget } from "./pick-list-arrival.ts";
import { StepBones, StepInput, StepNote } from "./step-blocks";
import { Choice } from "./WorkOrdersScreen";

export function PartsRequired(
  host: ReservationHost & {
    renderPurchase?:
      | ((shortage: ShortagePurchase, close: () => void) => ReactNode)
      | undefined;
    pickList?: PickListTarget | undefined;
    /** Rejected before any start: only the web changes its parts (#1523). */
    webOnly?: ReadonlySet<string>;
    /** The same, read when a button is pressed. */
    correctedOnWeb?: (id: string) => boolean;
  },
) {
  const [purchase, setPurchase] = useState<ShortagePurchase | null>(null);
  const openPurchase = (part: { partId: string; units: number }) =>
    setPurchase({
      ...part,
      workOrderId: host.order.id,
      job:
        host.order.code ?? creditedWords(host.order.title, host.order.title_by),
    });
  const { colors, platform } = useShell();
  const [draft, setEditor] = useState<ReservationEditor | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  // iOS sends onDismiss only if the native window stays mounted while
  // visible changes to false. Keep its contents through the animation.
  const [closing, setClosing] = useState<ReservationEditor | null>(null);
  const settled = useRef(false);
  useLayoutEffect(() => {
    if (!settled.current || draft) return;
    if (!closing) {
      settled.current = false;
      return guardPartsBars();
    }
    // A lost native event must not lock the bars indefinitely. This watchdog
    // is cancelled on dismissal and never adds time to a normal close.
    const watchdog = 5000;
    const release = guardPartsBars(watchdog);
    const timer = setTimeout(() => {
      settled.current = false;
      setClosing(null);
    }, watchdog);
    return () => {
      clearTimeout(timer);
      release();
    };
  }, [draft, closing]);
  // Put away, a sheet that waits for the connection comes back with it.
  const [away, setAway] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const rights = partsRights(host.may);
  const [had, setHad] = useState(rights);
  const latest = useRef(host);
  latest.current = host;
  // The web alone changes these jobs' parts, so nothing is taken from them.
  const blocked = (id: string) => !!latest.current.webOnly?.has(id);
  const access = reservationAccess({ ...host, blocked });
  if (!access) {
    // Nothing of it stays for someone who may no longer read the site.
    if (draft) setEditor(null);
    return null;
  }
  if (had !== rights) {
    setHad(rights);
    setPurchase(null);
    setSaved(null);
    setMenu(null);
    if (!draft?.holds) setEditor(null);
  }
  // An open sheet keeps its review, but offers and sends by what holds now.
  const live: ReservationHost = {
    ...host,
    blocked,
    destinations: () =>
      latest.current.source.accessibleOrders.filter(
        ({ id }) => !latest.current.webOnly?.has(id),
      ),
  };
  const maySend = (command: ReservationChange) => {
    const now = latest.current;
    const may = reservationAccess(now);
    if (now.order.id !== host.order.id) return false;
    if (now.source.viewerId !== host.source.viewerId) return false;
    return command.kind === "reserve_part"
      ? !!may?.reserve && !now.correctedOnWeb?.(now.order.id)
      : !!may?.move &&
          !now.correctedOnWeb?.(now.order.id) &&
          !now.correctedOnWeb?.(reservationOther(command));
  };
  const webOnly = host.webOnly?.has(host.order.id) ?? false;
  const offered = {
    ...access,
    reserve: access.reserve && !webOnly,
    move: access.move && !webOnly,
    fills: webOnly ? [] : access.fills,
    fillsFailed: access.fillsFailed && !webOnly,
  };
  if (purchase && !host.may("preparePurchases")) setPurchase(null);
  const recovered = draft?.recover(live);
  const editor = recovered ?? draft;
  if (recovered) setEditor(recovered);
  const ready = !!editor?.readyFor(host);
  const waiting = !!editor?.awaits(host) && !(ready && host.source.current());
  if (away && !waiting) setAway(false);
  /** Opens a sheet, or the one whose change is still in doubt: never both. */
  const start = (next: ReservationEditor) => {
    // A new inline press can arrive after a lost native dismissal event.
    if (closing) {
      settled.current = false;
      setClosing(null);
    }
    if (editor?.inDoubt && (ready || waiting)) setAway(false);
    else setEditor(next);
  };
  const sheet =
    closing ?? (editor && (ready || waiting) && !away ? editor : null);
  const failure = host.source.failed ? (
    <View>
      <StepNote icon="alert">{t("session.reservations.failed")}</StepNote>
      <TextButton
        align="start"
        label={t("session.reservations.refresh")}
        onPress={host.source.refresh}
      />
    </View>
  ) : null;
  const rows = reservationRows(offered);
  const link = reservationResultLink(host, saved);
  return (
    <View style={{ gap: spacing.sm }}>
      <HumText
        type="title-section"
        accessibilityRole="header"
        color={colors.textPrimary}
      >
        {t("session.reservations.title")}
      </HumText>
      {!host.online && (
        <StepNote icon="no-connection">
          {t("session.reservations.offline")}
        </StepNote>
      )}
      {!host.online && waiting && away && (
        <StepNote icon="alert" strokeWidth={2} color={colors.textPrimary}>
          {t("session.reservations.awaitingSheet")}
        </StepNote>
      )}
      {failure ??
        (!rows && !host.online ? (
          <HumText type="body" color={colors.textSecondary}>
            {t("session.part-kit.noOfflineCopy")}
          </HumText>
        ) : !rows ? (
          <StepBones label={t("session.reservations.loading")} />
        ) : rows.length === 0 ? (
          <HumText color={colors.textPrimary} type="body">
            {t("session.reservations.empty")}
          </HumText>
        ) : (
          <PartCards
            rows={rows}
            menu={menu}
            onMenu={setMenu}
            onMove={(id) => start(new ReservationEditor(live, id))}
            onFill={(part) => start(new ReservationEditor(live, null, part))}
            onPurchase={host.renderPurchase ? openPurchase : undefined}
          />
        ))}
      {offered.fillsFailed && !failure ? (
        <View>
          <StepNote icon="alert">
            {t("session.shortage-fill.sourcesFailed")}
          </StepNote>
          <TextButton
            align="start"
            label={t("session.week-conflicts.tryAgain")}
            onPress={() => void host.source.refreshFills?.()}
          />
        </View>
      ) : null}
      {host.source.kit && (
        <PartKit key={rights} host={host} pickList={host.pickList} />
      )}
      {offered.reserve && (
        <TextButton
          align="start"
          label={t("session.reservations.reserve")}
          onPress={() => start(new ReservationEditor(live, null))}
        />
      )}
      {saved !== null && (
        <HumText
          color={colors.textPrimary}
          accessibilityLiveRegion="polite"
          type="body"
        >
          {t("session.reservations.done")}
        </HumText>
      )}
      {saved && link ? (
        <TextButton label={link} onPress={() => host.open(saved)} />
      ) : null}
      {sheet && (
        <ReservationSheet
          editor={sheet}
          dismissed={
            closing
              ? () =>
                  setClosing((current) =>
                    current === closing ? null : current,
                  )
              : undefined
          }
          webOnly={host.webOnly}
          maySend={maySend}
          waiting={waiting}
          close={() => {
            if (waiting) return setAway(true);
            sheet.close();
            setEditor(null);
          }}
          open={(id) => {
            sheet.close();
            setEditor(null);
            if (id !== host.order.id) host.open(id);
          }}
          saved={(id) => {
            settled.current = true;
            if (platform === "ios") setClosing(sheet);
            setSaved(id);
            setEditor(null);
            setMenu(null);
            host.source.refresh();
          }}
        />
      )}
      {purchase &&
        host.may("preparePurchases") &&
        host.renderPurchase?.(purchase, () => setPurchase(null))}
    </View>
  );
}

function ReservationSheet({
  editor,
  dismissed,
  webOnly,
  maySend,
  waiting,
  close,
  open,
  saved,
}: {
  editor: ReservationEditor;
  dismissed: (() => void) | undefined;
  /** Its change can't be checked until a new load arrives. */
  waiting: boolean;
  webOnly: ReadonlySet<string> | undefined;
  maySend: (command: ReservationChange) => boolean;
  close: () => void;
  open: (id: string) => void;
  saved: (id: string) => void;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const top = useTopInset();
  const [, render] = useReducer((n) => n + 1, 0);
  const [hold] = useState(() => new ReviewHold(render));
  // A successful outcome check can remove the last eligible reservation.
  // Keep the modal and its last view alive until iOS reports it gone.
  const current = editor.view;
  const last = useRef(current);
  if (!dismissed) last.current = current;
  const view = dismissed ? last.current : current;
  /** The review to confirm; null when the next step is anything else. */
  const review =
    view?.command && !editor.stale && !editor.uncertain && !waiting
      ? editor.review
      : null;
  useEffect(() => {
    if (!review) return;
    let callOff = () => {};
    const show = () => {
      callOff = whenShown(() => hold.show(review));
    };
    const hide = () => {
      callOff();
      hold.drop();
    };
    const { currentState } = AppState;
    if (currentState !== "background" && currentState !== "inactive") show();
    // Time spent away isn't time to read it, so coming back starts it again.
    const app = AppState.addEventListener("change", (state) => {
      if (hold.isOn(review)) return;
      hide();
      if (state === "active") show();
    });
    return () => {
      app.remove();
      hide();
    };
  }, [review, hold]);
  if (!view) return null;
  const locked = !!dismissed || editor.busy || editor.uncertain;
  const canLeave = !locked || waiting;
  // A write already on its way can still be checked.
  const changes = [editor.host.order.id, editor.otherJob];
  const stopped = !locked && changes.some((id) => webOnly?.has(id));
  const setQuantity = (value: string) => {
    editor.quantity = value;
    render();
  };
  const invalid = t("session.reservations.invalid");
  // Said under the field, once something is typed.
  const wrong = !!view.unit && view.details.includes(invalid);
  const cancel = () => {
    if (canLeave) close();
  };
  /** What the button drawn now does. It can't become another step's press. */
  const { step } = editor;
  const act = async () => {
    if (waiting || dismissed) return;
    const pending = review
      ? editor.confirmReview(review, maySend)
      : step === "refresh"
        ? editor.refreshReview()
        : step === "check"
          ? editor.checkOutcome()
          : step === "reserve"
            ? editor.reserveNow(maySend)
            : editor.reviewChange(maySend);
    render();
    const result = await pending;
    if (result) saved(reservationOther(result));
    else render();
  };
  return (
    <Modal
      visible={!dismissed}
      untilGone
      onDismiss={dismissed}
      animationType={reduceMotion ? "fade" : "slide"}
      presentationStyle={platform === "ios" ? "formSheet" : "fullScreen"}
      onRequestClose={cancel}
    >
      <KeyboardRoom
        style={{
          flex: 1,
          backgroundColor: colors.canvas,
          paddingTop: platform === "ios" ? spacing.sm : top,
        }}
      >
        <SheetHeader
          title={view.title}
          cancel={t("session.reservations.cancel")}
          close={t("session.reservations.cancel")}
          fullScreen
          style={styles.sheetHead}
          onClose={cancel}
        />
        <PinnedBarScope
          bar={
            <PinnedActionBar>
              <PrimaryButton
                label={
                  editor.stale
                    ? t("session.reservations.refresh")
                    : editor.uncertain || waiting
                      ? t("session.reservations.check")
                      : view.action
                }
                loading={editor.busy}
                disabled={
                  !view.command ||
                  editor.busy ||
                  stopped ||
                  waiting ||
                  (!!review && !hold.isOn(review))
                }
                onPressIn={() => hold.press("pointer")}
                onPressOut={() => hold.lift("pointer")}
                onPress={() => {
                  // One that began before this review could be confirmed.
                  if (review && !hold.takes(review, "pointer")) return;
                  void act();
                }}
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
              {stopped ? (
                <StepNote>{mobileText("mobile.approvals.planner")}</StepNote>
              ) : null}
              {view.options.length > 0 && (
                <Choice<string>
                  label={view.field}
                  value={editor.choice}
                  placeholder={t("session.reservations.choose")}
                  disabled={locked}
                  options={view.options}
                  onChange={(v) => {
                    editor.select(v);
                    render();
                  }}
                />
              )}
              {view.unit ? (
                <StepInput
                  label={t("session.reservations.qty", { unit: view.unit })}
                  help={wrong ? invalid : undefined}
                  error={wrong && editor.quantity.trim() ? invalid : undefined}
                  value={editor.quantity}
                  keyboard="decimal-pad"
                  editable={!locked}
                  onChange={setQuantity}
                />
              ) : null}

              <DetailCard
                lines={view.details.filter((d) => !wrong || d !== invalid)}
              />
              {view.sides.map((side) => (
                <View key={side.id}>
                  <TextButton
                    align="start"
                    label={[side.heading, side.job].join(" · ")}
                    accessibilityLabel={spokenText(
                      `${side.heading}. ${side.open}`,
                    )}
                    disabled={locked}
                    onPress={() => open(side.id)}
                  />
                  <DetailCard lines={side.lines} />
                </View>
              ))}
              {view.warning ? (
                <StepNote icon="warning" color={colors.amberText}>
                  {view.warningText}
                </StepNote>
              ) : null}

              {(editor.stale || editor.refreshed) && (
                <HumText
                  accessibilityLiveRegion="polite"
                  color={colors.textPrimary}
                  type="body"
                >
                  {editor.stale
                    ? t("session.reservations.retry")
                    : view.refreshedText}
                </HumText>
              )}
              {(editor.uncertain || waiting) && (
                <HumText color={colors.textPrimary} type="body">
                  {waiting
                    ? t("session.shortage-fill.waiting")
                    : t("session.reservations.uncertain")}
                </HumText>
              )}
            </ScrollView>
          )}
        </PinnedBarScope>
      </KeyboardRoom>
    </Modal>
  );
}

export function useLiveReservations(
  client: ReservationClient | undefined,
  orderId: string | undefined,
  siteId: string,
  personId: string,
  online: boolean,
  orders: ReservationSource["accessibleOrders"],
  changed?: () => void,
  syncRevision?: number | null,
  /** May fill a shortage, so the panel asks who can give the part. */
  mayFill = false,
): ReservationSource | undefined {
  const [epoch, reload] = useReducer((n) => n + 1, 0);

  const [loaded, setLoaded] = useState<{
    client: ReservationClient;
    personId: string;
    source: ReservationSource;
  }>();
  useEffect(() => {
    if (!client || !orderId) {
      setLoaded(undefined);
      return;
    }
    if (!online) return;
    const abort = new AbortController();
    const matches = (previous: typeof loaded) =>
      previous?.client === client &&
      previous.personId === personId &&
      previous.source.siteId === siteId &&
      previous.source.orderId === orderId;
    const refresh = () => reload();
    const read = () =>
      client(siteId, orderId, abort.signal, refresh, personId, mayFill);
    // Only the newest look-up of who can give a part may be shown.
    let lookUp = 0;
    const put = (source: ReservationSource) => {
      if (abort.signal.aborted) return;
      lookUp++;
      // Refresh only the reservation data. A page reload would close the sheet.
      setLoaded({
        client,
        personId,
        source: {
          ...source,
          async refreshReview() {
            put(await read());
          },
          async refreshFills() {
            const mine = ++lookUp;
            const fills = await source.fills?.reread();
            if (!fills || abort.signal.aborted || mine !== lookUp) return;
            setLoaded(
              (previous) =>
                previous && {
                  ...previous,
                  source: { ...previous.source, fills },
                },
            );
          },
        },
      });
    };
    setLoaded((previous) =>
      matches(previous) && previous
        ? { ...previous, source: { ...previous.source, refreshing: true } }
        : previous,
    );
    void read().then(put, () => {
      if (abort.signal.aborted) return;
      setLoaded((previous) => {
        const priorKit = matches(previous) ? previous?.source.kit : undefined;
        return {
          client,
          personId,
          source: {
            ...pendingReservations(siteId, orderId, refresh),
            ...(priorKit && {
              kit: { api: priorKit.api, result: { error: "failed" } },
            }),
            failed: true,
          },
        };
      });
    });
    return () => abort.abort();
  }, [client, orderId, siteId, personId, online, mayFill, epoch, syncRevision]);
  if (!client || !orderId) return undefined;
  const active =
    loaded?.client === client &&
    loaded.personId === personId &&
    loaded.source.siteId === siteId &&
    loaded.source.orderId === orderId
      ? loaded.source
      : undefined;
  const source =
    online ||
    (active && !active.failed && active.kit && "kit" in active.kit.result)
      ? active
      : (client.cached?.(siteId, orderId, personId) ?? active);
  if (!source) return pendingReservations(siteId, orderId, reload);
  return {
    ...source,
    viewerId: personId,

    acceptKit: (kit) => {
      setLoaded((previous) => {
        const service = previous?.source.kit;
        if (
          !previous ||
          !service ||
          previous.client !== client ||
          previous.personId !== personId ||
          previous.source.siteId !== siteId ||
          previous.source.orderId !== orderId
        )
          return previous;
        return {
          ...previous,
          source: {
            ...previous.source,
            lines: kit.reservations,
            kit: { api: service.api, result: { kit } },
          },
        };
      });
    },
    accessibleOrders: orders,
    refresh: () => {
      setLoaded(
        (previous) =>
          previous && {
            ...previous,
            source: { ...previous.source, refreshing: true },
          },
      );
      reload();
      changed?.();
    },
  };
}

const styles = StyleSheet.create({
  sheetHead: { paddingHorizontal: screenMargin },
});
