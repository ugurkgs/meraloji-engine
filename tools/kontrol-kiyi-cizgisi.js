'use strict';
// Kıyı adı, kıyı yönü ve deniz bölgesi sınırı denetimi. Çalıştır: node tools/kontrol-kiyi-cizgisi.js
const fs = require('fs'), path = require('path'), kc = require('../kiyicizgisi');
let hata = 0;
const bak = (ad, ok, ek = '') => { if (!ok) hata++; console.log(`${ok ? '✓' : '✗'} ${ad} ${ek}`); };

bak('veri yüklendi', kc.hazir && kc.noktaSayisi > 30000, kc.noktaSayisi + ' nokta');
for (const [la, lo, ilce, yer] of [
    [36.258, 29.413, 'Kaş', 'Kalkan'], [37.9778, 27.2480, 'Selçuk', 'Zeytinköy'],
    [38.0603, 27.0002, 'Menderes', 'Gümüldür'], [38.937, 26.9200, 'Dikili', 'Çandarlı'],
    [36.957, 27.30, 'Bodrum', 'Akyarlar'], [40.147, 26.395, 'Çanakkale', null],
    [41.99, 33.76, 'İnebolu', null], [42.10, 34.95, 'Sinop', null],
    [36.45, 28.24, 'Rodos', ''], [36.197, 29.64, 'Kaş', null], [37.35, 27.27, 'Didim', null],
    [36.15, 29.59, 'Meis', ''], [40.62, 22.94, 'Selanik', ''], [37.93, 23.62, 'Pire', ''], [35.35, 25.13, 'Kandiye', ''],
    [39.87, 25.05, 'Limni Myrina', ''], [40.78, 24.71, 'Taşoz', ''], [40.15, 24.35, 'Aynaroz', ''], [39.62, 19.93, 'Korfu', '']]) {
    const r = kc.kiyiAdi(la, lo, 45);
    bak(`ad ${la}, ${lo}`, r && r.ilce === ilce && (yer === null || r.yer === yer), r && `${r.ilce} ${r.yer} (${r.km.toFixed(1)} km)`);
}
bak('kıyıdan 45 km uzak: ad yok', kc.kiyiAdi(43.0, 33.0, 45) === null);
bak('yurt dışı uzak nokta: ad yok', kc.kiyiAdi(35.8, -5.8, 45) === null);
bak('geçersiz koordinat', kc.kiyiAdi(NaN, 27, 45) === null);

const veri = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'kiyi-cizgisi.json'), 'utf8')).adlar.filter(a => a[0] === 'GR');
bak('Yunan adları üç dilde dolu, yer boş', veri.length > 1500 && veri.every(a => a[1] && !a[2] && a[3] && a[4]), veri.length + ' ad');
bak('Yunan adlarında alfabe karışmıyor', veri.every(a => !/[α-ωΑ-Ω]/.test(a[1] + a[3]) && !/[a-z]/i.test(a[4])));

// Düz kıyılarda beklenen yön (denizden kıyıya doğru)
for (const [ad, la, lo, bek] of [['Akçakoca', 41.098, 31.12, 180], ['Konyaaltı', 36.855, 30.655, 0], ['Pamucak', 37.945, 27.258, 90]]) {
    const r = kc.kiyiYonu(la, lo, 2), f = r ? Math.abs((r.onshoreBearing - bek + 540) % 360 - 180) : 999;
    bak(`yön ${ad}`, f <= 45, r && `${Math.round(r.onshoreBearing)}° (${r.distanceKm} km)`);
}
bak('2 km dışında yön yok', kc.kiyiYonu(43.0, 33.0, 2) === null);

// server.js'teki getRegion ile aynı sıra: ilk içine düşen kazanır
const bolge = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'tr-sea-regions.json'), 'utf8')).features;
const icinde = (la, lo, h) => {
    let c = false;
    for (let i = 0, j = h.length - 1; i < h.length; j = i++) {
        const [xi, yi] = h[i], [xj, yj] = h[j];
        if ((yi > la) !== (yj > la) && lo < (xj - xi) * (la - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
};
for (const [ad, la, lo, bek] of [
    ['Çanakkale', 40.15, 26.38, 'MARMARA'], ['Gelibolu', 40.40, 26.68, 'MARMARA'], ['Saros içi', 40.61, 26.83, 'EGE'],
    ['Bozcaada', 39.83, 26.0, 'EGE'], ['Erdek', 40.39, 27.78, 'MARMARA'], ['Boğaz', 41.13, 29.08, 'MARMARA'],
    ['Rumeli Feneri dışı', 41.25, 29.13, 'KARADENİZ'], ['Kumburgaz', 41.0, 28.45, 'MARMARA'], ['İğneada', 41.87, 28.05, 'KARADENİZ'],
    ['Marmaris', 36.82, 28.27, 'EGE'], ['Fethiye', 36.65, 29.08, 'AKDENİZ'], ['Sinop', 42.05, 35.2, 'KARADENİZ']]) {
    const f = bolge.find(b => icinde(la, lo, b.geometry.coordinates[0]));
    bak(`bölge ${ad}`, f && f.properties.name === bek, f && f.properties.name);
}

const t = process.hrtime.bigint();
for (let i = 0; i < 2000; i++) kc.kiyiAdi(36 + (i % 60) / 10, 26 + (i % 150) / 10, 45);
const ms = Number(process.hrtime.bigint() - t) / 2e9;
bak('hız', ms < 5, ms.toFixed(3) + ' ms/sorgu');

console.log(hata ? `\n${hata} HATA` : '\nHepsi geçti');
process.exit(hata ? 1 : 0);
