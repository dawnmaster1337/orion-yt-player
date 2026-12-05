# CLAUDE.md — ytao-orion

Violentmonkey userscript that turns mobile YouTube into an audio-only, ad-free, Shorts-free, battery-friendly player inside the **Orion browser on iPhone** (WebKit). One file: `src/youtube-audio-only-orion.user.js` (~2,500 lines, v1.7.6).

The owner uses it daily on an iPhone 16 Pro / 17 Pro class phone (402×874 pt, @3x, OLED). He's terse, wants evidence rather than guesses, and expects research before claims. He installs builds himself, by opening the `.user.js` in Violentmonkey or importing the zip.

## Golden rules (each one was learned the hard way)

1. **You can't run the real target.** There's no Orion or iOS WebKit here, and the Chrome/jsdom mocks don't contain YouTube's player. Anything that depends on real device or YouTube behaviour is *unverified* until the owner confirms it. Say so. Don't write "fixed" for device behaviour you only reproduced in a mock.
2. **When a device bug isn't obvious, ship diagnostics, not guesses.** The Details panel (tap the pill → Details) is the feedback channel. Add a line or timeline entry that shows *why*, ask the owner for a screenshot, then fix. v1.7.0–1.7.5 burned five releases guessing; v1.7.3's timeline and v1.7.5's `barwhy` found both real causes in one round each.
3. **Never cover or intercept YouTube's player before playback has started.** Mobile YouTube creates the media element only when its own play button is tapped. An overlay over the player strip makes the video unstartable.
4. **The playing element may be `<audio>`, not `<video>`, and may sit outside `#movie_player`.** This happens with the audio-only device flags (L1). Always use the payload's `getVideo()`, never `querySelector('video')`. Media events from other elements, like feed previews, must be ignored. See `isPlayerVideo()`.
5. **Two JS realms.** `ytaoPayload(w, cfg)` runs in the page realm. In content mode it's stringified and injected via `GM_addElement`, so it must be **self-contained**: no references to userscript-scope things (`settings`, `toast()`, `GM_*`). The realms talk only through `data-ytao-*` attributes on `<html>` (`setAttr`/`attr`) and shared DOM elements.
6. **YouTube enforces Trusted Types:** no `innerHTML` in page-realm code. Build DOM with `createElement`/`createElementNS`/`textContent`.
7. **WebKit quirks:**
   - A `transform` on an outer `<svg>` is ignored; put it on the `<path>`.
   - `play()` needs a user gesture. Act on `touchend`, and run your input handlers in the **window capture phase**, because YouTube's document-level handlers swallow taps.
   - Only `ManagedMediaSource` exists; there's no `MediaSource`.
8. **Orion's bottom toolbar (~96–120 pt) draws over the page,** and `visualViewport` may not report it. Floating UI keeps a 96 pt guard, and important buttons go at the *top* of sheets (see `visibleBox()`/`placePanel()`).
9. **Performance budget:**
   - one 1.5 s tick (`onTick`); work is skipped while the page is hidden;
   - MutationObservers are debounced;
   - the feed JSON filter costs about 4 ms per 600 items (`perf.js`);
   - no new polling loops, no layout reads in hot paths.

   Data, battery and smoothness are the point of the script.
10. **The owner's standing preferences:**
    - no Shorts anywhere, ever — not suggested, not reminded;
    - dates as DD/MM/YYYY;
    - minimal data and battery use;
    - tap targets ≥ 44 pt;
    - every feature is toggleable from the Violentmonkey menu.

## Workflow

```bash
cd tests/jsdom && npm ci && cd ../..                  # once
pip install playwright && python3 -m playwright install chromium   # once (or PW_CHANNEL=chrome to use Google Chrome)
scripts/test.sh                 # full suite: 17 jsdom harness runs + Playwright checks; must print ALL GREEN
SKIP_BROWSER=1 scripts/test.sh  # jsdom only (seconds)
scripts/build-zip.sh            # dist/ytao-orion-v<ver>-violentmonkey.zip
```

**Release checklist:**
1. Bump `@version`. Use a patch bump for fixes and a minor bump for features. Keep `@name` and `@namespace` unchanged: Violentmonkey matches on those to *replace* the installed script instead of adding a duplicate.
2. Add a `CHANGELOG.md` entry.
3. Run `scripts/test.sh` until it prints ALL GREEN. When behaviour changes on purpose, update the expectations in `tests/jsdom/harness*.js` and `tests/browser/check.py`.
4. Run `scripts/build-zip.sh`.
5. Give the owner the `.user.js`, plus the zip if he asks. Tell him plainly which parts are verified only in mocks.

**When the owner reports a device bug:**
1. Read his screenshot carefully. The Details box usually holds the answer.
2. If the cause isn't certain, add instrumentation to Details first.
3. Reproduce the suspected condition in a Playwright mock (see `bar_test_novideo.py` / `bar_test_audio.py` for the pattern).
4. Fix, add that mock to `check.py`, and ship.

