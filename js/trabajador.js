// Web Worker del análisis de escena: hace las cuentas pesadas fuera del hilo
// de la interfaz, así la vista previa de la cámara no se traba.
import { crearAnalizador } from './analisis.js';
import { crearRastreador } from './rastreo.js';

const analizador = crearAnalizador();
const rastreador = crearRastreador();

self.onmessage = (e) => {
  const { id, tipo, datos } = e.data;
  if (tipo === 'reiniciar') { analizador.reiniciar(); return; }
  if (tipo === 'rastreoReiniciar') { rastreador.reiniciar(); return; }
  if (tipo === 'rastrear') {
    self.postMessage({ id, resultado: rastreador.actualizar(datos.rgba, datos.w, datos.h) });
    return;
  }
  try {
    self.postMessage({ id, resultado: analizador.analizar(datos) });
  } catch (err) {
    self.postMessage({ id, error: String((err && err.stack) || err) });
  }
};
self.postMessage({ listo: true });
