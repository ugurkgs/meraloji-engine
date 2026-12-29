import pickle,collections,re,json,numpy as np,pyarrow.parquet as pq
X,Y,J,ad,C=pickle.load(open('kiyiad2.pkl','rb'))
temiz=lambda s:re.sub(r'\s+(Mahallesi|Mah\.?|mahallesi|Köyü|köyü|Belediyesi)$','',s or '').strip()
S=[temiz(d['names']['primary']) for d in pq.read_table('division.parquet').to_pylist() if d['subtype'] in('locality','macrohood') and d['class']!='hamlet']
cn=collections.Counter(S)
genel={'Merkez','Orta','Yeni','Sahil','Liman','Çarşı','Yalı','Yalı Mahallesi','Kale','Hisar','Cami','İskele','Aşağı','Yukarı','Gazi','Gaziler','İnönü','İsmetpaşa','Kordon','Hükümet','Cami Kebir','Camikebir','Camiikebir','Barış','Site','Sanayi','Tersane'}
kisi=re.compile(r'(Paşa|paşa|Atatürk|Cumhuriyet|Hürriyet|Mustafa|Kemal|Mehmet|Fevzi|Kazım|Gazi |Adnan|Menderes|Turgut|Eylül|Mayıs|Ekim|Ağustos|Temmuz|Mart|Şubat|Kurtuluş|Zafer|İstiklal|Milli|Bahçelievler|evler$|Siteler)')
def yer(a,ilce):
    a=temiz(a)
    if not a: return ''
    p=a.split(' ')
    if len(p)>1 and (p[-1] in genel or cn[p[-1]]>=20 or kisi.search(' '.join(p[1:]))) and cn[p[0]]<40: a=p[0]
    if a==ilce or a in genel or cn[a]>=25 or (kisi.search(a) and cn[a]>1) or re.search(r'\d',a) or len(a)<3 or len(a)>20: return ''
    if a in ilce or ilce in a: return '' 
    return a
