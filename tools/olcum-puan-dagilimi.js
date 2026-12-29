#!/usr/bin/env node
/**
 * PUAN DAĞILIMI ÖLÇÜMÜ (SALT OKUNUR) — "hep aynı puanı gösteriyor" şikâyeti, 2026-12-29
 * ═══════════════════════════════════════════════════════════════════════════
 * Gerçek bir yılın saatlik hava/deniz verisiyle yayındaki motoru (calculateWeightedDailyScore +
 * calcAvgScore, server.js'ten SÖKÜLÜR) koşturur. Ağa çıkmaz, hiçbir şeyi değiştirmez.
 *
 * Kullanım: node tools/olcum-puan-dagilimi.js <yil.json> <cikti.json> <nokta> <derinlik_m> [yamalar.json]
 *   yil.json : { NOKTA: {lat, lon, bas (epoch sn), wind_u_component_10m:[...], ...} } saatlik, UTC, m/s
 *   yamalar  : [["aranan metin","yeni metin"], ...] aday değişikliği dosyaya dokunmadan ölçmek için
 *   OLCUM_DIP : ROCK | SAND | MUD | SEAGRASS | MIXED (boşsa null)
 *   MERALOJI_SUNCALC : node_modules/suncalc içeren klasör (motor.js ile aynı)
 *
 * Bilinen yaklaşıklıklar: klorofil bölge başına sabit, yağış olasılığı yağıştan, UV güneş
 * yüksekliğinden; görüş 20 km; dip yapısı null (yayında da 14 Eki 2026'dan beri null);
 * uydu su sıcaklığı ve kapalı su dalga tavanı yok.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { fonksiyonSok, sabitSok } = require('./motor.js');
const KOK = path.join(__dirname, '..');
const SunCalc = require(path.join(process.env.MERALOJI_SUNCALC || KOK, 'node_modules', 'suncalc'));
const { SPECIES_DB } = require(path.join(KOK, 'species.js'));

const BOLGE = {
    Bakirkoy: ['MARMARA', 1.5], Erdek: ['MARMARA', 1.0], Sile: ['KARADENİZ', 0.8], Samsun: ['KARADENİZ', 1.0],
    Trabzon: ['KARADENİZ', 0.8], Saros: ['EGE', 0.4], Ayvalik: ['EGE', 0.3], Cesme: ['EGE', 0.15],
    Bodrum: ['EGE', 0.12], Antalya: ['AKDENİZ', 0.1], Mersin: ['AKDENİZ', 0.4],
    // Dip yapısı denemesi (2026-12-29): bilinen kumluk ve kayalık kıyılar
    Pamucak: ['EGE', 0.3], Zeytinkoy: ['EGE', 0.3], Assos: ['EGE', 0.3], Karaburun: ['EGE', 0.2], Datca: ['EGE', 0.12],
    Patara: ['AKDENİZ', 0.12], Side: ['AKDENİZ', 0.12], Kas: ['AKDENİZ', 0.1], Olimpos: ['AKDENİZ', 0.1],
    Karasu: ['KARADENİZ', 1.0], Amasra: ['KARADENİZ', 0.8], SileKaya: ['KARADENİZ', 0.8]
};
// avSinifi() ile aynı eşik: 0,6 altı 'bycatch' (yan av)
const AV_DEGERI = new Function(sabitSok(fs.readFileSync(path.join(KOK, 'server.js'), 'utf8'), 'AV_DEGERI') + '; return AV_DEGERI;')();
const TUZ = { MARMARA: 22, 'KARADENİZ': 18, EGE: 38, 'AKDENİZ': 39 };

function kur(yamalar) {
    let src = fs.readFileSync(path.join(KOK, 'server.js'), 'utf8');
    for (const [a, b] of yamalar) {
        if (!src.includes(a)) throw new Error('yama hedefi yok: ' + a);
        src = src.split(a).join(b);
    }
    const adlar = ['calculateWeightedDailyScore', 'calcAvgScore', 'calculateTempShock', 'estimateThermoclineDepth',
        'calculateActivityWindows', 'calculateClarity', 'estimateCurrent', 'calculatePressureTrend', 'calculateFishScore',
        'calculateMoonlightIntensity', 'getSolunarWindow', 'getTimeOfDay', 'isInHabitat'];
    const parca = new Map(adlar.map(a => [a, fonksiyonSok(src, a)]));
    parca.set('_saatBaglamOnbellek', 'const _saatBaglamOnbellek = new WeakMap();');
    // Eksik bağımlılıklar: gövdelerde geçen ve server.js'te tanımlı olan adlar özyineli toplanır.
    const tanimF = new Set([...src.matchAll(/^function (\w+)\(/gm)].map(m => m[1]));
    const tanimC = new Set([...src.matchAll(/^const (\w+) =/gm)].map(m => m[1]));
    const kuyruk = [...parca.keys()];
    while (kuyruk.length) {
        const govde = parca.get(kuyruk.pop()).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
        for (const w of new Set(govde.match(/\b[A-Za-z_]\w*\b/g))) {
            if (parca.has(w) || w === 'SunCalc' || w === 'SPECIES_DB') continue;
            if (tanimF.has(w)) parca.set(w, fonksiyonSok(src, w));
            else if (tanimC.has(w)) {
                const satir = new RegExp('^const ' + w + ' = ([^{\\[\\n]*);', 'm').exec(src);
                if (satir && !/require\(|process\./.test(satir[1])) parca.set(w, satir[0]);
                else if (!satir) parca.set(w, sabitSok(src, w));
                else continue;
            } else continue;
            kuyruk.push(w);
        }
    }
    const hazar = 'const hazarMi = () => false;';
    const sabit = [...parca].filter(([a, p]) => p.startsWith('const ')).reverse().map(x => x[1]);
    const fonk = [...parca].filter(([a, p]) => !p.startsWith('const ')).map(x => x[1]);
    return new Function('SunCalc', 'SPECIES_DB', 'require', [tanimC.has('hazarMi') || /hazarMi/.test(src) ? hazar : '', ...fonk, ...sabit,
        `return { ${adlar.join(',')} };`].join('\n'))(SunCalc, SPECIES_DB, () => ({}));
}

function kos(veriYolu, nokta, derinlik, yamalar) {
    const M = kur(yamalar);
    const v = JSON.parse(fs.readFileSync(veriYolu, 'utf8'))[nokta];
    const [region, chlorophyll] = BOLGE[nokta];
    const { lat, lon } = v, OFS = 3 * 3600;
    // Yerel gün hizası: dizinin başı UTC 00:00 → yerel 03:00. 21 saat atlayınca yerel 00:00.
    const kes = a => a.slice(21);
    const N = v.wind_u_component_10m.length - 21;
    const t0 = v.bas + 21 * 3600;
    const u = kes(v.wind_u_component_10m), w = kes(v.wind_v_component_10m);
    const cu = kes(v.ocean_u_current), cv = kes(v.ocean_v_current);
    const yag = kes(v.precipitation), bulut = kes(v.cloud_cover);
    const zaman = Array.from({ length: N }, (_, i) => new Date((t0 + i * 3600 + OFS) * 1000).toISOString().slice(0, 16));
    const uv = Array.from({ length: N }, (_, i) => {
        const alt = SunCalc.getPosition(new Date((t0 + i * 3600) * 1000), lat, lon).altitude;
        return alt <= 0 ? 0 : 11 * Math.pow(Math.sin(alt), 1.6) * (1 - 0.6 * bulut[i] / 100);
    });
    const weather = { utc_offset_seconds: OFS, hourly: {
        time: zaman, wind_speed_10m: u.map((x, i) => Math.hypot(x, w[i]) * 3.6),
        wind_direction_10m: u.map((x, i) => (Math.atan2(-x, -w[i]) * 180 / Math.PI + 360) % 360),
        wind_gusts_10m: kes(v.wind_gusts_10m).map(x => x * 3.6), surface_pressure: kes(v.pressure_msl),
        cloud_cover: bulut, precipitation: yag, uv_index: uv, visibility: new Array(N).fill(20000),
        precipitation_probability: yag.map(x => x >= 1 ? 80 : x >= 0.1 ? 50 : 5) } };
    const marine = { latitude: lat, longitude: lon, hourly: {
        time: zaman, wave_height: kes(v.wave_height), wave_period: kes(v.wave_period), wave_direction: kes(v.wave_direction),
        wind_wave_height: kes(v.wind_wave_height), swell_wave_height: kes(v.swell_wave_height),
        swell_wave_period: kes(v.swell_wave_period), sea_surface_temperature: kes(v.sea_surface_temperature),
        sea_level_height_msl: kes(v.sea_level_height_msl), ocean_current_velocity: cu.map((x, i) => Math.hypot(x, cv[i]) * 3.6) } };
    const h = weather.hourly, m = marine.hourly;
    const turler = Object.entries(SPECIES_DB).filter(([, f]) => !f.protected && M.isInHabitat(f, lat, lon, region));
    const gunler = [];
    for (let s = 7 * 24; s + 24 <= N; s += 24) {
        const SAAT = 9, i = s + SAAT;
        const targetDate = new Date((t0 + i * 3600) * 1000);
        const tempShock = M.calculateTempShock(marine, s);
        const wave = m.wave_height[i], windSpeed = h.wind_speed_10m[i], rain = yag[i], tempWater = m.sea_surface_temperature[i];
        const p = {
            tempWater, wave, windSpeed, windDir: h.wind_direction_10m[i], clarity: M.calculateClarity(wave, windSpeed, rain, chlorophyll),
            rain, pressure: 1013, timeMode: 'DAY', solunar: { isMajor: false, isMinor: false }, region, targetDate,
            currentSpeed: M.estimateCurrent(wave, windSpeed, region),
            pressureTrend: M.calculatePressureTrend(h.surface_pressure.slice(i - 24, i + 1)),
            lat, lon, depthAvg: derinlik, salinity: TUZ[region], hour: SAAT, cloudCover: bulut[i], uvIndex: uv[i],
            wavePeriod: m.wave_period[i], swellHeight: m.swell_wave_height[i], oceanCurrent: m.ocean_current_velocity[i] / 3.6,
            tempShock, chlorophyll, thermoclineDepth: M.estimateThermoclineDepth(tempWater, targetDate.getUTCMonth(), region, lat),
            moonlightIntensity: 0, isBoat: false, substrate: process.env.OLCUM_DIP || null, windGust: h.wind_gusts_10m[i], precipProb: 5, visibility: 20000,
            waveDirection: m.wave_direction[i], windWaveHeight: m.wind_wave_height[i], swellPeriod: m.swell_wave_period[i],
            tideFlow: 0, shoreBearing: null, utcOffsetSeconds: OFS, acclimTemp: tempShock.acclimTemp
        };
        const pencere = M.calculateActivityWindows(targetDate, lat, lon, OFS);
        const enIyi = new Map();
        const kayit = turler.map(([key, f]) => {
            const dokum = new Array(24);
            const r = M.calculateWeightedDailyScore(f, key, p, weather, marine, pencere, s, s, 'tr', dokum);
            return { key, f, r, dokum };
        });
        // Mükerrer bilimsel ad: yalnız yüksek puanlı kalır (rotadaki kuralın sade hâli)
        for (const k of kayit) {
            const ad = (k.f.scientificName || k.f.name).toLowerCase().trim();
            if (!enIyi.has(ad) || enIyi.get(ad).r.score < k.r.score) enIyi.set(ad, k);
        }
        const L = [...enIyi.values()];
        const liste = (puan) => L.map(k => ({ key: k.key, score: puan(k), category: k.f.category })).filter(x => x.score > 15).sort((a, b) => b.score - a.score);
        const gunluk = liste(k => k.r.score);
        const hedefMi = x => (AV_DEGERI[x.key] ?? 1) >= 0.6;
        const saatlik = [], birinci = [], hedefSaatlik = [];
        for (let q = 0; q < 24; q++) { const l = liste(k => k.dokum[q].skor); saatlik.push(M.calcAvgScore(l).score); hedefSaatlik.push(M.calcAvgScore(l.filter(hedefMi)).score); birinci.push(l[0] ? l[0].key : null); }
        const katman = k => { const sd = k.dokum.map(d => d.sd); const o = f => +(sd.reduce((t, x) => t + (f(x) || 0), 0) / 24).toFixed(2);
            return [o(x => x.season && x.season.score), o(x => x.temp && x.temp.score), o(x => x.wave && (x.wave.score + x.clarity.score + x.wind.score + 1.5)), o(x => x.activity && x.activity.score), o(x => x.trigger && x.trigger.score)]; };
        gunler.push({
            gun: zaman[s].slice(0, 10), gunluk: M.calcAvgScore(gunluk).score, saatlik, birinci, hedefSaatlik,
            hedefGunluk: M.calcAvgScore(gunluk.filter(hedefMi)).score, hedef1: (gunluk.find(hedefMi) || {}).key || null,
            ilk10: gunluk.slice(0, 10).map(x => [x.key, +x.score.toFixed(1)]),
            tur: Object.fromEntries(L.map(k => [k.key, [+k.r.score.toFixed(1), +k.r.bestHourScore.toFixed(1), ...katman(k)]])),
            hava: [+tempWater.toFixed(1), +Math.max(...h.wind_speed_10m.slice(s, s + 24)).toFixed(0), +Math.max(...m.wave_height.slice(s, s + 24)).toFixed(2), +yag.slice(s, s + 24).reduce((a, b) => a + b, 0).toFixed(1)]
        });
    }
    return gunler;
}

if (require.main === module) {
    const [veri, cikti, nokta, derinlik, yama] = process.argv.slice(2);
    const g = kos(veri, nokta, Number(derinlik), yama ? JSON.parse(fs.readFileSync(yama, 'utf8')) : []);
    fs.writeFileSync(cikti, JSON.stringify(g));
    const o = g.map(x => x.gunluk).sort((a, b) => a - b), q = p => o[Math.floor(p * (o.length - 1))].toFixed(0);
    console.log(`${nokta} ${derinlik} m · ${g.length} gün · günlük puan %5/%50/%95: ${q(.05)}/${q(.5)}/${q(.95)}`);
}
module.exports = { kur, kos };
