// ==UserScript==
// @name         YouTube Audio-Only + Background Play (Orion iOS)
// @namespace    https://github.com/dawnmaster1337/orion-yt-player
// @version      1.2.1
// @description  Audio-only YouTube for Orion on iPhone/iPad: strips the video stream, background / screen-locked play, lock-screen controls, audio quality picker, ad removal + auto-skip, built-in SponsorBlock, no Shorts anywhere, compact multi-column feeds, live streams fall back to video.
// @author       orion-yt-player
// @match        https://m.youtube.com/*
// @match        https://www.youtube.com/*
// @exclude      https://www.youtube.com/embed/*
// @exclude      https://www.youtube.com/live_chat*
// @noframes
// @run-at       document-start
// @inject-into  auto
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_addElement
// @grant        GM_addStyle
// @grant        GM_info
// @grant        GM_xmlhttpRequest
// @connect      sponsor.ajay.app
// @license      MIT
// ==/UserScript==

/*
 * Approach (credits: CY Fung "YouTube: Audio Only" #484611 for the fake video
 * SourceBuffer + deviceIsAudioOnly ideas, Mozilla/Delphox video-bg-play for the
 * Page Visibility block, CY Fung "Disable YouTube AutoPause" for youThereData).
 *
 * Audio-only, four layers (each is a fallback for the one before):
 *   L1 strict  : tell YouTube's player the device is audio-only (deviceIsAudioOnly
 *                + audio-only experiment flags) so it only requests audio.
 *   L2 clamp   : if video is still requested, claim only <=144p is decodable.
 *   L3 fake SB : video SourceBuffer is replaced by a stub that discards bytes, on
 *                BOTH MediaSource and ManagedMediaSource (iPhone WebKit only has
 *                the latter - the original #484611 only patches MediaSource).
 *                The <video> then has no video track, so WebKit treats it as audio.
 *   L4 quality : player.setPlaybackQualityRange('tiny').
 *
 * Background play:
 *   document.hidden/visibilityState always "visible", visibilitychange blocked,
 *   page-initiated pause() ignored while the app is really backgrounded (unless
 *   you pressed pause on the lock screen / Control Center), one auto-resume if
 *   something still pauses it within 5 s of backgrounding.
 */

