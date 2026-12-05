// v1.3 tests: expanded description (mobile + desktop), pill states, perf counters
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const SRC = fs.readFileSync(process.argv[2], 'utf8');
const MODE = process.argv[3] || 'desc-mobile'; // desc-mobile | desc-desktop | pill | perf
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS', m); } else { fail++; console.log('  FAIL', m); } };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function makeDom(url, body, settings) {
  const vc = new VirtualConsole(); const logs = [];
  vc.on('jsdomError', (e) => logs.push('JSDOMERR ' + e.message));
  const dom = new JSDOM(`<!doctype html><html><head></head><body>${body}</body></html>`, { url, runScripts: 'dangerously', pretendToBeVisual: true /* document.hidden=false like a page in front */, virtualConsole: vc });
  const w = dom.window;
  w.eval(`window.ManagedMediaSource = class extends EventTarget { addSourceBuffer(){ return new EventTarget(); } static isTypeSupported(){ return true; } };
    HTMLMediaElement.prototype.pause = function(){}; HTMLMediaElement.prototype.play = function(){ return Promise.resolve(); };`);
  const store = { settings: settings || {} };
  Object.assign(w, {
    GM_getValue: (k, d) => (k in store ? store[k] : d), GM_setValue: (k, v) => { store[k] = v; }, GM_registerMenuCommand: (c) => { (w.__menus = w.__menus || []).push(c); },
    GM_addStyle: (css) => { const s = w.document.createElement('style'); s.textContent = css; w.document.documentElement.appendChild(s); return s; },
    GM_addElement: (t, a) => { const e = w.document.createElement(t); Object.assign(e, a); w.document.documentElement.appendChild(e); return e; },
    GM_info: { injectInto: 'page', script: { version: 't' } }, GM_xmlhttpRequest: (o) => setTimeout(() => o.onload({ status: 404, responseText: '' }), 1),
  });
  w.unsafeWindow = w;
  return { w, logs };
}
const PR = (vid, desc) => ({ videoDetails: { videoId: vid, viewCount: '123456', shortDescription: desc, isLive: false },
  microformat: { playerMicroformatRenderer: { publishDate: '2022-03-05T00:00:00-08:00' } } });

