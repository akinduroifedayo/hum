# Native visual recheck, PR 1778 at 6ae922a2f831ad7f19a4a13595bcaaeb1a98c0f2

iPhone PASS. Android PASS. iPhone simulator and Pixel 7 emulator, light, default text size (Android 411 dp). Invented data only.

Checked on this head, after the PR 1771 merge: Audit trail with coverage exception and inspection finding entries side by side, Entry for both kinds, machine Activity, and Entry opened from Activity.

- `*-v01-audit.mp4`: Audit trail and its entries
- `*-v02-activity.mp4`: Entry, machine, Activity, Entry

Reused from 58fd5b8f (evidence commit c01ddc3132ecd6a72245d73a7daa8753d7bfab64): largest text and the technician view. The phone code for these screens did not change between the two heads.

The accessibility trees were inspected. No screen reader was run: VoiceOver and TalkBack speech stay on the milestone replay list.
