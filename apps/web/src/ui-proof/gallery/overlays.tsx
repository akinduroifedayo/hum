import { t } from "@hum/i18n/web-ui";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../ui/button.tsx";
import {
  Drawer,
  DrawerBody,
  DrawerFooter,
  DrawerHeader,
  DrawerTrigger,
  drawerStyles,
} from "../../ui/drawer.tsx";
import { IconButton } from "../../ui/icon-button.tsx";
import {
  Menu,
  MenuItem,
  MenuSection,
  MenuSeparator,
  MenuStill,
  MenuTrigger,
} from "../../ui/menu.tsx";
import {
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalStill,
  ModalTrigger,
} from "../../ui/modal.tsx";
import {
  Popover,
  PopoverFooter,
  PopoverHeader,
  PopoverStill,
  PopoverTrigger,
} from "../../ui/popover.tsx";
import { Toaster, ToastStill, toast } from "../../ui/toast.tsx";
import { Tooltip, TooltipStill, TooltipTrigger } from "../../ui/tooltip.tsx";
import type { GalleryGroup } from "../parts.ts";

/** A still surface's frame: one column no wider than its gallery cell. */
const stillFrame = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  minWidth: 0,
} as const;

/* -------------------------------------------------------------------- modal */

function ReasonField({ id }: { id: string }) {
  return (
    <div className="hum-field">
      <label className="hum-label" htmlFor={id}>
        {t("web-ui.gallery.overlays.reason")}
      </label>
      <input
        id={id}
        className="hum-input"
        placeholder={t("web-ui.gallery.overlays.waitingOnAPartFrom")}
      />
    </div>
  );
}

/** The live dialog: the primary stays busy for two seconds, then closes. */
export function HoldDialog() {
  const [isBusy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <ModalTrigger>
      <Button>{t("web-ui.gallery.overlays.putWo1048OnHold")}</Button>
      <Modal isBusy={isBusy}>
        {({ close }) => (
          <>
            <ModalHeader
              title={t("web-ui.gallery.overlays.putWo1048OnHold")}
              description={t(
                "web-ui.gallery.overlays.itLeavesTheScheduleUntil",
              )}
            />
            <ModalBody>
              <ReasonField id="overlays-hold-reason" />
            </ModalBody>
            <ModalFooter>
              <Button variant="secondary" isDisabled={isBusy} onPress={close}>
                {t("web-ui.gallery.cancel")}
              </Button>
              <Button
                isPending={isBusy}
                onPress={() => {
                  setBusy(true);
                  timer.current = setTimeout(() => {
                    setBusy(false);
                    close();
                  }, 2000);
                }}
              >
                {t("web-ui.gallery.overlays.putOnHold")}
              </Button>
            </ModalFooter>
          </>
        )}
      </Modal>
    </ModalTrigger>
  );
}

/** A confirmation with no input: a bottom sheet below 768px. */
export function LeaveDialog() {
  return (
    <ModalTrigger>
      <Button variant="secondary">
        {t("web-ui.gallery.overlays.leavePage")}
      </Button>
      <Modal variant="confirmation" role="alertdialog">
        {({ close }) => (
          <>
            <ModalHeader
              title={t("web-ui.gallery.overlays.leaveWithoutSaving")}
              description={t("web-ui.gallery.overlays.yourChangesToCasePacker")}
            />
            <ModalFooter>
              <Button variant="secondary" onPress={close}>
                {t("web-ui.gallery.overlays.keepEditing")}
              </Button>
              <Button variant="danger" onPress={close}>
                {t("web-ui.gallery.overlays.discard")}
              </Button>
            </ModalFooter>
          </>
        )}
      </Modal>
    </ModalTrigger>
  );
}

const AUDIT_ROWS = [
  t("web-ui.gallery.overlays.danaReyesOpenedWo1048"),
  t("web-ui.gallery.overlays.marcoVLezAddedA"),
  t("web-ui.gallery.overlays.priyaNairAssignedTheWork"),
  t("web-ui.gallery.overlays.samKimPutWo1048"),
  t("web-ui.gallery.overlays.tomSRuizResumedWo"),
  t("web-ui.gallery.overlays.samKimClosedWo1048"),
];

