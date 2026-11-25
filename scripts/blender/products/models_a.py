"""Demo products 1-6: Sauce Boss, Zap Can, Grandpa Mug, Maison Spectre perfume, Dhamaka cooker, Telebrick phone."""
import math
import os

import bmesh
import bpy
from mathutils import Vector

import lib
from common import *  # noqa: F401,F403
from labels import Art


# ═══════════════════════════ 1. SAUCE BOSS  (ketchup bottle -> Dramatic Diva) ═══════════════════════════
KB_R = 0.53


def labels_sauce_boss(tmp):
    C = TAU * KB_R
    a = Art(C, 0.9)
    a.bg('#FFEFD0')
    for y, c, t in ((0.425, '#15110F', 0.04), (0.372, '#E0262F', 0.02), (-0.372, '#E0262F', 0.02), (-0.425, '#15110F', 0.04)):
        a.rect(0, y, C, t, c)
    # the tomato (face zone): hard black offset shadow, red body, dark rim ring, highlight, green leaf crown
    a.circle(0.016, 0.075, 0.275, '#15110F')
    a.circle(0, 0.09, 0.275, '#9E1420')
    a.circle(0, 0.09, 0.248, '#E0262F')
    a.ellipse(-0.14, 0.2, 0.07, 0.035, '#F26B6B', rot=35)
    a.star(0, 0.355, 0.12, 0.045, 6, '#15110F', rot=90)
    a.star(0, 0.36, 0.105, 0.04, 6, '#2E9E4F', rot=90)
    a.text('NET\n500 ml', ARIALB, 0.062, -0.54, 0.10, '#15110F', rot=9, line=0.9)
    a.text('100%\nDRAMA', ARIALB, 0.062, 0.54, 0.10, '#E0262F', rot=-9, line=0.9)
    a.text('SAUCE BOSS', IMPACT, 0.20, 0, -0.205, '#E0262F', fit_w=1.30, shadow=(0.012, -0.012, '#15110F'))
    a.line(-0.56, -0.33, -0.33, -0.33, 0.014, '#15110F')
    a.line(0.33, -0.33, 0.56, -0.33, 0.014, '#15110F')
    a.text('TOMATO KETCHUP', BLACK, 0.05, 0, -0.33, '#15110F', spacing=1.15, fit_w=0.58)
    for x in (1.3, -1.3):
        a.text('SQUEEZE GENTLY.\nCRY DRAMATICALLY.', ARIALB, 0.05, x, 0.0, '#15110F')
    return {'label': a.render(os.path.join(tmp, 'label.png'))}


def build_sauce_boss(labels):
    img = lib.load_image(labels['label'])
    red = lib.pbr('bottle_red', '#C1121F', rough=0.16, coat=0.7, coat_rough=0.03, spec=0.6)
    lab = lib.tex_mat('label', img, rough=0.38, coat=0.3, coat_rough=0.08, bump=(0.03, 220))
    cap = lib.pbr('cap_white', '#F3EEE2', rough=0.28, coat=0.4, coat_rough=0.06)
    prof = chain(
        [(0, 0.06), (0.30, 0.04)],
        lib.arc(0.40, 0.12, 0.12, -90, 0, 6),
        [(0.525, 0.5), (0.53, 0.8), (0.525, 1.1), (0.515, 1.25), (0.49, 1.38), (0.42, 1.50), (0.33, 1.60), (0.265, 1.68),
         (0.245, 1.74), (0.24, 1.86), (0.31, 1.86), (0.32, 1.90), (0.32, 2.06)],
        lib.arc(0.26, 2.06, 0.06, 0, 90, 5)[1:],
        [(0.14, 2.14), (0.12, 2.2), (0.07, 2.36), (0.0, 2.38)],
    )

    def slot(r, z):
        if z > 1.855:
            return 2
        if 0.30 <= z <= 1.20 and r > 0.40:
            return 1
        return 0

    lib.lathe('ketchup', prof, 120, mats=[red, lab, cap], slot_fn=slot, uv_z=(0.30, 1.20))
    # tomato centre on the label: canvas y=0.09 -> z = 0.30 + (0.09 + 0.45) / 0.9 * 0.9
    return {'face': {'center': (0, -KB_R - 0.005, 0.84), 'w': 0.50, 'h': 0.40},
            'points': {'label_center': (0, -KB_R, 0.75)}}


