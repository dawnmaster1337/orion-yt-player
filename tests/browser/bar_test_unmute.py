"""A tap on our controls bar counts as the first tap for auto-unmute (muted playback that starts after a tap).

The bar stops its touch events at window capture (so YouTube can't swallow them), which means the
document-level auto-unmute listener never sees them; the bar must unmute itself.
Runs twice: default settings (autoUnmute on -> unmuted) and {"autoUnmute": false} (stays muted).
Usage: python3 bar_test_unmute.py <script.user.js> <tag>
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

def gm(settings):
    return ("window.GM_getValue=(k,d)=>k==='settings'?" + json.dumps(settings) + ":d; window.GM_setValue=()=>{}; window.GM_registerMenuCommand=()=>{};"
            "window.GM_addStyle=(css)=>{const s=document.createElement('style');s.textContent=css;(document.head||document.documentElement).appendChild(s);return s;};"
            "window.GM_addElement=(t,a)=>{const e=document.createElement(t);Object.assign(e,a);document.documentElement.appendChild(e);return e;};"
            "window.GM_info={injectInto:'page',script:{version:'t'}}; window.GM_xmlhttpRequest=()=>{}; window.unsafeWindow=window;")

res = {}
with sync_playwright() as p:
    b = p.chromium.launch(**({"channel": os.environ["PW_CHANNEL"]} if os.environ.get("PW_CHANNEL") else {}))
    errs = []
    for name, settings in (('default', {}), ('autoUnmute_off', {"autoUnmute": False})):
        ctx = b.new_context(viewport={"width": 402, "height": 874}, device_scale_factor=2, has_touch=True, is_mobile=True)
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
        pg.route(lambda u: u.startswith("https://m.youtube.com"), lambda r: r.fulfill(status=200, content_type="text/html", body=HTML))
        pg.route(lambda u: "ytimg" in u, lambda r: r.fulfill(status=404, body=""))
        pg.add_init_script(gm(settings) + "\nwindow.__S=" + json.dumps(SCRIPT) + ";(function(){const go=()=>(0,eval)(window.__S); if(document.documentElement) go(); else new MutationObserver((m,o)=>{ if(document.documentElement){o.disconnect(); go();} }).observe(document,{childList:true}); })();")
        pg.goto("https://m.youtube.com/watch?v=BKlum202200")
        pg.evaluate("""() => { const mp = document.getElementById('movie_player');
          mp.getPlayerResponse = () => ({ videoDetails: { videoId: 'BKlum202200', shortDescription: '00:00 a\\n01:00 b' } });
          mp.getDuration = () => 10804; mp.getVideoStats = () => ({});
          mp.nextVideo = () => { window.__next = (window.__next || 0) + 1; };
          mp.unMute = () => { window.__unMuteApi = (window.__unMuteApi || 0) + 1; }; }""")
        pg.wait_for_timeout(1600)
        # you already tapped the page (e.g. picked this video), so "no autoplay on page load" stays out of it
        pg.touchscreen.tap(200, 600)
        pg.wait_for_timeout(200)
        # YouTube auto-started the video muted (e.g. the next video) (Audio mode: an <audio> in the player)
        pg.evaluate("""() => { const a = document.createElement('audio'); a.className = 'video-stream html5-main-video';
          Object.defineProperty(a, 'currentSrc', { get: () => 'blob:https://m.youtube.com/unmute' });
          window.__t = 61;
          Object.defineProperty(a, 'currentTime', { get: () => window.__t, set: (x) => { window.__t = x; } });
          Object.defineProperty(a, 'paused', { get: () => false }); Object.defineProperty(a, 'readyState', { get: () => 4 });
          a.muted = true;
          document.querySelector('#movie_player .html5-video-container').appendChild(a);
          a.dispatchEvent(new Event('playing')); }""")
        pg.wait_for_timeout(500)
        r = {}
        r['bar'] = pg.evaluate("(() => { const b = document.getElementById('ytao-bar'); return b ? (b.hidden ? 'hidden' : 'shown') : 'none'; })()")
        r['muted_before'] = pg.evaluate("document.querySelector('audio').muted")
        bb = pg.locator('#ytao-bar .ytao-b-next').bounding_box()
        if bb:
            pg.touchscreen.tap(bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2)
            pg.wait_for_timeout(300)
        r['muted_after_tap'] = pg.evaluate("document.querySelector('audio').muted")
        r['next_calls'] = pg.evaluate("window.__next || 0")
        res[name] = r
        ctx.close()
    res['errors'] = errs
    b.close()
print(json.dumps(res, indent=1))
