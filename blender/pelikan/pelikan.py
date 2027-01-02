"""Pelikan auf dem Fahrrad - komplette Szene per Skript (Blender 5.x).

  python pelikan.py --blend pelikan.blend            nur Szene speichern
  python pelikan.py --frames 1-336 --out frames/     Bilder rendern
In Blender: blender -b -P pelikan.py -- --blend pelikan.blend
Einheiten: Meter. Fahrtrichtung +X, links +Y, oben +Z.
"""
import argparse, math, os, sys, warnings
import bpy
import numpy as np
from mathutils import Matrix, Vector
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes

warnings.filterwarnings("ignore", category=DeprecationWarning)
rng = np.random.default_rng(7)
FPS, NF = 24, 336
SHOTS = [(1, 112), (113, 200), (201, 256), (257, 336)]
WR = 0.30                                   # Radradius
CRANK_T = 32                                # Bilder je Kurbelumdrehung
GEAR = 2.25
VEL = 2 * math.pi * WR * GEAR / CRANK_T     # Meter je Bild
GRAS_X = [(-9, 75)]                         # Bereiche mit ausmodelliertem Gras
A = np.array

# ------------------------------------------------------------------ Helfer
def smooth(x, a=0.0, b=1.0):
    x = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return x * x * (3 - 2 * x)

def norm(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)

def link(ob, parent=None):
    bpy.context.scene.collection.objects.link(ob)
    if parent: ob.parent = parent
    return ob

def empty(name, parent=None):
    return link(bpy.data.objects.new(name, None), parent)

def mesh(name, v, f, mats, parent=None, col=None, uv=None, w=None, arm=None, fm=None, flat=False):
    """v: Nx3, f: Flaechen, col: Nx3, uv: Nx2, w: {Knochen: Gewichte}, fm: Materialindex je Flaeche"""
    me = bpy.data.meshes.new(name)
    v = np.asarray(v, float)
    me.from_pydata(v.tolist(), [], [list(map(int, q)) for q in f])
    for m in (mats if isinstance(mats, (list, tuple)) else [mats]): me.materials.append(m)
    me.polygons.foreach_set("use_smooth", [not flat] * len(me.polygons))
    if fm is not None: me.polygons.foreach_set("material_index", list(map(int, fm)))
    if col is not None:
        a = me.color_attributes.new("Col", 'FLOAT_COLOR', 'POINT')
        a.data.foreach_set("color", np.c_[col, np.ones(len(v))].astype('f4').ravel())
    if uv is not None:
        idx = np.empty(len(me.loops), 'i4'); me.loops.foreach_get("vertex_index", idx)
        me.uv_layers.new(name="UV").data.foreach_set("uv", np.asarray(uv, 'f4')[idx].ravel())
    me.update()
    ob = link(bpy.data.objects.new(name, me), parent)
    if arm is not None:
        for b, ww in w.items():
            g = ob.vertex_groups.new(name=b)
            q = np.round(np.broadcast_to(ww, len(v)) * 60).astype(int)
            for k in np.unique(q):
                if k: g.add(np.nonzero(q == k)[0].tolist(), k / 60, 'REPLACE')
        ob.modifiers.new("Armature", 'ARMATURE').object = arm
        ob.parent = arm
    return ob

class Build:
    """sammelt Teile zu einem Mesh mit mehreren Materialien"""
    def __init__(s): s.v, s.f, s.m, s.n = [], [], [], 0
    def add(s, v, f, m=0):
        v = np.asarray(v, float); s.v.append(v)
        s.f += [[i + s.n for i in q] for q in f]; s.m += [m] * len(f); s.n += len(v); return s
    def tube(s, pts, r, m=0, n=12, closed=False):
        return s.add(*tube(pts, r, n, closed), m)
    def done(s, name, mats, parent=None, **k):
        return mesh(name, np.vstack(s.v), s.f, mats, parent, fm=s.m, **k)

def grid_faces(rows, cols, wrap=False, off=0):
    c = cols if wrap else cols - 1
    return [[off + i * cols + j, off + i * cols + (j + 1) % cols,
             off + (i + 1) * cols + (j + 1) % cols, off + (i + 1) * cols + j]
            for i in range(rows - 1) for j in range(c)]

def tube(pts, r, n=12, closed=False):
    p = np.asarray(pts, float); N = len(p); r = np.broadcast_to(r, N)
    t = np.roll(p, -1, 0) - np.roll(p, 1, 0) if closed else np.gradient(p, axis=0)
    t = norm(t)
    u = np.cross(t[0], [0, 1, 0] if abs(t[0][1]) < .9 else [1, 0, 0]); u /= np.linalg.norm(u)
    a = np.linspace(0, 2 * np.pi, n, endpoint=False); V = []
    for i in range(N):
        u = norm(u - t[i] * (u @ t[i])); b = np.cross(t[i], u)
        V.append(p[i] + r[i] * (np.cos(a)[:, None] * u + np.sin(a)[:, None] * b))
    V = np.vstack(V); F = grid_faces(N, n, True)
    if closed: F += [[(N - 1) * n + j, (N - 1) * n + (j + 1) % n, (j + 1) % n, j] for j in range(n)]
    else: F += [list(range(n))[::-1], list(range((N - 1) * n, N * n))]
    return V, F

def spline(pts, n=40):
    """Catmull-Rom"""
    p = np.asarray(pts, float); p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]]); o = []
    for x in np.linspace(0, len(p) - 3 - 1e-6, n):
        i = int(x); t = x - i; a, b, c, d = p[i:i + 4]
        o.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return A(o)

def sphere(c, r, n=16, m=24):
    r = np.broadcast_to(r, 3); th = np.linspace(0, np.pi, n); ph = np.linspace(0, 2 * np.pi, m, endpoint=False)
    T, P = np.meshgrid(th, ph, indexing='ij')
    v = np.stack([np.sin(T) * np.cos(P), np.sin(T) * np.sin(P), np.cos(T)], -1).reshape(-1, 3)
    return v * r + c, [q[::-1] for q in grid_faces(n, m, True)]

def circle(c, r, n=64, a0=0, a1=2 * np.pi, y=0, end=False):
    a = np.linspace(a0, a1, n, endpoint=end)
    return np.c_[c[0] + r * np.cos(a), np.full(n, y), c[1] + r * np.sin(a)]

def box(c, s):
    c, s = A(c, float), A(s, float) / 2
    v = A([[x, y, z] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]) * s + c
    return v, [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]

# ------------------------------------------------------------------ Materialien
class Mat:
    def __init__(s, name, col=(.8, .8, .8), rough=.5, **k):
        s.m = bpy.data.materials.new(name); s.m.use_nodes = True
        s.t = s.m.node_tree; s.p = s.t.nodes['Principled BSDF']
        s.set('Base Color', col); s.set('Roughness', rough)
        for a, b in k.items(): s.set(a.replace('_', ' '), b)
    def set(s, i, v):
        if hasattr(v, 'links'): s.t.links.new(v, s.p.inputs[i]); return
        if isinstance(v, tuple) and len(v) == 3 and 'Radius' not in i: v = (*v, 1)
        s.p.inputs[i].default_value = v
    def n(s, typ, out=0, inp=None, **props):
        nd = s.t.nodes.new('ShaderNode' + typ)
        for a, b in props.items(): setattr(nd, a, b)
        for a, b in (inp or {}).items():
            if hasattr(b, 'links'): s.t.links.new(b, nd.inputs[a])
            else: nd.inputs[a].default_value = b
        nd_out = nd.outputs[out]; return nd_out
    def noise(s, scale, detail=4, vec=None, rough=.55, **k):
        i = {'Scale': scale, 'Detail': detail, 'Roughness': rough}
        if vec is not None: i['Vector'] = vec
        return s.n('TexNoise', 0, i, **k)
    def math(s, op, a, b=0.0, c=0.0): return s.n('Math', 0, {0: a, 1: b, 2: c}, operation=op)
    def ramp(s, fac, stops, interp='LINEAR'):
        nd = s.t.nodes.new('ShaderNodeValToRGB'); s.t.links.new(fac, nd.inputs[0]); r = nd.color_ramp
        r.interpolation = interp
        while len(r.elements) < len(stops): r.elements.new(.5)
        for e, (p, c) in zip(r.elements, stops): e.position = p; e.color = (*c, 1)
        return nd.outputs[0]
    def mix(s, f, a, b, mode='MIX'):
        fx = lambda c: (*c, 1) if isinstance(c, tuple) and len(c) == 3 else c
        return s.n('Mix', 2, {0: f, 6: fx(a), 7: fx(b)}, data_type='RGBA', blend_type=mode)
    def bump(s, h, strength=.3, dist=.01):
        s.set('Normal', s.n('Bump', 0, {'Height': h, 'Strength': strength, 'Distance': dist}))
    def pos(s): return s.n('NewGeometry', 0)
    def obj(s): return s.n('TexCoord', 3)
    def attr(s): return s.n('Attribute', 0, attribute_name='Col')

