#!/usr/bin/env python3
"""Live repro: does a playlist advance to the next track while the page is really hidden (phone locked)?

Loads the REAL m.youtube.com as an iPhone with the userscript, starts a playlist, seeks to 6 s before the end,
then "locks the phone". Headless Chromium never hides a tab, so the lock is emulated the way iOS treats a locked
page's JavaScript: the native document.hidden reads true, a visibilitychange fires, and requestAnimationFrame
callbacks are held until unlock (timers keep running, as they do while iOS plays background audio). Seeking far
ahead stalls under SABR in headless Chromium with or without the script, so it plays to 8 s before the end. Samples the URL, the player's video id/title, the lock-screen (Media Session) title and the media
time every 2 s while hidden, then shows the tab again and samples once more.

Usage: .venv/bin/python tests/live/live_locked_playlist.py src/youtube-audio-only-orion.user.js [--hidden-secs 30]
         [--list PLAYLIST_ID] [--no-script] [--no-lock]
Default playlist: short public sound clips (16-32 s each), because headless Chromium's SABR stream stalls at ~60 s.
Writes tests/live/out/<run>-locked/locked.json. Not part of scripts/test.sh (network).
Limits: Linux Chromium, not iOS WebKit (no lock screen, no ManagedMediaSource, its own media policy). Playback is
started with a real tap (muted autoplay is a preview on mweb and never advances to the next item).
"""
import json, os, re, sys, time
from playwright.sync_api import sync_playwright

