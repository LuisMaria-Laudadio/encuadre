// Tests de la lógica pura (sin navegador): node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POSES, LM, construirPose, compararPose } from '../js/poses.js';
import { analizar, MODOS } from '../js/encuadre.js';
import { PRESETS, aplicarColor, pasosDe, textoFecha } from '../js/presets.js';

const ASPECTO = 3 / 4;

// Arma 33 landmarks "detectados" a partir de una plantilla, ubicando a la
// persona con el tope de la cabeza en 'top', centrada en 'cx' y con 'alto'
// (cabeza a pies) como fracción del alto del cuadro.
function persona(poseId, { cx = 0.5, top = 0.14, alto = 0.75, espejo = false } = {}) {
  const pl = construirPose(POSES.find((p) => p.id === poseId));
  const u = alto / (pl.pies - pl.topeCabeza);
  const a = (q) => ({ x: cx + ((espejo ? -q[0] : q[0]) * u) / ASPECTO, y: top + (q[1] - pl.topeCabeza) * u, v: 0.99 });
  const p = pl.p;
  const pts = Array.from({ length: 33 }, () => ({ x: 0, y: 0, v: 0 }));
  const lado = (n) => (espejo ? (n.endsWith('I') ? n.slice(0, -1) + 'D' : n.slice(0, -1) + 'I') : n);
  for (const n of ['hombroI', 'hombroD', 'codoI', 'codoD', 'munecaI', 'munecaD', 'caderaI', 'caderaD', 'rodillaI', 'rodillaD', 'tobilloI', 'tobilloD']) {
    pts[LM[lado(n)]] = a(p[n]);
  }
  pts[LM.nariz] = a(p.nariz);
  const c = p.centroCabeza, r = pl.radioCabeza;
  pts[LM.ojoI] = a([c[0] + r * 0.4, c[1] - r * 0.15]);
  pts[LM.ojoD] = a([c[0] - r * 0.4, c[1] - r * 0.15]);
  pts[LM.bocaI] = a([c[0] + r * 0.25, c[1] + r * 0.6]);
  pts[LM.bocaD] = a([c[0] - r * 0.25, c[1] + r * 0.6]);
  for (const s of ['I', 'D']) {
    const t = p['tobillo' + s];
    pts[LM['talon' + s]] = a([t[0], t[1] + 0.015]);
    pts[LM['pie' + s]] = a([t[0] + (s === 'I' ? 0.03 : -0.03), t[1] + 0.02]);
  }
  return pts;
}

// Ubica a la persona justo donde la quiere el modo cuerpo entero.
const bienUbicada = () => {
  const m = MODOS.cuerpo;
  const top = (m.arriba[0] + m.arriba[1]) / 2;
  const abajo = (m.abajo[0] + m.abajo[1]) / 2;
  return { top, alto: abajo - top - 0.01 };
};

test('cada pose coincide consigo misma y con su espejo', () => {
  for (const pose of POSES) {
    const directo = compararPose(persona(pose.id), pose, ASPECTO);
    assert.ok(directo.puntaje > 0.97, `${pose.id}: ${directo.puntaje}`);
    const espejo = compararPose(persona(pose.id, { espejo: true }), pose, ASPECTO);
    assert.ok(espejo.puntaje > 0.97, `${pose.id} espejada: ${espejo.puntaje}`);
  }
});

test('poses distintas no se confunden', () => {
  const festejo = POSES.find((p) => p.id === 'festejo');
  const r = compararPose(persona('relajada'), festejo, ASPECTO);
  assert.ok(r.puntaje < 0.6, `relajada vs festejo: ${r.puntaje}`);
});

test('persona bien encuadrada => listo', () => {
  const r = analizar(persona('relajada', bienUbicada()), { modo: 'cuerpo', aspecto: ASPECTO });
  assert.equal(r.persona, true);
  assert.equal(r.listo, true, r.consejo);
  assert.ok(r.puntaje >= 90, String(r.puntaje));
});

test('sin persona pide apuntar', () => {
  const r = analizar(null, { modo: 'cuerpo', aspecto: ASPECTO });
  assert.equal(r.persona, false);
  assert.equal(r.listo, false);
  assert.match(r.consejo, /Apuntá/);
});

