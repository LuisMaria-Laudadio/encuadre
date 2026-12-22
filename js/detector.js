// Carga MediaPipe Tasks Vision: detector de objetos (modo Escena) y de pose
// (modos de personas). Usa ./vendor/ si existe (ver preparar_vendor.sh); si
// no, el CDN de jsDelivr y los modelos publicados por Google.

const VERSION = '1.2.3';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/`;
const MODELOS = {
  pose: ['pose_landmarker_lite.task', 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'],
  objetos: ['efficientdet_lite0.tflite', 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite'],
};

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

// Detector de objetos con la misma interfaz esté donde esté:
//   detectar(imageData) → Promise<[{ x, y, w, h (píxeles), score, categoria }]>
// Primero intenta en un Worker (no traba la vista previa); si no se puede,
// corre en el hilo principal.
export async function cargarDetectorObjetos({ enWorker = true } = {}) {
  if (enWorker && typeof Worker !== 'undefined') {
    try { return await detectorEnWorker(); } catch (e) { console.warn('Detector en el hilo principal:', e.message); }
  }
  const { vision, archivos, local } = await motor();
  const det = await crear(vision.ObjectDetector, archivos, {
    baseOptions: { modelAssetPath: await rutaModelo('objetos', local) },
    runningMode: 'VIDEO', scoreThreshold: 0.3, maxResults: 8,
  });
  let ts = 0;
  return {
    delegado: det.delegado, enWorker: false,
    async detectar(imagen) {
      ts = Math.max(performance.now(), ts + 1);
      return det.detectForVideo(imagen, ts).detections.map((d) => ({
        x: d.boundingBox.originX, y: d.boundingBox.originY, w: d.boundingBox.width, h: d.boundingBox.height,
        score: d.categories[0].score, categoria: d.categories[0].categoryName,
      }));
    },
  };
}

async function detectorEnWorker() {
  const local = await existe('./vendor/vision_bundle.js');
  const raiz = local ? new URL('./vendor/', location.href).href : CDN;
  const modelo = await rutaModelo('objetos', local);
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
    w.postMessage({ tipo: 'cargar', raiz, modelo });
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
    delegado, enWorker: true,
    detectar(imagen) {
      if (caido) return Promise.resolve([]);
      const id = ++n;
      ts = Math.max(performance.now(), ts + 1);
      return new Promise((ok) => {
        esperas.set(id, ok);
        w.postMessage({ tipo: 'detectar', id, imagen, ts }, imagen.data ? [imagen.data.buffer] : []);
      });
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
