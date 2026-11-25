"""
Original label art, drawn as flat vector shapes + text inside Blender and rendered (unlit) to PNG textures.
Coordinate system: label units, origin at the CENTRE of the canvas, +x right, +y up.
"""
import math

import bmesh
import bpy
from mathutils import Vector

import lib

_PIXELS_PER_UNIT = 760


class Art:
    def __init__(self, w, h, ppu=_PIXELS_PER_UNIT, max_px=3072, transparent=False):
        self.w, self.h = w, h
        scale = min(1.0, max_px / (max(w, h) * ppu))
        self.px_w = max(64, int(round(w * ppu * scale)))
        self.px_h = max(64, int(round(h * ppu * scale)))
        self.sc = lib.reset_scene()
        lib.setup_render(self.sc, self.px_w, self.px_h, samples=16, transparent=transparent, transform='Standard')
        self._mats = {}
        self._z = 0.0
        cd = bpy.data.cameras.new('labelcam')
        cd.type = 'ORTHO'
        cd.ortho_scale = max(w, h)
        cd.clip_start = 0.1
        cd.clip_end = 100
        cam = bpy.data.objects.new('labelcam', cd)
        lib.link(cam)
        cam.location = (0, 0, 20)
        self.sc.camera = cam
        w_ = bpy.data.worlds.new('w')
        w_.use_nodes = True
        self.sc.world = w_

    # ---------- internals ----------
    def _mat(self, color):
        if color not in self._mats:
            self._mats[color] = lib.emit('m' + color, color)
        return self._mats[color]

    def _layer(self):
        self._z += 0.004
        return self._z

    def _poly_obj(self, pts, color, name='p'):
        z = self._layer()
        bm = bmesh.new()
        vs = [bm.verts.new((x, y, z)) for x, y in pts]
        try:
            bm.faces.new(vs)
        except ValueError:
            pass
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        return lib.obj_from_bm(name, bm, [self._mat(color)], smooth=False)

    # ---------- shapes ----------
    def bg(self, color):
        return self.rect(0, 0, self.w + 0.2, self.h + 0.2, color)

    def poly(self, pts, color):
        return self._poly_obj(pts, color)

    def rect(self, x, y, w, h, color, rot=0.0, r=0.0, seg=6):
        if r <= 0:
            base = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
        else:
            r = min(r, w / 2, h / 2)
            base = []
            for (cx, cy, a0) in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90),
                                 (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
                for i in range(seg + 1):
                    a = math.radians(a0 + 90 * i / seg)
                    base.append((cx + r * math.cos(a), cy + r * math.sin(a)))
        ca, sa = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        pts = [(x + px * ca - py * sa, y + px * sa + py * ca) for px, py in base]
        return self._poly_obj(pts, color, 'rect')

    def ellipse(self, x, y, rx, ry, color, n=72, rot=0.0):
        ca, sa = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        pts = []
        for i in range(n):
            a = 2 * math.pi * i / n
            px, py = rx * math.cos(a), ry * math.sin(a)
            pts.append((x + px * ca - py * sa, y + px * sa + py * ca))
        return self._poly_obj(pts, color, 'ell')

    def circle(self, x, y, r, color, n=72):
        return self.ellipse(x, y, r, r, color, n)

    def ring(self, x, y, r_out, r_in, color, inner, n=72):
        self.circle(x, y, r_out, color, n)
        return self.circle(x, y, r_in, inner, n)

    def star(self, x, y, r_out, r_in, n, color, rot=90.0):
        pts = []
        for i in range(n * 2):
            a = math.radians(rot + 180.0 * i / n)
            rr = r_out if i % 2 == 0 else r_in
            pts.append((x + rr * math.cos(a), y + rr * math.sin(a)))
        return self._poly_obj(pts, color, 'star')

    def line(self, x0, y0, x1, y1, width, color):
        dx, dy = x1 - x0, y1 - y0
        ln = math.hypot(dx, dy)
        ang = math.degrees(math.atan2(dy, dx))
        return self.rect((x0 + x1) / 2, (y0 + y1) / 2, ln, width, color, rot=ang)

    def zigzag(self, x0, x1, y, amp, n, width, color):
        """Horizontal zig-zag band (bolt / sawtooth stripe)."""
        pts_top, pts_bot = [], []
        for i in range(n + 1):
            x = x0 + (x1 - x0) * i / n
            yy = y + (amp if i % 2 == 0 else -amp)
            pts_top.append((x, yy + width / 2))
            pts_bot.append((x, yy - width / 2))
        return self._poly_obj(pts_top + pts_bot[::-1], color, 'zig')

    def dots(self, x, y, w, h, pitch, rad, color, fade=None):
        """Halftone dot field. fade(u, v) -> 0..1 radius multiplier."""
        bm = bmesh.new()
        z = self._layer()
        nx, ny = int(w / pitch), int(h / pitch)
        for i in range(nx):
            for j in range(ny):
                u, v = (i + 0.5) / nx, (j + 0.5) / ny
                k = 1.0 if fade is None else fade(u, v)
                if k <= 0.05:
                    continue
                cx = x - w / 2 + u * w
                cy = y - h / 2 + v * h
                rr = rad * k
                vs = [bm.verts.new((cx + rr * math.cos(2 * math.pi * s / 8), cy + rr * math.sin(2 * math.pi * s / 8), z))
                      for s in range(8)]
                bm.faces.new(vs)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        return lib.obj_from_bm('dots', bm, [self._mat(color)], smooth=False)

    def text(self, body, fnt, size, x, y, color, align='CENTER', rot=0.0, spacing=1.0, line=1.0, fit_w=None,
             fit_h=None, shadow=None, bold=0.0):
        """shadow = (dx, dy, color) draws a hard offset copy underneath (sticker-style)."""
        rz = math.radians(rot)
        if shadow:
            dx, dy, sc_ = shadow
            lib.text_obj(body, fnt, size, (x + dx, y + dy, self._layer()), (0, 0, rz), self._mat(sc_), align,
                         spacing=spacing, line=line, fit_w=fit_w, fit_h=fit_h)
        if bold:
            for ox, oy in ((bold, 0), (-bold, 0), (0, bold), (0, -bold)):
                lib.text_obj(body, fnt, size, (x + ox, y + oy, self._layer()), (0, 0, rz), self._mat(color), align,
                             spacing=spacing, line=line, fit_w=fit_w, fit_h=fit_h)
        return lib.text_obj(body, fnt, size, (x, y, self._layer()), (0, 0, rz), self._mat(color), align,
                            spacing=spacing, line=line, fit_w=fit_w, fit_h=fit_h)

    # ---------- output ----------
    def render(self, path):
        self.sc.render.filepath = path
        bpy.ops.render.render(write_still=True)
        return path
