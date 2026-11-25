"""build_lab.py - procedurally builds the BLENDER-LAB hero assets, exports GLB, re-imports, measures, renders previews.

    blender -b --factory-startup --python build_lab.py -- [--only table,jar,pedestal,shelf,lever] [--no-preview]

Output:  public/assets/models/lab/*.glb      docs/assets-preview/lab/*.png      scripts/blender/lab/out/*.json
Everything is deterministic (no manual steps).  Blender Z-up -> glTF Y-up; front of every asset = Blender -Y.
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
from lab_common import MB, xf, aim, catenary, smooth_path, add_empty, make_object, bake_colors, export_glb  # noqa: E402

D2R = math.pi / 180.0

# ------------------------------------------------------------------------------------------------ args
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ONLY = None
if "--only" in argv:
    ONLY = set(argv[argv.index("--only") + 1].split(","))
NO_PREVIEW = "--no-preview" in argv


# ------------------------------------------------------------------------------------------ shared bits

def rz(deg):
    return Matrix.Rotation(math.radians(deg), 4, "Z")


def rivet_line(mb, a, b, step, normal, r=0.014, mat="steel"):
    a, b = Vector(a), Vector(b)
    n = max(1, int(round((b - a).length / step)))
    for i in range(n + 1):
        mb.rivet(a.lerp(b, i / n), normal, r=r, mat=mat)


def gauge(mb, loc, r=0.07, mat_face="porcelain", needle_deg=35):
    """Round dial facing the front (-Y). loc = centre of the back of the bezel."""
    x, y, z = loc
    mb.cyl(r, 0.03, loc=(x, y - 0.015, z), rot=(90, 0, 0), mat="brass", segs=20, bevel=0.006)
    mb.cyl(r * 0.78, 0.012, loc=(x, y - 0.032, z), rot=(90, 0, 0), mat=mat_face, segs=20)
    # needle (candy) + ticks
    a = math.radians(needle_deg)
    mb.box((0.006, 0.006, r * 0.6), M=Matrix.Translation((x, y - 0.042, z)) @ Matrix.Rotation(a, 4, "Y") @
           Matrix.Translation((0, 0, r * 0.25)), mat="candy")
    for k in range(-3, 4):
        aa = math.radians(k * 24)
        mb.box((0.005, 0.004, r * 0.14), M=Matrix.Translation((x, y - 0.039, z)) @ Matrix.Rotation(aa, 4, "Y") @
               Matrix.Translation((0, 0, r * 0.62)), mat="rubber")
    mb.cyl(r * 0.12, 0.012, loc=(x, y - 0.046, z), rot=(90, 0, 0), mat="steel", segs=8)


def knob(mb, loc, r=0.03, mat="candy"):
    x, y, z = loc
    mb.cyl(r, 0.04, loc=(x, y - 0.02, z), rot=(90, 0, 0), mat=mat, segs=14, bevel=0.006)
    mb.box((0.006, 0.006, r * 1.3), loc=(x, y - 0.042, z + r * 0.35), mat="rubber")


def lever_arm(mb):
    """Lever in LOCAL space: hinge at origin, arm along +Z, hinge axis = Y, front = -Y."""
    mb.box((0.036, 0.026, 0.62), loc=(0, 0, 0.21), mat="steel", bevel=0.006, n=(1, 1, 4))
    mb.box((0.052, 0.012, 0.30), loc=(0, 0.0, 0.10), mat="gunmetal", bevel=0.004)       # doubler plate
    mb.cyl(0.060, 0.060, rot=(90, 0, 0), mat="brass", segs=22, bevel=0.010)                # hinge boss
    mb.cyl(0.024, 0.082, rot=(90, 0, 0), mat="steel", segs=8, bevel=0.004)                 # axle
    mb.cyl(0.034, 0.050, loc=(0, 0, 0.505), mat="brass", segs=14, bevel=0.007)             # collar
    mb.sphere(0.056, loc=(0, 0, 0.615), mat="candy", segs=18, rings=10, scale=(1.0, 1.0, 1.28))  # bakelite grip
    mb.cyl(0.020, 0.07, loc=(0, 0, 0.545), mat="candy", segs=10)
    mb.sphere(0.042, loc=(0, 0, -0.135), mat="brass", segs=12, rings=6)                    # counterweight


def lever_animation(obj, rest_deg=36.0, pull_deg=-36.0):
    """LeverPull: 0.8 s @30 fps (frames 0..24): small wind-up, hard throw, clunk overshoot, settle."""
    rest, pull = rest_deg * D2R, pull_deg * D2R
    keys = []
    for f in range(0, 25):
        t = f / 24.0
        if t < 0.20:          # wind-up: rests slightly back
            u = L.ease_in_out(t / 0.20)
            a = rest + (rest + 4 * D2R - rest) * u
        elif t < 0.62:        # throw
            u = L.ease_in_out((t - 0.20) / 0.42)
            a = (rest + 4 * D2R) + (pull - 3 * D2R - (rest + 4 * D2R)) * u
        else:                 # overshoot and settle onto the stop
            u = (t - 0.62) / 0.38
            a = (pull - 3 * D2R) + (3 * D2R) * L.ease_out_back(u, 2.2)
        keys.append((f, a))
    keys[0] = (0, rest)       # exact rest pose
    keys[-1] = (24, pull)     # exact pulled pose
    bpy.context.scene.render.fps = 30
    bpy.context.scene.frame_start, bpy.context.scene.frame_end = 0, 24
    obj.rotation_mode = "XYZ"
    return L.key_rotation(obj, 1, keys, "LeverPull")


def lever_panel(B, hx, hy, hz, y_front):
    """Tombstone-shaped switch panel carrying the quadrant rail, stops, ticks, hazard patch and rivets.
    Hinge (hx, hy, hz); plate front face at y_front (more negative = towards the camera); returns lamp positions."""
    W, ZB, R = 0.40, -0.36, 0.46
    amax = math.degrees(math.asin(W / R))
    arc = [(R * math.sin(math.radians(a)), R * math.cos(math.radians(a))) for a in [amax - 2 * amax * i / 14 for i in range(15)]]
    poly = [(hx + W, hz + ZB)] + [(hx + x, hz + z) for x, z in arc] + [(hx - W, hz + ZB)]
    B.prism(poly, 0.030, M=Matrix.Translation((0, y_front + 0.015, 0)) @ Matrix.Rotation(math.radians(90), 4, "X"),
            mat="enamel", bevel=0.010, seg=2)
    yf = y_front - 0.004
    rail = [(hx + 0.40 * math.sin(math.radians(a)), y_front - 0.012, hz + 0.40 * math.cos(math.radians(a))) for a in range(-46, 47, 7)]
    B.tube(rail, 0.010, sides=6, mat="brass")
    for a in (-46, 46):                                          # end stops
        B.box((0.05, 0.034, 0.075), M=Matrix.Translation((hx, y_front - 0.014, hz)) @ Matrix.Rotation(math.radians(a), 4, "Y") @
              Matrix.Translation((0, 0, 0.40)), mat="candy", bevel=0.006, seg=1)
    for a in (-30, -18, -6, 6, 18, 30):                          # ticks
        B.box((0.010, 0.006, 0.040), M=Matrix.Translation((hx, yf, hz)) @ Matrix.Rotation(math.radians(a), 4, "Y") @
              Matrix.Translation((0, 0, 0.33)), mat="rubber", seg=1)
    B.box((0.016, 0.006, 0.060), M=Matrix.Translation((hx, yf, hz + 0.33)), mat="candy", seg=1)   # centre mark
    for i in range(-3, 4):                                       # hazard patch under the hinge
        poly2 = [(-0.016, -0.026), (0.016, -0.026), (0.016 + 0.020, 0.026), (-0.016 + 0.020, 0.026)]
        B.prism(poly2, 0.008, loc=(hx + i * 0.044, y_front - 0.004, hz - 0.27), rot=(90, 0, 0), mat="candy" if i % 2 == 0 else "rubber", seg=1)
    for k in range(6):
        B.rivet((hx - 0.30 + 0.12 * k, y_front - 0.0, hz - 0.335), (0, -1, 0), r=0.011)
    for sx in (-1, 1):
        B.rivet((hx + sx * 0.355, y_front, hz + 0.02), (0, -1, 0), r=0.011)
    lamps = {}
    for key, sx, mat in (("live", -1, "ecto"), ("idle", 1, "candy_glow")):
        pos = (hx + sx * 0.27, y_front - 0.012, hz - 0.15)
        B.cyl(0.045, 0.020, loc=(pos[0], pos[1] + 0.004, pos[2]), rot=(90, 0, 0), mat="brass", segs=16, bevel=0.005)
        lamps[key] = pos
    return lamps


def bake_and_export(name, objs, extra, animations=False, ao_dist=0.5, ao_strength=0.7, grime=0.0, rays=14):
    bpy.context.scene.frame_set(0)
    bpy.context.view_layer.update()
    meshes = [o for o in objs if o.type == "MESH"]
    bake_colors(meshes, ao_dist=ao_dist, rays=rays, ao_strength=ao_strength, grime=grime)
    path = os.path.join(L.OUT_DIR, name + ".glb")
    size = export_glb(path, objs + extra, animations=animations)
    tris = sum(L.tri_count(o) for o in meshes)
    print(f"[{name}] exported {size/1024:.0f} KB  blender-tris={tris}  per-object: " +
          ", ".join(f"{o.name}={L.tri_count(o)}" for o in meshes))
    return path


# ============================================================================================== TABLE

def build_table():
    L.reset_scene()
    root = add_empty("OperatingTable", (0, 0, 0), display="ARROWS", size=0.35)
    objs = []

    # ------------------------------------------------------------------ constants (Blender Z-up metres)
    PL = 0.10                       # plinth top
    SLAB_TOP = 1.00
    DAIS_X = 0.68
    DAIS_TOP = 1.112
    TOWER = {"A": (-1.45, 0.78, +1), "B": (1.45, 0.78, -1)}        # x, y, inward sign
    GEN = (-1.88, -0.40)
    COL = (1.92, -0.40)
    PLATE_Y = -0.575
    HINGE = Vector((COL[0], PLATE_Y - 0.035, 0.60))
    SEAM = Vector((0, 0, 1.50))
    BEAM_Z = 2.52
    LZ0 = 2.12                      # lamp rim height
    LAMP_C = Vector((0, 0.05, 0))

    B = MB("table_base")

    # ------------------------------------------------------------------ plinth
    B.box((3.90, 2.00, PL), loc=(0, 0, PL / 2), mat="gunmetal", bevel=0.022, n=(10, 5, 1))
    for sy in (-1, 1):
        B.box((3.58, 0.030, 0.012), loc=(0, sy * 0.86, PL + 0.004), mat="ecto", bevel=0.003, seg=1)
    for sx in (-1, 1):
        B.box((0.030, 1.72, 0.012), loc=(sx * 1.79, 0, PL + 0.004), mat="ecto", bevel=0.003, seg=1)
    for sx in (-1, 1):
        for sy in (-1, 1):
            B.box((0.22, 0.22, 0.030), loc=(sx * 1.84, sy * 0.90, PL + 0.012), mat="candy", bevel=0.008, seg=1)
            B.rivet((sx * 1.84, sy * 0.90, PL + 0.027), r=0.020, mat="steel")
    # hazard stripes on the front lip of the plinth (parallelogram prisms, rot so extrusion runs along Y)
    for i in range(-12, 13):
        if i % 2:
            continue
        cx = i * 0.150
        poly = [(-0.045, -0.034), (0.045, -0.034), (0.045 + 0.035, 0.034), (-0.045 + 0.035, 0.034)]
        B.prism(poly, 0.010, loc=(cx, -1.003, PL / 2), rot=(90, 0, 0), mat="candy", bevel=0.002)

    # ------------------------------------------------------------------ table: slab, lips, apron, legs
    B.box((2.70, 1.10, 0.10), loc=(0, 0, 0.95), mat="enamel", bevel=0.020, n=(14, 6, 1))
    # raised gunmetal lip (front lip has a gap at x=0 for the drain)
    for sx in (-1, 1):
        B.box((1.30, 0.060, 0.045), loc=(sx * 0.72, -0.52, SLAB_TOP + 0.0225), mat="gunmetal", bevel=0.008)
    B.box((2.70, 0.060, 0.045), loc=(0, 0.52, SLAB_TOP + 0.0225), mat="gunmetal", bevel=0.008, n=(6, 1, 1))
    for sx in (-1, 1):
        B.box((0.060, 1.10, 0.045), loc=(sx * 1.32, 0, SLAB_TOP + 0.0225), mat="gunmetal", bevel=0.008, n=(1, 5, 1))
    for sx in (-1, 1):                       # corner bolts
        for sy in (-1, 1):
            B.cyl(0.032, 0.020, loc=(sx * 1.32, sy * 0.52, SLAB_TOP + 0.055), mat="brass", segs=6, bevel=0.004, seg=1)
    rivet_line(B, (-1.19, 0.52, SLAB_TOP + 0.0455), (1.19, 0.52, SLAB_TOP + 0.0455), 0.17, (0, 0, 1), r=0.011)
    rivet_line(B, (-1.19, -0.52, SLAB_TOP + 0.0455), (-0.16, -0.52, SLAB_TOP + 0.0455), 0.17, (0, 0, 1), r=0.011)
    rivet_line(B, (0.16, -0.52, SLAB_TOP + 0.0455), (1.19, -0.52, SLAB_TOP + 0.0455), 0.17, (0, 0, 1), r=0.011)
    # blood channel: dark groove between the specimen platforms + out through the drain
    B.box((0.78, 0.050, 0.010), loc=(0, 0, SLAB_TOP + 0.003), mat="rubber", bevel=0.003, seg=1)
    B.box((0.050, 0.50, 0.010), loc=(0, -0.28, SLAB_TOP + 0.003), mat="rubber", bevel=0.003, seg=1)
    B.box((0.16, 0.040, 0.026), loc=(0, -0.54, SLAB_TOP + 0.004), mat="steel", bevel=0.005, seg=1)      # drain gutter
    B.box((0.13, 0.16, 0.018), loc=(0, -0.64, SLAB_TOP - 0.035), rot=(-16, 0, 0), mat="steel", bevel=0.005, seg=1)  # spout
    # stitched seam mark: ectoplasm dashes between the platforms (the fusion happens above this)
    for i in range(-4, 5):
        B.box((0.034, 0.010, 0.006), loc=(i * 0.058, 0.115, SLAB_TOP + 0.004), rot=(0, 0, 90 if i % 2 else 0), mat="ecto", seg=1)
        B.box((0.034, 0.010, 0.006), loc=(i * 0.058, -0.115, SLAB_TOP + 0.004), rot=(0, 0, 0 if i % 2 else 90), mat="ecto", seg=1)
    # apron + underside
    B.box((2.56, 0.96, 0.16), loc=(0, 0, 0.82), mat="gunmetal", bevel=0.014, n=(8, 3, 1))
    B.box((2.30, 0.012, 0.035), loc=(0, -0.486, 0.79), mat="ecto", bevel=0.003, seg=1)             # glow strip on apron
    B.box((0.30, 0.012, 0.10), loc=(-0.95, -0.486, 0.84), mat="candy", bevel=0.004, seg=1)          # warning plate
    B.box((0.30, 0.012, 0.10), loc=(0.95, -0.486, 0.84), mat="candy", bevel=0.004, seg=1)
    for sx in (-1, 1):
        rivet_line(B, (sx * 0.95 - 0.12, -0.496, 0.875), (sx * 0.95 + 0.12, -0.496, 0.875), 0.08, (0, -1, 0), r=0.008)
    rivet_line(B, (-1.22, -0.48, 0.865), (1.22, -0.48, 0.865), 0.22, (0, -1, 0), r=0.011)
    # trestle end frames: two posts, end panel, foot beam
    for sx in (-1, 1):
        X = sx * 1.16
        B.box((0.24, 1.06, 0.10), loc=(X, 0, PL + 0.05), mat="gunmetal", bevel=0.016, n=(1, 4, 1))   # foot beam
        for sy in (-1, 1):
            B.box((0.15, 0.15, 0.54), loc=(X, sy * 0.40, 0.47), mat="gunmetal", bevel=0.012, taper=(1.12, 1.12), n=(1, 1, 3))
            B.box((0.19, 0.19, 0.06), loc=(X, sy * 0.40, 0.23), mat="steel", bevel=0.010)            # boot
        B.box((0.05, 0.66, 0.36), loc=(X, 0, 0.50), mat="steel", bevel=0.010, n=(1, 3, 2))             # end panel
        for sy in (-1, 1):
            for k in range(4):
                B.rivet((X + sx * 0.026, sy * (0.10 + 0.075 * k), 0.38), (sx, 0, 0), r=0.012)
                B.rivet((X + sx * 0.026, sy * (0.10 + 0.075 * k), 0.62), (sx, 0, 0), r=0.012)
        # gusset plates (front/back) tying the posts to the apron, visible from the front
        for sy in (-1, 1):
            x0 = X - sx * 0.075
            poly = [(x0, 0.74), (x0 - sx * 0.24, 0.74), (x0, 0.50)]
            Mg = Matrix.Translation((0, sy * 0.497, 0)) @ Matrix.Rotation(math.radians(90), 4, "X")
            B.prism(poly, 0.028, M=Mg, mat="steel", bevel=0.004, seg=1)
    # stretcher + under-table coil drum
    B.box((2.32, 0.10, 0.10), loc=(0, 0, 0.30), mat="gunmetal", bevel=0.012, n=(6, 1, 1))
    B.cyl(0.155, 1.46, loc=(0, 0, 0.58), rot=(0, 90, 0), mat="gunmetal", segs=24, bevel=0.012)
    for xx in (-0.62, -0.38, 0.38, 0.62):
        B.cyl(0.170, 0.050, loc=(xx, 0, 0.58), rot=(0, 90, 0), mat="brass", segs=24, bevel=0.008)
    B.cyl(0.162, 0.055, loc=(0, 0, 0.58), rot=(0, 90, 0), mat="ecto", segs=24)
    for xx in (-0.74, 0.74):
        B.cyl(0.115, 0.07, loc=(xx, 0, 0.58), rot=(0, 90, 0), mat="steel", segs=16, bevel=0.01)
    for sx in (-1, 1):
        B.box((0.10, 0.10, 0.20), loc=(sx * 0.40, 0, 0.72), mat="steel", bevel=0.008)               # hanger to apron

    # bucket under the drain, with glowing ectoplasm
    bp = [(0, 0.10), (0.110, 0.10), (0.150, 0.34), (0.164, 0.345), (0.164, 0.35), (0.136, 0.35), (0.100, 0.13), (0, 0.13)]
    B.lathe(bp, segs=22, loc=(0, -0.70, 0), mat="steel", cap=False)
    B.cyl(0.140, 0.008, loc=(0, -0.70, 0.318), mat="ecto", segs=22)
    B.lathe([(0.164, 0.34), (0.168, 0.34), (0.168, 0.352), (0.164, 0.352)], segs=22, loc=(0, -0.70, 0), mat="brass", loop=True)

    # specimen platforms (daises)
    for sx in (-1, 1):
        cx = sx * DAIS_X
        B.lathe([(0.385, SLAB_TOP), (0.385, SLAB_TOP + 0.040), (0.352, SLAB_TOP + 0.064), (0.335, SLAB_TOP + 0.064)],
                segs=32, loc=(cx, 0, 0), mat="gunmetal", bevel=0.007)
        B.lathe([(0.325, SLAB_TOP + 0.060), (0.325, SLAB_TOP + 0.098), (0.30, SLAB_TOP + 0.108)],
                segs=32, loc=(cx, 0, 0), mat="rubber", bevel=0.004, seg=1)
        B.lathe([(0.262, DAIS_TOP - 0.006), (0.292, DAIS_TOP - 0.006), (0.292, DAIS_TOP + 0.001), (0.262, DAIS_TOP + 0.001)],
                segs=40, loc=(cx, 0, 0), mat="ecto", loop=True)
        for k in range(8):                 # rivets around the base
            a = math.radians(22.5 + 45 * k)
            B.rivet((cx + 0.362 * math.cos(a), 0.362 * math.sin(a), SLAB_TOP + 0.052), (0, 0, 1), r=0.012)

    # ------------------------------------------------------------------ gantry (crossbeam + lamp boom)
    ty0 = TOWER["A"][1]
    B.box((3.05, 0.130, 0.130), loc=(0, ty0, BEAM_Z), mat="gunmetal", bevel=0.014, n=(12, 1, 1))
    B.box((0.30, 0.20, 0.20), loc=(0, ty0, BEAM_Z + 0.02), mat="steel", bevel=0.012)
    B.box((2.70, 0.012, 0.022), loc=(0, ty0 - 0.068, BEAM_Z - 0.036), mat="ecto", bevel=0.003, seg=1)       # glow line along the beam
    rivet_line(B, (-1.30, ty0 - 0.066, BEAM_Z + 0.025), (1.30, ty0 - 0.066, BEAM_Z + 0.025), 0.20, (0, -1, 0), r=0.011)
    boom = smooth_path([(0, 0.78, BEAM_Z - 0.05), (0, 0.55, BEAM_Z - 0.02), (0, 0.28, BEAM_Z - 0.005), (0, 0.05, BEAM_Z - 0.015)], per_seg=5)
    B.tube(boom, 0.034, sides=10, mat="gunmetal")

    # ------------------------------------------------------------------ control column + lever station (front right)
    cx, cy = COL
    B.box((0.84, 0.54, 0.10), loc=(cx, cy, PL + 0.05), mat="gunmetal", bevel=0.016, n=(3, 2, 1))
    B.box((0.64, 0.30, 0.74), loc=(cx, cy, 0.57), mat="gunmetal", bevel=0.016, taper=(0.9, 0.9), n=(2, 1, 3))
    B.box((0.74, 0.40, 0.06), loc=(cx, cy, 0.97), mat="steel", bevel=0.012)
    B.cyl(0.026, 0.080, loc=(cx, HINGE.y + 0.045, HINGE.z), rot=(90, 0, 0), mat="steel", segs=8)       # hinge post
    lamps = lever_panel(B, cx, HINGE.y, HINGE.z, PLATE_Y)

    # ------------------------------------------------------------------ generator (front left)
    gx, gy = GEN
    B.box((0.70, 0.62, 0.10), loc=(gx, gy, PL + 0.05), mat="gunmetal", bevel=0.016, n=(2, 2, 1))
    B.cyl(0.250, 0.06, loc=(gx, gy + 0.04, 0.23), mat="brass", segs=24, bevel=0.010)
    B.cyl(0.250, 0.06, loc=(gx, gy + 0.04, 1.00), mat="brass", segs=24, bevel=0.010)
    B.sphere(0.19, loc=(gx, gy + 0.04, 1.03), mat="brass", segs=24, rings=6, half=True)
    for k in range(3):
        a = math.radians(90 + 120 * k + 60)
        B.box((0.032, 0.032, 0.80), loc=(gx + 0.245 * math.cos(a), gy + 0.04 + 0.245 * math.sin(a), 0.62),
              rot=(0, 0, math.degrees(a)), mat="steel", bevel=0.006, n=(1, 1, 3))
    B.cyl(0.020, 0.34, loc=(gx, gy + 0.04, 1.35), mat="steel", segs=10)
    B.sphere(0.055, loc=(gx, gy + 0.04, 1.54), mat="ecto", segs=14, rings=8)
    B.box((0.40, 0.08, 0.20), loc=(gx, gy - 0.25, 0.26), mat="steel", bevel=0.010, taper=(1.0, 1.0))
    gauge(B, (gx - 0.10, gy - 0.30, 0.27), r=0.062, needle_deg=-25)
    knob(B, (gx + 0.08, gy - 0.30, 0.30))
    knob(B, (gx + 0.16, gy - 0.30, 0.22), mat="ecto")
    # bubbles in the tank (ectoplasm)
    for i, (dx, dy, dz, rr) in enumerate([(0.06, 0.03, 0.40, 0.020), (-0.08, 0.00, 0.58, 0.016), (0.02, -0.07, 0.72, 0.024),
                                           (-0.04, 0.08, 0.86, 0.015), (0.09, -0.02, 0.50, 0.012), (-0.10, -0.05, 0.38, 0.018)]):
        B.sphere(rr, loc=(gx + dx, gy + 0.04 + dy, dz), mat="ecto", segs=8, rings=5)
    # (tank liquid + glass in separate slots of same object -> same mesh)
    B.cyl(0.190, 0.64, loc=(gx, gy + 0.04, 0.60), mat="violet_liquid", segs=24)
    B.cyl(0.225, 0.74, loc=(gx, gy + 0.04, 0.62), mat="violet_glass", segs=28)

    # ------------------------------------------------------------------ cables (rubber)
    def cable(pts, r=0.024, sides=6):
        B.tube(smooth_path(pts, per_seg=5), r, sides=sides, mat="rubber")

    ta, tb = TOWER["A"], TOWER["B"]
    cable([(ta[0] - 0.22, ta[1] - 0.08, 0.15), (-1.66, 0.46, 0.125), (-1.52, 0.10, 0.13), (-1.74, -0.22, 0.125),
           (gx + 0.06, gy + 0.20, 0.15), (gx + 0.10, gy + 0.18, 0.26)], 0.026)
    cable([(tb[0] + 0.22, tb[1] - 0.08, 0.15), (1.70, 0.48, 0.125), (1.56, 0.12, 0.13), (1.62, -0.18, 0.125),
           (cx - 0.12, cy + 0.26, 0.15), (cx - 0.12, cy + 0.22, 0.28)], 0.026)
    B.tube(smooth_path(catenary((gx + 0.30, gy + 0.05, 0.48), (-0.80, -0.02, 0.58), 0.34, n=10), 3), 0.022, sides=6, mat="rubber")
    B.tube(smooth_path(catenary((cx - 0.26, cy + 0.04, 0.60), (0.80, -0.02, 0.58), 0.38, n=10), 3), 0.022, sides=6, mat="rubber")
    B.tube(smooth_path(catenary((0.20, TOWER["A"][1], BEAM_Z - 0.07), (0.08, 0.10, LZ0 + 0.35), 0.20, n=8), 3), 0.014, sides=5, mat="rubber")
    B.tube(smooth_path(catenary((-0.30, 0.30, 0.50), (-0.55, 0.45, 0.14), 0.05, n=8), 3), 0.020, sides=6, mat="rubber")  # drooping loop

    base = make_object(B, "table_base", parent=root)
    objs.append(base)

    # ------------------------------------------------------------------ straps (leather) + buckles
    S = MB("straps")
    for sx in (-1, 1):
        for off in (1.115, 1.245):
            x = sx * off
            ctrl = [(-0.615, 0.78), (-0.600, 0.90), (-0.575, 1.010), (-0.530, 1.058), (-0.470, 1.022), (-0.40, 1.012),
                    (0.40, 1.012), (0.470, 1.022), (0.530, 1.058), (0.575, 1.010), (0.600, 0.92), (0.598, 0.84)]
            pts = smooth_path([(x, y, z) for y, z in ctrl], per_seg=3)
            S.ribbon(pts, (1, 0, 0), 0.085, 0.014, mat="leather")
            # buckle on the front drop
            by, bz = -0.597, 0.905
            S.box((0.108, 0.010, 0.014), loc=(x, by - 0.012, bz + 0.036), mat="brass", bevel=0.003, seg=1)
            S.box((0.108, 0.010, 0.014), loc=(x, by - 0.012, bz - 0.036), mat="brass", bevel=0.003, seg=1)
            for ex in (-0.047, 0.047):
                S.box((0.014, 0.010, 0.086), loc=(x + ex, by - 0.012, bz), mat="brass", bevel=0.003, seg=1)
            S.box((0.008, 0.012, 0.070), loc=(x, by - 0.013, bz), mat="brass", bevel=0.002, seg=1)
    straps = make_object(S, "straps", parent=root)
    objs.append(straps)

    # ------------------------------------------------------------------ clamps (origin = slot centre, one object per platform)
    clamps = {}
    for key, sx in (("A", -1), ("B", 1)):
        C = MB(f"clamps_{key}")
        centre = Vector((sx * DAIS_X, 0, DAIS_TOP))
        for k in range(4):
            phi = 45 + 90 * k
            Mc = Matrix.Translation(centre) @ rz(phi)

            def part(size, loc, mat, bevel, rot=(0, 0, 0), _Mc=Mc):
                C.box(size, M=_Mc @ xf(loc, rot), mat=mat, bevel=bevel, seg=1)

            part((0.11, 0.095, 0.065), (0.425, 0, -0.082), "steel", 0.008)         # base block on the slab
            part((0.050, 0.070, 0.150), (0.425, 0, -0.005), "gunmetal", 0.007)      # upright
            part((0.175, 0.055, 0.040), (0.345, 0, 0.060), "gunmetal", 0.007, rot=(0, 10, 0))  # claw arm, slightly drooped
            C.cyl(0.032, 0.030, M=Mc @ xf((0.272, 0, 0.040)), mat="rubber", segs=12, bevel=0.005, seg=1)   # pad
            C.cyl(0.016, 0.010, M=Mc @ xf((0.425, 0.0, -0.048), (90, 0, 0)), mat="brass", segs=8)
        clamps[key] = make_object(C, f"clamps_{key}", parent=root, pivot=tuple(centre))
        objs.append(clamps[key])

    # ------------------------------------------------------------------ towers
    tips = {}
    for key in ("A", "B"):
        tx, ty, s = TOWER[key]
        T = MB(f"tower_{key}")
        # base
        T.lathe([(0.38, PL), (0.38, PL + 0.09), (0.32, PL + 0.15), (0.25, PL + 0.17)], segs=8, loc=(tx, ty, 0), phase=math.radians(22.5),
                mat="gunmetal", bevel=0.012)
        for k in range(6):
            a = math.radians(60 * k + 30)
            T.rivet((tx + 0.19 * math.cos(a), ty + 0.19 * math.sin(a), PL + 0.17), (0, 0, 1), r=0.014)
        T.lathe([(0.255, PL + 0.172), (0.295, PL + 0.172), (0.295, PL + 0.182), (0.255, PL + 0.182)], segs=28, loc=(tx, ty, 0), mat="ecto", loop=True)
        # lower column + brass bands + glow strip
        T.lathe([(0.205, PL + 0.17), (0.195, 0.42), (0.165, 0.84)], segs=18, loc=(tx, ty, 0), mat="gunmetal", bevel=0.006)
        for zz in (0.34, 0.56, 0.80):
            T.cyl(0.215 - (zz - 0.34) * 0.07, 0.05, loc=(tx, ty, zz), mat="brass", segs=18, bevel=0.008)
        T.box((0.026, 0.014, 0.18), loc=(tx, ty - 0.192, 0.45), mat="ecto", seg=1)
        # insulator stack over a rod
        T.cyl(0.062, 0.58, loc=(tx, ty, 1.15), mat="steel", segs=10)
        for k in range(6):
            T.cyl(0.19 if k % 2 == 0 else 0.15, 0.052, loc=(tx, ty, 0.90 + 0.085 * k), mat="porcelain", segs=18, bevel=0.014, seg=1)
        # coil
        T.cyl(0.175, 0.06, loc=(tx, ty, 1.40), mat="brass", segs=20, bevel=0.010, seg=1)
        T.cyl(0.108, 0.50, loc=(tx, ty, 1.68), mat="rubber", segs=14)
        T.helix((tx, ty), 0.132, 1.46, 1.90, 6, 0.021, mat="copper", sides=5, per_turn=16)
        T.cyl(0.175, 0.06, loc=(tx, ty, 1.96), mat="brass", segs=20, bevel=0.010, seg=1)
        # neck + discs + beam clamp + collar + orb
        T.cyl(0.066, 0.61, loc=(tx, ty, 2.295), mat="steel", segs=10)
        for zz in (2.03, 2.39):
            T.cyl(0.125, 0.04, loc=(tx, ty, zz), mat="porcelain", segs=16, bevel=0.012, seg=1)
        T.box((0.26, 0.22, 0.22), loc=(tx, ty, BEAM_Z), mat="steel", bevel=0.014, seg=1)
        T.cyl(0.105, 0.07, loc=(tx, ty, BEAM_Z + 0.14), mat="brass", segs=16, bevel=0.008, seg=1)
        T.cyl(0.100, 0.05, loc=(tx, ty, BEAM_Z + 0.20), mat="brass", segs=14, bevel=0.008, seg=1)
        T.sphere(0.150, loc=(tx, ty, BEAM_Z + 0.35), mat="violet_glass", segs=20, rings=12)
        T.sphere(0.066, loc=(tx, ty, BEAM_Z + 0.35), mat="ecto", segs=10, rings=6)
        # electrode arm curving inwards and down, ending in a ball + spike aimed at the seam focus
        arm = smooth_path([(tx + s * 0.07, ty, 2.12), (tx + s * 0.30, ty - 0.03, 2.25), (tx + s * 0.62, ty - 0.24, 2.30),
                           (tx + s * 0.84, ty - 0.50, 2.16), (tx + s * 0.86, ty - 0.56, 2.03)], per_seg=6)
        T.tube(arm, 0.042, sides=10, mat="brass", radius_fn=lambda t: 1.0 - 0.18 * t)
        bc = Vector(arm[-1])
        T.cyl(0.062, 0.05, M=aim(arm[-7], arm[-1]) @ xf((0, 0, 0.0)), mat="gunmetal", segs=12, bevel=0.008, seg=1)
        T.sphere(0.088, loc=tuple(bc), mat="brass", segs=16, rings=9)
        d = (SEAM - bc).normalized()
        sp0 = bc + d * 0.07
        T.lathe([(0.036, 0.0), (0.014, 0.17), (0.0, 0.21)], segs=10, M=aim(sp0, sp0 + d), mat="steel", cap=True)
        tips[key] = sp0 + d * 0.21
        tower = make_object(T, f"tower_{key}", parent=root, pivot=(tx, ty, 0))
        objs.append(tower)

    # ------------------------------------------------------------------ lamp (pivot = hanging point)
    LP = MB("lamp")
    lx, ly = LAMP_C.x, LAMP_C.y
    z0 = LZ0
    shell = [(0.43, z0), (0.437, z0 + 0.02), (0.405, z0 + 0.095), (0.335, z0 + 0.17), (0.225, z0 + 0.225), (0.10, z0 + 0.252), (0.0, z0 + 0.26)]
    LP.lathe(shell, segs=32, loc=(lx, ly, 0), mat="gunmetal", cap=False, recalc=False)
    refl = [(0.0, z0 + 0.226), (0.10, z0 + 0.220), (0.21, z0 + 0.200), (0.32, z0 + 0.148), (0.395, z0 + 0.080), (0.415, z0 + 0.008)]
    LP.lathe(refl, segs=32, loc=(lx, ly, 0), mat="enamel", cap=False, recalc=False)
    LP.lathe([(0.405, z0 + 0.002), (0.445, z0 + 0.002), (0.445, z0 + 0.026), (0.405, z0 + 0.026)], segs=32, loc=(lx, ly, 0), mat="brass", loop=True, bevel=0.005, seg=1)
    LP.cyl(0.19, 0.020, loc=(lx, ly, z0 + 0.180), mat="bulb", segs=24)
    LP.lathe([(0.235, z0 + 0.175), (0.285, z0 + 0.175), (0.285, z0 + 0.185), (0.235, z0 + 0.185)], segs=32, loc=(lx, ly, 0), mat="ecto", loop=True)
    LP.cyl(0.085, 0.05, loc=(lx, ly, z0 + 0.285), mat="brass", segs=16, bevel=0.008, seg=1)
    LP.cyl(0.030, 0.10, loc=(lx, ly, z0 + 0.335), mat="gunmetal", segs=10)
    for sx in (-1, 1):                                          # side grips
        LP.box((0.035, 0.12, 0.035), loc=(sx * 0.445, ly, z0 + 0.05), mat="steel", bevel=0.007, seg=1)
    lamp = make_object(LP, "lamp", parent=root, pivot=(lx, ly, z0 + 0.385))
    objs.append(lamp)

    # ------------------------------------------------------------------ lever station: lever, indicator lamps
    LV = MB("lever")
    lever_arm(LV)
    lever = make_object(LV, "lever", parent=root)
    lever.location = HINGE
    lever.rotation_euler = (0, 36 * D2R, 0)
    objs.append(lever)
    ind = {}
    for key, mat in (("live", "ecto"), ("idle", "candy_glow")):
        I = MB(f"indicator_{key}")
        I.sphere(0.034, loc=(0, 0, 0), mat=mat, segs=14, rings=7, half=True, rot=(90, 0, 0))
        ind[key] = make_object(I, f"indicator_{key}", parent=root)
        ind[key].location = lamps[key]
        objs.append(ind[key])
    lever_animation(lever, 36.0, -36.0)

    # ------------------------------------------------------------------ empties (all children of the root)
    dtop = DAIS_TOP
    empties = [
        add_empty("slot_A", (-DAIS_X, 0, dtop), parent=root, display="CIRCLE", size=0.3),
        add_empty("slot_B", (DAIS_X, 0, dtop), parent=root, display="CIRCLE", size=0.3),
        add_empty("bolt_A", tuple(tips["A"]), parent=root, display="SPHERE", size=0.06),
        add_empty("bolt_B", tuple(tips["B"]), parent=root, display="SPHERE", size=0.06),
        add_empty("seam_focus", tuple(SEAM), parent=root, display="SPHERE", size=0.1),
        add_empty("lamp_light", (lx, ly, LZ0 + 0.18), parent=root, display="PLAIN_AXES", size=0.15),
        add_empty("lever_hinge", tuple(HINGE), parent=root, display="ARROWS", size=0.1),
    ]
    print("tips:", {k: tuple(round(c, 3) for c in v) for k, v in tips.items()})
    path = bake_and_export("env-operating-table-v01", objs, [root] + empties, animations=True, ao_dist=0.6, ao_strength=0.72, grime=0.18, rays=12)
    return dict(name="env-operating-table-v01", path=path, cam=(0.40, -1.0, 0.26), fit=0.80, bias=(0, 0, 0.0), key=900,
                views=[("front", (0.0, -1.0, 0.14), 0.62, (0, 0, 0.1), (768, 432)), ("closeup", (0.45, -1.0, 0.55), 0.38, (0.2, 0, -0.45), (768, 432)),
                       ("mobile", (0.25, -1.0, 0.22), 0.80, (0, 0, 0.0), (320, 180)),
                       ("lamp-below", (0.15, -1.0, -0.30), 0.34, (0, 0, 0.62), (768, 432)),
                       ("lever-pulled", (0.30, -1.0, 0.25), 0.36, (1.7, -0.3, -0.7), (768, 432), 24)])


# ================================================================================================ JAR

def build_jar():
    L.reset_scene()
    root = add_empty("SpecimenJar", (0, 0, 0), display="ARROWS", size=0.2)
    B = MB("jar")
    # base
    B.lathe([(0.34, 0.0), (0.34, 0.045), (0.31, 0.065), (0.285, 0.065)], segs=32, mat="gunmetal", bevel=0.008)
    B.lathe([(0.275, 0.060), (0.275, 0.092), (0.262, 0.105)], segs=32, mat="brass", bevel=0.005, seg=1)
    B.lathe([(0.250, 0.098), (0.272, 0.098), (0.272, 0.104), (0.250, 0.104)], segs=40, mat="ecto", loop=True)
    for k in range(3):
        a = math.radians(30 + 120 * k)
        B.cyl(0.045, 0.030, loc=(0.30 * math.cos(a), 0.30 * math.sin(a), 0.015), mat="steel", segs=10, bevel=0.006)
    for k in range(6):
        a = math.radians(60 * k)
        B.rivet((0.31 * math.cos(a), 0.31 * math.sin(a), 0.045), (0, 0, 1), r=0.014)
    # glass + liquid + bubbles
    B.lathe([(0.0, 0.104), (0.225, 0.110), (0.240, 0.135), (0.240, 0.745), (0.225, 0.775), (0.0, 0.780)], segs=36, mat="glass")
    B.lathe([(0.0, 0.130), (0.205, 0.135), (0.212, 0.150), (0.212, 0.660), (0.0, 0.664)], segs=36, mat="violet_liquid")
    for dx, dy, dz, rr in [(0.05, 0.02, 0.22, 0.020), (-0.07, 0.04, 0.34, 0.015), (0.03, -0.08, 0.46, 0.024),
                           (-0.05, -0.04, 0.58, 0.014), (0.09, 0.05, 0.40, 0.012), (-0.02, 0.09, 0.55, 0.018),
                           (0.10, -0.03, 0.28, 0.011), (-0.10, 0.00, 0.20, 0.016)]:
        B.sphere(rr, loc=(dx, dy, dz), mat="ecto", segs=8, rings=5)
    # lid, bolts, ring handle
    B.lathe([(0.265, 0.762), (0.265, 0.800), (0.245, 0.835), (0.150, 0.858), (0.105, 0.880)], segs=36, mat="brass", bevel=0.008)
    B.cyl(0.255, 0.018, loc=(0, 0, 0.768), mat="steel", segs=36, bevel=0.005, seg=1)
    for k in range(8):
        a = math.radians(45 * k + 22.5)
        B.rivet((0.20 * math.cos(a), 0.20 * math.sin(a), 0.846), (0, 0, 1), r=0.017, mat="steel", segs=6)
    ring = [(0.075 * math.cos(math.radians(t)), 0.0, 0.955 + 0.075 * math.sin(math.radians(t))) for t in range(-90, 271, 20)]
    B.tube(ring + [ring[0]], 0.014, sides=8, mat="steel", caps=False)
    B.cyl(0.025, 0.02, loc=(0, 0, 0.885), mat="steel", segs=10)
    # tension rods + brass collars
    for k in range(4):
        a = math.radians(45 + 90 * k)
        B.cyl(0.011, 0.69, loc=(0.262 * math.cos(a), 0.262 * math.sin(a), 0.42), mat="steel", segs=8)
        B.cyl(0.020, 0.03, loc=(0.262 * math.cos(a), 0.262 * math.sin(a), 0.125), mat="brass", segs=8, bevel=0.004, seg=1)
        B.cyl(0.020, 0.03, loc=(0.262 * math.cos(a), 0.262 * math.sin(a), 0.765), mat="brass", segs=8, bevel=0.004, seg=1)
    # label tag (front = -Y) with hazard header and text bars
    B.box((0.16, 0.012, 0.115), loc=(0, -0.246, 0.43), mat="enamel", bevel=0.004, seg=1)
    B.box((0.16, 0.014, 0.030), loc=(0, -0.2475, 0.4625), mat="candy", bevel=0.003, seg=1)
    for i, w in enumerate((0.11, 0.09, 0.10)):
        B.box((w, 0.014, 0.010), loc=(-0.02 + (w - 0.11) / 2, -0.2475, 0.425 - 0.022 * i), mat="rubber", seg=1)
    B.cyl(0.010, 0.016, loc=(-0.06, -0.251, 0.478), rot=(90, 0, 0), mat="brass", segs=8)
    # side tap
    tap = smooth_path([(0.255, 0.0, 0.80), (0.36, 0.0, 0.82), (0.40, 0.0, 0.72), (0.40, 0.0, 0.62)], per_seg=6)
    B.tube(tap, 0.022, sides=10, mat="brass")
    B.cyl(0.034, 0.05, loc=(0.40, 0.0, 0.60), mat="steel", segs=12, bevel=0.006)
    B.cyl(0.026, 0.07, loc=(0.40, 0.0, 0.69), mat="candy", segs=10, bevel=0.005)
    jar = make_object(B, "jar", parent=root)
    empties = [add_empty("slot_specimen", (0, 0, 0.42), parent=root, display="CIRCLE", size=0.2)]
    path = bake_and_export("prop-specimen-jar-v01", [jar], [root] + empties, ao_dist=0.25, ao_strength=0.6, grime=0.1, rays=14)
    return dict(name="prop-specimen-jar-v01", path=path, cam=(0.5, -1.0, 0.28), fit=1.0, bias=(0, 0, 0), key=700)


# ========================================================================================== PEDESTAL

def build_pedestal():
    L.reset_scene()
    root = add_empty("RitualPedestal", (0, 0, 0), display="ARROWS", size=0.3)
    B = MB("pedestal")
    # tier 1: octagonal plinth
    B.lathe([(0.82, 0.0), (0.82, 0.075), (0.77, 0.115), (0.70, 0.115)], segs=8, phase=math.radians(22.5), mat="gunmetal", bevel=0.012)
    B.lathe([(0.55, 0.112), (0.62, 0.112), (0.62, 0.121), (0.55, 0.121)], segs=48, mat="ecto", loop=True)
    for k in range(8):                                     # rune plates on the octagon flats
        B.box((0.014, 0.12, 0.045), M=rz(45 * k) @ xf((0.762, 0, 0.04)), mat="ecto", bevel=0.003, seg=1)
    # tier 2: bone stone drum with grooves
    B.lathe([(0.56, 0.115), (0.56, 0.235), (0.52, 0.260), (0.47, 0.260)], segs=32, mat="enamel", bevel=0.010)
    for k in range(4):
        a = 90 * k
        B.cyl(0.026, 0.14, M=rz(a) @ xf((0.575, 0, 0.19)), mat="brass", segs=8, bevel=0.003, seg=1)
    # tier 3: waisted column with brass bands
    B.lathe([(0.42, 0.255), (0.34, 0.300), (0.27, 0.380), (0.25, 0.440), (0.28, 0.520), (0.37, 0.575), (0.42, 0.590)],
            segs=32, mat="gunmetal", bevel=0.006)
    for zz, rr in ((0.31, 0.335), (0.44, 0.257), (0.55, 0.33)):
        B.lathe([(rr, zz - 0.022), (rr + 0.022, zz - 0.022), (rr + 0.022, zz + 0.022), (rr, zz + 0.022)], segs=32, mat="brass", loop=True, bevel=0.005, seg=1)
    # top plate + ritual ring
    B.cyl(0.45, 0.045, loc=(0, 0, 0.610), mat="enamel", segs=40, bevel=0.010)
    B.lathe([(0.30, 0.629), (0.35, 0.629), (0.35, 0.636), (0.30, 0.636)], segs=48, mat="ecto", loop=True)
    # claw prongs (curved brass tubes)
    for k in range(6):
        a = math.radians(60 * k)
        ca, sa = math.cos(a), math.sin(a)
        path = smooth_path([(0.40 * ca, 0.40 * sa, 0.625), (0.43 * ca, 0.43 * sa, 0.72), (0.38 * ca, 0.38 * sa, 0.84),
                            (0.29 * ca, 0.29 * sa, 0.90)], per_seg=6)
        B.tube(path, 0.026, sides=6, mat="brass", radius_fn=lambda t: 1.0 - 0.50 * t)
        B.sphere(0.024, loc=path[-1], mat="steel", segs=8, rings=4)
    # four corner crystals on blocks
    for k in range(4):
        a = math.radians(45 + 90 * k)
        px, py = 0.62 * math.cos(a), 0.62 * math.sin(a)
        B.box((0.16, 0.16, 0.09), M=Matrix.Translation((px, py, 0.16)) @ rz(45 + 90 * k), mat="steel", bevel=0.012, seg=1)
        B.lathe([(0.0, 0.0), (0.072, 0.08), (0.060, 0.30), (0.0, 0.42)], segs=4, loc=(px, py, 0.205), mat="violet_glass", cap=False,
                phase=a)
        B.lathe([(0.0, 0.03), (0.030, 0.10), (0.024, 0.25), (0.0, 0.33)], segs=4, loc=(px, py, 0.205), mat="ecto", cap=False,
                phase=a)
    ped = make_object(B, "pedestal", parent=root)
    empties = [add_empty("slot_top", (0, 0, 0.636), parent=root, display="CIRCLE", size=0.3)]
    path = bake_and_export("prop-ritual-pedestal-v01", [ped], [root] + empties, ao_dist=0.35, ao_strength=0.65, grime=0.12, rays=14)
    return dict(name="prop-ritual-pedestal-v01", path=path, cam=(0.5, -1.0, 0.42), fit=1.0, bias=(0, 0, 0.0), key=800)


# ============================================================================================= SHELF

def build_shelf():
    L.reset_scene()
    root = add_empty("CryptShelf", (0, 0, 0), display="ARROWS", size=0.3)
    B = MB("shelf")
    W, D, H = 1.60, 0.46, 1.92
    levels = [0.20, 0.80, 1.40]
    PW = 0.070                                   # angle-iron leg width
    # angle-iron posts (L profile hugging each outer corner)
    for sx in (-1, 1):
        for sy in (-1, 1):
            Lp = [(0, 0), (-sx * PW, 0), (-sx * PW, -sy * 0.018), (-sx * 0.018, -sy * 0.018),
                  (-sx * 0.018, -sy * PW), (0, -sy * PW)]
            B.prism(Lp, H, M=Matrix.Translation((sx * W / 2, sy * D / 2, H / 2)), mat="gunmetal", bevel=0.004, seg=1)
            B.box((0.11, 0.11, 0.040), loc=(sx * (W / 2 - 0.04), sy * (D / 2 - 0.04), 0.020), mat="steel", bevel=0.007, seg=1)   # foot
    # top & bottom frames
    for z in (H - 0.025, 0.06):
        B.box((W + 0.02, 0.05, 0.05), loc=(0, D / 2 - 0.025, z), mat="gunmetal", bevel=0.007, n=(6, 1, 1), seg=1)
        B.box((W + 0.02, 0.05, 0.05), loc=(0, -D / 2 + 0.025, z), mat="gunmetal", bevel=0.007, n=(6, 1, 1), seg=1)
        for sx in (-1, 1):
            B.box((0.05, D, 0.05), loc=(sx * (W / 2), 0, z), mat="gunmetal", bevel=0.007, seg=1)
    # back panels (dark sheet metal with seams) behind the creatures, braces stand proud of them
    zs = [0.10] + [z - 0.01 for z in levels[1:]] + [H - 0.10]
    for i in range(3):
        z0, z1 = zs[i] + 0.035, zs[i + 1] - 0.04
        B.box((W - 0.10, 0.012, z1 - z0), loc=(0, D / 2 - 0.006, (z0 + z1) / 2), mat="rubber", bevel=0.003, n=(4, 1, 3), seg=1)
        rivet_line(B, (-W / 2 + 0.10, D / 2 - 0.012, z0 + 0.03), (W / 2 - 0.10, D / 2 - 0.012, z0 + 0.03), 0.16, (0, -1, 0), r=0.010)
    # shelves
    for i, z in enumerate(levels):
        B.box((W - 0.02, D - 0.02, 0.032), loc=(0, 0, z - 0.016), mat="enamel", bevel=0.006, n=(8, 3, 1), seg=1)
        B.box((W, 0.034, 0.060), loc=(0, -D / 2 + 0.017, z - 0.032), mat="gunmetal", bevel=0.006, n=(6, 1, 1), seg=1)   # front rail
        B.box((W - 0.2, 0.012, 0.014), loc=(0, -D / 2 - 0.004, z - 0.052), mat="ecto", bevel=0.002, seg=1)               # glow strip
        B.box((W, 0.026, 0.060), loc=(0, D / 2 - 0.040, z + 0.014), mat="gunmetal", bevel=0.006, n=(6, 1, 1), seg=1)    # back rail
        for sx in (-1, 1):                              # corner gussets under the front rail
            x0 = sx * (W / 2 - PW)
            zr = z - 0.064
            poly = [(x0, zr), (x0 - sx * 0.13, zr), (x0, zr - 0.13)]
            B.prism(poly, 0.014, M=Matrix.Translation((0, -D / 2 + 0.017, 0)) @ Matrix.Rotation(math.radians(90), 4, "X"),
                    mat="steel", bevel=0.003, seg=1)
        rivet_line(B, (-W / 2 + 0.10, -D / 2 - 0.0, z - 0.040), (W / 2 - 0.10, -D / 2 - 0.0, z - 0.040), 0.16, (0, -1, 0), r=0.010)
        for sx in (-1, 1):                              # nameplate under each creature slot (front rail)
            B.box((0.24, 0.008, 0.052), loc=(sx * 0.38, -D / 2 - 0.004, z - 0.034), mat="enamel", bevel=0.003, seg=1)
            B.box((0.24, 0.010, 0.014), loc=(sx * 0.38, -D / 2 - 0.005, z - 0.016), mat="candy", seg=1)
            for k, w in enumerate((0.15, 0.10)):
                B.box((w, 0.010, 0.007), loc=(sx * 0.38 - (0.15 - w) / 2 - 0.02, -D / 2 - 0.005, z - 0.034 - 0.014 * k), mat="rubber", seg=1)
    # back cross braces (X) in each bay, stand proud of the back panel
    for i in range(3):
        z0 = zs[i] + 0.05
        z1 = zs[i + 1] - 0.06
        a, b = Vector((-W / 2 + 0.08, D / 2 - 0.028, z0)), Vector((W / 2 - 0.08, D / 2 - 0.028, z1))
        a2, b2 = Vector((W / 2 - 0.08, D / 2 - 0.028, z0)), Vector((-W / 2 + 0.08, D / 2 - 0.028, z1))
        for p0, p1 in ((a, b), (a2, b2)):
            ln = (p1 - p0).length
            B.box((0.026, 0.014, ln), M=aim(p0, p1) @ xf((0, 0, ln / 2)), mat="steel", bevel=0.003, seg=1)
    # hazard header + beacon
    for i in range(-8, 9):
        if i % 2:
            continue
        poly = [(-0.03, -0.024), (0.03, -0.024), (0.03 + 0.024, 0.024), (-0.03 + 0.024, 0.024)]
        B.prism(poly, 0.008, loc=(i * 0.092, -D / 2 - 0.002, H - 0.025), rot=(90, 0, 0), mat="candy", bevel=0.0015, seg=1)
    B.cyl(0.075, 0.03, loc=(0, -D / 2 + 0.06, H + 0.015), mat="brass", segs=16, bevel=0.006, seg=1)
    B.sphere(0.075, loc=(0, -D / 2 + 0.06, H + 0.03), mat="violet_glass", segs=16, rings=8, half=True)
    B.sphere(0.034, loc=(0, -D / 2 + 0.06, H + 0.035), mat="ecto", segs=10, rings=6, half=True)
    shelf = make_object(B, "shelf", parent=root)
    empties = []
    n = 1
    for z in levels:
        for x in (-0.38, 0.38):
            empties.append(add_empty(f"slot_{n}", (x, 0.0, z), parent=root, display="CIRCLE", size=0.18))
            n += 1
    path = bake_and_export("prop-crypt-shelf-v01", [shelf], [root] + empties, ao_dist=0.4, ao_strength=0.7, grime=0.1, rays=14)
    return dict(name="prop-crypt-shelf-v01", path=path, cam=(0.30, -1.0, 0.20), fit=0.97, bias=(0, 0, 0), key=800)


# ============================================================================================= LEVER

def build_lever():
    L.reset_scene()
    root = add_empty("Lever", (0, 0, 0), display="ARROWS", size=0.2)
    HZ, PY = 0.445, -0.05
    HINGE = Vector((0, PY - 0.035, HZ))
    B = MB("lever_base")
    B.box((0.96, 0.46, 0.080), loc=(0, PY, 0.040), mat="gunmetal", bevel=0.014, n=(4, 2, 1))
    for sx in (-1, 1):
        for sy in (-1, 1):
            B.cyl(0.026, 0.020, loc=(sx * 0.42, PY + sy * 0.17, 0.090), mat="brass", segs=6, bevel=0.004, seg=1)
    for sx in (-1, 1):                                        # buttresses behind the panel
        B.box((0.05, 0.22, 0.50), loc=(sx * 0.26, PY + 0.15, 0.33), mat="steel", bevel=0.008, n=(1, 1, 2), taper=(1.0, 0.6))
    B.cyl(0.026, 0.080, loc=(0, HINGE.y + 0.045, HINGE.z), rot=(90, 0, 0), mat="steel", segs=8)
    lamps = lever_panel(B, 0.0, HINGE.y, HINGE.z, PY)
    for key, pos in lamps.items():
        mat = "ecto" if key == "live" else "candy_glow"
        B.sphere(0.034, loc=pos, mat=mat, segs=12, rings=6, half=True, rot=(90, 0, 0))
    base = make_object(B, "lever_base", parent=root)
    LV = MB("lever")
    lever_arm(LV)
    lever = make_object(LV, "lever", parent=root)
    lever.location = HINGE
    lever.rotation_euler = (0, 36 * D2R, 0)
    lever_animation(lever, 36.0, -36.0)
    empties = [add_empty("lever_hinge", tuple(HINGE), parent=root, display="ARROWS", size=0.1)]
    path = bake_and_export("prop-lever-v01", [base, lever], [root] + empties, animations=True, ao_dist=0.3, ao_strength=0.65, grime=0.1, rays=14)
    return dict(name="prop-lever-v01", path=path, cam=(0.40, -1.0, 0.26), fit=1.0, bias=(0, 0, 0), key=700)


ASSETS = [("table", build_table), ("jar", build_jar), ("pedestal", build_pedestal), ("shelf", build_shelf), ("lever", build_lever)]


# ====================================================================================== verify/preview

def verify_and_preview(spec):
    """Re-import the exported GLB into a clean scene, measure it, render the preview."""
    import glbinfo
    info = glbinfo.inspect(spec["path"])
    L.reset_scene()
    bpy.ops.import_scene.gltf(filepath=spec["path"])
    sc = bpy.context.scene
    meshes = [o for o in sc.objects if o.type == "MESH"]
    btris = sum(L.tri_count(o) for o in meshes)
    pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    lo = [min(p[i] for p in pts) for i in range(3)]
    hi = [max(p[i] for p in pts) for i in range(3)]
    # Blender Z-up -> glTF Y-up
    gb = dict(min=[round(lo[0], 3), round(lo[2], 3), round(-hi[1], 3)], max=[round(hi[0], 3), round(hi[2], 3), round(-lo[1], 3)])
    actions = [dict(name=a.name, frame_range=[round(a.frame_range[0], 2), round(a.frame_range[1], 2)]) for a in bpy.data.actions]
    info["reimport"] = dict(blender_triangles=btris, mesh_objects=len(meshes), bounds_gltf=gb,
                            empties=sorted(o.name for o in sc.objects if o.type == "EMPTY"), actions=actions)
    png = os.path.join(L.PREVIEW_DIR, spec["name"] + ".png")
    for extra in spec.get("compose", []):          # composite preview: import companion GLBs into the same scene
        bpy.ops.import_scene.gltf(filepath=os.path.join(L.OUT_DIR, extra))
    if not NO_PREVIEW:
        L.render_preview(png, cam_dir=spec["cam"], fov_fit=spec["fit"], target_bias=spec["bias"], key=spec["key"], ground=spec.get("ground", True))
        info["preview"] = os.path.relpath(png, L.ROOT).replace("\\", "/")
        for view in spec.get("views", []):
            vname, vdir, vfit, vbias, vres = view[:5]
            vframe = view[5] if len(view) > 5 else 0
            vpng = os.path.join(L.ROOT, "scratch", "lab_views", f"{spec['name']}-{vname}.png")
            L.render_preview(vpng, cam_dir=vdir, fov_fit=vfit, target_bias=vbias, key=spec["key"], res=vres, frame=vframe, ground=spec.get("ground", True))
    os.makedirs(L.REPORT_DIR, exist_ok=True)
    with open(os.path.join(L.REPORT_DIR, spec["name"] + ".json"), "w") as f:
        json.dump(info, f, indent=2)
    print(f"[{spec['name']}] tris(gltf)={info['triangles']} draws={info['primitives_drawcalls']} size={info['mb']} MB "
          f"bounds={info['bounds_min']}..{info['bounds_max']} clips={[a['name'] for a in info['animations']]}")


def main():
    t0 = time.time()
    for key, fn in ASSETS:
        if ONLY and key not in ONLY:
            continue
        t = time.time()
        spec = fn()
        print(f"  built {key} in {time.time()-t:.1f}s")
        verify_and_preview(spec)
    print(f"DONE in {time.time()-t0:.1f}s")


if __name__ == "__main__":
    main()
