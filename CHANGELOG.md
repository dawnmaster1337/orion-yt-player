# Changelog

Entries before 1.6 are reconstructed from the development chat. Git tags hold the exact files for 1.1.0, 1.2.1, 1.4.0, 1.5.1, 1.6.0 and 1.7.6.

## 1.7.9
- **New: no autoplay when a watch page opens** (default on; panel row "Autoplay on open", and in the Violentmonkey menu). Until your first tap on the page, the script pauses YouTube's own start, so nothing plays or downloads until you press play, and your tap gives sound. Videos you pick afterwards, and the next track in a playlist or Up next (including on a locked phone), still play by themselves; YouTube's own Autoplay switch still decides whether the next video starts. Details: "Autoplay on open".
- **Fix (when Autoplay on open is On):** a fresh page load autoplayed with no sound until you paused and played again. iOS lets a page autoplay only muted, and the script used to wait for your first tap to unmute. Now, until your first tap on the page, it unmutes the moment a muted autoplay starts. If iOS allows sound, it keeps playing with sound. If not, WebKit pauses it ("becomes un-muted without a user gesture, playback will pause"), and your first tap on play starts with sound. After your first tap, muted videos are left to the first-tap unmute, so a mute you chose is never undone, and a muted next track on a locked phone isn't paused. Part of the Auto-unmute setting.
- **Fix:** if you muted with YouTube's own button, your next tap anywhere unmuted it again. A tap while a video plays with sound now uses up that video's one automatic unmute, so a mute you choose afterwards sticks.
- **Fix:** opening the panel from the pill could also open Details (or press whatever row sat under the pill). The tap's own follow-up click at the same spot is now ignored. Found when the new row made the sheet taller.
- Details: "Auto-unmute: … last muted autoplay" shows how each video started (with sound / muted, and what happened).
- Tests: harness8 autoplay-stop / autoplay-sound / autoplay-paused / autoplay-off, autoplay_test.py (real Chromium media element). Independent review folded in. Unverified on device: Chromium doesn't pause on unmute, so the paused path is mocked.

## 1.7.8
Diagnostics for a tester's report (06/12/2026): with the phone locked, a playlist's next track kept the old title at 0:00 and only played after unlock. Device behaviour unconfirmed.
- **Details → "Locked screen"** (clock time): lock and unlock, the player's media events while locked (ended, emptied, loadstart, loadedmetadata, playing, waiting, stalled, error), the page moving to a new video id, lock-screen title changes, gaps where no script timer ran (page suspended), and animation-frame jobs held until unlock. The first line is a verdict for the last locked track change: started while locked (and how long after the previous ended) or did NOT start until unlock.
- Findings so far: YouTube's scheduler (`scheduler.js`) runs its jobs on `requestAnimationFrame` whenever `document.hidden` is false, so with the visibility spoof its jobs wait until unlock (iOS fires no frames on a locked screen). In Chromium with an emulated lock this did not block the track change (`tests/live/live_locked_playlist.py`: next track started 6 s after the end, the same gap as with the page visible). The leading suspect on iOS is that WebKit keeps a backgrounded page running only while it is audible (WebKit bug 173932), and the next track loads over a silent gap.
- Tests: harness8 (lock-stall, lock-ok, lock-quiet); `tests/live/live_locked_playlist.py` replays the tester's case on real YouTube.
- **One-time reinstall:** `@namespace` is now `https://github.com/dawnmaster1337/orion-yt-player` (the project's home), so Violentmonkey treats 1.7.8 as a new script. Delete the old "YouTube Audio-Only + Background Play" entry once and set your settings again (they're stored per script). Later versions replace this one normally.

