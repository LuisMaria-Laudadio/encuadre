# El modelo que elige encuadres

`js/gusto.js` corre en el teléfono una red chiquita entrenada por nosotros. Acá está todo para volver a entrenarla.

## La idea

Quien saca una foto ya eligió el encuadre. Entonces, de cada foto, **la foto entera es un buen encuadre y un pedazo cualquiera de ella casi siempre es peor**. La red ve la foto y cinco recortes al azar y aprende a darle más nota a la foto. Además compara dos recortes del mismo tamaño: el que pasa por el medio, donde el fotógrafo suele poner lo importante, contra uno lejos. No hace falta que nadie ponga puntajes a mano.

- **Fotos:** unas 83.600 (54.000 verticales), usadas solo para entrenar; no están en el repo ni en la app.
  - Open Images, partes `test` y `train` (Flickr, CC BY 2.0), elegidas por sus etiquetas: paisajes, playas, montañas, atardeceres, faros, ciudades, flores, macro, café… Como mucho 12 por autor.
  - Unsplash Lite Dataset 1.4.0 (unsplash.com/data), cuya licencia permite entrenar modelos y prohíbe redistribuir las fotos.
  - Google Landmarks v2 (Wikimedia Commons, CC BY y CC BY-SA): lugares y edificios. Como mucho 3 por autor y por lugar.
  - Sin carteles, dibujos, marcos ni retratos.
- **Red:** MobileNetV2 0,35 (parte de los pesos de ImageNet de Keras, licencia Apache 2.0) cortada en el bloque 12, más una cabeza que sabe dónde está cada cosa: una para fotos verticales y otra para apaisadas. Entrada de 72×96.
- **En la app:** JS puro, en el Worker, con pesos de 16 bits. El motor de reglas (`js/escena.js`) propone cuadros; la red los puntúa, elige entre los buenos y los acomoda (`elegirConGusto` en `js/analisis.js`). Las cuentas están también en WebAssembly con SIMD (`modelo/gusto_simd.c`): cerca de 1 ms por recorte en una PC, 9 veces más rápido. Las reglas siguen mandando en lo importante: no cortar a nadie ni partir dos cosas que van juntas.

## Cuánto acierta

En fotos que no se usaron para entrenar, la foto original le gana a un recorte suyo el 95 % de las veces en verticales y el 93 % en apaisadas. (Puede haber autores repetidos entre las dos partes de Open Images; no se revisó.)

| Contra votos de personas | Reglas solas | Reglas + red |
|---|---|---|
| Dos recortes del mismo tamaño (704 pares) | 53,8 % | 57,7 % |
| Los que se votaron claro (352 pares) | 58,5 % | 61,4 % |
| Parecido (IoU) del cuadro elegido con el más votado (142 fotos) | 0,567 | 0,612 |

El azar es 50 %. La ventaja es chica y el margen de error de los pares es de unos 2 a 3 puntos. Pasar de 19.000 a 83.600 fotos no movió estos números: para mejorar el gusto harían falta más votos de personas, no más fotos.

Lo que mide de verdad el gusto es el segundo banco: personas votaron entre dos recortes de la misma foto (Flickr Cropping Dataset, usado solo para medir, nunca para entrenar). Es difícil hasta para la gente, que muchas veces no se pone de acuerdo.

## Cómo reentrenar

Hace falta Python con `tensorflow-cpu`, `numpy<2.4` y `pillow`, y unos 10 GB de disco. `DATOS` es la carpeta de trabajo (fuera del repo). En `$DATOS/oi/` van las etiquetas de Open Images V7 (`test-labels.csv`, `test-meta.csv`, las equivalentes de validación y `oidv7-class-descriptions.csv`) y `mnv2.h5`, los pesos `mobilenet_v2_weights_tf_dim_ordering_tf_kernels_0.35_128_no_top.h5` de Keras.

```
export DATOS=/ruta/de/trabajo
python modelo/elegir.py                      # qué fotos usar
python modelo/bajar.py test 41430 400        # entrenar (repetir hasta completar)
python modelo/bajar.py validation 3000 60    # evaluar: la red nunca las ve
python modelo/bajar_uns.py 600               # opcional: Unsplash Lite, descomprimido en $DATOS/uns/d
python modelo/preparar.py test && python modelo/preparar.py validation && python modelo/preparar.py uns
python modelo/entrenar.py 1100 m1 - 4200 test,uns   # segundos, nombre, pesos previos, pasos, partes
python modelo/promediar.py final m1 m2 m3     # opcional: promedio de varias vueltas (así se hizo la publicada)
python modelo/exportar.py final js/gusto_pesos.js 16
mv js/gusto_pesos.js.prueba.json tests/gusto_casos.json
npm test
```
