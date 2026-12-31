// Pantalla de cámara: une la cámara, los detectores, el coach de encuadre
// (escenas y personas), la guía de poses, el zoom y los presets.
//
// Fluidez: la vista previa es el <video> mismo (el zoom es una transformación
// CSS) y el análisis de la escena corre en un Web Worker. En el hilo principal
// solo quedan el detector de objetos (cada tanto, sobre una imagen chica) y,
// en el modo Personas, el de pose.

import { aFracciones, cargarDetectorObjetos, cargarDetectorPose } from './detector.js';
import { analizar } from './encuadre.js';
import { POSES, construirPose, compararPose } from './poses.js';
import {
  PRESETS, AJUSTES, EFECTOS, MARCOS, ENDEREZAR_MAX, cssFiltro, cssCapa, revelar, revelarPixeles, textoFecha, enmarcar, componer, efectosDe,
  enderezar, medidaRevelado, estadisticas, lookAuto, presetAuto,
} from './presets.js';
import { revelarImagen, tomar, liberar, girar } from './revelado.js';
import { cuartosDeGiro } from './captura.js';
import { IPHONES, posibles, telefono, lentesDe, lenteDe, textoCamara, teleDesde } from './equipo.js';
import { abrirGaleria, nuevoId, unir, pendientes, nombresUnicos, conFecha, pedirPersistencia } from './galeria.js';
import { NOMBRES, ESTILOS } from './escena.js';
import { opcionesEncuadre, proximaOpcion, seRepite, nombrarToma, textoToma } from './opciones.js';
import { escucharGestos } from './gestos.js';
import {
  COLOR, dibujarGrilla, dibujarCaja, dibujarFantasma, dibujarEsqueleto, dibujarNivel, svgPose,
  dibujarObjetos, dibujarHorizonte, dibujarMarco, dibujarCuadro, dibujarCruz, svgIcono,
} from './dibujo.js';
import {
  rangoZoom, botonesZoom, camaraCompleta, lenteInicial, opticoPara, escalarCaja, centrada, dentroDelCampo,
  tamanoSalida, grises, parecido, magnitudGiro, suavizar, umbralQuieto,
  desvio, limitarAlCampo, decidirApuntado, guiaHacia, pasoGuia, GUIA, seguirSuave, cadaLectura,
} from './camara.js';

const $ = (id) => document.getElementById(id);
const PROPORCIONES = [['3:4', 3 / 4], ['9:16', 9 / 16], ['1:1', 1], ['4:5', 4 / 5]];
const MODOS_UI = [['escena', 'Escena'], ['personas', 'Personas']];
const PLANOS = [['cuerpo', 'Cuerpo'], ['medio', 'Medio'], ['retrato', 'Retrato']];
const PLANTILLAS = new Map(POSES.map((p) => [p.id, construirPose(p)]));
const ESPERA_AUTO = 900;      // ms quieto y bien encuadrado antes del disparo automático
const CADA_ANALISIS = 220;    // ms mínimos entre análisis de la escena
const CADA_POSE = 70;         // ms mínimos entre detecciones de pose
const MAPA_ANCHO = 64;        // ancho de la imagen chica que se analiza
const OBJETOS_ANCHO = 320;    // ancho de la imagen que ve el detector de objetos

const estado = { modo: 'escena', plano: 'cuerpo', estilo: 'recomendado', panel: false, composicion: 'centro', proporcion: 0, poseId: null, presetId: 'natural', auto: false, frontal: false, nivel: null };
try { Object.assign(estado, JSON.parse(localStorage.getItem('encuadre.prefs.v3') || '{}'), { frontal: false, nivel: null, presetId: 'natural' }); } catch { /* sin storage */ }
// El filtro no se guarda: la cámara se abre siempre natural (uno olvidado de
// otro día la dejaba oscura).
const guardarPrefs = () => {
  try {
    const { modo, plano, estilo, composicion, proporcion, poseId, auto, panel } = estado;
    localStorage.setItem('encuadre.prefs.v3', JSON.stringify({ modo, plano, estilo, composicion, proporcion, poseId, auto, panel }));
  } catch { /* sin storage */ }
};

let detObjetos = null, detPose = null, cargaPose = null;
let fuente = null;            // { el, tipo: 'video' | 'imagen' }
let flujo = null;             // MediaStream de la cámara
let pista = null;             // su pista de video
let capturador = null;        // ImageCapture de esa pista (foto en alta)
// Zoom de la lente (constraint `zoom`), si la cámara lo tiene. `actual` es el
// zoom con que se ve hoy el campo: todo lo que está en coordenadas del campo
// (vista, cuadro fijado) está medido con esa lente.
const optico = { rango: null, actual: 1, pedido: 0, cola: Promise.resolve() };
const linterna = { hay: false, prendida: false };
// Giro del teléfono suavizado (°/s), para la antitrepidación.
// `g` es la gravedad y `signo` su sentido (iOS la informa al revés que la
// norma): dicen si el teléfono está acostado al sacar la foto.
const movimiento = { giro: null, t: -1e9, g: null, signo: 1 };
let ts = 0;                   // marca de tiempo creciente para MediaPipe
let ultimoTiempoVideo = -1, imagenPendiente = false;
const tiempos = {};           // lo que muestra el medidor de velocidad
let dpr = 1, cuadroW = 1, cuadroH = 1;

// Vista actual dentro del campo (zoom y paneo digital), en coordenadas 0..1 del campo.
let vista = { x: 0, y: 0, w: 1, h: 1 };
let vistaMeta = null, vistaColocada = '';

// Modo personas.
let crudos = null, sinPersona = 0, analisis = null, ultimaPose = 0, ultimaPintaPersona = -1e9;
// Modo escena: `r` es el último resultado del análisis (ver analisis.js).
const escena = {
  r: null, objetos: [], ultimoObjetos: -1e9, cadaObjetos: 600, ultimoAnalisis: -1e9, pedirVista: false,
  dibujada: null, sucio: true, presetVisto: null, presetVeces: 0, presetSugerido: null, disponibles: '', escaneos: 0,
  // Cuadros buenos de la última búsqueda, cuál se muestra, y los ya vistos en esta escena.
  opciones: [], opcion: 0, vistas: [], firma: null,
};
const menosMovimiento = matchMedia('(prefers-reduced-motion: reduce)');

let consejoMostrado = '', consejoCandidato = '', candidatoDesde = 0;
let listoDesde = 0, ultimoDisparo = 0;
const fotos = [];
let fotoActual = 0;

const vivo = $('vivo'), lc = $('lienzoCapa');
const cc = lc.getContext('2d');
// El foco durante el zoom va en su propia capa: se dibuja una vez y la GPU la
// agranda junto con el video (ver animarVista).
const lm = document.createElement('canvas');
const cm = lm.getContext('2d', { willReadFrequently: true });
const lo = document.createElement('canvas');
const co = lo.getContext('2d');

const proporcion = () => PROPORCIONES[estado.proporcion][1];
const poseElegida = () => POSES.find((p) => p.id === estado.poseId) || null;
const presetElegido = () => PRESETS.find((p) => p.id === estado.presetId) || PRESETS[0];
const dims = () => (fuente.tipo === 'video' ? [fuente.el.videoWidth, fuente.el.videoHeight] : [fuente.el.naturalWidth, fuente.el.naturalHeight]);
const siguienteTs = () => { const t = Math.max(performance.now(), ts + 1); ts = t; return t; };

// Campo: lo máximo que ve la cámara con la proporción elegida (píxeles de la fuente).
function campo() {
  const [w, h] = dims(), r = proporcion();
  if (w / h > r) { const cw = h * r; return { x: (w - cw) / 2, y: 0, w: cw, h }; }
  const ch = w / r; return { x: 0, y: (h - ch) / 2, w, h: ch };
}
// La parte del campo que se ve y se guarda, en píxeles de la fuente.
function rectFuente(v = vista) {
  const c = campo();
  return { x: c.x + v.x * c.w, y: c.y + v.y * c.h, w: v.w * c.w, h: v.h * c.h };
}
// Zoom digital máximo según la resolución de la cámara (no bajar de ~500 px de ancho).
const zoomDigitalMax = () => (fuente ? Math.min(3, Math.max(2, campo().w / 500)) : 2);
// Zoom máximo sobre el campo actual: el digital, más lo que le quede a la lente.
const zoomMax = () => zoomDigitalMax() * (optico.rango ? Math.max(1, optico.rango.max / optico.actual) : 1);
// Zoom total (1 = la cámara principal) de una vista.
const zoomTotal = (v = vista) => optico.actual / v.w;

// ---------- Análisis en segundo plano ----------

// Manda el análisis a un Web Worker; si el navegador no puede, lo hace acá.
const analista = (() => {
  let trabajador = null, local = null, ocupado = false, n = 0, rastreoLocal = null;
  const esperas = new Map();
  const usarLocal = async () => {
    trabajador = null;
    if (!local) local = Promise.all([import('./analisis.js'), import('./gusto.js'), import('./gusto_pesos.js').catch(() => null)]).then(([a, g, p]) => a.crearAnalizador({ gusto: p && g.crearGusto(p.default) }));
    return local;
  };
  try {
    trabajador = new Worker(new URL('./trabajador.js', import.meta.url), { type: 'module' });
    trabajador.onmessage = (e) => {
      const { id, resultado, error } = e.data;
      const p = esperas.get(id);
      if (!p) return;
      esperas.delete(id);
      if (error) p.reject(new Error(error)); else p.resolve(resultado);
    };
    trabajador.onerror = (e) => {
      console.warn('Worker no disponible, analizo en el hilo principal', e.message);
      for (const p of esperas.values()) p.resolve(null);
      esperas.clear();
      usarLocal();
    };
  } catch { usarLocal(); }

  return {
    get ocupado() { return ocupado; },
    get enWorker() { return !!trabajador; },
    async pedir(datos, transferir = []) {
      ocupado = true;
      try {
        if (trabajador) {
          const id = ++n;
          return await new Promise((resolve, reject) => {
            esperas.set(id, { resolve, reject });
            trabajador.postMessage({ id, tipo: 'analizar', datos }, transferir);
          });
        }
        return (await usarLocal()).analizar(datos);
      } finally { ocupado = false; }
    },
    // Seguimiento de movimiento (también fuera del hilo principal).
    async rastrear(rgba, w, h) {
      if (trabajador) {
        const id = ++n;
        return new Promise((resolve, reject) => {
          esperas.set(id, { resolve, reject });
          trabajador.postMessage({ id, tipo: 'rastrear', datos: { rgba, w, h } }, [rgba.buffer]);
        });
      }
      if (!rastreoLocal) rastreoLocal = (await import('./rastreo.js')).crearRastreador();
      return rastreoLocal.actualizar(rgba, w, h);
    },
    reiniciarRastreo() {
      if (trabajador) trabajador.postMessage({ tipo: 'rastreoReiniciar' });
      if (rastreoLocal) rastreoLocal.reiniciar();
    },
    reiniciar() {
      if (trabajador) trabajador.postMessage({ tipo: 'reiniciar' });
      else if (local) local.then((a) => a.reiniciar());
    },
  };
})();

// ---------- Inicio y carga ----------

function dibujarPortada() {
  // Un paisaje mínimo con la toma elegida como se ve en la app: viva, y lo demás apagado.
  $('inicioFigura').innerHTML = `<svg viewBox="0 0 300 400" preserveAspectRatio="xMidYMid slice">
    <defs><linearGradient id="cieloG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b4a6b"/><stop offset=".7" stop-color="#d98a6a"/><stop offset="1" stop-color="#f2c38b"/></linearGradient></defs>
    <rect width="300" height="267" fill="url(#cieloG)"/>
    <circle cx="200" cy="140" r="16" fill="#fff3d6"/>
    <path d="M0 267 L70 228 L120 250 L185 210 L240 242 L300 225 L300 400 L0 400 Z" fill="#141418"/>
    <rect x="0" y="267" width="300" height="133" fill="#0d0d10" opacity=".55"/>
    <g stroke="#ffffff30" stroke-width="1"><line x1="100" y1="0" x2="100" y2="400"/><line x1="200" y1="0" x2="200" y2="400"/><line x1="0" y1="133" x2="300" y2="133"/><line x1="0" y1="267" x2="300" y2="267"/></g>
    <path d="M0 0H300V400H0Z M136 76a14 14 0 0 0-14 14V246a14 14 0 0 0 14 14H252a14 14 0 0 0 14-14V90a14 14 0 0 0-14-14Z" fill="#000" fill-opacity=".6" fill-rule="evenodd"/>
  </svg>`;
}

function avisar(texto, error = false) {
  const e = $('estadoCarga');
  e.textContent = texto;
  e.classList.toggle('error', error);
}

// En la primera visita, la IA se carga recién cuando el service worker controla
// la página (hasta 4 s): así los modelos pasan por él, se guardan para usarlos
// sin internet y no se bajan dos veces.
function esperarServiceWorker() {
  const sw = navigator.serviceWorker;
  if (!sw || location.protocol === 'file:' || sw.controller) return Promise.resolve();
  return new Promise((ok) => {
    sw.addEventListener('controllerchange', ok, { once: true });
    setTimeout(ok, 4000);
  });
}

avisar('Cargando el motor de visión…');
const inicioIA = performance.now();
const cargaObjetos = esperarServiceWorker().then(() => cargarDetectorObjetos())
  .then((d) => { detObjetos = d; tiempos.cargaIA = performance.now() - inicioIA; if (!$('estadoCarga').classList.contains('error')) avisar(navigator.onLine === false ? 'Sin internet: la app funciona igual.' : 'Listo: todo pasa en tu teléfono, sin cuenta.'); })
  .catch((e) => { console.error(e); avisar('No pude cargar el detector de objetos: igual analizo la imagen.', true); });
// El de pose solo se carga si se usa el modo Personas.
function pedirPose() {
  if (!cargaPose) {
    cargaPose = cargaObjetos.then(() => cargarDetectorPose())
      .then((d) => { detPose = d; })
      .catch((e) => { console.error(e); });
  }
  return cargaPose;
}

async function abrirCamara() {
  pedirSensores();
  try {
    await iniciarCamara();
    mostrarCamara();
  } catch (e) {
    console.error(e);
    if (!window.isSecureContext) avisar('La cámara solo funciona por https:// o en localhost.', true);
    else if (e.name === 'NotAllowedError') {
      avisar(esIOS ? 'Falta el permiso de la cámara. Tocá de nuevo y elegí Permitir. Si no te pregunta: Ajustes → Apps → Safari → Cámara → Permitir.'
        : 'Falta el permiso de la cámara. Tocá de nuevo y elegí Permitir. Si no te pregunta, activala en el candado de la barra de direcciones.', true);
      $('abrirCamara').textContent = 'Probar de nuevo';
    } else if (e.name === 'NotReadableError') avisar('Otra app está usando la cámara. Cerrala y probá de nuevo.', true);
    else avisar('No pude abrir la cámara: ' + e.message, true);
  }
}

// Cada pedido de cámara tiene su número: si mientras esperaba llegó otro
// (doble toque en girar, volver de segundo plano), el viejo se descarta y se
// para, así no queda ninguna cámara prendida sin dueño.
let generacion = 0;
async function iniciarCamara() {
  const gen = ++generacion;
  pararFlujo();
  // Siempre un <video> nuevo: Safari 27 muestra mal el tamaño de la vista si al
  // mismo se le cambia un stream de cámara por otro (bug de WebKit 330932).
  const video = document.createElement('video');
  video.playsInline = true; video.muted = true; video.setAttribute('playsinline', ''); video.setAttribute('muted', '');
  let nuevo;
  try {
    nuevo = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { ...(camaraElegida && !estado.frontal ? { deviceId: { ideal: camaraElegida } } : {}), facingMode: estado.frontal ? 'user' : 'environment', width: { ideal: 1920 }, height: { ideal: 1440 } },
    });
  } catch (e) {
    // Compus sin cámara trasera o con cámaras virtuales: cualquier cámara sirve.
    if (gen !== generacion) return;
    if (e.name !== 'NotFoundError' && e.name !== 'OverconstrainedError') throw e;
    nuevo = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
  }
  if (gen !== generacion) { nuevo.getTracks().forEach((t) => t.stop()); return; }
  flujo = nuevo;
  prepararPista(flujo.getVideoTracks()[0]);
  await conPlazo(mirarEquipo(), 800);
  if (gen !== generacion) return;
  if (await pasarACamaraCompleta()) { if (gen === generacion) await iniciarCamara(); return; }
  await ponerLenteInicial();
  if (gen !== generacion) return;
  video.srcObject = flujo;
  vigilarTamano(video);
  await reproducir(video);
  if (gen === generacion) usarFuente({ el: video, tipo: 'video' });
}

// El iPhone tiene una cámara "triple" (o doble) que junta todas las lentes y
// cambia sola entre ellas según el zoom. Si el navegador abrió otra, se pasa a
// esa, una sola vez, y queda anotada para abrirla directo.
let camaraElegida = '', camaraProbada = false;
try { camaraElegida = localStorage.getItem('encuadre.camara') || ''; } catch { /* sin storage */ }
async function pasarACamaraCompleta() {
  if (camaraProbada || estado.frontal || !pista || (optico.rango && optico.rango.min < 0.99)) return false;
  camaraProbada = true;
  const otra = camaraCompleta(equipo.camaras, pista.getSettings().deviceId);
  if (!otra) return false;
  camaraElegida = otra;
  try { localStorage.setItem('encuadre.camara', otra); } catch { /* sin storage */ }
  return true;
}

// Escena mira con la lente más abierta (0,5×): entra más escena, el cuadro se ve
// chico y hay lugar para acercarse con las otras lentes. Personas, con la principal.
const lenteBase = () => lenteInicial(optico.rango, estado.modo === 'escena' && !estado.frontal);
async function ponerLenteInicial() {
  const t = pista, z = lenteBase();
  if (!t || !optico.rango || Math.abs(optico.actual - z) < 0.01) return;
  try {
    await conPlazo(t.applyConstraints(restricciones({ zoom: z })), 1500);
    if (t !== pista) return;
    const real = t.getSettings().zoom;
    optico.actual = typeof real === 'number' && real > 0 ? real : z;
  } catch (e) { console.warn('No pude poner la lente inicial', e); }
}
// De vuelta a la vista abierta, sin zoom. Devuelve si sigue vigente.
async function volverALaBase() {
  if (optico.rango && !(await irALente(lenteBase()))) return false;
  const id = optico.pedido;
  if (vista.w < 0.99) { vistaMeta = { x: 0, y: 0, w: 1, h: 1 }; await finDeVista(id); }
  return id === optico.pedido;
}

