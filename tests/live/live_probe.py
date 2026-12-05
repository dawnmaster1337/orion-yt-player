#!/usr/bin/env python3
"""Live probe: load the REAL m.youtube.com in Playwright WebKit as an iPhone 16 Pro and report what the
script finds there. Not part of scripts/test.sh (needs the network, and YouTube changes under it).

Usage: .venv/bin/python tests/live/live_probe.py src/youtube-audio-only-orion.user.js [--no-script] [--engine webkit|chromium]
Writes tests/live/out/<run>/{report.json, *.png}. Prints the report.

What it answers (each is a fact about today's YouTube, not about the mocks):
  - which of the mweb selectors the script relies on still exist (home, search, watch);
  - which renderer keys ytInitialData uses now (lockupViewModel? shortsLockupViewModel?);
  - whether Shorts survive on the page with the script on;
  - on a watch page after tapping play: which media element plays (<video>/<audio>, where), and the
    script's own verdicts (data-ytao-av / strip / compact / barwhy / evlog).
Limits: Linux WebKit is not iOS WebKit (no ManagedMediaSource, different codecs, no Orion toolbar).
"""
import json, os, re, sys, time
from collections import Counter
from playwright.sync_api import sync_playwright

args = [a for a in sys.argv[1:] if not a.startswith('--')]
NO_SCRIPT = '--no-script' in sys.argv
ENGINE = 'chromium' if '--engine' in sys.argv and sys.argv[sys.argv.index('--engine') + 1] == 'chromium' else 'webkit'
if ENGINE == 'chromium' and 'chromium' in args: args.remove('chromium')
SCRIPT = open(args[0]).read() if args else ''
RUN = time.strftime('%Y%m%d-%H%M%S') + ('-noscript' if NO_SCRIPT else '') + '-' + ENGINE
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out', RUN)
os.makedirs(OUT, exist_ok=True)

UA = ('Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 '
      '(KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1')

GM = """window.GM_getValue=(k,d)=>d; window.GM_setValue=()=>{}; window.GM_registerMenuCommand=()=>{};
window.GM_addStyle=(css)=>{const s=document.createElement('style');s.textContent=css;(document.head||document.documentElement).appendChild(s);return s;};
window.GM_addElement=(t,a)=>{const e=document.createElement(t);Object.assign(e,a);document.documentElement.appendChild(e);return e;};
window.GM_info={injectInto:'page',script:{version:'live'}}; window.GM_xmlhttpRequest=()=>{}; window.unsafeWindow=window;"""

# Selectors the script depends on (from the source); counted on each page.
SELECTORS = [
    '#player-container-id', '.player-container', '.sticky-player', '#movie_player', '.html5-video-player',
    '.html5-video-container', 'video', 'audio', 'video.html5-main-video',
    'ytm-slim-video-information-renderer', 'ytm-slim-video-metadata-section-renderer', 'ytm-slim-video-action-bar-renderer',
    'ytm-watch', 'ytm-single-column-watch-next-results-renderer', 'ytm-mobile-topbar-renderer', 'ytm-pivot-bar-renderer',
    'ytm-pivot-bar-item-renderer', 'ytm-rich-item-renderer', 'ytm-rich-grid-renderer', 'ytm-rich-section-renderer',
    'ytm-media-item', 'ytm-video-with-context-renderer', 'ytm-compact-video-renderer', 'ytm-item-section-renderer',
    'yt-lockup-view-model', 'ytm-shorts-lockup-view-model', 'ytm-shorts-lockup-view-model-v2', 'ytm-reel-shelf-renderer',
    'grid-shelf-view-model', 'ytm-chip-cloud-chip-renderer', 'chip-view-model', 'ytm-badge-and-byline-renderer',
    '.media-item-menu', '.media-item-headline', '.media-item-metadata', 'ytm-menu-renderer', 'ad-slot-renderer',
    'ytm-companion-ad-renderer', 'ytm-promoted-sparkles-web-renderer', 'a[href^="/shorts/"]',
    '#ytao-pill', '#ytao-bar', '#ytao-desc', '[data-ytao-card]', '[data-ytao-gridp]', '[data-ytao-noshort]',
]

