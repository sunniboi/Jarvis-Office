"""Trickfilm 'Fischdieb': Pelikan, Moewe, Rampe. 40 s, 24 Bilder/s. Nutzt Modell und Helfer aus ../pelikan/pelikan.py.
  python film.py --material ORDNER --frames 1-960 --out frames --samples 8      (setzt nach Abbruch fort)"""
import argparse, math, os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'pelikan'))
import bpy
import numpy as np
from mathutils import Matrix, Vector, Euler
from skimage.measure import marching_cubes
import pelikan as P
from pelikan import A, Build, Feathers, mesh, tube, spline, sphere, box, grid_faces, norm, smooth, link, empty, key, scatter, rng
NF = 960
SHOTS = [(1, 96), (97, 168), (169, 288), (289, 348), (349, 420), (421, 504), (505, 576), (577, 684), (685, 744), (745, 816), (817, 960)]
GRAS = {0, 6, 10}; ABEND = {10}                  # Einstellungen (Index) mit Gras bzw. Abendlicht
TAU0, TAIR, RL, RH = 568., 24., 1.5, .55         # Absprungzeit, Flugdauer, Rampe
GRAB, DROP, CATCH, GULP = 247, 622, 652, 778

def K(f, *k):
    """weich interpolierte Schluesselwerte (Bild, Wert)"""
    if f <= k[0][0]: return np.asarray(k[0][1], float) * 1.
    for (a, u), (b, v) in zip(k, k[1:]):
        if f <= b: s = float(smooth(f, a, b)); return np.asarray(u, float) * (1 - s) + np.asarray(v, float) * s
    return np.asarray(k[-1][1], float) * 1.
def pulse(f, a, b, e=6): return float(smooth(f, a, a + e) * (1 - smooth(f, b - e, b)))

def tau(f):
    if f < 577: return float(f)
    if f < 685: return 560 + (f - 577) * .27
    return 587.5 + (f - 685)
_T = np.arange(-10, 900, .25)
_v = np.interp(_T, [0, 348, 390, 592, 640, 700], [.1325, .1325, .25, .25, .15, .14])
_X = np.r_[0, np.cumsum(_v[:-1]) * .25]; _X -= np.interp(0, _T, _X)
_w = np.interp(_T, [0, 348, 380, 420, TAU0 - 6, TAU0, TAU0 + TAIR + 2, 604, 640], [1, 1, 2.3, 1.9, 1.9, 0, 0, 1.2, 1]) * 2 * math.pi / P.CRANK_T
_TH = np.r_[0, np.cumsum(_w[:-1]) * .25] + .5
xr = lambda t: float(np.interp(t, _T, _X)) - .46
XRE = xr(TAU0)                                   # Ende der Rampe
def boden(x):
    s = x - (XRE - RL); return 0. if s <= 0 else RH * (s / RL) ** 1.7 if s <= RL else RH + RH * 1.7 / RL * (s - RL)
def lage(t):
    """Hinterradkontakt und Neigung -> Wurzel des Fahrrads"""
    x = xr(t)
    if t <= TAU0: z = boden(x); p = math.atan2(boden(x + .96) - z, .96)
    elif t <= TAU0 + TAIR:
        u = (t - TAU0) / TAIR; z = RH * (1 - u) + 4.9 * u * (1 - u); p0 = math.atan2(RH * 1.7 / RL * .96, .96); p = p0 * (1 - smooth(u, 0, .8)) + .13 * smooth(u, .55, 1) * 1.
    else:
        u = t - TAU0 - TAIR; z = .13 * abs(math.sin(u * .42)) * math.exp(-u / 6); p = .13 * math.exp(-u / 3.5) * math.cos(u * .5)
    return Matrix.Translation((x + .46 * math.cos(p), 0, z + .46 * math.sin(p))) @ Matrix.Rotation(-p, 4, 'Y'), p

# ------------------------------------------------------------------ Vorwaertskinematik des Pelikan-Skeletts
BK = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0))).to_4x4()
HEADS = dict(body=(-.22, 0, .72), neck1=P.JP[0], neck2=P.JP[1], head=P.JP[2], jaw=(.15, 0, 1.485))
def fk(rots, bz, bis='jaw'):
    M = Matrix.Translation((0, 0, bz))
    for n in ('body', 'neck1', 'neck2', 'head', 'jaw'):
        h = Vector(HEADS[n]); M = M @ Matrix.Translation(h) @ BK @ Euler(rots[n]).to_matrix().to_4x4() @ BK.inverted() @ Matrix.Translation(-h)
        if n == bis: break
    return M