# ═══════════════════════════ 2. ZAP CAN  (energy drink -> Hype Monster) ═══════════════════════════
ZC_R = 0.40
ZC_Z0, ZC_Z1 = 0.12, 1.64


def _bolt(a, cx, cy, s, color):
    pts = [(0.05, 0.70), (0.26, 0.70), (0.12, 0.28), (0.30, 0.28), (-0.12, -0.30), (-0.02, 0.10), (-0.20, 0.10)]
    a.poly([(cx + (px - 0.04) * s, cy + (py - 0.2) * s) for px, py in pts], color)


def labels_zap_can(tmp):
    C = TAU * ZC_R
    H = ZC_Z1 - ZC_Z0
    a = Art(C, H)
    a.bg('#0D0C14')
    for i in range(-8, 9):
        a.rect(i * 0.36, 0.0, 0.085, 2.6, '#181427', rot=-16)
    # top band
    a.rect(0, 0.675, C, 0.15, '#B6FF3B')
    a.text('ENERGY DRINK', BAHN, 0.075, 0, 0.675, '#0D0C14', spacing=1.25, fit_w=1.1)
    # face disc with hard pink offset shadow
    a.circle(0.025, 0.215, 0.40, '#FF2E9A')
    a.circle(0, 0.24, 0.40, '#B6FF3B')
    a.circle(0, 0.24, 0.355, '#C9FF66')
    # bolts flanking
    _bolt(a, -0.66, 0.02, 0.55, '#FF2E9A')
    _bolt(a, 0.66, 0.02, 0.55, '#B6FF3B')
    a.text('ZAP', IMPACT, 0.56, 0, -0.245, '#FFFFFF', fit_w=1.02, shadow=(0.03, -0.03, '#FF2E9A'))
    a.rect(0, -0.50, 0.58, 0.18, '#B6FF3B', r=0.09)
    a.text('CAN', IMPACT, 0.15, 0, -0.50, '#0D0C14', spacing=1.3)
    a.text('VOLT BERRY', BLACK, 0.075, 0, -0.655, '#FF2E9A', spacing=1.2, fit_w=0.95)
    for x in (1.15, -1.15):
        a.text('250 ml e\nSERVE COLD', BAHN, 0.06, x, 0.1, '#B6FF3B', line=1.0)
    return {'label': a.render(os.path.join(tmp, 'label.png'))}


def build_zap_can(labels):
    img = lib.load_image(labels['label'])
    alu = lib.pbr('alu', '#C9CED6', metallic=1.0, rough=0.24)
    prt = lib.tex_mat('print', img, rough=0.26, metallic=0.25, coat=0.6, coat_rough=0.05)
    prof = chain(
        [(0, 0.14), (0.20, 0.12), (0.27, 0.03), (0.31, 0.0), (0.35, 0.02)],
        lib.arc(0.34, 0.10, 0.06, -60, 0, 4)[1:],
        [(0.40, 0.14), (0.40, 1.56), (0.395, 1.62), (0.365, 1.69), (0.342, 1.73), (0.337, 1.765), (0.352, 1.775),
         (0.362, 1.80), (0.35, 1.83), (0.325, 1.835), (0.31, 1.80), (0.295, 1.765), (0.0, 1.755)],
    )

    def slot(r, z):
        return 1 if (ZC_Z0 <= z <= ZC_Z1 and r > 0.385) else 0

    lib.lathe('can', prof, 120, mats=[alu, prt], slot_fn=slot, uv_z=(ZC_Z0, ZC_Z1))
    # pull tab
    tab = lib.pbr('tab', '#D5D9DF', metallic=1.0, rough=0.28)
    dark = lib.pbr('hole', '#0A0A0E', rough=0.6)
    rz = math.radians(-18)
    lib.rbox('tab', (0.27, 0.115, 0.018), 0.035, 3, [tab], (0.02, 0.03, 1.775), (0, 0, rz))
    lib.cylinder('tabhole', 0.042, 0.02, 24, [dark], (0.02 - 0.08 * math.cos(rz), 0.03 - 0.08 * math.sin(rz), 1.785))
    lib.cylinder('rivet', 0.03, 0.03, 20, [tab], (0.02 + 0.03 * math.cos(rz), 0.03 + 0.03 * math.sin(rz), 1.785))
    return {'face': {'center': (0, -ZC_R - 0.005, 1.15), 'w': 0.58, 'h': 0.46},
            'points': {'label_center': (0, -ZC_R, 1.0)}}


