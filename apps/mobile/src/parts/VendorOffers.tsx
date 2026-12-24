import {
  createPartVendorState,
  currentSite,
  mayHere,
  type Session,
  spokenText,
  vendorErrorCopy,
  vendorOfferCopy,
  vendorCopy as words,
} from "@hum/session";
import { phoneSizes, spacing } from "@hum/tokens";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { SecondaryAction, SectionTitle } from "../asset-types/ui";
import { Note, TextButton } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { HumText, Press, useShell } from "../shell/ui";
import { Notice, Panel, PanelRow } from "../work-orders/blocks";
import type { PartsApi } from "./api.ts";
import { Fact, Quiet } from "./facts";
import { VendorEditor } from "./VendorEditor.tsx";

export function VendorOffers({
  siteId,
  partId,
  unit,
  session,
  api,
  online,
  onSignedOut,
}: {
  siteId: string;
  partId: string;
  unit: string;
  session: Session;
  api: PartsApi;
  online: boolean;
  onSignedOut: () => void;
}) {
  const { colors, platform, type } = useShell();
  const owner = useMemo(
    () => createPartVendorState(api.partVendors(siteId, partId)),
    [api, siteId, partId],
  );
  const state = useSyncExternalStore(owner.subscribe, owner.snapshot);
  const mayEdit = !state.refused && mayHere(session, "editVendors");
  const mayEditShared = !state.refused && mayHere(session, "editSharedVendors");
  const disabled = !online || state.busy;
  const selected = state.offers?.find(({ id }) => id === state.selectedId);

  useEffect(() => {
    if (!online) return;
    const observer = owner.observe(
      () => AppState.currentState !== "background",
    );
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") observer.wake();
    });
    return () => {
      subscription.remove();
      observer.stop();
    };
  }, [online, owner]);

  useEffect(() => {
    if (state.read === "signed_out") onSignedOut();
  }, [state.read, onSignedOut]);

  return (
    <View style={styles.vendors}>
      <View style={styles.head}>
        <SectionTitle title={words.heading} />
        {mayEdit && state.offers ? (
          <TextButton
            align="row"
            icon="plus"
            label={words.choose}
            disabled={disabled}
            onPress={() => void owner.chooseVendor()}
          />
        ) : null}
      </View>
      {!online && state.read !== "denied" && state.read !== "signed_out" ? (
        <Quiet live>
          {state.offers ? words.cached : words.offlineUnavailable}
        </Quiet>
      ) : null}
      {state.read === "denied" || state.read === "signed_out" ? (
        <Quiet live>{words.accessLost}</Quiet>
      ) : null}
      {online && state.read === "loading" ? (
        <View style={state.offers ? undefined : styles.loading}>
          <Quiet live>{words.loading}</Quiet>
        </View>
      ) : null}
      {online && state.read === "failed" ? (
        <Notice
          icon="alert"
          color={colors.textPrimary}
          iconColor={colors.textSecondary}
          title={words.readFailed}
          action={<SecondaryAction label={words.retry} onPress={owner.load} />}
        />
      ) : null}
      {state.offers?.length === 0 ? <Quiet live>{words.empty}</Quiet> : null}
      {state.offers?.map((offer) => {
        const copy = vendorOfferCopy(offer, unit);
        const inspected = selected?.id === offer.id;
        const about = offer.is_preferred
          ? `${copy.scope} · ${words.preferred}`
          : copy.scope;
        return (
          <Panel
            key={offer.id}
            style={inspected && { borderColor: colors.focus }}
          >
            <Press
              label={spokenText(`${offer.vendor_name}, ${about}`)}
              state={{ selected: inspected }}
              onPress={() => owner.inspect(offer.id)}
              style={[
                styles.pick,
                { minHeight: phoneSizes.fact.tappable[platform] },
              ]}
              pressedStyle={{ backgroundColor: colors.surfaceElevated }}
            >
              <HumText
                type="body-large"
                text={type.rowTitle}
                color={colors.textPrimary}
              >
                {offer.vendor_name}
              </HumText>
              <Quiet>{about}</Quiet>
            </Press>
            <Fact label={words.perUnit(unit)} value={copy.unit} />
            <Fact label={words.lastPrice} value={copy.pack} />
            {offer.last_price === null ? (
              <PanelRow>
                <Quiet>{copy.contents}</Quiet>
              </PanelRow>
            ) : null}
            <Fact label={words.lead} value={copy.lead} />
            <Fact label={words.expected} value={copy.date} />
            {inspected ? (
              <PanelRow>
                <Quiet live>
                  {offer.whole_pack_only
                    ? words.wholePack
                    : words.individualUnits}
                </Quiet>
              </PanelRow>
            ) : null}
            {inspected && offer.vendor_part_number ? (
              <Fact
                label={words.vendorNumber}
                value={offer.vendor_part_number}
              />
            ) : null}
          </Panel>
        );
      })}
      {selected ? (
        <View style={styles.actions}>
          {mayEdit ? (
            <>
              <ActionButton
                tone="secondary"
                size="list"
                label={words.prefer}
                disabled={disabled || selected.is_preferred}
                onPress={() => void owner.prefer(selected.id)}
              />
              <ActionButton
                tone="secondary"
                size="list"
                label={words.editTerms}
                disabled={disabled}
                onPress={() => owner.editTerms(selected)}
              />
            </>
          ) : null}
          {(selected.vendor_scope === "shared" ? mayEditShared : mayEdit) ? (
            <ActionButton
              tone="secondary"
              size="list"
              label={words.editVendor}
              disabled={disabled}
              onPress={() => void owner.editVendor(selected.vendor_id)}
            />
          ) : null}
        </View>
      ) : null}
      {state.busy && !state.editor ? <Quiet live>{words.saving}</Quiet> : null}
      {state.error && !state.editor ? (
        <Note tone="redline" icon="alert" body={vendorErrorCopy(state.error)} />
      ) : null}
      {state.editor && (mayEdit || mayEditShared) ? (
        <VendorEditor
          owner={owner}
          state={state}
          unit={unit}
          currency={currentSite(session).currency}
          online={online}
          mayEdit={mayEdit}
          mayEditShared={mayEditShared}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  vendors: { gap: spacing.sm },
  head: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: spacing.md,
  },
  loading: { minHeight: 96 },
  pick: {
    justifyContent: "center",
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
