"""lab_common.py - shared helpers for the BLENDER-LAB scripted hero assets.

Run only inside Blender 5.2 in background mode (see run_blender.sh).  Everything here is deterministic:
no manual steps, no random without a fixed seed.

Conventions (Blender Z-up -> exported glTF Y-up, metres):
    Blender +X  -> glTF +X          (right)
    Blender +Z  -> glTF +Y          (up)
    Blender -Y  -> glTF +Z          (towards a default R3F camera = the FRONT of every asset)

Look: stylised hard-surface.  Geometry carries the form (bevelled edges everywhere), a baked per-vertex colour
(ambient occlusion + edge wear + dirt, no textures) carries the age, PBR material factors carry the material.
glTF multiplies COLOR_0 into baseColorFactor, so each material's baseColor is the per-channel max of its
"body" and "wear" colours and the vertex colour darkens towards the real tint.
"""
import bpy
import bmesh
import math
import os
import sys
from mathutils import Vector, Matrix, Euler, noise
from mathutils.bvhtree import BVHTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
OUT_DIR = os.path.join(ROOT, "public", "assets", "models", "lab")
PREVIEW_DIR = os.path.join(ROOT, "docs", "assets-preview", "lab")
REPORT_DIR = os.path.join(ROOT, "scripts", "blender", "lab", "out")

# --------------------------------------------------------------------------------------------- colour


def srgb2lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexlin(h):
    h = h.lstrip("#")
    return tuple(srgb2lin(int(h[i:i + 2], 16) / 255.0) for i in (0, 2, 4))


def lerp(a, b, t):
    return a + (b - a) * t


def clamp(x, lo=0.0, hi=1.0):
    return lo if x < lo else hi if x > hi else x


def smoothstep(a, b, x):
    t = clamp((x - a) / (b - a)) if b != a else 0.0
    return t * t * (3 - 2 * t)


# Possessed palette (CLAUDE.md 5.3): Void #0B0A10 Crypt #17141F Ecto #B6FF3B Violet #8B5CF6 Candy #FF7A1A Blood #FF2E63 Bone #F4EFE6
# body = nominal colour, wear = colour where the edge is worn / chipped.  emit/alpha optional.
MATS = {
    "gunmetal": dict(body="#32343F", wear="#8A8D9E", metallic=0.62, rough=0.44, wear_amt=0.85, dirt=0.30),
    "steel": dict(body="#7E808D", wear="#C8CAD6", metallic=0.72, rough=0.34, wear_amt=0.55, dirt=0.18),
    "enamel": dict(body="#D6CDB8", wear="#34353F", metallic=0.0, rough=0.36, wear_amt=0.80, dirt=0.40),
    "porcelain": dict(body="#E4DCCA", wear="#B5AC96", metallic=0.0, rough=0.18, wear_amt=0.35, dirt=0.22),
    "leather": dict(body="#3B1B1E", wear="#744238", metallic=0.0, rough=0.62, wear_amt=0.85, dirt=0.30),
    "brass": dict(body="#94702F", wear="#E2B65E", metallic=0.75, rough=0.38, wear_amt=0.80, dirt=0.30),
    "copper": dict(body="#A2532A", wear="#EC9A62", metallic=0.75, rough=0.36, wear_amt=0.70, dirt=0.25),
    "rubber": dict(body="#15131B", wear="#3A3845", metallic=0.0, rough=0.78, wear_amt=0.55, dirt=0.15),
    "candy": dict(body="#FF7A1A", wear="#A9460C", metallic=0.0, rough=0.45, wear_amt=0.55, dirt=0.25),
    # emissive / transparent materials never take the vertex colour
    "ecto": dict(body="#1A2406", emit="#B6FF3B", emit_strength=3.0, metallic=0.0, rough=0.5, nocolor=True),
    "candy_glow": dict(body="#3A1A06", emit="#FF7A1A", emit_strength=3.0, metallic=0.0, rough=0.5, nocolor=True),
    "bulb": dict(body="#3A3628", emit="#FFF1D2", emit_strength=4.0, metallic=0.0, rough=0.4, nocolor=True),
    "violet_glass": dict(body="#8B5CF6", emit="#8B5CF6", emit_strength=0.45, metallic=0.0, rough=0.06, alpha=0.36,
                         nocolor=True, glass=True),
    "violet_liquid": dict(body="#5B2FD0", emit="#8B5CF6", emit_strength=0.95, metallic=0.0, rough=0.25, alpha=0.84,
                          nocolor=True, glass=True),
    "stone": dict(body="#2B2834", wear="#5B576B", metallic=0.0, rough=0.88, wear_amt=0.60, dirt=0.50),
    "bonestone": dict(body="#B5AB94", wear="#DDD4BF", metallic=0.0, rough=0.82, wear_amt=0.70, dirt=0.45),
    "wax": dict(body="#D6CCB0", wear="#EFE7CE", metallic=0.0, rough=0.55, wear_amt=0.40, dirt=0.30),
    "portal_a": dict(body="#2A1A55", emit="#8B5CF6", emit_strength=2.4, metallic=0.0, rough=0.5, nocolor=True),
    "portal_b": dict(body="#3A2E5A", emit="#C9B4FF", emit_strength=3.0, metallic=0.0, rough=0.5, nocolor=True),
    "portal_c": dict(body="#4A4438", emit="#FFF3DE", emit_strength=4.0, metallic=0.0, rough=0.5, nocolor=True),
    "flame": dict(body="#3A2008", emit="#FFA73D", emit_strength=3.5, metallic=0.0, rough=0.5, nocolor=True),
    "glass": dict(body="#C7BBEA", metallic=0.0, rough=0.04, alpha=0.20, nocolor=True, glass=True),
}