def pose(f):
    """Schauspiel des Pelikans: alle Kanaele je Bild"""
    t = tau(f); th = float(np.interp(t, _T, _TH)); sw = math.sin(th); g = 1 - pulse(t, TAU0 - 4, TAU0 + TAIR + 4, 4)
    land = math.exp(-((t - TAU0 - TAIR - 4) / 3.) ** 2)
    yaw = K(f, (100, 0), (112, -.30), (135, -.30), (150, .05), (205, .0), (218, .55), (240, .30), (252, -.10), (262, -.45), (280, -.30), (289, -.05), (304, -.08), (314, -.52), (347, -.50), (360, 0), (577, 0), (600, -.10), (684, 0), (745, -.15), (760, -.15), (785, -.5), (815, -.5), (830, 0), (885, 0), (900, .45), (925, .45), (940, 0))
    dn = K(f, (205, 0), (222, -.12), (238, .16), (250, .05), (264, -.20), (289, .42), (304, .42), (313, .0), (326, .0), (332, -.14), (346, -.10), (352, .12), (420, .12), (505, .05), (577, .0), (612, -.10), (640, -.50), (CATCH, -.42), (664, .10), (684, 0), (748, .0), (762, -.45), (GULP + 4, -.42), (790, .02), (816, 0))
    st = K(f, (345, 0), (360, .30), (560, .28), (576, .12), (600, .0), (684, 0), (745, 0))                    # Hals nach vorn gestreckt
    snap = max(pulse(f, a, a + 14, 5) for a in (441, 466, 489))
    jaw = .05 * pulse(f, 120, 133) + .30 * pulse(f, 232, 246) + .55 * pulse(f, 258, 289, 5) + .50 * pulse(f, 324, 348, 5) * (.8 + .2 * math.cos(f * 1.25)) + .34 * snap + .30 * pulse(f, 585, 612, 8) + .62 * pulse(f, 626, CATCH + 5, 5) + .10 * pulse(f, CATCH, GULP, 3) + .05 * pulse(f, 784, 812)
    bob = .06 * math.sin(2 * th) * (1 if f < 205 or f > 816 else .35)
    bl = max(math.exp(-((f - q) / 1.7) ** 2) for q in (40, 118, 150, 190, 296, 310, 319, 356, 600, 672, 705, 752, 840, 910))
    auf = -.45 * pulse(f, 222, 289) - .55 * pulse(f, 312, 347) - .35 * pulse(f, 577, CATCH + 8); smug = .75 * pulse(f, 782, 816, 8)
    lid = lambda extra=0.: max(2.15 * bl, auf + smug, 2.15 * extra)
    z = pulse(f, 793, 806, 4); bz = .005 * math.cos(2 * th + .6) * g - .035 * land + .03 * pulse(t, TAU0 + 2, TAU0 + TAIR + 1, 5); ro = -.030 * sw * g
    R = dict(body=(ro, 0, -.10 * st - .012 * math.cos(2 * th)), neck1=(-ro * .6, yaw * .15, -(.95 * st + bob * .5 + .12 * land)), neck2=(-ro * .4, yaw * .35, -(.55 * st - bob + dn * .35)),
             head=(.06 * math.sin(f * .05) - .12 * pulse(f, 314, 347), yaw * .5, -(-1.15 * st + bob * .6 + dn * .8 + .10 * snap - .10 * land)), jaw=(0, 0, -(jaw - .002)))
    voll = pulse(f, CATCH, GULP + 3, 4); sch = pulse(f, GULP - 3, GULP + 12, 5)
    tief = .5 * math.sin(2 * th - 1.6) * g + .4 * jaw + 1.5 * voll + 1.2 * land - 1.2 * sch
    return dict(t=t, th=th, sw=sw, g=g, R=R, bz=bz, lidR=lid(z), lidL=lid(), tief=max(-1, min(1, tief)), seite=max(-1, min(1, .5 * math.sin(th - .8) * g - yaw * .3)),
                whee=pulse(f, 598, 676, 16))

