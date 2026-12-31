# promediar.py <salida> <pesos>...: promedio de los pesos de versiones de la misma familia.
import sys; from red import *
t,cab=crear(); M=[t]+[cab[k] for k in 'va']; S=None
for p in sys.argv[2:]:
    t.load_weights(p+'_t.weights.h5'); [cab[k].load_weights(p+f'_{k}.weights.h5') for k in cab]; w=[x.get_weights() for x in M]; S=w if S is None else [[a+b for a,b in zip(x,y)] for x,y in zip(S,w)]
n=len(sys.argv)-2; [m.set_weights([a/n for a in x]) for m,x in zip(M,S)]; t.save_weights(sys.argv[1]+'_t.weights.h5'); [cab[k].save_weights(sys.argv[1]+f'_{k}.weights.h5') for k in cab]
