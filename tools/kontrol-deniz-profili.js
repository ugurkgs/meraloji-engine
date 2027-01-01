#!/usr/bin/env node
// Deniz profili denetimi: küçük yapay dosyayla biçim, hücre seçimi, bölge dışlama ve bayatlık. Ağ kullanmaz.
//     node tools/kontrol-deniz-profili.js
'use strict';
const zlib = require('zlib'), dp = require('../denizprofili');
let hata = 0; const bak = (ad, ok) => { console.log((ok ? '  ok   ' : '  HATA ') + ad); if (!ok) hata++; };
const bugun = new Date(), gun = g => new Date(+bugun + g * 864e5).toISOString().slice(0, 10), kod = t => Math.round((t + 3) / .15) + 1;
// 3x1 hücre, 0,05° arayla: kara | 10 m derin | 40 m derin
const alan = { ad: 'deneme', lat0: 36.8, lon0: 30.5, dLat: .05, dLon: .05, ny: 1, nx: 3, hucre: 2, z: [1, 10, 40] };
const gunVeri = k => [kod(24 + k), kod(24 + k), kod(23), kod(22), 0, kod(16)];
const dosya = gunler => {
    const b = Buffer.from(JSON.stringify({ uretim: 'x', gunler, alanlar: [alan] })), n = Buffer.alloc(4); n.writeUInt32LE(b.length);
    return zlib.gzipSync(Buffer.concat([Buffer.from('MDP1'), n, b, Buffer.from([0b110]), Buffer.from(gunler.flatMap((_, i) => gunVeri(i)))]));
};
dp._kur(dp._coz(dosya([gun(0), gun(2)])));
const al = (o, t = bugun, la = 36.8, lo = 30.55) => dp.profilBul(la, lo, t, o);
bak('sığ noktada en yakın hücre', al({ dip: 9 }).z.length === 2 && Math.abs(al({ dip: 9 }).t[1] - 23) < .2);
bak('derin noktada o derinliğe inen hücre', al({ dip: 40 }).z.length === 3 && Math.abs(al({ dip: 40 }).t[2] - 16) < .2);
bak('ileri günde o günün verisi', Math.abs(al({ dip: 9 }, new Date(+bugun + 2 * 864e5)).t[0] - 25) < .2);
bak('bayat dosyada veri yok', al({}, new Date(+bugun + 5 * 864e5)) === null);
bak('yüzey çok sapıyorsa veri yok', al({ yuzey: 18 }) === null);
bak('Marmara dışarıda', al({ bolge: 'MARMARA' }) === null);
bak('uzak noktada veri yok', al({}, bugun, 37.5) === null);
let bozuk = false; try { dp._coz(zlib.gzipSync(Buffer.from('bozuk dosya'))); } catch (e) { bozuk = true; }
bak('bozuk dosya reddedilir', bozuk);
process.exit(hata ? 1 : 0);
