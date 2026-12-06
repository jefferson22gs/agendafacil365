"""Converte as imagens geradas (.claude/tmp/segment-photos/<slug>.png) em WebP otimizados para a landing.

Saída em public/segments/:
  <slug>-1200.webp   16:10, 1200x750  (desktop e tablet)
  <slug>-800.webp    16:10, 800x500   (celular, srcset)
  <slug>-480.webp    16:10, 480x300   (celular pequeno, srcset)
Recorte centrado no ponto focal do slug (FOCUS: fração x/y). Também gera a prancha de prévia para aprovação.
Uso: python scripts/optimize-segment-photos.py [--sheet-only]
"""
import json, os, sys
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, ".claude", "tmp", "segment-photos")
OUT = os.path.join(ROOT, "public", "segments")
SIZES = [(1200, 750), (800, 500), (480, 300)]
# Ponto focal (0..1) quando o assunto não está no centro; padrão = centro.
FOCUS = {}


def crop_to(im, w, h, fx=0.5, fy=0.5):
    sw, sh = im.size
    target = w / h
    if sw / sh > target:
        nw = int(sh * target)
        x = int(min(max(fx * sw - nw / 2, 0), sw - nw))
        im = im.crop((x, 0, x + nw, sh))
    else:
        nh = int(sw / target)
        y = int(min(max(fy * sh - nh / 2, 0), sh - nh))
        im = im.crop((0, y, sw, y + nh))
    return im.resize((w, h), Image.LANCZOS)


def main():
    os.makedirs(OUT, exist_ok=True)
    slugs = sorted(f[:-4] for f in os.listdir(SRC) if f.endswith(".png"))
    report = {}
    if "--sheet-only" not in sys.argv:
        for slug in slugs:
            im = Image.open(os.path.join(SRC, slug + ".png")).convert("RGB")
            fx, fy = FOCUS.get(slug, (0.5, 0.5))
            for w, h in SIZES:
                path = os.path.join(OUT, f"{slug}-{w}.webp")
                crop_to(im, w, h, fx, fy).save(path, "WEBP", quality=80, method=6)
                report.setdefault(slug, {})[w] = os.path.getsize(path) // 1024
    # Prancha de aprovação: 4 colunas com o nome do arquivo.
    cols, tw, th, pad = 4, 480, 300, 28
    rows = (len(slugs) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * tw, rows * (th + pad)), "#F4F8FF")
    draw = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype("arial.ttf", 18)
    except OSError:
        font = ImageFont.load_default()
    for i, slug in enumerate(slugs):
        x, y = (i % cols) * tw, (i // cols) * (th + pad)
        src = os.path.join(OUT, f"{slug}-480.webp")
        thumb = Image.open(src) if os.path.exists(src) else crop_to(Image.open(os.path.join(SRC, slug + ".png")).convert("RGB"), tw, th)
        sheet.paste(thumb, (x, y))
        draw.text((x + 8, y + th + 4), slug, fill="#14213D", font=font)
    half = (rows + 1) // 2
    sheet.crop((0, 0, cols * tw, half * (th + pad))).save(os.path.join(SRC, "prancha-1.jpg"), quality=82)
    sheet.crop((0, half * (th + pad), cols * tw, rows * (th + pad))).save(os.path.join(SRC, "prancha-2.jpg"), quality=82)
    print(json.dumps({"imagens": len(slugs), "kb": report}))


if __name__ == "__main__":
    main()
