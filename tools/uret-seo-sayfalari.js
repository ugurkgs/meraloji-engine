'use strict';
/**
 * SEO SAYFA ÜRETİCİSİ — balık türü sayfaları + robots.txt + sitemap.xml
 *
 * NEDEN ÜRETİLİYOR, ELLE YAZILMIYOR: içerik species.js'ten geliyor. Tür verisi
 * değişince sayfalar da değişmeli; elle yazılan sayfalar ilk güncellemede
 * gerçekle uyumsuz hâle gelir ve yanlış bilgi yayınlamış oluruz.
 *
 * NEDEN HER TÜR DEĞİL: sayfa ancak arkasında gerçek veri varsa değerlidir.
 * İçeriği zayıf yüzlerce sayfa Google'da "doorway page" sayılır ve SİTENİN
 * TAMAMINI aşağı çeker. Eşik: not + yem + rapala + takım + bilimsel ad + bölge.
 *
 * ŞABLON TUZAĞI: sayfalar birbirinin kopyası görünürse yine ceza yer. Bu
 * yüzden metinler veriye göre DALLANIYOR — mevsim, derinlik, ay fazı, bölge
 * sayısı ve yumurtlama dönemi farklı cümleler üretiyor.
 *
 * [2026-12-28] Tıklama oranı düzenlemesi (sahip onaylı):
 *  - title "{Tür} Ne Zaman, Hangi Yemle Tutulur?", description soru değil cevap
 *  - H1 altında kısa cevap + Google Play bağlantısı (utm kaynak etiketiyle)
 *  - "Hangi aylarda tutulur?" — 12 aylık takvim varsa aylar, yoksa mevsimin ayları
 *    (ve bunun ay ay ölçüm olmadığı notu); ham katsayı/puan GÖSTERİLMEZ
 *  - yasal boy dört sınıf: sayı / yok / önerilen / avı yasak (6/2 Tebliğ Çizelge 1)
 *  - mevsim çubukları sayısız, üç kademe (az / orta / yüksek)
 *  - lastmod yalnız içeriği değişen sayfada bugünün tarihi
 *  - YENİ sayfalar: özel adres (SLUG_OZEL) + yem/derinlik/mevsim verisi şartı;
 *    MEVCUT sayfaların adresine dokunulmaz (diskteki dosya adı esastır)
 *
 * Kullanım: node tools/uret-seo-sayfalari.js
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const KOK = path.join(__dirname, '..');
const PUB = path.join(KOK, 'public');
const CIK = path.join(PUB, 'balik');
const SITE = 'https://meraloji.com';
const S = require(path.join(KOK, 'species.js')).SPECIES_DB;

// ── yardımcılar ─────────────────────────────────────────────────────────────
const kacir = (t) => String(t == null ? '' : t)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Anahtar zaten ASCII ve URL güvenli (levrek, isparoz...). İsimden slug
// üretmek daha "güzel" olurdu ama isim değişince URL kırılır ve biriken SEO
// değeri sıfırlanır. Anahtar stabil olan taraf.
const slug = (k) => String(k).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Henüz yayında OLMAYAN türler için okunur adres. Yayındaki bir sayfanın adresi
// buradan DEĞİŞMEZ: dosya diskte varsa eski adres kullanılır (bkz. adres()).
const SLUG_OZEL = { med_leerfish: 'akya-ciplak' };
const adres = (k) => fs.existsSync(path.join(CIK, slug(k) + '.html')) ? slug(k) : (SLUG_OZEL[k] || slug(k));

// Google Play bağlantısı — hangi sayfadan geldiğini Play Console'da görmek için.
const PLAY = (kampanya) => 'https://play.google.com/store/apps/details?id=com.meraloji.fish' +
    '&amp;referrer=utm_source%3Dmeraloji.com%26utm_medium%3Dweb%26utm_campaign%3D' + encodeURIComponent(kampanya);

const MEVSIM = { winter: 'Kış', spring: 'İlkbahar', summer: 'Yaz', autumn: 'Sonbahar' };
// Türkçe ek uyumu: "kışdır" değil "kıştır" (ş sert ünsüz → -tır).
const MEVSIM_DIR = { winter: 'kıştır', spring: 'ilkbahardır', summer: 'yazdır', autumn: 'sonbahardır' };
const MEVSIM_DA = { winter: 'kışın', spring: 'ilkbaharda', summer: 'yazın', autumn: 'sonbaharda' };
const MEVSIM_AY = { winter: [11, 0, 1], spring: [2, 3, 4], summer: [5, 6, 7], autumn: [8, 9, 10] };
const MEVSIM_TAKVIM = ['spring', 'summer', 'autumn', 'winter'];
const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
    'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const BOLGE = { MARMARA: 'Marmara', EGE: 'Ege', 'AKDENİZ': 'Akdeniz', 'KARADENİZ': 'Karadeniz' };
const KATEGORI = {
    KUM_TABAN: 'kumluk tabanda yaşayan', KAYALIK: 'kayalık zeminde yaşayan',
    PELAJIK_AVCI: 'açık suda avlanan yırtıcı', PELAJIK: 'açık suda yaşayan',
    'SÜRÜ': 'sürü hâlinde dolaşan', DIP: 'dip balığı', DIP_KIYI: 'kıyıya yakın dipte yaşayan',
    DIP_DERIN: 'derin dipte yaşayan', KIYI: 'kıyı balığı', KIYI_AVCI: 'kıyıda avlanan yırtıcı',
    'DERİN': 'derin suda yaşayan', LAGUN: 'lagün ve haliçlerde yaşayan', AVCI: 'yırtıcı',
    KAFADANBACAKLI: 'kafadanbacaklı', KALAMAR: 'kafadanbacaklı', KUMSAL: 'kumsal balığı',
    'İSTİLACI': 'istilacı', KORUMA: 'koruma altındaki', 'TİCARİ': 'ticari değeri yüksek',
};

// Tür anahtarı (species.js'teki kayıt nesnesinden). Yardımcılar yalnız s alıyor.
const ANAHTAR = new Map(Object.entries(S).map(([k, s]) => [s, k]));

// Sayfada 12 aylık takvim yerine eski mevsim verisi kullanılacak türler.
// 28 Ara 2026: çinekop ve uskumru burada geçici duruyordu; takvimleri motorda
// Eylül-Kasım zirvesine düzeltilince çıkarıldı. Takvimi şüpheli yeni bir tür
// olursa buraya eklenir (motordaki takvime dokunulmaz).
const TAKVIM_KULLANMA = new Set([]);

/** 12 aylık etkinlik takvimi geçerliyse dizi, değilse null. */
function aylikTakvim(s) {
    if (TAKVIM_KULLANMA.has(ANAHTAR.get(s))) return null;
    const ma = s.monthlyActivity;
    return (Array.isArray(ma) && ma.length === 12 && ma.every(v => isFinite(Number(v)))) ? ma.map(Number) : null;
}

// 12 aylık takvimi olan türde motor seasons'ı DEĞİL takvimi kullanır
// (monthlyActivity önceliklidir). Sayfa da aynı kaynaktan konuşsun: mevsim
// değeri = o mevsimin üç ayının ortalaması. Yoksa "Haziran–Eylül" diyen kısa
// cevabın altında "en verimli dönemi sonbahar" yazar.
function mevsimSirali(s) {
    const t = aylikTakvim(s);
    const m = s.seasons || {};
    return Object.entries(MEVSIM)
        .map(([k, ad]) => ({
            k, ad,
            p: t ? MEVSIM_AY[k].reduce((a, i) => a + t[i], 0) / 3 : (Number(m[k]) || 0),
        }))
        .sort((a, b) => b.p - a.p);
}

/** Ay listesini takvim sırasıyla, yıl dönümünü de bitişik sayarak aralıklara böler. */
function ayAraliklari(aylar) {
    const var_ = new Set(aylar);
    if (var_.size === 12) return ['yıl boyu'];
    // Başlangıç: kendisinden önceki ay listede olmayan ay.
    const bas = [...var_].filter(m => !var_.has((m + 11) % 12)).sort((a, b) => a - b);
    return bas.map(b => {
        let son = b;
        while (var_.has((son + 1) % 12) && ((son + 1) % 12) !== b) son = (son + 1) % 12;
        return son === b ? AY[b] : `${AY[b]}–${AY[son]}`;
    });
}

/**
 * "Hangi aylarda tutulur?" — YALNIZ mevcut veriden.
 *  - 12 aylık etkinlik takvimi varsa: zirvenin %85'ine ulaşan aylar.
 *  - Yoksa: en verimli mevsim(ler)in ayları + "ay ay ölçüm değildir" notu.
 * Hiçbir yerde katsayı/puan yazılmaz. "Yalnız bu aylarda" anlamı çıkmasın diye
 * "diğer aylarda da tutulabilir" cümlesi hep eklenir.
 * Dönüş: { metin, not, yer (cümle içi zaman ifadesi: "Ağustos–Aralık aylarında") }
 */
