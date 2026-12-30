// Con la cámara (falsa, con un video que panea despacio): la IA no corre hasta
// tocar ✦; ✦ fija la mejor foto y ✕ la suelta.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { servir, recursos, lanzar, vigilar, esperarIA, contarIA, fase, zoom, MOVIL } = require('./ayuda.cjs');

let srv, browser, page, errores;

before(async () => {
  const rec = recursos();
  srv = await servir();
  browser = await lanzar({ video: rec.paneo });
  page = await (await browser.newContext({ ...MOVIL, permissions: ['camera'] })).newPage();
  errores = vigilar(page);
  await page.goto(srv.url);
  await esperarIA(page);
  await contarIA(page);
});

after(async () => {
  await browser?.close();
  await srv?.cerrar();
});

test('abre la cámara y la IA no corre antes de tocar ✦', async () => {
  await page.click('#abrirCamara');
  await page.waitForFunction(() => { const v = document.querySelector('#vivo video'); return v && v.readyState >= 2 && v.videoWidth > 0; }, null, { timeout: 15000 });
  assert.equal(await page.isVisible('#camara'), true);
  // Dos segundos de video corriendo (medidos en el video, no con una espera fija).
  await page.evaluate(() => { window.t0Video = document.querySelector('#vivo video').currentTime; });
  await page.waitForFunction(() => document.querySelector('#vivo video').currentTime - window.t0Video > 2, null, { timeout: 15000 });
  assert.deepEqual(await page.evaluate(() => window.cuentaIA), { analisis: 0, objetos: 0 }, 'la IA corrió sin tocar ✦');
  assert.equal(await fase(page), 'libre');
  assert.equal(await page.textContent('#textoConsejo'), 'Apuntá y tocá ✦');
  assert.deepEqual(errores, []);
});

test('✦ está al lado del disparador y no se puede girar la cámara', async () => {
  assert.equal(await page.locator('.fila-disparo #botonEscanear').count(), 1);
  assert.equal(await page.locator('#botonGirar, [aria-label*="ambiar de cámara"]').count(), 0);
});

test('un filtro elegido otro día no queda puesto: la cámara abre natural', async () => {
  const otra = await page.context().newPage();
  await otra.addInitScript(() => localStorage.setItem('encuadre.prefs.v3', JSON.stringify({ presetId: 'bn', estilo: 'recomendado' })));
  await otra.goto(page.url());
  await otra.waitForFunction(() => window.encuadre);
  assert.equal(await otra.evaluate(() => window.encuadre.estado.presetId), 'natural');
  assert.match(await otra.evaluate(() => getComputedStyle(document.getElementById('vineta')).backgroundImage), /none/);
  await otra.close();
});

test('✦ fija la mejor foto y la sigue; ✕ la suelta', async () => {
  await page.click('#botonEscanear');
  await page.waitForFunction(() => window.encuadre.fijar.fase !== 'libre', null, { timeout: 2000 });
  await page.waitForFunction(() => window.encuadre.fijar.fase === 'fijado', null, { timeout: 15000 });
  const cuenta = await page.evaluate(() => window.cuentaIA);
  assert.equal(cuenta.analisis, 1, 'una sola búsqueda por toque');
  assert.equal(cuenta.objetos, 1, 'una sola detección por toque');
  assert.equal(await page.getAttribute('#botonEscanear', 'class'), 'mejorar activo');
  assert.equal(await page.getAttribute('#botonEscanear', 'aria-label'), 'Soltar el cuadro');
  const obj = await page.evaluate(() => window.encuadre.fijar.objetivo);
  assert.ok(obj && obj.w > 0 && obj.w <= 1 && obj.h > 0 && obj.h <= 1, `objetivo: ${JSON.stringify(obj)}`);
  // Fijado, el video sigue y la IA no se vuelve a correr sola.
  await page.evaluate(() => { window.t0Video = document.querySelector('#vivo video').currentTime; });
  await page.waitForFunction(() => document.querySelector('#vivo video').currentTime - window.t0Video > 1, null, { timeout: 10000 });
  assert.equal(await fase(page), 'fijado');
  assert.equal((await page.evaluate(() => window.cuentaIA)).analisis, 1, 'fijado no debe volver a analizar');

  await page.click('#botonEscanear');
  assert.equal(await fase(page), 'libre');
  assert.equal(await page.getAttribute('#botonEscanear', 'aria-label'), 'Buscar la mejor foto');
  assert.equal(await page.evaluate(() => window.encuadre.fijar.objetivo), null);
  // Suelto, la vista vuelve a 1×.
  await page.waitForFunction(() => 1 / window.encuadre.vista.w < 1.01, null, { timeout: 5000 });
  assert.ok((await zoom(page)) < 1.01);
  assert.deepEqual(errores, []);
});
