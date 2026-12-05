// v1.2 tests: Shorts removal (data + DOM + redirect + click), declutter, grid layout
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const SRC = fs.readFileSync(process.argv[2], 'utf8');
const SETTINGS = JSON.parse(process.argv[3] || '{}');
const URL0 = process.argv[4] || 'https://m.youtube.com/';
const BODY = process.argv[5] || 'mobile';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  PASS', m); } else { fail++; console.log('  FAIL', m); } };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

const normalItem = (id) => ({ richItemRenderer: { content: { videoWithContextRenderer: { videoId: id, navigationEndpoint: { watchEndpoint: { videoId: id }, commandMetadata: { webCommandMetadata: { url: '/watch?v=' + id } } } } } } });
const shortItem = (id) => ({ richItemRenderer: { content: { shortsLockupViewModel: { onTap: { innertubeCommand: { reelWatchEndpoint: { videoId: id } } } } } } });
const FEED = () => ({
  contents: { singleColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { title: 'Home', content: { richGridRenderer: { contents: [
    normalItem('v1'),
    shortItem('s1'),
    { richSectionRenderer: { content: { reelShelfRenderer: { items: [{ reelItemRenderer: {} }] } } } },
    { reelShelfRenderer: { items: [] } },
    { richSectionRenderer: { content: { richShelfRenderer: { title: { runs: [{ text: 'Breaking news' }] }, contents: [normalItem('n1')] } } } },
    { richSectionRenderer: { content: { richShelfRenderer: { contents: [{ richItemRenderer: { content: { backstagePostThreadRenderer: {} } } }] } } } },
    { richSectionRenderer: { content: { richShelfRenderer: { title: { runs: [{ text: 'Music for you' }] }, contents: [normalItem('m1')] } } } },
    normalItem('v2'),
    { continuationItemRenderer: { continuationEndpoint: {} } },
  ] } } } }] } },
  header: { feedTabbedHeaderRenderer: { chips: [{ chipCloudChipRenderer: { text: { simpleText: 'All' } } }, { chipCloudChipRenderer: { text: { simpleText: 'Shorts' } } }] } },
  pivotBar: { pivotBarRenderer: { items: [
    { pivotBarItemRenderer: { navigationEndpoint: { browseEndpoint: { browseId: 'FEwhat_to_watch' } } } },
    { pivotBarItemRenderer: { navigationEndpoint: { browseEndpoint: { browseId: 'FEshorts' } } } },
    { pivotBarItemRenderer: { navigationEndpoint: { browseEndpoint: { browseId: 'FEsubscriptions' } } } },
  ] } },
});
const CHANNEL = () => ({ contents: { tabs: [
  { tabRenderer: { title: 'Videos', endpoint: { commandMetadata: { webCommandMetadata: { url: '/@x/videos' } } } } },
  { tabRenderer: { title: 'Shorts', endpoint: { commandMetadata: { webCommandMetadata: { url: '/@x/shorts' } } } } },
] } });

