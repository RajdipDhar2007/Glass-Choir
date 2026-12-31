"""Builds the chapel, path-traces its light and bakes it for the browser.
Run: py -3.13 tools/assets/chapel.py <windows.png> <texture dir> <out dir> <preview|bake> [day|night]
Metres, z up, apse at +y, rose window at -y. The site scales it by 100 (1 unit = 1 cm)."""
import bpy, bmesh, sys, math, json, numpy as np
from mathutils import Vector, Matrix
from pathlib import Path
WIN, TEX, OUT, JOB = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]), sys.argv[4]
WHEN = sys.argv[5] if len(sys.argv) > 5 else 'day'
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; col = sc.collection
SPR, RISE, HW, BAYS, BAY = 5.2, 3.9, 4.0, 4, 3.5
Y0, Y1 = -9.0, 5.0
SILL = 2.1
HEAD = (0, -1.45); CHOIR = [(-1.32, 1.86), (-.45, 2.2), (.45, 2.2), (1.32, 1.86)]
TABLE = (-2.75, -5.9, 3.5)
c_ = .35; f = lambda t: math.sqrt(max(0, (1+c_)**2-(min(1, abs(t))+c_)**2))/math.sqrt((1+c_)**2-c_**2)
groups = {'walls': [], 'trim': [], 'floor': []}; TILE = {'ashlar': 1/2.2, 'plain': 1/1.6, 'floor': 1/3.2, 'wood': 1/1.1, 'metal': 1, 'wax': 1}
mats = {}
def tex(name, kind, cs):
    im = bpy.data.images.load(str(TEX/f'{name}_{kind}.jpg'), check_existing=True); im.colorspace_settings.name = cs; return im
def material(key, src, tint=(1, 1, 1), rough=None):
    m = bpy.data.materials.new(key); m.use_nodes = True; n = m.node_tree; b = n.nodes['Principled BSDF']
    if src:
        t = n.nodes.new('ShaderNodeTexImage'); t.image = tex(src, 'diff', 'sRGB'); uv = n.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'UVMap'; n.links.new(uv.outputs[0], t.inputs[0])
        mx = n.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1; mx.inputs[7].default_value = (*tint, 1); n.links.new(t.outputs[0], mx.inputs[6]); n.links.new(mx.outputs[2], b.inputs['Base Color'])
    else: b.inputs['Base Color'].default_value = (*tint, 1)
    b.inputs['Roughness'].default_value = rough or .8; b.inputs['Specular IOR Level'].default_value = .2; mats[key] = m
material('ashlar', 'sandstone_blocks_08', (1.12, 1.12, 1.12)); material('plain', 'beige_wall_001', (1.3, 1.28, 1.22)); material('floor', 'checkered_pavement_tiles', rough=.45)
material('wood', 'dark_wood', (.55, .5, .5)); material('metal', None, (.42, .27, .1)); material('wax', None, (.85, .78, .62))

def boxuv(me, k):
    uv = me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap'); s = TILE[k]
    for p in me.polygons:
        n = p.normal; a = max(range(3), key=lambda i: abs(n[i]))
        for l in p.loop_indices:
            v = me.vertices[me.loops[l].vertex_index].co
            uv.data[l].uv = ((v.y, v.z) if a == 0 else (v.x, v.z) if a == 1 else (v.x, v.y)) if k != 'wood' else ((v.z, v.y+v.x) if a != 2 else (v.y, v.x))
            uv.data[l].uv *= s
def add(me, k, g, M=Matrix(), smooth=False, uv=True):
    if uv: boxuv(me, k)
    me.transform(M)
    if M.determinant() < 0: me.flip_normals()
    if smooth:
        for p in me.polygons: p.use_smooth = True
    me.materials.clear(); me.materials.append(mats[k]); o = bpy.data.objects.new(f'{g}_{k}', me); col.objects.link(o); groups[g].append(o); return o
