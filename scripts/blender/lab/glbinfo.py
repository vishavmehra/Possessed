"""glbinfo.py - dependency-free GLB inspector (no bpy, no numpy).

    python glbinfo.py file.glb [more.glb ...]     -> JSON report on stdout

Reports what is really in the file: triangle count (index accessors), vertex count, world-space bounds in glTF
(Y-up, metres) from POSITION accessor min/max pushed through the node hierarchy, node/empty names, animation clips
with durations, materials (alphaMode, emissive, extensions), required extensions and file size.
"""
import json
import math
import os
import struct
import sys


def read_glb(path):
    with open(path, "rb") as f:
        data = f.read()
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF" and version == 2, "not a GLB v2"
    off = 12
    js, binchunk = None, b""
    while off < len(data):
        clen, ctype = struct.unpack_from("<I4s", data, off)
        chunk = data[off + 8: off + 8 + clen]
        if ctype == b"JSON":
            js = json.loads(chunk.decode("utf-8"))
        elif ctype.startswith(b"BIN"):
            binchunk = chunk
        off += 8 + clen
    return js, binchunk, len(data)


def _read_vec(js, binchunk, acc_idx):
    """Read a float accessor into a list of tuples (handles bufferView byteStride, no sparse)."""
    a = js["accessors"][acc_idx]
    bv = js["bufferViews"][a["bufferView"]]
    nc = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    assert a["componentType"] == 5126, "float accessors only"
    stride = bv.get("byteStride", nc * 4)
    base = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    return [struct.unpack_from("<" + "f" * nc, binchunk, base + i * stride) for i in range(a["count"])]


