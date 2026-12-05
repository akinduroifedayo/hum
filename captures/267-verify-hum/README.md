# Hum #267 cold verification

**PASS+NOTES** on PR head `96c164c60c5f4ce62dde615bb5db4f99a23a0940`, based on `1c26d1abbe4a2adcde53393bce773bb11c2fd44e`. A fresh verifier used the checked-in skill to launch a seeded Hum, pass the health check, and run the mapped Assets journey on each surface.

Priya Nair signed in as Planner at Dallas Plant 02, found Drive Motor M-304 (AST-0001) by tree and search, edited Model, reopened the asset, confirmed the before and after values in Activity and the server audit, and restored Model to blank.

| Surface | Activity frame | Edit and restore audit IDs |
| --- | --- | --- |
| Web, embedded browser | [Web](web-activity.png) | 69, 71 |
| iPhone 17 Simulator, iOS 27.2 Release | [iPhone](iphone-activity.png) | 73, 74 |
| Pixel 7 Emulator, Android 15 Debug APK with release-mode JavaScript | [Pixel](pixel-activity.png) | 76, 77 |

The iPhone's built and installed Hermes bundles shared SHA-256 `36cd955bfbda84481d37314bd211edeefa60a4273597280490bd1e5f37bb0d4f`. The Pixel's built and installed APKs matched, and its served and loaded JavaScript shared SHA-256 `077c4f2836197a7bc25942e8410f87f9950171453b8e9d3d32bbcfc863e6131d`.

Lint, type checks, build, tests, helper syntax, and diff checks passed. The verifier checked all 13 feature links and the four repository gate rules. [Audit entries](audit-entries.json), [source receipt](source.json), [teardown](teardown.txt).

Notes: The first web clear removed only one character, creating intermediate audit entry 70 before the successful restore. The independent Expo iOS export generated a distinct hash from the installed Xcode bundle. The Pixel used a free console port within the emulator's documented range. The live proof covers Assets on virtual phones and the browser.