# ------------------------------------------------------------------ Moewe
def moewe(M):
    root = empty('Moewe2'); h = .0035; lo = A([-.26, -.09, -.10]); hi = A([.27, .09, .12]); n = ((hi - lo) / h).astype(int)
    g = np.stack(np.meshgrid(*[lo[i] + h * np.arange(n[i]) for i in range(3)], indexing='ij'), -1)
    def ell(c, r): q = (g - A(c)) / A(r); k0 = np.linalg.norm(q, axis=-1); k1 = np.linalg.norm(q / A(r), axis=-1); return k0 * (k0 - 1) / np.maximum(k1, 1e-6)
    def su(a, b, k): m = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - m) + a * m - k * m * (1 - m)
    d = su(su(ell((0, 0, 0), (.17, .060, .062)), ell((.135, 0, .030), (.070, .040, .042)), .05), ell((.200, 0, .052), (.045, .036, .038)), .03); d = su(d, ell((-.17, 0, .006), (.08, .034, .020)), .04)
    V, F, _, _ = marching_cubes(d, 0); V = V * h + lo; F = F[:, ::-1]; wh = A([.90, .90, .88]); gr = A([.34, .37, .41]); bk = A([.035, .035, .04])
    mesh('MoeweKoerper', V, F, M['skin'], root, col=np.tile(wh, (len(V), 1)))
    au = A([.212, .0305, .062]); keep = lambda p: ((np.linalg.norm(np.abs(p) * [1, 1, 1] - au, axis=1) > .0125) & (np.linalg.norm(p - A([.243, 0, .048]), axis=1) > .016)).astype(float)
    p, N, S = scatter(V, F, lambda q: np.interp(q[:, 0], [-.2, .05, .15, .22], [.024, .020, .011, .0065]), 6., keep); k = len(p); fe = Feathers(); one = lambda q: np.ones((len(q), 1))
    fe.add(p, np.tile([-1., 0, -.12], (k, 1)) + rng.normal(0, .07, (k, 3)), N, S * 1.9, S * .85, np.where((smooth(p[:, 2], .018, .034) * smooth(p[:, 0], .13, .08) > .5)[:, None], gr, wh) * (.93 + .07 * rng.random(k))[:, None], one(p), rows=5, cols=3, lift=.09, droop=.12)
    a = np.linspace(-1, 1, 11); r0 = np.c_[-.20 + .02 * np.abs(a), .026 * a, .008 - .004 * np.abs(a)]; fe.add(r0, np.c_[-np.ones(11), .42 * a, 0 * a], np.tile([0, 0, 1.], (11, 1)), .13, .036, wh, one(r0), rows=8, cols=5, lift=.02, droop=.06)
    fe.done('MoeweFedern', M['feather'], [], parent=root)
    B = Build(); t = np.linspace(0, 1, 22); B.tube(np.c_[.236 + .062 * t, 0 * t, .050 - .004 * t - .016 * smooth(t, .7, 1)], np.interp(t, [0, .3, .7, .9, 1], [.0125, .0092, .0080, .0055, .001]), 0, 14); B.tube(np.c_[.236 + .050 * t, 0 * t, .041 - .004 * t], np.interp(t, [0, .6, .85, 1], [.0095, .0066, .0068, .001]), 0, 14); B.add(*sphere((.278, 0, .0355), (.006, .0072, .0045)), 1); B.done('MoeweSchnabel', [M['moeweschnabel'], M['red']], root)
    for s in (-1, 1):
        v, f = sphere((0, 0, 0), 1., 48, 48); q = norm(A([.25, s, .1])); an = np.degrees(np.arccos(np.clip(v @ q, -1, 1)))[:, None]
        mesh('MoeweAuge', v * .0088 + au * [1, s * .92, 1], f, M['eye'], root, col=np.where(an < 30, A([.004] * 3), np.where(an < 56, A([.72, .58, .18]), A([.5, .08, .03])))); v, f = sphere(au * [1, s * .92, 1] + norm(A([.55, s * .75, .45])) * .0082, .0014, 8, 8); mesh('MoeweGlanz', v, f, M['lamp'], root)
    beine = empty('MoeweBeine', root); B = Build()
    for s in (-1, 1):
        B.tube([(-.02, s * .022, -.045), (-.01, s * .024, -.085), (-.005, s * .024, -.125)], .0042, 0, 10)
        for w in (-.5, 0, .5): B.tube([(-.005, s * .024, -.123), (.045, s * .024 + .030 * w, -.128)], [.0035, .002], 0, 8)
    B.done('MoeweFuss', M['moewebein'], beine); fl = []
    for s in (-1, 1):
        gi = empty('FluegelInnen', root); gi.location = (.050, s * .036, .034); go = empty('FluegelAussen', gi); go.location = (.030, s * .235, .0)
        up = [0, 0, 1.]
        def reihe(fe, cnt, y0, y1, x0, x1, L0, L1, o0, o1, w, z, c, tip=None, tat=.7):
            u = np.linspace(0, 1, cnt); r = np.c_[x0 + (x1 - x0) * u, s * (y0 + (y1 - y0) * u), np.full(cnt, z)]; fe.add(r, np.c_[-np.ones(cnt), s * (o0 + (o1 - o0) * u), 0 * u], np.tile(up, (cnt, 1)), L0 + (L1 - L0) * u, w, c * (.95 + .05 * rng.random(cnt))[:, None], one(r), rows=12, cols=5, lift=.03, droop=.07, tipcol=tip, tipat=tat, sink=0, tilt=-s * .08)
        fe = Feathers(); reihe(fe, 15, -.02, .245, -.005, .030, .150, .150, .0, .10, .034, .000, gr, wh, .86); reihe(fe, 16, -.02, .25, .002, .034, .095, .090, .0, .12, .030, .006, gr); reihe(fe, 18, -.02, .25, .010, .038, .050, .048, .0, .15, .024, .011, gr * 1.06); fe.done('FluegelI', M['feather'], [], parent=gi)
        t = np.linspace(0, 1, 16); mesh('ArmI', *tube(np.c_[.012 + .026 * t, s * (-.03 + .27 * t), 0 * t + .004], .016 - .006 * t, 12), M['moewegrau'], gi)
        fe = Feathers(); reihe(fe, 11, .0, .20, .0, -.035, .150, .225, .12, 2.6, .032, .000, gr, bk, .42); reihe(fe, 12, .0, .19, .004, -.022, .092, .105, .12, 1.9, .028, .006, gr); reihe(fe, 13, .0, .19, .010, -.012, .048, .050, .15, 1.5, .022, .010, gr * 1.06); fe.done('FluegelA', M['feather'], [], parent=go)
        mesh('ArmA', *tube(np.c_[.008 - .030 * t, s * (.20 * t), 0 * t + .004], .0105 - .006 * t, 12), M['moewegrau'], go); fl.append((s, gi, go))
    root.scale = (1.25,) * 3
    return dict(root=root, fl=fl, beine=beine)

