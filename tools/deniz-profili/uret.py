#!/usr/bin/env python3
"""Günlük deniz sıcaklığı profili: Copernicus Marine (Akdeniz + Karadeniz) -> deniz-profili.bin.gz

Kullanım: python3 uret.py <çıktı.bin.gz>
Giriş: COPERNICUSMARINE_SERVICE_USERNAME / COPERNICUSMARINE_SERVICE_PASSWORD ortam değişkenleri.
Okuyan: denizprofili.js. Yalnız uygulamadaki Termoklin sahnesini besler, puana girmez.

Dosya (gzip içinde): "MDP1" | başlık boyu (uint32 LE) | başlık JSON | her alan için: deniz maskesi (bayt başına 8 hücre,
en anlamsız bit önce) + deniz hücreleri [gün][derinlik][hücre] uint8; 0 = o derinlikte dip, değilse T = (v - 1) * 0.15 - 3.

Generated using E.U. Copernicus Marine Service Information
  https://doi.org/10.25423/CMCC/MEDSEA_ANALYSISFORECAST_PHY_006_013_EAS8
  https://doi.org/10.25423/CMCC/BLKSEA_ANALYSISFORECAST_PHY_007_001_EAS6
"""
import datetime as dt
import gzip
import json
import struct
import sys

import numpy as np
import copernicusmarine as cm

ALANLAR = {'akdeniz': 'cmems_mod_med_phy-temp_anfc_4.2km_P1D-m', 'karadeniz': 'cmems_mod_blk_phy-temp_anfc_2.5km_P1D-m'}
DERINLIK = [1, 5, 10, 15, 20, 25, 30, 40, 50, 60, 80]
GUNLER = [0, 2, 4, 6]          # su tabakası yavaş değişir; iki günde bir yeter, sunucuda bellek yarıya iner


def alan(ad, kume, bugun):
    d = cm.open_dataset(dataset_id=kume, service='arco-geo-series', vertical_axis='elevation', chunk_size_limit=0)['thetao']
    gunler = [np.datetime64(bugun + dt.timedelta(days=g)) for g in GUNLER]
    d = d.sel(elevation=[-z for z in DERINLIK], method='nearest')
    eksik = [str(g) for g in gunler if g not in d.time.values.astype('datetime64[D]')]
    if eksik:
        raise SystemExit(f'{ad}: gün yok {eksik}')
    d = d.sel(time=[g.astype('datetime64[ns]') for g in gunler], method='nearest').transpose('time', 'elevation', 'latitude', 'longitude').load()
    v, la, lo = d.values, d.latitude.values.astype(float), d.longitude.values.astype(float)
    deniz = np.isfinite(v[0, 0])
    q = np.where(np.isfinite(v), np.clip(np.round((v + 3) / .15), 0, 254) + 1, 0).astype('u1')[:, :, deniz]
    en_dusuk, en_yuksek = float(np.nanmin(v)), float(np.nanmax(v))
    # Yanlış birim (Kelvin) ya da boş küme dosyaya girmesin: eskisi yerinde kalsın
    if not (deniz.sum() > 20000 and -3 <= en_dusuk and en_yuksek < 35):
        raise SystemExit(f'{ad}: beklenmedik veri hücre={int(deniz.sum())} {en_dusuk}..{en_yuksek}')
    bilgi = {'ad': ad, 'kume': kume, 'lat0': la[0], 'lon0': lo[0], 'dLat': float((la[-1] - la[0]) / (len(la) - 1)),
             'dLon': float((lo[-1] - lo[0]) / (len(lo) - 1)), 'ny': len(la), 'nx': len(lo), 'hucre': int(deniz.sum()),
             'z': [round(float(-e), 1) for e in d.elevation.values]}
    print(ad, q.shape, f'{en_dusuk:.1f}..{en_yuksek:.1f} C', flush=True)
    return bilgi, np.packbits(deniz.ravel(), bitorder='little').tobytes() + q.tobytes()


def main():
    bugun = dt.datetime.now(dt.timezone.utc).date()
    parca = [alan(ad, kume, bugun) for ad, kume in ALANLAR.items()]
    baslik = json.dumps({'uretim': dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'),
                         'gunler': [str(bugun + dt.timedelta(days=g)) for g in GUNLER], 'alanlar': [b for b, _ in parca],
                         'kaynak': 'Generated using E.U. Copernicus Marine Service Information'}).encode()
    ham = b'MDP1' + struct.pack('<I', len(baslik)) + baslik + b''.join(v for _, v in parca)
    with open(sys.argv[1], 'wb') as f:
        f.write(gzip.compress(ham, 9))


main()
