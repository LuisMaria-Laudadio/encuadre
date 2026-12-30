// El zoom con las lentes del teléfono, con un iPhone simulado de tres lentes: se
// busca mirando a 0,5×, se lleva el cuadro a la cruz y la lente hace el zoom.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { servir, recursos, lanzar, vigilar, esperarIA, iphone, MOVIL } = require('./ayuda.cjs');

let srv, browser, page, errores;
before(async () => {
  srv = await servir();
  browser = await lanzar();
  const ctx = await browser.newContext({ ...MOVIL, serviceWorkers: 'block' });
  page = await ctx.newPage();
  errores = vigilar(page);
  await iphone(page, recursos().atardecer, { cx: 0.5, cy: 0.5, w: 0.34 });
  await page.goto(srv.url);
  await esperarIA(page);
  await page.click('#abrirCamara');
  await page.waitForFunction(() => { const v = document.querySelector('#vivo video'); return v && v.videoWidth > 0; }, null, { timeout: 15000 });
});
after(async () => { if (browser) await browser.close(); if (srv) await srv.cerrar(); });

const enMundo = (c) => page.evaluate((k) => {
  const o = k || window.encuadre.vista, W = cam.w / window.encuadre.optico.actual;
  return { cx: cam.cx + (o.x + o.w / 2 - 0.5) * W, cy: cam.cy + (o.y + o.h / 2 - 0.5) * W, w: o.w * W };
}, c);
const seguir = () => page.evaluate(() => {
  const t = setInterval(() => {
    const { fijar } = window.encuadre, m = fijar.mostrado;
    if (fijar.entrado) { clearInterval(t); return; }
    const dx = m.x + m.w / 2 - 0.5, dy = m.y + m.h / 2 - 0.5, l = Math.hypot(dx, dy) || 1, v = Math.min(0.25, l * 2) * 0.033, W = cam.w / lente.zoom;
    cam.cx += (dx / l) * v * W; cam.cy += (dy / l) * v * W;
  }, 33);
});
const conLente = () => page.waitForFunction(() => { const e = window.encuadre; return e.fijar.entrado && !document.querySelector('#congelado:not([hidden])') && e.optico.actual > 0.9; }, null, { timeout: 9000 });

test('abre la cámara que junta todas las lentes, en 0,5×', async () => {
  assert.equal(await page.evaluate(() => lente.camara), 'triple');
  assert.equal(await page.evaluate(() => window.encuadre.optico.actual), 0.5);
  assert.match(await page.textContent('#zooms [aria-pressed=true]'), /0,5×/);
});

test('✦ propone un cuadro chico y, al apuntarle, el zoom lo hace la lente y no el recorte', async () => {
  await page.click('#botonEscanear');
  await page.waitForFunction(() => window.encuadre.fijar.fase === 'fijado', null, { timeout: 15000 });
  const objetivo = await page.evaluate(() => ({ ...window.encuadre.fijar.objetivo }));
  assert.ok(objetivo.w <= 0.5, `cuadro de ${objetivo.w}`);
  const meta = await enMundo(objetivo);
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => window.encuadre.optico.actual), 0.5, 'mientras se apunta no cambia nada');
  await seguir();
  await conLente();
  const { optico, vista } = await page.evaluate(() => ({ optico: window.encuadre.optico.actual, vista: window.encuadre.vista }));
  assert.ok(Math.abs(optico * objetivo.w - 0.5) < 0.03, `lente en ${optico} para un cuadro de ${objetivo.w}`);
  assert.ok(vista.w > 0.97, `quedó recorte digital: ${vista.w}`);
  const fin = await enMundo();
  assert.ok(Math.hypot(fin.cx - meta.cx, fin.cy - meta.cy) / meta.w < 0.2 && Math.abs(fin.w / meta.w - 1) < 0.05, `quería ${JSON.stringify(meta)}, quedó ${JSON.stringify(fin)}`);
  assert.deepEqual(errores, []);
});

test('✕ vuelve a 0,5× y "Otra" vuelve a mirar abierto antes de proponer', async () => {
  if (await page.isVisible('#botonOtra')) {
    await page.click('#botonOtra');
    await page.waitForFunction(() => window.encuadre.fijar.fase === 'fijado' && window.encuadre.optico.actual === 0.5 && !window.encuadre.fijar.entrado, null, { timeout: 15000 });
  }
  await page.click('#botonEscanear');
  await page.waitForFunction(() => window.encuadre.fijar.fase === 'libre' && window.encuadre.optico.actual === 0.5 && window.encuadre.vista.w > 0.99, null, { timeout: 5000 });
  assert.deepEqual(errores, []);
});

test('sin mover el celular: un toque acerca, y la foto sale con la lente', async () => {
  await page.waitForTimeout(300);
  await page.click('#botonEscanear');
  await page.waitForFunction(() => window.encuadre.fijar.fase === 'fijado', null, { timeout: 15000 });
  await page.waitForTimeout(500);
  await page.click('#botonDisparar'); // sin esperar el zoom
  await page.waitForFunction(() => window.encuadre.fotos.length === 1, null, { timeout: 15000 });
  const { camara, zoom, alta } = await page.evaluate(() => window.encuadre.fotos[0].info);
  assert.ok(alta, 'la foto en alta coincide con lo que se veía');
  assert.ok(camara.optico > 0.9, `salió con la lente en ${camara.optico} (zoom ${zoom})`);
  await page.waitForFunction(() => document.getElementById('visor').open, null, { timeout: 5000 });
  await page.evaluate(() => document.getElementById('visor').close());
  assert.deepEqual(errores, []);
});

test('Personas mira con la principal (1×) y Escena vuelve a 0,5×', async () => {
  await page.click('#modos button:nth-child(2)');
  // La primera entrada a Personas carga el modelo del cuerpo, que frena la página unos segundos.
  await page.waitForFunction(() => window.encuadre.optico.actual === 1, null, { timeout: 15000 });
  await page.click('#modos button:nth-child(1)');
  await page.waitForFunction(() => window.encuadre.optico.actual === 0.5, null, { timeout: 5000 });
  assert.deepEqual(errores, []);
});

test('tocando rápido, gana el último modo elegido aunque haya un cambio de lente en camino', async () => {
  for (const [ultimo, lente] of [[2, 1], [1, 0.5]]) {
    await page.evaluate((u) => { const b = (n) => document.querySelector(`#modos button:nth-child(${n})`); for (const n of [3 - u, u, 3 - u, u]) b(n).click(); }, ultimo);
    await page.waitForFunction((z) => window.encuadre.optico.actual === z && !window.encuadre.vistaMeta, lente, { timeout: 10000 });
    await page.waitForTimeout(1500); // y ahí se queda: ningún pedido viejo llega después
    assert.equal(await page.evaluate(() => window.encuadre.optico.actual), lente);
  }
  assert.deepEqual(errores, []);
});
