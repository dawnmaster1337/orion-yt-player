#!/usr/bin/env python3
"""Live scenarios: load the REAL m.youtube.com as an iPhone (402x874, touch, iPhone UA) with the userscript
injected and check six user-visible behaviours, one named scenario each. Not part of scripts/test.sh (needs the
network; YouTube changes under it). Companion to live_probe.py (same injection and GM_* shim).

Usage: .venv/bin/python tests/live/live_scenarios.py src/youtube-audio-only-orion.user.js [--engine chromium|webkit]
         [--only theme,ads,shorts,djset,spa,dates]
Writes tests/live/out/<run>-scenarios/{scenarios.json, <scenario>_<step>.png}. Prints a short summary.

Scenarios:
  theme   light vs dark colour scheme on search + watch: text colour, backgrounds, contrast, data-ytao-oled
  ads     ad renderers / "Sponsored" visible vs present on search + 3 watch pages (with an unscripted baseline)
  shorts  3 searches + a channel page and its tabs: visible Shorts; /shorts/<id> redirect to /watch?v=
  djset   long DJ set: bar verdict, track label, chapter marks, next-track tap moves currentTime
  spa     tap a related card on a playing watch page: URL, bar, #ytao-desc and media follow the new video
  dates   search cards with DD/MM/YYYY vs "ago"; /youtubei/v1/player requests (field mask, sizes)
Limits: desktop Chromium/WebKit on Linux is not iOS WebKit (codecs, MSE vs ManagedMediaSource, autoplay policy,
no Orion toolbar); logged out; region and A/B buckets are whatever this host gets.
"""
import json, os, re, sys, time, traceback
from playwright.sync_api import sync_playwright

args = [a for a in sys.argv[1:] if not a.startswith('--')]
ENGINE = 'chromium'
if '--engine' in sys.argv:
    ENGINE = sys.argv[sys.argv.index('--engine') + 1]
    if ENGINE in args: args.remove(ENGINE)
ONLY = None
if '--only' in sys.argv:
    v = sys.argv[sys.argv.index('--only') + 1]
    ONLY = set(v.split(','))
    if v in args: args.remove(v)
SCRIPT_PATH = args[0] if args else 'src/youtube-audio-only-orion.user.js'
SCRIPT = open(SCRIPT_PATH).read()
VERSION = (re.search(r'@version\s+(\S+)', SCRIPT) or [None, '?'])[1]
RUN = time.strftime('%Y%m%d-%H%M%S') + '-scenarios-' + ENGINE
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out', RUN)
os.makedirs(OUT, exist_ok=True)

UA = ('Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 '
      '(KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1')

GM = """window.GM_getValue=(k,d)=>d; window.GM_setValue=()=>{}; window.GM_registerMenuCommand=()=>{};
window.GM_addStyle=(css)=>{const s=document.createElement('style');s.textContent=css;(document.head||document.documentElement).appendChild(s);return s;};
window.GM_addElement=(t,a)=>{const e=document.createElement(t);Object.assign(e,a);document.documentElement.appendChild(e);return e;};
window.GM_info={injectInto:'page',script:{version:'live'}}; window.GM_xmlhttpRequest=()=>{}; window.unsafeWindow=window;"""
INIT = GM + "\nwindow.__S=" + json.dumps(SCRIPT) + ";(function(){const go=()=>(0,eval)(window.__S); if(document.documentElement) go(); else new MutationObserver((m,o)=>{ if(document.documentElement){o.disconnect(); go();} }).observe(document,{childList:true}); })();"

Y = 'https://m.youtube.com'

# ---- page-side helpers (one JS prelude, prepended to every evaluate) ----
JS = r"""
const vis = (el) => { if (!el || !el.isConnected) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
  return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.01; };
const ytao = () => { const o = {}; for (const a of document.documentElement.attributes) if (a.name.startsWith('data-ytao-')) o[a.name.slice(10)] = a.value.length > 300 ? '…' + a.value.slice(-300) : a.value; return o; };
const media = () => [...document.querySelectorAll('video, audio')].map((m) => ({ tag: m.tagName, inPlayer: !!m.closest('#player-container-id, .player-container'),
  src: (m.currentSrc || m.src || '').slice(0, 30), paused: m.paused, muted: m.muted, rs: m.readyState, t: +(m.currentTime || 0).toFixed(1), d: +(m.duration || 0).toFixed(0) }));
const playerMedia = () => { const all = [...document.querySelectorAll('#player-container-id video, #player-container-id audio, .player-container video, .player-container audio')]; return all.find(m => !m.paused) || all[0] || null; };
const vidOf = (href) => { const m = /[?&]v=([\w-]{11})/.exec(href || '') || /\/shorts\/([\w-]{6,})/.exec(href || ''); return m ? m[1] : ''; };
"""

def ev(pg, body, arg=None):
    """Evaluate `body` (a JS function body using the JS prelude; `arg` is available)."""
    return pg.evaluate('(arg) => {' + JS + body + '}', arg)