def tomesh(o):
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); bpy.data.objects.remove(o); return me
def plate(loops, thick, bevel=0, res=1):
    """2D outline (first) with holes, in x/y, extruded along z from 0 to -thick"""
    cu = bpy.data.curves.new('p', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'; cu.extrude = thick/2-bevel; cu.bevel_depth = bevel; cu.bevel_resolution = res; cu.offset = -bevel
    for L in loops:
        s = cu.splines.new('POLY'); s.points.add(len(L)-1); s.use_cyclic_u = True
        for p, q in zip(s.points, L): p.co = (*q, 0, 1)
    o = bpy.data.objects.new('p', cu); col.objects.link(o); bpy.context.view_layer.update(); me = tomesh(o); me.transform(Matrix.Translation((0, 0, -thick/2))); return me
def sweep(paths, r, closed=False, res=3, prof=None):
    cu = bpy.data.curves.new('s', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = res; cu.use_fill_caps = True
    for L in paths:
        s = cu.splines.new('POLY'); s.points.add(len(L)-1); s.use_cyclic_u = closed
        for p, q in zip(s.points, L): p.co = (*q, 1)
    o = bpy.data.objects.new('s', cu); col.objects.link(o); bpy.context.view_layer.update(); return tomesh(o)
def lathe(prof, n=24, at=(0, 0, 0), k='plain', g='trim', smooth=True, rot=0):
    vs = [(r*math.cos(2*math.pi*(i+rot)/n), r*math.sin(2*math.pi*(i+rot)/n), z) for r, z in prof for i in range(n)]
    fs = [(j*n+i, j*n+(i+1) % n, (j+1)*n+(i+1) % n, (j+1)*n+i) for j in range(len(prof)-1) for i in range(n)]
    fs += [tuple(range((len(prof)-1)*n, len(prof)*n)), tuple(range(n))[::-1]]
    me = bpy.data.meshes.new('l'); me.from_pydata(vs, [], fs); me.update()
    if k in ('plain', 'ashlar'): boxuv(me, k)
    return add(me, k, g, Matrix.Translation(at), smooth, uv=k not in ('plain', 'ashlar'))
def smoothby(o, deg=40):
    with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]): bpy.ops.object.shade_smooth_by_angle(angle=math.radians(deg))

def pointed(W2, spring, rise, d=0, base=0, n=14, cx=0):
    """outline of a pointed opening, counter-clockwise from bottom left"""
    c = (rise**2-W2**2)/(2*W2); R = W2+c+d; top = math.acos(min(1, c/R)); w = W2+d
    r = [(cx+-c+R*math.cos(a), spring+R*math.sin(a)) for a in np.linspace(0, top, n)]
    return [(cx-w, base-d), (cx+w, base-d)]+r+[(2*cx-x, y) for x, y in r[-2::-1]]
WINP = (.75, 2.95, 1.25)
def wallM(cx, cy, nx, ny):  # local x = along wall, y = up, z = into the room
    n = Vector((nx, ny, 0)).normalized(); up = Vector((0, 0, 1)); u = up.cross(n)
    return Matrix.Translation((cx, cy, 0)) @ Matrix((u, up, n)).transposed().to_4x4()
panes = []
def pane(M, idx):
    P = pointed(*WINP, d=.02); me = bpy.data.meshes.new('pane'); me.from_pydata([(x, y+SILL, -.42) for x, y in P], [], [tuple(range(len(P)))]); me.update()
    uv = me.uv_layers.new(name='UVMap'); co, ro = idx % 7, idx//7
    for l in me.loops:
        v = me.vertices[l.vertex_index].co; uv.data[l.index].uv = ((co+min(.998, max(.002, (v.x+.75)/1.5)))/7, 1-(ro+1-min(.999, max(.001, (v.y-SILL)/4.2)))/2)
    me.transform(M); o = bpy.data.objects.new(f'pane_{idx}', me); col.objects.link(o); panes.append(o)
