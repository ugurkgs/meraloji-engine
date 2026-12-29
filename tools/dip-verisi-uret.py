#!/usr/bin/env python3
"""DİP VERİSİ ÜRETİCİ (2026-12-29): dipyapisi.js'in okuduğu iki dosyayı yazar.

1) dip-derin.bin.gz + dip-derin.meta.json
   Kaynak: EMODnet Seabed Habitats, EUSeaMap 2025 Substrate (CC-BY 4.0)
   https://files.emodnet-seabedhabitats.eu/data/EUSeaMap_2025_Substrate.zip  (1,9 GB; içindeki .gpkg)
2) kiyi-tipi.json
   Kaynak: OpenStreetMap (ODbL), Overture Maps "base/land" parquet dosyalarından
   s3://overturemaps-us-west-2/release/<sürüm>/theme=base/type=land  (herkese açık, anahtarsız)

Kullanım:  pip install rasterio pyogrio shapely pyarrow numpy
           python3 tools/dip-verisi-uret.py <EUSeaMap_2025_Substrate.gpkg> <overture-sürümü>
           sonra: node tools/kontrol-dip-yapisi.js
Skora dokunmaz; yalnız dosya üretir. Yılda bir yeterli.
"""
import sys, json, gzip, math, datetime, os
import numpy as np, pyogrio, shapely
from rasterio.features import rasterize
from affine import Affine
import pyarrow.dataset as ds, pyarrow.fs as pafs

GPKG, SURUM = sys.argv[1], sys.argv[2]
KOK = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
KUTU = dict(lon0=22, lon1=42, lat0=34, lat1=47)
ADIM = 0.005
W, H = round((KUTU['lon1'] - KUTU['lon0']) / ADIM), round((KUTU['lat1'] - KUTU['lat0']) / ADIM)
# Alan değeri → kod. 0 = haritada yok (kıyı çizgisi hücresi), 6 = 'Seabed' (harita var, tür belirsiz). Birleşik çamur sınıfı ÇAMURdur.
KOD = {'Fine mud': 1, 'Sandy mud': 1, 'Muddy sand': 1, 'Fine mud or Sandy mud or Muddy sand': 1,
       'SAND': 2, 'Sand': 2, 'Coarse substrate': 2, 'Coarse & mixed sediment': 2,
       'Mixed sediment': 3, 'Rock or other hard substrata': 4, '[Posidonia oceanica] meadows': 5, 'Seabed': 6}
SINIF = {'1': 'MUD', '2': 'SAND', '3': 'MIXED', '4': 'ROCK', '5': 'SEAGRASS'}
bugun = datetime.date.today().isoformat()

def M(xy):
    xy = np.asarray(xy, float)
    return np.c_[xy[:, 0] * 111319.490793, np.log(np.tan(np.pi / 4 + np.radians(xy[:, 1]) / 2)) * 6378137]

# 1) Derin su haritası: her hücrenin MERKEZİNDEKİ poligon
kose = M([[KUTU['lon0'], KUTU['lat0']], [KUTU['lon1'], KUTU['lat1']]])
_, _, geo, alan = pyogrio.raw.read(GPKG, bbox=(*kose[0], *kose[1]))
sinif = alan[0].astype(str)
bilinmeyen = set(sinif) - set(KOD)
if bilinmeyen: sys.exit(f'Tanınmayan sınıf: {bilinmeyen}')
def geri(xy):   # EPSG:3857 → boylam/enlem
    return np.c_[xy[:, 0] / 111319.490793, np.degrees(2 * np.arctan(np.exp(xy[:, 1] / 6378137)) - np.pi / 2)]
kodlar = np.array([KOD[x] for x in sinif])
sec = kodlar > 0
sekil = shapely.transform(shapely.from_wkb(geo[sec]), geri)
izgara = rasterize(zip(sekil, kodlar[sec].tolist()), out_shape=(H, W), fill=0, dtype='uint8',
                   transform=Affine(ADIM, 0, KUTU['lon0'], 0, ADIM, KUTU['lat0']))   # y güneyden kuzeye
open(f'{KOK}/dip-derin.bin.gz', 'wb').write(gzip.compress(izgara.tobytes(), 9, mtime=0))
json.dump({'kaynak': 'EMODnet Seabed Habitats, EUSeaMap 2025 Substrate', 'lisans': 'CC-BY 4.0', 'uretildi': bugun,
           'kutu': KUTU, 'adim': ADIM, 'genislik': W, 'yukseklik': H, 'siniflar': SINIF,
           'doluHucre': int(((izgara > 0) & (izgara < 6)).sum())}, open(f'{KOK}/dip-derin.meta.json', 'w'), ensure_ascii=False, indent=1)

