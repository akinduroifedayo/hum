import { vendorCopy } from "./part-vendor-copy.ts";

export const vendorFields = [
  { key: "name", label: vendorCopy.vendorName, maxLength: 200 },
  { key: "contact_name", label: vendorCopy.contactName, maxLength: 200 },
  { key: "contact_email", label: vendorCopy.contactEmail, maxLength: 320 },
  { key: "contact_phone", label: vendorCopy.contactPhone, maxLength: 60 },
  { key: "website", label: vendorCopy.website, maxLength: 500 },
  { key: "notes", label: vendorCopy.notes, maxLength: 2000 },
] as const;

export function vendorTermFields(currency: string) {
  return [
    {
      key: "pack_unit",
      label: vendorCopy.packLabel,
      maxLength: 60,
      inputMode: "text",
    },
    {
      key: "pack_size",
      label: vendorCopy.packSize,
      maxLength: 10,
      inputMode: "numeric",
    },
    {
      key: "last_price",
      label: vendorCopy.priceCurrency(currency),
      maxLength: 13,
      inputMode: "decimal",
    },
    {
      key: "lead_time_days",
      label: vendorCopy.leadDays,
      maxLength: 4,
      inputMode: "numeric",
    },
    {
      key: "vendor_part_number",
      label: vendorCopy.vendorNumber,
      maxLength: 120,
      inputMode: "text",
    },
  ] as const;
}

export function vendorFieldError(field: string) {
  switch (field) {
    case "name":
      return vendorCopy.invalidName;
    case "pack_size":
      return vendorCopy.invalidSize;
    case "last_price":
      return vendorCopy.invalidPrice;
    case "lead_time_days":
      return vendorCopy.invalidLead;
    default:
      return vendorCopy.saveFailed;
  }
}
