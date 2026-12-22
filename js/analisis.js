// Análisis de un cuadro de la escena, sin nada del navegador: corre en un
// Web Worker (trabajador.js) para no trabar la vista previa, o en el hilo
// principal si el navegador no soporta workers de módulo.
//
// Entrada: píxeles RGBA chicos del campo (p. ej. 64×85), objetos detectados en
// coordenadas 0..1 del campo, la vista actual y el estilo elegido.
// Salida: datos simples (se pueden mandar por postMessage).

import { mapaSaliencia, reforzarConObjetos, detectarHorizonte, buscarEstilos, estabilizar, puntuar, consejoEscena, refinarCaja, ESTILOS } from './escena.js';
import { sugerirPreset } from './presets.js';
import { describir } from './describir.js';

const simple = (m) => (m ? { caja: m.caja, total: m.total, fuera: m.fuera || 0 } : null);

// Sujeto de un recorte en forma simple, con nombre solo si el detector está seguro.
function sujetoDe(m) {
  const s = m && m.sujeto;
  if (!s) return null;
  const p = m.principal;
  return { caja: s.caja, nombre: p && p.score >= 0.6 && s.miembros && s.miembros.includes(p) ? p.nombre : null };
}

export function crearAnalizador() {
  let horizonte = null, sinHorizonte = 0;
  let sugeridos = {};
  let ultimo = null; // último análisis completo: { res, sal }

  function reiniciar() { horizonte = null; sinHorizonte = 0; sugeridos = {}; ultimo = null; }

  // El horizonte se suaviza entre cuadros y tolera que se pierda un momento.
  function seguirHorizonte(hz, suavizar) {
    if (hz && horizonte && suavizar) {
      const a = 0.4, p = horizonte;
      horizonte = { ...hz, y: p.y + (hz.y - p.y) * a, angulo: p.angulo + (hz.angulo - p.angulo) * a, pendiente: p.pendiente + (hz.pendiente - p.pendiente) * a };
    } else if (hz) horizonte = hz;
    else if (++sinHorizonte > 4 || !suavizar) { horizonte = null; sinHorizonte = 0; }
    if (hz) sinHorizonte = 0;
  }

  // rgba ausente = solo cambió la vista o el estilo: se reusa el último análisis.
  // anchoCampo: ancho del campo en píxeles de la cámara (el zoom cuesta más si la foto va a quedar chica).
  function analizar({ rgba = null, w, h, objetos = [], vista = { x: 0, y: 0, w: 1, h: 1 }, zoomMax = 2, estilo = 'recomendado', nivel = null, suavizar = true, refinar = null, afuera = 0.25, anchoCampo }) {
    const t0 = Date.now();
    // Solo reacomodar un cuadro de tamaño fijo (lo eligió el usuario).
    if (refinar) {
      if (!ultimo) return { refinada: null };
      const m = refinarCaja(ultimo.res.datos, ESTILOS[estilo] || ESTILOS.recomendado, refinar, { afuera });
      const descripcion = describir(ultimo.rgba, ultimo.w, ultimo.h, { sujeto: sujetoDe(m), horizonte, estilo, cuadro: m.caja });
      return { refinada: { caja: m.caja, total: m.total, fuera: m.fuera || 0 }, descripcion };
    }
    if (rgba) {
      const sal = reforzarConObjetos(mapaSaliencia(rgba, w, h), objetos);
      seguirHorizonte(detectarHorizonte(rgba, w, h), suavizar);
      ultimo = { sal, res: buscarEstilos({ sal, objetos, horizonte, vista, zoomMax, afuera, anchoCampo }), rgba: new Uint8ClampedArray(rgba), w, h };
    } else if (!ultimo) return null;
    const { sal, res } = ultimo;
    if (!rgba) res.actual = { caja: vista, ...puntuar(vista, res.datos, ESTILOS.recomendado) };

    const id = ESTILOS[estilo] ? estilo : 'recomendado';
    const e = ESTILOS[id];
    if (rgba) {
      for (const k of Object.keys(res.estilos)) {
        sugeridos[k] = estabilizar(sugeridos[k], res.estilos[k], (caja) => puntuar(caja, res.datos, ESTILOS[k]));
      }
    }
    const sugerido = sugeridos[id] || null;

    let consejo;
    if (!sugerido && id !== 'recomendado') {
      consejo = {
        texto: e.requiere === 'horizonte' ? `${e.nombre} necesita un horizonte a la vista` : `${e.nombre} no encaja con esta escena: probá otro estilo`,
        listo: false, puntaje: res.actual.total, mostrarSugerencia: false, aviso: 'estilo',
      };
    } else {
      consejo = consejoEscena({ resultado: res, sugerido, vista, horizonte, nivel, brillo: sal.brillo, estilo: id });
    }

    const estilos = {};
    for (const [k, m] of Object.entries(sugeridos)) estilos[k] = simple(m);
    if (consejo.nombre && res.objetos[0] && res.objetos[0].score < 0.6) consejo.nombre = null;
    return {
      objetos: res.objetos.map(({ x, y, w: ow, h: oh, nombre, categoria, vivo, score }) => ({ x, y, w: ow, h: oh, nombre: score >= 0.6 ? nombre : null, categoria, vivo, score })),
      descripcion: describir(ultimo.rgba, ultimo.w, ultimo.h, { sujeto: sujetoDe(sugerido) || sujetoDe(res.actual), horizonte, estilo: id }),
      horizonte, estilo: id, sugerido: simple(sugerido), estilos, disponibles: res.disponibles, consejo,
      preset: sugerirPreset(sal.color), brillo: sal.brillo, vista, ms: Date.now() - t0,
    };
  }

  return { analizar, reiniciar };
}
