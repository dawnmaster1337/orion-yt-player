// v1.5 tests: members-only hiding + exact dates
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const SRC = fs.readFileSync(process.argv[2], 'utf8');
const MODE = process.argv[3] || 'members';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS', m); } else { fail++; console.log('  FAIL', m); } };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function setup(url, body, settings, extra) {
  const vc = new VirtualConsole(); const logs = [];
  vc.on('jsdomError', (e) => logs.push('JSDOMERR ' + e.message));
  vc.on('log', (...a) => logs.push(a.join(' ')));
  const dom = new JSDOM(`<!doctype html><html><head></head><body>${body}</body></html>`, { url, runScripts: 'dangerously', pretendToBeVisual: true /* document.hidden=false like a page in front */, virtualConsole: vc });
  const w = dom.window;
  w.eval(`window.ManagedMediaSource = class extends EventTarget { addSourceBuffer(){ return new EventTarget(); } static isTypeSupported(){ return true; } };
    HTMLMediaElement.prototype.pause = function(){}; HTMLMediaElement.prototype.play = function(){ return Promise.resolve(); };
    window.ytcfg = { data_: { INNERTUBE_API_KEY: 'KEY123', INNERTUBE_CONTEXT: { client: { clientName: 'MWEB', clientVersion: '2.2026' } }, INNERTUBE_CLIENT_VERSION: '2.2026', INNERTUBE_CONTEXT_CLIENT_NAME: 2 },
      get(k){ return this.data_[k]; }, set(o){ Object.assign(this.data_, o); } };
    // jsdom has no IntersectionObserver: report every observed element as on-screen
    window.IntersectionObserver = class { constructor(cb){ this.cb = cb; } observe(el){ setTimeout(() => this.cb([{ target: el, isIntersecting: true }]), 0); } unobserve(){} disconnect(){} };`);
  if (extra) extra(w);
  const store = { settings: settings || {} };
  Object.assign(w, {
    GM_getValue: (k, d) => (k in store ? store[k] : d), GM_setValue: (k, v) => { store[k] = v; }, GM_registerMenuCommand: () => {},
    GM_addStyle: (css) => { const s = w.document.createElement('style'); s.textContent = css; w.document.documentElement.appendChild(s); return s; },
    GM_addElement: (t, a) => { const e = w.document.createElement(t); Object.assign(e, a); w.document.documentElement.appendChild(e); return e; },
    GM_info: { injectInto: 'page', script: { version: 't' } }, GM_xmlhttpRequest: (o) => setTimeout(() => o.onload({ status: 404, responseText: '' }), 1),
  });
  w.unsafeWindow = w;
  w.eval(SRC);
  return { w, logs };
}
const item = (id, extra) => ({ richItemRenderer: { content: { videoWithContextRenderer: Object.assign({ videoId: id, navigationEndpoint: { watchEndpoint: { videoId: id } } }, extra || {}) } } });

