(function () {
  'use strict';

  var DATA = window.KGD_DATA || [];
  var POS = { n: 'اسم', v: 'فعل', adj: 'صفة', adv: 'ظرف', prep: 'حرف جر', pron: 'ضمير', conj: 'حرف ربط', det: 'أداة', num: 'عدد', interj: 'تعبير', part: 'أداة', pn: 'علم' };
  var AR = /[\u0600-\u06FF]/;
  var KIND = { phr: 'عبارة', pair: 'كلمتان', name: 'اسم علم' };
  // Domain track: a small quiet label so a translator knows the term belongs to law, medicine, and so on.
  var DOMAINS = { teaching: 'تعليم', translation: 'ترجمة', research: 'بحث', science: 'علم', business: 'أعمال', law: 'قانون', medicine: 'طب', technology: 'تقنية' };

  var state = { q: '', dir: 'en', src: 'all', sec: 'all', limit: 40, open: {}, speaking: '' };
  // Set this to the report endpoint once the owner picks a route. Empty means the
  // report button stays hidden, so the page never shows a control that does nothing.
  var REPORT_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSeIHysH-GkgPM_jl48vlZRiGcP38TeRs2P5Omy4fMCjAW9lBQ/formResponse';
  var REPORT_FIELD = 'entry.1415927539';

  function normEn(s) {
    return s.toLowerCase().replace(/[^a-z0-9'\- ]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function normAr(s) {
    return String(s || '').replace(/[\u064B-\u0652\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').trim().replace(/^ال/, '');
  }
  // Candidate dictionary forms for a typed query: plurals, verb endings, and
  // British/American spelling pairs, so children finds child and favourite finds favorite.
  var IRREG = { 'children':'child', 'men':'man', 'women':'woman', 'people':'person', 'feet':'foot', 'teeth':'tooth', 'mice':'mouse', 'geese':'goose', 'oxen':'ox', 'knives':'knife', 'wives':'wife', 'lives':'life', 'leaves':'leaf', 'halves':'half', 'shelves':'shelf', 'wolves':'wolf', 'thieves':'thief', 'loaves':'loaf', 'criteria':'criterion', 'phenomena':'phenomenon', 'analyses':'analysis', 'crises':'crisis', 'theses':'thesis', 'hypotheses':'hypothesis', 'bacteria':'bacterium', 'curricula':'curriculum', 'media':'medium', 'am':'be', 'are':'be', 'is':'be', 'has':'have', 'had':'have', 'does':'do', 'did':'do', 'doing':'do', 'done':'do', 'goes':'go', 'went':'go', 'gone':'go', 'made':'make', 'said':'say', 'took':'take', 'taken':'take', 'gave':'give', 'given':'give', 'found':'find', 'thought':'think', 'brought':'bring', 'bought':'buy', 'taught':'teach', 'learnt':'learn', 'felt':'feel', 'kept':'keep', 'left':'leave', 'meant':'mean', 'met':'meet', 'paid':'pay', 'ran':'run', 'sat':'sit', 'slept':'sleep', 'spoke':'speak', 'spoken':'speak', 'stood':'stand', 'told':'tell', 'understood':'understand', 'wrote':'write', 'written':'write', 'read':'read', 'built':'build', 'sent':'send', 'spent':'spend', 'won':'win', 'lost':'lose', 'held':'hold', 'heard':'hear', 'got':'get', 'gotten':'get', 'became':'become', 'began':'begin', 'broke':'break', 'broken':'break', 'chose':'choose', 'chosen':'choose', 'drank':'drink', 'drunk':'drink', 'ate':'eat', 'eaten':'eat', 'fell':'fall', 'fallen':'fall', 'flew':'fly', 'flown':'fly', 'froze':'freeze', 'frozen':'freeze', 'grew':'grow', 'grown':'grow', 'hid':'hide', 'hidden':'hide', 'led':'lead', 'lent':'lend', 'rode':'ride', 'ridden':'ride', 'rose':'rise', 'risen':'rise', 'sang':'sing', 'sung':'sing', 'sank':'sink', 'sunk':'sink', 'shook':'shake', 'shaken':'shake', 'shone':'shine', 'shot':'shoot', 'showed':'show', 'shown':'show', 'shut':'shut', 'sought':'seek', 'sold':'sell', 'spelt':'spell', 'split':'split', 'spread':'spread', 'stole':'steal', 'stolen':'steal', 'struck':'strike', 'swam':'swim', 'swum':'swim', 'swore':'swear', 'sworn':'swear', 'threw':'throw', 'thrown':'throw', 'woke':'wake', 'woken':'wake', 'wore':'wear', 'worn':'wear', 'wept':'weep', 'wound':'wind' };
  function baseForms(q) {
    var out = [];
    if (IRREG[q]) out.push(IRREG[q]);
    function add(x) { if (x && x.length > 1 && out.indexOf(x) === -1) out.push(x); }
    // possessive and hyphen spellings: children's -> children, well-known -> well known -> known
    if (/['\u2019]s$/.test(q)) add(q.replace(/['\u2019]s$/, ''));
    if (q.indexOf('-') !== -1) {
      var spaced = q.replace(/-/g, ' ').trim();
      add(spaced);
      add(spaced.split(' ').pop());
    }
    if (q.indexOf(' ') !== -1) add(q.replace(/ /g, '-'));
    if (/ies$/.test(q)) add(q.slice(0, -3) + 'y');
    if (/es$/.test(q)) add(q.slice(0, -2));
    if (/s$/.test(q) && !/ss$/.test(q)) add(q.slice(0, -1));
    if (/ing$/.test(q)) {
      var stem = q.slice(0, -3);
      add(stem); add(stem + 'e');
      if (stem.length > 2 && stem.charAt(stem.length - 1) === stem.charAt(stem.length - 2)) add(stem.slice(0, -1));
    }
    if (/ed$/.test(q)) {
      var st = q.slice(0, -2);
      add(st); add(q.slice(0, -1));
      if (st.length > 2 && st.charAt(st.length - 1) === st.charAt(st.length - 2)) add(st.slice(0, -1));
    }
    if (/er$/.test(q)) add(q.slice(0, -2));
    if (/est$/.test(q)) add(q.slice(0, -3));
    if (/our/.test(q)) add(q.replace(/our/, 'or'));
    if (/ise$/.test(q)) add(q.slice(0, -3) + 'ize');
    if (/isation$/.test(q)) add(q.slice(0, -7) + 'ization');
    if (/yse$/.test(q)) add(q.slice(0, -3) + 'yze');
    if (/re$/.test(q)) add(q.slice(0, -2) + 'er');
    if (/ll/.test(q)) add(q.replace(/ll/g, 'l'));
    if (/ogue$/.test(q)) add(q.slice(0, -4) + 'og');
    return out;
  }

  // True when b is one edit away from a (insert, delete, substitute, or swap two neighbours).
  function nearMiss(a, b) {
    var i = 0, j = 0, edits = 0, m = a.length, n = b.length;
    if (Math.abs(m - n) > 1) return false;
    while (i < m && j < n) {
      if (a.charAt(i) === b.charAt(j)) { i += 1; j += 1; continue; }
      edits += 1;
      if (edits > 1) return false;
      if (m === n) {
        if (a.charAt(i + 1) === b.charAt(j) && a.charAt(i) === b.charAt(j + 1)) { i += 2; j += 2; }
        else { i += 1; j += 1; }
      } else if (m > n) { i += 1; } else { j += 1; }
    }
    return true;
  }

  function distance(a, b) {
    if (a === b) return 0;
    var m = a.length, n = b.length, prev = [], i, j, cur, cost;
    if (!m) return n;
    if (!n) return m;
    for (j = 0; j <= n; j += 1) prev[j] = j;
    for (i = 1; i <= m; i += 1) {
      cur = [i];
      for (j = 1; j <= n; j += 1) {
        cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      prev = cur;
    }
    return prev[n];
  }

  var voiceOk = typeof window.speechSynthesis !== 'undefined' && typeof window.SpeechSynthesisUtterance !== 'undefined';
  var hintTimer = null;
  var watchTimer = null;

  function pickVoice(synth) {
    var voices = synth.getVoices ? synth.getVoices() : [];
    if (!voices || !voices.length) return null;
    var i;
    for (i = 0; i < voices.length; i += 1) { if (/en[-_]GB/i.test(voices[i].lang)) return voices[i]; }
    for (i = 0; i < voices.length; i += 1) { if (/^en/i.test(voices[i].lang)) return voices[i]; }
    return null;
  }

  function showHint() {
    var el = document.getElementById('hint');
    if (el) el.style.display = 'block';
  }

  function speak(text, key) {
    if (!voiceOk) { showHint(); return; }
    var synth = window.speechSynthesis;
    var started = false;
    var retried = false;
    var finished = false;

    function finish() {
      finished = true;
      if (watchTimer) { clearTimeout(watchTimer); watchTimer = null; }
      if (state.speaking === key) { state.speaking = ''; paintSpeaking(); }
    }

    function utter(useDefaultVoice) {
      if (finished) return;
      var u = new SpeechSynthesisUtterance(text);
      var voice = useDefaultVoice ? null : pickVoice(synth);
      if (voice) { u.voice = voice; u.lang = voice.lang; }
      else { u.lang = 'en-US'; }
      u.rate = 0.82;
      u.pitch = 1;
      u.onstart = function () {
        started = true;
        if (watchTimer) { clearTimeout(watchTimer); watchTimer = null; }
        state.speaking = key;
        paintSpeaking();
      };
      u.onend = finish;
      u.onerror = function () { finish(); if (!started) showHint(); };
      try { synth.speak(u); } catch (e) { finish(); showHint(); return; }

      if (watchTimer) clearTimeout(watchTimer);
      watchTimer = setTimeout(function () {
        if (started || finished) return;
        if (!retried) {
          retried = true;
          try { synth.cancel(); } catch (e) {}
          setTimeout(function () { utter(true); }, 140);
        } else {
          finish();
          showHint();
        }
      }, 1500);
    }

    function start() {
      try { if (synth.paused) synth.resume(); } catch (e) {}
      utter(false);
    }

    try { if (synth.paused) synth.resume(); } catch (e) {}
    if (synth.speaking || synth.pending) { try { synth.cancel(); } catch (e) {} }
    start();
  }

  function paintSpeaking() {
    var nodes = document.querySelectorAll('[data-speak]');
    for (var i = 0; i < nodes.length; i += 1) {
      if (nodes[i].getAttribute('data-speak') === state.speaking) nodes[i].classList.add('on');
      else nodes[i].classList.remove('on');
    }
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function filtered() {
    var base = DATA;
    var q = state.q.trim();
    if (!q) return [];
    var isAr = AR.test(q);
    var enQ = normEn(q);
    var arQ = isAr ? normAr(q) : '';
    var scored = base.map(function (e) {
      var w = normEn(e.w), ar = normAr(e.ar), enScore = 0, arScore = 0;
      var alts = (e.alt || []).map(normEn);
      var forms = [];
      if (e.irr) {
        [e.irr.ps, e.irr.pp].forEach(function (v) {
          if (!v) return;
          String(v).split('/').forEach(function (t) { var n = normEn(t); if (n) forms.push(n); });
        });
      }
      if (enQ) {
        if (w === enQ) enScore = 100;
        else if (alts.indexOf(enQ) !== -1) enScore = 98;
        else if (forms.indexOf(enQ) !== -1) enScore = 96;
        else if (alts.some(function (x) { return x.indexOf(enQ) === 0; })) enScore = 80;
        else if (w.indexOf(enQ) === 0) enScore = 85;
        else if (w.indexOf(enQ) !== -1) enScore = 65;
        else if (e.syn.some(function (s) { return normEn(s).indexOf(enQ) === 0; })) enScore = 45;
        else if (e.syn.some(function (s) { return normEn(s).indexOf(enQ) !== -1; })) enScore = 35;
      }
      if (enQ && !enScore) {
        var bases = baseForms(enQ);
        for (var bi = 0; bi < bases.length; bi++) {
          if (bases[bi] !== enQ && w === bases[bi]) { enScore = 90; break; }
        }
        if (!enScore) {
          for (var bj = 0; bj < bases.length; bj++) {
            if (bases[bj] !== enQ && alts.indexOf(bases[bj]) !== -1) { enScore = 88; break; }
          }
        }
      }
      e._arh = '';
      if (arQ) {
        var arN = e.arN || ar;
        if (arN === arQ) arScore = 100;
        else if (arN.indexOf(arQ) === 0) arScore = 92;
        else if (arN.indexOf(arQ) !== -1) arScore = 85;
        if (e.sen && e.sen.length) {
          for (var si2 = 0; si2 < e.sen.length; si2 += 1) {
            var sn2 = e.sen[si2];
            var snN = sn2.arN || normAr(sn2.ar);
            if (!snN || snN.indexOf(arQ) === -1) continue;
            var hitScore = snN === arQ ? 96 : snN.indexOf(arQ) === 0 ? 78 : 70;
            if (hitScore > arScore) { arScore = hitScore; e._arh = sn2.ar; }
            else if (!e._arh && snN === arQ) e._arh = sn2.ar;
          }
        }
        if (!arScore && e.antar && normAr(e.antar).indexOf(arQ) !== -1) arScore = 50;
      }
      var primary = isAr ? arScore : enScore;
      var secondary = isAr ? enScore : arScore;
      var score = primary > 0 ? primary : secondary > 0 ? Math.round(secondary * 0.8) : 0;
      return { e: e, score: score };
    });
    scored = scored.filter(function (x) { return x.score > 0; });
    scored.sort(function (a, b) { return b.score - a.score || (a.e.w < b.e.w ? -1 : a.e.w > b.e.w ? 1 : 0); });
    return scored.map(function (x) { return x.e; });
  }

  function suggestions(rows) {
    var q = state.q.trim();
    if (!q || rows.length) return [];
    var isAr = AR.test(q);
    var target = isAr ? normAr(q) : normEn(q);
    if (!target) return [];
    var head = target.slice(0, 2);
    var limit = target.length > 7 ? 2 : 1;
    return DATA.map(function (e) {
      var hay = isAr ? normAr(e.ar) : normEn(e.w);
      var d = distance(target, hay);
      if (d > 0 && Math.abs(hay.length - target.length) <= 1 && nearMiss(target, hay)) d = Math.min(d, 1);
      if (head.length > 1 && hay.indexOf(head) === 0) d = Math.min(d, 2);
      return { e: e, d: d };
    }).filter(function (x) { return x.d <= limit; })
      .sort(function (a, b) {
        var ad = a.d + (a.e.w.charAt(0) === target.charAt(0) ? 0 : 0.5);
        var bd = b.d + (b.e.w.charAt(0) === target.charAt(0) ? 0 : 0.5);
        return ad - bd || (a.e.w < b.e.w ? -1 : a.e.w > b.e.w ? 1 : 0);
      })
      .slice(0, 3)
      .map(function (x) { return x.e; });
  }

  var speaker = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 9.5h3.2L12 5.6v12.8L7.2 14.5H4z" fill="currentColor"/><path d="M15.2 8.6a4.4 4.4 0 0 1 0 6.8M17.6 6.2a7.6 7.6 0 0 1 0 11.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';

  function entryHTML(e) {
    var out = '<div class="entry">';
    out += '<div class="entry-top"><button type="button" class="say' + (state.speaking === e.w ? ' on' : '') + '" data-speak="' + esc(e.w) + '" data-word="' + esc(e.w) + '">' + speaker + '<span>اسمع الكلمة</span></button>';
    out += '</div>';
    if (e.ipa) out += '<div class="line"><span class="ipa">' + esc(e.ipa) + '</span><span class="tag">' + (e.r ? 'نطق مبسط' : 'IPA') + '</span></div>';
    if (e.alt && e.alt.length) out += '<div class="line"><span class="key">بريطاني</span><span class="val" dir="ltr">' + esc(e.alt.join(', ')) + '</span></div>';
    out += '<div class="line"><span class="key">المعنى</span><span class="val">' + esc(e.ar) + '</span>' + (e.p && !e.k ? '<span class="tag">' + (POS[e.p] || e.p) + '</span>' : '') + '</div>';
    if (e.sen && e.sen.length) {
      out += '<div class="cols notes senses"><span class="key">المعاني</span>';
      for (var si = 0; si < e.sen.length; si += 1) {
        var sn = e.sen[si];
        out += '<div class="col sense">';
        out += '<span class="notel">' + (si + 1) + (sn.p ? ' · ' + esc(POS[sn.p] || sn.p) : '') + '</span>';
        if (sn.def) out += '<span class="notev" dir="ltr">' + esc(sn.def) + '</span>';
        out += '<span class="sense-ar" dir="auto">' + esc(sn.ar) + '</span>';
        if (sn.ex) out += '<span class="sense-ex" dir="ltr">' + esc(sn.ex) + '</span>';
        if (sn.exAr) out += '<span class="sense-ex-ar" dir="auto">' + esc(sn.exAr) + '</span>';
        out += '</div>';
      }
      out += '</div>';
    }
    if (e.dem) out += '<div class="line"><span class="key">النسبة</span><span class="val" dir="auto">' + esc(e.dem) + '</span></div>';
    if (e.xr && e.xr.length) {
      out += '<div class="line"><span class="key">قارن مع</span><span class="val">';
      e.xr.forEach(function (x) {
        out += '<button type="button" class="xr" data-suggest="' + esc(x) + '" dir="ltr">' + esc(x) + '</button>';
      });
      out += '</span></div>';
    }
    if (e.reg && !(e.nt && e.nt.reg)) {
      out += '<div class="cols notes"><span class="key">الاستخدام</span>';
      out += '<div class="col"><span class="notel">المستوى</span><span class="notev" dir="auto">' + esc(e.reg) + '</span></div>';
      out += '</div>';
    }
    if (e.nt && (e.nt.c || e.nt.pat || e.nt.reg || e.nt.err)) {
      out += '<div class="cols notes"><span class="key">الاستخدام</span>';
      if (e.nt.c) out += '<div class="col"><span class="notel">العدّ</span><span class="notev" dir="auto">' + esc(e.nt.c) + '</span></div>';
      if (e.nt.pat) out += '<div class="col"><span class="notel">التركيب</span><span class="notev" dir="ltr">' + esc(e.nt.pat) + '</span></div>';
      if (e.nt.reg) out += '<div class="col"><span class="notel">المستوى</span><span class="notev" dir="auto">' + esc(e.nt.reg) + '</span></div>';
      if (e.nt.err) out += '<div class="col"><span class="notel">خطأ شائع</span><span class="notev" dir="auto">' + esc(e.nt.err) + '</span></div>';
      out += '</div>';
    }
    if (e.syn && e.syn.length) out += '<div class="line"><span class="key">مرادفات</span><span class="val" dir="ltr">' + esc(e.syn.join(', ')) + '</span></div>';
    if (e.ac && e.ac.def) {
      out += '<div class="cols notes academic"><span class="key">المعنى الأكاديمي</span>';
      out += '<div class="col"><span class="notel">التعريف</span><span class="notev" dir="ltr">' + esc(e.ac.def) + '</span></div>';
      if (e.ac.ar) out += '<div class="col"><span class="notel">بالعربي</span><span class="notev" dir="auto">' + esc(e.ac.ar) + '</span></div>';
      if (e.ac.ex && e.ac.ex.length) out += '<div class="col"><span class="notel">مثال</span><span class="notev" dir="ltr">' + esc(e.ac.ex[0]) + '</span></div>';
      if (e.ac.col && e.ac.col.length) {
        out += '<div class="col"><span class="notel">تركيبات</span><span class="notev" dir="ltr">' + e.ac.col.map(function (c) { return esc(c.p) + (c.ar ? ' <span class="ac-ar" dir="rtl">' + esc(c.ar) + '</span>' : ''); }).join(' · ') + '</span></div>';
      }
      out += '</div>';
    }
    if (e.irr && e.irr.ps && e.irr.pp) {
      out += '<div class="cols notes irr"><span class="key">التصريف</span>';
      out += '<div class="col"><span class="notel">الماضي</span><span class="notev" dir="ltr">' + esc(e.irr.ps) + (e.irr.psAr ? ' <span class="ac-ar" dir="rtl">' + esc(e.irr.psAr) + '</span>' : '') + '</span></div>';
      out += '<div class="col"><span class="notel">التصريف الثالث</span><span class="notev" dir="ltr">' + esc(e.irr.pp) + (e.irr.ppAr ? ' <span class="ac-ar" dir="rtl">' + esc(e.irr.ppAr) + '</span>' : '') + '</span></div>';
      out += '</div>';
      if (e.irr.exPs || e.irr.exPp) {
        out += '<div class="cols notes irr"><span class="key">أمثلة التصريف</span>';
        if (e.irr.exPs) out += '<div class="col"><span class="notel">الماضي</span><span class="notev" dir="ltr">' + esc(e.irr.exPs) + '</span></div>';
        if (e.irr.exPp) out += '<div class="col"><span class="notel">الثالث</span><span class="notev" dir="ltr">' + esc(e.irr.exPp) + '</span></div>';
        out += '</div>';
      }
    }
    if (e.nsp && e.nsp.w) {
      var already = (e.xr || []).some(function (x) { return String(x).toLowerCase() === String(e.nsp.w).toLowerCase(); });
      out += '<div class="cols notes nsp"><span class="key">فرق قريب</span>';
      if (!already) out += '<div class="col"><span class="notel">الكلمة القريبة</span><span class="notev" dir="ltr">' + esc(e.nsp.w) + '</span></div>';
      out += '<div class="col"><span class="notel">الفرق</span><span class="notev" dir="auto">' + esc(e.nsp.note) + '</span></div>';
      out += '</div>';
    }
    if (e.ff && e.ff.ar) {
      out += '<div class="cols notes ff"><span class="key">تحذير ترجمة</span>';
      out += '<div class="col"><span class="notel">الفخ</span><span class="notev" dir="auto">' + esc(e.ff.ar) + '</span></div>';
      out += '<div class="col"><span class="notel">الفرق</span><span class="notev" dir="auto">' + esc(e.ff.note) + '</span></div>';
      out += '</div>';
    }
    if (e.ant && e.ant.length) out += '<div class="line"><span class="key">مضاد</span><span class="val" dir="ltr">' + esc(e.ant.join(', ')) + '</span>' + (e.antar ? '<span class="antar">' + esc(e.antar) + '</span>' : '') + '</div>';
    if (e.pre && e.pre.length) {
      out += '<div class="cols"><span class="key">مع حرف الجر</span>';
      e.pre.forEach(function (c) {
        out += '<div class="col"><span dir="ltr">' + esc(c.p) + '</span>' + (c.ar ? '<span class="colar">' + esc(c.ar) + '</span>' : '') + '</div>';
      });
      out += '</div>';
    }
    if (e.der && e.der.length) out += '<div class="line"><span class="key">مشتقات</span><span class="val" dir="ltr">' + esc(e.der.join(', ')) + '</span></div>';
    if (e.col && e.col.length) {
      out += '<div class="cols"><span class="key">تعبيرات</span>';
      e.col.forEach(function (c) {
        out += '<div class="col"><span dir="ltr">' + esc(c.p) + '</span>' + (c.ar ? '<span class="colar">' + esc(c.ar) + '</span>' : '') + '</div>';
      });
      out += '</div>';
    }
    if (e.ex && e.ex.length) {
      out += '<div class="exs"><span class="key">أمثلة</span>';
      e.ex.forEach(function (s, i) {
        out += '<div class="ex"><span>' + esc(s) + '</span>' + (e.xm && e.xm[i] ? '<span class="mine">مثال مكتوب</span>' : '') + '<button type="button" class="play sm' + (state.speaking === s ? ' on' : '') + '" data-speak="' + esc(s) + '" aria-label="اسمع المثال">' + speaker + '</button></div>';
      });
      out += '</div>';
    }
    if (e.v === 'oxf') out += '<p class="verlink"><a href="https://www.oxfordlearnersdictionaries.com/definition/english/' + encodeURIComponent(e.w.toLowerCase().replace(/ /g,'-')) + '" target="_blank" rel="noopener noreferrer">مُدقَّق على أكسفورد</a></p>';
    out += '<p class="credit">المصادر: ويكشنري (CC BY-SA) · Tatoeba (CC BY)</p>';
    out += '</div>';
    return out;
  }

  function rowHTML(e) {
    var open = !!state.open[e.w];
    var h = '<li class="row"><div class="rowline">';
    h += '<button type="button" class="wordbtn" data-toggle="' + esc(e.w) + '" aria-expanded="' + open + '"><span class="en">' + esc(e.w) + '</span><span class="ar">' + esc(e.ar) + '</span>' + (e._arh && e._arh !== e.ar ? '<span class="kind">' + esc(e._arh) + '</span>' : '') + (e.k && KIND[e.k] ? '<span class="kind">' + KIND[e.k] + '</span>' : '') + (e.dom && DOMAINS[e.dom] ? '<span class="dom">' + DOMAINS[e.dom] + '</span>' : '') + (e.ipa ? '<span class="rowipa" dir="ltr">' + esc(e.ipa) + '</span>' : '') + (e.def ? '<span class="rowdef" dir="ltr">' + esc(e.def) + '</span>' : '') + '</button>';
    h += '<button type="button" class="play' + (state.speaking === e.w ? ' on' : '') + '" data-speak="' + esc(e.w) + '" aria-label="اسمع نطق ' + esc(e.w) + '">' + speaker + '</button>';
    h += '<span class="chev' + (open ? ' open' : '') + '" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
    h += '</div>';
    if (open) h += entryHTML(e);
    h += '</li>';
    return h;
  }

  function renderList() {
    var rows = filtered();
    var shown = rows.slice(0, state.limit);
    var list = document.getElementById('list');
    if (!state.q.trim()) { list.innerHTML = ''; return; }
    if (!rows.length) {
      var sug = suggestions(rows);
      var html = '<div class="empty"><p style="margin:0 0 12px">مفيش «' + esc(state.q.trim()) + '» في القاموس.</p>';
      if (sug.length) {
        html += '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center"><span class="key">يمكن تقصد</span>';
        sug.forEach(function (s) {
          html += '<button type="button" style="border:1px solid #dde2e9;background:#fff;border-radius:999px;padding:8px 12px;font:inherit;font-size:13.5px;color:#0e2a47;cursor:pointer" data-suggest="' + esc(s.w) + '"><span dir="ltr">' + esc(s.w) + '</span> · ' + esc(s.ar) + '</button>';
        });
        html += '</div>';
      }
      html += '</div>';
      list.innerHTML = html;
      var qq0 = document.getElementById('quiet');
      if (qq0) qq0.style.display = 'none';
      var rw0 = document.getElementById('reportwrap');
      if (rw0) rw0.hidden = !(REPORT_URL && state.q && state.q.trim());
      var rb0 = document.getElementById('report-word');
      if (rb0) { rb0.textContent = 'أبلغ عن الكلمة دي'; rb0.disabled = false; }
      return;
    }
    var out = '<ul class="list">';
    for (var i = 0; i < shown.length; i += 1) out += rowHTML(shown[i]);
    out += '</ul>';
    if (rows.length > shown.length) {
      out += '<button type="button" class="more" id="more">اعرض كلمات أكتر</button>';
    }
    list.innerHTML = out;
    var qq = document.getElementById('quiet');
    if (qq) qq.style.display = (state.q && state.q.trim()) ? 'none' : 'block';
    var rw = document.getElementById('reportwrap');
    if (rw) rw.hidden = !(REPORT_URL && state.q && state.q.trim() && !rows.length);
  }

  function shell() {
    var html = '';
    html += '<div class="hero"><h1 class="title">Mr Mohamed Said <span>Dictionary</span></h1>';
    html += '<p class="title-ar">قاموس محمد سعيد الناطق</p></div>';

    html += '<div class="search"><div class="field"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="11" cy="11" r="6.4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    html += '<input id="q" type="search" placeholder="اكتب كلمة إنجليزي أو عربي" aria-label="ابحث عن كلمة" dir="auto" autocomplete="off" autocorrect="off" spellcheck="false" />';
    html += '<button type="button" class="clear" id="clear" aria-label="امسح البحث">×</button></div>';

    html += '<a class="irrtile" id="irrtile" href="irregular.html"><span class="irrtile-t">الأفعال غير المنتظمة</span><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 6l-6 6 6 6" stroke-linecap="round" stroke-linejoin="round"/></svg></a>';
    html += '<p class="hint" id="hint">مش سامع صوت؟ تأكد إن صوت الجهاز مفتوح، أو جرّب تفتح التطبيق في Chrome.</p></div>';
    html += '<p class="quiet" id="quiet">اكتب كلمة إنجليزي أو عربي</p>';
    html += '<div id="list"></div>';

    html += '<p class="reportwrap" id="reportwrap" hidden><button type="button" class="reportbtn" id="report-word">أبلغ عن الكلمة دي</button></p>';

    html += '<div class="install" id="install" hidden>';
    html += '<p class="install-h">ثبت التطبيق على جهازك</p>';
    html += '<a class="install-apk" id="install-apk" href="dictionary.apk" download hidden><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor"><path d="M6 10a6 6 0 0 1 12 0v6a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-6zm-2 1a1 1 0 0 1 1 1v4a1 1 0 0 1-2 0v-4a1 1 0 0 1 1-1zm16 0a1 1 0 0 1 1 1v4a1 1 0 0 1-2 0v-4a1 1 0 0 1 1-1zM7.8 3.9l1 1.7a7.4 7.4 0 0 1 6.4 0l1-1.7a.5.5 0 0 1 .86.5l-1 1.7A7.4 7.4 0 0 1 18 9H6a7.4 7.4 0 0 1 1.94-3.4l-1-1.7a.5.5 0 0 1 .86-.5z"/></svg>تحميل تطبيق أندرويد (APK)</a>';
    html += '<div class="apk-help" id="apk-help" hidden>';
    html += '<p>بعد ما تفتح الملف: لو ظهرت رسالة من Play Protect إن التطبيق مش معروف، دوس Scan app.</p>';
    html += '<p>ولو ظهر تحذير تاني: دوس More details ثم Install anyway.</p>';
    html += '<p>الرسالة دي عادية لأي تطبيق مش متنزّل من جوجل بلاي. التطبيق بيطلب صلاحية إنترنت واحدة بس، وبيستخدمها في حاجة واحدة: يشوف إذا فيه كلمات جديدة وينزّلها. من غير نت بيفتح ويشتغل عادي بالكلمات اللي جوّاه.</p>';
    html += '</div>';
    html += '<a class="install-win" id="install-win" href="dictionary-windows.zip" download hidden><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor"><path d="M3 5.6l8-1.1v7.1H3V5.6zm9-1.2l9-1.3v8.4h-9V4.4zM3 12.5h8v7.1l-8-1.1v-6zm9 0h9v8.4l-9-1.3v-7.1z"/></svg>تحميل نسخة ويندوز</a>';
    html += '<p class="install-win-note" id="install-win-note" hidden>ينزّل ملف مضغوط، تفكّه وتدوس على الأيقونة.</p>';

    html += '</div>';
    html += '<div class="channels">';
    html += '<p class="counters" id="counters" hidden></p>';
    html += '<p class="reportlink" id="reportlink" hidden><a href="#" id="report-any">أبلغ عن كلمة غير موجودة</a></p>';
    html += '<p class="channels-t">قنواتي على يوتيوب</p>';
    html += '<div class="channels-row">';
    html += '<a class="ch" href="https://www.youtube.com/@MrMohamed88" target="_blank" rel="noopener">';
    html += '<img src="qr-kids.png" alt="قناة الصغار" width="104" height="104" loading="lazy" />';
    html += '<span class="ch-name">قناة الصغار</span>';
    html += '<span class="ch-handle" dir="ltr">@MrMohamed88</span>';
    html += '</a>';
    html += '<a class="ch" href="https://www.youtube.com/@MrMohamedSaidEdu" target="_blank" rel="noopener">';
    html += '<img src="qr-big.png" alt="قناة الكبار" width="104" height="104" loading="lazy" />';
    html += '<span class="ch-name">قناة الكبار</span>';
    html += '<span class="ch-handle" dir="ltr">@MrMohamedSaidEdu</span>';
    html += '</a>';
    html += '</div>';
    html += '</div>';
    html += '<div class="foot">';
    html += '</div>';

    document.getElementById('app').innerHTML = html;
  }

  function setActive(sel, attr, value) {
    var nodes = document.querySelectorAll(sel);
    for (var i = 0; i < nodes.length; i += 1) {
      if (nodes[i].getAttribute(attr) === value) nodes[i].classList.add('on');
      else nodes[i].classList.remove('on');
    }
  }

  function init() {
    shell();
    var q = document.getElementById('q');
    var clear = document.getElementById('clear');

    q.addEventListener('input', function () {
      state.q = q.value;
      state.limit = 40;
      clear.classList.toggle('on', q.value.length > 0);
      renderList();
    });

    clear.addEventListener('click', function () {
      q.value = '';
      state.q = '';
      state.limit = 40;
      clear.classList.remove('on');
      renderList();
      q.focus();
    });

    document.getElementById('app').addEventListener('click', function (ev) {
      var t = ev.target;
      var attr = function (el, name) { return el && el.getAttribute ? el.getAttribute(name) : null; };
      while (t && t !== document.body && !(attr(t, 'data-speak') || attr(t, 'data-toggle') || attr(t, 'data-suggest'))) t = t.parentNode;
      if (!t || !t.getAttribute) return;

      var tog = t.getAttribute('data-toggle');
      if (tog) {
        if (state.open[tog]) delete state.open[tog]; else state.open[tog] = true;
        renderList();
        return;
      }
      var spk = t.getAttribute('data-speak');
      if (spk) {
        speak(spk, spk);
        return;
      }
      var sug = t.getAttribute('data-suggest');
      if (sug) {
        q.value = sug; state.q = sug; state.limit = 40;
        clear.classList.add('on');
        renderList();
        return;
      }
      if (t.id === 'more') {
        state.limit += 60;
        renderList();
      }
    });

    renderList();

    (function installLayer() {
      var box = document.getElementById('install');
      if (!box) return;
      var standalone = false;
      try {
        standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
      } catch (e) {}
      if (standalone) { box.hidden = true; return; }
      var dismissed = false;
      try { dismissed = window.localStorage.getItem('kgd-install-dismissed') === '1'; } catch (e) {}
      if (dismissed) return;
      box.hidden = false;

      var apk = document.getElementById('install-apk');
      var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (apk && !isIOS) {
        fetch('dictionary.apk', { method: 'HEAD' }).then(function (r) {
          if (r && r.ok) {
            apk.hidden = false;
            var help = document.getElementById('apk-help');
            if (help) help.hidden = false;
          }
        }).catch(function () {});
      }
      var winLink = document.getElementById('install-win');
      var winNote = document.getElementById('install-win-note');
      if (winLink && winNote) {
        fetch('dictionary-windows.zip', { method: 'HEAD' }).then(function (r) {
          if (r && r.ok) { winLink.hidden = false; winNote.hidden = false; }
        }).catch(function () {});
      }
      window.addEventListener('appinstalled', function () {
        box.hidden = true;
        try { window.localStorage.setItem('kgd-install-dismissed', '1'); } catch (e) {}
      });
      box.addEventListener('click', function (ev) {
        if (ev.target === box && ev.shiftKey) {
          try { window.localStorage.setItem('kgd-install-dismissed', '1'); } catch (e) {}
          box.hidden = true;
        }
      });
    })();

    (function reports() {
      var btn = document.getElementById('report-word');
      var any = document.getElementById('report-any');
      var link = document.getElementById('reportlink');
      if (!btn || !any || !link) return;
      if (REPORT_URL) link.hidden = false;
      function send(word) {
        var w = String(word || '').trim();
        if (!w || !REPORT_URL) return;
        fetch(REPORT_URL, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: REPORT_FIELD + '=' + encodeURIComponent(w.slice(0, 60))
        }).then(function () {
          btn.textContent = 'وصلت، شكرًا';
          btn.disabled = true;
        }).catch(function () {});
      }
      btn.addEventListener('click', function () { send(state.q); });
      any.addEventListener('click', function (ev) {
        ev.preventDefault();
        var w = window.prompt('اكتب الكلمة اللي مش لاقيها');
        if (w) send(w);
      });
    })();

    (function counters() {
      var el = document.getElementById('counters');
      if (!el) return;
      var NS = 'mrmsaidf-dictionary';
      var BASE = 'https://abacus.jasoncameron.dev';
      var state = { visits: null, apk: null, win: null };
      function paint() {
        var parts = [];
        if (state.visits !== null) parts.push('الزيارات ' + state.visits);
        if (state.apk !== null) parts.push('تحميل أندرويد ' + state.apk);
        if (state.win !== null) parts.push('تحميل ويندوز ' + state.win);
        if (!parts.length) { el.hidden = true; return; }
        el.textContent = parts.join(' · ');
        el.hidden = false;
      }
      function call(kind, key) {
        return fetch(BASE + '/' + kind + '/' + NS + '/' + key, { cache: 'no-store' })
          .then(function (r) { if (r.status === 404) return { value: 0 }; return r.ok ? r.json() : null; })
          .then(function (j) { return j && typeof j.value === 'number' ? j.value : null; })
          .catch(function () { return null; });
      }
      var seen = false;
      try { seen = sessionStorage.getItem('kgd-counted') === '1'; } catch (e) {}
      call(seen ? 'get' : 'hit', 'visits').then(function (v) { state.visits = v; paint(); });
      try { sessionStorage.setItem('kgd-counted', '1'); } catch (e) {}
      call('get', 'apk').then(function (v) { state.apk = v; paint(); });
      call('get', 'win').then(function (v) { state.win = v; paint(); });
      function bump(key, setter) {
        call('hit', key).then(function (v) { if (v !== null) { setter(v); paint(); } });
      }
      var apk = document.getElementById('install-apk');
      var win = document.getElementById('install-win');
      if (apk) apk.addEventListener('click', function () { bump('apk', function (v) { state.apk = v; }); });
      if (win) win.addEventListener('click', function () { bump('win', function (v) { state.win = v; }); });
    })();

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      });
    }
  }

  // A quiet update notice. The page reads app-version.json once, a couple of
  // seconds after load, and only when the browser is online. One line per new
  // version, remembered in localStorage, so it never nags and never fires again
  // once the build has been seen or taken.
  // True only inside the installed shell, so a website visitor who never
  // installed the app is not told to update it.
  function inApp() {
    try {
      if (window.matchMedia('(display-mode: standalone)').matches) return true;
      if (window.navigator.standalone === true) return true;
      if (/[?&]app=1\b/.test(window.location.search)) return true;
      if (window.KGD_APP === true) return true;
    } catch (e) {}
    return false;
  }

  function checkUpdate() {
    var meta = document.querySelector('meta[name="kgd-build"]');
    var build = meta ? parseInt(meta.getAttribute('content'), 10) : 0;
    if (!build) return;
    if (navigator.onLine === false) return;
    var seenWeb = 0, seenApk = 0;
    try {
      seenWeb = parseInt(localStorage.getItem('kgd-seen-web') || '0', 10) || 0;
      seenApk = parseInt(localStorage.getItem('kgd-seen-apk') || '0', 10) || 0;
    } catch (e) {}
    fetch('app-version.json', { cache: 'no-store' }).then(function (r) {
      return r && r.ok ? r.json() : null;
    }).then(function (v) {
      if (!v) return;
      var web = v.web && v.web.build ? parseInt(v.web.build, 10) : 0;
      var apk = v.android || {};
      var apkCode = apk.versionCode ? parseInt(apk.versionCode, 10) : 0;
      var kind = null, label = '', note = '', url = '';
      if (web && web > build && web > seenWeb) {
        kind = 'web';
        label = 'فيه نسخة أحدث من القاموس';
        note = (v.web.notes || '').trim();
        url = '';
      } else if (apkCode && apkCode > seenApk && inApp()) {
        kind = 'apk';
        label = 'فيه تحديث لتطبيق أندرويد' + (apk.version ? ' (' + apk.version + ')' : '');
        note = (apk.notes || '').trim();
        url = apk.url || 'dictionary.apk';
      }
      if (!kind) return;
      var bar = document.getElementById('upd');
      if (!bar) return;
      document.getElementById('upd-text').textContent = label;
      var n = document.getElementById('upd-note');
      if (note) { n.textContent = note; n.hidden = false; } else { n.hidden = true; }
      var go = document.getElementById('upd-go');
      go.textContent = kind === 'apk' ? 'حمّل التحديث' : 'حدّث الصفحة';
      function remember() {
        try {
          if (kind === 'web') localStorage.setItem('kgd-seen-web', String(web));
          else localStorage.setItem('kgd-seen-apk', String(apkCode));
        } catch (e) {}
      }
      go.addEventListener('click', function () {
        remember();
        bar.hidden = true;
        if (kind === 'apk') {
          var a = document.createElement('a');
          a.href = url;
          a.setAttribute('download', '');
          document.body.appendChild(a);
          a.click();
          a.parentNode.removeChild(a);
        } else {
          window.location.reload();
        }
      });
      document.getElementById('upd-x').addEventListener('click', function () {
        remember();
        bar.hidden = true;
      });
      bar.hidden = false;
    }).catch(function () {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  function later(fn) {
    if ('requestIdleCallback' in window) requestIdleCallback(fn, { timeout: 4000 });
    else setTimeout(fn, 2200);
  }
  window.addEventListener('load', function () { later(checkUpdate); });
})();