function pararFlujo() {
  if (flujo) flujo.getTracks().forEach((t) => t.stop());
  flujo = null; pista = null; capturador = null;
  optico.rango = null; optico.actual = 1; optico.pedido++;
  linterna.hay = linterna.prendida = false;
  pintarLinterna();
}

// Si el navegador no deja reproducir (iOS a veces, al volver a la app), se
// pide un toque: con un gesto del usuario sí deja.
async function reproducir(video) {
  try {
    // play() puede quedar colgado (iOS al volver a la app): con plazo.
    await Promise.race([video.play(), espera(3000).then(() => { throw new Error('play() no responde'); })]);
    $('reactivar').hidden = true;
  } catch (e) {
    if (e.name === 'AbortError') return; // se cambió la fuente mientras tanto
    console.warn('No pude reproducir la cámara', e);
    $('reactivar').hidden = false;
  }
}

// Lo que puede la cámara: zoom de lente y linterna. Sin eso, todo queda como antes.
function prepararPista(t) {
  pista = t || null;
  if (!pista) return;
  let cap = {};
  try { cap = pista.getCapabilities ? pista.getCapabilities() : {}; } catch { /* Firefox viejo */ }
  optico.rango = rangoZoom(cap.zoom);
  if (optico.rango) {
    const z = pista.getSettings().zoom;
    if (typeof z === 'number' && z > 0) optico.actual = z;
  }
  linterna.hay = cap.torch === true || (Array.isArray(cap.torch) && cap.torch.includes(true));
  pintarLinterna();
  // En iOS, al volver de segundo plano la pista puede terminar o quedar muda.
  pista.addEventListener('ended', () => revisarCamara());
  pista.addEventListener('mute', () => revisarCamara());
}

// Si cambia el tamaño del video (rotó, o la cámara cambió de formato) las
// coordenadas del campo ya no valen: se empieza de cero.
function vigilarTamano(video) {
  if (video.dataset.vigilado) return;
  video.dataset.vigilado = '1';
  let antes = '';
  video.addEventListener('resize', () => {
    const t = `${video.videoWidth}x${video.videoHeight}`;
    if (antes && t !== antes && fuente && fuente.el === video) reiniciarAnalisis();
    antes = t;
  });
}

// ---------- Cámara a prueba de segundo plano ----------
//
// iOS (sobre todo la app instalada) al volver de otra app o de la pantalla
// bloqueada puede dejar la pista terminada o muda y el video en negro. Se
// reabre solo si hace falta: cortar y pedir la cámara de más puede volver a
// pedir el permiso.
let revisando = false, reabriendo = false;
const camaraEnUso = () => !document.hidden && fuente && fuente.tipo === 'video' && !$('camara').hidden && !$('visor').open;
async function revisarCamara() {
  if (revisando || reabriendo || !camaraEnUso()) return;
  const t = pista;
  if (!t) return;
  revisando = true;
  try {
    // Muda puede ser un instante (iOS la silencia al sacar la foto o al
    // cambiar de formato): se espera antes de reabrir.
    if (t.readyState === 'live' && t.muted) {
      await espera(800);
      if (t !== pista || !camaraEnUso() || disparando) return;
    }
    if (t.readyState === 'ended' || t.muted) await reabrir();
    else if (fuente.el.paused) await reproducir(fuente.el);
  } finally { revisando = false; }
}
async function reabrir() {
  reabriendo = true;
  try { await iniciarCamara(); } catch (e) { console.error(e); $('reactivar').hidden = false; } finally { reabriendo = false; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) revisarCamara(); });
window.addEventListener('pageshow', () => revisarCamara());

async function abrirFoto(archivo) {
  const img = new Image();
  img.src = URL.createObjectURL(archivo);
  try { await img.decode(); } finally { URL.revokeObjectURL(img.src); }
  generacion++; // un pedido de cámara en curso ya no vale
  pararFlujo();
  estado.frontal = false;
  usarFuente({ el: img, tipo: 'imagen' });
  mostrarCamara();
}

function usarFuente(f) {
  if (fuente && fuente.el !== f.el) { fuente.el.remove(); if (fuente.tipo === 'video') fuente.el.srcObject = null; }
  fuente = f;
  if (f.el.parentNode !== vivo) vivo.append(f.el);
  vivo.classList.toggle('espejo', estado.frontal);
  reiniciarAnalisis();
  if (medidor.abierto) contarVideo();
}

function reiniciarAnalisis() {
  vista = { x: 0, y: 0, w: 1, h: 1 }; vistaMeta = null; vistaColocada = '';
  optico.pedido++; // un cambio de lente a medias ya no mueve la vista
  crudos = null; ultimoTiempoVideo = -1; imagenPendiente = true;
  Object.assign(escena, { r: null, objetos: [], ultimoObjetos: -1e9, ultimoAnalisis: -1e9, pedirVista: false, dibujada: null, sucio: true, presetVisto: null, presetVeces: 0 });
  olvidarEscena();
  analista.reiniciar();
  escena.escaneos++; // una búsqueda en curso ya no vale
  if (fijar.fase !== 'libre') { cambiarFase('libre'); fijar.caja = fijar.objetivo = fijar.arrastre = null; }
  pintarZooms();
}

function mostrarCamara() {
  $('inicio').hidden = true;
  $('camara').hidden = false;
  ajustarCuadro();
  pintarZooms();
  if (estado.modo === 'personas') pedirPose();
}

// ---------- Sensores (nivel) ----------

function pedirSensores() {
  const DM = window.DeviceMotionEvent;
  if (DM && typeof DM.requestPermission === 'function') {
    DM.requestPermission().then((r) => { if (r === 'granted') escucharMovimiento(); }).catch(() => {});
  } else escucharMovimiento();
}

let escuchando = false;
function escucharMovimiento() {
  if (escuchando) return;
  escuchando = true;
  window.addEventListener('devicemotion', (e) => {
    const giro = magnitudGiro(e.rotationRate);
    if (giro !== null) {
      const t = performance.now();
      movimiento.giro = suavizar(movimiento.giro, giro, t - movimiento.t);
      movimiento.t = t;
    }
    const g = e.accelerationIncludingGravity;
    if (!g || g.x === null || g.y === null) return;
    movimiento.g = { x: g.x, y: g.y };
    // Nadie apunta con el teléfono cabeza abajo: parado, `y` dice el sentido.
    if (Math.abs(g.y) > 7) movimiento.signo = Math.sign(g.y);
    let a = (Math.atan2(g.x, g.y) * 180) / Math.PI;
    if (a > 90) a -= 180;
    if (a < -90) a += 180;
    // Acostado sobre la mesa o en horizontal: el nivel no aplica.
    if (Math.abs(g.z || 0) > 7.5 || Math.abs(a) > 45) {
      if (estado.nivel !== null) escena.sucio = true;
      estado.nivel = null; return;
    }
    const antes = estado.nivel;
    estado.nivel = antes === null ? a : antes * 0.8 + a * 0.2;
    // Contra lo último dibujado (los cambios de a un evento son siempre chicos).
    // Derecho (hasta 3°) se ve siempre igual: no hace falta redibujar.
    const p = escena.nivelPintado, n = estado.nivel;
    if (typeof p !== 'number' || (Math.abs(n) > 3 ? Math.abs(n - p) > 0.4 : Math.abs(p) > 3)) escena.sucio = true;
  });
}

// ---------- Bucle principal ----------

function ajustarCuadro() {
  const caja = $('escenario').getBoundingClientRect();
  const r = proporcion();
  const margen = 0;
  let w = Math.min(caja.width - margen * 2, (caja.height - margen * 2) * r);
  let h = w / r;
  w = Math.max(1, Math.floor(w)); h = Math.max(1, Math.floor(h));
  const cuadro = $('cuadro');
  cuadro.style.width = w + 'px';
  cuadro.style.height = h + 'px';
  cuadroW = w; cuadroH = h;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  lc.width = Math.round(w * dpr); lc.height = Math.round(h * dpr);
  vistaColocada = ''; escena.sucio = true;
}
new ResizeObserver(ajustarCuadro).observe($('escenario'));

// Transformación del video para que la parte `v` del campo llene el cuadro.
function transformDe(v) {
  const r = rectFuente(v), s = cuadroW / r.w;
  return `translate3d(${(-r.x * s).toFixed(2)}px,${(-r.y * s).toFixed(2)}px,0) scale(${s.toFixed(5)})`;
}
function colocarVista() {
  // Durante el zoom, al video lo mueve la GPU (ver animarVista).
  if (animacion && animacion.gpu) return;
  const [sw, sh] = dims();
  const t = transformDe(vista);
  const clave = `${sw}x${sh} ${t}`;
  if (clave === vistaColocada) return;
  vistaColocada = clave;
  const el = fuente.el;
  el.style.width = sw + 'px'; el.style.height = sh + 'px';
  el.style.transform = t;
}

// Animación de zoom por tiempo (no por cuadro): tarda lo mismo en un celular
// lento. Arranca y frena suave, y el tamaño cambia en escala logarítmica para
// que el acercamiento se sienta parejo, como el zoom de la cámara del iPhone.
let animacion = null;
const suave = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
function duracionZoom(a, b) {
  const salto = Math.abs(Math.log2(b.w / a.w));
  const corrimiento = Math.hypot(b.x + b.w / 2 - a.x - a.w / 2, b.y + b.h / 2 - a.y - a.h / 2);
  return Math.min(1600, Math.max(450, 900 * salto + 700 * corrimiento + (salto > 0.05 ? 500 : 250)));
}
// La vista a mitad de camino (e de 0 a 1). El tamaño cambia en escala
// logarítmica y la posición acompaña al tamaño: así se acerca hacia un punto
// fijo de la imagen, sin correrse de costado.
function vistaEntre(a, b, e) {
  const w = a.w * Math.pow(b.w / a.w, e), h = a.h * Math.pow(b.h / a.h, e);
  const k = Math.abs(b.w - a.w) > 0.02 ? (w - a.w) / (b.w - a.w) : e;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w, h };
}
function soltarAnimacion() {
  if (animacion && animacion.gpu) { animacion.gpu.cancel(); vistaColocada = ''; }
  animacion = null;
}
function animarVista(ahora) {
  if (!vistaMeta) { if (animacion) soltarAnimacion(); return; }
  if (!animacion || animacion.meta !== vistaMeta || animacion.el !== fuente.el || animacion.ancho !== cuadroW) {
    soltarAnimacion();
    const desde = { ...vista }, meta = vistaMeta, dur = duracionZoom(desde, meta), el = fuente.el;
    colocarVista();
    animacion = { desde, meta, t0: ahora, dur, el, ancho: cuadroW, gpu: null };
    escena.sucio = true;
    // El movimiento completo se le entrega de una al navegador, que lo corre
    // en la GPU: aunque JavaScript esté ocupado, el zoom no se traba.
    if (el.animate) {
      try {
        const pasos = [];
        for (let i = 0; i <= 30; i++) pasos.push({ transform: transformDe(vistaEntre(desde, meta, suave(i / 30))) });
        animacion.gpu = el.animate(pasos, { duration: dur, fill: 'forwards' });
        animacion.gpu.startTime = ahora; // mismo reloj que requestAnimationFrame
      } catch { animacion.gpu = null; }
    }
  }
  const t = Math.min(1, Math.max(0, (ahora - animacion.t0) / animacion.dur));
  vista = vistaEntre(animacion.desde, animacion.meta, suave(t));
  // Durante el zoom no hay nada dibujado sobre la escena: no se redibuja.
  if (estado.modo !== 'escena') escena.sucio = true;
  if (t >= 1) {
    vista = { ...vistaMeta }; vistaMeta = null;
    soltarAnimacion(); pintarZooms();
    escena.sucio = true;
    escena.pedirVista = true; // el consejo depende de la vista: recalcularlo ya
  }
}

// ---------- Medidor de velocidad ----------
//
// En el panel (la flechita de arriba): muestra en vivo qué tan rápido va la app
// en este teléfono. Los tiempos se anotan siempre (no cuesta nada); los cuadros
// por segundo, solo con el medidor abierto.
const medidor = { abierto: false, desde: 0, cuadros: 0, peor: 0, antes: 0, video: 0 };
function alternarMedidor() {
  medidor.abierto = !medidor.abierto;
  Object.assign(medidor, { desde: 0, cuadros: 0, peor: 0, antes: 0, video: 0 });
  $('medidor').hidden = !medidor.abierto;
  $('botonMedidor').setAttribute('aria-pressed', medidor.abierto);
  if (medidor.abierto) contarVideo();
}
function contarVideo() {
  const v = fuente && fuente.el;
  if (!medidor.abierto) return;
  if (!v || !v.requestVideoFrameCallback) { setTimeout(contarVideo, 500); return; }
  v.requestVideoFrameCallback(() => { if (fuente.el === v) { medidor.video++; contarVideo(); } });
}
function medir(ahora) {
  const m = medidor;
  if (m.antes) { m.cuadros++; m.peor = Math.max(m.peor, ahora - m.antes); }
  m.antes = ahora;
  if (!m.desde) { m.desde = ahora; return; }
  const dt = ahora - m.desde;
  if (dt < 1000) return;
  const ms = (v) => (v === undefined ? '–' : `${Math.round(v)} ms`), porS = (n) => Math.round((n * 1000) / dt);
  const [w, h] = fuente ? dims() : [0, 0];
  // Cuánto del total fue el detector, y en cuántas pasadas (ver MOSAICO).
  const detalle = (b) => (b ? `objetos ${ms(b.objetos)} en ${b.pasadas}` : 'todavía no');
  // Con el modo de bajo consumo (o el teléfono muy caliente) iOS baja la
  // pantalla a 30 por segundo, y desde la app no se puede evitar.
  const mitad = fuente && porS(m.cuadros) >= 24 && porS(m.cuadros) <= 36;
  $('medidor').textContent = [
    `Pantalla: ${porS(m.cuadros)} por segundo (peor ${Math.round(m.peor)} ms)`,
    ...(mitad ? ['  30 por segundo: ¿batería en bajo consumo?'] : []),
    `Cámara: ${porS(m.video)} por segundo, ${w}×${h}`,
    `Leer la cámara: ${ms(tiempos.lectura)}`,
    `Buscar, primera vez: ${ms(tiempos.primera?.total)} (${detalle(tiempos.primera)})`,
    `Buscar, última: ${ms(tiempos.ultima?.total)} (${detalle(tiempos.ultima)})`,
    `Foto: ${ms(tiempos.disparo)} (captura ${ms(tiempos.captura)}) ${tiempos.foto || ''}`,
    `Lente: ${optico.rango ? `${optico.rango.min} a ${optico.rango.max}` : 'no'}`,
    `IA: ${detObjetos ? `${detObjetos.delegado || 'sí'}, ${detObjetos.modelo}, lista en ${ms(tiempos.cargaIA)}` : 'no'}`,
  ].join('\n');
  Object.assign(m, { desde: ahora, cuadros: 0, peor: 0, video: 0 });
}

function bucle(ahora) {
  requestAnimationFrame(bucle);
  if (medidor.abierto) medir(ahora);
  // Con el editor abierto la cámara no analiza ni dispara (el stream sigue).
  if (!fuente || $('camara').hidden || $('visor').open) return;
  const [w, h] = dims();
  if (!w || !h) return;
  animarVista(ahora);
  colocarVista();
  const cuadroNuevo = fuente.tipo === 'video' ? fuente.el.currentTime !== ultimoTiempoVideo : imagenPendiente;
  if (estado.modo === 'escena') {
    cicloEscena(ahora, cuadroNuevo);
    pintarEscena(ahora);
  } else {
    let nueva = false;
    if (detPose && cuadroNuevo && (fuente.tipo === 'imagen' || ahora - ultimaPose > CADA_POSE)) {
      ultimoTiempoVideo = fuente.el.currentTime; imagenPendiente = false; ultimaPose = ahora; nueva = true;
      try { procesarPose(detPose.detectForVideo(fuente.el, siguienteTs())); } catch (e) { console.error(e); }
    }
    // Sin una pose nueva no hay qué redibujar en cada cuadro de pantalla (el
    // consejo y el disparo automático sí llevan tiempo: cada tanto igual).
    if (nueva || escena.sucio || (estado.auto && listoDesde) || ahora - ultimaPintaPersona > 120) {
      ultimaPintaPersona = ahora; escena.sucio = false;
      pintarPersona(crudos ? aCuadro(w, h, rectFuente()) : null, ahora);
    }
  }
}

// ---------- Modo Escena ----------

// Copia chica del campo, de un solo cuadro: de acá salen la imagen del detector
// y la del análisis. Pasar un cuadro de la cámara a un canvas es lo caro (se
// convierte entero aunque el canvas sea chico), así que se hace una vez.
function tomarCuadro() {
  const c = campo(), t0 = performance.now();
  // Con la ultra gran angular todo se ve a la mitad: se lee con más detalle.
  const OW = amplia() ? 512 : OBJETOS_ANCHO, OH = Math.round(OW / proporcion());
  if (lo.width !== OW || lo.height !== OH) { lo.width = OW; lo.height = OH; }
  co.drawImage(fuente.el, c.x, c.y, c.w, c.h, 0, 0, OW, OH);
  const MW = amplia() ? Math.round(MAPA_ANCHO / optico.actual) : MAPA_ANCHO, MH = Math.round(MW / proporcion());
  if (lm.width !== MW || lm.height !== MH) { lm.width = MW; lm.height = MH; }
  cm.imageSmoothingQuality = 'high';
  cm.drawImage(lo, 0, 0, MW, MH);
  const px = cm.getImageData(0, 0, MW, MH).data;
  tiempos.lectura = performance.now() - t0;
  return { px, w: MW, h: MH, anchoCampo: c.w, imagen: { rgba: co.getImageData(0, 0, OW, OH).data, w: OW, h: OH } };
}

