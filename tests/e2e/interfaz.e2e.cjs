// La interfaz del visor: el filtro sugerido no tapa la presentación, "✦ Otra"
// no repite, los gestos no se pisan, y los botones se pueden tocar y leer.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { servir, recursos, lanzar, vigilar, esperarIA, contarIA, fase, zoom, MOVIL } = require('./ayuda.cjs');

let srv, browser, page, errores, rec, cdp;

before(async () => {
  rec = recursos();
  srv = await servir();
  browser = await lanzar();
  page = await (await browser.newContext({ ...MOVIL, hasTouch: true, isMobile: true })).newPage();
  errores = vigilar(page);
  cdp = await page.context().newCDPSession(page);
  await page.goto(srv.url);
  await esperarIA(page);
  await contarIA(page);
});

after(async () => {
  await browser?.close();
  await srv?.cerrar();
});

async function abrirFoto(ruta) {
  await page.evaluate(() => { window.fuenteAnterior = document.querySelector('#vivo img'); document.getElementById('archivoFoto').value = ''; });
  await page.setInputFiles('#archivoFoto', ruta);
  await page.waitForFunction(() => {
    const img = document.querySelector('#vivo img');
    return img && img !== window.fuenteAnterior && img.naturalWidth > 0 && window.encuadre.fijar.fase === 'libre';
  }, null, { timeout: 10000 });
}
const buscar = async () => {
  await page.tap('#botonEscanear');
  await page.waitForFunction(() => window.encuadre.fijar.fase === 'fijado', null, { timeout: 15000 });
};
const objetivo = () => page.evaluate(() => ({ ...window.encuadre.fijar.objetivo }));
const adentro = () => page.waitForFunction(() => {
  const e = window.encuadre, o = e.fijar.objetivo;
  return e.fijar.entrado && o && Math.abs(e.vista.w - o.w) < 0.002 && Math.abs(e.vista.x - o.x) < 0.002;
}, null, { timeout: 8000 });
const iou = (a, b) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  const i = Math.max(0, w) * Math.max(0, h);
  return i / (a.w * a.h + b.w * b.h - i);
};
// Dedos de verdad (CDP): cada paso es la lista de dedos apoyados.
const dedos = (type, puntos) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: puntos.map(([x, y], id) => ({ x, y, id })) });
async function pellizco(desde, hasta, pasos = 8) {
  const cx = 195, cy = 300;
  const p = (a) => [[cx - a / 2, cy], [cx + a / 2, cy]];
  await dedos('touchStart', p(desde));
  for (let i = 1; i <= pasos; i++) await dedos('touchMove', p(desde + ((hasta - desde) * i) / pasos));
  await dedos('touchEnd', []);
}
const esperarZoom = (z) => page.waitForFunction((q) => Math.abs(1 / window.encuadre.vista.w - q) < 0.02, z, { timeout: 5000 });

test('el filtro sugerido espera a que termine la presentación, y se prueba y se quita con un toque', async () => {
  await abrirFoto(rec.atardecer);
  const arriba = await page.evaluate(() => document.getElementById('cuadro').getBoundingClientRect().top);
  // Se anota en cada cuadro si algo se superpone con la presentación.
  await page.evaluate(() => {
    window.encimado = 0; window.presentado = 0;
    const paso = () => {
      const f = window.encuadre.fijar;
      if (f.fase === 'fijado' && !f.entrado) { window.presentado++; if (!document.getElementById('chipFiltro').hidden || !document.getElementById('tipPose').hidden) window.encimado++; }
      if (!f.entrado) requestAnimationFrame(paso);
    };
    window.encuadre.fijar.entrado = false; paso();
  });
  await buscar();
  await adentro();
  await page.waitForSelector('#chipFiltro:not([hidden])', { timeout: 3000 });
  assert.ok(await page.evaluate(() => window.presentado) > 5, 'no se vio la presentación');
  assert.equal(await page.evaluate(() => window.encimado), 0, 'el filtro tapó la presentación');
  assert.match(await page.textContent('#chipFiltro'), /Probar/);
  await page.tap('#chipFiltro');
  assert.notEqual(await page.evaluate(() => window.encuadre.estado.presetId), 'natural');
  await page.waitForFunction(() => /Quitar/.test(document.getElementById('chipFiltro').textContent));
  await page.tap('#chipFiltro');
  assert.equal(await page.evaluate(() => window.encuadre.estado.presetId), 'natural');
  // Un consejo de dos renglones no corre el visor.
  assert.equal(await page.evaluate(() => document.getElementById('cuadro').getBoundingClientRect().top), arriba, 'el visor se movió');
  assert.match(await page.textContent('#pildora'), /^Paisaje/);
  assert.match(await page.textContent('#consejo'), /Paisaje/, 'el lector de pantalla también lo dice');
  assert.deepEqual(errores, []);
});

