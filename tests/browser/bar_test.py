import os
import sys, json
from playwright.sync_api import sync_playwright
SCRIPT = open(sys.argv[1]).read()
TAG = sys.argv[2]
cards = "".join(f'''<ytm-rich-item-renderer class="item"><ytm-media-item use-vertical-layout>
  <a class="media-item-thumbnail-container" href="/watch?v=x{i:010d}"><div class="thumb"></div><span class="dur">1:0{i}:21</span></a>
  <div class="details"><div class="media-channel"><a href="/@c{i}"><ytm-profile-icon><img src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=="></ytm-profile-icon></a></div>
   <div class="media-item-info"><div class="media-item-metadata"><a href="/watch?v=x{i:010d}"><h3 class="media-item-headline"><span>Related live set number {i} at a beach festival somewhere warm</span></h3></a>
    <ytm-badge-and-byline-renderer class="YtmBadgeAndBylineRendererHost"><span class="YtmBadgeAndBylineRendererItemByline">Channel {i}</span><span class="YtmBadgeAndBylineRendererSeparator"> • </span><span class="YtmBadgeAndBylineRendererItemByline">{i}2k views</span></ytm-badge-and-byline-renderer></div></div>
   <div class="media-item-menu"><ytm-menu-renderer><button aria-label="Action menu">⋮</button></ytm-menu-renderer></div></div>
 </ytm-media-item></ytm-rich-item-renderer>''' for i in range(9))
