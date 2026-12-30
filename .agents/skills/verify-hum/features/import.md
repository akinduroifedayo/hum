# Import

An Admin imports CSV files and Excel workbooks into one site on the web. Open Ada’s `Manage` → `Import`. Other roles have no Import row. Use a fresh fixture site and the invented files in `apps/server/test/import-fixtures/`. Nothing is saved until confirmation.

## Source and ID confirmation (#1497)

1. As Admin choose a workbook with two location sheets using the same ID and Name headers and the same numbers for different places. Match the columns and choose Say where it’s from. Check neither radio is selected. Compare The same system (conflicting rows) with A different system (distinct records). Import the latter.
2. Load another file with those columns. Multiple systems fit, so Confirm stays disabled until one is selected. Choose the wrong system, then Change. Escape keeps the choice. Change to the right one and check the new preview. With just one fit, verify the suggestion still needs Confirm.
3. Rename ID to Tag and use entirely new numbers. Explicitly choose the earlier file. Check the ID column opens an unchecked question. Confirm and see the changes stays disabled until Space checks it. Verify the previous heading and its actual file and import when different from the chosen source. Try changing the source or ID and changing back. Each requires a fresh confirmation.
4. Preview must add only the new locations and leave missing ones alone. Check the batch count has not moved. Import separately, reopen the report and verify the chosen file and import. Repeat for assets and reselect the same export to verify no duplicates. A number in a different system must never refresh that system.
5. Repeat with a workbook. A known number on another page counts only under the same heading, kind and list. With no shared number in the whole list, confirm each renamed sheet separately. Leave a question open, rename the heading in a second Admin session and return. The old answer must not import. Choose again and verify the updated heading source. Check desktop and narrow, both themes and keyboard focus.

## Several files and a past import

1. At 1280 px, drop `atlas-location.csv`, `atlas-asset.csv`, `duplicate-assets.csv` and `plant-review.xlsx` together in that order. Confirm Locations, Assets and Assets. Leave People out as a sheet; *People* below covers it. Choose Assets to open Mixed.
2. Open each CSV by name. Map ID to Old system number and Name to Name. Match Parent Location on locations. On both asset files match Location Name, Parent Asset and Serial Number. Leave out the other columns using the decisions list.
3. Open Mixed. In the Select for Record kind choose What each row is. Check all four values start unchosen. Use only the keyboard to select Locations for Location, Assets for Asset, and Leave these records out for Meter and PM. Verify Confirm is disabled up to the last choice. Confirm for 4 records. On each tab for Mixed check just one data row appears. Map Name to Name, select Name under Old system number, and leave out the remaining columns independently on each tab.
4. When asked where the files are from, group the two asset CSVs with The same system. Check Whole import for 11 records, five new, two left out and four errors. Open the errors for Mixed and verify Resin tumbler has no location. Use Place assets to select Resin Annex from Mixed row 2. Check six new, two left out and three errors. A1 counts once, A2 names row 3 of both asset files, A3 has ambiguous parents and A4 depends on A3. Meter and PM each have a Left out count of one. Open each count for the source row and reason. Check the questions, summary and filters at 390 and 1280 px.
5. Verify the signed-in GET of `/api/sites/:siteId/imports` lists no new batch. Confirm Import 6 records once. Reopen Import 1 in Past imports. Compare the same counts, source rows and reasons. Download the errors and check both A2 rows plus A3 and A4.
6. Check the Asset register for Coil pump and Quench fan under Glintkiln Hall → Coil Bay, and Resin tumbler under Resin Annex. Read `/api/sites/:siteId/assets`, the batch at `/api/sites/:siteId/imports/:id` and `/api/sites/:siteId/audit?source=Import`. Verify six additions with Ada’s Admin role and the source names. The six new outcomes have kinds and record IDs. The three errors and two left-out rows have no record IDs.

## Excel and a mixed sheet

