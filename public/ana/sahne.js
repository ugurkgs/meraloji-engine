// Ana sayfa çizimleri. Türkçe (/) ve İngilizce (/en/) sayfa aynı dosyayı kullanır;
// metinler sayfadaki METIN nesnesinden gelir. Değişince sayfalardaki ?v= artırılır.
(function () {
    var M = window.METIN;
    // ── ÇİZİMLER ─────────────────────────────────────────────────────────
    // Skorlar tools/motor.js ile hesaplandı (Karaburun, 8 Kasım, su 19°, varsayım koşullar).
    var GUN = {
        karagoz: [M.tur[0], [67,67,67,67,67,67,67,78,78,64,59,59,59,59,59,59,60,59,72,78,67,67,67,67]],
        levrek: [M.tur[1], [61,61,61,61,61,61,61,71,71,58,54,53,53,53,53,53,54,54,65,71,61,61,61,61]],
        eskina: [M.tur[2], [75,75,75,75,75,75,75,67,67,60,60,60,60,60,60,60,60,60,67,67,75,75,75,75]],
        mirmir: [M.tur[3], [54,54,54,54,54,54,54,59,59,55,51,35,35,35,35,35,51,51,54,59,54,54,54,54]]
    };
    var $ = function (i) { return document.getElementById(i); };
    var az = matchMedia('(prefers-reduced-motion:reduce)').matches;
    var mix = function (a, b, f) { return a + (b - a) * f; };
    var cl = function (v) { return Math.max(0, Math.min(1, v)); };
    var rnd = function (i) { var x = Math.sin(i * 127.1 + 3.7) * 43758.5453; return x - Math.floor(x); };
    var BALIK = 'M44 10C36 2 24 1 12 8L1 2L4 10L1 18L12 12C24 19 36 18 44 10ZM30 3L20 0L15 6Z';

    // Saat → renk: gök tepesi, orta, ufuk, deniz üstü, ışık
    var PAL = [
        [0, [3,9,20], [6,20,40], [14,44,72], [10,40,66], 0],
        [5.8, [3,10,22], [8,28,52], [24,66,96], [14,50,78], 0],
        [6.9, [6,20,42], [22,62,94], [226,146,98], [40,92,118], .5],
        [7.9, [10,40,72], [40,104,140], [246,190,130], [44,112,142], 1],
        [9.5, [12,58,98], [28,100,146], [128,190,212], [26,106,146], 1],
        [15.5, [12,56,96], [28,98,144], [132,188,206], [26,104,144], 1],
        [17.4, [12,38,72], [58,86,118], [248,170,100], [46,96,122], 1],
        [18.3, [8,24,50], [44,52,86], [232,112,72], [40,70,100], .5],
        [19.4, [4,12,27], [10,30,58], [44,66,96], [16,46,76], 0],
        [24, [3,9,20], [6,20,40], [14,44,72], [10,40,66], 0]
    ];
    function renk(h) {
        var i = 0; while (i < PAL.length - 2 && h > PAL[i + 1][0]) i++;
        var a = PAL[i], b = PAL[i + 1], f = cl((h - a[0]) / (b[0] - a[0]));
        return [1, 2, 3, 4].map(function (k) { return a[k].map(function (v, q) { return mix(v, b[k][q], f); }); }).concat(mix(a[5], b[5], f));
    }
    function rgb(a, m, al) { return 'rgba(' + a.map(function (v) { return Math.round(v * m); }).join() + ',' + (al === undefined ? 1 : al) + ')'; }

    function balikci(c, x, y, s, egim, suya) {
        // Reels'teki usta balıkçı: ayakta, elinde kamış. Yüzü sola dönük (ayna).
        function L(w) { c.lineWidth = w; c.beginPath(); for (var i = 1; i < arguments.length; i++) i > 1 ? c.lineTo(arguments[i][0], arguments[i][1]) : c.moveTo(arguments[i][0], arguments[i][1]); c.stroke(); }
        var tx = mix(176, 164, egim), ty = mix(-262, -230, egim);
        [['rgba(255,222,160,.7)', 2.4, -1.6], ['#020812', 0, 0]].forEach(function (d) {
            c.save(); c.translate(x, y); c.scale(-s, s); c.translate(d[1], d[2]);
            c.fillStyle = c.strokeStyle = d[0]; c.lineCap = c.lineJoin = 'round';
            L(16, [-9,-2], [-11,-48], [-5,-90]); L(16, [15,-2], [12,-46], [4,-90]); L(9, [-12,-3], [4,-3]); L(9, [12,-3], [29,-3]);
            c.beginPath(); c.moveTo(-15,-156); c.quadraticCurveTo(-26,-120,-24,-70); c.lineTo(22,-70); c.quadraticCurveTo(24,-118,15,-156); c.quadraticCurveTo(0,-168,-15,-156); c.fill();
            L(13, [0,-148], [20,-120], [43,-130]);
            c.beginPath(); c.arc(4,-174,13,0,7); c.fill(); c.beginPath(); c.ellipse(3,-185,17,8,-.06,0,7); c.fill(); L(4.5, [12,-183], [29,-180]);
            c.lineWidth = 3.6; c.beginPath(); c.moveTo(22,-116); c.quadraticCurveTo(110, mix(-196,-215,egim), tx, ty); c.stroke();
            c.restore();
        });
        var ax = x - tx * s, ay = y + ty * s;
        c.strokeStyle = 'rgba(225,240,250,.6)'; c.lineWidth = 1; c.beginPath(); c.moveTo(ax, ay); c.quadraticCurveTo(mix(ax, suya[0], .4), suya[1] - 40 * s, suya[0], suya[1]); c.stroke();
    }
    function bulut(c, w, y0, h, t, ruz, kap, r) {
        for (var i = 0; i < 7; i++) {
            var x = ((i * .19 * w + t * (5 + 30 * ruz)) % (w * 1.35)) - w * .18, y = y0 + rnd(i + 5) * h, k = Math.max(.55, Math.min(1.3, w / 800));
            c.fillStyle = rgb(r, 1, kap);
            for (var j = 0; j < 4; j++) { c.beginPath(); c.ellipse(x + j * 46 * k, y + (j % 2) * 9, 74 * k, (16 + 8 * rnd(i + j)) * k, 0, 0, 7); c.fill(); }
        }
    }
    function dalgalar(c, w, y0, y1, amp, t, n, ust) {
        for (var q = 0; q < n; q++) {
            var by = y0 + (y1 - y0) * Math.pow(q / n, 1.35), a = amp * (.4 + q * .26), W = 30 + q * 15;
            c.beginPath();
            for (var x = 0; x <= w + 10; x += 10) { var y = by + Math.sin(x / W + t * (1.5 - .1 * q) + q * 2) * a + Math.sin(x / (W * .46) - t * 1.3 + q) * a * .3; x ? c.lineTo(x, y) : c.moveTo(x, y); }
            c.strokeStyle = 'rgba(175,225,243,' + Math.max(.1, ust - q * .07) + ')'; c.lineWidth = 1.4; c.stroke();
            c.lineTo(w + 10, y1 + 400); c.lineTo(0, y1 + 400); c.fillStyle = 'rgba(5,30,54,.24)'; c.fill();
        }
    }
    // o: saat, ufuk (px), amp, ruz, yag, bul, bx (balıkçı x), bs (ölçek)
    function sahne(c, w, h, t, o) {
        var r = renk(o.saat), hz = o.ufuk, d = 1 - .5 * o.yag, i, g, x, y;
        var gri = function (a) { return a.map(function (v) { return mix(v, (a[0] + a[1] + a[2]) / 3 * .8, o.yag * .75); }); };
        g = c.createLinearGradient(0, 0, 0, hz); g.addColorStop(0, rgb(gri(r[0]), d)); g.addColorStop(.62, rgb(gri(r[1]), d)); g.addColorStop(1, rgb(gri(r[2]), d));
        c.fillStyle = g; c.fillRect(0, 0, w, hz + 1);
        var gece = cl(1 - r[4] * 2) * (1 - o.yag);
        if (gece > 0) for (i = 0; i < 110; i++) { c.fillStyle = 'rgba(255,255,255,' + gece * (.15 + .6 * rnd(i + 3)) * (.75 + .25 * Math.sin(t * 2 + i)) + ')'; x = 1 + rnd(i + 8); c.fillRect(rnd(i) * w, rnd(i + 200) * hz * .92, x, x); }
        // güneş: 07:49 doğar, 18:09 batar, sağdan sola
        var f = (o.saat - 7.8) / 10.35, sx = w * mix(.94, .56, f), sy = hz + 26 - Math.sin(cl(f) * Math.PI) * Math.min(150, hz * .3) + (f < 0 ? -f : f > 1 ? f - 1 : 0) * 700, isik = r[4] * (1 - .92 * o.yag);
        if (o.saat > 6 && o.saat < 19.6 && isik > .02) {
            c.save(); c.beginPath(); c.rect(0, 0, w, hz); c.clip();
            var R = Math.max(w * .3, 260); g = c.createRadialGradient(sx, Math.min(sy, hz + 20), 6, sx, Math.min(sy, hz + 20), R);
            g.addColorStop(0, 'rgba(255,220,160,' + .62 * isik + ')'); g.addColorStop(1, 'rgba(255,200,140,0)'); c.fillStyle = g; c.fillRect(0, 0, w, hz);
            c.fillStyle = 'rgba(255,240,208,' + isik + ')'; c.beginPath(); c.arc(sx, sy, 24, 0, 7); c.fill(); c.restore();
        }
        bulut(c, w, hz * (o.by || .1), hz * (o.by ? .36 : .5), t, o.ruz, o.bul, gri(r[2].map(function (v) { return mix(v, 90, .5) * d; })));
        // karşı kıyı
        [[.2, 40, .0052, 0], [.42, 24, .009, 2]].forEach(function (k) {
            c.fillStyle = rgb(gri(r[2].map(function (v, q) { return mix(v, r[0][q], .45 + k[0]); })), d); c.beginPath(); c.moveTo(0, hz + 1);
            for (x = 0; x <= w; x += 12) c.lineTo(x, hz - Math.max(0, k[1] * (Math.sin(x * k[2] + k[3] + 1) + .5 * Math.sin(x * k[2] * 2.7)))); c.lineTo(w, hz + 1); c.fill();
        });
        g = c.createLinearGradient(0, hz, 0, h); g.addColorStop(0, rgb(gri(r[3]), d)); g.addColorStop(.5, '#082A47'); g.addColorStop(1, '#040D1A'); c.fillStyle = g; c.fillRect(0, hz, w, h - hz);
        if (isik > .02) for (i = 0; i < 24; i++) { y = hz + 3 + i * i * .3 + i * 3; x = (8 + i * 3) * (.55 + .45 * Math.sin(t * 2.4 + i * 1.9)); c.fillStyle = 'rgba(255,226,165,' + .55 * isik * (1 - i / 25) + ')'; c.fillRect(sx - x + Math.sin(t * 1.4 + i * 2.4) * 5, y, x * 2, 2); }
        dalgalar(c, w, hz + 5, h, o.amp, t, Math.max(5, Math.min(9, Math.round((h - hz) / 50))), .62);
        // kaya
        var bx = o.bx, by = hz + 16 * o.bs, s = o.bs, P = [[w + 10, by - 14 * s], [bx + 120 * s, by - 5 * s], [bx + 30 * s, by], [bx - 38 * s, by - 2 * s], [bx - 74 * s, by + 22 * s], [bx - 104 * s, by + 66 * s], [bx - 150 * s, by + 104 * s], [bx - 190 * s, by + 190 * s], [bx - 250 * s, by + 270 * s], [bx - 290 * s, by + 460 * s]];
        c.beginPath(); P.forEach(function (p, k) { k ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]); }); c.strokeStyle = 'rgba(255,222,160,' + (.12 + .4 * isik) + ')'; c.lineWidth = 1.6; c.stroke();
        c.lineTo(bx - 330 * s, h + 10); c.lineTo(w + 10, h + 10); c.closePath(); c.fillStyle = '#030A15'; c.fill();
        for (i = 0; i < 12; i++) { x = (t * .35 + rnd(i)) % 1; c.fillStyle = 'rgba(225,242,250,' + (1 - x) * .7 + ')'; c.beginPath(); c.arc(bx - (125 + rnd(i + 9) * 70) * s - x * 12, by + (90 + rnd(i) * 60) * s - Math.sin(Math.PI * x) * o.amp * 7, 1.6, 0, 7); c.fill(); }
        var e = .15 + .06 * Math.sin(t * 1.6) + .4 * o.ruz * (1 + .3 * Math.sin(t * 8));
        balikci(c, bx, by, s, e, [Math.max(12, bx - 300 * s), hz + 58 * s + Math.sin(t * 1.8) * o.amp]);
        if (o.ruz > .3) { c.lineCap = 'round'; for (i = 0; i < 12; i++) { x = ((rnd(i + 7) * 1.4 * w + t * (380 + 260 * rnd(i + 3))) % (w * 1.4)) - w * .2; y = 20 + rnd(i + 11) * hz; c.strokeStyle = 'rgba(225,242,250,' + o.ruz * (.2 + .3 * rnd(i + 4)) + ')'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 40, y - 4, x + 60 + rnd(i) * 80, y); c.stroke(); } }
        if (o.yag > .3) { c.strokeStyle = 'rgba(190,222,240,.4)'; c.lineWidth = 1.2; c.beginPath(); for (i = 0; i < 120; i++) { y = ((rnd(i) * h + t * (560 + 220 * rnd(i + 2))) % (h + 40)) - 30; x = rnd(i + 60) * w * 1.1 - y * .12; c.moveTo(x, y); c.lineTo(x - 3, y + 18); } c.stroke(); }
    }
    function balik(c, x, y, L, yon, col) { c.save(); c.translate(x, y); c.scale(yon * L / 44, L / 44); c.translate(-22, -10); c.fillStyle = col; c.fill(new Path2D(BALIK)); c.restore(); }
    function taban(c, w, y, h, k) {
        for (var q = 0; q < 3; q++) { c.beginPath(); c.moveTo(0, y + h); for (var x = 0; x <= w + 10; x += 14) c.lineTo(x, y + q * 34 + Math.sin(x * .006 + q * 2 + k) * 20 + Math.sin(x * .017 + q) * 8 - (x / w) * 26); c.lineTo(w + 10, y + h); c.fillStyle = ['#0F3350', '#0B2540', '#081A30'][q]; c.fill(); }
    }
    // Uzaydan dibe: satırların gerçek konumlarına göre çizilir
    function kolon(c, w, h, t) {
        var S = [].map.call($('katman').children, function (l) { return l.offsetTop + l.offsetHeight / 2; });
        var dar = w < 860, X = dar ? w * .83 : w * .7, B = $('katman').children[0].offsetHeight, su = (S[1] + S[2]) / 2 + 4, dip = S[5] + B * .32, i, g, x, y;
        g = c.createLinearGradient(0, 0, 0, su); g.addColorStop(0, '#040D1A'); g.addColorStop(.45, '#071A33'); g.addColorStop(.8, '#14507A'); g.addColorStop(1, '#3F8DB2'); c.fillStyle = g; c.fillRect(0, 0, w, su);
        for (i = 0; i < 90; i++) { y = rnd(i + 50) * S[0] * 1.15; c.fillStyle = 'rgba(255,255,255,' + (.2 + .6 * rnd(i)) * (1 - y / (S[0] * 1.2)) + ')'; c.fillRect(rnd(i + 9) * w, y, 1.6, 1.6); }
        g = c.createLinearGradient(0, su, 0, h); g.addColorStop(0, '#1D7BA0'); g.addColorStop(.3, '#0D4A70'); g.addColorStop(.7, '#07243F'); g.addColorStop(1, '#081A30'); c.fillStyle = g; c.fillRect(0, su, w, h - su);
        // uydu ve tarama bandı
        var ux = X + Math.sin(t * .22) * w * .05, uy = S[0], k = dar ? .62 : 1, tx = ux + Math.sin(t * .8) * 60 * k;
        g = c.createLinearGradient(0, uy, 0, su); g.addColorStop(0, 'rgba(0,212,255,.5)'); g.addColorStop(1, 'rgba(0,212,255,.08)'); c.fillStyle = g;
        c.beginPath(); c.moveTo(ux, uy + 16 * k); c.lineTo(tx - 70 * k, su); c.lineTo(tx + 70 * k, su); c.fill();
        c.save(); c.translate(ux, uy); c.rotate(-.18); c.scale(k, k); c.fillStyle = '#DCE8F5'; c.fillRect(-15, -21, 30, 42); c.fillStyle = '#05B0BC';
        [-1, 1].forEach(function (s) { for (i = 0; i < 3; i++) c.fillRect(s * (28 + i * 25) - 11, -15, 22, 30); }); c.fillRect(-90, -1.5, 180, 3); c.fillStyle = '#0F2341'; c.beginPath(); c.arc(0, 22, 9, 0, 7); c.fill(); c.restore();
        // hava
        for (i = 0; i < 9; i++) {
            x = w * .45 + ((i * w * .1 + t * 16) % (w * .75)); y = S[1] - 56 + rnd(i + 5) * 60;
            c.fillStyle = 'rgba(225,240,250,' + .3 * cl((x - w * .5) / (w * .2)) + ')';
            for (var j = 0; j < 4; j++) { c.beginPath(); c.ellipse(x + j * 46 * k, y + (j % 2) * 8, 74 * k, (16 + 8 * rnd(i + j)) * k, 0, 0, 7); c.fill(); }
        }
        c.save(); c.translate(dar ? w * .62 : w * .45, S[1] - 60); c.beginPath(); c.rect(0, -60, w, 200); c.clip();
        c.lineCap = 'round'; for (i = 0; i < 6; i++) { x = ((rnd(i) * w + t * 120) % (w * .8)) - 60; y = 30 + i * 17; c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 40, y - 6, x + 80, y); c.stroke(); } c.restore();
        // ışık huzmeleri + yüzey
        for (i = 0; i < 6; i++) { x = w * (.1 + i * .17) + Math.sin(t * .3 + i) * 20; g = c.createLinearGradient(0, su, 0, S[4]); g.addColorStop(0, 'rgba(170,230,250,.16)'); g.addColorStop(1, 'rgba(170,230,250,0)'); c.fillStyle = g; c.beginPath(); c.moveTo(x, su); c.lineTo(x + 50, su); c.lineTo(x + 10, S[4]); c.lineTo(x - 90, S[4]); c.fill(); }
        for (i = 0; i < 4; i++) { c.beginPath(); for (x = 0; x <= w + 10; x += 10) { y = su + i * 15 + Math.sin(x / (44 + i * 14) + t * 1.3 + i * 2) * (6 + i) + Math.sin(x / 21 - t + i) * 2; x ? c.lineTo(x, y) : c.moveTo(x, y); } c.strokeStyle = 'rgba(220,245,252,' + (.85 - i * .2) + ')'; c.lineWidth = i ? 1.4 : 2.6; c.stroke(); }
        // iskele, ayakları suda
        var iw = dar ? w * .3 : w * .3, ix = w - iw, iy = su - 30 * k; c.fillStyle = '#04101F'; c.fillRect(ix, iy, iw + 5, 9);
        for (i = 0; i < 4; i++) { x = ix + 14 + i * iw / 3.6; c.fillRect(x, iy, 8 * k + 2, S[3] + B * .25 - iy - i * 6); }
        for (i = 0; i < 5; i++) c.fillRect(ix + 8 + i * iw / 4.6, iy - 22 * k, 3, 24 * k); c.fillRect(ix + 8, iy - 22 * k, iw, 3);
        // sürü
        for (i = 0; i < 15; i++) { x = (rnd(i + 30) * .5 + .45) * w + Math.sin(t * .35 + i * .3) * 46; y = S[3] + B * .3 + rnd(i + 31) * B * .45 + Math.sin(t * 1.2 + i) * 4; balik(c, x, y, (dar ? 15 : 24) + rnd(i) * 9, Math.cos(t * .35 + i * .3) > 0 ? 1 : -1, 'rgba(150,205,226,' + (.35 + .4 * rnd(i + 2)) + ')'); }
        // plankton
        for (i = 0; i < 150; i++) { var a = rnd(i) * 6.3, m = Math.sqrt(rnd(i + 70)); x = X + Math.cos(a + t * .04) * m * (dar ? w * .17 : 210); y = S[4] + B * .1 + Math.sin(a + t * .04) * m * B * .32; c.fillStyle = 'rgba(80,240,200,' + (.25 + .6 * rnd(i + 5)) * (.6 + .4 * Math.sin(t * 1.5 + i)) + ')'; c.beginPath(); c.arc(x, y, 1 + 2 * rnd(i + 4), 0, 7); c.fill(); }
        // derinlik ölçüsü + taban
        y = dip + 6; c.strokeStyle = '#00D4FF'; c.lineWidth = 2; c.beginPath(); c.moveTo(X, S[4] + B * .62); c.lineTo(X, y); for (i = 0; i < 6; i++) { a = mix(S[4] + B * .62, y, i / 5); c.moveTo(X - (i % 5 ? 7 : 14), a); c.lineTo(X + (i % 5 ? 7 : 14), a); } c.stroke();
        taban(c, w, dip, h, 0); x = (t * .5) % 1; c.strokeStyle = 'rgba(0,212,255,' + (1 - x) + ')'; c.beginPath(); c.ellipse(X, dip + 10, 10 + x * 80, 3 + x * 16, 0, 0, 7); c.stroke();
    }
    function son(c, w, h, t) {
        var g = c.createLinearGradient(0, 0, 0, h), i, x, y; g.addColorStop(0, '#040D1A'); g.addColorStop(1, '#0B3A5C'); c.fillStyle = g; c.fillRect(0, 0, w, h);
        for (i = 0; i < 22; i++) { x = ((rnd(i) * w * 1.3 + t * (14 + 12 * rnd(i + 1))) % (w * 1.3)) - w * .15; y = h - 235 + rnd(i + 3) * 130 + Math.sin(t + i) * 5; balik(c, x, y, 20 + 30 * rnd(i + 7), 1, 'rgba(5,176,188,' + (.25 + .6 * rnd(i + 2)) + ')'); }
        c.fillStyle = '#081A30'; taban(c, w, h - 78, 90, 1.4);
    }

    // ── açılış günü ──
    var saat = +$('kaydir').value, gosterilen = az ? saat : 4.6, secili = 'karagoz', dokundu = false;
    $('saatler').innerHTML = Array(25).join('<i></i>');
    $('turler').innerHTML = Object.keys(GUN).map(function (k) { return '<li data-k="' + k + '"><button type="button"><svg viewBox="0 0 45 20" aria-hidden="true"><path d="' + BALIK + '"/></svg><span>' + GUN[k][0] + '</span><b></b></button></li>'; }).join('');
    function pencere(h) { return h >= 7 && h <= 9 ? M.pencere[0] : h >= 17 && h <= 19 ? M.pencere[1] : h > 9 && h < 17 ? M.pencere[2] : M.pencere[3]; }
    function yaz(h) {
        $('saat').textContent = (h < 10 ? '0' : '') + h + ':00'; $('pencere').textContent = pencere(h);
        $('kaydir').setAttribute('aria-valuetext', h + ':00, ' + GUN[secili][0] + ' ' + GUN[secili][1][h]);
        [].forEach.call($('saatler').children, function (b, i) { b.style.height = (GUN[secili][1][i] - 20) / 65 * 100 + '%'; b.className = i === h ? 'on' : ''; });
        var sira = Object.keys(GUN).sort(function (a, b) { return GUN[b][1][h] - GUN[a][1][h]; });
        [].forEach.call($('turler').children, function (l) {
            var k = l.dataset.k; l.style.transform = 'translateY(' + sira.indexOf(k) * 52 + 'px)';
            l.querySelector('b').textContent = GUN[k][1][h]; l.firstChild.setAttribute('aria-pressed', k === secili);
        });
    }
    yaz(saat);
    $('kaydir').addEventListener('input', function () { dokundu = true; saat = +this.value; yaz(saat); if (az) hepsi(); });
    $('turler').addEventListener('click', function (e) { var l = e.target.closest('li'); if (l) { secili = l.dataset.k; yaz(saat); } });

    // ── tuval döngüsü: yalnız ekranda görünen çizilir, ~30 kare/sn ──
    var T = [
        ['c-acilis', function (c, w, h, t) {
            gosterilen += (saat - gosterilen) * (dokundu ? .16 : .035); if (Math.abs(saat - gosterilen) < .01 || az) gosterilen = saat;
            var u = $('gun').offsetTop - (w < 860 ? 62 : 74), s = w < 860 ? .66 : 1.02;
            sahne(c, w, h, t, { saat: gosterilen, ufuk: u, amp: 3.2, ruz: .08, yag: 0, bul: .13, by: .5, bx: w < 860 ? w - 78 : Math.min(w - 190, w / 2 + 460), bs: s });
        }],
        ['c-iyi', function (c, w, h, t) { sahne(c, w, h, t, { saat: 7.35, ufuk: h * .62, amp: 2.2, ruz: .05, yag: 0, bul: .14, bx: w * .74, bs: h / 440 }); }],
        ['c-kotu', function (c, w, h, t) { sahne(c, w, h, t + 9, { saat: 7.35, ufuk: h * .62, amp: 9, ruz: .9, yag: 1, bul: .75, bx: w * .74, bs: h / 440 }); }],
        ['c-kolon', kolon],
        ['c-av', function (c, w, h, t) { sahne(c, w, h, t, { saat: 14.7, ufuk: h * .7, amp: 4.5, ruz: .5, yag: 0, bul: .3, bx: w * .74, bs: h / 470 }); }],
        ['c-son', son]
    ].map(function (a) { return { el: $(a[0]), ciz: a[1], gor: false, w: 0, h: 0 }; });
    function boyut(o) {
        var w = o.el.clientWidth, h = o.el.clientHeight, d = Math.min(devicePixelRatio || 1, w > 860 ? 1.5 : 2);
        if (o.w !== w || o.h !== h) { o.w = w; o.h = h; o.d = d; o.el.width = w * d; o.el.height = h * d; o.c = o.el.getContext('2d'); }
    }
    function kare(o, t) { boyut(o); if (!o.w) return; o.c.setTransform(o.d, 0, 0, o.d, 0, 0); o.ciz(o.c, o.w, o.h, t); }
    function hepsi() { T.forEach(function (o) { kare(o, 2); }); }
    if (az) { hepsi(); addEventListener('resize', hepsi); addEventListener('load', hepsi); }
    else {
        var gz = new IntersectionObserver(function (l) { l.forEach(function (e) { T.forEach(function (o) { if (o.el === e.target) o.gor = e.isIntersecting; }); }); }, { rootMargin: '80px' });
        T.forEach(function (o) { gz.observe(o.el); });
        var once = 0;
        (function dongu(ms) { requestAnimationFrame(dongu); if (ms - once < 30) return; once = ms; T.forEach(function (o) { if (o.gor) kare(o, ms / 1000); }); })(0);
    }

    // ── radar: karagöz, 07:00 (tek saat; ağırlık okunmaz) ──
    var AD = M.eksen, DG = [80, 100, 59, 100, 44];
    var nk = function (i, r) { var a = -Math.PI / 2 + i * Math.PI * .4; return [270 + Math.cos(a) * r, 246 + Math.sin(a) * r]; };
    var cok = function (f) { return [0, 1, 2, 3, 4].map(function (i) { return nk(i, f(i)).map(Math.round).join(); }).join(' '); };
    function radar(s) {
        $('radar').innerHTML = [165, 110, 55].map(function (r) { return '<polygon points="' + cok(function () { return r; }) + '" fill="none" stroke="#1D4468" stroke-width="1.5"/>'; }).join('')
            + AD.map(function (a, i) { var p = nk(i, 165), q = nk(i, 194); return '<path d="M270 246L' + p.join(' ') + '" stroke="' + (i === s ? '#00D4FF' : '#1D4468') + '" stroke-width="' + (i === s ? 3 : 1.5) + '"/><text x="' + q[0] + '" y="' + (q[1] + 6) + '" font-size="19" font-weight="600" style="fill:' + (i === s ? '#00D4FF' : '#fff') + '" text-anchor="' + ['middle', 'start', 'start', 'end', 'end'][i] + '">' + a + '</text>'; }).join('')
            + '<polygon points="' + cok(function (i) { return DG[i] * 1.65; }) + '" fill="#00d4ff38" stroke="#00D4FF" stroke-width="3" stroke-linejoin="round"/>'
            + DG.map(function (d, i) { var p = nk(i, d * 1.65); return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (i === s ? 10 : 5) + '" fill="' + (i === s ? '#fff' : '#00D4FF') + '"/>'; }).join('')
            + '<text x="270" y="460" text-anchor="middle" font-size="16" style="fill:#8BA4C7">' + M.radarNot + '</text>';
        [].forEach.call($('eksen').children, function (l, i) { l.firstChild.setAttribute('aria-pressed', i === s); });
    }
    [].forEach.call($('eksen').children, function (l, i) { l.firstChild.type = 'button'; l.addEventListener('click', function () { radar(i); }); l.addEventListener('pointerenter', function () { radar(i); }); });
    radar(1);

    // ── eğriler: sayı yok, yalnız biçim ──
    function can(m, s) { var p = ''; for (var x = 10; x <= 550; x += 6) p += (p ? 'L' : 'M') + x + ' ' + (205 - 160 * Math.exp(-Math.pow((x - m) / s, 2) / 2)).toFixed(1); return p; }
    var zemin = '<path d="M10 206H550" stroke="#2C5079" stroke-width="2"/><text x="10" y="236" font-size="17" style="fill:#8BA4C7">' + M.soguk + '</text><text x="550" y="236" font-size="17" text-anchor="end" style="fill:#8BA4C7">' + M.sicak + '</text>';
    $('egri1').innerHTML = zemin + '<path d="' + can(360, 105) + 'L550 205L10 205Z" fill="#00d4ff26"/><path d="' + can(360, 105) + '" fill="none" stroke="#00D4FF" stroke-width="4"/><path d="' + can(140, 34) + 'L550 205L10 205Z" fill="#ffffff1f"/><path d="' + can(140, 34) + '" fill="none" stroke="#fff" stroke-width="4"/><text x="140" y="32" font-size="20" font-weight="600" text-anchor="middle">' + M.dar + '</text><text x="360" y="32" font-size="20" font-weight="600" text-anchor="middle" style="fill:#00D4FF">' + M.genis + '</text>';
    $('egri2').innerHTML = zemin + '<path d="' + can(350, 72) + '" fill="none" stroke="#8BA4C7" stroke-width="3" stroke-dasharray="4 9" stroke-linecap="round"/><path d="' + can(270, 72) + 'L550 205L10 205Z" fill="#00d4ff26"/><path d="' + can(270, 72) + '" fill="none" stroke="#00D4FF" stroke-width="4"/><text x="262" y="32" font-size="20" font-weight="600" text-anchor="end" style="fill:#00D4FF">' + M.bugun + '</text><text x="362" y="32" font-size="20" font-weight="600" style="fill:#B4C6DD">' + M.kitap + '</text>';

    // ── bölge tarama: gerçek kıyı (GSHHG), Karaburun yarımadası ──
    var P = [[0,-5,0],[-3.33,-3.33,1],[-1.67,-3.33,0],[0,-3.33,0],[1.67,-3.33,0],[3.33,-3.33,0],[-3.33,-1.67,1],[-1.67,-1.67,0],[0,-1.67,0],[1.67,-1.67,0],[3.33,-1.67,0],[-5,0,1],[-3.33,0,1],[-1.67,0,1],[0,0,1],[1.67,0,1],[3.33,0,0],[5,0,0],[-3.33,1.67,1],[-1.67,1.67,1],[0,1.67,1],[1.67,1.67,0],[3.33,1.67,0],[-3.33,3.33,1],[-1.67,3.33,0],[0,3.33,0],[1.67,3.33,0],[3.33,3.33,0],[0,5,0]];
    $('harita').innerHTML = '<rect width="650" height="600" fill="#0A3554"/><path d="M650 0L650 650L293 650L327 631L327 626L309 608L309 603L294 584L291 571L294 561L291 529L302 496L294 469L287 464L280 446L267 429L253 443L238 447L229 436L229 426L240 399L231 392L217 392L198 383L193 372L193 348L202 346L205 341L234 355L245 355L249 360L256 360L271 351L278 351L289 360L291 367L296 369L345 436L349 474L354 485L361 489L394 489L401 476L409 475L421 464L425 441L419 429L414 427L414 418L419 411L437 416L450 399L454 390L454 362L463 355L476 335L470 323L467 323L459 314L434 304L390 244L372 230L365 231L336 198L300 175L274 175L260 152L234 143L209 119L162 92L148 77L140 77L137 73L86 73L82 77L71 77L40 113L37 126L40 173L28 189L10 189L6 184L0 187L0 13L10 8L16 0ZM244 492L249 485L260 485L265 492L265 524L273 543L269 557L263 568L254 565L251 543L244 529L244 492ZM243 630L251 621L254 603L264 596L269 603L269 631L256 642L246 642L243 630ZM160 529L166 522L188 517L191 513L196 519L191 531L177 540L162 540L160 529ZM77 94L82 87L90 87L93 83L108 82L108 96L100 96L86 106L79 101L77 94ZM80 589L93 577L104 577L110 584L104 591L96 596L82 596L80 589ZM81 561L86 554L96 554L102 561L93 573L86 577L81 571L81 561ZM179 561L180 554L191 554L197 561L197 571L188 573L179 561ZM269 496L278 494L284 501L275 517L269 515L269 496ZM363 469L376 466L378 478L365 480L363 469ZM222 603L234 592L236 612L222 603Z" fill="#17324A" stroke="#4E7C9C" stroke-width="2"/><circle cx="325" cy="325" r="250" fill="none" stroke="#00D4FF" stroke-width="2.5" stroke-dasharray="3 9" stroke-linecap="round"/>'
        + P.map(function (p, i) { var x = (6.5 + p[0]) * 50, y = (6.5 - p[1]) * 50; return p[2] ? '<circle cx="' + x + '" cy="' + y + '" r="' + (i === 12 ? 26 : 11) + '" fill="#00d4ff40"/><circle cx="' + x + '" cy="' + y + '" r="' + (i === 12 ? 13 : 8) + '" fill="' + (i === 12 ? '#fff' : '#00D4FF') + '"/>' : '<circle cx="' + x + '" cy="' + y + '" r="4" fill="#5D7F9A"/>'; }).join('');

    // ── av günlüğü ve uyarı çizimleri ──
    $('gunluk').innerHTML = '<rect width="560" height="250" fill="#0F2341"/><g transform="translate(34 36) scale(3.5)" fill="#00D4FF"><path d="' + BALIK + '"/></g><text x="222" y="70" font-size="34" font-weight="600">' + M.kayit[0] + '</text><text x="222" y="102" font-size="18" style="fill:#8BA4C7">' + M.kayit[1] + '</text>'
        + M.olcum.map(function (a, i) { return '<text x="' + (34 + i * 178) + '" y="172" font-size="17" style="fill:#8BA4C7">' + a[0] + '</text><text x="' + (34 + i * 178) + '" y="212" font-size="38" font-weight="700" style="font-family:Rajdhani,sans-serif">' + a[1] + '</text>'; }).join('');
    $('uyari').innerHTML = '<rect width="560" height="250" fill="#0A3554"/><path d="M0 60Q140 40 280 60T560 60V0H0Z" fill="#11547C"/>'
        + '<path d="M118 172C150 128 214 116 270 122C340 128 410 146 462 158L500 134L494 168L504 196L458 176C390 204 190 214 118 172Z" fill="#B99A5E"/><path d="M196 122L204 84L216 118L230 80L240 118L256 88L262 121Z" fill="#FFD500"/><path d="M286 124Q370 112 440 150" stroke="#8D7443" stroke-width="7" fill="none"/><g stroke="#7E6537" stroke-width="4">' + [0, 1, 2, 3, 4, 5, 6].map(function (i) { return '<path d="M' + (230 + i * 32) + ' 150l-14 22"/>'; }).join('') + '</g><circle cx="158" cy="146" r="8" fill="#04101F"/><path d="M120 171L156 172" stroke="#7E6537" stroke-width="4"/>'
        + '<path d="M0 182Q90 166 190 180T380 180T560 176V250H0Z" fill="#C9AE75"/><g fill="#A58A52">' + Array.apply(0, Array(34)).map(function (_, i) { return '<circle cx="' + Math.round(rnd(i) * 560) + '" cy="' + Math.round(198 + rnd(i + 40) * 46) + '" r="2.5"/>'; }).join('') + '</g>';

    // ── alttaki indirme çubuğu: sayfadaki düğme görünmüyorken ──
    var gorunen = new Set(), mo = new IntersectionObserver(function (l) { l.forEach(function (e) { e.isIntersecting ? gorunen.add(e.target) : gorunen.delete(e.target); }); $('mob').classList.toggle('acik', !gorunen.size); });
    document.querySelectorAll('main .play').forEach(function (a) { mo.observe(a); });
})();
