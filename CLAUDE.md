# CLAUDE.md — ytao-orion

**Resuming work? Read `HANDOFF.md` first:** current state, what's waiting on the owner, new-machine setup.

Violentmonkey userscript that turns mobile YouTube into an audio-only, ad-free, Shorts-free, battery-friendly player inside the **Orion browser on iPhone** (WebKit). One file: `src/youtube-audio-only-orion.user.js` (~3,000 lines; `main` is v1.7.9, v1.7.10 is in a PR).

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
    - every feature is toggleable from the Violentmonkey menu;
    - speed through parallel subagents for independent work (research, tests, live probes), without losing quality;
    - commands run through the CLI rather than asking him to click through web pages;
    - he tests every build on his phone before a merge. "Seems good" or similar is the go-ahead, and "merge + release" means all of step 6 in the release checklist.
11. **Nothing that identifies the owner goes into the repo:** no real name, email, local username, home path, key or token in tracked files, commits, PRs or release notes. Call him "the owner". Check the diff for these before every commit and push.

## Workflow

```bash
cd tests/jsdom && npm ci && cd ../..                  # once
uv venv .venv && uv pip install --python .venv/bin/python playwright && .venv/bin/python -m playwright install chromium   # once
PATH="$PWD/.venv/bin:$PATH" scripts/test.sh   # full suite: 34 jsdom harness runs + Playwright checks; must print ALL GREEN
SKIP_BROWSER=1 scripts/test.sh  # jsdom only (seconds)
scripts/build-zip.sh            # dist/ytao-orion-v<ver>-violentmonkey.zip
.venv/bin/python tests/live/live_probe.py src/youtube-audio-only-orion.user.js --engine chromium      # REAL m.youtube.com, needs network
.venv/bin/python tests/live/live_scenarios.py src/youtube-audio-only-orion.user.js --engine chromium  # theme, ads, Shorts, DJ set, SPA, dates (~6 min)
.venv/bin/python tests/live/live_locked_playlist.py src/youtube-audio-only-orion.user.js  # playlist track change under an emulated phone lock (~1 min)
```

The live scripts load today's YouTube with an iPhone user agent (Chromium; Playwright's WebKit lacks system libraries on this host). They answer "does the DOM/data still match?", not iOS media behaviour. Run them before a release and whenever the owner reports a layout break.

## GitHub (all development happens here)

The home of the project is a **public** GitHub repo (`git remote get-url origin`; private until 15/12/2026). Nothing lives only on a local disk. Everything pushed is public at once, so rule 11 applies to every push, PR body, comment and release note.
- **`main` = builds the owner has confirmed on his phone.** Every change goes on a branch (`fix/…`, `feat/…`, `diag/…`) and reaches `main` through a pull request. Merge only after the owner says the build works on device (or for docs/tests-only changes). Commit and push only when the owner asks.
- **CI** (`.github/workflows/test.yml`) runs `scripts/test.sh` on every push to `main` and on every PR. It is green only in mocks, so the PR description must say what's verified on device and what isn't.
- **Releases** (`.github/workflows/release.yml`): after the merge, tag `vX.Y.Z` (it must equal `@version`) and push the tag. CI creates a GitHub release with the `.user.js` and the zip attached, using the notes from `CHANGELOG.md`. Tags `v1.1.0`…`v1.7.6` predate the repo.
- **Accounts:** a machine may have several GitHub logins, and the active `gh` account may not be the repo owner (`gh auth status` shows this). If so, don't switch it. Prefix `gh` with the owner's token: `GH_TOKEN="$(gh auth token --user "$(git remote get-url origin | cut -d/ -f4)")" gh pr create …`. `git push` then needs a repo-local credential helper in `.git/config` that calls `gh auth token --user <owner>`. `.git/config` isn't cloned, so set this up again on a new machine. With one login, `gh auth setup-git` is enough.
- **Merge from the CLI, not GitHub's merge button:** `git switch main && git merge --ff-only <branch> && git push`, which closes the PR as merged. A merge made on GitHub writes a commit with the account's timezone and email; a fast-forward writes none. Rebase the branch onto `main` first if it isn't a fast-forward.
- **Commit in UTC:** `TZ=UTC git commit …`, so commit times don't carry the local timezone. Commit metadata stays `Claude <noreply@anthropic.com>` (repo-local `user.name`/`user.email`; set them after every fresh clone, or the commit carries the machine's own identity).
- **Builds for testing before merge:** hand the owner the branch's `.user.js`, either as a file or as its raw link (`https://raw.githubusercontent.com/<owner>/<repo>/<branch>/src/youtube-audio-only-orion.user.js`, no login needed), which Violentmonkey installs directly. Don't tag unconfirmed builds.