/** A long body: it scrolls while the header and footer stay. */
function ExportDialog() {
  return (
    <ModalTrigger>
      <Button variant="secondary">
        {t("web-ui.gallery.overlays.exportAuditTrail")}
      </Button>
      <Modal size={560}>
        {({ close }) => (
          <>
            <ModalHeader
              title={t("web-ui.gallery.overlays.exportAuditTrail")}
              description={t("web-ui.gallery.overlays.everyChangeToWo1048")}
            />
            <ModalBody>
              {[0, 1, 2, 3, 4].flatMap((round) =>
                AUDIT_ROWS.map((row) => (
                  <p key={`${round}-${row}`} style={{ margin: 0 }}>
                    {row}
                  </p>
                )),
              )}
            </ModalBody>
            <ModalFooter note={t("web-ui.gallery.overlays.opensInSpreadsheet")}>
              <Button variant="secondary" onPress={close}>
                {t("web-ui.gallery.cancel")}
              </Button>
              <Button onPress={close}>
                {t("web-ui.gallery.overlays.export")}
              </Button>
            </ModalFooter>
          </>
        )}
      </Modal>
    </ModalTrigger>
  );
}

function HoldStill({ isBusy }: { isBusy: boolean }) {
  return (
    <ModalStill isBusy={isBusy}>
      <ModalHeader
        title={t("web-ui.gallery.overlays.putWo1048OnHold")}
        description={t("web-ui.gallery.overlays.itLeavesTheScheduleUntil")}
      />
      <ModalBody>
        <ReasonField id={isBusy ? "overlays-busy-reason" : "overlays-reason"} />
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" isDisabled={isBusy}>
          {t("web-ui.gallery.cancel")}
        </Button>
        <Button isPending={isBusy}>
          {t("web-ui.gallery.overlays.putOnHold")}
        </Button>
      </ModalFooter>
    </ModalStill>
  );
}

/* ------------------------------------------------------------------- drawer */

function ScheduleChanges() {
  return (
    <>
      <p style={{ margin: 0 }}>
        {t("web-ui.gallery.overlays.danaReyesMovesToTuesdays")}
      </p>
      <p style={{ margin: 0 }}>
        {t("web-ui.gallery.overlays.marcoVLezTakesWo")}
      </p>
      <p style={{ margin: 0 }}>
        {t("web-ui.gallery.overlays.priyaNairIsAwayOn")}
      </p>
    </>
  );
}

export function ScheduleDrawer({ placement }: { placement: "end" | "bottom" }) {
  return (
    <DrawerTrigger>
      <Button variant={placement === "end" ? "primary" : "secondary"}>
        {placement === "end"
          ? t("web-ui.gallery.overlays.scheduleChanges")
          : t("web-ui.gallery.overlays.bottomSheet")}
      </Button>
      <Drawer placement={placement}>
        {({ close }) => (
          <>
            <DrawerHeader
              title={t("web-ui.gallery.overlays.scheduleChanges")}
              description={t("web-ui.gallery.overlays.threeChangesToThisWeeks")}
            />
            <DrawerBody>
              <ScheduleChanges />
            </DrawerBody>
            <DrawerFooter>
              <Button variant="secondary" onPress={close}>
                {t("web-ui.gallery.cancel")}
              </Button>
              <Button onPress={close}>
                {t("web-ui.gallery.overlays.applyChanges")}
              </Button>
            </DrawerFooter>
          </>
        )}
      </Drawer>
    </DrawerTrigger>
  );
}

/* -------------------------------------------------------------------- menus */

function WorkOrderItems() {
  return (
    <>
      <MenuItem id="open" icon="link">
        {t("web-ui.gallery.overlays.openWo1048")}
      </MenuItem>
      <MenuItem id="hold" icon="hold">
        {t("web-ui.gallery.overlays.putOnHold2")}
      </MenuItem>
      <MenuItem id="copy" icon="copy">
        {t("web-ui.gallery.overlays.copyLink")}
      </MenuItem>
      <MenuSeparator />
      <MenuItem id="cancel" icon="close" isDestructive>
        {t("web-ui.gallery.overlays.cancelWorkOrderAsks")}
      </MenuItem>
    </>
  );
}

function SortSection({ title }: { title: string }) {
  return (
    <MenuSection
      title={title}
      selectionMode="single"
      defaultSelectedKeys={["priority"]}
    >
      <MenuItem id="priority">{t("web-ui.gallery.overlays.priority")}</MenuItem>
      <MenuItem id="due">{t("web-ui.gallery.overlays.dueDate")}</MenuItem>
      <MenuItem id="asset">{t("web-ui.gallery.fields.asset")}</MenuItem>
    </MenuSection>
  );
}

