import {
  dayIn,
  type PurchaseServiceDate,
  purchaseCopy,
  siteToday,
  directPurchaseCopy as words,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { DateField } from "../auth/DateField";
import type { PhonePurchases } from "./purchase-order-api.ts";
import {
  VendorButton as Button,
  VendorNote as Note,
  vendorStyles,
} from "./vendor-controls.tsx";

export function PhoneServiceVendorDate({
  api,
  path,
  saved,
  dispatched,
  editable,
  zone,
  refresh,
}: {
  api: PhonePurchases;
  path: string;
  saved: PurchaseServiceDate | null;
  dispatched: boolean;
  editable: boolean;
  zone: string;
  refresh: () => void;
}) {
  const [draft, setDraft] = useState(saved?.vendor_date ?? "");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function record(date: string | null) {
    if (!editable || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setFailed(false);
    const answer = await api.saveServiceDate(
      path,
      { vendor_date: date, version: saved?.version ?? 0 },
      controller.signal,
    );
    if (controller.signal.aborted) return;
    pending.current = null;
    setBusy(false);
    if (answer.kind !== "ok") setFailed(true);
    else {
      setEditing(false);
      refresh();
    }
  }

  return (
    <View style={vendorStyles.body}>
      <Note>
        {dispatched ? purchaseCopy.dispatched : words.waitingDispatch}
      </Note>
      {saved?.vendor_date ? (
        <Note>
          {words.vendorDate} · {saved.vendor_date}
        </Note>
      ) : (
        <Note>
          {words.waitingDate}
          {saved &&
            ` · ${words.dateRemoved} · ${dayIn(zone, new Date(saved.updated_at))}`}
        </Note>
      )}
      {editable && (
        <>
          {!editing && (
            <Button disabled={busy} onPress={() => setEditing(true)}>
              {saved?.vendor_date ? purchaseCopy.edit : words.addDate}
            </Button>
          )}
          {saved?.vendor_date && (
            <Button disabled={busy} onPress={() => void record(null)}>
              {words.removeDate}
            </Button>
          )}
          {editing && (
            <>
              <DateField
                label={words.vendorDate}
                value={draft}
                empty={purchaseCopy.unknown}
                today={siteToday(new Date(), zone)}
                disabled={busy}
                onChange={setDraft}
                onClear={() => setDraft("")}
              />
              <Button
                disabled={busy || !draft}
                onPress={() => void record(draft)}
              >
                {words.saveDate}
              </Button>
            </>
          )}
        </>
      )}
      {saved?.activity?.length ? (
        <>
          <Note>{purchaseCopy.activity}</Note>
          {saved.activity.map((entry) => (
            <Note key={entry.version}>
              {dayIn(zone, new Date(entry.at))} ·{" "}
              {entry.vendor_date
                ? `${words.vendorDate} · ${entry.vendor_date}`
                : words.dateRemoved}
            </Note>
          ))}
        </>
      ) : null}
      {failed && <Note error>{purchaseCopy.conflict}</Note>}
    </View>
  );
}