def bay_wall(M, half, top, idx, arcade=4):
    """one wall panel: two stepped layers of stone, window, mouldings, dado arcade"""
    up = lambda p: [(x, y+SILL) for x, y in p]
    outline = [(-half-.05, 0), (half+.05, 0)]+[((half+.05)*t, SPR+RISE*top(t)+.09) for t in np.linspace(1, -1, 41)]  # runs past the vault so no light leaks
    add(plate([outline, up(pointed(*WINP, d=.24))], .24, .02), 'ashlar', 'walls', M)
    add(plate([[(-1.15, SILL-.4), (1.15, SILL-.4), (1.15, SILL+4.7), (-1.15, SILL+4.7)], up(pointed(*WINP))], .3, .035, 2), 'plain', 'walls', M @ Matrix.Translation((0, 0, -.24)))
    P = up(pointed(*WINP, d=.24)); o = add(sweep([[(x, y, .015) for x, y in P[1:]+P[:1]]], .045), 'plain', 'trim', M, True)
    P = up(pointed(*WINP, d=.09)); add(sweep([[(x, y, -.215) for x, y in P[1:]+P[:1]]], .04), 'plain', 'trim', M, True)
    hood = [(x, y, .03) for x, y in up(pointed(*WINP, d=.36))[2:]]; add(sweep([hood], .035), 'plain', 'trim', M, True)
    # iron saddle bars
    add(sweep([[(-.76, SILL+z, -.40), (.76, SILL+z, -.40)] for z in (.6, 1.2, 1.8, 2.4, 3.0, 3.6)], .009, res=1), 'metal', 'trim', M)
    # string course and dado arcade
    prof = [(0, 0), (0, .16), (.05, .16), (.09, .12), (.09, .09), (.03, .02)]
    vs, fs = [], []
    for s in (-half, half): vs += [(s, SILL-.2+y, x) for x, y in prof]
    n = len(prof); fs = [(i, (i+1) % n, n+(i+1) % n, n+i) for i in range(n)]
    me = bpy.data.meshes.new('sc'); me.from_pydata(vs, [], fs); me.update(); me.flip_normals(); add(me, 'plain', 'trim', M)
    w = 2*(half-.18)/arcade; holes = [pointed(w/2-.07, 1.2, w*.56, base=.48, n=8, cx=-half+.18+w*(i+.5)) for i in range(arcade)]
    add(plate([[(-half+.1, .02), (half-.1, .02), (half-.1, SILL-.2), (-half+.1, SILL-.2)]]+holes, .12, .02, 2), 'plain', 'trim', M @ Matrix.Translation((0, 0, .12)))
    for i in range(arcade+1):
        x = -half+.18+w*i
        for prof2 in [[(.06, .46), (.062, .5), (.045, .52), (.034, .54), (.034, 1.18), (.042, 1.19), (.036, 1.2), (.06, 1.29), (.066, 1.3), (.066, 1.33)]]:
            lathe(prof2, 12, M @ Vector((x, 0, .15)))
    b = plate([[(-half, 0), (half, 0), (half, .46), (-half, .46)]], .36, .02); add(b, 'plain', 'trim', M @ Matrix.Translation((0, 0, .36)))
    if idx is not None: pane(M, idx)

ys = [Y0+BAY*i for i in range(BAYS+1)]
for i in range(BAYS):
    y = ys[i]+BAY/2
    bay_wall(wallM(-HW, y, 1, 0), BAY/2, f, [0, 1, 2, 3][i]); bay_wall(wallM(HW, y, -1, 0), BAY/2, f, [4, 5, 6, 7][i])
V = [(HW*math.cos(math.radians(36*k)), Y1+HW*math.sin(math.radians(36*k))) for k in range(6)]
for k in range(5):
    a, b = V[k], V[k+1]; mx, my = (a[0]+b[0])/2, (a[1]+b[1])/2; half = math.dist(a, b)/2
    bay_wall(wallM(mx, my, -mx, Y1-my), half, f, 8+k, 3)
# west wall with the rose
RC, RR = 5.7, 2.42
Mw = wallM(0, Y0, 0, 1); circ = lambda r, n=96: [(r*math.cos(t), RC+r*math.sin(t)) for t in np.linspace(0, 2*math.pi, n, endpoint=False)]
door = pointed(1.0, 1.75, 1.3)
door = [(x, max(.02, y)) for x, y in door]
outline = [(-HW-.05, 0), (HW+.05, 0)]+[((HW+.05)*t, SPR+RISE*f(t)+.09) for t in np.linspace(1, -1, 81)]
add(plate([outline, circ(RR+.2), door], .3, .02), 'ashlar', 'walls', Mw)
add(plate([circ(RR+.45), circ(RR)], .3, .05, 3), 'plain', 'walls', Mw @ Matrix.Translation((0, 0, -.28)))
for r, w, z in ((RR+.2, .06, .02), (RR+.07, .05, -.22), (RR+.36, .045, .03)): add(sweep([[(x, y, z) for x, y in circ(r)]], w, True), 'plain', 'trim', Mw, True)
for d_, r in ((0, .05), (.14, .04)): P = pointed(1.0, 1.75, 1.3, d=d_); add(sweep([[(x, max(0, y), .02) for x, y in P[1:]+P[:1]]], r), 'plain', 'trim', Mw, True)
me = plate([door], .1); add(me, 'wood', 'trim', Mw @ Matrix.Translation((0, 0, -.16)))
for z in (.7, 1.5, 2.2): add(sweep([[(-.8, z, -.15), (-.1, z, -.15)], [(.1, z, -.15), (.8, z, -.15)]], .022, res=1), 'metal', 'trim', Mw)
add(sweep([[(0, .05, -.15), (0, 2.95, -.15)]], .012, res=1), 'metal', 'trim', Mw)
# vaults
def grid(fn, nu, nv):
    vs = [fn(u, v) for u in np.linspace(-1, 1, nu+1) for v in np.linspace(-1, 1, nv+1)]; fs = []
    for i in range(nu):
        for j in range(nv):
            a, b, c, d = i*(nv+1)+j, i*(nv+1)+j+1, (i+1)*(nv+1)+j+1, (i+1)*(nv+1)+j
            fs += [(a, b, c), (a, c, d)] if (i < nu/2) == (j < nv/2) else [(a, b, d), (b, c, d)]
    me = bpy.data.meshes.new('v'); me.from_pydata(vs, [], fs); me.update(); return me
