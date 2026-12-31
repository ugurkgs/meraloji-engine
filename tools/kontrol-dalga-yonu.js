'use strict';
// Dalga yönü düzeltmesi ve kıyı yönü denetimi. Çalıştır: node tools/kontrol-dalga-yonu.js
const kc = require('../kiyicizgisi'), { dalgaYonuDuzelt, fark } = require('../dalgayonu');
let hata = 0;
const bak = (ad, ok, ek = '') => { if (!ok) hata++; console.log(`${ok ? '✓' : '✗'} ${ad} ${ek}`); };
// Kıyı kuzeyde (0°), deniz güneyde. Kıyıya tam dik gelen dalganın kaynağı 180°.
const yay = { acik: [], karaKm: {} };
for (let b = 0; b < 360; b += 22.5) (b > 90 && b < 270) ? yay.acik.push(b) : (yay.karaKm[b] = 0.5);
const d = (kaynak, der, T) => { const r = dalgaYonuDuzelt(kaynak, yay, der, T, 0); return r ? r.yon : kaynak; };
const aci = (...a) => fark(d(...a), 180);
bak('derin suda yön değişmez', dalgaYonuDuzelt(130, yay, 40, 4, 0) === null);
bak('uzun ölü dalga sığda dike yaklaşır', aci(120, 1.5, 9) < 25, aci(120, 1.5, 9) + '°');
bak('kısa rüzgâr dalgası çapraz kalır', aci(120, 1.5, 2.5) > 35, aci(120, 1.5, 2.5) + '°');
bak('sığlaştıkça dikleşir', aci(120, 1, 5) < aci(120, 3, 5) && aci(120, 3, 5) < aci(120, 8, 5), [1, 3, 8].map(x => aci(120, x, 5)).join('<'));
bak('taraf değişmez (doğu ve batı simetrik)', d(120, 1.5, 4) < 180 && d(240, 1.5, 4) === 360 - d(120, 1.5, 4));
bak('sığda kıyıdan uzaklaşan dalga çizilmez', [1, 45, 90, 270, 315, 359].every(k => aci(k, 2, 3) < 90), [1, 45, 90, 270, 315, 359].map(k => aci(k, 2, 3)).join(' '));
bak('periyot yoksa da çalışır', isFinite(d(120, 2, undefined)) && isFinite(d(120, 2, 0)));
bak('yay ya da yön yoksa dokunmaz', dalgaYonuDuzelt(120, null, 2, 3, 0) === null && dalgaYonuDuzelt(0, yay, 2, 3, 0) === null);
bak('kıyı yönü yoksa yaydan alır', dalgaYonuDuzelt(120, yay, 1, 6, null) !== null);
bak('tam sayı ve 1..360', [1, 90, 181, 359].every(k => { const r = dalgaYonuDuzelt(k, yay, 2, 6, 0); return !r || Number.isInteger(r.yon) && r.yon >= 1 && r.yon <= 360 && Number.isInteger(r.kaydirma); }));
// Kara tarafına düşen nokta kıyı yönünü ters çevirmez
for (const [ad, la, lo] of [['Akçakoca', 41.098, 31.12], ['Pamucak', 37.945, 27.258]]) {
    const a = kc.kiyiYonu(la, lo, 3), t = a.onshoreBearing * Math.PI / 180, km = a.distanceKm + 0.03;
    const k = kc.kiyiYonu(la + Math.cos(t) * km / 110.57, lo + Math.sin(t) * km / (111.32 * Math.cos(la * Math.PI / 180)), 3);
    bak(`kara tarafında yön aynı: ${ad}`, fark(a.onshoreBearing, k.onshoreBearing) < 60, `${Math.round(a.onshoreBearing)}° / ${Math.round(k.onshoreBearing)}°`);
}
console.log(hata ? `\n${hata} HATA` : '\nHepsi geçti');
process.exit(hata ? 1 : 0);
