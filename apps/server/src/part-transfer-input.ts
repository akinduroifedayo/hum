import { isIsoDate } from "@hum/session";

export function isTransferObject(
  value: unknown,
): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_QUANTITY = 99_999_999_999.999;

export const transferActions = {
  dispatch_part_transfer: "dispatchPartTransfers",
  receive_part_transfer: "receivePartTransfers",
} as const;

export function transferId(value: unknown) {
  return typeof value === "string" && UUID.test(value)
    ? value.toLowerCase()
    : null;
}

function quantity(value: unknown) {
  if (
    typeof value !== "number" ||
    Math.abs(value) > MAX_QUANTITY ||
    !Number.isFinite(value) ||
    Number(value.toFixed(3)) !== value
  )
    return null;
  return value;
}

export function transferTime(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT/.test(value) ||
    !isIsoDate(value.slice(0, 10))
  )
    return null;
  const time = new Date(value);
  return Number.isFinite(+time) ? time : null;
}

export function transferRate(value: unknown) {
  if (typeof value !== "string" || !/^\d{1,12}(\.\d{1,8})?$/.test(value))
    return null;
  const [whole, fractional = ""] = value.split(".");
  const numerator = BigInt(whole + fractional.padEnd(8, "0"));
  return numerator > 0n ? numerator : null;
}

export function parseTransferCommand(value: unknown) {
  if (!isTransferObject(value)) return null;
  if (
    value.kind === "dispatch_part_transfer" &&
    Object.keys(value).length ===
      (Object.hasOwn(value, "serial_numbers") ? 7 : 6)
  ) {
    const source = transferId(value.source_part_bin_id);
    const destination = transferId(value.destination_site_id);
    const bin = transferId(value.destination_bin_id);
    const units = quantity(value.quantity);
    const expected = quantity(value.source_on_hand);
    let serials: string[] | undefined;
    if (Object.hasOwn(value, "serial_numbers")) {
      const input = value.serial_numbers;
      if (
        !Array.isArray(input) ||
        input.length !== units ||
        !input.every(
          (serial): serial is string =>
            typeof serial === "string" &&
            serial.length > 0 &&
            serial.length <= 120 &&
            serial === serial.trim(),
        ) ||
        new Set(input).size !== input.length
      )
        return null;
      serials = [...input].sort();
    }
    if (
      source &&
      destination &&
      bin &&
      units !== null &&
      units > 0 &&
      expected !== null
    )
      return {
        kind: value.kind,
        source,
        destination,
        bin,
        units,
        expected,
        ...(serials && { serials }),
      } as const;
  }
  if (
    value.kind === "receive_part_transfer" &&
    Object.keys(value).length === 2
  ) {
    const expected = quantity(value.destination_on_hand);
    if (expected !== null) return { kind: value.kind, expected } as const;
  }
  return null;
}

export type TransferCommand = NonNullable<
  ReturnType<typeof parseTransferCommand>
>;
