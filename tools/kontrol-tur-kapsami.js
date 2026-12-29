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

console.log('\n── Fas kıyısı ────────────────────────────────────────────');
{
    const { yerelAdEkle, yerelSatir, fasMi, FAS_ADLARI } = require(path.join(__dirname, '..', 'yereladlar.js'));
    const D = 'AÇIK DENİZ';
    const tanca = liste(35.82, -5.80, D), kazablanka = liste(33.63, -7.65, D), agadir = liste(30.40, -9.65, D), dahla = liste(23.70, -16.0, D);
    ol(`Tanca, Kazablanka, Agadir en az 70 tür (${tanca.length}, ${kazablanka.length}, ${agadir.length})`,
        [tanca, kazablanka, agadir].every(l => l.length >= 70));
    ol(`Dahla en az 60 tür (${dahla.length})`, dahla.length >= 60);
    const ma = Object.keys(S).filter(k => k.startsWith('ma_'));
    ol(`${ma.length} Fas kaydında Türkiye'nin yasal boyu yok`, ma.length === 18 && ma.every(k => !S[k].legalSize && !S[k].legalSizeEn));
    const disari = { Izmir: izmir, Atina: atina, Malaga: liste(36.65, -4.40, D), Tarifa: liste(36.0, -5.65, D), Oran: liste(35.75, -0.70, D), LasPalmas: liste(28.10, -15.35, D) };
    ol('Fas kayıtları Fas dışında çıkmıyor', Object.values(disari).every(l => !l.some(k => k.startsWith('ma_'))));
    ol('hiçbir noktada aynı tür iki kez yok', [tanca, kazablanka, agadir, dahla].every(l => {
        const b = l.filter(k => !S[k].gozlemTuru).map(k => S[k].scientificName); return new Set(b).size === b.length;
    }));
    ol('kefal ve kupes Türkiye\'de duruyor', izmir.includes('kefal') && izmir.includes('kupes'));
    ol('yerel adlar bilinen türlere bağlı', Object.keys(FAS_ADLARI).every(b => Object.values(S).some(s => s.scientificName === b)));
    ol('yerel satır en çok 31 karakter', Object.keys(FAS_ADLARI).every(b => yerelSatir(b).length <= 31));
    ol('Tarifa, Kanarya, Oran yerel ad kutusunun dışında', !fasMi(36.0, -5.65) && !fasMi(28.3, -13.8) && !fasMi(35.75, -0.7));
    const bul = k => S[k] && S[k].scientificName;
    const ham = { forecast: [{ fishList: [{ key: 'ma_kupes', score: 1 }] }], instant: { fishList: [{ key: 'med_gilt_head', scientificName: 'Sparus aurata' }] } };
    const once = JSON.stringify(ham), c = yerelAdEkle(ham, '33.6300', '-7.6500', bul);
    ol('yerel ad eklenir, önbellek nesnesi değişmez', c.forecast[0].fishList[0].scientificName === 'Boops boops · Bogue, Bokka'
        && c.instant.fishList[0].scientificName.includes('Dorade') && JSON.stringify(ham) === once);
    ol('Türkiye yanıtına dokunulmaz', yerelAdEkle(ham, '38.4', '26.9', bul) === ham);
    ol('listesi olmayan yanıt çökmez', !!yerelAdEkle({ isLand: true, forecast: null, instant: null }, '33.63', '-7.65', bul));
}

console.log('\n── Yunanistan kıyısı ─────────────────────────────────────');
{
    const B = 'Batı/Orta Akdeniz', O = 'AÇIK DENİZ', D = 'Ege & Doğu Akdeniz';
    const korfu = liste(39.63, 19.95, B), selanik = liste(40.50, 22.88, O), patras = liste(38.27, 21.72, O);
    const kavala = liste(40.90, 24.42, 'EGE'), girit = liste(35.35, 25.13, D);
    const yunan = { korfu, selanik, patras, kavala, girit };
    ol(`Korfu en az 95 tür (${korfu.length})`, korfu.length >= 95);
    ol('Korfu\'da kefal, kupes, izmarit, melanur, istavrit, zargana var',
        ['kefal', 'kupes', 'izmarit', 'melanur', 'istavrit', 'zargana'].every(k => korfu.includes(k)));
    ol('çıplak akya 20-25 D arasında da var', [selanik, patras, kavala].every(l => l.includes('med_leerfish')));
    ol('istrongiloz, thrapsalo ve vlahos Yunan sularında var',
        Object.values(yunan).every(l => ['gr_marida', 'gr_thrapsalo', 'gr_vlahos'].every(k => l.includes(k))));
    ol('Yunan sularında aynı tür iki kez yok', Object.values(yunan).every(l => {
        const b = l.filter(k => !S[k].protected).map(k => S[k].scientificName); return new Set(b).size === b.length;
    }));
    const disari = { izmir, canakkale, mersin, saros, marmaris, limasol, varna,
        gokceada: liste(40.20, 25.70, 'EGE'), cesme: liste(38.32, 26.25, 'EGE'), datca: liste(36.68, 27.35, 'EGE'),
        otranto: liste(40.15, 18.52, B), malaga: liste(36.65, -4.40, B), avlonya: liste(40.44, 19.45, B) };
    ol('Yunan kayıtları Türkiye\'de ve komşularda çıkmıyor', Object.values(disari).every(l => !l.some(k => k.startsWith('gr_'))));
    ol('orfoz Türkiye\'de korunan tür olarak duruyor', S.orfoz.protected === true && !S.gr_orfoz.protected);
    ol('ek kutulu türler Batı Akdeniz\'e yayılmıyor', Object.keys(S).filter(k => S[k].ekKutular)
        .every(k => !disari.otranto.includes(k) && !disari.malaga.includes(k) && !disari.avlonya.includes(k)));
    ol('ek kutulu Türkiye türleri Türkiye\'de duruyor', ['kefal', 'kupes', 'izmarit'].every(k => izmir.includes(k) && mersin.includes(k)));
    ol('lokum Yunan anakarasında yok, Rodos ve Türkiye\'de var', ![korfu, selanik, patras, kavala, girit].some(l => l.includes('lokum'))
        && [liste(36.46, 28.20, 'EGE'), izmir, mersin, disari.gokceada].every(l => l.includes('lokum')));
    const gr = Object.keys(S).filter(k => k.startsWith('gr_'));
    ol(`${gr.length} Yunan kaydının dört dili tam`, gr.length === 5 && gr.every(k => ['name', 'nameEn', 'nameEl', 'nameEs', 'note',
        'noteEn', 'noteEl', 'noteEs', 'peakHoursDesc', 'peakHoursDescEn', 'peakHoursDescEl', 'peakHoursDescEs'].every(a => S[k][a])));
}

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