// Detector de objetos sobre esa copia: menos datos para pasar
// y las cajas salen directo en coordenadas del campo. Corre en paralelo (en un
// Worker si se pudo): el análisis usa los últimos objetos que haya.
let detectandoObjetos = false;
function detectarObjetos(ahora) {
  const OW = lo.width, OH = lo.height;
  const imagen = co.getImageData(0, 0, OW, OH);
  const t0 = performance.now(), fuenteAntes = fuente;
  detectandoObjetos = true; escena.ultimoObjetos = ahora;
  return detObjetos.detectar(imagen).then((lista) => {
    if (fuente !== fuenteAntes) return;
    escena.objetos = lista.map((o) => ({ ...aFracciones(o, OW, OH), nombre: NOMBRES[o.categoria] || o.categoria }))
      .filter((o) => o.x < 1 && o.y < 1 && o.x + o.w > 0 && o.y + o.h > 0);
    // Cada cuánto: según lo que tarde en este equipo (entre 0,3 y 1,5 s).
    const dt = performance.now() - t0;
    escena.cadaObjetos = Math.min(1500, Math.max(300, escena.cadaObjetos * 0.7 + dt * (detObjetos.enWorker ? 3 : 12) * 0.3));
  }).catch((e) => console.error(e)).finally(() => { detectandoObjetos = false; });
}

// La IA no corre sola: solo cuando se toca ✦ (ver escanear). Acá solo el
// cuadro fijado (seguimiento y zoom).
function cicloEscena(ahora) {
  cicloFijar(ahora);
}

async function recibir(promesa) {
  let r;
  try { r = await promesa; } catch (e) { console.error(e); return; }
  if (!r) return null;
  escena.r = r; escena.sucio = true; escena.recibidoEn = performance.now();
  // Filtro sugerido para esta escena: queda marcado en el panel, nada más.
  const id = r.preset ? r.preset.id : null;
  if (id !== escena.presetSugerido) { escena.presetSugerido = id; pintarControles(); }
  const disp = r.disponibles.join(',');
  if (disp !== escena.disponibles) { escena.disponibles = disp; pintarControles(); }
  return r;
}

// Del campo a la vista en pantalla (con espejo para la cámara frontal).
function aVista(o) {
  let x = (o.x - vista.x) / vista.w;
  const y = (o.y - vista.y) / vista.h, w = o.w / vista.w, h = o.h / vista.h;
  if (estado.frontal) x = 1 - x - w;
  return { ...o, x, y, w, h };
}
// De la pantalla (0..1 del cuadro) al campo.
function aCampo(u, v) {
  if (estado.frontal) u = 1 - u;
  return [vista.x + u * vista.w, vista.y + v * vista.h];
}

// ---------- Escanear, ajustar y fijar ----------
//
// libre       → análisis continuo; el consejo dice cómo mejorar y el botón ✦ brilla.
// escaneando  → ✦ tocado: se espera un análisis nuevo (con una barrida en pantalla).
// ajustando   → aparece el cuadro sugerido; la esquina cambia el tamaño (= zoom),
//               arrastrarlo lo mueve; al soltar se reacomoda y se fija.
// fijado      → la vista hace zoom al cuadro y lo sigue aunque se mueva la mano
//               (seguimiento de movimiento); si el cuadro se sale de lo que ve
//               la cámara, indica hacia dónde moverla.

const lt = document.createElement('canvas');
const ct = lt.getContext('2d', { willReadFrequently: true });
const amplia = () => fuente.tipo === 'video' && optico.actual < 0.8; // se ve con la ultra gran angular
const RASTREO_ANCHO = 80, CADA_RASTREO = 90;
const fijar = { fase: 'libre', desde: 0, caja: null, base: null, objetivo: null, arrastre: null, ultimaInteraccion: 0, ultimoRastreo: 0, pedidoDesde: 0, apuntando: false, guia: null, corrido: { x: 0, y: 0 }, mov: { x: 0, y: 0 }, lente: false, epoca: 0, pedido: 0 };

function cambiarFase(fase) {
  fijar.fase = fase; fijar.desde = performance.now(); escena.sucio = true; consejoMostrado = '';
  const b = $('botonEscanear');
  const activo = fase !== 'libre';
  b.classList.toggle('buscando', fase === 'escaneando');
  b.classList.toggle('activo', activo && fase !== 'escaneando');
  b.setAttribute('aria-label', fase === 'escaneando' ? 'Cancelar la búsqueda' : activo ? 'Soltar el cuadro' : 'Buscar la mejor foto');
}

// Tocar ✦: recién acá trabaja la IA, una sola vez. Detecta objetos, analiza
// el cuadro actual, y fija la mejor foto (con su zoom) o guía hacia ella.
// Tocar de nuevo (✕) suelta el cuadro y vuelve a la cámara normal.
const BARRIDA_MIN = 450;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
async function escanear() {
  if (estado.modo !== 'escena' || !fuente) return;
  if (fijar.fase !== 'libre') { soltarFijado(); return; }
  cambiarFase('escaneando');
  const id = ++escena.escaneos, t0 = performance.now();
  const vigente = () => escena.escaneos === id && fijar.fase === 'escaneando' && estado.modo === 'escena';
  // Siempre se busca con la vista abierta, aunque antes hubiera zoom.
  if (fuente.tipo === 'video' && ((optico.rango && Math.abs(optico.actual - lenteBase()) > 0.01) || vista.w < 0.99)) {
    await volverALaBase();
    if (!vigente()) return;
  }
  // El análisis queda medido con esta lente y esta vista (para reusarlo después).
  escena.opticoEscaneo = optico.actual; escena.vistaEscaneo = { ...(vistaMeta || vista) }; escena.zoomMaxEscaneo = zoomMax();
  try {
    analista.reiniciar(); // cada búsqueda empieza de cero
    escena.objetos = [];
    const toma = tomarCuadro();
    // Desde este cuadro se sigue el movimiento de la mano: cuando la búsqueda
    // termine, el foco cae sobre lo que se eligió y no donde estaba al tocar.
    analista.reiniciarRastreo(); fijar.epocaToma = ++fijar.epoca; fijar.mov = { x: 0, y: 0 }; fijar.corrido = { x: 0, y: 0 }; fijar.objetivo = null;
    fijar.ultimoRastreo = -1e9; rastrear(t0);
    // Con plazo: si el detector se cuelga, se sigue solo con la imagen. La
    // primera detección arma el modelo y tarda más: se le da más margen para
    // que el primer toque no salga sin objetos.
    if (detObjetos) {
      const plazo = escena.detecto ? 3000 : 10000;
      if (await Promise.race([detectarObjetos(t0).then(() => true), espera(plazo).then(() => false)])) escena.detecto = true;
    }
    if (!vigente()) return;
    tiempos.deteccion = performance.now() - t0;
    // La misma escena que recién: lo que ya se mostró no se repite.
    const firma = grises(toma.px);
    if (!mismaEscena(firma)) escena.vistas = [];
    escena.firma = { gris: firma, lente: optico.actual };
    // La red del gusto mira la misma imagen que el detector.
    const r = await recibir(analista.pedir({ imagen: toma.imagen, vista: escena.vistaEscaneo, zoomMax: escena.zoomMaxEscaneo, estilo: estado.estilo, nivel: estado.nivel, rgba: toma.px, w: toma.w, h: toma.h, objetos: escena.objetos, suavizar: false, afuera: 0, anchoCampo: toma.anchoCampo, base: amplia() ? optico.actual : 1, tele: fuente.tipo === 'video' && optico.rango ? teleDesde(miTelefono(), optico.rango.max) : 0 }, [toma.px.buffer, toma.imagen.rgba.buffer]));
    if (!vigente()) return;
    if (!r) throw new Error('sin resultado');
    const total = performance.now() - t0;
    if (detObjetos) {
      const b = { total, objetos: tiempos.deteccion, pasadas: detObjetos.pasadas || 0 };
      if (tiempos.primera) tiempos.ultima = b; else tiempos.primera = b;
    }
    // La barrida se ve un momento aunque el análisis sea rapidísimo.
    const falta = BARRIDA_MIN - (performance.now() - t0);
    if (falta > 0) await espera(falta);
    if (!vigente()) return;
    escena.opciones = opcionesEncuadre(r, escena.vistaEscaneo);
    escena.opcion = proximaOpcion(escena.opciones, escena.vistas);
    proponerCuadro(r, escena.opciones[escena.opcion]);
    fijarCuadro({ epocaToma: fijar.epocaToma });
  } catch (e) {
    console.error(e);
    if (vigente()) { cambiarFase('libre'); vistaMeta = { x: 0, y: 0, w: 1, h: 1 }; }
  }
}

// ---------- Otra opción de la misma escena ----------

function olvidarEscena() { escena.opciones = []; escena.opcion = 0; escena.vistas = []; escena.firma = null; }

// ¿La cámara sigue viendo lo mismo que en la última búsqueda? Compara dos
// imágenes de 64 px: una lectura por toque, nunca de forma continua.
function mismaEscena(ahora) {
  const f = escena.firma;
  if (!f || f.gris.length !== ahora.length || Math.abs(optico.actual / f.lente - 1) > 0.01) return false;
  return parecido(f.gris, ahora).r > 0.8;
}
function firmaActual() {
  const c = campo();
  cm.drawImage(fuente.el, c.x, c.y, c.w, c.h, 0, 0, lm.width, lm.height);
  return grises(cm.getImageData(0, 0, lm.width, lm.height).data);
}

// "✦ Otra": pasa al siguiente cuadro bueno, sin volver a buscar. Si había un
// aviso (sin sujeto, poca luz…) o la cámara ya apunta a otro lado, busca de nuevo.
// Las opciones están medidas con la lente de la búsqueda: antes se vuelve a ella.
async function volverALaBusqueda() {
  const id = fijar.pedido;
  if (fuente.tipo !== 'video' || !optico.rango || Math.abs(optico.actual / escena.opticoEscaneo - 1) < 0.01) return true;
  return (await irALente(escena.opticoEscaneo)) && id === fijar.pedido;
}
async function otraOpcion() {
  if (fijar.fase !== 'fijado' || !(await volverALaBusqueda()) || fijar.fase !== 'fijado') return;
  const n = escena.opciones.length;
  if (fijar.aviso || n < 2 || (fuente.tipo === 'video' && !mismaEscena(firmaActual()))) { soltarFijado(); escanear(); return; }
  escena.opcion = (escena.opcion + 1) % n;
  const o = escena.opciones[escena.opcion];
  // En una foto ya acercada, la vista va directo de un cuadro al otro. Con la
  // cámara vuelve a 1× y se apunta de nuevo: la vista no se corre sola.
  const directo = fuente.tipo !== 'video' && fijar.entrado && !fijar.apuntando;
  sumarCorrido();
  proponerCuadro(escena.r, { ...o, caja: correr(deEscaneo(o.caja)) });
  fijarCuadro({ directo });
}

let otraPintada = '';
function pintarOtra() {
  const b = $('botonOtra'), fijado = fijar.fase === 'fijado';
  const n = escena.opciones.length, aviso = fijado && !!consejoFijado().aviso;
  const clave = !fijado || (n < 2 && !aviso) ? '' : aviso ? 'aviso' : `${escena.opcion}/${n}`;
  if (clave === otraPintada) return;
  otraPintada = clave;
  b.hidden = !clave;
  b.classList.toggle('de-nuevo', aviso);
  if (aviso) { b.textContent = 'Buscar de nuevo'; b.removeAttribute('aria-label'); return; }
  b.innerHTML = `<span>Otra</span><i aria-hidden="true">${escena.opciones.map((_, i) => `<u${i === escena.opcion ? ' class="actual"' : ''}></u>`).join('')}</i>`;
  b.setAttribute('aria-label', `Ver otro encuadre (${escena.opcion + 1} de ${n})`);
}

function soltarFijado() {
  cambiarFase('libre');
  fijar.caja = fijar.objetivo = fijar.arrastre = null;
  fijar.apuntando = false; fijar.guia = null; fijar.refirmar = false;
  vistaMeta = { x: 0, y: 0, w: 1, h: 1 };
  // Con lente: vuelve a la vista abierta, como el zoom digital vuelve a 1×.
  if (optico.rango) {
    irALente(lenteBase()).then((vigente) => { if (vigente && fijar.fase === 'libre') vistaMeta = { x: 0, y: 0, w: 1, h: 1 }; });
  }
}

// El análisis del último escaneo está medido con la lente de ese momento.
const aEscaneo = (c) => escalarCaja(c, (escena.opticoEscaneo || optico.actual) / optico.actual);
const deEscaneo = (c) => c && escalarCaja(c, optico.actual / (escena.opticoEscaneo || optico.actual));

// Cuánto se corrió la escena desde el escaneo por mover el celular (al apuntar):
// las otras opciones y el refinado siguen en las coordenadas del escaneo.
const correr = (c, s = 1) => c && { ...c, x: c.x + s * fijar.corrido.x, y: c.y + s * fijar.corrido.y };
function sumarCorrido() {
  fijar.corrido = { x: fijar.corrido.x + fijar.mov.x, y: fijar.corrido.y + fijar.mov.y };
  fijar.mov = { x: 0, y: 0 };
}

// Cambiar de estilo con un cuadro fijado: se recalcula con el mismo análisis
// (sin volver a mirar) y se propone el cuadro del estilo nuevo.
async function reproponer() {
  if (estado.modo !== 'escena' || fijar.fase === 'libre' || fijar.fase === 'escaneando' || !escena.vistaEscaneo) return;
  if (!(await volverALaBusqueda())) return;
  const id = ++escena.escaneos;
  const r = await recibir(analista.pedir({ vista: escena.vistaEscaneo, zoomMax: escena.zoomMaxEscaneo, estilo: estado.estilo, nivel: estado.nivel, afuera: 0 }));
  if (!r || id !== escena.escaneos || estado.modo !== 'escena' || fijar.fase === 'libre' || fijar.fase === 'escaneando') return;
  escena.opciones = opcionesEncuadre(r, escena.vistaEscaneo);
  escena.opcion = 0;
  sumarCorrido();
  proponerCuadro(r, { ...escena.opciones[0], caja: correr(deEscaneo(escena.opciones[0].caja)) });
  fijarCuadro();
}

// Llega un análisis mientras se escanea: se propone el cuadro (la opción `o`).
function proponerCuadro(r, o = opcionesEncuadre(r, vista)[0]) {
  fijar.caja = { ...o.caja };
  fijar.total = o.total;
  fijar.estilo = o.estilo;
  fijar.variante = o.principal ? 'recomendado' : o.estilo; // la principal no lleva apellido
  fijar.vivo = !!(r.objetos && r.objetos[0] && r.objetos[0].vivo);
  if (!escena.opciones.length) escena.opciones = [o];
  escena.vistas.push(aEscaneo(correr(o.caja, -1)));
  fijar.descripcion = r.descripcion || null;
  fijar.tipo = r.tipo || null;
  // Lo que el motor avisa (torcido, no entra, poca luz, sin sujeto, estilo que no aplica) manda sobre el "Listo".
  fijar.aviso = r.consejo.aviso ? { tipo: r.consejo.aviso, texto: r.consejo.texto } : null;
  fijar.ultimaInteraccion = performance.now();
  cambiarFase('ajustando');
}

// `epocaToma`: el cuadro viene de una búsqueda recién hecha, y el movimiento se
// está siguiendo desde el cuadro que se analizó. `directo`: sin presentación.
async function fijarCuadro({ directo = false, epocaToma = null } = {}) {
  if (fijar.fase !== 'ajustando') return;
  const pedida = { ...fijar.caja }, id = ++fijar.pedido;
  cambiarFase('fijando');
  // Con el tamaño elegido, el analizador busca la mejor posición cerca.
  let caja = pedida;
  try {
    const r = await analista.pedir({ refinar: aEscaneo(correr(pedida, -1)), estilo: fijar.estilo || estado.estilo, afuera: 0 });
    // Si el retoque la lleva hacia otra de las opciones, deja de ser "otra": queda como estaba.
    if (r && r.refinada && !seRepite(r.refinada.caja, aEscaneo(correr(pedida, -1)), escena.opciones)) { caja = correr(deEscaneo(r.refinada.caja)); fijar.total = r.refinada.total; fijar.descripcion = r.descripcion || fijar.descripcion; }
  } catch (e) { console.error(e); }
  if (fijar.fase !== 'fijando' || id !== fijar.pedido || estado.modo !== 'escena') return;
  fijar.caja = caja; fijar.base = { ...caja }; fijar.objetivo = { ...caja };
  const entera = caja.w >= (fuente.tipo === 'video' ? 1 : vista.w) * 0.95; // la cámara siempre se mira abierta
  if (!entera && epocaToma !== null && epocaToma === fijar.epoca) moverObjetivo();
  else { analista.reiniciarRastreo(); fijar.epoca++; fijar.mov = { x: 0, y: 0 }; }
  // Primero se muestra el cuadro sobre la vista entera, con su nombre, para
  // que se vea qué eligió; recién después se acerca (o antes, si se toca).
  // Si el cuadro es la vista entera (sin sujeto o ya está bien), no hay nada que mostrar.
  const sinZoom = entera && desvio(caja) < 0.01;
  fijar.presentaDesde = performance.now();
  fijar.presentarHasta = sinZoom || directo ? 0 : fijar.presentaDesde + PRESENTAR_MS;
  fijar.entrado = false;
  fijar.apuntando = false;
  fijar.lentePuesta = false;
  // Con la cámara y la toma a un costado, el cuadro queda pegado a lo que hay que
  // fotografiar: la persona lo lleva a la cruz del medio y ahí se acerca solo. El
  // zoom la espera, el tiempo que haga falta.
  fijar.guia = !sinZoom && !directo && fuente.tipo === 'video' && guiaHacia(aVista(fijar.objetivo), cuadroW, cuadroH).falta > GUIA.minima ? {} : null;
  if (fijar.guia) fijar.presentarHasta = Infinity;
  else if (!sinZoom && fuente.tipo === 'video') centrarObjetivo();
  if (!sinZoom && !directo && vista.w < 0.99) vistaMeta = { x: 0, y: 0, w: 1, h: 1 };
  fijar.mostrado = fijar.pintado = null;
  cambiarFase('fijado');
  if (sinZoom || directo) entrarAlCuadro();
}

