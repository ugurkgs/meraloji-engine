#!/usr/bin/env node
/**
 * BOY METNİ DİL DENETİMİ — legalSize dört dilde aynı sayıyı söylüyor mu?
 * ═══════════════════════════════════════════════════════════════════════════
 * NEDEN VAR (2026-12-28): sunucu boy metnini artık kullanıcının dilinde
 * gönderiyor (boyMetni → getLoc). Türkçe alan tebliğe göre düzeltilmişti ama
 * çeviriler eski kalmıştı: İngilizce kullanıcı lüfer için 20 cm, sargoz için
 * 23 cm, sarıağız için 42 cm görüyordu; Türkçe 18 / 21 / 25 diyordu. Eşkina'nın
 * çevirisi "boy doğrulanamadı" diyordu, Akya (Çıplak)'ın çevirisi hiç yoktu.
 *
 * KURAL: legalSize'ı olan her türde legalSizeEn / Es / El
 *   1) bulunmalı (yoksa getLoc Türkçe metne düşer — dil karışır),
 *   2) içindeki sayılar Türkçe metindekilerle AYNI ve AYNI SIRADA olmalı.
 * Birim (cm / εκ. / gr / g / γρ.) ve kelimeler dile göre değişebilir; yalnız
 * sayılar karşılaştırılır. "0,5" ile "0.5" aynı sayılır.
 *
 * Skora dokunmaz: boy alanı skor hesabında okunmuyor (yalnız metin).
 *
 * Kullanım:  node tools/kontrol-boy-dilleri.js
 * Çıkış kodu: 0 = geçti, 1 = kaldı.
 */
'use strict';
const path = require('path');

const ALANLAR = ['legalSizeEn', 'legalSizeEs', 'legalSizeEl'];

/** Metindeki sayılar, sırayla: "18 cm (lüferin sınırı) · önerilen 20 cm" → "18|20" */
function sayilar(v) {
    if (v == null) return null;
    return (String(v).match(/\d+(?:[.,]\d+)?/g) || []).map(x => x.replace(',', '.')).join('|');
}

/** Bir veri tabanını denetler; hata listesi döndürür. */
function denetle(DB) {
    const hatalar = [];
    let bakilan = 0;
    for (const [k, s] of Object.entries(DB)) {
        if (s.legalSize == null) continue;
        bakilan++;
        const tr = sayilar(s.legalSize);
        for (const f of ALANLAR) {
            if (s[f] == null) {
                hatalar.push(`${k}: ${f} YOK (Türkçe: "${s.legalSize}")`);
            } else if (sayilar(s[f]) !== tr) {
                hatalar.push(`${k}: ${f} = "${s[f]}"  ≠  Türkçe "${s.legalSize}"`);
            }
        }
    }
    return { bakilan, hatalar };
}

const DB = require(path.join(__dirname, '..', 'species.js')).SPECIES_DB;
const { bakilan, hatalar } = denetle(DB);

console.log('═══════════════════════════════════════════════════════════════════');
console.log('  BOY METNİ DİL DENETİMİ — legalSize dört dilde aynı sayı');
console.log('═══════════════════════════════════════════════════════════════════');
console.log(`  boy alanı olan tür: ${bakilan}`);

// POZİTİF KONTROL: kopyada bir çeviriyi bozup denetimin yakaladığını gör.
// Yakalamıyorsa test ölü demektir; "geçti" sonucu anlamsız olur.
const kopya = JSON.parse(JSON.stringify(DB));
const ornek = Object.keys(kopya).find(k => kopya[k].legalSize != null && /\d/.test(kopya[k].legalSize));
kopya[ornek].legalSizeEn = '999 cm';
const eksikKopya = JSON.parse(JSON.stringify(DB));
delete eksikKopya[ornek].legalSizeEl;
const pozitif = denetle(kopya).hatalar.length > hatalar.length
    && denetle(eksikKopya).hatalar.length > hatalar.length;

if (hatalar.length) {
    console.log(`  ✗ ${hatalar.length} uyumsuzluk:`);
    for (const h of hatalar) console.log('     ' + h);
} else {
    console.log('  ✓ dört dilde sayılar aynı, eksik çeviri yok');
}
console.log(`  ${pozitif ? '✓' : '✗'} POZİTİF KONTROL — bozulan çeviri (${ornek}) ve silinen alan yakalanıyor`);
console.log('───────────────────────────────────────────────────────────────────');
const gecti = !hatalar.length && pozitif;
console.log(gecti ? '  GEÇTİ' : '  KALDI');
process.exit(gecti ? 0 : 1);
