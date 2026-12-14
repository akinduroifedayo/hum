import { t } from "@hum/i18n/web";

/** The web's own words around a type's default PMs and an asset's PMs (#527). */
export const defaultPmsCopy = {
  back: (type: string) => t("web.default-pms.back", { type }),
  more: (type: string) => t("web.default-pms.more", { type }),
  toastAdded: (title: string, type: string) =>
    t("web.default-pms.toastAdded", { title, type }),
  toastSaved: (title: string) => t("web.default-pms.toastSaved", { title }),
  toastRemoved: (title: string, type: string) =>
    t("web.default-pms.toastRemoved", { title, type }),
  leaveIntro: () => t("web.default-pms.leaveIntro"),
  changedTitle: () => t("web.default-pms.changedTitle"),
  changedBody: () => t("web.default-pms.changedBody"),
  goneTitle: () => t("web.default-pms.goneTitle"),
  goneBody: () => t("web.default-pms.goneBody"),
  current: () => t("web.default-pms.current"),
  stepActions: (place: number) => t("web.default-pms.stepActions", { place }),
  assetHeading: () => t("web.asset-pms.heading"),
  newPm: () => t("web.asset-pms.newPm"),
  assetNone: () => t("web.asset-pms.none"),
  assetLoadFailed: () => t("web.asset-pms.loadFailed"),
};
