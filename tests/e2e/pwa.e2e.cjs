// PWA: manifiesto válido, service worker que controla la página, app e IA
// guardadas para abrir sin internet (y ✦ funciona offline), actualización al
// publicar un cambio, y la ayuda para instalar en iPhone.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { servir, recursos, lanzar, vigilar, esperarIA, devices, MOVIL } = require('./ayuda.cjs');

let srv, browser, rec;

before(async () => {
  rec = recursos();
  srv = await servir();
  browser = await lanzar();
});

after(async () => {
  await browser?.close();
  await srv?.cerrar();
});

test('manifiesto válido, con íconos que cargan', async () => {
  const ctx = await browser.newContext(MOVIL);
  const page = await ctx.newPage();
  const errores = vigilar(page);
  await page.goto(srv.url);
  const m = await page.evaluate(async () => {
    const link = document.querySelector('link[rel=manifest]');
    const r = await fetch(link.href);
    const json = await r.json();
    const iconos = [];
    for (const i of json.icons) {
      const img = new Image(); img.src = new URL(i.src, link.href).href;
      await img.decode();
      iconos.push({ ...i, real: `${img.naturalWidth}x${img.naturalHeight}` });
    }
    return { tipo: r.headers.get('content-type'), json, iconos };
  });
  assert.match(m.tipo, /manifest\+json|json/);
  assert.equal(m.json.name, 'Encuadre');
  assert.ok(m.json.short_name);
  assert.equal(m.json.display, 'standalone');
  assert.equal(m.json.start_url, './');
  assert.ok(m.json.theme_color && m.json.background_color);
  for (const i of m.iconos) assert.equal(i.real, i.sizes, `el ícono ${i.src} no mide ${i.sizes}`);
  assert.ok(m.iconos.some((i) => i.purpose === 'maskable'));
  assert.ok(m.iconos.some((i) => i.sizes === '512x512'));
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('el service worker controla la página y sin internet abre la app, carga la IA y ✦ funciona', async () => {
  const ctx = await browser.newContext(MOVIL);
  const page = await ctx.newPage();
  const errores = vigilar(page);
  await page.goto(srv.url);
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 });
  await esperarIA(page);
  // Los modelos se guardan apenas después de cargar la IA (el service worker
  // los toma del caché HTTP): se espera a que estén.
  for (let i = 0; i < 80; i++) {
    const listos = await page.evaluate(async () => {
      const k = (await (await caches.open('encuadre-modelos-v1')).keys()).map((q) => q.url);
      return k.some((u) => u.endsWith('efficientdet_lite0.tflite')) && k.some((u) => u.endsWith('blaze_face_short_range.tflite')) && k.some((u) => u.endsWith('vision_wasm_internal.wasm'));
    });
    if (listos) break;
    await page.waitForTimeout(250);
  }
  const cache = await page.evaluate(async () => {
    const r = {};
    for (const k of await caches.keys()) r[k] = (await (await caches.open(k)).keys()).map((q) => new URL(q.url).pathname);
    return r;
  });
  const app = Object.entries(cache).find(([k]) => k.startsWith('encuadre-app-'));
  const modelos = cache['encuadre-modelos-v1'];
  assert.ok(app, `falta el caché de la app: ${Object.keys(cache)}`);
  assert.ok(app[1].some((p) => p.endsWith('/js/app.js')) && app[1].some((p) => p.endsWith('/estilos.css')));
  assert.ok(modelos && modelos.some((p) => p.endsWith('efficientdet_lite0.tflite')) && modelos.some((p) => p.endsWith('blaze_face_short_range.tflite')) && modelos.some((p) => p.endsWith('vision_wasm_internal.wasm')), `faltan los modelos: ${modelos}`);

  await ctx.setOffline(true);
  await page.reload();
  await esperarIA(page, 30000);
  assert.equal(await page.title(), 'Encuadre');
  assert.equal(await page.evaluate(() => !!navigator.serviceWorker.controller), true);

  await page.setInputFiles('#archivoFoto', rec.lago);
  await page.waitForFunction(() => !document.getElementById('camara').hidden && document.querySelector('#vivo img'), null, { timeout: 10000 });
  await page.click('#botonEscanear');
  await page.waitForFunction(() => window.encuadre.fijar.fase === 'fijado', null, { timeout: 15000 });
  await page.waitForFunction(() => 1 / window.encuadre.vista.w > 1.05, null, { timeout: 5000 });
  assert.notEqual(await page.textContent('#textoConsejo'), '');
  assert.deepEqual(errores, []);
  // La prueba es honesta: de verdad no hay red (algo que no está guardado no se
  // puede bajar). Va al final porque este pedido fallido sí deja un error en consola.
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  assert.equal(await page.evaluate(() => fetch('/no-guardado-' + Date.now()).then(() => 'red', () => 'sin red')), 'sin red');
  await ctx.close();
});

test('un cambio publicado llega al reabrir la app', async () => {
  const ctx = await browser.newContext(MOVIL);
  const page = await ctx.newPage();
  const errores = vigilar(page);
  await page.goto(srv.url);
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 });
  await page.reload();
  assert.equal(await page.textContent('.marca'), 'Encuadre');
  srv.parches['/index.html'] = (t) => t.replace('<h1 class="marca">Encuadre</h1>', '<h1 class="marca">Encuadre 2</h1>');
  try {
    await page.reload();
    assert.equal(await page.textContent('.marca'), 'Encuadre 2');
  } finally { delete srv.parches['/index.html']; }
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('fuera de iPhone no muestra la ayuda de Compartir → Agregar a inicio', async () => {
  const ctx = await browser.newContext(MOVIL);
  const page = await ctx.newPage();
  const errores = vigilar(page);
  await page.goto(srv.url);
  await page.waitForFunction(() => window.encuadre, null, { timeout: 30000 });
  assert.equal(await page.isVisible('#ayudaInstalar'), false);
  assert.deepEqual(errores, []);
  await ctx.close();
});

test('en iPhone, la pantalla de inicio muestra cómo instalar la app', async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  const errores = vigilar(page);
  await page.goto(srv.url);
  await page.waitForFunction(() => window.encuadre, null, { timeout: 30000 });
  assert.equal(await page.isVisible('#inicio'), true);
  assert.equal(await page.isVisible('#ayudaInstalar'), true);
  assert.equal(await page.isVisible('#botonInstalar'), false, 'en iPhone no hay botón Instalar: se instala desde Compartir');
  assert.match(await page.textContent('#ayudaInstalar'), /Agregar a inicio/);
  // La ayuda entra en la pantalla sin hacer scroll.
  const caja = await page.locator('#ayudaInstalar').boundingBox();
  const vp = page.viewportSize();
  assert.ok(caja && caja.y >= 0 && caja.y + caja.height <= vp.height && caja.x >= 0 && caja.x + caja.width <= vp.width, `ayuda fuera de pantalla: ${JSON.stringify(caja)}`);
  assert.deepEqual(errores, []);
  await ctx.close();
});
