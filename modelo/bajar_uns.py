# bajar_uns.py <segundos>: fotos del Unsplash Lite Dataset (solo para entrenar; no se redistribuyen).
import csv,sys,os,io,time,random,collections,urllib.request,concurrent.futures as cf
from PIL import Image
G=os.environ.get('DATOS','.')+'/'; seg=float(sys.argv[1]); t0=time.time(); os.makedirs(G+'f/uns',exist_ok=True); csv.field_size_limit(10**9)
NO={'text','poster','selfie','portrait','face','advertisement','logo','collage','screen','drawing','painting','label','document','page','head','smile'}
mal=set()
for r in csv.DictReader(open(G+'uns/d/keywords.tsv000'),delimiter='\t'):
    c=[float(r[k] or 0) for k in r if k.startswith('ai_service') and k.endswith('confidence')]
    if r['keyword'].lower() in NO and max(c+[0])>=55: mal.add(r['photo_id'])
l=[];n=collections.Counter(); R=list(csv.DictReader(open(G+'uns/d/photos.tsv000'),delimiter='\t')); random.Random(7).shuffle(R)
for r in R:
    w,h=int(r['photo_width']),int(r['photo_height']); q=max(w,h)/min(w,h); u=r['photo_image_url']
    if r['photo_id'] in mal or not 1.15<=q<=1.65 or not u.startswith('https://images.unsplash.com/') or n[r['photographer_username']]>=12: continue
    n[r['photographer_username']]+=1; l.append((w>h,r['photo_id'],u))
l.sort(key=lambda t:t[0]); print('elegidas',len(l),'verticales',sum(not t[0] for t in l),'descartadas por tema',len(mal),flush=True); err=collections.Counter()
def una(t):
    f=G+'f/uns/%s.jpg'%t[1]
    if os.path.exists(f) or time.time()-t0>seg: return 0
    try:
        d=urllib.request.urlopen(t[2]+'?fm=jpg&q=88&w=448&h=448&fit=max',timeout=15).read(); im=Image.open(io.BytesIO(d)); im.load(); assert max(im.size)<=450; open(f+'.t','wb').write(d); os.rename(f+'.t',f); return 1
    except Exception as e: err[str(e)[:50]]+=1; time.sleep(.5); return 0
with cf.ThreadPoolExecutor(24) as ex: r=sum(ex.map(una,l))
print('+%d'%r,'%.0fs'%(time.time()-t0),err.most_common(3))
