// Simulated iPhone/Orion environment test for the userscript.
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const SRC = fs.readFileSync(process.argv[2], 'utf8');
const MODE = process.argv[3] || 'page'; // 'page' | 'content'
const URL0 = process.argv[4] || 'https://m.youtube.com/watch?v=abc123';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS', m); } else { fail++; console.log('  FAIL', m); } };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const vc = new VirtualConsole();
  const logs = [];
  vc.on('log', (...a) => logs.push(a.join(' ')));
  vc.on('warn', (...a) => logs.push('WARN ' + a.join(' ')));
  vc.on('jsdomError', (e) => logs.push('JSDOMERR ' + e.message));
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="movie_player" class="html5-video-player"><div class="html5-video-container"><video class="html5-main-video"></video></div></div></body></html>',
    { url: URL0, runScripts: 'dangerously', virtualConsole: vc });
  const w = dom.window;

  // ---- iPhone-like media environment ----
  let realHidden = false;
  Object.defineProperty(w.Document.prototype, 'hidden', { configurable: true, get() { return realHidden; } });
  Object.defineProperty(w.Document.prototype, 'visibilityState', { configurable: true, get() { return realHidden ? 'hidden' : 'visible'; } });
  w.eval(`
    class MediaSourceBase extends EventTarget {
      constructor(){ super(); this._sbs = []; }
      addSourceBuffer(type){ const sb = new EventTarget(); sb.type = type; sb.buffered = { length: 1, start(){return 0}, end(){return 42} }; this._sbs.push(sb); return sb; }
      removeSourceBuffer(sb){ if (!this._sbs.includes(sb)) throw new DOMException('not found','NotFoundError'); }
      static isTypeSupported(t){ return true; }
    }
    class ManagedMediaSource extends MediaSourceBase {}
    window.ManagedMediaSource = ManagedMediaSource; // no window.MediaSource, like iPhone
    HTMLMediaElement.prototype.pause = function(){ this._paused = true; this.__pauseCalls = (this.__pauseCalls||0)+1; };
    HTMLMediaElement.prototype.play = function(){ this._paused = false; this.__playCalls = (this.__playCalls||0)+1; return Promise.resolve(); };
    HTMLMediaElement.prototype.canPlayType = function(t){ return 'maybe'; };
    Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get(){ return this._paused !== false; } });
    class MediaSession { constructor(){ this.h = {}; this.metadata = null; }
      setActionHandler(a, f){ this.h[a] = f; } setPositionState(s){ this.pos = s; } }
    window.MediaSession = MediaSession;
    Object.defineProperty(navigator, 'mediaSession', { value: new MediaSession(), configurable: true });
    window.MediaMetadata = class { constructor(o){ Object.assign(this, o); } };
  `);

  // ---- GM API mocks ----
  const store = process.env.YTAO_SETTINGS ? { settings: JSON.parse(process.env.YTAO_SETTINGS) } : {};
  w.GM_getValue = (k, d) => (k in store ? store[k] : d);
  w.GM_setValue = (k, v) => { store[k] = v; };
  w.GM_registerMenuCommand = (c) => { (w.__menus = w.__menus || []).push(c); return c; };
  w.GM_addStyle = (css) => { const s = w.document.createElement('style'); s.textContent = css; w.document.documentElement.appendChild(s); return s; };
  w.GM_addElement = (tag, attrs) => { const el = w.document.createElement(tag); Object.assign(el, attrs); (w.document.head || w.document.documentElement).appendChild(el); return el; };
  w.GM_info = { injectInto: MODE, script: { version: 'test' } };
  if (MODE === 'page') w.unsafeWindow = w;
  else w.unsafeWindow = {}; // content realm: unsafeWindow is NOT the page

  // In content mode the sandbox must not leak the page payload; run script in a separate "realm" wrapper
  w.eval(SRC);
  await tick(5);
  const root = w.document.documentElement;
  console.log(`\n== mode=${MODE} url=${URL0}`);
  ok(root.getAttribute('data-ytao-ok') === '1', 'payload reached page realm');
  ok(!!w.__YTAO__, '__YTAO__ state object on page window');

  // ---- page scripts run after us ----
  w.eval(`
    var ytcfg = { d: function(){ return window.yt && yt.config_ || ytcfg.data_ || (ytcfg.data_ = {}); },
      set: function(){ var a = arguments; if (a.length > 1) ytcfg.d()[a[0]] = a[1]; else for (var k in a[0]) ytcfg.d()[k] = a[0][k]; } };
    ytcfg.set({ PLAYER_CONFIG: {}, WEB_PLAYER_CONTEXT_CONFIGS: {
      WEB_PLAYER_CONTEXT_CONFIG_ID_MWEB_WATCH: { serializedExperimentFlags: 'foo=1' },
      WEB_PLAYER_CONTEXT_CONFIG_ID_MWEB_SHORTS: { serializedExperimentFlags: 'foo=1' } } });
    var ytInitialPlayerResponse = { videoDetails: { videoId: 'abc123', isLive: false },
      messages: [{ youThereRenderer: { configData: { youThereData: { playbackPauseDelayMs: 5000, promptDelaySec: 30, lactThresholdMs: 60000 } } } }] };
  `);
  const conf = w.ytcfg.d();
  const isShortsUrl = URL0.includes('/shorts/');
  if (!isShortsUrl) {
    ok(conf.PLAYER_CONFIG.deviceIsAudioOnly === true, 'L1: PLAYER_CONFIG.deviceIsAudioOnly');
    const mw = conf.WEB_PLAYER_CONTEXT_CONFIGS.WEB_PLAYER_CONTEXT_CONFIG_ID_MWEB_WATCH;
    ok(mw.deviceIsAudioOnly === true && /html5_onesie_audio_only_playback=true/.test(mw.serializedExperimentFlags) && /foo=1/.test(mw.serializedExperimentFlags), 'L1: watch context flags (existing flags kept)');
    ok(!conf.WEB_PLAYER_CONTEXT_CONFIGS.WEB_PLAYER_CONTEXT_CONFIG_ID_MWEB_SHORTS.deviceIsAudioOnly, 'L1: shorts context untouched');
  }
  const ytd = w.ytInitialPlayerResponse.messages[0].youThereRenderer.configData.youThereData;
  ok(ytd.playbackPauseDelayMs > 1e9 && ytd.lactThresholdMs > 1e9, 'youThereData neutralised');
  ytd.playbackPauseDelayMs = 1;
  ok(ytd.playbackPauseDelayMs > 1e9, 'youThereData resists being reset');

  // ---- MSE / MMS ----
  const MMS = w.ManagedMediaSource;
  const ms = new MMS();
  const big = 'video/mp4; codecs="avc1.4d401f"; width=1280; height=720; framerate=30';
  const small = 'video/mp4; codecs="avc1.4d400c"; width=256; height=144';
  const vert = 'video/mp4; codecs="avc1.4d400c"; width=144; height=256';
  const v = w.document.querySelector('video');
  if (!isShortsUrl) {
    ok(MMS.isTypeSupported(big) === false, 'L2: 720p reported unsupported');
    ok(MMS.isTypeSupported(small) === true && MMS.isTypeSupported(vert) === true, 'L2: 144p (landscape + vertical) allowed');
    ok(MMS.isTypeSupported('audio/mp4; codecs="mp4a.40.2"') === true, 'L2: audio untouched');
    ok(v.canPlayType(big) === '', 'L2: canPlayType clamped');
    ok(v.canPlayType('application/vnd.apple.mpegurl') === 'maybe', 'forceMSE off: HLS still advertised');
    const vsb = ms.addSourceBuffer('video/mp4; codecs="avc1.4d401f"');
    const asb = ms.addSourceBuffer('audio/mp4; codecs="mp4a.40.2"');
    ok(!!vsb.__ytaoFake && !asb.__ytaoFake, 'L3: video SB stubbed on ManagedMediaSource, audio real');
    ok(vsb.buffered.end(0) === 42, 'L3: stub mirrors audio buffered range');
    const seen = [];
    vsb.addEventListener('updatestart', () => seen.push('updatestart'));
    vsb.addEventListener('updateend', () => seen.push('updateend'));
    vsb.onupdate = () => seen.push('onupdate');
    vsb.appendBuffer(new Uint8Array(2048));
    ok(vsb.updating === true, 'L3: updating=true right after appendBuffer');
    let threw = false; try { vsb.appendBuffer(new Uint8Array(1)); } catch (e) { threw = e.name === 'InvalidStateError'; }
    ok(threw, 'L3: InvalidStateError when appending while updating');
    await tick(1);
    ok(vsb.updating === false && seen.join(',') === 'updatestart,onupdate,updateend', 'L3: events fired async in order: ' + seen.join(','));
    await vsb.removeAsync(0, 10);
    ok(true, 'L3: removeAsync resolves');
    let rmErr = null; try { ms.removeSourceBuffer(vsb); } catch (e) { rmErr = e; }
    ok(!rmErr, 'L3: removeSourceBuffer(stub) is a no-op');
    ok(w.__YTAO__.droppedBytes >= 2048, 'L3: discarded bytes counted');
  } else {
    const vsb = ms.addSourceBuffer('video/mp4; codecs="avc1.4d401f"');
    ok(!vsb.__ytaoFake, 'Shorts: real video SB (not stripped)');
    ok(MMS.isTypeSupported(big) === true, 'Shorts: no clamp');
  }

  // ---- Visibility / background ----
  let pageVisCalls = 0;
  w.document.addEventListener('visibilitychange', () => pageVisCalls++);
  w.document.onvisibilitychange = () => pageVisCalls++;
  realHidden = true;
  w.document.dispatchEvent(new w.Event('visibilitychange', { bubbles: true }));
  ok(w.document.hidden === false && w.document.visibilityState === 'visible', 'page sees visible while backgrounded');
  ok(pageVisCalls === 0, 'page visibilitychange listeners suppressed');
  ok(w.document.hasFocus() === true, 'hasFocus() true');

  v.__pauseCalls = 0;
  v._paused = false;
  v.pause();
  ok(v.__pauseCalls === 0, 'background: page pause() blocked');
  // lock-screen pause through Media Session -> must be honoured
  const msn = w.navigator.mediaSession;
  ok(typeof msn.h.pause === 'function' && typeof msn.h.nexttrack === 'function' && typeof msn.h.seekto === 'function', 'media session handlers installed');
  let pageNext = 0;
  msn.setActionHandler('nexttrack', () => pageNext++);
  msn.h.nexttrack();
  ok(pageNext === 1, 'page nexttrack handler routed through master');
  msn.h.pause();
  ok(v.__pauseCalls === 1, 'lock-screen pause honoured (intent)');
  ok(!msn.h.seekforward, 'tracks mode: seek buttons suppressed');

  // auto-resume: something pauses within 5 s of backgrounding, without intent
  await tick(2600); // let intent window expire
  v._paused = true; v.__playCalls = 0;
  w.__YTAO__.hiddenSince = Date.now();
  v.dispatchEvent(new w.Event('pause'));
  await tick(500);
  ok(v.__playCalls === 1, 'auto-resume after background pause');

  realHidden = false;
  w.document.dispatchEvent(new w.Event('visibilitychange', { bubbles: true }));
  v._paused = false; v.__pauseCalls = 0;
  v.pause();
  ok(v.__pauseCalls === 1, 'foreground: pause() works normally');

  // ---- metadata + live fallback via tick ----
  const mp = w.document.getElementById('movie_player');
  mp.getVideoData = () => ({ video_id: 'abc123', title: 'Test Title', author: 'Chan', isLive: false });
  mp.setPlaybackQualityRange = (a) => { mp.__q = a; };
  await tick(1700);
  if (!isShortsUrl) {
    ok(msn.metadata && msn.metadata.title === 'Test Title' && msn.metadata.artist === 'Chan', 'lock-screen metadata set');
    ok(mp.__q === 'tiny', 'L4: quality range tiny');
    ok(root.getAttribute('data-ytao-strip') === '1', 'strip indicator on');
    ok(/hqdefault/.test(mp.style.getPropertyValue('--ytao-thumb')), 'thumbnail CSS var set');
    mp.getVideoData = () => ({ video_id: 'abc123', title: 'Test Title', author: 'Chan', isLive: true });
    await tick(1700);
    const bl = JSON.parse(w.sessionStorage.getItem('ytao-live-bypass') || '[]');
    ok(bl.includes('abc123'), 'live detected -> bypass stored (+reload requested)');
    ok(MMS.isTypeSupported(big) === true && !new MMS().addSourceBuffer('video/mp4').__ytaoFake, 'bypassed live: no clamp, real video SB');
  }

  // ---- UI ----
  const pill = w.document.getElementById('ytao-pill');
  ok(!!pill, 'floating pill created');
  ok((w.__menus || []).length >= 8, 'menu commands registered: ' + (w.__menus || []).length);

  const errs = logs.filter((l) => /JSDOMERR|Error/.test(l) && !/navigation|Not implemented/.test(l));
  ok(errs.length === 0, 'no unexpected errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(`== ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS CRASH', e); process.exit(2); });
