"""build_lab2.py - second batch of BLENDER-LAB assets (entrance, lab backdrop kit, instancable props, fusion machinery).

    blender -b --factory-startup --python build_lab2.py -- [--only entrance,backdrop,candles,lamps,fusion] [--no-preview]

Reuses lab_common (geometry builder, AO/wear vertex-colour bake, GLB export) and build_lab (bake_and_export, verify_and_preview).
Conventions identical to batch 1: Blender Z-up -> glTF Y-up, metres, front of every asset = Blender -Y (glTF +Z).
"""
import json
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from mathutils import Vector, Matrix  # noqa: E402
import lab_common as L  # noqa: E402
from lab_common import MB, xf, aim, catenary, smooth_path, add_empty, make_object  # noqa: E402
import build_lab as B1  # noqa: E402  (main() is guarded; we only reuse helpers)
from build_lab import rivet_line, bake_and_export, verify_and_preview, rz  # noqa: E402

D2R = math.pi / 180.0
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ONLY = set(argv[argv.index("--only") + 1].split(",")) if "--only" in argv else None
B1.NO_PREVIEW = "--no-preview" in argv


def rx90():
    return Matrix.Rotation(math.radians(90), 4, "X")


def pointed_arch(ow, spring, c, d=0.0, n=14, ox=0.0):
    """Two-centre (lancet) arch as [(x, z), ...] from the left spring to the right spring.
    Span half-width ow (+d offset outwards), centres at +-c on the spring line, so apex = spring + sqrt(r^2 - c^2)."""
    r = ow + c + d
    phi0 = math.acos(-c / r)
    left = []
    for i in range(n + 1):
        phi = math.pi + (phi0 - math.pi) * i / n
        left.append((c + r * math.cos(phi), spring + r * math.sin(phi)))
    right = [(-x, z) for x, z in reversed(left[:-1])]
    return [(x + ox, z) for x, z in left + right]


def arch_apex(ow, spring, c, d=0.0):
    r = ow + c + d
    return spring + math.sqrt(r * r - c * c)


def stripes(B, x0, x1, y, zc, h, step, mat="candy", skew=0.03, thick=0.010):
    """Hazard stripes (parallelogram prisms) on a surface facing -Y."""
    n = int((x1 - x0) / step)
    for i in range(n):
        if i % 2:
            continue
        cx = x0 + step * (i + 0.5)
        w = step * 0.5
        poly = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2 + skew, h / 2), (-w / 2 + skew, h / 2)]
        B.prism(poly, thick, loc=(cx, y, zc), rot=(90, 0, 0), mat=mat, bevel=0.0015, seg=1)


def eye(B, cx, cz, y, w, h, ri, mat="ecto", half=0, th=0.035, dp=0.02):
    """Carved-relief eye in the XZ plane facing -Y. half: 0 full, +1 right half (x>=cx), -1 left half."""
    n = 10

    def lid(sign):
        pts = []
        for i in range(n + 1):
            t = i / n
            x = cx - w + 2 * w * t if half == 0 else cx + half * w * t
            u = (x - cx) / w
            pts.append((x, y, cz + sign * h * (1 - u * u)))
        return pts
    B.ribbon(lid(1), (0, 1, 0), dp, th, mat)
    B.ribbon(lid(-1), (0, 1, 0), dp, th, mat)
    a0, a1 = (0, 360) if half == 0 else ((-90, 90) if half > 0 else (90, 270))
    steps = 16 if half == 0 else 8
    ring = [(cx + ri * math.cos(math.radians(a0 + (a1 - a0) * i / steps)), y,
             cz + ri * math.sin(math.radians(a0 + (a1 - a0) * i / steps))) for i in range(steps + 1)]
    B.ribbon(ring, (0, 1, 0), dp, th, mat)
    pw = 0.022 if half == 0 else 0.011
    B.box((pw, dp, ri * 1.7), loc=(cx + (0 if half == 0 else half * pw / 2), y, cz), mat=mat, bevel=0.003, seg=1)


def radial_ticks(B, cx, cz, y, r0, r1, angles, mat="ecto", sx=1, dp=0.02, tw=0.022):
    ln = r1 - r0
    for a in angles:
        ca, sa = math.cos(math.radians(a)) * sx, math.sin(math.radians(a))
        rm = (r0 + r1) / 2
        ang = math.degrees(math.atan2(ca, sa))
        B.box((tw, dp, ln), M=Matrix.Translation((cx + rm * ca, y, cz + rm * sa)) @ Matrix.Rotation(math.radians(ang), 4, "Y"),
              mat=mat, bevel=0.003, seg=1)


def dome_lamp(B, cx, cy, z0, sc=1.0, shell_mat="gunmetal", in_mat="enamel"):
    """Industrial dome shade, opening downwards, rim at z0 (open surfaces: outer shell + inner reflector + rim ring)."""
    s = sc
    shell = [(0.43 * s, z0), (0.437 * s, z0 + 0.02 * s), (0.405 * s, z0 + 0.095 * s), (0.335 * s, z0 + 0.17 * s),
             (0.225 * s, z0 + 0.225 * s), (0.10 * s, z0 + 0.252 * s), (0.0, z0 + 0.26 * s)]
    B.lathe(shell, segs=22, loc=(cx, cy, 0), mat=shell_mat, cap=False, recalc=False)
    refl = [(0.0, z0 + 0.226 * s), (0.10 * s, z0 + 0.220 * s), (0.21 * s, z0 + 0.200 * s), (0.32 * s, z0 + 0.148 * s),
            (0.395 * s, z0 + 0.080 * s), (0.415 * s, z0 + 0.008 * s)]
    B.lathe(refl, segs=22, loc=(cx, cy, 0), mat=in_mat, cap=False, recalc=False)
    B.lathe([(0.405 * s, z0 + 0.002), (0.445 * s, z0 + 0.002), (0.445 * s, z0 + 0.026 * s), (0.405 * s, z0 + 0.026 * s)],
            segs=22, loc=(cx, cy, 0), mat="brass", loop=True, bevel=0.004 * s, seg=1)


