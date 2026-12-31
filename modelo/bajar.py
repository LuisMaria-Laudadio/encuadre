# bajar.py <parte> <cuantas> <segundos>
import json,sys,os,io,time,urllib.request,concurrent.futures as cf
from PIL import Image
G=__import__('os').environ.get('DATOS','datos')+'/'; parte,n,seg=sys.argv[1],int(sys.argv[2]),float(sys.argv[3]); t0=time.time(); os.makedirs(G+'f/'+parte,exist_ok=True)
def una(t):
    f=G+'f/%s/%s.jpg'%(parte,t[0])
    if os.path.exists(f) or time.time()-t0>seg: return 0
    try:
        d=urllib.request.urlopen('https://open-images-dataset.s3.amazonaws.com/%s/%s.jpg'%(parte,t[0]),timeout=15).read(); im=Image.open(io.BytesIO(d)); im.draft('RGB',(512,512)); im=im.convert('RGB'); k=448/max(im.size); im.resize((round(im.width*k),round(im.height*k)),Image.LANCZOS).save(f+'.t','JPEG',quality=92); os.rename(f+'.t',f); return 1
    except Exception: return 0
with cf.ThreadPoolExecutor(48) as ex: r=sum(ex.map(una,json.load(open(G+'lista.json'))[parte][:n]))
print(parte,'+%d'%r,len(os.listdir(G+'f/'+parte)),'%.0fs'%(time.time()-t0))
