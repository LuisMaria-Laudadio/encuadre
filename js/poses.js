// Biblioteca de poses y comparación contra el esqueleto detectado.
//
// Cada pose se define con ángulos de cada segmento del cuerpo (no con puntos
// sueltos): así las proporciones siempre son humanas y agregar una pose nueva
// es cambiar unos pocos números.
//
// Convención de ángulos (grados, en el plano de la imagen, y hacia abajo):
//   0 = el segmento apunta hacia abajo, 90 = hacia la derecha de la imagen,
//   -90 = hacia la izquierda, ±180 = hacia arriba.
// La persona mira a cámara, así que su lado izquierdo ("I") queda a la DERECHA
// de la imagen, igual que en MediaPipe (landmark 11 = hombro izquierdo).
// Un valor [ángulo, factor] acorta el segmento (escorzo, p. ej. sentado).

// Largos en "unidades de altura" (cabeza a pies ≈ 1).
const LARGO = { torso: 0.34, brazo: 0.17, antebrazo: 0.15, muslo: 0.245, pierna: 0.235 };
const MEDIO_HOMBROS = 0.11;
const MEDIO_CADERA = 0.075;

// Índices de MediaPipe Pose (33 landmarks).
export const LM = {
  nariz: 0, ojoI: 2, ojoD: 5, bocaI: 9, bocaD: 10,
  hombroI: 11, hombroD: 12, codoI: 13, codoD: 14, munecaI: 15, munecaD: 16,
  caderaI: 23, caderaD: 24, rodillaI: 25, rodillaD: 26, tobilloI: 27, tobilloD: 28,
  talonI: 29, talonD: 30, pieI: 31, pieD: 32,
};

const base = {
  torso: 0, cabeza: 0,
  brazoI: 8, antebrazoI: 4, brazoD: -8, antebrazoD: -4,
  musloI: 3, piernaI: 0, musloD: -3, piernaD: 0,
};

// tipo: modo de encuadre recomendado para la pose.
export const POSES = [
  { id: 'relajada', nombre: 'Relajada', tipo: 'cuerpo', tip: 'Peso en una pierna, hombros sueltos.',
    a: { ...base, musloI: 6, piernaI: -2, musloD: -1 } },
  { id: 'cintura', nombre: 'Mano en la cintura', tipo: 'cuerpo', tip: 'Codo hacia afuera, el otro brazo suelto.',
    a: { ...base, brazoI: 38, antebrazoI: -48, musloI: 5 } },
  { id: 'poder', nombre: 'Manos en la cintura', tipo: 'cuerpo', tip: 'Piernas abiertas al ancho de hombros.',
    a: { ...base, brazoI: 38, antebrazoI: -48, brazoD: -38, antebrazoD: 48, musloI: 9, musloD: -9 } },
  { id: 'cruzada', nombre: 'Piernas cruzadas', tipo: 'cuerpo', tip: 'Cruzá una pierna adelante, manos en los bolsillos.',
    a: { ...base, brazoI: 12, antebrazoI: -22, brazoD: -12, antebrazoD: 22, musloI: -7, piernaI: -12, musloD: 4, piernaD: 1 } },
  { id: 'caminando', nombre: 'Caminando', tipo: 'cuerpo', tip: 'Dá un paso hacia la cámara, mirada al costado.',
    a: { ...base, brazoI: 16, antebrazoI: 22, brazoD: -6, antebrazoD: -2, musloI: 13, piernaI: 3, musloD: -10, piernaD: -20 } },
  { id: 'brazos-cruzados', nombre: 'Brazos cruzados', tipo: 'medio', tip: 'Brazos cruzados bajo el pecho, mentón levemente abajo.',
    a: { ...base, brazoI: 12, antebrazoI: [-92, 0.85], brazoD: -12, antebrazoD: [92, 0.85] } },
  { id: 'pelo', nombre: 'Mano en el pelo', tipo: 'medio', tip: 'Una mano en la cabeza, la otra relajada.',
    a: { ...base, brazoD: -150, antebrazoD: 80, cabeza: 6 } },
  { id: 'menton', nombre: 'Mano en el mentón', tipo: 'medio', tip: 'Apoyá el mentón en la mano, sin hacer fuerza.',
    a: { ...base, brazoD: -8, antebrazoD: 150, brazoI: 14, antebrazoI: -70 } },
  { id: 'saludo', nombre: 'Saludo', tipo: 'cuerpo', tip: 'Brazo arriba, sonrisa natural.',
    a: { ...base, brazoI: 125, antebrazoI: 172, musloI: 5 } },
  { id: 'festejo', nombre: 'Festejo', tipo: 'cuerpo', tip: 'Los dos brazos arriba, como si saltaras.',
    a: { ...base, brazoI: 155, antebrazoI: 168, brazoD: -155, antebrazoD: -168, musloI: 6, musloD: -6 } },
  { id: 'inclinada', nombre: 'Apoyada', tipo: 'cuerpo', tip: 'Apoyá el hombro en una pared, cuerpo inclinado.',
    a: { ...base, torso: -7, cabeza: -6, brazoD: -20, antebrazoD: -10, musloI: -6, piernaI: -10, musloD: 6 } },
  { id: 'sentada', nombre: 'Sentada', tipo: 'cuerpo', tip: 'Sentate en el borde, rodillas juntas hacia un lado.',
    a: { ...base, brazoI: 4, antebrazoI: [-30, 0.8], brazoD: -4, antebrazoD: [30, 0.8],
      musloI: [30, 0.4], piernaI: 6, musloD: [22, 0.4], piernaD: 4 } },
];

