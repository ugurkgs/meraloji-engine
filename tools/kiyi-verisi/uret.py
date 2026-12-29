import os
from adlar import *
import shapely,math
IL_KIYI=json.load(open(os.environ['DEPO']+'/tr-coastal-localities.json'))['features'];IL_KIYI={f['properties']['il'] for f in IL_KIYI}
X,Y,J,ad,C=pickle.load(open('kiyiad2.pkl','rb'))
C=[(re.sub(r' Merkez$','',a),b) for a,b in C]
k=np.array([math.cos(math.radians(39))*111.32,110.57]);XY=np.c_[X,Y]
# iç sınırlar: gerçek deniz kıyısından (kara parçası dış halkası) 1 km'den uzak örnek atılır
L=pq.read_table('land.parquet');cl=np.array(L['class'].to_pylist());g=shapely.from_wkb(np.array(L['geometry'].to_pylist(),dtype=object))
ada=g[np.isin(cl,['island','islet'])];ana=np.array(pickle.load(open('kiyipts.pkl','rb')),float)
ap=shapely.get_coordinates(shapely.segmentize(ada,.003));T=shapely.STRtree(shapely.points(np.vstack([ana,ap])*k))
q=np.zeros(len(XY),bool);q[np.unique(T.query(shapely.points(XY*k),'dwithin',distance=.6)[0])]=1
q&=np.array([C[j][1] in IL_KIYI for j in J])
q|=np.array([C[j][1]=='Kastamonu' for j in J])&(Y>41.75)|np.array([C[j][1]=='Sinop' for j in J])&(Y>41.93)
C=[('Bodrum' if a=='Kara Ada' else a,b) for a,b in C]
for c,v in collections.Counter((C[j][1],C[j][0]) for j,z,x in zip(J,q,XY) if not z and C[j][1] in IL_KIYI).most_common(40): print(c,v,end='; ')
print('kıyı',q.sum(),'atılan',(~q).sum())
# segmentler: ardışık (aynı ilçe, <0.9 km)
idx=np.where(q)[0];d=np.hypot(*(np.diff(XY[idx],axis=0)*k).T)
cont=np.r_[False,(np.diff(idx)==1)&(d<.9)&(J[idx][1:]==J[idx][:-1])]
# tek kelimeye indirilen adlar için: ilk kelime ilçede en az 2 farklı tam adda geçmeli
tam=collections.defaultdict(set)
for i in idx:
    if ad[i]: tam[J[i],temiz(ad[i]).split(' ')[0]].add(temiz(ad[i]))
def ad2(i):
    a=temiz(ad[i]);c,il=C[J[i]];y=yer(ad[i],c)
    if y and y!=a and len(tam[J[i],y])<2: y=a if not kisi.search(a) and len(a)<=20 and cn[a]<25 else ''
    return '' if y==il or len(y)<4 and y!='Kum' or y=='Deniz' else y
adT,adI,cz=[],{},[]
for n,i in enumerate(idx):
    key=(C[J[i]][1],C[J[i]][0],ad2(i))
    if key not in adI: adI[key]=len(adT);adT.append(list(key))
    p=[round(X[i]*1e4),round(Y[i]*1e4)]
    if cont[n]: cz[-1][0]+=[p[0]-son[0],p[1]-son[1]];cz[-1][1].append(adI[key])
    else: cz.append([p[:],[adI[key]]])
    son=p
# Yunan adaları
ADA={(39.17,26.24):('Midilli','Lesbos','Λέσβος'),(36.18,27.95):('Rodos','Rhodes','Ρόδος'),(38.4,26.02):('Sakız','Chios','Χίος'),(37.73,26.81):('Sisam','Samos','Σάμος'),(35.6,27.16):('Kerpe','Karpathos','Κάρπαθος'),(36.82,27.13):('İstanköy','Kos','Κως'),(37.6,26.15):('İkarya','Ikaria','Ικαρία'),(40.45,25.58):('Semadirek','Samothraki','Σαμοθράκη'),(36.99,26.97):('Kilimli','Kalymnos','Κάλυμνος'),(37.15,26.83):('Leros','Leros','Λέρος'),(36.59,27.83):('Sömbeki','Symi','Σύμη'),(36.43,27.36):('Tilos','Tilos','Τήλος'),(36.59,27.17):('Nisiros','Nisyros','Νίσυρος'),(37.33,26.56):('Patmos','Patmos','Πάτμος'),(38.57,25.58):('Psara','Psara','Ψαρά'),(36.23,27.57):('Halki','Halki','Χάλκη')}
for q2 in ada:
    e=ADA.get((round(q2.centroid.y,2),round(q2.centroid.x,2)))
    if not e or q2.area<1e-3: continue
    key=('GR',e[0],'',e[1],e[2]);adT.append(list(key));r=shapely.get_exterior_ring(max(shapely.get_parts(q2),key=lambda z:z.area));m=int(r.length/.004)
    c=np.round(shapely.get_coordinates(shapely.line_interpolate_point(r,np.r_[np.arange(m)*r.length/m,0]))*1e4).astype(int)
    cz.append([[int(v) for v in np.r_[c[0],np.diff(c,axis=0).ravel()]],[len(adT)-1]*len(c)])
def rle(a):
    o=[]
    for v in a:
        if o and o[-2]==v:o[-1]+=1
        else:o+=[v,1]
    return o
out={'kaynak':'OpenStreetMap (ODbL), Overture Maps 2026-12-16; tools/kiyi-verisi-uret.py','olcek':10000,'adlar':adT,'cizgiler':[[a,rle(b)] for a,b in cz]}
json.dump(out,open('kiyi-cizgisi.json','w'),ensure_ascii=False,separators=(',',':'))
import os;print('ad',len(adT),'çizgi',len(cz),'nokta',sum(len(b) for a,b in cz),os.path.getsize('kiyi-cizgisi.json'))
print('ilçe',len({tuple(a[:2]) for a in adT if a[0]!='GR'}));eski={(f['properties']['il'],f['properties']['ilce']) for f in json.load(open(os.environ['DEPO']+'/tr-coastal-localities.json'))['features']};yeni={tuple(a[:2]) for a in adT};print('eskide var yenide yok',eski-yeni);print('yeni ilçe',[a for a in yeni-eski if a[0]!='GR'])
