"""
POSSESSED - Demo Crypt product renders: shared Blender helpers (Blender 5.x, background mode).

Everything here is procedural: no external assets except system fonts used for original label art.
Conventions: +Z up, product front faces -Y, camera orbits around the Z axis (az > 0 = camera on the +X side).
"""
import math
import os

import bmesh
import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

FONT_DIR = 'C:/Windows/Fonts/'
_font_cache = {}


# ───────────────────────────── colour ─────────────────────────────
def srgb2lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexrgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def lin(h, a=1.0):
    r, g, b = hexrgb(h)
    return (srgb2lin(r), srgb2lin(g), srgb2lin(b), a)


# ───────────────────────────── scene ─────────────────────────────
def reset_scene():
    _font_cache.clear()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    return sc


def set_view_transform(scene, preferred=('Khronos PBR Neutral', 'Standard')):
    for name in preferred:
        try:
            scene.view_settings.view_transform = name
            scene.view_settings.look = 'None'
            return name
        except TypeError:
            continue
    return scene.view_settings.view_transform


def setup_render(scene, w, h, samples=32, transparent=True, transform=None):
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = transparent
    scene.eevee.taa_render_samples = samples
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.color_depth = '8'
    scene.render.image_settings.compression = 90
    if transform:
        set_view_transform(scene, (transform,))
    else:
        set_view_transform(scene)


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


# ───────────────────────────── materials ─────────────────────────────
def _principled(m):
    m.use_nodes = True
    return m.node_tree.nodes['Principled BSDF']


def pbr(name, color='#cccccc', metallic=0.0, rough=0.5, coat=0.0, coat_rough=0.04, spec=0.5, sheen=0.0,
        emission=None, em_strength=0.0, alpha=1.0, trans=0.0, ior=1.45, sss=0.0, sss_radius=None):
    m = bpy.data.materials.new(name)
    b = _principled(m)
    b.inputs['Base Color'].default_value = lin(color) if isinstance(color, str) else color
    b.inputs['Metallic'].default_value = metallic
    b.inputs['Roughness'].default_value = rough
    b.inputs['IOR'].default_value = ior
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = coat_rough
    b.inputs['Specular IOR Level'].default_value = spec
    b.inputs['Sheen Weight'].default_value = sheen
    b.inputs['Alpha'].default_value = alpha
    b.inputs['Transmission Weight'].default_value = trans
    if sss:
        b.inputs['Subsurface Weight'].default_value = sss
        if sss_radius:
            b.inputs['Subsurface Radius'].default_value = sss_radius
    if emission:
        b.inputs['Emission Color'].default_value = lin(emission) if isinstance(emission, str) else emission
        b.inputs['Emission Strength'].default_value = em_strength
    return m


