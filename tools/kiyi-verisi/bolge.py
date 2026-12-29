import os
import pyarrow.parquet as pq,shapely,numpy as np,json,math,collections,pickle
from shapely.geometry import box,Point,shape,mapping
L=pq.read_table('land.parquet');cl=np.array(L['class'].to_pylist());g=shapely.from_wkb(np.array(L['geometry'].to_pylist(),dtype=object));g=g[np.isin(cl,['land','island','islet'])]
B=box(26.0,39.95,30.05,41.25);b=shapely.bounds(g);s=(b[:,0]<30.1)&(b[:,2]>25.9)&(b[:,1]<41.3)&(b[:,3]>39.9)
K=shapely.union_all(shapely.intersection(g[s],B));deniz=B.difference(K)
# Çanakkale Boğazı ağzı: Seddülbahir-Kumkale (26.17), İstanbul Boğazı kuzey ağzı 41.225
kes=deniz.difference(box(25.9,39.9,26.18,40.1)).difference(box(28.5,41.225,30.1,41.3)).difference(box(26,39.9,26.19,40.2))
M=next(q for q in shapely.get_parts(kes) if q.contains(Point(28,40.75)));print('marmara',M.bounds,round(M.area*111.32*84.3),'km2')
saros=next(q for q in shapely.get_parts(deniz.intersection(box(26.2,40.25,27.0,40.8))) if q.contains(Point(26.6,40.55)));print('saros',saros.bounds)
f=1/math.cos(math.radians(40.6))
def tampon(q,km): 
    q=shapely.transform(q,lambda c:c*[1/f,1]);return shapely.transform(q.buffer(km/111),lambda c:c*[f,1])
yM=tampon(M,1.8).difference(tampon(saros,1.8)).simplify(.001);yM=max(shapely.get_parts(yM),key=lambda q:q.area)
yS=tampon(saros,1.8).difference(yM).simplify(.001);yS=max(shapely.get_parts(yS),key=lambda q:q.area)
yM=shapely.Polygon(yM.exterior);yS=shapely.Polygon(yS.exterior)
print('köşe',len(yM.exterior.coords),len(yS.exterior.coords))
old=json.load(open(os.environ['DEPO']+'/tr-sea-regions.json'))['features'];O=[(f['properties']['name'],shape(f['geometry'])) for f in old]
P,S,kr,tr,on=pickle.load(open('ornek.pkl','rb'))
def bol(T,p):
    for n,q in T:
        if q.contains(p):return n
    return '-'
# yeniden: kuzey Boğaz ağzı dışı karadeniz
N=[('MARMARA',yM),('EGE',yS)]+O
i=np.where(~kr)[0];e=np.array([bol(O,S[k]) for k in i]);y=np.array([bol(N,S[k]) for k in i]);m=e!=y
print('deniz örneği',len(i),'değişen',m.sum(),collections.Counter(zip(e[m],y[m])))
ger=np.array(['MARMARA' if M.contains(S[k]) else '' for k in i]);print('gerçek Marmara',(ger!='').sum(),'eski',collections.Counter(e[ger!='']),'yeni',collections.Counter(y[ger!='']));print('Marmara değil ama yazıyor: eski',((ger=='')&(e=='MARMARA')).sum(),'yeni',((ger=='')&(y=='MARMARA')).sum(),[(round(P[i[k]][1],3),round(P[i[k]][0],3)) for k in np.where((ger=='')&(y=='MARMARA'))[0][:10]])
print('eski bölgesiz',collections.Counter(tr[i][e=='-']),[(round(P[i[k]][1],2),round(P[i[k]][0],2)) for k in np.where(e=='-')[0][:12]])
for n,p in {'Çanakkale':(26.38,40.15),'Gelibolu':(26.68,40.40),'Saros iç':(26.83,40.61),'Bozcaada':(26.0,39.83),'Rumeli Feneri':(29.13,41.24),'Beykoz':(29.08,41.13),'İğneada':(28.05,41.87),'Fethiye':(29.08,36.65),'Marmaris':(28.27,36.82),'Dalaman':(28.75,36.68),'Datça':(27.65,36.68)}.items():print(n,bol(O,Point(p)),bol(N,Point(p)))
json.dump({'type':'FeatureCollection','features':[{'type':'Feature','properties':{'name':n},'geometry':{'type':'Polygon','coordinates':[[[round(a,4),round(b,4)] for a,b in q.exterior.coords]]}} for n,q in N]},open('yeni-bolge.json','w'),ensure_ascii=False)
yM=max(shapely.get_parts(yM.difference(box(28.5,41.222,30.2,41.4))),key=lambda q:q.area)
N[0]=('MARMARA',yM);y=np.array([bol(N,S[k]) for k in i])
print('son: Marmara eksik',((ger!='')&(y!='MARMARA')).sum(),'fazla',((ger=='')&(y=='MARMARA')).sum(),'değişen',(y!=e).sum(),bol(N,Point(29.13,41.24)))
json.dump({'type':'FeatureCollection','features':[{'type':'Feature','properties':{'name':n},'geometry':{'type':'Polygon','coordinates':[[[round(a,4),round(b,4)] for a,b in q.exterior.coords]]}} for n,q in N]},open('yeni-bolge.json','w'),ensure_ascii=False)