const PRESENTAR_MS = 1400, APARECE = 220;
// La toma pasa a ser lo que está en el medio: el zoom entra derecho, sin correrse.
function centrarObjetivo() {
  const c = centrada(fijar.objetivo.w, fijar.objetivo.h);
  fijar.objetivo = c; fijar.caja = { ...c };
  fijar.base = { ...c, x: c.x - fijar.mov.x, y: c.y - fijar.mov.y };
}
// Pasada la presentación: el zoom al cuadro (o la guía para apuntar).
function entrarAlCuadro() {
  if (fijar.fase !== 'fijado' || fijar.entrado) return;
  fijar.entrado = true;
  fijar.refirmar = !!fijar.guia; fijar.guia = null;
  const caja = fijar.objetivo;
  // Un solo movimiento continuo; al llegar, la lente toma el lugar del recorte
  // (ver pasarALente): cambiar en el medio frenaba el zoom dos veces.
  fijar.apuntaDesde = performance.now();
  fijar.apuntando = decidirApuntado(caja, 0);
  // Si el cuadro se sale de lo que ve la cámara, primero hay que apuntar:
  // la vista queda abierta y se marca hacia dónde mover el celular.
  const meta = fijar.apuntando ? { x: 0, y: 0, w: 1, h: 1 } : limitarAlCampo(caja);
  // Casi igual a lo que ya se ve: sin animación.
  const igual = Math.abs(meta.w - vista.w) < 0.02 && Math.abs(meta.x - vista.x) < 0.01 && Math.abs(meta.y - vista.y) < 0.01;
  if (igual || menosMovimiento.matches) { vista = meta; vistaMeta = null; pintarZooms(); } else vistaMeta = meta;
  escena.sucio = true;
}

// ---------- Lente (zoom óptico) ----------

// Ya acercado: la lente que corresponde hace el zoom de verdad y el recorte
// digital desaparece (o queda en lo mínimo si la toma no está en el medio).
let pasoLente = Promise.resolve();
function pasarALente() {
  if (!optico.rango || fuente.tipo !== 'video' || fijar.fase !== 'fijado' || !fijar.objetivo) return pasoLente;
  const z = opticoPara(vista, optico.actual, optico.rango, 0);
  if (z / optico.actual < 1.04) return pasoLente;
  const id = ++optico.pedido;
  optico.cola = optico.cola.then(() => (id === optico.pedido && fijar.fase === 'fijado' ? cambiarOptico(z) : false)).catch(() => false);
  return (pasoLente = optico.cola);
}

// Espera a que termine la animación de la vista (o a que otro pedido la reemplace).
async function finDeVista(id, tope = 2000) {
  const t0 = performance.now();
  while (vistaMeta && id === optico.pedido && performance.now() - t0 < tope) await espera(16);
}
// Espera unos cuadros de video: los primeros después de cambiar la lente
// pueden venir todavía con el zoom viejo.
function cuadrosNuevos(n) {
  return new Promise((listo) => {
    const v = fuente && fuente.el;
    if (!v || !v.requestVideoFrameCallback) { setTimeout(listo, 120); return; }
    const plazo = setTimeout(listo, 300);
    let k = 0;
    const paso = () => { if (++k >= n) { clearTimeout(plazo); listo(); } else v.requestVideoFrameCallback(paso); };
    v.requestVideoFrameCallback(paso);
  });
}

// Lleva la lente a `z`. Si acerca, primero el digital hace el mismo recorte
// central que va a dar la lente, y ahí se cambia: no hay salto de encuadre,
// solo de nitidez. Devuelve si este pedido sigue vigente (si la lente no
// pudo cambiar, queda como estaba y el digital hace todo).
async function irALente(z) {
  const id = ++optico.pedido;
  if (!optico.rango || !pista) return true;
  // Con un cambio de lente en camino, `actual` todavía es la anterior.
  await optico.cola;
  if (id !== optico.pedido) return false;
  if (!optico.rango || !pista) return true;
  z = Math.min(optico.rango.max, Math.max(optico.rango.min, z));
  const f = z / optico.actual;
  if (Math.abs(f - 1) < 0.01) return true;
  if (f > 1) {
    vistaMeta = centrada(1 / f);
    await finDeVista(id);
    if (id !== optico.pedido) return false;
  }
  // Un cambio de lente por vez (applyConstraints en paralelo se pisan).
  optico.cola = optico.cola.then(() => (id === optico.pedido ? cambiarOptico(z) : false)).catch(() => false);
  await optico.cola;
  return id === optico.pedido;
}

// Aplica el zoom a la pista y reescala todo lo que está en coordenadas del campo.
async function cambiarOptico(z) {
  const t = pista, antes = optico.actual;
  if (!t || t.readyState !== 'live' || !optico.rango) return false;
  congelar(); // tapa el salto de lente (color y exposición cambian de golpe)
  try {
    await t.applyConstraints(restricciones({ zoom: z }));
    if (t !== pista) return false;
    const real = t.getSettings().zoom;
    await cuadrosNuevos(4); // el cambio de lente tarda unos cuadros en verse
    if (t !== pista) return false;
    const nuevo = typeof real === 'number' && real > 0 ? real : z;
    optico.actual = nuevo;
    reescalarCampo(nuevo / antes);
    return true;
  } catch (e) {
    // Si la cámara no acepta el zoom, queda el digital (como sin lente).
    console.warn('No pude cambiar el zoom de la lente: sigo con el digital', e);
    if (t === pista) optico.rango = null;
    return false;
  } finally {
    descongelar(240);
    pintarZooms();
  }
}

// Las restricciones avanzadas van juntas (zoom y linterna), así un cambio no
// apaga el otro.
function restricciones(cambio) {
  const a = {};
  if (optico.rango) a.zoom = cambio.zoom ?? optico.actual;
  if (linterna.hay) a.torch = cambio.torch ?? linterna.prendida;
  return { advanced: [a] };
}

function reescalarCampo(f) {
  vista = dentroDelCampo(escalarCaja(vista, f));
  if (vistaMeta) vistaMeta = dentroDelCampo(escalarCaja(vistaMeta, f));
  for (const k of ['caja', 'base', 'objetivo']) if (fijar[k]) fijar[k] = escalarCaja(fijar[k], f);
  // El seguimiento compara contra el último cuadro: con otra lente, de cero.
  if (fijar.objetivo) fijar.base = { ...fijar.objetivo };
  analista.reiniciarRastreo(); fijar.epoca++;
  // Esqueleto de Personas, en coordenadas del video (el zoom también es centrado).
  if (crudos) crudos = crudos.map((p) => ({ ...p, x: 0.5 + (p.x - 0.5) * f, y: 0.5 + (p.y - 0.5) * f }));
  vistaColocada = ''; escena.sucio = true;
}

// Congela lo que se ve (un canvas encima del video, con el mismo filtro y
// espejo) y lo funde después: para el disparo y para el cambio de lente.
const lcg = $('congelado');
let descongelarEn = 0;
function congelar() {
  if (!fuente || fuente.tipo !== 'video' || !dims()[0]) return;
  const r = rectFuente(), W = Math.max(1, Math.round(cuadroW * dpr)), H = Math.max(1, Math.round(cuadroH * dpr));
  if (lcg.width !== W || lcg.height !== H) { lcg.width = W; lcg.height = H; }
  try { lcg.getContext('2d').drawImage(fuente.el, r.x, r.y, r.w, r.h, 0, 0, W, H); } catch { return; }
  clearTimeout(descongelarEn);
  lcg.style.transition = 'none'; lcg.style.opacity = '1'; lcg.hidden = false;
}
function descongelar(ms = 160) {
  if (lcg.hidden) return;
  void lcg.offsetWidth;
  lcg.style.transition = `opacity ${ms}ms ease-out`; lcg.style.opacity = '0';
  clearTimeout(descongelarEn);
  descongelarEn = setTimeout(() => { lcg.hidden = true; }, ms + 30);
}

// Seguimiento: el objetivo se mueve con el contenido de la escena y la vista lo sigue.
let rastreando = false;
// Se sigue la escena solo mientras se muestra la toma o se está apuntando. Ya
// acercado es una cámara normal con zoom: la imagen responde directo a la mano.
const siguiendo = () => fijar.fase === 'escaneando' || fijar.fase === 'fijando' || !fijar.entrado || fijar.apuntando;
const moverObjetivo = () => { fijar.objetivo = { ...fijar.base, x: fijar.base.x + fijar.mov.x, y: fijar.base.y + fijar.mov.y }; };
function rastrear(ahora) {
  if (!siguiendo() || fuente.tipo !== 'video' || rastreando || fijar.lente || ahora - fijar.ultimoRastreo < cadaLectura(tiempos.lectura, CADA_RASTREO)) return;
  // Mientras algo se anima no se lee la cámara.
  if (vistaMeta || (fijar.fase === 'fijado' && !fijar.entrado && ahora - fijar.presentaDesde < APARECE)) return;
  fijar.ultimoRastreo = ahora;
  const c = campo();
  const TW = RASTREO_ANCHO, TH = Math.round(RASTREO_ANCHO / proporcion());
  if (lt.width !== TW || lt.height !== TH) { lt.width = TW; lt.height = TH; }
  const t0 = performance.now();
  ct.drawImage(fuente.el, c.x, c.y, c.w, c.h, 0, 0, TW, TH);
  const pixeles = ct.getImageData(0, 0, TW, TH).data;
  tiempos.lectura = performance.now() - t0;
  rastreando = true;
  const epoca = fijar.epoca;
  analista.rastrear(pixeles, TW, TH).then((mov) => {
    if (fijar.fase === 'libre' || !mov || epoca !== fijar.epoca || fijar.lente || !siguiendo()) return;
    fijar.mov = mov;
    if (fijar.fase === 'fijado') moverObjetivo();
  }).catch((e) => console.error(e)).finally(() => { rastreando = false; });
}

// Apuntando: cuando el cuadro ya entra en lo que ve la cámara (o pasó un rato
// y le falta poco), se acerca.
function actualizarApuntado(ahora) {
  if (!fijar.apuntando || !fijar.objetivo || decidirApuntado(fijar.objetivo, ahora - fijar.apuntaDesde)) return;
  fijar.apuntando = false;
  vistaMeta = limitarAlCampo(fijar.objetivo);
}

// Toques sobre el cuadro: esquina = tamaño, adentro = mover, tocar sin mover = fijar.
function puntoToque(e) {
  const b = lc.getBoundingClientRect();
  return { u: (e.clientX - b.left) / b.width, v: (e.clientY - b.top) / b.height, w: b.width, h: b.height };
}
lc.addEventListener('pointerdown', (e) => {
  if (estado.modo !== 'escena') return;
  if (fijar.fase !== 'ajustando' || !fijar.caja) return;
  const p = puntoToque(e), d = aVista(fijar.caja);
  const esquina = posEsquina(d);
  const cerca = Math.hypot((p.u - esquina.u) * p.w, (p.v - esquina.v) * p.h) < 36;
  const adentro = p.u > d.x && p.u < d.x + d.w && p.v > d.y && p.v < d.y + d.h;
  if (!cerca && !adentro) return;
  lc.setPointerCapture(e.pointerId);
  const [cx, cy] = [fijar.caja.x + fijar.caja.w / 2, fijar.caja.y + fijar.caja.h / 2];
  fijar.arrastre = { tipo: cerca ? 'tamano' : 'mover', u0: p.u, v0: p.v, caja0: { ...fijar.caja }, centro: [cx, cy], movido: false };
  fijar.ultimaInteraccion = performance.now();
});
lc.addEventListener('pointermove', (e) => {
  const a = fijar.arrastre;
  if (!a) return;
  const p = puntoToque(e);
  if (Math.hypot((p.u - a.u0) * p.w, (p.v - a.v0) * p.h) > 6) a.movido = true;
  if (!a.movido) return;
  const [qx, qy] = aCampo(p.u, p.v), [q0x, q0y] = aCampo(a.u0, a.v0);
  if (a.tipo === 'tamano') {
    // Tamaño centrado (la esquina se aleja o se acerca del centro).
    const r0 = Math.max(Math.abs(q0x - a.centro[0]), Math.abs(q0y - a.centro[1]));
    const r1 = Math.max(Math.abs(qx - a.centro[0]), Math.abs(qy - a.centro[1]));
    const s = Math.min(1, Math.max(1 / zoomMax(), a.caja0.w * (r1 / Math.max(r0, 0.02))));
    fijar.caja = { x: a.centro[0] - s / 2, y: a.centro[1] - s / 2, w: s, h: s };
  } else {
    fijar.caja = { ...a.caja0, x: a.caja0.x + (qx - q0x), y: a.caja0.y + (qy - q0y) };
  }
  fijar.ultimaInteraccion = performance.now();
  escena.sucio = true;
});
const terminarArrastre = () => {
  const a = fijar.arrastre;
  if (!a) return;
  fijar.arrastre = null;
  fijarCuadro(); // "se fija al soltar"
};
lc.addEventListener('pointerup', terminarArrastre);
lc.addEventListener('pointercancel', terminarArrastre);

// ---------- Gestos del visor ----------
//
// Toque: mientras se presenta la toma, acercarse ya; si no, enfocar ahí.
// Doble toque: con zoom o cuadro fijado vuelve a 1× (sale); si no, va a 2×.
// Pellizco: zoom continuo; si había un cuadro fijado lo suelta sin saltos.

const zoomTope = () => (optico.rango ? optico.rango.max * zoomDigitalMax() : zoomMax());
let pinza = null;
function pellizcar(paso, factor) {
  if (!fuente) return;
  if (paso === 'inicio') {
    if (fijar.fase !== 'libre') cambiarFase('libre'); // el zoom lo manda la mano
    vistaMeta = null; optico.pedido++;
    pinza = { z0: zoomTotal(), z: zoomTotal(), cx: vista.x + vista.w / 2, cy: vista.y + vista.h / 2 };
    return;
  }
  if (!pinza) return;
  if (paso === 'mover') {
    pinza.z = Math.min(zoomTope(), Math.max(optico.rango ? optico.rango.min : 1, pinza.z0 * factor));
    const w = Math.min(1, optico.actual / pinza.z);
    vista = dentroDelCampo({ x: pinza.cx - w / 2, y: pinza.cy - w / 2, w, h: w });
    escena.sucio = true;
    pintarZooms();
    return;
  }
  // Al soltar: la lente toma lo que el recorte digital no puede (menos de lo
  // que ve ahora, o tanto zoom que se vería lavado) si la vista está centrada.
  const { z } = pinza, centro = Math.abs(vista.x + vista.w / 2 - 0.5) < 0.01 && Math.abs(vista.y + vista.h / 2 - 0.5) < 0.01;
  pinza = null;
  if (optico.rango && (z < optico.actual - 0.01 || (centro && z > optico.actual * 2))) irAZoom(z);
  else pintarZooms();
}

// Enfocar donde se toca: solo si el navegador deja (Android). En iPhone,
// Safari no da acceso al foco: se dice una vez, sin mostrar un cuadro de mentira.
let avisoToque = { texto: '', hasta: 0, dado: false };
function enfocar(u, v) {
  if (!pista || fuente.tipo !== 'video') return;
  let modos = [], soporta = {};
  try { modos = (pista.getCapabilities && pista.getCapabilities().focusMode) || []; soporta = navigator.mediaDevices.getSupportedConstraints(); } catch { /* navegador viejo */ }
  const modo = ['single-shot', 'continuous'].find((m) => modos.includes(m));
  if (!modo || !soporta.pointsOfInterest) {
    if (!avisoToque.dado && fijar.fase === 'libre') avisoToque = { texto: 'El foco es automático en este teléfono', hasta: performance.now() + 2500, dado: true };
    return;
  }
  const [x, y] = aCampo(u, v), c = campo(), [w, h] = dims();
  const r = restricciones({});
  Object.assign(r.advanced[0], { focusMode: modo, pointsOfInterest: [{ x: (c.x + x * c.w) / w, y: (c.y + y * c.h) / h }] });
  pista.applyConstraints(r).catch((e) => console.warn('No pude enfocar ahí', e));
  const m = $('enfoque');
  m.style.left = `${u * 100}%`; m.style.top = `${v * 100}%`;
  m.hidden = false; m.classList.remove('on'); void m.offsetWidth; m.classList.add('on');
}

escucharGestos(lc, {
  activo: () => !!fuente && fijar.fase !== 'ajustando',
  toque(u, v) {
    if (fijar.fase === 'fijado' && !fijar.entrado) { fijar.presentarHasta = 0; return true; }
    if (fijar.fase === 'libre' || fijar.fase === 'fijado') enfocar(u, v);
    return false;
  },
  dobleToque() {
    if (fijar.fase === 'fijado') soltarFijado();
    else if (fijar.fase === 'libre') irAZoom(zoomTotal(vistaMeta || vista) > 1.05 ? 1 : 2);
  },
  pellizco: pellizcar,
});
// iOS: que el pellizco no agrande la página cuando cae sobre los controles.
$('camara').addEventListener('gesturestart', (e) => e.preventDefault());

function cicloFijar(ahora) {
  if (fijar.fase === 'escaneando') {
    rastrear(ahora);
    escena.sucio = true; // la barrida
  } else if (fijar.fase === 'fijando') {
    rastrear(ahora);
  } else if (fijar.fase === 'ajustando') {
    if (!fijar.arrastre && ahora - fijar.ultimaInteraccion > 6000) fijarCuadro();
    escena.sucio = true;
  } else if (fijar.fase === 'fijado') {
    rastrear(ahora);
    if (!fijar.entrado) {
      // El punto acompaña la escena: se redibuja solo si se movió.
      const antes = fijar.mostrado;
      fijar.mostrado = seguirSuave(antes, fijar.objetivo, ahora, fijar.epoca);
      const p = fijar.pintado, m = fijar.mostrado;
      if (ahora - fijar.presentaDesde < APARECE + 50 || !p || Math.hypot((m.x - p.x) * cuadroW, (m.y - p.y) * cuadroH) > 0.4) escena.sucio = true;
      if (fijar.guia && !vistaMeta && ahora - fijar.presentaDesde > APARECE) {
        const antes = !!fijar.guia.desde;
        if (pasoGuia(fijar.guia, guiaHacia(aVista(m), cuadroW, cuadroH).falta, ahora)) { centrarObjetivo(); fijar.presentarHasta = 0; }
        if (antes !== !!fijar.guia.desde) escena.sucio = true;
      }
      if (ahora >= fijar.presentarHasta) entrarAlCuadro();
    } else {
      actualizarApuntado(ahora);
      // Apuntando se movió el celular: "la misma escena" ahora es lo que se ve acá.
      if (fijar.refirmar && !vistaMeta && !fijar.apuntando) { fijar.refirmar = false; if (escena.firma) escena.firma = { ...escena.firma, gris: firmaActual() }; }
      if (!fijar.lentePuesta && !vistaMeta && !fijar.apuntando && !disparando) { fijar.lentePuesta = true; pasarALente(); }
    }
  }
}

