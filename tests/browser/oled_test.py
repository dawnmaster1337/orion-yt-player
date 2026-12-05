"""OLED black follows the theme YouTube actually draws, not the darker-dark-theme attribute.

Real mobile YouTube (measured 05/12/2026) puts `darker-dark-theme` on <html> in BOTH light and dark theme;
the theme itself comes from CSS (body text rgb(15,15,15) in light, rgb(241,241,241) in dark).
Usage: python3 oled_test.py <script.user.js> <tag>
"""
import os
import sys, json
from playwright.sync_api import sync_playwright
SCRIPT = open(sys.argv[1]).read()
TAG = sys.argv[2]

def page_html(bg, fg):
    return f'''<!doctype html><html darker-dark-theme><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>
 body{{margin:0;background:{bg};color:{fg};font-family:-apple-system,Roboto,Arial,sans-serif}}
 ytm-mobile-topbar-renderer{{position:fixed;top:0;left:0;right:0;height:48px;background:{bg};z-index:3;display:flex;align-items:center;padding:0 12px}}
 ytm-app{{display:block;padding-top:48px}}
 ytm-rich-item-renderer{{display:block;margin-bottom:24px}} .thumb{{aspect-ratio:16/9;background:#888}}
</style></head><body><ytm-mobile-topbar-renderer>YouTube</ytm-mobile-topbar-renderer><ytm-app>
<ytm-rich-item-renderer><ytm-media-item><a href="/watch?v=x0000000001"><div class="thumb"></div><h3 class="media-item-headline">A video</h3></a></ytm-media-item></ytm-rich-item-renderer>
</ytm-app></body></html>'''

GM = """window.GM_getValue=(k,d)=>d; window.GM_setValue=()=>{}; window.GM_registerMenuCommand=()=>{};
window.GM_addStyle=(css)=>{const s=document.createElement('style');s.textContent=css;(document.head||document.documentElement).appendChild(s);return s;};
window.GM_addElement=(t,a)=>{const e=document.createElement(t);Object.assign(e,a);document.documentElement.appendChild(e);return e;};
window.GM_info={injectInto:'page',script:{version:'t'}}; window.GM_xmlhttpRequest=()=>{}; window.unsafeWindow=window;"""
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(**({"channel": os.environ["PW_CHANNEL"]} if os.environ.get("PW_CHANNEL") else {}))
    errs = []
    for name, bg, fg in (('light', '#ffffff', '#0f0f0f'), ('dark', '#0f0f0f', '#f1f1f1')):
        ctx = b.new_context(viewport={"width": 402, "height": 874}, device_scale_factor=2, has_touch=True, is_mobile=True)
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append(str(e)[:200]))
        html = page_html(bg, fg)
        pg.route(lambda u: u.startswith("https://m.youtube.com"), (lambda body: (lambda r: r.fulfill(status=200, content_type="text/html", body=body)))(html))
        pg.route(lambda u: "ytimg" in u, lambda r: r.fulfill(status=404, body=""))
        pg.add_init_script(GM + "\nwindow.__S=" + json.dumps(SCRIPT) + ";(function(){const go=()=>(0,eval)(window.__S); if(document.documentElement) go(); else new MutationObserver((m,o)=>{ if(document.documentElement){o.disconnect(); go();} }).observe(document,{childList:true}); })();")
        pg.goto("https://m.youtube.com/")
        pg.wait_for_timeout(700)
        res[name] = pg.evaluate("""() => ({ oled: document.documentElement.hasAttribute('data-ytao-oled'),
          attr: document.documentElement.hasAttribute('darker-dark-theme'),
          bodyColor: getComputedStyle(document.body).color, bodyBg: getComputedStyle(document.body).backgroundColor })""")
        pg.screenshot(path=f"{TAG}-oled-{name}.png")
        ctx.close()
    res['errors'] = errs
    b.close()
print(json.dumps(res, indent=1))
