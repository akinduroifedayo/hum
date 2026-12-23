import { t } from "@hum/i18n/session";
import {
  pendingReservations,
  type ReservationClient,
  ReservationEditor,
  type ReservationHost,
  type ReservationSource,
  reservationAccess,
  reservationResultLink,
  reservationRows,
  type ShortagePurchase,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useReducer, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { useTopInset } from "../shell/frame";
import { screenMargin } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, useShell } from "../shell/ui";
import { SheetHeader } from "../sites/ui";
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
  },
) {
  const [purchase, setPurchase] = useState<ShortagePurchase | null>(null);
  const openPurchase = (part: { partId: string; units: number }) =>
    setPurchase({
      ...part,
      workOrderId: host.order.id,
      job: host.order.code ?? host.order.title,
    });
  const { colors } = useShell();
  const [draft, setEditor] = useState<ReservationEditor | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const access = reservationAccess(host);
  if (!access) return null;
  if (purchase && !host.may("preparePurchases")) setPurchase(null);
  const recovered = draft?.recover(host);
  const editor = recovered ?? draft;
  if (recovered) setEditor(recovered);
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
  const rows = reservationRows(access);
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
            onMove={(id) => setEditor(new ReservationEditor(host, id))}
            onPurchase={host.renderPurchase ? openPurchase : undefined}
          />
        ))}
      {host.source.kit && <PartKit host={host} pickList={host.pickList} />}
      {access.reserve && (
        <TextButton
          align="start"
          label={t("session.reservations.reserve")}
          onPress={() => setEditor(new ReservationEditor(host, null))}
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
      {editor &&
        editor.host.source.revision === host.source.revision &&
        (editor.sourceId ? access.move : access.reserve) && (
          <ReservationSheet
            editor={editor}
            close={() => setEditor(null)}
            saved={(id) => {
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
  close,
  saved,
}: {
  editor: ReservationEditor;
  close: () => void;
  saved: (id: string) => void;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const top = useTopInset();
  const [, render] = useReducer((n) => n + 1, 0);
  const view = editor.view;
  if (!view) return null;
  const locked = editor.busy || editor.uncertain;
  const setQuantity = (value: string) => {
    editor.quantity = value;
    render();
  };
  const invalid = t("session.reservations.invalid");
  // Said under the field, once something is typed.
  const wrong = !!view.unit && view.details.includes(invalid);
  const cancel = () => {
    if (!locked) close();
  };
  const submit = async () => {
    if (editor.stale) {
      const pending = editor.refreshReview();
      render();
      await pending;
      render();
      return;
    }
    const pending = editor.submit();
    render();
    const result = await pending;
    if (result)
      saved(
        result.kind === "reserve_part" ? "" : result.destination_work_order_id,
      );
    else render();
  };
  return (
    <Modal
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle={platform === "ios" ? "formSheet" : "fullScreen"}
      onRequestClose={cancel}
    >
      <KeyboardAvoidingView
        behavior="padding"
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
                    : editor.uncertain
                      ? t("session.reservations.check")
                      : view.action
                }
                loading={editor.busy}
                disabled={!view.command || editor.busy}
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
              {[].map((d, i) => (
                <HumText
                  color={colors.textPrimary}
                  type="body"
                  key={`${d}-${i}`}
                >
                  {d}
                </HumText>
              ))}
              {view.warning ? (
                <StepNote icon="warning" color={colors.amberText}>
                  {t("session.reservations.warning")}
                </StepNote>
              ) : null}

              {(editor.stale || editor.refreshed) && (
                <HumText
                  accessibilityLiveRegion="polite"
                  color={colors.textPrimary}
                  type="body"
                >
                  {t(
                    editor.stale
                      ? "session.reservations.retry"
                      : "session.reservations.refreshed",
                  )}
                </HumText>
              )}
              {editor.uncertain && (
                <HumText color={colors.textPrimary} type="body">
                  {t("session.reservations.uncertain")}
                </HumText>
              )}
            </ScrollView>
          )}
        </PinnedBarScope>
      </KeyboardAvoidingView>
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
    const put = (source: ReservationSource) => {
      if (abort.signal.aborted) return;
      // Refresh only the reservation data. A page reload would close the sheet.
      setLoaded({
        client,
        personId,
        source: {
          ...source,
          async refreshReview() {
            const next = await client(
              siteId,
              orderId,
              abort.signal,
              refresh,
              personId,
            );
            put(next);
          },
        },
      });
    };
    setLoaded((previous) =>
      matches(previous) && previous
        ? { ...previous, source: { ...previous.source, refreshing: true } }
        : previous,
    );
    void client(siteId, orderId, abort.signal, refresh, personId).then(
      put,
      () => {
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
      },
    );
    return () => abort.abort();
  }, [client, orderId, siteId, personId, online, epoch, syncRevision]);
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