// Una sola instrucción, corta: para qué lado mover el celular.
const aDonde = (c) => `Mové el celular ${guiaHacia(aVista(c), cuadroW, cuadroH).hacia || 'un poco'}`;
// Consejo mientras está fijado: hacia dónde mover el celular, o listo.
function consejoFijado() {
  if (!fijar.entrado && fijar.guia) {
    return { texto: fijar.guia.desde ? '¡Ahí! Quedate quieto…' : aDonde(fijar.mostrado || fijar.objetivo), listo: false, apuntando: false, presentando: true, guiando: true };
  }
  if (!fijar.entrado) return { texto: 'Esta es tu toma · tocá para acercarte ya', listo: false, apuntando: false, presentando: true };
  if (fijar.apuntando) return { texto: aDonde(fijar.objetivo), listo: false, apuntando: true };
  if (vistaMeta) return { texto: 'Acercando…', listo: false, apuntando: false };
  const a = fijar.aviso;
  // "Enderezá" con el sensor de nivel se va solo cuando el celular queda derecho.
  if (a && !(a.tipo === 'torcido' && estado.nivel !== null && Math.abs(estado.nivel) <= 3)) return { texto: a.texto, listo: false, apuntando: false, aviso: true };
  const d = fijar.descripcion;
  // Retrato en que la descripción se quedó con los colores: consejo de retrato.
  if (fijar.tipo === 'persona' && !(d && /persona/.test(d.texto || ''))) return { texto: 'Dejá los ojos cerca de la línea de arriba', listo: true, apuntando: false };
  // "los detalles" es no saber qué hay: mejor decir solo que está bien.
  if (d && /^detalles /.test(d.texto || '')) return { texto: '¡Buen encuadre! Sacá la foto', listo: true, apuntando: false };
  return { texto: d && d.consejo ? d.consejo : '¡Listo! Sacá la foto', listo: true, apuntando: false };
}

// Esquina para cambiar el tamaño, en coordenadas de la vista. Si el cuadro se
// sale de la pantalla, la manija queda en el borde visible para poder agarrarla.
function posEsquina(d) {
  // Abajo quedan los botones de zoom y ✦: la manija no baja tanto.
  const u = Math.min(0.94, Math.max(0.06, estado.frontal ? d.x : d.x + d.w));
  const v = Math.min(1 - 78 / cuadroH, Math.max(0.12, d.y + d.h));
  return { u, v };
}

// Barrida mientras escanea: una franja suave que recorre el visor.
function dibujarBarrida(ctx, W, H, t) {
  const y = ((t % 1100) / 1100) * (H + 120 * (ctx.dpr || 1)), alto = 120 * (ctx.dpr || 1);
  const g = ctx.createLinearGradient(0, y - alto, 0, y);
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.6, 'rgba(255,255,255,0.16)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, y - alto, W, alto);
}

function pintarEscena(ahora) {
  const fase = fijar.fase;
  // Sin tocar ✦ no hay análisis: la cámara queda limpia.
  const r = fase === 'libre' ? null : escena.r, k = r ? r.consejo : null;
  let texto, listo = false, inmediato = false, puntaje = k && k.puntaje ? k.puntaje : '–';
  if (fase !== 'libre' && fase !== 'escaneando' && fijar.total) puntaje = fijar.total;
  if (fase === 'escaneando') texto = ahora - fijar.desde < 350 ? 'Quedate quieto…' : 'Buscando tu foto…';
  else if (fase === 'ajustando') texto = 'Ajustá el tamaño con la esquina · se fija al soltar';
  else if (fase === 'fijando') texto = 'Encuadrando…';
  else if (fase === 'fijado') { const f = consejoFijado(); texto = f.texto; listo = f.listo; inmediato = !f.apuntando && !(f.guiando && !fijar.guia.desde); }
  else if (ahora < avisoToque.hasta) { texto = avisoToque.texto; inmediato = true; }
  else texto = detObjetos ? 'Apuntá y tocá ✦' : 'Cargando la IA…';
  mostrarConsejo(texto, ahora, inmediato);
  const progreso = progresoAuto(listo && !vistaMeta, ahora);

  if (progreso > 0) escena.sucio = true;
  pintarOtra();
  if (!escena.sucio) return;
  escena.sucio = false;

  const W = lc.width, H = lc.height;
  cc.clearRect(0, 0, W, H);
  cc.dpr = dpr;
  escena.nivelPintado = estado.nivel;
  dibujarGrilla(cc, W, H);
  if (k && fase !== 'fijado') {
    const hz = r.horizonte;
    if (hz) {
      const yEn = (xc) => (hz.y + hz.pendiente * (xc - 0.5) - vista.y) / vista.h;
      let y0 = yEn(vista.x), y1 = yEn(vista.x + vista.w);
      if (estado.frontal) [y0, y1] = [y1, y0];
      if (Math.max(y0, y1) > 0.02 && Math.min(y0, y1) < 0.98) dibujarHorizonte(cc, W, H, y0, y1, Math.abs(hz.angulo) < 2);
    }
    const vistos = r.objetos.map(aVista);
    if (vistos.length && fase === 'libre') dibujarObjetos(cc, W, H, [vistos[0]], vistos[0]);
  }
  if (fase === 'escaneando') dibujarBarrida(cc, W, H, ahora - fijar.desde);
  if (fase === 'fijado' && fijar.objetivo) {
    const f = consejoFijado();
    // Nada se oscurece: un cuadro sobre lo que hay que fotografiar y, con la
    // cámara, una cruz quieta en el medio adonde llevarlo.
    if ((f.presentando || f.apuntando) && !vistaMeta) {
      fijar.pintado = fijar.mostrado || fijar.objetivo;
      const guiando = f.guiando || f.apuntando, llego = !!(fijar.guia && fijar.guia.desde), d = aVista(fijar.pintado);
      cc.globalAlpha = Math.min(1, (ahora - fijar.presentaDesde) / APARECE);
      dibujarCuadro(cc, W, H, d, guiando && !llego ? 'Apuntá acá' : '', llego);
      if (guiando) dibujarCruz(cc, W, H, llego);
      cc.globalAlpha = 1;
      if (f.apuntando) escena.sucio = true;
    } else if (vistaMeta && fijar.entrado && fuente.tipo === 'video') dibujarCruz(cc, W, H, true);
  }
  dibujarNivel(cc, W, H, estado.nivel);
  if (progreso > 0) { cc.fillStyle = COLOR.listo; cc.fillRect(0, H - 4 * dpr, W * Math.min(1, progreso), 4 * dpr); }

  // Mientras se muestra la toma, el nombre va pegado a ella: sin píldora.
  const fp = fase === 'fijado' && fijar.objetivo ? consejoFijado() : null;
  if (fase !== 'fijando') pintarPildora(fp && !fp.presentando ? fp : null);
  if (fp && fp.presentando) $('insignias').hidden = true;
  $('puntaje').textContent = puntaje;
  $('puntaje').hidden = true; // un número suelto no dice nada: "Listo" y el consejo sí
  $('consejo').classList.toggle('listo', listo);
  $('botonDisparar').classList.toggle('listo', listo);
}

// Filtro sugerido: aparece cuando la toma ya está quieta (nunca mientras se
// presenta), se puede probar con un toque y se va solo; queda el punto en la flechita.
// Qué se encuadra, con el tipo de foto: "Retrato", "Paisaje · luz naranja", "Objeto · taza".
const partesToma = () => nombrarToma({
  tipo: fijar.tipo, texto: fijar.descripcion ? fijar.descripcion.texto : '', estilo: fijar.variante, vivo: fijar.vivo, aviso: fijar.aviso && fijar.aviso.tipo,
});
const nombreToma = () => textoToma(partesToma());
const AVISOS = { torcido: 'Torcido', noEntra: 'No entra', pocaLuz: 'Poca luz', sinSujeto: 'Sin sujeto', estilo: 'Otro estilo' };

// Píldora arriba del visor mientras está fijado: qué se encuadra y si está listo.
let pildoraPintada = '';
function pintarPildora(f) {
  const el = $('pildora');
  const desc = nombreToma();
  const estadoP = !f ? '' : f.listo ? 'Listo' : f.apuntando ? 'Apuntá' : f.aviso ? AVISOS[fijar.aviso.tipo] || 'Ojo' : 'Encuadrando';
  const clave = f ? `${desc}|${estadoP}` : '';
  if (clave === pildoraPintada) return;
  pildoraPintada = clave;
  el.hidden = !f;
  $('insignias').hidden = !!f;
  if (!f) return;
  el.classList.toggle('listo', !!f.listo);
  el.innerHTML = '';
  const { icono, clase, detalle } = partesToma();
  if (icono) el.insertAdjacentHTML('beforeend', svgIcono(icono));
  if (desc) { const s = document.createElement('span'); s.textContent = clase; if (detalle) { const d = document.createElement('em'); d.textContent = ` · ${detalle}`; s.append(d); } el.append(s); }
  const b = document.createElement('b'); b.textContent = estadoP; el.append(b);
  // Para el lector de pantalla va en la misma línea que se anuncia (la de estado).
  $('lectorToma').textContent = desc ? `${desc}: ` : '';
}

// Atajo para pruebas: fija directamente el cuadro sugerido.
function aplicarSugerencia() {
  const r = escena.r;
  if (!r || !r.sugerido || !r.consejo.mostrarSugerencia) return false;
  proponerCuadro(r);
  fijarCuadro();
  return true;
}

function formatoZoom(z) { return '×' + (Math.round(z * 10) / 10).toString().replace('.', ','); }

function irAZoom(z) {
  if (fijar.fase !== 'libre') cambiarFase('libre');
  if (optico.rango && pista) {
    // Con lente: la lente hace todo lo que puede (centrado) y el digital el resto.
    irALente(z).then((vigente) => {
      if (!vigente) return;
      vistaMeta = centrada(Math.min(1, optico.actual / z)); pintarZooms();
    });
    return;
  }
  const w = 1 / z;
  const cx = vista.x + vista.w / 2, cy = vista.y + vista.h / 2;
  const x = Math.min(1 - w, Math.max(0, cx - w / 2)), y = Math.min(1 - w, Math.max(0, cy - w / 2));
  vistaMeta = { x, y, w, h: w };
}

function pintarZooms() {
  // Zoom total (lente × digital); sin lente es el digital, como siempre.
  const zm = optico.rango ? optico.rango.max * zoomDigitalMax() : zoomMax();
  const actual = zoomTotal(vistaMeta || vista);
  const opciones = botonesZoom(optico.rango, zm);
  // Como en iOS: el botón activo muestra el zoom real ("2,3×"), los otros solo el número.
  let activo = 0;
  opciones.forEach((z, i) => { if (actual >= z - 0.05) activo = i; });
  // Con los mismos botones se cambia solo el texto: durante el pellizco no se
  // rehacen en cada cuadro y no se pierde el foco del teclado.
  const hechos = $('zooms').children;
  if (hechos.length === opciones.length && opciones.every((z, i) => +hechos[i].dataset.zoom === z)) {
    opciones.forEach((z, i) => {
      const n = (i === activo ? Math.round(actual * 10) / 10 : z).toString().replace('.', ',') + (i === activo ? '×' : '');
      if (hechos[i].textContent !== n) hechos[i].textContent = n;
      if (hechos[i].getAttribute('aria-pressed') !== String(i === activo)) hechos[i].setAttribute('aria-pressed', String(i === activo));
    });
    return;
  }
  $('zooms').innerHTML = opciones.map((z, i) => {
    const n = (i === activo ? Math.round(actual * 10) / 10 : z).toString().replace('.', ',');
    return `<button type="button" data-zoom="${z}" aria-pressed="${i === activo}" aria-label="Zoom ${String(z).replace('.', ',')}×">${i === activo ? n + '×' : n}</button>`;
  }).join('');
}

// ---------- Modo personas ----------

function procesarPose(res) {
  const lmk = res && res.landmarks && res.landmarks[0];
  if (!lmk) {
    if (++sinPersona > 3) crudos = null; // tolera algún cuadro perdido
    return;
  }
  sinPersona = 0;
  const a = fuente.tipo === 'imagen' || !crudos ? 1 : 0.55;
  crudos = lmk.map((p, i) => {
    const v = p.visibility ?? 1;
    if (a === 1) return { x: p.x, y: p.y, v };
    const q = crudos[i];
    return { x: q.x + (p.x - q.x) * a, y: q.y + (p.y - q.y) * a, v: q.v + (v - q.v) * a };
  });
}

function aCuadro(w, h, rec) {
  return crudos.map((p) => {
    let x = (p.x * w - rec.x) / rec.w;
    const y = (p.y * h - rec.y) / rec.h;
    if (estado.frontal) x = 1 - x;
    return { x, y, v: p.v };
  });
}

function pintarPersona(puntos, ahora) {
  const W = lc.width, H = lc.height;
  cc.clearRect(0, 0, W, H);
  cc.dpr = dpr;
  escena.nivelPintado = estado.nivel;
  const aspecto = proporcion();
  const pose = poseElegida();
  const plantilla = pose ? PLANTILLAS.get(pose.id) : null;
  const comparacion = pose && puntos ? compararPose(puntos, pose, aspecto) : null;
  analisis = analizar(puntos, {
    modo: estado.plano, aspecto, composicion: estado.composicion, frontal: estado.frontal,
    nivel: estado.nivel, plantilla, puntajePose: comparacion ? comparacion.puntaje : null,
  });

  dibujarGrilla(cc, W, H);
  if (plantilla && analisis.objetivo.fantasma) dibujarFantasma(cc, W, H, plantilla, analisis.objetivo.fantasma, analisis.listo ? 0.3 : 0.5);
  const progreso = progresoAuto(analisis.listo, ahora);
  dibujarCaja(cc, W, H, analisis.objetivo.caja, analisis.listo ? COLOR.listo : COLOR.guia, progreso);
  if (puntos) dibujarEsqueleto(cc, W, H, puntos, comparacion ? comparacion.segmentos : []);
  dibujarNivel(cc, W, H, estado.nivel);

  mostrarConsejo(detPose ? analisis.consejo : 'Cargando el coach de personas…', ahora);
  $('puntaje').textContent = analisis.persona ? analisis.puntaje : '–';
  $('puntaje').hidden = !analisis.persona;
  $('consejo').classList.toggle('listo', analisis.listo);
  $('botonDisparar').classList.toggle('listo', analisis.listo);
  $('tipPose').hidden = !pose;
  $('tipPose').textContent = pose ? pose.tip : '';
}

// ---------- Comunes ----------

// Disparo automático: hay que sostener el buen encuadre un instante.
function progresoAuto(listo, ahora) {
  if (!listo) { listoDesde = 0; return 0; }
  if (!listoDesde) listoDesde = ahora;
  if (!estado.auto || fuente.tipo !== 'video') return 0;
  const p = (ahora - listoDesde) / ESPERA_AUTO;
  if (p >= 1 && ahora - ultimoDisparo > 2500) { listoDesde = 0; disparar(); }
  return p;
}

// Evita que el consejo parpadee: un texto nuevo tiene que sostenerse 350 ms.
function mostrarConsejo(texto, ahora, inmediato = false) {
  if (texto === consejoMostrado) { consejoCandidato = texto; return; }
  if (texto !== consejoCandidato) { consejoCandidato = texto; candidatoDesde = ahora; }
  if (inmediato || !consejoMostrado || ahora - candidatoDesde > 350) {
    consejoMostrado = texto;
    $('textoConsejo').textContent = texto;
  }
}

// ---------- Captura y galería ----------

function nombreArchivo() {
  const f = new Date(), d = (n) => String(n).padStart(2, '0');
  return `encuadre-${f.getFullYear()}${d(f.getMonth() + 1)}${d(f.getDate())}-${d(f.getHours())}${d(f.getMinutes())}${d(f.getSeconds())}.jpg`;
}

const nuevoLienzo = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const aBlob = (c, q) => new Promise((r) => c.toBlob(r, 'image/jpeg', q));

