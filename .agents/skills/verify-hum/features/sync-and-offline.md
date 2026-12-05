# Sync and offline

Phones queue changes locally and upload them on reconnect. A second client can verify exactly what reached Hum.

## Sub-features

Cache site records, save without signal, retain queued work across app restarts and reconcile it with the server after reconnect.

## How to get to it (user POV)

iPhone and Pixel: Priya opens the [motor](assets.md) on the Assets tab. The sync pill describes the device's current progress. Use a signed-in web browser at the same D02 site as the independent observer.

## Driving it with the native controls and browser

Preconditions: first sign in online and wait for the motor, its current Model and a Synced pill. Use a disposable phone and a way to cut only its connection to the Hum server while keeping the installed app launchable.

1. Disconnect the phone. Change the motor's Model to `Verification offline` and save. Capture the local value and outstanding sync state. Reopen the app while still disconnected. Verify the same local Model persists. From web, verify the server still has the original value.
2. Reconnect, foreground Hum and wait for Synced. Reopen the record from web and confirm the new Model. Check [the asset audit receipt](assets.md) for a single matching edit. Restore the original value and verify both clients converge.

## Gotchas

A development pill preview changes presentation only. A real disconnect must keep the phone's queued edit off the server until reconnect. Check that the normal app bundle can start offline before attempting restart proof. Web asset edits need a connection.