1. Make an invented workbook with a Machines sheet. Put Quay register in C1, leave row 2 empty, and put Place and Machine in A3 and B3. Rows 4 and 5 have Mica Yard in A and Shear and Punch respectively in B. Include an empty sheet and a separate sheet with more than 2,000 data rows. Verify both are refused by name and Machines is still available through confirmation. Repeat with 2,001 rows under names in row 1, and with a title, names and 2,000 rows, as a sheet and as a CSV file. Verify that Hum refuses each by name and never asks which row holds its column names. Drop this workbook alongside an old .xls file. Verify the advice to save as .xlsx or CSV and that Machines remains available.
2. At 390 px, verify no header is selected. Choose row 3 by keyboard and confirm it. Hum uses the first populated row automatically only when it is in the first ten rows, has at least two distinct nonempty labels all containing letters, and the next populated row has the same width. Labels must all be unique ignoring case. Change reopens the first ten rows. The two rows above row 3 stay out of the counts.
3. Choose Assets, then pick Locations in the Add another kind Select. Match Place to Locations → Name and Machine to Assets → Name. Leave the empty third column out. Under Old system number choose Place for locations and Machine for assets. Verify three new records, one location and two assets. Confirm once and verify both assets are under Mica Yard. Check both widths for clipped controls and page overflow.

## People (#1483)

On a new fixture database, as Ada at D02, save these invented files as `crew.csv` and `mixed.csv`:

```csv
Name,Email,Rate
Moss Bellweather,moss@example.test,31.50
Linden Croft,,0
Vexa Quillbeam,vexa@example.test,
Vexah Quillbeam,,32.50
Thorn Alder,nope,28
Ada Admin,ADA.ADMIN@example.test,99
```

```csv
Kind,ID,Name,Email,Rate,At,Unit
location,L1,Review shed,,,,
asset,A1,Review mill,,,L1,
part,P1,Review belt,,,,each
person,,Moss B,MOSS@example.test,,,
person,,Rush Tolliver,,9.25,,
```

1. Drop both. Answer People for `crew.csv` and What each row is for `mixed.csv`. Match Name, Email and Labour rate; people have no Old system number. Leave out the rest. Check that People counts 7 records from 8 rows: 5 new, 1 no change (Ada) and 1 error (Thorn Alder’s email). Moss is one person with both rows.
2. Open People. Under `All files`, check `1 pair may be the same person`. Select `Show them`, tick both with the keyboard and select `Merge`. The dialog shows each one's email, rate and row, and `Merge` stays off until a name is kept. Keep Vexah, check that the count falls by one, then select `Undo` beside the merge.
3. Try Ada with Linden Croft, then Moss with Vexa: each time Hum says why they can’t be merged.
4. `Import` stays off until `Confirm for 5 people`. A merge or a changed column asks again.
5. Import once. The report says 5 people came in Not invited. Nothing was sent. Ada’s row says No change, and her name, rate and audit trail are as before.
6. Select `Open People & roles` and invite Moss (`people-and-roles.md`, *Inviting people an import brought in*).
7. Back in Import 1, select `Undo Import 1`. The dialog says 4 people go and 1 stays. Undo, and check Moss under `Still in …` with `Invited or signed in since`, still able to sign in. The others are gone from People & roles.
8. Sign in as Mei, a Manager: no Import row, and every `/api/sites/:siteId/imports` route answers 403.

## Value review and saved matches (#1480)

After importing `atlas-location.csv`, choose this invented CSV as Assets. Match the first four columns to Old system number, Name, Location and Installed on. Leave out the last column.

```csv
ID,Name,Area,Date,Extra
X1,Fan,Coil,03/04/2026,
X2,Belt,Coil,31/02/2026,
X3,Pump,Out,17/04/2026,
X3,Pump,Out,17/04/2026,
```

