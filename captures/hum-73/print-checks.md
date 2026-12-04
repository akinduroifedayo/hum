# Hum #73 print evidence

The files use synthetic assets and locations. The browser compared the same records on main and on PR head `01869da35e50e77f1750b5521ad18dd4c61e64f0`. The fixture’s move and audit checks changed its activity history between captures. The renderer samples stayed the same. Both browser downloads and all after screenshots were re-captured on this PR head.

| File | Page size | Pages | QR codes decoded |
|---|---|---:|---:|
| [Small](small.pdf) | 50 × 25 mm | 1 | 1 |
| [Standard](standard.pdf) | 50 × 75 mm | 2 | 2 |
| [Avery 5163](office-letter.pdf) | US Letter | 2 | 11 |
| [Avery L7173](office-a4.pdf) | A4 | 2 | 11 |
| [Web download, Letter](browser-letter.pdf) | US Letter | 1 | 3 |
| [Web download, A4](browser-a4.pdf) | A4 | 1 | 3 |

Poppler checked the page dimensions and rasterized the PDFs at 203 dpi for thermal sizes and 300 dpi for office sheets. Apple's Vision QR reader decoded the rasterized pages. The resulting links identified the expected asset, location, and queued asset. Text extraction from the queued label showed its name and no assigned code.

The exact-head browser run opened Edit without submitting at desktop and phone width, saved a rename, and opened the renamed record using its original QR URL. In the batch picker, a 45-character name wrapped to three lines with its code and copies stepper still visible.

The browser issued the print PDF and opened the print frame. Disconnecting the browser disabled Print and Download PDF and kept all three labels selected. Both actions became available again after reconnecting.

The sync harness confirmed that a refused create resolves to Needs review on the creating phone, online and offline. Other sessions get the same neutral unknown response for the label.

Physical printing, camera decoding at arm's length, and offline opening on iOS and Android still need device checks.