export const overlays: GalleryGroup<
  "Modal" | "Drawer" | "Toast" | "Tooltip" | "Popover" | "Menu"
> = {
  Modal: {
    states: ["rest", "open", "busy", "long"],
    render: (state) => {
      if (state === "open" || state === "busy")
        return (
          <div style={stillFrame}>
            <HoldStill isBusy={state === "busy"} />
          </div>
        );
      if (state === "long")
        return (
          <div className="proof-row">
            <ExportDialog />
            <div style={stillFrame}>
              <ModalStill>
                <ModalHeader
                  title={t("web-ui.gallery.overlays.putWo1048OnCase")}
                  description={t(
                    "web-ui.gallery.overlays.itLeavesTheScheduleUntil2",
                  )}
                />
                <ModalFooter
                  note={t("web-ui.gallery.overlays.reasonStaysOffline")}
                >
                  <Button variant="secondary">
                    {t("web-ui.gallery.cancel")}
                  </Button>
                  <Button>{t("web-ui.gallery.overlays.putOnHold")}</Button>
                </ModalFooter>
              </ModalStill>
            </div>
          </div>
        );
      return (
        <div className="proof-row">
          <HoldDialog />
          <LeaveDialog />
        </div>
      );
    },
  },
  Drawer: {
    states: ["rest", "open"],
    render: (state) =>
      state === "open" ? (
        <div style={{ ...stillFrame, height: 280 }}>
          <ModalStill
            skin={drawerStyles.placement.end.skin}
            className="max-w-full"
          >
            <DrawerHeader
              title={t("web-ui.gallery.overlays.scheduleChanges")}
              description={t("web-ui.gallery.overlays.threeChangesToThisWeeks")}
            />
            <DrawerBody>
              <ScheduleChanges />
            </DrawerBody>
            <DrawerFooter>
              <Button variant="secondary">{t("web-ui.gallery.cancel")}</Button>
              <Button>{t("web-ui.gallery.overlays.applyChanges")}</Button>
            </DrawerFooter>
          </ModalStill>
        </div>
      ) : (
        <div className="proof-row">
          <ScheduleDrawer placement="end" />
          <ScheduleDrawer placement="bottom" />
        </div>
      ),
  },
  Toast: {
    states: ["rest", "open", "long", "problem"],
    render: (state) => {
      if (state === "problem")
        return (
          <ToastStill
            problem
            text={t("web-ui.gallery.overlays.exportProblem")}
            action={{
              label: t("web-ui.gallery.overlays.tryAgain"),
              onAction: () => {},
            }}
          />
        );
      if (state === "open")
        return (
          <ToastStill
            text={t("web-ui.gallery.overlays.auditTrailExportIsReady")}
            action={{
              label: t("web-ui.gallery.overlays.download"),
              onAction: () => {},
            }}
          />
        );
      if (state === "long")
        return (
          <div style={{ ...stillFrame, gap: 8 }}>
            <ToastStill
              done
              text={t("web-ui.gallery.overlays.casePackerCp04Is")}
            />
            <ToastStill
              text={t("web-ui.gallery.overlays.priyaNairsTimeSheetFor")}
            />
          </div>
        );
      return (
        <div className="proof-row">
          <Button
            variant="secondary"
            onPress={() =>
              toast(t("web-ui.gallery.overlays.auditTrailExportIsReady"), {
                action: {
                  label: t("web-ui.gallery.overlays.download"),
                  onAction: () => {},
                },
              })
            }
          >
            {t("web-ui.gallery.overlays.showExportToast")}
          </Button>
          <Button
            variant="secondary"
            onPress={() =>
              toast(t("web-ui.gallery.overlays.casePackerCp04Set"), {
                done: true,
              })
            }
          >
            {t("web-ui.gallery.overlays.showDoneToast")}
          </Button>
          <Button
            variant="secondary"
            onPress={() =>
              toast(t("web-ui.gallery.overlays.exportProblem"), {
                problem: true,
                action: {
                  label: t("web-ui.gallery.overlays.tryAgain"),
                  onAction: () => {},
                },
              })
            }
          >
            {t("web-ui.gallery.overlays.showProblemToast")}
          </Button>
          <Toaster />
        </div>
      );
    },
  },
  Tooltip: {
    states: ["rest", "open", "long"],
    render: (state) => {
      if (state === "open")
        return (
          <TooltipStill>
            {t("web-ui.gallery.overlays.casePackerCp04")}
          </TooltipStill>
        );
      if (state === "long")
        return (
          <TooltipStill>
            {t("web-ui.gallery.overlays.casePackerCp04Is2")}
          </TooltipStill>
        );
      return (
        <div className="proof-row">
          <TooltipTrigger>
            <IconButton
              icon="info"
              aria-label={t("web-ui.gallery.overlays.aboutThisAsset")}
            />
            <Tooltip>{t("web-ui.gallery.overlays.casePackerCp04")}</Tooltip>
          </TooltipTrigger>
        </div>
      );
    },
  },
  Popover: {
    states: ["rest", "open"],
    render: (state) => {
      const content = (
        <>
          <PopoverHeader
            title={t("web-ui.gallery.overlays.casePackerCp04")}
            description={t("web-ui.gallery.overlays.line2PackagingHallOwner")}
          />
          <p style={{ margin: 0 }}>
            {t("web-ui.gallery.overlays.nextServiceLubricationDueThursday")}
          </p>
          <PopoverFooter>
            <Button size="small" variant="secondary">
              {t("web-ui.gallery.overlays.openAsset")}
            </Button>
          </PopoverFooter>
        </>
      );
      if (state === "open") return <PopoverStill>{content}</PopoverStill>;
      return (
        <div className="proof-row">
          <PopoverTrigger>
            <Button variant="secondary">
              {t("web-ui.gallery.overlays.assetDetails")}
            </Button>
            <Popover>{content}</Popover>
          </PopoverTrigger>
        </div>
      );
    },
  },
  Menu: {
    states: ["rest", "open", "disabled", "long"],
    render: (state) => {
      if (state === "open")
        return (
          <MenuStill aria-label={t("web-ui.gallery.overlays.workOrderActions")}>
            <WorkOrderItems />
            <MenuSeparator />
            <SortSection title={t("web-ui.gallery.overlays.sortBy")} />
          </MenuStill>
        );
      if (state === "disabled")
        return (
          <div style={{ ...stillFrame, gap: 8 }}>
            <IconButton
              icon="more"
              variant="ghost"
              aria-label={t("web-ui.gallery.overlays.moreActionsForWo1048")}
              isDisabled
            />
            <MenuStill
              aria-label={t("web-ui.gallery.overlays.workOrderActions")}
              disabledKeys={["start"]}
            >
              <MenuItem
                id="start"
                icon="play"
                description={t("web-ui.gallery.overlays.startWorkBlocked")}
              >
                {t("web-ui.gallery.overlays.startWork")}
              </MenuItem>
              <MenuItem id="hold" icon="hold">
                {t("web-ui.gallery.overlays.putOnHold2")}
              </MenuItem>
              <MenuItem id="copy" icon="copy">
                {t("web-ui.gallery.overlays.copyLink")}
              </MenuItem>
            </MenuStill>
          </div>
        );
      if (state === "long")
        return (
          <MenuStill aria-label={t("web-ui.gallery.overlays.workOrderActions")}>
            <MenuItem
              id="hold"
              icon="hold"
              description={t("web-ui.gallery.overlays.tomSRuizAndSam")}
            >
              {t("web-ui.gallery.overlays.putWo1048OnCase2")}
            </MenuItem>
            <MenuItem id="export" icon="download">
              {t("web-ui.gallery.overlays.exportTheAuditTrailFor")}
            </MenuItem>
            <MenuSeparator />
            <MenuItem id="cancel" icon="close" isDestructive>
              {t("web-ui.gallery.overlays.cancelWorkOrderAndTellAsks")}
            </MenuItem>
          </MenuStill>
        );
      return (
        <div className="proof-row">
          <MenuTrigger>
            <IconButton
              icon="more"
              variant="ghost"
              aria-label={t("web-ui.gallery.overlays.moreActionsForWo1048")}
            />
            <Menu aria-label={t("web-ui.gallery.overlays.workOrderActions")}>
              <WorkOrderItems />
            </Menu>
          </MenuTrigger>
          <MenuTrigger>
            <Button variant="secondary" trailingIcon="chevron-down">
              {t("web-ui.gallery.overlays.sort")}
            </Button>
            <Menu aria-label={t("web-ui.gallery.overlays.sortWorkOrders")}>
              <SortSection title={t("web-ui.gallery.overlays.sortBy")} />
            </Menu>
          </MenuTrigger>
        </div>
      );
    },
  },
};