def make_mats():
    M = {}
    def reg(k, *a, **kw): M[k] = Mat(k, *a, **kw); return M[k]
    m = reg('feather', rough=.62, Specular_IOR_Level=.25)
    m.set('Base Color', m.attr())
    uv = m.n('SeparateXYZ', 0, {0: m.n('UVMap', 0)}); uvn = uv.node
    au = m.math('ABSOLUTE', uvn.outputs[0])
    barb = m.math('SINE', m.math('ADD', m.math('MULTIPLY', uvn.outputs[1], 190.), m.math('MULTIPLY', au, -38.)))
    shaft = m.math('LESS_THAN', au, .07)
    m.bump(m.math('ADD', m.math('MULTIPLY', barb, .25), shaft), .3, .0009)
    tr = m.t.nodes.new('ShaderNodeBsdfTranslucent'); mx = m.t.nodes.new('ShaderNodeMixShader'); mx.inputs[0].default_value = .30
    m.t.links.new(m.attr(), tr.inputs[0]); m.t.links.new(m.p.outputs[0], mx.inputs[1]); m.t.links.new(tr.outputs[0], mx.inputs[2])
    m.t.links.new(mx.outputs[0], m.t.nodes['Material Output'].inputs[0])
    m = reg('skin', rough=.45, Subsurface_Weight=.25, Subsurface_Scale=.01, Subsurface_Radius=(1., .4, .2))
    m.set('Base Color', m.attr()); m.bump(m.noise(160, 5, m.obj()), .25, .002)
    m = reg('pouch', rough=.36, Subsurface_Weight=.45, Subsurface_Scale=.025, Subsurface_Radius=(1., .35, .12), Coat_Weight=.15)
    o = m.obj(); st = m.n('Mapping', 0, {'Vector': o, 'Scale': (9., 40., 40.)})
    veins = m.noise(3.2, 6, st, .7)
    m.set('Base Color', m.mix(m.ramp(veins, [(.42, (0, 0, 0)), (.62, (.45, .45, .45))]), m.attr(), (.62, .12, .03)))
    m.bump(veins, .35, .004)
    m = reg('leg', (.85, .27, .04), .42, Subsurface_Weight=.15, Subsurface_Scale=.006)
    vr = m.n('TexVoronoi', 0, {'Vector': m.obj(), 'Scale': 170.}); m.bump(vr, .5, .0015)
    m.set('Base Color', m.mix(m.noise(30, 3, m.obj()), (.95, .36, .06), (.72, .17, .03)))
    reg('eye', rough=.05, Coat_Weight=1.).set('Base Color', M['eye'].attr())
    m = reg('scarf', rough=.85, Sheen_Weight=.5)
    v = m.n('SeparateXYZ', 0, {0: m.n('UVMap', 0)}).node.outputs[1]
    m.set('Base Color', m.mix(m.math('GREATER_THAN', m.math('FRACT', v), .55), (.012, .035, .16), (.86, .84, .78)))
    m.bump(m.n('TexWave', 0, {'Vector': m.obj(), 'Scale': 90., 'Distortion': 1.}), .3, .002)
    m = reg('paint', (.62, .018, .016), .28, Coat_Weight=1., Coat_Roughness=.04, Metallic=.15)
    reg('cream', (.82, .72, .52), .35, Coat_Weight=.6)
    reg('chrome', (.82, .83, .85), .14, Metallic=1.)
    reg('steel', (.35, .35, .37), .32, Metallic=1.)
    reg('chain', (.16, .15, .14), .38, Metallic=1.)
    m = reg('rubber', (.025, .025, .027), .75)
    reg('wall', (.72, .60, .42), .7)
    m = reg('leather', (.34, .12, .035), .42, Coat_Weight=.2); m.bump(m.noise(220, 4, m.obj()), .3, .0015)
    m = reg('wicker', (.55, .33, .13), .6); m.set('Base Color', m.mix(m.noise(60, 3, m.obj()), (.66, .42, .18), (.34, .17, .06)))
    m = reg('fish', (.5, .58, .64), .2, Metallic=.75, Coat_Weight=.5); m.set('Base Color', m.attr())
    m.bump(m.n('TexVoronoi', 0, {'Vector': m.obj(), 'Scale': 210.}), .5, .001)
    reg('red', (.7, .01, .01), .15, Coat_Weight=1.)
    reg('lamp', (1, .95, .8), .1, Emission_Color=(1, .85, .55), Emission_Strength=3.)
    # Umgebung
    m = reg('path', rough=.82); p = m.pos()
    br = m.n('TexBrick', 0, {'Vector': p, 'Color1': (.44, .35, .27, 1), 'Color2': (.56, .46, .36, 1), 'Mortar': (.22, .18, .14, 1),
             'Scale': 1., 'Mortar Size': .008, 'Brick Width': .5, 'Row Height': .25, 'Mortar Smooth': .3, 'Bias': 0.})
    m.set('Base Color', m.mix(m.math('MULTIPLY', m.noise(1.3, 8, p, .7), .55), br, (.30, .24, .19)))
    fac = br.node.outputs[1]
    m.bump(m.math('ADD', m.math('MULTIPLY', fac, -1.), m.math('MULTIPLY', m.noise(45, 6, p), .35)), .55, .012)
    m = reg('stone', rough=.8); p = m.pos()
    m.set('Base Color', m.mix(m.noise(3, 8, p, .7), (.80, .74, .64), (.52, .46, .38))); m.bump(m.noise(25, 8, p), .4, .015)
    m = reg('sand', rough=.9); p = m.pos()
    m.set('Base Color', m.mix(m.noise(.8, 6, p), (.80, .62, .40), (.66, .48, .29))); m.bump(m.noise(5, 9, p, .65), .6, .06)
    m = reg('soil', rough=.95); p = m.pos()
    m.set('Base Color', m.mix(m.noise(1.1, 8, p, .7), (.10, .20, .03), (.22, .27, .06))); m.bump(m.noise(20, 6, p), .8, .04)
    m = reg('grass', rough=.55, Subsurface_Weight=.0, Specular_IOR_Level=.25); m.set('Base Color', m.attr())
    tr = m.t.nodes.new('ShaderNodeBsdfTranslucent'); mx = m.t.nodes.new('ShaderNodeMixShader'); mx.inputs[0].default_value = .4
    out = m.t.nodes['Material Output']; m.t.links.new(m.attr(), tr.inputs[0])
    m.t.links.new(m.p.outputs[0], mx.inputs[1]); m.t.links.new(tr.outputs[0], mx.inputs[2]); m.t.links.new(mx.outputs[0], out.inputs[0])
    m = reg('trunk', (.32, .22, .14), .9)
    m.bump(m.n('TexWave', 0, {'Vector': m.obj(), 'Scale': 3.2, 'Distortion': 2., 'Detail': 3.}, bands_direction='Z'), .8, .04)
    m = reg('sea', (.01, .10, .13), .09); p = m.pos()
    w = m.n('Value', 0); M['seatime'] = w
    sx = m.n('Mapping', 0, {'Vector': p, 'Scale': (.45, 1., 1.)})
    n1 = m.n('TexNoise', 0, {'Vector': sx, 'W': w, 'Scale': .55, 'Detail': 7., 'Roughness': .6}, noise_dimensions='4D')
    n2 = m.n('TexNoise', 0, {'Vector': sx, 'W': w, 'Scale': 3.2, 'Detail': 4., 'Roughness': .6}, noise_dimensions='4D')
    m.bump(m.math('ADD', n1, m.math('MULTIPLY', n2, .16)), .75, .8)
    y = m.n('SeparateXYZ', 0, {0: p}).node.outputs[1]
    depth = m.n('MapRange', 0, {'Value': y, 'From Min': 11., 'From Max': 60.})
    base = m.ramp(depth, [(0, (.13, .48, .44)), (.25, (.03, .29, .32)), (1, (.008, .10, .17))])
    lo = m.n('TexNoise', 0, {'Vector': m.n('Mapping', 0, {'Vector': p, 'Scale': (.12, 1., 1.)}), 'W': w, 'Scale': .5, 'Detail': 6., 'Roughness': .62}, noise_dimensions='4D')
    near = m.n('MapRange', 0, {'Value': y, 'From Min': 11., 'From Max': 26., 'To Min': .17, 'To Max': 0.})
    foam = m.ramp(m.math('ADD', lo, near), [(.62, (0, 0, 0)), (.68, (1, 1, 1))])
    m.set('Base Color', m.mix(foam, base, (.9, .93, .92))); m.set('Roughness', m.math('ADD', m.math('MULTIPLY', foam, .5), .1))
    for k, c in dict(hill1=(.16, .24, .26), hill2=(.33, .42, .47)).items():
        m = reg(k, c, 1., Specular_IOR_Level=0.); m.set('Base Color', m.mix(m.noise(.02, 8, m.pos(), .7), c, tuple(x * .72 for x in c)))
    reg('white', (.86, .85, .82), .5)
    for i, c in enumerate([(.72, .16, .12), (.08, .34, .46), (.90, .62, .16), (.28, .52, .42), (.84, .47, .40)]):
        m = reg(f'hut{i}', c, .65); m.bump(m.n('TexWave', 0, {'Vector': m.obj(), 'Scale': 2.2}, bands_direction='X', wave_profile='SAW'), .6, .02)
    reg('roof', (.30, .20, .17), .8)
    seat = {k: (v.m if isinstance(v, Mat) else v) for k, v in M.items()}
    return seat

# ------------------------------------------------------------------ Federn
class Feathers:
    def __init__(s): s.V, s.C, s.U, s.F, s.W, s.n = [], [], [], [], [], 0
    def add(s, root, d, nrm, L, W, col, w, rows=5, cols=3, lift=.10, droop=.12, tipcol=None, tipat=.7, sweep=0., sink=.003, tilt=0.):
        """alle Angaben je Feder als Array; w: N x Knochenzahl"""
        N = len(root); d = norm(d); nrm = norm(nrm - d * np.sum(nrm * d, -1, keepdims=True)); sd = np.cross(nrm, d)
        if np.any(tilt): 
            tl = np.broadcast_to(tilt, N)[:, None]; sd, nrm = sd * np.cos(tl) + nrm * np.sin(tl), nrm * np.cos(tl) - sd * np.sin(tl)
        L = np.broadcast_to(L, N); W = np.broadcast_to(W, N); lift = np.broadcast_to(lift, N); droop = np.broadcast_to(droop, N)
        t = np.linspace(0, 1, rows) ** .85; u = np.linspace(-1, 1, cols)
        T, U = np.meshgrid(t, u, indexing='ij'); T = T.ravel(); U = U.ravel()
        pr = np.sqrt(np.clip(T, .02, 1)) ** .8 * np.sqrt(np.clip(1 - T ** 2.7, .008, 1))
        x = L[:, None] * T; y = W[:, None] * .5 * pr * U + sweep * L[:, None] * T * T
        z = -sink + L[:, None] * (lift[:, None] * T - droop[:, None] * T * T) - .16 * W[:, None] * pr * U * U
        P = root[:, None] + x[..., None] * d[:, None] + y[..., None] * sd[:, None] + z[..., None] * nrm[:, None]
        col = np.broadcast_to(col, (N, 3)); C = np.repeat(col[:, None], len(T), 1).copy()
        C *= (.86 + .14 * smooth(T, 0, .5))[None, :, None]
        if tipcol is not None:
            k = smooth(T, tipat - .06, tipat + .06)[None, :, None]; C = C * (1 - k) + np.broadcast_to(tipcol, (N, 3))[:, None] * k
        q = A(grid_faces(rows, cols)); K = rows * cols
        s.F.append((q[None] + (np.arange(N) * K)[:, None, None] + s.n).reshape(-1, 4)); s.n += N * K
        s.V.append(P.reshape(-1, 3)); s.C.append(C.reshape(-1, 3)); s.U.append(np.tile(np.c_[U, T], (N, 1)))
        s.W.append(np.repeat(w, K, 0))
    def done(s, name, mat, bones, arm=None, parent=None):
        W = np.vstack(s.W)
        return mesh(name, np.vstack(s.V), np.vstack(s.F).tolist(), mat, parent, col=np.vstack(s.C), uv=np.vstack(s.U),
                    w={b: W[:, i] for i, b in enumerate(bones)}, arm=arm)

def scatter(V, F, size_fn, cover, keep=None):
    """gleichmaessig verteilte Punkte; Abstand richtet sich nach der Federgroesse"""
    F = np.asarray(F); a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    cr = np.cross(b - a, c - a); ar = np.linalg.norm(cr, axis=1) / 2; fn = norm(cr)
    ce = (a + b + c) / 3; sz = size_fn(ce); p = ar / sz ** 2; 
    if keep is not None: p = p * keep(ce)
    n = int(p.sum() * cover * 5); fi = rng.choice(len(F), n, p=p / p.sum())
    r = rng.random((n, 2)); k = r.sum(1) > 1; r[k] = 1 - r[k]
    P = a[fi] + r[:, :1] * (b - a)[fi] + r[:, 1:] * (c - a)[fi]; S = sz[fi]; N = fn[fi]
    tr = cKDTree(P); ok = np.ones(n, bool); rad = S * .78 / math.sqrt(cover)
    for i in range(n):
        if ok[i]:
            for j in tr.query_ball_point(P[i], rad[i]):
                if j > i: ok[j] = False
    return P[ok], N[ok], S[ok]