def emit(name, color, strength=1.0):
    """Flat unlit colour (used for the label art scenes)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = lin(color) if isinstance(color, str) else color
    em.inputs['Strength'].default_value = strength
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    return m


def tex_mat(name, image, rough=0.45, metallic=0.0, coat=0.0, coat_rough=0.05, spec=0.5, extension='EXTEND',
            emission_strength=0.0, bump=None):
    """Principled material whose base colour is an image. bump = (strength, noise_scale) adds a fine noise bump."""
    m = bpy.data.materials.new(name)
    b = _principled(m)
    nt = m.node_tree
    tx = nt.nodes.new('ShaderNodeTexImage')
    tx.image = image
    tx.extension = extension
    tx.interpolation = 'Cubic'
    nt.links.new(tx.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metallic
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = coat_rough
    b.inputs['Specular IOR Level'].default_value = spec
    if emission_strength:
        nt.links.new(tx.outputs['Color'], b.inputs['Emission Color'])
        b.inputs['Emission Strength'].default_value = emission_strength
    if bump:
        nz = nt.nodes.new('ShaderNodeTexNoise')
        nz.inputs['Scale'].default_value = bump[1]
        nz.inputs['Detail'].default_value = 8
        bp = nt.nodes.new('ShaderNodeBump')
        bp.inputs['Strength'].default_value = bump[0]
        nt.links.new(nz.outputs['Fac'], bp.inputs['Height'])
        nt.links.new(bp.outputs['Normal'], b.inputs['Normal'])
    return m


def printed_metal(name, image, metal='#B9BEC6', m_rough=0.28, p_rough=0.4, p_coat=0.2, m_aniso=0.0, m_metallic=1.0,
                  m_coat=0.0, m_spec=0.5):
    """Base material (metal by default, or glass/ceramic via m_*) where the label PNG is transparent, printed paint
    where it is opaque."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    tx = nt.nodes.new('ShaderNodeTexImage')
    tx.image = image
    tx.extension = 'EXTEND'
    tx.interpolation = 'Cubic'
    a = nt.nodes.new('ShaderNodeBsdfPrincipled')
    a.inputs['Base Color'].default_value = lin(metal)
    a.inputs['Metallic'].default_value = m_metallic
    a.inputs['Roughness'].default_value = m_rough
    a.inputs['Coat Weight'].default_value = m_coat
    a.inputs['Coat Roughness'].default_value = 0.02
    a.inputs['Specular IOR Level'].default_value = m_spec
    if m_aniso:
        a.inputs['Anisotropic'].default_value = m_aniso
    b = nt.nodes.new('ShaderNodeBsdfPrincipled')
    b.inputs['Roughness'].default_value = p_rough
    b.inputs['Coat Weight'].default_value = p_coat
    b.inputs['Coat Roughness'].default_value = 0.1
    nt.links.new(tx.outputs['Color'], b.inputs['Base Color'])
    mix = nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(tx.outputs['Alpha'], mix.inputs['Fac'])
    nt.links.new(a.outputs['BSDF'], mix.inputs[1])
    nt.links.new(b.outputs['BSDF'], mix.inputs[2])
    nt.links.new(mix.outputs['Shader'], out.inputs['Surface'])
    return m


def noise_bump(mat, strength=0.15, scale=60.0, detail=8.0):
    nt = mat.node_tree
    b = nt.nodes['Principled BSDF']
    nz = nt.nodes.new('ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value = scale
    nz.inputs['Detail'].default_value = detail
    bp = nt.nodes.new('ShaderNodeBump')
    bp.inputs['Strength'].default_value = strength
    nt.links.new(nz.outputs['Fac'], bp.inputs['Height'])
    nt.links.new(bp.outputs['Normal'], b.inputs['Normal'])


def load_image(path, srgb=True):
    img = bpy.data.images.load(path)
    img.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    img.pack()
    return img


def np_image(name, arr, srgb=True, float_buffer=False):
    """arr: (h, w, 4) float32 0..1, row 0 = TOP of the image (we flip for Blender)."""
    h, w = arr.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=True, float_buffer=float_buffer)
    img.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    flat = np.ascontiguousarray(arr[::-1].astype(np.float32)).reshape(-1)
    img.pixels.foreach_set(flat)
    img.update()
    img.pack()
    return img


# ───────────────────────────── geometry ─────────────────────────────
def obj_from_bm(name, bm, mats=(), loc=(0, 0, 0), rot=(0, 0, 0), smooth=True):
    mesh = bpy.data.meshes.new(name)
    if smooth:
        for f in bm.faces:
            f.smooth = True
    bm.to_mesh(mesh)
    bm.free()
    for m in mats:
        mesh.materials.append(m)
    o = bpy.data.objects.new(name, mesh)
    o.location = loc
    o.rotation_euler = rot
    link(o)
    return o


def smooth_by_angle(bm, deg=32.0):
    th = math.radians(deg)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) == 2:
            e.smooth = e.calc_face_angle(0.0) < th
        else:
            e.smooth = True


def arc(cx, cz, rad, a0, a1, n=8, include_first=True):
    """Points on an arc in the (r, z) plane. Angles in degrees; 0 = +r, 90 = +z."""
    pts = []
    for i in range(n + 1):
        if i == 0 and not include_first:
            continue
        a = math.radians(a0 + (a1 - a0) * i / n)
        pts.append((cx + rad * math.cos(a), cz + rad * math.sin(a)))
    return pts


