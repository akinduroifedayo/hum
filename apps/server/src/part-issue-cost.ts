// Costs use the site's four-decimal money units. Null means no price history.
export function issuePrice(average: bigint | null, preferred: bigint | null) {
  const price = average ?? preferred;
  if (price !== null && price < 0n) throw new RangeError("price");
  return { unitCost: price ?? 0n, noCost: price === null };
}

// Apportion cumulative credit so splitting a return cannot create rounding gains.
function amount(unitCost: bigint, millis: bigint) {
  return (unitCost * millis + 500n) / 1000n;
}

export function returnCost(
  issue: ReturnType<typeof issuePrice> & {
    issuedMillis: bigint;
    returnedMillis: bigint;
  },
  returnMillis: bigint,
  currentAverage: bigint,
) {
  const before = issue.returnedMillis;
  const after = before + returnMillis;
  if (before < 0n || returnMillis <= 0n || after > issue.issuedMillis) {
    throw new RangeError("return quantity");
  }
  if (currentAverage < 0n || issue.unitCost < 0n) throw new RangeError("price");
  const receiptUnitCost = issue.noCost ? currentAverage : issue.unitCost;
  const credit = issue.noCost
    ? 0n
    : amount(issue.unitCost, after) - amount(issue.unitCost, before);
  const receiptValue = issue.noCost
    ? amount(receiptUnitCost, returnMillis)
    : credit;
  return {
    receiptUnitCost,
    receiptValue,
    credit,
    variance: credit - receiptValue,
  };
}
