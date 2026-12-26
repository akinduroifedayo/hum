import {
  spokenText,
  type TransferProps,
  transferView,
  transferWords as w,
} from "@hum/session";
import { iconSize, phoneSizes, radius, spacing } from "@hum/tokens";
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { StyleSheet, View } from "react-native";
import { OptionSheet, SectionTitle } from "../asset-types/ui";
import {
  ChoiceField,
  Field,
  Note,
  PlainField,
  PrimaryButton,
} from "../auth/ui";
import { ScanScreen } from "../labels/ScanScreen";
import { ActionButton } from "../shell/action-button";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import { useLeaveForm } from "../sites/leave-form.ts";
import { ListRow, Panel } from "../work-orders/blocks";
import { Fact, Quiet } from "./facts";
import { ScanSheet } from "./scan-sheet";

function TransferChoice({
  title,
  options,
  value,
  locked,
  loading,
  choose,
}: {
  title: string;
  options: readonly { id: string; label: string }[];
  value: string;
  locked: boolean;
  loading: boolean;
  choose: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.id === value);
  if (!options.length)
    return loading ? null : <PlainField label={title} value={w.none} />;
  if (locked || (options.length === 1 && current))
    return <PlainField label={title} value={current?.label ?? w.unavailable} />;
  return (
    <>
      <ChoiceField
        label={title}
        value={current?.label ?? w.select}
        onPress={() => setOpen(true)}
      />
      {open ? (
        <OptionSheet
          title={title}
          options={options}
          selected={value}
          onPick={(id) => {
            setOpen(false);
            choose(id);
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/** What stands in the way, or what is saved here and not sent yet. */
export function TransferNote({
  children,
  pending = false,
  action,
}: {
  children: string;
  pending?: boolean;
  action?: ReactNode;
}) {
  const offline = children === w.offline;
  return (
    <Note
      tone={pending || offline ? "neutral" : "redline"}
      icon={pending ? "clock" : offline ? "no-connection" : "alert"}
      body={children}
      action={action}
    />
  );
}

/** One part by its number, ticked when it goes along. */
function SerialRow({
  serial,
  checked,
  locked,
  onPress,
}: {
  serial: string;
  checked: boolean;
  locked: boolean;
  onPress: () => void;
}) {
  const { colors, platform, type } = useShell();
  return (
    <Press
      label={spokenText(serial)}
      role="checkbox"
      state={{ checked, disabled: locked }}
      onPress={locked ? undefined : onPress}
      style={[styles.serial, { minHeight: phoneSizes.fact.tappable[platform] }]}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      <View style={[styles.tick, { borderColor: colors.controlLine }]}>
        {checked ? (
          <Icon
            name="check"
            size={iconSize.compact}
            color={colors.textPrimary}
          />
        ) : null}
      </View>
      <HumText
        type="body-large"
        text={type.fact}
        mono
        color={locked ? colors.textMuted : colors.textPrimary}
        style={styles.fill}
      >
        {serial}
      </HumText>
    </Press>
  );
}

/** A transfer of one part, open to be filled in or read. */
export interface OpenTransfer {
  view: ReturnType<typeof transferView>;
  part: TransferProps["part"];
}

const noView = { subscribe: () => () => {}, version: () => 0 };

/**
 * What a transfer's sheet holds. Nothing while there is no transfer to show
 * yet, so that the sheet it waits in is the sheet it is shown in.
 */
export function useTransferForm(
  open: OpenTransfer | null,
  props: {
    siteName: string;
    online: boolean;
    revision?: number | undefined;
    /** No page behind it offers to read it again. */
    alone?: boolean;
  },
) {
  const { colors, type } = useShell();
  const view = open?.view;
  const { subscribe, version } = view ?? noView;
  useSyncExternalStore(subscribe, version);
  const [scanning, setScanning] = useState(false);
  const [typeSerial, setTypeSerial] = useState(false);
  const { online, revision } = props;
  useEffect(() => {
    view?.connect(online);
    return () => view?.dispose();
  }, [view, online]);
  useEffect(() => {
    if (revision && online) void view?.load();
  }, [view, revision, online]);
  if (!open || !view) return null;
  const s = view.snapshot();
  const locked = s.saving || s.retry || s.pending;
  const scanner =
    scanning && s.serialPicker && !locked ? (
      <ScanScreen
        siteName={props.siteName}
        resolve={async (value) => ({
          outcome: view.scanSerial(value) ? "selected" : "unknown",
        })}
        matches={() => []}
        decide={() => ({ outcome: "unknown" })}
        nameOfSite={() => ""}
        opening={null}
        onClearOpening={() => {}}
        onOpen={() => {}}
        onSwitch={() => {}}
        onTypeInstead={() => {
          setTypeSerial(true);
          setScanning(false);
        }}
        onClose={() => setScanning(false)}
      />
    ) : null;
  const picker = s.serialPicker;
  const button = s.primary || s.retry;
  const note = s.note ? (
    <TransferNote pending={s.pending}>{s.note}</TransferNote>
  ) : null;
  return {
    sending: s.saving,
    changed: s.changed,
    footer: button ? (
      <>
        {note}
        <PrimaryButton
          label={s.retry ? w.retry : s.primary}
          loadingLabel={w.saving}
          loading={s.saving}
          disabled={s.retry ? s.saving : !s.valid}
          onPress={() => void view.submit()}
        />
      </>
    ) : undefined,
    camera: scanner,
    children: (
      <>
        <HumText
          type="body-large"
          text={type.rowTitle}
          color={colors.textPrimary}
        >
          {open.part.name} · {open.part.code}
        </HumText>
        {s.fields.map((f) =>
          f.options ? (
            <TransferChoice
              key={f.key}
              title={f.label}
              options={f.options}
              value={f.value}
              locked={locked}
              loading={s.loading}
              choose={(id) => view.edit(f.key, id)}
            />
          ) : (
            <Field
              key={f.key}
              label={f.label}
              unit={f.key === "quantity" ? open.part.stock_unit : undefined}
              keyboardType="decimal-pad"
              editable={!locked}
              value={f.value}
              onChangeText={(text) => view.edit(f.key, text)}
            />
          ),
        )}
        {picker ? (
          <View style={styles.group}>
            <SectionTitle title={w.serial} />
            {picker.reading ? <Quiet live>{w.load}</Quiet> : null}
            {!picker.reading && picker.options === null ? (
              <ActionButton
                tone="secondary"
                size="list"
                label={w.retry}
                disabled={s.saving || s.retry || !s.online}
                onPress={() => void view.readSerials()}
              />
            ) : null}
            {picker.options?.length === 0 ? <Quiet>{w.noSerials}</Quiet> : null}
            {picker.options?.length ? (
              <>
                <ActionButton
                  tone="secondary"
                  size="list"
                  icon="scan"
                  label={w.scan}
                  disabled={locked}
                  onPress={() => {
                    setTypeSerial(false);
                    setScanning(true);
                  }}
                />
                <Field
                  // Typing in place of scanning puts the cursor here.
                  key={String(typeSerial)}
                  label={w.scanSerial}
                  autoFocus={typeSerial}
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!locked}
                  maxLength={120}
                  value={picker.scanDraft}
                  onChangeText={view.editScan}
                  onSubmitEditing={() => view.scanSerial()}
                />
                <ActionButton
                  tone="secondary"
                  size="list"
                  label={w.addSerial}
                  disabled={locked || !picker.scanDraft.trim()}
                  onPress={() => view.scanSerial()}
                />
                <Panel>
                  {picker.options.map((serial) => {
                    const checked = picker.selected.includes(serial);
                    return (
                      <SerialRow
                        key={serial}
                        serial={serial}
                        checked={checked}
                        locked={locked}
                        onPress={() =>
                          view.selectSerials(
                            checked
                              ? picker.selected.filter((one) => one !== serial)
                              : [...picker.selected, serial],
                          )
                        }
                      />
                    );
                  })}
                </Panel>
              </>
            ) : null}
          </View>
        ) : null}
        {s.details.length > 0 ? (
          <Panel>
            {s.details.map((d) => (
              <Fact
                key={d.label + d.value}
                label={d.label}
                value={d.serials?.join(", ") ?? d.value}
              />
            ))}
          </Panel>
        ) : null}
        {s.loading ? <Quiet live>{w.load}</Quiet> : null}
        {button ? null : note}
        {props.alone && online && !s.loaded && !s.loading && !s.retry ? (
          <ActionButton
            tone="secondary"
            size="list"
            label={w.retry}
            onPress={() => void view.load()}
          />
        ) : null}
      </>
    ),
  };
}

/** A transfer's sheet. It stays open while the transfer is sent. */
export function TransferSheet({
  sending = false,
  changed = false,
  close,
  ...sheet
}: Pick<ComponentProps<typeof ScanSheet>, "footer" | "modal" | "children"> & {
  camera?: ReactNode;
  sending?: boolean;
  changed?: boolean;
  close: () => void;
}) {
  const leaveForm = useLeaveForm(!sending && changed, null);
  return (
    <ScanSheet
      title={w.heading}
      dismiss={{ label: w.cancel }}
      onClose={() => {
        if (!sending) leaveForm(close);
      }}
      camera={null}
      {...sheet}
    />
  );
}

export function Transfers(
  props: TransferProps & { history: boolean; revision?: number | undefined },
) {
  const [view] = useState(() => transferView(props));
  const form = useTransferForm(
    { view, part: props.part },
    {
      siteName:
        props.session.sites.find((site) => site.id === props.site)?.name ?? "",
      online: props.online,
      revision: props.revision,
    },
  );
  const s = view.snapshot();
  const again =
    !s.active && (s.retry || (!s.loaded && !s.loading && props.online)) ? (
      <ActionButton
        tone="secondary"
        size="list"
        label={w.retry}
        style={styles.again}
        disabled={s.saving || !props.online}
        onPress={() => (s.retry ? void view.submit() : void view.load())}
      />
    ) : null;
  return (
    <View style={styles.group}>
      {s.canStart && !props.history ? (
        <ActionButton
          tone="secondary"
          size="list"
          label={w.heading}
          onPress={() => view.choose("new")}
        />
      ) : null}
      {!s.active && s.note ? (
        <TransferNote pending={s.pending} action={again}>
          {s.note}
        </TransferNote>
      ) : (
        again
      )}
      {s.loading && !s.active ? <Quiet live>{w.load}</Quiet> : null}
      {props.history && s.loaded ? (
        <>
          <SectionTitle title={w.history} />
          {s.rows.length === 0 ? (
            <Quiet>{w.empty}</Quiet>
          ) : (
            <Panel>
              {s.rows.map((r) => (
                <ListRow
                  key={r.id}
                  title={r.state}
                  titleLines="wrap"
                  figure={r.amount}
                  under={<Quiet>{r.path}</Quiet>}
                  label={spokenText(r.label)}
                  onPress={s.retry ? undefined : () => view.choose(r.id)}
                >
                  <Quiet>{r.date}</Quiet>
                </ListRow>
              ))}
            </Panel>
          )}
        </>
      ) : null}
      {s.active && form ? (
        <TransferSheet close={() => view.choose(null)} {...form} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  group: { gap: spacing.sm },
  again: { alignSelf: "flex-start", marginTop: spacing.sm },
  serial: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  tick: {
    width: spacing.xl,
    height: spacing.xl,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: radius.sm,
  },
});