def _mat_from_node(n):
    if "matrix" in n:
        m = n["matrix"]
        return [[m[c * 4 + r] for c in range(4)] for r in range(4)]
    t = n.get("translation", [0, 0, 0])
    q = n.get("rotation", [0, 0, 0, 1])
    s = n.get("scale", [1, 1, 1])
    x, y, z, w = q
    R = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
         [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
    return [[R[0][0] * s[0], R[0][1] * s[1], R[0][2] * s[2], t[0]],
            [R[1][0] * s[0], R[1][1] * s[1], R[1][2] * s[2], t[1]],
            [R[2][0] * s[0], R[2][1] * s[1], R[2][2] * s[2], t[2]],
            [0, 0, 0, 1]]


def _mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def _apply(m, p):
    return [m[i][0] * p[0] + m[i][1] * p[1] + m[i][2] * p[2] + m[i][3] for i in range(3)]


def inspect(path):
    js, binchunk, size = read_glb(path)
    acc = js.get("accessors", [])
    nodes = js.get("nodes", [])
    meshes = js.get("meshes", [])
    mats = js.get("materials", [])
    # world matrices
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get("children", []):
            parent[c] = i
    world = {}

    def wm(i):
        if i in world:
            return world[i]
        m = _mat_from_node(nodes[i])
        if i in parent:
            m = _mul(wm(parent[i]), m)
        world[i] = m
        return m

    lo = [1e9] * 3
    hi = [-1e9] * 3
    tris = verts = prims = 0
    mesh_node_count = 0
    prim_per_mesh = {}
    for i, n in enumerate(nodes):
        if "mesh" not in n:
            continue
        mesh_node_count += 1
        m = wm(i)
        for pr in meshes[n["mesh"]]["primitives"]:
            prims += 1
            pa = acc[pr["attributes"]["POSITION"]]
            verts += pa["count"]
            if "indices" in pr:
                tris += acc[pr["indices"]]["count"] // 3
            else:
                tris += pa["count"] // 3
            mn, mx = pa["min"], pa["max"]
            for cx in (mn[0], mx[0]):
                for cy in (mn[1], mx[1]):
                    for cz in (mn[2], mx[2]):
                        w = _apply(m, (cx, cy, cz))
                        for k in range(3):
                            lo[k] = min(lo[k], w[k])
                            hi[k] = max(hi[k], w[k])
    # empties (nodes without mesh) with world position
    empties = {}
    for i, n in enumerate(nodes):
        if "mesh" not in n and "camera" not in n and "skin" not in n:
            m = wm(i)
            empties[n.get("name", f"node{i}")] = [round(m[0][3], 4), round(m[1][3], 4), round(m[2][3], 4)]
    has_color = any("COLOR_0" in pr["attributes"] for me in meshes for pr in me["primitives"])
    anims = []
    for a in js.get("animations", []):
        tmax = 0.0
        tmin = 1e9
        targets = []
        for ch in a["channels"]:
            s = a["samplers"][ch["sampler"]]
            ia = acc[s["input"]]
            tmax = max(tmax, ia["max"][0])
            tmin = min(tmin, ia["min"][0])
            targets.append(f"{nodes[ch['target']['node']].get('name')}.{ch['target']['path']}")
        rot = None
        per_node = []
        for ch in a["channels"]:
            if ch["target"]["path"] != "rotation":
                continue
            s_ = a["samplers"][ch["sampler"]]
            qs = _read_vec(js, binchunk, s_["output"])
            ts = _read_vec(js, binchunk, s_["input"])
            n_ = nodes[ch["target"]["node"]]

            def ang(q):  # signed angle (deg) and axis of a unit quaternion
                x, y, z, w = q
                a2 = 2 * math.atan2(math.sqrt(x * x + y * y + z * z), w)
                ax = max(range(3), key=lambda i: abs(q[i]))
                sgn = 1 if q[ax] >= 0 else -1
                return round(math.degrees(a2) * sgn, 2), "xyz"[ax]
            per_node.append({"node": n_.get("name"), "keys": len(ts), "first_deg": ang(qs[0])[0], "last_deg": ang(qs[-1])[0],
                             "axis": ang(qs[-1])[1], "node_rest_deg": ang(n_.get("rotation", [0, 0, 0, 1]))[0],
                             "max_abs_deg": max(abs(ang(q)[0]) for q in qs)})
        if per_node:
            rot = dict(per_node[0], per_node=per_node)
        anims.append({"name": a.get("name"), "duration_s": round(tmax - tmin, 4), "start_s": round(tmin, 4),
                      "channels": targets, "rotation": rot})
    materials = []
    for m in mats:
        pbr = m.get("pbrMetallicRoughness", {})
        materials.append({
            "name": m.get("name"), "alphaMode": m.get("alphaMode", "OPAQUE"), "doubleSided": m.get("doubleSided", False),
            "baseColor": [round(c, 3) for c in pbr.get("baseColorFactor", [1, 1, 1, 1])],
            "metallic": pbr.get("metallicFactor", 1.0), "roughness": pbr.get("roughnessFactor", 1.0),
            "emissive": [round(c, 3) for c in m.get("emissiveFactor", [0, 0, 0])],
            "extensions": sorted(m.get("extensions", {}).keys()),
        })
    return {
        "file": os.path.basename(path), "bytes": size, "mb": round(size / 1048576, 3),
        "triangles": tris, "vertices": verts, "primitives_drawcalls": prims, "mesh_nodes": mesh_node_count,
        "nodes_total": len(nodes), "bounds_min": [round(v, 4) for v in lo], "bounds_max": [round(v, 4) for v in hi],
        "size_xyz": [round(hi[k] - lo[k], 4) for k in range(3)], "empties": empties,
        "mesh_nodes_names": sorted(n.get("name") for n in nodes if "mesh" in n),
        "animations": anims, "materials": materials, "vertex_colors": has_color,
        "extensionsUsed": js.get("extensionsUsed", []), "extensionsRequired": js.get("extensionsRequired", []),
        "images": len(js.get("images", [])), "textures": len(js.get("textures", [])),
    }


if __name__ == "__main__":
    out = [inspect(p) for p in sys.argv[1:]]
    print(json.dumps(out if len(out) > 1 else out[0], indent=2))