function aylar(s) {
    const v = aylikTakvim(s);
    if (v) {
        const enB = Math.max(...v), enK = Math.min(...v);
        if (enB - enK < 0.25) return {
            metin: 'Belirgin bir mevsim farkı göstermez; yıl boyu tutulabilir.',
            not: 'Türün aylık etkinlik takvimine göredir.', yer: 'yıl boyu',
        };
        const ar = ayAraliklari(v.map((x, i) => x >= enB * 0.85 ? i : -1).filter(i => i >= 0));
        const liste = ar.join(' ve ');
        return {
            metin: `En verimli aylar ${liste}. Diğer aylarda da tutulabilir.`,
            not: 'Türün aylık etkinlik takvimine göredir.',
            yer: `${liste} aylarında`,
        };
    }
    const ms = mevsimSirali(s);
    if (!ms[0].p) return null;
    if (ms[0].p - ms[3].p < 0.25) return {
        metin: 'Belirgin bir mevsim farkı göstermez; yıl boyu tutulabilir.',
        not: 'Mevsim bilgisine göredir, ay ay ölçüm değildir.', yer: 'yıl boyu',
    };
    // Zirveye çok yakın ikinci mevsim de "en verimli" sayılır (en fazla iki).
    const enler = ms.filter(m => ms[0].p - m.p <= 0.05).slice(0, 2)
        .sort((a, b) => MEVSIM_TAKVIM.indexOf(a.k) - MEVSIM_TAKVIM.indexOf(b.k));
    const adlar = enler.map(m => m.ad.toLocaleLowerCase('tr'));
    const ar = ayAraliklari(enler.flatMap(m => MEVSIM_AY[m.k])).join(', ');
    const yer = enler.length === 1 ? MEVSIM_DA[enler[0].k]
        : `${adlar[0]} ve ${MEVSIM_DA[enler[1].k]}`;
    return {
        metin: `En verimli dönem ${adlar.join(' ve ')} (${ar}). Diğer aylarda da tutulabilir.`,
        not: 'Mevsim bilgisine göredir, ay ay ölçüm değildir.',
        yer,
    };
}

// Motorun saat sınıfı (peakHours) ile yazılı saat notu (peakHoursDesc) çelişen
// türler: motor "gece" derken not "gündüz" diyor (uskumruda tersi). Hangisinin
// doğru olduğu netleşene kadar bu sayfalarda saat cevabı ÜRETİLMEZ.
const SAAT_CELISKI = new Set(['hamsi', 'sardalya', 'papalina', 'caca', 'uskumru']);
const SAAT_CUMLE = {
    DAY: 'en çok gündüz tutulur.',
    NIGHT: 'en çok gece tutulur.',
    DAWN_DUSK: 'en çok sabah gün doğarken ve akşam gün batarken tutulur.',
    CREPUSCULAR: 'en çok sabah gün doğarken ve akşam gün batarken tutulur.',
    ALL: 'gündüz de gece de tutulabilir.',
};

/**
 * "Hangi saatlerde tutulur?" — YALNIZ mevcut veriden: peakHours sınıfı + saat notu.
 * Notta saat aralığı varsa (ör. eşkina 22:00 - 03:00) olduğu gibi geçer; yoksa
 * saat UYDURULMAZ, günün dilimi söylenir.
 */
function saatler(s) {
    if (SAAT_CELISKI.has(ANAHTAR.get(s))) return null;
    const not = String(s.peakHoursDesc || '').trim();
    // Not "gündüz ve gece" diyorsa (kalkan) tek dilim yazmak notla çelişir.
    const sinif = /^gündüz ve gece/i.test(not) ? 'ALL' : s.peakHours;
    if (!SAAT_CUMLE[sinif] || !not) return null;
    const c = [`${s.name} ${SAAT_CUMLE[sinif]}`];
    // Tek kelimelik notlar ("Gündüz", "Sabah-Akşam") cümleyi tekrarlar, eklenmez.
    if (!/^(gündüz|gece|alacakaranlık|sabah\s*[-/]\s*akşam)$/i.test(not)) {
        // "Gündüz, kumlu dip" → "kumlu dip": dilim zaten ilk cümlede söylendi.
        const kisa = not.replace(sinif === 'DAY' ? /^gündüz[,;]\s*/i : sinif === 'NIGHT' ? /^gece,\s*/i : /^$/, '')
            .replace(/İkindi/g, 'ikindi').replace(/Öğlen/g, 'öğlen');
        c.push(`Ayrıntı: ${kisa.charAt(0).toLocaleLowerCase('tr')}${kisa.slice(1)}.`);
    }
    if (ayFazi(s)) c.push(ayFazi(s));
    return c.join(' ');
}

/** Mevsim çubuğu kademesi — ham katsayı yerine üç kelime. */
function kademe(p) {
    if (p >= 0.7) return { ad: 'yüksek', c: 'k3' };
    if (p >= 0.4) return { ad: 'orta', c: 'k2' };
    return { ad: 'az', c: 'k1' };
}

/** İlk iki yem, küçük harf, parantez açıklamaları atılmış: "karides parçası, tavuk göğsü". */
function yemler(s, n = 2) {
    const b = (s.advice || {}).bait;
    if (!b || /^\s*-\s*$/.test(b)) return null;
    const l = String(b).split(',').map(x => x.replace(/\([^)]*\)/g, '').trim()).filter(Boolean)
        .map(x => x.toLocaleLowerCase('tr'));
    return l.length ? l.slice(0, n).join(', ') : null;
}

// ── Resmî alt boylar ───────────────────────────────────────────────────────
// 6/2 Numaralı Amatör Amaçlı Su Ürünleri Avcılığı Tebliği (2024/21, RG 11.08.2024
// 32629) Çizelge 7 + 2025/12 (RG 16.04.2025) + 2026/26 (RG 16.09.2026 33372)
// değişiklikleri. 28 Ara 2026'da Resmî Gazete görüntülerinden okundu.
// Sitede "yasal boy" YALNIZ buradan yazılır. species.js'teki boy değerleri sahip
// onayı bekliyor; burada olmayan türün boyu "yasal" diye yazılmaz.
// Çizelge 7'nin son satırı: "Diğer türler — Yok" (amatör avda alt boy yok).
//   boy: en az boy/ağırlık · ek: adet sınırı ve zaman yasağı (tebliğdeki gibi)
const TEBLIG = {
    levrek: { boy: '25 cm' },
    lufer: { boy: '18 cm' },
    cinekop: { boy: '18 cm', not: 'Çinekop lüferin yavrusudur; sınır lüferinkidir.' },
    eskina: { boy: '35 cm', ek: 'günde en fazla 3 adet' },
    minekop: { boy: '45 cm' },
    cipura: { boy: '20 cm' },
    lidaki: { boy: '20 cm', not: 'Lidaki çipuranın yavrusudur; sınır çipuranınkidir.' },
    karagoz: { boy: '18 cm' },
    ahtapot: { boy: '750 gr', ek: 'günde en fazla 1 adet; 15 Nisan–31 Ekim arası avı yasak' },
    istavrit: { boy: '12 cm' },                     // 2026/26: 13 → 12 cm
    barbun: { boy: '12 cm' },
    kefal: { boy: '30 cm' },                        // has kefal, Mugil cephalus
    akya: { boy: '30 cm', ek: 'günde en fazla 1 adet; 15 Nisan–15 Mayıs arası avı yasak' }, // sarıkuyruk
    sinarit: { boy: '35 cm' },
    lipsoz: { boy: '15 cm' },
    sargoz: { boy: '21 cm' },
    sarikulak: { boy: '30 cm' },
    ceran: { boy: '20 cm' },                        // "Diğer kefaller"
    mavraki: { boy: '20 cm' },                      // "Diğer kefaller"
    granyoz: { boy: '25 cm' },                      // sarıağız
    lambuga: { boy: '50 cm', ek: 'günde en fazla 1 adet; 1 Ocak–14 Ağustos arası avı yasak' },
    uskumru: { boy: '20 cm' },
    kolyoz: { boy: '18 cm' },
    kirlangic: { boy: '18 cm' },
    dil_baligi: { boy: '20 cm', ek: '1 Şubat–14 Mart arası avı yasak' },   // 2026/26
    yazili_orkinos: { boy: '45 cm', ek: 'günde en fazla 2 adet' },
    palamut: { boy: '25 cm', ek: '1 Nisan–14 Ağustos arası avı yasak' },
    mezgit: { boy: '13 cm' },
    mirlan: { boy: '13 cm' },                       // Merlangius merlangus
    kalkan: { boy: '45 cm', ek: 'günde en fazla 1 adet; 15 Nisan–15 Haziran arası avı yasak' },
    tekir: { boy: '12 cm' },
    pisi: { boy: '20 cm' },
    fangri: { boy: '15 cm' },                       // kırma mercan, Pagellus erythrinus
    lahoz: { boy: '50 cm', ek: 'günde en fazla 1 adet; 1 Haziran–31 Ağustos arası avı yasak' },
    med_leerfish: { boy: '40 cm', ek: 'günde en fazla 1 adet; 15 Nisan–15 Mayıs arası avı yasak' },
};
const TEBLIG_KAYNAK = '6/2 Amatör Avcılık Tebliği, Çizelge 7';

