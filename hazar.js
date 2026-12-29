// ═══════════════════════════════════════════════════════════════════════════
// MERALOJİ — HAZAR DENİZİ (derinlik ve tuzluluk)
// ═══════════════════════════════════════════════════════════════════════════
// NEDEN AYRI BİR MODÜL: Hazar okyanusa bağlı değil. Bu yüzden okyanusa göre
// yazılmış iki varsayım burada tutmuyor:
//
// 1) DERİNLİK. GEBCO yüksekliği okyanus seviyesine göre verir; Hazar'ın yüzeyi
//    ise okyanustan ~29 m ALÇAK (2026 başında −29,1 m). Ham değer kullanılınca
//    her nokta 29 m fazla derin çıkıyor, Lenkeran ve Sumqayıt gibi kıyı
//    şehirleri "deniz" sanılıyordu. Ayrıca canlı GEBCO sorgusu sık sık zaman
//    aşımına düşüp derinliği boş bırakıyordu. Derinlik artık dosyadan okunuyor.
//
// 2) TUZLULUK. Bilinmeyen bölge 35 ppt sayılıyordu. Hazar'ın orta ve güneyi
//    ~12,8 ppt; kuzeyi Volga yüzünden neredeyse tatlı (EEA).
//
// VERİ: hazar-derinlik.bin + hazar-derinlik.meta.json (üretimi meta'da yazılı).
// Savunmacı: dosya yoksa/bozuksa hazarDerinlik() undefined döner, sunucu eski
// GEBCO yoluna düşer ve çökmez.
// ═══════════════════════════════════════════════════════════════════════════
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const HAZAR_BOLGE = 'Hazar Denizi';   // species.js'teki kutu adıyla AYNI olmalı

let META = null;
let DERINLIK = null;                  // Uint16Array, metre; 0 = kara
try {
    const meta = JSON.parse(fs.readFileSync(path.join(__dirname, 'hazar-derinlik.meta.json'), 'utf8'));
    const ham = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'hazar-derinlik.bin')));
    const n = meta.genislik * meta.yukseklik;
    if (ham.length !== 2 * n) throw new Error('boyut uyuşmuyor');
    // Dosyada önce tüm yüksek baytlar, sonra tüm düşük baytlar durur (daha iyi sıkışıyor).
    const d = new Uint16Array(n);
    for (let i = 0; i < n; i++) d[i] = (ham[i] << 8) | ham[n + i];
    DERINLIK = d; META = meta;
} catch (e) {
    META = null; DERINLIK = null;
    console.error('[HAZAR] derinlik ızgarası yüklenemedi, GEBCO yoluna düşülecek:', e.message);
}

/**
 * Hazar'daki derinlik, _fetchBathymetryBase ile aynı işaretle.
 * @returns {number|undefined} negatif = deniz (m) · 1 = kara · undefined = Hazar kutusu dışı / ızgara yok
 */
function hazarDerinlik(lat, lon) {
    if (!DERINLIK) return undefined;
    const x = Math.floor((parseFloat(lon) - META.kutu.lon0) / META.adim);
    const y = Math.floor((parseFloat(lat) - META.kutu.lat0) / META.adim);
    if (!(x >= 0 && y >= 0 && x < META.genislik && y < META.yukseklik)) return undefined;
    const d = DERINLIK[y * META.genislik + x];
    return d > 0 ? -d : 1;
}

/** Nokta Hazar'ın su yüzeyinde mi? */
function hazarMi(lat, lon) {
    const d = hazarDerinlik(lat, lon);
    return d !== undefined && d < 0;
}

const TUZ_ORTA_GUNEY = 12.8;
const TUZ_KUZEY = 4;
/** Yüzey tuzluluğu (ppt). 44°K altında sabit, 45,5°K üstünde Volga etkisi, arada doğrusal. */
function hazarTuzluluk(lat) {
    const la = parseFloat(lat);
    if (!(la > 44)) return TUZ_ORTA_GUNEY;
    if (la >= 45.5) return TUZ_KUZEY;
    return Math.round((TUZ_ORTA_GUNEY + (TUZ_KUZEY - TUZ_ORTA_GUNEY) * (la - 44) / 1.5) * 10) / 10;
}

// Bakü aylık ortalama su sıcaklığı (°C). Open-Meteo Hazar için sıcaklık vermiyor; uydu da
// yoksa bu kullanılır.
const AYLIK_SU = [8, 7, 8, 12, 17.5, 23, 26, 27, 24.5, 20, 15, 10.5];
/**
 * Mevsim normali su sıcaklığı. Aylık değer ayın 15'ine sayılır, aradaki günler doğrusal
 * geçer; yoksa 7 günlük tahmin ay başında basamak yapıyordu (31 Aralık 10,5 → 1 Ocak 8).
 * @param {number} ay 0-11
 * @param {Date} [tarih] gün bilgisi; başka bir aya aitse ayın ortası alınır
 */
function hazarSuSicakligi(ay, tarih) {
    const orta = AYLIK_SU[ay];
    if (orta === undefined || !(tarih instanceof Date) || tarih.getMonth() !== ay) return orta;
    const fark = (tarih.getDate() - 15) / 30.5;
    const komsu = AYLIK_SU[(ay + (fark < 0 ? 11 : 1)) % 12];
    return Math.round((orta + (komsu - orta) * Math.abs(fark)) * 10) / 10;
}

module.exports = { HAZAR_BOLGE, hazarDerinlik, hazarMi, hazarTuzluluk, hazarSuSicakligi };
