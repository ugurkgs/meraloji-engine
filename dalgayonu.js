'use strict';
// DALGA YÖNÜ — ızgaradan gelen ham dalga yönünü kıyıya göre düzeltir (yalnız çizim için; skor ham yönü kullanır).
// Yönler "geldiği yön"dür. yay: açık su yayı (acik: kara görmeyen yönler, karaKm: 16 yönde karanın uzaklığı).
// Ayrı dosyada, çünkü sunucuyu çalıştırmadan denetlenebilsin: tools/kontrol-dalga-yonu.js

const SEKTOR = 16;
const DONME_ASGARI = 5;          // derece; altındaki dönme gözle seçilmez
const fark = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

// En yakın karanın yönü (yoksa null).
function enYakinKaraYonu(yay) {
    if (!yay || !yay.karaKm) return null;
    let enIyi = null, enKisa = Infinity;
    for (const b of Object.keys(yay.karaKm)) {
        const km = yay.karaKm[b];
        if (km < enKisa) { enKisa = km; enIyi = parseFloat(b); }
    }
    return enIyi;
}

// Sığ su eşiği: derin su dalga boyu L = 1.56*T^2; tabanın etkisi L/4'ten sığda
// belirgin. Periyot bilinmiyorsa 4 m varsayılır. 3-12 m ile sınırlı.
function siglikEsigiM(periyotSn) {
    if (typeof periyotSn !== 'number' || !isFinite(periyotSn) || periyotSn <= 0) return 4;
    return Math.max(3, Math.min(12, 1.56 * periyotSn * periyotSn / 4));
}

// Dalganın taban etkisiyle yavaşlama oranı: C/C0 = tanh(k·d), 0..1.
// k doğrusal dağılım bağıntısından (w² = g·k·tanh(k·d)). Periyot yoksa 3 sn varsayılır.
function yavaslama(derinlikM, periyotSn) {
    const T = (typeof periyotSn === 'number' && isFinite(periyotSn) && periyotSn > 0) ? periyotSn : 3;
    const k0 = Math.pow(2 * Math.PI / T, 2) / 9.81;
    let k = k0 / Math.sqrt(Math.tanh(k0 * derinlikM));
    for (let i = 0; i < 30; i++) k = 0.5 * (k + k0 / Math.tanh(k * derinlikM));
    return Math.tanh(k * derinlikM);
}

// Düzeltme GEREKMEZSE null döner, böylece yanıta yalnız gerçekten değişen yerde alan eklenir.
//   1) AÇIK SU YAYI — kaynak yönü karaya düşüyorsa (ızgara koyu çözemediği
//      için olur) yaya en yakın geçerli yöne kaydırılır.
//   2) SIĞ SUDA DÖNME — dalga sığlaştıkça kıyıya döner; ne kadar döneceği derinliğe
//      ve periyoda bağlıdır (Snell: sin a = tanh(kd)·sin a0). Uzun ölü dalga kıyıda dike
//      yaklaşır, kısa rüzgâr dalgası çapraz gelir. [2026-12-31] Eskiden sığ suda her dalga
//      en yakın karaya tam dik kilitleniyordu; 1,6 m derinlikte 2,5 sn'lik dalgada bu
//      ~50° yanlıştı. Sığ suda kıyıdan UZAKLAŞAN dalga çizilmemesi kuralı korunuyor.
function dalgaYonuDuzelt(kaynakYon, yay, derinlikM, periyotSn, kiyiYon) {
    if (!yay || !Array.isArray(yay.acik)) return null;
    if (typeof kaynakYon !== 'number' || !isFinite(kaynakYon) || kaynakYon <= 0) return null;
    let yon = kaynakYon, sebep = null;

    // 1) Açık su yayı
    if (yay.acik.length > 0 && yay.acik.length < SEKTOR
        && !yay.acik.some(b => fark(b, kaynakYon) <= 180 / SEKTOR)) {
        let enIyiF = Infinity;
        for (const b of yay.acik) { const f = fark(b, kaynakYon); if (f < enIyiF) { enIyiF = f; yon = b; } }
        sebep = 'KARA_KAYNAK';
    }

    // 2) Sığ suda dönme
    const karaYon = (typeof kiyiYon === 'number' && isFinite(kiyiYon)) ? kiyiYon : enYakinKaraYonu(yay);
    if (karaYon !== null && typeof derinlikM === 'number' && isFinite(derinlikM) && derinlikM > 0) {
        const dik = karaYon + 180;                                   // kıyıya tam dik gelen dalganın kaynağı
        let aci = ((yon - dik) % 360 + 540) % 360 - 180;             // -180..180
        if (Math.abs(aci) > 85 && derinlikM < siglikEsigiM(periyotSn)) aci = aci < 0 ? -85 : 85;
        if (Math.abs(aci) < 90) {
            const donuk = Math.asin(yavaslama(derinlikM, periyotSn) * Math.sin(aci * Math.PI / 180)) * 180 / Math.PI;
            const yeni = ((dik + donuk) % 360 + 360) % 360;
            if (fark(yeni, yon) >= DONME_ASGARI) { yon = yeni; sebep = 'SIG_SU'; }
        }
    }
    if (!sebep) return null;
    return { yon: Math.round(yon) || 360, kaydirma: Math.round(fark(yon, kaynakYon)), sebep };
}

module.exports = { dalgaYonuDuzelt, enYakinKaraYonu, fark };
