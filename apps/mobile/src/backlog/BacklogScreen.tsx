import {
  type Backlog,
  type BacklogMeasure,
  backlogCopy,
  backlogCountText,
  backlogDefinitionText,
  backlogJudgement,
  backlogLabourText,
  backlogMissingText,
  backlogOrderFacts,
  backlogRefreshedText,
  backlogShown,
  backlogTargetLines,
  backlogTargetText,
} from "@hum/session";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { InfoRow, Section, Segments, SkeletonRows } from "../asset-types/ui";
import { Note } from "../auth/ui";
import {
  LoadFailed,
  OfflineLines,
  RefreshFailed,
  useComplianceStore,
} from "../pm-compliance/PmComplianceScreens";
import { Layer, PushedPage, usePad } from "../pms/PmPages";
import { tabLabels } from "../shell/copy.ts";
import { Icon } from "../shell/icons";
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
  onOpenOrder,
}: BacklogView) {
  useComplianceStore(store);
  const { platform } = useShell();
  const pad = usePad();
  const [measure, setMeasure] = useState<BacklogMeasure>("count");
  const [missingOnly, setMissingOnly] = useState(false);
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
          measure={measure}
          onMeasure={setMeasure}
          missingOnly={missingOnly}
          onMissingOnly={setMissingOnly}
          timeZone={timeZone}
          openable={openable}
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
  measure,
  onMeasure,
  missingOnly,
  onMissingOnly,
  timeZone,
  openable,
  onOpenOrder,
}: {
  backlog: Backlog;
  measure: BacklogMeasure;
  onMeasure: (measure: BacklogMeasure) => void;
  missingOnly: boolean;
  onMissingOnly: (missingOnly: boolean) => void;
  timeZone: string;
  openable: ReadonlySet<string> | null;
  onOpenOrder: (id: string) => void;
}) {
  const { colors } = useShell();
  const pad = usePad();
  const { orders } = backlog;
  const shown = backlogShown(orders, missingOnly);
  const inspectable = missingOnly || backlogShown(orders, true).length > 0;
  const count = backlogCountText(backlog);
  const labour = backlogLabourText(orders);
  const [first, second] =
    measure === "count" ? [count, labour] : [labour, count];
  return (
    <>
      <View style={pad}>
        <Segments
          label={backlogCopy.measure}
          choices={[
            { value: "count", label: backlogCopy.measureCount },
            { value: "hours", label: backlogCopy.measureHours },
          ]}
          value={measure}
          onChange={onMeasure}
          stackLarge
        />
      </View>
      <Section foot={backlogDefinitionText(backlog)}>
        <InfoRow
          plain
          label={first}
          detail={[
            second,
            backlogMissingText(orders),
            backlogRefreshedText(backlog, timeZone),
          ].join(" · ")}
        />
        {backlogTargetLines(
          backlogJudgement(orders, backlog.limits, "whole_site"),
        ).map((line) => (
          <InfoRow
            key={line.measure}
            plain
            label={line.label}
            detail={backlogTargetText(line)}
            trailing={
              line.tone ? (
                <Icon
                  name={line.tone === "amber" ? "warning" : "check"}
                  size={16}
                  color={
                    line.tone === "amber" ? colors.amberText : colors.clearText
                  }
                />
              ) : undefined
            }
          />
        ))}
      </Section>
      {orders.length === 0 ? (
        <View style={pad}>
          <QuietLine text={backlogCopy.clear} spaceAbove={0} />
        </View>
      ) : (
        <Section
          title={missingOnly ? backlogCopy.missingOrders : backlogCopy.orders}
          action={
            inspectable
              ? {
                  label: missingOnly
                    ? backlogCopy.showAll
                    : backlogCopy.showMissing,
                  onPress: () => onMissingOnly(!missingOnly),
                }
              : undefined
          }
        >
          {shown.length === 0 ? (
            <InfoRow plain label={backlogCopy.noneMissing} />
          ) : null}
          {shown.map((order) => {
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
