// Ayudas de las pruebas e2e: Playwright (instalado globalmente), un servidor
// estático del repo en un puerto libre, los recursos generados y un juntador
// de errores de consola.
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const RAIZ = path.resolve(__dirname, '..', '..');
const RECURSOS = path.join(__dirname, 'recursos', 'generados');
const PUERTO_BASE = Number(process.env.E2E_PUERTO || 8103);

// Playwright no es dependencia del repo: se usa el que esté instalado globalmente.
function cargarPlaywright() {
  const lugares = [];
  try { return require('playwright'); } catch (e) { lugares.push('require'); }
  const candidatos = ['/opt/node-tools/node_modules', '/usr/local/lib/node_modules_global', '/usr/local/lib/node_modules', '/usr/lib/node_modules'];
  try { candidatos.unshift(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()); } catch { /* sin npm */ }
  for (const c of candidatos) {
    try { return require(path.join(c, 'playwright')); } catch { lugares.push(c); }
  }
  throw new Error('No encontré playwright (probé: ' + lugares.join(', ') + '). Instalalo con `npm i -g playwright` y `npx playwright install chromium`.');
}
const playwright = cargarPlaywright();

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm',
  '.tflite': 'application/octet-stream', '.task': 'application/octet-stream',
};

// Sirve el repo tal cual (como GitHub Pages). Devuelve { url, puerto, cerrar, parches }.
// `parches` simula publicar un cambio sin tocar los archivos: { '/index.html': (texto) => texto }.
async function servir() {
  const parches = {};
  const servidor = http.createServer((req, res) => {
    let ruta;
    try { ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
    if (ruta.endsWith('/')) ruta += 'index.html';
    const archivo = path.join(RAIZ, path.normalize(ruta));
    if (!archivo.startsWith(RAIZ + path.sep) || archivo.includes(`${path.sep}.git`)) { res.writeHead(403).end(); return; }
    fs.stat(archivo, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('no existe'); return; }
      const tipo = TIPOS[path.extname(archivo)] || 'application/octet-stream';
      if (parches[ruta]) {
        const cuerpo = Buffer.from(parches[ruta](fs.readFileSync(archivo, 'utf8')));
        res.writeHead(200, { 'Content-Type': tipo, 'Content-Length': cuerpo.length, 'Cache-Control': 'no-cache' });
        res.end(req.method === 'HEAD' ? undefined : cuerpo);
        return;
      }
      res.writeHead(200, { 'Content-Type': tipo, 'Content-Length': st.size, 'Cache-Control': 'no-cache' });
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(archivo).pipe(res);
    });
  });
  // Cada archivo de prueba levanta el suyo: si el puerto está tomado, el siguiente.
  for (let puerto = PUERTO_BASE; puerto < PUERTO_BASE + 200; puerto++) {
    const ok = await new Promise((listo) => {
      servidor.once('error', () => listo(false));
      servidor.listen(puerto, '127.0.0.1', () => listo(true));
    });
    if (ok) {
      return {
        puerto, url: `http://localhost:${puerto}/`, parches,
        cerrar: () => new Promise((r) => { servidor.closeAllConnections(); servidor.close(() => r()); }),
      };
    }
  }
  throw new Error(`No hay puertos libres desde ${PUERTO_BASE}`);
}

// Paisajes sintéticos y el video de la cámara falsa; se generan si faltan.
function recursos() {
  const nombres = ['atardecer.jpg', 'lago.jpg', 'arbol.jpg', 'borde.jpg', 'borde_apaisado.jpg', 'paneo.y4m'];
  if (!nombres.every((n) => fs.existsSync(path.join(RECURSOS, n)))) {
    execFileSync('python3', [path.join(__dirname, 'recursos', 'generar.py'), RECURSOS], { stdio: 'pipe' });
  }
  return Object.fromEntries(nombres.map((n) => [n.replace(/\.\w+$/, ''), path.join(RECURSOS, n)]));
}

const MOVIL = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: false };

// Un navegador, opcionalmente con la cámara falsa mostrando `video` (.y4m).
function lanzar({ video } = {}) {
  const args = video ? ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] : [];
  return playwright.chromium.launch({ args });
}

