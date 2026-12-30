// Carga MediaPipe Tasks Vision: detector de objetos (modo Escena) y de pose
// (modos de personas). Usa ./vendor/ si existe (ver preparar_vendor.sh); si
// no, el CDN de jsDelivr y los modelos publicados por Google.

const VERSION = '1.2.3';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/`;
const MODELOS = {
  pose: ['pose_landmarker_lite.task', 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'],
  objetos: ['efficientdet_lite0.tflite', 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite'],
  caras: ['blaze_face_short_range.tflite', 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite'],
};

const MODELO_OBJETOS = 'fp16'; // el nombre corto, para el medidor

async function existe(url) {
  try { return (await fetch(url, { method: 'HEAD', cache: 'no-store' })).ok; } catch { return false; }
}

let base = null;
async function motor() {
  if (!base) {
    base = (async () => {
      const local = await existe('./vendor/vision_bundle.mjs');
      const raiz = local ? new URL('./vendor/', location.href).href : CDN;
      const vision = await import(raiz + 'vision_bundle.mjs');
      const archivos = await vision.FilesetResolver.forVisionTasks(raiz + 'wasm');
      return { vision, archivos, local };
    })();
  }
  return base;
}

async function rutaModelo(tipo, local) {
  const [archivo, remoto] = MODELOS[tipo];
  return local && (await existe('./vendor/' + archivo)) ? new URL('./vendor/' + archivo, location.href).href : remoto;
}

// Prueba primero en GPU y, si el navegador no puede, en CPU.
async function crear(Clase, archivos, opciones) {
  let ultimoError;
  for (const delegate of ['GPU', 'CPU']) {
    try {
      const t = await Clase.createFromOptions(archivos, { ...opciones, baseOptions: { ...opciones.baseOptions, delegate } });
      t.delegado = delegate;
      return t;
    } catch (e) { ultimoError = e; }
  }
  throw ultimoError;
}

// ---------- Mosaico ----------
// EfficientDet-Lite0 ve la imagen a 320 px: una taza o una botella sobre la
// mesa le quedan de 20 px y las pierde. Por eso, además de la imagen entera,
// se le pasan cinco recortes al 60 % (las cuatro esquinas y el centro), que el
// modelo ve agrandados. Solo corre al tocar ✦, y solo si hace falta: si la
// imagen entera ya muestra algo claro y grande, no se busca más.
export const MOSAICO = [[0, 0, 1], [0.2, 0.2, 0.6], [0, 0.4, 0.6], [0.4, 0.4, 0.6], [0, 0, 0.6], [0.4, 0, 0.6]];
const MOSAICO_TOPE = 1200; // ms: en un equipo lento se sigue con los recortes que se alcanzaron a ver
const DE_FONDO = new Set(['dining table', 'chair', 'couch', 'bed', 'bench', 'tv', 'refrigerator', 'oven', 'sink', 'toilet']);

// ¿La imagen entera ya muestra un sujeto claro? (no un mueble)
export function yaEstaClaro(detecciones, ancho, alto) {
  return detecciones.some((d) => d.score >= 0.6 && !DE_FONDO.has(d.categoria) && (d.w * d.h) / (ancho * alto) >= 0.06);
}

// Recorte (en fracciones fx, fy, lado fs) de una imagen { data, width, height }.
export function recortarImagen(img, fx, fy, fs, ancho = Math.round(fs * img.width), alto = Math.round(fs * img.height)) {
  const x0 = Math.round(fx * img.width), y0 = Math.round(fy * img.height);
  const w = Math.min(img.width - x0, Math.round(ancho)), h = Math.min(img.height - y0, Math.round(alto));
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + w) * 4), y * w * 4);
  return { data, width: w, height: h, x0, y0 };
}

const areaCaja = (a) => Math.max(0, a.w) * Math.max(0, a.h);
function cruce(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

// Junta las detecciones de la imagen entera y de los recortes (ya en píxeles
// de la imagen entera). Lo que toca el borde interior de un recorte está
// cortado por el recorte: se descarta (la imagen entera o el recorte vecino lo
// ven completo). Entre cajas que se pisan queda la de más confianza.
// partes: [{ detecciones, x0, y0, w, h }] (la primera, la imagen entera).
export function fusionarDetecciones(partes, ancho, alto, maximo = 10) {
  const todas = [];
  for (const p of partes) {
    const m = 2;
    for (const d of p.detecciones) {
      const cortada = (d.x <= m && p.x0 > 0) || (d.y <= m && p.y0 > 0)
        || (d.x + d.w >= p.w - m && p.x0 + p.w < ancho - 1) || (d.y + d.h >= p.h - m && p.y0 + p.h < alto - 1);
      if (cortada) continue;
      todas.push({ ...d, x: d.x + p.x0, y: d.y + p.y0 });
    }
  }
  todas.sort((a, b) => b.score - a.score);
  const quedan = [];
  for (const d of todas) {
    const repetida = quedan.some((q) => {
      const i = cruce(d, q);
      if (!i) return false;
      const iou = i / (areaCaja(d) + areaCaja(q) - i);
      // La misma cosa vista dos veces (o un pedazo de ella), o dos nombres para lo mismo.
      return q.categoria === d.categoria ? iou > 0.45 || i > 0.75 * areaCaja(d) : iou > 0.7;
    });
    if (!repetida) quedan.push(d);
    if (quedan.length >= maximo) break;
  }
  return quedan;
}

// Corre el detector sobre la imagen entera y los recortes, uno por vez.
// detectarUno(imagen) → Promise<detecciones en píxeles de esa imagen>.
async function enMosaico(imagen, detectarUno) {
  const partes = [], t0 = performance.now();
  for (const [fx, fy, fs] of MOSAICO) {
    if (partes.length === 1 && yaEstaClaro(partes[0].detecciones, imagen.width, imagen.height)) break;
    if (partes.length && performance.now() - t0 > MOSAICO_TOPE) break;
    const r = fs === 1 ? { data: imagen.data, width: imagen.width, height: imagen.height, x0: 0, y0: 0 } : recortarImagen(imagen, fx, fy, fs);
    const img = fs === 1 ? imagen : new ImageData(r.data, r.width, r.height);
    partes.push({ detecciones: await detectarUno(img), x0: r.x0, y0: r.y0, w: r.width, h: r.height });
  }
  return { detecciones: fusionarDetecciones(partes, imagen.width, imagen.height), pasadas: partes.length };
}

// Detector de objetos con la misma interfaz esté donde esté:
//   detectar(imageData) → Promise<[{ x, y, w, h (píxeles), score, categoria }]>
//   delegado, modelo y pasadas (de la última detección): para el medidor
// Primero intenta en un Worker (no traba la vista previa); si no se puede,
// corre en el hilo principal.
// ---------- Caras ----------
// Dentro de cada persona detectada (nunca en la foto entera: ahí ve "caras" en
// gatos y mochilas) se busca la cara, para encuadrar con los ojos de verdad.
// Primero en un cuadrado arriba del cuerpo; si no aparece, en la caja entera.
const MAXIMO_CARAS = 4;
const RECORTE_CARA = 32; // px: más chico que esto no se distingue nada
export async function buscarCaras(imagen, detecciones, detectarCaras) {
  const { width: W, height: H } = imagen;
  const gente = detecciones.filter((o) => o.categoria === 'person').sort((a, b) => areaCaja(b) - areaCaja(a)).slice(0, MAXIMO_CARAS);
  for (const o of gente) {
    const lado = 1.15 * Math.max(o.w, 0.45 * o.h), cx = o.x + o.w / 2;
    const zonas = [
      [cx - lado / 2, o.y - 0.12 * lado, cx + lado / 2, o.y + 0.88 * lado],
      [o.x - 0.15 * o.w, o.y - 0.1 * o.h, o.x + 1.15 * o.w, o.y + 1.1 * o.h],
    ];
    for (const [a, b, c, d] of zonas) {
      const x0 = Math.max(0, a), y0 = Math.max(0, b), w = Math.min(W, c) - x0, h = Math.min(H, d) - y0;
      if (w < RECORTE_CARA || h < RECORTE_CARA) continue;
      const r = recortarImagen(imagen, x0 / W, y0 / H, 0, w, h);
      const vistas = (await detectarCaras(new ImageData(r.data, r.width, r.height)))
        .map((f) => {
          const pt = (k) => (f.puntos[k] ? [f.puntos[k][0] * r.width + r.x0, f.puntos[k][1] * r.height + r.y0] : null);
          const i = pt(0), e = pt(1), cara = { x: f.x + r.x0, y: f.y + r.y0, w: f.w, h: f.h, score: f.score };
          return { ...cara, ojos: i && e ? [(i[0] + e[0]) / 2, (i[1] + e[1]) / 2] : [cara.x + cara.w / 2, cara.y + 0.3 * cara.h] };
        })
        // De esta persona: en la mitad de arriba de su caja, y que no sea la de otra.
        .filter((f) => f.ojos[0] > o.x && f.ojos[0] < o.x + o.w && f.ojos[1] > o.y - 0.05 * o.h && f.ojos[1] < o.y + 0.7 * o.h
          && !gente.some((g) => g.cara && cruce(g.cara, f) > 0.4 * areaCaja(f)));
      if (!vistas.length) continue;
      vistas.sort((p, q) => q.score * q.h - p.score * p.h);
      o.cara = vistas[0];
      o.junto = vistas.slice(1); // dos abrazados que el detector vio como una sola persona
      break;
    }
  }
  // Buscada y no encontrada: puede ser alguien de espaldas, o una mano (ver esPedazo).
  for (const o of gente) if (!o.cara) o.sinCara = true;
  // Las que ya son la cara de otra persona detectada no se repiten.
  for (const o of gente) if (o.junto) o.junto = o.junto.filter((f) => !gente.some((g) => g !== o && g.cara && cruce(g.cara, f) > 0.4 * areaCaja(f)));
  return detecciones;
}

// De píxeles a fracciones (0..1) del campo, con la cara si la hay.
export function aFracciones(o, W, H) {
  const r = { x: o.x / W, y: o.y / H, w: o.w / W, h: o.h / H, score: o.score, categoria: o.categoria };
  if (o.sinCara) r.sinCara = true;
  const cara = (f) => ({ x: f.x / W, y: f.y / H, w: f.w / W, h: f.h / H, score: f.score, ojos: [f.ojos[0] / W, f.ojos[1] / H] });
  if (o.cara) { r.cara = cara(o.cara); r.junto = (o.junto || []).map(cara); }
  return r;
}

export async function cargarDetectorObjetos({ enWorker = true } = {}) {
  if (enWorker && typeof Worker !== 'undefined') {
    try { return await detectorEnWorker(); } catch (e) { console.warn('Detector en el hilo principal:', e.message); }
  }
  const { vision, archivos, local } = await motor();
  const det = await crear(vision.ObjectDetector, archivos, {
    baseOptions: { modelAssetPath: await rutaModelo('objetos', local) },
    runningMode: 'VIDEO', scoreThreshold: 0.3, maxResults: 8,
  });
  let caras = null;
  try {
    caras = await vision.FaceDetector.createFromOptions(archivos, { baseOptions: { modelAssetPath: await rutaModelo('caras', local), delegate: 'CPU' }, runningMode: 'IMAGE', minDetectionConfidence: 0.5 });
  } catch (e) { console.warn('Sin detector de caras:', e.message); }
  let ts = 0;
  return {
    delegado: det.delegado, modelo: MODELO_OBJETOS, enWorker: false, pasadas: 0,
    async detectar(imagen) {
      const r = await enMosaico(imagen, async (img) => {
        ts = Math.max(performance.now(), ts + 1);
        return det.detectForVideo(img, ts).detections.map((d) => ({
          x: d.boundingBox.originX, y: d.boundingBox.originY, w: d.boundingBox.width, h: d.boundingBox.height,
          score: d.categories[0].score, categoria: d.categories[0].categoryName,
        }));
      });
      this.pasadas = r.pasadas;
      if (!caras) return r.detecciones;
      return buscarCaras(imagen, r.detecciones, async (img) => caras.detect(img).detections.map((d) => ({
        x: d.boundingBox.originX, y: d.boundingBox.originY, w: d.boundingBox.width, h: d.boundingBox.height,
        score: d.categories[0].score, puntos: d.keypoints.map((k) => [k.x, k.y]),
      })));
    },
  };
}

async function detectorEnWorker() {
  const local = await existe('./vendor/vision_bundle.js');
  const raiz = local ? new URL('./vendor/', location.href).href : CDN;
  const [modelo, modeloCaras] = await Promise.all([rutaModelo('objetos', local), rutaModelo('caras', local)]);
  const w = new Worker(new URL('./detector_trabajador.js', import.meta.url));
  const delegado = await new Promise((ok, mal) => {
    // El plazo cuenta desde el último aviso de progreso: con 3G el wasm tarda
    // en bajar, pero mientras siga bajando no se da por perdido.
    let plazo;
    const armar = () => { clearTimeout(plazo); plazo = setTimeout(() => mal(new Error('el worker no respondió')), 30000); };
    armar();
    w.onmessage = (e) => {
      if (e.data.tipo === 'progreso') armar();
      else if (e.data.tipo === 'listo') { clearTimeout(plazo); ok(e.data.delegado); }
      else if (e.data.tipo === 'error') { clearTimeout(plazo); mal(new Error(e.data.error)); }
    };
    w.onerror = (e) => { clearTimeout(plazo); mal(new Error(e.message || 'error en el worker')); };
    w.postMessage({ tipo: 'cargar', raiz, modelo, modeloCaras });
  }).catch((e) => { w.terminate(); throw e; });
  const esperas = new Map();
  let n = 0, ts = 0, caido = false;
  w.onmessage = (e) => {
    const p = esperas.get(e.data.id);
    if (p) { esperas.delete(e.data.id); p(e.data.detecciones || []); }
  };
  // Si el worker muere (memoria, contexto WebGL perdido), se sigue sin objetos.
  w.onerror = (e) => {
    console.warn('El detector de objetos dejó de responder:', e.message);
    caido = true;
    for (const p of esperas.values()) p([]);
    esperas.clear();
  };
  return {
    delegado, modelo: MODELO_OBJETOS, enWorker: true, pasadas: 0,
    async detectar(imagen) {
      // Cada pedazo del mosaico va por separado (copiado: no se transfiere el
      // buffer de la imagen entera, que todavía hace falta para los recortes).
      const uno = (img, tipo = 'detectar') => {
        if (caido) return Promise.resolve([]);
        const id = ++n;
        ts = Math.max(performance.now(), ts + 1);
        return new Promise((ok) => {
          esperas.set(id, ok);
          w.postMessage({ tipo, id, imagen: img, ts });
        });
      };
      const r = await enMosaico(imagen, (img) => uno(img));
      this.pasadas = r.pasadas;
      return buscarCaras(imagen, r.detecciones, (img) => uno(img, 'caras'));
    },
  };
}

export async function cargarDetectorPose() {
  const { vision, archivos, local } = await motor();
  return crear(vision.PoseLandmarker, archivos, {
    baseOptions: { modelAssetPath: await rutaModelo('pose', local) },
    runningMode: 'VIDEO', numPoses: 1,
    minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  });
}
