# Handoff — where work stopped (13/12/2026)

Read this first when resuming on a new machine or Claude account, then `CLAUDE.md` (rules, workflow, architecture) and `BACKLOG.md`. Update or trim this file when the state below changes.

## State

| | |
|---|---|
| Released, confirmed on the owner's phone | **v1.7.9** (`main`, tag `v1.7.9`) |
| In progress | **v1.7.10** on branch `fix/locked-car-playlist`, open PR into `main` |
| Tested | Full suite ALL GREEN in mocks and desktop Chromium |
| **Not tested** | Anything on the iPhone. Don't merge or tag v1.7.10 until the owner confirms it |

**The problem being worked on:** phone locked, YouTube playlist, mostly over car Bluetooth. A track ends, the next one doesn't start, and it still looks like it's playing. First reported by a tester on 06/12/2026, by the owner again on 11/12/2026. Nobody has sent a Details screenshot of it yet, so the cause on the phone is **not confirmed**.

**What v1.7.10 contains** (details in `CHANGELOG.md`):
1. **A fix for a real 1.7.9 bug, reproduced in the mock.** Play pressed on a car, headphones or the lock screen didn't count as the user's tap, so "Autoplay on open" paused every next track. This can't explain the 06/12 report, which was made on an older version, so expect a second cause.
2. **More diagnostics** in Details → "Locked screen": remote buttons, blocked pauses, element type, a switch to a new element, why `play()` was refused.
3. **An experiment, off by default:** panel row "Locked gaps → Bridge" plays a silent looping `<audio>` while locked, aimed at the suspected second cause (see the stall section in `BACKLOG.md`). It is proven to play in desktop Chromium only.

## Next step: waiting on the owner

He has the v1.7.10 `.user.js` and this test plan:
1. Use it in the car with Bridge **off**. If a track stalls, unlock and screenshot pill → Details → "Locked screen".
2. Turn Bridge **on** and try again. Watch for side effects, such as a wrong title on the lock screen or in the car.

Then:
- **Works with Bridge off:** merge and release v1.7.10 (`CLAUDE.md` → Release checklist, step 6). Keep Bridge off by default or drop it.
- **Stalls with Bridge off, works with it on:** the audio-session theory holds. Discuss making it the default with him.
- **Stalls with both:** read the screenshot using the table in `BACKLOG.md` before changing any code. Don't guess.

## Set up a new machine

Needs `git`, `gh`, Node LTS, `uv`, Python 3.12 or newer, and a GitHub login that can read this private repo.

```bash
gh auth login        # as the repo owner
gh auth setup-git
gh repo clone dawnmaster1337/orion-yt-player && cd orion-yt-player
git switch fix/locked-car-playlist
git config user.name Claude && git config user.email noreply@anthropic.com     # repo-local; required, see CLAUDE.md
(cd tests/jsdom && npm ci)
uv venv .venv && uv pip install --python .venv/bin/python playwright==1.65.3
.venv/bin/python -m playwright install chromium
PATH="$PWD/.venv/bin:$PATH" scripts/test.sh     # must end with ALL GREEN
```

These don't come with the clone, so set them up or rebuild them: the git identity above, the GitHub login, `.venv/`, `node_modules/` and `dist/` (`scripts/build-zip.sh`). There are no secrets or `.env` files in this project.

## Loose ends

- CI on `main` failed for the v1.7.9 push although the same commit passed on its PR. It was a flaky wait in `harness2.js` (SSAP ad test: 1.75 s of waiting for a 1.5 s poll). The wait is longer on this branch.
- Branch `release/v1.7.8` is merged and points at the same commit as `main`. It can be deleted if the owner agrees.
- Offered, not requested yet: a small Safari userscript that sends YouTube links to Orion through `orion://open-url?url=…`. That URL format comes from user reports on Orion's feedback forum, not from official docs, and hasn't been tried.