1. Check that neither reading of 03/04/2026 is selected. Check that 17/04/2026 counts as one date that can only be day first. Pick 3 Apr and choose Confirm for 3 assets. Under Area, open Match values. Check that every value says Choose, never No match. Check that Coil has two records and Out has one. Use another value for Coil, enter Coil Bay and leave the Out records out.
2. Verify one new, one left out and one error. The error download keeps 31/02/2026. Confirm with Save these matches for next time ticked and name the set Coil equipment.
3. Open another file with those same headers and a single row `X4,Valve,Coil,04/05/2026,`. Check that its line says Uses “Coil equipment”, the first column identifies the asset and the values read Coil Bay and 4 May. Import without changing anything. Check that the dialog has no save controls and the request has no `save`.
4. Try the same layout with a new number and a new Area. Check that the column head says `1 value` and Import is disabled. Open Area from the decisions left, match the new value to Coil Bay and confirm. Choose Save as a new set and give it a different name.
5. Open the layout again. Check that both sets and None are offered before the kind question and nothing is chosen. Choose None and check that the old answers clear.
6. Open two files of that layout and one of another at once. Check that each file has its own line and its own answers. The dialog has one tick, and one name for each layout whose answers differ from its set. Give one a name that is used. Check that the message stands under that name and nothing was imported.
7. Save a file with a kind column as one set. Open another file of that layout with one new value in the kind column. Check that only the kind column is asked about, with the earlier choices filled in.
8. Back on Import, rename a set, then delete it after confirming. The batch and its records stay.
9. As Ada, open a file of a saved layout and change one value. As a second Admin, change and update the same set. Then confirm Ada's import with Update. Check that nothing is imported, the newer matches are unchanged, the dialog stays open and says so, and Save as a new set is chosen. Confirm it. Repeat with the set renamed, then deleted, then with the same change saved by both: there is nothing left to save and Import goes on.
10. Choose Save as a new set with a name in use, and confirm. Choose Not yet, put the original matches back, and open Import again. Check that the dialog has no name to give and Import works.
11. With two files, place an asset by hand and give a column's values answers. Confirm the same answers again, change the column to another field and back, and choose another saved set, None and the first set again. Check that the placement and every answer are there, and that no set or None shows answers given under another. In a second session rename, change or delete a set, then rename or delete it in the first. Check that the first stays on Import, the list shows the latest and focus is on its heading.
12. At 1280, 1024 and 768 px, open the values of the first, a middle and the last column. Check that the question never covers its own column. Go offline and check that its Confirm is off. Use the keyboard to choose a set and check that focus stays on the page.

## Photos and documents (#1485)

Make a folder with `front.png`, `guide.pdf`, two different `twice.pdf` in subfolders, `unused.pdf` and an empty `empty.pdf`. Put `lost.pdf` in a zip of its own. Use this invented CSV as Locations.

```csv
ID,Name,Files
K1,Kiln bay,front.png; guide.pdf
K2,Glaze bay,guide.pdf;https://old.example.test/files/2
K3,Mould store,lost.pdf
K4,Clay store,twice.pdf
K5,Packing bay,empty.pdf
```

1. On Import, use the keyboard to open Add photos and documents and choose the folder. Check that it counts 6 files. Open the CSV and match Files to Photos and documents. Check that Split at has nothing chosen and Confirm is disabled. Choose Semicolon and check the three real cells under it.
2. On Whole import, open every count: 3 matched, 1 not supplied, 1 not named, 1 name used twice, 1 link and 1 that Hum doesn't take. Choose Add them and pick the zip. Check that 4 are matched and nothing is missing. Check 390 px and 200% zoom.
3. Import. Check that the report has the same counts, also after it is opened again from Past imports. Download each document from its location and compare its bytes with the source file. Make a full export and find each file under `files/documents/`.
4. Add a note to one document, or a new version. Undo names it as what stops the import. On an import where nothing was touched, Undo says how many photos and documents go, and the documents are archived with their records.
5. Block one upload in the browser. Check that Import is off, and that both Send again and Go on without them work. Cancel the supply through the API, then import. Check that Hum says it no longer has the files, saves nothing, and imports after Send again.

6. On a fresh import of the same locations, change K3’s name in Hum. Import the CSV again from the same source with a new name for K1, the original names for K2 and K3, and `note.txt` on all three. Give K1 a second filename for the same bytes as `guide.pdf`. Supply both files. Verify one new document on K1. Expand `Files left out` in the preview and the saved report for the duplicate on K1 and the notes on unchanged K2 and skipped K3.
7. Undo the refresh. Verify K1’s original name and documents, K3’s edit and only the new document archived. Repeat with a note added to that new document before Undo and check that it blocks Undo.

The network log has no request to the old system's address. Hum keeps the files for an import for an hour after they were last used, on the server that took them. A restart drops them, and Send again brings them back.

## Parts and opening stock (#1482)

Use a site with no storeroom, and `atlas-part.csv`: P1 is 8 at 2.50, P2 is 4 at 0, P3 has 6 and no cost.

