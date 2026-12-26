import {
  flattenPartBins,
  type LabelRecord,
  mayHere,
  type PartSummary,
  partLabelRecord,
  type Session,
  type StockTargetDraft,
  type StockTargets,
  type StoreroomSummary,
  type SuggestedUsageScope,
  spokenText,
  stockTargetInput,
  stockTargetWords,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  type TextInputInstance,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  FormSheet,
  InfoRow,
  SecondaryAction,
  Section,
  SectionTitle,
  Segments,
} from "../asset-types/ui";
import {
  ActivityPanel,
  type AuditAccess,
  activityTabLabel,
  Chip,
  useRecordActivity,
} from "../audit/ui";
import { Field, FieldFrame, Note, useBackground } from "../auth/ui";
import { DocumentsEntry } from "../documents/DocumentsEntry";
import { ActionButton } from "../shell/action-button";
import { useBack } from "../shell/back-handler.ts";
import { SheetInsets, useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { barShowsTitle, largeTextScale } from "../shell/layout";
import { HumText, LargeTitle, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { useWindowLeave } from "../shell/window-leave.ts";
import { useLeaveForm, useSentDraft } from "../sites/leave-form.ts";
import { ScreenBar } from "../sites/ui";
import { Notice, Panel, PanelRow } from "../work-orders/blocks";
import type { PartsApi } from "./api.ts";
import { stockCopy as words } from "./copy.ts";
import { CardName } from "./facts";
import { fitCopy } from "./fit-copy.ts";
import { PART_DETAILS_ORDER, partDocumentOwner } from "./fit-model.ts";
import { stockPermissions, verifiedStockTotals } from "./model.ts";
import { OpeningBalanceActivity } from "./OpeningBalanceActivity.tsx";
import { PhonePartIssues } from "./PartIssues";
import { PartMovementActivity } from "./PartMovementActivity.tsx";
import { PhoneSerialSpares } from "./SerialSpares.tsx";
import { StockTargetSuggestion } from "./StockTargetSuggestion.tsx";
import { Transfers } from "./Transfers.tsx";
import { VendorOffers } from "./VendorOffers.tsx";

export interface PartRecordViewProps {
  siteId: string;
  siteName: string;
  session: Session;
  api: PartsApi;
  online: boolean;
  part: PartSummary;
  auditAccess: AuditAccess | null;
  backLabel?: string;
  onBack: () => void;
  onPartUpdated?: (part: PartSummary) => void;
  onPrintLabel?: (records: readonly LabelRecord[]) => void;
  onOpenRepairOrder?: (id: string) => void;
  onSignedOut: () => void;
  placementOnly?: boolean;
}

/**
 * Full Part record view (#1102, #1104, #1356):
 * - The code in the top bar; the name, scope, stock unit and permitted QR label
 *   on the ground (DESIGN.md, Phones, The record)
 * - Details | Activity
 * - Details order (`PART_DETAILS_ORDER`): Site totals → Bins → Technical documents → Vendors
 * - Technical documents reuses DocumentsEntry with `{ kind: "part", id, name }`
 */
export function PartRecordView({
  siteId,
  siteName,
  session,
  api,
  online,
  part,
  auditAccess,
  backLabel,
  onBack,
  onPartUpdated,
  onPrintLabel,
  onOpenRepairOrder,
  onSignedOut,
  placementOnly = false,
}: PartRecordViewProps) {
  const { colors, platform, fontScale, type } = useShell();
  const background = useBackground();
  const bottomInset = useBottomInset();
  const perms = stockPermissions(session);
  const site = session.sites.find((site) => site.id === siteId);
  const zone = site?.time_zone ?? "UTC";
  const maySeeSuggestion =
    site && session.rolesAt[site.code]?.includes("Manager");
  const [usageOrigin, setUsageOrigin] = useState<{
    site: string;
    part: string;
    scope: SuggestedUsageScope;
  }>();
  const [tab, setTab] = useState<"details" | "activity">("details");
  const [addBinOpen, setAddBinOpen] = useState(placementOnly);
  const [targetRoomId, setTargetRoomId] = useState<string>();
  const [targetDraft, setTargetDraft] = useState<StockTargetDraft>();
  const targetRoom = part.storerooms.find((room) => room.id === targetRoomId);
  const [qrRetryPart, setQrRetryPart] = useState<LabelRecord | null>(null);

  const activity = useRecordActivity(auditAccess, "part", part.id);
  const generalActivity = (
    <>
      {perms.mayRead ? (
        <OpeningBalanceActivity
          key={`${siteId}/${part.id}`}
          api={api}
          siteId={siteId}
          part={part}
          online={online}
          writes={auditAccess?.writes ?? 0}
          timeZone={session.sites.find((site) => site.id === siteId)?.time_zone}
          onSignedOut={onSignedOut}
          onDetailLoaded={onPartUpdated ?? (() => {})}
        />
      ) : null}
      <ActivityPanel
        flush
        activity={activity}
        access={auditAccess}
        name={part.name}
        code={part.code}
      />
    </>
  );

  useEffect(() => {
    setTab("details");
  }, [part.id, siteId]);

  useBack(() => {
    onBack();
    return true;
  });

  const totals = verifiedStockTotals(part);
  const binCount = flattenPartBins(part).length;
  const backText = backLabel ?? words.title;

  const triggerQrLabel = (target: PartSummary) => {
    const rec = partLabelRecord(target);
    if (!onPrintLabel) {
      setQrRetryPart(rec);
      return;
    }
    try {
      setQrRetryPart(null);
      onPrintLabel([rec]);
    } catch {
      setQrRetryPart(rec);
    }
  };

  const closeAddBin = () => {
    if (placementOnly) onBack();
    else setAddBinOpen(false);
  };
  const addBinDialog =
    addBinOpen && perms.mayAddBin ? (
      <AddBinSheet
        siteId={siteId}
        siteName={siteName}
        api={api}
        online={online}
        part={part}
        onSaved={(saved) => {
          onPartUpdated?.(saved);
          closeAddBin();
        }}
        onSignedOut={onSignedOut}
        onClose={closeAddBin}
      />
    ) : null;
  if (placementOnly) return addBinDialog;

  const partDocOwner = partDocumentOwner(part);

  const sections: Record<(typeof PART_DETAILS_ORDER)[number], ReactNode> = {
    totals: (
      <View key="totals" style={styles.group}>
        <SectionTitle title={words.siteTotals(siteName)} />
        <StockFigures
          unit={part.stock_unit}
          figures={[
            [words.available, totals.available],
            [words.onHand, totals.on_hand],
            [words.reserved, totals.reserved],
            [words.onOrder, totals.on_order],
          ]}
        />
      </View>
    ),
    bins: (
      <View key="bins" style={styles.stack}>
        <View style={styles.group}>
          <Section
            flush
            title={words.binsHeading}
            count={binCount}
            action={
              perms.mayAddBin && online
                ? {
                    label: words.addBin,
                    icon: "plus",
                    onPress: () => setAddBinOpen(true),
                  }
                : undefined
            }
          />
          {binCount === 0 ? (
            <Panel kind="lead" style={styles.empty}>
              <HumText
                type="body-large"
                text={type.rowTitle}
                color={colors.textPrimary}
              >
                {words.noBinsTitle}
              </HumText>
              <HumText
                type="body"
                text={type.rowMeta}
                color={colors.textSecondary}
              >
                {words.noBinsBody}
              </HumText>
            </Panel>
          ) : (
            part.storerooms.flatMap((room) => [
              room.stock_targets ? (
                <View key={`targets-${room.id}`} style={styles.group}>
                  <Panel>
                    <PanelRow>
                      <CardName>
                        {room.name} · {stockTargetWords.title()}
                      </CardName>
                    </PanelRow>
                    <InfoRow
                      plain
                      label={stockTargetWords.minimum()}
                      value={stockTargetWords.value(
                        room.stock_targets.minimum,
                        part.stock_unit,
                      )}
                    />
                    <InfoRow
                      plain
                      label={stockTargetWords.maximum()}
                      value={stockTargetWords.value(
                        room.stock_targets.maximum,
                        part.stock_unit,
                      )}
                    />
                    {online && perms.mayEditLocal && api.updateStockTargets ? (
                      <InfoRow
                        label={stockTargetWords.edit()}
                        onPress={() => {
                          setTargetDraft(undefined);
                          setTargetRoomId(room.id);
                        }}
                      />
                    ) : null}
                  </Panel>
                  {maySeeSuggestion && api.stockTargetSuggestion ? (
                    <StockTargetSuggestion
                      key={`${siteId}/${part.id}/${room.id}`}
                      site={siteId}
                      part={part.id}
                      room={room.id}
                      unit={part.stock_unit}
                      zone={zone}
                      online={online}
                      read={api.stockTargetSuggestion}
                      onSignedOut={onSignedOut}
                      onView={(scope) => {
                        setUsageOrigin({
                          site: siteId,
                          part: part.id,
                          scope,
                        });
                        setTab("activity");
                      }}
                      onReview={
                        perms.mayEditLocal && api.updateStockTargets
                          ? (draft) => {
                              setTargetDraft(draft);
                              setTargetRoomId(room.id);
                            }
                          : undefined
                      }
                    />
                  ) : null}
                </View>
              ) : null,
              ...room.bins.map((bin) => (
                <Panel key={bin.id}>
                  <PanelRow>
                    <CardName>
                      {bin.bin_name} · {bin.storeroom_name}
                    </CardName>
                  </PanelRow>
                  {(
                    [
                      [words.available, bin.available],
                      [words.onHand, bin.on_hand],
                      [words.reserved, bin.reserved],
                      [words.onOrder, bin.on_order],
                    ] as const
                  ).map(([label, value]) => (
                    <InfoRow
                      key={label}
                      plain
                      label={label}
                      value={`${value} ${part.stock_unit}`}
                    />
                  ))}
                </Panel>
              )),
            ])
          )}
        </View>
        {perms.mayRead && (
          <PhoneSerialSpares
            key={`${siteId}/${part.id}/${session.person.name}`}
            api={api}
            site={siteId}
            part={part}
            online={online}
            mayInspect={mayHere(session, "inspectSerialSpare")}
            onOpenRepairOrder={onOpenRepairOrder}
            onSignedOut={onSignedOut}
            onStockChanged={() => {
              void api.detail(siteId, part.id).then((answer) => {
                if (answer.kind === "ok") onPartUpdated?.(answer.value.part);
              });
            }}
          />
        )}
      </View>
    ),
    technical_documents: (
      <View key="technical_documents" style={styles.group}>
        <SectionTitle title={fitCopy.technicalDocuments} />
        <DocumentsEntry owner={partDocOwner} />
      </View>
    ),
    vendors: perms.mayRead ? (
      <VendorOffers
        key={`${siteId}:${part.id}`}
        siteId={siteId}
        partId={part.id}
        unit={part.stock_unit}
        session={session}
        api={api}
        online={online}
        onSignedOut={onSignedOut}
      />
    ) : null,
  };

  return (
    <View style={[styles.fill, { backgroundColor: background }]}>
      <ScreenBar
        kind="screen"
        title={part.code}
        titleIsLabel
        back={{ label: backText, onPress: onBack }}
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.body,
          { paddingBottom: bottomInset + spacing["3xl"] },
        ]}
      >
        <View style={styles.head}>
          <LargeTitle kind="record" text={part.name} />
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {[
              // The bar has no room for the code at the largest text.
              barShowsTitle(platform, fontScale) ? null : part.code,
              part.scope === "shared" ? words.scopeShared : words.scopeLocal,
              part.stock_unit,
            ]
              .filter(Boolean)
              .join(" · ")}
          </HumText>
        </View>
        {perms.mayPrintQr && onPrintLabel ? (
          <ActionButton
            tone="secondary"
            size="list"
            icon="scan"
            label={words.qrLabel}
            onPress={() => triggerQrLabel(part)}
          />
        ) : null}

        {qrRetryPart && qrRetryPart.id === part.id ? (
          <Notice
            icon="alert"
            color={colors.textPrimary}
            iconColor={colors.textSecondary}
            title={words.qrRetryMessage}
            action={
              <SecondaryAction
                label={words.retryLabel}
                onPress={() => triggerQrLabel(part)}
              />
            }
          />
        ) : null}

        <Segments
          tablist
          choices={[
            { value: "details", label: words.tabDetails },
            { value: "activity", label: activityTabLabel(activity) },
          ]}
          value={tab}
          onChange={(next) => {
            if (next === "details") setUsageOrigin(undefined);
            setTab(next);
          }}
        />

        {api.transfers && perms.mayRead ? (
          <Transfers
            key={JSON.stringify([
              siteId,
              part.id,
              session.rolesAt,
              session.sites,
            ])}
            site={siteId}
            part={part}
            session={session}
            api={api.transfers}
            queue={api.transferQueue}
            revision={api.transferRevision}
            online={online}
            signedOut={onSignedOut}
            updated={onPartUpdated ?? (() => {})}
            history={tab === "activity"}
          />
        ) : null}
        {tab === "activity" ? (
          perms.mayRead && api.partUsage ? (
            <PartMovementActivity
              key={`${siteId}/${part.id}/${mayHere(session, "readPurchases")}/${mayHere(session, "bookOpeningBalances")}`}
              site={siteId}
              part={part}
              zone={zone}
              suggestedUsage={
                usageOrigin?.site === siteId && usageOrigin.part === part.id
                  ? usageOrigin.scope
                  : undefined
              }
              online={online}
              read={api.partUsage}
              onOpenWorkOrder={onOpenRepairOrder}
              onSignedOut={onSignedOut}
            >
              {generalActivity}
            </PartMovementActivity>
          ) : (
            generalActivity
          )
        ) : (
          <View style={styles.stack}>
            {PART_DETAILS_ORDER.map((section) => sections[section])}
            {perms.mayRead && api.movements && (
              <PhonePartIssues
                key={`${siteId}/${part.id}`}
                access={{ siteId, api, revision: auditAccess?.writes ?? 0 }}
                online={online}
                part={part}
                timeZone={
                  session.sites.find((site) => site.id === siteId)?.time_zone ??
                  "UTC"
                }
                mayIssue={mayHere(session, "issueParts")}
                mayReturn={mayHere(session, "returnParts")}
                onStockChanged={onPartUpdated}
              />
            )}
          </View>
        )}
      </ScrollView>

      {targetRoom?.stock_targets &&
        perms.mayEditLocal &&
        api.updateStockTargets && (
          <StockTargetsModal
            key={`${siteId}/${part.id}/${targetRoom.id}`}
            room={targetRoom.name}
            unit={part.stock_unit}
            targets={targetRoom.stock_targets}
            draft={targetDraft}
            online={online}
            save={api.updateStockTargets.bind(
              api,
              siteId,
              part.id,
              targetRoom.id,
            )}
            onSignedOut={onSignedOut}
            onClose={() => setTargetRoomId(undefined)}
            onSaved={(targets) => {
              setTargetRoomId(undefined);
              onPartUpdated?.({
                ...part,
                storerooms: part.storerooms.map((room) =>
                  room.id === targetRoom.id
                    ? { ...room, stock_targets: targets }
                    : room,
                ),
              });
            }}
          />
        )}
      {addBinDialog}
    </View>
  );
}