# ------------------------------------------------------------------ Pelikan
AX = norm([.82, 0, .57]); BC = A([-.20, 0, .90])
CEN = spline([(-.50, 0, .70), (-.35, 0, .80), (-.2, 0, .90), (-.02, 0, 1.03), (.065, 0, 1.15), (.055, 0, 1.27), (.015, 0, 1.37), (.04, 0, 1.465), (.13, 0, 1.51)], 240)
ARC = np.r_[0, np.cumsum(np.linalg.norm(np.diff(CEN, axis=0), axis=1))]; ARC /= ARC[-1]
CTAN = norm(np.gradient(CEN, axis=0)); CTREE = cKDTree(CEN)
BONES = ['body', 'neck1', 'neck2', 'head']
JP = [A([.045, 0, 1.12]), A([.035, 0, 1.32]), A([.03, 0, 1.45])]
JS = [ARC[CTREE.query(p)[1]] for p in JP]
EYE = A([.128, .047, 1.522]); BILL0 = A([.165, 0, 1.497]); BD = norm([1, 0, -.20]); BL = .43
HX, HZ, L1, L2 = -.13, .775, .30, .315                 # Huefte, Oberschenkel, Unterschenkel
BB = A([-.05, 0, .275]); CR = .115; PY = .128

def cweights(P):
    s = ARC[CTREE.query(P)[1]]
    f = [smooth(s, j - .075, j + .075) for j in JS]
    return np.stack([1 - f[0], f[0] - f[1], f[1] - f[2], f[2]], 1)

def body_sdf():
    h = .0075; lo = A([-.62, -.24, .60]); hi = A([.26, .24, 1.62]); n = ((hi - lo) / h).astype(int)
    g = np.stack(np.meshgrid(*[lo[i] + h * np.arange(n[i]) for i in range(3)], indexing='ij'), -1)
    def ell(c, r, ax=None):
        q = g - c
        if ax is not None: q = np.stack([q @ ax, q[..., 1], q @ np.cross(ax, [0, 1, 0])], -1)
        r = A(r); k0 = np.linalg.norm(q / r, axis=-1); k1 = np.linalg.norm(q / r ** 2, axis=-1); return k0 * (k0 - 1) / np.maximum(k1, 1e-6)
    def su(a, b, k): m = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - m) + a * m - k * m * (1 - m)
    d = ell(BC, (.305, .165, .185), AX)
    d = su(d, ell(A([-.05, 0, .98]), (.15, .135, .15)), .07)
    d = su(d, ell(A([-.44, 0, .755]), (.13, .085, .06), AX), .08)
    pts = [(.02, 1.05, .115), (.06, 1.14, .078), (.057, 1.25, .060), (.018, 1.36, .052), (.036, 1.46, .054), (.10, 1.505, .05)]
    P = spline([(a, b, c) for a, b, c in pts], 26); nk = None
    for x, z, r in P:
        e = np.linalg.norm(g - A([x, 0, z]), axis=-1) - r; nk = e if nk is None else su(nk, e, .012)
    d = su(d, nk, .06)
    d = su(d, ell(A([.105, 0, 1.508]), (.082, .055, .058)), .03)
    v, f, _, _ = marching_cubes(d, 0); return v * h + lo, f[:, ::-1]

def make_arm(parent):
    ad = bpy.data.armatures.new('Rig'); ob = link(bpy.data.objects.new('PelikanRig', ad), parent)
    bpy.context.view_layer.objects.active = ob; bpy.ops.object.mode_set(mode='EDIT')
    def b(n, h, p=None):
        e = ad.edit_bones.new(n); e.head = h; e.tail = A(h) + [0, 0, .05]; e.roll = 0
        if p: e.parent = ad.edit_bones[p]
    b('root', (0, 0, 0)); b('body', (-.22, 0, .72), 'root')
    b('neck1', JP[0], 'body'); b('neck2', JP[1], 'neck1'); b('head', JP[2], 'neck2')
    b('jaw', (.15, 0, 1.485), 'head'); b('lidR', EYE * [1, -1, 1], 'head'); b('lidL', EYE, 'head')
    bpy.ops.object.mode_set(mode='OBJECT')
    for p in ob.pose.bones: p.rotation_mode = 'XYZ'
    ob.hide_render = True
    return ob

def bill(M, arm):
    n, m = 60, 28; t = np.linspace(0, 1, n); a = np.linspace(0, 2 * np.pi, m, endpoint=False)
    up = np.cross(BD, [0, 1, 0]); up = up * np.sign(up[2])
    wid = np.interp(t, [0, .08, .3, .6, .85, .95, 1], [.041, .040, .031, .027, .030, .024, .006])
    hu = np.interp(t, [0, .1, .4, .8, .95, 1], [.036, .028, .015, .010, .011, .004])
    cx = lambda q: BILL0 + BD * BL * q[:, None]
    c = cx(t) + up * (-.022 * smooth(t, .93, 1.0) - .010 * np.sin(np.pi * t))[:, None]
    ca, sa = np.cos(a), np.sin(a)
    # Oberschnabel mit Mittelgrat und Haken
    ridge = .32 * np.exp(-(ca / .28) ** 2) * (sa > 0)
    Y = wid[:, None] * np.sign(ca) * np.abs(ca) ** .8
    Z = hu[:, None] * np.where(sa > 0, (np.abs(sa) ** 1.25) * (.72 + ridge), -.12 * np.abs(sa))
    V = c[:, None] + Y[..., None] * A([0, 1, 0]) + Z[..., None] * up; V = V.reshape(-1, 3)
    T = np.repeat(t, m); S = np.tile(np.abs(ca), n)[:, None]
    base = A([.90, .40, .07]); mid = A([.62, .40, .26]); nail = A([.80, .07, .015]); edge = A([.93, .33, .04])
    k = (smooth(T, .05, .3) * (1 - smooth(T, .72, .9)))[:, None] * (1 - S ** 2) * .75
    C = (base * (1 - S) + edge * S) * (1 - k) + mid * k; q = smooth(T, .92, .96)[:, None]; C = C * (1 - q) + nail * q
    F = grid_faces(n, m, True) + [list(range(m))[::-1], list(range((n - 1) * m, n * m))]
    mesh('Oberschnabel', V, F, M['skin'], col=C, w={'head': 1.}, arm=arm)
    # Unterschnabel mit Kehlsack
    def low(amp, sway=0.):
        dep = .012 + amp * np.sin(np.pi * np.clip(t, 0, 1) ** .62) ** 1.15 * (1 - .15 * t) - .007 * smooth(t, .8, 1)
        c2 = cx(t * .95) + up * (-.004 - .002 * smooth(t, .93, 1) - .010 * np.sin(np.pi * t))[:, None]
        w2 = wid * .95
        bulge = 1 + .22 * np.sin(np.pi * t)[:, None] * (np.abs(sa) * (sa < 0))
        Y = w2[:, None] * np.sign(ca) * np.abs(ca) ** .62 * bulge + sway * np.sin(np.pi * t)[:, None] * (sa < 0) * np.abs(sa)
        Z = np.where(sa < 0, -dep[:, None] * np.abs(sa) ** .9, .002 * sa)
        return (c2[:, None] + Y[..., None] * A([0, 1, 0]) + Z[..., None] * up).reshape(-1, 3)
    V = low(.088); D = np.tile(np.where(sa < 0, np.abs(sa), 0), n)[:, None]
    rim = A([.85, .32, .06]); sack = A([.96, .42, .035]); C = rim * (1 - smooth(D, .1, .4)) + sack * smooth(D, .1, .4)
    ob = mesh('Kehlsack', V, F, M['pouch'], col=C, w={'jaw': 1.}, arm=arm)
    ob.shape_key_add(name='Basis')
    for nme, v2 in (('tief', low(.108)), ('seite', low(.088, .02))):
        kb = ob.shape_key_add(name=nme); kb.slider_min = -1; kb.data.foreach_set('co', v2.astype('f4').ravel())
    return ob

def scarf(M, arm):
    c = A([.064, 0, 1.165]); ax = norm(A([-.02, 0, 1.])); n = 72
    a = np.linspace(0, 2 * np.pi, n, endpoint=False); e1 = np.cross([0, 1, 0], ax); V, F, U = [], [], []; off = 0
    for lay, (dz, rr, tk) in enumerate([(0, .094, .021), (.024, .086, .018), (-.022, .104, .018)]):
        ctr = c + np.cos(a)[:, None] * e1 * rr + np.sin(a)[:, None] * A([0, 1, 0]) * rr * .96 + ax * (dz + .006 * np.sin(3 * a + lay))[:, None]
        v, f = tube(ctr, tk * (1 + .12 * np.sin(9 * a + lay * 2)), 14, True); V.append(v); F += [[i + off for i in q] for q in f]; off += len(v)
        U.append(np.c_[np.zeros(len(v)), np.repeat(np.arange(n) / n * 12, 14)])
    v, f = sphere(c + A([-.075, -.060, .0]), (.034, .028, .032)); V.append(v); F += [[i + off for i in q] for q in f]
    U.append(np.c_[np.zeros(len(v)), v[:, 2] * 25])
    V = np.vstack(V); w = cweights(np.broadcast_to(c, V.shape)); W = {b: w[:, i] for i, b in enumerate(BONES)}
    mesh('Schal', V, F, M['scarf'], uv=np.vstack(U), w=W, arm=arm)
    # flatternde Enden: Wanderwelle aus zwei Shape Keys (sin/cos)
    for j, (L, d, y0, ph) in enumerate([(.40, (-1, -.16, -.10), -.074, 0.), (.33, (-1, .03, .10), -.020, 1.7)]):
        R, Cn = 44, 9; t = np.linspace(0, 1, R); u = np.linspace(-1, 1, Cn); T, Q = np.meshgrid(t, u, indexing='ij'); T = T.ravel(); Q = Q.ravel()
        d = norm(d); wd = norm(np.cross(d, [0, 1, 0])) ; wd = norm(wd + A([0, .45, 0])); nn = np.cross(d, wd)
        wt = .022 + .030 * smooth(T, 0, .25)
        P0 = c + A([-.09, y0, 0]) + d * (L * T)[:, None] + wd * (wt * Q)[:, None]
        amp = .055 * T ** .8; k = 9.5
        def wave(p): return P0 + nn * (amp * np.sin(k * T + .5 * Q - p + ph))[:, None] + wd * (.4 * amp * np.sin(k * .7 * T - p + ph + 1))[:, None]
        mean = P0
        ob = mesh(f'Schalende{j}', mean, grid_faces(R, Cn), M['scarf'], uv=np.c_[Q, T * L * 14], w={'neck1': .7, 'body': .3}, arm=arm)
        ob.shape_key_add(name='Basis')
        for nm, p in (('cos', 0.), ('sin', -np.pi / 2)):
            kb = ob.shape_key_add(name=nm); kb.slider_min = -1; kb.data.foreach_set('co', wave(p).astype('f4').ravel())
        so = ob.modifiers.new('Dicke', 'SOLIDIFY'); so.thickness = .004
        yield ob

