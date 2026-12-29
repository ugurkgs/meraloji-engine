import pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.compute as pc, pyarrow.parquet as pq, sys, time, collections, os
px=os.environ.get('HTTPS_PROXY')
s=fs.S3FileSystem(anonymous=True,region='us-west-2',**({'proxy_options':px} if px else {}))
R=sys.argv[1].rstrip('/')
t=time.time()
d=ds.dataset(f'overturemaps-us-west-2/{R}/theme=base/type=land',filesystem=s,format='parquet')
f=ds.field
b=(f('bbox','xmin')<41.8)&(f('bbox','xmax')>25.5)&(f('bbox','ymin')<42.3)&(f('bbox','ymax')>35.7)
k=f('class').isin(['beach','shingle','bare_rock','rock','cliff','sand','scree','reef','land','island','islet','dune','stone','shoal'])
T=d.to_table(columns=['id','subtype','class','surface','geometry','bbox'],filter=b&k)
pq.write_table(T,'land.parquet');print(T.num_rows,time.time()-t)
print(collections.Counter(zip(T['class'].to_pylist(),T['surface'].to_pylist())).most_common(40))
