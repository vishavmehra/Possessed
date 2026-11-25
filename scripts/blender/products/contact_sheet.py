"""Contact sheets for the Demo Crypt cutouts (plain Python + Pillow): clean + with face-anchor overlay.
Usage: python scripts/blender/products/contact_sheet.py"""
import json, os, re
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
DEMO = os.path.join(ROOT, 'public', 'assets', 'demo')
OUT = os.path.join(ROOT, 'docs', 'assets-preview', 'products')
os.makedirs(OUT, exist_ok=True)
slugs = sorted(f[:-4] for f in os.listdir(DEMO) if f.endswith('.png'))
# face boxes: the AUTHORED values in src/data/demoCrypt.ts (not the raw projection in meta/)
ts = open(os.path.join(ROOT, 'src', 'data', 'demoCrypt.ts'), encoding='utf-8').read()
FACES = {m[0]: dict(x=float(m[1]), y=float(m[2]), width=float(m[3]), height=float(m[4])) for m in re.findall(
    r"slug: '([^']+)'.*?face: \{ x: ([\d.]+), y: ([\d.]+), w: ([\d.]+), h: ([\d.]+) \}", ts, re.S)}
TW, TH, COLS = 420, 460, 4
rows = (len(slugs) + COLS - 1) // COLS
for name, anchors in (('contact-sheet.png', False), ('contact-sheet-anchors.png', True)):
    sheet = Image.new('RGB', (COLS * TW, rows * TH), '#17141F')
    d = ImageDraw.Draw(sheet)
    for i, s in enumerate(slugs):
        im = Image.open(os.path.join(DEMO, s + '.png')).convert('RGBA')
        meta = json.load(open(os.path.join(HERE, 'meta', s + '.json')))
        k = min((TW - 40) / im.width, (TH - 70) / im.height)
        sw, sh = round(im.width * k), round(im.height * k)
        small = im.resize((sw, sh), Image.LANCZOS)
        ox, oy = (i % COLS) * TW + (TW - sw) // 2, (i // COLS) * TH + 14 + (TH - 70 - sh) // 2
        sheet.paste(small, (ox, oy), small)
        if anchors and s in FACES:
            f = FACES[s]
            cx, cy, w, h = ox + f['x'] * sw, oy + f['y'] * sh, f['width'] * sw, f['height'] * sh
            d.rectangle([cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2], outline='#B6FF3B', width=2)
            d.ellipse([cx - 3, cy - 3, cx + 3, cy + 3], fill='#FF2E63')
        d.text(((i % COLS) * TW + 12, (i // COLS) * TH + TH - 40), f"{s}  {im.width}x{im.height}", fill='#F4EFE6')
    sheet.save(os.path.join(OUT, name))
    print('wrote', name, sheet.size)
