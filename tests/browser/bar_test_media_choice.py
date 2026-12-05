"""Media element choice: the player holds an empty placeholder <video class="html5-main-video"> (no src)
while YouTube actually plays through an <audio> that has a src (Audio mode, measured 05/12/2026).
The bar, its time label and the Details "Video element" line must follow the <audio>, for an <audio>
inside #movie_player and for one outside it.
Usage: python3 bar_test_media_choice.py <script.user.js> <tag>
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
 #movie_player{position:absolute;inset:0} .html5-video-container{position:absolute;inset:0} video{width:100%;height:100%}
 .player-placeholder{padding-bottom:56.25%}
 ytm-slim-video-information-renderer{display:block;padding:12px} h2{margin:0;font-size:18px;line-height:24px} .sub{color:#aaa;font-size:12px;margin-top:4px}
 ytm-slim-video-action-bar-renderer{display:flex;gap:8px;padding:4px 12px} .chip{background:#272727;border-radius:18px;padding:8px 14px;font-size:14px}
 .filler{height:1600px}
</style></head><body><ytm-mobile-topbar-renderer>YouTube</ytm-mobile-topbar-renderer><ytm-app>
<div id="player-container-id" class="player-container sticky-player"><div id="player" class="player-size"><div id="movie_player" class="html5-video-player"><div class="html5-video-container"><video class="video-stream html5-main-video"></video></div></div></div></div>
<ytm-watch><div class="player-placeholder"></div>
<ytm-slim-video-information-renderer><h2>Bryan Kearney LIVE @ Luminosity Beach Festival 2022</h2><div class="sub">@bryankearney · 1.6k likes · 123k views · more</div></ytm-slim-video-information-renderer>
<ytm-slim-video-action-bar-renderer><span class="chip">Like</span><span class="chip">Share</span><span class="chip">Save</span></ytm-slim-video-action-bar-renderer>
<div class="filler"></div>
</ytm-watch></ytm-app></body></html>'''
GM = """window.GM_getValue=(k,d)=>d; window.GM_setValue=()=>{}; window.GM_registerMenuCommand=()=>{};
window.GM_addStyle=(css)=>{const s=document.createElement('style');s.textContent=css;(document.head||document.documentElement).appendChild(s);return s;};
window.GM_addElement=(t,a)=>{const e=document.createElement(t);Object.assign(e,a);document.documentElement.appendChild(e);return e;};
window.GM_info={injectInto:'page',script:{version:'t'}}; window.GM_xmlhttpRequest=()=>{}; window.unsafeWindow=window;"""
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(**({"channel": os.environ["PW_CHANNEL"]} if os.environ.get("PW_CHANNEL") else {}))
    errs = []
    for where in ('inside', 'outside'):
        ctx = b.new_context(viewport={"width": 402, "height": 874}, device_scale_factor=2, has_touch=True, is_mobile=True)
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
        pg.route(lambda u: u.startswith("https://m.youtube.com"), lambda r: r.fulfill(status=200, content_type="text/html", body=HTML))
        pg.route(lambda u: "ytimg" in u, lambda r: r.fulfill(status=404, body=""))
        pg.add_init_script(GM + "\nwindow.__S=" + json.dumps(SCRIPT) + ";(function(){const go=()=>(0,eval)(window.__S); if(document.documentElement) go(); else new MutationObserver((m,o)=>{ if(document.documentElement){o.disconnect(); go();} }).observe(document,{childList:true}); })();")
        pg.goto("https://m.youtube.com/watch?v=BKlum202200")
        pg.evaluate("""() => { const mp = document.getElementById('movie_player');
          mp.getPlayerResponse = () => ({ videoDetails: { videoId: 'BKlum202200', shortDescription: '00:00 a\\n01:00 b' } });
          mp.getDuration = () => 10804; mp.getVideoStats = () => ({}); }""")
        pg.wait_for_timeout(1600)
        # YouTube's Audio mode: an <audio> with a blob: source plays; the placeholder <video> stays empty
        pg.evaluate("""(where) => { const a = document.createElement('audio'); a.className = 'video-stream html5-main-video';
          const url = URL.createObjectURL(new Blob());
          Object.defineProperty(a, 'currentSrc', { get: () => url });
          window.__t = 61;
          Object.defineProperty(a, 'currentTime', { get: () => window.__t, set: (x) => { window.__t = x; } });
          Object.defineProperty(a, 'paused', { get: () => false }); Object.defineProperty(a, 'readyState', { get: () => 4 });
          Object.defineProperty(a, 'duration', { get: () => 10804 });
          (where === 'inside' ? document.querySelector('#movie_player .html5-video-container') : document.body).appendChild(a);
          a.dispatchEvent(new Event('playing')); }""", where)
        pg.wait_for_timeout(500)
        r = {}
        r['bar'] = pg.evaluate("(() => { const b = document.getElementById('ytao-bar'); return b ? (b.hidden ? 'hidden' : 'shown') : 'none'; })()")
        r['why'] = pg.evaluate("document.documentElement.getAttribute('data-ytao-barwhy')")
        r['time1'] = pg.evaluate("(document.querySelector('#ytao-bar .ytao-b-time')||{}).textContent || null")
        pg.evaluate("() => { window.__t = 125; document.querySelector('audio').dispatchEvent(new Event('timeupdate')); }")
        pg.wait_for_timeout(1700)   # paint on timeupdate or at the latest on the next 1.5 s tick
        r['time2'] = pg.evaluate("(document.querySelector('#ytao-bar .ytao-b-time')||{}).textContent || null")
        r['src_attr'] = pg.evaluate("document.documentElement.getAttribute('data-ytao-src')")
        # Details: tap the pill, then the panel's Details link
        pb = pg.locator('#ytao-pill').bounding_box()
        if pb:
            pg.touchscreen.tap(pb['x'] + pb['width'] / 2, pb['y'] + pb['height'] / 2)
            pg.wait_for_timeout(300)
        pg.evaluate("() => { const l = document.querySelector('#ytao-panel .ytao-p-link'); if (l) l.click(); }")
        pg.wait_for_timeout(200)
        diag = pg.evaluate("(document.getElementById('ytao-diag')||{}).textContent || ''")
        r['video_line'] = next((l.strip() for l in diag.split('\n') if l.strip().startswith('Video element')), None)
        pg.screenshot(path=f"{TAG}-media-choice-{where}.png")
        res[where] = r
        ctx.close()
    res['errors'] = errs
    b.close()
print(json.dumps(res, indent=1))
