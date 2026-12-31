# Cases for the direct job on iPhone (#1734)

All in `apps/mobile/test/stop-handoff-1734.test.ts` unless named. "Ways" are the nine stop routes (Records with a stop alone or among several, and the asset page; each already linked, just linked from 5 jobs, just linked from 12) and Records' own rows (alone, among several). "Events" are the last `onDismiss` prompt, held and never sent.

| Case | Runs over |
| --- | --- |
| The job is drawn under the sheets at the tap, once, with a double tap. Nothing is presented. A late event changes nothing. Its title has focus. | 11 ways × 3 events × Reduce Motion on and off |
| Back doesn't answer while a sheet leaves. Then it returns to Records or the asset page, with rows and scroll in place and focus on the row. The same row opens the job again. | the same 66 |
| The job leaves the phone during or after the handoff: it closes, Records with it, nothing opens later, no hidden window. | the same 66, twice each |
| Pressed while Link's list is still going, short and long. | 2 routes × 2 lists × 3 events |
| Pressed as restart, correct or unlink closes. | 3 forms × 3 events |
| Refresh, a recheck, `closeRecords`, during and after. | 3 × 2 × 3 events |
| Site change, lost access or sign-out (all clear the job and the records), during and after. | 2 × 3 events |
| The job's own sheet can't be pressed while a sheet leaves, and opens after. A pressed notification is dropped while it is up. | 3 events |
| Sheets slide, or fade with Reduce Motion. The job does neither. | both |
| **Assumption, not a guarantee:** with touches let through, Records or the job's sheet is refused and stays hidden. | 1 |
| Only a page from a sheet, on iPhone, is drawn in the app. Combined records and the asset page's own link keep the window. | 4 |
| Android: the job is in its own window, in the same order and tree as before. | the older Android tests |
| A rejection counts as seen from the first touch, not before. | `approval-visible-1523.test.ts` |