1. As Ada, choose the file and answer Parts. Match ID to Old system number, Name, Cost to Unit cost, Description and Quantity to Opening quantity. Leave out the rest. Verify `2 decisions left` and Import off.
2. Choose Decide the first one. `How are these parts counted?` starts on Choose, with focus on its title. Escape closes it. Choose Choose bins and verify that it says the site has no bins yet and offers only Leave these records out.
3. As Luis, add the storeroom Main store with bins A-01 and A-02. Start the file again as Ada. With the keyboard only, pick Use one unit, type `each` and press Enter. Decide the bins the same way: nothing is chosen at first, and both bins are listed. Choose Main store · A-01.
4. Verify `2 new parts come in.` and one error, `It has stock but no unit cost. If it cost nothing, write 0.` Choose Download the error rows and check that the file holds P3 with its own cells.
5. Import with Save these matches for next time ticked. On the report's Parts tab, press Enter on a code. The part opens with 8 on hand in A-01, and Opening balance under Activity.
6. Back on Import, open Import 1 and undo it. The dialog says the parts go with their opening stock. Verify that Parts is empty.
7. At 390 px, choose the same file. The saved unit is filled in and the bin is asked again, because bins belong to one site. Choose A-02 and import. Verify new codes and the same stock.
8. As Luis, issue one Coil seal to an asset. As Ada, choose Undo Import 2. Verify `Import 2 can’t be undone`, with `1 part movement` and the part under it, and stock still 7.
## Import proposals (#1486)

Give the fixture a loopback AI destination through `HUM_AI_CONFIG`, with a stand-in that keeps each request body and answers as *Import matching* in the README says. Count its data requests apart from its check requests: Start and each ask read AI settings, which checks the destination. Use a new file for each step, with a heading of its own, because saved matches and the asked `id` carry over.

### On the screen

1. With import matching off, open Import. Verify `Nothing is sent to an AI provider`. Import by hand. Verify no data request and no row in `import_proposal_set`.
2. Turn import matching on in AI settings. Open Import and verify `Data sent to …` with AI settings' own words. Choose a location file, a parts file with a unit, a cost and a quantity column, and a file with a kind column. Verify one data request, and `Import` disabled.
3. Confirm what each file holds. Verify the focus on the next question's title, then on `… decisions left`. Under the kind column say what the blank rows are.
4. Choose `Decide the first one`. Verify that only the unit, cost and quantity columns can have a proposal. Names, places, codes and descriptions are Can’t place, even when the stand-in names a field for each. Put `Remove power` in the last cell of a quantity column and verify that the column loses its proposal, in the first answer and after a reload. Answer one column with `C`, one with `E` and another field, and one with `R` and `Leave out`. Verify that `R` leaves the column undecided, that `Undo` brings the question back, and that Escape goes to the column's head. Verify that a heading Hum doesn't know, and a column of steps, say that you match them.
5. Import, pressing the button twice. Verify one batch, and one row in `import_proposal_decision` and one Audit trail entry for each proposal, under Ada.
   Then choose two files with the same bytes and different names, leave the first one out and import. Verify `rejected` rows for `f1…` and the answers you gave for `f2…`.
6. Open Import while matching is off, turn it on in another tab, then choose a file. Verify no data request. Do it the other way round. Verify `Import matching is off`, no data request, and that the import works by hand. With two destinations set up, hold the page's `POST .../imports/proposals`, pick the other one, then let it go. Verify `Nothing was sent` and no data request at either. Open Import again and choose the file. Verify the new name in `Data sent to …` and one data request, there only.
7. Make the stand-in slow. Turn matching off while it waits. Verify that no proposal shows. Make it answer 500. Verify `No proposals came back`, `Try again`, and the hand question. With two destinations set up, let a request be answered but drop its reply to the browser, pick the other destination, then choose `Try again`. Verify the stored proposals and no second data request at either. Do it again with a stand-in that drops the connection instead. Verify `No proposals came back` with `AI settings changed after you chose these files.`, never `Nothing was sent`, no `Try again`, and no data request at the other one until the files are chosen again.
8. Choose a file, wait for its proposals, reload and choose it again. Verify no second data request. Leave the page before importing. Verify no decision, entry or record.
9. Answer with a reason of 500 characters that holds markup and direction characters. Verify that it shows as plain text, marked AI, at 1280, 390 and 320 px.

### Ask Hum and the summary (#1498)

Make the stand-in answer `ask_hum` with `{ "facts": [...] }`: every id marked `required`, then some with a `reason`. Turn on Ask Hum and import matching. Use an asset file with a good row, a row whose location isn't in Hum and a row with no name, and a people file with one bad email.