class Run:
    def __init__(self, browser):
        self.b = browser
        self.res = {'engine': ENGINE, 'script': SCRIPT_PATH, 'version': VERSION, 'started': time.strftime('%Y-%m-%d %H:%M:%S'),
                    'limits': 'Linux ' + ENGINE + ', not iOS WebKit; logged out; region/A-B as this host sees it', 'scenarios': {}}
        self.harvest = {}

    def ctx(self, script=True, color_scheme='dark'):
        c = self.b.new_context(viewport={'width': 402, 'height': 874}, device_scale_factor=3, is_mobile=True, has_touch=True,
                               user_agent=UA, bypass_csp=True, locale='en-US', timezone_id='UTC', color_scheme=color_scheme)
        if script:
            c.add_init_script(INIT)
        return c

    def page(self, c, sc):
        pg = c.new_page()
        pg.set_default_timeout(20000)
        sc.setdefault('pageErrors', [])
        sc.setdefault('ytaoLog', [])
        pg.on('pageerror', lambda e: sc['pageErrors'].append(str(e)[:200]) if len(sc['pageErrors']) < 15 else None)
        pg.on('console', lambda m: sc['ytaoLog'].append(m.text[:200]) if '[ytao]' in m.text and len(sc['ytaoLog']) < 40 else None)
        return pg

    def go(self, pg, url, wait=6000):
        try:
            pg.goto(url, wait_until='domcontentloaded', timeout=30000)
        except Exception as e:
            return 'goto failed: ' + str(e)[:120]
        if 'consent.' in pg.url:
            for label in ['Reject all', 'Reject All']:
                btn = pg.get_by_role('button', name=label)
                if btn.count():
                    btn.first.click(); pg.wait_for_timeout(3000); break
        pg.wait_for_timeout(wait)
        return ''

    def shot(self, pg, name):
        p = os.path.join(OUT, name + '.png')
        try:
            pg.screenshot(path=p)
            return os.path.basename(p)
        except Exception as e:
            return 'screenshot failed: ' + str(e)[:80]

    def scenario(self, name, fn):
        if ONLY and name not in ONLY:
            return
        sc = {'verdict': 'UNCLEAR', 'notes': [], 'shots': []}
        self.res['scenarios'][name] = sc
        t0 = time.time()
        print('== ' + name, flush=True)
        try:
            fn(sc)
        except Exception as e:
            sc['error'] = ''.join(traceback.format_exception_only(type(e), e)).strip()[:400]
            sc['verdict'] = sc.get('verdict') if sc.get('verdict') != 'UNCLEAR' else 'UNCLEAR'
            sc['notes'].append('scenario aborted: ' + sc['error'][:160])
        sc['secs'] = round(time.time() - t0)
        print('   ' + sc['verdict'] + '  ' + ' | '.join(sc['notes'])[:400], flush=True)
        self.save()

    def save(self):
        with open(os.path.join(OUT, 'scenarios.json'), 'w') as f:
            json.dump(self.res, f, indent=1)

    # ---- shared steps ----
    def watch_links(self, pg, n=5, min_secs=0):
        """Non-Shorts watch links from the current results page with their duration (seconds, 0 if unknown)."""
        return ev(pg, r"""
          const out = [], seen = new Set();
          for (const a of document.querySelectorAll('a[href*="/watch?v="]')) {
            const v = vidOf(a.getAttribute('href')); if (!v || seen.has(v) || a.closest('[data-ytao-noshort]')) continue;
            const card = a.closest('ytm-video-with-context-renderer, ytm-compact-video-renderer, ytm-rich-item-renderer, yt-lockup-view-model, ytm-media-item') || a;
            const txt = card.innerText || '';
            if (/\bLIVE\b|\bLive\b/.test(txt) && /watching/.test(txt)) continue;
            const m = /\b(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\b/.exec(txt);
            const secs = m ? (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) : 0;
            seen.add(v);
            const title = (card.querySelector('h3, .media-item-headline, [role=heading]') || {}).textContent || '';
            out.push({ v, secs, title: title.trim().slice(0, 80) });
          }
          return out.filter(x => x.secs >= arg.min).slice(0, arg.n);""", {'n': n, 'min': min_secs})

    def tap_play(self, pg):
        box = ev(pg, "const e = document.getElementById('player-container-id') || document.querySelector('.player-container'); if (!e) return null; const r = e.getBoundingClientRect(); return r.height ? [r.left + r.width/2, r.top + r.height/2] : null;")
        if box:
            pg.touchscreen.tap(box[0], box[1])
        return box

    def wait_playing(self, pg, ms=15000):
        end = time.time() + ms / 1000
        st = None
        while time.time() < end:
            st = ev(pg, "const m = playerMedia(); return m ? { paused: m.paused, t: m.currentTime, rs: m.readyState } : null;")
            if st and not st['paused'] and st['t'] > 0.5:
                return st
            pg.wait_for_timeout(1000)
        return st

    def start_playback(self, pg):
        """Tap YouTube's player the way a user does; a second tap if the first only revealed controls."""
        box = self.tap_play(pg)
        st = self.wait_playing(pg, 12000)
        if not (st and not st['paused']):
            box = self.tap_play(pg)
            st = self.wait_playing(pg, 10000)
        return box, st


