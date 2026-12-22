import {
  type Backlog,
  backlogCopy,
  backlogCountText,
  backlogOrderFacts,
  backlogRefreshedText,
} from "@hum/session";
import { type ReactNode, useEffect } from "react";
import { View } from "react-native";
import { InfoRow, Section, SkeletonRows } from "../asset-types/ui";
import { Note } from "../auth/ui";
import {
  LoadFailed,
  OfflineLines,
  RefreshFailed,
  useComplianceStore,
} from "../pm-compliance/PmComplianceScreens";
import { Layer, PushedPage, usePad } from "../pms/PmPages";
import { tabLabels } from "../shell/copy.ts";
import { QuietLine } from "../shell/parts";
import { useShell } from "../shell/ui";
import { codeOf } from "../work-orders/model.ts";
import type { BacklogStore } from "./store.ts";

interface BacklogView {
  store: BacklogStore;
  timeZone: string;
  online: boolean;
  covered: boolean;
  openable: ReadonlySet<string> | null;
  change?: ReactNode;
  onOpenOrder: (id: string) => void;
}

/** Backlog pushed over a Manager's Home. */
export function BacklogScreen({
  siteName,
  onClose,
  ...view
}: BacklogView & { siteName: string; onClose: () => void }) {
  const { store, online, covered } = view;
  useComplianceStore(store);
  const { platform } = useShell();
  const { saved, status } = store.read();
  return (
    <Layer covered={covered}>
      <PushedPage
        title={backlogCopy.title}
        detail={siteName}
        back={{ label: tabLabels.home, onPress: onClose }}
        hasField
      >
        <BacklogBody {...view} />
      </PushedPage>
      {platform === "android" && online && saved && status === "failed" ? (
        <RefreshFailed
          title={backlogCopy.loadFailed}
          body={backlogCopy.errorBody}
          onRetry={() => void store.load()}
        />
      ) : null}
    </Layer>
  );
}

/**
 * Backlog under its title, on the pushed page or the Reports tab. It loads
 * only while it shows. Android's host says a failed refresh in its Snackbar.
 */
export function BacklogBody({
  store,
  timeZone,
  online,
  covered,
  openable,
  change,
  onOpenOrder,
}: BacklogView) {
  useComplianceStore(store);
  const { platform } = useShell();
  const pad = usePad();
  useEffect(() => {
    if (online && !covered) void store.load();
  }, [store, online, covered]);
  const { saved, status } = store.read();
  const failed = online && status === "failed";
  const snackbar = platform === "android" && saved !== null;
  return (
    <>
      {!online && saved ? (
        <View style={pad}>
          <OfflineLines savedAt={saved.savedAt} timeZone={timeZone} />
        </View>
      ) : null}
      {failed && !snackbar ? (
        <View style={pad}>
          <LoadFailed
            title={backlogCopy.loadFailed}
            body={backlogCopy.errorBody}
            onRetry={() => void store.load()}
          />
        </View>
      ) : null}
      {status === "gone" ? (
        <View style={pad}>
          <Note
            tone="redline"
            icon="alert"
            title={backlogCopy.accessTitle}
            body={backlogCopy.accessBody}
          />
        </View>
      ) : saved ? (
        <Population
          backlog={saved.value}
          timeZone={timeZone}
          openable={openable}
          change={change}
          onOpenOrder={onOpenOrder}
        />
      ) : !online ? (
        <View style={pad}>
          <LoadFailed
            title={backlogCopy.loadFailed}
            body={backlogCopy.offlineNothing}
          />
        </View>
      ) : failed ? null : (
        <SkeletonRows rows={5} />
      )}
    </>
  );
}

function Population({
  backlog,
  timeZone,
  openable,
  change,
  onOpenOrder,
}: {
  backlog: Backlog;
  timeZone: string;
  openable: ReadonlySet<string> | null;
  change: ReactNode;
  onOpenOrder: (id: string) => void;
}) {
  const pad = usePad();
  return (
    <>
      <Section foot={backlog.definition}>
        <InfoRow
          plain
          label={backlogCountText(backlog)}
          detail={[
            backlogCopy.noTarget,
            backlogRefreshedText(backlog, timeZone),
          ].join(" · ")}
        />
      </Section>
      {change}
      {backlog.orders.length === 0 ? (
        <View style={pad}>
          <QuietLine text={backlogCopy.clear} spaceAbove={0} />
        </View>
      ) : (
        <Section title={backlogCopy.orders}>
          {backlog.orders.map((order) => {
            const opens = openable?.has(order.id) ?? false;
            return (
              <InfoRow
                key={order.id}
                plain={!opens}
                label={order.title}
                detail={[codeOf(order), ...backlogOrderFacts(order)].join(
                  " · ",
                )}
                onPress={opens ? () => onOpenOrder(order.id) : undefined}
              />
            );
          })}
        </Section>
      )}
    </>
  );
}
