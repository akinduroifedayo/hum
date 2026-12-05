import {
  inRoleOrder,
  type PersonDetail,
  type RoleEdit,
  sameRoles,
} from "@hum/session";
import { nativeSheet, radius, spacing } from "@hum/tokens";
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { HumText, ShellProvider, useShell } from "../shell/ui";
import { Banner, BarButton, BarIcon, ScreenBar } from "../sites/ui";
import { RoleList } from "./AddPersonSheet";
import { addPerson, noConnection, roleSheet } from "./copy.ts";
import { ActionRow, Card, SectionTitle } from "./ui";

/**
 * One role change on a person's page (#67): the add form's role list (51-17,
 * 51-27) for the company role or every role at one site.
 */
export function RolesSheet({
  person,
  edit,
  live,
  busy,
  onEdit,
  onSave,
  onClose,
}: {
  person: PersonDetail;
  edit: RoleEdit;
  live: boolean;
  busy: boolean;
  onEdit: (edit: RoleEdit) => void;
  onSave: (edit: RoleEdit) => void;
  onClose: () => void;
}) {
  const { colors, platform, scheme } = useShell();
  const insets = useSafeAreaInsets();
  const ios = platform === "ios";
  const background =
    ios || scheme === "dark" ? colors.canvas : colors.surfaceElevated;
  const site =
    edit.scope === "site"
      ? (person.sites.find((s) => s.id === edit.site_id) ??
        person.addable_sites.find((s) => s.id === edit.site_id))
      : undefined;
  const title =
    edit.scope === "company"
      ? roleSheet.changeCompany
      : edit.adding
        ? roleSheet.giveAt(site?.name ?? "")
        : roleSheet.changeAt(site?.name ?? "");
  const changed =
    edit.scope === "company"
      ? edit.role !== edit.from
      : edit.roles.length > 0 && !sameRoles(edit.roles, edit.from);
  const save = (
    <BarButton
      label={roleSheet.save}
      strong
      align="end"
      disabled={!live || busy || !changed}
      onPress={() => onSave(edit)}
    />
  );

  const page = (
    <View
      style={[
        ios ? styles.fill : StyleSheet.absoluteFill,
        { backgroundColor: background },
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
        leading={
          ios ? (
            <BarButton label={addPerson.cancel} onPress={onClose} />
          ) : (
            <BarIcon label={addPerson.close} icon="close" onPress={onClose} />
          )
        }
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
          { paddingBottom: insets.bottom + spacing["2xl"] },
        ]}
      >
        {edit.scope === "company" ? (
          <View style={styles.section}>
            <SectionTitle
              title={addPerson.companyRole}
              aside={addPerson.companyApplies}
            />
            <RoleList
              single
              chosen={edit.role ? [edit.role] : []}
              onToggle={(role) => onEdit({ ...edit, role })}
            />
            {edit.role ? (
              <Card>
                <ActionRow
                  icon="close"
                  label={addPerson.removeCompanyRole}
                  onPress={() => onEdit({ ...edit, role: null })}
                />
              </Card>
            ) : null}
          </View>
        ) : (
          <View style={styles.section}>
            <SectionTitle
              title={addPerson.rolesAt(site?.name ?? "")}
              aside={addPerson.pickOneOrMore}
            />
            <RoleList
              chosen={edit.roles}
              onToggle={(role) =>
                onEdit({
                  ...edit,
                  roles: edit.roles.includes(role)
                    ? edit.roles.filter((r) => r !== role)
                    : inRoleOrder([...edit.roles, role]),
                })
              }
            />
            {edit.from.length === 0 ? null : (
              <Card>
                <ActionRow
                  icon="close"
                  danger
                  busy={busy}
                  label={roleSheet.removeSiteRoles}
                  onPress={() => {
                    if (live) onSave({ ...edit, roles: [] });
                  }}
                />
              </Card>
            )}
            {person.company_role && edit.from.length > 0 ? (
              <HumText type="meta" color={colors.textMuted}>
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
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <ShellProvider platform={platform}>
        <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
          {page}
        </SafeAreaInsetsContext.Provider>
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
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  section: { gap: spacing.sm },
});
