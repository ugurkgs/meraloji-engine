# Yunanistan kıyısını kiyi-cizgisi.json'a ekler (eski GR kayıtlarının yerine geçer).
# Çalıştır: python3 yunanistan.py indir | python3 yunanistan.py uret   (DEPO = bu deponun yolu)
# Ad kuralı: adada "Ada Köy", ana kara + Girit + Eğriboz'da "Kasaba Köy". Birleşik ad tek alandadır (ilce/en/el), yer boş kalır.
import sys,os,json,math,re,collections,unicodedata
import numpy as np,shapely,pyarrow.parquet as pq

def indir():
    import pyarrow.dataset as ds,pyarrow.fs as fs
    px=os.environ.get('HTTPS_PROXY')
    s=fs.S3FileSystem(anonymous=True,region='us-west-2',**({'proxy_options':px} if px else {}))
    R='overturemaps-us-west-2/release/2026-12-16.0/';f=ds.field
    b=(f('bbox','xmin')<30)&(f('bbox','xmax')>19)&(f('bbox','ymin')<41.9)&(f('bbox','ymax')>34.6)
    def al(p,cols,flt,out): pq.write_table(ds.dataset(R+p,filesystem=s,format='parquet').to_table(columns=cols,filter=b&flt),out)
    al('theme=divisions/type=division',['names','subtype','class','geometry','population'],f('country')=='GR','gr-division.parquet')
    al('theme=divisions/type=division_area',['names','subtype','class','geometry'],f('country')=='GR','gr-area.parquet')
    al('theme=base/type=land',['names','subtype','class','geometry'],f('class').isin(['land','island','islet']),'gr-land.parquet')

# Türkçede bugün kullanılan adlar. Haritadaki "tr" adları çoğu yerde unutulmuş Osmanlı adı (Leros=İleriye) olduğundan alınmaz.
TR_ADA={'Λέσβος':'Midilli','Ρόδος':'Rodos','Χίος':'Sakız','Σάμος':'Sisam','Κάρπαθος':'Kerpe','Κως':'İstanköy','Ικαρία':'İkarya','Σαμοθράκη':'Semadirek','Κάλυμνος':'Kilimli','Λέρος':'Leros','Σύμη':'Sömbeki','Τήλος':'Tilos','Νίσυρος':'Nisiros','Πάτμος':'Patmos','Ψαρά':'Psara','Χάλκη':'Halki',
 'Μεγίστη':'Meis','Λήμνος':'Limni','Θάσος':'Taşoz','Κέρκυρα':'Korfu','Κεφαλονιά':'Kefalonya','Ζάκυνθος':'Zakintos','Μύκονος':'Mikonos','Σαντορίνη':'Santorini','Αστυπάλαια':'Astipalya','Κύθηρα':'Çuha Adası','Νάξος':'Naksos','Σύρος':'Siros','Σκύρος':'Skiros','Άγιος Ευστράτιος':'Bozbaba','Αίγινα':'Egina','Σαλαμίνα':'Salamis','Ύδρα':'Hidra','Κύθνος':'Kitnos','Αμοργός':'Amorgos'}
EN_ADA={'Ικαρία':'Ikaria','Χάλκη':'Halki','Κεφαλονιά':'Kefalonia','Λήμνος':'Lemnos'}
TR_YER={'Αθήνα':'Atina','Θεσσαλονίκη':'Selanik','Πειραιάς':'Pire','Ηράκλειο':'Kandiye','Χανιά':'Hanya','Ρέθυμνο':'Resmo','Αλεξανδρούπολη':'Dedeağaç','Πρέβεζα':'Preveze','Ναύπακτος':'İnebahtı','Κόρινθος':'Korint','Χαλκίδα':'Halkida','Κομοτηνή':'Gümülcine','Μυτιλήνη':'Midilli'}
TR_YER={**TR_ADA,**TR_YER}
KIBRIT={'αι':'ai','ει':'ei','οι':'oi','ου':'ou','γγ':'ng','γκ':'gk','γξ':'nx','γχ':'nch','μπ':'mp','ντ':'nt','τσ':'ts','τζ':'tz'}
HARF=dict(zip('αβγδεζηθικλμνξοπρσςτυφχψω',['a','v','g','d','e','z','i','th','i','k','l','m','n','x','o','p','r','s','s','t','y','f','ch','ps','o']))
def latin(s):                              # İngilizce adı olmayan köyler için ELOT 743'e yakın çevriyazı
    d=''.join(c for c in unicodedata.normalize('NFD',s.lower()) if unicodedata.category(c)!='Mn')
    d=re.sub(r'([αεη])υ(?=[θκξπσςτφχψ]|\b)',r'\1f',d);d=re.sub(r'([αεη])υ',r'\1v',d);d=re.sub(r'\bμπ','b',d)
    for a,b in KIBRIT.items(): d=d.replace(a,b)
    return ' '.join(w[:1].upper()+w[1:] for w in ''.join(HARF.get(c,c) for c in d).split(' '))