(async () => {
  console.log('\n== ' + MODE);
  if (MODE === 'members' || MODE === 'members-off') {
    const on = MODE === 'members';
    const body = `<ytm-rich-grid-renderer><div id="g">
      <ytm-rich-item-renderer id="n1"><a href="/watch?v=aaaaaaaaaa1">Normal</a><ytm-badge>4K</ytm-badge></ytm-rich-item-renderer>
      <ytm-rich-item-renderer id="m1"><a href="/watch?v=aaaaaaaaaa2">Members</a><ytm-badge class="badge-style-type-members-only">Members only</ytm-badge></ytm-rich-item-renderer>
      <ytm-rich-item-renderer id="m2"><a href="/watch?v=aaaaaaaaaa3">Early</a><badge-shape>Members first</badge-shape></ytm-rich-item-renderer>
      <ytm-rich-item-renderer id="m3"><a href="/watch?v=aaaaaaaaaa4">Aria</a><div aria-label="Members only"></div></ytm-rich-item-renderer>
    </div></ytm-rich-grid-renderer>`;
    const { w } = setup('https://m.youtube.com/', body, on ? {} : { hideMembers: false });
    const feed = w.JSON.parse(JSON.stringify({ contents: [
      item('v1'),
      item('v2', { badges: [{ metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_MEMBERS_ONLY', label: 'Members only' } }] }),
      item('v3', { badges: [{ metadataBadgeRenderer: { label: 'Members first' } }] }),
      { richSectionRenderer: { content: { richShelfRenderer: { title: { simpleText: 'Members-only videos' }, contents: [item('v4')] } } } },
      { richSectionRenderer: { content: { richShelfRenderer: { title: { simpleText: 'Music for you' }, contents: [item('v5'), item('v6', { badges: [{ metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_MEMBERS_ONLY' } }] })] } } } },
    ] }));
    const s = JSON.stringify(feed);
    ok(on ? /"v1"/.test(s) && !/"v2"/.test(s) && !/"v3"/.test(s) : /"v2"/.test(s) && /"v3"/.test(s), 'data: Members only + Members first items ' + (on ? 'removed, normal kept' : 'kept (off)'));
    ok(on ? !/Members-only videos/.test(s) : /Members-only videos/.test(s), 'data: "Members-only videos" shelf ' + (on ? 'removed' : 'kept'));
    ok(on ? /"v5"/.test(s) && !/"v6"/.test(s) && /Music for you/.test(s) : true, 'data: mixed shelf kept, only its members video dropped');
    await tick(400);
    const hid = (id) => w.document.getElementById(id).hasAttribute('data-ytao-hide');
    ok(on ? hid('m1') && hid('m2') && hid('m3') && !hid('n1') : !hid('m1') && !hid('m2'), 'page sweep: badge class / badge text / aria-label ' + (on ? 'hidden' : 'left alone'));
  }

  if (MODE === 'dates-feed') {
    const calls = [];
    let status = 200;
    const body = `<ytm-rich-grid-renderer><div id="g">
      <ytm-rich-item-renderer id="c1"><a href="/watch?v=AAAAAAAAAA1">One</a><span class="by">friendlyjordies</span><span id="t1">64k views • 7 days ago</span></ytm-rich-item-renderer>
      <ytm-rich-item-renderer id="c2"><a href="/watch?v=AAAAAAAAAA2">Two</a><span id="t2">Streamed 4 yr ago</span></ytm-rich-item-renderer>
      <ytm-rich-item-renderer id="c3"><a href="/watch?v=AAAAAAAAAA3">Three</a><span id="t3">1.2M views • 2 months ago</span></ytm-rich-item-renderer>
    </div></ytm-rich-grid-renderer>`;
    const dates = { AAAAAAAAAA1: '2026-11-13T04:00:00-08:00', AAAAAAAAAA2: '2022-03-05', AAAAAAAAAA3: '2026-09-16' };
    const { w } = setup('https://m.youtube.com/', body, {}, (w) => {
      w.localStorage.setItem('ytao-dates-v1', JSON.stringify({ AAAAAAAAAA3: '2026-09-16' })); // cached from an earlier visit
      w.fetch = async (url, opts) => {
        const b = JSON.parse(opts.body);
        calls.push({ url, vid: b.videoId, ctx: b.context && b.context.client && b.context.client.clientName, method: opts.method });
        await new Promise((r) => setTimeout(r, 30));
        if (status !== 200) return { ok: false, status, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => ({ microformat: { playerMicroformatRenderer: { publishDate: dates[b.videoId] } } }) };
      };
    });
    await tick(900);
    const t = (id) => w.document.getElementById(id).textContent;
    ok(t('t1') === '64k views • 13/11/2026', 'feed: "7 days ago" -> ' + t('t1'));
    ok(t('t2') === 'Streamed 05/03/2022', 'feed: "Streamed 4 yr ago" -> ' + t('t2'));
    ok(t('t3') === '1.2M views • 16/09/2026', 'cached video: date shown -> ' + t('t3'));
    ok(calls.length === 2 && !calls.some((c) => c.vid === 'AAAAAAAAAA3'), 'cached video NOT re-fetched (' + calls.length + ' lookups)');
    ok(calls.every((c) => c.method === 'POST' && /\/youtubei\/v1\/player\?prettyPrint=false&key=KEY123/.test(c.url) && c.ctx === 'MWEB'), 'lookup uses the page\'s own innertube context');
    w.dispatchEvent(new w.Event('pagehide'));
    const saved = JSON.parse(w.localStorage.getItem('ytao-dates-v1') || '{}');
    ok(saved.AAAAAAAAAA1 === '2026-11-13' && saved.AAAAAAAAAA2 === '2022-03-05', 'dates persisted to cache');
    // YouTube re-renders a card text -> re-applied without a new lookup
    w.document.getElementById('t1').textContent = '64k views • 7 days ago';
    await tick(600);
    ok(t('t1') === '64k views • 13/11/2026' && calls.length === 2, 're-rendered card fixed from cache (no extra lookup)');
    // rate limit -> pause
    status = 429;
    const c4 = w.document.createElement('ytm-rich-item-renderer');
    c4.innerHTML = '<a href="/watch?v=AAAAAAAAAA4">Four</a><span id="t4">3 hours ago</span>';
    w.document.getElementById('g').appendChild(c4);
    const c5 = w.document.createElement('ytm-rich-item-renderer');
    c5.innerHTML = '<a href="/watch?v=AAAAAAAAAA5">Five</a><span id="t5">1 day ago</span>';
    w.document.getElementById('g').appendChild(c5);
    await tick(900);
    const after429 = calls.length;
    ok(after429 <= 4, 'HTTP 429: lookups back off (' + after429 + ' total calls)');
    ok(t('t4') === '3 hours ago', 'unknown date left as YouTube shows it');
  }

  if (MODE === 'dates-watch') {
    const body = `<div id="movie_player"><video></video></div>
      <ytm-slim-video-information-renderer><h2>Bryan Kearney LIVE</h2><span id="sub">@bryankearney 1.6k likes 123k views 4 yr ago more</span></ytm-slim-video-information-renderer>
      <ytm-slim-video-action-bar-renderer></ytm-slim-video-action-bar-renderer>`;
    let fetches = 0;
    const { w } = setup('https://m.youtube.com/watch?v=BKlum202200', body, {}, (w) => { w.fetch = async () => { fetches++; return { ok: false, status: 500 }; }; });
    w.document.getElementById('movie_player').getPlayerResponse = () => ({ videoDetails: { videoId: 'BKlum202200', viewCount: '123456', shortDescription: 'x' },
      microformat: { playerMicroformatRenderer: { publishDate: '2022-03-05T00:00:00-08:00' } } });
    await tick(1700);
    const sub = w.document.getElementById('sub').textContent;
    ok(sub === '@bryankearney 1.6k likes 123k views 05/03/2022 more', 'watch page: "4 yr ago" -> ' + sub.split('views ')[1]);
    const meta = w.document.querySelector('#ytao-desc .ytao-desc-meta');
    ok(meta && meta.textContent === '123,456 views · 05/03/2022', 'description header uses DD/MM/YYYY -> ' + (meta && meta.textContent));
    ok(fetches === 0, 'watch page date needs no network request');
  }
  console.log(`== ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS CRASH', e); process.exit(2); });
