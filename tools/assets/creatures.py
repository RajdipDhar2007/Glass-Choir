"""Turns scans of small sculptures into glass animals: one smooth closed skin each, facing +x,
standing on y = 0, about a hand and a half long. The sperm whale is modelled here from its outline.

    py -3.13 tools/assets/creatures.py <folder of source models> <out folder>
"""
import math, sys
import bpy, bmesh, numpy as np
from mathutils import Matrix, Vector
SRC, OUT = sys.argv[-2], sys.argv[-1]
#        file, turn about the vertical, length, voxel, triangles
A = {
    "songbird": ("bird.glb", 0, 20, .13, 14000),
    "seal": ("seal.glb", 90, 30, .16, 9000),
    "alligator": ("gatorA.glb", -90, 40, .15, 17000),
    "elephant": ("elephant/scene.gltf", 180, 25, .14, 13000),
    "cat": ("cat/scene.gltf", 90, 21, .14, 10000),
}


def only(o):
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o


def finish(o, name, voxel, tris, smooth=3):
    only(o)
    m = o.modifiers.new("r", "REMESH"); m.mode, m.voxel_size = "VOXEL", voxel; bpy.ops.object.modifier_apply(modifier="r")
    m = o.modifiers.new("s", "SMOOTH"); m.factor, m.iterations = .5, smooth; bpy.ops.object.modifier_apply(modifier="s")
    # one skin: drop the bubbles a voxel remesh leaves inside
    bm = bmesh.new(); bm.from_mesh(o.data); seen, parts = set(), []
    for v in bm.verts:
        if v in seen: continue
        st, g = [v], []
        seen.add(v)
        while st:
            x = st.pop(); g.append(x)
            for e in x.link_edges:
                y = e.other_vert(x)
                if y not in seen: seen.add(y); st.append(y)
        parts.append(g)
    parts.sort(key=len, reverse=True)
    bmesh.ops.delete(bm, geom=[v for p in parts[1:] for v in p], context="VERTS"); bm.to_mesh(o.data); bm.free()
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    m = o.modifiers.new("d", "DECIMATE"); m.ratio = min(1, tris / n); bpy.ops.object.modifier_apply(modifier="d")
    o.data.materials.clear(); o.data.materials.append(bpy.data.materials.new("glass")); o.data.shade_smooth(); o.name = name
    while o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])
    for a in [a.name for a in o.data.color_attributes]: o.data.color_attributes.remove(o.data.color_attributes[a])
    bb = [Vector(c) for c in o.bound_box]; lo, hi = [f(c[i] for c in bb) for f in (min,) for i in range(3)], [max(c[i] for c in bb) for i in range(3)]
    print("ANIMAL", name, len(o.data.vertices), [round(x, 1) for x in lo], [round(x, 1) for x in hi])
    only(o); bpy.ops.export_scene.gltf(filepath=f"{OUT}/{name}.glb", export_format="GLB", use_selection=True, export_materials="PLACEHOLDER", export_yup=True, export_texcoords=False)


for name, (file, turn, size, voxel, tris) in A.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=f"{SRC}/{file}"); bpy.context.view_layer.update()
    ms = [o for o in bpy.data.objects if o.type == "MESH"]
    for o in ms:
        w = o.matrix_world.copy(); o.parent = None; o.data.transform(w); o.matrix_world = Matrix()
    only(ms[0]); [o.select_set(True) for o in ms]; bpy.ops.object.join(); o = bpy.context.object
    o.data.transform(Matrix.Rotation(math.radians(turn), 4, "Z"))
    co = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    lo, hi = co.min(0), co.max(0); k = size / (hi[0] - lo[0]) if name != "cat" else size / (hi[2] - lo[2])
    o.data.transform(Matrix.Scale(k, 4) @ Matrix.Translation(-Vector(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]))))
    if name == "alligator":        # it was modelled lying on a slab
        bm = bmesh.new(); bm.from_mesh(o.data); z = 1.75
        r = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, z), plane_no=(0, 0, 1), clear_inner=True)
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary]); bm.to_mesh(o.data); bm.free(); o.data.transform(Matrix.Translation((0, 0, -z)))
    finish(o, name, voxel, tris)