/**
 * Yasal boy sınıfı. species.js'te serbest metin; sayfada anlamsız cümle
 * kurulmasın diye ayrıştırılıyor ("Yasal alt boy: Yok. Bu boyun altındaki...").
 *  yasak    → protected ya da "YASAK" (6/2 Tebliğ Çizelge 1: avlanması tamamen yasak)
 *  sayi     → TEBLIG tablosunda var (kisa = boy, tam = boy + adet/zaman yasağı)
 *  onerilen → tebliğde yok, species.js "(Etik)" işaretli: resmî değil, önerilen boy
 *  yok      → tebliğde yok (species.js'te sayı yazsa bile "yasal" denmez)
 * Çinekop: yasal 18 cm (lüfer) + species.js'teki 20 cm "önerilen" olarak ayrıca.
 */
function yasal(s) {
    const v = String(s.legalSize == null ? '' : s.legalSize).trim();
    if (s.protected || /^(AVI\s+)?YASAK$/i.test(v)) return { sinif: 'yasak' };
    const bas = (v.match(/^\d+(?:[.,]\d+)?\s*(?:cm|gr|g|kg)\b/i) || [null])[0];
    const r = TEBLIG[ANAHTAR.get(s)];
    if (r) {
        // species.js 'önerilen 20 cm' yazabilir (çinekop) ya da baştaki boy tebliğden büyüktür.
        const yazili = (v.match(/önerilen\s+(\d+(?:[.,]\d+)?\s*cm)/i) || [])[1];
        const oneri = yazili || ((bas && parseFloat(bas) > parseFloat(r.boy)) ? bas : null);
        return {
            sinif: 'sayi', kisa: r.boy, oneri, not: r.not || null,
            tam: r.ek ? `${r.boy} (${r.ek})` : r.boy,
            agirlik: /gr|kg|\bg\b/.test(r.boy),
        };
    }
    if (bas && /\((Etik|önerilen)\)/i.test(v)) return { sinif: 'onerilen', kisa: bas };
    return { sinif: 'yok' };
}
const YASAL_YOK = 'Amatör avcılık tebliğinde (6/2, Çizelge 7) bu tür için alt boy belirlenmemiş; güncel tebliği kontrol edin.';
const BIRAK = (yl) => yl.agirlik ? 'Bu ağırlığın altındakiler suya geri bırakılmalıdır.' : 'Bu boyun altındaki balıklar suya geri bırakılmalıdır.';
const YASAK_METIN = (ad) => `${ad} avı tamamen yasaktır (6/2 Numaralı Amatör Amaçlı Su Ürünleri Avcılığı Tebliği, Çizelge 1). Yakalanırsa zarar vermeden suya bırakılmalıdır.`;

/** Yavru evre türleri (çinekop, lidaki): boy uyarısı sayfanın en üstünde. */
function ustUyari(s) {
    const y = yasal(s);
    if (y.sinif !== 'sayi' || !/\(juv\.\)/.test(s.scientificName || '')) return null;
    return `${s.name} için yasal alt boy ${y.kisa}. Bu boyun altındaki balığı tutmak yasaktır; tutulursa canlı olarak suya bırakılır.` +
        (y.not ? ` ${y.not}` : '') + (y.oneri ? ` Önerilen alt boy: ${y.oneri}.` : '');
}

/** Derinliğe göre erişim cümlesi — kıyıdan mı, tekneyle mi? */
function erisim(s) {
    const d = s.depth || {};
    const opt = Number(d.opt);
    if (!isFinite(opt)) return null;
    if (opt <= 8) return 'Kıyıdan, iskeleden veya sığ sudan ulaşılabilir bir tür.';
    if (opt <= 25) return 'Kıyıdan uzun atışla ya da küçük tekneyle ulaşılabilir derinlikte bulunur.';
    if (opt <= 60) return 'Genellikle tekne gerektirir; kıyıdan tesadüfen yakalanır.';
    return 'Derin su balığıdır, kıyıdan avlanması pratikte mümkün değildir.';
}
function derinlikCumle(s) {
    const d = s.depth || {};
    if (!isFinite(Number(d.opt))) return null;
    return `Genellikle ${d.min}–${d.max} metre arasında, en çok ${d.opt} metre civarında bulunur.`;
}

/** Ay fazı tercihi — gece avında gerçekten işe yarayan bilgi. */
function ayFazi(s) {
    if (s.moonPref === 'dark') return 'Karanlık gecelerde, yeni ay çevresinde daha aktif olur.';
    if (s.moonPref === 'full') return 'Dolunay çevresinde, aydınlık gecelerde daha aktiftir.';
    return null;
}

/** Yumurtlama dönemi. Bunu yazmak SEO değil, sorumluluk meselesi. */
function yumurtlama(s) {
    const sb = s.spawningBonus;
    if (!sb || typeof sb !== 'object') return null;
    const a = new Set();
    for (const v of Object.values(sb)) if (v && Array.isArray(v.months)) v.months.forEach(m => a.add(m));
    if (!a.size) return null;
    const liste = [...a].sort((x, y) => x - y).map(m => AY[m] || '').filter(Boolean);
    return liste.length ? liste.join(', ') : null;
}

function sicaklik(s) {
    const t = s.tempRange || {};
    if (!isFinite(Number(t.optMin)) || !isFinite(Number(t.optMax))) return null;
    return `${t.optMin}–${t.optMax} °C`;
}

// ── özet paragraf ───────────────────────────────────────────────────────────
// Her tür için farklı cümle kurulumu. Aynı şablonun tekrarı, arama motoruna
// "bu sayfalar tek bir kalıptan üretilmiş" der ve hepsini birden değersizleştirir.
function ozet(s) {
    const c = [];
    const tur = KATEGORI[s.category] || 'deniz';
    const ms = mevsimSirali(s);
    const en = ms[0], dip = ms[3];

    const bolgeler = (s.regions || []).map(r => BOLGE[r] || r).filter(Boolean);
    if (bolgeler.length >= 4) {
        c.push(`${s.name}, Türkiye'nin dört denizinde de bulunan ${tur} bir türdür.`);
    } else if (bolgeler.length) {
        c.push(`${s.name}, ${bolgeler.join(' ve ')} kıyılarında görülen ${tur} bir türdür.`);
    } else {
        c.push(`${s.name}, ${tur} bir deniz canlısıdır.`);
    }

    // Avı yasak türde "en verimli dönem" cümlesi kurulmaz.
    if (yasal(s).sinif !== 'yasak') {
        // Mevsim farkı belirginse söyle; değilse "yıl boyu" de. Zayıf farkı
        // güçlüymüş gibi anlatmak, kullanıcıyı boş bir sezona göndermek olur.
        if (en.p - dip.p >= 0.25) {
            c.push(`En verimli dönemi ${en.ad.toLocaleLowerCase('tr')}, en durgun dönemi ise ${MEVSIM_DIR[dip.k]}.`);
        } else if (en.p > 0) {
            c.push('Yıl boyunca avlanabilir; mevsimler arasında belirgin bir fark göstermez.');
        }
    }

    const e = erisim(s);
    if (e) c.push(e);

    const sc = sicaklik(s);
    if (sc) c.push(`Su sıcaklığı ${sc} aralığındayken en aktif hâlindedir.`);

    return c.join(' ');
}

/** H1'in hemen altındaki 2-3 cümlelik cevap: ne zaman, hangi yem, kaç metre. */
function kisaCevap(s) {
    if (yasal(s).sinif === 'yasak') return YASAK_METIN(s.name);
    const c = [];
    const a = aylar(s);
    if (a) c.push(a.yer === 'yıl boyu' ? `${s.name} yıl boyu tutulabilir.` : `${s.name} en çok ${a.yer} tutulur.`);
    const y = yemler(s);
    if (y) c.push(`En çok kullanılan yemler: ${y}.`);
    const d = derinlikCumle(s);
    if (d) c.push(d);
    return c.join(' ');
}