/**
 * A part's figures in one card, split by lines: two across, or one across at
 * the largest text. The first is what is free, so zero or less keeps its
 * warning colour and says so with the icon and words.
 */
function StockFigures({
  unit,
  figures,
}: {
  unit: string;
  figures: readonly (readonly [label: string, value: number])[];
}) {
  const { colors, type, fontScale } = useShell();
  const across = fontScale >= largeTextScale ? 1 : 2;
  const cells = figures.map(([label, value], index) => {
    const noneFree = index === 0 && value <= 0;
    const amount = `${value} ${unit}`;
    return (
      <View
        key={label}
        accessible
        accessibilityRole="text"
        accessibilityLabel={spokenText(
          [label, amount, noneFree && words.noneFree]
            .filter(Boolean)
            .join(", "),
        )}
        style={[
          styles.figure,
          index % across > 0 && [
            styles.split,
            { borderLeftColor: colors.hairline },
          ],
        ]}
      >
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {label}
        </HumText>
        <View style={styles.amount}>
          {noneFree ? (
            <Icon name="warning" size={20} color={colors.amberText} />
          ) : null}
          <HumText
            type="body-large"
            text={{ ...type.rowTitle, fontSize: 24, lineHeight: 30 }}
            tabular
            color={noneFree ? colors.amberText : colors.textPrimary}
            style={styles.shrink}
          >
            {amount}
          </HumText>
        </View>
      </View>
    );
  });
  return (
    <Panel>
      {cells.flatMap((cell, index) =>
        index % across === 0
          ? [
              <View key={cell.key} style={styles.pair}>
                {cells.slice(index, index + across)}
              </View>,
            ]
          : [],
      )}
    </Panel>
  );
}

