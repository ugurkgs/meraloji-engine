// ═══════════════════════════════════════════════════════════════════════════
// MERALOJİ — KABARTMA (Mera Tarama maketinin kara yüksekliği ve deniz dibi)
// ═══════════════════════════════════════════════════════════════════════════
// Yalnız ÇİZİM içindir: puana, taramaya ve ekranda yazan derinliğe girmez.
//
// Kaynak, puandaki derinlikle aynı sırayı izler:
//   Hazar            → hazar.js ızgarası (deniz) + Terrain Tiles (kara; yüzey -29 m)
//   EMODnet alanı    → EMODnet DTM, WCS 2.0.1, ~115 m hücre (kara dahil)
//   dünyanın kalanı  → Terrain Tiles (AWS açık veri, terrarium; denizi ETOPO1, kabadır)
// Kaynak yanıt vermezse null döner; uygulama o zaman denizi kapalı çizer, dip UYDURULMAZ.
// ═══════════════════════════════════════════════════════════════════════════
'use strict';

const zlib = require('zlib');

const KM_ENLEM = 111.32;
const BOY = { 3: 129, 5: 129, 10: 161, 20: 193 };   // ızgaranın kenarındaki nokta sayısı
const YARICAPLAR = Object.keys(BOY).map(Number);

const sinirla = (v, a, b) => Math.max(a, Math.min(b, v));

/** Sıkıştırılmamış, karolu ya da şeritli, 32 bit ondalıklı GeoTIFF (EMODnet WCS'in verdiği). */
function tiffOku(b) {
    const le = b.toString('latin1', 0, 2) === 'II';
    if (!le && b.toString('latin1', 0, 2) !== 'MM') throw new Error('TIFF değil');
    const u16 = o => le ? b.readUInt16LE(o) : b.readUInt16BE(o);
    const u32 = o => le ? b.readUInt32LE(o) : b.readUInt32BE(o);
    const f32 = o => le ? b.readFloatLE(o) : b.readFloatBE(o);
    const f64 = o => le ? b.readDoubleLE(o) : b.readDoubleBE(o);
    const BAYT = { 3: 2, 4: 4, 5: 8, 12: 8 };
    const ifd = u32(4), et = {};
    for (let i = 0, n = u16(ifd); i < n; i++) {
        const o = ifd + 2 + 12 * i, tur = u16(o + 2), say = u32(o + 4), bt = BAYT[tur];
        if (!bt) continue;
        const yer = bt * say <= 4 ? o + 8 : u32(o + 8), d = [];
        for (let k = 0; k < say; k++) d.push(tur === 3 ? u16(yer + 2 * k) : tur === 12 ? f64(yer + 8 * k) : u32(yer + bt * k));
        et[u16(o)] = d;
    }
    const w = et[256][0], h = et[257][0];
    if ((et[259] || [1])[0] !== 1 || et[258][0] !== 32 || (et[339] || [1])[0] !== 3) throw new Error('beklenmeyen TIFF biçimi');
    if (!(w > 1 && h > 1 && w * h < 4e6)) throw new Error('beklenmeyen TIFF boyutu');
    const kw = et[322] ? et[322][0] : w, kh = et[323] ? et[323][0] : (et[278] || [h])[0];
    const yerler = et[324] || et[273], m = et[34264];
    if (!m || !yerler) throw new Error('TIFF konumu yok');
    const v = new Float32Array(w * h), enine = Math.ceil(w / kw);
    yerler.forEach((yer, k) => {
        const x0 = (k % enine) * kw, y0 = Math.floor(k / enine) * kh;
        for (let y = 0; y < kh && y0 + y < h; y++) for (let x = 0; x < kw && x0 + x < w; x++) v[(y0 + y) * w + x0 + x] = f32(yer + 4 * (y * kw + x));
    });
    return { w, h, v, lon0: m[3], lat0: m[7], dLon: m[0], dLat: -m[5] };   // lon0, lat0: kuzeybatı köşe
}

