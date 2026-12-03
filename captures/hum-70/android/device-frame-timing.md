# Hum #70 Android navigation timing

Probe compared PR #212 at `7573e5b81058ab5564d1659be77b6ad2dba14577` with a local trial, `fc3086c989784da6ee7fe46f34dd4bf2ed2d9a65`, that kept the tree mounted between tab visits. Both ran minified production JavaScript in Expo Go on the same Pixel 7 API 35 emulator. The warm large site contained 10,000 assets and the control contained nine.

Android video timestamps measure from the first frame after touch release to the first frame containing the populated view. Each cell reports the median and range of six observations in milliseconds.

| Build and site | Assets tree | Location contents | Asset detail |
| --- | ---: | ---: | ---: |
| PR head, 10,000 assets | 42 (16–66) | 33 (17–50) | 50 (16–121) |
| PR head, nine assets | 18 (0–50) | 17 (0–32) | 25 (0–49) |
| Trial, 10,000 assets | 18 (0–45) | 41 (16–80) | 36 (33–67) |
| Trial, nine assets | 34 (16–86) | 17 (15–50) | 25 (16–34) |

A 0 ms sample means the populated view appeared in the first frame showing touch release. The tap held the target for about 100 ms to make the input visible in the recording. The first matching frame bounds the response at the recorded frame cadence. [All timed frames](device-frame-timing/timings.csv) · [PR frame strip](device-frame-timing/baseline-large-2-root-frames.png) · [PR capture](device-frame-timing/baseline-large-2.mp4) · [Trial frame strip](device-frame-timing/trial-large-1-root-frames.png)

The host-clock test included sending the tap and returning a screenshot over ADB. Its 680 ms median upper bound for Assets measures a longer interval. The device recording showed quick navigation after release with the existing PR. The trial traded faster large-site Assets entry for slower location entry and small-site Assets entry, so the shipping branch keeps the existing implementation. The installed-release and physical-device timings remain unverified. [Earlier host-clock measurements](android-qa-7573e5b.md)
