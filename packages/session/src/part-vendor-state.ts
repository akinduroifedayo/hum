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
      field?: string;
    }
  | {
      kind: "vendor";
      scope: VendorScope;
      vendorId: string | null;
      draft: VendorDraft;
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

const initial: VendorState = {
  offers: null,
  selectedId: null,
  read: "loading",
  editor: null,
  busy: false,
  refused: false,
  error: null,
};

export function createPartVendorState(api: PartVendorApi) {
  let state = initial;
  let pendingReadRenames: Map<string, string> | null = null;
  let accessVersion = 0;
  const listeners = new Set<() => void>();

  function set(changes: Partial<VendorState>) {
    state = { ...state, ...changes };
    for (const listener of listeners) listener();
  }

  function clear(read: "denied" | "signed_out") {
    pendingReadRenames = null;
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
      default:
        set({ error });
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

  function load() {
    const renames = new Map<string, string>();
    pendingReadRenames = renames;
    set({ read: "loading" });
    void api.offers().then((answer) => {
      if (pendingReadRenames !== renames) return;
      pendingReadRenames = null;
      if (answer.ok) {
        const offers = sortVendorOffers(
          answer.value.vendors.map((offer) => {
            const name = renames.get(offer.vendor_id);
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
      } else if (answer.error.error === "unreachable") {
        set({ read: "failed" });
      } else if (answer.error.error === "role_refused") {
        clear("denied");
      } else {
        fail(answer.error);
      }
    });
    return () => {
      if (pendingReadRenames === renames) pendingReadRenames = null;
    };
  }

  function acceptOffer(offer: PartVendorSummary, keepOrder = false) {
    pendingReadRenames = null;
    const offers = applySavedVendorOffer(state.offers ?? [], offer);
    set({
      offers: keepOrder ? offers : sortVendorOffers(offers),
      read: "ready",
      selectedId: state.editor ? offer.id : state.selectedId,
      editor: null,
    });
  }

  function editTerms(vendor: VendorSummary | PartVendorSummary) {
    const offer = "vendor_id" in vendor ? vendor : undefined;
    set({
      editor: { kind: "terms", vendor, draft: vendorTermsDraft(offer) },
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
      set({
        editor: { kind: "vendor", scope, vendorId: null, draft: vendorDraft() },
        error: null,
      });
    },
    editVendor(id: string) {
      return run(
        () => api.vendor(id),
        (vendor) => {
          set({
            editor: {
              kind: "vendor",
              scope: vendor.scope,
              vendorId: vendor.id,
              draft: vendorDraft(vendor),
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
            pendingReadRenames?.set(vendor.id, vendor.name);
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
