import os
import sys, json
from playwright.sync_api import sync_playwright
SCRIPT = open(sys.argv[1]).read()
DESC = "Bryan Kearney live at Luminosity Beach Festival 2022.\\n\\nTracklist:\\n00:00 Intro\\n04:12 Bryan Kearney - Open Your Eyes\\n1:02:03 Karney - Wall of Sound\\n\\nFollow Bryan: https://www.instagram.com/bryankearney\\nTickets: https://luminosity.net/tickets."
HTML = '''<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
 body{margin:0;background:#0f0f0f;color:#f1f1f1;font-family:-apple-system,Roboto,Arial,sans-serif}
 header{height:48px;display:flex;align-items:center;padding:0 12px;font-weight:700;font-size:20px;background:#212121}
 #player-container-id{aspect-ratio:16/9;background:#000;position:relative}
 #movie_player{position:absolute;inset:0} .html5-video-container{position:absolute;inset:0} video{width:100%;height:100%}
 ytm-slim-video-information-renderer{display:block;padding:12px} h2{margin:0;font-size:18px;line-height:24px}
 .sub{color:#aaa;font-size:12px;margin-top:4px}
 ytm-slim-video-action-bar-renderer{display:flex;gap:8px;padding:4px 12px;overflow:hidden}
 .chip{background:#272727;border-radius:18px;padding:8px 14px;font-size:14px;white-space:nowrap}
 .comments{margin:12px;padding:12px;background:#1d1d1d;border-radius:12px;color:#aaa}
</style></head><body><header>▶ YouTube</header>
<div id="player-container-id"><div id="movie_player" class="html5-video-player"><div class="html5-video-container"><video class="html5-main-video"></video></div></div></div>
<ytm-slim-video-information-renderer><h2>Bryan Kearney LIVE @ Luminosity Beach Festival 2022</h2><div class="sub">@bryankearney · 1.6k likes · 123k views · 4 yr ago · more</div></ytm-slim-video-information-renderer>
<ytm-slim-video-action-bar-renderer><span class="chip">👍 1.6K | 👎</span><span class="chip">Share</span><span class="chip">Save</span><span class="chip">Download</span></ytm-slim-video-action-bar-renderer>
<div class="comments">Comments 312 — tap to view</div><div style="height:300px"></div>
</body></html>'''
GM = """window.GM_getValue=(k,d)=>d; window.GM_setValue=()=>{}; window.GM_registerMenuCommand=()=>{};
window.GM_addStyle=(css)=>{const s=document.createElement('style');s.textContent=css;(document.head||document.documentElement).appendChild(s);return s;};
window.GM_addElement=(t,a)=>{const e=document.createElement(t);Object.assign(e,a);document.documentElement.appendChild(e);return e;};
window.GM_info={injectInto:'page',script:{version:'t'}}; window.GM_xmlhttpRequest=()=>{}; window.unsafeWindow=window;"""
with sync_playwright() as p:
    b = p.chromium.launch(**({"channel": os.environ["PW_CHANNEL"]} if os.environ.get("PW_CHANNEL") else {}))
    pg = b.new_page(viewport={"width":402,"height":874}, device_scale_factor=2)
    pg.on("pageerror", lambda e: print("pageerror:", str(e)[:200]))
    pg.route(lambda u: u.startswith("https://m.youtube.com"), lambda r: r.fulfill(status=200, content_type="text/html", body=HTML))
    pg.add_init_script(GM + "\nwindow.__S=" + json.dumps(SCRIPT) + ";(function(){const go=()=>(0,eval)(window.__S); if(document.documentElement) go(); else new MutationObserver((m,o)=>{ if(document.documentElement){o.disconnect(); go();} }).observe(document,{childList:true}); })();")
    pg.goto("https://m.youtube.com/watch?v=BKlum2022")
    pg.evaluate("""() => { const mp = document.getElementById('movie_player');
      mp.getPlayerResponse = () => ({ videoDetails: { videoId: 'BKlum2022', viewCount: '123456', shortDescription: "%s" },
        microformat: { playerMicroformatRenderer: { publishDate: '2022-03-05' } } });
      mp.getVideoStats = () => ({ afmt: '251' });
      const v = document.querySelector('video');
      Object.defineProperty(v, 'readyState', { get: () => 1 }); Object.defineProperty(v, 'videoWidth', { get: () => 0 });
      document.documentElement.setAttribute('data-ytao-skipped','2');
      v.dispatchEvent(new Event('loadedmetadata')); }""" % DESC)
    pg.wait_for_timeout(5200)
    pg.screenshot(path="watch-collapsed.png")
    pill = pg.locator('#ytao-pill'); bb = pill.bounding_box()
    pg.mouse.click(bb['x']+bb['width']/2, bb['y']+bb['height']/2)
    pg.wait_for_timeout(300)
    pg.screenshot(path="watch-expanded.png")
    b.close()
