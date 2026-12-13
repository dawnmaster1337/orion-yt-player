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
    expect('opening the sheet does not open Details (ghost click)', r['diag_closed_after_open'], True)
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

print('== oled_test.py (darker-dark-theme on <html> in BOTH themes: CSS decides OLED black)')
r = run('oled_test.py')
if r:
    expect('light theme: no OLED black', r['light']['oled'], False)
    expect('light theme: page background untouched', r['light']['bodyBg'], 'rgb(255, 255, 255)')
    expect('dark theme: OLED black', r['dark']['oled'], True)
    expect('dark theme: page background black', r['dark']['bodyBg'], 'rgb(0, 0, 0)')
    expect('page errors', r['errors'], [])

print('== bar_test_media_choice.py (empty placeholder <video> + playing <audio> with a source)')
r = run('bar_test_media_choice.py')
if r:
    for where in ('inside', 'outside'):
        expect(f'<audio> {where} player: bar appears', r[where]['bar'], 'shown')
        expect(f'<audio> {where} player: time label follows <audio>', r[where]['time1'], '1:01 / 3:00:04')
        expect(f'<audio> {where} player: time label updates', r[where]['time2'], '2:05 / 3:00:04')
        expect(f'<audio> {where} player: data-ytao-src', r[where]['src_attr'], 'mse')
        expect(f'<audio> {where} player: Details video line', r[where]['video_line'], lambda v: bool(v) and 'no video yet' not in v and 'MSE' in v)
    expect('page errors', r['errors'], [])

print('== bar_test_unmute.py (a tap on the bar counts as the first tap for auto-unmute)')
r = run('bar_test_unmute.py')
if r:
    for name in ('default', 'autoUnmute_off'):
        expect(f'{name}: bar shown over muted playback', [r[name]['bar'], r[name]['muted_before']], ['shown', True])
        expect(f'{name}: next button acted', r[name]['next_calls'], 1)
    expect('autoUnmute on: bar tap unmutes', r['default']['muted_after_tap'], False)
    expect('autoUnmute off: stays muted', r['autoUnmute_off']['muted_after_tap'], True)
    expect('page errors', r['errors'], [])

print('== hidden_test.py (locked screen: no DOM work; catches up within ~1 s of becoming visible)')
r = run('hidden_test.py')
if r:
    expect('visible: bar shown at 1:01', [r['visible_start']['bar'], r['visible_start']['time']], ['shown', '1:01 / 3:00:04'])
    expect('visible: av / compact', [r['visible_start']['av'], r['visible_start']['compact']], ['audio', '1'])
    expect('hidden: time label not repainted', r['hidden_time']['time'], '1:01 / 3:00:04')
    expect('visible again: time label caught up', r['visible_again_time']['time'], '3:12 / 3:00:04')
    expect('hidden: av / compact not rewritten', [r['hidden_av']['av'], r['hidden_av']['compact']], ['audio', '1'])
    expect('visible again: av / compact updated', [r['visible_again_av']['av'], r['visible_again_av']['compact']], ['video', None])
    expect('page errors', r['errors'], [])

print('== bridge_test.py (experimental gap bridge: silent WAV primes on a tap, plays on lock, stops on unlock; real <audio>)')
r = run('bridge_test.py')
if r:
    expect('bridge not primed before a tap', r['before_tap']['bridge'], lambda v: v and v.startswith('not primed'))
    expect('player play after tap', r['play'], 'ok')
    expect('bridge primed by the tap (WAV decodes + plays)', r['after_tap']['bridge'], 'ready | started 0x')
    expect('bridge ON while locked + playing', r['locked']['bridge'], 'ready | ON now | started 1x')
    expect('timeline shows bridge on', r['locked']['lock'], lambda v: v and 'gap bridge on (locked, playing)' in v)
    expect('player keeps playing with the bridge on', r['locked']['mainPaused'], False)
    expect('bridge stops on unlock', r['unlocked']['bridge'], lambda v: v and 'last stop: unlocked' in v and 'ON now' not in v)
    expect('bridge element never in the page', [r['before_tap']['inPage'], r['locked']['inPage']], [0, 0])
    expect('page errors', r['errors'], [])

print('== autoplay_test.py (no autoplay: a watch page that starts before the first tap is paused; real <audio>)')
r = run('autoplay_test.py')
if r:
    expect('muted autoplay started (harness sanity)', [r['default']['start'], r['noAutoplay_off']['start']], ['playing', 'playing'])
    expect('noAutoplay on: autoplay stopped', r['default']['before_tap']['paused'], True)
    expect('noAutoplay on: pauseVideo() used', r['default']['before_tap']['pv'], lambda v: v >= 1)
    expect('noAutoplay on: data-ytao-autoplay', r['default']['before_tap']['attr'], 'AutoPlay001 stopped (no autoplay): tap play')
    expect('noAutoplay on: play after first tap', r['default']['replay'], 'ok')
    expect('noAutoplay on: keeps playing after first tap', r['default']['after_tap']['paused'], False)
    expect('noAutoplay off: keeps playing', r['noAutoplay_off']['before_tap']['paused'], False)
    expect('noAutoplay off: no data-ytao-autoplay', r['noAutoplay_off']['before_tap']['attr'], None)
    expect('page errors', r['errors'], [])

print(f'== browser checks: {"all passed" if not fails else str(fails) + " failed"}')
sys.exit(1 if fails else 0)
