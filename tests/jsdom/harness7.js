// v1.7.7 regression tests: SponsorBlock on <audio>, exact-date field mask, unsafe video ids
//   node harness7.js <script.user.js> sb-audio | dates-fieldmask | unsafe-vid | dates-title | dates-skip
const fs = require('fs');
const nodeCrypto = require('crypto');
const { JSDOM, VirtualConsole } = require('jsdom');
const SRC = fs.readFileSync(process.argv[2], 'utf8');
const MODE = process.argv[3] || 'sb-audio';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS', m); } else { fail++; console.log('  FAIL', m); } };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const sha = (s) => nodeCrypto.createHash('sha256').update(s).digest('hex');

function setup(url, body, settings, extra) {
  const vc = new VirtualConsole(); const logs = [];
  vc.on('jsdomError', (e) => logs.push('JSDOMERR ' + e.message));
  vc.on('log', (...a) => logs.push(a.join(' ')));
  const dom = new JSDOM(`<!doctype html><html><head><title>Test Title - YouTube</title></head><body>${body}</body></html>`, { url, runScripts: 'dangerously', pretendToBeVisual: true /* document.hidden=false like a page in front */, virtualConsole: vc });
  const w = dom.window;
  if (!w.crypto || !w.crypto.subtle) Object.defineProperty(w, 'crypto', { value: nodeCrypto.webcrypto, configurable: true });
  w.TextEncoder = w.TextEncoder || TextEncoder;
  w.eval(`window.ManagedMediaSource = class extends EventTarget { addSourceBuffer(){ const s = new EventTarget(); s.buffered = {length:0}; return s; } removeSourceBuffer(){} static isTypeSupported(){ return true; } };
    HTMLMediaElement.prototype.pause = function(){}; HTMLMediaElement.prototype.play = function(){ return Promise.resolve(); };
    class MediaSession { constructor(){ this.h = {}; this.metadata = null; } setActionHandler(a,f){ this.h[a]=f; } setPositionState(){} }
    window.MediaSession = MediaSession; Object.defineProperty(navigator, 'mediaSession', { value: new MediaSession() });
    window.MediaMetadata = class { constructor(o){ Object.assign(this, o); } };
    window.ytcfg = { data_: { INNERTUBE_API_KEY: 'KEY123', INNERTUBE_CONTEXT: { client: { clientName: 'MWEB', clientVersion: '2.2026' } }, INNERTUBE_CLIENT_VERSION: '2.2026', INNERTUBE_CONTEXT_CLIENT_NAME: 2 },
      get(k){ return this.data_[k]; }, set(o){ Object.assign(this.data_, o); } };
    window.IntersectionObserver = class { constructor(cb){ this.cb = cb; } observe(el){ setTimeout(() => this.cb([{ target: el, isIntersecting: true }]), 0); } unobserve(){} disconnect(){} };`);
  const store = { settings: settings || {} };
  const xhrCalls = [];
  Object.assign(w, {
    GM_getValue: (k, d) => (k in store ? store[k] : d), GM_setValue: (k, v) => { store[k] = v; }, GM_registerMenuCommand: () => {},
    GM_addStyle: (css) => { const s = w.document.createElement('style'); s.textContent = css; w.document.documentElement.appendChild(s); return s; },
    GM_addElement: (t, a) => { const e = w.document.createElement(t); Object.assign(e, a); w.document.documentElement.appendChild(e); return e; },
    GM_info: { injectInto: 'page', script: { version: 't' } },
    GM_xmlhttpRequest: (o) => { xhrCalls.push(o.method + ' ' + o.url); setTimeout(() => o.onload({ status: 404, responseText: '' }), 1); },
  });
  w.unsafeWindow = w;
  if (extra) extra(w, xhrCalls);
  w.eval(SRC);
  return { w, logs, xhrCalls };
}
const noErrors = (logs) => {
  const errs = logs.filter((l) => /JSDOMERR|Error/.test(l) && !/navigation|Not implemented/.test(l));
  ok(errs.length === 0, 'no unexpected errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
};

(async () => {
  console.log('\n== ' + MODE);

  // In Audio mode YouTube plays through <audio class="video-stream html5-main-video"> inside #movie_player
  // (measured on device 05/12/2026). SponsorBlock must act on that element, not only on <video>.
  if (MODE === 'sb-audio') {
    const VID = 'sbAudio0001';
    const body = `<div id="movie_player" class="html5-video-player"><div class="html5-video-container">
      <audio class="video-stream html5-main-video" src="blob:https://m.youtube.com/0b5d3c1e-sb"></audio></div></div>`;
    const { w, logs, xhrCalls } = setup('https://m.youtube.com/watch?v=' + VID, body, {}, (w, calls) => {
      w.GM_xmlhttpRequest = (o) => {
        calls.push(o.method + ' ' + o.url);
        setTimeout(() => {
          if (o.method === 'GET' && o.url.includes('/api/skipSegments/' + sha(VID).slice(0, 4))) {
            o.onload({ status: 200, responseText: JSON.stringify([
              { videoID: 'otherVideo1', segments: [{ segment: [1, 50], UUID: 'x', category: 'sponsor', actionType: 'skip' }] },
              { videoID: VID, segments: [
                { segment: [5, 20], UUID: 'a1', category: 'sponsor', actionType: 'skip' },
                { segment: [30, 40], UUID: 'a2', category: 'selfpromo', actionType: 'mute' },
              ] }]) });
          } else o.onload({ status: 200, responseText: '' });
        }, 5);
      };
    });
    const a = w.document.querySelector('audio');
    let cur = 0;
    Object.defineProperty(a, 'duration', { configurable: true, get: () => 600 });
    Object.defineProperty(a, 'currentTime', { configurable: true, get: () => cur, set: (x) => { cur = x; } });
    Object.defineProperty(a, 'paused', { configurable: true, get: () => false });
    a.muted = false;
    await tick(300);
    ok(xhrCalls.some((c) => c.startsWith('GET') && c.includes('/api/skipSegments/' + sha(VID).slice(0, 4))), 'SB segments requested for the watch page');
    cur = 10; a.dispatchEvent(new w.Event('timeupdate'));
    ok(cur === 20, 'SB on <audio>: sponsor segment skipped 10 -> ' + cur);
    await tick(20);
    ok(xhrCalls.some((c) => c.startsWith('POST') && c.includes('UUID=a1')), 'SB on <audio>: viewed count reported');
    cur = 32; a.dispatchEvent(new w.Event('timeupdate'));
    ok(a.muted === true, 'SB on <audio>: mute segment muted (muted=' + a.muted + ')');
    cur = 41; a.dispatchEvent(new w.Event('timeupdate'));
    ok(a.muted === false, 'SB on <audio>: unmuted after segment (muted=' + a.muted + ')');
    noErrors(logs);
  }

  // Exact-date lookups ask for only the dates (field mask) and parse the tiny response.
  if (MODE === 'dates-fieldmask') {
    const calls = [];
    const body = `<ytm-rich-grid-renderer><div id="g">
      <ytm-rich-item-renderer id="c1"><a href="/watch?v=FMaskVideo1">One</a><span id="t1">123k views • 4 years ago</span></ytm-rich-item-renderer>
    </div></ytm-rich-grid-renderer>`;
    const { w, logs } = setup('https://m.youtube.com/', body, {}, (w) => {
      w.fetch = async (url, opts) => {
        const h = opts && opts.headers;
        const get = (k) => {
          if (!h) return null;
          if (typeof h.get === 'function') return h.get(k);
          const hit = Object.keys(h).find((x) => x.toLowerCase() === k.toLowerCase());
          return hit ? h[hit] : null;
        };
        calls.push({ url: String(url), method: opts && opts.method, mask: get('X-Goog-FieldMask') });
        await new Promise((r) => setTimeout(r, 20));
        return { ok: true, status: 200, json: async () => ({ microformat: { playerMicroformatRenderer: { publishDate: '2024-11-21T09:29:16-08:00' } } }) };
      };
    });
    await tick(900);
    const c = calls.find((x) => /\/youtubei\/v1\/player/.test(x.url));
    ok(!!c && c.method === 'POST', 'date lookup POSTs to /youtubei/v1/player (' + (c ? c.method + ' ' + c.url : 'no call') + ')');
    ok(!!c && typeof c.mask === 'string' && c.mask.includes('microformat.playerMicroformatRenderer'), 'X-Goog-FieldMask asks for microformat.playerMicroformatRenderer -> ' + (c && c.mask));
    const t1 = w.document.getElementById('t1').textContent;
    ok(t1 === '123k views • 21/11/2024', 'field-masked response: "4 years ago" -> ' + t1);
    noErrors(logs);
  }

  // A `v` that is not 11 chars of [A-Za-z0-9_-] must never reach CSS or lock-screen artwork URLs.
  if (MODE === 'unsafe-vid') {
    const BAD = 'abc")' + ';x';
    const body = `<div id="player-container-id" class="player-container"><div id="player"><div id="movie_player" class="html5-video-player">
      <video class="html5-main-video" src="blob:https://m.youtube.com/unsafe"></video></div></div></div>`;
    const { w, logs } = setup('https://m.youtube.com/watch?v=abc%22)%3Bx', body, {});
    const mp = w.document.getElementById('movie_player');
    mp.getVideoData = () => ({ video_id: BAD, title: 'Test Title', author: 'Chan', isLive: false });
    const v = w.document.querySelector('video');
    Object.defineProperty(v, 'paused', { configurable: true, get: () => false });
    Object.defineProperty(v, 'readyState', { configurable: true, get: () => 4 });
    v.dispatchEvent(new w.Event('loadedmetadata'));
    v.dispatchEvent(new w.Event('playing'));
    await tick(3300); // two 1.5 s ticks
    const needles = ['abc"', 'abc%22', "abc\\\"", 'abc\\22'];
    const bad = [];
    for (const el of [w.document.documentElement, ...w.document.querySelectorAll('*')]) {
      const s = (el.getAttribute && el.getAttribute('style')) || '';
      const css = (el.style && el.style.cssText) || '';
      const thumb = (el.style && el.style.getPropertyValue && el.style.getPropertyValue('--ytao-thumb')) || '';
      const all = s + ' ' + css + ' ' + thumb;
      if (needles.some((n) => all.includes(n))) bad.push((el.id || el.tagName.toLowerCase()) + ': ' + all.slice(0, 120));
    }
    ok(bad.length === 0, 'no inline style / custom property contains the unsafe id' + (bad.length ? ' -> ' + bad.slice(0, 3).join(' | ') : ''));
    const md = w.navigator.mediaSession.metadata;
    const art = (md && md.artwork) || [];
    const badArt = art.map((x) => x && x.src).filter((s) => s && needles.some((n) => s.includes(n)));
    ok(badArt.length === 0, 'lock-screen artwork does not include the unsafe id' + (badArt.length ? ' -> ' + badArt.join(' | ') : '') + (md ? '' : ' (no metadata set)'));
    noErrors(logs);
  }

  // A fetch stub for /youtubei/v1/player date lookups: records each POST, answers with a field-masked date
  const dateFetch = (calls, iso) => async (url, opts) => {
    let vid = '';
    try { vid = JSON.parse(opts.body).videoId; } catch (e) { }
    calls.push({ url: String(url), method: opts && opts.method, vid });
    await new Promise((r) => setTimeout(r, 20));
    return { ok: true, status: 200, json: async () => ({ microformat: { playerMicroformatRenderer: { publishDate: iso } } }) };
  };

  // Exact dates must swap the byline's "2 years ago", never a title that happens to say "... ago".
  if (MODE === 'dates-title') {
    const calls = [];
    const body = `<ytm-rich-grid-renderer><div id="g">
      <ytm-rich-item-renderer id="c1"><a href="/watch?v=TitleVideo1"><h3 class="media-item-headline"><span id="h1">I quit my job 3 months ago</span></h3></a>
        <ytm-badge-and-byline-renderer><span id="b1">12k views • 2 years ago</span></ytm-badge-and-byline-renderer></ytm-rich-item-renderer>
    </div></ytm-rich-grid-renderer>`;
    const { w, logs } = setup('https://m.youtube.com/', body, {}, (w) => { w.fetch = dateFetch(calls, '2024-11-21T09:29:16-08:00'); });
    await tick(900);
    const h1 = w.document.getElementById('h1').textContent, b1 = w.document.getElementById('b1').textContent;
    ok(calls.length === 1, 'feed: one date lookup (' + calls.length + ')');
    ok(h1 === 'I quit my job 3 months ago', 'feed: title left unchanged -> ' + h1);
    ok(b1 === '12k views • 21/11/2024', 'feed: byline "2 years ago" -> ' + b1);
    noErrors(logs);

    // watch page: title (h2) inside ytm-slim-video-metadata-section-renderer
    const wbody = `<div id="movie_player"><video></video></div>
      <ytm-slim-video-metadata-section-renderer><h2 id="wt">Why I left the band 3 months ago</h2>
        <span id="ws">@chan 1.6k likes 123k views 2 years ago more</span></ytm-slim-video-metadata-section-renderer>`;
    let fetches = 0;
    const s2 = setup('https://m.youtube.com/watch?v=WatchTitle1', wbody, {}, (w) => { w.fetch = async () => { fetches++; return { ok: false, status: 500 }; }; });
    s2.w.document.getElementById('movie_player').getPlayerResponse = () => ({ videoDetails: { videoId: 'WatchTitle1', viewCount: '123456', shortDescription: 'x' },
      microformat: { playerMicroformatRenderer: { publishDate: '2024-11-21T09:29:16-08:00' } } });
    await tick(1700);
    const wt = s2.w.document.getElementById('wt').textContent, ws = s2.w.document.getElementById('ws').textContent;
    ok(wt === 'Why I left the band 3 months ago', 'watch: title left unchanged -> ' + wt);
    ok(ws === '@chan 1.6k likes 123k views 21/11/2024 more', 'watch: byline "2 years ago" -> ' + ws);
    noErrors(s2.logs);
  }

  // No lookup for a playlist/mix card (its link names the first video) or for a card with no relative date.
  if (MODE === 'dates-skip') {
    const calls = [];
    const body = `<ytm-rich-grid-renderer><div id="g">
      <ytm-rich-item-renderer id="c1"><a href="/watch?v=ListVideo01&list=RDListVideo01&start_radio=1">Mix</a><span id="t1">Mix • 2 years ago</span></ytm-rich-item-renderer>
      <ytm-rich-item-renderer id="c2"><a href="/watch?v=NoAgoVideo1">No date</a><span id="t2">12k views</span></ytm-rich-item-renderer>
      <ytm-rich-item-renderer id="c3"><a href="/watch?v=CtrlVideo01">Control</a><span id="t3">5k views • 3 days ago</span></ytm-rich-item-renderer>
    </div></ytm-rich-grid-renderer>`;
    const { w, logs } = setup('https://m.youtube.com/', body, {}, (w) => { w.fetch = dateFetch(calls, '2026-12-02T10:00:00-08:00'); });
    await tick(1000);
    const posts = calls.filter((c) => c.method === 'POST' && /\/youtubei\/v1\/player/.test(c.url));
    const vids = posts.map((c) => c.vid).join(',');
    ok(!posts.some((c) => c.vid === 'ListVideo01'), 'no lookup for a &list= (mix/playlist) card -> [' + vids + ']');
    ok(!posts.some((c) => c.vid === 'NoAgoVideo1'), 'no lookup for a card without "ago" text -> [' + vids + ']');
    ok(posts.length === 1 && posts[0].vid === 'CtrlVideo01', 'exactly one lookup, for the dated card (' + posts.length + ')');
    const t1 = w.document.getElementById('t1').textContent, t3 = w.document.getElementById('t3').textContent;
    ok(t1 === 'Mix • 2 years ago', 'mix card text untouched -> ' + t1);
    ok(t3 === '5k views • 02/12/2026', 'dated card swapped -> ' + t3);
    noErrors(logs);
  }

  console.log(`== ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS CRASH', e); process.exit(2); });
