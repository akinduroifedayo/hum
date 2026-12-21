import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import { useMemo } from "react";
import type { LayoutChangeEvent, ViewInstance } from "react-native";
import { OptionSheet } from "../asset-types/ui";
import { Icon, type IconName } from "../shell/icons";
import { useShell } from "../shell/ui";
import { checklistCopy, workOrderCopy as words } from "./copy";

const labels = {
  top: [t("mobile.assetSections.top"), "contents"],
  checklist: [checklistCopy.title, "checklist"],
  documents: [
    t("mobile.documents.work-order-documents.workOrderDocumentsCopy.entry"),
    "document-file",
  ],
  time: [t("mobile.work-orders.HoldSection.PhoneTimeStrip"), "timer"],
  readiness: [words.readiness, "shield-check"],
  parts: [sessionText("session.reservations.title"), "layers"],
  cost: [t("mobile.cost.CostReadout.title"), "receipt"],
  history: [words.history, "history"],
  followUps: [words.followUps, "link"],
  plan: [words.plan, "calendar"],
  photos: [words.photosAndRecordings, "camera"],
} satisfies Record<string, [string, IconName]>;
export type WorkStop = keyof typeof labels;
type WorkIndex = Map<WorkStop, { y: number; node: ViewInstance }>;
export type WorkTarget = {
  ref: (node: ViewInstance | null) => void;
  onLayout: (event: LayoutChangeEvent) => void;
  collapsable: false;
};

export function useWorkIndex() {
  return useMemo(() => {
    const index: WorkIndex = new Map();
    function mark(name: WorkStop): WorkTarget {
      let node: ViewInstance | null = null;
      return {
        collapsable: false,
        ref(view) {
          node = view;
          if (!node) index.delete(name);
        },
        onLayout({ nativeEvent: { layout } }) {
          if (node && layout.height > 0) index.set(name, { y: layout.y, node });
          else index.delete(name);
        },
      };
    }
    return {
      index,
      top: mark("top"),
      checklist: mark("checklist"),
      documents: mark("documents"),
      time: mark("time"),
      readiness: mark("readiness"),
      parts: mark("parts"),
      cost: mark("cost"),
      history: mark("history"),
      followUps: mark("followUps"),
      plan: mark("plan"),
      photos: mark("photos"),
    };
  }, []);
}

export function WorkIndexSheet({
  index,
  onJump,
  onClose,
}: {
  index: WorkIndex;
  onJump: (id: WorkStop) => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const items = [...index].sort((a, b) => a[1].y - b[1].y);
  return (
    <OptionSheet
      title={t("mobile.assetSections.go")}
      options={items.map(([id]) => {
        const [label, icon] = labels[id];
        return {
          id,
          label,
          leading: <Icon name={icon} size={20} color={colors.textSecondary} />,
        };
      })}
      onPick={(id) => {
        onClose();
        const target = items.find(([name]) => name === id);
        if (target) onJump(target[0]);
      }}
      onClose={onClose}
    />
  );
}