(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Settings (Violentmonkey storage)
  // ---------------------------------------------------------------------------
  const DEFAULTS = {
    audioOnly: true,     // master switch
    strict: true,        // L1
    clamp: true,         // L2
    forceMSE: false,     // hide native HLS so the player uses (Managed)MediaSource
    bgPlay: true,        // visibility spoof + pause guard + auto-resume
    noAutoPause: true,   // kill "Video paused. Continue watching?"
    lockButtons: 'tracks', // 'tracks' = next/prev on lock screen, 'seek' = -10/+10 s
    showButton: true,
    audioQuality: 'auto',  // 'auto' | 'high' (best Opus) | 'aac' (AAC 128k) | 'saver' (lowest)
    adPrune: true,         // strip ad data from YouTube's player responses (uBO-style json-prune)
    adSkip: true,          // mute + skip any ad that still plays (incl. server-stitched "SSAP" ads)
    feedClean: true,       // hide promoted cards / ad slots in feeds, search, watch page
    sponsorBlock: 'recommended', // 'off' | 'sponsors' | 'recommended' | 'aggressive'
    noShorts: true,        // remove Shorts everywhere + redirect /shorts/ links to the normal player
    gridCols: 3,           // feed columns in portrait (1 = YouTube default); landscape gets +2
    gridScope: 'all',      // 'feeds' = home/subscriptions/channels, 'all' = + search, history, watch-page suggestions
    declutter: true,       // drop Playables, community-post and "Breaking news" shelves from feeds
  };
  const KEY = 'settings';
  const POS_KEY = 'btnPos';
  const settings = Object.assign({}, DEFAULTS, safeGet(KEY, {}));
  const saveSettings = () => GM_setValue(KEY, settings);

  function safeGet(k, d) {
    try { const v = GM_getValue(k, d); return v == null ? d : v; } catch (e) { return d; }
  }

  const realm = (typeof GM_info !== 'undefined' && GM_info.injectInto) || 'unknown';
  const version = (typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.version) || '?';
  const root = document.documentElement;

  // ---------------------------------------------------------------------------
  // PAGE PAYLOAD - runs in the page's JS realm. Must be self-contained: it is
  // stringified and injected when Violentmonkey falls back to content mode.
  // ---------------------------------------------------------------------------
  function ytaoPayload(w, cfg) {
    'use strict';
    if (w.__YTAO__) return;

    const d = w.document;
    const root = d.documentElement;
    const OP = w.Object;
    const FP = w.Function.prototype;
    const callApply = FP.call.bind(FP.apply); // callApply(fn, thisArg, argsArray)
    const defProp = OP.defineProperty;
    const getDesc = OP.getOwnPropertyDescriptor;
    const getProto = OP.getPrototypeOf;
    const now = () => w.Date.now();

    const state = {
      realm: cfg.realm, fakeSB: 0, realSB: 0, droppedBytes: 0, mseKind: '',
      strictApplied: false, clampHits: 0, blockedPauses: 0, resumes: 0,
      hiddenSince: 0, lastVid: '', src: '', stripVid: '',
      adsPruned: 0, adsSkipped: 0, formatsTuned: 0, shortsRemoved: 0, clutterRemoved: 0,
    };
    // Native decoder check, captured before anything is patched
    const MSEC = w.ManagedMediaSource || w.MediaSource || null;
    const nativeITS = MSEC && typeof MSEC.isTypeSupported === 'function' ? MSEC.isTypeSupported : null;
    const canDecode = (mime) => { try { return nativeITS ? !!callApply(nativeITS, MSEC, [mime]) : true; } catch (e) { return true; } };
    w.__YTAO__ = state;

    // Shorts URL -> normal watch page, before anything else loads
    if (cfg.noShorts) {
      const sm = /^\/shorts\/([\w-]{6,})/.exec(w.location.pathname);
      if (sm) { w.location.replace('/watch?v=' + sm[1]); return; }
    }

    const setAttr = (k, v) => { try { root.setAttribute('data-ytao-' + k, String(v)); } catch (e) { } };
    const log = function () { try { w.console.log.apply(w.console, ['[ytao]'].concat([].slice.call(arguments))); } catch (e) { } };

    setAttr('ok', '1');
    setAttr('realm', cfg.realm);

    // ---------------- helpers ----------------
    const isShorts = () => w.location.pathname.indexOf('/shorts') === 0;
    function currentVid() {
      try {
        const u = new w.URL(w.location.href);
        const parts = u.pathname.split('/');
        if (parts[1] === 'shorts' || parts[1] === 'live') return parts[2] || '';
        return u.searchParams.get('v') || '';
      } catch (e) { return ''; }
    }
    const getPlayer = () => d.getElementById('movie_player') || d.querySelector('.html5-video-player');
    const getVideo = () => d.querySelector('#movie_player video, video.html5-main-video, video');

    const BYPASS_KEY = 'ytao-live-bypass';
    function bypassList() {
      try { return JSON.parse(w.sessionStorage.getItem(BYPASS_KEY) || '[]'); } catch (e) { return []; }
    }
    function isBypassed(vid) { return !!vid && bypassList().indexOf(vid) !== -1; }
    // returns true only if the bypass really persisted (prevents reload loops)
    function addBypass(vid) {
      try {
        const l = bypassList(); if (l.indexOf(vid) === -1) l.push(vid);
        w.sessionStorage.setItem(BYPASS_KEY, JSON.stringify(l.slice(-50)));
      } catch (e) { }
      return isBypassed(vid);
    }

    let initialPR = null;
    function playerVideoData() {
      const p = getPlayer();
      try { if (p && typeof p.getVideoData === 'function') return p.getVideoData() || null; } catch (e) { }
      return null;
    }
    function playerResponse() {
      const p = getPlayer();
      try { if (p && typeof p.getPlayerResponse === 'function') return p.getPlayerResponse() || null; } catch (e) { }
      return null;
    }
    // Live = YouTube says so for the video currently in the URL (avoids stale data during SPA nav)
    function isLiveNow() {
      const vid = currentVid();
      if (!vid) return false;
      const vd = playerVideoData();
      if (vd && vd.video_id === vid && vd.isLive) return true;
      const prs = [playerResponse(), initialPR];
      for (const pr of prs) {
        const det = pr && pr.videoDetails;
        if (det && det.videoId === vid && det.isLive) return true;
      }
      return false;
    }

    const startVid = currentVid();
    const startBypassed = isBypassed(startVid) || w.location.pathname.indexOf('/live/') === 0;
    if (startBypassed) setAttr('bypass', '1');

    // Strip video right now?
    function shouldStrip() {
      if (!cfg.audioOnly || isShorts()) return false;
      const vid = currentVid();
      if (isBypassed(vid)) return false;
      if (w.location.pathname.indexOf('/live/') === 0 && vid === startVid && startBypassed) return false;
      if (isLiveNow()) return false;
      return true;
    }

    // ---------------- L1: strict player config ----------------
    const AUDIO_FLAGS = {
      html5_onesie_audio_only_playback: 'true',
      allow_vb_audio_formats: 'true',
      allow_vb_audio_formats_with_mta: 'true',
    };
    function fixConfig(conf) {
      if (!conf || typeof conf !== 'object') return;
      try {
        if (conf.PLAYER_CONFIG && typeof conf.PLAYER_CONFIG === 'object') conf.PLAYER_CONFIG.deviceIsAudioOnly = true;
        const ctx = conf.WEB_PLAYER_CONTEXT_CONFIGS;
        if (ctx && typeof ctx === 'object') {
          for (const k in ctx) {
            const c = ctx[k];
            if (!c || typeof c !== 'object' || /SHORTS|REEL/i.test(k)) continue;
            c.deviceIsAudioOnly = true;
            if (typeof c.serializedExperimentFlags === 'string') {
              const usp = new w.URLSearchParams(c.serializedExperimentFlags);
              for (const f in AUDIO_FLAGS) usp.set(f, AUDIO_FLAGS[f]);
              c.serializedExperimentFlags = usp.toString();
            }
          }
        }
        const ef = conf.EXPERIMENT_FLAGS;
        if (ef && typeof ef === 'object') { ef.kevlar_watch_cinematics = false; ef.mweb_cinematic_watch = false; }
        state.strictApplied = true;
        setAttr('strict', '1');
      } catch (e) { log('fixConfig error', e); }
    }
    function configOf(ytcfg) {
      try {
        if (ytcfg && typeof ytcfg.d === 'function') return ytcfg.d();
        if (w.yt && w.yt.config_) return w.yt.config_;
        return ytcfg && ytcfg.data_;
      } catch (e) { return null; }
    }
    function hookYtcfgObject(obj) {
      if (!obj || typeof obj !== 'object' || obj.__ytaoHooked) return;
      try { defProp(obj, '__ytaoHooked', { value: true }); } catch (e) { }
      const wrap = (f) => {
        if (typeof f !== 'function' || f.__ytao) return f;
        const g = function () {
          const r = callApply(f, this, arguments);
          fixConfig(configOf(obj));
          return r;
        };
        g.__ytao = true;
        return g;
      };
      let cur = wrap(obj.set);
      try {
        defProp(obj, 'set', { configurable: true, enumerable: true, get() { return cur; }, set(v) { cur = wrap(v); } });
      } catch (e) { obj.set = cur; }
      fixConfig(configOf(obj));
    }
    if (cfg.audioOnly && cfg.strict && !startBypassed && !isShorts()) {
      if (w.ytcfg) hookYtcfgObject(w.ytcfg);
      else {
        let _ytcfg;
        try {
          defProp(w, 'ytcfg', {
            configurable: true, enumerable: true,
            get() { return _ytcfg; },
            set(v) { _ytcfg = v; hookYtcfgObject(v); },
          });
        } catch (e) { log('ytcfg hook failed', e); }
      }
      d.addEventListener('DOMContentLoaded', () => fixConfig(configOf(w.ytcfg)), { once: true });
    }

    // ---------------- anti "Continue watching?" (youThereData) ----------------
    const BIG = 2147483647;
    const hookedYouThere = new w.WeakSet();
    function hookYouThere(pr) {
      if (!cfg.noAutoPause || !pr || !pr.messages) return;
      try {
        for (const m of pr.messages) {
          const ytd = m && m.youThereRenderer && m.youThereRenderer.configData && m.youThereRenderer.configData.youThereData;
          if (!ytd || hookedYouThere.has(ytd)) continue;
          hookedYouThere.add(ytd);
          const keys = { playbackPauseDelayMs: BIG, promptDelaySec: Math.floor(BIG / 1000), lactThresholdMs: BIG };
          for (const k in keys) {
            if (!(k in ytd)) continue;
            const asString = typeof ytd[k] === 'string';
            const val = asString ? String(keys[k]) : keys[k];
            try { defProp(ytd, k, { configurable: true, enumerable: true, get() { return val; }, set() { } }); } catch (e) { }
          }
          log('youThereData neutralised');
        }
      } catch (e) { }
    }

    // ---------------- Player-response pruning (ads + format selection) ----------------
    // Keys mirror uBlock Origin's YouTube json-prune rules (uAssets filters-2026 / quick-fixes).
    const AD_KEYS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams'];
    const shouldStripFor = (vid) => cfg.audioOnly && !isShorts() && !isBypassed(vid);
    const shortSide = (f) => Math.min(f.width || 99999, f.height || 99999);

    function pickItag(list, mode) {
      if (!list.length) return null;
      const byRate = list.slice().sort((a, b) => (a.bitrate || a.averageBitrate || 0) - (b.bitrate || b.averageBitrate || 0));
      if (mode === 'saver') return byRate[0].itag;
      if (mode === 'aac') {
        const aac = list.filter((f) => /^audio\/mp4/.test(f.mimeType || ''));
        if (!aac.length) return null;
        return aac.some((f) => f.itag === 140) ? 140 : aac.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0].itag;
      }
      if (mode === 'high') return byRate[byRate.length - 1].itag;
      return null;
    }

    function tuneFormats(pr) {
      const sd = pr.streamingData, det = pr.videoDetails || {};
      if (!sd || !Array.isArray(sd.adaptiveFormats) || det.isLive) return;
      const af = sd.adaptiveFormats;
      const audio = af.filter((f) => /^audio\//.test(f.mimeType || ''));
      const video = af.filter((f) => /^video\//.test(f.mimeType || ''));
      let keepA = audio, keepV = video;
      if (cfg.audioQuality && cfg.audioQuality !== 'auto' && audio.length) {
        const ok = audio.filter((f) => canDecode(f.mimeType));
        const itag = pickItag(ok, cfg.audioQuality);
        if (itag != null) keepA = audio.filter((f) => f.itag === itag); // keeps every language/track of that itag
      }
      if (cfg.clamp && shouldStripFor(det.videoId) && video.length) {
        const ok = video.filter((f) => canDecode(f.mimeType));
        if (ok.length) {
          const minS = Math.min.apply(null, ok.map(shortSide));
          keepV = ok.filter((f) => shortSide(f) === minS);
        }
      }
      if (keepA !== audio || keepV !== video) {
        sd.adaptiveFormats = af.filter((f) => keepA.indexOf(f) !== -1 || keepV.indexOf(f) !== -1 || (!/^audio\//.test(f.mimeType || '') && !/^video\//.test(f.mimeType || '')));
        state.formatsTuned++;
        setAttr('tuned', state.formatsTuned);
      }
    }

    function prunePR(pr) {
      if (!pr || typeof pr !== 'object') return;
      if (cfg.adPrune) {
        let n = 0;
        for (const k of AD_KEYS) if (k in pr) { try { delete pr[k]; n++; } catch (e) { } }
        if (n) { state.adsPruned++; setAttr('pruned', state.adsPruned); }
      }
      try { tuneFormats(pr); } catch (e) { log('tuneFormats error', e); }
    }

    // ---- Feed pruning: Shorts + clutter removed from YouTube's data before it renders ----
    const SHORTS_ONLY = { reelShelfRenderer: 1, shortsLockupViewModel: 1, shortsLockupViewModelV2: 1, reelItemRenderer: 1 };
    const VIDEO_WRAPPERS = { richItemRenderer: 1, videoRenderer: 1, videoWithContextRenderer: 1, compactVideoRenderer: 1, gridVideoRenderer: 1, lockupViewModel: 1, playlistVideoRenderer: 1 };
    const SECTION_WRAPPERS = { richSectionRenderer: 1, gridShelfViewModel: 1, shelfRenderer: 1, horizontalCardListRenderer: 1 };
    const RE_SHORT_ITEM = /"reelWatchEndpoint"|"url":"\/shorts\//;
    const RE_SHORT_SECTION = /"reelShelfRenderer"|"shortsLockupViewModel|"reelItemRenderer"|"isShorts":true|"reelWatchEndpoint"/;
    const RE_CLUTTER = /"backstagePostThreadRenderer"|"postRenderer"|"miniGameCardViewModel"|"miniGameCardRenderer"|"FEmini_app_destination"|"(text|simpleText|content)":"(Breaking news|Playables|YouTube Playables|Latest YouTube posts)"/;
    const FEED_KEYS = ['contents', 'onResponseReceivedActions', 'onResponseReceivedCommands', 'onResponseReceivedEndpoints', 'continuationContents', 'pivotBar', 'header'];
    const strOf = (o) => { try { return JSON.stringify(o) || ''; } catch (e) { return ''; } };

    function dropItem(el) {
      if (!el || typeof el !== 'object' || Array.isArray(el)) return '';
      const keys = Object.keys(el);
      if (!keys.length || keys.length > 3) return '';
      const k = keys[0];
      if (cfg.noShorts) {
        if (SHORTS_ONLY[k]) return 'shorts';
        if (VIDEO_WRAPPERS[k] && RE_SHORT_ITEM.test(strOf(el))) return 'shorts';
        if (SECTION_WRAPPERS[k] && RE_SHORT_SECTION.test(strOf(el))) return 'shorts';
        if (k === 'pivotBarItemRenderer' && /"FEshorts"/.test(strOf(el))) return 'shorts';
        if ((k === 'chipCloudChipRenderer' || k === 'chipViewModel') && /"(text|simpleText|content)":"Shorts"/.test(strOf(el))) return 'shorts';
        if (k === 'tabRenderer' || k === 'expandableTabRenderer') {
          const t = el[k] || {};
          const url = t.endpoint && t.endpoint.commandMetadata && t.endpoint.commandMetadata.webCommandMetadata && t.endpoint.commandMetadata.webCommandMetadata.url;
          if (t.title === 'Shorts' || (typeof url === 'string' && /\/shorts$/.test(url))) return 'shorts';
        }
      }
      if (cfg.declutter && SECTION_WRAPPERS[k] && RE_CLUTTER.test(strOf(el))) return 'clutter';
      return '';
    }
    function walkFeed(node, depth, ctx) {
      if (!node || typeof node !== 'object' || depth > 60 || ++ctx.n > 300000) return;
      if (Array.isArray(node)) {
        let j = 0;
        for (let i = 0; i < node.length; i++) {
          const el = node[i];
          const why = dropItem(el);
          if (why) { ctx[why]++; continue; }
          node[j++] = el;
          walkFeed(el, depth + 1, ctx);
        }
        node.length = j;
        return;
      }
      for (const k in node) {
        if (k === 'streamingData' || k === 'playerConfig') continue;
        const v = node[k];
        if (v && typeof v === 'object') walkFeed(v, depth + 1, ctx);
      }
    }
    function pruneFeed(o) {
      if (!(cfg.noShorts || cfg.declutter) || !o || typeof o !== 'object') return;
      let feedish = false;
      for (const k of FEED_KEYS) if (k in o) { feedish = true; break; }
      if (!feedish) return;
      const ctx = { n: 0, shorts: 0, clutter: 0 };
      walkFeed(o, 0, ctx);
      if (ctx.shorts) { state.shortsRemoved += ctx.shorts; setAttr('shortsdata', state.shortsRemoved); }
      if (ctx.clutter) { state.clutterRemoved += ctx.clutter; setAttr('clutter', state.clutterRemoved); }
    }
    if (cfg.noShorts || cfg.declutter) {
      let initialData;
      if (w.ytInitialData && typeof w.ytInitialData === 'object') { try { pruneFeed(w.ytInitialData); } catch (e) { } }
      else {
        try {
          defProp(w, 'ytInitialData', {
            configurable: true, enumerable: true,
            get() { return initialData; },
            set(v) { if (v && typeof v === 'object') { try { pruneFeed(v); } catch (e) { } } initialData = v; },
          });
        } catch (e) { }
      }
    }

    function pruneAny(o, depth) {
      if (!o || typeof o !== 'object') return o;
      if (!Array.isArray(o)) {
        try { pruneFeed(o); if (o.response && typeof o.response === 'object') pruneFeed(o.response); } catch (e) { }
      }
      if (Array.isArray(o)) {
        if (!depth) for (let i = 0; i < o.length && i < 8; i++) pruneAny(o[i], 1); // [].playerResponse (mweb pbj)
        return o;
      }
      if (o.streamingData || (o.playabilityStatus && o.videoDetails)) prunePR(o);
      if (o.playerResponse && typeof o.playerResponse === 'object') prunePR(o.playerResponse);
      const we = o.endpoint && o.endpoint.watchEndpoint;
      if (we && we.unserializedPrefetchData && we.unserializedPrefetchData.playerResponse) prunePR(we.unserializedPrefetchData.playerResponse);
      if (cfg.adPrune) {
        const holder = o.reelWatchSequenceResponse || o;
        if (Array.isArray(holder.entries) && holder.entries.length) {
          const before = holder.entries.length;
          holder.entries = holder.entries.filter((e) => !(e && e.command && e.command.reelWatchEndpoint && e.command.reelWatchEndpoint.adClientParams && e.command.reelWatchEndpoint.adClientParams.isAd));
          if (holder.entries.length !== before) { state.adsPruned++; setAttr('pruned', state.adsPruned); }
        }
      }
      return o;
    }

    if (cfg.adPrune || cfg.audioQuality !== 'auto' || (cfg.audioOnly && cfg.clamp) || cfg.noShorts || cfg.declutter) {
      // JSON.parse (XHR responseText, inline data)
      const JP = w.JSON;
      const origParse = JP.parse;
      const parse = function (text, reviver) {
        const r = callApply(origParse, this, arguments);
        try { if (r && typeof r === 'object') pruneAny(r, 0); } catch (e) { }
        return r;
      };
      try { defProp(JP, 'parse', { configurable: true, writable: true, enumerable: false, value: parse }); } catch (e) { }
      // fetch().json() (does not go through JSON.parse)
      const RP = w.Response && w.Response.prototype;
      const dj = RP && getDesc(RP, 'json');
      if (dj && typeof dj.value === 'function') {
        const origJson = dj.value;
        const json = function () {
          return callApply(origJson, this, arguments).then((r) => { try { pruneAny(r, 0); } catch (e) { } return r; });
        };
        try { defProp(RP, 'json', { configurable: true, writable: true, enumerable: dj.enumerable, value: json }); } catch (e) { }
      }
      // XHR with responseType 'json'
      const XP = w.XMLHttpRequest && w.XMLHttpRequest.prototype;
      const dr = XP && getDesc(XP, 'response');
      const dOpen = XP && getDesc(XP, 'open');
      if (dr && dr.get && dOpen && typeof dOpen.value === 'function') {
        const origOpen = dOpen.value, respGet = dr.get;
        const open = function (method, url) {
          try {
            if (/youtubei\/v1\/(player|next|reel|browse|search|guide)|\/player\?|get_watch|resolve_url/.test(String(url))) {
              defProp(this, 'response', {
                configurable: true,
                get() { const v = callApply(respGet, this, []); if (v && typeof v === 'object') { try { pruneAny(v, 0); } catch (e) { } } return v; },
              });
            }
          } catch (e) { }
          return callApply(origOpen, this, arguments);
        };
        try { defProp(XP, 'open', { configurable: true, writable: true, enumerable: dOpen.enumerable, value: open }); } catch (e) { }
      }
    }

    // ---------------- initial player response (early live detection) ----------------
    function onPlayerResponse(pr) {
      try { pruneAny(pr, 0); } catch (e) { }
      hookYouThere(pr);
      try {
        const det = pr && pr.videoDetails;
        if (cfg.audioOnly && det && det.isLive && det.videoId === currentVid() && !isBypassed(det.videoId)) {
          if (addBypass(det.videoId)) {
            log('live stream detected early -> reload without audio-only');
            w.location.reload();
          }
        }
      } catch (e) { }
    }
    if (w.ytInitialPlayerResponse) { initialPR = w.ytInitialPlayerResponse; onPlayerResponse(initialPR); }
    else {
      try {
        defProp(w, 'ytInitialPlayerResponse', {
          configurable: true, enumerable: true,
          get() { return initialPR; },
          set(v) { initialPR = v; onPlayerResponse(v); },
        });
      } catch (e) { }
    }

    // ---------------- L2 + L3: (Managed)MediaSource patching ----------------
    const audioSBOf = new w.WeakMap();
    const fakes = new w.WeakSet();

    function tooBig(type) {
      const wm = /width=(\d+)/.exec(type), hm = /height=(\d+)/.exec(type);
      if (!wm && !hm) return false;
      const ww = wm ? +wm[1] : 0, hh = hm ? +hm[1] : 0;
      const short = ww && hh ? Math.min(ww, hh) : (hh || ww);
      return short > 144;
    }
    function makeTypeChecker(orig, isCanPlay) {
      const g = function (type) {
        try {
          if (typeof type === 'string' && cfg.audioOnly && shouldStrip()) {
            if (cfg.forceMSE && /mpegurl/i.test(type)) return isCanPlay ? '' : false;
            if (cfg.clamp && type.indexOf('video/') !== -1 && tooBig(type)) {
              state.clampHits++;
              return isCanPlay ? '' : false;
            }
          }
        } catch (e) { }
        return callApply(orig, this, arguments);
      };
      g.__ytao = true;
      return g;
    }

    const EMPTY_RANGES = {
      length: 0,
      start() { throw new w.DOMException('Index out of range', 'IndexSizeError'); },
      end() { throw new w.DOMException('Index out of range', 'IndexSizeError'); },
    };
    const SB_EVENTS = ['updatestart', 'update', 'updateend', 'error', 'abort', 'bufferedchange'];

    function makeFakeSB(ms, mime) {
      const sb = new w.EventTarget();
      let updating = false, mode = 'segments', tso = 0, aws = 0, awe = Infinity;
      const on = {};
      const fire = (type) => {
        const ev = new w.Event(type);
        try { sb.dispatchEvent(ev); } catch (e) { }
        const h = on[type];
        if (typeof h === 'function') { try { callApply(h, sb, [ev]); } catch (e) { log('fake SB handler error', e); } }
      };
      const cycle = () => {
        updating = true;
        fire('updatestart');
        w.Promise.resolve().then(() => {
          updating = false;
          fire('update');
          fire('updateend');
        });
      };
      const busy = () => { if (updating) throw new w.DOMException('SourceBuffer is updating', 'InvalidStateError'); };
      const real = () => audioSBOf.get(ms);
      const props = {
        updating: { get: () => updating },
        buffered: { get: () => { const a = real(); try { return a ? a.buffered : EMPTY_RANGES; } catch (e) { return EMPTY_RANGES; } } },
        mode: { get: () => mode, set: (v) => { mode = v; } },
        timestampOffset: { get: () => tso, set: (v) => { tso = +v || 0; } },
        appendWindowStart: { get: () => aws, set: (v) => { aws = +v || 0; } },
        appendWindowEnd: { get: () => awe, set: (v) => { awe = +v; } },
        audioTracks: { get: () => [] },
        videoTracks: { get: () => [] },
        textTracks: { get: () => [] },
        writeHead: { get: () => { const a = real(); return (a && a.writeHead) || 0; } },
        appendBuffer: {
          value(data) {
            busy();
            const n = (data && (data.byteLength || (data.buffer && data.buffer.byteLength))) || 0;
            state.droppedBytes += n;
            cycle();
          },
        },
        appendBufferAsync: { value(data) { return new w.Promise((res, rej) => { try { sb.addEventListener('updateend', () => res(), { once: true }); sb.appendBuffer(data); } catch (e) { rej(e); } }); } },
        remove: { value() { busy(); cycle(); } },
        removeAsync: { value(a, b) { return new w.Promise((res, rej) => { try { sb.addEventListener('updateend', () => res(), { once: true }); sb.remove(a, b); } catch (e) { rej(e); } }); } },
        abort: { value() { updating = false; } },
        changeType: { value() { } },
        __ytaoFake: { value: mime },
      };
      for (const ev of SB_EVENTS) {
        props['on' + ev] = { get: () => on[ev] || null, set: (f) => { on[ev] = typeof f === 'function' ? f : null; } };
      }
      for (const k in props) {
        const p = props[k];
        p.configurable = true;
        p.enumerable = true;
        defProp(sb, k, p);
      }
      fakes.add(sb);
      return sb;
    }

    function patchMSE() {
      const ctors = [w.ManagedMediaSource, w.MediaSource, w.WebKitMediaSource].filter(Boolean);
      const seenC = new w.Set(), seenP = new w.Set();
      for (const C of ctors) {
        // static isTypeSupported (walk constructor chain: MMS -> MediaSource)
        for (let c = C; c && c !== FP; c = getProto(c)) {
          if (seenC.has(c)) break;
          seenC.add(c);
          const ds = getDesc(c, 'isTypeSupported');
          if (ds && typeof ds.value === 'function' && !ds.value.__ytao) {
            try { defProp(c, 'isTypeSupported', { configurable: true, writable: true, enumerable: ds.enumerable, value: makeTypeChecker(ds.value, false) }); } catch (e) { }
          }
        }
        // prototype addSourceBuffer / removeSourceBuffer
        for (let p = C.prototype; p && p !== OP.prototype; p = getProto(p)) {
          if (seenP.has(p)) break;
          seenP.add(p);
          const da = getDesc(p, 'addSourceBuffer');
          if (da && typeof da.value === 'function' && !da.value.__ytao) {
            const orig = da.value;
            const g = function (type) {
              if (typeof type === 'string' && type.indexOf('video/') !== -1) {
                let strip = false;
                try { strip = shouldStrip(); } catch (e) { }
                if (strip) {
                  try {
                    const f = makeFakeSB(this, type);
                    state.fakeSB++;
                    state.stripVid = currentVid();
                    state.mseKind = (this.constructor && this.constructor.name) || 'MediaSource';
                    setAttr('fake', state.fakeSB);
                    setAttr('mse', state.mseKind);
                    setAttr('strip', '1');
                    log('video SourceBuffer replaced by stub:', type, 'on', state.mseKind);
                    return f;
                  } catch (e) { log('fake SB failed, using real one', e); }
                }
              }
              const sb = callApply(orig, this, arguments);
              if (typeof type === 'string' && type.indexOf('audio/') !== -1) { try { audioSBOf.set(this, sb); } catch (e) { } }
              state.realSB++;
              state.mseKind = (this.constructor && this.constructor.name) || 'MediaSource';
              setAttr('mse', state.mseKind);
              return sb;
            };
            g.__ytao = true;
            try { defProp(p, 'addSourceBuffer', { configurable: true, writable: true, enumerable: da.enumerable, value: g }); } catch (e) { }
          }
          const dr = getDesc(p, 'removeSourceBuffer');
          if (dr && typeof dr.value === 'function' && !dr.value.__ytao) {
            const orig = dr.value;
            const g = function (sb) { if (fakes.has(sb)) return; return callApply(orig, this, arguments); };
            g.__ytao = true;
            try { defProp(p, 'removeSourceBuffer', { configurable: true, writable: true, enumerable: dr.enumerable, value: g }); } catch (e) { }
          }
        }
      }
      // canPlayType (used for codec + native-HLS probing)
      const MP = w.HTMLMediaElement && w.HTMLMediaElement.prototype;
      const dc = MP && getDesc(MP, 'canPlayType');
      if (dc && typeof dc.value === 'function' && !dc.value.__ytao) {
        try { defProp(MP, 'canPlayType', { configurable: true, writable: true, enumerable: dc.enumerable, value: makeTypeChecker(dc.value, true) }); } catch (e) { }
      }
      setAttr('msepresent', ctors.length ? ctors.map((c) => c.name).join('+') : 'none');
    }
    if (cfg.audioOnly) patchMSE();

    // ---------------- Background play ----------------
    let intentUntil = 0;
    const markIntent = (ms) => { intentUntil = now() + (ms || 2000); };
    let realHidden = () => false;

    if (cfg.bgPlay) {
      const DP = w.Document.prototype;
      const hidDesc = getDesc(DP, 'hidden');
      const hidGet = hidDesc && hidDesc.get;
      realHidden = () => { try { return hidGet ? !!callApply(hidGet, d, []) : false; } catch (e) { return false; } };

      const fixed = { hidden: false, visibilityState: 'visible', webkitHidden: false, webkitVisibilityState: 'visible' };
      for (const target of [DP, d]) {
        for (const k in fixed) {
          const v = fixed[k];
          try { defProp(target, k, { configurable: true, enumerable: true, get() { return v; } }); } catch (e) { }
        }
      }
      try { DP.hasFocus = function () { return true; }; } catch (e) { }

      const onVis = (e) => {
        const h = realHidden();
        if (h) { if (!state.hiddenSince) state.hiddenSince = now(); }
        else state.hiddenSince = 0;
        setAttr('hidden', h ? '1' : '0');
        e.stopImmediatePropagation();
      };
      for (const t of ['visibilitychange', 'webkitvisibilitychange']) {
        w.addEventListener(t, onVis, true);
        d.addEventListener(t, onVis, true);
      }
      w.addEventListener('blur', (e) => { if (e.target === w || e.target === d) e.stopImmediatePropagation(); }, true);
      w.addEventListener('freeze', (e) => e.stopImmediatePropagation(), true);
      // mweb autoplay-pause event (from #484611)
      w.addEventListener('player-autonav-pause', (e) => e.stopImmediatePropagation(), true);

      // Real user gestures = intent (synthetic keep-alive events are untrusted)
      for (const t of ['pointerdown', 'touchstart', 'keydown', 'click']) {
        d.addEventListener(t, (e) => { if (e.isTrusted) markIntent(2000); }, true);
      }

      // Pause guard
      const MP = w.HTMLMediaElement.prototype;
      const pd = getDesc(MP, 'pause');
      if (pd && typeof pd.value === 'function') {
        const origPause = pd.value;
        const g = function () {
          try {
            if (realHidden() && now() > intentUntil && !this.ended && this.isConnected) {
              state.blockedPauses++;
              setAttr('blocked', state.blockedPauses);
              log('blocked background pause()');
              return;
            }
          } catch (e) { }
          return callApply(origPause, this, arguments);
        };
        try { defProp(MP, 'pause', { configurable: true, writable: true, enumerable: pd.enumerable, value: g }); } catch (e) { }
      }

      // Auto-resume once if something (WebKit/YouTube) paused it right after backgrounding
      d.addEventListener('pause', (e) => {
        const v = e.target;
        if (!v || typeof v.play !== 'function' || v.ended) return;
        if (!realHidden() || now() < intentUntil) return;
        if (state.hiddenSince && now() - state.hiddenSince < 5000) {
          w.setTimeout(() => {
            if (v.paused && !v.ended && realHidden() && now() >= intentUntil) {
              state.resumes++;
              setAttr('resumes', state.resumes);
              log('auto-resume after background pause');
              try { const p = v.play(); if (p && p.catch) p.catch(() => { }); } catch (err) { }
            }
          }, 400);
        }
      }, true);

      // Lock screen / Control Center (Media Session)
      const ms = w.navigator.mediaSession;
      const MSP = w.MediaSession && w.MediaSession.prototype;
      const origSAH = MSP && MSP.setActionHandler;
      if (ms && typeof origSAH === 'function') {
        const pageHandlers = new w.Map();
        const seekBy = (sec) => {
          const p = getPlayer(), v = getVideo();
          try {
            if (p && p.seekTo && p.getCurrentTime) return p.seekTo(Math.max(0, p.getCurrentTime() + sec), true);
          } catch (e) { }
          if (v) v.currentTime = Math.max(0, v.currentTime + sec);
        };
        const clickBtn = (sel) => { const b = d.querySelector(sel); if (b) { b.click(); return true; } return false; };
        const defaults = {
          play() { const p = getPlayer(); if (p && p.playVideo) p.playVideo(); else { const v = getVideo(); if (v) v.play(); } },
          pause() { const p = getPlayer(); if (p && p.pauseVideo) p.pauseVideo(); else { const v = getVideo(); if (v) v.pause(); } },
          stop() { defaults.pause(); },
          nexttrack() {
            const p = getPlayer();
            if (p && p.nextVideo) return p.nextVideo();
            clickBtn('.ytp-next-button, button[aria-label^="Next"]');
          },
          previoustrack() {
            const p = getPlayer(), v = getVideo();
            const t = (p && p.getCurrentTime) ? p.getCurrentTime() : (v ? v.currentTime : 0);
            if (t > 3) return seekBy(-t);
            if (p && p.previousVideo) return p.previousVideo();
            if (!clickBtn('.ytp-prev-button, button[aria-label^="Previous"]')) seekBy(-t);
          },
          seekbackward(det) { seekBy(-((det && det.seekOffset) || 10)); },
          seekforward(det) { seekBy((det && det.seekOffset) || 10); },
          seekto(det) {
            if (!det || typeof det.seekTime !== 'number') return;
            const p = getPlayer();
            if (p && p.seekTo) p.seekTo(det.seekTime, true);
            else { const v = getVideo(); if (v) v.currentTime = det.seekTime; }
          },
        };
        const trackActs = ['previoustrack', 'nexttrack'];
        const seekActs = ['seekbackward', 'seekforward'];
        const ours = ['play', 'pause', 'stop', 'seekto'].concat(cfg.lockButtons === 'seek' ? seekActs : trackActs);
        const suppressed = cfg.lockButtons === 'seek' ? trackActs : seekActs;
        const master = (action) => function (details) {
          markIntent(2500);
          const h = pageHandlers.get(action);
          try { return h ? callApply(h, this, [details]) : defaults[action](details); } catch (e) { log('media action error', action, e); }
        };
        MSP.setActionHandler = function (action, handler) {
          if (ours.indexOf(action) !== -1) { pageHandlers.set(action, handler || null); return; }
          if (suppressed.indexOf(action) !== -1) return; // keep lock-screen buttons the way you chose
          return callApply(origSAH, this, arguments);
        };
        for (const a of ours) { try { callApply(origSAH, ms, [a, master(a)]); } catch (e) { } }
        for (const a of suppressed) { try { callApply(origSAH, ms, [a, null]); } catch (e) { } }

        let lastPos = 0;
        d.addEventListener('timeupdate', (e) => {
          const v = e.target;
          if (!v || now() - lastPos < 1000) return;
          lastPos = now();
          try {
            if (isFinite(v.duration) && v.duration > 0 && ms.setPositionState) {
              ms.setPositionState({ duration: v.duration, playbackRate: v.playbackRate || 1, position: Math.min(Math.max(0, v.currentTime), v.duration) });
            }
          } catch (err) { }
        }, true);
        d.addEventListener('play', () => { try { ms.playbackState = 'playing'; } catch (e) { } }, true);
        d.addEventListener('pause', () => { try { ms.playbackState = 'paused'; } catch (e) { } }, true);
      }
    }

    function updateMetadata(vid) {
      const ms = w.navigator.mediaSession;
      if (!ms || !w.MediaMetadata || !vid || isShorts()) return;
      let title = '', author = '';
      const vd = playerVideoData();
      if (vd && vd.video_id === vid) { title = vd.title || ''; author = vd.author || ''; }
      if (!title) title = (d.title || '').replace(/ - YouTube$/, '');
      if (!title) return;
      const cur = ms.metadata;
      if (cur && cur.title === title && cur.artwork && cur.artwork.length) return;
      try {
        ms.metadata = new w.MediaMetadata({
          title, artist: author, album: 'YouTube',
          artwork: [
            { src: 'https://i.ytimg.com/vi/' + vid + '/hqdefault.jpg', sizes: '480x360', type: 'image/jpeg' },
            { src: 'https://i.ytimg.com/vi/' + vid + '/maxresdefault.jpg', sizes: '1280x720', type: 'image/jpeg' },
          ],
        });
      } catch (e) { }
    }

    // ---------------- Keep-alive (inactivity pause) ----------------
    function keepAlive() {
      if (!cfg.noAutoPause) return;
      try { if (typeof w._lact === 'number') w._lact = now(); } catch (e) { }
      try {
        for (const t of ['keydown', 'keyup']) {
          d.dispatchEvent(new w.KeyboardEvent(t, { bubbles: true, cancelable: true, keyCode: 18, which: 18, key: 'Alt' }));
        }
      } catch (e) { }
    }
    w.setInterval(keepAlive, 55000 + Math.floor(Math.random() * 10000));

    function dismissStillWatching() {
      if (!cfg.noAutoPause) return;
      const cands = d.querySelectorAll('yt-confirm-dialog-renderer, tp-yt-paper-dialog, [role="dialog"], [role="alertdialog"], dialog');
      for (const dlg of cands) {
        if (!dlg.getClientRects().length) continue; // not rendered (offsetParent is null for fixed dialogs)
        const txt = dlg.textContent || '';
        if (!/continue watching|still watching|video paused/i.test(txt)) continue;
        const btns = dlg.querySelectorAll('button, [role="button"], yt-button-renderer, tp-yt-paper-button');
        let target = null;
        for (const b of btns) { if (/^\s*(yes|continue|ok)\b/i.test(b.textContent || b.getAttribute('aria-label') || '')) { target = b; break; } }
        target = target || d.querySelector('yt-confirm-dialog-renderer #confirm-button button, #confirm-button');
        if (target) {
          target.click();
          log('dismissed "Continue watching?"');
          const v = getVideo();
          if (v && v.paused) { try { const p = v.play(); if (p && p.catch) p.catch(() => { }); } catch (e) { } }
        }
      }
    }

    // ---------------- Ad auto-skip (anything that survives pruning) ----------------
    const SKIP_SEL = '.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button-slot button, button[id^="skip-button"], .ytp-ad-overlay-close-button';
    let inAd = false, adMutedByUs = false, mutedBefore = false;
    function adTick() {
      if (!cfg.adSkip) return;
      const p = getPlayer();
      if (!p) return;
      const v = getVideo();
      let ssap = false;
      try {
        const s = typeof p.getStatsForNerds === 'function' ? p.getStatsForNerds() : null;
        ssap = !!(s && typeof s.debug_info === 'string' && s.debug_info.indexOf('SSAP, AD') === 0);
      } catch (e) { }
      const showing = ssap || (p.classList && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting')));
      if (showing) {
        if (!inAd) { inAd = true; state.adsSkipped++; setAttr('skipped', state.adsSkipped); setAttr('ad', '1'); log(ssap ? 'server-stitched ad -> skipping' : 'ad playing -> skipping'); }
        if (v && !adMutedByUs) { mutedBefore = v.muted; v.muted = true; adMutedByUs = true; }
        const btn = d.querySelector(SKIP_SEL);
        if (btn) { try { btn.click(); } catch (e) { } }
        if (ssap) {
          // uBO's approach for SSAP ads: seek the player to the end of the stitched ad
          try { const ps = p.getProgressState && p.getProgressState(); if (ps && ps.duration > 0 && p.seekTo) p.seekTo(ps.duration); } catch (e) { }
        } else if (v && isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.3) {
          try { v.currentTime = v.duration; } catch (e) { }
        }
      } else if (inAd) {
        inAd = false;
        setAttr('ad', '0');
        if (v && adMutedByUs) v.muted = mutedBefore;
        adMutedByUs = false;
      }
    }
    if (cfg.adSkip) {
      w.setInterval(adTick, 300);
      for (const t of ['loadedmetadata', 'playing', 'durationchange']) d.addEventListener(t, () => adTick(), true);
    }

    function audioFormat() {
      const p = getPlayer();
      try {
        const vs = p && typeof p.getVideoStats === 'function' ? p.getVideoStats() : null;
        if (vs && vs.afmt) return String(vs.afmt);
      } catch (e) { }
      try {
        const s = p && typeof p.getStatsForNerds === 'function' ? p.getStatsForNerds() : null;
        const m = s && /\b(opus|mp4a[\w.]*)\s*\((\d+)\)/i.exec(s.codecs || '');
        if (m) return m[2] + ' ' + m[1];
      } catch (e) { }
      return '';
    }
    const AFMT_NAMES = { 139: 'AAC 48k', 140: 'AAC 128k', 141: 'AAC 256k', 249: 'Opus ~50k', 250: 'Opus ~70k', 251: 'Opus ~130-160k', 774: 'Opus 256k' };

    // ---------------- Per-video housekeeping ----------------
    let tinyFor = '';
    function onTick() {
      const vid = currentVid();
      if (vid !== state.lastVid) {
        state.lastVid = vid;
        tinyFor = '';
        setAttr('bypass', isBypassed(vid) ? '1' : '0');
      }
      setAttr('strip', vid && state.stripVid === vid ? '1' : '0');
      if (!vid) return;

      // Live -> reload once without audio-only (only if we were going to strip it)
      if (cfg.audioOnly && !isShorts() && !isBypassed(vid)) {
        const vd = playerVideoData();
        let live = !!(vd && vd.video_id === vid && vd.isLive);
        if (!live) { const pr = playerResponse(); live = !!(pr && pr.videoDetails && pr.videoDetails.videoId === vid && pr.videoDetails.isLive); }
        if (live && addBypass(vid)) {
          setAttr('bypass', '1');
          log('live stream -> reloading as normal video');
          w.location.reload();
          return;
        }
      }

      hookYouThere(playerResponse());
      if (cfg.bgPlay) updateMetadata(vid);

      const p = getPlayer();
      if (p && !isShorts()) {
        try { p.style.setProperty('--ytao-thumb', 'url("https://i.ytimg.com/vi/' + vid + '/hqdefault.jpg")'); } catch (e) { }
      }
      if (cfg.audioOnly && shouldStrip() && tinyFor !== vid && p && typeof p.setPlaybackQualityRange === 'function') {
        try { p.setPlaybackQualityRange('tiny', 'tiny'); tinyFor = vid; } catch (e) { }
      }

      const v = getVideo();
      if (v) {
        const src = v.currentSrc || v.src || '';
        state.src = src.indexOf('blob:') === 0 ? 'mse' : /m3u8|mpegurl/i.test(src) ? 'hls' : src ? 'file' : '';
        setAttr('src', state.src);
      }
      const af = audioFormat();
      if (af) { const id = parseInt(af, 10); setAttr('afmt', AFMT_NAMES[id] ? id + ' (' + AFMT_NAMES[id] + ')' : af); }
      setAttr('dropped', (state.droppedBytes / 1048576).toFixed(1));
      setAttr('clamp', state.clampHits);
      dismissStillWatching();
    }
    w.setInterval(onTick, 1000);
    d.addEventListener('yt-navigate-finish', () => w.setTimeout(onTick, 300), true);
    d.addEventListener('DOMContentLoaded', onTick, { once: true });

    log('ready', JSON.stringify({ realm: cfg.realm, audioOnly: cfg.audioOnly, bypassed: startBypassed, mse: !!w.MediaSource, mms: !!w.ManagedMediaSource }));
  }

  // ---------------------------------------------------------------------------
  // Inject payload into the page realm
  // ---------------------------------------------------------------------------
  const cfg = {
    audioOnly: !!settings.audioOnly, strict: !!settings.strict, clamp: !!settings.clamp,
    forceMSE: !!settings.forceMSE, bgPlay: !!settings.bgPlay, noAutoPause: !!settings.noAutoPause,
    lockButtons: settings.lockButtons === 'seek' ? 'seek' : 'tracks', realm,
    audioQuality: ['auto', 'high', 'aac', 'saver'].indexOf(settings.audioQuality) !== -1 ? settings.audioQuality : 'auto',
    adPrune: !!settings.adPrune, adSkip: !!settings.adSkip,
    noShorts: !!settings.noShorts, declutter: !!settings.declutter,
  };

  let injectedVia = 'failed';
  if (realm === 'page' && typeof unsafeWindow !== 'undefined') {
    try { ytaoPayload(unsafeWindow, cfg); injectedVia = 'page'; } catch (e) { console.warn('[ytao] page-mode run failed', e); }
  }
  if (root.getAttribute('data-ytao-ok') !== '1') {
    try {
      const code = '(' + ytaoPayload.toString() + ')(window,' + JSON.stringify(Object.assign({}, cfg, { realm: 'content->page' })) + ');';
      const el = GM_addElement('script', { textContent: code });
      if (el && el.remove) el.remove();
      injectedVia = 'content->page';
    } catch (e) { console.warn('[ytao] GM_addElement injection failed', e); }
  }
  const pageOK = () => root.getAttribute('data-ytao-ok') === '1';
  if (!pageOK()) console.warn('[ytao] payload did not reach the page realm (CSP?) - audio-only/background features inactive');

  // ---------------------------------------------------------------------------
  // CSS: thumbnail behind the (now empty) video area + floating pill
  // ---------------------------------------------------------------------------
  GM_addStyle(`
    html[data-ytao-strip="1"] .html5-video-player .html5-video-container {
      background: #000 var(--ytao-thumb) center / contain no-repeat !important;
    }
    html[data-ytao-strip="1"] .html5-video-player video.html5-main-video { opacity: 0 !important; }
    #ytao-pill {
      position: fixed; z-index: 2147483000; right: 12px; bottom: 140px;
      font: 600 13px/1 -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
      color: #fff; background: rgba(20,20,20,.82); border: 1px solid rgba(255,255,255,.18);
      border-radius: 999px; padding: 9px 12px; box-shadow: 0 4px 14px rgba(0,0,0,.35);
      -webkit-user-select: none; user-select: none; touch-action: none;
      -webkit-tap-highlight-color: transparent; -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px);
    }
    #ytao-pill[hidden], #ytao-diag[hidden] { display: none !important; }
    #ytao-diag {
      position: fixed; z-index: 2147483001; left: 10px; right: 10px; bottom: 190px;
      font: 12px/1.45 ui-monospace, Menlo, monospace; white-space: pre-wrap;
      color: #e8e8e8; background: rgba(15,15,15,.94); border-radius: 12px; padding: 12px;
      box-shadow: 0 6px 24px rgba(0,0,0,.5);
    }
    #ytao-toast {
      position: fixed; z-index: 2147483002; left: 50%; bottom: 200px; transform: translateX(-50%);
      font: 600 13px/1.2 -apple-system, system-ui, sans-serif; color: #fff;
      background: rgba(20,20,20,.9); border-radius: 999px; padding: 8px 14px; pointer-events: none;
      transition: opacity .3s; opacity: 0;
    }
  `);

  // Feed / page ad cleanup (selectors from EasyList's YouTube section)
  if (settings.feedClean) {
    GM_addStyle(`
      ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-promoted-sparkles-web-renderer,
      ytd-rich-item-renderer:has(> #content > ytd-ad-slot-renderer),
      ytd-rich-item-renderer:has(ytd-ad-slot-renderer),
      #masthead-ad, ytd-search-pyv-renderer, ytd-merch-shelf-renderer, #shopping-timely-shelf,
      .ytp-featured-product, yt-overlay-product-sticker, #sticker-layer,
      .ytp-ad-overlay-container, .ytp-ad-image-overlay, .ytp-suggested-action > .ytp-suggested-action-badge,
      ad-slot-renderer, ytm-rich-item-renderer:has(> ad-slot-renderer), lazy-list > ad-slot-renderer,
      ytm-companion-slot[data-content-type] > ytm-companion-ad-renderer, ytm-companion-ad-renderer,
      ytm-promoted-sparkles-web-renderer, ytm-promoted-video-renderer,
      ytm-mealbar-promo-renderer, #mealbar-promo-renderer
      { display: none !important; }
    `);
  }

  // No Shorts, anywhere (selectors: gijsdev "Hide YouTube Shorts" list 2026-04, rybak mobile userstyle)
  if (settings.noShorts) {
    GM_addStyle(`
      [data-ytao-noshort],
      ytm-reel-shelf-renderer, ytd-reel-shelf-renderer,
      ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2,
      ytm-rich-section-renderer:has(ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, .ShortsLockupViewModelHostEndpoint, a[href^="/shorts/"]),
      grid-shelf-view-model:has(ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, a[href^="/shorts/"]),
      ytm-rich-item-renderer:has(a[href^="/shorts/"]),
      ytm-video-with-context-renderer:has(ytm-thumbnail-overlay-time-status-renderer[data-style="SHORTS"]),
      ytm-video-with-context-renderer:has(a[href^="/shorts/"]),
      ytm-compact-video-renderer:has(a[href^="/shorts/"]),
      ytm-pivot-bar-item-renderer:has(.pivot-shorts), ytm-pivot-bar-item-renderer:has(a[href="/shorts"]),
      yt-tab-shape[tab-title="Shorts"],
      ytm-chip-cloud-chip-renderer:has([aria-label="Shorts"]),
      ytd-rich-shelf-renderer[is-shorts], ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts]),
      ytd-rich-item-renderer:has(a[href^="/shorts/"]),
      ytd-video-renderer:has(ytd-thumbnail-overlay-time-status-renderer[overlay-style="SHORTS"]),
      ytd-video-renderer:has(a[href^="/shorts/"]), ytd-compact-video-renderer:has(a[href^="/shorts/"]),
      ytd-grid-video-renderer:has(a[href^="/shorts/"]), ytd-notification-renderer:has(a[href^="/shorts/"]),
      ytd-guide-entry-renderer:has(a[title="Shorts"]), ytd-mini-guide-entry-renderer:has(a[title="Shorts"])
      { display: none !important; }
    `);
  }

  // Compact multi-column feeds
  GM_addStyle(`
    html[data-ytao-grid="2"] { --ytao-cols: 2; --ytao-zoom: .92; }
    html[data-ytao-grid="3"] { --ytao-cols: 3; --ytao-zoom: .76; }
    html[data-ytao-grid="4"] { --ytao-cols: 4; --ytao-zoom: .66; }
    @media (orientation: landscape) and (min-width: 640px) {
      html[data-ytao-grid="2"] { --ytao-cols: 4; }
      html[data-ytao-grid="3"] { --ytao-cols: 5; }
      html[data-ytao-grid="4"] { --ytao-cols: 6; }
    }
    html[data-ytao-grid] [data-ytao-gridp] {
      display: grid !important;
      grid-template-columns: repeat(var(--ytao-cols), minmax(0, 1fr)) !important;
      column-gap: 8px !important; row-gap: 14px !important;
      padding-left: 8px !important; padding-right: 8px !important;
      box-sizing: border-box !important; width: auto !important; max-width: none !important;
      align-items: start !important;
    }
    html[data-ytao-grid] [data-ytao-gridp] > * { grid-column: 1 / -1; }
    html[data-ytao-grid] [data-ytao-gridrow] { display: contents !important; }
    html[data-ytao-grid] [data-ytao-gridp] [data-ytao-card] {
      grid-column: auto !important; width: auto !important; max-width: none !important; min-width: 0 !important;
      margin: 0 !important; padding: 0 !important; zoom: var(--ytao-zoom);
    }
    /* --- card internals: give the text the full card width --- */
    html[data-ytao-grid] [data-ytao-card] { position: relative !important; }
    html[data-ytao-grid] [data-ytao-card] ytm-media-item { margin: 0 !important; padding: 0 !important; }
    html[data-ytao-grid] [data-ytao-card] :is(.details, .upper-details) {
      position: static !important; margin: 6px 0 0 !important; padding: 0 !important;
    }
    html[data-ytao-grid] [data-ytao-card] :is(.media-item-info, .media-item-metadata, [data-ytao-text]) {
      flex: 1 1 auto !important; width: 100% !important; min-width: 0 !important;
      margin-left: 0 !important; margin-right: 0 !important; padding-left: 0 !important; padding-right: 0 !important;
    }
    /* avatar column removed entirely (3-4 columns) */
    html[data-ytao-grid="3"] [data-ytao-card] :is(.media-channel, [data-ytao-avatar], ytm-channel-thumbnail-with-link-renderer),
    html[data-ytao-grid="4"] [data-ytao-card] :is(.media-channel, [data-ytao-avatar], ytm-channel-thumbnail-with-link-renderer),
    html[data-ytao-grid="3"] [data-ytao-card] :is(a[href^="/@"], a[href^="/channel/"]):has(img),
    html[data-ytao-grid="4"] [data-ytao-card] :is(a[href^="/@"], a[href^="/channel/"]):has(img) { display: none !important; }
    /* ⋮ menu floats on the thumbnail's top-right corner instead of eating a text column */
    html[data-ytao-grid] [data-ytao-card] :is(.media-item-menu, [data-ytao-menu]) {
      position: absolute !important; top: 4px !important; right: 4px !important; left: auto !important; bottom: auto !important;
      z-index: 3 !important; margin: 0 !important; width: auto !important; height: auto !important;
      background: rgba(0,0,0,.55) !important; border-radius: 999px !important; color: #fff !important;
    }
    /* title: 3 lines, same font size */
    html[data-ytao-grid] [data-ytao-card] :is(h3, h4, [role="heading"], .media-item-headline) {
      display: -webkit-box !important; -webkit-box-orient: vertical !important; -webkit-line-clamp: 3 !important;
      overflow: hidden !important; max-height: none !important; margin: 0 0 3px !important; white-space: normal !important;
    }
    /* channel · views · age: wrap naturally instead of being cut mid-word */
    html[data-ytao-grid] [data-ytao-card] :is(.media-item-byline, ytm-badge-and-byline-renderer, [class*="BadgeAndBylineRendererHost"]) {
      display: block !important; white-space: normal !important; max-height: none !important;
      overflow: visible !important; -webkit-line-clamp: unset !important; text-overflow: clip !important;
    }
    html[data-ytao-grid] [data-ytao-card] [class*="BadgeAndBylineRendererItem"],
    html[data-ytao-grid] [data-ytao-card] .media-item-byline > * {
      display: inline !important; white-space: normal !important; overflow: visible !important;
      text-overflow: clip !important; max-width: none !important; -webkit-line-clamp: unset !important;
    }
    /* channel name on its own line (1 line, ellipsis), "views • age" underneath */
    html[data-ytao-grid] [data-ytao-card] [class*="BadgeAndBylineRendererHost"] > [class*="BadgeAndBylineRendererItemByline"]:first-child {
      display: block !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important;
    }
    html[data-ytao-grid] [data-ytao-card] [class*="BadgeAndBylineRendererHost"] > [class*="BadgeAndBylineRendererItemByline"]:first-child + [class*="BadgeAndBylineRendererSeparator"] {
      display: none !important;
    }
  `);

  // ---------------------------------------------------------------------------
  // Helpers shared by menu + pill
  // ---------------------------------------------------------------------------
  const attr = (k) => root.getAttribute('data-ytao-' + k);
  function reloadKeepTime() {
    try {
      const v = document.querySelector('video');
      const u = new URL(location.href);
      if (v && v.currentTime > 5 && u.searchParams.get('v')) u.searchParams.set('t', Math.floor(v.currentTime) + 's');
      location.replace(u.toString());
    } catch (e) { location.reload(); }
  }
  function toggle(key, reload) {
    settings[key] = !settings[key];
    saveSettings();
    if (reload) reloadKeepTime();
  }
  const AQ_ORDER = ['auto', 'high', 'aac', 'saver'];
  const AQ_LABEL = { auto: 'Auto (YouTube decides)', high: 'High (best Opus)', aac: 'AAC 128k', saver: 'Data saver (lowest)' };
  const SB_ORDER = ['off', 'sponsors', 'recommended', 'aggressive'];
  const SB_LABEL = { off: 'Off', sponsors: 'Sponsors only', recommended: 'Recommended', aggressive: 'Aggressive' };
  function cycle(key, order) {
    const i = order.indexOf(settings[key]);
    settings[key] = order[(i + 1) % order.length];
    saveSettings();
    reloadKeepTime();
  }
  function diagText() {
    const onoff = (b) => (b ? 'on' : 'off');
    const src = attr('src');
    const lines = [
      'YT Audio-Only (Orion) v' + version,
      'Injection:        ' + (pageOK() ? injectedVia + ' (VM realm: ' + realm + ')' : 'BLOCKED - page scripts not patched'),
      'Audio-only:       ' + (settings.audioOnly ? (attr('bypass') === '1' ? 'bypassed (live stream)' : 'on') : 'off'),
      'Stream APIs:      ' + (attr('msepresent') || '?') + ' | used: ' + (attr('mse') || 'none yet'),
      'Video element:    ' + (src === 'mse' ? 'MSE blob (strippable)' : src === 'hls' ? 'native HLS (NOT strippable - try "Force MSE")' : src === 'file' ? 'progressive file' : 'no video yet'),
      'Video stubbed:    ' + (attr('strip') === '1' ? 'YES' : 'no') + ' | stubs: ' + (attr('fake') || 0) + ' | discarded: ' + (attr('dropped') || 0) + ' MB',
      'Strict flags:     ' + (attr('strict') === '1' ? 'applied' : 'not applied') + ' | 144p clamp hits: ' + (attr('clamp') || 0),
      'Background guard: ' + onoff(settings.bgPlay) + ' | pauses blocked: ' + (attr('blocked') || 0) + ' | auto-resumes: ' + (attr('resumes') || 0),
      'Anti auto-pause:  ' + onoff(settings.noAutoPause) + ' | lock screen: ' + (settings.lockButtons === 'seek' ? '±10 s' : 'next/prev'),
      'Audio quality:    ' + AQ_LABEL[settings.audioQuality] + ' | playing: ' + (attr('afmt') || 'unknown') + ' | responses tuned: ' + (attr('tuned') || 0),
      'Ads:              removal ' + onoff(settings.adPrune) + ' (' + (attr('pruned') || 0) + ' stripped) | auto-skip ' + onoff(settings.adSkip) + ' (' + (attr('skipped') || 0) + ' skipped) | feed ' + onoff(settings.feedClean),
      'SponsorBlock:     ' + SB_LABEL[settings.sponsorBlock] + ' | segments: ' + sb.count + ' | skipped: ' + sb.skipped + (sb.err ? ' | error: ' + sb.err : ''),
      'No Shorts:        ' + onoff(settings.noShorts) + ' | removed from data: ' + (attr('shortsdata') || 0) + ' | hidden on page: ' + layout.shortsHidden,
      'Layout:           ' + (settings.gridCols > 1 ? settings.gridCols + ' columns (' + (settings.gridScope === 'all' ? 'everywhere' : 'feeds only') + ')' : 'YouTube default') + ' | grids found: ' + layout.gridBoxes + ' | declutter ' + onoff(settings.declutter) + ' (' + (attr('clutter') || 0) + ' shelves)',
      '',
      'Orion: Settings → Browsing → Enable Background Audio must be ON.',
      'Tap this panel to close.',
    ];
    return lines.join('\n');
  }

  // ---------------------------------------------------------------------------
  // Layout: Shorts sweep/redirect + multi-column grid (DOM only, works in any realm)
  // ---------------------------------------------------------------------------
  const CARD_SEL = 'ytm-rich-item-renderer, ytm-video-with-context-renderer, ytm-compact-video-renderer, ytm-grid-video-renderer, ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer';
  const ROW_SEL = 'ytd-rich-grid-row, ytm-rich-grid-row';
  const SHORTS_BOX = CARD_SEL + ', ytm-rich-section-renderer, ytd-rich-section-renderer, grid-shelf-view-model, ytm-reel-shelf-renderer, ytd-reel-shelf-renderer, ytm-shelf-renderer, ytd-shelf-renderer, ytd-notification-renderer, yt-lockup-view-model, ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2';
  const SHORTS_LABELLED = 'ytm-pivot-bar-item-renderer, ytd-guide-entry-renderer, ytd-mini-guide-entry-renderer, yt-tab-shape, ytm-chip-cloud-chip-renderer, yt-chip-cloud-chip-renderer, chip-view-model, ytm-chip-view-model';
  const layout = { shortsHidden: 0, gridBoxes: 0 };

  function shortsId(href) { const m = /\/shorts\/([\w-]{6,})/.exec(href || ''); return m ? m[1] : ''; }

  if (settings.noShorts) {
    // Tapping any leftover Shorts link opens it in the normal player instead
    document.addEventListener('click', (e) => {
      const a = e.target && e.target.closest ? e.target.closest('a[href*="/shorts/"]') : null;
      const id = a && shortsId(a.getAttribute('href'));
      if (!id) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      location.href = '/watch?v=' + id;
    }, true);
  }

  function sweepShorts() {
    for (const a of document.querySelectorAll('a[href^="/shorts/"], a[href*="youtube.com/shorts/"]')) {
      const box = a.closest(SHORTS_BOX) || a;
      if (!box.hasAttribute('data-ytao-noshort')) { box.setAttribute('data-ytao-noshort', ''); layout.shortsHidden++; }
    }
    for (const el of document.querySelectorAll(SHORTS_LABELLED)) {
      if (!el.hasAttribute('data-ytao-noshort') && (el.textContent || '').trim() === 'Shorts') { el.setAttribute('data-ytao-noshort', ''); layout.shortsHidden++; }
    }
    const id = location.pathname.indexOf('/shorts/') === 0 && shortsId(location.pathname);
    if (id) location.replace('/watch?v=' + id);
  }

  function gridPage() {
    const p = location.pathname;
    if (p === '/' || p === '/feed/subscriptions' || /^\/(@|channel\/|c\/|user\/)/.test(p)) return true;
    return settings.gridScope === 'all' && (p === '/results' || p === '/watch' || p.indexOf('/feed/') === 0);
  }

  // Fallback tagging for card layouts that don't use ytm-media-item's class names
  const MENU_SEL = '.media-item-menu, ytm-menu-renderer, button[aria-label*="ction menu" i], button[aria-label^="More actions" i]';
  const AVATAR_SEL = '.media-channel, ytm-profile-icon, yt-avatar-shape, a[href^="/@"] img, a[href^="/channel/"] img';
  function tagCardParts(card) {
    if (card.hasAttribute('data-ytao-parts')) return;
    const menu = card.querySelector(MENU_SEL);
    if (!menu) return; // card not rendered yet - try again next pass
    const m = menu.closest('.media-item-menu') || menu.closest('ytm-menu-renderer') || menu;
    if (card.contains(m)) m.setAttribute('data-ytao-menu', '');
    const av = card.querySelector(AVATAR_SEL);
    if (av) {
      let el = av.closest('.media-channel') || av.closest('a') || av;
      while (el.parentElement && el.parentElement !== card && el.parentElement.children.length === 1) el = el.parentElement;
      if (el !== card) el.setAttribute('data-ytao-avatar', '');
    }
    const h = card.querySelector('h3, h4, [role="heading"]');
    if (h) {
      // text column = the heading's ancestor that sits beside the avatar/menu in the details row
      let t = h;
      while (t.parentElement && t.parentElement !== card && !t.parentElement.contains(m)) t = t.parentElement;
      if (t !== card) t.setAttribute('data-ytao-text', '');
    }
    card.setAttribute('data-ytao-parts', '');
  }

  function applyGrid() {
    const cols = Math.max(1, Math.min(4, parseInt(settings.gridCols, 10) || 1));
    const on = cols > 1 && gridPage();
    if (!on) { root.removeAttribute('data-ytao-grid'); return; }
    if (root.getAttribute('data-ytao-grid') !== String(cols)) root.setAttribute('data-ytao-grid', String(cols));
    for (const c of document.querySelectorAll(CARD_SEL)) {
      const p = c.parentElement;
      if (!p || p.closest(CARD_SEL)) continue; // nested inside another card
      if (!c.hasAttribute('data-ytao-card')) c.setAttribute('data-ytao-card', '');
      tagCardParts(c);
      const row = p.closest(ROW_SEL);
      if (row && row.parentElement) {
        if (!row.hasAttribute('data-ytao-gridrow')) row.setAttribute('data-ytao-gridrow', '');
        if (p !== row && !p.hasAttribute('data-ytao-gridrow')) p.setAttribute('data-ytao-gridrow', '');
        if (!row.parentElement.hasAttribute('data-ytao-gridp')) { row.parentElement.setAttribute('data-ytao-gridp', ''); layout.gridBoxes++; }
      } else if (!p.hasAttribute('data-ytao-gridp')) {
        p.setAttribute('data-ytao-gridp', ''); layout.gridBoxes++;
      }
    }
  }

  let layoutQueued = false;
  function layoutPass() {
    layoutQueued = false;
    try { if (settings.noShorts) sweepShorts(); } catch (e) { }
    try { applyGrid(); } catch (e) { }
  }
  function queueLayout() {
    if (layoutQueued) return;
    layoutQueued = true;
    setTimeout(layoutPass, 120);
  }
  function startLayout() {
    layoutPass();
    try { new MutationObserver(queueLayout).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) { }
    document.addEventListener('yt-navigate-finish', queueLayout, true);
    addEventListener('popstate', queueLayout);
    setInterval(layoutPass, 2000);
  }
  if (document.body) startLayout();
  else document.addEventListener('DOMContentLoaded', startLayout, { once: true });

  // ---------------------------------------------------------------------------
  // Toast
  // ---------------------------------------------------------------------------
  let toastEl = null, toastTimer = 0;
  function toast(msg) {
    if (!document.body) return;
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.id = 'ytao-toast'; root.appendChild(toastEl); }
    toastEl.textContent = msg;
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.style.opacity = '0'; }, 2500);
  }

  // ---------------------------------------------------------------------------
  // SponsorBlock - userscript realm; GM_xmlhttpRequest avoids CORS/CSP issues.
  // Uses the privacy-preserving hash-prefix endpoint (YouTube video ID never sent).
  // ---------------------------------------------------------------------------
  const SB_API = 'https://sponsor.ajay.app';
  const SB_CATS = {
    off: [],
    sponsors: ['sponsor'],
    recommended: ['sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'music_offtopic'],
    aggressive: ['sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'music_offtopic', 'preview', 'filler'],
  };
  const SB_NAMES = { sponsor: 'sponsor', selfpromo: 'self-promo', interaction: 'subscribe reminder', intro: 'intro', outro: 'outro', music_offtopic: 'non-music section', preview: 'preview/recap', filler: 'filler' };
  const sb = { vid: '', segs: [], count: 0, skipped: 0, err: '', done: new Set(), muting: null, cache: new Map() };

  function httpReq(method, url) {
    return new Promise((resolve, reject) => {
      const viaFetch = () => fetch(url, { method })
        .then((r) => (r.status === 404 ? '[]' : r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status))))
        .then(resolve, reject);
      if (typeof GM_xmlhttpRequest !== 'function') return viaFetch();
      try {
        GM_xmlhttpRequest({
          method, url, timeout: 10000,
          onload: (r) => (r.status === 404 ? resolve('[]') : r.status >= 200 && r.status < 300 ? resolve(r.responseText || '') : reject(new Error('HTTP ' + r.status))),
          onerror: () => viaFetch(),
          ontimeout: () => reject(new Error('timeout')),
        });
      } catch (e) { viaFetch(); }
    });
  }
  async function sha256Prefix(s) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 4);
  }
  function currentVidUS() {
    try {
      const u = new URL(location.href);
      const parts = u.pathname.split('/');
      if (parts[1] === 'shorts') return '';
      if (parts[1] === 'live') return parts[2] || '';
      return u.searchParams.get('v') || '';
    } catch (e) { return ''; }
  }
  function sbUnmute() {
    if (sb.muting) { try { sb.muting.v.muted = sb.muting.prev; } catch (e) { } sb.muting = null; }
  }
  async function sbLoad(vid) {
    sb.vid = vid; sb.segs = []; sb.count = 0; sb.err = ''; sb.done.clear(); sbUnmute();
    const cats = SB_CATS[settings.sponsorBlock] || [];
    if (!vid || !cats.length) return;
    if (sb.cache.has(vid)) { sb.segs = sb.cache.get(vid); sb.count = sb.segs.length; return; }
    try {
      const prefix = await sha256Prefix(vid);
      const url = SB_API + '/api/skipSegments/' + prefix
        + '?categories=' + encodeURIComponent(JSON.stringify(cats))
        + '&actionTypes=' + encodeURIComponent(JSON.stringify(['skip', 'mute']));
      const arr = JSON.parse((await httpReq('GET', url)) || '[]');
      const hit = Array.isArray(arr) ? arr.find((x) => x && x.videoID === vid) : null;
      const segs = ((hit && hit.segments) || [])
        .filter((s) => Array.isArray(s.segment) && s.segment[1] - s.segment[0] >= 1 && (s.actionType === 'skip' || s.actionType === 'mute'))
        .map((s) => ({ start: +s.segment[0], end: +s.segment[1], uuid: s.UUID, cat: s.category, action: s.actionType }))
        .sort((a, b) => a.start - b.start);
      if (sb.vid !== vid) return; // navigated away meanwhile
      sb.segs = segs; sb.count = segs.length; sb.cache.set(vid, segs);
    } catch (e) {
      if (sb.vid === vid) sb.err = String((e && e.message) || e).slice(0, 60);
    }
  }
  const fmtDur = (t) => { t = Math.round(t); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
  function sbCheck(v) {
    if (!v || !sb.segs.length || attr('ad') === '1' || currentVidUS() !== sb.vid) return;
    const t = v.currentTime;
    let inMute = null;
    for (const s of sb.segs) {
      if (t < s.start - 1) { sb.done.delete(s.uuid); continue; } // rewound before it -> may skip again
      if (t >= s.start && t < s.end - 0.3) {
        if (s.action === 'skip' && !sb.done.has(s.uuid)) {
          sb.done.add(s.uuid);
          try { v.currentTime = isFinite(v.duration) && v.duration > 0 ? Math.min(s.end, v.duration - 0.1) : s.end; } catch (e) { }
          sb.skipped++;
          toast('⏭ Skipped ' + (SB_NAMES[s.cat] || s.cat) + ' (' + fmtDur(s.end - s.start) + ')');
          httpReq('POST', SB_API + '/api/viewedVideoSponsorTime?UUID=' + encodeURIComponent(s.uuid)).catch(() => { });
          return;
        }
        if (s.action === 'mute') inMute = s;
      }
    }
    if (inMute && !sb.muting) { sb.muting = { v, prev: v.muted }; v.muted = true; toast('🔇 Muting ' + (SB_NAMES[inMute.cat] || inMute.cat)); }
    else if (!inMute && sb.muting) sbUnmute();
  }
  if (settings.sponsorBlock !== 'off') {
    const sbSync = () => { const vid = currentVidUS(); if (vid !== sb.vid) sbLoad(vid); };
    document.addEventListener('timeupdate', (e) => { const el = e.target; if (el && el.tagName === 'VIDEO') sbCheck(el); }, true);
    document.addEventListener('yt-navigate-finish', () => setTimeout(sbSync, 200), true);
    setInterval(() => { sbSync(); sbCheck(document.querySelector('video')); }, 1000);
    sbSync();
  }

  // ---------------------------------------------------------------------------
  // Violentmonkey menu
  // ---------------------------------------------------------------------------
  const st = (b) => (b ? 'ON' : 'OFF');
  try {
    GM_registerMenuCommand('🎧 Audio-only: ' + st(settings.audioOnly) + ' (toggle)', () => toggle('audioOnly', true));
    GM_registerMenuCommand('🌙 Background play guard: ' + st(settings.bgPlay), () => toggle('bgPlay', true));
    GM_registerMenuCommand('⏯ Block "Continue watching?": ' + st(settings.noAutoPause), () => toggle('noAutoPause', true));
    GM_registerMenuCommand('🔒 Lock-screen buttons: ' + (settings.lockButtons === 'seek' ? '±10 s' : 'Next/Prev'), () => {
      settings.lockButtons = settings.lockButtons === 'seek' ? 'tracks' : 'seek'; saveSettings(); reloadKeepTime();
    });
    GM_registerMenuCommand('🎚 Audio quality: ' + AQ_LABEL[settings.audioQuality] + ' (tap to cycle)', () => cycle('audioQuality', AQ_ORDER));
    GM_registerMenuCommand('🚫 Ad removal: ' + st(settings.adPrune), () => toggle('adPrune', true));
    GM_registerMenuCommand('⏭ Ad auto-skip: ' + st(settings.adSkip), () => toggle('adSkip', true));
    GM_registerMenuCommand('🧽 Hide feed ads: ' + st(settings.feedClean), () => toggle('feedClean', true));
    GM_registerMenuCommand('⏩ SponsorBlock: ' + SB_LABEL[settings.sponsorBlock] + ' (tap to cycle)', () => cycle('sponsorBlock', SB_ORDER));
    GM_registerMenuCommand('🙅 Hide Shorts everywhere: ' + st(settings.noShorts), () => toggle('noShorts', true));
    GM_registerMenuCommand('▦ Feed columns: ' + (settings.gridCols > 1 ? settings.gridCols : 'YouTube default') + ' (tap to cycle)', () => cycle('gridCols', [1, 2, 3, 4]));
    GM_registerMenuCommand('▦ Columns apply to: ' + (settings.gridScope === 'all' ? 'Everywhere' : 'Feeds only'), () => cycle('gridScope', ['feeds', 'all']));
    GM_registerMenuCommand('🧹 Declutter feeds (Playables, posts, news): ' + st(settings.declutter), () => toggle('declutter', true));
    GM_registerMenuCommand('⚙️ Strict audio-only stream request: ' + st(settings.strict), () => toggle('strict', true));
    GM_registerMenuCommand('⚙️ 144p video clamp (fallback): ' + st(settings.clamp), () => toggle('clamp', true));
    GM_registerMenuCommand('⚙️ Force MSE / hide native HLS: ' + st(settings.forceMSE), () => toggle('forceMSE', true));
    GM_registerMenuCommand('👁 Floating button: ' + (settings.showButton ? 'shown' : 'hidden'), () => {
      toggle('showButton', false); if (pill) pill.hidden = !settings.showButton;
    });
    GM_registerMenuCommand('🩺 Show diagnostics', () => showDiag(true));
    GM_registerMenuCommand('↺ Reset button position', () => { GM_setValue(POS_KEY, null); placePill(); });
    GM_registerMenuCommand('🧹 Clear live-stream bypass list', () => { try { sessionStorage.removeItem('ytao-live-bypass'); } catch (e) { } reloadKeepTime(); });
  } catch (e) { console.warn('[ytao] menu registration failed', e); }

  // ---------------------------------------------------------------------------
  // Floating pill (tap = toggle audio-only, long-press = diagnostics, drag = move)
  // ---------------------------------------------------------------------------
  let pill = null, diag = null;

  function showDiag(show) {
    if (!diag) return;
    if (show) diag.textContent = diagText();
    diag.hidden = !show;
  }

  function placePill() {
    if (!pill) return;
    const pos = safeGet(POS_KEY, null);
    const r = pos && typeof pos.right === 'number' ? pos.right : 12;
    const b = pos && typeof pos.bottom === 'number' ? pos.bottom : 140;
    pill.style.right = Math.max(0, Math.min(r, innerWidth - 60)) + 'px';
    pill.style.bottom = Math.max(0, Math.min(b, innerHeight - 40)) + 'px';
  }

  function pillLabel() {
    if (!pageOK()) return '⚠️ YTAO';
    if (!settings.audioOnly) return '🎬 Video';
    if (attr('bypass') === '1') return '📡 Live: video';
    if (attr('strip') === '1') return '🎧 Audio';
    if (attr('src') === 'hls') return '🎧 ⚠︎ HLS';
    return '🎧 Audio…';
  }

  function onWatchPage() {
    const p = location.pathname;
    return p === '/watch' || p.indexOf('/live/') === 0;
  }

  function refreshPill() {
    if (!pill) return;
    pill.hidden = !settings.showButton || !onWatchPage();
    const t = pillLabel();
    if (pill.textContent !== t) pill.textContent = t;
    if (diag && !diag.hidden) diag.textContent = diagText();
  }

  function buildUI() {
    if (pill || !document.body) return;
    pill = document.createElement('div');
    pill.id = 'ytao-pill';
    pill.setAttribute('role', 'button');
    pill.setAttribute('aria-label', 'Toggle YouTube audio-only');
    diag = document.createElement('div');
    diag.id = 'ytao-diag';
    diag.hidden = true;
    diag.addEventListener('click', () => showDiag(false));
    root.appendChild(diag);
    root.appendChild(pill);
    placePill();
    refreshPill();

    let sx = 0, sy = 0, sr = 0, sb = 0, dragging = false, down = false, lpTimer = 0, longPressed = false;
    pill.addEventListener('pointerdown', (e) => {
      down = true; dragging = false; longPressed = false;
      sx = e.clientX; sy = e.clientY;
      sr = parseFloat(pill.style.right) || 12; sb = parseFloat(pill.style.bottom) || 140;
      try { pill.setPointerCapture(e.pointerId); } catch (err) { }
      clearTimeout(lpTimer);
      lpTimer = setTimeout(() => { if (down && !dragging) { longPressed = true; showDiag(diag.hidden); } }, 600);
      e.preventDefault(); e.stopPropagation();
    });
    pill.addEventListener('pointermove', (e) => {
      if (!down) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!dragging && Math.hypot(dx, dy) > 8) { dragging = true; clearTimeout(lpTimer); }
      if (dragging) {
        pill.style.right = Math.max(0, Math.min(sr - dx, innerWidth - pill.offsetWidth)) + 'px';
        pill.style.bottom = Math.max(0, Math.min(sb - dy, innerHeight - pill.offsetHeight)) + 'px';
      }
      e.preventDefault(); e.stopPropagation();
    });
    const end = (e) => {
      if (!down) return;
      down = false; clearTimeout(lpTimer);
      if (dragging) GM_setValue(POS_KEY, { right: parseFloat(pill.style.right), bottom: parseFloat(pill.style.bottom) });
      else if (!longPressed && e.type === 'pointerup') { pill.textContent = '…'; toggle('audioOnly', true); }
      e.preventDefault(); e.stopPropagation();
    };
    pill.addEventListener('pointerup', end);
    pill.addEventListener('pointercancel', end);
    // keep taps from reaching YouTube's player underneath
    for (const t of ['click', 'touchstart', 'touchend']) pill.addEventListener(t, (e) => e.stopPropagation());

    setInterval(refreshPill, 1500);
    addEventListener('resize', placePill);
  }

  if (document.body) buildUI();
  else document.addEventListener('DOMContentLoaded', buildUI, { once: true });
})();
