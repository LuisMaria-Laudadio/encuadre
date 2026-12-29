// Análisis de un cuadro de la escena, sin nada del navegador: corre en un
// Web Worker (trabajador.js) para no trabar la vista previa, o en el hilo
// principal si el navegador no soporta workers de módulo.
//
// Entrada: píxeles RGBA chicos del campo (p. ej. 64×85), objetos detectados en
// coordenadas 0..1 del campo, la vista actual y el estilo elegido.
// Salida: datos simples (se pueden mandar por postMessage).

import { mapaSaliencia, reforzarConObjetos, detectarHorizonte, buscarEstilos, estabilizar, puntuar, consejoEscena, refinarCaja, ESTILOS, NOMBRES } from './escena.js';
import { sugerirPreset } from './presets.js';
import { describir } from './describir.js';

const simple = (m) => (m ? { caja: m.caja, total: m.total, fuera: m.fuera || 0 } : null);

// Mesa (o escritorio) donde está apoyado el sujeto: una "mesa" detectada
// (aunque el detector dude) que contiene el pie del sujeto.
function apoyo(caja, objetos) {
  const px = caja.x + caja.w / 2, py = caja.y + caja.h;
  const mesa = objetos.find((o) => o.categoria === 'dining table' && o.score >= 0.3
    && px >= o.x && px <= o.x + o.w && py >= o.y && py <= o.y + o.h + 0.03);
  return mesa ? 'la mesa' : null;
}

// Sujeto de un recorte en forma simple, con nombre solo si el detector está seguro.
// crudos: los objetos tal como vinieron del detector (para saber si hay una mesa).
function sujetoDe(m, crudos = [], interior = false) {
  const s = m && m.sujeto;
  if (!s) return null;
  const p = m.principal;
  // Adentro, una cosa chica se nombra aunque el detector dude un poco (taza,
  // botella): lo peor que pasa es llamar "taza" a un mate.
  const umbral = interior && p && !p.vivo ? 0.4 : 0.6;
  const nombre = p && !p.mancha && p.score >= umbral && s.miembros && s.miembros.includes(p) ? p.nombre || NOMBRES[p.categoria] || null : null;
  // Una cosa concreta: un objeto detectado (no una persona) o una mancha compacta.
  const objeto = !!p && interior && (p.mancha || !p.vivo) && s.caja.w * s.caja.h < 0.15;
  return { caja: s.caja, nombre, objeto, sobre: p && p.categoria !== 'dining table' ? apoyo(s.caja, crudos) : null };
}

export function crearAnalizador() {
  let horizonte = null, sinHorizonte = 0;
  let sugeridos = {};
  let ultimo = null; // último análisis completo: { res, sal, rgba, w, h, objetos }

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
      const descripcion = describir(ultimo.rgba, ultimo.w, ultimo.h, { sujeto: sujetoDe(m, ultimo.objetos, ultimo.res.datos.interior), horizonte, estilo, cuadro: m.caja });
      return { refinada: { caja: m.caja, total: m.total, fuera: m.fuera || 0 }, descripcion };
    }
    if (rgba) {
      const sal = reforzarConObjetos(mapaSaliencia(rgba, w, h), objetos);
      seguirHorizonte(detectarHorizonte(rgba, w, h), suavizar);
      ultimo = { sal, res: buscarEstilos({ sal, objetos, horizonte, vista, zoomMax, afuera, anchoCampo }), rgba: new Uint8ClampedArray(rgba), w, h, objetos };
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
    if (consejo.nombre && res.objetos[0] && !(res.objetos[0].score >= 0.6)) consejo.nombre = null;
    // La descripción habla de lo que queda en el cuadro que se va a mostrar.
    const conCuadro = sugerido && consejo.mostrarSugerencia;
    const sujeto = (conCuadro && sujetoDe(sugerido, ultimo.objetos, res.datos.interior)) || sujetoDe(res.actual, ultimo.objetos, res.datos.interior);
    return {
      // Solo lo que reconoció el detector (las manchas son internas del motor).
      objetos: res.objetos.filter((o) => !o.mancha).map(({ x, y, w: ow, h: oh, nombre, categoria, vivo, score }) => ({ x, y, w: ow, h: oh, nombre: score >= 0.6 ? nombre : null, categoria, vivo, score })),
      // El sujeto elegido (objeto o mancha) y su nombre, para marcarlo en la vista.
      sujeto: sujeto ? { caja: sujeto.caja, nombre: sujeto.nombre } : null,
      descripcion: describir(ultimo.rgba, ultimo.w, ultimo.h, { sujeto, horizonte, estilo: id, cuadro: conCuadro ? sugerido.caja : vista }),
      // Tipo de escena: 'persona', 'objeto' o 'paisaje' (cambia cómo se encuadra).
      tipo: res.datos.tipo || 'paisaje',
      horizonte, estilo: id, sugerido: simple(sugerido), estilos, disponibles: res.disponibles, consejo,
      preset: sugerirPreset(sal.color, res.datos.tipo), brillo: sal.brillo, vista, ms: Date.now() - t0,
    };
  }

  return { analizar, reiniciar };
}
