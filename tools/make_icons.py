"""Generate ikon & splash Jatahku untuk Android (dipakai sekali, bukan runtime)."""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'android', 'app', 'src', 'main', 'res')
C_TOP = (25, 199, 142)     # #19c78e
C_BOT = (11, 143, 125)     # #0b8f7d
BG_LIGHT = (241, 245, 242)  # #f1f5f2
SS = 4  # supersampling


def gradient_square(size):
    """Gradient diagonal hijau, ukuran size x size (persegi, belum di-mask)."""
    img = Image.new('RGB', (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * (size - 1))
            px[x, y] = (
                int(C_TOP[0] + (C_BOT[0] - C_TOP[0]) * t),
                int(C_TOP[1] + (C_BOT[1] - C_TOP[1]) * t),
                int(C_TOP[2] + (C_BOT[2] - C_TOP[2]) * t),
            )
    return img


def draw_wallet(draw, cx, cy, box_w, color=(255, 255, 255, 255)):
    """Gambar ikon dompet (gaya sama dengan logo di app) di tengah (cx, cy)."""
    # proporsi asli logo 48x48: dompet x 13..34 (21), y 15..32 (17)
    unit = box_w / 21.0
    x0 = cx - 10.5 * unit
    y0 = cy - 8.5 * unit
    r = 3.5 * unit
    sw = max(2, int(round(3.2 * unit)))
    draw.rounded_rectangle([x0, y0, x0 + 21 * unit, y0 + 17 * unit], radius=r, outline=color, width=sw)
    # garis tutup atas
    draw.line([x0 + 1.2 * unit, y0 + 3.8 * unit, x0 + 14.5 * unit, y0 + 3.8 * unit], fill=color, width=sw)
    # titik kancing
    dx = x0 + 17.5 * unit
    dy = y0 + 9.0 * unit
    dr = 1.9 * unit
    draw.ellipse([dx - dr, dy - dr, dx + dr, dy + dr], fill=color)


def rounded_mask(size, radius):
    m = Image.new('L', (size, size), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return m


def circle_mask(size):
    m = Image.new('L', (size, size), 0)
    d = ImageDraw.Draw(m)
    d.ellipse([0, 0, size - 1, size - 1], fill=255)
    return m


def make_legacy_icon(size, round_icon=False):
    S = size * SS
    grad = gradient_square(S).convert('RGBA')
    mask = circle_mask(S) if round_icon else rounded_mask(S, int(S * 0.26))
    icon = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    icon.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(icon)
    # skala agar proporsional: lebar dompet ~ 46% sisi
    draw_wallet(d, S / 2, S / 2 + S * 0.005, S * 0.44)
    return icon.resize((size, size), Image.LANCZOS)


def make_foreground(size):
    """Adaptive icon foreground 108dp: dompet putih di area aman (tengah ~66/108)."""
    S = size * SS
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    draw_wallet(d, S / 2, S / 2, S * (23.0 / 108.0))
    return img.resize((size, size), Image.LANCZOS)


def make_splash(w, h):
    S = max(w, h)
    img = Image.new('RGB', (w, h), BG_LIGHT)
    # logo kotak membulat hijau di tengah
    logo_px = int(min(w, h) * 0.26)
    logo = make_legacy_icon(logo_px * SS, round_icon=False)
    # teks "Jatahku" di bawah logo
    font_size = int(min(w, h) * 0.058)
    font = None
    for f in ['C:/Windows/Fonts/seguisb.ttf', 'C:/Windows/Fonts/segoeuib.ttf', 'C:/Windows/Fonts/arialbd.ttf']:
        if os.path.exists(f):
            try:
                font = ImageFont.truetype(f, font_size)
                break
            except Exception:
                pass
    if font is None:
        font = ImageFont.load_default()
    d = ImageDraw.Draw(img)
    text = 'Jatahku'
    bbox = d.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    gap = int(font_size * 0.55)
    total_h = logo_px + gap + th
    top = (h - total_h) / 2
    lx = int((w - logo_px) / 2)
    ly = int(top)
    # bayangan halus di bawah logo
    shadow = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle([lx + logo_px * 0.1, ly + logo_px * 0.72, lx + logo_px * 0.9, ly + logo_px * 1.02],
                         radius=int(logo_px * 0.2), fill=(11, 80, 60, 60))
    shadow = shadow.filter(ImageFilter.GaussianBlur(logo_px * 0.08))
    img = Image.alpha_composite(img.convert('RGBA'), shadow).convert('RGB')
    img.paste(logo, (lx, ly), logo)
    d = ImageDraw.Draw(img)
    tx = (w - tw) / 2 - bbox[0]
    ty = ly + logo_px + gap - bbox[1]
    d.text((tx, ty), text, font=font, fill=(15, 60, 48))
    return img


def main():
    densities = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
    for name, mult in densities.items():
        folder = os.path.join(ROOT, 'mipmap-' + name)
        os.makedirs(folder, exist_ok=True)
        base = int(48 * mult)
        make_legacy_icon(base, False).save(os.path.join(folder, 'ic_launcher.png'))
        make_legacy_icon(base, True).save(os.path.join(folder, 'ic_launcher_round.png'))
        make_foreground(int(108 * mult)).save(os.path.join(folder, 'ic_launcher_foreground.png'))

    # splash per orientasi
    splash_sizes = {
        'drawable': (480, 320),
        'drawable-port-mdpi': (320, 480), 'drawable-port-hdpi': (480, 800),
        'drawable-port-xhdpi': (720, 1280), 'drawable-port-xxhdpi': (960, 1600),
        'drawable-port-xxxhdpi': (1280, 1920),
        'drawable-land-mdpi': (480, 320), 'drawable-land-hdpi': (800, 480),
        'drawable-land-xhdpi': (1280, 720), 'drawable-land-xxhdpi': (1600, 960),
        'drawable-land-xxxhdpi': (1920, 1280),
    }
    for folder, (w, h) in splash_sizes.items():
        out = os.path.join(ROOT, folder)
        os.makedirs(out, exist_ok=True)
        make_splash(w, h).save(os.path.join(out, 'splash.png'))

    # logo kecil transparan untuk Android 12+ (windowSplashScreenAnimatedIcon)
    # pakai ic_launcher (adaptive) saja, jadi tidak perlu file tambahan
    print('Ikon & splash Jatahku selesai dibuat.')


if __name__ == '__main__':
    main()
