import assert from "node:assert/strict";
import { it } from "node:test";
import { shipmentValue } from "../src/part-transfer-value.ts";

const shipment = {
  receivingSiteId: "east",
  shipmentDate: "2026-01-01",
  originalCurrency: "USD",
  receivingCurrency: "EUR",
  originalValue: 1000000n,
};
const conversion = {
  siteId: "east",
  canManageCost: true,
  rateDate: shipment.shipmentDate,
  numerator: 90n,
  denominator: 100n,
};

it("keeps the original 100 dollars and the shipment rate for a 90 euro receipt", () => {
  const recorded = shipmentValue(shipment, conversion);
  assert.equal(recorded.originalValue, 1000000n);
  assert.equal(recorded.convertedValue, 900000n);
  assert.equal(recorded.rate?.numerator, 90n);
  assert.throws(() =>
    shipmentValue(shipment, {
      ...conversion,
      rateDate: "2026-01-02",
      numerator: 92n,
    }),
  );
});

it("requires receiving site cost authority and a positive rate", () => {
  assert.throws(() => shipmentValue(shipment));
  assert.throws(() =>
    shipmentValue(shipment, { ...conversion, siteId: "west" }),
  );
  assert.throws(() =>
    shipmentValue(shipment, { ...conversion, canManageCost: false }),
  );
  assert.throws(() =>
    shipmentValue(shipment, { ...conversion, denominator: 0n }),
  );
});

it("conserves the exact same-currency amount without conversion", () => {
  const local = {
    ...shipment,
    receivingCurrency: "USD",
    originalValue: 12345n,
  };
  assert.equal(shipmentValue(local).convertedValue, local.originalValue);
  assert.throws(() => shipmentValue(local, conversion));
});