for i in range(BAYS):
    ym = ys[i]+BAY/2; me = grid(lambda u, v: (HW*u, ym+BAY/2*v, SPR+RISE*f(min(abs(u), abs(v)))), 40, 40)
    if me.polygons[len(me.polygons)//2].normal.z > 0: me.flip_normals()
    smoothby(add(me, 'ashlar', 'walls'), 25)
for k in range(5):
    a, b = Vector((*V[k], 0)), Vector((*V[k+1], 0)); O = Vector((0, Y1, 0)); vs, fs = [], []; n, m = 24, 16
    for i in range(n+1):
        r = i/n
        for j in range(m+1):
            t = 2*j/m-1; p = O+(((a+b)/2+(b-a)/2*t)-O)*r; vs.append((p.x, p.y, SPR+RISE*f(r*abs(t))))
    for i in range(n):
        for j in range(m): q = (i*(m+1)+j, i*(m+1)+j+1, (i+1)*(m+1)+j+1, (i+1)*(m+1)+j); fs.append(q)
    me = bpy.data.meshes.new('w'); me.from_pydata(vs, [], fs); me.update()
    if me.polygons[len(me.polygons)//2].normal.z > 0: me.flip_normals()
    smoothby(add(me, 'ashlar', 'walls'), 40)
T = np.linspace(-1, 1, 49); dz = -.05
ribs = []
for i in range(BAYS):
    ym = ys[i]+BAY/2
    for s in (1, -1): ribs.append([(HW*t, ym+s*BAY/2*t, SPR+RISE*f(t)+dz) for t in T])
for k in range(1, 5): ribs.append([(V[k][0]*(1-r), Y1+(V[k][1]-Y1)*(1-r), SPR+RISE*f(1-r)+dz) for r in np.linspace(0, 1, 25)])
add(sweep(ribs, .085), 'plain', 'trim', smooth=True); add(sweep([[(x, y, z-.07) for x, y, z in R] for R in ribs], .04), 'plain', 'trim', smooth=True)
trans = [[(HW*t, y, SPR+RISE*f(t)+dz) for t in T] for y in ys]
add(sweep(trans, .14), 'plain', 'trim', smooth=True); add(sweep([[(x, y+s, z-.12) for x, y, z in R] for R in trans for s in (-.05, .05)], .045), 'plain', 'trim', smooth=True)
for i in range(BAYS): lathe([(.0, 8.72), (.12, 8.74), (.2, 8.8), (.24, 8.9), (.2, 9.0), (.1, 9.1)], 20, (0, ys[i]+BAY/2, 0))
lathe([(.0, 8.66), (.16, 8.68), (.27, 8.78), (.3, 8.9), (.24, 9.02), (.1, 9.1)], 20, (0, Y1, 0))
# clustered shafts
def shaft(x, y, r, z0=0.0, top=SPR):
    b = z0; lathe([(r*2, b), (r*2, b+.18), (r*1.75, b+.2), (r*1.95, b+.25), (r*1.75, b+.3), (r*1.3, b+.33), (r*1.5, b+.38), (r*1.1, b+.43), (r, b+.46), (r, 2.55), (r*1.22, 2.57), (r*1.22, 2.64), (r, 2.66), (r, top-.5), (r*1.18, top-.49), (r*1.18, top-.45), (r*.98, top-.43), (r*1.08, top-.3), (r*1.45, top-.17), (r*1.85, top-.1), (r*2.05, top-.09), (r*2.05, top-.02), (r*1.85, top)], 20, (x, y, 0))
    for j in range(8):     # crocket leaves on the capital
        a = j*math.pi/4; P = [(x+math.cos(a)*q, y+math.sin(a)*q, top+z) for q, z in ((r*1.05, -.42), (r*1.12, -.32), (r*1.45, -.2), (r*1.95, -.13), (r*2.1, -.17), (r*1.95, -.2))]
        add(sweep([P], r*.2, res=2), 'plain', 'trim', smooth=True)
for y in ys:
    for s in (-1, 1):
        shaft(s*(HW-.12), y, .13)
        for d in (-.21, .21): shaft(s*(HW-.03), y+d, .075)
for k in range(1, 5): shaft(V[k][0]*.965, Y1+(V[k][1]-Y1)*.965, .095)
# floor, steps
def box(x0, x1, y0, y1, z0, z1, k, g, bev=.012):
    me = bpy.data.meshes.new('b'); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: v.co = ((x0+x1)/2+v.co.x*(x1-x0), (y0+y1)/2+v.co.y*(y1-y0), (z0+z1)/2+v.co.z*(z1-z0))
    if bev: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bev, segments=2, affect='EDGES', profile=.5)
    bm.to_mesh(me); bm.free(); return add(me, k, g)
me = bpy.data.meshes.new('fl'); me.from_pydata([(-4.3, Y0-.4, 0), (4.3, Y0-.4, 0), (4.3, Y1+.2, 0), (-4.3, Y1+.2, 0)], [], [(0, 1, 2, 3)]); me.update(); add(me, 'floor', 'floor')
for h_, d_ in ((.13, 0), (.26, .34)):
    P = [(4.2, Y1-.35+d_)]+[(4.25*math.cos(t), Y1+4.25*math.sin(t)) for t in np.linspace(0, math.pi, 21)]+[(-4.2, Y1-.35+d_)]
    me = plate([P], .13, .015, 2); me.transform(Matrix.Translation((0, 0, h_))); add(me, 'plain' if h_ < .2 else 'floor', 'trim' if h_ < .2 else 'floor')
# altar table in the apse
box(-.95, .95, 7.0, 7.7, 1.16, 1.28, 'plain', 'trim', .02); box(-.8, .8, 7.1, 7.6, .26, 1.16, 'plain', 'trim')
# plinths
def plinth(x, y, top=1.12, r=.185):
    q = 1/math.cos(math.pi/8); lathe([(p*q, z) for p, z in ((r*1.5, 0), (r*1.5, .1), (r*1.36, .13), (r*1.2, .17), (r*1.06, .2), (r, .24), (r*.94, top-.16), (r*1.0, top-.14), (r*.98, top-.12), (r*1.16, top-.07), (r*1.22, top-.05), (r*1.22, top-.012), (r*1.19, top))], 8, (x, y, 0), smooth=False, rot=.5)
plinth(*HEAD)
for p in CHOIR: plinth(*p)
# the bestiary table
tx, ty, tl = TABLE; box(tx-.3, tx+.3, ty-tl/2, ty+tl/2, .98, 1.08, 'plain', 'trim', .02); box(tx-.24, tx+.24, ty-tl/2+.08, ty+tl/2-.08, .92, .98, 'plain', 'trim', .02)
box(tx-.17, tx+.12, ty-tl/2+.2, ty+tl/2-.2, .0, .92, 'plain', 'trim')
n = 8; w = (tl-.4)/n
Mt = wallM(tx+.12, ty, 1, 0); hl = tl/2-.18
add(plate([[(-hl, .1), (hl, .1), (hl, .92), (-hl, .92)]]+[pointed(w/2-.045, .5, w*.4, base=.17, n=8, cx=-(tl-.4)/2+w*(i+.5)) for i in range(n)], .07, .012, 2), 'plain', 'trim', Mt @ Matrix.Translation((0, 0, .075)))
# choir stalls
for s in (-1, 1):
    X = lambda a: s*a
    bx = lambda a, b, *r: box(min(s*a, s*b), max(s*a, s*b), *r, 'wood', 'trim', .008)
    y0, y1 = .55, 4.45
    bx(2.75, 3.25, y0, y1, .5, .55); bx(3.2, 3.26, y0, y1, .1, 1.62); bx(3.14, 3.34, y0-.03, y1+.03, 1.62, 1.68); bx(2.78, 2.84, y0, y1, .1, .5); bx(2.6, 3.36, y0-.05, y1+.05, 0, .1)
    N = 6; ww = (y1-y0)/N
    for i in range(N+1):
        y = y0+ww*i; bx(2.78, 3.2, y-.025, y+.025, .1, .86); bx(2.74, 3.2, y-.04, y+.04, .86, .91)
        o = lathe([(.02, .91), (.035, .93), (.022, .96), (.045, 1.0), (.03, 1.05), (.0, 1.08)], 10, (s*2.8, y, 0), 'wood')
    M = wallM(s*3.2, (y0+y1)/2, -s, 0)
    add(plate([[(-(y1-y0)/2, .95), ((y1-y0)/2, .95), ((y1-y0)/2, 1.6), (-(y1-y0)/2, 1.6)]]+[[(x, y+.98) for x, y in pointed(ww/2-.06, .3, .25, n=8, cx=-(y1-y0)/2+ww*(i+.5))] for i in range(N)], .03, .008, 1), 'wood', 'trim', M @ Matrix.Translation((0, 0, .03)))
# candles
flames = []
def candle(x, y, z, h_=.16, r=.016):
    lathe([(r, z), (r, z+h_-.004), (r*.8, z+h_), (r*.3, z+h_-.004)], 14, (x, y, 0), 'wax'); lathe([(.0016, z+h_-.005), (.0012, z+h_+.012)], 6, (x, y, 0), 'metal'); flames.append((x, y, z+h_+.012))
def standard(x, y, H_, z0=0):
    p = [(.16, 0), (.16, .02), (.13, .04), (.06, .07), (.03, .12), (.045, .15), (.022, .19), (.016, .3), (.016, H_*.5-.05), (.034, H_*.5-.02), (.034, H_*.5+.02), (.016, H_*.5+.05), (.014, H_-.12), (.03, H_-.09), (.02, H_-.06), (.03, H_-.03), (.075, H_-.012), (.08, H_), (.022, H_-.004), (.022, H_+.03), (.017, H_+.03)]
    lathe([(r, z+z0) for r, z in p], 20, (x, y, 0), 'metal'); candle(x, y, z0+H_+.01, .2, .017)
for x, y, h_ in ((-.72, -.55, 1.34), (.72, -.55, 1.34), (-1.0, -.1, 1.55), (1.0, -.1, 1.55), (-1.95, 2.5, 1.5), (1.95, 2.5, 1.5), (-1.5, 3.1, 1.75), (1.5, 3.1, 1.75)): standard(x, y, h_)
for x in (-.7, -.45, .45, .7): standard(x, 7.35, .42+.14*(abs(x) < .5), 1.28)
for i, y in enumerate((ty-tl/2+.1, ty+tl/2-.1)): standard(tx-.16, y, .3, 1.08)
def corona(y, z, r):
    add(sweep([[(r*math.cos(t), y+r*math.sin(t), z+q) for t in np.linspace(0, 2*math.pi, 64, endpoint=False)] for q in (0, .1)], .012, True), 'metal', 'trim', smooth=True)
    for i in range(12):
        t = i*math.pi/6; x, yy = r*math.cos(t), y+r*math.sin(t); lathe([(.008, z), (.008, z+.1), (.04, z+.115), (.042, z+.125), (.014, z+.12)], 12, (x, yy, 0), 'metal'); candle(x, yy, z+.12, .11, .012)
    add(sweep([[(r*math.cos(t), y+r*math.sin(t), z+.05), (0, y, z+1.3)] for t in (0, math.pi*2/3, math.pi*4/3)]+[[(0, y, z+1.3), (0, y, 9.0)]], .006, res=1), 'metal', 'trim')
corona(1.5, 4.3, .8); corona(-5.5, 4.3, .8)

# join groups, light UVs
def hidden(o):
    """drops the faces nobody in the chapel can see, so the light map is spent on those they can"""
    from mathutils.bvhtree import BVHTree
    dg = bpy.context.evaluated_depsgraph_get(); eyes = [Vector((x, y, z)) for y in (-8.3, -6.6, -4.9, -3.4, -1.9, -.4, 1.2, 2.7, 4.2, 5.6, 7.9) for x in (-3.0, -1.5, 0, 1.5, 3.0) for z in (.35, 1.7, 5.4) if y < 6 or abs(x) < 2.0]
    bm = bmesh.new(); bm.from_mesh(o.data); bm.faces.ensure_lookup_table(); tree = SCENE; dead = []
    for f_ in bm.faces:
        c = f_.calc_center_median(); n_ = f_.normal; pts = [c]+[c.lerp(l.vert.co, .85) for l in f_.loops]
        if f_.calc_area() > .02:   # big faces may show only through an arcade: look at many spots on them
            tri = [l.vert.co for l in f_.loops]; rg = np.random.default_rng(f_.index)
            for _ in range(int(min(220, 20+f_.calc_area()*260))):
                k_ = int(rg.integers(1, len(tri)-1)); a_, b_ = sorted(rg.random(2)); pts.append(tri[0]*a_+tri[k_]*(b_-a_)+tri[k_+1]*(1-b_))
        seen = False
        for q in pts:
            q = q+n_*.004
            for e_ in sorted(eyes, key=lambda e: (e-q).length_squared):
                d = e_-q
                if d.dot(n_) <= 0: continue
                if tree.ray_cast(q, d.normalized(), d.length)[0] is None: seen = True; break
            if seen: break
        if not seen: dead.append(f_)
    print(o.name, 'hidden faces', len(dead), 'of', len(bm.faces), flush=True); 
    # they stay in the bake as a separate object, so the walls still keep the sky out
    keep = [f_.index for f_ in dead]; bk = bpy.data.objects.new(o.name+'_back', o.data.copy()); col.objects.link(bk); b2 = bmesh.new(); b2.from_mesh(bk.data); b2.faces.ensure_lookup_table(); ks = set(keep)
    bmesh.ops.delete(b2, geom=[f_ for f_ in b2.faces if f_.index not in ks], context='FACES'); b2.to_mesh(bk.data); b2.free()
    bmesh.ops.delete(bm, geom=dead, context='FACES'); bm.to_mesh(o.data); bm.free()
def scene_tree():
    from mathutils.bvhtree import BVHTree
    vs, fs = [], []
    for obs in groups.values():
        for o in obs:
            b = len(vs); vs += [v.co.copy() for v in o.data.vertices]; fs += [[b+i for i in p.vertices] for p in o.data.polygons]
    return BVHTree.FromPolygons(vs, fs)
SCENE = scene_tree()
out = {}
for g, obs in groups.items():
    for o in bpy.context.view_layer.objects: o.select_set(False)
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]; bpy.ops.object.join(); o = bpy.context.object; o.name = g; out[g] = o
    hidden(o)
    lu = o.data.uv_layers.new(name='Light'); o.data.uv_layers.active = lu
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=.0012 if g != 'floor' else .004, area_weight=0, correct_aspect=True, scale_to_bounds=False); bpy.ops.object.mode_set(mode='OBJECT')
    print(g, len(o.data.polygons), [m.name for m in o.data.materials], flush=True)