# triangles of these materials do not occlude in the AO bake
NO_OCCLUDE = {"violet_glass", "glass", "violet_liquid"}


def _material_ref(m):
    b = hexlin(m["body"])
    w = hexlin(m["wear"]) if "wear" in m else b
    return tuple(max(b[i], w[i]) for i in range(3))


def get_mat(name):
    """Create (once per scene) the Principled material for a palette key."""
    mat = bpy.data.materials.get(name)
    if mat is not None:
        return mat
    d = MATS[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    ref = hexlin(d["body"]) if d.get("nocolor") else _material_ref(d)
    bsdf.inputs["Base Color"].default_value = (*ref, 1.0)
    bsdf.inputs["Metallic"].default_value = d.get("metallic", 0.0)
    bsdf.inputs["Roughness"].default_value = d.get("rough", 0.5)
    if "emit" in d:
        bsdf.inputs["Emission Color"].default_value = (*hexlin(d["emit"]), 1.0)
        bsdf.inputs["Emission Strength"].default_value = d.get("emit_strength", 1.0)
    if "alpha" in d:
        bsdf.inputs["Alpha"].default_value = d["alpha"]
        try:
            mat.surface_render_method = "BLENDED"
        except Exception:
            pass
        try:
            mat.blend_method = "BLEND"
        except Exception:
            pass
    mat.use_backface_culling = True
    return mat


# ------------------------------------------------------------------------------------------- geometry


def xf(loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    """loc metres, rot degrees XYZ euler, scale xyz -> 4x4."""
    return Matrix.LocRotScale(Vector(loc), Euler(tuple(math.radians(a) for a in rot), "XYZ"), Vector(scale))


def aim(a, b):
    """4x4 whose Z axis points a->b and whose origin is a (used for rods/spikes)."""
    a = Vector(a)
    d = Vector(b) - a
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return Matrix.Translation(a) @ q.to_matrix().to_4x4()


def _bevel(p, w, seg, ang=0.55):
    if w <= 0:
        return
    p.normal_update()
    edges = [e for e in p.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > ang]
    if edges:
        bmesh.ops.bevel(p, geom=edges, offset=w, segments=seg, profile=0.5, affect="EDGES",
                        clamp_overlap=True, loop_slide=True, offset_type="OFFSET")


class MB:
    """Mesh builder: accumulates primitives (each with its own material slot) into one bmesh."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.slots = []

    # -- internals
    def _slot(self, mat):
        if mat not in self.slots:
            self.slots.append(mat)
        return self.slots.index(mat)

    def _commit(self, p, mat, M=None):
        if M is not None:
            bmesh.ops.transform(p, matrix=M, verts=p.verts)
        idx = self._slot(mat)
        me = bpy.data.meshes.new("_tmp")
        p.to_mesh(me)
        p.free()
        n0 = len(self.bm.faces)
        self.bm.from_mesh(me)
        bpy.data.meshes.remove(me)
        self.bm.faces.ensure_lookup_table()
        for f in self.bm.faces[n0:]:
            f.material_index = idx

    @staticmethod
    def _flip_ok(p):
        bmesh.ops.recalc_face_normals(p, faces=p.faces)

    # -- primitives
    def box(self, size, loc=(0, 0, 0), rot=(0, 0, 0), mat="gunmetal", bevel=0.0, seg=2, n=(1, 1, 1),
            taper=None, M=None):
        sx, sy, sz = size
        p = bmesh.new()
        vmap = {}

        def gv(c):
            k = (round(c[0] * 1e5), round(c[1] * 1e5), round(c[2] * 1e5))
            v = vmap.get(k)
            if v is None:
                v = p.verts.new((c[0] * sx, c[1] * sy, c[2] * sz))
                vmap[k] = v
            return v

        for axis in range(3):
            a0, a1 = (axis + 1) % 3, (axis + 2) % 3
            for sign in (1, -1):
                for i in range(n[a0]):
                    for j in range(n[a1]):
                        cs = []
                        for di, dj in ((0, 0), (1, 0), (1, 1), (0, 1)):
                            c = [0.0, 0.0, 0.0]
                            c[axis] = 0.5 * sign
                            c[a0] = -0.5 + (i + di) / n[a0]
                            c[a1] = -0.5 + (j + dj) / n[a1]
                            cs.append(gv(c))
                        if sign < 0:
                            cs.reverse()
                        p.faces.new(cs)
        if taper is not None:
            for v in p.verts:
                t = v.co.z / sz + 0.5
                v.co.x *= lerp(1.0, taper[0], t)
                v.co.y *= lerp(1.0, taper[1], t)
        self._flip_ok(p)
        _bevel(p, bevel, seg)
        self._commit(p, mat, M if M is not None else xf(loc, rot))

    def lathe(self, profile, segs=24, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), mat="gunmetal", bevel=0.0,
              seg=2, loop=False, cap=True, M=None, phase=0.0, recalc=True):
        """Revolve [(r, z), ...] about Z.  r ~ 0 collapses to an apex vertex.  loop=True closes the profile
        (torus / hollow shells); cap=True fills flat ends of an open profile with n-gons."""
        p = bmesh.new()
        rings = []
        for r, z in profile:
            if r < 1e-6:
                rings.append([p.verts.new((0, 0, z))])
            else:
                rings.append([p.verts.new((r * math.cos(phase + 2 * math.pi * k / segs),
                                           r * math.sin(phase + 2 * math.pi * k / segs), z)) for k in range(segs)])
        pairs = [(i, i + 1) for i in range(len(rings) - 1)]
        if loop:
            pairs.append((len(rings) - 1, 0))
        for ia, ib in pairs:
            A, B = rings[ia], rings[ib]
            if len(A) == 1 and len(B) == 1:
                continue
            for k in range(segs):
                k2 = (k + 1) % segs
                try:
                    if len(A) == 1:
                        p.faces.new((A[0], B[k2], B[k]))
                    elif len(B) == 1:
                        p.faces.new((A[k], A[k2], B[0]))
                    else:
                        p.faces.new((A[k], A[k2], B[k2], B[k]))
                except ValueError:
                    pass
        if cap and not loop:
            for ring, rev in ((rings[0], True), (rings[-1], False)):
                if len(ring) > 1:
                    try:
                        p.faces.new(list(reversed(ring)) if rev else ring)
                    except ValueError:
                        pass
        if recalc:
            self._flip_ok(p)
        _bevel(p, bevel, seg)
        self._commit(p, mat, M if M is not None else xf(loc, rot, scale))

    def cyl(self, r, h, loc=(0, 0, 0), rot=(0, 0, 0), mat="gunmetal", segs=24, bevel=0.0, seg=2, r2=None, M=None):
        """Cylinder centred on loc, axis = local Z."""
        r2 = r if r2 is None else r2
        self.lathe([(r, -h / 2), (r2, h / 2)], segs=segs, loc=loc, rot=rot, mat=mat, bevel=bevel, seg=seg, M=M)

    def sphere(self, r, loc=(0, 0, 0), mat="brass", segs=16, rings=8, scale=(1, 1, 1), rot=(0, 0, 0), half=False, M=None):
        if half:  # upper hemisphere with a flat bottom disc
            prof = [(r * math.cos(0.5 * math.pi * i / rings), r * math.sin(0.5 * math.pi * i / rings))
                    for i in range(rings + 1)]
        else:
            prof = [(r * math.sin(math.pi * i / rings), -r * math.cos(math.pi * i / rings)) for i in range(rings + 1)]
        self.lathe(prof, segs=segs, loc=loc, rot=rot, scale=scale, mat=mat, cap=half, M=M)

    def rivet(self, loc, normal=(0, 0, 1), r=0.016, mat="steel", segs=6):
        n = Vector(normal).normalized()
        q = n.to_track_quat("Z", "Y")
        M = Matrix.Translation(Vector(loc)) @ q.to_matrix().to_4x4()
        self.lathe([(r, 0.0), (r * 0.92, r * 0.50), (0, r * 0.88)], segs=segs, mat=mat, M=M, cap=False)

    def prism(self, poly, height, loc=(0, 0, 0), rot=(0, 0, 0), mat="gunmetal", bevel=0.0, seg=1, M=None):
        """Extrude a 2D polygon [(x, y), ...] (CCW) symmetrically about Z=0."""
        p = bmesh.new()
        lo = [p.verts.new((x, y, -height / 2)) for x, y in poly]
        hi = [p.verts.new((x, y, height / 2)) for x, y in poly]
        n = len(poly)
        for i in range(n):
            j = (i + 1) % n
            p.faces.new((lo[i], lo[j], hi[j], hi[i]))
        p.faces.new(list(reversed(lo)))
        p.faces.new(hi)
        self._flip_ok(p)
        _bevel(p, bevel, seg)
        self._commit(p, mat, M if M is not None else xf(loc, rot))

    def tube(self, pts, radius, sides=6, mat="rubber", caps=True, radius_fn=None):
        """Round tube along a polyline (world space) using parallel transport frames."""
        pts = [Vector(q) for q in pts]
        n = len(pts)
        p = bmesh.new()
        tangents = []
        for i in range(n):
            a = pts[max(i - 1, 0)]
            b = pts[min(i + 1, n - 1)]
            tangents.append((b - a).normalized())
        t0 = tangents[0]
        ref = Vector((0, 0, 1)) if abs(t0.z) < 0.9 else Vector((1, 0, 0))
        nrm = (ref - ref.dot(t0) * t0).normalized()
        rings = []
        for i in range(n):
            t = tangents[i]
            nrm = (nrm - nrm.dot(t) * t)
            nrm = nrm.normalized() if nrm.length > 1e-6 else nrm
            bn = t.cross(nrm)
            rr = radius if radius_fn is None else radius * radius_fn(i / (n - 1))
            rings.append([p.verts.new(pts[i] + (nrm * math.cos(2 * math.pi * k / sides) +
                                                bn * math.sin(2 * math.pi * k / sides)) * rr) for k in range(sides)])
        for i in range(n - 1):
            for k in range(sides):
                k2 = (k + 1) % sides
                p.faces.new((rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]))
        if caps:
            p.faces.new(list(reversed(rings[0])))
            p.faces.new(rings[-1])
        self._flip_ok(p)
        self._commit(p, mat)

    def ribbon(self, pts, wdir, width, thick, mat="leather"):
        """Flat strap (rectangular section) along pts; width axis fixed to wdir."""
        pts = [Vector(q) for q in pts]
        wd = Vector(wdir).normalized()
        n = len(pts)
        p = bmesh.new()
        rings = []
        for i in range(n):
            a = pts[max(i - 1, 0)]
            b = pts[min(i + 1, n - 1)]
            t = (b - a).normalized()
            nr = t.cross(wd).normalized()
            hw, ht = width / 2, thick / 2
            rings.append([p.verts.new(pts[i] + wd * sx * hw + nr * sy * ht)
                          for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
        for i in range(n - 1):
            for k in range(4):
                k2 = (k + 1) % 4
                p.faces.new((rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]))
        p.faces.new(list(reversed(rings[0])))
        p.faces.new(rings[-1])
        self._flip_ok(p)
        _bevel(p, thick * 0.3, 1)
        self._commit(p, mat)

    def helix(self, centre, radius, z0, z1, turns, tube_r, mat="copper", sides=5, per_turn=18, tilt=None):
        pts = []
        steps = max(2, int(turns * per_turn))
        for i in range(steps + 1):
            t = i / steps
            a = 2 * math.pi * turns * t
            pts.append((centre[0] + radius * math.cos(a), centre[1] + radius * math.sin(a), lerp(z0, z1, t)))
        self.tube(pts, tube_r, sides=sides, mat=mat)


def catenary(a, b, sag, n=14, lift=0.0):
    """Drooping cable points between a and b (parabolic sag, metres)."""
    a, b = Vector(a), Vector(b)
    out = []
    for i in range(n + 1):
        t = i / n
        q = a.lerp(b, t)
        q.z -= 4 * sag * t * (1 - t)
        q.z += lift * math.sin(math.pi * t)
        out.append(q)
    return out


def smooth_path(ctrl, per_seg=6):
    """Catmull-Rom through control points."""
    P = [Vector(c) for c in ctrl]
    out = []
    for i in range(len(P) - 1):
        p0 = P[max(i - 1, 0)]
        p1, p2 = P[i], P[i + 1]
        p3 = P[min(i + 2, len(P) - 1)]
        for s in range(per_seg):
            t = s / per_seg
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t +
                              (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(P[-1])
    return out


# ------------------------------------------------------------------------------------------ objects


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 1.0
    sc.render.fps = 30
    return sc


def add_empty(name, loc, parent=None, display="PLAIN_AXES", size=0.12, col=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = display
    e.empty_display_size = size
    e.location = Vector(loc)
    (col or bpy.context.scene.collection).objects.link(e)
    if parent is not None:
        e.parent = parent
    return e


def make_object(mb, name, parent=None, pivot=(0, 0, 0), sharp_deg=48.0, col=None):
    """bmesh -> mesh object.  Smooth shading with sharp edges above sharp_deg, weighted normals applied."""
    bm = mb.bm
    for f in bm.faces:
        f.smooth = True
    lim = math.radians(sharp_deg)
    bm.normal_update()
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > lim:
            e.smooth = False
    pv = Vector(pivot)
    if pv.length > 0:
        bmesh.ops.translate(bm, vec=-pv, verts=bm.verts)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for s in mb.slots:
        me.materials.append(get_mat(s))
    obj = bpy.data.objects.new(name, me)
    (col or bpy.context.scene.collection).objects.link(obj)
    obj.location = pv
    if parent is not None:
        obj.parent = parent
    mod = obj.modifiers.new("WN", "WEIGHTED_NORMAL")
    mod.keep_sharp = True
    mod.mode = "FACE_AREA"
    mod.weight = 50
    with bpy.context.temp_override(object=obj, active_object=obj, selected_objects=[obj], selected_editable_objects=[obj]):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


def tri_count(obj):
    me = obj.data
    return sum(len(p.vertices) - 2 for p in me.polygons)


# ----------------------------------------------------------------------------------- colour baking


def _hemisphere(n):
    out = []
    for i in range(n):
        u = (i + 0.5) / n
        phi = i * 2.399963229728653
        st = math.sqrt(u)
        out.append(Vector((st * math.cos(phi), st * math.sin(phi), math.sqrt(1 - u))))
    return out


def bake_colors(objs, ao_dist=0.5, rays=14, ao_strength=0.70, grime=0.0, grime_h=0.8, seed=0.0, noise_scale=1.7):
    """Per-vertex colour = material tint (body->wear on convex edges) x dirt x ambient occlusion.

    Written as the active FLOAT_COLOR 'Col' POINT attribute (exported as COLOR_0).
    """
    # occluder BVH (world space, all objects, minus glass)
    verts, polys = [], []
    for o in objs:
        me = o.data
        mw = o.matrix_world
        names = [m.name for m in me.materials]
        base = len(verts)
        verts.extend(mw @ v.co for v in me.vertices)
        for poly in me.polygons:
            if names[poly.material_index] in NO_OCCLUDE:
                continue
            polys.append(tuple(base + i for i in poly.vertices))
    bvh = BVHTree.FromPolygons(verts, polys)
    dirs = _hemisphere(rays)

    for o in objs:
        me = o.data
        mw = o.matrix_world
        mrot = mw.to_3x3()
        names = [m.name for m in me.materials]
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.normal_update()
        bm.verts.ensure_lookup_table()
        attr = me.color_attributes.get("Col") or me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        for v in bm.verts:
            if not v.link_faces:
                attr.data[v.index].color = (1, 1, 1, 1)
                continue
            matname = names[v.link_faces[0].material_index]
            d = MATS[matname]
            wp = mw @ v.co
            if d.get("nocolor"):
                attr.data[v.index].color = (1, 1, 1, 1)
                continue
            # curvature classification
            cx = cc = 0.0
            for e in v.link_edges:
                if len(e.link_faces) == 2:
                    a = e.calc_face_angle(0.0)
                    if a > 0.3:
                        if e.is_convex:
                            cx = max(cx, a)
                        else:
                            cc = max(cc, a)
            n = (mrot @ v.normal).normalized()
            # ambient occlusion
            q = n.to_track_quat("Z", "Y")
            org = wp + n * 0.004
            occ = 0.0
            for dv in dirs:
                hit = bvh.ray_cast(org, q @ dv, ao_dist)
                if hit[0] is not None:
                    occ += 1.0 - hit[3] / ao_dist
            ao = 1.0 - occ / rays
            # noise fields
            n1 = 0.5 + 0.5 * noise.fractal(wp * noise_scale + Vector((seed, seed * 0.7, 0)), 0.6, 2.0, 3)
            n2 = 0.5 + 0.5 * noise.fractal(wp * (noise_scale * 1.9) + Vector((9.1 + seed, 3.3, 1.7)), 0.5, 2.0, 2)
            body = hexlin(d["body"])
            wear = hexlin(d["wear"])
            wa = d["wear_amt"] * smoothstep(0.30, 0.9, cx) * (0.35 + 0.65 * n1)
            wa = clamp(wa)
            tint = [lerp(body[i], wear[i], wa) for i in range(3)]
            low = 1.0 - smoothstep(0.0, grime_h, wp.z) if grime > 0 else 0.0
            dirt = d["dirt"] * (0.45 * n2 + 0.55 * n1) * (1.0 - 0.7 * wa) + grime * low
            k = (1.0 - 0.55 * clamp(dirt)) * lerp(1.0, ao, ao_strength) * (1.0 - 0.22 * smoothstep(0.3, 1.2, cc))
            ref = _material_ref(d)
            col = [clamp(tint[i] * k / ref[i]) for i in range(3)]
            attr.data[v.index].color = (col[0], col[1], col[2], 1.0)
        bm.free()
        me.color_attributes.active_color = attr
        try:
            me.color_attributes.render_color_index = list(me.color_attributes).index(attr)
        except Exception:
            pass


# ----------------------------------------------------------------------------------------- animation


def key_rotation(obj, axis, frames_values, action_name):
    """Insert one rotation_euler key per (frame, radians) on obj, linear interpolation, then rename the action."""
    bpy.context.preferences.edit.keyframe_new_interpolation_type = "LINEAR"
    obj.rotation_mode = "XYZ"
    for f, val in frames_values:
        obj.rotation_euler[axis] = val
        obj.keyframe_insert(data_path="rotation_euler", index=axis, frame=f)
    obj.animation_data.action.name = action_name
    return obj.animation_data.action


def ease_out_back(t, k=1.35):
    c1 = k
    c3 = c1 + 1
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2


def ease_in_out(t):
    return t * t * (3 - 2 * t)


# ----------------------------------------------------------------------------------------- export


def export_glb(path, objs, animations=False):
    bpy.context.scene.frame_set(0)          # static node transforms = rest pose (frame 0)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=False,
        export_materials="EXPORT", export_image_format="NONE", export_texcoords=False, export_normals=True,
        export_tangents=False, export_vertex_color="ACTIVE", export_active_vertex_color_when_no_material=True,
        export_attributes=False, export_cameras=False, export_lights=False, export_extras=False,
        export_animations=animations, export_animation_mode="ACTIONS", export_force_sampling=True,
        export_optimize_animation_size=True, export_nla_strips=False, export_skins=False, export_morph=False,
        export_draco_mesh_compression_enable=False, export_meshopt_compression_enable=False,
        export_gpu_instances=False, export_loglevel=-1)
    return os.path.getsize(path)


# ----------------------------------------------------------------------------- preview rendering


def _world(color=(0.075, 0.068, 0.105), strength=1.35):
    w = bpy.data.worlds.new("W")
    bpy.context.scene.world = w
    try:
        w.use_nodes = True
        bg = w.node_tree.nodes["Background"]
        bg.inputs["Color"].default_value = (*color, 1)
        bg.inputs["Strength"].default_value = strength
    except Exception:
        pass
    return w


def _light(name, kind, loc, target, energy, color, size=1.5, spot=None):
    ld = bpy.data.lights.new(name, kind)
    ld.energy = energy
    ld.color = color
    if kind == "AREA":
        ld.size = size
    elif kind == "POINT":
        ld.shadow_soft_size = size
    obj = bpy.data.objects.new("_pv_" + name, ld)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = Vector(loc)
    d = Vector(target) - Vector(loc)
    obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    return obj


def render_preview(png, cam_dir=(0.55, -1.0, 0.36), fov_fit=1.0, target_bias=(0, 0, 0), res=(768, 432),
                   samples=24, key=900.0, ground=True, frame=0):
    sc = bpy.context.scene
    for o in list(bpy.data.objects):
        if o.name.startswith("_pv_"):
            bpy.data.objects.remove(o, do_unlink=True)
    objs = [o for o in sc.objects if o.type == "MESH"]
    allp = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    lo = Vector((min(p.x for p in allp), min(p.y for p in allp), min(p.z for p in allp)))
    hi = Vector((max(p.x for p in allp), max(p.y for p in allp), max(p.z for p in allp)))
    centre = (lo + hi) / 2 + Vector(target_bias)
    radius = (hi - lo).length / 2
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGB"
    try:
        sc.eevee.taa_render_samples = samples
    except Exception:
        pass
    if sc.world is None:
        _world()
    try:
        sc.view_settings.view_transform = "Khronos PBR Neutral"
    except Exception:
        pass
    if ground:
        gm = bpy.data.materials.new("floor")
        gm.use_nodes = True
        b = next(n for n in gm.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        b.inputs["Base Color"].default_value = (0.020, 0.018, 0.030, 1)
        b.inputs["Roughness"].default_value = 0.9
        b.inputs["Metallic"].default_value = 0.0
        bm = bmesh.new()
        bmesh.ops.create_circle(bm, cap_ends=True, radius=radius * 3.2, segments=48)
        me = bpy.data.meshes.new("floor")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(gm)
        fo = bpy.data.objects.new("_pv_floor", me)
        sc.collection.objects.link(fo)
        fo.location = (centre.x, centre.y, lo.z - 0.001)
    cd = Vector(cam_dir).normalized()
    cam = bpy.data.cameras.new("cam")
    cam.lens = 42
    cam.sensor_fit = "HORIZONTAL"
    co = bpy.data.objects.new("_pv_cam", cam)
    sc.collection.objects.link(co)
    hf = 2 * math.atan(18.0 / cam.lens)
    vf = 2 * math.atan(18.0 * res[1] / res[0] / cam.lens)
    dist = radius * fov_fit / math.sin(min(hf, vf) / 2) * 0.96
    co.location = centre + cd * dist
    co.rotation_euler = (-cd).to_track_quat("-Z", "Y").to_euler()
    sc.camera = co
    # lighting: warm key, violet rim, ecto kicker, soft top
    r = radius
    _light("key", "AREA", centre + Vector((-1.6, -2.2, 2.2)) * r, centre, key * r * r / 4, (1.0, 0.93, 0.82), size=r * 1.6)
    _light("rim", "AREA", centre + Vector((2.2, 2.4, 1.4)) * r, centre, key * 1.6 * r * r / 4, (0.55, 0.36, 1.0), size=r * 1.4)
    _light("kick", "AREA", centre + Vector((-2.4, 1.2, 0.6)) * r, centre, key * 0.45 * r * r / 4, (0.72, 1.0, 0.25), size=r * 1.2)
    _light("top", "AREA", centre + Vector((0.0, -0.2, 3.0)) * r, centre, key * 0.8 * r * r / 4, (0.9, 0.9, 1.0), size=r * 2.4)
    _light("fill", "AREA", centre + Vector((1.2, -3.0, 0.4)) * r, centre, key * 0.6 * r * r / 4, (0.85, 0.88, 1.0), size=r * 3.0)
    sc.frame_set(frame)
    sc.render.filepath = png
    os.makedirs(os.path.dirname(png), exist_ok=True)
    bpy.ops.render.render(write_still=True)