def moewe_lage(f, x, bm):
    """Ort (relativ zum Rad), Kurs, Nicken, Rollen, Schlagstaerke, Gefaltet"""
    if f < 169: p = (-9, 14, 7); return A(p) + [x, 0, 0], 0, 0, 0, .5, 0
    if f < 349:
        p = K(f, (169, (-5.5, 3.6, 4.2)), (200, (-1.6, 2.6, 2.7)), (226, (.25, 1.35, 1.55)), (241, (.50, .45, 1.02)), (GRAB + 2, (.50, .40, 1.02)), (262, (.85, -.25, 1.55)), (288, (3.4, -.9, 2.7)), (340, (9, -.5, 4)))
        return A(p) + [x, 0, 0], K(f, (169, -.5), (215, -.75), (232, -1.5), (252, -1.5), (276, -.05)), K(f, (200, .25), (226, .2), (240, -.35), (250, -.45), (275, -.25)), K(f, (200, .2), (226, .1), (252, 0), (262, .5), (288, .1)), K(f, (200, .35), (226, .6), (236, 1.1), (280, 1.)), 0
    if f < 577:
        hop = max(pulse(f, a + 2, a + 22, 8) for a in (441, 466, 489)); q = f * .07
        return A([x + K(f, (421, 1.75), (470, 1.45), (504, 1.35), (520, 1.5), (576, 1.9)) + .25 * hop, .10 + .12 * math.sin(q), K(f, (421, 1.62), (504, 1.58), (520, 1.75), (560, 1.75), (576, 1.9)) + .22 * hop + .03 * math.sin(f * .6)]), .1 * math.sin(q), -.10 - .25 * hop, .15 * math.sin(q * .8), .95, 0
    if f < 685:
        p = K(f, (577, (1.45, .10, 2.55)), (612, (1.05, .10, 2.95)), (DROP, (.98, .10, 3.02)), (650, (1.5, .5, 3.35)), (684, (2.3, 1.1, 3.7))); return A(p) + [x, 0, 0], K(f, (577, 0), (606, 0), (DROP, -.5), (684, .6)), K(f, (577, -.15), (606, -.2), (DROP, -.9), (684, -.3)), K(f, (DROP, 0), (684, .3)), 1.15, 0
    if f < 817: return A([x + 6, 5, 5]), 0, 0, 0, .6, 0
    gl = K(f, (817, (-1.2, 1.9, 2.3)), (850, (-.1, 1.0, 1.75)), (872, (.545, .05, 1.10)), (880, (.545, .0, .99)))
    return A(gl) + [x, 0, 0], K(f, (817, -.35), (850, -.5), (872, 0)), K(f, (817, -.1), (860, -.45), (880, -.08)), K(f, (817, .1), (872, 0)), K(f, (817, .5), (860, 1.), (876, .3), (884, 0)), K(f, (874, 0), (888, 1))

# ------------------------------------------------------------------ Kulisse: freie Texturen, Himmel, Rampe
def texturen(M, ordner):
    def img(n, farbe):
        i = bpy.data.images.load(os.path.join(ordner, n), check_existing=True)
        if not farbe: i.colorspace_settings.name = 'Non-Color'
        return i
    def setze(mat, name, skala, tiefe, flach=False, objekt=False, tint=None, rot=0., flecken=0.):
        m = M[mat]; m.node_tree.nodes.clear(); s = P.Mat.__new__(P.Mat); s.m = m; s.t = m.node_tree; o = s.t.nodes.new('ShaderNodeOutputMaterial'); s.p = s.t.nodes.new('ShaderNodeBsdfPrincipled'); s.t.links.new(s.p.outputs[0], o.inputs[0])
        pos = s.n('NewGeometry', 0); c = s.obj() if objekt else pos; c = s.n('Mapping', 0, {'Vector': c, 'Scale': (skala,) * 3 if np.isscalar(skala) else skala, 'Rotation': (0, 0, rot)})
        T = lambda k, fa: s.n('TexImage', 0, {'Vector': c}, image=img(f'{name}_{k}.jpg', fa), projection='FLAT' if flach else 'BOX', projection_blend=.25)
        col = T('Diffuse', True)
        if tint: col = s.mix(1., col, tint, 'MULTIPLY')
        if flecken: col = s.mix(s.math('MULTIPLY', s.noise(.35, 5, pos, .6), flecken), col, (.55, .50, .44), 'MULTIPLY')
        s.set('Base Color', col); s.set('Roughness', T('Rough', False)); s.bump(T('Displacement', False), 1., tiefe)
    setze('path', 'herringbone_pavement', .42, .018, flach=True, tint=(1.25, 1.15, 1.02), flecken=.8); setze('stone', 'grey_plaster_02', .6, .010, tint=(1.5, 1.42, 1.28)); setze('sand', 'coast_sand_01', .30, .05, flach=True, tint=(1.18, 1.05, .88))
    setze('trunk', 'jolcham_oak_bark_01', (1.3, 1.3, .8), .035, objekt=True, tint=(1.25, 1.05, .85)); m = P.Mat('planke'); M['planke'] = m.m; setze('planke', 'brown_planks_09', .8, .010, objekt=True, tint=(1.5, 1.35, 1.15))

def himmel(name, datei, dreh, staerke, deckel, tint=(1, 1, 1)):
    w = bpy.data.worlds.new(name); w.use_nodes = True; s = P.Mat.__new__(P.Mat); s.t = w.node_tree; i = bpy.data.images.load(datei)
    if i.size[0] > 4096: i.scale(4096, 2048)
    d = s.n('TexCoord', 0); e = s.n('TexEnvironment', 0, {0: s.n('Mapping', 0, {'Vector': d, 'Rotation': (0, 0, dreh)})}, image=i)
    c = s.mix(1., e, (deckel,) * 3, 'DARKEN'); c = s.mix(1., c, tint, 'MULTIPLY'); bg = s.t.nodes['Background']; s.t.links.new(c, bg.inputs[0]); bg.inputs[1].default_value = staerke; w.cycles.sampling_method = 'MANUAL'; w.cycles.sample_map_resolution = 512
    return w
