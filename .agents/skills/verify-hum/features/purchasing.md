# Purchasing

A Storekeeper asks for a part, item or service, a Manager decides, and the approved request becomes a purchase order.

## Sub-features

Link a vendor and price, request a purchase, approve or reject it, create or split the order, amend it, and set approval limits.

## How to get to it (user POV)

Web: Luis (Storekeeper) or Mei (Manager) opens `Purchases` in the sidebar. Priya, a Planner, has no `Purchases`. Ada sets approval rules in `Manage` → `Purchasing`. iPhone and Pixel: `More` → `Purchases`.

## Driving it with the browser and native controls

Preconditions: finish steps 1 and 2 of [Parts](parts.md) as Luis. Use a separate session for Mei.

1. On the part, choose `Choose vendor` → `Add local vendor` and name it `Verification Supply Co`. In `Link vendor`, set the pack label to Each, the last pack price to 25 and the usual lead to 3 days, then choose `Link vendor`. The Vendors table shows $25.00 per each.
2. Open `Purchases` → `New request`. Keep `Stock part`, choose the bearing and its bin, select the vendor's row and enter 10 units. Choose `Submit request`. Record the PR code, the Pending status and the 250.00 USD total.
3. As Mei, open the same request and choose `Approve`. Its status changes to Approved.
4. As Luis, reopen the request and choose `Create order`. Switch to `Purchase orders` and open the PO. Check the vendor, 10 each and the 250.00 USD total.
5. Compare the request with `GET /api/sites/:siteId/purchase-requests`.

## Gotchas

`Submit request` stays disabled until a vendor is selected, even when only one is listed.

`Record dispatch` and `Receive delivery` can't be reached on a local run. The server only allows dispatch when tests turn on `fixtureDispatch` in [purchasing.ts](../../../../apps/server/src/purchasing.ts), and receiving needs a dispatched order. Report both as not driven and rely on the server tests for them. Never write a dispatched status into the database to get there.
