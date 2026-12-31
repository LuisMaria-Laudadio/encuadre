// Service worker de Encuadre: la app abre sin internet y se actualiza sola.
//
// - La app (HTML, CSS, JS, íconos): la página decide por todos. Si la página
//   llega de la red (en menos de 3 s), sus módulos también vienen de la red;
//   si llega de la copia guardada, todo sale de la copia. Así nunca se mezclan
//   archivos de dos versiones (un app.js nuevo con un escena.js viejo rompe).
// - MediaPipe y los modelos (vendor/ o los CDN): primero la copia guardada,
//   porque pesan y no cambian. Se guardan cuando pasan por acá, y la página
//   avisa ('guardarModelos') cuando ya cargó la IA para guardar el resto: a esa
//   altura están en el caché HTTP y no se bajan dos veces.
//
// Al cambiar algo de este archivo, subí VERSION: el navegador instala el nuevo
// y borra los cachés viejos.

const VERSION = 'v23';
const APP = `encuadre-app-${VERSION}`;
const MODELOS = 'encuadre-modelos-v1'; // no depende de VERSION: no se vuelven a bajar

const ARCHIVOS_APP = [
  './',
  'index.html',
  'estilos.css',
  'manifest.webmanifest',
  'iconos/icono-192.png',
  'iconos/icono-512.png',
  'iconos/icono-maskable-512.png',
  'iconos/apple-touch-icon.png',
  'iconos/favicon-32.png',
  'js/app.js',
  'js/camara.js',
  'js/captura.js',
  'js/analisis.js',
  'js/describir.js',
  'js/detector.js',
  'js/detector_trabajador.js',
  'js/dibujo.js',
  'js/encuadre.js',
  'js/equipo.js',
  'js/galeria.js',
  'js/gusto.js',
  'js/gusto_pesos.js',
  'js/escena.js',
  'js/gestos.js',
  'js/opciones.js',
  'js/poses.js',
  'js/presets.js',
  'js/rastreo.js',
  'js/revelado.js',
  'js/revelador.js',
  'js/trabajador.js',
];

const ARCHIVOS_MODELOS = [
  'vendor/vision_bundle.js',
  'vendor/vision_bundle.mjs',
  'vendor/wasm/vision_wasm_internal.js',
  'vendor/wasm/vision_wasm_internal.wasm',
  'vendor/efficientdet_lite0.tflite',
  'vendor/blaze_face_short_range.tflite',
  'vendor/pose_landmarker_lite.task',
];

const HOSTS_MODELOS = ['cdn.jsdelivr.net', 'storage.googleapis.com'];

const esModelo = (url) => url.pathname.includes('/vendor/') || HOSTS_MODELOS.includes(url.hostname);

// De dónde sacar la app: lo decide la última página que se abrió.
// Si el navegador apaga el service worker entre medio, se vuelve a 'red'.
let origen = 'red';
const enCurso = new Map(); // modelos bajándose, para no pedir el mismo dos veces

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const app = await caches.open(APP);
    await app.addAll(ARCHIVOS_APP.map((u) => new Request(u, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== APP && k !== MODELOS) await caches.delete(k);
    await self.clients.claim();
  })());
});

// La página avisa cuando ya cargó la IA: se guardan los modelos de vendor/
// (si está publicada; si no, se usan los CDN y se guardan al pasar).
self.addEventListener('message', (e) => {
  if (e.data === 'guardarModelos') e.waitUntil(guardarModelos());
});

async function guardarModelos() {
  const cache = await caches.open(MODELOS);
  await Promise.all(ARCHIVOS_MODELOS.map(async (u) => {
    const url = new URL(u, self.location).href;
    if (await cache.match(url)) return;
    try { await bajarModelo(cache, url); } catch { /* sin vendor/ o sin red */ }
  }));
}

function bajarModelo(cache, url) {
  if (!enCurso.has(url)) {
    enCurso.set(url, (async () => {
      const r = await fetch(url);
      if (r.ok || r.type === 'opaque') await cache.put(url, r.clone());
      return r;
    })().finally(() => enCurso.delete(url)));
  }
  return enCurso.get(url).then((r) => r.clone());
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' && req.method !== 'HEAD') return;
  if (esModelo(url)) { e.respondWith(primeroGuardado(req)); return; }
  if (url.origin !== self.location.origin) return;
  e.respondWith(req.mode === 'navigate' ? pagina(req) : archivo(req));
});

// Modelos: la copia guardada; si no está, la red (y se guarda).
// detector.js pregunta con HEAD si existe vendor/: se contesta desde el caché.
async function primeroGuardado(req) {
  const cache = await caches.open(MODELOS);
  const guardado = await cache.match(req.url, { ignoreVary: true });
  if (guardado) return req.method === 'HEAD' ? new Response(null, { status: 200, headers: guardado.headers }) : guardado;
  if (req.method === 'HEAD') return fetch(req);
  return bajarModelo(cache, req.url);
}

const esperar = (ms) => new Promise((_, no) => setTimeout(() => no(new Error('lento')), ms));

// La página: la red si contesta en 3 s; si no, la copia guardada.
async function pagina(req) {
  const cache = await caches.open(APP);
  try {
    const r = await Promise.race([fetch(req, { cache: 'no-cache' }), esperar(3000)]);
    if (r.ok && r.type === 'basic') {
      origen = 'red';
      cache.put('./', r.clone());
    }
    return r;
  } catch (err) {
    const guardado = await cache.match('./');
    if (!guardado) throw err;
    origen = 'cache';
    return guardado;
  }
}

// Los demás archivos de la app siguen a la página. Con 'red' se espera a la
// red (hasta 15 s, por si la conexión se colgó) y se guarda lo que llega.
async function archivo(req) {
  const cache = await caches.open(APP);
  const guardado = () => cache.match(req.url, { ignoreSearch: true });
  const responder = (r) => (req.method === 'HEAD' ? new Response(null, { status: 200, headers: r.headers }) : r);
  if (origen === 'cache') {
    const g = await guardado();
    if (g) return responder(g);
  }
  try {
    const r = await Promise.race([fetch(req, { cache: 'no-cache' }), esperar(15000)]);
    if (req.method === 'GET' && r.ok && r.type === 'basic') cache.put(req.url, r.clone());
    return r;
  } catch (err) {
    const g = await guardado();
    if (g) return responder(g);
    throw err;
  }
}
