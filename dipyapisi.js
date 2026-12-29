// ═══════════════════════════════════════════════════════════════════════════
// MERALOJİ — DİP YAPISI (kum / çamur / kaya / çayır), yerel veriden
// ═══════════════════════════════════════════════════════════════════════════
// NEDEN (2026-12-29): Dip bilgisi EMODnet'in canlı servisinden soruluyordu; sorduğumuz
// katman (eusm2025_subs_full) ~14 Eki 2026'da kaldırıldı ve o tarihten beri her noktada
// boş dönüyordu. Aynı harita dosya olarak iniyor → kopyası burada, dış isteğe gerek yok.
//
// KURAL (Ugur onayladı, 2026-12-29):
//   · Derinlik > 20 m  → EMODnet haritası (EUSeaMap 2025, ~500 m hücre).
//   · 20 m ve sığı, ya da derinlik bilinmiyor → yalnız OpenStreetMap kıyı tipi, 150 m içinde.
//     Sığ kumsal açığa uzar (Selçuk'ta 0,5 m derinlik kıyıdan 330 m ötede): 150-500 m arasında
//     işaret ancak EMODnet haritası da AYNI şeyi diyorsa sayılır.
//   · İkisi de bilmiyorsa null: puana hiç karışılmaz. Yanlış tahmin boş veriden kötüdür.
//
// NEDEN SIĞDA HARİTA KULLANILMIYOR: kıyıdaki kayalık şeridi göremiyor. OSM'de kayalık
// işaretli 1.372 kıyı noktasının hiçbirine "kaya" demedi; Kaş'a da Patara kumsalına da çamur
// diyor. Çamur deyince kaya türleri haksız yere düşer. OSM işareti kıyının ~%25'inde var.
//
// VERİ: tools/dip-verisi-uret.py. Denetim: tools/kontrol-dip-yapisi.js
//   EMODnet Seabed Habitats, CC-BY 4.0 · © OpenStreetMap katkıda bulunanlar, ODbL
// Savunmacı: dosya yoksa/bozuksa o kaynak "bilmiyor" sayılır, sunucu çökmez.
// ═══════════════════════════════════════════════════════════════════════════
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const DERIN_ESIK_M = 20;
const KIYI_MESAFE_M = 150;
const KIYI_UZAK_M = 500;                 // yalnız harita da aynı fikirdeyse
const HUCRE = 0.01;                      // kıyı şekilleri dizini, ~1,1 km
// Verinin kapsadığı kutu: Türkiye ve komşu suları. Dışında çağıran eski yola düşer.
const KUTU = { lon0: 22, lon1: 42, lat0: 34, lat1: 47 };

let HARITA = null;                       // { meta, veri }
let SEKILLER = [];                       // [{ dip, alan, n:[[lat,lon],...] }]
const DIZIN = new Map();
const HATALAR = [];

try {
    const meta = JSON.parse(fs.readFileSync(path.join(__dirname, 'dip-derin.meta.json'), 'utf8'));
    const veri = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'dip-derin.bin.gz')));
    if (veri.length !== meta.genislik * meta.yukseklik) throw new Error('boyut uyuşmuyor');
    HARITA = { meta, veri };
} catch (e) { HATALAR.push('derin harita: ' + e.message); }

try {
    const b = JSON.parse(fs.readFileSync(path.join(__dirname, 'kiyi-tipi.json'), 'utf8'));
    SEKILLER = b.sekiller.map(([k, alan, n]) => ({ dip: b.kodlar[k], alan: alan === 1, n }));
    SEKILLER.forEach((s, i) => {
        let a0 = 90, a1 = -90, o0 = 180, o1 = -180;
        for (const [la, lo] of s.n) {
            if (la < a0) a0 = la; if (la > a1) a1 = la;
            if (lo < o0) o0 = lo; if (lo > o1) o1 = lo;
        }
        // Bir hücre pay: 500 m'lik arama komşu hücreye taşabilir.
        for (let a = Math.floor(a0 / HUCRE) - 1; a <= Math.floor(a1 / HUCRE) + 1; a++)
            for (let o = Math.floor(o0 / HUCRE) - 1; o <= Math.floor(o1 / HUCRE) + 1; o++) {
                const k = a + '_' + o;
                if (!DIZIN.has(k)) DIZIN.set(k, []);
                DIZIN.get(k).push(i);
            }
    });
} catch (e) { SEKILLER = []; DIZIN.clear(); HATALAR.push('kıyı tipi: ' + e.message); }

