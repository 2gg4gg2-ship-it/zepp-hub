# Белые векторные иконки для экранов макета (w24 и w28). Рисуем в 8×, уменьшаем LANCZOS.
# Запуск: python3 tools/make_design_icons.py -> assets/default.r/icons/<имя>-w24.png и -w28.png
import math, os
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'assets', 'default.r', 'icons')
WHITE = (245, 247, 250, 255)
SUP = 8


def canvas(px):
    return Image.new('RGBA', (px * SUP, px * SUP), (0, 0, 0, 0))


def finish(img, px, name):
    img.resize((px, px), Image.LANCZOS).save(os.path.join(OUT, f'{name}-w{px}.png'))


def stroke(d, pts, px, width=2.2, closed=False):
    s = [(x * SUP, y * SUP) for x, y in pts]
    if closed:
        s = s + [s[0]]
    d.line(s, fill=WHITE, width=int(width * SUP), joint='curve')


def draw(name, px):
    k = px / 28.0  # все координаты заданы в сетке 28 px и масштабируются
    img = canvas(px)
    d = ImageDraw.Draw(img)
    P = lambda pts: [(x * k, y * k) for x, y in pts]
    S = lambda v: v * k * SUP
    W = 2.2 * k

    def ell(cx, cy, rx, ry, fill=False):
        box = ((cx - rx) * k * SUP, (cy - ry) * k * SUP, (cx + rx) * k * SUP, (cy + ry) * k * SUP)
        if fill:
            d.ellipse(box, fill=WHITE)
        else:
            d.ellipse(box, outline=WHITE, width=int(W * SUP))

    if name == 'gear':
        pts = []
        for i in range(32):
            a = 2 * math.pi * i / 32
            r = 13.5 if (i % 4) in (0, 1) else 10.5
            pts.append((14 + r * math.cos(a), 14 + r * math.sin(a)))
        d.polygon([(x * k * SUP, y * k * SUP) for x, y in pts], fill=WHITE)
        ell(14, 14, 4, 4)
        d.ellipse((10.5 * k * SUP, 10.5 * k * SUP, 17.5 * k * SUP, 17.5 * k * SUP), fill=(0, 0, 0, 0))
    elif name == 'globe':
        ell(14, 14, 11, 11)
        ell(14, 14, 5, 11)
        stroke(d, P([(3, 14), (25, 14)]), px, W)
    elif name == 'plane':
        d.polygon([(x * k * SUP, y * k * SUP) for x, y in [(3, 13), (25, 4), (19, 24), (13, 17)]], fill=WHITE)
        stroke(d, P([(13, 17), (25, 4)]), px, W * 0.8)
    elif name == 'warning':
        stroke(d, P([(14, 3), (26, 24), (2, 24)]), px, W, closed=True)
        stroke(d, P([(14, 10), (14, 17)]), px, W)
        ell(14, 21, 1.3, 1.3, fill=True)
    elif name == 'info':
        ell(14, 14, 11, 11)
        ell(14, 8.5, 1.4, 1.4, fill=True)
        stroke(d, P([(14, 12.5), (14, 20)]), px, W)
    elif name == 'school':
        stroke(d, P([(14, 5), (27, 11), (14, 17), (1, 11), (14, 5)]), px, W, closed=True)
        stroke(d, P([(7, 14), (7, 21), (14, 24), (21, 21), (21, 14)]), px, W)
        stroke(d, P([(25, 12), (25, 20)]), px, W)
    elif name == 'bulb':
        ell(14, 11, 8, 8)
        stroke(d, P([(10, 19), (10, 22), (18, 22), (18, 19)]), px, W)
        stroke(d, P([(11, 25), (17, 25)]), px, W)
    elif name == 'translate':
        stroke(d, P([(3, 4), (16, 4), (16, 17), (3, 17), (3, 4)]), px, W, closed=True)
        stroke(d, P([(10, 21), (25, 21), (25, 10), (12, 10)]), px, W)
    elif name == 'cloud':
        ell(10, 16, 6, 6, fill=True)
        ell(17, 12, 8, 8, fill=True)
        d.rectangle((4 * k * SUP, 16 * k * SUP, 23 * k * SUP, 22 * k * SUP), fill=WHITE)
        ell(23, 17, 5, 5, fill=True)
    elif name == 'signal':
        for i, h in enumerate([6, 11, 16, 22]):
            x = 4 + i * 6
            d.rectangle((x * k * SUP, (26 - h) * k * SUP, (x + 3.6) * k * SUP, 26 * k * SUP), fill=WHITE)
    elif name == 'chat':
        stroke(d, P([(3, 4), (25, 4), (25, 19), (13, 19), (7, 24), (7, 19), (3, 19), (3, 4)]), px, W, closed=True)
    elif name == 'vibro':
        stroke(d, P([(8, 3), (20, 3), (20, 25), (8, 25), (8, 3)]), px, W, closed=True)
        stroke(d, P([(3, 9), (3, 19)]), px, W)
        stroke(d, P([(25, 9), (25, 19)]), px, W)
    else:
        raise SystemExit('unknown icon ' + name)
    for px_out in (24, 28):
        pass
    return img


NAMES = ['gear', 'globe', 'plane', 'warning', 'info', 'school', 'bulb', 'translate', 'cloud', 'signal', 'chat', 'vibro']

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for n in NAMES:
        for px in (24, 28):
            finish(draw(n, px), px, n)
    print('ok', len(NAMES) * 2, 'files')
