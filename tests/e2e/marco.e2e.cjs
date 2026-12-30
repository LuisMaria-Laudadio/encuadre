// El marco dice con qué se sacó la foto: teléfono (corregible) y lente.
// CAPTURAS=<carpeta> guarda cómo se ve.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { servir, recursos, lanzar, vigilar, esperarIA, MOVIL } = require('./ayuda.cjs');

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
let srv, browser, page, errores;

before(async () => {
  srv = await servir();
  browser = await lanzar({ video: recursos().paneo });
  // Un iPhone 13 Pro: su pantalla y los nombres de sus cámaras.
  page = await (await browser.newContext({ ...MOVIL, viewport: { width: 390, height: 763 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 3, userAgent: UA, permissions: ['camera'] })).newPage();
  errores = vigilar(page);
  await page.addInitScript(() => {
    navigator.mediaDevices.enumerateDevices = async () => ['Cámara trasera', 'Cámara trasera con teleobjetivo', 'Cámara trasera ultra gran angular'].map((label) => ({ kind: 'videoinput', label }));
    // Lo que se escribe en los lienzos, para leer el texto del marco.
    window.escrito = [];
    const f = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (t, ...r) { window.escrito.push(t); return f.call(this, t, ...r); };
  });
  await page.goto(srv.url);
  await esperarIA(page);
});
after(async () => { await browser?.close(); await srv?.cerrar(); });

const revelada = (antes) => page.waitForFunction((a) => {
  const f = window.encuadre.fotos[0], img = document.getElementById('visorImagen');
  return !document.getElementById('visorNota').textContent && f.url && f.url !== a && img.getAttribute('src') === f.url && img.complete;
}, antes, { timeout: 15000 });
const url = () => page.evaluate(() => window.encuadre.fotos[0].url);
const captura = (n) => process.env.CAPTURAS && page.screenshot({ path: path.join(process.env.CAPTURAS, n + '.png') });

test('papel dice "Shot on iPhone 13 Pro" y la cámara', async () => {
  await page.click('#abrirCamara');
  await page.waitForFunction(() => { const v = document.querySelector('#vivo video'); return v && v.readyState >= 2 && v.videoWidth > 0; }, null, { timeout: 15000 });
  await page.click('#botonDisparar');
  await page.waitForFunction(() => window.encuadre.fotos.length === 1 && window.encuadre.fotos[0].url, null, { timeout: 15000 });
  await page.click('#botonGaleria');
  await page.click('[data-pestana="marcos"]');
  assert.equal(await page.locator('#visorTelefono').count(), 0, 'sin marco no hace falta elegir teléfono');
  for (const m of ['negro', 'papel']) {
    const antes = await url();
    await page.evaluate(() => { window.escrito = []; });
    await page.click(`[data-marco="${m}"]`);
    await revelada(antes);
    const t = (await page.evaluate(() => window.escrito)).join('|');
    assert.match(t, /Shot on \|iPhone 13 Pro\|Cámara principal {2}26 mm {2}ƒ\/1,5/);
    await captura('marco_' + m);
  }
  assert.equal(await page.inputValue('#visorTelefono'), 'iPhone 13 Pro');
  assert.deepEqual(errores, []);
});

test('si el teléfono no es ese, se corrige y queda guardado', async () => {
  const antes = await url();
  await page.evaluate(() => { window.escrito = []; });
  await page.selectOption('#visorTelefono', 'iPhone 12 Pro');
  await revelada(antes);
  assert.ok((await page.evaluate(() => window.escrito)).includes('iPhone 12 Pro'));
  assert.equal(await page.inputValue('#visorTelefono'), 'iPhone 12 Pro');
  assert.equal(await page.evaluate(() => localStorage.getItem('encuadre.telefono')), 'iPhone 12 Pro');
  assert.deepEqual(errores, []);
});
