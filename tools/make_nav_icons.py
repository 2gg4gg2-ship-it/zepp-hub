# Шевроны пагинации ответа (‹ и ›), белые, 28 px. Запуск: python3 tools/make_nav_icons.py
# Рисуем в 8× и уменьшаем LANCZOS, как в make_ui_icons.py. Файлы: assets/default.r/icons/chevl-w28.png, chevr-w28.png.
import os
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'assets', 'default.r', 'icons')
WHITE = (245, 247, 250, 255)
SUP = 8
PX = 28


def chevron(points, px):
    img = Image.new('RGBA', (px * SUP, px * SUP), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    width = int(3.4 * SUP)
    scaled = [(x * SUP, y * SUP) for x, y in points]
    d.line(scaled, fill=WHITE, width=width, joint='curve')
    for x, y in (scaled[0], scaled[-1]):
        r = width // 2
        d.ellipse((x - r, y - r, x + r, y + r), fill=WHITE)
    return img.resize((px, px), Image.LANCZOS)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    # Размеры 24 и 28: тест набора иконок требует оба для каждого имени в коде.
    for px, scale in ((24, 24 / 28), (28, 1.0)):
        def pts(base):
            return [(x * scale, y * scale) for x, y in base]
        chevron(pts([(18, 6), (9, 14), (18, 22)]), px).save(os.path.join(OUT, f'chevl-w{px}.png'))
        chevron(pts([(10, 6), (19, 14), (10, 22)]), px).save(os.path.join(OUT, f'chevr-w{px}.png'))
    print('ok')