# ================================================================================================ ENTRANCE
OW, SPRING, ARCH_C = 1.15, 2.45, 0.55          # opening half-width, spring height, arch centre offset (lancet)
ZB = 0.26                                      # door bottom (sill)
DY = 0.05                                      # door mid-plane y
WALL_H = 5.4
FR = 0.05                                      # reveal between door leaf and stone frame


def arch_z(x, d=-0.03):
    r = OW + ARCH_C + d
    return SPRING + math.sqrt(max(r * r - (abs(x) + ARCH_C) ** 2, 0.0))


def door_angle(f, delay_s, amp):
    s = f / 30.0
    crack = 0.0
    if s < 0.5:                                   # the door judders before it gives
        crack = 1.8 * D2R * abs(math.sin(s * math.pi * 6)) * math.sin(math.pi * s / 0.5)
    start = 0.5 + delay_s
    u = min(max((s - start) / (2.4 - start), 0.0), 1.0)
    bump = 0.03 * math.sin(math.pi * min(max((u - 0.72) / 0.28, 0.0), 1.0))
    return crack + amp * (L.ease_in_out(u) + bump) if s >= 0.5 else crack


def door_open_action(hL, hR, amp_deg=100.0):
    """One action 'DoorOpen' (2.4 s @30 fps) with a slot per hinge -> exports as ONE glTF clip driving both hinges."""
    sc = bpy.context.scene
    sc.render.fps = 30
    sc.frame_start, sc.frame_end = 0, 72
    bpy.context.preferences.edit.keyframe_new_interpolation_type = "LINEAR"
    act = bpy.data.actions.new("DoorOpen")
    for h in (hL, hR):
        h.rotation_mode = "XYZ"
        h.animation_data_create()
        slot = act.slots.new(id_type="OBJECT", name=h.name)
        h.animation_data.action = act
        h.animation_data.action_slot = slot
    for f in range(73):
        for h, sign, delay in ((hL, +1, 0.0), (hR, -1, 0.12)):
            h.rotation_euler[2] = sign * door_angle(f, delay, amp_deg * D2R)
            h.keyframe_insert(data_path="rotation_euler", index=2, frame=f)
    return act


def build_leaf(sx):
    """Door leaf in world coords (closed pose). sx=+1 right leaf (hinge at +x), -1 left."""
    name = "door_R" if sx > 0 else "door_L"
    M = MB(name)
    xr = OW - 0.03
    yf = DY - 0.08
    ap = pointed_arch(OW, SPRING, ARCH_C, d=-0.03)
    right = [(max(x, 0.012), z) for x, z in ap if x >= -1e-6]
    poly = [(0.012, ZB), (xr, ZB)] + list(reversed(right))
    if sx < 0:
        poly = [(-x, z) for x, z in poly][::-1]
    M.prism(poly, 0.16, M=Matrix.Translation((0, DY, 0)) @ rx90(), mat="gunmetal", bevel=0.012, seg=1)
    # plank seams
    for xp in (0.30, 0.58, 0.86):
        ln = arch_z(xp) - ZB - 0.12
        M.box((0.014, 0.012, ln), loc=(sx * xp, yf - 0.002, ZB + 0.06 + ln / 2), mat="rubber", seg=1)
    # iron straps with hinge-side bulbs and rivets
    for z, x1 in ((0.52, 1.07), (1.00, 1.07), (2.62, 1.02)):
        ln = x1 - 0.04
        M.box((ln, 0.030, 0.11), loc=(sx * (0.04 + ln / 2), yf - 0.012, z), mat="steel", bevel=0.008, seg=1)
        M.cyl(0.062, 0.04, loc=(sx * (x1 - 0.03), yf - 0.022, z), rot=(90, 0, 0), mat="steel", segs=12, bevel=0.006, seg=1)
        for k in range(6):
            M.rivet((sx * (0.14 + k * 0.17), yf - 0.027, z), (0, -1, 0), r=0.014)
    # kick plate + hazard
    M.box((1.08, 0.026, 0.22), loc=(sx * 0.58, yf - 0.011, ZB + 0.13), mat="steel", bevel=0.008, seg=1)
    # hinge barrels on the rotation axis
    for z in (0.62, 1.70, 2.34):
        M.cyl(0.085, 0.28, loc=(sx * (OW - 0.035), DY, z), mat="brass", segs=14, bevel=0.010, seg=1)
    # ring pull
    ring = [(sx * 0.25 + 0.11 * math.cos(math.radians(a)), yf - 0.07, 0.88 + 0.11 * math.sin(math.radians(a))) for a in range(-90, 271, 24)]
    M.tube(ring, 0.017, sides=8, mat="brass", caps=False)
    M.cyl(0.045, 0.07, loc=(sx * 0.25, yf - 0.035, 1.0), rot=(90, 0, 0), mat="brass", segs=12, bevel=0.008, seg=1)
    # carved sigil (half), centred on the seam at z=1.78: rings, runic ticks, split eye
    cz, y = 1.78, yf - 0.006
    for r in (0.62, 0.44):
        pts = [(sx * r * math.cos(math.radians(a)), y, cz + r * math.sin(math.radians(a))) for a in range(-90, 91, 12)]
        M.ribbon(pts, (0, 1, 0), 0.02, 0.04, "ecto")
    radial_ticks(M, 0.0, cz, y, 0.47, 0.59, (-75, -45, -15, 15, 45, 75), sx=sx)
    eye(M, 0.0, cz, y, 0.30, 0.10, 0.075, half=sx)
    return M


