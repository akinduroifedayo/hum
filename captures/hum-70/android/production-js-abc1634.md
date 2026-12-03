# Hum #70 Android timing with production JavaScript

The warm **Inbox → Assets** transition still left Inbox on screen briefly after the Assets tap. In all five runs per transition, the selected Assets tab or destination header and populated content first appeared in the same sampled frame. Sampling can miss a short gap between them.

PR #212 source `abc163411d03eaf38bec9ec4c255e2b271383e50`, Pixel 7 API 35 emulator, Expo Go 58.0.6, portrait at 100% text. Metro ran with `--no-dev --minify`. The Expo manifest advertised `dev=false&minify=true`. The Android Hermes bundle fetched successfully and contained the fixture API address. Expo Go launched the bundle and opened the warmed views. The existing local database held 10,000 live assets with distinct codes, including 1,000 typed pumps and 9,000 children. The phone showed the 10,000 count and Pump 0001’s code and nameplate. [Fixture readback](abc1634-load-readback.txt)

| Warm transition | Header or selected tab, ms | Populated content, ms | Median upper bound |
| --- | --- | --- | --- |
| Inbox → Assets and Load Test Bay count | 795, 593, 568, 524, 606 | 795, 593, 568, 524, 606 | 593 ms |
| Assets → Load Test Bay and first pump row | 499, 423, 510, 455, 355 | 499, 423, 510, 455, 355 | 455 ms |
| Load Test Bay → Pump 0001 and nameplate | 345, 492, 464, 354, 433 | 345, 492, 464, 354, 433 | 433 ms |

Each number is a conservative upper bound from the start of the host tap call to the return of the first matching screenshot. The capture median during the five rounds was 146 ms. There were no failed captures or missed transitions. The capture returned the previous Inbox view while the Assets press was visible. Frame capture and host tap overhead limit the timing precision. The prior development run used three cycles, and this run used five. These runs do not establish a speed difference or measure an installed release build or physical handset.

[First-frame IDs and raw bounds](production-timing/production-bounds.csv) · [Assets frames](production-timing/production-root-contact.png) · [Location frames](production-timing/production-location-contact.png) · [Detail frames](production-timing/production-detail-contact.png) · [Tap timestamps](production-timing/production-taps.json) · [Capture timestamps](production-timing/production-frames.jsonl)

I restored 200% text, removed the Android port forwards and stopped the dedicated emulator, Metro, API, web and PostgreSQL processes. The seeded Android emulator and database remain on Expansion. The source archive and feature checkout were untouched. Raw captures, test logs and the auxiliary recording remain alongside the archive.
