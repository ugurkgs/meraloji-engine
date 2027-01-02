#!/usr/bin/env node
/**
 * KLOROFİL SÜRÜM GEÇİŞİ (Copernicus 202207 → 202611, 12 Ocak 2027)
 * ═══════════════════════════════════════════════════════════════════════════
 * Fonksiyonlar server.js'ten metin olarak sökülüp sahte saat ve sahte ağla
 * çalıştırılır. Ağa çıkmaz.
 *
 * Kullanım:            node tools/kontrol-klorofil-gecis.js
 * Gerçek sunucuyla:    node tools/kontrol-klorofil-gecis.js --canli
 *   (iki sürümü de gerçek WMTS'ten sorar; wmts.marine.copernicus.eu gerekir)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
const b = SRC.indexOf('const CMEMS_CHL = [');
const sonImza = SRC.indexOf('async function _chlCmemsCek(', b);
const s = SRC.indexOf('\n}\n', sonImza);
if (b < 0 || sonImza < 0 || s < 0) throw new Error('klorofil bloğu bulunamadı — server.js değişmiş olabilir');
const KOD = SRC.slice(b, s + 3);

let hata = 0;
function bak(ad, kosul, ek) {
    console.log(`${kosul ? '  ✓' : '  ✗'} ${ad}${kosul || ek === undefined ? '' : `  → ${JSON.stringify(ek)}`}`);
    if (!kosul) hata++;
}

function kur(simdi, fetchWithTimeout) {
    const t = Date.parse(simdi);
    class Saat extends Date {
        constructor(...a) { if (a.length) super(...a); else super(t); }
        static now() { return t; }
    }
    return new Function('fetchWithTimeout', 'Date', KOD + '\nreturn _chlCmemsCek;')(fetchWithTimeout, Saat);
}
/** degerVer(surum, urun, gun) → sayı | null; sorulan sürümler `log`a yazılır. */
function sahte(degerVer, log) {
    return async url => {
        const u = new URL(url), k = u.searchParams.get('LAYER');
        const surum = /_P1D_(\d{6})\/CHL$/.exec(k)?.[1], urun = /_(MED|BLK)_/.exec(k)?.[1];
        log.push(`${urun}-${surum}`);
        const v = degerVer(surum, urun, u.searchParams.get('TIME').slice(0, 10));
        return { ok: true, json: async () => ({ features: [{ properties: { value: v } }] }) };
    };
}
const essiz = a => [...new Set(a)];

async function sahteDenetim() {
    const BODRUM = [37.02, 27.42], SINOP = [42.04, 35.16], SAROS = [40.60, 26.75];
    const dolu = surum => surum === '202207' ? 1 : 2;
    let log = [], r;

    r = await kur('2027-01-05T10:00:00Z', sahte(dolu, log))(...BODRUM, 2000);
    bak('12 Ocak öncesi eski sürüm kullanılıyor', r?.chlorophyll === 1 && essiz(log).join() === 'MED-202207', { r, log: essiz(log) });
    bak('dolu noktada fazladan istek yok (9)', log.length === 9, log.length);

    log = []; r = await kur('2027-01-11T23:59:59Z', sahte(dolu, log))(...BODRUM, 2000);
    bak('geçişten bir saniye önce hâlâ eski', r?.chlorophyll === 1, r);

    log = []; r = await kur('2027-01-12T00:00:00Z', sahte(dolu, log))(...BODRUM, 2000);
    bak('geçiş anında yeni sürüm, eski hiç sorulmuyor', r?.chlorophyll === 2 && essiz(log).join() === 'MED-202611', { r, log: essiz(log) });
    bak('tarih bir gün önce, biçim aynı', r?.date === '2027-01-11' && r.kaynak === 'CMEMS-MED' && r.valid_pixels === 9 && r.stale === false, r);

    log = []; r = await kur('2027-01-20T10:00:00Z', sahte(dolu, log))(...SINOP, 2000);
    bak('Karadeniz de yeni sürümde', r?.chlorophyll === 2 && essiz(log).join() === 'BLK-202611', { r, log: essiz(log) });

    log = []; r = await kur('2027-01-08T10:00:00Z', sahte(v => v === '202207' ? null : 2, log))(...BODRUM, 2000);
    bak('eski sürüm erken kapanırsa yenisine düşüyor', r?.chlorophyll === 2, r);

    log = []; r = await kur('2027-01-20T10:00:00Z', sahte((v, u) => u === 'BLK' ? null : 2, log))(...SAROS, 2000);
    bak('iki kutunun kesişiminde diğer ürün deneniyor', r?.kaynak === 'CMEMS-MED', r);

    log = []; r = await kur('2027-01-20T10:00:00Z', sahte(() => null, log))(...BODRUM, 2000);
    bak('hiç değer yoksa null', r === null, r);

    r = await kur('2027-01-20T10:00:00Z', async () => { throw new Error('ağ yok'); })(...BODRUM, 2000);
    bak('ağ hatasında null, fırlatmıyor', r === null, r);
}

async function canliDenetim() {
    console.log('\n── Gerçek WMTS ──');
    // Saat ileri alınmaz: o gün için veri henüz yok. Sürüm seçimi metinden zorlanır.
    const istek = (url, ms) => fetch(url, { signal: AbortSignal.timeout(ms) });
    const surumle = v => new Function('fetchWithTimeout',
        KOD.replace(/return simdi >= [^;]+;/, `return ['${v}'];`) + '\nreturn _chlCmemsCek;')(istek);
    const eski = surumle('202207'), yeni = surumle('202611');
    const N = [['Trabzon', 41.02, 39.72], ['Şile', 41.19, 29.62], ['Tekirdağ', 40.95, 27.52], ['Saros', 40.60, 26.75],
        ['Ayvalık', 39.31, 26.62], ['Bodrum', 37.02, 27.42], ['Antalya', 36.86, 30.72], ['Mersin', 36.78, 34.62]];
    for (const [ad, la, lo] of N) {
        const e = await eski(la, lo, 8000), t = Date.now(), y = await yeni(la, lo, 8000), ms = Date.now() - t;
        bak(`${ad.padEnd(9)} eski ${e ? `${e.chlorophyll} (${e.date})` : '—'} · yeni ${y ? `${y.chlorophyll} (${y.date}, ${y.valid_pixels} piksel)` : '—'} · ${ms} ms`, !!y);
    }
}

(async () => {
    await sahteDenetim();
    if (process.argv.includes('--canli')) await canliDenetim();
    console.log(hata ? `\n${hata} HATA` : '\nTAMAM');
    process.exit(hata ? 1 : 0);
})();