for o in panes: o.select_set(False)
# glass
gm = bpy.data.materials.new('glass'); gm.use_nodes = True; n = gm.node_tree; n.nodes.clear()
im = bpy.data.images.load(str(WIN)); t = n.nodes.new('ShaderNodeTexImage'); t.image = im; tr = n.nodes.new('ShaderNodeBsdfTransparent'); tl_ = n.nodes.new('ShaderNodeBsdfTranslucent'); mx = n.nodes.new('ShaderNodeMixShader'); mo = n.nodes.new('ShaderNodeOutputMaterial')
g_ = n.nodes.new('ShaderNodeVectorMath'); g_.operation = 'SCALE'; g_.inputs['Scale'].default_value = 1.9
n.links.new(t.outputs[0], g_.inputs[0]); n.links.new(g_.outputs[0], tr.inputs[0]); n.links.new(g_.outputs[0], tl_.inputs[0]); mx.inputs[0].default_value = .25; n.links.new(tr.outputs[0], mx.inputs[1]); n.links.new(tl_.outputs[0], mx.inputs[2]); n.links.new(mx.outputs[0], mo.inputs[0])
for o in panes: o.data.materials.append(gm)
# rose stand-in (the site draws the living one)
me = bpy.data.meshes.new('rose'); C_ = circ(RR+.03); me.from_pydata([Mw @ Vector((x, y, -.42)) for x, y in C_], [], [tuple(range(len(C_)))]); me.update(); ro = bpy.data.objects.new('roseglass', me); col.objects.link(ro)
rm = bpy.data.materials.new('rg'); rm.use_nodes = True; e = rm.node_tree.nodes['Principled BSDF']; e.inputs['Base Color'].default_value = (0, 0, 0, 1); e.inputs['Emission Color'].default_value = (.35, .3, .75, 1); e.inputs['Emission Strength'].default_value = 1.6 if WHEN == 'day' else .03; me.materials.append(rm)
if JOB == 'bake' and WHEN == 'day':
    bpy.ops.object.select_all(action='DESELECT')
    for o in [*out.values(), *panes]: o.select_set(True)
    # plain stand-ins, each a different colour, so packing keeps them apart; the site puts the real stone on
    stand = {}
    for i, k in enumerate(mats):
        stand[k] = bpy.data.materials.new(k+'_'); stand[k].use_nodes = True; stand[k].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (i/8, 1-i/8, .5, 1)
    for o in out.values():
        for i, m in enumerate(o.data.materials): o.data.materials[i] = stand[m.name]
    bpy.ops.export_scene.gltf(filepath=str(OUT/'chapel.glb'), export_format='GLB', use_selection=True, export_materials='EXPORT', export_normals=True, export_tangents=False, export_yup=True, export_apply=False)
    for o in out.values():
        for i, m in enumerate(o.data.materials): o.data.materials[i] = mats[m.name[:-1]]
    json.dump({'flames': flames, 'head': HEAD, 'choir': CHOIR, 'table': TABLE, 'rose': [RC, RR, Y0], 'plinth': 1.12, 'tableTop': 1.08}, open(OUT/'chapel.json', 'w'))
