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
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
    pg.route(lambda u: u.startswith("https://m.youtube.com"), lambda r: r.fulfill(status=200, content_type="text/html", body=HTML.replace('<video class="html5-main-video" muted></video>', '')))
    pg.route(lambda u: "ytimg" in u, lambda r: r.fulfill(status=404, body=""))
    pg.add_init_script(GM + "\nwindow.__S=" + json.dumps(SCRIPT) + ";(function(){const go=()=>(0,eval)(window.__S); if(document.documentElement) go(); else new MutationObserver((m,o)=>{ if(document.documentElement){o.disconnect(); go();} }).observe(document,{childList:true}); })();")
    pg.goto("https://m.youtube.com/watch?v=BKlum202200")
    pg.evaluate("""() => { const mp = document.getElementById('movie_player');
      mp.getPlayerResponse = () => ({ videoDetails: { videoId: 'BKlum202200', shortDescription: '00:00 a\\n01:00 b' } });
      mp.getDuration = () => 10804; mp.getVideoStats = () => ({});
      // a stray video elsewhere (e.g. an inline preview) plays
      const stray = document.createElement('video'); document.body.appendChild(stray); stray.dispatchEvent(new Event('playing')); }""")
    pg.wait_for_timeout(2000)
    st = lambda: pg.evaluate("(() => { const b = document.getElementById('ytao-bar'); return b ? (b.hidden ? 'hidden' : 'shown') : 'none'; })()")
    res['no_player_video'] = st()
    res['youtube_player_tappable'] = pg.evaluate("document.elementFromPoint(200, 110).closest('#player-container-id') ? true : document.elementFromPoint(200,110).outerHTML.slice(0,80)")
    # user taps YouTube's player -> YouTube creates the video and it plays
    pg.evaluate("""() => { const v = document.createElement('audio'); Object.defineProperty(v, 'currentSrc', { get: () => 'blob:https://m.youtube.com/x' });
      Object.defineProperty(v, 'paused', { get: () => false }); Object.defineProperty(v, 'readyState', { get: () => 4 });
      Object.defineProperty(v, 'currentTime', { get: () => 61, set: (x) => { window.__set = x; } });
      document.body.appendChild(v); v.dispatchEvent(new Event('playing')); }""")
    pg.wait_for_timeout(500)
    res['after_player_video_plays'] = st()
    res['bar_time'] = pg.evaluate("(document.querySelector('#ytao-bar .ytao-b-time')||{}).textContent")
    res['why'] = pg.evaluate("document.documentElement.getAttribute('data-ytao-barwhy')")
    res['evlog'] = pg.evaluate("document.documentElement.getAttribute('data-ytao-evlog')")
    res['errors'] = errs
    b.close()
print(json.dumps(res, indent=1))