def sonne(name, richtung, kraft, farbe, winkel): 
    l = bpy.data.lights.new(name, 'SUN'); l.energy = kraft; l.color = farbe; l.angle = winkel; o = link(bpy.data.objects.new(name, l)); o.rotation_euler = Vector(norm(richtung)).to_track_quat('Z', 'Y').to_euler(); return o

def rampe(M):
    B = Build(); n = 15; x = np.linspace(0, RL, n); bo = lambda q: RH * (q / RL) ** 1.7
    for a, b in zip(x[:-1], x[1:]):
        za, zb = bo(a), bo(b); v = A([[q, y, z + o] for q, z in ((a + .004, za), (b - .004, zb)) for y in (-.50, .50) for o in (-.028, -.002)]); B.add(v, [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]])
    for y in (-.42, .42):
        for q in (.55, .95, 1.42): B.add(*box((q, y, bo(q) / 2 - .02), (.07, .06, bo(q) - .02)))
    B.add(*box((1.42, 0, .30), (.05, .84, .07))); o = B.done('Rampe', M['planke'], flat=True); o.location = (XRE - RL, 0, 0)

def einmal(M):
    m = P.Mat('rotbarsch', (.9, .2, .1), .28, Coat_Weight=.6); m.set('Base Color', m.attr()); M['rotbarsch'] = m.m
    for k, c, r in (('moeweschnabel', (.90, .52, .03), .35), ('moewebein', (.82, .36, .30), .5), ('moewegrau', (.40, .43, .47), .6)): M[k] = P.Mat(k, c, r).m