# light
AZ = Vector((-math.cos(math.radians(32)), -.27, -math.sin(math.radians(32)))).normalized()
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']
def light(kind, name, energy, colr, **k):
    l = bpy.data.lights.new(name, kind); l.energy = energy; l.color = colr
    for a, b in k.items(): setattr(l, a, b)
    o = bpy.data.objects.new(name, l); col.objects.link(o); return o
if WHEN == 'day':
    bg.inputs[0].default_value = (.62, .78, 1, 1); bg.inputs[1].default_value = 9
    s = light('SUN', 'sun', 42, (1, .86, .66), angle=math.radians(.35)); s.rotation_mode = 'QUATERNION'; s.rotation_quaternion = AZ.to_track_quat('-Z', 'Y')
else:
    bg.inputs[0].default_value = (.12, .22, .6, 1); bg.inputs[1].default_value = .55
    for i, p in enumerate(flames): o = light('POINT', f'c{i}', 5.0 if i < 14 else 2.6, (1, .56, .22), shadow_soft_size=.03); o.location = (p[0], p[1], p[2]+.03)
sc.render.engine = 'CYCLES'; cy = sc.cycles; pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices()
for d in pr.devices: d.use = d.type != 'CPU'
cy.device = 'GPU'; cy.max_bounces = 10; cy.diffuse_bounces = 8; cy.transparent_max_bounces = 16; cy.sample_clamp_indirect = 12; cy.use_denoising = True; cy.denoiser = 'OPENIMAGEDENOISE'
sc.view_settings.view_transform = 'AgX'
if JOB == 'preview':
    cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); col.objects.link(co); sc.camera = co; cam.clip_start = .01
    cy.samples = 160; sc.render.resolution_x, sc.render.resolution_y = 1100, 720; sc.view_settings.exposure = 0 if WHEN == 'day' else 2.2
    for nm, a, b, le in (('a', (0.9, -5.2, 1.7), (0, 3, 2.7), 22), ('b', (0, .6, 1.62), (0, -9, 4.2), 24), ('c', (-.9, -5.2, 1.5), (-4, -6.1, 1.9), 26)):
        co.location = a; co.rotation_mode = 'QUATERNION'; co.rotation_quaternion = (Vector(b)-Vector(a)).to_track_quat('-Z', 'Y'); cam.lens = le
        sc.render.filepath = str(OUT/f'chapel_{WHEN}_{nm}.png'); bpy.ops.render.render(write_still=True)
else:
    cy.samples = 512; sc.render.bake.margin = 6; sc.render.bake.use_pass_color = False; sc.render.bake.use_pass_direct = sc.render.bake.use_pass_indirect = True
    for g, o in out.items():
        N = 4096 if g != 'floor' else 2048; img = bpy.data.images.new(g, N, N, float_buffer=True, alpha=True)
        for m in o.data.materials:
            nt = m.node_tree; tn = nt.nodes.get('BAKE') or nt.nodes.new('ShaderNodeTexImage'); tn.name = 'BAKE'; tn.image = img; uvn = nt.nodes.get('BUV') or nt.nodes.new('ShaderNodeUVMap'); uvn.name = 'BUV'; uvn.uv_map = 'Light'; nt.links.new(uvn.outputs[0], tn.inputs[0]); nt.nodes.active = tn
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.object.bake(type='DIFFUSE', uv_layer='Light', margin=6)
        a = np.empty(N*N*4, np.float32); img.pixels.foreach_get(a); np.save(OUT/f'lm_{g}_{WHEN}.npy', a.reshape(N, N, 4)[::-1].astype(np.float16)); print('baked', g, WHEN, flush=True)
