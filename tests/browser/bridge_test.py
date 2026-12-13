"""Gap bridge (v1.7.10, experimental): the silent WAV the script generates really decodes and plays in a real
Chromium media element, primed by a real tap, started on an emulated lock while the player plays with sound,
stopped on unlock, and the player keeps playing. --autoplay-policy=user-gesture-required like iOS.
Not iOS: whether iOS keeps the audio session alive this way is unverified until tried on the phone.
Usage: python3 bridge_test.py <script.user.js> <tag>
"""
import io, math, os, struct, sys, json, wave
from playwright.sync_api import sync_playwright
SCRIPT = open(sys.argv[1]).read()
TAG = sys.argv[2]
VID = 'AutoPlay001'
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

def make_wav(seconds=20, rate=8000):
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        w.writeframes(b''.join(struct.pack('<h', int(800 * math.sin(2 * math.pi * 440 * i / rate))) for i in range(seconds * rate)))
    return buf.getvalue()
WAV = make_wav()

def gm(settings):
    return ("window.GM_getValue=(k,d)=>k==='settings'?" + json.dumps(settings) + ":d; window.GM_setValue=()=>{}; window.GM_registerMenuCommand=()=>{};"
            "window.GM_addStyle=(css)=>{const s=document.createElement('style');s.textContent=css;(document.head||document.documentElement).appendChild(s);return s;};"
            "window.GM_addElement=(t,a)=>{const e=document.createElement(t);Object.assign(e,a);document.documentElement.appendChild(e);return e;};"
            "window.GM_info={injectInto:'page',script:{version:'t'}}; window.GM_xmlhttpRequest=()=>{}; window.unsafeWindow=window;")

def serve(route):
    if route.request.url.split('?')[0].endswith('/t.wav'):
        route.fulfill(status=200, content_type='audio/wav', body=WAV, headers={'Accept-Ranges': 'none'})
    else:
        route.fulfill(status=200, content_type='text/html', body=HTML)


LOCK = "Object.defineProperty(Document.prototype,'hidden',{configurable:true,get(){return !!window.__locked;}});"
ATTR = "(() => ({ bridge: document.documentElement.getAttribute('data-ytao-bridge'), lock: document.documentElement.getAttribute('data-ytao-lockdiag'), mainPaused: (document.querySelector('#movie_player audio') || {}).paused, inPage: document.querySelectorAll('audio[data-ytao-bridge]').length }))()"
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(args=['--autoplay-policy=user-gesture-required'], **({"channel": os.environ["PW_CHANNEL"]} if os.environ.get("PW_CHANNEL") else {}))
    errs = []
    ctx = b.new_context(viewport={"width": 402, "height": 874}, device_scale_factor=2, has_touch=True, is_mobile=True)
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
    pg.route(lambda u: u.startswith("https://m.youtube.com"), serve)
    pg.route(lambda u: "ytimg" in u, lambda r: r.fulfill(status=404, body=""))
    pg.add_init_script(LOCK + gm({"gapBridge": True}) + "\nwindow.__S=" + json.dumps(SCRIPT) + ";(function(){const go=()=>(0,eval)(window.__S); if(document.documentElement) go(); else new MutationObserver((m,o)=>{ if(document.documentElement){o.disconnect(); go();} }).observe(document,{childList:true}); })();")
    pg.goto("https://m.youtube.com/watch?v=" + VID)
    pg.evaluate("""(vid) => { const mp = document.getElementById('movie_player');
      mp.getPlayerResponse = () => ({ videoDetails: { videoId: vid, shortDescription: '' } });
      mp.getVideoData = () => ({ video_id: vid }); mp.getDuration = () => 20; mp.getVideoStats = () => ({});
      const a = document.createElement('audio'); a.className = 'video-stream html5-main-video'; a.preload = 'auto'; a.src = 'https://m.youtube.com/t.wav';
      document.querySelector('#movie_player .html5-video-container').appendChild(a); }""", VID)
    pg.wait_for_timeout(1600)
    res['before_tap'] = pg.evaluate(ATTR)
    bb = pg.locator('h2').bounding_box()
    pg.touchscreen.tap(bb['x'] + 40, bb['y'] + bb['height'] / 2)   # primes the bridge
    pg.wait_for_timeout(300)
    res['play'] = pg.evaluate("() => document.querySelector('#movie_player audio').play().then(() => 'ok', (e) => 'rejected: ' + e.name)")
    pg.wait_for_timeout(600)
    res['after_tap'] = pg.evaluate(ATTR)
    pg.evaluate("() => { window.__locked = true; document.dispatchEvent(new Event('visibilitychange')); }")
    pg.wait_for_timeout(1000)
    res['locked'] = pg.evaluate(ATTR)
    pg.evaluate("() => { window.__locked = false; document.dispatchEvent(new Event('visibilitychange')); }")
    pg.wait_for_timeout(500)
    res['unlocked'] = pg.evaluate(ATTR)
    res['errors'] = errs
    ctx.close(); b.close()
print(json.dumps(res, indent=1))