def build_entrance():
    L.reset_scene()
    root = add_empty("LabEntrance", (0, 0, 0), display="ARROWS", size=0.5)
    objs = []
    S = MB("entrance_frame")
    FW = OW + FR + 0.30                           # outer half-width of the frame
    # ---- wall: two side blocks + piece over the arch + coping + plinth
    for sx in (-1, 1):
        wx = (3.5 + FW) / 2
        S.box((3.5 - FW, 0.70, WALL_H), loc=(sx * wx, 0, WALL_H / 2), mat="stone", bevel=0.02, n=(5, 1, 12), seg=1)
    top = pointed_arch(OW, SPRING, ARCH_C, d=0.30 + FR) + [(FW, WALL_H), (-FW, WALL_H)]
    S.prism(top, 0.70, M=rx90(), mat="stone", bevel=0.012, seg=1)
    S.box((7.3, 0.95, 0.20), loc=(0, -0.03, WALL_H + 0.10), mat="bonestone", bevel=0.02, n=(8, 1, 1))
    for sx in (-1, 1):
        S.box((3.5 - FW + 0.1, 0.90, 0.35), loc=(sx * ((3.6 + FW) / 2), -0.05, 0.175), mat="gunmetal", bevel=0.02, n=(3, 1, 1))
        stripes(S, FW + 0.02, 3.45, -0.505, 0.18, 0.22, 0.20) if sx > 0 else stripes(S, -3.45, -FW - 0.02, -0.505, 0.18, 0.22, 0.20)
    # riveted iron bands, vertical strips, pipes
    for sx in (-1, 1):
        for z in (1.1, 2.7, 4.3):
            S.box((1.55, 0.04, 0.14), loc=(sx * 2.5, -0.37, z), mat="steel", bevel=0.008, seg=1)
            rivet_line(S, (sx * 1.8, -0.395, z), (sx * 3.2, -0.395, z), 0.28, (0, -1, 0), r=0.013)
        S.box((0.12, 0.04, 5.0), loc=(sx * 3.38, -0.37, 2.6), mat="steel", bevel=0.008, n=(1, 1, 8), seg=1)
        S.tube([(sx * 3.05, -0.46, 0.35), (sx * 3.05, -0.46, 5.0)], 0.07, sides=10, mat="steel")
        for z in (0.9, 2.2, 3.5, 4.8):
            S.cyl(0.095, 0.05, loc=(sx * 3.05, -0.46, z), mat="brass", segs=12, bevel=0.006, seg=1)
            S.box((0.05, 0.12, 0.05), loc=(sx * 3.05, -0.40, z), mat="steel", seg=1)
        S.tube([(sx * 1.62, -0.46, 4.78), (sx * 2.95, -0.46, 4.78)], 0.06, sides=8, mat="steel")
        S.sphere(0.075, loc=(sx * 3.05, -0.46, 4.78), mat="brass", segs=10, rings=6)
        S.tube(smooth_path(catenary((sx * 3.05, -0.50, 3.9), (sx * 2.25, -0.42, 3.4), 0.18, n=8), 3), 0.018, sides=5, mat="rubber")
    # warning plate (left) and vent (right)
    S.box((0.84, 0.018, 0.56), loc=(-2.45, -0.359, 1.95), mat="enamel", bevel=0.006, seg=1)
    stripes(S, -2.85, -2.05, -0.372, 2.19, 0.07, 0.12, thick=0.008)
    stripes(S, -2.85, -2.05, -0.372, 1.71, 0.07, 0.12, thick=0.008)
    for i, w in enumerate((0.62, 0.50, 0.58)):
        S.box((w, 0.010, 0.030), loc=(-2.45 - (0.62 - w) / 2 + 0.03, -0.372, 2.01 - i * 0.07), mat="rubber", seg=1)
    S.box((0.78, 0.02, 0.52), loc=(2.45, -0.36, 1.95), mat="rubber", bevel=0.006, seg=1)
    for i in range(7):
        S.box((0.70, 0.03, 0.026), loc=(2.45, -0.385, 1.76 + i * 0.065), rot=(18, 0, 0), mat="steel", seg=1)
    # lanterns (brass cages with a hot bulb) on wall arms
    lamp_pos = {}
    for key, sx in (("L", -1), ("R", 1)):
        lx, ly, lz = sx * 2.15, -0.64, 3.10
        S.box((0.06, 0.32, 0.06), loc=(lx, -0.51, 3.45), mat="steel", bevel=0.008, seg=1)
        S.box((0.14, 0.04, 0.20), loc=(lx, -0.37, 3.45), mat="steel", bevel=0.008, seg=1)
        S.tube([(lx, ly, 3.45), (lx, ly, 3.33)], 0.012, sides=5, mat="steel")
        S.cyl(0.115, 0.035, loc=(lx, ly, lz + 0.16), mat="brass", segs=12, bevel=0.006, seg=1)
        S.lathe([(0.115, lz + 0.178), (0.06, lz + 0.215), (0.0, lz + 0.245)], segs=12, loc=(lx, ly, 0), mat="brass", cap=False)
        S.cyl(0.105, 0.03, loc=(lx, ly, lz - 0.16), mat="brass", segs=12, bevel=0.005, seg=1)
        for k in range(4):
            a = math.radians(45 + 90 * k)
            S.cyl(0.010, 0.30, loc=(lx + 0.092 * math.cos(a), ly + 0.092 * math.sin(a), lz), mat="brass", segs=5)
        S.sphere(0.075, loc=(lx, ly, lz), mat="bulb", segs=12, rings=8)
        lamp_pos[key] = (lx, ly, lz)
    # ---- stone frame: jambs, lancet arch ring with cut joints, keystone with eye
    for sx in (-1, 1):
        S.box((0.30, 0.90, SPRING), loc=(sx * (OW + FR + 0.15), -0.10, SPRING / 2), mat="bonestone", bevel=0.02, n=(1, 3, 6), seg=1)
    ring = [(x, -0.10, z) for x, z in pointed_arch(OW, SPRING, ARCH_C, d=FR + 0.15, n=18)]
    S.ribbon(ring, (0, 1, 0), 0.90, 0.30, "bonestone")
    mid = pointed_arch(OW, SPRING, ARCH_C, d=FR + 0.15, n=18)
    for i in range(2, len(mid) - 2, 2):
        (x0, z0), (x1, z1) = mid[i - 1], mid[i + 1]
        tx, tz = x1 - x0, z1 - z0
        nx, nz = -tz, tx
        ln = math.hypot(nx, nz)
        nx, nz = nx / ln, nz / ln
        if abs(mid[i][0]) < 0.12:
            continue
        ang = math.degrees(math.atan2(nx, nz))
        S.box((0.014, 0.016, 0.31), M=Matrix.Translation((mid[i][0], -0.555, mid[i][1])) @ Matrix.Rotation(math.radians(ang), 4, "Y"), mat="rubber", seg=1)
    kz = arch_apex(OW, SPRING, ARCH_C, d=FR + 0.15)
    S.box((0.44, 0.98, 0.54), loc=(0, -0.12, kz), mat="bonestone", bevel=0.025, seg=1)
    eye(S, 0, kz, -0.615, 0.17, 0.062, 0.040, half=0, th=0.022, dp=0.014)
    # ---- steps and threshold
    S.box((3.7, 1.0, 0.12), loc=(0, -1.15, 0.06), mat="bonestone", bevel=0.015, n=(6, 2, 1), seg=1)
    S.box((3.1, 1.40, 0.24), loc=(0, -0.35, 0.12), mat="bonestone", bevel=0.015, n=(5, 2, 1), seg=1)
    S.box((2.3, 0.36, 0.014), loc=(0, -0.60, 0.247), mat="brass", bevel=0.003, seg=1)
    for sx in (-1, 1):
        S.box((0.07, 0.07, 0.16), loc=(sx * 1.10, -0.60, 0.32), mat="steel", bevel=0.008, seg=1)
    frame = make_object(S, "entrance_frame", parent=root)
    objs.append(frame)

    # ---- portal glow behind the doors: nested emissive lancet plates (fallback for a portal shader)
    P = MB("portal_glow")
    base = pointed_arch(OW, SPRING, ARCH_C, d=-0.035) + [(OW - 0.035, 0.25), (-(OW - 0.035), 0.25)]
    for k, (sc_, y, mat) in enumerate(((1.30, 1.30, "portal_a"), (0.95, 1.55, "portal_b"), (0.60, 1.80, "portal_c"))):
        poly = [(x * sc_, 1.95 + (z - 1.95) * sc_) for x, z in base]
        P.prism(poly, 0.02, M=Matrix.Translation((0, y, 0)) @ rx90(), mat=mat)
    portal = make_object(P, "portal_glow", parent=root)
    objs.append(portal)

    # ---- door leaves on hinge empties (hinge empties are the animated nodes)
    hinge = {}
    leaves = {}
    for key, sx in (("L", -1), ("R", 1)):
        hp = (sx * (OW - 0.035), DY, 0.0)
        h = add_empty(f"hinge_{key}", hp, parent=root, display="ARROWS", size=0.25)
        hinge[key] = h
        lf = make_object(build_leaf(sx), f"door_{key}", parent=None, pivot=hp)
        lf.parent = h
        lf.location = (0, 0, 0)
        leaves[key] = lf
        objs.append(lf)
    door_open_action(hinge["L"], hinge["R"])
    empties = list(hinge.values()) + [
        add_empty("lamp_L", lamp_pos["L"], parent=root, size=0.15),
        add_empty("lamp_R", lamp_pos["R"], parent=root, size=0.15),
        add_empty("lamp_arch", (0, -1.0, 4.6), parent=root, size=0.15),
        add_empty("portal_light", (0, 1.20, 1.9), parent=root, size=0.15),
        add_empty("threshold", (0, -1.15, 0.12), parent=root, display="CIRCLE", size=0.3),
        add_empty("sigil_eye", (0, DY - 0.09, 1.78), parent=root, display="SPHERE", size=0.1),
        add_empty("keystone_eye", (0, -0.62, kz), parent=root, display="SPHERE", size=0.06),
    ]
    path = bake_and_export("env-lab-entrance-v01", objs, [root] + empties, animations=True, ao_dist=0.7, ao_strength=0.75, grime=0.15, rays=10)
    return dict(name="env-lab-entrance-v01", path=path, cam=(0.30, -1.0, 0.10), fit=0.80, bias=(0, 0, 0.1), key=1100,
                views=[("open", (0.35, -1.0, 0.30), 0.60, (0, 0.4, -0.3), (768, 432), 72),
                       ("open-top", (0.0, -0.25, 1.0), 0.62, (0, 0.5, 0), (768, 432), 72),
                       ("mobile", (0.20, -1.0, 0.10), 0.80, (0, 0, 0.1), (320, 180))])


