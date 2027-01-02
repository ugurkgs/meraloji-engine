#!/usr/bin/env node
/**
 * DENİZE DOKUNULAN YER "KARA" ÇIKMASIN (OpenStreetMap kıyısı)
 * ═══════════════════════════════════════════════════════════════════════════
 * Karar blokları (/api/forecast ve /api/fish-search) ile yardımcı fonksiyonlar
 * server.js'ten METİN OLARAK sökülüp sahte derinlik ve dalga verisiyle
 * çalıştırılır. Ağa çıkmaz. Kıyı verisi gerçektir (deniz-kara.bin.gz).
 *
 * Kullanım:  node tools/kontrol-deniz-kara.js
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const KOK = path.join(__dirname, '..');
const gercek = require(path.join(KOK, 'denizkara.js'));

let hata = 0;
function bak(ad, kosul, ek) {
    console.log(`${kosul ? '  ✓' : '  ✗'} ${ad}${kosul || ek === undefined ? '' : `  → ${JSON.stringify(ek)}`}`);
    if (!kosul) hata++;
}

/** Karar bloklarını verilen kaynaktan söker. `kok` başka bir sürümün klasörü de olabilir. */
function kararKur(kok = KOK) {
    const SRC = fs.readFileSync(path.join(kok, 'server.js'), 'utf8').replace(/\r\n/g, '\n');
    const arasi = (bas, son) => {
        const b = SRC.indexOf(bas);
        const s = b < 0 ? -1 : SRC.indexOf(son, b);
        if (s < 0) throw new Error(`"${bas}" bulunamadı — server.js değişmiş olabilir`);
        return SRC.slice(b, s);
    };
    const fn = (imza) => SRC.includes(imza) ? arasi(imza, '\n}\n') + '\n}\n' : '';
    const sabit = (SRC.match(/^const KIYI_SIG_DERINLIK = .*$/m) || [''])[0];
    const ortak = `${sabit}\n${fn('function hucreKaydiGecerli(')}${fn('async function yakinDenizVerisi(')}${fn('async function findNearestSeaPoint(')}`;
    const analiz = arasi('        // === GELİŞMİŞ KARA TESPİTİ ===', '        // ── DİP YAPISI: derinlik');
    const arama = arasi('        let depthAvg = null;\n        // bathymetryRaw zaten', '        // [MODIFIED] Karasal');

    return ({ denizMi = gercek.denizMi, aradakiKaraM = gercek.aradakiKaraM, derinlik, deniz }) => {
        const depo = new Map(), sayac = { derinlik: 0, deniz: 0 };
        const kutu = { get: k => depo.get(k), set: (k, v) => { depo.set(k, v); } };
        const denizIste = async (url) => { sayac.deniz++; return deniz(new URL(url).searchParams); };
        const bagim = {
            denizMi, aradakiKaraM, cache: kutu, acikSuCache: kutu, OM_MARINE_HOST: 'deniz', omKey: u => u,
            queuedFetch: denizIste, safeFetchJSON: denizIste, console: { log() { } }, logUser: 'x',
            getRegion: (a, b) => a > 41.2 ? 'KARADENİZ' : a > 40.2 && b > 26.5 ? 'MARMARA' : 'EGE',
            haversineKm: (a, b, c, d) => Math.hypot((c - a) * 111.32, (d - b) * 111.32 * Math.cos(a * Math.PI / 180)),
            hazarDerinlik: () => undefined, i18n: () => ({ scan: { landError: 'kara' } }), lang: 'tr',
            fetchBathymetrySnap: async (a, b, d) => { sayac.derinlik++; const v = derinlik(+a, +b, true); if (v === 'HATA') { d.hata = 'zaman aşımı'; return null; } return v; },
        };
        const calistir = (kod, ek) => new Function(...Object.keys(bagim), ...Object.keys(ek), kod)(...Object.values(bagim), ...Object.values(ek));
        return {
            sayac,
            hucreKaydiGecerli: calistir(ortak + '\nreturn hucreKaydiGecerli;', {}),
            analiz: async (lat, lon) => {
                const ham = derinlik(lat, lon, false), d = ham === null ? null : Math.abs(ham);
                return calistir(`${ortak}\nreturn (async () => {\n${analiz}
                    return { isLand, landReason, derinlik: depthData.avg, rakim: elevationM, snapInfo, marine,
                             gecici: karaGeciciNeden, sig: typeof osmSig === 'undefined' ? false : osmSig }; })()`, {
                    lat, lon, gLat: lat.toFixed(2), gLon: lon.toFixed(2), bathymetryRaw: ham,
                    depthData: { avg: d, min: d, max: d },
                    marine: await deniz(new URLSearchParams({ latitude: String(lat), longitude: String(lon) })),
                });
            },
            arama: async (lat, lon) => calistir(`${ortak}\nreturn (async () => {\n${arama}
                return { isLand, landReason, derinlik: depthAvg, snapInfo, sig: typeof osmSig === 'undefined' ? false : osmSig }; })()`, {
                latF: lat.toFixed(4), lonF: lon.toFixed(4), bathymetryRaw: derinlik(lat, lon, false),
                marine: await deniz(new URLSearchParams({ latitude: String(lat), longitude: String(lon) })),
            }),
        };
    };
}
module.exports = { kararKur };

