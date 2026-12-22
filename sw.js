// Service worker de Encuadre: la app abre sin internet y se actualiza sola.
//
// - La app (HTML, CSS, JS, íconos): primero la red, así cada vez que abrís la
//   app con internet tenés la última versión; sin red (o si tarda más de 3 s),
//   la copia guardada.
// - MediaPipe y los modelos (vendor/ o los CDN): primero la copia guardada,
//   porque pesan y no cambian. Se guardan la primera vez que se usan, y vendor/
//   también al instalar, para que funcione offline desde el principio.
//
// Al cambiar algo de este archivo, subí VERSION: el navegador instala el nuevo
// y borra los cachés viejos.

const VERSION = 'v2';
const APP = `encuadre-app-${VERSION}`;
const MODELOS = 'encuadre-modelos-v1'; // no depende de VERSION: no se vuelven a bajar

const ARCHIVOS_APP = [
  './',
  'index.html',
  'estilos.css',
  'manifest.webmanifest',
  'iconos/icono-192.png',
  'iconos/icono-512.png',
  'iconos/apple-touch-icon.png',
  'iconos/favicon-32.png',
  'js/app.js',
  'js/camara.js',
  'js/analisis.js',
  'js/describir.js',
  'js/detector.js',
  'js/detector_trabajador.js',
  'js/dibujo.js',
  'js/encuadre.js',
  'js/escena.js',
  'js/poses.js',
  'js/presets.js',
  'js/rastreo.js',
  'js/trabajador.js',
];

const ARCHIVOS_MODELOS = [
  'vendor/vision_bundle.js',
  'vendor/vision_bundle.mjs',
  'vendor/wasm/vision_wasm_internal.js',
  'vendor/wasm/vision_wasm_internal.wasm',
  'vendor/efficientdet_lite0.tflite',
  'vendor/pose_landmarker_lite.task',
];

const HOSTS_MODELOS = ['cdn.jsdelivr.net', 'storage.googleapis.com'];

const esModelo = (url) => url.pathname.includes('/vendor/') || HOSTS_MODELOS.includes(url.hostname);

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const app = await caches.open(APP);
    await app.addAll(ARCHIVOS_APP.map((u) => new Request(u, { cache: 'reload' })));
    // Los modelos, si la carpeta vendor/ está publicada (si no, se usan los CDN).
    const modelos = await caches.open(MODELOS);
    await Promise.all(ARCHIVOS_MODELOS.map(async (u) => {
      if (await modelos.match(u)) return;
      try { const r = await fetch(u); if (r.ok) await modelos.put(u, r); } catch { /* sin vendor/ */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== APP && k !== MODELOS) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' && req.method !== 'HEAD') return;
  if (esModelo(url)) { e.respondWith(primeroGuardado(req)); return; }
  if (url.origin === self.location.origin) e.respondWith(primeroRed(req));
});

// Modelos: la copia guardada; si no está, la red (y se guarda).
// detector.js pregunta con HEAD si existe vendor/: se contesta desde el caché.
async function primeroGuardado(req) {
  const cache = await caches.open(MODELOS);
  const guardado = await cache.match(req.url, { ignoreVary: true });
  if (guardado) return req.method === 'HEAD' ? new Response(null, { status: 200, headers: guardado.headers }) : guardado;
  const r = await fetch(req);
  if (req.method === 'GET' && (r.ok || r.type === 'opaque')) cache.put(req.url, r.clone());
  return r;
}

// App: la red con un límite de tiempo; si falla, la copia guardada.
async function primeroRed(req) {
  const cache = await caches.open(APP);
  const clave = req.mode === 'navigate' ? './' : req.url;
  try {
    const r = await Promise.race([
      fetch(req, { cache: 'no-cache' }),
      new Promise((_, no) => setTimeout(() => no(new Error('lento')), 3000)),
    ]);
    if (req.method === 'GET' && r.ok && r.type === 'basic') cache.put(clave, r.clone());
    return r;
  } catch (err) {
    const guardado = await cache.match(clave, { ignoreSearch: true });
    if (guardado) return req.method === 'HEAD' ? new Response(null, { status: 200 }) : guardado;
    throw err;
  }
}