# ================================================================================================ CANDLES

def build_candles():
    L.reset_scene()
    root = add_empty("CandleCluster", (0, 0, 0), display="ARROWS", size=0.2)
    B = MB("candles")
    B.lathe([(0, 0.0), (0.26, 0.0), (0.34, 0.035), (0.37, 0.068), (0.33, 0.055), (0.26, 0.036), (0, 0.032)], segs=22, mat="brass", cap=False, bevel=0.004, seg=1)
    z0 = 0.032
    cands = [(0.0, 0.0, 0.046, 0.44), (0.15, 0.07, 0.040, 0.30), (-0.14, 0.08, 0.052, 0.22), (0.05, -0.16, 0.038, 0.36), (-0.12, -0.12, 0.042, 0.15)]
    flames = []
    for i, (x, y, r, h) in enumerate(cands):
        prof = [(0, z0), (r * 1.3, z0), (r * 1.08, z0 + 0.025), (r * 0.97, z0 + h * 0.55), (r * 0.9, z0 + h - 0.015),
                (r * 0.62, z0 + h - 0.002), (r * 0.30, z0 + h - 0.022), (0, z0 + h - 0.03)]
        B.lathe(prof, segs=12, loc=(x, y, 0), mat="wax", cap=False)
        B.lathe([(0, z0), (r * 2.3, z0), (r * 1.9, z0 + 0.012), (0, z0 + 0.014)], segs=12, loc=(x, y, 0), mat="wax", cap=False)   # wax pool
        for k in range(2):                                    # drips
            a = math.radians(70 + 150 * k + 40 * i)
            dz = z0 + h * (0.55 + 0.3 * k)
            px, py = x + (r * 0.98) * math.cos(a), y + (r * 0.98) * math.sin(a)
            B.cyl(0.0085, 0.085 + 0.03 * k, loc=(px, py, dz), mat="wax", segs=5)
            B.sphere(0.0125, loc=(px, py, dz - 0.045 - 0.015 * k), mat="wax", segs=6, rings=4, scale=(1, 1, 1.5))
        B.cyl(0.0042, 0.035, loc=(x, y, z0 + h + 0.004), mat="rubber", segs=4)
        fp = [(0, 0.0), (0.014, 0.010), (0.022, 0.034), (0.015, 0.064), (0.005, 0.088), (0, 0.100)]
        B.lathe(fp, segs=8, loc=(x, y, z0 + h + 0.018), mat="flame", cap=False)
        B.lathe([(0, 0.0), (0.008, 0.008), (0.010, 0.022), (0, 0.046)], segs=6, loc=(x, y, z0 + h + 0.020), mat="bulb", cap=False)
        flames.append((x, y, z0 + h + 0.05))
    cl = make_object(B, "candles", parent=root)
    empties = [add_empty(f"flame_{i + 1}", p, parent=root, display="SPHERE", size=0.03) for i, p in enumerate(flames)]
    path = bake_and_export("prop-candle-cluster-v01", [cl], [root] + empties, ao_dist=0.18, ao_strength=0.6, rays=12)
    return dict(name="prop-candle-cluster-v01", path=path, cam=(0.5, -1.0, 0.45), fit=1.0, bias=(0, 0, 0), key=300)


