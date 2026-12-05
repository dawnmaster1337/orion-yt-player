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
    pg.on("pageerror", lambda e: errs.append(str(e)[:150]))
    pg.route(lambda u: u.startswith("https://m.youtube.com"), lambda r: r.fulfill(status=200, content_type="text/html", body=HTML))
    pg.add_init_script(GM + "\nwindow.__S=" + json.dumps(SCRIPT) + ";(function(){const go=()=>(0,eval)(window.__S); if(document.documentElement) go(); else new MutationObserver((m,o)=>{ if(document.documentElement){o.disconnect(); go();} }).observe(document,{childList:true}); })();")
    pg.goto("https://m.youtube.com/watch?v=BKlum202200")
    pg.evaluate("""() => { const mp = document.getElementById('movie_player');
      mp.getPlayerResponse = () => ({ videoDetails: { videoId: 'BKlum202200', viewCount: '123456', shortDescription: 'Tracklist:\\n00:00 Intro\\n04:12 Open Your Eyes' }, microformat: { playerMicroformatRenderer: { publishDate: '2022-03-05' } } });
      mp.getVideoStats = () => ({ afmt: '251' }); mp.unMute = () => { window.__unmuteCalled = true; };
      const v = document.querySelector('video'); v.muted = true;
      Object.defineProperty(v, 'readyState', { get: () => 1 }); Object.defineProperty(v, 'videoWidth', { get: () => 0 });
      v.dispatchEvent(new Event('loadedmetadata')); }""")
    pg.wait_for_timeout(2500)
    res['before_tap_muted'] = pg.evaluate("document.querySelector('video').muted")
    pg.screenshot(path=f"{TAG}-watch.png")
    m = pg.evaluate("""() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return {top: Math.round(b.top), h: Math.round(b.height), w: Math.round(b.width), left: Math.round(b.left), right: Math.round(innerWidth - b.right)}; };
      const btn = document.querySelector('[data-ytao-menu] button, .media-item-menu button');
      return { compact: document.documentElement.getAttribute('data-ytao-compact'), oled: document.documentElement.hasAttribute('data-ytao-oled'),
        bodyBg: getComputedStyle(document.body).backgroundColor, player: r('#player'), info: r('ytm-slim-video-information-renderer'),
        pill: r('#ytao-pill'), menuBtn: btn && (()=>{const b=btn.getBoundingClientRect(); return Math.round(b.width)+'x'+Math.round(b.height);})(),
        menuDot: (()=>{const e=document.querySelector('[data-ytao-menu], .media-item-menu'); const b=e.getBoundingClientRect(); return Math.round(b.width)+'x'+Math.round(b.height);})(),
        title: (()=>{const e=document.querySelector('[data-ytao-card] h3'); return e ? getComputedStyle(e).fontSize + ' x zoom' : null;})(),
        cardW: r('[data-ytao-card]') }; }""")
    res.update(m)
    # trusted tap on the page -> auto-unmute
    pg.touchscreen.tap(200, 205)
    pg.wait_for_timeout(200)
    res['after_tap_muted'] = pg.evaluate("document.querySelector('video').muted")
    res['unMute_api_called'] = pg.evaluate("!!window.__unmuteCalled")
    # open the sheet
    pb = pg.locator('#ytao-pill').bounding_box()
    pg.touchscreen.tap(pb['x']+pb['width']/2, pb['y']+pb['height']/2)
    pg.wait_for_timeout(300)
    res['diag_closed_after_open'] = pg.evaluate("(() => { const d = document.getElementById('ytao-diag'); return !d || d.hidden; })()")  # the tap's follow-up click must not hit Details
    res['sheet'] = pg.evaluate("""() => { const p = document.getElementById('ytao-panel'); const b = p.getBoundingClientRect();
      const seg = p.querySelector('.ytao-p-seg button').getBoundingClientRect(); const cl = p.querySelector('.ytao-p-close').getBoundingClientRect();
      return { open: !p.hidden, left: Math.round(b.left), right: Math.round(innerWidth - b.right), segH: Math.round(seg.height), closeBtn: Math.round(cl.width)+'x'+Math.round(cl.height) }; }""")
    pg.screenshot(path=f"{TAG}-sheet.png")
    # make a batched change (audio quality) -> Apply must stay above a ~96pt bottom toolbar
    pg.evaluate("""() => { const t = document.createElement('div'); t.id='fake-toolbar'; t.style.cssText='position:fixed;left:0;right:0;bottom:0;height:96px;background:rgba(255,0,0,.5);z-index:2147483647;pointer-events:none'; document.body.appendChild(t); }""")
    hb2 = pg.locator('#ytao-panel .ytao-p-row').nth(1).locator('button').nth(1)
    bb = hb2.bounding_box(); pg.touchscreen.tap(bb['x']+bb['width']/2, bb['y']+bb['height']/2)
    pg.wait_for_timeout(300)
    res['after_change'] = pg.evaluate("""() => { const p = document.getElementById('ytao-panel'); const b = p.getBoundingClientRect(); const a = p.querySelector('.ytao-p-apply');
      const ab = a && a.getBoundingClientRect(); const hit = a && document.elementsFromPoint(ab.left+ab.width/2, ab.top+ab.height/2).find(e=>e.id!=='fake-toolbar');
      return { panelTop: Math.round(b.top), panelBottom: Math.round(b.bottom), innerH: innerHeight, scrollable: p.scrollHeight > p.clientHeight,
        apply: ab && {top: Math.round(ab.top), bottom: Math.round(ab.bottom), w: Math.round(ab.width), h: Math.round(ab.height)}, applyHittable: !!(hit && hit.closest && hit.closest('.ytao-p-apply')),
        clearOfToolbar: b.bottom <= innerHeight - 96 }; }""")
    pg.screenshot(path=f"{TAG}-sheet-changed.png")
    pg.evaluate("document.getElementById('fake-toolbar').remove()")
    # swipe down on the header -> closes
    hb = pg.locator('#ytao-panel .ytao-p-head').bounding_box()
    x, y = hb['x'] + 60, hb['y'] + hb['height']/2
    pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x, y+40, steps=4); pg.mouse.move(x, y+120, steps=6); pg.mouse.up()
    pg.wait_for_timeout(300)
    res['sheet_after_swipe_open'] = pg.evaluate("!document.getElementById('ytao-panel').hidden")
    res['errors'] = errs
    b.close()
print(json.dumps(res, indent=1))
