#!/usr/bin/env python3
"""Genera los recursos de las pruebas e2e: paisajes sintéticos chicos y un video
.y4m corto para la cámara falsa de Chromium.

    python3 tests/e2e/recursos/generar.py [carpeta_salida]

Por defecto escribe en tests/e2e/recursos/generados/ (ignorada por git). Si los
archivos ya existen no hace nada (pasá --forzar para regenerarlos). Cada archivo
se escribe en un temporal y se renombra, así dos pruebas que lo llamen a la vez
no ven un archivo a medio escribir. Necesita Pillow.
"""
import math
import os
import random
import sys

from PIL import Image, ImageDraw, ImageFilter

AQUI = os.path.dirname(os.path.abspath(__file__))
ANCHO, ALTO = 960, 720  # 4:3, como una foto de celular, pero liviana


def degradado(dib, w, y0, y1, c0, c1):
    for y in range(y0, y1):
        t = (y - y0) / max(1, y1 - y0 - 1)
        c = tuple(round(a + (b - a) * t) for a, b in zip(c0, c1))
        dib.line([(0, y), (w, y)], fill=c)


def atardecer():
    """Sol bajo sobre el mar y un barquito chico, los dos amontonados a la derecha."""
    w, h = ANCHO, ALTO
    im = Image.new('RGB', (w, h))
    d = ImageDraw.Draw(im)
    hz = int(h * 0.58)
    degradado(d, w, 0, hz, (40, 30, 90), (250, 140, 60))
    degradado(d, w, hz, h, (90, 60, 80), (20, 25, 50))
    sx, sy, r = int(w * 0.64), hz - 34, 34
    d.ellipse([sx - r, sy - r, sx + r, sy + r], fill=(255, 210, 120))
    for i in range(14):  # reflejo del sol en el agua
        y = hz + 8 + i * 14
        a = 70 - i * 4
        d.line([(sx - a, y), (sx + a, y)], fill=(250, 170, 90), width=3)
    # Barco: casco y vela, en el tercio derecho.
    bx, by = int(w * 0.82), hz + 22
    d.polygon([(bx - 46, by), (bx + 46, by), (bx + 30, by + 18), (bx - 30, by + 18)], fill=(25, 20, 30))
    d.polygon([(bx - 2, by - 4), (bx - 2, by - 78), (bx + 40, by - 8)], fill=(235, 225, 210))
    d.line([(bx - 2, by), (bx - 2, by - 84)], fill=(30, 25, 30), width=3)
    return im


def lago():
    """Montaña nevada que se refleja en un lago, con orilla de pinos."""
    w, h = ANCHO, ALTO
    im = Image.new('RGB', (w, h))
    d = ImageDraw.Draw(im)
    hz = int(h * 0.55)
    degradado(d, w, 0, hz, (110, 160, 220), (200, 225, 245))
    cima = (int(w * 0.62), int(h * 0.16))
    monte = [(int(w * 0.25), hz), cima, (int(w * 0.95), hz)]
    d.polygon(monte, fill=(90, 95, 115))
    nieve = [(cima[0] - 70, cima[1] + 90), cima, (cima[0] + 80, cima[1] + 95), (cima[0] + 20, cima[1] + 70)]
    d.polygon(nieve, fill=(245, 245, 250))
    degradado(d, w, hz, h, (70, 110, 150), (30, 55, 80))
    refl = [(x, 2 * hz - y) for x, y in monte]
    d.polygon(refl, fill=(65, 80, 105))
    rnd = random.Random(3)
    for x in range(0, w, 22):  # pinos en la orilla
        alto = rnd.randint(28, 55)
        d.polygon([(x, hz + 4), (x + 11, hz + 4 - alto), (x + 22, hz + 4)], fill=(20, 50, 30))
    return im.filter(ImageFilter.GaussianBlur(0.6))


def arbol():
    """Un árbol solo en el horizonte de una llanura, mucho cielo."""
    w, h = ANCHO, ALTO
    im = Image.new('RGB', (w, h))
    d = ImageDraw.Draw(im)
    hz = int(h * 0.70)
    degradado(d, w, 0, hz, (120, 170, 230), (225, 235, 245))
    degradado(d, w, hz, h, (120, 150, 60), (70, 100, 40))
    tx = int(w * 0.66)
    d.rectangle([tx - 7, hz - 90, tx + 7, hz + 4], fill=(70, 45, 30))
    for dx, dy, r in [(0, -130, 62), (-45, -105, 44), (45, -105, 46), (0, -175, 40)]:
        d.ellipse([tx + dx - r, hz + dy - r, tx + dx + r, hz + dy + r], fill=(40, 90, 40))
    for cx, cy in [(180, 120), (420, 90)]:  # nubes
        for k in range(4):
            d.ellipse([cx + k * 34 - 40, cy - 22 + (k % 2) * 8, cx + k * 34 + 40, cy + 26], fill=(250, 250, 252))
    return im


