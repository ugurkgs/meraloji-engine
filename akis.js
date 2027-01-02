'use strict';
/**
 * ANALİZ AKIŞI: /api/forecast?akis=1 [2027-01-02]
 *
 * Uygulamanın bekleme ekranı hangi kaynağın GERÇEKTEN geldiğini göstersin diye, her kaynak yanıt verdiği anda
 * küçük bir olay gider (SSE, /api/scan ile aynı biçim). Son olay yanıtın kendisidir:
 *     data: {"t":"son","kod":200,"v":{...}}
 *
 * `akis=1` göndermeyen istemci için HİÇBİR ŞEY değişmez. İlk olaydan önce biten yanıtlar (kota 403, 400,
 * önbellek, iç bölge) akış istense de düz JSON ve kendi durum koduyla gider; istemci içerik türüne bakar.
 * Olaylardaki değerler ham kaynağın şu anki saatidir; ekranda kalan değer her zaman son olaydakidir.
 */
const sayi = v => typeof v === 'number' && Number.isFinite(v);

/** Yanıttaki gerçek sayı adedi: ekrandaki "değer okundu" sayacı bundan toplanır. */
function say(v) {
    if (sayi(v)) return 1;
    if (Array.isArray(v)) return v.reduce((t, x) => t + say(x), 0);
    if (v && typeof v === 'object') return Object.values(v).reduce((t, x) => t + say(x), 0);
    return 0;
}

/** Noktanın yerel saatine denk gelen saatlik satır; yoksa -1. */
function simdiki(d, simdi = Date.now()) {
    const t = d?.hourly?.time;
    if (!Array.isArray(t)) return -1;
    return t.indexOf(new Date(simdi + (d.utc_offset_seconds || 0) * 1000).toISOString().slice(0, 13) + ':00');
}

function al(d, ad, i) { const v = d.hourly[ad]?.[i]; return sayi(v) ? v : undefined; }

/** Ham kaynak yanıtı → ekrana giden olay. null: gösterilecek veri yok, olay gitmez. */
const OLAY = {
    hava(d, simdi) {
        if (!d || d.error || !d.hourly) return null;
        const i = simdiki(d, simdi), o = { n: say(d.hourly) + say(d.daily) };
        if (i >= 0) Object.assign(o, { ruzgar: al(d, 'wind_speed_10m', i), yon: al(d, 'wind_direction_10m', i), bulut: al(d, 'cloud_cover', i), yagis: al(d, 'precipitation', i) });
        return o;
    },
    deniz(d, simdi) {
        if (!d || d.error || !d.hourly) return null;
        const i = simdiki(d, simdi);
        if (i < 0 || al(d, 'wave_height', i) === undefined) return null;   // karada deniz verisi boş gelir
        return { n: say(d.hourly) + say(d.daily), dalga: al(d, 'wave_height', i), periyot: al(d, 'wave_period', i), yon: al(d, 'wave_direction', i), isi: al(d, 'sea_surface_temperature', i) };
    },
    derinlik(h) { return sayi(h) && h < 0 ? { n: 1, m: Math.abs(h) } : null; },
    modeller(d) { const n = say(d); return n ? { n } : null; }
};

/** @returns {(ad: string, soz: Promise, kur?: Function) => Promise} sözü değiştirmeden izleyen fonksiyon */
function akisKur(req, res) {
    if (req.query.akis !== '1') return (ad, soz) => soz;
    let acik = false, bitti = false;
    const duzJson = res.json.bind(res);
    const yaz = o => { if (!bitti && !res.writableEnded && !res.destroyed) res.write(`data: ${JSON.stringify(o)}\n\n`); };
    res.json = govde => {
        if (!acik) { bitti = true; return duzJson(govde); }
        if (bitti) return res;
        // Başlık çoktan gitti: durum kodu artık yalnız bu alanda taşınır (res.status değeri saklar, hata vermez).
        yaz({ t: 'son', kod: res.statusCode, v: govde });
        bitti = true; res.end();
        return res;
    };
    return (ad, soz, kur) => Promise.resolve(soz).then(v => {
        try {
            const o = bitti ? null : (kur || OLAY[ad])(v);
            if (o) {
                if (!acik) {
                    acik = true;
                    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
                }
                yaz({ t: ad, ...o });
            }
        } catch (e) { console.error('[AKIŞ]', ad, e.message); }
        return v;
    });
}

/** Klorofil yalnız PRO ve deneme hakkı olana gider. */
function klorofilOlayi(d, pro) {
    const c = d?.chlorophyll, v = sayi(c) ? c : c?.value;
    return pro && sayi(v) ? { n: 1, deger: v } : null;
}

module.exports = { akisKur, klorofilOlayi,OLAY, say, simdiki };