test('"✦ Otra" muestra otro cuadro de la misma escena sin volver a buscar', async () => {
  const antes = await objetivo(), cuenta = await page.evaluate(() => window.cuentaIA.objetos);
  assert.match(await page.getAttribute('#botonOtra', 'aria-label'), /1 de [23]/);
  await page.tap('#botonOtra');
  await page.waitForFunction((x) => window.encuadre.fijar.fase === 'fijado' && window.encuadre.escena.opcion === x, 1);
  await adentro();
  const otra = await objetivo();
  assert.ok(iou(antes, otra) < 0.65, `repite el cuadro: ${JSON.stringify([antes, otra])}`);
  assert.equal(await page.evaluate(() => window.cuentaIA.objetos), cuenta, 'no hacía falta buscar de nuevo');
  assert.match(await page.textContent('#pildora'), /·/, 'la variante dice en qué se diferencia');
  // Da toda la vuelta y vuelve a la primera.
  const n = await page.evaluate(() => window.encuadre.escena.opciones.length);
  for (let i = 1; i < n; i++) { await page.tap('#botonOtra'); await page.waitForFunction(() => window.encuadre.fijar.fase === 'fijado'); await adentro(); }
  assert.ok(iou(antes, await objetivo()) > 0.8, 'no volvió a la primera');
  assert.deepEqual(errores, []);
});

test('✕ y ✦ otra vez en la misma escena: no repite la primera', async () => {
  await abrirFoto(rec.atardecer);
  await buscar();
  const primera = await objetivo();
  await page.tap('#botonEscanear');
  await page.waitForSelector('#botonOtra', { state: 'hidden', timeout: 1000 }); // suelto no hay "Otra"
  await page.waitForTimeout(300);
  await buscar();
  assert.ok(iou(primera, await objetivo()) < 0.65, 'repitió el primer encuadre');
  await page.tap('#botonEscanear');
  // Otra foto: empieza de nuevo por la mejor.
  await abrirFoto(rec.lago);
  await buscar();
  assert.equal(await page.evaluate(() => window.encuadre.escena.opcion), 0);
  await page.tap('#botonEscanear');
  assert.deepEqual(errores, []);
});

test('sin sujeto: ofrece buscar de nuevo, sin "Otra" ni filtro', async () => {
  await abrirFoto(rec.borde_apaisado);
  await buscar();
  await page.waitForSelector('#botonOtra.de-nuevo:not([hidden])');
  assert.equal(await page.isVisible('#chipFiltro'), false);
  await page.tap('#botonOtra');
  await page.waitForFunction(() => window.encuadre.fijar.fase === 'escaneando', null, { timeout: 2000 });
  await page.waitForFunction(() => window.encuadre.fijar.fase === 'fijado', null, { timeout: 15000 });
  await page.tap('#botonEscanear');
  assert.deepEqual(errores, []);
});

test('pellizco: zoom continuo con tope, y con un cuadro fijado lo suelta sin saltar', async () => {
  await abrirFoto(rec.atardecer);
  await pellizco(100, 160);
  await esperarZoom(1.6);
  assert.match(await page.textContent('#zooms [aria-pressed=true]'), /1,6×/);
  await pellizco(300, 60);
  await esperarZoom(1);
  await buscar();
  await adentro();
  const z = await zoom(page);
  await pellizco(200, 190);
  assert.equal(await fase(page), 'libre', 'la mano manda');
  assert.ok(Math.abs((await zoom(page)) - z * 0.95) < 0.05, 'el zoom saltó al soltar el cuadro');
  await page.waitForSelector('#botonOtra', { state: 'hidden', timeout: 1000 });
  await pellizco(300, 60);
  await esperarZoom(1);
  assert.equal(await page.evaluate(() => visualViewport.scale), 1, 'se agrandó la página');
  assert.deepEqual(errores, []);
});

