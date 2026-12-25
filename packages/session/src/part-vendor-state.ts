import {
  applySavedVendorOffer,
  type PartVendorApi,
  sortVendorOffers,
  type VendorAnswer,
  type VendorDraft,
  type VendorFailure,
  type VendorTermsDraft,
  vendorDraft,
  vendorTerms,
  vendorTermsDraft,
} from "./part-vendor-ui.ts";
import { observeSession } from "./session-status.ts";
import type {
  PartVendorSummary,
  VendorScope,
  VendorSummary,
} from "./vendors.ts";

type Editor =
  | { kind: "choose"; candidates: readonly VendorSummary[] | null }
  | {
      kind: "terms";
      vendor: VendorSummary | PartVendorSummary;
      draft: VendorTermsDraft;
      openedAt: VendorTermsDraft;
      /** What a save Hum never answered held. */
      sent?: VendorTermsDraft | undefined;
      field?: string;
    }
  | {
      kind: "vendor";
      scope: VendorScope;
      vendorId: string | null;
      draft: VendorDraft;
      openedAt: VendorDraft;
      sent?: VendorDraft | undefined;
      field?: string;
    };

interface VendorState {
  offers: readonly PartVendorSummary[] | null;
  selectedId: string | null;
  read: "loading" | "ready" | "failed" | "denied" | "signed_out";
  editor: Editor | null;
  busy: boolean;
  refused: boolean;
  error: VendorFailure | null;
}

interface PendingOffersRead {
  renames: Map<string, string>;
  offerSaved: boolean;
}

const initial: VendorState = {
  offers: null,
  selectedId: null,
  read: "loading",
  editor: null,
  busy: false,
  refused: false,
  error: null,
};

function withSent(editor: Editor | null, answered: boolean): Editor | null {
  switch (editor?.kind) {
    case "terms":
      return { ...editor, sent: answered ? undefined : editor.draft };
    case "vendor":
      return { ...editor, sent: answered ? undefined : editor.draft };
    default:
      return editor;
  }
}

