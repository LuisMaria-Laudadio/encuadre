// Coach de encuadre: a partir del esqueleto detectado decide dónde debería
// estar la persona, qué tan lejos está de eso y qué consejo dar.
// Es lógica pura (sin DOM), así se puede testear con node --test.
//
// Coordenadas: todo normalizado al cuadro VISIBLE (lo que se va a guardar),
// x e y en 0..1 desde arriba a la izquierda. 'aspecto' = ancho/alto del cuadro.

import { LM } from './poses.js';

// arriba: dónde debería quedar el tope de la cabeza.
// abajo: dónde debería quedar el ancla (pies, cadera u hombros).
export const MODOS = {
  cuerpo: { nombre: 'Cuerpo entero', ancla: 'pies', arriba: [0.09, 0.19], abajo: [0.83, 0.94], anchoRel: 0.42 },
  medio: { nombre: 'Medio cuerpo', ancla: 'caderas', arriba: [0.07, 0.16], abajo: [0.80, 0.97], anchoRel: 0.85 },
  retrato: { nombre: 'Retrato', ancla: 'hombros', arriba: [0.08, 0.17], abajo: [0.56, 0.70], anchoRel: 1.15 },
};

const NOMBRE_ANCLA = { pies: 'los pies', caderas: 'la cadera', hombros: 'los hombros' };
const TOL_X = 0.06;
const TOL_NIVEL = 3; // grados
const UMBRAL_POSE = 0.75;

const prom = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const medio = ([a, b]) => (a + b) / 2;

// Medidas del cuerpo en el cuadro. Devuelve null si no hay persona confiable.
export function medirCuerpo(puntos, visMin = 0.5) {
  if (!puntos || puntos.length < 33) return null;
  const vis = (i) => puntos[i] && puntos[i].v >= visMin;
  const hombros = [LM.hombroI, LM.hombroD].filter(vis);
  if (!vis(LM.nariz) && hombros.length < 2) return null;

  const yHombros = hombros.length ? prom(hombros.map((i) => puntos[i].y)) : null;
  let topeCabeza;
  const ojos = [LM.ojoI, LM.ojoD].filter(vis), boca = [LM.bocaI, LM.bocaD].filter(vis);
  if (ojos.length && boca.length) {
    const yo = prom(ojos.map((i) => puntos[i].y)), yb = prom(boca.map((i) => puntos[i].y));
    topeCabeza = yo - 1.8 * Math.max(yb - yo, 0.004);
  } else if (vis(LM.nariz) && yHombros !== null) {
    topeCabeza = puntos[LM.nariz].y - 0.7 * (yHombros - puntos[LM.nariz].y);
  } else {
    return null;
  }

  const caderas = [LM.caderaI, LM.caderaD].filter(vis);
  const yCaderas = caderas.length ? prom(caderas.map((i) => puntos[i].y)) : null;
  const piesIdx = [LM.tobilloI, LM.tobilloD, LM.talonI, LM.talonD, LM.pieI, LM.pieD].filter(vis);
  const tobillos = [LM.tobilloI, LM.tobilloD].filter(vis);
  const yPies = tobillos.length ? Math.max(...piesIdx.map((i) => puntos[i].y)) + 0.01 : null;

  const centro = [...hombros, ...caderas].map((i) => puntos[i].x);
  const cx = centro.length ? prom(centro) : puntos[LM.nariz].x;
  return { topeCabeza, hombros: yHombros, caderas: yCaderas, pies: yPies, cx };
}

// Caja objetivo (donde debería estar la persona) y, si hay pose elegida,
// la ubicación del maniquí guía: { caja:{x,y,w,h}, fantasma:{cx, top, escala} }.
// 'escala' = cuántas alturas de cuadro mide una unidad de la plantilla.
export function cajaObjetivo(modo, aspecto, cx, plantilla) {
  const m = MODOS[modo];
  const top = medio(m.arriba);
  const anclaY = medio(m.abajo);
  const bottom = m.ancla === 'pies' ? anclaY : 0.985;
  let w, fantasma = null;
  if (plantilla) {
    const anclaT = plantilla[m.ancla === 'pies' ? 'pies' : m.ancla];
    const escala = (anclaY - top) / (anclaT - plantilla.topeCabeza);
    fantasma = { cx, top, escala, topeT: plantilla.topeCabeza };
    // Las poses abiertas en planos cerrados pueden salirse: la caja se recorta.
    const izq = Math.max(0.02, cx + (plantilla.izq * escala) / aspecto);
    const der = Math.min(0.98, cx + (plantilla.der * escala) / aspecto);
    return { caja: { x: izq, y: top, w: der - izq, h: bottom - top }, fantasma };
  }
  w = ((anclaY - top) * m.anchoRel) / aspecto;
  return { caja: { x: cx - w / 2, y: top, w, h: bottom - top }, fantasma };
}

function objetivoX(cx, composicion) {
  if (composicion !== 'tercios') return 0.5;
  return cx === null || cx < 0.5 ? 1 / 3 : 2 / 3;
}

