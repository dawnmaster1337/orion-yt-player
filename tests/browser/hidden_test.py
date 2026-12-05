"""Locked screen does no DOM work: while the page is really hidden the 1.5 s tick and media events must not
repaint the bar or rewrite data-ytao-av / data-ytao-compact; within ~1 s of becoming visible they catch up.

Document.prototype.hidden is overridden before the userscript loads; the script keeps that getter as the
"native" one for its real-hidden check (it spoofs document.hidden=false for YouTube itself).
Usage: python3 hidden_test.py <script.user.js> <tag>
"""
import os
import sys, json
from playwright.sync_api import sync_playwright
SCRIPT = open(sys.argv[1]).read()
TAG = sys.argv[2]
HTML = '''<!doctype html><html darker-dark-theme><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>
 body{margin:0;background:#0f0f0f;color:#f1f1f1;font-family:-apple-system,Roboto,Arial,sans-serif}
 ytm-mobile-topbar-renderer{position:fixed;top:0;left:0;right:0;height:48px;background:#212121;z-index:3;display:flex;align-items:center;padding:0 12px;font-weight:700;font-size:20px}
 ytm-app{display:block;padding-top:48px}
 .player-container.sticky-player{position:fixed;top:48px;left:0;right:0;z-index:2;overflow:hidden}
 .player-container .player-size{position:relative;width:100%;padding-bottom:56.25%;overflow:hidden;background:#000}
 #movie_player{position:absolute;inset:0} .html5-video-container{position:absolute;inset:0}
 .player-placeholder{padding-bottom:56.25%}
 ytm-slim-video-information-renderer{display:block;padding:12px} h2{margin:0;font-size:18px;line-height:24px}
 .filler{height:1600px}
</style></head><body><ytm-mobile-topbar-renderer>YouTube</ytm-mobile-topbar-renderer><ytm-app>
<div id="player-container-id" class="player-container sticky-player"><div id="player" class="player-size"><div id="movie_player" class="html5-video-player"><div class="html5-video-container"></div></div></div></div>
<ytm-watch><div class="player-placeholder"></div>
<ytm-slim-video-information-renderer><h2>Bryan Kearney LIVE @ Luminosity Beach Festival 2022</h2></ytm-slim-video-information-renderer>
<div class="filler"></div>
</ytm-watch></ytm-app></body></html>'''
HIDDEN = """window.__hid = false;
Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get() { return window.__hid; } });
Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get() { return window.__hid ? 'hidden' : 'visible'; } });"""
GM = """window.GM_getValue=(k,d)=>d; window.GM_setValue=()=>{}; window.GM_registerMenuCommand=()=>{};
window.GM_addStyle=(css)=>{const s=document.createElement('style');s.textContent=css;(document.head||document.documentElement).appendChild(s);return s;};
window.GM_addElement=(t,a)=>{const e=document.createElement(t);Object.assign(e,a);document.documentElement.appendChild(e);return e;};
window.GM_info={injectInto:'page',script:{version:'t'}}; window.GM_xmlhttpRequest=()=>{}; window.unsafeWindow=window;"""
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(**({"channel": os.environ["PW_CHANNEL"]} if os.environ.get("PW_CHANNEL") else {}))
    ctx = b.new_context(viewport={"width": 402, "height": 874}, device_scale_factor=2, has_touch=True, is_mobile=True)
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
    pg.route(lambda u: u.startswith("https://m.youtube.com"), lambda r: r.fulfill(status=200, content_type="text/html", body=HTML))
    pg.route(lambda u: "ytimg" in u, lambda r: r.fulfill(status=404, body=""))
    pg.add_init_script(HIDDEN + "\n" + GM + "\nwindow.__S=" + json.dumps(SCRIPT) + ";(function(){const go=()=>(0,eval)(window.__S); if(document.documentElement) go(); else new MutationObserver((m,o)=>{ if(document.documentElement){o.disconnect(); go();} }).observe(document,{childList:true}); })();")
    pg.goto("https://m.youtube.com/watch?v=BKlum202200")
    pg.evaluate("""() => { const mp = document.getElementById('movie_player');
      mp.getPlayerResponse = () => ({ videoDetails: { videoId: 'BKlum202200', shortDescription: '00:00 a\\n01:00 b' } });
      mp.getDuration = () => 10804; mp.getVideoStats = () => ({});
      const a = document.createElement('audio'); a.className = 'video-stream html5-main-video';
      Object.defineProperty(a, 'currentSrc', { get: () => 'blob:https://m.youtube.com/hidden' });
      window.__t = 61; window.__vw = 0;
      Object.defineProperty(a, 'currentTime', { get: () => window.__t, set: (x) => { window.__t = x; } });
      Object.defineProperty(a, 'paused', { get: () => false }); Object.defineProperty(a, 'readyState', { get: () => 4 });
      Object.defineProperty(a, 'videoWidth', { get: () => window.__vw });
      document.querySelector('#movie_player .html5-video-container').appendChild(a);
      a.dispatchEvent(new Event('playing')); }""")
    pg.wait_for_timeout(1800)
    snap = lambda: pg.evaluate("""() => { const b = document.getElementById('ytao-bar'), h = document.documentElement;
      return { bar: b ? (b.hidden ? 'hidden' : 'shown') : 'none', time: (document.querySelector('#ytao-bar .ytao-b-time')||{}).textContent || null,
        av: h.getAttribute('data-ytao-av'), compact: h.getAttribute('data-ytao-compact'), hidden: h.getAttribute('data-ytao-hidden') }; }""")
    hide = lambda h: pg.evaluate("(h) => { window.__hid = h; document.dispatchEvent(new Event('visibilitychange')); }", h)
    res['visible_start'] = snap()

    # phase 1: time label. Lock the screen, playback goes on (timeupdate keeps firing), 2+ ticks pass
    hide(True)
    for i in range(14):
        pg.evaluate("(t) => { window.__t = t; document.querySelector('audio').dispatchEvent(new Event('timeupdate')); }", 62 + i * 10)
        pg.wait_for_timeout(250)
    res['hidden_time'] = snap()      # __t is now 192 (3:12); label must still show 1:01
    hide(False)
    pg.wait_for_timeout(1000)
    res['visible_again_time'] = snap()

    # phase 2: av / compact. Lock again; the element starts reporting a video track (no media event fires)
    hide(True)
    pg.evaluate("window.__vw = 640")
    pg.wait_for_timeout(3300)
    res['hidden_av'] = snap()
    hide(False)
    pg.wait_for_timeout(1000)
    res['visible_again_av'] = snap()
    res['errors'] = errs
    b.close()
print(json.dumps(res, indent=1))