def lathe(name, profile, segs=96, sharp_deg=42.0, mats=(), slot_fn=None, uv_z=None, loc=(0, 0, 0),
          rot=(0, 0, 0), scale_xy=(1.0, 1.0)):
    """
    Revolve a (r, z) profile about Z. Trace the profile so the solid is on its left: start on the axis at the bottom,
    go out along the base, up the outside, over the lip. Sharp corners are split so shading stays crisp.
    Surface u runs round the object with u = 0.5 at the FRONT (-Y); v = (z - z0) / (z1 - z0) over uv_z.
    slot_fn(r, z) -> material slot index for a face centre.
    """
    pts = list(profile)
    n = len(pts)
    ring_specs = []  # (r, z, connect_prev)
    for i, (r, z) in enumerate(pts):
        sharp = False
        if 0 < i < n - 1:
            a = (pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
            b = (pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])
            la, lb = math.hypot(*a), math.hypot(*b)
            if la > 1e-9 and lb > 1e-9:
                cosang = (a[0] * b[0] + a[1] * b[1]) / (la * lb)
                sharp = math.degrees(math.acos(max(-1.0, min(1.0, cosang)))) > sharp_deg
        if sharp:
            ring_specs.append((r, z, True))
            ring_specs.append((r, z, False))
        else:
            ring_specs.append((r, z, i > 0))
    zs = [p[1] for p in pts]
    z0, z1 = uv_z if uv_z else (min(zs), max(zs))
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    rings = []
    for (r, z, _c) in ring_specs:
        if r < 1e-6:
            rings.append([bm.verts.new((0.0, 0.0, z))])
        else:
            ring = []
            for j in range(segs):
                phi = 2 * math.pi * j / segs - math.pi
                ring.append(bm.verts.new((scale_xy[0] * r * math.sin(phi), -scale_xy[1] * r * math.cos(phi), z)))
            rings.append(ring)
    for k in range(1, len(ring_specs)):
        if not ring_specs[k][2]:
            continue
        ra, rb = rings[k - 1], rings[k]
        za, zb = ring_specs[k - 1][1], ring_specs[k][1]
        for j in range(segs):
            j2 = (j + 1) % segs
            ua, ub = j / segs, (j + 1) / segs
            vs, us, vv = [], [], []
            for ring, z, u in ((ra, za, ua), (rb, zb, ua), (rb, zb, ub), (ra, za, ub)):
                vert = ring[0] if len(ring) == 1 else ring[j if u == ua else j2]
                vs.append(vert)
                us.append(u)
                vv.append((z - z0) / (z1 - z0))
            # order (a,j) (b,j) (b,j+1) (a,j+1) faces INWARD when going up; reverse for outward normals
            order = [0, 3, 2, 1]
            uniq, uvs = [], []
            for idx in order:
                if vs[idx] not in uniq:
                    uniq.append(vs[idx])
                    uvs.append((us[idx], vv[idx]))
            if len(uniq) < 3:
                continue
            try:
                f = bm.faces.new(uniq)
            except ValueError:
                continue
            for loop, (uu, vq) in zip(f.loops, uvs):
                loop[uv].uv = (uu, vq)
            if slot_fn:
                rc = sum(math.hypot(v.co.x, v.co.y) for v in uniq) / len(uniq)
                zc = sum(v.co.z for v in uniq) / len(uniq)
                f.material_index = slot_fn(rc, zc)
    return obj_from_bm(name, bm, mats, loc, rot)


def rbox(name, size=(1, 1, 1), r=0.08, seg=4, mats=(), loc=(0, 0, 0), rot=(0, 0, 0), crease=30.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= size[0]
        v.co.y *= size[1]
        v.co.z *= size[2]
    if r > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=r, segments=seg, affect='EDGES', profile=0.5, clamp_overlap=True)
    smooth_by_angle(bm, crease)
    o = obj_from_bm(name, bm, mats, loc, rot, smooth=False)
    return o


def loft(name, rings, mats=(), slot_fn=None, loc=(0, 0, 0), rot=(0, 0, 0), closed_ends=True, crease=40.0):
    """rings: list of equal-length lists of (x, y, z) tuples. Quads between consecutive rings, n-gon end caps."""
    bm = bmesh.new()
    vr = [[bm.verts.new(p) for p in ring] for ring in rings]
    n = len(rings[0])
    for i in range(len(vr) - 1):
        for j in range(n):
            j2 = (j + 1) % n
            try:
                f = bm.faces.new((vr[i][j], vr[i][j2], vr[i + 1][j2], vr[i + 1][j]))
            except ValueError:
                continue
            if slot_fn:
                c = f.calc_center_median()
                f.material_index = slot_fn(c)
    if closed_ends:
        for ring in (vr[0], vr[-1]):
            try:
                f = bm.faces.new(ring)
                if slot_fn:
                    f.material_index = slot_fn(f.calc_center_median())
            except ValueError:
                pass
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    smooth_by_angle(bm, crease)
    return obj_from_bm(name, bm, mats, loc, rot, smooth=False)


