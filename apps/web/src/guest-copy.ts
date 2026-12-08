import { t } from "@hum/i18n/web";

/** Every word a contractor guest's web shows (#176, DESIGN.md "Contractors as Guests"). */
export const guestCopy = {
  today: t("web.guest-copy.guestCopy.today"),
  account: t("web.guest-copy.guestCopy.account"),
  badge: t("web.guest-copy.guestCopy.badge"),
  working: t("web.guest-copy.guestCopy.working"),
  upNext: t("web.guest-copy.guestCopy.upNext"),
  waiting: t("web.guest-copy.guestCopy.waiting"),
  none: t("web.guest-copy.guestCopy.none"),
  loading: t("web.guest-copy.guestCopy.loading"),
  retry: t("web.guest-copy.guestCopy.retry"),
  loadFailed: t("web.guest-copy.guestCopy.loadFailed"),
  reconnect: t("web.guest-copy.guestCopy.reconnect"),
  start: t("web.guest-copy.guestCopy.start"),
  startTimer: t("web.guest-copy.guestCopy.startTimer"),
  stopTimer: t("web.guest-copy.guestCopy.stopTimer"),
  yourTime: (minutes: number) =>
    t("web.guest-copy.guestCopy.yourTime", { minutes }),
  accessTitle: t("web.guest-copy.guestCopy.accessTitle"),
  accessBody: (day: string) =>
    t("web.guest-copy.guestCopy.accessBody", { day }),
  timeWorked: t("web.guest-copy.guestCopy.timeWorked"),
  photos: t("web.guest-copy.guestCopy.photosAndRecordings"),
  noPhotos: t("web.guest-copy.guestCopy.noPhotosOrRecordings"),
  addPhoto: t("web.guest-copy.guestCopy.addPhoto"),
  photoAdded: t("web.guest-copy.guestCopy.photoAdded"),
  retryPhoto: t("web.guest-copy.guestCopy.retryPhoto"),
  photoUnreadable: t("web.guest-copy.guestCopy.photoUnreadable"),
  photoTooLarge: t("web.guest-copy.guestCopy.photoTooLarge"),
  refused: t("web.guest-copy.guestCopy.refused"),
  back: t("web.guest-copy.guestCopy.back"),
  site: (site: string) => t("web.guest-copy.guestCopy.site", { site }),
  endsOn: (day: string) => t("web.guest-copy.guestCopy.endsOn", { day }),
  boundary: t("web.guest-copy.guestCopy.boundary"),
  signOut: t("web.guest-copy.guestCopy.signOut"),
};
