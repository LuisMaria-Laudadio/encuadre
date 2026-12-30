// Con qué se sacó la foto: el teléfono y la lente, para el texto del marco
// ("Shot on iPhone 13 Pro"). Sin DOM (se prueba en Node: tests/equipo.test.mjs).
//
// Safari no dice qué iPhone es (solo "iPhone"). Se deduce por el tamaño de la
// pantalla y las lentes que ofrece; cuando hay más de uno posible, la app
// elige el más probable y deja corregirlo en Marcos.

// Lentes: [mm equivalentes, apertura]. teleX: desde qué zoom va el teleobjetivo.
const U24 = [13, 2.4], U22 = [13, 2.2], U18 = [13, 1.8];
const L = (principal, ultra = null, tele = null, teleX = 0) => ({ principal, ultra, tele, teleX });
export const IPHONES = [
  // [nombre, pantalla en puntos (lado corto x largo), densidad, lentes], del más nuevo al más viejo.
  ['iPhone 17 Pro Max', '440x956', 3, L([24, 1.78], U22, [100, 2.8], 4)],
  ['iPhone 17 Pro', '402x874', 3, L([24, 1.78], U22, [100, 2.8], 4)],
  ['iPhone Air', '420x912', 3, L([26, 1.6])],
  ['iPhone 17', '402x874', 3, L([26, 1.6], U22)],
  ['iPhone 16 Pro Max', '440x956', 3, L([24, 1.78], U22, [120, 2.8], 5)],
  ['iPhone 16 Pro', '402x874', 3, L([24, 1.78], U22, [120, 2.8], 5)],
  ['iPhone 16 Plus', '430x932', 3, L([26, 1.6], U22)],
  ['iPhone 16', '393x852', 3, L([26, 1.6], U22)],
  ['iPhone 16e', '390x844', 3, L([26, 1.6])],
  ['iPhone 15 Pro Max', '430x932', 3, L([24, 1.78], U22, [120, 2.8], 5)],
  ['iPhone 15 Pro', '393x852', 3, L([24, 1.78], U22, [77, 2.8], 3)],
  ['iPhone 15 Plus', '430x932', 3, L([26, 1.6], U24)],
  ['iPhone 15', '393x852', 3, L([26, 1.6], U24)],
  ['iPhone 14 Pro Max', '430x932', 3, L([24, 1.78], U22, [77, 2.8], 3)],
  ['iPhone 14 Pro', '393x852', 3, L([24, 1.78], U22, [77, 2.8], 3)],
  ['iPhone 14 Plus', '428x926', 3, L([26, 1.5], U24)],
  ['iPhone 14', '390x844', 3, L([26, 1.5], U24)],
  ['iPhone 13 Pro Max', '428x926', 3, L([26, 1.5], U18, [77, 2.8], 3)],
  ['iPhone 13 Pro', '390x844', 3, L([26, 1.5], U18, [77, 2.8], 3)],
  ['iPhone 13', '390x844', 3, L([26, 1.6], U24)],
  ['iPhone 13 mini', '375x812', 3, L([26, 1.6], U24)],
  ['iPhone 12 Pro Max', '428x926', 3, L([26, 1.6], U24, [65, 2.2], 2.5)],
  ['iPhone 12 Pro', '390x844', 3, L([26, 1.6], U24, [52, 2], 2)],
  ['iPhone 12', '390x844', 3, L([26, 1.6], U24)],
  ['iPhone 12 mini', '375x812', 3, L([26, 1.6], U24)],
  ['iPhone 11 Pro Max', '414x896', 3, L([26, 1.8], U24, [52, 2], 2)],
  ['iPhone 11 Pro', '375x812', 3, L([26, 1.8], U24, [52, 2], 2)],
  ['iPhone 11', '414x896', 2, L([26, 1.8], U24)],
  ['iPhone XS Max', '414x896', 3, L([26, 1.8], null, [52, 2.4], 2)],
  ['iPhone XS', '375x812', 3, L([26, 1.8], null, [52, 2.4], 2)],
  ['iPhone XR', '414x896', 2, L([26, 1.8])],
  ['iPhone SE', '375x667', 2, L([28, 1.8])],
].map(([nombre, pantalla, densidad, lentes]) => ({ nombre, pantalla, densidad, lentes }));
const porNombre = (n) => IPHONES.find((m) => m.nombre === n) || null;

// Qué lentes traseras hay, por los nombres que da enumerateDevices (vienen en
// el idioma del teléfono). null si todavía no los dice (falta el permiso).
export function lentesDe(nombres) {
  const l = (nombres || []).filter(Boolean).join(' | ').toLowerCase();
  if (!l) return null;
  return { tele: /tele|triple/.test(l), ultra: /ultra|triple/.test(l) };
}

// Los iPhone posibles, del más probable al menos. `lentes`: de lentesDe.
export function posibles({ ancho, alto, densidad }, lentes = null) {
  const p = `${Math.min(ancho, alto)}x${Math.max(ancho, alto)}`;
  const misma = IPHONES.filter((m) => m.pantalla === p && m.densidad === Math.round(densidad));
  if (!lentes) return misma;
  const van = misma.filter((m) => !!m.lentes.tele === lentes.tele && !!m.lentes.ultra === lentes.ultra);
  return van.length ? van : misma;
}

// El nombre del teléfono: lo que eligió la persona o, si no, lo más probable.
// `agente`: navigator.userAgent; `modelo`: el que dan los Android nuevos.
export function telefono({ agente = '', modelo = '', pantalla, lentes = null, elegido = '' }) {
  if (elegido) return elegido;
  if (/iPhone/.test(agente)) return (posibles(pantalla, lentes)[0] || { nombre: 'iPhone' }).nombre;
  if (/iPad/.test(agente)) return 'iPad';
  if (modelo) return modelo;
  const m = /Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?[;)]/.exec(agente);
  return m && m[1].length > 1 && !/^(wv|mobile|tablet)$/i.test(m[1]) ? m[1].trim() : /Android/.test(agente) ? 'Android' : '';
}

// Con qué cámara sale una toma: 'frontal', 'ultra', 'principal' o 'tele'.
// optico: zoom de la lente (1 = la principal); el digital no cambia de cámara.
// varias: la cámara elige sola entre sus lentes (informa zoom desde menos de 1).
export function lenteDe({ frontal = false, optico = 1, varias = false, nombre = '', modelo = '' }) {
  if (frontal) return 'frontal';
  if (varias) {
    if (optico < 0.99) return 'ultra';
    const m = porNombre(modelo);
    return m && m.lentes.tele && optico >= m.lentes.teleX - 0.01 ? 'tele' : 'principal';
  }
  if (/tele/i.test(nombre)) return 'tele';
  return /ultra/i.test(nombre) ? 'ultra' : 'principal';
}

// Desde qué zoom usa el teleobjetivo este teléfono (3 en el 13 Pro); 0 si no
// tiene, no se sabe o la cámara no llega (`max`).
export function teleDesde(modelo, max = 0) {
  const m = porNombre(modelo), x = m && m.lentes.tele ? m.lentes.teleX : 0;
  return x && max >= x ? x : 0;
}

const CAMARAS = { frontal: 'Cámara frontal', ultra: 'Ultra gran angular', principal: 'Cámara principal', tele: 'Teleobjetivo' };
const num = (n) => String(n).replace('.', ',');
export function textoCamara(lente, modelo = '') {
  const m = porNombre(modelo), l = m && m.lentes[lente];
  return [CAMARAS[lente] || CAMARAS.principal, l && `${l[0]} mm`, l && `ƒ/${num(l[1])}`].filter(Boolean).join('  ');
}
