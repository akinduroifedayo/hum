# QR labels

An asset or location label carries a permanent record link and a human-readable code. Hum can print a single label or a batch.

## Sub-features

Preview label sizes and copies, download or share a PDF, scan a Hum QR code, or find a saved record by typing its code.

## How to get to it (user POV)

Web: open the [motor](assets.md), then `Print QR label` in the toolbar or the Details QR card. On iPhone and Pixel open the same record's label actions, or open `Scan QR label` in the shell.

## Driving it with the browser and native controls

Preconditions: Priya signed in, the motor synced and the server reachable to download a web PDF.

1. On web open `Print QR label`, select a single copy, inspect the motor's name and AST code in the preview, then choose `Download PDF`. Retain the PDF and inspect the actual page for the same name, code and QR. A preview alone does not establish that the PDF downloaded.
2. To check the phone scanner on a camera-capable target, present that PDF's QR to `Scan QR label`. Verify `Opened from QR scan` and the motor's code. For the typed journey on either emulator, choose `Type code`, enter the displayed AST code and select the matching result. Expect the same motor and `Opened from saved record`. Capture each entry point attempted.

## Gotchas

The scanner checks that the QR belongs to the phone's configured Hum server. For a web PDF scanned by phone, configure the same reachable server address as the installation's `HUM_PUBLIC_URL` before printing. The typed journey uses the phone's saved records. A simulator without camera input cannot prove optical scanning. Report that entry as unverified. An OS share or print dialog proves a handoff only.