// ── SSS ─────────────────────────────────────────────────────────────────────
// Sorular gerçek balıkçının Google'a yazdığı biçimde. Görünen metin ve FAQPage
// yapısal verisi AYNI diziden üretilir; ikisi birebir aynı kalır.
function sss(s) {
    const q = [];
    const ms = mevsimSirali(s);
    const a = s.advice || {};
    const yl = yasal(s);
    const saat = saatler(s);

    if (yl.sinif === 'yasak') {
        q.push({ s: `${s.name} avlamak yasak mı?`, c: YASAK_METIN(s.name) });
    } else {
        q.push({
            s: `${s.name} ne zaman avlanır?`,
            c: `${s.name} için en verimli mevsim ${MEVSIM_DIR[ms[0].k]}.` +
                (!saat && s.peakHoursDesc ? ` Gün içinde en aktif olduğu zaman: ${s.peakHoursDesc}.` : '') +
                (!saat && ayFazi(s) ? ' ' + ayFazi(s) : ''),
        });

        if (saat) q.push({ s: `${s.name} hangi saatlerde tutulur?`, c: saat });

        const ay = aylar(s);
        if (ay) q.push({ s: `${s.name} hangi aylarda tutulur?`, c: `${ay.metin} ${ay.not}` });

        if (a.bait || a.lure) {
            q.push({
                s: `${s.name} hangi yemle tutulur?`,
                c: [a.bait && `Doğal yem olarak ${a.bait} kullanılır.`,
                    a.lure && `Yapay yem tercih edilecekse ${a.lure} işe yarar.`]
                    .filter(Boolean).join(' '),
            });
        }
    }

    const d = s.depth || {};
    if (isFinite(Number(d.opt))) {
        q.push({
            s: `${s.name} kaç metre derinlikte bulunur?`,
            c: `Genellikle ${d.min}–${d.max} metre arasında bulunur, en yoğun olduğu derinlik ${d.opt} metre civarıdır.` +
                (erisim(s) ? ' ' + erisim(s) : ''),
        });
    }

    if (yl.sinif === 'sayi') {
        q.push({
            s: `${s.name} yasal avlanma boyu kaç cm?`,
            c: `${s.name} için yasal alt boy sınırı ${yl.tam}. ${BIRAK(yl)}` +
                (yl.oneri ? ` Önerilen alt boy: ${yl.oneri}.` : '') + ` Kaynak: ${TEBLIG_KAYNAK}.`,
        });
    } else if (yl.sinif === 'onerilen') {
        q.push({
            s: `${s.name} yasal avlanma boyu kaç cm?`,
            c: `Önerilen alt boy: ${yl.kisa}. ${YASAL_YOK}`,
        });
    } else if (yl.sinif === 'yok') {
        q.push({ s: `${s.name} yasal avlanma boyu kaç cm?`, c: YASAL_YOK });
    }

    const y = yumurtlama(s);
    if (y) {
        q.push({
            s: `${s.name} ne zaman yumurta döker?`,
            c: `${s.name} genellikle ${y} aylarında yumurtlar. Bu dönemde stoklara baskı yapmamak için avı sınırlamak, türün sürekliliği açısından önemlidir.`,
        });
    }

    return q;
}

// ── title / description ─────────────────────────────────────────────────────
// Google title'ı ~60 karakterde keser; " | Meraloji" ekiyle birlikte 60'ı
// aşmayan en zengin biçim seçilir. Tür adı (ikinci ad dahil) hiç kısaltılmaz.
const EK = ' | Meraloji';
function baslikKur(s) {
    const ad = s.name;
    const adaylar = yasal(s).sinif === 'yasak'
        ? [`${ad} Avı Yasak mı?`, `${ad}`]
        : [`${ad} Ne Zaman, Hangi Yemle Tutulur?`, `${ad} Ne Zaman Tutulur?`, `${ad} Avı`];
    return adaylar.find(b => (b + EK).length <= 60) || adaylar[adaylar.length - 1];
}

// Cümle sınırında kesmek, kelimenin ortasında kesmekten iyidir.
const kes = (t, n) => {
    if (t.length <= n) return t;
    const kisa = t.slice(0, n);
    const nokta = kisa.lastIndexOf('. ');
    return nokta > n * 0.55 ? kisa.slice(0, nokta + 1) : kisa.replace(/\s\S*$/, '…');
};

/** Soru sormaz, cevap verir; ~150 karakter. Sığmazsa önce kapanış, sonra yem kısalır. */
function aciklamaKur(s) {
    const ad = s.name;
    const yl = yasal(s);
    if (yl.sinif === 'yasak') {
        return kes(`${ad} avı Türkiye'de tamamen yasaktır. Yakalanırsa zarar vermeden suya bırakılmalıdır. Tür hakkında bilgi ve koruma notu burada.`, 160);
    }
    const a = aylar(s);
    const zaman = a ? (a.yer === 'yıl boyu' ? `${ad} yıl boyu tutulabilir.` : `${ad} en çok ${a.yer} tutulur.`) : null;
    const boy = yl.sinif === 'sayi'
        ? (ustUyari(s) ? `Yasal boy ${yl.kisa}; altı tutulursa suya bırakılır.` : `Yasal boy ${yl.kisa}.`)
        : null;
    const kapanis = 'Derinlik, takım ve saat bilgisi burada.';
    for (const [yemN, kap] of [[2, true], [2, false], [1, true], [1, false], [0, false]]) {
        const y = yemN ? yemler(s, yemN) : null;
        const t = [zaman, y && `Yem: ${y}.`, boy, kap && kapanis].filter(Boolean).join(' ');
        if (t.length <= 160) return t;
    }
    return kes([zaman, boy].filter(Boolean).join(' '), 160);
}

