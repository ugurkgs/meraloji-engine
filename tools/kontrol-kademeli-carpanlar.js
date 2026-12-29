#!/usr/bin/env node
/**
 * KADEMELİ ÇARPANLAR + HÜCRE KAYDI DENETİMİ
 * ═══════════════════════════════════════════════════════════════════════════
 * NEDEN VAR: 2026-12-29'a kadar rüzgâr, yağmur ve dalga periyodu çarpanları basamaktı;
 * rüzgâr 25→26 km/sa'te levrek 63→44 düşüyordu. Bu denetim basamağın geri gelmediğini
 * sınar: girdideki küçük adım puanda sıçrama üretmemeli, rüzgâr/yağmur artınca puan ARTMAMALI.
 * Ayrıca hucreKaydiGecerli kararını (yakın noktaya başka noktanın puanı gitmesin) sınar.
 *
 * YÖNTEM: fonksiyonlar server.js'ten motor.js ile SÖKÜLÜR, kopya sınanmaz.
 * Kullanım:  node tools/kontrol-kademeli-carpanlar.js     (çıkış 0 = geçti, 1 = kaldı)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { motorKur, paramUret, fonksiyonSok } = require('./motor.js');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const M = motorKur();
const S = M.SPECIES_DB;
let kaldi = 0;
const ol = (ad, ok, ek = '') => { if (!ok) kaldi++; console.log(`${ok ? '✅' : '🔴'} ${ad}${ek ? ' · ' + ek : ''}`); };

// ── 1) Gerçek motorda süreklilik ──────────────────────────────────────────
const TURLER = ['levrek', 'cipura', 'istavrit', 'karagoz', 'mirmir', 'palamut', 'kalkan', 'mezgit'].filter(k => S[k]);
const ortam = { region: 'EGE', lat: 38.42, lon: 26.6, depthAvg: 12, timeMode: 'DUSK', hour: 19, targetDate: new Date('2026-10-15T16:00:00Z') };
const puan = (k, o) => M.calculateFishScore(S[k], k, paramUret({ ...ortam, ...o })).finalScore;
function tara(ad, alan, bas, son, adim, sinir, sabit = {}, azalan = false) {
    let enBuyuk = 0, nerede = '', artis = 0;
    for (const k of TURLER) {
        let onceki = null;
        for (let x = bas; x <= son + 1e-9; x += adim) {
            const p = puan(k, { ...sabit, [alan]: +x.toFixed(3) });
            if (onceki !== null) {
                const f = Math.abs(p - onceki);
                if (f > enBuyuk) { enBuyuk = f; nerede = `${k} ${alan}=${x.toFixed(2)}`; }
                if (p > onceki + 1e-9) artis = Math.max(artis, p - onceki);
            }
            onceki = p;
        }
    }
    ol(`${ad}: adım ${adim} başına en büyük fark ≤ ${sinir}`, enBuyuk <= sinir, `${enBuyuk.toFixed(2)} (${nerede})`);
    if (azalan) ol(`${ad}: artınca puan artmıyor`, artis < 0.05, `en büyük artış ${artis.toFixed(2)}`);
}
// Rüzgâr 20 km/sa'in altında türün kendi rüzgâr tercihi devrede; "artmıyor" kuralı 20 üstünde aranır.
tara('Rüzgâr', 'windSpeed', 20, 60, 0.5, 4, {}, true);
tara('Yağmur', 'rain', 0, 20, 0.1, 1.5, {}, true);
// Periyotta yalnız ÇARPAN sınanır: türe özgü ölü dalga tetikleyicisinin kendi eşikleri var
// (istavrit 4 sn, 8 sn) ve onlar bu değişikliğin kapsamında değil (ACIK-ISLER 4.25).
for (const dalga of [0.25, 0.4, 0.8]) {
    let enBuyuk = 0, onceki = null;
    for (let sn = 1; sn <= 13; sn += 0.1) {
        const m = M.calculateFishScore(S.levrek, 'levrek', paramUret({ ...ortam, wave: dalga, wavePeriod: +sn.toFixed(1) })).scoreDetails.wavePeriodMult;
        if (onceki !== null) enBuyuk = Math.max(enBuyuk, Math.abs(m - onceki));
        onceki = m;
    }
    ol(`Dalga periyodu çarpanı (${dalga} m): 0,1 sn başına en büyük fark ≤ 0,02`, enBuyuk <= 0.02, enBuyuk.toFixed(3));
}

// ── 2) Eski basamakların orta noktaları korunuyor ─────────────────────────
const f = new Function(['kademeliCarpan', 'ruzgarCarpani', 'yagisCarpani', 'periyotCarpani', 'hucreKaydiGecerli']
    .map(a => fonksiyonSok(src, a)).join('\n') + '\nreturn { ruzgarCarpani, yagisCarpani, periyotCarpani, hucreKaydiGecerli };')();
const yakin = (a, b) => Math.abs(a - b) < 1e-9;
ol('Rüzgâr: ≤20 ×1 · 30 ×0,70 · ≥40 ×0,20', yakin(f.ruzgarCarpani(0), 1) && yakin(f.ruzgarCarpani(20), 1) && yakin(f.ruzgarCarpani(30), 0.7) && yakin(f.ruzgarCarpani(40), 0.2) && yakin(f.ruzgarCarpani(90), 0.2));
ol('Yağmur: ≤1 ×1 · 3,5 ×0,85 · 7,5 ×0,60 · ≥12 ×0,40', yakin(f.yagisCarpani(0), 1) && yakin(f.yagisCarpani(3.5), 0.85) && yakin(f.yagisCarpani(7.5), 0.6) && yakin(f.yagisCarpani(30), 0.4));
ol('Eksik veri (undefined/NaN) puanı bozmuyor', yakin(f.ruzgarCarpani(undefined), 1) && yakin(f.yagisCarpani(NaN), 1));
ol('Periyot: eski dalga eşiğinin altında (≤0,3 m) ceza yok', [1.5, 2.5, 3, 4, 5].every(sn => yakin(f.periyotCarpani(sn, 0.3, false), 1)));
ol('Periyot: 2 sn ve 0,5 m dalgada ×0,85', yakin(f.periyotCarpani(2, 0.5, false), 0.85));

// ── 3) Hücre kaydı kararı ─────────────────────────────────────────────────
const g = f.hucreKaydiGecerli;
const deniz = (avg, ek = {}) => ({ isLand: false, snapInfo: null, depth: { avg }, ...ek });
ol('Aynı derinlik → kayıt kullanılır', g(deniz(10), -10.5) === true);
ol('2,5 m kaydı, 20 m nokta → yeniden hesap', g(deniz(2.5), -20.3) === false);
ol('Derinliksiz kayıt, derinliği bilinen nokta → yeniden hesap', g(deniz(null), -8) === false);
ol('Nokta derinliği alınamadı → kayıt kullanılır', g(deniz(10), null) === true);
ol('Karadan kaydırılmış kayıt, deniz noktası → yeniden hesap', g(deniz(10, { snapInfo: { distanceM: 100 } }), -10) === false);
ol('Kesin kara kaydı, deniz noktası → yeniden hesap', g({ isLand: true, landReason: 'CERTAIN_LAND', depth: { avg: null } }, -5) === false);
ol('Kara noktası → kayıt kullanılır', g(deniz(10), 12) === true);

// ── 3b) Aynı hücrede farklı dip (kumsal / kayalık) ────────────────────────
const dipAyni = (nokta, kutu = true) => new Function('dipKutuda', 'dipBul', fonksiyonSok(src, 'hucreDipiAyni') + '\nreturn hucreDipiAyni;')(() => kutu, () => nokta);
ol('Kum kaydı, kayalık nokta → yeniden hesap', dipAyni('ROCK')(deniz(3, { substrate: 'SAND' }), 36, 30, -3) === false);
ol('Dip aynı ya da ikisi de bilinmiyor → kayıt', dipAyni('SAND')(deniz(3, { substrate: 'SAND' }), 36, 30, -3) && dipAyni(null)(deniz(3), 36, 30, -3));
ol('Yerel veri kutusunun dışı → kayıt', dipAyni('ROCK', false)(deniz(3, { substrate: 'SAND' }), 53, -4, -3) === true);

// ── 4) Rotadaki önbellek dalı gerçekten çalışıyor ─────────────────────────
async function dal() {
    const bas = src.indexOf('        if (cachedData) {\n            const tazeHam');
    let d = 0, son = -1;
    for (let i = src.indexOf('{', bas); i < src.length; i++) {
        if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (d === 0) { son = i + 1; break; } }
    }
    if (bas < 0 || son < 0) { ol('Rotadaki önbellek dalı bulundu', false); return; }
    const AF = Object.getPrototypeOf(async function () { }).constructor;
    const calis = new AF('cachedData', 'lat', 'lon', 'logUser', 'fetchBathymetry', 'hucreKaydiGecerli', 'hucreDipiAyni', '_gonder', 'res', 'console',
        src.slice(bas, son) + "\nreturn 'YENIDEN';");
    const kos = (kayit, ham) => calis(kayit, 36.5, 31.9, 'test',
        async () => { if (ham instanceof Error) throw ham; return ham; }, g, dipAyni(null), v => v, { json: v => v }, { log() { } });
    const kayit = deniz(10, { instant: { fishList: [1] } });
    const ayni = await kos(kayit, -10.4);
    ol('Dal: yakın derinlik → kayıt, derinlik noktanınki', ayni.depth && ayni.depth.avg === 10.4 && ayni.instant === kayit.instant && kayit.depth.avg === 10);
    ol('Dal: farklı derinlik → yeniden hesap', await kos(kayit, -40) === 'YENIDEN');
    ol('Dal: derinlik servisi hata verirse kayıt gider', await kos(kayit, new Error('x')) === kayit);
    ol('Dal: kara kaydına derinlik yazılmaz', await kos({ isLand: true, landReason: 'Dalga verisi yok', depth: { avg: null } }, -5).then(r => r.depth.avg) === null);
}

dal().catch(e => ol('Dal: ' + e.message, false)).then(() => {
console.log(kaldi ? `\n🔴 ${kaldi} denetim kaldı` : '\n✅ hepsi geçti');
process.exit(kaldi ? 1 : 0);
});
