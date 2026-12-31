# Encuadre: prototipo de cámara con coach de composición

App web (corre en el navegador del celular), pensada sobre todo para **paisajes y fotos aesthetic**. Apuntás a un paisaje, una calle, un detalle o una mascota, y te muestra **cuál es la mejor foto que podés sacar desde ahí**: un cuadro con el encuadre sugerido, cuánto zoom conviene, hacia dónde mover la cámara y qué filtro le queda. Se acerca con las lentes del teléfono (0,5×, 1×, tele) siempre que se puede. Las personas quedan como modo aparte.

## Modos

**Escena** (el modo por defecto, sirve para cualquier cosa)

| Paso | Cómo |
|---|---|
| Qué hay | Detector de objetos MediaPipe (EfficientDet-Lite0, 80 tipos: personas, animales, autos, plantas, comida, muebles…). |
| Qué llama la atención | Mapa de saliencia propio (`js/escena.js`): contraste de color contra el fondo + densidad de detalle, reforzado con los objetos detectados. Sirve también cuando no se reconoce ningún objeto. |
| Cuál es la mejor foto | Una red propia (`js/gusto.js`), entrenada con miles de fotos de paisajes y aesthetic, puntúa los cuadros que propone el motor, elige y los acomoda. Las reglas siguen cuidando que no se corte a nadie. Cómo se entrenó: `modelo/README.md`. |
| Horizonte | Busca la línea larga casi horizontal (mar, mesa, borde) y su inclinación. Con acelerómetro, el nivel lo da el sensor. |
| Mejor encuadre | Por cada estilo prueba unos mil recortes en una grilla gruesa (zoom 1× a 3×, todas las posiciones, incluso un poco fuera de lo que ve la cámara) y afina alrededor de los mejores. Puntúa cada uno: sujeto entero, no cortar personas ni animales, tamaño del sujeto, cara o centro en un punto fuerte (tercios), bordes sin distracciones, horizonte en un tercio y costo del zoom digital. |
| Estilos | **Recomendado**, **Más cielo** (horizonte abajo), **Más tierra** (horizonte arriba), **Minimalista** (sujeto chico con mucho espacio liso alrededor), **Simétrico** (recorte centrado en el eje de la escena, medido comparando la imagen con su espejo) y **Detalle** (×2 o más sobre la zona con más textura). Los que no encajan con la escena se ven apagados. |
| Filtro sugerido | Según los colores: luz cálida → Dorado, mucho azul → Mar, verdes → Bosque, escena apagada → Niebla, mucho contraste sin color → B y N, poca luz → Film. Queda marcado en el panel: nunca se pone solo, y la cámara se abre siempre natural. |
| Consejo | "Zoom ×1,5 · mové a la derecha", "Apuntá más abajo", "Alejate un poco: el sujeto no entra entero", "Enderezá el celular", "Hay muy poca luz" o "¡Buen encuadre! Sacá la foto". La sugerencia no salta entre opciones parecidas. |
| Mejor foto | La IA **no corre sola**: con la cámara abierta no se analiza nada. Tocás **✦ Mejor foto** y recién ahí detecta objetos y analiza el cuadro (una vez), elige la mejor foto dentro de lo que ve la cámara y **pone el zoom** solo. Con ✕ lo soltás y volvés a la cámara normal. Si la toma está a un costado, un cuadro blanco ("Apuntá acá") queda **pegado a lo que hay que fotografiar** y hay una cruz quieta en el medio: llevás el cuadro a la cruz y el zoom se hace solo. No hay apuro, espera lo que haga falta; tocando la pantalla, acerca directo. "Otra" propone la siguiente opción. |
| Después de la foto | Se abre el editor con cuatro pestañas: **Looks** (miniaturas de cada filtro), **Ajustes** (brillo, contraste, saturación y calidez, con vista previa mientras movés el deslizador), **Efectos** (grano, viñeta y fecha) y **Marcos** (papel con los datos de la toma, fino o negro). La foto se guarda sin filtro y se revela de nuevo con cada cambio; "Restablecer" vuelve atrás. |

**Personas** (con plano Cuerpo / Medio / Retrato): coach específico con el esqueleto del cuerpo (`js/encuadre.js`): cortes en cabeza/pies, aire arriba, tamaño, centro o tercios, y 12 poses guía con maniquí (`js/poses.js`).

