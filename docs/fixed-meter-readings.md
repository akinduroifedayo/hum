# Signed meter readings from a fixed integration

A site Admin reviews the actual device, its deterministic mapping to a single
meter, and custody of the device signing key. The device must keep its Ed25519
private key and sign only readings it produces with that reviewed mapping.
Hum verifies possession of that key and the signed data. Physical accuracy
and custody remain the responsibility of the operator who reviewed the device.

## Approve an operation

As a site Admin, send `POST /api/sites/:siteId/fixed-reading-approvals`
(OP-674) with:

- `agent_id` of an integration service account with permission to record
  readings at the site.
- `meter_id` of the single target at that site.
- `source_revision` and `mapping_revision` from the reviewed configuration.
  Each accepts 1 to 120 ASCII letters, digits, or characters from `_.:/-`.
- `public_key` in DER SubjectPublicKeyInfo form, encoded as unpadded base64url.
- `minimum` and `maximum` as inclusive finite numbers in the meter's unit.

Hum returns `approval_id` and `key`. Pass `key.key` to the integration once as
its bearer credential. Give the reviewed device the approval context and
`key.id` for signing. Keep the bearer credential and the private signing key
under separate custody. Hum stores the public key and a hash of the bearer
credential.

## Submit a reading

Sign the UTF-8 JSON serialization of this array, with no added whitespace.
Use JSON.stringify number and string encoding, lowercase UUIDs, and
UTC millisecond timestamps in the format produced by `Date.toISOString()`.

```js
[
  "hum.fixed-meter-reading.v1",
  approvalId, siteId, agentId, keyId, meterId,
  sourceRevision, mappingRevision, minimum, maximum,
  eventId, value, recordedAt
]
```

Send `approval_id`, `event_id`, `value`, `recorded_at`, and `signature` to
`POST /api/sites/:siteId/meters/:id/readings` using the dedicated credential
(OP-676). The signature is unpadded base64url. Set `X-Hum-Request-Id` to
`event_id`. An MCP caller uses `submit_fixed_meter_reading`, supplies
`site_id` and `meter_id` alongside the same body fields, and sets `call_id` to
`event_id`. A valid repeat returns the existing reading. A reused event with
different signed data is refused.

Hum checks the approval, credential, current permissions, meter, value range,
and proof even on a repeat. Use
`DELETE /api/sites/:siteId/fixed-reading-approvals/:id` (OP-675) to revoke it.
Changes to the Hum role assignment or meter invalidate the approval. Revoke
and approve again when the device, key custody, rules, or mapping changes.
The device must stop signing with an old configuration when it changes.
After restoring Hum, use its existing integration controls to take the account
out of read-only mode before creating a fresh approval.

Once an integration has a fixed reading approval at the site, its ordinary
reading submissions go to human review, including after revocation. Other
integrations retain their existing contracts until the outside-write migration
in #1807. Manual readings still work with site AI disabled.
