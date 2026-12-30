// Worker clásico (no de módulo) con el detector de objetos de MediaPipe: así
// la inferencia no frena la vista previa. Es clásico porque MediaPipe carga su
// wasm con importScripts, que no existe en los workers de módulo.
/* global Vision */
let detector = null, caras = null;

// Baja un archivo avisando el progreso: la página mide el plazo desde el
// último aviso, así una conexión lenta (3G) no lo vence mientras baja.
let ultimoAviso = 0;
async function bajar(url, tipo) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No pude bajar ${url}: ${r.status}`);
  if (!r.body || !r.body.getReader) return r.blob();
  const lector = r.body.getReader(), partes = [];
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    partes.push(value);
    const ahora = Date.now();
    if (ahora - ultimoAviso > 500) { ultimoAviso = ahora; self.postMessage({ tipo: 'progreso' }); }
  }
  return new Blob(partes, { type: tipo });
}

async function cargar({ raiz, modelo, modeloCaras }) {
  // El modelo se baja a la par del wasm, no después.
  const bajada = bajar(modelo, 'application/octet-stream');
  bajada.catch(() => {}); // si falla, se ve en el await de abajo
  const bajadaCaras = modeloCaras ? bajar(modeloCaras, 'application/octet-stream').catch(() => null) : null;
  importScripts(raiz + 'vision_bundle.js');
  const archivos = await Vision.FilesetResolver.forVisionTasks(raiz + 'wasm');
  // El wasm (14,6 MB) y el modelo se bajan acá, con avisos de progreso; MediaPipe los toma ya bajados.
  let wasm = null;
  try {
    archivos.wasmBinaryPath = wasm = URL.createObjectURL(await bajar(archivos.wasmBinaryPath, 'application/wasm'));
  } catch (e) { /* que lo baje MediaPipe, como siempre */ }
  self.postMessage({ tipo: 'progreso' });
  const buffer = new Uint8Array(await (await bajada).arrayBuffer());
  self.postMessage({ tipo: 'progreso' });
  try {
    const delegado = await armar(archivos, buffer);
    await armarCaras(archivos, await bajadaCaras);
    return delegado;
  }
  finally { if (wasm) URL.revokeObjectURL(wasm); } // ya compilado: 14,6 MB que no hace falta tener
}

async function armar(archivos, buffer) {
  let ultimoError;
  for (const delegate of ['GPU', 'CPU']) {
    try {
      detector = await Vision.ObjectDetector.createFromOptions(archivos, {
        baseOptions: { modelAssetBuffer: buffer, delegate }, runningMode: 'VIDEO', scoreThreshold: 0.3, maxResults: 8,
      });
      // La primera detección arma el modelo en la placa y tarda varios segundos:
      // se hace ahora, con una imagen vacía, y no cuando se toca ✦.
      self.postMessage({ tipo: 'progreso' });
      detector.detectForVideo(new ImageData(320, 427), 0);
      return delegate;
    } catch (e) { ultimoError = e; }
  }
  throw ultimoError;
}

// Caras: un modelo chico (230 KB, unos milisegundos), en CPU. Si no está, la app sigue sin caras.
async function armarCaras(archivos, bajado) {
  if (!bajado) return;
  try {
    caras = await Vision.FaceDetector.createFromOptions(archivos, {
      baseOptions: { modelAssetBuffer: new Uint8Array(await bajado.arrayBuffer()), delegate: 'CPU' }, runningMode: 'IMAGE', minDetectionConfidence: 0.5,
    });
    caras.detect(new ImageData(128, 128));
  } catch (e) { caras = null; }
}

const caraSimple = (d) => ({
  x: d.boundingBox.originX, y: d.boundingBox.originY, w: d.boundingBox.width, h: d.boundingBox.height,
  score: d.categories[0].score, puntos: d.keypoints.map((k) => [k.x, k.y]),
});

self.onmessage = async (e) => {
  const m = e.data;
  if (m.tipo === 'cargar') {
    try { self.postMessage({ tipo: 'listo', delegado: await cargar(m) }); }
    catch (err) { self.postMessage({ tipo: 'error', error: String((err && err.message) || err) }); }
    return;
  }
  if (m.tipo === 'caras') {
    let detecciones = [];
    try { if (caras) detecciones = caras.detect(m.imagen).detections.map(caraSimple); } catch (err) { /* sin caras */ }
    self.postMessage({ tipo: 'resultado', id: m.id, detecciones });
    return;
  }
  if (m.tipo === 'detectar') {
    try {
      const t0 = performance.now();
      const res = detector.detectForVideo(m.imagen, m.ts);
      const detecciones = res.detections.map((d) => ({
        x: d.boundingBox.originX, y: d.boundingBox.originY, w: d.boundingBox.width, h: d.boundingBox.height,
        score: d.categories[0].score, categoria: d.categories[0].categoryName,
      }));
      self.postMessage({ tipo: 'resultado', id: m.id, detecciones, ms: performance.now() - t0 });
    } catch (err) {
      self.postMessage({ tipo: 'resultado', id: m.id, detecciones: [], error: String((err && err.message) || err) });
    }
  }
};
