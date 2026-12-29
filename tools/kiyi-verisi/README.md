# Kıyı verisi üretimi

`kiyi-cizgisi.json` ve `tr-sea-regions.json` dosyalarını üretir. Kaynak: OpenStreetMap (ODbL), Overture Maps 2026-12-16.
Gerekenler: Python, pyarrow, shapely, numpy. Boş bir veri klasöründe, betikler `PYTHONPATH`'te ve `DEPO` bu deponun yolu iken sırayla:

1. `ov.py` → `land.parquet` (kara ve ada poligonları)
2. `div.py division` ve `div.py division_area` → yerleşimler, il ve ilçe sınırları
3. `kapsam.py` → `kiyipts.pkl` (ana kara kıyı noktaları). Dip ölçümünden kalma; `kiyi.py` ve `tr.pkl` dosyalarını proje klasöründeki `dip-denemesi/` içinden ister.
4. `kiyiad.py` → `kiyiad2.pkl` (her kıyı noktasının ilçesi ve en yakın köy/belde)
5. `uret.py` → `kiyi-cizgisi.json`
6. `bolge.py` → `yeni-bolge.json` (`tr-sea-regions.json` olarak kopyalanır; çalışması için eski bölge dosyası `DEPO`'da olmalı)

7. `yunanistan.py indir`, sonra `yunanistan.py uret` → `kiyi-cizgisi.json` içindeki Yunanistan kayıtlarını bütün ülkeyle değiştirir (`uret.py`'den sonra çalıştırılır; başka bir betiğin verisini istemez). Türkçe adlar betikteki elle seçilmiş listeden gelir.

Bilinen sınır: 42. enlemde kara karosu kesildiği için Kastamonu ve Sinop'un kuzey kıyısı `uret.py`'de enlem koşuluyla eklenir.
`bolge.py` içindeki son karşılaştırma `ornek.pkl` adlı deneme noktalarını ister; bu dosya depoda yok.
Denetim: `node tools/kontrol-kiyi-cizgisi.js`
