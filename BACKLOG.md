# Backlog / open items (as of v1.7.10, 13/12/2026)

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

## Playlist stalls on a locked phone — OPEN, cause on the phone not confirmed
Reports: a tester on 06/12/2026 (next track kept the old title at 0:00 and played only after unlock; Bluetooth), the owner on 11/12/2026 (still happens, mostly with car Bluetooth, looks like it's still playing). No Details screenshot yet. v1.7.10 is the build to test; the plan is in `HANDOFF.md`.

**Reading Details → "Locked screen":**

| Timeline shows | Means | Fix direction |
|---|---|---|
| `button: pause` shortly before the stall | The car, headphones or lock screen sent a pause | Look at the order of events. Decide whether a pause right after `ended` should be ignored |
| `autoplay on open stopped` after the first track | The 1.7.9 bug is back | `sawTap` / `openVid` in the Auto-unmute section |
| `no script timer ran for N s` + `did NOT start until unlock` | iOS suspended the page in the silent gap | Bridge on. If it was already on, see "Untried" |
| `play() rejected: NotAllowedError` | iOS refused to start audio in the background | Same as the row above |
| `player switched to a NEW <…> element` before the refusal | The new element never got permission from a tap | Keep or prime the element YouTube switches to |
| Timers ran, but no `loadstart`/`playing`; `N frame jobs were waiting` | YouTube's scheduler waits for animation frames that a locked phone never gives | Run held frame callbacks from a ~1 s timer while really hidden |
| `loadstart`, then `error`/`stalled` | Network or decoder failure in the background | Look at the error code |

**Research, 11/12/2026.** A subagent read WebKit's source. Nobody has re-checked it, it wasn't tested on a device, and we don't know which WebKit revision the owner's iOS runs.
- When an `<audio>` element ends and nothing else is playing, WebKit deactivates the audio session at once ([MediaSessionManagerCocoa.mm](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/platform/audio/cocoa/MediaSessionManagerCocoa.mm), `sessionWillEndPlayback`). Audio mode plays through `<audio>`. iOS refuses to activate a non-mixable session from the background ([Apple forum](https://developer.apple.com/forums/thread/748239)). **This is the leading theory.**
- Grace timers: the audio category drops after 2 s, and the process keeps its "audible" hold for 10 s.
- "Audible" means playing, unmuted and with an audio track. WebKit doesn't look at the samples, so silence counts. That is why Bridge might work.
- On iOS, `<video>` with sound and Web Audio are paused in the background; `<audio>` isn't. Don't build the bridge on an AudioContext.
- Lock-screen and car buttons run as a user gesture.
- Coming in a later WebKit ([a09645c](https://github.com/WebKit/WebKit/commit/a09645c2ee47c1aa9191f8fba1a0c60ce3cdc10e)): a hidden page needs a gesture to start audible playback, unless another element is already playing audio or a track ended less than 10 s ago.
- Same symptom elsewhere: [Brave on iOS](https://community.brave.app/t/youtube-not-playing-next-song-or-failing-to-play-song-when-iphone-screen-is-locked/650864), [WebKit 261554](https://bugs.webkit.org/show_bug.cgi?id=261554), [Orion 12181](https://orionfeedback.org/d/12181-auto-play-next-video-on-youtube-broken-ios) (stalls on an ad between tracks).
- Not found: a published, working example of silent-audio bridging on a locked iPhone, or evidence that cars send "pause" when audio goes quiet.

**Untried, in order:**
1. While locked, call `player.nextVideo()` about 1 s before the end, so `ended` never happens. Loading can outlast the 2 s grace timer, so combine it with Bridge.
2. Run held `requestAnimationFrame` jobs on a timer while really hidden.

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
