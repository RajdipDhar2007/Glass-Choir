"""Draws the chapel's stained glass: eight nave lancets (six of them carry the bestiary) and five apse lancets.
Each window is a map of glass cells; leads are the seams between cells, so every colour change is a real piece of glass.
Run: py -3.13 tools/assets/windows.py <creatures dir> <out dir>"""
import sys, numpy as np, cv2, trimesh
from pathlib import Path
SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2]); OUT.mkdir(parents=True, exist_ok=True)
W, H = 512, 1434                      # one lancet, 1.5 m x 4.2 m
S = 2                                  # supersample
w, h = W*S, H*S
yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
px = w/1.5                             # pixels per metre
X = (xx-w/2)/px; Y = (h-yy)/px         # metres, origin at sill centre
C = dict(cobalt='#1746b8', deep='#0c2a86', sky='#4f93e6', ruby='#b3101f', wine='#7a0a1c', amber='#f0a11a', gold='#ffcf4a',
         emerald='#12804a', leaf='#3aa866', violet='#6a35a6', rose='#d8547a', opal='#f3ead2', teal='#13838c', smoke='#a9b8bd')
C = {k: np.array([int(v[i:i+2],16)/255 for i in (1,3,5)], np.float32)**2.2 for k, v in C.items()}

def arch(X, Y, W2=.75, spring=2.95, rise=1.25):
    c = (rise**2-W2**2)/(2*W2); R = W2+c
    return np.where(Y < spring, W2-np.abs(X), R-np.hypot(np.abs(X)+c, Y-spring))   # distance inside
def silhouette(name, cx, cy, size):
    m = trimesh.load(SRC/f'{name}.glb', force='mesh'); v = m.vertices[:, :2]
    lo, hi = v.min(0), v.max(0); s = size/max(hi[0]-lo[0], (hi[1]-lo[1])*1.05)
    p = (v-(lo+hi)/2)*s+[cx, cy]; q = np.stack([p[:, 0]*px+w/2, h-p[:, 1]*px], 1)
    im = np.zeros((h, w), np.uint8)
    for t in m.faces: cv2.fillConvexPoly(im, np.round(q[t]*8).astype(np.int32), 255, shift=3)
    return im > 0