# ═══════════════════════════ 3. GRANDPA MUG  (coffee mug -> Sleepy Grandpa) ═══════════════════════════
MUG_R = 0.53
MUG_H = 0.96


def labels_grandpa_mug(tmp):
    C = TAU * MUG_R
    a = Art(C, MUG_H)
    BR, CREAM = '#4E2D14', '#F6EBD2'
    a.bg('#E8B040')
    for y, t in ((0.455, 0.045), (-0.455, 0.045)):
        a.rect(0, y, C, t, BR)
    for y in (0.40, -0.40):
        a.rect(0, y, C, 0.014, BR)
    # cream face disc, brown rim
    a.circle(0.014, 0.036, 0.285, BR)
    a.circle(0, 0.05, 0.285, CREAM)
    a.circle(0, 0.05, 0.255, '#FBF3DF')
    a.text('zZz', GEORGIA_B, 0.14, 0.36, 0.30, CREAM, rot=14, shadow=(0.008, -0.008, BR))
    a.text('GRANDPA', GEORGIA_B, 0.19, 0, -0.275, BR, fit_w=0.98)
    a.rect(0, -0.375, 0.9, 0.085, CREAM, r=0.04)
    a.text('5 MORE MINUTES', TREBUC_B, 0.052, 0, -0.375, BR, spacing=1.1, fit_w=0.8)
    a.text('SINCE 1970', GEORGIA_B, 0.05, 1.3, 0.0, BR)
    a.text('SINCE 1970', GEORGIA_B, 0.05, -1.3, 0.0, BR)
    return {'label': a.render(os.path.join(tmp, 'label.png'))}


def build_grandpa_mug(labels):
    img = lib.load_image(labels['label'])
    print_m = lib.tex_mat('mug_print', img, rough=0.2, coat=0.7, coat_rough=0.03, spec=0.55)
    cream = lib.pbr('mug_glaze', '#F2E6C9', rough=0.18, coat=0.6, coat_rough=0.03)
    coffee = lib.pbr('coffee', '#2A1408', rough=0.07, coat=1.0, coat_rough=0.0)
    prof = chain(
        [(0, 0.03), (0.40, 0.0)],
        lib.arc(0.40, 0.09, 0.09, -90, -10, 5)[1:],
        [(0.50, 0.20), (0.525, 0.55), (0.53, 0.93)],
        lib.arc(0.495, 0.93, 0.035, 0, 180, 8)[1:],
        [(0.46, 0.90), (0.456, 0.16), (0.42, 0.10), (0.0, 0.09)],
    )

    def slot(r, z):
        if z > 0.935:
            return 1
        return 0 if (r > 0.488 and z > 0.06) else 1

    lib.lathe('mug', prof, 120, mats=[print_m, cream], slot_fn=slot, uv_z=(0.0, MUG_H))
    lib.cylinder('coffee', 0.457, 0.012, 96, [coffee], (0, 0, 0.80))
    # strap handle: sweep an ellipse along a D-shaped path in the XZ plane
    bm = bmesh.new()
    rings = []
    steps, per = 28, 20
    for i in range(steps + 1):
        th = math.radians(90 - 180 * i / steps)
        cx, cz = 0.52 + 0.40 * math.cos(th), 0.54 + 0.31 * math.sin(th)
        tx, tz = -0.40 * math.sin(th), 0.31 * math.cos(th)
        tl = math.hypot(tx, tz)
        tx, tz = tx / tl, tz / tl
        nx, nz = -tz, tx
        ring = []
        for k in range(per):
            ang = 2 * math.pi * k / per
            ca, sb = 0.055 * math.cos(ang), 0.10 * math.sin(ang)
            ring.append(bm.verts.new((cx + nx * ca, sb, cz + nz * ca)))
        rings.append(ring)
    for i in range(steps):
        for k in range(per):
            k2 = (k + 1) % per
            bm.faces.new((rings[i][k], rings[i + 1][k], rings[i + 1][k2], rings[i][k2]))
    for ring in (rings[0], rings[-1]):
        bm.faces.new(ring)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    lib.obj_from_bm('handle', bm, [lib.pbr('mug_mustard', '#E8B040', rough=0.2, coat=0.7, coat_rough=0.03, spec=0.55)],
                    rot=(0, 0, math.radians(-20)))
    return {'face': {'center': (0, -MUG_R - 0.005, 0.50), 'w': 0.52, 'h': 0.40},
            'points': {'label_center': (0, -MUG_R, 0.5)}}