# ================================================================================================ LAMP CLUSTER

def build_lamps():
    L.reset_scene()
    root = add_empty("LampCluster", (0, 0, 0), display="ARROWS", size=0.2)
    B = MB("lamps")
    B.cyl(0.24, 0.05, loc=(0, 0, -0.025), mat="brass", segs=20, bevel=0.008, seg=1)
    B.lathe([(0.24, 0.0), (0.2, 0.05), (0.08, 0.09), (0.05, 0.10)], segs=20, mat="gunmetal", cap=True, bevel=0.004, seg=1)
    bulbs = []
    for i, (dx, dy, ln, sc) in enumerate(((0.0, 0.0, 1.05, 0.40), (0.30, 0.12, 0.70, 0.34), (-0.27, -0.14, 0.50, 0.30))):
        top = Vector((dx * 0.35, dy * 0.35, -0.05))
        sock = Vector((dx, dy, -ln))
        B.tube(smooth_path([top, top.lerp(sock, 0.4) + Vector((0.02 * (i - 1), 0, 0.02)), sock + Vector((0, 0, 0.03))], per_seg=5), 0.012, sides=5, mat="rubber")
        B.cyl(0.036, 0.09, loc=(dx, dy, -ln - 0.01), mat="brass", segs=10, bevel=0.005, seg=1)
        zr = -ln - 0.30 * sc
        dome_lamp(B, dx, dy, zr, sc=sc)
        B.sphere(0.058 * (sc / 0.4) ** 0.5, loc=(dx, dy, -ln - 0.07), mat="bulb", segs=9, rings=6)
        bulbs.append((dx, dy, -ln - 0.07))
    lc = make_object(B, "lamps", parent=root)
    empties = [add_empty("hang_point", (0, 0, 0), parent=root, size=0.1)] + [
        add_empty(f"bulb_{i + 1}", p, parent=root, display="SPHERE", size=0.05) for i, p in enumerate(bulbs)]
    path = bake_and_export("prop-lamp-cluster-v01", [lc], [root] + empties, ao_dist=0.25, ao_strength=0.55, rays=10)
    return dict(name="prop-lamp-cluster-v01", path=path, cam=(0.5, -1.0, -0.05), fit=1.0, bias=(0, 0, 0), key=450)


# ================================================================================================ BACKDROP

