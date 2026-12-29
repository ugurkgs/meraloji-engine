// TÜR KAPSAMI DENETİMİ — komşu sular, dağılım sınırı ve 2026-12-29 eklemeleri
// ─────────────────────────────────────────────────────────────────────────────
// Neden var: 29 Aralık 2026'da Limasol ve Kandiye'de listenin tek türe düştüğü,
// Atina'da yalnız Karadeniz'de yaşayan türlerin çıktığı görüldü. İkisi de sessiz
// hataydı; hiçbir denetim "bu noktada kaç tür var" diye sormuyordu.
//
// Kullanım: node tools/kontrol-tur-kapsami.js   (ağ yok, sunucu açılmaz)
const path = require('path');
const { motorKur } = require(path.join(__dirname, 'motor.js'));
const M = motorKur();
const S = M.SPECIES_DB;

let hata = 0;
const ol = (ad, sart) => { console.log(`  ${sart ? '✓' : '✖'} ${ad}`); if (!sart) hata++; };
const liste = (lat, lon, bolge) => Object.keys(S).filter(k => M.isInHabitat(S[k], lat, lon, bolge));

console.log('TÜR KAPSAMI DENETİMİ');

console.log('\n── komşu sular ───────────────────────────────────────────');
const limasol = liste(34.66, 33.05, 'Ege & Doğu Akdeniz');
const kandiye = liste(35.35, 25.13, 'Ege & Doğu Akdeniz');
const atina = liste(37.90, 23.70, 'AÇIK DENİZ');
const varna = liste(43.20, 27.95, 'AÇIK DENİZ');
ol(`Limasol en az 60 tür (${limasol.length})`, limasol.length >= 60);
ol(`Kandiye en az 60 tür (${kandiye.length})`, kandiye.length >= 60);
ol(`Atina en az 60 tür (${atina.length})`, atina.length >= 60);
ol(`Varna en az 30 tür (${varna.length})`, varna.length >= 30);
const yalniz = (d) => Object.keys(S).filter(k => (S[k].regions || []).length === 1 && S[k].regions[0] === d
    && !S[k].isGlobal && !(S[k].habitatBboxes || []).length);
ol('Atina\'da yalnız Karadeniz türü yok', !yalniz('KARADENİZ').some(k => atina.includes(k)));
ol('Varna\'da Karadeniz etiketi olmayan bölgesel tür yok',
    !varna.some(k => (S[k].regions || []).length && !S[k].regions.includes('KARADENİZ') && !S[k].isGlobal));
ol('Limasol\'da yalnız Ege türü yok', !yalniz('EGE').some(k => limasol.includes(k)));

console.log('\n── dağılım sınırı ────────────────────────────────────────');
const sinirli = Object.keys(S).filter(k => S[k].dagilimSiniri);
ol(`sınırlı tür var (${sinirli.length})`, sinirli.length > 0);
ol('alanlar sayı ve bölgeyle birlikte', sinirli.every(k => {
    const d = S[k].dagilimSiniri;
    return Object.keys(d).length > 0 && Object.keys(d).every(a => ['enlemEnCok', 'boylamEnAz'].includes(a)
        && typeof d[a] === 'number') && (S[k].regions || []).length > 0;
}));
const saros = liste(40.50, 26.60, 'EGE'), marmaris = liste(36.80, 28.25, 'EGE');
ol('sokar Marmaris\'te var, Saros\'ta yok', marmaris.includes('sokar') && !saros.includes('sokar'));
const mersin = liste(36.75, 34.65, 'AKDENİZ'), fethiye = liste(36.62, 29.05, 'AKDENİZ');
ol('çizgili kedi balığı Mersin\'de var, Fethiye\'de yok',
    mersin.includes('cizgili_kedi_baligi') && !fethiye.includes('cizgili_kedi_baligi'));

console.log('\n── listeye alınmayan yan av ──────────────────────────────');
// Sahibin kararı (2026-12-29): hedef değilse hiçbir listede çıkmasın. targetClass yetmez,
// o etiketi yalnız PRO'daki "Yalnızca hedef türler" anahtarı okur; ücretsiz liste süzülmez.
const canakkale = liste(40.15, 26.40, 'MARMARA'), trabzon = liste(41.05, 39.70, 'KARADENİZ');
const izmir = liste(38.43, 27.05, 'EGE');
ol('Kedi Balığı ve Dikenli Vatoz hiçbir denizde listelenmiyor', ['kedi_baligi', 'dikenli_vatoz']
    .every(k => S[k] && ![canakkale, trabzon, izmir, mersin, limasol, atina].some(l => l.includes(k))));
ol('kupes listede duruyor', [canakkale, izmir, mersin].every(l => l.includes('kupes')));

console.log('\n── kayıt bütünlüğü (Türkiye türleri) ─────────────────────');
const DENIZ = ['KARADENİZ', 'MARMARA', 'EGE', 'AKDENİZ'];
const tr = Object.keys(S).filter(k => (S[k].regions || []).some(r => DENIZ.includes(r)));
const eksik = [];
for (const k of tr) {
    const f = S[k];
    for (const a of ['name', 'nameEn', 'nameEl', 'nameEs', 'scientificName', 'peakHoursDesc', 'peakHoursDescEs',
        'note', 'noteEn', 'noteEl', 'noteEs', 'legalSize']) if (!f[a]) eksik.push(`${k}.${a}`);
    for (const a of ['bait', 'baitEn', 'baitEl', 'baitEs']) if (!f.advice || !f.advice[a]) eksik.push(`${k}.${a}`);
    if (!(f.tempRange.min < f.tempRange.opt && f.tempRange.opt < f.tempRange.max)) eksik.push(`${k}.tempRange`);
    if (!(f.depth.min <= f.depth.opt && f.depth.opt <= f.depth.max)) eksik.push(`${k}.depth`);
    if (/Consultar detalles|Analizando condiciones/.test(JSON.stringify(f))) eksik.push(`${k}: İspanyolca yer tutucu metin`);
}
ol(`${tr.length} türün alanları tam`, eksik.length === 0);
if (eksik.length) console.log('     ✖ ' + eksik.join(', '));

console.log(hata ? `\n${hata} HATA` : '\nGEÇTİ');
process.exit(hata ? 1 : 0);