const kutuda = (lat, lon) => lat >= KUTU.lat0 && lat < KUTU.lat1 && lon >= KUTU.lon0 && lon < KUTU.lon1;

/** EMODnet haritasındaki sınıf; bilinmiyorsa null. */
function haritadan(lat, lon) {
    if (!HARITA || !kutuda(lat, lon)) return null;
    const { meta, veri } = HARITA;
    const x = Math.floor((lon - meta.kutu.lon0) / meta.adim), y = Math.floor((lat - meta.kutu.lat0) / meta.adim);
    if (x < 0 || y < 0 || x >= meta.genislik || y >= meta.yukseklik) return null;
    let k = veri[y * meta.genislik + x];
    // Hücre merkezi karaya düşmüş kıyı hücresi boş kalır → bitişik hücrelerin en yakını.
    if (!k) {
        const fx = (lon - meta.kutu.lon0) / meta.adim - .5, fy = (lat - meta.kutu.lat0) / meta.adim - .5;
        let en = Infinity;
        for (let yy = Math.max(0, y - 1); yy <= Math.min(meta.yukseklik - 1, y + 1); yy++)
            for (let xx = Math.max(0, x - 1); xx <= Math.min(meta.genislik - 1, x + 1); xx++) {
                const v = veri[yy * meta.genislik + xx], d = (xx - fx) ** 2 + (yy - fy) ** 2;
                if (v && d < en) { en = d; k = v; }
            }
    }
    return meta.siniflar[k] || null;     // 6 = tür belirsiz → null
}

/** En yakın işaretli kıyı şekli (metre), KIYI_UZAK_M içinde; yoksa null. */
function kiyidan(lat, lon) {
    const adaylar = DIZIN.get(Math.floor(lat / HUCRE) + '_' + Math.floor(lon / HUCRE));
    if (!adaylar) return null;
    const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
    let en = null;
    for (const i of adaylar) {
        const { dip, alan, n } = SEKILLER[i];
        let d = n.length === 1 ? Math.hypot((n[0][1] - lon) * kx, (n[0][0] - lat) * ky) : Infinity, icinde = false;
        for (let j = 1; j < n.length; j++) {
            const ax = (n[j - 1][1] - lon) * kx, ay = (n[j - 1][0] - lat) * ky;
            const bx = (n[j][1] - lon) * kx, by = (n[j][0] - lat) * ky;
            const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
            const t = L2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
            d = Math.min(d, Math.hypot(ax + t * dx, ay + t * dy));
            if (alan && (ay > 0) !== (by > 0) && ax + (bx - ax) * (-ay) / (by - ay) > 0) icinde = !icinde;
        }
        if (icinde) d = 0;
        if (d <= KIYI_UZAK_M && (!en || d < en.mesafeM)) en = { dip, mesafeM: Math.round(d) };
    }
    return en;
}

/**
 * Noktanın dip yapısı.
 * @param {number|null} derinlikM  metre, artı sayı; bilinmiyorsa null (sığ gibi davranılır)
 * @returns {'ROCK'|'SAND'|'MUD'|'MIXED'|'SEAGRASS'|null}
 */
function dipBul(lat, lon, derinlikM) {
    const la = +lat, lo = +lon;
    if (!isFinite(la) || !isFinite(lo) || !kutuda(la, lo)) return null;
    if (typeof derinlikM === 'number' && derinlikM > DERIN_ESIK_M) return haritadan(la, lo);
    const k = kiyidan(la, lo);
    if (!k) return null;
    return k.mesafeM <= KIYI_MESAFE_M || k.dip === haritadan(la, lo) ? k.dip : null;
}

module.exports = { dipBul, dipKutuda: (lat, lon) => kutuda(+lat, +lon), haritadan, kiyidan,
    dipDurumu: () => ({ harita: !!HARITA, kiyi: SEKILLER.length, hatalar: HATALAR }) };
