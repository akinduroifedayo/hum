# Parts

The storeroom's catalogue, bins and stock. Each stock change is a dated movement that the balance can be checked against.

## Sub-features

Add a part, bin or vendor, set stock targets, count a bin, issue or transfer stock, and print a part label. Buying is in [Purchasing](purchasing.md).

## How to get to it (user POV)

Web: Luis opens `Parts` in the sidebar. iPhone and Pixel: Luis opens the `Stock` tab.

## Driving it with the browser and native controls

Preconditions: Luis (Storekeeper) at D02, online. The base fixture has no parts, so make them in this order.

1. Choose `Add part`, name it `Verification bearing 6205` and set its stock unit to each. Note its PRT code.
2. On the part, choose `Add bin`. Create the storeroom `Verification storeroom` with bin `V1`. Then use `Edit stock targets` to set a minimum of 5 and a maximum of 15.
3. Open `Counts` → `Count bin`. Enter 8 and a reason, then `Record count`.
4. Reopen the part and choose `Issue part`. Charge it to `Drive Motor M-304`, enter a reason, keep the quantity at 1 and choose `Issue 1 each`.
5. Read `GET /api/sites/:siteId/parts/:id`. `on_hand` and `available` are both 7. The part's Activity shows the count and the issue.

## Gotchas

A company Admin without a storeroom role does not see `Issue part` or `Transfer stock`. A transfer needs a second bin, so with one bin the only choice is `No other eligible bin here`. Issuing more than the bin holds is a separate check; it isn't part of this journey.