const rad = (g) => (g * Math.PI) / 180;
const dir = (g) => [Math.sin(rad(g)), Math.cos(rad(g))];
const seg = (v) => (Array.isArray(v) ? v : [v, 1]);
const mas = (p, d, l) => [p[0] + d[0] * l, p[1] + d[1] * l];

// Arma los puntos de una pose (en unidades de altura, x centrada en 0).
// Devuelve un mapa nombre -> [x, y] más 'topeCabeza', 'pies' y 'radioCabeza'.
export function construirPose(pose) {
  const a = pose.a;
  const caderaMedio = [0, 0];
  const arriba = [Math.sin(rad(a.torso)), -Math.cos(rad(a.torso))];
  const lado = [Math.cos(rad(a.torso)), Math.sin(rad(a.torso))]; // hacia la derecha de la imagen
  const hombroMedio = mas(caderaMedio, arriba, LARGO.torso);
  const p = {};
  p.hombroI = mas(hombroMedio, lado, MEDIO_HOMBROS);
  p.hombroD = mas(hombroMedio, lado, -MEDIO_HOMBROS);
  p.caderaI = mas(caderaMedio, lado, MEDIO_CADERA);
  p.caderaD = mas(caderaMedio, lado, -MEDIO_CADERA);
  const cintura = mas(caderaMedio, arriba, LARGO.torso * 0.35);
  p.cinturaI = mas(cintura, lado, MEDIO_CADERA * 0.82);
  p.cinturaD = mas(cintura, lado, -MEDIO_CADERA * 0.82);
  const arribaCabeza = [Math.sin(rad(a.torso + a.cabeza)), -Math.cos(rad(a.torso + a.cabeza))];
  p.cuello = mas(hombroMedio, arribaCabeza, 0.045);
  p.nariz = mas(hombroMedio, arribaCabeza, 0.115);
  p.centroCabeza = mas(hombroMedio, arribaCabeza, 0.12);
  for (const s of ['I', 'D']) {
    const [ab, fb] = seg(a['brazo' + s]);
    const [aa, fa] = seg(a['antebrazo' + s]);
    p['codo' + s] = mas(p['hombro' + s], dir(ab), LARGO.brazo * fb);
    p['muneca' + s] = mas(p['codo' + s], dir(aa), LARGO.antebrazo * fa);
    const [am, fm] = seg(a['muslo' + s]);
    const [ap, fp] = seg(a['pierna' + s]);
    p['rodilla' + s] = mas(p['cadera' + s], dir(am), LARGO.muslo * fm);
    p['tobillo' + s] = mas(p['rodilla' + s], dir(ap), LARGO.pierna * fp);
  }
  const radioCabeza = 0.062;
  const xs = Object.values(p).map((q) => q[0]);
  const ys = Object.values(p).map((q) => q[1]);
  const pies = Math.max(p.tobilloI[1], p.tobilloD[1]) + 0.03;
  // topeCabeza alinea el maniquí con la cabeza real; 'tope' incluye manos en alto.
  const topeCabeza = p.centroCabeza[1] - radioCabeza * 1.12;
  const tope = Math.min(topeCabeza, ...ys.map((y) => y - 0.03));
  return {
    p, radioCabeza, topeCabeza, tope, pies,
    hombros: hombroMedio[1], caderas: caderaMedio[1],
    izq: Math.min(...xs) - 0.03, der: Math.max(...xs) + 0.03,
  };
}