// ── sayfa ───────────────────────────────────────────────────────────────────
function sayfa(k, s, komsular) {
    const sl = adres(k);
    const u = `${SITE}/balik/${sl}`;
    const ms = mevsimSirali(s);
    const a = s.advice || {};
    const yl = yasal(s);
    const yasak = yl.sinif === 'yasak';
    const bolgeler = (s.regions || []).map(r => BOLGE[r] || r).filter(Boolean);
    const soru = sss(s);
    const ozetMetin = ozet(s);
    const ay = yasak ? null : aylar(s);
    const saat = yasak ? null : saatler(s);
    const uyariUst = ustUyari(s);
    // photoId olması dosyanın VAR OLDUĞU anlamına gelmiyor — diskte doğrula.
    const foto = (s.photoId && fs.existsSync(path.join(PUB, 'fish', `${s.photoId}.jpg`)))
        ? `/fish/${s.photoId}.jpg` : null;

    const baslik = baslikKur(s);
    const aciklama = aciklamaKur(s);
    const h1 = yasak ? `${s.name} — Avı Yasak Bir Tür` : `${s.name} Avı — Ne Zaman, Nerede, Hangi Yemle?`;
    const ctaMetin = `Bugün senin noktanda koşullar ${s.name} için uygun mu?`;

    const satir = (ad, deger) => deger
        ? `<div class="satir"><dt>${kacir(ad)}</dt><dd>${kacir(deger)}</dd></div>` : '';

    const yasalHtml = (() => {
        if (yl.sinif === 'sayi') return `<p><strong>Yasal alt boy:</strong> ${kacir(yl.tam)}. ${BIRAK(yl)}` +
            (yl.oneri ? ` <strong>Önerilen alt boy:</strong> ${kacir(yl.oneri)}.` : '') + ` Kaynak: ${kacir(TEBLIG_KAYNAK)}.</p>`;
        if (yl.sinif === 'onerilen') return `<p><strong>Önerilen alt boy:</strong> ${kacir(yl.kisa)}. ${kacir(YASAL_YOK)}</p>`;
        if (yl.sinif === 'yasak') return `<p><strong>Avı yasaktır.</strong> ${kacir(YASAK_METIN(s.name))}</p>`;
        return `<p>${kacir(YASAL_YOK)}</p>`;
    })();

    const ld = {
        '@context': 'https://schema.org',
        '@graph': [
            {
                '@type': 'Article',
                headline: baslik,
                description: aciklama,
                about: { '@type': 'Thing', name: s.name, alternateName: s.scientificName },
                inLanguage: 'tr-TR',
                isPartOf: { '@type': 'WebSite', name: 'Meraloji', url: SITE },
                mainEntityOfPage: u,
                ...(foto ? { image: SITE + foto } : {}),
            },
            {
                '@type': 'BreadcrumbList',
                itemListElement: [
                    { '@type': 'ListItem', position: 1, name: 'Meraloji', item: SITE },
                    { '@type': 'ListItem', position: 2, name: 'Balık Türleri', item: `${SITE}/balik/` },
                    { '@type': 'ListItem', position: 3, name: s.name, item: u },
                ],
            },
            {
                '@type': 'FAQPage',
                mainEntity: soru.map(x => ({
                    '@type': 'Question', name: x.s,
                    acceptedAnswer: { '@type': 'Answer', text: x.c },
                })),
            },
        ],
    };

    return `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${kacir(baslik)}${EK}</title>
<meta name="description" content="${kacir(aciklama)}">
<link rel="canonical" href="${u}">
<meta property="og:type" content="article">
<meta property="og:title" content="${kacir(baslik)}">
<meta property="og:description" content="${kacir(aciklama)}">
<meta property="og:url" content="${u}">
<meta property="og:locale" content="tr_TR">
${foto ? `<meta property="og:image" content="${SITE}${foto}">` : ''}
<link rel="icon" href="/icons/favicon.ico">
<link rel="stylesheet" href="/balik/stil.css">
<script type="application/ld+json">${JSON.stringify(ld)}</script>
</head>
<body>
<header class="ust">
  <a class="marka" href="/">🐟 MERALOJİ</a>
  <nav><a href="/balik/">Balık Türleri</a><a href="/nedir.html">Nedir?</a></nav>
</header>

<nav class="iz" aria-label="Sayfa yolu">
  <a href="/">Ana sayfa</a> › <a href="/balik/">Balık Türleri</a> › <span>${kacir(s.name)}</span>
</nav>

<main>
  <article>
    <h1>${kacir(h1)}</h1>
    <p class="bilimsel"><em>${kacir(s.scientificName)}</em>${s.nameEn ? ` · ${kacir(s.nameEn)}` : ''}</p>
    ${uyariUst ? `<div class="uyari ust-uyari"><p><strong>⚠ Boy sınırı:</strong> ${kacir(uyariUst)}</p></div>` : ''}
    <p class="kisa">${kacir(kisaCevap(s))}</p>
    ${yasak ? '' : `<p class="kisa-cta"><a class="dugme" href="${PLAY(sl)}">${kacir(ctaMetin)} →</a></p>`}

    ${foto ? `<img class="foto" src="${foto}" alt="${kacir(s.name)} (${kacir(s.scientificName)})" loading="lazy" width="800" height="500">` : ''}

    <p class="ozet">${kacir(ozetMetin)}</p>

    ${ay ? `<h2>${kacir(s.name)} hangi aylarda tutulur?</h2>
    <p>${kacir(ay.metin)}</p>
    <p class="kucuk">${kacir(ay.not)}</p>` : ''}

    ${yasak ? '' : `<h2>${kacir(s.name)} ne zaman avlanır?</h2>
    <p>Mevsimlere göre aktiflik:</p>
    <ol class="mevsim">
      ${ms.map(m => { const kd = kademe(m.p); return `<li class="${kd.c}"><span>${m.ad}</span><i></i><b>${kd.ad}</b></li>`; }).join('\n      ')}
    </ol>
    ${!saat && s.peakHoursDesc ? `<p><strong>Gün içinde en aktif zaman:</strong> ${kacir(s.peakHoursDesc)}</p>` : ''}
    ${!saat && ayFazi(s) ? `<p>${kacir(ayFazi(s))}</p>` : ''}`}

    ${saat ? `<h2>${kacir(s.name)} hangi saatlerde tutulur?</h2>
    <p>${kacir(saat)}</p>` : ''}

    <h2>Nerede bulunur?</h2>
    <dl class="kunye">
      ${satir('Bölgeler', bolgeler.join(', '))}
      ${satir('Derinlik', (s.depth && isFinite(Number(s.depth.opt))) ? `${s.depth.min}–${s.depth.max} m (en yoğun ${s.depth.opt} m)` : '')}
      ${satir('İdeal su sıcaklığı', sicaklik(s))}
      ${satir('Yaşam alanı', KATEGORI[s.category] ? KATEGORI[s.category].replace(/^./, c => c.toUpperCase()) : '')}
    </dl>

    ${yasak ? '' : `<h2>Hangi yem ve takımla tutulur?</h2>
    <dl class="kunye">
      ${satir('Doğal yem', a.bait)}
      ${satir('Yapay yem', a.lure)}
      ${satir('Takım', a.rig)}
    </dl>`}

    <h2>Yasal ve etik sınırlar</h2>
    <div class="uyari">
      ${yasalHtml}
      ${yumurtlama(s) ? `<p><strong>Yumurtlama dönemi:</strong> ${kacir(yumurtlama(s))}. Bu aylarda avı sınırlamak türün sürekliliği açısından önemlidir.</p>` : ''}
      <p class="kucuk">Yasal boy sınırları değişebilir. Güncel tebliğ için Tarım ve Orman Bakanlığı duyurularını takip edin.</p>
    </div>

    ${s.note ? `<h2>Avlanma notu</h2><p>${kacir(s.note)}</p>` : ''}

    <h2>Sık sorulanlar</h2>
    ${soru.map(x => `<details><summary>${kacir(x.s)}</summary><p>${kacir(x.c)}</p></details>`).join('\n    ')}

    ${yasak ? '' : `<aside class="cta">
      <h2>${kacir(ctaMetin)}</h2>
      <p>Bu sayfadaki bilgiler türün genel davranışını anlatır. Meraloji, bulunduğun noktadaki
         <strong>anlık su sıcaklığı, dalga, basınç, akıntı ve ay fazını</strong> okuyup koşulların
         ${kacir(s.name)} için ne kadar uygun olduğunu gösteren bir uyum skoru hesaplar.</p>
      <a class="dugme" href="${PLAY(sl)}">Google Play'den indir →</a>
    </aside>`}

    ${komsular.length ? `<h2>Benzer türler</h2>
    <ul class="komsu">
      ${komsular.map(n => `<li><a href="/balik/${adres(n.k)}">${kacir(n.ad)}</a></li>`).join('\n      ')}
    </ul>` : ''}
  </article>
</main>

<footer class="alt">
  <p>Meraloji — Türkiye kıyıları için balık aktiflik tahmini.</p>
  <p><a href="/balik/">Tüm balık türleri</a> · <a href="/privacy.html">Gizlilik</a></p>
</footer>
<script src="/sayac.js?v=1" defer></script>
</body>
</html>
`;
}

// ── stil ────────────────────────────────────────────────────────────────────
// Tek dosya, tüm sayfalar paylaşıyor. Uygulamanın koyu temasıyla aynı dil.
const STIL = `:root{--zemin:#081420;--kart:#0b1a2b;--kenar:#16304a;--cam:#00d4ff;--metin:#dce8f5;--soluk:#8ba4c7;--sari:#ffd500}
*{box-sizing:border-box}
body{margin:0;background:var(--zemin);color:var(--metin);font:16px/1.65 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:var(--cam);text-decoration:none}a:hover{text-decoration:underline}
.ust{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:14px 20px;border-bottom:1px solid #16304a;flex-wrap:wrap}
.marka{font-weight:700;letter-spacing:.04em;color:var(--metin)}
.ust nav a{margin-left:16px;font-size:14px}
.iz{padding:12px 20px;font-size:13px;color:var(--soluk);max-width:820px;margin:0 auto}
.iz a{color:var(--soluk)}
main{max-width:820px;margin:0 auto;padding:0 20px 48px}
h1{font-size:clamp(24px,4.4vw,34px);line-height:1.25;margin:.2em 0 .1em}
h2{font-size:clamp(19px,3vw,23px);margin:1.9em 0 .5em;color:var(--cam)}
.bilimsel{color:var(--soluk);margin:.2em 0 1.2em;font-size:15px}
.kisa{font-size:17.5px;margin:0 0 12px}
.kisa-cta{margin:0 0 24px}
.ust-uyari{margin:0 0 14px}
.foto{width:100%;height:auto;border-radius:12px;border:1px solid #16304a;display:block;margin:0 0 20px}
.ozet{font-size:17px;border-left:3px solid var(--cam);padding-left:16px;margin:0 0 8px}
.mevsim{list-style:none;padding:0;margin:.6em 0}
.mevsim li{display:grid;grid-template-columns:88px 1fr 64px;align-items:center;gap:10px;margin:7px 0}
.mevsim i{height:9px;border-radius:5px;background:#16304a;display:block;position:relative;overflow:hidden}
.mevsim i::after{content:"";position:absolute;inset:0 auto 0 0;background:linear-gradient(90deg,#0d7ea8,var(--cam));border-radius:5px}
.mevsim .k1 i::after{width:25%}.mevsim .k2 i::after{width:60%}.mevsim .k3 i::after{width:100%}
.mevsim b{text-align:right;color:var(--soluk);font-weight:600;font-size:14px}
.kunye{margin:.4em 0;padding:0}
.satir{display:grid;grid-template-columns:180px 1fr;gap:14px;padding:11px 0;border-bottom:1px solid #16304a}
.satir dt{color:var(--soluk);margin:0}
.satir dd{margin:0}
@media(max-width:560px){.satir{grid-template-columns:1fr;gap:2px}.satir dt{font-size:13px}}
.uyari{background:var(--kart);border:1px solid #3a3410;border-left:3px solid var(--sari);border-radius:10px;padding:14px 18px}
.uyari p{margin:.5em 0}
.kucuk{font-size:13px;color:var(--soluk)}
details{background:var(--kart);border:1px solid #16304a;border-radius:10px;padding:12px 16px;margin:8px 0}
summary{cursor:pointer;font-weight:600}
details p{margin:.7em 0 .2em;color:var(--soluk)}
.cta{background:var(--kart);border:1px solid #16304a;border-left:3px solid var(--cam);border-radius:12px;padding:6px 20px 20px;margin:2.4em 0 0}
.cta h2{margin-top:.8em}
.dugme{display:inline-block;background:var(--cam);color:#04121d;font-weight:700;padding:11px 20px;border-radius:9px;margin-top:6px}
.dugme:hover{text-decoration:none;filter:brightness(1.1)}
.komsu{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:9px}
.komsu a{display:inline-block;background:var(--kart);border:1px solid #16304a;padding:7px 14px;border-radius:20px;font-size:14px}
.alt{border-top:1px solid #16304a;padding:24px 20px;text-align:center;color:var(--soluk);font-size:14px}
.dizin{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:9px}
.dizin a{display:block;background:var(--kart);border:1px solid #16304a;border-radius:10px;padding:11px 14px}
.dizin small{display:block;color:var(--soluk);font-size:12px;font-style:italic}
.grup{margin:2em 0 .6em;color:var(--cam);font-size:19px}
`;