function AddBinSheet({
  siteId,
  siteName,
  api,
  online,
  part,
  onSaved,
  onSignedOut,
  onClose,
}: {
  siteId: string;
  siteName: string;
  api: PartsApi;
  online: boolean;
  part: PartSummary;
  onSaved: (part: PartSummary) => void;
  onSignedOut: () => void;
  onClose: () => void;
}) {
  const { colors, type } = useShell();
  const [storerooms, setStorerooms] = useState<readonly StoreroomSummary[]>([]);
  /** What the person picked, or null while the first of each stands in. */
  const [picked, setPicked] = useState<{ room: string; bin: string } | null>(
    null,
  );
  const [newStoreroomName, setNewStoreroomName] = useState("");
  const [newBinName, setNewBinName] = useState("");
  const [addBinError, setAddBinError] = useState<string | null>(null);
  const [savingBin, setSavingBin] = useState(false);
  const newStoreroomInputRef = useRef<TextInputInstance>(null);
  const newBinInputRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (!online) return;
    void api.listStorerooms(siteId).then((res) => {
      if (res.kind === "ok") setStorerooms(res.value.storerooms);
    });
  }, [api, online, siteId]);

  const firstBin = (room: StoreroomSummary | undefined) =>
    room?.bins[0]?.id ?? "__new__";
  const selectedStoreroomId = picked?.room ?? storerooms[0]?.id ?? "__new__";
  const selectedBinId = picked?.bin ?? firstBin(storerooms[0]);
  const elsewhere =
    selectedStoreroomId !== (storerooms[0]?.id ?? "__new__") ||
    selectedBinId !== firstBin(storerooms[0]);
  const draft = {
    picked: elsewhere ? picked : null,
    newStoreroomName,
    newBinName,
  };
  const { changed, sent, setSent } = useSentDraft(draft);

  const handleSaveBin = async () => {
    if (!online) {
      setAddBinError(words.offlineSaveBlocked);
      return;
    }
    if (selectedStoreroomId === "__new__" && !newStoreroomName.trim()) {
      setAddBinError(words.storeroomRequired);
      newStoreroomInputRef.current?.focus();
      return;
    }
    if (
      (selectedStoreroomId === "__new__" || selectedBinId === "__new__") &&
      !newBinName.trim()
    ) {
      setAddBinError(words.binRequired);
      newBinInputRef.current?.focus();
      return;
    }
    setSavingBin(true);
    setAddBinError(null);

    let storeroomId = selectedStoreroomId;
    if (storeroomId === "__new__") {
      const created = await api.createStoreroom(siteId, {
        name: newStoreroomName.trim(),
      });
      if (created.kind !== "ok") {
        setSavingBin(false);
        if (
          created.kind === "refused" &&
          (created.error.error === "signed_out" ||
            created.error.error === "session_ended")
        ) {
          onSignedOut();
          return;
        }
        setSent(created.kind === "unreachable" ? draft : null);
        setAddBinError(words.saveFailed);
        return;
      }
      storeroomId = created.value.storeroom.id;
    }

    let binId = selectedStoreroomId === "__new__" ? "__new__" : selectedBinId;
    if (binId === "__new__") {
      const createdBin = await api.createBin(siteId, storeroomId, {
        name: newBinName.trim(),
      });
      if (createdBin.kind !== "ok") {
        setSavingBin(false);
        setSent(createdBin.kind === "unreachable" ? draft : null);
        setAddBinError(words.saveFailed);
        return;
      }
      binId = createdBin.value.bin.id;
    }

    const placed = await api.placePartInBin(siteId, part.id, binId);
    setSavingBin(false);
    if (placed.kind !== "ok") {
      setSent(placed.kind === "unreachable" ? draft : null);
      setAddBinError(
        placed.kind === "refused" && placed.error.error === "already_placed"
          ? words.alreadyPlaced
          : words.saveFailed,
      );
      return;
    }
    onSaved(placed.value.part);
  };

  const newRoom = selectedStoreroomId === "__new__";
  const leaveForm = useLeaveForm(!savingBin && changed, sent && part.name);
  return (
    <FormSheet
      title={words.addBinTitle}
      androidSystemInsets
      dismiss={{ label: words.cancel }}
      confirm={{
        label: words.save,
        disabled: false,
        busy: savingBin,
        onPress: () => void handleSaveBin(),
      }}
      onClose={() => {
        if (!savingBin) leaveForm(onClose);
      }}
    >
      <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
        {words.siteLabel}: {siteName}
      </HumText>
      {addBinError ? (
        <Note tone="redline" icon="alert" body={addBinError} />
      ) : null}
      {storerooms.length > 0 ? (
        <FieldFrame label={words.storeroomLabel} named={false}>
          <View style={styles.chips}>
            {storerooms.map((sr) => (
              <Chip
                key={sr.id}
                radio
                wrap
                label={sr.name}
                chosen={selectedStoreroomId === sr.id}
                onPress={() => setPicked({ room: sr.id, bin: firstBin(sr) })}
              />
            ))}
            <Chip
              radio
              wrap
              label={`+ ${words.storeroomLabel}`}
              chosen={newRoom}
              onPress={() => setPicked({ room: "__new__", bin: "__new__" })}
            />
          </View>
        </FieldFrame>
      ) : null}
      {newRoom ? (
        <Field
          ref={newStoreroomInputRef}
          label={words.newStoreroomLabel}
          value={newStoreroomName}
          onChangeText={setNewStoreroomName}
        />
      ) : (
        <FieldFrame label={words.binLabel} named={false}>
          <View style={styles.chips}>
            {(
              storerooms.find((s) => s.id === selectedStoreroomId)?.bins ?? []
            ).map((b) => (
              <Chip
                key={b.id}
                radio
                wrap
                label={b.name}
                chosen={selectedBinId === b.id}
                onPress={() =>
                  setPicked({ room: selectedStoreroomId, bin: b.id })
                }
              />
            ))}
            <Chip
              radio
              wrap
              label={`+ ${words.binLabel}`}
              chosen={selectedBinId === "__new__"}
              onPress={() =>
                setPicked({ room: selectedStoreroomId, bin: "__new__" })
              }
            />
          </View>
        </FieldFrame>
      )}
      {newRoom || selectedBinId === "__new__" ? (
        <Field
          ref={newBinInputRef}
          label={words.newBinLabel}
          value={newBinName}
          onChangeText={setNewBinName}
        />
      ) : null}
    </FormSheet>
  );
}