# 2) Kıyı tipi
fs = pafs.S3FileSystem(anonymous=True, region='us-west-2',
                       **({'proxy_options': os.environ['HTTPS_PROXY']} if os.environ.get('HTTPS_PROXY') else {}))
f = ds.field
kutu = (f('bbox', 'xmin') < 41.8) & (f('bbox', 'xmax') > 25.5) & (f('bbox', 'ymin') < 42.3) & (f('bbox', 'ymax') > 35.7)
SEC = ['beach', 'shingle', 'bare_rock', 'rock', 'cliff', 'reef', 'scree', 'sand', 'land', 'island', 'islet']
T = ds.dataset(f'overturemaps-us-west-2/release/{SURUM}/theme=base/type=land', filesystem=fs, format='parquet') \
      .to_table(columns=['class', 'surface', 'geometry'], filter=kutu & f('class').isin(SEC))
cl = np.array(T['class'].to_pylist()); su = np.array([x or '' for x in T['surface'].to_pylist()])
g = shapely.from_wkb(np.array(T['geometry'].to_pylist(), dtype=object))
kod = np.full(len(cl), '', object)
kod[np.isin(cl, ['bare_rock', 'rock', 'cliff', 'reef', 'scree'])] = 'K'     # kayalık
kod[np.isin(cl, ['beach', 'sand'])] = 'S'                                  # kumsal
kod[(cl == 'shingle') | ((cl == 'beach') & np.isin(su, ['pebblestone', 'gravel', 'fine_gravel', 'cobblestone']))] = 'C'
kod[(cl == 'beach') & np.isin(su, ['grass', 'ground', 'paving_stones', 'paved', 'wood', 'concrete', 'asphalt', 'unpaved'])] = ''
# Kıyı çizgisine 60 m'den uzak kaya/kum (dağ, iç kesim) atılır; kalan 10 m sadeleştirilir.
kara = shapely.union_all(shapely.buffer(shapely.transform(g[cl == 'land'], M), 2))
kiyi = np.concatenate([shapely.get_parts(shapely.boundary(kara)), shapely.boundary(shapely.transform(g[np.isin(cl, ['island', 'islet'])], M))])
parca = []
for c in kiyi:                                   # uzun çizgileri böl ki ağaç hızlı arasın
    c = shapely.get_coordinates(c)
    parca += [shapely.LineString(c[i:i + 100]) for i in range(0, max(len(c) - 1, 0), 99) if len(c[i:i + 100]) > 1]
kagac = shapely.STRtree(parca)
kayit = []
for gg, k in zip(g[kod != ''], kod[kod != '']):
    m = shapely.transform(gg, M)
    olcek = 1 / math.cos(math.radians(shapely.get_coordinates(gg)[0][1]))
    if not len(kagac.query(m, 'dwithin', distance=60 * olcek)): continue
    m = shapely.simplify(m, 10 * olcek)
    for q in shapely.get_parts(m):
        t = shapely.get_type_id(q)
        q = shapely.get_exterior_ring(q) if t == 3 else q
        xy = shapely.get_coordinates(q)
        la = np.degrees(2 * np.arctan(np.exp(xy[:, 1] / 6378137)) - np.pi / 2); lo = xy[:, 0] / 111319.490793
        kayit.append([k, 1 if t == 3 else 0, [[round(a, 5), round(b, 5)] for a, b in zip(la.tolist(), lo.tolist())]])
json.dump({'kaynak': f'OpenStreetMap (Overture Maps {SURUM}, base/land)', 'lisans': '© OpenStreetMap katkıda bulunanlar, ODbL',
           'uretildi': bugun, 'kodlar': {'K': 'ROCK', 'S': 'SAND', 'C': 'MIXED'}, 'sekiller': kayit},
          open(f'{KOK}/kiyi-tipi.json', 'w'), ensure_ascii=False, separators=(',', ':'))
import collections
print('hücre', int((izgara > 0).sum()), dict(zip(*[x.tolist() for x in np.unique(izgara, return_counts=True)])), 'kıyı', collections.Counter(r[0] for r in kayit))
