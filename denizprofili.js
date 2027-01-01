'use strict';
// ═══════════════════════════════════════════════════════════════════════════
// DENİZ PROFİLİ — derinliğe göre su sıcaklığı (Copernicus Marine, günlük)
// ═══════════════════════════════════════════════════════════════════════════
// YALNIZ uygulamadaki Termoklin sahnesini besler. Puan hesabı estimateThermoclineDepth
// tahminini kullanmaya DEVAM EDER; buradan puana hiçbir şey girmez.
//
// Veriyi .github/workflows/deniz-profili.yml her gün üretip "deniz-verisi" dalına koyar
// (biçim: tools/deniz-profili/uret.py). Sunucu dosyayı 6 saatte bir ağdan alır.
// Savunmacı: dosya yoksa, bozuksa ya da bayatsa profilBul() null döner, sahne eski tahminle çizer.
// Acil kapatma: Render ortam değişkeni DENIZ_PROFILI=kapali.
//
// Marmara ve Saros BİLEREK dışarıda: modelin yüzeyi orada ölçülen sudan 1,4-2,3 derece sapıyor.
// ═══════════════════════════════════════════════════════════════════════════
const zlib = require('zlib');

const ADRES = process.env.DENIZ_PROFILI_ADRES || 'https://raw.githubusercontent.com/ugurkgs/meraloji-engine/deniz-verisi/deniz-profili.bin.gz';
const YARICAP_KM = 12, YUZEY_SAPMA = 2.5;
const SAROS = { lat0: 40.25, lat1: 40.75, lon0: 26.0, lon1: 27.0 };

let VERI = null;

/** Dosyanın içeriğini çözer; biçim tutmuyorsa hata fırlatır. */
function coz(gz) {
    const ham = zlib.gunzipSync(gz, { maxOutputLength: 64e6 });
    if (ham.toString('latin1', 0, 4) !== 'MDP1') throw new Error('biçim tanınmadı');
    const boy = ham.readUInt32LE(4), baslik = JSON.parse(ham.toString('utf8', 8, 8 + boy));
    let yer = 8 + boy;
    const alanlar = baslik.alanlar.map(a => {
        const n = a.nx * a.ny, sira = new Int32Array(n).fill(-1), nz = a.z.length, maske = yer;
        let k = 0;
        for (let i = 0; i < n; i++) if (ham[maske + (i >> 3)] >> (i & 7) & 1) sira[i] = k++;
        if (k !== a.hucre) throw new Error(`${a.ad}: hücre sayısı uyuşmuyor`);
        yer += Math.ceil(n / 8);
        const veri = ham.subarray(yer, yer += baslik.gunler.length * nz * k);
        return { ...a, sira, veri, nz };
    });
    if (yer !== ham.length) throw new Error('boyut uyuşmuyor');
    return { gunler: baslik.gunler.map(g => Date.parse(g + 'T12:00:00Z')), uretim: baslik.uretim, alanlar };
}

/** Günlük dosyayı ağdan alır. Hata fırlatmaz; eldeki veri yerinde kalır. */
async function profilYukle(log = () => {}) {
    if (process.env.DENIZ_PROFILI === 'kapali') { VERI = null; log('uyari', 'kapalı (DENIZ_PROFILI=kapali)'); return false; }
    try {
        const y = await fetch(ADRES, { signal: AbortSignal.timeout(30000) });
        if (!y.ok) throw new Error('HTTP ' + y.status);
        VERI = coz(Buffer.from(await y.arrayBuffer()));
        log('ok', `${VERI.uretim} üretimi yüklendi`);
        return true;
    } catch (e) {
        log('uyari', 'alınamadı, sahne tahminle çizer: ' + e.message);
        return false;
    }
}

/**
 * Noktanın sıcaklık profili.
 * @param dip   noktanın derinliği (m, pozitif; bilinmiyorsa null)
 * @param yuzey o günün su yüzeyi sıcaklığı; model bundan çok sapıyorsa profil verilmez
 * @returns {{z:number[], t:number[]}|null}
 */
function profilBul(lat, lon, tarih, { dip = null, yuzey = null, bolge = null } = {}) {
    lat = parseFloat(lat); lon = parseFloat(lon);
    if (!VERI || !Number.isFinite(lat) || !Number.isFinite(lon) || bolge === 'MARMARA') return null;
    if (lat > SAROS.lat0 && lat < SAROS.lat1 && lon > SAROS.lon0 && lon < SAROS.lon1) return null;
    const an = +tarih; let g = 0;
    for (let i = 1; i < VERI.gunler.length; i++) if (Math.abs(VERI.gunler[i] - an) < Math.abs(VERI.gunler[g] - an)) g = i;
    if (!(Math.abs(VERI.gunler[g] - an) <= 36 * 3600e3)) return null;           // bayat dosya ya da kapsam dışı gün

    const kmLon = 111.2 * Math.cos(lat * Math.PI / 180), hedef = Math.min(dip > 0 ? dip : 0, 80) * .9;
    let yakin = null, derin = null;
    for (const a of VERI.alanlar) {
        const y0 = (lat - a.lat0) / a.dLat, x0 = (lon - a.lon0) / a.dLon, ry = YARICAP_KM / 111.2 / a.dLat, rx = YARICAP_KM / kmLon / a.dLon;
        for (let y = Math.max(0, Math.ceil(y0 - ry)); y <= Math.min(a.ny - 1, y0 + ry); y++) for (let x = Math.max(0, Math.ceil(x0 - rx)); x <= Math.min(a.nx - 1, x0 + rx); x++) {
            const s = a.sira[y * a.nx + x]; if (s < 0) continue;
            const km = Math.hypot((y - y0) * a.dLat * 111.2, (x - x0) * a.dLon * kmLon); if (km > YARICAP_KM) continue;
            let kat = 0; while (kat < a.nz && a.veri[(g * a.nz + kat) * a.hucre + s] > 0) kat++;
            if (kat < 2) continue;
            const aday = { a, s, kat, km, dip: a.z[kat - 1] };
            if (aday.dip >= hedef && (!yakin || km < yakin.km)) yakin = aday;       // noktanın derinliğine inen en yakın hücre
            if (!derin || aday.dip > derin.dip || (aday.dip === derin.dip && km < derin.km)) derin = aday;
        }
    }
    const h = yakin || derin; if (!h) return null;
    const t = []; for (let k = 0; k < h.kat; k++) t.push(Math.round(((h.a.veri[(g * h.a.nz + k) * h.a.hucre + h.s] - 1) * .15 - 3) * 10) / 10);
    if (Number.isFinite(yuzey) && yuzey !== null && Math.abs(t[0] - yuzey) > YUZEY_SAPMA) return null;
    return { z: h.a.z.slice(0, h.kat), t };
}

module.exports = { profilYukle, profilBul, _coz: coz, _kur: v => { VERI = v; } };