# ---------------------------------------------------------------- scenarios
THEME_JS = r"""
  const parse = (c) => { const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(c || ''); return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null; };
  const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const effBg = (el) => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c[3] > 0.5) return { c, from: n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') }; } return { c: null, from: 'canvas' }; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return +((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)).toFixed(2); };
  const canvasDark = matchMedia('(prefers-color-scheme: dark)').matches && getComputedStyle(document.documentElement).colorScheme.includes('dark');
  const sample = (sel) => { const el = [...document.querySelectorAll(sel)].find(vis); if (!el) return null; const fg = parse(getComputedStyle(el).color); const bg = effBg(el);
    const bgc = bg.c || (canvasDark ? [18, 18, 18, 1] : [255, 255, 255, 1]); return { sel, text: (el.textContent || '').trim().slice(0, 40), color: getComputedStyle(el).color, bg: bg.c ? 'rgb(' + bg.c.slice(0, 3).join(',') + ')' : 'canvas', bgFrom: bg.from, contrast: fg ? ratio(fg, bgc) : null }; };
  const bgOf = (el) => el ? getComputedStyle(el).backgroundColor : null;
  return {
    url: location.href, oled: document.documentElement.hasAttribute('data-ytao-oled'), htmlAttrs: [...document.documentElement.attributes].map(a => a.name).filter(n => !n.startsWith('data-ytao-')).join(' '),
    prefersDark: matchMedia('(prefers-color-scheme: dark)').matches,
    bodyColor: getComputedStyle(document.body).color, bg: { html: bgOf(document.documentElement), body: bgOf(document.body), 'ytm-app': bgOf(document.querySelector('ytm-app')) },
    samples: [sample('.media-item-headline, h3.media-item-headline, ytm-video-with-context-renderer h3, yt-lockup-view-model h3'),
              sample('ytm-slim-video-information-renderer h2, .slim-video-information-title, ytm-slim-video-metadata-section-renderer h2'),
              sample('.media-item-byline, ytm-badge-and-byline-renderer, .yt-core-attributed-string'),
              sample('#ytao-desc .ytao-desc-body')].filter(Boolean),
  };"""


def sc_theme(r, sc):
    sc['pages'] = {}
    bad = []
    for scheme in ['light', 'dark']:
        c = r.ctx(script=True, color_scheme=scheme)
        try:
            pg = r.page(c, sc)
            for kind, url in [('search', Y + '/results?search_query=lofi+hip+hop'), ('watch', None)]:
                if kind == 'watch':
                    links = r.watch_links(pg, 1)
                    if not links:
                        sc['notes'].append(scheme + ': no watch link'); continue
                    url = Y + '/watch?v=' + links[0]['v']
                err = r.go(pg, url, 7000)
                info = ev(pg, THEME_JS)
                info['gotoErr'] = err
                key = scheme + '_' + kind
                info['shot'] = r.shot(pg, 'theme_' + key)
                sc['shots'].append(info['shot'])
                sc['pages'][key] = info
                low = [s for s in info['samples'] if s['contrast'] is not None and s['contrast'] < 4.5]
                if low:
                    bad.append(key + ': low contrast ' + ', '.join('%s %.2f' % (s['sel'].split(',')[0], s['contrast']) for s in low))
                if scheme == 'light' and info['oled']:
                    bad.append(key + ': data-ytao-oled set in light scheme')
                sc['notes'].append('%s: oled=%s body=%s bg(body)=%s minContrast=%s' % (key, info['oled'], info['bodyColor'], info['bg']['body'],
                                   min([s['contrast'] for s in info['samples'] if s['contrast']] or [None]) if info['samples'] else None))
        finally:
            c.close()
    sc['problems'] = bad
    lw, dw = sc['pages'].get('light_search'), sc['pages'].get('dark_search')
    if bad:
        sc['verdict'] = 'FAIL'
    elif lw and dw and not lw['oled'] and dw['oled']:
        sc['verdict'] = 'PASS'
    elif lw and dw and not lw['oled'] and not dw['oled']:
        sc['verdict'] = 'UNCLEAR'; sc['notes'].append('dark scheme did not get data-ytao-oled (did YouTube follow prefers-color-scheme?)')