(async () => {
  console.log('\n== ' + MODE);
  if (MODE === 'desc-mobile') {
    const body = `<div id="movie_player" class="html5-video-player"><video></video></div>
      <ytm-slim-video-information-renderer><h2>Title</h2></ytm-slim-video-information-renderer>
      <ytm-slim-video-action-bar-renderer id="bar"><div class="slim-video-action-bar-actions">buttons</div></ytm-slim-video-action-bar-renderer>
      <ytm-comments-entry-point-header-renderer id="comments">Comments</ytm-comments-entry-point-header-renderer>`;
    const { w, logs } = makeDom('https://m.youtube.com/watch?v=vid111', body);
    w.eval(SRC);
    const mp = w.document.getElementById('movie_player');
    let pr = PR('vid111', 'Tracklist:\n00:00 Intro\n1:02:03 Finale\nShop: https://example.com/shop.\nFollow https://x.com/abc');
    mp.getPlayerResponse = () => pr;
    let sought = null; mp.seekTo = (t) => { sought = t; };
    await tick(1700);
    const box = w.document.getElementById('ytao-desc');
    ok(!!box, 'description block rendered');
    ok(box && box.previousElementSibling && box.previousElementSibling.id === 'bar', 'placed directly under the action bar, above comments');
    ok(box && /123,456 views/.test(box.textContent) && /2022/.test(box.textContent), 'header: views + upload date -> ' + (box && box.querySelector('.ytao-desc-meta').textContent));
    const links = box ? [...box.querySelectorAll('a')] : [];
    const ext = links.filter((a) => (a.getAttribute('href') || '').startsWith('https://'));
    ok(ext.length === 2 && ext[0].getAttribute('href') === 'https://example.com/shop' && ext[0].target === '_blank', 'URLs linkified (trailing full stop excluded): ' + ext.map((a) => a.getAttribute('href')).join(' '));
    const ts = links.filter((a) => a.className === 'ytao-ts');
    ok(ts.length === 2, 'timestamps linkified: ' + ts.map((a) => a.textContent).join(', '));
    ts[1].dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    ok(sought === 3723, 'tapping 1:02:03 seeks to 3723 s -> ' + sought);
    ok(box && /Tracklist:\n00:00 Intro/.test(box.querySelector('.ytao-desc-body').textContent), 'line breaks preserved');
    // SPA navigation to another video -> block replaced, not duplicated
    w.history.pushState({}, '', '/watch?v=vid222');
    pr = PR('vid222', 'Second video description');
    w.document.dispatchEvent(new w.Event('yt-navigate-finish'));
    await tick(600);
    const boxes = w.document.querySelectorAll('#ytao-desc');
    ok(boxes.length === 1 && boxes[0].getAttribute('data-vid') === 'vid222' && /Second video/.test(boxes[0].textContent), 'SPA navigation: updated in place, no duplicates');
    // stale player data (still old video) -> must not render the wrong description
    w.history.pushState({}, '', '/watch?v=vid333');
    w.document.dispatchEvent(new w.Event('yt-navigate-finish'));
    await tick(600);
    // v1.7.7: the previous video's block is removed (its timestamps would seek the new video), nothing wrong rendered
    ok(!w.document.getElementById('ytao-desc'), 'waits for matching player data (no wrong or stale description shown)');
    // YouTube re-renders the metadata section and drops our block -> restored
    const old = w.document.getElementById('ytao-desc'); if (old) old.remove();
    pr = PR('vid333', 'Third');
    await tick(1700);
    ok(/Third/.test((w.document.getElementById('ytao-desc') || {}).textContent || ''), 'block restored after YouTube re-renders the page');
    ok(!logs.some((l) => /JSDOMERR/.test(l) && !/navigation/.test(l)), 'no errors');
  }

  if (MODE === 'desc-desktop') {
    const body = `<div id="movie_player"><video></video></div><ytd-watch-metadata><ytd-text-inline-expander id="description-inline-expander" collapsed><tp-yt-paper-button id="expand">...more</tp-yt-paper-button></ytd-text-inline-expander></ytd-watch-metadata>`;
    const { w } = makeDom('https://www.youtube.com/watch?v=d1', body);
    let clicks = 0;
    w.eval(SRC);
    const btn = w.document.getElementById('expand');
    btn.getClientRects = () => [1];
    btn.addEventListener('click', () => { clicks++; });
    w.document.getElementById('movie_player').getPlayerResponse = () => PR('d1', 'x');
    await tick(3300);
    ok(clicks === 1, 'desktop: "...more" pressed exactly once per video (clicks=' + clicks + ')');
    ok(!w.document.getElementById('ytao-desc'), 'desktop: no duplicate custom block');
  }

  if (MODE === 'pill') {
    const body = `<div id="movie_player"><video></video></div>`;
    const { w } = makeDom('https://m.youtube.com/watch?v=p1', body);
    w.eval(SRC);
    const v = w.document.querySelector('video');
    let rs = 0, vw = 0;
    Object.defineProperty(v, 'readyState', { get: () => rs });
    Object.defineProperty(v, 'videoWidth', { get: () => vw });
    await tick(300);
    const pill = () => w.document.getElementById('ytao-pill');
    v.dispatchEvent(new w.Event('loadedmetadata')); await tick(150);
    ok(pill().textContent === '🎧 Audio' && pill().getAttribute('data-state') === 'loading', 'before metadata: "🎧 Audio" dimmed, no ellipsis');
    rs = 1; vw = 0; v.dispatchEvent(new w.Event('loadedmetadata')); await tick(150);
    ok(pill().textContent === '🎧 Audio' && pill().getAttribute('data-state') === 'ok', 'audio-only via strict flags (no stub ever created): "🎧 Audio" solid');
    ok(w.document.documentElement.getAttribute('data-ytao-strip') === '1', 'thumbnail backdrop enabled for strict-mode audio');
    rs = 1; vw = 1280; v.dispatchEvent(new w.Event('loadedmetadata')); await tick(150);
    ok(pill().textContent === '🎧 Video leaking' && pill().getAttribute('data-state') === 'warn', 'video track present while audio-only on: amber warning');
    ok(!/…/.test(pill().textContent), 'no trailing ellipsis in any state');
  }

  if (MODE === 'perf') {
    // idle watch page for 10 s, then 10 s "playing": count expensive player calls
    const body = `<div id="movie_player" class="html5-video-player"><video></video></div><ytm-slim-video-action-bar-renderer></ytm-slim-video-action-bar-renderer>`;
    const { w } = makeDom('https://m.youtube.com/watch?v=perf1', body);
    w.eval(SRC);
    const mp = w.document.getElementById('movie_player');
    const n = { stats: 0, pr: 0, vstats: 0 };
    mp.getStatsForNerds = () => { n.stats++; return { debug_info: '' }; };
    mp.getPlayerResponse = () => { n.pr++; return PR('perf1', 'd'); };
    mp.getVideoStats = () => { n.vstats++; return { afmt: '251' }; };
    await tick(10000);
    const idle = { ...n };
    const v = w.document.querySelector('video');
    const iv = setInterval(() => v.dispatchEvent(new w.Event('timeupdate')), 250);
    await tick(10000);
    clearInterval(iv);
    const play = { stats: n.stats - idle.stats, pr: n.pr - idle.pr, vstats: n.vstats - idle.vstats };
    console.log('  PERF idle 10s:    getStatsForNerds=' + idle.stats + ' getPlayerResponse=' + idle.pr + ' getVideoStats=' + idle.vstats);
    console.log('  PERF playing 10s: getStatsForNerds=' + play.stats + ' getPlayerResponse=' + play.pr + ' getVideoStats=' + play.vstats);
    ok(true, 'measured');
  }
  console.log(`== ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS CRASH', e); process.exit(2); });
