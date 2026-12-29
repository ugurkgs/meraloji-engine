import pyarrow.parquet as pq,shapely,numpy as np,json,math,collections,pickle,re
A=pq.read_table('division_area.parquet').to_pylist();D=pq.read_table('division.parquet').to_pylist()
L=pq.read_table('land.parquet');cl=np.array(L['class'].to_pylist());g=shapely.from_wkb(np.array(L['geometry'].to_pylist(),dtype=object))
lt=shapely.STRtree(g[np.isin(cl,['land','island','islet'])])
def kara(P):
    r=np.zeros(len(P),bool);r[np.unique(lt.query(P,'intersects')[0])]=1;return r
il={x['region']:x['names']['primary'] for x in A if x['subtype']=='region'}
C=[(x['names']['primary'],shapely.from_wkb(x['geometry']),il.get(x['region'],'')) for x in A if x['subtype']=='county' and x['class']=='land']
X=[];Y=[];J=[]
adim=.003
for j,(n,q,_) in enumerate(C):
    if q.bounds[1]>42.2: continue
    for r in shapely.get_parts(q):
        r=shapely.get_exterior_ring(r);m=max(4,int(r.length/adim));p=shapely.get_coordinates(shapely.line_interpolate_point(r,np.arange(m)*r.length/m))
        X+=p[:,0].tolist();Y+=p[:,1].tolist();J+=[j]*m
X=np.array(X);Y=np.array(Y);J=np.array(J);den=np.zeros(len(X),int)
for a in np.arange(0,2*np.pi,np.pi/6):
    den+=~kara(shapely.points(X+.0018*np.cos(a)/np.cos(np.radians(Y)),Y+.0018*np.sin(a)))
k=den>=2;X,Y,J=X[k],Y[k],J[k];print('kıyı örneği',len(X),'ilçe',len(set(J)))
# yerleşimler
S=[]
for d in D:
    if d['subtype'] in('locality','macrohood') and d['class']!='hamlet':
        p=shapely.from_wkb(d['geometry']);S.append((re.sub(r' (Mahallesi|Köyü|Mah\.?|Belediyesi|mahallesi|köyü)$','',d['names']['primary'] or ''),p.x,p.y,d['class'] or d['subtype'],d['population']))
sp=shapely.points([(s[1],s[2]) for s in S]);ct=shapely.STRtree([c[1] for c in C]);sj=np.full(len(S),-1);a,b=ct.query(sp,'intersects');sj[a]=b
print(collections.Counter(s[3] for s in S))
kx=np.cos(np.radians(39))*111.32
from numpy import hypot
st=shapely.STRtree(shapely.points(np.c_[[s[1]*kx for s in S],[s[2]*110.57 for s in S]]))
ad=[]
for x,y,j in zip(X,Y,J):
    c=st.query(shapely.Point(x*kx,y*110.57),'dwithin',distance=4)
    c=[i for i in c if sj[i]==j and S[i][0]]
    e=''
    if c:
        dd={i:hypot((S[i][1]-x)*111.32*math.cos(math.radians(y)),(S[i][2]-y)*110.57) for i in c}
        i=min(c,key=lambda i:dd[i]-(1.5 if S[i][3] in('town','city') else 0));e=S[i][0]
    ad.append(e)
ad=np.array(ad,object);print('yerleşim adı bulunan %',round((ad!='').mean()*100),'farklı ad',len(set(ad)))
pickle.dump((X,Y,J,ad,[(c[0],c[2]) for c in C]),open('kiyiad2.pkl','wb'))
def bul(la,lo):
    d=hypot((X-lo)*111.32*math.cos(math.radians(la)),(Y-la)*110.57);i=d.argmin();return round(d[i],1),ad[i],C[J[i]][0],C[J[i]][2]
for n,p in {'Gümüldür':(38.0603,27.0002),'Menderes açık':(38.0326,27.0404),'Selçuk':(37.9525,27.2657),'Kaş?':(36.1568,29.7634),'Mersin':(36.74,34.62),'Zeytinköy':(37.9778,27.2514),'Karaburun':(38.6636,26.4917),'Assos':(39.485,26.337),'Çandarlı':(38.937,26.9235),'Kalkan':(36.262,29.413),'Kekova':(36.19,29.86),'Olimpos':(36.39,30.48),'Patara':(36.259,29.304),'Saros':(40.6,26.8),'Akyarlar':(36.96,27.30),'Urla':(38.3829,26.8324),'Boğaz':(41.05,29.045),'Gökçeada':(40.24,25.9)}.items():print(n,bul(*p))