## 1.7.7
Adversarial review + checks against live m.youtube.com (05/12/2026). Device behaviour is unconfirmed until the owner tries it.
- **Fix:** OLED black turned light-theme pages black with black text. YouTube now sets `darker-dark-theme` in both themes; the theme is read from the text colour.
- **Fix:** SponsorBlock never skipped in Audio mode (it only listened to `<video>`; Audio mode plays through `<audio>`). Inline previews are ignored.
- **Fix:** the controls bar could swallow the tap that unmutes a muted autoplay; any bar tap now unmutes once per video (Auto-unmute setting).
- **Fix:** exact dates no longer rewrite titles containing "… ago", skip playlists/mixes and cards without a relative date, and fetch only the date fields (about 60x less data per card).
- **Battery:** nothing reads layout or writes the page while the screen is locked; our own UI no longer re-triggers the page-wide layout pass every second; the date cache is no longer rewritten every 5 s.
- The player element with a source wins over an empty placeholder (`getVideo`, Apply keeps your place with `<audio>`); bar time follows the player clock.
- Lock-screen state, position and auto-resume follow only the player's own element, not feed previews. Artwork uses `hqdefault` only (maxres 404s).
- Old description removed straight away on in-page navigation; pulled-up layout undone in landscape; Apply drops an old `t=`; live-stream reload waits until the page is visible.
- Shorts sent as normal watch links (`"style":"SHORTS"`) are filtered; video ids are validated before use in CSS/artwork; SponsorBlock uses a 5-character hash prefix (API docs 29/11/2026).
- Panel hint now says changes take effect on the next page load (it claimed "next video").
- Tests: OLED, SponsorBlock-on-audio, field mask, media choice, unsafe id (harness7, oled_test, bar_test_media_choice); `tests/live/` probes for real YouTube.

## 1.7.6
- **Fix:** the controls bar never appeared. With the audio-only flags, mobile YouTube plays through an `<audio>` element outside the player. `getVideo()` and `isPlayerVideo()` now accept it, and feed previews and other videos are still ignored. Confirmed working on device.

## 1.7.5
- Details now says why the bar is hidden (`barwhy`: not compact, ad, landscape, no video, not started, handed back…). Player-video detection widened.

## 1.7.4
- **Fix:** the bar covered YouTube's player before the media element existed, so the video couldn't start. Mobile YouTube creates the element only after its own play button is tapped. The bar now shows only once the player's own media has played, and hands the strip back to YouTube if a play fails.

## 1.7.3
- Diagnostics: a timeline of media events and play()/pause() callers under Details.

## 1.7.2
- The bar was rebuilt as a fixed overlay outside YouTube's DOM. Input is handled at the window capture phase and acts on `touchend`, and play() runs inside the gesture. Fallback toast added.

## 1.7.1
- Taps act on touchend. The forward icon was mirrored with a path transform (WebKit ignores a transform on an outer `<svg>`). The bar is deferred until playing.

## 1.7.0
- **Audio controls bar:** a large seek bar plus ⏮ / −N s / ▶ / +N s / ⏭ on the slim Audio-mode strip.
  - Tracks come from timestamps in the description.
  - "Skip buttons" panel row: 10, 15 or 30 s.
  - Menu toggles: ⏯ and ⏩.

## 1.6.1
- The panel's Apply button moved into a sticky header, because Orion's bottom toolbar hid it. Sheet placement now follows the viewport, with a 96 pt guard.

## 1.6.0 — iPhone 16 Pro / 17 Pro pass
1. Compact player in Audio mode. The gap below it is closed via spacer detection.
2. 44 pt tap targets.
3. The panel became a bottom sheet with swipe-down to close.
4. Landscape safe areas.
5. Grid readability: zoom .82, 6 px gaps.
6. OLED black in dark theme.
7. Auto-unmute on first tap.

## 1.5.x
- Members-only videos hidden (data plus page sweep). Exact upload dates as DD/MM/YYYY.
- 1.5.1: smaller ⋮ menu buttons on cards; they no longer overlay the sticky player.

## 1.4.0
- The pill expands into a control panel: Audio/Video mode, audio quality, video-quality cap, SponsorBlock, lock-screen buttons. No trailing ellipsis on the pill.

## 1.2.x – 1.3
- No Shorts anywhere: data pruning, page sweep, /shorts/ redirect.
- 3-column home and subscription feeds; card text layout fixed so titles show more characters.
- Declutter shelves. Always-expanded description. Performance work.

## 1.1.0
- Audio quality options, ad pruning and auto-skip (including SSAP), feed ad cleanup, built-in SponsorBlock.

## 1.0
- Audio-only on iPhone WebKit (ManagedMediaSource), in four layers.
- Background and screen-locked play, Media Session controls.
- Floating button, Violentmonkey menu.
- Live streams fall back to video.
