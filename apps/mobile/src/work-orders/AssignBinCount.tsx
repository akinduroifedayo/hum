import { t } from "@hum/i18n/mobile";
import type { BinCountAssignmentOptions } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { PartsApi } from "../parts/api.ts";
import { VendorButton, VendorNote } from "../parts/vendor-controls";
import { DetentSheet, SheetScrollView } from "../shell/DetentSheet";
import { HumText, useShell } from "../shell/ui";

const title = t("mobile.work-orders.guestBinCount.title");
const copy = {
  assign: t("mobile.work-orders.assignBinCount.open"),
  confirm: t("mobile.work-orders.assignBinCount.confirm"),
  revoke: t("mobile.work-orders.assignBinCount.revoke"),
  noGuest: t("mobile.work-orders.assignBinCount.noGuest"),
  noBin: t("mobile.work-orders.assignBinCount.noBin"),
  pickGuest: t("mobile.work-orders.assignBinCount.pickGuest"),
  pickBin: t("mobile.work-orders.assignBinCount.pickBin"),
  failed: t("mobile.work-orders.assignBinCount.failed"),
};
type Bin = BinCountAssignmentOptions["bins"][number];
const binLabel = (bin: Bin) =>
  `${bin.part_name} · ${bin.storeroom_name} · ${bin.bin_name}`;

export function AssignBinCount({
  order,
  label,
  api,
  online,
}: {
  order: string;
  label: string;
  api: PartsApi;
  online: boolean;
}) {
  const { colors } = useShell();
  const [options, setOptions] = useState<BinCountAssignmentOptions>();
  const [open, setOpen] = useState(false);
  const [guestId, setGuest] = useState("");
  const [binId, setBin] = useState("");
  const [problem, setProblem] = useState(false);
  const [saving, setSaving] = useState(false);
  const [revision, refresh] = useState(0);
  const inFlight = useRef(false);
  useEffect(() => {
    if (!online) return;
    const abort = new AbortController();
    setProblem(false);
    void api.binCountAssignmentOptions?.(order, abort.signal).then((answer) => {
      if (abort.signal.aborted) return;
      if (answer.kind === "ok") setOptions(answer.value);
      else setProblem(true);
    });
    return () => abort.abort();
  }, [api, online, order, revision]);
  const assignment = options?.assignment;
  const guest = options?.guests.find((choice) => choice.id === guestId);
  const bin = options?.bins.find((choice) => choice.id === binId);
  const submit = async () => {
    if (inFlight.current || !online) return;
    const command = assignment
      ? { kind: "revoke" as const, assignment_id: assignment.id }
      : guest && bin
        ? { kind: "assign" as const, guest_id: guest.id, bin_id: bin.id }
        : null;
    if (!command) return;
    inFlight.current = true;
    setSaving(true);
    setProblem(false);
    try {
      const answer = await api.changeBinCountAssignment?.(order, command);
      if (answer?.kind === "ok") {
        setOpen(false);
        refresh((n) => n + 1);
      } else setProblem(true);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };
  return (
    <View style={styles.group}>
      <HumText type="title-section" color={colors.textPrimary}>
        {title}
      </HumText>
      {assignment ? (
        <VendorNote>
          {assignment.guest_name} · {binLabel(assignment)}
        </VendorNote>
      ) : null}
      <VendorButton
        disabled={!online || (!options && !problem)}
        onPress={() => {
          if (problem) refresh((n) => n + 1);
          else {
            setGuest("");
            setBin("");
            setOpen(true);
          }
        }}
      >
        {problem && !open
          ? copy.failed
          : assignment
            ? copy.revoke
            : copy.assign}
      </VendorButton>
      {open && options ? (
        <DetentSheet
          background={colors.surface}
          mayClose={() => !inFlight.current}
          onClose={() => {
            setOpen(false);
            setProblem(false);
          }}
        >
          <SheetScrollView contentContainerStyle={styles.group}>
            <HumText type="title-section" color={colors.textPrimary}>
              {assignment ? copy.revoke : copy.assign}
            </HumText>
            <VendorNote>{label}</VendorNote>
            {assignment ? (
              <VendorNote>
                {assignment.guest_name} · {binLabel(assignment)}
              </VendorNote>
            ) : (
              <>
                <HumText type="row-title" color={colors.textPrimary}>
                  {copy.pickGuest}
                </HumText>
                {options.guests.length === 0 ? (
                  <VendorNote>{copy.noGuest}</VendorNote>
                ) : (
                  options.guests.map((row) => (
                    <VendorButton
                      key={row.id}
                      disabled={saving || guestId === row.id}
                      onPress={() => setGuest(row.id)}
                    >
                      {row.name}
                    </VendorButton>
                  ))
                )}
                <HumText type="row-title" color={colors.textPrimary}>
                  {copy.pickBin}
                </HumText>
                {options.bins.length === 0 ? (
                  <VendorNote>{copy.noBin}</VendorNote>
                ) : (
                  options.bins.map((row) => (
                    <VendorButton
                      key={row.id}
                      disabled={saving || binId === row.id}
                      onPress={() => setBin(row.id)}
                    >
                      {binLabel(row)}
                    </VendorButton>
                  ))
                )}
                {guest && bin ? (
                  <VendorNote>
                    {guest.name} · {binLabel(bin)}
                  </VendorNote>
                ) : null}
              </>
            )}
            {problem ? <VendorNote error>{copy.failed}</VendorNote> : null}
            <VendorButton
              disabled={!online || saving || (!assignment && (!guest || !bin))}
              onPress={() => void submit()}
            >
              {assignment ? copy.revoke : copy.confirm}
            </VendorButton>
          </SheetScrollView>
        </DetentSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm, padding: spacing.md },
});