# ═══════════════════════════ 4. MAISON SPECTRE  (perfume -> Royal Snob) ═══════════════════════════
def labels_perfume(tmp):
    a = Art(0.82, 0.50, ppu=1800)
    GOLD, IVORY, PLUM = '#B8893B', '#F3E9D2', '#4A1763'
    a.bg(GOLD)
    a.rect(0, 0, 0.785, 0.465, IVORY)
    a.rect(0, 0, 0.75, 0.43, GOLD)
    a.rect(0, 0, 0.74, 0.42, IVORY)
    a.text('MAISON SPECTRE', GARA_B, 0.05, 0, 0.145, PLUM, spacing=1.35, fit_w=0.6)
    a.line(-0.22, 0.095, 0.22, 0.095, 0.006, GOLD)
    a.text('Eau de Spectre', PRISTINA, 0.17, 0, 0.0, '#5B1F78', fit_w=0.66)
    a.text('No. 13', GEORGIA_B, 0.07, 0, -0.105, PLUM)
    a.text('EAU DE PARFUM  *  50 ml', GARA_B, 0.034, 0, -0.17, PLUM, spacing=1.2, fit_w=0.6)
    return {'plate': a.render(os.path.join(tmp, 'plate.png'))}


def build_perfume(labels):
    img = lib.load_image(labels['plate'])
    glass = lib.pbr('glass', '#3A0F55', rough=0.05, coat=1.0, coat_rough=0.0, spec=0.9, sss=0.5,
                    sss_radius=(0.8, 0.2, 1.0))
    gold = lib.pbr('gold', '#D9A43A', metallic=1.0, rough=0.2)
    plate = lib.tex_mat('plate', img, rough=0.25, coat=0.5, coat_rough=0.04)
    lib.rbox('body', (1.08, 0.58, 1.22), 0.15, 7, [glass], (0, 0, 0.61))
    lib.rbox('shoulder', (0.60, 0.40, 0.16), 0.06, 5, [glass], (0, 0, 1.28))
    lib.cylinder('collar', 0.25, 0.12, 64, [gold], (0, 0, 1.40), bevel=0.012)
    lib.cylinder('cap', 0.31, 0.62, 6, [gold], (0, 0, 1.78), rot=(0, 0, math.radians(30)), bevel=0.035)
    lib.cylinder('capband', 0.322, 0.05, 6, [gold], (0, 0, 1.52), rot=(0, 0, math.radians(30)), bevel=0.01)
    lib.front_plane('plate', 0.82, 0.50, plate, (0, -0.2925, 0.42))
    return {'face': {'center': (0, -0.295, 0.93), 'w': 0.62, 'h': 0.40},
            'points': {'plate': (0, -0.2925, 0.42)}}


# ═══════════════════════════ 5. DHAMAKA DELUXE  (pressure cooker -> Bollywood Hero) ═══════════════════════════
PC_R = 0.95