HTML = f'''<!doctype html><html darker-dark-theme><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>
 body{{margin:0;background:#0f0f0f;color:#f1f1f1;font-family:-apple-system,Roboto,Arial,sans-serif}}
 ytm-mobile-topbar-renderer{{position:fixed;top:0;left:0;right:0;height:48px;background:#212121;z-index:3;display:flex;align-items:center;padding:0 12px;font-weight:700;font-size:20px}}
 ytm-app{{display:block;padding-top:48px}}
 .player-container.sticky-player{{position:fixed;top:48px;left:0;right:0;z-index:2;overflow:hidden}}
 .player-container .player-size{{position:relative;width:100%;padding-bottom:56.25%;overflow:hidden;background:#000}}
 #movie_player{{position:absolute;inset:0}} .html5-video-container{{position:absolute;inset:0}} video{{width:100%;height:100%}}
 .player-placeholder{{padding-bottom:56.25%}}
 ytm-slim-video-information-renderer{{display:block;padding:12px}} h2{{margin:0;font-size:18px;line-height:24px}} .sub{{color:#aaa;font-size:12px;margin-top:4px}}
 ytm-slim-video-action-bar-renderer{{display:flex;gap:8px;padding:4px 12px}} .chip{{background:#272727;border-radius:18px;padding:8px 14px;font-size:14px}}
 ytm-rich-item-renderer{{display:block;margin-bottom:24px}} ytm-media-item{{display:block}} .media-item-thumbnail-container{{display:block;position:relative}}
 .thumb{{aspect-ratio:16/9;background:linear-gradient(135deg,#3a4a6a,#7a3a5a);border-radius:8px}}
 .dur{{position:absolute;right:6px;bottom:6px;background:rgba(0,0,0,.8);font-size:12px;padding:1px 4px;border-radius:4px}}
 .details{{display:flex;margin-top:12px;padding:0 12px}} .media-channel{{margin-right:12px}} ytm-profile-icon{{display:block;width:36px;height:36px;border-radius:50%;background:#888}}
 .media-item-info{{flex:1;min-width:0}} h3.media-item-headline{{margin:0 0 4px;font-size:16px;line-height:22px;font-weight:500;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}}
 a{{color:inherit;text-decoration:none}} .YtmBadgeAndBylineRendererHost{{font-size:14px;line-height:20px;color:#aaa}}
 .media-item-menu{{flex-shrink:0;width:40px}} .media-item-menu button{{background:none;border:0;color:#fff;font-size:22px;width:40px;height:40px}}
</style></head><body><ytm-mobile-topbar-renderer>▶ YouTube</ytm-mobile-topbar-renderer><ytm-app>
<div id="player-container-id" class="player-container sticky-player"><div id="player" class="player-size"><div id="movie_player" class="html5-video-player"><div class="html5-video-container"><video class="html5-main-video" muted></video></div></div></div></div>
<ytm-watch><div class="player-placeholder"></div>
<ytm-slim-video-information-renderer><h2>Bryan Kearney LIVE @ Luminosity Beach Festival 2022</h2><div class="sub">@bryankearney · 1.6k likes · 123k views · 4 yr ago · more</div></ytm-slim-video-information-renderer>
<ytm-slim-video-action-bar-renderer><span class="chip">👍 1.6K</span><span class="chip">Share</span><span class="chip">Save</span></ytm-slim-video-action-bar-renderer>
<ytm-item-section-renderer><div class="rich-grid-renderer-contents" id="related">{cards}</div></ytm-item-section-renderer>
</ytm-watch></ytm-app></body></html>'''
GM = """window.GM_getValue=(k,d)=>d; window.GM_setValue=()=>{}; window.GM_registerMenuCommand=()=>{};
window.GM_addStyle=(css)=>{const s=document.createElement('style');s.textContent=css;(document.head||document.documentElement).appendChild(s);return s;};
window.GM_addElement=(t,a)=>{const e=document.createElement(t);Object.assign(e,a);document.documentElement.appendChild(e);return e;};
window.GM_info={injectInto:'page',script:{version:'t'}}; window.GM_xmlhttpRequest=()=>{}; window.unsafeWindow=window;"""
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(**({"channel": os.environ["PW_CHANNEL"]} if os.environ.get("PW_CHANNEL") else {}))
    ctx = b.new_context(viewport={"width":402,"height":874}, device_scale_factor=2, has_touch=True, is_mobile=True)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
    pg.route(lambda u: u.startswith("https://m.youtube.com"), lambda r: r.fulfill(status=200, content_type="text/html", body=HTML))
    pg.route(lambda u: "ytimg" in u, lambda r: r.fulfill(status=404, body=""))
    pg.add_init_script(GM + "\nwindow.__S=" + json.dumps(SCRIPT) + ";(function(){const go=()=>(0,eval)(window.__S); if(document.documentElement) go(); else new MutationObserver((m,o)=>{ if(document.documentElement){o.disconnect(); go();} }).observe(document,{childList:true}); })();")
    pg.goto("https://m.youtube.com/watch?v=BKlum202200")
    pg.evaluate("""() => { const mp = document.getElementById('movie_player'); window.__t = 24; window.__paused = true;
      mp.getPlayerResponse = () => ({ videoDetails: { videoId: 'BKlum202200', viewCount: '115499', shortDescription: 'Live from the beach\\nTracklist:\\n00:00 Intro\\n04:12 Bryan Kearney - Open Your Eyes\\n1:02:30 Track Three (Extended Mix)\\n2:15:00 - Closing tune' }, microformat: { playerMicroformatRenderer: { publishDate: '2023-07-12' } } });
      mp.getVideoStats = () => ({ afmt: '251' }); mp.getDuration = () => 10804; mp.getCurrentTime = () => window.__t;
      mp.seekTo = (t) => { window.__t = t; window.__seeks = (window.__seeks||[]).concat([Math.round(t)]); document.querySelector('video').dispatchEvent(new Event('seeked')); };
      mp.nextVideo = () => { window.__next = (window.__next||0)+1; };
      mp.playVideo = () => { window.__plays = (window.__plays||0)+1; window.__paused = false; document.querySelector('video').dispatchEvent(new Event('play')); };
      mp.pauseVideo = () => { window.__paused = true; document.querySelector('video').dispatchEvent(new Event('pause')); };
      const v = document.querySelector('video');
      Object.defineProperty(v, 'currentTime', { get: () => window.__t, set: (x) => { window.__t = x; } });
      Object.defineProperty(v, 'paused', { get: () => window.__paused });
      Object.defineProperty(v, 'readyState', { get: () => 1 }); Object.defineProperty(v, 'videoWidth', { get: () => 0 });
      v.dispatchEvent(new Event('loadedmetadata')); }""")
    pg.wait_for_timeout(2000)
    res['before_playing_hidden'] = pg.evaluate("document.getElementById('ytao-bar') ? document.getElementById('ytao-bar').hidden : 'none'")
    # hostile page: a YouTube-style document-level capture handler that swallows every tap
    pg.evaluate("for (const t of ['touchstart','touchend','click','pointerdown','pointerup']) document.addEventListener(t, (e) => { e.stopPropagation(); }, true)")
    pg.evaluate("document.querySelector('video').dispatchEvent(new Event('playing'))")
    pg.wait_for_timeout(200)
    res['fwd_flip'] = pg.evaluate("document.querySelector('#ytao-bar .ytao-b-fwd path').getAttribute('transform')")
    def state():
        return pg.evaluate("""() => { const b = document.getElementById('ytao-bar'); if (!b) return null; const r = b.getBoundingClientRect(); const pl = document.getElementById('player').getBoundingClientRect();
          const info = document.querySelector('ytm-slim-video-information-renderer').getBoundingClientRect();
          const btn = (s) => { const e = b.querySelector(s).getBoundingClientRect(); return Math.round(e.width)+'x'+Math.round(e.height); };
          return { hidden: b.hidden, top: Math.round(r.top), h: Math.round(r.height), w: Math.round(r.width), playerH: Math.round(pl.height), infoTop: Math.round(info.top),
            ch: b.querySelector('.ytao-b-ch').textContent, time: b.querySelector('.ytao-b-time').textContent, play: b.querySelector('.ytao-b-play').getAttribute('aria-label'),
            marks: b.querySelectorAll('.ytao-b-mark').length, nums: [...b.querySelectorAll('.ytao-b-num')].map(n=>n.textContent).join(','),
            btnPrev: btn('.ytao-b-prev'), btnPlay: btn('.ytao-b-play'), scrubH: Math.round(b.querySelector('.ytao-b-scrub').getBoundingClientRect().height),
            seeks: window.__seeks || [], next: window.__next || 0, t: window.__t, scrollW: document.documentElement.scrollWidth }; }""")
    res['initial'] = state()
    pg.screenshot(path=f"{TAG}-bar.png", clip={"x":0,"y":0,"width":402,"height":340})
    def tap(sel):
        bb = pg.locator('#ytao-bar ' + sel).bounding_box(); pg.touchscreen.tap(bb['x']+bb['width']/2, bb['y']+bb['height']/2); pg.wait_for_timeout(150)
    tap('.ytao-b-play'); res['after_play'] = state()['play']; res['play_calls'] = pg.evaluate("window.__plays||0")
    tap('.ytao-b-play'); res['after_pause'] = state()['play']; tap('.ytao-b-play'); res['play_calls2'] = pg.evaluate("window.__plays||0")
    tap('.ytao-b-fwd'); tap('.ytao-b-back'); tap('.ytao-b-back')
    res['skips_t'] = pg.evaluate("window.__t")      # 24 +10 -10 -10 = 14
    tap('.ytao-b-next'); res['next1'] = pg.evaluate("window.__t")   # -> 252 (4:12)
    tap('.ytao-b-next'); res['next2'] = pg.evaluate("window.__t")   # -> 3750
    pg.evaluate("window.__t = 3760"); tap('.ytao-b-prev'); res['prev_restart'] = pg.evaluate("window.__t")  # 10s in -> restart track 3750
    tap('.ytao-b-prev'); res['prev_back'] = pg.evaluate("window.__t")  # at start -> 252
    pg.evaluate("window.__t = 9000"); tap('.ytao-b-next'); tap('.ytao-b-next'); res['next_last'] = [pg.evaluate("window.__t"), pg.evaluate("window.__next||0")]
    # touch drag via CDP: to 25%
    pg.wait_for_timeout(900)
    sb = pg.locator('#ytao-bar .ytao-b-scrub').bounding_box()
    cdp = ctx.new_cdp_session(pg); yy = sb['y'] + sb['height']/2
    def tp(typ, x): cdp.send('Input.dispatchTouchEvent', {'type': typ, 'touchPoints': ([] if typ=='touchEnd' else [{'x': x, 'y': yy}])})
    tp('touchStart', sb['x']+30); tp('touchMove', sb['x']+sb['width']*0.15); tp('touchMove', sb['x']+sb['width']*0.25)
    res['touch_preview'] = pg.evaluate("document.querySelector('#ytao-bar .ytao-b-time').textContent")
    tp('touchEnd', 0); pg.wait_for_timeout(150)
    res['touch_drag_t'] = round(pg.evaluate("window.__t"))
    pg.wait_for_timeout(900)
    # drag scrubber to the middle
    sb = pg.locator('#ytao-bar .ytao-b-scrub').bounding_box()
    y = sb['y'] + sb['height']/2
    pg.mouse.move(sb['x'] + 20, y); pg.mouse.down(); pg.mouse.move(sb['x'] + sb['width']*0.3, y, steps=4)
    res['drag_preview'] = pg.evaluate("document.querySelector('#ytao-bar .ytao-b-time').textContent")
    pg.mouse.move(sb['x'] + sb['width']/2, y, steps=4); pg.mouse.up(); pg.wait_for_timeout(100)
    res['after_drag_t'] = round(pg.evaluate("window.__t"))
    res['final'] = state()
    pg.screenshot(path=f"{TAG}-bar2.png", clip={"x":0,"y":0,"width":402,"height":340})
    # failed play -> strip handed back to YouTube + toast
    pg.evaluate("window.__paused = true; document.getElementById('movie_player').playVideo = () => {}; HTMLMediaElement.prototype.play = function(){ return Promise.reject(new DOMException('x','NotAllowedError')); }; document.querySelector('video').dispatchEvent(new Event('pause'))")
    pg.wait_for_timeout(200)
    tap('.ytao-b-play'); pg.wait_for_timeout(1800)
    res['failed_play'] = pg.evaluate("({hidden: document.getElementById('ytao-bar').hidden, toast: (document.getElementById('ytao-toast')||{}).textContent, dbg: document.documentElement.getAttribute('data-ytao-bardbg')})")
    pg.evaluate("document.querySelector('video').dispatchEvent(new Event('playing'))"); pg.wait_for_timeout(200)
    res['back_after_playing'] = pg.evaluate("!document.getElementById('ytao-bar').hidden")
    # landscape hides the bar
    pg.set_viewport_size({"width":874,"height":402}); pg.wait_for_timeout(300)
    res['landscape_hidden'] = pg.evaluate("document.getElementById('ytao-bar').hidden")
    res['errors'] = errs
    b.close()
print(json.dumps(res, indent=1))