def build_backdrop():
    L.reset_scene()
    root = add_empty("LabBackdrop", (0, 0, 0), display="ARROWS", size=0.5)
    B = MB("lab_backdrop")
    XW = 6.2                                      # half width
    BW = 4.0                                      # back wall front face y
    WH = 5.6
    # ---- floor: slab + 1 m bevelled tiles (checker of gunmetal / rubber, with the odd steel tile)
    B.box((12.8, 7.8, 0.06), loc=(0, 0.45, -0.13), mat="rubber", bevel=0.01, seg=1)
    for ix in range(12):
        for iy in range(8):
            x = -5.5 + ix
            y = -3.0 + iy + 0.0
            if y > 3.7:
                continue
            m = "gunmetal" if (ix + iy) % 2 == 0 else "rubber"
            if (ix * 7 + iy * 3) % 11 == 0:
                m = "steel"
            B.box((0.985, 0.985, 0.06), loc=(x, y + 0.5, -0.03), mat=m, bevel=0.009, seg=1)
    for sx in (-1, 1):                              # guide strips along the stage
        B.box((0.03, 6.8, 0.01), loc=(sx * 3.2, 0.4, 0.005), mat="ecto", bevel=0.002, seg=1)
    # ---- walls: side walls, back wall with three lancet alcoves
    for sx in (-1, 1):
        B.box((0.35, 7.8, WH), loc=(sx * (XW + 0.17), 0.45, WH / 2 - 0.1), mat="stone", bevel=0.02, n=(1, 8, 8), seg=1)
        for z in (1.3, 3.0, 4.7):
            B.box((0.04, 7.6, 0.14), loc=(sx * (XW - 0.01), 0.45, z), mat="steel", bevel=0.006, n=(1, 8, 1), seg=1)
    AW, ASP, AC = 1.55, 2.75, 0.65
    centres = (-4.0, 0.0, 4.0)
    ends = [(-XW, -(4.0 + AW)), (-(4.0 - AW), -(0 + AW)), (AW, 4.0 - AW), (4.0 + AW, XW)]
    for x0, x1 in ends:
        B.box((x1 - x0, 0.60, WH), loc=((x0 + x1) / 2, BW + 0.30, WH / 2 - 0.1), mat="stone", bevel=0.02, n=(max(1, int((x1 - x0) * 2.5)), 1, 8), seg=1)
    for ax in centres:
        top = pointed_arch(AW, ASP, AC, d=0.0, ox=ax) + [(ax + AW, WH - 0.1), (ax - AW, WH - 0.1)]
        B.prism(top, 0.60, loc=(0, BW + 0.30, 0), M=Matrix.Translation((0, BW + 0.30, 0)) @ rx90(), mat="stone", bevel=0.01, seg=1)
        back = pointed_arch(AW, ASP, AC, d=0.0, ox=ax) + [(ax + AW, 0.0), (ax - AW, 0.0)]
        B.prism(back, 0.10, M=Matrix.Translation((0, BW + 0.55, 0)) @ rx90(), mat="gunmetal", bevel=0.006, seg=1)
        ring = [(x, BW - 0.05, z) for x, z in pointed_arch(AW, ASP, AC, d=0.14, n=16, ox=ax)]
        B.ribbon(ring, (0, 1, 0), 0.34, 0.28, "bonestone")
        for sx in (-1, 1):
            B.box((0.28, 0.34, ASP), loc=(ax + sx * (AW + 0.14), BW - 0.05, ASP / 2 - 0.1), mat="bonestone", bevel=0.015, n=(1, 1, 5), seg=1)
        for k in range(3):                          # riveted seams on the alcove back
            zz = 0.9 + k * 1.1
            B.box((2 * AW - 0.1, 0.02, 0.07), loc=(ax, BW + 0.50, zz), mat="steel", bevel=0.005, seg=1)
            rivet_line(B, (ax - AW + 0.18, BW + 0.49, zz), (ax + AW - 0.18, BW + 0.49, zz), 0.3, (0, -1, 0), r=0.012)
        kz = arch_apex(AW, ASP, AC, d=0.14) - 0.1
        B.box((0.38, 0.36, 0.46), loc=(ax, BW - 0.05, kz), mat="bonestone", bevel=0.02, seg=1)
    # centre alcove: big sigil (rings, spokes, eye) glowing on the back panel
    cx_, cy_, cz_ = 0.0, BW + 0.49, 2.2
    for r, mat in ((1.15, "ecto"), (0.85, "portal_a")):
        pts = [(cx_ + r * math.cos(math.radians(a)), cy_, cz_ + r * math.sin(math.radians(a))) for a in range(0, 361, 10)]
        B.ribbon(pts, (0, 1, 0), 0.02, 0.06, mat)
    radial_ticks(B, cx_, cz_, cy_, 0.90, 1.10, range(0, 360, 30), mat="ecto", dp=0.02, tw=0.035)
    eye(B, cx_, cz_, cy_, 0.52, 0.18, 0.12, half=0, th=0.05, dp=0.02)
    # side alcoves: vertical glow strips either side (shelf stands between them)
    for ax in (-4.0, 4.0):
        for sx in (-1, 1):
            B.box((0.04, 0.02, 2.6), loc=(ax + sx * (AW - 0.12), BW + 0.50, 1.5), mat="ecto", bevel=0.003, seg=1)
    # baseboard, pipes, ceiling beams
    B.box((12.4, 0.30, 0.30), loc=(0, BW - 0.15 + 0.05, 0.15), mat="gunmetal", bevel=0.015, n=(12, 1, 1), seg=1)
    for x in (-2.0, 2.0):
        B.tube([(x, BW - 0.14, 0.2), (x, BW - 0.14, WH - 0.4)], 0.07, sides=10, mat="steel")
        for z in (0.9, 2.6, 4.3):
            B.cyl(0.10, 0.05, loc=(x, BW - 0.14, z), mat="brass", segs=12, bevel=0.006, seg=1)
    B.tube([(-5.9, BW - 0.14, WH - 0.45), (5.9, BW - 0.14, WH - 0.45)], 0.08, sides=10, mat="steel")
    for iy, yy in enumerate((-1.5, 1.0, 3.5)):
        B.box((12.6, 0.28, 0.34), loc=(0, yy, WH - 0.12), mat="gunmetal", bevel=0.012, n=(12, 1, 1), seg=1)
        B.box((12.6, 0.30, 0.04), loc=(0, yy, WH - 0.32), mat="steel", bevel=0.004, n=(12, 1, 1), seg=1)
        rivet_line(B, (-5.9, yy - 0.145, WH - 0.12), (5.9, yy - 0.145, WH - 0.12), 0.45, (0, -1, 0), r=0.013)
    for x in (-3.4, 0.0, 3.4):
        B.tube(smooth_path(catenary((x - 0.5, BW - 0.2, WH - 0.5), (x + 0.5, BW - 0.2, WH - 0.55), 0.35, n=8), 3), 0.025, sides=5, mat="rubber")
    bd = make_object(B, "lab_backdrop", parent=root)
    empties = [
        add_empty("stage_center", (0, 0, 0), parent=root, display="CIRCLE", size=0.5),
        add_empty("mount_shelf_L", (-4.0, 4.20, 0), parent=root, display="CUBE", size=0.3),
        add_empty("mount_shelf_R", (4.0, 4.20, 0), parent=root, display="CUBE", size=0.3),
        add_empty("mount_pedestal", (0, 1.4, 0), parent=root, display="CUBE", size=0.3),
        add_empty("mount_candle_1", (-2.4, 3.55, 0), parent=root, size=0.1),
        add_empty("mount_candle_2", (2.4, 3.55, 0), parent=root, size=0.1),
        add_empty("mount_candle_3", (-5.2, 2.4, 0), parent=root, size=0.1),
        add_empty("mount_candle_4", (5.2, 2.4, 0), parent=root, size=0.1),
        add_empty("mount_lamp_1", (-3.4, 1.0, WH - 0.30), parent=root, size=0.1),
        add_empty("mount_lamp_2", (0.0, 1.0, WH - 0.30), parent=root, size=0.1),
        add_empty("mount_lamp_3", (3.4, 1.0, WH - 0.30), parent=root, size=0.1),
        add_empty("sigil_center", (cx_, cy_ - 0.03, cz_), parent=root, display="SPHERE", size=0.1),
    ]
    path = bake_and_export("env-lab-backdrop-v01", [bd], [root] + empties, ao_dist=0.9, ao_strength=0.75, grime=0.25, rays=8)
    return dict(name="env-lab-backdrop-v01", path=path, cam=(0.35, -1.0, 0.18), fit=0.85, bias=(0, -0.5, 0.0), key=1500, ground=False)