AD_JS = r"""
  const sels = ['ad-slot-renderer', 'ytm-promoted-sparkles-web-renderer', 'ytm-companion-ad-renderer', 'ytm-promoted-video-renderer',
                'ytm-promoted-sparkles-text-search-renderer', 'ytm-display-ad-renderer', 'ytm-in-feed-ad-layout-renderer', '.ytp-ad-module', '.ad-showing'];
  const out = {};
  for (const s of sels) { const els = [...document.querySelectorAll(s)]; out[s] = { present: els.length, visible: els.filter(vis).length }; }
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: (n) => /\bSponsored\b/.test(n.nodeValue) ? 1 : 3 });
  const sp = []; let n; while ((n = tw.nextNode())) sp.push(n.parentElement);
  const spVis = sp.filter(vis);
  out['text:Sponsored'] = { present: sp.length, visible: spVis.length, where: spVis.slice(0, 3).map(e => { const c = e.closest('[class],[id]'); let p = e, chain = []; for (let i = 0; p && i < 4; p = p.parentElement, i++) chain.push(p.tagName.toLowerCase()); return chain.join('<'); }) };
  return { url: location.href, counts: out, adAttr: document.documentElement.getAttribute('data-ytao-ad'), skipped: document.documentElement.getAttribute('data-ytao-skipped') };"""


def sc_ads(r, sc):
    sc['pages'] = {}
    vids = []
    for script in [True, False]:
        tag = 'script' if script else 'noscript'
        c = r.ctx(script=script)
        try:
            pg = r.page(c, sc)
            r.go(pg, Y + '/results?search_query=iphone+17+pro+review', 7000)
            pg.mouse.wheel(0, 2500); pg.wait_for_timeout(2000)
            pg.evaluate('window.scrollTo(0,0)'); pg.wait_for_timeout(500)
            if script:
                vids = [l['v'] for l in r.watch_links(pg, 6)][:3]
                sc['videos'] = vids
            for name, v in [('search', None)] + [('watch%d' % i, v) for i, v in enumerate(vids)]:
                if v:  # the baseline visits the SAME videos, so a difference is the script's doing
                    r.go(pg, Y + '/watch?v=' + v, 8000)
                    r.start_playback(pg)
                    pg.wait_for_timeout(3000)
                info = ev(pg, AD_JS)
                info['shot'] = r.shot(pg, 'ads_%s_%s' % (tag, name)); sc['shots'].append(info['shot'])
                sc['pages'][tag + '_' + name] = info
        finally:
            c.close()
    tot = lambda pre, f: {k[len(pre):]: sum(c[f] for c in p['counts'].values()) for k, p in sc['pages'].items() if k.startswith(pre)}
    sv, sp, bv, bp = tot('script_', 'visible'), tot('script_', 'present'), tot('noscript_', 'visible'), tot('noscript_', 'present')
    sc['summary'] = {'scriptVisible': sv, 'scriptPresent': sp, 'noscriptVisible': bv, 'noscriptPresent': bp}
    sc['notes'].append('with script visible/present %s; without script visible/present %s' % (
        {k: '%d/%d' % (sv[k], sp[k]) for k in sv}, {k: '%d/%d' % (bv[k], bp.get(k, 0)) for k in bv}))
    if any(sv.values()):
        sc['verdict'] = 'FAIL'
    elif any(bv.values()):
        sc['verdict'] = 'PASS'
    elif any(sp.values()):
        sc['verdict'] = 'UNCLEAR'
        sc['notes'].append('ad elements were present (and hidden) with the script, but the unscripted baseline rendered none visibly either, so no real ad was put to the test')
    else:
        sc['verdict'] = 'UNCLEAR'; sc['notes'].append('no ad elements at all on these pages, with or without the script, so nothing was tested')


SHORTS_JS = r"""
  const q = 'a[href^="/shorts/"], a[href*="youtube.com/shorts/"], ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, ytm-reel-shelf-renderer, grid-shelf-view-model';
  const els = [...document.querySelectorAll(q)];
  const visEls = els.filter(vis);
  const labelled = [...document.querySelectorAll('ytm-pivot-bar-item-renderer, yt-tab-shape, .tab-title, ytm-chip-cloud-chip-renderer, chip-view-model, ytm-chip-view-model, [role=tab], a, button')]
    .filter(e => (e.textContent || '').trim() === 'Shorts');
  const labVis = labelled.filter(vis);
  const desc = (e) => { let p = e, c = []; for (let i = 0; p && i < 3; p = p.parentElement, i++) c.push(p.tagName.toLowerCase()); return c.join('<'); };
  return { url: location.href, present: els.length, visible: visEls.length, visibleWhat: visEls.slice(0, 5).map(desc),
           labelledShorts: labelled.length, labelledVisible: labVis.length, labelledWhat: labVis.slice(0, 4).map(desc),
           shortsHidden: document.querySelectorAll('[data-ytao-noshort]').length,
           tabs: [...document.querySelectorAll('yt-tab-shape, [role=tab], .scbrr-tabs a, ytm-tab-renderer')].filter(vis).map(e => (e.textContent || '').trim()).filter(Boolean).slice(0, 12) };"""


def scroll_load(pg, n=3):
    for _ in range(n):
        pg.mouse.wheel(0, 1800); pg.wait_for_timeout(1500)
    pg.evaluate('window.scrollTo(0,0)'); pg.wait_for_timeout(600)


