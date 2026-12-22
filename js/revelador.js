// Worker del revelado: hace la cuenta de color, viñeta y grano sobre los
// pixeles, para que la interfaz no se trabe con las fotos grandes. Recibe y
// devuelve el buffer transferido (sin copiarlo). Ver revelarLienzo en app.js.
import { revelarPixeles } from './presets.js';

self.onmessage = (e) => {
  const { id, buffer, w, h, preset } = e.data;
  try {
    revelarPixeles(new Uint8ClampedArray(buffer), w, h, preset);
    self.postMessage({ id, buffer }, [buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
