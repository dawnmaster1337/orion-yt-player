# Backlog / open items (as of v1.7.6, 05/12/2026)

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

## Cleanup
- **Bar diagnostics:** the instrumentation added in v1.7.3 wraps `HTMLMediaElement.prototype.play`/`pause` to log callers, and runs whenever the bar is on. It's cheap and useful, but it is a global patch. Consider gating it behind a `debug` setting or a menu toggle once things have been stable for a while.
- **Details box:** it's getting long. Consider collapsing the timeline section.

## Ideas offered, not yet requested
- **Lock-screen tracks:** make the lock-screen ⏮ ⏭ buttons jump between tracklist entries, not between videos, when a description tracklist exists. Reuse `loadChapters()`/`chapIdx()` from the bar module.
- **YouTube's own chapters:** use the chapter data from the player response or engagement panel (`macroMarkersListRenderer`) when the description has no timestamps.

## Known cosmetic
- On the watch page the metadata row (channel · likes · views · date) is cut off ("ZA… more") by YouTube's own single-line layout.

## Constraints to remember
- The bar is mobile-only (`m.youtube.com`), portrait-only, Audio mode only, and only shows after playback starts. It hides during ads.
- The Orion toolbar guard is a 96 pt heuristic (`TOOLBAR_GUARD`). If the owner reports the sheet hidden behind the toolbar again, measure it with a Details line before changing anything.
