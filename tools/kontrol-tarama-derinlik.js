#!/usr/bin/env node
/**
 * TARAMADA GELMEYEN DERİNLİK + GEÇİCİ "KARA" YANITI
 * ═══════════════════════════════════════════════════════════════════════════
 * [2026-12-29] Sunucu günlüğünden iki sorun:
 *   1. Mera taramasında derinliği gelmeyen nokta sessizce eleniyordu; bir PRO
 *      taramasında 29 noktanın 17'si böyle gitti, 0 pin çıktı, 4 hak düştü.
 *   2. Kıyı noktasında deniz verisi o an alınamazsa nokta "kara" sayılıyor ve bu
 *      yanıt 3 saat saklanıyordu.
 *
 * YÖNTEM: /api/scan işleyicisi, derinlik fonksiyonları ve kıyı kaydırma bloğu
 * server.js'ten METİN OLARAK sökülüp sahte kaynaklarla çalıştırılır. Ağa çıkmaz.
 *
 * Kullanım:  node tools/kontrol-tarama-derinlik.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');

function arasi(bas, son) {
    const b = SRC.indexOf(bas);
    if (b < 0) throw new Error(`"${bas}" yok — server.js değişmiş olabilir`);
    const s = SRC.indexOf(son, b);
    if (s < 0) throw new Error(`"${bas}" sonu bulunamadı`);
    return SRC.slice(b, s + son.length);
}
const fn = (imza) => arasi(imza, '\n}\n');

let hata = 0;
function bak(ad, kosul, ek) {
    console.log(`${kosul ? '  ✓' : '  ✗'} ${ad}${kosul || ek === undefined ? '' : `  → ${JSON.stringify(ek)}`}`);
    if (!kosul) hata++;
}

const sahteCache = () => {
    const m = new Map();
    return { m, get: k => m.get(k), set: (k, v) => { m.set(k, v); } };
};
// Bekleme sürelerini kısaltır (12 sn'lik sınır sahte saatle ayrıca denenir).
const hizliTimeout = (f, ms) => setTimeout(f, Math.min(ms, 1));

// ── Derinlik fonksiyonları (sahte ağ) ──
const DERINLIK_KOD = [
    'function isEmodnetArea(', 'function parseGebcoDepth(', 'async function _fetchBathymetryBase(',
    'async function fetchBathymetry(', 'async function fetchBathymetrySnap(', 'async function findNearestSeaPoint(',
].map(fn).join('\n') + '\n' + arasi('const TARAMA_TEKRAR_SURE_MS', ';') + '\n' + fn('async function eksikDerinlikleriSor(');

function derinlikKur(fetch, SaatDate = Date) {
    const bathyCache = sahteCache(), snapBathyCache = sahteCache();
    const f = new Function('fetch', 'bathyCache', 'snapBathyCache', 'setTimeout', 'Date', 'console', 'trackApiUsage', 'hazarDerinlik',
        DERINLIK_KOD + '\nreturn { fetchBathymetry, fetchBathymetrySnap, findNearestSeaPoint, eksikDerinlikleriSor };')(
        fetch, bathyCache, snapBathyCache,
        // İstek iptal sayacı (≥3000 ms) sahte ağda hiç çalışmasın, bekleme (1000 ms) hemen geçsin.
        (g, ms) => ms > 1000 ? 0 : hizliTimeout(g, ms),
        SaatDate, { log() { } }, () => { }, () => undefined);
    return { ...f, bathyCache, snapBathyCache };
}
const yanit = (govde, status = 200) => ({ ok: status < 400, status, json: async () => govde });
const kopuk = () => { const e = new TypeError('fetch failed'); e.cause = { code: 'ECONNRESET' }; throw e; };

// ── /api/scan işleyicisi (sahte Firestore + sahte puanlama) ──
const TARAMA_KOD = arasi("app.get('/api/scan', async (req, res) => {", '\n});\n');
async function tara({ derinlik, havaHatasi = false, kop = false }) {
    let islev;
    const kayit = { count: 7 };
    const doc = {
        get: async () => ({ exists: true, data: () => kayit }),
        set: async (v) => { if (v.count && v.count.inc) kayit.count += v.count.inc; else if ('count' in v) kayit.count = v.count; },
    };
    const db = { collection: ad => ({ doc: () => ad === 'scanUsage' ? doc : { get: async () => ({ exists: false }) } }) };
    const sorulan = new Map();
    const fetchBathymetry = async (la, lo, _ms, durum = {}) => {
        const k = `${la},${lo}`;
        const kez = (sorulan.get(k) || 0) + 1;
        sorulan.set(k, kez);
        const v = derinlik(sorulan.size - 1, kez);
        if (v === null) durum.hata = 'HTTP 503';
        return v;
    };
    const noktalar = Array.from({ length: 29 }, (_, i) => ({ lat: 41 + i / 1000, lon: 39 }));
    const pinHava = noktalar.map((_, i) => ({ weather: { i }, marine: {} }));
    const olaylar = [];
    const loglar = [];
    let kapat;
    const req = {
        user: { uid: 'u1' }, isPremium: true, query: { lat: '41', lon: '39', radius: '5' },
        on: (_, g) => { kapat = g; },
    };
    const res = {
        writableEnded: false, writeHead() { }, status() { return this; }, json(v) { olaylar.push(v); },
        write(s) {
            const o = JSON.parse(s.slice(6));
            olaylar.push(o);
            if (kop && o.type === 'progress' && o.done >= 8) kapat();
        },
        end() { this.writableEnded = true; },
    };
    const bagim = {
        app: { get: (_, g) => { islev = g; } }, db,
        admin: { firestore: { FieldValue: { increment: inc => ({ inc }) } } },
        console: { log: (...a) => loglar.push(a.join(' ')), error: (...a) => loglar.push('HATA ' + a.join(' ')) },
        setTimeout: hizliTimeout, fetchBathymetry,
        getLang: () => 'tr', isValidLatLon: () => true, FREE_DAILY_SCANS: 1, MIN_SCAN_DEPTH_M: 1.5,
        i18n: () => ({ scan: { weather: '', landError: '' } }),
        generateGridPoints: () => noktalar, analyzeLocationOffline: () => ({ status: 'SEA' }),
        fetchCenterWeather: async () => { if (havaHatasi) throw new Error('API_UNAVAILABLE'); return { weather: {}, marine: {} }; },
        fetchSubstrate: async () => null, fetchChlorophyll: async () => null, fetchSatelliteSST: async () => null,
        acikSuYayiGetir: async () => null, enFazlaBekle: p => p, fetchGridWeather: async () => pinHava,
        kiyiNormaliYaydan: () => null, getShoreNormalBearing: () => null, taramaDalgaTavani: (_, m) => m,
        taramaRadarEksenleri: () => null,
        // Puan noktanın kendi havasından gelir: tekrar turunda sıra kayarsa test yakalar.
        calcPointScoreFromWeather: (la, _lo, w, _m, ham) => ({ score: 20 + w.i, fishName: 'x', depth: Math.abs(ham) }),
    };
    const kod = arasi('const TARAMA_TEKRAR_SURE_MS', ';') + '\n' + fn('async function eksikDerinlikleriSor(') + '\n' + TARAMA_KOD;
    new Function(...Object.keys(bagim), kod)(...Object.values(bagim));
    await islev(req, res);
    return { count: kayit.count, son: olaylar[olaylar.length - 1], olaylar, loglar, noktalar, enCokSorulan: Math.max(...sorulan.values()), bitti: res.writableEnded };
}

// ── Kıyı kaydırma bloğu ──
const KAYDIRMA_KOD = arasi('        let snapInfo = null;\n        if (isLand && landReason === \'CERTAIN_LAND\') {', '        // ─────')
    ;
const SAKLAMA_KOD = arasi('        if (isLand && karaGeciciNeden) {', '\n        }\n');
async function kaydir({ snap, snapHata, marine, patla }) {
    const cache = sahteCache();
    const bagim = {
        cache, lat: 41.6, lon: 35.4, gLat: '41.60', gLon: '35.40', logUser: 'x', OM_MARINE_HOST: 'h', omKey: u => u,
        console: { log() { } }, cacheKey: 'yanit', rawResponseData: { a: 1 },
        findNearestSeaPoint: async (_a, _b, durum) => { if (patla) throw new Error('x'); if (snapHata) durum.hata = snapHata; return snap; },
        safeFetchJSON: async () => marine,
    };
    const kod = `return (async () => {
        let isLand = true, landReason = 'CERTAIN_LAND', marine = null, depthData = null, elevationM = 5, karaGeciciNeden = null;
        ${KAYDIRMA_KOD}
        ${SAKLAMA_KOD}
        return isLand; })()`;
    const isLand = await new Function(...Object.keys(bagim), kod)(...Object.values(bagim));
    return { isLand, saklandi: cache.m.has('yanit') };
}

(async () => {
    console.log('\nDerinlik kaynağı: hata mı, değer mi yok?');
    for (const [ad, ag, beklenen, hataVar] of [
        ['değer geldi', async () => yanit({ avg: -12 }), -12, false],
        ['kaynakta değer yok (avg null)', async () => yanit({ avg: null }), null, false],
        ['HTTP 204', async () => yanit(null, 204), null, false],
        ['HTTP 503', async () => yanit(null, 503), null, true],
        ['bağlantı koptu', async () => kopuk(), null, true],
    ]) {
        const d = {};
        const v = await derinlikKur(ag).fetchBathymetry(41, 39, 3000, d);
        bak(ad, v === beklenen && !!d.hata === hataVar, { v, d });
    }

    console.log('\nKıyı araması bağlantı hatasını saklamıyor');
    {
        let acik = false;
        const k = derinlikKur(async () => acik ? yanit({ avg: -4 }) : kopuk());
        const d1 = {}, d2 = {};
        const ilk = await k.findNearestSeaPoint(41.6, 35.4, d1);
        acik = true;
        const ikinci = await k.findNearestSeaPoint(41.6, 35.4, d2);
        bak('ağ kapalıyken sonuç yok ve hata bildirildi', ilk === null && d1.hata === 'ECONNRESET', d1);
        bak('hemen ardından deniz bulunuyor', ikinci && ikinci.depthRaw === -4 && !d2.hata, ikinci);
        let istek = 0;
        const kara = derinlikKur(async () => { istek++; return yanit({ avg: 30 }); });
        const d3 = {};
        bak('gerçek kara: hata yok', await kara.findNearestSeaPoint(41, 39, d3) === null && !d3.hata, d3);
        const once = istek;
        await kara.findNearestSeaPoint(41, 39, {});
        bak('gerçek kara ikinci kez sorulmuyor', istek === once, { once, istek });
    }

    console.log('\nTekrar turu süre sınırı');
    {
        let t = 0;
        class Saat extends Date { static now() { return t; } }
        const k = derinlikKur(async () => { t += 1250; return kopuk(); }, Saat);
        const n = Array.from({ length: 49 }, (_, i) => ({ lat: 41 + i / 100, lon: 39 }));
        const r = await k.eksikDerinlikleriSor(n, () => false);
        bak('kaynak kapalıyken 12 sn + son grup içinde duruyor', t <= 17000 && r.nedenler['süre yetmedi'] > 0, { t, n: r.nedenler });
        bak('nedenlerin toplamı nokta sayısı', Object.values(r.nedenler).reduce((a, b) => a + b, 0) === 49, r.nedenler);
    }

    console.log('\nTarama');
    {
        const a = await tara({ derinlik: () => -10 });
        bak('hepsi geldi: 29 pin, 4 hak düştü, tekrar sorulmadı', a.son.all.length === 29 && a.count === 11 && a.enCokSorulan === 1, { n: a.son.all?.length, c: a.count });

        const b = await tara({ derinlik: (_, kez) => kez === 1 ? null : -10 });
        bak('ilk turda hiç gelmedi, tekrarda geldi: 29 pin', b.son.type === 'complete' && b.son.all.length === 29, b.loglar);
        bak('sonuç var → hak geri verilmedi', b.count === 11, b.count);
        bak('her pin kendi noktasının havasıyla puanlandı',
            b.son.all.every(p => p.score === 20 + b.noktalar.findIndex(n => n.lat === p.lat)));
        bak('nokta en çok 2 kez soruldu', b.enCokSorulan === 2, b.enCokSorulan);

        const c = await tara({ derinlik: () => null });
        bak('hiç gelmedi: boş sonuç, 4 hak geri verildi', c.son.all.length === 0 && c.count === 7, c.count);
        bak('kalan hak iadeyi içeriyor (93)', c.son.remainingScans === 93, c.son.remainingScans);

        const d = await tara({ derinlik: () => 25 });
        bak('hepsi gerçekten kara: iade yok', d.son.all.length === 0 && d.count === 11, d.count);

        const e = await tara({ derinlik: () => -10, havaHatasi: true });
        bak('hava verisi alınamadı: hata olayı ve iade', e.son.type === 'error' && e.count === 7 && e.bitti, e.count);

        const f = await tara({ derinlik: () => null, kop: true });
        bak('kullanıcı taramayı kapattı: iade yok', f.count === 11, f.count);
        const hatali = [a, b, c, d, e, f].flatMap(x => x.loglar).filter(l => l.startsWith('HATA'));
        bak('işleyicide beklenmeyen hata yok', hatali.length === 0, hatali);
    }

    console.log('\n"Kara" yanıtının saklanması');
    {
        const snap = { lat: '41.61', lon: '35.41', depthRaw: -5, distanceM: 200 };
        const deniz = { hourly: { wave_height: [0.4] } };
        const t = async (ad, g, isLand, saklandi) => {
            const r = await kaydir(g);
            bak(ad, r.isLand === isLand && r.saklandi === saklandi, r);
        };
        await t('deniz bulundu → deniz, saklanır', { snap, marine: deniz }, false, true);
        await t('deniz verisi alınamadı → kara, SAKLANMAZ', { snap, marine: null }, true, false);
        await t('derinlik kaynağına ulaşılamadı → kara, SAKLANMAZ', { snap: null, snapHata: 'ECONNRESET' }, true, false);
        await t('kaydırma hatası → kara, SAKLANMAZ', { patla: true }, true, false);
        await t('yakında gerçekten deniz yok → kara, saklanır', { snap: null }, true, true);
        await t('veri geldi ama dalga yok → kara, saklanır', { snap, marine: { hourly: { wave_height: [null, 0] } } }, true, true);
    }

    console.log(hata ? `\n✗ ${hata} denetim BAŞARISIZ` : '\n✓ Tüm denetimler geçti');
    process.exit(hata ? 1 : 0);
})();
