#!/usr/bin/env python3
"""OpenStreetMap kara poligonlarını Overture Maps'ten indirir (giriş gerekmez).

Kullanım: python3 indir.py <sürüm> <çıktı.parquet>      ör. 2026-12-16.0
Eski sürümler silinir; güncel liste:
  https://overturemaps-us-west-2.s3.amazonaws.com/?list-type=2&delimiter=/&prefix=release/
Gerekenler: pyarrow
"""
import os
import sys
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq

surum, cikti = sys.argv[1:3]
vekil = os.environ.get('HTTPS_PROXY')
s3 = fs.S3FileSystem(anonymous=True, region='us-west-2', **({'proxy_options': vekil} if vekil else {}))
d = ds.dataset(f'overturemaps-us-west-2/release/{surum}/theme=base/type=land', filesystem=s3, format='parquet')
f = ds.field
# Kapsamdan yarım derece geniş: kenardaki poligon parçaları eksik kalmasın.
kutu = (f('bbox', 'xmin') < 42.5) & (f('bbox', 'xmax') > 18.5) & (f('bbox', 'ymin') < 44) & (f('bbox', 'ymax') > 33.5)
t = d.to_table(columns=['id', 'class', 'geometry'], filter=kutu & f('class').isin(['land', 'island', 'islet']))
pq.write_table(t, cikti)
print(t.num_rows, 'poligon →', cikti)