def ribbon(name, pts, widths, mat, normals=None):
    """Flat ribbon along 3D points; each pt gets half-width and an up vector (normals) for the width direction."""
    bm = bmesh.new()
    rows = []
    for p, w, nrm in zip(pts, widths, normals):
        rows.append((bm.verts.new(Vector(p) + Vector(nrm) * w), bm.verts.new(Vector(p) - Vector(nrm) * w)))
    for i in range(len(rows) - 1):
        bm.faces.new((rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return obj_from_bm(name, bm, [mat], smooth=True)


def uvsphere(name, radius=1.0, segs=32, rings=16, mats=(), loc=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    for v in bm.verts:
        v.co.x *= scale[0]
        v.co.y *= scale[1]
        v.co.z *= scale[2]
    return obj_from_bm(name, bm, mats, loc, rot)


def cylinder(name, r=0.5, depth=1.0, segs=48, mats=(), loc=(0, 0, 0), rot=(0, 0, 0), r2=None, caps=True, bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=segs, radius1=r, radius2=(r if r2 is None else r2),
                          depth=depth)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=3, affect='EDGES', profile=0.5, clamp_overlap=True)
    smooth_by_angle(bm, 35)
    return obj_from_bm(name, bm, mats, loc, rot, smooth=False)


def torus(name, major=1.0, minor=0.1, segs=64, minor_segs=12, mats=(), loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    bm = bmesh.new()
    for i in range(segs):
        a = 2 * math.pi * i / segs
        for j in range(minor_segs):
            b = 2 * math.pi * j / minor_segs
            rr = major + minor * math.cos(b)
            bm.verts.new((scale[0] * rr * math.cos(a), scale[1] * rr * math.sin(a), scale[2] * minor * math.sin(b)))
    bm.verts.ensure_lookup_table()
    for i in range(segs):
        for j in range(minor_segs):
            i2, j2 = (i + 1) % segs, (j + 1) % minor_segs
            bm.faces.new((bm.verts[i * minor_segs + j], bm.verts[i2 * minor_segs + j],
                          bm.verts[i2 * minor_segs + j2], bm.verts[i * minor_segs + j2]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return obj_from_bm(name, bm, mats, loc, rot)


def plane(name, w, h, mat=None, loc=(0, 0, 0), rot=(0, 0, 0)):
    """Vertical-ish decal plane in local XY, normal +Z. UV (0,0) bottom-left."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    vs = [bm.verts.new((-w / 2, -h / 2, 0)), bm.verts.new((w / 2, -h / 2, 0)),
          bm.verts.new((w / 2, h / 2, 0)), bm.verts.new((-w / 2, h / 2, 0))]
    f = bm.faces.new(vs)
    for loop, uvv in zip(f.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        loop[uv].uv = uvv
    return obj_from_bm(name, bm, [mat] if mat else [], loc, rot, smooth=False)


def front_plane(name, w, h, mat, center, yaw=0.0, pitch=0.0):
    """Decal plane whose normal points to -Y (the product front), then yawed about world Z."""
    return plane(name, w, h, mat, center, (math.radians(90) + pitch, 0.0, yaw))


def blade(name, mats, base, height, width, bend=(0.0, 0.0), curl=0.0, segs=14, ridge=0.02, tip=0.25):
    """Tapered leaf strip from `base` rising to height; bend = (dx, dy) offset of the tip; UV u across, v along."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    cols = 3
    verts = []
    bvec = Vector(base)
    for i in range(segs + 1):
        t = i / segs
        cx = bvec.x + bend[0] * t ** 2.0
        cy = bvec.y + bend[1] * t ** 2.0
        cz = bvec.z + height * t - 0.5 * curl * t ** 3
        w = width * (1.0 - (1.0 - tip) * t ** 3.0) * (1.0 if t < 0.55 else max(0.04, 1.0 - ((t - 0.55) / 0.45) ** 1.6))
        d = Vector((bend[0], bend[1], 0.0))
        d = d.normalized() if d.length > 1e-6 else Vector((1, 0, 0))
        side = Vector((-d.y, d.x, 0.0))
        if side.length < 1e-6:
            side = Vector((1, 0, 0))
        row = []
        for c in range(cols):
            s = (c / (cols - 1)) * 2 - 1
            p = Vector((cx, cy, cz)) + side * (s * w) + Vector((0, 0, 1)) * (ridge * (1 - abs(s)) * 2)
            row.append(bm.verts.new(p))
        verts.append(row)
    where = {v: (ci, vi) for vi, row in enumerate(verts) for ci, v in enumerate(row)}
    for i in range(segs):
        for c in range(cols - 1):
            f = bm.faces.new((verts[i][c], verts[i][c + 1], verts[i + 1][c + 1], verts[i + 1][c]))
            for loop in f.loops:
                ci, vi = where[loop.vert]
                loop[uv].uv = (ci / (cols - 1), vi / segs)
    return obj_from_bm(name, bm, mats)


# ───────────────────────────── text ─────────────────────────────
def font(name):
    path = name if os.path.isabs(name) else FONT_DIR + name
    if path not in _font_cache:
        _font_cache[path] = bpy.data.fonts.load(path)
    return _font_cache[path]


def text_obj(body, fnt, size, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, align='CENTER', extrude=0.0, bevel=0.0,
             spacing=1.0, line=1.0, fit_w=None, fit_h=None, name='txt'):
    cu = bpy.data.curves.new(name, 'FONT')
    cu.body = body
    cu.font = font(fnt)
    cu.size = size
    cu.align_x = align
    cu.align_y = 'CENTER'
    cu.extrude = extrude
    cu.bevel_depth = bevel
    cu.space_character = spacing
    cu.space_line = line
    o = bpy.data.objects.new(name, cu)
    link(o)
    o.location = loc
    o.rotation_euler = rot
    if mat:
        cu.materials.append(mat)
    if fit_w or fit_h:
        bpy.context.view_layer.update()
        sx = (fit_w / o.dimensions.x) if (fit_w and o.dimensions.x > 1e-6) else 9e9
        sy = (fit_h / o.dimensions.y) if (fit_h and o.dimensions.y > 1e-6) else 9e9
        s = min(sx, sy, 1.0)
        if s < 1.0:
            o.scale = (s, s, s)
    return o


# ───────────────────────────── studio ─────────────────────────────
def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def make_env_image(az_cam=0.0, w=1024, h=512):
    """
    Procedural studio environment (float equirect): soft dark-grey cove + softbox strips. Boxes are defined RELATIVE
    to the camera azimuth so every product gets the same photographic look. Returns a float Blender image.
    """
    u = (np.arange(w) + 0.5) / w
    v = (np.arange(h) + 0.5) / h
    uu, vv = np.meshgrid(u, v)
    phi = (uu - 0.5) * 2 * np.pi
    elev = (0.5 - vv) * np.pi
    dx = -np.cos(phi) * np.cos(elev)
    dy = np.sin(phi) * np.cos(elev)
    az = np.arctan2(dx, -dy)  # 0 = -Y (front), + toward +X
    rel = (az - az_cam + np.pi) % (2 * np.pi) - np.pi
    # base cove: bright-ish ceiling, mid horizon, dark floor
    e = elev / (np.pi / 2)
    base = np.where(e > 0, 0.16 + 0.30 * e, 0.16 + 0.12 * e)
    env = np.repeat(base[..., None], 3, axis=2).astype(np.float32)
    env *= np.array([1.0, 0.97, 0.94], dtype=np.float32)

    def box(center_az, center_el, half_az, half_el, intensity, tint=(1, 1, 1), soft=0.35):
        da = np.abs(((rel - math.radians(center_az) + np.pi) % (2 * np.pi)) - np.pi)
        de = np.abs(elev - math.radians(center_el))
        ma = 1 - smoothstep(math.radians(half_az) * (1 - soft), math.radians(half_az), da)
        me = 1 - smoothstep(math.radians(half_el) * (1 - soft), math.radians(half_el), de)
        m = (ma * me)[..., None]
        return m * intensity * np.array(tint, dtype=np.float32)

    env += box(-38, 20, 26, 34, 5.5, (1.0, 0.96, 0.9))        # key softbox, front-left
    env += box(52, 12, 14, 40, 2.4, (0.9, 0.95, 1.0))         # fill strip, front-right
    env += box(-120, 18, 10, 42, 4.0, (1.0, 1.0, 1.0))        # rim strip, back-left
    env += box(125, 18, 10, 42, 4.0, (1.0, 1.0, 1.0))         # rim strip, back-right
    env += box(0, 72, 60, 16, 3.2, (1.0, 1.0, 1.0))           # top light
    arr = np.concatenate([env, np.ones((h, w, 1), dtype=np.float32)], axis=2)
    img = bpy.data.images.new('studio_env', w, h, alpha=False, float_buffer=True)
    try:
        img.colorspace_settings.name = 'Linear Rec.709'
    except TypeError:
        img.colorspace_settings.name = 'Non-Color'
    img.pixels.foreach_set(np.ascontiguousarray(arr[::-1]).reshape(-1))
    img.update()
    return img


def studio_world(scene, az_cam, strength=1.0):
    img = make_env_image(az_cam)
    w = bpy.data.worlds.new('Studio')
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld')
    bg = nt.nodes.new('ShaderNodeBackground')
    et = nt.nodes.new('ShaderNodeTexEnvironment')
    et.image = img
    bg.inputs['Strength'].default_value = strength
    nt.links.new(et.outputs['Color'], bg.inputs['Color'])
    nt.links.new(bg.outputs['Background'], out.inputs['Surface'])
    scene.world = w


def area_light(name, loc, target, size, size_y=None, power=300.0, color=(1, 1, 1), spread=None):
    ld = bpy.data.lights.new(name, 'AREA')
    ld.shape = 'RECTANGLE' if size_y else 'SQUARE'
    ld.size = size
    if size_y:
        ld.size_y = size_y
    ld.energy = power
    ld.color = color
    o = bpy.data.objects.new(name, ld)
    link(o)
    o.location = loc
    d = Vector(target) - Vector(loc)
    o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    return o


def scene_bounds(objs):
    bpy.context.view_layer.update()
    pts = []
    for o in objs:
        if o.type not in {'MESH', 'CURVE', 'FONT'}:
            continue
        for c in o.bound_box:
            pts.append(o.matrix_world @ Vector(c))
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


def cam_dir(az_deg, el_deg):
    a, e = math.radians(az_deg), math.radians(el_deg)
    return Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))


def setup_camera(scene, target, radius, az_deg, el_deg, lens=85.0, margin=1.15):
    cd = bpy.data.cameras.new('cam')
    cd.lens = lens
    cd.sensor_width = 36.0
    cd.clip_start = 0.1
    cd.clip_end = 200.0
    cam = bpy.data.objects.new('cam', cd)
    link(cam)
    fov = 2 * math.atan(18.0 / lens)
    dist = radius * margin / math.tan(fov / 2)
    cam.location = Vector(target) + cam_dir(az_deg, el_deg) * dist
    d = Vector(target) - cam.location
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    return cam, dist


def studio_lights(target, dist, az_deg, scale):
    """Three-point soft light + rim, placed relative to the camera azimuth. Powers scale with distance squared."""
    t = Vector(target)

    def pos(rel_az, el, d):
        v = cam_dir(az_deg + rel_az, el)
        return t + v * d

    k = (dist / 8.0) ** 2
    area_light('key', pos(-42, 32, dist * 0.75), t, scale * 1.7, scale * 2.1, 260 * k, (1.0, 0.96, 0.92))
    area_light('fill', pos(48, 12, dist * 0.8), t, scale * 2.0, scale * 2.0, 70 * k, (0.92, 0.96, 1.0))
    area_light('rimL', pos(-128, 20, dist * 0.7), t, scale * 0.6, scale * 2.2, 190 * k, (1.0, 1.0, 1.0))
    area_light('rimR', pos(130, 20, dist * 0.7), t, scale * 0.6, scale * 2.2, 130 * k, (0.9, 0.95, 1.0))
    area_light('top', t + Vector((0, 0, dist * 0.7)), t, scale * 1.6, scale * 1.6, 55 * k)


# ───────────────────────────── render + crop ─────────────────────────────
def render_to(scene, path):
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def read_png(path):
    """Returns float32 array (h, w, 4), row 0 = TOP; values as stored (sRGB-encoded for colour)."""
    img = bpy.data.images.load(path)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    arr = px.reshape(h, w, 4)[::-1].copy()
    bpy.data.images.remove(img)
    return arr


def alpha_bbox(arr, thresh=0.02):
    a = arr[..., 3] > thresh
    ys = np.where(a.any(axis=1))[0]
    xs = np.where(a.any(axis=0))[0]
    return xs[0], xs[-1] + 1, ys[0], ys[-1] + 1  # x0, x1, y0, y1 (top-down pixel indices)


def render_product(scene, cam, out_png, tmp_dir, target_px=1024, pad_px=10, probe_px=512, probe_samples=8):
    """
    Pass 1: low-res probe to find the alpha bounding box. Pass 2: final render using a render border so the output
    is the tight crop (+ small padding). No resampling. Returns dict with size and the border (frame fractions).
    """
    samples_final = scene.eevee.taa_render_samples
    scene.render.use_border = False
    scene.render.resolution_x = probe_px
    scene.render.resolution_y = probe_px
    scene.eevee.taa_render_samples = probe_samples
    probe = os.path.join(tmp_dir, 'probe.png')
    base_loc = cam.location.copy()
    for attempt in range(4):
        render_to(scene, probe)
        arr = read_png(probe)
        x0, x1, y0, y1 = alpha_bbox(arr)
        if x0 > 1 and y0 > 1 and x1 < probe_px - 1 and y1 < probe_px - 1:
            break
        # object touches the frame: pull the camera back along its view axis and probe again
        fwd = cam.matrix_world.to_quaternion() @ Vector((0, 0, -1))
        cam.location = cam.location - fwd * (cam.location.length * 0.35 + 1.0)
        bpy.context.view_layer.update()
    fx0, fx1 = x0 / probe_px, x1 / probe_px
    fy0, fy1 = 1.0 - y1 / probe_px, 1.0 - y0 / probe_px  # blender origin = bottom-left
    long_frac = max(fx1 - fx0, fy1 - fy0)
    res = int(round((target_px - 2 * pad_px) / long_frac))
    pad = (pad_px + 2.5) / res
    bx0, bx1 = max(0.0, fx0 - pad), min(1.0, fx1 + pad)
    by0, by1 = max(0.0, fy0 - pad), min(1.0, fy1 + pad)
    scene.render.resolution_x = res
    scene.render.resolution_y = res
    scene.eevee.taa_render_samples = samples_final
    scene.render.use_border = True
    scene.render.use_crop_to_border = True
    scene.render.border_min_x, scene.render.border_max_x = bx0, bx1
    scene.render.border_min_y, scene.render.border_max_y = by0, by1
    render_to(scene, out_png)
    return {'border': (bx0, bx1, by0, by1), 'res': res}


def project_norm(scene, cam, point, border):
    """World point -> normalised (x, y) within the cropped cutout, origin top-left."""
    co = world_to_camera_view(scene, cam, Vector(point))
    bx0, bx1, by0, by1 = border
    return ((co.x - bx0) / (bx1 - bx0), 1.0 - (co.y - by0) / (by1 - by0))


def dominant_colors(arr, k=5, min_alpha=0.95):
    """Quantised dominant colours of the opaque pixels (sRGB hex), by frequency, de-duplicated by distance."""
    m = arr[..., 3] >= min_alpha
    px = arr[m][:, :3]
    if len(px) == 0:
        return ['#808080']
    q = np.clip((px * 255.0 / 32).astype(np.int32), 0, 7)
    keys = q[:, 0] * 64 + q[:, 1] * 8 + q[:, 2]
    counts = np.bincount(keys, minlength=512)
    order = np.argsort(-counts)
    out = []
    for key in order[:80]:
        if counts[key] == 0:
            break
        sel = keys == key
        c = px[sel].mean(axis=0)
        if all(np.linalg.norm(c - o) > 0.18 for o in out):
            out.append(c)
        if len(out) >= k:
            break
    return ['#%02X%02X%02X' % tuple(int(round(float(x) * 255)) for x in c) for c in out]