(async () => {
  const vc = new VirtualConsole();
  const logs = [];
  vc.on('log', (...a) => logs.push(a.join(' ')));
  vc.on('jsdomError', (e) => logs.push('JSDOMERR ' + e.message));
  const mobileBody = `<ytm-pivot-bar-renderer><ytm-pivot-bar-item-renderer id="pv1"><div>Home</div></ytm-pivot-bar-item-renderer><ytm-pivot-bar-item-renderer id="pv2"><div class="pivot-shorts"></div><span> Shorts </span></ytm-pivot-bar-item-renderer></ytm-pivot-bar-renderer>
    <ytm-chip-cloud-chip-renderer id="chip">Shorts</ytm-chip-cloud-chip-renderer>
    <ytm-rich-grid-renderer><div class="rich-grid-renderer-contents" id="grid">
      <ytm-rich-item-renderer id="i1"><a href="/watch?v=a1"><h3>One</h3></a><a href="/@chan"><img></a></ytm-rich-item-renderer>
      <ytm-rich-item-renderer id="i2"><a href="/watch?v=a2">Two</a></ytm-rich-item-renderer>
      <ytm-rich-item-renderer id="sh"><a id="shlink" href="/shorts/abcdefg12">Short</a></ytm-rich-item-renderer>
      <ytm-rich-section-renderer id="sec"><span>Section</span></ytm-rich-section-renderer>
      <ytm-rich-item-renderer id="i3"><a href="/watch?v=a3">Three</a></ytm-rich-item-renderer>
      <ytm-continuation-item-renderer id="cont"></ytm-continuation-item-renderer>
    </div></ytm-rich-grid-renderer>
    <p id="desc">see <a id="stray" href="/shorts/zzzzzzz99">this</a></p>`;
  const desktopBody = `<ytd-rich-grid-renderer><div id="contents" class="outer">
      <ytd-rich-grid-row id="row1"><div id="contents" class="inner"><ytd-rich-item-renderer id="d1"></ytd-rich-item-renderer><ytd-rich-item-renderer id="d2"></ytd-rich-item-renderer></div></ytd-rich-grid-row>
      <ytd-rich-grid-row id="row2"><div id="contents" class="inner"><ytd-rich-item-renderer id="d3"></ytd-rich-item-renderer></div></ytd-rich-grid-row>
    </div></ytd-rich-grid-renderer>`;
  const dom = new JSDOM(`<!doctype html><html><head></head><body>${BODY === 'desktop' ? desktopBody : mobileBody}</body></html>`,
    { url: URL0, runScripts: 'dangerously', pretendToBeVisual: true /* document.hidden=false like a page in front */, virtualConsole: vc });
  const w = dom.window;
  w.eval(`window.ManagedMediaSource = class extends EventTarget { addSourceBuffer(){ return new EventTarget(); } static isTypeSupported(){ return true; } };
    HTMLMediaElement.prototype.pause = function(){}; HTMLMediaElement.prototype.play = function(){ return Promise.resolve(); };
    window.Response = class Response { constructor(t){ this.t = t; } json(){ return Promise.resolve((0, eval)('(' + this.t + ')')); } };`);
  const store = { settings: SETTINGS };
  Object.assign(w, {
    GM_getValue: (k, d) => (k in store ? store[k] : d), GM_setValue: (k, v) => { store[k] = v; },
    GM_registerMenuCommand: (c) => { (w.__menus = w.__menus || []).push(c); },
    GM_addStyle: (css) => { const s = w.document.createElement('style'); s.textContent = css; w.document.documentElement.appendChild(s); return s; },
    GM_addElement: (tag, attrs) => { const el = w.document.createElement(tag); Object.assign(el, attrs); w.document.documentElement.appendChild(el); return el; },
    GM_info: { injectInto: 'page', script: { version: 't' } }, GM_xmlhttpRequest: (o) => setTimeout(() => o.onload({ status: 404, responseText: '' }), 1),
  });
  w.unsafeWindow = w;
  w.eval(SRC);
  await tick(300);
  const d = w.document, root = d.documentElement;
  const noShorts = SETTINGS.noShorts !== false, declutter = SETTINGS.declutter !== false;
  const cols = SETTINGS.gridCols == null ? 3 : SETTINGS.gridCols;
  console.log(`\n== settings=${JSON.stringify(SETTINGS)} url=${URL0} body=${BODY}`);

  if (URL0.includes('/shorts/')) {
    ok(noShorts ? logs.some((l) => /navigation/i.test(l)) : !logs.some((l) => /navigation/i.test(l)), noShorts ? '/shorts/ URL redirected to /watch at load' : 'redirect off: no navigation');
    console.log(`== ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
  }

  // ---- data level: ytInitialData assignment ----
  w.eval('var ytInitialData = ' + JSON.stringify(FEED()) + ';');
  const feed = w.ytInitialData;
  const grid = feed.contents.singleColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.richGridRenderer.contents;
  const ids = JSON.stringify(grid);
  ok(noShorts ? !/reelWatchEndpoint|reelShelfRenderer|shortsLockupViewModel/.test(ids) : /shortsLockupViewModel/.test(ids), 'ytInitialData: Shorts items/shelves ' + (noShorts ? 'removed' : 'kept'));
  ok(/"v1"/.test(ids) && /"v2"/.test(ids) && /"m1"/.test(ids) && /continuationItemRenderer/.test(ids), 'normal videos, normal shelves and continuation kept');
  ok(declutter ? !/Breaking news/.test(ids) && !/backstagePostThreadRenderer/.test(ids) : /Breaking news/.test(ids), 'declutter: news + posts shelves ' + (declutter ? 'removed' : 'kept'));
  const pivots = JSON.stringify(feed.pivotBar);
  ok(noShorts ? !/FEshorts/.test(pivots) && /FEsubscriptions/.test(pivots) : /FEshorts/.test(pivots), 'pivot bar Shorts tab ' + (noShorts ? 'removed' : 'kept'));
  const chips = JSON.stringify(feed.header);
  ok(noShorts ? !/"Shorts"/.test(chips) && /"All"/.test(chips) : /"Shorts"/.test(chips), 'Shorts filter chip ' + (noShorts ? 'removed' : 'kept'));

  // ---- data level: JSON.parse (continuations / channel tabs) + Response.json ----
  const cont = w.JSON.parse(JSON.stringify({ onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [normalItem('c1'), shortItem('c2')] } }] }));
  const cs = JSON.stringify(cont);
  ok(noShorts ? /"c1"/.test(cs) && !/"c2"/.test(cs) : /"c2"/.test(cs), 'infinite-scroll continuation: Shorts ' + (noShorts ? 'removed' : 'kept'));
  const ch = w.JSON.parse(JSON.stringify(CHANNEL()));
  ok(noShorts ? ch.contents.tabs.length === 1 && ch.contents.tabs[0].tabRenderer.title === 'Videos' : ch.contents.tabs.length === 2, 'channel Shorts tab ' + (noShorts ? 'removed' : 'kept'));
  const rj = await new w.Response(JSON.stringify({ contents: [shortItem('r1'), normalItem('r2')] })).json();
  ok(noShorts ? rj.contents.length === 1 : rj.contents.length === 2, 'fetch().json() feed pruned');
  ok(JSON.stringify(w.JSON.parse('{"contents":[1,2,{"a":"b"}]}')) === '{"contents":[1,2,{"a":"b"}]}', 'unrelated JSON untouched');

  if (BODY === 'mobile') {
    // ---- DOM level ----
    await tick(200);
    const hidden = (id) => d.getElementById(id).hasAttribute('data-ytao-noshort');
    ok(noShorts ? hidden('sh') && !hidden('i1') : !hidden('sh'), 'DOM sweep: Shorts card ' + (noShorts ? 'hidden' : 'visible'));
    ok(noShorts ? hidden('pv2') && !hidden('pv1') : !hidden('pv2'), 'DOM sweep: Shorts nav button ' + (noShorts ? 'hidden' : 'visible'));
    ok(noShorts ? hidden('chip') : !hidden('chip'), 'DOM sweep: Shorts chip');
    ok(noShorts ? hidden('stray') && !d.getElementById('desc').hasAttribute('data-ytao-noshort') : true, 'stray Shorts link hidden without hiding its paragraph');
    // late-added Shorts card (infinite scroll)
    const late = d.createElement('ytm-rich-item-renderer'); late.id = 'late'; late.innerHTML = '<a href="/shorts/latelate1">x</a>';
    d.getElementById('grid').appendChild(late);
    await tick(300);
    ok(noShorts ? hidden('late') : !hidden('late'), 'MutationObserver catches Shorts added while scrolling');
    // click interception
    d.getElementById('shlink').removeAttribute('data-ytao-noshort');
    const ev = new w.MouseEvent('click', { bubbles: true, cancelable: true });
    d.getElementById('shlink').dispatchEvent(ev);
    ok(noShorts ? ev.defaultPrevented : !ev.defaultPrevented, 'tapping a Shorts link ' + (noShorts ? 'is intercepted -> /watch' : 'is not intercepted'));
    const css = [...d.querySelectorAll('style')].map((s) => s.textContent).join('\n');
    ok(noShorts ? /ytm-reel-shelf-renderer/.test(css) : !/ytm-reel-shelf-renderer/.test(css), 'Shorts CSS ' + (noShorts ? 'present' : 'absent'));
  }

  // ---- Grid ----
  await tick(200);
  const gridAttr = root.getAttribute('data-ytao-grid');
  const pathIsFeed = new w.URL(URL0).pathname === '/' || /\/feed\/subscriptions|^\/@/.test(new w.URL(URL0).pathname);
  const scopeAll = (SETTINGS.gridScope || 'all') === 'all';
  const expectGrid = cols > 1 && (pathIsFeed || (scopeAll && /\/watch|\/results/.test(URL0)));
  ok(expectGrid ? gridAttr === String(cols) : gridAttr === null, 'grid attr = ' + gridAttr + ' (expected ' + (expectGrid ? cols : 'none') + ')');
  if (expectGrid && BODY === 'mobile') {
    ok(d.getElementById('grid').hasAttribute('data-ytao-gridp'), 'mobile: feed container detected as grid');
    ok(['i1', 'i2', 'i3'].every((id) => d.getElementById(id).hasAttribute('data-ytao-card')), 'mobile: video items marked as cards');
    ok(!d.getElementById('sec').hasAttribute('data-ytao-card') && !d.getElementById('cont').hasAttribute('data-ytao-card'), 'sections + loading spinner stay full-width');
    const cs2 = w.getComputedStyle(d.getElementById('grid'));
    ok(cs2.display === 'grid', 'computed display: ' + cs2.display);
  }
  if (expectGrid && BODY === 'desktop') {
    ok(d.querySelector('.outer').hasAttribute('data-ytao-gridp'), 'desktop: outer #contents is the grid');
    ok(d.getElementById('row1').hasAttribute('data-ytao-gridrow') && d.querySelector('#row1 .inner').hasAttribute('data-ytao-gridrow'), 'desktop: rows flattened (display: contents)');
    ok(!d.querySelector('#row1 .inner').hasAttribute('data-ytao-gridp'), 'desktop: rows are not separate grids');
  }

  ok((w.__menus || []).some((m) => /Feed columns/.test(m)) && (w.__menus || []).some((m) => /Shorts/.test(m)), 'menu has Shorts + columns commands');
  const errs = logs.filter((l) => /JSDOMERR|Error/.test(l) && !/navigation|Not implemented|Could not parse CSS/.test(l));
  ok(errs.length === 0, 'no unexpected errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(`== ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('HARNESS CRASH', e); process.exit(2); });
