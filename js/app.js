/* نُور — a small offline-first Quran web app (no backend) */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const AR = (n) => String(n).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const app = $('#app');
  const toastEl = $('#toast');

  /* ---------------- storage ---------------- */
  const LSKEY = 'noor.v1';
  let DB = { last: null, wird: null, reciter: 'Alafasy_128kbps', done: {} };
  try {
    const raw = localStorage.getItem(LSKEY);
    if (raw) DB = Object.assign(DB, JSON.parse(raw));
  } catch (e) { /* private mode / sandbox: runs without memory */ }
  const save = () => { try { localStorage.setItem(LSKEY, JSON.stringify(DB)); } catch (e) {} };

  const RECITERS = [
    { id: 'Alafasy_128kbps', name: 'مشاري العفاسي' },
    { id: 'Abdul_Basit_Murattal_192kbps', name: 'عبد الباسط عبد الصمد' },
    { id: 'Husary_128kbps', name: 'محمود خليل الحصري' },
    { id: 'Minshawy_Murattal_128kbps', name: 'محمد صديق المنشاوي' },
    { id: 'Abdurrahmaan_As-Sudais_192kbps', name: 'عبد الرحمن السديس' }
  ];
  const reciterName = () => (RECITERS.find((r) => r.id === DB.reciter) || RECITERS[0]).name;

  /* ---------------- quran data ---------------- */
  let Q = null;
  async function loadQ() {
    if (Q) return Q;
    const res = await fetch('data/quran.json', { cache: 'force-cache' });
    Q = await res.json();
    return Q;
  }
  const surah = (n) => Q.surahs[n - 1];
  const ayahText = (s, a) => (surah(s).ayahs[a - 1] || '').trim();
  const audioUrl = (s, a) =>
    'https://everyayah.com/data/' + DB.reciter + '/' + String(s).padStart(3, '0') + String(a).padStart(3, '0') + '.mp3';

  /* ---------------- dates ---------------- */
  const pad = (n) => String(n).padStart(2, '0');
  const keyOf = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const todayKey = () => keyOf(new Date());
  const dayIndex = () => Math.floor(Date.now() / 864e5);
  function hijri() {
    try {
      return new Intl.DateTimeFormat('ar-EG-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
    } catch (e) { return ''; }
  }
  function greeting() {
    const h = new Date().getHours();
    if (h < 5) return 'قايم لسه؟';
    if (h < 12) return 'صباح الخير';
    if (h < 17) return 'نهارك سعيد';
    return 'مساء الخير';
  }

  /* ---------------- wird ---------------- */
  function wirdFor(sn, count, from) {
    const s = surah(sn);
    const c = Math.min(count, s.count);
    return { date: todayKey(), s: sn, from: from || 1, count: c, done: {}, streak: 0, lastDone: null };
  }
  function ensureWird() {
    if (!Q) return null;
    if (DB.wird && DB.wird.date === todayKey()) return DB.wird;
    const prev = DB.wird;
    const idx = dayIndex() % 114;
    const w = wirdFor(idx + 1, 10);
    if (prev) {
      w.streak = prev.streak || 0;
      w.lastDone = prev.lastDone || null;
      const y = new Date(Date.now() - 864e5);
      if (prev.lastDone && prev.lastDone !== keyOf(y)) w.streak = 0;
    }
    DB.wird = w;
    save();
    return w;
  }
  function wirdProgress() {
    const w = DB.wird;
    if (!w) return { done: 0, count: 1 };
    let d = 0;
    for (let a = w.from; a < w.from + w.count; a++) if (w.done[a]) d++;
    return { done: d, count: w.count };
  }
  function toggleWirdAyah(a) {
    const w = ensureWird();
    if (!w) return;
    if (w.done[a]) delete w.done[a];
    else w.done[a] = 1;
    const p = wirdProgress();
    if (p.done >= p.count) {
      const y = new Date(Date.now() - 864e5);
      w.streak = w.lastDone === keyOf(y) ? (w.streak || 0) + 1 : 1;
      w.lastDone = todayKey();
    }
    save();
  }

  /* ---------------- audio player ---------------- */
  const audio = $('#audio');
  const P = { s: null, a: null, playing: false, repeat: false, loading: false };

  function playAyah(s, a) {
    if (!Q) return;
    const su = surah(s);
    if (!su) return;
    a = Math.min(Math.max(1, a), su.count);
    P.s = s; P.a = a; P.loading = true;
    audio.src = audioUrl(s, a);
    const pr = audio.play();
    if (pr && pr.catch) pr.catch(() => { P.loading = false; toast('الصوت مش راضي يشتغل — اتأكد من النت'); syncPlayer(); });
    P.playing = true;
    DB.last = { s, a };
    save();
    syncPlayer();
    markPlaying(s, a);
  }
  function togglePlay() {
    if (!P.s) { const l = DB.last || { s: 1, a: 1 }; playAyah(l.s, l.a); return; }
    if (!audio.src || audio.error) { playAyah(P.s, P.a || 1); return; }
    if (audio.paused) { audio.play().catch(() => {}); P.playing = true; }
    else { audio.pause(); P.playing = false; }
    syncPlayer();
  }
  function stopPlay() {
    audio.pause();
    P.playing = false;
    syncPlayer();
  }
  function nextAyah(dir) {
    if (!P.s) return;
    const su = surah(P.s);
    let a = (P.a || 1) + (dir || 1);
    if (a > su.count) a = su.count;
    if (a < 1) a = 1;
    playAyah(P.s, a);
  }
  audio.addEventListener('timeupdate', () => {
    const bar = $('#pp-fill');
    const cur = $('#pp-cur');
    if (!bar || !audio.duration) return;
    const pct = (audio.currentTime / audio.duration) * 100;
    bar.style.width = pct + '%';
    if (cur) cur.textContent = fmt(audio.currentTime);
  });
  audio.addEventListener('loadedmetadata', () => {
    const d = $('#pp-dur');
    if (d && audio.duration) d.textContent = fmt(audio.duration);
    P.loading = false;
    syncPlayer();
  });
  audio.addEventListener('canplay', () => { if (P.loading) { P.loading = false; syncPlayer(); } });
  audio.addEventListener('play', () => { P.playing = true; syncPlayer(); });
  audio.addEventListener('pause', () => { P.playing = false; syncPlayer(); });
  audio.addEventListener('ended', () => {
    if (P.repeat) { audio.currentTime = 0; audio.play().catch(() => {}); return; }
    const su = P.s ? surah(P.s) : null;
    if (su && P.a < su.count) playAyah(P.s, P.a + 1);
    else { P.playing = false; syncPlayer(); }
  });
  audio.addEventListener('error', () => {
    if (!audio.src) return;
    P.loading = false;
    toast('الصوت مش راضي يحمّل — اتأكد من النت');
    syncPlayer();
  });
  const fmt = (t) => {
    if (!isFinite(t)) return '٠:٠٠';
    const m = Math.floor(t / 60), s = Math.floor(t % 60);
    return AR(m) + ':' + AR(pad(s));
  };
  function syncPlayer() {
    const play = $('#pp-play');
    if (play) play.innerHTML = audio.src && !audio.paused ? ICON.pause : ICON.play;
    const np = $('#np-ayah');
    if (np && P.s) {
      np.textContent = 'آية ' + AR(P.a) + ' — ' + surah(P.s).plain;
    }
    const st = $('#np-state');
    const live = !!audio.src && !audio.paused;
    if (st) st.textContent = P.loading ? 'بيحمّل…' : (live ? 'شغّال دلوقتي' : (audio.src ? 'متوقف' : 'جاهز'));
    $$('.q-ayah.playing').forEach((el) => el.classList.remove('playing'));
    markPlaying(P.s, P.a);
  }
  function markPlaying(s, a) {
    if (!s || !a) return;
    const el = document.querySelector('.q-ayah[data-s="' + s + '"][data-a="' + a + '"]');
    if (el) {
      el.classList.add('playing');
      if ($('#listen-list')) {
        const r = el.getBoundingClientRect();
        if (r.top < 0 || r.bottom > innerHeight) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
  }

  /* ---------------- icons ---------------- */
  const ICON = {
    play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><path d="M7 5h2v14H7zM20 5.5v13L10 12z"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M15 5h2v14h-2zM4 5.5v13L14 12z"/></svg>',
    back: '<svg viewBox="0 0 24 24"><path d="M14.5 5.5 8 12l6.5 6.5 1.4-1.4L10.8 12l5.1-5.1z"/></svg>',
    head: '<svg viewBox="0 0 24 24"><path d="M4 13a8 8 0 0 1 16 0v4a3 3 0 0 1-3 3h-2v-6h4M4 13v4a3 3 0 0 0 3 3h2v-6H4z"/></svg>',
    book: '<svg viewBox="0 0 24 24"><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11a3 3 0 0 1 3 3v13a2.5 2.5 0 0 0-2.5-2.5H4zM20 5.5A1.5 1.5 0 0 0 18.5 4H16a3 3 0 0 0-3 3v13a2.5 2.5 0 0 1 2.5-2.5H20z"/></svg>',
    star: '<svg viewBox="0 0 24 24"><path d="M12 3.5 14 9l5.5.3-4.2 3.6 1.3 5.4L12 15.2 7.4 18.3l1.3-5.4L4.5 9.3 10 9z"/></svg>',
    video: '<svg viewBox="0 0 24 24"><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H12l-4.5 4v-4H6.5A2.5 2.5 0 0 1 4 13.5z"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="m9.6 16.2-4-4 1.4-1.4 2.6 2.6 7-7L18 7.8z"/></svg>',
    repeat: '<svg viewBox="0 0 24 24"><path d="M7 7h9V4l4 4-4 4V9H7a1 1 0 0 0-1 1v2H4V10a3 3 0 0 1 3-3zm10 10H8v3l-4-4 4-4v3h9a1 1 0 0 0 1-1v-2h2v2a3 3 0 0 1-3 3z"/></svg>'
  };

  /* ---------------- toast / sheet ---------------- */
  let toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2600);
  }
  const sheetWrap = $('#sheetWrap');
  const sheetEl = $('#sheet');
  function openSheet(html) {
    sheetEl.innerHTML = '<div class="q-grab"></div>' + html;
    sheetWrap.hidden = false;
    sheetEl.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeSheet));
  }
  function closeSheet() { sheetWrap.hidden = true; sheetEl.innerHTML = ''; }
  sheetWrap.addEventListener('click', (e) => { if (e.target.dataset.close) closeSheet(); });

  /* ---------------- shared bits ---------------- */
  function surahRow(s, extra) {
    return (
      '<a class="q-row" href="#/read/' + s.n + '">' +
      '<span class="q-row-num"><span>' + AR(s.n) + '</span></span>' +
      '<span class="q-row-main"><b>' + esc(s.plain) + '</b><small>' + s.type + ' • ' + AR(s.count) + ' آية</small></span>' +
      '<span class="q-row-side">' + (extra || '') + '</span>' +
      '</a>'
    );
  }
  function topBrand() {
    return '<div class="q-brand"><span class="q-crescent" aria-hidden="true"></span>𝐓𝐀𝐑𝐄𝐄𝐐 𝐀𝐋𝐍𝐎𝐎𝐑<small>QURAN · OFFLINE</small></div>';
  }

  /* ---------------- views ---------------- */
  async function viewHome() {
    await loadQ();
    const w = ensureWird();
    const p = wirdProgress();
    const pct = Math.round((p.done / p.count) * 100);
    const last = DB.last;
    const lastS = last ? surah(last.s) : null;

    return (
      '<div class="q-top">' +
        '<div class="q-hello">' + greeting() + '<b>أهلاً بيك</b></div>' + topBrand() +
      '</div>' +

      '<div class="q-card q-hero" style="margin-top:18px">' +
        '<div>' +
          '<h1>ورد النهاردة</h1>' +
          '<p>' + AR(w.count) + ' آيات من سورة ' + esc(surah(w.s).plain) + ' — ' + (p.done >= p.count ? 'خلصته، ربنا يكرمك 🤍' : 'فاضل ' + AR(p.count - p.done) + ' آية') + '</p>' +
          '<div class="q-cta-row">' +
            '<a class="q-btn q-btn-gold" href="#/wird">' + (p.done >= p.count ? 'شوف الورد' : 'اقرا وردك') + '</a>' +
            '<a class="q-btn q-btn-ghost" href="#/read/' + w.s + '/' + w.from + '">افتح في المصحف</a>' +
          '</div>' +
        '</div>' +
        '<div class="q-ring" style="--p:' + pct + '"><b>' + AR(p.done) + '/' + AR(p.count) + '<span>آية</span></b></div>' +
      '</div>' +

      (lastS
        ? '<a class="q-card" href="#/read/' + last.s + '/' + last.a + '" style="display:flex;gap:14px;align-items:center;text-decoration:none;color:inherit;margin-top:14px">' +
            '<span class="q-row-num"><span>' + AR(last.s) + '</span></span>' +
            '<span style="flex:1"><b style="display:block;font-size:15px">كمّل قراءة</b>' +
            '<small style="display:block;font-size:11.5px;color:var(--dim2);margin-top:3px">سورة ' + esc(lastS.plain) + ' — وقفت عند آية ' + AR(last.a) + '</small></span>' +
            '<span style="color:var(--gold);font-size:20px">‹</span>' +
          '</a>'
        : '') +

      '<div class="q-section">' +
        '<div class="q-section-head"><h2>عايز تعمل إيه؟</h2></div>' +
        '<div class="q-tiles">' +
          '<a class="q-tile" href="#/mushaf"><i>' + ICON.book + '</i><b>المصحف</b><span>١١٤ سورة بالرسم العثماني</span></a>' +
          '<a class="q-tile" href="#/listen"><i>' + ICON.head + '</i><b>التلاوة</b><span>٥ قرّاء، آية آية</span></a>' +
          '<a class="q-tile" href="#/wird"><i>' + ICON.star + '</i><b>وردي</b><span>ورد يومي وعدّاد أيام</span></a>' +
          '<a class="q-tile" href="#/story"><i>' + ICON.video + '</i><b>فيديو ستوري</b><span>آية تتحول فيديو ٩:١٦</span></a>' +
        '</div>' +
      '</div>' +

      '<div class="q-section">' +
        '<div class="q-section-head"><h2>سور بتتقرا كتير</h2><a href="#/mushaf">كل السور</a></div>' +
        '<div class="q-chips">' +
          [18, 36, 55, 56, 67, 78].map((n) => '<a class="q-chip" href="#/read/' + n + '">' + esc(surah(n).plain) + '</a>').join('') +
        '</div>' +
      '</div>' +

      '<p class="q-foot">' + esc(hijri()) + ' هـ<br>' +
      'يشتغل أوفلاين بعد أول فتح • ضيفه للشاشة الرئيسية<br>' +
      'نص المصحف: مشروع Tanzil • الصوت: everyayah.com<br>' +
      '<span class="q-deco">𝐄𝐋𝐅𝐈𝐍 𝟗𝟗</span></p>'
    );
  }

  async function viewMushaf() {
    await loadQ();
    const rows = Q.surahs.map((s) => surahRow(s)).join('');
    return (
      '<div class="q-reader-head"><div><h1>المصحف</h1><small>١١٤ سورة • الرسم العثماني</small></div>' +
        '<a class="q-icon-btn" href="#/listen">' + ICON.head + '</a></div>' +
      '<input class="q-search" id="q" placeholder="دوّر على سورة…" autocomplete="off">' +
      '<div class="q-list" id="surahs">' + rows + '</div>'
    );
  }

  async function viewReader(sn, an) {
    await loadQ();
    const s = surah(sn);
    if (!s) return '<div class="q-empty">السورة مش موجودة</div>';
    const body = s.ayahs.map((t, i) => {
      const a = i + 1;
      return '<span class="q-ayah" data-s="' + sn + '" data-a="' + a + '">' + esc(t.trim()) +
        '<span class="q-num">' + AR(a) + '</span></span> ';
    }).join('');
    DB.last = { s: sn, a: an || 1 };
    save();
    return (
      '<div class="q-reader-head">' +
        '<a class="q-icon-btn" href="#/mushaf">' + ICON.back + '</a>' +
        '<div style="text-align:center;flex:1"><h1>' + esc(s.plain) + '</h1><small>' + s.type + ' • ' + AR(s.count) + ' آية</small></div>' +
        '<a class="q-icon-btn gold" href="#/listen/' + sn + '">' + ICON.head + '</a>' +
      '</div>' +
      (sn !== 9 && sn !== 1 ? '<div class="q-basmala">' + Q.basmala + '</div>' : '') +
      '<div class="q-mushaf" id="mushaf">' + body + '</div>' +
      '<p class="q-foot">اضغط على أي آية للاستماع أو للنسخ أو لعمل فيديو</p>'
    );
  }

  async function viewListen(sn, an) {
    await loadQ();
    const s = surah(sn || (DB.last ? DB.last.s : 1));
    const a = an || (DB.last && DB.last.s === s.n ? DB.last.a : 1);
    if (P.s !== s.n) { P.s = s.n; P.a = a; }
    else if (!audio.src) { P.a = a; }
    const list = s.ayahs.map((t, i) => {
      const n = i + 1;
      return '<span class="q-ayah" data-s="' + s.n + '" data-a="' + n + '">' + esc(t.trim()) +
        '<span class="q-num">' + AR(n) + '</span></span> ';
    }).join('');
    return (
      '<div class="q-reader-head">' +
        '<a class="q-icon-btn" href="#/mushaf">' + ICON.back + '</a>' +
        '<div style="text-align:center;flex:1"><h1>التلاوة</h1><small>' + esc(s.plain) + ' • ' + AR(s.count) + ' آية</small></div>' +
        '<a class="q-icon-btn" href="#/read/' + s.n + '">' + ICON.book + '</a>' +
      '</div>' +

      '<div class="q-card">' +
        '<div class="q-now">' +
          '<div class="q-art">' + AR(s.n) + '</div>' +
          '<div class="q-now-meta"><b id="np-ayah">آية ' + AR(P.a || 1) + ' — ' + esc(s.plain) + '</b>' +
            '<span>' + esc(reciterName()) + '</span><em id="np-state">' + (P.playing ? 'شغّال دلوقتي' : 'جاهز') + '</em></div>' +
        '</div>' +
        '<div class="q-progress"><i id="pp-fill"></i></div>' +
        '<div class="q-times"><span id="pp-cur">٠:٠٠</span><span id="pp-dur">٠:٠٠</span></div>' +
        '<div class="q-controls">' +
          '<button class="q-icon-btn" id="pp-repeat" title="تكرار الآية" aria-pressed="' + (P.repeat ? 'true' : 'false') + '">' + ICON.repeat + '</button>' +
          '<button class="q-icon-btn" id="pp-prev">' + ICON.prev + '</button>' +
          '<button class="q-play" id="pp-play">' + (P.playing ? ICON.pause : ICON.play) + '</button>' +
          '<button class="q-icon-btn" id="pp-next">' + ICON.next + '</button>' +
          '<button class="q-icon-btn" id="pp-dl" title="نزّل السورة">↓</button>' +
        '</div>' +
      '</div>' +

      '<div class="q-section">' +
        '<div class="q-section-head"><h2>القارئ</h2><span class="q-more" id="dl-state"></span></div>' +
        '<div class="q-chips" id="reciters">' +
          RECITERS.map((r) => '<button class="q-chip' + (r.id === DB.reciter ? ' on' : '') + '" data-rec="' + r.id + '">' + r.name + '</button>').join('') +
        '</div>' +
      '</div>' +

      '<div class="q-card" style="margin-top:6px">' +
        '<div class="q-section-head" style="margin-bottom:8px"><h2>نص السورة</h2><span class="q-more">اضغط آية تسمعها</span></div>' +
        '<div class="q-mushaf" id="listen-list">' + list + '</div>' +
      '</div>' +
      '<p class="q-foot">الصوت من everyayah.com (مجاني ومفتوح) • أول تشغيل بيحتاج نت</p>'
    );
  }

  async function viewWird() {
    await loadQ();
    const w = ensureWird();
    const p = wirdProgress();
    const s = surah(w.s);
    const pct = Math.round((p.done / p.count) * 100);
    const rows = [];
    for (let a = w.from; a < w.from + w.count; a++) {
      const done = !!w.done[a];
      rows.push(
        '<div class="q-wird-ayah' + (done ? ' done' : '') + '" data-wird="' + a + '">' +
        '<span class="q-check">' + ICON.check + '</span>' +
        '<span class="q-wird-text">' + esc(ayahText(w.s, a)) + '<span class="q-num">' + AR(a) + '</span></span>' +
        '</div>'
      );
    }
    return (
      '<div class="q-reader-head"><div><h1>وردي</h1><small>' + esc(hijri()) + '</small></div>' +
        '<div class="q-icon-btn gold" style="cursor:default">' + ICON.star + '</div></div>' +

      '<div class="q-card q-hero">' +
        '<div><h1 style="font-size:19px">' + (p.done >= p.count ? 'خلصت ورد النهاردة' : 'ورد النهاردة') + '</h1>' +
        '<p>' + AR(w.count) + ' آيات من سورة ' + esc(s.plain) + '</p>' +
        '<div class="q-cta-row"><a class="q-btn q-btn-gold" href="#/read/' + w.s + '/' + w.from + '">افتح في المصحف</a></div></div>' +
        '<div class="q-ring" style="--p:' + pct + '"><b>' + AR(p.done) + '/' + AR(p.count) + '<span>آية</span></b></div>' +
      '</div>' +

      '<div class="q-stat-row">' +
        '<div class="q-stat"><b>' + AR(w.streak || 0) + '</b><span>أيام متتابعة</span></div>' +
        '<div class="q-stat"><b>' + AR(p.count - p.done) + '</b><span>فاضل النهاردة</span></div>' +
        '<div class="q-stat"><b>' + AR(w.count) + '</b><span>آيات الورد</span></div>' +
      '</div>' +

      '<div class="q-section"><div class="q-section-head"><h2>آيات الورد</h2><span class="q-more">اضغط على الآية لما تخلصها</span></div>' +
        rows.join('') + '</div>' +
      '<p class="q-foot">الورد بيتغير كل يوم لوحده • التقدّم محفوظ على جهازك</p>'
    );
  }

  async function viewStory(sn, an) {
    await loadQ();
    const s0 = sn || (DB.last ? DB.last.s : 1);
    const a0 = an || (DB.last && DB.last.s === s0 ? DB.last.a : 1);
    const opts = Q.surahs.map((s) => '<option value="' + s.n + '"' + (s.n === s0 ? ' selected' : '') + '>' + AR(s.n) + ' — ' + esc(s.plain) + '</option>').join('');
    return (
      '<div class="q-reader-head"><a class="q-icon-btn" href="#/">' + ICON.back + '</a>' +
        '<div style="text-align:center;flex:1"><h1>فيديو ستوري</h1><small>آية → فيديو ٩:١٦ جاهز للنشر</small></div>' +
        '<div style="width:40px"></div></div>' +

      '<div class="q-card">' +
        '<div class="q-grid2">' +
          '<div class="q-field"><label>السورة</label><select class="q-select" id="st-surah">' + opts + '</select></div>' +
          '<div class="q-field"><label>الآية</label><select class="q-select" id="st-ayah"></select></div>' +
        '</div>' +
        '<div class="q-field" style="margin:10px 0 0"><label>الخلفية</label>' +
          '<div class="q-chips" id="st-tpl">' +
            '<button class="q-chip on" data-tpl="night">ليل ونجوم</button>' +
            '<button class="q-chip" data-tpl="dawn">فجر ذهبي</button>' +
            '<button class="q-chip" data-tpl="glass">زجاج أخضر</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="q-stage"><canvas id="st-canvas" width="1080" height="1920"></canvas></div>' +

      '<div class="q-cta-row" style="margin-top:4px">' +
        '<button class="q-btn q-btn-gold q-btn-block" id="st-record">🎬 سجّل الفيديو</button>' +
      '</div>' +
      '<div class="q-cta-row" style="margin-top:8px">' +
        '<button class="q-btn" id="st-poster" style="flex:1;justify-content:center">احفظ صورة</button>' +
        '<button class="q-btn" id="st-copy" style="flex:1;justify-content:center">انسخ الآية</button>' +
      '</div>' +
      '<div id="st-out"></div>' +
      '<p class="q-note">الفيديو بيتعمل جوه المتصفح (٩ ثواني، ١٠٨٠×١٩٢٠) ومش محتاج سيرفر. لو الصوت مش بيروح مع الفيديو على متصفحك، الفيديو ينزل سايلنت والصورة تفضل شغالة.</p>'
    );
  }

  /* ---------------- story canvas ---------------- */
  const ST = { tpl: 'night', s: 1, a: 1, raf: null, stars: null };

  function stars() {
    if (ST.stars) return ST.stars;
    const out = [];
    for (let i = 0; i < 90; i++) {
      out.push({ x: Math.random(), y: Math.random() * 0.78, r: Math.random() * 2.4 + 0.6, p: Math.random() * 6.28, sp: 0.6 + Math.random() * 1.6 });
    }
    ST.stars = out;
    return out;
  }

  const TPL = {
    night: { a: '#0b1330', b: '#04060f', ink: '#f7e3b0', sub: '#9fb0d4', glow: 'rgba(233,201,124,0.35)' },
    dawn: { a: '#2a1236', b: '#c96f3f', ink: '#fff4e0', sub: '#ffd9b0', glow: 'rgba(255,180,110,0.45)' },
    glass: { a: '#052b26', b: '#03100f', ink: '#d7fff7', sub: '#8fd8cc', glow: 'rgba(95,211,196,0.35)' }
  };

  function wrap(ctx, text, maxW) {
    const words = text.split(/\s+/);
    const lines = [];
    let line = '';
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; }
      else line = t;
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawStory(ctx, tms, verse, meta) {
    const W = 1080, H = 1920;
    const tpl = TPL[ST.tpl];
    const g = ctx.createLinearGradient(0, 0, W * 0.4, H);
    g.addColorStop(0, tpl.a);
    g.addColorStop(1, tpl.b);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // glow
    const rg = ctx.createRadialGradient(W * 0.5, H * 0.32, 20, W * 0.5, H * 0.32, W * 0.9);
    rg.addColorStop(0, tpl.glow);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);

    // stars
    for (const st of stars()) {
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(tms / 1000 * st.sp + st.p));
      ctx.globalAlpha = tw * 0.8;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(st.x * W, st.y * H, st.r, 0, 6.2832);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // crescent
    ctx.save();
    ctx.shadowColor = tpl.glow;
    ctx.shadowBlur = 70;
    ctx.fillStyle = tpl.ink;
    ctx.beginPath();
    ctx.arc(W * 0.5, H * 0.13, 92, 0, 6.2832);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = tpl.a;
    ctx.beginPath();
    ctx.arc(W * 0.5 + 34, H * 0.13 - 16, 84, 0, 6.2832);
    ctx.fill();

    // verse
    const intro = Math.min(1, tms / 900);
    const ease = 1 - Math.pow(1 - intro, 3);
    let size = 132;
    let lines = [];
    do {
      ctx.font = '400 ' + size + 'px AmiriQuran, serif';
      lines = wrap(ctx, verse, W - 180);
      if (lines.length > 8) size -= 7;
    } while (lines.length > 8 && size > 44);

    const lh = size * 1.85;
    const blockH = lines.length * lh;
    let y = H * 0.5 - blockH / 2 + size;
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.globalAlpha = ease;
    ctx.fillStyle = tpl.ink;
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 24;
    for (const ln of lines) {
      ctx.fillText(ln, W / 2, y + (1 - ease) * 40);
      y += lh;
    }
    ctx.shadowBlur = 0;

    // footer
    ctx.globalAlpha = Math.min(1, Math.max(0, (tms - 500) / 700));
    ctx.fillStyle = tpl.sub;
    ctx.font = '600 34px CairoX, sans-serif';
    ctx.fillText('سورة ' + meta.plain + ' — آية ' + AR(meta.a), W / 2, H - 210);

    ctx.globalAlpha = 0.85;
    ctx.font = '700 30px CairoX, sans-serif';
    ctx.fillStyle = tpl.ink;
    ctx.fillText('𝐄𝐋𝐅𝐈𝐍 𝟗𝟗', W / 2, H - 130);
    ctx.globalAlpha = 1;
    ctx.direction = 'ltr';
  }

  function animateStory() {
    const c = $('#st-canvas');
    if (!c) return;
    const ctx = c.getContext('2d');
    const meta = { plain: surah(ST.s).plain, a: ST.a };
    const t0 = performance.now();
    const loop = (t) => {
      if (!$('#st-canvas')) return;
      drawStory(ctx, t - t0, ayahText(ST.s, ST.a), meta);
      ST.raf = requestAnimationFrame(loop);
    };
    if (ST.raf) cancelAnimationFrame(ST.raf);
    ST.raf = requestAnimationFrame(loop);
  }

  async function recordStory() {
    const c = $('#st-canvas');
    if (!c) return;
    if (typeof MediaRecorder === 'undefined' || !c.captureStream) {
      toast('المتصفح ده مش بيدعم تسجيل الفيديو — استخدم "احفظ صورة"');
      return;
    }
    const btn = $('#st-record');
    btn.disabled = true;
    btn.textContent = 'بيسجّل… استنى ٩ ثواني';
    const out = $('#st-out');
    out.innerHTML = '';

    let audioCtx = null, src = null, dest = null;
    let withAudio = false;
    try {
      const res = await fetch(audioUrl(ST.s, ST.a), { mode: 'cors' });
      const buf = await res.arrayBuffer();
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const ab = await audioCtx.decodeAudioData(buf);
      dest = audioCtx.createMediaStreamDestination();
      src = audioCtx.createBufferSource();
      src.buffer = ab;
      src.connect(dest);
      withAudio = true;
    } catch (e) { withAudio = false; }

    const vStream = c.captureStream(30);
    const tracks = vStream.getVideoTracks().concat(withAudio ? dest.stream.getAudioTracks() : []);
    const stream = new MediaStream(tracks);
    const mimes = ['video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    const mime = mimes.find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } }) || '';
    let rec;
    try {
      rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6000000 } : undefined);
    } catch (e) {
      toast('التسجيل مش متاح على المتصفح ده');
      btn.disabled = false; btn.textContent = '🎬 سجّل الفيديو';
      return;
    }
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      const type = rec.mimeType || mime || 'video/webm';
      const blob = new Blob(chunks, { type });
      const url = URL.createObjectURL(blob);
      const ext = type.indexOf('mp4') > -1 ? 'mp4' : 'webm';
      const name = 'noor-' + ST.s + '-' + ST.a + '.' + ext;
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      out.innerHTML =
        '<div class="q-card" style="margin-top:12px">' +
          '<video src="' + url + '" controls playsinline style="width:100%;border-radius:16px"></video>' +
          '<div class="q-cta-row"><a class="q-btn q-btn-gold" href="' + url + '" download="' + name + '">حمّل الفيديو</a>' +
          '<span class="q-note" style="margin:12px 0 0">' + (withAudio ? 'بصوت التلاوة' : 'سايلنت — الصوت مش متاح من المصدر في المتصفح ده') + ' • ' + Math.round(blob.size / 1024) + ' كيلو</span></div>' +
        '</div>';
      btn.disabled = false;
      btn.textContent = '🎬 سجّل تاني';
      if (audioCtx) audioCtx.close().catch(() => {});
    };
    rec.start();
    if (withAudio) { try { src.start(); } catch (e) {} }
    setTimeout(() => { try { rec.stop(); } catch (e) {} if (src) { try { src.stop(); } catch (e) {} } }, 9000);
  }

  /* ---------------- router ---------------- */
  const TABS = ['home', 'mushaf', 'listen', 'wird', 'story'];
  let currentTab = 'home';

  function setTab(name) {
    currentTab = name;
    $$('#tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === name));
  }

  async function render() {
    closeSheet();
    const h = location.hash.replace(/^#/, '') || '/';
    let html = '';
    try {
      if (h === '/' || h === '') { setTab('home'); html = await viewHome(); }
      else if (/^\/mushaf/.test(h)) { setTab('mushaf'); html = await viewMushaf(); }
      else if (/^\/read\/(\d+)/.test(h)) { setTab('mushaf'); const m = h.match(/^\/read\/(\d+)(?:\/(\d+))?/); html = await viewReader(+m[1], m[2] ? +m[2] : 1); }
      else if (/^\/listen/.test(h)) { setTab('listen'); const m = h.match(/^\/listen(?:\/(\d+))?(?:\/(\d+))?/); html = await viewListen(m && m[1] ? +m[1] : null, m && m[2] ? +m[2] : null); }
      else if (/^\/wird/.test(h)) { setTab('wird'); html = await viewWird(); }
      else if (/^\/story/.test(h)) { setTab('story'); const m = h.match(/^\/story(?:\/(\d+))?(?:\/(\d+))?/); html = await viewStory(m && m[1] ? +m[1] : null, m && m[2] ? +m[2] : null); }
      else { setTab('home'); html = await viewHome(); }
    } catch (e) {
      html = '<div class="q-empty">حصلت مشكلة في التحميل.<br>اتأكد من النت وجرّب تحديث الصفحة.</div>';
    }
    app.innerHTML = html;
    bind();
    window.scrollTo({ top: 0 });
  }

  function bind() {
    // mushaf search
    const search = $('#q');
    if (search) {
      search.addEventListener('input', () => {
        const v = search.value.trim();
        const list = $('#surahs');
        if (!Q) return;
        const rows = Q.surahs.filter((s) => !v || s.plain.indexOf(v) > -1 || String(s.n) === v || s.en.toLowerCase().indexOf(v.toLowerCase()) > -1);
        list.innerHTML = rows.length ? rows.map((s) => surahRow(s)).join('') : '<div class="q-empty">مفيش سورة بالاسم ده</div>';
      });
    }

    // ayah taps
    $$('.q-ayah').forEach((el) => {
      el.addEventListener('click', () => {
        const s = +el.dataset.s, a = +el.dataset.a;
        DB.last = { s, a };
        save();
        openSheet(
          '<h3>' + esc(surah(s).plain) + ' — آية ' + AR(a) + '</h3>' +
          '<p>' + esc(ayahText(s, a).slice(0, 90)) + '…</p>' +
          '<div class="q-sheet-actions">' +
            '<button class="q-btn q-btn-gold" data-act="play">▶ اسمع من الآية دي</button>' +
            '<button class="q-btn" data-act="video">🎬 اعملها فيديو ستوري</button>' +
            '<button class="q-btn" data-act="copy">نسخ نص الآية</button>' +
            '<button class="q-btn q-btn-ghost" data-close="1">إغلاق</button>' +
          '</div>'
        );
        const act = (name, fn) => {
          const b = sheetEl.querySelector('[data-act="' + name + '"]');
          if (b) b.addEventListener('click', fn);
        };
        act('play', () => { closeSheet(); location.hash = '#/listen/' + s + '/' + a; setTimeout(() => playAyah(s, a), 120); });
        act('video', () => { closeSheet(); location.hash = '#/story/' + s + '/' + a; });
        act('copy', () => {
          copyText(ayahText(s, a) + ' (' + surah(s).plain + ': ' + a + ')');
          closeSheet();
        });
      });
    });

    // wird toggles
    $$('[data-wird]').forEach((el) => {
      el.addEventListener('click', () => {
        const a = +el.dataset.wird;
        toggleWirdAyah(a);
        render();
      });
    });

    // player controls
    const play = $('#pp-play');
    if (play) play.addEventListener('click', togglePlay);
    const prev = $('#pp-prev');
    if (prev) prev.addEventListener('click', () => nextAyah(-1));
    const next = $('#pp-next');
    if (next) next.addEventListener('click', () => nextAyah(1));
    const rep = $('#pp-repeat');
    if (rep) rep.addEventListener('click', () => {
      P.repeat = !P.repeat;
      rep.style.color = P.repeat ? 'var(--teal)' : '';
      toast(P.repeat ? 'هيكرر نفس الآية' : 'التكرار اتقفل');
    });
    const dl = $('#pp-dl');
    if (dl) dl.addEventListener('click', downloadSurah);

    // reciters
    $$('[data-rec]').forEach((b) => {
      b.addEventListener('click', () => {
        DB.reciter = b.dataset.rec;
        save();
        $$('[data-rec]').forEach((x) => x.classList.toggle('on', x === b));
        const wasPlaying = P.playing;
        if (wasPlaying && P.s) playAyah(P.s, P.a);
        toast('القارئ: ' + reciterName());
      });
    });

    // story
    const stSurah = $('#st-surah');
    if (stSurah) {
      ST.s = +stSurah.value;
      ST.a = 1;
      fillAyahSelect();
      animateStory();
      stSurah.addEventListener('change', () => { ST.s = +stSurah.value; ST.a = 1; fillAyahSelect(); animateStory(); });
      const stAyah = $('#st-ayah');
      stAyah.addEventListener('change', () => { ST.a = +stAyah.value; animateStory(); });
      $$('#st-tpl [data-tpl]').forEach((b) => {
        b.addEventListener('click', () => {
          ST.tpl = b.dataset.tpl;
          $$('#st-tpl [data-tpl]').forEach((x) => x.classList.toggle('on', x === b));
          animateStory();
        });
      });
      $('#st-record').addEventListener('click', recordStory);
      $('#st-poster').addEventListener('click', () => {
        const c = $('#st-canvas');
        c.toBlob((blob) => {
          if (!blob) { toast('مش قادر أعمل الصورة'); return; }
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url; a.download = 'noor-' + ST.s + '-' + ST.a + '.png';
          document.body.appendChild(a); a.click(); a.remove();
          toast('الصورة نزلت');
        }, 'image/png');
      });
      $('#st-copy').addEventListener('click', () => copyText(ayahText(ST.s, ST.a) + ' (' + surah(ST.s).plain + ': ' + ST.a + ')'));
    }
  }

  function fillAyahSelect() {
    const sel = $('#st-ayah');
    if (!sel) return;
    const s = surah(ST.s);
    sel.innerHTML = s.ayahs.map((_, i) => '<option value="' + (i + 1) + '"' + (i + 1 === ST.a ? ' selected' : '') + '>آية ' + (i + 1) + '</option>').join('');
  }

  function copyText(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(() => toast('اتنسخت')).catch(() => toast('مش قادر أنسخ'));
    } else {
      toast('النسخ مش متاح هنا');
    }
  }

  async function downloadSurah() {
    if (!P.s || !Q) { toast('اختار سورة الأول'); return; }
    const s = surah(P.s);
    const label = $('#dl-state');
    if (!('caches' in window)) { toast('التنزيل مش متاح على المتصفح ده'); return; }
    toast('بننزّل ' + s.count + ' آية… سيب الصفحة مفتوحة');
    let ok = 0;
    const cache = await caches.open('noor-audio');
    for (let a = 1; a <= s.count; a++) {
      const u = audioUrl(P.s, a);
      try {
        const hit = await cache.match(u, { ignoreVary: true });
        if (!hit) {
          const r = await fetch(u, { mode: 'cors' });
          if (r.ok) await cache.put(u, r.clone());
        }
        ok++;
      } catch (e) { /* skip */ }
      if (label) label.textContent = AR(ok) + '/' + AR(s.count);
    }
    toast('خلصنا: ' + ok + ' آية بقت أوفلاين');
    if (label) label.textContent = 'أوفلاين ✓';
  }

  /* ---------------- boot ---------------- */
  function makeStars() {
    const host = $('#stars');
    if (!host) return;
    let html = '';
    for (let i = 0; i < 70; i++) {
      const size = (Math.random() * 2 + 0.8).toFixed(1);
      html += '<span class="q-star" style="left:' + (Math.random() * 100).toFixed(2) + '%;top:' + (Math.random() * 70).toFixed(2) + '%;width:' + size + 'px;height:' + size + 'px;animation-delay:' + (Math.random() * 4).toFixed(2) + 's"></span>';
    }
    host.innerHTML = html;
  }

  window.addEventListener('hashchange', render);

  (async () => {
    makeStars();
    await loadQ().catch(() => {});
    ensureWird();
    render();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  })();
})();
