// Las opciones de encuadre de una misma escena y cómo se nombran, sin DOM
// (se prueban en Node: tests/opciones.test.mjs).
//
// Una búsqueda (✦) ya calcula un cuadro por estilo: acá se eligen los que de
// verdad son otra foto, para que "✦ Otra" y volver a tocar ✦ no repitan.

import { ESTILOS, iou } from './escena.js';

export const OPCIONES_MAX = 3;
const DISTINTO = 0.55;      // más parecidos que esto son "la misma foto"
const CALIDAD_MINIMA = 0.6; // una alternativa no puede ser mucho peor que la primera

// r: resultado del análisis (analisis.js). `entera`: la vista completa, que es
// la primera opción cuando el motor dice que así ya está bien.
export function opcionesEncuadre(r, entera = { x: 0, y: 0, w: 1, h: 1 }) {
  // Mirando con la ultra gran angular, "así como está" es la ventana de 1×.
  if (r.entera && !r.consejo.aviso) entera = r.entera;
  const conCuadro = r.sugerido && r.consejo.mostrarSugerencia;
  const primera = conCuadro
    ? { estilo: r.estilo, caja: r.sugerido.caja, total: r.sugerido.total }
    : { estilo: r.estilo, caja: { ...entera }, total: r.consejo.puntaje };
  const lista = [{ ...primera, principal: true }];
  // Con un aviso (sin sujeto, torcido, no entra…) no hay otra foto buena que ofrecer.
  if (r.consejo.aviso) return lista;
  const otras = (r.disponibles || []).filter((id) => id !== r.estilo && ESTILOS[id] && r.estilos[id])
    .map((id) => ({ estilo: id, caja: r.estilos[id].caja, total: r.estilos[id].total }))
    .sort((a, b) => b.total - a.total);
  for (const o of otras) {
    if (lista.length >= OPCIONES_MAX) break;
    if (o.total < CALIDAD_MINIMA * primera.total) continue;
    if (lista.every((l) => iou(l.caja, o.caja) < DISTINTO)) lista.push(o);
  }
  return lista;
}

// Al volver a buscar en la misma escena: por cuál empezar para no repetir las
// que ya se mostraron. Si se vieron todas, la que sigue a la última.
export function proximaOpcion(opciones, vistas) {
  const igual = (o, v) => iou(o.caja, v) >= DISTINTO;
  const nueva = opciones.findIndex((o) => !vistas.some((v) => igual(o, v)));
  if (nueva >= 0) return nueva;
  const ultima = vistas[vistas.length - 1];
  const i = ultima ? opciones.findIndex((o) => igual(o, ultima)) : -1;
  return (i + 1) % opciones.length;
}

// ¿`nueva` (el retoque de `pedida`) se volvió igual a otra de las opciones?
export const seRepite = (nueva, pedida, opciones) => opciones.some((o) => iou(o.caja, pedida) < DISTINTO && iou(o.caja, nueva) >= DISTINTO);

const mayuscula = (t) => (t ? t[0].toUpperCase() + t.slice(1) : '');

// Qué foto es, en dos partes cortas: { icono, clase, detalle }.
//   Retrato · Paisaje, luz naranja · Objeto, taza sobre la mesa · Gato anaranjado
export function nombrarToma({ tipo, texto = '', estilo = 'recomendado', vivo = false, aviso = null }) {
  if (aviso === 'sinSujeto') return { icono: '', clase: '', detalle: '' };
  // "detalles rojos y grises" no dice qué es la foto: mejor nada.
  const util = /^detalles /.test(texto || '') ? '' : texto || '';
  const variante = estilo !== 'recomendado' && ESTILOS[estilo] ? ESTILOS[estilo].nombre.toLowerCase() : '';
  if (tipo === 'persona') return { icono: 'retrato', clase: 'Retrato', detalle: variante };
  if (tipo === 'paisaje') return { icono: 'paisaje', clase: 'Paisaje', detalle: variante || util };
  if (tipo === 'objeto') {
    if (vivo && util) return { icono: 'animal', clase: mayuscula(util), detalle: variante };
    return { icono: 'objeto', clase: 'Objeto', detalle: variante || util.replace(/^objeto /, '') };
  }
  return { icono: '', clase: mayuscula(texto || ''), detalle: variante };
}

export const textoToma = ({ clase, detalle }) => (detalle ? `${clase} · ${detalle}` : clase);
