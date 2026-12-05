#!/usr/bin/env python3
"""Run the Playwright (real Chromium, iPhone 16/17 Pro viewport) tests and assert their results.

Usage: python3 tests/browser/check.py src/youtube-audio-only-orion.user.js
Env:   PW_CHANNEL=chrome   use installed Google Chrome instead of Playwright's bundled Chromium

Each test script prints a JSON blob of measurements; this file holds the expectations.
Screenshots land in tests/browser/out/.
"""
import json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', '..', 'src', 'youtube-audio-only-orion.user.js'))
OUT = os.path.join(HERE, 'out')
os.makedirs(OUT, exist_ok=True)

fails = 0
def run(name):
    p = subprocess.run([sys.executable, os.path.join(HERE, name), SCRIPT, 'check'], cwd=OUT, capture_output=True, text=True, timeout=300)
    try:
        return json.loads(p.stdout)
    except Exception:
        print(f'  FAIL {name}: no JSON output\n{p.stdout[-1500:]}\n{p.stderr[-1500:]}')
        return None

def expect(label, got, want):
    global fails
    ok = want(got) if callable(want) else got == want
    print(('  PASS ' if ok else '  FAIL ') + f'{label}: {got!r}' + ('' if ok else f'  (expected {want if not callable(want) else "predicate"})'))
    if not ok: fails += 1

print('== iphone_test.py (watch page layout, OLED, pill, sheet, auto-unmute)')
r = run('iphone_test.py')
if r:
    expect('compact player height', r['player']['h'], 128)
    expect('title starts right under player', r['info']['top'], r['player']['top'] + r['player']['h'])
    expect('auto-unmute on first tap', r['after_tap_muted'], False)
    expect('sheet closes on swipe-down', r['sheet_after_swipe_open'], False)
    expect('sheet clear of 96pt bottom toolbar after a change', r['after_change']['clearOfToolbar'], True)
    expect('Apply button tappable', r['after_change']['applyHittable'], True)
    expect('page errors', r['errors'], [])

print('== iphone_test_ovf.py (no horizontal overflow)')
r = run('iphone_test_ovf.py')
if r:
    expect('scrollWidth <= clientWidth', r['overflow'][0] <= r['overflow'][1], True)
    expect('page errors', r['errors'], [])

print('== bar_test.py (controls bar: buttons, tracks, scrubbing, fallback; hostile tap-swallowing page)')
r = run('bar_test.py')
if r:
    expect('bar hidden before playback', r['before_playing_hidden'], lambda v: v in (True, 'none'))
    expect('play -> Pause icon', r['after_play'], 'Pause')
    expect('one action per tap', r['play_calls'], 1)
    expect('+10 -10 -10 from 24s', r['skips_t'], 14)
    expect('next track', r['next1'], 252)
    expect('next track again', r['next2'], 3750)
    expect('prev restarts current track', r['prev_restart'], 3750)
    expect('prev at track start goes back', r['prev_back'], 252)
    expect('next on last track -> nextVideo x2', r['next_last'], [9000, 2])
    expect('touch drag seeks to 25%', r['touch_drag_t'], 2701)
    expect('mouse drag seeks to 50%', r['after_drag_t'], 5402)
    expect('failed play hands strip back to YouTube', r['failed_play']['hidden'], True)
    expect('bar returns once playing', r['back_after_playing'], True)
    expect('hidden in landscape', r['landscape_hidden'], True)
    expect('page errors', r['errors'], [])

print('== bar_test_novideo.py (mweb creates <video> only after tapping YouTube play)')
r = run('bar_test_novideo.py')
if r:
    expect('no bar while player has no media element', r['no_player_video'], lambda v: v in ('none', 'hidden'))
    expect("YouTube's player stays tappable", r['youtube_player_tappable'], True)
    expect('bar appears once player video plays', r['after_player_video_plays'], 'shown')
    expect('page errors', r['errors'], [])

print('== bar_test_audio.py (audio-only flag: YouTube plays through an <audio> outside the player)')
r = run('bar_test_audio.py')
if r:
    expect('bar appears for <audio> playback', r['after_player_video_plays'], 'shown')
    expect('reason', r['why'], 'shown')
    expect('time label', r['bar_time'], '1:01 / 3:00:04')
    expect('page errors', r['errors'], [])

print(f'== browser checks: {"all passed" if not fails else str(fails) + " failed"}')
sys.exit(1 if fails else 0)
