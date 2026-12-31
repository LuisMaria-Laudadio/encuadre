// Web Worker del análisis de escena: hace las cuentas pesadas fuera del hilo
// de la interfaz, así la vista previa de la cámara no se traba.
import { crearAnalizador } from './analisis.js';
import { crearRastreador } from './rastreo.js';
import { crearGusto } from './gusto.js';

// Los pesos de la red del gusto van aparte: si no llegan, se busca con las reglas solas.
let analizador = crearAnalizador(), conGusto = null;
const cargaGusto = import('./gusto_pesos.js').then((p) => { conGusto = crearAnalizador({ gusto: crearGusto(p.default) }); })
  .catch((e) => console.warn('Sin la red del gusto: uso las reglas', e && e.message));
const esperaGusto = Promise.race([cargaGusto, new Promise((r) => setTimeout(r, 6000))]);
const rastreador = crearRastreador();

self.onmessage = async (e) => {
  const { id, tipo, datos } = e.data;
  try {
    await atender(id, tipo, datos);
  } catch (err) {
    if (id) self.postMessage({ id, error: String((err && err.stack) || err) });
    else console.error(err);
  }
};

async function atender(id, tipo, datos) {
  // Una búsqueda nueva espera a la red (solo pasa al abrir la app).
  if (tipo === 'analizar' && datos.rgba) {
    if (!conGusto) await esperaGusto;
    if (conGusto) analizador = conGusto;
  }
  if (tipo === 'reiniciar') { analizador.reiniciar(); return; }
  if (tipo === 'rastreoReiniciar') { rastreador.reiniciar(); return; }
  if (tipo === 'rastrear') {
    self.postMessage({ id, resultado: rastreador.actualizar(datos.rgba, datos.w, datos.h) });
    return;
  }
  // Si se canceló y volvió a tocar mientras esperaba, que no quede nada de la búsqueda vieja.
  if (datos.rgba && datos.suavizar === false) analizador.reiniciar();
  self.postMessage({ id, resultado: analizador.analizar(datos) });
}
self.postMessage({ listo: true });
