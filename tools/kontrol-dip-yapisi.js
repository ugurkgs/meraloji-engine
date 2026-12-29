// DİP YAPISI DENETİMİ — node tools/kontrol-dip-yapisi.js
'use strict';
const { dipBul, dipKutuda, haritadan, kiyidan, dipDurumu } = require('../dipyapisi');
let hata = 0;
const esit = (ad, g, b) => { const ok = g === b; if (!ok) hata++; console.log(`${ok ? '✓' : '✗'} ${ad}: ${g}${ok ? '' : ' (beklenen ' + b + ')'}`); };
console.log(dipDurumu());
// Ugur'un bildiği kumluklar (sığ)
esit('Selçuk kıyıları 0,5 m', dipBul(37.9525, 27.2657, 0.5), 'SAND');
esit('Pamucak 2 m', dipBul(37.9460, 27.2720, 2), 'SAND');
esit('Zeytinköy 2 m', dipBul(37.9778, 27.2510, 2), 'SAND');
// Uygulamanın Temmuz 2026 ekran görüntüleri (derin)
esit('Menderes açıkları 47,6 m', dipBul(38.0326, 27.0404, 47.6), 'SAND');
esit('Midilli batısı 51,5 m (harita artık tür belirtmiyor)', dipBul(39.2801, 25.8697, 51.5), null);
// Bilinen kumsal ve OSM'de işaretli kayalıklar
esit('Patara 3 m', dipBul(36.2590, 29.3040, 3), 'SAND');
esit('Kaş 3 m', dipBul(36.1568, 29.7634, 3), 'ROCK');
esit('Olimpos 3 m', dipBul(36.3802, 30.4871, 3), 'ROCK');
esit('Amasra 3 m', dipBul(41.7505, 32.3855, 3), 'ROCK');
// Kural
esit('Harita Kaş kıyısına çamur der', haritadan(36.1568, 29.7634), 'MUD');
esit('Kaş 60 m → harita', dipBul(36.1568, 29.7634, 60), 'MUD');
esit('Sığ ama işaretsiz → karışma', dipBul(36.74, 34.62, 10), null);
esit('Derinlik bilinmiyor, işaretsiz → karışma', dipBul(36.74, 34.62, null), null);
esit('20 m sığ sayılır', dipBul(36.74, 34.62, 20), null);
esit('Kutu dışı', dipKutuda(53.665, -4.2126), false);
esit('Bozuk girdi', dipBul('x', 27, 5), null);
const t = process.hrtime.bigint(); for (let i = 0; i < 20000; i++) dipBul(37.946 + (i % 100) / 1e4, 27.272, 3);
console.log('sorgu başına µs', Number(process.hrtime.bigint() - t) / 2e7);
process.exit(hata ? 1 : 0);
