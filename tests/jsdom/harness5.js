// v1.4 tests: expandable panel + video quality cap
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const SRC = fs.readFileSync(process.argv[2], 'utf8');
const MODE = process.argv[3] || 'panel';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS', m); } else { fail++; console.log('  FAIL', m); } };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function setup(url, settings) {
  const vc = new VirtualConsole(); const logs = [];
  vc.on('jsdomError', (e) => logs.push('JSDOMERR ' + e.message));
  const dom = new JSDOM(`<!doctype html><html><head></head><body><div id="movie_player"><video></video></div><div id="elsewhere">page</div></body></html>`, { url, runScripts: 'dangerously', pretendToBeVisual: true /* document.hidden=false like a page in front */, virtualConsole: vc });
  const w = dom.window;
  w.eval(`window.ManagedMediaSource = class extends EventTarget { addSourceBuffer(t){ const s = new EventTarget(); s.t = t; return s; } static isTypeSupported(){ return true; } };
    HTMLMediaElement.prototype.pause = function(){}; HTMLMediaElement.prototype.play = function(){ return Promise.resolve(); };
    HTMLMediaElement.prototype.canPlayType = function(){ return 'maybe'; };`);
  const store = { settings: settings || {} };
  Object.assign(w, {
    GM_getValue: (k, d) => (k in store ? store[k] : d), GM_setValue: (k, v) => { store[k] = v; }, GM_registerMenuCommand: () => {},
    GM_addStyle: (css) => { const s = w.document.createElement('style'); s.textContent = css; w.document.documentElement.appendChild(s); return s; },
    GM_addElement: (t, a) => { const e = w.document.createElement(t); Object.assign(e, a); w.document.documentElement.appendChild(e); return e; },
    GM_info: { injectInto: 'page', script: { version: 't' } }, GM_xmlhttpRequest: (o) => setTimeout(() => o.onload({ status: 404, responseText: '' }), 1),
  });
  w.unsafeWindow = w;
  w.eval(SRC);
  return { w, store, logs };
}
const pdown = (w, el) => el.dispatchEvent(new w.MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
const pup = (w, el) => el.dispatchEvent(new w.MouseEvent('pointerup', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));

(async () => {
  console.log('\n== ' + MODE);
  if (MODE === 'panel') {
    const { w, store, logs } = setup('https://m.youtube.com/watch?v=pan1');
    await tick(300);
    const d = w.document, pill = d.getElementById('ytao-pill'), panel = d.getElementById('ytao-panel');
    ok(pill && panel && panel.hidden, 'panel exists, starts collapsed');
    pdown(w, pill); pup(w, pill); await tick(20);
    ok(!panel.hidden && pill.getAttribute('aria-expanded') === 'true', 'tap button -> panel expands');
    const rows = [...panel.querySelectorAll('.ytao-p-row')].map((r) => r.querySelector('.ytao-p-label').firstChild.textContent);
    ok(rows.join('|') === 'Mode|Audio quality|Video quality|SponsorBlock|Skip buttons|Autoplay on open|Locked gaps|Lock screen', 'rows: ' + rows.join(', '));
    const pressed = (label) => { const r = [...panel.querySelectorAll('.ytao-p-row')].find((x) => x.querySelector('.ytao-p-label').firstChild.textContent === label); return [...r.querySelectorAll('button')].find((b) => b.getAttribute('aria-pressed') === 'true').textContent; };
    ok(pressed('Mode') === '🎧 Audio' && pressed('Audio quality') === 'Auto' && pressed('SponsorBlock') === 'Most', 'current settings shown as selected');
    ok(/used when Mode is Video/.test(panel.textContent), 'video quality row explains it applies in Video mode');
    // change audio quality -> saved, pending apply button, no reload yet
    const btn = (label, text) => [...[...panel.querySelectorAll('.ytao-p-row')].find((x) => x.querySelector('.ytao-p-label').firstChild.textContent === label).querySelectorAll('button')].find((b) => b.textContent === text);
    btn('Audio quality', 'Saver').click(); await tick(10);
    ok(store.settings.audioQuality === 'saver', 'audio quality saved');
    ok(!!panel.querySelector('.ytao-p-apply') && !logs.some((l) => /navigation/i.test(l)), 'Apply button appears, no reload yet');
    ok(pressed('Audio quality') === 'Saver', 'selection updates immediately');
    btn('SponsorBlock', 'All').click(); await tick(10);
    ok(store.settings.sponsorBlock === 'aggressive' && !logs.some((l) => /navigation/i.test(l)), 'second change batched (still no reload)');
    // tap outside closes, does not reload
    pdown(w, d.getElementById('elsewhere')); await tick(10);
    ok(panel.hidden && pill.getAttribute('aria-expanded') === 'false', 'tap outside -> collapses');
    // reopen, tap pill again closes
    pdown(w, pill); pup(w, pill); await tick(10);
    ok(!panel.hidden, 'reopens');
    pdown(w, pill); pup(w, pill); await tick(10);
    ok(panel.hidden, 'tap button again -> collapses');
    // mode switch applies instantly (reload)
    pdown(w, pill); pup(w, pill); await tick(10);
    btn('Mode', '🎬 Video').click(); await tick(50);
    ok(store.settings.audioOnly === false && logs.some((l) => /navigation/i.test(l)), 'Mode -> Video saves and reloads immediately');
    ok(panel.classList.contains('ytao-busy'), 'panel shows busy state while reloading');
  }

  if (MODE === 'cap') {
    // Video mode with 480p cap
    const { w } = setup('https://m.youtube.com/watch?v=cap1', { audioOnly: false, videoCap: '480' });
    await tick(50);
    const MMS = w.ManagedMediaSource;
    ok(MMS.isTypeSupported('video/mp4; codecs="avc1"; width=1280; height=720') === false, 'cap 480: 720p reported unsupported');
    ok(MMS.isTypeSupported('video/mp4; codecs="avc1"; width=854; height=480') === true, 'cap 480: 480p allowed');
    ok(!new MMS().addSourceBuffer('video/mp4').__ytaoFake, 'Video mode: real video buffer (not stubbed)');
    const pr = w.JSON.parse(JSON.stringify({ videoDetails: { videoId: 'cap1' }, streamingData: { adaptiveFormats: [
      { itag: 137, mimeType: 'video/mp4; codecs="avc1"', width: 1920, height: 1080 },
      { itag: 136, mimeType: 'video/mp4; codecs="avc1"', width: 1280, height: 720 },
      { itag: 135, mimeType: 'video/mp4; codecs="avc1"', width: 854, height: 480 },
      { itag: 134, mimeType: 'video/mp4; codecs="avc1"', width: 640, height: 360 },
      { itag: 140, mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 130000 } ] } }));
    const it = pr.streamingData.adaptiveFormats.map((f) => f.itag).join();
    ok(it === '135,134,140', 'cap 480: formats above 480p removed, lower kept for adaptation -> ' + it);
    // Auto cap = untouched
    const b = setup('https://m.youtube.com/watch?v=cap2', { audioOnly: false });
    await tick(50);
    ok(b.w.ManagedMediaSource.isTypeSupported('video/mp4; codecs="avc1"; width=1920; height=1080') === true, 'cap Auto: 1080p allowed');
    // audio-only mode ignores the cap (144p clamp applies instead)
    const c = setup('https://m.youtube.com/watch?v=cap3', { videoCap: '720' });
    await tick(50);
    ok(c.w.ManagedMediaSource.isTypeSupported('video/mp4; codecs="avc1"; width=640; height=360') === false, 'Audio mode: 144p clamp still wins over cap');
  }
  console.log(`== ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS CRASH', e); process.exit(2); });
