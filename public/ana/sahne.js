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
    var kis = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

    // ── telefon ──
    var saat = 7, secili = 'karagoz';
    $('turler').innerHTML = Object.keys(GUN).map(function (k) { return '<li data-k="' + k + '"><button type="button"><span>' + GUN[k][0] + '</span><b class="skor"></b></button></li>'; }).join('');
    function pencere(h) { return h >= 7 && h <= 9 ? M.pencere[0] : h >= 17 && h <= 19 ? M.pencere[1] : h > 9 && h < 17 ? M.pencere[2] : M.pencere[3]; }
    function yaz() {
        var h = saat, d = GUN[secili][1], s = (h < 10 ? '0' : '') + h + ':00', X = function (i) { return i / 23 * 300; }, Y = function (v) { return 78 - (v - 28) / 54 * 72; };
        $('saat').textContent = $('durum-saat').textContent = s; $('pencere').textContent = pencere(h);
        $('halka-n').textContent = d[h]; $('halka').style.strokeDashoffset = 150.8 * (1 - d[h] / 100);
        $('kaydir').setAttribute('aria-valuetext', s + ', ' + GUN[secili][0] + ' ' + d[h]);
        $('gokler').dataset.an = h < 6 || h > 19 ? 'gece' : h < 10 ? 'safak' : h < 17 ? 'gunduz' : 'aksam';
        var p = 'M0 ' + Y(d[0]); for (var i = 1; i < 24; i++) { var a = X(i - 1), b = X(i), o = (a + b) / 2; p += 'C' + [o, Y(d[i - 1]), o, Y(d[i]), b, Y(d[i])].map(function (n) { return n.toFixed(1); }).join(' '); }
        $('egri').innerHTML = '<path d="' + p + 'V84H0Z" fill="#00d4ff1f"/><path d="' + p + '" fill="none" stroke="#00D4FF" stroke-width="2.5" vector-effect="non-scaling-stroke"/><path d="M' + X(h) + ' 0V84" stroke="#fff" stroke-width="1.5" vector-effect="non-scaling-stroke"/><path d="M' + X(h) + ' ' + Y(d[h]) + 'h.01" stroke="#fff" stroke-width="16" stroke-linecap="round" vector-effect="non-scaling-stroke"/>';
        var sira = Object.keys(GUN).sort(function (a, b) { return GUN[b][1][h] - GUN[a][1][h]; });
        her($('turler').children, function (l) { var k = l.dataset.k; l.style.transform = 'translateY(' + sira.indexOf(k) * 50 + 'px)'; l.querySelector('b').textContent = GUN[k][1][h]; l.firstChild.setAttribute('aria-pressed', k === secili); });
    }
    yaz();
    $('kaydir').addEventListener('input', function () { saat = +this.value; yaz(); });
    $('turler').addEventListener('click', function (e) { var l = e.target.closest('li'); if (l) { secili = l.dataset.k; yaz(); } });

    // ── iki gün ──
    $('ayir').addEventListener('input', function () { $('kiyas').style.setProperty('--x', kis(+this.value, 4, 96) + '%'); });

    // ── üst çubuk: kaydırma dinleyicisi yok, sayfa kaydırırken hiçbir betik çalışmaz ──
    new IntersectionObserver(function (l) { $('ust').classList.toggle('dolu', !l[0].isIntersecting); }).observe($('tepe'));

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

    // ── Av Modu: altı saatlik pencere ──
    $('alti').innerHTML = '<linearGradient id="g4" x2="0" y2="1"><stop stop-color="#00D4FF" stop-opacity=".3"/><stop offset="1" stop-color="#00D4FF" stop-opacity="0"/></linearGradient><path d="M0 58C60 60 110 52 165 54S215 20 262 18S350 24 400 14V70H0Z" fill="url(#g4)"/><path d="M0 58C60 60 110 52 165 54S215 20 262 18S350 24 400 14" fill="none" stroke="#00D4FF" stroke-width="2.5"/><path d="M183 4V70M217 4V70" stroke="#FFD500" stroke-width="1.5" stroke-dasharray="3 4"/>'
        + ['12:00', '14:00', '16:00', '18:00'].map(function (s, i) { return '<text x="' + i * 400 / 3 + '" y="92" font-size="14" style="fill:#8299B8" text-anchor="' + ['start', 'middle', 'middle', 'end'][i] + '">' + s + '</text>'; }).join('');

    // ── alttaki indirme çubuğu: sayfadaki düğme görünmüyorken ──
    var gorunen = new Set(), mo = new IntersectionObserver(function (l) { l.forEach(function (e) { e.isIntersecting ? gorunen.add(e.target) : gorunen.delete(e.target); }); $('mob').classList.toggle('acik', !gorunen.size); });
    her(document.querySelectorAll('main .play'), function (a) { mo.observe(a); });
})();