/** 8 bit RGB/RGBA, geçmesiz PNG. */
function pngOku(b) {
    if (b.readUInt32BE(0) !== 0x89504e47) throw new Error('PNG değil');
    let o = 8, w = 0, h = 0, k = 0; const p = [];
    while (o + 8 <= b.length) {
        const n = b.readUInt32BE(o), ad = b.toString('latin1', o + 4, o + 8);
        if (ad === 'IHDR') {
            w = b.readUInt32BE(o + 8); h = b.readUInt32BE(o + 12);
            k = { 2: 3, 6: 4 }[b[o + 17]];
            if (b[o + 16] !== 8 || !k || b[o + 20] !== 0 || w > 1024 || h > 1024) throw new Error('beklenmeyen PNG biçimi');
        } else if (ad === 'IDAT') p.push(b.subarray(o + 8, o + 8 + n));
        else if (ad === 'IEND') break;
        o += 12 + n;
    }
    const s = w * k, ham = zlib.inflateSync(Buffer.concat(p), { maxOutputLength: (s + 1) * h }), d = Buffer.alloc(s * h);
    if (ham.length !== (s + 1) * h) throw new Error('eksik PNG');
    for (let y = 0; y < h; y++) {
        const f = ham[y * (s + 1)];
        for (let x = 0; x < s; x++) {
            const a = x >= k ? d[y * s + x - k] : 0, u = y ? d[(y - 1) * s + x] : 0, c = x >= k && y ? d[(y - 1) * s + x - k] : 0;
            let t = 0;
            if (f === 1) t = a; else if (f === 2) t = u; else if (f === 3) t = (a + u) >> 1;
            else if (f === 4) { const q = a + u - c, pa = Math.abs(q - a), pb = Math.abs(q - u), pc = Math.abs(q - c); t = pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
            d[y * s + x] = (ham[y * (s + 1) + 1 + x] + t) & 255;
        }
    }
    return { w, h, k, d };
}

const cr = (a, b, c, d, t) => b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
/** Izgaradan yumuşak (kübik) okuma; çevredeki dört hücrenin dışına taşmaz. */
function kubik(al, x, y) {
    const i = Math.floor(x), j = Math.floor(y), s = x - i, t = y - j, r = [];
    for (let k = -1; k < 3; k++) r.push(cr(al(i - 1, j + k), al(i, j + k), al(i + 1, j + k), al(i + 2, j + k), s));
    const a = al(i, j), b = al(i + 1, j), c = al(i, j + 1), d = al(i + 1, j + 1);
    return sinirla(cr(r[0], r[1], r[2], r[3], t), Math.min(a, b, c, d), Math.max(a, b, c, d));
}

async function indir(url, ms) {
    const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return Buffer.from(await r.arrayBuffer());
}

/** (lat, lon) → metre okuyan işlev */
async function emodnet(lat, lon, dLat, dLon) {
    const p = .004, a = v => v.toFixed(5);
    const t = tiffOku(await indir('https://ows.emodnet-bathymetry.eu/wcs?service=WCS&version=2.0.1&request=GetCoverage&CoverageId=emodnet__mean'
        + `&subset=Lat(${a(lat - dLat - p)},${a(lat + dLat + p)})&subset=Long(${a(lon - dLon - p)},${a(lon + dLon + p)})&format=image/tiff`, 12000));
    let bos = 0;
    for (const v of t.v) if (!(Math.abs(v) < 12000)) bos++;
    if (bos > t.v.length * .02) throw new Error('alanın bir kısmında veri yok');
    const al = (x, y) => { const v = t.v[sinirla(y, 0, t.h - 1) * t.w + sinirla(x, 0, t.w - 1)]; return Math.abs(v) < 12000 ? v : 0; };
    return (la, lo) => kubik(al, (lo - t.lon0) / t.dLon - .5, (t.lat0 - la) / t.dLat - .5);
}

async function karolar(lat, lon, dLat, dLon, km) {
    const z = km <= 5 ? 12 : km <= 10 ? 11 : 10, D = 256 * 2 ** z;
    const X = lo => (lo + 180) / 360 * D, Y = la => { const r = la * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * D; };
    const x0 = Math.floor((X(lon - dLon) - 3) / 256), x1 = Math.floor((X(lon + dLon) + 3) / 256), y0 = Math.floor((Y(lat + dLat) - 3) / 256), y1 = Math.floor((Y(lat - dLat) + 3) / 256);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 16) throw new Error('çok fazla karo');
    const k = new Map(), is = [], m = 2 ** z;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) is.push(indir(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${(x % m + m) % m}/${y}.png`, 10000).then(b => k.set(x + '_' + y, pngOku(b))));
    await Promise.all(is);
    const al = (x, y) => { const t = k.get(Math.floor(x / 256) + '_' + Math.floor(y / 256)); if (!t) return 0; const o = ((y & 255) * t.w + (x & 255)) * t.k; return t.d[o] * 256 + t.d[o + 1] + t.d[o + 2] / 256 - 32768; };
    return (la, lo) => kubik(al, X(lo) - .5, Y(la) - .5);
}

/**
 * @param {{hazarDerinlik:Function, emodnetMi:Function}} k
 * @returns {Promise<{n:number, km:number, h:string}>} h: base64, Int16 küçük uçlu, metre; ilk satır kuzey
 */
async function kabartma(lat, lon, yaricap, k) {
    const n = BOY[yaricap], km = yaricap * 1.03;
    const dLat = km / KM_ENLEM, dLon = dLat / Math.cos(lat * Math.PI / 180);
    const hz = k.hazarDerinlik(lat, lon);
    let oku;
    if (hz !== undefined) {
        // Hazar: derinlik 0,005° ızgaradan (yüzeye göre), kara okyanusa göre ölçülü → 29 m eklenir.
        const kara = await karolar(lat, lon, dLat, dLon, yaricap);
        const A = .005, al = (x, y) => { const d = k.hazarDerinlik((y + .5) * A, (x + .5) * A); return d < 0 ? d : 0; };
        oku = (la, lo) => { const d = k.hazarDerinlik(la, lo); return d < 0 ? Math.min(-1, kubik(al, lo / A - .5, la / A - .5)) : Math.max(1, kara(la, lo) + 29); };
    } else oku = k.emodnetMi(lat, lon) ? await emodnet(lat, lon, dLat, dLon) : await karolar(lat, lon, dLat, dLon, yaricap);
    const b = Buffer.alloc(n * n * 2);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        b.writeInt16LE(Math.round(sinirla(oku(lat + dLat * (1 - 2 * y / (n - 1)), lon + dLon * (2 * x / (n - 1) - 1)), -12000, 9000)), 2 * (y * n + x));
    }
    return { n, km, h: b.toString('base64') };
}

/**
 * GET /api/scan-relief?lat&lon&radius — giriş istemez: ücretsiz kullanıcı da maketi görür.
 * Puan, tür ve nokta derinliği DÖNMEZ. Alınamazsa 503; uygulama maketi dipsiz çizer.
 * @param {{NodeCache:Function, hazarDerinlik:Function, emodnetMi:Function}} k
 */
function kabartmaUcu(k) {
    const onbellek = new k.NodeCache({ stdTTL: 604800, checkperiod: 7200, maxKeys: 300, useClones: false });
    const suren = new Map();   // aynı alana eş zamanlı istekler tek indirmeyi bekler
    return async (req, res) => {
        const lat = parseFloat(req.query.lat), lon = parseFloat(req.query.lon), yaricap = Number(req.query.radius);
        if (!(Math.abs(lat) <= 80 && Math.abs(lon) <= 180)) return res.status(400).json({ error: 'lat ve lon geçersiz' });
        if (!YARICAPLAR.includes(yaricap)) return res.status(400).json({ error: 'radius geçersiz' });
        const ck = `${lat.toFixed(4)}_${lon.toFixed(4)}_${yaricap}`;
        try {
            let v = onbellek.get(ck);
            if (!v) {
                let is = suren.get(ck);
                if (!is) {
                    if (suren.size >= 12) return res.status(503).json({ error: 'relief_unavailable' });
                    is = kabartma(lat, lon, yaricap, k);
                    suren.set(ck, is);
                    is.finally(() => suren.delete(ck)).catch(() => { });
                }
                v = await is;
                try { onbellek.set(ck, v); } catch (e) { /* önbellek dolu */ }
            }
            res.set('Cache-Control', 'private, max-age=604800');
            res.json(v);
        } catch (e) {
            console.log(`[KABARTMA] alınamadı: ${e.message}`);
            res.status(503).json({ error: 'relief_unavailable' });
        }
    };
}

module.exports = { kabartma, kabartmaUcu, YARICAPLAR, tiffOku, pngOku };
