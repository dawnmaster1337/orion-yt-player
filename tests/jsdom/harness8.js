// v1.7.8: locked-screen diagnostics (Details -> "Locked screen") for track changes that stall until unlock
//   node harness8.js <script.user.js> lock-stall | lock-ok | lock-quiet | autoplay-sound | autoplay-paused | autoplay-off | autoplay-stop
const fs = require('fs');
const nodeCrypto = require('crypto');
const { JSDOM, VirtualConsole } = require('jsdom');
const SRC = fs.readFileSync(process.argv[2], 'utf8');
const MODE = process.argv[3] || 'lock-stall';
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


// The page's real visibility is driven by a flag (like a phone lock), installed before the script captures the
// native hidden getter; requestAnimationFrame holds callbacks like iOS does for a locked page.
function lockable(w) {
  w.__locked = false; w.__held = []; w.__clock = 0;
  Object.defineProperty(w.Document.prototype, 'hidden', { configurable: true, get() { return w.__locked; } });
  w.requestAnimationFrame = (cb) => { w.__held.push(cb); return w.__held.length; };
  const realNow = w.Date.now.bind(w.Date);
  w.Date.now = () => realNow() + w.__clock;
}
const setLock = (w, on) => { w.__locked = on; w.document.dispatchEvent(new w.Event('visibilitychange')); };
const fire = (w, el, ev) => el.dispatchEvent(new w.Event(ev));
const diag = (w) => w.document.documentElement.getAttribute('data-ytao-lockdiag') || '';
const PLAYER = `<div id="movie_player" class="html5-video-player"><div class="html5-video-container">
  <audio class="video-stream html5-main-video" src="blob:https://m.youtube.com/lock-1"></audio></div></div>`;