class Glass:
    def __init__(s, seed):
        s.id = np.zeros((h, w), np.int32); s.col = [C['cobalt']]; s.r = np.random.default_rng(seed)
    def add(s, mask, colours, key=None):
        """key: integer cell map inside the mask; colours: list cycled by key"""
        key = np.zeros((h, w), np.int32) if key is None else key.astype(np.int32)
        u, inv = np.unique(key[mask], return_inverse=True); base = len(s.col)
        for k in u:
            c = colours[int(k) % len(colours)]; c = C[c] if isinstance(c, str) else c
            s.col.append(c*s.r.uniform(.72, 1.22)*s.r.uniform(.94, 1.06, 3))
        s.id[mask] = base+inv.reshape(-1)
    def shards(s, mask, colours, size, seed=0):
        n = int(4.6*1.6/size**2); r = np.random.default_rng(seed)
        P = np.stack([r.uniform(-.8, .8, n), r.uniform(-.1, 4.4, n)], 1)
        from scipy.spatial import cKDTree
        k = np.zeros((h, w), np.int32); k[mask] = cKDTree(P).query(np.stack([X[mask], Y[mask]], 1))[1]
        perm = r.integers(0, 997, n); s.add(mask, colours, k*0+0 if n == 0 else np.where(mask, k*1, 0)*1 + 0)
    def done(s, lead=.0075):
        i = s.id; e = np.zeros((h, w), np.uint8)
        e[:, 1:] |= (i[:, 1:] != i[:, :-1]); e[1:] |= (i[1:] != i[:-1])
        d = cv2.distanceTransform(1-e, cv2.DIST_L2, 5)/px
        rgb = np.stack(s.col).astype(np.float32)[i]
        n = lambda sx, sy, a: cv2.normalize(cv2.GaussianBlur(s.r.standard_normal((h//2, w//2)).astype(np.float32), (0, 0), sx, sigmaY=sy), None, -a, a, cv2.NORM_MINMAX)
        streak = cv2.resize(n(3, 40, .32)+n(30, 14, .3)+n(1.2, 1.2, .1), (w, h))
        rgb *= np.exp(streak)[..., None]
        rgb *= (.62+.38*np.clip(d/.035, 0, 1))[..., None]            # grime gathers at the leads
        a = np.clip((d-lead)/.003+.5, 0, 1)
        ins = arch(X, Y); a *= np.clip((ins-.02)/.004, 0, 1)
        rgb = rgb*a[..., None]+np.array([.004, .004, .005])*(1-a[..., None])
        rgb = cv2.resize(rgb, (W, H), interpolation=cv2.INTER_AREA); a = cv2.resize(a, (W, H), interpolation=cv2.INTER_AREA)
        return np.clip(rgb, 0, 1)**(1/2.2), a

def border(g, cols, wd=.13):
    ins = arch(X, Y); m = ins < wd
    side = np.where(Y < 2.95, np.floor(Y/.17), 100+np.floor(np.degrees(np.arctan2(Y-2.95, np.abs(X)+.3))/6))
    g.add(m, cols, side*2+(X > 0)); m2 = (ins >= wd) & (ins < wd+.028); g.add(m2, ['opal', 'gold'], np.floor(Y/.36)*2+(X > 0))
    return ins >= wd+.028
def diaper(g, m, cols, a=.2):
    u, v = np.floor((X/ (a*.62)+Y/a)), np.floor((Y/a-X/(a*.62))); g.add(m, cols, (u+500)*1000+(v+500)*7+((u+v) % 3))
def ring(g, m, cx, cy, r0, r1, n, cols, ph=0):
    r = np.hypot(X-cx, Y-cy); t = np.floor((np.arctan2(Y-cy, X-cx)/(2*np.pi)+ph) * n) % n
    g.add(m & (r >= r0) & (r < r1), cols, t)
def rosette(g, m, cx, cy, R, pal):
    a = np.arctan2(Y-cy, X-cx); r = np.hypot(X-cx, Y-cy)/R
    ring(g, m, cx, cy, .86*R, R, 24, [pal[3], pal[0]]); g.add(m & (r < .86), [pal[1]], np.floor((a/(2*np.pi)+.5)*8))
    for k, (rad, off, sz, c) in enumerate([(.55, 0, .29, pal[2]), (.33, .5, .2, pal[3])]):
        for j in range(8):
            t = (j+off)*np.pi/4; g.add(m & (np.hypot(X-cx-rad*R*np.cos(t), Y-cy-rad*R*np.sin(t)) < sz*R), [c], np.zeros((h, w))+j)
    g.add(m & (r < .17), [pal[4]])

def creature(name, seed, bg, body, field, size=1.0, eye=None):
    g = Glass(seed); m = border(g, [field[0], field[1], 'gold'])
    diaper(g, m, field)
    cy = 1.95; R = .53
    for y in (.52, 3.42): rosette(g, m, 0, y, .4 if y < 1 else .36, [field[0], bg[0], body[0], 'gold', 'opal'])
    for y in (1.18, 2.72):
        for x in (-.42, .42): ring(g, m, x, y, .06, .13, 8, ['gold', 'opal']); ring(g, m, x, y, 0, .06, 1, ['ruby'])
    ring(g, m, 0, cy, R+.045, R+.12, 28, ['ruby', 'gold', 'ruby', 'opal']); ring(g, m, 0, cy, R, R+.045, 14, ['opal'])
    disc = m & (np.hypot(X, Y-cy) < R)
    g.shards(disc, bg, .17, seed+1)
    if 'sea' in bg: pass
    ground = disc & (Y < cy-.30+.03*np.sin(X*14)); g.shards(ground, ['emerald', 'leaf', 'teal'], .12, seed+3)
    sil = silhouette(name, 0, cy-.0, size) & disc; g.shards(sil, body, .13, seed+2)
    return g.done()
def geometric(seed, pal, field):
    g = Glass(seed); m = border(g, [field[0], pal[2], 'gold']); diaper(g, m, field, .17)
    for i, y in enumerate((.62, 1.55, 2.48, 3.36)):
        R = .47 if i < 3 else .37; rosette(g, m, 0, y, R, pal[i % 2:]+pal[:i % 2] if i % 2 else pal)
        if i < 3:
            for x in (-.45, .45): ring(g, m, x, y+.465, 0, .1, 6, ['gold', 'opal', pal[0]])
    return g.done()
wins = [
 creature('songbird', 1, ['sky', 'cobalt', 'sky', 'opal'], ['ruby', 'rose', 'amber'], ['cobalt', 'deep', 'violet'], .86),
 creature('seal', 2, ['teal', 'sky', 'teal'], ['opal', 'smoke', 'sky'], ['emerald', 'cobalt', 'teal'], .95),
 creature('alligator', 3, ['amber', 'gold', 'opal'], ['emerald', 'leaf', 'emerald'], ['ruby', 'wine', 'cobalt'], 1.02),
 geometric(4, ['cobalt', 'ruby', 'amber', 'gold', 'opal'], ['deep', 'cobalt', 'emerald']),
 creature('elephant', 5, ['rose', 'amber', 'gold'], ['smoke', 'opal', 'violet'], ['deep', 'violet', 'cobalt'], .92),
 creature('cat', 6, ['cobalt', 'deep', 'violet'], ['amber', 'gold', 'opal'], ['ruby', 'cobalt', 'wine'], .86),
 creature('spermwhale', 7, ['cobalt', 'deep', 'teal'], ['smoke', 'opal', 'sky'], ['teal', 'emerald', 'deep'], 1.0),
 geometric(8, ['ruby', 'cobalt', 'opal', 'gold', 'emerald'], ['wine', 'ruby', 'violet'])]
for i, (a, f) in enumerate([('violet', ['deep', 'cobalt', 'violet']), ('ruby', ['cobalt', 'deep', 'ruby']), ('cobalt', ['ruby', 'cobalt', 'wine']), ('emerald', ['cobalt', 'deep', 'emerald']), ('rose', ['deep', 'violet', 'cobalt'])]):
    wins.append(geometric(20+i, [a, 'cobalt' if a != 'cobalt' else 'deep', 'ruby' if a != 'ruby' else 'amber', 'gold', 'opal'], f))
wins += [geometric(30, ['cobalt', 'ruby', 'amber', 'gold', 'opal'], ['deep', 'cobalt', 'emerald'])]*0
cols = 7; atlas = np.zeros((2*H, cols*W, 3), np.float32)
for i, (rgb, a) in enumerate(wins): atlas[(i//cols)*H:(i//cols+1)*H, (i % cols)*W:(i % cols+1)*W] = rgb
im = (atlas[..., ::-1]*255+.5).astype(np.uint8); cv2.imwrite(str(OUT/'windows.png'), im)