function StockTargetsModal({
  room,
  unit,
  targets,
  draft,
  online,
  save,
  onSaved,
  onSignedOut,
  onClose,
}: {
  room: string;
  unit: string;
  targets: StockTargets;
  draft?: StockTargetDraft;
  online: boolean;
  save: (
    input: StockTargets,
  ) => ReturnType<NonNullable<PartsApi["updateStockTargets"]>>;
  onSaved: (targets: StockTargets) => void;
  onSignedOut: () => void;
  onClose: () => void;
}) {
  const { colors, type } = useShell();
  const [minimum, setMinimum] = useState(
    String(draft?.minimum ?? targets.minimum ?? ""),
  );
  const [maximum, setMaximum] = useState(
    String(draft?.maximum ?? targets.maximum ?? ""),
  );
  const [version] = useState(targets.version);
  const [error, setError] = useState<{
    field?: "minimum" | "maximum";
    text: string;
  }>();
  const [saving, setSaving] = useState(false);
  const draftNow = { minimum, maximum };
  const { changed, setSent } = useSentDraft(draftNow);
  const savingNow = useRef(false);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const submit = async () => {
    if (!online || savingNow.current) return;
    const input = stockTargetInput(minimum, maximum, version);
    if ("error" in input) {
      setError({ field: input.field, text: input.error });
      return;
    }
    savingNow.current = true;
    setSaving(true);
    setError(undefined);
    const result = await save(input.values);
    if (!active.current) return;
    savingNow.current = false;
    setSaving(false);
    if (result.kind === "ok") {
      onSaved(result.value);
      return;
    }
    if (
      result.kind === "refused" &&
      (result.error.error === "session_ended" ||
        result.error.error === "signed_out")
    ) {
      onSignedOut();
      return;
    }
    setSent(result.kind === "unreachable" ? draftNow : null);
    setError({
      text:
        result.kind === "refused" && result.error.error === "version_changed"
          ? stockTargetWords.stale()
          : stockTargetWords.failed(),
    });
  };
  const leaveForm = useLeaveForm(!saving && changed, room);
  return (
    <FormSheet
      title={stockTargetWords.edit()}
      androidSystemInsets
      dismiss={{ label: words.cancel }}
      onClose={() => {
        if (!saving) leaveForm(onClose);
      }}
      footer={
        <ActionButton
          label={saving ? stockTargetWords.saving() : stockTargetWords.save()}
          disabled={!online}
          busy={saving}
          onPress={() => void submit()}
        />
      }
    >
      <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
        {room} · {unit}
      </HumText>
      {error && !error.field ? (
        <Note tone="redline" icon="alert" body={error.text} />
      ) : null}
      {(
        [
          ["minimum", stockTargetWords.minimum(), minimum, setMinimum],
          ["maximum", stockTargetWords.maximum(), maximum, setMaximum],
        ] as const
      ).map(([key, label, value, set]) => (
        <Field
          key={key}
          label={label}
          unit={unit}
          keyboardType="decimal-pad"
          editable={!saving}
          value={value}
          onChangeText={set}
          error={error?.field === key ? error.text : undefined}
        />
      ))}
    </FormSheet>
  );
}