# ================================================================================================ FUSION MACHINERY

def table_refs():
    """Read the built operating table's empties (glTF coords) so the machinery is aligned to the real file."""
    r = json.load(open(os.path.join(L.REPORT_DIR, "env-operating-table-v01.json")))
    e = r["empties"]
    to_b = lambda v: Vector((v[0], -v[2], v[1]))              # glTF (x,y,z) -> Blender (x,-z,y)
    return {k: to_b(e[k]) for k in ("slot_A", "slot_B", "bolt_A", "bolt_B", "seam_focus")}


def build_fusion():
    L.reset_scene()
    refs = table_refs()
    root = add_empty("FusionMachinery", (0, 0, 0), display="ARROWS", size=0.5)
    objs, empt = [], []
    COIL = {"A": (-2.15, 1.85), "B": (2.15, 1.85)}
    TOP_Z = 3.95
    for key, (cx, cy) in COIL.items():
        C = MB(f"coil_{key}")
        C.lathe([(0.62, 0.0), (0.62, 0.12), (0.52, 0.22), (0.36, 0.24)], segs=8, loc=(cx, cy, 0), phase=math.radians(22.5), mat="gunmetal", bevel=0.012)
        C.lathe([(0.40, 0.232), (0.50, 0.232), (0.50, 0.244), (0.40, 0.244)], segs=32, loc=(cx, cy, 0), mat="ecto", loop=True)
        C.lathe([(0.37, 0.24), (0.37, 0.95), (0.30, 1.10)], segs=20, loc=(cx, cy, 0), mat="gunmetal", bevel=0.008, seg=1)
        for z in (0.42, 0.70, 0.95):
            C.cyl(0.39, 0.05, loc=(cx, cy, z), mat="brass", segs=20, bevel=0.008, seg=1)
        for k in range(8):                                                   # riveted skirt
            a = math.radians(45 * k + 22.5)
            C.rivet((cx + 0.375 * math.cos(a) * 0.98, cy + 0.375 * math.sin(a) * 0.98, 0.56), (math.cos(a), math.sin(a), 0), r=0.014)
        for k in range(4):                                                   # vent slots
            a = math.radians(90 * k + 45)
            C.box((0.18, 0.02, 0.22), M=Matrix.Translation((cx, cy, 0.82)) @ Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((0.375, 0, 0)) @ Matrix.Rotation(math.radians(90), 4, "Z"), mat="rubber", seg=1)
        C.cyl(0.085, 1.0, loc=(cx, cy, 1.60), mat="steel", segs=10)
        for k in range(8):                                                   # insulator stack, graduated
            C.cyl(0.30 - 0.018 * k, 0.05, loc=(cx, cy, 1.13 + 0.115 * k), mat="porcelain", segs=18, bevel=0.012, seg=1)
        C.cyl(0.20, 0.07, loc=(cx, cy, 2.06), mat="brass", segs=18, bevel=0.008, seg=1)
        C.cyl(0.14, 1.20, loc=(cx, cy, 2.69), mat="rubber", segs=14)
        C.helix((cx, cy), 0.165, 2.12, 3.26, 12, 0.022, mat="copper", sides=5, per_turn=14)
        C.cyl(0.20, 0.07, loc=(cx, cy, 3.31), mat="brass", segs=18, bevel=0.008, seg=1)
        C.cyl(0.07, 0.30, loc=(cx, cy, 3.50), mat="steel", segs=10)
        C.sphere(0.17, loc=(cx, cy, 3.72), mat="brass", segs=18, rings=10)
        C.cyl(0.018, 0.30, loc=(cx, cy, 3.95), mat="steel", segs=6)
        C.sphere(0.05, loc=(cx, cy, 4.10), mat="ecto", segs=8, rings=5)
        coil = make_object(C, f"coil_{key}", parent=root, pivot=(cx, cy, 0))
        objs.append(coil)
        R = MB(f"ring_{key}")                                                # toroid ring, separate for spin / pulse
        prof = [(0.46 + 0.07 * math.cos(math.radians(a)), 0.07 * math.sin(math.radians(a))) for a in range(0, 360, 30)]
        R.lathe(prof, segs=28, loc=(cx, cy, 3.52), mat="brass", loop=True)
        for k in range(8):
            a = math.radians(45 * k)
            R.box((0.05, 0.05, 0.10), M=Matrix.Translation((cx, cy, 3.52)) @ Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((0.46, 0, 0)), mat="ecto", seg=1)
        ring = make_object(R, f"ring_{key}", parent=root, pivot=(cx, cy, 3.52))
        objs.append(ring)
        empt.append(add_empty(f"emitter_coil_{key}", (cx, cy, 4.14), parent=root, display="SPHERE", size=0.08))
    # overhead lightning-rod array above and behind the seam (rods aim at seam_focus)
    A = MB("rod_array")
    AY, AZ = 2.0, 3.95
    A.box((3.2, 0.22, 0.22), loc=(0, AY, AZ + 0.4), mat="gunmetal", bevel=0.014, n=(10, 1, 1))
    rivet_line(A, (-1.45, AY - 0.115, AZ + 0.4), (1.45, AY - 0.115, AZ + 0.4), 0.22, (0, -1, 0), r=0.013)
    A.box((3.4, 0.5, 0.10), loc=(0, AY, 5.30), mat="steel", bevel=0.01, n=(8, 1, 1), seg=1)
    for sx in (-1, 1):
        A.tube([(sx * 1.5, AY, AZ + 0.5), (sx * 1.5, AY, 5.25)], 0.04, sides=8, mat="steel")
        A.box((0.4, 0.4, 0.09), loc=(sx * 1.5, AY, 5.30), mat="steel", bevel=0.01, seg=1)
    seam = refs["seam_focus"]
    for name, x in (("L", -0.95), ("C", 0.0), ("R", 0.95)):
        top = Vector((x, AY, AZ + 0.29))
        tip0 = Vector((x, AY, AZ + 0.1))
        d = (seam - tip0).normalized()
        A.cyl(0.10, 0.14, loc=tuple(top - Vector((0, 0, 0.0))), mat="brass", segs=14, bevel=0.008, seg=1)
        for k in range(4):
            A.cyl(0.14 - 0.02 * k, 0.04, loc=(x, AY, AZ + 0.22 - 0.05 * k), mat="porcelain", segs=14, bevel=0.008, seg=1)
        A.lathe([(0.05, 0.0), (0.03, 0.30), (0.012, 0.52), (0, 0.60)], segs=10, M=aim(tip0 - d * 0.0, tip0 + d), mat="steel")
        empt.append(add_empty(f"emitter_rod_{name}", tuple(tip0 + d * 0.60), parent=root, display="SPHERE", size=0.06))
    rod = make_object(A, "rod_array", parent=root)
    objs.append(rod)
    # cables: coil bases -> table tower bases (aligned), coil A <-> coil B across the back, ceiling feeds
    K = MB("cables_fusion")
    towers = {"A": Vector((-1.45, 0.78, 0.30)), "B": Vector((1.45, 0.78, 0.30))}
    for key, (cx, cy) in COIL.items():
        s = 1 if key == "A" else -1
        a = Vector((cx + s * 0.5, cy - 0.35, 0.22))
        K.tube(smooth_path([a, (cx + s * 0.55, cy - 0.70, 0.12), (cx + s * 1.0, cy - 0.95, 0.12), towers[key] + Vector((s * -0.32, 0.1, -0.1)), towers[key]], per_seg=6), 0.050, sides=7, mat="rubber")
        K.cyl(0.075, 0.12, loc=tuple(a), rot=(0, 90, 0), mat="brass", segs=10, bevel=0.006, seg=1)
    K.tube(smooth_path(catenary((-1.65, 2.25, 0.18), (1.65, 2.25, 0.18), 0.10, n=12), 3), 0.055, sides=7, mat="rubber")
    for x in (-0.95, 0.0, 0.95):
        K.tube([(x, AY, AZ + 0.5), (x, AY, 5.25)], 0.028, sides=6, mat="rubber")
    cab = make_object(K, "cables_fusion", parent=root)
    objs.append(cab)
    # alignment references copied from the built table file
    to_gl = lambda v: v
    for n_, v in refs.items():
        empt.append(add_empty(f"ref_{n_}", tuple(v), parent=root, display="CIRCLE" if "slot" in n_ else "SPHERE", size=0.12))
    print("refs:", {k: tuple(round(c, 3) for c in v) for k, v in refs.items()})
    path = bake_and_export("env-fusion-machinery-v01", objs, [root] + empt, ao_dist=0.5, ao_strength=0.7, grime=0.12, rays=10)
    return dict(name="env-fusion-machinery-v01", path=path, cam=(0.35, -1.0, 0.16), fit=0.80, bias=(0, 0, 0.0), key=1500,
                compose=["env-operating-table-v01.glb"])


ASSETS = [("entrance", build_entrance), ("candles", build_candles), ("lamps", build_lamps),
          ("backdrop", build_backdrop), ("fusion", build_fusion)]


def main():
    t0 = time.time()
    for key, fn in ASSETS:
        if ONLY and key not in ONLY:
            continue
        t = time.time()
        spec = fn()
        print(f"  built {key} in {time.time() - t:.1f}s")
        verify_and_preview(spec)
    print(f"DONE in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
