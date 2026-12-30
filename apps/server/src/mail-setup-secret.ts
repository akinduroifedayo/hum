import { openValue, sealValue } from "./sealed-value.ts";

export function sealMailPassword(
  key: Buffer,
  siteId: string,
  password: string,
): string {
  return sealValue(key, `hum-mail:${siteId}`, password);
}

export function openMailPassword(
  key: Buffer,
  siteId: string,
  stored: string,
): string {
  return openValue(key, `hum-mail:${siteId}`, stored);
}

export function sealMailPayload(
  key: Buffer,
  siteId: string,
  deliveryId: string,
  payload: string,
): string {
  return sealMailPassword(key, `${siteId}:delivery:${deliveryId}`, payload);
}

export function openMailPayload(
  key: Buffer,
  siteId: string,
  deliveryId: string,
  ciphertext: string,
): string {
  return openMailPassword(key, `${siteId}:delivery:${deliveryId}`, ciphertext);
}
