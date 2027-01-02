#!/usr/bin/env python3
"""deniz-kara.bin.gz üretir: 0,1°'lik hücrelere kesilmiş OpenStreetMap kara poligonları.

Kullanım: python3 uret.py <indir.py çıktısı> <sürüm> <çıktı.bin.gz>
Gerekenler: pyarrow, shapely 2, numpy

Biçim (küçük uçlu), gzip içinde:
  uint32 başlık uzunluğu, başlık (JSON, 4'ün katına boşlukla doldurulmuş)
  hücre başına 1 bayt: 0 = deniz, 1 = kara, 2 = kıyı (halkaları var); satır satır, güneybatıdan
  kıyı hücreleri sırasıyla: uint16 halka sayısı, her halka için uint16 köşe sayısı, sonra köşeler
  köşe = int16 x, int16 y: halkanın bir önceki köşesine fark; birim 1e-5° (~1 m), başlangıç hücrenin güneybatısı
Bir nokta, hücresindeki bütün halkaların tek-çift sayımıyla kara ya da deniz olur.
"""
import gzip
import json
import sys
import numpy as np
import pyarrow.parquet as pq
import shapely

girdi, surum, cikti = sys.argv[1:4]
LAT0, LON0, LAT1, LON1, H = 34.0, 19.0, 43.5, 42.0, 0.1
BIRIM = 1e-5
SADE = 4e-5                                 # ~4 m
ny, nx, K = round((LAT1 - LAT0) / H), round((LON1 - LON0) / H), round(H / BIRIM)

g = shapely.from_wkb(pq.read_table(girdi, columns=['geometry'])['geometry'].to_pylist())
g = g[shapely.get_dimensions(g) == 2]
g = shapely.make_valid(g)
u = shapely.union_all(g)                     # karo dikişleri kalkar
p = shapely.get_parts(u)
p = p[shapely.get_dimensions(p) == 2]
p = shapely.simplify(p, SADE, preserve_topology=True)
p = shapely.make_valid(p)
print('birleşik', len(p), 'poligon,', int(shapely.get_num_coordinates(p).sum()), 'köşe', flush=True)

bayrak = np.zeros(ny * nx, np.uint8)
govde = {}


def halkalar(geo, i, j):
    """Hücreye kesilmiş kara → tam sayıya yuvarlanmış halkalar."""
    r = []
    for pol in shapely.get_parts(geo):
        if shapely.get_dimensions(pol) != 2:
            continue
        for h in shapely.get_rings(pol):
            c = np.rint((shapely.get_coordinates(h) - [LON0 + j * H, LAT0 + i * H]) / BIRIM).astype(int)
            c = np.clip(c, 0, K)[:-1]
            c = c[np.any(c != np.roll(c, 1, axis=0), axis=1)]
            if len(c) >= 3:
                r.append(c)
    return r


def bol(geo, i0, i1, j0, j1):
    """Kutuyu ikiye bölerek iner: büyük poligonu her hücreye ayrı kesmek çok yavaş."""
    if not len(geo):
        return
    if i1 - i0 == 1 and j1 - j0 == 1:
        t = shapely.union_all(geo)
        k = i0 * nx + j0
        if t.area >= H * H * (1 - 1e-9):
            bayrak[k] = 1
            return
        r = halkalar(t, i0, j0)
        if r:
            bayrak[k] = 2
            govde[k] = r
        return
    if i1 - i0 >= j1 - j0:
        m = (i0 + i1) // 2
        kutular = [(i0, m, j0, j1), (m, i1, j0, j1)]
    else:
        m = (j0 + j1) // 2
        kutular = [(i0, i1, j0, m), (i0, i1, m, j1)]
    for a, b, c, d in kutular:
        kutu = shapely.box(LON0 + c * H, LAT0 + a * H, LON0 + d * H, LAT0 + b * H)
        x = geo[shapely.intersects(geo, kutu)]
        x = shapely.intersection(x, kutu)
        bol(x[shapely.get_dimensions(x) == 2], a, b, c, d)


bol(p, 0, ny, 0, nx)
v = bytearray()
for k in sorted(govde):
    r = govde[k]
    v += np.array([len(r)] + [len(c) for c in r], '<u2').tobytes()
    for c in r:
        v += np.diff(c, axis=0, prepend=[[0, 0]]).astype('<i2').tobytes()
bas = json.dumps({
    'kaynak': 'OpenStreetMap kara poligonları (Overture Maps base/land ' + surum + ')',
    'lisans': '© OpenStreetMap katkıda bulunanlar, ODbL 1.0',
    'lat0': LAT0, 'lon0': LON0, 'hucre': H, 'ny': ny, 'nx': nx, 'kesir': K,
}, ensure_ascii=False).encode()
bas += b' ' * (-len(bas) % 4)
ham = np.uint32(len(bas)).tobytes() + bas + bayrak.tobytes() + bytes(v)
with open(cikti, 'wb') as f:
    f.write(gzip.compress(ham, 9, mtime=0))
print({'deniz': int((bayrak == 0).sum()), 'kara': int((bayrak == 1).sum()), 'kıyı': len(govde),
       'köşe': sum(len(c) for r in govde.values() for c in r), 'ham MB': round(len(ham) / 1e6, 2)})
