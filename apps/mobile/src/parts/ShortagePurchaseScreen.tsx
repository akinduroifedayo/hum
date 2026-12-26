import {
  mayHere,
  type PartSummary,
  type Session,
  type ShortagePurchase,
  shortagePurchaseWords,
  purchaseCopy as w,
} from "@hum/session";
import { useState } from "react";
import { ActionButton } from "../shell/action-button";
import { useLeaveForm } from "../sites/leave-form.ts";
import type { PartsApi } from "./api.ts";
import { PartRecordView } from "./PartRecordView.tsx";
import { PurchaseDraftScreen } from "./PurchaseDraftScreen.tsx";
import { PurchaseOrderNotice } from "./PurchaseOrderNotice.tsx";
import { PurchaseWindow } from "./PurchasePage.tsx";
import type { PhonePurchases } from "./purchase-order-api.ts";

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
  const [placement, place] = useState<{
    part: PartSummary;
    refresh: () => void;
  } | null>(null);
  const [matching, openMatching] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const leaveForm = useLeaveForm(changed, null);
  const leave = () => leaveForm(close);
  const mayPlace = mayHere(session, "editParts");
  return (
    <PurchaseWindow whole onBack={leave}>
      <PurchaseDraftScreen
        api={api}
        parts={parts}
        jobs={[]}
        leave={{ to: null, onPress: leave }}
        site={{ id: siteId, name: siteName, timeZone }}
        record={null}
        shortage={shortage}
        offline={!online}
        onSave={() => {
          saved(w.saved);
          close();
        }}
        onChanged={setChanged}
        onOpenRequest={openMatching}
        {...(mayPlace && {
          renderAddBin: (part: PartSummary, refresh: () => void) => (
            <ActionButton
              size="list"
              label={shortagePurchaseWords.addBin()}
              tone="secondary"
              disabled={!online}
              onPress={() => place({ part, refresh })}
            />
          ),
        })}
      />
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
    </PurchaseWindow>
  );
}