(async () => {
  console.log('\n== ' + MODE);

  // Tester report (06/12/2026): playlist on a locked phone, track ends, lock screen keeps the old title at 0:00,
  // next track only plays after unlock. Details must show what happened while locked and the verdict.
  if (MODE === 'lock-stall') {
    const { w, logs } = setup('https://m.youtube.com/watch?v=lockTrack01&list=PLx', PLAYER, {}, lockable);
    const a = w.document.querySelector('audio');
    w.requestAnimationFrame(() => {}); // a frame requested while visible is not counted
    await tick(50);
    fire(w, a, 'ended');
    ok(diag(w) === '', 'nothing logged while the page is visible');
    setLock(w, true);
    await tick(20);
    w.requestAnimationFrame(() => {}); w.requestAnimationFrame(() => {}); // YouTube's scheduler queues frame jobs
    fire(w, a, 'ended'); fire(w, a, 'emptied'); fire(w, a, 'loadstart');
    w.__clock += 95000; // iOS suspended the page: no timer ran for 95 s
    setLock(w, false);
    await tick(20);
    const t = diag(w);
    ok(/^Last lock: track ended \d\d:\d\d:\d\d, next track did NOT start until unlock/.test(t), 'verdict: next track did not start until unlock');
    ok(/\d\d:\d\d:\d\d locked/.test(t) && /ended t=/.test(t) && /emptied t=/.test(t) && /loadstart t=\S+ lockTrack01/.test(t), 'timeline has lock, ended, emptied, loadstart with the video id');
    ok(/no script timer ran for 9\d s/.test(t), 'timer gap (page suspended) reported');
    ok(/unlocked after 9\d s \| 2 frame jobs were waiting/.test(t), 'unlock line counts the frame jobs held while locked');
    noErrors(logs);
  }

  // Healthy case: the next track starts while still locked; the lock-screen title change is logged.
  if (MODE === 'lock-ok') {
    const { w, logs } = setup('https://m.youtube.com/watch?v=lockTrack01&list=PLx', PLAYER, {}, lockable);
    const a = w.document.querySelector('audio');
    w.navigator.mediaSession.metadata = new w.MediaMetadata({ title: 'First track' });
    await tick(50);
    setLock(w, true);
    fire(w, a, 'ended');
    w.__clock += 3000;
    w.navigator.mediaSession.metadata = new w.MediaMetadata({ title: 'Second track' });
    fire(w, a, 'loadedmetadata'); fire(w, a, 'playing');
    setLock(w, false);
    await tick(20);
    const t = diag(w);
    ok(/^Last lock: next track started while locked, 3\.\d s after the previous ended/.test(t), 'verdict: started while locked, with the gap');
    ok(/lock-screen title: Second track/.test(t) && !/lock-screen title: First track/.test(t), 'lock-screen title change logged (only the change)');
    ok(!/no script timer ran/.test(t), 'no timer gap reported for a short lock');
    noErrors(logs);
  }

  // Events from other media (feed previews) are ignored; a lock with no track change gives no verdict.
  if (MODE === 'lock-quiet') {
    const { w, logs } = setup('https://m.youtube.com/watch?v=lockTrack01', PLAYER + '<ytm-thumbnail-cover><div class="video-preview-shim"><video src="blob:x-prev"></video></div></ytm-thumbnail-cover>', {}, lockable);
    const prev = w.document.querySelector('video');
    await tick(50);
    setLock(w, true);
    fire(w, prev, 'ended'); fire(w, prev, 'playing');
    setLock(w, false);
    await tick(20);
    const t = diag(w);
    ok(!/^Last lock/.test(t), 'no verdict without a track change');
    ok(!/ended|playing/.test(t), 'preview element events ignored');
    ok(/locked/.test(t) && /unlocked after \d+ s/.test(t), 'lock and unlock logged');
    noErrors(logs);
  }

  // Fresh page load: YouTube autoplays muted (iOS needs a tap for sound). The script unmutes at once, once per video.
  if (MODE === 'autoplay-sound' || MODE === 'autoplay-paused' || MODE === 'autoplay-off') {
    const settings = MODE === 'autoplay-off' ? { autoUnmute: false, noAutoplay: false } : { noAutoplay: false };
    const { w, logs } = setup('https://m.youtube.com/watch?v=autoPlay001', PLAYER, settings, lockable);
    const a = w.document.querySelector('audio');
    const p = w.document.getElementById('movie_player');
    let unMuteCalls = 0; p.unMute = () => { unMuteCalls++; };
    let paused = false;
    Object.defineProperty(a, 'paused', { configurable: true, get: () => paused });
    a.muted = true;
    await tick(50);
    // WebKit pauses a muted autoplay that is un-muted without a gesture
    if (MODE === 'autoplay-paused') a.addEventListener('volumechange', () => { if (!a.muted) paused = true; });
    fire(w, a, 'playing');
    await tick(700);
    const attr = w.document.documentElement.getAttribute('data-ytao-autounmute') || '';
    if (MODE === 'autoplay-off') {
      ok(a.muted === true && unMuteCalls === 0, 'Auto-unmute off: muted autoplay left alone');
    } else {
      ok(a.muted === false && unMuteCalls === 1, 'muted autoplay unmuted at once (player.unMute + element)');
      ok(attr === 'autoPlay001 started muted, ' + (MODE === 'autoplay-paused' ? 'paused by the browser: tap play for sound' : 'playing with sound'), 'Details result: ' + attr);
      // you mute it yourself; YouTube fires playing again (seek / buffering): stays muted
      a.muted = true; paused = false;
      fire(w, a, 'playing'); await tick(700);
      ok(a.muted === true && unMuteCalls === 1, 'your own mute sticks (no second automatic unmute)');
    }
    if (MODE !== 'autoplay-off') {
      // SPA move to the next video, still before any tap: tried once for that video too
      w.history.pushState({}, '', '/watch?v=autoPlay002'); a.muted = true; paused = false;
      fire(w, a, 'playing'); await tick(700);
      ok(a.muted === false && unMuteCalls === 2, 'next video before any tap: unmuted once');
      a.muted = false; fire(w, a, 'playing'); await tick(50);
      w.history.pushState({}, '', '/watch?v=autoPlay003'); fire(w, a, 'playing'); await tick(50);
      ok(/autoPlay003 started with sound/.test(w.document.documentElement.getAttribute('data-ytao-autounmute') || ''), 'a video that starts with sound is reported too');
    }
    // a muted preview element is never touched
    const prev = w.document.createElement('video'); prev.muted = true; w.document.body.appendChild(prev);
    fire(w, prev, 'playing'); await tick(50);
    ok(prev.muted === true, 'other media (previews) left muted');
    noErrors(logs);
  }

  // Default: no autoplay on page load. Before any tap, a watch page that starts by itself is paused (max 3 times).
  if (MODE === 'autoplay-stop') {
    const { w, logs } = setup('https://m.youtube.com/watch?v=autoStop001', PLAYER, {}, lockable);
    const a = w.document.querySelector('audio');
    const p = w.document.getElementById('movie_player');
    let pv = 0, unMuteCalls = 0; p.pauseVideo = () => { pv++; }; p.unMute = () => { unMuteCalls++; };
    a.muted = true;
    await tick(50);
    fire(w, a, 'playing');
    await tick(20);
    ok(pv === 1, 'autoplay on page load paused via player.pauseVideo');
    ok(a.muted === true && unMuteCalls === 0, 'not unmuted (your tap on play gives sound)');
    ok((w.document.documentElement.getAttribute('data-ytao-autoplay') || '') === 'autoStop001 stopped (no autoplay): tap play', 'Details shows it was stopped');
    for (let i = 0; i < 4; i++) fire(w, a, 'playing');
    ok(pv === 3, 'YouTube retrying is not fought forever (3 pauses, got ' + pv + ')');
    noErrors(logs);
  }

  console.log(`== ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("HARNESS CRASH", e); process.exit(2); });
