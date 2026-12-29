import pyarrow.dataset as ds,pyarrow.fs as fs,pyarrow.parquet as pq,os,sys,collections,time
s=fs.S3FileSystem(anonymous=True,region='us-west-2',proxy_options=os.environ['HTTPS_PROXY'])
R='overturemaps-us-west-2/release/2026-12-16.0/theme=divisions/type='
f=ds.field;ty=sys.argv[1];t=time.time()
d=ds.dataset(R+ty,filesystem=s,format='parquet')
b=(f('bbox','xmin')<45)&(f('bbox','xmax')>25.4)&(f('bbox','ymin')<42.4)&(f('bbox','ymax')>35.6)
c=[x for x in ['id','names','subtype','class','country','region','geometry','is_land','is_territorial','population','parent_division_id','division_id','local_type'] if x in d.schema.names]
T=d.to_table(columns=c,filter=b&(f('country')=='TR'));pq.write_table(T,ty+'.parquet')
print(ty,T.num_rows,round(time.time()-t),collections.Counter(zip(T['subtype'].to_pylist(),T['class'].to_pylist())).most_common(20))