**En todos los modos:** botones de zoom 1×/1,5×/2×/3× (según la resolución de la cámara), 8 presets de color (`js/presets.js`), disparo automático cuando el encuadre se sostiene bien, proporciones 3:4, 9:16, 1:1 y 4:5, galería y Guardar (en iPhone abre la hoja de compartir: "Guardar imagen"). "Probar con una foto" analiza una imagen sin usar la cámara.

**Estética:** imita la app de Cámara del iPhone: todo negro, tipografía del sistema, amarillo de iOS, modos en mayúsculas debajo del visor (ESCENA · PERSONAS), zoom en circulitos dentro del visor (el activo muestra el zoom real, "2,3×"), disparador blanco, la última foto a la izquierda y ✦ (Mejor foto) a la derecha. Los estilos, filtros y poses están en un panel que se abre con la flechita de arriba; lo que no es lo de siempre aparece como etiqueta amarilla arriba del visor. Debajo del visor, una línea de estado dice en qué está ("Quedate quieto…", "Buscando tu foto…", "Centrado · encuadrando…", "Listo · …").

**Descripción y consejo creativo** (`js/describir.js`): con los colores del sujeto y del cielo nombra lo que encuadra ("luz naranja", "silueta a contraluz", "barco en tonos grises") y, al fijar, da una idea ("Encuadrá la luz cálida contra el cielo azul: cálido contra frío", "Medí la luz en el cielo rosado: la silueta queda negra y limpia"). El zoom del cuadro también se muestra en milímetros equivalentes (×2 = 48 mm).

Todo corre en el teléfono: ninguna imagen sale del dispositivo.

## App instalable (PWA)

- **Instalar:** en iPhone, Safari → Compartir → *Agregar a inicio*; en Android, Chrome ofrece *Instalar la app* (aparece también un botón en la pantalla de inicio). Abre a pantalla completa, con su ícono, como una app.
- **Sin internet:** `sw.js` guarda la app y los modelos de IA (de `vendor/` o, si no está, de los CDN la primera vez que se usan). Sin conexión abre, carga la IA y busca la mejor foto igual.
- **Se actualiza sola:** la app se pide primero a la red (con 3 s de límite), así cada vez que la abrís con internet tenés la última versión publicada. Los modelos, que pesan, se bajan una sola vez. Si cambiás `sw.js`, subí su `VERSION`.
- Archivos: `manifest.webmanifest`, `sw.js`, `iconos/`. Si agregás un archivo en `js/`, sumalo a `ARCHIVOS_APP` en `sw.js` (hay un test que lo controla).

## Fluidez

- La vista previa es el `<video>` de la cámara tal cual; el zoom y el paneo son una transformación CSS (los hace la GPU). Antes se redibujaba cada cuadro en un canvas.
- El análisis de la escena (`js/analisis.js`) corre en un Web Worker (`js/trabajador.js`) sobre una imagen de 64 px de ancho, unas 4 veces por segundo.
- El detector de objetos corre en otro Worker (`js/detector_trabajador.js`) sobre una copia de 320 px, cada 0,3 a 1,5 s según lo que tarde el equipo. Si el navegador no puede, ambos vuelven al hilo principal.
- El detector de pose solo se carga si usás el modo Personas.
- El seguimiento de movimiento del cuadro fijado también corre en el Worker (unas 20 veces por segundo, sobre una imagen de 96 px).

Medido con una cámara falsa en movimiento y la CPU frenada 4× (como un celular de gama media): la versión anterior daba 1,8 cuadros por segundo y la nueva 55 a 59 (56 con un cuadro fijado y siguiendo la escena).

## Probarlo

En la compu (con webcam, `localhost` permite usar la cámara sin https):

```bash
python3 -m http.server 8080
```

y abrir http://localhost:8080.

**En el iPhone** la cámara solo funciona por **https**. Dos formas:

- **GitHub Pages** (se actualiza sola con cada push): en el repo, Settings → Pages → Source: *Deploy from a branch*, rama `main`, carpeta `/ (root)`. En uno o dos minutos queda en `https://<usuario>.github.io/encuadre-app/`. Pages en un repo privado necesita un plan pago de GitHub; si no, hay que hacerlo público.
- **Netlify Drop**: arrastrar esta carpeta a https://app.netlify.com/drop. Da una URL https al instante, pero para actualizar hay que volver a arrastrarla.

