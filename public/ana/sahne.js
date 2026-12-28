// Ana sayfa. Türkçe (/) ve İngilizce (/en/) sayfa aynı dosyayı kullanır;
// metinler sayfadaki METIN nesnesinden gelir. Değişince sayfalardaki ?v= artırılır.
(function () {
    var M = window.METIN;
    // Skorlar tools/motor.js ile hesaplandı (Karaburun, 8 Kasım, su 19°, varsayım koşullar).
    var GUN = {
        karagoz: [M.tur[0], [67,67,67,67,67,67,67,78,78,64,59,59,59,59,59,59,60,59,72,78,67,67,67,67]],
        levrek: [M.tur[1], [61,61,61,61,61,61,61,71,71,58,54,53,53,53,53,53,54,54,65,71,61,61,61,61]],
        eskina: [M.tur[2], [75,75,75,75,75,75,75,67,67,60,60,60,60,60,60,60,60,60,67,67,75,75,75,75]],
        mirmir: [M.tur[3], [54,54,54,54,54,54,54,59,59,55,51,35,35,35,35,35,51,51,54,59,54,54,54,54]]
    };
    var $ = function (i) { return document.getElementById(i); }, her = function (l, f) { [].forEach.call(l, f); };
    var az = matchMedia('(prefers-reduced-motion:reduce)').matches;
    var kis = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

    // ── telefon ──
    var saat = 7, gosterilen = az ? 7 : 5.2, secili = 'karagoz', dokundu = false;
    $('turler').innerHTML = Object.keys(GUN).map(function (k) { return '<li data-k="' + k + '"><button type="button"><span>' + GUN[k][0] + '</span><b class="skor"></b></button></li>'; }).join('');
    function pencere(h) { return h >= 7 && h <= 9 ? M.pencere[0] : h >= 17 && h <= 19 ? M.pencere[1] : h > 9 && h < 17 ? M.pencere[2] : M.pencere[3]; }
    function yaz() {
        var h = saat, d = GUN[secili][1], s = (h < 10 ? '0' : '') + h + ':00', X = function (i) { return i / 23 * 300; }, Y = function (v) { return 78 - (v - 28) / 54 * 72; };
        $('saat').textContent = $('durum-saat').textContent = s; $('pencere').textContent = pencere(h);
        $('halka-n').textContent = d[h]; $('halka').style.strokeDashoffset = 150.8 * (1 - d[h] / 100);
        $('kaydir').setAttribute('aria-valuetext', s + ', ' + GUN[secili][0] + ' ' + d[h]);
        var p = 'M0 ' + Y(d[0]); for (var i = 1; i < 24; i++) { var a = X(i - 1), b = X(i), o = (a + b) / 2; p += 'C' + [o, Y(d[i - 1]), o, Y(d[i]), b, Y(d[i])].map(function (n) { return n.toFixed(1); }).join(' '); }
        $('egri').innerHTML = '<path d="' + p + 'V84H0Z" fill="#00d4ff1f"/><path d="' + p + '" fill="none" stroke="#00D4FF" stroke-width="2.5" vector-effect="non-scaling-stroke"/><path d="M' + X(h) + ' 0V84" stroke="#fff" stroke-width="1.5" vector-effect="non-scaling-stroke"/><path d="M' + X(h) + ' ' + Y(d[h]) + 'h.01" stroke="#fff" stroke-width="16" stroke-linecap="round" vector-effect="non-scaling-stroke"/>';
        var sira = Object.keys(GUN).sort(function (a, b) { return GUN[b][1][h] - GUN[a][1][h]; });
        her($('turler').children, function (l) { var k = l.dataset.k; l.style.transform = 'translateY(' + sira.indexOf(k) * 50 + 'px)'; l.querySelector('b').textContent = GUN[k][1][h]; l.firstChild.setAttribute('aria-pressed', k === secili); });
    }
    yaz();
    $('kaydir').addEventListener('input', function () { dokundu = true; saat = +this.value; yaz(); uyan(); });
    $('turler').addEventListener('click', function (e) { var l = e.target.closest('li'); if (l) { secili = l.dataset.k; yaz(); } });

    // ── iki gün ──
    var ayir = .5;
    $('ayir').addEventListener('input', function () { ayir = kis(this.value / 100, .04, .96); $('kiyas').style.setProperty('--x', ayir * 100 + '%'); uyan(); });

    // ── iniş: kaydırma konumu → derinlik 0..5 ──
    var derin = 0, dHedef = 0, inis = $('veri'), adim = $('adim').children, olcer = $('olcer').children, son = 0;
    function yer() {
        $('ust').classList.toggle('dolu', scrollY > 24);
        var r = inis.getBoundingClientRect(), x = kis(-r.top / (r.height - innerHeight), 0, 1) * 5.6 - .3; dHedef = kis(x, 0, 5);
        var i = Math.round(dHedef);
        if (i !== son) { son = i; her(adim, function (l, k) { l.classList.toggle('on', k === i); }); her(olcer, function (l, k) { k === i ? l.firstChild.setAttribute('aria-current', 'step') : l.firstChild.removeAttribute('aria-current'); }); }
        uyan();
    }
    her(olcer, function (l, k) { l.firstChild.type = 'button'; l.firstChild.addEventListener('click', function () { scrollTo({ top: inis.offsetTop + (k + .3) / 5.6 * (inis.offsetHeight - innerHeight) }); }); });
    addEventListener('scroll', yer, { passive: true }); addEventListener('resize', yer);

    // ── deniz tuvalleri: ekrana yaklaşınca kurulur, yalnız görünürken çizilir ──
    var H = window.DENIZ && DENIZ.hava, dar = function () { return innerWidth < 860; };
    var T = [
        ['c-acilis', false, function () {
            gosterilen += (saat - gosterilen) * (dokundu ? .14 : .022); if (az || Math.abs(saat - gosterilen) < .01) gosterilen = saat;
            var g = (gosterilen - 7.82) / 10.33; return { ufuk: dar() ? .36 : .40, a: H(gosterilen, .75, .4, 0, dar() ? .22 - g * .34 : .30 - g * .5) };
        }],
        ['c-kiyas', false, function () { return { ufuk: dar() ? .56 : .50, ayrim: ayir, a: H(8.0, .55, .38, 0, -.22), b: H(7.6, 2.9, .85, 1, .2) }; }],
        ['c-inis', true, function () { derin += (dHedef - derin) * (az ? 1 : .16); return { d: derin, a: H(9.6, .9, .45 + .2 * kis(1.8 - derin, 0, 1), 0, .3) }; }],
        ['c-son', false, function () { return { ufuk: .36, a: H(17.75, .8, .42, 0, dar() ? .08 : .3) }; }]
    ].map(function (a) { return { el: $(a[0]), inis: a[1], o: a[2], gor: false }; });
    var tek = false;
    function kare(o, t) {
        if (o.ciz === undefined) { o.ciz = H ? DENIZ.kur(o.el, o.inis) : false; if (!o.ciz) { o.el.style.display = 'none'; o.el.parentNode.classList.add('sabit'); } }
        if (o.ciz) o.agir = o.ciz(t, o.o(), az);
    }
    // Hareket istemeyen ziyaretçide yalnız bir şey değişince tek kare çizilir.
    var canli = 0; // zayıf cihazda son dokunuştan sonra kısa süre çizilir
    function uyan() { canli = performance.now() + 1200; if (az && !tek) { tek = true; requestAnimationFrame(function () { tek = false; T.forEach(function (o) { if (o.gor) kare(o, 12); }); }); } }
    var gz = new IntersectionObserver(function (l) { l.forEach(function (e) { T.forEach(function (o) { if (o.el === e.target) o.gor = e.isIntersecting; }); }); uyan(); }, { rootMargin: '120px' });
    T.forEach(function (o) { gz.observe(o.el); });
    if (!az) { var once = 0; (function dongu(ms) { requestAnimationFrame(dongu); if (ms - once < 30) return; once = ms; T.forEach(function (o) { if (o.gor && (!o.agir || ms < canli)) kare(o, ms / 1000 + 12); }); })(0); }
    yer();

    // ── radar: karagöz, 07:00 (tek saat; ağırlık okunmaz) ──
    var AD = M.eksen, DG = [80, 100, 59, 100, 44];
    var nk = function (i, r) { var a = -Math.PI / 2 + i * Math.PI * .4; return [270 + Math.cos(a) * r, 246 + Math.sin(a) * r]; };
    var cok = function (f) { return [0, 1, 2, 3, 4].map(function (i) { return nk(i, f(i)).map(Math.round).join(); }).join(' '); };
    function radar(s) {
        $('radar').innerHTML = '<defs><radialGradient id="rg" gradientUnits="userSpaceOnUse" cx="270" cy="246" r="165"><stop stop-color="#00D4FF" stop-opacity=".05"/><stop offset="1" stop-color="#00D4FF" stop-opacity=".42"/></radialGradient></defs>'
            + [165, 132, 99, 66, 33].map(function (r) { return '<polygon points="' + cok(function () { return r; }) + '" fill="none" stroke="#fff" stroke-opacity="' + (r === 165 ? .3 : .11) + '"/>'; }).join('')
            + AD.map(function (a, i) { var p = nk(i, 165), q = nk(i, 190); return '<path d="M270 246L' + p.join(' ') + '" stroke="' + (i === s ? '#00D4FF' : '#ffffff1f') + '" stroke-width="' + (i === s ? 2 : 1) + '"/><text x="' + q[0] + '" y="' + (q[1] + 6) + '" font-size="17" font-weight="' + (i === s ? 600 : 400) + '" style="fill:' + (i === s ? '#00D4FF' : '#AFC1D8') + '" text-anchor="' + ['middle', 'start', 'start', 'end', 'end'][i] + '">' + a + '</text>'; }).join('')
            + '<polygon points="' + cok(function (i) { return DG[i] * 1.65; }) + '" fill="url(#rg)" stroke="#00D4FF" stroke-width="2" stroke-linejoin="round"/>'
            + DG.map(function (d, i) { var p = nk(i, d * 1.65); return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (i === s ? 7 : 3.5) + '" fill="' + (i === s ? '#fff' : '#00D4FF') + '"/>'; }).join('')
            + '<text x="270" y="452" text-anchor="middle" font-size="15" style="fill:#8299B8">' + M.radarNot + '</text>';
        her($('eksen').children, function (l, i) { l.firstChild.setAttribute('aria-pressed', i === s); });
    }
    her($('eksen').children, function (l, i) { l.firstChild.type = 'button'; l.addEventListener('click', function () { radar(i); }); l.addEventListener('pointerenter', function () { radar(i); }); });
    radar(1);

    // ── eğriler: sayı yok, yalnız biçim ──
    function can(m, s) { var p = ''; for (var x = 0; x <= 560; x += 5) p += (p ? 'L' : 'M') + x + ' ' + (215 - 165 * Math.exp(-Math.pow((x - m) / s, 2) / 2)).toFixed(1); return p; }
    function alan(m, s, r, id) { return '<linearGradient id="' + id + '" x2="0" y2="1"><stop stop-color="' + r + '" stop-opacity=".34"/><stop offset="1" stop-color="' + r + '" stop-opacity="0"/></linearGradient><path d="' + can(m, s) + 'V215H0Z" fill="url(#' + id + ')"/><path d="' + can(m, s) + '" fill="none" stroke="' + r + '" stroke-width="2.5"/>'; }
    var ad = function (x, t, r, a) { return '<text x="' + x + '" y="34" font-size="17" font-weight="600" text-anchor="' + a + '" style="fill:' + r + '">' + t + '</text>'; };
    var zemin = '<path d="M0 215.5H560" stroke="#fff" stroke-opacity=".25"/><text x="0" y="242" font-size="15" style="fill:#8299B8">' + M.soguk + '</text><text x="560" y="242" font-size="15" text-anchor="end" style="fill:#8299B8">' + M.sicak + '</text>';
    $('egri1').innerHTML = zemin + alan(370, 105, '#00D4FF', 'g1') + alan(140, 32, '#F4F8FC', 'g2') + ad(140, M.dar, '#F4F8FC', 'middle') + ad(370, M.genis, '#00D4FF', 'middle');
    $('egri2').innerHTML = zemin + '<path d="' + can(355, 72) + '" fill="none" stroke="#AFC1D8" stroke-width="2" stroke-dasharray="2 7" stroke-linecap="round"/>' + alan(275, 72, '#00D4FF', 'g3') + ad(268, M.bugun, '#00D4FF', 'end') + ad(366, M.kitap, '#AFC1D8', 'start');

    // ── bölge tarama: gerçek kıyı (GSHHG), Karaburun yarımadası ──
    var P = [[0,-5,0],[-3.33,-3.33,1],[-1.67,-3.33,0],[0,-3.33,0],[1.67,-3.33,0],[3.33,-3.33,0],[-3.33,-1.67,1],[-1.67,-1.67,0],[0,-1.67,0],[1.67,-1.67,0],[3.33,-1.67,0],[-5,0,1],[-3.33,0,1],[-1.67,0,1],[0,0,1],[1.67,0,1],[3.33,0,0],[5,0,0],[-3.33,1.67,1],[-1.67,1.67,1],[0,1.67,1],[1.67,1.67,0],[3.33,1.67,0],[-3.33,3.33,1],[-1.67,3.33,0],[0,3.33,0],[1.67,3.33,0],[3.33,3.33,0],[0,5,0]];
    $('harita').innerHTML = '<circle cx="325" cy="325" r="250" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.6"/>'
        + P.map(function (p, i) { var c = 'cx="' + (6.5 + p[0]) * 50 + '" cy="' + (6.5 - p[1]) * 50 + '"'; return p[2] ? (i === 12 ? '<circle ' + c + ' r="24" fill="none" stroke="#fff" stroke-width="2"/>' : '') + '<circle ' + c + ' r="' + (i === 12 ? 12 : 8) + '" fill="' + (i === 12 ? '#fff' : '#00D4FF') + '"/>' : '<circle ' + c + ' r="3" fill="#fff" fill-opacity=".35"/>'; }).join('');

    // ── Av Modu: altı saatlik pencere ──
    $('alti').innerHTML = '<linearGradient id="g4" x2="0" y2="1"><stop stop-color="#00D4FF" stop-opacity=".3"/><stop offset="1" stop-color="#00D4FF" stop-opacity="0"/></linearGradient><path d="M0 58C60 60 110 52 165 54S215 20 262 18S350 24 400 14V70H0Z" fill="url(#g4)"/><path d="M0 58C60 60 110 52 165 54S215 20 262 18S350 24 400 14" fill="none" stroke="#00D4FF" stroke-width="2.5"/><path d="M183 4V70M217 4V70" stroke="#FFD500" stroke-width="1.5" stroke-dasharray="3 4"/>'
        + ['12:00', '14:00', '16:00', '18:00'].map(function (s, i) { return '<text x="' + i * 400 / 3 + '" y="92" font-size="14" style="fill:#8299B8" text-anchor="' + ['start', 'middle', 'middle', 'end'][i] + '">' + s + '</text>'; }).join('');

    // ── alttaki indirme çubuğu: sayfadaki düğme görünmüyorken ──
    var gorunen = new Set(), mo = new IntersectionObserver(function (l) { l.forEach(function (e) { e.isIntersecting ? gorunen.add(e.target) : gorunen.delete(e.target); }); $('mob').classList.toggle('acik', !gorunen.size); });
    her(document.querySelectorAll('main .play'), function (a) { mo.observe(a); });
})();