def pelican(M, root):
    arm = make_arm(root); V, F = body_sdf()
    we = cweights(V); sk = A([.93, .55, .30]); wh = A([.80, .77, .71])
    ey = np.abs(V) * [1, 1, 1]; de = np.linalg.norm(ey - EYE, axis=1); df = np.linalg.norm(V - A([.178, 0, 1.495]), axis=1)
    bare = np.maximum(1 - smooth(de, .028, .040), 1 - smooth(df, .040, .056))[:, None]
    mesh('Koerper', V, F, M['skin'], col=wh * (1 - bare) + sk * bare, w={b: we[:, i] for i, b in enumerate(BONES)}, arm=arm)
    # Deckgefieder
    def size(P):
        s = ARC[CTREE.query(P)[1]]
        return np.interp(s, [0, .25, .45, .56, .66, .85, 1], [.056, .058, .046, .026, .0125, .0095, .0085])
    def keep(P):
        a = np.abs(P) - EYE; a[:, 0] *= np.where(a[:, 0] > 0, .62, 1.); d1 = np.linalg.norm(a, axis=1); d2 = np.linalg.norm(P - A([.178, 0, 1.495]), axis=1)
        return ((d1 > .029) & (d2 > .046)).astype(float)
    P, N, S = scatter(V, F, size, 7.0, keep); s = CTREE.query(P)[1]; n = len(P)
    fl = -CTAN[s] + rng.normal(0, 1, (n, 3)) * np.interp(S, [.010, .04], [.16, .07])[:, None]; fl[:, 2] -= .12
    fl = fl - N * np.sum(fl * N, 1, keepdims=True)
    bright = (.86 + .09 * rng.random(n))[:, None]; col = bright * A([1., .975, .93])
    br = np.exp(-(np.linalg.norm((P - A([.06, 0, 1.04])) / A([.10, .13, .09]), axis=1)) ** 2)[:, None]
    col = col * (1 - .35 * br) + A([.95, .74, .38]) * .35 * br        # gelblicher Brustfleck
    fe = Feathers()
    fe.add(P, fl, N, S * (np.interp(S, [.010, .04], [2.5, 1.85]) + .4 * rng.random(n)), S * np.interp(S, [.010, .04], [.62, .92]), col, cweights(P), rows=6, cols=5, lift=.085 + .03 * rng.random(n), droop=.13, tilt=rng.normal(0, .05, n))
    # Schopf
    k = 34; q = rng.random(k); r0 = np.c_[.075 - .050 * q, rng.normal(0, .014, k), 1.553 - .030 * q]
    fe.add(r0, np.c_[-np.ones(k), rng.normal(0, .16, k), .30 - .75 * q], np.c_[np.zeros(k) + .3, rng.normal(0, .3, k), np.ones(k)], .055 + .035 * rng.random(k), .010, A([.94, .90, .80]),
           cweights(r0), rows=8, cols=3, lift=.15, droop=.45)
    # Schwanz
    for lay, (cnt, L, ofs) in enumerate([(15, .25, 0.), (13, .18, .012)]):
        a = np.linspace(-1, 1, cnt); r0 = np.c_[-.475 + .03 * np.abs(a), .055 * a, .765 - .012 * np.abs(a) + ofs]
        fe.add(r0, np.c_[-np.ones(cnt), .55 * a, -.04 - .10 * np.abs(a)], np.tile([-.2, 0, 1.], (cnt, 1)) + np.c_[0 * a, .4 * a, 0 * a], L * (1 - .12 * np.abs(a)), .050, A([.88, .86, .82]),
               cweights(r0), rows=9, cols=5, lift=.05, droop=.10)
    fe.done('Gefieder', M['feather'], BONES, arm)
    # Fluegel: greifen an den Lenker
    fe = Feathers(); arm_b = Build()
    for sd in (-1, 1):
        S0, E0, G0 = A([-.06, sd * .125, 1.03]), A([.085, sd * .235, .905]), A([.235, sd * .252, .893])
        cur = spline([S0, A([.01, sd * .195, .965]), E0, A([.17, sd * .257, .885]), G0], 60)
        rad = np.interp(np.linspace(0, 1, 60), [0, .25, .6, 1], [.060, .052, .034, .020]); arm_b.tube(cur, rad, 0, 14)
        at = lambda u: cur[np.clip((np.asarray(u) * 59).astype(int), 0, 59)]
        out = norm(A([-.10, sd, .28]))
        ww = lambda u: np.c_[1 - smooth(u, .05, .95), smooth(u, .05, .95)]
        def row(cnt, u0, u1, L0, L1, wd, off, c, tip=None, tat=.7, dz0=-.32, dz1=-.62, back=.0, lift=.02, droop=.07):
            u = np.linspace(u0, u1, cnt); k = (u - u0) / (u1 - u0)
            r = at(u) + out * np.asarray(off)[..., None] + A([-.015, 0, -.012])
            d = np.c_[-np.ones(cnt), sd * (-.10 + back - .06 * k), dz0 + (dz1 - dz0) * k] + rng.normal(0, .018, (cnt, 3))
            L = (L0 + (L1 - L0) * k) * (1 + rng.normal(0, .02, cnt))
            cc = c * (1 - .05 * rng.random(cnt))[:, None]
            fe.add(r, d, np.tile(out, (cnt, 1)) + rng.normal(0, .03, (cnt, 3)), L, wd, cc, ww(u), rows=12, cols=5, lift=lift, droop=droop,
                   tipcol=tip, tipat=tat, sink=0, tilt=-sd * .10)
        wht = A([.93, .91, .87])
        row(20, .10, .93, .43, .19, .056, .000, A([.045, .042, .045]), None, dz0=-.42, dz1=-.85)      # dunkle Schwingen
        row(20, .06, .94, .335, .145, .054, .012, A([.52, .51, .50]), dz0=-.38, dz1=-.75)
        row(22, .03, .95, .265, .115, .050, .021, wht)
        row(24, .01, .96, .185, .085, .042, .029, wht)
        row(26, .00, .97, .120, .065, .034, .036, wht)
        # kleine Decken auf dem Arm
        m = 900; u = rng.random(m) * .99; an = rng.uniform(-np.pi, np.pi, m); i = (u * 59).astype(int); tg = norm(np.gradient(cur, axis=0))[i]
        e1 = norm(np.cross(tg, [0, 0, 1])); e2 = np.cross(tg, e1); nn = np.cos(an)[:, None] * e1 + np.sin(an)[:, None] * e2
        fe.add(cur[i] + nn * rad[i][:, None], tg * .85 + (A([-.8, 0, -.45]) - nn * (nn @ A([-.8, 0, -.45]))[:, None]) * .8, nn, .062 - .026 * u, .032 - .012 * u, wht * (1 - .05 * rng.random(m))[:, None], ww(u), rows=6, cols=3, lift=.12, droop=.16)
        # Federfinger um den Griff
        for j in range(5):
            r0 = (G0 + A([.022 - .021 * j, -sd * .006, .016]))[None]
            fe.add(r0, A([[.12 - .06 * j, sd * .95, .10]]), A([[0., -.1 * sd, 1.]]), .098 - .006 * j, .024, A([.05, .046, .05]), A([[0., 1.]]), rows=14, cols=5, lift=.25, droop=1.05, sink=0)
    fe.done('Fluegelfedern', M['feather'], ['body', 'root'], arm)
    arm_b.done('Fluegelarme', M['white'], root)
    # Augen und Lider
    for sd, b in ((-1, 'lidR'), (1, 'lidL')):
        c = EYE * [1, sd, 1]; v, f = sphere((0, 0, 0), 1., 128, 128); v = v[:, [0, 2, 1]] * [1, sd, 1]
        if sd > 0: f = [q[::-1] for q in f]
        g = norm(A([.22, sd, .06])); an = np.degrees(np.arccos(np.clip(v @ g, -1, 1)))[:, None]
        col = np.where(an < 34, A([.004, .004, .004]), np.where(an < 52, A([.42, .13, .02]), A([.05, .02, .01])))
        mesh('Auge', v * .0185 + c, f, M['eye'], col=col, w={'head': 1.}, arm=arm)
        h = norm(A([.62, sd * .74, .42])); v, f = sphere(c + h * .0165, .0030, 10, 12); mesh('Glanzlicht', v, f, M['lamp'], w={'head': 1.}, arm=arm)
        v, f = sphere((0, 0, 0), 1., 32, 40); f = [q for q in f if min(v[i][2] for i in q) > .02]
        n0 = norm(A([0, -sd * .72, .70])); R = Vector((0, 0, 1)).rotation_difference(Vector(n0)).to_matrix(); v = v @ A(R).T
        mesh('Lid', v * .0202 + c, f, M['skin'], col=np.tile(A([.88, .50, .30]), (len(v), 1)), w={b: 1.}, arm=arm)
    pouch = bill(M, arm); tails = list(scarf(M, arm))
    # Beine: Schenkel gefiedert, Lauf und Schwimmfuss
    legs = []
    for sd in (-1, 1):
        t = np.linspace(0, 1, 26); rr = np.interp(t, [0, .15, .4, .75, .95, 1], [.05, .078, .080, .046, .026, .018])
        v, f = tube(np.c_[0 * t, 0 * t, -L1 * t], rr, 20); tri = [[q[0], q[i], q[i + 1]] for q in f for i in range(1, len(q) - 1)]
        P, N, S = scatter(v, tri, lambda p: np.interp(-p[:, 2], [0, L1], [.046, .020]), 7.); fe = Feathers()
        fe.add(P, np.tile([-.12, 0, -1.], (len(P), 1)) + rng.normal(0, .1, (len(P), 3)), N, S * 1.6, S * .8, (.86 + .08 * rng.random(len(P)))[:, None] * A([1, .975, .93]), np.ones((len(P), 1)), rows=6, cols=3, lift=.14, droop=.12)
        th = fe.done('Schenkel', M['feather'], [], parent=root); mesh('SchenkelKern', v, f, M['white'], th)
        t = np.linspace(0, 1, 24); rr = .0125 + .009 * np.exp(-(t / .07) ** 2) + .006 * np.exp(-((t - 1) / .06) ** 2)
        sh = Build().tube(np.c_[0 * t, 0 * t, -L2 * t], rr, 0, 16).add(*sphere((0, 0, 0), .0215)).done('Lauf', M['leg'], root)
        B = Build().add(*sphere((0, 0, 0), (.019, .017, .019))); tips = [A([.118, -.058, -.030]), A([.145, 0, -.030]), A([.118, .058, -.030])]
        o = A([.004, 0, -.012])
        for tp in tips:
            c = spline([o, o * .5 + tp * .5 + [0, 0, .007], tp], 14); B.tube(c, np.linspace(.0105, .0062, 14), 0, 10); B.tube(spline([tp, tp + [.008, 0, .001], tp + [.016, 0, -.004]], 5), np.linspace(.005, .001, 5), 1, 8)
        B.tube(spline([o, o + A([-.022, 0, -.008]), o + A([-.038, 0, -.016])], 6), np.linspace(.009, .004, 6), 0, 8)
        for a, b in ((0, 1), (1, 2)):
            n, m = 12, 10; T, U = np.meshgrid(np.linspace(.05, 1, n), np.linspace(0, 1, m), indexing='ij'); T = T.ravel()[:, None]; U = U.ravel()[:, None]
            v = o + T * ((1 - U) * tips[a] + U * tips[b] - o) * (1 - .16 * np.sin(np.pi * U) * T); v[:, 2] += (.007 * np.sin(np.pi * T) - .003 * np.sin(np.pi * U))[:, 0]
            f = grid_faces(n, m); B.add(v + [0, 0, .002], f); B.add(v - [0, 0, .002], [q[::-1] for q in f])
        ft = B.done('Fuss', [M['leg'], M['rubber']], root); legs.append((sd, th, sh, ft))
    return dict(arm=arm, pouch=pouch, tails=tails, legs=legs)