1. Before choosing files, verify that the panel under `Data sent to …` also says what the summary and Ask Hum send, and that it doesn't with Ask Hum off. Choose the files. Open `Ask Hum` in the bar. Verify `This import` under its title, and no request yet. Ask `What is left for me to decide?` before and after saying what each file holds. Verify one request each time, the same decisions as the page's own list, and that a line opens its question.
2. Match the columns. Ask `Which rows have errors, and why?`. Verify the rows and reasons the sheet shows, and that a row opens its kind on `Errors`. Ask about one kind with none blocked. Verify that it doesn't say `No errors.`
3. Change a choice. Verify that every earlier answer is hidden with `Try again`, and no new request. Ask something else, such as whether a pump is safe. Verify that Hum says it can't answer and sends nothing.
4. Check every `ask_hum` body: the same bytes for the same question whatever the files hold, with no typed word, count, heading, name, file name or row.
5. Import. Verify one more request, `Summary` marked AI and `Written by Hum` above the counts, and that its rows open the report's lists. Undo. Verify that the summary is gone. Open an older import. Verify no summary and no request.
6. Answer 500. Verify `No answer came back.` with `Try again` in the window and on the report, one request for each press, and the counts under it. Turn Ask Hum off in another tab, then ask. Verify that nothing is sent. Open Import again. Verify that the button asks about the Backlog, or is gone with AI off, and that an import shows only its counts.
7. At 1280 px the window covers no column. At 1024 px it covers part of the sheet. At 390 px a line minimizes the window to show what it opened. Escape minimizes it and focus goes to `Ask Hum: This import`.
8. At 320 and 390 px, try one PM and a mix of PMs and work orders. Follow a work order answer, then repeat with Escape. Check that the minimized bar leaves the question and its buttons clear. Tap the centre of Import, then Not yet. Both should work without reopening Ask. Enlarge the text and tab through the columns, the bar and the actions. Each focused control should stay visible above or inside the footer.

### Values, asset types and hierarchy (#1495)

Use an asset file of more than 20 rows with an `ID` and an `Asset Name` column. Past row 20 put `PMP-204` Coolant pump, `PMP-204-MTR` Drive motor and `PMP-205` Pump motor. Make the stand-in answer `word:pump` with `asset_type:02`, `word:motor` with `asset_type:01` and `f1s1:parents` with `f1s1c1`.

1. Choose the file, confirm Assets, then answer the columns. Verify that no asset name or number is in the request body, and that `data.words` is `["motor","pump"]`. Under `Data sent to …`, verify `words on Hum’s own equipment list, such as “pump”, that Hum finds in asset names`. With the heading `Name` alone, or with `Wear gloves` as the last asset name, verify that `data.words` is empty. Verify that the questions then go on to `Name contains “pump” means Pump`, the motor rule and the hierarchy, with Import off until each has an answer.
2. Confirm pump. For motor choose Edit, change the words or the type, and confirm. Choose Undo and verify that the question is back. Verify that `PMP-205` then asks for one type, and that Import stays off until it has one.
3. On the hierarchy, verify each asset under its parent. Choose Edit, give one asset No parent, and confirm. With every asset given No parent, the Audit trail says the hierarchy was rejected, with the number of assets it was proposed for.
4. Import. Verify the types on rows past the 20th, the hierarchy, and that each default PM is Switched off. In the Audit trail verify `Asset type rule` and `Hierarchy` entries that name no asset.
5. Undo the import. Verify that the assets and their untouched default PMs are gone and the proposal entries stay. Import again, edit one default PM, and verify that it blocks Undo.
6. Use a parts file whose Unit column holds `PCS` and `EA`, with the stand-in answering `f1s1c2` and each value `unit:each`. Verify that the unit is asked with `Each` filled in and marked AI, and that Reject leaves the choice to you. In a PM file match a `Frequency` column that holds `Weekly` and `Monthly` to Interval (days) yourself. Verify that 7 may be proposed for Weekly, and that Monthly has nothing.
7. Add a last row whose Name is `Remove power` and choose the file again. Verify that Hum asks no type rule and no hierarchy, that both can still be set by hand on Whole import, that the asset comes in as `Remove power`, and that the Audit trail has no `Asset type rule` or `Hierarchy` entry for the import.
8. Turn import matching off. In the panel on Whole import set a type rule and the hierarchy by hand. Verify that neither is needed to import, and that no proposal entry is saved.

### By HTTP

Sign in as Ada and send the calls from her browser session. Each proposals request carries as `disclosure` the `import_disclosure` of `GET /api/sites/:siteId/ai`, read while matching is on. While matching is off that is `null`, so send any 64 hex digits.

