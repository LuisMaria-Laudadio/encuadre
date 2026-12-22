// Sacar la foto fijada abre el visor; el editor aplica looks, ajustes (con
// vista previa mientras se arrastra el deslizador), efectos, marcos y restablece.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { servir, recursos, lanzar, vigilar, esperarIA, MOVIL } = require('./ayuda.cjs');

let srv, browser, page, errores, rec;

before(async () => {
  rec = recursos();
  srv = await servir();
  browser = await lanzar();
  page = await (await browser.newContext(MOVIL)).newPage();
  errores = vigilar(page);
  await page.goto(srv.url);
  await esperarIA(page);
});

after(async () => {
  await browser?.close();
  await srv?.cerrar();
});

// Espera a que termine de revelar la vista del editor (sin nota "Revelando…" y con la imagen nueva).
const revelada = () => page.waitForFunction(() => {
  const f = window.encuadre.fotos[0], img = document.getElementById('visorImagen');
  return !document.getElementById('visorNota').textContent && f.url && img.getAttribute('src') === f.url && img.complete;
}, null, { timeout: 15000 });
const foto = () => page.evaluate(async () => {
  // La foto grande se revela aparte (la que se guarda en Fotos): completa() la espera.
  const f = window.encuadre.fotos[0], i = await createImageBitmap(await window.encuadre.completa(f)), o = await createImageBitmap(f.original);
  return { presetId: f.presetId, ajustes: f.ajustes, efectos: f.efectos, marco: f.marco, w: i.width, h: i.height, ow: o.width, oh: o.height, url: f.url,
    rotulo: document.getElementById('visorLookNombre').textContent, previa: !document.getElementById('visorLienzo').hidden };
});
const deslizar = (v, soltar) => page.evaluate(([v, soltar]) => {
  const d = document.getElementById('visorDeslizador');
  d.value = v; d.dispatchEvent(new Event('input', { bubbles: true }));
  if (soltar) d.dispatchEvent(new Event('change', { bubbles: true }));
}, [v, soltar]);

test('sacar la foto fijada abre el visor', async () => {
  await page.setInputFiles('#archivoFoto', rec.lago);
  await page.waitForFunction(() => !document.getElementById('camara').hidden && document.querySelector('#vivo img'), null, { timeout: 10000 });
  await page.click('#botonEscanear');
  await page.waitForFunction(() => window.encuadre.fijar.fase === 'fijado', null, { timeout: 15000 });
  await page.waitForFunction(() => 1 / window.encuadre.vista.w > 1.05, null, { timeout: 5000 });
  await page.click('#botonDisparar');
  await page.waitForFunction(() => document.getElementById('visor').open, null, { timeout: 10000 });
  assert.equal(await page.evaluate(() => window.encuadre.fotos.length), 1);
  assert.equal(await page.evaluate(() => window.encuadre.fijar.fase), 'libre', 'después de sacar, suelta el cuadro');
  await revelada();
  const f = await foto();
  assert.equal(f.marco, 'ninguno');
  // Con zoom, la foto es un recorte: más chica que la imagen entera (960x720 vista en 3:4 → 540x720).
  assert.ok(f.w < 540 && f.h < 720, `la foto no tiene el recorte del zoom: ${f.w}x${f.h}`);
  assert.equal(await page.isVisible('#visorImagen'), true);
  assert.deepEqual(errores, []);
});

test('looks: cambia el look y el rótulo', async () => {
  const antes = await foto();
  await page.click('[data-pestana="looks"]');
  await page.click('[data-look="dorado"]');
  await page.waitForFunction(() => window.encuadre.fotos[0].presetId === 'dorado', null, { timeout: 5000 });
  await revelada();
  const f = await foto();
  assert.equal(f.presetId, 'dorado');
  assert.equal(f.rotulo, 'Dorado');
  assert.notEqual(f.url, antes.url, 'no se volvió a revelar');
  assert.equal(await page.getAttribute('[data-look="dorado"]', 'aria-pressed'), 'true');
  assert.deepEqual(errores, []);
});

test('ajustes: el deslizador muestra la vista previa y al soltar revela', async () => {
  await page.click('[data-pestana="ajustes"]');
  await page.click('[data-opcion="calidez"]');
  assert.equal(await page.getAttribute('[data-opcion="calidez"]', 'aria-pressed'), 'true');
  for (const v of [10, 25, 40]) await deslizar(v, false);
  await page.waitForFunction(() => !document.getElementById('visorLienzo').hidden, null, { timeout: 5000 });
  let f = await foto();
  assert.equal(f.ajustes.calidez, 40);
  assert.equal(f.previa, true, 'mientras arrastra se ve la vista previa');
  assert.match(f.rotulo, /Calidez\s+\+40/);
  await deslizar(40, true);
  await revelada();
  await page.waitForFunction(() => document.getElementById('visorLienzo').hidden, null, { timeout: 5000 });
  await page.click('[data-opcion="contraste"]');
  await deslizar(-30, true);
  await revelada();
  f = await foto();
  assert.deepEqual(f.ajustes, { calidez: 40, contraste: -30 });
  assert.equal(f.previa, false, 'al soltar se ve la foto revelada');
  assert.equal(await page.locator('#visorOpciones .chip.tocado').count(), 2);
  assert.deepEqual(errores, []);
});

test('efectos: fecha y grano', async () => {
  await page.click('[data-pestana="efectos"]');
  const conFecha = (await foto()).efectos.fecha;
  await page.click('[data-opcion="fecha"]');
  await page.waitForFunction((c) => window.encuadre.fotos[0].efectos.fecha === !c, conFecha, { timeout: 5000 });
  await revelada();
  await page.click('[data-opcion="grano"]');
  await deslizar(60, true);
  await revelada();
  const f = await foto();
  assert.equal(f.efectos.fecha, !conFecha);
  assert.equal(f.efectos.grano, 60);
  assert.match(f.rotulo, /Grano\s+60/);
  assert.deepEqual(errores, []);
});

test('marcos: papel, fino y negro agrandan la foto', async () => {
  await page.click('[data-pestana="marcos"]');
  const sin = await foto();
  for (const m of ['papel', 'fino', 'negro']) {
    await page.click(`[data-marco="${m}"]`);
    await page.waitForFunction((m) => window.encuadre.fotos[0].marco === m, m, { timeout: 5000 });
    await revelada();
    const f = await foto();
    assert.equal(f.marco, m);
    assert.equal(await page.getAttribute(`[data-marco="${m}"]`, 'aria-pressed'), 'true');
    assert.ok(f.w * f.h > sin.w * sin.h, `el marco ${m} no agrega borde: ${f.w}x${f.h} vs ${sin.w}x${sin.h}`);
  }
  assert.deepEqual(errores, []);
});

test('restablecer deja el look y saca ajustes, efectos extra y marco', async () => {
  await page.click('#visorRestablecer');
  await page.waitForFunction(() => window.encuadre.fotos[0].marco === 'ninguno', null, { timeout: 5000 });
  await revelada();
  const f = await foto();
  assert.equal(f.presetId, 'dorado', 'el look se mantiene');
  assert.deepEqual(f.ajustes, {});
  assert.deepEqual(f.efectos, { grano: 0, vineta: 42, fecha: false }, 'vuelven los efectos del look Dorado');
  assert.equal(f.marco, 'ninguno');
  assert.equal(f.w, f.ow);
  assert.equal(f.h, f.oh);
  await page.click('#visorCerrar');
  await page.waitForFunction(() => !document.getElementById('visor').open, null, { timeout: 5000 });
  assert.deepEqual(errores, []);
});
