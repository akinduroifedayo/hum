import { t } from "@hum/i18n/mobile";
import { mayHere } from "@hum/session";
import { spacing } from "@hum/tokens";
import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
} from "react";
import { View, type ViewInstance } from "react-native";
import { OptionSheet } from "../asset-types/ui";
import { useDocumentsAccess } from "../documents/DocumentsEntry";
import { Icon, type IconName } from "../shell/icons";
import { useShell } from "../shell/ui";
import { type AssetStop, assetStops } from "./record-page.ts";

export type AssetSections = Map<AssetStop, ViewInstance>;
export const Sections = createContext<AssetSections | null>(null);

export function AssetSection({
  part,
  children,
}: {
  part: AssetStop;
  children: ReactNode;
}) {
  const sections = useContext(Sections);
  const ref = useRef<ViewInstance>(null);
  useLayoutEffect(
    () => () => {
      sections?.delete(part);
    },
    [part, sections],
  );
  if (!children || !sections) return children;
  return (
    <View
      ref={ref}
      collapsable={false}
      style={{ gap: spacing.md }}
      onLayout={({ nativeEvent }) => {
        if (nativeEvent.layout.height > 0 && ref.current)
          sections.set(part, ref.current);
        else sections.delete(part);
      }}
    >
      {children}
    </View>
  );
}

export function AssetSectionSheet({
  sections,
  onPick,
  onClose,
}: {
  sections: AssetSections;
  onPick: (row: ViewInstance | null) => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const access = useDocumentsAccess();
  const labels: Record<"top" | AssetStop, [string, IconName]> = {
    top: [t("mobile.assetSections.top"), "cube"],
    work: [t("mobile.work-orders.copy.workOrderCopy.workOrders"), "checklist"],
    pms: [t("mobile.pms.copy.title"), "clock"],
    specification: [
      access && mayHere(access.session, "readSiteRecords")
        ? t("mobile.assetSections.documents")
        : t("mobile.assets.copy.lifecycleCopy.details"),
      "document-file",
    ],
    spares: [t("mobile.parts.fitCopy.heading"), "layers"],
    meters: [t("mobile.meters.meters"), "reading"],
    downtime: [t("mobile.assetSections.downtime"), "pause-circle"],
    flags: [t("mobile.flags.copy.flagCopy.assetFlags"), "flag"],
    labels: [t("mobile.parts.copy.stockCopy.qrLabel"), "scan"],
  };
  const stops = ["top", ...assetStops(sections)] as const;
  return (
    <OptionSheet
      title={t("mobile.assetSections.go")}
      options={stops.map((id) => {
        const [label, icon] = labels[id];
        return {
          id,
          label,
          leading: <Icon name={icon} size={20} color={colors.textSecondary} />,
        };
      })}
      onPick={(id) => {
        onClose();
        const target = stops.find((stop) => stop === id);
        if (target === "top") onPick(null);
        else if (target) {
          const row = sections.get(target);
          if (row) onPick(row);
        }
      }}
      onClose={onClose}
    />
  );
}