1. Import matching is off until a site Admin switches it on, also after an upgrade and with site AI on. With it off, `POST /api/sites/:siteId/imports/proposals` with a CSV. Verify `by_hand`, `ai_off` and no request at the stand-in. Turn it on in AI settings.
2. Answer 500 once. Verify `try_again` with both offers. Send the same `id` again with a good answer, then once more. Verify the same answer and one more request, with no cell, file name or unlisted heading in its body, and that each proposal has the stand-in's `reason`. Switch import matching off and send that `id` again. Verify `by_hand`, `ai_off` and no request. Switch it on and send it once more. Verify the stored answer, still with no request. Send a new `id` with the page's current `disclosure` and no `sends`, as a page left open over an upgrade does. Verify `by_hand`, `changed` and no request.
3. Hang the stand-in and cancel the browser's request. Verify that the stand-in's connection closes.
4. Preview the file, then import it with a made-up `proposals` id. Verify 409 `proposals_mismatch` and no new batch. Verify 400 `bad_request` with a `proposal_files` that hasn’t one id for each file, and 409 `proposals_mismatch` with another file’s id. Import with the real id, and as `proposal_files` the `id` the answer gave each file you send, in their order, changing one match and leaving one out.
5. In the Audit trail, verify one entry for each proposal, such as `Import proposal rejected · Column “unit”`, under Ada, with the proposed field, the place in the files, the rows and the import's number. Verify that no entry names a cell or the model's reason.
   Then choose two files with the same bytes and different names, leave the first one out and import. Verify rejected rows for `f1…` and the answers you gave for `f2…`.

## Meters, PMs and safety text (#1484)

Use a fresh fixture site with `atlas-location.csv` and `atlas-asset.csv` imported, and this invented file. The second PM's Steps cell holds only three spaces.

```csv
ID,Title,Asset,Every,Last done,Steps,Procedure
PM1,Check guards,Quench fan,7,17/12/2026,"  1. Isolate & lock
2. Prove dead ",Keep the key
PM2,Grease bearings,Quench fan,30,17/12/2026,"   ",
```

1. As Ada, choose the file and answer PMs. Hum asks which system it’s from: choose the asset file’s. Match ID to Old system number, Title to Title, Asset to Asset, Every to Interval (days) and Last done to Last done on. Match Steps and Procedure yourself: Hum proposes nothing for them. A saved set for the same headings fills them in as it does any column, since a person matched them then.
2. Verify one new PM and one error. Open the error: it names Steps and shows the cell as it is. Download the error rows and check that the three spaces are still there. Verify the panel `PMs arrive Switched off`. Import and confirm.
3. On the report open the PM from `What to do next`. It is Switched off. As Luis, choose Switch on and verify the refusal: every imported safety procedure must be approved first. Work orders has no new one.
4. As a Supervisor, open each procedure under Instructions, compare it with the file character by character, spaces and line break included, and approve it. After the first, Switch on is still refused. After the last, the PM is still Switched off. Switch it on.
5. Add a PDF to one procedure with Upload new version. Verify that the PM stays On and that its row says v2 waits for approval. Open v2: the panel says that approving it switches the PM off. Approve it. Verify Switched off with `A replacement for an imported safety procedure was approved`, and no new work order until a person switches it on again. A work order made after that opens v2; one made before keeps v1.
6. Archive the procedure. The PM is Switched off at the next sweep, reading or raise, and Switch on is refused.
7. Undo a separate import of one meter and one PM on it: both go. Import them again, record a reading, and choose undo: `can’t be undone` names the reading and the meter, and nothing changes.
8. Choose `atlas-meter.csv` on its own and match its columns. Hum asks what the meters count, once for the file. Check steps 1 to 5 at 390 px too.
9. Choose a location, asset, part, people, meter and PM file together. Verify that the people are confirmed as their own step, and that the report counts all six kinds. Invite the person, then undo: the summary says the person stays, everything else goes, and the person is still in People & roles.
10. Give the PM file an `Assigned To`, a `Team` and an `Additional Workers` column. Hum has no field for them and proposes nothing. Leave them out, and verify that `Columns left out` names all three before the import and in its dialog. Nobody is added, and the PM is assigned to nobody.

### Phone reading area

Use an invented procedure with two different-length fields before a tab, plus leading, repeated and trailing tabs, CRLF line breaks, a long unbroken line, mixed-direction text, combining marks, a URL and literal HTML. On both an iPhone and an Android phone, open the waiting revision as a Supervisor, then approve it and open that exact issued revision as its assigned Technician with the phone offline. Check light and dark, default and larger system text, 1×, 1.5× and 4×, and Fit. The two short fields align at the same stop, longer lines wrap, literal HTML stays visible as text, and the URL stays plain. Select and copy across the rows and compare the pasted text (including tabs, with display line endings normalized). Read the same rows with VoiceOver or TalkBack. Verify renderer requests stay at zero in native network inspection and check that ordinary TXT still offers Download only. Keep separate evidence for each phone.