# ------------------------------------------------------------------ Animation
def animiere(root, bk, pl, mw, env, M):
    pb = pl['arm'].pose.bones; p, ar = bk['chain']; N = len(bk['links']); LT = ar[-1]; fm = [o for o in bpy.data.objects if o.name.startswith('Fisch')]; beute = fm[0]; lokal = Matrix.LocRotScale(beute.location, beute.rotation_euler, beute.scale); beute.parent = None; beute.rotation_mode = 'QUATERNION'; beute.name = 'Beute'
    me = beute.data = beute.data.copy(); me.materials[0] = M['rotbarsch']; at = me.color_attributes[0]; c = np.empty(len(at.data) * 4, 'f'); at.data.foreach_get('color', c); c = c.reshape(-1, 4); auge = (c[:, :3].max(1) < .01) | (np.abs(c[:, :3] - A([.85, .78, .45])).max(1) < .02)
    hell = np.clip((c[:, :1] - .10) / .7, 0, 1); c[:, :3] = np.where(auge[:, None], c[:, :3], A([.80, .07, .03]) * (1 - hell) + A([1., .42, .20]) * hell); at.data.foreach_set('color', c.ravel())   # roter Fisch: bleibt vor Wolken erkennbar
    root.rotation_mode = 'QUATERNION'; zust = {}; vorq = {}
    def setzm(o, m, f, name):
        l, q, s = m.decompose()
        if name in vorq: q.make_compatible(vorq[name])
        vorq[name] = q.copy(); o.rotation_mode = 'QUATERNION'; key(o, f, location=l, rotation_quaternion=q); return s
    bits = []; ball = bpy.data.meshes.new('x'); v, fa = sphere((0, 0, 0), (1, .8, .7), 6, 8); stein = mesh('Steinchen', v, fa, M['sand'], flat=True); fe = Feathers(); fe.add(A([[0, 0, 0.]]), A([[1., 0, 0]]), A([[0, 0, 1.]]), .075, .026, A([.95, .93, .9]), A([[1.]]), rows=10, cols=5, lift=.35, droop=.55); flaum = fe.done('Flaum', M['feather'], [])
    for i in range(34): o = stein if i == 0 else link(bpy.data.objects.new('Steinchen', stein.data)); o.scale = (rng.uniform(.004, .011),) * 3; bits.append(('s', o, rng.uniform(-1, 1, 3), rng.random(3)))
    for i in range(16): o = flaum if i == 0 else link(bpy.data.objects.new('Flaum', flaum.data)); bits.append(('f', o, rng.uniform(-1, 1, 3), rng.random(3)))
    wurf = None
    for f in range(0, NF + 2):
        q = pose(f); t, th = q['t'], q['th']; mr, pitch = lage(t); x = mr.translation.x; mr = mr @ Matrix.Rotation(.012 * q['sw'] * q['g'], 4, 'X'); zust[f] = dict(m=mr, x=x, z=mr.translation.z, q=q)
        setzm(root, mr, f, 'root'); wg = (xr(t) + .46) / P.WR
        for w in bk['wheels']: key(w, f, ry=wg)
        key(bk['crank'], f, ry=th); hip = A([P.HX, P.HZ + q['bz']]); pb['body'].location = (0, q['bz'], 0); pb['body'].keyframe_insert('location', frame=f)
        for n, r in q['R'].items(): pb[n].rotation_euler = r; pb[n].keyframe_insert('rotation_euler', frame=f)
        for n, r in (('lidR', q['lidR']), ('lidL', -q['lidL'])): pb[n].rotation_euler = (r, 0, 0); pb[n].keyframe_insert('rotation_euler', frame=f)
        kb = pl['pouch'].data.shape_keys.key_blocks
        for n in ('tief', 'seite'): kb[n].value = q[n]; kb[n].keyframe_insert('value', frame=f)
        ph = 2 * math.pi * t / 13.
        for o in pl['tails']:
            kb = o.data.shape_keys.key_blocks
            for n, v in (('cos', math.cos(ph)), ('sin', math.sin(-ph))): kb[n].value = v; kb[n].keyframe_insert('value', frame=f)
        for (sd, pd), (_, thg, sh, ft) in zip(bk['pedals'], pl['legs']):
            a = th if sd > 0 else th + math.pi; pp = A([P.BB[0] + P.CR * math.cos(a), P.BB[2] - P.CR * math.sin(a)]); tip = .10 * math.sin(a) + .10; key(pd, f, location=(pp[0], sd * P.PY, pp[1]), ry=tip)
            an = pp + A([-.045 * math.cos(tip) + .043 * math.sin(tip), .045 * math.sin(tip) + .043 * math.cos(tip)]); wh = q['whee']; frei = A([.235 + .035 * math.sin(f * .16 + sd), .47 + .035 * math.cos(f * .16 + sd * 1.3)]); an = an * (1 - wh) + frei * wh; tip = tip * (1 - wh) - .75 * wh; yy = sd * (P.PY + .035 * wh)
            d = an - hip; D = min(np.linalg.norm(d), P.L1 + P.L2 - 1e-4); d /= np.linalg.norm(d); c = (P.L1 ** 2 + D ** 2 - P.L2 ** 2) / (2 * P.L1 * D); s = math.sqrt(max(0, 1 - c * c)); kn = hip + P.L1 * (d * c + A([-d[1], d[0]]) * s); e = lambda u: math.atan2(-u[0], -u[1])
            key(thg, f, location=(hip[0], yy * .93, hip[1]), ry=e(kn - hip)); key(sh, f, location=(kn[0], yy * .95, kn[1]), ry=e(an - kn)); key(ft, f, location=(an[0], yy, an[1]), ry=tip)
        o0 = (th - .5) * .070
        for i, l in enumerate(bk['links']):
            s = o0 + LT * i / N; s -= math.floor(s / LT) * LT; u = A([np.interp(s, ar, p[:, 0]), np.interp(s, ar, p[:, 1])]); s2 = (s + .004) % LT; r = A([np.interp(s2, ar, p[:, 0]), np.interp(s2, ar, p[:, 1])]) - u; an = -math.atan2(r[1], r[0]); pv = l.get('a', an); an += 2 * math.pi * round((pv - an) / (2 * math.pi)); l['a'] = an; key(l, f, location=(u[0], -.052, u[1]), ry=an)
        # Moewe
        g, yaw, ni, ro, kraft, falt = moewe_lage(f, x, mr); tw = t if f < 577 else 560 + (f - 577) * .5 if f < 685 else float(f); ta = tw * .80; fl = float(kraft) * math.sin(ta)
        gm = Matrix.Translation(Vector(g) + Vector((0, 0, -.025 * fl))) @ Euler((float(ro), float(ni), float(yaw)), 'XYZ').to_matrix().to_4x4()
        setzm(mw['root'], gm, f, 'moewe'); gm = gm @ Matrix.Scale(1.25, 4)
        for s, gi, go in mw['fl']:
            fa_ = float(falt); gi.rotation_euler = (s * (.62 * fl + .16 * (1 - fa_) - .35 * fa_), .10 * math.cos(ta) * float(kraft), s * 1.25 * fa_); go.rotation_euler = (s * (.50 * float(kraft) * math.sin(ta - 1.05) - .14 * (1 - fa_) - .25 * fa_), 0, s * .22 * fa_)
            gi.keyframe_insert('rotation_euler', frame=f); go.keyframe_insert('rotation_euler', frame=f)
        b = float(K(f, (862, .02), (874, 1))) if f > 817 else .02; mw['beine'].scale = (b,) * 3; mw['beine'].keyframe_insert('scale', frame=f)
        # Beutefisch: Korb -> Moewenschnabel -> Wurf -> Pelikanschnabel -> Schluck
        kiefer = mr @ fk(q['R'], q['bz']); im_maul = lambda k: kiefer @ Matrix.LocRotScale(Vector((.30 - .17 * k, 0, 1.452 - .01 * k)), Euler((0, .22 - .25 * k, 0)), Vector((1.10,) * 3)) 
        im_moewe = gm @ Matrix.LocRotScale(Vector((.292, 0, .020)), Euler((1.45, .15 + .10 * math.sin(t * .8), 1.50)), Vector((1.15,) * 3)); sk = 1.
        if f < GRAB: bm = mr @ lokal
        elif f < GRAB + 4: bm = (mr @ lokal).lerp(im_moewe, (f - GRAB + 1) / 5)
        elif f <= DROP: bm = im_moewe; wurf = im_moewe.copy(); wurf.translation.x -= x
        elif f < CATCH:
            u = (f - DROP) / (CATCH - DROP); ziel = im_maul(0); st = Matrix.Translation((x, 0, 0)) @ wurf; l = st.translation.lerp(ziel.translation, u) + Vector((0, 0, .55 * u * (1 - u) * 2)); qa = st.to_quaternion().slerp(ziel.to_quaternion(), u); bm = Matrix.LocRotScale(l, Euler((0, 2 * math.pi * 1. * (u - 1) , 0)).to_quaternion() @ qa, Vector((1.43 - .33 * u,) * 3))
        else: k = float(smooth(f, GULP - 8, GULP + 3)); bm = im_maul(k); sk = 1 - float(smooth(f, GULP, GULP + 4)) * .98
        s = setzm(beute, bm, f, 'beute'); beute.scale = s * sk; beute.keyframe_insert('scale', frame=f)
        # Steinchen bei der Landung, lose Federn beim Absprung und bei der Landung
        for i, (art, o, r, u) in enumerate(bits):
            if art == 's': dt = (t - TAU0 - TAIR) / 24; c = A([XRE + 6 + .1, 0, .01]); pz = c + A([(1.6 + 1.8 * u[0]), 1.3 * r[1], 0]) * max(dt, 0) + [.1 * r[0], .1 * r[2], (1.2 + 2.2 * u[1]) * max(dt, 0) - 4.9 * max(dt, 0) ** 2]; pz[2] = max(pz[2], .004) if dt > 0 else -1
            else:
                t1 = TAU0 + 2 if i % 2 else TAU0 + TAIR; dt = (t - t1) / 24; zz = lage(t1)[0].translation; pz = A([zz.x - .25 + .2 * r[0], .2 * r[1], zz.z + .95 + .2 * r[2]]) + A([2.6 * (1 - math.exp(-max(dt, 0) * 2.2)), .5 * r[1] * dt, .55 * u[2] * min(dt, .5) - .32 * max(dt, 0)]) + .05 * A([math.sin(dt * 5 + i), math.cos(dt * 4 + i), 0]); pz[2] = pz[2] if 0 < dt < 2.6 else -3
            o.rotation_euler = tuple(r * 3 + A([2.1, 1.3, 1.7]) * u * dt * 2.4); o.keyframe_insert('location', frame=f) if setattr(o, 'location', pz) else o.keyframe_insert('location', frame=f); o.keyframe_insert('rotation_euler', frame=f)
        for par, wgl, c, ph0 in env['gulls']:
            a = f * .012 + ph0; key(par, f, location=c + A([x + 8 + 3 * math.cos(a), 3 * math.sin(a), 1 + .4 * math.sin(a * 2)])); fw = .45 * math.sin(f * .42 + ph0) * (.5 + .5 * math.sin(f * .05 + ph0)) + .12
            for s, w in wgl: w.rotation_euler[0] = s * fw; w.keyframe_insert('rotation_euler', index=0, frame=f)
        n = M['seatime'].node; n.outputs[0].default_value = f * .016; n.outputs[0].keyframe_insert('default_value', frame=f)
    return zust