**Release checklist:**
1. Work on a branch. Bump `@version`: a patch bump for fixes, a minor bump for features. Keep `@name` and `@namespace` unchanged: Violentmonkey matches on those to *replace* the installed script instead of adding a duplicate. (1.7.8 changed `@namespace` once, to the repo URL.)
2. Add a `CHANGELOG.md` entry.
3. Run `scripts/test.sh` until it prints ALL GREEN. When behaviour changes on purpose, update the expectations in `tests/jsdom/harness*.js` and `tests/browser/check.py`.
4. Run `scripts/build-zip.sh`.
5. Push the branch and open a PR, which runs CI. Give the owner the `.user.js`, plus the zip if he asks. Tell him plainly which parts are verified only in mocks.
6. After the owner confirms on device: merge, then tag `vX.Y.Z` and push the tag to publish the release.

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
  Locked-screen diagnostics        (v1.7.8, extended 1.7.10) `ld` timeline + verdict -> data-ytao-lockdiag
  Gap bridge                       (v1.7.10, experimental, off) detached silent looping <audio> while locked; its element
                                   is in `ownMedia` so the pause guard lets us stop it, and stays out of the DOM so
                                   getVideo() never finds it
  Keep-alive                       inactivity pause prevention
  Ad auto-skip                     event-driven + SSAP stats poll; inAd flag
  Always-expanded description      renders description from player response, linkified
  Exact upload dates               DD/MM/YYYY; IntersectionObserver + cached lookups
  Per-video housekeeping           avState/updateAvAttrs -> data-ytao-av/strip/compact; fixPlayerGap (spacer detection)
  Auto-unmute                      no autoplay on open (noAutoplay), unmute muted autoplay before the first tap,
                                   then first trusted tap per video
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
- Payload → userscript: `data-ytao-{realm, av, strip, compact, ad, afmt, pruned, skipped, tuned, clamp, fake, src, mse, hidden, blocked, resumes, members, shortsdata, clutter, datesfetched, bypass, evlog, bardbg, barwhy, lockdiag, autoplay, autounmute, bridge, …}`.
- Userscript → payload: `data-ytao-skip`, `data-ytao-sbmute`.
- Layout tags: `data-ytao-card/hide/grid/oled/spacer/spacerpad/bar`.

**YouTube mweb DOM it relies on** (expect breakage here when YouTube ships changes):
- player: `#player-container-id` / `.player-container`, which becomes `.sticky-player` (fixed at top 48);
- `#movie_player`;
- cards: `ytm-media-item`;
- watch page: `ytm-slim-video-metadata-section-renderer` (live 05/12/2026), `ytm-slim-video-action-bar-renderer`; the older `ytm-slim-video-information-renderer` is gone but kept as a fallback.

**Measured on live m.youtube.com, 05/12/2026** (`tests/live/`, Chromium + iPhone UA, logged out):
- Audio mode works through L1: YouTube swaps the player's `<video>` for `<audio class="video-stream html5-main-video">` *inside* `#movie_player` (afmt 251 Opus).
- Streaming is SABR (`serverAbrStreamingUrl`, adaptiveFormats without URLs); the format pruning still plays.
- `<html>` carries `darker-dark-theme` in light AND dark theme: decide theme from body text colour only.
- The mweb player has no `getStatsForNerds` (SSAP ad detection via it is dead on mweb); `getVideoStats().afmt` works.
- Inline search previews play through the same `#movie_player`, moved under `ytm-thumbnail-cover .video-preview-shim`.
- Innertube honours `X-Goog-FieldMask` (date lookups: 8 KB -> 130 bytes).
- YouTube's `scheduler.js` picks `requestAnimationFrame` when `document.hidden` is false and `setTimeout` when hidden; with our visibility spoof its jobs wait for a frame, and a locked iPhone gives none (06/12/2026).
- Headless Chromium: SABR stalls after ~60 s or on a far seek (with or without the script); muted autoplay is a preview that never advances a playlist. Use short tracks and a real tap (`live_locked_playlist.py`).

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
  - `oled_test.py`, `bar_test_media_choice.py`, `bar_test_unmute.py`, `hidden_test.py` (locked screen does no DOM work): v1.7.7 regressions.
  - `tests/jsdom/harness7.js`: SponsorBlock on `<audio>`, date field mask, titles never rewritten, no lookups for mixes, unsafe video ids.
  - `tests/jsdom/harness8.js`: the locked-screen timeline in Details (v1.7.8).
  - `autoplay_test.py` (real Chromium media element), harness8 `autoplay-*`: no autoplay on open, unmute of muted autoplay (v1.7.9).
  - harness8 `autoplay-car`, `autoplay-locked-muted`, `lock-newel`, `bridge`, `bridge-off`, and `bridge_test.py` (real Chromium media element): car/lock-screen start, new diagnostics, gap bridge (v1.7.10).
- `render*.py`: ad-hoc before/after screenshots. Not part of the suite.
- **Limits:** the mocks reproduce the DOM and event behaviour, not YouTube's player logic or iOS media policy. Treat a green suite as necessary, not sufficient.

## Open work

See `BACKLOG.md`. Version history is in `CHANGELOG.md`. Git tags `v1.1.0` … `v1.7.6` hold earlier versions for bisecting.