// La foto se guarda sin filtro (`original`) y se revela con el look elegido:
// así el filtro y el marco se pueden cambiar después de sacarla.
//
// Con ImageCapture.takePhoto() (iOS 18.4+, Android) la foto sale de la
// canalización de fotos, a la resolución del sensor, recortada igual que el
// video. Si no está, falla, tarda o no coincide con lo que se veía, va el
// cuadro del video, como siempre.
//
// El disparador queda ocupado solo hasta que la cámara entrega la foto: elegir
// la fuente, recortar, guardar y revelar (tomar, en js/revelado.js) va después,
// en el worker, y mientras tanto ya se puede sacar otra. Más de EN_COLA_MAX sin
// revelar gastarían demasiada memoria: ahí sí se espera.
const EN_COLA_MAX = 3;
let disparando = false, tomas = 0, enCola = 0, colaTomas = Promise.resolve();
async function disparar() {
  if (!fuente || disparando || $('visor').open) return;
  const [w, h] = dims();
  if (!w) return;
  const boton = $('botonDisparar');
  disparando = true; boton.disabled = true;
  const n = ++tomas, toque = performance.now();
  let c = null, lista = null;
  try {
    const video = fuente.tipo === 'video';
    if (video) await esperarQuietud();
    ultimoDisparo = performance.now();
    // Mientras se muestra la toma (o se va acercando), la foto es la toma, no la vista entera.
    if (fijar.fase === 'fijado' && fijar.objetivo && !fijar.apuntando && (!fijar.entrado || vistaMeta)) {
      if (fijar.guia) { centrarObjetivo(); fijar.guia = null; } // sale lo que muestra el cuadro
      soltarAnimacion();
      vista = limitarAlCampo(fijar.objetivo); vistaMeta = null; fijar.entrado = true;
      colocarVista(); escena.sucio = true;
    }
    // La foto se saca con la lente que corresponde, no con el recorte.
    if (video && fijar.fase === 'fijado' && !fijar.apuntando) { fijar.lentePuesta = true; await conPlazo(pasarALente(), 1200); }
    const rec = rectFuente(), frontal = estado.frontal, zoom = zoomTotal(), s = tamanoSalida(rec.w, rec.h);
    // Con la pantalla en vertical y el teléfono acostado, la foto se endereza.
    const cuartos = video && w < h ? cuartosDeGiro(movimiento.g, movimiento.signo, anguloPantalla()) : 0;
    c = nuevoLienzo(s.w, s.h);
    const g = c.getContext('2d');
    if (frontal) { g.translate(c.width, 0); g.scale(-1, 1); }
    g.drawImage(fuente.el, rec.x, rec.y, rec.w, rec.h, 0, 0, c.width, c.height);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const flash = $('flash');
    flash.classList.remove('on'); void flash.offsetWidth; flash.classList.add('on');
    const fijado = fijar.fase === 'fijado' ? fijar.pedido : null;
    const info = { estilo: estado.modo === 'escena' ? ESTILOS[estado.estilo].nombre : PLANOS.find(([id]) => id === estado.plano)[1], zoom, fecha: new Date() };
    info.camara = !video ? null : { optico: optico.actual, lente: lenteDe({ frontal, optico: optico.actual, varias: !!optico.rango && optico.rango.min < 0.99, nombre: pista ? pista.label : '', modelo: miTelefono() }) };
    if (cuartos) info.nivel = null; // el nivel es del teléfono parado
    const foto = { presetId: estado.presetId, ajustes: {}, efectos: efectosDe(presetElegido()), marco: 'ninguno', version: 0, nombre: nombreArchivo(), miniaturas: null, info };
    let alta = null;
    if (video) {
      congelar(); // el instante del disparo queda en pantalla mientras llega la foto
      alta = await fotoEnAlta();
    }
    tiempos.captura = performance.now() - toque;
    // Una sola a la vez, en orden: la galería queda como se sacaron.
    enCola++;
    lista = colaTomas = colaTomas
      .then(() => terminarToma(foto, c, { foto: alta, rec, vw: w, vh: h, frontal, cuartos, agrandar: video }))
      .then(() => {
        tiempos.disparo = performance.now() - toque;
        tiempos.foto = `${foto.info.ancho}×${foto.info.alto}${foto.info.alta ? ' (alta)' : ' (del video)'}`;
        // La foto de ✦ se muestra, salvo que ya haya otra en camino o se haya soltado.
        if (fijado !== null && n === tomas && fijar.fase === 'fijado' && fijar.pedido === fijado) { soltarFijado(); abrirVisor(0); }
      })
      .catch((e) => { console.error(e); $('textoConsejo').textContent = 'No pude guardar la foto'; consejoMostrado = ''; })
      .finally(() => { enCola--; liberar(c); });
    if (enCola >= EN_COLA_MAX) await lista;
  } catch (e) {
    console.error(e);
    $('textoConsejo').textContent = 'No pude guardar la foto'; consejoMostrado = '';
  } finally {
    disparando = false; boton.disabled = false;
    tiempos.libre = performance.now() - toque;
    descongelar(220);
    if (!lista) liberar(c);
  }
  await lista;
  reabrirPorFoto();
}

const anguloPantalla = () => (screen.orientation && typeof screen.orientation.angle === 'number' ? screen.orientation.angle : window.orientation || 0);

// De lo que dio la cámara a la galería. `c` es el cuadro del video.
async function terminarToma(foto, c, toma) {
  const receta = recetaDe(foto);
  const revelado = { receta, giro: 0, cuartos: 0, marco: 'ninguno', texto: '', fecha: +foto.info.fecha, lado: LADO_VISTA, mini: true };
  let r = null;
  if (revelador.lienzos) {
    try {
      const cuadro = await createImageBitmap(c);
      r = await revelador.pedir({ tipo: 'tomar', toma: { ...toma, cuadro }, revelado: conTexto(revelado) ? null : revelado }, [cuadro]);
    } catch (e) { console.warn('Revelado sin worker:', e.message); }
  }
  // Sin worker no se agranda: es mucha cuenta para la página.
  if (!r) r = await tomar({ ...toma, cuadro: c, agrandar: false }, revelado, MEDIOS);
  foto.original = r.original;
  if (!r.blob) {
    const bmp = await createImageBitmap(r.original);
    try { Object.assign(r, await revelarImagen(bmp, revelado, MEDIOS)); } finally { if (bmp.close) bmp.close(); }
  }
  Object.assign(foto.info, { ancho: r.ancho, alto: r.alto, alta: r.alta });
  if (r.calce) tiempos.calce = r.calce;
  mostrarRevelada(foto, r);
  fotos.unshift(foto);
  registrarFoto(foto);
  actualizarGaleria(true);
  aliviarMemoria();
}

const conPlazo = (p, ms) => Promise.race([p, espera(ms).then(() => null)]);

// takePhoto() con cuidado, por los Safari anteriores a 27.3:
// - va en la misma cola que la lente y la linterna: si se superponen, la cámara
//   se reconfigura en el medio;
// - la primera foto de cada pista prepara la salida y tarda más: más plazo;
// - vencido el plazo la captura sigue viva: no se pide otra hasta que termine;
// - un error pasajero dejaba takePhoto fallando para siempre en esa pista: se
//   reabre la cámara apenas se pueda, y si vuelve a fallar no se insiste más.
const alta = { viva: null, fallas: 0, reabrir: false };
async function fotoEnAlta() {
  const t = pista;
  if (!t || t.readyState !== 'live' || !('ImageCapture' in window) || alta.viva || alta.reabrir || alta.fallas >= 2) return null;
  if ((await conPlazo(optico.cola.then(() => 'libre', () => 'libre'), 1500)) !== 'libre' || t !== pista) return null;
  try {
    const primera = !capturador || capturador.track !== t;
    if (primera) capturador = new ImageCapture(t);
    // Sin imageWidth/imageHeight: así iOS no reconfigura la cámara.
    const p = capturador.takePhoto();
    alta.viva = p;
    const fin = p.then(() => { alta.fallas = 0; }, (e) => {
      // Con la pista cortada (se giró la cámara o se fue a otra app) no es culpa de takePhoto.
      if (t !== pista || t.readyState !== 'live') return;
      alta.fallas++; alta.reabrir = alta.fallas < 2;
      console.warn(alta.reabrir ? 'takePhoto falló: reabro la cámara' : 'takePhoto volvió a fallar: uso el video', e);
    }).finally(() => { alta.viva = null; });
    optico.cola = Promise.race([fin, espera(6000)]);
    const blob = await conPlazo(p, primera ? 3000 : 1500);
    return blob && t === pista ? blob : null;
  } catch (e) {
    console.warn('takePhoto no anduvo: uso el cuadro del video', e);
    return null;
  }
}

// Reabre la cámara después de una falla de takePhoto, cuando no molesta: con el
// visor abierto (no se ve) o con la cámara suelta y quieta.
function reabrirPorFoto() {
  if (!alta.reabrir) return;
  if (!fuente || fuente.tipo !== 'video' || !pista) { alta.reabrir = false; return; }
  const libre = $('visor').open || (fijar.fase === 'libre' && !vistaMeta && !document.hidden);
  if (disparando || enCola || reabriendo || !libre) { setTimeout(reabrirPorFoto, 700); return; }
  alta.reabrir = false;
  congelar();
  reabrir().finally(() => descongelar(220));
}

// Antitrepidación: si el teléfono se está moviendo, espera hasta 400 ms a que
// se quede quieto (si no, dispara igual). Sin sensor, dispara enseguida.
async function esperarQuietud() {
  const t0 = performance.now();
  if (movimiento.giro === null || t0 - movimiento.t > 300) return;
  const umbral = umbralQuieto(zoomTotal());
  if (movimiento.giro <= umbral) return;
  const b = $('botonDisparar');
  b.classList.add('esperando');
  try {
    while (performance.now() - t0 < 400 && movimiento.giro > umbral) await espera(16);
  } finally { b.classList.remove('esperando'); }
}

// Con qué se sacó: lo que quedó anotado en la foto. El teléfono se puede
// corregir en Marcos, y vale para todas las fotos sacadas con esta app.
function textoMarco(f) {
  const { camara, zoom, fecha } = f.info;
  if (camara === null) return { fecha: textoFecha(fecha) }; // una imagen, no una foto de este teléfono
  if (!camara) return { telefono: miTelefono(), fecha: textoFecha(fecha) }; // de antes de anotar la lente
  const z = zoom / (camara.optico || 1);
  return { telefono: miTelefono(), camara: textoCamara(camara.lente, miTelefono()) + (z > 1.05 ? `  ${formatoZoom(z)}` : ''), fecha: textoFecha(fecha) };
}

const conNombre = (f) => f.marco === 'papel' || f.marco === 'negro';
const CLAVE_TELEFONO = 'encuadre.telefono';
const equipo = { camaras: [], lentes: null, modelo: '', elegido: '' };
try { equipo.elegido = localStorage.getItem(CLAVE_TELEFONO) || ''; } catch { /* sin storage */ }
const pantallaPropia = () => ({ ancho: screen.width, alto: screen.height, densidad: window.devicePixelRatio || 1 });
const miTelefono = () => telefono({ agente: navigator.userAgent, modelo: equipo.modelo, pantalla: pantallaPropia(), ...equipo });
// Los nombres de las cámaras recién se ven con el permiso dado.
async function mirarEquipo() {
  try {
    const d = await navigator.mediaDevices.enumerateDevices();
    equipo.camaras = d.filter((x) => x.kind === 'videoinput').map((x) => ({ id: x.deviceId, nombre: x.label }));
    equipo.lentes = lentesDe(d.filter((x) => x.kind === 'videoinput').map((x) => x.label));
    const ua = navigator.userAgentData;
    if (ua && ua.getHighEntropyValues) equipo.modelo = (await ua.getHighEntropyValues(['model'])).model || '';
  } catch { /* queda lo que se deduce por la pantalla */ }
}
function elegirTelefono(nombre) {
  equipo.elegido = nombre;
  try { localStorage.setItem(CLAVE_TELEFONO, nombre); } catch { /* sin storage */ }
  // Las que tienen un marco con texto se vuelven a revelar: la abierta ya, las otras al mostrarlas.
  for (const f of fotos) if (conNombre(f) && f !== fotos[fotoActual]) { f.version++; f.blob = null; f.guardada = false; }
  retocar({}, false);
}

// El look Auto se arma con los ajustes que eligió lookAuto para esa foto.
const lookDe = (f) => (f.presetId === 'auto' ? presetAuto(f.auto || {}) : PRESETS.find((p) => p.id === f.presetId) || PRESETS[0]);
const recetaDe = (f) => componer(lookDe(f), f.ajustes, f.efectos);
// Sin look, ajustes, efectos ni marco: la foto grande es el original tal cual.
const esCruda = (f) => { const p = recetaDe(f); return !p.filtros.length && !p.vineta && !p.grano && !p.fecha && f.marco === 'ninguno' && !f.ajustes.enderezar && !f.ajustes.cuartos; };

// ---------- Revelado ----------
// El editor muestra la foto revelada al tamaño de la pantalla (LADO_VISTA), no
// al de la foto: con 12 MP cada toque trabaría la interfaz. La versión grande
// se revela en el worker (js/revelador.js) un rato después del último cambio,
// para que al tocar Guardar ya esté lista, o al guardar si no hay worker.
// Memoria (iOS limita el total de canvas): cada canvas de trabajo se libera
// apenas se usa, y nada pasa de 16 MP (medidaRevelado).

const LADO_VISTA = Math.min(2048, Math.round(Math.max(screen.width || 0, screen.height || 0, innerWidth, innerHeight) * Math.min(devicePixelRatio || 1, 2)));
const LADO_PREVIA = 540;