PROBE = """(sels) => {
  const count = {}; for (const s of sels) { try { count[s] = document.querySelectorAll(s).length; } catch (e) { count[s] = 'ERR'; } }
  const ytao = {}; for (const a of document.documentElement.attributes) if (a.name.startsWith('data-ytao-')) ytao[a.name.slice(10)] = a.value.length > 400 ? a.value.slice(-400) : a.value;
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
  const shortsVisible = [...document.querySelectorAll('a[href^="/shorts/"], ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, ytm-reel-shelf-renderer')].filter(vis).length;
  const media = [...document.querySelectorAll('video, audio')].map((m) => {
    const chain = []; for (let n = m, i = 0; n && n.nodeType === 1 && i < 6; n = n.parentElement, i++) chain.push(n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + (typeof n.className === 'string' && n.className ? '.' + n.className.trim().split(/\\s+/).slice(0, 2).join('.') : ''));
    return { tag: m.tagName, src: (m.currentSrc || m.src || '').slice(0, 40), paused: m.paused, muted: m.muted, rs: m.readyState, t: +(m.currentTime || 0).toFixed(1), vw: m.videoWidth, err: m.error && m.error.code, chain: chain.join(' < ') };
  });
  const p = document.getElementById('movie_player');
  let api = null;
  if (p) { api = {}; for (const f of ['getPlayerResponse','getVideoData','seekTo','getCurrentTime','getDuration','nextVideo','playVideo','pauseVideo','setPlaybackQualityRange','getStatsForNerds','getVideoStats','getProgressState','unMute']) api[f] = typeof p[f]; }
  let pr = null; try { pr = p && p.getPlayerResponse && p.getPlayerResponse(); } catch (e) {}
  const sd = pr && pr.streamingData;
  const fmts = sd ? { adaptive: (sd.adaptiveFormats || []).length, withUrl: (sd.adaptiveFormats || []).filter(f => f.url || f.signatureCipher).length,
      audio: (sd.adaptiveFormats || []).filter(f => /^audio/.test(f.mimeType || '')).map(f => f.itag).join(','),
      video: (sd.adaptiveFormats || []).filter(f => /^video/.test(f.mimeType || '')).map(f => f.itag).join(','),
      sabr: !!sd.serverAbrStreamingUrl, hls: !!sd.hlsManifestUrl, keys: Object.keys(sd) } : null;
  const prKeys = pr ? Object.keys(pr) : null;
  return { url: location.href, title: document.title, count, ytao, shortsVisible, media, api, fmts, prKeys,
    ytcfg: (() => { try { return { client: ytcfg.get('INNERTUBE_CLIENT_NAME'), ver: ytcfg.get('INNERTUBE_CLIENT_VERSION'), audioOnlyFlag: JSON.stringify((ytcfg.get('WEB_PLAYER_CONTEXT_CONFIGS')||{})).includes('deviceIsAudioOnly') }; } catch (e) { return String(e); } })(),
    mse: { MediaSource: typeof MediaSource, ManagedMediaSource: typeof ManagedMediaSource } };
}"""

def renderer_keys(page):
    """Renderer/view-model key frequency in ytInitialData (after the script's pruning, if on)."""
    try:
        s = page.evaluate("() => { try { return JSON.stringify(window.ytInitialData || null); } catch (e) { return 'null'; } }")
    except Exception:
        return {}
    keys = Counter(re.findall(r'"([a-zA-Z]+(?:Renderer|ViewModel|ViewModelV2))":', s or ''))
    return dict(keys.most_common(40))

report = {'engine': ENGINE, 'script': not NO_SCRIPT, 'pages': {}}
with sync_playwright() as p:
    bt = p.webkit if ENGINE == 'webkit' else p.chromium
    b = bt.launch()
    ctx = b.new_context(viewport={'width': 402, 'height': 874}, device_scale_factor=3, is_mobile=True,
                        has_touch=True, user_agent=UA, bypass_csp=True, locale='en-US', timezone_id='UTC')
    pg = ctx.new_page()
    errs, logs = [], []
    pg.on('pageerror', lambda e: errs.append(str(e)[:300]))
    pg.on('console', lambda m: logs.append(m.text[:300]) if '[ytao]' in m.text else None)
    if not NO_SCRIPT:
        pg.add_init_script(GM + "\nwindow.__S=" + json.dumps(SCRIPT) + ";(function(){const go=()=>(0,eval)(window.__S); if(document.documentElement) go(); else new MutationObserver((m,o)=>{ if(document.documentElement){o.disconnect(); go();} }).observe(document,{childList:true}); })();")

    def consent():
        # EU-style consent interstitial: take the most privacy-preserving option if it appears
        if 'consent.' in pg.url:
            for label in ['Reject all', 'Reject All']:
                btn = pg.get_by_role('button', name=label)
                if btn.count():
                    btn.first.click(); pg.wait_for_timeout(3000); return 'rejected'
            return 'consent page, no reject button'
        return ''

    def snap(name, wait=6000):
        pg.wait_for_timeout(wait)
        r = pg.evaluate(PROBE, SELECTORS)
        r['rendererKeys'] = renderer_keys(pg)
        pg.screenshot(path=os.path.join(OUT, name + '.png'))
        report['pages'][name] = r
        return r

    pg.goto('https://m.youtube.com/', wait_until='domcontentloaded'); report['consent'] = consent()
    snap('home')
    pg.goto('https://m.youtube.com/results?search_query=dj+set+tracklist', wait_until='domcontentloaded')
    sr = snap('search')
    href = pg.evaluate("""() => { const a = [...document.querySelectorAll('a[href*="/watch?v="]')].find(a => !a.closest('[data-ytao-noshort]')); return a ? a.getAttribute('href') : ''; }""")
    report['picked'] = href
    if href:
        pg.goto('https://m.youtube.com' + href.split('&')[0], wait_until='domcontentloaded')
        snap('watch_before_tap', 7000)
        # tap YouTube's own play control in the middle of the player (what a user does)
        box = pg.evaluate("() => { const e = document.getElementById('player-container-id') || document.querySelector('.player-container'); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width/2, r.top + r.height/2]; }")
        report['tapAt'] = box
        if box:
            pg.touchscreen.tap(box[0], box[1])
        snap('watch_after_tap', 9000)
        if box:  # some layouts need a second tap (first reveals controls)
            pg.touchscreen.tap(box[0], box[1])
        snap('watch_after_tap2', 9000)
    report['pageErrors'] = errs[:30]
    report['ytaoLog'] = logs[-40:]
    b.close()

with open(os.path.join(OUT, 'report.json'), 'w') as f:
    json.dump(report, f, indent=1)
print(OUT)
print(json.dumps(report, indent=1)[:60000])
