// v1.1 feature tests: ad pruning, audio quality, ad skip, feed CSS, SponsorBlock
const fs = require('fs');
const nodeCrypto = require('crypto');
const { JSDOM, VirtualConsole } = require('jsdom');
const SRC = fs.readFileSync(process.argv[2], 'utf8');
const SETTINGS = JSON.parse(process.argv[3] || '{}');
const MODE = process.argv[4] || 'page';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS', m); } else { fail++; console.log('  FAIL', m); } };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const sha = (s) => nodeCrypto.createHash('sha256').update(s).digest('hex');

const FORMATS = () => ([
  { itag: 160, mimeType: 'video/mp4; codecs="avc1.4d400c"', width: 256, height: 144, bitrate: 100000 },
  { itag: 137, mimeType: 'video/mp4; codecs="avc1.640028"', width: 1920, height: 1080, bitrate: 4000000 },
  { itag: 278, mimeType: 'video/webm; codecs="vp9"', width: 256, height: 144, bitrate: 90000 },
  { itag: 140, mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 130000 },
  { itag: 249, mimeType: 'audio/webm; codecs="opus"', bitrate: 50000 },
  { itag: 250, mimeType: 'audio/webm; codecs="opus"', bitrate: 70000 },
  { itag: 251, mimeType: 'audio/webm; codecs="opus"', bitrate: 140000 },
  { itag: 251, mimeType: 'audio/webm; codecs="opus"', bitrate: 140000, audioTrack: { id: 'fr.4' } },
]);