## Architecture (search for these section headers in the source)

```
// ==UserScript== header           @match m./www.youtube.com, @run-at document-start, @inject-into auto, grants
Settings                           DEFAULTS (all toggles), GM_getValue/SetValue under key 'settings'
PAGE PAYLOAD  ytaoPayload(w,cfg)   page realm, self-contained
  helpers                          getPlayer(), getVideo() (video OR audio!), currentVid(), setAttr(), raf fallback
  L1: strict player config         ytcfg.set hook: deviceIsAudioOnly + audio-only experiment flags
  anti "Continue watching?"        youThereData
  Player-response pruning          ad keys (uBO uAssets), format selection (tuneFormats), feed walk: Shorts/members/clutter
                                   hooks: JSON.parse, Response.json, XHR, ytInitialData/ytInitialPlayerResponse setters
  initial player response          early live detection -> bypass (live falls back to video)
  L2 + L3: MediaSource patching    isTypeSupported/canPlayType 144p clamp, fake video SourceBuffer (MMS + MS)
  Background play                  visibility spoof, pause guard (unless user intent), auto-resume, Media Session
  Keep-alive                       inactivity pause prevention
  Ad auto-skip                     event-driven + SSAP stats poll; inAd flag
  Always-expanded description      renders description from player response, linkified
  Exact upload dates               DD/MM/YYYY; IntersectionObserver + cached lookups
  Per-video housekeeping           avState/updateAvAttrs -> data-ytao-av/strip/compact; fixPlayerGap (spacer detection)
  Auto-unmute                      first trusted tap per video
  Audio controls bar               (v1.7) own fixed overlay over the compact strip: scrubber, prev/±N s/play/next,
                                   tracklist from description timestamps, diagnostics (evlog, bardbg, barwhy)
  onTick                           1.5 s housekeeping
Inject payload                     direct call (page realm) or GM_addElement(script) (content realm)
CSS                                base pill/panel/diag/toast; iPhone pass (safe areas, 44 pt, bottom sheet,
                                   compact player --ytao-ph, OLED); feed ads; Shorts; grid; controls bar
Helpers shared by menu + pill      reloadKeepTime, toggle, cycle, diagText (the Details text)
Layout                             Shorts sweep/redirect, members sweep, multi-column grid, OLED detection
SponsorBlock                       userscript realm, GM_xmlhttpRequest, sha256 hash-prefix API
Violentmonkey menu                 one command per setting
Floating button + panel            pill (tap = panel, long-press = Details, drag = move); ROWS = panel rows;
                                   instant (reload) / batched (Apply) / live (no reload) settings
```

**Cross-realm attributes on `<html>`:**
- Payload → userscript: `data-ytao-{realm, av, strip, compact, ad, afmt, pruned, skipped, tuned, clamp, fake, src, mse, hidden, blocked, resumes, members, shortsdata, clutter, datesfetched, bypass, evlog, bardbg, barwhy, …}`.
- Userscript → payload: `data-ytao-skip`, `data-ytao-sbmute`.
- Layout tags: `data-ytao-card/hide/grid/oled/spacer/spacerpad/bar`.

**YouTube mweb DOM it relies on** (expect breakage here when YouTube ships changes):
- player: `#player-container-id` / `.player-container`, which becomes `.sticky-player` (fixed at top 48);
- `#movie_player`;
- cards: `ytm-media-item`;
- watch page: `ytm-slim-video-information-renderer`, `ytm-slim-video-action-bar-renderer`.

## Tests

- `tests/jsdom/harness*.js`: fast functional tests in a simulated iPhone environment (ManagedMediaSource only, Media Session, visibility). Each one prints `== N passed, M failed`.
  - `harness.js`: core audio-only and background play, page and content realm.
  - `harness2.js`: ads, quality, SponsorBlock.
  - `harness3.js`: Shorts and grid.
  - `harness4.js`: description and pill.
  - `harness5.js`: panel and video cap.
  - `harness6.js`: members-only and dates.
  - `perf.js`: the cost of the feed filter.
- `tests/browser/*.py`: real Chromium at 402×874 with touch, loading a hand-built mock of the mweb watch page. `check.py` runs them and asserts.
  - `iphone_test.py`: layout, gap, OLED, pill, sheet, auto-unmute.
  - `iphone_test_ovf.py`: horizontal overflow.
  - `bar_test.py`: every control, plus a page that swallows taps.
  - `bar_test_novideo.py` and `bar_test_audio.py`: the two real-device failure modes above.
- `render*.py`: ad-hoc before/after screenshots. Not part of the suite.
- **Limits:** the mocks reproduce the DOM and event behaviour, not YouTube's player logic or iOS media policy. Treat a green suite as necessary, not sufficient.

## Open work

See `BACKLOG.md`. Version history is in `CHANGELOG.md`. Git tags `v1.1.0` … `v1.7.6` hold earlier versions for bisecting.
