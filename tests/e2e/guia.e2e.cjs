// La guía para apuntar, con una cámara simulada que se puede mover: el cuadro
// queda quieto y quien lleva el punto al círculo termina con la toma elegida.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { servir, recursos, lanzar, vigilar, esperarIA, MOVIL } = require('./ayuda.cjs');

let srv, browser, page, errores;
before(async () => {
  srv = await servir();
  browser = await lanzar();
  const ctx = await browser.newContext({ ...MOVIL, serviceWorkers: 'block' });
  page = await ctx.newPage();
  errores = vigilar(page);
  await page.addInitScript((src) => {
    // El mundo es una foto; la cámara ve una ventana 3:4 de ella.
    const cam = window.cam = { x: 0.28, y: 0.02, w: 0.42, h: 0.42 * (4 / 3) * (960 / 720) };
    const img = new Image(), lista = new Promise((r) => { img.onload = r; }); img.src = src;
    const c = document.createElement('canvas'); c.width = 480; c.height = 640;
    const g = c.getContext('2d');
    const pintar = () => { g.fillStyle = '#334'; g.fillRect(0, 0, 480, 640); g.drawImage(img, cam.x * img.width, cam.y * img.height, cam.w * img.width, cam.h * img.height, 0, 0, 480, 640); };
    setInterval(pintar, 33);
    navigator.mediaDevices.getUserMedia = async () => { await lista; pintar(); return c.captureStream(30); };
  }, 'data:image/jpeg;base64,' + fs.readFileSync(recursos().atardecer).toString('base64'));
  await page.goto(srv.url);
  await esperarIA(page);
  await page.click('#abrirCamara');
  await page.waitForFunction(() => { const v = document.querySelector('#vivo video'); return v && v.videoWidth > 0; }, null, { timeout: 15000 });
});
after(async () => { if (browser) await browser.close(); if (srv) await srv.cerrar(); });

// Dónde cae `c` (coordenadas del campo) en el mundo.
const enMundo = (c) => page.evaluate((k) => { const o = k || window.encuadre.vista; return { x: cam.x + o.x * cam.w, y: cam.y + o.y * cam.h, w: o.w * cam.w }; }, c);

// La esquina de arriba a la izquierda del cuadro, leída del lienzo.
const esquina = () => page.evaluate(() => {
  const c = document.getElementById('lienzoCapa'), g = c.getContext('2d'), w = window.encuadre.fijar.objetivo.w;
  const x = Math.round((0.5 - w / 2) * c.width), y = Math.round((0.5 - w / 2) * c.height), l = Math.round(c.width * 0.04);
  const d = g.getImageData(Math.max(0, x - 4), Math.max(0, y + 2), 9, l * 2).data;
  let n = 0, s = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240 && d[i + 3] > 240) { n++; s += i / 4; }
  return { n, s };
});