// ── koşu ────────────────────────────────────────────────────────────────────
// species.js Güney Afrika ve ABD kuzeydoğu türlerini de içeriyor — motor için
// anlamlı, Türkçe site için değil. Coğrafya, veri doluluğu kadar sert bir eşik.
const TR_DENIZ = new Set(['MARMARA', 'EGE', 'AKDENİZ', 'KARADENİZ']);
const ESIK = (s) => {
    const a = s.advice || {};
    return s.note && s.note.length > 25 && a.bait && a.lure && a.rig
        && s.scientificName && Array.isArray(s.regions)
        && s.regions.some(r => TR_DENIZ.has(r));
};
// YENİ sayfa için ek şart (sahip, 28 Ara): yem, derinlik ve mevsim verisi tam
// olmayan tür yayına GİRMEZ. Yayındaki sayfaya uygulanmaz (sayfa silinmez).
const YENI_ESIK = (s) => !!yemler(s) && isFinite(Number((s.depth || {}).opt))
    && Object.values(s.seasons || {}).some(v => Number(v) > 0);

// adres(): özel adresli tür (med_leerfish → akya-ciplak) yayına girdikten sonra da yayında sayılsın.
const yayinda = (k) => fs.existsSync(path.join(CIK, adres(k) + '.html'));
const adaylar = Object.entries(S).filter(([, s]) => ESIK(s));
const disarida = adaylar.filter(([k, s]) => !yayinda(k) && !YENI_ESIK(s)).map(([k]) => k);
const secili = adaylar.filter(([k, s]) => yayinda(k) || YENI_ESIK(s));
const yeniler = secili.filter(([k]) => !yayinda(k)).map(([k]) => `${k} → /balik/${adres(k)}`);
if (!secili.length) throw new Error('hiç tür seçilmedi — eşik yanlış olabilir');

// Slug çakışması sessiz veri kaybıdır: iki tür aynı dosyaya yazılır, biri yok olur.
const gorulen = new Map();
for (const [k] of secili) {
    const sl = adres(k);
    if (gorulen.has(sl)) throw new Error(`SLUG ÇAKIŞMASI: ${k} ve ${gorulen.get(sl)} -> ${sl}`);
    gorulen.set(sl, k);
}

// Benzer türler: aynı kategoriden, kendisi hariç, en fazla 6 tane. Liste türün
// KENDİSİNDEN SONRA başlayıp başa döner: hep ilk 6 alınırsa kalabalık kategorinin
// sonundaki türlere (tekir, sardalya...) hiçbir balık sayfası bağlantı vermez.
const kategoriye = new Map();
for (const [k, s] of secili) {
    if (!kategoriye.has(s.category)) kategoriye.set(s.category, []);
    kategoriye.get(s.category).push({ k, ad: s.name });
}

const komsuListe = new Map(secili.map(([k, s]) => {
    const l = kategoriye.get(s.category);
    const i = l.findIndex(x => x.k === k);
    return [k, [...l.slice(i + 1), ...l.slice(0, i)].slice(0, 6)];
}));
// Kategorisinde tek olan tür (lokum) hem liste alır hem verir: aynı denizlerde
// yaşayan ve en yoğun derinliği en yakın 4 tür. Avı yasak tür önerilmez.
for (const [k, s] of secili) {
    if (kategoriye.get(s.category).length > 1) continue;
    const uzak = (o) => Math.abs(Number(o.depth.opt) - Number(s.depth.opt));
    const yakin = secili
        .filter(([k2, o]) => k2 !== k && !o.protected && isFinite(Number((o.depth || {}).opt))
            && s.regions.every(r => o.regions.includes(r)))
        .sort((a, b) => uzak(a[1]) - uzak(b[1])).slice(0, 4);
    for (const [k2, o] of yakin) {
        komsuListe.get(k).push({ k: k2, ad: o.name });
        komsuListe.get(k2).push({ k, ad: s.name });
    }
}

// Yazılacak her şey önce burada toplanır: lastmod, eski içerikle KARŞILAŞTIRILARAK
// konur (değişmeyen sayfaya bugünün tarihini basmak Google'a yalan söylemektir).
const cikti = new Map();   // mutlak yol → içerik
const loc2yol = new Map(); // sitemap loc → mutlak yol

cikti.set(path.join(CIK, 'stil.css'), STIL);
let n = 0;
for (const [k, s] of secili) {
    const yol = path.join(CIK, adres(k) + '.html');
    cikti.set(yol, sayfa(k, s, komsuListe.get(k)));
    loc2yol.set(`${SITE}/balik/${adres(k)}`, yol);
    n++;
}

// ── dizin sayfası ───────────────────────────────────────────────────────────
const sirali = secili.slice().sort((a, b) => a[1].name.localeCompare(b[1].name, 'tr'));
const gruplar = new Map();
for (const [k, s] of sirali) {
    const g = KATEGORI[s.category] ? KATEGORI[s.category].replace(/^./, c => c.toUpperCase()) : 'Diğer';
    if (!gruplar.has(g)) gruplar.set(g, []);
    gruplar.get(g).push([k, s]);
}
const dizin = `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Balık Türleri — Ne Zaman ve Nasıl Avlanır? | Meraloji</title>
<meta name="description" content="Türkiye denizlerinde avlanan ${n} balık türü için mevsim, derinlik, yem, takım ve yasal boy bilgisi. Hangi balık ne zaman avlanır?">
<link rel="canonical" href="${SITE}/balik/">
<meta property="og:title" content="Balık Türleri — Ne Zaman ve Nasıl Avlanır?">
<meta property="og:description" content="${n} balık türü için mevsim, derinlik, yem ve takım bilgisi.">
<meta property="og:url" content="${SITE}/balik/">
<meta property="og:locale" content="tr_TR">
<link rel="icon" href="/icons/favicon.ico">
<link rel="stylesheet" href="/balik/stil.css">
<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org', '@type': 'CollectionPage',
    name: 'Balık Türleri', url: `${SITE}/balik/`, inLanguage: 'tr-TR',
    numberOfItems: n,
})}</script>
</head>
<body>
<header class="ust">
  <a class="marka" href="/">🐟 MERALOJİ</a>
  <nav><a href="/balik/">Balık Türleri</a><a href="/nedir.html">Nedir?</a></nav>
</header>
<nav class="iz"><a href="/">Ana sayfa</a> › <span>Balık Türleri</span></nav>
<main>
  <h1>Balık Türleri — Ne Zaman ve Nasıl Avlanır?</h1>
  <p class="ozet">Türkiye kıyılarında avlanan ${n} tür için mevsim, derinlik, su sıcaklığı,
     yem, takım ve yasal boy bilgisi. Her sayfa Meraloji'nin tahmin motorunu besleyen
     aynı veriden üretilir.</p>
  ${[...gruplar.entries()].map(([g, liste]) => `<h2 class="grup">${kacir(g)} türler <small>(${liste.length})</small></h2>
  <ul class="dizin">
    ${liste.map(([k, s]) => `<li><a href="/balik/${adres(k)}">${kacir(s.name)}<small>${kacir(s.scientificName)}</small></a></li>`).join('\n    ')}
  </ul>`).join('\n  ')}
</main>
<footer class="alt"><p>Meraloji — Türkiye kıyıları için balık aktiflik tahmini.</p></footer>
<script src="/sayac.js?v=1" defer></script>
</body>
</html>
`;
cikti.set(path.join(CIK, 'index.html'), dizin);
loc2yol.set(`${SITE}/balik/`, path.join(CIK, 'index.html'));