test('muy chica => acercate; muy grande con pies cortados => alejate', () => {
  const chica = analizar(persona('relajada', { top: 0.3, alto: 0.4 }), { modo: 'cuerpo', aspecto: ASPECTO });
  assert.match(chica.consejo, /Acercate/);
  const grande = analizar(persona('relajada', { top: 0.05, alto: 1.1 }), { modo: 'cuerpo', aspecto: ASPECTO });
  assert.match(grande.consejo, /pies/);
});

test('corrida a la derecha => girar la cámara a la derecha (o moverse en selfie)', () => {
  const pts = persona('relajada', { ...bienUbicada(), cx: 0.7 });
  assert.match(analizar(pts, { modo: 'cuerpo', aspecto: ASPECTO }).consejo, /derecha/);
  assert.match(analizar(pts, { modo: 'cuerpo', aspecto: ASPECTO, frontal: true }).consejo, /tu izquierda/);
});

test('tercios: la persona en el tercio izquierdo está bien', () => {
  const pts = persona('relajada', { ...bienUbicada(), cx: 1 / 3 });
  assert.equal(analizar(pts, { modo: 'cuerpo', aspecto: ASPECTO, composicion: 'tercios' }).listo, true);
  assert.equal(analizar(pts, { modo: 'cuerpo', aspecto: ASPECTO, composicion: 'centro' }).listo, false);
});

test('cabeza cortada se avisa primero', () => {
  const r = analizar(persona('relajada', { top: -0.05, alto: 0.8 }), { modo: 'cuerpo', aspecto: ASPECTO });
  assert.match(r.consejo, /cabeza/);
});

test('celular torcido pide enderezar', () => {
  const r = analizar(persona('relajada', bienUbicada()), { modo: 'cuerpo', aspecto: ASPECTO, nivel: 8 });
  assert.match(r.consejo, /Enderezá/);
});

test('pose elegida que no coincide frena el listo', () => {
  const pose = POSES.find((p) => p.id === 'festejo');
  const pl = construirPose(pose);
  const pts = persona('relajada', bienUbicada());
  const cmp = compararPose(pts, pose, ASPECTO);
  const r = analizar(pts, { modo: 'cuerpo', aspecto: ASPECTO, plantilla: pl, puntajePose: cmp.puntaje });
  assert.equal(r.listo, false);
  assert.match(r.consejo, /pose/);
  assert.ok(r.objetivo.fantasma, 'debería ubicar el maniquí');
});

test('la caja objetivo queda dentro del cuadro para todas las poses y modos', () => {
  for (const modo of Object.keys(MODOS)) {
    for (const pose of POSES) {
      const r = analizar(null, { modo, aspecto: ASPECTO, plantilla: construirPose(pose) });
      const c = r.objetivo.caja;
      assert.ok(c.x >= 0 && c.x + c.w <= 1 && c.y >= 0 && c.y + c.h <= 1, `${modo}/${pose.id}: ${JSON.stringify(c)}`);
    }
  }
});

test('presets: natural no cambia nada y B y N deja gris', () => {
  const nat = PRESETS.find((p) => p.id === 'natural');
  assert.deepEqual(aplicarColor([0.2, 0.5, 0.8], pasosDe(nat)), [0.2, 0.5, 0.8]);
  const bn = PRESETS.find((p) => p.id === 'bn');
  const [r, g, b] = aplicarColor([0.9, 0.2, 0.4], pasosDe(bn));
  assert.ok(Math.abs(r - g) < 1e-6 && Math.abs(g - b) < 1e-6);
});

test('fecha estilo rollo', () => {
  assert.equal(textoFecha(new Date(2026, 4, 9)), '9 05 26');
});

test('copiando la pose elegida y bien encuadrada => listo', () => {
  for (const id of ['saludo', 'cintura', 'caminando']) {
    const pose = POSES.find((p) => p.id === id);
    const pts = persona(id, bienUbicada());
    const cmp = compararPose(pts, pose, ASPECTO);
    const r = analizar(pts, { modo: 'cuerpo', aspecto: ASPECTO, plantilla: construirPose(pose), puntajePose: cmp.puntaje });
    assert.equal(r.listo, true, `${id}: ${r.consejo}`);
  }
});
