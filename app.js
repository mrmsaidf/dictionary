/* قاموس محمد سعيد الناطق - reading design at /dictionary/new/ */
(function () {
  'use strict';
  var DATA = window.KGD_DATA || [];
  var BUNDLED = './data.js?v=' + (((document.querySelector && document.querySelector('meta[name=kgd-build]')) || {}).content || '');
  var bundledLoading = false, warmedFull = false, PACK_READY = false;

  // The full array is no longer a script tag on the page: the pack serves the
  // dictionary and the bundled file is only pulled in when the pack cannot.
  function loadBundled(done) {
    if (window.KGD_DATA && window.KGD_DATA.length) { DATA = window.KGD_DATA; if (done) done(); return; }
    if (bundledLoading) { if (done) done(); return; }
    bundledLoading = true;
    var s = document.createElement('script');
    s.src = BUNDLED;
    s.onload = function () { bundledLoading = false; PACK_READY = true; DATA = window.KGD_DATA || []; if (done) done(); render(); };
    s.onerror = function () { bundledLoading = false; if (done) done(); };
    document.head.appendChild(s);
  }

  // One quiet full copy for offline, only for someone actually using the
  // dictionary, and never on a connection that looks metered or slow.
  function warmFullData() {
    if (warmedFull) return;
    warmedFull = true;
    try {
      var c = navigator.connection;
      if (!c) return;                                   // no signal at all: do not download
      if (c.saveData) return;
      var et = String(c.effectiveType || '');
      if (et === 'slow-2g' || et === '2g' || et === '3g') return;
    } catch (e) { return; }
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ warm: BUNDLED });
      }
    } catch (e) {}
  }

  // ---- data pack: a small search index plus entry shards, bundled array as fallback
  var PACK = { base: '', version: '', index: null, words: [], buckets: {}, shards: {}, entries: {} };
  var PACK_KEY = 'kgd-active-pack';

  function packBase() {
    try {
      if (typeof window.KGD_PACK_BASE === 'string' && window.KGD_PACK_BASE) {
        return window.KGD_PACK_BASE.replace(/\/?$/, '/');
      }
    } catch (e) {}
    return './';
  }
  function activePack() {
    try { return window.localStorage.getItem(PACK_KEY) || ''; } catch (e) { return ''; }
  }
  function setActivePack(v) {
    try { window.localStorage.setItem(PACK_KEY, v); } catch (e) {}
  }
  function fetchText(url) {
    // a request that never settles would leave the page waiting forever
    var ctl = null;
    try { ctl = new AbortController(); } catch (e) {}
    var opts = { cache: 'no-store' };
    if (ctl) opts.signal = ctl.signal;
    var timer = ctl ? setTimeout(function () { try { ctl.abort(); } catch (e) {} }, 9000) : null;
    return fetch(url, opts).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok) throw new Error('http ' + r.status);
      return r.text();
    }, function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }
  function sha256Hex(text) {
    if (!(window.crypto && window.crypto.subtle)) return Promise.resolve(null);
    return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (h) {
      return Array.prototype.map.call(new Uint8Array(h), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    });
  }
  function bucketOf(w) {
    var c = String(w || '').charAt(0).toLowerCase();
    if (c >= 'a' && c <= 'z') return c;
    if (c >= '0' && c <= '9') return '0';
    return 'other';
  }
  function packFetch(rel) {
    var base = PACK.base || packBase();
    var url = base + rel;
    // Inside the shell the pack lives on disk under KGD_PACK_BASE: read it there and
    // never write a second copy. In the browser, Cache Storage holds the verified pack.
    if (PACK.base && PACK.base !== './') return fetchText(url);
    var cacheName = 'kgd-pack-' + (PACK.version || activePack());
    if (window.caches && cacheName !== 'kgd-pack-') {
      return window.caches.open(cacheName).then(function (c) {
        return c.match(url).then(function (hit) {
          if (hit) return hit.text();
          return fetchText(url).then(function (t) { c.put(url, new Response(t)); return t; });
        });
      }).catch(function () { return fetchText(url); });
    }
    return fetchText(url);
  }
  // Only the search index is fetched up front (about 128 KB gzipped); entry shards
  // arrive on demand and are kept in the same cache. The bundled array stays the
  // offline fallback, so no visitor has to download the whole pack to read a word.
  function downloadPack(man) {
    if (PACK.base && PACK.base !== './') return Promise.resolve();   // the shell owns the files
    if (!window.caches) return Promise.resolve();
    var cacheName = 'kgd-pack-' + man.packVersion;
    var f = man.files.index;
    return window.caches.open(cacheName).then(function (c) {
      return fetchText((PACK.base || './') + f.path).then(function (text) {
        return sha256Hex(text).then(function (h) {
          if (h && f.sha256 && h !== f.sha256) throw new Error('hash ' + f.path);
          return c.put((PACK.base || './') + f.path, new Response(text));
        });
      });
    });
  }
  function prunePacks(keep) {
    if (!window.caches || !window.caches.keys) return;
    window.caches.keys().then(function (ks) {
      ks.forEach(function (k) {
        if (k.indexOf('kgd-pack-') === 0 && k !== 'kgd-pack-' + keep) window.caches.delete(k);
      });
    }).catch(function () {});
  }
  var shardTries = {};
  function ensureShardFor(w, force) {
    var b = bucketOf(w);
    if (PACK.shards[b] === true) return;
    if (PACK.shards[b] === 'loading' && !force) return;
    var rel = PACK.buckets[b];
    if (!rel) return;
    PACK.shards[b] = 'loading';
    packFetch(rel).then(function (t) {
      JSON.parse(t).forEach(function (x) { PACK.entries[x.w] = x; });
      PACK.shards[b] = true;
      render();
    }).catch(function () {
      // one quiet retry, then leave it: pulling the whole array here would cost
      // the student several megabytes on mobile data for a single word
      packFetch(rel).then(function (t) {
        JSON.parse(t).forEach(function (x) { PACK.entries[x.w] = x; });
        PACK.shards[b] = true;
        render();
      }).catch(function () { PACK.shards[b] = false; render(); });
    });
  }
  function findEntry(w) {
    if (PACK.entries[w]) return PACK.entries[w];
    for (var i = 0; i < DATA.length; i += 1) { if (DATA[i].w === w) return DATA[i]; }
    return null;
  }
  function shellVersion() {
    try { return new URLSearchParams(location.search).get('v') || ''; } catch (e) { return ''; }
  }
  function verCmp(a, b) {
    var pa = String(a).split('.'), pb = String(b).split('.');
    for (var i = 0; i < 3; i += 1) {
      var x = parseInt(pa[i] || 0, 10), y = parseInt(pb[i] || 0, 10);
      if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
  }
  function packCapable() {
    try { return !!(window.caches && navigator.serviceWorker); } catch (e) { return false; }
  }
  function initPack() {
    PACK.base = packBase();
    var held = activePack();
    var attempt = 0;
    function tryPack() {
      attempt += 1;
      fetchText(PACK.base + 'pack/manifest.json?x=' + Date.now()).then(function (t) {
      var man = JSON.parse(t);
      if (!man || man.format !== 'kgdict-pack/1' || !man.files || !man.files.index) return null;
      // An older shell cannot store a pack, so give it the old single-file page
      // instead of a page that would be blank the moment it goes offline.
      if (!packCapable()) { loadBundled(null); return null; }
      var sv = shellVersion();
      if (sv && man.minShell && verCmp(sv, man.minShell) < 0) { loadBundled(null); return null; }
      PACK.version = man.packVersion || '';
      var work = held === PACK.version ? Promise.resolve() : downloadPack(man);
      return work.then(function () {
        return packFetch(man.files.index.path).then(function (idx) {
          var j = JSON.parse(idx);
          PACK.buckets = j.buckets || {};
          var ipaArr = String(j.ipas || '').split('\n');
          PACK.words = String(j.words || '').split('\n').filter(Boolean).map(function (line, idx) {
            var k = line.indexOf('\t');
            return { w: line.slice(0, k), ar: line.slice(k + 1), ipa: ipaArr[idx] || '' };
          });
          PACK.index = j;
          PACK.altHead = {};
          String(j.alts || '').split('\n').filter(Boolean).forEach(function (line) {
            var k = line.indexOf('\t');
            if (k > 0) PACK.altHead[line.slice(0, k).toLowerCase()] = line.slice(k + 1);
          });
          PACK.arHead = {};
          String(j.arheads || '').split('\n').filter(Boolean).forEach(function (line) {
            var k = line.indexOf('\t');
            if (k > 0) PACK.arHead[line.slice(0, k)] = line.slice(k + 1);
          });
          PACK.byWord = {};
          PACK.words.forEach(function (x) { PACK.byWord[x.w] = x; });
          WOD_POOL = null;
          PACK_READY = true;
          render();
          if (held !== PACK.version) { setActivePack(PACK.version); prunePacks(PACK.version); }
        });
      });
      }).catch(function () {
        // a slow or dropped first request must not send the student into a
        // several-megabyte download: retry the small index first
        if (attempt < 3) setTimeout(tryPack, 900 * attempt);
        else loadBundled(null);
      });
    }
    tryPack();
  }

  var POS = { n: 'noun', v: 'verb', adj: 'adjective', adv: 'adverb', prep: 'preposition', conj: 'conjunction', pron: 'pronoun', phr: 'phrase' };
  var DOM = { teaching: 'تعليم', translation: 'ترجمة', search: 'بحث', science: 'علم', business: 'أعمال', law: 'قانون', medicine: 'طب', tech: 'تقنية' };
  var SAVE_KEY = 'kgd-saved-words';

  var state = { q: '', mode: 'all', tab: 'all', open: '', view: 'dict', speaking: '', hist: [], typed: '' };

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function norm(s) { return String(s || '').toLowerCase().trim(); }
  function normAr(s) {
    return String(s || '')
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').trim();
  }

  // An Arabic word typed into the address bar opens the entry it glosses. The
  // note under the headword says which English word they landed on, so the
  // student is never silently moved to a different word.
  function hasArabic(s) { return /[\u0600-\u06FF]/.test(String(s || '')); }
  function arHeadFor(q) {
    if (!hasArabic(q)) return null;
    var t = normAr(q);
    if (!t) return null;
    if (PACK.arHead && PACK.arHead[t] && PACK.byWord && PACK.byWord[PACK.arHead[t]]) return PACK.arHead[t];
    var exact = null, loose = null, looseCount = 0;
    for (var i = 0; i < PACK.words.length; i += 1) {
      var it = PACK.words[i], a = normAr(it.ar || '');
      if (!a) continue;
      if (a === t) { if (!exact) exact = it.w; }
      else if (t.length > 2 && a.indexOf(t) !== -1) { looseCount += 1; if (!loose) loose = it.w; }
    }
    return exact || (looseCount === 1 ? loose : null);
  }
  function arNoteFor(q, target) {
    if (!target || !hasArabic(q)) return '';
    var it = PACK.byWord && PACK.byWord[target];
    if (!it) return '';
    var t = normAr(q), a = normAr(it.ar || '');
    if (!a || (a !== t && a.indexOf(t) === -1)) return '';
    return '<p class="inflnote">«' + esc(String(q).trim()) + '» بتفتح على الكلمة الإنجليزية «' + esc(target) + '»</p>';
  }

  function saved() {
    try { var raw = localStorage.getItem(SAVE_KEY); var arr = raw ? JSON.parse(raw) : []; return Array.isArray(arr) ? arr : []; } catch (e) { return []; }
  }
  function saveList(arr) { try { localStorage.setItem(SAVE_KEY, JSON.stringify(arr)); } catch (e) {} }
  function isSaved(w) { return saved().indexOf(w) !== -1; }
  function toggleSaved(w) {
    var arr = saved(), i = arr.indexOf(w);
    if (i === -1) arr.unshift(w); else arr.splice(i, 1);
    saveList(arr); return i === -1;
  }

  var synth = window.speechSynthesis;
  function speak(text, accent) {
    if (!synth) return;
    try { synth.cancel(); } catch (e) {}
    var u = new SpeechSynthesisUtterance(text);
    u.lang = accent === 'uk' ? 'en-GB' : 'en-US';
    u.rate = 0.95;
    var voices = synth.getVoices() || [];
    for (var i = 0; i < voices.length; i += 1) {
      if (norm(voices[i].lang).indexOf(accent === 'uk' ? 'en-gb' : 'en-us') === 0) { u.voice = voices[i]; break; }
    }
    state.speaking = text;
    paintSpeaking();
    u.onend = u.onerror = function () { state.speaking = ''; paintSpeaking(); };
    synth.speak(u);
  }
  function paintSpeaking() {
    var all = document.querySelectorAll('[data-speak]');
    for (var i = 0; i < all.length; i += 1) {
      all[i].classList.toggle('on', all[i].getAttribute('data-speak') === state.speaking);
    }
  }

  // Small edit distance with an early cap, used only for the close-match list.
  function editDist(a, b, cap) {
    if (a === b) return 0;
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > cap) return cap + 1;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= lb; j += 1) prev[j] = j;
    for (i = 1; i <= la; i += 1) {
      cur[0] = i;
      var best = cur[0];
      for (j = 1; j <= lb; j += 1) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (cur[j] < best) best = cur[j];
      }
      if (best > cap) return cap + 1;
      var tmp = prev; prev = cur; cur = tmp;
    }
    return prev[lb] > cap ? cap + 1 : prev[lb];
  }

  // Inflected forms a student meets in the books: they must land on the headword
  // with a visible note, never a silent redirect.
  var IRREG = {
    went: 'go', gone: 'go', goes: 'go', going: 'go',
    was: 'be', were: 'be', been: 'be', am: 'be', is: 'be', are: 'be',
    had: 'have', has: 'have', having: 'have',
    did: 'do', done: 'do', does: 'do',
    said: 'say', made: 'make', took: 'take', taken: 'take',
    came: 'come', saw: 'see', seen: 'see', knew: 'know', known: 'know',
    got: 'get', gotten: 'get', gave: 'give', given: 'give',
    found: 'find', thought: 'think', told: 'tell', became: 'become',
    left: 'leave', felt: 'feel', brought: 'bring', began: 'begin', begun: 'begin',
    kept: 'keep', held: 'hold', wrote: 'write', written: 'write',
    stood: 'stand', heard: 'hear', let: 'let', meant: 'mean', met: 'meet',
    ran: 'run', paid: 'pay', sat: 'sit', spoke: 'speak', spoken: 'speak',
    lay: 'lie', led: 'lead', grew: 'grow', grown: 'grow', lost: 'lose',
    fell: 'fall', fallen: 'fall', sent: 'send', built: 'build', understood: 'understand',
    drew: 'draw', drawn: 'draw', broke: 'break', broken: 'break', spent: 'spend',
    cut: 'cut', rose: 'rise', risen: 'rise', drove: 'drive', driven: 'drive',
    bought: 'buy', wore: 'wear', worn: 'wear', chose: 'choose', chosen: 'choose',
    ate: 'eat', eaten: 'eat', forgot: 'forget', forgotten: 'forget',
    taught: 'teach', caught: 'catch', threw: 'throw', thrown: 'throw',
    slept: 'sleep', flew: 'fly', flown: 'fly', won: 'win', sold: 'sell',
    children: 'child', men: 'man', women: 'woman', people: 'person',
    feet: 'foot', teeth: 'tooth', mice: 'mouse', geese: 'goose',
    better: 'good', best: 'good', worse: 'bad', worst: 'bad',
    more: 'much', most: 'much', less: 'little', least: 'little',
    further: 'far', furthest: 'far', farther: 'far', farthest: 'far'
  };
  var INFLECT_KIND = {
    went: 'past', was: 'past', were: 'past', had: 'past', did: 'past', said: 'past',
    made: 'past', took: 'past', came: 'past', saw: 'past', knew: 'past', got: 'past',
    gave: 'past', found: 'past', thought: 'past', told: 'past', became: 'past', left: 'past',
    felt: 'past', brought: 'past', began: 'past', kept: 'past', held: 'past', wrote: 'past',
    stood: 'past', heard: 'past', meant: 'past', ran: 'past', paid: 'past', sat: 'past',
    spoke: 'past', lay: 'past', led: 'past', grew: 'past', lost: 'past', fell: 'past',
    sent: 'past', built: 'past', understood: 'past', drew: 'past', broke: 'past', spent: 'past',
    rose: 'past', drove: 'past', bought: 'past', wore: 'past', chose: 'past', ate: 'past',
    forgot: 'past', taught: 'past', caught: 'past', threw: 'past', slept: 'past', flew: 'past',
    won: 'past', sold: 'past',
    gone: 'pp', been: 'pp', done: 'pp', taken: 'pp', seen: 'pp', known: 'pp',
    gotten: 'pp', given: 'pp', begun: 'pp', written: 'pp', spoken: 'pp', grown: 'pp',
    fallen: 'pp', drawn: 'pp', broken: 'pp', risen: 'pp', driven: 'pp', worn: 'pp',
    chosen: 'pp', eaten: 'pp', forgotten: 'pp', thrown: 'pp', flown: 'pp',
    children: 'plural', men: 'plural', women: 'plural', people: 'plural', feet: 'plural', teeth: 'plural',
    mice: 'plural', geese: 'plural',
    better: 'comparative', worse: 'comparative', more: 'comparative', less: 'comparative', further: 'comparative', farther: 'comparative',
    best: 'superlative', worst: 'superlative', most: 'superlative', least: 'superlative', furthest: 'superlative', farthest: 'superlative',
    let: 'past', cut: 'past', met: 'past', put: 'past'
  };

  // Try the usual English endings when the word is not in the dictionary itself.
  function inflectOf(q) {
    var w = norm(q);
    if (!w || w.indexOf(' ') !== -1) return null;
    if (IRREG[w]) return { head: IRREG[w] };
    var tries = [];
    if (/ies$/.test(w)) tries.push(w.slice(0, -3) + 'y');
    if (/es$/.test(w)) tries.push(w.slice(0, -2));
    if (/s$/.test(w) && !/ss$/.test(w)) tries.push(w.slice(0, -1));
    if (/ied$/.test(w)) tries.push(w.slice(0, -3) + 'y');
    if (/ed$/.test(w)) { tries.push(w.slice(0, -2)); tries.push(w.slice(0, -1)); }
    if (/ing$/.test(w)) { tries.push(w.slice(0, -3)); tries.push(w.slice(0, -3) + 'e'); }
    if (/er$/.test(w)) { tries.push(w.slice(0, -2)); tries.push(w.slice(0, -1)); }
    if (/est$/.test(w)) { tries.push(w.slice(0, -3)); tries.push(w.slice(0, -2)); }
    var base = w.replace(/(.)\1$/, '$1');
    if (base !== w) { tries.push(base); tries.push(base + 'e'); }
    for (var i = 0; i < tries.length; i += 1) {
      var t = tries[i];
      if (t.length < 2 || t === w) continue;
      if (hasWord(t)) return { head: t };
    }
    return null;
  }
  function hasWord(w) {
    if (PACK.byWord && PACK.byWord[w]) return true;
    for (var i = 0; i < PACK.words.length; i += 1) { if (PACK.words[i].w === w) return true; }
    return !!(BY && BY[w]);
  }
  function variantNoteFor(q, target) {
    var t = norm(q);
    if (!t || !target) return '';
    if (PACK.altHead && PACK.altHead[t] && norm(target) === norm(PACK.altHead[t])) {
      return '<p class="inflnote">«' + esc(String(q).trim()) + '» تُكتب كذلك «' + esc(target) + '»</p>';
    }
    return '';
  }
  function inflectNoteFor(q, target) {
    var t = norm(q);
    if (!t || !target) return '';
    var hit = inflectOf(t);
    if (!hit || norm(target) !== hit.head) return '';
    var head = hit.head, kind = INFLECT_KIND[t] || '';
    var label = kind === 'plural' ? 'جمع «' + head + '»'
      : kind === 'past' ? 'ماضي «' + head + '»'
      : kind === 'pp' ? 'اسم المفعول من «' + head + '»'
      : kind === 'comparative' || kind === 'superlative' ? 'صيغة تفضيل من «' + head + '»'
      : 'صيغة مشتقة من «' + head + '»';
    return '<p class="inflnote">«' + esc(String(q).trim()) + '» ' + label + '</p>';
  }

  function packResults() {
    var q = state.q.trim();
    if (!q) return [];
    var en = norm(q), ar = normAr(q), out = [];
    for (var i = 0; i < PACK.words.length; i += 1) {
      var it = PACK.words[i], w = norm(it.w), score = 0;
      if (w === en) score = 100;
      else if (w.indexOf(en) === 0) score = 80;
      else if (w.indexOf(en) !== -1) score = 60;
      if (!score && ar.length > 1) {
        var a = normAr(it.ar || '');
        if (a === ar) score = 95;
        else if (a.indexOf(ar) !== -1) score = 55;
      }
      if (score) out.push({ e: { w: it.w, ar: it.ar, ipa: it.ipa }, s: score });
    }
    if (!out.length || norm(out[0].e.w) !== en) {
      var inf = inflectOf(en);
      if (inf && hasWord(inf.head)) {
        for (var m = 0; m < PACK.words.length; m += 1) {
          if (PACK.words[m].w === inf.head) { out.unshift({ e: { w: inf.head, ar: PACK.words[m].ar, ipa: PACK.words[m].ipa }, s: 99 }); break; }
        }
      }
    }
    // a British or other variant spelling lands on the headword it belongs to
    if (!out.length && PACK.altHead && PACK.altHead[en]) {
      var hw = PACK.altHead[en];
      for (var q2 = 0; q2 < PACK.words.length; q2 += 1) {
        if (PACK.words[q2].w === hw) { out.push({ e: { w: hw, ar: PACK.words[q2].ar, ipa: PACK.words[q2].ipa }, s: 99 }); break; }
      }
    }
    // a one-letter slip should still find the word
    if (!out.length && en.length > 2) {
      var cap2 = en.length > 6 ? 2 : 1;
      for (var t3 = 0; t3 < PACK.words.length; t3 += 1) {
        var cw2 = norm(PACK.words[t3].w);
        if (Math.abs(cw2.length - en.length) > 2) continue;
        if (cw2.charAt(0) !== en.charAt(0)) continue;
        var d3 = editDist(en, cw2, cap2);
        if (d3 > 0 && d3 <= cap2) out.push({ e: { w: PACK.words[t3].w, ar: PACK.words[t3].ar, ipa: PACK.words[t3].ipa }, s: 40 - d3 * 10 });
      }
    }
    out.sort(function (x, y) { return y.s - x.s || (x.e.w < y.e.w ? -1 : 1); });
    return out.map(function (o) { return o.e; });
  }

  function results() {
    if (PACK.words.length) return packResults();
    var q = state.q.trim();
    if (!q) return [];
    var en = norm(q), ar = normAr(q), out = [];
    for (var i = 0; i < DATA.length; i += 1) {
      var e = DATA[i], score = 0;
      var w = norm(e.w);
      if (w === en) score = 100;
      else if (w.indexOf(en) === 0) score = 80;
      else if (w.indexOf(' ' + en) !== -1 || w.indexOf(en) !== -1) score = 60;
      if (!score && ar.length > 1) {
        var a = normAr(e.ar);
        if (a === ar) score = 95;
        else if (a.indexOf(ar) !== -1) score = 55;
        else if (e.sen) {
          for (var s = 0; s < e.sen.length; s += 1) {
            if (normAr(e.sen[s].ar).indexOf(ar) !== -1) { score = 50; break; }
          }
        }
      }
      if (score) out.push({ e: e, s: score });
    }
    // Close matches: only when the typed word did not already give a full list.
    if (out.length < 6 && en.length > 2) {
      var near = [];
      for (var j = 0; j < DATA.length; j += 1) {
        var c = DATA[j], cw = norm(c.w);
        if (Math.abs(cw.length - en.length) > 2) continue;
        if (cw.charAt(0) !== en.charAt(0)) continue;
        var d = editDist(en, cw, 2);
        if (d > 0 && d <= (en.length > 6 ? 2 : 1)) near.push({ e: c, s: 40 - d * 10, d: d });
      }
      near.sort(function (x, y) { return x.d - y.d || (x.e.w < y.e.w ? -1 : 1); });
      for (var k = 0; k < near.length && out.length < 12; k += 1) out.push(near[k]);
    }
    if (!out.length && en.length > 2) {
      var cap = en.length > 6 ? 2 : 1;
      for (var t2 = 0; t2 < PACK.words.length; t2 += 1) {
        var cw = norm(PACK.words[t2].w);
        if (Math.abs(cw.length - en.length) > 2) continue;
        if (cw.charAt(0) !== en.charAt(0)) continue;
        var d2 = editDist(en, cw, cap);
        if (d2 > 0 && d2 <= cap) out.push({ e: { w: PACK.words[t2].w, ar: PACK.words[t2].ar }, s: 40 - d2 * 10 });
      }
    }
    out.sort(function (x, y) { return y.s - x.s || (x.e.w < y.e.w ? -1 : 1); });
    return out.map(function (o) { return o.e; });
  }

  var BY = {}, WMAP = {};
  (function () {
    for (var i = 0; i < DATA.length; i += 1) {
      var k = DATA[i].w;
      if (!BY[k]) BY[k] = DATA[i];
      var low = k.toLowerCase();
      if (!WMAP[low]) WMAP[low] = k;
    }
  })();

  function has(w) { return !!(w && BY[w]); }

  // A word inside a definition or an example: tappable only when the dictionary
  // has it, so nothing on the page invites a dead end.
  function tapWords(text, self) {
    var src = String(text || ''), out = '', i = 0, m;
    var re = /[A-Za-z][A-Za-z'\u2019-]*/g;
    while ((m = re.exec(src))) {
      out += esc(src.slice(i, m.index));
      var raw = m[0], low = raw.toLowerCase();
      var hit = WMAP[low];
      if (hit && raw.length >= 3 && low !== String(self || '').toLowerCase()) {
        out += '<button type="button" class="tw" data-open="' + esc(hit) + '">' + esc(raw) + '</button>';
      } else {
        out += esc(raw);
      }
      i = m.index + raw.length;
    }
    out += esc(src.slice(i));
    return out;
  }

  // A chip that always invites a tap: if the phrase itself has an entry it opens
  // that, otherwise its words are tapped one by one.
  function tapChip(text, self) {
    var t = String(text || '').trim();
    if (!t) return '';
    if (has(t)) return '<button type="button" class="tapchip" data-open="' + esc(t) + '">' + esc(t) + '</button>';
    if (t.indexOf(' ') === -1) return '<button type="button" class="tapchip miss" data-open="' + esc(t) + '">' + esc(t) + '</button>';
    return '<span class="phrase">' + tapWords(t, self) + '</span>';
  }

  function copyText(word, ar, ex, exAr) {
    var lines = [String(word || '') + ' - ' + String(ar || '')];
    if (ex) lines.push(String(ex));
    if (exAr) lines.push(String(exAr));
    return lines.join('\n');
  }
  function copyToClipboard(text, btn) {
    var done = function () {
      if (!btn) return;
      var old = btn.textContent;
      btn.textContent = 'تم النسخ';
      btn.classList.add('ok');
      setTimeout(function () { btn.textContent = old; btn.classList.remove('ok'); }, 1600);
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(function () { legacyCopy(text, done); });
        return;
      }
    } catch (e) {}
    legacyCopy(text, done);
  }
  function legacyCopy(text, done) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      done();
    } catch (e) {}
  }

  function senseBlock(e) {
    var out = '';
    if (e.sen && e.sen.length) {
      e.sen.forEach(function (s, idx) {
        out += '<div class="sense">';
        out += '<div class="snum">' + (idx + 1) + '</div>';
        out += '<div class="armean"><b>' + esc(s.ar) + '</b><span class="pos">' + esc(POS[s.p] || s.p || '') + '</span></div>';
        out += '<div class="gloss">(' + tapWords(s.def, e.w) + ')</div>';
        if (s.ex) out += '<div class="exrow"><span class="ex">' + tapWords(s.ex, e.w) + '</span><span class="exar">' + esc(s.exAr || '') + '</span></div>';
        out += '<button type="button" class="copybtn" data-copy="' + esc(copyText(e.w, s.ar, s.ex, s.exAr)) + '">انسخ المعنى</button>';
        out += '</div>';
      });
    } else {
      out += '<div class="sense"><div class="snum">1</div>';
      out += '<div class="armean"><b>' + esc(e.ar) + '</b><span class="pos">' + esc(POS[e.p] || e.p || '') + '</span></div>';
      out += '<div class="gloss">(' + tapWords(e.def, e.w) + ')</div>';
      if (e.ex && e.ex[0]) out += '<div class="exrow"><span class="ex">' + tapWords(e.ex[0], e.w) + '</span></div>';
      out += '</div>';
    }
    return out;
  }

  // The left rail: the word itself, its two audio buttons, copy, save and two jumps.
  function railHTML(e) {
    var ex = (e.sen && e.sen[0] && e.sen[0].ex) || (e.ex && e.ex[0]) || '';
    var exAr = (e.sen && e.sen[0] && e.sen[0].exAr) || '';
    var ar = (e.sen && e.sen[0] && e.sen[0].ar) || e.ar || '';
    var out = '<p class="railw" dir="ltr">' + esc(e.w) + '</p>';
    if (e.ipa) out += '<p class="railipa" dir="ltr">' + esc(e.ipa) + '</p>';
    out += '<div class="railspk">';
    out += '<button class="spk" data-speak="' + esc(e.w) + '" data-accent="us"><i>US</i>' + iconSpeaker() + '</button>';
    out += '<button class="spk" data-speak="' + esc(e.w) + '" data-accent="uk"><i>UK</i>' + iconSpeaker() + '</button>';
    out += '</div>';
    out += '<button type="button" class="railbtn" data-copy="' + esc(copyText(e.w, ar, ex, exAr)) + '">انسخ المعنى</button>';
    out += '<button type="button" class="railbtn" data-save="' + esc(e.w) + '">' + (isSaved(e.w) ? 'امسح من المحفوظة' : 'احفظ الكلمة') + '</button>';
    if (e.syn && e.syn.length) out += '<button type="button" class="railjump" data-jump="b-syn">المرادفات</button>';
    if (e.ant && e.ant.length) out += '<button type="button" class="railjump" data-jump="b-ant">المضادات</button>';
    return out;
  }

  function entryHTML(e) {
    var tab = state.tab;
    // On a wide screen the rail carries the headword, the transcription and the jump
    // controls, so the folds in the card show their content rather than their own control.
    var wide = false;
    try { wide = window.matchMedia('(min-width:900px)').matches; } catch (err) {}
    var openattr = wide ? ' open' : '';
    var out = '<div class="pronrow"><span class="ipa">' + esc(e.ipa || '') + '</span><span class="speakers">';
    out += '<button class="spk" data-speak="' + esc(e.w) + '" data-accent="us"><i>US</i>' + iconSpeaker() + '</button>';
    out += '<button class="spk" data-speak="' + esc(e.w) + '" data-accent="uk"><i>UK</i>' + iconSpeaker() + '</button>';
    out += '</span></div>';
    if (e.dom || e.k) {
      out += '<div class="chiprow">';
      if (e.dom && DOM[e.dom]) out += '<span class="chip">' + esc(DOM[e.dom]) + '</span>';
      if (e.k === 'phr') out += '<span class="chip">تعبير</span>';
      if (e.k === 'name') out += '<span class="chip">اسم علم</span>';
      out += '</div>';
    }
    if (tab === 'all' || tab === 'definition') out += senseBlock(e);

    if (tab === 'all' || tab === 'definition') {
      if (e.nt && (e.nt.pat || e.nt.err || e.nt.reg)) {
        out += '<div class="block"><h3>Usage</h3>';
        if (e.nt.pat) out += '<div class="kv"><span class="lbl">التركيب</span><span class="en">' + esc(e.nt.pat) + '</span></div>';
        if (e.nt.err) out += '<div class="kv"><span class="lbl">خطأ شائع</span><span class="arl">' + esc(e.nt.err) + '</span></div>';
        if (e.nt.reg) out += '<div class="kv"><span class="lbl">المستوى</span><span class="arl">' + esc(e.nt.reg) + '</span></div>';
        out += '</div>';
      }
      if (e.reg) out += '<div class="block"><h3>Register</h3><div class="kv"><span class="arl">' + esc(e.reg) + '</span></div></div>';
      if (e.col && e.col.length) {
        out += '<div class="block"><h3>Collocations</h3>';
        e.col.forEach(function (c) { out += '<div class="kv"><span class="en">' + tapChip(c.p, e.w) + '</span><span class="arl">' + esc(c.ar || '') + '</span></div>'; });
        out += '</div>';
      }
      if (e.nsd && e.nsd.length) {
        out += '<div class="block"><h3>الفرق عن المرادف</h3>';
        e.nsd.forEach(function (c) { out += '<div class="kv"><span class="en">' + tapChip(c.p, e.w) + '</span><span class="arl">' + esc(c.ar || '') + '</span></div>'; });
        out += '</div>';
      }
      if (e.pre && e.pre.length) {
        out += '<div class="block"><h3>Prepositions</h3>';
        e.pre.forEach(function (c) { out += '<div class="kv"><span class="en">' + tapChip(c.p, e.w) + '</span><span class="arl">' + esc(c.ar || '') + '</span></div>'; });
        out += '</div>';
      }
      if (e.der && e.der.length) out += '<div class="block"><h3>Derived</h3><div class="kv"><span class="en">' + e.der.map(function (d) { return tapChip(d, e.w); }).join('<span class="sep">, </span>') + '</span></div></div>';
    }
    if (tab === 'all' || tab === 'synonyms') {
      if (e.syn && e.syn.length) out += '<details class="block fold" id="b-syn"' + openattr + '><summary>Synonyms</summary><div class="kv"><span class="en">' + e.syn.map(function (d) { return tapChip(d, e.w); }).join('<span class="sep">, </span>') + '</span></div></details>';
      if (e.ant && e.ant.length) out += '<details class="block fold" id="b-ant"' + openattr + '><summary>Antonyms</summary><div class="kv"><span class="en">' + e.ant.map(function (d) { return tapChip(d, e.w); }).join('<span class="sep">, </span>') + '</span></div></details>';
    }
    if (tab === 'all' || tab === 'examples') {
      // A sentence already printed under a sense is not printed again here: every
      // example appears once per screen, and the block goes when nothing is left.
      var shown = {};
      if (tab !== 'examples') {
        if (e.sen && e.sen.length) e.sen.forEach(function (sn) { if (sn.ex) shown[exKey(sn.ex)] = 1; });
        else if (e.ex && e.ex[0]) shown[exKey(e.ex[0])] = 1;
      }
      var left = [];
      if (e.sen && e.sen.length) {
        e.sen.forEach(function (sn) {
          if (!sn.ex) return;
          var k = exKey(sn.ex);
          if (shown[k]) return;
          shown[k] = 1;
          left.push({ ex: sn.ex, exAr: sn.exAr });
        });
      } else {
        (e.ex || []).forEach(function (s) {
          var k = exKey(s);
          if (shown[k]) return;
          shown[k] = 1;
          left.push({ ex: s });
        });
      }
      if (left.length) {
        out += '<div class="block"><h3>Examples</h3>';
        left.forEach(function (sn) {
          out += '<div class="kv exline"><span class="ex">' + tapWords(sn.ex, e.w) + '</span>';
          if (sn.exAr) out += '<span class="arl">' + esc(sn.exAr) + '</span>';
          out += '</div>';
        });
        out += '</div>';
      }
    }
    out += '<p class="credit">المصادر: ويكشنري (CC BY-SA) · Tatoeba (CC BY)</p>';
    return out;
  }

  function exKey(s) {
    return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function iconSpeaker() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 9.5h3.2L12 5.6v12.8L7.2 14.5H4z" fill="currentColor" stroke="none"/><path d="M15.2 8.6a4.4 4.4 0 010 6.8M17.6 6.2a7.6 7.6 0 010 11.6"/></svg>';
  }

  function renderSaved() {
    var list = saved();
    var html = '<div class="card"><div class="savedbar"><h2>الكلمات المحفوظة</h2><button type="button" data-act="close-saved">رجوع</button></div>';
    if (!list.length) {
      html += '<p class="empty">لا توجد كلمات محفوظة. اضغط النجمة بجوار أي كلمة لحفظها هنا.</p>';
    } else {
      list.forEach(function (w) {
        var e = null;
        for (var i = 0; i < DATA.length; i += 1) { if (DATA[i].w === w) { e = DATA[i]; break; } }
        if (!e && PACK.byWord) e = PACK.byWord[w] || null;
        if (!e) return;
        html += '<div class="sitem"><span class="w">' + esc(e.w) + '</span><span class="a">' + esc(e.ar) + '</span>';
        html += '<button class="open" type="button" data-open="' + esc(e.w) + '">افتح</button>';
        html += '<button class="rm" type="button" data-remove="' + esc(e.w) + '">امسح</button></div>';
      });
    }
    html += '</div>';
    return html;
  }

  // كلمة اليوم: picked from the dictionary by the local date, so it changes by
  // itself every day with no build and no network call.
  var WOD_POOL = null;
  function wodPool() {
    if (WOD_POOL) return WOD_POOL;
    var out = [];
    if (!DATA.length && PACK.words.length) {
      for (var k = 0; k < PACK.words.length; k += 1) {
        var p = PACK.words[k];
        if (!p.w || !p.ar || p.w.length < 3 || p.w.indexOf(' ') !== -1) continue;
        out.push({ w: p.w, ar: p.ar, ex: '' });
      }
      WOD_POOL = out.length ? out : null;
      return WOD_POOL;
    }
    for (var i = 0; i < DATA.length; i += 1) {
      var e = DATA[i];
      if (!e.def || !e.ar) continue;
      if (e.w.length < 3 || e.w.indexOf(' ') !== -1) continue;
      var ex = (e.sen && e.sen[0] && e.sen[0].ex) || (e.ex && e.ex[0]) || '';
      if (!ex) continue;
      out.push({ w: e.w, ar: e.ar, ex: ex });
    }
    WOD_POOL = out.length ? out : null;
    return WOD_POOL;
  }
  function wordOfDay() {
    var pool = wodPool();
    if (!pool) return null;
    var d = new Date();
    var key = '' + d.getFullYear() + (d.getMonth() + 1) + d.getDate();
    var h = 0;
    for (var i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) % 100003;
    return pool[h % pool.length];
  }
  // what this student actually looks up, kept on the device only
  var HITS_KEY = 'kgd-hits';
  var STARTER = ['go', 'take', 'make', 'get', 'give', 'come', 'see', 'think', 'know', 'say', 'work', 'help'];
  function hitsMap() {
    try { return JSON.parse(window.localStorage.getItem(HITS_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function rememberHit(w) {
    var k = String(w || '').trim();
    if (!k) return;
    try {
      var m = hitsMap();
      m[k] = (m[k] || 0) + 1;
      var keys = Object.keys(m);
      if (keys.length > 120) {
        keys.sort(function (a, b) { return m[a] - m[b]; });
        for (var i = 0; i < keys.length - 120; i += 1) delete m[keys[i]];
      }
      window.localStorage.setItem(HITS_KEY, JSON.stringify(m));
    } catch (e) {}
  }
  function topWords() {
    var m = hitsMap();
    var rows = Object.keys(m).map(function (k) { return { w: k, n: m[k] }; });
    rows.sort(function (a, b) { return b.n - a.n; });
    rows = rows.slice(0, 8);
    var seen = {};
    rows.forEach(function (r) { seen[r.w] = 1; });
    for (var i = 0; i < STARTER.length && rows.length < 6; i += 1) {
      var w = STARTER[i];
      if (seen[w]) continue;
      if (PACK.byWord && !PACK.byWord[w]) continue;
      seen[w] = 1;
      rows.push({ w: w, n: 0 });
    }
    return rows;
  }
  function topHTML() {
    var rows = topWords();
    if (!rows.length) return '';
    var out = '<p class="toplbl">الأكثر بحثًا</p><div class="toprow">';
    rows.forEach(function (r) { out += '<button type="button" class="tapchip" data-open="' + esc(r.w) + '">' + esc(r.w) + '</button>'; });
    out += '</div>';
    return out;
  }

  var RECENT_KEY = 'kgd-recent';
  function recentList() {
    try {
      var raw = window.localStorage.getItem(RECENT_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return arr && arr.length ? arr : [];
    } catch (e) { return []; }
  }
  function remember(word) {
    var w = String(word || '').trim();
    if (!w) return;
    try {
      var list = recentList().filter(function (x) { return String(x).toLowerCase() !== w.toLowerCase(); });
      list.unshift(w);
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 6)));
    } catch (e) {}
  }
  function recentHTML() {
    var list = recentList();
    if (!list.length) return '';
    var out = '<p class="recentlbl">آخر اللي بحثت عنه</p><div class="recentrow">';
    for (var i = 0; i < list.length; i += 1) {
      out += '<button type="button" class="tapchip" data-open="' + esc(list[i]) + '">' + esc(list[i]) + '</button>';
    }
    out += '</div>';
    return out;
  }

  function savedWordsHTML() {
    var list = saved();
    if (!list.length) return '';
    var out = '<p class="recentlbl">الكلمات المحفوظة</p><div class="recentrow">';
    for (var i = 0; i < list.length && i < 8; i += 1) {
      out += '<button type="button" class="tapchip" data-open="' + esc(list[i]) + '">' + esc(list[i]) + '</button>';
    }
    out += '</div>';
    return out;
  }
  var LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');
  function lettersHTML() {
    var out = '<p class="recentlbl">اتصفح بالحروف</p><div class="recentrow letterrow">';
    for (var i = 0; i < LETTERS.length; i += 1) {
      out += '<button type="button" class="tapchip letterchip" data-letter="' + LETTERS[i] + '">' + LETTERS[i].toUpperCase() + '</button>';
    }
    out += '</div>';
    return out;
  }
  // A letter opens a plain alphabetical list of the words under it, so the strip
  // is a way into the dictionary and never a dead end.
  function browseRows(letter, limit) {
    var want = String(letter || '').toLowerCase(), out = [];
    for (var i = 0; i < PACK.words.length; i += 1) {
      var it = PACK.words[i];
      if (String(it.w).charAt(0).toLowerCase() !== want) continue;
      out.push(it);
    }
    out.sort(function (a, b) { return a.w.toLowerCase() < b.w.toLowerCase() ? -1 : a.w.toLowerCase() > b.w.toLowerCase() ? 1 : 0; });
    return { rows: out.slice(0, limit), total: out.length };
  }
  function browseHTML() {
    var letter = state.letter || 'a';
    var limit = state.browseCount || 120;
    var got = browseRows(letter, limit);
    var out = '<div class="card"><p class="recentlbl">حرف ' + esc(letter.toUpperCase()) + '</p>';
    if (!got.total) {
      out += '<p class="empty">مفيش كلمات بحرف ' + esc(letter.toUpperCase()) + ' لسه.</p></div>';
      return out;
    }
    got.rows.forEach(function (it) {
      out += '<div class="rowline" data-open="' + esc(it.w) + '"><span class="w">' + esc(it.w) + '</span><span class="a">' + esc(it.ar) + '</span>' +
        (it.ipa ? '<span class="d" dir="ltr">' + esc(it.ipa) + '</span>' : '') + '</div>';
    });
    if (got.total > got.rows.length) {
      out += '<p class="reportinline"><button type="button" class="replink" data-act="more-letter">المزيد</button></p>';
    }
    out += '</div>';
    return out;
  }

  function wordOfDayHTML() {
    var e = wordOfDay();
    if (!e) return '<p class="empty">اكتب كلمة بالإنجليزية أو بالعربية في الصندوق أعلاه.</p>';
    var out = '<p class="wodlabel">كلمة اليوم</p>';
    out += '<div class="wodrow"><button type="button" class="tapchip wodw" data-open="' + esc(e.w) + '">' + esc(e.w) + '</button>';
    out += '<span class="woda">' + esc(e.ar) + '</span></div>';
    if (e.ex) out += '<p class="wodex" dir="ltr">' + esc(e.ex) + '</p>';
    return out;
  }

  function render() {
    var host = document.getElementById('body');
    var title = document.getElementById('topword');
    var star = document.getElementById('star');
    var notebook = document.getElementById('notebook');
    var tabs = document.querySelector('.tabs');
    if (tabs) tabs.hidden = true;

    var aboutEl = document.getElementById('about');
    var footEl = document.querySelector('.foot');
    var onAbout = state.view === 'about';
    if (aboutEl) aboutEl.hidden = !onAbout;
    if (footEl) footEl.hidden = onAbout;
    host.hidden = onAbout;
    if (onAbout) {
      title.textContent = 'عن القاموس';
      star.hidden = true;
      notebook.classList.remove('on');
      return;
    }

    if (state.view === 'saved') {
      title.textContent = 'المحفوظة';
      star.hidden = true; notebook.classList.add('on');
      host.innerHTML = renderSaved();
      return;
    }
    notebook.classList.remove('on');
    star.hidden = false;
    star.classList.toggle('on', state.open ? isSaved(state.open) : false);

    if (state.open) {
      var e = findEntry(state.open);
      // a British or other variant spelling opens the headword it belongs to,
      // and the entry carries a note saying how the two spellings relate
      if (!e && PACK.altHead && PACK.altHead[norm(state.open)]) {
        var altHead = PACK.altHead[norm(state.open)];
        if (PACK.byWord && PACK.byWord[altHead]) {
          state.typed = state.typed || state.open;
          state.open = altHead;
          e = findEntry(altHead);
        }
      }
      // an inflected form typed or linked directly opens its headword, and the
      // entry carries the note saying which form it is
      if (!e && !(PACK.byWord && PACK.byWord[state.open])) {
        var infOpen = inflectOf(state.open);
        if (infOpen && infOpen.head && infOpen.head !== norm(state.open) && PACK.byWord && PACK.byWord[infOpen.head]) {
          state.typed = state.typed || state.open;
          state.open = infOpen.head;
          e = findEntry(infOpen.head);
        }
      }
      // an Arabic word opens the entry it glosses, with the same visible note
      if (!e && !(PACK.byWord && PACK.byWord[state.open]) && hasArabic(state.open)) {
        var arHead = arHeadFor(state.open);
        if (arHead && PACK.byWord && PACK.byWord[arHead]) {
          state.typed = state.typed || state.open;
          state.open = arHead;
          e = findEntry(arHead);
        }
      }
      // the index is the proof the word exists: while it is on its way, never
      // tell the student the word is missing
      var known = !!(PACK.byWord && PACK.byWord[state.open]);
      var waited = Date.now() - (state.openAt || 0);
      if (!e && PACK.version && known) {
        ensureShardFor(state.open);
        if (waited < 5000) {
          title.textContent = state.open;
          if (tabs) tabs.hidden = true;
          host.innerHTML = '<div class="card"><p class="empty">لحظة…</p></div>';
          setTimeout(function () { if (state.open) render(); }, 700);
          return;
        }
        // five seconds is as long as anyone waits: show what the index knows
        var iw = PACK.byWord[state.open];
        title.textContent = state.open;
        if (tabs) tabs.hidden = true;
        host.innerHTML = '<div class="card"><div class="rowline"><span class="w">' + esc(iw.w) + '</span><span class="a">' + esc(iw.ar) + '</span>' +
          (iw.ipa ? '<span class="d" dir="ltr">' + esc(iw.ipa) + '</span>' : '') + '</div>' +
          '<p class="shardwait">التفاصيل لسه بتحمّل. <button type="button" class="replink" data-act="retry-shard">جرّب تاني</button></p></div>';
        // keep looking: the moment the shard lands, the full entry replaces this
        if (PACK.shards[bucketOf(state.open)] === 'loading' && (shardTries[state.open] || 0) < 40) {
          shardTries[state.open] = (shardTries[state.open] || 0) + 1;
          setTimeout(function () { if (state.open) render(); }, 1500);
        }
        return;
      }
      if (!e && PACK.version) { ensureShardFor(state.open); }
      if (!e && !PACK_READY) {
        title.textContent = state.open;
        if (tabs) tabs.hidden = true;
        host.innerHTML = '<div class="card"><p class="empty">لحظة…</p></div>';
        return;
      }
      if (!e && navigator.onLine === false) {
        title.textContent = state.open;
        if (tabs) tabs.hidden = true;
        host.innerHTML = '<div class="card"><p class="empty">«' + esc(state.open) + '» مش متاحة أوفلاين لسه. افتحها مرة والنت شغال وهتتحفظ.</p></div>';
        return;
      }
      if (!e) {
        title.textContent = state.open;
        if (tabs) tabs.hidden = true;
        host.innerHTML = '<div class="card"><p class="empty">مفيش «' + esc(state.open) + '» في القاموس لسه.</p>' +
          '<p class="missnote">دي كلمة جوه معنى أو مثال، ومش مضافة ككلمة لوحدها. لو محتاجها، ابعت لنا عليها من «أبلغ عن كلمة غير موجودة» تحت.</p></div>';
        return;
      }
      else {
        title.textContent = e.w;
        warmFullData();
        if (tabs) tabs.hidden = false;
        host.innerHTML = '<div class="card">' +
          '<div class="entrywrap"><aside class="rail">' + railHTML(e) + '</aside>' +
          '<div class="entrymain">' + variantNoteFor(state.typed, state.open) + inflectNoteFor(state.typed, state.open) + arNoteFor(state.typed, state.open) + entryHTML(e) + '</div></div></div>';
        return;
      }
    }

    if (state.view === 'browse') {
      title.textContent = 'Mr Mohamed Said';
      host.innerHTML = browseHTML();
      return;
    }

    if (!state.q.trim()) {
      title.textContent = 'Mr Mohamed Said';
      host.innerHTML = '<div class="card emptycard">' + wordOfDayHTML() + topHTML() + recentHTML() + savedWordsHTML() + lettersHTML() + '</div>';
      return;
    }

    var rows = results();
    title.textContent = state.q.trim();
    var html = '<div class="card">';
    if (!rows.length) {
      html += '<p class="empty">لا توجد كلمة «' + esc(state.q.trim()) + '» في القاموس.</p>';
      html += '<p class="reportinline"><button type="button" class="replink" data-report="' + esc(state.q.trim()) + '">أبلغ عن كلمة غير موجودة</button></p>';
    } else {
      var typedNorm = norm(state.q.trim());
      var exactHit = norm(rows[0].w) === typedNorm;
      var anyPrefix = false;
      for (var pi = 0; pi < rows.length; pi += 1) { if (norm(rows[pi].w).indexOf(typedNorm) === 0) { anyPrefix = true; break; } }
      var showNear = !exactHit && !anyPrefix;
      html += variantNoteFor(state.q, rows[0] && rows[0].w) + inflectNoteFor(state.q, rows[0] && rows[0].w);
      if (showNear) html += '<p class="nearlbl">أقرب الكلمات</p>';
      rows.slice(0, 60).forEach(function (e) {
        html += '<div class="rowline" data-open="' + esc(e.w) + '"><span class="w">' + esc(e.w) + '</span><span class="a">' + esc(e.ar) + '</span>' +
          (e.ipa ? '<span class="d" dir="ltr">' + esc(e.ipa) + '</span>' : '') + '</div>';
      });
      if (showNear) html += '<p class="reportinline"><button type="button" class="replink" data-report="' + esc(state.q.trim()) + '">أبلغ عن كلمة غير موجودة</button></p>';

    }
    html += '</div>';
    host.innerHTML = html;
  }

  var REPORT_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSeIHysH-GkgPM_jl48vlZRiGcP38TeRs2P5Omy4fMCjAW9lBQ/formResponse';
  var REPORT_FIELD = 'entry.1415927539';
  function reportWord(word, btn) {
    var w = String(word || '').trim();
    if (!w) { w = window.prompt('اكتب الكلمة التي لم تجدها') || ''; w = w.trim(); }
    if (!w) return;
    try {
      fetch(REPORT_URL, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: REPORT_FIELD + '=' + encodeURIComponent(w.slice(0, 60))
      }).catch(function () {});
    } catch (e) {}
    if (btn) { btn.textContent = 'وصلت الكلمة، شكرًا'; btn.classList.add('ok'); btn.disabled = true; }
    else window.alert('شكرًا، وصلت الكلمة.');
  }

  function openWord(w, typedForm) {
    var next = String(w || '').trim();
    if (!next) return;
    state.typed = String(typedForm || '').trim();
    if (state.open && state.open !== next) state.hist.push(state.open);
    state.view = 'dict';
    state.open = next;
    state.openAt = Date.now();
    state.q = next;
    remember(next);
    rememberHit(next);
    document.getElementById('q').value = next;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function init() {
    var deep = '';
    try { deep = new URLSearchParams(window.location.search).get('w') || ''; } catch (e) {}
    if (deep) { state.q = deep; document.getElementById('q').value = deep; state.open = deep; state.openAt = Date.now(); }
    try {
      var qEl = document.getElementById('q');
      if (qEl && !state.open && !state.q) { try { qEl.focus({ preventScroll: true }); } catch (e2) { qEl.focus(); } }
    } catch (e) {}
    document.getElementById('q').addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      var typed = document.getElementById('q').value.trim();
      if (!typed) return;
      var rr = results();
      for (var i = 0; i < rr.length; i += 1) {
        if (norm(rr[i].w) === norm(typed)) { openWord(rr[i].w); return; }
      }
      var inf = inflectOf(typed);
      if (inf && hasWord(inf.head)) { openWord(inf.head, typed); return; }
      render();
    });
    document.getElementById('q').addEventListener('input', function (ev) {
      // typing is proof of use: warm the offline copy now, because a new build
      // replaces the service worker cache and the old copy goes with it
      warmFullData();
      state.view = 'dict';
      state.typed = '';
      state.q = ev.target.value;
      state.open = '';
      state.hist = [];
      state.view = 'dict';
      render();
    });
    document.getElementById('body').addEventListener('click', function (ev) {
      var cp = ev.target.closest ? ev.target.closest('[data-copy]') : null;
      if (cp) { copyToClipboard(cp.getAttribute('data-copy'), cp); return; }
      var sv = ev.target.closest ? ev.target.closest('[data-save]') : null;
      if (sv) { toggleSaved(sv.getAttribute('data-save')); render(); return; }
      var jp = ev.target.closest ? ev.target.closest('[data-jump]') : null;
      if (jp) {
        var target = document.getElementById(jp.getAttribute('data-jump'));
        if (target) { if (target.tagName === 'DETAILS') target.open = true; target.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        return;
      }
      var rp = ev.target.closest ? ev.target.closest('[data-report]') : null;
      if (rp) { reportWord(rp.getAttribute('data-report'), rp); return; }
      var t = ev.target.closest ? ev.target.closest('[data-open],[data-remove],[data-act],[data-letter]') : null;
      if (!t) return;
      if (t.hasAttribute('data-open')) { openWord(t.getAttribute('data-open')); return; }
      if (t.hasAttribute('data-remove')) {
        toggleSaved(t.getAttribute('data-remove'));
        render();
        return;
      }
      if (t.getAttribute('data-act') === 'close-saved') { state.view = 'dict'; render(); return; }
      if (t.getAttribute('data-act') === 'retry-shard') { state.openAt = 0; ensureShardFor(state.open, true); render(); return; }
      if (t.getAttribute('data-act') === 'more-letter') { state.browseCount = (state.browseCount || 120) + 200; render(); return; }
      if (t.hasAttribute('data-letter')) { state.letter = t.getAttribute('data-letter'); state.browseCount = 120; state.view = 'browse'; render(); return; }
    });
    document.addEventListener('click', function (ev) {
      var spk = ev.target.closest ? ev.target.closest('[data-speak]') : null;
      if (spk) { speak(spk.getAttribute('data-speak'), spk.getAttribute('data-accent') || 'us'); return; }
      var tab = ev.target.closest ? ev.target.closest('.tab') : null;
      if (tab) {
        state.tab = tab.getAttribute('data-tab');
        var tabs = document.querySelectorAll('.tab');
        for (var i = 0; i < tabs.length; i += 1) tabs[i].classList.toggle('on', tabs[i] === tab);
        render();
      }
    });
    var aboutOpen = document.getElementById('about-open');
    if (aboutOpen) aboutOpen.addEventListener('click', function () { state.view = 'about'; render(); });
    document.getElementById('star').addEventListener('click', function () {
      if (!state.open) return;
      toggleSaved(state.open);
      render();
    });
    document.getElementById('notebook').addEventListener('click', function () {
      state.view = state.view === 'saved' ? 'dict' : 'saved';
      render();
    });
    document.getElementById('back').addEventListener('click', function () {
      if (state.view === 'about') { state.view = 'dict'; render(); return; }
      if (state.view === 'saved') { state.view = 'dict'; render(); return; }
      if (state.view === 'browse') { state.view = 'dict'; render(); return; }
      if (state.hist.length) {
        var prev = state.hist.pop();
        state.open = prev;
        state.q = prev;
        document.getElementById('q').value = prev;
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (state.open) { state.open = ''; render(); return; }
      document.getElementById('q').value = ''; state.q = ''; render();
    });
    var bottomSaved = document.getElementById('bottom-saved');
    if (bottomSaved) {
      bottomSaved.addEventListener('click', function () {
        state.view = state.view === 'saved' ? 'dict' : 'saved';
        render();
      });
    }
    document.getElementById('bottom-speak').addEventListener('click', function () {
      if (state.open) speak(state.open, 'us');
      else if (state.q.trim()) speak(state.q.trim(), 'us');
    });
    render();
    initPack();
  }

  window.__reportWord = function () { reportWord(document.getElementById('q').value); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
