# Changelog

Entries before 1.6 are reconstructed from the development chat. Git tags hold the exact files for 1.1.0, 1.2.1, 1.4.0, 1.5.1, 1.6.0 and 1.7.6.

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