def borde(w=ALTO, h=ANCHO, fx=0.09):
    """Sujeto (un faro rojo y blanco) pegado al borde izquierdo, el resto vacío.
    Vertical (3:4), como la vista de la cámara, así el faro queda de verdad
    cerca del borde."""
    im = Image.new('RGB', (w, h))
    d = ImageDraw.Draw(im)
    hz = int(h * 0.62)
    degradado(d, w, 0, hz, (150, 190, 230), (230, 240, 250))
    degradado(d, w, hz, h, (50, 100, 140), (25, 60, 95))
    fx = int(w * fx)
    d.polygon([(fx - 34, hz + 10), (fx - 20, hz - 230), (fx + 20, hz - 230), (fx + 34, hz + 10)], fill=(240, 240, 235))
    for i in range(3):
        y = hz - 190 + i * 70
        d.rectangle([fx - 30 + i * 4, y, fx + 30 - i * 4, y + 28], fill=(200, 40, 40))
    d.rectangle([fx - 26, hz - 262, fx + 26, hz - 230], fill=(255, 230, 120))
    d.polygon([(fx - 30, hz - 262), (fx, hz - 292), (fx + 30, hz - 262)], fill=(40, 40, 50))
    d.rectangle([0, hz + 6, fx + 70, hz + 26], fill=(90, 80, 70))  # escollera
    return im


def borde_apaisado():
    """El mismo faro, en una foto apaisada (4:3) y al 7 % del borde: el campo
    3:4 de la cámara recorta los costados y el faro queda afuera. Adentro solo
    hay cielo y mar: no hay nada que encuadrar."""
    return borde(ANCHO, ALTO, 0.07)


FOTOS = {'atardecer.jpg': atardecer, 'lago.jpg': lago, 'arbol.jpg': arbol, 'borde.jpg': borde, 'borde_apaisado.jpg': borde_apaisado}


def video_y4m(ruta, w=320, h=240, fps=15, segundos=2):
    """Panea despacio de izquierda a derecha sobre el atardecer (4:2:0)."""
    base = atardecer()
    alto = round(h * 1.25)
    panorama = base.resize((round(base.width * alto / base.height), alto), Image.LANCZOS)
    cuadros = fps * segundos
    margen_x = panorama.width - w
    with open(ruta, 'wb') as f:
        f.write(f'YUV4MPEG2 W{w} H{h} F{fps}:1 Ip A1:1 C420jpeg\n'.encode())
        for i in range(cuadros):
            # Ida y vuelta suave: el video se repite sin salto.
            t = 0.5 - 0.5 * math.cos(2 * math.pi * i / cuadros)
            x = round(margen_x * (0.3 + 0.4 * t))
            y = round((panorama.height - h) * 0.5)
            ycc = panorama.crop((x, y, x + w, y + h)).convert('YCbCr')
            Y, Cb, Cr = ycc.split()
            f.write(b'FRAME\n')
            f.write(Y.tobytes())
            f.write(Cb.resize((w // 2, h // 2), Image.BILINEAR).tobytes())
            f.write(Cr.resize((w // 2, h // 2), Image.BILINEAR).tobytes())


def escribir(ruta, hacer):
    tmp = f'{ruta}.{os.getpid()}.tmp'
    hacer(tmp)
    os.replace(tmp, ruta)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    forzar = '--forzar' in sys.argv
    salida = os.path.abspath(args[0]) if args else os.path.join(AQUI, 'generados')
    os.makedirs(salida, exist_ok=True)
    for nombre, hacer in FOTOS.items():
        ruta = os.path.join(salida, nombre)
        if forzar or not os.path.exists(ruta):
            escribir(ruta, lambda t, hacer=hacer: hacer().save(t, 'JPEG', quality=85))
    ruta = os.path.join(salida, 'paneo.y4m')
    if forzar or not os.path.exists(ruta):
        escribir(ruta, video_y4m)
    print(salida)


if __name__ == '__main__':
    main()
