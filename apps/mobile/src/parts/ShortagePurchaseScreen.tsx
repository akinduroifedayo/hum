import {
  mayHere,
  type PartSummary,
  type Session,
  type ShortagePurchase,
  shortagePurchaseWords,
  purchaseCopy as w,
} from "@hum/session";
import { useState } from "react";
import { Modal, ScrollView, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { screenMargin } from "../shell/layout.ts";
import { useShell } from "../shell/ui";
import { SheetHeader } from "../sites/ui";
import type { PartsApi } from "./api.ts";
import { PartRecordView } from "./PartRecordView.tsx";
import { PurchaseDraftScreen } from "./PurchaseDraftScreen.tsx";
import { PurchaseOrderNotice } from "./PurchaseOrderNotice.tsx";
import type { PhonePurchases } from "./purchase-order-api.ts";
import { VendorButton as Button } from "./vendor-controls.tsx";

export function ShortagePurchaseScreen({
  session,
  siteId,
  siteName,
  timeZone,
  parts,
  api,
  shortage,
  online,
  close,
  signedOut,
  saved,
}: {
  session: Session;
  siteId: string;
  siteName: string;
  timeZone: string;
  parts: PartsApi;
  api: PhonePurchases;
  shortage: ShortagePurchase;
  online: boolean;
  close: () => void;
  signedOut: () => void;
  saved: (message: string) => void;
}) {
  const { colors, reduceMotion, platform } = useShell();
  const [placement, place] = useState<{
    part: PartSummary;
    refresh: () => void;
  } | null>(null);
  const [matching, openMatching] = useState<string | null>(null);
  const mayPlace = mayHere(session, "editParts");
  return (
    <Modal
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle="fullScreen"
      onRequestClose={close}
    >
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.canvas }}>
        <SheetHeader
          title={w.newRequest}
          cancel={w.cancel}
          onClose={close}
          fullScreen
          style={styles.sheetHead}
        />
        <ScrollView
          automaticallyAdjustKeyboardInsets={platform === "ios"}
          keyboardDismissMode={platform === "ios" ? "interactive" : "on-drag"}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.body}
        >
          <PurchaseDraftScreen
            api={api}
            parts={parts}
            jobs={[]}
            site={{ id: siteId, timeZone }}
            record={null}
            shortage={shortage}
            offline={!online}
            onSave={() => {
              saved(w.saved);
              close();
            }}
            onCancel={close}
            onOpenRequest={openMatching}
            {...(mayPlace && {
              renderAddBin: (part: PartSummary, refresh: () => void) => (
                <Button
                  disabled={!online}
                  onPress={() => place({ part, refresh })}
                >
                  {shortagePurchaseWords.addBin()}
                </Button>
              ),
            })}
          />
        </ScrollView>
      </SafeAreaView>
      {placement && mayPlace && (
        <PartRecordView
          siteId={siteId}
          siteName={siteName}
          session={session}
          api={parts}
          online={online}
          part={placement.part}
          auditAccess={null}
          placementOnly
          onBack={() => place(null)}
          onPartUpdated={placement.refresh}
          onSignedOut={signedOut}
        />
      )}
      {matching && (
        <PurchaseOrderNotice
          api={api}
          target={{ kind: "request", id: matching }}
          siteId={siteId}
          siteName={siteName}
          timeZone={timeZone}
          prepare={undefined}
          jobs={[]}
          canReceive={false}
          renderReceiptFab={() => null}
          online={online}
          onClose={() => openMatching(null)}
        />
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheetHead: { paddingHorizontal: screenMargin },
  body: { paddingHorizontal: screenMargin, paddingBottom: screenMargin },
});