args = [a for a in sys.argv[1:] if not a.startswith('--')]
HIDDEN = int(sys.argv[sys.argv.index('--hidden-secs') + 1]) if '--hidden-secs' in sys.argv else 30
if str(HIDDEN) in args: args.remove(str(HIDDEN))
LIST = sys.argv[sys.argv.index('--list') + 1] if '--list' in sys.argv else 'PLBlocmrrFygYrwDGgBkTo9Ht0Cks5Di1_'
if LIST in args: args.remove(LIST)
NO_SCRIPT = '--no-script' in sys.argv
NO_LOCK = '--no-lock' in sys.argv  # baseline: same run with the page visible throughout
SCRIPT_PATH = args[0] if args else 'src/youtube-audio-only-orion.user.js'
SCRIPT = open(SCRIPT_PATH).read()
VERSION = (re.search(r'@version\s+(\S+)', SCRIPT) or [None, '?'])[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out', time.strftime('%Y%m%d-%H%M%S') + '-locked')
os.makedirs(OUT, exist_ok=True)
UA = ('Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 '
      '(KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1')
GM = """window.GM_getValue=(k,d)=>d; window.GM_setValue=()=>{}; window.GM_registerMenuCommand=()=>{};
window.GM_addStyle=(css)=>{const s=document.createElement('style');s.textContent=css;(document.head||document.documentElement).appendChild(s);return s;};
window.GM_addElement=(t,a)=>{const e=document.createElement(t);Object.assign(e,a);document.documentElement.appendChild(e);return e;};
window.GM_info={injectInto:'page',script:{version:'live'}}; window.GM_xmlhttpRequest=()=>{}; window.unsafeWindow=window;"""
INIT = GM + "\nwindow.__S=" + json.dumps(SCRIPT) + ";(function(){const go=()=>(0,eval)(window.__S); if(document.documentElement) go(); else new MutationObserver((m,o)=>{ if(document.documentElement){o.disconnect(); go();} }).observe(document,{childList:true}); })();"
# Emulated lock (installed before the userscript, so the script's "native hidden getter" is this one)
LOCK = r"""(function(){
  const DP = Document.prototype; window.__locked = false;
  Object.defineProperty(DP, 'hidden', { configurable: true, enumerable: true, get() { return window.__locked; } });
  Object.defineProperty(DP, 'visibilityState', { configurable: true, enumerable: true, get() { return window.__locked ? 'hidden' : 'visible'; } });
  const raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window);
  const held = new Map(); let id = 1e9;
  window.requestAnimationFrame = function (cb) { if (!window.__locked) return raf(cb); const i = ++id; held.set(i, cb); return i; };
  window.cancelAnimationFrame = function (i) { if (held.delete(i)) return; return caf(i); };
  window.__lock = (on) => { window.__locked = on; document.dispatchEvent(new Event('visibilitychange'));
    if (!on) { const cbs = [...held.values()]; held.clear(); for (const cb of cbs) raf(cb); } };
  window.__held = () => held.size;
})();"""
# counts real animation frames (installed before YouTube, so it sees the native rAF)
RAFCOUNT = "(function(){window.__rafN=0;const n=()=>{window.__rafN++;requestAnimationFrame(n);};requestAnimationFrame(n);})();"

SAMPLE = r"""() => {
  const p = document.getElementById('movie_player');
  let vd = null; try { vd = p && p.getVideoData && p.getVideoData(); } catch (e) {}
  const m = [...document.querySelectorAll('#movie_player video, #movie_player audio, video.html5-main-video, audio.html5-main-video')].find(x => x.currentSrc || x.src);
  const ms = navigator.mediaSession && navigator.mediaSession.metadata;
  const r = document.documentElement;
  return { url: location.search, vid: (/[?&]v=([\w-]+)/.exec(location.search) || [])[1] || '', playerVid: vd && vd.video_id, playerTitle: vd && (vd.title || '').slice(0, 50),
    lockTitle: ms ? ms.title.slice(0, 50) : null, t: m ? +m.currentTime.toFixed(1) : null, dur: m ? +(m.duration || 0).toFixed(0) : null,
    paused: m ? m.paused : null, muted: m ? m.muted : null, ended: m ? m.ended : null, realHidden: r.getAttribute('data-ytao-hidden'), raf: window.__rafN, held: window.__held && window.__held(),
    evlog: (r.getAttribute('data-ytao-evlog') || '').split('\n').slice(-6).join(' | '), lockdiag: r.getAttribute('data-ytao-lockdiag') };
}"""

res = {'version': 'none' if NO_SCRIPT else VERSION, 'list': LIST, 'hiddenSecs': HIDDEN, 'samples': []}
with sync_playwright() as pw:
    b = pw.chromium.launch(args=['--autoplay-policy=user-gesture-required'])  # like iOS: start needs a tap
    c = b.new_context(viewport={'width': 402, 'height': 874}, device_scale_factor=3, is_mobile=True, has_touch=True,
                      user_agent=UA, bypass_csp=True, locale='en-US', timezone_id='UTC')
    c.add_init_script(LOCK)
    c.add_init_script(RAFCOUNT)
    if not NO_SCRIPT: c.add_init_script(INIT)
    pg = c.new_page()
    pg.goto('https://m.youtube.com/playlist?list=' + LIST, wait_until='domcontentloaded')
    pg.wait_for_timeout(5000)
    href = pg.evaluate(r"""() => { const a = document.querySelector('a[href*="/watch?v="][href*="list="]'); return a ? a.getAttribute('href') : ''; }""")
    res['playlist'] = href
    print('playlist link:', href, flush=True)
    pg.goto('https://m.youtube.com' + href, wait_until='domcontentloaded')
    pg.wait_for_timeout(7000)
    box = pg.evaluate("() => { const e = document.getElementById('player-container-id') || document.querySelector('.player-container'); const r = e && e.getBoundingClientRect(); return r ? [r.left + r.width/2, r.top + r.height/2] : null; }")
    for _ in range(2):
        s = pg.evaluate(SAMPLE)
        if s['t'] and not s['paused'] and not s['muted']: break  # muted autoplay is a preview: it never advances
        if box: pg.touchscreen.tap(box[0], box[1])
        pg.wait_for_timeout(6000)
    pg.wait_for_timeout(3000)
    res['beforeSeek'] = pg.evaluate(SAMPLE)
    print('playing:', res['beforeSeek'], flush=True)
    end = time.time() + 400
    while time.time() < end:
        s = pg.evaluate(SAMPLE)
        if s['dur'] and s['t'] is not None and s['t'] >= s['dur'] - 8: break
        if int(time.time()) % 10 == 0: print('  t', s['t'], '/', s['dur'], 'paused', s['paused'], s['evlog'][-90:], flush=True)
        pg.wait_for_timeout(1000)
    res['atLock'] = pg.evaluate(SAMPLE); print('locking at', res['atLock'], flush=True)
    if not NO_LOCK: pg.evaluate("() => window.__lock(true)")  # "lock the phone"
    t0 = time.time()
    while time.time() - t0 < HIDDEN:
        pg.wait_for_timeout(2000)
        s = pg.evaluate(SAMPLE); s['at'] = round(time.time() - t0); s['phase'] = 'hidden'
        res['samples'].append(s); print(s, flush=True)
    pg.evaluate("() => window.__lock(false)")  # "unlock"
    for i in range(3):
        pg.wait_for_timeout(2000)
        s = pg.evaluate(SAMPLE); s['at'] = round(time.time() - t0); s['phase'] = 'visible'
        res['samples'].append(s); print(s, flush=True)
    b.close()

hid = [s for s in res['samples'] if s['phase'] == 'hidden']
first = res['beforeSeek'].get('playerVid')
advanced = [s for s in hid if s.get('playerVid') and s['playerVid'] != first and s.get('t') and s['t'] > 1 and not s['paused']]
res['verdict'] = ('ADVANCED WHILE HIDDEN at %ss' % advanced[0]['at']) if advanced else 'STALLED WHILE HIDDEN'
res['lockTitleFollowed'] = bool(advanced) and advanced[-1].get('lockTitle') == advanced[-1].get('playerTitle')
with open(os.path.join(OUT, 'locked.json'), 'w') as f:
    json.dump(res, f, indent=1)
res['lockdiag'] = res['samples'][-1].get('lockdiag') if res['samples'] else None
print(OUT)
print('Details "Locked screen":\n' + str(res['lockdiag']))
print('VERDICT:', res['verdict'], '| lock-screen title followed:', res['lockTitleFollowed'])