## Work orders (#1489)

Use a site that already has `atlas-location.csv` and `atlas-asset.csv`, then `atlas-work-order.csv`. Nobody is listed in a file of their own: the work orders name them.

1. As Ada, choose the file and answer Work orders. ID is the Old system number. Match Title, Status, Priority, Description, Due Date to Due, Estimated Hours, Category to Work type, Location Name, Assigned To, Asset Name, Completed By and Completed On. Leave out the rest.
2. Status, Priority and Work type open `Match values` with nothing chosen. Status offers only To plan, Planned, Closed and Leave these records out. Choose Signed off → Closed, Wrenching → To plan, Mystery → Leave these records out, Red → High, Routine → Normal, Break-fix → Corrective and Walkaround → Inspection.
3. Assigned To asks `Split at` with nothing chosen. Choose Semicolon and check that W2’s cell shows two names. Read both date columns day first.
4. A People tab appears once Hum has checked, though no file lists people. Verify Vexa and Vexah are two people, and Import stays off until `Confirm for 2 people`.
5. Import. Open W1 and W2: W1 is Closed on Quench fan. W2 is To plan with nobody assigned, because someone Not invited can’t be given work. Both names are in the history.
   On the web, check W1’s imported details for `Completed` on 30 Sep 2026 and `Closed` with `Not in the file`. Its asset history labels the day `Completed`. The status has no “since” tooltip for that day.
   On a phone, a Closed one shows only the days its file gave, with no time: `Completed …` when it has no closing day, `No closing date` when it has neither, and `Not in the file` beside each step it lacks. Neither its page nor its asset’s history shows the day it was imported. With no due day in the file, its row in `History` shows and announces no `Finish by`, as its page does.
6. Choose the file again: no change, and no import button.
7. Cancel W2, then undo the import. The dialog names the Cancelled work order that stays and the people it leads to. Undo, and check that W1 is gone and the kept ones are listed with why. On a phone that held them, once synced, both leave `Open` and `History`, and stay out after a relaunch with no signal. A page open on one closes with `This record is no longer available at this site.`
8. For another import, comment on one of its work orders. Undo is refused and names that order.

## One file, and undo

Use the invented files in `apps/server/test/import-fixtures/`. Their expected answers are in `cases.ts`. Preconditions: a new fixture database, because a second run of the same file finds its records already in Hum.

1. As Ada, open `Import` and choose `atlas-location.csv`. Answer `Locations`, then `Confirm`. Set `ID` to `Old system number`, `Name` to `Name` and `Parent Location` to `Parent location`. Choose the count of columns to decide, then `Leave out the other … columns`. Verify `2 records, all new.` under `Whole import`, then import and confirm.
2. Choose `Import the next file` and `atlas-asset.csv`. Answer `Assets`. Match `ID`, `Name`, `Location Name`, `Parent Asset` and `Serial Number`, and leave out the rest. Verify 3 new and 2 errors. Open `Errors`: A3's parent “Coil pump” could be A1 or A2, and A4 goes under A3. Choose `Download the error rows` and check that the file holds both rows, their reasons and their own cells.
3. Before confirming, verify that `GET /api/sites/:siteId/imports` lists only the first import and the Asset register has no new asset. Confirm, then verify that the list has one more batch with 3 new and 2 errors, and that the register finds `Quench fan` under Coil Bay with a QR label.
4. Choose the same asset file again. Verify 3 with no change, 2 errors and no import button.
5. In the Audit trail, verify that each new record's entry names the import, its file and Ada. Sign in as Priya and verify that `Manage` has no `Import`.
6. Open `Import 2` and choose `Undo Import 2`. Verify that the dialog says `3 assets go`, with `Keep it` before a red `Undo Import 2`. Choose `Keep it`. Verify that `Import 1` shows its undo off, with `Undo Import 2 first` beside it.
7. Create a work order on `Quench fan`, then choose `Undo Import 2` again. Verify the title `Import 2 can’t be undone`, `1 work order` with `On 1 imported asset`, the work order in the opened line, and `Close` as the only button. The register is unchanged.
8. Undo needs an import nothing depends on. Import one more small asset file, retire one of its child assets, and undo that import. Verify `Import 3 is undone.`, the Retired asset and its parent under `Still in …`, neither of them in the register, and the undo in the Audit trail under Ada and the file. Verify the past list says who undid it.
9. A kept asset still holds up an earlier import. Import one location, then one asset in it. Retire that asset, undo the asset import, then choose undo on the location import. Verify that it can’t be undone, with `1 asset` and `On 1 imported location`. The opened line has the asset under `Still in …, hidden from everyday lists`, with `Retired` as the reason. Verify that the location's page doesn't list the asset.
10. Undo several kinds at once. Repeat the four-file import above on a new fixture, retire `Resin tumbler`, then choose undo. Verify `From 4 files.`, `2 locations go`, `2 assets go`, `1 Retired asset stays` and `1 location stays`. Undo it. Verify that the report names both under `Still in …`, that neither the Asset register nor the location picker lists them, and that choosing the Mixed sheet again refuses both.

