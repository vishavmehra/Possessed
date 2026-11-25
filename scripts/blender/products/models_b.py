"""Demo products 7-12: Gravehopper sneaker, Moonwell plant pot, Gloomies snack bag, Dimly lamp, Captain Grudge syrup,
Stuck-Up memo cube."""
import math
import os
import random

import bmesh
import bpy
import numpy as np
from mathutils import Vector, noise

import lib
from common import *  # noqa: F401,F403
from labels import Art


def smooth_curve(xs, ys, n=512, win=31):
    x = np.linspace(0, 1, n)
    y = np.interp(x, xs, ys)
    k = np.ones(win) / win
    yp = np.pad(y, (win // 2, win // 2), mode='edge')
    ysm = np.convolve(yp, k, mode='valid')[:n]
    return lambda s: float(np.interp(min(1.0, max(0.0, s)), x, ysm))


def smoothstep(e0, e1, x):
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


# ═══════════════════════════ 7. GRAVEHOPPER  (high-top sneaker -> Gym Bro) ═══════════════════════════
SN_L = 2.5
SN_X0 = -1.25


def sn_x(s):
    return SN_X0 + SN_L * s


def sn_hw(s):
    s = min(1.0, max(0.0, s))
    base = math.sin(math.pi * s ** 0.82) ** 0.5
    return 0.47 * base * (0.90 + 0.16 * s) - 0.045 * math.exp(-((s - 0.42) / 0.11) ** 2) * base


def sn_dz(s):
    return 0.16 * smoothstep(0.74, 1.0, s) ** 1.6 + 0.025 * (1 - smoothstep(0.0, 0.12, s))


_SN_TOP = smooth_curve([0.0, 0.03, 0.07, 0.12, 0.20, 0.27, 0.34, 0.42, 0.50, 0.60, 0.70, 0.82, 0.92, 0.97, 1.0],
                       [0.55, 1.20, 1.45, 1.52, 1.46, 1.30, 1.05, 0.86, 0.76, 0.66, 0.57, 0.47, 0.38, 0.32, 0.28])
SN_SOLE_TOP = 0.27
SN_P = 2.0 / 2.8


def sn_upper_ring(s, n=40):
    hw = max(0.004, sn_hw(s) - 0.03)
    zb = SN_SOLE_TOP - 0.05 + sn_dz(s)
    zt = max(zb + 0.02, _SN_TOP(s) + sn_dz(s) * 0.5)
    zm, hh = (zt + zb) / 2, (zt - zb) / 2
    ring = []
    for i in range(n):
        t = 2 * math.pi * i / n
        ct, st = math.cos(t), math.sin(t)
        yy = hw * (1 - 0.22 * max(0.0, st)) * math.copysign(abs(ct) ** SN_P, ct)
        zz = zm + hh * math.copysign(abs(st) ** SN_P, st)
        ring.append((sn_x(s), yy, zz))
    return ring


def sn_side_y(s, z):
    """-Y side surface of the upper at (s, z)."""
    hw = max(0.004, sn_hw(s) - 0.03)
    zb = SN_SOLE_TOP - 0.05 + sn_dz(s)
    zt = max(zb + 0.02, _SN_TOP(s) + sn_dz(s) * 0.5)
    zm, hh = (zt + zb) / 2, (zt - zb) / 2
    u = max(-1.0, min(1.0, (z - zm) / hh))
    st = math.copysign(abs(u) ** (1 / SN_P), u)
    ct = math.sqrt(max(0.0, 1 - st * st))
    return -hw * (1 - 0.22 * max(0.0, st)) * ct ** SN_P


def build_sneaker(labels):
    black = lib.pbr('canvas', '#16151D', rough=0.82, sheen=0.6)
    lib.noise_bump(black, 0.12, 380.0, 4.0)
    lime = lib.pbr('lime', '#B6FF3B', rough=0.38, coat=0.3, coat_rough=0.1)
    white = lib.pbr('rubber', '#F2EFE8', rough=0.42, coat=0.35, coat_rough=0.08)
    outsole = lib.pbr('outsole', '#23222B', rough=0.7)
    metal = lib.pbr('eyelet', '#D5D9DF', metallic=1.0, rough=0.25)
    lace = lib.pbr('lace', '#F4F1EA', rough=0.7, sheen=0.5)
    inside = lib.pbr('lining', '#0B0B10', rough=0.9)
    N = 44
    ss = [0.5 - 0.5 * math.cos(math.pi * i / N) for i in range(N + 1)]

    # sole: rounded-rect sections along the length
    def sole_ring(s, n=5):
        hw = max(0.006, sn_hw(s) + 0.035)
        z0, z1 = sn_dz(s), SN_SOLE_TOP + sn_dz(s)
        rc = min(0.10, hw * 0.85)
        ring = []
        for (cy, cz, a0) in ((hw - rc, z0 + rc, -90), (hw - rc, z1 - rc, 0), (-hw + rc, z1 - rc, 90), (-hw + rc, z0 + rc, 180)):
            for i in range(n + 1):
                a = math.radians(a0 + 90 * i / n)
                ring.append((sn_x(s), cy + rc * math.cos(a), cz + rc * math.sin(a)))
        return ring

    def sole_slot(c):
        s = (c.x - SN_X0) / SN_L
        zr = c.z - sn_dz(s)
        if zr < 0.075:
            return 2
        if 0.12 < zr < 0.155:
            return 1
        return 0

    lib.loft('sole', [sole_ring(s) for s in ss], [white, lime, outsole], sole_slot)

    def upper_slot(c):
        s = (c.x - SN_X0) / SN_L
        return 2 if s > 0.86 else 0

    su = [0.5 - 0.5 * math.cos(math.pi * i / N) for i in range(N + 1)]
    su = [min(0.985, max(0.012, s)) for s in su]
    lib.loft('upper', [sn_upper_ring(s) for s in su], [black, lime, white], upper_slot)

    # collar: slim padded rim + dark opening, tilted to follow the sloped top line
    cs = 0.155
    cx, cz = sn_x(cs), _SN_TOP(cs) + 0.01
    slope = (_SN_TOP(cs + 0.02) - _SN_TOP(cs - 0.02)) / (0.04 * SN_L)
    tilt = -math.atan(slope)
    lib.torus('rim', 0.235, 0.042, 64, 12, [lime], (cx, 0, cz), rot=(0, tilt, 0), scale=(1.12, 0.86, 1.0))
    lib.uvsphere('opening', 1.0, 40, 12, [inside], (cx, 0, cz - 0.012), scale=(0.265, 0.205, 0.03), rot=(0, tilt, 0))
    # tongue (black canvas, lime label) leaning back out of the throat
    tx, tzc = sn_x(0.318), 1.20
    lib.rbox('tongue', (0.10, 0.44, 0.72), 0.045, 4, [black], (tx, 0, tzc), (0, -0.26, 0))
    lib.rbox('tonguelabel', (0.016, 0.24, 0.15), 0.008, 2, [lime], (tx - 0.058, 0, tzc + 0.20), (0, -0.26, 0))
    # laces + eyelets across the instep
    for k in range(6):
        s = 0.37 + k * 0.055
        z = _SN_TOP(s) + 0.035
        x = sn_x(s)
        lib.cylinder('lace', 0.026, 0.50, 16, [lace], (x, 0, z), (math.pi / 2, 0, 0.0), bevel=0.004)
        for sy in (-1, 1):
            lib.torus('eyelet', 0.036, 0.014, 20, 8, [metal], (x, sy * 0.225, z - 0.065), rot=(math.pi / 2 * 0.55, 0, 0))
    bx, bz = sn_x(0.355), _SN_TOP(0.355) + 0.07
    for sg in (-1, 1):
        lib.torus('bow', 0.075, 0.02, 28, 8, [lace], (bx - 0.02, sg * 0.1, bz + 0.03), rot=(0.3, 0.2, sg * 0.5), scale=(1.1, 0.75, 1))
        lib.cylinder('tail', 0.018, 0.28, 12, [lace], (bx - 0.07, sg * 0.15, bz - 0.12), (0.1, sg * 0.25, sg * 0.1))
    # side lightning stripe: panel-relative zig-zag ribbon projected onto the surface
    path = [(0.10, 0.24), (0.20, 0.40), (0.29, 0.17), (0.40, 0.46), (0.50, 0.18), (0.60, 0.44), (0.71, 0.20), (0.82, 0.38),
            (0.90, 0.30)]
    pa, pb = [], []
    steps = 8
    for (s0, f0), (s1, f1) in zip(path[:-1], path[1:]):
        for i in range(steps):
            t = i / steps
            s, f = s0 + (s1 - s0) * t, f0 + (f1 - f0) * t
            zb = SN_SOLE_TOP - 0.05 + sn_dz(s)
            zt = max(zb + 0.02, _SN_TOP(s) + sn_dz(s) * 0.5)
            zc = zb + f * (zt - zb)
            hwid = max(0.025, 0.075 * (zt - zb))
            for w, lst in ((hwid, pa), (-hwid, pb)):
                zz = min(zt - 0.02, max(zb + 0.02, zc + w))
                lst.append((sn_x(s), sn_side_y(s, zz) - 0.016, zz))
    bm = bmesh.new()
    va = [bm.verts.new(p) for p in pa]
    vb = [bm.verts.new(p) for p in pb]
    for i in range(len(va) - 1):
        bm.faces.new((va[i], vb[i], vb[i + 1], va[i + 1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    lib.obj_from_bm('stripe', bm, [lime])
    # heel pull tab
    lib.rbox('heeltab', (0.07, 0.17, 0.30), 0.03, 3, [lime], (sn_x(0.03) - 0.01, 0, _SN_TOP(0.03) - 0.12))
    s_f, z_f = 0.20, 1.02
    fy = sn_side_y(s_f, z_f)
    return {'face': {'center': (sn_x(s_f), fy - 0.004, z_f), 'w': 0.62, 'h': 0.52},
            'points': {'side_panel': (sn_x(s_f), fy, z_f)}}


# ═══════════════════════════ 8. MOONWELL  (plant pot + snake plant -> Cosmic Oracle) ═══════════════════════════
def labels_pot(tmp):
    C, H = 4.15, 0.90
    a = Art(C, H)
    TERRA, DARK, CREAM, GOLD = '#C8643B', '#A8502D', '#F5E6C8', '#F2B134'
    a.bg(TERRA)
    for i in range(-10, 11):
        a.rect(i * 0.42, 0, 0.02, 1.2, '#BC5A34')
    for y in (0.40, -0.40):
        a.rect(0, y, C, 0.035, CREAM)
        a.rect(0, y + (0.05 if y > 0 else -0.05), C, 0.012, GOLD)
    # cosmic portrait disc (face zone)
    for r in (0.50, 0.42):
        a.ring(0, 0, r + 0.008, r - 0.008, GOLD, TERRA)
    a.circle(0, 0, 0.345, CREAM)
    a.circle(0, 0, 0.318, DARK)
    a.circle(0, 0, 0.30, '#B35A32')
    # moon + stars
    for sx in (-1, 1):
        a.circle(sx * 0.95, 0.12, 0.13, CREAM)
        a.circle(sx * 0.95 + sx * 0.05, 0.14, 0.115, TERRA)
        a.star(sx * 0.72, -0.12, 0.07, 0.022, 4, GOLD)
        a.star(sx * 1.18, -0.16, 0.05, 0.016, 4, CREAM)
        a.star(sx * 1.5, 0.10, 0.075, 0.024, 4, GOLD)
        a.star(sx * 1.9, -0.05, 0.05, 0.016, 4, CREAM)
        a.star(sx * 0.62, 0.24, 0.04, 0.013, 4, CREAM)
    a.text('MOONWELL', GEORGIA_B, 0.07, 1.7, 0.0, CREAM, spacing=1.3)
    a.text('MOONWELL', GEORGIA_B, 0.07, -1.7, 0.0, CREAM, spacing=1.3)
    return {'label': a.render(os.path.join(tmp, 'label.png'))}


def leaf_texture():
    h, w = 512, 128
    rng = np.random.default_rng(3)
    row = np.arange(h)[:, None]
    col = np.arange(w)[None, :]
    v = 1.0 - row / (h - 1)          # 0 base .. 1 tip (image top = tip)
    u = col / (w - 1)
    edge = np.abs(2 * u - 1)
    phase = v * 30 + 1.4 * np.sin(u * 6 + v * 9)
    band = 0.5 + 0.5 * np.sin(phase)
    dark = np.array([0.118, 0.294, 0.169])
    light = np.array([0.37, 0.60, 0.32])
    img = dark[None, None, :] * (1 - band[..., None]) + light[None, None, :] * band[..., None]
    yel = np.array([0.82, 0.80, 0.34])
    m = np.clip((edge - 0.78) / 0.14, 0, 1)[..., None]
    img = img * (1 - m) + yel * m
    img *= (0.72 + 0.28 * np.clip(v * 6, 0, 1))[..., None]
    img *= (1 + 0.06 * rng.standard_normal((h, w, 1)))
    out = np.concatenate([np.clip(img, 0, 1), np.ones((h, w, 1))], axis=2).astype(np.float32)
    return lib.np_image('leaf_tex', out)


def build_pot(labels):
    img = lib.load_image(labels['label'])
    print_m = lib.tex_mat('pot_print', img, rough=0.62, spec=0.35, bump=(0.18, 160.0))
    terra = lib.pbr('terra', '#B9582F', rough=0.7, spec=0.3)
    lib.noise_bump(terra, 0.2, 140.0, 8.0)
    soil = lib.pbr('soil', '#2A1B14', rough=0.95)
    lib.noise_bump(soil, 0.5, 90.0, 10.0)
    prof = chain(
        [(0, 0.10), (0.50, 0.10), (0.54, 0.12), (0.57, 0.14), (0.66, 0.58), (0.74, 1.0), (0.775, 1.01), (0.815, 1.04),
         (0.82, 1.22), (0.80, 1.255), (0.76, 1.262), (0.70, 1.245), (0.69, 1.08), (0.0, 1.08)],
    )

    def slot(r, z):
        return 0 if z <= 1.0 else 1

    lib.lathe('pot', prof, 120, mats=[print_m, terra], slot_fn=slot, uv_z=(0.10, 1.0))
    saucer = chain([(0, 0.0), (0.60, 0.0), (0.66, 0.02), (0.92, 0.075), (0.955, 0.11), (0.925, 0.125), (0.88, 0.09),
                    (0.64, 0.05), (0.0, 0.05)])
    lib.lathe('saucer', saucer, 96, mats=[terra])
    lib.cylinder('soil', 0.69, 0.02, 64, [soil], (0, 0, 1.12))
    leaf = lib.tex_mat('leaf', leaf_texture(), rough=0.42, coat=0.25, coat_rough=0.12, spec=0.45)
    rng = random.Random(11)
    for i in range(12):
        a = math.radians(i * 137.5)
        rr = 0.05 + 0.28 * (i / 12) ** 0.7
        hgt = 1.95 - 0.95 * (rr / 0.33) + rng.uniform(-0.08, 0.1)
        bd = (0.10 + 0.32 * (rr / 0.33)) * rng.uniform(0.7, 1.2)
        ang = a + rng.uniform(-0.25, 0.25)
        lib.blade('blade%d' % i, [leaf], (rr * math.cos(a), rr * math.sin(a), 1.10), hgt, rng.uniform(0.15, 0.21),
                  (bd * math.cos(ang), bd * math.sin(ang)), curl=rng.uniform(0.0, 0.25), segs=16, ridge=0.025)
    return {'face': {'center': (0, -0.662, 0.55), 'w': 0.64, 'h': 0.44},
            'points': {'moon_disc': (0, -0.66, 0.55)}}


# ═══════════════════════════ 9. GLOOMIES  (snack packet -> Savage Critic) ═══════════════════════════
SK_W, SK_H = 1.30, 1.95


def labels_snack(tmp):
    a = Art(SK_W, SK_H, ppu=1100)
    PUR, LIME, ORG = '#4B1F7A', '#B6FF3B', '#FF7A1A'
    a.bg(PUR)
    a.dots(0, -0.45, SK_W, 1.1, 0.055, 0.021, '#6A34A8', fade=lambda u, v: max(0.0, 1.0 - v * 1.15))
    # seals
    for y in (0.915, -0.915):
        a.rect(0, y, SK_W, 0.16, LIME)
        for i in range(-8, 9):
            a.rect(i * 0.17, y, 0.05, 0.13, '#0D0C14', rot=24)
    # ghost (face zone) with hard black offset shadow
    def ghost(dx, dy, col):
        pts = []
        for i in range(0, 25):
            ang = math.radians(180 - 180 * i / 24)
            pts.append((dx + 0.41 * math.cos(ang), dy + 0.20 + 0.41 * math.sin(ang)))
        pts.append((dx + 0.41, dy - 0.30))
        for i in range(0, 9):
            x = 0.41 - 0.82 * i / 8
            pts.append((dx + x, dy - 0.30 - (0.085 if i % 2 == 0 else 0.0)))
        pts.append((dx - 0.41, dy + 0.20))
        a.poly(pts, col)
    ghost(0.03, 0.03 - 0.03, '#0D0C14')
    ghost(0, 0.03, '#FFFFFF')
    a.text('GLOOMIES', IMPACT, 0.30, 0, 0.70, LIME, fit_w=1.12, shadow=(0.022, -0.022, '#0D0C14'))
    a.rect(0, -0.575, 1.08, 0.30, ORG, r=0.05)
    a.rect(0.012, -0.588, 1.08, 0.30, '#0D0C14', r=0.05)
    a.rect(0, -0.575, 1.08, 0.30, ORG, r=0.05)
    a.text('SOUR CREAM &\nEXISTENTIAL DREAD', BLACK, 0.075, 0, -0.575, '#0D0C14', line=0.95, fit_w=0.98)
    a.star(0.47, 0.36, 0.17, 0.12, 14, ORG, rot=90)
    a.text('CRUNCHY\n& RUDE', BLACK, 0.05, 0.47, 0.36, '#0D0C14', rot=12, line=0.9)
    a.text('NET WT 52 g', ARIALB, 0.05, 0, -0.77, '#FFFFFF')
    return {'label': a.render(os.path.join(tmp, 'label.png'))}


def build_snack(labels):
    img = lib.load_image(labels['label'])
    front = lib.tex_mat('foil_front', img, rough=0.3, metallic=0.25, coat=0.5, coat_rough=0.08, spec=0.6)
    back = lib.pbr('foil_back', '#3A1766', rough=0.3, metallic=0.25, coat=0.5, coat_rough=0.08)
    NU, NV = 52, 78
    T = 0.20
    seal = 0.085

    def disp(u, v):
        side = max(0.0, 1 - (2 * u - 1) ** 2) ** 0.55
        ramp = 1.0 if seal <= v <= 1 - seal else (v / seal if v < seal else (1 - v) / seal)
        ramp = smoothstep(0.0, 1.0, ramp)
        mid = (v - seal) / (1 - 2 * seal)
        body = 0.78 + 0.22 * math.sin(math.pi * min(1.0, max(0.0, mid)))
        d = T * side * ramp * body
        crink = noise.noise(Vector((u * 3.4, v * 5.2, 0.7))) * 0.030 + noise.noise(Vector((u * 10, v * 14, 3.1))) * 0.010
        d += crink * side * ramp
        rip = 0.0
        if v < seal * 1.05 or v > 1 - seal * 1.05:
            rip = 0.011 * math.sin(u * SK_W * 48)
        return max(0.0, d), rip

    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap')
    fv, bv = [], []
    for i in range(NU + 1):
        fr, br = [], []
        for j in range(NV + 1):
            u, v = i / NU, j / NV
            d, rip = disp(u, v)
            x, z = (u - 0.5) * SK_W, v * SK_H
            fr.append(bm.verts.new((x, -(d + 0.004) + rip, z)))
            br.append(bm.verts.new((x, (d + 0.004) + rip, z)))
        fv.append(fr)
        bv.append(br)
    for i in range(NU):
        for j in range(NV):
            f = bm.faces.new((fv[i][j], fv[i + 1][j], fv[i + 1][j + 1], fv[i][j + 1]))
            f.material_index = 0
            for lp, (uu, vv) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                lp[uvl].uv = (uu / NU, vv / NV)
            g = bm.faces.new((bv[i][j], bv[i][j + 1], bv[i + 1][j + 1], bv[i + 1][j]))
            g.material_index = 1
    lib.obj_from_bm('bag', bm, [front, back], loc=(0, 0, 0))
    return {'face': {'center': (0, -0.215, 1.02), 'w': 0.62, 'h': 0.46},
            'points': {'ghost': (0, -0.215, 1.02)}}


# ═══════════════════════════ 10. DIMLY NIGHTLIGHT No.7  (table lamp -> Shy Ghost) ═══════════════════════════
LP_R = 0.60


def labels_lamp(tmp):
    C, H = 3.77, 1.35
    a = Art(C, H)
    SAGE, CREAM, GOLD, DG = '#86AE9A', '#F6EBD2', '#C9A24A', '#1F3B30'
    a.bg(SAGE)
    for y in (0.50, -0.50, 0.46, -0.46):
        a.rect(0, y, C, 0.012 if abs(y) < 0.49 else 0.03, GOLD)
    for i, x in enumerate((-1.5, -0.75, 0.0, 0.75, 1.5)):
        a.circle(x, 0.18, 0.12, CREAM)
        a.circle(x + 0.045, 0.2, 0.105, SAGE)
        a.star(x + 0.30, 0.10, 0.055, 0.018, 4, GOLD)
        a.star(x - 0.28, 0.27, 0.04, 0.013, 4, CREAM)
    a.rect(0, -0.20, 0.98, 0.30, GOLD, r=0.04)
    a.rect(0, -0.20, 0.94, 0.26, CREAM, r=0.03)
    a.text('DIMLY & CO.', GEORGIA_B, 0.095, 0, -0.16, DG, fit_w=0.84)
    a.text('NIGHTLIGHT  No. 7', GARA_B, 0.04, 0, -0.265, DG, spacing=1.2, fit_w=0.8)
    return {'label': a.render(os.path.join(tmp, 'label.png'))}


def shade_texture():
    h, w = 256, 1024
    rng = np.random.default_rng(9)
    row = np.arange(h)[:, None] / (h - 1)       # 0 top .. 1 bottom (image top = shade top)
    col = np.arange(w)[None, :] / (w - 1)
    glow = 1.0 - 0.45 * (np.abs(row - 0.55) * 1.7) ** 1.6
    warm = np.array([1.0, 0.905, 0.68])
    deep = np.array([0.96, 0.72, 0.40])
    k = np.clip(glow, 0, 1)[..., None]
    img = deep[None, None, :] * (1 - k) + warm[None, None, :] * k
    weave = 1 + 0.025 * np.sin(col * w * 0.9) + 0.025 * np.sin(row * h * 1.6)
    img = img * weave[..., None]
    img = img * (1 + 0.02 * rng.standard_normal((h, w, 1)))
    out = np.concatenate([np.clip(img, 0, 1), np.ones((h, w, 1))], axis=2).astype(np.float32)
    return lib.np_image('shade_tex', out)


def build_lamp(labels):
    img = lib.load_image(labels['label'])
    base = lib.tex_mat('lamp_base', img, rough=0.16, coat=0.7, coat_rough=0.03, spec=0.55)
    brass = lib.pbr('brass', '#C99A3A', metallic=1.0, rough=0.25)
    shade = lib.tex_mat('shade', shade_texture(), rough=0.8, emission_strength=1.15, extension='REPEAT')
    prof = chain(
        [(0, 0.0), (0.46, 0.0), (0.50, 0.03), (0.58, 0.25), (0.64, 0.55), (0.60, 0.85), (0.46, 1.10), (0.28, 1.30),
         (0.17, 1.46), (0.14, 1.60), (0.20, 1.62), (0.21, 1.70), (0.16, 1.72), (0.07, 1.74), (0.07, 1.95), (0.0, 1.95)],
    )

    def slot(r, z):
        return 0 if (0.10 <= z <= 1.45 and r > 0.12) else 1

    lib.lathe('lampbase', prof, 120, mats=[base, brass], slot_fn=slot, uv_z=(0.10, 1.45))
    shade_prof = [(0.95, 1.78), (0.90, 1.95), (0.80, 2.25), (0.70, 2.50), (0.64, 2.68)]
    lib.lathe('shade', shade_prof, 128, mats=[shade], uv_z=(1.78, 2.68), sharp_deg=80)
    lib.torus('trimb', 0.95, 0.02, 128, 8, [brass], (0, 0, 1.78))
    lib.torus('trimt', 0.64, 0.02, 128, 8, [brass], (0, 0, 2.68))
    # pull chain
    for k in range(9):
        lib.uvsphere('bead', 0.019, 12, 8, [brass], (0.34, -0.02, 1.76 - k * 0.04))
    lib.torus('pull', 0.03, 0.009, 24, 6, [brass], (0.34, -0.02, 1.76 - 9 * 0.04 - 0.03), rot=(math.pi / 2, 0, 0))
    return {'face': {'center': (0, -0.815, 2.22), 'w': 0.92, 'h': 0.56},
            'points': {'shade': (0, -0.81, 2.22)}}


# ═══════════════════════════ 11. CAPTAIN GRUDGE'S  (spiced syrup -> Grumpy Pirate) ═══════════════════════════
PB_R = 0.63


def labels_pirate(tmp):
    C, H = 3.96, 0.76
    a = Art(C, H, transparent=True)
    PARCH, BR = '#E8D3A0', '#3A2412'
    a.rect(0, 0, 2.5, H - 0.02, BR, r=0.06)
    a.rect(0, 0, 2.46, H - 0.06, PARCH, r=0.045)
    a.rect(0, 0, 2.38, H - 0.14, BR, r=0.03)
    a.rect(0, 0, 2.36, H - 0.155, PARCH, r=0.025)
    # face-zone compass ring
    a.ring(0, -0.035, 0.205, 0.19, BR, PARCH)
    for ang in range(0, 360, 45):
        r0, r1 = 0.215, 0.25
        x0, y0 = r0 * math.cos(math.radians(ang)), r0 * math.sin(math.radians(ang)) - 0.035
        x1, y1 = r1 * math.cos(math.radians(ang)), r1 * math.sin(math.radians(ang)) - 0.035
        a.line(x0, y0, x1, y1, 0.016, BR)
    a.text("CAPTAIN GRUDGE'S", PAPYRUS, 0.125, 0, 0.268, BR, spacing=1.05, fit_w=1.6, bold=0.004)
    a.text('SPICED MOLASSES SYRUP', PAPYRUS, 0.07, 0, -0.288, BR, spacing=1.05, fit_w=1.5, bold=0.003)
    for sx in (-1, 1):
        x = sx * 0.78
        a.line(x - 0.12, -0.12, x + 0.12, 0.12, 0.035, BR)
        a.line(x - 0.12, 0.12, x + 0.12, -0.12, 0.035, BR)
        a.circle(x, 0.015, 0.085, PARCH)
        a.circle(x, 0.025, 0.07, BR)
        a.rect(x, -0.04, 0.075, 0.05, BR, r=0.01)
        a.circle(x - 0.027, 0.03, 0.019, PARCH)
        a.circle(x + 0.027, 0.03, 0.019, PARCH)
    a.text('NO RUM. ONLY GRUDGES.', PAPYRUS, 0.05, 1.55, 0.0, BR)
    a.text('NO RUM. ONLY GRUDGES.', PAPYRUS, 0.05, -1.55, 0.0, BR)
    return {'label': a.render(os.path.join(tmp, 'label.png'))}


def build_pirate(labels):
    img = lib.load_image(labels['label'])
    body = lib.printed_metal('pirate_body', img, '#0E2A1C', m_rough=0.05, p_rough=0.7, p_coat=0.0, m_metallic=0.0,
                             m_coat=1.0, m_spec=0.8)
    cork = lib.pbr('cork', '#C59A62', rough=0.85)
    lib.noise_bump(cork, 0.6, 70.0, 6.0)
    wax = lib.pbr('wax', '#8E0F1C', rough=0.22, coat=0.6, coat_rough=0.05)
    rope = lib.pbr('rope', '#B58B4F', rough=0.85)
    lib.noise_bump(rope, 0.5, 120.0, 4.0)
    prof = chain(
        [(0, 0.05), (0.46, 0.0)],
        lib.arc(0.46, 0.14, 0.14, -90, 0, 6)[1:],
        [(0.625, 0.4), (0.63, 0.62), (0.60, 0.88), (0.53, 1.06), (0.42, 1.20), (0.30, 1.32), (0.215, 1.42), (0.17, 1.52),
         (0.158, 1.7), (0.155, 1.88), (0.20, 1.89), (0.215, 1.93), (0.20, 1.98), (0.17, 1.99), (0.14, 1.99), (0.0, 1.92)],
    )
    lib.lathe('bottle', prof, 120, mats=[body], uv_z=(0.28, 1.04))
    lib.cylinder('cork', 0.138, 0.46, 40, [cork], (0, 0, 2.10), r2=0.152, bevel=0.01)
    lib.torus('waxring', 0.195, 0.05, 48, 12, [wax], (0, 0, 1.985), scale=(1, 1, 1.1))
    for i, ang in enumerate((20, 140, 250)):
        a = math.radians(ang)
        ln = (0.13, 0.2, 0.09)[i]
        lib.uvsphere('drip', 0.04, 16, 10, [wax], (0.20 * math.cos(a), 0.20 * math.sin(a), 1.93 - ln * 0.6), scale=(1, 1, ln / 0.04 * 0.5))
    for z in (1.56, 1.60, 1.64, 1.68):
        lib.torus('rope', 0.172, 0.022, 48, 8, [rope], (0, 0, z))
    return {'face': {'center': (0, -PB_R - 0.003, 0.645), 'w': 0.44, 'h': 0.36},
            'points': {'label_center': (0, -PB_R, 0.66)}}


# ═══════════════════════════ 12. STUCK-UP MEMO CUBE  (-> Nervous Intern) ═══════════════════════════
MC_W, MC_H, MC_T, MC_N = 1.30, 1.30, 0.036, 34


def labels_memo(tmp):
    a = Art(MC_W - 0.02, MC_H - 0.02, ppu=1100)
    INK, LINE = '#1D2A6B', '#9CCBF2'
    a.bg('#FFE45E')
    for i in range(9):
        a.line(-0.62, -0.02 - i * 0.075, 0.62, -0.02 - i * 0.075, 0.006, LINE)
    a.line(-0.50, -0.62, -0.50, 0.10, 0.008, '#F27A8A')
    a.text('NOTES TO SELF', INKFREE, 0.115, 0, 0.53, INK, fit_w=1.0)
    a.line(-0.46, 0.46, 0.46, 0.46, 0.012, INK)
    a.text("1. DON'T PANIC", INKFREE, 0.085, -0.44, -0.07, INK, align='LEFT')
    a.text('2. PANIC', INKFREE, 0.085, -0.44, -0.145, INK, align='LEFT')
    a.text('3. ASK IF THIS IS FINE', INKFREE, 0.075, -0.44, -0.22, INK, align='LEFT', fit_w=1.0)
    a.text('4. ASK AGAIN', INKFREE, 0.085, -0.44, -0.295, INK, align='LEFT')
    a.text('5. CC EVERYONE', INKFREE, 0.085, -0.44, -0.37, INK, align='LEFT')
    a.rect(0.46, 0.33, 0.30, 0.11, '#E0262F', rot=12, r=0.02)
    a.rect(0.46, 0.33, 0.275, 0.085, '#FFE45E', rot=12, r=0.015)
    a.text('URGENT!', BLACK, 0.045, 0.46, 0.33, '#E0262F', rot=12)
    return {'front': a.render(os.path.join(tmp, 'front.png'))}


def build_memo(labels):
    img = lib.load_image(labels['front'])
    colors = ['#FFE45E', '#FF8FB1', '#7DE3C0', '#7CC4FF', '#FFB27A']
    mats = [lib.pbr('sheet%d' % i, c, rough=0.8, sheen=0.4) for i, c in enumerate(colors)]
    front = lib.tex_mat('front', img, rough=0.75, spec=0.3)
    rng = random.Random(5)
    y0 = -0.62
    for k in range(MC_N):
        c = (k // 6) % 5
        lib.rbox('sheet%d' % k, (MC_W, MC_T * 0.97, MC_H), 0.006, 2, [mats[c]],
                 (rng.uniform(-0.012, 0.012), y0 + k * MC_T, MC_H / 2 + rng.uniform(-0.01, 0.01)),
                 (0, rng.uniform(-0.0015, 0.0015), rng.uniform(-0.005, 0.005)))
    fy = y0 - MC_T * 0.485 - 0.012
    lib.front_plane('front', MC_W - 0.03, MC_H - 0.03, front, (0, fy, MC_H / 2))
    flag = [lib.pbr('flag%d' % i, c, rough=0.5, coat=0.3) for i, c in enumerate(['#E0262F', '#2E7DE8', '#2EBF74'])]
    for i, (k, z) in enumerate(((8, 0.42), (15, 0.72), (22, 1.02))):
        lib.rbox('flag%d' % i, (0.42, 0.03, 0.17), 0.012, 2, [flag[i]], (MC_W / 2 + 0.07, y0 + k * MC_T, z), (0, 0, 0.04))
    return {'face': {'center': (0, fy - 0.004, 0.86), 'w': 0.80, 'h': 0.52},
            'points': {'front': (0, fy, MC_H / 2)}}