def labels_cooker(tmp):
    C = TAU * PC_R
    a = Art(C, 1.0, transparent=True)
    RED, GOLD, CREAM = '#C8102E', '#F2B134', '#FFF4DA'
    a.rect(0, -0.25, 1.86, 0.43, GOLD, r=0.07)
    a.rect(0, -0.25, 1.80, 0.37, RED, r=0.055)
    a.star(-0.74, -0.25, 0.13, 0.07, 8, GOLD, rot=0)
    a.star(0.74, -0.25, 0.13, 0.07, 8, GOLD, rot=0)
    a.text('DHAMAKA DELUXE', IMPACT, 0.15, 0, -0.205, CREAM, fit_w=1.28, shadow=(0.008, -0.008, '#6E0818'))
    a.text('5 LITRE PRESSURE COOKER', BLACK, 0.045, 0, -0.335, GOLD, spacing=1.1, fit_w=1.2)
    a.text('SEETEE GUARANTEED', ARIALB, 0.05, 1.5, -0.25, '#2A2A30')
    a.text('SEETEE GUARANTEED', ARIALB, 0.05, -1.5, -0.25, '#2A2A30')
    return {'label': a.render(os.path.join(tmp, 'label.png'))}


def build_cooker(labels):
    img = lib.load_image(labels['label'])
    body = lib.printed_metal('cooker_body', img, '#D0D5DC', m_rough=0.26, p_rough=0.36, p_coat=0.25)
    steel = lib.pbr('lid_steel', '#D3D8DF', metallic=1.0, rough=0.22)
    rubber = lib.pbr('gasket', '#15151A', rough=0.55)
    black = lib.pbr('bakelite', '#121216', rough=0.28, coat=0.5, coat_rough=0.06)
    red = lib.pbr('valve_red', '#C8102E', rough=0.3, coat=0.4)
    prof = chain(
        [(0, 0.0), (0.84, 0.0)],
        lib.arc(0.84, 0.07, 0.07, -90, 0, 4)[1:],
        [(0.95, 0.5), (0.95, 0.99), (0.955, 1.0), (0.962, 1.035), (1.02, 1.04), (1.045, 1.10), (1.02, 1.16), (0.95, 1.19),
         (0.80, 1.30), (0.60, 1.40), (0.35, 1.47), (0.14, 1.50), (0, 1.505)],
    )

    def slot(r, z):
        if z < 0.995:
            return 0
        if z < 1.037:
            return 2
        return 1

    lib.lathe('cooker', prof, 128, mats=[body, steel, rubber], slot_fn=slot, uv_z=(0.0, 1.0))
    # side handles (long left, short right) + brackets
    lib.rbox('handleL', (0.80, 0.23, 0.17), 0.08, 5, [black], (-1.36, 0, 0.68))
    lib.rbox('handleR', (0.44, 0.22, 0.17), 0.08, 5, [black], (1.18, 0, 0.68))
    for x in (-0.97, 0.965):
        lib.rbox('bracket', (0.1, 0.30, 0.30), 0.03, 3, [steel], (x, 0, 0.68))
    # lid handle: two posts + bar
    lib.rbox('lidbar', (1.05, 0.25, 0.15), 0.07, 5, [black], (-0.40, 0, 1.64))
    lib.cylinder('post1', 0.065, 0.40, 24, [black], (-0.80, 0, 1.43))
    lib.cylinder('post2', 0.065, 0.20, 24, [black], (-0.05, 0, 1.52))
    # pressure regulator weight + safety valve
    lib.cylinder('weight', 0.105, 0.26, 40, [black], (0.40, 0.0, 1.62), bevel=0.02)
    lib.cylinder('weightcap', 0.07, 0.05, 32, [steel], (0.40, 0.0, 1.77), bevel=0.01)
    lib.cylinder('valve', 0.06, 0.12, 24, [red], (0.0, 0.50, 1.46), bevel=0.012)
    return {'face': {'center': (0, -PC_R - 0.005, 0.72), 'w': 1.05, 'h': 0.62},
            'points': {'sticker': (0, -PC_R, 0.25)}}


# ═══════════════════════════ 6. TELEBRICK TB-1999  (old phone -> Conspiracy Uncle) ═══════════════════════════
PH_ZC = 0.71


def labels_phone(tmp):
    a = Art(0.40, 0.30, ppu=2400)
    DK, LCD = '#1D2B14', '#9CC27C'
    a.bg(LCD)
    for i, h in enumerate((0.02, 0.035, 0.05, 0.065)):
        a.rect(-0.16 + i * 0.026, 0.12 + h / 2 - 0.02, 0.014, h, DK)
    a.text('TELEBRICK', CONSOLAB, 0.035, 0.07, 0.115, DK)
    a.text('NO SIGNAL', CONSOLAB, 0.07, 0, 0.0, DK, fit_w=0.34)
    a.text('THEY KNOW.', CONSOLAB, 0.045, 0, -0.09, DK, fit_w=0.30)
    a.line(-0.17, -0.125, 0.17, -0.125, 0.008, DK)
    return {'lcd': a.render(os.path.join(tmp, 'lcd.png'))}


