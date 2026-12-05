# YouTube Audio-Only + Background Play (Orion iOS)

A Violentmonkey userscript for the Orion browser on iPhone. It makes mobile YouTube:
- audio-only: the video stream is never downloaded;
- able to keep playing in the background and with the screen locked, with lock-screen controls;
- free of ads (pruned and auto-skipped), with SponsorBlock built in;
- free of Shorts;
- laid out as compact 3-column feeds;
- always showing the full description;
- dated with exact upload dates (DD/MM/YYYY);
- controllable from a large seek/skip bar while audio plays.

## Install
1. Install Violentmonkey in Orion.
2. Open `src/youtube-audio-only-orion.user.js` from the latest GitHub release in Orion, then tap **Install** (or **Reinstall** to update).
3. Or build the zip with `scripts/build-zip.sh`, then go to Violentmonkey → Settings → Backup → **Import from zip**.

Use the floating **Audio** button: tap it for the control panel, long-press for Details. Every feature can also be toggled in the Violentmonkey menu.

## Develop
See `CLAUDE.md`. Changes go through pull requests; CI runs `scripts/test.sh` on every PR. `main` holds builds confirmed on a real iPhone. Tagged releases carry the `.user.js` and the Violentmonkey zip.
