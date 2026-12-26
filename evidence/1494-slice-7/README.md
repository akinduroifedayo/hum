# #1494, slice 7: rules and an import that is undone

Never merge this branch. Every person, plant and record here is invented. Hum ran from a fresh copy of `6c45a0dde` on `claude/automation-1494-integration`, with its own database, the real API and the web page in Chromium. The rules ran from a script outside the repo, as nothing in Hum starts them yet (#1504).

An import brought in Coil press (AST-0005) with Coil pump under it. Coil pump was retired, so undoing the import on the Import page keeps both, hidden. Coil press is still in service. Drive Motor (AST-0001) was not imported. Right before the undo, both assets had a notice raised but not sent, and an event no rule had read.

| Picture | What it shows |
| --- | --- |
| 01, 02, 03 | Before: Coil press in `Show what it did`, in the choices and in the notices |
| 04 | The import undone, with the two assets it kept |
| 05, 11 | The rule that names Coil press says it was retired or removed. The first rule still counts all 5 of its runs |
| 06, 07 | `Show what it did` and the preview hold only Drive Motor |
| 08 | Coil press is no longer a choice |
| 09 | Coil press has left the notices. Drive Motor has its later ones too |
| 10 | The audit trail keeps Coil press's whole history, with the rule and its author |