# ---- the sperm whale, from its measured outline (flukes to forehead, 1400 units long)
bpy.ops.wm.read_factory_settings(use_empty=True)
TOP = [(135, 112), (216, 94), (279, 97), (371, 101), (439, 131), (478, 134), (556, 114), (700, 118), (855, 125), (1010, 124), (1190, 136), (1315, 136), (1350, 135), (1384, 111), (1397, 60)]
BOT = [(135, 58), (174, 39), (264, -17), (401, -80), (544, -122), (722, -145), (884, -141), (1000, -118), (1070, -78), (1180, -66), (1327, -62), (1363, -58), (1390, -44), (1397, 0)]
WID = [(135, 14), (216, 24), (300, 46), (440, 82), (620, 112), (800, 122), (950, 112), (1050, 96), (1200, 88), (1320, 80), (1370, 62), (1397, 26)]
P = 22 / 1000 * 1.1
f = lambda t, x: np.interp(x, *zip(*t))
def tube(name, stations, n=40):
    v, fc = [], []
    for x, yc, h, w, p in stations:
        for i in range(n):
            a = 2 * math.pi * i / n; c, s = math.cos(a), math.sin(a)
            v.append((x * P, w * math.copysign(abs(c) ** (2 / p), c) * P, (yc + h * math.copysign(abs(s) ** (2 / p), s)) * P))
    for r in range(len(stations) - 1):
        fc += [(r * n + i, r * n + (i + 1) % n, (r + 1) * n + (i + 1) % n, (r + 1) * n + i) for i in range(n)]
    fc += [tuple(range(n))[::-1], tuple((len(stations) - 1) * n + i for i in range(n))]
    m = bpy.data.meshes.new(name); m.from_pydata(v, [], fc); o = bpy.data.objects.new(name, m); bpy.context.collection.objects.link(o); return o
xs = list(np.linspace(135, 1380, 60)) + [1388, 1394, 1397]
parts = [tube("body", [(x, (f(TOP, x) + f(BOT, x)) / 2, (f(TOP, x) - f(BOT, x)) / 2, f(WID, x), 2 + 1.1 * np.clip((x - 950) / 250, 0, 1)) for x in xs])]
parts.append(tube("jaw", [(x, -92 + 10 * (x - 960) / 360, 9, w, 2) for x, w in ((940, 14), (1000, 22), (1100, 17), (1220, 13), (1310, 11), (1335, 5))]))
def blade(pts, thick, place):
    """a fin: a flat outline with a rounded section"""
    n = len(pts); v = [Vector(p) for p in pts]; c = sum(v, Vector((0, 0))) / n; vv, fc = [], []
    for k, (s, t) in enumerate([(1, 0), (.9, .55), (.6, .9), (.2, 1)]):
        for sg in (1, -1): vv += [place(*(c + (p - c) * s), sg * t * thick) for p in v]
    ring = lambda k, sg: (k * 2 + (0 if sg > 0 else 1)) * n
    for sg in (1, -1):
        for k in range(3):
            a, b = ring(k, sg), ring(k + 1, sg)
            fc += [tuple((a + i, a + (i + 1) % n, b + (i + 1) % n, b + i)[::sg]) for i in range(n)]
        fc.append(tuple(range(ring(3, sg), ring(3, sg) + n))[::sg])
    m = bpy.data.meshes.new("fin"); m.from_pydata(vv, [], fc); o = bpy.data.objects.new("fin", m); bpy.context.collection.objects.link(o); parts.append(o)
fl = [(175, 0), (150, 30), (112, 78), (62, 135), (6, 188), (-28, 205), (-22, 160), (2, 100), (28, 40), (34, 0)]
for sg in (1, -1):
    blade([(x, sg * y) for x, y in fl], 11, lambda x, y, t: (x * P, y * P, (86 + (150 - x) * .42 + t) * P))
    fp = [(880, 0), (905, -30), (880, -75), (810, -140), (725, -188), (668, -196), (700, -150), (765, -80), (800, -20)]
    blade(fp, 10, lambda x, y, t, sg=sg: (x * P, sg * (88 - y * .55 + t) * P, (-72 + y * .42) * P))
for o in parts:
    only(o); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode="OBJECT")
only(parts[0]); [o.select_set(True) for o in parts]; bpy.ops.object.join(); o = bpy.context.object
o.data.transform(Matrix.Translation((-700 * P, 0, 6.5)))
finish(o, "spermwhale", .16, 9000, 6)
