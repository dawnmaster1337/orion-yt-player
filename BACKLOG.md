# Backlog / open items (as of v1.7.8, 06/12/2026)

## Verify on device (owner)
- **Details → "Video element" / "Now playing"** said "no video yet" even while audio played. Fixed in v1.7.6 by making `getVideo()` accept the `<audio>` element, but the owner hasn't confirmed it. Other features that read the element should benefit too, also unconfirmed:
  - auto-unmute;
  - the lock-screen seek fallback;
  - the Media Session position;
  - avState.
- **Audio controls bar** works on device as of v1.7.6. These are untested on the phone:
  - scrubbing by drag;
  - previous/next track on DJ sets with a tracklist;
  - the 15/30 s skip setting;
  - landscape (where the bar should hide).

## Playlist stalls on a locked phone (tester report 06/12/2026) — 1.7.8 ships diagnostics
Symptom: next track kept the old title at 0:00 and played only after unlock (Bluetooth audio, playlist).
Ask the tester to reproduce on 1.7.8, then unlock and screenshot Details → "Locked screen". Read it as:
- "no script timer ran for N s" + "did NOT start until unlock": iOS suspended the page during the silent gap between tracks (WebKit keeps a background page alive only while it is audible, bug 173932). Fix direction: keep the page audible across the gap, e.g. ask the player for the next track a moment before the end, or bridge the load with a primed silent `<audio>`/AudioContext. Test whether "silent" counts as audible.
- timers kept running but no `loadstart`/`playing` for the new video: something waits on YouTube's scheduler, which uses `requestAnimationFrame` because of the visibility spoof ("N frame jobs were waiting"). Fix direction: while really hidden, run held frame callbacks from a ~1 s timer (what YouTube's scheduler would do if it knew it was hidden).
- `loadstart` then `error`/`stalled`: a network or decoder failure in the background; look at the code.

## Verify on device after 1.7.7 (owner)
- Phone in **light** mode: watch page and feeds readable (was black on black).
- A video with sponsor segments: SponsorBlock toast appears and skips in Audio mode.
- Muted autoplay of the next video: one tap on the bar's play button unmutes.
- Locked-screen listening: battery feels the same or better; lock-screen controls and artwork still work.

## Risks found 05/12/2026, not acted on
- **Orion corrupts quotes in stored scripts** after an app relaunch (`''` becomes `''''` or `'`), so the whole script fails with a syntax error. Open: violentmonkey/violentmonkey#2363; iPad report #2497 (Apr 2026). The script has ~117 `''` literals. If the owner ever sees the script die after a relaunch, this is why: reinstall, and consider a build step that rewrites `''` to `""`/`String()`.
- **Bar above YouTube's own sheets** (z-index 2147482000): a full-height comments/description sheet or search overlay may sit under the bar's top band. Unverified; check on device, then hide the bar while such a sheet is open.
- **Violentmonkey menu captions go stale** after a change from the panel (registered once per load).
- **Non-passive window touch listeners** for the bar on every m.youtube.com page; harmless if YouTube has its own (likely). Measure before changing.
- **SSAP (server-stitched) ads on mweb:** detection relies on `getStatsForNerds`, which mweb lacks; mweb also has stitched-ad flags. Needs a device report showing an ad that plays through.
- **Next with no tracklist** asks YouTube for the next video; if that is a live stream, the page reloads in video mode (by design, seen live 05/12/2026).

## Cleanup
- **Bar diagnostics:** the instrumentation added in v1.7.3 wraps `HTMLMediaElement.prototype.play`/`pause` to log callers, and runs whenever the bar is on. It's cheap and useful, but it is a global patch. Consider gating it behind a `debug` setting or a menu toggle once things have been stable for a while.
- **Details box:** it's getting long. Consider collapsing the timeline section.

## Ideas offered, not yet requested
- **Ad-free player request:** uBO (www) and NouTube (m.youtube.com) set `params`/`pp` to an ad-free value on `/player` and `get_watch` requests (NouTube `lib/no-ad-request.ts`). Unverified that YouTube honours it.
- **Lock-screen tracks:** make the lock-screen ⏮ ⏭ buttons jump between tracklist entries, not between videos, when a description tracklist exists. Reuse `loadChapters()`/`chapIdx()` from the bar module.
- **YouTube's own chapters:** use the chapter data from the player response or engagement panel (`macroMarkersListRenderer`) when the description has no timestamps.

## Known cosmetic
- On the watch page the metadata row (channel · likes · views · date) is cut off ("ZA… more") by YouTube's own single-line layout.

## Constraints to remember
- The bar is mobile-only (`m.youtube.com`), portrait-only, Audio mode only, and only shows after playback starts. It hides during ads.
- The Orion toolbar guard is a 96 pt heuristic (`TOOLBAR_GUARD`). If the owner reports the sheet hidden behind the toolbar again, measure it with a Details line before changing anything.
