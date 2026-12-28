// ── SİTE SAYACI + PLAY KAYNAK ETİKETİ [2026-09-11, ortak dosya 2026-12-28] ──
// Ana sayfalar, balık sayfaları, nedir, nasil-calisir ve pricing bunu yükler.
// 1) Ziyaretçi ?utm_source=…&utm_campaign=… ile geldiyse değerler Google Play
//    bağlantılarına `referrer` olarak aktarılır; Play Console kurulumu o
//    kaynağa yazar. Etiket yoksa sayfanın kendi etiketi geçerlidir
//    (utm_source=meraloji.com, utm_campaign=<sayfa>).
// 2) /api/site-olay'a üç olay gider:
//      ziyaret → oturumun İLK sayfası (oturum başına bir kez)
//      sayfa   → aynı oturumda açılan sonraki her FARKLI sayfa (bir kez)
//      play    → Google Play bağlantısına tıklama
//    Yalnız sayı: çerez yok, kimlik yok (bkz. server.js SİTE SAYACI).
// fetch keepalive: Play'e geçerken sayfa kapansa da istek tamamlanır.
// sendBeacon KULLANILMADI — JSON gövdeli beacon Chrome'da reddediliyor.
// Ölçüm bozulsa bile bağlantılar çalışmaya devam eder.
// Bu dosya değişince sayfalardaki ?v= artırılır.
(function () {
    var PLAY = 'https://play.google.com/store/apps/details?id=com.meraloji.fish';
    var temiz = function (v) { return String(v || '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 40); };

    // '/' → anasayfa, '/en/' → en, '/balik/' → balik, '/balik/levrek' → balik-levrek
    // server.js SITE_SAYAC_SAYFALAR aynı adları bekler; tanımadığını "diger" sayar.
    var sayfa = location.pathname.replace(/\.html$/, '').replace(/(^|\/)index$/, '$1')
        .replace(/^\/+|\/+$/g, '').replace(/\//g, '-') || 'anasayfa';
    var kampanya = sayfa === 'en' ? 'anasayfa-en' : sayfa.replace(/^balik-/, '');

    var utm = {};
    try {
        var q = new URLSearchParams(location.search);
        ['utm_source', 'utm_medium', 'utm_campaign'].forEach(function (k) {
            var v = temiz(q.get(k));
            if (v) utm[k] = v;
        });
        // Play'den geri dönen ya da site içinde gezen ziyaretçi etiketini kaybetmesin
        if (utm.utm_source) sessionStorage.setItem('mrj_utm', JSON.stringify(utm));
        else utm = JSON.parse(sessionStorage.getItem('mrj_utm') || '{}');
    } catch (e) { }

    function olay(tur) {
        try {
            fetch('/api/site-olay', {
                method: 'POST', keepalive: true,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ olay: tur, sayfa: sayfa, kaynak: utm.utm_source || '', kampanya: utm.utm_campaign || '' })
            }).catch(function () { });
        } catch (e) { }
    }

    var ref = 'utm_source=' + (utm.utm_source || 'meraloji.com')
            + '&utm_medium=' + (utm.utm_medium || 'web')
            + '&utm_campaign=' + (utm.utm_campaign || kampanya);
    document.querySelectorAll('a[href^="' + PLAY + '"]').forEach(function (a) {
        a.href = PLAY + '&referrer=' + encodeURIComponent(ref);
        a.addEventListener('click', function () { olay('play'); });
    });

    try {
        var gorulen = JSON.parse(sessionStorage.getItem('mrj_sayfalar') || '[]');
        if (gorulen.indexOf(sayfa) < 0) {
            gorulen.push(sayfa);
            sessionStorage.setItem('mrj_sayfalar', JSON.stringify(gorulen));
            var ilk = !sessionStorage.getItem('mrj_ziyaret');
            sessionStorage.setItem('mrj_ziyaret', '1');
            olay(ilk ? 'ziyaret' : 'sayfa');
        }
    } catch (e) { olay('ziyaret'); }
})();
