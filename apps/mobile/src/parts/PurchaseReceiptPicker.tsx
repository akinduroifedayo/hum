import { t } from "@hum/i18n/mobile";
import {
  type parseReceivablePurchaseOrders,
  receivingCopy,
  replenishmentWords,
  spokenParts,
  purchaseCopy as w,
} from "@hum/session";
import { Section, SkeletonRows } from "../asset-types/ui";
import { ListRow, Panel, PanelRow } from "../work-orders/blocks";
import type { PurchaseOpened } from "./PurchaseList.tsx";
import { type PurchaseLeave, PurchasePage } from "./PurchasePage.tsx";
import {
  PurchaseCodeLine,
  PurchaseField,
  PurchaseLoadProblem,
  PurchaseWords,
} from "./PurchaseParts.tsx";

/** Finds the order a delivery belongs to. */
export function PurchaseReceiptPicker({
  leave,
  siteName,
  allowed,
  online,
  search,
  onSearch,
  rows,
  refused,
  onOpen,
  refresh,
}: {
  leave: PurchaseLeave;
  siteName: string;
  allowed: boolean;
  online: boolean;
  search: string;
  onSearch: (search: string) => void;
  /** Undefined while they load, null when they didn't. */
  rows: ReturnType<typeof parseReceivablePurchaseOrders> | null | undefined;
  /** They didn’t because this person may not read them. */
  refused: boolean;
  onOpen: (opened: PurchaseOpened) => void;
  refresh: () => void;
}) {
  return (
    <PurchasePage
      leave={leave}
      name={receivingCopy.chooseOrder}
      site={siteName}
      offline={allowed && !online ? w.live : undefined}
    >
      {!allowed ? (
        <PurchaseWords>{w.denied}</PurchaseWords>
      ) : !online ? null : (
        <>
          <PurchaseField
            label={receivingCopy.searchOrder}
            value={search}
            change={onSearch}
          />
          {rows === null ? (
            <PurchaseLoadProblem
              refused={refused}
              title={t("mobile.purchases.loadFailed")}
              retry={refresh}
            />
          ) : rows === undefined ? (
            <SkeletonRows flush label={replenishmentWords.loading()} />
          ) : rows.length === 0 ? (
            <Panel>
              <PanelRow>
                <PurchaseWords>{receivingCopy.noOrders}</PurchaseWords>
              </PanelRow>
            </Panel>
          ) : (
            <Section flush>
              {rows.map(({ id, code, kind, vendor, due }) => (
                <ListRow
                  key={id}
                  title={vendor}
                  titleLines={2}
                  under={
                    code ? (
                      <PurchaseCodeLine text={code} code={code} />
                    ) : undefined
                  }
                  label={spokenParts([
                    ...(code ? [code] : []),
                    vendor,
                    `${receivingCopy.due} ${due}`,
                  ])}
                  onPress={() => onOpen({ kind, id })}
                >
                  <PurchaseWords>{`${receivingCopy.due} ${due}`}</PurchaseWords>
                </ListRow>
              ))}
            </Section>
          )}
        </>
      )}
    </PurchasePage>
  );
}