La carpeta `vendor/` trae MediaPipe y los modelos (28 MB) para no depender de CDN. Si falta, la app los baja de jsDelivr y de Google (unos 16 MB la primera vez); `./preparar_vendor.sh` la vuelve a armar.

## Tests

```bash
npm test
```

Prueban la lógica pura con escenas sintéticas: zoom y tercios para un objeto chico, no cortar animales, no tocar lo que ya está bien, detección del horizonte y su inclinación, cada estilo (cielo, tierra, minimalista, simétrico, detalle), el filtro sugerido, el analizador del Worker, el seguimiento de movimiento, la descripción del sujeto y el consejo de cerrar más, los ajustes y efectos del editor (calidez, brillo, saturación, grano), cada consejo del coach de personas, poses y presets, y que el modo offline guarde todos los archivos de la app.

### Pruebas de punta a punta (navegador)

```bash
npm run e2e
```

Abren la app en Chromium con Playwright (usa el que esté instalado globalmente: `npm i -g playwright && npx playwright install chromium`) y el runner de Node (`node --test`). Cada archivo de `tests/e2e/` levanta su propio servidor del repo (desde el puerto 8103, o `E2E_PUERTO`) y lo cierra al terminar. Los paisajes de prueba y el video de la cámara falsa (`.y4m`) los genera `tests/e2e/recursos/generar.py` (Python + Pillow) en `tests/e2e/recursos/generados/`, que git ignora. Tarda unos 20 s.

Cubren: que la IA no corre hasta tocar ✦ (con foto y con cámara), ✦ → fijado con zoom en cuatro paisajes (incluido un sujeto pegado al borde), ✦/✕ con la cámara falsa, sacar la foto → visor y el editor (looks, ajustes con vista previa, efectos, marcos, restablecer), la PWA (manifiesto, service worker, recarga sin internet con IA y ✦, actualización al publicar) y la ayuda para instalar en iPhone. Ninguna admite errores en la consola.

## Límites conocidos del prototipo

- **Dos o más cosas juntas** (dos barcos, una fila de pájaros, la botella y el vaso) se buscan en la escena entera a 0,5× y el cuadro se abre lo justo para que entren todas. Depende del detector: si no ve la segunda, puede quedar cortada.
- En Escena mira con la ultra gran angular (0,5×) y el zoom lo hacen las lentes: el recorte digital solo se ve durante el movimiento. Hace falta que el navegador deje manejar el zoom (iPhone con iOS 17 o más, Chrome en Android); si no, y en fotos cargadas, el zoom es un recorte y pierde definición. Entre una lente y la otra (1,4×, 2×) el propio teléfono recorta el sensor.
- EfficientDet-Lite0 es rápido pero se equivoca, sobre todo en paisajes: llamó "avión" a un velero y a una montaña entera, y "torta" a una flor. Por eso a lo que no es un ser vivo se le exige más confianza y que no ocupe media foto, y el nombre solo se muestra si el detector está bastante seguro. Lite2 es más preciso y más lento.
- El detector de horizonte puede confundir el borde de un mueble con el horizonte; con acelerómetro manda el sensor.
- Las reglas de composición son heurísticas (tercios, cortes, bordes, tamaño). El paso siguiente sería entrenar o usar un modelo de estética para recortes, como los de *image cropping* (GAIC/CACNet), y comparar.
- La vista previa no muestra el grano del preset (sí la foto final).
- El seguimiento solo mide corrimientos (no giros ni acercarse/alejarse) y acumula error si se mueve mucho tiempo; para fotos de unos segundos alcanza.
- El signo del nivel depende de cómo reporta el acelerómetro cada navegador; hay que confirmarlo en un iPhone real.
- El maniquí es una silueta 2D simple; las poses están definidas a mano y conviene ajustarlas probando con gente real.
- Una sola persona por foto (las poses de pareja necesitan `numPoses: 2` y plantillas dobles).
- Para una app nativa de iOS, la misma lógica se traslada a Swift usando `VNDetectHumanBodyPoseRequest` de Apple Vision en lugar de MediaPipe.
