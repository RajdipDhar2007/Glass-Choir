"""Bakes the glass singer from USC-ICT's ICT-FaceKit (MIT): one closed bust with the mouth's
movements as morph targets, plus teeth and gums, already in the voice engine's own coordinates
(three.js axes: x to the side, y up, z forward; cm; vocal folds at the origin).

    py -3.13 tools/assets/head.py <ICT-FaceKit/FaceXModel> <out.glb>
"""
import math, sys
import bpy, numpy as np
SRC, OUT = sys.argv[-2], sys.argv[-1]


def verts(name):
    with open(f"{SRC}/{name}.obj") as f:
        return np.array([[float(x) for x in l.split()[1:4]] for l in f if l.startswith("v ")])


with open(f"{SRC}/generic_neutral_mesh.obj") as f:
    FACES = [[int(t.split("/")[0]) - 1 for t in l.split()[1:]] for l in f if l.startswith("f ")]
N = verts("generic_neutral_mesh")
D = lambda *names: sum(verts(n) - N for n in names)
LR = lambda n: D(n + "_L", n + "_R")
I = {i: verts(f"identity{i:03d}") - N for i in range(12)}
SKIN = 11248                      # face, head and neck come first
UP, LO = slice(17039, 19247), slice(19247, 21451)

smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def place(v, ph=1.0):
    """The scan's axes onto the engine's: lips and incisors coincide, the neck comes forward over the larynx, and the pharynx shortens with the body."""
    v = v.copy()
    z = v[:, 2]
    top = np.interp(z, [-3, 3.5], [2.0, -8.0])
    v[:, 2] += 3.3 * smooth(0, 1, (top - v[:, 1]) / np.interp(z, [-3, 3.5], [13, 3.6]))
    out = np.empty_like(v)
    out[:, 0] = v[:, 0] * 1.05
    out[:, 1] = 1.05 * (v[:, 1] + 3.4) + 7.85
    out[:, 2] = 1.05 * (v[:, 2] - 11.85) + 7.27
    y = out[:, 1]
    out[:, 1] = np.where(y < 7, 7 - (7 - y) * ph, y)
    return out


def person(delta):
    """An identity at the base's size and place: same eye-to-incisor height, same incisors."""
    v = N + delta
    eye = lambda q: q[21451:24591, 1].mean()
    inc = lambda q: np.array([0, q[18067:18219, 1].min(), q[18067:18219, 2].max()])
    k = (eye(N) - inc(N)[1]) / (eye(v) - inc(v)[1])
    return (v - inc(v)) * k + inc(N)


BLINK = LR("eyeBlink")
MALE = person(-1.15 * I[0] + 0.5 * I[1] - 0.5 * I[2]) + BLINK
FEMALE = person(1.9 * I[0] - 0.5 * I[1] + 0.6 * I[3]) + BLINK
CHILD = person(2.1 * I[0] + 1.1 * I[1] + 0.4 * I[4]) + BLINK
# a child's face is short under a large round skull
def childlike(v):
    v = v.copy(); y = v[:, 1]
    up = smooth(1.5, 9, y)
    v[:, 0] *= 1 + .10 * up; v[:, 1] += 1.3 * up; v[:, 2] = np.where(v[:, 2] < 2, v[:, 2] * (1 + .08 * up), v[:, 2])
    v[:, 0] *= 1 - .14 * smooth(-7, -12, y)
    return v
CHILD = childlike(CHILD)

MOVES = {
    "jawOpen": D("jawOpen"), "mouthClose": D("mouthClose"), "mouthFunnel": D("mouthFunnel"), "mouthPucker": D("mouthPucker"),
    "mouthSmile": LR("mouthSmile"), "mouthStretch": LR("mouthStretch"), "mouthUpperUp": LR("mouthUpperUp"), "mouthLowerDown": LR("mouthLowerDown"),
    "mouthRollLower": D("mouthRollLower"), "mouthPress": LR("mouthPress"), "cheekPuff": LR("cheekPuff"), "browUp": D("browInnerUp_L", "browInnerUp_R") + .6 * LR("browOuterUp"),
    "browDown": LR("browDown"), "eyeOpen": -BLINK, "noseSneer": LR("noseSneer"),
}

# ---- the bust: skin, then lofted rings from the cut of the shoulders down to a turned foot
edges = {}
skin_faces = [f for f in FACES if max(f) < SKIN]
for f in skin_faces:
    for a, b in zip(f, f[1:] + f[:1]):
        edges[(a, b)] = True
nxt = {a: b for a, b in edges if (b, a) not in edges}
start = min((a for a in nxt if N[a, 1] < -13), key=lambda a: N[a, 2])
LOOP = [start]
while nxt[LOOP[-1]] != start:
    LOOP.append(nxt[LOOP[-1]])
