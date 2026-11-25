"""
POSSESSED - Demo Crypt product renders.

Usage (background mode, one Blender process at a time):
  blender -b --factory-startup --python scripts/blender/products/build_products.py -- [--only slug,slug] [--samples 32]
          [--out public/assets/demo] [--meta scripts/blender/products/meta] [--tmp scratch/products] [--sheet]

For every product: render the original label art -> build the model -> studio lights -> probe render to find the alpha
bounds -> final transparent render cropped to those bounds (+ padding) -> metadata JSON (size, dominant colours,
projected face anchor, label bbox).
"""
import json
import math
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..'))

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import lib  # noqa: E402
import models  # noqa: E402


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    a = {'only': None, 'samples': 32, 'out': os.path.join(ROOT, 'public', 'assets', 'demo'),
         'meta': os.path.join(HERE, 'meta'), 'tmp': os.path.join(ROOT, 'scratch', 'products'), 'sheet': False}
    i = 0
    while i < len(argv):
        k = argv[i]
        if k == '--only':
            a['only'] = argv[i + 1].split(',')
            i += 2
        elif k == '--samples':
            a['samples'] = int(argv[i + 1])
            i += 2
        elif k in ('--out', '--meta', '--tmp'):
            a[k[2:]] = os.path.abspath(argv[i + 1])
            i += 2
        elif k == '--sheet':
            a['sheet'] = True
            i += 1
        else:
            i += 1
    return a


def build_one(slug, cfg, args):
    t0 = time.time()
    os.makedirs(args['out'], exist_ok=True)
    os.makedirs(args['meta'], exist_ok=True)
    tmp = os.path.join(args['tmp'], slug)
    os.makedirs(tmp, exist_ok=True)

    labels = cfg['labels'](tmp) if cfg.get('labels') else {}
    sc = lib.reset_scene()
    lib.setup_render(sc, 512, 512, samples=args['samples'], transparent=True)
    info = cfg['build'](labels)

    objs = [o for o in bpy.data.objects if o.type in {'MESH', 'CURVE', 'FONT'}]
    mn, mx = lib.scene_bounds(objs)
    center = (mn + mx) / 2
    radius = (mx - mn).length / 2
    cam, dist = lib.setup_camera(sc, center + Vector(cfg.get('target_offset', (0, 0, 0))), radius, cfg['az'],
                                 cfg['el'], cfg.get('lens', 85.0), margin=1.18)
    lib.studio_world(sc, math.radians(cfg['az']), strength=cfg.get('env', 1.0))
    lib.studio_lights(center, dist, cfg['az'], radius * 1.3)
    sc.eevee.use_raytracing = True
    sc.eevee.taa_render_samples = args['samples']

    out_png = os.path.join(args['out'], slug + '.png')
    r = lib.render_product(sc, cam, out_png, tmp)

    arr = lib.read_png(out_png)
    h, w = arr.shape[:2]
    meta = {
        'slug': slug,
        'width': int(w),
        'height': int(h),
        'colors': lib.dominant_colors(arr, 6),
        'border': r['border'],
        'seconds': round(time.time() - t0, 1),
    }
    # project requested world points into cutout space
    pts = {}
    for key, p in (info.get('points') or {}).items():
        pts[key] = [round(v, 4) for v in lib.project_norm(sc, cam, p, r['border'])]
    meta['points'] = pts
    # projected widths: world half-width vector -> normalised
    face = info.get('face')
    if face:
        c = lib.project_norm(sc, cam, face['center'], r['border'])
        right = cam.matrix_world.to_quaternion() @ Vector((1, 0, 0))
        up = cam.matrix_world.to_quaternion() @ Vector((0, 1, 0))
        pr = lib.project_norm(sc, cam, Vector(face['center']) + right * face['w'] / 2, r['border'])
        pu = lib.project_norm(sc, cam, Vector(face['center']) + up * face['h'] / 2, r['border'])
        wn = abs(pr[0] - c[0]) * 2
        hn = abs(pu[1] - c[1]) * 2
        meta['face'] = {'x': round(c[0], 4), 'y': round(c[1], 4), 'width': round(wn, 4), 'height': round(hn, 4)}
    with open(os.path.join(args['meta'], slug + '.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, indent=2)
    print('DONE', slug, w, h, meta['seconds'], 's', meta['colors'])
    return meta


def main():
    args = parse_args()
    reg = models.REGISTRY
    slugs = args['only'] or list(reg.keys())
    for s in slugs:
        try:
            build_one(s, reg[s], args)
        except Exception:
            import traceback
            traceback.print_exc()
            print('FAILED', s)


main()
