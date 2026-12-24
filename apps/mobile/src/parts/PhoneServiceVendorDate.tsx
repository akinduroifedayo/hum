import { t } from "@hum/i18n/mobile";
import {
  dayIn,
  dayWithYear,
  type PurchaseServiceDate,
  purchaseCopy,
  siteToday,
  directPurchaseCopy as words,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Section } from "../asset-types/ui";
import { DateField } from "../auth/DateField";
import { Note } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { PanelRow } from "../work-orders/blocks";
import { PurchaseFact, PurchaseWords } from "./PurchaseParts.tsx";
import type { PhonePurchases } from "./purchase-order-api.ts";

/** When the vendor comes for a service, and who changed the day. */
export function PhoneServiceVendorDate({
  api,
  path,
  saved,
  dispatched,
  editable,
  zone,
  onUnknown,
  refresh,
}: {
  api: PhonePurchases;
  path: string;
  saved: PurchaseServiceDate | null;
  dispatched: boolean;
  editable: boolean;
  zone: string;
  /** Hum didn't answer: the page says so and reads the order again. */
  onUnknown: () => void;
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
    if (answer.kind === "refused") setFailed(true);
    else {
      setEditing(false);
      if (answer.kind === "ok") refresh();
      else onUnknown();
    }
  }

  const problem = failed ? t("mobile.purchases.dateFailed") : undefined;
  return (
    <View style={styles.block}>
      <Section flush title={words.vendorDate}>
        <PanelRow>
          <PurchaseWords>
            {dispatched ? purchaseCopy.dispatched : words.waitingDispatch}
          </PurchaseWords>
        </PanelRow>
        {saved?.vendor_date ? (
          <PurchaseFact
            label={words.vendorDate}
            value={dayWithYear(saved.vendor_date)}
          />
        ) : (
          <PanelRow>
            <PurchaseWords>
              {words.waitingDate}
              {saved
                ? ` · ${words.dateRemoved} · ${dayIn(zone, new Date(saved.updated_at))}`
                : null}
            </PurchaseWords>
          </PanelRow>
        )}
      </Section>
      {editable && !editing ? (
        <ActionButton
          size="list"
          tone="secondary"
          label={saved?.vendor_date ? purchaseCopy.edit : words.addDate}
          disabled={busy}
          onPress={() => setEditing(true)}
        />
      ) : null}
      {editable && saved?.vendor_date ? (
        <ActionButton
          size="list"
          tone="secondary"
          label={words.removeDate}
          disabled={busy}
          onPress={() => void record(null)}
        />
      ) : null}
      {editable && editing ? (
        <>
          <DateField
            label={words.vendorDate}
            value={draft}
            empty={purchaseCopy.unknown}
            error={problem}
            today={siteToday(new Date(), zone)}
            disabled={busy}
            onChange={setDraft}
            onClear={() => setDraft("")}
          />
          <ActionButton
            size="list"
            tone="secondary"
            label={words.saveDate}
            disabled={!draft}
            busy={busy}
            onPress={() => void record(draft)}
          />
        </>
      ) : problem ? (
        <Note tone="redline" icon="alert" body={problem} />
      ) : null}
      {saved?.activity?.length ? (
        <Section flush title={purchaseCopy.activity}>
          {saved.activity.map((entry) => (
            <PanelRow key={entry.version}>
              <PurchaseWords>
                {[
                  dayIn(zone, new Date(entry.at)),
                  ...(entry.vendor_date
                    ? [words.vendorDate, dayWithYear(entry.vendor_date)]
                    : [words.dateRemoved]),
                ].join(" · ")}
              </PurchaseWords>
            </PanelRow>
          ))}
        </Section>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.md },
});
