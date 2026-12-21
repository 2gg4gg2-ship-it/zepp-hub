# Векторные иконки кнопок (Pillow, без эмодзи). Запуск: python3 tools/make_ui_icons.py
# Каждую фигуру рисуем в 8крестик и уменьшаем LANCZOS: получается ровный антиалиасинг на прозрачном фоне.
# Файлы: assets/icons/<имя>-w24.png, -w28.png (белые #F5F7FA), -k28.png (чёрные #000000), play-tg28.png (#1D8FE1).
import math, os
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'assets', 'icons')
WHITE = (245, 247, 250, 255)
BLACK = (0, 0, 0, 255)
TG = (29, 143, 225, 255)
SUP = 8  # коэффициент сглаживания


def canvas(px):
    return Image.new('RGBA', (px * SUP, px * SUP), (0, 0, 0, 0))


def finish(img, px):
    return img.resize((px, px), Image.LANCZOS)


def mic(c, s):
    d = ImageDraw.Draw(s)
    w = s.size[0]
    u = w / 24
    d.rounded_rectangle((8.5 * u, 2.5 * u, 15.5 * u, 14.5 * u), radius=3.5 * u, fill=c)
    d.arc((5 * u, 7 * u, 19 * u, 19 * u), 0, 180, fill=c, width=max(1, int(1.8 * u)))
    d.line((12 * u, 18.5 * u, 12 * u, 21.5 * u), fill=c, width=max(1, int(1.8 * u)))
    d.line((8 * u, 21.5 * u, 16 * u, 21.5 * u), fill=c, width=max(1, int(1.8 * u)))


def keyboard(c, s):
    d = ImageDraw.Draw(s)
    u = s.size[0] / 24
    d.rounded_rectangle((2 * u, 5 * u, 22 * u, 19 * u), radius=2.5 * u, outline=c, width=max(1, int(1.7 * u)))
    k = 1.7 * u
    for row, xs in ((8, (6, 10, 14, 18)), (12, (6, 10, 14, 18))):
        for x in xs:
            d.rounded_rectangle((x * u - k / 2, row * u - k / 2, x * u + k / 2, row * u + k / 2), radius=k / 3, fill=c)
    d.rounded_rectangle((7 * u, 15.4 * u, 17 * u, 16.6 * u), radius=0.6 * u, fill=c)


def star(cx, cy, r, c, d):
    # Четырёхлучевая звезда с вогнутыми сторонами (астроида: x = r·cos³, y = r·sin³).
    pts = []
    for i in range(96):
        a = 2 * math.pi * i / 96
        pts.append((cx + r * math.cos(a) ** 3, cy + r * math.sin(a) ** 3))
    d.polygon(pts, fill=c)


def sparkle(c, s):
    d = ImageDraw.Draw(s)
    u = s.size[0] / 24
    star(10.5 * u, 13 * u, 8.5 * u, c, d)
    star(19 * u, 4.5 * u, 3.2 * u, c, d)


def play(c, s):
    d = ImageDraw.Draw(s)
    u = s.size[0] / 24
    d.polygon([(8 * u, 5 * u), (19.5 * u, 12 * u), (8 * u, 19 * u)], fill=c)


def stop(c, s):
    d = ImageDraw.Draw(s)
    u = s.size[0] / 24
    d.rounded_rectangle((6 * u, 6 * u, 18 * u, 18 * u), radius=2 * u, fill=c)


def close(c, s):
    d = ImageDraw.Draw(s)
    u = s.size[0] / 24
    wd = max(1, int(2.2 * u))
    d.line((6 * u, 6 * u, 18 * u, 18 * u), fill=c, width=wd)
    d.line((18 * u, 6 * u, 6 * u, 18 * u), fill=c, width=wd)
    for (x, y) in ((6, 6), (18, 6), (6, 18), (18, 18)):
        r = wd / 2
        d.ellipse((x * u - r, y * u - r, x * u + r, y * u + r), fill=c)


def back(c, s):
    d = ImageDraw.Draw(s)
    u = s.size[0] / 24
    wd = max(1, int(2.2 * u))
    d.line((15 * u, 5.5 * u, 8.5 * u, 12 * u, 15 * u, 18.5 * u), fill=c, width=wd, joint='curve')
    r = wd / 2
    for (x, y) in ((15, 5.5), (15, 18.5)):
        d.ellipse((x * u - r, y * u - r, x * u + r, y * u + r), fill=c)


def pencil(c, s):
    d = ImageDraw.Draw(s)
    u = s.size[0] / 24
    d.polygon([(15.5 * u, 4 * u), (20 * u, 8.5 * u), (9 * u, 19.5 * u), (4 * u, 20 * u), (4.5 * u, 15 * u)], fill=c)


def check(c, s):
    d = ImageDraw.Draw(s)
    u = s.size[0] / 24
    wd = max(1, int(2.6 * u))
    d.line((4.5 * u, 12.5 * u, 9.5 * u, 17.5 * u, 19.5 * u, 6.5 * u), fill=c, width=wd, joint='curve')
    r = wd / 2
    for (x, y) in ((4.5, 12.5), (19.5, 6.5)):
        d.ellipse((x * u - r, y * u - r, x * u + r, y * u + r), fill=c)


def backspace(c, s):
    d = ImageDraw.Draw(s)
    u = s.size[0] / 24
    wd = max(1, int(1.8 * u))
    d.line((9 * u, 5.5 * u, 21 * u, 5.5 * u, 21 * u, 18.5 * u, 9 * u, 18.5 * u, 3 * u, 12 * u, 9 * u, 5.5 * u), fill=c, width=wd, joint='curve')
    d.line((12.5 * u, 9.5 * u, 17.5 * u, 14.5 * u), fill=c, width=wd)
    d.line((17.5 * u, 9.5 * u, 12.5 * u, 14.5 * u), fill=c, width=wd)


SHAPES = {
    'mic': mic, 'keyboard': keyboard, 'sparkle': sparkle, 'play': play, 'stop': stop,
    'close': close, 'back': back, 'pencil': pencil, 'check': check, 'backspace': backspace,
}


def save(name, px, color, fn):
    s = canvas(px)
    fn(color, s)
    finish(s, px).save(os.path.join(OUT, name))


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for name, fn in SHAPES.items():
        save(f'{name}-w24.png', 24, WHITE, fn)
        save(f'{name}-w28.png', 28, WHITE, fn)
        save(f'{name}-k28.png', 28, BLACK, fn)
    save('play-tg28.png', 28, TG, play)
    print('icons written:', len(os.listdir(OUT)))


# Иконки плиток меню (128 px, их рисовал make_icons.py): перекрашиваем под палитру брифа.
# Альфа-канал не трогаем, меняем только RGB там, где пиксель не прозрачный.
TILE_COLORS = {
    'sparkle.png': (0x7C, 0x69, 0xFF),  # ИИ-чат
    'globe.png': (0x2B, 0x7D, 0xE9),    # Браузер
    'plane.png': (0x1D, 0x8F, 0xE1),    # Telegram
    'gear.png': (0xD9, 0x94, 0x26),     # Тесты
}


def recolor_tiles():
    for name, rgb in TILE_COLORS.items():
        path = os.path.join(OUT, name)
        if not os.path.exists(path):
            continue
        img = Image.open(path).convert('RGBA')
        px = img.load()
        for y in range(img.height):
            for x in range(img.width):
                r, g, b, a = px[x, y]
                if a:
                    px[x, y] = (rgb[0], rgb[1], rgb[2], a)
        img.save(path)


if __name__ == '__main__':
    recolor_tiles()
    print('tiles recolored')