// ── tanıtım sayfaları ───────────────────────────────────────────────────────
// Bunlar veriden üretilmiyor, elle yazıldı: uygulamanın ne yaptığını anlatan
// metin şablondan çıkmaz. Buraya konmalarının sebebi stil ve sitemap'in tek
// yerden yönetilmesi.
function tanitim({ dosya, baslik, aciklama, govde, sss: sorular }) {
    const u = `${SITE}/${dosya}`;
    const ld = {
        '@context': 'https://schema.org',
        '@graph': [
            { '@type': 'WebPage', name: baslik, description: aciklama, url: u, inLanguage: 'tr-TR' },
            ...(sorular ? [{
                '@type': 'FAQPage',
                mainEntity: sorular.map(x => ({
                    '@type': 'Question', name: x.s,
                    acceptedAnswer: { '@type': 'Answer', text: x.c },
                })),
            }] : []),
        ],
    };
    return `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${kacir(baslik)} | Meraloji</title>
<meta name="description" content="${kacir(aciklama)}">
<link rel="canonical" href="${u}">
<meta property="og:title" content="${kacir(baslik)}">
<meta property="og:description" content="${kacir(aciklama)}">
<meta property="og:url" content="${u}">
<meta property="og:locale" content="tr_TR">
<link rel="icon" href="/icons/favicon.ico">
<link rel="stylesheet" href="/balik/stil.css">
<script type="application/ld+json">${JSON.stringify(ld)}</script>
</head>
<body>
<header class="ust">
  <a class="marka" href="/">🐟 MERALOJİ</a>
  <nav><a href="/balik/">Balık Türleri</a><a href="/nedir.html">Nedir?</a></nav>
</header>
<nav class="iz"><a href="/">Ana sayfa</a> › <span>${kacir(baslik)}</span></nav>
<main><article>
${govde}
${sorular ? `<h2>Sık sorulanlar</h2>
${sorular.map(x => `<details><summary>${kacir(x.s)}</summary><p>${kacir(x.c)}</p></details>`).join('\n')}` : ''}
  <aside class="cta">
    <h2>Denemek en hızlı yolu</h2>
    <p>Uygulamada haritada kendi kıyına dokun, o noktadaki koşulların hangi türe yaradığını gör.</p>
    <a class="dugme" href="${PLAY(dosya.replace('.html', ''))}">Google Play'den indir →</a>
  </aside>
</article></main>
<footer class="alt">
  <p>Meraloji — Türkiye kıyıları için balık aktiflik tahmini.</p>
  <p><a href="/balik/">Tüm balık türleri</a> · <a href="/privacy.html">Gizlilik</a></p>
</footer>
<script src="/sayac.js?v=1" defer></script>
</body>
</html>
`;
}

cikti.set(path.join(PUB, 'nedir.html'), tanitim({
    dosya: 'nedir.html',
    baslik: 'Meraloji Nedir? Balık Tahmin Uygulaması',
    aciklama: 'Meraloji, Türkiye kıyılarında hangi balığın ne zaman aktif olduğunu tahmin eden uygulamadır. ' +
        'Haritada bir noktaya tıkla, o noktanın koşullarına göre tür bazlı skor al.',
    govde: `  <h1>Meraloji nedir?</h1>
  <p class="ozet">Meraloji, Türkiye'nin dört denizinde <strong>hangi balığın, nerede, ne zaman aktif
     olduğunu</strong> tahmin eden bir balıkçılık uygulamasıdır. Haritada bir noktaya dokunursun;
     o noktanın o andaki deniz ve hava koşullarını okuyup ${n} balık türü için ayrı ayrı
     aktiflik skoru hesaplar.</p>

  <h2>Hava durumu uygulamasından farkı ne?</h2>
  <p>Hava durumu uygulaması sana rüzgârın kaç km/s olduğunu söyler. Bunu zaten pencereden de
     görebilirsin. Asıl soru şudur: <em>bu rüzgâr, bugün levrek için iyi mi kötü mü?</em></p>
  <p>Meraloji bu soruyu cevaplamak için kurulmuştur. Aynı güney rüzgârı bir tür için avantaj,
     başka bir tür için dezavantajdır. Aynı 22 °C su sıcaklığı çipura için ideal, kalkan için
     fazla sıcaktır. Uygulama koşulları değil, <strong>koşulların o türe ne yaptığını</strong> anlatır.</p>

  <h2>Neye bakıyor?</h2>
  <p>Her analiz için 22 çevresel parametre okunur. Başlıcaları:</p>
  <dl class="kunye">
    <div class="satir"><dt>Su</dt><dd>Yüzey sıcaklığı, sıcaklık eğilimi, termoklin derinliği, tuzluluk, çözünmüş oksijen</dd></div>
    <div class="satir"><dt>Hareket</dt><dd>Dalga yüksekliği ve yönü, ölü dalga, periyot, akıntı hızı ve yönü, dip yükselmesi</dd></div>
    <div class="satir"><dt>Hava</dt><dd>Basınç ve 24 saatlik değişimi, rüzgâr ve hamlesi, yağış, bulut, görüş</dd></div>
    <div class="satir"><dt>Işık</dt><dd>Gün doğumu/batımı, ay fazı, ay ışığı şiddeti, solunar dönemler</dd></div>
    <div class="satir"><dt>Yaşam</dt><dd>Klorofil yoğunluğu, su berraklığı, dip yapısı, nehir ağzı tuzluluk etkisi</dd></div>
  </dl>

  <h2>Skor ne anlama geliyor?</h2>
  <p>Skor, o noktada o türün <strong>aktif olma olasılığını</strong> anlatır — balık garantisi değil,
     koşulların türün bilinen davranışına ne kadar uyduğunun ölçüsüdür.</p>
  <ul>
    <li><strong>85 ve üzeri</strong> — koşullar o tür için nadiren bu kadar uyumlu olur.</li>
    <li><strong>70–85</strong> — elverişli; denemeye değer.</li>
    <li><strong>40–70</strong> — karışık; sabır ve doğru teknik fark yaratır.</li>
    <li><strong>40 altı</strong> — koşullar o türe çalışmıyor.</li>
  </ul>

  <h2>Kimler için?</h2>
  <p>Kıyıdan atan amatör balıkçıdan tekneyle çıkana kadar herkes için. Tür sayfalarında
     hangi derinlikte bulunduğu yazdığı için, kıyıdan ulaşılamayacak bir türün peşine
     boşuna düşmezsin.</p>`,
    sss: [
        { s: 'Meraloji ücretsiz mi?', c: 'Uygulama ücretsiz kurulur ve temel özellikleriyle kullanılabilir. Saatlik tahmin, uzun tür listesi ve tarama gibi ileri özellikler PRO aboneliğe dahildir. Yeni kullanıcılar için deneme süresi vardır.' },
        { s: 'Hangi denizleri kapsıyor?', c: 'Marmara, Ege, Akdeniz ve Karadeniz. Türkiye kıyılarının tamamı harita üzerinden analiz edilebilir.' },
        { s: 'Kaç balık türü var?', c: `Tahmin motoru ${Object.keys(S).length} tür içerir. Bunların ${n} tanesi için ayrıntılı avlanma bilgisi (mevsim, derinlik, yem, takım, yasal boy) sitede yayınlanmıştır.` },
        { s: 'Balık tutacağımı garanti ediyor mu?', c: 'Hayır. Meraloji koşulların türün bilinen davranışına ne kadar uyduğunu hesaplar. Yüksek skor, şartların size çalıştığı anlamına gelir; balığın olacağı anlamına gelmez.' },
        { s: 'İnternet olmadan çalışır mı?', c: 'Analiz için canlı deniz ve hava verisi çekildiğinden internet bağlantısı gerekir. Daha önce bakılan noktalar bir süre önbellekte tutulur.' },
    ],
}));
loc2yol.set(`${SITE}/nedir.html`, path.join(PUB, 'nedir.html'));

