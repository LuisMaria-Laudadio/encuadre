// Tests del seguimiento de movimiento (encuadre fijado que sigue a la escena).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearRastreador } from '../js/rastreo.js';

const W = 96, H = 128;
const escena = (x, y) => 128 + 60 * Math.sin(x * 0.13) * Math.cos(y * 0.09) + 40 * Math.sin((x + y) * 0.05);
function cuadro(ox, oy, brillo = 0) {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = escena(x + ox, y + oy) + brillo, i = (y * W + x) * 4;
    px[i] = px[i + 1] = px[i + 2] = v; px[i + 3] = 255;
  }
  return px;
}

test('sigue el movimiento de la cámara con precisión de fracción de píxel', () => {
  const r = crearRastreador();
  let cx = 0, cy = 0;
  r.actualizar(cuadro(0, 0), W, H);
  for (const [dx, dy] of [[2.5, 0], [3, 1], [-4, 2], [0, -6], [7, 3]]) {
    cx += dx; cy += dy;
    const t = r.actualizar(cuadro(cx, cy), W, H);
    // La cámara va a la derecha → el contenido se corre a la izquierda.
    assert.ok(Math.abs(t.x * W + cx) < 0.3, `x: ${(t.x * W).toFixed(2)} vs ${-cx}`);
    assert.ok(Math.abs(t.y * H + cy) < 0.3, `y: ${(t.y * H).toFixed(2)} vs ${-cy}`);
  }
});

test('un cambio de exposición no se toma como movimiento', () => {
  const r = crearRastreador();
  r.actualizar(cuadro(10, 10), W, H);
  const t = r.actualizar(cuadro(10, 10, 25), W, H);
  assert.ok(Math.abs(t.x) < 0.005 && Math.abs(t.y) < 0.005, JSON.stringify(t));
});

test('una imagen lisa no mueve el objetivo', () => {
  const r = crearRastreador();
  const liso = new Uint8ClampedArray(W * H * 4).fill(120);
  r.actualizar(liso, W, H);
  const t = r.actualizar(liso, W, H);
  assert.deepEqual(t, { x: 0, y: 0 });
});