(async () => {
  const vc = new VirtualConsole();
  const logs = [];
  vc.on('log', (...a) => logs.push(a.join(' ')));
  vc.on('warn', (...a) => logs.push('WARN ' + a.join(' ')));
  vc.on('jsdomError', (e) => logs.push('JSDOMERR ' + e.message));
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="movie_player" class="html5-video-player"><video class="html5-main-video"></video></div><ytd-ad-slot-renderer id="feedad">ad</ytd-ad-slot-renderer></body></html>',
    { url: 'https://m.youtube.com/watch?v=abc123', runScripts: 'dangerously', pretendToBeVisual: true /* document.hidden=false like a page in front */, virtualConsole: vc });
  const w = dom.window;
  if (!w.crypto || !w.crypto.subtle) Object.defineProperty(w, 'crypto', { value: nodeCrypto.webcrypto, configurable: true });
  w.TextEncoder = w.TextEncoder || TextEncoder;

  w.eval(`
    class MSB extends EventTarget { addSourceBuffer(t){ const s = new EventTarget(); s.buffered = {length:0}; return s; } removeSourceBuffer(){}
      static isTypeSupported(t){ return true; } }
    window.ManagedMediaSource = class ManagedMediaSource extends MSB {};
    HTMLMediaElement.prototype.pause = function(){}; HTMLMediaElement.prototype.play = function(){ return Promise.resolve(); };
    class MediaSession { constructor(){ this.h = {}; } setActionHandler(a,f){ this.h[a]=f; } setPositionState(){} }
    window.MediaSession = MediaSession; Object.defineProperty(navigator, 'mediaSession', { value: new MediaSession() });
    window.Response = class Response { constructor(t){ this.t = t; } json(){ return Promise.resolve((0, eval)('(' + this.t + ')')); } };
  `);

  const store = { settings: SETTINGS };
  const xhrCalls = [];
  w.GM_getValue = (k, d) => (k in store ? store[k] : d);
  w.GM_setValue = (k, v) => { store[k] = v; };
  w.GM_registerMenuCommand = (c) => { (w.__menus = w.__menus || []).push(c); };
  w.GM_addStyle = (css) => { const s = w.document.createElement('style'); s.textContent = css; w.document.documentElement.appendChild(s); return s; };
  w.GM_addElement = (tag, attrs) => { const el = w.document.createElement(tag); Object.assign(el, attrs); (w.document.head || w.document.documentElement).appendChild(el); return el; };
  w.GM_info = { injectInto: MODE, script: { version: 't' } };
  w.unsafeWindow = MODE === 'page' ? w : {};
  w.GM_xmlhttpRequest = (o) => {
    xhrCalls.push(o.method + ' ' + o.url);
    setTimeout(() => {
      if (o.method === 'GET' && o.url.includes('/api/skipSegments/' + sha('abc123').slice(0, 5))) {
        o.onload({ status: 200, responseText: JSON.stringify([
          { videoID: 'other1', segments: [{ segment: [1, 50], UUID: 'x', category: 'sponsor', actionType: 'skip' }] },
          { videoID: 'abc123', segments: [
            { segment: [5, 20], UUID: 'u1', category: 'sponsor', actionType: 'skip' },
            { segment: [30, 40], UUID: 'u2', category: 'selfpromo', actionType: 'mute' },
          ] }]) });
      } else o.onload({ status: 200, responseText: '' });
    }, 5);
  };

  w.eval(SRC);
  const root = w.document.documentElement;
  console.log(`\n== settings=${JSON.stringify(SETTINGS)} mode=${MODE}`);

  // ---- ad pruning: initial player response ----
  w.eval(`var ytInitialPlayerResponse = { videoDetails: { videoId: 'abc123', isLive: false },
    adPlacements: [1], playerAds: [2], adSlots: [3], adBreakHeartbeatParams: 'x',
    streamingData: { adaptiveFormats: ${JSON.stringify(FORMATS())} } };`);
  const ipr = w.ytInitialPlayerResponse;
  const adPrune = SETTINGS.adPrune !== false;
  ok(adPrune ? !('adPlacements' in ipr) && !('playerAds' in ipr) && !('adSlots' in ipr) && !('adBreakHeartbeatParams' in ipr) : 'adPlacements' in ipr,
    adPrune ? 'initial response: ad fields stripped' : 'adPrune off: ad fields kept');

  // ---- JSON.parse path (XHR / pbj array form) ----
  const parsed = w.JSON.parse(JSON.stringify([{ playerResponse: { adPlacements: [1], videoDetails: { videoId: 'zz' }, streamingData: { adaptiveFormats: [] } } }, { response: {} }]));
  ok(adPrune ? !('adPlacements' in parsed[0].playerResponse) : true, 'JSON.parse [].playerResponse.adPlacements stripped');
  const reel = w.JSON.parse(JSON.stringify({ entries: [{ command: { reelWatchEndpoint: { adClientParams: { isAd: true } } } }, { command: { reelWatchEndpoint: {} } }] }));
  ok(adPrune ? reel.entries.length === 1 : reel.entries.length === 2, 'Shorts ad entries removed');
  const pre = w.JSON.parse(JSON.stringify({ endpoint: { watchEndpoint: { unserializedPrefetchData: { playerResponse: { adSlots: [1], playabilityStatus: {}, videoDetails: {} } } } } }));
  ok(adPrune ? !('adSlots' in pre.endpoint.watchEndpoint.unserializedPrefetchData.playerResponse) : true, 'resolve_url prefetch playerResponse stripped');

  // ---- Response.json path ----
  const rj = await new w.Response(JSON.stringify({ adPlacements: [1], streamingData: { adaptiveFormats: [] }, videoDetails: { videoId: 'q' } })).json();
  ok(adPrune ? !('adPlacements' in rj) : true, 'fetch Response.json() stripped');
  ok(JSON.stringify(w.JSON.parse('{"a":1}')) === '{"a":1}', 'unrelated JSON untouched');

  // ---- audio quality + video clamp on formats ----
  const itags = ipr.streamingData.adaptiveFormats.map((f) => f.itag);
  const aq = SETTINGS.audioQuality || 'auto';
  const audioIt = itags.filter((i) => [140, 249, 250, 251].includes(i));
  const videoIt = itags.filter((i) => [160, 137, 278].includes(i));
  if (aq === 'auto') ok(audioIt.length === 5, 'auto: all audio formats kept');
  if (aq === 'saver') ok(audioIt.join() === '249', 'saver: only lowest (249) kept -> ' + audioIt);
  if (aq === 'aac') ok(audioIt.join() === '140', 'aac: only 140 kept -> ' + audioIt);
  if (aq === 'high') ok(audioIt.join() === '251,251', 'high: best Opus kept incl. 2nd language track -> ' + audioIt);
  if (SETTINGS.audioOnly !== false && SETTINGS.clamp !== false) ok(videoIt.sort().join() === '160,278', 'video formats clamped to 144p -> ' + videoIt);
  else ok(videoIt.length === 3, 'no clamp: all video formats kept');

  // live response must be untouched (formats)
  const live = w.JSON.parse(JSON.stringify({ videoDetails: { videoId: 'live1', isLive: true }, streamingData: { adaptiveFormats: FORMATS() } }));
  ok(live.streamingData.adaptiveFormats.length === 8, 'live: formats untouched');

  // ---- ad skip ----
  const mp = w.document.getElementById('movie_player');
  const v = w.document.querySelector('video');
  let cur = 3;
  Object.defineProperty(v, 'duration', { configurable: true, get: () => 30 });
  Object.defineProperty(v, 'currentTime', { configurable: true, get: () => cur, set: (x) => { cur = x; } });
  v.muted = false;
  v.dispatchEvent(new w.Event('loadedmetadata'));   // real pages load metadata before ads -> player observer attaches
  await tick(20);
  mp.classList.add('ad-showing');
  await tick(60);                                   // class observer should react almost instantly
  const adSkip = SETTINGS.adSkip !== false;
  ok(adSkip ? cur === 30 && v.muted === true : cur === 3, adSkip ? 'CSAI ad: muted + seeked to end' : 'adSkip off: untouched');
  mp.classList.remove('ad-showing');
  await tick(60);
  ok(v.muted === false, 'after ad: mute restored');
  let seekedTo = null;
  mp.getStatsForNerds = () => ({ debug_info: 'SSAP, AD xyz' });
  mp.getProgressState = () => ({ duration: 15, current: 2 });
  mp.seekTo = (t) => { seekedTo = t; };
  // simulate playback: timeupdate ~4x/s (SSAP stats are polled every 1.5 s while playing). Stops at the first seek;
  // the 5 s ceiling leaves room for a slow CI runner.
  for (let i = 0; i < (adSkip ? 20 : 7) && seekedTo === null; i++) { v.dispatchEvent(new w.Event('timeupdate')); await tick(250); }
  console.log('    (SSAP detected after ~' + (seekedTo === null ? 'never' : 'playback tick') + ')');
  ok(adSkip ? seekedTo === 15 : seekedTo === null, 'SSAP (server-stitched) ad: player.seekTo(ad end)');
  mp.getStatsForNerds = () => ({ debug_info: 'normal', codecs: 'avc1.4d400c (160) / opus (251)' });
  await tick(6300);                                 // diagnostics refresh every ~4.5 s
  ok(adSkip ? root.getAttribute('data-ytao-skipped') === '2' : true, 'ads-skipped counter = 2');
  ok(/251/.test(root.getAttribute('data-ytao-afmt') || ''), 'playing audio format detected: ' + root.getAttribute('data-ytao-afmt'));

  // ---- feed CSS ----
  const feedClean = SETTINGS.feedClean !== false;
  const css = [...w.document.querySelectorAll('style')].map((s) => s.textContent).join('\n');
  ok(feedClean ? /ytd-ad-slot-renderer/.test(css) && /ad-slot-renderer/.test(css) : !/ytd-ad-slot-renderer/.test(css), 'feed ad CSS ' + (feedClean ? 'present' : 'absent'));
  ok(!/#player-ads/.test(css), '#player-ads not hidden (uBO exception)');

  // ---- SponsorBlock ----
  const sbMode = SETTINGS.sponsorBlock || 'recommended';
  await tick(300);
  const getCall = xhrCalls.find((c) => c.startsWith('GET'));
  if (sbMode === 'off') ok(!getCall, 'SponsorBlock off: no requests');
  else {
    ok(!!getCall && getCall.includes('/' + sha('abc123').slice(0, 5) + '?') && !getCall.includes('abc123'), 'SB uses hash prefix, video ID not sent');
    ok(decodeURIComponent(getCall).includes(sbMode === 'sponsors' ? '["sponsor"]' : '"selfpromo"'), 'SB categories match preset');
    cur = 10; v.muted = false;
    v.dispatchEvent(new w.Event('timeupdate'));
    ok(cur === 20, 'SB: sponsor segment skipped 10 -> ' + cur);
    await tick(20);
    ok(xhrCalls.some((c) => c.startsWith('POST') && c.includes('UUID=u1')), 'SB: viewed count reported');
    cur = 21; v.dispatchEvent(new w.Event('timeupdate'));
    ok(cur === 21, 'SB: no re-skip after landing');
    cur = 32; v.dispatchEvent(new w.Event('timeupdate'));
    ok(v.muted === true, 'SB: mute segment muted');
    cur = 41; v.dispatchEvent(new w.Event('timeupdate'));
    ok(v.muted === false, 'SB: unmuted after segment');
    cur = 2; v.dispatchEvent(new w.Event('timeupdate'));
    cur = 6; v.dispatchEvent(new w.Event('timeupdate'));
    ok(cur === 20, 'SB: re-skips after rewinding before segment');
    root.setAttribute('data-ytao-ad', '1'); cur = 2; v.dispatchEvent(new w.Event('timeupdate')); cur = 7; v.dispatchEvent(new w.Event('timeupdate'));
    ok(cur === 7, 'SB: never skips while an ad is playing');
    root.setAttribute('data-ytao-ad', '0');
    ok(!!w.document.getElementById('ytao-toast'), 'SB: toast shown');
  }

  ok((w.__menus || []).some((m) => /Audio quality/.test(m)) && (w.__menus || []).some((m) => /SponsorBlock/.test(m)), 'new menu commands present');
  const errs = logs.filter((l) => /JSDOMERR|Error/.test(l) && !/navigation|Not implemented/.test(l));
  ok(errs.length === 0, 'no unexpected errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(`== ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS CRASH', e); process.exit(2); });