## Limits and caveats

The combined file bytes must fit 5 MB. The set can contain up to 2,000 populated data rows after headers and 200 columns per source. One sheet can hold up to 2,001 populated rows, titles and column names included, because a title can look just like a record. So 2,000 records fit only with no title above them. Past that Hum refuses the sheet by name and says to take out titles or split it. Up to 2,001 the Admin can choose any of the first ten rows, and the file's line says how many rows above were left alone. Excel dates use UTC. Numeric display padding is not stored text. Formulas are never evaluated. A missing cached result and an Excel error cell both appear blank. A chart-only sheet can prevent reading the workbook. Save the data sheets as CSV in that case. The old system’s primary user and contractors have no field for a work order: leave those columns out.

## Gotchas

The column heads sit in a sheet that scrolls sideways, and an open field list closes on scroll: bring the column into view first. The preview runs by itself once every column has a choice. If someone changes the site after the preview, confirming saves nothing and shows new counts. The error file starts a cell with `'` when a spreadsheet would read it as a formula. Undo goes newest first at a site, whatever kind each import held. A Cancelled work order still blocks it, unless the same import brought that order in.

## Undo a refresh (#1506)

Use a fresh site. Import location L1 (Yard) and assets A1 (Pump) and A2 (Fan) in L1. Use the IDs as old system numbers throughout. Open each report from Past imports. Compare the dialog with GET `/api/sites/:siteId/imports/:id/undo` and the final report with GET `/api/sites/:siteId/imports/:id`.

1. Import the two assets again as Pump II and Fan II. Open Undo with Enter. Check that two refreshed records go back to their old values. Escape, reopen and confirm by keyboard. Reopen the report and check the count, no claim that everything is gone and no Undo. Verify Pump and Fan in the register.
2. Repeat with A3 (Press) added. While the dialog is open change A1 to North pump in Hum. Confirm and check that the changed plan asks again. One asset goes, one record goes back and one stays because it changed in Hum. Verify the code and North pump. Interrupt the confirmation request, retry and verify the same digest, one undo, Press gone, Fan back and North pump unchanged. Check the reopened report at 390 px in light and dark, with no horizontal page scroll.
3. Start with two fresh assets B1 (Coil pump) and B2 (Coil fan) in Yard. A1 was edited and would be skipped. Import a new location L2 (Bay) together with B1 and B2 now in L2. Edit B1 in Hum. Check that undo is blocked. Expand the asset line with the keyboard and check its count, code and edited name, Close only and nothing changed. Both assets remain in Bay. Move B1 back to Yard and retry. Check the new plan before confirming.
4. Restore a real synthetic PostgreSQL backup following the README, including the new sync identity before starting Hum. Open pre-export reports with only additions, only refreshes and both. Check the latest and older reports, also after a new import. Each pending report has `before_restore: true`, no Undo or later-import link and the exact restore line from DESIGN.md. Opening it sends no undo plan request. GET of its plan returns `unavailable` with the marker and confirmation returns 409 with that same plan. Reopen an already undone report and check its result instead.
5. For two new imports after the restore check the ordinary newer-first link and undo the latest. For a refresh whose live record is missing, check that the plan has no restore marker and the page says only `Import N can’t be undone`. An older response without a marker never establishes a restore.

Compare with *Refresh and undo wording* in DESIGN.md (#1506, approved by Ife). Check both number forms before and after undo, removal counts, the separate hidden Retired and linked records, the dependency introduction and the exact mixed asset and location note.