export function createPartVendorState(api: PartVendorApi) {
  let state = initial;
  let pendingRead: PendingOffersRead | null = null;
  let accessVersion = 0;
  const listeners = new Set<() => void>();

  function set(changes: Partial<VendorState>) {
    state = { ...state, ...changes };
    for (const listener of listeners) listener();
  }

  function clear(read: "denied" | "signed_out") {
    pendingRead = null;
    accessVersion += 1;
    set({ offers: null, selectedId: null, read, editor: null, error: null });
  }

  function fail(error: VendorFailure) {
    switch (error.error) {
      case "signed_out":
      case "session_ended":
        clear("signed_out");
        break;
      case "not_found":
        clear("denied");
        break;
      case "role_refused":
        set({ refused: true, editor: null, error });
        break;
      case "unreachable":
        set({ editor: withSent(state.editor, false), error });
        break;
      default:
        set({ editor: withSent(state.editor, true), error });
    }
  }

  async function run<T>(
    work: () => Promise<VendorAnswer<T>>,
    success: (value: T) => void,
  ) {
    if (state.busy || state.refused) return;
    const version = accessVersion;
    set({ busy: true, error: null });
    try {
      const answer = await work();
      if (version !== accessVersion) return;
      if (answer.ok) success(answer.value);
      else fail(answer.error);
    } finally {
      set({ busy: false });
    }
  }

  async function readOffers(signal: AbortSignal) {
    const background = state.read === "ready";
    const read: PendingOffersRead = { renames: new Map(), offerSaved: false };
    pendingRead = read;

    const answer = await api.offers(signal);
    if (signal.aborted || pendingRead !== read) return;
    pendingRead = null;
    if (!answer.ok) {
      switch (answer.error.error) {
        case "role_refused":
          clear("denied");
          break;
        case "not_found":
        case "signed_out":
        case "session_ended":
          fail(answer.error);
          break;
        case "unreachable":
          if (!background && state.read !== "denied" && !read.offerSaved)
            set({ read: "failed" });
          break;
        default:
          if (!read.offerSaved) fail(answer.error);
      }
      return;
    }
    if (background || read.offerSaved) return;
    const offers = sortVendorOffers(
      answer.value.vendors.map((offer) => {
        const name = read.renames.get(offer.vendor_id);
        return name === undefined ? offer : { ...offer, vendor_name: name };
      }),
    );
    set({
      offers,
      selectedId: offers.some(({ id }) => id === state.selectedId)
        ? state.selectedId
        : null,
      read: "ready",
      refused: false,
    });
  }

  function load() {
    const request = new AbortController();
    set({ read: "loading" });
    void readOffers(request.signal);
    return () => request.abort();
  }

  function observe(canCheck: () => boolean) {
    return observeSession({
      canCheck,
      check: async (signal) => {
        await readOffers(signal);
        return state.read === "signed_out" ? "signed_out" : "active";
      },
      onLost: () => {},
    });
  }

  function acceptOffer(offer: PartVendorSummary, keepOrder = false) {
    if (pendingRead) pendingRead.offerSaved = true;
    const offers = applySavedVendorOffer(state.offers ?? [], offer);
    set({
      offers: keepOrder ? offers : sortVendorOffers(offers),
      read: "ready",
      selectedId: state.editor ? offer.id : state.selectedId,
      editor: null,
    });
  }

  function editTerms(vendor: VendorSummary | PartVendorSummary) {
    const draft = vendorTermsDraft("vendor_id" in vendor ? vendor : undefined);
    set({
      editor: { kind: "terms", vendor, draft, openedAt: draft },
      error: null,
    });
  }

  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load,
    observe,
    inspect(id: string) {
      set({ selectedId: id, error: null });
    },
    prefer(id: string) {
      return run(
        () => api.prefer(id),
        (offer) => acceptOffer(offer, true),
      );
    },
    closeEditor() {
      if (!state.busy) set({ editor: null, error: null });
    },
    chooseVendor() {
      if (state.busy) return;
      set({ editor: { kind: "choose", candidates: null } });
      return run(api.vendors, ({ vendors }) => {
        const linked = new Set(state.offers?.map((offer) => offer.vendor_id));
        set({
          editor: {
            kind: "choose",
            candidates: vendors.filter(({ id }) => !linked.has(id)),
          },
        });
      });
    },
    editTerms,
    updateTerms(draft: VendorTermsDraft) {
      if (state.editor?.kind === "terms")
        set({ editor: { ...state.editor, draft, field: undefined } });
    },
    saveTerms() {
      const { editor } = state;
      if (editor?.kind !== "terms") return;
      const terms = vendorTerms(editor.draft);
      if ("field" in terms && terms.field) {
        set({ editor: { ...editor, field: terms.field } });
        return;
      }
      if (!terms.value) return;
      const { vendor } = editor;
      const value = terms.value;
      return run(
        () =>
          "vendor_id" in vendor
            ? api.editTerms(vendor.id, value)
            : api.link(vendor.id, value),
        acceptOffer,
      );
    },
    addVendor(scope: VendorScope) {
      const draft = vendorDraft();
      set({
        editor: {
          kind: "vendor",
          scope,
          vendorId: null,
          draft,
          openedAt: draft,
        },
        error: null,
      });
    },
    editVendor(id: string) {
      return run(
        () => api.vendor(id),
        (vendor) => {
          const draft = vendorDraft(vendor);
          set({
            editor: {
              kind: "vendor",
              scope: vendor.scope,
              vendorId: vendor.id,
              draft,
              openedAt: draft,
            },
          });
        },
      );
    },
    updateVendor(draft: VendorDraft) {
      if (state.editor?.kind === "vendor")
        set({ editor: { ...state.editor, draft, field: undefined } });
    },
    saveVendor() {
      const { editor } = state;
      if (editor?.kind !== "vendor") return;
      const { draft, scope, vendorId } = editor;
      if (!draft.name.trim()) {
        set({ editor: { ...editor, field: "name" } });
        return;
      }
      return run(
        () =>
          vendorId
            ? api.editVendor(vendorId, draft)
            : api.addVendor(scope, draft),
        (vendor) => {
          if (vendorId) {
            pendingRead?.renames.set(vendor.id, vendor.name);
            const offers = state.offers?.map((offer) =>
              offer.vendor_id === vendor.id
                ? { ...offer, vendor_name: vendor.name }
                : offer,
            );
            set({ ...(offers ? { offers } : {}), editor: null });
          } else {
            editTerms(vendor);
          }
        },
      );
    },
  };
}

export type PartVendorState = ReturnType<typeof createPartVendorState>;
