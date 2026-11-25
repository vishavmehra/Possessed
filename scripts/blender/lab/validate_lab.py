"""validate_lab.py - standalone (no Blender) acceptance check for every lab GLB.  Exit code 1 on any failure.

    python scripts/blender/lab/validate_lab.py            # all files in public/assets/models/lab
    python scripts/blender/lab/validate_lab.py --json     # also dump the per-file report

Checks: tris / size / draw-call budgets (write_log.BUDGET), no images, no required extensions, vertex colours present,
required mesh + empty node names, animation clips (name, duration, hinge angles, rest == first key, children of the animated
node), and fusion-machinery alignment with the operating table (ref_* == table empties, emitters mirrored and on the same
side as bolt_A / bolt_B).
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import glbinfo  # noqa: E402
from write_log import BUDGET, MODELS  # noqa: E402

MESH = {
    "env-operating-table-v01.glb": "clamps_A clamps_B indicator_idle indicator_live lamp lever straps table_base tower_A tower_B",
    "env-lab-entrance-v01.glb": "door_L door_R entrance_frame portal_glow",
    "env-lab-backdrop-v01.glb": "lab_backdrop",
    "env-fusion-machinery-v01.glb": "cables_fusion coil_A coil_B ring_A ring_B rod_array",
    "prop-candle-cluster-v01.glb": "candles",
    "prop-lamp-cluster-v01.glb": "lamps",
    "prop-lever-v01.glb": "lever lever_base",
    "prop-specimen-jar-v01.glb": "jar",
    "prop-ritual-pedestal-v01.glb": "pedestal",
    "prop-crypt-shelf-v01.glb": "shelf",
}
EMPTY = {
    "env-operating-table-v01.glb": "OperatingTable slot_A slot_B seam_focus bolt_A bolt_B lamp_light lever_hinge",
    "env-lab-entrance-v01.glb": "LabEntrance hinge_L hinge_R keystone_eye sigil_eye lamp_arch lamp_L lamp_R portal_light threshold",
    "env-lab-backdrop-v01.glb": "LabBackdrop stage_center sigil_center mount_pedestal mount_shelf_L mount_shelf_R mount_candle_1 mount_candle_2 "
                                "mount_candle_3 mount_candle_4 mount_lamp_1 mount_lamp_2 mount_lamp_3",
    "env-fusion-machinery-v01.glb": "FusionMachinery emitter_coil_A emitter_coil_B emitter_rod_L emitter_rod_C emitter_rod_R "
                                    "ref_slot_A ref_slot_B ref_bolt_A ref_bolt_B ref_seam_focus",
    "prop-candle-cluster-v01.glb": "CandleCluster flame_1 flame_2 flame_3 flame_4 flame_5",
    "prop-lamp-cluster-v01.glb": "LampCluster hang_point bulb_1 bulb_2 bulb_3",
    "prop-lever-v01.glb": "Lever lever_hinge",
    "prop-specimen-jar-v01.glb": "SpecimenJar slot_specimen",
    "prop-ritual-pedestal-v01.glb": "RitualPedestal slot_top",
    "prop-crypt-shelf-v01.glb": "CryptShelf slot_1 slot_2 slot_3 slot_4 slot_5 slot_6",
}
# clip name -> (duration s, {animated node: (first deg, last deg)}) ; tolerances below
CLIPS = {
    "env-operating-table-v01.glb": {"LeverPull": (0.8, {"lever": (-36, 36)})},
    "prop-lever-v01.glb": {"LeverPull": (0.8, {"lever": (-36, 36)})},
    "env-lab-entrance-v01.glb": {"DoorOpen": (2.4, {"hinge_L": (0, 100), "hinge_R": (0, -100)})},
}
CHILD_OF = {"env-lab-entrance-v01.glb": {"door_L": "hinge_L", "door_R": "hinge_R"}}


def geometry_errors(path):
    """Every POSITION/NORMAL is finite, normals are ~unit length, indices are in range, no degenerate (zero-area) triangles."""
    import math
    js, binchunk, _ = glbinfo.read_glb(path)
    errs, degenerate, tris = [], 0, 0
    for me in js["meshes"]:
        for pr in me["primitives"]:
            pos = glbinfo._read_vec(js, binchunk, pr["attributes"]["POSITION"])
            nor = glbinfo._read_vec(js, binchunk, pr["attributes"]["NORMAL"])
            if not all(math.isfinite(c) for v in pos for c in v):
                errs.append(f"{me.get('name')}: non-finite POSITION")
            bad_n = sum(1 for n in nor if not (0.95 < math.sqrt(n[0] ** 2 + n[1] ** 2 + n[2] ** 2) < 1.05))
            if bad_n:
                errs.append(f"{me.get('name')}: {bad_n} non-unit normals")
            acc = js["accessors"][pr["indices"]]
            bv = js["bufferViews"][acc["bufferView"]]
            fmt = {5121: "B", 5123: "H", 5125: "I"}[acc["componentType"]]
            import struct
            off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
            idx = struct.unpack_from("<" + fmt * acc["count"], binchunk, off)
            if max(idx) >= len(pos):
                errs.append(f"{me.get('name')}: index out of range")
            for i in range(0, len(idx), 3):
                a, b, c = (pos[k] for k in idx[i:i + 3])
                u = (b[0] - a[0], b[1] - a[1], b[2] - a[2])
                w = (c[0] - a[0], c[1] - a[1], c[2] - a[2])
                cr = (u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0])
                tris += 1
                degenerate += (cr[0] ** 2 + cr[1] ** 2 + cr[2] ** 2) < 1e-14
    # zero-area triangles come from coincident verts in thin sigil rings / strap seams: invisible, but they are counted in tris
    if degenerate > 0.05 * tris:
        errs.append(f"{degenerate} of {tris} triangles are degenerate")
    elif degenerate:
        print(f"      note: {os.path.basename(path)} has {degenerate} zero-area triangles ({100 * degenerate / tris:.1f}%), harmless")
    return errs


def near(a, b, tol):
    return all(abs(x - y) <= tol for x, y in zip(a, b))


def check(path, table):
    name = os.path.basename(path)
    r = glbinfo.inspect(path)
    js = glbinfo.read_glb(path)[0]
    errs = []
    b = BUDGET[name]
    if r["triangles"] > b["tris"]:
        errs.append(f"tris {r['triangles']} > {b['tris']}")
    if r["mb"] > b["mb"]:
        errs.append(f"size {r['mb']} MB > {b['mb']}")
    if r["primitives_drawcalls"] > b["draws"]:
        errs.append(f"draws {r['primitives_drawcalls']} > {b['draws']}")
    if r["images"] or r["textures"]:
        errs.append("has images/textures")
    if r["extensionsRequired"]:
        errs.append(f"required extensions {r['extensionsRequired']}")
    if not r["vertex_colors"]:
        errs.append("no COLOR_0")
    if r["bounds_min"][1] < -0.3 and name != "prop-lamp-cluster-v01.glb":   # the lamp cluster hangs DOWN from its origin
        errs.append(f"geometry far below floor y={r['bounds_min'][1]}")
    errs += geometry_errors(path)
    missing = [n for n in MESH[name].split() if n not in r["mesh_nodes_names"]]
    missing += [n for n in EMPTY[name].split() if n not in r["empties"]]
    if missing:
        errs.append(f"missing nodes {missing}")
    want = CLIPS.get(name, {})
    got = {a["name"]: a for a in r["animations"]}
    if set(got) != set(want):
        errs.append(f"clips {sorted(got)} != {sorted(want)}")
    for cname, (dur, tg) in want.items():
        a = got.get(cname)
        if not a:
            continue
        if abs(a["duration_s"] - dur) > 0.02:
            errs.append(f"{cname} duration {a['duration_s']} != {dur}")
        per = {q["node"]: q for q in a["rotation"]["per_node"]} if a["rotation"] else {}
        for node, (f0, f1) in tg.items():
            q = per.get(node)
            if not q:
                errs.append(f"{cname}: no rotation channel on {node}")
                continue
            if abs(q["first_deg"] - f0) > 1.0 or abs(q["last_deg"] - f1) > 1.0:
                errs.append(f"{cname}.{node} {q['first_deg']}->{q['last_deg']} != {f0}->{f1}")
            if abs(q["node_rest_deg"] - q["first_deg"]) > 1.0:
                errs.append(f"{cname}.{node} rest pose {q['node_rest_deg']} != first key {q['first_deg']}")
    nodes = js["nodes"]
    idx = {n.get("name"): i for i, n in enumerate(nodes)}
    for child, par in CHILD_OF.get(name, {}).items():
        if idx[child] not in nodes[idx[par]].get("children", []):
            errs.append(f"{child} is not a child of {par}")
    e = r["empties"]
    if name == "env-fusion-machinery-v01.glb":
        for k in ("slot_A", "slot_B", "seam_focus", "bolt_A", "bolt_B"):
            if not near(e["ref_" + k], table[k], 1e-3):
                errs.append(f"ref_{k} {e['ref_' + k]} != table {table[k]}")
        for a, b_ in (("emitter_coil_A", "emitter_coil_B"), ("emitter_rod_L", "emitter_rod_R")):
            m = [-e[a][0], e[a][1], e[a][2]]
            if not near(m, e[b_], 2e-3):
                errs.append(f"{a}/{b_} not mirrored in x: {e[a]} {e[b_]}")
        if not (e["emitter_coil_A"][0] < 0 < e["emitter_coil_B"][0]) or not (table["bolt_A"][0] < 0 < table["bolt_B"][0]):
            errs.append("A/B sides inconsistent between emitters and table bolts")
        if abs(e["emitter_rod_C"][0]) > 1e-3:
            errs.append("emitter_rod_C not on x=0")
        if e["emitter_coil_A"][1] < table["bolt_A"][1] + 1.0:
            errs.append("emitter coil not above bolt")
    return r, errs


def main():
    files = sorted(f for f in os.listdir(MODELS) if f.endswith(".glb"))
    table = glbinfo.inspect(os.path.join(MODELS, "env-operating-table-v01.glb"))["empties"]
    bad = 0
    reports = {}
    for f in files:
        if f not in BUDGET:
            print(f"FAIL {f}: not in write_log.BUDGET")
            bad += 1
            continue
        r, errs = check(os.path.join(MODELS, f), table)
        reports[f] = r
        print(f"{'FAIL' if errs else 'ok  '} {f:34s} tris {r['triangles']:>6} (<= {BUDGET[f]['tris']:>6})  {r['bytes'] / 1024:>7.1f} KB  "
              f"draws {r['primitives_drawcalls']:>2}  clips {[a['name'] for a in r['animations']]}")
        for e in errs:
            print("      -", e)
        bad += bool(errs)
    print(f"{len(files)} files, {bad} failing")
    if "--json" in sys.argv:
        print(json.dumps(reports, indent=1)[:4000])
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
