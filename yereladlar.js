/**
 * YEREL BALIK ADLARI (Fas) — [2026-12-29]
 *
 * Uygulama dilleri tr/en/es/el; Fas'taki balıkçı balığı Fransızca ya da Darija adıyla
 * tanıyor. Bu adlar balığın altındaki küçük bilimsel ad satırına eklenir:
 *     "Sparus aurata · Dorade, Zraika"
 *
 * NEDEN AD SATIRI DEĞİL: liste satırı sabit 72dp ve ad kutusunun sağ sınırı yok;
 * "European Sea Bass (Bar, Darii)" puanın üstüne biniyor. Bilimsel ad satırında yer var,
 * istemcideki arama da o alana baktığı için "Bar" yazan kullanıcı levreği buluyor.
 *
 * Satır AZAMI karakteri aşarsa bilimsel adın cinsi kısaltılır (S. aurata), yine
 * sığmazsa ikinci yerel ad düşer.
 *
 * Kaynak: FAO w9160f, Fas deniz kaynakları tür rehberi. İlk ad Fransızca, ikincisi yerel.
 * Kutular İspanya (Tarifa, Kanarya) ve Cezayir kıyısını dışarıda bırakır.
 * Acil kapatma: Render ortam değişkeni YEREL_ADLAR=kapali.
 */
'use strict';

const AZAMI = 31;

const FAS_ADLARI = {
    'Dicentrarchus labrax': ['Bar', 'Darii'],
    'Dicentrarchus punctatus': ['Bar tacheté', 'Bounakta'],
    'Sparus aurata': ['Dorade', 'Zraika'],
    'Diplodus sargus': ['Sar', 'Chraghi'],
    'Diplodus vulgaris': ['Sar', 'Addad'],
    'Diplodus bellottii': ['Sparaillon', 'Chejoun'],
    'Lithognathus mormyrus': ['Marbré', 'Hambal'],
    'Pomatomus saltatrix': ['Tassergal', 'Sargana'],
    'Argyrosomus regius': ['Courbine', 'Korb'],
    'Umbrina cirrosa': ['Ombrine', 'Maâza'],
    'Umbrina canariensis': ['Ombrine', 'Maâza'],
    'Umbrina ronchus': ['Ombrine', 'Maâza'],
    'Sciaena umbra': ['Corb', 'Korb'],
    'Pagellus erythrinus': ['Pageot', 'Breka'],
    'Pagellus acarne': ['Pageot', 'Bokha'],
    'Pagrus pagrus': ['Pagre', 'Azougah'],
    'Boops boops': ['Bogue', 'Bokka'],
    'Trachurus trachurus': ['Chinchard', 'Chrenne'],
    'Scomber colias': ['Maquereau', 'Kabaila'],
    'Mugil cephalus': ['Mulet', 'Bouri'],
    'Chelon labrosus': ['Mulet', 'Bouri'],
    'Chelon auratus': ['Mulet', 'Bouri'],
    'Epinephelus marginatus': ['Mérou', 'Mirou'],
    'Epinephelus aeneus': ['Mérou', 'Miroubiad'],
    'Dentex dentex': ['Denté', 'Sabia'],
    'Dentex maroccanus': ['Denté', 'Voracé'],
    'Oblada melanura': ['Oblade', 'Kahla'],
    'Balistes capriscus': ['Baliste', 'Baghla'],
    'Solea solea': ['Sole', 'Hout-moussa'],
    'Dicologlossa cuneata': ['Céteau', 'Langue'],
    'Plectorhinchus mediterraneus': ['Diagramme', 'Bourriquiti'],
    'Pomadasys incisus': ['Grondeur', 'Chekhar'],
    'Spondyliosoma cantharus': ['Dorade grise', 'Zigzag'],
    'Sarda sarda': ['Bonite', 'Cerda'],
    'Lichia amia': ['Liche', 'Aoulah'],
    'Trichiurus lepturus': ['Sabre', 'Semta']
};

// [güney, kuzey, batı, doğu]
const FAS_KIYISI = [
    [35.00, 35.94, -7.50, -2.18],
    [32.00, 35.00, -11.0, -6.00],
    [29.50, 32.00, -12.0, -9.00],
    [27.70, 29.50, -13.1, -9.50],
    [26.00, 27.70, -15.0, -12.5],
    [20.77, 26.00, -17.6, -14.0]
];

const fasMi = (lat, lon) => FAS_KIYISI.some(([g, k, b, d]) => lat >= g && lat < k && lon >= b && lon <= d);

/** Bilimsel ad + yerel adlar; yerel adı olmayan türde bilimsel ad aynen döner. */
function yerelSatir(bilimsel) {
    const adlar = Object.hasOwn(FAS_ADLARI, bilimsel) ? FAS_ADLARI[bilimsel] : null;
    if (!adlar) return bilimsel;
    const kisa = bilimsel.replace(/^(\S)\S*/, '$1.');
    const adaylar = [
        `${bilimsel} · ${adlar.join(', ')}`,
        `${kisa} · ${adlar.join(', ')}`
    ];
    return adaylar.find(a => a.length <= AZAMI) || `${kisa} · ${adlar[0]}`;
}

/**
 * Yanıttaki balık listelerine yerel ad ekler. Gelen nesne önbellekle PAYLAŞILIR,
 * bu yüzden değiştirilmez; değişen her katman kopyalanır.
 * bilimselBul(key): tür kaydındaki bilimsel ad (ücretsiz yanıtta bu alan yok).
 */
function yerelAdEkle(data, lat, lon, bilimselBul) {
    if (process.env.YEREL_ADLAR === 'kapali' || !data || !fasMi(Number(lat), Number(lon))) return data;
    const liste = (l) => l.map(f => {
        const b = f && (f.scientificName || bilimselBul(f.key));
        return b && Object.hasOwn(FAS_ADLARI, b) ? { ...f, scientificName: yerelSatir(b) } : f;
    });
    const gun = (g) => (g && Array.isArray(g.fishList)) ? { ...g, fishList: liste(g.fishList) } : g;
    const cikti = { ...data };
    if (Array.isArray(data.forecast)) cikti.forecast = data.forecast.map(gun);
    if (data.instant) cikti.instant = gun(data.instant);
    return cikti;
}

module.exports = { yerelAdEkle, yerelSatir, fasMi, FAS_ADLARI };