/**
 * Full-screen pushed Modal for opening a Part record from an Asset or Asset Type
 * without unmounting the originating screen, so Back restores scroll and focus.
 */
export function PartRecordModal({
  visible,
  siteId,
  siteName,
  session,
  api,
  online,
  initialPart,
  auditAccess,
  backLabel,
  onClose,
  onPrintLabel,
  onSignedOut,
}: {
  visible: boolean;
  siteId: string;
  siteName: string;
  session: Session;
  api: PartsApi;
  online: boolean;
  initialPart: PartSummary | null;
  auditAccess: AuditAccess | null;
  backLabel: string;
  onClose: () => void;
  onPrintLabel?: (records: readonly LabelRecord[]) => void;
  onSignedOut: () => void;
}) {
  const { platform, reduceMotion } = useShell();
  const { modal, leave } = useWindowLeave(onClose);
  const background = useBackground();
  const [part, setPart] = useState<PartSummary | null>(initialPart);
  const perms = stockPermissions(session);

  useEffect(() => {
    setPart(initialPart);
  }, [initialPart, siteId]);

  useEffect(() => {
    if (!visible || !initialPart || !online || !perms.mayRead) return;
    let active = true;
    void api.detail(siteId, initialPart.id).then((res) => {
      if (!active) return;
      if (res.kind === "ok") {
        setPart(res.value.part);
      } else if (
        res.kind === "refused" &&
        (res.error.error === "signed_out" ||
          res.error.error === "session_ended")
      ) {
        onSignedOut();
      } else if (
        res.kind === "refused" &&
        (res.error.error === "role_refused" || res.error.error === "not_found")
      ) {
        onClose();
      }
    });
    return () => {
      active = false;
    };
  }, [
    visible,
    initialPart,
    online,
    perms.mayRead,
    api,
    siteId,
    onSignedOut,
    onClose,
  ]);

  if (!visible || !part) return null;

  return (
    <Modal
      {...modal}
      animationType={reduceMotion ? "none" : "slide"}
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <SafeAreaView
        edges={["top", "left", "right"]}
        style={[styles.fill, { backgroundColor: background }]}
      >
        {/* The top edge is above; the bar inside must not add it again. */}
        <SheetInsets top={0}>
          <PartRecordView
            siteId={siteId}
            siteName={siteName}
            session={session}
            api={api}
            online={online}
            part={part}
            auditAccess={auditAccess}
            backLabel={backLabel}
            onBack={onClose}
            onPartUpdated={setPart}
            // The label's window opens from the app's root, so this one goes.
            onPrintLabel={
              onPrintLabel && platform === "ios"
                ? (records) => leave(() => onPrintLabel(records))
                : onPrintLabel
            }
            onSignedOut={onSignedOut}
          />
        </SheetInsets>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  body: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.lg,
  },
  head: { gap: spacing.unit },
  stack: { gap: spacing.xl },
  group: { gap: spacing.sm },
  empty: { gap: spacing.unit },
  pair: { flexDirection: "row" },
  figure: { flex: 1, padding: spacing.lg, gap: spacing.unit },
  split: { borderLeftWidth: 1 },
  amount: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
