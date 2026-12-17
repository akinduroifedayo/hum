import {
  createPartVendorState,
  currentSite,
  mayHere,
  type Session,
  vendorErrorCopy,
  vendorOfferCopy,
  vendorCopy as words,
} from "@hum/session";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { AppState, Pressable, View } from "react-native";
import { HumText, useShell } from "../shell/ui";
import type { PartsApi } from "./api.ts";
import { VendorEditor } from "./VendorEditor.tsx";
import {
  VendorButton,
  VendorNote,
  VendorValue,
  vendorStyles,
} from "./vendor-controls.tsx";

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
  const { colors } = useShell();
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
    <View style={vendorStyles.body}>
      <View style={vendorStyles.actions}>
        <HumText
          accessibilityRole="header"
          type="meta"
          color={colors.textSecondary}
        >
          {words.heading}
        </HumText>
        {mayEdit && state.offers ? (
          <VendorButton
            disabled={disabled}
            onPress={() => void owner.chooseVendor()}
          >
            {words.choose}
          </VendorButton>
        ) : null}
      </View>
      {!online && state.read !== "denied" && state.read !== "signed_out" ? (
        <VendorNote>
          {state.offers ? words.cached : words.offlineUnavailable}
        </VendorNote>
      ) : null}
      {state.read === "denied" || state.read === "signed_out" ? (
        <VendorNote>{words.accessLost}</VendorNote>
      ) : null}
      {online && state.read === "loading" ? (
        <View style={state.offers ? undefined : vendorStyles.loading}>
          <VendorNote>{words.loading}</VendorNote>
        </View>
      ) : null}
      {online && state.read === "failed" ? (
        <View style={vendorStyles.actions}>
          <VendorNote>{words.readFailed}</VendorNote>
          <VendorButton onPress={owner.load}>{words.retry}</VendorButton>
        </View>
      ) : null}
      {state.offers?.length === 0 ? (
        <VendorNote>{words.empty}</VendorNote>
      ) : null}
      {state.offers?.map((offer) => {
        const copy = vendorOfferCopy(offer, unit);
        const inspected = selected?.id === offer.id;
        return (
          <View
            key={offer.id}
            style={[
              vendorStyles.card,
              { borderColor: inspected ? colors.brandViolet : colors.hairline },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: inspected }}
              onPress={() => owner.inspect(offer.id)}
              style={vendorStyles.pick}
            >
              <HumText type="row-title" color={colors.textPrimary}>
                {offer.vendor_name}
              </HumText>
              <HumText type="meta" color={colors.textSecondary}>
                {copy.scope}
                {offer.is_preferred ? <> · {words.preferred}</> : null}
              </HumText>
            </Pressable>
            <VendorValue label={words.perUnit(unit)} value={copy.unit} />
            <VendorValue label={words.lastPrice} value={copy.pack} />
            {offer.last_price === null ? (
              <VendorNote>{copy.contents}</VendorNote>
            ) : null}
            <VendorValue label={words.lead} value={copy.lead} />
            <VendorValue label={words.expected} value={copy.date} />
            {inspected ? (
              <View style={vendorStyles.body}>
                <VendorNote>
                  {offer.whole_pack_only
                    ? words.wholePack
                    : words.individualUnits}
                </VendorNote>
                {offer.vendor_part_number ? (
                  <VendorValue
                    label={words.vendorNumber}
                    value={offer.vendor_part_number}
                  />
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}
      {selected ? (
        <View style={vendorStyles.actions}>
          {mayEdit ? (
            <>
              <VendorButton
                disabled={disabled || selected.is_preferred}
                onPress={() => void owner.prefer(selected.id)}
              >
                {words.prefer}
              </VendorButton>
              <VendorButton
                disabled={disabled}
                onPress={() => owner.editTerms(selected)}
              >
                {words.editTerms}
              </VendorButton>
            </>
          ) : null}
          {(selected.vendor_scope === "shared" ? mayEditShared : mayEdit) ? (
            <VendorButton
              disabled={disabled}
              onPress={() => void owner.editVendor(selected.vendor_id)}
            >
              {words.editVendor}
            </VendorButton>
          ) : null}
        </View>
      ) : null}
      {state.busy && !state.editor ? (
        <VendorNote>{words.saving}</VendorNote>
      ) : null}
      {state.error && !state.editor ? (
        <VendorNote error>{vendorErrorCopy(state.error)}</VendorNote>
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