test('el cuadro no se mueve y espera; llevando el punto al círculo se llega a la toma', async () => {
  await page.click('#botonEscanear');
  await page.waitForFunction(() => window.encuadre.fijar.fase === 'fijado', null, { timeout: 15000 });
  const { objetivo, guia } = await page.evaluate(() => ({ objetivo: { ...window.encuadre.fijar.objetivo }, guia: !!window.encuadre.fijar.guia }));
  assert.ok(guia, `hacía falta una toma a un costado: ${JSON.stringify(objetivo)}`);
  const meta = await enMundo(objetivo);
  await page.waitForFunction(() => /llevá el punto al círculo/.test(document.getElementById('textoConsejo').textContent), null, { timeout: 3000 });
  // Sin mover el celular no pasa nada, por más que tarde (antes entraba solo a los 9 s).
  await page.waitForTimeout(10500);
  assert.deepEqual(await page.evaluate(() => [window.encuadre.fijar.entrado, window.encuadre.vista.w]), [false, 1]);
  const quieto = await esquina(), punto = await page.evaluate(() => window.encuadre.fijar.mostrado.x);
  assert.ok(quieto.n > 40, `no se ve el cuadro: ${JSON.stringify(quieto)}`);
  await page.evaluate(() => { cam.x += 0.02; });
  await page.waitForTimeout(700);
  assert.ok(Math.abs((await page.evaluate(() => window.encuadre.fijar.mostrado.x)) - punto) > 0.02, 'el punto tenía que seguir la escena');
  assert.deepEqual(await esquina(), quieto, 'el cuadro se movió con el celular');
  // Nada tapa ni oscurece la imagen: lejos del cuadro y del punto, la capa es transparente.
  assert.equal(await page.evaluate(() => { const c = document.getElementById('lienzoCapa'), d = c.getContext('2d').getImageData(0, 0, c.width, Math.round(c.height * 0.04)).data; let m = 0; for (let i = 3; i < d.length; i += 4) m = Math.max(m, d[i] && d[i - 1] < 200 ? d[i] : 0); return m; }), 0);
  await page.evaluate(() => {
    const t = setInterval(() => {
      const { fijar } = window.encuadre, m = fijar.mostrado;
      if (fijar.entrado) { clearInterval(t); return; }
      const dx = m.x + m.w / 2 - 0.5, dy = m.y + m.h / 2 - 0.5, l = Math.hypot(dx, dy) || 1, v = Math.min(0.25, l * 2) * 0.033;
      cam.x += (dx / l) * v * cam.w; cam.y += (dy / l) * v * cam.h;
    }, 33);
  });
  await page.waitForFunction(() => window.encuadre.fijar.entrado, null, { timeout: 9000 });
  await page.waitForFunction(() => Math.abs(window.encuadre.vista.w - window.encuadre.fijar.objetivo.w) < 0.002, null, { timeout: 5000 });
  const fin = await enMundo();
  assert.ok(Math.abs(fin.x - meta.x) / meta.w < 0.08 && Math.abs(fin.y - meta.y) / meta.w < 0.12, `quería ${JSON.stringify(meta)}, quedó ${JSON.stringify(fin)}`);
  assert.deepEqual(errores, []);
});

test('después de mover el celular, "Otra" cae sobre la escena y no donde estaba antes', async () => {
  await page.waitForTimeout(300);
  const n = await page.evaluate(() => window.encuadre.escena.opciones.length);
  if (n < 2) return; // en esta escena no hay otra opción
  const corrido = await page.evaluate(() => {
    const { fijar, escena } = window.encuadre;
    window.opcionEsperada = { ...escena.opciones[(escena.opcion + 1) % escena.opciones.length].caja };
    return { x: fijar.corrido.x + fijar.mov.x, y: fijar.corrido.y + fijar.mov.y };
  });
  await page.click('#botonOtra');
  await page.waitForFunction(() => window.encuadre.fijar.fase === 'fijado', null, { timeout: 5000 });
  const { o, e } = await page.evaluate(() => ({ o: window.encuadre.fijar.base, e: window.opcionEsperada }));
  assert.ok(Math.abs(o.x - e.x - corrido.x) < 0.13 && Math.abs(o.y - e.y - corrido.y) < 0.13, JSON.stringify({ o, e, corrido }));
  assert.deepEqual(errores, []);
});

test('quien no quiere mover el celular toca y se acerca igual', async () => {
  await page.click('#botonEscanear');
  await page.evaluate(() => { cam.x = 0.28; cam.y = 0.02; });
  await page.waitForFunction(() => window.encuadre.fijar.fase === 'libre' && window.encuadre.vista.w > 0.99, null, { timeout: 5000 });
  await page.waitForTimeout(200);
  await page.click('#botonEscanear');
  await page.waitForFunction(() => window.encuadre.fijar.guia, null, { timeout: 15000 });
  await page.waitForTimeout(700);
  const caja = await page.locator('#vivo').boundingBox();
  await page.mouse.click(caja.x + caja.width / 2, caja.y + caja.height / 3);
  await page.waitForFunction(() => window.encuadre.fijar.entrado, null, { timeout: 1500 });
  assert.deepEqual(errores, []);
});