def tek(s):                                # çok vurgulu eski yazımı bugünkü tek vurguya indirir
    d=unicodedata.normalize('NFD',s);d=''.join('\u0301' if c in'\u0300\u0342' else c for c in d if c not in'\u0313\u0314\u0345')
    return unicodedata.normalize('NFC',d)
EL2LA=str.maketrans('ΑΒΕΖΗΙΚΜΝΟΡΤΥΧαο','ABEZHIKMNOPTYXao');LA2EL=str.maketrans('ABEZHIKMNOPTYXao','ΑΒΕΖΗΙΚΜΝΟΡΤΥΧαο')  # karışık alfabe
def ad(n):
    par=lambda s:re.sub(r'\s*\(.*?\)','',s).strip()
    el=par(tek(n['primary'].strip()));el=el.translate(LA2EL) if re.search('[α-ω]',el) else el
    en=par(dict(n['common'] or []).get('en') or latin(el));en=''.join(c for c in unicodedata.normalize('NFD',en) if unicodedata.category(c)!='Mn').translate(EL2LA)
    return el,en

def uret():
    for z in(TR_ADA,TR_YER,EN_ADA):
        for k in list(z): z[tek(k)]=z.pop(k)
    A=pq.read_table('gr-area.parquet').to_pylist();D=pq.read_table('gr-division.parquet').to_pylist();L=pq.read_table('gr-land.parquet').to_pylist()
    lg=shapely.from_wkb(np.array([x['geometry'] for x in L],dtype=object))
    ulke=[shapely.from_wkb(x['geometry']) for x in A if x['subtype']=='country' and x['class']=='land'][0]
    parca=shapely.get_parts(ulke);pt=shapely.STRtree(parca)
    il=[x for x in A if x['subtype']=='county' and x['class']=='land'];il+=[x for x in A if x['subtype']=='region' and x['class']=='land' and 'Αγίου Όρους' in x['names']['primary']];ig=[shapely.from_wkb(x['geometry']) for x in il]
    kx=math.cos(math.radians(38.5))*111.32;K=np.array([kx,110.57])
    # kıyı örnekleri: belediye sınırlarının denize bakan kısmı, 0.004 derece (~400 m)
    X=[];J=[];HAT=[];TEMSIL=[];h=0
    for j,q in enumerate(ig):
        for p in shapely.get_parts(q):
            TEMSIL.append(p.representative_point());r=shapely.get_exterior_ring(p);m=max(4,int(r.length/.004))
            X.append(shapely.get_coordinates(shapely.line_interpolate_point(r,np.r_[np.arange(m)*r.length/m,0])));J+=[j]*(m+1);HAT+=[h]*(m+1);h+=1
    X=np.vstack(X);J=np.array(J);HAT=np.array(HAT);den=np.zeros(len(X),int)
    for a in np.arange(0,2*np.pi,np.pi/6):
        P=shapely.points(X[:,0]+.0018*np.cos(a)/np.cos(np.radians(X[:,1])),X[:,1]+.0018*np.sin(a));k=np.ones(len(X),bool);k[np.unique(shapely.STRtree(P).query(lg,'intersects')[1])]=0;den+=k
    kiyi=np.where(den>=2)[0]
    # adalar
    shapely.prepare(ulke);ADA=[];KUC=[]
    for x,q in zip(L,lg):
        if x['class'] in('island','islet') and x['names'] and x['names']['primary'] and ulke.intersects(q.representative_point()):
            el,en=ad(x['names'])
            if el in('Κρήτη','Εύβοια') or 'Χερσ' in el: continue
            en=EN_ADA.get(el,en);en=en.replace('Nisís ','');(ADA if q.area*9700>1 else KUC).append((q,TR_ADA.get(el,en),en,el))
    eksik=set(TR_ADA)-{a[3] for a in ADA}
    if eksik: print('haritada bulunamayan ada adı:',eksik)
    at=shapely.STRtree([a[0] for a in ADA])
    # yerleşimler
    Y=[]
    for d in D:
        if d['subtype']!='locality' or d['class'] not in('village','town','city') or not d['names'] or not d['names']['primary']: continue
        el,en=ad(d['names'])
        if not re.search('[α-ω]',el): continue
        p=shapely.from_wkb(d['geometry']);Y.append((p.x*kx,p.y*110.57,TR_YER.get(el,en),en,el,d['class']=='city' or (d['population'] or 0)>=2500,min(12,6*math.log10(max(d['population'] or 0,2500)/2500))))
    yg=shapely.points([(y[0]/kx,y[1]/110.57) for y in Y])
    yil=np.full(len(Y),-1);a,b=shapely.STRtree(ig).query(yg,'intersects');yil[a]=b
    ypar=np.full(len(Y),-1);a,b=pt.query(yg,'intersects');ypar[a]=b
    yada=np.full(len(Y),-1);a,b=at.query(yg,'intersects');yada[a]=b
    yt=shapely.STRtree(shapely.points([y[:2] for y in Y]))
    kt=shapely.STRtree(shapely.points(X[kiyi]*K));yakin=set(kt.query(shapely.points([y[:2] for y in Y]),'dwithin',distance=5)[0].tolist())
    kas=np.array([i for i,y in enumerate(Y) if y[5] and i in yakin]);kxy=np.array([Y[i][:2] for i in kas]);agir=np.array([Y[i][6] for i in kas])  # büyük kente öncelik (km)
    hp=np.full(h,-1);a,b=pt.query(TEMSIL,'intersects');hp[a]=b;par=hp[HAT]            # hangi kara parçası
    ha=np.full(h,-1);a,b=at.query(TEMSIL,'intersects');ha[a]=b                      # hangi ada
    buyuk=[n for n,q in enumerate(parca) if q.area*9700>1];bt=shapely.STRtree(parca[buyuk]);bada={}
    for t in range(h):                                                              # adı olmayan adacık: en yakın büyük kara parçası adaysa onun adı
        if ha[t]>=0 or hp[t]>=0 and parca[hp[t]].area*9700>1: continue
        n=int(bt.nearest(TEMSIL[t]))
        if n not in bada: c=at.query(parca[buyuk[n]].representative_point(),'intersects');bada[n]=c[0] if len(c) else -1
        if shapely.distance(parca[buyuk[n]],TEMSIL[t])<.15: ha[t]=bada[n];hp[t]=buyuk[n]
    kt2=shapely.STRtree([k[0] for k in KUC]);uz={}                                 # açıktaki küçük adacık: kendi adı
    for t in range(h):
        if ha[t]<0 and (hp[t]<0 or parca[hp[t]].area*9700<=1):
            c=kt2.query(TEMSIL[t],'intersects')
            if len(c): uz[t]=KUC[c[0]][1:]
    par=hp[HAT]
    adT=[];adI={};cz=[];son=None;say=collections.Counter()
    for i in kiyi:
        x=X[i]*K;ai=ha[HAT[i]]
        c=[t for t in yt.query(shapely.points(x),'dwithin',distance=3.5) if yil[t]==J[i] and (ai<0 or yada[t]==ai) and len(Y[t][3])<=22]
        koy=min(c,key=lambda t:math.hypot(Y[t][0]-x[0],Y[t][1]-x[1])) if c else None
        if ai>=0: bas=ADA[ai][1:];tur='ada'
        elif HAT[i] in uz: bas=uz[HAT[i]];tur='adacık';koy=None
        else:
            d=np.hypot(*(kxy-x).T);ayni=(yil[kas]==J[i])&(d<40);kara=(ypar[kas]==par[i])&(d<40)
            z=ayni if ayni.any() else kara if kara.any() else d<25
            ic=np.where(yil==J[i])[0]
            if 'Αγίου Όρους' in il[J[i]]['names']['primary']: bas=('Aynaroz','Mount Athos','Άγιο Όρος');tur='Aynaroz'
            elif z.any(): bas=Y[kas[np.where(z)[0][(d-agir)[z].argmin()]]][2:5];tur='kasaba'
            elif koy is not None: bas=Y[koy][2:5];tur='köy'
            elif len(ic): bas=Y[min(ic,key=lambda t:math.hypot(Y[t][0]-x[0],Y[t][1]-x[1]))][2:5];tur='uzak köy'
            else: bas=Y[kas[(d-agir).argmin()]][2:5];tur='uzak kasaba'
        y=Y[koy][2:5] if koy is not None else None
        if y and tur=='kasaba' and (Y[koy][5] or max(len(bas[k])+len(y[k]) for k in range(3))>27): bas,y=y,None
        if y and (y[1]==bas[1] or y[2]==bas[2] or y[2] in('Χώρα','Λιμάνι')): y=None
        say[tur]+=1;key=tuple(f'{u} {v}' for u,v in zip(bas,y)) if y else tuple(bas)
        if key not in adI: adI[key]=len(adT);adT.append(['GR',key[0],'',key[1],key[2]])
        q=np.round(X[i]*1e4).astype(int)
        if son is not None and i==son[0]+1 and HAT[i]==HAT[i-1]: cz[-1][0]+=[int(v) for v in q-son[1]];cz[-1][1].append(adI[key])
        else: cz.append([[int(v) for v in q],[adI[key]]])
        son=(i,q)
    print('nokta',len(kiyi),'ad',len(adT),dict(say))
    yol=os.environ['DEPO']+'/kiyi-cizgisi.json';v=json.load(open(yol,encoding='utf8'))
    adlar=[a for a in v['adlar'] if a[0]!='GR'];yeni={n:k for k,n in enumerate(n for n,a in enumerate(v['adlar']) if a[0]!='GR')}
    cizgi=[[d,[yeni[r[n]] if n%2==0 else r[n] for n in range(len(r))]] for d,r in v['cizgiler'] if v['adlar'][r[0]][0]!='GR']
    def rle(a):
        o=[]
        for n in a:
            if o and o[-2]==n: o[-1]+=1
            else: o+=[n,1]
        return o
    v['cizgiler']=cizgi+[[d,rle([len(adlar)+n for n in r])] for d,r in cz];v['adlar']=adlar+adT
    json.dump(v,open(yol,'w',encoding='utf8'),ensure_ascii=False,separators=(',',':'));print('bayt',os.path.getsize(yol))

if __name__=='__main__': {'indir':indir,'uret':uret}[sys.argv[1]]()