def kameras(z):
    sc = bpy.context.scene; cams = []; X1 = z[96]['x'] + 3.3; X11 = z[817]['x']
    def kopf(f): return A((z[f]['m'] @ fk(z[f]['q']['R'], z[f]['q']['bz'], 'head') @ Vector((.15, 0, 1.49)))[:])
    L = lambda a, b, k: A(a, float) * (1 - k) + A(b, float) * k
    def kam(i, f, k):
        x, h = z[f]['x'], z[f]['z']; r = A([x, 0, 0])
        if i == 0: return L((X1, 1.2, 3.4), (X1, -.95, .95), k), L((x + 1, .3, 1.6), (x, 0, .95), k), 30, 4., r + [0, 0, 1]
        if i == 1: return r + L((1.7, -3.4, 1.0), (-.5, -3.6, 1.1), k), r + [.08, 0, .83], 42, 3.5, r + [.1, 0, 1.1]
        if i == 2: return r + L((2.55, -2.0, 1.30), (2.15, -2.35, 1.35), k), r + L((.30, .25, 1.22), (.45, 0, 1.36), k), L(40, 38, k), 5., r + [.35, 0, 1.1]
        if i == 3: c = kopf(f) * .35 + (r + [.16, 0, 1.47]) * .65; return r + L((1.35, -1.75, 1.50), (1.05, -1.60, 1.46), k), c + [.06, 0, -.07], L(58, 66, k), 8., kopf(f)
        if i == 4: return r + L((-1.25, -1.15, .26), (.35, -1.45, .40), k), r + [.02, 0, .45], 30, 4., r + [0, -.1, .4]
        if i == 5: return r + L((2.2, -5.0, 1.15), (.9, -4.7, 1.25), k), r + [.72, 0, 1.18], 34, 4., r + [.4, 0, 1.2]
        if i == 6: return A([XRE + 4.1, -1.25, .30]), r + [0, .0, 1.0 + h * .9], L(42, 26, k), 5., r + [0, 0, 1 + h]
        if i == 7: return A([x, 0, h * .45]) + L((1.5, -4.3, .60), (.25, -3.7, 1.05), k), A([x + .42, 0, h * .80 + 1.30]), L(28, 32, k), 5., A([x + .2, 0, h + 1.2])
        if i == 8: j = .05 * math.exp(-((z[f]['q']['t'] - 594) / 4) ** 2); return r + L((2.9, -2.6, .42), (2.3, -2.9, .70), k) + [0, 0, j * math.sin(f * 2.5)], r + [.05, 0, .82 + h * 1.05], 34, 4., r + [.1, 0, 1]
        if i == 9: return r + L((1.30, -1.70, 1.50), (1.0, -1.55, 1.50), k), (kopf(f) * .35 + (r + [.16, 0, 1.49]) * .65) + [.05, 0, -.05], L(58, 68, k), 8., kopf(f)
        y = L((X11 - 2.2, -.9, .75), (X11 + 11., -.55, 1.8), k); return y, r + L((.1, 0, .88), (1.5, .35, .95), k), L(34, 40, k), 5., r + [0, 0, .9]
    for i, (f0, f1) in enumerate(SHOTS):
        cd = bpy.data.cameras.new(f'Kamera{i + 1}'); co = link(bpy.data.objects.new(f'Kamera{i + 1}', cd)); co.rotation_mode = 'QUATERNION'; cd.dof.use_dof = True; cd.clip_end = 6000; cd.clip_start = .02; vor = None
        for f in range(f0 - 1, f1 + 2):
            k = float(smooth(f, f0 - (1 if i == 0 else 20), f1 + (0 if i in (0, 10) else 20))); g = min(max(f, f0), f1); pos, ziel, mm, fs, fok = kam(i, g, k)
            if g != f: d = A([z[f]['x'] - z[g]['x'], 0, 0]) * (0 if i in (0, 6, 10) else 1); pos = pos + d; ziel = ziel + d
            pos = pos + .006 * A([math.sin(f * .11 + i), math.sin(f * .083 + 2 * i), math.sin(f * .13 + 3 * i)]); q = Vector(ziel - pos).to_track_quat('-Z', 'Y')
            if vor is not None: q.make_compatible(vor)
            vor = q.copy(); key(co, f, location=pos, rotation_quaternion=q); cd.lens = float(mm); cd.keyframe_insert('lens', frame=f); cd.dof.aperture_fstop = fs; cd.dof.focus_distance = max(.2, float(np.dot(fok - pos, norm(ziel - pos)))); cd.dof.keyframe_insert('focus_distance', frame=f)
        sc.timeline_markers.new(f'Einstellung {i + 1}', frame=f0).camera = co; cams.append(co)
    return cams

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--material', required=True); ap.add_argument('--frames', default=''); ap.add_argument('--out', default='frames'); ap.add_argument('--samples', type=int, default=8); ap.add_argument('--scale', type=int, default=100); ap.add_argument('--blend')
    a = ap.parse_args(); bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; bpy.context.preferences.edit.keyframe_new_interpolation_type = 'LINEAR'
    sc.render.engine = 'CYCLES'; sc.frame_start, sc.frame_end = 1, NF; r = sc.render; r.fps = 24; r.resolution_x, r.resolution_y, r.resolution_percentage = 1920, 1080, a.scale; c = sc.cycles; c.device = 'CPU'; c.samples = a.samples; c.use_adaptive_sampling = True; c.adaptive_threshold = .03; c.use_denoising = True; c.max_bounces = 4; c.diffuse_bounces = 2; c.glossy_bounces = 2; c.use_light_tree = False; c.transmission_bounces = 2; c.caustics_reflective = c.caustics_refractive = False; c.sample_clamp_indirect = 4.
    r.use_motion_blur = True; r.motion_blur_shutter = .3; r.use_persistent_data = True; sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Punchy'
    P.GRAS_X = [(-24, 17), (XRE - 20, XRE + 3), (_X[np.searchsorted(_T, tau(817))] - 1, _X[np.searchsorted(_T, tau(960))] + 30)]
    M = P.make_mats(); einmal(M); texturen(M, a.material); root = empty('Fahrt'); bk = P.bike(M, root); pl = P.pelican(M, root); env = P.world(M); mw = moewe(M); rampe(M); z = animiere(root, bk, pl, mw, env, M); cams = kameras(z)
    j = lambda n: os.path.join(a.material, n)
    tag = himmel('Tag', j('himmel_ingwe_beach_sunny.exr'), TAG_DREH, 2.1, 1.5); ab = himmel('Abend', j('himmel_belfast_sunset_puresky.exr'), ABEND_DREH, .42, 6., (1.25, .90, .72))
    for o in bpy.data.objects:
        if o.data and any(m and m.name.startswith('hill') for m in getattr(o.data, 'materials', [])) and not o.name.startswith(('Palme', 'Wedel')): o.hide_render = True   # Ferne kommt aus dem Himmelsfoto
    st = sonne('SonneTag', P.SUN, 5.0, (1., .88, .72), .012); sa = sonne('SonneAbend', (.95, .30, .13), 3.6, (1., .50, .22), .02)
    print('Szene fertig', flush=True); gras = bpy.data.collections['Gras']
    def licht(i): ev = i in ABEND; sc.world = ab if ev else tag; st.hide_render = ev; sa.hide_render = not ev; sc.view_settings.exposure = 1.05 if ev else 1.2; gras.hide_render = i not in GRAS
    if a.blend: licht(0); sc.camera = cams[0]; bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(a.blend), compress=True)
    os.makedirs(a.out, exist_ok=True)
    for s in filter(None, a.frames.split(',')):
        u = s.split(':'); sch = int(u[1]) if len(u) > 1 else 1; v = u[0].split('-')
        for f in range(int(v[0]), int(v[-1]) + 1, sch):
            fn = os.path.join(os.path.abspath(a.out), f'{f:04d}.png')
            if os.path.exists(fn): continue
            i = [n for n, (p, q) in enumerate(SHOTS) if p <= f <= q][0]; licht(i); r.use_motion_blur = f not in (576, 577, 684, 685); sc.frame_set(f); sc.camera = cams[i]; t0 = time.time(); r.filepath = fn[:-4] + '_tmp.png'; bpy.ops.render.render(write_still=True); os.replace(fn[:-4] + '_tmp.png', fn); print('Bild', f, round(time.time() - t0, 1), 's', flush=True)
TAG_DREH, ABEND_DREH = 0., -1.222      # Drehung, damit die Sonne im Himmelsbild zur Lampe passt
if __name__ == '__main__': main()