// Analiza un cuadro.
// opciones: { modo, aspecto, composicion: 'centro'|'tercios', frontal (cámara
// selfie espejada), nivel (grados de inclinación o null), plantilla (de
// construirPose) y puntajePose (0..1) si hay una pose elegida }.
export function analizar(puntos, opciones) {
  const { modo = 'cuerpo', aspecto = 3 / 4, composicion = 'centro', frontal = false,
    nivel = null, plantilla = null, puntajePose = null } = opciones || {};
  const m = MODOS[modo];
  const cuerpo = medirCuerpo(puntos);
  const tx = objetivoX(cuerpo ? cuerpo.cx : null, composicion);
  const objetivo = cajaObjetivo(modo, aspecto, tx, plantilla);

  if (!cuerpo) {
    return { persona: false, objetivo, cuerpo: null, checks: [], puntaje: 0, listo: false,
      consejo: frontal ? 'Ponete frente a la cámara' : 'Apuntá a la persona' };
  }

  const ancla = cuerpo[m.ancla];
  const anclaFuera = ancla === null || ancla > 1.0;
  const tamObjetivo = medio(m.abajo) - medio(m.arriba);
  const checks = [];
  const add = (id, ok, valor, consejo) => checks.push({ id, ok, valor: Math.max(0, Math.min(1, valor)), consejo });

  // 1. Que no se corte nada.
  const cabezaCortada = cuerpo.topeCabeza < 0;
  if (cabezaCortada && anclaFuera) add('cortes', false, 0, frontal ? 'Alejate un poco' : 'Alejate un poco: no entra la persona');
  else if (cabezaCortada) add('cortes', false, 0.2, 'Se corta la cabeza: inclinála hacia arriba');
  else if (anclaFuera) add('cortes', false, 0.3, `Se corta${m.ancla === 'pies' ? 'n' : ''} ${NOMBRE_ANCLA[m.ancla]}: alejate un poco o inclinála hacia abajo`);
  else add('cortes', true, 1, '');

  // 2. Tamaño de la persona en el cuadro.
  if (!anclaFuera && !cabezaCortada) {
    const alto = ancla - cuerpo.topeCabeza;
    const dif = alto - tamObjetivo;
    const tol = (m.abajo[1] - m.abajo[0] + m.arriba[1] - m.arriba[0]) / 2;
    if (dif > tol) add('tamano', false, 1 - dif / 0.4, frontal ? 'Alejá un poco el celular' : 'Alejate un paso');
    else if (dif < -tol) add('tamano', false, 1 + dif / 0.4, frontal ? 'Acercá un poco el celular' : 'Acercate un paso');
    else add('tamano', true, 1 - Math.abs(dif) / 0.4, '');
  }

  // 3. Aire sobre la cabeza.
  if (!cabezaCortada) {
    const t = cuerpo.topeCabeza;
    if (t < m.arriba[0]) add('aire', false, 1 - (m.arriba[0] - t) / 0.15, 'Dejá más aire arriba: inclinála un poco hacia arriba');
    else if (t > m.arriba[1]) add('aire', false, 1 - (t - m.arriba[1]) / 0.25, 'Sobra aire arriba: inclinála un poco hacia abajo');
    else add('aire', true, 1, '');
  }

  // 4. Posición horizontal (centro o tercios).
  const dx = cuerpo.cx - tx;
  if (Math.abs(dx) > TOL_X) {
    let consejo;
    if (frontal) consejo = dx > 0 ? 'Movete un poco a tu izquierda' : 'Movete un poco a tu derecha';
    else consejo = dx > 0 ? 'Girá la cámara hacia la derecha' : 'Girá la cámara hacia la izquierda';
    add('horizontal', false, 1 - Math.abs(dx) / 0.35, consejo);
  } else add('horizontal', true, 1 - Math.abs(dx) / 0.35, '');

  // 5. Celular derecho (si el sensor está disponible).
  if (nivel !== null && Number.isFinite(nivel)) {
    const ok = Math.abs(nivel) <= TOL_NIVEL;
    add('nivel', ok, 1 - Math.abs(nivel) / 20, ok ? '' : 'Enderezá el celular');
  }

  // 6. Pose.
  if (puntajePose !== null) {
    const ok = puntajePose >= UMBRAL_POSE;
    add('pose', ok, puntajePose, ok ? '' : 'Copiá la pose del maniquí');
  }

  const pesos = { cortes: 3, tamano: 2, aire: 1.5, horizontal: 1.5, nivel: 1, pose: 2 };
  let suma = 0, total = 0;
  for (const c of checks) { suma += c.valor * pesos[c.id]; total += pesos[c.id]; }
  const pendiente = checks.find((c) => !c.ok);
  return {
    persona: true, objetivo, cuerpo, checks,
    puntaje: Math.round((suma / total) * 100),
    listo: !pendiente,
    consejo: pendiente ? pendiente.consejo : '¡Listo! Sacá la foto',
  };
}
