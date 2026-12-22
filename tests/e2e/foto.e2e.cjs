// Con una foto: la IA no trabaja hasta tocar ✦; al tocarlo fija la mejor foto
// con zoom, en cada uno de los paisajes de prueba.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { servir, recursos, lanzar, vigilar, esperarIA, contarIA, fase, zoom, MOVIL } = require('./ayuda.cjs');

let srv, browser, page, errores, rec;

before(async () => {
  rec = recursos();
  srv = await servir();
  browser = await lanzar();
  page = await (await browser.newContext(MOVIL)).newPage();
  errores = vigilar(page);
  await page.goto(srv.url);
  await esperarIA(page);
  await contarIA(page);
});

after(async () => {
  await browser?.close();
  await srv?.cerrar();
});

// Carga una foto como fuente y espera a que reemplace a la anterior.
async function abrirFoto(ruta) {
  await page.evaluate(() => {
    window.fuenteAnterior = document.querySelector('#vivo img, #vivo video');
    document.getElementById('archivoFoto').value = ''; // así elegir el mismo archivo también cuenta
  });
  await page.setInputFiles('#archivoFoto', ruta);
  await page.waitForFunction(() => {
    const img = document.querySelector('#vivo img');
    return !document.getElementById('camara').hidden && img && img !== window.fuenteAnterior && img.naturalWidth > 0 && window.encuadre.fijar.fase === 'libre';
  }, null, { timeout: 10000 });
}

test('con una foto cargada, la IA no corre antes de tocar ✦', async () => {
  await abrirFoto(rec.atardecer);
  // Unos cuantos cuadros de animación: tiempo de sobra para que un análisis automático arranque.
  await page.evaluate(() => new Promise((listo) => { let n = 0; const f = () => (++n >= 60 ? listo() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
  const cuenta = await page.evaluate(() => window.cuentaIA);
  assert.deepEqual(cuenta, { analisis: 0, objetos: 0 }, 'la IA corrió sin tocar ✦');
  assert.equal(await fase(page), 'libre');
  assert.equal(await page.textContent('#botonEscanear'), '✦ Mejor foto');
  assert.ok((await zoom(page)) < 1.01, 'sin ✦ no hay zoom');
  assert.deepEqual(errores, []);
});

for (const escena of ['atardecer', 'lago', 'arbol', 'borde']) {
  test(`${escena}: tocar ✦ fija la mejor foto con zoom`, async () => {
    await abrirFoto(rec[escena]);
    await page.evaluate(() => { window.cuentaIA.analisis = 0; window.cuentaIA.objetos = 0; });
    await page.click('#botonEscanear');
    await page.waitForFunction(() => window.encuadre.fijar.fase === 'fijado', null, { timeout: 15000 });
    // La vista se anima hacia el cuadro elegido.
    await page.waitForFunction(() => 1 / window.encuadre.vista.w > 1.05, null, { timeout: 5000 });
    const cuenta = await page.evaluate(() => window.cuentaIA);
    assert.equal(cuenta.analisis, 1, 'una sola búsqueda por toque');
    assert.equal(cuenta.objetos, 1, 'una sola detección de objetos por toque');
    assert.equal(await page.textContent('#botonEscanear'), '✕');
    const caja = await page.evaluate(() => window.encuadre.fijar.objetivo);
    assert.ok(caja && caja.w > 0 && caja.w < 1, `cuadro fijado razonable: ${JSON.stringify(caja)}`);
    assert.ok((await zoom(page)) > 1.05);
    assert.notEqual(await page.textContent('#textoConsejo'), '');
    if (escena === 'borde') {
      // El faro (x de 0,043 a 0,137 de la foto, que es 3:4 como la vista) no se corta.
      assert.ok(caja.x <= 0.043 && caja.x + caja.w >= 0.137, `el cuadro corta al faro del borde: ${JSON.stringify(caja)}`);
    }
    assert.deepEqual(errores, []);
  });
}
