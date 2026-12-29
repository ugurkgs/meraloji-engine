from kiyi import *
s,geo=pickle.load(open('tr.pkl','rb'));hg=shapely.from_wkb(geo);ht=shapely.STRtree(hg)
L=g[cl=='land'];U=shapely.union_all(shapely.buffer(L,2));P=np.array(shapely.get_parts(U));a=shapely.area(P);o=np.argsort(-a)[:4]
pts=[]
def ll(x,y):return x/111319.490793,math.degrees(2*math.atan(math.exp(y/6378137))-math.pi/2)
for q in P[o]:
    r=shapely.get_exterior_ring(q);print('parca',[round(v,2) for v in ll(*shapely.bounds(q)[:2])+ll(*shapely.bounds(q)[2:])])
    n=int(shapely.length(r)/330)
    for d in range(n):
        p=shapely.line_interpolate_point(r,d*330);x,y=ll(p.x,p.y)
        if 25.6<x<41.52 and 35.93<y<41.97 and not(x<26.05 and y>40.3) and x>26.0: 
            # kutu kenarı değil
            if shapely.bounds(q)[0]+500<p.x<shapely.bounds(q)[2]-500 and shapely.bounds(q)[1]+500<p.y<shapely.bounds(q)[3]-500: pts.append((x,y,p))
print('kiyi noktasi',len(pts))
import collections
for R in(60,150):
    C=collections.Counter();bol=collections.defaultdict(collections.Counter);cap=collections.Counter()
    for x,y,p in pts:
        z=yakin(p,R/math.cos(math.radians(y)));k=z[0] if z else 'yok'
        B='Karadeniz' if y>41.0 and x>28.0 or x>31 and y>40 else 'Marmara' if y>40.2 and x>26 else 'Ege' if x<28.3 else 'Akdeniz'
        C[k]+=1;bol[B][k]+=1
        if R==150:
            j,d=ht.query_nearest(p,return_distance=True)
            cap[k,str(s[j[0]]) if d[0]<800 else 'harita bos']+=1
    n=len(pts);print(R,'m',{k:round(v/n*100,1) for k,v in C.most_common()})
    for b,c in bol.items():print('  ',b,sum(c.values()),{k:round(v/sum(c.values())*100) for k,v in c.most_common()})
for k in['KAYA','KUM','KUMSAL','CAKIL','yok']:
    c={h:v for (a_,h),v in cap.items() if a_==k};t=sum(c.values());print(k,t,{h:round(v/t*100) for h,v in sorted(c.items(),key=lambda z:-z[1])})
pickle.dump([(x,y) for x,y,_ in pts],open('kiyipts.pkl','wb'))
