// Worker clásico (no de módulo) con el detector de objetos de MediaPipe: así
// la inferencia no frena la vista previa. Es clásico porque MediaPipe carga su
// wasm con importScripts, que no existe en los workers de módulo.
/* global Vision */
let detector = null;

async function cargar({ raiz, modelo }) {
  importScripts(raiz + 'vision_bundle.js');
  const archivos = await Vision.FilesetResolver.forVisionTasks(raiz + 'wasm');
  let ultimoError;
  for (const delegate of ['GPU', 'CPU']) {
    try {
      detector = await Vision.ObjectDetector.createFromOptions(archivos, {
        baseOptions: { modelAssetPath: modelo, delegate }, runningMode: 'VIDEO', scoreThreshold: 0.3, maxResults: 8,
      });
      return delegate;
    } catch (e) { ultimoError = e; }
  }
  throw ultimoError;
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.tipo === 'cargar') {
    try { self.postMessage({ tipo: 'listo', delegado: await cargar(m) }); }
    catch (err) { self.postMessage({ tipo: 'error', error: String((err && err.message) || err) }); }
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
