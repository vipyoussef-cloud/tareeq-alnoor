# طريق النور — Tareeq Alnoor

Static Quran web app (PWA), Arabic RTL, no backend, no build step, no money.
Built for the audience of the TikTok page @elfin99.

## What is inside

- `index.html` — app shell (hash router, bottom tabs).
- `css/style.css` — dark glass theme, night-sky background, gold crescent.
- `js/app.js` — all screens and logic (home, mushaf, reader, player, wird, story video).
- `data/quran.json` — full Uthmani text, 114 surahs / 6236 ayahs, ~1.3 MB, built once from api.alquran.cloud.
- `fonts/amiri-quran.woff2` — Amiri Quran, for the mushaf text.
- `fonts/cairo-400.woff2` — Cairo variable, UI text.
- `icons/` — 192, 512 and maskable icons.
- `manifest.webmanifest` + `sw.js` — installable PWA, offline shell + audio cache.

## Run it locally

    python3 -m http.server 8123
    # open http://127.0.0.1:8123/

Any static host works (HTTPS is needed for install + service worker).
Nothing here talks to a server of ours: the only network calls are the ayah
mp3 files on everyayah.com.

## Real vs placeholder

Real: mushaf text, 5 reciters streamed ayah by ayah, wird with streak saved on
the device, story video rendered and recorded in the browser (canvas +
MediaRecorder, 1080x1920, 9 s, with the ayah audio when the browser allows),
offline shell and offline reader.

Limits: audio needs the network the first time each ayah plays (a "download
surah" button fills the cache). Video export is webm on most browsers, mp4
where the browser supports it. No tafsir, no search inside the text yet.

## Text and audio sources

- Quran text: Tanzil project (tanzil.net) via api.alquran.cloud — free for
  non-commercial use with attribution.
- Recitation: everyayah.com (free, CORS-enabled).
