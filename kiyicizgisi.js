'use strict';
// KIYI ÇİZGİSİ — kıyı adı ("Kaş Kalkan Kıyıları") ve kıyının baktığı yön.
// Veri: kiyi-cizgisi.json (OpenStreetMap, ODbL; üreten: tools/kiyi-verisi/).
//   Türkiye kıyısı ~330 m aralıkla noktalanmış; her noktada il, ilçe ve varsa köy/belde adı.
//   Yunanistan'ın bütün kıyısı da var (il = 'GR'): ~400 m aralık; birleşik ad ("Midilli Petra") ilce/en/el
//   alanlarında, yer hep boş (üreten: tools/kiyi-verisi/yunanistan.py).
// Eski yöntem: ad için 185 ilçe merkezi, yön için kaba il sınırının köşeleri (tr-cities.json).
// Dosya yoksa ya da KIYI_CIZGISI=kapali ise hazir=false; server.js eski yönteme döner.
const fs = require('fs');
const path = require('path');

const KM_ENLEM = 110.57;
const HUCRE = 0.1;                       // derece
const TARAF_KM = 0.2;                    // kıyıya bu kadar yakında nokta çizginin kara tarafında kalabilir
const KIYI_KM = 4;                       // bu mesafeye kadar "Kıyıları", ötesi "Açıkları"
let hazir = false, adlar = [];
let LA = [], LO = [], AD = [], BAG = []; // BAG[i]: i ile i+1 aynı çizgide mi
const izgara = new Map();
const anahtar = (a, b) => a * 10000 + b;

function yukle(dosya) {
    const v = JSON.parse(fs.readFileSync(dosya, 'utf8'));
    adlar = v.adlar;
    for (const [d, r] of v.cizgiler) {
        let x = 0, y = 0;
        const n = d.length / 2, bas = LA.length;
        for (let i = 0; i < n; i++) {
            x += d[2 * i]; y += d[2 * i + 1];
            LO.push(x / v.olcek); LA.push(y / v.olcek); BAG.push(i < n - 1);
        }
        for (let i = 0; i < r.length; i += 2) for (let k = 0; k < r[i + 1]; k++) AD.push(r[i]);
        if (AD.length !== LA.length) throw new Error('ad sayısı nokta sayısını tutmuyor');
        for (let i = bas; i < LA.length; i++) {
            const k = anahtar(Math.floor(LA[i] / HUCRE), Math.floor(LO[i] / HUCRE));
            if (!izgara.has(k)) izgara.set(k, []);
            izgara.get(k).push(i);
        }
    }
    hazir = LA.length > 0;
}

try {
    if (process.env.KIYI_CIZGISI !== 'kapali') yukle(path.join(__dirname, 'kiyi-cizgisi.json'));
} catch (e) {
    hazir = false;
    console.warn('[KIYI] kiyi-cizgisi.json okunamadı, eski yöntem kullanılıyor: ' + e.message);
}

// maxKm içindeki en yakın kıyı noktası: { i, km } ya da null.
function enYakinNokta(lat, lon, maxKm) {
    if (!hazir || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const kx = KM_ENLEM * Math.cos(lat * Math.PI / 180) * 1.0068, hucreKm = HUCRE * kx;
    const a0 = Math.floor(lat / HUCRE), b0 = Math.floor(lon / HUCRE);
    let en = Infinity, iyi = -1;
    // Halka halka genişler; r. halkadaki her nokta en az (r-1) hücre uzaktadır.
    for (let r = 0; (r - 1) * hucreKm <= Math.min(maxKm, en); r++) {
        for (let a = a0 - r; a <= a0 + r; a++) {
            const kenar = Math.abs(a - a0) === r;
            for (let b = b0 - r; b <= b0 + r; b += kenar || r === 0 ? 1 : 2 * r) {
                const l = izgara.get(anahtar(a, b));
                if (!l) continue;
                for (const i of l) {
                    const d = Math.hypot((LO[i] - lon) * kx, (LA[i] - lat) * KM_ENLEM);
                    if (d < en) { en = d; iyi = i; }
                }
            }
        }
    }
    return iyi >= 0 && en <= maxKm ? { i: iyi, km: en } : null;
}

// En yakın kıyının adı: { km, kiyi, il, ilce, yer, en, el } ya da null.
function kiyiAdi(lat, lon, maxKm) {
    const n = enYakinNokta(lat, lon, maxKm);
    if (!n) return null;
    const [il, ilce, yer, en, el] = adlar[AD[n.i]];
    return { km: n.km, kiyi: n.km <= KIYI_KM, il, ilce, yer: yer || '', en, el };
}

// Kıyı çizgisine en kısa doğru: { onshoreBearing, distanceKm } ya da null.
function kiyiYonu(lat, lon, maxKm) {
    const n = enYakinNokta(lat, lon, maxKm + 0.5);
    if (!n) return null;
    const kx = KM_ENLEM * Math.cos(lat * Math.PI / 180) * 1.0068;
    const xy = i => [(LO[i] - lon) * kx, (LA[i] - lat) * KM_ENLEM];
    let [x, y] = xy(n.i), en = n.km, yan = 0, uc = false;
    for (const i of [n.i - 1, n.i]) {
        if (i < 0 || !BAG[i]) continue;
        const [x1, y1] = xy(i), [x2, y2] = xy(i + 1), dx = x2 - x1, dy = y2 - y1;
        const u = dx * dx + dy * dy;
        const t = u ? Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / u)) : 0;
        const px = x1 + t * dx, py = y1 + t * dy, d = Math.hypot(px, py);
        // OSM kıyı çizgisinde kara hep solda. En yakın yer iki parçanın köşesiyse
        // parçaya daha dik bakan karar verir.
        const c = u ? (dy * x1 - dx * y1) / Math.sqrt(u) : 0;   // > 0: nokta solda, karada
        if (d < en - 1e-9 || Math.abs(d - en) <= 1e-9 && Math.abs(c) > Math.abs(yan)) {
            yan = c;
            uc = t === 0 && !BAG[i - 1] || t === 1 && !BAG[i + 1];   // çizginin ucunda taraf belli olmaz
        }
        if (d < en) { en = d; x = px; y = py; }
    }
    if (en > maxKm) return null;
    // Çizgi ~330 m aralıklı; kıyıya dokunan parmak kara tarafına düşebilir. Yön yine denizden karaya.
    // Uzakta taraf bilgisine güvenilmez (adacık, mendirek), orada nokta zaten denizdedir.
    if (yan > 0 && !uc && en < TARAF_KM) { x = -x; y = -y; }
    return {
        onshoreBearing: (Math.atan2(x, y) * 180 / Math.PI + 360) % 360,
        distanceKm: parseFloat(en.toFixed(2))
    };
}

module.exports = { kiyiAdi, kiyiYonu, KIYI_KM, get hazir() { return hazir; }, get noktaSayisi() { return LA.length; } };
