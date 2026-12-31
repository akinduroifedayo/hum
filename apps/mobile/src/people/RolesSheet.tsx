import {
  COMPANY_ROLES,
  type PersonDetail,
  type RoleEdit,
  type RoleToggleNotice,
  roleEditChange,
  roleEditProblem,
  rolesOfferedAt,
  roleToggleNotice,
  sameRoles,
  siteRolesReady,
  stopGrantOffered,
  toggleSiteRole,
} from "@hum/session";
import { nativeSheet, radius, spacing } from "@hum/tokens";
import { useEffect, useState } from "react";
import { AccessibilityInfo, ScrollView, StyleSheet, View } from "react-native";
import { Section } from "../asset-types/ui";
import { useBack } from "../shell/back-handler.ts";
import { SheetInsets, useBottomInset } from "../shell/frame";
import { screenMargin } from "../shell/layout.ts";
import { HumText, ShellProvider, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { useLeaveForm } from "../sites/leave-form.ts";
import { Banner, BarButton, ScreenBar } from "../sites/ui";
import { Notice, Panel } from "../work-orders/blocks";
import { RoleList } from "./AddPersonSheet";
import { addPerson, noConnection, roleSheet } from "./copy.ts";
import { companyRequesterNote, companyRequesterText } from "./model.ts";
import { ActionRow, ToggleRow } from "./ui";

/**
 * One role change on a person's page (#67): the add form's role list (51-17,
 * 51-27) for the company role or every role at one site.
 */
export function RolesSheet({
  person,
  edit,
  sent = null,
  live,
  busy,
  onEdit,
  onSave,
  onClose,
}: {
  person: PersonDetail;
  edit: RoleEdit;
  /** The edit a save that Hum never answered sent. */
  sent?: RoleEdit | null;
  live: boolean;
  busy: boolean;
  onEdit: (edit: RoleEdit) => void;
  onSave: (edit: RoleEdit) => void;
  onClose: () => void;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const bottomInset = useBottomInset();
  // What the last pick cleared (#287); it goes at the next change or save.
  const [cleared, setCleared] = useState<RoleToggleNotice | null>(null);
  const saveEdit = (next: RoleEdit) => {
    setCleared(null);
    onSave(next);
  };
  const ios = platform === "ios";
  const background = colors.canvas;
  const site =
    edit.scope === "site"
      ? (person.sites.find((s) => s.id === edit.site_id) ??
        person.addable_sites.find((s) => s.id === edit.site_id))
      : undefined;
  const offered =
    edit.scope === "site"
      ? rolesOfferedAt(
          person.sign_in_sites,
          edit.site_id,
          edit.from,
          person.company_role,
        )
      : COMPANY_ROLES;
  const title =
    edit.scope === "company"
      ? roleSheet.changeCompany
      : edit.adding
        ? roleSheet.giveAt(site?.name ?? "")
        : roleSheet.changeAt(site?.name ?? "");
  // Requester at a site and a company-level role are never held together
  // (#287): the sheet says so while it is open and doesn't save.
  const refused = roleEditProblem(person, roleEditChange(edit));
  const refusal =
    companyRequesterNote(person, edit) ??
    (refused ? companyRequesterText(person, refused) : null);
  useEffect(() => {
    if (refusal) AccessibilityInfo.announceForAccessibility(refusal);
  }, [refusal]);
  const refusalText = refusal ? (
    <Notice
      icon="info"
      color={colors.textPrimary}
      iconColor={colors.textSecondary}
      body={refusal}
    />
  ) : null;
  const changed =
    edit.scope === "company"
      ? edit.role !== edit.from
      : !sameRoles(edit.roles, edit.from) ||
        Boolean(edit.may_record_stops) !== Boolean(edit.recorded_stops);
  const ready = changed && !refused && siteRolesReady(person, edit);
  const stops =
    edit.scope === "site" && stopGrantOffered(edit.roles, person.company_role);
  const leaveForm = useLeaveForm(
    !busy && changed && JSON.stringify(edit) !== JSON.stringify(sent),
    person.name,
  );
  const close = () => leaveForm(onClose);
  useBack(close);
  const save = (
    <BarButton
      label={roleSheet.save}
      strong
      link
      align="end"
      disabled={!live || busy || !ready}
      onPress={() => saveEdit(edit)}
    />
  );

  const page = (
    <View
      style={[
        ios ? styles.fill : StyleSheet.absoluteFill,
        { backgroundColor: background, paddingBottom: ios ? 0 : bottomInset },
      ]}
    >
      {ios ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.grabber, { backgroundColor: colors.hairlineStrong }]}
        />
      ) : null}
      <ScreenBar
        kind="sheet"
        title={title}
        dismiss={{
          cancel: addPerson.cancel,
          close: addPerson.close,
          onPress: close,
        }}
        trailing={save}
      />
      {live ? null : (
        <Banner
          icon="no-connection"
          lead={noConnection.title}
          body={noConnection.body}
        />
      )}
      <ScrollView
        contentContainerStyle={[
          styles.body,
          { paddingBottom: (ios ? bottomInset : 0) + spacing["2xl"] },
        ]}
      >
        {edit.scope === "company" ? (
          <View style={styles.section}>
            <Section
              flush
              title={addPerson.companyRole}
              note={addPerson.companyApplies}
            />
            {refusalText}
            <RoleList
              single
              roles={COMPANY_ROLES}
              chosen={edit.role ? [edit.role] : []}
              onToggle={(role) => onEdit({ ...edit, role })}
            />
            {edit.role ? (
              <Panel>
                <ActionRow
                  icon="close"
                  label={addPerson.removeCompanyRole}
                  onPress={() => onEdit({ ...edit, role: null })}
                />
              </Panel>
            ) : null}
          </View>
        ) : (
          <View style={styles.section}>
            <Section
              flush
              title={addPerson.rolesAt(site?.name ?? "")}
              note={addPerson.siteRolesAside(offered)}
            />
            <RoleList
              roles={offered}
              chosen={edit.roles}
              notice={
                cleared === "others_cleared"
                  ? addPerson.othersCleared(site?.name ?? "")
                  : cleared === "requester_cleared"
                    ? addPerson.requesterCleared
                    : null
              }
              onToggle={(role) => {
                setCleared(roleToggleNotice(edit.roles, role));
                onEdit({
                  ...edit,
                  roles: toggleSiteRole(edit.roles, role),
                });
              }}
            />
            {refusalText}
            {stops ? (
              <Panel>
                <ToggleRow
                  label={roleSheet.recordStops}
                  detail={roleSheet.recordStopsHelp}
                  value={edit.may_record_stops ?? false}
                  disabled={busy}
                  onChange={(may_record_stops) =>
                    onEdit({ ...edit, may_record_stops })
                  }
                />
              </Panel>
            ) : null}
            {edit.from.length === 0 ? null : (
              <Panel>
                <ActionRow
                  icon="close"
                  danger
                  busy={busy}
                  label={roleSheet.removeSiteRoles}
                  onPress={() => {
                    if (live) saveEdit({ ...edit, roles: [] });
                  }}
                />
              </Panel>
            )}
            {person.company_role && edit.from.length > 0 ? (
              <HumText type="body" color={colors.textSecondary}>
                {roleSheet.companyRoleStillApplies}
              </HumText>
            ) : null}
          </View>
        )}
      </ScrollView>
    </View>
  );
  if (!ios) return page;
  return (
    <Modal
      visible
      animationType={reduceMotion ? "fade" : "slide"}
      presentationStyle="pageSheet"
      onRequestClose={close}
    >
      <ShellProvider platform={platform}>
        <SheetInsets top={0}>{page}</SheetInsets>
      </ShellProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grabber: {
    alignSelf: "center",
    width: nativeSheet.handleWidth,
    height: nativeSheet.grabberHeight,
    borderRadius: radius.pill,
    marginTop: spacing.unit,
  },
  body: {
    gap: spacing.xl,
    paddingHorizontal: screenMargin,
    paddingTop: spacing.lg,
  },
  section: { gap: spacing.sm },
});