// Segmentos que se comparan: [desde, hasta, peso].
const SEGMENTOS = [
  ['hombroI', 'codoI', 1], ['codoI', 'munecaI', 1],
  ['hombroD', 'codoD', 1], ['codoD', 'munecaD', 1],
  ['caderaI', 'rodillaI', 1], ['rodillaI', 'tobilloI', 0.8],
  ['caderaD', 'rodillaD', 1], ['rodillaD', 'tobilloD', 0.8],
];

const angulo = (a, b) => Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI;
const difAng = (x, y) => { const d = Math.abs(x - y) % 360; return d > 180 ? 360 - d : d; };

function espejar(nombre) {
  return nombre.endsWith('I') ? nombre.slice(0, -1) + 'D' : nombre.endsWith('D') ? nombre.slice(0, -1) + 'I' : nombre;
}

// Compara los landmarks detectados contra una pose.
//   puntos: 33 landmarks {x, y, v} normalizados al cuadro visible.
//   aspecto: ancho/alto del cuadro (para medir ángulos en píxeles reales).
// Devuelve { puntaje 0..1, segmentos: [{desde, hasta, ok 0..1}], espejada }.
// Acepta la pose espejada (levantar el otro brazo también vale).
export function compararPose(puntos, pose, aspecto, visMin = 0.5) {
  const plantilla = construirPose(pose).p;
  const pt = (n) => { const q = puntos[LM[n]]; return [q.x * aspecto, q.y]; };
  const visible = (n) => { const q = puntos[LM[n]]; return q && q.v >= visMin && q.y < 1.05 && q.y > -0.05; };
  let mejor = null;
  for (const espejada of [false, true]) {
    let suma = 0, pesos = 0;
    const detalle = [];
    for (const [d, h, w] of SEGMENTOS) {
      if (!visible(d) || !visible(h)) continue;
      const td = espejada ? espejar(d) : d, th = espejada ? espejar(h) : h;
      let angPlantilla = angulo(plantilla[td], plantilla[th]);
      if (espejada) angPlantilla = -angPlantilla;
      const diff = difAng(angulo(pt(d), pt(h)), angPlantilla);
      const ok = Math.max(0, 1 - diff / 50);
      suma += ok * w; pesos += w;
      detalle.push({ desde: LM[d], hasta: LM[h], ok });
    }
    if (pesos < 2) continue; // muy pocos segmentos visibles para opinar
    const r = { puntaje: suma / pesos, segmentos: detalle, espejada };
    if (!mejor || r.puntaje > mejor.puntaje) mejor = r;
  }
  return mejor || { puntaje: 0, segmentos: [], espejada: false };
}
