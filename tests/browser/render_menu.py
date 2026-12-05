import os
import sys, json
from playwright.sync_api import sync_playwright
SCRIPT = open(sys.argv[1]).read()
OUT = sys.argv[2]
items = [
 ("The Victorian Election Results Explained: What Happened and What Comes Next", "friendlyjordies", "64k views", "7 days ago", "1:01:21"),
 ("Our Government Is Shameless (Again) - The Week in Politics", "Punter's Politics", "22k views", "2 days ago", "11:50"),
 ("New Zine, New Game: Warhammer Weekly 11192026", "Vince Venturella", "3.9k views", "1 day ago", "1:16:15"),
 ("S16E10 – Keeping It Synth: The State of Synth 2026", "Nightride FM", "643 views", "3 days ago", "1:48:39"),
 ("Magic The Gathering Booster Box Investing in 2026", "Alpha Investments", "18k views", "5 days ago", "55:22"),
 ("Adventures in peacocking: Spellcaster (SMS Works)", "Pat Example | Video Works", "9.1k views", "6 days ago", "13:09"),
]
cards = "".join(f'''
 <ytm-rich-item-renderer class="item"><ytm-media-item use-vertical-layout>
  <a class="media-item-thumbnail-container" href="/watch?v=x{i}"><div class="thumb"></div><span class="dur">{d}</span></a>
  <div class="details">
   <div class="media-channel"><a href="/@c{i}"><ytm-profile-icon><img src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=="></ytm-profile-icon></a></div>
   <div class="media-item-info"><div class="media-item-metadata"><a href="/watch?v=x{i}"><h3 class="media-item-headline"><span>{t}</span></h3></a>
    <ytm-badge-and-byline-renderer class="YtmBadgeAndBylineRendererHost"><span class="YtmBadgeAndBylineRendererItemByline">{c}</span><span class="YtmBadgeAndBylineRendererSeparator"> • </span><span class="YtmBadgeAndBylineRendererItemByline">{v}</span><span class="YtmBadgeAndBylineRendererSeparator"> • </span><span class="YtmBadgeAndBylineRendererItemByline">{a}</span></ytm-badge-and-byline-renderer>
   </div></div>
   <div class="media-item-menu"><ytm-menu-renderer><button aria-label="Action menu">⋮</button></ytm-menu-renderer></div>
  </div></ytm-media-item></ytm-rich-item-renderer>''' for i,(t,c,v,a,d) in enumerate(items*3))
HTML = f'''<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
 body{{margin:0;background:#0f0f0f;color:#f1f1f1;font-family:-apple-system,Roboto,Arial,sans-serif}}
 /* approximation of YouTube mweb card CSS */
 ytm-rich-item-renderer{{display:block;margin-bottom:24px}}
 ytm-media-item{{display:block}}
 .media-item-thumbnail-container{{display:block;position:relative}}
 .thumb{{aspect-ratio:16/9;background:linear-gradient(135deg,#3a4a6a,#7a3a5a);border-radius:8px}}
 .dur{{position:absolute;right:6px;bottom:6px;background:rgba(0,0,0,.8);font-size:12px;padding:1px 4px;border-radius:4px}}
 .details{{display:flex;margin-top:12px;padding:0 12px}}
 .media-channel{{margin-right:12px;flex-shrink:0}} ytm-profile-icon{{display:block;width:36px;height:36px;border-radius:50%;background:#888;overflow:hidden}}
 .media-item-info{{flex:1;min-width:0}}
 h3.media-item-headline{{margin:0 0 4px;font-size:16px;line-height:22px;font-weight:500;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}}
 a{{color:inherit;text-decoration:none}}
 .YtmBadgeAndBylineRendererHost{{font-size:14px;line-height:20px;color:#aaa;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}}
 .media-item-menu{{flex-shrink:0;width:40px;text-align:center}} .media-item-menu button{{background:none;border:0;color:#fff;font-size:22px;width:40px;height:40px}}
</style></head><body><div id="player-container-id" style="position:sticky;top:0;z-index:1;aspect-ratio:16/9;background:#000"></div><div style="height:12px"></div><ytm-rich-grid-renderer><div class="rich-grid-renderer-contents">{cards}</div></ytm-rich-grid-renderer></body></html>'''
GM = """
window.GM_getValue=(k,d)=>d; window.GM_setValue=()=>{}; window.GM_registerMenuCommand=()=>{};
window.GM_addStyle=(css)=>{const s=document.createElement('style');s.textContent=css;(document.head||document.documentElement).appendChild(s);return s;};
window.GM_addElement=(t,a)=>{const e=document.createElement(t);Object.assign(e,a);document.documentElement.appendChild(e);return e;};
window.GM_info={injectInto:'page',script:{version:'t'}}; window.GM_xmlhttpRequest=()=>{}; window.unsafeWindow=window;
"""
with sync_playwright() as p:
    b = p.chromium.launch(**({"channel": os.environ["PW_CHANNEL"]} if os.environ.get("PW_CHANNEL") else {}))
    pg = b.new_page(viewport={"width":402,"height":874}, device_scale_factor=2)
    pg.route(lambda u: u.startswith("https://m.youtube.com"), lambda r: r.fulfill(status=200, content_type="text/html", body=HTML))
    pg.add_init_script(GM + "\nwindow.__S=" + json.dumps(SCRIPT) + ";(function(){const go=()=>(0,eval)(window.__S); if(document.documentElement) go(); else new MutationObserver((m,o)=>{ if(document.documentElement){o.disconnect(); go();} }).observe(document,{childList:true}); })();")
    pg.on("pageerror", lambda e: print("pageerror:", str(e)[:200]))
    pg.goto("https://m.youtube.com/watch?v=abcdefghijk")
    pg.wait_for_timeout(1500)
    info = pg.evaluate("""() => ({grid: document.documentElement.getAttribute('data-ytao-grid'),
      cards: document.querySelectorAll('[data-ytao-card]').length, menus: document.querySelectorAll('[data-ytao-menu]').length,
      avatars: document.querySelectorAll('[data-ytao-avatar]').length, texts: document.querySelectorAll('[data-ytao-text]').length,
      x:1})""")
    print(json.dumps(info))
    pg.evaluate('window.scrollTo(0, 330)'); pg.wait_for_timeout(300)
    print('menu size', pg.evaluate("(()=>{const m=document.querySelector('[data-ytao-menu], .media-item-menu');const r=m.getBoundingClientRect();return Math.round(r.width)+'x'+Math.round(r.height)})()"))
    pg.screenshot(path=OUT, clip={"x":0,"y":0,"width":402,"height":620})
    b.close()