test('doble toque: 2× y de vuelta; durante la presentación un toque acerca y no sale', async () => {
  const doble = async () => { await page.touchscreen.tap(195, 300); await page.touchscreen.tap(195, 300); };
  await doble(); await esperarZoom(2);
  await doble(); await esperarZoom(1);
  await buscar();
  assert.equal(await page.evaluate(() => window.encuadre.fijar.entrado), false);
  await doble(); // el apurado que toca dos veces
  await page.waitForFunction(() => window.encuadre.fijar.entrado, null, { timeout: 700 });
  await adentro();
  assert.equal(await fase(page), 'fijado', 'el segundo toque no tiene que soltarlo');
  await page.waitForTimeout(400);
  await doble(); // ya acercada: sale
  assert.equal(await fase(page), 'libre');
  await esperarZoom(1);
  assert.deepEqual(errores, []);
});

test('los botones de la cámara tienen nombre y se tocan en 44 px', async () => {
  await buscar(); await adentro();
  await page.tap('#botonPanel');
  // El visor se achica para hacerle lugar al panel: se mide cuando terminó.
  await page.waitForFunction(() => document.getElementById('cuadro').getBoundingClientRect().bottom <= document.getElementById('consejo').getBoundingClientRect().top + 1);
  const malos = await page.evaluate(() => {
    const r = [];
    for (const b of document.querySelectorAll('#camara button')) {
      const c = b.getBoundingClientRect();
      if (!c.width || c.right > innerWidth || c.left < 0) continue;
      const nombre = (b.getAttribute('aria-label') || b.textContent).trim();
      if (!nombre || nombre === '✕') r.push(`sin nombre: ${b.id || b.outerHTML.slice(0, 60)}`);
      const x = c.left + c.width / 2, y = c.top + c.height / 2;
      const toca = (dx, dy) => { const e = document.elementFromPoint(x + dx, y + dy); return !!e && b.contains(e); };
      // Los de zoom van pegados, como en iOS (paso de 38 px, y el activo es un poco más grande).
      const ancho = b.closest('#zooms') ? 15 : 21.5;
      for (const [dx, dy] of [[0, -21.5], [0, 21.5], [-ancho, 0], [ancho, 0]]) if (!toca(dx, dy)) r.push(`${nombre}: no llega a ${dx},${dy}`);
    }
    return r;
  });
  assert.deepEqual(malos, []);
  await page.tap('#botonPanel');
  await page.tap('#botonEscanear');
  assert.deepEqual(errores, []);
});

test('con movimiento reducido, ✦ llega al cuadro sin zoom animado', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => window.encuadre.vista.w > 0.999);
  await buscar();
  const intermedios = await page.evaluate(() => new Promise((ok) => {
    const e = window.encuadre, vistos = new Set(); const t0 = performance.now();
    const paso = () => { vistos.add(e.vista.w.toFixed(3)); if (e.fijar.entrado && performance.now() - t0 > 2600) ok([...vistos]); else requestAnimationFrame(paso); };
    paso();
  }));
  assert.ok(intermedios.length <= 2, `zoom animado: ${intermedios}`);
  await page.emulateMedia({ reducedMotion: null });
  await page.tap('#botonEscanear');
  assert.deepEqual(errores, []);
});

test('permiso negado: dice cómo arreglarlo y deja probar de nuevo', async () => {
  const p = await (await browser.newContext(MOVIL)).newPage();
  await p.goto(srv.url);
  await p.waitForFunction(() => window.encuadre);
  await p.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); }; });
  await p.click('#abrirCamara');
  await p.waitForSelector('#estadoCarga.error');
  assert.match(await p.textContent('#estadoCarga'), /permiso.*Permitir/);
  assert.equal(await p.textContent('#abrirCamara'), 'Probar de nuevo');
  // Si la IA termina de cargar después, no tapa el aviso.
  await esperarIA(p);
  assert.match(await p.textContent('#estadoCarga'), /permiso/);
  await p.context().close();
});

test('sacar la foto mientras se muestra la toma guarda la toma, no la vista entera', async () => {
  await buscar();
  const meta = await page.evaluate(() => { const { fijar } = window.encuadre; return { w: fijar.objetivo.w, entrado: fijar.entrado }; });
  assert.ok(meta.w < 0.95 && !meta.entrado, `hacía falta una toma con zoom en presentación: ${JSON.stringify(meta)}`);
  await page.tap('#botonDisparar');
  await page.waitForFunction(() => document.getElementById('visor').open, null, { timeout: 15000 });
  const zoom = await page.evaluate(() => window.encuadre.fotos[0].info.zoom);
  assert.ok(Math.abs(zoom - 1 / meta.w) < 0.02, `zoom de la foto ${zoom}, de la toma ${1 / meta.w}`);
});
