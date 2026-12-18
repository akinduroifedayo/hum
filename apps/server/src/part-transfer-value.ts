type Shipment = {
  receivingSiteId: string;
  shipmentDate: string;
  originalCurrency: string;
  receivingCurrency: string;
  originalValue: bigint;
};

type Conversion = {
  siteId: string;
  canManageCost: boolean;
  rateDate: string;
  numerator: bigint;
  denominator: bigint;
};

// Both amounts are in four-decimal site money units. Convert the entire shipment once.
export function shipmentValue(shipment: Shipment, conversion?: Conversion) {
  if (shipment.originalValue < 0n) throw new RangeError("originalValue");
  if (shipment.originalCurrency === shipment.receivingCurrency) {
    if (conversion) throw new RangeError("unexpected conversion");
    return { ...shipment, rate: null, convertedValue: shipment.originalValue };
  }
  if (
    !conversion?.canManageCost ||
    conversion.siteId !== shipment.receivingSiteId
  ) {
    throw new Error("receiving site cost permission required");
  }
  const { numerator, denominator, rateDate } = conversion;
  if (
    numerator <= 0n ||
    denominator <= 0n ||
    rateDate !== shipment.shipmentDate
  ) {
    throw new RangeError("shipment rate");
  }
  const convertedValue =
    (shipment.originalValue * numerator + denominator / 2n) / denominator;
  return {
    ...shipment,
    rate: { numerator, denominator, rateDate },
    convertedValue,
  };
}