/** Sahte deniz servisi: dalga(lat, lon) → yükseklik ya da null. */
const servis = (dalga) => (p) => {
    const la = p.get('latitude').split(',').map(Number), lo = p.get('longitude').split(',').map(Number);
    const r = la.map((a, i) => ({ latitude: a, longitude: lo[i], hourly: { wave_height: Array(48).fill(dalga(a, lo[i])) } }));
    return r.length > 1 ? r : r[0];
};
const dalgali = servis(() => 0.3);
const [BILDIRILEN, IZMIT, KARA] = [[38.2647, 26.2848], [40.755, 29.9], [36.68, 28.055]];

async function calis() {
    const kur = kararKur();
    console.log('\nKıyı verisi');
    for (const [ad, a, o, b] of [
        ['Çeşme, bildirilen nokta', ...BILDIRILEN, true], ['Marmaris, koy', 36.7849, 28.0485, true], ['İzmit Körfezi içi', ...IZMIT, true],
        ['İskenderun kıyısı', 36.6825, 36.1985, true], ['Kekova', 36.195, 29.855, true], ['Ölüdeniz lagünü', 36.553, 29.112, true],
        ['Haliç', 41.03, 28.955, true], ['Karadeniz açığı', 42.6, 35, true], ['Girne önü', 35.36, 33.32, true],
        ['Bozburun (kara)', ...KARA, false], ['İzmir Alsancak (kara)', 38.435, 27.14, false], ['Ankara', 39.92, 32.85, false],
        ['Edirne', 41.68, 26.56, false], ['Manyas Gölü (göl → kara)', 40.19, 27.97, false], ['Midilli içi', 39.2, 26.3, false],
        ['kapsam dışı (Van)', 38.6, 43, null], ['bozuk koordinat', NaN, 30, null],
    ]) bak(ad, gercek.denizMi(a, o) === b, gercek.denizMi(a, o));
    bak('arada kara: Çeşme yarımadası', gercek.aradakiKaraM(38.40, 26.45, 38.20, 26.45) > 3000);
    bak('arada kara yok: İzmit Körfezi', gercek.aradakiKaraM(40.755, 29.9, 40.735, 29.85) === 0);

    console.log('\nAnaliz kararı');
    {
        let r = await kur({ derinlik: () => -12, deniz: dalgali }).analiz(...BILDIRILEN);
        bak('deniz, derinlik var: eskisi gibi', !r.isLand && r.derinlik === 12 && !r.snapInfo && !r.sig, r);

        r = await kur({ derinlik: (a) => a < 38.264 ? -0.5 : 0.7, deniz: dalgali }).analiz(...BILDIRILEN);
        bak('harita kara diyor, yakında deniz var: kaydırılır', !r.isLand && r.derinlik === 0.5 && r.snapInfo && !r.gecici, r);

        let k = kur({ derinlik: (_a, _o, arama) => arama ? 'HATA' : 0.7, deniz: dalgali });
        r = await k.analiz(...BILDIRILEN);
        bak('derinlik servisi yanıt vermiyor: deniz, derinlik ve rakım boş', !r.isLand && r.landReason === '' && r.derinlik === null && r.rakim === null && r.sig, r);
        bak('… sonuç saklanmaz, ilk halkadan sonra beklenmez', !!r.gecici && k.sayac.derinlik === 8, { g: r.gecici, n: k.sayac.derinlik });

        r = await kur({ derinlik: () => 0.7, deniz: dalgali }).analiz(...BILDIRILEN);
        bak('yakında derinlik gerçekten yok: deniz, derinlik boş, saklanır', !r.isLand && r.derinlik === null && r.sig && !r.gecici, r);

        r = await kur({ derinlik: (a) => a < 38.264 ? -0.5 : 0.7, deniz: servis(a => a < 38.264 ? null : 0.3) }).analiz(...BILDIRILEN);
        bak('kaydırılan noktanın dalgası yok: kendi dalgası, bulunan derinlik', !r.isLand && r.derinlik === 0.5 && r.marine.latitude === BILDIRILEN[0] && !r.sig, r);

        r = await kur({ derinlik: () => 91, deniz: dalgali }).analiz(...KARA);
        bak('gerçek kara: kara ve rakım', r.isLand && r.landReason === 'CERTAIN_LAND' && r.rakim === 91, r);
        r = await kur({ derinlik: () => 91, deniz: dalgali, denizMi: () => null }).analiz(...BILDIRILEN);
        bak('kıyı verisi yok: eski kural', r.isLand && r.landReason === 'CERTAIN_LAND', r);
    }

    console.log('\nDalga verisi olmayan körfez');
    {
        // Canlıda 2027-01-02'de görülen durum: körfezin ucundaki model hücreleri boş, batısı dolu.
        const korfez = servis((_a, o) => Math.round(o * 24) / 24 < 29.86 ? 0.15 : null);
        let k = kur({ derinlik: () => -2.5, deniz: korfez });
        let r = await k.analiz(...IZMIT);
        bak('İzmit: deniz, dalga yakındaki denizden', !r.isLand && r.derinlik === 2.5 && r.marine.longitude < 29.87, r);
        bak('tek ön istek + tek tam istek', k.sayac.deniz === 2, k.sayac);
        await k.analiz(...IZMIT);
        bak('ikinci kez ön istek yapılmaz', k.sayac.deniz === 3, k.sayac);
        let soruldu = 0;
        r = await kur({ derinlik: () => -2.5, deniz: p => { soruldu++; return soruldu === 1 ? korfez(p) : null; } }).analiz(...IZMIT);
        bak('istek başarısız: kara ama saklanmaz', r.isLand && !!r.gecici, r);
        r = await kur({ derinlik: () => -2.5, deniz: servis(() => null) }).analiz(...IZMIT);
        bak('yakında hiç veri yok: eskisi gibi, uydurulmaz', r.isLand && r.landReason.startsWith('Dalga verisi yok') && !r.gecici, r);
        k = kur({ derinlik: () => 80, deniz: servis(() => null) });
        r = await k.analiz(...KARA);
        bak('karada yakın deniz aranmaz', r.isLand && k.sayac.deniz === 0, k.sayac);
        const adaylar = [];
        const not = (p) => {
            const a = p.get('latitude').split(','), o = p.get('longitude').split(',');
            if (a.length > 1) a.forEach((x, i) => adaylar.push([+x, +o[i]]));
            return servis(() => null)(p);
        };
        await kur({ derinlik: () => -5, deniz: not }).analiz(41.1, 29.06);
        bak('Boğaz: başka denizden veri istenmez', adaylar.every(([a, o]) => a <= 41.2 && gercek.denizMi(a, o)), adaylar);
    }

    console.log('\nTür araması aynı kararı veriyor');
    for (const [ad, n, derinlik, deniz] of [
        ['derinlik servisi yok', BILDIRILEN, (_a, _o, arama) => arama ? 'HATA' : 0.7, dalgali],
        ['kaydırma', BILDIRILEN, (a) => a < 38.264 ? -0.5 : 0.7, dalgali],
        ['dalgasız körfez', IZMIT, () => -2.5, servis((_a, o) => o < 29.87 ? 0.15 : null)],
        ['kara', KARA, () => 91, dalgali],
    ]) {
        const a = await kur({ derinlik, deniz }).analiz(...n), f = await kur({ derinlik, deniz }).arama(...n);
        bak(ad, a.isLand === f.isLand && (a.isLand || a.derinlik === f.derinlik) && a.sig === f.sig, { a, f });
    }

    console.log('\nHücre önbelleği');
    {
        const g = kur({ derinlik: () => -5, deniz: dalgali }).hucreKaydiGecerli;
        const kara = { isLand: true, landReason: 'CERTAIN_LAND', depth: { avg: 9 } };
        bak('kara kaydı denize dokunana gitmez', g(kara, 0.7, true) === false && g(kara, null, true) === false);
        bak('kara kaydı karaya dokunana gider', g(kara, 0.7, false) === true);
        bak('kıyı verisi yoksa eskisi gibi', g(kara, 0.7, null) === true && g(kara, 0.7) === true);
        bak('deniz kaydı aynı derinlikte paylaşılır', g({ isLand: false, depth: { avg: 10 } }, -10.2, true) === true);
    }

    console.log('\nBozuk ya da kapalı veri sunucuyu düşürmez');
    {
        const sor = (klasor, env = {}) => execFileSync(process.execPath, ['-e',
            'const d=require(process.argv[1]);console.log(d.denizMi(38.2647,26.2848), d.durum().hazir)', path.join(klasor, 'denizkara.js')],
            { env: { ...process.env, ...env } }).toString().trim();
        const gec = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-'));
        fs.copyFileSync(path.join(KOK, 'denizkara.js'), path.join(gec, 'denizkara.js'));
        bak('DENIZ_KARA=kapali', sor(KOK, { DENIZ_KARA: 'kapali' }) === 'null false');
        bak('dosya yok', sor(gec) === 'null false');
        fs.writeFileSync(path.join(gec, 'deniz-kara.bin.gz'), fs.readFileSync(path.join(KOK, 'deniz-kara.bin.gz')).subarray(0, 200000));
        bak('yarım dosya', sor(gec) === 'null false');
        fs.rmSync(gec, { recursive: true });
    }
    console.log(hata ? `\n✗ ${hata} denetim geçmedi` : '\n✓ Tüm denetimler geçti');
    process.exit(hata ? 1 : 0);
}
if (require.main === module) calis();
