# exportar.py <pesos> <salida.js>: junta la normalización con cada convolución, pasa a 8 bits por canal y escribe el módulo.
import sys,json,base64; from red import *
pre,sal=sys.argv[1:3]; BITS=int(sys.argv[3]) if len(sys.argv)>3 else 8; TOPE=2**(BITS-1)-1; TIPO='<i2' if BITS==16 else np.int8; t,cab=crear(); t.load_weights(pre+'_t.weights.h5'); [cab[k].load_weights(pre+f'_{k}.weights.h5') for k in cab]
capas=[];crudo=b''
def sumar(info,w,b):   # w: [sal, resto...]
    global crudo
    s=w.shape[0]; q=w.reshape(s,-1); e=np.maximum(np.abs(q).max(1),1e-9)/TOPE; i=np.clip(np.round(q/e[:,None]),-TOPE,TOPE).astype(TIPO)
    crudo+=e.astype('<f4').tobytes()+b.astype('<f4').tobytes()+i.tobytes(); capas.append(dict(info,sal=s,n=int(q.size)))
L={l.name:l for l in t.layers}
def bn(n): g,be,m,v=[x.numpy() for x in (L[n].gamma,L[n].beta,L[n].moving_mean,L[n].moving_variance)]; k=g/np.sqrt(v+L[n].epsilon); return k,be-m*k
def conv(n,b,**i): k,s=bn(b); w=L[n].kernel.numpy(); sumar(dict(i,ent=w.shape[2]),w.transpose(3,2,0,1)*k[:,None,None,None],s)
def canal(n,b,**i): k,s=bn(b); w=L[n].kernel.numpy(); sumar(dict(i,ent=w.shape[2],tipo='canal',tope=1),w.transpose(2,3,0,1)*k[:,None,None,None],s)
conv('Conv1','bn_Conv1',tipo='tres',paso=2,tope=1); canal('expanded_conv_depthwise','expanded_conv_depthwise_BN',paso=1); conv('expanded_conv_project','expanded_conv_project_BN',tipo='punto')
for b in range(1,13):
    p=f'block_{b}_'; r=(p+'add') in L; conv(p+'expand',p+'expand_BN',tipo='punto',tope=1,**({'salto':'guardar'} if r else {}))
    canal(p+'depthwise',p+'depthwise_BN',paso=L[p+'depthwise'].strides[0]); conv(p+'project',p+'project_BN',tipo='punto',**({'salto':'sumar'} if r else {}))
for k in cab:
    ds=[l for l in cab[k].layers if isinstance(l,K.layers.Dense)]; h,w=FORMA[k]; h,w=h//16,w//16
    W=ds[0].kernel.numpy().T.reshape(-1,h,w,32).transpose(0,3,1,2); sumar(dict(cabeza=k,tipo='densa',ent=32*h*w),W,ds[0].bias.numpy()); W=ds[1].kernel.numpy().T; sumar(dict(cabeza=k,tipo='densa',ent=W.shape[1]),W,ds[1].bias.numpy())
b=base64.b64encode(crudo).decode()
open(sal,'w').write('// Pesos de la red de gusto.js (los genera modelo/exportar.py; no editar a mano).\nexport default {\n  bits: '+str(BITS)+',\n  capas: '+json.dumps(capas,separators=(',',':'))+",\n  base64: '"+b+"',\n};\n")
# Casos de prueba: notas de la red original en una imagen de números.
yy,xx=np.mgrid[0:320,0:240]; im=np.stack([(xx*7+yy*3)%256,(xx*xx//50+yy)%256,(yy*2+(xx//30)*40)%256],2).astype(np.uint8); cj=np.array([[0,0,1,1],[.1,.2,.6,.7],[.5,.4,.9,.8],[.3,.05,.95,.7]],np.float32)
s=cab['v'](t(recortar(tf.constant(im[None],tf.float32),cj,np.zeros(4,np.int32),'v')/127.5-1)).numpy()[:,0]
json.dump(dict(cajas=[dict(x=float(c[1]),y=float(c[0]),w=float(c[3]-c[1]),h=float(c[2]-c[0])) for c in cj],notas=[float(x) for x in s]),open(sal+'.prueba.json','w')); print(len(crudo),'bytes',s)