def sc_shorts(r, sc):
    sc['pages'] = {}
    # 1) harvest a Shorts id and a channel from an unscripted session
    c0 = r.ctx(script=False)
    try:
        pg = r.page(c0, sc)
        r.go(pg, Y + '/results?search_query=funny+cats+shorts', 6000)
        scroll_load(pg, 2)
        h = ev(pg, "return [...new Set([...document.querySelectorAll('a[href*=\"/shorts/\"]')].map(a => vidOf(a.getAttribute('href'))).filter(Boolean))].slice(0, 5);")
        r.harvest['shorts'] = h
        sc['harvestedShorts'] = h
        sc['shots'].append(r.shot(pg, 'shorts_noscript_search'))
        base = ev(pg, SHORTS_JS); sc['pages']['noscript_search_funny_cats'] = base
    finally:
        c0.close()
    c = r.ctx(script=True)
    fails = []
    try:
        pg = r.page(c, sc)
        for q in ['funny cats shorts', 'taylor swift', 'minecraft']:
            r.go(pg, Y + '/results?search_query=' + q.replace(' ', '+'), 6000)
            scroll_load(pg, 3)
            info = ev(pg, SHORTS_JS)
            key = 'search_' + q.replace(' ', '_')
            info['shot'] = r.shot(pg, 'shorts_' + key); sc['shots'].append(info['shot'])
            sc['pages'][key] = info
            if info['visible'] or info['labelledVisible']:
                fails.append('%s: %d visible, %d "Shorts" labels' % (key, info['visible'], info['labelledVisible']))
            if q == 'taylor swift':
                ch = ev(pg, r"""const a = [...document.querySelectorAll('a[href^="/@"]')].map(a => a.getAttribute('href').split('?')[0]); return a[0] || '';""")
                r.harvest['channel'] = ch or '/@TaylorSwift'
        ch = r.harvest.get('channel') or '/@TaylorSwift'
        ch = '/' + ch.strip('/').split('/')[0]
        sc['channel'] = ch
        for tab in ['', '/videos', '/featured', '/shorts']:
            r.go(pg, Y + ch + tab, 6000)
            scroll_load(pg, 2)
            info = ev(pg, SHORTS_JS)
            key = 'channel' + (tab.replace('/', '_') or '_home')
            info['shot'] = r.shot(pg, 'shorts_' + key); sc['shots'].append(info['shot'])
            sc['pages'][key] = info
            if tab != '/shorts' and (info['visible'] or info['labelledVisible']):
                fails.append('%s: %d visible, %d "Shorts" labels %s' % (key, info['visible'], info['labelledVisible'], info['labelledWhat']))
            if tab == '/shorts':
                sc['notes'].append('direct /@channel/shorts URL: %d visible Shorts items (script has no redirect for this URL)' % info['visible'])
        # 2) /shorts/<id> redirect
        sid = (r.harvest.get('shorts') or [None])[0]
        if sid:
            r.go(pg, Y + '/shorts/' + sid, 7000)
            sc['redirect'] = {'from': '/shorts/' + sid, 'landed': pg.url}
            sc['shots'].append(r.shot(pg, 'shorts_redirect'))
            if '/watch?v=' + sid not in pg.url:
                fails.append('/shorts/%s not redirected (landed %s)' % (sid, pg.url))
            else:
                sc['notes'].append('/shorts/%s -> %s' % (sid, pg.url.replace(Y, '')))
            # tap path: a Shorts link clicked on a page (the click handler)
        else:
            sc['notes'].append('no Shorts id harvested; redirect untested')
    finally:
        c.close()
    sc['problems'] = fails
    sc['notes'].append('visible per page: ' + ', '.join('%s=%s/%s' % (k, v['visible'], v['labelledVisible']) for k, v in sc['pages'].items()))
    sc['verdict'] = 'FAIL' if fails else ('PASS' if sid else 'UNCLEAR')


BAR_JS = r"""
  const bar = document.getElementById('ytao-bar');
  const m = playerMedia();
  const nx = bar && bar.querySelector('.ytao-b-next'); const nr = nx && nx.getBoundingClientRect();
  const desc = document.getElementById('ytao-desc');
  return { url: location.href, vid: vidOf(location.href), barwhy: document.documentElement.getAttribute('data-ytao-barwhy'),
    barShown: !!bar && !bar.hidden && vis(bar), track: bar ? (bar.querySelector('.ytao-b-ch') || {}).textContent : null,
    time: bar ? (bar.querySelector('.ytao-b-time') || {}).textContent : null, marks: bar ? bar.querySelectorAll('.ytao-b-mark').length : 0,
    nextAt: nr && nr.width ? [nr.left + nr.width / 2, nr.top + nr.height / 2] : null,
    media: m ? { tag: m.tagName, paused: m.paused, t: +m.currentTime.toFixed(1), d: +(m.duration || 0).toFixed(0), rs: m.readyState } : null,
    allMedia: media(), descVid: desc ? desc.getAttribute('data-vid') : null, descShown: !!desc && vis(desc),
    descHead: desc ? (desc.textContent || '').slice(0, 80) : null, bardbg: document.documentElement.getAttribute('data-ytao-bardbg'),
    evlog: document.documentElement.getAttribute('data-ytao-evlog') };"""