# ------------------------------------------------------------------ Fahrrad
def bike(M, root):
    RA, FA = A([-.46, 0, WR]), A([.50, 0, WR]); out = {}
    names = ['paint', 'cream', 'chrome', 'steel', 'rubber', 'wall', 'leather', 'red', 'lamp', 'chain']; mt = [M[k] for k in names]; I = {k: i for i, k in enumerate(names)}
    # Laufraeder
    out['wheels'] = []
    for c in (RA, FA):
        B = Build(); B.tube(circle((0, 0), WR - .019, 96), .019, I['wall'], 14, True); 
        a = np.linspace(0, 2 * np.pi, 96, endpoint=False)
        for y in (-.0085, 0, .0085): B.tube(circle((0, 0), WR - .0085, 96, y=y), .0085, I['rubber'], 8, True)
        for k in range(110):                                   # Profilstollen
            q = 2 * np.pi * k / 110; p = A([math.cos(q), 0, math.sin(q)]); s = .008 * (-1) ** k; tt = A([-p[2], 0, p[0]]) * .005
            B.tube([p * (WR - .0015) + [0, s - .006, 0] - tt, p * (WR - .0015) + [0, s + .006, 0] + tt], .0025, I['rubber'], 5)
        for y in (-.012, .012): B.tube(circle((0, 0), WR - .043, 96, y=y), .0055, I['chrome'], 8, True)
        B.tube(circle((0, 0), WR - .046, 96), .009, I['chrome'], 8, True)
        B.tube([(0, -.042, 0), (0, .042, 0)], .013, I['chrome'], 20)
        for y in (-.034, .034): B.tube([(0, y - .002, 0), (0, y + .002, 0)], .024, I['chrome'], 24)
        for k in range(32):
            q = 2 * np.pi * k / 32; y = .034 * (-1) ** k; q2 = q + .62 * (1 if (k // 2) % 2 else -1)
            B.tube([(.021 * math.cos(q2), y, .021 * math.sin(q2)), ((WR - .048) * math.cos(q), 0, (WR - .048) * math.sin(q))], .0014, I['chrome'], 6)
        q = 1.1; p = A([math.cos(q), 0, math.sin(q)]); B.tube([p * (WR - .055), p * (WR - .085)], [.0032, .0025], I['rubber'], 8)
        w = B.done('Rad', mt, root); w.location = c; out['wheels'].append(w)
    # Rahmen
    B = Build(); ST = A([-.205, 0, .60]); HT, HB = A([.335, 0, .715]), A([.378, 0, .595]); b = BB
    P = I['paint']
    B.tube([b, ST], .0165, P, 20); B.tube(spline([HB + (HT - HB) * .12, A([.16, 0, .45]), b], 30), .019, P, 20)
    B.tube(spline([HT + (HB - HT) * .22, A([.10, 0, .575]), ST + (b - ST) * .28], 30), .0155, P, 20)
    B.tube([HT + [-.004, 0, .010], HB + [.004, 0, -.010]], .0215, P, 24)
    for e in (HT + A([-.004, 0, .012]), HB + A([.004, 0, -.012])): B.tube([e, e + norm(HT - HB) * .009], .0245, I['chrome'], 24)
    B.tube([b + [0, -.038, 0], b + [0, .038, 0]], .023, P, 24)
    for s in (-1, 1):
        d = RA + A([0, s * .052, 0])
        B.tube(spline([b + [0, s * .018, 0], b + A([-.09, s * .040, .003]), d], 16), .0088, P, 12)
        B.tube(spline([ST + (b - ST) * .06 + [0, s * .010, 0], ST + A([-.07, s * .042, -.075]), d], 16), .0075, P, 12)
        B.tube([d - [0, s * .006, 0], d + [0, s * .010, 0]], .011, I['chrome'], 6)
        d = FA + A([0, s * .050, 0])
        B.tube(spline([HB + [.006, s * .012, -.02], HB + [.018, s * .046, -.055], HB + [.055, s * .050, -.16], d], 24), np.linspace(.0125, .0085, 24), P, 14)
        B.tube([d - [0, s * .006, 0], d + [0, s * .010, 0]], .011, I['chrome'], 6)
    B.tube([HB + [.006, -.022, -.018], HB + [.006, .022, -.018]], .016, P, 14)
    # Schutzbleche
    for c, a0, a1 in ((RA, .30, 3.35), (FA, .10, 2.25)):
        n = 60; a = np.linspace(a0, a1, n); m = 9; u = np.linspace(-1, 1, m); T, U = np.meshgrid(a, u, indexing='ij'); r = WR + .022 - .012 * U ** 2
        v = np.c_[(c[0] + r * np.cos(T)).ravel(), (.031 * U).ravel(), (c[2] + r * np.sin(T)).ravel()]
        f = grid_faces(n, m); B.add(v, f, P); B.add(v * 1 + 0, [q[::-1] for q in f], P)
        for U0 in (0, m - 1): B.tube(v[U0::m], .0022, I['cream'], 6)
        for q in ((a0 + .25, a1 - .15) if c is RA else (a0 + .15, a1 - .15)):
            for s in (-1, 1): B.tube([c + [0, s * .05, 0], c + A([(WR + .012) * math.cos(q), s * .029, (WR + .012) * math.sin(q)])], .0022, I['chrome'], 6)
    q = 2.95; p = RA + A([(WR + .030) * math.cos(q), 0, (WR + .030) * math.sin(q)]); B.add(*sphere(p, (.012, .018, .018)), I['red'])
    # Sattelstuetze, Sattel
    top = ST + (ST - b) * .10; B.tube([ST - (ST - b) * .05, top], .0125, I['chrome'], 16); B.tube([ST - (ST - b) * .015, ST + (ST - b) * .02], .0195, I['chrome'], 20)
    n, m = 34, 26; t = np.linspace(0, 1, n); a = np.linspace(0, 2 * np.pi, m, endpoint=False)
    w = np.interp(t, [0, .06, .22, .5, .8, 1], [.045, .085, .100, .050, .026, .010]); x = -.375 + .28 * t; zc = .672 + .018 * (1 - t) ** 2 * 1.4 - .008 * np.sin(np.pi * t)
    v = np.stack([np.repeat(x[:, None], m, 1), w[:, None] * np.cos(a), zc[:, None] + np.where(np.sin(a) > 0, .016, .040 * (w[:, None] / .1) ** .5) * np.sin(a)], -1).reshape(-1, 3)
    B.add(v, grid_faces(n, m, True) + [list(range(m))[::-1], list(range((n - 1) * m, n * m))], I['leather'])
    for s in (-1, 1):
        k = np.linspace(0, 1, 60); B.tube(np.c_[-.315 + .016 * np.cos(k * 32), s * .055 + .016 * np.sin(k * 32), .605 + .045 * k], .0028, I['chrome'], 6)
        B.tube(spline([(-.315, s * .055, .604), (-.25, s * .03, .628), (-.13, s * .015, .640)], 12), .0035, I['chrome'], 8)
    # Lenker
    B.tube([HT, HT + (HT - HB) * .55], .0115, I['chrome'], 16); C0 = HT + (HT - HB) * .55; B.tube(spline([C0, C0 + [.012, 0, .012], (.36, 0, .800)], 8), .0125, I['chrome'], 14)
    for s in (-1, 1):
        h = spline([(.36, 0, .80), (.372, s * .07, .802), (.378, s * .15, .835), (.345, s * .222, .872), (.27, s * .250, .876), (.17, s * .262, .866)], 60); B.tube(h, .0105, I['chrome'], 14)
        B.tube(h[46:], .0155, I['leather'], 16); B.add(*sphere(h[-1], .0165), I['leather'])
        B.tube(spline([h[40] + [0, 0, -.006], h[40] + [.0, s * .016, -.022], h[50] + [0, s * .024, -.034], h[58] + [0, s * .02, -.035]], 14), .0042, I['chrome'], 8)
        B.tube(spline([h[40] + [0, 0, -.012], (.42, s * .15, .80), (.43, s * .04, .74), HB + [.012, s * .012, .02]], 24), .0028, I['rubber'], 6)
    # Klingel, Lampe
    bc = A([.373, -.115, .845]); vv, ff = sphere((0, 0, 0), 1., 14, 24); vv = np.where(vv[:, 2:] < 0, vv * [1, 1, .15], vv); B.add(vv * [.026, .026, .022] + bc, ff, I['chrome']); B.add(*sphere(bc + [0, 0, .023], .0045), I['chrome']); B.tube([bc, bc - [0, 0, .024]], .006, I['steel'], 8)
    lc = HB + A([.075, 0, .0]); B.tube(lc + A([[-.030, 0, 0], [-.024, 0, 0], [0, 0, 0], [.022, 0, 0]]), [.006, .022, .030, .032], I['chrome'], 24); B.add(*sphere(lc + [.020, 0, 0], (.010, .029, .029)), I['lamp']); B.tube([HB + [.01, 0, 0], lc - [.02, 0, 0]], .006, I['steel'], 8)
    B.done('Rahmen', mt, root)
    # Kurbel (dreht)
    B = Build(); y = -.052; B.tube(circle((0, 0), .068, 72, y=y), .0045, I['chrome'], 8, True); B.tube(circle((0, 0), .030, 40, y=y), .005, I['chrome'], 8, True)
    for k in range(5): q = 2 * np.pi * k / 5; p = A([math.cos(q), 0, math.sin(q)]); B.tube([p * .02 + [0, y, 0], p * .066 + [0, y, 0]], .006, I['chrome'], 8)
    for k in range(34): q = 2 * np.pi * k / 34; p = A([math.cos(q), 0, math.sin(q)]); B.tube([p * .070 + [0, y, 0], p * .078 + [0, y, 0]], [.0035, .0012], I['chrome'], 6)
    B.tube([(0, -.072, 0), (0, .072, 0)], .010, I['steel'], 14)
    for s in (-1, 1): B.tube([(0, s * .070, 0), (s * CR * .5, s * .073, 0), (s * CR, s * .076, 0)], [.014, .010, .012], I['chrome'], 14); B.tube([(s * CR, s * .07, 0), (s * CR, s * (PY + .045), 0)], .005, I['steel'], 10)
    c = B.done('Kurbel', mt, root); c.location = BB; out['crank'] = c; out['pedals'] = []
    for s in (-1, 1):
        B = Build(); 
        for x in (-.030, .030): B.add(*box((x, 0, 0), (.014, .088, .020)), I['rubber'])
        for yy in (-.040, .040): B.add(*box((0, yy, 0), (.070, .006, .014)), I['chrome'])
        out['pedals'].append((s, B.done('Pedal', mt, root, flat=True)))
    # Kette: Glieder wandern auf geschlossener Bahn
    r1, r2 = .070, .034; RC = A([RA[0], RA[2]]); FC = A([BB[0], BB[2]]); D = np.linalg.norm(FC - RC); base = math.atan2(*(FC - RC)[::-1]); al = math.acos((r2 - r1) / D) 
    # beruehrende Tangenten: Winkel ist fuer beide Kreise gleich
    a1 = base + math.pi - al; a1 = base + math.acos((r2 - r1) / D) ; a1 = base + math.acos(-(r1 - r2) / D); 
    p = []; q = np.linspace(a1, a1 - 2 * a1 + 2 * base, 60); p += [FC + r1 * A([math.cos(x), math.sin(x)]) for x in q]
    q = np.linspace(2 * base - a1, a1 - 2 * np.pi, 40); p += [RC + r2 * A([math.cos(x), math.sin(x)]) for x in q]; p = A(p); p = np.vstack([p, p[:1]])
    ar = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]; out['chain'] = (p, ar)
    B = Build(); g = .0055
    for s in (-1, 1): B.tube([(-g, s * .0032, 0), (0, s * .0032, 0), (g, s * .0032, 0)], [.0042, .0030, .0042], I['chain'], 8)
    B.tube([(-g, -.005, 0), (-g, .005, 0)], .0024, I['chrome'], 8); me = B.done('Glied', mt, root); K = 2 * round(ar[-1] / .0127 / 2); out['links'] = [me] + [link(bpy.data.objects.new('Glied', me.data), root) for _ in range(K - 1)]
    B = Build(); B.tube([(RA[0], y - .003, RA[2]), (RA[0], y + .003, RA[2])], r2 - .001, I['steel'], 28); B.done('Ritzel', mt, root)
    # Korb
    B = Build(); cc = A([.545, 0]); z0, z1 = .668, .835
    def ring(k, n=120, amp=0., ph=0., st=30):
        a = np.linspace(0, 2 * np.pi, n, endpoint=False); e = .55; hx, hy = .092 + .032 * k, .115 + .040 * k; o = amp * np.sin(a * st / 2 * 1 + ph)
        return np.c_[cc[0] + (hx + o) * np.sign(np.cos(a)) * np.abs(np.cos(a)) ** e, (hy + o) * np.sign(np.sin(a)) * np.abs(np.sin(a)) ** e, np.full(n, z0 + (z1 - z0) * k)], a
    for i in range(15): B.tube(ring(i / 14, 240, .0042, np.pi * i, 40)[0], .0050, 0, 7, True)
    lo_, hi_ = ring(0, 40)[0], ring(1, 40)[0]
    for i in range(40): B.tube([lo_[i], hi_[i]], .0036, 0, 6)
    for o in (0, 1.57, 3.14, 4.71):
        r, a = ring(1.02, 240); B.tube(r + np.c_[.005 * np.cos(a * 20 + o) * np.cos(a), .005 * np.cos(a * 20 + o) * np.sin(a), .006 * np.sin(a * 20 + o)], .0052, 0, 7, True)
    f0 = ring(0, 40)[0]; B.add(f0, [list(range(40))])
    B.done('Korb', M['wicker'], root)
    B = Build()
    for s in (-1, 1): B.tube([FA + [0, s * .056, 0], (.50, s * .085, .667)], .0035, 0, 8)
    B.tube([(.36, 0, .79), (.44, 0, .79)], .006, 0, 8); B.done('Korbstreben', M['chrome'], root)
    # Fische
    for loc, rot, sc in [((.50, -.055, .800), (0, -1.05, .5), 1.), ((.585, .03, .800), (.3, -1.25, 2.4), .95), ((.54, .075, .79), (0, -.85, -.6), .9), ((.575, -.035, .835), (.2, 2.0, 1.5), .85), ((.53, .0, .775), (.2, -.2, 1.2), .95)]:
        n, m = 30, 18; t = np.linspace(0, 1, n); a = np.linspace(0, 2 * np.pi, m, endpoint=False); h = np.interp(t, [0, .04, .15, .4, .75, .92, 1], [.002, .013, .027, .033, .014, .008, .009]); wd = h * np.interp(t, [0, .3, 1], [.62, .52, .2])
        v = np.stack([np.repeat(-.12 + .22 * t[:, None], m, 1), wd[:, None] * np.cos(a), h[:, None] * np.sin(a)], -1).reshape(-1, 3); v[:, 1] += .010 * np.sin(v[:, 0] * 18)
        S = np.tile(np.sin(a), n)[:, None]; C = A([.80, .82, .84]) * (1 - smooth(S, -.1, .6)) + A([.10, .25, .36]) * smooth(S, -.1, .6)
        F = grid_faces(n, m, True); o = len(v); tf = A([[.095, .0, .0], [.150, .004, .045], [.130, .003, .0], [.150, .004, -.045], [-.02, .0, .030], [.03, 0, .055], [.05, 0, .022]]); tf[:, 1] += .010 * np.sin(tf[:, 0] * 18)
        F += [[o, o + 1, o + 2], [o, o + 2, o + 3], [o + 4, o + 5, o + 6]]; V = np.vstack([v, tf]); C = np.vstack([C, np.tile([.22, .34, .42], (7, 1))])
        for s in (-1, 1):
            for rr, cc_ in ((.0062, (.85, .78, .45)), (.0040, (0, 0, 0))):
                e, ef = sphere((-.092, s * (.0118 + (.0062 - rr) * 1.35), .006), rr, 8, 12); F += [[i + len(V) for i in q] for q in ef]; V = np.vstack([V, e]); C = np.vstack([C, np.tile(cc_, (len(e), 1))])
        ob = mesh('Fisch', V, F, M['fish'], root, col=np.clip(C, 0, 1)); ob.location = loc; ob.rotation_euler = rot; ob.scale = (sc,) * 3
    return out

# ------------------------------------------------------------------ Umgebung
def world(M):
    X0, X1 = -60, 190
    def plane(n, y0, y1, z0, z1, mat, nx=2, ny=2, x0=X0, x1=X1, fn=None):
        T, U = np.meshgrid(np.linspace(x0, x1, nx), np.linspace(0, 1, ny), indexing='ij'); v = np.c_[T.ravel(), (y0 + (y1 - y0) * U).ravel(), (z0 + (z1 - z0) * U).ravel()]
        if fn: v[:, 2] += fn(v)
        return mesh(n, v, [q[::-1] for q in grid_faces(nx, ny)], mat)
    plane('Weg', -1.35, 1.75, 0, 0, M['path'])
    plane('Wiese', -1.35, -70, -.01, -.01, M['soil'])
    nn = lambda v: .10 * np.sin(v[:, 0] * .9 + 1.3 * np.sin(v[:, 1])) * np.sin(v[:, 1] * 1.1)
    plane('Strand', 1.95, 19, -.15, -2.4, M['sand'], 500, 40, fn=nn)
    plane('Meer', 11, 3500, -1.62, -1.62, M['sea'], x0=-2500, x1=4500)
    B = Build(); 
    for x in np.arange(X0, X1, 1.2):
        B.add(*box((x + .6, 1.90, .17), (1.185, .30, .36))); B.add(*box((x + .6, 1.90, .385), (1.19, .40, .07)))
    w = B.done('Mauer', M['stone'], flat=True); bv = w.modifiers.new('Fase', 'BEVEL'); bv.width = .012; bv.segments = 2
    B = Build(); 
    for x in np.arange(X0, X1, .8): B.add(*box((x + .4, -1.40, .015), (.79, .12, .09)))
    B.done('Kante', M['stone'], flat=True)
    # Laternen
    B = Build(); B.tube([(0, 0, .40), (0, 0, .50), (0, 0, .52), (0, 0, 3.0), (0, 0, 3.02), (0, 0, 3.08)], [.09, .08, .045, .032, .06, .06], 0, 16); B.add(*sphere((0, 0, 3.24), .17), 1); B.add(*sphere((0, 0, 3.42), (.05, .05, .04)), 0); la = B.done('Laterne', [M['hut1'], M['white']])
    la.location = (-9, 1.90, 0)
    for x in np.arange(3, X1, 12): link(bpy.data.objects.new('Laterne', la.data)).location = (x, 1.90, 0)
    # Palmen
    pal = []
    for k in range(3):
        H = 5.2 + k * .9; lean = .8 + .5 * k; t = np.linspace(0, 1, 30); c = np.c_[lean * t ** 2, .2 * np.sin(2 * t), H * t]; B = Build(); B.tube(c, .15 - .07 * t + .05 * np.exp(-t * 14), 0, 14); V, F, C, off = [], [], [], 0
        for j in range(19):
            az = 2 * np.pi * j / 19 * 1.0 + rng.normal(0, .12); el = rng.uniform(-.25, .95); L = rng.uniform(1.9, 2.5); s = np.linspace(0, 1, 34)
            hd = A([math.cos(az), math.sin(az), 0]); r = c[-1] + hd * (L * s * math.cos(el * .8))[:, None] + A([0, 0, 1]) * (L * (s * math.sin(el) - .75 * s ** 2.0))[:, None]
            B.tube(r, np.linspace(.022, .004, 34), 1, 5); sd = np.cross(hd, [0, 0, 1]); tg = norm(np.gradient(r, axis=0)); g = rng.uniform(.7, 1.1)
            for q in (-1, 1):
                for i in range(3, 34):
                    l = .52 * math.sin(math.pi * (.12 + .83 * s[i])) ** .7; d = norm(sd * q + tg[i] * .75 + A([0, 0, -.45 - rng.random() * .25])); wv = tg[i] * .026
                    p = r[i]; V += [p - wv, p + wv, p + d * l * .55 + wv * .9 + [0, 0, .02], p + d * l * .55 - wv * .9 + [0, 0, .02], p + d * l + [0, 0, -.05]]
                    F += [[off, off + 1, off + 2, off + 3], [off + 3, off + 2, off + 4]]; off += 5; C += [A([.10, .24, .035]) * g] * 5
        tr = B.done('Palme', [M['trunk'], M['hill1']]); mesh('Wedel', V, F, M['grass'], col=A(C)); lf = bpy.data.objects['Wedel']; lf.name = f'Wedel{k}'; pal.append((tr.data, lf.data)); tr.location.z = lf.location.z = -300
    for i, x in enumerate(np.arange(-12, X1, 8.6)):
        a, b = pal[i % 3]; loc = (x + rng.uniform(-1.5, 1.5), rng.uniform(3.6, 6.8), -.75); r = rng.uniform(0, 6.28); s = rng.uniform(.85, 1.1)
        for d in (a, b): o = link(bpy.data.objects.new(d.name, d)); o.location = loc; o.rotation_euler.z = r; o.scale = (s,) * 3
    # Strandhaeuschen
    for i, x in enumerate(np.arange(-14, X1, 4.1)):
        B = Build(); W, D, H, R = 1.25, 1.3, 2.2, 3.2; v = A([[-W, y, z] for y in (-D, D) for z in (0, H)] + [[W, y, z] for y in (-D, D) for z in (0, H)] + [[0, -D, R], [0, D, R]])
        B.add(v, [[0, 1, 3, 2], [4, 6, 7, 5], [2, 3, 9, 7, 6], [0, 4, 5, 8, 1]], 0)
        for s in (-1, 1):
            q = A([[0, -D - .15, R + .05], [0, D + .3, R + .05], [s * (W + .2), D + .3, H - .10], [s * (W + .2), -D - .15, H - .10]]); B.add(np.vstack([q, q + [0, 0, .07]]), [[0, 1, 2, 3], [7, 6, 5, 4], [1, 5, 6, 2], [0, 3, 7, 4], [3, 2, 6, 7]], 2)
            B.add(*box((s * .47, D + .02, 1.02), (.09, .05, 2.0)), 1); B.add(*box((s * W * .985, D + .015, 1.1), (.10, .05, 2.2)), 1)
        B.add(*box((0, D + .02, 2.05), (1.03, .05, .09)), 1); B.add(*box((0, D + .01, 1.0), (.86, .03, 2.0)), 1); B.add(*sphere((.32, D + .05, 1.0), .035), 2); B.add(*box((0, D + .4, .06), (2.4, .8, .12)), 1)
        h = B.done('Haeuschen', [M[f'hut{i % 5}'], M['white'], M['roof']], flat=True); h.location = (x, -9.2, 0)
    # Gras und Blumen
    cl = []
    for k in range(5):
        V, F, C, off = [], [], [], 0
        for _ in range(46):
            p = np.r_[rng.normal(0, .075, 2), 0]; h = rng.uniform(.07, .20); az = rng.uniform(0, 6.28); d = A([math.cos(az), math.sin(az), 0]); b = rng.uniform(.15, .7) * h; w = np.cross(d, [0, 0, 1]) * rng.uniform(.0025, .0045); s = np.linspace(0, 1, 5); g = A([.16, .33, .045]) * rng.uniform(.7, 1.25) + A([.09, .03, 0]) * rng.random()
            for q in s: c = p + d * b * q * q + [0, 0, h * q]; V += [c - w * (1 - q * .9), c + w * (1 - q * .9)]; C += [g * (.45 + .6 * q)] * 2
            F += [[off + 2 * i, off + 2 * i + 1, off + 2 * i + 3, off + 2 * i + 2] for i in range(4)]; off += 10
        if k > 2:
            for _ in range(4):
                p = np.r_[rng.normal(0, .08, 2), 0]; h = rng.uniform(.16, .26); v, f = tube([p, p + [.01, 0, h]], .0018, 5); V += list(v); F += [[i + off for i in q] for q in f]; C += [A([.15, .3, .05])] * len(v); off += len(v); pc = A([.95, .93, .88]) if k == 3 else A([.88, .10, .05]); c = p + [.01, 0, h]; tl = rng.normal(0, .3, 2)
                for j in range(9):
                    a = 2 * np.pi * j / 9; d = A([math.cos(a), math.sin(a), 0]); e = A([-d[1], d[0], 0]); z = A([0, 0, 1]); V += [c, c + d * .013 + e * .005 + z * (.004 + .013 * (d[:2] @ tl)), c + d * .021 + z * (.002 + .021 * (d[:2] @ tl)), c + d * .013 - e * .005 + z * (.004 + .013 * (d[:2] @ tl))]; F += [[off, off + 1, off + 2, off + 3]]; C += [pc] * 4; off += 4
                v, f = sphere(c + [0, 0, .003], (.006, .006, .004), 6, 8); V += list(v); F += [[i + off for i in q] for q in f]; C += [A([.9, .6, .05])] * len(v); off += len(v)
        o = mesh(f'Gras{k}', V, F, M['grass'], col=A(C)); o.location.z = -300; cl.append(o.data)
    gc = bpy.data.collections.new('Gras'); bpy.context.scene.collection.children.link(gc)
    n = 9000; xs = np.concatenate([rng.uniform(a, b, n // len(GRAS_X) + 1) for a, b in GRAS_X])[:n]; ys = -1.50 - rng.random(n) ** 1.7 * 6.0
    for x, y in zip(xs, ys): o = bpy.data.objects.new('g', cl[rng.choice(5, p=[.3, .3, .26, .09, .05])]); gc.objects.link(o); o.location = (x, y, -.01); o.rotation_euler.z = rng.uniform(0, 6.28); s = rng.uniform(.7, 1.25); o.scale = (s, s, s * rng.uniform(.8, 1.2))
    # Huegelkette, Segelboote, Moewen
    for nme, y, hgt, seed, x0, x1 in (('hill2', 2600, 260, 3., -600, 3800), ('hill1', 1900, 130, 8., 1100, 4200)):
        n, m = 260, 14; X, U = np.meshgrid(np.linspace(x0, x1, n), np.linspace(0, 1, m), indexing='ij'); e = np.sin(np.pi * (X - x0) / (x1 - x0)) ** .6; r = .55 + .25 * np.sin(X * .0031 + seed) + .14 * np.sin(X * .0083 + seed * 2) + .05 * np.sin(X * .023 + seed) + .02 * np.sin(X * .06)
        mesh(nme, np.c_[X.ravel(), (y + 500 * U).ravel(), (-3 + hgt * e * r * np.sin(U * np.pi / 2) ** .8 * (1 + .05 * np.sin(X * .02 + U * 9))).ravel()], [q[::-1] for q in grid_faces(n, m)], M[nme])
    boats = []
    for x, y, s, k in ((55, 95, 1., 'white'), (150, 170, 1.3, 'hut2'), (20, 210, 1.2, 'white'), (330, 190, 1.5, 'hut0'), (260, 90, 1., 'white')):
        t = np.linspace(-1, 1, 20); B = Build(); a = np.linspace(0, np.pi, 9); v = [[2.6 * q, -.75 * (1 - abs(q) ** 2.5) * math.cos(b), .55 - .75 * math.sin(b) * (1 - .3 * q * q)] for q in t for b in a]; B.add(v, grid_faces(20, 9), 0); B.add(*box((0, 0, .5), (4.2, .9, .06)), 0); B.tube([(.3, 0, .3), (.3, 0, 7)], .05, 0, 8)
        for tri in ([(.15, 0, 1.), (.15, 0, 6.8), (-2.5, .3, 1.)], [(.45, 0, 6.2), (.45, .15, .9), (2.5, 0, .8)]): B.add(tri, [[0, 1, 2]], 1)
        o = B.done('Boot', [M['white'], M[k]]); o.location = (x, y, -1.6); o.scale = (s,) * 3; o.rotation_euler.z = .35; boats.append(o)
    gulls = []
    for i in range(6):
        par = empty('Moewe'); 
        B = Build().add(*sphere((0, 0, 0), (.20, .05, .05), 8, 12)); B.done('MKoerper', M['white'], par); wg = []
        for s in (-1, 1):
            v = [(.07, 0, 0), (-.07, 0, 0), (.10, s * .28, .04), (-.05, s * .28, .04), (-.06, s * .62, 0), (-.10, s * .60, 0)]; w = mesh('MFl', v, [[0, 1, 3, 2], [2, 3, 5, 4]], M['white'], par); wg.append((s, w))
        gulls.append((par, wg, A([rng.uniform(6, 45), rng.uniform(14, 34), rng.uniform(4.5, 9)]), rng.uniform(0, 6)))
    return dict(boats=boats, gulls=gulls)

def bake_sky(w):
    """rechnet den prozeduralen Himmel einmal in ein Panorama: spart je Strahl das teure Wolkenrauschen"""
    import tempfile
    main_sc = bpy.context.scene; sc = bpy.data.scenes.new('Himmelsbake'); sc.world = w; cd = bpy.data.cameras.new('Pano'); cd.type = 'PANO'
    cam = bpy.data.objects.new('Pano', cd); sc.collection.objects.link(cam); cam.rotation_euler = (math.pi / 2, 0, -math.pi / 2); sc.camera = cam
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 1; sc.cycles.use_denoising = False
    cd.panorama_type = 'EQUIRECTANGULAR'
    sc.render.resolution_x, sc.render.resolution_y = 4096, 2048; sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '16'; sc.render.image_settings.exr_codec = 'DWAA'
    fn = os.path.join(tempfile.mkdtemp(), 'himmel.exr'); sc.render.filepath = fn; bpy.ops.render.render(write_still=True, scene=sc.name)
    img = bpy.data.images.load(fn); img.pack(); bpy.data.scenes.remove(sc); bpy.data.objects.remove(cam)
    w2 = bpy.data.worlds.new('HimmelBild'); w2.use_nodes = True; t = w2.node_tree; e = t.nodes.new('ShaderNodeTexEnvironment'); e.image = img
    t.links.new(e.outputs[0], t.nodes['Background'].inputs[0]); w2.cycles.sampling_method = 'MANUAL'; w2.cycles.sample_map_resolution = 512; main_sc.world = w2

SUN = norm([.66, -.62, .43])
def light():
    sc = bpy.context.scene; w = bpy.data.worlds.new('Himmel'); sc.world = w; w.use_nodes = True
    s = Mat.__new__(Mat); s.t = w.node_tree; d = s.n('NewGeometry', 4); d = s.n('VectorMath', 0, {0: d, 1: (-1., -1., -1.)}, operation='MULTIPLY')
    z = s.n('SeparateXYZ', 0, {0: d}).node.outputs[2]
    sky = s.ramp(z, [(0, (.95, .74, .55)), (.02, (.74, .74, .73)), (.075, (.38, .61, .82)), (.30, (.12, .34, .70)), (1, (.04, .15, .44))])
    dn = s.math('ADD', s.math('MAXIMUM', z, 0.), .10); uv = s.n('VectorMath', 0, {0: d, 1: s.n('CombineXYZ', 0, {0: dn, 1: dn, 2: dn})}, operation='DIVIDE')
    uv = s.n('Mapping', 0, {'Vector': uv, 'Scale': (.8, .8, 0.), 'Location': (3.1, .6, 0)})
    c = s.noise(1.05, 9, uv, .58); c2 = s.noise(1.05, 9, s.n('Mapping', 0, {'Vector': uv, 'Location': (.10, -.10, 0)}), .58)
    mask = s.ramp(c, [(.50, (0, 0, 0)), (.68, (1, 1, 1))]); hz = s.n('MapRange', 0, {'Value': z, 'From Min': .015, 'From Max': .10})
    shade = s.n('MapRange', 0, {'Value': s.math('SUBTRACT', c, c2), 'From Min': -.09, 'From Max': .09})
    cc = s.mix(shade, (.52, .50, .56), (1.12, .98, .84)); col = s.mix(s.math('MULTIPLY', s.math('MULTIPLY', mask, hz), .88), sky, cc)
    dot = s.n('VectorMath', 1, {0: d, 1: tuple(SUN)}, operation='DOT_PRODUCT'); gl = s.math('POWER', s.math('MAXIMUM', dot, 0.), 24.)
    col = s.mix(1., col, s.mix(gl, (0, 0, 0), (.75, .48, .24)), 'ADD')
    s.t.links.new(col, s.t.nodes['Background'].inputs[0]); s.t.nodes['Background'].inputs[1].default_value = .95
    bake_sky(w)
    l = bpy.data.lights.new('Sonne', 'SUN'); l.energy = 5.6; l.angle = .012; l.color = (1., .84, .64); o = link(bpy.data.objects.new('Sonne', l)); o.rotation_euler = Vector(SUN).to_track_quat('Z', 'Y').to_euler()

# ------------------------------------------------------------------ Animation
def key(ob, f, **kw):
    for a, v in kw.items():
        if a == 'ry': ob.rotation_euler[1] = v; ob.keyframe_insert('rotation_euler', index=1, frame=f)
        else: setattr(ob, a, v); ob.keyframe_insert(a, frame=f)

def bumpf(f, a, b, e=10):  return float(smooth(f, a, a + e) * (1 - smooth(f, b - e, b)))

BLINKS = [30, 78, 134, 176, 183, 232, 300]
def animate(root, bk, pl, env, M):
    arm = pl['arm']; pb = arm.pose.bones; p, ar = bk['chain']; N = len(bk['links']); LT = ar[-1]
    for f in range(0, NF + 2):
        th = 2 * math.pi * f / CRANK_T + .5; x = VEL * f; sw = math.sin(th)
        key(root, f, location=(x, 0, 0)); root.rotation_euler = (.012 * sw, 0, 0); root.keyframe_insert('rotation_euler', frame=f)
        for w in bk['wheels']: key(w, f, ry=x / WR)
        key(bk['crank'], f, ry=th)
        # Koerper: leichtes Wippen
        bz = .005 * math.cos(2 * th + .6); roll = -.030 * sw; hip = A([HX, HZ + bz])
        b = pb['body']; b.location = (0, bz, 0); b.keyframe_insert('location', frame=f)
        look = bumpf(f, 122, 190, 14); glance = bumpf(f, 40, 74, 12); squawk = bumpf(f, 148, 172, 7)
        out_ = bumpf(f, 285, 400, 14)
        yaw = -.50 * look - .30 * glance + .35 * out_ + .03 * math.sin(f * .07)
        nod = .035 * math.sin(2 * th - .5); up = -.10 * squawk + .06 * look
        def rot(n, pitch=0., yw=0., rl=0.): q = pb[n]; q.rotation_euler = (rl, yw, -pitch); q.keyframe_insert('rotation_euler', frame=f)
        rot('body', .012 * math.cos(2 * th), 0, roll); rot('neck1', nod, yaw * .15, -roll * .6)
        rot('neck2', -nod * 1.1 + up * .3, yaw * .35, -roll * .4); rot('head', -nod * .7 + up, yaw * .50, .10 * look + .05 * math.sin(f * .05))
        rot('jaw', .27 * squawk * (.75 + .25 * math.cos(f * 1.3)) - .002)
        bl = max([math.exp(-((f - q) / 1.7) ** 2) for q in BLINKS]); 
        rot('lidR', 0, 0, 2.15 * bl); rot('lidL', 0, 0, -2.15 * bl)
        kb = pl['pouch'].data.shape_keys.key_blocks
        for n, v in (('tief', .55 * math.sin(2 * th - 1.6) + .3 * squawk), ('seite', .5 * math.sin(th - .8) + .5 * (look - bumpf(f - 5, 122, 190, 14)) * 2)): kb[n].value = max(-1, min(1, v)); kb[n].keyframe_insert('value', frame=f)
        ph = 2 * math.pi * f / 13.
        for t in pl['tails']:
            kb = t.data.shape_keys.key_blocks
            for n, v in (('cos', math.cos(ph)), ('sin', math.sin(-ph))): kb[n].value = v; kb[n].keyframe_insert('value', frame=f)
        for (sd, pd), (_, thg, sh, ft) in zip(bk['pedals'], pl['legs']):
            a = th if sd > 0 else th + math.pi; pp = A([BB[0] + CR * math.cos(a), BB[2] - CR * math.sin(a)]); tip = .10 * math.sin(a) + .10
            key(pd, f, location=(pp[0], sd * PY, pp[1]), ry=tip)
            off = A([-.045, .043]); an = pp + A([off[0] * math.cos(tip) + off[1] * math.sin(tip), -off[0] * math.sin(tip) + off[1] * math.cos(tip)])
            d = an - hip; D = min(np.linalg.norm(d), L1 + L2 - 1e-4); d /= np.linalg.norm(d); c = (L1 ** 2 + D ** 2 - L2 ** 2) / (2 * L1 * D); s = math.sqrt(1 - c * c)
            kn = hip + L1 * (d * c + A([-d[1], d[0]]) * s); e = lambda q: math.atan2(-q[0], -q[1])
            key(thg, f, location=(hip[0], sd * PY * .93, hip[1]), ry=e(kn - hip)); key(sh, f, location=(kn[0], sd * PY * .95, kn[1]), ry=e(an - kn)); key(ft, f, location=(an[0], sd * PY, an[1]), ry=tip)
        # Kette: oberer Trum laeuft nach vorn
        o = f * 2 * math.pi / CRANK_T * .070
        for i, l in enumerate(bk['links']):
            s = o + LT * i / N; k = math.floor(s / LT); s -= k * LT; q = A([np.interp(s, ar, p[:, 0]), np.interp(s, ar, p[:, 1])]); r = A([np.interp((s + .004) % LT, ar, p[:, 0]), np.interp((s + .004) % LT, ar, p[:, 1])]) - q
            an = -math.atan2(r[1], r[0]); pv = l.get('a', an); an += 2 * math.pi * round((pv - an) / (2 * math.pi)); l['a'] = an
            key(l, f, location=(q[0], -.052, q[1]), ry=an)
        for par, wg, c, ph0 in env['gulls']:
            q = f * .012 + ph0; par.location = c + A([f * .10 + 3 * math.cos(q), 3 * math.sin(q), .4 * math.sin(q * 2)]); par.keyframe_insert('location', frame=f)
            fl = .45 * math.sin(f * .42 + ph0) * (.5 + .5 * math.sin(f * .05 + ph0))+.12
            for s, w in wg: w.rotation_euler[0] = s * fl; w.keyframe_insert('rotation_euler', index=0, frame=f)
        t = M['seatime'].node; t.outputs[0].default_value = f * .016; t.outputs[0].keyframe_insert('default_value', frame=f)
    # Kameras: je Einstellung eine eigene, damit Schnitte keine Bewegungsunschaerfe ziehen
    sc = bpy.context.scene; cams = []
    def lerp(a, b, k): return A(a) * (1 - k) + A(b) * k
    X4 = VEL * 257
    spec = [
        dict(a=(2.55, -3.25, 1.05), b=(.50, -3.75, .95), ta=(.10, 0, .80), tb=(.06, 0, .79), la=44, lb=46, fs=2.8, focus=(.05, -.1, 1.1)),
        dict(a=(1.25, -1.75, 1.52), b=(.95, -1.80, 1.44), ta=(.20, -.05, 1.38), tb=(.19, -.06, 1.40), la=66, lb=72, fs=8., focus=(.15, -.07, 1.50)),
        dict(a=(-1.25, -1.05, .30), b=(-.75, -1.45, .42), ta=(.02, 0, .47), tb=(.03, 0, .52), la=30, lb=32, fs=3.5, focus=(-.05, -.12, .4)),
        dict(a=(X4 - 1.7, -1.05, .62), b=(X4 - 1.2, -1.30, 2.35), ta=(0, 0, .85), tb=(0, 0, .75), la=32, lb=38, fs=4., focus=(0, 0, .9), world=True)]
    for i, ((f0, f1), s) in enumerate(zip(SHOTS, spec)):
        cd = bpy.data.cameras.new(f'Kamera{i + 1}'); co = link(bpy.data.objects.new(f'Kamera{i + 1}', cd)); co.rotation_mode = 'QUATERNION'; cd.dof.use_dof = True; cd.dof.aperture_fstop = s['fs']; cd.clip_end = 6000; cd.clip_start = .02; prev = None
        for f in range(f0 - 1, f1 + 2):
            k = float(smooth(f, f0 - 25, f1 + 25)); bx = A([VEL * f, 0, 0]); w = s.get('world'); pos = lerp(s['a'], s['b'], k) + (0 if w else bx); tg = lerp(s['ta'], s['tb'], k) + bx
            j = .006; pos = pos + j * A([math.sin(f * .11 + i), math.sin(f * .083 + 2 * i), math.sin(f * .13 + 3 * i)])
            q = Vector(tg - pos).to_track_quat('-Z', 'Y')
            if prev is not None: q.make_compatible(prev)
            prev = q.copy(); key(co, f, location=pos, rotation_quaternion=q)
            cd.lens = s['la'] + (s['lb'] - s['la']) * k; cd.keyframe_insert('lens', frame=f); cd.dof.focus_distance = float(np.dot(A(s['focus']) + bx - pos, norm(tg - pos))); cd.dof.keyframe_insert('focus_distance', frame=f)
        mk = sc.timeline_markers.new(f'Einstellung {i + 1}', frame=f0); mk.camera = co; cams.append(co)
    return cams

def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser(); ap.add_argument('--blend'); ap.add_argument('--frames', default=''); ap.add_argument('--out', default='frames'); ap.add_argument('--scale', type=int, default=100); ap.add_argument('--samples', type=int, default=48)
    ap.add_argument('--cam', help='x,y,z,tx,ty,tz,mm relativ zum Rad (Testbild)'); a = ap.parse_args(argv)
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
    bpy.context.preferences.edit.keyframe_new_interpolation_type = 'LINEAR'
    sc.render.engine = 'CYCLES'; sc.render.fps = FPS; sc.frame_start = 1; sc.frame_end = NF; r = sc.render; r.resolution_x, r.resolution_y, r.resolution_percentage = 1920, 1080, a.scale
    c = sc.cycles; c.device = 'CPU'; c.samples = a.samples; c.use_adaptive_sampling = True; c.adaptive_threshold = .03; c.use_denoising = True; c.max_bounces = 4; c.diffuse_bounces = 2; c.glossy_bounces = 2; c.use_light_tree = False; c.transmission_bounces = 2; c.caustics_reflective = c.caustics_refractive = False; c.sample_clamp_indirect = 4.
    r.use_motion_blur = True; r.motion_blur_shutter = .26; r.use_persistent_data = True
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Punchy'; sc.view_settings.exposure = .95
    M = make_mats(); root = empty('Fahrt'); bk = bike(M, root); pl = pelican(M, root); env = world(M); light(); cams = animate(root, bk, pl, env, M)
    print('Szene fertig', len(bpy.data.objects), 'Objekte', flush=True)
    if a.cam:
        v = list(map(float, a.cam.split(','))); cd = bpy.data.cameras.new('T'); T = link(bpy.data.objects.new('T', cd), root); T.location = v[:3]; T.rotation_euler = Vector(A(v[3:6]) - A(v[:3])).to_track_quat('-Z', 'Y').to_euler(); cd.lens = v[6]
    if a.blend: sc.camera = cams[0]; bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(a.blend), compress=True)
    if a.frames:
        os.makedirs(a.out, exist_ok=True); fr = []
        for s in a.frames.split(','): x = s.split('-'); fr += range(int(x[0]), int(x[-1]) + 1)
        import time
        for f in fr:
            fn = os.path.join(os.path.abspath(a.out), f'{f:04d}.png')
            if os.path.exists(fn): continue
            bpy.data.collections['Gras'].hide_render = f < SHOTS[3][0]     # nur in Einstellung 4 im Bild
            sc.frame_set(f); sc.camera = T if a.cam else cams[[i for i, (p, q) in enumerate(SHOTS) if p <= f <= q][0]]
            t = time.time(); r.filepath = fn; bpy.ops.render.render(write_still=True); print('Bild', f, round(time.time() - t, 1), 's', flush=True)

if __name__ == '__main__': main()
