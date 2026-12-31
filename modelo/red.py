import os; os.environ['TF_CPP_MIN_LOG_LEVEL']='3'
import tensorflow as tf, numpy as np
K=tf.keras; G=__import__('os').environ.get('DATOS','datos')+'/'
FORMA={'v':(96,72),'a':(72,96)}
def crear():
    base=K.applications.MobileNetV2(input_shape=(None,None,3),alpha=0.35,include_top=False,weights=G+'oi/mnv2.h5')
    ent=K.Input((None,None,3)); tronco=K.Model(base.input,base.get_layer('block_12_add').output,name='tronco')
    cab={}
    for k,(h,w) in FORMA.items():
        e=K.Input((h//16,w//16,32)); x=K.layers.Flatten()(e); x=K.layers.Dropout(.3)(x)
        x=K.layers.Dense(48,'relu',kernel_regularizer=K.regularizers.l2(1e-4))(x); x=K.layers.Dropout(.3)(x); cab[k]=K.Model(e,K.layers.Dense(1)(x),name='cab_'+k)
    return tronco,cab
def recortar(im,cajas,idx,k):
    # 3x3 muestras por punto y promedio: igual que en la app.
    h,w=FORMA[k]; x=tf.image.crop_and_resize(im,cajas,idx,(h*3,w*3)); return tf.nn.avg_pool2d(x,3,3,'VALID')
