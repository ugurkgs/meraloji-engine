// ═══════════════════════════════════════════════════════════════════════════
// MERALOJİ F.I.S.H. SYSTEM - Backend Engine v3.0
// Find • Inspect • See • Hunt
// Ağırlıklı Ortalama + Aktivite Saatleri + Çoklu Dil Desteği
// ═══════════════════════════════════════════════════════════════════════════

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
// node:crypto — global crypto WebCrypto'dur ve createHash TAŞIMAZ;
// admin anahtarı karşılaştırması buna bağlı (bkz. adminAnahtariGecerli).
const crypto = require('crypto');
const SunCalc = require('suncalc');
const rateLimit = require('express-rate-limit');
const NodeCache = require('node-cache');
const cron = require('node-cron'); // BİLDİRİMLER İÇİN EKLENDİ
const fetch = globalThis.fetch || require('node-fetch');
const { akisKur, klorofilOlayi } = require('./akis');   // ?akis=1: kaynaklar geldikçe olay (bekleme ekranı)

// ── SPECIES_DB — Dairesel bağımlılığa karşı güvenli yükleme ──────────────────
// species.js başlangıçta server.js'e (dolaylı) bağımlı olabilir.
// require() önce tamamlanmış exports'u dener; undefined gelirse process.nextTick
// sonrası yeniden çeker. Route'lar her zaman istek anında çalıştığından o noktada
// species.js çoktan yüklenmiş olur — production'da sorun yaşanmaz.
// ─────────────────────────────────────────────────────────────────────────────
let SPECIES_DB = null;
try {
    const _species = require('./species');
    SPECIES_DB = _species.SPECIES_DB || null;
    if (!SPECIES_DB) {
        // Dairesel bağımlılık: exports henüz tamamlanmamış olabilir. Bir tick bekle.
        process.nextTick(() => {
            if (!SPECIES_DB) {
                try { SPECIES_DB = require('./species').SPECIES_DB || null; } catch (e) { /* zaten loglandı */ }
            }
        });
    }
} catch (e) {
    console.error('[SPECIES] species.js yüklenemedi:', e.message);
}

// ── AÇILIŞ GÜNLÜĞÜ [2026-10-14] ──────────────────────────────────────────────
// Açılış satırları tek biçimde: "[AÇILIŞ] ✅ Konu ........ ayrıntı" (⚠️ uyarı,
// ❌ kapalı/hata). Eskiden her modül kendi biçimini kullanıyordu (kimi simgeli,
// kimi [ETİKET]'li, kutu hizasız ve "v3.0 / 85+ taktik" gibi bayat bilgili),
// açılışın nerede başlayıp bittiği görünmüyordu. Başlık burada, "HAZIR" kutusu
// app.listen'da. Çalışma zamanı günlüklerine ([FETCH], [VERIFY]…) DOKUNULMADI.
const _ACILIS_KONU = 24;
function acilisLog(durum, konu, ayrinti) {
    // Renkli emoji: Render log ekranında ✓/⚠/✗ siyah-beyaz kalıp ayırt edilmiyordu (sahip, 14 Eki).
    const isaret = durum === 'ok' ? '✅' : (durum === 'uyari' ? '⚠️' : '❌');
    const satir = `[AÇILIŞ] ${isaret} ${(konu + ' ').padEnd(_ACILIS_KONU, '.')} ${ayrinti}`;
    if (durum === 'ok') console.log(satir); else if (durum === 'uyari') console.warn(satir); else console.error(satir);
}
console.log('════════════════════ MERALOJİ SUNUCU AÇILIYOR ════════════════════');

// ── NEHİR AĞZI ETKİSİ — bkz. rivermouth.js ───────────────────────────────────
// Savunmacı yükleme: dosya eksik/bozuksa sunucu ÇÖKMEZ, yalnızca nehir ağzı
// düzeltmesi kapanır ve tuzluluk eski bölgesel sabit davranışına döner.
// ─────────────────────────────────────────────────────────────────────────────
let riverInfluence = () => ({ w: 0, drop: 0 });   // fallback: etki yok
try {
    const _rm = require('./rivermouth');
    if (typeof _rm.riverInfluence === 'function') {
        riverInfluence = _rm.riverInfluence;
        acilisLog('ok', 'Nehir ağızları', `${_rm.RIVER_MOUTHS.length} isimli + ${_rm.MINOR_MOUTHS.length} küçük ağız`);
    } else {
        acilisLog('hata', 'Nehir ağızları', 'rivermouth.js riverInfluence dışa aktarmıyor — düzeltme KAPALI');
    }
} catch (e) {
    acilisLog('hata', 'Nehir ağızları', 'rivermouth.js yüklenemedi, düzeltme KAPALI: ' + e.message);
}

// ── HAZAR DENİZİ (derinlik + tuzluluk) — bkz. hazar.js ───────────────────────
// [2026-12-28] Hazar'ın yüzeyi okyanustan ~29 m alçak ve suyu 35 değil ~13 ppt.
// Savunmacı: modül yüklenemezse sunucu ÇÖKMEZ, Hazar eski genel yola düşer.
let hazarDerinlik = () => undefined;
let hazarMi = () => false;
let hazarTuzluluk = () => 12.8;
let hazarSuSicakligi = () => undefined;
try {
    const _hz = require('./hazar');
    ({ hazarDerinlik, hazarMi, hazarTuzluluk, hazarSuSicakligi } = _hz);
    if (hazarMi(38.9, 51)) acilisLog('ok', 'Hazar derinliği', 'yüklendi');
    else acilisLog('uyari', 'Hazar derinliği', 'ızgara YOK — GEBCO yoluna düşülecek');
} catch (e) {
    acilisLog('hata', 'Hazar derinliği', 'hazar.js yüklenemedi, KAPALI: ' + e.message);
}

// ── KIYI YAPILARI (iskele/mendirek) — bkz. kiyiyapi.js ───────────────────────
// [2026-09-26] ŞİMDİLİK YALNIZ ÖLÇÜM: analiz noktası bir yapıya yakınsa
// [KIYI-YAPI] satırı loglanır; yanıta ve puanlamaya ETKİSİ YOK. Amaç: gerçek
// kullanıcıların ne sıklıkla iskele/mendirekte analiz yaptığını görmek.
// Puanlamaya bağlanması sahiple ayrıca kararlaştırılacak (aşırı puanlama riski:
// derinlik "nötr" verilince istavrit 3,7 → 73,9 — bkz. kiyiyapi.js başlığı).
// Savunmacı: modül yüklenemezse sunucu ÇÖKMEZ, yalnız log kapanır.
let yakinYapi = () => null;
try {
    const _ky = require('./kiyiyapi');
    yakinYapi = _ky.yakinYapi;
    const _m = _ky.kiyiYapiMeta();
    if (_m) acilisLog('ok', 'Kıyı yapıları', `${_m.adet} iskele/mendirek (veri ${_m.olusturma.slice(0, 10)})`);
    else acilisLog('uyari', 'Kıyı yapıları', 'veri YOK — kapalı');
} catch (e) {
    acilisLog('hata', 'Kıyı yapıları', 'kiyiyapi.js yüklenemedi, KAPALI: ' + e.message);
}

// ── KIYI ÇİZGİSİ (kıyı adı ve kıyının baktığı yön) ──────────────────────────
// Acil kapatma: Render ortam değişkeni KIYI_CIZGISI=kapali → eski ilçe listesi ve il sınırı kullanılır.
let kiyiCizgisi = { hazir: false };
try {
    kiyiCizgisi = require('./kiyicizgisi');
    acilisLog(kiyiCizgisi.hazir ? 'ok' : 'uyari', 'Kıyı çizgisi', kiyiCizgisi.hazir ? `${kiyiCizgisi.noktaSayisi} nokta` : 'kapalı, eski yöntem kullanılıyor');
} catch (e) {
    acilisLog('uyari', 'Kıyı çizgisi', 'kiyicizgisi.js yüklenemedi: ' + e.message);
}

// ── DENİZ Mİ, KARA MI (OpenStreetMap kıyısı) — gerekçe denizkara.js başında ──
// Yalnız "burası deniz" bilgisi kullanılır: kıyıdaki deniz noktası, kaba derinlik haritası ya da
// yanıt vermeyen dış servis yüzünden "kara" çıkmasın. null ve kara → eski kural aynen.
// Acil kapatma: Render ortam değişkeni DENIZ_KARA=kapali.
let denizMi = () => null, aradakiKaraM = () => 0;
try {
    const _dk = require('./denizkara');
    ({ denizMi, aradakiKaraM } = _dk);
    const _d = _dk.durum();
    acilisLog(_d.hazir ? 'ok' : 'uyari', 'Deniz/kara sınırı', _d.hazir ? 'yüklendi' : 'kapalı, eski kural: ' + _d.hata);
} catch (e) {
    acilisLog('uyari', 'Deniz/kara sınırı', 'denizkara.js yüklenemedi: ' + e.message);
}
// Kıyıda derinliği bulunamayan deniz noktası: ekranda derinlik boş kalır, PUAN sığ su (1 m) gibi
// hesaplanır. Boş derinlik puanda "her derinlik uygun" demek; kıyıda orkinos, kolyoz öne çıkıyordu.
const KIYI_SIG_DERINLIK = 1;

// ── YEREL BALIK ADLARI (Fas) — gerekçe yereladlar.js başında ────────────────
// Acil kapatma: Render ortam değişkeni YEREL_ADLAR=kapali → yalnız bilimsel ad görünür.
let yerelAdEkle = (data) => data;
try {
    yerelAdEkle = require('./yereladlar').yerelAdEkle;
} catch (e) {
    acilisLog('uyari', 'Yerel balık adları', 'yereladlar.js yüklenemedi: ' + e.message);
}

// ── DİP YAPISI (kum/çamur/kaya) — kural ve gerekçe dipyapisi.js başında ─────
// Acil kapatma: Render ortam değişkeni DIP_YAPISI=kapali → dip puana hiç karışmaz.
let dipBul = () => null, dipKutuda = () => false;
try {
    const _dy = require('./dipyapisi');
    const _d = _dy.dipDurumu();
    dipKutuda = _dy.dipKutuda;
    if (process.env.DIP_YAPISI === 'kapali') acilisLog('uyari', 'Dip yapısı', 'DIP_YAPISI=kapali, kullanılmıyor');
    else {
        dipBul = _dy.dipBul;
        acilisLog(_d.hatalar.length ? 'uyari' : 'ok', 'Dip yapısı',
            `derin harita ${_d.harita ? 'var' : 'YOK'}, ${_d.kiyi} kıyı işareti` + (_d.hatalar.length ? ' (' + _d.hatalar.join('; ') + ')' : ''));
    }
} catch (e) {
    acilisLog('hata', 'Dip yapısı', 'dipyapisi.js yüklenemedi, KAPALI: ' + e.message);
}

// ── DENİZ PROFİLİ (derinliğe göre sıcaklık) — gerekçe denizprofili.js başında ─
// Yalnız uygulamadaki Termoklin sahnesi için; PUANA GİRMEZ. Acil kapatma: DENIZ_PROFILI=kapali.
let denizProfiliBul = () => null;
try {
    const _dp = require('./denizprofili');
    denizProfiliBul = _dp.profilBul;
    const _yukle = () => _dp.profilYukle((d, m) => (d === 'ok' ? console.log : console.warn)('[DENİZ-PROFİLİ] ' + m));
    setTimeout(_yukle, 5000).unref();
    setInterval(_yukle, 6 * 3600 * 1000).unref();
} catch (e) {
    acilisLog('hata', 'Deniz profili', 'denizprofili.js yüklenemedi, KAPALI: ' + e.message);
}

// [2026-09-26] PUANLAMAYA BAĞLANDI — TEMKİNLİ. Sahip: "aşırı puanlamayı önleyelim."
// Tetik: dokunulan nokta bir yapıya ≤40 m VE EMODnet kara/yok/<3 m diyor.
// Etki (YALNIZ PUANLAMA; yanıttaki depth/substrate ekrana aynen gider):
//   · derinlik 3 m alınır — "nötr" DEĞİL. Nötr, istavriti 3,7 → 73,9'a fırlatıyordu;
//     3 m'de 46-49 (Karadeniz/Ege akşam, tools/motor.js). Levrek ~72, çinekop ~69.
//   · mendirek/mahmuzda dip = ROCK (dalgakıran taşı). İskelede dokunulmaz — çoğu
//     kum üstüne beton ayak.
// EMODnet ≥3 m diyorsa hiçbir şey yapılmaz (ölçüm makulse ölçüme güven).
const KIYI_YAPI_MESAFE_M = 40;
const KIYI_YAPI_TAHMINI_DERINLIK = 3;
function kiyiYapiDuzeltmesi(lat, lon, bathyRaw) {
    let y = null;
    try { y = yakinYapi(lat, lon, KIYI_YAPI_MESAFE_M); } catch (_) { return null; }
    if (!y) return null;
    const sig = bathyRaw === null || bathyRaw === undefined || bathyRaw >= 0
             || Math.abs(bathyRaw) < KIYI_YAPI_TAHMINI_DERINLIK;
    return { ...y, uygulandi: sig,
             dip: sig && (y.tur === 'mendirek' || y.tur === 'mahmuz') ? 'ROCK' : null };
}
/** Puanlamaya giden derinlik: yapıda ve sığ/bilinmiyorsa temkinli tahmin, değilse ölçüm. */
function kiyiYapiPuanDerinligi(duz, d) {
    return (duz && duz.uygulandi && (d === null || d === undefined || d < KIYI_YAPI_TAHMINI_DERINLIK))
        ? KIYI_YAPI_TAHMINI_DERINLIK : d;
}

// ═══════════════════════════════════════════════════════════════════════════
// OPEN-METEO ENDPOINT KONFİGÜRASYONU
// ÜCRETLİ PLAN AKTİF — 1.000.000 ağırlıklı çağrı / AY (GÜN DEĞİL — 12 Eyl 2026'da
// düzeltildi; bu satır aylık kotayı günlük sanmaya yol açtı). Çağrı != istek:
// konum ve değişken sayısıyla ağırlıklanır, bkz. omCallWeight.
//
//   Render Dashboard Environment Variables:
//     OM_PAID    = true
//     OM_API_KEY = (Open-Meteo API key)
//
// ═══════════════════════════════════════════════════════════════════════════
const OM_PAID = process.env.OM_PAID === 'true';
const OM_HOST = OM_PAID ? 'customer-api.open-meteo.com' : 'api.open-meteo.com';
const OM_MARINE_HOST = OM_PAID ? 'customer-marine-api.open-meteo.com' : 'marine-api.open-meteo.com';

// Render → Environment: OM_API_KEY = (Open-Meteo key)  — ücretsizde boş bırak
const OM_API_KEY = process.env.OM_API_KEY || '';

// Tüm Open-Meteo URL'lerine API key'i otomatik ekler — ücretsizde hiçbir şey yapmaz
function omKey(url) {
    if (!OM_API_KEY) return url;
    return url + (url.includes('?') ? '&' : '?') + 'apikey=' + OM_API_KEY;
}

acilisLog('ok', 'Open-Meteo', OM_PAID ? 'ÜCRETLİ (customer-api) — 1M ağırlıklı çağrı/ay' : 'ÜCRETSİZ (api)');
if (OM_PAID && !OM_API_KEY) acilisLog('uyari', 'Open-Meteo', 'OM_PAID=true ama OM_API_KEY boş — customer-api auth hatası verecek');

// ═══════════════════════════════════════════════════════════════════════════
// SERVER-SIDE i18n — API'den dönen metinler lang parametresine göre değişir
// Kullanım: /api/forecast?lat=X&lon=Y&lang=en  (default: tr)
// Android native: her istekte &lang=en ekle
// ═══════════════════════════════════════════════════════════════════════════
const SERVER_i18n = {
    tr: {
        zones: {
            shallowSand: 'Sığ Kum', shallowRock: 'Sığ Kaya',
            mid: 'Orta Su', deep: 'Derin Su'
        },
        regions: {
            'EGE': 'EGE', 'AKDENİZ': 'AKDENİZ',
            'MARMARA': 'MARMARA', 'KARADENİZ': 'KARADENİZ',
            'AÇIK DENİZ': 'AÇIK DENİZ',
            'Florida': 'Florida',
            'Japonya Kıyıları': 'Japonya Kıyıları',
            'Güney Afrika Kıyıları': 'Güney Afrika Kıyıları',
            'Birleşik Arap Emirlikleri & Körfez': 'Birleşik Arap Emirlikleri & Körfez',
            'Yeni Zelanda Kıyıları': 'Yeni Zelanda Kıyıları',
            'Brezilya Kıyıları': 'Brezilya Kıyıları',
            'Tayland & Güneydoğu Asya': 'Tayland & Güneydoğu Asya',
            'Kızıldeniz Havzası': 'Kızıldeniz Havzası',
            'Birleşik Krallık Kıyıları': 'Birleşik Krallık Kıyıları',
            'ABD Kuzeydoğu Kıyıları': 'ABD Kuzeydoğu Kıyıları',
            'Norveç': 'Norveç',
            'Avustralya': 'Avustralya',
            // [4.14 — 2026-08-11] Buradan aşağısı species.js habitatBboxes'tan gelen
            // GLOBAL bölge adları. Sözlükte olmayan ad ekrana HAM TÜRKÇE çıkıyordu:
            // displayRegion = getCoastalLocality(...) || i18n(lang).regions[name] || name
            // ve getCoastalLocality yalnız Türkiye'ye bakıyor (tr-coastal-localities.json),
            // yurt dışında hep null. Yani Barselona'daki İspanyol kullanıcı ekranında
            // "Batı/Orta Akdeniz" yazıyordu.
            // Ölçüldü: 39 benzersiz kutu adı var ama getRegion ilk eşleşeni döndürdüğü
            // için yalnız 19'u ekrana çıkabiliyor (kalan 20'si önceki kutuların alt
            // kümesi — ör. "Avustralya (Örn: Cairns)", "Norveç (Yaz Ziyaretçisi)";
            // bunlar tür kaydı için yazılmış notlar, kullanıcıya gösterilmek için değil
            // ve hiçbir koordinatta dönmüyorlar, o yüzden çevrilmediler).
            // Çıkabilen 19'un 8'inin çevirisi yoktu — eklenenler bunlar.
            // NOT: sözlükteki 'Japonya Kıyıları' species.js'te YOK (gerçek ad 'Japonya');
            // eskiden beri ölü bir kayıt, sözlük kutulardan sapmış. Silmedim, zararsız.
            'Batı/Orta Akdeniz': 'Batı/Orta Akdeniz',
            'İber Atlantiği & Biskay': 'İber Atlantiği & Biskay',
            'Cebelitarık Boğazı': 'Cebelitarık Boğazı',
            'Fas Atlantik Kıyısı': 'Fas Atlantik Kıyısı',
            'Kuzeybatı Afrika Kıyısı': 'Kuzeybatı Afrika Kıyısı',
            'Hazar Denizi': 'Hazar Denizi',
            'Kanarya Adaları': 'Kanarya Adaları',
            'İzlanda': 'İzlanda',
            'California': 'Kaliforniya',
            'Japonya': 'Japonya',
            'Endonezya & Borneo': 'Endonezya & Borneo',
            'Hindistan & Bengal Körfezi': 'Hindistan & Bengal Körfezi'
        },
        substrate: {
            ROCK: '🪨 Kayalık', SAND: '🏖️ Kum', MUD: '🟫 Çamur',
            SEAGRASS: '🌿 Deniz Çayırı', MIXED: '⬛ Karışık'
        },
        triggers: {
            feedingFrenzy: '⚡ Feeding Frenzy!',
            pressureDrop: 'Basınç Düşüyor',
            majorSolunar: 'Major Solunar',
            minorSolunar: 'Minor Solunar',
            strongCurrent: 'Güçlü Akıntı',
            cloudyGood: 'Kapalı Hava',
            goodSwell: 'Uygun Swell',
            warmingShock: (c) => `🌡️ Isınma Şoku (${c}°C) — Aktifleşme`,
            coolingShock: (c) => `🥶 Ani Soğuma (${c}°C) — Yavaşlatıcı`,
            migrationShock: (c) => `⚡ Sıcaklık Şoku (${c}°C) — Göç Sinyali`,
            warmingTrend: '🌡️ Isınan Su Trendi',
            coolingTrend: '🌡️ Soğuyan Su — Göç Sinyali',
            stableSst: '🌡️ Stabil Su',
            thermocline: (d) => `🌊 Termoklin Bandı (${d}m)`,
            moonlight: (p) => `🌕 Ay Işığı (${p}%)`,
            richPlankton: (c) => `🌿 Zengin Plankton (${c} mg/m³)`,
            activePlankton: '🌿 Aktif Plankton',
            suitablePlankton: '🌿 Uygun Plankton',
            clearWater: '🌿 Temiz Su',
            windyGood: 'Rüzgarlı',
            foamyWater: 'Köpüklü Su',
            headOnWave: '🌊 Dalga Kıyıya Dik Vuruyor',
            needsBoat: 'Tekne gerektirir',
            highWave: '⚠️ Yüksek dalga',
            windGust: '💨 Ani Rüzgar',
            protectedDir: '🌊 Korunaklı Yön',
            swellDominant: '🌊 Swell Dominant — Temiz Su',
            denseFog: '🌫️ Yoğun Sis — TEHLİKELİ',
            reducedVis: '🌫️ Azalan Görüş',
            migrationSeason: (r) => `🔀 Göç Dönemi (${r})`,
            spawningSeason: (r) => `🐟 Üreme Dönemi (${r})`,
            substrateLabel: (s, str) => `${str} zemin`,
            goodTideFlow: '🌊 Verimli Gelgit Akıntısı',
            slackWater: '🌊 Durgun Su (Gelgit Sonu)',
            optimalOxygen: '🧬 İdeal Oksijen Seviyesi',
            lowOxygen: '⚠️ Düşük Oksijen — Metabolik Yavaşlama',
            upwelling: '🌊 Upwelling (Besin Yükselmesi) — Aktifleşme',
        },
        reasons: {
            outOfRegion: (r, regions) => `Bu tür ${r} bölgesinde bulunmaz. Bölgeleri: ${regions}`,
            tooShallow: (d, min) => `Derinlik (${d}m) bu tür için çok sığ (min: ${min}m)`,
            tooDeep: (d, max) => `Derinlik (${d}m) bu tür için çok derin (max: ${max}m)`,
            seasonalLow: (s, p) => `Bu mevsimde (${s}) aktivite düşük (%${p})`,
            seasonalVeryLow: (s, p) => `Bu mevsimde (${s}) aktivite çok düşük (%${p})`,
            tempMismatch: (v, min, max) => `Su sıcaklığı (${v}°C) uygun aralık dışında (${min}-${max}°C)`,
            nightOnly: 'Bu tür gece aktiftir, şu an gündüz',
            dayOnly: 'Bu tür gündüz aktiftir, şu an gece',
            crepuscularOnly: 'Bu tür şafak/akşam aktiftir',
            scoreThreshold: (s) => `Toplam skor (%${s}) listeleme eşiğinin (%15) altında`,
            salinityMismatch: 'Tuzluluk uyumsuz',
            camDeniz: 'Cam deniz',
            boatRequired: 'Tekne gerektirir',
            highWave: 'Yüksek dalga',
        },
            ozelUyari: {
                baslikHirsiz: 'Harami istilası',
                baslikYemGider: 'Haramiler yemi tüketebilir',
                baslikFirsat: 'Canlı yem fırsatı',
                baslikTrakonya: 'Trakonya: basma riski',
                baslikYatisma: 'Fırtına sonrası yatışma',
                yatismaSaat: (yarin, hhmm) => (yarin ? 'yarın ' : '') + hhmm,
                yatismaAcik: (tepe, simdi, bitis) =>
                    `Dalga ${tepe} m'ye çıkmıştı, şimdi ${simdi} m. Fırtına arkası pencere açık: dip karışmış, su bulanık olabilir; kıyıya yakın beslenme artabilir. Pencere ${bitis} civarına kadar sürüyor.`,
                yatismaYakinda: (tepe, basDalga, bas) =>
                    `Fırtına dalgası en çok ${tepe} m; ${bas} civarı ${basDalga} m'ye iniyor. Fırtına arkası pencere o saatte açılıyor: dip karışmış olacak, su da bulanık olabilir.`,
                yatismaKapaniyor: (tepe, simdi) =>
                    `Dalga ${tepe} m'ye çıkmıştı, şimdi ${simdi} m. Fırtına arkası pencerenin son saatleri: su durulmaya başlıyor.`,
                trakonyaMetin: (skor) =>
                    `Trakonya %${skor} aktif. Kumlu sığ zemin ve bulanık su — üzerine basma riski artıyor.`,
                hirsizMetin: (tur, skor, hedef, hedefSkor) =>
                    `${tur} %${skor}, ${hedef} %${hedefSkor} aktif görünüyor. Uyarı; Yemleri haramilere kaptırabilirsiniz.`,
                hirsizMetinHedefsiz: (tur, skor) => `${tur} %${skor} aktif görünüyor. Uyarı; Yeminiz hızlı tükenebilir.`,
                yemGiderMetin: (tur, skor) => `${tur} %${skor} aktif görünüyor. Yemleriniz normalden hızlı tükenebilir.`,
                firsatMetin: (tur, skor, avci, avciSkor) =>
                    `${tur} %${skor} — çapariyle birkaç tane tutup iri iğneye canlı takmayı deneyebilirsiniz. Bölgede ${avci} %${avciSkor}.`,
                tavsiye: {
                    kucukAgiz: 'Yemi sağlam bağlayın veya büyük iğne deneyin',
                    sertGaga: 'Sert gagalı türlerde çelik köstek deneyin',
                    gagalar: 'Yem hırsızı: Yemi iple sıkıca bağlayın',
                    sertYem: 'Sert yem kullanın: madya, kalamar veya uskumru',
                    bolYem: 'Yeminiz tükenebilir, yanınıza ekstra yem alın',
                    ayakSuru: 'Sığda ayağınızı sürüyerek yürüyün',
                },
            },
        notification: {
            title: '🌪️ Fırtına Öncesi Fırsatı Kaçırma!',
            body: (spot) => `${spot} bölgesinde basınç hızla düşüyor, balıklar aşırı iştahlı!`,
            dailyBestTitle: '🌟 Bugün En İyi Meran',
            dailyBestBody: (spot, score) => `Bugün ${spot} merasında balık aktivitesi %${score} seviyesinde! Fırsatı kaçırma.`,
            comebackTitle: (spot, gun, score) => `🎣 ${spot} · ${gun} %${score}`,
            comebackBody: (spot, gun, score) =>
                `Son analiz ettiğin noktada bu haftanın en iyi günü ${gun}. Bakmak ister misin?`,
            // getCoastalLocality() gazetteer'i yalnız Türkiye'yi kapsar.
            // Kapsam dışı bir noktada bildirim başlığı bu değerle kurulur.
            genericShore: 'Kıyı',
            days: { bugun: 'bugün', yarin: 'yarın', adlar:
                ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'] }
        },
        tactic: {
            dominantNote: '⭐ Baskın tür tespit edildi — ticari değeri olan bir balık ise, av için ideal koşullar.',
            TACTIC_DANGER_WAVE: '🚫 TEHLİKELİ DALGALAR! Tekneyle çıkmayın. Bu koşullarda tüm türlerin skoru düşer; korunaklı bir koy veya liman içi tercih edin.',
            TACTIC_ROUGH_WAVE: '⚠️ SERT DALGALAR! Küçük tekneler için riskli. Korunaklı bir koy veya liman içi tercih edin.',
        },
        score: {
            badConditions: 'Koşullar Uygun Değil',
            lowActivity: 'Düşük Aktivite',
            moderateActivity: 'Orta Aktivite',
            goodConditions: 'İyi Koşullar',
        },
        penalties: {
            lethalTemp: 'Letal sıcaklık', criticalTemp: 'Kritik sıcaklık',
            tooShallowSpot: 'Derinlik uyumsuz (çok sığ)', shallowSpot: 'Sığ mera',
            tooDeeply: 'Çok derin', hardToReach: 'Kıyıdan erişim zor',
            openWaterType: 'Açık su / Tekne türü', noonSuppression: 'Öğlen bastırması',
            murkyWater: 'Bulanık su', wavyWater: 'Dalgalı', noSchool: 'Sürü yok',
            schoolActive: 'Sürü aktif!', dangerWave: 'TEHLİKE: Dalga',
            dangerWaveTrigger: '⚠️ TEHLİKE: Çok yüksek dalga!',
            storm: 'FIRTINA', veryWindy: 'Çok rüzgarlı', windy: 'Rüzgarlı',
            heavyRain: 'Şiddetli yağmur', rainy: 'Yağmurlu', lightRain: 'Hafif yağmur',
        },
        moon: {
            newMoon: 'Yeni Ay 🌑', crescentWaxing: 'Hilal 🌒',
            firstQuarter: 'İlk Dördün 🌓', waxingGibbous: "Dolunay'a Gidiş 🌔",
            fullMoon: 'Dolunay 🌕', waningGibbous: 'Dolunay Sonrası 🌖',
            lastQuarter: 'Son Dördün 🌗', crescentWaning: 'Hilal (Azalan) 🌘',
        },
        protected: {
            penalties: ['🚫 AVLANMASI YASAKTIR — Koruma Altında Tür'],
            reason: "🚫 Türkiye'de avlanması kesinlikle yasak — Koruma altında tür (6/2 Tebliğ).",
        },
        safety: {
            ripCurrentLow: 'Çeken akıntı riski düşük görünüyor.',
            ripCurrentModerate: '⚠️ Orta düzeyde çeken akıntı riski — bilmediğiniz kıyılarda temkinli olun.',
            ripCurrentHigh: '🚨 YÜKSEK çeken akıntı riski — dalga/rüzgar koşulları güçlü bir dip akıntısına uygun. Denize girmeyin.',
            ripCurrentDisclaimer: 'Bu, hava/dalga verisinden üretilen bir TAHMİNDİR; resmi cankurtaran, sahil güvenlik uyarılarının veya kırmızı bayrak sisteminin yerine geçmez.',
        },
        scan: {
            weather: 'Hava verisi alınıyor...',
            depth: 'Derinlik bilgisine ulaşıldı, analiz güncelleniyor...',
            landError: 'Burası kara parçası'
        },
        errors: {
            missingParams: 'lat, lon ve fishKey gerekli',
            authRequired: 'Giriş gerekli',
            fishNotFound: 'Tür bulunamadı',
            limitExceeded: 'Günlük limitiniz doldu.',
            dbLoading: 'Tür veritabanı yükleniyor, lütfen tekrar deneyin',
            fetchError: 'Hava/deniz verisi alınamadı, lütfen tekrar deneyin',
            apiBusy: 'Hava durumu API geçici olarak meşgul. 5-10 dakika sonra tekrar deneyin.',
            authServiceError: 'Doğrulama servisi hazır değil, lütfen tekrar deneyin',
            authFailed: 'Doğrulama başarısız, lütfen tekrar deneyin',
            invalidCoords: 'Geçersiz koordinat: lat ve lon sayısal olmalı',
            invalidPurchase: 'Geçersiz satın alma',
            subNotActive: 'Abonelik aktif değil',
            productMismatch: 'Ürün eşleşmedi',
            purchaseNotFound: 'Satın alma bulunamadı',
            invalidPlan: 'Geçersiz abonelik planı',
            scanLimit: (limit) => `Günlük ${limit} tarama hakkınızı kullandınız. PRO ile sınırsız tarama yapın.`
        }
    },
    en: {
        zones: {
            shallowSand: 'Shallow Sand', shallowRock: 'Shallow Rock',
            mid: 'Mid Water', deep: 'Deep Water'
        },
        regions: {
            'EGE': 'AEGEAN', 'AKDENİZ': 'MEDITERRANEAN',
            'MARMARA': 'MARMARA SEA', 'KARADENİZ': 'BLACK SEA',
            'AÇIK DENİZ': 'OPEN SEA',
            'Florida': 'Florida',
            'Japonya Kıyıları': 'Japan Coasts',
            'Güney Afrika Kıyıları': 'South Africa Coasts',
            'Birleşik Arap Emirlikleri & Körfez': 'UAE & Persian Gulf',
            'Yeni Zelanda Kıyıları': 'New Zealand Coasts',
            'Brezilya Kıyıları': 'Brazil Coasts',
            'Tayland & Güneydoğu Asya': 'Thailand & SE Asia',
            'Kızıldeniz Havzası': 'Red Sea Basin',
            'Birleşik Krallık Kıyıları': 'United Kingdom Coasts',
            'ABD Kuzeydoğu Kıyıları': 'US Northeast Coasts',
            'Norveç': 'Norway',
            'Avustralya': 'Australia',
            // [4.14 — 2026-08-11] Buradan aşağısı species.js habitatBboxes'tan gelen
            // GLOBAL bölge adları. Sözlükte olmayan ad ekrana HAM TÜRKÇE çıkıyordu:
            // displayRegion = getCoastalLocality(...) || i18n(lang).regions[name] || name
            // ve getCoastalLocality yalnız Türkiye'ye bakıyor (tr-coastal-localities.json),
            // yurt dışında hep null. Yani Barselona'daki İspanyol kullanıcı ekranında
            // "Batı/Orta Akdeniz" yazıyordu.
            // Ölçüldü: 39 benzersiz kutu adı var ama getRegion ilk eşleşeni döndürdüğü
            // için yalnız 19'u ekrana çıkabiliyor (kalan 20'si önceki kutuların alt
            // kümesi — ör. "Avustralya (Örn: Cairns)", "Norveç (Yaz Ziyaretçisi)";
            // bunlar tür kaydı için yazılmış notlar, kullanıcıya gösterilmek için değil
            // ve hiçbir koordinatta dönmüyorlar, o yüzden çevrilmediler).
            // Çıkabilen 19'un 8'inin çevirisi yoktu — eklenenler bunlar.
            // NOT: sözlükteki 'Japonya Kıyıları' species.js'te YOK (gerçek ad 'Japonya');
            // eskiden beri ölü bir kayıt, sözlük kutulardan sapmış. Silmedim, zararsız.
            'Batı/Orta Akdeniz': 'Western/Central Mediterranean',
            'İber Atlantiği & Biskay': 'Iberian Atlantic & Bay of Biscay',
            'Cebelitarık Boğazı': 'Strait of Gibraltar',
            'Fas Atlantik Kıyısı': 'Atlantic Coast of Morocco',
            'Kuzeybatı Afrika Kıyısı': 'Northwest African Coast',
            'Hazar Denizi': 'Caspian Sea',
            'Kanarya Adaları': 'Canary Islands',
            'İzlanda': 'Iceland',
            'California': 'California',
            'Japonya': 'Japan',
            'Endonezya & Borneo': 'Indonesia & Borneo',
            'Hindistan & Bengal Körfezi': 'India & Bay of Bengal'
        },
        substrate: {
            ROCK: '🪨 Rocky', SAND: '🏖️ Sandy', MUD: '🟫 Muddy',
            SEAGRASS: '🌿 Seagrass', MIXED: '⬛ Mixed'
        },
        triggers: {
            feedingFrenzy: '⚡ Feeding Frenzy!',
            pressureDrop: 'Pressure Dropping',
            majorSolunar: 'Major Solunar',
            minorSolunar: 'Minor Solunar',
            strongCurrent: 'Strong Current',
            cloudyGood: 'Overcast',
            goodSwell: 'Favorable Swell',
            warmingShock: (c) => `🌡️ Warming Shock (${c}°C) — Activation`,
            coolingShock: (c) => `🥶 Sudden Cooling (${c}°C) — Slowdown`,
            migrationShock: (c) => `⚡ Temp Shock (${c}°C) — Migration Signal`,
            warmingTrend: '🌡️ Warming Water Trend',
            coolingTrend: '🌡️ Cooling Water — Migration Signal',
            stableSst: '🌡️ Stable Water Temp',
            thermocline: (d) => `🌊 Thermocline Layer (${d}m)`,
            moonlight: (p) => `🌕 Moonlight (${p}%)`,
            richPlankton: (c) => `🌿 Rich Plankton (${c} mg/m³)`,
            activePlankton: '🌿 Active Plankton',
            suitablePlankton: '🌿 Suitable Plankton',
            clearWater: '🌿 Clear Water',
            windyGood: 'Windy',
            foamyWater: 'Foamy Water',
            headOnWave: '🌊 Wave Hitting Shore Head-On',
            needsBoat: 'Boat required',
            highWave: '⚠️ High waves',
            windGust: '💨 Wind Gust',
            protectedDir: '🌊 Protected Direction',
            swellDominant: '🌊 Swell Dominant — Clean Water',
            denseFog: '🌫️ Dense Fog — DANGEROUS',
            reducedVis: '🌫️ Reduced Visibility',
            migrationSeason: (r) => `🔀 Migration Season (${r})`,
            spawningSeason: (r) => `🐟 Spawning Season (${r})`,
            substrateLabel: (s, str) => `${str} bottom`,
            goodTideFlow: '🌊 Favorable Tidal Flow',
            slackWater: '🌊 Slack Water (End of Tide)',
            optimalOxygen: '🧬 Optimal Oxygen Level',
            lowOxygen: '⚠️ Low Oxygen — Metabolic Slowdown',
            upwelling: '🌊 Upwelling (Nutrient Rise) — Activation',
        },
        reasons: {
            outOfRegion: (r, regions) => `This species is not found in ${r}. Regions: ${regions}`,
            tooShallow: (d, min) => `Depth (${d}m) too shallow for this species (min: ${min}m)`,
            tooDeep: (d, max) => `Depth (${d}m) too deep for this species (max: ${max}m)`,
            seasonalLow: (s, p) => `Activity is low in this season (${s}) (%${p})`,
            seasonalVeryLow: (s, p) => `Activity is very low in this season (${s}) (%${p})`,
            tempMismatch: (v, min, max) => `Water temperature (${v}°C) is outside the suitable range (${min}-${max}°C)`,
            nightOnly: 'This species is active at night, currently daytime',
            dayOnly: 'This species is active during the day, currently night',
            crepuscularOnly: 'This species is active at dawn/dusk',
            scoreThreshold: (s) => `Total score (%${s}) is below the listing threshold (%15)`,
            salinityMismatch: 'Salinity mismatch',
            camDeniz: 'Glassy sea',
            boatRequired: 'Boat required',
            highWave: 'High waves',
        },
            ozelUyari: {
                baslikHirsiz: 'Bait thieves swarming',
                baslikYemGider: 'Thieves may strip your bait',
                baslikFirsat: 'Live bait opportunity',
                baslikTrakonya: 'Weever fish: step risk',
                baslikYatisma: 'After-storm window',
                yatismaSaat: (yarin, hhmm) => (yarin ? 'tomorrow ' : '') + hhmm,
                yatismaAcik: (tepe, simdi, bitis) =>
                    `Waves reached ${tepe} m and are now ${simdi} m. The after-storm window is open: the bottom is stirred up and the water murky, so feeding close to shore can pick up. It lasts until about ${bitis}.`,
                yatismaYakinda: (tepe, basDalga, bas) =>
                    `Storm waves peak at ${tepe} m and drop to ${basDalga} m around ${bas}. The after-storm window opens then: stirred-up bottom, murky water.`,
                yatismaKapaniyor: (tepe, simdi) =>
                    `Waves reached ${tepe} m and are now ${simdi} m. These are the last hours of the after-storm window: the water is starting to clear.`,
                trakonyaMetin: (skor) =>
                    `Weever ${skor}% active. Sandy shallows and murky water raise the risk of stepping on one.`,
                hirsizMetin: (tur, skor, hedef, hedefSkor) =>
                    `${tur} at ${skor}%, ${hedef} at ${hedefSkor}%. Heads up — the thieves may take your bait first.`,
                hirsizMetinHedefsiz: (tur, skor) => `${tur} at ${skor}%. Heads up — your bait may run out fast.`,
                yemGiderMetin: (tur, skor) => `${tur} at ${skor}%. Your bait could run down quicker than usual.`,
                firsatMetin: (tur, skor, avci, avciSkor) =>
                    `${tur} at ${skor}% — you could catch a few on a sabiki and try one live on a bigger hook. ${avci} at ${avciSkor}% nearby.`,
                tavsiye: {
                    kucukAgiz: 'Tie the bait on firmly or try a bigger hook',
                    sertGaga: 'For hard-beaked species, try a wire trace',
                    gagalar: 'Bait thief: bind the bait tightly with thread',
                    sertYem: 'Use tougher bait: murex, squid or mackerel',
                    bolYem: 'Your bait may run out, bring extra with you',
                    ayakSuru: 'Shuffle your feet in the shallows',
                },
            },
        notification: {
            title: '🌪️ Pre-Storm Opportunity!',
            body: (spot) => `Pressure dropping fast at ${spot} — fish may be active!`,
            dailyBestTitle: '🌟 Best Spot Today',
            dailyBestBody: (spot, score) => `Fish activity at ${spot} is at ${score}% today! Don't miss out.`,
            comebackTitle: (spot, gun, score) => `🎣 ${spot} · ${gun} ${score}%`,
            comebackBody: (spot, gun, score) =>
                `${gun} is the best day this week at the spot you last checked. Want a look?`,
            // getCoastalLocality() gazetteer'i yalnız Türkiye'yi kapsar.
            // Kapsam dışı bir noktada bildirim başlığı bu değerle kurulur.
            genericShore: 'The coast',
            days: { bugun: 'today', yarin: 'tomorrow', adlar:
                ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] }
        },
        tactic: {
            dominantNote: '⭐ Dominant species detected — if commercially valued, ideal conditions for a catch.',
            TACTIC_DANGER_WAVE: '🚫 DANGEROUS WAVES! Do not go out by boat. Every species scores low in these conditions; prefer a sheltered cove or harbour.',
            TACTIC_ROUGH_WAVE: '⚠️ ROUGH WAVES! Risky for small boats. Prefer a sheltered cove or harbour.',
        },
        score: {
            badConditions: 'Poor Conditions',
            lowActivity: 'Low Activity',
            moderateActivity: 'Moderate Activity',
            goodConditions: 'Good Conditions',
        },
        penalties: {
            lethalTemp: 'Lethal temp', criticalTemp: 'Critical temp',
            tooShallowSpot: 'Depth mismatch (too shallow)', shallowSpot: 'Shallow spot',
            tooDeeply: 'Too deep', hardToReach: 'Hard to reach from shore',
            openWaterType: 'Open water / Boat species', noonSuppression: 'Midday suppression',
            murkyWater: 'Murky water', wavyWater: 'Choppy', noSchool: 'No school',
            schoolActive: 'School active!', dangerWave: 'DANGER: Wave',
            dangerWaveTrigger: '⚠️ DANGER: Very high waves!',
            storm: 'STORM', veryWindy: 'Very windy', windy: 'Windy',
            heavyRain: 'Heavy rain', rainy: 'Rainy', lightRain: 'Light rain',
        },
        moon: {
            newMoon: 'New Moon 🌑', crescentWaxing: 'Crescent 🌒',
            firstQuarter: 'First Quarter 🌓', waxingGibbous: 'Waxing Gibbous 🌔',
            fullMoon: 'Full Moon 🌕', waningGibbous: 'Waning Gibbous 🌖',
            lastQuarter: 'Last Quarter 🌗', crescentWaning: 'Waning Crescent 🌘',
        },
        protected: {
            penalties: ['🚫 FISHING PROHIBITED — Protected Species'],
            reason: '🚫 Fishing strictly prohibited in Turkey — Protected species (Regulation 6/2).',
        },
        safety: {
            ripCurrentLow: 'Rip current risk appears low.',
            ripCurrentModerate: '⚠️ Moderate rip current risk — be cautious at unfamiliar beaches.',
            ripCurrentHigh: '🚨 HIGH rip current risk — wave/wind conditions favor a strong rip current. Do not enter the water.',
            ripCurrentDisclaimer: 'This is an ESTIMATE generated from weather/wave data; it does not replace official lifeguard, coast guard warnings, or flag systems.',
        },
        scan: {
            weather: 'Fetching weather data...',
            depth: 'Depth data obtained, updating analysis...',
            landError: 'This is land'
        },
        errors: {
            missingParams: 'lat, lon and fishKey are required',
            authRequired: 'Login required',
            fishNotFound: 'Species not found',
            limitExceeded: 'Daily limit exceeded.',
            dbLoading: 'Species database is loading, please try again',
            fetchError: 'Marine data could not be retrieved, please try again',
            apiBusy: 'Weather API is temporarily busy. Please try again in 5-10 minutes.',
            authServiceError: 'Auth service is not ready, please try again',
            authFailed: 'Authentication failed, please try again',
            invalidCoords: 'Invalid coordinates: lat and lon must be numeric',
            invalidPurchase: 'Invalid purchase',
            subNotActive: 'Subscription not active',
            productMismatch: 'Product mismatch',
            purchaseNotFound: 'Purchase not found',
            invalidPlan: 'Invalid subscription plan',
            scanLimit: (limit) => `Daily limit of ${limit} scans reached. Upgrade to PRO for unlimited scans.`
        }
    },
    es: {
        zones: {
            shallowSand: 'Arena poco profunda', shallowRock: 'Roca poco profunda',
            mid: 'Aguas medias', deep: 'Aguas profundas'
        },
        regions: {
            'EGE': 'EGEO', 'AKDENİZ': 'MEDITERRÁNEO',
            'MARMARA': 'MAR DE MÁRMARA', 'KARADENİZ': 'MAR NEGRO',
            'AÇIK DENİZ': 'MAR ABIERTO',
            'Florida': 'Florida',
            'Japonya Kıyıları': 'Costas de Japón',
            'Güney Afrika Kıyıları': 'Costas de Sudáfrica',
            'Birleşik Arap Emirlikleri & Körfez': 'EAU y el Golfo',
            'Yeni Zelanda Kıyıları': 'Costas de Nueva Zelanda',
            'Brezilya Kıyıları': 'Costas de Brasil',
            'Tayland & Güneydoğu Asya': 'Tailandia y SE Asiático',
            'Kızıldeniz Havzası': 'Cuenca del Mar Rojo',
            'Birleşik Krallık Kıyıları': 'Costas del Reino Unido',
            'ABD Kuzeydoğu Kıyıları': 'Costas del Noreste de EE.UU.',
            'Norveç': 'Noruega',
            'Avustralya': 'Australia',
            // [4.14 — 2026-08-11] Buradan aşağısı species.js habitatBboxes'tan gelen
            // GLOBAL bölge adları. Sözlükte olmayan ad ekrana HAM TÜRKÇE çıkıyordu:
            // displayRegion = getCoastalLocality(...) || i18n(lang).regions[name] || name
            // ve getCoastalLocality yalnız Türkiye'ye bakıyor (tr-coastal-localities.json),
            // yurt dışında hep null. Yani Barselona'daki İspanyol kullanıcı ekranında
            // "Batı/Orta Akdeniz" yazıyordu.
            // Ölçüldü: 39 benzersiz kutu adı var ama getRegion ilk eşleşeni döndürdüğü
            // için yalnız 19'u ekrana çıkabiliyor (kalan 20'si önceki kutuların alt
            // kümesi — ör. "Avustralya (Örn: Cairns)", "Norveç (Yaz Ziyaretçisi)";
            // bunlar tür kaydı için yazılmış notlar, kullanıcıya gösterilmek için değil
            // ve hiçbir koordinatta dönmüyorlar, o yüzden çevrilmediler).
            // Çıkabilen 19'un 8'inin çevirisi yoktu — eklenenler bunlar.
            // NOT: sözlükteki 'Japonya Kıyıları' species.js'te YOK (gerçek ad 'Japonya');
            // eskiden beri ölü bir kayıt, sözlük kutulardan sapmış. Silmedim, zararsız.
            'Batı/Orta Akdeniz': 'Mediterráneo occidental y central',
            'İber Atlantiği & Biskay': 'Atlántico ibérico y golfo de Vizcaya',
            'Cebelitarık Boğazı': 'Estrecho de Gibraltar',
            'Fas Atlantik Kıyısı': 'Costa atlántica de Marruecos',
            'Kuzeybatı Afrika Kıyısı': 'Costa noroeste de África',
            'Hazar Denizi': 'Mar Caspio',
            'Kanarya Adaları': 'Islas Canarias',
            'İzlanda': 'Islandia',
            'California': 'California',
            'Japonya': 'Japón',
            'Endonezya & Borneo': 'Indonesia y Borneo',
            'Hindistan & Bengal Körfezi': 'India y golfo de Bengala'
        },
        substrate: {
            ROCK: '🪨 Rocoso', SAND: '🏖️ Arenoso', MUD: '🟫 Fangoso',
            SEAGRASS: '🌿 Pradera marina', MIXED: '⬛ Mixto'
        },
        triggers: {
            feedingFrenzy: '⚡ ¡Frenesí alimentario!',
            pressureDrop: 'Presión bajando',
            majorSolunar: 'Mayor Solunar',
            minorSolunar: 'Menor Solunar',
            strongCurrent: 'Corriente fuerte',
            cloudyGood: 'Nublado ideal',
            goodSwell: 'Swell favorable',
            warmingShock: (c) => `🌡️ Choque térmico (${c}°C) — Activación`,
            coolingShock: (c) => `🥶 Enfriamiento brusco (${c}°C) — Ralentización`,
            migrationShock: (c) => `⚡ Choque de temp. (${c}°C) — Señal de migración`,
            warmingTrend: '🌡️ Tendencia de calentamiento',
            coolingTrend: '🌡️ Enfriamiento — Señal de migración',
            stableSst: '🌡️ Temperatura estable',
            thermocline: (d) => `🌊 Capa termoclina (${d}m)`,
            moonlight: (p) => `🌕 Luz lunar (${p}%)`,
            richPlankton: (c) => `🌿 Plancton rico (${c} mg/m³)`,
            activePlankton: '🌿 Plancton activo',
            suitablePlankton: '🌿 Plancton adecuado',
            clearWater: '🌿 Agua limpia',
            windyGood: 'Ventoso favorable',
            foamyWater: 'Agua espumosa',
            headOnWave: '🌊 Ola golpeando de frente',
            needsBoat: 'Requiere embarcación',
            highWave: '⚠️ Oleaje alto',
            windGust: '💨 Ráfagas de viento',
            protectedDir: '🌊 Dirección protegida',
            swellDominant: '🌊 Swell dominante — Agua limpia',
            denseFog: '🌫️ Niebla densa — PELIGRO',
            reducedVis: '🌫️ Visibilidad reducida',
            migrationSeason: (r) => `🔀 Temporada de migración (${r})`,
            spawningSeason: (r) => `🐟 Temporada de desove (${r})`,
            substrateLabel: (s, str) => `Fondo ${str}`,
            goodTideFlow: '🌊 Flujo de marea favorable',
            slackWater: '🌊 Marea muerta (Repunte)',
            optimalOxygen: '🧬 Nivel de oxígeno óptimo',
            lowOxygen: '⚠️ Oxígeno bajo — Metabolismo lento',
            upwelling: '🌊 Upwelling (Afloramiento) — Activación',
        },
        reasons: {
            outOfRegion: (r, regions) => `Esta especie no se encuentra en ${r}. Regiones: ${regions}`,
            tooShallow: (d, min) => `Profundidad insuficiente (${d}m < ${min}m)`,
            tooDeep: (d, max) => `Profundidad excesiva (${d}m > ${max}m)`,
            seasonalLow: (s, p) => `Actividad baja en esta temporada (${s}) (%${p})`,
            seasonalVeryLow: (s, p) => `Actividad muy baja en esta temporada (${s}) (%${p})`,
            tempMismatch: (v, min, max) => `Temperatura (${v}°C) fuera del rango adecuado (${min}-${max}°C)`,
            nightOnly: 'Especie nocturna (actualmente día)',
            dayOnly: 'Especie diurna (actualmente noche)',
            crepuscularOnly: 'Activa al amanecer/atardecer',
            scoreThreshold: (s) => `Puntuación total (%${s}) bajo el umbral (%15)`,
            salinityMismatch: 'Salinidad incompatible',
            camDeniz: 'Mar de cristal',
            boatRequired: 'Requiere embarcación',
            highWave: 'Oleaje alto',
        },
            ozelUyari: {
                baslikHirsiz: 'Invasión de ladrones de cebo',
                baslikYemGider: 'Los ladrones pueden acabar el cebo',
                baslikFirsat: 'Oportunidad de cebo vivo',
                baslikTrakonya: 'Araña: riesgo de pisarla',
                baslikYatisma: 'Ventana tras el temporal',
                yatismaSaat: (yarin, hhmm) => (yarin ? 'mañana a las ' : 'las ') + hhmm,
                yatismaAcik: (tepe, simdi, bitis) =>
                    `El oleaje llegó a ${tepe} m y ahora está en ${simdi} m. La ventana tras el temporal está abierta: el fondo está removido y el agua turbia, así que la actividad cerca de la orilla puede aumentar. Dura hasta ${bitis} aproximadamente.`,
                yatismaYakinda: (tepe, basDalga, bas) =>
                    `El oleaje del temporal llega a ${tepe} m y baja a ${basDalga} m hacia ${bas}. Entonces se abre la ventana tras el temporal: fondo removido, agua turbia.`,
                yatismaKapaniyor: (tepe, simdi) =>
                    `El oleaje llegó a ${tepe} m y ahora está en ${simdi} m. Son las últimas horas de la ventana tras el temporal: el agua empieza a aclararse.`,
                trakonyaMetin: (skor) =>
                    `Araña ${skor}% activa. Fondo arenoso poco profundo y agua turbia aumentan el riesgo.`,
                hirsizMetin: (tur, skor, hedef, hedefSkor) =>
                    `${tur} al ${skor}%, ${hedef} al ${hedefSkor}%. Atención: los ladrones podrían llevarse el cebo antes.`,
                hirsizMetinHedefsiz: (tur, skor) => `${tur} al ${skor}%. Atención: tu cebo podría acabarse rápido.`,
                yemGiderMetin: (tur, skor) => `${tur} al ${skor}%. El cebo podría agotarse antes de lo normal.`,
                firsatMetin: (tur, skor, avci, avciSkor) =>
                    `${tur} al ${skor}% — podrías capturar algunos con sabiki y probar uno vivo en un anzuelo grande. ${avci} al ${avciSkor}% en la zona.`,
                tavsiye: {
                    kucukAgiz: 'Ata bien el cebo o prueba un anzuelo mayor',
                    sertGaga: 'En especies de pico duro, prueba cable de acero',
                    gagalar: 'Ladrón de cebo: ata el cebo firme con hilo',
                    sertYem: 'Usa cebo duro: cañadilla, calamar o caballa',
                    bolYem: 'Tu cebo puede acabarse, lleva de más',
                    ayakSuru: 'Arrastra los pies en aguas someras',
                },
            },
        notification: {
            title: '🌪️ ¡Oportunidad pre-tormenta!',
            body: (spot) => `La presión cae rápido en ${spot} — ¡los peces pueden estar activos!`,
            dailyBestTitle: '🌟 Mejor lugar de hoy',
            dailyBestBody: (spot, score) => `¡La actividad de pesca en ${spot} es del ${score}% hoy! No te lo pierdas.`,
            comebackTitle: (spot, gun, score) => `🎣 ${spot} · ${gun} ${score}%`,
            comebackBody: (spot, gun, score) =>
                `El ${gun} es el mejor día de la semana en el punto que analizaste. ¿Lo vemos?`,
            // getCoastalLocality() gazetteer'i yalnız Türkiye'yi kapsar.
            // Kapsam dışı bir noktada bildirim başlığı bu değerle kurulur.
            genericShore: 'La costa',
            days: { bugun: 'hoy', yarin: 'mañana', adlar:
                ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'] }
        },
        tactic: {
            dominantNote: '⭐ Especie dominante detectada — si tiene valor comercial, condiciones ideales.',
            TACTIC_DANGER_WAVE: '🚫 ¡OLAS PELIGROSAS! No salgas en barco. Con estas condiciones todas las especies puntúan bajo; elige una cala o puerto resguardado.',
            TACTIC_ROUGH_WAVE: '⚠️ OLEAJE FUERTE! Riesgoso para botes pequeños. Elige una cala o puerto resguardado.',
        },
        score: {
            badConditions: 'Condiciones malas',
            lowActivity: 'Actividad baja',
            moderateActivity: 'Actividad moderada',
            goodConditions: 'Condiciones buenas',
        },
        penalties: {
            lethalTemp: 'Temp. letal', criticalTemp: 'Temp. crítica',
            tooShallowSpot: 'Profundidad incompatible (muy poco profundo)', shallowSpot: 'Punto poco profundo',
            tooDeeply: 'Demasiado profundo', hardToReach: 'Difícil acceso desde costa',
            openWaterType: 'Especie de mar abierto / Embarcación', noonSuppression: 'Supresión del mediodía',
            murkyWater: 'Agua turbia', wavyWater: 'Agitado', noSchool: 'Sin banco de peces',
            schoolActive: '¡Banco de peces activo!', dangerWave: 'PELIGRO: Ola',
            dangerWaveTrigger: '⚠️ ¡PELIGRO: Olas muy altas!',
            storm: 'TORMENTA', veryWindy: 'Muy ventoso', windy: 'Ventoso',
            heavyRain: 'Lluvia intensa', rainy: 'Lluvioso', lightRain: 'Lluvia ligera',
        },
        moon: {
            newMoon: 'Luna Nueva 🌑', crescentWaxing: 'Luna Creciente 🌒',
            firstQuarter: 'Cuarto Creciente 🌓', waxingGibbous: 'Luna Gibosa Creciente 🌔',
            fullMoon: 'Luna Llena 🌕', waningGibbous: 'Luna Gibosa Menguante 🌖',
            lastQuarter: 'Cuarto Menguante 🌗', crescentWaning: 'Luna Menguante 🌘',
        },
        protected: {
            penalties: ['🚫 PESCA PROHIBIDA — Especie Protegida'],
            reason: '🚫 Pesca estrictamente prohibida en Turquía — Especie protegida (Regulación 6/2).',
        },
        safety: {
            ripCurrentLow: 'El riesgo de corriente de resaca parece bajo.',
            ripCurrentModerate: '⚠️ Riesgo moderado de corriente de resaca — tenga precaución en playas desconocidas.',
            ripCurrentHigh: '🚨 Riesgo ALTO de corriente de resaca — las condiciones de olas/viento favorecen una fuerte corriente de resaca. No entre al agua.',
            ripCurrentDisclaimer: 'Esto es una ESTIMACIÓN generada a partir de datos meteorológicos/oleaje; no reemplaza las advertencias oficiales de socorristas, guardacostas o el sistema de banderas.',
        },
        scan: {
            weather: 'Obteniendo datos meteorológicos...',
            depth: 'Información de profundidad obtenida, actualizando análisis...',
            landError: 'Esto es tierra'
        },
        errors: {
            missingParams: 'Se requieren lat, lon y fishKey',
            authRequired: 'Inicio de sesión requerido',
            fishNotFound: 'Especie no encontrada',
            limitExceeded: 'Límite diario excedido.',
            dbLoading: 'La base de datos de especies se está cargando, inténtelo de nuevo',
            fetchError: 'No se pudieron obtener datos marinos, inténtelo de nuevo',
            apiBusy: 'API del clima ocupada. Reintente en 5-10 minutos.',
            authServiceError: 'Servicio de autenticación no listo, inténtelo de nuevo',
            authFailed: 'Autenticación fallida, inténtelo de nuevo',
            invalidCoords: 'Coordenadas inválidas: lat y lon deben ser numéricas',
            invalidPurchase: 'Compra inválida',
            subNotActive: 'Suscripción no activa',
            productMismatch: 'El producto no coincide',
            purchaseNotFound: 'Compra no encontrada',
            invalidPlan: 'Plan de suscripción inválido',
            scanLimit: (limit) => `Límite diario de ${limit} escaneos alcanzado. Actualiza a PRO para escaneos ilimitados.`
        }
    },
    el: {
        zones: {
            shallowSand: 'Αβαθής Άμμος', shallowRock: 'Αβαθής Βράχος',
            mid: 'Μεσαία Στρώση', deep: 'Βαθιά Νερά'
        },
        regions: {
            'EGE': 'ΑΙΓΑΙΟ', 'AKDENİZ': 'ΜΕΣΟΓΕΙΟΣ',
            'MARMARA': 'ΘΑΛΑΣΣΑ ΜΑΡΜΑΡΑ', 'KARADENİZ': 'ΜΑΥΡΗ ΘΑΛΑΣΣΑ',
            'AÇIK DENİZ': 'ΑΝΟΙΧΤΗ ΘΑΛΑΣΣΑ',
            'Florida': 'Florida',
            'Japonya Kıyıları': 'Ακτές Ιαπωνίας',
            'Güney Afrika Kıyıları': 'Ακτές Νότιας Αφρικής',
            'Birleşik Arap Emirlikleri & Körfez': 'ΗΑΕ & Περσικός Κόλπος',
            'Yeni Zelanda Kıyıları': 'Ακτές Νέας Ζηλανδίας',
            'Brezilya Kıyıları': 'Ακτές Βραζιλίας',
            'Tayland & Güneydoğu Asya': 'Ταϊλάνδη & ΝΑ Ασία',
            'Kızıldeniz Havzası': 'Λεκάνη Ερυθράς Θάλασσας',
            'Birleşik Krallık Kıyıları': 'Ακτές Ηνωμένου Βασιλείου',
            'ABD Kuzeydoğu Kıyıları': 'Βορειοανατολικές Ακτές ΗΠΑ',
            'Norveç': 'Νορβηγία',
            'Avustralya': 'Αυστραλία',
            // [4.14 — 2026-08-11] Buradan aşağısı species.js habitatBboxes'tan gelen
            // GLOBAL bölge adları. Sözlükte olmayan ad ekrana HAM TÜRKÇE çıkıyordu:
            // displayRegion = getCoastalLocality(...) || i18n(lang).regions[name] || name
            // ve getCoastalLocality yalnız Türkiye'ye bakıyor (tr-coastal-localities.json),
            // yurt dışında hep null. Yani Barselona'daki İspanyol kullanıcı ekranında
            // "Batı/Orta Akdeniz" yazıyordu.
            // Ölçüldü: 39 benzersiz kutu adı var ama getRegion ilk eşleşeni döndürdüğü
            // için yalnız 19'u ekrana çıkabiliyor (kalan 20'si önceki kutuların alt
            // kümesi — ör. "Avustralya (Örn: Cairns)", "Norveç (Yaz Ziyaretçisi)";
            // bunlar tür kaydı için yazılmış notlar, kullanıcıya gösterilmek için değil
            // ve hiçbir koordinatta dönmüyorlar, o yüzden çevrilmediler).
            // Çıkabilen 19'un 8'inin çevirisi yoktu — eklenenler bunlar.
            // NOT: sözlükteki 'Japonya Kıyıları' species.js'te YOK (gerçek ad 'Japonya');
            // eskiden beri ölü bir kayıt, sözlük kutulardan sapmış. Silmedim, zararsız.
            'Batı/Orta Akdeniz': 'Δυτική/Κεντρική Μεσόγειος',
            'İber Atlantiği & Biskay': 'Ιβηρικός Ατλαντικός & Βισκαϊκός Κόλπος',
            'Cebelitarık Boğazı': 'Στενά του Γιβραλτάρ',
            'Fas Atlantik Kıyısı': 'Ατλαντική ακτή του Μαρόκου',
            'Kuzeybatı Afrika Kıyısı': 'Βορειοδυτική ακτή της Αφρικής',
            'Hazar Denizi': 'Κασπία Θάλασσα',
            'Kanarya Adaları': 'Κανάρια Νησιά',
            'İzlanda': 'Ισλανδία',
            'California': 'Καλιφόρνια',
            'Japonya': 'Ιαπωνία',
            'Endonezya & Borneo': 'Ινδονησία & Βόρνεο',
            'Hindistan & Bengal Körfezi': 'Ινδία & Κόλπος Βεγγάλης'
        },
        substrate: {
            ROCK: '🪨 Βραχώδες', SAND: '🏖️ Αμμώδες', MUD: '🟫 Λασπώδες',
            SEAGRASS: '🌿 Θαλάσσια Χόρτα', MIXED: '⬛ Μικτό'
        },
        triggers: {
            feedingFrenzy: '⚡ Feeding Frenzy!',
            pressureDrop: 'Πτώση Πίεσης',
            majorSolunar: 'Κύρια Σεληνιακή',
            minorSolunar: 'Δευτερεύουσα Σεληνιακή',
            strongCurrent: 'Ισχυρό Ρεύμα',
            cloudyGood: 'Συννεφιά',
            goodSwell: 'Ευνοϊκό Κύμα',
            warmingShock: (c) => `🌡️ Θερμικό Σοκ (${c}°C) — Ενεργοποίηση`,
            coolingShock: (c) => `🥶 Απότομη Ψύξη (${c}°C) — Επιβράδυνση`,
            migrationShock: (c) => `⚡ Θερμοκρασιακό Σοκ (${c}°C) — Σήμα Μετανάστευσης`,
            warmingTrend: '🌡️ Τάση Θέρμανσης Νερού',
            coolingTrend: '🌡️ Ψύξη Νερού — Σήμα Μετανάστευσης',
            stableSst: '🌡️ Σταθερή Θερμοκρασία',
            thermocline: (d) => `🌊 Θερμοκλινές (${d}m)`,
            moonlight: (p) => `🌕 Σεληνόφως (${p}%)`,
            richPlankton: (c) => `🌿 Πλούσιο Πλαγκτόν (${c} mg/m³)`,
            activePlankton: '🌿 Ενεργό Πλαγκτόν',
            suitablePlankton: '🌿 Κατάλληλο Πλαγκτόν',
            clearWater: '🌿 Καθαρό Νερό',
            windyGood: 'Άνεμος',
            foamyWater: 'Αφρώδες Νερό',
            headOnWave: '🌊 Κύμα Κάθετο στην Ακτή',
            needsBoat: 'Απαιτεί σκάφος',
            highWave: '⚠️ Ψηλά κύματα',
            windGust: '💨 Ριπή Ανέμου',
            protectedDir: '🌊 Προστατευμένη Κατεύθυνση',
            swellDominant: '🌊 Κυρίαρχο Κύμα — Καθαρό Νερό',
            denseFog: '🌫️ Πυκνή Ομίχλη — ΕΠΙΚΙΝΔΥΝΟ',
            reducedVis: '🌫️ Μειωμένη Ορατότητα',
            migrationSeason: (r) => `🔀 Εποχή Μετανάστευσης (${r})`,
            spawningSeason: (r) => `🐟 Εποχή Αναπαραγωγής (${r})`,
            substrateLabel: (s, str) => `Πυθμένας ${str}`,
            goodTideFlow: '🌊 Ευνοϊκή Ροή Παλίρροιας',
            slackWater: '🌊 Νεκρά Θάλασσα (Τέλος Παλίρροιας)',
            optimalOxygen: '🧬 Βέλτιστο Επίπεδο Οξυγόνου',
            lowOxygen: '⚠️ Χαμηλό Οξυγόνο — Μεταβολική Επιβράδυνση',
            upwelling: '🌊 Ανύψωση (Θρεπτικά) — Ενεργοποίηση',
        },
        reasons: {
            outOfRegion: (r, regions) => `Αυτό το είδος δεν βρίσκεται στο ${r}. Περιοχές: ${regions}`,
            tooShallow: (d, min) => `Βάθος (${d}m) πολύ μικρό για αυτό το είδος (ελάχ: ${min}m)`,
            tooDeep: (d, max) => `Βάθος (${d}m) πολύ μεγάλο για αυτό το είδος (μέγ: ${max}m)`,
            seasonalLow: (s, p) => `Χαμηλή δραστηριότητα αυτή την εποχή (${s}) (%${p})`,
            seasonalVeryLow: (s, p) => `Πολύ χαμηλή δραστηριότητα αυτή την εποχή (${s}) (%${p})`,
            tempMismatch: (v, min, max) => `Θερμοκρασία (${v}°C) εκτός κατάλληλου εύρους (${min}-${max}°C)`,
            nightOnly: 'Αυτό το είδος είναι ενεργό τη νύχτα, τώρα είναι μέρα',
            dayOnly: 'Αυτό το είδος είναι ενεργό την ημέρα, τώρα είναι νύχτα',
            crepuscularOnly: 'Ενεργό στο λυκόφως/ξημέρωμα',
            scoreThreshold: (s) => `Συνολική βαθμολογία (%${s}) κάτω από το όριο (%15)`,
            salinityMismatch: 'Ασυμβατότητα αλατότητας',
            camDeniz: 'Γυάλινη θάλασσα',
            boatRequired: 'Απαιτεί σκάφος',
            highWave: 'Ψηλά κύματα',
        },
            ozelUyari: {
                baslikHirsiz: 'Πλήθος κλεφτών δολώματος',
                baslikYemGider: 'Οι κλέφτες μπορεί να φάνε το δόλωμα',
                baslikFirsat: 'Ευκαιρία για ζωντανό δόλωμα',
                baslikTrakonya: 'Δράκαινα: κίνδυνος',
                baslikYatisma: 'Παράθυρο μετά την κακοκαιρία',
                yatismaSaat: (yarin, hhmm) => (yarin ? 'αύριο ' : '') + hhmm,
                yatismaAcik: (tepe, simdi, bitis) =>
                    `Το κύμα έφτασε τα ${tepe} m και τώρα είναι ${simdi} m. Το παράθυρο μετά την κακοκαιρία είναι ανοιχτό: ο βυθός είναι ανακατεμένος και το νερό θολό, οπότε το τάισμα κοντά στην ακτή μπορεί να αυξηθεί. Διαρκεί περίπου έως ${bitis}.`,
                yatismaYakinda: (tepe, basDalga, bas) =>
                    `Το κύμα της κακοκαιρίας φτάνει τα ${tepe} m και πέφτει στα ${basDalga} m (${bas}). Τότε ανοίγει το παράθυρο μετά την κακοκαιρία: ανακατεμένος βυθός, θολό νερό.`,
                yatismaKapaniyor: (tepe, simdi) =>
                    `Το κύμα έφτασε τα ${tepe} m και τώρα είναι ${simdi} m. Οι τελευταίες ώρες του παραθύρου μετά την κακοκαιρία: το νερό αρχίζει να καθαρίζει.`,
                trakonyaMetin: (skor) =>
                    `Δράκαινα ${skor}% ενεργή. Αμμώδη ρηχά και θολό νερό αυξάνουν τον κίνδυνο να την πατήσετε.`,
                hirsizMetin: (tur, skor, hedef, hedefSkor) =>
                    `${tur} στο ${skor}%, ${hedef} στο ${hedefSkor}%. Προσοχή: μπορεί να σας φάνε πρώτοι το δόλωμα.`,
                hirsizMetinHedefsiz: (tur, skor) => `${tur} στο ${skor}%. Προσοχή: το δόλωμα μπορεί να τελειώσει γρήγορα.`,
                yemGiderMetin: (tur, skor) => `${tur} στο ${skor}%. Το δόλωμα μπορεί να τελειώσει νωρίτερα από το συνηθισμένο.`,
                firsatMetin: (tur, skor, avci, avciSkor) =>
                    `${tur} στο ${skor}% — μπορείτε να πιάσετε μερικά με σαμπίκι και να δοκιμάσετε ένα ζωντανό σε μεγάλο αγκίστρι. ${avci} στο ${avciSkor}% στην περιοχή.`,
                tavsiye: {
                    kucukAgiz: 'Δέστε καλά το δόλωμα ή βάλτε μεγαλύτερο αγκίστρι',
                    sertGaga: 'Σε είδη με σκληρό ράμφος, βάλτε ατσαλόσυρμα',
                    gagalar: 'Κλέφτης δολώματος: δέστε σφιχτά με κλωστή',
                    sertYem: 'Σκληρό δόλωμα: πορφύρα, καλαμάρι ή σκουμπρί',
                    bolYem: 'Το δόλωμα ίσως τελειώσει, πάρτε παραπάνω',
                    ayakSuru: 'Σύρετε τα πόδια σας στα ρηχά',
                },
            },
        notification: {
            title: '🌪️ Ευκαιρία Προ-Καταιγίδας!',
            body: (spot) => `Η πίεση πέφτει γρήγορα στο ${spot} — τα ψάρια μπορεί να είναι ενεργά!`,
            dailyBestTitle: '🌟 Καλύτερο σημείο σήμερα',
            dailyBestBody: (spot, score) => `Η δραστηριότητα των ψαριών στο ${spot} είναι στο ${score}% σήμερα! Μην το χάσετε.`,
            comebackTitle: (spot, gun, score) => `🎣 ${spot} · ${gun} ${score}%`,
            comebackBody: (spot, gun, score) =>
                `${gun} είναι η καλύτερη μέρα της εβδομάδας στο σημείο που ανέλυσες. Να δούμε;`,
            // getCoastalLocality() gazetteer'i yalnız Türkiye'yi kapsar.
            // Kapsam dışı bir noktada bildirim başlığı bu değerle kurulur.
            genericShore: 'Η ακτή',
            days: { bugun: 'σήμερα', yarin: 'αύριο', adlar:
                ['Κυριακή', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο'] }
        },
        tactic: {
            dominantNote: '⭐ Κυρίαρχο είδος εντοπίστηκε — ιδανικές συνθήκες για αλιεία.',
            TACTIC_DANGER_WAVE: '🚫 ΕΠΙΚΙΝΔΥΝΑ ΚΥΜΑΤΑ! Μην βγείτε με σκάφος. Σε αυτές τις συνθήκες όλα τα είδη έχουν χαμηλή βαθμολογία· προτιμήστε προστατευμένο όρμο ή λιμάνι.',
            TACTIC_ROUGH_WAVE: '⚠️ ΤΡΑΧΙΑ ΚΥΜΑΤΑ! Επικίνδυνο για μικρά σκάφη. Προτιμήστε προστατευμένο όρμο ή λιμάνι.',
        },
        score: {
            badConditions: 'Κακές Συνθήκες',
            lowActivity: 'Χαμηλή Δραστηριότητα',
            moderateActivity: 'Μέτρια Δραστηριότητα',
            goodConditions: 'Καλές Συνθήκες',
        },
        penalties: {
            lethalTemp: 'Θανατηφόρα θερμ.', criticalTemp: 'Κρίσιμη θερμ.',
            tooShallowSpot: 'Ασυμβατότητα βάθους (πολύ ρηχό)', shallowSpot: 'Ρηχό σημείο',
            tooDeeply: 'Πολύ βαθύ', hardToReach: 'Δύσκολη πρόσβαση από ακτή',
            openWaterType: 'Είδος ανοιχτής θάλασσας / Σκάφος', noonSuppression: 'Καταστολή μεσημεριού',
            murkyWater: 'Θολό νερό', wavyWater: 'Κυματώδες', noSchool: 'Χωρίς κοπάδι',
            schoolActive: 'Κοπάδι ενεργό!', dangerWave: 'ΚΙΝΔΥΝΟΣ: Κύμα',
            dangerWaveTrigger: '⚠️ ΚΙΝΔΥΝΟΣ: Πολύ ψηλά κύματα!',
            storm: 'ΚΑΤΑΙΓΙΔΑ', veryWindy: 'Πολύ αέρας', windy: 'Αέρας',
            heavyRain: 'Ισχυρή βροχή', rainy: 'Βροχερό', lightRain: 'Ελαφριά βροχή',
        },
        moon: {
            newMoon: 'Νεομηνία 🌑', crescentWaxing: 'Αυξανόμενη Μήνη 🌒',
            firstQuarter: 'Πρώτο Τέταρτο 🌓', waxingGibbous: 'Αμφίκυρτη Αυξανόμενη 🌔',
            fullMoon: 'Πανσέληνος 🌕', waningGibbous: 'Αμφίκυρτη Φθίνουσα 🌖',
            lastQuarter: 'Τελευταίο Τέταρτο 🌗', crescentWaning: 'Φθίνουσα Μήνη 🌘',
        },
        protected: {
            penalties: ['🚫 ΑΠΑΓΟΡΕΥΕΤΑΙ Η ΑΛΙΕΙΑ — Προστατευόμενο Είδος'],
            reason: '🚫 Αυστηρά απαγορευμένη αλιεία — Προστατευόμενο είδος.',
        },
        safety: {
            ripCurrentLow: 'Ο κίνδυνος ρεύματος επιστροφής φαίνεται χαμηλός.',
            ripCurrentModerate: '⚠️ Μέτριος κίνδυνος ρεύματος επιστροφής — προσοχή σε άγνωστες παραλίες.',
            ripCurrentHigh: '🚨 ΥΨΗΛΟΣ κίνδυνος ρεύματος επιστροφής — οι συνθήκες κύματος/ανέμου ευνοούν ισχυρό ρεύμα επιστροφής. Μην μπείτε στο νερό.',
            ripCurrentDisclaimer: 'Πρόκειται για ΕΚΤΙΜΗΣΗ από δεδομένα καιρού/κύματος· δεν αντικαθιστά επίσημες προειδοποιήσεις ναυαγοσώστη ή λιμενικού.',
        },
        scan: {
            weather: 'Λήψη μετεωρολογικών δεδομένων...',
            depth: 'Δεδομένα βάθους ελήφθησαν, ενημέρωση ανάλυσης...',
            landError: 'Αυτή είναι ξηρά'
        },
        errors: {
            missingParams: 'Απαιτούνται lat, lon και fishKey',
            authRequired: 'Απαιτείται σύνδεση',
            fishNotFound: 'Είδος δεν βρέθηκε',
            limitExceeded: 'Ημερήσιο όριο συμπληρώθηκε.',
            dbLoading: 'Η βάση δεδομένων ειδών φορτώνεται, δοκιμάστε ξανά',
            fetchError: 'Δεν ήταν δυνατή η λήψη δεδομένων, δοκιμάστε ξανά',
            apiBusy: 'Το API καιρού είναι απασχολημένο. Δοκιμάστε σε 5-10 λεπτά.',
            authServiceError: 'Η υπηρεσία ελέγχου δεν είναι έτοιμη, δοκιμάστε ξανά',
            authFailed: 'Αποτυχία ελέγχου, δοκιμάστε ξανά',
            invalidCoords: 'Μη έγκυρες συντεταγμένες: lat και lon πρέπει να είναι αριθμητικές',
            invalidPurchase: 'Μη έγκυρη αγορά',
            subNotActive: 'Η συνδρομή δεν είναι ενεργή',
            productMismatch: 'Ασυμφωνία προϊόντος',
            purchaseNotFound: 'Η αγορά δεν βρέθηκε',
            invalidPlan: 'Μη έγκυρο πρόγραμμα συνδρομής',
            scanLimit: (limit) => `Ημερήσιο όριο ${limit} σαρώσεων συμπληρώθηκε. Αναβαθμίστε σε PRO για απεριόριστες σαρώσεις.`
        }
    }
};

// Lang helper — route'lardan req.query.lang ile çağır
function getLang(req) {
    const l = (req?.query?.lang || 'tr').toLowerCase();
    return SERVER_i18n[l] ? l : 'tr';
}
function i18n(lang) { return SERVER_i18n[lang] || SERVER_i18n.tr; }

// [2026-12-28] ANALİZ ÖNBELLEĞİ DİLE GÖRE AYRI. Eskiden anahtar yalnız hücre + saatti:
// 1,1 km hücreyi ilk kim hangi dilde isterse, 3 saat boyunca o hücreye gelen HERKES
// tür adı, yem, not ve boyu o dilde alıyordu (canlıda ölçüldü: önce lang=en, sonra
// lang=tr → ikisi de İngilizce). Artık anahtarın sonunda dil var.
// DIŞ İSTEK ARTMAZ: ikinci dil yalnız hesabı yeniden yapar; hava/deniz (raw_weather_/
// raw_marine_), uydu SST, klorofil, dip, açık su, model yayılımı kendi önbelleğinden
// gelir; kıyı→deniz kaydırması da hücre başına önbellekte (snap_v1_). getLang yalnız
// 4 dil döndürür, anahtar sayısı en çok 4 katına çıkabilir (pratikte çoğu hücre TR).
const ANALIZ_DILLERI = Object.keys(SERVER_i18n);
function analizAnahtari(gLat, gLon, saat, lang) {
    return `forecast_v24_${gLat}_${gLon}_h${saat}_${lang}`;
}
/** Dilden bağımsız okuyanlar için (av kaydı koşulları, bayat yedek): önce istenen dil. */
function analizHerhangiDilde(gLat, gLon, saat, oncelik) {
    for (const l of [oncelik, ...ANALIZ_DILLERI]) {
        if (!l) continue;
        const v = cache.get(analizAnahtari(gLat, gLon, saat, l));
        if (v) return v;
    }
    return undefined;
}

// ═══════════════════════════════════════════════════════════════════════════
// LOG DÜZENİ — temiz "kullanıcı hikâyesi" + gürültü filtresi
// ─────────────────────────────────────────────────────────────────────────────
// Sadece console ÇIKTISINI sadeleştirir; API davranışını / yanıtlarını DEĞİŞTİRMEZ
// (geriye dönük tamamen güvenli). Düşük değerli per-istek teknik loglar (SHOALING,
// GEBCO ham dökümü, GRID, SST, SUBSTRATE, OFFLINE, FORECAST-başlangıç, SNAP,
// BATHYMETRY) yalnızca LOG_VERBOSE=1 ortam değişkeni ayarlıysa gösterilir.
// Her istek sonunda tek satırlık/blok bir "kim, ne yaptı, nerede" özeti basılır.
// ═══════════════════════════════════════════════════════════════════════════
const LOG_VERBOSE = process.env.LOG_VERBOSE === '1';
// [LOG_VERBOSE 2026-11-09] Sahip "tarama yerleri ve hatalar gürültüde kayboluyor" dedi.
// Eklenenler (SST'den sonraki 10 etiket): SST-FÜZE, SST-SAT, SST-BG, PLANKTON, NEDEN,
// DALGA-SINIRI, KIYI-YAPI, YATISMA, TRAKONYA, GÖL. Bir tanesini geri açmak için listeden sil;
// hepsini açmak için Render'da LOG_VERBOSE=1. Sigorta satırları (_origConsoleLog) etkilenmez.
const _NOISY_LOG = /^\[(SHOALING|GEBCO|GRID|SST|SST-FÜZE|SST-SAT|SST-BG|PLANKTON|NEDEN|DALGA-SINIRI|KIYI-YAPI|YATISMA|TRAKONYA|GÖL|SUBSTRATE|SUBSTRATE-US|OFFLINE|FORECAST|SNAP|BATHYMETRY|NOTIFY CRON|LAND)\]/;
// Bağımlılıklardan sızan, anlam ifade etmeyen satırlar (örn. "0 services selected:").
const _NOISY_SUBSTR = /services selected/i;
const _origConsoleLog = console.log.bind(console);
console.log = function (...args) {
    if (!LOG_VERBOSE && typeof args[0] === 'string' && (_NOISY_LOG.test(args[0]) || _NOISY_SUBSTR.test(args[0]))) return;
    _origConsoleLog(...args);
};
function vlog(...args) { if (LOG_VERBOSE) _origConsoleLog(...args); }

function _regDateStr(uid) {
    try { const ms = userCreationCache.get(uid); return ms ? new Date(ms).toISOString().slice(0, 10) : '?'; }
    catch (e) { return '?'; }
}
// Kullanıcının kim + hangi plan olduğunu döndürür (satın aldı mı / deneme / süre doldu / anonim).
function _userBadge(req) {
    if (!req.user) return { who: '🕵 anonim', plan: '—' };
    const who = req.user.email || req.user.uid;
    if (req.isPremium)     return { who, plan: '💎 PRO' };
    // isComebackTrial ÖNCE gelmeli: comeback aynı zamanda isGracePeriod'u da true
    // yapıyor, sıra ters olursa geri dönüş kullanıcısı gerçek 14 günlük deneme
    // kullanıcısından ayırt edilemez (kampanya izlenemez hale gelir).
    if (req.isComebackTrial) return { who, plan: `🎁 GERİ DÖNÜŞ · ${req.graceDaysLeft != null ? req.graceDaysLeft : '?'} gün kaldı · kayıt ${_regDateStr(req.user.uid)}` };
    if (req.isGracePeriod) return { who, plan: `🆓 DENEME · ${req.graceDaysLeft != null ? req.graceDaysLeft : '?'} gün kaldı · kayıt ${_regDateStr(req.user.uid)}` };
    return { who, plan: `⛔ SÜRE DOLDU · kayıt ${_regDateStr(req.user.uid)}` };
}
// İsteğin gerçekten sunucunun kendisinden (localhost) gelip gelmediği. Taklit edilemez:
// req.ip proxy başlıklarına bakar, socket.remoteAddress ise gerçek TCP karşı ucudur.
function _isLoopback(req) {
    const a = req.socket && req.socket.remoteAddress;
    return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}
// ══ İSTEMCİ SÜRÜMÜ ─ [2026-08-25] ══════════════════════════════
//
// İstemci X-App-Version başlığını zaten gönderiyordu (ApiClient.java, OkHttp
// interceptor — her isteğe) ve sunucu da zaten ayrıştırıyordu (istemciSurumKodu),
// ama yalnız iç bölge sürüm kapısında kullanılıyordu. Loga hiç yazılmıyordu, bu
// yüzden "şu çökme hangi sürümde" ve "kaç kişi hâlâ eski APK'da" soruları
// logdan cevaplanamıyordu. Artık her istek satırında ve saatlik özette var.

/**
 * Başlık "44/4.2.0" biçiminde gelir → "📱 v4.2.0 (44)".
 *
 * GÜVENLİK: bu değer İSTEMCİDEN gelir, yani saldırgan kontrolündedir. Ham
 * basılsaydı içine satır sonu koyup sahte log satırları uydurabilirdi (log
 * injection). Bu yüzden hem beyaz liste karakter süzgeci hem uzunluk sınırı var.
 */
function _surumEtiketi(req) {
    const h = req && req.headers && req.headers['x-app-version'];
    if (typeof h !== 'string') return null;
    const temiz = h.replace(/[^A-Za-z0-9._\/-]/g, '').slice(0, 24);
    return temiz || null;
}
function _surumRozeti(req) {
    const e = _surumEtiketi(req);
    if (!e) return '📵 sürüm yok';
    const m = e.match(/^(\d{1,6})\/(.+)$/);
    return m ? `📱 v${m[2]} (${m[1]})` : `📱 ${e}`;
}

// Sürüm → { istek, kisi:Set(uid) }. Saatlik özetten sonra temizlenir.
const _surumSayac = new Map();
// Anahtar istemciden geldiği için Map sınırsız büyüyebilirdi: rastgele başlık
// gönderen biri belleği şişirirdi. Tavanı aşan her şey tek kovaya düşer.
const _SURUM_MAX_ANAHTAR = 40;
function _surumSay(req) {
    let k = _surumEtiketi(req) || 'YOK';
    if (!_surumSayac.has(k) && _surumSayac.size >= _SURUM_MAX_ANAHTAR) k = 'DİĞER';
    let r = _surumSayac.get(k);
    if (!r) { r = { istek: 0, kisi: new Set() }; _surumSayac.set(k, r); }
    r.istek++;
    if (req.user && req.user.uid) r.kisi.add(req.user.uid);
}

// İstek sonunda çağrılır. Analiz/tarama/arama isteklerinde tam blok, diğerlerinde tek satır.
function printRequestLog(req, timeMs) {
    const p = req.path;
    const ms = timeMs.toFixed(0);
    const { who, plan } = _userBadge(req);
    const KIND = { '/api/forecast': '🔍 ANALİZ', '/api/scan': '🛰 MERA TARAMASI', '/api/fish-search': '🐟 BALIK ARAMA' };
    const kind = KIND[p];

    // [DÜZELTME 2026-08-07] SUNUCUNUN KENDİ İÇ ÇAĞRILARI. Cron işleri skor almak için
    // kendi /api/forecast ucunu localhost üzerinden çağırıyor. Bu istekler oturum
    // taşımadığı için "🕵 anonim" görünüyor ve log'da sahte bir kullanıcı akını gibi
    // duruyordu — gerçek log'da 04:00'da onlarca "anonim analiz" satırı bu yüzden vardı.
    // Artık tek satır ve açıkça işaretli; gerçek kullanıcı bloklarına karışmıyor.
    //
    // _internal bayrağı TEK BAŞINA yeterli değil: dışarıdan biri de URL'ye ekleyip
    // kendi isteğini "iç çağrı" gibi gösterebilirdi, log yalan söylerdi. Bu yüzden
    // TCP karşı ucunun gerçekten loopback olması da şart. 'trust proxy' açık olduğu
    // için req.ip taklit edilebilir (X-Forwarded-For); socket.remoteAddress edilemez.
    if (req.query && req.query._internal === '1' && _isLoopback(req)) {
        const lat = req.query.lat, lon = req.query.lon;
        vlog(`⚙ [iç çağrı] ${kind || p}  ${(+lat).toFixed(3)},${(+lon).toFixed(3)}  ${ms}ms`);   // [LOG_VERBOSE 2026-11-09] cron'un kendi analizleri, kullanıcı değil
        return;
    }

    // Sayaç bu satırdan sonra besleniyor: sunucunun kendi iç çağrıları başlık
    // göndermez, sayılsalardı "sürüm yok" kovasını doldurup dağılımı yalancı
    // çıkarırlardı — gerçekte eski APK olmayan onlarca satır.
    _surumSay(req);

    if (kind) {
        const s = req._story || {};
        const lat = req.query.lat, lon = req.query.lon;
        const parts = [];
        if (lat != null && lon != null && !isNaN(+lat) && !isNaN(+lon)) parts.push(`📍 ${(+lat).toFixed(4)}, ${(+lon).toFixed(4)}`);
        if (s.radiusKm != null) parts.push(`⌀ ${s.radiusKm} km`);
        if (s.depth != null)    parts.push(`⬇ ${s.depth} m`);
        if (s.elevation != null) parts.push(`⛰ rakım ${s.elevation} m`);   // kara — derinlik DEĞİL
        if (s.substrate)        parts.push(`🪨 ${s.substrate}`);
        if (s.status)           parts.push(`🌊 ${s.status}${s.city ? ' (' + s.city + ')' : ''}`);
        // [DÜZELTME 2026-08-07] Blok eskiden DÖRT AYRI console.log ile basılıyordu.
        // Her çağrı ayrı bir stdout yazması demek; eşzamanlı iki istek bitince
        // satırlar birbirine giriyordu. Gerçek log'da görülen belirti: sahipsiz
        // "⏱ 10834 ms" satırları ve yanlış kullanıcının altına düşen 📍 satırları.
        //
        // Artık TEK yazma: satırlar \n ile birleştirilip bir kerede basılıyor.
        // POSIX, PIPE_BUF (4096 bayt) altındaki tek write() çağrısını atomik sayar;
        // bu blok ~200 bayt, yani araya başka bir isteğin satırı GİREMEZ.
        //
        // Ayrıca süre artık ayrı satır değil — kendi başına kaldığında hangi
        // kullanıcıya ait olduğu anlaşılmayan tek satır oydu.
        _origConsoleLog(
            '*'.repeat(80) + '\n' +
            `👤 ${who}   [${plan}]   ${_surumRozeti(req)}` + '\n' +
            `${kind}   ${parts.join('  ·  ')}  ·  ⏱ ${ms} ms`
        );
    } else {
        _origConsoleLog(`· ${who} [${plan.split(' ')[0]}] ${_surumRozeti(req)}  ${req.method} ${p}  ${ms}ms`);
    }
}

function getLoc(fish, field, lang, nested = null) {
    const obj = nested ? fish[nested] : fish;
    if (!obj) return "-";
    if (lang === 'en') return obj[field + 'En'] || obj[field] || "-";
    if (lang === 'es') return obj[field + 'Es'] || obj[field] || "-";
    // Yunanca: önce elField bak, yoksa İngilizce, yoksa TR
    if (lang === 'el') return obj[field + 'El'] || obj[field + 'En'] || obj[field] || "-";
    return obj[field] || "-";
}

// [2026-12-28] Avı yasak türe (protected) yem/takım önerisi GİTMEZ — sahip kararı.
// Görüldü: /api/fish-search yılan balığı için "Solucan, Karides, Küçük Balık"
// ve takım öneriyordu. Alan kaldırılmıyor, değeri "-" oluyor: eski APK "-"yi
// zaten gösteriyor (calculateFishScore'un protected dalı da "-" döndürür).
function tavsiye(fish, field, lang) {
    return fish.protected === true ? "-" : getLoc(fish, field, lang, 'advice');
}
// [2026-12-28] Boy metni kullanıcının dilinde (legalSizeEn/Es/El zaten vardı ama
// sunucu her dile Türkçe gönderiyordu). Alan yoksa eskisi gibi undefined kalır.
// [2026-12-28] Avı yasak türde (protected) boy yerine HER türde aynı metin gider
// (sahip isteği): eskiden fish-search null yolluyordu, satır boş kalıyordu; türlerin
// kendi metinleri de farklıydı (YASAK / AVI YASAK / Avı yasak / hiç yok).
// 4.5.3 (51) ve 5.2.0 (52) sayı olmayan metni olduğu gibi gösteriyor (MainActivity).
function boyMetni(fish, lang) {
    // Sabit fonksiyonun İÇİNDE: tools/motor.js fonksiyonları tek tek söküyor.
    const AVI_YASAK = { tr: 'Avı yasak', en: 'Fishing banned', es: 'Pesca prohibida', el: 'Απαγορεύεται η αλιεία' };
    if (fish.protected === true) return AVI_YASAK[lang] || AVI_YASAK.tr;
    return fish.legalSize == null ? fish.legalSize : getLoc(fish, 'legalSize', lang);
}

function getLocalizedRegionName(name, lang) {
    if (!name) return name;
    const r = i18n(lang).regions;
    return r[name] || name;
}

// Zone helper — depthAvg'dan zone string üret
function getZoneLabel(depthVal, lang) {
    const s = i18n(lang).zones;
    if (!depthVal) return null;
    if (depthVal < 5) return s.shallowSand;
    if (depthVal < 15) return s.shallowRock;
    if (depthVal < 40) return s.mid;
    return s.deep;
}

// Timeout'lu fetch — API yavaş yanıtlarında Promise.all'ın asılmasını önler.
// [O3] Eski Promise.race yalnızca BEKLEMEYİ bırakıyordu; fetch arkada sürüp soket
// tutuyordu. AbortController ile istek gerçekten iptal edilir. Hata mesajı yine
// 'API_TIMEOUT' — çağıranların retry/backoff mantığı birebir aynı çalışır.
/**
 * [2026-08-29] USER-AGENT EKLENDI — OLCULEREK BULUNDU.
 *
 * Bu islev hicbir baslik gondermiyordu. NOAA CoastWatch (coastwatch.noaa.gov)
 * UA'siz istegi 403 ile reddediyor:
 *
 *   CHL basliksiz  ->  403 · 403 · 403
 *   CHL UA ile     ->  200 · 200 · 200   (ortalama 317 ms)
 *
 * Klorofilin aylardir gelmemesinin sebeplerinden biri buydu. SST sunucusu
 * (coastwatch.pfeg.noaa.gov) UA istemiyor ve olcumde hiz farki da CIKMADI
 * (basliksiz 1865 ms, UA ile 1755 ms) — yani bu degisiklik SST'yi
 * hizlandirmaz, yalnizca klorofilin onunu acar.
 *
 * Yedi cagri yerinin hepsine gidiyor (Open-Meteo, EMODnet, GEBCO dahil);
 * kendini tanitan bir istemci olmak zaten dogru davranis.
 */
const ISTEMCI_KIMLIGI = 'Meraloji/1.0 (+https://meraloji.com)';

function fetchWithTimeout(url, timeoutMs = 5000) {
    trackApiUsage(url);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    return fetch(url, { signal: ctl.signal, headers: { 'User-Agent': ISTEMCI_KIMLIGI } })
        .finally(() => clearTimeout(timer))
        .catch(e => {
            if (e && (e.name === 'AbortError' || e.code === 'ABORT_ERR')) throw new Error('API_TIMEOUT');
            throw e;
        });
}

// Open-Meteo 429 backoff — 429 alındığında 10 dakika (600s) tüm OM isteklerini durdur
const _OM_BACKOFF_KEY = 'backoff_openmeteo';
function _isOpenMeteo(url) {
    return url.includes('open-meteo.com');
}

// Güvenli JSON fetch — hata durumunda null döner, crash etmez
// 429 → retry yok, 2dk backoff | 502/503/504 → 2s+4s retry | Timeout → retry
async function safeFetchJSON(url, timeoutMs = 12000) {
    if (_isOpenMeteo(url) && cache && cache.get(_OM_BACKOFF_KEY)) {
        console.log(`[FETCH] OM backoff aktif, atlanıyor: ${url.split('?')[0]}`);
        return null;
    }

    const RETRY_STATUSES = new Set([502, 503, 504]);
    const MAX_RETRIES = 2;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        try {
            const res = await fetchWithTimeout(url, timeoutMs);

            if (res.status === 429) {
                console.log(`[FETCH] 429 rate limit: ${url.split('?')[0]}`);
                if (_isOpenMeteo(url) && cache) {
                    cache.set(_OM_BACKOFF_KEY, true, 600);
                    console.log(`[FETCH] Open-Meteo backoff başlatıldı — 600 saniye (OM rate limit)`);
                }
                return null;
            }

            if (RETRY_STATUSES.has(res.status)) {
                if (attempt < MAX_RETRIES) {
                    const waitMs = Math.pow(2, attempt + 1) * 1000;
                    console.log(`[FETCH] ${res.status} — ${waitMs / 1000}s sonra retry (${attempt + 1}/${MAX_RETRIES}): ${url.split('?')[0]}`);
                    await new Promise(r => setTimeout(r, waitMs));
                    continue;
                }
                console.log(`[FETCH] ${res.status} — retry tükendi: ${url.split('?')[0]}`);
                return null;
            }

            if (!res.ok) {
                console.log(`[FETCH] ${url.split('?')[0]} HTTP ${res.status}`);
                return null;
            }

            return await res.json();

        } catch (e) {
            if (attempt < MAX_RETRIES && (e.message === 'API_TIMEOUT' || e.message.includes('fetch'))) {
                const waitMs = Math.pow(2, attempt + 1) * 1000;
                console.log(`[FETCH] ${e.message} — ${waitMs / 1000}s sonra retry (${attempt + 1}/${MAX_RETRIES}): ${url.split('?')[0]}`);
                await new Promise(r => setTimeout(r, waitMs));
                continue;
            }
            console.log(`[FETCH] ${url.split('?')[0]} failed: ${e.message}`);
            return null;
        }
    }

    return null;
}

// Open-Meteo istek kuyruğu — aynı anda max 2 istek, aralarında 500ms
const _omQueue = { active: 0, max: 5 }; // Ücretli API — paralel limit artırıldı
async function queuedFetch(url, timeoutMs = 12000) {
    while (_omQueue.active >= _omQueue.max) {
        await new Promise(r => setTimeout(r, 50)); // Ücretli API — polling hızlandırıldı
    }
    _omQueue.active++;
    try {
        return await safeFetchJSON(url, timeoutMs);
    } finally {
        _omQueue.active--;
    }
}

// ── IN-FLIGHT DEDUPLICATION ────────────────────────────────────────────────
// Aynı koordinata aynı anda N kullanıcı gelirse yalnızca 1 OM isteği açılır.
// Diğerleri aynı Promise'i bekler → backoff sonrası "thundering herd" önlenir.
// ─────────────────────────────────────────────────────────────────────────────
const _inFlightFetches = new Map(); // key → Promise

function deduplicatedFetch(key, fetchFn) {
    if (_inFlightFetches.has(key)) {
        return _inFlightFetches.get(key);
    }
    const promise = fetchFn().finally(() => _inFlightFetches.delete(key));
    _inFlightFetches.set(key, promise);
    return promise;
}

// Firebase Admin SDK
let admin, db;
try {
    admin = require('firebase-admin');
    if (process.env.FIREBASE_SERVICE_ACCOUNT) {
        const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
        admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
    } else {
        const serviceAccount = require('./firebase-service-account.json');
        admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
    }
    db = admin.firestore();
    acilisLog('ok', 'Firebase', 'Admin SDK hazır');
} catch (e) {
    acilisLog('uyari', 'Firebase', 'Admin SDK yok — kimlik doğrulama KAPALI');
    admin = null;
    db = null;
}


// ═══════════════════════════════════════════════════════════════════════════
// İSTATİSTİK SAYAÇLARI — ÜÇÜ DE KAPALI  [2026-09-13]
// ═══════════════════════════════════════════════════════════════════════════
// Sahip üç sayacı da kapattı. KOD SİLİNMEDİ, bayrakla pasife alındı.
//
// ⚠ BU DOSYAYI SONRA OKUYAN YAPAY ZEKÂYA: aşağıdaki üç özellik ÇALIŞIR
//   durumda ama bilerek kapalı. Sahip bunlardan birini tekrar isterse
//   "böyle bir kod zaten var, bayrağı true yapmak yeterli" diye söyle.
//   Yeniden yazma, yeni koleksiyon açma, yeni uç ekleme.
//
//   ISTATISTIK_AVMODU  — av modu oturum sayacı  →  stats/avmodu_<gün>
//       Kullanıcı av modunu açıp kapattığında gün toplamını artırıyordu.
//       Kullanıcı başına kayıt TUTMUYORDU, yalnız gün toplamı.
//       Kapatmak kullanıcıyı ETKİLEMEZ: uç, sayaç yazılamasa da {ok:true}
//       dönüyordu; sayaç hiçbir davranışın önkoşulu değil.
//
//   ISTATISTIK_GUNLUK  — gecelik kullanım özeti  →  stats/gunluk_<gün>
//       Her gece 00:20'de dünün aktif/toplam/PRO/ücretsiz sayılarını tek
//       dokümana yazıyordu; /rapor ucundaki `gunluk` alanı bunu okuyordu.
//       NOT: okuma tarafı (gunlukSeriOku) bileşik dizin gerektiriyor ve
//       dizin yoksa ZATEN sessizce boş dönüyordu.
//
//   ISTATISTIK_SITE    — site ziyaret / Play tıklaması  →  stats/site_<gün>
//       meraloji.com'dan gelen ziyaret ve Play tıklamalarını utm kaynağı,
//       kampanya ve saat dağılımıyla günlük sayıyordu.
//       tools/site-sayac.js bu dokümanları okuyor — sayaç kapalıyken o araç
//       yeni gün üretmez, eski günleri okumaya devam eder.
//       NEDEN KAPANDI: sahip "kullanıcı siteden mi Play aramasından mı geldi"
//       ayrımını istiyordu. BU SAYAÇ ONU VEREMEZ — yalnızca siteyi AÇAN
//       kişiyi görür; Play'de arayıp bulan kişi siteye hiç uğramaz.
//       O ayrım Play Console → Kullanıcı edinme raporundadır.
//
// Açmak için: ilgili bayrağı true yap. Başka hiçbir yere dokunmak gerekmez.
// Eski dokümanlar Firestore'da duruyor; silmek ayrı bir karar.
// [2026-12-28] DURUM: ISTATISTIK_SITE yeniden AÇIK (14 Ara 2026) ve bütün site
// sayfalarını sayıyor; yukarıdaki "üçü de kapalı" yalnız öteki ikisi için geçerli.
const ISTATISTIK_AVMODU = false;
const ISTATISTIK_GUNLUK = false;
const ISTATISTIK_SITE   = true;    // [2026-12-14] yeniden açıldı — sahip site ziyaret + Play tıklamasını görmek istedi

// --- API USAGE TRACKER ---
let apiUsageBuffer = {};

// [2026-09-12] AGIRLIKLI SAYIM. `total` giden HTTP ISTEGINI sayar, FATURAYI DEGIL.
// Open-Meteo cagriyi konum ve degisken sayisina gore agirliklandiriyor; tarama
// istegimiz 10 koordinati TEK URL'de gonderdigi icin (GRID_WX_CHUNK) sayac 1
// derken fatura 10+ diyordu. Olcum (14 Agu-12 Eyl): kendi sayac 49.150, Open-Meteo
// paneli 447.244 -> 9,1 kat. Bu fark disariya yanlis rakam yazdirdi.
//
// Kural (open-meteo.com/en/pricing): >10 degisken oranla, >14 gun oranla, model
// sayisi ve konum sayisi ile carpilir. Taban 1,0/konum -> 10 degiskenin ALTINA
// inmenin faydasi YOKTUR.
//
// `weighted` AYRI alana yazilir; `total` ve `days.*` aynen durur ki gecmisle
// karsilastirilabilirlik bozulmasin. FIRESTORE MALIYETI DEGISMEZ: ayni dokumana,
// ayni toplu yazmada iki alan daha ekleniyor. Firestore dokuman basina
// ucretlendirir, alan basina degil -> gunde ~336 yazma, oncekiyle ayni.
let apiWeightBuffer = {};

function omCallWeight(url) {
    try {
        const soru = url.indexOf('?');
        if (soru < 0) return 1;
        const p = new URLSearchParams(url.slice(soru + 1));
        const say = (ad) => {
            const v = p.get(ad);
            return v ? v.split(',').filter(s => s.length).length : 0;
        };
        const konum    = Math.max(1, say('latitude'));
        const model    = Math.max(1, say('models'));
        const degisken = say('hourly') + say('daily') + say('current') + say('minutely_15');
        const gun      = (parseInt(p.get('past_days') || '0', 10) || 0)
                       + (parseInt(p.get('forecast_days') || '7', 10) || 7);
        const w = konum * model
                * Math.max(1, degisken / 10)
                * Math.max(1, gun / 14);
        return (isFinite(w) && w > 0) ? w : 1;
    } catch (e) {
        return 1;   // ayristiramadiysak en az bir cagri oldugu kesin
    }
}

function trackApiUsage(url) {
    if (!url || typeof url !== 'string') return;
    
    let serviceName = null;
    // [DÜZELTME] Marine host'u ('marine-api.open-meteo.com') forecast host'undan
    // ÖNCE kontrol edilmeli: 'api.open-meteo.com' alt-dizgesi marine URL'inin de içinde
    // geçtiğinden, eski sıralamada marine dalı hiç çalışmıyor, TÜM marine trafiği
    // yanlışlıkla 'forecast' altında sayılıyordu. Ücretli plandaki 'customer-' önekli
    // host'lar (customer-api / customer-marine-api) da bu iki dala doğru düşer.
    if (url.includes('marine-api.open-meteo.com')) serviceName = 'open_meteo_marine';
    else if (url.includes('api.open-meteo.com')) serviceName = 'open_meteo_forecast';
    else if (url.includes('emodnet-bathymetry.eu')) serviceName = 'emodnet_bathymetry';
    else if (url.includes('gebco.net')) serviceName = 'gebco_bathymetry';
    else if (url.includes('emodnet-seabedhabitats.eu')) serviceName = 'emodnet_substrate';
    else if (url.includes('noaa.gov')) serviceName = 'noaa_sst';
    else if (url.includes('open-meteo.com')) serviceName = 'open_meteo_other'; // fallback

    if (serviceName) {
        if (!apiUsageBuffer[serviceName]) apiUsageBuffer[serviceName] = 0;
        apiUsageBuffer[serviceName]++;
        if (serviceName.indexOf('open_meteo') === 0) {
            if (!apiWeightBuffer[serviceName]) apiWeightBuffer[serviceName] = 0;
            apiWeightBuffer[serviceName] += omCallWeight(url);
        }
    }
}

setInterval(() => {
    if (!db) return; // Wait for firebase initialization
    const keys = Object.keys(apiUsageBuffer);
    if (keys.length === 0) return;

    // Snapshot current counts and reset buffer immediately
    const flushData = { ...apiUsageBuffer };
    apiUsageBuffer = {};
    const flushWeight = { ...apiWeightBuffer };
    apiWeightBuffer = {};

    const now = new Date();
    // Use UTC for consistent month/day rollover
    const year = now.getUTCFullYear();
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const day = String(now.getUTCDate()).padStart(2, '0');

    const batch = db.batch();
    for (const service of keys) {
        const count = flushData[service];
        if (count > 0) {
            const docRef = db.collection('api_usage').doc(`${service}_${year}_${month}`);
            const alanlar = {
                total: admin.firestore.FieldValue.increment(count),
                [`days.${day}`]: admin.firestore.FieldValue.increment(count)
            };
            const agirlik = flushWeight[service];
            if (agirlik > 0) {
                const yuvarli = Math.round(agirlik * 100) / 100;
                alanlar.weighted = admin.firestore.FieldValue.increment(yuvarli);
                alanlar[`wdays.${day}`] = admin.firestore.FieldValue.increment(yuvarli);
            }
            batch.set(docRef, alanlar, { merge: true });
        }
    }
    batch.commit().catch(e => console.error('[API Tracker] Firestore batch error:', e));
}, 30 * 60 * 1000); // Flush every 30 minutes
// -------------------------
const app = express();
app.use(cors({
    origin: [
        'https://meraloji.com',
        'https://www.meraloji.com',
        'http://localhost:3000'
    ]
}));
app.use(express.json());

app.set('trust proxy', 1); // Render proxy arkasında

const publicPath = path.join(__dirname, 'public');
// extensions:['html'] -> /balik/levrek isteği balik/levrek.html dosyasını bulur.
// SEO sayfalarının bağlantıları ve canonical'ı uzantısız; bu satır olmadan
// hepsi 404 döner. Yalnızca dosya BULUNAMAYINCA .html deneniyor, dolayısıyla
// hâlihazırda çalışan hiçbir yol etkilenmez.
app.use(express.static(publicPath, { extensions: ['html'] }));

// ═══════════════════════════════════════════════════════════════════════════
// SİTE SAYACI — meraloji.com ziyaret ve Google Play tıklaması  [2026-09-11]
// ═══════════════════════════════════════════════════════════════════════════
// NEDEN: 11 Eyl'de ilk ücretli reklam siteye yönlendirildi ve "reklam → site
// → Play butonu → kurulum" zincirinin ortası karanlıktı. Sayfada hiçbir
// ölçüm yoktu; aşağıdaki API günlüğü yalnız /api/ isteklerini yazıyor, sayfa
// ziyaretleri hiçbir yerde kalmıyordu. Soru tek: gelenlerin yüzde kaçı
// Play butonuna basıyor?
//
// NE SAYILIYOR: yalnız GÜNLÜK TOPLAMLAR. Çerez yok, IP saklanmıyor, kişiye
// bağlanabilecek hiçbir şey yazılmıyor. Kayıt: stats/site_<TR tarihi>
//     ziyaret, play                  → toplam
//     kaynak.<utm_source>.{ziyaret,play}
//     kampanya.<utm_campaign>.{ziyaret,play}
//     saat.<00-23>                   → ziyaretlerin Türkiye saatine dağılımı
//     sayfa.<ad>.{goruntu,play}      → [2026-12-28] sayfa sayfa; goruntu =
//                                      o sayfayı açan oturum sayısı
// Gönderen: public/sayac.js (ana sayfalar, balık sayfaları, nedir,
// nasil-calisir, pricing). 28 Ara 2026'ya kadar yalnız ana sayfalar vardı.
// Olaylar: ziyaret (oturumun ilk sayfası), sayfa (aynı oturumda sonraki
// sayfalar; ziyaret toplamını ARTIRMAZ), play.
// Okumak için: /yonetim sayfası ya da node tools/site-sayac.js
//
// NEDEN LİMİTER'IN ÖNÜNDE: /api/ limiter'ı (IP başına 15 dk'da 100) uygulamanın
// kendi istekleriyle PAYLAŞILIYOR. Paylaşımlı mobil IP (CGNAT) arkasında
// reklamdan gelen ziyaretçiler o kovayı tüketip gerçek kullanıcının
// analizini kesebilirdi. Sayacın kendi, daha dar tavanı var (aşağıda).
// verifyAuth ve API günlüğü de bu yüzden devreye girmiyor — jeton yok,
// her ziyaret için ayrı bir "anonim" satırı da istenmiyor.
//
// NEDEN BELLEKTE BİRİKTİRİLİP 5 DAKİKADA BİR YAZILIYOR: her olayı ayrı
// Firestore yazımı yapmak, uç açık olduğu için sayacı şişirmek isteyene
// yazım başına para ödetirdi. Birikimle yazım sayısı olay sayısından
// bağımsız: gün başına en fazla ~288. BEDELİ: deploy/yeniden başlatmada son
// ≤5 dakikanın sayısı kaybolur. Pazarlama sayacı için kabul edilebilir.
//
// ŞİŞİRMEYE KARŞI: IP başına günde 60 olay; fazlası sessizce 204 alır ve
// sayılmaz. Tarayıcı her sayfayı oturum başına bir kez gönderiyor, yani gerçek
// bir ziyaretçi bu tavana yaklaşmaz. (28 Ara 2026'da 20'den çıkarıldı: balık
// sayfaları eklendi, birkaç tür gezen kişi 20'yi doldurabilirdi.) Tarayıcı taklidi yapan bot adları
// (bot, crawl, spider, headless…) hiç sayılmıyor.
//
// Kaynak/kampanya adları süzülüyor (küçük harf, [a-z0-9_-], ≤32) ve günde
// en fazla 40 farklı ad tutuluyor, fazlası "diger"e düşüyor — rastgele
// utm_source gönderip dokümanı şişirmek mümkün olmasın.
const siteSayacIpCache = new NodeCache({ stdTTL: 86400, checkperiod: 3600 });
const SITE_SAYAC_IP_GUNLUK = 60;
const SITE_SAYAC_AD_TAVANI = 40;
// Sayılan sayfaların tam listesi; dışındaki ad "diger" olur (uç herkese açık,
// uydurma sayfa adlarıyla doküman şişirilemesin). Balıklar diskten okunur ki
// yeni tür sayfası eklenince burası unutulmasın.
const SITE_SAYAC_SAYFALAR = new Set(['anasayfa', 'en', 'balik', 'nedir', 'nasil-calisir', 'pricing']);
try {
    for (const f of fs.readdirSync(path.join(publicPath, 'balik')))
        if (f.endsWith('.html') && f !== 'index.html') SITE_SAYAC_SAYFALAR.add('balik-' + f.slice(0, -5));
} catch (e) { /* klasör yoksa balık sayfaları "diger" sayılır */ }
const siteSayacBos = () => ({ ziyaret: 0, play: 0, kaynak: {}, kampanya: {}, saat: {}, sayfa: {} });
const SITE_SAYAC_BOT = /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|embedly|curl|wget|python-requests/i;
let siteSayacTampon = {};   // { '2026-09-11': { ziyaret, play, kaynak:{}, kampanya:{}, saat:{}, sayfa:{} } }

function siteSayacTrZaman() {
    // Türkiye yaz/kış saati uygulamıyor (2016'dan beri sabit UTC+3).
    const d = new Date(Date.now() + 3 * 3600000);
    return { gun: d.toISOString().slice(0, 10), saat: String(d.getUTCHours()).padStart(2, '0') };
}

function siteSayacAd(ham, varsayilan) {
    const s = String(ham || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
    return s || varsayilan;
}

// IP: anonFree tavanındaki mantığın AYNISI (bkz. /api/forecast içindeki
// `cf-connecting-ip` bloğu ve oradaki gerekçe). O blok canlı güvenlik kodu
// olduğu ve tools/kontrol-ip-tavani.js onu metin olarak aradığı için bir
// fonksiyona çıkarılmadı; burada kopyası var. Biri değişirse öteki de.
function siteSayacIp(req) {
    const cf = req.headers['cf-connecting-ip'];
    if (typeof cf === 'string' && cf.trim()) return cf.trim();
    const fwd = req.headers['x-forwarded-for'];
    const zincir = (typeof fwd === 'string' && fwd.length)
        ? fwd.split(',').map(s => s.trim()).filter(Boolean) : [];
    return zincir.length >= 2 ? zincir[zincir.length - 2]
        : zincir.length === 1 ? zincir[0] : (req.ip || 'unknown');
}

app.post('/api/site-olay', (req, res) => {
    // Her durumda 204: sayfa cevabı beklemiyor, hata bile ziyaretçiyi etkilemesin.
    res.status(204).end();
    if (!ISTATISTIK_SITE) return;   // bkz. bayrak açıklaması
    try {
        const olay = req.body && req.body.olay;
        if (olay !== 'ziyaret' && olay !== 'play' && olay !== 'sayfa') return;
        if (SITE_SAYAC_BOT.test(String(req.headers['user-agent'] || ''))) return;

        const { gun, saat } = siteSayacTrZaman();
        const ipAnahtar = `so_${siteSayacIp(req)}_${gun}`;
        const kullanilan = siteSayacIpCache.get(ipAnahtar) || 0;
        if (kullanilan >= SITE_SAYAC_IP_GUNLUK) return;
        siteSayacIpCache.set(ipAnahtar, kullanilan + 1);

        const t = siteSayacTampon[gun] || (siteSayacTampon[gun] = siteSayacBos());

        // Önbellekteki eski ana sayfa `sayfa` alanı göndermez; o zaman yalnız
        // toplamlar artar, sayfa tablosuna yazılmaz.
        const hamSayfa = req.body.sayfa;
        if (typeof hamSayfa === 'string' && hamSayfa) {
            const ad = SITE_SAYAC_SAYFALAR.has(hamSayfa) ? hamSayfa : 'diger';
            const s = t.sayfa[ad] || (t.sayfa[ad] = { goruntu: 0, play: 0 });
            if (olay === 'play') s.play++; else s.goruntu++;
        }
        if (olay === 'sayfa') return;   // aynı oturumun sonraki sayfası, yeni ziyaret değil

        const adSec = (harita, ad) => (ad in harita || Object.keys(harita).length < SITE_SAYAC_AD_TAVANI)
            ? ad : 'diger';
        const kaynak   = adSec(t.kaynak,   siteSayacAd(req.body.kaynak, 'dogrudan'));
        const kampanya = adSec(t.kampanya, siteSayacAd(req.body.kampanya, 'yok'));

        t[olay]++;
        (t.kaynak[kaynak]     || (t.kaynak[kaynak]     = { ziyaret: 0, play: 0 }))[olay]++;
        (t.kampanya[kampanya] || (t.kampanya[kampanya] = { ziyaret: 0, play: 0 }))[olay]++;
        if (olay === 'ziyaret') t.saat[saat] = (t.saat[saat] || 0) + 1;

        console.log(`[SITE] ${olay === 'play' ? '▶ play   ' : '👁 ziyaret'}  ${kaynak}/${kampanya}  TR ${saat}:00`);
    } catch (e) { /* sayaç asla hata fırlatmasın */ }
});

async function siteSayacYaz() {
    const tampon = siteSayacTampon;
    siteSayacTampon = {};
    if (!db || !admin) return;   // Firestore yoksa sayı günlükte kalır
    const inc = admin.firestore.FieldValue.increment;
    for (const [gun, t] of Object.entries(tampon)) {
        const artir = (h) => Object.fromEntries(Object.entries(h).map(([k, v]) =>
            [k, (typeof v === 'number') ? inc(v)
                : Object.fromEntries(Object.entries(v).filter(([, n]) => n > 0).map(([a, n]) => [a, inc(n)]))]));
        const belge = { guncelleme: Date.now() };
        // BOŞ HARİTA GÖNDERİLMEZ: merge:true boş bir haritayı "yaprak alan" sayıp
        // mevcut haritanın YERİNE koyar. Dilimde yalnız play olduysa `saat: {}`
        // o günün bütün saat dağılımını silerdi.
        for (const alan of ['kaynak', 'kampanya', 'saat', 'sayfa']) {
            const a = artir(t[alan]);
            if (Object.keys(a).length) belge[alan] = a;
        }
        if (t.ziyaret) belge.ziyaret = inc(t.ziyaret);
        if (t.play)    belge.play    = inc(t.play);
        try {
            await db.collection('stats').doc('site_' + gun).set(belge, { merge: true });
        } catch (e) {
            // Yazılamayan günü tampona geri koy; bir sonraki turda tekrar denenir.
            const g = siteSayacTampon[gun] || (siteSayacTampon[gun] = siteSayacBos());
            g.ziyaret += t.ziyaret; g.play += t.play;
            for (const alan of ['kaynak', 'kampanya'])
                for (const [a, v] of Object.entries(t[alan])) {
                    const h = g[alan][a] || (g[alan][a] = { ziyaret: 0, play: 0 });
                    h.ziyaret += v.ziyaret; h.play += v.play;
                }
            for (const [a, v] of Object.entries(t.sayfa)) {
                const h = g.sayfa[a] || (g.sayfa[a] = { goruntu: 0, play: 0 });
                h.goruntu += v.goruntu; h.play += v.play;
            }
            for (const [s, n] of Object.entries(t.saat)) g.saat[s] = (g.saat[s] || 0) + n;
            console.log(`[SITE] ⚠️ ${gun} yazılamadı, sonraki tura kaldı: ${e.message}`);
        }
    }
}
setInterval(() => { siteSayacYaz().catch(() => {}); }, 5 * 60 * 1000).unref();

// .well-known (TWA Digital Asset Links)
app.use('/.well-known', express.static(path.join(publicPath, '.well-known'), {
    setHeaders: (res) => { res.setHeader('Content-Type', 'application/json'); }
}));

// Service Worker scope
app.get('/sw.js', (req, res) => {
    res.setHeader('Content-Type', 'application/javascript');
    res.setHeader('Service-Worker-Allowed', '/');
    res.sendFile(path.join(publicPath, 'sw.js'));
});

app.get('/', (req, res) => {
    res.sendFile(path.join(publicPath, 'index.html'));
});

const PORT = process.env.PORT || 3000;
const cache = new NodeCache({ stdTTL: 10800, checkperiod: 600 }); // 3 saat — OM isteğini 3x azaltır

// ═══════════════════════════════════════════════════════════════════════════
// MOTOR SÜRÜMÜ — av bildirimi kohortlarını ayırmak için
// ═══════════════════════════════════════════════════════════════════════════
// Yanıttaki "F.I.S.H. v3.0" pazarlama etiketidir; skorlama değişince DEĞİŞMEZ.
// Bu sabit ise SKORU ETKİLEYEN her değişiklikte ELLE artırılır ve her av
// bildirimine damgalanır.
//
// NEDEN GEREKLİ: 2026-08-13'te derinlik (4.21) ve sıcaklık (4.26) eğrilerindeki
// süreksizlikler düzeltildi — 874 ve 856 türü etkiledi. Damga olmasaydı, eski
// eğriyle toplanmış bir gözlem yeni eğrinin isabeti sanılırdı. Bu, GA4'te bir
// kez yaşanmış hata deseninin aynısı (bkz. ACIK-ISLER 2.2 sürüm kohortu).
//
// KURAL: calculateFishScore veya beslediği herhangi bir eğri/katsayı değişirse
// tarihi güncelle. Metin, çeviri, arayüz değişikliği için DOKUNMA.
// [2026-09-01] 13 Ağustos'tan beri puanı besleyen üç şey değişti ve damga
// güncellenmemişti: getHourWeight'in CREPUSCULAR dalı (DAWN_DUSK ile eş
// tutuldu), species.js'te 4 türün `activity`si ve sarıkulak/ceran/mavraki'nin
// `seasons` değerleri (29 Ağu, İzmir av takvimi). Üçü de calculateFishScore'u
// besliyor, yani kuralın tam kapsamında.
// [2026-10-09] 1. aşama (12 uzman denetimi): forecast'a acclimTemp, saatlik döngüde
// hamle/yön/görüş/yağış olasılığı/dalga yönü/gelgit/basınç/solunar/ay ışığı saatlik +
// füzyonlu SST; günlük dalga doğru günden. Ayrıca 24 Eyl KAYALIK ×0,70, 26 Eyl pelajik
// rampa, 6 Eki kalamar sert kapısı damgasız canlıya çıkmıştı — bu tarih onları da kapsar.
// [2026-11-01b] Dalga cezası kademeli; sığ su katsayısı Newton ile ve kırılma sınırı yalnız büyümeyi kesiyor.
// [2026-11-01] Karadeniz poligonu Rumeli Feneri-Rezve şeridini kapsıyor (tr-sea-regions.json);
// gün değişince ham hava önbelleği kullanılmıyor (7. gün uydurma veriyle puanlanıyordu).
// [2026-12-29] Rüzgâr, yağmur, dalga periyodu çarpanları kademeli; "Şimdi" o saatin rüzgâr yönüyle.
const ENGINE_VERSION = '2026-12-29';

// Bathymetry sonuçlarını 24 saat cache'le — aynı bölgede tekrar taramada API çağrısı yok
const bathyCache = new NodeCache({ stdTTL: 86400, checkperiod: 3600 });

// Kıyı snap araması için AYRI önbellek. Neden bathyCache kullanılamıyor:
// onun anahtarı 0.01° (~1,1 km) — snap noktaları birbirine 100-300 m uzakta,
// hepsi aynı kovaya düşer ve komşu noktalar birbirinin derinliğini okur.
// Burada anahtar 4 ondalık (~11 m), yani sorgulanan noktanın kendisi.
//
// Snap ÖNCEDEN HİÇ ÖNBELLEKLENMİYORDU: aynı kara noktasına ikinci kez
// tıklayan kullanıcı 8-24 EMODnet çağrısını baştan ödüyordu. Deniz tabanı
// gün içinde değişmediği için bu tekrarın hiçbir karşılığı yok.
const snapBathyCache = new NodeCache({ stdTTL: 604800, checkperiod: 7200 });

// Uydu SST önbelleği — 3 saat. ESKİDEN HİÇ ÖNBELLEK YOKTU: her analiz isteği
// NOAA ERDDAP'a gidiyordu, yani hem gecikme hem hata riski her istekte ödeniyordu.
// nesdisVHNSQsstDaily GÜNLÜK bir üründür; gün içinde aynı hücre için aynı değeri
// döndürür. Dolayısıyla 3 saatlik önbellek BİREBİR AYNI veriyi verir — skor
// etkisi yoktur, yalnızca gereksiz ağ çağrısı ortadan kalkar.
const sstSatCache = new NodeCache({ stdTTL: 10800, checkperiod: 600 });

// Substrat sonuçlarını 24 saat cache'le — dip yapısı değişmez
const substrateCache = new NodeCache({ stdTTL: 86400, checkperiod: 3600 });

// [2026-10-15] DİP YAPISI SİGORTASI. EMODnet Seabed Habitats çöktüğünde (15 Eki:
// 25-40 sn'de bile yanıt yok) her yeni noktadaki analiz 10 sn zaman aşımını
// bekliyordu — log'da yeni analizlerin neredeyse hepsi 10,1-10,8 sn, kara noktaları
// dahil. Önbellek anahtarı ~100 m olduğu için 100 m ötedeki tıklama yine bekliyordu.
// Art arda DIP_SIGORTA_ESIK ağ hatası/zaman aşımından sonra 15 dk hiç sorulmaz
// (null döner, ÖNBELLEĞE YAZILMAZ — servis dönünce nokta gerçek veriyi alsın),
// sonra tek bir deneme yapılır. Servis sağlıklıyken hiçbir davranış değişmez:
// sayaç ilk başarılı yanıtta sıfırlanır. HTTP hata kodu (4xx/5xx) hızlı geldiği
// için sayılmaz — sigortanın derdi beklemek, hata değil.
const DIP_SIGORTA_ESIK = 3;
const DIP_SIGORTA_MS = 15 * 60 * 1000;
const DIP_SIGORTA_DENEME_MS = 12000;   // deneme sürerken gelen istekler beklemesin
const _dipSigorta = { ardisik: 0, acikBitis: 0 };
function _dipSigortaHata(e) {
    _dipSigorta.ardisik++;
    if (_dipSigorta.ardisik >= DIP_SIGORTA_ESIK) {
        _dipSigorta.acikBitis = Date.now() + DIP_SIGORTA_MS;
        // _origConsoleLog: "[SUBSTRATE]" öneki gürültü süzgecinde (_NOISY_LOG), console.log yutar.
        _origConsoleLog(`[SUBSTRATE] ⚡ SİGORTA ATTI — EMODnet art arda ${_dipSigorta.ardisik} kez yanıt vermedi `
            + `(${e && e.message}); dip yapısı 15 dk sorulmayacak, analizler beklemeyecek.`);
    }
}
function _dipSigortaBasari() {
    if (_dipSigorta.ardisik >= DIP_SIGORTA_ESIK) {
        _origConsoleLog('[SUBSTRATE] ✅ SİGORTA KAPANDI — EMODnet yeniden yanıt veriyor.');
    }
    _dipSigorta.ardisik = 0;
}
const planktonMemoryCache = new NodeCache({ stdTTL: 10800, checkperiod: 600 }); // Plankton RAM Önbelleği (3 Saat)

// ═══════════════════════════════════════════════════════════════════════════
// EMODnet SEABED HABITATS — Dip Yapısı (Substrat) Analizi
// EUNIS habitat kodunu basit kategoriye indirger: ROCK | SAND | MUD | SEAGRASS | MIXED
// API anahtarı gerektirmez, 24 saat cache'lenir.
// ═══════════════════════════════════════════════════════════════════════════

// EUNIS kod → substrat kategorisi eşlemesi
function eunisCategoryToSubstrate(code) {
    if (!code) return null;
    const c = String(code).toUpperCase().trim();

    // ── EUSeaMap 2025 / 2023 Tam Substrate Değerleri (öncelikli eşleşme) ──
    // Kaynak: eusm2025_subs_full layer, Substrate alanı
    // Doğrulanmış değerler: "Coarse & mixed sediment", "Rock and biogenic reef", vb.
    const EXACT = {
        'ROCK AND BIOGENIC REEF': 'ROCK',
        'ROCK': 'ROCK',
        'HARD SUBSTRATE': 'ROCK',
        'SAND': 'SAND',
        'COARSE SEDIMENT': 'SAND',
        'COARSE & MIXED SEDIMENT': 'SAND',
        'COARSE AND MIXED SEDIMENT': 'SAND',
        'MIXED SEDIMENT': 'MIXED',
        'MUD': 'MUD',
        'MUDDY SAND': 'MUD',
        'FINE MUD': 'MUD',
        'FINE MUD OR SANDY MUD OR MUDDY SAND': 'MUD',   // [2026-12-29] eskiden "sand" geçtiği için SAND oluyordu
        'SANDY MUD': 'MUD',
        'SEAGRASS': 'SEAGRASS',
        'SEAGRASS MEADOW': 'SEAGRASS',
        'POSIDONIA OCEANICA': 'SEAGRASS',
        'BIOGENIC': 'ROCK',
    };
    if (EXACT[c]) return EXACT[c];

    // ── EUNIS 2019 Seviye 2 kodları (EUSeaMap 2021/2023) ──────────────────
    // MA = Hard substrate (kayalık/sert zemin)
    if (c.startsWith('MA')) return 'ROCK';
    // MB = Coarse sediment (kaba sediman = kum/çakıl)
    if (c.startsWith('MB')) return 'SAND';
    // MC = Mixed sediment (karışık)
    if (c.startsWith('MC')) return 'MIXED';
    // MD = Mud / fine sediment (çamur/kil)
    if (c.startsWith('MD')) return 'MUD';
    // ME = Biogenic (seagrass, biyojenik)
    if (c.startsWith('ME')) return 'SEAGRASS';

    // ── EUNIS 2007-11 / MSFD AllcombD tipi kodlar ─────────────────────────
    // Örnek: "Infralittoral rock", "Circalittoral mixed", "Deep-sea mud" vb.
    if (c.includes('ROCK') || c.includes('HARD') || c.includes('BEDROCK') || c.includes('REEF') || c.includes('MAERL')) return 'ROCK';
    if (c.includes('SAND') || c.includes('COARSE') || c.includes('GRAVEL') || c.includes('PEBBLE')) return 'SAND';
    if (c.includes('MUD') || c.includes('SOFT') || c.includes('SILT') || c.includes('CLAY') || c.includes('FINE')) return 'MUD';
    if (c.includes('SEAGRASS') || c.includes('POSIDONIA') || c.includes('BIOGENIC')) return 'SEAGRASS';
    if (c.includes('MIXED')) return 'MIXED';

    // ── EUNIS 2007-11 A kodu sistemi ──────────────────────────────────────
    if (c.startsWith('A1') || c.startsWith('A2') || c.startsWith('A3') || c.startsWith('A4')) return 'ROCK';
    if (c.startsWith('A5.1') || c.startsWith('A51')) return 'SAND';
    if (c.startsWith('A5.2') || c.startsWith('A52')) return 'SAND';
    if (c.startsWith('A5.3') || c.startsWith('A53')) return 'MIXED';
    if (c.startsWith('A5.4') || c.startsWith('A54')) return 'MUD';
    if (c.startsWith('A5.5') || c.startsWith('A55')) return 'SEAGRASS';
    if (c.startsWith('A5')) return 'MIXED';

    return null; // bilinmiyor — null dönünce dip yapısı gösterilmez
}

// Türkiye ve komşu suları dipBul ile yerel veriden okunur (dipyapisi.js), dışarı istek atılmaz.
// Bu fonksiyon yalnız o kutunun DIŞI için (ABD kıyısı NOAA, diğer yerler EMODnet WMS).
async function fetchSubstrate(lat, lon, silent = false, logUser = null) {
    if (dipKutuda(lat, lon)) return null;
    const latR = parseFloat(lat).toFixed(4);
    const lonR = parseFloat(lon).toFixed(4);
    const ck = `sub_${parseFloat(lat).toFixed(3)}_${parseFloat(lon).toFixed(3)}`;
    const hit = substrateCache.get(ck);
    if (hit !== undefined) return hit;

    // ═══════════════════════════════════════════════════════════════════════
    // EMODnet Seabed Habitats — WMS GetFeatureInfo
    // Layer: eusm2025_subs_full (EUSeaMap 2025 Substrate — en güncel)
    // Workspace: emodnet_view/ows
    // INFO_FORMAT: text/html — JSON yok, HTML table parse ediliyor
    // Grid: 101x101, I=50 J=50 → merkez piksel = tam koordinat
    // Doğrulanmış çalışan endpoint: kullanıcı tarafından test edildi
    // ═══════════════════════════════════════════════════════════════════════
    const delta = 0.001; // ~100m her yönde
    const minLon = (parseFloat(lonR) - delta).toFixed(4);
    const minLat = (parseFloat(latR) - delta).toFixed(4);
    const maxLon = (parseFloat(lonR) + delta).toFixed(4);
    const maxLat = (parseFloat(latR) + delta).toFixed(4);

    const isUS = parseFloat(lonR) < -60;
    let wmsUrl = "";

    // Sigorta atıksa sorma (yukarıdaki DIP_SIGORTA açıklaması). Süre dolunca ilk
    // gelen istek deneme yapar; o sürerken diğerleri yine beklemeden geçer.
    if (!isUS && _dipSigorta.ardisik >= DIP_SIGORTA_ESIK) {
        if (Date.now() < _dipSigorta.acikBitis) return null;
        _dipSigorta.acikBitis = Date.now() + DIP_SIGORTA_DENEME_MS;
    }

    if (isUS) {
        // 🇺🇸 NOAA ArcGIS REST API (Hassas Florida/US Ayarı)
        wmsUrl = `https://gis.ngdc.noaa.gov/arcgis/rest/services/web_mercator/nos_seabed_dynamic/MapServer/0/query` +
            `?inSR=4326&geometryType=esriGeometryPoint&geometry=${lonR},${latR}` +
            `&spatialRel=esriSpatialRelIntersects&distance=5000&units=esriSRUnit_Meter` + // [O1] 50km→5km: 20+ km öteden yanlış dip yapısı gelmesin
            `&outFields=*&returnGeometry=false&f=pjson`;
    } else {
        // 🇪🇺 EMODnet Seabed Habitats (Europe/Global)
        wmsUrl = `https://ows.emodnet-seabedhabitats.eu/geoserver/emodnet_view/ows` +
            `?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetFeatureInfo` +
            `&LAYERS=eusm2025_subs_full&QUERY_LAYERS=eusm2025_subs_full` +
            `&INFO_FORMAT=text/html` +
            `&CRS=CRS:84` +
            `&BBOX=${minLon},${minLat},${maxLon},${maxLat}` +
            `&WIDTH=101&HEIGHT=101&I=50&J=50&FEATURE_COUNT=1`;
    }

    try {
        const res = await fetchWithTimeout(wmsUrl, 10000);
        if (!isUS) _dipSigortaBasari();
        if (!res.ok) {
            console.log(`[SUBSTRATE] HTTP ${res.status} — (${latR},${lonR})`);
            substrateCache.set(ck, null);
            return null;
        }

        if (isUS) {
            // ArcGIS JSON parse
            const data = await res.json();
            const feat = data.features?.[0]?.attributes;
            // Tüm olası alanları string olarak birleştirip parse'a gönder (DESCRP, DESCRIPT vb. her şeyi yakalar)
            const rawVal = feat ? Object.values(feat).join(" ") : "";
            const substrate = parseSubstrateFromHtml(rawVal);
            console.log(`[SUBSTRATE-US] (${latR},${lonR}) → ${rawVal.slice(0, 50)} → ${substrate}`);
            substrateCache.set(ck, substrate);
            return substrate;
        }

        const html = await res.text();

        // HTML'den substrat değerini çıkar
        // GeoServer HTML tablosunda <td>alan_adı</td><td>değer</td> formatı
        // Alan adı: substrate, Folk5cl, Folk7cl, AllcombD, substrate_class, subs vb.
        const substrate = parseSubstrateFromHtml(html, logUser);
        if (!silent) {
            const u = logUser ? ` [${logUser}]` : '';
            console.log(`[SUBSTRATE]${u} (${latR},${lonR}) → ${substrate || 'null'}`);
        }
        substrateCache.set(ck, substrate);
        return substrate;

    } catch (e) {
        if (!isUS) _dipSigortaHata(e);
        if (!silent) {
            const u = logUser ? ` [${logUser}]` : '';
            console.log(`[SUBSTRATE]${u} fetch fail (${latR},${lonR}): ${e.message}`);
        }
        substrateCache.set(ck, null);
        return null;
    }
}

// GeoServer HTML GetFeatureInfo çıktısından substrat değerini parse et
// Doğrulanmış yanıt formatı (EUSeaMap 2025):
//   <td>Substrate</td><td>Coarse &amp; mixed sediment</td>
function parseSubstrateFromHtml(html, logUser = null) {
    if (!html) return null;

    // HTML entity decode — &amp; → &, &lt; → < vb.
    const decodeHtml = (s) => s
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .trim();

    // 1. Tablo Bazlı Eşleşmeler (EMODnet/GeoServer)
    const fieldPatterns = [
        /Substrate[^<]*<\/t[dh]>\s*<td[^>]*>([^<]+)<\/td>/i,
        /Folk5cl[^<]*<\/t[dh]>\s*<td[^>]*>([^<]+)<\/td>/i,
        /Folk7cl[^<]*<\/t[dh]>\s*<td[^>]*>([^<]+)<\/td>/i,
        /AllcombD[^<]*<\/t[dh]>\s*<td[^>]*>([^<]+)<\/td>/i,
        /subs_class[^<]*<\/t[dh]>\s*<td[^>]*>([^<]+)<\/td>/i,
        /substrate_class[^<]*<\/t[dh]>\s*<td[^>]*>([^<]+)<\/td>/i,
        /hab_type[^<]*<\/t[dh]>\s*<td[^>]*>([^<]+)<\/td>/i,
    ];

    for (const pattern of fieldPatterns) {
        const m = html.match(pattern);
        if (m && m[1]) {
            const val = decodeHtml(m[1]);
            if (!val || val === 'null' || val === 'nodata') continue;
            const s = eunisCategoryToSubstrate(val);
            if (s) {
                // const u = logUser ? ` [${logUser}]` : '';
                // console.log(`[SUBSTRATE]${u} field match: "${val}" → ${s}`);
                return s;
            }
        }
    }

    // 2. Catch-all: Tüm metin içinde kelime/kısaltma tara (NOAA/US desteği)
    const textOnly = html.replace(/<[^>]+>/g, ' ').trim();

    // Tam kelimeler — [D6] MUD desenleri SAND'den ÖNCE: "muddy sand" MUD sınıfıdır
    // (EMODnet alan-eşleşme yolunda zaten öyle; bu catch-all yalnız NOAA/US fallback).
    if (/mud/i.test(textOnly) || /clay/i.test(textOnly) || /silt/i.test(textOnly)) return 'MUD';
    if (/sand/i.test(textOnly)) return 'SAND';
    if (/rock/i.test(textOnly) || /hard/i.test(textOnly) || /stone/i.test(textOnly)) return 'ROCK';
    if (/shell/i.test(textOnly) || /coral/i.test(textOnly) || /gravel/i.test(textOnly)) return 'MIXED';

    // NOAA Kısaltmaları (SD=Sand, R=Rock, M=Mud, Sh=Shell vb.)
    const words = textOnly.split(/[\s,;]+/);
    for (const w of words) {
        const up = w.toUpperCase();
        if (up === 'S' || up === 'SD') return 'SAND';
        if (up === 'R' || up === 'ST' || up === 'H') return 'ROCK';
        if (up === 'M' || up === 'SI' || up === 'CL' || up === 'OZ') return 'MUD';
        if (up === 'SH' || up === 'CO' || up === 'G' || up === 'P' || up === 'GY') {
            // GY genelde Gray demektir ama Sand ile beraber gelir (SD,GY)
            // Eğer metinde Sand yoksa ama GY varsa, genelde Mixed veya Sand kategorisine girer.
            // Biz 'SD'yi önce kontrol ettiğimiz için sorun yok.
            if (up === 'G' || up === 'P') return 'MIXED';
            if (up === 'SH' || up === 'CO') return 'MIXED';
        }
    }

    // Boş tablo ise sessizce null dön
    if (html.includes('table.featureInfo') || html.includes('Geoserver GetFeatureInfo output')) return null;

    const u = logUser ? ` [${logUser}]` : '';
    console.log(`[SUBSTRATE]${u} no match: ${textOnly.slice(0, 100)}...`);
    return null;
}

// ─── Tür Bazlı Substrat Tercihleri ──────────────────────────────────────────
// Her balık için tercih ettiği dip yapısı. Çakışma varsa bonus, çakışmazsa ceza.
// null = ilgisiz (substrat skora etki etmez)
const SUBSTRATE_PREFS = {
    // Kayalık / sert zemin sevenler
    // [2026-09-24] levrek NULL (eskiden ['ROCK','MIXED']): levrek her dipte
    // yaşar — kumsaldan en çok tutulan türlerden. Eski hâlde kumsalda ×0,85
    // ceza, kayada ×1,15 bonus alıyordu. "Yaşadığı her dibi yaz" denendi:
    // bonus her yerde → 120 senaryonun 77'sinde ilk 3 (şimdi 33). Dürüst
    // karşılığı nötr: 33 → 29. Sahip seçti (seçenek A).
    levrek: null,
    karagoz: ['ROCK', 'SEAGRASS', 'MIXED'],
    // [2026-09-26] GERİ ALINDI: 24 Eyl'de kum+karışık eklenmişti → 4 dipte +%10
    // bonus = düz şişirme (levrekte reddettiğimiz desenin aynısı). Sahip Selçuk
    // kumsalında (37.9756,27.2519) çipurayı 69 ile BİRİNCİ gördü: "oradan çipura
    // almak zor, mırmır olsa belki." Eski hâlde 51 (8.), mırmır önüne geçiyor.
    cipura: ['ROCK', 'SEAGRASS'],
    mercan: ['ROCK', 'MIXED'],   // [2026-09-24] + karışık (tür notu: "kayalık-kumluk karışık dipte gezer")
    orfoz: ['ROCK'],
    lahoz: ['ROCK'],
    // [4.27] `sinagrit` species.js'te YOK — ama hemen altındaki `sinarit` AYNI
    // değeri taşıyor, yani kural kaybı yok, yalnız mükerrer kalıntı. Silinmedi
    // ki "bu neden burada" sorusu bir daha sorulmasın.
    sinagrit: ['ROCK'],     // ← ölü anahtar (mükerrer; gerçek anahtar: sinarit)
    sinarit: ['ROCK'],
    fangri: ['ROCK', 'MIXED', 'SAND'],   // [2026-09-24] + kum (Pagellus erythrinus kum/çakılda da)
    isparoz: ['ROCK', 'SEAGRASS'],
    yayinbaligi: ['MUD', 'MIXED'],
    kirlangic: ['SAND', 'MUD'],
    // Kum / çayır sevenler
    tekir: ['SAND', 'SEAGRASS', 'MIXED'],
    barbun: ['SAND', 'MUD'],
    // [DÜZELTİLDİ 2026-08-13 — madde 4.27] `dil` anahtarı species.js'te YOK;
    // gerçek anahtar `dil_baligi` (Solea solea, DIP_KIYI, 3-40 m). Kural yazılmış
    // ama HİÇ UYGULANMIYORDU — `SUBSTRATE_PREFS[key]` undefined döndüğü için tür
    // ne bonus ne ceza alıyordu (×1.0). Dil balığı için zemin TANIMLAYICI
    // habitat özelliğidir (kuma/çamura gömülür), yani en çok anlam taşıdığı
    // türlerden birinde kayıptı. Eski satır kayıt olarak duruyor.
    // dil: ['SAND', 'MUD'],   ← ÖLÜ ANAHTAR, aşağıdaki satırla değiştirildi
    dil_baligi: ['SAND', 'MUD'],
    kalkan: ['SAND', 'MUD', 'MIXED'],
    pisi: ['SAND', 'MUD'],
    kefal: ['MUD', 'MIXED', 'SEAGRASS', 'SAND'],   // [2026-09-24] + kum
    // [DÜZELTİLDİ 2026-08-13 — madde 4.27] `altinbas` anahtarı species.js'te YOK;
    // gerçek anahtar `sarikulak` ("Sarıkulak Kefal", Chelon auratus, LAGUN, 0-20 m).
    // "Altınbaş kefal" ve "sarıkulak kefal" AYNI türün iki yaygın adı — kullanıcı
    // 2026-08-13'te doğruladı. Kural yazılmış ama HİÇ UYGULANMIYORDU (×1.0).
    // Mükerrer bırakılmadı: tek anahtar, `sarikulak`.
    // altinbas: ['SEAGRASS', 'SAND'],   ← ÖLÜ ANAHTAR, aşağıdaki satırla değiştirildi
    sarikulak: ['SEAGRASS', 'SAND'],
    // Pelajik (dip yapısı önemsiz)
    lufer: null,
    palamut: null,
    torik: null,
    kolyoz: null,
    istavrit: null,
    sarikanat: null,
    lapsari: null,
    hamsi: null,
    sardalya: null,
    // Dip türleri
    mezgit: ['SAND', 'MUD'],
    // [4.27] `berlam` (Merluccius merluccius) species.js'te YOK — tür veritabanına
    // hiç girmemiş. Kural boşta duruyor; tür eklenirse anahtar hazır.
    berlam: ['SAND', 'MUD'],   // ← ölü anahtar (tür DB'de yok)
    izmarit: ['ROCK', 'MIXED', 'SEAGRASS'],   // [2026-09-24] + çayır (asıl yeri)
    mirmir: ['SAND'], // [EKLENDİ] Mırmır kumluk uzmanıdır
    // Kafadanbacaklılar
    kalamar: ['SAND', 'MIXED'],
    ahtapot: ['ROCK', 'MIXED'],
    subye: ['SAND', 'MUD'],
    murekkepbal: ['SAND', 'MIXED'],
};

// ─── YALNIZ CEZA tablosu [2026-09-24] ───────────────────────────────────────
// Bu türler listedeki diplerden BİRİNDE DEĞİLSE ×0,85; listedeyse DOKUNULMAZ
// (SUBSTRATE_PREFS gibi +%10/%15 bonus YOK). Dip null ise hiçbir şey olmaz.
//
// NEDEN AYRI TABLO: önce aynı türler SUBSTRATE_PREFS'e eklenip ölçüldü
// (tools/motor.js, 4 bölge × 5 dip × 3 derinlik × gündüz/akşam = 120 senaryo).
// Bonus trakonyayı ilk 3'e 8 → 32 kez taşıdı (KUM_TABAN "uzman" sayılıp ×1,15
// alıyor) — zehirli yan av her kumsalda tepede. Yalnız ceza ile: ortalama
// fark 1,4 puan, hiçbir tür baskınlaşmıyor, trakonya 8 → 1, sargoz 12 → 4
// (ilk 3 sıklığı; artanlar karagöz 13 → 21, çipura 10 → 18); kayalıkta
// trakonya, kumda sargoz/sivriburun/eşkina/aslan balığı listeden düşüyor.
// KAYALIK kategorisi burada YOK — ona ayrı kural var (kum/çamur ×0,70).
// Pelajikler bilerek yok: dipten bağımsızlar.
const SUBSTRATE_CEZA = {
    // Kaya / çayır
    eskina: ['ROCK', 'SEAGRASS'],
    iskorpit: ['ROCK', 'SEAGRASS', 'MIXED'],
    lipsoz: ['ROCK', 'MIXED'],
    hani: ['ROCK', 'SEAGRASS', 'MIXED'],
    migri: ['ROCK', 'MIXED'],
    melanur: ['ROCK', 'SEAGRASS'],
    sivriburun: ['ROCK', 'MIXED'],
    sargoz: ['ROCK', 'MIXED'],
    iskatarya: ['SEAGRASS', 'ROCK', 'MIXED'],
    tranca: ['ROCK', 'MIXED'],
    aslan_baligi: ['ROCK', 'MIXED'],
    mavraki: ['ROCK', 'SEAGRASS', 'MIXED'],
    // Kum / çamur
    ustura_baligi: ['SAND'],
    trakonya: ['SAND', 'MUD'],
    kurbaga: ['SAND', 'MUD'],
    vatoz: ['SAND', 'MUD'],
    fener: ['SAND', 'MUD'],
    kizil_kirlangic: ['SAND', 'MUD'],
    minekop: ['SAND', 'MIXED'],
    lokum: ['SAND'],
    granyoz: ['SAND', 'MUD'],
    mirlan: ['SAND', 'MUD'],
    yilan_baligi: ['MUD'],
    ceran: ['MUD', 'SAND'],
    lidaki: ['SEAGRASS', 'SAND', 'MUD'],
    deniz_ignesi: ['SEAGRASS'],
};


// ═══════════════════════════════════════════════════════════════════════
// OFFLİNE KONUM ANALİZİ — Türkiye + KKTC Şehir Sınırları (turf.js yok)
// ═══════════════════════════════════════════════════════════════════════

// Kıyı şeridine sahip iller — sadece bunlar için Snap çalışır
const COASTAL_PROVINCES = new Set([
    'İstanbul', 'Tekirdağ', 'Edirne', 'Kırklareli', 'Çanakkale', 'Balıkesir',
    'İzmir', 'Manisa', 'Aydın', 'Muğla', 'Antalya', 'Mersin', 'Adana', 'Hatay',
    'Yalova', 'Kocaeli', 'Bursa', 'Sakarya', 'Düzce', 'Zonguldak', 'Bartın',
    'Kastamonu', 'Sinop', 'Samsun', 'Ordu', 'Giresun', 'Trabzon', 'Rize', 'Artvin',
    'Osmaniye', 'KKTC'
]);

// Native ray casting — turf.js gerektirmez
function _rayInRing(lat, lon, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0], yi = ring[i][1];
        const xj = ring[j][0], yj = ring[j][1];
        if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi)) {
            inside = !inside;
        }
    }
    return inside;
}

function _pointInFeature(lat, lon, feature) {
    const geom = feature.geometry;
    if (geom.type === 'Polygon') {
        return _rayInRing(lat, lon, geom.coordinates[0]);
    } else if (geom.type === 'MultiPolygon') {
        return geom.coordinates.some(poly => _rayInRing(lat, lon, poly[0]));
    }
    return false;
}

// GeoJSON'u RAM'e yükle (sunucu başlangıcında 1 kez)
let _cityFeatures = [];
try {
    const geoRaw = fs.readFileSync(path.join(__dirname, 'tr-cities.json'), 'utf8');
    _cityFeatures = JSON.parse(geoRaw).features;
    acilisLog('ok', 'Offline harita', `${_cityFeatures.length} şehir/bölge`);
} catch (e) {
    acilisLog('uyari', 'Offline harita', 'tr-cities.json yok — offline konum analizi KAPALI: ' + e.message);
}

// [YENİ] Kıyı açısı hesaplamaları için: sadece KIYI İLLERİNİN poligon köşelerini düz bir
// diziye indirger (3332 nokta — sunucu başlangıcında 1 kez, RAM'de). "En yakın köşeye olan
// yön" yaklaşımı, tam radyal kara/deniz taramasından çok daha ucuzdur (istek başına tek
// geçişli haversine karşılaştırması, ~3332 nokta — <1ms) ve pratikte aynı sonucu verir:
// bir deniz noktasının en yakın kıyı poligon köşesi neredeyse her zaman gerçek kıyı
// şeridi üzerindedir (iç sınır köşeleri çok daha uzaktadır).
let _coastlineVertices = [];
try {
    for (const f of _cityFeatures) {
        if (!COASTAL_PROVINCES.has(f.properties.name)) continue;
        const g = f.geometry;
        const rings = g.type === 'Polygon' ? [g.coordinates[0]] : g.coordinates.map(p => p[0]);
        for (const ring of rings) for (const [lon, lat] of ring) _coastlineVertices.push([lat, lon]);
    }
    if (_coastlineVertices.length > 0) acilisLog('ok', 'Kıyı hattı', `${_coastlineVertices.length} köşe (kıyı açısı hesapları)`);
} catch (e) {
    acilisLog('uyari', 'Kıyı hattı', 'köşeler oluşturulamadı: ' + e.message);
}

// Deniz bölgesi poligonlarını RAM'e yükle (sunucu başlangıcında 1 kez)
let _seaRegionFeatures = [];
try {
    const seaRaw = fs.readFileSync(path.join(__dirname, 'tr-sea-regions.json'), 'utf8');
    _seaRegionFeatures = JSON.parse(seaRaw).features;
    acilisLog('ok', 'Deniz bölgeleri', `${_seaRegionFeatures.length} bölge`);
} catch (e) {
    acilisLog('uyari', 'Deniz bölgeleri', 'tr-sea-regions.json yok — koordinat kutusuna düşülüyor: ' + e.message);
}

// [YENİ] Kıyı yerleşim noktalarını RAM'e yükle — SADECE GÖRÜNTÜLEME etiketi için
// ("Kuşadası Açıkları" gibi). Bilimsel bölge sınıflandırması (getRegion/EGE/MARMARA/
// AKDENİZ/KARADENİZ) buna dokunmaz ve ayrı kalır — tür eşleşmesi, tuzluluk, rüzgar yönü
// mantığı vb. hiçbir şey etkilenmez. Koordinatlar tr-cities.json'daki il poligonlarına
// karşı programatik olarak doğrulanmıştır (185/185 satır il sınırına <10km veya içeride).
let _coastalLocalityFeatures = [];
try {
    const locRaw = fs.readFileSync(path.join(__dirname, 'tr-coastal-localities.json'), 'utf8');
    _coastalLocalityFeatures = JSON.parse(locRaw).features;
    // [2026-10-22] Türkiye dışı yerleşimler ayrı dosyada (dunya-kiyi-yerlesimleri.json) —
    // ilk yabancı abone Tanca'da "Western/Central Mediterranean" görüyordu. Yalnız GÖRÜNTÜ
    // etiketi; en yakın nokta aranır, Türkiye'den >2.000 km uzak olduğu için Türkiye
    // etiketleri değişmez. Dosya yoksa sessizce Türkiye listesiyle devam edilir.
    try {
        const dunya = JSON.parse(fs.readFileSync(path.join(__dirname, 'dunya-kiyi-yerlesimleri.json'), 'utf8')).features || [];
        _coastalLocalityFeatures = _coastalLocalityFeatures.concat(dunya);
    } catch (e) { /* isteğe bağlı dosya */ }
    acilisLog('ok', 'Kıyı yerleşimleri', `${_coastalLocalityFeatures.length} nokta`);
} catch (e) {
    acilisLog('uyari', 'Kıyı yerleşimleri', 'tr-coastal-localities.json yok — yerel isim etiketi KAPALI: ' + e.message);
}

// Global bölgeleri (habitatBboxes) RAM'e yükle
let _globalBboxFeatures = [];
function _loadGlobalBboxFeatures() {
    if (!SPECIES_DB) return;
    _globalBboxFeatures = [];
    try {
        Object.values(SPECIES_DB || {}).forEach(fish => {
            if (fish.habitatBboxes) {
                fish.habitatBboxes.forEach(bbox => {
                    const exists = _globalBboxFeatures.some(f => f.name === bbox.name && f.lat1 === bbox.lat1 && f.lon1 === bbox.lon1);
                    if (!exists) _globalBboxFeatures.push(bbox);
                });
            }
        });
        acilisLog('ok', 'Global bölgeler', `${_globalBboxFeatures.length} bölge`);
    } catch (e) {
        acilisLog('uyari', 'Global bölgeler', 'yüklenemedi: ' + e.message);
    }
}
// Hemen dene; dairesel bağımlılık nedeniyle SPECIES_DB null ise bir sonraki tick'te tekrar dene
try {
    if (SPECIES_DB) {
        _loadGlobalBboxFeatures();
    } else {
        process.nextTick(() => _loadGlobalBboxFeatures());
    }
} catch (e) {
    acilisLog('uyari', 'Global bölgeler', 'yüklenemedi: ' + e.message);
}

/**
 * analyzeLocationOffline(lat, lon)
 * Döner: { status: 'SEA' | 'COASTAL_LAND' | 'INLAND', city?: string }
 *   SEA          → Hiçbir ilin içinde değil = deniz. API'lere geç.
 *   COASTAL_LAND → Kıyı ili sınırı içinde.  Snap sistemi çalışsın.
 *   INLAND       → İç bölge ili.             Sıfır API, anında reddet.
 */
function analyzeLocationOffline(lat, lon) {
    if (_cityFeatures.length === 0) return { status: 'SEA' }; // veri yoksa izin ver
    const latF = parseFloat(lat);
    const lonF = parseFloat(lon);
    for (const feature of _cityFeatures) {
        if (_pointInFeature(latF, lonF, feature)) {
            const city = feature.properties.name;
            return COASTAL_PROVINCES.has(city)
                ? { status: 'COASTAL_LAND', city }
                : { status: 'INLAND', city };
        }
    }
    return { status: 'SEA' };
}
// ═══════════════════════════════════════════════════════════════════════
// GÖL TANIMA (TATLISU-PLAN §7) — tatlı su yolunun GİRİŞ KAPISI
// ─────────────────────────────────────────────────────────────────────────────
// LAKE_ENABLED yoksa/false ise HİÇBİR ŞEY DEĞİŞMEZ: golBul çağrılmaz, bugünkü
// kara reddi aynen çalışır. Özellik ancak APK hazır olunca açılacak (§12), çünkü
// yayındaki APK göl yanıtındaki bazı alanları kaldıramaz (§0.1 bulgu A).
const LAKE_ENABLED = process.env.LAKE_ENABLED === 'true';

let _lakeFeatures = [];
try {
    const raw = fs.readFileSync(path.join(__dirname, 'tr-lakes.json'), 'utf8');
    _lakeFeatures = JSON.parse(raw).features;
    // Bbox ön-elemesi: 656 poligonu her istekte taramak pahalı. Yükleme sırasında
    // bir kez sınır kutusu hesaplanır; istekte önce ucuz kutu testi yapılır ve
    // tipik tıklamada yalnız 0-2 poligon gerçek nokta testine girer.
    for (const f of _lakeFeatures) {
        let a = 90, b = -90, c = 180, d = -180;
        const ps = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
        for (const p of ps) for (const [lo, la] of p[0]) {
            if (la < a) a = la; if (la > b) b = la; if (lo < c) c = lo; if (lo > d) d = lo;
        }
        f._bb = [a, b, c, d];
    }
    acilisLog('ok', 'Göller', `${_lakeFeatures.length} göl/baraj` + (LAKE_ENABLED ? '' : ' (LAKE_ENABLED kapalı — kullanılmıyor)'));
} catch (e) {
    acilisLog('uyari', 'Göller', 'tr-lakes.json yüklenemedi: ' + e.message);
}

// Nokta bir gölün içinde mi? Değilse null.
// _pointInFeature YENİDEN YAZILMADI — mevcut olan kullanılıyor.
function golBul(lat, lon) {
    if (!LAKE_ENABLED || _lakeFeatures.length === 0) return null;
    const la = parseFloat(lat), lo = parseFloat(lon);
    if (isNaN(la) || isNaN(lo)) return null;
    for (const f of _lakeFeatures) {
        const b = f._bb;
        if (la < b[0] || la > b[1] || lo < b[2] || lo > b[3]) continue;   // ucuz eleme
        if (_pointInFeature(la, lo, f)) return f;
    }
    return null;
}

// Göl yanıtının ortak bloğu. Skorlama henüz YOK (§9-§10, aşama 5-6) —
// bu yüzden yanıt açıkça "hazır değil" diyor, sahte skor üretmiyor.
function golYanitiKur(f, lang) {
    const p = f.properties;
    return {
        waterBody: 'LAKE',
        isLand: false,
        lake: {
            id: p.id,
            name: p.name,
            nameSource: p.nameSource,
            type: p.type,                    // 'BARAJ' | 'GOL' — "doğal göl" DENMEZ (§2.3)
            areaKm2: p.areaKm2,
            elevationM: p.elevationM,
            shoreDev: p.shoreDev,
            durum: p.durum,                  // null | 'LAGUN' | 'MEVSIMLIK'
            salt: p.salt,
            saltSource: p.saltSource,        // 'elle-liste' | 'osm' | 'varsayim'
            intermittent: p.intermittent,    // null = OSM karşılığı yok, BİLİNMİYOR
            depthKnown: false                // §2.6 — kalıcı
        },
        // Gölde anlamsız olanlar UYDURULMAZ. current NULL DEĞİL -1: yayındaki APK
        // MainActivity:3562'de `d.current >= 0` ile unboxing yapıyor ve null'da
        // çöker; -1 kodun mevcut "bilinmiyor" işareti (§0.1 bulgu A, §1.1 karar 2).
        current: -1,
        wave: null, swellHeight: null, swellPeriod: null, wavePeriod: null,
        waveDirection: null, tideFlow: null, salinity: null, thermoclineDepth: null,
        depth: { avg: null, min: null, max: null },
        // Aşama 4-6 bitene kadar skor YOK. Sahte sayı göndermektense bunu söylüyoruz.
        status: 'SCORING_NOT_IMPLEMENTED'
    };
}
// ═══════════════════════════════════════════════════════════════════════

// [D3] localhost muaf: daily-best cron'un kendi sunucusuna yaptığı iç forecast
// çağrıları gerçek kullanıcıların IP kotasını/limitini tüketmesin.
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, max: 100,
    // Maket verisinin kendi sınırı var (/api/scan-relief): çizim, analiz hakkını tüketmesin.
    skip: (req) => req.path === '/scan-relief' || req.ip === '127.0.0.1' || req.ip === '::1' || req.ip === '::ffff:127.0.0.1'
});
app.use('/api/', limiter);

// ═══════════════════════════════════════════════════════════════════════════
// KLOROFİL-A (PLANKTON) VERİSİ — NOAA CoastWatch ERDDAP
// ═══════════════════════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════════════════
// KLOROFIL — Copernicus Sentinel-3 OLCI (NOAA CoastWatch ERDDAP uzerinden)
//
// [2026-08-29] KULLANILAN VERI KUMESI OLMUSTU. Kullanicinin "skorlar dusuk
// geliyor" gozlemi buraya cikti. Olculdu (ERDDAP allDatasets katalogu):
//
//   noaacwNPPVIIRSchlaDaily   son veri 2026-07-31   29 gun once   OLU
//   noaacwN20VIIRSchlaDaily   son veri 2026-06-20   70 gun once   OLU
//   noaacwS3AOLCIchlaDaily    son veri 2026-08-27    2 gun once   CANLI
//   noaacwS3BOLCIchlaDaily    son veri 2026-08-26    3 gun once   CANLI
//
// Her iki VIIRS gercek-zamanli klorofil kumesi de yayin yapmayi birakmis.
// Yerlerine ayni kuresel 4 km Level-3 urununu veren Sentinel-3 OLCI kondu.
// Yapi BIREBIR ayni: degisken chlor_a, boyutlar [time][altitude][lat][lon],
// yani satirdaki deger yine r[4]. Yalniz kimlik degisti.
//
// NEDEN ETKILIYORDU: klorofil null olunca (a) guven puani 10 dusuyor
// (calculateConfidence), (b) planktonPref tasiyan 37 turde plankton bonusu
// HIC uygulanmiyor — blok `chlorophyll !== null` kosuluna bagli. O 37 tur
// levrek, lufer, istavrit, kefal, karagoz gibi hedef turler.
//
// IKI KUME PARALEL, EN TAZESI SECILIYOR. Sirali olsaydi iki 2 sn'lik cagri
// 4 sn ederdi; paralelde toplam sure tek cagri kadar. Iki uydu farkli
// yorungede oldugu icin bulut bosluklari ortusmuyor — kapsama artiyor.
// Olcum: S3A uc noktada da daha taze (4/2/2 gun) , S3B (9/8/14 gun).
//
// PENCERE 30 -> 14 GUN. Olculdu: 14 gun ayni sonucu veriyor ama dort kat
// hizli ve yari yuk (S3A 317-339 ms / 39 KB, 30 gunde 532-1536 ms / 77 KB).
// ═══════════════════════════════════════════════════════════════════════
const CHL_KUMELERI = [
    { id: 'noaacwS3AOLCIchlaDaily', ad: 'S3A' },
    { id: 'noaacwS3BOLCIchlaDaily', ad: 'S3B' },
];
/** Geriye kac gun bakilacak. Bulutlu gunlerde en son gecerli kare bulunur. */
const CHL_PENCERE_GUN = 14;

/** Tek bir veri kumesinden klorofil cek. Basarisizsa null — asla firlatmaz. */
async function _chlKumedenCek(kume, lat, lon, timeoutMs) {
    const latMin = (parseFloat(lat) - 0.1).toFixed(4);
    const latMax = (parseFloat(lat) + 0.1).toFixed(4);
    const lonMin = (parseFloat(lon) - 0.1).toFixed(4);
    const lonMax = (parseFloat(lon) + 0.1).toFixed(4);

    const bas = new Date(Date.now() - CHL_PENCERE_GUN * 86400000)
        .toISOString().split('T')[0] + 'T00:00:00Z';

    // (last) SART: sabit bitis tarihi yazilirsa ERDDAP "stop is greater than
    // the axis maximum" deyip 404 verir — uydu verisi 1-2 gun gecikmeli gelir.
    // Ayni tuzak uydu SST'sinde de yasandi (bkz. _fetchSatelliteSSTBase).
    const url = `https://coastwatch.noaa.gov/erddap/griddap/${kume.id}.json`
        + `?chlor_a[(${bas}):(last)][(0)][(${latMin}):(${latMax})][(${lonMin}):(${lonMax})]`;

    try {
        const res = await fetchWithTimeout(url, timeoutMs);
        if (!res.ok) return null;
        const json = await res.json();
        if (!json?.table?.rows) return null;

        const rows = json.table.rows.filter(r => r[4] !== null && r[4] > 0);
        if (rows.length === 0) return null;

        rows.sort((a, b) => new Date(b[0]) - new Date(a[0]));
        const latestDate = rows[0][0].split('T')[0];
        const latestRows = rows.filter(r => r[0].startsWith(latestDate));
        const values = latestRows.map(r => r[4]);
        const avg = values.reduce((a, b) => a + b, 0) / values.length;

        // Pencere ortalamasi. Alan adi tarihsel sebeple "monthly" kaldi ama
        // pencere artik 14 gun — HICBIR YERDE OKUNMUYOR (tek gecis bu satir),
        // adi degistirilmedi cunku yanit sozlesmesinde alan adi degistirmek
        // eski istemciyi kirabilir.
        const pencereOrt = rows.slice(0, Math.min(rows.length, 200))
            .map(r => r[4])
            .reduce((a, b) => a + b, 0) / Math.min(rows.length, 200);

        const daysAgoVal = Math.round((Date.now() - new Date(latestDate)) / 86400000);
        return {
            chlorophyll: parseFloat(avg.toFixed(3)),
            chlorophyll_monthly_avg: parseFloat(pencereOrt.toFixed(3)),
            date: latestDate,
            valid_pixels: values.length,
            daysAgo: daysAgoVal,
            stale: daysAgoVal >= 7,
            kaynak: kume.ad,   // YENI ALAN — eklemek guvenli, eski istemci yok sayar
        };
    } catch (e) {
        console.log(`[PLANKTON] ${kume.ad} fetch failed:`, e.message);
        return null;
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// [2026-10-22] KLOROFİL YEDEĞİ — Copernicus Marine WMTS (hesapsız, GetFeatureInfo)
//
// NEDEN: NOAA'nın TÜM günlük klorofil kümeleri (S3A, S3B, VIIRS SNPP/NOAA-20,
// boşluk doldurulmuş sürüm) 16 Eki'de durdu; coastwatch.noaa.gov 502 veriyor.
// Kod 14 güne kadar geriye baktığı için ~30 Eki'de klorofil tamamen null olurdu.
//
// ÜRÜN: L4 boşluksuz, çok-sensörlü 1 km, günlük (Akdeniz 009_142 / Karadeniz 009_152).
// Ölçüldü (22 Eki, 11 kıyı noktası): son veri 21 Eki, tek sorgu 50-360 ms; tek
// pikselde 11 noktanın 9'u dolu — kıyı pikseli kara maskesine düşebildiği için
// 3×3 ızgara (±0,02°) sorulup geçerlilerin ortalaması alınıyor.
// Karadeniz ürünü Marmara'yı da kapsıyor (Tekirdağ/İzmit dolu döndü). Nokta bir
// ürünün kutusundaysa ama değer çıkmazsa (ör. Saros/Kuzey Ege sınırı) diğer
// ürün de denenir.
//
// [2027-01-02] SÜRÜM GEÇİŞİ: 202207 katmanı 2027-01-12 13:00 UTC'de emekli oluyor
// (Copernicus STAC kataloğu, admp_retired_date). Yerine aynı ürünün 202611 sürümü
// geldi (24 Kas 2026'da yayınlandı, emeklilik tarihi yok; ızgara, kutu, birim ve
// CHL adı aynı). GECIS_ANI'na kadar eski sürüm sorulur, o boş dönerse yenisi
// denenir (erken kapanırsa veri kesilmesin); sonrasında yalnız yenisi sorulur.
// Geçiş, kapanıştan 13 saat önce (12 Oca 00:00 UTC = TSİ 03:00) yapılır.
// Ölçüldü (16 kıyı noktası, 8 gün): yeni/eski oranı ortanca Akdeniz-Ege 1,27,
// Karadeniz-Marmara 0,93.
// ═══════════════════════════════════════════════════════════════════════════
const CMEMS_CHL = [
    { ad: 'CMEMS-BLK', kutu: [26.507, 40.005, 41.993, 47.995],
      veri: 'OCEANCOLOUR_BLK_BGC_L4_NRT_009_152/cmems_obs-oc_blk_bgc-plankton_nrt_l4-gapfree-multi-1km_P1D' },
    { ad: 'CMEMS-MED', kutu: [-5.994, 30.005, 36.494, 45.995],
      veri: 'OCEANCOLOUR_MED_BGC_L4_NRT_009_142/cmems_obs-oc_med_bgc-plankton_nrt_l4-gapfree-multi-1km_P1D' },
];
const CMEMS_CHL_GECIS_ANI = Date.parse('2027-01-12T00:00:00Z');
/** O an sorulacak sürümler, öncelik sırasıyla. */
function _cmemsChlSurumler(simdi = Date.now()) {
    return simdi >= CMEMS_CHL_GECIS_ANI ? ['202611'] : ['202207', '202611'];
}
const CMEMS_ZOOM = 12;   // EPSG:3857 karo seviyesi — piksel ~30 m, 1 km ürün için fazlasıyla ince

/** WMTS karo + karo içi piksel (EPSG:3857). */
function _cmemsKaro(lat, lon) {
    const n = Math.pow(2, CMEMS_ZOOM);
    const x = (lon + 180) / 360 * n;
    const r = lat * Math.PI / 180;
    const y = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n;
    return { col: Math.floor(x), row: Math.floor(y), i: Math.floor((x % 1) * 256), j: Math.floor((y % 1) * 256) };
}

async function _cmemsNokta(katman, lat, lon, gun, timeoutMs) {
    const k = _cmemsKaro(lat, lon);
    const url = 'https://wmts.marine.copernicus.eu/teroWmts?SERVICE=WMTS&REQUEST=GetFeatureInfo&VERSION=1.0.0'
        + `&LAYER=${encodeURIComponent(katman)}&STYLE=cmap:algae&FORMAT=image/png&TILEMATRIXSET=EPSG:3857`
        + `&TILEMATRIX=${CMEMS_ZOOM}&TILEROW=${k.row}&TILECOL=${k.col}&I=${k.i}&J=${k.j}`
        + `&INFOFORMAT=application/json&TIME=${gun}T00:00:00Z`;
    try {
        const res = await fetchWithTimeout(url, timeoutMs);
        if (!res.ok) return null;
        const j = await res.json();
        const v = j?.features?.[0]?.properties?.value;   // yalnız `value` — lat/lon da sayı, karıştırma
        return (typeof v === 'number' && isFinite(v) && v > 0) ? v : null;
    } catch (e) { return null; }
}

/** Copernicus'tan klorofil. Başarısızsa null — asla fırlatmaz. Dönüş biçimi _chlKumedenCek ile aynı. */
async function _chlCmemsCek(lat, lon, timeoutMs) {
    const la = parseFloat(lat), lo = parseFloat(lon);
    if (!isFinite(la) || !isFinite(lo)) return null;
    const bitis = Date.now() + timeoutMs;
    const urunler = CMEMS_CHL.filter(u => lo >= u.kutu[0] && la >= u.kutu[1] && lo <= u.kutu[2] && la <= u.kutu[3]);
    if (!urunler.length) return null;
    const ADIM = 0.02;
    const izgara = [];
    for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) izgara.push([la + dy * ADIM, lo + dx * ADIM]);

    // L4 genelde 1 gün gecikmeli; dünden başla, en çok 3 gün geriye bak.
    const kaynaklar = _cmemsChlSurumler().flatMap(s => urunler.map(u => ({ ad: u.ad, katman: `${u.veri}_${s}/CHL` })));
    for (const u of kaynaklar) {
        for (let g = 1; g <= 3; g++) {
            const kalan = bitis - Date.now();
            if (kalan < 250) return null;
            const gun = new Date(Date.now() - g * 86400000).toISOString().split('T')[0];
            const vals = (await Promise.all(izgara.map(([a, b]) => _cmemsNokta(u.katman, a, b, gun, kalan))))
                .filter(v => v !== null);
            if (!vals.length) continue;
            const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
            const daysAgoVal = Math.round((Date.now() - new Date(gun)) / 86400000);
            return {
                chlorophyll: parseFloat(avg.toFixed(3)),
                chlorophyll_monthly_avg: parseFloat(avg.toFixed(3)),   // okunmuyor (bkz. _chlKumedenCek); biçim aynı kalsın
                date: gun,
                valid_pixels: vals.length,
                daysAgo: daysAgoVal,
                stale: daysAgoVal >= 7,
                kaynak: u.ad,
            };
        }
    }
    return null;
}

/**
 * Iki Sentinel-3 kumesini PARALEL sorgular, en TAZE gecerli sonucu dondurur.
 * Ikisi de bos donerse null — bu "olculmus sifir" degil "bilinmiyor" demektir
 * ve cagiran taraf null'i oyle yorumluyor.
 */
async function fetchChlorophyll(lat, lon, timeoutMs = 2000) {
    // [2026-10-22] Copernicus da AYNI ANDA soruluyor ve aşağıdaki "en taze kazanır"
    // kuralına katılıyor (bkz. _chlCmemsCek). Diziye EN SONA konuldu: sort kararlı,
    // tazelik eşitse NOAA önde kalır → NOAA düzelince eski davranış kendiliğinden döner.
    const sonuclar = await Promise.all([
        ...CHL_KUMELERI.map(k => _chlKumedenCek(k, lat, lon, timeoutMs)),
        _chlCmemsCek(lat, lon, timeoutMs).catch(() => null),
    ]);
    const gecerli = sonuclar.filter(Boolean);
    if (gecerli.length === 0) return null;

    gecerli.sort((a, b) => a.daysAgo - b.daysAgo);   // en taze basa
    const s = gecerli[0];
    console.log(`[PLANKTON] ${s.kaynak} ${s.date}: ${s.chlorophyll} mg/m3 `
        + `(${s.valid_pixels} piksel, ${s.daysAgo} gun once${s.stale ? ', BAYAT' : ''})`
        + (gecerli.length > 1 ? ` — ${gecerli.length} kumeden en tazesi` : ''));
    return s;
}


// ═══════════════════════════════════════════════════════════════════════════
// UYDU SST — NOAA CoastWatch ERDDAP (~1km çözünürlük, VIIRS)
// Klorofil ile aynı sunucu/pattern, auth gerektirmez.
// Bulutlu günlerde null döner — fallback Open-Meteo SST'ye düşer.
// ═══════════════════════════════════════════════════════════════════════════
/**
 * [4.9] Uydu SST — önbellekli sarmalayıcı. Kodda zaten kullanılan
 * fetchBathymetry / _fetchBathymetryBase deseninin aynısı.
 *
 * ÖNBELLEK ANAHTARI 0.01° ≈ 1.1 km — ürünün ~1 km çözünürlüğüyle ve forecast'ın
 * kendi ızgara adımıyla uyumlu.
 *
 * NULL DA ÖNBELLEKLENİR ama kısa süreyle (10 dk). Gerekçe: NOAA düştüğünde her
 * istek yeniden 2 saniye ödemesin. Bathymetri'de null bilinçli olarak
 * önbelleklenmiyor çünkü orada tek kaynak var; burada Open-Meteo SST'ye
 * düşülüyor, yani boş sonuç kullanıcıyı veri-siz bırakmıyor. 10 dk sonra
 * kendiliğinden yeniden denenir; ayrıca arka plan tazelemesi (aşağıda) başarılı
 * olursa null'ın üstüne gerçek değeri yazar.
 */
// ═══════════════════════════════════════════════════════════════════════
// SST FÜZYONU — ters-varyans ağırlıklandırma
//
// ESKİDEN SERT ANAHTAR VARDI: uydu geldiyse tamamen uydu, gelmediyse tamamen
// Open-Meteo. İki bağımsız ölçümden biri her seferinde çöpe atılıyordu ve
// kaynak değiştikçe aynı noktanın su sıcaklığı zıplıyordu.
//
// ÖLÇÜLDÜ (6 gerçek kullanıcı noktası, 2026-08-29):
//   ortalama mutlak fark 1,17 °C · en büyük 3,44 °C
// Balıkçı suyun sıcaklığını bilir; bu fark görünür.
//
// FİKİR: her ölçümü KENDİ BELİRSİZLİĞİYLE ağırlıklandır. Ağırlık = 1/varyans.
// Belirsizlikler uydurulmuyor, ikisi de elimizdeki veriden geliyor:
//   • uydu     → piksellerin dağılımı, piksel sayısı, kaç gün bayat olduğu
//   • Open-Meteo → ızgara düğümünün tıklanan noktaya uzaklığı (gridDistanceKm)
//
// KALMAN DEĞİL, BİLEREK: Kalman zaman içinde durum taşır ve her ızgara hücresi
// için kalıcı hafıza ister. Bu sunucu istek başına durumsuz, NodeCache her
// dağıtımda ölüyor. Aynı ANDA iki ölçümü birleştirmek için ters-varyans yeter
// ve durum tutmaz. Zamansal takip istenirse üstüne Kalman kurulabilir.
//
// ⚠ TABAN SABİTLER BAŞLANGIÇ DEĞERİDİR, ölçümle ayarlanmalı. Yapı sağlam
// (iki terim gerçek veriden geliyor) ama tabanlar fiziksel akıl yürütmeyle
// kondu. [SST-FÜZE] logu her birleştirmeyi yazıyor; birkaç gün sonra gerçek
// veriyle yeniden bakılmalı.
// ═══════════════════════════════════════════════════════════════════════

/** VIIRS L3 alet/algoritma tabanı (°C). */
const SST_UYDU_TABAN = 0.40;
/** Uydunun bayatlığı başına eklenen belirsizlik (°C/gün). */
const SST_UYDU_GUNLUK = 0.20;
/** Open-Meteo model tabanı (°C) — ~10 km ızgara, kıyıda model sapması. */
const SST_OM_TABAN = 0.80;
/** Izgara düğümü uzaklığı başına belirsizlik (°C/km) — kıyıda SST gradyanı. */
const SST_OM_KM = 0.10;
/**
 * Az piksel = kirlenme şüphesi. Bu sayının altında ceza büyür.
 *
 * 9 KEYFİ DEĞİL, GEOMETRİK TAVAN: sorgu kutusu ±0.05° (0,1° kenar), VIIRS
 * çözünürlüğü 0.0375° → 0,1/0,0375 = 2,67 → en fazla 3×3 = 9 piksel.
 * Ölçümle de doğrulandı: açık havada İzmir ve Antalya tam 9 döndürdü.
 *
 * İLK YAZIMDA 20 KONMUŞTU VE YANLIŞTI — ulaşılamayan bir eşik, yani ceza
 * bulutsuz günde bile sonuna kadar açık kalıyordu ve uydu hiçbir zaman hak
 * ettiği ağırlığı alamıyordu (ölçüldü: altı noktada da uydu payı %23-41).
 * Kutu büyütülürse bu sayı da büyütülmeli.
 */
const SST_YETERLI_PIKSEL = 9;

/**
 * İki SST ölçümünü belirsizlikleriyle birleştirir.
 *
 * @param {{deger:number,piksel:number,sapma:number,gunFark:number}} uydu
 * @param {number} omDeger      Open-Meteo SST
 * @param {number} izgaraKm     ızgara düğümünün tıklanan noktaya uzaklığı
 * @returns {{deger:number, sigma:number, uyduAgirlik:number}}
 */
function sstBirlestir(uydu, omDeger, izgaraKm, logUser = null, sessiz = false) {
    // Ortalamanın standart hatası — ÖLÇÜLEN belirsizlik, varsayım değil.
    const sem2 = uydu.piksel > 1 ? (uydu.sapma * uydu.sapma) / uydu.piksel : 0;

    // Piksel cezası DOĞRUSAL DEĞİL: 3 piksel 20 pikselin 6/7'si kadar kötü
    // değil, çok daha kötü. Bulut kenarı ve kara sızıntısı orada oluyor ve
    // bunlar gürültü değil YANLILIK üretiyor.
    // Katsayı 0.25: tavan 9 piksel olduğu için eksik en fazla ~8 olabiliyor.
    // 3 pikselde ceza (6×0.25)² = 2,25 °C² — uydu payını %22'ye indirir.
    // 9 pikselde ceza 0 — uydu payı %76'ya çıkar. İkisi de istenen davranış.
    const eksik = Math.max(0, SST_YETERLI_PIKSEL - uydu.piksel);
    const pikselCeza = Math.pow(eksik * 0.25, 2);

    const bayatlik = Math.pow(uydu.gunFark * SST_UYDU_GUNLUK, 2);
    const varUydu = SST_UYDU_TABAN * SST_UYDU_TABAN + sem2 + pikselCeza + bayatlik;
    const varOm   = SST_OM_TABAN * SST_OM_TABAN + Math.pow((izgaraKm || 0) * SST_OM_KM, 2);

    const wU = 1 / varUydu, wO = 1 / varOm;
    const deger = (uydu.deger * wU + omDeger * wO) / (wU + wO);
    const uyduAgirlik = wU / (wU + wO);

    const u = logUser ? ` [${logUser}]` : '';
    if (!sessiz) console.log(`[SST-FÜZE]${u} uydu ${uydu.deger.toFixed(2)}°C (${uydu.piksel}px, ${uydu.gunFark}g, σ${Math.sqrt(varUydu).toFixed(2)}) `
        + `+ OM ${omDeger.toFixed(2)}°C (${(izgaraKm || 0).toFixed(1)}km, σ${Math.sqrt(varOm).toFixed(2)}) `
        + `→ ${deger.toFixed(2)}°C  (uydu payı %${Math.round(uyduAgirlik * 100)})`);

    return { deger: parseFloat(deger.toFixed(2)), sigma: Math.sqrt(1 / (wU + wO)), uyduAgirlik };
}

/** Bugün ölçülen kaynak farkının sonraki günlere taşınma oranı. */
const SST_SAPMA_SONUMU = 0.7;

async function fetchSatelliteSST(lat, lon, logUser = null, timeoutMs = 2000) {
    const key = 's_' + parseFloat(lat).toFixed(2) + '_' + parseFloat(lon).toFixed(2);
    const hit = sstSatCache.get(key);
    if (hit !== undefined) return hit;

    const val = await _fetchSatelliteSSTBase(lat, lon, logUser, timeoutMs);
    sstSatCache.set(key, val, val === null ? 600 : 10800);
    return val;
}

/**
 * [4.9] Arka plan tazelemesi. Kullanıcının isteği KAPANDIKTAN SONRA çağrılır:
 * NOAA 2 saniyede yetişemediyse daha uzun timeout ile bir kez daha denenir ve
 * başarılı olursa önbelleğe yazılır. Böylece kullanıcı tekrar dokunduğunda veya
 * bir sonraki istekte veri hazır olur.
 *
 * Hiçbir şeyi await ETMEZ ve hata fırlatmaz — açık isteği yavaşlatamaz, süreci
 * düşüremez.
 */
function refreshSatelliteSSTInBackground(lat, lon, logUser = null, forecastCacheKey = null) {
    const key = 's_' + parseFloat(lat).toFixed(2) + '_' + parseFloat(lon).toFixed(2);
    _fetchSatelliteSSTBase(lat, lon, logUser, 12000)
        .then(val => {
            if (val !== null) {
                sstSatCache.set(key, val, 10800);
                console.log(`[SST-BG] ${lat},${lon} arka planda geldi: ${val.deger}°C (${val.piksel} piksel) — önbelleğe yazıldı`);

                // [4.9 devamı] SST'yi önbelleğe yazmak TEK BAŞINA YETMEZ.
                // Forecast yanıtı da ayrı bir kayıtta 3 saat duruyor (cacheKey) ve o
                // kayıt uydu SST'siz üretildi — `dataQuality.satelliteSst:false`.
                // Düşürülmezse istemcinin tekrar denemesi 3 saat boyunca BİREBİR AYNI
                // gövdeyi alır, "veri iyileşti" durumu hiç oluşmaz ve toast hiç çıkmaz.
                //
                // Kapsam bilinçli olarak dar: yalnız BU anahtar, yalnız gerçekten
                // satelliteSst:false ise. Yeniden üretim ek Open-Meteo çağrısı
                // GETİRMEZ — ham hava/deniz verisi `raw_weather_`/`raw_marine_`
                // anahtarlarında ayrı ve aynı TTL ile duruyor (bkz. ~5537).
                if (forecastCacheKey) {
                    const cached = cache.get(forecastCacheKey);
                    if (cached && cached.dataQuality && cached.dataQuality.satelliteSst === false) {
                        cache.del(forecastCacheKey);
                        console.log(`[SST-BG] forecast önbelleği düşürüldü: ${forecastCacheKey} — sonraki istek uydu SST ile üretilecek`);
                    }
                    // [2026-12-28] Anahtar dille bitiyorsa aynı hücre-saatin öbür dilleri de
                    // aynı SST'siz veriden üretildi; aynı kuralla (yalnız satelliteSst:false) düşür.
                    const _dilEki = forecastCacheKey.match(/_(tr|en|es|el)$/);
                    if (_dilEki) {
                        const _kok = forecastCacheKey.slice(0, -_dilEki[0].length);
                        for (const l of ANALIZ_DILLERI) {
                            const k = `${_kok}_${l}`;
                            if (k === forecastCacheKey) continue;
                            const c = cache.get(k);
                            if (c && c.dataQuality && c.dataQuality.satelliteSst === false) cache.del(k);
                        }
                    }
                }
            }
        })
        .catch(() => { /* sessiz: arka plan işi kullanıcıyı etkilemez */ });
}

async function _fetchSatelliteSSTBase(lat, lon, logUser = null, timeoutMs = 2000) {
    const latMin = (parseFloat(lat) - 0.05).toFixed(4);
    const latMax = (parseFloat(lat) + 0.05).toFixed(4);
    const lonMin = (parseFloat(lon) - 0.05).toFixed(4);
    const lonMax = (parseFloat(lon) + 0.05).toFixed(4);

    // Son 5 gün — bulutlu günlerde en son geçerli değeri al
    const now = new Date();
    const startDate = new Date(now);
    startDate.setDate(startDate.getDate() - 5);
    const start = startDate.toISOString().split('T')[0] + 'T00:00:00Z';

    // [2026-08-29] ÜÇ AYRI ŞEY BOZUKTU, ÜÇÜ DE BURADAYDI. Ölçülerek bulundu:
    // logdaki her [SST-SAT] satırı başarısızdı, tek bir başarı yoktu.
    //
    //  1) VERİ KÜMESİ EMEKLİYE AYRILMIŞ. Eski kimlik `nesdisVHNSQsstDaily`
    //     (SQ = Science Quality) artık yok; ERDDAP 404 "Currently unknown
    //     datasetID" dönüyor. Yerine gerçek zamanlı sürüm geçti:
    //     `nesdisVHNsstDaily`.
    //
    //  2) DEĞİŞKEN ADI DEĞİŞMİŞ. `sst` yerine `sea_surface_temperature`.
    //     Sütun sırası AYNI kaldı — [time, altitude, lat, lon, değer] — yani
    //     aşağıdaki r[4] okuması değişmiyor. Birim de hâlâ degree_C, dolayısıyla
    //     -2..40 süzgeci geçerli.
    //
    //  3) BİTİŞ TARİHİ VERİNİN ÖTESİNDEYDİ. Kod bitiş olarak BUGÜNÜ istiyordu
    //     ama uydu SST'si 1-2 gün gecikmeli geliyor; ERDDAP "stop is greater
    //     than the axis maximum" deyip 404 veriyordu. Yani doğru veri kümesiyle
    //     bile her sorgu başarısız olurdu. `(last)` her zaman mevcut en son
    //     kareyi seçiyor ve bu sorunu tamamen ortadan kaldırıyor.
    //
    // ZAMAN AŞIMINA DOKUNULMADI: sorun yavaşlık değildi. Satır içi çağrı bilerek
    // 2 sn (kullanıcıyı bekletmemek için) ve arka plan tazelemesi 12 sn ile aynı
    // veriyi tekrar deniyor — o tasarım zaten doğruydu, yalnız adres ölüydü.
    // [2026-10-22] KAYNAK ZİNCİRİ. VIIRS (nesdisVHNsstDaily) 14 Eki'de öldü: zaman
    // ekseni 2021-05-30'da bitiyor, her sorgu 404/503. Ölçüldü (22 Eki, 7 kıyı
    // noktası, ±0,05°, 10 gün) — sıra bu ölçümden:
    //   MUR   jplMURSST41      0,01° boşluksuz analiz · 10 günün 10'u · 48-121 px · OM'dan −0,1…−0,8
    //   MODIS erdMH1…NRTMasked 4 km, bulut boşluklu · 10 günün 3-7'si · 3-13 px
    //   OISST ncdcOisst21Nrt…  0,25° · 1-2 px · İzmir −1,3 / Antalya −1,5 — en kaba, en son
    // VIIRS yine BAŞTA: NOAA düzeltirse kendiliğinden geri gelir. Ölüyken zaman
    // yemesin diye her kaynağın kendi sigortası var (_sstSigorta). Toplam süre
    // yine timeoutMs ile sınırlı — zincir kullanıcıyı 2 sn'den fazla bekletmez.
    // Az pikselli kaba kaynak füzyonda zaten düşük ağırlık alır (sstBirlestir
    // piksel cezası), yani OISST'nin tek pikseli Open-Meteo'yu ezmez.
    const bitis = Date.now() + timeoutMs;
    for (const k of SST_KAYNAKLARI) {
        const kalan = bitis - Date.now();
        if (kalan < 300) break;
        const sg = _sstSigorta[k.ad];
        if (sg.ardisik >= SST_SIGORTA_ESIK && Date.now() < sg.acikBitis) continue;
        const sonuc = await _sstKaynaktanCek(k, start, latMin, latMax, lonMin, lonMax, kalan, logUser);
        if (sonuc) return sonuc;
    }
    return null;
}

/** Uydu SST kaynakları — sıra = öncelik. `alt`: boyutlarda altitude/zlev var. */
const SST_KAYNAKLARI = [
    { ad: 'VIIRS', id: 'nesdisVHNsstDaily',             degisken: 'sea_surface_temperature', alt: true },
    { ad: 'MUR',   id: 'jplMURSST41',                   degisken: 'analysed_sst',            alt: false },
    { ad: 'MODIS', id: 'erdMH1sstd1day_R2022NRTMasked', degisken: 'sstMasked',               alt: false },
    { ad: 'OISST', id: 'ncdcOisst21NrtAgg',             degisken: 'sst',                     alt: true },
];
/** Kaynak başına sigorta: art arda bu kadar başarısızlıktan sonra 30 dk atlanır. */
const SST_SIGORTA_ESIK = 3;
const SST_SIGORTA_MS = 30 * 60 * 1000;
const _sstSigorta = Object.fromEntries(SST_KAYNAKLARI.map(k => [k.ad, { ardisik: 0, acikBitis: 0 }]));

/**
 * Tek kaynaktan SST çek. Başarısızsa null — asla fırlatmaz.
 * "Başarısız" = ağ/HTTP hatası ya da veri kümesinin bize hiç cevap verememesi;
 * sağlıklı yanıtta geçerli piksel çıkmaması (bulut, kara) sigortayı ATTIRMAZ.
 */
async function _sstKaynaktanCek(k, start, latMin, latMax, lonMin, lonMax, timeoutMs, logUser) {
    const sg = _sstSigorta[k.ad];
    const u = logUser ? ` [${logUser}]` : '';
    const url = `https://coastwatch.pfeg.noaa.gov/erddap/griddap/${k.id}.json` +
        `?${k.degisken}[(${start}):(last)]${k.alt ? '[(0)]' : ''}[(${latMin}):(${latMax})][(${lonMin}):(${lonMax})]`;
    const hata = (neden) => {
        sg.ardisik++;
        if (sg.ardisik === SST_SIGORTA_ESIK) {
            sg.acikBitis = Date.now() + SST_SIGORTA_MS;
            _origConsoleLog(`[SST-SAT] ⚡ ${k.ad} SİGORTASI ATTI — art arda ${sg.ardisik} başarısız (${neden}); 30 dk atlanacak, sıradaki kaynak kullanılacak.`);
        } else if (sg.ardisik > SST_SIGORTA_ESIK) {
            sg.acikBitis = Date.now() + SST_SIGORTA_MS;   // deneme de başarısız → yeniden 30 dk
        }
        return null;
    };

    try {
        const res = await fetchWithTimeout(url, timeoutMs);
        // 404 "Your query produced no matching results" = sağlıklı sunucu, o pencerede veri yok
        // (bulut). Veri kümesi ölü ise (VIIRS: "axis maximum") de 404 gelir — ikisini ayırmak
        // için gövdeye bakılır.
        if (!res.ok) {
            const govde = await res.text().catch(() => '');
            if (res.status === 404 && /no matching results/i.test(govde) && !/axis maximum/i.test(govde)) {
                if (sg.ardisik >= SST_SIGORTA_ESIK) _origConsoleLog(`[SST-SAT] ✅ ${k.ad} SİGORTASI KAPANDI`);
                sg.ardisik = 0;
                return null;
            }
            return hata(`HTTP ${res.status}`);
        }
        const json = await res.json();
        if (!json?.table?.rows) return hata('boş yanıt');
        if (sg.ardisik >= SST_SIGORTA_ESIK) _origConsoleLog(`[SST-SAT] ✅ ${k.ad} SİGORTASI KAPANDI`);
        sg.ardisik = 0;

        // Değer sütunu adla bulunur: VIIRS/OISST'de altitude/zlev sütunu var, MUR/MODIS'te yok.
        const vi = json.table.columnNames.indexOf(k.degisken);
        if (vi < 0) return null;
        // Null olmayan değerleri filtrele, en son geçerli günü al
        const rows = json.table.rows
            .map(r => [r[0], 0, 0, 0, r[vi]])
            .filter(r => r[4] !== null && r[4] > -2 && r[4] < 40);
        if (rows.length === 0) return null;

        // En son tarihe göre sırala
        rows.sort((a, b) => new Date(b[0]) - new Date(a[0]));
        const latestDate = rows[0][0].split('T')[0];
        const latestRows = rows.filter(r => r[0].startsWith(latestDate));
        const values = latestRows.map(r => r[4]);
        const avg = values.reduce((a, b) => a + b, 0) / values.length;

        // [FÜZYON 2026-08-29] Ortalamanın YANINDA belirsizlik göstergeleri de
        // döndürülüyor. Eskiden yalnız `avg` dönüyordu ve 3 pikselli bir okuma
        // 26 pikselli bir okumayla AYNI muameleyi görüyordu.
        //
        // Ölçüldü (6 kıyı noktası, 2026-08-29): uydu ile Open-Meteo arasındaki
        // ortalama mutlak fark 1,17 °C, en büyüğü 3,44 °C — ve en büyük sapmalar
        // en az pikselli okumalarda. Az piksel yalnız gürültü değil, KİRLENME
        // işareti: bulut kenarı ve kara sızıntısı tam orada oluyor.
        //   Mersin  5 px → fark +0,04     Zonguldak 3 px → fark +3,44
        const sapma = values.length > 1
            ? Math.sqrt(values.reduce((a, b) => a + Math.pow(b - avg, 2), 0) / (values.length - 1))
            : 0;
        // Uydu kaç gün bayat — SST günler içinde değişir, eski kare az güvenilir.
        const gunFark = Math.max(0,
            Math.round((Date.now() - new Date(latestDate + 'T12:00:00Z').getTime()) / 86400000));

        console.log(`[SST-SAT]${u} ${k.ad} ${latestDate}: ${avg.toFixed(2)}°C (${values.length} piksel, sapma ${sapma.toFixed(2)}, ${gunFark} gün önce)`);
        // NESNE dönüyor, sayı değil. Tüketiciler `.deger` okuyor; null kontrolleri
        // aynen çalışıyor (null ya da nesne). `kaynak` yalnız log/teşhis içindir,
        // istemciye gitmez (yanıtta yalnız dataQuality.satelliteSst boolean'ı var).
        return { deger: parseFloat(avg.toFixed(2)), piksel: values.length, sapma, gunFark, kaynak: k.ad };
    } catch (e) {
        console.log(`[SST-SAT]${u} ${k.ad} fetch failed:`, e.message);
        return hata(e.message);
    }
}

// [2026-11-01] Dalga cezası kademeli: 1,5 m'de bir santimde %40 kayıp vardı (levrek 46,7→28,0).
// Metin eşikleri (calculateFishScore) değişmedi, yalnız çarpan sürekli.
function dalgaCarpani(wave) {
    const noktalar = [[1, 1], [1.5, 0.75], [2, 0.5], [2.5, 0.25], [3, 0.15]];
    if (wave <= 1) return 1;
    for (let i = 1; i < noktalar.length; i++) {
        const [x0, y0] = noktalar[i - 1];
        const [x1, y1] = noktalar[i];
        if (wave <= x1) return y0 + (y1 - y0) * (wave - x0) / (x1 - x0);
    }
    return 0.15;
}

// [2026-12-29] Rüzgâr, yağmur ve dalga periyodu çarpanları da kademeli. Eskiden basamaktı:
// levrek rüzgâr 25→26 km/sa'te 63→44, yağmur 5→5,1 mm'de 53→38, periyot 3→3,1 sn'de 53→63.
// Noktalar eski basamakların ORTASINDAN geçer (30 km/sa hâlâ ×0,70 · 40+ hâlâ ×0,20 · 3,5 mm
// hâlâ ×0,85 · 7,5 mm hâlâ ×0,60). Uyarı metinlerinin eşikleri DEĞİŞMEDİ (calculateFishScore).
/** [x, çarpan] noktaları arasında doğrusal geçiş; uçların dışında sabit. x artan sırada. */
function kademeliCarpan(x, noktalar) {
    if (!(x > noktalar[0][0])) return noktalar[0][1];
    for (let i = 1; i < noktalar.length; i++) {
        const [x0, y0] = noktalar[i - 1];
        const [x1, y1] = noktalar[i];
        if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
    return noktalar[noktalar.length - 1][1];
}
/** Rüzgâr (km/sa) → "olta atılabilir mi" çarpanı. Eski basamaklar: >25 ×0,7 · >35 ×0,35 · >40 ×0,2. */
function ruzgarCarpani(kmh) {
    return kademeliCarpan(kmh, [[20, 1], [30, 0.7], [35, 0.45], [40, 0.2]]);
}
/** Saatlik yağış (mm) çarpanı. Eski basamaklar: >2 ×0,85 · >5 ×0,6 · >10 ×0,4. */
function yagisCarpani(mm) {
    return kademeliCarpan(mm, [[1, 1], [3.5, 0.85], [7.5, 0.6], [12, 0.4]]);
}
/**
 * Dalga periyodu (sn) çarpanı. Kısa periyot cezası yalnız dalga varken anlamlıdır: eski dalga
 * eşiğinde (3 sn'de 0,3 m, 5 sn'de 0,5 m) başlar, 0,2 m sonra tam uygulanır. Eşiğin ALTINA
 * inmez: sakin denizde kıyı türlerine yeni ceza gelir, dip türleri öne geçerdi (ölçüldü).
 * Eski basamaklar: ≤3 ×0,85 · ≤5 ×0,92 · ≥8 ×1,04 · ≥10 ×1,08 (derin dip: ≤3 ×0,95 · ≥10 ×1,03).
 */
function periyotCarpani(sn, dalga, derinDip) {
    const m = derinDip
        ? kademeliCarpan(sn, [[2.5, 0.95], [3.5, 1], [9, 1], [11, 1.03]])
        : kademeliCarpan(sn, [[2.5, 0.85], [4, 0.92], [6, 1], [7, 1], [9, 1.04], [11, 1.08]]);
    if (m >= 1) return m;
    const esik = derinDip ? 0.5 : kademeliCarpan(sn, [[3, 0.3], [4, 0.5]]);
    const pay = Math.max(0, Math.min(1, (dalga - esik) / 0.2));
    return 1 - (1 - m) * pay;
}

/**
 * Hücre önbelleğindeki yanıt (0,01° ≈ 1,1 km) tıklanan nokta için de geçerli mi?
 * [2026-12-29] Eskiden kayıttaki derinlik tazeleniyor ama PUANLAR ilk tıklanan noktanınki
 * kalıyordu (Alanya: 20 m yazan nokta 2,5 m'nin listesini gösterdi). Uyuşmuyorsa analiz
 * yeniden hesaplanır; ham hava/deniz verisi aynı hücrede önbellekte olduğu için ucuzdur.
 * @param {object} kayit  önbellekteki ham yanıt
 * @param {number|null} ham  tıklanan noktanın batimetrisi (negatif = deniz, null = bilinmiyor)
 * @param {boolean|null} deniz  OpenStreetMap kıyısına göre nokta denizde mi (bkz. denizMi)
 */
function hucreKaydiGecerli(kayit, ham, deniz = null) {
    if (kayit.isLand && deniz === true) return false;             // karaya dokunanın kaydı denize gitmez
    if (typeof ham !== 'number' || !isFinite(ham)) return true;   // ölçüm yok → kayıt kullanılır
    if (ham >= 0) return true;                                    // kara: kaydırma sonucu hücrece paylaşılır
    if (kayit.isLand) return kayit.landReason !== 'CERTAIN_LAND'; // kara kaydı, deniz noktası
    if (kayit.snapInfo) return false;                             // kayıt karadan denize kaydırılmış nokta
    const onceki = kayit.depth ? kayit.depth.avg : null;
    if (typeof onceki !== 'number') return false;                 // derinliksiz hesaplanmış
    return Math.abs(Math.abs(ham) - onceki) <= Math.max(0.5, onceki * 0.15);
}
/** Aynı hücrede kumsal ile kayalık yan yana olabilir: kaydın dibi bu noktanınkiyle aynı mı? */
function hucreDipiAyni(kayit, lat, lon, ham) {
    if (typeof ham !== 'number' || !(ham < 0) || kayit.isLand || !dipKutuda(lat, lon)) return true;
    return (kayit.substrate || null) === dipBul(lat, lon, Math.abs(ham));
}

// ═══════════════════════════════════════════════════════════════════════════
// SIĞ SU DALGA FİZİĞİ — Shoaling Coefficient (Green's Law + dispersiyon)
// Balık skoru için etkin dalga yüksekliğini derinliğe göre düzeltir.
// Derin su (>100m): etki yok. Sığ suda dalga büyür ve sertleşir.
// wavePeriod [sn], depthM [m] → düzeltilmiş dalga yüksekliği [m]
// ═══════════════════════════════════════════════════════════════════════════
function applyShoaling(waveHeight, wavePeriod, depthM) {
    if (!waveHeight || waveHeight <= 0) return waveHeight;
    if (!wavePeriod || wavePeriod <= 0) return waveHeight;
    if (!depthM || depthM <= 0) return waveHeight;
    if (depthM < 0.5) return waveHeight;  // 50cm'den sığ sular: matematiksel patlamaları önlemek için ham dalgayı dön
    if (depthM >= 100) return waveHeight; // derin su — shoaling etkisi ihmal edilir

    const g = 9.81;
    const omega = (2 * Math.PI) / wavePeriod;

    // Dalgasayısı k için Newton çözümü — dispersiyon denklemi: ω² = gk·tanh(kd)
    // [2026-11-01] Eski sabit nokta yinelemesi sığ suda salınıyordu, katsayı %52'ye kadar düşük çıkıyordu.
    let k = (omega * omega) / g; // derin su başlangıç tahmini
    for (let i = 0; i < 8; i++) {
        const t = Math.tanh(k * depthM);
        k -= (g * k * t - omega * omega) / (g * (t + k * depthM * (1 - t * t)));
    }

    const kd = k * depthM;
    const sinh2kd = Math.sinh(2 * kd);
    // Grup hızı oranı: n = Cg / C = 0.5*(1 + 2kd/sinh(2kd))
    const n = 0.5 * (1 + (sinh2kd > 1e-6 ? (2 * kd / sinh2kd) : 1));
    const Cg_shallow = (omega / k) * n;            // grup hızı (sığ)
    const Cg_deep = g / (2 * omega);            // grup hızı (derin)

    // Shoaling katsayısı: Ks = sqrt(Cg_deep / Cg_shallow)
    const Ks = Math.sqrt(Cg_deep / Cg_shallow);
    const Ks_clamped = Math.max(0.7, Math.min(2.5, Ks)); // fiziksel sınır

    // [2026-11-01] Sığlaşma büyümesi kırılma sınırında (0,78·d) kesilir, ama açık deniz dalgasının
    // altına inilmez. min(H, 0,78·d) fırtınada sığ noktanın dalga cezasını kaldırıyordu (+23,5 puan)
    // ve yanlış sığ derinlikte (iskele) bu hata büyüyordu. Dalga cezası "olta atılabilir mi" sorusudur.
    const result = parseFloat(Math.min(waveHeight * Ks_clamped, Math.max(waveHeight, 0.78 * depthM)).toFixed(3));
    if (depthM < 20) {
        console.log(`[SHOALING] d=${depthM}m T=${wavePeriod}s H=${waveHeight}→${result}m (Ks=${Ks_clamped.toFixed(2)})`);
    }
    return result;
}


const FREE_DAILY_CLICKS = 2;    // Ücretsiz kullanıcı günde 2 tıklama (grace period sonrası)

// ── REKLAM ÖDÜLÜ İÇİN TAVAN PAYI ────────────────────────────────────────────
// SORUN: "Reklam izle → +1 hak" modülü ödülü YALNIZCA istemcide veriyor
// (MainActivity.showRewardedAd → post_trial_clicks sayacını 1 azaltır).
// Sunucunun bundan haberi olmuyor, bir sonraki analizde clickUsage sayacı
// FREE_DAILY_CLICKS'e dayanıp 403 dönüyor, istemci de 403 üzerine
// syncClickCounterToLimit() ile sayacı geri limite çekiyor. Sonuç: kullanıcı
// reklamı izliyor, "hakkın verildi" mesajını görüyor ve hemen ardından analiz
// yerine paywall görüyor. Reklam boşa izlenmiş oluyor.
//
// NEDEN SUNUCUDAN ÇÖZÜLEBİLİYOR: istemcinin kendi kapısı da 2'de duruyor
// (MainActivity.POST_TRIAL_DAILY_LIMIT). Reklam İZLEMEYEN kullanıcı o kapıyı
// hiç geçemediği için sunucuya 3. isteği ATAMIYOR. Dolayısıyla sunucu tavanını
// 1 artırmak, fazladan hakkı yalnızca sayacı reklamla düşmüş kullanıcıya verir;
// reklam izlemeyen hiç kimse bundan yararlanamaz.
//
// ⚠️ BU BİR ARA ÇÖZÜM. Doğrusu AdMob Server-Side Verification (SSV): ödülü
// AdMob doğrudan sunucuya bildirir. SSV, istemcide setUserId/customData
// gerektirdiği için APK ile gelecek. O gün bu payı KALDIRIN.
//
// Kapsam bilinçli olarak dar: yalnızca /api/forecast kotasında kullanılır.
// /api/fish-search, /api/use-click ve /api/subscription-status'in raporladığı
// clickLimit değeri FREE_DAILY_CLICKS olarak KALIR — istemcinin kendi kapısı
// da 2 olduğu için kullanıcıya gösterilen sayı tutarlı kalsın.
// ÜRÜN KURALI: süresi dolmuş kullanıcı günde 2 ücretsiz analiz yapar. Sonrasında
// izlediği HER reklam 1 hak daha kazandırır ve reklam sayısı sınırsızdır. Ertesi
// gün sayaç sıfırlanır, yine 2 ücretsiz + reklam başına 1.
//
// Aşağıdaki sayı bu kuralın parçası DEĞİL; yalnızca bir KÖTÜYE KULLANIM FRENİ.
// Sunucu "kaç reklam izlendi" bilgisine sahip olmadığı için ürün kuralını birebir
// uygulayamıyor; yapabildiği tek şey günlük bir üst sınır koymak. 20 seçildi çünkü
// gerçek bir kullanıcı bir günde 20 ödüllü reklam izlemez (~10 dakika kesintisiz
// video) ve AdMob'un kendi frekans sınırlaması zaten çok daha önce devreye girer.
// Yani meşru kullanıcı bu tavana ASLA çarpmaz; tavan sadece elle hazırlanmış API
// çağrılarıyla kota yağmalanmasını engeller.
//
// Kötüye kullanım riski düşük: clickUsage sayacı Firestore'da uid'ye bağlı, yani
// uygulama verisini silmek onu SIFIRLAMIYOR. İstemci kapısı da 2'de durduğu için
// normal akışta bu payı kullanmanın tek yolu gerçekten reklam izlemek.
//
// ⚠️ ARA ÇÖZÜM. Doğrusu AdMob Server-Side Verification: ödülü AdMob doğrudan
// sunucuya bildirir, o zaman hak reklam BAŞINA verilir ve tavana gerek kalmaz.
// SSV istemcide setUserId/customData gerektirdiği için APK ile gelecek.
const AD_REWARD_HEADROOM = 20;
const FREE_DAILY_SCANS = 1;     // Ücretsiz kullanıcı günde 1 tarama
const GRACE_PERIOD_DAYS = 14;       // ESKİ kayıtlar — DEĞİŞTİRİLMEDİ
const GRACE_PERIOD_DAYS_NEW = 7;    // Kesim tarihinden SONRA açılan hesaplar

// Kesim tarihi. Boşsa özellik KAPALI: herkes eski 14 günü alır, yani bu deploy
// tek başına canlıdaki hiçbir kullanıcıyı etkilemez. Yeni APK yayınlandıktan
// sonra Render → Environment'ta kurulur:  TRIAL_SHORT_FROM=2026-08-20
// Bozuk/anlamsız değer verilirse de KAPALI kalır — yanlış tarihle kimsenin
// denemesi yarıda kesilmesin diye fail-closed.
const TRIAL_SHORT_FROM = (() => {
    const raw = (process.env.TRIAL_SHORT_FROM || '').trim();
    // Boş/kurulmamış = özellik KAPALI. Açılış logunda açıkça söyleniyor ki
    // operatör "değişkeni yazdım, tuttu mu?" sorusunu log'dan cevaplayabilsin.
    if (!raw) {
        acilisLog('ok', 'Deneme süresi', GRACE_PERIOD_DAYS
            + ' gün (TRIAL_SHORT_FROM kurulu değil — kısaltma KAPALI)');
        return null;
    }
    // BİÇİM ZORUNLU: YYYY-MM-DD (isteğe bağlı saat). Testte yakalandı —
    // Date.parse('7') GEÇERLİ bir tarih döndürüyor (geçmişte). "7 gün" sanıp
    // env'e 7 yazan biri kesimi geçmişe kurar ve HERKESİN denemesini geriye
    // dönük 7'ye düşürürdü. Serbest tarih ayrıştırmasına güvenilmez.
    if (!/^\d{4}-\d{2}-\d{2}([T ].*)?$/.test(raw)) {
        acilisLog('uyari', 'Deneme süresi', 'TRIAL_SHORT_FROM biçimi YYYY-MM-DD olmalı — yok sayıldı, 14 gün kalıyor: ' + raw);
        return null;
    }
    const t = Date.parse(raw);
    if (isNaN(t)) { acilisLog('uyari', 'Deneme süresi', 'TRIAL_SHORT_FROM okunamadı, 14 gün kalıyor: ' + raw); return null; }
    // Uygulama 2026'da yayında; daha eski bir kesim yazım hatasıdır ve mevcut
    // kullanıcıların denemesini toptan keser. Kabul etme.
    if (t < Date.parse('2026-01-01')) {
        acilisLog('uyari', 'Deneme süresi', 'TRIAL_SHORT_FROM 2026 öncesi — yazım hatası sayıldı, 14 gün kalıyor: ' + raw);
        return null;
    }
    const g = new Date(t).toISOString().split('T')[0];
    acilisLog('ok', 'Deneme süresi', 'kesim ' + g + ' — sonra açılan hesap '
        + GRACE_PERIOD_DAYS_NEW + ' gün, önce açılan ' + GRACE_PERIOD_DAYS + ' gün'
        + (t > Date.now() ? ' (kesim henüz GELMEDİ, şu an herkes ' + GRACE_PERIOD_DAYS + ' gün)' : ''));
    return t;
})();

// Bu hesap kaç günlük deneme alır? Hesabın OLUŞTURULMA anına bakılır —
// "şu an"a değil. Böylece kesim tarihinden önce kayıt olmuş biri, kesim
// geçtikten sonra da 14 gününü tamamlar; kimsenin elinden bir şey alınmaz.
function graceGunSayisi(createdAtMs) {
    if (TRIAL_SHORT_FROM === null) return GRACE_PERIOD_DAYS;
    if (typeof createdAtMs !== 'number' || !isFinite(createdAtMs)) return GRACE_PERIOD_DAYS;
    return createdAtMs >= TRIAL_SHORT_FROM ? GRACE_PERIOD_DAYS_NEW : GRACE_PERIOD_DAYS;
}

// ŞU AN kayıt olacak birinin alacağı süre — ödeme duvarındaki metin için
// ("%d gün ücretsiz dene"). Henüz hesabı olmayan/PRO olan kullanıcıda
// graceGunSayisi çağrılamadığı için ayrı duruyor.
function yeniKayitGraceGun() {
    return (TRIAL_SHORT_FROM !== null && Date.now() >= TRIAL_SHORT_FROM)
        ? GRACE_PERIOD_DAYS_NEW : GRACE_PERIOD_DAYS;
}
const VALID_SUBSCRIPTIONS = ['meraloji_pro_monthly', 'meraloji_pro_yearly'];

// ── GERİ DÖNÜŞ ("COMEBACK") DENEMESİ ─────────────────────────────────────
// 14 günlük denemesi DOLMUŞ kullanıcıya, yeni sürüm yenilikleri (canlı
// simülasyonlar) tanıtılırken TEK SEFERLİK 3 günlük tam erişim.
//
// GÜVENCE 1 — Gerçek PRO aboneler etkilenmez: aşağıdaki tüm mantık
//   `!req.isPremium` koşuluna bağlıdır. PRO kullanıcı bu bloğa hiç girmez;
//   ne Firestore okuması ne yazması yapılır, aboneliğine dokunulmaz.
//   Kod hiçbir yerde `isPremium`'u DEĞİŞTİRMEZ, yalnızca `isGracePeriod`
//   EKLER — yani erişim asla geri alınmaz, sadece geçici olarak açılır.
// GÜVENCE 2 — Kampanya bitince kimse etkilenmez: cutoff yalnızca YENİ damga
//   yazılmasını durdurur. Damgası olan kendi 72 saatini tamamlar, PRO'lar ve
//   deneme süresi devam edenler her iki durumda da tamamen kapsam dışıdır.
const COMEBACK_TRIAL_MS = 3 * 24 * 60 * 60 * 1000;   // 72 saat — kullanıcı başına süre
// Kampanya penceresi ("kim hak kazanır"), 3 günlük sürenin kendisi değil.
// Render'da COMEBACK_CAMPAIGN_END=2026-09-15 gibi bir env ile ezilebilir.
const COMEBACK_CAMPAIGN_END = Date.parse(process.env.COMEBACK_CAMPAIGN_END || '2026-08-27T00:00:00Z');
if (Number.isNaN(COMEBACK_CAMPAIGN_END)) {
    // Bozuk env → kampanya KAPALI sayılır (fail-safe: kimseye yeni damga yazılmaz).
    acilisLog('uyari', 'Geri dönüş kampanyası', 'COMEBACK_CAMPAIGN_END geçersiz — kampanya KAPALI');
} else {
    acilisLog('ok', 'Geri dönüş kampanyası', `bitiş ${new Date(COMEBACK_CAMPAIGN_END).toISOString()}`
        + (COMEBACK_CAMPAIGN_END < Date.now() ? ' (SÜRESİ DOLMUŞ — yeni damga yok)' : ''));
}

// ── KAMPANYA KİMLİĞİ [2026-09-03] ────────────────────────────────────────
// Damga eskiden "bu kullanıcı hediyesini aldı" diyordu ve KALICIYDI: bir kez
// damgalanan bir daha hiçbir kampanyaya giremiyordu. Artık damga bir
// KAMPANYAYA ait — kimlik değişince kullanıcı yeniden hak kazanır.
//
// BOŞSA ESKİ DAVRANIŞ: env girilmediği sürece hiçbir damga sıfırlanmaz,
// kod bu değişiklikten öncekiyle birebir aynı çalışır. Yeniden hak verme
// bilinçli bir jesttir, deploy'un yan etkisi değil.
//
// Değeri kısa ve sıralanabilir tut: "2026-09", "2026-09-av-gunlugu" gibi.
// Aynı değeri ikinci kez kullanma — o kampanyada damgalananlar tekrar
// hak kazanmaz.
const COMEBACK_CAMPAIGN_ID = String(process.env.COMEBACK_CAMPAIGN_ID || '').trim();
if (COMEBACK_CAMPAIGN_ID) {
    acilisLog('ok', 'Geri dönüş kimliği', `${COMEBACK_CAMPAIGN_ID} (başka kampanyanın damgası yeniden hak kazandırır)`);
} else {
    acilisLog('ok', 'Geri dönüş kimliği', 'YOK — damga tek seferlik (eski davranış)');
}

// Firebase Auth createdAt cache — her kullanıcı için 24 saat cache'le
const userCreationCache = new NodeCache({ stdTTL: 86400 });
const subscriptionCache = new NodeCache({ stdTTL: 180 }); // 3 dakika TTL
// Comeback damgası değişmez bir değerdir → uzun cache güvenli. Süre kontrolü
// zaman bazlı yapıldığı için cache bayatlamaz (damga sabit, saat ilerler).
const comebackTrialCache = new NodeCache({ stdTTL: 86400 });
// Kişiye özel hediye bitişi (ms; 0 = yok). 10 dk — yönetim sayfası hediye
// verince ilgili uid'yi bu önbellekten SİLER, değişiklik anında geçerli olur.
const hediyeCache = new NodeCache({ stdTTL: 600 });

// ── ANONİM TEASER KOTASI (anonFree) ──────────────────────────────────────
// Giriş yapmamış kullanıcının günün ilk analizinde tam veri görmesi BİLİNÇLİ
// bir teaser (istemci: MainActivity.checkClickLimit → mIsAnonFreeTrial). Ama
// kontrol yalnız SharedPreferences'ta olduğu için API'ye doğrudan vuran biri
// &anonFree=true ile SINIRSIZ tam PRO verisi çekebiliyordu — kota uid'ye bağlı,
// token'sız istekte uid yok. 2026-07-30 log analizi: 330 analizin 65'i (%20)
// token'sız geliyordu.
//
// Kalıcı çözüm Firebase Anonymous Auth (her istemciye gerçek uid). O gelene
// kadar IP başına günlük tavan: toplu veri çekmeyi ekonomik olmaktan çıkarır.
// 30 seçildi çünkü operatör CGNAT'i arkasında tek IP'de çok sayıda GERÇEK
// kullanıcı olabilir; istemci zaten kişi başı 1/gün verdiğinden meşru kullanıcı
// bu tavana asla çarpmaz. Aşan olursa log satırından görüp sıkabiliriz.
//
// ⚠️ DİKKAT — FAVORİ SKORLARI DA BU YOLU KULLANIYOR. MainActivity:5365
// `analyzeAnon(lat, lon, lang, true)` çağırıyor: GİRİŞ YAPMIŞ bir kullanıcının
// favori listesi açıldığında bile istekler token'sız + anonFree=true gidiyor
// (favori başına 1 istek, istemcide 30 dk cache). Yani bu kotayı anonimler
// kadar PRO kullanıcılar da tüketebilir.
// Kırılma YOK, çünkü applySanitization (server.js:4085) `instant.score` alanına
// DOKUNMUYOR — yalnız oxygen/upwelling/clarity/salinity/pressure/current sıfırlanır.
// MainActivity:5368 tam olarak `instant.score` okuduğu için tavana takılan favori
// isteği de doğru skoru döndürür. Tavanın tek etkisi: anonim teaser'ın o gün
// o IP'de tam veri yerine ücretsiz seviye veri görmesi.
// Bu bağı bozmadan önce iki tarafı da oku (favori akışı + applySanitization).
const anonFreeIpCache = new NodeCache({ stdTTL: 86400 });
//
// [2026-08-30] 30 → 100, GEÇİCİ KÖPRÜ. 4.5.1 (48) yayına girince 30'a dönecek.
//
// NEDEN: yukarıdaki ⚠ uyarısının canlı karşılığı 30 Ağustos logunda görüldü —
// PRO abonenin favori listesi tavanı yiyordu:
//
//   13:49:10  [VERIFY] ✅ ...PRO dogrulandi
//   13:49:28  [ANON-FREE] ⚠️ 176.220.56.112 tavani asti (30/30)
//   13:49:28  🔍 ANALİZ 41.6425,35.4976   94 ms   (anonim)
//   13:49:29  🔍 ANALİZ 41.6840,35.4125   19 ms   (anonim)   ← 1,2 sn'de dort
//   13:49:39  🔍 ANALİZ 41.6840,35.4125   38 ms   [💎 PRO]   ← ayni koordinat
//
// Düzeltmesi istemcide (c175b31, favoriler artık kimlik doğrulamalı çağrı
// kullanıyor) ve 4.5.1'de hazır ama YAYINDA DEĞİL. Yayına kadar tavan meşru
// trafikten besleniyor.
//
// NEDEN 100: favori önbelleği 30 dk (MainActivity:8280) ve favori sayısında
// sınır yok → favori başına saatte 2 istek. Ölçüm: 10 favorili bir kullanıcı
// listeyi günde 3-4 kez açtığında ~40 istek üretiyor, yani 30'u aşıyor.
// 60 bunu karşılardı; 100 sahibin kararı — ağır favorili kullanıcıya ve
// CGNAT arkasındaki birden çok gerçek kullanıcıya pay bırakmak için.
//
// KÖTÜYE KULLANIM PAYI: tavan zaten bir duvar değil, hız kesici — IP havuzu
// döndüren biri 30'da da 100'de de aşar. 100, tek IP'den günlük tam-veri
// çekimini üçe katlıyor; bir haftalık köprü için kabul edildi. Günde ~300
// analiz yapılan bir sistemde tek IP'den 100 istek logda göze çarpar.
//
// ESKİ KULLANICIYA ETKİSİ YOK — bu bir GEVŞETME. Kimse hak kaybetmiyor,
// yeni alan gönderilmiyor, istemci değişmiyor. Tavana çarpan zaten hata
// almıyordu (sanitize veri alıyordu), şimdi daha geç çarpacak.
//
// ⚠ GERİ ALMA: 4.5.1 yayıldıktan sonra logda [ANON-FREE] satırlarının
// seyrekleşmesini izle. Seyrekleştiyse bu sayı 30'a döner — kötüye kullanıma
// karşı asıl gerekçe hâlâ geçerli. Seyrekleşmediyse gerçek kötüye kullanım
// var demektir, o zaman ayrı bakılır.
//
// [2026-12-28] 100 → 30, sahip onayı. 4.5.1 ve sonrası favorilerde kimlik
// doğrulamalı çağrı kullanıyor; köprüye gerek kalmadı.
const ANON_FREE_IP_DAILY_MAX = 30;

// ── TEKRAR DENEMESİ HAKKI (source=retry) ─────────────────────────────────
// [2026-08-22 açık · 2026-08-23 kapatıldı]
//
// AÇIK NEYDİ: `source` bir QUERY PARAMETRESİ, yani tamamen istemcinin yazdığı
// bir değer. Sunucu onu doğrulamadan "bu isteği sayma" emri olarak kabul
// ediyordu. Sonuç:
//     /api/forecast?lat=..&lon=..&anonFree=true&source=retry
// Bu URL ile HESAPSIZ biri sınırsız TAM PRO verisi çekebiliyordu: kota kapısı
// atlanıyor, anonim IP sayacı hiç artmıyor, tavan hiç dolmuyordu.
//
// ÇÖZÜM: hakkı artık SUNUCU veriyor. Kotaya sayılan bir yanıt eksik veri
// bildirdiğinde (dataQuality) o kimlik+hücre için 3 adet, 60 saniyelik hak
// açılır. `source=retry` yalnız o hak varken muaftır; hak yoksa NORMAL
// TIKLAMA sayılır.
//
// MEŞRU KULLANICI ETKİLENMEZ — istemcinin zinciri (MainActivity, [4.9]):
// aynı hücre için 3 sn / 5 sn / 10 sn sonra en fazla 3 deneme. En geç 10.
// saniyede biter, hak 60 saniye yaşar: 6 kat pay. Adet de birebir 3.
//
// RETRY YANITLARI HAKKI YENİDEN AÇMAZ (`retryHakkiAc` yalnız isRetry=false
// yolunda çağrılır). Açsaydı saldırgan sonsuz döngü kurardı: her retry bir
// sonrakinin hakkını doğururdu.
//
// SALDIRGAN İÇİN KALAN PAY: 3 bedava retry almak için önce 1 tane kotaya
// sayılan istek harcaması gerekir — sınırsız değil, 3 kat çarpan, üstelik
// yalnız veri gerçekten eksikken.
//
// PRO ABONELER: kota kapısı `!req.isPremium && !req.isGracePeriod` koşuluna
// bağlı, yani PRO ve deneme süresindekiler bu yolun HİÇBİRİNE girmez. Onlar
// için hiçbir şey değişmez.
const RETRY_HAK_ADET = 3;
const RETRY_HAK_MS   = 60 * 1000;
const retryHakCache  = new NodeCache({ stdTTL: 120, checkperiod: 60 });

const _retryAnahtar = (kimlik, hucre) => `rh_${kimlik}_${hucre}`;

/**
 * Kotaya sayılan bir yanıt eksik veri bildiriyorsa hak açar.
 * İstemcinin zinciri `satelliteSst` VEYA `chlorophyll` false olduğunda
 * kuruluyor (bkz. DataQuality.eksikVarMi) — ikisine de bakılır. Yalnız SST'ye
 * bakılsaydı klorofilin eksik olduğu noktalarda denemeler kotadan düşerdi.
 */
function retryHakkiAc(kimlik, hucre, data) {
    if (!kimlik || !hucre || !data) return;
    const dq = data.dataQuality;
    if (!dq) return;
    if (dq.satelliteSst !== false && dq.chlorophyll !== false) return;   // eksik yok
    retryHakCache.set(_retryAnahtar(kimlik, hucre),
                      { kalan: RETRY_HAK_ADET, biter: Date.now() + RETRY_HAK_MS });
}

/** Hak varsa BİR adet tüketir ve true döner. Yoksa false — istek sayılır. */
function retryHakkiTuket(kimlik, hucre) {
    if (!kimlik || !hucre) return false;
    const k = _retryAnahtar(kimlik, hucre);
    const h = retryHakCache.get(k);
    if (!h || typeof h.kalan !== 'number' || h.kalan <= 0 || Date.now() > h.biter) return false;
    const kalan = h.kalan - 1;
    if (kalan <= 0) {
        retryHakCache.del(k);
    } else {
        // TTL'i UZATMA: pencere ilk yanıtta başladı, tüketim onu ötelememeli.
        const kalanSn = Math.max(1, Math.ceil((h.biter - Date.now()) / 1000));
        retryHakCache.set(k, { kalan, biter: h.biter }, kalanSn);
    }
    return true;
}

// ── GELİŞTİRİCİ BYPASS LİSTESİ ───────────────────────────────────────────
const DEVELOPER_UIDS = ['zhCzPS20wneS2njZKVGFAwOvc5m2'];

async function verifyAuth(req, res, next) {
    // Comeback bayrağı tek yerde başlatılır — aşağıdaki erken return'lerin
    // (dev bypass, token yok, admin yok, token geçersiz) hepsi bunu kapsar.
    req.isComebackTrial = false;
    // [GÜVENLİK - K1] Eski hali: ?bypassAuth=true diyen HERKES tam PRO oluyordu (token'sız).
    // Artık bypass yalnızca DEV_BYPASS_SECRET env değişkeni ayarlıysa VE istek o gizli
    // değeri gönderiyorsa çalışır. Env yoksa bypass tamamen kapalıdır. Gerçek kullanıcılar
    // bu parametreyi hiç kullanmadığından geriye dönük etkisi yoktur; geliştirici testi
    // için Render'a DEV_BYPASS_SECRET=<uzun rastgele değer> eklenmesi yeterlidir.
    if (process.env.DEV_BYPASS_SECRET &&
        req.query.bypassAuth === process.env.DEV_BYPASS_SECRET) {
        req.user = { uid: DEVELOPER_UIDS[0] };
        // Yönetim uçları bypass ile ÇALIŞMAZ (anahtar adres satırında dolaşır);
        // yalnız gerçek Google girişi. Bkz. /api/yonetim/*.
        req.devBypass = true;
        req.isPremium = true;
        req.isGracePeriod = false;
        req.graceDaysLeft = 0;
        return next();
    }
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        req.user = null;
        req.isPremium = false;
        req.isGracePeriod = false;
        req.graceDaysLeft = 0;
        return next();
    }

    const token = authHeader.split('Bearer ')[1];

    // [Bypass] Admin SDK yüklenememişse (local ortam) ama token varsa
    if (!admin && (!process.env.PORT || req.hostname === 'localhost')) {
        try {
            const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString());
            const uid = payload.user_id || payload.sub || payload.uid;
            if (DEVELOPER_UIDS.includes(uid)) {
                req.user = { ...payload, uid };
                req.isPremium = true;
                req.isGracePeriod = false;
                req.graceDaysLeft = 0;
                console.log(`[LOCAL-BYPASS] 🔓 Dev access granted: ${uid}`);
                return next();
            }
        } catch (e) {
            console.log('[LOCAL-BYPASS] Token decode failed');
        }
    }

    if (!admin) {
        req.user = null;
        req.isPremium = false;
        req.isGracePeriod = false;
        req.graceDaysLeft = 0;
        return next();
    }

    try {
        const decoded = await admin.auth().verifyIdToken(token);
        req.user = decoded;
        req.isPremium = false;
        req.isGracePeriod = false;
        req.graceDaysLeft = 0;

        // Bypass check: Admin SDK aktif olsa bile geliştirici ise direkt premium yap
        if (DEVELOPER_UIDS.includes(decoded.uid)) {
            req.isPremium = true;
            return next();
        }

        if (decoded.email === 'roadrush35@gmail.com') {
            req.isPremium = false;
            req.isGracePeriod = false;
            req.graceDaysLeft = 0;
            return next();
        }

        if (db) {
            // Abonelik kontrol — 3 dakika cache
            let isPremiumCached = subscriptionCache.get(decoded.uid);
            if (isPremiumCached === undefined) {
                isPremiumCached = false;
                // [DÜZELTME - KRİTİK] Abonelik verisi iki farklı koleksiyona yazılıyor
                // (/api/verify-subscription: hem 'subscriptions/{uid}' hem 'users/{uid}'
                // — ikincisi "native app uyumluluğu" için sonradan eklenmiş) ama bu kontrol
                // yalnızca 'subscriptions' koleksiyonunu okuyordu; 'users/{uid}.isPro' hiç
                // kontrol edilmiyordu. Gerçek ödeme yapan aboneler 'users' dokümanında
                // isPro:true olsa bile 'subscriptions' kaydı eksik/senkron değilse ücretsiz
                // kullanıcı sayılıyor, sanitizasyon (applySanitization) dalına düşüp veri/
                // özellik kaybı yaşıyordu. Artık her iki kaynak da kontrol ediliyor;
                // herhangi biri geçerli aboneliği gösteriyorsa premium kabul edilir.
                const [subDoc, userDoc] = await Promise.all([
                    db.collection('subscriptions').doc(decoded.uid).get(),
                    db.collection('users').doc(decoded.uid).get()
                ]);
                if (subDoc.exists) {
                    const sub = subDoc.data();
                    if (sub.status === 'active' && sub.expiresAt > Date.now()) {
                        isPremiumCached = true;
                    } else if (sub.status === 'active'
                               && typeof sub.expiresAt === 'number'
                               && sub.expiresAt <= Date.now()) {
                        // [1.2] Süresi dolmuş abonelik Firestore'da "active" kalıyordu;
                        // panelde bitmiş abonelik aktif görünüyordu. Burada düzeltiliyor.
                        //
                        // ERİŞİMİ DEĞİŞTİRMEZ: hem bu kontrol (yukarıdaki if) hem istemci
                        // (MainActivity: "active".equals(status) && expiresAt > now) İKİ
                        // koşulu birden arıyor. Buraya yalnızca expiresAt zaten geçmişken
                        // giriliyor, yani o dal çoktan false. status'ü "expired" yapmak
                        // sonucu değiştiremez.
                        //
                        // expiresAt SAYI DEĞİLSE dokunulmuyor: eksik/null bir alanda
                        // "undefined <= now" ile karar vermek, bilmediğimiz bir şeyi
                        // bilir gibi davranmak olurdu. Bilinmiyorsa kayıt olduğu gibi kalır.
                        //
                        // Bir kez yazılır (sonraki okumada status artık "active" değil),
                        // await EDİLMEZ ve hatası yutulur — auth yolu bu yazımdan dolayı
                        // ne yavaşlar ne de kırılır. Yenileme olursa /api/verify-subscription
                        // status'ü tekrar "active" yapar.
                        db.collection('subscriptions').doc(decoded.uid)
                            .set({ status: 'expired' }, { merge: true })
                            .then(() => console.log(`[SUB] ${decoded.uid} aboneliği süresi dolmuş olarak işaretlendi (expiresAt: ${new Date(sub.expiresAt).toISOString()})`))
                            .catch(e => console.log('[SUB] expired işaretlenemedi:', e.message));
                    }
                }
                if (!isPremiumCached && userDoc.exists) {
                    const u = userDoc.data();
                    if (u.isPro === true && (!u.proExpiresAt || u.proExpiresAt > Date.now())) {
                        isPremiumCached = true;
                    }
                }
                subscriptionCache.set(decoded.uid, isPremiumCached);
            }
            req.isPremium = isPremiumCached;
        }

        // Grace period: PRO değilse, Firebase Auth hesap oluşturma tarihine bak
        // accountAgeKnown: hesap yaşı GERÇEKTEN öğrenilebildi mi? Comeback damgası
        // yalnızca bu doğrulanmışken yazılır — Firebase okuması hata verirse yeni
        // bir kullanıcı yanlışlıkla "denemesi dolmuş" sanılıp damgalanmasın.
        let accountAgeKnown = false;
        if (!req.isPremium && admin) {
            try {
                let createdAt = userCreationCache.get(decoded.uid);
                if (createdAt === undefined) {
                    const userRecord = await admin.auth().getUser(decoded.uid);
                    createdAt = new Date(userRecord.metadata.creationTime).getTime();
                    userCreationCache.set(decoded.uid, createdAt);
                }
                // [DENEME 7 GÜN] Süre artık hesabın açılma tarihine göre seçiliyor.
                const graceGun = graceGunSayisi(createdAt);
                req.trialDays = graceGun;              // istemci metni bunu kullanır
                const gracePeriodMs = graceGun * 24 * 60 * 60 * 1000;
                const elapsed = Date.now() - createdAt;
                accountAgeKnown = true;
                if (elapsed < gracePeriodMs) {
                    req.isGracePeriod = true;
                    req.graceDaysLeft = Math.max(0, Math.ceil((gracePeriodMs - elapsed) / 86400000));
                }
            } catch (e) {
                console.log('[AUTH-MW] Grace period check failed:', e.message);
            }
        }

        // ── KİŞİYE ÖZEL HEDİYE [2026-10-24] ─────────────────────────────────
        // Sahip, Play'de 5 yıldız veren ve denemesi bitmiş kullanıcıya elle gün
        // veriyordu — Firebase Auth hesabını SİLİP yeniden kaydettirerek. Bu
        // kullanıcının favori/günlük/notlarını yeni uid'den görünmez kılıyor ve
        // sayaçları iki kez sayıyordu. Artık /yonetim sayfası `hediyeler/{uid}`
        // belgesine bitiş yazar; burada okunur.
        //
        // NEDEN AYRI KOLEKSİYON: users/{uid} belgesine istemci yazabiliyor
        // (yalnız birkaç alan korunuyor). `hediyeler` için kural yok → istemci
        // ne okur ne yazar; yalnız Admin SDK. Kendine hediye yazmak imkânsız.
        //
        // Deneme gibi davranır (isGracePeriod) — gerçek abone SAYILMAZ, abone
        // raporları bozulmaz. Geri dönüş denemesinden ÖNCE: hediyesi olan
        // kullanıcı kampanya hakkını boşa yakmasın.
        if (!req.isPremium && !req.isGracePeriod && db) {
            try {
                let hBitis = hediyeCache.get(decoded.uid);
                if (hBitis === undefined) {
                    const hd = await db.collection('hediyeler').doc(decoded.uid).get();
                    const v = hd.exists ? hd.data().bitis : null;
                    hBitis = (typeof v === 'number' && isFinite(v)) ? v : 0;
                    hediyeCache.set(decoded.uid, hBitis);
                }
                if (hBitis > Date.now()) {
                    req.isGracePeriod = true;
                    req.isGift = true;
                    req.giftEndsAt = hBitis;
                    req.graceDaysLeft = Math.max(1, Math.ceil((hBitis - Date.now()) / 86400000));
                }
            } catch (e) {
                // Hediye okunamazsa isteği reddetme — kullanıcı normal moduna düşer.
                console.log('[HEDIYE] kontrol başarısız:', e.message);
            }
        }

        // ── GERİ DÖNÜŞ DENEMESİ (bkz. COMEBACK_TRIAL_MS tanımı) ──────────────
        // Koşul zinciri bilinçli olarak dar: PRO DEĞİL + 14 günlük denemesi
        // DOLMUŞ + giriş yapmış kullanıcı.
        //   • PRO abone     → `!req.isPremium` ile elenir, bloğa hiç girmez.
        //   • Denemesi süren → `!req.isGracePeriod` ile elenir, dokunulmaz.
        //   • Anonim         → decoded yok, zaten bu try bloğuna giremez.
        //
        // [DÜZELTME 2026-07-31] `accountAgeKnown` buradan ALINDI, aşağıda yalnızca
        // YENİ DAMGA YAZMA dalına taşındı. Eskiden blok komple bu bayrağa bağlıydı;
        // `admin.auth().getUser()` geçici bir hata verdiğinde (bkz. yukarıdaki catch)
        // bayrak false kalıyor ve HEDİYESİ ZATEN AKTİF olan kullanıcı da bloğa
        // giremiyordu → o istekte "süresi dolmuş" muamelesi görüp 3 günlük hakkını
        // kaybediyordu. Canlıda 2026-07-30'da sık sık yaşandı.
        // Ayrım şu: hesap yaşını doğrulayamıyorsak YENİ damga basmayız (yeni bir
        // kullanıcıyı yanlışlıkla "dolmuş" sanma riski), ama VAR OLAN damgayı okuyup
        // onurlandırmak için hesap yaşını bilmeye gerek yok — damganın kendisi zaten
        // kullanıcının o gün hak kazandığının kanıtı.
        if (!req.isPremium && !req.isGracePeriod && db) {
            try {
                const uid = decoded.uid;
                // Damga YALNIZCA gerçek analiz isteğinde yazılır. Aksi halde
                // uygulama açılışındaki /api/subscription-status çağrısı 72 saati
                // başlatır ve kullanıcı hiçbir yeniliği görmeden süresi yanar.
                const isAnalysisRequest = req.originalUrl.startsWith('/api/forecast');
                // Anahtara kampanya kimliği giriyor: yalnız uid olsaydı kimlik
                // değiştiğinde eski damga 24 saat cache'ten gelir ve değişiklik
                // "çalışmıyor" görünürdü.
                const cbCacheKey = `${uid}_${COMEBACK_CAMPAIGN_ID}`;
                let stamp = comebackTrialCache.get(cbCacheKey);

                // 1) Damgayı öğren (cache boşsa Firestore'dan oku)
                if (stamp === undefined) {
                    const cbDoc = await db.collection('users').doc(uid).get();
                    const raw = cbDoc.exists ? cbDoc.data().comebackTrialStart : null;
                    const rawKampanya = cbDoc.exists ? (cbDoc.data().comebackTrialCampaign || '') : '';
                    // [GÜVENLİK] GELECEK tarihli damga geçersiz sayılır (0'a düşürülür).
                    // Aksi halde damga geleceğe yazılırsa `Date.now() - stamp` NEGATİF olur,
                    // negatif her zaman 72 saatten küçüktür → kalıcı bedava PRO. Asıl koruma
                    // firestore_rules.txt'te (istemci bu alana yazamaz); bu ikinci katman,
                    // kural deploy'u gecikse veya ileride gevşetilse bile açığı kapatır.
                    stamp = (typeof raw === 'number' && raw > 0 && raw <= Date.now()) ? raw : 0;

                    // BAŞKA KAMPANYANIN DAMGASI → yeniden hak kazanır.
                    // `eskiHediyeBitti` koşulu ŞART: hâlâ 72 saatinin içinde olan
                    // birini sıfırlarsak, analiz yapana kadar erişimi kesilir.
                    // Süresi dolmuş damga sıfırlanır, kullanıcı ilk analizinde
                    // yeniden damgalanır ve taze 72 saat alır.
                    if (COMEBACK_CAMPAIGN_ID && stamp > 0 &&
                        rawKampanya !== COMEBACK_CAMPAIGN_ID &&
                        (Date.now() - stamp) >= COMEBACK_TRIAL_MS) {
                        console.log(`[COMEBACK] ♻ ${uid} → "${rawKampanya || 'kimliksiz'}" damgası eski, "${COMEBACK_CAMPAIGN_ID}" için yeniden hak kazandı`);
                        stamp = 0;
                    }
                    // "Damgası yok" (0) durumunu ancak kampanya kapandıysa kalıcı
                    // cache'le; kampanya açıkken kullanıcı analiz yapınca
                    // damgalanabilmeli, bayat 0 bunu engellerdi.
                    if (stamp > 0 || !(Date.now() < COMEBACK_CAMPAIGN_END)) {
                        comebackTrialCache.set(cbCacheKey, stamp);
                    }
                }

                // 2) Hak ediyorsa TEK SEFER damgala (yenilenmez — damga varsa bu dal çalışmaz)
                // `accountAgeKnown` GÜVENLİK FRENİ ve yalnızca BURADA gerekli: hesap
                // yaşı okunamadıysa kullanıcının denemesi gerçekten dolmuş mu bilemeyiz,
                // o yüzden yeni damga basmayız. Aşağıdaki 3. adım (var olan damgayı
                // onurlandırma) bu bayraktan bilinçli olarak BAĞIMSIZDIR.
                if (stamp === 0 && accountAgeKnown && isAnalysisRequest && Date.now() < COMEBACK_CAMPAIGN_END) {
                    stamp = Date.now();
                    // `comebackTrialCampaign` damganın hangi kampanyaya ait
                    // olduğunu tutar; bir sonraki kampanya bunu görüp yeniden
                    // hak tanıyacak. `comebackTrialCount` kaçıncı hediye
                    // olduğunu sayar — denetim-comeback.js tekrarlı hediyeyi
                    // ayırt edebilsin diye (ilk damga tarihi üzerine yazılıyor).
                    await db.collection('users').doc(uid).set(
                        {
                            comebackTrialStart: stamp,
                            comebackTrialCampaign: COMEBACK_CAMPAIGN_ID,
                            comebackTrialCount: admin.firestore.FieldValue.increment(1)
                        }, { merge: true }
                    );
                    comebackTrialCache.set(cbCacheKey, stamp);
                    console.log(`[COMEBACK] 🎁 ${uid} → 3 günlük geri dönüş denemesi başladı (kampanya: ${COMEBACK_CAMPAIGN_ID || 'kimliksiz'})`);
                }

                // 3) 72 saat içindeyse tam erişim. Yalnızca isGracePeriod EKLENİR;
                //    isPremium'a dokunulmaz, hiçbir erişim geri alınmaz.
                // `cbElapsed >= 0` yukarıdaki kırpma sayesinde zaten garanti; yine de
                // koşula açıkça yazıldı ki değişmez burada, kullanıldığı yerde görünsün.
                const cbElapsed = Date.now() - stamp;
                if (stamp > 0 && cbElapsed >= 0 && cbElapsed < COMEBACK_TRIAL_MS) {
                    req.isGracePeriod = true;
                    req.isComebackTrial = true;
                    req.graceDaysLeft = Math.max(1, Math.ceil((COMEBACK_TRIAL_MS - cbElapsed) / 86400000));
                    // [2026-08-13] SAAT cinsinden kalan. `graceDaysLeft` 72 saatlik bir
                    // hediye için fazla kaba: son 20 dakikada da "1 gün kaldı" diyor.
                    // İstemci "18 saat kaldı" diyebilsin diye ayrı alan.
                    req.comebackHoursLeft = Math.max(1, Math.ceil((COMEBACK_TRIAL_MS - cbElapsed) / 3600000));
                }
            } catch (e) {
                // Comeback altyapısı patlarsa isteği reddetme — kullanıcı eski
                // (kısıtlı) moduyla devam etsin, sadece logla.
                console.log('[COMEBACK] Kontrol başarısız:', e.message);
            }
        }
    } catch (e) {
        console.log('[AUTH-MW] Token verify failed:', e.message);
        req.user = null;
        req.isPremium = false;
        req.isGracePeriod = false;
        req.graceDaysLeft = 0;
    }
    next();
}
app.use('/api/', verifyAuth);

// ═══════════════════════════════════════════════════════════════════════════
// BLOK 8: API PERFORMANS LOGLAMASI
// ═══════════════════════════════════════════════════════════════════════════
app.use('/api/', (req, res, next) => {
    const start = process.hrtime();
    res.on('finish', () => {
        if (req.url.includes('progress') || req.url.includes('/hotspot?')) return;
        const diff = process.hrtime(start);
        const timeMs = diff[0] * 1e3 + diff[1] * 1e-6;
        // Temiz "kullanıcı hikâyesi" özeti (kim, plan, ne yaptı, nerede, derinlik/dip, süre).
        try { printRequestLog(req, timeMs); } catch (e) { /* log hatası isteği asla etkilemesin */ }
    });
    next();
});

// ═══════════════════════════════════════════════════════════════════════════
// MATH KERNEL - Hesaplama Fonksiyonları
// ═══════════════════════════════════════════════════════════════════════════

function safeNum(val, defaultVal = 0) {
    return (val === undefined || val === null || isNaN(val)) ? defaultVal : Number(val);
}

// [DÜZELTME] CAPE tek başına yalnızca fırtına POTANSİYELİDİR — açık gökte de yüksek
// olabilir. "Oraj/yıldırım" alarmını YALNIZCA gerçek fırtına kanıtı varken üret:
//   • fırtına hava kodu (≥95, kuru fırtına dahil),  • ölçülebilir yağış (>0.1 mm),
//   • ya da yüksek yağış olasılığı (≥%40).
// Aksi halde CAPE ne kadar yüksek olursa olsun null döner (yanlış "ÖLÜMCÜL RİSK" önlenir).
function capeAlertLevel(cape, weatherCode, precipProb, rain) {
    const c = safeNum(cape), wc = safeNum(weatherCode), pp = safeNum(precipProb), rn = safeNum(rain);
    const stormEvidence = (wc >= 95) || (rn > 0.1) || (pp >= 40);
    if (!stormEvidence) return null;
    if (c > 1000) return 'EXTREME';
    if (c > 500)  return 'HIGH';
    if (c > 200)  return 'MODERATE';
    return null;
}

// [DÜZELTME 1] Su sıcaklığı için bölgesel varsayılan değerler
// `tarih` yalnız Hazar'da kullanılır (günlere yayılmış ortalama, bkz. hazar.js); verilmezse bugün.
function getDefaultWaterTemp(region, month, lat, tarih = new Date()) {
    if (region === 'Hazar Denizi') {
        const hz = hazarSuSicakligi(month, tarih);
        if (hz !== undefined) return hz;
    }
    // [TROPİK 2026-12-01] Tablo Türkiye için; bilinmeyen bölge EGE'ye düşüyordu (Endonezya Aralık → 16 °C).
    if (tropikKusak(lat)) return 28;
    if (parseFloat(lat) < 0) month = (month + 6) % 12;
    const temps = {
        'KARADENİZ': [8, 7, 8, 10, 14, 20, 24, 25, 22, 18, 14, 10],
        'MARMARA': [10, 9, 10, 12, 16, 22, 25, 26, 23, 19, 15, 12],
        'EGE': [15, 14, 15, 16, 19, 23, 25, 26, 24, 21, 18, 16],
        'AKDENİZ': [17, 16, 17, 18, 21, 25, 28, 28, 27, 24, 21, 18],
        'AÇIK DENİZ': [16, 15, 16, 17, 20, 24, 26, 27, 25, 22, 19, 17]
    };
    const regionTemps = temps[region] || temps['EGE'];
    return regionTemps[month] || 18;
}

function safeWaterTemp(val, region, month, lat, tarih) {
    if (val === undefined || val === null || isNaN(val) || val === 0) {
        return getDefaultWaterTemp(region, month, lat, tarih);
    }
    if (val < 2 || val > 35) {
        return getDefaultWaterTemp(region, month, lat, tarih);
    }
    return Number(val);
}

// Trapezoidal Üyelik Fonksiyonu + Gaussian Çan Eğrisi
// [DÜZELTME: Trapezoid] — Tek nokta optimum yerine gerçekçi "konfor platosu"
// Balıklar tam olarak tek bir sıcaklıkta değil, bir aralıkta eşit verimlilik gösterir.
// optMin/optMax verilirse trapezoid kullanılır; yoksa eski gaussian mantığı çalışır.
function getGaussianScore(val, min, opt, max, optMin, optMax) {
    val = safeNum(val);

    // ── OPTİMUMDA SİVRİLEN EĞRİ (optMin/optMax verildiğinde) ──
    // [DÜZELTME - KRİTİK] Eski kod optMin..optMax arasındaki GENİŞ bir bantta herkese
    // 1.0 (düz "konfor platosu") veriyordu. Ölçüm: tek bir 19°C'de Türkiye türlerinin
    // %60'ı mükemmel sıcaklık puanı alıyordu → sıcaklık türleri AYIRT EDEMİYOR, skorlar
    // topluca şişiyordu. Artık optimumda sivrilen Gauss kullanılıyor:
    //   - Çok küçük bir konfor çekirdeği (±0.75°C) tam puan alır (gerçek optimum bandı).
    //   - Ötesinde Gauss ile düşer; sigma ARALIĞA bağlıdır → geniş-toleranslı (eurythermal)
    //     türler kenarda yine makul kalır, dar-toleranslı türler hızla düşer.
    // (optMin/optMax parametreleri artık şeklin genişliğini değil yalnızca "bu mod aktif"
    //  sinyalini veriyor; sigma doğrudan min/opt/max'tan türetiliyor.)
    if (optMin !== undefined && optMax !== undefined) {
        const core = 0.75;                                   // ±0.75°C tam-puan çekirdeği
        const sigma = Math.max(1.6, (max - min) / 4);        // aralık geniş → düşüş yumuşak
        const d = Math.abs(val - opt);
        if (d <= core) return 1.0;
        return Math.max(0.06, Math.exp(-0.5 * Math.pow((d - core) / sigma, 2)));
    }

    // ── GAUSSIAN modu (türlerin %99,7'si burayı kullanıyor) ──
    //
    // [DÜZELTİLDİ 2026-08-13 — madde 4.26] Aralık içi ve aralık dışı dallar
    // SINIRDA BİRBİRİNE BAĞLANMIYORDU:
    //     içeride sınırda : Math.max(0.1, ...)   → taban 0.100
    //     dışarıda hemen  : 0.25 * exp(...)      → 0.250'den başlıyordu
    // Sonuç: 871 türün 856'sında `max` sınırını GEÇMEK puanı 2,0 katına
    // çıkarıyordu (min tarafında 863 tür). Yani su türün azami sıcaklığını
    // aştıkça balık daha uygun görünüyordu. 4.21'deki derinlik hatasının aynısı.
    //
    // Somut (ölçüldü): palamut max=24 → 24°C'de 0,100 · 24,5°C'de 0,204.
    // Ağustos Ege yüzeyi 25-27 °C olduğu için palamut/lüfer/mercan tam bu banttaydı.
    //
    // ÇÖZÜM: aralık dışı dal artık 0.25 sabitinden değil, ARALIK İÇİ DALIN
    // SINIRDAKİ DEĞERİNDEN başlıyor. `overshoot = 0` iken exp(0) = 1 olduğu için
    // sınırda iki dal BİREBİR eşitleniyor — süreklilik tanım gereği garanti.
    // Düşüş eğrisinin ŞEKLİ ve bölenleri (min*0.3 / max*0.15) DEĞİŞMEDİ.
    //
    // ÖLÇÜM: sıçrama 856 → 0 ve 863 → 0. 851 tür düşüyor, 23 tür ARTIYOR —
    // artanlarda eski kod TERS yönde uçurum yapıyordu (plato sınıra taştığı için
    // içeride 1,0, hemen dışarıda 0,25); düzeltme onu da kapatıyor.
    const icDeger = (v) => {
        if (v >= opt - 2 && v <= opt + 2) return 1.0;
        const distance = Math.abs(v - opt);
        const range = Math.max(opt - min, max - opt, 0.1);
        return Math.max(0.1, Math.exp(-Math.pow(distance / (range * 0.5), 2)));
    };

    if (val < min) {
        const overshoot = (min - val) / Math.max(1, min * 0.3);
        return Math.max(0.03, icDeger(min) * Math.exp(-overshoot * overshoot));
    }
    if (val > max) {
        const overshoot = (val - max) / Math.max(1, max * 0.15);
        return Math.max(0.03, icDeger(max) * Math.exp(-overshoot * overshoot));
    }
    return icDeger(val);
}

// [DÜZELTME: Lethal Gate] — Balığın yaşayamayacağı sıcaklıkta skoru sıfırla
// Bilimsel pay (margin): 4.5°C. Bu pay içinde skor lineer olarak 1'den 0'a düşer.
function getTempGateMultiplier(temp, min, max) {
    if (temp < min) {
        const overshoot = min - temp;
        return Math.max(0.0, 1.0 - (overshoot / 4.5));
    }
    if (temp > max) {
        const overshoot = temp - max;
        return Math.max(0.0, 1.0 - (overshoot / 3.0)); // Sıcak şoku daha hızlı öldürür
    }
    return 1.0;
}

// [DÜZELTME: Gating Multiplier] — Ölümcül sıcaklıkta skoru sıfıra götür
// Balık biyolojik olarak o sıcaklıkta var olamıyorsa diğer tüm koşullar anlamsız.
// min'in %20 altı veya max'ın %20 üstü = letal bölge → skor katmerli çöker.
// Bu fonksiyon calculateFishScore içinde rawScore'a çarpan olarak uygulanır.
// Güven Skoru — API veri kalitesine göre hesaplanır
// Eksik veya bayat veri varsa skor düşer
// [2026-08-14] İkinci parametre OPSİYONEL bir toplayıcı dizidir. Verilirse
// hangi verilerin eksik olduğu ANAHTAR olarak içine yazılır.
//
// NEDEN BÖYLE: kullanıcı "veri kalitesi %68" görüp neyin eksik olduğunu
// bilemiyordu. Eksik listesini AYRI bir fonksiyonda üretmek en kolay yoldu ama
// iki liste zamanla birbirinden kayardı — ceza burada değişir, liste orada
// kalırdı. Tek kaynak: cezayı veren satır listeyi de yazar.
//
// Mevcut iki çağrı yeri ikinci argümanı geçmiyor; onlar için davranış AYNEN aynı.
function calculateConfidence(params, eksikler) {
    let score = 100;
    const ekle = (k) => { if (Array.isArray(eksikler)) eksikler.push(k); };

    if (!params.tempWater || params.tempWater === 0) { score -= 35; ekle('tempWater'); } // KRİTİK
    if (params.wave === null || params.wave === undefined) { score -= 25; ekle('wave'); } // KRİTİK
    if (params.depth === null || params.depth === undefined) { score -= 20; ekle('depth'); } // KRİTİK
    if (!params.wavePeriod || params.wavePeriod === 0) { score -= 5; ekle('wavePeriod'); }
    if (!params.chlorophyll) { score -= 10; ekle('chlorophyll'); }
    if (params.chlorophyllStale) { score -= 5; ekle('chlorophyllStale'); }
    if (!params.oceanCurrent) { score -= 5; ekle('oceanCurrent'); }

    // YENİ (1E)
    if (!params.waveDirection) { score -= 3; ekle('waveDirection'); }
    if (params.visibility === undefined) { score -= 2; ekle('visibility'); }

    // ── VERİ KALİTESİ: MESAFE + SEBEP  [yenilendi 2026-08-14] ────────────
    // ESKİSİ: 3/6/9 km basamakları, 9 km üstü SABİT −20. Yani 22,5 km ile
    // 9,1 km sistem için aynıydı. Boğaz'da (41.1747,29.0844) düğüm 22,5 km
    // uzakta VE BAŞKA DENİZDE olmasına rağmen ceza, 9 km sapmayla eşitti;
    // kullanıcı ayna gibi denizin üstünde "2,08 m" görüyordu ve güven puanı
    // bunu haber verecek kadar düşmüyordu.
    //
    // YENİSİ: mesafe sürekli fonksiyon + SEBEBE göre ek cezalar. Böylece
    // "veri 4 km yakından geldi" ile "veri başka denizden geldi" birbirinden
    // ayrılıyor. Tipik kıyı noktasında ceza AZALIYOR (3,5 km: −10 → −6),
    // gerçekten bozuk yerde ARTIYOR (22,5 km + havza: −20 → −65).
    const d = params.gridDistance || 0;
    score -= Math.min(30, Math.round(d * 1.6));   // 3km→5, 6km→10, 9km→14, 19km+→30 (tavan)

    // Izgara düğümü BAŞKA DENİZ HAVZASINDA: veri "biraz sapmış" değil,
    // yanlış denizin verisi. Boğaz'ın kuzeyi Karadeniz'i, güneyi Marmara'yı
    // kullanıyor — aynı boğazda 2,08 m ve 0,46 m.
    if (params.basinMismatch) { score -= 25; ekle('basinMismatch'); }

    // Kapalı su: model dalgası fetch tavanıyla kırpıldı. Sayı artık fiziksel
    // olarak savunulabilir ama MODELDEN gelmiyor — kullanıcı bunu bilmeli.
    if (params.waveCapped) { score -= 10; ekle('waveCapped'); }

    if (d > 3) ekle('gridDistance');

    return Math.max(0, Math.round(score)); // Artık taban yok, veri yoksa güven 0'dır.
}

function getWeatherIconicDescription(code, lang, rain = 0, wind = 0) {
    const weatherMap = {
        // [2026-11-02] TR çiseleme ve sağanak metinleri "yağmur" içeriyor: yayındaki istemci
        // (translateWeather, getWeatherIcon) yalnız bu sözcüğü arıyor, sağanakta gündüz güneş
        // ikonu, gece "Berrak Gece" gösteriyordu. OM yağışlı saatlerinin %26'sı bu kodlardaydı.
        // [YUNANCA 2026-08-13] `el` HİÇ YOKTU. Aşağıdaki `res[lang] || res.tr`
        // yüzünden Yunan kullanıcı TÜRKÇE hava metni görüyordu — fırtınada değil,
        // HER hava kodunda. Uygulama 4 dil destekliyor ama bu tablo 3 taşıyordu.
        // Fırtına kodlarının hepsi "καταιγίδα" içeriyor: istemcideki
        // `hasStormText` anahtarı (WaveSimulationView) bu kelimeyi arıyor.
        0: { tr: "☀️ Güneşli", en: "☀️ Sunny", es: "☀️ Soleado", el: "☀️ Ηλιόλουστα" },
        1: { tr: "🌤️ Az Bulutlu", en: "🌤️ Mainly Clear", es: "🌤️ Mayormente despejado", el: "🌤️ Λίγα σύννεφα" },
        2: { tr: "⛅ Parçalı Bulutlu", en: "⛅ Partly Cloudy", es: "⛅ Parcialmente nublado", el: "⛅ Μερική συννεφιά" },
        3: { tr: "☁️ Bulutlu", en: "☁️ Overcast", es: "☁️ Nublado", el: "☁️ Συννεφιά" },
        45: { tr: "🌫️ Sisli", en: "🌫️ Foggy", es: "🌫️ Niebla", el: "🌫️ Ομίχλη" },
        48: { tr: "🌫️ Kırağılı Sis", en: "🌫️ Depositing Rime Fog", es: "🌫️ Niebla con escarcha", el: "🌫️ Ομίχλη με πάχνη" },
        51: { tr: "🌦️ Hafif Çiseleyen Yağmur", en: "🌦️ Light Drizzle", es: "🌦️ Llovizna ligera", el: "🌦️ Ασθενές ψιχάλισμα" },
        53: { tr: "🌦️ Çiseleyen Yağmur", en: "🌦️ Moderate Drizzle", es: "🌦️ Llovizna moderada", el: "🌦️ Ψιχάλισμα" },
        55: { tr: "🌦️ Yoğun Çiseleyen Yağmur", en: "🌦️ Dense Drizzle", es: "🌦️ Llovizna intensa", el: "🌦️ Πυκνό ψιχάλισμα" },
        56: { tr: "🧊 Hafif Dondurucu Çiseleyen Yağmur", en: "🧊 Light Freezing Drizzle", es: "🧊 Llovizna helada ligera", el: "🧊 Ασθενές παγωμένο ψιχάλισμα" },
        57: { tr: "🧊 Yoğun Dondurucu Çiseleyen Yağmur", en: "🧊 Dense Freezing Drizzle", es: "🧊 Llovizna helada intensa", el: "🧊 Πυκνό παγωμένο ψιχάλισμα" },
        61: { tr: "🌧️ Hafif Yağmurlu", en: "🌧️ Slight Rain", es: "🌧️ Lluvia ligera", el: "🌧️ Ασθενής βροχή" },
        63: { tr: "🌧️ Yağmurlu", en: "🌧️ Moderate Rain", es: "🌧️ Lluvia", el: "🌧️ Βροχή" },
        65: { tr: "🌧️ Şiddetli Yağmurlu", en: "🌧️ Heavy Rain", es: "🌧️ Lluvia fuerte", el: "🌧️ Ισχυρή βροχή" },
        66: { tr: "🧊 Hafif Dondurucu Yağmur", en: "🧊 Light Freezing Rain", es: "🧊 Lluvia helada ligera", el: "🧊 Ασθενής παγωμένη βροχή" },
        67: { tr: "🧊 Şiddetli Dondurucu Yağmur", en: "🧊 Heavy Freezing Rain", es: "🧊 Lluvia helada fuerte", el: "🧊 Ισχυρή παγωμένη βροχή" },
        71: { tr: "🌨️ Hafif Kar Yağışlı", en: "🌨️ Slight Snow", es: "🌨️ Nieve ligera", el: "🌨️ Ασθενής χιονόπτωση" },
        73: { tr: "🌨️ Kar Yağışlı", en: "🌨️ Moderate Snow", es: "🌨️ Nieve", el: "🌨️ Χιονόπτωση" },
        75: { tr: "🌨️ Şiddetli Kar Yağışlı", en: "🌨️ Heavy Snow", es: "🌨️ Nieve fuerte", el: "🌨️ Ισχυρή χιονόπτωση" },
        77: { tr: "🌨️ Kar Tanecikleri", en: "🌨️ Snow Grains", es: "🌨️ Granos de nieve", el: "🌨️ Κόκκοι χιονιού" },
        80: { tr: "🌦️ Hafif Sağanak Yağmur", en: "🌦️ Slight Rain Showers", es: "🌦️ Chubascos ligeros", el: "🌦️ Ασθενείς μπόρες" },
        81: { tr: "🌦️ Sağanak Yağmur", en: "🌦️ Rain Showers", es: "🌦️ Chubascos", el: "🌦️ Μπόρες" },
        82: { tr: "🌦️ Şiddetli Sağanak Yağmur", en: "🌦️ Violent Rain Showers", es: "🌦️ Chubascos violentos", el: "🌦️ Ισχυρές μπόρες" },
        85: { tr: "🌨️ Hafif Kar Sağanağı", en: "🌨️ Slight Snow Showers", es: "🌨️ Chubascos de nieve ligeros", el: "🌨️ Ασθενείς μπόρες χιονιού" },
        86: { tr: "🌨️ Şiddetli Kar Sağanağı", en: "🌨️ Heavy Snow Showers", es: "🌨️ Chubascos de nieve fuertes", el: "🌨️ Ισχυρές μπόρες χιονιού" },
        95: { tr: "⛈️ Gök Gürültülü Fırtına", en: "⛈️ Thunderstorm", es: "⛈️ Tormenta eléctrica", el: "⛈️ Καταιγίδα" },
        96: { tr: "⛈️ Dolu ve Fırtına", en: "⛈️ Thunderstorm with Hail", es: "⛈️ Tormenta con granizo", el: "⛈️ Καταιγίδα με χαλάζι" },
        99: { tr: "⛈️ Ağır Fırtına ve Dolu", en: "⛈️ Heavy Thunderstorm with Hail", es: "⛈️ Tormenta fuerte con granizo", el: "⛈️ Ισχυρή καταιγίδα με χαλάζι" }
    };
    const res = weatherMap[code] || { tr: "☁️ Değişken", en: "☁️ Variable", es: "☁️ Variable", el: "☁️ Μεταβλητός καιρός" };
    let desc = res[lang] || res.tr;

    // Fırtına kodları için dinamik isimlendirme
    if (code >= 95 && code <= 99) {
        if (rain > 0) {
            if (lang === 'tr') desc = "⛈️ Yağmurlu Fırtına";
            else if (lang === 'en') desc = "⛈️ Rainy Storm";
            else if (lang === 'es') desc = "⛈️ Tormenta Lluviosa";
            else if (lang === 'el') desc = "⛈️ Καταιγίδα με βροχή";
        } else if (wind > 20) {
            if (lang === 'tr') desc = "🌩️ Rüzgarlı Fırtına";
            else if (lang === 'en') desc = "🌩️ Windy Storm";
            else if (lang === 'es') desc = "🌩️ Tormenta Ventosa";
            else if (lang === 'el') desc = "🌩️ Καταιγίδα με άνεμο";
        } else {
            if (lang === 'tr') desc = "🌩️ Kuru Fırtına";
            else if (lang === 'en') desc = "🌩️ Dry Thunderstorm";
            else if (lang === 'es') desc = "⛈️ Tormenta Seca";
            else if (lang === 'el') desc = "🌩️ Ξηρή καταιγίδα";
        }
    }
    return desc;
}

// [2026-11-02] Varsayılan model yağışı kaçırabiliyor (Torbalı 1 Kas: gözlemde yağmur, model 0 mm,
// olasılık %30-33). 16 METAR, 7 gün: başlık yakalaması %52→%68, yağış deyip yanılma %41→%43.
// Yalnız METİN değişir: weatherCode ve rain gerçek veri kalır, simülasyon ve skor etkilenmez.
// Yayındaki istemci "yağmur" sözcüğünü görünce başlıkta "Yağmurlu" yazar; "olabilir" ancak
// APK 53 ile görünür. İç bölge yanıtı (icBolgeYaniti) bilerek dışarıda, o yol APK çökertmişti.
const YAGMUR_OLABILIR = { tr: "🌦️ Yağmur Olabilir", en: "🌦️ Rain Possible", es: "🌦️ Posible lluvia", el: "🌦️ Πιθανή βροχή" };
function saatlikHavaOzeti(code, lang, rain, wind, olasilik) {
    if (olasilik >= 30 && (code === 3 || code === 45 || code === 48)) return YAGMUR_OLABILIR[lang] || YAGMUR_OLABILIR.tr;
    return getWeatherIconicDescription(code, lang, rain, wind);
}

// [2026-11-02] 7 günlük kart yağışı yalnız analiz saatinden alıyordu: ≥1 mm yağışlı günlerde
// saatlerin %50'sinde "yağış yok" görünürdü. Bu özet YALNIZ gösterim alanlarına gider; skor,
// berraklık ve capeAlert analiz saatinin değerleriyle kalır. 1 mm altı gün analiz saatinin
// kodunu korur, tek saatlik 0,1 mm günü "yağmurlu" yapmasın. Fırtına kodu varsa o, yoksa en
// yağışlı saatin kodu; o saatte kod yağış içermiyorsa (ölçüldü: yağışlı saatlerin %17'si) 61.
// [2027-01-02] Vaat içermeyen not ("av için ideal koşullar" kalktı; 75 puanda da çıkıyordu).
const BASKIN_TUR_NOTU = {
    tr: '⭐ Bir tür öne çıkıyor: koşullar ona buradaki diğer türlerden daha uygun.',
    en: '⭐ One species stands out: conditions suit it better than the others here.',
    es: '⭐ Una especie destaca: las condiciones le convienen más que a las demás de la zona.',
    el: '⭐ Ένα είδος ξεχωρίζει: οι συνθήκες του ταιριάζουν περισσότερο από τα άλλα είδη εδώ.'
};
const baskinTurNotu = (lang) => BASKIN_TUR_NOTU[lang] || BASKIN_TUR_NOTU.en;

function gunlukYagisOzeti(hourly, baslangic, saatKodu, saatOlasiligi) {
    let toplam = 0, tepe = 0, tepeKod = null, firtina = null, olasilik = saatOlasiligi;
    for (let i = baslangic; i < baslangic + 24; i++) {
        const y = hourly?.precipitation?.[i], k = hourly?.weather_code?.[i], p = hourly?.precipitation_probability?.[i];
        if (typeof y === 'number') {
            toplam += y;
            if (y > tepe) { tepe = y; tepeKod = k; }
        }
        if (typeof k === 'number' && k >= 95 && (firtina === null || k > firtina)) firtina = k;
        if (typeof p === 'number' && p > olasilik) olasilik = p;
    }
    let kod = saatKodu;
    if (toplam >= 1) kod = firtina !== null ? firtina : (typeof tepeKod === 'number' && tepeKod >= 51 ? tepeKod : 61);
    return { yagis: parseFloat(toplam.toFixed(1)), kod, olasilik };
}

// İki koordinat arası mesafe (Haversine, km)
function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ═══════════════════════════════════════════════════════════════════════════
// SON GÖRÜLEN KONUM — kıyı bildirimi için
// ═══════════════════════════════════════════════════════════════════════════
// [YENİ 2026-08-07] Sunucu kullanıcının nerede olduğunu HİÇ bilmiyordu; elindeki
// tek koordinat kullanıcının favoriye eklediği noktalardı. Kıyı skoru bildirimi
// için "bu kullanıcı en son nereye baktı" bilgisi gerekiyor.
//
// NEDEN FIRESTORE: Render belleği yeniden başlatmada uçar ve Render düzenli
// olarak yeniden başlar. Firestore maliyeti bu hacimde ihmal edilebilir —
// yazma ücretsiz kotası günde 20.000, bu uygulamada aylık ~3.600 tarama var.
//
// YAZMA KISITI: her istekte yazmak gereksiz. Kullanıcı anlamlı ölçüde
// (LASTSEEN_MIN_KM) hareket etmediyse ve üzerinden LASTSEEN_MIN_SAAT geçmediyse
// atlanıyor. RAM önbelleği sayesinde çoğu istek Firestore'a hiç gitmiyor.
//
// GÜVENLİK: tamamen ateşle-ve-unut. Hata olursa yutulur, analiz isteğini ASLA
// yavaşlatmaz veya bozmaz. Bu bir yan kayıt, kritik yol değil.
//
// MAHREMİYET: bu, konumun SAKLANMAYA başladığı yerdir. Gizlilik politikasında
// (public/privacy.html) belirtilmesi gerekir — bkz. ACIK-ISLER.md.
const lastSeenCache = new NodeCache({ stdTTL: 21600, checkperiod: 900 }); // 6 saat
const LASTSEEN_MIN_KM = 3;      // bu kadar hareket etmeden tekrar yazma
const LASTSEEN_MIN_SAAT = 6;

// ── KULLANICI YEREL SAATİ ────────────────────────────────────────────────
// Bildirim cron'ları "kullanıcının sabahı" gibi kavramlarla çalışıyor. Sunucu
// UTC'de koştuğu için bu ancak kullanıcının UTC ofseti bilinirse doğru olur.
//
// İKİ KAYNAK, ÖNCELİK SIRASIYLA:
//  1. users/{uid}.utcOffsetSec — Open-Meteo'nun timezone=auto ile döndürdüğü
//     GERÇEK ofset (yaz saati dahil). Analiz sırasında kaydediliyor.
//  2. Boylamdan tahmin (lon/15) — kaydı olmayan kullanıcı için yedek.
//
// NEDEN SADECE BOYLAM YETMİYOR: Türkiye kalıcı UTC+3, ama boylamı 26-36 arası
// olduğu için lon/15 çoğu yerde 2 veriyor. Yalnız boylama dayansaydık mevcut
// Türk kullanıcıların günlük bildirimi 07:00'den 08:00'e kayardı — asıl kitleye
// görünür bir gerileme. Gerçek ofset varken onu kullanıyoruz.
function ofsetSaatBoylamdan(lon) {
    const lo = parseFloat(lon);
    return isFinite(lo) ? Math.round(lo / 15) : 0;
}
function kullaniciYerelSaat(utcSaat, ofsetSaat) {
    return ((utcSaat + ofsetSaat) % 24 + 24) % 24;
}

// Ofset nadiren değişir → 7 günlük önbellek, kullanıcı başına haftada ~1 yazma.
const utcOfsetCache = new NodeCache({ stdTTL: 604800, checkperiod: 3600 });
function kaydetUtcOfset(uid, saniye) {
    try {
        if (!db || !uid || typeof saniye !== 'number' || !isFinite(saniye)) return;
        const saat = Math.round(saniye / 3600);
        if (utcOfsetCache.get(uid) === saat) return;      // değişmedi
        utcOfsetCache.set(uid, saat);
        db.collection('users').doc(uid)
            .set({ utcOffsetSec: saniye }, { merge: true })
            .catch(e => console.log('[UTCOFS] yazılamadı:', e.message));
    } catch (e) { /* yan kayıt — isteği asla bozmaz */ }
}

function kaydetSonKonum(uid, lat, lon) {
    try {
        if (!db || !uid) return;
        const la = parseFloat(lat), lo = parseFloat(lon);
        if (!isFinite(la) || !isFinite(lo)) return;
        const onceki = lastSeenCache.get(uid);
        if (onceki) {
            const km = haversineKm(onceki.lat, onceki.lon, la, lo);
            const saat = (Date.now() - onceki.at) / 3600000;
            if (km < LASTSEEN_MIN_KM && saat < LASTSEEN_MIN_SAAT) return;   // değişmedi
        }
        const kayit = { lat: la, lon: lo, at: Date.now() };
        lastSeenCache.set(uid, kayit);
        db.collection('users').doc(uid)
            .set({ lastSeen: kayit }, { merge: true })
            .catch(e => console.log('[LASTSEEN] yazılamadı:', e.message));
    } catch (e) { /* yan kayıt — asla isteği bozmaz */ }
}

// Rüzgar Yönü Skoru
function calculateWindScore(direction, speed, region, lat, lon) {
    if (speed > 45) return 0.05;
    if (speed > 35) return 0.2;

    let score = 0.5;

    // ── TÜRKİYE BÖLGELERİ — Saha bilgisine dayalı yerel kurallar ────────────
    if (region === 'MARMARA') {
        if (direction > 315 || direction < 60) score = 0.85;
        else if (direction > 180 && direction < 270) score = 0.3;
        else if (direction >= 60 && direction <= 120) score = 0.6;
        else score = 0.5;
    } else if (region === 'EGE') {
        if (direction > 315 || direction < 45) score = 0.85;
        else if (direction > 135 && direction < 225) score = 0.35;
        else if (direction >= 45 && direction <= 135) score = 0.6;
        else score = 0.55;
    } else if (region === 'KARADENİZ') {
        if (direction > 135 && direction < 225) score = 0.8;
        else if (direction > 315 || direction < 45) score = 0.35;
        else score = 0.55;
    } else if (region === 'AKDENİZ') {
        if (direction > 315 || direction < 60) score = 0.8;
        else if (direction > 180 && direction < 270) score = 0.4;
        else score = 0.6;
    } else {
        // ── GLOBAL / AÇIK DENİZ — Kıyı yönüne göre dinamik hesap ────────────
        // Strateji: Kıyı çizgisine paralel rüzgar = berrak su = iyi
        //           Kıyıdan denize doğru = dalgalı = kötü
        //           En basit yaklaşım: kuzey yarım kürede kuzey + doğu iyidir,
        //           güney yarım kürede güney + doğu.
        //           Enlem bazlı dinamik tercih.
        const latF = lat ? parseFloat(lat) : 0;
        if (latF >= 0) {
            // Kuzey yarım küre: kuzey ve doğu rüzgarları genelde kıyıyı sakinleştirir
            if (direction > 315 || direction < 90) score = 0.75; // K + KD + D
            else if (direction > 180 && direction < 270) score = 0.45; // GB
            else score = 0.6;
        } else {
            // Güney yarım küre: güney ve doğu
            if (direction > 90 && direction < 225) score = 0.75; // G + GD
            else if (direction > 270 || direction < 45) score = 0.45; // KB
            else score = 0.6;
        }
    }

    return score;
}

// Su Berraklığı
/**
 * [2026-10-06] Klorofilin berraklığa etkisi (puan, 0-55). Fitoplankton suyu yeşertir ve
 * bulandırır; Secchi derinliği klorofille log-doğrusal azalır. 0,5 mg/m³ altı ceza yok.
 * Örnek: 1→9 · 2→18 · 5→30 · 14→43. Ölçüldü (tools/olcum-berraklik-klorofil.js, 10 nokta):
 * açık deniz 0, Çanakkale/Karadeniz/Mersin ±2-3 puan, yalnız İzmir iç körfez belirgin.
 * Sahip seçti ("A"). Sebep: klorofil ekranı "alg patlaması / su çok bulanık" derken
 * berraklık %82 "berrak" diyordu.
 */
function klorofilBerraklikCezasi(chl) {
    const c = parseFloat(chl);
    if (!isFinite(c) || c <= 0.5) return 0;
    return Math.min(55, 30 * Math.log10(c / 0.5));
}

function calculateClarity(wave, windSpeed, rain, chlorophyll = null) {
    let clarity = 100;
    clarity -= klorofilBerraklikCezasi(chlorophyll);
    clarity -= (safeNum(wave) * 15);
    clarity -= (safeNum(windSpeed) * 0.8);
    clarity -= (safeNum(rain) * 5);
    return Math.max(5, Math.min(100, clarity));
}

/** Oksijen seviyesini (mg/L) hesaplar - v4.0 Deep Reality */
function calculateOxygen(temp, salinity, chlorophyll, timeMode) {
    const s = salinity || 36;

    // 1. O sıcaklık ve tuzluluktaki doymuş çözünürlük (mg/L) — APHA 4500-O / Benson & Krause.
    // [2026-10-09] Eski yaklaşık polinom (14,6 − 0,45T + 0,005T²)(1 − 0,006S) sıcak suda
    // 1,5-2 mg/L DÜŞÜK veriyordu (26 °C/38 PSU: 4,9; doğrusu ~6,5) → yazın Ege/Akdeniz'de
    // her nokta sahte "düşük oksijen" cezası alıyordu (motor denetimi, uzman 06/10/11).
    // İstemci simülasyonu (WaveSimulationView.oksijenDoygunlukYuzde) aynı bağıntıyı kullanıyor.
    const Tk = temp + 273.15;
    const lnC = -139.34411 + 1.575701e5 / Tk - 6.642308e7 / (Tk * Tk)
        + 1.243800e10 / (Tk * Tk * Tk) - 8.621949e11 / (Tk * Tk * Tk * Tk)
        - s * (1.7674e-2 - 10.754 / Tk + 2140.7 / (Tk * Tk));
    const baseSolubility = Math.exp(lnC);

    // 2. Tahmini mg/L (Baz çözünürlük üzerinden fotosentez/respirasyon eklenir)
    let mgL = baseSolubility;
    const chl = parseFloat(chlorophyll || 0.1);

    if (timeMode === 'DAY') mgL += Math.min(2.0, chl * 0.5);
    else mgL -= Math.min(1.0, chl * 0.3);

    mgL = Math.max(2.0, Math.min(13.0, mgL));

    // 3. Doygunluk (%) = (Gerçek Değer / O Sıcaklıktaki Kapasite) * 100
    const saturation = (mgL / baseSolubility) * 100;

    return { mgL: parseFloat(mgL.toFixed(1)), saturation: Math.round(saturation) };
}

/** Upwelling indeksini hesaplar (0-2.5) */
function calculateUpwelling(windSpeed, windDir, region) {
    if (windSpeed < 12) return 0;

    const regionalCoastline = {
        'EGE': 180, 'AKDENİZ': 90, 'KARADENİZ': 270, 'MARMARA': 90
    };
    const coastAngle = regionalCoastline[region];
    let parallelism = 0.5; // Açık deniz için varsayılan

    if (coastAngle !== undefined) {
        const diff = Math.abs(windDir - coastAngle) % 180;
        // [KULLANICI TERCİHİ - V2.2]: Kıyıya dik esen rüzgar (90°) 
        // upwelling/karışım için en iyi senaryo olarak kabul edilmiştir.
        parallelism = Math.sin((diff * Math.PI) / 180); // 1 = tam dik (90°)
    }

    let intensity = parallelism * (windSpeed / 40);
    if (region === 'EGE' && (windDir > 330 || windDir < 30)) intensity *= 1.4;
    if (region === 'AKDENİZ' && (windDir > 250 && windDir < 290)) intensity *= 1.2;

    const rawUpwelling = Math.max(0, Math.min(2.5, intensity));

    // Bölgesel Upwelling Çarpanı (Kimi AI rebalansı - İç denizlerde zayıflatma)
    const regionalMultiplier = {
        'EGE': 0.6,      // Meltemi var ama açık deniz kadar değil
        'AKDENİZ': 0.32, // Neredeyse yok
        'KARADENİZ': 0.2,// Yok denecek kadar az
        'MARMARA': 0.12, // İç deniz
        'AÇIK DENİZ': 1.0
    };
    const mult = regionalMultiplier[region] || 0.5;

    return parseFloat((rawUpwelling * mult).toFixed(2));
}

// Akıntı Tahmini
// Termoklin Derinliği Tahmini — SST + mevsim + bölgeden
// Kışın null döner (termoklin yok). Yazın 10-50m arası.
// Ay Işığı Şiddeti — SunCalc ile matematiksel hesap, dış API yok
// Sadece gece saatlerinde anlamlı. Sonuç: 0-1 arası.
function calculateMoonlightIntensity(date, lat, lon, cloudCover) {
    try {
        const illum = SunCalc.getMoonIllumination(date);
        const pos = SunCalc.getMoonPosition(date, lat, lon);

        // Ay ufkun altındaysa karanlık
        if (pos.altitude <= 0) return 0;

        // Gerçek aydınlanma oranı (0=yeni ay, 1=dolunay)
        const brightness = illum.fraction;

        // Ay yükseklik etkisi — ufukta düşük, tepede maksimum
        const altitudeFactor = Math.sin(pos.altitude);

        // Bulutluluk söndürme
        const cloudFactor = 1 - (cloudCover / 100);

        return parseFloat((brightness * altitudeFactor * cloudFactor).toFixed(3));
    } catch (e) {
        return 0;
    }
}

function estimateThermoclineDepth(sst, month, region, lat) {
    // [TROPİK 2026-12-01] Tropikte sıcak suda termoklin kalıcı (karışık tabaka ~40-80 m).
    if (tropikKusak(lat) && sst >= 24) return 60;
    // Güney yarımkürede mevsim ters: aşağıdaki ay kuralları kuzey takvimine göre yazıldı.
    if (parseFloat(lat) < 0) month = (month + 6) % 12;
    // [DÜZELTİLDİ] Mart (2) ve Kasım (10) için zayıf termoklin tahmini eklendi.
    // Eski kod bu aylarda null döndürüyor, derinlik analizi tamamen devre dışı kalıyordu.
    // SST < 12°C → gerçekten termoklin yok → null
    // SST 12-15°C → zayıf geçiş termokline → derin, diffüz
    // SST > 15°C → aktif termoklin → mevcut formül

    // Aralık-Şubat: Karadeniz dahil hiçbir bölgede termoklin oluşmaz
    if (month === 11 || month === 0 || month === 1) return null;

    // Mart ve Kasım: SST'ye bağlı karar
    if (month === 2 || month === 10) {
        if (!sst || sst < 12) return null;           // Çok soğuk — yok
        if (sst < 15) {
            // Zayıf geçiş termokline — geniş, derin
            const base = region === 'KARADENİZ' ? 35 : region === 'MARMARA' ? 45 : 55;
            return base;
        }
        // 15°C üstünde → normal hesap (aşağıya düş)
    }

    // Nisan-Ekim + Mart/Kasım sst≥15: kuvvetli SST'ye bağlı aktif termoklin
    const summerStrength = Math.max(0, Math.min(1.2, (sst - 15) / 10));
    const base = region === 'KARADENİZ' ? 10 : region === 'MARMARA' ? 18 : 25;
    return Math.round(base + summerStrength * 20); // KARADENİZ: 10-34m, EGE/AKDENİZ: 25-49m
}

// Termoklin ALTINDAKİ (derin) su sıcaklığı — bölgesel, yıl boyu yaklaşık sabit.
// Motor sıcaklığı yüzeyden (SST) okuyor; ama termoklin altında tutan dip türleri yüzey
// ısısını hissetmez. Bu değerler literatürdeki tipik alt-tabaka sıcaklıklarıdır:
//   Karadeniz "soğuk ara katman" ~8°C; Marmara alt tabaka (Akdeniz kökenli) ~14.5°C;
//   Ege/Akdeniz ara/derin su ~14-15°C. (Kışın zaten su kolonu karışır → yüzey≈derin.)
function estimateDeepTemp(region, lat) {
    if (Math.abs(parseFloat(lat)) < 23.5) return 24;   // [TROPİK 2026-12-01] tropikte termoklin altı (~60-150 m) ~22-26 °C; 14 dip türlerini çökertiyordu
    switch (region) {
        case 'KARADENİZ': return 8;
        case 'MARMARA': return 14.5;
        case 'EGE': return 15;
        case 'AKDENİZ': return 15;
        default: return 14;
    }
}

function estimateCurrent(wave, windSpeed, region) {
    let base = (safeNum(wave) * 0.4) + (safeNum(windSpeed) * 0.02);
    if (region === 'MARMARA') base *= 1.8;
    else if (region === 'KARADENİZ') base *= 1.3;
    return Math.max(0.05, Math.min(2.5, base));
}

// [AKINTI BİRİMİ 2026-10-07] Open-Meteo Marine ocean_current_velocity birimi km/h
// (API yanıtındaki hourly_units'ten doğrulandı). Motor (idealCurrent = cp × 1,5),
// istemci paneli ("m/s") ve Av Modu eşiği (0,5 m/s) m/s bekliyor; eskiden ham km/h
// veriliyordu → akıntı 3,6 kat hızlı görünüyor, pelajik akıntı bonusu fazla
// tetikleniyordu. Okunduğu HER yerde bundan geçmeli. estimateCurrent zaten m/s.
function akintiMs(kmh) {
    return (typeof kmh === 'number' && !isNaN(kmh)) ? kmh / 3.6 : null;
}

// [GELGİT 2026-10-07] Gerçek deniz seviyesi (Open-Meteo Marine sea_level_height_msl, metre).
// Eskiden gelgit = (1..1,5) × |sin(ay yüksekliği)| × 1,5 endeksiydi; 12 kıyı noktasında ölçüldü:
// gerçek akışla (saatlik seviye değişimi) ilişkisi YOK (r −0,41…+0,18), Kuzey Ege'de tepeleri
// gerçek yüksek sudan 5 saat kayık; güneyde seviyeyi izliyor → 'akış bonusu' durgun suya düşüyordu.
// Puan girdisi (B, ölçüldü: ilk-10 değerli 298 → 302): |Δh| cm/sa × 0,25, tavan 2,25 (9 cm/sa).
// Karadeniz/Boğaz'da gelgit 3-7 cm → ~0 (doğru). Veri yoksa null → çağıran eski endekse düşer.
// [2026-10-22] YEREL ÖLÇEK — YALNIZ BÜYÜK GELGİTTE. Sabit 9 cm/sa tavanı Türkiye gelgitine göre
// konmuştu; Atlantik'te (Tanca, Rabat, Kazablanka) saatlerin %68-85'i tavanda kalıyor, akış
// saatleri birbirinden ayrılmıyordu. ±12 sa penceredeki en büyük |Δh| (E) ALT eşiği aşarsa
// bölen 9'dan kademeli büyür, ÜST eşikte E'ye eşit olur (en güçlü akış 2,25, durgun su ~0).
// E ≤ ALT iken ESKİ formül aynen çalışır. Kademe şart: tek eşikte Tanca'da E 20 civarında
// dolaşınca akış saat saat tavan↔ölçekli sıçrıyordu (ölçüldü). ALT 13: Türkiye'de 40 kıyı
// noktası × 14 gün (22 Eki) en büyük 12 cm/sa (Doğu Akdeniz: Alanya–İskenderun). Türkiye etkilenmez.
const GELGIT_TAVAN_CM = 9;
const GELGIT_OLCEK_ALT_CM = 13;
const GELGIT_OLCEK_UST_CM = 20;
function gelgitAkisi(marine, idx) {
    // Hazar'da gelgit yok denecek kadar az. null dönseydi çağıran ay endeksine düşüp
    // olmayan bir akışa puan verirdi.
    if (hazarMi(marine?.latitude, marine?.longitude)) return 0;
    const s = marine?.hourly?.sea_level_height_msl;
    if (!s || !(idx >= 1)) return null;
    const h1 = s[idx], h0 = s[idx - 1];
    if (typeof h1 !== 'number' || typeof h0 !== 'number') return null;
    const dh = Math.abs(h1 - h0) * 100;
    let enBuyuk = GELGIT_TAVAN_CM;
    for (let i = Math.max(1, idx - 12); i <= Math.min(s.length - 1, idx + 12); i++) {
        if (typeof s[i] === 'number' && typeof s[i - 1] === 'number') {
            const d = Math.abs(s[i] - s[i - 1]) * 100;
            if (d > enBuyuk) enBuyuk = d;
        }
    }
    if (enBuyuk <= GELGIT_OLCEK_ALT_CM) return Math.min(2.25, Math.abs(h1 - h0) * 100 * 0.25);   // eski ifade, bit düzeyinde aynı
    const k = Math.min(1, (enBuyuk - GELGIT_OLCEK_ALT_CM) / (GELGIT_OLCEK_UST_CM - GELGIT_OLCEK_ALT_CM));
    const bolen = GELGIT_TAVAN_CM + k * (Math.max(GELGIT_OLCEK_UST_CM, enBuyuk) - GELGIT_TAVAN_CM);
    return Math.min(2.25, 2.25 * dh / bolen);
}
/** O saatteki deniz seviyesi (m); yoksa null. Gelgit grafiği (hourlyTimeline.tide) bunu çizer. */
function denizSeviyesi(marine, idx) {
    const v = marine?.hourly?.sea_level_height_msl?.[idx];
    return typeof v === 'number' ? v : null;
}
/** ±12 saatlik pencerede gelgit farkı (m, metin); yoksa null. İstemci "Gelgit" kutusu "X m" yazar. */
function gelgitFarkiMetni(marine, idx) {
    const s = marine?.hourly?.sea_level_height_msl;
    if (!s || typeof idx !== 'number') return null;
    let mn = Infinity, mx = -Infinity, n = 0;
    for (let i = Math.max(0, idx - 12); i <= Math.min(s.length - 1, idx + 12); i++) {
        if (typeof s[i] === 'number') { mn = Math.min(mn, s[i]); mx = Math.max(mx, s[i]); n++; }
    }
    return n >= 12 ? (mx - mn).toFixed(2) : null;
}

// [DÜZELTME 4] Basınç Trendi Hesaplama
// ── TOP 3 ORTALAMA SKOR (İSTİLACI ve KORUMA hariç) ──────────────────────
// ═══════════════════════════════════════════════════════════════════════════
// MERA "GENEL AV SKORU" — TEK STANDART (hem /api/forecast HUD hem /api/scan pinleri)
// ─────────────────────────────────────────────────────────────────────────────
// Yöntem: İstilacı/Koruma/Ticari türleri eledikten sonra en iyi 3 UYGUN türün
// tepe-baskın ağırlıklı ortalaması (60/30/10). Balıkçılık fırsatçıdır → en iyi
// türe en yüksek ağırlık; ancak yedek seçenekler (2. ve 3. tür) de merayı daha
// değerli/az riskli yapar. Girdi: her elemanın .score (sayı) ve .category alanı
// olan bir dizi. Fonksiyon kendi içinde güvenli sıralama yapar (çağıranın önceden
// sıralamış olması şart değildir).
// ═══════════════════════════════════════════════════════════════════════════
function calcAvgScore(fishList) {
    const EXCLUDED = ['İSTİLACI', 'KORUMA', 'TİCARİ'];
    if (!Array.isArray(fishList) || fishList.length === 0) return { score: 0, dominant: false };

    const eligible = fishList
        .filter(f => f && !EXCLUDED.includes(f.category) && Number.isFinite(Number(f.score)))
        .map(f => ({ score: Number(f.score), category: f.category }))
        .sort((a, b) => b.score - a.score);

    if (eligible.length === 0) return { score: 0, dominant: false };

    const top3 = eligible.slice(0, 3);
    const scores = top3.map(f => f.score);

    // Tepe-baskın ağırlıklı ortalama
    let score;
    if (scores.length >= 3) {
        score = (scores[0] * 0.60) + (scores[1] * 0.30) + (scores[2] * 0.10);
    } else if (scores.length === 2) {
        score = (scores[0] * 0.70) + (scores[1] * 0.30);
    } else {
        score = scores[0];
    }

    // Baskın tür: en üst tür 75+ VE 2.'den en az %15 ayrışmış (net tek-hedef fırsatı)
    let dominant = false;
    if (top3.length >= 2) {
        const topScore = top3[0].score;
        const secondScore = top3[1].score;
        dominant = topScore >= 75 && (topScore - secondScore) / (secondScore || 1) >= 0.15;
    }

    return { score: parseFloat(score.toFixed(1)), dominant };
}

function calculatePressureTrend(pressureHistory) {
    if (!pressureHistory || pressureHistory.length < 2) {
        return { trend: 'STABLE', change: 0 };
    }

    const validPressures = pressureHistory.filter(p => p !== null && p !== undefined);
    if (validPressures.length < 2) {
        return { trend: 'STABLE', change: 0 };
    }

    const oldest = validPressures[0];
    const newest = validPressures[validPressures.length - 1];
    const change = newest - oldest;

    if (change < -4) return { trend: 'FALLING_FAST', change };
    if (change < -2) return { trend: 'FALLING', change };
    if (change > 4) return { trend: 'RISING_FAST', change };
    if (change > 2) return { trend: 'RISING', change };
    return { trend: 'STABLE', change };
}

// SST Analizi — Şok (dün vs bugün) + 7 günlük trend (lineer regresyon)
function calculateTempShock(marine, hourlyStartIdx) {
    if (!marine.hourly?.sea_surface_temperature) {
        return { shock: false, change: 0, direction: 'STABLE', trend: 0, trendDirection: 'STABLE' };
    }

    const sst = marine.hourly.sea_surface_temperature;

    // ── 1. ANLIK ŞOK: Dün vs Bugün ──
    const yesterdayStart = Math.max(0, hourlyStartIdx - 24);
    const yesterdayTemps = sst.slice(yesterdayStart, hourlyStartIdx)
        .filter(t => t !== null && t !== undefined && !isNaN(t));
    const todayTemps = sst.slice(hourlyStartIdx, hourlyStartIdx + 24)
        .filter(t => t !== null && t !== undefined && !isNaN(t));

    let shock = false, change = 0, direction = 'STABLE';
    if (yesterdayTemps.length >= 4 && todayTemps.length >= 4) {
        const yAvg = yesterdayTemps.reduce((a, b) => a + b, 0) / yesterdayTemps.length;
        const tAvg = todayTemps.reduce((a, b) => a + b, 0) / todayTemps.length;
        change = Math.round((tAvg - yAvg) * 10) / 10;
        shock = Math.abs(change) >= 1.5;
        direction = change <= -1.5 ? 'COOLING' : change >= 1.5 ? 'WARMING' : 'STABLE';
    }

    // ── 2. 7 GÜNLÜK TREND: lineer regresyon (°C/gün) ──
    // past_days=7 → hourlyStartIdx etrafında 7 × 24 saatlik günlük ortalamalar
    let trend = 0, trendDirection = 'STABLE';
    const dailyAvgs = [];
    for (let d = -6; d <= 0; d++) {
        const start = hourlyStartIdx + (d * 24);
        const end = start + 24;
        if (start < 0) continue;
        const slice = sst.slice(Math.max(0, start), end)
            .filter(t => t !== null && t !== undefined && !isNaN(t));
        if (slice.length >= 4) {
            dailyAvgs.push(slice.reduce((a, b) => a + b, 0) / slice.length);
        }
    }

    if (dailyAvgs.length >= 4) {
        // Basit lineer regresyon: y = a + b*x, b = trend (°C/gün)
        const n = dailyAvgs.length;
        const xs = Array.from({ length: n }, (_, i) => i);
        const xMean = xs.reduce((a, b) => a + b, 0) / n;
        const yMean = dailyAvgs.reduce((a, b) => a + b, 0) / n;
        const num = xs.reduce((sum, x, i) => sum + (x - xMean) * (dailyAvgs[i] - yMean), 0);
        const den = xs.reduce((sum, x) => sum + (x - xMean) ** 2, 0);
        trend = den > 0 ? parseFloat((num / den).toFixed(3)) : 0;

        if (trend >= 0.3) trendDirection = 'WARMING_FAST';
        else if (trend >= 0.1) trendDirection = 'WARMING';
        else if (trend <= -0.3) trendDirection = 'COOLING_FAST';
        else if (trend <= -0.1) trendDirection = 'COOLING';
        else trendDirection = 'STABLE';
    }

    // [YENİ 2026-08-06] TERMAL UYUM SICAKLIĞI — "balığın hafızası"
    // Balık, anlık suya değil son haftalarda YAŞADIĞI suya göre ayarlıdır (thermal
    // acclimation): metabolizma, enzim kinetiği ve iştah günler ölçeğinde yeniden
    // kalibre olur. 3 haftadır 27°C'de yaşayan çipura ile 22°C'den gelen çipura
    // aynı balık değildir. Bu değer, o "alışılmış" sıcaklığı temsil eder.
    //
    // Üstel ağırlık (τ=3 gün): dün bugüne yakın ağırlıkta, 7 gün önce ~%10.
    // Elimizde past_days=7 var; tam mevsimsel uyum için daha uzun pencere gerekir
    // ama yaz aylarında 7 günlük ortalama zaten mevsimsel seviyeyi yansıtır.
    const acclimTemp = calculateAcclimTemp(dailyAvgs);

    return { shock, change, direction, trend, trendDirection, dailyAvgs, acclimTemp };
}

// Termal uyum sıcaklığı — günlük SST ortalamalarının üstel ağırlıklı ortalaması.
// dailyAvgs[son] = bugün. En az 4 gün veri yoksa null (motor eski davranışa düşer).
function calculateAcclimTemp(dailyAvgs) {
    if (!Array.isArray(dailyAvgs) || dailyAvgs.length < 4) return null;
    const TAU_GUN = 3;
    const n = dailyAvgs.length;
    let pay = 0, payda = 0;
    for (let i = 0; i < n; i++) {
        const v = dailyAvgs[i];
        if (typeof v !== 'number' || isNaN(v)) continue;
        const yasGun = n - 1 - i;                  // 0 = bugün
        const w = Math.exp(-yasGun / TAU_GUN);
        pay += w * v;
        payda += w;
    }
    if (payda <= 0) return null;
    return parseFloat((pay / payda).toFixed(2));
}

// ── Date → KONUM-YEREL saat (0-24) ─────────────────────────────────────────
// [DÜZELTME - K2] SunCalc Date döndürür; .getHours() SUNUCUNUN saat diliminde
// (Render=UTC) okur. Oysa motorun tüm 'hour' değerleri KONUMUN yerel saatidir
// (timezone=auto veri + utc_offset_seconds). Bu uyuşmazlık DAWN/DUSK/NIGHT
// sınıflandırmasını Türkiye için 3 saat kaydırıyordu (şafak 02:00-03:30'a,
// akşam kuşağı NIGHT'a düşüyordu) → levrek/lüfer aktivite bonusları yanlış
// saatlere gidiyordu. Bu yardımcı, Date'i konum ofsetiyle yerel saate çevirir.
// Negatif-ofset (Greenwich batısı) güvenli modulo ile ele alınır.
function toLocalHour(d, utcOffsetSeconds = 0) {
    const s = ((d.getTime() / 1000 + utcOffsetSeconds) % 86400 + 86400) % 86400;
    return s / 3600;
}

// Zaman Dilimi — utcOff verilmezse 0 varsayılır (UTC sunucuda eski davranışla birebir;
// tüm çağrı noktaları artık gerçek konum ofsetini geçirir).
function getTimeOfDay(hour, sunTimes, utcOff = 0) {
    if (!sunTimes) return "DAY";
    const sunrise = toLocalHour(sunTimes.sunrise, utcOff);
    const sunset = toLocalHour(sunTimes.sunset, utcOff);
    const dawn = toLocalHour(sunTimes.dawn, utcOff);
    const dusk = toLocalHour(sunTimes.dusk, utcOff);

    if (hour >= dawn - 0.5 && hour < sunrise + 0.5) return "DAWN";
    if (hour >= sunset - 0.5 && hour < dusk + 0.5) return "DUSK";
    if (hour >= sunrise + 0.5 && hour < sunset - 0.5) return "DAY";
    return "NIGHT";
}

/**
 * [madde 3 — 2026-08-11] Bir GÜNÜN gündüz ve gece hava sıcaklığı ortalaması.
 *
 * NEDEN GEREKTİ: 7 günlük tahminde her gün, kullanıcının ANALİZ YAPTIĞI SAATİN
 * sıcaklığını gösteriyordu (server.js:5462 → hourlyStartIdx + correctedClickHour).
 * Gece 03:00'te analiz yapan kullanıcı yedi gün boyunca 03:00 sıcaklığını
 * görüyordu; ağustosta bu ~22°C, oysa günün gerçeği 24-34°C. Tek bir sayı
 * günün tamamını temsil edemez — bu yüzden ikiye ayrılıyor.
 *
 * GÜNDÜZ/GECE SINIRI: getTimeOfDay ile AYNI tanım (SunCalc + gerçek yerel ofset).
 * Sabit saat (ör. 07-19) kullanmadım; sistemin başka hiçbir yerinde öyle
 * tanımlanmıyor ve iki farklı "gündüz" tanımı olması karışıklık yaratırdı.
 * DAWN ve DUSK gündüze sayılıyor: kullanıcı için "gün ışığı var mı" sorusu bu.
 *
 * @param hourly            weather.hourly (timezone=auto → yerel saatler)
 * @param gunBaslangicIdx   o günün 00:00'ına denk gelen saatlik indeks
 * @param date              o gün (SunCalc için)
 * @param lat, lon          konum
 * @param utcOff            gerçek UTC ofseti (saniye)
 * @returns {{gunduz: number|null, gece: number|null}}
 *          Veri yoksa null döner, 0 DEĞİL (bkz. CLAUDEKONSOLTALIMATI §2.1).
 */
function gunGeceSicaklikOrt(hourly, gunBaslangicIdx, date, lat, lon, utcOff) {
    const dizi = hourly && hourly.temperature_2m;
    if (!Array.isArray(dizi)) return { gunduz: null, gece: null };
    let sunTimes = null;
    try { sunTimes = SunCalc.getTimes(date, parseFloat(lat), parseFloat(lon)); } catch (e) { sunTimes = null; }

    let gT = 0, gN = 0, nT = 0, nN = 0;
    for (let hh = 0; hh < 24; hh++) {
        const v = dizi[gunBaslangicIdx + hh];
        if (typeof v !== 'number' || !isFinite(v)) continue;   // eksik saati atla
        const mod = getTimeOfDay(hh, sunTimes, utcOff);
        if (mod === 'NIGHT') { nT += v; nN++; } else { gT += v; gN++; }
    }
    return {
        gunduz: gN > 0 ? parseFloat((gT / gN).toFixed(1)) : null,
        gece:   nN > 0 ? parseFloat((nT / nN).toFixed(1)) : null
    };
}

// Solunar Pencere
//
// [DÜZELTİLDİ 2026-08-13 — madde 4.28] Eski hali:
//     const transit = (moonTimes.rise.getTime() + moonTimes.set.getTime()) / 2;
//
// `SunCalc.getMoonTimes` bir TAKVİM GÜNÜ içindeki doğuş/batışı döndürür ve bu
// ikisi AYNI GEÇİŞE ait olmak ZORUNDA DEĞİLDİR. Ay her gün ~50 dk geç doğduğu
// için ayın yaklaşık yarısında batış damgası doğuştan ÖNCE gelir; o günlerde
// orta nokta transit değil, ayın AYAK ALTINDA olduğu an oluyordu.
//
// ÖLÇÜM (İzmir, 30 gün, yer gerçeği = ay yüksekliği dakika dakika taranarak):
//   1 saatten fazla hatalı gün : 14/28 — TAM YARISI
//   ortalama hata              : 6,21 saat   ·   en büyük hata: 12,52 saat
// Major penceresi ±1 saat olduğu için bu hata onu tamamen ıskalatıyordu; üstelik
// major, tetikleyici katmanındaki EN BÜYÜK tek bonus (+4 ham puan).
//
// ÇÖZÜM: `now`'u İÇİNE ALAN geçişi bul (doğuş ≤ now ≤ batış) ve transit'i O
// GEÇİŞİN orta noktası al. Ay ufkun altındaysa geçiş yoktur → major da yoktur;
// bu doğrudur, çünkü üst geçiş tanımı gereği geçişin içindedir.
// Olaylar komşu günlerden de toplanıyor (3 çağrı), çünkü `now`'u içine alan
// geçişin doğuşu bir önceki takvim gününde olabilir.
//
// KARAR DÜZEYİNDE ÖLÇÜM (4 nokta × 45 gün × 72 örnek = 12.960 karar):
//   ESKİ : %92,17 isabet — 512 yanlış pozitif, 503 yanlış negatif
//   YENİ : %99,34 isabet —  71 yanlış pozitif,  14 yanlış negatif
// Kalan ~%0,66: orta nokta, gerçek üst geçişin YAKLAŞIĞIdır (geçiş boyunca
// deklinasyon değiştiği için tam simetrik değil). Pencere sınırına denk gelen
// örneklerde karar dönebiliyor. Gerçek tepe noktasını aramak ~100× pahalıya
// mal olurdu; bu fonksiyon tarama noktası başına çağrılıyor.
//
// KLASİK SOLUNAR'A TAM UYUM YAPILMADI — bilinçli. Aldrich günde İKİ major
// tanımlar (ay tepede + ay ayak altında); onu eklemek major süresini
// 1,87 → 4,69 sa/gün, yani 2,51× artırırdı ve +4 bonusu günde 2,83 saat daha
// fazla dağıtırdı. Bu bir HATA DÜZELTMESİ değil ÖZELLİK DEĞİŞİKLİĞİ olur ve
// skor dağılımını kaydırır; ayrı ölçüm ve karar ister (bkz. ACIK-ISLER 4.28).
function getSolunarWindow(date, lat = 41.0, lon = 29.0) {
    const now = date.getTime();
    let isMajor = false, isMinor = false;

    // Komşu günler dâhil tüm doğuş/batış olayları, zaman sırasında.
    const olaylar = [];
    for (const kayma of [-1, 0, 1]) {
        const t = SunCalc.getMoonTimes(new Date(now + kayma * 86400000), lat, lon);
        if (t.rise) olaylar.push({ tip: 'r', t: t.rise.getTime() });
        if (t.set)  olaylar.push({ tip: 's', t: t.set.getTime() });
    }
    olaylar.sort((a, b) => a.t - b.t);
    // Komşu günlerden mükerrer gelen aynı olayı ele.
    const tekil = olaylar.filter((x, i) =>
        i === 0 || x.t - olaylar[i - 1].t > 60000 || x.tip !== olaylar[i - 1].tip);

    // [KALİBRASYON] Major pencere ay transiti ±1.0 saat (klasik Solunar Tabloları,
    // Aldrich & Aldrich). Eski ±1.5 saat çok genişti: +4 puanlık major bonusu günde
    // ~6 saate yayılıp ayırt ediciliğini kaybediyordu. Minor pencere (±0.75 sa) aynı.
    for (let i = 0; i < tekil.length - 1; i++) {
        if (tekil[i].tip === 'r' && tekil[i + 1].tip === 's'
            && tekil[i].t <= now && now <= tekil[i + 1].t) {
            const transit = (tekil[i].t + tekil[i + 1].t) / 2;
            if (Math.abs(now - transit) / 36e5 < 1.0) isMajor = true;
            break;
        }
    }

    // Minor: doğuş ve batış anları. Artık komşu günlerin olayları da taranıyor;
    // eskiden gece yarısını aşan pencereler kayboluyordu. Ölçülen etki küçük:
    // 2,84 → 2,90 sa/gün (teorik beklenen 3,00 = 2 olay × 1,5 sa).
    for (const o of tekil) {
        if (Math.abs(now - o.t) / 36e5 < 0.75) { isMinor = true; break; }
    }

    return { isMajor, isMinor };
}

// [KALDIRILDI] getMoonPhaseMultiplier — hiçbir yerden çağrılmayan ölü fonksiyondu.
// Ay etkisi calculateFishScore içinde yalnızca moonlightIntensity üzerinden uygulanıyor
// (double-dipping'i önlemek için). İkinci bir ay-fazı çarpanı bilerek devre dışı.

// Asemptotik tetikleyici harmanlama (Limitlere doygunlukla yaklaşır)
function asymptoticTriggerSum(rawSum) {
    /**
     * [BİLİMSEL NOT - V2.2]: DeepSeek/Claude sentezi.
     * Bonuslar daha zor kazanılır (Div: 18), cezalar daha hızlı etki eder (Div: 3).
     */
    if (rawSum >= 0) {
        return 12 * (1 - Math.exp(-rawSum / 18));
    } else {
        return -12 * (1 - Math.exp(rawSum / 3));
    }
}

// (Mükerrer oksijen ve upwelling fonksiyonları kaldırıldı, yukarıdaki calculateOxygen/calculateUpwelling kullanılıyor)

/**
 * applyLightAttenuation (Işık Sönümlemesi)
 * Beer-Lambert kanunu kullanarak ışık şiddetini derinliğe göre azaltır.
 */
function applyLightAttenuation(intensity, depth, chlorophyll) {
    if (depth < 2) return intensity;
    const k = 0.1 + (chlorophyll || 0.1) * 0.05; // Sönümleme katsayısı (bulanıklığa bağlı)
    return intensity * Math.exp(-k * depth);
}

// Hava Durumu Özeti
function getWeatherCondition(rain, wind, cloud, clarity, timeMode) {
    rain = safeNum(rain); wind = safeNum(wind);
    cloud = safeNum(cloud); clarity = safeNum(clarity);

    // Key döndür, frontend'de çevirilecek
    if (wind > 45) return "STORM_RISK";
    if (wind > 30) return "VERY_WINDY";
    if (wind > 20) return "WINDY";
    if (rain > 5) return "HEAVY_RAIN";
    if (rain > 1) return "RAINY";
    if (clarity < 30) return "FOGGY";
    if (cloud > 85) return "OVERCAST";
    if (cloud > 50) return "PARTLY_CLOUDY";
    if (cloud > 20) return "SLIGHTLY_CLOUDY";
    // FIX: Gece saatlerinde CLEAR_SUNNY yerine CLEAR_NIGHT döndür
    if (timeMode === 'NIGHT' || timeMode === 'DUSK') return "CLEAR_NIGHT";
    return "CLEAR_SUNNY";
}

// Bölge Tespiti — poligon tabanlı (tr-sea-regions.json)
// Fallback: dosya yüklenemezse eski koordinat kutusu yöntemi
function getRegion(latRaw, lonRaw) {
    const lat = parseFloat(latRaw);
    const lon = parseFloat(lonRaw);

    // 1. Poligon yöntemi (Türkiye Detaylı)
    if (_seaRegionFeatures.length > 0) {
        for (const feature of _seaRegionFeatures) {
            if (_pointInFeature(lat, lon, feature)) {
                return feature.properties.name;
            }
        }
    }

    // 2a. [4.14 — 2026-08-11] BİSKAY DÜZELTMESİ.
    // species.js'teki iki kutu çakışıyor:
    //   "Batı/Orta Akdeniz"       lat 30–45, lon  −6..20
    //   "İber Atlantiği & Biskay" lat 36–46, lon −10..−1
    // Çakışma alanı lat 36–45, lon −6..−1 ve Akdeniz kutusu tür sırasında ÖNCE
    // geldiği için kazanıyor. Sonuç: Bilbao (43.40, −3.00) ve Gijón (43.60, −5.70)
    // "Batı/Orta Akdeniz" dönüyordu — ikisi de Biskay Körfezi'nde, Atlantik'te.
    //
    // KUTU SIRASINI DEĞİŞTİRMEK ÇÖZÜM DEĞİL: aynı çakışma bandında Málaga
    // (36.60, −4.40), Almería ve bütün Costa del Sol var; Biskay'ı öne almak
    // İspanya'nın GÜNEY kıyısını Atlantik yapardı — bir hatayı daha büyüğüyle
    // değiştirmek olurdu.
    // KUTULARIN KENDİSİ DE DEĞİŞTİRİLMEDİ: habitatBboxes tür parametresidir
    // (bkz. CLAUDEKONSOLTALIMATI §3) ve isInHabitat onları doğrudan okur;
    // daraltmak hangi türün nerede listeleneceğini değiştirirdi.
    //
    // Bunun yerine yalnız İSİM yolu düzeltiliyor. lat 42.5–46 & lon −6..−1
    // bandında Akdeniz suyu YOKTUR (o enlemde Akdeniz lon > 2'de başlar,
    // Aslan Körfezi); bant İspanya'nın kuzey kıyısı + Fransa Atlantik kıyısıdır.
    //
    // ÜST SINIR 46 ŞART — ilk denemede yoktu ve test kırmızı verdi: sınırsız
    // bırakınca lon −6..−1 bandı Cornwall, Galler ve batı İskoçya'yı da yakalayıp
    // "Birleşik Krallık Kıyıları"nı "İber Atlantiği & Biskay" yapıyordu (704 ızgara
    // noktası, 3 farklı geçiş). 46, Biskay kutusunun kendi lat2'si; Britanya
    // lat 50'den başlıyor, arada güvenli boşluk var.
    //
    // SKORA ETKİSİ YOK — ölçüldü (2026-08-11, Bilbao):
    //   getSalinity 35→35 · estimateDeepTemp 14→14 · thermocline 31→31 ·
    //   upwelling 0.09→0.09 · estimateCurrent 0.7→0.7 · safeWaterTemp 24→24
    //   isInHabitat 64 tür → 64 tür (eklenen/çıkan yok) · 64 türün 0'ı oynadı.
    // Sebebi: iki ad da server.js'te HİÇ geçmiyor (0 eşleşme), yalnız species.js
    // kutu adı olarak varlar; bölgeye bağlı tabloların hepsinde varsayılana
    // düşüyorlar. Bu satır sadece kullanıcının gördüğü etiketi düzeltir.
    if (lat >= 42.5 && lat <= 46.0 && lon >= -6.0 && lon <= -1.0) return 'İber Atlantiği & Biskay';

    // 2. Global BBox yöntemi (species.js habitatBboxes)
    if (_globalBboxFeatures.length > 0) {
        for (const bbox of _globalBboxFeatures) {
            if (lat >= bbox.lat1 && lat <= bbox.lat2 && lon >= bbox.lon1 && lon <= bbox.lon2) {
                return bbox.name;
            }
        }
    }

    // 3. Fallback — koordinat kutusu yöntemi
    const inTurkey = lat >= 35.8 && lat <= 42.2 && lon >= 25.5 && lon <= 44.8;
    if (!inTurkey) return 'AÇIK DENİZ';
    if (lat > 40.5 && lon < 32.0 && lon > 26.0) return 'MARMARA';
    if (lat > 40.5 && lon >= 32.0) return 'KARADENİZ';
    if (lat <= 40.5 && lat > 36.0 && lon < 30.0) return 'EGE';
    if (lat <= 37.0 && lon >= 30.0) return 'AKDENİZ';
    if (lat > 37.0 && lat <= 40.5 && lon >= 30.0 && lon < 36.0) return 'AKDENİZ';
    return 'TÜRKİYE';
}

// ═══════════════════════════════════════════════════════════════════════════
// KIYI YERLEŞİM ETİKETİ — SADECE GÖRÜNTÜLEME (bilimsel regionName'i ETKİLEMEZ)
// ─────────────────────────────────────────────────────────────────────────────
// En yakın adlandırılmış kıyı noktasını (tr-coastal-localities.json, 185 doğrulanmış
// ilçe/il noktası) bulur ve mesafeye göre "X Kıyıları" / "X Açıkları" üretir.
// Hiçbir eşiği geçemezse null döner (çağıran kod bu durumda basin adına düşer).
//   - ≤12km  → "{İlçe} Kıyıları"  (kıyıya çok yakın nokta)
//   - ≤45km  → "{İlçe} Açıkları"  (o ilçenin açıklarında sayılır, ama kıyı değil)
//   - >45km  → null (hiçbir yerleşime yeterince yakın değil — basin adı kullanılır)
// ═══════════════════════════════════════════════════════════════════════════
const COASTAL_LABEL_NEAR_KM = 12;
const COASTAL_LABEL_FAR_KM = 45;

function getCoastalLocality(lat, lon, lang = 'tr') {
    if (_coastalLocalityFeatures.length === 0) return null;
    const latF = parseFloat(lat), lonF = parseFloat(lon);
    if (isNaN(latF) || isNaN(lonF)) return null;

    // [2026-12-29] Önce gerçek kıyı çizgisi: en yakın kıyının ilçesi, kıyıya yakınsa köy/belde
    // adı da ("Kaş Kalkan Kıyıları"). Mesafe ilçe merkezine değil KIYIYA ölçülür; eskiden kıyı
    // dibindeki noktaların %53'ü "Açıkları" yazıyordu. 185 noktalık Türkiye listesi yalnız
    // kiyi-cizgisi.json yoksa kullanılır; yurt dışı noktalar yarışmaya devam eder.
    const cizgi = kiyiCizgisi.hazir ? kiyiCizgisi.kiyiAdi(latF, lonF, COASTAL_LABEL_FAR_KM) : null;
    let nearest = null, nearestDist = cizgi ? cizgi.km : Infinity;
    for (const f of _coastalLocalityFeatures) {
        if (kiyiCizgisi.hazir && !f.properties.ulke) continue;
        const [flon, flat] = f.geometry.coordinates;
        if (Math.abs(flat - latF) > 0.45) continue;   // 45 km'den uzak, haversine'e gerek yok
        const d = haversineKm(latF, lonF, flat, flon);
        if (d < nearestDist) { nearestDist = d; nearest = f; }
    }
    if (!nearest && cizgi) {
        const ad = (lang === 'en' && cizgi.en) || (lang === 'es' && cizgi.en) || (lang === 'el' && cizgi.el)
            || (cizgi.kiyi && cizgi.yer ? `${cizgi.ilce} ${cizgi.yer}` : cizgi.ilce);
        return kiyiEtiketi(ad, cizgi.kiyi, lang);
    }
    if (!nearest || nearestDist > COASTAL_LABEL_FAR_KM) return null;

    // Yurt dışı noktalarda dile göre ad (Tanca → Tangier / Tánger); Türkiye kayıtlarında
    // en/es/el alanı yok → eskisi gibi `ilce`.
    const pr = nearest.properties;
    const ilce = (lang === 'en' && pr.en) || (lang === 'es' && pr.es) || (lang === 'el' && pr.el) || pr.ilce;
    return kiyiEtiketi(ilce, nearestDist <= COASTAL_LABEL_NEAR_KM, lang);
}

function kiyiEtiketi(ad, near, lang) {
    if (lang === 'en') return `${ad} ${near ? 'Coast' : 'Offshore'}`;
    if (lang === 'es') return `${near ? 'Costa de' : 'Frente a'} ${ad}`;
    if (lang === 'el') return `${ad} ${near ? 'Ακτές' : 'Ανοιχτά'}`;
    return `${ad} ${near ? 'Kıyıları' : 'Açıkları'}`;
}

// ═══════════════════════════════════════════════════════════════════════════
// KIYI AÇISI (Coastline Angle) — dip akıntısı riski ve dalga-kıyı hizası için
// ─────────────────────────────────────────────────────────────────────────────
// Gerçek bir kıyı-teğet (tangent) hesabı yerine, EN YAKIN KIYI POLİGON KÖŞESİNE
// olan yön kullanılıyor: bir deniz noktası için "en yakın kıyı köşesi" pratikte
// neredeyse her zaman o noktanın gerçekten baktığı kıyı şeridi üzerindedir (il
// poligonunun iç/idari sınır köşeleri çok daha uzaktadır). Bu yön, düzgün/az
// kavisli bir kıyı şeridi için kıyı-normaline (kıyıya dik eksene) makul bir
// yaklaşıklıktır — kesin bir GIS kıyı-teğet hesabı değildir, ama iki kullanım
// alanı için de (dalga baş-başa mı vuruyor, akıntı kıyıdan denize mi gidiyor)
// yeterli hassasiyettedir.
// ═══════════════════════════════════════════════════════════════════════════

// Büyük daire ilk yön açısı (bearing), 0-360°, kuzeyden saat yönünde.
function bearingBetween(lat1, lon1, lat2, lon2) {
    const toRad = d => d * Math.PI / 180;
    const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
    const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
        Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
    const brng = Math.atan2(y, x) * 180 / Math.PI;
    return (brng + 360) % 360;
}

// İki yön arasındaki dairesel fark, 0-180° (yönden bağımsız, en kısa açı).
function angularDiff(a, b) {
    const d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
}

// ═══════════════════════════════════════════════════════════════════════════
// AÇIK SU YAYI — dalga yönü fiziksel olarak mümkün mü?
// ─────────────────────────────────────────────────────────────────────────────
// SORUN (kullanıcı bildirdi, 2026-08-11): Selçuk yakınında 2,1 m derinlikte bir
// koy noktasında uygulama dalganın 288°'den (BKB) geldiğini gösteriyordu. O yönde
// 1 km'de 59 m, 2 km'de 230 m yükseklikte KARA var. Karada dalga üremez.
//
// SEBEBİ KOD DEĞİL: Open-Meteo dalga ızgarası ~5 km; küçük koylar ızgarada yok,
// hücrenin değeri açık denizden miras kalıyor. İstemcinin ±180 çevrimi de DOĞRU —
// ölçüldü: 137 örneklemde (4 okyanus, kuvvetli rüzgâr denizi) wave_direction
// rüzgârla aynı konvansiyonda, ortalama fark 6°, yani "dalganın GELDİĞİ yön".
//
// ÖLÇÜM: yüksekliği 0 ile doğrulanmış 15 kıyı noktasının 3'ünde (%20) kaynak
// yönü 3 km içinde karanın üstüne düşüyor.
//
// NEDEN KIYI NORMALİ TAHMİN EDİLMİYOR: önce "kara yönlerinin vektör ortalaması"
// denendi ve DOĞRULANAMADI — koyda bu, kıyı normalini değil kara kütle merkezini
// verir (Çeşme 112°, Antalya 56° sapma ölçüldü). Onun yerine tartışmasız olan
// kural uygulanıyor: DALGA ANCAK SU OLAN BİR YÖNDEN GELEBİLİR (fetch şart).
//
// YÖNTEM: 16 yönde 0,5/1/2/3 km örneklenir; hiç kara görmeyen yönler "açık su
// yayı"dır. Model yönü bu yayın dışındaysa yaya en yakın geçerli yöne kaydırılır.
// Yay boşsa veya 16/16 açıksa DOKUNULMAZ — açık denizde model zaten doğrudur.
//
// MALİYET: tek Open-Meteo elevation isteği (64 nokta, sınır 100). Kıyı şeridi
// değişmediği için 30 gün önbelleklenir; anahtar ~1 km ızgara.
const acikSuCache = new NodeCache({ stdTTL: 2592000, checkperiod: 86400 }); // 30 gün
const ACIK_SU_SEKTOR = 16;
const ACIK_SU_ADIMLAR = [0.5, 1, 2, 3];

// [FETCH 2026-08-14] Aynı istekte 5 ve 8 km de örnekleniyor: 16×6 = 96 nokta,
// Open-Meteo elevation sınırı 100 → EK MALİYET YOK, tek istek aynı kalıyor.
//
// NEDEN GEREKLİ: dalga yüksekliği, rüzgârın üzerinden estiği açık su mesafesiyle
// (fetch) sınırlıdır. 3 km'lik örnekleme "kapalı mı" sorusunu yanıtlıyordu ama
// "ne kadar kapalı" sorusunu yanıtlamıyordu — dalga tavanı için o lazım.
//
// ÖNEMLİ: `acik` ve `karaKm` alanlarının anlamı DEĞİŞMEDİ (hâlâ yalnız ≤3 km
// adımlarından üretiliyor). Dalga yönü düzeltmesi (dalgaYonuDuzelt) onlara
// bakıyor; 5-8 km eklenseydi 3 km'de açık olan bir yön "kara" sayılabilir ve
// düzeltme sessizce gerilerdi. Yeni bilgi AYRI alanda: `fetchKm`.
const ACIK_SU_FETCH_ADIMLAR = [0.5, 1, 2, 3, 5, 8];
const FETCH_AZAMI_KM = 8;   // örneklemenin ulaştığı en uzak mesafe

function _yayKaydir(la, lo, bearing, km) {
    const R = 6371, d = km / R, b = bearing * Math.PI / 180, rl = la * Math.PI / 180;
    const l2 = Math.asin(Math.sin(rl) * Math.cos(d) + Math.cos(rl) * Math.sin(d) * Math.cos(b));
    const o2 = lo * Math.PI / 180 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(rl),
                                               Math.cos(d) - Math.sin(rl) * Math.sin(l2));
    return [l2 * 180 / Math.PI, o2 * 180 / Math.PI];
}

// Kara görmeyen yönlerin listesi, veya null (istek başarısız — hiçbir şey yapılmaz).
async function acikSuYayiGetir(lat, lon) {
    const latF = parseFloat(lat), lonF = parseFloat(lon);
    if (isNaN(latF) || isNaN(lonF)) return null;
    const key = 'yay_' + latF.toFixed(2) + '_' + lonF.toFixed(2);
    const hit = acikSuCache.get(key);
    if (hit !== undefined) return hit;

    const ps = [], meta = [], ADIM_OF = [];
    for (let sIdx = 0; sIdx < ACIK_SU_SEKTOR; sIdx++) {
        const b = sIdx * (360 / ACIK_SU_SEKTOR);
        for (const km of ACIK_SU_FETCH_ADIMLAR) {
            ps.push(_yayKaydir(latF, lonF, b, km)); meta.push(b); ADIM_OF.push(km);
        }
    }
    try {
        const qs = 'latitude=' + ps.map(p => p[0].toFixed(4)).join(',')
            + '&longitude=' + ps.map(p => p[1].toFixed(4)).join(',');

        // [2026-08-14] ÜCRETLİ UÇ ÖNCE, ücretsiz YEDEK.
        //
        // Bu çağrı eskiden yalnız `api.open-meteo.com` (ücretsiz, anahtarsız)
        // kullanıyordu — oysa diğer her istek customer-api üzerinde (1M/gün).
        // Ücretsiz uçta dakikalık sınır var ve dolduğunda burası null dönüyor.
        //
        // ÖNCEDEN ÖNEMSİZDİ: yay yalnız dalga YÖNÜ çizimini düzeltiyordu,
        // gelmezse çizim eski hâlinde kalıyordu. ARTIK KRİTİK: dalga YÜKSEKLİĞİ
        // tavanı da buna bağlı. Yay gelmezse Boğaz sessizce 2,08 m'ye geri döner
        // — yani düzelttiğimiz hatanın ta kendisine.
        //
        // Sıra bilerek "ücretli → ücretsiz": customer-api bu ucu desteklemiyorsa
        // davranış bugünküne düşer, daha kötüye gitmez.
        const adaylar = [];
        if (OM_PAID && OM_API_KEY) adaylar.push(omKey(`https://${OM_HOST}/v1/elevation?${qs}`));
        adaylar.push(`https://api.open-meteo.com/v1/elevation?${qs}`);

        // 2,5 sn: kullanıcı yeni bir konumda bunu BEKLİYOR. Uzun timeout, servis
        // yavaşladığında her yeni koordinata gecikme bindirir (NOAA'da aynı ders
        // alınmıştı: 5 sn → 2 sn). Gelmezse düzeltme yapılmaz, analiz sürer.
        // Hazar'da kıyı −29 m'de: aşağıdaki "yükseklik > 0 = kara" kuralı alçak kıyıyı deniz
        // sayardı. Yerel ızgara aynı işareti verir (kara = 1) ve ağ isteği gerekmez.
        const hz = ps.map(p => hazarDerinlik(p[0], p[1]));
        let el = hz.every(v => v !== undefined) ? hz : null;
        for (const url of (el ? [] : adaylar)) {
            const r = await fetchWithTimeout(url, 2500);
            if (!r || !r.ok) {
                console.log(`[YAY] elevation başarısız (${r ? r.status : 'yanıt yok'}) — ${url.split('?')[0]}`);
                continue;
            }
            const j = await r.json();
            if (Array.isArray(j?.elevation) && j.elevation.length === ps.length) { el = j.elevation; break; }
            console.log(`[YAY] elevation beklenmeyen yanıt — ${url.split('?')[0]}`);
        }
        if (!el) {
            // SESSİZ BAŞARISIZLIK YASAK: bu satır olmadan "açık deniz olduğu için
            // tavan uygulanmadı" ile "yay gelmediği için uygulanamadı" ayırt
            // edilemiyordu. 2026-08-14'te tam bu belirsizlik yaşandı.
            console.warn(`[YAY] ⚠️ Açık su yayı alınamadı (${latF.toFixed(4)},${lonF.toFixed(4)}) `
                + `— dalga yönü düzeltmesi VE fetch tavanı bu istekte uygulanmayacak`);
            return null;
        }
        // Her yön için: kara İLK hangi mesafede çıkıyor (yoksa null).
        // Mesafe lazım çünkü sığ suda çizim EN YAKIN karaya kilitlenecek.
        //
        // İKİ AYRI ÖLÇÜM, BİLEREK:
        //   acik / karaKm → yalnız ≤3 km adımları. ANLAMI DEĞİŞMEDİ; dalga yönü
        //                   düzeltmesi bunlara bakıyor, gerilememeli.
        //   fetchKm       → 8 km'ye kadar. Dalga TAVANI için; null = 8 km'de
        //                   hâlâ açık (yani fetch ≥ 8 km).
        const acik = [], karaKm = {}, fetchKm = {};
        for (let sIdx = 0; sIdx < ACIK_SU_SEKTOR; sIdx++) {
            const b = sIdx * (360 / ACIK_SU_SEKTOR);
            let ilkKaraTum = null;      // tüm adımlar (fetch için)
            for (const km of ACIK_SU_FETCH_ADIMLAR) {
                for (let i = 0; i < meta.length; i++) {
                    if (meta[i] === b && ps[i] && ADIM_OF[i] === km
                        && typeof el[i] === 'number' && el[i] > 0) { ilkKaraTum = km; break; }
                }
                if (ilkKaraTum !== null) break;
            }
            fetchKm[b] = ilkKaraTum;    // null = 8 km'de açık

            // Eski davranış birebir: yalnız ≤3 km'de kara varsa "kara" sayılır.
            const ilkKara3 = (ilkKaraTum !== null && ilkKaraTum <= 3) ? ilkKaraTum : null;
            if (ilkKara3 === null) acik.push(b); else karaKm[b] = ilkKara3;
        }
        const sonuc = { acik, karaKm, fetchKm };
        acikSuCache.set(key, sonuc);
        return sonuc;
    } catch (e) {
        return null;   // veri yoksa uydurmuyoruz — düzeltme uygulanmaz
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// FETCH-SINIRLI DALGA TAVANI  [2026-08-14]
// ═══════════════════════════════════════════════════════════════════════════
// SORUN (kullanıcı bildirdi): İstanbul Boğazı 41.1747,29.0844 — deniz ayna gibi,
// uygulama 2,08 m dalga diyordu.
//
// SEBEBİ: Open-Meteo dalga ızgarası Boğaz'ı GÖREMİYOR. Boğaz 1–3 km geniş,
// hücre ~4,6 km; içerideki düğümler kara maskesine takılıyor ve API en yakın
// ISLAK düğümü döndürüyor. Ölçüldü: bu nokta 41.3750,29.1250 düğümünü
// kullanıyor — 22,5 km uzakta, AÇIK KARADENİZ'de. Şile açıklarıyla BİREBİR
// AYNI düğüm. Yani Boğaz'a Karadeniz'in dalgası yazılıyordu.
//
// SKOR ETKİSİ ÖLÇÜLDÜ: 56 Marmara türünde ortalama 20,1 puan; hedef türlerde
// 25,6 puan. Kırlangıç 19 → 58, Kolyoz 18 → 55. Kullanıcı "bugün olmaz" diyordu.
//
// FİZİK: dalga, rüzgârın üzerinden estiği açık su mesafesiyle (fetch) sınırlıdır.
// JONSWAP fetch-sınırlı bağıntısı:   Hs = 0.0016 · U · √(F/g)
// Boğaz'ın 5 km fetch'iyle 30 km/h rüzgârda azami 0,30 m — pencereden görülenle
// uyuşan değer bu.
//
// NE ZAMAN UYGULANIR — eşik TAHMİN DEĞİL, 14 noktada ölçülerek seçildi:
//     KAPALI (Boğaz, Haliç, İzmit, Gemlik, Çanakkale, İzmir Körfezi) → 0–2 / 16
//     AÇIK   (Çandarlı, Kuşadası, Şile, Ege ortası)                  → 5–16 / 16
// Eşik 2'de: kapalı suların hepsi yakalanıyor, açık kıyıların HİÇBİRİ
// yakalanmıyor. Açık kıyıda uygulamak tehlikeli olurdu — örneklememiz 8 km'de
// bitiyor, gerçek Ege fetch'i yüzlerce km; tavan dalgayı olduğundan DÜŞÜK
// gösterirdi. Yanılma yönümüz bilerek "dokunma" tarafında.
//
// TAVAN YALNIZ AŞAĞI ÇEKER: çağıran taraf min(model, tavan) uygular. Model
// zaten düşükse hiçbir şey olmaz — bu yüzden makul değer veren Haliç, Çanakkale,
// İzmir gibi yerlerde pratikte devreye girmez.
const FETCH_TAVAN_ACIK_YON_ESIK = 2;   // 16 yönün en fazla kaçı 8 km'de açık olabilir

function fetchDalgaTavani(yay, ruzgarKmh) {
    if (!yay || !yay.fetchKm) return null;                  // veri yok → dokunma
    if (typeof ruzgarKmh !== 'number' || !isFinite(ruzgarKmh) || ruzgarKmh < 0) return null;

    const yonler = Object.values(yay.fetchKm);
    if (yonler.length === 0) return null;

    // null = 8 km'de hâlâ açık. Çok sayıda açık yön varsa burası açık su:
    // gerçek fetch ölçebildiğimizden büyüktür, tavan uydurmak olur.
    const acikYon = yonler.filter(v => v === null).length;
    if (acikYon > FETCH_TAVAN_ACIK_YON_ESIK) return null;

    // EN UZUN fetch alınıyor (yönlerin ortalaması veya rüzgâr yönü değil):
    // kasıtlı olarak EN CÖMERT seçim. Rüzgâr yönü verisi sapabilir; en uzun
    // fetch'i almak, tavanı olabilecek en yüksek yerde tutar ve "gerçek dalgayı
    // bastırma" riskini asgariye indirir.
    const enUzunKm = Math.max(...yonler.map(v => v === null ? FETCH_AZAMI_KM : v));
    const U = ruzgarKmh / 3.6;                               // m/s
    const F = enUzunKm * 1000;                               // m
    const hs = 0.0016 * U * Math.sqrt(F / 9.81);

    return { tavanM: hs, fetchKm: enUzunKm, acikYon };
}

// ═══════════════════════════════════════════════════════════════════════════
// RÜZGÂR KALKANI  [2026-10-23]
// ═══════════════════════════════════════════════════════════════════════════
// Kullanıcının sorusu: "rüzgâr 25 km/s yazıyor ama bu kıyı rüzgâra kapalı mı?"
// Cevabın geometrisi ZATEN elimizde: acikSuYayiGetir her noktada 16 yönde
// karanın kaç km'de başladığını ölçüyor (fetchKm). Şimdiye kadar yalnız dalga
// tavanı için kullanılıyordu; burada saat saat RÜZGÂRIN GELDİĞİ yöne bakılıyor.
//
// Open-Meteo wind_direction_10m rüzgârın GELDİĞİ yöndür; fetchKm[b] de noktadan
// b yönüne doğru ölçülüyor — yani rüzgâr üstü mesafe doğrudan fetchKm[yön].
//
// Yön ±1 sektör (±22,5°) genişletilip EN UZUN mesafe alınıyor: rüzgâr yönü
// verisi sapabilir, "korunaklı" demek hata yaparsa insanı açık suya yollar.
// Yanılma yönü bilerek "açık" tarafında — fetchDalgaTavani ile aynı ilke.
//
// dalgaM YALNIZ RÜZGÂRIN o kıyıda kabartabileceği dalgadır (JONSWAP fetch-
// sınırlı, fetchDalgaTavani ile aynı bağıntı). Açık denizden gelen ölü dalga
// BU HESAPTA YOK; istemci kartın altında bunu ayrıca söylüyor.
//
// Eski istemciler bu alanı hiç almıyor: bkz. ruzgarKalkaniKapisi.
const KALKAN_SAKIN_KMH = 6;      // bunun altında rüzgâr dalga kabartmaz → 'SAKIN'
const KALKAN_KORUNAKLI_KM = 1;   // rüzgâr üstünde kara ≤1 km → 'KORUNAKLI'

function ruzgarKalkaniSaati(yay, ruzgarKmh, ruzgarYonu) {
    if (!yay || !yay.fetchKm) return null;                  // geometri yok → iddia yok
    if (typeof ruzgarKmh !== 'number' || !isFinite(ruzgarKmh) || ruzgarKmh < 0) return null;
    if (ruzgarKmh < KALKAN_SAKIN_KMH) return { d: 'SAKIN', km: null, dalgaM: null };
    if (typeof ruzgarYonu !== 'number' || !isFinite(ruzgarYonu)) return null;

    const adim = 360 / ACIK_SU_SEKTOR;
    const merkez = Math.round((((ruzgarYonu % 360) + 360) % 360) / adim) % ACIK_SU_SEKTOR;
    let enUzun = 0;
    for (const k of [-1, 0, 1]) {
        const v = yay.fetchKm[((merkez + k + ACIK_SU_SEKTOR) % ACIK_SU_SEKTOR) * adim];
        if (v === undefined) return null;                   // beklenmeyen biçim → dokunma
        if (v === null) return { d: 'ACIK', km: null, dalgaM: null };   // 8 km'de hâlâ deniz
        if (v > enUzun) enUzun = v;
    }
    const U = ruzgarKmh / 3.6;
    const hs = 0.0016 * U * Math.sqrt(enUzun * 1000 / 9.81);
    return {
        d: enUzun <= KALKAN_KORUNAKLI_KM ? 'KORUNAKLI' : 'YARI',
        km: enUzun,
        dalgaM: parseFloat(hs.toFixed(2))
    };
}

// Çizim için dalga yönü düzeltmesi (açık su yayı + sığ suda dönme) — bkz. dalgayonu.js.
const { dalgaYonuDuzelt } = require('./dalgayonu');

// ── KIYI NORMALİ: açık su yayından ────────────────────────────────────────
// Aşağıdaki getShoreNormalBearing İL SINIRI poligonlarının köşelerine bakıyor.
// Ölçüldü (6 doğrulanmış deniz noktası): ortalama sapma 67,1°, biri null,
// ikisi 100°'den fazla ters (Fethiye 148°, Bodrum 113°). Sebep: o poligonlar
// idari sınır, kara sınırlarını da içeriyor ve kıyıda çok sadeleştirilmiş.
//
// Açık su yayı zaten her yönde karanın İLK çıktığı mesafeyi biliyor. En yakın
// karanın yönü = kıyıya doğru eksen (dalga en yakın kıyıya dik yaklaşır).
// Aynı 6 noktada ortalama sapma 6,3°, null yok. Kalan hata örnekleme
// çözünürlüğü: 16 sektör = 22,5° adım, yani ±11° kuantalama.
//
// Ek maliyet YOK — yay dalga yönü için zaten çekiliyor ve 30 gün önbellekte.
function kiyiNormaliYaydan(yay) {
    if (!yay || !yay.karaKm) return null;
    let enIyi = null, enKisa = Infinity;
    for (const b of Object.keys(yay.karaKm)) {
        const km = yay.karaKm[b];
        if (km < enKisa) { enKisa = km; enIyi = parseFloat(b); }
    }
    if (enIyi === null) return null;
    return { onshoreBearing: enIyi, distanceKm: enKisa, kaynak: 'YUKSEKLIK' };
}

// Kıyının baktığı yön. Sıra: gerçek kıyı çizgisi (Türkiye ve Yunanistan), çizginin
// kapsamadığı yerde açık su yayı, o da yoksa il sınırı. [2026-12-31] Eskiden yay öndeydi;
// 16 yönlü olduğu ve eşit uzaklıkta ilk yönü seçtiği için canlıda bakılan 21 noktanın 6'sında
// 35°'den çok sapıyordu (Kaş 45° yerine 121°).
function kiyiYonuBul(lat, lon, yay) {
    const cizgi = kiyiCizgisi.hazir ? kiyiCizgisi.kiyiYonu(parseFloat(lat), parseFloat(lon), 3) : null;
    return cizgi || kiyiNormaliYaydan(yay) || getShoreNormalBearing(lat, lon);
}

// Noktadan en yakın kıyı köşesine olan yön = "kıyıya doğru" (onshore) eksen.
// maxKm ötesinde hiçbir kıyı yeterince yakın değildir → null (özellik uygulanmaz).
// [DÜZELTME] 8km → 2km. Sahada ölçüldü: tr-cities.json'daki poligon bazı küçük
// koylarda (ör. Urla açıkları, 38.3829,26.8324) çok sadeleştirilmiş — en yakın
// köşe bile 3.62km uzakta ve tamamen yanlış bir yönde (WSW) çıkabiliyor, bu da
// "AÇI: 90°" gibi yanlış ama kendinden emin bir gösterime yol açıyordu (gerçek
// kıyı ~14° fark ile neredeyse tam dikti). 2km eşiği, veri seyrekse özelliği
// SESSİZCE devre dışı bırakır (null) — yanlış açı göstermekten iyidir.
const SHORE_BEARING_MAX_KM = 2;
function getShoreNormalBearing(lat, lon) {
    const latF = parseFloat(lat), lonF = parseFloat(lon);
    if (isNaN(latF) || isNaN(lonF)) return null;
    // [2026-12-29] Kaba il sınırı yerine gerçek kıyı çizgisi. Kıyıya 2 km'den yakın deniz
    // noktalarında eski yöntem %44'ünde yön bulamıyor, bulduklarının yarısında 45°'den çok yanılıyordu.
    // Kıbrıs kıyı çizgisi dosyada yok; orada eski yöntem (tr-cities.json KKTC sınırı) sürer.
    const kibris = latF < 35.8 && lonF > 32 && lonF < 34.8;
    if (kiyiCizgisi.hazir && !kibris) return kiyiCizgisi.kiyiYonu(latF, lonF, SHORE_BEARING_MAX_KM);
    if (_coastlineVertices.length === 0) return null;

    let nearestDist = Infinity, nearestLat = null, nearestLon = null;
    for (const [vLat, vLon] of _coastlineVertices) {
        const d = haversineKm(latF, lonF, vLat, vLon);
        if (d < nearestDist) { nearestDist = d; nearestLat = vLat; nearestLon = vLon; }
    }
    if (nearestDist > SHORE_BEARING_MAX_KM) return null;
    return {
        onshoreBearing: bearingBetween(latF, lonF, nearestLat, nearestLon), // noktadan kıyıya doğru
        distanceKm: parseFloat(nearestDist.toFixed(2))
    };
}

// ═══════════════════════════════════════════════════════════════════════════
// ÇEKEN AKINTI (Rip Current) RİSK TAHMİNİ — GÜVENLİK ÖZELLİĞİ
// ─────────────────────────────────────────────────────────────────────────────
// [BİLİMSEL DÜRÜSTLÜK NOTU]: NOAA/NWS'in resmi rip-current modelleri (LURCS —
// Lushine Rip Current Scale, 1991 — ve onun yerini alan olasılıksal makine
// öğrenmesi modeli) kapalı/özel sistemlerdir; tam puan tablosu bu oturumda
// erişilebilen kaynaklarda bulunamadı (birincil NWS PDF'leri erişime kapalıydı).
// Bu fonksiyon o tabloyu TAKLİT ETMİYOR. Bunun yerine, literatürde tekrar tekrar
// doğrulanmış NİTELİKSEL risk faktörlerini (Lushine 1991; NWS East Central
// Florida rip current programı) şeffaf, açıklanabilir bir formülle birleştiriyor:
//   1. Dalga YÜKSEKLİĞİ — eşiğin (0.3m) üstünde arttıkça risk artar.
//   2. Dalga PERİYODU — uzun periyotlu kabarma (swell, >10-12s) aynı yükseklikteki
//      kısa periyotlu rüzgar dalgasından ÇOK daha tehlikelidir (daha organize enerjik
//      kırılma → daha güçlü geri-akış kanalı). Literatürde en güçlü belirleyicilerden.
//   3. Kıyıya-DİK hiza (alignment) — dalga enerjisini ÇARPAN olarak etkiler (dalga
//      kıyıya paralel/oblik geldiğinde enerji dağılır, tam dik geldiğinde odaklanır).
//   4. Rüzgar — hız + kıyıya-dik bileşen, küçük ek katkı.
// GELGİT (tide) KASITLI OLARAK DAHİL EDİLMEDİ: LURCS ABD Atlantik kıyısı için
// geliştirildi (gelgit genliği ~1m+); Türkiye denizlerinde (Marmara/Karadeniz/Ege/
// Akdeniz) astronomik gelgit birkaç santimetreyle sınırlıdır — anlamlı katkısı yok.
// SINIRLAMA: Bu bir TAHMİNDİR — kum bariyerindeki gerçek bir kanal/boşluğu (gerçek
// rip oluşumunun fiziksel önkoşulu) TESPİT ETMEZ; yalnızca koşulların rip oluşumuna
// ne kadar UYGUN olduğunu ölçer. Resmi cankurtaran/sahil güvenlik uyarılarının,
// kırmızı bayrak sisteminin veya yerel bilginin YERİNE GEÇMEZ — çağıran kod ve
// kullanıcı arayüzü bunu her zaman açıkça belirtmelidir.
// ═══════════════════════════════════════════════════════════════════════════
function calculateRipCurrentRisk({ waveHeight, wavePeriod, windSpeed, windDir, waveDir, shoreBearing }) {
    if (shoreBearing === null || shoreBearing === undefined || isNaN(shoreBearing)) return null;
    const wave = safeNum(waveHeight);
    const period = safeNum(wavePeriod, 5);
    const wind = safeNum(windSpeed);
    const wDir = safeNum(waveDir);
    const windDirection = safeNum(windDir);

    // Dalganın/rüzgarın "ideal" geliş yönü: kıyıdan denize bakan eksen (shoreBearing'in tersi).
    const offshoreBearing = (shoreBearing + 180) % 360;
    const waveAlign = Math.max(0, Math.cos(angularDiff(wDir, offshoreBearing) * Math.PI / 180));   // 0..1
    const windAlign = Math.max(0, Math.cos(angularDiff(windDirection, offshoreBearing) * Math.PI / 180)); // 0..1

    // Periyot çarpanı: kısa rüzgar dalgası (~3s) 0.5x, uzun swell (≥12s) 1.6x
    const periodMult = 0.5 + Math.min(1.1, Math.max(0, (period - 3) / 9));

    // Yükseklik+periyot temel enerjisi (0-85), sonra kıyıya-dik hizaya göre ÇARPILIR
    // (enerji ancak kıyıya odaklanırsa organize bir geri-akışa dönüşür).
    const baseEnergy = Math.min(85, Math.max(0, (wave - 0.3) / 1.5) * 60 * periodMult);
    const alignmentMultiplier = 0.55 + 0.45 * waveAlign; // paralel/oblik dalga bile bir miktar risk taşır

    // Rüzgar küçük ek katkı (kıyıya dik ve güçlüyse kırılma enerjisini artırır)
    const windBonus = Math.min(15, (wind / 45) * 15 * (0.3 + 0.7 * windAlign));

    const raw = baseEnergy * alignmentMultiplier + windBonus;
    const score = Math.max(0, Math.min(100, Math.round(raw)));

    let level;
    if (score >= 65) level = 'HIGH';
    else if (score >= 35) level = 'MODERATE';
    else level = 'LOW';

    return { score, level, waveAlign: parseFloat(waveAlign.toFixed(2)) };
}

// [YENİ] calculateRipCurrentRisk() çıktısını, kullanıcıya gösterilecek yerelleştirilmiş
// bir güvenlik uyarısı nesnesine çevirir. riskResult null ise (shoreBearing çözülemediyse,
// yani açık deniz/kıyıdan uzak nokta) null döner — response şemasına hiçbir alan eklenmez.
function buildRipCurrentWarning(riskResult, lang = 'tr') {
    if (!riskResult) return null;
    const t = i18n(lang).safety;
    const messageKey = riskResult.level === 'HIGH' ? 'ripCurrentHigh'
        : riskResult.level === 'MODERATE' ? 'ripCurrentModerate'
        : 'ripCurrentLow';
    return {
        level: riskResult.level,           // 'LOW' | 'MODERATE' | 'HIGH'
        score: riskResult.score,           // 0-100
        message: t[messageKey],
        disclaimer: t.ripCurrentDisclaimer
    };
}

// [YENİ] getShoreNormalBearing() çıktısını API yanıtına konabilecek sade bir nesneye çevirir.
// İstemci (Android simülasyon görünümü) bu geometriyi çizim için kullanır:
//   onshore  = noktadan KIYIYA doğru yön (denizden karaya bakan eksen)
//   offshore = KIYIDAN DENİZE doğru yön — çeken akıntının (rip) fiziksel akış yönü
// info null ise (açık deniz / kıyıdan >8km / veri yok) null döner → yanıta alan eklenmez.
function serializeShoreBearing(info) {
    if (!info || typeof info.onshoreBearing !== 'number') return null;
    return {
        onshore: Math.round(info.onshoreBearing),
        offshore: Math.round((info.onshoreBearing + 180) % 360),
        distanceKm: info.distanceKm
    };
}

// ═══════════════════════════════════════════════════════════════════════════
// GLOBAL HABİTAT KONTROLÜ
// Türkiye türleri → fish.regions ile bölge eşleşmesi (mve mevcut sistem)
// Global türler   → fish.habitatBboxes ile koordinat kutusu eşleşmesi
//
// species.js'te regions:[] (boş dizi) olan türler global tür sayılır.
// habitatBboxes formatı:
//   [{ lat1, lon1, lat2, lon2, name }]  (lat1<lat2, lon1<lon2 olmalı)
// ═══════════════════════════════════════════════════════════════════════════
function isInHabitat(fish, lat, lon, regionName) {
    const latF = parseFloat(lat);
    const lonF = parseFloat(lon);

    // [2026-12-28] Gözlem türleri (yunus, balina, kaplumbağa, dugong, resif süs balıkları…)
    // av değildir; hiçbir noktada listelenmez ve puanlanmaz. Canlıda Ambon'da
    // "Pilot Balina" ilk üçte çıkıyordu. Analiz, arama ve tarama hep bu kapıdan geçer.
    if (fish.gozlemTuru === true) return false;

    // [2026-12-29] Ek kutu: tür burada DA vardır. habitatBboxes'tan farkı, kutunun dışında
    // türü gizlememesidir (aşağıdaki kurallar aynen sürer). Korfu için eklendi.
    if (Array.isArray(fish.ekKutular) && fish.ekKutular.some(b =>
        latF >= b.lat1 && latF <= b.lat2 && lonF >= b.lon1 && lonF <= b.lon2)) return true;

    // 1. ÖNCELİK: Koordinat Kutusu (Bbox) Kontrolü
    // Japonya, Florida veya belirli bir lokal bölge için en kesin yöntem.
    if (fish.habitatBboxes && fish.habitatBboxes.length > 0) {
        const inBbox = fish.habitatBboxes.some(b =>
            latF >= b.lat1 && latF <= b.lat2 &&
            lonF >= b.lon1 && lonF <= b.lon2
        );
        if (inBbox) return true; // Kutunun içindeyse göster

        // EĞER bbox'ı varsa ve bbox dışında isek, (ve global bir tür değilse) kesinlikle FALSE dön!
        // Bu sayede USA veya Japonya balıkları Akdeniz'e sızamaz.
        if (!fish.isGlobal) return false;
    }

    // 2. ÖNCELİK: Global Tür Kontrolü
    // Ahtapot, Kefal gibi kozmopolit türler için.
    if (fish.isGlobal === true) {
        return true; // Bölgeye bakma, biyolojik şartlar (sıcaklık vb.) karar versin
    }

    // 3. ÖNCELİK: Bölgesel/Endemik Kontrolü
    if (fish.regions && fish.regions.length > 0) {
        // [2026-12-29] Tür bölgenin yalnız bir parçasında yaşıyorsa (Kızıldeniz göçmenleri
        // gibi) species.js'teki dagilimSiniri uygulanır: enlemEnCok = bu enlemin kuzeyinde yok,
        // boylamEnAz = bu boylamın batısında yok. "EGE" etiketi tek başına Saros'u da kapsıyordu.
        const sinir = fish.dagilimSiniri;
        if (sinir) {
            if (typeof sinir.enlemEnCok === 'number' && latF > sinir.enlemEnCok) return false;
            if (typeof sinir.boylamEnAz === 'number' && lonF < sinir.boylamEnAz) return false;
        }

        if (fish.regions.includes(regionName)) return true;

        // Türkiye çokgenlerinin dışında kalan komşu sular (Yunan adaları, Kıbrıs, Levant,
        // Bulgaristan, Kırım). Tür, noktanın bulunduğu denizin türüyse gösterilir.
        // [2026-12-29] İki hata düzeltildi:
        //  1) 'Ege & Doğu Akdeniz' kutusu burada sayılmıyordu; Limasol ve Kandiye'de liste
        //     tek türe (Akya Çıplak) düşüyordu.
        //  2) Türkiye'nin 80 türü ayrım yapılmadan her yerde çıkıyordu: Atina'da yalnız
        //     Karadeniz'de yaşayan, Varna'da yalnız Ege'de yaşayan türler listeleniyordu.
        if (regionName === 'AÇIK DENİZ' || regionName === 'Ege & Doğu Akdeniz') {
            if (latF > 40.9 && latF < 47.5 && lonF > 27.3 && lonF < 42) {
                return fish.regions.includes('KARADENİZ');
            }
            if (latF > 30 && latF < 45 && lonF > 10 && lonF < 45) {
                if (fish.regions.includes('AKDENİZ')) return true;
                // Levant ve Kıbrıs'ta yalnız Akdeniz türleri; Yunan sularında Ege türleri de.
                return fish.regions.includes('EGE') && !(latF < 36.9 && lonF > 28.5);
            }
        }
    }

    // Hiçbir şart uymuyorsa (ve global değilse) gösterme
    return false;
}

// Tuzluluk — bölgesel taban + nehir ağzı düzeltmesi (bkz. rivermouth.js).
// lat/lon VERİLMEZSE eski davranış birebir korunur; böylece gözden kaçan bir
// çağrı yeri kalsa bile eskisi gibi çalışır (geriye dönük uyumlu).
function getSalinity(region, lat, lon) {
    const map = {
        'KARADENİZ': 18, 'MARMARA': 22, 'EGE': 38,
        'AKDENİZ': 39, 'AÇIK DENİZ': 35, 'TÜRKİYE': 30
    };
    const base = region === 'Hazar Denizi' ? hazarTuzluluk(lat) : (map[region] || 35);
    if (lat === undefined || lon === undefined || lat === null || lon === null) return base;
    const { w, drop } = riverInfluence(parseFloat(lat), parseFloat(lon));
    if (w <= 0) return base;
    // Alt sınır 2 ppt: tam tatlı su (0) fizyolojik olarak deniz türü modeli için
    // anlamsız, ayrıca calculateOxygen tuzluluğu bölen olarak kullanmıyor ama
    // sıfıra yakın değerler oksijen çözünürlüğünü abartır.
    return Math.max(2, Math.round((base - drop * w) * 10) / 10);
}

// Mevsim
//
// ┌─ [2026-09-01] EYLÜL YAZDAN SONBAHARA ALINDI (ACIK-ISLER §4.22) ─────────┐
// │ Eski sınırlar yılı eşit bölmüyordu: yaz 4 ay (Haz-Tem-Ağu-EYLÜL),      │
// │ sonbahar 2 ay (Eki-Kas). JS'te ay 0-tabanlı olduğu için `month <= 8`   │
// │ eylülü yaza katıyordu. Mevsim katmanı 22 puan; koca bir ay yanlış      │
// │ kovadaydı.                                                             │
// │                                                                        │
// │ ÖLÇÜLDÜ ÖNCE, SONRA DEĞİŞTİRİLDİ. §4.1b'de aynı gerekçeyle ("değerli   │
// │ türler listeye çıksın") ölçülmeden yapılan bir değişiklik, ölçüldüğünde │
// │ KÖTÜLEŞMİŞTİ (ilk 10'da değerli tür 61→51) ve geri alınmıştı. Bu kez   │
// │ aynı metrik önce koşturuldu — `tools/motor.js` ile motor server.js'ten │
// │ sökülüp, dosyaya dokunulmadan iki senaryo yan yana ölçüldü:            │
// │                                                                        │
// │   12 nokta · 15 Eylül · metrik: ilk 10'daki HEDEF tür sayısı           │
// │     mevcut (eylül=yaz)          : 68                                   │
// │     eylül=sonbahar (bu değişiklik): 72   ← +4, hiçbir noktada düşüş yok │
// │     yalnız kuzeyde sonbahar      : 69   ← denendi, daha zayıf          │
// │                                                                        │
// │ Girdiler motorun KENDİ iklim tablosundan değil, Open-Meteo Marine      │
// │ arşivinden alındı (2021-2025 eylül ortalaması): Karadeniz 23,4 ·       │
// │ Marmara 23,6 · Ege 25,1 · Akdeniz 29,0 °C. Kendi tablomuz Akdeniz'i    │
// │ ~2 °C soğuk gösteriyor, onunla ölçseydik girdi yanlı olurdu.           │
// │                                                                        │
// │ BÖLGESEL SINIR DENENDİ VE ELENDİ: "eylül Ege/Akdeniz'de sıcak,         │
// │ Karadeniz'de değil" sezgisi mutlak sıcaklıkta doğru (23,4 vs 29,0) ama │
// │ MEVSİMSEL KONUMDA değil — dört bölgede de eylül ağustosa ekimden 2-4   │
// │ kat daha yakın (Eyl−Ağu −0,8..−1,5 · Eyl−Eki +2,8..+3,5). Yani eylül   │
// │ her yerde eşit ölçüde "geç yaz"; bölgeye göre ayırmak kazancı yarıya   │
// │ indiriyordu.                                                           │
// │                                                                        │
// │ SICAKLIK KATMANIYLA ÇAKIŞMA YOK: sıcaklık (28 puan) ÖLÇÜLEN gerçek su  │
// │ sıcaklığını okuyor, bu katman (22 puan) DAVRANIŞI kodluyor. Eylülü     │
// │ sonbahar kovasına almak motora "su soğudu" dedirtmez.                  │
// │                                                                        │
// │ monthlyActivity'si olan 14 tür ETKİLENMEZ (~4105 önceliği): lüfer,     │
// │ palamut, çinekop, hamsi, uskumru, istavrit, sardalya, kolyoz,          │
// │ papalina, çaça, tirsi, aterin, yazılı orkinos, lahoz. Eylülün vitrin   │
// │ türleri zaten doğruydu; bu düzeltme dip/kıyı türlerini ilgilendirir.   │
// └────────────────────────────────────────────────────────────────────────┘
// [TROPİK 2026-12-01] Enlem kuşakları. Türkiye (36-42°K) ikisine de girmez → eski davranış birebir.
function ekvatorKusagi(lat) { const l = parseFloat(lat); return !isNaN(l) && Math.abs(l) < 10; }
function tropikKusak(lat) { const l = parseFloat(lat); return !isNaN(l) && Math.abs(l) < 23.5; }

function getSeason(month, lat = 40) {
    const isSouth = (lat < 0);
    if (month >= 2 && month <= 4) return isSouth ? "autumn" : "spring";
    if (month >= 5 && month <= 7) return isSouth ? "winter" : "summer";
    if (month >= 8 && month <= 10) return isSouth ? "spring" : "autumn";
    return isSouth ? "summer" : "winter";
}

// Ay Fazı İsmi
function getMoonPhaseName(phase, lang = 'tr') {
    const m = i18n(lang).moon;
    // [D1] Bantlar faz merkezlerine hizalandı: SunCalc'ta 0=yeniay, 0.5=dolunay TAM
    // değerdir. Eski bantlar yarım bant kaymıştı (ör. gerçek dolunay gecesi 0.49'da
    // "Şişkin Ay" yazıyordu). Her isim artık merkez±0.0625 bandını kapsar.
    if (phase < 0.0625 || phase >= 0.9375) return m.newMoon;
    if (phase < 0.1875) return m.crescentWaxing;
    if (phase < 0.3125) return m.firstQuarter;
    if (phase < 0.4375) return m.waxingGibbous;
    if (phase < 0.5625) return m.fullMoon;
    if (phase < 0.6875) return m.waningGibbous;
    if (phase < 0.8125) return m.lastQuarter;
    return m.crescentWaning;
}

// ═══════════════════════════════════════════════════════════════════════════
// AKTİVİTE SAATLERİ HESAPLAMA
// ═══════════════════════════════════════════════════════════════════════════

// [DÜZELTME - K2] utcOff eklendi: hem görüntülenen saatler (formatTime) hem ağırlık
// pencereleri (startHour/endHour) artık KONUMUN yerel saatinde üretilir. utcOff
// verilmezse 0 (UTC sunucuda eski davranış) — tüm çağrı noktaları ofseti geçirir.
function calculateActivityWindows(date, lat, lon, utcOff = 0) {
    const sunTimes = SunCalc.getTimes(date, lat, lon);

    // Gün doğumu ve batımı saatlerini al
    const sunrise = sunTimes.sunrise;
    const sunset = sunTimes.sunset;

    // Saat formatla (HH:MM) — konum-yerel
    const formatTime = (d) => {
        if (!d || isNaN(d.getTime())) return "--:--";
        const h = toLocalHour(d, utcOff);
        const hh = Math.floor(h), mm = Math.round((h - hh) * 60) % 60;
        return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    };

    // Sabah Suyu: Sunrise - 1 saat → Sunrise + 2 saat
    const morningStart = new Date(sunrise.getTime() - 60 * 60 * 1000);
    const morningEnd = new Date(sunrise.getTime() + 2 * 60 * 60 * 1000);

    // Akşam Suyu: Sunset - 2 saat → Sunset + 1 saat
    const eveningStart = new Date(sunset.getTime() - 2 * 60 * 60 * 1000);
    const eveningEnd = new Date(sunset.getTime() + 60 * 60 * 1000);

    // Gece Avı: SunCalc nautical dusk/dawn ile dinamik — sabit 22:00-03:00 yerine
    // Yaz: gün batımı geç → gece 23:00'da başlayabilir. Kış: 17:00'de kararır → 19:00'da gece.
    let nightStartHour = 22;
    let nightEndHour = 3;
    let nightStartStr = "22:00";
    let nightEndStr = "03:00";
    try {
        const nd = sunTimes.nauticalDusk;   // güneş yatay düzlemin 12° altında
        const na = sunTimes.nauticalDawn;
        if (nd && !isNaN(nd.getTime())) {
            const ns = new Date(nd.getTime() + 30 * 60 * 1000); // +30 dk buffer
            nightStartHour = toLocalHour(ns, utcOff);
            nightStartStr = formatTime(ns);
        }
        if (na && !isNaN(na.getTime())) {
            const ne = new Date(na.getTime() - 30 * 60 * 1000); // -30 dk buffer
            nightEndHour = toLocalHour(ne, utcOff);
            nightEndStr = formatTime(ne);
        }
    } catch (_) { /* fallback sabit değerlere */ }

    return {
        morning: {
            start: formatTime(morningStart),
            end: formatTime(morningEnd),
            startHour: toLocalHour(morningStart, utcOff),
            endHour: toLocalHour(morningEnd, utcOff)
        },
        evening: {
            start: formatTime(eveningStart),
            end: formatTime(eveningEnd),
            startHour: toLocalHour(eveningStart, utcOff),
            endHour: toLocalHour(eveningEnd, utcOff)
        },
        night: {
            start: nightStartStr,
            end: nightEndStr,
            startHour: nightStartHour,
            endHour: nightEndHour
        },
        sunrise: formatTime(sunrise),
        sunset: formatTime(sunset)
    };
}

/**
 * [2026-10-25] ÖĞLE GÜNEŞİ (öğlen bastırması) — YALNIZ GÖSTERİM, puana dokunmaz.
 * Sahip: "sabah suyu akşam suyu yazıyor ya, birde öğlen bastırması… kışın birşey ifade etmez
 * ama yazın işe yarar". Pencere güneşin tepe noktasından türetilir: tepe −1 sa → tepe +2,5 sa
 * (öğleden sonra daha sıcak). Uyarı yalnız GÜÇLÜ GÜNEŞTE döner: penceredeki en yüksek UV ≥ 6
 * VE ortalama bulut ≤ %50; yoksa null (istemci satırı gizler).
 * Ölçüm (2026 arşivi; Şile/İzmir/Bodrum/Antalya): Ocak 0, Ekim 0, Nisan 11-15/30, Temmuz 22-31/31 gün.
 * ⚠ Motorun kendi öğle cezası (middayPenalty, 11-15) mevsime/UV'ye BAKMIYOR — onu buna bağlamak
 *   ayrı iş, ölçülmeden yapılmaz (hafıza: bekleyen-olcumler "ÖĞLEN BASTIRMASI 2. ADIM").
 */
const OGLE_UV_ESIK = 6, OGLE_BULUT_ESIK = 50;
function ogleGunesiPenceresi(date, lat, lon, utcOff, weather, hourlyStartIdx) {
    try {
        const tepe = SunCalc.getTimes(date, lat, lon).solarNoon;
        if (!tepe || isNaN(tepe.getTime())) return null;
        const bas = toLocalHour(new Date(tepe.getTime() - 60 * 60 * 1000), utcOff);
        const bit = toLocalHour(new Date(tepe.getTime() + 150 * 60 * 1000), utcOff);
        const uvD = weather?.hourly?.uv_index, buD = weather?.hourly?.cloud_cover;
        if (!Array.isArray(uvD) || !Array.isArray(buD)) return null;
        let uv = 0, bulutTop = 0, n = 0;
        for (let h = Math.floor(bas); h <= Math.min(23, Math.floor(bit)); h++) {
            const k = hourlyStartIdx + h;
            if (typeof uvD[k] !== 'number' || typeof buD[k] !== 'number') continue;
            uv = Math.max(uv, uvD[k]); bulutTop += buD[k]; n++;
        }
        if (n === 0) return null;
        const bulut = Math.round(bulutTop / n);
        if (uv < OGLE_UV_ESIK || bulut > OGLE_BULUT_ESIK) return null;
        const sa = (x) => { const hh = Math.floor(x), mm = Math.round((x - hh) * 60) % 60; return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; };
        return { start: sa(bas), end: sa(bit), uv: Math.round(uv * 10) / 10, bulut };
    } catch (_) { return null; }
}

// Saat için ağırlık hesapla
function getHourWeight(hour, activityWindows, fishActivity) {
    const m = activityWindows.morning;
    const e = activityWindows.evening;
    const n = activityWindows.night;

    // Gece balıkları için farklı ağırlık
    if (fishActivity === "NIGHT") {
        const nStart = n.startHour; // dinamik (SunCalc nautical dusk)
        const nEnd = n.endHour;   // dinamik (SunCalc nautical dawn)
        // Gece penceresi: startHour → (gece yarısını geçip) endHour
        if (hour >= nStart || hour < nEnd) return 3.0;
        // Gece öncesi geçiş: 3 saat öncesinden yumuşak artış
        if (hour >= nStart - 3 && hour < nStart) return 2.0;
        // Gündüz
        return 0.5;
    }

    // Alacakaranlık balıkları için (Levrek, Lüfer/Kofana, Karagöz)
    //
    // [2026-08-31] CREPUSCULAR EKLENDİ. Etiket species.js'de kullanılıyor ve
    // motorun ÜÇ yerinde DAWN_DUSK ile eşdeğer sayılıyor (server.js:4579,
    // 5362, 6219) — ama burada yoktu ve aşağıdaki `return 1.0`'a düşüyordu.
    // Yani bu türlerin saatlik ağırlığı DÜMDÜZ kalıyor, şafak/akşam zirvesi
    // günlük ortalamaya hiç yansımıyordu. s_activity doğru puanı veriyordu,
    // günlük skor vermiyordu — kayıt kendi içinde çelişkiliydi.
    //
    // Etkilenen üç tür: palamut, cinekop, aslan_baligi. İlk ikisi Türk
    // balıkçısının en çok peşinde olduğu türlerden ve ikisi de tam olarak
    // alacakaranlık balığı.
    //
    // ÖLÇÜLDÜ (2026-08-31, İzmir pencereleri, getHourWeight vm kutusunda):
    //   Urla plato eğrisi (DEVIR §7)   58.3 → 59.0   (+0.7)
    //   alacakaranlık zirveli eğri     54.1 → 56.6   (+2.5)
    //   düz eğri (pozitif kontrol)     60.0 → 60.0   (+0.0)
    // Skor yalnız YUKARI gidiyor; düz eğride hiç değişmiyor. hourlyScores,
    // bestHour ve bestHourScore ağırlıktan bağımsız (finalScore'dan geliyor),
    // dolayısıyla saatlik eğri ve "en iyi saat" değişmiyor.
    if (fishActivity === "DAWN_DUSK" || fishActivity === "CREPUSCULAR") {
        // Sabah suyu: x3
        if (hour >= m.startHour && hour <= m.endHour) return 3.0;
        // Akşam suyu: x3
        if (hour >= e.startHour && hour <= e.endHour) return 3.0;
        // Gece: x1.5
        if (hour >= 22 || hour < 5) return 1.5;
        // Gündüz: x1
        return 1.0;
    }

    // Gündüz balıkları için (Çipura, Kefal)
    if (fishActivity === "DAY") {
        // Sabah aktivitesi (08-11): x2
        if (hour >= 8 && hour < 11) return 2.0;
        // İkindi (15-17): x1.5
        if (hour >= 15 && hour < 17) return 1.5;
        // Gece: x0.5
        if (hour >= 22 || hour < 5) return 0.5;
        // Diğer: x1
        return 1.0;
    }

    // ALL için eşit ağırlık
    return 1.0;
}

// Günlük ağırlıklı ortalama skor hesapla
// ═══════════════════════════════════════════════════════════════════════════
// SAATLİK BAĞLAM  [2026-10-09 — motor denetimi, 12 uzman]
// ═══════════════════════════════════════════════════════════════════════════
// Günlük döngü yalnız sıcaklık/dalga/rüzgâr/yağış/bulut/UV/periyot/akıntıyı saatlik
// alıyordu; hamle, rüzgâr yönü, görüş, yağış olasılığı, dalga yönü, rüzgâr dalgası,
// swell periyodu, gelgit, basınç trendi, solunar ve ay ışığı ANALİZ SAATİNİN değeriyle
// 24 saate kopyalanıyordu → günlük skor kullanıcının tıkladığı saate bağlıydı
// (levrek ±4, kefal ±5) ve planlayıcı solunar saatini hiç gösteremiyordu.
// Veri zaten çekiliyor; burada saat başına okunur. Saat başına BİR KEZ hesaplanır
// (türler arasında paylaşılır) — weather nesnesine bağlı WeakMap, istek bitince düşer.
// Değer yoksa eski davranış: baseParams'taki değer.
const _saatBaglamOnbellek = new WeakMap();
function saatBaglami(weather, marine, wIdx, mIdx, baseParams) {
    let harita = _saatBaglamOnbellek.get(weather);
    if (!harita) { harita = new Map(); _saatBaglamOnbellek.set(weather, harita); }
    const anahtar = wIdx + '|' + mIdx + '|' + baseParams.lat + '|' + baseParams.lon;
    const onceki = harita.get(anahtar);
    if (onceki) return onceki;

    const wh = (weather && weather.hourly) || {};
    const mh = (marine && marine.hourly) || {};
    const lat = Number(baseParams.lat), lon = Number(baseParams.lon);
    const ofs = typeof weather.utc_offset_seconds === 'number' ? weather.utc_offset_seconds
        : (baseParams.utcOffsetSeconds || 0);
    const t = wh.time && wh.time[wIdx];
    const tarih = (typeof t === 'string' && isFinite(lat) && isFinite(lon))
        ? new Date(Date.parse(t + 'Z') - ofs * 1000) : null;
    const tarihGecerli = tarih && !isNaN(tarih.getTime());

    let pressureTrend = baseParams.pressureTrend;
    const ps = wh.surface_pressure;
    if (Array.isArray(ps) && wIdx >= 1) {
        const pencere = ps.slice(Math.max(0, wIdx - 24), wIdx + 1);
        if (pencere.filter(v => typeof v === 'number').length >= 2) pressureTrend = calculatePressureTrend(pencere);
    }
    const gelgit = gelgitAkisi(marine, mIdx);
    const b = {
        windGust:       safeNum(wh.wind_gusts_10m?.[wIdx], baseParams.windGust),
        windDir:        safeNum(wh.wind_direction_10m?.[wIdx], baseParams.windDir),
        visibility:     safeNum(wh.visibility?.[wIdx], baseParams.visibility),
        precipProb:     safeNum(wh.precipitation_probability?.[wIdx], baseParams.precipProb),
        waveDirection:  safeNum(mh.wave_direction?.[mIdx], baseParams.waveDirection),
        windWaveHeight: safeNum(mh.wind_wave_height?.[mIdx], baseParams.windWaveHeight),
        swellPeriod:    safeNum(mh.swell_wave_period?.[mIdx], baseParams.swellPeriod),
        tideFlow:       gelgit ?? baseParams.tideFlow,
        pressureTrend,
        solunar:        tarihGecerli ? getSolunarWindow(tarih, lat, lon) : baseParams.solunar,
        moonlightIntensity: tarihGecerli
            ? calculateMoonlightIntensity(tarih, lat, lon, safeNum(wh.cloud_cover?.[wIdx], 50))
            : baseParams.moonlightIntensity
    };
    harita.set(anahtar, b);
    return b;
}

function calculateWeightedDailyScore(fish, key, baseParams, weather, marine, activityWindows, hourlyStartIdx, marineHourlyStartIdx, lang = 'tr', saatlikDokum = null, saatParamlari = null) {
    // marineHourlyStartIdx yoksa hourlyStartIdx'i kullan (geriye dönük uyum: fish-search, scan)
    const mStartIdx = marineHourlyStartIdx !== undefined ? marineHourlyStartIdx : hourlyStartIdx;
    let totalScore = 0;
    let totalWeight = 0;
    let bestHour = -1;
    let bestHourScore = -1;
    const hourlyScores = new Array(24); // [YENİ] 24 saatlik skor dizisi

    // SunCalc'ı döngü dışında bir kez hesapla (performans)
    const sunTimes = SunCalc.getTimes(baseParams.targetDate, baseParams.lat, baseParams.lon);

    // [2026-10-09] Uydu füzyonu + sağlama (safeWaterTemp) baseParams.tempWater'a uygulanıyor,
    // saatlik döngü ise HAM OM SST okuyordu → füzyon günlük skora hiç girmiyordu. Analiz
    // saatindeki fark (tempWater − ham) saatlik ham değerlere ofset olarak taşınır.
    const _hamSimdi = marine.hourly?.sea_surface_temperature?.[mStartIdx + (Number(baseParams.hour) || 0)];
    const _sstSapma = (typeof _hamSimdi === 'number' && typeof baseParams.tempWater === 'number')
        ? baseParams.tempWater - _hamSimdi : 0;

    // 24 saat için hesapla
    for (let h = 0; h < 24; h++) {
        const wIdx = hourlyStartIdx + h;    // weather indeksi
        const mIdx = mStartIdx + h;         // marine indeksi

        // Bu saat için verileri al — marine ve weather ayrı offset'lerle
        const _hamSst = marine.hourly?.sea_surface_temperature?.[mIdx];
        const hourlyTemp = (typeof _hamSst === 'number') ? _hamSst + _sstSapma : baseParams.tempWater;
        const hourlyWave = safeNum(marine.hourly?.wave_height?.[mIdx], baseParams.wave);
        const hourlyWind = safeNum(weather.hourly?.wind_speed_10m?.[wIdx], baseParams.windSpeed);
        const hourlyRain = safeNum(weather.hourly?.precipitation?.[wIdx], baseParams.rain);
        const hourlyCloud = safeNum(weather.hourly?.cloud_cover?.[wIdx], 50);
        const hourlyUV = safeNum(weather.hourly?.uv_index?.[wIdx], 0);
        const hourlyWavePeriod = safeNum(marine.hourly?.wave_period?.[mIdx], 0);
        const hourlySwell = safeNum(marine.hourly?.swell_wave_height?.[mIdx], 0);
        const hourlyOceanCurrent = akintiMs(marine.hourly?.ocean_current_velocity?.[mIdx]);
        const hourlyClear = calculateClarity(hourlyWave, hourlyWind, hourlyRain, baseParams.chlorophyll);

        // Bu saat için timeMode (SunCalc tekrar çağrılmıyor) — konum ofsetiyle (K2)
        const timeMode = getTimeOfDay(h, sunTimes, baseParams.utcOffsetSeconds || 0);

        // Parametreleri güncelle
        const hourParams = {
            ...baseParams,
            ...saatBaglami(weather, marine, wIdx, mIdx, baseParams),   // [2026-10-09] saatlik bağlam
            tempWater: hourlyTemp,
            wave: hourlyWave,
            windSpeed: hourlyWind,
            rain: hourlyRain,
            clarity: hourlyClear,
            cloudCover: hourlyCloud,
            uvIndex: hourlyUV,
            wavePeriod: hourlyWavePeriod,
            swellHeight: hourlySwell,
            oceanCurrent: hourlyOceanCurrent,
            timeMode: timeMode,
            hour: h
        };

        // Skor hesapla
        const result = calculateFishScore(fish, key, hourParams);

        // [YENİ] Saatlik skoru kaydet
        hourlyScores[h] = Math.round(result.finalScore * 10) / 10;
        // [2026-10-05] Tarama pini radarı saat çubuğuyla birlikte hareket etsin diye
        // (yalnız istenirse — diğer çağıranlar geçmez, davranış aynı).
        if (saatlikDokum) saatlikDokum[h] = { sd: result.scoreDetails, skor: result.finalScore };
        if (saatParamlari) saatParamlari[h] = hourParams;   // [2026-10-24] saatlik "neden" (saatlikNedenler)

        // En iyi saati takip et
        if (result.finalScore > bestHourScore) {
            bestHourScore = result.finalScore;
            bestHour = h;
        }

        // Ağırlık al
        const weight = getHourWeight(h, activityWindows, fish.activity);

        totalScore += result.finalScore * weight;
        totalWeight += weight;
    }

    const avgScore = totalWeight > 0 ? totalScore / totalWeight : 0;
    return { score: avgScore, bestHour, bestHourScore, hourlyScores };
}

// ═══════════════════════════════════════════════════════════════════════════
// SAATLİK "NEDEN"  [2026-10-24 — yol haritası md. 4, sahip onaylı]
// ═══════════════════════════════════════════════════════════════════════════
// Her saat için o saati GÜNÜN TİPİK SAATİNE GÖRE en çok yükselten ve en çok
// düşüren etken. Karşı-olgusal: etken grubunun o saatteki değerleri, günün tipik
// (medyan) saatinin değerleriyle değiştirilip motor YENİDEN koşulur; fark o
// etkenin payıdır. Motor çarpımsal olduğu için puan "parçalara bölünemez" — bu
// yöntem bölmeye çalışmaz, yalnız "bu etken olmasaydı" sorusunu sorar.
// Puana DOKUNMAZ; yalnız açıklama üretir. Eşik altı fark → null (gürültü gösterilmez).
const NEDEN_GRUPLARI = {
    SAAT:      ['timeMode', 'hour', 'uvIndex'],
    SU:        ['tempWater'],
    DALGA:     ['wave', 'wavePeriod', 'swellHeight', 'windWaveHeight', 'swellPeriod', 'waveDirection'],
    RUZGAR:    ['windSpeed', 'windDir', 'windGust'],
    BERRAKLIK: ['clarity', 'visibility'],
    GELGIT:    ['tideFlow'],
    BASINC:    ['pressureTrend'],
    AY:        ['moonlightIntensity', 'solunar'],
    YAGIS:     ['rain', 'precipProb', 'cloudCover']
};
// Grubun tipik saatini seçen sayısal ölçü (medyan bu ölçüyle bulunur).
const NEDEN_OLCU = {
    SU: p => p.tempWater, DALGA: p => p.wave, RUZGAR: p => p.windSpeed,
    BERRAKLIK: p => p.clarity, GELGIT: p => p.tideFlow,
    BASINC: p => (p.pressureTrend && typeof p.pressureTrend.change === 'number') ? p.pressureTrend.change : null,
    AY: p => (typeof p.moonlightIntensity === 'number' ? p.moonlightIntensity : 0) + (p.solunar && p.solunar.isMajor ? 2 : p.solunar && p.solunar.isMinor ? 1 : 0),
    YAGIS: p => (Number(p.rain) || 0) * 10 + (Number(p.cloudCover) || 0) / 100
};
const NEDEN_ESIK = 3;   // puan — altı gösterilmez

function saatlikNedenler(fish, key, saatParamlari, hourlyScores) {
    try {
        if (!Array.isArray(saatParamlari) || saatParamlari.length !== 24 || saatParamlari.some(p => !p)) return null;
        if (!Array.isArray(hourlyScores) || hourlyScores.length !== 24) return null;
        // Her grup için tipik saat
        const tipik = {};
        for (const g of Object.keys(NEDEN_GRUPLARI)) {
            if (g === 'SAAT') {
                // En sık görülen gün dilimi; öğle (11-15) dışından bir saat tercih edilir.
                const say = {};
                for (const p of saatParamlari) say[p.timeMode] = (say[p.timeMode] || 0) + 1;
                const mod = Object.keys(say).sort((a, b) => say[b] - say[a])[0];
                let r = saatParamlari.findIndex((p, h) => p.timeMode === mod && (h < 11 || h > 15));
                if (r < 0) r = saatParamlari.findIndex(p => p.timeMode === mod);
                tipik[g] = r;
                continue;
            }
            const olcu = saatParamlari.map((p, h) => ({ h, v: NEDEN_OLCU[g](p) })).filter(x => typeof x.v === 'number' && isFinite(x.v));
            if (olcu.length < 12) { tipik[g] = -1; continue; }
            olcu.sort((a, b) => a.v - b.v);
            tipik[g] = olcu[Math.floor(olcu.length / 2)].h;
        }
        const sonuc = new Array(24).fill(null);
        for (let h = 0; h < 24; h++) {
            const p = saatParamlari[h];
            const temel = calculateFishScore(fish, key, p).finalScore;
            // [2026-10-25] Sahip: her yönde en güçlü İKİ etken. Biçim [a1, e1] ya da
            // [a1, e1, a2, e2] — ilk iki eleman eskisiyle aynı, yeni istemci sonrakini okur.
            const artilar = [], eksiler = [];
            for (const [g, alanlar] of Object.entries(NEDEN_GRUPLARI)) {
                const r = tipik[g];
                if (r < 0 || r === h) continue;
                const ref = saatParamlari[r];
                let ayni = true;
                const yeni = { ...p };
                for (const a of alanlar) { if (yeni[a] !== ref[a]) ayni = false; yeni[a] = ref[a]; }
                if (ayni) continue;
                const fark = temel - calculateFishScore(fish, key, yeni).finalScore;
                if (fark >= NEDEN_ESIK) artilar.push({ g, f: fark });
                if (fark <= -NEDEN_ESIK) eksiler.push({ g, f: fark });
            }
            artilar.sort((a, b) => b.f - a.f);
            eksiler.sort((a, b) => a.f - b.f);
            const k = (l, i) => l[i] ? l[i].g : null;
            if (artilar.length || eksiler.length) sonuc[h] = (artilar.length > 1 || eksiler.length > 1)
                ? [k(artilar, 0), k(eksiler, 0), k(artilar, 1), k(eksiler, 1)]
                : [k(artilar, 0), k(eksiler, 0)];
        }
        return sonuc;
    } catch (_) { return null; }
}

// 3 saatlik pencere ortalaması (anlık için)
function calculate3HourWindowScore(fish, key, baseParams, weather, marine, centerHour, hourlyStartIdx, marineHourlyStartIdx, lang = 'tr') {
    const mStartIdx = marineHourlyStartIdx !== undefined ? marineHourlyStartIdx : hourlyStartIdx;
    let totalScore = 0;
    let count = 0;

    // centerHour - 1, centerHour, centerHour + 1
    for (let offset = -1; offset <= 1; offset++) {
        let h = centerHour + offset;
        if (h < 0) h += 24;
        if (h >= 24) h -= 24;

        const wIdx = hourlyStartIdx + h;    // weather indeksi
        const mIdx = mStartIdx + h;         // marine indeksi

        const hourlyTemp = safeNum(marine.hourly?.sea_surface_temperature?.[mIdx], baseParams.tempWater);
        const hourlyWave = safeNum(marine.hourly?.wave_height?.[mIdx], baseParams.wave);
        const hourlyWind = safeNum(weather.hourly?.wind_speed_10m?.[wIdx], baseParams.windSpeed);
        const hourlyRain = safeNum(weather.hourly?.precipitation?.[wIdx], baseParams.rain);
        const hourlyCloud = safeNum(weather.hourly?.cloud_cover?.[wIdx], 50);
        const hourlyUV = safeNum(weather.hourly?.uv_index?.[wIdx], 0);
        const hourlyWavePeriod = safeNum(marine.hourly?.wave_period?.[mIdx], 0);
        const hourlySwell = safeNum(marine.hourly?.swell_wave_height?.[mIdx], 0);
        const hourlyOceanCurrent = akintiMs(marine.hourly?.ocean_current_velocity?.[mIdx]);
        const hourlyClear = calculateClarity(hourlyWave, hourlyWind, hourlyRain, baseParams.chlorophyll);

        const hourDate = new Date(baseParams.targetDate);
        hourDate.setHours(h, 0, 0, 0);
        const sunTimes = SunCalc.getTimes(hourDate, baseParams.lat, baseParams.lon);
        const timeMode = getTimeOfDay(h, sunTimes, baseParams.utcOffsetSeconds || 0);

        const hourParams = {
            ...baseParams,
            tempWater: hourlyTemp,
            wave: hourlyWave,
            windSpeed: hourlyWind,
            rain: hourlyRain,
            clarity: hourlyClear,
            cloudCover: hourlyCloud,
            uvIndex: hourlyUV,
            wavePeriod: hourlyWavePeriod,
            swellHeight: hourlySwell,
            oceanCurrent: hourlyOceanCurrent,
            timeMode: timeMode,
            hour: h
        };

        const result = calculateFishScore(fish, key, hourParams);
        totalScore += result.finalScore;
        count++;
    }

    return count > 0 ? totalScore / count : 0;
}

// ═══════════════════════════════════════════════════════════════════════════
// SPECIES DATABASE
// ═══════════════════════════════════════════════════════════════════════════
// (require en üste taşındı)

// ═══════════════════════════════════════════════════════════════════════════
// FONKSİYONEL GRUP (KATEGORİ) TABANLI BİYOLOJİK ÖZELLİK ATAMASI
// ─────────────────────────────────────────────────────────────────────────────
// [BİLİMSEL NOT]: Ekolojide "trait imputation" (özellik ataması) yerleşik bir
// tekniktir — bir türün ölçülmemiş özelliği, ait olduğu fonksiyonel grubun
// (burada 'category') bilinen tipik değerinden türetilir. Motor; planktonPref,
// moonPref, sstTrendPref alanlarını okuyor ANCAK bu alanlar species.js'te
// türlerin yalnızca %2-4'ünde doludur → ilgili skorlama blokları çoğu türde ölüdür.
// Aşağıdaki katman, bir tür alanı AÇIKÇA tanımlamışsa onu kullanır; tanımlamamışsa
// kategori öncelini (functional-group prior) devreye sokar. Böylece bloklar TÜM
// türlerde, sahte bir per-tür kesinlik uydurmadan aktifleşir. Ayrıca oksijen
// metabolik duyarlılığı (oxygenSensitivity) yeni bir eksen olarak eklenir.
// ═══════════════════════════════════════════════════════════════════════════
const CATEGORY_BIO_PRIORS = {
    // plankton: klorofil→besin zinciri yanıtı | oxygen: 0..1 metabolik O2 talebi
    // (yüksek = hipoksiden çok etkilenir; aktif pelajik avcılar en yüksek)
    'PELAJIK':        { plankton: 'HIGH',   oxygen: 0.85 },
    'PELAJIK_AVCI':   { plankton: 'HIGH',   oxygen: 0.85 },
    'AVCI':           { plankton: 'HIGH',   oxygen: 0.85 },
    'SÜRÜ':           { plankton: 'HIGH',   oxygen: 0.80 },
    'TİCARİ':         { plankton: 'HIGH',   oxygen: 0.75 },
    'KIYI_AVCI':      { plankton: 'HIGH',   oxygen: 0.70 },
    'KIYI':           { plankton: 'MEDIUM', oxygen: 0.55 },
    'KUM_TABAN':      { plankton: 'MEDIUM', oxygen: 0.50 },
    'KUMSAL':         { plankton: 'MEDIUM', oxygen: 0.50 },
    'OTLUK':          { plankton: 'MEDIUM', oxygen: 0.50 },
    'LAGUN':          { plankton: 'MEDIUM', oxygen: 0.35 }, // hipoksi-toleranslı (kefal/yılan)
    'KAYALIK':        { plankton: 'LOW',    oxygen: 0.55 },
    'DIP':            { plankton: 'LOW',    oxygen: 0.55 },
    'DİP':            { plankton: 'LOW',    oxygen: 0.55 },
    'DIP_KIYI':       { plankton: 'LOW',    oxygen: 0.55 },
    'DIP_DERIN':      { plankton: 'LOW',    oxygen: 0.55 },
    'DERİN':          { plankton: 'LOW',    oxygen: 0.55 },
    'KAFADANBACAKLI': { plankton: 'LOW',    oxygen: 0.75 }, // kalamar/ahtapot O2'ye duyarlı
    'KALAMAR':        { plankton: 'LOW',    oxygen: 0.75 },
    'İSTİLACI':       { plankton: 'MEDIUM', oxygen: 0.60 },
    'KORUMA':         { plankton: 'MEDIUM', oxygen: 0.55 }
};
const _DEFAULT_BIO = { plankton: 'MEDIUM', oxygen: 0.5 };

function resolveBio(fish) {
    const cat = fish.category;
    const prior = CATEGORY_BIO_PRIORS[cat] || _DEFAULT_BIO;

    // planktonPref — açık değer > kategori önceli
    const planktonPref = fish.planktonPref || prior.plankton;

    // oxygenSensitivity — species.js'te bu alan henüz yok; kategoriden türetilir.
    // (Açık bir sayısal değer verilirse o önceliklidir.)
    const oxygenSensitivity = (typeof fish.oxygenSensitivity === 'number' && !isNaN(fish.oxygenSensitivity))
        ? fish.oxygenSensitivity : prior.oxygen;

    // moonPref — görsel avlanan gece/alacakaranlık türleri ve kafadanbacaklılar ay
    // ışığından faydalanır ('bright'); diğerleri etkisiz ('neutral'). Açık değer öncelikli.
    let moonPref = fish.moonPref;
    if (!moonPref) {
        const nocturnal = fish.activity === 'NIGHT' || fish.activity === 'DAWN_DUSK' || fish.activity === 'CREPUSCULAR';
        if (cat === 'KALAMAR' || cat === 'KAFADANBACAKLI') moonPref = 'bright';
        else if (fish.huntingMode === 'visual' && nocturnal) moonPref = 'bright';
        else moonPref = 'neutral';
    }

    // sstTrendPref — açık değer > kategori/termal öncel. Yanlış pozitif üretmemek için
    // varsayılan 'ANY' (skor etkisi yok). Sadece güçlü kanıtta yön atanır:
    //   İSTİLACI (Lessepsian termofil) → WARMING; termal opt uçları → yön.
    // Eşikler bilinçli DAR tutuldu: yalnızca net termofiller (opt≥25) ve net soğuk-su
    // türleri (opt≤11) yön alır; geri kalan çoğunluk 'ANY' (skor etkisi yok). Bu,
    // seasons alanıyla (takvim tabanlı mevsim önceli) çift-sayımı en aza indirir —
    // sstTrend yalnızca GERÇEK ZAMANLI 7 günlük SST anomalisine tepki verir.
    let sstTrendPref = fish.sstTrendPref;
    if (!sstTrendPref) {
        const opt = (fish.tempRange && typeof fish.tempRange.opt === 'number') ? fish.tempRange.opt : null;
        if (cat === 'İSTİLACI') sstTrendPref = 'WARMING'; // Lessepsian termofil
        else if (opt !== null && opt >= 25) sstTrendPref = 'WARMING';
        else if (opt !== null && opt <= 11) sstTrendPref = 'COOLING';
        else sstTrendPref = 'ANY';
    } else {
        sstTrendPref = String(sstTrendPref).toUpperCase();
    }

    // tidePref — açık değer > currentPref > 0.5 (eski inline fallback'i formalize eder)
    const tidePref = (typeof fish.tidePref === 'number') ? fish.tidePref
        : (typeof fish.currentPref === 'number') ? fish.currentPref : 0.5;

    return { planktonPref, oxygenSensitivity, moonPref, sstTrendPref, tidePref };
}

// ═══════════════════════════════════════════════════════════════════════════
// BÖLGESEL BOLLUK (ABUNDANCE) FAKTÖRÜ — TÜİK ile kalibre edildi [2026-08-03]
// ─────────────────────────────────────────────────────────────────────────────
// [BİLİMSEL NOT]: Bir balığın bölgede "var olması" (isInHabitat) ile "bol olması"
// farklıdır. Karadeniz'de Mırmır bulunur ancak Ege'deki yoğunluğa sahip değildir.
//
// Kaynak: TÜİK Su Ürünleri İstatistikleri, 'Avlanan Deniz Ürünleri Miktarı',
// tür × deniz × yıl (79 tür, 5 deniz, 2000-2025). Pencere: 2016-2025.
//
// YÖNTEM — ham tonaj DOĞRUDAN kullanılmadı, çünkü ticari av 3 şeyi karıştırır:
// biyolojik bolluk (istediğimiz) + pazar değeri + av aracı seçiciliği (istemediğimiz).
// Bunun yerine TÜR-İÇİ, BÖLGELER-ARASI pay kullanıldı: bir türün piyasa değeri
// Marmara'da da Ege'de de aynı olduğu için, pay karşılaştırması o yanlılığı sadeleştirir.
//   pay = bölgenin avı / türün en yüksek bölgesindeki av
// Ek güvenlik: bir tür o bölgede MUTLAK olarak bolsa (bölgenin kendi %75'lik
// diliminin üstünde) pay ne olursa olsun ceza YOK. Marmara hamsisi (18.483 t/yıl)
// bu yüzden cezasız — Karadeniz'e göre payı düşük olsa da orada gerçekten boldur.
//
// Kademe yumuşatıldı (taban 0.65): ticari istatistik olta avının birebir vekili
// değildir, bu yüzden ceza bilinçli olarak hafif tutuldu. Hiçbir tür 1.0'ın
// ÜSTÜNE çıkarılmaz — bu blok yalnızca aşağı yönlü çalışır. Elle kalibre edilmiş
// önceki değerler (Marmara: akya 0.45, çipura 0.80, mırmır 0.85) TÜİK'in önerdiğinden
// sıkı oldukları için aynen korundu; Karadeniz mırmır ise 0.70'ten 0.65'e çekildi
// (0.5 t/yıl, ülke payı 0.012 — eldeki en seyrek kayıtlardan).
//
// ÇARPAN UYGULANMAYANLAR (istatistik burada bolluk göstergesi DEĞİL):
//   çipura/levrek — Ege-Akdeniz'de 155.279 t + 165.055 t yetiştiricilik var;
//                   kafes kaçakları doğal av rakamını şişiriyor
//   vatoz         — pazar değeri yok; rakam bolluğu değil yan-av bildirimini ölçer
//   aterin (gümüş)— yem/iskele balığı; Karadeniz'de bol ama ticari olarak çıkarılmaz
//
// [DÜZELTME 2026-08-03] Karadeniz bloğundaki 4 kayıttan 3'ü ÖLÜ KODDU: cipura,
// mercan ve ahtapot'un species.js'teki `regions` alanında KARADENİZ hiç yok, yani
// isInHabitat onları o bölgede zaten elemiyor ve bu satırlara hiç ulaşılmıyordu.
// Ölçülerek doğrulandı. Yanıltıcı olmasın diye kaldırıldılar. (Çipuranın bölgesine
// 2026-12-29'da KARADENİZ eklendi, satırı yeni ve canlıdır.) Aynı hataya düşmemek
// için aşağıdaki 40 hücrenin TAMAMI species.js `regions` alanına karşı doğrulandı;
// yeni bir satır eklerken o türün o bölgede gerçekten kayıtlı olduğunu önce kontrol et.
const ABUNDANCE = {
    'KARADENİZ': {
        dil_baligi: 0.65,     // Dil: 1.9 t/yıl, ülke payı 0.009
        kupes: 0.65,          // Kupez: 17.2 t/yıl, ülke payı 0.007
        mirmir: 0.65,         // Mırmır: 0.5 t/yıl, ülke payı 0.012
        karagoz: 0.80,        // Karagöz: 2.4 t/yıl, ülke payı 0.041
        sardalya: 0.80,       // Sardalya: 417.0 t/yıl, ülke payı 0.037
        uskumru: 0.80,        // Uskumru: 4.6 t/yıl, ülke payı 0.034
        izmarit: 0.92,        // İzmarit: 7.5 t/yıl, ülke payı 0.068
        kolyoz: 0.92,         // Kolyoz: 64.8 t/yıl, ülke payı 0.060
        minekop: 0.92,        // Minekop: 2.6 t/yıl, ülke payı 0.147
        // [2026-12-29] Karadeniz bölgesi yeni eklenen türler. Kaynak TÜİK değil, Doğu
        // Karadeniz amatör av kaydı (Frontiers 2024): çipura 3, isparoz 5, eşkina 45 adet.
        cipura: 0.65,
        isparoz: 0.65,
        eskina: 0.80,
        // Aynı kayıtta kum kayası 115 adet; aşağıdaki beşi denizde kayıtlı ama amatör
        // avda hiç geçmiyor.
        kum_kayasi: 0.92,
        circir: 0.80,
        dikenli_vatoz: 0.80,
        komurcu_kaya: 0.80,
        kurbaga: 0.80,
        rus_kefali: 0.80,
    },
    'MARMARA': {
        akya: 0.45,           // önceki elle kalibrasyon korundu (TÜİK 0.65'ten sıkı)
        barbun: 0.65,         // Barbunya: 8.2 t/yıl, ülke payı 0.015
        mercan: 0.65,         // Mercan: 3.5 t/yıl, ülke payı 0.006
        sinarit: 0.65,        // Sinagrit: 0.8 t/yıl, ülke payı 0.015
        cipura: 0.80,         // önceki elle kalibrasyon korundu (yetiştiricilik nedeniyle TÜİK dışı)
        dulger: 0.80,         // Dülger: 1.0 t/yıl, ülke payı 0.026
        kalkan: 0.80,         // Kalkan: 19.9 t/yıl, ülke payı 0.057
        kupes: 0.80,          // Kupez: 51.5 t/yıl, ülke payı 0.022
        melanur: 0.80,        // Melanurya: 2.8 t/yıl, ülke payı 0.042
        tirsi: 0.80,          // Tirsi: 36.6 t/yıl, ülke payı 0.026
        mirmir: 0.85,         // önceki elle kalibrasyon korundu (Mırmır: 10.9 t/yıl, pay 0.266)
        dil_baligi: 0.92,     // Dil: 34.1 t/yıl, ülke payı 0.167
        isparoz: 0.92,        // İsparoz: 3.9 t/yıl, ülke payı 0.101
        izmarit: 0.92,        // İzmarit: 12.0 t/yıl, ülke payı 0.110
        karagoz: 0.92,        // Karagöz: 4.8 t/yıl, ülke payı 0.081
        lipsoz: 0.92,         // Lipsöz: 1.2 t/yıl, ülke payı 0.082
        minekop: 0.92,        // Minekop: 1.6 t/yıl, ülke payı 0.092
        sarpa: 0.92,          // Sarpa: 13.7 t/yıl, ülke payı 0.115
        fangri: 0.65,         // [2026-12-29] kayıtlı ama seyrek (Bilecenoğlu 2014)
        // [2026-12-29] Denizde kayıtlı ama Çanakkale kıyı avı dökümünde (Ünal 2010) hiç geçmeyenler.
        circir: 0.80,
        gelin_baligi: 0.80,
        komurcu_kaya: 0.80,
        kum_kayasi: 0.80,
        kurbaga: 0.80,
        papaz: 0.80,
        rus_kefali: 0.80,
        yazili_hani: 0.80,
    },
    'EGE': {
        tirsi: 0.65,          // [2026-12-29] kayıtlı ama seyrek (Bilecenoğlu 2014)
        cizgili_karagoz: 0.65, // [2026-12-29] Türkiye kıyısında seyrek
        // [2026-12-29] Kıyı avı dökümlerinde payı %1 ve altında kalan yeni türler (Gökova,
        // Cerim 2022: kömürcü %1,0 · esmer sokar %0,8 · gelin ve gün %0,6 · yazılı hani %0,4;
        // İzmir iç körfez, Ulaş 2019: hiçbiri). Çırçır iki dökümde de yok.
        circir: 0.80,
        esmer_sokar: 0.92,
        gelin_baligi: 0.92,
        gun_baligi: 0.92,
        komurcu_kaya: 0.92,
        yazili_hani: 0.92,
        cinekop: 0.80,        // Lüfer: 138.6 t/yıl, ülke payı 0.044 (çinekop = genç lüfer)
        lufer: 0.80,          // Lüfer: 138.6 t/yıl, ülke payı 0.044
    },
    'AKDENİZ': {
        uskumru: 0.65,        // Uskumru: 0.6 t/yıl, ülke payı 0.005
        cinekop: 0.80,        // Lüfer: 56.6 t/yıl, ülke payı 0.018 (çinekop = genç lüfer)
        dulger: 0.80,         // Dülger: 1.1 t/yıl, ülke payı 0.028
        fener: 0.80,          // Fener Balığı: 5.3 t/yıl, ülke payı 0.045
        lufer: 0.80,          // Lüfer: 56.6 t/yıl, ülke payı 0.018
        sarpa: 0.80,          // Sarpa: 3.3 t/yıl, ülke payı 0.028
        tekir: 0.80,          // Tekir: 23.9 t/yıl, ülke payı 0.015
        zargana: 0.80,        // Zargana: 1.6 t/yıl, ülke payı 0.017
        kupes: 0.92,          // Kupez: 173.0 t/yıl, ülke payı 0.073
        melanur: 0.92,        // Melanurya: 8.1 t/yıl, ülke payı 0.124
        sinarit: 0.92,        // Sinagrit: 4.0 t/yıl, ülke payı 0.073
        cizgili_karagoz: 0.65, // [2026-12-29] Türkiye kıyısında seyrek
        // [2026-12-29] Kıyı avı dökümlerinde payı %1 ve altında kalan yeni türler (Gökova,
        // Cerim 2022: kömürcü %1,0 · esmer sokar %0,8 · gelin ve gün %0,6 · yazılı hani %0,4;
        // İzmir iç körfez, Ulaş 2019: hiçbiri). Çırçır iki dökümde de yok.
        circir: 0.80,
        esmer_sokar: 0.92,
        gelin_baligi: 0.92,
        gun_baligi: 0.92,
        komurcu_kaya: 0.92,
        yazili_hani: 0.92,
    },
};

// ═══════════════════════════════════════════════════════════════════════════
// AV DEĞERİ — "burada var mı?" ile "peşine düşülür mü?" AYRI sorulardır
// ═══════════════════════════════════════════════════════════════════════════
//
// [YENİ 2026-08-06] Motor "biyolojik uygunluk" hesaplıyor ve bunu doğru yapıyor:
// ağustosta 26-27°C suda termofil türler (istilacı aslan/balon balığı, sıcak su
// pelajikleri) gerçekten optimumlarındadır ve gerçekten oradadırlar. Ama kullanıcı
// listeye "bugün neyin peşine düşeyim" diye bakıyor. Bu iki soru aynı değil.
//
// Kullanıcının kendi ifadesi meseleyi tam anlatıyor:
//   "kimse trakonya yakalamaya gitmiyor. ama oltasını attığında trakonya da yakalıyor."
// Yani tür listeden SİLİNMEMELİ — gerçekten yakalanıyor, üstelik trakonya ZEHİRLİ,
// görünmesinin güvenlik değeri var. Sadece hedef türleri ezmemeli.
//
// [DÜZELTME 2026-08-07 — DÜRÜSTLÜK] İlk uygulama sıralamayı `skor × avDegeri` ile
// yapıyordu. Skoru bozmuyordu ama sonuç yine de YANILTICIYDI: kullanıcı listede
// çipurayı %45 ile trakonyanın (%60) ÜSTÜNDE görüyordu ve nedenini göremiyordu.
// Liste, üzerindeki sayılarla çelişiyorsa skorun dürüst olması yetmez — gizli bir
// ağırlıkla yapılan sıralama da bir tür manipülasyondur.
//
// ARTIK: sıralama SAF SKORA göre. Sayılar ile sıra birebir tutarlı.
// Bu tablo yalnızca `targetClass` etiketi üretir; istemci onunla gruplayıp
// rozet gösterebilir ("hedef tür" / "ayrıca bulunabilir"). Bilgi gizlenmiyor,
// aksine görünür hâle geliyor: trakonya %60 ile listede kalır, ama yanında
// hedeflenen bir tür olmadığı YAZAR. Zehirli olduğu için orada olması da önemli.
//
// Bu bir ÜRÜN kararıdır, biyoloji değil — o yüzden species.js'te değil burada.
// species.js "bu tür nedir" der; bu tablo "kullanıcı bunu istiyor mu" der.
// [GENİŞLETME 2026-08-22] Tablo 16 kayıttan 31'e çıkarıldı ve TEHLİKE ayrı bir
// eksene alındı. Eskiden 874 türün yalnızca 16'sı sınıflandırılmıştı; kalan her
// tür sessizce `target` sayılıyordu. Türkiye sularında listelenebilen 76 türün
// TAMAMI artık karara bağlı.
//
// KAYNAK: 76 türün her biri altı ayrı yapay zekâya bağımsız olarak soruldu
// (chatgpt · Gemini · Grok · Kimi · Manus · Gemini DeepResearch); altısı da 76
// satırın tamamını döndürdü. 57 türde 5/6 veya 6/6 uzlaşma çıktı ve doğrudan
// alındı; kalan 19 türe kullanıcı tek tek karar verdi. Oy dökümü ve her satırın
// kaynağı: `TUR-DEGER-NIHAI.xlsx`.
//
// Bu tablodaki 14 kayıt, AI'ların güvenilirliğini ölçen KONTROL GRUBU olarak da
// kullanıldı (cevaplar alınırken gizlendi). Zehirli dört türü ıskalayan tek model
// oldu; koruma altındaki orfoz ve mersini altısı da doğru işaretledi.
//
// NEDEN TEHLİKE AYRI EKSEN: İskorpit ve Lipsoz gerçekten zehirlidir AMA
// Türkiye'de bilerek avlanır (iskorpit çorbalık olarak aranır). Tehlike ile değer
// aynı listede sorulduğunda altı AI'dan beşi "tehlikeli" deyip değer veremedi —
// yani bu iki tür hedef listesinden büsbütün düşecekti. Tehlike artık değerden
// BAĞIMSIZ bir bayrak: bir tür hem `target` hem tehlikeli olabilir.
//
// SAYILAR: yalnızca iki değer kullanılıyor (0.15 / 0.45) ve her biri bir etikete
// birebir karşılık geliyor. Eski tablodaki 0.10 ve 0.50 ara değerleri kaldırıldı:
// sayı yalnızca `avSinifi()` içindeki 0.6 eşiğiyle karşılaştırılıyor, başka hiçbir
// yerde okunmuyor, dolayısıyla ara kademeler davranış üretmiyordu — yalnızca
// "bu 0.10 ne demek?" sorusunu doğuruyordu.
//
// `trakun` (Caranx crysos) TABLODAN ÇIKARILDI: eski kayıt 0.50 ile onu `bycatch`
// sayıyordu, dört AI ve kullanıcı `hedef` dedi. Tabloda yer almayan anahtar 1.0
// döndüğü için satırın silinmesi onu `target` yapar. Yön değiştiren TEK kayıt bu.
const AV_DEGERI = {
    // ── Hedeflenmez (0.15) — oltayla tutulmaz, yem olur ya da geri atılır ──
    aslan_baligi: 0.15,   // İSTİLACI + zehirli
    balon_baligi: 0.15,   // İSTİLACI + toksik (Türkiye'de satışı yasak)
    caca: 0.15,           // ağ balığı, olta hedefi değil
    deniz_ignesi: 0.15,   // Syngnathus acus — tutmaya giden yok
    dulger: 0.15,         // Zeus faber — derin, amatör erişimi sınırlı
    hani: 0.15,           // Serranus cabrilla
    horozbina: 0.15,      // Parablennius sanguinolentus — yenmez, yem olur
    kikla: 0.15,          // Labrus viridis — ot balığı
    kurbaga: 0.15,        // Uranoscopus scaber — zehirli, yenmez
    lapin: 0.15,          // Labrus spp.
    mersin: 0.15,         // KORUMA ALTINDA — skoru zaten 0
    muren: 0.15,          // Muraena helena — ciddi ısırır
    orfoz: 0.15,          // KORUMA ALTINDA — skoru zaten 0
    papalina: 0.15,       // ağ balığı
    sardalya: 0.15,       // ticari ağ balıkçılığının türü; olta hedefi değil
    trakonya: 0.15,       // ZEHİRLİ, yan yakalanır (uyarı için listede kalmalı)
    vatoz: 0.15,          // species.js kendi notu: "tutan genellikle bırakır"
    yilan_baligi: 0.15,   // Anguilla anguilla

    // ── Düşük (0.45) — yenir/alıkonur ama peşine düşülmez ──
    aterin: 0.45,         // Atherina — yem balığı ama gümüş tavası da yenir
    cutre: 0.45,          // Balistes capriscus
    fener: 0.45,          // Lophius piscatorius
    gelincik: 0.45,       // Gaidropsarus mediterraneus — çoğunlukla tesadüfi
    iskorpit: 0.45,       // ZEHİRLİ dikenler; çorbalık, ama hedef sayılmadı
    isparoz: 0.45,        // Diplodus annularis — oltaya sık gelir
    kizil_kirlangic: 0.45,
    lipsoz: 0.45,         // ZEHİRLİ dikenler (Scorpaena scrofa)
    lokum: 0.45,          // Sillago suezensis — Lesepsiyen göçmen
    migri: 0.45,          // Conger conger
    pisi: 0.45,           // Platichthys flesus
    sarpa: 0.45,          // otçul, et kalitesi düşük
    tirsi: 0.45,          // Alosa fallax
    ustura_baligi: 0.45,  // Xyrichtys novacula

    // ══ 2026-12-29'DA EKLENEN TÜRLER ══════════════════════════════════════
    // Altı yapay zekâ oylamasından GEÇMEDİ; aynı aileden, sahibin karara bağladığı
    // türe bakılarak yazıldı (yazılı hani ← hani, çırçır ve gelin ← lapin, dikenli
    // çütre ← çütre…). Tabloda olmayanlar 1.0 döner → hedef: yabani mercan, yaladerma,
    // tombik, tulina, tombak, sarı iskarmoz, altın lekeli lahoz, çizgili karagöz,
    // karagöz istavrit, rus kefali, paşa barbunu, berlam, kılkuyruk/patlakgöz/fas mercanı.
    benekli_balon: 0.15,       // toksik, yenmez
    buyuk_sardalya: 0.15,      // sardalya gibi ağ balığı, yem olur
    circir: 0.15,
    cizgili_kedi_baligi: 0.15, // İSTİLACI + zehirli dikenler
    dikenli_cutre: 0.15,       // küçük, yemi soyar
    gelin_baligi: 0.15,
    gun_baligi: 0.15,
    kedi_baligi: 0.15,         // küçük köpekbalığı, geri atılır
    kulah: 0.15,
    papaz: 0.15,
    yazili_hani: 0.15,
    catal_sakal: 0.45,
    catalkuyruk: 0.45,
    dikenli_vatoz: 0.45,
    esmer_sokar: 0.45,
    hindistan_baligi: 0.45,
    iskaroz: 0.45,
    kilkuyruk: 0.45,
    komurcu_kaya: 0.45,
    kum_kayasi: 0.45,
    sokar: 0.45,
    zurna_baligi: 0.45,
    // Yunanistan kaydı; izmaritin aynı cinsten akrabaları.
    gr_marida: 0.45,
    gr_tserula: 0.45,

    // ══ UNITED_KINGDOM — KABA GEÇİŞ [2026-08-31] ══════════════════════════
    // Türkiye kadar ayrıntılı DEĞİL, bilerek. Sahibin talimatı: "bu türkiye
    // kadar detaylı olmayacak, daha kaba yapılacak."
    //
    // O bölgede üç eksenin de kapsamı %0'dı: 48 türün hepsi varsayılan 1.0
    // alıyor, yani "yalnızca hedef türler" süzgeci ölü kalıyor ve harami
    // uyarısı hiç çalışmıyordu. Bu geçiş o boşluğu kapatıyor.
    //
    // Tabloda YER ALMAYAN 39 tür 1.0 döner → hedef. Doğru olan da bu:
    // levrek, morina, sarı mezgit, kalkan, pisi, dil, uskumru, camgözler,
    // vatozlar, mığrı, ling, çipura, barbunya, somon, deniz alası, ballan
    // çırçırı, halibut, brill — hepsi UK'de peşine düşülen türler.
    //
    // İSTİLACI: UK listesinde yok. Uydurulmadı. (UK sularının bilinen
    // istilacısı pembe somon Oncorhynchus gorbuscha, o da species.js'de yok.)
    uk_poor_cod: 0.15,        // Trisopterus minutus — yem olur, tutulmaz
    uk_pouting: 0.15,         // Trisopterus luscus — "pout", yem olarak kullanılır
    uk_rockling: 0.15,        // Gaidropsarus — küçük, yenmez
    uk_wrasse_corkwing: 0.15, // Symphodus melops — küçük çırçır, yenmez
    uk_dogfish: 0.45,         // Scyliorhinus canicula — yenir ama peşine düşülmez
    uk_gurnard_grey: 0.45,    // Eutrigla gurnardus — kırmızı/mazak kadar değerli değil
    uk_scad: 0.45,            // Trachurus trachurus — çoğunlukla yem
    uk_spurdog: 0.45,         // Squalus acanthias — dikenli, çoğu geri atılır
    uk_witch: 0.45,           // Glyptocephalus cynoglossus — nadiren hedeflenir

    // ══ NEW_ZEALAND — kaba geçiş [2026-08-31] ═════════════════════════════
    nz_barracouta: 0.15,      // Thyrsites atun — NZ'de baş belası, çoğu geri atılır
    nz_carpet_shark: 0.15,    // Cephaloscyllium isabellum — yenmez
    nz_frostfish: 0.15,       // Lepidopus caudatus — oltayla hedeflenmez
    nz_jack_mackerel: 0.15,   // Trachurus novaezelandiae — yem balığı
    nz_koheru: 0.15,          // Decapterus koheru — yem balığı
    nz_piper: 0.15,           // Hyporhamphus ihi — yem balığı
    nz_blue_warehou: 0.45,    // Seriolella brama — ticari tür, olta hedefi değil
    nz_gemfish: 0.45,         // Rexea solandri
    // nz_red_cod (Pseudophycis bachus) ÇIKARILDI [2026-09-01] — 7/7 oybirliği.
    // Eski gerekçem "eti yumuşak, düşük değer"di; NZ amatör balıkçısı bu türü
    // alıp yiyor. Tablodan düşen anahtar 1.0 → hedef tür.
    nz_scorp: 0.45,           // Scorpaena papillosa — dikenli, tesadüfi
    nz_sea_perch: 0.45,       // Helicolenus percoides
    nz_seven_gill: 0.45,      // Notorynchus cepedianus — çoğu bırakılır
    nz_silver_warehou: 0.45,  // Seriolella punctata
    nz_spiny_dogfish: 0.45,   // Squalus acanthias — NZ'de de pest sayılır

    // ══ USA_NORTHEAST — kaba geçiş [2026-08-31] ═══════════════════════════
    usne_cunner: 0.15,        // Tautogolabrus adspersus — "bergall", klasik yem hırsızı
    usne_menhaden: 0.15,      // Brevoortia tyrannus — "bunker", saf yem balığı
    usne_ocean_pout: 0.15,    // Zoarces americanus — yenmez
    usne_sculpin: 0.15,       // Myoxocephalus — tesadüfi, geri atılır
    usne_sea_raven: 0.15,     // Hemitripterus americanus — yenmez
    usne_sea_robin: 0.15,     // Prionotus carolinus — çoğu geri atılır
    usne_windowpane: 0.15,    // Scophthalmus aquosus — çok ince, yenmez
    usne_american_plaice: 0.45,
    usne_blue_runner: 0.45,   // Caranx crysos — US NE'de çoğunlukla yem
    usne_red_hake: 0.45,      // Urophycis chuss
    usne_shad_hickory: 0.45,  // Alosa mediocris — eti kılçıklı
    usne_silver_perch: 0.45,  // Bairdiella chrysoura — küçük
    usne_spiny_dogfish: 0.45, // Squalus acanthias — US NE'nin bir numaralı pest'i
    usne_spot: 0.45,          // Leiostomus xanthurus — küçük, çoğu yem
    usne_white_hake: 0.45,    // Urophycis tenuis
    usne_witch_flounder: 0.45,
    usne_yellowtail_flounder: 0.45,

    // ══ SOUTH_AFRICA — kaba geçiş [2026-08-31] ════════════════════════════
    // NOT: sa_snoek (Thyrsites atun) BİLEREK tabloda yok. Aynı tür NZ'de
    // nz_barracouta olarak baş belası sayılıyor ama Güney Afrika'da makbul
    // bir yemek balığı ve peşine düşülüyor. Anahtarlar ayrı olduğu için aynı
    // tür iki bölgede farklı sınıflanabiliyor — kasıtlı.
    sa_blacktail: 0.45,       // Diplodus capensis — "dassie", yemi soyar ama yenir
    // sa_zebra (Diplodus hottentotus) ÇIKARILDI [2026-09-01] — 7/7 oybirliği.
    // "Küçük sparid" diye 0.45 vermiştim; Güney Afrika'da kayadan avlanan
    // hedef sparidlerden. Tablodan düşen anahtar 1.0 → hedef tür.

    // ══ UAE / PERSIAN_GULF — kaba geçiş [2026-08-31] ══════════════════════
    // Dört türün ikisi resif balığı, olta hedefi değil. Diğer ikisi
    // (golden trevally, blacktip reef shark) tabloda yok → hedef.
    uae_arabian_butterflyfish: 0.15,  // Chaetodon melapterus — akvaryum balığı
    uae_sohal_surgeonfish: 0.15,      // Acanthurus sohal — otçul, neşterli
};
function avDegeri(key) {
    const v = AV_DEGERI[key];
    return (typeof v === 'number') ? v : 1.0;
}

// ── TEHLİKE BAYRAĞI — değerden BAĞIMSIZ eksen ────────────────────────────
// Zehirli / sokan / ısıran türler. Değerle ilgisi YOKTUR: iskorpit hem tutulur
// hem sokar. Amaç kullanıcıyı uyarabilmek, listeden eleme YAPMAK DEĞİL — bu
// yüzden ayrı bir küme olarak duruyor ve `avSinifi()` ile karışmıyor.
//
// Kullanılacağı yer istemci tarafıdır (uyarı rozeti). Sunucu şu an bu bayrağı
// yanıtta GÖNDERMİYOR; alan eklemek istemcide daha önce hiç çalışmamış kod
// yollarını açar (bkz. DEVIR-17-AGUSTOS.md §1.1 — aynı hata dört kez çökertti).
// Önce istemci sertleştirilip yayınlanacak, alan ondan sonra gönderilecek.
const TEHLIKELI_TURLER = new Set([
    'aslan_baligi',   // zehirli dikenler + istilacı
    'balon_baligi',   // tetrodotoksin + güçlü ısırık; satışı yasak
    'iskorpit',       // Scorpaena porcus — zehirli sırt dikenleri
    'kurbaga',        // Uranoscopus scaber — zehirli + elektrik organı
    'lipsoz',         // Scorpaena scrofa — iskorpitin iri akrabası
    'muren',          // Muraena helena — derin, enfeksiyon riski yüksek ısırık
    'trakonya',       // Trachinus draco — Türkiye kıyılarının en sık sokan türü
    'vatoz',          // Dasyatis pastinaca — kuyruk dikeni
    // [2026-12-29] yeni türler (kaynak: FishBase, "venomous / poisonous to eat")
    'benekli_balon',       // Torquigener — tetrodotoksin, yenmez
    'cizgili_kedi_baligi', // Plotosus lineatus — sırt ve göğüs dikenleri çok zehirli
    'esmer_sokar',         // Siganus luridus — yüzgeç dikenleri zehirli
    'hindistan_baligi',    // Sargocentron rubrum — yanak dikeni zehirli
    'sokar',               // Siganus rivulatus — yüzgeç dikenleri zehirli
]);
/** Tür zehirli/sokan mı? Bilinmeyen anahtar FALSE döner (yeni tür güvenli sayılmaz,
 *  yalnızca "bilgi yok" sayılır — uyarı üretmez ama eleme de yapmaz). */
function tehlikeliMi(key) {
    return TEHLIKELI_TURLER.has(key);
}

// ── YEM HIRSIZI — "boş iğne" ekseni ────────────────────────────
// [2026-08-25]
//
// SORU: bu balık iğnedeki yemi yer ama KENDİSİ takılmaz mı? Yani balıkçı
// iğneyi BOŞ mu çeker? Bu bir SIKLIK sorusudur, imkân sorusu değil —
// neredeyse her balık bazen takılır.
//
// DEĞERLE İLGİSİ YOKTUR. İzmarit pazarda satılır ve tavası yenir, ama
// Türkiye'nin en bilinen yem hırsızıdır. Bu yüzden AV_DEGERI'den AYRI
// bir küme; ikisini birleştirme denemesi iki kez battı.
//
// NEDEN ELLE YAZILDI: species.js ağız büyüklüğünü, beslenme
// saldırganlığını, yeme yaklaşım biçimini KODLAMIYOR. Otomatik
// sınıflandırma iki kez denendi, ikisi de battı — ikincisinde izmarit
// "hırsız değil" çıktı (AV_DEGERI'de yok → varsayılan 1.0 → hedef tür).
//
// KÜME NASIL KURULDU: beş bağımsız AI'a aynı soru soruldu; çıktılar
// tools/denetle-ai-cikti.js süzgecinden geçirildi (gizli sınama türleri,
// "E" şişmesi tavanı/tabanı, eksen bazında "?" oranı). Elenen çıktılar
// oya katılmadı. Satır sonundaki n/5 geçerli oy sayısıdır.
const YEM_HIRSIZI = new Set([
    'izmarit',   // 5/5 · küçük ağız didikler, iğne boş gelir — klasik harami
    'aterin',    // 5/5 · kıyıya çok yakın sürüler; AYNI ZAMANDA YEM_BALIGI
    'isparoz',   // 5/5 · ekmeği didikler, sürü hâlinde iğneyi soyar
    'kupes',     // 5/5 · orta suda yemi parçalar; AYNI ZAMANDA YEM_BALIGI
    'sarpa',     // 4/5 · otobur ama ekmeği tırtıklar
    'cutre',     // 4/5 · sert gaga yemi koparır, misinayı bile keser
    'lapin',     // 4/5 · kayalıkta sürekli gagalar
    'hani',      // 3/5 · SAHİBİN KARARI: "tam yem yiyici, harami türü"
    'lokum',     // 3/5 · SAHİBİN KARARI: "hem yemci hem hedef"
    // [2026-08-29] SAHİBİN KARARI — beş AI oylamasından geçmedi.
    // Kayalıkta iğnedeki yemi didikleyen klasik türlerden. YEM_BALIGI
    // kümesinde de var: aterin, kupes, izmarit ve isparoz gibi ÇİFT ROL —
    // hem yemi soyar hem kendisi değerli canlı yemdir.
    'horozbina',

    // [2026-12-29] Yeni eklenen türler. Oylamadan GEÇMEDİ; her biri yukarıda kabul
    // edilmiş bir türün aynı aileden ve aynı davranışta akrabasıdır.
    'papaz',          // Chromis chromis — Gökova kıyı avının %30'u, küçük ağız didikler
    'yazili_hani',    // hani ile aynı cins (Serranus)
    'gelin_baligi',   // Labridae, lapin gibi gagalar
    'gun_baligi',     // Labridae, lapin gibi gagalar
    'circir',         // Labridae, lapin gibi gagalar
    'dikenli_cutre',  // çütre gibi küçük, sert ağız
    'gr_marida',      // izmarit ile aynı cins (Spicara), yalnız Yunan suları
    'gr_tserula',     // izmarit ile aynı cins (Spicara), yalnız Yunan suları

    // ── UNITED_KINGDOM, kaba geçiş [2026-08-31] ──────────────────────────
    // Beş AI oylamasından geçmedi; UK olta balıkçılığının kendi terimi olan
    // "bait robber" tanımına göre seçildi. Türkiye kümesi kadar ayrıntılı
    // değil, bilerek (sahibin talimatı: "daha kaba yapılacak").
    'uk_pouting',           // UK'de klasik yem hırsızı, kıyıdan bir numaralı şikâyet
    'uk_poor_cod',          // aynı cins (Trisopterus), aynı davranış
    'uk_rockling',          // küçük ağız, yemi didikler
    'uk_wrasse_corkwing',   // küçük çırçır, yemi gagalar
    'uk_dogfish',           // yemi bütün yutar; kıyı balıkçısının baş belası

    // ── NEW_ZEALAND [2026-08-31] ─────────────────────────────────────────
    'nz_barracouta',        // dişleriyle kösteği kesip yemi alır — NZ'nin bir numaralı şikâyeti
    'nz_spiny_dogfish',     // sürü hâlinde basar, yemi bitirir
    'nz_carpet_shark',      // yemi yutar, çıkarması zor

    // ── USA_NORTHEAST [2026-08-31] ───────────────────────────────────────
    'usne_cunner',          // "bergall" — bölgenin klasik yem soyucusu
    'usne_sea_robin',       // yemi alır, hedef değil
    'usne_spiny_dogfish',   // sürü basınca av biter
    'usne_sculpin',         // yemi yutar
    'usne_sea_raven',       // yemi yutar

    // ── SOUTH_AFRICA [2026-08-31] ────────────────────────────────────────
    'sa_blacktail',         // "dassie" — kayadan avda yemi soyan tür
]);
// KASTEN DIŞARIDA — AI'ların çoğu "hırsız" dediği hâlde elendiler.
// Gerekçe sahibin kendi balıkçılık bilgisi; oy çokluğu tek başına yeterli
// değil (v1 turunda üç AI birden çipuraya "hırsız" demişti):
//   kefal, sarikulak → hedef balık, yem tüketici değil
//   tekir, barbun    → değerli; yasal boyu küçük ama sepete gider
//   iskorpit, gelincik → hedef değil ama denk gelince alınır, geri atılmaz
//   ustura           → kıyıdan çok seyrek karşılaşılıyor

// ── YEM BALIĞI — "çapariyle tut, iri iğneye tak" ekseni ────────────
// SORU: kıyıdan bu balığı çapariyle/küçük iğneyle tutup, AYNI GÜN canlı ya
// da ölü olarak iri iğneye takmak Türkiye'de yaygın bir pratik mi?
//
// "Besin zincirinde yem olur" YETMEZ — balıkçının fiilen böyle kullanması
// gerekir. Bu yüzden lüfer/palamut gibi avcıların avladığı her küçük balık
// burada değil.
//
// İKİ KÜMENİN KESİŞMESİ KASITLI: aterin ve kupes hem yemi soyar hem
// değerli yemdir. Uyarı mantığı bunu şikâyeti fırsata çevirmek için
// kullanacak — "yemini o alıyor, çapariyle tut ve iri iğneye tak".
const YEM_BALIGI = new Set([
    'aterin',    // 5/5 · levrek-lüfer için birinci sınıf canlı yem
    'caca',      // 5/5 · avcıların ana yem zinciri (hırsız DEĞİL: süzücü)
    'kupes',     // 5/5 · çapariyle tutulup canlı takılır
    'hamsi',     // 5/5 · süzücü, iğneyi soyamaz; ölü yem olarak yaygın
    'istavrit',  // 5/5 · çapariyle kova doldurulur, lüfere canlı takılır
    'papalina',  // 5/5 · notunda "istavrit yemi olarak kritik" yazıyor
    'sardalya',  // 5/5 · gece çapariyle tutulup ölü yem yapılır
    'zargana',   // 5/5 · lüfer avında tercih edilen yem
    'zurna',     // 4/5 · İskarmoz — notunda lüfer/kofana yemi yazıyor
    'kolyoz',    // 4/5 · bütün ya da parça yem
    // [2026-08-29] SAHİBİN KARARI — beş AI oylamasından geçmedi, doğrudan
    // eklendi. Kayalıkta elle/küçük iğneyle tutulup lahos, orfoz, sinağrit
    // ve akya için canlı takılır; Türkiye kıyısında yaygın pratik.
    'horozbina',
    // [2026-12-29] Oylamadan geçmedi; istavrit ve sardalya ile aynı kullanım.
    'karagoz_istavrit',
    'buyuk_sardalya',

    // ── [2026-08-29] İKİNCİ TUR — ayrı bir soruşturmadan geldi ──────────
    // Beş AI'a + bir balıkçılık forumuna "canlı yem olarak hangi balık
    // kullanılır" soruldu; cevaplar sayılarak özetlendi (kopyala-yapıştır
    // denetlendi, altı kaynak da bağımsız). Satır sonundaki n/6 oy sayısı.
    //
    // ⚠ SAYIM TUZAĞI, tekrarlanırsa dikkat: JS'te 'İ'.toLowerCase() düz 'i'
    // vermiyor, BİRLEŞİK NOKTALI i veriyor (i + U+0307). İlk sayımda İ ile
    // başlayan türler eksik çıktı — İstavrit 3/6 göründü, oysa 6/6. Türkçe
    // normalizasyon yapılmadan yapılan sayıma güvenilmez.
    'kefal',     // 6/6 · ALTI KAYNAK DA SAYDI. Forum: "en çok yem olarak
                 //       kullanılan kuşkusuz kefaldir". Hava kesesi sayesinde
                 //       saatlerce canlı kalıyor — canlı yemde belirleyici olan bu.
    'izmarit',   // 4/6 · ÇİFT ROL (aşağıdaki nota bak)
    'isparoz',   // 4/6 · ÇİFT ROL. Forum takma tekniğini bile anlatıyor: 10-15 cm,
                 //       sırtın üst köşesinden tek iğne, kilit bağı YOK.
    'uskumru',   // 3/6 · SAHİBİN GEREKÇESİ: eti yağlı ve kokulu olduğu için
                 //       uzaktaki büyük balığın dikkatini hızla çekiyor; sudaki
                 //       enerjik hareketi saldırı içgüdüsünü tetikliyor.
                 //       Hedef: akya, orkinos, lüfer, kofana, sarıkanat.
                 //       (kolyoz zaten listedeydi, uskumru boşta kalmıştı)
]);
// ── DIŞARIDA BIRAKILANLAR — oy aldılar ama girmediler ──────────────────
// SAHİBİN KARARI:
//   karagöz (3/6) → "tercih edilmiyor"
//   barbun  (3/6) → yem olarak kullanımı ikna edici bulunmadı
//   sarpa   (1/6) → kaynağın kendisi eliyor: "çabuk öldüğü için tercih edilmiyor"
//
// YASAL SEBEPLE ELENDİ — bu küme uygulamada "canlı yem fırsatı" uyarısını
// tetikliyor; buraya konsa uygulama kullanıcıya SUÇ TAVSİYE EDERDİ:
//   palamut/orkinos yavrusu, "tombik" → orkinos kotaya ve korumaya tabi
//   çinekop / küçük lüfer             → lüferin yasal boyu var
//   küçük levrek                      → yasal boy altı levrek yem yapılamaz
// Bunları öneren AI'lar Türkiye mevzuatını bilmiyor. Oy çokluğu tek başına
// yeterli değil — bu kümede yasa her zaman oyu yener.
//
// KAPSAM DIŞI: tatlı su türleri (turna, sazan, yayın, alabalık) — uygulama
// dört denizle sınırlı. Omurgasızlar (teke, sülünez, boru kurdu, mamun,
// kalamar, yengeç) ayrı iş; bunlar tür kümesine değil, species.js içindeki
// advice.bait alanına ait.
//
// ⚠ KEFAL'İN YAN ETKİSİ: aşağıdaki `avci` seçimi `!yemBaligiMi(...)` diyor,
// yani kefal artık "peşine düşülecek avcı" olarak SEÇİLEMİYOR. İstenen
// davranış bu ("kefal yakala, kefalle kefal tut" saçma olurdu) ama kefalin
// baskın olduğu noktalarda uyarı bir alt türe kayacak. Bilinerek böyle.
/** İğnedeki yemi soyup kaçan tür mü? Bilinmeyen anahtar FALSE. */
function yemHirsiziMi(key) {
    return YEM_HIRSIZI.has(key);
}
/** Avcı balık için fiilen yem olarak kullanılan tür mü? Bilinmeyen anahtar FALSE. */
function yemBaligiMi(key) {
    return YEM_BALIGI.has(key);
}

// ── ÖZEL UYARILAR ─────────────────────────────────────────────────────────
// [2026-08-25] Analiz sonucunda kendi başına duran bir bölüm. Doluysa açılır,
// boşsa istemcide hiç görünmez — bu yüzden "uyarı yok" diye bir metin YOK.
//
// TETİKLEYİCİ NEDEN MUTLAK DEĞİL, FARK: "izmarit > 60" tek başına yetmez.
// Levrek 80 / izmarit 70 olan bir günde uyarıya gerek yoktur — zaten levrek
// tutulacak. Uyarı, hırsızın hedefe belirgin fark attığı durumda anlamlı.
// Her yerde fırlayan uyarı, uyarı değildir.
// [2026-08-26] EŞİKLER ÖLÇÜLEREK YENİDEN KURULDU.
//
// Önceki model "hırsız hedeften 15 puan öndeyse alarm" diyordu. 20 kıyı
// noktasında ölçüldü: gerçek fark dağılımı -8, -5, 0, 0, 1, 2, 2 — EN YÜKSEK
// FARK 2. Skorlama motoru türleri dar bir banda topluyor (Ege'de her şey
// 63-81 arası), dolayısıyla 15 puanlık fark diye bir dünya yok. Kırmızı kart
// matematiksel olarak imkânsızdı ve 20 noktanın hiçbirinde çalmadı.
//
// Fark anlamlı sinyal değil; ÇOKLUK anlamlı. Aynı ölçümde tablo şu:
//   3 harami birden aktif -> 4 nokta  (Ayvalık, Dikili, Güzelbahçe, Selçuk)
//   1-2 harami           -> 4 nokta
//   hiç                  -> 12 nokta (Marmara ve Karadeniz'in tamamı)
// "İstila" kelimesinin karşılığı tam olarak burada.
const OZEL_UYARI_HIRSIZ_ESIK = 65;   // altında hiç uyarı üretilmez
const OZEL_UYARI_ISTILA_SAYI = 3;    // bu kadar harami birden aktifse "istila"
const OZEL_UYARI_FIRSAT_ESIK = 60;   // yem balığı bu skorun üstündeyse fırsat
const OZEL_UYARI_AVCI_ESIK   = 50;   // fırsat yalnız peşine düşülecek avcı varsa

// ── TRAKONYA + BULANIK SU ────────────────────────────────────────────────
// [2026-08-31] Kaynak: Ege Ü. "İzmir Balıkçılığı", zehirli türler bölümü.
// Kitabın tarif ettiği kaza mekanizması ŞARTA BAĞLI, sabit değil:
//
//   "Düşmanlarından korunmak veya avlarından gizlenmek amacıyla genelde
//    kendilerini zeminin altına gömerler... İnsanların yaklaşması karşısında
//    bulundukları yerden birkaç metre uzaklaşıp tekrar gizlenirler. ANCAK EĞER
//    dip dalgalar veya insanların oluşturduğu yoğunluk sebebiyle bulanık bir
//    vaziyette ise normal olarak yaklaşan insanları farkına varamaz ve üzerine
//    basılması sonucu... ÖLÜMLE SONUÇLANAN yaralanmalar meydana gelebilir."
//
// Yani "balık listede var" başka, "bugün üzerine basma riski yüksek" başka.
// Dört şart birlikte aranıyor: tür aktif + sığ + kumlu/çamurlu zemin +
// bulanık ya da dip dalgası. Hepsinin verisi elimizde.
//
// ⚠ EŞİKLER SAHADA AYARLANACAK. İlk değerler kitabın tarifinden türetildi,
// ölçümden değil. Uyarı her tetiklendiğinde loga satır düşüyor; birkaç
// haftalık logdan sonra bu dört sayı gerçek dağılıma göre sıkılır.
//
// VARSAM (Echiichthys vipera) KAPSAM DIŞI — sahibin kararı, 2026-08-31:
// "varsam ekleme, türkiyede bilinen balık değil." Kaynak kitap onu "ailenin en
// kuvvetli zehirlisi" diye işaretliyor ama species.js'e girmeyecek. Bu uyarı
// yalnız trakonya üzerinden çalışır. YENİDEN AÇMA.
const OZEL_UYARI_TRAKONYA_ESIK       = 45;   // tür bu skorun altındaysa uyarı yok
const OZEL_UYARI_TRAKONYA_DERINLIK_M = 15;   // bundan derinse üzerine basılmaz
const OZEL_UYARI_TRAKONYA_BERRAKLIK  = 55;   // calculateClarity 5-100; altı "bulanık"
const OZEL_UYARI_TRAKONYA_DALGA_M    = 0.5;  // dip dalgası — kitabın ikinci şartı
const OZEL_UYARI_TRAKONYA_ZEMIN      = ['SAND', 'MUD', 'MIXED'];  // gömülebildiği zemin

// Hırsızlık mekanizması → tavsiye. Hepsine aynı şeyi yazmak yanlış olurdu:
// çütre'nin sorunu ağız büyüklüğü değil, misinayı kesen gagası.
const HIRSIZ_MEKANIZMA = {
    izmarit: 'kucukAgiz', aterin: 'kucukAgiz', isparoz: 'kucukAgiz',
    kupes:   'kucukAgiz', hani:   'kucukAgiz', lokum:   'kucukAgiz',
    cutre:   'sertGaga',
    sarpa:   'gagalar',   lapin:  'gagalar',
    papaz:   'kucukAgiz', yazili_hani: 'kucukAgiz', dikenli_cutre: 'sertGaga',
    gelin_baligi: 'gagalar', gun_baligi: 'gagalar', circir: 'gagalar',
    gr_marida: 'kucukAgiz', gr_tserula: 'kucukAgiz',
    // UNITED_KINGDOM [2026-08-31]. uk_dogfish BİLEREK yok: yemi didiklemiyor,
    // bütün yutuyor — "yemi sağlam bağla" tavsiyesi ona yanlış olurdu. Eşlemede
    // olmayan tür sessizce genel tavsiyeye düşüyor (sertYem + bolYem).
    uk_pouting: 'kucukAgiz', uk_poor_cod: 'kucukAgiz', uk_rockling: 'kucukAgiz',
    uk_wrasse_corkwing: 'gagalar',
    // [2026-08-31] Diğer bölgeler. Yemi YUTAN türlere (camgözler, iskorpitler,
    // halı köpekbalığı) bilerek mekanizma verilmedi — "yemi sağlam bağla"
    // onlara yanlış tavsiye olurdu; genel tavsiyeye düşüyorlar.
    nz_barracouta: 'sertGaga',   // dişleri kösteği kesiyor → çelik köstek doğru tavsiye
    usne_cunner: 'kucukAgiz',
    sa_blacktail: 'kucukAgiz',
};

/**
 * Skor listesinden özel uyarıları üretir. Liste SKORA GÖRE AZALAN sıralı
 * gelmelidir (fishList.sort zaten öyle yapıyor); [0] en yüksek demektir.
 *
 * Boş dizi döner — null değil. İstemcide `isEmpty()` tek kontrolle bölümü
 * gizler; null denetimi ayrıca gerekmez.
 */
// ── FIRTINA SONRASI YATIŞMA PENCERESİ  [2026-10-24] ─────────────────────
// Usta kıyı balıkçısının "fırtına arkası" avı: deniz patladıktan sonra dalga
// avlanılabilir seviyeye indiğinde, dip hâlâ karışık ve su bulanıkken levrek
// gibi türler kıyıya yakın beslenir. Bilgi balıkçı bilgisidir; PUANA GİRMEZ —
// yalnız özel uyarı olarak söylenir (sahip: "önce rozet, ölçmeden puana yok").
//
// Veri ek çağrı istemiyor: marine zaten past_days=7 ile geliyor. Dizi, fetch
// tavanı uygulanmış hâliyle okunur — kapalı koyda "fırtına" uydurulmasın.
const YATISMA_TEPE_M          = 1.2;   // son 48 saatte en az bu dalga (fırtına sayılır)
const YATISMA_ORAN            = 0.5;   // pencere: dalga tepenin en çok yarısı…
const YATISMA_AVLANIR_M       = 0.8;   // …ve kıyıdan avlanılabilir seviyede
const YATISMA_TEPE_SONRA_SAAT = 36;    // tepeden bu kadar saat sonra su durulur, pencere kapanır
const YATISMA_ILERI_SAAT      = 24;    // pencere en çok bu kadar ileride aranır

/**
 * dalgalar: saatlik dalga yüksekliği (m), zamanlar: aynı indeksli yerel saat dizisi,
 * simdi: "şu an"ın indeksi. Pencere yoksa null.
 */
function yatismaPenceresi(dalgalar, zamanlar, simdi) {
    if (!Array.isArray(dalgalar) || !Number.isInteger(simdi) || simdi < 0 || simdi >= dalgalar.length) return null;
    const n = dalgalar.length;
    const d = (i) => (typeof dalgalar[i] === 'number' && isFinite(dalgalar[i])) ? dalgalar[i] : null;

    // Tepe: son 48 saat + önümüzdeki 12 saat (fırtına henüz bitmemiş olabilir).
    let tepe = -1, tepeIdx = -1;
    for (let i = Math.max(0, simdi - 48); i <= Math.min(n - 1, simdi + 12); i++) {
        const v = d(i);
        if (v !== null && v > tepe) { tepe = v; tepeIdx = i; }
    }
    if (tepe < YATISMA_TEPE_M) return null;

    const esik = Math.min(YATISMA_AVLANIR_M, tepe * YATISMA_ORAN);
    let bas = -1, bit = -1;
    for (let i = Math.max(simdi, tepeIdx + 1); i <= Math.min(n - 1, simdi + YATISMA_ILERI_SAAT); i++) {
        const v = d(i);
        if (v === null) break;
        const uygun = v <= esik && (i - tepeIdx) <= YATISMA_TEPE_SONRA_SAAT;
        if (uygun) { if (bas < 0) bas = i; bit = i; }
        else if (bas >= 0) break;          // ilk kesintisiz pencere
    }
    if (bas < 0) return null;
    return {
        basIdx: bas, bitIdx: bit, tepeIdx,
        tepeM: tepe, simdiM: d(simdi),
        basZaman: Array.isArray(zamanlar) ? (zamanlar[bas] || null) : null,
        bitZaman: Array.isArray(zamanlar) ? (zamanlar[bit] || null) : null,
        tepeZaman: Array.isArray(zamanlar) ? (zamanlar[tepeIdx] || null) : null,
        simdiZaman: Array.isArray(zamanlar) ? (zamanlar[simdi] || null) : null,
        basM: d(bas),
        acikMi: bas === simdi,
    };
}

// Fırtına arkası beslenmesiyle bilinen kıyı türleri (balıkçı bilgisi). Uyarıda
// yalnız bu listeden o noktada aktif olanlar rozet olarak gösterilir; liste boşsa
// (ör. yurt dışı bölge anahtarları) uyarı yine çıkar, rozet olmaz.
const YATISMA_TURLERI = ['levrek', 'sargoz', 'karagoz', 'cipura', 'mirmir'];
const YATISMA_TUR_ESIK = 40;

function ozelUyarilariUret(fishList, lang, kosul) {
    if (!Array.isArray(fishList) || fishList.length === 0) return [];
    const t = i18n(lang).ozelUyari;
    if (!t) return [];   // dil bloğu eksikse sessizce boş dön, çökme
    const uyarilar = [];
    const yuvarla = (s) => Math.round(Number(s) || 0);

    const hirsizlar = fishList.filter(f => yemHirsiziMi(f.key));
    // Hedef = peşine düşülen tür. Hırsız, zehirli ve istilacı olanlar dışarıda;
    // 'İSTİLACI' zaten kullanıcının süzgecinde kapalı, karşılaştırmaya girerse
    // "hedefin var" yanılsaması üretir.
    const hedefler = fishList.filter(f =>
        !yemHirsiziMi(f.key) && !tehlikeliMi(f.key) && f.category !== 'İSTİLACI');

    const enHirsiz = hirsizlar[0] || null;
    const enHedef  = hedefler[0] || null;

    // Eşiği geçen haramiler. Kaç tane olduğu hem seviyeyi belirliyor hem de
    // kullanıcıya gösteriliyor — tek lokum ile üç tür birden aynı şey değil.
    const aktifHirsizlar = hirsizlar.filter(f => f.score >= OZEL_UYARI_HIRSIZ_ESIK);

    if (enHirsiz && enHirsiz.score >= OZEL_UYARI_HIRSIZ_ESIK) {
        // İstila = çokluk. Hedef hiç yoksa da istila sayılır: ortada tutulacak
        // bir şey kalmamış, gelen her vuruş harami demektir.
        //
        // [2026-12-29] "3 harami" eşiği 10 türlük kümeyle ölçülmüştü. Küme 16'ya çıkınca
        // istila uyarısı Ege'de iki, Akdeniz'de üç katına fırladı. Yeni altı tür listede
        // ve uyarı metninde görünür, ama istila SAYIMINA girmez; eşik anlamını korur.
        const sayimDisi = ['papaz', 'yazili_hani', 'gelin_baligi', 'gun_baligi', 'circir', 'dikenli_cutre', 'gr_marida', 'gr_tserula'];
        const istilaSayisi = aktifHirsizlar.filter(f => !sayimDisi.includes(f.key)).length;
        const alarm = istilaSayisi >= OZEL_UYARI_ISTILA_SAYI || !enHedef;
        const mek = HIRSIZ_MEKANIZMA[enHirsiz.key];
        const tavsiyeler = [];
        if (mek && t.tavsiye[mek]) tavsiyeler.push(t.tavsiye[mek]);
        tavsiyeler.push(t.tavsiye.sertYem, t.tavsiye.bolYem);

        uyarilar.push({
            tip: 'YEM_HIRSIZI',
            seviye: alarm ? 'yuksek' : 'orta',
            baslik: alarm ? t.baslikHirsiz : t.baslikYemGider,
            metin: alarm
                ? (enHedef
                    ? t.hirsizMetin(enHirsiz.name, yuvarla(enHirsiz.score), enHedef.name, yuvarla(enHedef.score))
                    : t.hirsizMetinHedefsiz(enHirsiz.name, yuvarla(enHirsiz.score)))
                : t.yemGiderMetin(enHirsiz.name, yuvarla(enHirsiz.score)),
            tavsiyeler,
            turler: aktifHirsizlar
                .slice(0, 3)
                .map(f => ({ key: f.key, ad: f.name, skor: yuvarla(f.score) })),
        });
    }

    // CANLI YEM FIRSATI — şikâyeti fırsata çeviren kısım.
    //
    // Yalnız peşine düşülecek bir avcı da varsa gösterilir. Avcı yoksa
    // "çapariyle yem tut" tavsiyesi havada kalır ve her analizde fırlayan
    // bir başka gürültü olur. Aterin/kupes iki kümede birden olduğu için
    // aynı balık hem hırsız hem fırsat satırında görünebilir — kasıtlı.
    const yemler = fishList.filter(f => yemBaligiMi(f.key));
    const enYem = yemler[0] || null;
    const avci  = hedefler.find(f => !yemBaligiMi(f.key)) || null;
    if (enYem && enYem.score >= OZEL_UYARI_FIRSAT_ESIK &&
        avci && avci.score >= OZEL_UYARI_AVCI_ESIK) {
        uyarilar.push({
            tip: 'YEM_FIRSATI',
            seviye: 'bilgi',
            baslik: t.baslikFirsat,
            metin: t.firsatMetin(enYem.name, yuvarla(enYem.score), avci.name, yuvarla(avci.score)),
            tavsiyeler: [],
            turler: [{ key: enYem.key, ad: enYem.name, skor: yuvarla(enYem.score) }],
        });
    }

    // ── FIRTINA SONRASI YATIŞMA ──────────────────────────────────────────
    // Gerekçe ve eşikler: YATISMA_* tanımlarının üstünde. Ölçüldü (24 Eki,
    // 13 kıyı × 92 gün): anların %1,6'sında açık; 14-15 Eki fırtınasını
    // Bozcaada/Bandırma/Karaburun'da yakaladı, sakin kıyılarda hiç çalmadı.
    if (kosul && kosul.yatisma && t.baslikYatisma) {
        const y = kosul.yatisma;
        const ondalik = (x) => {
            const s = (Number(x) || 0).toFixed(1);
            return lang === 'en' ? s : s.replace('.', ',');
        };
        // Saat yerel ("2026-10-24T18:00"); gün "şimdi"den farklıysa "yarın".
        const saat = (z) => {
            if (!z || typeof z !== 'string' || z.length < 16) return '';
            const yarin = !!(y.simdiZaman && z.slice(0, 10) !== y.simdiZaman.slice(0, 10));
            return t.yatismaSaat(yarin, z.slice(11, 16));
        };
        const turler = fishList
            .filter(f => f && YATISMA_TURLERI.includes(f.key) && Number(f.score) >= YATISMA_TUR_ESIK)
            .slice(0, 3)
            .map(f => ({ key: f.key, ad: f.name, skor: yuvarla(f.score) }));
        uyarilar.push({
            tip: 'YATISMA',
            seviye: 'bilgi',
            baslik: t.baslikYatisma,
            // Pencere tam bu saatte bitiyorsa "00:00'a kadar sürüyor" (saat 00:00'da)
            // tuhaf okunuyordu — tekrar oynatmada görüldü (Bozcaada 16 Eki 00:00).
            metin: !y.acikMi
                ? t.yatismaYakinda(ondalik(y.tepeM), ondalik(y.basM), saat(y.basZaman))
                : (y.bitIdx === y.basIdx
                    ? t.yatismaKapaniyor(ondalik(y.tepeM), ondalik(y.simdiM))
                    : t.yatismaAcik(ondalik(y.tepeM), ondalik(y.simdiM), saat(y.bitZaman))),
            tavsiyeler: [],
            turler,
            // [2026-10-24] Sahip: kart zaman çubuğunda pencere bitince kaybolsun
            // ve aralığı açıkça göstersin. Yerel saat ("2026-10-19T18:00"); bitiş
            // DAHİL — o saat hâlâ penceredir. Yalnız v52+ alır (YATISMA kapısı).
            basZaman: y.basZaman || null,
            bitZaman: y.bitZaman || null,
        });
        console.log(`[YATISMA] ${y.acikMi ? 'AÇIK' : 'yakında'} — tepe ${y.tepeM} m (${y.tepeZaman}), `
            + `şimdi ${y.simdiM} m, pencere ${y.basZaman} → ${y.bitZaman}, tür ${turler.length}`);
    }

    // ── TRAKONYA + BULANIK SU ────────────────────────────────────────────
    // Gerekçe ve eşikler: OZEL_UYARI_TRAKONYA_* tanımlarının üstünde.
    // `kosul` VERİLMEZSE bu blok hiç çalışmaz — eski çağrı yerleri (varsa)
    // birebir eski davranışı sürdürür, geriye dönük uyumlu.
    if (kosul && t.baslikTrakonya) {
        const trak = fishList.find(f => f && f.key === 'trakonya');
        const derinlik = Number(kosul.derinlik);
        const zeminUygun = OZEL_UYARI_TRAKONYA_ZEMIN.includes(kosul.zemin);
        const bulanik = Number(kosul.berraklik) < OZEL_UYARI_TRAKONYA_BERRAKLIK;
        const dipDalgasi = Number(kosul.dalga) >= OZEL_UYARI_TRAKONYA_DALGA_M;
        const sig = Number.isFinite(derinlik) && derinlik > 0 && derinlik <= OZEL_UYARI_TRAKONYA_DERINLIK_M;

        if (trak && Number(trak.score) >= OZEL_UYARI_TRAKONYA_ESIK
            && sig && zeminUygun && (bulanik || dipDalgasi)) {
            uyarilar.push({
                tip: 'TEHLIKE_ZEMIN',
                seviye: 'yuksek',
                baslik: t.baslikTrakonya,
                metin: t.trakonyaMetin(yuvarla(trak.score)),
                tavsiyeler: t.tavsiye && t.tavsiye.ayakSuru ? [t.tavsiye.ayakSuru] : [],
                turler: [{ key: trak.key, ad: trak.name, skor: yuvarla(trak.score) }],
            });
            // Eşikler sahada ayarlanacak; hangi koşulda çaldığını logdan görelim.
            console.log(`[TRAKONYA] uyarı verildi — skor ${yuvarla(trak.score)}, `
                + `derinlik ${derinlik.toFixed(1)} m, zemin ${kosul.zemin}, `
                + `berraklık ${Math.round(Number(kosul.berraklik))}, dalga ${Number(kosul.dalga).toFixed(2)} m`);
        }
    }

    return uyarilar;
}
// İstemciye gönderilecek etiket. SIRALAMAYI ETKİLEMEZ — sıralama saf skorla yapılır.
// 'target'  : peşine düşülen tür
// 'bycatch' : yakalanır ama hedeflenmez (yem balığı, istilacı, zehirli, düşük değerli)
// Bilinmeyen anahtar 'target' döner → yeni tür eklendiğinde davranış değişmez.
function avSinifi(key) {
    // [2026-08-25] YEM_HIRSIZI ÖNCE bakılır.
    //
    // HATA: avDegeri() tabloda OLMAYAN türe 1.0 döndürüyor, o da 0.6 eşiğini
    // geçip 'target' oluyordu. Yani AV_DEGERI'ye hiç yazılmamış bir tür
    // sessizce "hedef balık" sayılıyordu. İki tür tam olarak buradan
    // sızıyordu: izmarit ve kupes — ikisi de klasik yem hırsızı.
    //
    // Kullanıcının "yalnız hedef türler" toggle'ı bu yüzden izmariti
    // filtrelemiyordu. Varsayılanı 1.0'dan düşürmek TÜM tablosuz türleri
    // etkilerdi (874 türün çoğu); onun yerine yalnız bilinen hırsızlar
    // dışarı alınıyor — dar ve geri dönülür bir düzeltme.
    //
    // [2026-12-29] İSTİSNA: kupes yemi soyar AMA peşine de düşülür (sahip sordu, karar
    // kaynaklarla verildi). Amatör anketinde Foça avının %3,8'i, Gökova avının %7,8'i
    // (kg; Foça-Gökova ÖÇK amatör balıkçılık raporu); "Türkiye'de oltayla yakalanan ana
    // türler" arasında sayılır (Soykan ve Kınacıgil 2013). YEM_HIRSIZI ve YEM_BALIGI
    // üyeliği sürüyor → harami uyarıları değişmez. İzmarit bilerek burada değil.
    if (key === 'kupes') return 'target';
    if (YEM_HIRSIZI.has(key)) return 'bycatch';
    return avDegeri(key) < 0.6 ? 'bycatch' : 'target';
}

// ═══════════════════════════════════════════════════════════════════════════
// PUANLAMA MOTORU
// ═══════════════════════════════════════════════════════════════════════════

function calculateFishScore(fish, key, params, lang = 'tr') {
    // Koruma altındaki türler için skor her zaman 0
    if (fish.protected === true) {
        return {
            finalScore: 0,          // calculateWeightedDailyScore / 3HourWindow için
            score: 0,               // direkt erişim için
            name: getLoc(fish, 'name', lang),
            nameEn: fish.nameEn, icon: fish.icon,
            scientificName: fish.scientificName, photoId: fish.photoId,
            category: fish.category, regions: fish.regions,
            peakHours: fish.peakHours,
            peakHoursDesc: getLoc(fish, 'peakHoursDesc', lang),
            legalSize: boyMetni(fish, lang),
            note: getLoc(fish, 'note', lang),
            bait: "-", lure: "-", rig: "-", hook: "-",
            method: "-",
            penalties: i18n(lang).protected.penalties,
            activeTriggers: [], scoreDetails: {},
            // i18n metni Türkiye tebliğine atıf yapar; yurt dışı türünde (regions boş) türün kendi notu.
            reason: (fish.regions && fish.regions.length) ? i18n(lang).protected.reason : getLoc(fish, 'note', lang)
        };
    }
    // [TEMİZLİK 2026-08-03] moonPhase, isInstant ve moonAltitude buradan kaldırıldı:
    // üçü de destructure ediliyordu ama fonksiyon gövdesinde HİÇ okunmuyordu (moonAltitude
    // yalnızca eski kodu anlatan bir yorumda geçiyordu). Listede durmaları "bu veri skoru
    // etkiliyor" yanılgısı üretiyordu. Ay ışığının skora etkisi moonlightIntensity
    // üzerinden gelir (yalnız timeMode==='NIGHT'), ay fazının ayrı bir etkisi yoktur.
    const {
        tempWater, wave, windSpeed, windDir, clarity, rain,
        pressure,           // [yalnız görüntü] skora girmez; basıncın etkisi pressureTrend.change üzerinden
        timeMode, solunar, region, targetDate,
        currentSpeed, pressureTrend,
        depthAvg, hour, salinity,
        cloudCover, wavePeriod, oceanCurrent, tempShock, uvIndex,
        acclimTemp,         // [YENİ] termal uyum sıcaklığı — bkz. sıcaklık katmanı. Yoksa uyum uygulanmaz.
        swellHeight,        // [yalnız görüntü] scoreDetails.wave.swell alanında raporlanır
        chlorophyll, thermoclineDepth, moonlightIntensity,
        isBoat,
        substrate = null,   // EMODnet dip yapısı: ROCK | SAND | MUD | SEAGRASS | MIXED | null
        // YENİ (1D)
        windGust = 0, precipProb = 0, visibility = 20000,
        waveDirection = 0, windWaveHeight = 0, swellPeriod = 0,
        tideFlow = 0,
        shoreBearing = null   // [YENİ] {onshoreBearing, distanceKm} veya null — yalnız levrek dalga-yönü bonusunda
    } = params;

    const season = getSeason(targetDate.getMonth(), params.lat);
    const currentMonth = targetDate.getMonth(); // 0=Ocak, 11=Aralık
    let activeTriggers = [];

    // Habitat duyarlılığı — dip/derin türler yüzey koşullarından az etkilenir
    // [DÜZELTME] Liste 'DİP' (Türkçe noktalı İ) içeriyordu ama species.js kategorisi
    // 'DIP' (ASCII I) — bu Türkçe-i uyuşmazlığı yüzünden 19 "DIP" türü dip balığı olarak
    // TANINMIYOR, yüzey türü gibi işleniyordu (yanlış rüzgar/sis/yağış cezaları). İki
    // yazım da eklendi.
    const DEEP_BOTTOM_CATS = ['DIP_DERIN', 'DIP_KIYI', 'KAYALIK', 'DİP', 'DIP', 'DERİN'];
    const isDeepBottom = DEEP_BOTTOM_CATS.includes(fish.category);

    // Fonksiyonel-grup tabanlı biyolojik profil (eksik alanları kategoriden doldurur)
    const bio = resolveBio(fish);

    // SKOR DETAYLARI (Yıldız Sistemi)
    const scoreDetails = {};

    // 1. MEVSİMSEL (Max 22)  — s_season = seasonalEff * 22
    // monthlyActivity varsa 12 aylık hassas sistem, yoksa 4 mevsim kaba sistem
    let seasonalEff;
    let monthToUse = currentMonth;
    if (fish.isGlobal && params.lat < 0) {
        monthToUse = (currentMonth + 6) % 12;
    }

    // [2026-10-09] MEVSİM GEÇİŞİ KADEMELİ. Değer eskiden ayın/mevsimin 1'inde basamakla
    // değişiyordu (kalamar 1 Eyl +12,7, lidaki 1 Mar +13). Artık günün ±15 gün çevresindeki
    // 31 günün ortalaması: ay/mevsim ORTASI eskisiyle aynı, sınır ~1 aya yayılır. Kıyı
    // sezonu rampasıyla (3a19a5e) aynı yöntem. Göç/üreme bonusu da aynı pencereyle.
    const _pencereAylari = [];
    {
        const _t0 = targetDate.getTime();
        for (let o = -15; o <= 15; o++) _pencereAylari.push(new Date(_t0 + o * 86400000).getMonth());
    }
    const _ayOrtalamasi = (fn) => _pencereAylari.reduce((t, ay) => t + fn(ay), 0) / _pencereAylari.length;
    const _ayPayi = (aylar) => _pencereAylari.filter(ay => aylar.includes(ay)).length / _pencereAylari.length;

    if (fish.monthlyActivity && fish.monthlyActivity.length === 12) {
        const _guney = fish.isGlobal && params.lat < 0;
        seasonalEff = ekvatorKusagi(params.lat)
            ? fish.monthlyActivity.reduce((t, v) => t + v, 0) / 12   // [TROPİK 2026-12-01]
            : _ayOrtalamasi(ay => fish.monthlyActivity[_guney ? (ay + 6) % 12 : ay]);
    } else {
        // [DÜZELTME 2026-08-03] `|| 0.3` yerine `?? 0.3`. Eskisi MEŞRU SIFIRI eziyordu:
        // seasons.summer === 0 ("bu türü yazın hiç arama") yazan bir kayıt 0.3'e yükseliyor,
        // mevsim katmanı 22 puan olduğu için türe 6.6 puan hediye ediliyordu. `??` yalnızca
        // alan gerçekten yoksa/null ise devreye girer. Şu an canlı bir türü etkilemiyor
        // (sıfır mevsimli orfoz/mersin `protected` olduğu için zaten 0 döner, lahoz'un ise
        // monthlyActivity'si var → bu dal hiç çalışmaz), ama tek düzenlemeyle canlanabilirdi.
        seasonalEff = ekvatorKusagi(params.lat)
            ? ['winter', 'spring', 'summer', 'autumn'].reduce((t, s) => t + (fish.seasons[s] ?? 0.3), 0) / 4   // [TROPİK 2026-12-01]
            : _ayOrtalamasi(ay => fish.seasons[getSeason(ay, params.lat)] ?? 0.3);
    }

    // Göç bonusu — tür + bölge + ay uyumuysa ekle
    if (fish.migrationBonus && fish.migrationBonus[region]) {
        const mb = fish.migrationBonus[region];
        const _gocPayi = _ayPayi(mb.months);
        if (_gocPayi > 0) {
            // Opsiyonel sıcaklık tetikleyici (örneğin göç sadece su ısınınca başlar)
            const tempMatch = (mb.tempMin === undefined || tempWater >= mb.tempMin) &&
                (mb.tempMax === undefined || tempWater <= mb.tempMax);
            if (tempMatch) {
                seasonalEff = Math.min(1.0, seasonalEff + mb.bonus * _gocPayi);
                const localizedRegion = getLocalizedRegionName(region, lang);
                if (_gocPayi >= 0.5) activeTriggers.push(i18n(lang).triggers.migrationSeason(localizedRegion));
            }
        }
    }

    // Üreme bonusu — tür + bölge + ay uyumuysa ekle
    if (fish.spawningBonus && fish.spawningBonus[region]) {
        const sb = fish.spawningBonus[region];
        const _uremePayi = _ayPayi(sb.months);
        if (_uremePayi > 0) {
            // Üreme genellikle çok dar bir sıcaklık bandında gerçekleşir
            const tempMatch = (sb.tempMin === undefined || tempWater >= sb.tempMin) &&
                (sb.tempMax === undefined || tempWater <= sb.tempMax);
            if (tempMatch) {
                seasonalEff = Math.min(1.0, seasonalEff + sb.bonus * _uremePayi);
                const localizedRegion = getLocalizedRegionName(region, lang);
                if (_uremePayi >= 0.5) activeTriggers.push(i18n(lang).triggers.spawningSeason(localizedRegion));
            }
        }
    }
    let s_season = seasonalEff * 22;
    scoreDetails.season = { score: s_season, max: 22, stars: Math.round(seasonalEff * 5) };
    // [YALNIZ GÖRÜNTÜ 2027-01-01] Türün yılı: 12 ay ya da kış/ilkbahar/yaz/sonbahar (0-1) + şimdinin sırası.
    // Ekvator kuşağında puan yıl ortalamasıdır, mevsim yok → alan yazılmaz.
    if (!ekvatorKusagi(params.lat)) {
        const _simdiAy = targetDate.getMonth();
        const _yuvarla = (x) => Math.round(x * 20) / 20;
        if (fish.monthlyActivity && fish.monthlyActivity.length === 12) {
            const _kay = fish.isGlobal && params.lat < 0 ? 6 : 0;
            scoreDetails.season.yil = fish.monthlyActivity.map((_, ay) => _yuvarla(fish.monthlyActivity[(ay + _kay) % 12]));
            scoreDetails.season.simdi = _simdiAy;
        } else if (fish.seasons) {
            const _mevsimler = ['winter', 'spring', 'summer', 'autumn'];
            scoreDetails.season.yil = _mevsimler.map(m => _yuvarla(fish.seasons[m] ?? 0.3));
            scoreDetails.season.simdi = _mevsimler.indexOf(getSeason(_simdiAy, params.lat));
        }
    }

    // 2. SICAKLIK (Max 28)  — s_temp = tempScore * 28
    // [DÜZELTME: Trapezoid] — optMin/optMax varsa trapezoid, yoksa gaussian kullan.
    // optMin/optMax SPECIES_DB'ye girmeden dinamik olarak türetiliyor:
    //   optMin = opt ile min arasının %30'u yakını (sağ tarafa doğru)
    //   optMax = opt ile max arasının %30'u yakını (sol tarafa doğru)
    // Bu şekilde hiçbir türde SPECIES_DB değişikliği gerekmez.
    const tMin = fish.tempRange.min, tOpt = fish.tempRange.opt, tMax = fish.tempRange.max;
    const tOptMin = fish.tempRange.optMin ?? (tOpt - (tOpt - tMin) * 0.35);
    const tOptMax = fish.tempRange.optMax ?? (tOpt + (tMax - tOpt) * 0.35);

    // [YENİ] DERİNLİĞE GÖRE SICAKLIK — dip/derin türler yüzey SST'sini değil, tuttukları
    // derinlikteki suyu hisseder. Balığın optimum derinliği termoklinin ALTINDAysa, yüzey
    // sıcaklığı yerine tahmini derin-su sıcaklığı kullanılır (ikisinin küçüğü — derin su
    // yüzeyden sıcak olamaz). Böylece demersal türlere DÜRÜST DAR sıcaklık aralığı
    // verilebilir; yazın yüzey 26°C olsa bile bu türler haksızca sıfırlanmaz. Pelajik
    // türler (isDeepBottom değil) su kolonunda yukarı çıktığı için yüzey ısısını hisseder.
    let effTemp = tempWater;
    if (isDeepBottom && thermoclineDepth !== null && thermoclineDepth !== undefined
        && fish.depth && typeof fish.depth.opt === 'number' && fish.depth.opt > thermoclineDepth) {
        effTemp = Math.min(tempWater, estimateDeepTemp(region, params.lat));
    }

    // ── [YENİ 2026-08-06] TERMAL UYUM — "BALIK HAFIZASI" ───────────────────────
    // Sorun: tempRange.opt SABİT bir sayıydı. Gauss eğrisi her zaman aynı noktada
    // tepe yapıyordu — balığın son haftalarda neyin içinde yaşadığından bağımsız.
    // Biyolojide bu yanlış: balıklar termal uyum (thermal acclimation) gösterir,
    // optimumları yaşadıkları sıcaklığa doğru kayar.
    //
    // ÖLÇÜM (2026-08-05): saha gözlemlerinde temmuzda KAMERAYLA belgelenmiş 8 türün
    // hiçbiri sıcaklık katmanının %61'inden fazlasını alamıyordu; sübye aralık
    // dışındaydı. Yani motor, gerçekte tutulan balığa "burada olamazsın" diyordu.
    // Literatür tempRange değerleri çoğunlukla serin popülasyonlardan/laboratuvardan
    // gelir; Ege'nin ağustos balığı fizyolojik olarak başka bir noktada durur.
    //
    // MODEL: optimum, alışılmış sıcaklığa doğru α kadar kayar — ama SINIRLI:
    //     kayma = clamp(α·(T_uyum − opt), ±β·yarıAralık)
    // β·yarıAralık sınırı doğal olarak biyolojiyi taklit eder: dar toleranslı
    // (stenotermal) türler az kayar, geniş toleranslı (euritermal) türler çok.
    //
    // NEDEN min/max KAYMIYOR: bunlar genetik sınırlar ve ölümcül kapı
    // (getTempGateMultiplier) onlara dayanıyor. Uyum tepeyi oynatır, sınırı değil —
    // aksi halde soğuk su türü 30°C'de "uyum sağladı" diye listelenirdi.
    //
    // NEDEN DERİN TÜRLERE UYGULANMIYOR: effTemp yukarıda derin-su sabitine
    // çekildiyse, o balık zaten mevsimsel değişmeyen bir katmanda yaşıyor. Yüzeyden
    // türetilmiş uyum sıcaklığı onun için anlamsız olurdu.
    //
    // GERİYE DÖNÜK GÜVENLİK: acclimTemp yoksa (eski cache, başarısız çekim, 4 günden
    // az veri) tOptEff = tOpt kalır ve davranış BİREBİR eskisi gibi olur.
    // α TARAMASI (2026-08-06) — kazanç ile ayırt edicilik kaybı arasındaki denge ölçüldü.
    // Ege temmuz senaryosunda gözlenen 8 türün sıcaklık puanı ve durağan ilkbaharda
    // (20°C su, 20°C uyum) tam puan alan tür sayısı:
    //     α      gözlem kazancı    durağanda tam puan alan
    //   0.20        +5.7                +1 tür
    //   0.30        +8.3                +1 tür
    //   0.35        +9.0                +1 tür     ← seçildi
    //   0.45        +9.5                +5 tür     ← ayırt edicilik uçurumu
    // 0.35, ulaşılabilir kazancın %95'ini veriyor ama tam puan patlamasını önlüyor.
    // 0.45'e çıkmak yalnızca +0.5 puan getirip 4 tür daha tam puana taşıyordu — kötü takas.
    // Not: motorun Gauss eğrisi zaten bir kez SİVRİLTİLMİŞTİ çünkü 19°C'de türlerin %60'ı
    // tam puan alıyordu (bkz. getGaussianScore notu). α'yı yükseltmek onu geri bozar.
    // Literatür: termal uyum tepki oranı (ARR) tipik olarak 0.2-0.5 — 0.35 bandın ortası.
    const ACCLIM_ALFA = 0.35;      // optimumun deneyimi izleme gücü (0 = kitaba sadık)
    const ACCLIM_BETA = 0.35;      // azami kayma, yarı-aralığın oranı olarak
    let tOptEff = tOpt, tOptMinEff = tOptMin, tOptMaxEff = tOptMax, acclimShift = 0;
    const acclimUygulanabilir = (effTemp === tempWater)          // derin-su ezmesi olmadı
        && typeof acclimTemp === 'number' && !isNaN(acclimTemp)
        && typeof tOpt === 'number' && typeof tMin === 'number' && typeof tMax === 'number';
    if (acclimUygulanabilir) {
        const yariAralik = Math.max(1, (tMax - tMin) / 2);
        const azamiKayma = ACCLIM_BETA * yariAralik;
        acclimShift = Math.max(-azamiKayma, Math.min(azamiKayma, ACCLIM_ALFA * (acclimTemp - tOpt)));
        tOptEff = tOpt + acclimShift;
        tOptMinEff = tOptMin + acclimShift;
        tOptMaxEff = tOptMax + acclimShift;
    }

    // Gaussian/Trapezoid skoru — tepe uyum sıcaklığına kaymış olabilir
    const gaussianScore = getGaussianScore(effTemp, tMin, tOptEff, tMax, tOptMinEff, tOptMaxEff);

    // Lethal Gate — Çifte cezayı önlemek için doğrudan sıcaklık skoruna uygulanır.
    // DİKKAT: uyumdan ETKİLENMEZ, ham tMin/tMax kullanır (genetik sınır).
    const gateMultiplier = getTempGateMultiplier(effTemp, tMin, tMax);
    const tempScore = gaussianScore * gateMultiplier;

    let s_temp = tempScore * 28;
    const tempIdealText = (fish.tempRange && fish.tempRange.optMin && fish.tempRange.optMax) ? `${fish.tempRange.optMin}-${fish.tempRange.optMax}°C` : (fish.tempRange && fish.tempRange.opt ? `${fish.tempRange.opt}°C` : null);
    scoreDetails.temp = { score: s_temp, max: 28, stars: Math.round(tempScore * 5), value: tempWater, effTemp: (effTemp !== tempWater ? parseFloat(effTemp.toFixed(1)) : undefined), gate: gateMultiplier, idealText: tempIdealText };
    // [YALNIZ GÖRÜNTÜ 2027-01-01] Türün rahat ettiği ve dayanabildiği sıcaklık aralığı (°C).
    if ([tMin, tMax, tOptMinEff, tOptMaxEff].every(Number.isFinite)) {
        scoreDetails.temp.rahatMin = parseFloat(tOptMinEff.toFixed(1));
        scoreDetails.temp.rahatMax = parseFloat(tOptMaxEff.toFixed(1));
        scoreDetails.temp.dayanMin = tMin;
        scoreDetails.temp.dayanMax = tMax;
    }
    // Arayüz "balık hafızası" kartını bu alandan besleyecek. Kayma yoksa alan hiç yazılmaz.
    if (acclimShift !== 0) {
        scoreDetails.temp.acclim = {
            acclimTemp: acclimTemp,                                  // balığın alıştığı su
            bookOpt: tOpt,                                           // kitaptaki optimum
            effOpt: parseFloat(tOptEff.toFixed(1)),                  // uyumlu optimum
            shift: parseFloat(acclimShift.toFixed(1)),
            // Balık bugünkü suyu "sıcak" mı "serin" mi buluyor (kendi referansına göre)
            feels: tempWater < acclimTemp - 0.3 ? 'COOLER' : tempWater > acclimTemp + 0.3 ? 'WARMER' : 'SAME'
        };
    }

    // 3. ÇEVRESEL (Max 18)  — 4 bileşen × 4.5 (dalga + berraklık + rüzgar + bölge)
    let s_env = 0;

    // Dalga Puanı — Lineer Yumuşatma
    const targetWave = (fish.wavePref || 0.5) * 1.5;
    const waveScore = Math.max(0, 1 - Math.abs(wave - targetWave) / 1.5);
    s_env += waveScore * 4.5;
    scoreDetails.wave = { score: waveScore * 4.5, max: 4.5, stars: Math.round(waveScore * 5), value: wave, target: targetWave, idealText: `${targetWave.toFixed(1)}m` };

    // === FAZ 2: CAM DENİZ — Clarity cezası tür bazlı güçlendirme ===
    let clarityScore = 0.5;
    if (fish.clarityPref === "CLEAR" && clarity > 70) clarityScore = 1.0;
    else if (fish.clarityPref === "CLEAR" && clarity < 50) clarityScore = 0.2;
    else if (fish.clarityPref === "TURBID" && clarity < 60) clarityScore = 1.0;
    else if (fish.clarityPref === "TURBID" && clarity > 80) clarityScore = 0.3;
    else if (fish.clarityPref === "MODERATE") clarityScore = clarity > 40 && clarity < 80 ? 0.9 : 0.5;
    else if (fish.clarityPref === "ANY") clarityScore = 0.7;

    // Cam deniz güçlendirilmiş ceza (wave < 0.3 = durgun deniz)
    if (wave < 0.3 && clarity > 80) {
        if (fish.clarityPref === "TURBID") {
            // Bulanık su seven türler (levrek vb.) cam denizde çok zorlanır
            clarityScore *= 0.45; // 0.3 → ~0.14
        } else if (fish.clarityPref === "MODERATE") {
            clarityScore *= 0.65;
        }
        // CLEAR ve ANY seven türler cam denizden az etkilenir
    }

    s_env += clarityScore * 4.5;
    let clarityIdealText = 'Fark etmez';
    if (fish.clarityPref === 'CLEAR') clarityIdealText = '%70+';
    else if (fish.clarityPref === 'TURBID') clarityIdealText = '%60-';
    else if (fish.clarityPref === 'MODERATE') clarityIdealText = '%40-80';
    scoreDetails.clarity = { score: clarityScore * 4.5, max: 4.5, stars: Math.round(clarityScore * 5), value: Math.round(clarity), idealText: clarityIdealText };

    const windScore = calculateWindScore(windDir, windSpeed, region, params.lat, params.lon);
    s_env += windScore * 4.5;
    scoreDetails.wind = { score: windScore * 4.5, max: 4.5, stars: Math.round(windScore * 5), value: windSpeed, dir: windDir };

    // Habitat filtresi — bbox dışı veya yanlış bölgede sıfır skor
    if (!isInHabitat(fish, params.lat, params.lon, region)) {
        return { finalScore: 0, score: 0, reason: i18n(lang).reasons.outOfRegion(region, (fish.regions || []).join(', ')), activeTriggers: [], scoreDetails: {}, penalties: [] };
    }
    // isInHabitat true ise regionMatch her zaman tam puan
    // [DÜZELTME] Sabit "bölge" bonusu 4.5 → 1.5. Habitat filtresini geçen HER türe eşit
    // verildiği için ayırt edici değildi; sadece tüm skorları ~4.5 puan tabanla şişiriyordu
    // (bölge kalitesi zaten abundanceMult ile ele alınıyor). Düşük taban = daha az iyimserlik.
    s_env += 1.5;
    scoreDetails.region = { score: 1.5, max: 1.5, stars: 5 };

    // 4. AKTİVİTE (Max 20) - V2.2 Süper Sentez
    /**
     * [BİLİMSEL NOT]: Balığın beslenme saati (Diel pattern) sadece bir fırsat
     * penceresidir, garanti değildir. Uygun zaman diliminde s_activity = 20,
     * uyumsuz saatte tabana (~1.25) iner. (Not: eski yorum "tavan 16'ya çekildi"
     * diyordu ancak kod her zaman 20 veriyordu; yorum koda göre düzeltildi.)
     */
    let s_activity = 5;
    let activityScore = 0.25;

    if (fish.activity === "NIGHT") {
        if (timeMode === "NIGHT") { s_activity = 20; activityScore = 1.0; }
        else if (timeMode === "DUSK" || timeMode === "DAWN") { s_activity = 10; activityScore = 0.5; }
        else { s_activity = 1.25; activityScore = 0.1; }
    } else if (fish.activity === "DAWN_DUSK" || fish.activity === "CREPUSCULAR") {
        if (timeMode === "DAWN" || timeMode === "DUSK") { s_activity = 20; activityScore = 1.0; }
        else if (timeMode === "NIGHT") { s_activity = 7.5; activityScore = 0.4; }
        else { s_activity = 3.75; activityScore = 0.25; }
    } else if (fish.activity === "DAY") {
        if (timeMode === "DAY") { s_activity = 20; activityScore = 1.0; }
        else if (timeMode === "DAWN" || timeMode === "DUSK") { s_activity = 11.25; activityScore = 0.6; }
        else { s_activity = 2.5; activityScore = 0.15; }
    } else {
        if (timeMode === "DAWN" || timeMode === "DUSK") { s_activity = 17.5; activityScore = 0.9; }
        else { s_activity = 11.25; activityScore = 0.6; }
    }
    // [DÜZELTME] Aktivite tavanı 20 → 16 (0.8 ölçek). Kodun kendi yorumu da tavanın 16
    // olması gerektiğini söylüyordu ("Saat uygunsa her balık alırım" yanılsamasını kır).
    // Prime-time'da (sabah/akşam) çok sayıda türün üst üste yığılıp 70-82'ye çıkmasının
    // başlıca sebebi bu 20'lik tavandı — beslenme saati bir FIRSAT penceresidir, garanti değil.
    s_activity = s_activity * 0.8;
    scoreDetails.activity = { score: s_activity, max: 16, stars: Math.round(activityScore * 5), timeMode, tur: fish.activity || 'ALL' };   // tur: yalnız görüntü

    // 5. TETİKLEYİCİLER (Max 12) — asymptoticTriggerSum ile [-12, +12] bandına sıkıştırılır
    let s_trigger = 0;

    if (solunar.isMajor) { s_trigger += 4; activeTriggers.push(i18n(lang).triggers.majorSolunar); }
    else if (solunar.isMinor) { s_trigger += 2; activeTriggers.push(i18n(lang).triggers.minorSolunar); }

    if (pressureTrend && pressureTrend.change !== undefined) {
        const pChange = pressureTrend.change;
        const pSens = fish.pressureSensitivity || 0.5;

        // Basınç TRENDİ - V2.2 Süper Sentez (Claude tanh Modeli)
        /**
         * [BİLİMSEL NOT - V2.3]: Kimi Ai rebalansı.
         * tanh(Δp/4) modeli: 4hPa altındaki gürültüleri bastırır, basıncın etkisi düşürülmüştür.
         * Basıncın beslenme üzerindeki etkisi abartılmamalıdır (Cap: 1.2).
         */
        const pEffect = Math.tanh(pChange / 4) * 1.2 * pSens;
        s_trigger -= pEffect; // Negatif pChange (düşüş) pozitif s_trigger üretir.

        if (pEffect < -1.5) activeTriggers.push(i18n(lang).triggers.feedingFrenzy);
        else if (pEffect < -0.5) activeTriggers.push(i18n(lang).triggers.pressureDrop);

        const pressureStars = pChange < -1.5 ? 5
            : pChange < -0.5 ? 4
                : Math.abs(pChange) <= 0.5 ? 3
                    : pChange <= 1.5 ? 2 : 1;

        scoreDetails.pressure = {
            score: Math.abs(parseFloat(pEffect.toFixed(2))), // Gerçek etki puanı (0-1.2 arası)
            max: 1.2,
            stars: pressureStars,
            trend: pressureTrend.trend,
            change: pChange,
            value: pressure
        };
    }

    // [GÜNCELLEME v4.0] Gelgit Akıntısı (Tidal Velocity)
    // Akıntı hızı, yüksekliğin (altitude) en hızlı değiştiği "orta gelgit" anında zirve yapar.
    if (tideFlow > 0) {
        const tidePref = bio.tidePref;
        // [DÜZELTME] tideFlow zaten genlik × irtifa faktörünü içeriyor (bkz. forecast/scan
        // hesabı). Eski kod bunu ayrıca |cos(moonAltitude)| × 1.5 ile çarparak irtifayı
        // ÇİFT uyguluyor ve fiziksel olarak anlamsız bir sin×cos çarpımı üretiyordu.
        // Artık tek faktör olarak, güvenli bir tavanla kullanılır.
        const flux = Math.min(2.5, tideFlow);
        const tScore = flux * tidePref * 4;
        s_trigger += tScore;
        if (tScore > 2.5) activeTriggers.push(i18n(lang).triggers.goodTideFlow);
        else if (flux < 0.2) activeTriggers.push(i18n(lang).triggers.slackWater);

        scoreDetails.tide = { value: parseFloat(flux.toFixed(2)), pref: tidePref, score: tScore };
    }

    // [YENİ v4.0] Upwelling (Besin Yükselmesi) Analizi
    // [YENİ v4.0] Upwelling (Besin Yükselmesi) Analizi
    const upwelling = calculateUpwelling(windSpeed, windDir, region);
    if (upwelling > 0.3) {
        const isPelagicHunter = ['PELAJIK', 'PELAJIK_AVCI', 'AVCI', 'SÜRÜ', 'KIYI_AVCI'].includes(fish.category);
        const upScore = upwelling * (isPelagicHunter ? 6 : 3); // Pelajik avcılar upwelling'e daha duyarlıdır
        s_trigger += upScore;
        activeTriggers.push(i18n(lang).triggers.upwelling);
        scoreDetails.upwelling = { value: parseFloat(upwelling.toFixed(2)), score: upScore };
    }

    // [YENİ v4.0 / DÜZELTME] Oksijen Tahmini ve Metabolik Filtre
    // Eski kod puanı DOYGUNLUK (%) üzerinden veriyordu. Ancak saturation, formül gereği
    // (mgL / baseSolubility) ≈ %100 civarında çıktığı için hipoksi cezası neredeyse hiç
    // tetiklenmiyor, +2 "zengin oksijen" bonusu ise her gündüz hesabında dağıtılıyordu.
    // Balık için asıl fizyolojik stres etkeni MUTLAK çözünmüş oksijendir (mg/L) ve bu
    // değer sıcaklıkla gerçekçi biçimde düşer (sıcak su daha az O2 tutar — Henry Yasası).
    const oxygenResult = calculateOxygen(tempWater, salinity, chlorophyll, timeMode);
    const estDO = oxygenResult.saturation; // termoklin kapısı için doygunluk korunur
    const doMgL = oxygenResult.mgL;         // biyolojik puanlama mutlak mg/L üzerinden
    if (doMgL < 5.0) {
        // Az oksijenli / hipoksiye yakın su → metabolizma ve beslenme baskılanır.
        // [YENİ] Ceza artık türün METABOLİK O2 DUYARLILIĞIYLA (oxygenSensitivity, 0..1)
        // ölçekleniyor. Eski kod "dip türü ise ×1.5" varsayıyordu; oysa asıl belirleyici
        // metabolik taleptir: yüksek aktiviteli pelajik avcılar (ton, uskumru, lüfer)
        // hipoksiden EN çok etkilenir, hipoksi-toleranslı dip/lagün türleri (yılan, kefal)
        // en az. oxyMult = sensitivity/0.5 → 0.35→0.7, 0.5→1.0, 0.85→1.7.
        const oxyMult = bio.oxygenSensitivity / 0.5;
        const oxygenPenalty = (5.0 - doMgL) * 1.6 * oxyMult; // <4 mg/L'de belirgin
        s_trigger -= oxygenPenalty;
        activeTriggers.push(i18n(lang).triggers.lowOxygen);
        scoreDetails.oxygen = { value: Math.round(estDO), mgL: doMgL, penalty: parseFloat(oxygenPenalty.toFixed(1)), status: 'LOW', sensitivity: bio.oxygenSensitivity };
    } else if (doMgL > 8.5) {
        // Soğuk, iyi karışmış, oksijence zengin su → aktif beslenme için ideal.
        s_trigger += 2.0;
        activeTriggers.push(i18n(lang).triggers.optimalOxygen);
        scoreDetails.oxygen = { value: Math.round(estDO), mgL: doMgL, bonus: 2.0, status: 'OPTIMAL' };
    } else {
        scoreDetails.oxygen = { value: Math.round(estDO), mgL: doMgL, status: 'OK' };
    }

    // Akıntı — gerçek okyanus akıntısı verisi varsa kullan, yoksa tahmin
    {
        const effectiveCurrent = (oceanCurrent !== null && oceanCurrent !== undefined && !isNaN(oceanCurrent))
            ? oceanCurrent   // m/s — gerçek veri
            : safeNum(currentSpeed);  // tahmin (estimateCurrent)

        // currentPref eksik türlerde NaN yayılımını önle (nötr tercih = 0.5).
        const cp = (typeof fish.currentPref === 'number' && !isNaN(fish.currentPref)) ? fish.currentPref : 0.5;
        const idealCurrent = cp * 1.5;
        const currentDiff = Math.abs(effectiveCurrent - idealCurrent);
        const currentScore = Math.max(0, 1 - currentDiff / 1.5); // 0..1, 1 = ideal akıntı

        // [DÜZELTME] Akıntı uygunluğu artık TÜM türlerin skorunu etkiler.
        // Eski kodda currentScore hesaplanıp yalnızca scoreDetails'e yazılıyor, skora
        // hiç eklenmiyordu; s_trigger'a katkı SADECE PELAJIK türlere veriliyordu. Bu
        // nedenle currentPref, pelajik olmayan tüm türlerde ölü bir değişkendi.
        // Merkezlenmiş katkı: ideal akıntıda +1.5, idealden tamamen sapınca -1.5.
        s_trigger += (currentScore - 0.5) * 3;

        // Pelajik avcılar için güçlü akıntı ek bonusu (yem yığılması / aktif avlanma).
        // [DÜZELTME] 136 türlük 'PELAJIK_AVCI' kategorisi de dahil edildi.
        if ((fish.category === "PELAJIK" || fish.category === "PELAJIK_AVCI") && effectiveCurrent > 0.3) {
            const currentBonus = Math.min(3, effectiveCurrent * cp * 3);
            s_trigger += currentBonus;
            if (currentBonus > 1.5) activeTriggers.push(i18n(lang).triggers.strongCurrent);
        }
        scoreDetails.current = {
            score: parseFloat((currentScore * 5).toFixed(1)),
            max: 5,
            stars: Math.round(currentScore * 5),
            value: parseFloat(effectiveCurrent.toFixed(3)),
            isReal: oceanCurrent !== null && oceanCurrent !== undefined && !isNaN(oceanCurrent),
            pref: cp
        };
    }

    // [YENİ] Bulutluluk Etkisi — Işık seviyesi balık davranışını etkiler
    if (cloudCover !== undefined && cloudCover !== null) {
        if (cloudCover > 70) {
            // Kapalı hava: TURBID seven türler gölgede rahat avlanır
            if (fish.clarityPref === 'TURBID') { s_trigger += 2; activeTriggers.push(i18n(lang).triggers.cloudyGood); }
            else if (fish.clarityPref === 'CLEAR') { s_trigger -= 1; }
        } else if (cloudCover < 20 && timeMode === 'DAY') {
            // Tam açık güneş + gündüz: berrak su türleri avantajlı
            if (fish.clarityPref === 'CLEAR') { s_trigger += 1; }
            else if (fish.clarityPref === 'TURBID') { s_trigger -= 1; }
        }
        const cloudStars = fish.clarityPref === 'TURBID'
            ? (cloudCover > 70 ? 5 : cloudCover > 40 ? 3 : 2)
            : fish.clarityPref === 'CLEAR'
                ? (cloudCover < 30 ? 5 : cloudCover < 60 ? 3 : 2)
                : 3;
        scoreDetails.cloud = { value: Math.round(cloudCover), stars: cloudStars };
    }

    // [GÜNCELLEME v4.0] AY IŞIĞI ŞİDDETİ — Derinliğe bağlı sönümleme
    if (moonlightIntensity !== undefined && moonlightIntensity !== null && timeMode === 'NIGHT') {
        const pref = bio.moonPref; // resolveBio: açık değer > kategori önceli (görsel gece avcıları 'bright')
        // [DÜZELTME] Işık, deniz TABANINA (depthAvg) değil balığın TUTTUĞU derinliğe
        // göre sönümlenmelidir. Eski kod depthAvg kullandığından 20-30 m'den derin her
        // yerde ay ışığını daima ~0 yapıyor, yüzeye yakın duran türlerde (moonPref etkili
        // olması gereken türlerde) ay etkisini tamamen yok ediyordu.
        const holdDepth = Math.min(
            (fish.depth && typeof fish.depth.opt === 'number') ? fish.depth.opt : 5,
            (depthAvg !== undefined && depthAvg !== null && depthAvg > 0) ? depthAvg : Infinity
        );
        // Beer-Lambert sönümlemesi uygula
        const intensity = applyLightAttenuation(moonlightIntensity, holdDepth, chlorophyll);

        if (intensity < 0.05) {
            // Işık bu derinliğe ulaşmıyor
            scoreDetails.moonlight = { intensity: 0, status: 'DARK_BY_DEPTH' };
        } else {
            // [KALİBRASYON] Ay ışığı katsayısı 8 → 5. Saha çalışmaları (ör. Lökken et al.
            // 2019) ay ışığının balık aktivitesine etkisini ölçülü (~%10-30) buluyor; ×8
            // ile bu tetikleyici (s_trigger ∈ [-12,+12]) içinde tek başına 8 puana çıkıp
            // aşırı ağırlık kazanıyordu. ×5 hâlâ anlamlı ama diğer tetikleyicilerle dengeli.
            // (Aşağıdaki `stars: ...intensity * 5` ayrı bir 0-5 yıldız ölçeğidir, değişmedi.)
            if (pref === 'bright') {
                const bonus = Math.round(intensity * 5 * 10) / 10;
                if (bonus > 0) { s_trigger += bonus; activeTriggers.push(i18n(lang).triggers.moonlight((intensity * 100).toFixed(0))); }
                scoreDetails.moonlight = { intensity, pref, bonus, stars: Math.round(intensity * 5) };
            } else if (pref === 'dark') {
                const penalty = Math.round(intensity * 5 * 10) / 10;
                if (penalty > 1) { s_trigger -= penalty; }
                const stars = intensity < 0.2 ? 5 : intensity < 0.5 ? 3 : 1;
                scoreDetails.moonlight = { intensity, pref, penalty, stars };
            } else {
                if (intensity > 0.3) { s_trigger += 1; }
                scoreDetails.moonlight = { intensity, pref, stars: 3 };
            }
        }
    }

    // [YENİ] UV İndeks — Sığ su + yüksek UV = balık derine kaçar
    if (uvIndex !== undefined && uvIndex !== null && uvIndex > 0) {
        if (uvIndex >= 8 && timeMode === 'DAY') {
            // Çok yüksek UV: kıyı/sığ türler için ceza
            if (fish.category === 'KIYI' || fish.category === 'KIYI_AVCI' || fish.category === 'LAGUN' || fish.category === 'KUM_TABAN') {
                s_trigger -= 1.5;
            }
            // CLEAR seven türler bile yüksek UV'de derine iner
            if (fish.clarityPref === 'CLEAR' && depthAvg && depthAvg < 10) {
                s_trigger -= 1;
            }
        } else if (uvIndex <= 3 && timeMode === 'DAY') {
            // Düşük UV gündüz: sığ su türleri rahat avlanır
            if (fish.category === 'KIYI' || fish.category === 'KIYI_AVCI' || fish.category === 'KUM_TABAN') {
                s_trigger += 1;
            }
        }
        scoreDetails.uv = {
            value: uvIndex,
            stars: uvIndex <= 3 ? 5 : uvIndex <= 5 ? 4 : uvIndex <= 7 ? 3 : uvIndex <= 9 ? 2 : 1
        };
    }

    // [YENİ] Dalga Periyodu — Uzun periyot (swell) sakin, kısa periyot (rüzgar dalgası) huzursuz
    if (wavePeriod > 0) {
        // s_trigger bonusu
        if (wavePeriod >= 8) {
            s_trigger += 2;
            activeTriggers.push(i18n(lang).triggers.goodSwell);
        } else if (wavePeriod <= 4 && wave > 0.5) {
            s_trigger -= 1;
        }
        scoreDetails.wavePeriod = {
            value: parseFloat(wavePeriod.toFixed(1)),
            stars: wavePeriod >= 8 ? 5 : wavePeriod >= 6 ? 4 : wavePeriod >= 4 ? 3 : 2,
            swell: swellHeight || 0
        };
    }

    // Sıcaklık Şoku — 24 saat içinde ≥1.5°C SST değişimi
    // BİYOLOJİK DÜZELTİ: Ani soğuma tüm balıklar için bonus değil!
    // Pelagik göçmenler (Lüfer, Palamut, vb.) soğuma sinyalini göç/beslenme tetikleyicisi
    // olarak kullanır. Kıyı türleri (Çipura, Levrek, Karagöz) ise ani soğumada
    // "cold shock" yaşar → lethargic hale gelir → ceza almalı.
    if (tempShock && tempShock.shock) {
        // [DÜZELTME] 'PELAJIK_AVCI' (136 tür) pelajik göçmen sınıfına dahil edildi;
        // sstTrendPref artık resolveBio üzerinden (büyük harf normalize) okunuyor.
        const isMigratoryPelagic = fish.category === 'PELAJIK' || fish.category === 'PELAJIK_AVCI' || bio.sstTrendPref === 'COOLING';
        const isCoastalSensitive = fish.category === 'KIYI' || fish.category === 'LAGUN' || fish.category === 'KUM_TABAN';
        const isBenthic = ['DIP_DERIN', 'DIP_KIYI', 'KAYALIK', 'DİP', 'DIP', 'DERİN', 'KUM_TABAN', 'KAFADANBACAKLI', 'KALAMAR'].includes(fish.category);

        if (tempShock.direction === 'COOLING') {
            if (isMigratoryPelagic) {
                // Pelagik göçmenler için güçlü pozitif tetikleyici (göç sinyali)
                s_trigger += 3;
                activeTriggers.push(i18n(lang).triggers.migrationShock(tempShock.change));
            } else if (isCoastalSensitive) {
                // Hassas kıyı türleri için ağır ceza: ani soğuma -> lethargic (uyuşukluk)
                s_trigger -= 2.0;
                activeTriggers.push(i18n(lang).triggers.coolingShock(tempShock.change));
            } else if (isBenthic) {
                // Dip türleri ve kafadanbacaklılar: metabolizma yavaşlar ama dramatik bir çöküş değildir
                s_trigger -= 0.5;
            } else {
                // Diğer tüm genel türler için standart soğuma şoku stresi
                s_trigger -= 1.0;
            }
        } else if (tempShock.direction === 'WARMING') {
            // [DÜZELTME] Karşılaştırma küçük harf ('warming'/'cooling') idi ama species.js
            // TÜM türlerde bu alanı büyük harfle ("WARMING"/"COOLING") dolduruyor — tıpkı
            // tempShock.direction/trendDirection gibi kod genelindeki tüm sıcaklık-yönü
            // alanlarında olduğu gibi. Bu tutarsızlık yüzünden aşağıdaki iki dal hiçbir
            // türde tetiklenmiyor, her tür sessizce "Nötr" dalına düşüyordu.
            if (bio.sstTrendPref === 'WARMING') {
                s_trigger += 2; // Isınmayı seven türler için bonus
                activeTriggers.push(i18n(lang).triggers.warmingShock(tempShock.change));
            } else if (bio.sstTrendPref === 'COOLING') {
                s_trigger -= 1.0; // Soğuk seven balık için ani ısınma stresi
            } else {
                s_trigger += 0.0; // Nötr
            }
        }
        scoreDetails.tempShock = {
            change: tempShock.change,
            direction: tempShock.direction,
            isMigratoryPelagic,
            isCoastalSensitive,
            isBenthic
        };
    }

    // SST 7 Günlük Trend — yavaş ama süregelen değişim
    // [DÜZELTME] Tercih artık resolveBio üzerinden geliyor ve HER zaman tanımlı
    // (generalist türlerde 'ANY'). Böylece blok tüm türlerde çalışır; yön tercihi
    // olmayan türler yalnızca stabil suda hafif bir genel bonus alır (eski "tanımsız
    // tür" davranışıyla birebir aynı), belirli bir tercihi olanlar eşleşmede bonus /
    // uyumsuzlukta -0.5 alır. Büyük/küçük harf normalize (resolveBio) edildiğinden
    // eski 'warming' vs "WARMING" ölü-dal hatası da giderilmiştir.
    if (tempShock && tempShock.trendDirection) {
        const td = tempShock.trendDirection;
        const pref = bio.sstTrendPref;
        if (pref === 'WARMING' && (td === 'WARMING' || td === 'WARMING_FAST')) {
            s_trigger += td === 'WARMING_FAST' ? 2.5 : 1.5;
            activeTriggers.push(i18n(lang).triggers.warmingTrend);
        } else if (pref === 'COOLING' && (td === 'COOLING' || td === 'COOLING_FAST')) {
            s_trigger += td === 'COOLING_FAST' ? 2.5 : 1.5;
            activeTriggers.push(i18n(lang).triggers.coolingTrend);
        } else if (pref === 'STABLE' && td === 'STABLE') {
            s_trigger += 1.5;
            activeTriggers.push(i18n(lang).triggers.stableSst);
        } else if (pref === 'ANY') {
            // Yön tercihi olmayan (generalist) türler: yalnızca stabil suda hafif bonus
            if (td === 'STABLE') s_trigger += 1;
        } else {
            s_trigger -= 0.5; // Belirli tercih var ama gerçek trend uymuyor
        }
        scoreDetails.sstTrend = { trend: tempShock.trend, direction: td, pref };
    }

    // [REFAKTÖR 2026-08-03] Bu iki kural `key === "levrek"` / `key === "lufer"` diye
    // motora gömülüydü. Artık species.js'teki opsiyonel surfBonus/windBonus alanlarından
    // okunuyor — eşikler türün kendi kaydında, yeni tür eklemek için motoru düzenlemek
    // gerekmiyor. Alan yoksa blok hiç çalışmaz (davranış öncekiyle birebir aynı).
    if (fish.surfBonus && wave > fish.surfBonus.waveMin && clarity < fish.surfBonus.clarityMax) {
        s_trigger += fish.surfBonus.bonus;
        activeTriggers.push(i18n(lang).triggers.foamyWater);
    }
    if (fish.windBonus && windSpeed > fish.windBonus.min && windSpeed < fish.windBonus.max) {
        s_trigger += fish.windBonus.bonus;
        activeTriggers.push(i18n(lang).triggers.windyGood);
    }

    // Dalga kıyıya TAM DİK (baş-başa) vuruyorsa ek bonus. Doğrudan dalga çarpması dip
    // kumunu/küçük canlıları karıştırır, yerel köpük/bulanıklık yaratır — pusu avcıları
    // için ideal av koşuludur. Yukarıdaki surfBonus ile AYNI biyolojik mekanizmanın dalga
    // geliş açısına göre incelenmiş, ayrı ve toplanabilir (additive) versiyonudur — ikisi
    // birlikte tetiklenebilir (baş-başa + bulanık su = en ideal koşul).
    // shoreBearing çözümlenemiyorsa (açık deniz, kıyıdan >8km, veri yoksa) bu blok
    // HİÇ ÇALIŞMAZ — mevcut kullanıcılar/skorlar hiçbir şekilde etkilenmez.
    // [REFAKTÖR 2026-08-03] `key === "levrek"` yerine species.js'teki headOnWaveBonus alanı.
    if (fish.headOnWaveBonus && wave > fish.headOnWaveBonus.waveMin && waveDirection > 0 &&
        shoreBearing && typeof shoreBearing.onshoreBearing === 'number') {
        const offshoreBearing = (shoreBearing.onshoreBearing + 180) % 360;
        const headOnAlign = Math.max(0, Math.cos(angularDiff(waveDirection, offshoreBearing) * Math.PI / 180));
        if (headOnAlign >= fish.headOnWaveBonus.alignMin) { // ~±30° içinde — neredeyse tam dik
            const headOnBonus = parseFloat((fish.headOnWaveBonus.maxBonus * headOnAlign).toFixed(1));
            s_trigger += headOnBonus;
            activeTriggers.push(i18n(lang).triggers.headOnWave);
            scoreDetails.waveHeadOn = { align: parseFloat(headOnAlign.toFixed(2)), bonus: headOnBonus };
        }
    }

    // TERMOKLİN ETKİSİ — Sadece Nisan-Ekim, sadece thermoclineDepth varsa
    if (thermoclineDepth !== null && thermoclineDepth !== undefined) {
        const fishDepth = fish.depth?.opt || 10;
        const diff = fishDepth - thermoclineDepth; // + = altında, - = üstünde
        const dist = Math.abs(diff);
        const atBoundary = dist <= 10; // Genişletilmiş 10m termoklin bandı

        /**
         * [BİLİMSEL NOT - V2.2]: Claude/Gemini sentezi. 
         * Termoklin bonusu mesafeye bağlı dinamikleşti ve Oksijen doygunluğuna (%50) bağlandı.
         * Oksijen yetersizse (Hipoksi) termoklin zenginliği balığı çekmez.
         */
        if (atBoundary && estDO > 50) {
            // Mesafeye göre dinamik bonus (0-4 puan)
            const thermBonus = Math.max(1.0, (10 - dist) * 0.4);
            s_trigger += thermBonus;
            activeTriggers.push(i18n(lang).triggers.thermocline(Math.round(thermoclineDepth)));
            scoreDetails.thermocline = { depth: thermoclineDepth, fishDepth, position: 'AT', stars: 5, bonus: parseFloat(thermBonus.toFixed(1)) };
        } else if (diff > 10) {
            // Balık termoklinin altında — dip türler için normal, yüzey türler için ceza
            if (['DIP_KIYI', 'DIP_DERIN', 'KAYALIK', 'DİP', 'DIP', 'DERİN'].includes(fish.category)) {
                s_trigger += 1.5; // Dip türü termoklin altında — doğal habitat (ASCII 'DIP' de dahil; species.js İ/I)
                scoreDetails.thermocline = { depth: thermoclineDepth, fishDepth, position: 'BELOW', stars: 4 };
            } else if (['PELAJIK', 'PELAJIK_AVCI', 'KIYI_AVCI', 'KIYI', 'KUM_TABAN', 'SÜRÜ'].includes(fish.category)) {
                s_trigger -= Math.min(3, diff / 10); // Yüzey türü çok derinlerde
                scoreDetails.thermocline = { depth: thermoclineDepth, fishDepth, position: 'BELOW', stars: 2 };
            }
        } else {
            // Balık termoklinin üstünde — yüzey türler normal, dip türler için hafif ceza
            if (['DIP_DERIN', 'DERİN'].includes(fish.category)) {
                s_trigger -= 1.5;
                scoreDetails.thermocline = { depth: thermoclineDepth, fishDepth, position: 'ABOVE', stars: 2 };
            } else {
                scoreDetails.thermocline = { depth: thermoclineDepth, fishDepth, position: 'ABOVE', stars: 3 };
            }
        }
    }


    // [YENİ] KLOROFİL-A — Plankton yoğunluğu → besin zinciri etkisi
    // [DÜZELTME] Eskiden yalnızca planktonPref AÇIKÇA tanımlı türlerde (%4) çalışıyordu;
    // artık resolveBio ile TÜM türlerde aktif. Klorofil, besin zincirinin tabanıdır ve
    // (doğrudan planktivorlar, dolaylı olarak avcılar üzerinden) tüm türleri etkiler.
    if (chlorophyll !== null && chlorophyll !== undefined && bio.planktonPref) {
        const chl = parseFloat(chlorophyll);
        if (!isNaN(chl)) {
            if (bio.planktonPref === 'HIGH') {
                // Yüksek klorofil sevenler: Lüfer, Palamut, İstavrit, Hamsi vb.
                if (chl >= 1.5) { s_trigger += 3; activeTriggers.push(i18n(lang).triggers.richPlankton(chl.toFixed(2))); }
                else if (chl >= 0.5) { s_trigger += 1.5; activeTriggers.push(i18n(lang).triggers.activePlankton); }
                else if (chl < 0.1) { s_trigger -= 1.5; } // Çok düşük — yem azalmış
            } else if (bio.planktonPref === 'MEDIUM') {
                // Orta tercih: Levrek, Çipura, Kefal vb.
                if (chl >= 0.5 && chl <= 3.0) { s_trigger += 1.5; activeTriggers.push(i18n(lang).triggers.suitablePlankton); }
                else if (chl > 5.0) { s_trigger -= 1; } // Bloom = oksijen sorunu
            } else if (bio.planktonPref === 'LOW') {
                // Düşük klorofil sevenler: Kalamar, derin dip türleri
                if (chl < 0.3) { s_trigger += 1.5; activeTriggers.push(i18n(lang).triggers.clearWater); }
                else if (chl > 2.0) { s_trigger -= 1; }
            }
            scoreDetails.chlorophyll = {
                value: chl,
                pref: bio.planktonPref,
                stars: bio.planktonPref === 'HIGH'
                    ? (chl >= 1.5 ? 5 : chl >= 0.5 ? 4 : chl >= 0.1 ? 2 : 1)
                    : bio.planktonPref === 'MEDIUM'
                        ? (chl >= 0.5 && chl <= 3.0 ? 5 : chl < 0.5 ? 3 : 2)
                        : (chl < 0.3 ? 5 : chl < 1.0 ? 3 : 2)
            };
        }
    }

    // TUZLULUK UYUMU — bölge tuzluluğu ile tür tercihini karşılaştır
    // Etki: -2 (zıt) / 0 (nötr) / +1.5 (uyumlu) — s_trigger üzerinden
    if (salinity !== undefined && fish.salinityPref) {
        const salCat = salinity <= 20 ? 'LOW' : salinity <= 28 ? 'MEDIUM' : 'HIGH';
        const pref = fish.salinityPref;
        if (pref === 'ANY') {
            // Adaptif türler — etkilenmez
        } else if (pref === salCat) {
            s_trigger += 1.5;
            scoreDetails.salinity = { match: 'OPTIMAL', value: salinity, pref };
        } else if (
            (pref === 'HIGH' && salCat === 'MEDIUM') ||
            (pref === 'MEDIUM' && salCat === 'HIGH') ||
            (pref === 'LOW' && salCat === 'MEDIUM') ||
            (pref === 'MEDIUM' && salCat === 'LOW')
        ) {
            scoreDetails.salinity = { match: 'TOLERABLE', value: salinity, pref };
        } else {
            // Zıt kategori (LOW↔HIGH) — ceza + uyarı
            s_trigger -= 2;
            scoreDetails.salinity = { match: 'MISMATCH', value: salinity, pref };
        }
    }

    // === YENİ BLOKLAR (1D) ===

    // Rüzgar Gustu — Dip balıkları yüzeydeki ani rüzgar hamlesinden etkilenmez
    if (windGust > 0) {
        if (windGust > windSpeed * 1.5 && windGust > 25 && !isDeepBottom) {
            s_trigger -= 1.5;
            activeTriggers.push(i18n(lang).triggers.windGust);
        }
        scoreDetails.windGust = { value: windGust, diff: windGust - windSpeed };
    }

    // Yağış Olasılığı — Dip türleri yağıştan minimal etkilenir
    if (precipProb > 0) {
        const precipMod = isDeepBottom ? 0.3 : 1.0;
        if (precipProb >= 70) { s_trigger -= 1 * precipMod; }
        else if (precipProb >= 40) { s_trigger -= 0.5 * precipMod; }
        scoreDetails.precipProb = { value: precipProb };
    }

    // Dalga Yönü — Bölgeye göre korunaklılık
    if (waveDirection > 0) {
        const _protectedLabel = i18n(lang).triggers.protectedDir.replace('🌊 ', '');
        const protectedDirs = {
            'EGE': { favorable: [45, 135], label: _protectedLabel },
            'AKDENİZ': { favorable: [315, 45], label: _protectedLabel },
            'KARADENİZ': { favorable: [135, 225], label: _protectedLabel },
            'MARMARA': { favorable: [0, 90], label: _protectedLabel }
        };
        let pref = protectedDirs[region];

        // Türkiye dışı bölgeler için: koordinat bazlı kıyı yönü tahmini
        if (!pref && params.lat && params.lon) {
            const latF = parseFloat(params.lat);
            // Basit kural: kuzey yarım küre → doğudan gelen dalga genelde korunaklı
            // güney yarım küre → batıdan gelen dalga
            const favorable = latF >= 0 ? [45, 135] : [225, 315];
            pref = { favorable, label: i18n(lang).triggers.protectedDir.replace('🌊 ', '') };
        }

        if (pref) {
            const [lo, hi] = pref.favorable;
            const isFavorable = lo < hi
                ? (waveDirection >= lo && waveDirection <= hi)
                : (waveDirection >= lo || waveDirection <= hi);
            if (isFavorable) { s_trigger += 1.5; activeTriggers.push('🌊 ' + pref.label); }
            else if (wave > 0.8 && !isDeepBottom) { s_trigger -= 1; }
        }
        scoreDetails.waveDirection = { value: waveDirection, deg: Math.round(waveDirection) };
    }

    // Swell vs Rüzgar Dalgası Ayrımı
    if (windWaveHeight > 0 && swellPeriod > 0) {
        const swellDominated = swellPeriod >= 10 && windWaveHeight < wave * 0.4;
        if (swellDominated) {
            s_trigger += 2;
            activeTriggers.push(i18n(lang).triggers.swellDominant);
        }
        scoreDetails.swellAnalysis = { windWave: windWaveHeight, swellPeriod, swellDominated };
    }

    // Görüş Mesafesi - V2.2 Süper Sentez (Kimi Ai / NTU Analizi)
    /**
     * [BİLİMSEL NOT - V2.2]: Kimi Ai uyarısı.
     * Görsel avcılar için bulanıklık (NTU) reaksiyon mesafesini %2/NTU oranında düşürür.
     * Artık fish.huntingMode === 'visual' özelliği veritabanından dinamik olarak okunur.
     */
    if (visibility < 20000) {
        const isVisualPredator = fish.huntingMode === 'visual';

        // [2026-10-09] SİS ≠ SU BULANIKLIĞI (motor denetimi, uzman 04/11, ACIK-ISLER 4.25).
        // Eskiden atmosferik görüş, sudaki bulanıklık (NTU) gibi cezalanıyordu: sıradan
        // pus (1-5 km) görsel avcıda ham −6 → tetikleyici katmanının %86'sı (levrek
        // 6000 m 55,1 → 4000 m 46,1). Hava görüşü sudaki görme mesafesini ölçmez; pus
        // yalnız IŞIĞI biraz azaltır (bulut gibi). Artık: pus cezası YOK; yoğun siste
        // (< 1 km) yalnız GÜNDÜZ küçük ışık etkisi (bulut katmanıyla aynı ölçek).
        // "Yoğun sis" etiketi bilgi/güvenlik için kalıyor.
        if (visibility < 1000) {
            if (timeMode === 'DAY' && !isDeepBottom) s_trigger -= isVisualPredator ? 1.5 : 0.5;
            activeTriggers.push(i18n(lang).triggers.denseFog);
        }
        scoreDetails.visibility = { value: visibility, km: parseFloat((visibility / 1000).toFixed(1)), isVisualPredator };
    }


    s_trigger = asymptoticTriggerSum(s_trigger);

    // [NOT 2026-08-03] Bu katman İŞARETLİ: asymptoticTriggerSum sonucu -12 ile +12 arasında.
    // `max: 12` doğrudur (fonksiyonun asimptotu), ama diğer katmanlar gibi 0..max değildir —
    // ölçümde gözlenen aralık -12.00 … +8.40 (43.735 rastgele senaryo). Pozitif tarafın 12'ye
    // yaklaşması zordur (bölen 18), negatif taraf hızla doyar (bölen 3); bu asimetri kasıtlı.
    // Bir ilerleme çubuğu olarak çizilecekse min alanı da dikkate alınmalı.
    scoreDetails.trigger = {
        score: parseFloat(s_trigger.toFixed(1)),
        min: -12,
        max: 12,
        triggers: activeTriggers
    };

    // === KATMAN 1: TEMEL TOPLAM (BASE POTENTIAL) ===
    let rawScore = s_season + s_temp + s_env + s_activity + s_trigger;

    // Bölgesel bolluk cezası — tablo ve gerekçesi için yukarıdaki ABUNDANCE tanımına bak.
    const abundanceMult = (ABUNDANCE[region] && ABUNDANCE[region][key]) || 1.0;

    rawScore *= abundanceMult;
    scoreDetails.abundance = { multiplier: abundanceMult, region };

    // === KATMAN 2: BİYOLOJİK POTANSİYEL ÇARPANLARI ===
    // Bu çarpanlar balığın o bölgedeki temel var olma potansiyelini belirler.

    // 1. Ay Fazı Çarpanı - (İptal edildi: Double-Dipping'i önlemek için etki sadece moonlightIntensity'ye bırakıldı)


    // 3. Dalga Periyodu (Swell) Çarpanı
    if (wavePeriod > 0) {
        const wavePeriodMult = periyotCarpani(wavePeriod, wave, isDeepBottom);
        rawScore *= wavePeriodMult;
        scoreDetails.wavePeriodMult = parseFloat(wavePeriodMult.toFixed(3));
    }

    // === KATMAN 3: ÇEVRESEL ENGELLEYİCİLER (INHIBITORS) ===
    // Bu çarpanlar dış koşulların avcılığı ne kadar zorlaştırdığını belirler.

    // CEZALAR
    let penalties = [];

    // [DÜZELTİLDİ: V2.2 Sentez] — Eski agresif metabolicThreshold kapısı kaldırıldı.
    // Artık sadece kritik 'min' değerinin altında s_temp üzerinden gate uygulanıyor.
    // [D2] Etiket effTemp'e bakar (skorla tutarlı): derin türde yüzey soğuk ama balığın
    // tuttuğu derinlik uygunsa yanlış "kritik sıcaklık" uyarısı basılmaz.
    if (effTemp < (fish.tempRange.min || 10)) {
        penalties.push(i18n(lang).penalties.criticalTemp);
    }

    // Tuzluluk uyumsuzluk cezası penalties listesine de ekle (görsel uyarı)
    if (scoreDetails.salinity && scoreDetails.salinity.match === 'MISMATCH') {
        penalties.push(i18n(lang).reasons.salinityMismatch);
    }

    // === FAZ 1: DERİNLİK SOFT GATE ===
    // Pelajik ve aktif avcı türler su kolonunda dikey göç yapar —
    // minimum derinlik cezasından muaf, ancak çok derin suda hâlâ ceza alır.
    const PELAGIC_CATEGORIES = ['PELAJIK', 'PELAJIK_AVCI', 'KIYI_AVCI', 'AVCI', 'SÜRÜ'];
    const isPelagicType = PELAGIC_CATEGORIES.includes(fish.category);

    let depthScore = 1.0;
    if (depthAvg !== undefined && depthAvg !== null && fish.depth) {
        const d = depthAvg;
        const fMin = fish.depth.min;
        const fOpt = fish.depth.opt;
        const fMax = fish.depth.max;

        // effectiveMin: kıyı türleri (fMin=0) için 0m; diğerleri için minimum 0.5m eşik.
        const effectiveMin = fMin === 0 ? 0 : Math.max(fMin, 0.5);

        // ═══════════════════════════════════════════════════════════════════
        // KIYI BELİRSİZLİK BANDI — kıyı türleri için sert kesme YOK [2026-08-03]
        // ───────────────────────────────────────────────────────────────────
        // SORUN: aşağıdaki "imkansız derinlik" dalı fMin/2'nin altında çarpanı
        // 0.05'e sabitliyordu. Bu, kıyı türlerinde bir UÇURUM yaratıyordu —
        // vatoz (fMin=2) için 1.01 m'de ×0.503, 0.99 m'de ×0.05: iki santimde
        // on kat düşüş. Kıyıdan vatoz/isparoz tutulduğu hâlde liste boş kalıyordu.
        //
        // NEDEN KESME YANLIŞ: kıyı şeridinde derinlik ÖLÇÜLEMİYOR. EMODnet bu
        // bantta metre mertebesinde şaşabilir; 0.1 m okunan nokta gerçekte 1-2 m
        // olabilir. Ölçüm belirsizken türü kesin dille elemek, veriye sahip
        // olduğumuzdan fazlasını iddia etmek olur. Üstelik bu türlerin çoğu
        // gerçekten köpüğün içinde beslenir.
        //
        // MODEL: kesme kaldırıldı, mevcut kademeli eğri d=0'a kadar UZATILDI ve
        // normal aralığın başlangıcıyla sürekli hâle getirildi:
        //     depthScore = 0.20 + 0.50 × (d / fMin)
        //   d = fMin  → 0.70  (normal aralığın başlangıcı — artık uçurum yok)
        //   d = 0     → 0.20  (taban; ceza ağır ama tür elenmez)
        //
        // Cezanın min'e UZAKLIKLA orantılı olması kritik: oran d/fMin olduğu için
        // min'i büyük türler kıyıda kendiliğinden dibe iner. Örnek, 0.1 m'de:
        //   vatoz  (min 2 m)  → ×0.225   listeye girer, belirgin cezalı
        //   lipsöz (min 20 m) → ×0.203'ün altında kalan ham skorla 15 kapısını geçemez
        // Yani "20 metrelik tür su kenarında çıkmasın" kuralı ayrı bir eşik
        // gerektirmeden sağlanır.
        //
        // PELAJİKLER HARİÇ: orkinos/akya gibi türler için 10 cm su gerçekten
        // imkansızdır, onlarda sert kesme korunur (aşağıdaki dallar).
        //
        // ───────────────────────────────────────────────────────────────────
        // DERİNLİKLE İLGİLİ BİR SORUN ARIYORSANIZ ÖNCE BURAYI OKUYUN
        // ───────────────────────────────────────────────────────────────────
        // 0.20 tabanı bilinçli bir ORTA YOL. Neden bu değer:
        //   • Daha yüksek olsaydı (denendi: sabit 0.45) 20 metrelik lipsöz su
        //     kenarında 24 puan alıp listeye giriyordu — açıkça yanlış.
        //   • Daha düşük olsaydı eski davranışa dönerdik: kıyıdan gerçekten
        //     tutulan vatoz/isparoz 15 kapısını geçemez, liste boş görünürdü.
        // 0.20 ile su kenarında tür puanının %80'ini kaybeder ama elenmez.
        //
        // "X türü sığda çıkmıyor / fazla çıkıyor" şikâyeti gelirse sırasıyla:
        //   1. Türün KENDİ depth.min'i doğru mu? Ceza d/fMin oranıyla ölçekli,
        //      yani asıl belirleyici bu sayıdır — tabanı oynatmadan önce onu bak.
        //   2. Tür PELAJİK mi? Öyleyse bu banda hiç girmez, sert kesme yer.
        //      Ama dikkat: KIYI_AVCI da PELAGIC_CATEGORIES içindedir; kategoriyi
        //      KIYI_AVCI yapmak türü bu modele SOKMAZ.
        //   3. Sorun sıcaklık olabilir — tempRange.opt yaz sularına göre soğuk
        //      kalibre edilmiş türlerde skor derinlikten bağımsız düşer.
        // Tabanı değiştirmek en son çare olmalı: tek sayı, tüm dünyayı etkiler.
        const KIYI_SIG_TABAN = 0.20;

        // ───────────────────────────────────────────────────────────────────
        // DERİNLİK EĞRİSİ SABİTLERİ — İKİ DAL PAYLAŞIR [2026-08-12'de yukarı alındı]
        // ───────────────────────────────────────────────────────────────────
        // Eskiden bunlar SADECE "aralık içi" dalın içinde tanımlıydı; "fMax üstü"
        // dalı onları göremiyordu ve bağımsız olarak 1.0'dan başlıyordu. Sonuç:
        // aralığın son metresinde 0.72, bir metre dışarıda 0.99 — yani sınırı
        // GEÇMEK skoru %38 ARTIRIYORDU (874 türün 874'ünde, band fMax..1.28·fMax).
        //
        // Kapsamı yukarı almak, iki dalın aynı sayıya bağlı olduğunu kodda görünür
        // kılıyor: DERIN_KENAR değişirse her iki taraf birlikte hareket eder.
        const SIG_KENAR = 0.15;    // fMin'de skor = 0.85
        const DERIN_KENAR = 0.28;  // fMax'ta skor = 0.72 — dış dalın da başlangıcı
        const US = 1.6;            // >1 → optimum çevresinde plato

        // ───────────────────────────────────────────────────────────────────
        // SIĞ TOLERANSLI PELAJİKLER [2026-08-03]
        // ───────────────────────────────────────────────────────────────────
        // "Pelajik" ile "derin su ister" aynı şey DEĞİLDİR. Lüfer (Pomatomus
        // saltatrix) literatürde pelagic-neritic'tir: su kolonunda yaşar ve göç
        // eder, AMA yem balığını sıkıştırmak için sörf bölgesine, koy içlerine ve
        // haliçlere girer. Çinekop evresi belirgin şekilde haliç balığıdır.
        // Kıyıdan lüfer atılması bu yüzden normaldir.
        //
        // Kategoriyi değiştirmek ÇÖZÜM DEĞİL: KIYI_AVCI zaten PELAGIC_CATEGORIES
        // içindedir, yani türü KIYI_AVCI yapmak onu bu banda sokmaz.
        // Doğru ayırt edici, türün KENDİ beyan ettiği depth.min değeridir —
        // min=1 yazan bir tür zaten "1 metreye girerim" diyordur.
        //
        // Veride doğal bir boşluk var: pelajiklerin min'i ya ≤2 ya da ≥4.
        // Eşik 3 bu boşluğa oturur. ≤2 grubu: levrek(0.5) lüfer(1) aterin(1)
        // kupes(1) baraküda(2) çinekop(2) tirsi(2) — hepsi gerçekten sığa girer.
        // ≥5 grubu (hamsi, istavrit, uskumru, palamut, akya) kesilmeye devam eder.
        //
        // Bu türlerde MEVCUT pelajik eğrisi 0'a kadar uzatılır (0.45 + 0.35·d/fMin).
        // Eğri aynen korunduğu için fMin/2 üstünde HİÇBİR skor değişmez; sadece
        // altındaki sert kesme kalkar.
        const SIG_PELAJIK_ESIK = 3;
        const isShallowPelagic = isPelagicType && fMin > 0 && fMin < SIG_PELAJIK_ESIK;
        const isShoreTolerant = !isPelagicType && fMin > 0;

        if (isShallowPelagic && d < fMin) {
            depthScore = 0.45 + 0.35 * (d / fMin);
            if (d < effectiveMin * 0.5) penalties.push(i18n(lang).penalties.tooShallowSpot);
            else penalties.push(i18n(lang).penalties.shallowSpot);
        } else if (isShoreTolerant && d < fMin) {
            depthScore = KIYI_SIG_TABAN + (0.70 - KIYI_SIG_TABAN) * (d / fMin);
            if (d < effectiveMin * 0.5) penalties.push(i18n(lang).penalties.tooShallowSpot);
            else penalties.push(i18n(lang).penalties.shallowSpot);
        } else if (d < effectiveMin * 0.5) {
            // İMKANSIZ DERİNLİK — artık YALNIZCA pelajik türlere uygulanır; kıyı türleri
            // yukarıdaki bantta yakalandığı için buraya hiç düşmez.
            //
            // [DÜZELTME] Pelajik muafiyeti burada KALDIRILMIŞTI: "PELAJIK/AVCI = muaf" kuralı,
            // açık deniz/yapı bağımlı büyük avcıları (ör. Akya, min=10m) sığ bir kumsalda (1m)
            // tam puan almasına yol açıyordu — "dikey göç" mazereti su kolonunun kendisi yok
            // denecek kadar sığken geçerli değildir. Bu davranış korunuyor.
            //
            // [NOT 2026-08-03] Eski yorum "aterin/lüfer gibi min=1 türler bu daldan etkilenmez"
            // diyordu; bu YANLIŞTI — min=1'de eşik 0.5 m olduğundan 0.1 m okuyan kıyı noktası
            // tam da bu dala düşüyordu. Kıyı türleri için sorun yeni bantla çözüldü, ama
            // PELAJİK kalan lüfer/çinekop hâlâ buraya düşer (bkz. kategori notu).
            //
            // [2026-09-26] UÇURUM YUMUŞATILDI. Eskiden sabit 0.05'ti; hemen üstteki
            // dal fMin/2'de 0.625 veriyor → iki santimde 12 kat sıçrama. İstavrit
            // (min 5 m): 2,49 m'de 4 puan, 2,51 m'de 47. Şimdi 0'dan fMin/2'ye rampa;
            // eşikte 0.05 + 0.575 = 0.625 ile SÜREKLİ, eşik üstü HİÇ değişmez.
            // Şekil doğrusal ile karesel'in ORTALAMASI (sahip seçti): çok sığda sert
            // kalır. Ölçüm (tools/motor.js, KD akşam, istavrit): 0,2 m 4→6 · 0,5 m 4→9 ·
            // 1 m 4→16 · 2 m 4→34 · 2,4 m 4→44. 96 sığ senaryoda (4 bölge · 0,3-2,2 m ·
            // kum/kaya · 3 saat) derin pelajik ilk 10'a HİÇ girmedi (önce de 0) —
            // sıralama etkisi sıfır, yalnız tek tek tür puanı düzelir.
            const _x = d / (effectiveMin * 0.5);
            depthScore = 0.05 + 0.575 * (_x + _x * _x) / 2;
            penalties.push(i18n(lang).penalties.tooShallowSpot);
        } else if (fMin > 0 && d < fMin) {
            // fMin/2 ile fMin arası — bu dala artık yalnızca PELAJİK türler ulaşır
            // (kıyı türleri yukarıdaki kıyı bandında, fMin=0 olanlar zaten normal aralıkta).
            // Eskiden buradaki ternary'nin `!isPelagicType` kolu da vardı; kıyı bandı devreye
            // girdikten sonra o kol ulaşılamaz hâle geldiği için kaldırıldı.
            //
            // Pelajikler su kolonunda dikey göç ettiği için cezaları yumuşak (0.45–0.80),
            // ama tam puan alamazlar.
            depthScore = 0.45 + 0.35 * (d / fMin);
            penalties.push(i18n(lang).penalties.shallowSpot);
        } else if (d >= fMin && d <= fMax) {
            // ── NORMAL ARALIK — LOGARİTMİK, ASİMETRİK, PLATOLU ──────────────────
            //
            // [YENİDEN YAZILDI 2026-08-06] Eski formül:
            //     d<=opt: 0.7 + 0.3·(d−min)/(opt−min)
            //     d> opt: 0.7 + 0.3·(max−d)/(max−opt)
            // İki yapısal kusuru vardı:
            //
            // 1) METRE CİNSİNDEN DOĞRUSAL. Balık için 1 m ile 3 m arasındaki fark
            //    devasadır (ışık, dalga karışımı, sıcaklık, avcı baskısı); 100 m ile
            //    102 m arasındaki fark yok denecek kadar azdır. Doğrusal model ikisini
            //    eşit sayıyordu. Derinlik algısı logaritmiktir → ln(1+d) kullanılıyor.
            //
            // 2) ARALIK KENARINDA 0.70. Oysa min/max türün NORMAL yaşam aralığıdır.
            //    Kaydın kendisi "burada yaşarım" derken %30 ceza vermek tutarsız.
            //
            // İkisi birleşince kıyı türlerinde ters sonuç doğuyordu. Çipura (0-10-150):
            // çıkan kol 10 m, inen kol 140 m → sığ su SERT, derin su neredeyse cezasız
            // cezalanıyordu. Ölçüm: kullanıcının saha kaydında çipura tekrar tekrar
            // 50 cm'de tutulmuşken ("kıyı 50 cm vardı, diz hizasındaydı") motor o
            // derinlikte 0.715 çarpanı, yani %29 kesinti uyguluyordu.
            //
            // ASİMETRİ NEDEN: sığa çıkmak DAVRANIŞTIR — kıyı balığı beslenmek için
            // rutin olarak merkezinden sığa girer. Derine inmek ise FİZYOLOJİK olarak
            // kısıtlıdır (ışık, basınç, sıcaklık, besin). Bu yüzden sığ kenar cezası
            // (0.15) derin kenar cezasından (0.28) küçük.
            //
            // ÜS (1.6) optimum çevresinde bir PLATO yaratır: ceza ancak kenarlara
            // yaklaşınca ısırır, aralığın ortasında tür tam puana yakın kalır.
            //
            // DOKUNULMAYAN: bu dal yalnızca [fMin, fMax] ARASI içindir. Aralığın
            // altındaki sığ davranış (kıyı bandı, 0.20 tabanı ve pelajik dalı) ile
            // fMax üstü derin ceza aynen korunuyor — onlar ayrıca kalibre edilmişti.
            // SIG_KENAR / DERIN_KENAR / US yukarıda tanımlı (iki dal paylaşıyor).
            const u = Math.log1p(d);
            const uOpt = Math.log1p(fOpt);
            if (d <= fOpt) {
                const uMin = Math.log1p(fMin);
                const kol = Math.max(1e-6, uOpt - uMin);
                const z = Math.min(1, Math.max(0, (uOpt - u) / kol));
                depthScore = 1 - SIG_KENAR * Math.pow(z, US);
            } else {
                const uMax = Math.log1p(fMax);
                const kol = Math.max(1e-6, uMax - uOpt);
                const z = Math.min(1, Math.max(0, (u - uOpt) / kol));
                depthScore = 1 - DERIN_KENAR * Math.pow(z, US);
            }
        } else if (d > fMax) {
            // ── ARALIK ÜSTÜ — SINIRDA SÜREKLİ [DÜZELTİLDİ 2026-08-12] ──────────
            //
            // ESKİ HALİ: `Math.max(0.1, 1.0 - (d - fMax) / fMax)` — 1.0'DAN başlıyordu.
            // Aralık içi dal fMax'ta 1−DERIN_KENAR = 0.72 ile bitiyor, bu dal ise
            // hemen bir metre ötede 0.99 veriyordu. Yani balık kendi bildirdiği
            // azami derinliğin DIŞINA çıkınca skoru %38 ARTIYORDU; anomali bandı
            // fMax → fMax×1.28 idi ve depth.max tanımlı 874 türün 874'ünü kapsıyordu.
            // Somut: levrek max=40 m → 41 m'de 0.975, 40 m'de 0.720. Ege'de sürekli
            // tıklanan bir bant.
            //
            // NEDEN 1−DERIN_KENAR: sınırı geçmek skoru ARTIRAMAZ. Aralığın son
            // metresindeki değer, aralık dışının TAVANIDIR. Bu bir kalibrasyon
            // tercihi değil, eğrinin tanımı gereği tek doğru başlangıç.
            //
            // Rampanın ŞEKLİ korundu (fMax'tan itibaren bir fMax boyunca doğrusal
            // iniş), yalnızca ölçeklendi. 0.1 tabanına varış noktası da neredeyse
            // aynı kaldı: eskiden 1.90·fMax, şimdi 1.86·fMax.
            //
            // YÖN GARANTİSİ: yeni değer her d için eskisinden KÜÇÜK veya EŞİT —
            // hiçbir tür bu değişiklikten puan KAZANMAZ.
            //
            // Bu hata logaritmik yeniden yazımdan (2026-08-06) ÖNCE de vardı:
            // eski iç dal sınırda 0.70 veriyordu, sıçrama 0.30'du. O günkü regresyon
            // "fMax üstü: 68 kontrol, değişen 0" diyordu — dala dokunulmadığını
            // doğruluyordu ama iki dalın BİRBİRİNE BAĞLANIP bağlanmadığını hiç
            // sormuyordu. Eski davranışı sabitleyen test, eski hatayı korur.
            depthScore = Math.max(0.1, (1 - DERIN_KENAR) * (1.0 - (d - fMax) / fMax));
            penalties.push(i18n(lang).penalties.tooDeeply);
        }
        depthScore = Math.max(0.05, Math.min(1.0, depthScore));
        rawScore *= depthScore;
        scoreDetails.depth = { score: depthScore * 5, max: 5, stars: Math.round(depthScore * 5), value: depthAvg, fishMin: fMin, fishOpt: fOpt, fishMax: fMax, idealText: fOpt ? `${fOpt}m` : null };


        // Frontend HUD uyarısı için depthGate objesi
        if (depthScore < 0.7) {
            scoreDetails.depthGate = {
                multiplier: parseFloat(depthScore.toFixed(2)),
                actualDepth: depthAvg,
                fishDepthMin: fish.depth.min
            };
        }
    }


    // === FAZ 1.5: KIYI / TEKNE FİLTRESİ ===
    if (!isBoat && depthAvg !== undefined && depthAvg !== null) {
        const strictOffshoreCategories = ['PELAJIK', 'AVCI', 'DIP_DERIN', 'SÜRÜ'];
        if (strictOffshoreCategories.includes(fish.category)) {
            // [2026-10-09] SEZON GEÇİŞİ KADEMELİ. Eskiden ay listesi aç-kapa çalışıyordu:
            // palamut kıyıda 31 Ağu 15,8 → 1 Eyl 67,3 (+51), 30 Kas 72,2 → 1 Ara 15,8 (−56);
            // 2.844 tür-bölge-ay sınırının 84'ünde 20+ puanlık sıçrama, en büyükleri hep bu
            // kural (çinekop, lüfer, barakuda, istavrit). Göç/kıyıya geliş haftalara yayılır.
            // Artık günün ±15 gün çevresindeki 31 günün kaçı "kıyı ayı" ise ceza o oranda
            // kalkar: sezon ortası ve sezon dışı ortası ESKİSİYLE AYNI, yalnız sınır ~1 aya
            // yayılır. Boşluklu listeler (kolyoz) ve yıl dönümü (hamsi Kas→Şub) kendiliğinden.
            let kiyiPayi = 0;
            if (Array.isArray(fish.shoreMonths) && fish.shoreMonths.length && targetDate instanceof Date) {
                const guneyde = fish.isGlobal && params.lat < 0;
                const t0 = targetDate.getTime();
                let say = 0;
                for (let o = -15; o <= 15; o++) {
                    const ay = new Date(t0 + o * 86400000).getMonth();
                    if (fish.shoreMonths.includes(guneyde ? (ay + 6) % 12 : ay)) say++;
                }
                kiyiPayi = say / 31;
            }
            if (kiyiPayi < 1 && depthAvg < 25) {
                const tamCeza = depthAvg < 10 ? 0.25 : 0.60;
                const shorePenalty = 1 - (1 - tamCeza) * (1 - kiyiPayi);
                rawScore *= shorePenalty;
                penalties.push(i18n(lang).penalties.hardToReach);
                scoreDetails.shore = { multiplier: parseFloat(shorePenalty.toFixed(2)), msg: i18n(lang).penalties.openWaterType, depthAvg };
            }
        }
    }


    // === FAZ 3: ÖĞLEN BASTIRMASI (Tür Bazlı) ===
    // [DÜZELTİLDİ] Gece/alacakaranlık balıklarına öğlen cezası uygulanmaz.
    // Bu balıklar zaten s_activity üzerinden düşük puan alır — çifte ceza gerçekçi değil.
    // DERİN kategorisi ışıktan bağımsız çalışır, ceza sembolik tutulur.
    const currentHour = hour !== undefined ? hour : (targetDate ? targetDate.getHours() : 12);
    let middayPenalty = 1.0;
    const _isNightOrCrep = fish.activity === 'NIGHT' || fish.activity === 'DAWN_DUSK' || fish.activity === 'CREPUSCULAR';
    if (currentHour >= 11 && currentHour <= 15 && timeMode === 'DAY' && !_isNightOrCrep) {
        const cat = fish.category;
        if (cat === 'KIYI_AVCI' || cat === 'AVCI') {
            // [KALİBRASYON] 0.65 → 0.72. Davranışsal çalışmalar (ör. Becker 2010) kıyı
            // avcılarının öğlen ~%20-30 aktivite kaybı gösterdiğini bildiriyor; %35 ceza
            // (0.65) fazla ağırdı. 0.72 hâlâ 0.85 eşiğinin altında → "öğlen bastırması"
            // rozeti korunur, ama ceza gerçekçi aralığa çekildi.
            middayPenalty = 0.72;
        } else if (cat === 'DIP_KIYI' || cat === 'DİP' || cat === 'DIP' || cat === 'KAYALIK') {
            middayPenalty = 0.75;   // ASCII 'DIP' de dahil (species.js İ/I uyuşmazlığı)
        } else if (cat === 'PELAJIK' || cat === 'PELAJIK_AVCI' || cat === 'SÜRÜ') {
            middayPenalty = 0.92;
        } else if (cat === 'KIYI' || cat === 'LAGUN' || cat === 'KUM_TABAN') {
            middayPenalty = 0.70;
        } else if (cat === 'KAFADANBACAKLI' || cat === 'KALAMAR') {
            middayPenalty = 0.70; // Işığa hassas
        } else if (cat === 'DERİN') {
            middayPenalty = 0.97; // Derin türler ışıktan neredeyse bağımsız
        } else {
            middayPenalty = 0.80;
        }
        rawScore *= middayPenalty;
        if (middayPenalty < 0.85) penalties.push(i18n(lang).penalties.noonSuppression);
        scoreDetails.midday = { penalty: middayPenalty, hour: currentHour };
    }

    // Cam Deniz — Artık SADECE clarityScore'da cezalandırılıyor (çift ceza düzeltmesi).
    // Eski kod hem clarityScore'da (×0.45) hem rawScore'da (×0.60) ceza veriyordu.
    // Toplam etki: ×0.27 — bu çok ağırdı. Şimdi sadece clarityScore cezası aktif.
    // FIX: scoreDetails.camDeniz.isInfo=true → frontend "uyarı ama ceza yok" olarak gösterir.
    if (wave < 0.3 && clarity > 80) {
        if (fish.clarityPref === 'TURBID' || fish.clarityPref === 'MODERATE') {
            penalties.push(i18n(lang).reasons.camDeniz);
        }
        // NOT: rawScore çarpanı kaldırıldı. Ceza zaten clarityScore hesabında var.
        scoreDetails.camDeniz = { penalty: 1.0, note: "Ceza clarityScore içinde", isInfo: true };
    }

    // Dalga TEHLİKE
    // [NOT 2026-08-03] Buradaki çarpanlar 1. katmandaki waveScore/windScore ile ÇAKIŞMAZ,
    // çift sayım değildir — iki ayrı eksen ölçülüyor:
    //   • waveScore/windScore (s_env) = TÜR TERCİHİ: bu balık çırpıntılı suyu sever mi?
    //   • aşağıdaki çarpanlar        = FİZİKSEL YAPILABİLİRLİK: bu denizde olta atılabilir mi?
    // 3 m dalgada dalgayı seven bir tür de avlanamaz; tercih yüksek kalsa bile skor düşmeli.
    // Yukarıdaki "Cam Deniz" düzeltmesinde çift ceza kaldırıldı çünkü ORADA ikinci bir eksen
    // yok — cam deniz yalnızca bir tercih uyumsuzluğudur, güvenlik sorunu değil. Bu blok
    // bilinçli olarak korundu; "tutarlılık" adına kaldırılmamalı.
    if (wave > 1 && wave <= 1.5) rawScore *= dalgaCarpani(wave);
    if (wave > 3.0) { rawScore *= dalgaCarpani(wave); penalties.push(i18n(lang).penalties.dangerWave); activeTriggers = [i18n(lang).penalties.dangerWaveTrigger]; }
    else if (wave > 2.0) { rawScore *= dalgaCarpani(wave); penalties.push(i18n(lang).reasons.highWave); activeTriggers.push(i18n(lang).triggers.highWave); }
    else if (wave > 1.5) { rawScore *= dalgaCarpani(wave); penalties.push(i18n(lang).penalties.wavyWater); }

    // Rüzgâr ve yağmur: çarpan kademeli (bkz. ruzgarCarpani/yagisCarpani), metin eşikleri aynı.
    rawScore *= ruzgarCarpani(windSpeed);
    if (windSpeed > 40) { penalties.push(i18n(lang).penalties.storm); activeTriggers = ["⚠️ " + i18n(lang).penalties.storm.toUpperCase() + "!"]; }
    else if (windSpeed > 35) penalties.push(i18n(lang).penalties.veryWindy);
    else if (windSpeed > 25) penalties.push(i18n(lang).penalties.windy);

    rawScore *= yagisCarpani(rain);
    // Adlar simülasyonla aynı (2,5 / 7,5 mm/sa); 2 mm'lik alt sınır ve çarpan değişmedi.
    if (rain > 7.5) penalties.push(i18n(lang).penalties.heavyRain);
    else if (rain > 2.5) penalties.push(i18n(lang).penalties.rainy);
    else if (rain > 2) penalties.push(i18n(lang).penalties.lightRain);

    // DİP BALIKLARI KIYI CEZASI — Artık derinlik tabanlı (DIP_DERIN sabit ceza kaldırıldı)
    if (fish.category === "DIP_DERIN") {
        // Eğer derinlik verisi yoksa veya sığ ise, eski ceza mantığı
        if (depthAvg === null || depthAvg === undefined || (fish.depth.min > 0 && depthAvg < fish.depth.min)) {
            rawScore *= 0.35;
            penalties.push(i18n(lang).reasons.boatRequired);
            if (!activeTriggers.includes(i18n(lang).reasons.boatRequired)) activeTriggers.push(i18n(lang).triggers.needsBoat);
        } else {
            // Derinlik uygun — tekne notu ekle ama ceza verme
            if (!activeTriggers.includes(i18n(lang).reasons.boatRequired)) activeTriggers.push(i18n(lang).triggers.needsBoat);
        }
    }

    // [REFAKTÖR 2026-08-03] `key === "kalamar"` yerine species.js'teki hardLimits alanı.
    // Türün tercihinden (clarityPref/wavePref) ayrı, çok daha sert bir kapı: kullanılan
    // TEKNİĞİN büsbütün çalışmadığı koşulları temsil eder.
    if (fish.hardLimits) {
        const hl = fish.hardLimits;
        // [2026-10-06] Klorofil cezası bu kapıdan HARİÇ: sahibin kalamar için saha bilgisi yok,
        // kanıtsız yeni sert ceza (ölçüm: körfezde kalamar 44,8→12,7) istenmedi. Kapı eskisi
        // gibi yalnız dalga/rüzgâr/yağış berraklığına bakar.
        if (hl.clarityMin !== undefined && clarity + klorofilBerraklikCezasi(chlorophyll) < hl.clarityMin) {
            rawScore *= hl.clarityMult;
            penalties.push(i18n(lang).penalties.murkyWater);
        }
        if (hl.waveMax !== undefined && wave > hl.waveMax) {
            rawScore *= hl.waveMult;
            penalties.push(i18n(lang).penalties.wavyWater);
        }
    }


    scoreDetails.penalties = penalties;

    // === KATMAN 4: HABİTAT FİNAL ÇARPANLARI ===
    // [GÜNCELLEME V2.2]: Substrat artık en sonda uygulanıyor.
    // [GÜNCELLEME V2.3]: Uzman taban balıkları (KUM_TABAN, DIP_DERIN) için zemin bonusu %15'e çıkarıldı.
    //
    // [2026-09-24] KAYALIK TÜRÜ KUM/ÇAMURDA ×0,70. KAYALIK kategorisinin 7
    // türünün (kikla, sarpa, muren, gelincik, cutre, lapin, horozbina) HİÇBİRİ
    // SUBSTRATE_PREFS'te yoktu → dip ne derse desin ×1,0. Sahip Selçuk'ta
    // (37.9745,27.2517, geniş kumluk) horozbina 69'u ilk sırada gördü: "taşların
    // arasında yaşar". Ölçüldü (tools/motor.js, Ege türleri): kumsal senaryosunda
    // horozbina 5. → 23.; kayalık senaryosunda sıralama DEĞİŞMEDİ.
    // Tabloya ROCK eklemek YERİNE yalnız ceza: tablo eşleşmede +%10 bonus verir
    // ve horozbina 29 Ağu'da "her yerde çıkıyor" diye zaten aşağı çekilmişti.
    // Dip bilgisi gelmezse (substrate null) dokunulmaz — bilmediğimize ceza yok.
    // Yalnız ceza tablosu — bkz. SUBSTRATE_CEZA.
    if (substrate && SUBSTRATE_CEZA[key] && !SUBSTRATE_CEZA[key].includes(substrate)) {
        rawScore *= 0.85;
    }
    if (substrate && fish.category === 'KAYALIK' && (substrate === 'SAND' || substrate === 'MUD')) {
        rawScore *= 0.70;
    }
    if (substrate) {
        const prefs = SUBSTRATE_PREFS[key];
        if (prefs !== undefined && prefs !== null) {
            if (prefs.includes(substrate)) {
                // [EVRENSEL DÜZELTME]: Sadece 1-2 tip zemine bağımlı olan uzmanlar (specialists)
                // veya zemin odaklı kategoriler (KUM_TABAN, DIP_DERIN) habitat eşleşmesinden %15 verim alır.
                const isSpecialist = prefs.length <= 2 || fish.category === 'KUM_TABAN' || fish.category === 'DIP_DERIN';
                const subMult = isSpecialist ? 1.15 : 1.10;

                rawScore *= subMult;
                scoreDetails.substrate = { match: true, substrate, multiplier: subMult };
                activeTriggers.push(i18n(lang).triggers.substrateLabel(substrate, i18n(lang).substrate[substrate] || substrate));
            } else {
                rawScore *= 0.85;
                scoreDetails.substrate = { match: false, substrate, multiplier: 0.85 };
            }
        }
    }

    // === FAZ 2: OVER-STACKING KORUMA — Minimum taban ===
    rawScore = Math.max(3, rawScore);

    // === MATEMATİKSEL OLARAK DÜRÜST ASİMPTOTİK SIKIŞTIRMA - V2.2 Süper Sentez ===
    /**
     * [BİLİMSEL NOT - V2.2]: DeepSeek/Claude sentezi.
     * Skor 80'e kadar lineer artar. 80'den sonra asimptotik olarak 98'e doğru sönümlenir.
     * Formül: f(x) = 98 - 18 * exp(-(x - 80) / 25)
     * Bu baraj, "İyi" ile "Mükemmel" arasındaki ince farkı dürüstçe ayrıştırır.
     */
    let finalScore = Math.max(0, rawScore);
    if (finalScore > 80) {
        const asymptote = 98;        // V2.2 Teorik maksimum
        const startPoint = 80;
        const diff = asymptote - startPoint;
        finalScore = asymptote - diff * Math.exp(-(finalScore - startPoint) / 25);
    }

    // [ÖLÇÜM 2026-08-03] 98 gerçekten TEORİK sınırdır; pratikte ulaşılamaz. Her türün kendi
    // optimum koşulu arandığında ulaşılabilen en yüksek skor 83.1 (ham ≈84.7), 72 türün 30'u
    // 80'i geçebiliyor. Yani sıkıştırma yalnızca 80-83 bandında iş görüyor. Kalibrasyon
    // yapacak olan bunu bilsin: skorlar 0-98 değil, fiilen 0-83 aralığına dağılır.
    //
    // Eski `Math.min(99, finalScore)` satırı kaldırıldı: ispatlanabilir şekilde ölü koddu.
    // finalScore ya ≤80 (sıkıştırma dalına hiç girmez) ya da 98'e asimptotik yaklaşır —
    // her iki durumda da 99'un altındadır, yani cap hiçbir girdide bağlamıyordu.

    let reason = "";
    // [2027-01-02] Söz uygulamadaki sınıflarla (40/60/80) aynı; düşük puana olumlu bir tetikleyici
    // ("Temiz Su") yazılmaz. Uyarılar (fırtına, tehlikeli dalga) puandan bağımsız öne geçer.
    if (activeTriggers.length > 0 && activeTriggers[0].startsWith('⚠️')) reason = activeTriggers[0];
    else if (finalScore < 25) reason = i18n(lang).score.badConditions;
    else if (finalScore < 40) reason = i18n(lang).score.lowActivity;
    else if (finalScore >= 60) reason = activeTriggers.length > 0 ? activeTriggers[0] : i18n(lang).score.goodConditions;
    else reason = i18n(lang).score.moderateActivity;

    return { finalScore, activeTriggers, reason, scoreDetails };
}

// ═══════════════════════════════════════════════════════════════════════════
// API ROUTES
// ═══════════════════════════════════════════════════════════════════════════

// ── UZUN BALIK LİSTESİ — «Yalnızca hedef türler» süzgeci için ────────────
// [2026-08-22] İstemcideki süzgeç yalnız GELEN listeyi süzebiliyor. Sunucu 10
// balık gönderdiğinde süzgeç açılınca liste 4'e düşüyordu: 11. sıradaki hedef
// türler pakette YOK, istemci onları çağıramaz.
//
// ÖLÇÜM (9 nokta × 4 mevsim × gündüz/gece = 72 senaryo): 10 hedef tür toplamak
// için tam listede inilmesi gereken sıra — ortanca 15, en kötü 25.
//     10 balık → senaryoların %1'i · 15 → %51 · 20 → %96 · 25 → %100
// Bu yüzden 25.
//
// YALNIZ «ŞİMDİ» VE BUGÜN uzun gönderiliyor; 1-6. günler 10'da kalıyor.
// Gerekçe payload: bir balık kaydı ~2 KB ve bunun %65'i scoreDetails. Sekiz
// listenin hepsini 25'e çıkarmak 160 KB → 400 KB demekti. Bu haliyle 225 KB.
// scoreDetails KIRPILMADI: fetchFishDetails API'ye gitmiyor, detay penceresini
// elindeki kayıttan çiziyor — kırpsaydık süzgecin öne çıkardığı balığın analiz
// ekranı boş kalırdı.
const UZUN_LISTE_N = 25;         // «şimdi» + bugün
const ESKI_LISTE_N = 10;         // eski istemcilerin gördüğü uzunluk (bugünkü davranış)
const UZUN_LISTE_MIN_SURUM = 46; // süzgeci taşıyan ilk istemci sürümü

/**
 * Uzun listeyi ESKİ istemciler için 10'a indirir.
 *
 * NEDEN GÖNDERİM ANINDA: önbelleğe HAM (25'lik) gövde yazılıyor ve kesme burada
 * yapılıyor. Böylece önbellek anahtarına sürüm koymaya gerek kalmıyor — aksi
 * halde aynı nokta için iki ayrı kayıt tutulur, ve yeni istemcinin doldurduğu
 * önbellek eski istemciye servis edilirse onun listesi uzardı (DEVIR-17 §1.1'de
 * dört çökmeye yol açan tuzağın aynısı).
 *
 * MUTASYON YOK: önbellekteki nesne paylaşılıyor; slice yerinde yapılsaydı
 * önbellek kalıcı olarak bozulurdu. Sığ kopya üretilir.
 *
 * Sürüm bilinmiyorsa ESKİ sayılır — bilinmeyeni yeni saymak, tam da çökmeye yol
 * açan varsayımdır.
 */
function listeyiSurumeGoreKes(data, istemciSurumu) {
    if (!data) return data;
    if (istemciYeter(istemciSurumu, UZUN_LISTE_MIN_SURUM)) return data;   // yeni istemci: dokunma
    const uzunMu = l => Array.isArray(l) && l.length > ESKI_LISTE_N;
    let dokunuldu = false;
    const out = { ...data };
    if (data.instant && uzunMu(data.instant.fishList)) {
        out.instant = { ...data.instant, fishList: data.instant.fishList.slice(0, ESKI_LISTE_N) };
        dokunuldu = true;
    }
    if (Array.isArray(data.forecast)) {
        out.forecast = data.forecast.map(g => {
            if (g && uzunMu(g.fishList)) { dokunuldu = true; return { ...g, fishList: g.fishList.slice(0, ESKI_LISTE_N) }; }
            return g;
        });
    }
    return dokunuldu ? out : data;
}

// Özel uyarılar bölümü istemcide YEPYENİ bir görünüm. Yayındaki APK (46)
// bu alanı tanımıyor; Gson bilinmeyen alanı yok sayar ama bölüm hiç
// çizilmez — kullanıcı uyarıyı GÖREMEZ. Daha kötüsü, alan eklemek istemcide
// daha önce hiç çalışmamış kod yollarını açar (DEVIR-17-AGUSTOS §1.1: aynı
// hata dört kez çökertti). Bu yüzden alan yalnız tanıyan sürüme gider.
// 47 = özel uyarılar bölümünü çizen ilk istemci.
const OZEL_UYARI_MIN_SURUM = 47;

/**
 * Özel uyarıları TANIMAYAN istemciden alanı tamamen kaldırır.
 *
 * MUTASYON YOK: gövde önbellekten geliyor ve paylaşılıyor; delete yerinde
 * yapılsaydı bir sonraki YENİ istemci de uyarısız kalırdı. Sığ kopya.
 * Sürüm bilinmiyorsa ESKİ sayılır — bilinmeyeni yeni saymak çökertir.
 */
// [2026-10-24] YATISMA uyarısı yeni APK ile gelir. Eski istemci (47-51) bilinmeyen
// tipi çökmeden çizerdi ama ikon seçimi tipe bağlı — fırtına kartına karides 🦐
// basardı. Sahip açarsa bu sayıyı 47'ye indirmek uyarıyı herkese açar.
const YATISMA_MIN_SURUM = 52;

function ozelUyariKapisi(data, istemciSurumu) {
    if (!data || !data.instant || data.instant.ozelUyarilar === undefined) return data;
    if (istemciYeter(istemciSurumu, YATISMA_MIN_SURUM)) return data;
    if (istemciYeter(istemciSurumu, OZEL_UYARI_MIN_SURUM)) {
        // Bölüm tanınıyor ama YATISMA tipi bu sürüme gitmez. MUTASYON YOK.
        const liste = data.instant.ozelUyarilar;
        if (!Array.isArray(liste) || !liste.some(u => u && u.tip === 'YATISMA')) return data;
        return { ...data, instant: { ...data.instant, ozelUyarilar: liste.filter(u => !u || u.tip !== 'YATISMA') } };
    }
    const out = { ...data, instant: { ...data.instant } };
    delete out.instant.ozelUyarilar;
    return out;
}

// Rüzgâr Kalkanı istemcide YENİ bir kart. Yayındaki APK (51) alanı tanımıyor;
// Gson yok sayardı ama DEVIR-17 §1.1 dersi: yeni alan, daha önce hiç çalışmamış
// istemci yollarını açar. Alan yalnız tanıyan sürüme gider.
// 52 = kartı çizen ilk istemci (4.5.3 = 51'den sonraki ilk versionCode).
const KALKAN_MIN_SURUM = 52;

/**
 * Rüzgâr Kalkanı'nı TANIMAYAN istemciden alanı kaldırır.
 * MUTASYON YOK: gövde önbellekten geliyor ve eski/yeni istemciler arasında
 * paylaşılıyor. Sürüm bilinmiyorsa ESKİ sayılır.
 */
function ruzgarKalkaniKapisi(data, istemciSurumu) {
    if (!data || !data.instant || data.instant.ruzgarKalkani === undefined) return data;
    if (istemciYeter(istemciSurumu, KALKAN_MIN_SURUM)) return data;
    const out = { ...data, instant: { ...data.instant } };
    delete out.instant.ruzgarKalkani;
    return out;
}

/**
 * [2026-10-24] Saatlik "neden" (forecast[].fishList[].hourlyWhy) yalnız v52+'ya.
 * Sıra kuralı: yeni alan önce istemci yayınlanınca gider. MUTASYON YOK (önbellek paylaşılıyor).
 */
function saatNedenKapisi(data, istemciSurumu) {
    if (!data || !Array.isArray(data.forecast)) return data;
    if (istemciYeter(istemciSurumu, KALKAN_MIN_SURUM)) return data;
    if (!data.forecast.some(d => d && Array.isArray(d.fishList) && d.fishList.some(f => f && f.hourlyWhy))) return data;
    return {
        ...data,
        forecast: data.forecast.map(d => (d && Array.isArray(d.fishList))
            ? { ...d, fishList: d.fishList.map(f => { if (!f || !f.hourlyWhy) return f; const { hourlyWhy, ...kalan } = f; return kalan; }) }
            : d)
    };
}

/**
 * [2026-10-25] Yanıttaki `dataSources`: su sıcaklığı ve klorofilin kaynağı + yaşı.
 *   sst: { src: 'MUR'|'VIIRS'|'MODIS'|'OISST'|…, days, satShare (0-100) }  ya da  { src: 'MODEL' }
 *   chl: { src: 'CMEMS'|'NOAA'|…, days }  ya da  null (alınamadı)
 * Kaynak adı bilinmiyorsa src null (istemci "uydu" der). Hata asla analizi düşürmez.
 */
function veriKaynaklari(sstSat, sstUyduPayi, chl) {
    try {
        const sayi = v => (typeof v === 'number' && isFinite(v)) ? v : null;
        const sst = sstSat
            ? { src: sstSat.kaynak || null, days: sayi(sstSat.gunFark),
                satShare: sayi(sstUyduPayi) !== null ? Math.round(sstUyduPayi * 100) : null }
            : { src: 'MODEL' };
        let chlOut = null;
        if (chl) {
            // Önbellekten (planktonCache, 6 sa) gelen kayıtta daysAgo kayıt anınındır → tarihten yeniden say.
            let days = sayi(chl.daysAgo);
            const t = chl.date ? Date.parse(chl.date) : NaN;
            if (isFinite(t)) days = Math.max(0, Math.floor((Date.now() - t) / 86400000));
            chlOut = { src: chl.kaynak || null, days };
        }
        return { sst, chl: chlOut };
    } catch (_) { return null; }
}

// ═══════════════════════════════════════════════════════════════════════════
// TAHMİN GÜVENİ  [2026-10-25, sahip isteği]
// ═══════════════════════════════════════════════════════════════════════════
// Sahip: "yarın %90, ertesi gün %70 — bu hep böyle değil; gidişata, havanın
// durumuna göre her gün farklı puan almalı". Sabit gün-azalması YAZILMADI.
// Ölçü: üç bağımsız hava modelinin (ECMWF, GFS, ICON) o gün için ne kadar
// AYRIŞTIĞI. Modeller aynı şeyi söylüyorsa hava belli, ayrışıyorsa belirsiz.
// Ölçüldü (8 kıyı × 7 gün, 25 Eki): ayrışma günden güne düzensiz (Şile 3. gün
// rüzgârda ±24 km/s, 4. gün ±10); formülle güven 38–98, medyan 69, ör. Bodrum
// 5. gün 54 / 6. gün 89 — azalma değil, havaya bağlı.
//   rüzgâr (günlük en yüksek) ayrışması: 1,4 puan/km/s, en fazla 35
//   yağış toplamı ayrışması: 7·ln(1+mm), en fazla 20
//   baskın yön ayrışması: yalnız ort. rüzgâr ≥12 km/s ise (hafif rüzgârda yön gürültü), en fazla 15
//   bugün ×0,5 · yarın ×0,8 (yakında model farkı çoğunlukla çözünürlük farkı) + gün başına 1,5
// Skor taban 20 / tavan 98. PUANA DOKUNMAZ — yalnız "bu günün tahmini ne kadar sağlam" der.
// Maliyet: 0,25° (~25 km) hücre × 3 saat önbellek; 3 model × 1 çağrı. Gelmezse alan yok.
const GUVEN_MODELLER = ['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless'];
const modelYayilimCache = new NodeCache({ stdTTL: 3 * 3600, checkperiod: 600 });

async function fetchModelYayilimi(lat, lon) {
    const gLa = (Math.round(lat * 4) / 4).toFixed(2), gLo = (Math.round(lon * 4) / 4).toFixed(2);
    const k = `myay_${gLa}_${gLo}`;
    const hit = modelYayilimCache.get(k);
    if (hit !== undefined) return hit;
    const url = omKey(`https://${OM_HOST}/v1/forecast?latitude=${gLa}&longitude=${gLo}`
        + `&daily=wind_speed_10m_max,wind_direction_10m_dominant,precipitation_sum`
        + `&models=${GUVEN_MODELLER.join(',')}&forecast_days=8&timezone=auto`);
    // Önbelleğe yazım ÇEKİMİN KENDİSİNE bağlı, beklemeye değil [2026-10-25 denetim]: analiz 4,5 sn
    // sonra güvensiz devam eder ama geç gelen veri yine saklanır; eskiden zaman aşımı hücreyi
    // 20 dk "veri yok" diye işaretliyordu. Gerçek başarısızlık (null/hata) 20 dk sonra yeniden denenir.
    const cek = deduplicatedFetch(k, () => safeFetchJSON(url, 4000)).then(j => {
        const d = j && j.daily;
        const s = (d && Array.isArray(d.time)) ? d : null;
        modelYayilimCache.set(k, s, s ? 3 * 3600 : 1200);
        return s;
    });
    return enFazlaBekle(cek, 4500);
}

/** { skor, ana: 'RUZGAR'|'YAGIS'|'YON'|null, ruzgarFark, yagisFark, yonFark } ya da null. */
function tahminGuveni(daily, tarih, gun) {
    try {
        if (!daily || !Array.isArray(daily.time)) return null;
        const g = daily.time.indexOf(tarih);
        if (g < 0) return null;
        const al = alan => GUVEN_MODELLER.map(m => daily[`${alan}_${m}`]?.[g]).filter(x => typeof x === 'number' && isFinite(x));
        const w = al('wind_speed_10m_max'), y = al('precipitation_sum'), yn = al('wind_direction_10m_dominant');
        if (w.length < 2) return null;   // tek model → ayrışma ölçülemez, iddia yok
        const wS = Math.max(...w) - Math.min(...w);
        const yS = y.length > 1 ? Math.max(...y) - Math.min(...y) : 0;
        const ort = w.reduce((a, b) => a + b, 0) / w.length;
        let dS = 0;
        for (let a = 0; a < yn.length; a++) for (let b = a + 1; b < yn.length; b++)
            dS = Math.max(dS, Math.abs(((yn[a] - yn[b]) % 360 + 540) % 360 - 180));
        const c = { RUZGAR: Math.min(35, 1.4 * wS), YAGIS: Math.min(20, 7 * Math.log(1 + yS)), YON: ort >= 12 ? Math.min(15, dS / 10) : 0 };
        const olcek = gun <= 0 ? 0.5 : gun === 1 ? 0.8 : 1;
        const skor = Math.round(Math.max(20, Math.min(98, 100 - olcek * (c.RUZGAR + c.YAGIS + c.YON) - 1.5 * Math.max(0, gun))));
        const enBuyuk = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
        return {
            skor, ana: enBuyuk[1] * olcek >= 5 ? enBuyuk[0] : null,
            ruzgarFark: Math.round(wS), yagisFark: parseFloat(yS.toFixed(1)),
            yonFark: ort >= 12 ? Math.round(dS) : null
        };
    } catch (_) { return null; }
}

/** [2026-10-25] forecast[].guven yalnız v52+'ya. MUTASYON YOK. */
function guvenKapisi(data, istemciSurumu) {
    if (!data || !Array.isArray(data.forecast)) return data;
    if (istemciYeter(istemciSurumu, KALKAN_MIN_SURUM)) return data;
    // [2026-10-25] ogleGunesi de v52+ alanı — aynı kapıdan süzülür.
    if (!data.forecast.some(d => d && (d.guven !== undefined || d.ogleGunesi !== undefined))) return data;
    return { ...data, forecast: data.forecast.map(d => { if (!d || (d.guven === undefined && d.ogleGunesi === undefined)) return d; const { guven, ogleGunesi, ...k } = d; return k; }) };
}

/** [2026-10-25] dataSources yalnız v52+'ya (sıra kuralı). MUTASYON YOK (önbellek paylaşılıyor). */
function veriKaynagiKapisi(data, istemciSurumu) {
    if (!data || data.dataSources === undefined) return data;
    if (istemciYeter(istemciSurumu, KALKAN_MIN_SURUM)) return data;
    const { dataSources, ...kalan } = data;
    return kalan;
}

/**
 * Yanıtın son süzgeci. PRO / deneme / hediye / anonFree → gövde OLDUĞU GİBİ gider.
 * @param secenek  isteğe bağlı; secenek.widget: istek ana ekran widget'ından mı (source=widget)
 */
function applySanitization(data, isProUser, secenek) {
    if (isProUser) {
        return { ...data, isPro: true };
    }

    // [2026-12-28] SAATLİK DİZİ + ANLIK PRO ALANLARI KAPANDI.
    // Üst düzeydeki basınç/oksijen sıfırlanıyordu ama 24 saatlik dizinin her saatinde
    // skor, basınç, oksijen, akıntı… açık gidiyordu; uygulamada hepsi PRO kilidinin
    // arkasında, yanıtı doğrudan okuyan biri bedava alıyordu.
    //
    // ACİL GERİ DÖNÜŞ: Render'da UCRETSIZ_SIKI_SUZGEC=false → bu kurallar hiç çalışmaz,
    // davranış birebir eskisi olur. Kod göndermek gerekmez. Ayar yoksa süzgeç AÇIK.
    //
    // NEDEN 0 DEĞİL null: 0 geçerli bir ölçümdür ("0 km/h"). 4.5.0, 4.5.1, 4.5.3 ve
    // 5.2.0 kaynağında bu alanların okumaları null korumalı. Alan SİLİNMEZ, dizi
    // uzunluğu DEĞİŞMEZ.
    //
    // Sabitler fonksiyonun İÇİNDE: tools/kontrol-veri-sizintisi.js fonksiyonu tek
    // başına söküp çalıştırıyor.
    const siki = process.env.UCRETSIZ_SIKI_SUZGEC !== 'false';
    // Saatlik dizi BEYAZ LİSTE: motora yeni alan eklenirse kendiliğinden KAPALI başlar.
    const SAATLIK_ACIK = new Set([
        'hourOffset', 'time',              // Fırtına Arkası kartı 0. saatin zamanını okuyor
        'cape', 'capeAlert',               // fırtına güvenlik uyarısı
        'hasActiveFish',                   // var/yok bayrağı, sayı taşımaz
        'cloud', 'visibility', 'windGust'  // bulut/görüş/hamle bu turda dokunulmadı
    ]);
    const GUN_VE_ANLIK_KAPALI = ['chlorophyll', 'thermoclineDepth', 'waterProfile', 'currentDirection',
        'swellDirection', 'swellPeriod'];
    const kapat = (o, alanlar) => { for (const a of alanlar) if (a in o) o[a] = null; };

    const sanitizedForecast = data.forecast ? data.forecast.map(day => {
        const base = { ...day };
        // Teknik metrikleri sıfırla (Temel metrikler açık kalır: temp, airTemp, wave, wind)
        base.oxygen = 0; base.upwelling = 0; base.clarity = 0;
        base.salinity = 0; base.pressure = 0; base.tide = 0;
        base.current = 0; base.swellHeight = 0; base.precipProb = 0;
        base.hourlyScores = [];
        base.activityWindows = null;
        // Anlıkta kapatılan klorofil/termoklin/yönler bugünün gününde de aynen duruyor.
        if (siki) kapat(base, GUN_VE_ANLIK_KAPALI);

        base.fishList = day.fishList.slice(0, 3).map(f => ({
            key: f.key, name: f.name, icon: f.icon, score: f.score, // Balık skorunu göster
            category: f.category, reason: f.reason,
            // [2026-08-22] targetClass beyaz listeye eklendi. PRO kullanıcı bu alanı
            // zaten alıyordu; ücretsiz kullanıcının gövdesi burada YENİDEN KURULDUĞU
            // için alan düşüyordu ve "Yalnızca hedef türler" süzgeci onlarda ölü
            // kalıyordu. Bu bir VERİ SIZINTISI DEĞİL: 'target'/'bycatch' etiketi
            // ücretli bir bilgi değil, listenin nasıl okunacağını söyleyen bir sınıf.
            // Eski APK alanı tanımlamadığı için Gson onu sessizce yok sayar.
            targetClass: f.targetClass,
            triggers: f.triggers ? f.triggers.slice(0, 2) : [],
            hourlyScores: isProUser ? (f.hourlyScores || []) : [],
            bestHour: f.bestHour,
            bestHourScore: -1
        }));
        return base;
    }) : data.forecast;

    const sanitizedInstant = data.instant ? (() => {
        const base = { ...data.instant };
        // Teknik metrikleri sıfırla (Temel metrikler açık kalır: temp, airTemp, wave, wind)
        base.oxygen = 0; base.upwelling = 0; base.clarity = 0;
        base.salinity = 0; base.pressure = 0; base.current = 0;

        if (siki) {
            kapat(base, [...GUN_VE_ANLIK_KAPALI, 'precipProb', 'pressureChange', 'activityWindows']);
            // ⚠ WIDGET İSTİSNASI: ana ekran widget'ında PRO kilidi yok ve null'ı "0.0 m"
            // diye YAZIYOR (WidgetUpdateWorker: optDouble(.., 0)). Seçtiği kutuda sahte
            // "ölü dalga yok" görmesin diye bu İKİ anlık değer widget isteğinde kalır.
            // Yeni APK'da widget kilidi gelince istisna kaldırılmalı.
            if (!(secenek && secenek.widget)) kapat(base, ['tide', 'swellHeight']);
            if ('hourlyScores' in base) base.hourlyScores = [];
            if (Array.isArray(base.pressureSeries)) base.pressureSeries = base.pressureSeries.map(() => null);
            if (Array.isArray(base.hourlyTimeline)) {
                base.hourlyTimeline = base.hourlyTimeline.map(saat => {
                    const o = {};
                    for (const a of Object.keys(saat)) o[a] = SAATLIK_ACIK.has(a) ? saat[a] : null;
                    return o;
                });
            }
        }

        // ┌─ ÖZEL UYARILAR — PRO KAPISI [2026-09-01] ──────────────────────────┐
        // │ SIZINTIYDI. `{ ...data.instant }` bir YÜZEYSEL KOPYA; teknik       │
        // │ metrikler tek tek sıfırlanıyor, fishList kırpılıyor, ama           │
        // │ `ozelUyarilar` süzgeçten hiç geçmiyordu — ücretsiz kullanıcıya     │
        // │ olduğu gibi gidiyordu.                                             │
        // │                                                                    │
        // │ Bu bir gözden kaçma değil, DEĞİŞEN BİR KARARDI: MainActivity'deki  │
        // │ not "Yalnız ETİKET. Kapı değil — özellik ücretsiz kullanıcıda da   │
        // │ çalışıyor" diyor, yani başta bilerek serbestti. Sahibi artık PRO'ya│
        // │ almak istiyor.                                                     │
        // │                                                                    │
        // │ SAHADA GÖRÜNEN: denemesi bitmiş kullanıcı panelleri "görmüyor"     │
        // │ sanıyordu çünkü panel ekranın altında kalıyor; ama skorun          │
        // │ üstündeki uyarı rozetine basınca sayfa oraya kayıyor ve paneller   │
        // │ açılıyordu.                                                        │
        // │                                                                    │
        // │ ⚠ TEHLIKE_ZEMIN DIŞARIDA BIRAKILDI — BİLEREK.                      │
        // │ O bir av avantajı değil, GÜVENLİK uyarısı: sığ kumda trakonyaya    │
        // │ basma riski. Zehirli hayvan uyarısını ödeme duvarının arkasına     │
        // │ koymak yanlış olurdu. Ücretli olan "yemini kim alacak" bilgisi.    │
        // │                                                                    │
        // │ ESKİ İSTEMCİLER GÜVENDE: alan SİLİNMİYOR, SÜZÜLÜYOR. Boş dizi de   │
        // │ null da istemcide aynı yola gidiyor (ozelUyarilariCiz: liste boşsa │
        // │ bölüm GONE + rozet temizlenir). v47 öncesi zaten `ozelUyariKapisi` │
        // │ ile bu alanı hiç almıyor.                                          │
        // └────────────────────────────────────────────────────────────────────┘
        const UCRETSIZ_UYARI_TIPLERI = new Set(['TEHLIKE_ZEMIN']);
        if (Array.isArray(base.ozelUyarilar)) {
            base.ozelUyarilar = base.ozelUyarilar.filter(
                u => u && UCRETSIZ_UYARI_TIPLERI.has(u.tip));
        }

        base.fishList = data.instant.fishList.slice(0, 3).map(f => ({
            key: f.key, name: f.name, icon: f.icon, score: f.score, // Balık skorunu göster
            category: f.category, reason: f.reason,
            // [2026-08-22] targetClass beyaz listeye eklendi. PRO kullanıcı bu alanı
            // zaten alıyordu; ücretsiz kullanıcının gövdesi burada YENİDEN KURULDUĞU
            // için alan düşüyordu ve "Yalnızca hedef türler" süzgeci onlarda ölü
            // kalıyordu. Bu bir VERİ SIZINTISI DEĞİL: 'target'/'bycatch' etiketi
            // ücretli bir bilgi değil, listenin nasıl okunacağını söyleyen bir sınıf.
            // Eski APK alanı tanımlamadığı için Gson onu sessizce yok sayar.
            targetClass: f.targetClass,
            triggers: f.triggers ? f.triggers.slice(0, 2) : [],
            hourlyScores: isProUser ? (f.hourlyScores || []) : [],
            bestHour: f.bestHour,
            bestHourScore: -1
        }));
        return base;
    })() : data.instant;

    return {
        ...data,
        forecast: sanitizedForecast,
        instant: sanitizedInstant,
        isPro: false
    };
}

// [GÜVENLİK] Koordinat geçerlilik kontrolü — sonlu bir sayı mı ve Dünya sınırları
// içinde mi? (lat ∈ [-90,90], lon ∈ [-180,180]). Geçersiz koordinatlar upstream
// API'lere (Open-Meteo / EMODnet) boşuna istek göndermeden ve NaN skor üretmeden
// erkenden reddedilir. Gerçek kullanım (Türkiye kıyıları) daima bu aralıkta olduğu
// için mevcut istemci akışı — analiz, giriş, PRO — hiçbir şekilde etkilenmez.
function isValidLatLon(lat, lon) {
    return isFinite(lat) && isFinite(lon) &&
        lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

app.get('/api/forecast', async (req, res) => {
    try {
        const lang = getLang(req); // i18n dil seçimi — ?lang=en
        const latRaw = parseFloat(req.query.lat);
        const lonRaw = parseFloat(req.query.lon);
        // NaN + aralık kontrolü (eskiden yalnızca isNaN vardı; yanıt biçimi aynı kaldı)
        if (!isValidLatLon(latRaw, lonRaw)) {
            return res.status(400).json({ error: i18n(lang).errors.invalidCoords });
        }
        const lat = latRaw.toFixed(4);
        const lon = lonRaw.toFixed(4);
        const isBoat = req.query.mode === 'boat'; // tekne modu
        const isAutoLoad = req.query.source === 'autoload'; // Sıcak başlangıç isteği

        // [4.9 devamı] TEKRAR DENEMESİ. İstemci yanıtta `dataQuality.satelliteSst:false`
        // görürse aynı noktayı 3/5/10 sn sonra yeniden istiyor (uydu SST arka planda
        // gelmiş olabilir). Bu bir KULLANICI TIKLAMASI DEĞİLDİR:
        //   • günlük kotaya sayılmaz  • son konum olarak yazılmaz
        //   • anonim IP tavanını yemez
        // Sayılsaydı özellik kullanıcıyı kendi analizinin ortasında kilitlerdi:
        // FREE_DAILY_CLICKS = 2 iken 1 analiz + 3 deneme = 4 hak.
        //
        // GERİYE DÖNÜK ETKİ YOK: yayındaki APK `source=retry` göndermiyor, yani
        // hiçbir mevcut kullanıcı bu dala girmez; davranışları birebir aynı kalır.
        const isRetry = req.query.source === 'retry';
        const logUser = req.user ? (req.user.email || req.user.uid) : 'anonim';

        // ── Tekrar denemesi hakkı — bkz. retryHakkiAc / retryHakkiTuket ──
        // Kimlik: giriş yapmışta uid, anonimde IP. IP `req.ip`'ten alınıyor
        // (Express `trust proxy` ile proxy'nin yazdığı gerçek adres); istemcinin
        // gönderdiği ham `X-Forwarded-For` başlığına GÜVENİLMEZ.
        // Hücre: sunucunun kendi ızgarası. İstemci zinciri de aynı hassasiyeti
        // (%.2f) kullandığı ve AYNI koordinatı tekrar istediği için birebir eşleşir.
        const _kimlik = req.user ? ('u_' + req.user.uid) : ('i_' + (req.ip || 'bilinmiyor'));
        const _hucre  = (() => { const g = snapToGrid(lat, lon); return g.gLat + '_' + g.gLon; })();
        // TÜKETİR: retry ise ve hak varsa muaf olur. Bu satır isteğin başında bir
        // kez çalışır; aşağıdaki İKİ koruma da (kota kapısı + anonim IP tavanı)
        // aynı sonucu kullanır, yani tek retry tek hak yer.
        const retryMuaf = isRetry && retryHakkiTuket(_kimlik, _hucre);
        if (isRetry && !retryMuaf) {
            console.log(`[RETRY] [${logUser}] hak YOK (${_hucre}) → normal istek sayılıyor`);
        }

        // [YENİ] Son görülen konumu kaydet — kıyı bildirimi cron'u bunu kullanır.
        // Ateşle-ve-unut; bu satır analiz akışını hiçbir koşulda etkilemez.
        // Oto-yükleme isteklerinde YAZILMIYOR: kullanıcının bilinçli seçimi değil,
        // uygulama açılışında otomatik gelen konumdur.
        // Tekrar denemesinde de yazılmıyor: aynı nokta zaten ilk istekte kaydedildi.
        if (req.user && !isAutoLoad && !isRetry) kaydetSonKonum(req.user.uid, latRaw, lonRaw);

        const now = new Date();
        const clickHour = now.getHours();
        const currentMonth = now.getMonth();

        // AutoLoad isteğini logla — click sayacı istemci tarafında zaten atlanıyor
        if (isAutoLoad) {
            console.log(`[FORECAST] [${logUser}] 🌍 OTO-YÜKLEME TALEBİ BAŞLADI (lat:${lat}, lon:${lon})`);
        } else if (isRetry) {
            console.log(`[FORECAST] [${logUser}] 🔄 TEKRAR DENEMESİ (lat:${lat}, lon:${lon}) — kotaya sayılmıyor`);
        } else {
            console.log(`[FORECAST] [${logUser}] 🌍 YENİ ANALİZ TALEBİ BAŞLADI (lat:${lat}, lon:${lon})`);
        }

        // ── [KOTA] Günlük analiz limiti — sunucu tarafı zorlaması ────────────
        // Daha önce bu endpoint hiçbir kota kontrolü yapmıyordu: limit yalnızca
        // istemcideki SharedPreferences'ta tutuluyordu (uygulama verisi silinince
        // sıfırlanıyordu). /api/use-click sayacı vardı ama Android istemci onu
        // hiç çağırmıyor, dolayısıyla clickUsage koleksiyonu hiç dolmuyordu.
        // Mantık /api/fish-search'teki (bkz. FREE_DAILY_CLICKS kontrolü) ile aynı.
        //
        // Kapsam bilinçli olarak dar tutuldu:
        //   • Yalnızca GİRİŞ YAPMIŞ kullanıcılar sayılır (anonim akış değişmedi)
        //   • PRO ve deneme (grace) süresindekiler muaf
        //   • autoload (sıcak başlangıç) sayılmaz — kullanıcı tıklaması değil
        //   • retry (4.9 tekrar denemesi) sayılmaz — aynı gerekçe, bkz. isRetry
        //   • db yoksa AÇIK KALIR (altyapı hatası kullanıcıyı kilitlemesin)
        // [2026-08-23] `!isRetry` → `!retryMuaf`. Fark: retry artık kendiliğinden
        // muaf DEĞİL, yalnız sunucunun açtığı hakkı tükettiyse muaf. Hak yoksa
        // koşul true olur ve istek normal tıklama gibi sayılır.
        // PRO/deneme kullanıcıları bu kapıya zaten hiç girmiyor (aşağıdaki iki
        // olumsuzlama) — onlar için değişen tek şey yok.
        if (req.user && !req.isPremium && !req.isGracePeriod && !isAutoLoad && !retryMuaf && db) {
            try {
                const uid = req.user.uid;
                const today = new Date().toISOString().split('T')[0];
                const usageRef = db.collection('clickUsage').doc(`${uid}_${today}`);
                const usageDoc = await usageRef.get();
                const used = usageDoc.exists ? (usageDoc.data().count || 0) : 0;

                // Tavan = normal kota + reklam ödülü payı (bkz. AD_REWARD_HEADROOM).
                const dailyCeiling = FREE_DAILY_CLICKS + AD_REWARD_HEADROOM;
                if (used >= dailyCeiling) {
                    console.log(`[KOTA] [${logUser}] ⛔ Günlük limit doldu (${used}/${dailyCeiling})`);
                    // İstemci 403'ü zaten paywall açarak karşılıyor.
                    return res.status(403).json({
                        message: i18n(lang).errors.limitExceeded,
                        limit: dailyCeiling,
                        used
                    });
                }
                if (used >= FREE_DAILY_CLICKS) {
                    // Normal kotanın üstündeki tek hak — istemcide reklam izlenmiş
                    // olmalı, çünkü istemci kapısı da 2'de duruyor. Kullanımı
                    // görebilmek ve payın işe yarayıp yaramadığını ölçmek için loglanır.
                    console.log(`[KOTA] [${logUser}] 🎬 reklam ödülü hakkı kullanıldı (${used + 1}/${dailyCeiling})`);
                }

                await usageRef.set({
                    count: admin.firestore.FieldValue.increment(1),
                    date: today,
                    uid,
                    updatedAt: Date.now()
                }, { merge: true });
            } catch (quotaErr) {
                // Kota altyapısı patlarsa isteği reddetme — sadece logla.
                console.error('[FORECAST] Kota kontrolü hatası:', quotaErr.message);
            }
        }

        // Izgara snap — 0.01° ≈ 1.1km hücre, derinlik hassasiyeti artırıldı
        const { gLat, gLon } = snapToGrid(lat, lon);
        const cacheKey = analizAnahtari(gLat, gLon, clickHour, lang);
        const cachedData = cache.get(cacheKey);

        // [GÜVENLİK - Y1] anonFree yalnızca GERÇEKTEN anonim (giriş yapmamış) istemcide
        // geçerlidir — anonim ilk-deneme akışı aynen korunur. Eski hali: giriş yapmış
        // ücretsiz/süresi dolmuş bir kullanıcı da &anonFree=true ekleyerek sanitizasyonu
        // atlayıp tam PRO verisi alabiliyordu; o açık kapatıldı.
        //
        // [GÜVENLİK - Y2] anonFree artık sınırsız değil, IP başına günlük tavana bağlı
        // (bkz. ANON_FREE_IP_DAILY_MAX tanımı). GERİYE DÖNÜK ETKİ YOK: aşağıdaki blok
        // `!req.user` koşuluna bağlı, yani PRO abone / 14 gün denemesi süren / süresi
        // dolmuş — giriş yapmış HİÇBİR kullanıcı bu bloğa girmez, davranışları birebir
        // aynı kalır. Tavana takılan da hata almaz, yalnızca ücretsiz seviye veri alır.
        let anonFreeGranted = false;
        if (!req.user && req.query.anonFree === 'true') {
            const fwd = req.headers['x-forwarded-for'];


            // ── [2026-08-23] GERÇEK İSTEMCİ ADRESİ — ÖLÇÜLEREK BULUNDU ──────
            // Canlı logdan çıkan zincir yapısı (üç ayrı istekte aynı):
            //
            //   xff = "5.5.5.5, 6.6.6.6, 151.250.74.93, 172.71.144.81"
            //          └─ saldırganın eklediği ─┘  └gerçek┘  └Cloudflare┘
            //
            // Mimari: istemci → Cloudflare → Render. Cloudflare zincire gerçek
            // istemciyi yazıyor, Render de kendi gördüğü karşı ucu (Cloudflare
            // çıkışını) SONA ekliyor. Yani doğru değer SONDAN İKİNCİ.
            //
            // Saldırgan zincire yalnız SOLDAN ekleyebilir; sağ taraftaki iki
            // girdiyi ne silebilir ne değiştirebilir. Bu yüzden sağdan sayarak
            // bulunan bu değer taklit edilemez — eski kod tam tersini, en soldaki
            // (yani saldırganın yazdığı) değeri okuyordu.
            //
            // NEDEN req.ip DEĞİL: `trust proxy` 1 olduğu için req.ip en sağdaki
            // Cloudflare çıkışını veriyor ve o adres HER İSTEKTE DEĞİŞİYOR
            // (172.71.144.81 · 172.71.247.128 · 172.68.195.178). req.ip denendi ve
            // tavanı tamamen devre dışı bıraktı; bu satır o hatanın kaydıdır.
            //
            // `cf-connecting-ip` öncelikli: Cloudflare bu başlığı istemcininkini
            // EZEREK yazar, dolayısıyla zincir sayımından da sağlamdır.
            //
            // ARTIK RİSK: Render'ın *.onrender.com adresi Cloudflare'i atlayarak
            // doğrudan çağrılırsa zincir kısalır ve sondan ikinci saldırganın
            // değeri olabilir. Kapatmak için Cloudflare IP aralığı doğrulaması
            // gerekir — ayrı iş, ACIKLAR dosyasına yazıldı.
            const _cfIp = req.headers['cf-connecting-ip'];
            const _zincir = (typeof fwd === 'string' && fwd.length)
                ? fwd.split(',').map(s => s.trim()).filter(Boolean)
                : [];
            const ip = (typeof _cfIp === 'string' && _cfIp.trim())
                ? _cfIp.trim()
                : (_zincir.length >= 2 ? _zincir[_zincir.length - 2]
                  : _zincir.length === 1 ? _zincir[0]
                  : (req.ip || 'unknown'));
            if (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1') {
                // localhost muaf — iç cron çağrıları kotayı yemesin (aynı gerekçe: limiter [D3])
                anonFreeGranted = true;
            } else {
                const key = `af_${ip}_${new Date().toISOString().slice(0, 10)}`;
                const used = anonFreeIpCache.get(key) || 0;
                if (used < ANON_FREE_IP_DAILY_MAX) {
                    // Tekrar denemesi tavanı TÜKETMEZ — hakkı ilk istek zaten ödedi.
                    // Sayılsaydı tek analiz 4 hak yer, 30'luk tavan 7 analize düşerdi.
                    //
                    // [2026-08-23] `!isRetry` → `!retryMuaf`. ASIL AÇIK BURADAYDI:
                    // `?anonFree=true&source=retry` ile sayaç hiç artmıyor, `used`
                    // sonsuza kadar 0'da kalıyor ve tavan hiç dolmuyordu — hesapsız
                    // biri sınırsız tam PRO verisi çekebiliyordu. Artık yalnız
                    // sunucunun açtığı hakkı tüketen retry bedava.
                    if (!retryMuaf) anonFreeIpCache.set(key, used + 1);
                    anonFreeGranted = true;
                } else {
                    console.log(`[ANON-FREE] ⚠️ ${ip} günlük tavanı aştı (${used}/${ANON_FREE_IP_DAILY_MAX}) → sanitize edilmiş veri`);
                }
            }
        }
        const isProUser = req.isPremium || req.isGracePeriod || anonFreeGranted;
        // Uzun balık listesi sürüm kapısı — bkz. listeyiSurumeGoreKes.
        // Tek yerde okunup dört gönderim noktasına da uygulanıyor.
        const _istemciSurum = istemciSurumKodu(req);

        /**
         * TEK GÖNDERİM YOLU — dört çıkışın dördü de buradan geçer:
         * taze yanıt · önbellek isabeti · taze derinlikli birleştirme · bayat veri.
         *
         * NEDEN SARMALAYICI: hakkın açılması yalnız bir yola konsaydı, önbellekten
         * dönen yanıtta hak açılmaz, istemcinin 3 denemesi kotadan düşer ve
         * ücretsiz kullanıcının günlük 2 hakkı 1'e inerdi. Aynı hata sınıfı uzun
         * liste kapısında da vardı; orada da dört yol birden bağlanmıştı.
         *
         * Hak YALNIZ retry OLMAYAN isteklerde açılır — retry'ın kendi yanıtı yeni
         * hak doğurursa zincir hiç bitmez.
         */
        const _gonder = (data) => {
            if (!isRetry) retryHakkiAc(_kimlik, _hucre, data);
            const cikti = yerelAdEkle(applySanitization(
                guvenKapisi(veriKaynagiKapisi(saatNedenKapisi(ruzgarKalkaniKapisi(ozelUyariKapisi(listeyiSurumeGoreKes(data, _istemciSurum), _istemciSurum), _istemciSurum), _istemciSurum), _istemciSurum), _istemciSurum),
                isProUser, { widget: req.query.source === 'widget' }), lat, lon, k => SPECIES_DB[k]?.scientificName);
            // [2026-08-24] DENEME DURUMU ARTIK İSTEMCİYE BİLDİRİLİYOR.
            //
            // SORUN: deneme kullanıcısı `isPro:true` alıyordu (6064: isProUser =
            // isPremium || isGracePeriod || anonFree) ama DENEMEDE OLDUĞU bilgisi bu
            // uçta hiç gönderilmiyordu — yalnız /api/subscription-status gönderiyordu.
            // İstemci gerçek aboneyi denemeliden ayırt edemediği için menüdeki
            // "PRO'ya Yükselt" düğmesini İKİSİNDE DE gizliyordu.
            //
            // SONUÇ: denemedeki kullanıcının satın almak için görünür hiçbir yolu
            // yoktu. Koddaki 16 paywall girişinin 14'ü özellik kapısı (denemede
            // erişim zaten var, hiç tetiklenmiyor), biri anonim duvarı, biri de
            // gizlenen bu düğme. Geriye yalnız menüdeki "N/7 GÜN KALDI" rozeti
            // kalıyordu ve o bir durum etiketi gibi görünüyor, düğme gibi değil.
            // Satın alma isteğinin en yüksek olduğu an, teklifin hiç görünmediği andı.
            //
            // ESKİ İSTEMCİLER ETKİLENMEZ — üç sebeple:
            //   1) Gson bilinmeyen alanı sessizce yok sayar.
            //   2) 4.4.0'ın ForecastResponse modeli bu iki alanı ZATEN tanımlıyor.
            //   3) İstemcideki her `isGracePeriod` okuması `isPro` ile OR'lu; deneme
            //      kullanıcısı zaten isPro:true aldığı için sonuç değişmiyor
            //      (true||false → true||true). Davranış farkı YOK.
            cikti.isGracePeriod = req.isGracePeriod === true;
            cikti.graceDaysLeft = (typeof req.graceDaysLeft === 'number') ? req.graceDaysLeft : null;
            // [2026-10-24] Kişiye özel hediye — yeni APK menüde "Hediye · N gün"
            // yazar ve başlayınca/bitince kullanıcıya söyler. YALNIZ v52+ (sıra
            // kuralı); abonelik/deneme alanlarına DOKUNULMAZ.
            if (istemciYeter(_istemciSurum, KALKAN_MIN_SURUM)) {
                cikti.isGift = req.isGift === true;
                cikti.giftEndsAt = (typeof req.giftEndsAt === 'number') ? req.giftEndsAt : null;
            }
            return cikti;
        };

        // Hücre kaydı varsa: nokta aynı derinlikteyse kayıt gider, değilse analiz bu nokta için
        // yeniden hesaplanır (bkz. hucreKaydiGecerli). Derinlik, analizin kendi fonksiyonundan
        // okunur (nokta başına önbellekli; Hazar ve Avrupa dışı da doğru kaynaktan gelir).
        if (cachedData) {
            const tazeHam = await fetchBathymetry(lat, lon, 4500).catch(() => null);
            if (hucreKaydiGecerli(cachedData, tazeHam, denizMi(lat, lon)) && hucreDipiAyni(cachedData, lat, lon, tazeHam)) {
                if (!cachedData.isLand && cachedData.depth && typeof tazeHam === 'number' && tazeHam < 0) {
                    return res.json(_gonder({ ...cachedData, depth: { ...cachedData.depth, avg: Math.abs(tazeHam) } }));
                }
                return res.json(_gonder(cachedData));
            }
            console.log(`[HÜCRE] [${logUser}] derinlik ya da dip farklı (kayıt ${cachedData.depth?.avg ?? 'yok'} m ${cachedData.substrate || '-'}, nokta ${typeof tazeHam === 'number' ? Math.abs(tazeHam).toFixed(1) : 'yok'} m) → yeniden hesaplanıyor`);
        }

        // ── OFFLİNE KONUM ANALİZİ ─────────────────────────────────────────
        // API'lere gitmeden önce şehir sınırı kontrolü
        const offlineAnalysis = analyzeLocationOffline(lat, lon);
        req._story = { status: offlineAnalysis.status, city: offlineAnalysis.city }; // log hikâyesi
        console.log(`[OFFLINE] [${logUser}] Durum: ${offlineAnalysis.status}${offlineAnalysis.city ? ' (' + offlineAnalysis.city + ')' : ''}`);

        // ── GÖL KAPISI (§7.3) ────────────────────────────────────────────
        // INLAND reddinin ÖNÜNDE ve kıyı snap'inin ÖNÜNDE. Böylece hem iç
        // bölgedeki (bugün reddedilen) hem kıyı ilindeki (bugün denize
        // kaydırılan) göller yakalanır — §1.1 karar 3.
        // SEA atlanır: göl poligonları kara içinde, deniz noktası göle düşemez.
        if (offlineAnalysis.status !== 'SEA') {
            const _gol = golBul(lat, lon);
            if (_gol) {
                console.log(`[GÖL] [${logUser}] ${_gol.properties.name || 'isimsiz'} (${_gol.properties.type}, ${_gol.properties.areaKm2} km²)`);
                return res.json(golYanitiKur(_gol, lang));
            }
        }

        if (offlineAnalysis.status === 'INLAND') {
            // [2026-08-16] İç bölge: deniz verisi yok ama HAVA verisi var.
            // Eskiden sıfır API ile boş dönüyordu; istemci de boş yanıtta
            // metrik kutularına dokunmadığı için bir ÖNCEKİ analizin havası
            // ekranda kalıyordu. Gerekçe ve sahadaki örnek: icBolgeYaniti().
            //
            // AYRI ÖNBELLEK ANAHTARI kullanılıyor: deniz yolunun anahtarına
            // yazsaydık, sonraki istek yukarıdaki cache-hit dalına düşer ve
            // iç bölge noktası için EMODnet derinlik çağrısı yapardı.
            // Önbellek anahtarı SÜRÜM KAPISINI de içerir: eski ve yeni istemciler
            // farklı yanıt alıyor, aynı kutuya konamaz. Konsaydı, yeni bir istemcinin
            // doldurduğu önbellek eski bir istemciye servis edilir ve onu çökertirdi.
            const icSurum = istemciSurumKodu(req);
            const icBayrak = process.env.INLAND_HAVA === 'true';
            const icSurumYeter = istemciYeter(icSurum, INLAND_HAVA_MIN_SURUM);
            const icKapi = (icBayrak && icSurumYeter) ? 'hava' : 'bos';
            // [2026-08-16] Kapı kararı loglanıyor. Sahada hava verisi gelmiyordu
            // ve sebebin bayrak mı sürüm mü olduğu logdan anlaşılmıyordu; süreyi
            // (35 ms) görüp "çağrı yapılmamış" diye çıkarım yapmak zorunda kaldık.
            // Ham başlık da yazılıyor: istemci hiç göndermiyor mu, yoksa
            // gönderip de ayrıştırılamıyor mu — ikisi çok farklı sorunlar.
            console.log(`[INLAND] [${logUser}] kapı=${icKapi}`
                      + ` bayrak=${icBayrak ? 'acik' : 'KAPALI'}`
                      + ` surum=${icSurum === null ? 'YOK' : icSurum}(>=${INLAND_HAVA_MIN_SURUM}? ${icSurumYeter ? 'evet' : 'HAYIR'})`
                      + ` baslik=${JSON.stringify(req.headers['x-app-version'] || null)}`);
            const icKey = `inland_v2_${icKapi}_${gLat}_${gLon}_h${clickHour}_${lang}`;   // [2026-12-28] dil ayrı
            let icYanit = cache.get(icKey);
            if (!icYanit) {
                icYanit = await icBolgeYaniti(lat, lon, gLat, gLon, lang,
                                              offlineAnalysis.city, logUser, icSurum);
                cache.set(icKey, icYanit);
            }
            return res.json(icYanit);
        }
        // SEA → EMODnet çağrısı atlanmaz (derinlik bilgisi lazım)
        // COASTAL_LAND → mevcut snap sistemi devreye girer (EMODnet ile doğrulama)
        // INLAND → zaten yukarıda early exit yaptı, buraya gelmez
        const skipBathymetry = false; // Derinlik bilgisi her zaman gösterilmeli
        // ──────────────────────────────────────────────────────────────────

        const regionName = getRegion(lat, lon);
        const salinity = getSalinity(regionName, lat, lon);

        const weatherUrl = omKey(`https://${OM_HOST}/v1/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_max,wind_speed_10m_max,wind_direction_10m_dominant&hourly=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure,cloud_cover,precipitation,precipitation_probability,weather_code,visibility,uv_index,cape&past_days=1&timezone=auto`);
        const weatherUrlFallback = omKey(`https://${OM_HOST}/v1/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_max,wind_speed_10m_max,wind_direction_10m_dominant&hourly=temperature_2m,wind_speed_10m,wind_direction_10m,surface_pressure,cloud_cover,precipitation,uv_index,cape,wind_gusts_10m,precipitation_probability,weather_code,visibility&past_days=1&timezone=auto`);
        const marineUrl = omKey(`https://${OM_MARINE_HOST}/v1/marine?latitude=${lat}&longitude=${lon}&daily=wave_height_max&hourly=sea_level_height_msl,wave_height,wave_period,wave_direction,wind_wave_height,swell_wave_height,swell_wave_period,swell_wave_direction,ocean_current_velocity,ocean_current_direction,sea_surface_temperature&past_days=7&timezone=auto`);
        const marineUrlFallback = omKey(`https://${OM_MARINE_HOST}/v1/marine?latitude=${lat}&longitude=${lon}&daily=wave_height_max&hourly=sea_level_height_msl,wave_height,sea_surface_temperature,ocean_current_velocity,ocean_current_direction,wave_period,wave_direction,wind_wave_height,swell_wave_height,swell_wave_period,swell_wave_direction&past_days=7&timezone=auto`);

        // EMODnet Bathymetry API - Derinlik verisi (SEA ise atlanır)
        const bathymetryUrl = `https://rest.emodnet-bathymetry.eu/depth_sample?geom=POINT(${lon} ${lat})`;

        // Paralel fetch — hata durumunda fallback URL'ye düş
        // [CRON CACHE] — background cron daha önce çektiyse direk kullan, API'ye gitme
        // [DEDUP]      — aynı koordinata eş zamanlı N istek gelirse tek OM çağrısı açılır
        // [PERF]       — Klorofil + SST de paralel başlatılıyor (eskiden sıralıydı → +3-12s gecikme)
        const chlCacheKeyPre = `plankton_${parseFloat(lat).toFixed(1)}_${parseFloat(lon).toFixed(1)}`;
        // Önce RAM Önbelleğine Bak (Fatura Tasarrufu)
        let chlFromCache = planktonMemoryCache.get(chlCacheKeyPre);
        if (!chlFromCache) {
            const chlCachedPre = db ? await db.collection('planktonCache').doc(chlCacheKeyPre).get().catch(() => null) : null;
            if (chlCachedPre?.exists && (Date.now() - chlCachedPre.data().savedAt < 6 * 60 * 60 * 1000)) {
                chlFromCache = chlCachedPre.data().result;
                planktonMemoryCache.set(chlCacheKeyPre, chlFromCache); // RAM'e kaydet
            }
        }

        // [2026-11-01] Ham hava önbelleği gece yarısını geçtiyse saatlik indeks 48 olur; günlük
        // indeksler sabit kaldığı için 7. gün dizinin dışına taşıp 0 °C, %0 bulutla puanlanıyordu.
        // Taze yanıtta bugün her zaman 24. indekstedir (past_days=1). Değilse yeniden çekilir.
        // Eski kayıt yalnız API yanıt vermezse yedek olarak kullanılır (aşağıda).
        const _hamHava = cache.get(`raw_weather_${gLat}_${gLon}`);
        const _hamHavaBugunun = !!_hamHava && findTodayIndex(_hamHava.hourly?.time, _hamHava.utc_offset_seconds) === 24;

        // ?akis=1 yoksa izle() sözü olduğu gibi geri verir. Klorofil PRO değeridir: ücretsiz istemciye olayı da gitmez.
        const izle = akisKur(req, res);
        let [weather, marine, bathymetryRaw, chlorophyllDataPre, sstSatPre, substrateData, modelYayilim] = await Promise.all([
            izle('hava', _hamHavaBugunun
                ? Promise.resolve(_hamHava)
                : deduplicatedFetch(`w_${gLat}_${gLon}`, () => queuedFetch(weatherUrl))),
            izle('deniz', cache.get(`raw_marine_${gLat}_${gLon}`)
                ? Promise.resolve(cache.get(`raw_marine_${gLat}_${gLon}`))
                : deduplicatedFetch(`m_${gLat}_${gLon}`, () => queuedFetch(marineUrl))),
            izle('derinlik', skipBathymetry ? Promise.resolve(null) : fetchBathymetry(lat, lon, 4500).catch(() => null)),
            izle('klorofil', chlFromCache ? Promise.resolve(chlFromCache)
                : cache.get(`plankton_yok_${gLat}_${gLon}`) ? Promise.resolve(null)   // [2026-12-28] bkz. aşağı
                : fetchChlorophyll(lat, lon).catch(() => null), d => klorofilOlayi(d, isProUser)),
            fetchSatelliteSST(lat, lon, logUser).catch(() => null),
            fetchSubstrate(lat, lon, false, logUser).catch(() => null),
            izle('modeller', fetchModelYayilimi(parseFloat(lat), parseFloat(lon)).catch(() => null))   // [2026-10-25] tahmin güveni
        ]);

        // Fallback: gelişmiş URL başarısızsa basit URL dene
        // 429 backoff aktifse fallback da deneme — aynı sunucuya ikinci istek boşuna
        if (!weather || weather.error) {
            if (cache && cache.get(_OM_BACKOFF_KEY)) {
                console.log('[FALLBACK] Weather backoff aktif, fallback atlanıyor');
            } else {
                console.log('[FALLBACK] Weather enhanced failed, trying basic URL');
                weather = await queuedFetch(weatherUrlFallback);
            }
        }
        if ((!weather || weather.error) && _hamHava) weather = _hamHava;
        if (!marine || marine.error) {
            if (cache && cache.get(_OM_BACKOFF_KEY)) {
                console.log('[FALLBACK] Marine backoff aktif, fallback atlanıyor');
            } else {
                console.log('[FALLBACK] Marine enhanced failed, trying basic URL');
                marine = await queuedFetch(marineUrlFallback);
            }
        }

        // Weather kesin gerekli — yoksa önce eski cache dene, o da yoksa 503
        if (!weather) {
            const isBackoff = cache && cache.get(_OM_BACKOFF_KEY);
            // Aynı grid noktası için önceki saatlerden kalmış forecast var mı?
            // [DÜZELTME 2026-08-16] Eskiden döngü h=0'dan başlıyor ve İLK bulduğunu
            // alıyordu — yani saate göre değil, ANAHTAR SIRASINA göre. Saat 19:00'da
            // önbellekte h=17, h=18, h=19 varken h=17'yi (en eskisini) döndürüyordu.
            // Artık TIKLANAN SAATTEN GERİYE doğru taranıyor: en taze kayıt kazanır.
            //
            // Yalnız geriye bakılıyor, ileriye değil: kayıt, tıklamanın olduğu saatin
            // verisidir; gelecek saatin kaydı ancak dünden kalmış olabilirdi ve
            // önbellek ömrü 3 saat olduğu için öyle bir kayıt zaten yaşayamaz.
            let staleData = null;
            let staleSaat = null;
            for (let geri = 0; geri < 24; geri++) {
                const h = (clickHour - geri + 24) % 24;
                const bulunan = analizHerhangiDilde(gLat, gLon, h, lang);   // önce aynı dil
                if (bulunan) { staleData = bulunan; staleSaat = h; break; }
            }
            if (staleData) {
                const yas = (clickHour - staleSaat + 24) % 24;
                console.log(`[BACKOFF] Eski cache verisi döndürülüyor: ${gLat},${gLon}`
                          + ` — ${staleSaat}:00 kaydı (${yas} saat önce)`);
                // [GÜVENLİK - Y3] Bayat veri de sanitizasyondan geçer — eskiden bu yol
                // ücretsiz kullanıcıya tam PRO verisi sızdırıyordu.
                //
                // _staleHour: istemci "hangi saatin verisi" olduğunu kullanıcıya
                // gösterebilsin diye. Eskiden yalnız _stale vardı ve istemci onu hiç
                // kullanmıyordu; kullanıcı saatler öncesinin verisini "ŞİMDİ" sanıyordu.
                return res.json({
                    ..._gonder(staleData),
                    _stale: true,
                    _staleHour: staleSaat,
                    _staleAgeHours: yas
                });
            }
            const errMsg = isBackoff
                ? i18n(lang).errors.apiBusy
                : i18n(lang).errors.fetchError;
            return res.status(503).json({ error: 'API_UNAVAILABLE', message: errMsg, backoff: !!isBackoff });
        }
        if (!marine) {
            console.log('[FALLBACK] Marine API failed, using default marine values');
            const hourCount = 24 * 9; // past_days=7 + 2 gün
            marine = {
                utc_offset_seconds: weather.utc_offset_seconds || 10800,
                hourly: {
                    time: weather.hourly?.time || [],
                    wave_height: new Array(hourCount).fill(0.3),
                    wave_period: new Array(hourCount).fill(6),
                    swell_wave_height: new Array(hourCount).fill(0.2),
                    sea_surface_temperature: new Array(hourCount).fill(
                        getDefaultWaterTemp(regionName, currentMonth, lat)
                    )
                },
                daily: {
                    wave_height_max: new Array(9).fill(0.3)
                }
            };
        }

        // Klorofil + SST — artık yukarıda paralel Promise.all içinde çekildi
        let chlorophyllData = chlorophyllDataPre || null;
        if (chlorophyllData && !chlFromCache) {
            // Yeni çekildi — RAM'e yaz; Firestore varsa oraya da (fire-and-forget).
            // [2026-12-28] RAM yazımı db'ye bağlı değil: canlıda db hep var (davranış aynı);
            // db'siz yerel sunucuda her istek klorofili yeniden çekiyordu ve dış istek
            // ölçümünü bozuyordu (analiz önbelleği dile göre ayrılınca fark edildi).
            const chlCacheKey = `plankton_${parseFloat(lat).toFixed(1)}_${parseFloat(lon).toFixed(1)}`;
            if (db) db.collection('planktonCache').doc(chlCacheKey)
                .set({ result: chlorophyllData, savedAt: Date.now() }).catch(() => { });
            planktonMemoryCache.set(chlCacheKey, chlorophyllData); // RAM'e de yaz
        }
        // [2026-12-28] Boş klorofil sonucu da hücre başına 3 saat hatırlanır. Eskiden hücrenin
        // bütün yanıtı 3 saat saklandığı için boş sonuç zaten tekrar sorulmuyordu; analiz önbelleği
        // dile göre ayrılınca ikinci dil (kara/bulutlu noktada) NOAA + Copernicus'a ~20 istek
        // daha atıyordu. Aynı hücre, aynı süre → davranış eskisinin karşılığı.
        if (!chlorophyllData && !chlFromCache) cache.set(`plankton_yok_${gLat}_${gLon}`, true, 10800);
        const chlorophyll = chlorophyllData?.chlorophyll ?? null;

        // SST — paralel fetch sonucu (sstSatPre)
        // ─────────────────────────────────────────────────────────────────────
        let depthData = { avg: null, min: null, max: null };
        // bathymetryRaw zaten yukarıda Promise.all ile sayı olarak alındı
        if (bathymetryRaw !== null) {
            const depthValue = Math.abs(bathymetryRaw);
            depthData = {
                avg: depthValue,
                min: depthValue,
                max: depthValue
            };
        }
        // [KIYI-YAPI] dokunulan noktaya göre (snap'ten ÖNCE) — bkz. kiyiYapiDuzeltmesi.
        const kiyiDuz = kiyiYapiDuzeltmesi(lat, lon, bathymetryRaw);
        if (kiyiDuz) console.log(`[KIYI-YAPI] [${logUser}] ${kiyiDuz.tur} ${kiyiDuz.mesafeM} m · EMODnet ${bathymetryRaw === null ? 'yok' : (bathymetryRaw >= 0 ? 'KARA' : Math.abs(bathymetryRaw).toFixed(1) + ' m')} · ${kiyiDuz.uygulandi ? 'puanlama ' + KIYI_YAPI_TAHMINI_DERINLIK + ' m' + (kiyiDuz.dip ? ' + dip ' + kiyiDuz.dip : '') : 'ölçüm makul, dokunulmadı'} · (${(+lat).toFixed(4)},${(+lon).toFixed(4)})`);

        // === GELİŞMİŞ KARA TESPİTİ ===
        // 1. Marine API dalga verisi kontrolü (uzak iç bölgeler)
        // 2. Batimetri kontrolü (kıyıya yakın kara noktaları)
        let isLand = false;
        let landReason = '';
        let elevationM = null;   // kara ise rakım (m). Derinlik DEĞİLDİR — ayrı alanda gider.
        // [2026-12-29] Dolu ise "kara" sonucu bağlantı hatasından çıkmış olabilir → saklanmaz.
        // Eskiden 3 saat saklanıyordu: kıyıdaki bir favori o hücrede herkese "kara" görünüyordu.
        let karaGeciciNeden = null;

        if (!marine.hourly || !marine.hourly.wave_height) {
            isLand = true;
            landReason = 'Deniz verisi alınamadı';
            karaGeciciNeden = 'deniz verisi alınamadı';
        } else {
            const waveData = marine.hourly.wave_height.slice(0, 48);
            const validWaves = waveData.filter(v => v !== null && v !== undefined);
            if (validWaves.length === 0 || validWaves.every(v => v === 0)) {
                isLand = true;
                landReason = 'Dalga verisi yok — iç bölge';
            }
        }

        // OpenStreetMap'e göre deniz ama dalga modeli burayı kara sayıyor (kapalı körfez, liman):
        // en yakın dalga verisi alınır. Uzaklığı yanıttaki gridDistanceKm'de görünür.
        const osmDeniz = denizMi(lat, lon) === true;
        if (isLand && osmDeniz && !karaGeciciNeden) {
            const _y = await yakinDenizVerisi(lat, lon, 7);
            if (_y.marine) {
                console.log(`[OSM-DENİZ] [${logUser}] dalga verisi ${_y.km.toFixed(1)} km ötedeki denizden alındı`);
                marine = _y.marine;
                isLand = false;
                landReason = '';
            } else if (_y.hata) karaGeciciNeden = 'yakındaki denizin verisi alınamadı';
        }

        // Batimetri ile hassas kara tespiti
        // bathymetryRaw: negatif = deniz tabanı (derinlik), pozitif = kara (yükseklik), null = belirsiz
        // Çok sığ eşiği: 0.5m ve altı = kara veya sığ uyarısı
        const SHALLOW_THRESHOLD = 0.5;

        if (!isLand && bathymetryRaw !== null) {
            if (bathymetryRaw > 0) {
                // Pozitif = deniz seviyesinin üstünde = KESİN KARA
                isLand = true;
                landReason = 'CERTAIN_LAND'; // frontend'e sinyal
                // [DÜZELTME 2026-08-08] Yukarıda depthData = Math.abs(bathymetryRaw) yapılmıştı.
                // Pozitif değer DERİNLİK DEĞİL, KARA RAKIMIDIR; abs() onu sahte bir derinliğe
                // çeviriyordu. Canlı log'da kanıtı: Muğla'da "⬇ 813.2 m", Samsun'da "120 m",
                // Sakarya'da "32 m" — üçü de o noktaların gerçek rakımı. Bu sayı response'ta
                // depth alanıyla istemciye de gidiyordu; kullanıcıya karada "derinlik" göstermek
                // uydurma bilgidir. Rakımı ayrı ve doğru adıyla veriyoruz.
                // Kıyı snap'i başarılı olursa aşağıda gerçek deniz derinliğiyle doldurulur.
                // Hazar ızgarası rakım taşımaz, yalnız "kara" der → ne rakım ne derinlik uydurulur.
                if (hazarDerinlik(lat, lon) === undefined) elevationM = +bathymetryRaw.toFixed(1);
                else depthData = { avg: null, min: null, max: null };
                // depthData'nın KENDİSİ bilerek ellenmiyor — raporlanan değer elevationM'e
                // taşındı, hesap yolundaki depthData aynen bırakıldı.
                // [4.8 — 2026-08-11] Buradaki eski not "instant bloğu isLand ile korunmuyor,
                // karada da skor üretiyor" diyordu; ARTIK KORUNUYOR (bkz. instant tür
                // döngüsündeki 'if (isLand) break'). Karada instant.fishList boş, score 0.
                // depthData'ya hâlâ dokunulmuyor çünkü onu okuyan skor yolu karada zaten
                // çalışmıyor; deniz tarafında tek bir sayı bile oynamasın diye bırakıldı.
            } else if (Math.abs(bathymetryRaw) <= SHALLOW_THRESHOLD) {
                // Çok sığ ama veri var — sığ uyarısı ver ama analizi engelleme
                // isLand = false kalır, sadece landReason set edilir
                landReason = 'SHALLOW'; // frontend'e sinyal
            }
            // bathymetryRaw <= -0.5 = normal deniz
        }

        if (isLand) {
            console.log(`[LAND] [${logUser}] lat:${lat} lon:${lon} reason:${landReason} bathyRaw:${bathymetryRaw}`);
        }

        // ── KIYI SNAP ─────────────────────────────────────────────────────────
        // CERTAIN_LAND: bathymetri pozitif = kıyı taşı / kıyı şeridi.
        // En yakın deniz noktası aranır (max ~1200m). Bulunursa:
        //   • Sadece marine verisi snap noktasından çekilir (weather aynı kalır)
        //   • isLand false yapılır → normal balık skoru üretilir
        //   • snapInfo response'a eklenir → frontend "Xm açığın verisi" yazar
        //
        // 'Dalga verisi yok — iç bölge': snap denenmez (gerçek iç bölge, deniz uzakta).
        // ─────────────────────────────────────────────────────────────────────
        let snapInfo = null;
        if (isLand && landReason === 'CERTAIN_LAND') {
            try {
                // [2026-12-28] Sonuç hücre başına 3 saat saklanır: analiz önbelleği dile
                // göre ayrıldığı için aynı hücreye ikinci dilde gelen istek kaydırmayı
                // (EMODnet taraması + Open-Meteo deniz isteği) yeniden yapmasın. Hücre
                // paylaşımı eskisiyle aynı: önceden de hücrenin ilk yanıtı herkese gidiyordu.
                const _snapKey = `snap_v1_${gLat}_${gLon}`;
                const _snapHit = cache.get(_snapKey);
                const _snapDurum = { erkenBirak: osmDeniz };
                const snap = _snapHit ? _snapHit.snap : await findNearestSeaPoint(lat, lon, _snapDurum);
                if (snap) {
                    // Snap noktasının marine verisini çek — past_days=7 (tempShock için)
                    const snapMarineUrl = omKey(`https://${OM_MARINE_HOST}/v1/marine?latitude=${snap.lat}&longitude=${snap.lon}&daily=wave_height_max&hourly=sea_level_height_msl,wave_height,wave_period,wave_direction,wind_wave_height,swell_wave_height,swell_wave_period,swell_wave_direction,sea_surface_temperature,ocean_current_velocity,ocean_current_direction&past_days=7&timezone=auto`);
                    const snapMarine = (_snapHit && _snapHit.snapMarine) ? _snapHit.snapMarine : await safeFetchJSON(snapMarineUrl, 10000);
                    if (!_snapHit && snapMarine && !snapMarine.error) cache.set(_snapKey, { snap, snapMarine }, 10800);

                    // Marine verisi geçerliyse snap'i uygula
                    const snapWaves = snapMarine?.hourly?.wave_height?.filter(v => v !== null && v !== undefined) || [];
                    if (snapMarine && !snapMarine.error && snapWaves.some(v => v > 0)) {
                        marine = snapMarine;
                        depthData = {
                            avg: Math.abs(snap.depthRaw),
                            min: Math.abs(snap.depthRaw),
                            max: Math.abs(snap.depthRaw)
                        };
                        isLand = false;
                        landReason = '';
                        elevationM = null;   // artık deniz noktasındayız, rakım anlamsız
                        snapInfo = {
                            distanceM: snap.distanceM,
                            snapLat: parseFloat(snap.lat),
                            snapLon: parseFloat(snap.lon)
                        };
                        console.log(`[SNAP] [${logUser}] ✅ Kıyı→Deniz: ${snap.distanceM}m açık (${snap.lat},${snap.lon}), derinlik: ${Math.abs(snap.depthRaw).toFixed(1)}m`);
                    } else if (osmDeniz) {
                        // Derinlik bulundu, yalnız o noktanın dalgası gelmedi: dokunulan noktanın kendi deniz verisi kalır.
                        const _d = Math.abs(snap.depthRaw);
                        depthData = { avg: _d, min: _d, max: _d };
                        isLand = false;
                        landReason = '';
                        elevationM = null;
                        snapInfo = { distanceM: snap.distanceM, snapLat: parseFloat(snap.lat), snapLon: parseFloat(snap.lon) };
                        console.log(`[SNAP] [${logUser}] ✅ derinlik ${snap.distanceM}m açıktan, deniz verisi noktanın kendisinden`);
                    } else {
                        console.log(`[SNAP] [${logUser}] ⚠️ Snap noktası (${snap.lat},${snap.lon}) için marine verisi alınamadı`);
                        if (!snapMarine || snapMarine.error) karaGeciciNeden = 'kaydırılan noktanın deniz verisi alınamadı';
                    }
                } else {
                    console.log(`[SNAP] [${logUser}] Yakın çevrede deniz bulunamadı (${lat},${lon}) — kara yanıtı dönecek`);
                    if (_snapDurum.hata) karaGeciciNeden = `derinlik kaynağı: ${_snapDurum.hata}`;
                }
            } catch (snapErr) {
                // Snap başarısız olursa mevcut isLand davranışı korunur
                console.log(`[SNAP] [${logUser}] Hata (non-critical): ${snapErr.message}`);
                karaGeciciNeden = 'kaydırma hatası';
            }
        }
        // Kaydırma sonuç vermedi ama OpenStreetMap'e göre nokta denizde: kara denmez. Derinlik
        // haritasındaki pozitif değer derinlik DEĞİL → ekranda boş kalır, puan sığ su sayar.
        // karaGeciciNeden duruyorsa sonuç saklanmaz; sonraki istek derinliği yeniden arar.
        let osmSig = false;
        if (isLand && landReason === 'CERTAIN_LAND' && osmDeniz) {
            console.log(`[OSM-DENİZ] [${logUser}] (${(+lat).toFixed(2)},${(+lon).toFixed(2)}) derinlik bulunamadı, deniz sayıldı${karaGeciciNeden ? ' — ' + karaGeciciNeden : ''}`);
            osmSig = true;
            isLand = false;
            landReason = '';
            elevationM = null;
            depthData = { avg: null, min: null, max: null };
        }
        // ─────────────────────────────────────────────────────────────────────

        // ── DİP YAPISI: derinlik ve kıyı kaydırması kesinleştikten sonra, yerel veriden ──
        if (dipKutuda(lat, lon)) {
            const _dd = osmSig ? KIYI_SIG_DERINLIK : depthData.avg;
            substrateData = isLand ? null
                : (snapInfo && _dd > 20) ? dipBul(snapInfo.snapLat, snapInfo.snapLon, _dd)
                    : dipBul(lat, lon, _dd);
        }

        // ── UYDU SST SONUCU: await et (paralel çekildiydi) ───────────────────
        // Öncelik: NOAA uydu (~1km) → Open-Meteo (~10km) → bölgesel default
        // sstSat null ise (bulutlu gün / timeout) Open-Meteo SST kullanılır.
        const sstSat = sstSatPre; // Artık yukarıda paralel çekildi — await gerekmez
        if (sstSat !== null) {
            console.log(`[SST] [${logUser}] Uydu SST var: ${sstSat.deger}°C (${sstSat.piksel} piksel) — Open-Meteo ile birleştirilecek`);
        } else {
            console.log(`[SST] [${logUser}] Uydu SST yok — Open-Meteo SST'ye düşülüyor`);
        }
        // ─────────────────────────────────────────────────────────────────────

        // FIX: Basınç trendi döngü içinde her gün için ayrı hesaplanıyor.
        // Eski kod sadece bugün (i===0) için hesaplıyordu, 6 gün null kalıyordu.
        // hourlyPressure referansı döngüde kullanılmak üzere burada tanımlanıyor.
        const hourlyPressureData = weather.hourly?.surface_pressure || null;

        // [FÜZYON] Bugün ölçülen uydu-model farkı. i===0'da doldurulur, sonraki
        // günlerde sönerek uygulanır. Uydu yoksa 0 kalır → eski davranış.
        let sstFuzeSapma = 0;
        let sstUyduPayi = null;   // [2026-10-25] bugünkü füzyonda uydunun ağırlığı (0-1) — yalnız dataSources için

        const forecast = [];

        // Grid mesafesi — marine API'nin snap ettiği grid noktası ile tıklanan nokta arasındaki fark (km).
        // Bir kez hesaplanır, hem confidence cezası hem de client uyarısı için kullanılır.
        const gridDistanceKm = (marine.latitude && marine.longitude)
            ? haversineKm(parseFloat(lat), parseFloat(lon), parseFloat(marine.latitude), parseFloat(marine.longitude))
            : 0;
        if (gridDistanceKm > 0) {
            console.log(`[GRID] [${logUser}] Tıklanan:(${parseFloat(lat).toFixed(4)},${parseFloat(lon).toFixed(4)}) API:(${marine.latitude},${marine.longitude}) Sapma:${gridDistanceKm.toFixed(2)}km`);
        }

        // [VERİ NOKTASI] Hava ızgarası MARINE'DEN AYRI bir kafes ve genellikle
        // BAŞKA BİR YÖNDE. İstemci bugüne kadar yalnız marine düğümünü çizip
        // "hava, dalga ve su bu koordinattan alınır" diyordu — hava için YANLIŞ.
        //
        // ÖLÇÜLDÜ (Çandarlı 38.9370,26.9235): marine düğümü 4,82 km KB'da ve
        // rakımı 428 m (dağ); hava düğümü 6,62 km D'da ve rakımı 2 m. Tek işaretle
        // iki ayrı ızgara temsil ediliyordu.
        //
        // Düğümün karada olması veriyi geçersiz KILMAZ: düğüm bir yer değil, model
        // kafesinin etiketidir; hücre (~4,6 km) suyu kapsıyorsa değer geçerlidir.
        // Kanıt: gerçekten veri olmayan yerde (Ankara) API null döner.
        // `cell_selection` ile düzeltilemez — ölçüldü: marine'de `sea` aynı düğümü
        // verir, `nearest` dalga verisini tamamen kaybettirir; hava tarafında `sea`
        // 12 kıyı noktasının 4'ünde ızgarayı DAHA UZAĞA taşır. Bu yüzden veriye
        // dokunulmuyor, yalnız istemcinin dürüst çizebilmesi için alan EKLENİYOR.
        const weatherGridDistanceKm = (weather && weather.latitude != null && weather.longitude != null)
            ? haversineKm(parseFloat(lat), parseFloat(lon), parseFloat(weather.latitude), parseFloat(weather.longitude))
            : null;

        // Weather: past_days=1 → hourly[0-23]=dün, [24-47]=bugün, [48-71]=yarın...
        // Marine:  past_days=7 → hourly[0-167]=geçmiş 7 gün, [168-191]=bugün, [192+]=gelecek
        // Weather hourlyOffset (past_days=1): bugün = indeks 24
        const utcOffsetSeconds = weather.utc_offset_seconds || 0;
        // [2.3] Kullanıcının gerçek UTC ofsetini sakla — bildirim cron'ları bunu
        // kullanarak "onun sabahı"nı doğru hesaplasın. Ateşle-unut, throttle'lı.
        if (req.user && isFinite(utcOffsetSeconds)) kaydetUtcOfset(req.user.uid, utcOffsetSeconds);
        const marineHourlyOffset = findTodayIndex(marine.hourly.time, utcOffsetSeconds);
        // [O2] Weather "bugün" indeksi de time dizisinden bulunur. Sabit 24, gece yarısını
        // geçen 3 saatlik raw_weather cache'inde DÜNÜ gösteriyordu (00:00-03:00 arası eski
        // gün verisiyle skor). findTodayIndex bulamazsa 24'e düşer (eski davranış).
        const _wToday = findTodayIndex(weather.hourly?.time, utcOffsetSeconds);
        const hourlyOffset = _wToday > 0 ? _wToday : 24;   // weather için bugünün başlangıcı


        // UTC offset düzeltmesi — sunucu UTC'de çalışır, Open-Meteo yerel saat döner
        // utc_offset_seconds kullanarak gerçek yerel saati hesapla
        const localClickHour = Math.floor((Date.now() / 1000 + utcOffsetSeconds) % 86400 / 3600);
        const correctedClickHour = localClickHour; // artık clickHour yerine bunu kullan

        // Log hikâyesi: nokta derinliği + dip yapısı (bu noktada kesinleşmiş)
        if (req._story) {
            req._story.depth = (elevationM == null && depthData && depthData.avg != null)
                ? +Number(depthData.avg).toFixed(1) : null;
            req._story.substrate = substrateData || null;
            // [DÜZELTME 2026-08-08] status'ü şimdiye kadar analyzeLocationOffline yazıyordu —
            // o yalnızca "Türkiye'de hangi il" bakıyor, il poligonu dışındaki HER yere 'SEA'
            // diyor. Canlı log'da Sahra'nın ortasındaki bir nokta (14.74,15.10) "🌊 SEA" diye
            // basılmıştı. Artık gerçek kara tespiti bittikten sonra son karar yazılıyor.
            if (isLand) req._story.status = landReason === 'CERTAIN_LAND' ? 'KARA' : `KARA (${landReason})`;
            else if (snapInfo) req._story.status = `SEA ←${snapInfo.distanceM}m snap`;
            if (elevationM != null) req._story.elevation = elevationM;
        }

        // [DALGA YÖNÜ] Açık su yayı — nokta boyunca sabit, döngü dışında bir kez.
        // KARADA ATLANIYOR: orada waveDirection zaten 0 (bkz. ~5570) ve düzeltici
        // 0'a dokunmuyor, yani istek boşa giderdi. isLand bu satırdan önce
        // çözülmüş oluyor (kıyı snap'i dahil).
        const acikSuYayi = isLand ? null : await acikSuYayiGetir(lat, lon);

        // [YENİ] Kıyı açısı — tıklanan nokta boyunca sabit, döngü dışında bir kez hesaplanır.
        // Kıyıya >8km uzaksa null döner (özellik uygulanmaz — mevcut davranış aynen korunur).
        const shoreBearingInfo = kiyiYonuBul(lat, lon, acikSuYayi);

        // ══════════════════════════════════════════════════════════════════
        // [FETCH TAVANI 2026-08-14] Kapalı suda model dalgasını fizikle sınırla
        // ══════════════════════════════════════════════════════════════════
        // KAYNAKTA düzeltiliyor — marine dizilerinin kendisi. Sebebi: dalga
        // aşağıda EN AZ dört ayrı yerden okunuyor (günlük döngü, saatlik skorlar
        // ×2, anlık veri) ve ayrıca simülasyona/metriklere gidiyor. Tek tek
        // yamansaydı biri unutulur ve skor ile çizim birbirini tutmazdı.
        //
        // RÜZGÂRDA GÜNLÜK AZAMİ KULLANILIYOR, saatlik değil. İki sebep:
        //   1) weather ve marine dizileri farklı ofsetlerle indeksleniyor
        //      (hourlyStartIdx / mStartIdx); saatlik hizalamayı burada kurmak
        //      kırılgan olurdu.
        //   2) Bu bir TAHMİN değil ÜST SINIR. Pencerenin en yüksek rüzgârını
        //      kullanmak tavanı olabilecek en cömert yerde tutar; gerçek dalgayı
        //      bastırma riski sıfıra yaklaşır. Boğaz'da 0,30 ile 0,40 m arasındaki
        //      fark skoru oynatmıyor — 2,08 m ile arasındaki fark her şeyi oynatıyor.
        let fetchTavan = null;
        if (!isLand && marine?.hourly?.wave_height) {
            const gunlukRuzgar = Array.isArray(weather?.daily?.wind_speed_10m_max)
                ? weather.daily.wind_speed_10m_max.filter(v => typeof v === 'number' && isFinite(v))
                : [];
            const azamiRuzgar = gunlukRuzgar.length ? Math.max(...gunlukRuzgar) : null;
            fetchTavan = (azamiRuzgar != null) ? fetchDalgaTavani(acikSuYayi, azamiRuzgar) : null;

            // ── TEŞHİS: her dal loglanır ────────────────────────────────────
            // 2026-08-14'te tavan Sarıyer'de devreye girmedi ve log SESSİZDİ;
            // "açık deniz olduğu için mi, yay gelmediği için mi" ayırt edilemedi.
            // Aşağıdaki satırlar o belirsizliği bir daha yaşatmamak için var.
            if (!fetchTavan) {
                const dz = marine.hourly.wave_height.filter(v => typeof v === 'number');
                const azamiDalga = dz.length ? Math.max(...dz) : null;
                const yonSayi = acikSuYayi?.fetchKm
                    ? Object.values(acikSuYayi.fetchKm).filter(v => v === null).length : null;
                // Yalnız ŞÜPHELİ durumda bas: dalga yüksek ama tavan yok.
                if (azamiDalga != null && azamiDalga > 1.0) {
                    console.log(`[DALGA-SINIRI] [${logUser}] (${parseFloat(lat).toFixed(4)},${parseFloat(lon).toFixed(4)}) `
                        + `SINIR UYGULANMADI — sebep: `
                        + (!acikSuYayi ? 'kıyı yönü haritası alınamadı'
                            : !acikSuYayi.fetchKm ? 'harita ESKİ biçimde (mesafe bilgisi yok, önbellekten geldi)'
                                : azamiRuzgar == null ? 'günlük rüzgâr verisi yok'
                                    : `burası korunaklı değil (16 yönden ${yonSayi} tanesi açık denize bakıyor, `
                                      + `sınır ancak ${FETCH_TAVAN_ACIK_YON_ESIK} ve altında uygulanır)`)
                        + `. Model bu noktada ${azamiDalga.toFixed(2)} m'ye kadar çıkıyor.`);
                }
            }

            if (fetchTavan) {
                const T = fetchTavan.tavanM;
                let kirpilan = 0, enBuyukOnce = 0;
                // YALNIZ AŞAĞI ÇEKER. Model zaten tavanın altındaysa hiçbir şey
                // olmaz — Haliç, Çanakkale, İzmir Körfezi gibi makul değer veren
                // yerlerde bu blok pratikte devreye girmiyor (ölçüldü).
                for (const alan of ['wave_height', 'wind_wave_height', 'swell_wave_height']) {
                    const dizi = marine.hourly[alan];
                    if (!Array.isArray(dizi)) continue;
                    for (let k = 0; k < dizi.length; k++) {
                        if (typeof dizi[k] === 'number' && dizi[k] > T) {
                            if (alan === 'wave_height') {
                                kirpilan++;
                                if (dizi[k] > enBuyukOnce) enBuyukOnce = dizi[k];
                            }
                            dizi[k] = parseFloat(T.toFixed(2));
                        }
                    }
                }
                fetchTavan.kirpilanSaat = kirpilan;
                fetchTavan.enBuyukOnce = enBuyukOnce;
                // [2026-08-26] Log yeniden yazıldı. Eski hâli şuydu:
                //   "kapalı su: açık yön 1/16, fetch 8 km, rüzgâr azami 28 km/h
                //    → tavan 0.35 m; 261 saat KIRPILDI"
                // Okuyanın hem 'fetch' terimini (rüzgârın kesintisiz su üzerinde
                // estiği mesafe) hem de neyin neden kırpıldığını önceden bilmesi
                // gerekiyordu. Log kendi kendini anlatmalı; anlaşılmayan teşhis
                // satırı, olmayan teşhis satırıdır.
                const toplamSaat = marine.hourly.wave_height.length;
                console.log(`[DALGA-SINIRI] [${logUser}] (${parseFloat(lat).toFixed(4)},${parseFloat(lon).toFixed(4)}) `
                    + (fetchTavan.acikYon === 0
                        ? `korunaklı koy: 16 yönün hiçbiri açık denize bakmıyor, `
                        : `korunaklı koy: 16 yönden ${fetchTavan.acikYon} tanesi açık denize bakıyor, `)
                    + `rüzgârın su üzerinde esebildiği en uzun mesafe ${fetchTavan.fetchKm} km. `
                    + `${azamiRuzgar.toFixed(0)} km/h rüzgâr bu mesafede en çok ${T.toFixed(2)} m dalga büyütebilir. `
                    + (kirpilan > 0
                        ? `Model ${enBuyukOnce.toFixed(2)} m'ye kadar çıkıyordu → ${kirpilan}/${toplamSaat} saat ${T.toFixed(2)} m'ye çekildi.`
                        : `Model zaten bu sınırın altındaydı, düzeltme gerekmedi.`));
            }
        }

        // Izgara düğümü BAŞKA DENİZ HAVZASINDA mı? Boğaz'ın kuzeyi Karadeniz'in,
        // güneyi Marmara'nın düğümünü kullanıyor — aynı boğazda 2,08 m ve 0,46 m.
        // Bu, "veri biraz uzaktan geliyor"dan kategorik olarak farklıdır ve güven
        // puanında ayrıca cezalandırılır.
        const havzaUyusmazligi = (!isLand && marine && marine.latitude != null && marine.longitude != null)
            ? (getRegion(lat, lon) !== getRegion(marine.latitude, marine.longitude))
            : false;

        // Anlık güven hesabında hangi verilerin eksik olduğu buraya toplanır ve
        // yanıtta `qualityReasons` olarak gider. Kullanıcı "%68" görüp neyin
        // eksik olduğunu bilemiyordu; artık somut satır gösterilebiliyor.
        const _kaliteEksikleri = [];

        for (let i = 0; i < 7; i++) {
            const targetDate = new Date();
            targetDate.setDate(targetDate.getDate() + i);

            // Doğru indeksler
            // weather: past_days=1, marine: past_days=7
            const dailyIdx = i + 1;  // weather daily[1] = bugün
            const hourlyStartIdx = hourlyOffset + (i * 24);           // weather saatlik indeks
            const marineHourlyStartIdx = marineHourlyOffset + (i * 24); // marine saatlik indeks
            const hourlyIdx = hourlyStartIdx + correctedClickHour;
            const marineHourlyIdx = marineHourlyStartIdx + correctedClickHour;

            if (!weather.daily || !weather.daily.temperature_2m_max[dailyIdx]) continue;

            // FIX: Her gün için ayrı basınç trendi hesapla (eski: sadece bugün, diğer 6 gün null)
            let pressureTrend = { trend: 'STABLE', change: 0 };
            if (hourlyPressureData) {
                const dayPressureIdx = hourlyStartIdx + correctedClickHour;
                const dayPressureStart = Math.max(0, dayPressureIdx - 24); // 24 saatlik trend
                const dayPressureHistory = hourlyPressureData.slice(dayPressureStart, dayPressureIdx + 1);
                pressureTrend = calculatePressureTrend(dayPressureHistory);
            }

            const rawWaterTemp = marine.hourly?.sea_surface_temperature?.[marineHourlyIdx];

            // [FÜZYON 2026-08-29] SERT ANAHTAR KALDIRILDI.
            //
            // Eskiden: uydu varsa TAMAMEN uydu, yoksa TAMAMEN Open-Meteo. İki
            // sorun üretiyordu:
            //   1) Aynı noktada kaynak değişince sıcaklık zıplıyordu. 5 günlük
            //      pencerede %42 bulut boşluğu ölçüldü, yani anahtar sürekli
            //      gidip geliyor.
            //   2) `i === 0` koşulu yüzünden BUGÜN uydu, YARIN Open-Meteo idi.
            //      Kullanıcı "bugün 24,2 — yarın 26,3" görüp gerçek bir ısınma
            //      sanıyordu; oysa fizik değil, kaynak değişimi.
            //
            // Artık bugün iki kaynak birleştiriliyor; aradaki fark (sapma)
            // sonraki günlere SÖNEREK taşınıyor. Sönüm bilinçli: bugünkü model
            // sapması yarın da benzer olma eğilimindedir ama garanti değildir.
            //
            // Uydu yoksa sstFuzeSapma 0 kalır ve davranış eskisiyle BİREBİR aynı olur.
            let tempWater;
            if (isLand) {
                tempWater = 0;
            } else {
                const omDeger = safeWaterTemp(rawWaterTemp, regionName, targetDate.getMonth(), lat, targetDate);
                if (i === 0 && sstSat !== null) {
                    const fuze = sstBirlestir(sstSat, omDeger, gridDistanceKm, logUser);
                    tempWater = fuze.deger;
                    sstFuzeSapma = fuze.deger - omDeger;
                    sstUyduPayi = fuze.uyduAgirlik;
                } else {
                    tempWater = parseFloat(
                        (omDeger + sstFuzeSapma * Math.pow(SST_SAPMA_SONUMU, i)).toFixed(2));
                }
            }

            // [SANITY CHECK] Kutup bölgelerinde (Lat > 60) hatalı yüksek su sıcaklığı filtresi
            if (parseFloat(lat) > 60 && tempWater > 12) {
                console.log(`[SANITY] Kutup bölgesinde (${lat}) hatalı su sıcaklığı (${tempWater}C) düzeltildi.`);
                tempWater = 4.5; // Grönland/Arktik için maksimum gerçekçi yaz sonu sıcaklığı
            }

            // [2026-10-09] HATA DÜZELTMESİ: marine isteği past_days=7 → marine.daily[0] 7 gün
            // önce; dailyIdx (= i+1) hava verisine göre (past_days=1) hesaplanmış. Eskiden
            // gösterilen günlük dalga 6 GÜN ÖNCESİNİNdi (canlıda forecast[6].wave = bugünün azamisi).
            // Günün azamisi artık o günün saatlik diziden (zaten kapalı-su tavanıyla kırpılmış).
            const _gunDalgasi = isLand ? [] : (marine.hourly?.wave_height || [])
                .slice(marineHourlyStartIdx, marineHourlyStartIdx + 24).filter(v => typeof v === 'number');
            const waveRaw = isLand ? 0 : (_gunDalgasi.length ? Math.max(..._gunDalgasi)
                : safeNum(marine.daily?.wave_height_max?.[dailyIdx]));
            const tempAir = safeNum(weather.hourly?.temperature_2m?.[hourlyIdx]);
            // [madde 3] tempAir ANALİZ SAATİNİN sıcaklığı — öyle kalıyor, çünkü o günün
            // skoru bu saate göre hesaplanıyor ve alanı değiştirmek skoru kaydırırdı.
            // Kullanıcıya GÖSTERİLECEK olan aşağıdaki iki ortalama; ek alan, mevcut
            // hiçbir şeyi bozmuyor (Gson bilinmeyen alanı yok sayar, eski APK etkilenmez).
            const havaOrt = gunGeceSicaklikOrt(
                weather.hourly, hourlyStartIdx, targetDate, lat, lon, utcOffsetSeconds);
            // [DÜZELTME] Rüzgar hızı: günün MAKSİMUMU yerine ANALİZ SAATİNDEKİ saatlik değer.
            // Eskiden wind_speed_10m_max kullanılıyordu → esinti az olsa bile günün zirvesini
            // (ör. 19:00'da 21 km/s) gösteriyordu. Artık o günün, kullanıcının yerel saatine
            // denk gelen saatlik rüzgarı; saatlik yoksa günlük max'a düşer. Hem gösterim hem
            // skor artık "o anki" koşulla uyumlu.
            const windSpeed = safeNum(weather.hourly?.wind_speed_10m?.[hourlyIdx], safeNum(weather.daily?.wind_speed_10m_max?.[dailyIdx]));
            const windDir = safeNum(weather.hourly?.wind_direction_10m?.[hourlyIdx], safeNum(weather.daily?.wind_direction_10m_dominant?.[dailyIdx]));
            const pressure = safeNum(weather.hourly?.surface_pressure?.[hourlyIdx], 1013);
            const cloud = safeNum(weather.hourly?.cloud_cover?.[hourlyIdx]);
            const rain = safeNum(weather.hourly?.precipitation?.[hourlyIdx]);
            const uvIdx = safeNum(weather.hourly?.uv_index?.[hourlyIdx], 0);

            // Marine hourly veriler (marine indeksi)
            const wavePeriod = isLand ? 0 : safeNum(marine.hourly?.wave_period?.[marineHourlyIdx]);
            // Sığ su shoaling — derinliğe göre etkin dalga yüksekliğini düzelt
            const wave = isLand ? 0 : applyShoaling(waveRaw, wavePeriod, depthData.avg);
            const swellHeight = isLand ? 0 : safeNum(marine.hourly?.swell_wave_height?.[marineHourlyIdx]);
            const oceanCurrent = isLand ? null : akintiMs(marine.hourly?.ocean_current_velocity?.[marineHourlyIdx]);
            // YENİ: Akıntı ve ölü dalga yönleri
            const oceanCurrentDir = isLand ? null : (marine.hourly?.ocean_current_direction?.[marineHourlyIdx] ?? null);
            const swellWaveDir = isLand ? null : (marine.hourly?.swell_wave_direction?.[marineHourlyIdx] ?? null);
            // YENİ parametreler (1C)
            const windGust = safeNum(weather.hourly?.wind_gusts_10m?.[hourlyIdx]);
            const precipProb = safeNum(weather.hourly?.precipitation_probability?.[hourlyIdx]);
            const weatherCode = safeNum(weather.hourly?.weather_code?.[hourlyIdx]);
            const visibility = safeNum(weather.hourly?.visibility?.[hourlyIdx], 20000);
            const cape = safeNum(weather.hourly?.cape?.[hourlyIdx]);
            const waveDirection = isLand ? 0 : safeNum(marine.hourly?.wave_direction?.[marineHourlyIdx]);
            const windWaveHeight = isLand ? 0 : safeNum(marine.hourly?.wind_wave_height?.[marineHourlyIdx]);
            const swellPeriod = isLand ? 0 : safeNum(marine.hourly?.swell_wave_period?.[marineHourlyIdx]);

            // SST analizi: şok + 7 günlük trend (marine indeksi kullanır)
            const tempShock = isLand ? { shock: false, change: 0, direction: 'STABLE', trend: 0, trendDirection: 'STABLE' } : calculateTempShock(marine, marineHourlyStartIdx);
            const thermoclineDepth = isLand ? null : estimateThermoclineDepth(tempWater, targetDate.getMonth(), regionName, lat);
            const moonlightIntensity = calculateMoonlightIntensity(targetDate, parseFloat(lat), parseFloat(lon), cloud);

            const sunTimes = SunCalc.getTimes(targetDate, lat, lon);
            const timeMode = getTimeOfDay(correctedClickHour, sunTimes, utcOffsetSeconds); // K2: konum-yerel
            const moon = SunCalc.getMoonIllumination(targetDate);
            const solunar = getSolunarWindow(targetDate, lat, lon);

            // Aktivite pencerelerini hesapla (calculateWeightedDailyScore için gerekli)
            const activityWindows = calculateActivityWindows(targetDate, lat, lon, utcOffsetSeconds);

            const currentEst = isLand ? 0 : estimateCurrent(wave, windSpeed, regionName);
            const clarity = isLand ? 0 : calculateClarity(wave, windSpeed, rain, chlorophyll);
            const oxygenData = isLand ? { mgL: 0 } : calculateOxygen(tempWater, salinity, chlorophyll, timeMode);
            const oxygen = oxygenData.mgL;
            const upwelling = isLand ? 0 : calculateUpwelling(windSpeed, windDir, regionName);
            // GELGİT AKINTISI (Tide Flow) — V2.2 Birleşik Model (Faz + İrtifa)
            const tide = SunCalc.getMoonPosition(targetDate, lat, lon);
            const tideAmplitude = 1.0 + Math.abs(Math.cos(moon.phase * Math.PI * 2)) * 0.5;
            const tideAltitudeFactor = Math.abs(Math.sin(tide.altitude));
            const tideFlow = gelgitAkisi(marine, marineHourlyIdx) ?? (tideAmplitude * tideAltitudeFactor * 1.5);
            const moonAltitude = tide.altitude;

            // GÜN ÖZETİ (İkonlu Hava Durumu)
            const weatherSummary = getWeatherIconicDescription(weatherCode, lang, rain, windSpeed);

            let fishList = [];

            if (!isLand) {
                // Base parametreleri oluştur
                const baseParams = {
                    tempWater, wave, windSpeed, windDir, clarity, rain, pressure,
                    timeMode, solunar,
                    region: regionName,
                    targetDate, isInstant: false,
                    currentSpeed: currentEst,
                    pressureTrend: pressureTrend,
                    moonPhase: moon.phase,
                    lat: parseFloat(lat),
                    lon: parseFloat(lon),
                    depthAvg: kiyiYapiPuanDerinligi(kiyiDuz, osmSig ? KIYI_SIG_DERINLIK : depthData.avg),
                    salinity,
                    hour: correctedClickHour,
                    cloudCover: cloud,
                    uvIndex: uvIdx,
                    wavePeriod,
                    swellHeight,
                    oceanCurrent,
                    tempShock,
                    chlorophyll,
                    thermoclineDepth,
                    moonlightIntensity,
                    isBoat,
                    substrate: (kiyiDuz && kiyiDuz.dip) || substrateData,
                    // YENİ (1C)
                    windGust, precipProb, weatherCode, visibility,
                    waveDirection, windWaveHeight, swellPeriod,
                    tideFlow, moonAltitude, oxygen, upwelling,
                    shoreBearing: shoreBearingInfo,  // [YENİ] levrek kıyı-dik dalga bonusu için
                    utcOffsetSeconds,                // K2: saatlik timeMode konum-yerel hesaplansın
                    // [2026-10-09] Termal uyum. instant (8528), fish-search ve scan veriyordu,
                    // forecast VERMİYORDU → 7 günlük liste + saatlik planlayıcı uyumsuz puanlanıyor,
                    // "Şimdi" ile "Bugün" listesi sistematik ayrışıyordu (çipura 27 °C: 42,2 vs 51,7).
                    acclimTemp: tempShock.acclimTemp
                };

                const resultsMap = new Map();

                for (const [key, fish] of Object.entries(SPECIES_DB || {})) {
                    if (!isInHabitat(fish, lat, lon, regionName)) continue;

                    // Ağırlıklı günlük skor hesapla (24 saatlik ortalama)
                    const dailyResult = calculateWeightedDailyScore(
                        fish, key, baseParams, weather, marine, activityWindows, hourlyStartIdx, marineHourlyStartIdx
                    );
                    const dailyScore = dailyResult.score;

                    if (dailyScore > 15) {
                        const scientificName = (fish.scientificName || fish.name).toLowerCase().trim();
                        const currentName = getLoc(fish, 'name', lang);

                        // [DEDÜPLİKASYON MANTIĞI]
                        // Aynı bilimsel isme sahip birden fazla kayıt varsa:
                        // 1. Mevcut bölgeye (regionName) spesifik olanı seç.
                        // 2. Yoksa isGlobal olmayanı (yerel olanı) seç.
                        // 3. Skorları karşılaştır.
                        const existing = resultsMap.get(scientificName);
                        let shouldReplace = !existing;

                        if (existing) {
                            const currentIsSpecific = fish.regions && fish.regions.includes(regionName);
                            const existingIsSpecific = existing.fish.regions && existing.fish.regions.includes(regionName);

                            if (currentIsSpecific && !existingIsSpecific) {
                                shouldReplace = true;
                            } else if (!currentIsSpecific && existingIsSpecific) {
                                shouldReplace = false;
                            } else {
                                // İkisi de aynı spesifiklikteyse yüksek skoru al
                                shouldReplace = dailyScore > existing.score;
                            }
                        }

                        if (shouldReplace) {
                            // Detaylar için anlık hesaplama
                            const result = calculateFishScore(fish, key, baseParams, lang);
                            const bestHourStr = dailyResult.bestHour >= 0
                                ? `${String(dailyResult.bestHour).padStart(2, '0')}:00`
                                : null;

                            resultsMap.set(scientificName, {
                                score: dailyScore,
                                fish: fish,
                                data: {
                                    key,
                                    name: currentName,
                                    nameEn: fish.nameEn || fish.name,
                                    scientificName: fish.scientificName, photoId: fish.photoId,
                                    icon: fish.icon, category: fish.category,
                                    targetClass: avSinifi(key),   // 'target' | 'bycatch' — bkz. AV_DEGERI
                                    peakHours: fish.peakHours,
                                    peakHoursDesc: getLoc(fish, 'peakHoursDesc', lang),
                                    score: dailyScore,
                                    bestHour: bestHourStr,
                                    bestHourScore: dailyResult.bestHourScore,
                                    hourlyScores: dailyResult.hourlyScores,
                                    bait: tavsiye(fish, 'bait', lang),
                                    method: tavsiye(fish, 'rig', lang),
                                    lure: tavsiye(fish, 'lure', lang),
                                    rig: tavsiye(fish, 'rig', lang),
                                    hook: tavsiye(fish, 'hook', lang),   // iğne numarası — yalnız gösterim (Balıkçılık İpuçları)
                                    note: getLoc(fish, 'note', lang),
                                    legalSize: boyMetni(fish, lang), reason: result.reason,
                                    activation: result.activeTriggers.join(", "),
                                    scoreDetails: result.scoreDetails
                                }
                            });
                        }
                    }
                }
                fishList = Array.from(resultsMap.values()).map(v => v.data);
                // SAF SKORA göre sırala — sıra ile gösterilen sayı birebir tutarlı
                // olsun. Hedef/yan-yakalanan ayrımı `targetClass` etiketiyle taşınır.
                fishList.sort((a, b) => b.score - a.score);
                // [2026-10-24] Saatlik "neden" — yalnız ilk 10 (PRO detayı bunları açıyor; ücretsiz gövde
                // applySanitization'da beyaz listeyle kurulduğu için alan oraya hiç geçmez). v<52'ye saatNedenKapisi süzer.
                // Bugün + yarın: istemci çizelgesi 24 saati bu iki günden kuruyor. Saat parametreleri BELLEK için
                // tüm türlerde saklanmaz; yalnız ilk 10 için günlük döngü bir kez daha koşulur (24 çağrı/tür).
                if (i <= 1) {
                    const _sn = Date.now();
                    for (const f of fishList.slice(0, 10)) {
                        const fish = SPECIES_DB[f.key];
                        if (!fish) continue;
                        const sp = new Array(24);
                        calculateWeightedDailyScore(fish, f.key, baseParams, weather, marine, activityWindows, hourlyStartIdx, marineHourlyStartIdx, 'tr', null, sp);
                        const n = saatlikNedenler(fish, f.key, sp, f.hourlyScores);
                        if (n) f.hourlyWhy = n;
                    }
                    if (i === 0) console.log(`[NEDEN] ${Date.now() - _sn} ms (${Math.min(10, fishList.length)} tür)`);
                }
            }

            // GELİŞMİŞ TAKTİK SİSTEMİ
            let tacticKey = "";
            let tacticData = null;

            // 85+ skor alan balıkları bul
            const highScoreFish = fishList.filter(f => f.score >= 75 && f.category !== "TİCARİ");
            const mediumScoreFish = fishList.filter(f => f.score >= 55 && f.score < 75 && f.category !== "TİCARİ");
            const { score: topScore, dominant: isDominant } = calcAvgScore(fishList);

            // RISK TABANLI TAKTİK SİSTEMİ - SADECE TEHLİKELER
            if (isLand) {
                tacticKey = "TACTIC_LAND";
            } else if (wave > 3.0) {
                tacticKey = "TACTIC_DANGER_WAVE"; // Kesinlikle çıkılmamalı
                tacticData = { warning: true, wave: wave.toFixed(1) };
            } else if (wave > 2.0) {
                tacticKey = "TACTIC_ROUGH_WAVE";  // Küçük tekneler için riskli
                tacticData = { warning: true, wave: wave.toFixed(1) };
            } else if (weatherSummary.includes("STORM") || weatherCode >= 95) {
                tacticKey = "TACTIC_STORM";
                tacticData = { warning: true };
            } else if (windSpeed > 30) {
                tacticKey = "TACTIC_STRONG_WIND";
                tacticData = { warning: true, wind: windSpeed };
            } else {
                // Risk yoksa boş bırakıyoruz (Kullanıcı isteği)
                tacticKey = "TACTIC_SAFE";
                tacticData = null;
            }

            if (isDominant && tacticKey === "TACTIC_SAFE") {
                tacticKey = "TACTIC_DOMINANT";
                tacticData = { dominantNote: baskinTurNotu(lang) };
            }

            // [YENİ] Çeken akıntı (rip current) risk tahmini — DÖNGÜ SCOPE'unda (isLand
            // olsa bile forecast.push erişebilsin diye; kullanıcı kıyıya/plaja dokunduğunda
            // COASTAL_LAND olarak sınıflanabilir ama yüzme uyarısı yine de anlamlıdır).
            // shoreBearingInfo yoksa (açık deniz/kıyıdan uzak) null → hiçbir alan eklenmez.
            const dayRipRisk = shoreBearingInfo ? calculateRipCurrentRisk({
                waveHeight: wave, wavePeriod, windSpeed, windDir,
                waveDir: waveDirection, shoreBearing: shoreBearingInfo.onshoreBearing
            }) : null;

            const gunYagis = gunlukYagisOzeti(weather.hourly, hourlyStartIdx, weatherCode, precipProb);
            forecast.push({
                date: targetDate.toISOString(),
                // ÜST KISIM İÇİN: Net Hava Durumu
                weatherSummary: getWeatherIconicDescription(gunYagis.kod, lang, gunYagis.yagis, windSpeed),
                tacticKey, tacticData,
                temp: Math.round(tempWater * 10) / 10,
                wave, wind: Math.round(windSpeed),
                windDirection: Math.round(windDir), // analiz saatindeki yön (rüzgar hızıyla tutarlı)
                clarity: Math.round(clarity),
                pressure: Math.round(pressure), pressureTrend: pressureTrend.trend,
                cloud: cloud + "%", rain: gunYagis.yagis, salinity, tide: gelgitFarkiMetni(marine, marineHourlyIdx),   // günlük gerçek gelgit farkı (m); yoksa null → "—"
                current: oceanCurrent !== null ? oceanCurrent.toFixed(3) : currentEst.toFixed(2),
                currentIsReal: oceanCurrent !== null,
                upwelling: parseFloat(upwelling.toFixed(2)),
                wavePeriod: parseFloat(wavePeriod.toFixed(1)),
                swellHeight: parseFloat(swellHeight.toFixed(2)),
                tempShock: tempShock.shock ? tempShock : null,
                // tempShock şok yokken null'a çevriliyor; uyum sıcaklığı AYRI geçmeli
                // yoksa "şok yok" durumunda balık hafızası da kaybolurdu.
                acclimTemp: tempShock.acclimTemp,
                sstTrend: { trend: tempShock.trend, direction: tempShock.trendDirection },
                thermoclineDepth,
                waterProfile: isLand ? null : denizProfiliBul(lat, lon, targetDate, { dip: depthData.avg, yuzey: tempWater, bolge: regionName }),   // yalnız sahne; puana girmez
                chlorophyll: chlorophyllData ? {
                    value: chlorophyllData.chlorophyll,
                    date: chlorophyllData.date,
                    daysAgo: chlorophyllData.daysAgo,
                    stale: chlorophyllData.stale || false
                } : null,
                // YENİ (1F) + (V43)
                windGust: Math.round(windGust),
                precipProb: gunYagis.olasilik,
                waveDirection: waveDirection,
                // [DALGA YÖNÜ] waveDirection'a DOKUNULMADI — skoru o besliyor
                // (headOnWaveBonus, ~4349). Aşağıdaki EK alan yalnız çizim içindir.
                // Düzeltme gerekmediyse null gelir.
                waveDirectionAdjusted: (function () {
                    const d = dalgaYonuDuzelt(waveDirection, acikSuYayi, depthData.avg, wavePeriod, shoreBearingInfo?.onshoreBearing);
                    return d ? d.yon : null;
                })(),
                windWaveHeight: parseFloat(windWaveHeight.toFixed(2)),
                swellPeriod: parseFloat(swellPeriod.toFixed(1)),
                swellDirection: swellWaveDir,
                currentDirection: oceanCurrentDir,
                capeAlert: capeAlertLevel(cape, weatherCode, precipProb, rain), // sadece gerçek fırtına kanıtıyla
                cape: parseFloat(cape.toFixed(0)),
                visibility: visibility,
                weatherCode: gunYagis.kod,
                localTime: new Date(Date.now() + (utcOffsetSeconds * 1000)).toISOString().replace('T', ' ').slice(0, 16),
                score: parseFloat(topScore.toFixed(1)),
                hasActiveFish: topScore > 0, // taktik notu için: uygun tür var mı
                ripCurrentRisk: buildRipCurrentWarning(dayRipRisk, lang), // [YENİ] additive — shoreBearingInfo yoksa null
                shoreBearing: serializeShoreBearing(shoreBearingInfo),    // [YENİ] kıyı geometrisi (onshore/offshore/mesafe) — simülasyon çizimi için
                apiGrid: (marine.latitude && marine.longitude) ? {
                    lat: parseFloat(marine.latitude.toFixed(4)),
                    lon: parseFloat(marine.longitude.toFixed(4))
                } : null,
                confidence: calculateConfidence({
                    tempWater,
                    wave,
                    wavePeriod,
                    chlorophyll: chlorophyllData ? chlorophyllData.chlorophyll : null,
                    chlorophyllStale: chlorophyllData ? chlorophyllData.stale : true,
                    oceanCurrent,
                    depth: depthData ? depthData.avg : null,
                    waveDirection: marine.hourly?.wave_direction?.[i * 24 + 12],
                    visibility: weather.hourly?.visibility?.[i * 24 + 12],
                    gridDistance: gridDistanceKm,
                    // [2026-08-14] Sebebe duyarlı güven — bkz. calculateConfidence
                    basinMismatch: havzaUyusmazligi,
                    waveCapped: !!(fetchTavan && fetchTavan.kirpilanSaat > 0)
                }), tacticKey, tacticData,
                // BUGÜN (i === 0) uzun gider; 1-6. günler 10'da kalır (payload).
                // Kesme gönderim anında sürüme göre yeniden yapılıyor — bkz.
                // listeyiSurumeGoreKes.
                fishList: fishList.slice(0, i === 0 ? UZUN_LISTE_N : ESKI_LISTE_N), moonPhase: moon.phase,
                moonPhaseName: getMoonPhaseName(moon.phase, lang), airTemp: tempAir, timeMode,
                // [madde 3] Günün gündüz/gece hava sıcaklığı ortalaması. airTemp
                // (analiz saatinin değeri) yerine DEĞİL, ONA EK olarak gidiyor.
                airTempDayAvg: havaOrt.gunduz,
                airTempNightAvg: havaOrt.gece,
                activityWindows: activityWindows,
                // [2026-10-25] Öğle güneşi uyarısı (yalnız gösterim) — bkz. ogleGunesiPenceresi. v52+ (guvenKapisi süzer).
                ogleGunesi: isLand ? null : ogleGunesiPenceresi(targetDate, lat, lon, utcOffsetSeconds, weather, hourlyStartIdx),
                // [2026-10-25] Tahmin güveni (modellerin ayrışması) — bkz. tahminGuveni. v52+ (guvenKapisi).
                guven: tahminGuveni(modelYayilim,
                    new Date(Date.now() + i * 86400000 + utcOffsetSeconds * 1000).toISOString().slice(0, 10), i)
            });
        }

        let instantData = null;
        let instantFishList = [];
        if (true) {
            // Weather: past_days=1 → bugün offset 24
            // Marine:  past_days=7 → bugün offset 168 (marineHourlyOffset)
            // [DÜZELTME] Weather "bugün" indeksi sabit 24 idi; oysa aynı route'un günlük
            // döngüsü (hourlyOffset) ve /api/scan findTodayIndex() kullanıyor. Sabit 24,
            // raw_weather cache'i gece yarısını geçtiğinde DÜNÜN saatini okuyordu (bkz. [O2]
            // notu ~4379) → "ŞİMDİ" skoru ile tarama/günlük grafik birbirini tutmuyordu.
            const instantIdx = hourlyOffset + correctedClickHour;               // weather indeksi
            const marineInstantIdx = marineHourlyOffset + correctedClickHour;   // marine indeksi
            const hourlyStartIdx = hourlyOffset;                       // weather bugün başlangıcı
            const marineStartIdx = marineHourlyOffset;                 // marine bugün başlangıcı (168)
            const instantDate = new Date();
            const rawInstantTemp = marine.hourly?.sea_surface_temperature?.[marineInstantIdx];
            // [FÜZYON 2026-08-29] Bu İKİNCİ SST YOLU. Gün döngüsündeki (~7180)
            // birleştirmenin aynısı burada da uygulanmalı; instant bloğu ayrı
            // kuruluyor ve ilk yazımda ATLANMIŞTI — sstSat artık nesne olduğu
            // için `temp` alanına sayı yerine nesnenin kendisi yazılıyordu ve
            // istemcide su sıcaklığı hiç görünmüyordu. Canlıda yakalandı.
            //
            // İki yol tek yere indirilebilir ama instant, gün döngüsünden FARKLI
            // bir saat indeksi (marineInstantIdx) kullanıyor; birleştirmeden önce
            // o farkın bilerek korunduğundan emin olmak gerekir.
            const i_omTemp = safeWaterTemp(rawInstantTemp, regionName, currentMonth, lat);
            const i_tempWater = (sstSat !== null)
                ? sstBirlestir(sstSat, i_omTemp, gridDistanceKm, logUser).deger
                : i_omTemp;
            const i_waveRaw = safeNum(marine.hourly?.wave_height?.[marineInstantIdx]);
            const i_wind = safeNum(weather.hourly?.wind_speed_10m?.[instantIdx]);
            const i_rain = safeNum(weather.hourly?.precipitation?.[instantIdx]);
            const i_cloud = safeNum(weather.hourly?.cloud_cover?.[instantIdx]);
            const i_uv = safeNum(weather.hourly?.uv_index?.[instantIdx], 0);
            const i_pressure = safeNum(weather.hourly?.surface_pressure?.[instantIdx], 1013);
            const i_sunTimes = SunCalc.getTimes(instantDate, lat, lon);
            const i_timeMode = getTimeOfDay(correctedClickHour, i_sunTimes, utcOffsetSeconds); // K2
            const i_solunar = getSolunarWindow(instantDate, lat, lon);
            // [YENİ] Marine hourly veriler (instant) — marine indeksi kullan
            const i_wavePeriod = safeNum(marine.hourly?.wave_period?.[marineInstantIdx]);
            // Sığ su shoaling — instant için de uygula (i_clarity/i_current'tan önce tanımlanmalı)
            const i_wave = applyShoaling(i_waveRaw, i_wavePeriod, depthData.avg);
            const i_clarity = calculateClarity(i_wave, i_wind, i_rain, chlorophyll);
            const i_current = estimateCurrent(i_wave, i_wind, regionName);
            // [2026-12-29] O SAATİN yönü. Eskiden günün baskın yönüydü: saatlik çizelge ve puanlar
            // 84° kullanırken "Şimdi" kartı 360° gösteriyordu (Mersin). Saatlik yoksa baskın yön.
            const i_windDir = safeNum(weather.hourly?.wind_direction_10m?.[instantIdx],
                safeNum(weather.daily?.wind_direction_10m_dominant?.[1]));
            const i_oxygenData = calculateOxygen(i_tempWater, salinity, chlorophyll, i_timeMode);
            const i_oxygen = i_oxygenData.mgL;
            const i_upwelling = calculateUpwelling(i_wind, i_windDir, regionName);
            const i_moon = SunCalc.getMoonIllumination(instantDate);

            const i_swellHeight = safeNum(marine.hourly?.swell_wave_height?.[marineInstantIdx]);
            const i_oceanCurrent = akintiMs(marine.hourly?.ocean_current_velocity?.[marineInstantIdx]);
            const i_oceanCurrentDir = marine.hourly?.ocean_current_direction?.[marineInstantIdx] ?? null;
            const i_swellWaveDir = marine.hourly?.swell_wave_direction?.[marineInstantIdx] ?? null;
            const i_tempShock = calculateTempShock(marine, marineStartIdx);
            const i_thermoclineDepth = estimateThermoclineDepth(i_tempWater, now.getMonth(), regionName, lat);
            const i_moonlightIntensity = calculateMoonlightIntensity(now, parseFloat(lat), parseFloat(lon), i_cloud);
            // YENİ (1C)
            const i_windGust = safeNum(weather.hourly?.wind_gusts_10m?.[instantIdx]);
            const i_precipProb = safeNum(weather.hourly?.precipitation_probability?.[instantIdx]);
            const i_weatherCode = safeNum(weather.hourly?.weather_code?.[instantIdx]);
            const i_visibility = safeNum(weather.hourly?.visibility?.[instantIdx], 20000);
            const i_cape = safeNum(weather.hourly?.cape?.[instantIdx]);
            const i_waveDirection = safeNum(marine.hourly?.wave_direction?.[marineInstantIdx]);
            const i_windWaveHeight = safeNum(marine.hourly?.wind_wave_height?.[marineInstantIdx]);
            const i_swellPeriod = safeNum(marine.hourly?.swell_wave_period?.[marineInstantIdx]);

            // FIX: Anlık blok için basınç trendi — ReferenceError düzeltildi
            let i_pressureTrend = { trend: 'STABLE', change: 0 };
            const i_surfacePressure = weather.hourly?.surface_pressure;
            if (i_surfacePressure) {
                const iPressureStart = Math.max(0, instantIdx - 24); // 24 saatlik trend
                i_pressureTrend = calculatePressureTrend(i_surfacePressure.slice(iPressureStart, instantIdx + 1));
            }

            // −3s → şimdi → +3s basınç serisi (simülasyon grafiği için).
            // Geçmiş = ölçüm/yeniden analiz, gelecek = forecast — aynı saatlik diziden, dürüst.
            let i_pressureSeries = null, i_pressureNowIdx = 3;
            if (i_surfacePressure) {
                const sStart = Math.max(0, instantIdx - 3);
                const sEnd   = Math.min(i_surfacePressure.length - 1, instantIdx + 3);
                i_pressureNowIdx = instantIdx - sStart;
                i_pressureSeries = i_surfacePressure.slice(sStart, sEnd + 1)
                    .map(p => (p == null ? null : Math.round(p * 10) / 10));
            }

            const i_tide = SunCalc.getMoonPosition(instantDate, lat, lon);
            const i_tideAmplitude = 1.0 + Math.abs(Math.cos(i_moon.phase * Math.PI * 2)) * 0.5;
            const i_tideFlow = gelgitAkisi(marine, marineInstantIdx) ?? (i_tideAmplitude * Math.abs(Math.sin(i_tide.altitude)) * 1.5);

            // Base params (calculate3HourWindowScore için)
            const baseParams = {
                tempWater: i_tempWater, wave: i_wave, windSpeed: i_wind,
                windDir: i_windDir,
                clarity: i_clarity, rain: i_rain, pressure: i_pressure,
                timeMode: i_timeMode, solunar: i_solunar,
                region: regionName, // FIX: Çevrilmiş isim değil, ham kod gönder (eşleşme için)
                targetDate: instantDate, isInstant: true, currentSpeed: i_current,
                pressureTrend: i_pressureTrend, moonPhase: i_moon.phase,
                lat: parseFloat(lat), lon: parseFloat(lon),
                depthAvg: kiyiYapiPuanDerinligi(kiyiDuz, osmSig ? KIYI_SIG_DERINLIK : depthData.avg),
                salinity,
                hour: correctedClickHour,
                cloudCover: i_cloud,
                uvIndex: i_uv,
                wavePeriod: i_wavePeriod,
                swellHeight: i_swellHeight,
                oceanCurrent: i_oceanCurrent,
                tempShock: i_tempShock,
                acclimTemp: i_tempShock.acclimTemp,
                chlorophyll,
                thermoclineDepth: i_thermoclineDepth,
                moonlightIntensity: i_moonlightIntensity,
                // [DÜZELTME] Dip yapısı anlık bloğa hiç geçirilmiyordu; günlük döngü (bkz.
                // ~4530) ve /api/scan geçiriyor. Bu yüzden SUBSTRATE_PREFS'i olan türlerde
                // "ŞİMDİ" skoru, aynı yanıttaki 24 saatlik grafiğin ilk saatiyle ve tarama
                // pinleriyle %10-15 sapıyordu (uyum ×1.10-1.15, uyumsuzluk ×0.85).
                substrate: (kiyiDuz && kiyiDuz.dip) || substrateData,
                isBoat,
                // YENİ (1C) + (V43)
                windGust: i_windGust, precipProb: i_precipProb, weatherCode: i_weatherCode,
                visibility: i_visibility, waveDirection: i_waveDirection,
                windWaveHeight: i_windWaveHeight, swellPeriod: i_swellPeriod,
                currentDirection: i_oceanCurrentDir, swellDirection: i_swellWaveDir,
                capeAlert: capeAlertLevel(i_cape, i_weatherCode, i_precipProb, i_rain), // sadece gerçek fırtına kanıtıyla
                cape: parseFloat(i_cape.toFixed(0)),
                oxygen: i_oxygen, upwelling: i_upwelling,
                tideFlow: i_tideFlow,
                moonAltitude: i_tide.altitude,
                shoreBearing: shoreBearingInfo,  // [YENİ] levrek kıyı-dik dalga bonusu için (daily loop ile aynı, döngü dışında hesaplandı)
                utcOffsetSeconds                 // K2: saatlik timeMode konum-yerel hesaplansın
            };

            // [YENİ] Anlık (instant) çeken akıntı risk tahmini
            const i_ripRisk = shoreBearingInfo ? calculateRipCurrentRisk({
                waveHeight: i_wave, wavePeriod: i_wavePeriod, windSpeed: i_wind,
                windDir: i_windDir, waveDir: i_waveDirection, shoreBearing: shoreBearingInfo.onshoreBearing
            }) : null;

            const instantResultsMap = new Map();
            for (const [key, fish] of Object.entries(SPECIES_DB || {})) {
                // [4.8] KARA KAPISI. Bu döngü "if (true)" bloğunun içinde ve isLand ile
                // korunmuyordu; günlük döngü (satır ~5431) korunuyor. Sonuç: kara
                // noktasında forecast[].fishList boş dönerken instant.fishList DOLU
                // dönüyordu. 2026-08-11 ölçümü (38.35, 26.50 — CERTAIN_LAND, snap
                // başarısız): instant.score 67.5, 10 tür (Lipsöz 69.5, Trakonya 65.0,
                // Mırmır 62.2). Aynı yanıtta hourlyTimeline[0].score = 0 idi, çünkü o
                // günlük listeden türetiliyor — sunucu kendi kendisiyle çelişiyordu.
                //
                // NEDEN GÖRÜNMÜYORDU: uygulamanın ana ekranı applyLandMode() ile skor
                // kutusunu, gauge'u ve balık listesini gizliyor. AMA ana ekran tek
                // tüketici değil: WidgetUpdateWorker.java:80-109 aynı yanıtı okuyor ve
                // SLOT_SCORE'u isLand'e bakmadan "%68" diye basıyor. Widget koordinatı
                // WidgetConfigActivity'de elle yazılabiliyor (kara denetimi yok).
                //
                // NEDEN break, NEDEN BLOK KAPATILMADI: instant'ın kendisi karada da
                // gerekli — kara ekranındaki hava sıcaklığı/rüzgâr/basınç ve saat
                // kaydırıcısı instant.hourlyTimeline'dan besleniyor (MainActivity:1272,
                // 3409, 3452). Bloğu komple kapatmak kullanıcıyı saatlik veriden günlük
                // ortalamaya düşürürdü — görünür gerileme.
                //
                // NEDEN score null DEĞİL: MainActivity:3395 'double score' primitif,
                // :3413 'score = d.score' otomatik unboxing yapıyor. null göndermek
                // yayındaki APK'da her kara analizinde NullPointerException demek.
                // calcAvgScore([]) zaten {score: 0, dominant: false} döndürüyor
                // (satır ~2513), yani liste boşalınca skor sayısal 0 olur ve
                // hasActiveFish (i_topScore > 0) kendiliğinden false'a döner —
                // hourlyTimeline'ın karada verdiği 0 ile de tutarlı hale gelir.
                // Kalıcı çözüm APK'da: widget isLand'de "—" göstermeli.
                if (isLand) break;
                if (!isInHabitat(fish, lat, lon, regionName)) continue;

                // 3 saatlik pencere ortalaması ile daha stabil skor (gürültü filtreleme)
                const result = calculateFishScore(fish, key, baseParams, lang);
                const smoothedScore = result.finalScore;

                if (smoothedScore > 15) {
                    const scientificName = (fish.scientificName || fish.name).toLowerCase().trim();
                    const currentName = getLoc(fish, 'name', lang);

                    // [DEDÜPLİKASYON MANTIĞI]
                    const existing = instantResultsMap.get(scientificName);
                    let shouldReplace = !existing;

                    if (existing) {
                        const currentIsSpecific = fish.regions && fish.regions.includes(regionName);
                        const existingIsSpecific = existing.fish.regions && existing.fish.regions.includes(regionName);

                        if (currentIsSpecific && !existingIsSpecific) {
                            shouldReplace = true;
                        } else if (!currentIsSpecific && existingIsSpecific) {
                            shouldReplace = false;
                        } else {
                            shouldReplace = smoothedScore > existing.score;
                        }
                    }

                    if (shouldReplace) {
                        let todayHourlyScores = [];
                        let todayBestHour = null;
                        let todayBestHourScore = 0;
                        if (forecast && forecast.length > 0 && forecast[0].fishList) {
                            const todayFish = forecast[0].fishList.find(f => f.key === key);
                            if (todayFish) {
                                todayHourlyScores = todayFish.hourlyScores || [];
                                todayBestHour = todayFish.bestHour || null;
                                todayBestHourScore = todayFish.bestHourScore || 0;
                            }
                        }

                        const result = calculateFishScore(fish, key, baseParams, lang);
                        instantResultsMap.set(scientificName, {
                            score: smoothedScore,
                            fish: fish,
                            data: {
                                key,
                                name: currentName,
                                nameEn: fish.nameEn || fish.name,
                                scientificName: fish.scientificName, photoId: fish.photoId,
                                icon: fish.icon, category: fish.category,
                                targetClass: avSinifi(key),   // 'target' | 'bycatch'
                                peakHours: fish.peakHours,
                                peakHoursDesc: getLoc(fish, 'peakHoursDesc', lang),
                                score: smoothedScore,
                                bestHour: todayBestHour,
                                bestHourScore: todayBestHourScore,
                                hourlyScores: todayHourlyScores,
                                bait: tavsiye(fish, 'bait', lang),
                                method: tavsiye(fish, 'rig', lang),
                                lure: tavsiye(fish, 'lure', lang),
                                rig: tavsiye(fish, 'rig', lang),
                                hook: tavsiye(fish, 'hook', lang),   // iğne numarası — yalnız gösterim (Balıkçılık İpuçları)
                                note: getLoc(fish, 'note', lang),
                                legalSize: boyMetni(fish, lang), reason: result.reason,
                                scoreDetails: result.scoreDetails
                            }
                        });
                    }
                }
            }
            instantFishList = Array.from(instantResultsMap.values()).map(v => v.data);
            instantFishList.sort((a, b) => b.score - a.score);

            // GELİŞMİŞ TAKTİK SİSTEMİ - ANLIK
            let instantTacticKey = "";
            let instantTacticData = null;

            const i_highScoreFish = instantFishList.filter(f => f.score >= 75 && f.category !== "TİCARİ");
            const i_mediumScoreFish = instantFishList.filter(f => f.score >= 55 && f.score < 75 && f.category !== "TİCARİ");
            const { score: i_topScore, dominant: i_isDominant } = calcAvgScore(instantFishList);

            // RISK TABANLI TAKTİK SİSTEMİ - SADECE TEHLİKELER (Dalga Simülasyonunun altı)
            if (i_wave > 3.0) {
                instantTacticKey = "TACTIC_DANGER_WAVE";
                instantTacticData = { warning: true, wave: i_wave.toFixed(1) };
            } else if (i_wave > 2.0) {
                instantTacticKey = "TACTIC_ROUGH_WAVE";
                instantTacticData = { warning: true, wave: i_wave.toFixed(1) };
            } else if (i_weatherCode >= 95) { // Fırtına kodları
                instantTacticKey = "TACTIC_STORM";
                instantTacticData = { warning: true };
            } else if (i_wind > 30) {
                instantTacticKey = "TACTIC_STRONG_WIND";
                instantTacticData = { warning: true, wind: i_wind };
            } else {
                // Risk yoksa taktik kutusunu boş bırakıyoruz (Kullanıcı isteği)
                instantTacticKey = "TACTIC_SAFE";
                instantTacticData = null;
            }

            if (i_isDominant && instantTacticKey === "TACTIC_SAFE") {
                instantTacticKey = "TACTIC_DOMINANT";
                instantTacticData = { dominantNote: baskinTurNotu(lang) };
            }

            instantData = {
                score: i_topScore,
                hasActiveFish: i_topScore > 0, // taktik notu için: uygun tür var mı
                // ÜST KISIM: Sadece İkonlu TR Hava Durumu (Ham veri gelmez)
                weatherSummary: saatlikHavaOzeti(i_weatherCode, lang, i_rain, i_wind, i_precipProb),
                tacticKey: instantTacticKey, tacticData: instantTacticData,
                // «Şimdi» listesi uzun gider — süzgeç açıldığında 10 hedef tür
                // kalabilmesi için. Eski istemciye gönderimde 10'a iniyor.
                fishList: instantFishList.slice(0, UZUN_LISTE_N),
                // KESİLMEMİŞ listeden üretiliyor: uyarı, gösterilen ilk 25 türe
                // değil o hücrenin tamamına bakmalı. Kesilmiş listeden üretseydik
                // eski istemcide (10 tür) uyarı sessizce kaybolurdu.
                ozelUyarilar: ozelUyarilariUret(instantFishList, lang, {
                    derinlik: depthData && depthData.avg,
                    zemin: substrateData,
                    berraklik: i_clarity,
                    dalga: i_wave,
                    // Fetch tavanı uygulanmış dizi (yukarıda yerinde kırpıldı) —
                    // kapalı koyda Karadeniz'in fırtınası uydurulmaz.
                    yatisma: isLand ? null
                        : yatismaPenceresi(marine.hourly?.wave_height, marine.hourly?.time, marineInstantIdx),
                }),
                temp: i_tempWater,
                wave: parseFloat(i_wave.toFixed(2)),
                airTemp: safeNum(weather.hourly?.temperature_2m?.[instantIdx]),
                wind: i_wind,
                windDirection: i_windDir,
                pressure: i_pressure,
                pressureTrend: i_pressureTrend.trend,
                pressureChange: parseFloat((i_pressureTrend.change || 0).toFixed(1)),
                pressureSeries: i_pressureSeries,
                pressureNowIdx: i_pressureNowIdx,
                clarity: i_clarity,
                rain: i_rain,
                cloud: i_cloud + "%",
                moonPhase: i_moon.phase,
                moonPhaseName: getMoonPhaseName(i_moon.phase, lang),
                sstTrend: { trend: i_tempShock.trend, direction: i_tempShock.trendDirection },
                current: i_oceanCurrent !== null ? i_oceanCurrent : i_current,
                currentIsReal: i_oceanCurrent !== null,
                oxygen: parseFloat(i_oxygen.toFixed(1)),
                upwelling: parseFloat(i_upwelling.toFixed(2)),
                tide: gelgitFarkiMetni(marine, marineInstantIdx),   // günlük gerçek gelgit farkı (m); yoksa null → "—"
                salinity: salinity,
                wavePeriod: parseFloat(i_wavePeriod.toFixed(1)),
                swellHeight: parseFloat(i_swellHeight.toFixed(2)),
                swellDirection: i_swellWaveDir,
                currentDirection: i_oceanCurrentDir,
                cape: parseFloat(i_cape.toFixed(0)),
                capeAlert: capeAlertLevel(i_cape, i_weatherCode, i_precipProb, i_rain), // sadece gerçek fırtına kanıtıyla
                tempShock: i_tempShock.shock ? i_tempShock : null,
                acclimTemp: i_tempShock.acclimTemp,   // şok null'lansa da uyum korunmalı
                thermoclineDepth: i_thermoclineDepth,
                waterProfile: isLand ? null : denizProfiliBul(lat, lon, now, { dip: depthData.avg, yuzey: i_tempWater, bolge: regionName }),
                moonlightIntensity: parseFloat(i_moonlightIntensity.toFixed(2)),
                chlorophyll: chlorophyllData ? {
                    value: chlorophyllData.chlorophyll,
                    date: chlorophyllData.date,
                    daysAgo: chlorophyllData.daysAgo,
                    stale: chlorophyllData.stale || false
                } : null,
                timeMode: i_timeMode,
                // YENİ (1F)
                windGust: Math.round(i_windGust),
                precipProb: i_precipProb,
                waveDirection: i_waveDirection,
                // [DALGA YÖNÜ] Bkz. acikSuYayiGetir başlığındaki açıklama.
                // waveDirection DEĞİŞMEDİ (skor girdisi). Bunlar ek alan:
                //   waveDirectionAdjusted : kaynak yönü karaya düşüyorsa yeni değer, yoksa null
                //   waveDirectionShiftDeg : kaç derece kaydırıldı (şeffaflık)
                //   openWaterSectors      : 16 sektörün kaçı açık su (null = bilinmiyor)
                waveDirectionAdjusted: (function () {
                    const d = dalgaYonuDuzelt(i_waveDirection, acikSuYayi, depthData.avg, i_wavePeriod, shoreBearingInfo?.onshoreBearing);
                    return d ? d.yon : null;
                })(),
                waveDirectionShiftDeg: (function () {
                    const d = dalgaYonuDuzelt(i_waveDirection, acikSuYayi, depthData.avg, i_wavePeriod, shoreBearingInfo?.onshoreBearing);
                    return d ? d.kaydirma : null;
                })(),
                waveDirectionReason: (function () {
                    const d = dalgaYonuDuzelt(i_waveDirection, acikSuYayi, depthData.avg, i_wavePeriod, shoreBearingInfo?.onshoreBearing);
                    return d ? d.sebep : null;   // SIG_SU | KARA_KAYNAK | null
                })(),
                openWaterSectors: (acikSuYayi && Array.isArray(acikSuYayi.acik)) ? acikSuYayi.acik.length : null,
                windWaveHeight: parseFloat(i_windWaveHeight.toFixed(2)),
                swellPeriod: parseFloat(i_swellPeriod.toFixed(1)),
                visibility: i_visibility,
                weatherCode: i_weatherCode,
                // [2026-08-14] İkinci argüman eksik listesini TOPLAR. Kullanıcı
                // "%68" görüp neyin eksik olduğunu bilemiyordu; istemci artık
                // "Klorofil (uydu) alınamadı" gibi somut satırlar gösteriyor.
                // Liste, cezayı veren satırın kendisinden geliyor — ayrı bir
                // fonksiyonda üretilseydi zamanla cezalardan kayardı.
                confidence: calculateConfidence({
                    tempWater: i_tempWater,
                    wave: i_waveRaw,
                    wavePeriod: i_wavePeriod,
                    chlorophyll: chlorophyllData ? chlorophyllData.chlorophyll : null,
                    chlorophyllStale: chlorophyllData ? chlorophyllData.stale : true,
                    oceanCurrent: i_oceanCurrent,
                    depth: depthData ? depthData.avg : null,
                    gridDistance: gridDistanceKm,
                    basinMismatch: havzaUyusmazligi,
                    waveCapped: !!(fetchTavan && fetchTavan.kirpilanSaat > 0),
                    waveDirection: i_waveDirection,
                    visibility: i_visibility
                }, _kaliteEksikleri),
                ripCurrentRisk: buildRipCurrentWarning(i_ripRisk, lang), // [YENİ] additive — shoreBearingInfo yoksa null
                shoreBearing: serializeShoreBearing(shoreBearingInfo)    // [YENİ] kıyı geometrisi — simülasyon çizimi için
            };
        }

        // ── TIME SLIDER İÇİN SAATLİK ZAMAN ÇİZELGESİ (HOURLY TIMELINE) ──
        if (instantData) {
            const instantDate = now;
            const i_moon = SunCalc.getMoonIllumination(instantDate);
            const hourlyTimeline = [];
            // Rüzgâr Kalkanı — hourlyTimeline ile AYNI indeks (hourOffset).
            const kalkanSaatleri = [];

            for (let h = 0; h < 24; h++) {
                // [DÜZELTME 4.11] Eskiden sabit 24 idi. Bu rotanın her yerinde
                // hourlyOffset kullanılıyor (günlük döngü, instant, fish-search);
                // atlanan tek yer burasıydı ve bir sonraki satırdaki marine indeksi
                // zaten dinamik offset kullanıyordu — aynı döngünün iki satırı
                // tutarsızdı. raw_weather önbelleği yalnız ızgara hücresine göre
                // anahtarlandığı için (tarih/saat yok), önbellek gece yarısından
                // önce dolup sonra okunduğunda findTodayIndex doğru offseti (48)
                // verirken bu satır 24 okuyor ve BİR GÜN ÖNCESİNİN saatlik verisini
                // gösteriyordu.
                const wIdx = hourlyOffset + correctedClickHour + h; // weather
                const mIdx = marineHourlyOffset + correctedClickHour + h; // marine

                if (!weather.hourly?.time || wIdx >= weather.hourly.time.length) break;

                const totalHours = correctedClickHour + h;
                const dayIdx = Math.floor(totalHours / 24);
                const hourInDay = totalHours % 24;

                const currentForecast = (forecast && forecast[dayIdx]) ? forecast[dayIdx] : (forecast ? forecast[0] : null);
                
                let top3ForHour = [];
                if (currentForecast && currentForecast.fishList) {
                    const EXCLUDED = ['İSTİLACI', 'KORUMA', 'TİCARİ'];
                    const eligible = currentForecast.fishList.filter(f => !EXCLUDED.includes(f.category));
                    top3ForHour = eligible.map(f => {
                        const hScores = f.hourlyScores;
                        const hourScore = (hScores && hourInDay < hScores.length)
                            ? hScores[hourInDay]
                            : f.score;
                        return { ...f, score: hourScore };
                    }).filter(f => f.score > 0)
                      .sort((a, b) => b.score - a.score)
                      .slice(0, 3);
                }

                // calcAvgScore mantığı ile SAATLİK skoru hesapla.
                // ESKİ HATA: uygun tür yokken hScore anlık skora (instantData.score)
                // düşüyordu → taktik notu "bereketli av olabilir!" diyordu ama liste
                // boştu. Artık: liste biliniyorsa ve uygun tür yoksa skor 0 +
                // hasActiveFish=false (dürüst nötr mesaj). Liste bilinmiyorsa (veri
                // boşluğu) iddia etmeyip anlık skora düşüyoruz.
                const fishListKnown = !!(currentForecast && Array.isArray(currentForecast.fishList));
                let hScore;
                let hHasActiveFish;
                if (top3ForHour.length >= 3) {
                    hScore = (top3ForHour[0].score * 0.60) + (top3ForHour[1].score * 0.30) + (top3ForHour[2].score * 0.10);
                    hHasActiveFish = true;
                } else if (top3ForHour.length === 2) {
                    hScore = (top3ForHour[0].score * 0.70) + (top3ForHour[1].score * 0.30);
                    hHasActiveFish = true;
                } else if (top3ForHour.length === 1) {
                    hScore = top3ForHour[0].score;
                    hHasActiveFish = true;
                } else if (fishListKnown) {
                    hScore = 0;                  // liste var ama uygun tür yok → dürüst
                    hHasActiveFish = false;
                } else {
                    hScore = instantData.score;  // veri boşluğu → iddia etme
                    hHasActiveFish = true;
                }
                hScore = Math.min(100, Math.max(0, hScore));

                // [2026-12-29] Model bu saat için su sıcaklığı vermiyorsa (Hazar'ın tamamı) 0 °C
                // yazılıyordu; "Şimdi" 10,5 derken çizelge 0 diyordu. Artık anlık değer. Model
                // varsa anlıktaki uydu düzeltmesi aynen taşınır → ilk saat "Şimdi" ile aynı.
                const _hHam = marine.hourly?.sea_surface_temperature?.[mIdx];
                const _simdiHam = marine.hourly?.sea_surface_temperature?.[marineHourlyOffset + correctedClickHour];
                const _anlikSu = safeNum(instantData.temp, 0);
                const hSst = (typeof _hHam === 'number' && typeof _simdiHam === 'number')
                    ? _hHam + (_anlikSu - _simdiHam) : _anlikSu;
                const hWind = safeNum(weather.hourly?.wind_speed_10m?.[wIdx]);
                const hWave = safeNum(marine.hourly?.wave_height?.[mIdx]);

                // Gelgit (Tide) simülasyonu
                const targetDate = new Date(instantDate.getTime() + h * 60 * 60 * 1000);
                const tidePos = SunCalc.getMoonPosition(targetDate, lat, lon);
                const tideAmp = 1.0 + Math.abs(Math.cos(i_moon.phase * Math.PI * 2)) * 0.5;
                const tideFlow = parseFloat((tideAmp * Math.abs(Math.sin(tidePos.altitude)) * 1.5).toFixed(2));

                // Berraklık (Clarity) simülasyonu
                // [2026-10-06] Eskiden anlık berraklıktan (dalga/rüzgâr cezası ZATEN düşülmüş) bir
                // kez daha ceza düşülüyordu: "Şimdi"de anlık 87, çizelge 77. Artık her saat anlıkla
                // AYNI fonksiyon (klorofil dahil); h=0 doğrudan anlık değer. hRain bu satırdan SONRA
                // tanımlı → yağış burada doğrudan okunur (TDZ hatası olmasın).
                const hClarity = (h === 0 && typeof instantData.clarity === 'number')
                    ? instantData.clarity
                    : Math.round(calculateClarity(hWave, hWind, safeNum(weather.hourly?.precipitation?.[wIdx]),
                        (instantData.chlorophyll && typeof instantData.chlorophyll.value === 'number') ? instantData.chlorophyll.value : null));

                // Oksijen (Oxygen) simülasyonu
                const baseO2 = instantData.oxygen || 7.5;
                const tempDiff = hSst - (instantData.temp || 20);
                const hOxygen = parseFloat(Math.max(3.0, Math.min(12.0, baseO2 - (tempDiff * 0.12))).toFixed(1));

                // Upwelling simülasyonu
                // [2026-10-06] `instantData.upwelling || 0.1` anlık 0 iken 0,1 UYDURUYORDU (rüzgâr 7 km/s'de
                // "0,10 ZAYIF"); 12 km/s eşiği ve yön uygulanmıyordu. Artık anlıkla AYNI fonksiyon, o saatin
                // rüzgârıyla; yön de anlıktaki gibi o saatin yönü (29 Ara). h=0 doğrudan anlık değer.
                // (43a105f burada kardeş bloktaki i_windDir'i kullanıp canlıyı düşürmüştü — o değişken
                // bu blokta YOK; regionName 7565'te aynı düzeyde tanımlı, weather blokta kullanılıyor.)
                const hUpwelling = (h === 0 && typeof instantData.upwelling === 'number')
                    ? instantData.upwelling
                    : parseFloat(calculateUpwelling(hWind, safeNum(weather.hourly?.wind_direction_10m?.[wIdx],
                        safeNum(weather.daily?.wind_direction_10m_dominant?.[1])), regionName).toFixed(2));

                const hCode = safeNum(weather.hourly?.weather_code?.[wIdx], 0);
                const hRain = safeNum(weather.hourly?.precipitation?.[wIdx]);
                const hSummary = saatlikHavaOzeti(hCode, lang, hRain, hWind, safeNum(weather.hourly?.precipitation_probability?.[wIdx]));

                hourlyTimeline.push({
                    hourOffset: h,
                    time: weather.hourly.time[wIdx],
                    score: parseFloat(hScore.toFixed(1)),
                    wind: Math.round(hWind),
                    windDirection: safeNum(weather.hourly?.wind_direction_10m?.[wIdx]),
                    windGust: Math.round(safeNum(weather.hourly?.wind_gusts_10m?.[wIdx])),
                    wave: parseFloat(hWave.toFixed(2)),
                    waveDirection: safeNum(marine.hourly?.wave_direction?.[mIdx]),
                    // [DALGA YÖNÜ] Kaydırıcı bu diziden besleniyor; düzeltilmiş
                    // alan burada da olmazsa kaydırıcı oynayınca çizim ham yöne
                    // geri döner ve aynı an için iki farklı yön görünür.
                    waveDirectionAdjusted: (function () {
                        const d = dalgaYonuDuzelt(safeNum(marine.hourly?.wave_direction?.[mIdx]),
                            acikSuYayi, depthData.avg, safeNum(marine.hourly?.wave_period?.[mIdx]), shoreBearingInfo?.onshoreBearing);
                        return d ? d.yon : null;
                    })(),
                    temp: parseFloat(hSst.toFixed(1)),
                    airTemp: safeNum(weather.hourly?.temperature_2m?.[wIdx]),
                    pressure: Math.round(safeNum(weather.hourly?.surface_pressure?.[wIdx], 1013)),
                    rain: safeNum(weather.hourly?.precipitation?.[wIdx]),
                    cloud: safeNum(weather.hourly?.cloud_cover?.[wIdx]) + "%",
                    // [madde 8 — 2026-08-11] Görüş mesafesi saatlik olarak Open-Meteo'dan
                    // ZATEN çekiliyordu (weatherUrl'de hourly=...,visibility,...) ama
                    // timeline'a konmuyordu. İstemci bu boşluğu bulut oranından TÜRETEREK
                    // dolduruyordu (MainActivity:1437 → vis - cCover*0.10), ve bu türetme
                    // "Şimdi"de de çalıştığı için aynı an için İKİ FARKLI SAYI çıkıyordu:
                    // ilk açılışta instant.visibility = 41, slider'ı oynatıp Şimdi'ye
                    // dönünce 41 - 3 = 38. Kullanıcı bildirdi. Klorofildeki (0.20 ↔ 0)
                    // hatanın birebir aynısı — kaynak: "bilinmeyeni hesapla doldurmak".
                    // Open-Meteo'nun visibility'si zaten sis/pus/yağışı içeren meteorolojik
                    // görüş mesafesidir; üstüne bulut düşmek çift sayım olur.
                    // Veri yoksa null gider (§2.1) — istemci o zaman kendi tahminine düşer.
                    visibility: (typeof weather.hourly?.visibility?.[wIdx] === 'number')
                        ? weather.hourly.visibility[wIdx] : null,
                    wavePeriod: parseFloat(safeNum(marine.hourly?.wave_period?.[mIdx]).toFixed(1)),
                    swellHeight: parseFloat(safeNum(marine.hourly?.swell_wave_height?.[mIdx]).toFixed(2)),
                    swellPeriod: parseFloat(safeNum(marine.hourly?.swell_wave_period?.[mIdx]).toFixed(1)),
                    swellDirection: safeNum(marine.hourly?.swell_wave_direction?.[mIdx]),
                    current: parseFloat(safeNum(akintiMs(marine.hourly?.ocean_current_velocity?.[mIdx])).toFixed(2)),
                    currentDirection: safeNum(marine.hourly?.ocean_current_direction?.[mIdx]),
                    tide: denizSeviyesi(marine, mIdx),   // gerçek deniz seviyesi (m); yoksa null → istemci "veri yok"
                    clarity: hClarity,
                    oxygen: hOxygen,
                    upwelling: hUpwelling,
                    salinity: instantData.salinity || 38.0,
                    // [DÜZELTME] Eskiden klorofil bilinmiyorken 0.2 UYDURULUYORDU. Bu,
                    // aynı an için iki farklı sayı üretiyordu: ilk açılışta refreshScore
                    // timeline'daki 0.2'yi alıyor (MainActivity:3473), kullanıcı slider'ı
                    // oynatıp "Şimdi"ye dönünce ise instant.chlorophyll (null) okunuyor ve
                    // 0 gösteriliyordu. Kullanıcı bunu bildirdi: "0,20 gösteriyor, slider'ı
                    // kaydırıp dönünce 0 oluyor."
                    // Artık bilinmeyen bilinmeyen olarak gidiyor. Alan zaten Double (nullable)
                    // ve istemcideki tüm okumaları null korumalı — eski APK kırılmaz.
                    // İstemcinin null'ı 0'a çevirmesi ayrı bir kusur, madde 4.15.
                    plankton: (instantData.chlorophyll && typeof instantData.chlorophyll.value === 'number')
                        ? instantData.chlorophyll.value
                        : null,
                    weatherCode: hCode,
                    weatherSummary: hSummary,
                    // [2026-08-23] Burada İKİNCİ bir `visibility` vardı:
                    //     visibility: safeNum(weather.hourly?.visibility?.[wIdx], 20000),
                    // Aynı nesnede iki kez geçtiği için JS SON yazılanı alıyordu ve
                    // yukarıdaki (~7431) §2.1 düzeltmesi — "veri yoksa null gider" —
                    // ÖLÜ KODDU: görüş mesafesi bilinmiyorken hâlâ 20 km uyduruluyordu.
                    // Silindi; artık yukarıdaki dürüst satır çalışıyor.
                    //
                    // YAYINDAKİ APK GÜVENLİ: alan üç modelde de `Double` (kutulanmış)
                    // ve yedi okuma yerinin hepsi `!= null` korumalı
                    // (MainActivity 1886, 1890, 1896, 2000, 4873, 4905, 5024) —
                    // null gelince kendi 20.0 varsayılanına düşüyorlar.
                    cape: safeNum(weather.hourly?.cape?.[wIdx]),
                    // capeAlert daha önce timeline'a EKLENMİYORDU → oraj/yıldırım
                    // güvenlik uyarısı saatlik slider'da hiç görünmüyordu. Artık
                    // her saat için hesaplanıyor.
                    capeAlert: capeAlertLevel(
                        safeNum(weather.hourly?.cape?.[wIdx]),
                        hCode,
                        safeNum(weather.hourly?.precipitation_probability?.[wIdx]),
                        hRain),
                    hasActiveFish: hHasActiveFish
                });
                // Ham diziden okunuyor, safeNum'dan DEĞİL: safeNum eksik yönü 0'a
                // (kuzey) çevirir ve kart kuzeye bakan kıyıyı uydururdu.
                kalkanSaatleri.push(ruzgarKalkaniSaati(acikSuYayi,
                    weather.hourly?.wind_speed_10m?.[wIdx],
                    weather.hourly?.wind_direction_10m?.[wIdx]));
            }
            instantData.hourlyTimeline = hourlyTimeline;
            // Yalnız en az bir saat hesaplanabildiyse gönderilir; yoksa alan HİÇ
            // olmaz (istemci kartı gizler). Karada acikSuYayi zaten null.
            if (kalkanSaatleri.some(x => x)) instantData.ruzgarKalkani = { saatler: kalkanSaatleri };
        }


        // ── PRO VERİSİ SIFIRLAMA: Premium olmayan kullanıcılara detaylı veri gönderme ──
        // Sanitization işlemi artık applySanitization() içinde yapılıyor.
        // Önbelleğe (cache) mutlaka HAM VERİ kaydedilmeli.

        // [YENİ] Kıyı yerleşim etiketi — bulunursa "Kuşadası Açıkları" gibi ince taneli bir
        // isim gösterilir; bulunamazsa (açık deniz vb.) eskisi gibi basin adına (EGE vb.) düşer.
        // Bilimsel regionName (tür eşleşmesi, tuzluluk, rüzgar mantığı) ETKİLENMEZ.
        const displayRegion = getCoastalLocality(lat, lon, lang) || (i18n(lang).regions[regionName] || regionName);

        const rawResponseData = {
            version: "F.I.S.H. v3.0", region: displayRegion, isLand, landReason, clickHour: correctedClickHour,
            lat: parseFloat(lat), lon: parseFloat(lon),
            // Karada bathymetri POZİTİFTİR (rakım). Eski kod abs() alıp derinlik diye
            // gönderiyordu; istemci onu "derinlik" olarak gösterebiliyordu. {avg:null} zaten
            // bugün de oluşan bir durum (bathymetri çekilemediğinde), yani istemci için yeni
            // bir şekil değil — güvenli.
            depth: elevationM != null ? { avg: null, min: null, max: null } : depthData,
            elevation: elevationM,   // kara ise rakım (m), deniz ise null — derinlikle KARIŞTIRILMAZ
            substrate: substrateData, // EMODnet Seabed Habitats dip yapısı
            snapInfo,                // null veya { distanceM, snapLat, snapLon } — kıyı snap bilgisi
            gridDistanceKm: parseFloat(gridDistanceKm.toFixed(2)), // Marine API grid sapması (km)
            gridWarning: gridDistanceKm > 10,                      // true ise veri 10km+ uzak noktadan

            // [2026-08-14] VERİ KALİTESİNİN SEBEBİ — YENİ ALANLAR, eski APK
            // görmezden gelir (yanıt sözleşmesi: alan eklemek güvenli).
            //
            // "Veri kalitesi düşük" tek başına kullanıcıya hiçbir şey söylemiyor.
            // Bu alanlar NEDEN düşük olduğunu taşıyor ki istemci somut cümle
            // kurabilsin: "Dalga verisi 22 km uzaktaki Karadeniz noktasından —
            // kapalı su için fiziksel tavan uygulandı."
            //
            // basinMismatch: ızgara düğümü BAŞKA deniz havzasında. Boğaz'ın
            // kuzeyi Karadeniz'in, güneyi Marmara'nın düğümünü kullanıyor.
            basinMismatch: havzaUyusmazligi,
            pointBasin: getRegion(lat, lon),
            dataBasin: (marine && marine.latitude != null)
                ? getRegion(marine.latitude, marine.longitude) : null,

            // qualityReasons: güven puanını DÜŞÜREN her kalemin anahtarı.
            // calculateConfidence'ın kendisi dolduruyor — ceza satırı ile liste
            // aynı yerde, birbirinden kayamaz.
            // Anahtarlar: tempWater, wave, depth, wavePeriod, chlorophyll,
            // chlorophyllStale, oceanCurrent, waveDirection, visibility,
            // gridDistance, basinMismatch, waveCapped
            qualityReasons: _kaliteEksikleri,

            // waveCap: kapalı suda fetch tavanı uygulandıysa ayrıntısı.
            // applied=false ise hiçbir değer değişmemiştir (model zaten tavanın
            // altındaydı). null ise tavan hiç hesaplanmadı (açık deniz / veri yok).
            waveCap: fetchTavan ? {
                applied: (fetchTavan.kirpilanSaat || 0) > 0,
                capM: parseFloat(fetchTavan.tavanM.toFixed(2)),
                fetchKm: fetchTavan.fetchKm,
                openDirs: fetchTavan.acikYon,      // 16 yönün kaçı 8 km'de açık
                originalMaxM: fetchTavan.enBuyukOnce
                    ? parseFloat(fetchTavan.enBuyukOnce.toFixed(2)) : null,
                hours: fetchTavan.kirpilanSaat || 0
            } : null,

            apiGrid: (marine && marine.latitude) ? { lat: marine.latitude, lon: marine.longitude } : null,
            // [VERİ NOKTASI] YENİ ALANLAR — eski APK görmezden gelir (alan eklemek güvenli).
            // İstemci bunlarla model HÜCRESİNİ çizebilir; nokta çizmek, olmayan bir
            // kesinlik ima ediyordu ve merkezi karaya düştüğünde saçma görünüyordu.
            weatherGrid: (weather && weather.latitude != null)
                ? { lat: weather.latitude, lon: weather.longitude } : null,
            weatherGridDistanceKm: weatherGridDistanceKm != null
                ? parseFloat(weatherGridDistanceKm.toFixed(2)) : null,
            // Hücre kenar uzunlukları (derece). Yansıtılan koordinatlardan ölçüldü:
            // marine düğümleri 1/24° (≈4,6 km), hava düğümleri 1/16° (≈6,9 km)
            // katlarına oturuyor. Open-Meteo çözünürlüğü değişirse kare biraz
            // kayar — yalnız görsel, veriye etkisi yok.
            gridCellDeg: { marine: 1 / 24, weather: 1 / 16 },
            forecast: forecast,
            instant: instantData,
            // [4.9] Hangi kaynakların bu istekte gelebildiği. YENİ ALAN — eski APK
            // görmezden gelir (yanıt sözleşmesi: alan eklemek güvenli).
            //
            // AMACI KULLANICIYA "EKSİK VERİ" DEMEK DEĞİL. NOAA gelmediğinde uygulama
            // boş kalmıyor; uydu SST yerine Open-Meteo SST (~10 km) kullanılıyor, o da
            // gerçek bir ölçüm. Bu alan istemcinin "birkaç saniye sonra tekrar isteyip
            // daha iyi veriyle skoru tazeleyeyim mi?" kararını verebilmesi için var.
            dataQuality: {
                satelliteSst: sstSat !== null,      // false → Open-Meteo SST kullanıldı
                chlorophyll: chlorophyllData != null // false → klorofil katmanı yok
            },
            // [2026-10-25] Yol haritası md. 6 — Veri kalitesi penceresindeki "VERİ KAYNAKLARI".
            // Sunucu kaynağı ve yaşı zaten biliyordu, istemciye yalnız boolean gidiyordu.
            // Ek çağrı YOK. Yalnız v52+ (veriKaynagiKapisi). Kara noktada null.
            dataSources: isLand ? null : veriKaynaklari(sstSat, sstUyduPayi, chlorophyllData),
            isPro: true              // Ham veri her zaman "Tam/Açık" veridir.
        };

        if (karaGeciciNeden) {   // kara ya da derinliği bulunamamış deniz: geçici sonuç
            console.log(`[KARA] (${(+lat).toFixed(2)},${(+lon).toFixed(2)}) sonuç saklanmadı — ${karaGeciciNeden}`);
        } else {
            cache.set(cacheKey, rawResponseData);
        }
        // Ham API verisini de sakla — bir sonraki kullanıcı OM'a gitmesin
        if (weather) cache.set(`raw_weather_${gLat}_${gLon}`, weather, 10800);
        if (marine && marine.hourly?.sea_surface_temperature) {
            cache.set(`raw_marine_${gLat}_${gLon}`, marine, 10800);
        }

        res.json(_gonder(rawResponseData));

        // [4.9] Yanıt GÖNDERİLDİKTEN SONRA: NOAA 2 saniyede yetişemediyse arka planda
        // uzun timeout ile bir kez daha dene ve önbelleğe yaz. Kullanıcı beklemiyor;
        // kazanan bir sonraki istek (veya kullanıcının yeniden dokunması) oluyor.
        // await EDİLMEZ, hata yutulur — açık isteği ne yavaşlatır ne düşürür.
        // cacheKey de veriliyor: başarılı olursa o kayıt düşürülür, yoksa istemcinin
        // tekrar denemesi 3 saat boyunca aynı eski gövdeyi görür (bkz. fonksiyon içi not).
        if (sstSat === null && !isLand) {
            refreshSatelliteSSTInBackground(lat, lon, logUser, cacheKey);
        }

    } catch (error) {
        console.error("API Error:", error);
        res.status(500).json({ error: error.message });
    }
});

// ═══════════════════════════════════════════════════════════════════════════
// BALIK ARAMA API — Tüm türleri listele + seçilen türün detaylı skorunu ver
// ═══════════════════════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════════════════
// DUYURU — uygulama açılışında gösterilecek tek cümlelik mesaj
// ═══════════════════════════════════════════════════════════════════════════
// AMAÇ: APK çıkarmadan kullanıcıya bir şey söyleyebilmek. Örnek: "Analiz motoru
// güncellendi, artık kıyıda daha isabetli skor üretiyor."
//
// ⚠️ BİLDİRİM (PUSH) DEĞİLDİR. FCM'e dokunmaz — telefonda bildirim çıkmaz.
//    Kullanıcı uygulamayı AÇTIĞINDA küçük bir kutuda görür, kapatır, biter.
//
// KAYNAK: Render ortam değişkenleri. Firestore DEĞİL — ilk tasarım Firestore
// dokümanıydı ama Console'da iç içe map girmek pratikte zahmetli çıktı.
// Burada her şey DÜZ METİN: JSON yok, tip seçimi yok, iç içe yapı yok.
//
//   DUYURU_ID        zorunlu  "2026-08-16-kiyi-skoru"
//                             İstemci "bunu gösterdim" diye bunu kaydeder.
//                             ⚠️ Metni değiştirip ID'yi aynı bırakırsan mesajı
//                             görmüş kullanıcı YENİSİNİ GÖRMEZ.
//   DUYURU_TR        en az biri dolu olmalı
//   DUYURU_EN
//   DUYURU_ES
//   DUYURU_EL
//   DUYURU_BASLANGIC isteğe bağlı  "2026-08-16 10:30"  → o ana kadar gönderilmez
//   DUYURU_BITIS     isteğe bağlı  "2026-08-20 23:59"  → sonrasında kendiliğinden söner
//
// SAAT DİLİMİ TUZAĞI: Render UTC çalışıyor. Saat dilimi yazılmamış tarihler
// TÜRKİYE saati (UTC+3) sayılır — "10:30" yazınca Türkiye'de 10:30'da çıkar.
// Bu tuzak COMEBACK_CAMPAIGN_END'de bir kez yaşandı; burada baştan kapatıldı.
// Açıkça yazmak istersen "2026-08-16T10:30:00+03:00" biçimi de kabul edilir.
//
// Duyuruyu kaldırmak: DUYURU_ID'yi boşalt (veya DUYURU_BITIS'i geçmişe al).
// Kılavuz: DUYURU-KILAVUZU.md

/**
 * Tarih metnini ms'ye çevirir. Saat dilimi belirtilmemişse TÜRKİYE saati sayar.
 * Geçersizse null döner — geçersiz tarih yüzünden duyuru kaybolmasın diye
 * çağıran taraf null'ı "sınır yok" olarak yorumluyor.
 */
function duyuruZaman(metin) {
    if (typeof metin !== 'string') return null;
    const s = metin.trim();
    if (!s) return null;
    // Sonda Z veya ±HH:MM yoksa Türkiye saati varsay
    const dilimVar = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(s);
    const norm = (dilimVar ? s : s.replace(' ', 'T') + '+03:00').replace(' ', 'T');
    const t = Date.parse(norm);
    return isFinite(t) ? t : null;
}

/** Dilde metin seç: istenen dil → İngilizce → Türkçe. Hiçbiri yoksa null. */
function duyuruMetniSec(lang) {
    const hepsi = {
        tr: process.env.DUYURU_TR,
        en: process.env.DUYURU_EN,
        es: process.env.DUYURU_ES,
        el: process.env.DUYURU_EL
    };
    for (const l of [lang, 'en', 'tr']) {
        const v = hepsi[l];
        if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return null;
}

app.get('/api/announcement', (req, res) => {
    try {
        const lang = String(req.query.lang || 'tr').slice(0, 5);
        const id = String(process.env.DUYURU_ID || '').trim();
        if (!id) return res.json({});

        const now = Date.now();
        const bas = duyuruZaman(process.env.DUYURU_BASLANGIC);
        const son = duyuruZaman(process.env.DUYURU_BITIS);
        if (bas !== null && now < bas) return res.json({});
        if (son !== null && now > son) return res.json({});

        const metin = duyuruMetniSec(lang);
        if (!metin) return res.json({});

        return res.json({ id, text: metin });
    } catch (e) {
        // Bu uç kullanıcıya görünen ilk isteklerden biri; burada atılan hata
        // uygulamayı AÇILIŞTA vurur. Duyuru gitmesin, açılış bozulmasın.
        console.warn('[DUYURU] hata:', e && e.message);
        return res.json({});
    }
});


app.get('/api/species-list', (req, res) => {
    const lang = req.query.lang || 'tr';
    if (!SPECIES_DB) return res.status(503).json({ error: i18n(lang).errors.dbLoading });
    const speciesResultsMap = new Map();
    Object.entries(SPECIES_DB).forEach(([key, fish]) => {
        // ┌─ BÖLGESİZ TÜR ARAMAYA GİRMEZ [2026-09-02] ────────────────────────┐
        // │ SPECIES_DB'nin 877 kaydının 632'sinde `regions` BOŞ. Bunlar       │
        // │ açılmamış bölgeler için hazırda bekleyen paketler (brazil,        │
        // │ thailand, redsea, idn, esp…) ve canlı türlerin ölü kopyaları.     │
        // │ Skor motoru bölgeye göre süzdüğü için HİÇBİRİ hiçbir kullanıcının │
        // │ listesinde çıkamaz — ama arama listesi onları sunuyordu.          │
        // │                                                                   │
        // │ SAHADA GÖRÜLDÜ: "Akya" araması 8 sonuç veriyordu; 7'si Türkiye'de │
        // │ asla çıkamayacak kayıtlardı (esp_medregal "Sarıkuyruk Akya",      │
        // │ redsea/safrica/uae varyantları). Sahibi ikisini mükerrer sanıp    │
        // │ "yanlış olanı silelim" dedi — mükerrer değillerdi, biri İspanya   │
        // │ paketinden sızıyordu.                                             │
        // │                                                                   │
        // │ Kullanıcı böyle bir türü seçerse /api/fish-search onu hiçbir      │
        // │ noktada bulamaz: çıkmaz sokak. Aramada olmaları zarar, fayda yok. │
        // │                                                                   │
        // │ ÖLÇÜLDÜ: yanıt 566 → 180 tür. "Akya" araması 8 → 3, Türkçe olan  │
        // │ başta; kalan ikisi gerçekten canlı (NZ, BAE) ve o bölgelerin      │
        // │ kullanıcısı için doğru sonuç.                                     │
        // │                                                                   │
        // │ NEDEN BÖLGEYE GÖRE DEĞİL, VARLIĞA GÖRE: bu uç konum almıyor,      │
        // │ yalnız `lang`. Kullanıcının bölgesini bilmiyoruz, o yüzden        │
        // │ "hiçbir bölgede yok" olanlar eleniyor — "senin bölgende yok"      │
        // │ olanlar değil. NZ kullanıcısı NZ türlerini aramaya devam eder.    │
        // └───────────────────────────────────────────────────────────────────┘
        if (!Array.isArray(fish.regions) || fish.regions.length === 0) return;

        const scientificName = (fish.scientificName || fish.name).toLowerCase().trim();
        const currentName = getLoc(fish, 'name', lang);

        // Arama listesinde Türkçe isme sahip olanı (yerel) tercih et
        const existing = speciesResultsMap.get(scientificName);
        let shouldReplace = !existing;
        if (existing) {
            // Eğer yeni gelenin ismi Türkçe karakterler içeriyorsa veya diğeri global ise
            const currentIsLocal = !key.includes('_') || fish.regions?.length > 0;
            const existingIsLocal = !existing.key.includes('_') || existing.fish.regions?.length > 0;
            if (currentIsLocal && !existingIsLocal) shouldReplace = true;
        }

        if (shouldReplace) {
            speciesResultsMap.set(scientificName, {
                key,
                fish,
                data: {
                    key,
                    name: currentName,
                    nameEn: fish.nameEn || fish.name,
                    icon: fish.icon,
                    category: fish.category,
                    regions: fish.regions,
                    depth: fish.depth,
                    seasons: fish.seasons
                }
            });
        }
    });
    const list = Array.from(speciesResultsMap.values()).map(v => v.data);
    res.json(list);
});


app.get('/api/fish-search', async (req, res) => {
    try {
        const lang = getLang(req);
        const { lat, lon, fishKey } = req.query;
        if (!lat || !lon || !fishKey) {
            return res.status(400).json({ error: i18n(lang).errors.missingParams });
        }

        // 🛡️ AUTH & KOTA KONTROLÜ
        if (!req.user) {
            return res.status(401).json({ error: i18n(lang).errors.authRequired });
        }

        // PRO veya Grace Period değilse kota kontrolü yap
        if (!req.isPremium && !req.isGracePeriod) {
            const uid = req.user.uid;
            const today = new Date().toISOString().split('T')[0];
            const docId = `${uid}_${today}`;

            if (db) {
                const usageDoc = await db.collection('clickUsage').doc(docId).get();
                const count = usageDoc.exists ? (usageDoc.data().count || 0) : 0;
                if (count >= FREE_DAILY_CLICKS) {
                    return res.status(403).json({
                        message: i18n(lang).errors.limitExceeded
                    });
                }
            }
        }

        const fish = SPECIES_DB[fishKey];
        if (!fish) {
            return res.status(404).json({ error: i18n(lang).errors.fishNotFound });
        }

        // NaN + aralık kontrolü — bu rotada eskiden koordinat sayısal doğrulaması yoktu
        // (parseFloat("abc") → NaN sessizce ilerliyordu). Geçerli koordinatlar etkilenmez.
        if (!isValidLatLon(parseFloat(lat), parseFloat(lon))) {
            return res.status(400).json({ error: i18n(lang).errors.invalidCoords });
        }
        const latF = parseFloat(lat).toFixed(4);
        const lonF = parseFloat(lon).toFixed(4);
        const now = new Date();
        let clickHour = now.getHours(); // UTC saati — weather fetch sonrası düzeltilir

        // ── OFFLİNE KONUM ANALİZİ ─────────────────────────────────────────
        const offlineAnalysis = analyzeLocationOffline(latF, lonF);
        // [§7.3 bulgu B] Bu uçtaki INLAND reddi planda gözden kaçmıştı. Yamanmazsa
        // kullanıcı göl üzerinde analiz alır ama balık aramasında "kara" görür.
        if (offlineAnalysis.status !== 'SEA') {
            const _gol = golBul(latF, lonF);
            if (_gol) return res.json(golYanitiKur(_gol, lang));
        }
        if (offlineAnalysis.status === 'INLAND') {
            return res.json({
                error: 'land',
                message: `${i18n(lang).scan.landError} (${offlineAnalysis.city}).`,
                isLand: true,
                landReason: 'INLAND',
                city: offlineAnalysis.city
            });
        }
        const skipBathymetry = false; // Derinlik bilgisi her zaman gösterilmeli

        const regionName = getRegion(latF, lonF);

        const { gLat, gLon } = snapToGrid(latF, lonF);

        const weatherUrl = omKey(`https://${OM_HOST}/v1/forecast?latitude=${latF}&longitude=${lonF}&daily=temperature_2m_max,wind_speed_10m_max,wind_direction_10m_dominant&hourly=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure,cloud_cover,precipitation,precipitation_probability,weather_code,visibility,uv_index,cape&past_days=1&timezone=auto`);
        const marineUrl = omKey(`https://${OM_MARINE_HOST}/v1/marine?latitude=${latF}&longitude=${lonF}&daily=wave_height_max&hourly=sea_level_height_msl,wave_height,wave_period,wave_direction,wind_wave_height,swell_wave_height,swell_wave_period,swell_wave_direction,ocean_current_velocity,ocean_current_direction,sea_surface_temperature&past_days=1&timezone=auto`);
        const bathymetryUrl = `https://rest.emodnet-bathymetry.eu/depth_sample?geom=POINT(${lonF} ${latF})`;

        // [CACHE] forecast endpoint daha önce aynı noktayı çektiyse ham veriyi kullan — OM'a gitme
        let [weather, marine, bathymetryRaw] = await Promise.all([
            cache.get(`raw_weather_${gLat}_${gLon}`) ? Promise.resolve(cache.get(`raw_weather_${gLat}_${gLon}`)) : queuedFetch(weatherUrl),
            cache.get(`raw_marine_${gLat}_${gLon}`) ? Promise.resolve(cache.get(`raw_marine_${gLat}_${gLon}`)) : queuedFetch(marineUrl),
            skipBathymetry ? Promise.resolve(null) : fetchBathymetry(latF, lonF, 2500).catch(() => null)
        ]);

        if (!weather || weather.error) {
            weather = await safeFetchJSON(omKey(`https://${OM_HOST}/v1/forecast?latitude=${latF}&longitude=${lonF}&daily=temperature_2m_max,wind_speed_10m_max,wind_direction_10m_dominant&hourly=temperature_2m,wind_speed_10m,wind_direction_10m,surface_pressure,cloud_cover,precipitation&past_days=1&timezone=auto`));
        }
        if (!marine || marine.error) {
            marine = await safeFetchJSON(omKey(`https://${OM_MARINE_HOST}/v1/marine?latitude=${latF}&longitude=${lonF}&daily=wave_height_max&hourly=sea_level_height_msl,wave_height,sea_surface_temperature,ocean_current_velocity&past_days=7&timezone=auto`));
        }
        if (!weather) return res.status(503).json({ error: 'API_UNAVAILABLE' });
        if (!marine) {
            console.log('[FALLBACK] fish-search Marine API failed, using defaults');
            const _currentMonth = new Date().getMonth();
            const _hourCount = 24 * 9; // past_days=7 + 2 gün ileriye
            marine = {
                utc_offset_seconds: weather.utc_offset_seconds || 10800,
                hourly: {
                    time: weather.hourly && weather.hourly.time ? weather.hourly.time : [],
                    wave_height: new Array(_hourCount).fill(0.3),
                    wave_period: new Array(_hourCount).fill(6),
                    swell_wave_height: new Array(_hourCount).fill(0.2),
                    sea_surface_temperature: new Array(_hourCount).fill(getDefaultWaterTemp(regionName, _currentMonth, latF))
                },
                daily: { wave_height_max: new Array(9).fill(0.3) }
            };
        }

        // UTC offset düzeltmesi — sunucu UTC, Open-Meteo yerel saat döner
        const _utcOff = weather.utc_offset_seconds || 0;
        clickHour = Math.floor((Date.now() / 1000 + _utcOff) % 86400 / 3600);

        let depthAvg = null;
        // bathymetryRaw zaten yukarıda Promise.all ile sayı olarak alındı
        if (bathymetryRaw !== null) {
            depthAvg = Math.abs(bathymetryRaw);
        }

        // Gelişmiş kara tespiti
        let isLand = false;
        let landReason = '';

        if (!marine.hourly || !marine.hourly.wave_height ||
            marine.hourly.wave_height.slice(0, 48).filter(v => v !== null && v !== undefined).every(v => v === 0)) {
            isLand = true;
            landReason = i18n(lang).scan.landError;
        }
        // [OSM-DENİZ] /api/forecast ile aynı kural.
        const osmDeniz = denizMi(latF, lonF) === true;
        if (isLand && osmDeniz && marine.hourly?.wave_height) {
            const _y = await yakinDenizVerisi(latF, lonF, 1);
            if (_y.marine) { marine = _y.marine; isLand = false; landReason = ''; }
        }

        if (!isLand && bathymetryRaw !== null) {
            if (bathymetryRaw > 0) {
                isLand = true;
                landReason = 'CERTAIN_LAND';
            }
        }

        // ── KIYI SNAP (fish-search) ───────────────────────────────────────────
        let snapInfo = null;
        if (isLand && landReason === 'CERTAIN_LAND') {
            try {
                const snap = await findNearestSeaPoint(latF, lonF, { erkenBirak: osmDeniz });
                if (snap) {
                    const snapMarineUrl = omKey(`https://${OM_MARINE_HOST}/v1/marine?latitude=${snap.lat}&longitude=${snap.lon}&daily=wave_height_max&hourly=sea_level_height_msl,wave_height,wave_period,wave_direction,wind_wave_height,swell_wave_height,swell_wave_period,swell_wave_direction,sea_surface_temperature,ocean_current_velocity,ocean_current_direction&past_days=1&timezone=auto`);
                    const snapMarine = await safeFetchJSON(snapMarineUrl, 10000);
                    const snapWaves = snapMarine?.hourly?.wave_height?.filter(v => v !== null && v !== undefined) || [];
                    if (snapMarine && !snapMarine.error && snapWaves.some(v => v > 0)) {
                        marine = snapMarine;
                        depthAvg = Math.abs(snap.depthRaw);
                        isLand = false;
                        landReason = '';
                        snapInfo = { distanceM: snap.distanceM, snapLat: parseFloat(snap.lat), snapLon: parseFloat(snap.lon) };
                        console.log(`[SNAP/search] ✅ ${snap.distanceM}m açık (${snap.lat},${snap.lon})`);
                    } else if (osmDeniz) {
                        depthAvg = Math.abs(snap.depthRaw);
                        isLand = false;
                        landReason = '';
                        snapInfo = { distanceM: snap.distanceM, snapLat: parseFloat(snap.lat), snapLon: parseFloat(snap.lon) };
                    }
                }
            } catch (snapErr) {
                console.log(`[SNAP/search] Hata (non-critical): ${snapErr.message}`);
            }
        }
        let osmSig = false;
        if (isLand && landReason === 'CERTAIN_LAND' && osmDeniz) {
            osmSig = true;
            isLand = false;
            landReason = '';
            depthAvg = null;
        }
        // ─────────────────────────────────────────────────────────────────────

        // [MODIFIED] Karasal bölgelerde de weather verisini göndermek için erken return kapatıldı.
        // if (isLand) {
        //     const lang = getLang(req);
        //     const msg = i18n(lang).scan.landError;
        //     return res.json({ error: 'land', message: landReason === 'CERTAIN_LAND' ? msg : (landReason || msg) });
        // }

        const utcOffsetSeconds = weather.utc_offset_seconds || 0;
        const localClickHour = Math.floor((Date.now() / 1000 + utcOffsetSeconds) % 86400 / 3600);
        const correctedClickHour = localClickHour;

        // [O2] Weather bugün indeksi time dizisinden (gece yarısı + cache güvenli); yoksa 24
        const _wToday = findTodayIndex(weather.hourly?.time, utcOffsetSeconds);
        const hourlyOffset = _wToday > 0 ? _wToday : 24;
        const hourlyIdx = hourlyOffset + correctedClickHour;

        // Marine: past_days=7 → bugünün başlangıcını time dizisinden bul (genellikle 168)
        const marineHourlyOffset = findTodayIndex(marine.hourly.time, utcOffsetSeconds);
        const marineHourlyIdx = marineHourlyOffset + correctedClickHour;

        const rawWaterTemp = marine.hourly?.sea_surface_temperature?.[marineHourlyIdx];
        const tempWater = safeWaterTemp(rawWaterTemp, regionName, now.getMonth(), latF);
        const wave = safeNum(marine.hourly?.wave_height?.[marineHourlyIdx]);
        const windSpeed = safeNum(weather.hourly?.wind_speed_10m?.[hourlyIdx]);
        const windDir = safeNum(weather.daily?.wind_direction_10m_dominant?.[1]);
        const pressure = safeNum(weather.hourly?.surface_pressure?.[hourlyIdx], 1013);
        const rain = safeNum(weather.hourly?.precipitation?.[hourlyIdx]);
        const cloud = safeNum(weather.hourly?.cloud_cover?.[hourlyIdx]);
        const uv = safeNum(weather.hourly?.uv_index?.[hourlyIdx], 0);
        const clarity = calculateClarity(wave, windSpeed, rain);
        const currentEst = estimateCurrent(wave, windSpeed, regionName);

        // [YENİ] Marine hourly
        const wavePeriod = safeNum(marine.hourly?.wave_period?.[marineHourlyIdx]);
        const swellHeight = safeNum(marine.hourly?.swell_wave_height?.[marineHourlyIdx]);
        const oceanCurrent = akintiMs(marine.hourly?.ocean_current_velocity?.[marineHourlyIdx]);
        const tempShock = calculateTempShock(marine, marineHourlyOffset);
        // YENİ (1C)
        const windGust = safeNum(weather.hourly?.wind_gusts_10m?.[hourlyIdx]);
        const precipProb = safeNum(weather.hourly?.precipitation_probability?.[hourlyIdx]);
        const weatherCode = safeNum(weather.hourly?.weather_code?.[hourlyIdx]);
        const visibility = safeNum(weather.hourly?.visibility?.[hourlyIdx], 20000);
        const waveDirection = safeNum(marine.hourly?.wave_direction?.[marineHourlyIdx]);
        const windWaveHeight = safeNum(marine.hourly?.wind_wave_height?.[marineHourlyIdx]);
        const swellPeriod = safeNum(marine.hourly?.swell_wave_period?.[marineHourlyIdx]);

        const sunTimes = SunCalc.getTimes(now, latF, lonF);
        const timeMode = getTimeOfDay(clickHour, sunTimes, utcOffsetSeconds); // K2
        const solunar = getSolunarWindow(now, latF, lonF);
        const moon = SunCalc.getMoonIllumination(now);

        let pressureTrend = { trend: 'STABLE', change: 0 };
        if (weather.hourly?.surface_pressure) {
            const hourlyPressure = weather.hourly.surface_pressure;
            const currentPressureIdx = 24 + clickHour;
            const startIdx = Math.max(0, currentPressureIdx - 24); // 24 saatlik trend
            pressureTrend = calculatePressureTrend(hourlyPressure.slice(startIdx, currentPressureIdx + 1));
        }

        const salinity = getSalinity(regionName, latF, lonF);  // baseParams'tan önce tanımlanmalı

        // Substrat — paralel çek (24h cache'li, yavaş değil)
        const substrateData = !dipKutuda(latF, lonF) ? await fetchSubstrate(latF, lonF).catch(() => null)
            : isLand ? null
                : (snapInfo && depthAvg > 20) ? dipBul(snapInfo.snapLat, snapInfo.snapLon, depthAvg)
                    : dipBul(latF, lonF, osmSig ? KIYI_SIG_DERINLIK : depthAvg);

        const s_tide = SunCalc.getMoonPosition(now, parseFloat(latF), parseFloat(lonF));
        const s_tideAmplitude = 1.0 + Math.abs(Math.cos(moon.phase * Math.PI * 2)) * 0.5;
        const s_tideFlow = gelgitAkisi(marine, marineHourlyIdx) ?? (s_tideAmplitude * Math.abs(Math.sin(s_tide.altitude)) * 1.5);

        // [YENİ] Kıyı açısı — levrek kıyı-dik dalga bonusu + çeken akıntı riski için
        const shoreBearingInfo = getShoreNormalBearing(latF, lonF);
        // [KIYI-YAPI] /api/forecast ile aynı kural — bkz. kiyiYapiDuzeltmesi.
        const kiyiDuzFS = kiyiYapiDuzeltmesi(latF, lonF, bathymetryRaw);

        const baseParams = {
            tempWater, wave, windSpeed, windDir, clarity, rain, pressure,
            timeMode, solunar, region: regionName, targetDate: now, isInstant: true,
            currentSpeed: currentEst, pressureTrend, moonPhase: moon.phase,
            lat: parseFloat(latF), lon: parseFloat(lonF),
            depthAvg: kiyiYapiPuanDerinligi(kiyiDuzFS, osmSig ? KIYI_SIG_DERINLIK : depthAvg),
            salinity,
            hour: clickHour, // fish-search: already corrected above
            cloudCover: cloud,
            uvIndex: uv,
            wavePeriod,
            swellHeight,
            oceanCurrent,
            tempShock,
            acclimTemp: tempShock.acclimTemp,
            substrate: (kiyiDuzFS && kiyiDuzFS.dip) || substrateData,
            // YENİ (1C)
            windGust, precipProb, weatherCode, visibility,
            waveDirection, windWaveHeight, swellPeriod,
            tideFlow: s_tideFlow,
            shoreBearing: shoreBearingInfo,
            utcOffsetSeconds, // K2: saatlik timeMode konum-yerel hesaplansın
            chlorophyll: await (async () => {
                try {
                    const chlCacheKey = `plankton_${parseFloat(lat).toFixed(1)}_${parseFloat(lon).toFixed(1)}`;
                    // RAM Önbelleği Kontrolü
                    let memCached = planktonMemoryCache.get(chlCacheKey);
                    if (memCached) return memCached.chlorophyll ?? null;

                    if (db) {
                        const chlRef = db.collection('planktonCache').doc(chlCacheKey);
                        const cached = await chlRef.get();
                        if (cached.exists) {
                            const d = cached.data();
                            if (Date.now() - d.savedAt < 6 * 60 * 60 * 1000) {
                                planktonMemoryCache.set(chlCacheKey, d.result); // RAM'e al
                                return d.result?.chlorophyll ?? null;
                            }
                        }
                    }
                    const freshChl = await fetchChlorophyll(lat, lon);
                    if (freshChl) planktonMemoryCache.set(chlCacheKey, freshChl); // RAM'e al
                    return freshChl?.chlorophyll ?? null;
                } catch (e) { return null; }
            })()
        };

        const result = calculateFishScore(fish, fishKey, baseParams, lang);

        // === GÜNLÜK SKOR HESAPLA ===
        let dailyScore = null;
        let bestHour = null;
        let bestHourScore = null;
        let hourlyScores = null;
        try {
            const activityWindows = calculateActivityWindows(now, parseFloat(latF), parseFloat(lonF), utcOffsetSeconds); // K2
            const dailyResult = calculateWeightedDailyScore(
                fish, fishKey, baseParams, weather, marine, activityWindows, hourlyOffset, marineHourlyOffset
            );
            dailyScore = dailyResult.score;
            bestHour = dailyResult.bestHour >= 0 ? `${String(dailyResult.bestHour).padStart(2, '0')}:00` : null;
            bestHourScore = dailyResult.bestHourScore;
            hourlyScores = dailyResult.hourlyScores;
        } catch (e) { console.log('Daily score calc error:', e.message); }

        // === LİSTEDE VAR MI KONTROL ===
        // Not: Arama sonuçlarında şeffaflık için reasons her zaman hesaplanır.
        const isInDailyList = dailyScore !== null && dailyScore > 15;

        // Neden listelenmediğini analiz et
        const reasons = [];
        const season = getSeason(now.getMonth(), parseFloat(latF));
        const seasonEff = fish.seasons[season] || 0;

        // Bölge kontrolü
        if (!isInHabitat(fish, lat, lon, regionName)) {
            const regionsText = fish.regions?.length > 0
                ? fish.regions.join(', ')
                : (fish.habitatBboxes?.map(b => b.name).join(', ') || 'Global');
            reasons.push({ type: 'CRITICAL', text: i18n(lang).reasons.outOfRegion(regionName, regionsText) });
        }

        // Mevsim kontrolü
        if (seasonEff < 0.3) {
            reasons.push({ type: 'HIGH', text: i18n(lang).reasons.seasonalVeryLow(season, (seasonEff * 100).toFixed(0)) });
        } else if (seasonEff < 0.5) {
            reasons.push({ type: 'MEDIUM', text: i18n(lang).reasons.seasonalLow(season, (seasonEff * 100).toFixed(0)) });
        }

        // Sıcaklık kontrolü
        if (tempWater < fish.tempRange.min || tempWater > fish.tempRange.max) {
            reasons.push({ type: 'HIGH', text: i18n(lang).reasons.tempMismatch(tempWater.toFixed(1), fish.tempRange.min, fish.tempRange.max) });
        }

        // Derinlik kontrolü
        if (depthAvg !== null && fish.depth) {
            const fMin = fish.depth.min;
            const effectiveMin = fMin === 0 ? 0 : Math.max(fMin, 0.5);

            if (depthAvg < effectiveMin * 0.5) {
                reasons.push({ type: 'CRITICAL', text: i18n(lang).reasons.tooShallow(Math.round(depthAvg), fMin) });
            } else if (fMin > 0 && depthAvg < fMin) {
                reasons.push({ type: 'HIGH', text: i18n(lang).reasons.tooShallow(Math.round(depthAvg), fMin) });
            } else if (depthAvg > fish.depth.max) {
                reasons.push({ type: 'HIGH', text: i18n(lang).reasons.tooDeep(Math.round(depthAvg), fish.depth.max) });
            }
        }

        // Aktivite saati kontrolü
        if (fish.activity === 'NIGHT' && timeMode === 'DAY') {
            reasons.push({ type: 'MEDIUM', text: i18n(lang).reasons.nightOnly });
        } else if (fish.activity === 'DAWN_DUSK' && timeMode === 'DAY') {
            reasons.push({ type: 'LOW', text: i18n(lang).reasons.crepuscularOnly });
        } else if (fish.activity === 'DAY' && timeMode === 'NIGHT') {
            reasons.push({ type: 'MEDIUM', text: i18n(lang).reasons.dayOnly });
        }

        // Düşük skor nedeni
        if (result.finalScore <= 15) {
            reasons.push({ type: 'INFO', text: i18n(lang).reasons.scoreThreshold(result.finalScore.toFixed(1)) });
        }

        // Gelgit
        // [DÜZELTME] Bu blok tideAmplitude (ay fazı genliği) çarpanını unutmuş bir kopya
        // hesaptı; skor zaten yukarıda s_tideFlow (genlik dahil) ile hesaplanıyor. Burada
        // ayrıca genliksiz bir değer üretilip conditions.tideFlow'a yazılıyordu — kullanıcıya
        // gösterilen gelgit değeri, balığa uygulanan gerçek gelgit değerinden (≤%50) sapıyordu.
        // Artık skor hesabında kullanılan aynı değer (s_tideFlow) gösteriliyor.
        const tideFlow = s_tideFlow;

        // Rüzgar yön adı
        const windDirName = (dir) => {
            if (dir === null || dir === undefined) return '';
            const dirs = ['K', 'KKD', 'KD', 'DKD', 'D', 'DGD', 'GD', 'GGD', 'G', 'GGB', 'GB', 'BGB', 'B', 'BKB', 'KB', 'KKB'];
            return dirs[Math.round(dir / 22.5) % 16];
        };

        // Koruma altında mı — protected boolean alanını kullan (string eşleştirme yerine)
        const isProtected = fish.protected === true;

        const confidence = calculateConfidence({
            tempWater,
            wave,
            wavePeriod,
            depth: depthAvg,
            chlorophyll: baseParams.chlorophyll,
            chlorophyllStale: false,
            oceanCurrent,
            gridDistance: 0,
            waveDirection: waveDirection,
            visibility
        });

        res.json({
            fish: {
                key: fishKey,
                name: getLoc(fish, 'name', lang),
                nameEn: fish.nameEn || fish.name,
                scientificName: fish.scientificName,
                icon: fish.icon,
                category: fish.category,
                photoId: fish.photoId,
                depth: fish.depth,
                regions: fish.regions,
                seasons: fish.seasons,
                activity: fish.activity,
                clarityPref: fish.clarityPref,
                pressureSensitivity: fish.pressureSensitivity,
                currentPref: fish.currentPref,
                wavePref: fish.wavePref,
                bait: tavsiye(fish, 'bait', lang),
                method: tavsiye(fish, 'rig', lang),
                lure: tavsiye(fish, 'lure', lang),
                advice: {
                    bait: tavsiye(fish, 'bait', lang),
                    lure: tavsiye(fish, 'lure', lang),
                    method: tavsiye(fish, 'rig', lang),
                    rig: tavsiye(fish, 'rig', lang),
                    hook: tavsiye(fish, 'hook', lang),
                },
                legalSize: boyMetni(fish, lang),   // avı yasaksa "Avı yasak" (bkz. boyMetni)
                isProtected: isProtected,
                note: getLoc(fish, 'note', lang),
                peakHoursDesc: getLoc(fish, 'peakHoursDesc', lang),
                tempRange: fish.tempRange
            },
            score: result.finalScore,
            dailyScore: dailyScore,
            confidence,
            bestHour: bestHour,
            bestHourScore: bestHourScore,
            hourlyScores: (req.isPremium || req.isGracePeriod) ? hourlyScores : null,
            isInDailyList: isInDailyList,
            scoreDetails: (req.isPremium || req.isGracePeriod) ? result.scoreDetails : null,
            triggers: result.activeTriggers,
            reason: result.reason,
            reasons: reasons,
            conditions: {
                region: getCoastalLocality(latF, lonF, lang) || (i18n(lang).regions[regionName] || regionName),
                depthAvg: depthAvg,
                tempWater: tempWater,
                wave: wave,
                clarity: clarity,
                windSpeed: windSpeed,
                windDir: windDir,
                windDirName: windDirName(windDir),
                pressure: pressure,
                pressureTrend: pressureTrend,
                currentSpeed: currentEst,
                salinity: salinity,
                tideFlow: parseFloat(tideFlow.toFixed(2)),
                timeMode: timeMode,
                season: season,
                moonPhase: moon.phase,
                solunar: solunar,
                rain: rain,
                ripCurrentRisk: buildRipCurrentWarning(
                    shoreBearingInfo ? calculateRipCurrentRisk({
                        waveHeight: wave, wavePeriod, windSpeed, windDir,
                        waveDir: waveDirection, shoreBearing: shoreBearingInfo.onshoreBearing
                    }) : null,
                    lang
                ), // [YENİ] additive — shoreBearingInfo yoksa null
                shoreBearing: serializeShoreBearing(shoreBearingInfo) // [YENİ] kıyı geometrisi — simülasyon çizimi için
            },
            snapInfo  // null veya { distanceM, snapLat, snapLon }
        });

    } catch (error) {
        console.error("Fish Search Error:", error);
        res.status(500).json({ error: error.message });
    }
});

// ═══════════════════════════════════════════════════════════════
// ABONELİK & AUTH ENDPOİNTLERİ
// ═══════════════════════════════════════════════════════════════

// Pro slot sayacı — public endpoint, auth gerektirmez
app.get('/api/pro-slots', async (req, res) => {
    try {
        if (!db) return res.json({ count: 0, remaining: 200 });
        const snap = await db.collection('stats').doc('pro_count').get();
        const count = snap.exists ? (snap.data().count || 0) : 0;
        res.json({ count, remaining: Math.max(0, 200 - count) });
    } catch (e) {
        res.json({ count: 0, remaining: 200 });
    }
});

app.get('/api/subscription-status', async (req, res) => {
    if (!req.user) {
        return res.json({ isLoggedIn: false, isPremium: false });
    }

    // Günlük kullanım bilgisini de döndür
    const today = new Date().toISOString().split('T')[0];
    let clicksUsed = 0, scansUsed = 0;

    if (db) {
        try {
            const clickDoc = await db.collection('clickUsage').doc(`${req.user.uid}_${today}`).get();
            clicksUsed = clickDoc.exists ? (clickDoc.data().count || 0) : 0;

            const scanDoc = await db.collection('scanUsage').doc(`${req.user.uid}_${today}`).get();
            scansUsed = scanDoc.exists ? (scanDoc.data().count || 0) : 0;
        } catch (e) { }
    }

    res.json({
        isLoggedIn: true,
        isPremium: req.isPremium,
        isGracePeriod: req.isGracePeriod,
        graceDaysLeft: req.graceDaysLeft,
        // [GERİ DÖNÜŞ 2026-08-13] Kampanya İSTEMCİYE GÖRÜNMEZ DURUMDAYDI.
        // `isComebackTrial` sunucuda 2026-07-28'den beri hesaplanıyordu ama HİÇBİR
        // yanıtta gönderilmiyordu; istemci de `graceDaysLeft`i hiç okumuyordu.
        // Sonuç: kullanıcı 72 saat tam sürümü alıyor ve ne aldığını, ne kadar
        // süreceğini, ne zaman bittiğini ÖĞRENMİYORDU.
        // Ölçüldü (tools/denetim-comeback.js, 55 damgalı kullanıcı):
        // 72 saatlik pencere İÇİNDE satın alan 0. Haber verilmeyen hediye satmıyor.
        // Alan EKLEME — yayındaki APK bunları yok sayar, davranışı değişmez.
        isComebackTrial: req.isComebackTrial === true,
        comebackHoursLeft: (typeof req.comebackHoursLeft === 'number') ? req.comebackHoursLeft : null,
        // [2026-10-24] Kişiye özel hediye (yönetim sayfası). Yeni APK menüde
        // "Hediye · N gün" gösterir; eski APK yok sayar, deneme olarak görür.
        isGift: req.isGift === true,
        giftEndsAt: (typeof req.giftEndsAt === 'number') ? req.giftEndsAt : null,
        // [DENEME 7 GÜN] Deneme süresi artık SUNUCUDAN geliyor. İstemci kendi
        // sabitinden hesaplarsa kesim tarihinin iki yanındaki kullanıcılara
        // yanlış sayı gösterir (eski kayıt 14 gün alır ama yeni APK 7 yazardı).
        // Bu kullanıcı için geçerli süre; bilinmiyorsa yeni kayıt süresi.
        trialDays: (typeof req.trialDays === 'number') ? req.trialDays : yeniKayitGraceGun(),
        // [2026-08-23] Burada İKİNCİ bir `isComebackTrial` vardı:
        //     isComebackTrial: req.isComebackTrial,
        // Aynı nesnede iki kez geçtiği için JS SON yazılanı alıyor ve yukarıdaki
        // `=== true` normalizasyonu ölü kalıyordu. Şu an zararsızdı (değer 2054'te
        // false, 2277'de true atanıyor, yani hep boolean) ama alan ileride
        // boolean olmayan bir şey alırsa (zaman damgası, sayı) istemciye
        // beklenmedik tip giderdi. Silindi; normalize eden satır yukarıda duruyor.
        uid: req.user.uid,
        email: req.user.email,
        name: req.user.name || req.user.email,
        usage: {
            clicksUsed,
            scansUsed,
            clickLimit: (req.isPremium || req.isGracePeriod) ? -1 : FREE_DAILY_CLICKS,
            scanLimit: req.isPremium ? 100 : (req.isGracePeriod ? 30 : FREE_DAILY_SCANS),
            clicksRemaining: (req.isPremium || req.isGracePeriod) ? -1 : Math.max(0, FREE_DAILY_CLICKS - clicksUsed),
            scansRemaining: req.isPremium ? Math.max(0, 100 - scansUsed) : (req.isGracePeriod ? Math.max(0, 30 - scansUsed) : Math.max(0, FREE_DAILY_SCANS - scansUsed))
        }
    });
});

// ═══════════════════════════════════════════════════════════════
// 📊 GÜNLÜK TIKLAMA SAYACI
// ═══════════════════════════════════════════════════════════════
app.post('/api/use-click', async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Giriş gerekli' });

    // PRO veya grace period = sınırsız
    if (req.isPremium || req.isGracePeriod) {
        return res.json({ allowed: true, remaining: -1, isGracePeriod: req.isGracePeriod });
    }

    const uid = req.user.uid;
    const today = new Date().toISOString().split('T')[0];
    const docId = `${uid}_${today}`;

    try {
        if (!db) return res.json({ allowed: true, remaining: FREE_DAILY_CLICKS });

        const usageRef = db.collection('clickUsage').doc(docId);
        const usageDoc = await usageRef.get();
        const count = usageDoc.exists ? (usageDoc.data().count || 0) : 0;

        if (count >= FREE_DAILY_CLICKS) {
            return res.json({
                allowed: false,
                remaining: 0,
                limit: FREE_DAILY_CLICKS,
                message: 'Günlük ücretsiz tahmin hakkınız doldu'
            });
        }

        await usageRef.set({
            count: admin.firestore.FieldValue.increment(1),
            date: today,
            uid,
            updatedAt: Date.now()
        }, { merge: true });

        res.json({
            allowed: true,
            remaining: FREE_DAILY_CLICKS - count - 1,
            limit: FREE_DAILY_CLICKS
        });
    } catch (e) {
        console.error('[CLICK-USAGE]', e.message);
        res.json({ allowed: true, remaining: FREE_DAILY_CLICKS });
    }
});

// ═══════════════════════════════════════════════════════════════
// Google Play Developer API ile Abonelik Doğrulama
// ═══════════════════════════════════════════════════════════════
// KURULUM:
// 1. Google Cloud Console → APIs & Services → "Google Play Android Developer API" etkinleştir
// 2. IAM → Service Account oluştur (veya Firebase'in mevcut SA'sını kullan)
// 3. Google Play Console → Settings → API Access → Service Account'u bağla
//    ve "View financial data, orders, and cancellation survey responses" + 
//    "Manage orders and subscriptions" izinlerini ver
// 4. SA key JSON'unu GOOGLE_PLAY_KEY_JSON env variable'ına koy
//    VEYA Firebase SA zaten bu yetkiye sahipse ek bir şey gerekmez
// 5. Aşağıdaki GOOGLE_PLAY_VERIFY bayrağını true yap
// ═══════════════════════════════════════════════════════════════

const GOOGLE_PLAY_VERIFY = process.env.GOOGLE_PLAY_VERIFY === 'true'; // Env'den oku, default false
const GOOGLE_PACKAGE_NAME = 'com.meraloji.fish';

/**
 * Satın alma token'ının ŞEKLİNİ döner — token'ın KENDİSİNİ ASLA döndürmez.
 *
 * Neden var (2026-08-16): bir kullanıcı için Google Play API 400 "Invalid Value"
 * dönüyordu ve logda ayırt edecek hiçbir şey yoktu. Play Console siparişlerinde
 * o e-posta KAYITLI DEĞİLDİ — yani cihazdaki Play katmanı PURCHASED durumunda
 * uydurma bir token bildirmişti (istemci verify'ı yalnız PURCHASED için çağırır,
 * bkz. BillingManager.handlePurchase). Sunucu doğru davranıp reddetti; sorun
 * teşhisin körlüğüydü.
 *
 * TOKEN LOGLANMAZ. Play satın alma token'ı Developer API'ye karşı bir kimlik
 * bilgisidir; logda durması bir sızıntıdır. Onun yerine:
 *   - uzunluk       → gerçek token 100+ karakterdir, uydurmalar genelde kısadır
 *   - alfabe        → gerçek token base64url'dür (A-Za-z0-9_-); dışına çıkması
 *                     token'ın Play'den gelmediğinin güçlü işaretidir
 *   - parmak izi    → sha256'nın ilk 8 hane'si. Geri döndürülemez ama AYNI sahte
 *                     token'ın tekrar denendiğini görmeye yeter (tek kullanıcının
 *                     ısrarı mı, yoksa üretilmiş farklı token'lar mı).
 *
 * 400 Invalid Value ile 404 farkı: 404 "biçimi doğru, böyle satın alma yok"
 * demektir; 400 token'ın Play token'ı olarak AYRIŞTIRILAMADIĞINI söyler.
 */
function tokenSekli(t) {
    if (typeof t !== 'string' || t.length === 0) return 'token=yok';
    const alfabeTemiz = /^[A-Za-z0-9_.-]+$/.test(t);
    const parmak = require('crypto').createHash('sha256').update(t).digest('hex').slice(0, 8);
    // Eşik 60: gözlenen gerçek örnekler 100+ karakter. 60 bilerek gevşek tutuldu;
    // amaç kesin sınıflandırma değil, loga bakarken göze çarpması.
    // (Bu satırlarda kesme işareti YOK — kaynak sökücü onu dize başlangıcı sanıyor.)
    const supheli = !alfabeTemiz || t.length < 60;
    return `token[uzunluk=${t.length} alfabe=${alfabeTemiz ? 'ok' : 'BOZUK'} iz=${parmak}]`
         + (supheli ? ' ⚠ ŞEKİL ŞÜPHELİ' : '');
}

// ── Doğrulama freni ───────────────────────────────────────────────────────
// [2026-08-16] Bir kullanıcı arka arkaya BİÇİMİ DOĞRU ama Google'ın tanımadığı
// token'lar gönderiyordu (144 karakter, base64url temiz, her denemede FARKLI
// parmak izi → üretilmiş). Kapı kapalıydı ama her deneme bir Google Play API
// çağrısı harcıyordu; o kotayı gerçek PRO kullanıcıların doğrulaması da
// kullanıyor. Fren, kesin retten sonra Google'a HİÇ sormadan reddeder.
//
// YALNIZ 400 SAYILIR. Bilerek dar tutuldu:
//   400 → token Play token'ı olarak ayrıştırılamadı. Meşru akışta olmaz.
//   404 → SAYILMAZ. Yeni satın alma Google'a yayılmadan sorulursa çıkabilir;
//         gerçek alıcıyı kilitlememek için dışarıda.
//   503/zaman aşımı/401/403 → SAYILMAZ. Bunlar Google tarafındaki arızadır;
//         sayarsak kısa bir kesinti ödeme yapmış kullanıcıyı kilitler.
// Başarılı doğrulamada sayaç sıfırlanır.
//
// Bellekte tutulur: süreç yeniden başlarsa sıfırlanır ve bu KABUL EDİLEBİLİR —
// fren bir güvenlik sınırı değil, kota koruması. Güvenliği sağlayan, Google
// doğrulamasının kendisi.
const DOGRULAMA_RET_TAVANI   = 5;
const DOGRULAMA_RET_PENCERE  = 60 * 60 * 1000;   // 1 saat
const _dogrulamaRetleri = new Map();             // uid -> { sayac, sifirlaAt }

function retFreniKapali(uid) {
    const k = _dogrulamaRetleri.get(uid);
    if (!k) return false;
    if (Date.now() > k.sifirlaAt) { _dogrulamaRetleri.delete(uid); return false; }
    return k.sayac >= DOGRULAMA_RET_TAVANI;
}

function retSay(uid) {
    const simdi = Date.now();
    const k = _dogrulamaRetleri.get(uid);
    if (!k || simdi > k.sifirlaAt) {
        _dogrulamaRetleri.set(uid, { sayac: 1, sifirlaAt: simdi + DOGRULAMA_RET_PENCERE });
        return 1;
    }
    k.sayac++;
    return k.sayac;
}

function retSifirla(uid) { _dogrulamaRetleri.delete(uid); }

// Google Play API erişimi için auth client — lazy init, bir kez oluşturulur
let _playAuthClient = null;
async function getPlayAuthClient() {
    if (_playAuthClient) return _playAuthClient;
    try {
        const { GoogleAuth } = require('google-auth-library');

        const authOpts = { scopes: ['https://www.googleapis.com/auth/androidpublisher'] };

        // 1. Önce GOOGLE_PLAY_KEY_JSON'a bak
        if (process.env.GOOGLE_PLAY_KEY_JSON) {
            try {
                authOpts.credentials = JSON.parse(process.env.GOOGLE_PLAY_KEY_JSON);
                acilisLog('ok', 'Google Play anahtarı', 'GOOGLE_PLAY_KEY_JSON');
            } catch (parseErr) {
                console.warn('[PLAY-AUTH] GOOGLE_PLAY_KEY_JSON parse hatası, fallback deneniyor:', parseErr.message);
            }
        }

        // 2. Yoksa veya parse başarısızsa — FIREBASE_SERVICE_ACCOUNT'u kullan (zaten çalışıyor)
        if (!authOpts.credentials && process.env.FIREBASE_SERVICE_ACCOUNT) {
            try {
                authOpts.credentials = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
                acilisLog('uyari', 'Google Play anahtarı', 'FIREBASE_SERVICE_ACCOUNT (yedek yol)');
            } catch (parseErr) {
                console.warn('[PLAY-AUTH] FIREBASE_SERVICE_ACCOUNT parse hatası:', parseErr.message);
            }
        }

        if (!authOpts.credentials) {
            throw new Error('Hiçbir credentials bulunamadı — GOOGLE_PLAY_KEY_JSON veya FIREBASE_SERVICE_ACCOUNT gerekli');
        }

        const auth = new GoogleAuth(authOpts);
        _playAuthClient = await auth.getClient();
        acilisLog('ok', 'Google Play API', 'doğrulama istemcisi hazır');
        return _playAuthClient;
    } catch (e) {
        acilisLog('hata', 'Google Play API', 'istemci kurulamadı: ' + e.message);
        return null;
    }
}

// Başlangıçta client'ı hazırla (VERIFY açıksa)
if (GOOGLE_PLAY_VERIFY) {
    getPlayAuthClient().catch(() => { });
}

/**
 * Google Play sipariş numarasından YENİLEME SAYISINI çıkarır.
 *
 *   GPA.1234-5678-9012-34567       -> 0   (ilk satın alma)
 *   GPA.1234-5678-9012-34567..0    -> 1   (1. yenileme)
 *   GPA.1234-5678-9012-34567..1    -> 2   (2. yenileme)
 *
 * Aylık ve yıllıkta biçim aynı; Google her yenilemede sondaki sayacı bir artırıyor.
 *
 * NEDEN KENDİ SAYACIMIZI TUTMUYORUZ: /api/verify-subscription yalnız yenilemede
 * değil, HER UYGULAMA AÇILIŞINDA ve satın alma geri yüklemesinde de çağrılıyor.
 * Burada bir sayaç artırsaydık yenilemeyi değil açılışı sayardı. Google'ın kendi
 * numarası tek doğru kaynak ve sunucu yeniden başlasa da bozulmuyor.
 */
function yenilemeSayisi(orderId) {
    const m = String(orderId || '').match(/\.\.(\d+)$/);
    return m ? parseInt(m[1], 10) + 1 : 0;
}

// ═══════════════════════════════════════════════════════════════════════════
// ABONE ÖZETİ — stats/abone_ozet   [2026-10-08]
// ═══════════════════════════════════════════════════════════════════════════
// Sahip Firestore'da "yıllık / aylık ilk ayında / aylık yenilemiş / biten"
// kırılımını görmek istedi. stats/pro_count bunu veremiyor: kümülatif ve
// geç doğrulanan yenilemeyi de "yeni abone" sayıyor (8 Eki: berkeguven06'nın
// 1. yenilemesi sayacı 54→55 yaptı — isNewPro = status !== 'active').
//
// Bu doküman SAYAÇ DEĞİL, ANLIK FOTOĞRAF: her turda koleksiyonlar baştan
// sayılır, üzerine yazılır. Yanlış bir artış birikemez. tools/abone-sayim.js
// ile AYNI kurallar (aktiflik = subscriptions(A) ∪ users.isPro(B)).
// Yalnız sayı yazılır; e-posta/uid YOK. stats kuralı istemciye kapalı.
//
// ⚠️ "Biten aylık, son 7 gün" kesin kayıp değil: sunucu yenilemeyi ancak
// kullanıcı uygulamayı açınca Google'a soruyor.
//
// Ne zaman: açılıştan 90 sn sonra, sonra 6 saatte bir; ayrıca yeni PRO
// doğrulandığında 60 sn içinde (birleştirilmiş tek tur).
// Maliyet: subscriptions tamamı + users'ta yalnız isPro==true olanlar.
function _aboneYenileme(sub, yillik) {
    if (!sub) return null;
    if (typeof sub.yenileme === 'number') return sub.yenileme;
    if (typeof sub.latestOrderId === 'string' && sub.latestOrderId) return yenilemeSayisi(sub.latestOrderId);
    // Sipariş bilgisi olmayan eski kayıt: başlangıç→bitiş süresinden (startedAt
    // 4 Ağu'dan beri korunuyor, bitiş Google'ın verdiği). Yoksa bilinmiyor.
    if (typeof sub.startedAt === 'number' && typeof sub.expiresAt === 'number' && sub.expiresAt > sub.startedAt) {
        const donem = yillik ? 365.25 * 86400000 : 30.44 * 86400000;
        return Math.max(0, Math.round((sub.expiresAt - sub.startedAt) / donem) - 1);
    }
    return null;
}

async function aboneOzetiYaz() {
    if (!db) return;
    const simdi = Date.now(), GUN = 86400000;
    const [subSnap, userSnap] = await Promise.all([
        db.collection('subscriptions').get(),
        db.collection('users').where('isPro', '==', true).select('isPro', 'proExpiresAt', 'proPlan').get()
    ]);
    const subs = new Map(), users = new Map();
    subSnap.forEach(d => subs.set(d.id, d.data()));
    userSnap.forEach(d => users.set(d.id, d.data()));

    const planTipi = (sub, user) => {
        if (sub && typeof sub.isYearly === 'boolean') return sub.isYearly ? 'yearly' : 'monthly';
        for (const k of [sub && sub.subscriptionId, user && user.proPlan]) {
            if (typeof k === 'string' && k) {
                if (k.includes('yearly')) return 'yearly';
                if (k.includes('monthly')) return 'monthly';
            }
        }
        return null;
    };
    const o = {
        yillikAktif: 0, aylikIlkAyinda: 0, aylikYenilemis: 0, aylikYenilemeBilinmiyor: 0,
        planBilinmiyorAktif: 0, toplamAktif: 0,
        bitenAylikSon7Gun: 0, bitenAylikEski: 0, bitenYillik: 0, bitenPlanBilinmiyor: 0,
        hicAboneOlmus: 0
    };
    for (const uid of new Set([...subs.keys(), ...users.keys()])) {
        const sub = subs.get(uid) || null, user = users.get(uid) || null;
        const aDal = !!(sub && sub.status === 'active' && typeof sub.expiresAt === 'number' && sub.expiresAt > simdi);
        const bDal = !!(user && user.isPro === true &&
            (user.proExpiresAt === undefined || user.proExpiresAt === null ||
             (typeof user.proExpiresAt === 'number' && user.proExpiresAt > simdi)));
        const tip = planTipi(sub, user);
        if (aDal || bDal) {
            o.toplamAktif++;
            if (tip === 'yearly') o.yillikAktif++;
            else if (tip === 'monthly') {
                const y = _aboneYenileme(sub, false);
                if (y === null) o.aylikYenilemeBilinmiyor++;
                else if (y === 0) o.aylikIlkAyinda++;
                else o.aylikYenilemis++;
            } else o.planBilinmiyorAktif++;
        } else if (sub && sub.expiresAt) {
            if (tip === 'yearly') o.bitenYillik++;
            else if (tip === 'monthly') {
                if (typeof sub.expiresAt === 'number' && sub.expiresAt > simdi - 7 * GUN) o.bitenAylikSon7Gun++;
                else o.bitenAylikEski++;
            } else o.bitenPlanBilinmiyor++;
        }
    }
    o.hicAboneOlmus = o.toplamAktif + o.bitenAylikSon7Gun + o.bitenAylikEski + o.bitenYillik + o.bitenPlanBilinmiyor;
    o.guncellendi = admin.firestore.Timestamp.fromMillis(simdi);
    o.not = 'Anlık fotoğraf, 6 saatte bir baştan sayılır. "bitenAylikSon7Gun" kesin kayıp değil: yenileme kullanıcı uygulamayı açınca görünür.';
    await db.collection('stats').doc('abone_ozet').set(o);
    console.log(`[ABONE-OZET] ✅ aktif ${o.toplamAktif} (yıllık ${o.yillikAktif} · aylık ilk ay ${o.aylikIlkAyinda} · aylık yenilemiş ${o.aylikYenilemis}) · biten ${o.hicAboneOlmus - o.toplamAktif}`);
}
let _aboneOzetZamanlayici = null;
function aboneOzetiTazele(gecikmeMs = 60_000) {
    if (_aboneOzetZamanlayici) return;   // zaten sırada — tek tura birleştir
    _aboneOzetZamanlayici = setTimeout(() => {
        _aboneOzetZamanlayici = null;
        aboneOzetiYaz().catch(e => console.log('[ABONE-OZET] ⚠️', e.message));
    }, gecikmeMs);
    if (_aboneOzetZamanlayici.unref) _aboneOzetZamanlayici.unref();
}
aboneOzetiTazele(90_000);
setInterval(() => aboneOzetiTazele(0), 6 * 60 * 60 * 1000).unref();

app.post('/api/verify-subscription', async (req, res) => {
    const lang = getLang(req);
    if (!req.user) return res.status(401).json({ error: i18n(lang).errors.authRequired });
    const { purchaseToken, subscriptionId } = req.body;
    if (!purchaseToken) return res.status(400).json({ error: i18n(lang).errors.missingParams });

    const subId = subscriptionId || 'meraloji_pro_monthly';

    // ── Geçerli abonelik ID kontrolü ──
    if (!VALID_SUBSCRIPTIONS.includes(subId)) {
        return res.status(400).json({ error: i18n(lang).errors.invalidPlan });
    }

    // Fren: arka arkaya kesin ret almış kullanıcıyı Google'a hiç sormadan reddet.
    if (retFreniKapali(req.user.uid)) {
        console.warn(`[VERIFY] 🛑 FREN — uid:${req.user.uid} son ${DOGRULAMA_RET_TAVANI} denemesi`
                   + ` geçersiz token, Google'a sorulmadı`);
        return res.status(429).json({ error: i18n(lang).errors.authFailed });
    }

    // [Y2] Google'ın bildirdiği GERÇEK bitiş zamanı (iptal/iade yansır). Doğrulama
    // kapalıysa veya alan gelmezse null kalır → eski sabit 30/365 gün hesabına düşülür.
    let googleExpiryMs = null;

    // [Y3] Google'ın bildirdiği GERÇEK başlangıç zamanı. Bkz. aşağıdaki startedAt notu.
    let googleStartMs = null;

    // [Y4] Google'ın son sipariş numarası (GPA.xxxx-xxxx-xxxx-xxxxx[..N]).
    // Yenileme sayısı bundan TÜRETİLİYOR — bkz. yenilemeSayisi().
    let googleOrderId = null;

    // ── Google Play Doğrulaması ──
    if (GOOGLE_PLAY_VERIFY) {
        try {
            const client = await getPlayAuthClient();
            if (!client) {
                console.error('[VERIFY] Play auth client yok — doğrulama yapılamıyor');
                return res.status(503).json({ error: i18n(lang).errors.authServiceError });
            }

            const verifyUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${GOOGLE_PACKAGE_NAME}/purchases/subscriptionsv2/tokens/${purchaseToken}`;

            const response = await client.request({ url: verifyUrl });
            const purchase = response.data;

            if (!purchase) {
                console.log(`[VERIFY] ❌ Boş yanıt — uid:${req.user.uid} token:${purchaseToken.slice(0, 20)}...`);
                return res.status(403).json({ error: i18n(lang).errors.invalidPurchase });
            }

            // subscriptionState: aktif abonelik durumları
            // Ref: https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptionsv2
            const state = purchase.subscriptionState;
            const activeStates = [
                'SUBSCRIPTION_STATE_ACTIVE',
                'SUBSCRIPTION_STATE_IN_GRACE_PERIOD'
            ];
            // CANCELED = kullanıcı otomatik yenilemeyi iptal etti AMA abonelik dönem
            // sonuna kadar HÂLÂ AKTİF. Google, süre dolunca durumu EXPIRED'a çevirir;
            // yani CANCELED daima "henüz bitmemiş" demektir. Erişim gerçek bitiş
            // (expiryTime) gelene kadar sürmeli — eskiden bu kullanıcılar anında
            // PRO'dan atılıyordu (paranın karşılığını almış olsalar da).
            const isCanceledButActive = (state === 'SUBSCRIPTION_STATE_CANCELED');

            if (!activeStates.includes(state) && !isCanceledButActive) {
                console.log(`[VERIFY] ❌ Geçersiz durum: ${state} — uid:${req.user.uid}`);
                return res.status(403).json({ error: i18n(lang).errors.subNotActive, state });
            }

            // Paket adı kontrolü (opsiyonel ama ekstra güvenlik)
            const linkedToken = purchase.lineItems?.[0]?.productId;
            if (linkedToken && !VALID_SUBSCRIPTIONS.includes(linkedToken)) {
                console.log(`[VERIFY] ❌ Ürün ID uyuşmuyor: ${linkedToken} — uid:${req.user.uid}`);
                return res.status(403).json({ error: i18n(lang).errors.productMismatch });
            }

            // [Y2] Gerçek bitiş: subscriptionsv2 → lineItems[0].expiryTime (RFC3339).
            const _expiryStr = purchase.lineItems?.[0]?.expiryTime;
            if (_expiryStr) {
                const _ms = new Date(_expiryStr).getTime();
                if (!isNaN(_ms) && _ms > Date.now()) googleExpiryMs = _ms;
            }

            // [Y3] Gerçek başlangıç: subscriptionsv2 → startTime (RFC3339). Aboneliğin
            // İLK verildiği andır, yenilemelerde değişmez — yani "bu kullanıcı ne zamandır
            // abone" sorusunun doğru cevabı. Bekleyen (pending) satın alımda gelmeyebilir,
            // o durumda null kalır ve aşağıdaki zincir devreye girer.
            const _startStr = purchase.startTime;
            if (_startStr) {
                const _sms = new Date(_startStr).getTime();
                if (!isNaN(_sms)) googleStartMs = _sms;
            }

            // [Y4] Son sipariş numarası. Hem "bu sipariş kimin" sorusunu çözüyor
            // (Play Console kimlik vermiyor) hem de yenileme sayısını taşıyor.
            if (purchase.latestOrderId) googleOrderId = String(purchase.latestOrderId);

            // CANCELED için GERÇEK gelecekteki bitiş ZORUNLU. Bitiş yok/geçmişse
            // sabit süre fallback'iyle (30/365 gün) erişimi UZATMA — süresi dolmuş say.
            if (isCanceledButActive && !googleExpiryMs) {
                console.log(`[VERIFY] ⛔ CANCELED + bitiş geçmiş/yok → süresi dolmuş — uid:${req.user.uid}`);
                return res.status(403).json({ error: i18n(lang).errors.subNotActive, state });
            }

            retSifirla(req.user.uid);   // geçerli token geldi → fren sayacı sıfırlanır
            console.log(`[VERIFY] ✅ Google Play doğrulandı — uid:${req.user.uid} sub:${subId} state:${state}${googleExpiryMs ? ' bitiş:' + new Date(googleExpiryMs).toISOString().slice(0, 10) : ''}`);

        } catch (verifyError) {
            const status = verifyError?.response?.status;
            if (status === 404) {
                console.log(`[VERIFY] ❌ Token bulunamadı (404) — uid:${req.user.uid}`);
                return res.status(403).json({ error: i18n(lang).errors.purchaseNotFound });
            }
            if (status === 401 || status === 403) {
                console.error(`[VERIFY] ❌ Yetki hatası (${status}) — Play Console SA izinlerini kontrol edin`);
                return res.status(503).json({ error: 'Doğrulama servisi yapılandırma hatası' });
            }
            // [2026-08-16] Buraya 400 "Invalid Value" düşüyor: Google token'ı
            // Play token'ı olarak ayrıştıramadı. Sahte satın alma denemesinde
            // görülen imza budur (404 değil — 404 yukarıda ayrı yakalanıyor).
            // Token'ın kendisi DEĞİL, yalnız şekli loglanır; bkz. tokenSekli().
            // Fren sayacı YALNIZ 400'de artar (bkz. retSay üstündeki not).
            const retSayisi = (status === 400) ? retSay(req.user.uid) : null;
            console.error(`[VERIFY] ❌ Google Play API hatası (${status || 'durum-yok'}): ${verifyError.message}`
                        + ` — uid:${req.user.uid} sub:${subId} ${tokenSekli(purchaseToken)}`
                        + (retSayisi ? ` ret:${retSayisi}/${DOGRULAMA_RET_TAVANI}` : ''));
            return res.status(503).json({ error: i18n(lang).errors.authFailed });
        }
    } else if (process.env.ALLOW_UNVERIFIED_PURCHASES === 'true') {
        // Yalnız yerel geliştirme. Değişkenin adı bilerek uzun ve rahatsız edici:
        // canlıya yanlışlıkla konmasın diye.
        console.warn(`[VERIFY] ⚠️ DOĞRULAMASIZ KABUL (ALLOW_UNVERIFIED_PURCHASES) — uid:${req.user.uid}`);
    } else {
        // ═══ FAIL-CLOSED [2026-08-16] ═══
        // Eskiden bu dal token'ı SESSİZCE KABUL EDİP aşağıda isPro:true yazıyordu.
        // Yani GOOGLE_PLAY_VERIFY değişkeni unutulursa/silinirse herkese bedava PRO.
        //
        // Bunun teorik olmadığı ölçüldü: aynı gün bir kullanıcı için Google Play
        // 400 "Invalid Value" döndü ve Play Console siparişlerinde o e-posta
        // KAYITLI DEĞİLDİ — cihaz uydurma bir satın alma bildirmişti. Doğrulama
        // açık olduğu için reddedildi; kapalı olsaydı anında PRO olacaktı.
        //
        // Artık doğrulama yapılamıyorsa PRO VERİLMEZ. Ödeme yapmış gerçek bir
        // kullanıcı için bu geçici bir gecikmedir (istemci her açılışta
        // queryPurchases ile yeniden dener, bkz. BillingManager); açık ise kalıcı
        // ve sessizdir. Gecikme, sessiz açığa tercih edildi.
        console.error(`[VERIFY] ⛔ DOĞRULAMA KAPALI — PRO VERİLMEDİ. uid:${req.user.uid}`
                    + ` — GOOGLE_PLAY_VERIFY=true ayarlanmalı (Render → Environment)`);
        return res.status(503).json({ error: i18n(lang).errors.authServiceError });
    }

    // ── Firestore'a Kaydet ──
    const isYearly = subId.includes('yearly');
    const durationMs = isYearly ? 365 * 24 * 60 * 60 * 1000 : 30 * 24 * 60 * 60 * 1000;

    try {
        if (db) {
            const userSubRef = db.collection('subscriptions').doc(req.user.uid);
            const existing = await userSubRef.get();
            const isNewPro = !existing.exists || existing.data().status !== 'active';

            const userEmail = req.user.email || null;
            const userDisplayName = req.user.name || null;

            // [Y2] Google gerçek bitişi verdiyse onu kullan; yoksa eski sabit süre (fallback).
            const effectiveExpiresAt = googleExpiryMs || (Date.now() + durationMs);

            // [Y3 - 2026-08-04] startedAt eskiden koşulsuz `Date.now()` idi. Bu uç HER
            // doğrulamada çağrıldığı için (uygulama açılışı, satın alma geri yükleme) alan
            // sürekli eziliyor, "abonelik başlangıcı" yerine "son doğrulama anı" tutuyordu.
            // Gerçek örnek: 7 Temmuz'da alınan aylık abonelik 23 Temmuz damgası taşıyordu;
            // panelde 31 günlük dönem 15 gün gibi görünüp faturalandırma hatası sanıldı.
            //
            // Öncelik sırası:
            //   1) Google'ın startTime'ı — tek gerçek kaynak, yenilemede değişmez
            //   2) AYNI satın alma jetonuna ait mevcut kayıttaki değer
            //   3) şimdi (ilk kayıt, veya doğrulama kapalıyken yeni jeton)
            // Jeton farklıysa yeni bir abonelik demektir; eski tarih taşınmaz.
            //
            // GÜVENLİK NOTU: startedAt hiçbir yerde OKUNMUYOR — sunucuda da, arayüzde de.
            // Salt gösterim/raporlama alanı. Erişim kontrolü expiresAt (ve users/{uid}.
            // proExpiresAt) üzerinden yürür, bkz. auth middleware. Yani bu alanın değeri
            // hiçbir kullanıcının PRO durumunu etkileyemez.
            const _prev = existing.exists ? existing.data() : null;
            const _samePurchase = !!(_prev && _prev.purchaseToken === purchaseToken);
            const effectiveStartedAt = googleStartMs
                || (_samePurchase ? _prev.startedAt : null)
                || Date.now();

            const _simdi = Date.now();
            const _kayit = {
                status: 'active',
                subscriptionId: subId,
                purchaseToken: purchaseToken,
                isYearly,
                startedAt: effectiveStartedAt,
                expiresAt: effectiveExpiresAt,
                updatedAt: _simdi,
                email: userEmail,
                displayName: userDisplayName,
                verifiedByGoogle: GOOGLE_PLAY_VERIFY  // Doğrulama yapılıp yapılmadığını kaydet
            };

            // [Y4 - 2026-08-27] KONSOLDA OKUNABİLİR ZAMAN DAMGALARI.
            //
            // Sayı alanları (startedAt/expiresAt/updatedAt) AYNEN duruyor: hem
            // istemci hem sunucu onları okuyup karşılaştırıyor, tipi değiştirmek
            // erişim kontrolünü bozardı. Bunlar YANLARINA ekleniyor ve Firebase
            // konsolunda ham epoch yerine tarih görünsün diye varlar.
            //
            // Alan adları bilerek "...Ts" ile bitiyor ki hiçbir okuyucu yanlışlıkla
            // sayı beklerken Timestamp almasın.
            if (admin && admin.firestore && admin.firestore.Timestamp) {
                const T = admin.firestore.Timestamp;
                _kayit.startedAtTs = T.fromMillis(effectiveStartedAt);
                _kayit.expiresAtTs = T.fromMillis(effectiveExpiresAt);
                _kayit.updatedAtTs = T.fromMillis(_simdi);
            }

            // [Y4] YENİLEME SAYISI — yalnız Google doğrulaması açıkken ve sipariş
            // numarası geldiyse yazılıyor. Gelmediğinde alan HİÇ yazılmıyor;
            // merge:true olduğu için önceki doğru değer korunuyor (null yazsaydık
            // doğrulamanın kapalı olduğu bir çağrı iyi veriyi silerdi).
            if (googleOrderId) {
                const _y = yenilemeSayisi(googleOrderId);
                _kayit.latestOrderId = googleOrderId;
                _kayit.yenileme = _y;
                _kayit.yenilemeStr = _y === 0 ? 'İlk satın alma' : (_y + '. yenileme');
            }

            await userSubRef.set(_kayit, { merge: true });

            // ++ EKLENEN KISIM: Native app uyumluluğu için users koleksiyonunu da güncelle
            const userDocRef = db.collection('users').doc(req.user.uid);
            await userDocRef.set({
                isPro: true,
                proExpiresAt: effectiveExpiresAt,
                proPlan: subId
            }, { merge: true });
            // ++ SON

            if (isNewPro) {
                // Toplam PRO sayacı — artık aylık + yıllık BİRLİKTE sayılıyor.
                // Ayrıca kırılım için ayrı alanlar (monthlyCount / yearlyCount).
                const statsRef = db.collection('stats').doc('pro_count');
                await statsRef.set({
                    count: admin.firestore.FieldValue.increment(1),
                    [isYearly ? 'yearlyCount' : 'monthlyCount']: admin.firestore.FieldValue.increment(1)
                }, { merge: true });
                aboneOzetiTazele();   // stats/abone_ozet 60 sn içinde güncellensin
            }
        }
        // Cache'i temizle — bir sonraki istekte taze veri çekilsin
        subscriptionCache.del(req.user.uid);
        console.log(`[VERIFY] ✅ Subscription cache temizlendi — uid:${req.user.uid}`);

        res.json({ success: true, isPremium: true, subscriptionId: subId });
    } catch (error) {
        console.error('[VERIFY] Firestore hatası:', error.message);
        res.status(500).json({ error: 'Doğrulama hatası' });
    }
});

// ═══════════════════════════════════════════════════════════════
// 🔍 BÖLGE TARAMA ENDPOİNTİ (PRO - Günlük 5 Hak)
// ═══════════════════════════════════════════════════════════════

// Grid nokta üretici: merkez etrafında km yarıçaplı noktalar
// ═══════════════════════════════════════════════════════════════════════════
// TARAMA KARA/SIĞLIK KAPISI  (madde 4.13)
// ═══════════════════════════════════════════════════════════════════════════
// SORUN: kullanıcı 2026-08-02'de ekran görüntüsüyle bildirdi — Selçuk/Gebekirse'de
// yapılan taramada "Baraküda %68.3 · 1 m" ve "Yılan Balığı %46.8 · 0 m" pinleri
// kuru zeminde çıktı. Uygulamanın güvenilirliğini doğrudan vuran bir hata.
//
// KÖK SEBEP: /api/scan içinde kara koruması yoktu. generateGridPoints saf
// geometrik ızgara üretiyor; analyzeLocationOffline() ve findNearestSeaPoint()
// yalnızca /api/forecast tarafında çağrılıyordu. Taramanın tek koruması
// calcPointScoreFromWeather içindeki "bathyRaw > 0" idi ve iki deliği vardı:
//   (a) bathyRaw === 0 geçiyordu (0 > 0 yanlış),
//   (b) bathyRaw === null kontrolü tamamen atlıyordu — FAIL-OPEN.
//
// ÖLÇÜM (2026-08-10, kullanıcının bildirdiği nokta 37.9482/27.2591, R=5km,
// 29 ızgara noktası, gerçek EMODnet verisi):
//     bathy > 0 (kara)          : 11   ← mevcut kural zaten eliyordu
//     0 > bathy >= -1.5         :  4   ← SORUNLU PİNLER, kural bunları geçiriyordu
//     -1.5 > bathy >= -2.0      :  0
//     bathy < -2.0 (net deniz)  : 14
//     bathy null                :  0
// Eşik 1.5 ile 2.0 BİREBİR aynı 4 noktayı eliyor (arada nokta yok), o yüzden
// daha az agresif olan 1.5 seçildi. Pin sayısı 18 → 14.
//
// KIYI SNAP TARAMAYA BAĞLANMADI — bilinçli. findNearestSeaPoint() pin başına
// 8-24 ek bathymetry isteği atar; 25-50 pinlik taramada 200-1200 ekstra istek
// demektir. Taramanın işi en iyi noktayı bulmak; şüpheli noktayı elemek
// kaydırmaktan iyidir.
//
// TAVİZ: fail-closed olduğu için bathymetry'si gelmeyen nokta pin üretmez.
// [2026-12-29] Gelmeyen derinlik tarama sonunda bir kez daha soruluyor (eksikDerinlikleriSor);
// yine gelmezse nokta elenir. Belirsiz noktayı göstermemek göstermekten iyi.
const MIN_SCAN_DEPTH_M = 1.5;

/**
 * Taramada derinliği gelmeyen noktaları bir kez daha sorar. İlk turdan daha seyrek (4'er) ve
 * toplamda TARAMA_TEKRAR_SURE_MS ile sınırlı: kaynak tümden kapalıysa kullanıcı uzun beklemesin.
 * @returns {{derinlikler: (number|null)[], nedenler: Object<string, number>}} derinlikler `noktalar` sırasıyla
 */
const TARAMA_TEKRAR_SURE_MS = 12000;
async function eksikDerinlikleriSor(noktalar, durduMu) {
    const derinlikler = new Array(noktalar.length).fill(null);
    const nedenler = {};
    const bitis = Date.now() + TARAMA_TEKRAR_SURE_MS;
    await new Promise(r => setTimeout(r, 1000));
    for (let i = 0; i < noktalar.length; i += 4) {
        const kalanMs = bitis - Date.now();
        if (durduMu() || kalanMs < 500) {
            nedenler['süre yetmedi'] = noktalar.length - i;
            break;
        }
        await Promise.all(noktalar.slice(i, i + 4).map(async (pt, k) => {
            const durum = {};
            const v = await fetchBathymetry(pt.lat, pt.lon, Math.min(5000, kalanMs), durum).catch(() => null);
            derinlikler[i + k] = v;
            if (v === null) {
                const n = durum.hata || 'kaynakta değer yok';
                nedenler[n] = (nedenler[n] || 0) + 1;
            }
        }));
    }
    return { derinlikler, nedenler };
}

function generateGridPoints(centerLat, centerLon, radiusKm) {
    const points = [];
    const latStep = radiusKm / 111;             // 1 derece lat ≈ 111 km
    const lonStep = radiusKm / (111 * Math.cos(centerLat * Math.PI / 180));
    const steps = radiusKm <= 3 ? 2 : radiusKm <= 5 ? 3 : 4; // grid yoğunluğu

    for (let i = -steps; i <= steps; i++) {
        for (let j = -steps; j <= steps; j++) {
            const dist = Math.sqrt(i * i + j * j) * (radiusKm / steps);
            if (dist > radiusKm) continue;
            const lat = parseFloat((centerLat + i * latStep / steps).toFixed(4));
            const lon = parseFloat((centerLon + j * lonStep / steps).toFixed(4));
            points.push({ lat, lon });
        }
    }
    return points;
}

// Tek nokta için skor hesapla (mevcut forecast mantığından)
// Merkez nokta için paylaşılan hava/deniz verisi - scan boyunca tek sefer çekilir
async function fetchCenterWeather(lat, lon) {
    const latF = parseFloat(lat).toFixed(4);
    const lonF = parseFloat(lon).toFixed(4);
    const weatherUrl = omKey(`https://${OM_HOST}/v1/forecast?latitude=${latF}&longitude=${lonF}&daily=temperature_2m_max,wind_speed_10m_max,wind_direction_10m_dominant&hourly=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure,cloud_cover,precipitation,precipitation_probability,weather_code,visibility,uv_index,cape&past_days=1&timezone=auto`);
    const marineUrl = omKey(`https://${OM_MARINE_HOST}/v1/marine?latitude=${latF}&longitude=${lonF}&daily=wave_height_max&hourly=sea_level_height_msl,wave_height,wave_period,wave_direction,wind_wave_height,swell_wave_height,swell_wave_period,swell_wave_direction,sea_surface_temperature,ocean_current_velocity,ocean_current_direction&past_days=7&timezone=auto`);

    let [weather, marine] = await Promise.all([queuedFetch(weatherUrl), queuedFetch(marineUrl)]);

    if (!weather || weather.error) {
        weather = await safeFetchJSON(omKey(`https://${OM_HOST}/v1/forecast?latitude=${latF}&longitude=${lonF}&daily=temperature_2m_max,wind_speed_10m_max,wind_direction_10m_dominant&hourly=temperature_2m,wind_speed_10m,wind_direction_10m,surface_pressure,cloud_cover,precipitation,uv_index,cape,wind_gusts_10m,precipitation_probability,weather_code,visibility&past_days=1&timezone=auto`));
    }
    if (!marine || marine.error) {
        marine = await safeFetchJSON(omKey(`https://${OM_MARINE_HOST}/v1/marine?latitude=${latF}&longitude=${lonF}&daily=wave_height_max&hourly=sea_level_height_msl,wave_height,wave_period,wave_direction,wind_wave_height,swell_wave_height,swell_wave_period,swell_wave_direction,sea_surface_temperature,ocean_current_velocity,ocean_current_direction&past_days=7&timezone=auto`));
    }

    if (!weather || !marine) throw new Error('API_UNAVAILABLE');
    return { weather, marine };
}

// ── PIN BAŞINA HAVA/DENİZ VERİSİ (çoklu koordinat) ──────────────────────────
// SORUN: Tarama, TÜM grid pinleri için merkez noktanın hava/deniz verisini
// kullanıyordu; detaylı analiz ise noktanın KENDİ verisini çekiyordu. Merkezden
// uzak pinlerde eşik tabanlı çarpanlar (ör. wavePeriod ≤3sn & wave >0.3m → ×0.85,
// rain >2mm → ×0.85) bir tarafta tetiklenip diğerinde tetiklenmiyordu; aynı balık
// haritada 54.6, detayda 64 çıkabiliyordu. Merkez pin ise hep örtüşüyordu.
//
// ÇÖZÜM: Open-Meteo tek istekte virgülle ayrılmış koordinat listesi kabul eder ve
// GİRDİ SIRASIYLA bir dizi döndürür (timezone=auto her konum için ayrı çalışır).
// Böylece N pin için 2N istek yerine 2·ceil(N/CHUNK) istek yeterli olur.
// Not: Open-Meteo kotayı KONUM başına sayar — 49 pinlik tarama ≈ 98 çağrı.
const GRID_WX_CHUNK = 10;   // marine past_days=7 payload'ı büyük — 10'arlı böl

// Çoklu koordinatta dizi, tek koordinatta düz nesne döner — ikisini de diziye çevir.
function omList(res, expected) {
    if (!res) return new Array(expected).fill(null);
    return Array.isArray(res) ? res : [res];
}

/**
 * Tarama pini radarı için 5 makro eksen (0-100), istemcinin tür detay ekranındaki
 * formülün BİREBİR aynısı (MainActivity firstRatio/avgRatio): her kalemin score/max
 * oranı [0,1]'e kırpılır; eksende hiç kalem yoksa genel skor kullanılır.
 * Çıktı düz sayılar — ScanModels.ScoreDetails {season,thermal,environment,biology,trigger}.
 */
/** [2026-10-05] Başlık türün 24 saatlik radar eksenleri — pin penceresinde saat çubuğu
 *  seçilince radar o saatin GERÇEK dökümüne hareket eder (eskiden Math.random). */
function taramaSaatlikRadar(fish, key, params, weather, marine, activityWindows, hourlyStartIdx, marineHourlyOffset, lang) {
    try {
        const dokum = new Array(24).fill(null);
        calculateWeightedDailyScore(fish, key, params, weather, marine, activityWindows, hourlyStartIdx, marineHourlyOffset, lang, dokum);
        if (dokum.some(d => !d)) return null;
        return dokum.map(d => taramaRadarEksenleri(d.sd, d.skor));
    } catch (_) { return null; }
}

/** Söz verilen değeri en fazla `ms` bekler; hata ya da süre aşımında null. */
function enFazlaBekle(p, ms) {
    return Promise.race([Promise.resolve(p).catch(() => null), new Promise(r => setTimeout(() => r(null), ms))]);
}

/** Analizdeki korunaklı-su dalga tavanının KOPYA üstünde uygulanışı (tarama pinleri
 *  aynı ızgara nesnesini paylaşabilir; yerinde değiştirmek komşu pini bozardı). */
function taramaDalgaTavani(weather, marine, yay) {
    try {
        if (!yay || !marine?.hourly?.wave_height) return marine;
        const r = Array.isArray(weather?.daily?.wind_speed_10m_max)
            ? weather.daily.wind_speed_10m_max.filter(v => typeof v === 'number' && isFinite(v)) : [];
        if (!r.length) return marine;
        const tavan = fetchDalgaTavani(yay, Math.max(...r));
        if (!tavan) return marine;
        const T = parseFloat(tavan.tavanM.toFixed(2));
        const hourly = { ...marine.hourly };
        for (const alan of ['wave_height', 'wind_wave_height', 'swell_wave_height']) {
            if (Array.isArray(hourly[alan])) hourly[alan] = hourly[alan].map(v => (typeof v === 'number' && v > tavan.tavanM) ? T : v);
        }
        return { ...marine, hourly };
    } catch (_) { return marine; }
}

function taramaRadarEksenleri(sd, genelSkor) {
    if (!sd || typeof sd !== 'object') return null;
    const yedek = Math.max(0, Math.min(1, (Number(genelSkor) || 0) / 100));
    const oran = d => {
        if (!d || typeof d !== 'object') return -1;
        if (typeof d.max === 'number' && d.max > 0 && typeof d.score === 'number')
            return Math.max(0, Math.min(1, d.score / d.max));
        if (typeof d.stars === 'number') return Math.max(0, Math.min(1, d.stars / 5));
        return -1;
    };
    const ilk = (...k) => { for (const a of k) { const r = oran(sd[a]); if (r >= 0) return r; } return yedek; };
    const ort = (...k) => { let t = 0, n = 0; for (const a of k) { const r = oran(sd[a]); if (r >= 0) { t += r; n++; } } return n ? t / n : yedek; };
    const yuzde = v => Math.round(v * 100);
    return {
        season:      yuzde(ilk('season')),
        thermal:     yuzde(ilk('temp', 'temperature')),
        environment: yuzde(ort('wave', 'clarity', 'wind', 'current', 'oxygen')),
        biology:     yuzde(ort('activity', 'moonlight')),
        trigger:     yuzde(ort('pressure', 'upwelling', 'tide', 'cloud')),
    };
}

async function fetchGridWeather(points) {
    const out = new Array(points.length).fill(null);

    const chunks = [];
    for (let i = 0; i < points.length; i += GRID_WX_CHUNK) {
        chunks.push({ start: i, pts: points.slice(i, i + GRID_WX_CHUNK) });
    }

    // Chunk'lar paralel gider — queuedFetch zaten eşzamanlılığı _omQueue.max (5) ile
    // sınırlıyor, dolayısıyla API'ye ani yük binmez. 49 pin ≈ 10 istek ≈ ~1 sn.
    await Promise.all(chunks.map(async ({ start: i, pts: chunk }) => {
        const lats = chunk.map(p => parseFloat(p.lat).toFixed(4)).join(',');
        const lons = chunk.map(p => parseFloat(p.lon).toFixed(4)).join(',');

        // Parametre listeleri fetchCenterWeather ile birebir aynı olmalı — aksi halde
        // calcPointScoreFromWeather bazı alanları bulamaz.
        const weatherUrl = omKey(`https://${OM_HOST}/v1/forecast?latitude=${lats}&longitude=${lons}&daily=temperature_2m_max,wind_speed_10m_max,wind_direction_10m_dominant&hourly=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure,cloud_cover,precipitation,precipitation_probability,weather_code,visibility,uv_index,cape&past_days=1&timezone=auto`);
        const marineUrl = omKey(`https://${OM_MARINE_HOST}/v1/marine?latitude=${lats}&longitude=${lons}&daily=wave_height_max&hourly=sea_level_height_msl,wave_height,wave_period,wave_direction,wind_wave_height,swell_wave_height,swell_wave_period,swell_wave_direction,sea_surface_temperature,ocean_current_velocity,ocean_current_direction&past_days=7&timezone=auto`);

        let wRes = null, mRes = null;
        try {
            [wRes, mRes] = await Promise.all([
                queuedFetch(weatherUrl, 20000),
                queuedFetch(marineUrl, 20000)
            ]);
        } catch (e) {
            console.log(`[SCAN] grid hava chunk hatası (${i}-${i + chunk.length - 1}):`, e.message);
        }

        const wArr = omList(wRes, chunk.length);
        const mArr = omList(mRes, chunk.length);

        for (let k = 0; k < chunk.length; k++) {
            const w = wArr[k], m = mArr[k];
            // Eksik/hatalı yanıtta null bırakılır → çağıran merkez verisine düşer.
            // Uydurma değer ÜRETİLMEZ.
            if (w && !w.error && w.hourly && m && !m.error && m.hourly) {
                out[i + k] = { weather: w, marine: m };
            }
        }
    }));

    return out;
}

// ── EKSİK FONKSİYON 1: EMODnet sadece Avrupa'da çalışır, gerisi GEBCO'ya yönlendirilir ──
function isEmodnetArea(lat, lon) {
    // Kaba Avrupa, Akdeniz, Karadeniz sınırları
    return (lat >= 25 && lat <= 75 && lon >= -30 && lon <= 45);
}

// ── EKSİK FONKSİYON 2: GEBCO MapServer'ın text/plain çıktısını ayrıştırır ──
function parseGebcoDepth(text) {
    if (!text || text.includes('<?xml') || text.includes('ServiceExceptionReport')) return null;

    // GEBCO çıktısı genellikle "value_0 = '-45'" veya "value = '-45.5'" şeklindedir
    const match = text.match(/value[^=]*=\s*['"]?(-?\d+(?:\.\d+)?)['"]?/i) ||
        text.match(/(-?\d+(?:\.\d+)?)/);

    if (match && match[1]) {
        return parseFloat(match[1]);
    }
    return null;
}

// ── DÜZELTİLMİŞ FETCH FONKSİYONU ──
// `durum` verilirse null'ın BAĞLANTI HATASI yüzünden döndüğü durum.hata alanına yazılır;
// alan boşsa kaynak yanıt vermiş ama o noktada değer yoktur.
async function _fetchBathymetryBase(lat, lon, timeoutMs = 5000, durum = {}) {
    const latNum = parseFloat(lat);
    const lonNum = parseFloat(lon);
    const latF = latNum.toFixed(4);
    const lonF = lonNum.toFixed(4);

    // Hazar: GEBCO okyanus seviyesine göre verir, Hazar 29 m alçakta → yerel ızgara.
    const hazar = hazarDerinlik(latNum, lonNum);
    if (hazar !== undefined) return hazar;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
        let url;
        let isG = false;

        if (isEmodnetArea(latNum, lonNum)) {
            // Avrupa bölgesi için EMODnet (Yüksek hassasiyet)
            url = `https://rest.emodnet-bathymetry.eu/depth_sample?geom=POINT(${lonF} ${latF})`;
        } else {
            // Global bölgeler (Brezilya, Tayland, Florida vb.) için GEBCO
            isG = true;
            const delta = 0.005; // 0.0005 çok dardı, MapServer hata vermemesi için büyütüldü
            const minL = (lonNum - delta).toFixed(4);
            const minA = (latNum - delta).toFixed(4);
            const maxL = (lonNum + delta).toFixed(4);
            const maxA = (latNum + delta).toFixed(4);

            // DÜZELTME: GEBCO_LATEST_2 sorgulanabilir (queryable) olan tek katmandır.
            url = `https://wms.gebco.net/mapserv?` +
                `SERVICE=WMS&VERSION=1.1.1&REQUEST=GetFeatureInfo` +
                `&LAYERS=GEBCO_LATEST_2&QUERY_LAYERS=GEBCO_LATEST_2` +
                `&BBOX=${minL},${minA},${maxL},${maxA}` +
                `&WIDTH=101&HEIGHT=101&X=50&Y=50&SRS=EPSG:4326&INFO_FORMAT=text/plain&STYLES=`;
        }

        trackApiUsage(url);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timeoutId);

        if (!res.ok) {
            console.log(`[BATHYMETRY] HTTP ${res.status} from ${isG ? 'GEBCO' : 'EMODnet'}`);
            durum.hata = `HTTP ${res.status}`;
            return null;
        }
        if (res.status === 204) return null;   // yanıt var, bu noktada değer yok

        if (isG) {
            const text = await res.text();
            console.log(`[GEBCO] Raw Response for ${latF},${lonF}:`, text.substring(0, 150));
            const depth = parseGebcoDepth(text);
            console.log(`[GEBCO] Parsed Depth: ${depth}`);
            if (depth === null) durum.hata = 'okunamayan yanıt';   // GEBCO bütün dünyayı kapsar
            return depth;
        } else {
            const b = await res.json();
            if (b && b.avg !== undefined) {
                return (b.smoothed !== undefined && b.smoothed < 0) ? b.smoothed : b.avg;
            }
            return null;
        }
    } catch (e) {
        clearTimeout(timeoutId);
        console.log(`[BATHYMETRY] Fetch failed: ${e.message}`);
        durum.hata = e.name === 'AbortError' ? 'zaman aşımı' : (e.cause?.code || e.name || 'bağlantı hatası');
        return null;
    }
}

async function fetchBathymetry(lat, lon, timeoutMs = 5000, durum = {}) {
    const latNum = parseFloat(lat);
    const lonNum = parseFloat(lon);

    // [FUZZY CACHE] 0.01 hassasiyetle (yaklaşık 1.1km) cache key.
    // Farklı kullanıcılar yakın yerlere tıkladığında aynı veriyi paylaşır.
    const ck = `b_${latNum.toFixed(4)}_${lonNum.toFixed(4)}`;
    const hit = bathyCache.get(ck);
    if (hit !== undefined) return hit;

    const val = await _fetchBathymetryBase(lat, lon, timeoutMs, durum);
    // Sadece başarılı veya gerçek null (kara) yanıtlarını cache'le.
    // Timeout durumunda null döner ama onu cache'lemeyelim ki tekrar denenebilsin.
    if (val !== null) {
        bathyCache.set(ck, val);
    }
    return val;
}

// Snap için hassas (non-fuzzy) bathymetry fetch
async function fetchBathymetrySnap(lat, lon, durum = {}) {
    // Anahtar tam nokta (4 ondalık ~11 m) — snap ızgarası bundan daha ince
    // adım atmıyor, dolayısıyla çakışma olmaz.
    const ck = 's_' + parseFloat(lat).toFixed(4) + '_' + parseFloat(lon).toFixed(4);
    const hit = snapBathyCache.get(ck);
    if (hit !== undefined) return hit;

    // Snap işlemi için 4 saniye timeout yeterli (hızlı sonuç için)
    const val = await _fetchBathymetryBase(lat, lon, 4000, durum);
    // [2026-12-29] Bağlantı hatası hiç saklanmaz: saklansaydı kullanıcının hemen ardından
    // yaptığı deneme 10 dakika boyunca yine "kara" çıkardı.
    if (val === null && durum.hata) return null;
    // null'ı KISA tut: kaynak o an düşmüş olabilir, bir haftalık "burada veri
    // yok" yanlış bir kalıcılık olurdu.
    snapBathyCache.set(ck, val, val === null ? 600 : 604800);
    return val;
}

// ─────────────────────────────────────────────────────────────────────────────
// KIYI SNAP — Kara (bathyRaw > 0) tespit edildiğinde en yakın deniz noktasını
// bulur. Sadece CERTAIN_LAND durumunda çağrılır (iç bölge/dalga-yok için değil).
//
// Algoritma: 8 pusula yönünde 6 kademeli halka arama (100 → 200 → 300 → 500
//            → 800 → 1200 m). İlk deniz bulunan halkada durur.
// Her halkada 8 bathymetry çağrısı paralel yapılır (4s timeout).
// İlk bulunan ≥1m derin noktayı döner.
// ─────────────────────────────────────────────────────────────────────────────

// OpenStreetMap'e göre denizde olan ama dalga modelinin kara saydığı nokta (kapalı körfez, liman) için
// en yakın dalga verisi: { marine, km } · { hata: true } istek başarısız · { } yakında veri yok.
// Adaylar 1-12 km'de, denizde, aynı denizde (getRegion) ve arada 300 m'den uzun kara olmadan.
// Önce hepsine TEK hafif istek (yalnız bugünün dalgası), sonra seçilene tam istek. Hangi noktada
// veri olduğu model ızgarasına bağlı, değişmez → 30 gün saklanır.
async function yakinDenizVerisi(lat, lon, pastDays) {
    const la = parseFloat(lat), lo = parseFloat(lon);
    const ck = `yakindeniz_v1_${la.toFixed(2)}_${lo.toFixed(2)}`;
    let sec = acikSuCache.get(ck);
    if (sec === undefined) {
        // Dalga modelinin her hücresinden (1/24°) noktaya en yakın deniz yeri. Yalnız 8 yöne bakmak
        // İzmit gibi dar körfezde hep karaya düşüyordu.
        const bolge = getRegion(la, lo), yerler = [], hucreler = new Set(), adaylar = [];
        for (let i = -12; i <= 12; i++) for (let j = -16; j <= 16; j++) {
            const a = la + i * 0.01, b = lo + j * 0.01, km = haversineKm(la, lo, a, b);
            if (km >= 1 && km <= 12 && denizMi(a, b) === true) yerler.push({ a, b, km });
        }
        yerler.sort((x, y) => x.km - y.km);
        for (const { a, b, km } of yerler) {
            const h = Math.round(a * 24) + '_' + Math.round(b * 24);
            if (hucreler.has(h) || getRegion(a, b) !== bolge || aradakiKaraM(la, lo, a, b) > 300) continue;
            hucreler.add(h);
            adaylar.push({ lat: a.toFixed(4), lon: b.toFixed(4), km });
        }
        if (!adaylar.length) return {};
        const r = await queuedFetch(omKey(`https://${OM_MARINE_HOST}/v1/marine?latitude=${adaylar.map(x => x.lat).join(',')}&longitude=${adaylar.map(x => x.lon).join(',')}&hourly=wave_height&forecast_days=2&timezone=GMT`), 8000);
        const liste = Array.isArray(r) ? r : r && !r.error ? [r] : null;
        if (!liste || liste.length !== adaylar.length) return { hata: true };
        const i = liste.findIndex(x => x?.hourly?.wave_height?.some(v => v > 0));
        sec = i < 0 ? null : adaylar[i];
        // "Yok" kısa saklanır: o günün denizi dümdüz olabilir.
        acikSuCache.set(ck, sec, sec ? 2592000 : 10800);
    }
    if (!sec) return {};
    const m = await queuedFetch(omKey(`https://${OM_MARINE_HOST}/v1/marine?latitude=${sec.lat}&longitude=${sec.lon}&daily=wave_height_max&hourly=sea_level_height_msl,wave_height,wave_period,wave_direction,wind_wave_height,swell_wave_height,swell_wave_period,swell_wave_direction,sea_surface_temperature,ocean_current_velocity,ocean_current_direction&past_days=${pastDays}&timezone=auto`), 10000);
    return m && !m.error && m.hourly?.wave_height ? { marine: m, km: sec.km } : { hata: true };
}

// `durum` verilirse aramadaki bağlantı hatası durum.hata'ya yazılır: null sonuç o zaman
// "yakında deniz yok" değil "bakılamadı" demektir.
async function findNearestSeaPoint(lat, lon, durum = {}) {
    const latF = parseFloat(lat);
    const lonF = parseFloat(lon);

    // 8 pusula yönü: [dLat katsayısı, dLon katsayısı]
    // Sıralama: önce kardinal (N/S/E/W), sonra çapraz — genellikle kıyı kardinal yöndedir
    const DIRS = [
        [0, -1],  // Batı (deniz genellikle batıda — Türk kıyıları)
        [0, 1],   // Doğu
        [1, 0],   // Kuzey
        [-1, 0],  // Güney
        [1, -1],  // KuzeyBatı
        [-1, -1], // GüneyBatı
        [1, 1],   // KuzeyDoğu
        [-1, 1],  // GüneyDoğu
    ];

    // Türkiye enlemi ~39°N için derece/metre yaklaşımı
    // 1° lat ≈ 111,320m → 100m ≈ 0.00090°
    // 1° lon ≈ 86,500m (cos39°×111320) → 100m ≈ 0.00116°
    const BASE_LAT = 0.0009;
    const BASE_LON = 0.00116;

    // [2026-08-26] 3 halka (300/700/1200 m) yerine 6 halka.
    //
    // SORUN: kullanıcıya gösterilen "Kıyıdan Uzaklık" neredeyse HER ZAMAN
    // 301 m çıkıyordu. Sebep mesafenin gerçekten 301 m olması değil, ilk
    // halkanın yarıçapının 301 m olmasıydı — 0.0027° × 111.320 = 300,6 m.
    // Kardinal yönler (301/303 m) çaprazlardan (~427 m) hep daha yakın
    // olduğu için sıralama da hep onları seçiyordu. Yani ekrandaki sayı bir
    // ölçüm değil, arama ızgarasının adım boyuydu; gerçek mesafe 40 m de
    // olabilirdi 295 m de.
    //
    // Halkalar sıklaşınca sayı gerçeğe yaklaşıyor. Maliyet artışı görünenden
    // küçük: arama İLK deniz bulunan halkada duruyor ve kıyıya yakın
    // tıklamaların çoğu 100 m halkasında bitiyor — o durumda çağrı sayısı
    // eskisiyle AYNI (8). Artış yalnız gerçekten uzak noktalarda oluyor,
    // üstelik artık önbelleklenerek.
    //
    // Türkiye kıyıları EMODnet'ten okunuyor (isEmodnetArea), GEBCO değil;
    // GEBCO yalnız Avrupa dışı noktalarda devreye giriyor.
    const RINGS = [1, 2, 3, 5, 8, 12].map(k => ({
        dLat: BASE_LAT * k, dLon: BASE_LON * k,
    }));

    for (const ring of RINGS) {
        const candidates = DIRS.map(([dy, dx]) => {
            const cLat = (latF + dy * ring.dLat).toFixed(4);
            const cLon = (lonF + dx * ring.dLon).toFixed(4);
            // Gerçek mesafe (Pisagor — düz dünya yaklaşımı, <2km için yeterli)
            // Bir ondalık, yuvarlama YOK.
            //
            // Önce 10 m'ye yuvarlanıyordu; o sırada metin "Kıyıdan Uzaklık"
            // diyordu ve sayı gerçekten uydurmaydı — kıyıya olan mesafe hiç
            // ölçülmüyor. Metin "analiz noktası şu kadar açığa alındı"ya
            // dönünce sayının anlamı da değişti: tıklanan nokta ile kaydırılan
            // nokta arasındaki mesafe TAM olarak hesaplanabiliyor. Artık
            // yuvarlamak doğru bilgiyi köreltmek olur.
            //
            // Değerler yine halka yarıçaplarında toplanacak (100,2 / 200,5 /
            // 141,8 ...) çünkü arama ızgarası öyle kuruluyor; ondalık bunu
            // gizlemiyor, yalnız olduğu gibi gösteriyor.
            const dm = Math.round(Math.sqrt(
                Math.pow(dy * ring.dLat * 111320, 2) +
                Math.pow(dx * ring.dLon * 86500, 2)
            ) * 10) / 10;
            return { lat: cLat, lon: cLon, distM: dm };
        });

        // Halkanın 8 noktasını paralel sorgula
        const results = await Promise.all(
            candidates.map(async (c) => {
                const d = {};
                const raw = await fetchBathymetrySnap(c.lat, c.lon, d);
                if (d.hata) durum.hata = d.hata;
                return { ...c, bathyRaw: raw };
            })
        );

        // Derinlik servisi hiç yanıt vermiyorsa kalan halkalar da 4'er saniye bekletir. Nokta zaten
        // deniz sayılacaksa (erkenBirak) kullanıcı bunu beklemesin.
        if (durum.erkenBirak && durum.hata && results.every(r => r.bathyRaw === null)) return null;

        // ≥0.1m derin deniz noktaları (bathyRaw < -0.1) — Sığ su avcıları (Mırmır vb.) için hassaslaştırıldı
        const seaPoints = results.filter(r => r.bathyRaw !== null && r.bathyRaw < -0.1);
        if (seaPoints.length > 0) {
            // Birden fazla bulunursa en yakını seç
            seaPoints.sort((a, b) => a.distM - b.distM);
            const best = seaPoints[0];
            return {
                lat: best.lat,
                lon: best.lon,
                depthRaw: best.bathyRaw,
                distanceM: best.distM
            };
        }
    }

    return null; // Yakın çevrede deniz bulunamadı
}

// ─── Marine time dizisinden bugünün başlangıç indeksini bul ──────────────────
// past_days=7 ile gelen dizide bugün genellikle 168. indekste başlar, ama
// gün sınırları UTC'ye göre kayabilir — string eşleşmesi kesin çözüm.
function findTodayIndex(timeArray, utcOffsetSeconds = 0) {
    if (!timeArray || !Array.isArray(timeArray)) return 0;
    // Sunucu saati (UTC) + yerel fark = koordinatın gerçek yerel zamanı
    const localTime = new Date(Date.now() + (utcOffsetSeconds * 1000));
    const todayStr = localTime.toISOString().split('T')[0];
    const idx = timeArray.findIndex(t => t && t.startsWith(todayStr));
    return idx >= 0 ? idx : 0;
}

// Paylaşılan hava verisiyle tek nokta skoru hesapla (API çağrısı yok)
function calcPointScoreFromWeather(lat, lon, weather, marine, bathyRaw, fishKey, lang, centerChlorophyll = null, ek = null) {
    if (!weather || !marine || !weather.hourly || !marine.hourly || !marine.hourly.time) return null;

    const latF = parseFloat(lat).toFixed(4);
    const lonF = parseFloat(lon).toFixed(4);
    const now = new Date();
    const _utcOff = weather.utc_offset_seconds || 0;

    // Zaman hesaplamaları
    const clickHour = Math.floor((Date.now() / 1000 + _utcOff) % 86400 / 3600);
    const regionName = getRegion(latF, lonF) || "AÇIK DENİZ";

    try {
        // [BACKSTOP] Kara/sığlık kapısı. Asıl eleme /api/scan döngüsünde yapılıyor
        // (sayaç tutabilmek için); bu satır fonksiyon başka bir yerden çağrılırsa diye
        // ikinci katman. Eski hali "bathyRaw !== null && bathyRaw > 0" idi: 0 m karayı
        // geçiriyor, null (veri yok) durumunda kontrolü tamamen atlıyordu.
        if (bathyRaw === null) return null;
        if (bathyRaw >= -MIN_SCAN_DEPTH_M) return null;
        // Marine veri kontrolü
        if (!marine.hourly.wave_height || marine.hourly.wave_height.length === 0) return null;

        const correctedClickHour = clickHour;
        // [O2] Weather bugün indeksi time dizisinden; yoksa 24 (eski davranış)
        const _wToday = findTodayIndex(weather.hourly?.time, _utcOff);
        const hourlyOffset = _wToday > 0 ? _wToday : 24;
        const hourlyIdx = hourlyOffset + correctedClickHour;

        // Marine: bugünün başlangıcını bul
        const marineHourlyOffset = findTodayIndex(marine.hourly.time, _utcOff);
        const marineHourlyIdx = marineHourlyOffset + correctedClickHour;

        // [2026-10-05] DETAYLI ANALİZLE AYNI GİRDİLER. Sahip bildirdi: pinde "istavrit 62",
        // aynı noktanın analizinde kalamar 69 · sübye 63 · istavrit 62. Sebep: tarama dip
        // verisini BEKLEMEDEN puanlıyordu (substrat null → kum seven kalamar/sübyenin
        // uyum bonusu yok); uydu SST'si, kıyı yapısı, sığ su dalgası, kıyı açısı ve
        // korunaklı su dalga tavanı da yoktu. `ek` tarama döngüsünde analizle AYNI
        // önbellek anahtarlarıyla çekiliyor.
        const depthAvg = bathyRaw !== null ? Math.abs(bathyRaw) : null;
        const kiyiDuz = kiyiYapiDuzeltmesi(parseFloat(lat), parseFloat(lon), bathyRaw);
        const rawWaterTemp = marine.hourly.sea_surface_temperature?.[marineHourlyIdx];
        const omTemp = safeWaterTemp(rawWaterTemp, regionName, now.getMonth(), latF);
        const izgaraKm = (marine.latitude && marine.longitude)
            ? haversineKm(parseFloat(lat), parseFloat(lon), parseFloat(marine.latitude), parseFloat(marine.longitude)) : 0;
        const tempWater = (ek && ek.sstSat) ? sstBirlestir(ek.sstSat, omTemp, izgaraKm, null, true).deger : omTemp;
        const wavePeriod = safeNum(marine.hourly?.wave_period?.[marineHourlyIdx]);
        const wave = applyShoaling(safeNum(marine.hourly.wave_height?.[marineHourlyIdx]), wavePeriod, depthAvg);
        const windSpeed = safeNum(weather.hourly.wind_speed_10m?.[hourlyIdx]);
        const windDir = safeNum(weather.daily?.wind_direction_10m_dominant?.[1]);
        const pressure = safeNum(weather.hourly.surface_pressure?.[hourlyIdx], 1013);
        const rain = safeNum(weather.hourly.precipitation?.[hourlyIdx]);
        const cloud = safeNum(weather.hourly.cloud_cover?.[hourlyIdx], 50);
        const uv = safeNum(weather.hourly.uv_index?.[hourlyIdx], 0);
        const clarity = calculateClarity(wave, windSpeed, rain, centerChlorophyll);
        const currentEst = estimateCurrent(wave, windSpeed, regionName);
        const sunTimes = SunCalc.getTimes(now, parseFloat(latF), parseFloat(lonF));
        const timeMode = getTimeOfDay(clickHour, sunTimes, _utcOff); // K2
        const moon = SunCalc.getMoonIllumination(now);
        const moonPos = SunCalc.getMoonPosition(now, parseFloat(latF), parseFloat(lonF));
        // [DÜZELTME] Gelgit Akıntısı (tideFlow) — forecast/fish-search/instant blokların
        // hepsinde aynı formülle hesaplanıp calculateFishScore'a geçiriliyor; bu fonksiyon
        // (scan/pin skorlaması) moon/moonPos zaten hesaplamışken tideFlow'u hiç üretmiyordu.
        // params.tideFlow tanımsız kalınca calculateFishScore'daki varsayılan (tideFlow=0)
        // devreye giriyor ve "if (tideFlow > 0)" bloğu (s_trigger'a +katkı) HARİTA/TARAMA
        // pinlerinde her zaman sessizce atlanıyordu — aynı balık/an için forecast skorundan
        // sistematik olarak düşük çıkabiliyordu.
        const tideAmplitude_s = 1.0 + Math.abs(Math.cos(moon.phase * Math.PI * 2)) * 0.5;
        const tideFlow_s = gelgitAkisi(marine, marineHourlyIdx) ?? (tideAmplitude_s * Math.abs(Math.sin(moonPos.altitude)) * 1.5);

        const oxygenData = calculateOxygen(tempWater, getSalinity(regionName, latF, lonF), centerChlorophyll, timeMode);
        const oxygen = oxygenData.mgL;
        const upwelling = calculateUpwelling(windSpeed, windDir, regionName);
        const solunar = getSolunarWindow(now, parseFloat(latF), parseFloat(lonF));

        // [YENİ] Marine hourly
        const swellHeight = safeNum(marine.hourly?.swell_wave_height?.[marineHourlyIdx]);
        const oceanCurrent = akintiMs(marine.hourly?.ocean_current_velocity?.[marineHourlyIdx]);
        const tempShock = calculateTempShock(marine, marineHourlyOffset);
        // YENİ (1C)
        const windGust_s = safeNum(weather.hourly?.wind_gusts_10m?.[hourlyIdx]);
        const precipProb_s = safeNum(weather.hourly?.precipitation_probability?.[hourlyIdx]);
        const weatherCode_s = safeNum(weather.hourly?.weather_code?.[hourlyIdx]);
        const visibility_s = safeNum(weather.hourly?.visibility?.[hourlyIdx], 20000);
        const waveDirection_s = safeNum(marine.hourly?.wave_direction?.[marineHourlyIdx]);
        const windWaveHeight_s = safeNum(marine.hourly?.wind_wave_height?.[marineHourlyIdx]);
        const swellPeriod_s = safeNum(marine.hourly?.swell_wave_period?.[marineHourlyIdx]);
        const cape_s = safeNum(weather.hourly?.cape?.[hourlyIdx]);

        const params = {
            tempWater, wave, windSpeed, windDir, clarity, rain, pressure,
            timeMode, solunar, region: regionName, targetDate: now, isInstant: false,
            currentSpeed: currentEst,
            pressureTrend: (() => {
                if (weather.hourly?.surface_pressure) {
                    const pIdx = hourlyOffset + clickHour;
                    // [DÜZELTME] 6 saatlik pencere kullanılıyordu; forecast günlük döngüsü,
                    // forecast anlık bloğu ve fish-search'ün üçü de 24 saatlik trend kullanıyor.
                    // Kısa pencere basınç değişimini küçük gösterip trigger'ı eksik hesaplıyordu.
                    const pStart = Math.max(0, pIdx - 24); // 24 saatlik trend
                    return calculatePressureTrend(weather.hourly.surface_pressure.slice(pStart, pIdx + 1));
                }
                return { trend: 'STABLE', change: 0 };
            })(),
            moonPhase: moon.phase,
            moonAltitude: moonPos.altitude,
            tideFlow: tideFlow_s,
            lat: parseFloat(latF), lon: parseFloat(lonF),
            depthAvg: kiyiYapiPuanDerinligi(kiyiDuz, depthAvg),
            salinity: getSalinity(regionName, latF, lonF),
            hour: clickHour,
            cloudCover: cloud,
            uvIndex: uv,
            wavePeriod,
            swellHeight,
            oceanCurrent,
            tempShock,
            acclimTemp: tempShock.acclimTemp,
            thermoclineDepth: estimateThermoclineDepth(tempWater, now.getMonth(), regionName, latF),
            moonlightIntensity: calculateMoonlightIntensity(now, parseFloat(latF), parseFloat(lonF), cloud),
            // [DÜZELTME] Eskiden null geçiliyordu → forecast'in "şimdi" hesabı gerçek klorofil
            // kullandığından (plankton/besin-zinciri bonusu) scan ile forecast arasında sistematik
            // 1-3 puanlık fark oluşuyordu (ör. SÜRÜ türü Kolyoz'da). Merkez klorofili tüm pinlere
            // uygulanır (klorofil 3km çapta neredeyse sabittir).
            chlorophyll: centerChlorophyll,
            isBoat: false,
            substrate: (kiyiDuz && kiyiDuz.dip) || (ek && ek.substrate)
                || dipBul(lat, lon, depthAvg)
                || substrateCache.get(`sub_${parseFloat(lat).toFixed(3)}_${parseFloat(lon).toFixed(3)}`) || null,
            shoreBearing: (ek && ek.shoreBearing) || null,
            capeAlert: capeAlertLevel(cape_s, weatherCode_s, precipProb_s, rain),
            cape: parseFloat(cape_s.toFixed(0)),
            windGust: windGust_s, precipProb: precipProb_s, weatherCode: weatherCode_s,
            visibility: visibility_s, waveDirection: waveDirection_s,
            windWaveHeight: windWaveHeight_s, swellPeriod: swellPeriod_s,
            oxygen, upwelling,
            utcOffsetSeconds: _utcOff // K2: saatlik timeMode konum-yerel hesaplansın
        };

        // Günlük ağırlıklı skor için activityWindows ve hourlyStartIdx
        const activityWindows = calculateActivityWindows(now, parseFloat(latF), parseFloat(lonF), _utcOff); // K2
        const hourlyStartIdx = 24;

        // [KRİTİK] Değişkenleri fonksiyon kapsamında (scope) garantiye al
        let depthVal = (depthAvg !== null) ? Math.round(depthAvg) : null;
        let zone = (depthVal === null) ? null : getZoneLabel(depthVal, lang);
        let substrateVal = params.substrate || null;

        const utcOff = weather.utc_offset_seconds || 0;
        const localTimeStr = new Date(Date.now() + (utcOff * 1000)).toISOString().replace('T', ' ').slice(0, 16);
        // [2026-10-05] Pin detayı için GERÇEK hava/rüzgâr/ay. Uygulama penceresi bu alanlar
        // yokken "%68 AY · 22° HAVA · 8kt RÜZGAR" sabitlerini gösteriyordu (cihazda doğrulandı).
        const _airT = safeNum(weather.hourly?.temperature_2m?.[hourlyIdx], null);
        const commonResult = { depth: depthVal, zone, tempWater: parseFloat(tempWater.toFixed(1)), substrate: substrateVal, localTime: localTimeStr, utcOffset: utcOff, oxygen: parseFloat(oxygen.toFixed(1)), upwelling: parseFloat(upwelling.toFixed(2)),
            airTemp: (_airT === null || !isFinite(_airT)) ? null : parseFloat(_airT.toFixed(1)),
            windSpeed: isFinite(windSpeed) ? Math.round(windSpeed) : null,          // km/s (Open-Meteo varsayılanı)
            moonIllum: (moon && isFinite(moon.fraction)) ? Math.round(moon.fraction * 100) : null };

        if (!fishKey) {
            const resultsMap = new Map();
            for (const [key, fish] of Object.entries(SPECIES_DB || {})) {
                if (!isInHabitat(fish, parseFloat(latF), parseFloat(lonF), regionName)) continue;
                try {
                    const instantResult = calculateFishScore(fish, key, params, lang);
                    const scoreDetails = instantResult ? instantResult.scoreDetails : null;
                    const dailyResult = calculateWeightedDailyScore(fish, key, params, weather, marine, activityWindows, hourlyStartIdx, marineHourlyOffset, lang);
                    const hourlyScores = dailyResult ? dailyResult.hourlyScores : null;
                    // [STANDART] Tür skoru ANLIK (o anki saat) skordur. Neden günlük değil:
                    // Tarama pinine tıklayınca açılan detay panelinin varsayılan "ŞİMDİ" sekmesi
                    // de anlık skora göre sıralar; harita ile panelin AYNI türü/temeli göstermesi
                    // için ikisi de anlık olmalı. (Günlük ortalama kullanılırsa harita gün boyu
                    // sabit kalır ve hep stabil türler kazanır → "hep aynı balık" sorunu.)
                    // hourlyScores yine 24 saatlik dizi olarak taşınır (detay grafiği için).
                    const score = instantResult ? instantResult.finalScore : 0;
                    if (score > 0) {
                        const scientificName = (fish.scientificName || fish.name).toLowerCase().trim();
                        const existing = resultsMap.get(scientificName);
                        let shouldReplace = !existing;
                        if (existing) {
                            const currentIsSpecific = fish.regions && fish.regions.includes(regionName);
                            const existingIsSpecific = existing.fish.regions && existing.fish.regions.includes(regionName);
                            if (currentIsSpecific && !existingIsSpecific) {
                                shouldReplace = true;
                            } else if (!currentIsSpecific && existingIsSpecific) {
                                shouldReplace = false;
                            } else {
                                shouldReplace = score > existing.score;
                            }
                        }
                        if (shouldReplace) {
                            const _fn = getLoc(fish, "name", lang);
                            resultsMap.set(scientificName, {
                                score,
                                key,
                                targetClass: avSinifi(key),   // 'target' | 'bycatch'
                                name: _fn,
                                fish: fish,
                                hourlyScores,
                                scoreDetails
                            });
                        }
                    }
                } catch (e) { }
            }

            const sorted = Array.from(resultsMap.values()).sort((a, b) => b.score - a.score);

            // Uygun türler — istilacı/koruma/ticari HARİÇ (bunlar bir merayı temsil eden
            // "başlık balık" olamaz; ör. istilacı aslan balığı bir merayı tanımlayamaz).
            const EXCLUDED_AGG = ['İSTİLACI', 'KORUMA', 'TİCARİ'];

            // [2026-09-23] YAN-YAKALANAN TÜRLER DE BAŞLIK OLAMAZ.
            //
            // Tarama pini "burada ne var" değil "burada NEYİ AVLARIM" sorusuna
            // cevap vermeli. Müren, vatoz, trakonya, balon balığı gibi türler en
            // yüksek puanı alsa bile bir merayı tanımlamaz — kullanıcı onları
            // hedefleyerek gitmez. Ölçüt avSinifi ile AYNI: oltayla hedeflenir mi
            // (bkz. ~5595; AV_DEGERI < 0.6 veya YEM_HIRSIZI → 'bycatch').
            //
            // ÖLÇÜLDÜ (23 Eyl 2026): 878 türün 76'sı (%8,7) bycatch, Türkiye'de 34.
            // Pin YALNIZ o noktada en yüksek puanlı tür bunlardan biriyse değişir;
            // o zaman da skor DÜŞER (birinci elenir, ikinci geçer) — asla yükselmez.
            //
            // MUAFLAR — sahip kararı (23 Eyl): sürü/yem balıkları hedef sayılır,
            // çünkü sabiki ile BİLEREK avlanıyorlar ve pinde görünmeleri işe yarar.
            // hamsi/istavrit/kolyoz zaten 'target', listeye gerek yok.
            const SURU_MUAF = new Set(['sardalya', 'papalina', 'caca', 'tirsi', 'aterin']);
            const eligibleSorted = sorted.filter(f =>
                f.fish && !EXCLUDED_AGG.includes(f.fish.category)
                && (f.targetClass !== 'bycatch' || SURU_MUAF.has(f.key)));
            const headline = eligibleSorted[0] || null;
            const topFish = eligibleSorted.slice(0, 3).map(f => f.name);

            // [KARAR] Mera skoru = o an en yüksek UYGUN balığın ANLIK skoru. Böylece harita
            // pini, detay panelinin "ŞİMDİ" sekmesinin en üst satırıyla (balık VE sayı) birebir
            // eşleşir. (Aggregasyon/harman yöntemi yalnızca forecast HUD'un "genel skoru"nda
            // kullanılır; harita pini tek-balık tam-eşleşme gösterir.)
            const spotScore = headline ? headline.score : 0;
            const hourlyRadar = headline
                ? taramaSaatlikRadar(headline.fish, headline.key, params, weather, marine, activityWindows, hourlyStartIdx, marineHourlyOffset, lang) : null;

            return { ...commonResult, score: spotScore, fishName: headline ? headline.name : "", topFish, hourlyScores: headline ? headline.hourlyScores : null, scoreDetails: headline ? headline.scoreDetails : null, hourlyRadar };
        } else {
            const fish = SPECIES_DB[fishKey];
            if (!fish) return null;
            if (!isInHabitat(fish, parseFloat(latF), parseFloat(lonF), regionName)) return null;
            const instantResult = calculateFishScore(fish, fishKey, params, lang);
            const scoreDetails = instantResult ? instantResult.scoreDetails : null;
            const dailyResult = calculateWeightedDailyScore(fish, fishKey, params, weather, marine, activityWindows, hourlyStartIdx, marineHourlyOffset, lang);
            const hourlyScores = dailyResult ? dailyResult.hourlyScores : null;
            // [STANDART] Tek-tür tarama skoru da ANLIK skordur — detay panelinin "ŞİMDİ" sekmesiyle eşleşsin.
            const score = instantResult ? instantResult.finalScore : 0;
            const _n1 = getLoc(fish, "name", lang);
            const hourlyRadar = taramaSaatlikRadar(fish, fishKey, params, weather, marine, activityWindows, hourlyStartIdx, marineHourlyOffset, lang);
            return { ...commonResult, score, fishName: _n1, topFish: [_n1], hourlyScores, scoreDetails, hourlyRadar };
        }
    } catch (e) {
        console.log('[SCAN-SCORE] Error:', e.message);
        return null;
    }
}

// [2027-01-02] MERA TARAMA MAKETİ: seçilen alanın kara yüksekliği ve deniz dibi.
// Yalnız çizim; puana ve taramaya girmez. Bkz. kabartma.js. Yüklenemezse uç 404 verir.
try {
    app.get('/api/scan-relief', rateLimit({ windowMs: 15 * 60 * 1000, max: 120 }),
        require('./kabartma').kabartmaUcu({ NodeCache, hazarDerinlik, emodnetMi: isEmodnetArea }));
} catch (e) {
    console.error('[KABARTMA] yüklenemedi, maket dipsiz çizilecek:', e.message);
}

app.get('/api/scan', async (req, res) => {
    if (!req.user) {
        return res.status(401).json({ error: 'auth_required' });
    }

    const lang = getLang(req);
    const { lat, lon, radius, fishKey } = req.query;
    if (!lat || !lon) return res.status(400).json({ error: 'lat ve lon gerekli' });

    const centerLat = parseFloat(lat);
    const centerLon = parseFloat(lon);
    // NaN + aralık kontrolü (lat ∈ [-90,90], lon ∈ [-180,180]) — geçersiz koordinat
    // 25 grid noktası için boşuna upstream isteği ve NaN skor üretmesin. Geçerli
    // koordinatlar (gerçek kullanım) etkilenmez.
    if (!isValidLatLon(centerLat, centerLon)) {
        return res.status(400).json({ error: 'lat ve lon geçersiz' });
    }
    const radiusKm = Math.min(20, Math.max(3, parseFloat(radius) || 5));
    req._story = { radiusKm }; // log hikâyesi (nokta req.query'den, yarıçap buradan)
    const uid = req.user.uid;
    const logUser = req.user.email || uid;
    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    const isPro = (req.isPremium || req.isGracePeriod);
    const scanCost = isPro ? (radiusKm <= 3 ? 3 : radiusKm <= 5 ? 4 : radiusKm <= 10 ? 6 : 10) : 1;
    let dailyLimit = FREE_DAILY_SCANS;
    if (req.isPremium) dailyLimit = 100;
    else if (req.isGracePeriod) dailyLimit = 30;

    try {
        // ── Günlük limit kontrolü (Anti-Sabotaj Kredi Sistemi) ──
        const usageRef = db ? db.collection('scanUsage').doc(`${uid}_${today}`) : null;
        let currentCount = 0;
        if (usageRef) {
            const usageDoc = await usageRef.get();
            currentCount = usageDoc.exists ? (usageDoc.data().count || 0) : 0;
            if (currentCount + scanCost > dailyLimit) {
                return res.status(429).json({
                    error: 'daily_limit',
                    message: "Sistem kaynaklarının kötüye kullanımını önlemek amacıyla günlük tarama limitinize ulaştınız.",
                    remainingScans: Math.max(0, dailyLimit - currentCount)
                });
            }
        }

        // ── 3 saatlik cache kontrolü ──
        const fishTag = fishKey || 'all';
        // v2: topFish/depth/zone/tempWater eklendi — eski cache otomatik bypass
        const cacheKey = `scan_v2_${centerLat.toFixed(2)}_${centerLon.toFixed(2)}_${radiusKm}_${fishTag}`;

        if (db) {
            const cacheRef = db.collection('scanCache').doc(cacheKey);
            const cached = await cacheRef.get();
            if (cached.exists) {
                const d = cached.data();
                const ageMs = Date.now() - d.createdAt;
                if (ageMs < 3 * 60 * 60 * 1000) { // 3 saat
                    // Cache hit → Herkes için sayacı artır
                    let newCount = currentCount;
                    if (usageRef) {
                        newCount = currentCount + scanCost;
                        await usageRef.set({ count: newCount, uid, date: today }, { merge: true });
                    }
                    return res.json({ ...d.result, fromCache: true, cacheAge: Math.round(ageMs / 60000), remainingScans: Math.max(0, dailyLimit - newCount) });
                }
            }
        }

        // [2026-12-29] Tarama veri gelmediği için boş kalırsa düşülen hak geri verilir.
        let hakDusuldu = false;
        const hakkiGeriVer = async (neden) => {
            if (!hakDusuldu) return;
            hakDusuldu = false;   // en çok bir kez
            try {
                await usageRef.set({ count: admin.firestore.FieldValue.increment(-scanCost) }, { merge: true });
                console.log(`[SCAN] [${logUser}] ${scanCost} tarama hakkı geri verildi — ${neden}`);
            } catch (e) {
                console.log(`[SCAN] [${logUser}] tarama hakkı geri verilemedi: ${e.message}`);
            }
        };

        // ── Kullanım sayacını artır (Herkes için) ──
        if (usageRef) {
            await usageRef.set({
                count: admin.firestore.FieldValue.increment(scanCost),
                uid,
                date: today
            }, { merge: true });
            hakDusuldu = true;
        }

        // ── SSE ile streaming yanıt ──
        console.log(`[SCAN] [${logUser}] 🔍 YENİ MERA TARAMASI BAŞLADI (lat:${centerLat}, lon:${centerLon}, R:${radiusKm}km)`);
        res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
            'X-Accel-Buffering': 'no'
        });

        const sendEvent = (data) => {
            res.write(`data: ${JSON.stringify(data)}\n\n`);
        };

        // ── İstemci bağlantıyı keserse döngüyü durdur (bellek sızıntısı önlemi) ──
        //
        // [DÜZELTME 2026-08-05] `close`, Node'da SADECE kopmada tetiklenmez — istek
        // NORMAL bittiğinde de tetiklenir (bkz. http.IncomingMessage 'close': "Emitted
        // when the request has been completed, or its underlying connection was
        // terminated prematurely"). Eskisi bu ayrımı yapmadığı için BAŞARIYLA biten her
        // taramanın ardından da "İstemci bağlantıyı kesti" basıyordu; log'a bakan kişi
        // taramaların yarıda kaldığını sanıyordu. Deneyle doğrulandı: başarılı akışta
        // res.end() sonrası close geliyor ve writableEnded=true oluyor, gerçek kopmada
        // ise writableEnded=false. Ayrımı yapan tek güvenilir alan bu.
        //
        // Not: bayrağın işlevsel etkisi yalnızca GERÇEK kopmada vardı; başarılı akışta
        // close zaten döngü bittikten sonra geliyordu. Yani bu düzeltme tarama davranışını
        // değiştirmez, sadece log'u dürüst yapar.
        let clientDisconnected = false;
        req.on('close', () => {
            if (res.writableEnded) return;   // normal bitiş — kopma değil
            clientDisconnected = true;
            console.log(`[SCAN] [${logUser}] İstemci bağlantıyı kesti, tarama durduruluyor.`);
        });

        // [KATMAN 1] İç bölge noktalarını API isteği ATMADAN ele. Bedava (bellek
        // içi poligon testi) ve o noktalar için hiç bathymetry/hava isteği gitmez.
        //
        // COASTAL_LAND bilinçli olarak ELENMEZ: poligon il sınırıdır, kabadır —
        // İzmir körfezindeki gerçek deniz noktaları da COASTAL_LAND dönüyor.
        // Kıyı çizgisi hassasiyetini Katman 2 (derinlik) halleder.
        //
        // DÜRÜSTLÜK NOTU: ölçümde bu katman kullanıcının bildirdiği taramada
        // SIFIR nokta eledi (Selçuk, İzmir ilinde → COASTAL_LAND). Asıl düzeltme
        // Katman 2'dir. Bu katman iç bölgede yapılan taramalarda kota kazandırır.
        const rawGrid = generateGridPoints(centerLat, centerLon, radiusKm);
        const gridPoints = rawGrid.filter(p => analyzeLocationOffline(p.lat, p.lon).status !== 'INLAND');
        const inlandDropped = rawGrid.length - gridPoints.length;
        if (inlandDropped > 0) {
            console.log(`[SCAN] [${logUser}] ızgara: ${rawGrid.length} noktanın ${inlandDropped} tanesi İÇ BÖLGE — istek atılmadan elendi`);
        }
        if (gridPoints.length === 0) {
            console.log(`[SCAN] [${logUser}] tüm ızgara iç bölge çıktı, tarama iptal`);
            sendEvent({ type: 'error', code: 'land', message: (i18n(lang).scan && i18n(lang).scan.landError) || 'Bu bölgede taranacak deniz alanı bulunamadı.' });
            res.end();
            return;
        }
        const total = gridPoints.length;
        const results = [];
        const derinliksiz = []; // ızgara sıraları: derinliği ilk turda gelmeyen noktalar

        let dropNoDepth = 0, dropShallow = 0;   // [KATMAN 2] eleme sayaçları
        const BATCH_SIZE = 8;
        const BATCH_DELAY_MS = 100;

        sendEvent({ type: 'start', total, radiusKm, fishKey: fishKey || null });
        if (res.flush) res.flush();

        // Merkez noktanın hava/deniz/klorofil verisini bir kere çek
        let centerWeather, centerMarine, centerChlorophyll = null;
        try {
            const i18nScan = i18n(lang).scan;
            sendEvent({ type: 'progress', pct: 0, done: 0, total, lastPoint: null, status: i18nScan.weather });
            if (res.flush) res.flush();
            const [wd, , centerChlData] = await Promise.all([
                fetchCenterWeather(centerLat, centerLon),
                fetchSubstrate(centerLat, centerLon).catch(() => null), // merkez nokta substratını cache'e yaz
                // [DÜZELTME] Merkez klorofilini bir kez çek → tüm pinlerin skoru forecast "şimdi"
                // ile aynı klorofil/plankton tabanını kullansın (scan eskiden null geçiyordu).
                fetchChlorophyll(centerLat, centerLon).catch(() => null)
            ]);
            centerWeather = wd.weather;
            centerMarine = wd.marine;
            centerChlorophyll = (centerChlData && typeof centerChlData.chlorophyll === 'number') ? centerChlData.chlorophyll : null;
        } catch (e) {
            await hakkiGeriVer('hava verisi alınamadı');
            sendEvent({ type: 'error', message: 'Hava verisi alınamadı: ' + e.message });
            res.end();
            return;
        }

        // [DÜZELTME] Her pin için KENDİ hava/deniz verisi. Eskiden tüm pinler merkezin
        // verisiyle skorlanıyordu; detaylı analiz noktanın kendi verisini çektiği için
        // merkezden uzak pinlerde skorlar örtüşmüyordu. Çoklu koordinat sayesinde bu
        // ~2·ceil(N/10) ek istek demek. Başarısız olursa merkez verisine düşülür
        // (tarama çalışmaya devam eder, uydurma veri üretilmez).
        let gridWx = new Array(gridPoints.length).fill(null);
        try {
            gridWx = await fetchGridWeather(gridPoints);
            const okCount = gridWx.filter(Boolean).length;
            console.log(`[SCAN] [${logUser}] pin-başına hava verisi: ${okCount}/${gridPoints.length} (eksikler merkez verisine düşecek)`);
        } catch (e) {
            console.log(`[SCAN] [${logUser}] pin-başına hava verisi alınamadı, tamamı merkez verisine düşüyor:`, e.message);
        }

        // Derinliği bilinen tek noktayı eler ya da puanlar. İlk tur ve tekrar turu ortak kullanır.
        const noktayiPuanla = async (idx, bathyRaw) => {
                const pt = gridPoints[idx];
                const wx = gridWx[idx];
                const ptWeather = wx ? wx.weather : centerWeather;
                const ptMarine = wx ? wx.marine : centerMarine;
                // bathyRaw negatif = su altı. >= -MIN_SCAN_DEPTH_M olan her şey
                // (pozitif = kara, 0 = kıyı çizgisi, -0.2 = sığlık) elenir.
                if (bathyRaw >= -MIN_SCAN_DEPTH_M) {
                    dropShallow++;
                    return { pt, result: null };
                }

                // [2026-10-05] Dip, uydu SST ve açık su yayı BEKLENEREK çekiliyor (eskiden
                // dip "gönder-unut" idi → ilk taramada hep null). Anahtarlar analizle aynı:
                // pinden "Detaylı Analiz" açılınca aynı değer önbellekten okunur.
                const [ekSub, ekSst, ekYay] = await Promise.all([
                    enFazlaBekle(fetchSubstrate(pt.lat, pt.lon, true), 4000),
                    enFazlaBekle(fetchSatelliteSST(pt.lat, pt.lon, null), 2500),
                    enFazlaBekle(acikSuYayiGetir(pt.lat, pt.lon), 3000)
                ]);
                let shoreBearing = null;
                try { shoreBearing = kiyiYonuBul(pt.lat, pt.lon, ekYay); } catch (_) { }
                const ek = { substrate: ekSub, sstSat: ekSst, shoreBearing };
                let result = null;
                try {
                    result = calcPointScoreFromWeather(pt.lat, pt.lon, ptWeather, taramaDalgaTavani(ptWeather, ptMarine, ekYay), bathyRaw, fishKey || null, lang, centerChlorophyll, ek);
                } catch (e) {
                    console.log('[SCAN] Point error:', pt.lat, pt.lon, e.message);
                }
                return { pt, result };
        };

        // Bir grubun sonuçlarını listeye ekler ve istemciye ilerleme olayı gönderir.
        const grubuIsle = (batchResults, done) => {
            let lastValid = null;
            for (const { pt, result } of batchResults) {
                const score = result ? result.score : null;
                if (score !== null && score > 5) {
                    results.push({
                        lat: pt.lat, lon: pt.lon,
                        score: (req.isPremium || req.isGracePeriod) ? parseFloat(score.toFixed(1)) : -1,
                        fishName: result.fishName,
                        topFish: result.topFish || [],
                        depth: (result.depth !== undefined && result.depth !== null) ? result.depth : null,
                        zone: result.zone || null,
                        tempWater: result.tempWater || null,
                        substrate: result.substrate || null,
                        // [2026-10-05] Pin penceresi bunlar yokken saatlik grafiği SİNÜSLE,
                        // radarı RASTGELE uyduruyordu. Gerçekleri gönder. scoreDetails ham
                        // dökümü (iç içe nesne) DEĞİL — istemci düz sayı bekliyor; ham hâli
                        // Gson'da tarama akışını bütün sürümlerde kırardı.
                        airTemp: result.airTemp ?? null,
                        windSpeed: result.windSpeed ?? null,
                        moonIllum: result.moonIllum ?? null,
                        hourlyScores: (req.isPremium || req.isGracePeriod) && Array.isArray(result.hourlyScores) && result.hourlyScores.length === 24
                            ? result.hourlyScores.map(v => (typeof v === 'number' && isFinite(v)) ? parseFloat(v.toFixed(1)) : 0) : null,
                        scoreDetails: (req.isPremium || req.isGracePeriod) ? taramaRadarEksenleri(result.scoreDetails, score) : null,
                        // [2026-10-05] 24 saat × 5 eksen; pin penceresinde radar saat çubuğuyla hareket eder.
                        hourlyRadar: (req.isPremium || req.isGracePeriod) && Array.isArray(result.hourlyRadar) && result.hourlyRadar.length === 24
                            ? result.hourlyRadar : null
                    });
                    lastValid = { lat: pt.lat, lon: pt.lon, score, fishName: result.fishName, depth: (result.depth !== undefined && result.depth !== null) ? result.depth : null };
                }
            }

            const pct = Math.round((done / total) * 100);
            const lastPt = batchResults[batchResults.length - 1];
            sendEvent({
                type: 'progress', pct, done, total,
                lastPoint: lastValid || {
                    lat: lastPt.pt.lat,
                    lon: lastPt.pt.lon,
                    score: (req.isPremium || req.isGracePeriod) ? (lastPt.result?.score ?? -1) : -1,
                    fishName: lastPt.result?.fishName ?? null,
                    depth: lastPt.result?.depth ?? null
                }
            });
            if (res.flush) res.flush();
        };

        for (let i = 0; i < gridPoints.length; i += BATCH_SIZE) {
            if (clientDisconnected) break;

            const batchResults = await Promise.all(gridPoints.slice(i, i + BATCH_SIZE).map(async (pt, bi) => {
                let bathyRaw = null;
                try {
                    bathyRaw = await fetchBathymetry(pt.lat, pt.lon, 3000);
                } catch (e) { }

                // [KATMAN 2] KARA/SIĞLIK KAPISI — bkz. MIN_SCAN_DEPTH_M açıklaması.
                // FAIL-CLOSED: derinliği doğrulanamayan nokta pin ÜRETMEZ; aşağıda bir kez
                // daha sorulur.
                if (bathyRaw === null) {
                    derinliksiz.push(i + bi);
                    return { pt, result: null };
                }
                return noktayiPuanla(i + bi, bathyRaw);
            }));
            grubuIsle(batchResults, Math.min(i + BATCH_SIZE, total));

            // Batches arası bekleme (son batch hariç)
            if (i + BATCH_SIZE < gridPoints.length) {
                await new Promise(r => setTimeout(r, BATCH_DELAY_MS));
            }
        }

        // ── TEKRAR TURU: derinliği gelmeyen noktalar bir kez daha ──
        // [2026-12-29] Bir PRO taramasında 29 noktanın 17'si böyle elenmiş, hiç pin çıkmamıştı.
        if (derinliksiz.length > 0 && !clientDisconnected) {
            const { derinlikler, nedenler } = await eksikDerinlikleriSor(derinliksiz.map(k => gridPoints[k]), () => clientDisconnected);
            const gelenler = derinliksiz.map((idx, k) => ({ idx, ham: derinlikler[k] })).filter(g => g.ham !== null);
            dropNoDepth = derinliksiz.length - gelenler.length;
            console.log(`[SCAN] [${logUser}] derinlik tekrarı: ${derinliksiz.length} noktanın ${gelenler.length} tanesi geldi`
                + (dropNoDepth ? ` · gelmeyenler: ${Object.entries(nedenler).map(([n, a]) => `${n} ×${a}`).join(', ')}` : ''));
            for (let i = 0; i < gelenler.length && !clientDisconnected; i += BATCH_SIZE) {
                grubuIsle(await Promise.all(gelenler.slice(i, i + BATCH_SIZE).map(g => noktayiPuanla(g.idx, g.ham))), total);
            }
        }

        // Kalan hak aşağıda sayaçtan okunuyor → iade ondan ÖNCE yapılmalı.
        if (results.length === 0 && dropNoDepth > 0 && !clientDisconnected) {
            await hakkiGeriVer(`${dropNoDepth} noktanın derinliği gelmedi, tarama boş`);
        }

        // En yüksek 5 nokta
        const top5 = results.sort((a, b) => b.score - a.score).slice(0, 5);

        // Kalan hak hesapla
        let remainingScans = Math.max(0, dailyLimit - scanCost);
        if (db && usageRef) {
            const finalDoc = await usageRef.get();
            remainingScans = Math.max(0, dailyLimit - (finalDoc.exists ? finalDoc.data().count : scanCost));
        }

        if (dropNoDepth || dropShallow) {
            console.log(`[SCAN] [${logUser}] eleme: ${dropShallow} kara/sığlık (<${MIN_SCAN_DEPTH_M}m) · ${dropNoDepth} derinlik verisi yok · ${results.length} geçerli pin`);
        }

        const scanResult = {
            top5,
            all: results,
            center: { lat: centerLat, lon: centerLon },
            radiusKm,
            fishKey: fishKey || null,
            scannedAt: Date.now(),
            remainingScans
        };

        sendEvent({ type: 'complete', ...scanResult });
        if (res.flush) res.flush();

        res.end();

    } catch (error) {
        console.error('[SCAN] Error:', error.message);
        try { res.write(`data: ${JSON.stringify({ type: 'error', message: error.message })}\n\n`); res.end(); } catch (e) { }
    }
});

// Kalan tarama hakkını sorgula
// ═══════════════════════════════════════════════════════════════════════════
// KLOROFİL-A ENDPOİNTİ — Firestore cache (6 saat) + NOAA fallback
// ═══════════════════════════════════════════════════════════════════════════
app.get('/api/plankton', async (req, res) => {
    const lat = parseFloat(req.query.lat);
    const lon = parseFloat(req.query.lon);
    if (isNaN(lat) || isNaN(lon)) return res.status(400).json({ error: 'lat/lon gerekli' });

    const cacheKey = `plankton_${lat.toFixed(1)}_${lon.toFixed(1)}`;

    try {
        // 0. RAM Önbelleği (En Hızlı ve Bedava)
        let memCached = planktonMemoryCache.get(cacheKey);
        if (memCached) return res.json({ ...memCached, fromCache: true, fromRAM: true });

        // 1. Firestore cache kontrolü (6 saat)
        if (db) {
            const cacheRef = db.collection('planktonCache').doc(cacheKey);
            const cached = await cacheRef.get();
            if (cached.exists) {
                const d = cached.data();
                const ageMs = Date.now() - d.savedAt;
                if (ageMs < 6 * 60 * 60 * 1000) {
                    planktonMemoryCache.set(cacheKey, d.result); // RAM'e al
                    return res.json({ ...d.result, fromCache: true });
                }
            }
        }

        // 2. NOAA'dan çek
        const result = await fetchChlorophyll(lat, lon);

        if (result) {
            planktonMemoryCache.set(cacheKey, result); // RAM'e al
            // Başarılı — Firestore'a kaydet
            if (db) {
                const cacheRef = db.collection('planktonCache').doc(cacheKey);
                await cacheRef.set({ result, savedAt: Date.now() }).catch(() => { });
            }
            return res.json(result);
        }

        // 3. NOAA başarısız — Firestore'dan en son kaydı dön (eski de olsa)
        if (db) {
            const cacheRef = db.collection('planktonCache').doc(cacheKey);
            const stale = await cacheRef.get();
            if (stale.exists) {
                return res.json({ ...stale.data().result, fromCache: true, stale: true });
            }
        }

        // 4. Hiç veri yok
        return res.json({ chlorophyll: null, date: null, noData: true });

    } catch (e) {
        console.error('[PLANKTON]', e.message);
        return res.json({ chlorophyll: null, date: null, noData: true });
    }
});

app.get('/api/scan-usage', async (req, res) => {
    if (!req.user) return res.json({ remainingScans: 0 });

    // PRO veya grace period = sınırsız
    if (req.isPremium || req.isGracePeriod) {
        return res.json({ remainingScans: 999, usedToday: 0, isPremium: req.isPremium, isGracePeriod: req.isGracePeriod });
    }

    const uid = req.user.uid;
    const today = new Date().toISOString().split('T')[0];
    const isPro = (req.isPremium || req.isGracePeriod);
    let dailyLimit = FREE_DAILY_SCANS;
    if (req.isPremium) dailyLimit = 100;
    else if (req.isGracePeriod) dailyLimit = 30;
    try {
        if (!db) return res.json({ remainingScans: dailyLimit });
        const usageDoc = await db.collection('scanUsage').doc(`${uid}_${today}`).get();
        const count = usageDoc.exists ? (usageDoc.data().count || 0) : 0;
        res.json({ remainingScans: Math.max(0, dailyLimit - count), usedToday: count, limit: dailyLimit });
    } catch (e) {
        res.json({ remainingScans: dailyLimit, usedToday: 0 });
    }
});


// ═══════════════════════════════════════════════════════════════════════════
// IZGARA SNAP — Cache key'leri için koordinat yuvarlama
// 0.1 derece ≈ 11 km — bu alanda hava/deniz verisi pratikte aynıdır.
// Kullanıcı 38.4187'ye tıklasa da 38.4952'ye tıklasa da aynı key → cache hit.
// API çağrısı için tam koordinat (latF/lonF) kullanılmaya devam eder.
// ═══════════════════════════════════════════════════════════════════════════
function snapToGrid(lat, lon, precision = 2) {
    const factor = Math.pow(10, precision);
    const gLat = (Math.round(parseFloat(lat) * factor) / factor).toFixed(precision);
    const gLon = (Math.round(parseFloat(lon) * factor) / factor).toFixed(precision);
    return { gLat, gLon };
}

/**
 * Open-Meteo saatlik dizisinde "şu an"ın indeksini bulur.
 *
 * Sunucunun kendi saat dilimine ASLA bakmaz. Render UTC koşar, geliştirme
 * makinesi UTC+3; yerel saatle indeks aramak bir kez daha ısırdı (bkz. commit
 * d33f79e). Open-Meteo `timezone=auto` ile hem yerel saat dizisini hem
 * utc_offset_seconds'u döndürüyor — doğru olan ikisini birleştirmek.
 *
 * Bulamazsa null döner; çağıran taraf buna göre davranmalı (uydurma indeks
 * kullanmaktansa veri yok demek yeğdir).
 */
function saatIndeksi(weather, simdiMs = Date.now()) {
    const zaman = weather && weather.hourly && weather.hourly.time;
    if (!Array.isArray(zaman) || zaman.length === 0) return null;
    const ofsMs = (weather.utc_offset_seconds || 0) * 1000;
    // "YYYY-MM-DDTHH" — Open-Meteo saatlik damgaları bu biçimde başlar.
    const anahtar = new Date(simdiMs + ofsMs).toISOString().slice(0, 13);
    const i = zaman.findIndex(t => typeof t === 'string' && t.slice(0, 13) === anahtar);
    return i >= 0 ? i : null;
}

/**
 * İç bölge (INLAND) yanıtı — deniz verisi yok, HAVA verisi var.
 *
 * [2026-08-16] Eskiden bu noktalara sıfır API ile boş bir `{error:'land'}`
 * dönüyordu: ne instant ne forecast. İstemcinin refreshScore() metodu ise
 * `instant`/`forecast` ikisi de yoksa `else return;` ile çıkıyor ve metrik
 * kutularına HİÇ dokunmuyor — yani BİR ÖNCEKİ analizin değerleri yeni
 * koordinatın altında kalıyordu. Sahada görüldü: Sarıkamış analiz edildi,
 * ekranda 24 dk önceki İzmir noktasının havası durdu (31°C, 18 km/h, 1002 hPa
 * — altı değerin altısı da İzmir'in).
 *
 * ⚠️ SAHADAKİ APK'LAR: İstemci şu alanları null denetimi OLMADAN ilkel tipe
 * kutudan çıkarıyor (MainActivity.refreshScore):
 *      score · temp · wind · clarity · pressure · current
 * Bunlardan biri eksik gelirse GÜNCELLEME YAPMAMIŞ kullanıcıda NPE → çökme.
 * Hepsi aşağıda dolduruluyor; denizle ilgili olanlara istemcinin zaten "—"
 * olarak gösterdiği nöbetçi değerler veriliyor (temp/clarity 0, current -1).
 * Bu satırlara dokunmadan önce o listeyi yeniden doğrula.
 */
/**
 * İstemcinin gönderdiği X-App-Version başlığından versionCode çıkarır.
 * Biçim: "44/4.2.0". Başlık yoksa/bozuksa null döner — çağıran taraf bunu
 * "eski istemci" saymalı. Bilinmeyeni yeni saymak, tam da çökmeye yol açan
 * varsayımdır.
 */
function istemciSurumKodu(req) {
    const h = req && req.headers && req.headers['x-app-version'];
    if (typeof h !== 'string') return null;
    const m = h.match(/^(\d{1,6})\b/);
    return m ? parseInt(m[1], 10) : null;
}

/** Sürüm bilinmiyorsa FALSE — güvenli varsayılan. */
function istemciYeter(surum, enAz) {
    return typeof surum === 'number' && Number.isFinite(surum) && surum >= enAz;
}

// İç bölge hava verisini güvenle işleyebilen İLK sürüm.
// 44 = çöken yayın sürümü. 45 = null-güvenliği eklenen ilk sürüm.
const INLAND_HAVA_MIN_SURUM = 45;

async function icBolgeYaniti(lat, lon, gLat, gLon, lang, city, logUser, istemciSurumu) {
    const bos = {
        error: 'land',
        message: `${i18n(lang).scan.landError} (${city}).`,
        isLand: true,
        landReason: 'INLAND',
        city
    };

    // ══════════════════════════════════════════════════════════════════════
    // SÜRÜM KAPISI — 2026-08-16
    //
    // İç bölge noktalarına hava verisi göndermek YENİ bir davranış. Yayındaki
    // APK (4.2.0 / kod 44) bu yanıtta `instant` görünce bugüne dek girmediği
    // dala giriyor ve çöküyor. Crashlytics kanıtı: MainActivity.refreshScore,
    // "Double.doubleValue() on a null object reference" — alanları null
    // denetimi olmadan ilkel tipe kutudan çıkarıyor.
    //
    // İKİ KOŞUL birden gerekli:
    //   1. INLAND_HAVA=true            → özellik açık mı (acil kapatma kolu)
    //   2. istemci sürümü >= MIN_SURUM → o istemci null-güvenli mi
    //
    // Sürüm başlığı yoksa istemci ESKİ sayılır. Güvenli varsayılan: bilmiyorsak
    // göndermeyiz. Böylece özellik açıldığında güncel kullanıcılar hava
    // durumunu görür, eski kullanıcılar eski (çalışan) yanıtı almaya devam eder
    // ve kimse çökmez.
    const INLAND_HAVA_ACIK = process.env.INLAND_HAVA === 'true';
    if (!INLAND_HAVA_ACIK || !istemciYeter(istemciSurumu, INLAND_HAVA_MIN_SURUM)) return bos;
    // ══════════════════════════════════════════════════════════════════════

    let weather = null;
    try {
        const url = omKey(`https://${OM_HOST}/v1/forecast?latitude=${lat}&longitude=${lon}`
            + `&hourly=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,`
            + `surface_pressure,cloud_cover,precipitation,precipitation_probability,weather_code,visibility`
            + `&past_days=1&timezone=auto`);
        weather = await deduplicatedFetch(`icw_${gLat}_${gLon}`, () => queuedFetch(url));
    } catch (e) {
        console.log(`[INLAND] [${logUser}] hava alınamadı: ${e.message}`);
    }

    const i = saatIndeksi(weather);
    if (i === null) {
        // Veri yok → eski davranış. İstemci artık kutuları temizliyor.
        console.log(`[INLAND] [${logUser}] hava verisi yok — boş yanıt (${city})`);
        return bos;
    }

    const h = weather.hourly;
    const say = (a) => (Array.isArray(a) && a[i] !== null && a[i] !== undefined) ? a[i] : null;

    return {
        ...bos,
        instant: {
            // ── İstemcinin korumasız kutudan çıkardığı ALTI alan ──────────
            // Denizle ilgili olanlar nöbetçi: istemci bunları "—" gösterir.
            score:    0,      // kara → balık skoru yok
            temp:     0,      // su sıcaklığı yok  (istemci: temp > 0 ? .. : "—")
            clarity:  0,      // berraklık yok
            current: -1,      // akıntı yok        (istemci: current >= 0 ? .. : "—")
            wind:     say(h.wind_speed_10m) !== null ? say(h.wind_speed_10m) : 0,
            pressure: say(h.surface_pressure) !== null ? say(h.surface_pressure) : 0,

            // ── Gerçek hava verisi ────────────────────────────────────────
            airTemp:       say(h.temperature_2m),
            rain:          say(h.precipitation),
            precipProb:    say(h.precipitation_probability),
            windDirection: say(h.wind_direction_10m) !== null ? Math.round(say(h.wind_direction_10m)) : null,
            windGust:      say(h.wind_gusts_10m) !== null ? Math.round(say(h.wind_gusts_10m)) : null,
            weatherCode:   say(h.weather_code),
            visibility:    say(h.visibility),
            cloud:         say(h.cloud_cover) !== null ? String(say(h.cloud_cover)) : null,

            // ── ZORUNLU (4): KUTULANMIŞ YEREL değişkende karşılaştırma ───
            // MainActivity:4714  if (oxygen == 0 && hm.oxygen != null) ...
            // `oxygen` YEREL bir Double; `oxygen == 0` onu kutudan çıkarır ve
            // null iken NPE olur. Aynı satırdaki `hm.oxygen != null` koruması
            // hm.oxygen İÇİNDİR — yerel değişkeni korumaz. Sahadaki DÖRDÜNCÜ
            // çökmenin sebebi buydu; ikinci bir kopyası da ~4647'de var.
            // 0 göndermek "bilinmiyor" anlamına gelir ve o kutular karada
            // zaten gizli (applyLandMode).
            oxygen: 0,
            upwelling: 0,

            // ── ZORUNLU (3): ZİNCİRLİ erişimle ilkel yerele atanıyor ─────
            // MainActivity:4949  conf = lastResponse.instant.confidence;
            // `conf` ilkel double. Bu satır ÜÇ PARÇALI zincir olduğu için
            // "nesne.alan" arayan denetimden kaçtı ve sahada ÜÇÜNCÜ çökmeye
            // yol açtı. Karada balık skoru yok, güven de yok — 0 dürüst değer
            // ve istemci zaten kara modunda güven göstergesini gizliyor.
            confidence: 0,

            // ── ZORUNLU (2): istemci bunu İLKEL PARAMETREYE geçiriyor ────
            // MainActivity: getMoonPhaseName(double moonPhase, String) — parametre
            // İLKEL. `d.moonPhase` null gelirse ÇAĞRI ANINDA kutudan çıkarma NPE'si
            // olur; atama değil, çağrı patlar. İlk denemede bu alan gönderilmedi ve
            // sahada çökme yaşandı (2026-08-16, ikinci vaka).
            //
            // Ay evresi konumdan bağımsızdır — karada da doğru ve anlamlı.
            moonPhase:     SunCalc.getMoonIllumination(new Date()).phase,
            moonPhaseName: getMoonPhaseName(SunCalc.getMoonIllumination(new Date()).phase, lang),

            // Deniz alanları — hepsi korumalı okunuyor, yine de açıkça sıfırla
            wave: 0, wavePeriod: 0, swellHeight: 0, swellPeriod: 0, salinity: 0,
            timeMode: 'inland',

            // ── SAATLİK DİZİ — zaman kaydırıcısı için ────────────────────
            // Kaydırıcı `hourlyTimeline` içinde hourOffset == kaydırıcı konumu
            // olan kaydı arıyor (MainActivity ~1775). Dizi yoksa kaydırıcı
            // hiçbir şey bulamıyor ve değerler sabit kalıyordu.
            //
            // GÜVENLİK: bu kod yolu SAHADAKİ APK için de yeni. Göndermeden önce
            // HourlyMetric alanlarından ilkel tipe giden TÜM yollar tarandı
            // (atama / ilkel parametre / aritmetik — üç biçim de): 236 erişimin
            // hepsi null korumalı, korumasız yol YOK. Bu yüzden deniz alanları
            // gönderilmiyor; okunmaya çalışılsa bile korumaya takılır.
            //
            // Deniz kutuları karada zaten gizleniyor (applyLandMode), o yüzden
            // null bırakmak "eski değer kalır" sorunu da yaratmaz.
            hourlyTimeline: h.time.slice(i, i + 24).map((zaman, k) => {
                const j = i + k;
                const al = (a) => (Array.isArray(a) && a[j] !== null && a[j] !== undefined) ? a[j] : null;
                const yon = al(h.wind_direction_10m);
                const ham = al(h.wind_gusts_10m);
                return {
                    hourOffset:    k,
                    time:          typeof zaman === 'string' ? zaman.slice(11, 16) : null,
                    score:         0,                      // karada balık skoru yok
                    airTemp:       al(h.temperature_2m),
                    wind:          al(h.wind_speed_10m),
                    windDirection: yon !== null ? Math.round(yon) : null,
                    windGust:      ham !== null ? Math.round(ham) : null,
                    pressure:      al(h.surface_pressure),
                    rain:          al(h.precipitation),
                    weatherCode:   al(h.weather_code),
                    visibility:    al(h.visibility),
                    cloud:         al(h.cloud_cover) !== null ? String(al(h.cloud_cover)) : null
                    // Deniz alanları BİLEREK yok — bkz. yukarıdaki not.
                };
            })
        }
    };
}

// ═══════════════════════════════════════════════════════════════════════════
// BACKGROUND CRON CACHE — Popüler noktaların verisini önceden çek
// Kullanıcı isteği geldiğinde API'ye değil, cache'e vurur → ~0ms yanıt.
// Mevcut NodeCache altyapısı kullanılıyor, yeni bağımlılık yok.
// ═══════════════════════════════════════════════════════════════════════════

// Türkiye'nin en yoğun balıkçılık noktaları (lat, lon)
const HOT_SPOTS = [
    { name: "Boğaz-İstanbul", lat: 41.0420, lon: 29.0050 },
    { name: "Marmara-Adalar", lat: 40.8800, lon: 29.1300 },
    { name: "Çanakkale Boğazı", lat: 40.1553, lon: 26.4142 },
    { name: "İzmir Körfezi", lat: 38.4192, lon: 26.9160 },
    { name: "Antalya", lat: 36.8969, lon: 30.7133 },
    { name: "Trabzon", lat: 41.0015, lon: 39.7178 },
    { name: "Samsun", lat: 41.2867, lon: 36.3300 },
    { name: "Bodrum", lat: 37.0344, lon: 27.4305 },
    { name: "Fethiye", lat: 36.6558, lon: 29.1165 },
    { name: "Sinop", lat: 42.0231, lon: 35.1553 },
];

// Tek bir nokta için hava + deniz verisini çekip cache'e yaz
async function warmCacheForSpot(lat, lon) {
    const latF = parseFloat(lat).toFixed(4);
    const lonF = parseFloat(lon).toFixed(4);
    const { gLat, gLon } = snapToGrid(lat, lon);
    const clickHour = new Date().getHours();
    // Zaten cache'de varsa tekrar çekme (dil fark etmez — ham veri ortak)
    if (analizHerhangiDilde(gLat, gLon, clickHour)) return;

    try {
        const weatherUrl = omKey(`https://${OM_HOST}/v1/forecast?latitude=${latF}&longitude=${lonF}&daily=temperature_2m_max,wind_speed_10m_max,wind_direction_10m_dominant&hourly=temperature_2m,wind_speed_10m,wind_direction_10m,surface_pressure,cloud_cover,precipitation,uv_index,cape,wind_gusts_10m,precipitation_probability,weather_code,visibility&past_days=1&timezone=auto`);
        const marineUrl = omKey(`https://${OM_MARINE_HOST}/v1/marine?latitude=${latF}&longitude=${lonF}&daily=wave_height_max&hourly=sea_level_height_msl,wave_height,wave_period,wave_direction,wind_wave_height,swell_wave_height,swell_wave_period,swell_wave_direction,sea_surface_temperature,ocean_current_velocity,ocean_current_direction&past_days=7&timezone=auto`);

        const [weather, marine] = await Promise.all([
            queuedFetch(weatherUrl, 12000),
            queuedFetch(marineUrl, 12000),
        ]);

        if (weather && marine) {
            // Ham API verisini snap key ile sakla — /api/forecast bunu okuyacak
            cache.set(`raw_weather_${gLat}_${gLon}`, weather, 3900);
            cache.set(`raw_marine_${gLat}_${gLon}`, marine, 3900);
            console.log(`[CRON] ✅ Cache ısındı: ${gLat},${gLon} (${lat},${lon})`);
        }
    } catch (e) {
        console.log(`[CRON] ⚠️ Spot ısıtma başarısız (${latF},${lonF}): ${e.message}`);
    }
}

// Tüm hot spot'ları sırayla ısıt (paralel yaparsak API rate limit riski var)
async function warmAllHotSpots() {
    console.log(`[CRON] 🌡️ Hot spot cache ısıtması başladı (${HOT_SPOTS.length} nokta)`);
    for (const spot of HOT_SPOTS) {
        await warmCacheForSpot(spot.lat, spot.lon);
        await new Promise(r => setTimeout(r, 3000)); // API'ye nezaket aralığı (429 önleme)
    }
    console.log(`[CRON] ✅ Hot spot cache ısıtması tamamlandı`);
}

// ── OTOMATİK TEMİZLEME CRON — Her gece 03:00'te çalışır ─────────────────
async function cleanOldUsageDocs() {
    if (!db) return;
    try {
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - 7); // 7 günden eski
        const cutoffStr = cutoff.toISOString().split('T')[0]; // '2026-03-04'

        for (const col of ['clickUsage', 'scanUsage']) {
            const snap = await db.collection(col).listDocuments();
            let deleted = 0;
            for (const doc of snap) {
                // ID formatı: uid_2026-03-04 — tarih kısmını al
                const parts = doc.id.split('_');
                const dateStr = parts[parts.length - 1];
                if (dateStr < cutoffStr) {
                    await doc.delete();
                    deleted++;
                }
            }
            if (deleted > 0) console.log('[CLEANUP] ' + col + ': ' + deleted + ' eski doküman silindi');
        }
    } catch (e) {
        console.log('[CLEANUP] Hata:', e.message);
    }
}

// Her gece 03:00'te temizlik (UTC 00:00 = Türkiye 03:00)
const now = new Date();
const nextCleanup = new Date();
nextCleanup.setUTCHours(0, 0, 0, 0);
if (nextCleanup <= now) nextCleanup.setDate(nextCleanup.getDate() + 1);
setTimeout(() => {
    cleanOldUsageDocs();
    setInterval(cleanOldUsageDocs, 24 * 60 * 60 * 1000);
}, nextCleanup - now);

// HOT SPOT CACHE ISITMA — Her 55 dakikada bir popüler noktaları önceden cache'le
// Backoff aktifse bitmesini bekler, sonra ısıtır — "cron boşa gitti" sorunu çözülür.
async function warmWhenReady() {
    const backoffTTL = cache.getTtl(_OM_BACKOFF_KEY);
    if (backoffTTL) {
        const waitMs = backoffTTL - Date.now() + 2000; // +2s buffer
        if (waitMs > 0) {
            console.log(`[CRON] OM backoff aktif — ${Math.ceil(waitMs / 1000)}s sonra ısıtma başlayacak`);
            await new Promise(r => setTimeout(r, waitMs));
        }
    }
    await warmAllHotSpots();
}

/*
setTimeout(() => {
    warmWhenReady();
    setInterval(warmWhenReady, 55 * 60 * 1000);
}, 60_000);
*/
// ═══════════════════════════════════════════════════════════════════════
// 🐟 BUGÜN EN İYİ MERAM BİLDİRİMİ (BLOK 6C)
// Günde 1 kez (Sabah 07:00'de) çalışır.
// ═══════════════════════════════════════════════════════════════════════
// [2.3] Eskiden '0 7 * * *' + { timezone: 'Europe/Istanbul' } idi: Endonezya'daki
// kullanıcı Türkiye'nin sabah 7'sinde (kendi saatiyle 11:00), İspanya'daki 05:00'te
// bildirim alıyordu. Artık cron SAATLİK koşuyor ve her kullanıcıya YALNIZCA kendi
// yerel saati 07:00 olduğunda gönderiyor. Pahalı iş (favori başına forecast çağrısı)
// bu kontrolden SONRA yapılıyor, yani saatlik koşmak maliyet getirmiyor.
const DAILY_BEST_YEREL_SAAT = 7;
cron.schedule('0 * * * *', async () => {
    if (!db || !admin) return;
    const _utcSaat = new Date().getUTCHours();

    try {
        const snapshot = await db.collectionGroup('favorites').where('notify', '==', true).get();
        if (snapshot.empty) return;

        // Kullanıcılara göre favorileri grupla
        const userFavs = {};
        snapshot.forEach(doc => {
            const uid = doc.ref.parent.parent.id;
            if (!userFavs[uid]) userFavs[uid] = [];
            userFavs[uid].push(doc.data());
        });

        for (const [uid, favs] of Object.entries(userFavs)) {
            try {
                const userDoc = await db.collection('users').doc(uid).get();
                const token = userDoc.data()?.fcmToken;
                const userLang = userDoc.data()?.lang || 'tr';
                const notifI18n = SERVER_i18n[userLang] || SERVER_i18n.tr;
                if (!token) continue; // Token yoksa geç

                // [2.3] Kullanıcının yerel saati 07:00 değilse bu turda atla.
                // Ofset kaynağı: kayıtlı gerçek ofset → yoksa favorinin boylamı.
                const _ofsSec = userDoc.data()?.utcOffsetSec;
                const _refFav = favs.find(f => isFinite(parseFloat(f.lon)));
                const _ofsSaat = (typeof _ofsSec === 'number' && isFinite(_ofsSec))
                    ? Math.round(_ofsSec / 3600)
                    : (_refFav ? ofsetSaatBoylamdan(_refFav.lon) : null);
                if (_ofsSaat === null) continue;   // saati bilinmiyorsa gönderme
                if (kullaniciYerelSaat(_utcSaat, _ofsSaat) !== DAILY_BEST_YEREL_SAAT) continue;

                let bestFav = null;
                let bestScore = 0;

                // Her favori için anlık 1 günlük forecast çek
                for (const f of favs) {
                    if (!f.lat || !f.lon) continue;
                    try {
                        const port = process.env.PORT || 3000; // server.js ile aynı port
                        // [D3] forecast_days/past_days parametreleri endpoint'te yok sayılıyordu — kaldırıldı
                        // _internal=1 → printRequestLog bunu 'anonim kullanıcı' bloğu olarak DEĞİL,
                        // tek satırlık iç çağrı olarak basar (bkz. printRequestLog notu).
                        const localUrl = `http://localhost:${port}/api/forecast?lat=${f.lat}&lon=${f.lon}&_internal=1`;
                        const res = await safeFetchJSON(localUrl, 15000);
                        if (res && res.forecast && res.forecast.length > 0) {
                            const todayScore = res.forecast[0].score || 0;
                            if (todayScore > bestScore) {
                                bestScore = todayScore;
                                bestFav = f;
                            }
                        }
                    } catch (e) {
                        console.error(`[DAILY BEST CRON] Favori puanı alınamadı ${f.name}:`, e.message);
                    }
                }

                // En az %80 skor varsa kullanıcıya bildir
                if (bestFav && bestScore >= 80) {
                    const message = {
                        token: token,
                        notification: {
                            title: notifI18n.notification.dailyBestTitle,
                            body: notifI18n.notification.dailyBestBody(bestFav.name, Math.round(bestScore))
                        },
                        data: {
                            type: 'daily_best',
                            spotName: bestFav.name,
                            score: String(bestScore),
                            lat: String(bestFav.lat),
                            lon: String(bestFav.lon)
                        },
                        android: {
                            priority: 'high',
                            notification: { sound: 'default', channelId: 'meraloji_notifications' }
                        },
                        // [YENİ] Ölçüm etiketi. Sunucudan gönderilen bildirimler Firebase
                        // Analytics'te notification_receive/open/dismiss olarak zaten
                        // görünüyor ama HEPSİ TEK TORBADA. Bu etiket türleri ayırır.
                        fcmOptions: { analyticsLabel: 'daily_best' }
                    };
                    await admin.messaging().send(message);
                    console.log(`[DAILY BEST CRON] ✅ Bildirim gönderildi -> uid:${uid}, mera:${bestFav.name}, skor:%${Math.round(bestScore)}`);
                    await new Promise(r => setTimeout(r, 200)); // Rate limit
                }
            } catch (e) {
                console.error(`[DAILY BEST CRON] Kullanıcı hatası uid:${uid}`, e.message);
            }
        }
    } catch (e) {
        console.error('[DAILY BEST CRON] Hata:', e.message);
    }
});   // [2.3] timezone YOK — cron UTC'de saatlik koşar, yerel saat kullanıcı başına hesaplanır

// ═══════════════════════════════════════════════════════════════════════
// BLOK 8: CACHE TEMİZLEME CRON (Performans Yönetimi)
// Her gece saat 03:00'te çalışır. 24 saatten eski scanCache ve planktonCache
// koleksiyonlarındaki belgeleri Firestore'dan silerek veritabanı şişkinliğini önler.
// ═══════════════════════════════════════════════════════════════════════
cron.schedule('0 3 * * *', async () => {
    console.log('[CACHE-CLEAN CRON] Başlıyor...');
    if (!db) return;

    try {
        const now = Date.now();
        const batch = db.batch();
        let deletedScans = 0;
        let deletedPlankton = 0;

        // scanCache temizliği (> 24 saat), limit 100 belge (Firestore batch safe limiti gözeterek)
        const staleScans = await db.collection('scanCache')
            .where('createdAt', '<', now - 24 * 60 * 60 * 1000)
            .limit(200).get();

        staleScans.forEach(doc => {
            batch.delete(doc.ref);
            deletedScans++;
        });

        // planktonCache temizliği (> 24 saat), limit 100 belge
        const stalePlankton = await db.collection('planktonCache')
            .where('savedAt', '<', now - 24 * 60 * 60 * 1000)
            .limit(200).get();

        stalePlankton.forEach(doc => {
            batch.delete(doc.ref);
            deletedPlankton++;
        });

        if (deletedScans > 0 || deletedPlankton > 0) {
            await batch.commit();
        }

        console.log(`[CACHE-CLEAN CRON] Sonuç: ${deletedScans} eski scan, ${deletedPlankton} eski plankton kaydı temizlendi.`);
    } catch (err) {
        console.error('[CACHE-CLEAN CRON] Hata:', err.message);
    }
}, { timezone: 'Europe/Istanbul' }); // O4: gece 03:00 TR saatiyle

// ═══════════════════════════════════════════════════════════════════════
// 🌪️ FIRTINA ÖNCESİ (FEEDING FRENZY) BİLDİRİM SİSTEMİ

cron.schedule('0 * * * *', async () => {

    // ── 1. UYKU MODU ────────────────────────────────────────────────────
    // [2.3] Eskiden TÜM cron Türkiye saatine göre susturuluyordu (TR 22:00-07:00),
    // yani Endonezya'daki kullanıcı kendi gecesinde bildirim alabiliyor, kendi
    // gündüzünde alamıyordu. Artık cron her saat çalışır; susturma her koordinat
    // grubu için AYRI AYRI, o grubun boylamından türetilen yerel saatle yapılır
    // (aşağıda). Burada yalnız UTC saati hazırlanıyor.
    const _utcSaat = new Date().getUTCHours();
    console.log(`[NOTIFY CRON] Başlıyor — UTC ${_utcSaat}:00`);

    if (!db || !admin) {
        console.log('[NOTIFY CRON] Firestore/Admin hazır değil, atlanıyor.');
        return;
    }

    // ── 2. Bildirim isteyen tüm favorileri çek ───────────────────────────
    let snapshot;
    try {
        snapshot = await db.collectionGroup('favorites')
            .where('notify', '==', true)
            .get();
    } catch (err) {
        if (err.code === 9 || (err.message && err.message.includes('FAILED_PRECONDITION'))) {
            console.error('[NOTIFY CRON] ❌ Firestore INDEX EKSİK!');
            console.error('[NOTIFY CRON] Firebase Console -> Firestore -> Indexes -> Composite Index oluştur:');
            console.error('[NOTIFY CRON]   Collection group: favorites  |  Field: notify (Ascending)  |  Query scope: Collection group');
            console.error('[NOTIFY CRON] Veya Render logundaki Firebase linkine tıkla (varsa).');
        } else {
            console.error('[NOTIFY CRON] Firestore sorgu hatası:', err.message);
        }
        return;
    }

    if (snapshot.empty) {
        console.log('[NOTIFY CRON] Bildirim isteyen favori yok.');
        return;
    }

    // ── 3. Koordinat deduplication — 10km grid-snap (~0.09°) ─────────────
    const NOTIFY_GRID = 0.09;
    function snapNotifyCoord(lat, lon) {
        return `${(Math.round(lat / NOTIFY_GRID) * NOTIFY_GRID).toFixed(2)}_${(Math.round(lon / NOTIFY_GRID) * NOTIFY_GRID).toFixed(2)}`;
    }

    // gridKey → { lat, lon, spots: [{ uid, favName }] }
    const gridMap = {};
    snapshot.forEach(doc => {
        const d = doc.data();
        const uid = doc.ref.parent.parent.id; // users/{uid}/favorites/{favId}
        if (d.lat == null || d.lon == null) return;

        const key = snapNotifyCoord(d.lat, d.lon);
        if (!gridMap[key]) {
            gridMap[key] = { lat: d.lat, lon: d.lon, spots: [] };
        }
        gridMap[key].spots.push({ uid, favName: d.name || 'Mera' });
    });

    const groups = Object.values(gridMap);
    console.log(`[NOTIFY CRON] ${snapshot.size} favori → ${groups.length} benzersiz koordinat grubu`);

    // ── 4. Her benzersiz koordinat için basınç trendi kontrolü ────────────
    let _uykuAtlanan = 0;
    for (const group of groups) {
        const { lat, lon, spots } = group;

        // [2.3] Bu koordinatın yerel saati uyku penceresindeyse atla. Boylamdan
        // türetilen ofset ±1 saat sapabilir; uyku PENCERESİ için bu kabul edilebilir
        // (9 saatlik bant), sabit saatli bildirimde ise kayıtlı gerçek ofset kullanılır.
        const _yerel = kullaniciYerelSaat(_utcSaat, ofsetSaatBoylamdan(lon));
        if (_yerel >= 22 || _yerel < 7) { _uykuAtlanan++; continue; }

        // Open-Meteo: son 24 saatlik yüzey basıncı — safeFetchJSON kullan (backoff dahil)
        const omUrl = `https://${OM_HOST}/v1/forecast` +
            `?latitude=${lat}&longitude=${lon}` +
            `&hourly=surface_pressure&past_days=1&forecast_days=1&timezone=auto`;

        const omData = await safeFetchJSON(omKey(omUrl), 12000);
        // [2026-10-06] HATA: dizi past_days=1&forecast_days=1 ile DÜN 00:00 → BUGÜN 23:00
        // (48 saat, son kısmı TAHMİN). calculatePressureTrend ilk-son farkına baktığı için
        // trend "dün gece yarısı → bu gece yarısı tahmini" oluyordu: sabah eşik aşılınca
        // gün boyu FALLING_FAST kalıyordu, o an basınç sabitken bile (sahip bildirdi).
        // Artık pencere: şu andan geriye 24 saat (analizdeki pressureTrend ile aynı).
        const _ph = omData?.hourly?.surface_pressure;
        let pressureHistory = null;
        if (Array.isArray(_ph)) {
            const _ofs = omData.utc_offset_seconds || 0;
            const _bugun = findTodayIndex(omData.hourly.time, _ofs);
            const _saat = Math.floor((Date.now() / 1000 + _ofs) % 86400 / 3600);
            const _simdi = (_bugun > 0 ? _bugun : 24) + _saat;
            pressureHistory = _ph.slice(Math.max(0, _simdi - 24), _simdi + 1);
        }

        if (!pressureHistory || pressureHistory.length < 6) {
            console.warn(`[NOTIFY CRON] Yetersiz basınç verisi: ${lat},${lon}`);
            continue;
        }

        // calculatePressureTrend — server.js içindeki mevcut fonksiyon
        const trendResult = calculatePressureTrend(pressureHistory);
        console.log(`[NOTIFY CRON] (${lat},${lon}) trend: ${trendResult.trend} / ${trendResult.change} hPa`);

        if (trendResult.trend !== 'FALLING_FAST') continue;

        // ── 4.5. Cooldown Kontrolü (Aynı bölgeye 12 saatte bir bildirim) ─
        const gridKey = snapNotifyCoord(lat, lon);
        const cooldownKey = `notify_cooldown_${gridKey}`;
        
        // Önce RAM (Hızlı geçiş)
        if (cache.get(cooldownKey)) {
            console.log(`[NOTIFY CRON] (${lat},${lon}) için RAM cooldown aktif. Atlanıyor.`);
            continue;
        }

        // Sonra DB (Kalıcı hafıza - Render/Heroku restart koruması)
        const cooldownDocRef = db.collection('systemCache').doc(cooldownKey);
        try {
            const cooldownDoc = await cooldownDocRef.get();
            if (cooldownDoc.exists && cooldownDoc.data().expiresAt > Date.now()) {
                console.log(`[NOTIFY CRON] (${lat},${lon}) için DB cooldown aktif. Atlanıyor.`);
                cache.set(cooldownKey, true, Math.floor((cooldownDoc.data().expiresAt - Date.now()) / 1000));
                continue;
            }
        } catch(e) {
            console.warn('[NOTIFY CRON] DB Cooldown okuma hatası:', e.message);
        }

        // ── 5. Etkilenen kullanıcıların FCM tokenlarını + KENDİ favori adlarını topla ──
        const uniqueUids = [...new Set(spots.map(s => s.uid))];

        // uid -> bu gruptaki KENDİ favori adları (başkasının favori adı asla karışmasın)
        const uidFavNames = {};
        spots.forEach(s => {
            if (!uidFavNames[s.uid]) uidFavNames[s.uid] = new Set();
            uidFavNames[s.uid].add(s.favName);
        });

        const tokens = [];
        await Promise.all(uniqueUids.map(async (uid) => {
            try {
                const userDoc = await db.collection('users').doc(uid).get();
                const data = userDoc.data();
                const token = data?.fcmToken;
                if (token) {
                    const lang = (data?.lang && SERVER_i18n[data.lang]) ? data.lang : 'tr';
                    tokens.push({ uid, token, lang, sonGorulme: (data?.lastSeen && data.lastSeen.at) || 0 });
                }
            } catch (e) {
                console.warn(`[NOTIFY CRON] Token alınamadı uid=${uid}:`, e.message);
            }
        }));

        // [2026-10-06] AYNI TELEFON, BİRDEN ÇOK HESAP. İstemci token'ı giriş yapan hesaba
        // yazıyor, eski hesaptan silmiyordu (4.5.2'de düzeltildi). Bu yüzden bir telefon
        // başka hesabın favori adıyla bildirim alabiliyordu (sahip bildirdi). Aynı
        // token'dan yalnız EN SON görülen hesap kalır.
        const tokenBasi = new Map();
        for (const t of tokens) {
            const v = tokenBasi.get(t.token);
            if (!v || t.sonGorulme > v.sonGorulme) tokenBasi.set(t.token, t);
        }
        // [2026-10-06] TELEFON BAŞINA 12 SAATTE BİR. Kilit eskiden yalnız 10 km hücreye
        // bağlıydı: favorileri farklı hücrelerde olan kullanıcı, hücreler farklı saatlerde
        // eşiği geçince saat başı bildirim alıyordu (sahip: "07'den öğlene her saat").
        const kilitliDegil = [];
        for (const t of tokenBasi.values()) {
            const tk = 'notify_tok_' + require('crypto').createHash('sha1').update(t.token).digest('hex').slice(0, 20);
            if (cache.get(tk)) continue;
            try {
                const kd = await db.collection('systemCache').doc(tk).get();
                if (kd.exists && kd.data().expiresAt > Date.now()) {
                    cache.set(tk, true, Math.floor((kd.data().expiresAt - Date.now()) / 1000));
                    continue;
                }
            } catch (e) { console.warn('[NOTIFY CRON] Telefon kilidi okunamadı:', e.message); }
            kilitliDegil.push({ ...t, tk });
        }
        tokens.length = 0;
        tokens.push(...kilitliDegil);

        if (tokens.length === 0) {
            console.log(`[NOTIFY CRON] Bu grup için geçerli (ve kilitli olmayan) FCM token yok.`);
            continue;
        }

        // ── 6. Her kullanıcıya KENDİ merasının adıyla + KENDİ diliyle kişiselleştirilmiş bildirim ──
        const messages = tokens.map(t => {
            const ownNames = [...(uidFavNames[t.uid] || [])];
            const personalSpotName = ownNames.slice(0, 2).join(' & ') || 'Meran';
            const i18n = SERVER_i18n[t.lang] || SERVER_i18n.tr;
            return {
                token: t.token,
                notification: {
                    title: i18n.notification.title,
                    body: i18n.notification.body(personalSpotName)
                },
                data: {
                    type: 'pressure_alert',
                    spotName: personalSpotName,
                    trend: trendResult.trend,
                    change: String(trendResult.change),
                    lat: String(lat),
                    lon: String(lon)
                },
                android: {
                    priority: 'high',
                    notification: { sound: 'default', channelId: 'pressure_alerts' }
                },
                apns: {
                    payload: { aps: { sound: 'default', badge: 1 } }
                },
                fcmOptions: { analyticsLabel: 'pressure_alert' }
            };
        });

        try {
            const fcmResponse = await admin.messaging().sendEach(messages);
            console.log(`[NOTIFY CRON] ✅ ${fcmResponse.successCount}/${tokens.length} kişiselleştirilmiş bildirim gönderildi (${lat},${lon})`);

            // Ulaşan her telefona 12 saat kilit (RAM + DB)
            fcmResponse.responses.forEach((resp, idx) => {
                if (!resp.success) return;
                const tk = tokens[idx].tk;
                cache.set(tk, true, 12 * 3600);
                db.collection('systemCache').doc(tk).set({ expiresAt: Date.now() + 12 * 3600 * 1000 })
                    .catch(e => console.warn('[NOTIFY CRON] Telefon kilidi yazılamadı:', e.message));
            });

            // Başarılı gönderim varsa bu bölge için 12 saat cooldown başlat
            if (fcmResponse.successCount > 0) {
                cache.set(cooldownKey, true, 12 * 3600); // 12 saat RAM
                // Veritabanına da yaz (sunucu restart atarsa unutmasın)
                try {
                    await cooldownDocRef.set({ expiresAt: Date.now() + 12 * 3600 * 1000 });
                } catch(e) {
                    console.warn('[NOTIFY CRON] DB Cooldown yazılamadı:', e.message);
                }
            }

            // Geçersiz tokenları Firestore'dan temizle
            fcmResponse.responses.forEach((resp, idx) => {
                if (!resp.success) {
                    const errCode = resp.error?.code;
                    if (
                        errCode === 'messaging/invalid-registration-token' ||
                        errCode === 'messaging/registration-token-not-registered'
                    ) {
                        const { uid } = tokens[idx];
                        if (uid) {
                            db.collection('users').doc(uid)
                                .update({ fcmToken: admin.firestore.FieldValue.delete() })
                                .catch(() => { });
                            console.log(`[NOTIFY CRON] Geçersiz token temizlendi — uid:${uid}`);
                        }
                    }
                }
            });
        } catch (err) {
            console.error(`[NOTIFY CRON] FCM gönderim hatası:`, err.message);
        }

        // API limitine saygı: gruplar arası kısa bekleme
        await new Promise(r => setTimeout(r, 200)); // Ücretli API
    }

    console.log('[NOTIFY CRON] Tamamlandı.');
});
// ═══════════════════════════════════════════════════════════════
// 🎯 SICAK BAŞLANGIÇ HOT SPOT
// İlk açılış için mevsimsel en iyi başlangıç noktasını döner.
// Auth gerektirmez. Client hardcode yerine burada tutulur →
// deploy gerektirmeden güncellenebilir.
// ═══════════════════════════════════════════════════════════════

const HOT_SPOT_SEASONAL = {
    winter: { name: 'Marmara Adaları', lat: 40.8800, lon: 29.1300 },
    spring: { name: 'İzmir Körfezi', lat: 38.4192, lon: 26.9160 },
    summer: { name: 'Bodrum Açıkları', lat: 37.0344, lon: 27.4305 },
    autumn: { name: 'İstanbul Boğazı', lat: 41.0420, lon: 29.0050 },
};

app.get('/api/hotspot', (req, res) => {
    // [2026-09-01] getSeason (~4305) ile EŞİTLENDİ — eylül artık sonbahar.
    // Burası mevsim sınırlarını İKİNCİ kez, elle yazıyor; §4.22 düzeltilirken
    // yalnız getSeason değiştirilseydi açılış noktası eylülde hâlâ "Bodrum
    // Açıkları" (yaz noktası) döndürecekti ve iki yer birbirini yalanlardı.
    //
    // Kopya kaldırılıp doğrudan getSeason çağrılabilirdi; çağrılmadı çünkü
    // getSeason güney yarıküre için ters çeviriyor ve bu uç Türkiye'ye sabit
    // dört nokta döndürüyor — lat'siz çağrı varsayılan 40'a düşerdi, yani
    // sessiz bir varsayım eklenirdi. İki satırın eşit tutulması daha dürüst.
    const month = new Date().getMonth(); // 0=Ocak
    let season;
    if (month >= 2 && month <= 4) season = 'spring';
    else if (month >= 5 && month <= 7) season = 'summer';
    else if (month >= 8 && month <= 10) season = 'autumn';
    else season = 'winter';

    const spot = HOT_SPOT_SEASONAL[season];
    console.log(`[HOTSPOT] Mevsim:${season} → ${spot.name} (${spot.lat},${spot.lon})`);
    res.json({ ...spot, season, month, source: 'autoload' });
});

// ═══════════════════════════════════════════════════════════════════════════
// 🎣 SPOT HATIRLATMA — dönmeyen kullanıcıya son analiz ettiği noktayı hatırlat
// ═══════════════════════════════════════════════════════════════════════════
//
// [2026-08-23 · YENİDEN YAZILDI] Bu cron eskiden "kıyı skoru bildirimi"ydi:
// HER kullanıcıya, her gün, yerel 17:00'de, son baktığı noktanın BUGÜNKÜ skoru
// eşiği geçiyorsa bildirim gönderirdi. İki kusuru vardı:
//
//   1) "Kullanıcı geri geldi mi" diye HİÇ sormuyordu. Uygulamayı 10 dakika önce
//      kapatmış birine de aynısı gidiyordu. Amaç kullanıcıyı geri getirmekti;
//      aktif kullanıcıya günlük hava raporu atmak değil.
//   2) Eşik 80'di ve pratikte HİÇ ateşlemiyordu. 2026-08-23 ölçümü: 16 gerçek
//      kullanıcı noktası × 7 gün = 112 skorun en yükseği 73.8. Ağustos kuru
//      çalışması da aynı sonucu vermişti (64 gözlem, 0 tetikleme). Hiç
//      gönderilmeyen bir bildirim hiçbir kullanıcıyı geri getirmez.
//
// ── YENİ KURGU ──────────────────────────────────────────────────────────────
//   • Yalnız DÖNMEYEN kullanıcı: lastSeen.at 3-10 gün arası.
//     3 günden yeni → balıkçı hafta içi iki gün girmez, bu normal, dokunma.
//     10 günden eski → konum bayat (tatile gelip dönmüş olabilir), bırak.
//   • BUGÜNE değil, 7 GÜNÜN EN İYİSİNE bakılır. Aynı çağrı zaten 7 günü
//     getiriyordu, yalnız forecast[0] okunuyordu. 17:00'de "bugün 74" demek
//     geç kalmış bir bilgidir; "Cumartesi 74" plan yapılabilir bir şeydir.
//   • Taban 65 (GERI_DONUS_TABAN). Altındaysa hiç gönderilmez — Mersin'de
//     yaşayan kullanıcıya "skor %35 oldu, gel" demek yalan olurdu. Coğrafi
//     olarak talihsiz kullanıcıyı geri getirmenin yolu sahte iyi haber değil.
//   • Yokluk dönemi başına EN FAZLA 1 bildirim. Yedi gün üst üste tabanı geçen
//     bir Çeşme kullanıcısına 7 bildirim atmak kanalı yakmanın en hızlı yolu.
//   • Kullanıcı geri gelince sayaç KENDİLİĞİNDEN sıfırlanır: analiz yapınca
//     lastSeen.at yenilenir ve `lastComebackAlert.at > lastSeen.at` koşulu
//     bozulur. Temizlenecek ayrı bir alan yok.
//   • Saat: users/{uid}.utcOffsetSec (Open-Meteo'dan gelen, yaz saati dahil
//     GERÇEK ofset). Boylam tahmini yalnız kaydı olmayana yedek. Eski kod
//     sadece boylama bakıyordu ve Türkiye'nin batısı bildirimi 1 saat GEÇ
//     alıyordu: lon 28.21 → round(28.21/15) = 2, oysa gerçek ofset 3.
//
// ── MALİYET ─────────────────────────────────────────────────────────────────
// Firestore sorgusu doğrudan yokluk penceresini çekiyor (lastSeen.at üzerinde
// çift eşitsizlik — tek alan, ek indeks gerekmiyor), yani tüm kullanıcılar
// okunmuyor. Analiz KULLANICI değil HÜCRE başına: Open-Meteo çözünürlüğü ~5 km,
// 2 km arayla duran iki kullanıcı aynı model hücresinden veri alır.
//
// ── APK GEREKMİYOR ──────────────────────────────────────────────────────────
// Mevcut kanal ('meraloji_notifications') ve mevcut data.type ('daily_best')
// kullanılıyor — 4.0.5 dahil tüm sürümler tanıyor, tıklayınca doğru noktaya
// gider. BİLİNEN KISIT: uygulama o noktayı BUGÜN için açar, "Cumartesi"ye
// kullanıcı kendisi geçer. data.targetDate gönderiliyor; ileride istemci onu
// okuyup doğrudan o güne atlayabilir (eski sürümler bilinmeyen alanı yok sayar).
const SHORE_ALERT_ENABLED = process.env.SHORE_ALERT_ENABLED === 'true';

// GEÇERSİZ DEĞER KORUMASI. Render'a "%65" gibi bir şey yazılırsa parseFloat NaN
// döner ve `skor >= NaN` HER ZAMAN false olur: özellik hata vermeden sessizce
// ölür, logda "taban %NaN" yazar. Varsayılana düşüp açılışta bağırıyoruz.
function spotEnvSayi(ad, varsayilan) {
    const ham = process.env[ad];
    if (ham === undefined || ham === '') return varsayilan;
    const s = parseFloat(ham);
    if (!Number.isFinite(s)) {
        console.error(`[SPOT-HATIRLATMA] ⚠ ${ad}="${ham}" sayıya çevrilemedi — ` +
            `${varsayilan} kullanılıyor. Render'a yalnız sayı yaz, "%" koyma.`);
        return varsayilan;
    }
    return s;
}
const GERI_DONUS_TABAN      = spotEnvSayi('GERI_DONUS_TABAN', 65);
const GERI_DONUS_BASLA_GUN  = spotEnvSayi('GERI_DONUS_BASLA_GUN', 3);
const GERI_DONUS_BITIS_GUN  = spotEnvSayi('GERI_DONUS_BITIS_GUN', 10);
const SHORE_ALERT_YEREL_SAAT = Math.round(spotEnvSayi('SHORE_ALERT_SAAT', 17));
// Eski değişken artık OKUNMUYOR. Render'da duruyorsa kullanıcı "ben 78 yaptım"
// sanıp yanılmasın diye açılışta bir kez söylüyoruz.
if (process.env.SHORE_ALERT_ESIK !== undefined) {
    console.warn(`[SPOT-HATIRLATMA] ⚠ SHORE_ALERT_ESIK="${process.env.SHORE_ALERT_ESIK}" ` +
        `ARTIK KULLANILMIYOR. Taban artık GERI_DONUS_TABAN (şu an %${GERI_DONUS_TABAN}). ` +
        `Eski değişken Render'dan silinebilir.`);
}

const SHORE_HUCRE_LAT = 0.045;         // ~5 km — Open-Meteo çözünürlüğüyle uyumlu
const SHORE_HUCRE_LON = 0.055;

const _snap = (v, s) => Math.round(v / s) * s;
const shoreHucreAnahtari = (lat, lon) =>
    `${_snap(lat, SHORE_HUCRE_LAT).toFixed(3)},${_snap(lon, SHORE_HUCRE_LON).toFixed(3)}`;

// forecast[idx] = bugün + idx. Gün adı kullanıcının KENDİ yerel gününden
// türetiliyor; tarih dizgisi ayrıştırılmıyor (saat dilimi tuzağı yok).
function spotGunAdi(gunler, idx, ofsetSaat) {
    if (idx === 0) return gunler.bugun;
    if (idx === 1) return gunler.yarin;
    const bugunIdx = new Date(Date.now() + ofsetSaat * 3600000).getUTCDay();  // 0 = Pazar
    return gunler.adlar[(bugunIdx + idx) % 7];
}

// ══ SAATLİK SÜRÜM DAĞILIMI ─ [2026-08-25] ═════════════════════════
//
// Tek tek istek satırları "bu çökme hangi sürümde" sorusunu cevaplıyor; bu özet
// "filoda kaç kişi hâlâ eski APK'da" sorusunu cevaplıyor. İkincisi olmadan
// yayın kararı veremiyoruz: eski sürümde kimse kalmadıysa sürüm kapıları
// (INLAND_HAVA_MIN_SURUM, UZUN_LISTE_MIN_SURUM) kaldırılabilir.
//
// "kişi" = o saatteki AYRI uid sayısı. Anonim istek kişi olarak sayılmaz
// (uid yok), yalnız istek olarak sayılır — iki sütun bu yüzden farklı.
// Sayaç bellekte; Render yeniden başlatırsa o saatin verisi kaybolur. Kabul
// edilebilir: bu bir metrik değil, bir gözlem aracı.
cron.schedule('10 * * * *', () => {
    if (_surumSayac.size === 0) return;
    const satirlar = [..._surumSayac.entries()]
        .sort((a, b) => b[1].istek - a[1].istek)
        .map(([v, r]) => `${v}: ${r.istek} istek/${r.kisi.size} kişi`);
    console.log(`[SÜRÜM] son saat — ${satirlar.join('  ·  ')}`);
    _surumSayac.clear();
});

// ═════════════════════════════════════════════════════════════════════════════
// KULLANIM RAPORU
//
// NEDEN VAR: Firebase Auth dışa aktarımındaki "Signed In" alanı son KİMLİK
// DOĞRULAMA tarihidir, son kullanım değil. Uygulama oturumu açık tutup token'ı
// sessizce yenilediği için, her gün analiz yapan kullanıcının bile o tarihi
// değişmez. 26 Ağustos'taki kohort analizinde 453 kullanıcının %92,9'u "bir
// daha girmemiş" göründü; bu sayı gerçeği değil ölçüm aracının sınırını
// anlatıyordu.
//
// users.lastSeen ise GERÇEK kullanımda yazılıyor (bkz. kaydetSonKonum), yani
// aradığımız veri zaten elimizde — Render loglarını ayrıştırmaya gerek yok.
//
// GÜVENLİK: endpoint FAIL-CLOSED. ADMIN_RAPOR_ANAHTARI tanımlı değilse hiç
// açılmaz. Anahtar karşılaştırması sabit zamanlı; uzunluk sızdırmamak için
// önce hash alınıyor. Yanıt YALNIZCA toplu sayı içerir — e-posta, uid ve
// koordinat hiçbir koşulda dönmez.
// ═════════════════════════════════════════════════════════════════════════════
const ADMIN_RAPOR_ANAHTARI = process.env.ADMIN_RAPOR_ANAHTARI || null;

// ═════════════════════════════════════════════════════════════════════════════
// İSTATİSTİK DIŞI HESAPLAR
//
// Geliştirici gün içinde onlarca test analizi yapıyor. 146 kullanıcılı bir
// tabanda bu, "günlük aktif 11" gibi sayıları tek başına oynatıyor ve
// rakamlar gerçeği değil test trafiğini anlatmaya başlıyor.
//
// Bu hesaplar YALNIZ SAYAÇLARDAN çıkarılıyor. Loglarda görünmeye devam
// ediyorlar — testin ne yaptığını izlemek gerekiyor, sadece istatistiğe
// karışması istenmiyor.
//
// E-posta ile tanımlanıyor çünkü users koleksiyonunda e-posta alanı yok
// (146 dokümandan yalnız 2'sinde var); UID'ye Firebase Auth üzerinden
// çevriliyor.
// ═════════════════════════════════════════════════════════════════════════════
// Liste hem UID hem e-posta kabul ediyor. UID DOĞRUDAN kullanılıyor; e-posta
// Firebase Auth üzerinden çevriliyor ve o çağrı başarısız olabilir (ağ, izin,
// hesap silinmiş). UID vermek bu yüzden daha sağlam — çevrilecek bir şey yok,
// sunucu açılır açılmaz geçerli.
const ISTATISTIK_HARIC = String(
    process.env.ISTATISTIK_HARIC
    || 'zhCzPS20wneS2njZKVGFAwOvc5m2,ugurkogus@gmail.com,meralojifishsystem@gmail.com'
).split(',').map(x => x.trim()).filter(Boolean);

const _haricUid = new Set(
    ISTATISTIK_HARIC.filter(x => !x.includes('@'))          // UID'ler hemen geçerli
);
const _haricMail = ISTATISTIK_HARIC.filter(x => x.includes('@')).map(x => x.toLowerCase());

async function haricUidleriYukle() {
    for (const mail of _haricMail) {
        try {
            const u = await admin.auth().getUserByEmail(mail);
            if (u && u.uid) _haricUid.add(u.uid);
        } catch (e) {
            // Hesap yoksa sessiz geç: liste sabit, kurulum ortamına göre
            // hepsi bulunmayabilir. UID ile verilenler zaten etkilenmiyor.
        }
    }
    acilisLog('ok', 'İstatistik', `${_haricUid.size} hesap sayaç dışı (test/geliştirici)`);
}
// Auth hazır olduktan sonra, isteklerden bağımsız. UID ile verilenler bu
// çağrıyı BEKLEMİYOR — sunucu açılır açılmaz sayaç dışındalar.
setTimeout(() => { haricUidleriYukle().catch(() => {}); }, 4000);

/** Bu uid istatistiklere sayılmalı mı? */
function sayilirMi(uid) {
    return !!uid && !_haricUid.has(uid);
}

function adminAnahtariGecerli(sunulan) {
    if (!ADMIN_RAPOR_ANAHTARI || typeof sunulan !== 'string' || !sunulan) return false;
    const h = (x) => crypto.createHash('sha256').update(String(x)).digest();
    // Hash'ler her zaman 32 bayt — timingSafeEqual uzunluk farkında atmaz ve
    // karşılaştırma anahtarın uzunluğunu sızdırmaz.
    return crypto.timingSafeEqual(h(sunulan), h(ADMIN_RAPOR_ANAHTARI));
}

const GUN_MS = 86400000;
const gunAnahtari = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * users koleksiyonunu tarayıp toplu sayı üretir.
 *
 * Tam tarama bilinçli: 453 kullanıcıda maliyeti önemsiz ve doğru sonucu
 * garanti ediyor. Koleksiyon büyürse burası gecelik özete (stats/gunluk_*)
 * devredilmeli — endpoint o zaman taramak yerine birikmiş satırları okur.
 */
async function kullaniciOzetiTara() {
    const simdi = Date.now();
    const ozet = {
        toplam: 0,
        lastSeenVar: 0,
        pro: 0,
        bildirimAcik: 0,
        tokenVar: 0,
        aktif: { g1: 0, g7: 0, g14: 0, g30: 0, g60: 0, g90: 0 },
        // Şema sağlığı: hangi alan kaç dokümanda var. Ölü ve tutarsız alanları
        // ancak canlı veriye bakarak görebiliyoruz; kod bunu söylemiyor.
        alanlar: {},
        gunlukSonGorulme: {},
    };

    const snap = await db.collection('users').get();
    snap.forEach(doc => {
        if (!sayilirMi(doc.id)) return;   // test/geliştirici hesabı
        const d = doc.data() || {};
        ozet.toplam++;
        for (const k of Object.keys(d)) ozet.alanlar[k] = (ozet.alanlar[k] || 0) + 1;

        if (d.isPro === true) ozet.pro++;
        if (d.notifyShoreAlert === true) ozet.bildirimAcik++;
        if (d.fcmToken) ozet.tokenVar++;

        const at = d.lastSeen && Number(d.lastSeen.at);
        if (!at || !isFinite(at)) return;
        ozet.lastSeenVar++;
        const gunFark = (simdi - at) / GUN_MS;
        if (gunFark <= 1) ozet.aktif.g1++;
        if (gunFark <= 7) ozet.aktif.g7++;
        if (gunFark <= 14) ozet.aktif.g14++;
        if (gunFark <= 30) ozet.aktif.g30++;
        if (gunFark <= 60) ozet.aktif.g60++;
        if (gunFark <= 90) ozet.aktif.g90++;

        // Son 60 günün gün gün son-görülme dağılımı. Bu bir "günlük aktif
        // kullanıcı" serisi DEĞİLDİR: her kullanıcı yalnız SON gününde
        // görünür. Gerçek seri gecelik özetten birikecek.
        const g = gunAnahtari(at);
        if (simdi - at <= 60 * GUN_MS) ozet.gunlukSonGorulme[g] = (ozet.gunlukSonGorulme[g] || 0) + 1;
    });
    return ozet;
}

/** clickUsage: ücretsiz kullanıcıların günlük analiz sayacı. */
async function tiklamaOzetiTara(gunSayisi) {
    const sinir = Date.now() - gunSayisi * GUN_MS;
    const gunler = new Set();
    for (let i = 0; i <= gunSayisi; i++) gunler.add(gunAnahtari(Date.now() - i * GUN_MS));

    const snap = await db.collection('clickUsage').get();
    const gun = {};
    let toplamAnaliz = 0, dokuman = 0;
    snap.forEach(doc => {
        // Dokuman kimligi "uid_YYYY-MM-DD" bicimindedir. Tarihi SONDAN
        // aliyoruz: uid icinde alt cizgi olabilir, split kirardi.
        const id = doc.id;
        const g = id.slice(-10);
        if (!/^d{4}-d{2}-d{2}$/.test(g) || !gunler.has(g)) return;
        // Doküman kimliği "uid_TARİH"; tarih ve alt çizgi çıkınca uid kalır.
        if (!sayilirMi(id.slice(0, id.length - 11))) return;
        const n = Number((doc.data() || {}).count) || 0;
        if (!gun[g]) gun[g] = { kisi: 0, analiz: 0 };
        gun[g].kisi++;
        gun[g].analiz += n;
        toplamAnaliz += n;
        dokuman++;
    });
    return { gun, toplamAnaliz, dokuman, kapsam: gunSayisi, sinirTarih: gunAnahtari(sinir) };
}

/** Av Modu günlük açılış/kapanış sayaçları. */
async function avModuOzeti(gunSayisi) {
    const out = {};
    if (!db) return out;
    for (let i = 0; i < Math.min(gunSayisi, 60); i++) {
        const g = gunAnahtari(Date.now() - i * GUN_MS);
        try {
            const d = await db.collection('stats').doc('avmodu_' + g).get();
            if (d.exists) out[g] = { basla: d.data().basla || 0, bitir: d.data().bitir || 0 };
        } catch (e) { /* tek gün okunamazsa rapor yine dönsün */ }
    }
    return out;
}

/** Gecelik özetten birikmiş gerçek günlük seri. */
async function gunlukSeriOku(gunSayisi) {
    const out = {};
    const snap = await db.collection('stats')
        .where('tip', '==', 'gunluk')
        .orderBy('gun', 'desc')
        .limit(Math.min(gunSayisi, 180))
        .get()
        .catch(() => null);
    if (!snap) return out;   // dizin yoksa sessizce boş dön — rapor yine çalışsın
    snap.forEach(doc => { const d = doc.data() || {}; if (d.gun) out[d.gun] = d; });
    return out;
}

// ═════════════════════════════════════════════════════════════════════════════
// AV MODU KULLANIM KAYDI
//
// Av Modu tamamen İSTEMCİDE çalışıyor — olaylar orada hesaplanıyor, alarmlar
// orada kuruluyor, sunucu hiçbir şey bilmiyor. Bu tasarım gereği (pil vaadi),
// ama kaç kişinin kullandığını da göremiyoruz.
//
// Bu uç yalnız SAYMAK için. Konum, olay listesi, uyarı içeriği GÖNDERİLMİYOR;
// yalnız "biri oturum açtı/kapattı" bilgisi. Analiz kotasına da dokunmuyor.
// ═════════════════════════════════════════════════════════════════════════════
app.post('/api/av-modu', async (req, res) => {
    if (!req.user) return res.status(401).json({ hata: 'auth' });

    const olay = String((req.body && req.body.olay) || req.query.olay || '').slice(0, 12);
    if (olay !== 'basla' && olay !== 'bitir') {
        return res.status(400).json({ hata: 'olay' });
    }

    const logUser = req.user.email || req.user.uid;
    const surum = _surumEtiketi(req) || '?';
    const sayilir = sayilirMi(req.user.uid);
    console.log(`[AV-MODU] [${logUser}] ${olay === 'basla' ? '▶ oturum açıldı' : '■ oturum kapandı'} · ${surum}`
        + (sayilir ? '' : ' · (sayaç dışı)'));

    // Günlük sayaç. Tek doküman, iki alan — kullanıcı başına kayıt TUTULMUYOR.
    // [2026-09-13] ISTATISTIK_AVMODU ile kapatıldı.
    if (ISTATISTIK_AVMODU && db && sayilir) {
        try {
            const gun = new Date().toISOString().slice(0, 10);
            await db.collection('stats').doc('avmodu_' + gun).set({
                tip: 'avmodu', gun,
                [olay]: admin.firestore.FieldValue.increment(1),
                guncel: Date.now(),
            }, { merge: true });
        } catch (e) {
            // Sayaç yazılamazsa istek yine başarılı döner: kullanım kaydı
            // tutulamadı diye kullanıcının av modu açılmasın.
            console.error('[AV-MODU] sayaç yazılamadı:', e.message);
        }
    }
    res.json({ ok: true });
});

app.get('/api/admin/kullanim', async (req, res) => {
    if (!ADMIN_RAPOR_ANAHTARI) {
        // FAIL-CLOSED. Anahtar silinirse endpoint açılmaz; bu tasarım gereği.
        return res.status(503).json({ hata: 'rapor kapalı' });
    }
    const sunulan = req.get('X-Admin-Key') || req.query.anahtar || '';
    if (!adminAnahtariGecerli(sunulan)) {
        console.log('[RAPOR] ⛔ geçersiz anahtar denemesi');
        return res.status(403).json({ hata: 'yetkisiz' });
    }
    if (!db) return res.status(503).json({ hata: 'veritabanı yok' });

    try {
        const gunSayisi = Math.min(Math.max(parseInt(req.query.gun, 10) || 30, 1), 180);
        const t0 = Date.now();
        const [kullanici, tiklama, gunluk, avModu] = await Promise.all([
            kullaniciOzetiTara(),
            tiklamaOzetiTara(gunSayisi),
            gunlukSeriOku(gunSayisi),
            avModuOzeti(gunSayisi),
        ]);
        console.log(`[RAPOR] ✅ kullanım özeti üretildi — ${kullanici.toplam} kullanıcı, ${Date.now() - t0} ms`);
        res.json({
            uretim: new Date().toISOString(),
            // Kaç hesabın sayaç dışı tutulduğu — hariç tutmanın gerçekten
            // çalıştığı ancak böyle görülüyor. UID/e-posta DÖNMÜYOR, yalnız sayı.
            haricTutulan: _haricUid.size,
            surelerMs: Date.now() - t0,
            kullanici,
            tiklama,
            gunluk,
            avModu,
            not: 'Tüm alanlar toplu sayıdır; e-posta, uid ve koordinat dönmez.',
        });
    } catch (e) {
        console.error('[RAPOR] hata:', e.message);
        res.status(500).json({ hata: 'rapor üretilemedi' });
    }
});

// ── Gecelik özet ─────────────────────────────────────────────────────────────
// Her gece dünün özetini stats/gunluk_<tarih> altına yazar.
//
// NEDEN BELLEKTE SAYMIYORUZ: Render kapsayıcıyı sık yeniden başlatıyor;
// bellekteki gün içi sayaç her restartta sıfırlanır ve sessizce eksik veri
// üretir. Firestore taraması restart'tan etkilenmez.
//
// Gün başına tek doküman — koleksiyon yılda ~365 satır büyür.
cron.schedule('20 0 * * *', async () => {
    if (!ISTATISTIK_GUNLUK) return;   // [2026-09-13] kapalı — bkz. bayrak açıklaması
    if (!db) return;
    try {
        const dun = gunAnahtari(Date.now() - GUN_MS);
        const bas = new Date(dun + 'T00:00:00.000Z').getTime();
        const son = bas + GUN_MS;

        let dunAktif = 0, toplam = 0, pro = 0;
        const snap = await db.collection('users').get();
        snap.forEach(doc => {
            if (!sayilirMi(doc.id)) return;
            const d = doc.data() || {};
            toplam++;
            if (d.isPro === true) pro++;
            const at = d.lastSeen && Number(d.lastSeen.at);
            if (at && at >= bas && at < son) dunAktif++;
        });

        // clickUsage'dan dünün ücretsiz kullanım yoğunluğu
        let ucretsizKisi = 0, ucretsizAnaliz = 0;
        const cu = await db.collection('clickUsage').get();
        cu.forEach(doc => {
            if (doc.id.slice(-10) !== dun) return;
            if (!sayilirMi(doc.id.slice(0, doc.id.length - 11))) return;
            ucretsizKisi++;
            ucretsizAnaliz += Number((doc.data() || {}).count) || 0;
        });

        await db.collection('stats').doc('gunluk_' + dun).set({
            tip: 'gunluk', gun: dun,
            aktifKullanici: dunAktif,
            toplamKullanici: toplam,
            proKullanici: pro,
            ucretsizKisi, ucretsizAnaliz,
            yazildi: Date.now(),
        });
        console.log(`[GÜNLÜK-ÖZET] ${dun} — aktif ${dunAktif}/${toplam} · PRO ${pro} · ücretsiz ${ucretsizKisi} kişi/${ucretsizAnaliz} analiz`);
    } catch (e) {
        console.error('[GÜNLÜK-ÖZET] yazılamadı:', e.message);
    }
}, { timezone: 'Europe/Istanbul' });



cron.schedule('5 * * * *', async () => {
    if (!db || !admin) return;
    const mod = SHORE_ALERT_ENABLED ? 'CANLI' : 'KURU';
    const t0 = Date.now();
    try {
        // ── 1) YOKLUK PENCERESİ — sorgu doğrudan aralığı çekiyor ──────────
        const enEski = t0 - (GERI_DONUS_BITIS_GUN + 1) * 86400000;
        const enYeni = t0 - GERI_DONUS_BASLA_GUN * 86400000;
        const snap = await db.collection('users')
            .where('lastSeen.at', '>=', enEski)
            .where('lastSeen.at', '<=', enYeni)
            .get();

        const penceredeki = snap.size;
        const nowUtcSaat = new Date().getUTCHours();
        const adaylar = [];
        let saatUymayan = 0, tokensuz = 0, kapatanElenen = 0,
            icBolgeElenen = 0, zatenGonderildi = 0;

        for (const doc of snap.docs) {
            const d = doc.data();
            const ls = d.lastSeen;
            if (!ls || !d.fcmToken) { tokensuz++; continue; }

            // Kullanıcının GERÇEK yerel saati. utcOffsetSec analiz sırasında
            // Open-Meteo'nun timezone=auto cevabından yazılıyor (yaz saati
            // dahil). Kaydı yoksa boylam tahminine düşülür.
            const _ofsSec = d.utcOffsetSec;
            const ofset = Number.isFinite(_ofsSec)
                ? Math.round(_ofsSec / 3600)
                : ofsetSaatBoylamdan(ls.lon);
            if (kullaniciYerelSaat(nowUtcSaat, ofset) !== SHORE_ALERT_YEREL_SAAT) {
                saatUymayan++; continue;
            }

            // [1.5 — KAPATMA SEÇENEĞİ, 2026-08-11] Bu bildirim kullanıcının SON
            // KONUMUNA dayanıyor; konuma dayalı bir bildirimi kapatamamak kabul
            // edilemezdi. Alanı istemci yazıyor: users/{uid}.notifyShoreAlert.
            // KESİN false karşılaştırması bilinçli — undefined/null "kullanıcı
            // henüz seçim yapmadı" demektir, "kapattı" demek değildir.
            if (d.notifyShoreAlert === false) { kapatanElenen++; continue; }

            // [1.5] İÇ BÖLGE SÜZGECİ. lastSeen'i karada olan kullanıcı için
            // boşuna forecast çağrısı yapılıyor ve skor 0 dönüyordu.
            // analyzeLocationOffline bellek içi poligon testi, ağ maliyeti yok.
            if (analyzeLocationOffline(ls.lat, ls.lon).status === 'INLAND') {
                icBolgeElenen++; continue;
            }

            // YOKLUK DÖNEMİ BAŞINA TEK BİLDİRİM. Kullanıcı geri gelip analiz
            // yapınca lastSeen.at yenileniyor ve bu koşul kendiliğinden
            // bozuluyor — yani sayaç sıfırlanması bedava geliyor.
            const sonBildirim = (d.lastComebackAlert && d.lastComebackAlert.at) || 0;
            if (sonBildirim > (ls.at || 0)) { zatenGonderildi++; continue; }

            adaylar.push({
                uid: doc.id, token: d.fcmToken, lang: d.lang || 'tr',
                lat: ls.lat, lon: ls.lon, ofset,
                gecenGun: (t0 - (ls.at || 0)) / 86400000,
                hucre: shoreHucreAnahtari(ls.lat, ls.lon)
            });
        }

        if (!adaylar.length) {
            console.log(`[SPOT-HATIRLATMA/${mod}] aday yok — pencerede ` +
                `(${GERI_DONUS_BASLA_GUN}-${GERI_DONUS_BITIS_GUN} gün) ${penceredeki} kullanıcı var, ` +
                `${saatUymayan} kişide yerel saat ${SHORE_ALERT_YEREL_SAAT}:00 değil` +
                (zatenGonderildi ? ` · ${zatenGonderildi} bu dönemde zaten aldı` : '') +
                (kapatanElenen ? ` · ${kapatanElenen} kapatmış` : '') +
                (icBolgeElenen ? ` · ${icBolgeElenen} iç bölgede` : '') +
                (tokensuz ? ` · ${tokensuz} token yok` : ''));
            return;
        }

        // ── 2) HÜCRE bazında 7 GÜNÜN EN İYİSİ — kullanıcı başına DEĞİL ────
        const hucreler = new Map();
        for (const a of adaylar) if (!hucreler.has(a.hucre)) hucreler.set(a.hucre, a);
        console.log(`[SPOT-HATIRLATMA/${mod}] ▶ koşu başladı — ${adaylar.length} aday, ` +
            `${hucreler.size} hücre analiz edilecek (~${Math.round(hucreler.size * 2.3)} sn sürer)`);

        const port = process.env.PORT || 3000;
        const hucreEnIyi = new Map();
        for (const [anahtar, ornek] of hucreler) {
            try {
                const r = await safeFetchJSON(
                    `http://localhost:${port}/api/forecast?lat=${ornek.lat}&lon=${ornek.lon}&_internal=1`, 20000);
                const gunler = (r && Array.isArray(r.forecast)) ? r.forecast : [];
                let enIyi = null;
                for (let i = 0; i < gunler.length; i++) {
                    const s = Number(gunler[i] && gunler[i].score);
                    if (!Number.isFinite(s)) continue;
                    // Kesin `>`: eşitlikte ERKEN gün kazanır (yakın gün daha değerli)
                    if (!enIyi || s > enIyi.skor) {
                        enIyi = { skor: s, idx: i, tarih: (gunler[i].date || null) };
                    }
                }
                if (enIyi) hucreEnIyi.set(anahtar, enIyi);
            } catch (e) {
                console.error(`[SPOT-HATIRLATMA] hücre ${anahtar} analiz edilemedi:`, e.message);
            }
            await new Promise(r => setTimeout(r, 300));   // API'ye nazik davran
        }

        // ── 3) Tabanı geçenler ───────────────────────────────────────────
        const gidecek = adaylar.filter(a => {
            const e = hucreEnIyi.get(a.hucre);
            return e && e.skor >= GERI_DONUS_TABAN;
        });

        // ── Rapor ────────────────────────────────────────────────────────
        const basarisizHucre = hucreler.size - hucreEnIyi.size;
        const sirali = [...hucreEnIyi.entries()].sort((a, b) => b[1].skor - a[1].skor);
        const enIyiler = sirali.slice(0, 3).map(([anahtar, e]) => {
            const o = hucreler.get(anahtar);
            const ad = (o && getCoastalLocality(o.lat, o.lon, o.lang)) || anahtar;
            return `%${Math.round(e.skor)} ${ad}`;
        }).join('  ·  ');
        const enYuksek = sirali.length ? sirali[0][1].skor : 0;
        const gecenHucre = sirali.filter(([, e]) => e.skor >= GERI_DONUS_TABAN).length;
        const P = (s) => console.log(`[SPOT-HATIRLATMA/${mod}] ${s}`);
        P('════════ 🎣 SPOT HATIRLATMA RAPORU ════════');
        P(SHORE_ALERT_ENABLED
            ? ' MOD      : CANLI — bildirim gerçekten gönderiliyor'
            : ' MOD      : KURU — hiçbir bildirim gönderilmiyor, yalnız rapor');
        P(` PENCEREDE: ${penceredeki} kullanıcı  (${GERI_DONUS_BASLA_GUN}-${GERI_DONUS_BITIS_GUN} gündür analiz yapmamış)`);
        P(` ELENDİ   : ${saatUymayan} kişide yerel saat ${SHORE_ALERT_YEREL_SAAT}:00 değil` +
          `  ·  ${zatenGonderildi} bu dönemde zaten aldı  ·  ${icBolgeElenen} iç bölgede` +
          `  ·  ${kapatanElenen} bildirimi kapatmış  ·  ${tokensuz} token yok`);
        P(` ADAY     : ${adaylar.length} kullanıcı → ${hucreler.size} ayrı hücre  (5 km ızgara)`);
        P(` TABAN    : %${GERI_DONUS_TABAN}   (Render env: GERI_DONUS_TABAN)`);
        // "GİDİYOR" yanıltıcıydı: bu rapor gönderim döngüsünden ÖNCE basılıyor.
        // 2026-08-24'te 7 dedi, 6 gitti (biri ölü token). Gerçekleşen sonuç
        // döngünün sonundaki "GÖNDERİM" satırında.
        P(` SONUÇ    : ${gidecek.length} kullanıcıya bildirim ${SHORE_ALERT_ENABLED ? 'GÖNDERİLECEK' : 'giderdi (kuru)'}` +
          `   ·   ${gecenHucre}/${hucreEnIyi.size} hücre tabanı geçti`);
        P(` EN İYİ   : ${enIyiler || '—'}` +
          (gecenHucre === 0 && sirali.length
              ? `   →  tabana ${(GERI_DONUS_TABAN - enYuksek).toFixed(1)} puan kaldı` : ''));
        P(` SÜRE     : ${Math.round((Date.now() - t0) / 1000)} sn` +
          (basarisizHucre ? `   ⚠ ${basarisizHucre} hücre analiz EDİLEMEDİ` : ''));
        P('═══════════════════════════════════════════');

        // ── 4) Gönder (veya kuru çalışmada yalnızca kaydet) ───────────────
        let gonderildi = 0, gonderilemedi = 0, oluToken = 0;
        for (const a of gidecek) {
            const e = hucreEnIyi.get(a.hucre);
            const skor = Math.round(e.skor);
            const i18nN = (SERVER_i18n[a.lang] || SERVER_i18n.tr).notification;
            // [2026-08-24] Gazetteer yalnız Türkiye'yi kapsadığı için yurt dışındaki
            // kullanıcı buraya düşüyor (canlı örnek: 38.520,-9.185 Lizbon). Eski hâlde
            // fallback hardcode 'Kıyı' idi — İngiliz/İspanyol/Yunan kullanıcıya Türkçe
            // başlık gidiyordu. Son 'Kıyı' eksik i18n'de "undefined" yazmasın diye durur.
            const yerAdi = getCoastalLocality(a.lat, a.lon, a.lang)
                        || i18nN.genericShore || 'Kıyı';
            const gun = spotGunAdi(i18nN.days, e.idx, a.ofset);

            if (!SHORE_ALERT_ENABLED) {
                console.log(`[SPOT-HATIRLATMA/KURU] → uid:${a.uid} ${yerAdi} ${gun} %${skor} ` +
                    `(${a.gecenGun.toFixed(1)} gündür yok, gönderilmedi)`);
            } else {
                try {
                    await admin.messaging().send({
                        token: a.token,
                        notification: {
                            title: i18nN.comebackTitle(yerAdi, gun, skor),
                            body: i18nN.comebackBody(yerAdi, gun, skor)
                        },
                        // type ve channelId MEVCUT değerler — eski APK'lar tanıyor
                        data: {
                            type: 'daily_best', spotName: String(yerAdi), score: String(skor),
                            lat: String(a.lat), lon: String(a.lon),
                            targetDate: String(e.tarih || '')   // ileride istemci o güne atlayabilir
                        },
                        android: { priority: 'high',
                                   notification: { sound: 'default', channelId: 'meraloji_notifications' } },
                        apns: { payload: { aps: { sound: 'default', badge: 1 } } },
                        fcmOptions: { analyticsLabel: 'spot_hatirlatma' }   // ← ölçüm burada ayrışır
                    });
                    await db.collection('users').doc(a.uid)
                        .set({ lastComebackAlert: { at: Date.now(), hucre: a.hucre, skor } }, { merge: true });
                    gonderildi++;
                    console.log(`[SPOT-HATIRLATMA/CANLI] ✅ uid:${a.uid} ${yerAdi} ${gun} %${skor} ` +
                        `(${a.gecenGun.toFixed(1)} gündür yok)`);
                } catch (err) {
                    gonderilemedi++;
                    // [2026-08-24] ÖLÜ TOKEN TEMİZLİĞİ.
                    //
                    // lastComebackAlert yalnız BAŞARILI gönderimden sonra yazılıyor.
                    // Token ölüsse (uygulama silinmiş / token yenilenmiş) kullanıcı
                    // her gün yeniden aday oluyor, hücresi boşuna analiz ediliyor
                    // (bir Open-Meteo çağrısı) ve gönderim hep aynı hatayla düşüyor.
                    // Canlıda görüldü: uid:GuTUNBDNhZVxsmCK9VzDpnY9YaH2 → NotRegistered.
                    //
                    // Eski bildirim cron'u bunu zaten yapıyordu ("Geçersiz tokenları
                    // Firestore'dan temizle" bloğu); bu yol atlamıştı.
                    //
                    // YALNIZ token'a özgü kodlar silmeyi tetikler. messaging/invalid-argument
                    // BİLEREK dışarıda: o hata bozuk payload'da da gelir ve bütün
                    // kullanıcıların token'ını sildirebilirdi.
                    const kod = err.code || '';
                    const olu = kod === 'messaging/registration-token-not-registered'
                             || kod === 'messaging/invalid-registration-token'
                             || /not[\s-]?registered/i.test(err.message || '');
                    if (olu) {
                        oluToken++;
                        await db.collection('users').doc(a.uid)
                            .update({ fcmToken: admin.firestore.FieldValue.delete() })
                            .catch(() => { });
                        console.warn(`[SPOT-HATIRLATMA] ✖ uid:${a.uid} ölü token ` +
                            `(${kod || err.message}) — fcmToken silindi, bir daha denenmeyecek`);
                    } else {
                        console.error(`[SPOT-HATIRLATMA] gönderilemedi uid:${a.uid}:`, err.message);
                    }
                }
                await new Promise(r => setTimeout(r, 200));
            }
            // Her iki modda da kalıcı kayıt — taban kararı bu veriden yapılacak
            db.collection('notifyLog').add({
                tur: 'spot_hatirlatma', mod, uid: a.uid, hucre: a.hucre,
                skor, gunIdx: e.idx, tarih: e.tarih || null,
                gecenGun: Number(a.gecenGun.toFixed(2)),
                yer: String(yerAdi), taban: GERI_DONUS_TABAN, at: Date.now()
            }).catch(() => { });
        }

        // Gerçekleşen sonuç — yukarıdaki rapor gönderimden ÖNCE basıldığı için
        // orada yalnızca "kaç kişiye denenecek" yazıyor.
        if (SHORE_ALERT_ENABLED && gidecek.length) {
            P(` GÖNDERİM : ${gonderildi} ulaştı  ·  ${gonderilemedi} düştü` +
              (oluToken ? `  (${oluToken} ölü token silindi — bir daha denenmeyecek)` : ''));
        }
    } catch (e) {
        console.error(`[SPOT-HATIRLATMA/${mod}] hata:`, e.message);
    }
});

// ═══════════════════════════════════════════════════════════════
// ⭐ FAVORİLER
// ═══════════════════════════════════════════════════════════════

app.get('/api/favorites', async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Giriş gerekli' });
    if (!db) return res.json({ favorites: [] });
    try {
        const snap = await db.collection('users').doc(req.user.uid)
            .collection('favorites').orderBy('createdAt', 'asc').get();
        const favorites = [];
        snap.forEach(doc => favorites.push({ id: doc.id, ...doc.data() }));
        res.json({ favorites });
    } catch (e) {
        console.error('[FAV-GET]', e.message);
        res.status(500).json({ error: 'Favoriler alınamadı' });
    }
});

// (Widget bypass endpoint_SILINDI_TALEPE_ISTINADEN)

app.post('/api/favorites', async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Giriş gerekli' });
    if (!db) return res.status(503).json({ error: 'Veritabanı hazır değil' });
    const { name, lat, lon, notify } = req.body;
    if (!name || lat === undefined || lon === undefined)
        return res.status(400).json({ error: 'name, lat, lon gerekli' });
    try {
        const ref = await db.collection('users').doc(req.user.uid)
            .collection('favorites').add({
                name: String(name).slice(0, 60),
                lat: parseFloat(lat),
                lon: parseFloat(lon),
                notify: notify === true || notify === 'true' ? true : false, // Fırtına bildirimi — default false
                createdAt: Date.now()
            });
        res.json({ success: true, id: ref.id });
    } catch (e) {
        console.error('[FAV-POST]', e.message);
        res.status(500).json({ error: 'Favori kaydedilemedi' });
    }
});

app.delete('/api/favorites/:id', async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Giriş gerekli' });
    if (!db) return res.status(503).json({ error: 'Veritabanı hazır değil' });
    try {
        await db.collection('users').doc(req.user.uid)
            .collection('favorites').doc(req.params.id).delete();
        res.json({ success: true });
    } catch (e) {
        console.error('[FAV-DELETE]', e.message);
        res.status(500).json({ error: 'Favori silinemedi' });
    }
});

// ═══════════════════════════════════════════════════════════════════════════
// AV BİLDİRİMİ — motorun isabetini ölçmek için (bkz. GOZLEM-TOPLAMA-PLANI.md)
// ═══════════════════════════════════════════════════════════════════════════
//
// TAMAMEN EKLEMELİ: yeni uç, yeni koleksiyonlar. Mevcut hiçbir uç, alan veya
// davranış değişmiyor. Eski APK bu ucu hiç çağırmaz.
//
// ┌─ NEDEN İSTEMCİ KOŞULLARI GÖNDERMİYOR ─────────────────────────────────┐
// │ Ham (sanitize edilmemiş) yanıtın TAMAMI zaten 3 saat RAM'de duruyor:  │
// │ `forecast_v24_{gLat}_{gLon}_h{saat}` (bkz. cache.set, ~6945).         │
// │ Kullanıcı "şimdi tuttum" dediğinde analiz saniyeler öncesindedir —    │
// │ yani önbellek isabeti neredeyse kesin. Koşulları BURADAN okuyoruz:    │
// │ istemci yükü yok, istemciye güvenmek de gerekmiyor.                   │
// └───────────────────────────────────────────────────────────────────────┘
//
// ┌─ NEDEN SKOR DEĞİL KOŞUL SAKLIYORUZ ───────────────────────────────────┐
// │ Skor saklarsak gözlem o motora çakılı kalır. Koşul saklarsak, motoru  │
// │ değiştirdiğimizde ESKİ GÖZLEMLERİ YENİDEN PUANLAYABİLİRİZ. fishList   │
// │ yalnız "o gün ne demiştik"in kaydı olarak duruyor, hesabın temeli     │
// │ değil.                                                                 │
// └───────────────────────────────────────────────────────────────────────┘
// ═══════════════════════════════════════════════════════════════════════════
// YÖNETİM: KİŞİYE ÖZEL HEDİYE  [2026-10-24]
// ═══════════════════════════════════════════════════════════════════════════
// Sahip: "süresi bitmiş birinin hesabını tekrar açmak — kişiye özel hediye".
// Sayfa: public/yonetim.html (Google girişi). Kurallar:
//   · YALNIZ gerçek Google girişi + DEVELOPER_UIDS. Bypass anahtarı REDDEDİLİR
//     (anahtar adres satırında/geçmişte dolaşır; sızarsa hediye dağıtılırdı).
//   · Gün sayısı sahipte: 1-30. Süre VERİLDİĞİ ANDAN sayılır.
//   · Zaten PRO abone olana yazılmaz ("zaten-abone" döner).
//   · Bildirim YALNIZ o uid'nin kendi fcmToken'ına (users/{uid}) — başka hiç
//     kimseye gitmez. Token yoksa/ölüyse sayfa sahibe mail taslağı verir.
//   · Günde en çok YONETIM_GUNLUK_TAVAN hediye; her işlem loga ve belgeye yazılır.
const YONETIM_GUNLUK_TAVAN = 20;
const HEDIYE_AZAMI_GUN = 30;
const yonetimSayacCache = new NodeCache({ stdTTL: 90000 });

function yonetimYetkili(req) {
    return !!(req.user && !req.devBypass && DEVELOPER_UIDS.includes(req.user.uid));
}

const HEDIYE_BILDIRIM = {
    tr: { baslik: '🎁 Sana bir hediye var!',
          yorum: (g, b) => `Yorumun için teşekkürler! ${g} gün boyunca Meraloji PRO senin. Bitiş: ${b}`,
          genel: (g, b) => `Meraloji'den sana ${g} günlük PRO hediye! Bitiş: ${b}` },
    en: { baslik: '🎁 A gift for you!',
          yorum: (g, b) => `Thanks for your review! Meraloji PRO is yours for ${g} days. Ends: ${b}`,
          genel: (g, b) => `A ${g}-day Meraloji PRO gift for you! Ends: ${b}` },
    es: { baslik: '🎁 ¡Un regalo para ti!',
          yorum: (g, b) => `¡Gracias por tu reseña! Meraloji PRO es tuyo durante ${g} días. Termina: ${b}`,
          genel: (g, b) => `¡Un regalo de ${g} días de Meraloji PRO para ti! Termina: ${b}` },
    el: { baslik: '🎁 Ένα δώρο για σένα!',
          yorum: (g, b) => `Ευχαριστούμε για την κριτική σου! Το Meraloji PRO είναι δικό σου για ${g} ημέρες. Λήξη: ${b}`,
          genel: (g, b) => `Δώρο ${g} ημερών Meraloji PRO για σένα! Λήξη: ${b}` },
};

const HEDIYE_BITTI_BILDIRIM = {
    tr: { baslik: 'Hediye PRO süren sona erdi', metin: 'Meraloji\'yi denediğin için teşekkürler! PRO\'ya devam etmek istersen uygulamadan abone olabilirsin.' },
    en: { baslik: 'Your PRO gift has ended', metin: 'Thanks for trying Meraloji! If you want to keep PRO, you can subscribe in the app.' },
    es: { baslik: 'Tu regalo PRO ha terminado', metin: '¡Gracias por probar Meraloji! Si quieres seguir con PRO, puedes suscribirte en la aplicación.' },
    el: { baslik: 'Το δώρο PRO έληξε', metin: 'Ευχαριστούμε που δοκίμασες το Meraloji! Αν θέλεις να συνεχίσεις με PRO, μπορείς να εγγραφείς από την εφαρμογή.' },
};

// Sahibin kullanıcıya atacağı mail (sayfa kopyalanabilir metin olarak gösterir;
// mailto açmaz — sahip: "mail atmak için pencere açmasın, yazıyı versin").
// İmza: "Uğur Kögüs / Meraloji" (soyadında ğ/ş yok).
const HEDIYE_MAIL = {
    tr: { konu: 'Meraloji PRO hediyen', selam: (a) => a ? `Merhaba ${a},` : 'Merhaba,',
          yorum: (g, b) => `Meraloji'ye Google Play'de bıraktığın yorum için çok teşekkür ederim. Küçük bir teşekkür olarak hesabına ${g} günlük PRO erişim tanımladım; ${b} tarihine kadar uygulamanın bütün özelliklerini kullanabilirsin.`,
          genel: (g, b) => `Hesabına ${g} günlük Meraloji PRO erişimi tanımladım; ${b} tarihine kadar uygulamanın bütün özelliklerini kullanabilirsin.`,
          not: 'Uygulamayı açman yeterli, başka bir şey yapmana gerek yok.', son: 'İyi avlar,' },
    en: { konu: 'Your Meraloji PRO gift', selam: (a) => a ? `Hi ${a},` : 'Hi,',
          yorum: (g, b) => `Thank you so much for your review of Meraloji on Google Play. As a small thank-you I have added ${g} days of PRO access to your account; you can use every feature of the app until ${b}.`,
          genel: (g, b) => `I have added ${g} days of Meraloji PRO access to your account; you can use every feature of the app until ${b}.`,
          not: 'Just open the app, there is nothing else you need to do.', son: 'Tight lines,' },
    es: { konu: 'Tu regalo de Meraloji PRO', selam: (a) => a ? `Hola ${a}:` : 'Hola:',
          yorum: (g, b) => `Muchas gracias por tu reseña de Meraloji en Google Play. Como pequeño agradecimiento he añadido ${g} días de acceso PRO a tu cuenta; puedes usar todas las funciones de la aplicación hasta el ${b}.`,
          genel: (g, b) => `He añadido ${g} días de acceso a Meraloji PRO a tu cuenta; puedes usar todas las funciones de la aplicación hasta el ${b}.`,
          not: 'Solo tienes que abrir la aplicación, no hace falta hacer nada más.', son: '¡Buena pesca!' },
    el: { konu: 'Το δώρο σου Meraloji PRO', selam: (a) => a ? `Γεια σου ${a},` : 'Γεια σου,',
          yorum: (g, b) => `Σε ευχαριστώ πολύ για την κριτική σου για το Meraloji στο Google Play. Ως ένα μικρό ευχαριστώ πρόσθεσα ${g} ημέρες πρόσβασης PRO στον λογαριασμό σου· μπορείς να χρησιμοποιείς όλες τις λειτουργίες της εφαρμογής έως ${b}.`,
          genel: (g, b) => `Πρόσθεσα ${g} ημέρες πρόσβασης Meraloji PRO στον λογαριασμό σου· μπορείς να χρησιμοποιείς όλες τις λειτουργίες της εφαρμογής έως ${b}.`,
          not: 'Αρκεί να ανοίξεις την εφαρμογή, δεν χρειάζεται να κάνεις τίποτε άλλο.', son: 'Καλές ψαριές,' },
};

/** Kullanıcının yerel saatiyle "31.10.2026 08:15" (ofset users.utcOffsetSec; yoksa TR). */
function hediyeTarihi(ms, ofsetSn) {
    const ofs = (typeof ofsetSn === 'number' && isFinite(ofsetSn)) ? ofsetSn : 10800;
    const d = new Date(ms + ofs * 1000).toISOString();
    return `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)} ${d.slice(11, 16)}`;
}

async function hediyeHedefiniBul(hedef) {
    const h = String(hedef || '').trim();
    if (!h) return null;
    try {
        return h.includes('@') ? await admin.auth().getUserByEmail(h) : await admin.auth().getUser(h);
    } catch (e) { return null; }
}

async function aktifAboneMi(uid) {
    try {
        const [s, u] = await Promise.all([
            db.collection('subscriptions').doc(uid).get(),
            db.collection('users').doc(uid).get(),
        ]);
        const simdi = Date.now();
        if (s.exists) {
            const d = s.data();
            if (d.status === 'active' && (!d.expiresAt || d.expiresAt > simdi)) return true;
        }
        if (u.exists) {
            const d = u.data();
            if (d.isPro === true && (!d.proExpiresAt || d.proExpiresAt > simdi)) return true;
        }
    } catch (e) { }
    return false;
}

app.post('/api/yonetim/hediye', async (req, res) => {
    if (!yonetimYetkili(req)) return res.status(403).json({ hata: 'yetkisiz' });
    if (!db || !admin) return res.status(503).json({ hata: 'veritabanı hazır değil' });
    const gun = parseInt(req.body?.gun, 10);
    if (!Number.isInteger(gun) || gun < 1 || gun > HEDIYE_AZAMI_GUN)
        return res.status(400).json({ hata: `gün 1-${HEDIYE_AZAMI_GUN} arası olmalı` });
    const neden = req.body?.neden === 'genel' ? 'genel' : 'yorum';

    const sayacAnahtar = 'yonetim_' + new Date().toISOString().slice(0, 10);
    const bugun = yonetimSayacCache.get(sayacAnahtar) || 0;
    if (bugun >= YONETIM_GUNLUK_TAVAN) return res.status(429).json({ hata: 'günlük hediye tavanı doldu' });

    const kul = await hediyeHedefiniBul(req.body?.hedef);
    if (!kul) return res.status(404).json({ hata: 'kullanıcı bulunamadı (e-posta ya da uid)' });
    const uid = kul.uid;
    // Geliştirici hesabı PRO'yu abonelikten değil DEVELOPER_UIDS'ten alıyor;
    // aktifAboneMi onu görmez (sahip kendi hesabıyla denediğinde hediye yazıldı).
    if (DEVELOPER_UIDS.includes(uid) || await aktifAboneMi(uid))
        return res.json({ durum: 'zaten-abone', uid, email: kul.email || null });

    const simdi = Date.now();
    const bitis = simdi + gun * 86400000;
    const uDoc = await db.collection('users').doc(uid).get().catch(() => null);
    const u = uDoc && uDoc.exists ? uDoc.data() : {};
    const lang = ['tr', 'en', 'es', 'el'].includes(u.lang) ? u.lang : 'tr';

    await db.collection('hediyeler').doc(uid).set({
        bitis, gun, neden, verildi: simdi, email: kul.email || null, ad: kul.displayName || null,
        veren: req.user.uid, sayi: admin.firestore.FieldValue.increment(1),
        gecmis: admin.firestore.FieldValue.arrayUnion({ verildi: simdi, gun, neden }),
    }, { merge: true });
    hediyeCache.del(uid);                 // bir sonraki istekte hemen geçerli
    subscriptionCache.del(uid);
    yonetimSayacCache.set(sayacAnahtar, bugun + 1);

    // Bildirim — YALNIZ bu uid'nin token'ı.
    const t = HEDIYE_BILDIRIM[lang];
    const bitisMetni = hediyeTarihi(bitis, u.utcOffsetSec);
    const govde = t[neden](gun, bitisMetni);
    let bildirim = 'token-yok';
    if (u.fcmToken) {
        try {
            await admin.messaging().send({
                token: u.fcmToken,
                notification: { title: t.baslik, body: govde },
                data: { type: 'hediye', bitis: String(bitis) },
                android: { priority: 'high', notification: { sound: 'default', channelId: 'meraloji_notifications' } },
                fcmOptions: { analyticsLabel: 'hediye' },
            });
            bildirim = 'gonderildi';
        } catch (err) {
            const kod = err.code || '';
            bildirim = 'hata: ' + (kod || err.message);
            if (kod === 'messaging/registration-token-not-registered' || kod === 'messaging/invalid-registration-token') {
                await db.collection('users').doc(uid).update({ fcmToken: admin.firestore.FieldValue.delete() }).catch(() => { });
                bildirim = 'token-olu';
            }
        }
    }
    console.log(`[HEDIYE] 🎁 ${uid} (${kul.email || '?'}) ${gun} gün → ${new Date(bitis).toISOString()} · neden ${neden} · bildirim ${bildirim}`);
    res.json({
        durum: 'verildi', uid, email: kul.email || null, ad: kul.displayName || null,
        gun, bitis, bitisMetni, bildirim, lang,
        mail: (() => {
            const m = HEDIYE_MAIL[lang];
            const ilkAd = (kul.displayName || '').trim().split(/\s+/)[0] || '';
            return {
                alici: kul.email || '',
                konu: m.konu,
                metin: [m.selam(ilkAd), '', m[neden](gun, bitisMetni), '', m.not, '', m.son, 'Uğur Kögüs', 'Meraloji'].join('\n'),
            };
        })(),
    });
});

app.get('/api/yonetim/hediyeler', async (req, res) => {
    if (!yonetimYetkili(req)) return res.status(403).json({ hata: 'yetkisiz' });
    if (!db) return res.status(503).json({ hata: 'veritabanı hazır değil' });
    try {
        const snap = await db.collection('hediyeler').where('bitis', '>', Date.now() - 7 * 86400000).get();
        const liste = snap.docs.map(d => ({ uid: d.id, ...d.data() }))
            .map(x => ({ uid: x.uid, email: x.email, ad: x.ad, gun: x.gun, neden: x.neden,
                         verildi: x.verildi, bitis: x.bitis, aktif: x.bitis > Date.now() }))
            .sort((a, b) => b.verildi - a.verildi);
        res.json({ liste });
    } catch (e) { res.status(500).json({ hata: e.message }); }
});

// Site sayacı tablosu [2026-12-28] — SALT OKUNUR, stats/site_<gün> toplamları.
// Yalnız gün toplamları döner; kişiye ait hiçbir şey yok (bkz. SİTE SAYACI).
app.get('/api/yonetim/site-sayac', async (req, res) => {
    if (!yonetimYetkili(req)) return res.status(403).json({ hata: 'yetkisiz' });
    if (!db) return res.status(503).json({ hata: 'veritabanı hazır değil' });
    try {
        const gun = Math.max(1, Math.min(90, parseInt(req.query.gun, 10) || 30));
        const adlar = [];
        for (let i = gun - 1; i >= 0; i--)
            adlar.push(new Date(Date.now() + 3 * 3600000 - i * 86400000).toISOString().slice(0, 10));
        const belgeler = await db.getAll(...adlar.map(g => db.collection('stats').doc('site_' + g)));

        const cevap = { ziyaret: 0, play: 0, gunler: [], sayfa: {}, kaynak: {} };
        const ekle = (harita, ad, z, p) => {
            const h = harita[ad] || (harita[ad] = { ziyaret: 0, play: 0 });
            h.ziyaret += z || 0; h.play += p || 0;
        };
        belgeler.forEach((b, i) => {
            const v = b.exists ? b.data() : {};
            const z = v.ziyaret || 0, p = v.play || 0;
            cevap.ziyaret += z; cevap.play += p;
            cevap.gunler.push({ gun: adlar[i], ziyaret: z, play: p });
            for (const [ad, h] of Object.entries(v.sayfa || {})) ekle(cevap.sayfa, ad, h.goruntu, h.play);
            for (const [ad, h] of Object.entries(v.kaynak || {})) ekle(cevap.kaynak, ad, h.ziyaret, h.play);
        });
        res.json(cevap);
    } catch (e) { res.status(500).json({ hata: e.message }); }
});

app.post('/api/yonetim/hediye-bitir', async (req, res) => {
    if (!yonetimYetkili(req)) return res.status(403).json({ hata: 'yetkisiz' });
    if (!db) return res.status(503).json({ hata: 'veritabanı hazır değil' });
    const uid = String(req.body?.uid || '').trim();
    if (!uid) return res.status(400).json({ hata: 'uid gerekli' });
    await db.collection('hediyeler').doc(uid).set({ bitis: Date.now(), bitirildi: Date.now() }, { merge: true });
    hediyeCache.del(uid);
    // Sahip: "bitir dedikten sonra pro düştü ama bunu da bilmedi" → bildirim,
    // yine YALNIZ bu uid'nin kendi token'ına.
    let bildirim = 'token-yok';
    try {
        const uDoc = await db.collection('users').doc(uid).get();
        const u = uDoc.exists ? uDoc.data() : {};
        const lang = ['tr', 'en', 'es', 'el'].includes(u.lang) ? u.lang : 'tr';
        const t = HEDIYE_BITTI_BILDIRIM[lang];
        if (u.fcmToken) {
            await admin.messaging().send({
                token: u.fcmToken,
                notification: { title: t.baslik, body: t.metin },
                data: { type: 'hediye_bitti' },
                android: { priority: 'high', notification: { sound: 'default', channelId: 'meraloji_notifications' } },
                fcmOptions: { analyticsLabel: 'hediye_bitti' },
            });
            bildirim = 'gonderildi';
        }
    } catch (e) { bildirim = 'hata: ' + (e.code || e.message); }
    console.log(`[HEDIYE] ⏹ ${uid} hediyesi sahip tarafından bitirildi · bildirim ${bildirim}`);
    res.json({ durum: 'bitirildi', uid, bildirim });
});

// Test kolaylığı (sahip): kaydı TAMAMEN siler — kullanıcı hediyesizmiş gibi
// olur; aynı kişiye yeniden "ilk hediye" verilebilir. Yalnız hediyeler/{uid};
// abonelik, deneme ya da users belgesine DOKUNMAZ. Bildirim GİTMEZ.
app.post('/api/yonetim/hediye-sil', async (req, res) => {
    if (!yonetimYetkili(req)) return res.status(403).json({ hata: 'yetkisiz' });
    if (!db) return res.status(503).json({ hata: 'veritabanı hazır değil' });
    const uid = String(req.body?.uid || '').trim();
    if (!uid) return res.status(400).json({ hata: 'uid gerekli' });
    await db.collection('hediyeler').doc(uid).delete();
    hediyeCache.del(uid);
    console.log(`[HEDIYE] 🗑 ${uid} hediye kaydı silindi (sahip)`);
    res.json({ durum: 'silindi', uid });
});

// ═══════════════════════════════════════════════════════════════════════════
// YATIŞMA TEST UCU  [2026-10-24] — YALNIZ GELİŞTİRİCİ
// ═══════════════════════════════════════════════════════════════════════════
// Sahip: "kör atış istemiyorum". Fırtına yokken yatışma kartını canlı sunucu
// koduyla görmenin yolu: "şu an"ı geçmişe kaydır (geri = saat). Marine zaten
// son 7 günü veriyor; 18-19 Eki Şile fırtınası bu pencerede.
//
// GÜVENLİK: yalnız DEVELOPER_UIDS (bypass anahtarı da oraya düşüyor). Önbelleğe
// YAZMAZ, /api/forecast'a dokunmaz — gerçek kullanıcının yanıtı etkilenmez.
// Fark: fetch tavanı burada uygulanmıyor (kapalı koy testinde dalga ham gelir)
// ve tür rozeti yok (gerçek skor listesi hesaplanmıyor).
app.get('/api/yatisma-test', async (req, res) => {
    if (!req.user || !DEVELOPER_UIDS.includes(req.user.uid)) return res.status(403).json({ error: 'yalnız geliştirici' });
    const lat = parseFloat(req.query.lat), lon = parseFloat(req.query.lon);
    if (!isFinite(lat) || !isFinite(lon)) return res.status(400).json({ error: 'lat, lon gerekli' });
    const geri = Math.max(0, Math.min(160, parseInt(req.query.geri, 10) || 0));
    const lang = getLang(req);
    try {
        const url = omKey(`https://${OM_MARINE_HOST}/v1/marine?latitude=${lat}&longitude=${lon}&hourly=wave_height&past_days=7&forecast_days=2&timezone=auto`);
        const r = await fetchWithTimeout(url, 8000);
        if (!r || !r.ok) return res.status(502).json({ error: 'marine alınamadı' });
        const j = await r.json();
        const t = j?.hourly?.time, w = j?.hourly?.wave_height;
        if (!Array.isArray(t) || !Array.isArray(w)) return res.status(502).json({ error: 'marine biçimi beklenmedik' });
        const yerelSimdi = new Date(Date.now() + (j.utc_offset_seconds || 0) * 1000).toISOString().slice(0, 13);
        const simdi = t.findIndex(x => typeof x === 'string' && x.slice(0, 13) === yerelSimdi);
        if (simdi < 0) return res.status(500).json({ error: 'şu an indeksi bulunamadı' });
        const idx = simdi - geri;
        // Saatler `geri` kadar İLERİ kaydırılır: kart, telefondaki zaman çubuğuyla
        // (bugünün saatleri) aynı saat ekseninde görünsün — yoksa aralık 5 gün
        // öncesini gösterir ve kart hep "geçmiş" sayılıp gizlenirdi.
        const kaydir = (z) => {
            if (typeof z !== 'string' || z.length < 16) return z;
            const d = new Date(z + ':00Z'); d.setUTCHours(d.getUTCHours() + geri);
            return d.toISOString().slice(0, 16);
        };
        const y = yatismaPenceresi(w, t.map(kaydir), idx);
        // ozelUyarilariUret boş listede hiç çalışmıyor; rozetsiz bir yer tutucu.
        const uyari = (ozelUyarilariUret([{ key: '_test', name: '', score: 0 }], lang, { yatisma: y }) || [])
            .find(u => u && u.tip === 'YATISMA') || null;
        console.log(`[YATISMA-TEST] ${req.user.uid.slice(0, 6)} ${lat.toFixed(3)},${lon.toFixed(3)} geri ${geri}s → ${uyari ? 'kart' : 'yok'}`);
        res.json({ testSimdi: t[idx] || null, saatEkseni: 'bugüne kaydırıldı', dalga: w[idx] ?? null, yatisma: y, uyari });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.post('/api/catch-report', async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Giriş gerekli' });
    if (!db) return res.status(503).json({ error: 'Veritabanı hazır değil' });

    const { lat, lon, hour, outcome, when, species, freeText } = req.body || {};

    if (lat === undefined || lon === undefined)
        return res.status(400).json({ error: 'lat, lon gerekli' });
    const fLat = parseFloat(lat), fLon = parseFloat(lon);
    if (!isFinite(fLat) || !isFinite(fLon) || Math.abs(fLat) > 90 || Math.abs(fLon) > 180)
        return res.status(400).json({ error: 'lat/lon geçersiz' });

    // outcome: 'caught' = tuttu | 'empty' = GİTTİ ama tutamadı
    // 'empty' belirsiz DEĞİLDİR: istemcide buton metni "Gittim, tutamadım".
    // "Hiç gitmedim" diye bir seçenek YOK — olsaydı sahte yokluk kaydı üretir,
    // tempRange.min/max'i yanlış daraltırdı (GOZLEM-TOPLAMA-PLANI §3.1).
    if (outcome !== 'caught' && outcome !== 'empty')
        return res.status(400).json({ error: 'outcome: caught | empty' });
    // [2026-10-24] Vuruş ayrımı (sahip): 'empty' ikiye ayrıldı — 'some' = vuruş vardı, tutamadı; 'none' = hiç vuruş yok. outcome BİLEREK 'empty' kalır (kalibrasyon anlamı bozulmasın). Eski istemci göndermez → null; geçersiz değer de null, hata değil.
    const bites = (outcome === 'empty' && (req.body.bites === 'some' || req.body.bites === 'none')) ? req.body.bites : null;

    // when: 'now' = bugün, bu koşullarda | 'past' = daha önce (koşul bilinmiyor)
    // 'past' için kabaca ne zaman: week | month | old
    const w = (when === 'past') ? 'past' : 'now';
    const bucket = ['week', 'month', 'old'].includes(req.body.whenBucket)
        ? req.body.whenBucket : null;

    // Tür anahtarları SPECIES_DB'ye karşı doğrulanır. Serbest metin ASLA tür
    // yerine geçmez — "kupez/küpeş/Kupes" gibi varyantları eşleştirmek kalıcı
    // elle iş demektir (§3.3). Eşleşmeyen metin freeText'te durur, elle okunur.
    const keys = Array.isArray(species) ? species : [];
    const valid = [...new Set(keys.filter(k => typeof k === 'string' && SPECIES_DB[k]))].slice(0, 20);
    const note = typeof freeText === 'string' ? freeText.trim().slice(0, 200) : null;

    if (outcome === 'caught' && valid.length === 0 && !note)
        return res.status(400).json({ error: 'En az bir tür veya not gerekli' });

    // Basit hız sınırı — RAM'de, Firestore OKUMASI YOK. Amaç kötüye kullanımı
    // değil kazara tekrar göndermeyi kesmek; gerçek tekrarlar analiz aşamasında
    // ayıklanır (aynı uid + nokta + tür).
    const rateKey = `cr_rate_${req.user.uid}`;
    const used = cache.get(rateKey) || 0;
    if (used >= 40) return res.status(429).json({ error: 'Çok fazla bildirim' });
    cache.set(rateKey, used + 1, 3600);

    try {
        // ── "Daha önce" → B tipi. Koşul YOK, kalibrasyona GİRMEZ. ──────────
        if (w === 'past') {
            const ref = await db.collection('spotNotes').add({
                uid: req.user.uid,
                lat: fLat, lon: fLon,
                species: valid,
                outcome,                 // 'caught' | 'empty'
                bites,                   // 'some' | 'none' | null
                whenBucket: bucket,      // week | month | old | null
                freeText: note,
                engineVersion: ENGINE_VERSION,
                createdAt: Date.now()
            });
            console.log(`[GOZLEM-B] ${req.user.uid.slice(0, 6)} ${fLat.toFixed(3)},${fLon.toFixed(3)} ${outcome} [${valid.join(',')}] ${bucket || '?'}`);
            return res.json({ success: true, id: ref.id, type: 'spotNote' });
        }

        // ── "Şimdi" → A tipi. Koşulları ÖNBELLEKTEN oku. ───────────────────
        const { gLat, gLon } = snapToGrid(fLat, fLon);

        // ┌─ ÖNBELLEK ANAHTARI SUNUCU SAATİYLE KURULUR ────────────────────┐
        // │ /api/forecast anahtarı `new Date().getHours()` ile üretiyor    │
        // │ (~5542) ve Render UTC'de çalışıyor. İstemcinin CİHAZ saati ise │
        // │ yerel (TR = UTC+3).                                            │
        // │                                                                │
        // │ ÖLÇÜLDÜ (2026-08-13 canlı): saat 22:12 TR'de gönderilen        │
        // │ bildirim h22 aradı, kayıt h19'daydı → conditionsSource:'miss', │
        // │ conditions:null. Yani A tipi kayıt koşulsuz kalıyordu ve       │
        // │ kalibrasyona hiç yaramıyordu. İstemcinin saatiyle anahtar      │
        // │ kurmak, saat farkı olan HER kullanıcıda bunu üretir.           │
        // └────────────────────────────────────────────────────────────────┘
        //
        // Ayrıca saat sınırı: analiz 19:59'da, bildirim 20:01'de yapılırsa
        // anahtar değişir. Bu yüzden bir önceki saate de bakılıyor.
        const suSaat = new Date().getHours();
        const oncekiSaat = (suSaat + 23) % 24;
        // [2026-12-28] Anahtar dile göre ayrıldı; koşullar sayısal, hangi dil olursa olsun.
        let cached = analizHerhangiDilde(gLat, gLon, suSaat);
        if (!cached) cached = analizHerhangiDilde(gLat, gLon, oncekiSaat);

        // Önbellek ıskası mümkün: Render yeniden başlar (RAM uçar) ya da uydu
        // SST arkadan gelince kayıt bilerek düşürülür (~1775). ISKA KAYBI DEĞİL:
        // koordinat + tam zaman damgası elimizde, koşullar Open-Meteo arşivinden
        // sonradan kurtarılabilir. Bayrakla işaretleyip kaydı yine de alıyoruz.
        const f = cached?.forecast?.[0] || null;
        const inst = cached?.instant || null;

        // ┌─ `predicted` ANIN LİSTESİNDEN OKUNUR, GÜNÜN DEĞİL ─────────────────┐
        // │ [2026-09-01] Eski satır `const src = f || inst` idi: günlük kayıt   │
        // │ varsa HER ZAMAN o seçiliyordu. Ama `pick` (hemen altta) koşulları   │
        // │ `inst`ten okuyor. Yani aynı belgede iki zaman tabanı vardı —        │
        // │ koşullar tıklanan ANa, tahminler TÜM GÜNe aitti.                    │
        // │                                                                     │
        // │ ÖLÇÜLDÜ (2026-09-01, Fatsa, per85W6pyOC5Iwc0gAqH): kullanıcının     │
        // │ ekranında sarıkulak 62 puanla 3. sıradaydı, kayda 40,31 ile 5. sıra │
        // │ yazıldı. İstemci `instant.score` gösteriyor (bkz. ~2418 notu), yani │
        // │ kaydedilen liste kullanıcının GÖRDÜĞÜ liste değildi.                │
        // │                                                                     │
        // │ Bu kalibrasyonun temeli: `localHour` alanı "hourlyScores[localHour] │
        // │ ile eşleştirilecek" diye konmuş, ama gün ortalamasının saati yok.   │
        // │                                                                     │
        // │ ŞEKİL UYUMLU: instant döngüsü de `targetClass: avSinifi(key)`       │
        // │ yazıyor (~8092), gün döngüsüyle birebir aynı (~7719).               │
        // │                                                                     │
        // │ NEDEN fishList.length KONTROLÜ: karada instant.fishList BOŞ kalır   │
        // │ (~7243 `if (isLand) break`). Boş listeyi seçmek `predicted: []` +   │
        // │ `predictedOutOfList: [tutulan]` üretir — yani motorun ıskaladığı    │
        // │ sanılır. Tersi de oluyor: ~8015'e göre forecast[].fishList boşken   │
        // │ instant DOLU dönebiliyor.                                           │
        // │                                                                     │
        // │ NEDEN `src` AYRI BIRAKILDI: eskiden tek değişken hem koşul kapısını │
        // │ hem liste kaynağını besliyordu. `listeKaynagi`'nı doğrudan `src`e   │
        // │ yazsaydım, karadaki bir noktada (instant dolu ama fishList boş, f   │
        // │ null) `src` null olur ve `conditions` da null yazılırdı — bugüne    │
        // │ kadar YAZILAN bir veri kaybolurdu. `src` olduğu gibi kaldı; koşul   │
        // │ davranışı birebir eskisi. Değişen YALNIZ predicted/OutOfList.       │
        // └─────────────────────────────────────────────────────────────────────┘
        const src = f || inst;
        const listeKaynagi = (inst && Array.isArray(inst.fishList) && inst.fishList.length) ? inst : f;
        const pick = (k) => (inst && inst[k] != null) ? inst[k] : (f ? f[k] : null);

        const doc = {
            uid: req.user.uid,
            lat: fLat, lon: fLon,
            engineVersion: ENGINE_VERSION,
            createdAt: Date.now(),

            // AVIN YEREL SAATİ — kalibrasyonda hourlyScores[localHour] ile
            // eşleştirilecek. Balık aktivitesi yerel saate bağlı: aynı nokta,
            // aynı gün, mırmır DAY 49 → DUSK 74. Yanlış saatle eşleşen kayıt
            // motorun isabetini olduğundan KÖTÜ gösterir.
            //
            // Önbellek varsa sunucunun konuma göre düzelttiği saat kullanılıyor
            // (rawResponseData.clickHour = correctedClickHour, ~6905) — cihazın
            // saat diliminden değil, NOKTANIN saat diliminden. Cihaz saati
            // yalnız yedek ve ayrıca deviceHour'da saklanıyor ki ikisi
            // ayrıştığında sonradan görülebilsin.
            localHour: (cached && Number.isInteger(cached.clickHour))
                ? cached.clickHour
                : (Number.isInteger(hour) ? hour : null),
            deviceHour: Number.isInteger(hour) ? hour : null,

            // ÖLÇÜMÜ SAPTIRAN GİZLİ DEĞİŞKEN — analizde MUTLAKA kontrol edilmeli.
            // applySanitization (~5461) ücretsiz kullanıcıya fishList'in yalnız
            // İLK 3 türünü gönderiyor, PRO 10 görüyor. Yani istemcideki onay
            // kutusu listesi ücretsizde 3, PRO'da 10 satır. Ücretsiz kullanıcı
            // 5. sıradaki balığı tuttuysa aramadan bulmak zorunda — yani ilk 3
            // FAZLA, 4-10 arası EKSİK bildirilir.
            //
            // Bu bir hata değil, ücretli sınırın kendisi. Ama kontrol edilmezse
            // "motor ilk 3'te çok isabetli" gibi sahte bir sonuç üretir.
            // predictedOutOfList bundan ETKİLENMEZ: sunucu tam listeyi
            // önbellekten okuyor, istemcinin gördüğü kırpılmış listeyi değil.
            // [2026-09-01] DENEME KULLANICISI 'free' YAZILIYORDU — ALAN KENDİ
            // AMACININ TERSİNİ SÖYLÜYORDU.
            //
            // Yukarıdaki not bu alanı "kullanıcı kaç satır gördü" sorusunu
            // cevaplasın diye koymuş. Ama `req.isPremium` YALNIZ ödeyen aboneyi
            // kapsıyor; deneme `req.isGracePeriod`'da duruyor. Sanitizasyon ise
            // (~6923) `isProUser = isPremium || isGracePeriod || anonFreeGranted`
            // diyor — yani deneme kullanıcısı 10 SATIR GÖRÜYOR, kayıt "3 satır
            // gördü" diyordu. Analiz tam ters yönde yanılırdı.
            //
            // ÖLÇÜLDÜ (2026-09-01, per85W6pyOC5Iwc0gAqH): denemedeki kullanıcı
            // 10 satırlık listeyi görmüşken kayıtta userTier:'free' yazıyordu.
            //
            // NEDEN ÜÇÜNCÜ DEĞER: 'trial'ı 'pro'ya katmak da yanlış olurdu —
            // ikisi aynı listeyi görüyor ama deneme kullanıcısı ÖDEMEMİŞ bir
            // kohort. Liste uzunluğu ile ödeme durumu ayrı sorular; alan ikisini
            // birden taşısın ki analizde istenen şekilde gruplanabilsin.
            //
            // anonFreeGranted BURAYA GİRMEZ: o değişken /api/forecast'a özel ve
            // bu uçta yok. Gözlem gönderen kullanıcı zaten kimlik doğrulamış.
            userTier: req.isPremium ? 'pro' : (req.isGracePeriod ? 'trial' : 'free'),

            outcome,                                  // 'caught' | 'empty'
            caught: valid,
            wentButEmpty: outcome === 'empty',        // yokluk gözlemi — EN DEĞERLİSİ
            bites,                                    // 'some' | 'none' | null (yalnız empty'de)
            freeText: note,

            conditionsSource: src ? 'server-cache' : 'miss',
            // ┌─ [2026-09-02] airTemp ve timeMode EKLENDİ ─────────────────────┐
            // │ Av günlüğü ekranı (GOZLEM-TOPLAMA-PLANI aşama 4) kullanıcıya    │
            // │ kendi kaydını geri gösterecek. Sahibin kuralı: orada YALNIZ     │
            // │ kullanıcının FİZİKEN algılayabildiği koşullar yazsın — hava,    │
            // │ su, rüzgâr, dalga, ay, gökyüzü. Klorofil, termoklin, tuzluluk   │
            // │ ve görüş mesafesi kullanıcının doğrulayamayacağı sayılar;       │
            // │ kayıtta kalır ama ekrana çıkmaz.                                │
            // │                                                                 │
            // │ Bu listede EN TEMEL olan hava sıcaklığı saklanmıyordu. Veride   │
            // │ vardı (instantData.airTemp, ~8247) ama conditions'a hiç         │
            // │ girmemişti — balıkçının en çok baktığı iki sayıdan biri.        │
            // │ timeMode de eklendi: sabah/gündüz/akşam/gece, kullanıcının      │
            // │ desen kurarken en çok kullanacağı ayrım.                        │
            // │                                                                 │
            // │ moonPhaseName ve weatherSummary BİLEREK EKLENMEDİ: ikisi de     │
            // │ DİLE BAĞLI metin. Kayda dil gömmek analizi kirletir ve dört     │
            // │ dilde dört ayrı değer üretir. Makine değerleri (moonPhase,      │
            // │ weatherCode) zaten saklanıyor; adları istemci üretir.           │
            // │                                                                 │
            // │ GERİYE DÖNMEZ: bugünden önceki kayıtlarda bu iki alan yok.      │
            // │ Ekran onları eksik gösterebilmeli (null kontrolü).              │
            // └─────────────────────────────────────────────────────────────────┘
            conditions: src ? {
                tempWater: pick('temp'), airTemp: pick('airTemp'), timeMode: pick('timeMode'),
                wave: pick('wave'), wavePeriod: pick('wavePeriod'),
                windSpeed: pick('wind'), windDir: pick('windDirection'), windGust: pick('windGust'),
                pressure: pick('pressure'), pressureTrend: pick('pressureTrend'),
                clarity: pick('clarity'), cloud: pick('cloud'), rain: pick('rain'),
                salinity: pick('salinity'), current: pick('current'),
                swellHeight: pick('swellHeight'), waveDirection: pick('waveDirection'),
                visibility: pick('visibility'), weatherCode: pick('weatherCode'),
                moonPhase: pick('moonPhase'), thermoclineDepth: pick('thermoclineDepth'),
                chlorophyll: pick('chlorophyll')?.value ?? null,
                depthAvg: cached?.depth?.avg ?? null,
                substrate: cached?.substrate?.habitat ?? cached?.substrate ?? null,
                region: cached?.region ?? null,
                localTime: pick('localTime')
            } : null,

            // "O gün ne demiştik"in kaydı. Hesabın temeli DEĞİL — asıl hesap
            // conditions'tan yeniden puanlanarak yapılır. Yanıt yalnız ilk 10'u
            // taşıyor; 10 dışından tutulan balık en değerli sinyaldir, çünkü
            // motorun onu düşük sıraladığını gösterir.
            // ┌─ 10 → 30 [2026-09-02] ─────────────────────────────────────────┐
            // │ Sıralama öğrenmek (learning-to-rank) TAM aday listesi ister.   │
            // │ 10'da kırpılınca 11+ sıradaki tür görünmüyor ve iki ayrı durum │
            // │ ayırt edilemiyor: "motor 0,2 puan verdi" ile "motor bu türü    │
            // │ hiç değerlendirmedi". Model için bunlar farklı bilgiler.       │
            // │                                                                │
            // │ ŞİMDİ genişletiliyor çünkü ALAN SONRADAN EKLENEMİYOR: dün      │
            // │ airTemp'te aynısını yaşadık, eski kayıtlarda o alan yok ve     │
            // │ geriye dönük doldurulamıyor (koşullar o ana ait).              │
            // │                                                                │
            // │ 30 neden yeterli: bir bölgede listelenebilen Türkiye türü ~77, │
            // │ ama 30. sıradan sonrası zaten sıfıra yakın puan alıyor.        │
            // │ Maliyet kayıt başına ~1 KB — Firestore için önemsiz.           │
            // │                                                                │
            // │ İSTEMCİYE GİTMİYOR: bu alan yalnız Firestore'a yazılıyor,      │
            // │ yanıt gövdesi değişmiyor, APK etkilenmiyor.                    │
            // └────────────────────────────────────────────────────────────────┘
            predicted: Array.isArray(listeKaynagi?.fishList)
                ? listeKaynagi.fishList.slice(0, 30).map(x => ({ key: x.key, score: x.score, cls: x.targetClass }))
                : [],
            predictedOutOfList: valid.filter(k => !(listeKaynagi?.fishList || []).some(x => x.key === k)),

            // Hangi listeden okunduğu KAYDA yazılıyor: 1 Eylül öncesi kayıtlar
            // gün ortalamasından geliyor, sonrakiler andan. Damga olmadan iki
            // kohort birbirine karışır ve puanlar kıyaslanamaz.
            predictedSource: (listeKaynagi && listeKaynagi === inst) ? 'instant'
                : (listeKaynagi ? 'daily' : 'none')
        };

        const ref = await db.collection('catchReports').add(doc);
        console.log(`[GOZLEM-A] ${req.user.uid.slice(0, 6)} ${fLat.toFixed(3)},${fLon.toFixed(3)} yerel:h${doc.localHour} sunucu:h${suSaat} ${outcome} [${valid.join(',')}] koşul:${doc.conditionsSource}`);
        res.json({ success: true, id: ref.id, type: 'catchReport' });

    } catch (e) {
        console.error('[GOZLEM]', e.message);
        res.status(500).json({ error: 'Bildirim kaydedilemedi' });
    }
});

// ═══════════════════════════════════════════════════════════════════════════
// AÇILIŞ KİLİDİ — PRO kapısı doğrulamasız açılamaz (fail-closed, 2. katman)
// ═══════════════════════════════════════════════════════════════════════════
// 1. katman /api/verify-subscription içinde: doğrulama kapalıysa PRO verilmez.
// Bu katman daha gürültülü: yanlış yapılandırma SESSİZCE çalışmasın, hemen
// görülsün. İkisi ayrı ayrı deliği kapatır; biri sonradan kaldırılırsa diğeri
// durur.
//
// MEVCUT PRO KULLANICILAR ETKİLENMEZ: bu kilit yalnız GOOGLE_PLAY_VERIFY
// ayarlı DEĞİLKEN devreye girer. Canlıda ayarlı (log: "✅ Google Play
// doğrulandı" satırı yalnız o bayrağın açık olduğu daldan çıkar), dolayısıyla
// deploy sonrası davranış birebir aynıdır.
//
// Yerel geliştirmede satın alma akışını doğrulamasız denemek gerekirse
// ALLOW_UNVERIFIED_PURCHASES=true koyun. Adı bilerek uzun: canlıya
// yanlışlıkla konmasın diye.
if (!GOOGLE_PLAY_VERIFY && process.env.ALLOW_UNVERIFIED_PURCHASES !== 'true') {
    console.error(`
╔═══════════════════════════════════════════════════════════════╗
║  ⛔ SUNUCU BAŞLATILMADI — GÜVENLİK KİLİDİ                      ║
╠═══════════════════════════════════════════════════════════════╣
║  GOOGLE_PLAY_VERIFY ayarlı değil (beklenen: "true").          ║
║  Bu bayrak olmadan satın alma doğrulaması yapılamaz.          ║
║                                                               ║
║  ÇÖZÜM : Render → Environment → GOOGLE_PLAY_VERIFY=true       ║
║  Yerel  : ALLOW_UNVERIFIED_PURCHASES=true (SADECE geliştirme) ║
╚═══════════════════════════════════════════════════════════════╝
`);
    process.exit(1);
}

// ═══════════════════════════════════════════════════════════════════════════
// BELLEK GÜNLÜĞÜ  [2026-10-14 — salt teşhis, davranış DEĞİŞMEZ]
// ═══════════════════════════════════════════════════════════════════════════
// 12 Eki 21:14 Render "Ran out of memory (used over 512MB)". Metrics: 9 Eki deploy'undan
// sonra bellek basamak basamak hiç inmeden 100 → 460 MB, sonra çöküş; yeniden başlayınca
// aynı tırmanış. İki aday: (a) V8 kapsayıcı sınırını bilmeden geç temizliyor →
// NODE_OPTIONS=--max-old-space-size=384 (Render env, 14 Eki) ile çözülür; (b) sınırsız
// önbellekler (hiçbir NodeCache'te maxKeys yok) gerçekten büyüyor. Bu günlük ikisini
// ayırır: rss ↔ heapUsed ↔ önbellek anahtar sayıları. MEM_LOG_DK ile aralık değişir.
{
    const _mb = b => Math.round(b / 1048576);
    const _v8 = require('v8');
    const _tavan = _mb(_v8.getHeapStatistics().heap_size_limit);
    acilisLog(process.env.NODE_OPTIONS ? 'ok' : 'uyari', 'Bellek', `V8 yığın tavanı ${_tavan} MB · NODE_OPTIONS=${process.env.NODE_OPTIONS || '(yok — 512 MB kapsayıcıda OOM riski)'}`);
    global.__MERALOJI_V8_TAVAN = _tavan;
    const _onbellekler = () => {
        const o = {};
        const ekle = (ad, c) => { try { o[ad] = c instanceof Map ? c.size : (c && typeof c.keys === 'function' ? c.keys().length : undefined); } catch (_) { /* yok say */ } };
        ekle('cache', cache); ekle('bathy', bathyCache); ekle('snapBathy', snapBathyCache);
        ekle('sstSat', sstSatCache); ekle('substrate', substrateCache); ekle('plankton', planktonMemoryCache);
        ekle('acikSu', acikSuCache); ekle('utcOfset', utcOfsetCache); ekle('lastSeen', lastSeenCache);
        ekle('userCreation', userCreationCache); ekle('anonIp', anonFreeIpCache); ekle('siteIp', siteSayacIpCache);
        ekle('inFlight', _inFlightFetches);
        return Object.entries(o).map(([k, v]) => `${k}=${v}`).join(' ');
    };
    const _yaz = () => {
        const m = process.memoryUsage();
        console.log(`[BELLEK] rss ${_mb(m.rss)} MB · heap ${_mb(m.heapUsed)}/${_mb(m.heapTotal)} MB (tavan ${_tavan}) · external ${_mb(m.external)} MB · arrayBuffers ${_mb(m.arrayBuffers)} MB | ${_onbellekler()}`);
    };
    const _dk = Number(process.env.MEM_LOG_DK) > 0 ? Number(process.env.MEM_LOG_DK) : 30;
    setTimeout(_yaz, 60000).unref();
    setInterval(_yaz, _dk * 60000).unref();
}

app.listen(PORT, () => {
    // [2026-10-14] Kutu içerikten ölçülür (sabit boşlukla doldurulunca kenarlar kayıyordu);
    // içinde simge yok — emoji genişliği terminale göre değişip hizayı bozuyordu.
    const satirlar = [
        'MERALOJİ SUNUCU HAZIR',
        '',
        `Port .............. ${PORT}`,
        `Motor sürümü ...... ${ENGINE_VERSION}`,
        `Tür sayısı ........ ${SPECIES_DB ? Object.keys(SPECIES_DB).length : 0}`,
        `Open-Meteo ........ ${OM_PAID ? 'ücretli' : 'ücretsiz'}`,
        `Bellek tavanı ..... ${global.__MERALOJI_V8_TAVAN || '?'} MB`,
        `Node .............. ${process.version}`
    ];
    const gen = Math.max(...satirlar.map(x => x.length)) + 4;
    console.log('╔' + '═'.repeat(gen) + '╗');
    for (const x of satirlar) console.log('║  ' + x.padEnd(gen - 2) + '║');
    console.log('╚' + '═'.repeat(gen) + '╝');
});