cikti.set(path.join(PUB, 'nasil-calisir.html'), tanitim({
    dosya: 'nasil-calisir.html',
    baslik: 'Balık Tahmini Nasıl Hesaplanır?',
    aciklama: 'Su sıcaklığı, basınç, dalga, akıntı ve ay fazı balık davranışını nasıl etkiler? ' +
        'Meraloji\'nin tür bazlı aktiflik skorunu nasıl hesapladığı.',
    govde: `  <h1>Balık tahmini nasıl hesaplanır?</h1>
  <p class="ozet">Balık, suyun durumuna tepki veren bir canlıdır. Sıcaklık, basınç, ışık ve
     akıntı; beslenme saatini, bulunduğu derinliği ve yem alma isteğini doğrudan değiştirir.
     Bu sayfada hangi etkenin ne yaptığını ve skorun nasıl kurulduğunu anlatıyoruz.</p>

  <h2>Su sıcaklığı — en belirleyici etken</h2>
  <p>Balık soğukkanlıdır; vücut sıcaklığını suyun sıcaklığı belirler. Her türün metabolizmasının
     en verimli çalıştığı bir aralık vardır. O aralığın dışında balık ya derine iner ya da
     beslenmeyi keser. Levrek 14–24 °C arasında en aktif hâlindeyken, aynı su lüfer için
     farklı, kalkan için büsbütün farklı anlam taşır.</p>

  <h2>Basınç ve değişimi</h2>
  <p>Önemli olan basıncın kaç hPa olduğu değil, <strong>hangi yöne gittiğidir</strong>. Düşen
     basınç birçok türde beslenmeyi hızlandırır — fırtına öncesi hareketlilik buradan gelir.
     Bu yüzden anlık değer değil, 24 saatlik değişim hesaba katılır.</p>

  <h2>Dalga, akıntı ve bulanıklık</h2>
  <p>Dalga kıyıda besin karıştırır ve suyu bulandırır. Bu, görerek avlanan türle koku ile
     avlanan türü zıt yönde etkiler: bulanık su birinin işini bozar, diğerini cesaretlendirir.
     Akıntı ise yemi taşır; doğru yönde akıntı pusuda bekleyen avcı için sofra kurar.</p>

  <h2>Işık ve ay</h2>
  <p>Çoğu kıyı avcısı şafak ve gün batımında beslenir — ışığın az olduğu ama görüşün bittiği
     an değil. Gece avında ay fazı belirleyicidir: bazı türler karanlık geceleri, bazıları
     dolunayın aydınlığını tercih eder. Tür sayfalarında bu tercih ayrıca yazılıdır.</p>

  <h2>Mevsim ve yumurtlama</h2>
  <p>Mevsim, sıcaklıktan bağımsız bir etkidir: göç, yumurtlama ve yağlanma dönemleri takvime
     bağlıdır. Yumurtlama döneminde balık kıyıya yaklaşır ve daha kolay yakalanır — tam da
     bu yüzden o dönemde avı sınırlamak türün sürekliliği için önemlidir. Tür sayfalarında
     yumurtlama ayları bilerek yazılmıştır.</p>

  <h2>Skor bunlardan nasıl çıkıyor?</h2>
  <p>Her parametre, o türün bilinen tercihine göre ayrı ayrı puanlanır ve türe özgü ağırlıkla
     birleştirilir. Bir tür için basınç belirleyiciyken, diğerinde dip yapısı öne çıkar.
     Sonuç 0–100 arası tek bir sayı olarak sunulur; hangi etkenin skoru yukarı ya da aşağı
     çektiğini uygulamada ayrıntılı olarak görebilirsin.</p>

  <h2>Neden bazen tutmuyor?</h2>
  <p>Model koşulları okur, balığı görmez. Bölgede o gün ağ atılmış olabilir, su o noktada
     beklenmedik şekilde bulanmış olabilir, balık başka bir yem peşinde olabilir. Yüksek skor
     şartların size çalıştığını söyler — gerisi hâlâ balıkçılıktır.</p>`,
    sss: [
        { s: 'Hangi basınçta balık daha iyi tutulur?', c: 'Mutlak değerden çok yönü önemlidir. Düşen basınç, özellikle fırtına öncesi saatlerde, birçok türde beslenme isteğini artırır. Uzun süre sabit kalan yüksek basınç ise genellikle durgunluk getirir.' },
        { s: 'Ay fazı balık tutmayı etkiler mi?', c: 'Evet, özellikle gece avında. Bazı türler karanlık gecelerde, yeni ay çevresinde daha aktifken bazıları dolunayın aydınlığında beslenir. Ayrıca ay ve güneşin konumuna bağlı solunar dönemler de hesaba katılır.' },
        { s: 'Bulanık suda balık tutulur mu?', c: 'Türe bağlıdır. Görerek avlanan türlerde bulanıklık dezavantajdır. Koku ve yanal çizgiyle avlanan dip türleri ise bulanık ve dalgalı suda daha rahat beslenir.' },
        { s: 'Su sıcaklığı kaç derece olmalı?', c: 'Tek bir doğru sıcaklık yoktur; her türün kendi ideal aralığı vardır. Tür sayfalarında bu aralık ayrı ayrı yazılıdır.' },
    ],
}));
loc2yol.set(`${SITE}/nasil-calisir.html`, path.join(PUB, 'nasil-calisir.html'));

// ── sitemap + robots ────────────────────────────────────────────────────────
// lastmod: içerik değiştiyse bugün, değişmediyse sitemap'teki eski tarih.
const bugun = new Date().toISOString().slice(0, 10);
const eskiSm = fs.existsSync(path.join(PUB, 'sitemap.xml')) ? fs.readFileSync(path.join(PUB, 'sitemap.xml'), 'utf8') : '';
const eskiTarih = new Map([...eskiSm.matchAll(/<loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod>/g)].map(m => [m[1], m[2]]));
const degisti = (yol) => !fs.existsSync(yol) || fs.readFileSync(yol, 'utf8') !== cikti.get(yol);
// Ana sayfalar (/ ve /en/) bu betikle üretilmiyor: son commit'e göre değişmiş mi?
const elleDegisti = (dosya) => {
    try {
        const head = execSync(`git show HEAD:public/${dosya}`, { cwd: KOK, encoding: 'utf8', maxBuffer: 1 << 24 });
        return head !== fs.readFileSync(path.join(PUB, dosya), 'utf8');
    } catch (e) { return true; }
};
const ELLE = { [SITE + '/']: 'index.html', [SITE + '/en/']: 'en/index.html' };
const tarih = (loc, yol) => {
    const d = yol ? degisti(yol) : elleDegisti(ELLE[loc]);
    return d ? bugun : (eskiTarih.get(loc) || bugun);
};
const url = (loc, pri, freq, yol) =>
    `  <url><loc>${loc}</loc><lastmod>${tarih(loc, yol)}</lastmod><changefreq>${freq}</changefreq><priority>${pri}</priority></url>`;
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${url(SITE + '/', '1.0', 'daily', null)}
${url(SITE + '/en/', '0.9', 'weekly', null)}
${url(SITE + '/balik/', '0.9', 'weekly', loc2yol.get(SITE + '/balik/'))}
${url(SITE + '/nedir.html', '0.8', 'monthly', loc2yol.get(SITE + '/nedir.html'))}
${url(SITE + '/nasil-calisir.html', '0.8', 'monthly', loc2yol.get(SITE + '/nasil-calisir.html'))}
${sirali.map(([k]) => { const l = `${SITE}/balik/${adres(k)}`; return url(l, '0.7', 'monthly', loc2yol.get(l)); }).join('\n')}
</urlset>
`;

// Değişenleri say, sonra yaz (sitemap karşılaştırmadan SONRA yazılır).
const degisen = [...cikti.keys()].filter(degisti);
for (const [yol, icerik] of cikti) fs.writeFileSync(yol, icerik, 'utf8');
fs.writeFileSync(path.join(PUB, 'sitemap.xml'), sitemap, 'utf8');

// Ne engellendiği bilinçli: /api/ tarama kotasını boşa harcar ve zaten
// indekslenecek içerik değildir.
fs.writeFileSync(path.join(PUB, 'robots.txt'), `User-agent: *
Allow: /
Disallow: /api/
Disallow: /delete-account.html

Sitemap: ${SITE}/sitemap.xml
`, 'utf8');

console.log(`✅ ${n} tür sayfası + dizin + sitemap + robots.txt`);
console.log(`   ${CIK}`);
console.log(`   toplam URL: ${n + 4} · içeriği değişen dosya: ${degisen.length}`);
if (yeniler.length) console.log(`   YENİ sayfa: ${yeniler.join(', ')}`);
if (disarida.length) console.log(`   veri eksik, yayına girmedi: ${disarida.join(', ')}`);