def build_phone(labels):
    img = lib.load_image(labels['lcd'])
    body = lib.pbr('ph_body', '#1B2742', rough=0.3, coat=0.6, coat_rough=0.05)
    fascia = lib.pbr('ph_fascia', '#AEB6C2', metallic=0.55, rough=0.34, coat=0.3)
    black = lib.pbr('ph_black', '#07080C', rough=0.08, coat=1.0, coat_rough=0.0)
    key = lib.pbr('ph_key', '#D9DDE4', rough=0.3, coat=0.4)
    keydk = lib.pbr('ph_keydk', '#59616F', rough=0.35, coat=0.3)
    green = lib.pbr('ph_green', '#3DAA5E', rough=0.3, coat=0.4)
    redk = lib.pbr('ph_red', '#D64550', rough=0.3, coat=0.4)
    ink = lib.pbr('ph_ink', '#22293A', rough=0.5)
    lcd = lib.tex_mat('ph_lcd', img, rough=0.15, coat=0.8, coat_rough=0.02, emission_strength=0.35)
    Z = PH_ZC
    lib.rbox('body', (0.64, 0.24, 1.42), 0.085, 6, [body], (0, 0, Z))
    lib.rbox('fascia', (0.58, 0.04, 1.34), 0.045, 4, [fascia], (0, -0.12, Z))
    lib.rbox('bezel', (0.50, 0.034, 0.40), 0.035, 4, [black], (0, -0.142, Z + 0.33))
    lib.front_plane('lcd', 0.40, 0.30, lcd, (0, -0.1605, Z + 0.33))
    lib.rbox('speaker', (0.22, 0.02, 0.032), 0.012, 3, [black], (0, -0.142, Z + 0.58))
    lib.cylinder('antenna', 0.038, 0.30, 24, [body], (0.21, 0.0, Z + 0.71 + 0.13), bevel=0.012)
    lib.uvsphere('antcap', 0.038, 20, 10, [body], (0.21, 0.0, Z + 0.71 + 0.28))
    lib.text_obj('TELEBRICK', BAHN, 0.045, (0, -0.1425, Z + 0.50), (math.pi / 2, 0, 0), ink, extrude=0.004,
                 spacing=1.3, fit_w=0.40)
    # nav cluster
    lib.cylinder('dpad', 0.09, 0.03, 40, [keydk], (0, -0.145, Z - 0.02), rot=(math.pi / 2, 0, 0), bevel=0.008)
    lib.cylinder('dpadok', 0.035, 0.034, 28, [key], (0, -0.147, Z - 0.02), rot=(math.pi / 2, 0, 0))
    for sx in (-1, 1):
        lib.rbox('soft', (0.15, 0.03, 0.06), 0.02, 3, [keydk], (sx * 0.19, -0.145, Z + 0.09))
    lib.rbox('call', (0.14, 0.03, 0.07), 0.025, 3, [green], (-0.19, -0.145, Z - 0.07))
    lib.rbox('end', (0.14, 0.03, 0.07), 0.025, 3, [redk], (0.19, -0.145, Z - 0.07))
    # keypad
    digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#']
    for i, d in enumerate(digits):
        r, c = divmod(i, 3)
        kx, kz = (c - 1) * 0.175, Z - 0.21 - r * 0.125
        lib.rbox('key' + d, (0.15, 0.034, 0.092), 0.028, 3, [key], (kx, -0.1425, kz))
        lib.text_obj(d, BAHN, 0.062, (kx, -0.1608, kz), (math.pi / 2, 0, 0), ink, extrude=0.003, name='d' + d)
    return {'face': {'center': (0, -0.162, Z + 0.33), 'w': 0.40, 'h': 0.30},
            'points': {'lcd': (0, -0.16, Z + 0.33)}}
