import {
  summaryToOfflineDetail,
  technicalDocumentDetail,
  technicalRowAvailability,
} from "../src/documents/model.ts";

// These layout and focus fixtures start with an empty phone store.
export const emptyDocumentCache = {
  cachedOwnerDocuments: () => null,
  cachedDocumentDetail: () => null,
  cacheOwnerDocuments: () => {},
  cacheDocumentDetail: () => {},
  clearCachedOwnerDocuments: () => {},
  clearCachedDocumentDetail: () => {},
  useOfflineDocumentNotes: () => [],
  summaryToOfflineDetail,
  technicalDocumentDetail,
  technicalRowAvailability,
  usePhoneCopy: () => ({ kind: "connection_needed" }),
  localFileFor: () => null,
  offlineNoteCopy: { cachedOfflineBanner: "Offline" },
};
