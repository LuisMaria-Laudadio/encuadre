# Pasa las fotos a dos bloques en memoria: verticales (320x240) y apaisadas (240x320). Saca las que tienen marco, paneles o están casi vacías.
import os,sys,numpy as np,concurrent.futures as cf
from PIL import Image
G=__import__('os').environ.get('DATOS','datos')+'/'; parte=sys.argv[1]
def una(x):
    try: im=Image.open(G+'f/'+parte+'/'+x).convert('RGB')
    except Exception: return None
    w,h=im.size; r=max(w,h)/min(w,h)
    if r>1.65 or r<1.15: return None
    a=np.asarray(im,np.float32); g=a.mean(2)
    if g.std()<18: return None
    for b in (a[:4],a[-4:],a[:,:4].transpose(1,0,2),a[:,-4:].transpose(1,0,2)):   # borde liso = marco
        if b.std((1)).max()<2.5 and (b.mean()>235 or b.mean()<14): return None
    v=h>w; return v,np.asarray(im.resize((240,320) if v else (320,240),Image.LANCZOS)),x
if __name__=='__main__':
    f=sorted(q for q in os.listdir(G+'f/'+parte) if q.endswith('.jpg'))
    TOPE={True:99999,False:int(sys.argv[2]) if len(sys.argv)>2 else 14000}; q={True:[],False:[]}
    with cf.ProcessPoolExecutor(4) as ex:
        for t in ex.map(una,f,chunksize=64):
            if t and len(q[t[0]])<TOPE[t[0]]: q[t[0]].append(t[1:])
    for k,v in (('v',True),('a',False)):
        l=q.pop(v); m=np.lib.format.open_memmap(G+f'{parte}_{k}.npy','w+',np.uint8,(len(l),)+l[0][0].shape)
        for i,t in enumerate(l): m[i]=t[0]
        m.flush(); open(G+f'{parte}_{k}.txt','w').write('\n'.join(t[1][:-4] for t in l)); print(parte,k,len(l),'de',len(f),flush=True); del l
