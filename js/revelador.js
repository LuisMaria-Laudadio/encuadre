// Worker del revelado, para que ni la vista previa ni la interfaz se traben con
// las fotos grandes. Tres pedidos:
//   tomar    la foto recién sacada: elegir la fuente, recortar, guardar y revelar
//   revelar  una foto de la galería, desde el original
//   (nada)   solo la cuenta de color sobre los pixeles, para los navegadores sin
//            OffscreenCanvas: recibe y devuelve el buffer transferido
import { revelarPixeles } from './presets.js';
import { tomar, revelarImagen } from './revelado.js';

const medios = {
  crear: (w, h) => new OffscreenCanvas(w, h),
  aBlob: (c, q) => c.convertToBlob({ type: 'image/jpeg', quality: q }),
};

// De a uno: dos fotos de 12 MP a la vez no entran en la memoria de un teléfono.
let cola = Promise.resolve();
self.onmessage = (e) => { cola = cola.then(() => atender(e.data)); };

async function atender({ id, tipo, buffer, w, h, preset, toma, original, revelado }) {
  try {
    if (tipo === 'tomar') self.postMessage({ id, resultado: await tomar(toma, revelado, medios) });
    else if (tipo === 'revelar') {
      const bmp = await createImageBitmap(original);
      try { self.postMessage({ id, resultado: await revelarImagen(bmp, revelado, medios) }); } finally { bmp.close(); }
    } else {
      revelarPixeles(new Uint8ClampedArray(buffer), w, h, preset);
      self.postMessage({ id, resultado: buffer }, [buffer]);
    }
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
}