// Junta pageerror y console.error de una página: al final de cada caso tiene que estar vacío.
function vigilar(page) {
  const errores = [];
  page.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    // MediaPipe avisa por console.error que creó el modelo de caras en CPU: es información.
    if (m.text() === 'INFO: Created TensorFlow Lite XNNPACK delegate for CPU.') return;
    const donde = m.location() && m.location().url;
    errores.push('console.error: ' + m.text() + (donde ? ` (${donde})` : ''));
  });
  return errores;
}

// Espera a que la IA (detector de objetos) esté cargada.
const esperarIA = (page, timeout = 60000) => page.waitForFunction(() => window.encuadre && window.encuadre.detectores.objetos, null, { timeout });

// Cuenta los análisis (sin contar los refinados) y las detecciones de objetos.
function contarIA(page) {
  return page.evaluate(() => {
    const e = window.encuadre;
    window.cuentaIA = { analisis: 0, objetos: 0 };
    const pedir = e.analista.pedir;
    e.analista.pedir = (...a) => { if (!(a[0] && a[0].refinar)) window.cuentaIA.analisis++; return pedir(...a); };
    const d = e.detectores.objetos, detectar = d.detectar.bind(d);
    d.detectar = (...a) => { window.cuentaIA.objetos++; return detectar(...a); };
  });
}

const fase = (page) => page.evaluate(() => window.encuadre.fijar.fase);
// Un iPhone con tres lentes: el mundo es una foto y la cámara ve una ventana 3:4
// de ella, que se achica con el zoom de la pista. window.cam: el centro (cx, cy)
// se puede mover; `w`: cuánto del ancho entra a 1×. window.lente.pedidos: los zooms pedidos.
const iphone = (page, foto, { cx = 0.5, cy = 0.5, w = 0.4 } = {}) => page.addInitScript(({ src, cx, cy, w }) => {
  const cam = window.cam = { cx, cy, w }, lente = window.lente = { zoom: 1, pedidos: [] };
  Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1' });
  Object.defineProperty(screen, 'width', { get: () => 390 }); Object.defineProperty(screen, 'height', { get: () => 844 });
  Object.defineProperty(window, 'devicePixelRatio', { get: () => 3 });
  const img = new Image(), lista = new Promise((r) => { img.onload = r; }); img.src = src;
  const c = document.createElement('canvas'); c.width = 960; c.height = 1280;
  const g = c.getContext('2d');
  const pintar = () => {
    const W = (cam.w / lente.zoom) * img.width, H = W * (4 / 3);
    g.fillStyle = '#334'; g.fillRect(0, 0, 960, 1280); g.drawImage(img, cam.cx * img.width - W / 2, cam.cy * img.height - H / 2, W, H, 0, 0, 960, 1280);
  };
  setInterval(pintar, 33);
  // La foto en alta sale de lo mismo que muestra el video, como en el teléfono.
  window.ImageCapture = class { constructor(t) { this.track = t; } takePhoto() { return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95)); } };
  const camaras = [['frente', 'Cámara delantera'], ['ancha', 'Cámara trasera'], ['triple', 'Cámara trasera triple']].map(([deviceId, label]) => ({ deviceId, label, kind: 'videoinput', groupId: '' }));
  navigator.mediaDevices.enumerateDevices = async () => camaras;
  navigator.mediaDevices.getUserMedia = async (q) => {
    await lista;
    const pedida = q.video && q.video.deviceId && q.video.deviceId.ideal, id = pedida || 'ancha', triple = id === 'triple';
    lente.zoom = 1; lente.camara = id; pintar();
    const s = c.captureStream(30), t = s.getVideoTracks()[0];
    t.getCapabilities = () => ({ zoom: triple ? { min: 0.5, max: 10 } : { min: 1, max: 5 } });
    t.getSettings = () => ({ deviceId: id, zoom: lente.zoom });
    t.applyConstraints = async (r) => { const z = r && r.advanced && r.advanced[0].zoom; if (z) { lente.pedidos.push(z); lente.zoom = z; pintar(); } };
    return s;
  };
}, { src: 'data:image/jpeg;base64,' + require('node:fs').readFileSync(foto).toString('base64'), cx, cy, w });

const zoom = (page) => page.evaluate(() => 1 / window.encuadre.vista.w);

module.exports = { playwright, devices: playwright.devices, RAIZ, servir, recursos, lanzar, vigilar, esperarIA, contarIA, fase, zoom, iphone, MOVIL };
