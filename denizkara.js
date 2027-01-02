'use strict';
// DENİZ Mİ, KARA MI — OpenStreetMap kıyısından (ODbL). Türkiye, Kıbrıs, Yunanistan, komşu kıyılar.
// Veri: deniz-kara.bin.gz (üreten ve dosya biçimi: tools/deniz-kara/uret.py), ~4 m hassasiyet.
// Neden: EMODnet hücresi ~115 m; kıyıya 50 m'den yakın gerçek deniz noktalarının %65'ine "kara" diyor.
// OSM'de göller ve nehirler kara sayılır → false. Kapsam dışı, dosya yok ya da DENIZ_KARA=kapali → null
// ve server.js eski kurala döner.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

let m = null, bayrak, yer, v;   // yer[k]: kıyı hücresinin v içindeki başlangıcı (int16 dizini)
let hata = null;

function yukle(dosya) {
    const b = zlib.gunzipSync(fs.readFileSync(dosya));
    const n = b.readUInt32LE(0), bas = JSON.parse(b.toString('utf8', 4, 4 + n));
    const hucreler = bas.ny * bas.nx, veri = 4 + n + hucreler;
    if (!(hucreler > 0) || b.length < veri) throw new Error('dosya eksik');
    const bay = Uint8Array.prototype.slice.call(b, 4 + n, veri);
    const d = new Int16Array((b.length - veri) >> 1);
    for (let i = 0; i < d.length; i++) d[i] = b.readInt16LE(veri + 2 * i);
    const y = new Int32Array(hucreler).fill(-1);
    let p = 0;
    for (let k = 0; k < hucreler; k++) {
        if (bay[k] !== 2) continue;
        y[k] = p;
        const h = d[p] & 0xffff;
        let kose = 0;
        for (let i = 1; i <= h; i++) kose += d[p + i] & 0xffff;
        p += 1 + h + 2 * kose;
    }
    if (p !== d.length) throw new Error('kıyı verisi başlıkla uyuşmuyor');
    bayrak = bay; yer = y; v = d; m = bas;
}

try {
    if (process.env.DENIZ_KARA !== 'kapali') yukle(path.join(__dirname, 'deniz-kara.bin.gz'));
    else hata = 'DENIZ_KARA=kapali';
} catch (e) {
    m = null;
    hata = e.message;
}

/** true = deniz, false = kara, null = bilinmiyor (kapsam dışı ya da veri yok). */
function denizMi(lat, lon) {
    lat = parseFloat(lat); lon = parseFloat(lon);
    if (!m || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const a = (lat - m.lat0) / m.hucre, b = (lon - m.lon0) / m.hucre;
    const i = Math.floor(a), j = Math.floor(b);
    if (i < 0 || j < 0 || i >= m.ny || j >= m.nx) return null;
    const k = i * m.nx + j;
    if (bayrak[k] !== 2) return bayrak[k] === 0;
    // Yarım birim kaydırma: nokta tam köşe hizasına denk gelmez.
    const py = Math.floor((a - i) * m.kesir) + 0.5, px = (b - j) * m.kesir;
    let p = yer[k], kara = false;
    const h = v[p] & 0xffff;
    let q = p + 1 + h;
    for (let r = 1; r <= h; r++) {
        const n = v[p + r] & 0xffff;
        const x0 = v[q], y0 = v[q + 1];
        let x1 = x0, y1 = y0;
        for (let t = 1; t <= n; t++) {
            const son = t === n;
            const x2 = son ? x0 : x1 + v[q + 2 * t], y2 = son ? y0 : y1 + v[q + 2 * t + 1];
            if ((y1 > py) !== (y2 > py) && px < (x2 - x1) * (py - y1) / (y2 - y1) + x1) kara = !kara;
            x1 = x2; y1 = y2;
        }
        q += 2 * n;
    }
    return !kara;
}

/** İki nokta arası düz çizgide en uzun kara parçası (m). Kapsam dışı örnekler deniz sayılır. */
function aradakiKaraM(lat1, lon1, lat2, lon2) {
    const M = 111320, kx = M * Math.cos(lat1 * Math.PI / 180);
    const n = Math.max(1, Math.ceil(Math.hypot((lat2 - lat1) * M, (lon2 - lon1) * kx) / 50));
    const adim = Math.hypot((lat2 - lat1) * M, (lon2 - lon1) * kx) / n;
    let en = 0, ust = 0;
    for (let i = 0; i <= n; i++) {
        ust = denizMi(lat1 + (lat2 - lat1) * i / n, lon1 + (lon2 - lon1) * i / n) === false ? ust + adim : 0;
        if (ust > en) en = ust;
    }
    return en;
}

module.exports = { denizMi, aradakiKaraM, durum: () => ({ hazir: !!m, hata, kaynak: m && m.kaynak }) };