DESC_TS_JS = r"""
  let d = '';
  try { const p = document.getElementById('movie_player'); const pr = p && p.getPlayerResponse && p.getPlayerResponse(); d = (pr && pr.videoDetails && pr.videoDetails.shortDescription) || ''; } catch (e) {}
  if (!d) { try { d = (window.ytInitialPlayerResponse && ytInitialPlayerResponse.videoDetails && ytInitialPlayerResponse.videoDetails.shortDescription) || ''; } catch (e) {} }
  if (!d) { const e = document.getElementById('ytao-desc'); d = e ? e.textContent : ''; }
  const ts = (d.match(/(?:^|\n|\s)\[?(?:\d{1,2}:)?\d{1,2}:\d{2}\]?(?=[\s\-–|)\]])/g) || []).length;
  return { ts, len: d.length };"""


def sc_djset(r, sc):
    c = r.ctx(script=True)
    try:
        pg = r.page(c, sc)
        cands, seen = [], set()
        for q in ['boiler room full set tracklist', 'dj set tracklist timestamps', 'full dj mix tracklist 2025', 'melodic techno mix tracklist']:
            r.go(pg, Y + '/results?search_query=' + q.replace(' ', '+'), 6000)
            scroll_load(pg, 2)
            for x in r.watch_links(pg, 8, 45 * 60):
                if x['v'] not in seen:
                    seen.add(x['v']); x['q'] = q; cands.append(x)
            if len(cands) >= 12:
                break
        sc['candidates'] = len(cands)
        if not cands:
            sc['notes'].append('no result over 45 min found'); return
        # read each candidate's description BEFORE playing; keep the first with a real tracklist
        pick = None
        sc['tried'] = []
        for cand in cands[:10]:
            r.go(pg, Y + '/watch?v=' + cand['v'], 6000)
            d = ev(pg, DESC_TS_JS)
            sc['tried'].append({'v': cand['v'], 'title': cand['title'][:50], 'min': cand['secs'] // 60, 'descTimestamps': d['ts']})
            if d['ts'] >= 5:
                pick = cand; break
        if not pick:
            sc['notes'].append('none of %d long sets had >=5 timestamps in the description' % len(sc['tried'])); return
        box, st = r.start_playback(pg)
        pg.wait_for_timeout(4000)
        info = ev(pg, BAR_JS)
        sc['picked'] = pick
        sc['afterPlay'] = info
        sc['shots'].append(r.shot(pg, 'djset_playing'))
        sc['notes'].append('picked %s (%d min, %d desc timestamps) "%s"; barwhy=%s; track="%s"; marks=%d; time=%s' % (
            pick['v'], pick['secs'] // 60, sc['tried'][-1]['descTimestamps'], pick['title'][:40], info['barwhy'], (info['track'] or '').strip()[:60], info['marks'], info['time']))
        if not info['nextAt']:
            sc['verdict'] = 'FAIL' if info['barwhy'] != 'shown' else 'UNCLEAR'
            sc['notes'].append('no visible next button'); return
        x, y = info['nextAt']
        sc['hitTest'] = ev(pg, "const e = document.elementFromPoint(arg[0], arg[1]); if (!e) return null; const b = e.closest('#ytao-bar'); return { tag: e.tagName.toLowerCase(), cls: (typeof e.className === 'string' ? e.className : (e.getAttribute('class') || '')).slice(0, 60), inBar: !!b, btn: e.closest('.ytao-b-btn') ? e.closest('.ytao-b-btn').className : null };", [x, y])
        before = ev(pg, "const m = playerMedia(); return m ? m.currentTime : null;")
        pg.touchscreen.tap(x, y)
        pg.wait_for_timeout(3500)
        after = ev(pg, BAR_JS)
        sc['next'] = {'before': before, 'after': after['media'] and after['media']['t'], 'urlAfter': after['url'], 'trackAfter': after['track'],
                      'bardbg': after['bardbg'], 'barwhyAfter': after['barwhy'], 'evlogTail': (after['evlog'] or '')[-300:]}
        sc['shots'].append(r.shot(pg, 'djset_after_next'))
        # second press to confirm it steps track by track
        if after['nextAt']:
            pg.touchscreen.tap(after['nextAt'][0], after['nextAt'][1]); pg.wait_for_timeout(3000)
            a2 = ev(pg, BAR_JS)
            sc['next2'] = {'after': a2['media'] and a2['media']['t'], 'track': a2['track'], 'bardbg': a2['bardbg']}
        sc['notes'].append('hit test at next: %s; next: t %.1f -> %s; track after="%s"; bardbg=%s; 2nd next -> %s' % (
            sc['hitTest'], before or -1, sc['next']['after'], (after['track'] or '').strip()[:60], after['bardbg'], sc.get('next2', {}).get('after')))
        jumped = before is not None and after['media'] and after['media']['t'] > before + 20 and after['vid'] == info['vid']
        if info['barwhy'] == 'shown' and info['marks'] >= 2 and jumped:
            sc['verdict'] = 'PASS'
        else:
            sc['verdict'] = 'FAIL'
    finally:
        c.close()


def sc_spa(r, sc):
    c = r.ctx(script=True)
    try:
        pg = r.page(c, sc)
        r.go(pg, Y + '/results?search_query=jazz+piano+live', 6000)
        links = r.watch_links(pg, 3, 120)
        if not links:
            sc['notes'].append('no watch link'); return
        r.go(pg, Y + '/watch?v=' + links[0]['v'], 8000)
        r.start_playback(pg)
        pg.wait_for_timeout(3000)
        a = ev(pg, BAR_JS)
        sc['before'] = a
        sc['shots'].append(r.shot(pg, 'spa_before'))
        # find a related card below the player and tap it
        target = None
        for _ in range(6):
            target = ev(pg, r"""
              const cur = vidOf(location.href);
              for (const a of document.querySelectorAll('a[href*="/watch?v="]')) {
                const v = vidOf(a.getAttribute('href')); if (!v || v === cur || a.closest('[data-ytao-noshort], #ytao-desc, #ytao-bar, #player-container-id')) continue;
                const card = a.closest('ytm-video-with-context-renderer, ytm-compact-video-renderer, yt-lockup-view-model, ytm-media-item, ytm-rich-item-renderer'); if (!card) continue;
                const r = a.getBoundingClientRect(); if (!r.width || !r.height) continue;
                if (r.top < 300 || r.bottom > innerHeight - 110) { a.scrollIntoView({ block: 'center' }); return { v, scrolled: true }; }
                return { v, at: [r.left + r.width / 2, r.top + Math.min(r.height / 2, 60)] };
              } return null;""")
            if target and target.get('at'):
                break
            pg.wait_for_timeout(1200)
            if not target:
                pg.mouse.wheel(0, 700); pg.wait_for_timeout(1200)
        sc['target'] = target
        if not target or not target.get('at'):
            sc['notes'].append('no tappable related card'); return
        pg.touchscreen.tap(target['at'][0], target['at'][1])
        pg.wait_for_timeout(9000)
        b = ev(pg, BAR_JS)
        if b['media'] and b['media']['paused']:
            # YouTube may wait for a tap on the new video; give the bar a chance
            pg.wait_for_timeout(3000); b = ev(pg, BAR_JS)
        sc['after'] = b
        sc['shots'].append(r.shot(pg, 'spa_after'))
        pg.evaluate('window.scrollTo(0,0)'); pg.wait_for_timeout(1500)
        sc['afterTop'] = ev(pg, BAR_JS)
        sc['shots'].append(r.shot(pg, 'spa_after_top'))
        changed = b['vid'] != a['vid']
        to_target = b['vid'] == target['v']
        desc_ok = sc['afterTop']['descVid'] == b['vid']
        sc['notes'].append('vid %s -> %s (target %s); desc data-vid before=%s after=%s; barwhy before=%s after=%s; media after=%s' % (
            a['vid'], b['vid'], target['v'], a['descVid'], sc['afterTop']['descVid'], a['barwhy'], sc['afterTop']['barwhy'], sc['afterTop']['media']))
        if changed and to_target and desc_ok:
            sc['verdict'] = 'PASS'
        elif not changed:
            sc['verdict'] = 'FAIL'; sc['notes'].append('tap did not navigate')
        else:
            sc['verdict'] = 'FAIL' if not desc_ok else 'UNCLEAR'
    finally:
        c.close()


DATES_JS = r"""
  const cards = [...document.querySelectorAll('ytm-video-with-context-renderer, ytm-compact-video-renderer, ytm-rich-item-renderer, yt-lockup-view-model')].filter(c => !c.closest('[data-ytao-noshort]') && !c.parentElement.closest('ytm-video-with-context-renderer, ytm-rich-item-renderer'));
  let exact = 0, ago = 0, neither = 0; const ex = [];
  for (const c of cards) { const t = c.innerText || ''; if (/\b\d{2}\/\d{2}\/\d{4}\b/.test(t)) exact++; else if (/\bago\b/.test(t)) { ago++; if (ex.length < 6) { const b = c.getBoundingClientRect(); const inv = b.bottom > 0 && b.top < innerHeight; ex.push((inv ? '[in view] ' : '[off screen] ') + t.replace(/\s+/g, ' ').slice(-70)); } } else neither++; }
  const r = c => c.getBoundingClientRect();
  const inView = cards.filter(c => { const b = r(c); return b.bottom > 0 && b.top < innerHeight; });
  const vExact = inView.filter(c => /\b\d{2}\/\d{2}\/\d{4}\b/.test(c.innerText || '')).length;
  return { url: location.href, cards: cards.length, exact, ago, neither, inView: inView.length, inViewExact: vExact, agoExamples: ex,
    datesfetched: document.documentElement.getAttribute('data-ytao-datesfetched') };"""


def sc_dates(r, sc):
    c = r.ctx(script=True)
    reqs = []
    try:
        pg = r.page(c, sc)
        pg.on('request', lambda q: reqs.append(q) if '/youtubei/v1/player' in q.url else None)
        r.go(pg, Y + '/results?search_query=world+news+today', 9000)
        first = ev(pg, DATES_JS)
        sc['firstScreen'] = first
        sc['shots'].append(r.shot(pg, 'dates_search_top'))
        for _ in range(3):
            pg.mouse.wheel(0, 1500); pg.wait_for_timeout(3000)
        sc['scrolled'] = ev(pg, DATES_JS)
        pg.wait_for_timeout(8000)  # lookups run two at a time; give the in-view cards time to settle
        sc['scrolledSettled'] = ev(pg, DATES_JS)
        sc['shots'].append(r.shot(pg, 'dates_search_scrolled'))
        out = []
        sc['playerRequestCount'] = len(reqs)
        for q in reqs[:60]:
            item = {'url': q.url.split('?')[0].replace(Y, ''), 'method': q.method}
            try:
                h = q.all_headers()
                item['fieldMask'] = h.get('x-goog-fieldmask')
                item['clientName'] = h.get('x-youtube-client-name')
            except Exception as e:
                item['hdrErr'] = str(e)[:80]
            try:
                body = json.loads(q.post_data or '{}')
                item['videoId'] = body.get('videoId')
                item['bodyKeys'] = sorted(body.keys())
                item['ours'] = bool(body.get('contentCheckOk') and body.get('racyCheckOk') and 'playbackContext' not in body)
            except Exception:
                pass
            try:
                resp = q.response()
                if resp:
                    item['status'] = resp.status
                    try:
                        item['bytes'] = len(resp.body())
                    except Exception:
                        item['bytes'] = int(resp.headers.get('content-length', 0) or 0) or None
                    item['contentLength'] = resp.headers.get('content-length')
            except Exception as e:
                item['respErr'] = str(e)[:80]
            out.append(item)
        sc['playerRequests'] = out
        ours = [x for x in out if x.get('ours')]
        ss = sc['scrolledSettled']
        sc['notes'].append('first screen: %d/%d cards in view show DD/MM/YYYY; after scroll (+3 s each): in view %d/%d; settled +8 s: in view %d/%d, all cards exact=%d ago=%d neither=%d of %d; datesfetched=%s' % (
            first['inViewExact'], first['inView'], sc['scrolled']['inViewExact'], sc['scrolled']['inView'], ss['inViewExact'], ss['inView'], ss['exact'], ss['ago'], ss['neither'], ss['cards'], ss['datesfetched']))
        if out:
            byts = [x.get('bytes') or 0 for x in ours]
            theirs = [x for x in out if not x.get('ours')]
            sc['notes'].append('YouTube own /player: %d, bytes %s, fieldMask %s' % (len(theirs), [x.get('bytes') for x in theirs], sorted({str(x.get('fieldMask')) for x in theirs})))
            sc['notes'].append('%d /player requests total (%d look like the script\'s date lookups; first 60 inspected); fieldMask on ours: %s; bytes ours: min %s max %s total %s' % (
                len(reqs), len(ours), sorted({str(x.get('fieldMask')) for x in ours}), min(byts) if byts else None, max(byts) if byts else None, sum(byts)))
        ok = lambda x: x['inView'] and x['inViewExact'] >= x['inView'] - 1
        if ok(first) and ok(ss):
            sc['verdict'] = 'PASS'
        elif ss['exact'] == 0:
            sc['verdict'] = 'FAIL'
        else:
            sc['verdict'] = 'UNCLEAR'
    finally:
        c.close()


with sync_playwright() as p:
    bt = p.webkit if ENGINE == 'webkit' else p.chromium
    b = bt.launch(args=['--autoplay-policy=user-gesture-required'] if ENGINE == 'chromium' else [])
    r = Run(b)
    for name, fn in [('theme', sc_theme), ('ads', sc_ads), ('shorts', sc_shorts), ('djset', sc_djset), ('spa', sc_spa), ('dates', sc_dates)]:
        r.scenario(name, lambda sc, fn=fn: fn(r, sc))
    r.res['finished'] = time.strftime('%Y-%m-%d %H:%M:%S')
    r.save()
    b.close()

print(OUT)
for k, v in r.res['scenarios'].items():
    print('%-7s %-8s %s' % (k, v['verdict'], ' | '.join(v['notes'])[:600]))