const revelador = (() => {
  let w = null, roto = typeof Worker === 'undefined', sig = 0;
  // Con OffscreenCanvas (iOS 16.4+) el worker hace todo; sin él, solo la cuenta.
  let lienzos = typeof OffscreenCanvas !== 'undefined' && !!OffscreenCanvas.prototype.convertToBlob;
  const enCurso = new Map();
  const fallar = () => {
    roto = true;
    if (w) w.terminate();
    w = null;
    for (const p of enCurso.values()) { clearTimeout(p.tope); p.mal(new Error('sin worker')); }
    enCurso.clear();
  };
  const crear = () => {
    try {
      w = new Worker(new URL('./revelador.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => {
        const p = enCurso.get(e.data.id);
        if (!p) return;
        enCurso.delete(e.data.id); clearTimeout(p.tope);
        if (!e.data.error) { p.ok(e.data.resultado); return; }
        if (p.lienzo) lienzos = false; // no pudo con el canvas: las próximas, acá
        p.mal(new Error(e.data.error));
      };
      w.onerror = (e) => { if (e.preventDefault) e.preventDefault(); console.warn('Revelado sin worker:', e.message || 'no cargó'); fallar(); };
    } catch { roto = true; }
  };
  const pedir = (pedido, transferir = []) => {
    if (!roto && !w) crear();
    if (roto) return Promise.reject(new Error('sin worker'));
    const id = ++sig;
    return new Promise((ok, mal) => {
      const tope = setTimeout(() => { enCurso.delete(id); mal(new Error('el revelado tardó demasiado')); }, 30000);
      enCurso.set(id, { ok, mal, tope, lienzo: !!pedido.tipo });
      try { w.postMessage({ ...pedido, id }, transferir); } catch (e) { clearTimeout(tope); enCurso.delete(id); mal(e); }
    });
  };
  return {
    get anda() { return !roto; },
    get lienzos() { return !roto && lienzos; },
    pedir,
  };
})();
// Las letras (fecha y marcos) se dibujan siempre en la página: las tipografías
// del sistema pueden no estar en el worker.
const conTexto = (o) => o.receta.fecha || o.marco !== 'ninguno';

// Los medios de js/revelado.js en la página. La cuenta de color va al worker si
// anda; si no (o si falla), acá.
const MEDIOS = {
  crear: nuevoLienzo,
  aBlob,
  async pixeles(c, preset) {
    const g = c.getContext('2d', { willReadFrequently: true }), W = c.width, H = c.height;
    if (revelador.anda && W * H > 300000) {
      try {
        const buf = g.getImageData(0, 0, W, H).data.buffer;
        g.putImageData(new ImageData(new Uint8ClampedArray(await revelador.pedir({ buffer: buf, w: W, h: H, preset }, [buf])), W, H), 0, 0);
        return;
      } catch { /* lo hace este hilo: el canvas sigue intacto */ }
    }
    const img = g.getImageData(0, 0, W, H);
    revelarPixeles(img.data, W, H, preset);
    g.putImageData(img, 0, 0);
  },
};

// Revela la foto desde el original a lo sumo de `lado` px. Devuelve { blob,
// mini }, o null si mientras tanto hubo otro cambio (otra versión) y este
// resultado ya no sirve.
async function revelarA(foto, lado, mini = false) {
  const version = foto.version;
  const o = { receta: recetaDe(foto), giro: foto.ajustes.enderezar || 0, cuartos: foto.ajustes.cuartos || 0, marco: foto.marco, texto: textoMarco(foto), fecha: +foto.info.fecha, lado, mini };
  let r = null;
  if (revelador.lienzos && !conTexto(o)) {
    try { r = await revelador.pedir({ tipo: 'revelar', original: foto.original, revelado: o }); } catch (e) { console.warn('Revelado sin worker:', e.message); }
  }
  if (foto.version !== version) return null;
  if (!r) {
    const bmp = await createImageBitmap(foto.original);
    try { r = foto.version === version ? await revelarImagen(bmp, o, MEDIOS) : null; } finally { if (bmp.close) bmp.close(); }
  }
  return foto.version === version ? r : null;
}

// Deja puesto lo que se reveló: la foto del editor (tamaño pantalla) y su miniatura.
function mostrarRevelada(foto, r) {
  if (foto.url) URL.revokeObjectURL(foto.url);
  if (foto.miniUrl) URL.revokeObjectURL(foto.miniUrl);
  foto.url = URL.createObjectURL(r.blob);
  if (r.mini) { foto.mini = r.mini; foto.miniUrl = URL.createObjectURL(r.mini); } else foto.miniUrl = null;
  foto.vistaVersion = foto.version;
  if (esCruda(foto)) { foto.blob = foto.original; foto.blobVersion = foto.version; }
}

// true si quedó al día.
async function revelarFoto(foto) {
  const r = await revelarA(foto, LADO_VISTA, true);
  if (r) mostrarRevelada(foto, r);
  return !!r;
}

// La foto grande, para guardar o compartir. Espera a que quede al día.
async function completa(f) {
  for (;;) {
    if (f.blob && f.blobVersion === f.version) return f.blob;
    if (esCruda(f)) { f.blob = f.original; f.blobVersion = f.version; return f.blob; }
    if (!f.completando || f.completando.version !== f.version) {
      const version = f.version;
      const p = revelarA(f, Infinity).then((r) => { if (r && f.version === version) { f.blob = r.blob; f.blobVersion = version; } });
      const c = f.completando = { version, p: p.finally(() => { if (f.completando === c) f.completando = null; }) };
    }
    await f.completando.p;
  }
}

// Revela la grande de la foto que se está mirando, en segundo plano y un rato
// después del último retoque, para que al tocar Guardar ya esté (solo con
// worker: sin worker trabaría la interfaz, y se hace al guardar). Al sacarla no:
// quizás se retoca, y mientras tanto demoraría la foto siguiente.
let colaCompleta = Promise.resolve();
const mirando = (f) => $('visor').open && fotos[fotoActual] === f;
function programarCompleta(f) {
  clearTimeout(f.temporizador);
  if (!revelador.anda || (f.blob && f.blobVersion === f.version)) return;
  f.temporizador = setTimeout(() => {
    colaCompleta = colaCompleta.then(() => (mirando(f) ? completa(f) : null)).catch((e) => console.warn('Revelado grande:', e.message));
  }, 1000);
}

// Con muchas fotos, en memoria quedan reveladas solo la que se mira y sus
// vecinas; las demás, su miniatura. Se vuelven a revelar al llegar a ellas.
function aliviarMemoria() {
  const centro = $('visor').open ? fotoActual : 0;
  fotos.forEach((f, i) => {
    if (Math.abs(i - centro) <= 2 || f.revelando || f.completando) return;
    if (f.url && f.miniUrl) { URL.revokeObjectURL(f.url); f.url = null; }
    if (f.blob && f.blob !== f.original) f.blob = null;
    soltarPrevia(f);
    f.miniaturas = null;
  });
}

// Las fotos cargadas de la galería se revelan recién cuando hacen falta.
function asegurar(f) {
  if (f.url) return Promise.resolve(true);
  if (!f.revelando) {
    f.revelando = revelarFoto(f)
      .catch((e) => { console.warn('No pude revelar la foto:', e.message); return false; })
      .finally(() => { f.revelando = null; });
  }
  return f.revelando;
}

// Copia chica del original para la vista previa en vivo y las miniaturas.
async function asegurarPrevia(f) {
  if (f.previa && f.previa.width) return f.previa;
  if (!f.previaLista) {
    f.previaLista = (async () => {
      const bmp = await createImageBitmap(f.original);
      const m = medidaRevelado(bmp.width, bmp.height, LADO_PREVIA);
      let c = nuevoLienzo(m.w, m.h);
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(bmp, 0, 0, m.w, m.h);
      if (bmp.close) bmp.close();
      if (f.ajustes.cuartos) { const r = girar(c, f.ajustes.cuartos, nuevoLienzo); liberar(c); c = r; }
      f.previa = c;
      return c;
    })().finally(() => { f.previaLista = null; });
  }
  return f.previaLista;
}
const soltarPrevia = (f) => { if (f && f.previa) { liberar(f.previa); f.previa = null; } };

// Miniaturas de cada look (y del Auto), hechas una vez por foto sobre una copia chica.
async function miniaturas(foto) {
  if (foto.miniaturas) return foto.miniaturas;
  let base = await asegurarPrevia(foto);
  if (!base.width) base = await asegurarPrevia(foto);
  const W = 120, H = Math.max(1, Math.round((120 * base.height) / base.width));
  const c = nuevoLienzo(W, H), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(base, 0, 0, W, H);
  const crudo = g.getImageData(0, 0, W, H);
  if (!foto.auto) foto.auto = lookAuto(estadisticas(crudo.data));
  const m = {};
  for (const p of [presetAuto(foto.auto), ...PRESETS]) {
    const img = new ImageData(new Uint8ClampedArray(crudo.data), W, H);
    revelarPixeles(img.data, W, H, { ...p, fecha: false });
    g.putImageData(img, 0, 0);
    m[p.id] = c.toDataURL('image/jpeg', 0.8);
  }
  liberar(c);
  foto.miniaturas = m;
  return m;
}

// ---------- Galería ----------

const galeria = abrirGaleria();
let persistenciaPedida = false, avisoGaleria = '';

// Después de sacar una foto: le da un id y la guarda en el teléfono.
function registrarFoto(foto) {
  foto.id = foto.id || nuevoId();
  foto.guardada = false;
  foto.historial = foto.historial || [];
  if (foto.info.nivel === undefined) foto.info.nivel = fuente && fuente.tipo === 'video' && typeof estado.nivel === 'number' ? Math.round(estado.nivel * 10) / 10 : null;
  if (foto.info.frontal === undefined) foto.info.frontal = !!estado.frontal;
  // Con el visor abierto (disparo automático), la lista se corrió un lugar.
  if ($('visor').open && fotos[0] === foto && fotos.length > 1) { fotoActual++; pintarVisor(); }
  if (!persistenciaPedida) { persistenciaPedida = true; pedirPersistencia(); }
  asentar(foto);
  actualizarGaleria();
}

// Escribe la foto en el teléfono. Si no hay lugar, la foto sigue en memoria
// (se puede ver, editar y mandar a Fotos), se avisa en el momento y se vuelve a
// intentar cuando se borra otra o se guardan en Fotos.
async function asentar(foto) {
  const ok = await galeria.agregar(foto);
  foto.sinLugar = !ok && (await galeria.disponible());
  if (foto.sinLugar) {
    avisoGaleria = `No hay lugar en el teléfono: ${fotos.filter((f) => f.sinLugar).length > 1 ? 'las últimas fotos se pierden' : 'la última foto se pierde'} si cerrás la app. Guardá en Fotos o borrá algunas.`;
    avisarArriba('Sin lugar para guardar: mandala a Fotos');
  }
}
async function reintentarSinLugar() {
  for (const f of fotos.filter((x) => x.sinLugar)) { await asentar(f); if (f.sinLugar) return; }
}

// Un aviso corto sobre el visor de la cámara.
let topeAviso = 0;
function avisarArriba(texto) {
  let a = $('avisoFoto');
  if (!a) {
    a = document.createElement('div');
    a.id = 'avisoFoto'; a.className = 'tip-pose'; a.setAttribute('role', 'status'); a.style.bottom = '58px';
    $('cuadro').append(a);
  }
  a.textContent = texto; a.hidden = false;
  clearTimeout(topeAviso);
  topeAviso = setTimeout(() => { a.hidden = true; }, 6000);
}

async function cargarGaleria() {
  const cargadas = await galeria.cargar();
  if (!cargadas.length) return;
  for (const f of cargadas) if (f.mini) f.miniUrl = URL.createObjectURL(f.mini);
  unir(fotos, cargadas);
  actualizarGaleria();
  if ($('visor').open) pintarVisor();
}

function actualizarGaleria(salto = false) {
  const b = $('botonGaleria'), f = fotos[0];
  b.classList.toggle('con-foto', !!f);
  const img = f && (f.miniUrl || f.url);
  b.style.backgroundImage = img ? `url("${img}")` : '';
  if (f && !img) asegurar(f).then((ok) => ok && actualizarGaleria());
  const n = pendientes(fotos).length;
  b.dataset.pendientes = n ? String(n) : '';
  b.setAttribute('aria-label', n ? `Ver fotos (${n} sin guardar en Fotos)` : 'Ver fotos');
  const inicio = $('inicioFotos');
  inicio.hidden = !fotos.length;
  inicio.textContent = fotos.length === 1 ? 'Ver tu foto' : `Ver tus ${fotos.length} fotos`;
  if (salto) { b.classList.remove('salto'); void b.offsetWidth; b.classList.add('salto'); }
}

function abrirVisor(i = 0) {
  if (!fotos.length) return;
  fotoActual = Math.min(i, fotos.length - 1);
  $('visorNota').textContent = avisoGaleria;
  avisoGaleria = '';
  $('visorLienzo').hidden = true;
  desarmarBorrar();
  pintarVisor();
  if (!$('visor').open) $('visor').showModal();
}

// Pasar a otra foto (tira, deslizar o flechas). `dir` anima la entrada.
function irAFoto(i, dir = 0) {
  if (i < 0 || i >= fotos.length || i === fotoActual) return;
  soltarPrevia(fotos[fotoActual]);
  fotoActual = i;
  editor.arrastrando = false;
  $('visorLienzo').hidden = true;
  $('visorNota').textContent = '';
  desarmarBorrar();
  pintarVisor();
  aliviarMemoria();
  const img = $('visorImagen');
  if (dir) { img.classList.remove('desde-der', 'desde-izq'); void img.offsetWidth; img.classList.add(dir > 0 ? 'desde-der' : 'desde-izq'); }
}

// ---------- Editor: Looks, Ajustes, Efectos y Marcos ----------

const editor = { pestana: 'looks', ajuste: 'brillo', efecto: 'grano', arrastrando: false };
const conSigno = (v) => (v > 0 ? `+${v}` : String(v));
const formatoGrados = (g) => (g ? `${g > 0 ? '+' : '−'}${Math.abs(g).toFixed(1).replace('.', ',')}°` : '0°');

// El ángulo que propone "Auto" en Enderezar: el del nivel al sacar la foto.
function anguloAuto(f) {
  const n = f.info && f.info.nivel;
  if (typeof n !== 'number' || Math.abs(n) < 0.2) return null;
  const g = f.info.frontal ? -n : n; // la frontal sale espejada
  return Math.round(Math.max(-ENDEREZAR_MAX, Math.min(ENDEREZAR_MAX, g)) * 10) / 10;
}

// Deshacer: cada cambio guarda la receta de antes.
const recetaGuardable = (f) => ({ presetId: f.presetId, ajustes: { ...f.ajustes }, efectos: { ...f.efectos }, marco: f.marco, auto: f.auto || null });
function anotarHistorial(f) {
  f.historial = f.historial || [];
  f.historial.push(recetaGuardable(f));
  if (f.historial.length > 40) f.historial.shift();
}
function puedeDeshacer(f) {
  const ahora = JSON.stringify(recetaGuardable(f));
  return !!f.historial && f.historial.some((r) => JSON.stringify(r) !== ahora);
}
function deshacer() {
  const f = fotos[fotoActual];
  if (!f || !f.historial) return;
  const ahora = JSON.stringify(recetaGuardable(f));
  let r;
  do r = f.historial.pop(); while (r && JSON.stringify(r) === ahora);
  if (r) retocar(r, false); else pintarVisor();
}

function rotuloEditor(f) {
  if (editor.pestana === 'looks') return lookDe(f).nombre;
  if (editor.pestana === 'marcos') return MARCOS.find((m) => m.id === f.marco).nombre;
  if (editor.pestana === 'ajustes') {
    if (editor.ajuste === 'enderezar') return `Enderezar  ${formatoGrados(f.ajustes.enderezar || 0)}`;
    return `${AJUSTES.find((a) => a.id === editor.ajuste).nombre}  ${conSigno(f.ajustes[editor.ajuste] || 0)}`;
  }
  const e = EFECTOS.find((x) => x.id === editor.efecto);
  return e.id === 'fecha' ? `Fecha  ${f.efectos.fecha ? 'sí' : 'no'}` : `${e.nombre}  ${f.efectos[e.id]}`;
}

function pintarVisor() {
  const f = fotos[fotoActual];
  if (!f) return;
  const img = $('visorImagen');
  const src = f.url || f.miniUrl || '';
  if (img.getAttribute('src') !== src) { if (src) img.src = src; else img.removeAttribute('src'); }
  if (!f.url) {
    if (!$('visorNota').textContent) $('visorNota').textContent = 'Revelando…';
    asegurar(f).then((ok) => {
      if (!ok || fotos[fotoActual] !== f || !$('visor').open) return;
      if ($('visorNota').textContent === 'Revelando…') $('visorNota').textContent = '';
      pintarVisor();
    });
  }
  else programarCompleta(f);
  const tira = $('visorTira');
  tira.hidden = fotos.length < 2;
  // Los botones se rehacen solo si cambió la cantidad: con cientos de fotos,
  // volver a armar la tira en cada toque trababa el editor.
  if (tira.children.length !== fotos.length) tira.innerHTML = fotos.map((_, i) => `<button type="button" data-i="${i}" aria-label="Foto ${i + 1}"></button>`).join('');
  [...tira.children].forEach((b, i) => {
    const u = fotos[i].miniUrl || fotos[i].url || '';
    if (b.dataset.u !== u) { b.dataset.u = u; b.style.backgroundImage = u ? `url("${u}")` : ''; }
    if ((i === fotoActual) !== b.hasAttribute('aria-current')) { if (i === fotoActual) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); }
  });
  const actual = tira.querySelector('[aria-current]');
  if (actual && actual.scrollIntoView) actual.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  $('visorTitulo').textContent = fotos.length > 1 ? `${fotoActual + 1} de ${fotos.length}` : 'Foto';
  $('visorLookNombre').textContent = rotuloEditor(f);
  $('visorDeshacer').disabled = !puedeDeshacer(f);
  const n = pendientes(fotos).length;
  $('visorPendientes').hidden = n === 0 || fotos.length < 2;
  $('visorPendientesTexto').textContent = `${n} sin guardar en Fotos`;
  $('visorGuardarTodas').textContent = n > LOTE ? `Guardar ${LOTE}` : n === fotos.length ? 'Guardar todas' : n === 1 ? 'Guardarla' : `Guardar las ${n}`;
  const p = editor.pestana;
  $('visorPestanas').querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.pestana === p)));
  $('visorLooks').hidden = p !== 'looks';
  $('visorAjuste').hidden = p !== 'ajustes' && p !== 'efectos';
  $('visorMarcos').hidden = p !== 'marcos';

  if (p === 'looks') {
    const looks = $('visorLooks');
    const lista = [{ id: 'auto', nombre: 'Auto' }, ...PRESETS];
    looks.innerHTML = lista.map((x) => `<button type="button" class="look" data-look="${x.id}" aria-pressed="${x.id === f.presetId}" aria-label="${x.nombre}"><span></span></button>`).join('');
    miniaturas(f).then((m) => {
      if (fotos[fotoActual] !== f) return;
      looks.querySelectorAll('button').forEach((b) => { b.querySelector('span').style.backgroundImage = `url("${m[b.dataset.look]}")`; });
    }).catch((e) => console.warn('Miniaturas:', e.message));
  } else if (p === 'ajustes' || p === 'efectos') {
    const lista = p === 'ajustes' ? AJUSTES : EFECTOS, sel = p === 'ajustes' ? editor.ajuste : editor.efecto;
    const tocado = (x) => (p === 'ajustes' ? !!f.ajustes[x.id] : x.id === 'fecha' ? f.efectos.fecha : f.efectos[x.id] > 0);
    let html = lista.map((x) => `<button type="button" class="chip${tocado(x) ? ' tocado' : ''}" data-opcion="${x.id}" aria-pressed="${x.id === sel}">${x.nombre}</button>`).join('');
    const auto = sel === 'enderezar' ? anguloAuto(f) : null;
    if (auto !== null) html += `<button type="button" class="chip accion" data-opcion="enderezar-auto" aria-pressed="${f.ajustes.enderezar === auto}" aria-label="Enderezar con el nivel de la cámara">Auto</button>`;
    if (sel === 'enderezar') html += '<button type="button" class="chip accion" data-opcion="girar" aria-label="Girar un cuarto de vuelta">Girar 90°</button>';
    $('visorOpciones').innerHTML = html;
    const d = $('visorDeslizador');
    d.hidden = sel === 'fecha';
    d.min = p === 'ajustes' ? -100 : 0;
    d.value = sel === 'enderezar' ? Math.round((f.ajustes.enderezar || 0) * 10) : p === 'ajustes' ? f.ajustes[sel] || 0 : sel === 'fecha' ? 0 : f.efectos[sel];
    d.setAttribute('aria-label', rotuloEditor(f));
  } else {
    $('visorMarcos').innerHTML = MARCOS.map((m) => `<button type="button" class="marco" data-marco="${m.id}" aria-pressed="${m.id === f.marco}"><i></i>${m.nombre}</button>`).join('');
    // Safari no dice qué iPhone es: se propone el más probable y se puede corregir.
    if (conNombre(f) && f.info.camara !== null && /iPhone/.test(navigator.userAgent)) {
      const mio = miTelefono(), primero = posibles(pantallaPropia(), equipo.lentes).map((m) => m.nombre);
      const nombres = [...new Set([mio, ...primero, ...IPHONES.map((m) => m.nombre)])];
      $('visorMarcos').insertAdjacentHTML('beforeend', `<label class="telefono">Tu teléfono <select id="visorTelefono">${nombres.map((n) => `<option${n === mio ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`);
    }
  }
}

// Vista previa chica mientras se mueve un deslizador (o hasta que termina de
// revelarse un cambio): sale al toque, sobre una copia de 540 px.
let previaPedida = false;
function pedirPrevia() {
  if (previaPedida) return;
  previaPedida = true;
  requestAnimationFrame(async () => {
    previaPedida = false;
    const f = fotos[fotoActual];
    if (!f) return;
    const base = await asegurarPrevia(f);
    if (fotos[fotoActual] !== f || f.vistaVersion === f.version || !base.width) return;
    let c = enderezar(base, f.ajustes.enderezar || 0, nuevoLienzo);
    if (c === base) { c = nuevoLienzo(base.width, base.height); c.getContext('2d').drawImage(base, 0, 0); }
    revelar(c.getContext('2d', { willReadFrequently: true }), c.width, c.height, recetaDe(f), f.info.fecha);
    if (f.marco !== 'ninguno') { const r = enmarcar(c, textoMarco(f), nuevoLienzo, f.marco); liberar(c); c = r; }
    const l = $('visorLienzo');
    if (l.width !== c.width || l.height !== c.height) { l.width = c.width; l.height = c.height; }
    l.getContext('2d').drawImage(c, 0, 0);
    liberar(c);
    l.hidden = false;
  });
}

// Cualquier cambio: se vuelve a revelar desde el original y se guarda la receta.
async function retocar(cambio, anotar = true) {
  const f = fotos[fotoActual];
  if (!f) return;
  if (anotar) anotarHistorial(f);
  // Girada, la copia chica y las miniaturas de los looks ya no sirven.
  if (cambio.ajustes && (cambio.ajustes.cuartos || 0) !== (f.ajustes.cuartos || 0)) { soltarPrevia(f); f.miniaturas = null; }
  Object.assign(f, cambio, { guardada: false });
  const v = ++f.version;
  f.blob = null; // la grande se vuelve a revelar (ver completa)
  clearTimeout(f.temporizador);
  $('visorNota').textContent = 'Revelando…';
  pintarVisor();
  pedirPrevia();
  let ok = false;
  try { ok = await revelarFoto(f); } catch (e) { if (f.version === v) $('visorNota').textContent = 'No pude revelar la foto: ' + e.message; return; }
  if (!ok || f.version !== v) return;
  $('visorNota').textContent = '';
  pintarVisor();
  const img = $('visorImagen');
  if (img.decode) await img.decode().catch(() => {});
  if (f.version === v) $('visorLienzo').hidden = true;
  actualizarGaleria();
  galeria.actualizar(f);
}

function moverDeslizador(final) {
  const f = fotos[fotoActual], v = +$('visorDeslizador').value;
  if (!f || (editor.pestana === 'efectos' && editor.efecto === 'fecha')) return;
  if (!editor.arrastrando) { anotarHistorial(f); editor.arrastrando = true; }
  if (editor.pestana === 'ajustes') f.ajustes = { ...f.ajustes, [editor.ajuste]: editor.ajuste === 'enderezar' ? v / 10 : v };
  else f.efectos = { ...f.efectos, [editor.efecto]: v };
  $('visorLookNombre').textContent = rotuloEditor(f);
  if (final) { editor.arrastrando = false; retocar({}, false); }
  else { f.version++; f.blob = null; clearTimeout(f.temporizador); pedirPrevia(); }
}

function elegirOpcion(id) {
  const f = fotos[fotoActual];
  if (id === 'enderezar-auto') {
    const a = anguloAuto(f);
    retocar({ ajustes: { ...f.ajustes, enderezar: f.ajustes.enderezar === a ? 0 : a } });
    return;
  }
  if (id === 'girar') {
    retocar({ ajustes: { ...f.ajustes, cuartos: ((f.ajustes.cuartos || 0) + 1) % 4 } });
    return;
  }
  if (editor.pestana === 'ajustes') { editor.ajuste = id; pintarVisor(); return; }
  editor.efecto = id;
  if (id === 'fecha') retocar({ efectos: { ...f.efectos, fecha: !f.efectos.fecha } });
  else pintarVisor();
}

async function elegirLook(id) {
  const f = fotos[fotoActual];
  if (id === 'auto') {
    if (!f.auto) await miniaturas(f).catch(() => {});
    if (fotos[fotoActual] !== f) return;
    retocar({ presetId: 'auto', auto: f.auto || { brillo: 0, contraste: 0, saturacion: 0, calidez: 0 }, efectos: { grano: 0, vineta: 0, fecha: false } });
    return;
  }
  retocar({ presetId: id, efectos: efectosDe(PRESETS.find((p) => p.id === id)) });
}

// ---------- Guardar en Fotos ----------

function descargar(archivo) {
  const u = URL.createObjectURL(archivo);
  const a = document.createElement('a');
  a.href = u; a.download = archivo.name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}

function marcarGuardadas(lista) {
  for (const f of lista) { f.guardada = true; galeria.actualizar(f); }
  actualizarGaleria();
  if ($('visor').open) pintarVisor();
}

// Comparte (en iPhone: "Guardar imagen") o, si no se puede, descarga de a una.
let guardando = false;
async function guardarVarias(lista) {
  if (guardando || !lista.length) return;
  guardando = true;
  const nota = $('visorNota'), varias = lista.length > 1;
  try {
    const listas = lista.every((f) => (f.blob && f.blobVersion === f.version) || esCruda(f));
    if (!listas) nota.textContent = varias ? `Preparando ${lista.length} fotos…` : 'Preparando la foto…';
    const blobs = [];
    for (const f of lista) {
      if (!listas && varias) nota.textContent = `Preparando ${blobs.length + 1} de ${lista.length}…`;
      blobs.push(await completa(f));
    }
    const nombres = nombresUnicos(lista.map((f) => f.nombre));
    const archivos = blobs.map((b, i) => new File([conFecha(b, lista[i].info.fecha)], nombres[i], { type: 'image/jpeg' }));
    if (navigator.canShare && navigator.canShare({ files: archivos })) {
      nota.textContent = varias ? `Elegí "Guardar ${lista.length} imágenes" para mandarlas a Fotos.` : 'Elegí "Guardar imagen" para mandarla a Fotos.';
      try { await navigator.share({ files: archivos }); }
      catch (e) {
        if (e.name === 'AbortError') { nota.textContent = ''; return; }
        // Si tardó en prepararlas, el navegador puede pedir otro toque.
        if (e.name === 'NotAllowedError' && !listas) { nota.textContent = varias ? 'Listas: tocá de nuevo para guardarlas.' : 'Lista: tocá Guardar de nuevo.'; return; }
        throw e;
      }
      marcarGuardadas(lista);
      const faltan = pendientes(fotos).length;
      nota.textContent = varias && faltan ? `Van ${lista.length}. Quedan ${faltan} sin guardar.` : varias ? 'Fotos compartidas.' : 'Foto compartida.';
      return;
    }
    for (let i = 0; i < archivos.length; i++) { if (i) await espera(400); descargar(archivos[i]); }
    marcarGuardadas(lista);
    nota.textContent = varias ? `Descargadas: ${lista.length} fotos.` : 'Descargada como ' + nombres[0];
  } catch (e) {
    nota.textContent = 'No se pudo guardar: ' + e.message;
  } finally {
    guardando = false;
    // Las que esperan el segundo toque se quedan; las ya compartidas, se sueltan.
    if (lista.every((f) => f.guardada)) aliviarMemoria();
  }
}

const guardarFoto = () => guardarVarias([fotos[fotoActual]]);
// De a LOTE: para compartir, el navegador tiene todos los archivos en memoria.
const LOTE = 12;
const guardarTodas = () => guardarVarias(pendientes(fotos).slice(0, LOTE));

// Borrar pide un segundo toque: ahora la foto se borra también del teléfono.
let borrarArmado = 0, borrarTope = null;
function desarmarBorrar() {
  borrarArmado = 0; clearTimeout(borrarTope);
  const b = $('visorBorrar');
  b.textContent = 'Borrar'; b.classList.remove('armado');
}
function borrarFoto() {
  const b = $('visorBorrar');
  if (!borrarArmado) {
    borrarArmado = performance.now();
    b.textContent = 'Sí, borrar'; b.classList.add('armado');
    borrarTope = setTimeout(desarmarBorrar, 3000);
    return;
  }
  desarmarBorrar();
  const [f] = fotos.splice(fotoActual, 1);
  f.version++; // corta lo que se esté revelando
  clearTimeout(f.temporizador);
  galeria.borrar(f.id).then(reintentarSinLugar);
  for (const u of [f.url, f.miniUrl]) if (u) URL.revokeObjectURL(u);
  soltarPrevia(f);
  actualizarGaleria();
  if (!fotos.length) { $('visor').close(); return; }
  fotoActual = Math.min(fotoActual, fotos.length - 1);
  $('visorLienzo').hidden = true;
  pintarVisor();
}

// ---------- Controles ----------

function armarControles() {
  const modos = $('modos');
  modos.innerHTML = MODOS_UI.map(([id, nombre]) => `<button type="button" role="radio" data-modo="${id}">${nombre}</button>`).join('');
  modos.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    // Un escaneo o un cuadro fijado son del modo Escena: se sueltan.
    if (b.dataset.modo !== 'escena' && fijar.fase !== 'libre') { soltarFijado(); escena.escaneos++; }
    estado.modo = b.dataset.modo; imagenPendiente = true; consejoMostrado = ''; escena.sucio = true;
    if (estado.modo === 'personas') pedirPose();
    if (fuente && fuente.tipo === 'video' && optico.rango) volverALaBase(); // cada modo tiene su lente
    guardarPrefs(); pintarControles();
  });

  const estilos = $('estilos');
  estilos.innerHTML = Object.entries(ESTILOS).map(([id, e]) => `<button type="button" class="chip" data-estilo="${id}">${e.nombre}</button>`).join('');
  estilos.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    estado.estilo = b.dataset.estilo; escena.pedirVista = true; escena.dibujada = null; consejoMostrado = '';
    guardarPrefs(); pintarControles();
    reproponer(); // con un cuadro fijado, el del estilo nuevo
  });

  const poses = $('poses');
  poses.innerHTML = `<button type="button" class="pose" data-pose=""><span class="sin">∅</span>Sin pose</button>` +
    POSES.map((p) => `<button type="button" class="pose" data-pose="${p.id}">${svgPose(PLANTILLAS.get(p.id))}${p.nombre}</button>`).join('');
  poses.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    estado.poseId = b.dataset.pose || null;
    const p = poseElegida();
    if (p) estado.plano = p.tipo;
    guardarPrefs(); pintarControles();
  });

  const presets = $('presets');
  presets.innerHTML = PRESETS.map((p) => `<button type="button" class="chip" data-preset="${p.id}">${p.nombre}</button>`).join('');
  presets.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    estado.presetId = b.dataset.preset; escena.sucio = true; guardarPrefs(); pintarControles();
  });

  $('zooms').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    irAZoom(+b.dataset.zoom); pintarZooms();
  });

  $('botonProporcion').addEventListener('click', () => {
    estado.proporcion = (estado.proporcion + 1) % PROPORCIONES.length;
    guardarPrefs(); pintarControles(); ajustarCuadro();
    if (fuente) reiniciarAnalisis();
  });
  $('botonPlano').addEventListener('click', () => {
    const i = PLANOS.findIndex(([id]) => id === estado.plano);
    estado.plano = PLANOS[(i + 1) % PLANOS.length][0];
    guardarPrefs(); pintarControles();
  });
  $('botonComposicion').addEventListener('click', () => { estado.composicion = estado.composicion === 'centro' ? 'tercios' : 'centro'; guardarPrefs(); pintarControles(); });
  $('botonPanel').addEventListener('click', () => { estado.panel = !estado.panel; guardarPrefs(); pintarControles(); });
  $('botonAuto').addEventListener('click', () => { estado.auto = !estado.auto; guardarPrefs(); pintarControles(); });
  $('botonMedidor').addEventListener('click', alternarMedidor);
  $('botonDisparar').addEventListener('click', disparar);
  $('botonEscanear').addEventListener('click', escanear);
  $('botonOtra').addEventListener('click', otraOpcion);
  $('botonLinterna').addEventListener('click', cambiarLinterna);
  $('reactivar').addEventListener('click', () => {
    if (pista && pista.readyState === 'live' && !pista.muted) reproducir(fuente.el); else reabrir();
  });
  $('visor').addEventListener('close', () => revisarCamara());
  $('botonGaleria').addEventListener('click', () => abrirVisor(0));
  $('inicioFotos').addEventListener('click', () => abrirVisor(0));
  $('visorCerrar').addEventListener('click', () => $('visor').close());
  $('visor').addEventListener('close', () => { fotos.forEach(soltarPrevia); aliviarMemoria(); editor.arrastrando = false; desarmarBorrar(); });
  $('visorDeshacer').addEventListener('click', deshacer);
  $('visorGuardarTodas').addEventListener('click', guardarTodas);
  $('visorBorrar').addEventListener('click', borrarFoto);
  $('visorGuardar').addEventListener('click', guardarFoto);
  $('visorLooks').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    elegirLook(b.dataset.look);
  });
  $('visorPestanas').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { editor.pestana = b.dataset.pestana; pintarVisor(); } });
  $('visorOpciones').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) elegirOpcion(b.dataset.opcion); });
  $('visorDeslizador').addEventListener('input', () => moverDeslizador(false));
  $('visorDeslizador').addEventListener('change', () => moverDeslizador(true));
  $('visorMarcos').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) retocar({ marco: b.dataset.marco }); });
  $('visorMarcos').addEventListener('change', (e) => { if (e.target.id === 'visorTelefono') elegirTelefono(e.target.value); });
  $('visorRestablecer').addEventListener('click', () => {
    const f = fotos[fotoActual];
    retocar({ ajustes: {}, efectos: efectosDe(lookDe(f)), marco: 'ninguno' });
  });
  $('visorTira').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) irAFoto(+b.dataset.i); });
  // Deslizar la foto para pasar a la siguiente o a la anterior, como en Fotos.
  let toque = null;
  const visorFoto = $('visorImagen').parentNode;
  visorFoto.addEventListener('pointerdown', (e) => { toque = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
  visorFoto.addEventListener('pointercancel', () => { toque = null; });
  visorFoto.addEventListener('pointerup', (e) => {
    if (!toque || toque.id !== e.pointerId) return;
    const dx = e.clientX - toque.x, dy = e.clientY - toque.y;
    toque = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > 1.5 * Math.abs(dy)) irAFoto(fotoActual + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1);
  });
  $('visor').addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === 'ArrowRight') irAFoto(fotoActual + 1, 1);
    else if (e.key === 'ArrowLeft') irAFoto(fotoActual - 1, -1);
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); deshacer(); }
  });

  $('abrirCamara').addEventListener('click', abrirCamara);
  $('archivoFoto').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) abrirFoto(f).catch((err) => avisar('No pude abrir la foto: ' + err.message, true)); });
  document.addEventListener('keydown', (e) => {
    if ($('camara').hidden || $('visor').open) return;
    if (e.code !== 'Space' && e.key !== 'Enter') return;
    // Sobre un botón o un control, la tecla es de ese control (accesibilidad).
    if (e.target && e.target.closest && e.target.closest('button, input, select, textarea, a, label, [role], [contenteditable]')) return;
    e.preventDefault();
    if (!e.repeat) disparar();
  });
}

// Linterna: solo si la cámara la tiene (getCapabilities().torch).
function pintarLinterna() {
  const b = $('botonLinterna');
  b.hidden = !linterna.hay;
  b.setAttribute('aria-pressed', String(linterna.prendida));
}
async function cambiarLinterna() {
  if (!pista || !linterna.hay) return;
  const prender = !linterna.prendida;
  try {
    // En la misma cola que la lente y la foto: a la vez se pisan.
    const t = pista, p = optico.cola.then(() => t.applyConstraints(restricciones({ torch: prender })));
    optico.cola = p.catch(() => {});
    await p;
    linterna.prendida = prender;
  } catch (e) { console.warn('No pude usar la linterna', e); }
  pintarLinterna();
}

function pintarControles() {
  if (!MODOS_UI.some(([id]) => id === estado.modo)) estado.modo = 'escena';
  if (!PLANOS.some(([id]) => id === estado.plano)) estado.plano = 'cuerpo';
  if (!ESTILOS[estado.estilo]) estado.estilo = 'recomendado';
  if (!PROPORCIONES[estado.proporcion]) estado.proporcion = 0;
  const esEscena = estado.modo === 'escena';
  $('modos').querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.modo === estado.modo)));
  $('poses').hidden = esEscena;
  $('estilos').hidden = !esEscena;
  $('panel').hidden = !estado.panel;
  $('botonPanel').setAttribute('aria-expanded', String(estado.panel));
  // Insignias: lo que no es lo de siempre (estilo y filtro), como las de iOS.
  const ins = [];
  if (esEscena && estado.estilo !== 'recomendado') ins.push(ESTILOS[estado.estilo].nombre);
  if (!esEscena) ins.push(PLANOS.find(([id]) => id === estado.plano)[1]);
  if (estado.presetId !== 'natural') ins.push(presetElegido().nombre);
  $('insignias').innerHTML = ins.map((t) => `<span class="insignia">${t}</span>`).join('');
  $('opcionesPersonas').hidden = esEscena;
  $('botonEscanear').hidden = !esEscena;
  $('camara').dataset.modo = estado.modo;
  $('botonPlano').textContent = 'Plano: ' + PLANOS.find(([id]) => id === estado.plano)[1].toLowerCase();
  const disponibles = new Set(escena.disponibles.split(','));
  $('estilos').querySelectorAll('button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.estilo === estado.estilo));
    b.classList.toggle('apagado', !!escena.r && !disponibles.has(b.dataset.estilo));
  });
  $('poses').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.pose || null) === estado.poseId)));
  $('presets').querySelectorAll('button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.preset === estado.presetId));
    const sug = b.dataset.preset === escena.presetSugerido;
    b.classList.toggle('sugerido', sug);
    if (sug) b.setAttribute('aria-label', `${b.textContent} (sugerido)`); else b.removeAttribute('aria-label');
  });
  $('botonProporcion').textContent = PROPORCIONES[estado.proporcion][0];
  $('botonProporcion').setAttribute('aria-label', `Proporción ${PROPORCIONES[estado.proporcion][0].replace(':', ' por ')}`);
  const bc = $('botonComposicion');
  bc.textContent = estado.composicion === 'tercios' ? 'Tercios' : 'Centro';
  bc.setAttribute('aria-pressed', String(estado.composicion === 'tercios'));
  $('botonAuto').setAttribute('aria-pressed', String(estado.auto));

  const pose = poseElegida();
  $('tipPose').hidden = esEscena || !pose;
  $('tipPose').textContent = pose ? pose.tip : '';

  const preset = presetElegido();
  vivo.style.filter = cssFiltro(preset);
  $('vineta').style.background = cssCapa(preset);
  $('vineta').style.opacity = 1;
  $('fechaPrevia').hidden = !preset.fecha;
  $('fechaPrevia').textContent = textoFecha(new Date());
}

// ---------- App instalable (PWA) ----------

const enApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const esIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let pedidoInstalar = null;
function pintarInstalar() {
  // En Android/Chrome el navegador ofrece instalar; en iPhone hay que hacerlo desde Compartir.
  $('botonInstalar').hidden = enApp || !pedidoInstalar;
  $('ayudaInstalar').hidden = enApp || !esIOS || !!pedidoInstalar;
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); pedidoInstalar = e; pintarInstalar(); });
window.addEventListener('appinstalled', () => { pedidoInstalar = null; pintarInstalar(); });
$('botonInstalar').addEventListener('click', async () => {
  if (!pedidoInstalar) return;
  pedidoInstalar.prompt();
  try { await pedidoInstalar.userChoice; } catch { /* nada */ }
  pedidoInstalar = null; pintarInstalar();
});
pintarInstalar();
// Funciona sin internet y se actualiza sola (ver sw.js).
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Sin modo offline:', e));
  // Con la IA ya cargada, los modelos están en el caché HTTP: que el service
  // worker los guarde ahora para usarlos sin internet (sin bajarlos dos veces).
  cargaObjetos.catch(() => {}).then(() => navigator.serviceWorker.ready)
    .then((r) => r.active?.postMessage('guardarModelos'))
    .catch(() => {});
}

dibujarPortada();
armarControles();
pintarControles();
requestAnimationFrame(bucle);

// Acceso para pruebas automáticas y depuración desde la consola.
window.encuadre = {
  estado, escena, fotos, disparar, aplicarSugerencia, cargaObjetos, pedirPose, analista, fijar, escanear, optico, movimiento, linterna, revisarCamara,
  get pista() { return pista; }, get disparando() { return disparando; },
  get analisis() { return analisis; }, get vista() { return vista; },
  get detectores() { return { objetos: detObjetos, pose: detPose }; },
};

// La galería guardada en el teléfono (js/galeria.js).
cargarGaleria();
Object.assign(window.encuadre, { galeria, completa });
