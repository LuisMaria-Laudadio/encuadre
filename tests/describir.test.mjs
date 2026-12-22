// Tests de las descripciones del sujeto y los consejos creativos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nombreColor, describir, coloresDominantes } from '../js/describir.js';

const W = 40, H = 50;
function imagen(fondoArriba, fondoAbajo, rect, colorRect, yh = 0.5) {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = y < yh * H ? fondoArriba : fondoAbajo;
    if (x >= rect.x * W && x < (rect.x + rect.w) * W && y >= rect.y * H && y < (rect.y + rect.h) * H) c = colorRect;
    const i = (y * W + x) * 4; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
  }
  return px;
}

test('nombres de colores', () => {
  assert.equal(nombreColor([200, 40, 40]).masc, 'rojo');
  assert.equal(nombreColor([240, 150, 70]).masc, 'anaranjado');
  assert.equal(nombreColor([235, 180, 195]).masc, 'rosado');
  assert.equal(nombreColor([60, 130, 220]).masc, 'azul');
  assert.equal(nombreColor([70, 150, 70]).masc, 'verde');
  assert.equal(nombreColor([20, 20, 22]).masc, 'negro');
});

test('una silueta oscura contra un cielo claro', () => {
  const caja = { x: 0.3, y: 0.4, w: 0.2, h: 0.2 };
  const d = describir(imagen([235, 180, 195], [200, 150, 160], caja, [20, 15, 15]), W, H, { sujeto: { caja }, horizonte: { y: 0.5 } });
  assert.equal(d.texto, 'silueta a contraluz');
  assert.match(d.consejo, /cielo rosado/);
});

test('luz cálida contra un cielo azul: cálido contra frío', () => {
  const caja = { x: 0.6, y: 0.55, w: 0.2, h: 0.15 };
  const d = describir(imagen([90, 140, 210], [60, 60, 70], caja, [250, 160, 60]), W, H, { sujeto: { caja }, horizonte: { y: 0.5 } });
  assert.equal(d.texto, 'luz naranja');
  assert.match(d.consejo, /contra el cielo azul.*cálido contra frío/);
});

test('con nombre del detector y estilo minimalista', () => {
  const caja = { x: 0.4, y: 0.6, w: 0.1, h: 0.08 };
  const d = describir(imagen([200, 205, 210], [190, 195, 200], caja, [120, 110, 100]), W, H, { sujeto: { caja, nombre: 'barco' }, estilo: 'minimalista' });
  assert.match(d.texto, /^barco/);
  assert.match(d.consejo, /aire alrededor/);
});

test('sujeto chico en el cuadro fijado: no pide cerrar más (contradice el Listo)', () => {
  const caja = { x: 0.45, y: 0.55, w: 0.08, h: 0.06 };
  const img = imagen([90, 140, 210], [60, 60, 70], caja, [250, 160, 60]);
  const d = describir(img, W, H, { sujeto: { caja }, horizonte: { y: 0.5 }, cuadro: { x: 0, y: 0, w: 1, h: 1 } });
  assert.doesNotMatch(d.consejo, /cerrá más/);
  assert.equal(d.consejo, 'Dejá aire alrededor de la luz cálida: el espacio también cuenta');
  const mini = describir(img, W, H, { sujeto: { caja }, estilo: 'minimalista', cuadro: { x: 0, y: 0, w: 1, h: 1 } });
  assert.match(mini.consejo, /aire alrededor/);
});

// Un faro de franjas rojas y blancas: el promedio da rosado, pero no hay nada rosa.
function faro() {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = y < 25 ? [190, 215, 240] : [40, 80, 120];
    if (x >= 2 && x < 8 && y >= 8 && y < 26) c = Math.floor(y / 3) % 2 ? [200, 40, 40] : [240, 240, 235];
    const i = (y * W + x) * 4; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
  }
  return px;
}
const cajaFaro = { x: 0.05, y: 0.16, w: 0.15, h: 0.36 };

test('faro rojo y blanco: nombra los colores que hay, no el promedio rosado', () => {
  assert.deepEqual(coloresDominantes(faro(), W, H, cajaFaro).map((c) => c.masc), ['rojo', 'blanco']);
  const d = describir(faro(), W, H, { sujeto: { caja: cajaFaro }, horizonte: { y: 0.5 }, cuadro: { x: 0, y: 0, w: 1, h: 1 } });
  assert.doesNotMatch(d.texto, /rosad/);
  assert.equal(d.texto, 'detalles rojos y blancos');
});

test('con el sujeto fuera del cuadro fijado no se describe nada', () => {
  assert.equal(describir(faro(), W, H, { sujeto: { caja: cajaFaro }, horizonte: { y: 0.5 }, cuadro: { x: 0.4, y: 0, w: 0.6, h: 0.6 } }), null);
});

test('conjuga en plural: "los detalles manden"', () => {
  const caja = { x: 0.4, y: 0.4, w: 0.2, h: 0.2 };
  const d = describir(imagen([120, 120, 120], [120, 120, 120], caja, [125, 128, 120]), W, H, { sujeto: { caja } });
  assert.match(d.consejo, /^Dejá que los detalles manden en la foto$/);
});
