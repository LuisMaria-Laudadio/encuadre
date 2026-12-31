# entrenar.py <segundos> <salida> <pesos previos|-> <pasos> [partes, por defecto test]: aprende que la foto entera le gana a sus recortes.
import sys,time; from red import *
seg=float(sys.argv[1]); sal=sys.argv[2]; N=5; B=24
PARTES=(sys.argv[5] if len(sys.argv)>5 else 'test').split(',')
D={'validation'+k:np.load(G+f'validation_{k}.npy',mmap_mode='r') for k in 'va'}
class Junta:   # varias fuentes como una sola, sin cargarlas en memoria
    def __init__(s,k): s.p=[np.load(G+f'{p}_{k}.npy',mmap_mode='r')[300 if p=='uns' else 0:] for p in PARTES if os.path.exists(G+f'{p}_{k}.npy')]; s.c=np.cumsum([0]+[len(x) for x in s.p])
    def __len__(s): return int(s.c[-1])
    def __getitem__(s,j): return np.stack([s.p[q][i-s.c[q]] for i in j for q in [np.searchsorted(s.c,i,'right')-1]])
for k in 'va': D['test'+k]=Junta(k)
if 'uns' in PARTES: D.update({'uns'+k:np.load(G+f'uns_{k}.npy',mmap_mode='r')[:300] for k in 'va'})   # estas 300 no se entrenan: miden

tronco,cab=crear(); rng=np.random.default_rng(5)
if len(sys.argv)>3 and sys.argv[3]!='-': tronco.load_weights(sys.argv[3]+'_t.weights.h5'); [cab[k].load_weights(sys.argv[3]+f'_{k}.weights.h5') for k in cab]
def cajas(n,rng,smin=.4,smax=.86,mezcla=False):
    c=np.zeros((n,1+N,4),np.float32); e=rng.uniform(0,.025,(n,4)); c[:,0]=np.stack([e[:,0],e[:,1],1-e[:,2],1-e[:,3]],1)
    s=rng.uniform(smin,smax,(n,N))
    if mezcla: s[:,0]=rng.uniform(.8,.95,n); s[:,1]=rng.uniform(.32,.5,n)   # uno casi igual a la foto y uno bien cerrado
    u,v=rng.uniform(0,1,(n,N)),rng.uniform(0,1,(n,N))
    if mezcla:   # dos del mismo tamano: uno por el medio y otro lejos. El fotografo pone lo importante cerca del medio.
        s[:,3]=s[:,4]=rng.uniform(.36,.75,n); u[:,3]=rng.uniform(.28,.72,n); v[:,3]=rng.uniform(.28,.72,n)
        a=rng.uniform(0,2*np.pi,n); q=.5/np.maximum(np.abs(np.cos(a)),np.abs(np.sin(a)))*rng.uniform(.75,1,n); u[:,4]=.5+q*np.cos(a); v[:,4]=.5+q*np.sin(a)
    y=u*(1-s); x=v*(1-s); c[:,1:]=np.stack([y,x,y+s,x+s],2); return c.reshape(-1,4)
total=int(sys.argv[4]) if len(sys.argv)>4 else 6000
PICO=float(sys.argv[6]) if len(sys.argv)>6 else 1.2e-3; lr=K.optimizers.schedules.CosineDecay(1e-4,total,warmup_target=PICO,warmup_steps=200,alpha=.02); op=K.optimizers.AdamW(lr,weight_decay=1e-4,use_ema=True,ema_momentum=.998)
def paso(k):
    V=tronco.trainable_variables+cab[k].trainable_variables
    @tf.function(reduce_retracing=True)
    def f(im,cj,col):
        n=tf.shape(im)[0]; x=recortar(tf.cast(im,tf.float32),cj,tf.repeat(tf.range(n),N+1),k)/127.5-1
        x=tf.clip_by_value(x*tf.repeat(col[:,None,None,:3],N+1,0)+tf.repeat(col[:,None,None,3:],N+1,0),-1,1)
        with tf.GradientTape() as t:
            s=tf.reshape(cab[k](tronco(x,training=False),training=True),(-1,N+1)); d=s[:,:1]-s[:,1:]
            o=s[:,:1]-tf.reshape(s[:,1:],(1,-1)); l=tf.reduce_mean(tf.nn.softplus(-d))+.15*tf.reduce_mean(tf.nn.softplus(-o))+.8*tf.reduce_mean(tf.nn.softplus(-(s[:,4]-s[:,5])))+.002*tf.reduce_mean(s**2)+tf.add_n(cab[k].losses)
        g=t.gradient(l,V); op.apply_gradients(zip(g,V)); return l,tf.reduce_mean(tf.cast(s[:,4]>s[:,5],tf.float32))
    return f
op.build(tronco.trainable_variables+cab['v'].trainable_variables+cab['a'].trainable_variables); P={k:paso(k) for k in cab}
@tf.function(reduce_retracing=True)
def nota(im,cj,idx,k): return cab[k](tronco(recortar(tf.cast(im,tf.float32),cj,idx,k)/127.5-1,training=False),training=False)[:,0]
def evaluar(m=600):
    o=[]
    for p,k in [(p,k) for p in ('validation','uns') for k in 'va' if p+k in D]:
        d=D[p+k][:m]; r=np.random.default_rng(1); a=[]
        for i in range(0,len(d),50):
            im=d[i:i+50]; c=cajas(len(im),r); s=nota(tf.constant(im),c,np.repeat(np.arange(len(im)),N+1).astype(np.int32),k).numpy().reshape(-1,N+1); a.append(np.concatenate([(s[:,:1]>s[:,1:]).astype(float),(c.reshape(-1,N+1,4)[:,1:,2]-c.reshape(-1,N+1,4)[:,1:,0])],1))
        a=np.concatenate(a); g,z=a[:,:N].ravel(),a[:,N:].ravel(); o.append(p[:3]+' %s %.3f (chicos %.3f, grandes %.3f) gana a todos %.2f'%(k,g.mean(),g[z<.6].mean(),g[z>=.7].mean(),(a[:,:N].min(1)>0).mean()))
    return ' | '.join(o)
def guardar(): tronco.save_weights(sal+'_t.weights.h5'); [cab[k].save_weights(sal+f'_{k}.weights.h5') for k in cab]
t0=time.time(); L=[];A=[]; pv=len(D['testv'])/(len(D['testv'])+len(D['testa'])); print('fotos',len(D['testv']),len(D['testa']),flush=True); i=0
print('sin entrenar mas:',evaluar(),flush=True)
while time.time()-t0<seg and i<total:
    k='v' if rng.random()<max(.45,pv) else 'a'; d=D['test'+k]; j=np.sort(rng.choice(len(d),B,False)); im=d[j]
    if rng.random()<.5: im=im[:,:,::-1]
    col=np.concatenate([rng.uniform(.8,1.2,(B,1))*rng.uniform(.93,1.07,(B,3)),rng.uniform(-.1,.1,(B,1))*np.ones((B,3))],1).astype(np.float32)
    l,a=P[k](tf.constant(im),tf.constant(cajas(B,rng,mezcla=True)),tf.constant(col)); L.append(float(l));A.append(float(a)); i+=1
    if i%500==0 or i==50: print(i,'%.0fs'%(time.time()-t0),'perdida %.3f mismo tamano, el del medio %.3f'%(np.mean(L[-300:]),np.mean(A[-300:])),evaluar() if i%1000==0 else '',flush=True); guardar()
op.finalize_variable_values(tronco.trainable_variables+cab['v'].trainable_variables+cab['a'].trainable_variables); guardar(); print('FIN',i,evaluar(2000),flush=True)
