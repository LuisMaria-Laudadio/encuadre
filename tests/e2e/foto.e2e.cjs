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
  assert.equal(await page.getAttribute('#botonEscanear', 'aria-label'), 'Buscar la mejor foto');
  assert.ok((await zoom(page)) < 1.01, 'sin ✦ no hay zoom');
  assert.deepEqual(errores, []);
});

// Fotos chicas (el campo mide 540 px): el zoom solo vale si mejora mucho, así
// que el árbol y el faro del borde pueden quedar en 1×.
const CON_ZOOM = new Set(['atardecer', 'lago']);
for (const escena of ['atardecer', 'lago', 'arbol', 'borde']) {
  test(`${escena}: tocar ✦ fija la mejor foto${CON_ZOOM.has(escena) ? ' con zoom' : ''}`, async () => {
    await abrirFoto(rec[escena]);
    await page.evaluate(() => { window.cuentaIA.analisis = 0; window.cuentaIA.objetos = 0; });
    await page.click('#botonEscanear');
    await page.waitForFunction(() => window.encuadre.fijar.fase === 'fijado', null, { timeout: 15000 });
    // La vista se anima hacia el cuadro elegido.
    if (CON_ZOOM.has(escena)) await page.waitForFunction(() => 1 / window.encuadre.vista.w > 1.05, null, { timeout: 5000 });
    const cuenta = await page.evaluate(() => window.cuentaIA);
    assert.equal(cuenta.analisis, 1, 'una sola búsqueda por toque');
    assert.equal(cuenta.objetos, 1, 'una sola detección de objetos por toque');
    assert.equal(await page.getAttribute('#botonEscanear', 'class'), 'mejorar activo');
    const caja = await page.evaluate(() => window.encuadre.fijar.objetivo);
    assert.ok(caja && caja.w > 0 && caja.w <= 1, `cuadro fijado razonable: ${JSON.stringify(caja)}`);
    if (CON_ZOOM.has(escena)) assert.ok((await zoom(page)) > 1.05);
    assert.notEqual(await page.textContent('#textoConsejo'), '');
    if (escena === 'borde') {
      // El faro (x de 0,043 a 0,137 de la foto, que es 3:4 como la vista) no se corta.
      assert.ok(caja.x <= 0.043 && caja.x + caja.w >= 0.137, `el cuadro corta al faro del borde: ${JSON.stringify(caja)}`);
      // Faro rojo y blanco: el color promedio es rosado, pero no hay nada rosa.
      const pildora = await page.textContent('#pildora');
      assert.doesNotMatch(pildora, /rosad/i, pildora);
      // Si dice "Listo", no puede pedir a la vez que se cierre más el cuadro.
      const consejo = await page.textContent('#textoConsejo');
      assert.doesNotMatch(consejo, /cerrá más/, consejo);
    }
    assert.deepEqual(errores, []);
  });
}

test('borde apaisado: con el faro fuera del campo no inventa un sujeto ni hace zoom al vacío', async () => {
  // Foto 4:3 con el faro al 7 % del borde: el campo 3:4 lo deja afuera y
  // adentro solo quedan cielo y mar.
  await abrirFoto(rec.borde_apaisado);
  await page.click('#botonEscanear');
  await page.waitForFunction(() => window.encuadre.fijar.fase === 'fijado', null, { timeout: 15000 });
  const caja = await page.evaluate(() => window.encuadre.fijar.objetivo);
  assert.ok(caja.w > 0.95, `zoom a un cuadro vacío: ${JSON.stringify(caja)}`);
  assert.ok((await zoom(page)) < 1.05);
  const pildora = await page.textContent('#pildora');
  assert.doesNotMatch(pildora, /silueta|Listo/i, `describe algo que no está: ${pildora}`);
  assert.match(await page.textContent('#textoConsejo'), /No veo un sujeto claro/);
  const puntaje = Number(await page.textContent('#puntaje'));
  assert.ok(!(puntaje > 30), `un cuadro vacío no puede puntuar alto: ${puntaje}`);
  assert.deepEqual(errores, []);
});

test('si el detector se cuelga, ✦ igual fija un cuadro (con plazo)', async () => {
  await abrirFoto(rec.atardecer);
  await page.evaluate(() => {
    const d = window.encuadre.detectores.objetos;
    window.detectarOriginal = d.detectar;
    d.detectar = () => new Promise(() => {}); // nunca contesta
  });
  try {
    await page.click('#botonEscanear');
    await page.waitForFunction(() => window.encuadre.fijar.fase === 'fijado', null, { timeout: 6000 });
  } finally {
    await page.evaluate(() => { window.encuadre.detectores.objetos.detectar = window.detectarOriginal; });
  }
  assert.deepEqual(errores, []);
});

// Foto de la NASA, de dominio público (la astronauta Eileen Collins).
test('retrato: encuentra la cara de verdad y el cuadro la deja entera, con los ojos arriba', async () => {
  await abrirFoto(require('node:path').join(__dirname, 'recursos', 'retrato.jpg'));
  await page.click('#botonEscanear');
  await page.waitForFunction(() => window.encuadre.fijar.fase === 'fijado', null, { timeout: 15000 });
  const r = await page.evaluate(() => {
    const { escena, fijar } = window.encuadre, o = escena.objetos.find((x) => x.cara);
    return { cara: o && o.cara, tipo: fijar.tipo, caja: { ...fijar.objetivo } };
  });
  assert.ok(r.cara && r.cara.score > 0.7, 'no encontró la cara');
  assert.equal(r.tipo, 'persona');
  const { cara: f, caja: c } = r;
  assert.ok(f.x >= c.x && f.y >= c.y && f.x + f.w <= c.x + c.w && f.y + f.h <= c.y + c.h, JSON.stringify(r));
  const v = (f.ojos[1] - c.y) / c.h;
  assert.ok(v > 0.2 && v < 0.5, `ojos en ${v}`);
  assert.ok(c.w <= 0.81, `foco de ${c.w}`);
  assert.deepEqual(errores, []);
});

test('si los pesos de la red del gusto no cargan, ✦ busca igual con las reglas', async () => {
  srv.parches['/js/gusto_pesos.js'] = () => 'throw new Error("roto")';
  const ctx = await browser.newContext({ ...MOVIL, serviceWorkers: 'block' }), otra = await ctx.newPage(), fallas = vigilar(otra);
  try {
    await otra.goto(srv.url);
    await esperarIA(otra);
    await otra.setInputFiles('input[type=file]', rec.atardecer);
    await otra.click('#botonEscanear');
    await otra.waitForFunction(() => window.encuadre.fijar.fase === 'fijado', null, { timeout: 20000 });
    assert.ok(await otra.evaluate(() => window.encuadre.analista.enWorker), 'el Worker sigue vivo');
    assert.deepEqual(fallas, []);
  } finally { delete srv.parches['/js/gusto_pesos.js']; await ctx.close(); }
});