L = len(LOOP)
# (height, radius x, radius z, how much of the shoulders' own outline is left)
RINGS = [(-8.9, 6.0, 5.0, .93), (-9.5, 5.6, 4.8, .80), (-10.2, 5.2, 4.5, .62), (-11.0, 4.8, 4.2, .43), (-11.9, 4.3, 3.9, .26), (-12.8, 3.8, 3.6, .12), (-13.7, 3.35, 3.3, .03), (-14.5, 3.1, 3.1, 0), (-15.2, 3.2, 3.2, 0), (-15.6, 3.9, 3.9, 0), (-15.95, 4.15, 4.15, 0), (-16.3, 3.9, 3.9, 0), (-16.7, 4.3, 4.3, 0), (-17.2, 5.3, 5.3, 0), (-17.7, 6.0, 6.0, 0), (-18.3, 6.25, 6.25, 0), (-18.85, 6.1, 6.1, 0), (-19.0, 5.8, 5.8, 0), (-19.0, 3.0, 3.0, 0)]


def bust(v):
    p = v[:SKIN]
    loop = p[LOOP]
    c = np.array([0, 0, loop[:, 2].mean()])
    ang = np.arctan2(loop[:, 2] - c[2], loop[:, 0])
    rows = [p]
    lift = loop[:, 1].min()
    for i, (y, rx, rz, keep) in enumerate(RINGS):
        ring = np.empty((L, 3))
        zc = c[2] * keep + (-.6) * (1 - keep)
        ring[:, 0] = loop[:, 0] * keep + rx * np.cos(ang) * (1 - keep)
        ring[:, 2] = loop[:, 2] * keep + (zc * (1 - keep) + rz * np.sin(ang) * (1 - keep)) if keep else zc + rz * np.sin(ang)
        ring[:, 1] = np.minimum(loop[:, 1] - .35 * (i + 1), y) * keep + y * (1 - keep)
        rows.append(ring)
    rows.append(np.array([[0, RINGS[-1][0], -.6]]))
    return np.vstack(rows)


faces = [list(f) for f in skin_faces]
prev = LOOP
for r in range(len(RINGS)):
    cur = [SKIN + r * L + i for i in range(L)]
    for i in range(L):
        j = (i + 1) % L
        faces.append([prev[j], prev[i], cur[i], cur[j]])
    prev = cur
tip = SKIN + len(RINGS) * L
faces += [[prev[(i + 1) % L], prev[i], tip] for i in range(L)]

# ---- gums: what lies close to the teeth in the scan's gum-and-tongue mesh (the engine brings the tongue)
gum = np.arange(14062, 17039)
def near(idx, ref, d):
    a, b = N[idx], N[ref]
    return np.array([np.min(((b - p) ** 2).sum(1)) < d * d for p in a])
gu = set(gum[near(gum, UP, .5)]); gl = set(gum[near(gum, LO, .42)])

bpy.ops.wm.read_factory_settings(use_empty=True)


def build(name, pick, fs, morphs):
    """pick(v): the part's points from a full set of scan points"""
    base = pick(place(MALE))
    m = bpy.data.meshes.new(name)
    m.from_pydata([(p[0], -p[2], p[1]) for p in base], [], fs)
    m.shade_smooth(); m.validate()
    o = bpy.data.objects.new(name, m); bpy.context.collection.objects.link(o)
    o.shape_key_add(name="Basis")
    for k, v in morphs.items():
        q = pick(v)
        if np.abs(q - base).max() < 1e-4 and name != "bust": q = base
        key = o.shape_key_add(name=k)
        key.value = 0
        key.data.foreach_set("co", np.stack([q[:, 0], -q[:, 2], q[:, 1]], 1).ravel())
    m.materials.append(bpy.data.materials.new(name))
    return o


people = {"female": place(FEMALE, .88), "child": place(CHILD, .80)}
moves = {k: place(MALE + d) for k, d in MOVES.items()}
build("bust", bust, faces, {**moves, **people})


def part(name, ids, morphs):
    ids = sorted(ids); at = {v: i for i, v in enumerate(ids)}; ids = np.array(ids)
    build(name, lambda v: v[ids], [[at[i] for i in f] for f in FACES if all(i in at for i in f)], morphs)


part("teethUpper", range(17039, 19247), people)
part("teethLower", range(19247, 21451), {"jawOpen": moves["jawOpen"], **people})
part("gumsUpper", gu, people)
part("gumsLower", gl - gu, {"jawOpen": moves["jawOpen"], **people})
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_morph=True, export_morph_normal=True, export_materials="PLACEHOLDER", export_yup=True, export_animations=False)

m = place(MALE)
print("lips", m[5513], m[6633], m[6632], "neck front at folds", max(p[2] for p in m[:SKIN] if abs(p[1]) < .6 and abs(p[0]) < .8), "bust", bust(m).min(0), bust(m).max(0))
