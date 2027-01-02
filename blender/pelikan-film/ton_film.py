"""Mischt Musik (Kevin MacLeod, CC BY 4.0), freie Geraeusche (Freesound, CC0) und selbst erzeugte Toene auf die Bildmarken.
  python ton_film.py MATERIALORDNER ausgabe.wav"""
import glob, os, subprocess, sys, wave
import numpy as np
from scipy.signal import butter, sosfilt
SR, D, FPS = 48000, 43.0, 24
O, AUS = sys.argv[1:3]; n = int(SR * D); t = np.arange(n) / SR; r = np.random.default_rng(3); out = np.zeros((n, 2)); mus = np.zeros((n, 2)); b = lambda f: (f - 1) / FPS
bp = lambda x, lo, hi: sosfilt(butter(2, [lo, hi], 'band', fs=SR, output='sos'), x, axis=0)
def lade(name, a=0, d=None):
    c = ['ffmpeg', '-v', 'error', '-ss', str(a)] + (['-t', str(d)] if d else []) + ['-i', os.path.join(O, name), '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-']
    return np.frombuffer(subprocess.run(c, capture_output=True, check=True).stdout, '<f4').reshape(-1, 2).astype(float)
def put(x, s, g, pan=0., ziel=None):
    z = out if ziel is None else ziel; x = x if x.ndim == 2 else np.repeat(x[:, None], 2, 1); i = int(s * SR); x = x[:max(0, n - i)]; z[i:i + len(x)] += x * g * np.array([1 - pan, 1 + pan])
def norm(x): return x / max(1e-9, np.abs(x).max())
def still(x, s=.02): a = np.abs(x).max(1) > s * np.abs(x).max(); i = int(a.argmax()); return x[i:]                 # Stille am Anfang weg
def blende(x, ein, aus): k = np.arange(len(x)) / SR; return x * (np.clip(k / max(ein, 1e-4), 0, 1) * np.clip((len(x) / SR - k) / max(aus, 1e-4), 0, 1))[:, None]
# Musik: Hauptthema, Aussetzer in der Zeitlupe, Wiedereinsatz bei der Landung, ruhiges Ende
m = norm(still(lade('musik_Meatball_Parade.mp3', 0, 60))); rms = lambda x: np.sqrt((x ** 2).mean())
m *= .12 / rms(m); e = norm(still(lade('musik_Carefree.mp3', 0, 30))); e *= .11 / rms(e); S, L, AB = b(577), b(685), b(817)
put(blende(m[:int((S + .12) * SR)], .02, .12), 0, 1, ziel=mus); takt = 1.6; w = np.ceil(S / takt) * takt
put(blende(m[int(w * SR):int((w + AB - L + .5) * SR)], .01, .5), L, 1.05, ziel=mus); put(blende(e[:int((D - AB) * SR)], .15, 2.2), AB, 1, ziel=mus)
# Brandung und Wind
for c in (0, 1):
    sw = .35 + .65 * (.5 + .5 * np.sin(2 * np.pi * t / 5.3 + c * .7)) ** 2; out[:, c] += bp(r.normal(size=n), 120, 1100) * sw * .055 + bp(r.normal(size=n), 1500, 6000) * sw ** 2 * .016
zl = (t > S) & (t < L); out[zl] *= 1.3
# selbst erzeugt: Kette, Klingel, Moewe, Pelikan, Aufprall, Boing
kl = np.exp(-np.arange(int(.012 * SR)) / (.002 * SR))
for s in np.arange(0, AB, .040): 
    f = s * FPS; g = 1. if 349 <= f <= 420 else .3
    if not S < s < L: put(bp(r.normal(size=len(kl)), 2500, 7000) * kl, s, .035 * g * r.uniform(.6, 1))
def glocke(): q = np.arange(int(1.6 * SR)) / SR; return sum(a * np.sin(2 * np.pi * f * q) * np.exp(-q * d) for f, a, d in ((2100, 1, 3.5), (2112, .7, 3.2), (4630, .5, 6), (7350, .25, 10)))
for s in (1.5, 1.66, b(895), b(895) + .16): put(glocke(), s, .05, .1)
def schrei(f0, L_): q = np.arange(int(L_ * SR)) / SR; f = f0 * (1 + .35 * np.sin(np.pi * np.clip(q / L_ * 1.3, 0, 1))) * (1 + .02 * np.sin(2 * np.pi * 28 * q)); p = 2 * np.pi * np.cumsum(f) / SR; return sum(np.sin(p * h) / h for h in (1, 2, 3, 4)) * np.sin(np.pi * q / L_) ** .6
echt = sorted(glob.glob(os.path.join(O, 'ton_moewe_*.mp3')))
for i, (f, h, L_, g, p) in enumerate(((172, 1050, .5, .05, -.4), (200, 1150, .42, .06, -.2), (222, 1100, .5, .07, 0), (262, 1200, .35, .07, .2), (270, 1250, .35, .07, .3), (278, 1300, .4, .06, .4), (425, 1150, .4, .06, .4), (455, 1250, .3, .05, .4), (480, 1250, .3, .05, .4), (510, 1200, .45, .05, .4), (DROP := 622, 820, .9, .07, .3), (825, 1050, .5, .03, -.4), (892, 900, .35, .03, 0))): put(schrei(h, L_), b(f), g, p)
def kraechz(d, f0, f1): q = np.arange(int(d * SR)) / SR; saw = 2 * ((np.cumsum(f0 + (f1 - f0) * q / d) / SR) % 1) - 1; return bp(saw * (.55 + .45 * np.sign(np.sin(2 * np.pi * 34 * q))) + .3 * r.normal(size=len(q)), 250, 1700) * np.sin(np.pi * q / d) ** .5
for f, d, a, z, g in ((258, .9, 230, 150, .35), (324, .95, 170, 210, .5), (790, .5, 130, 100, .18)): put(kraechz(d, a, z), b(f), g)
def dumpf(f0, d): q = np.arange(int(d * SR)) / SR; return np.sin(2 * np.pi * np.cumsum(f0 * np.exp(-q * 9) + 38) / SR) * np.exp(-q * 7) + .25 * bp(r.normal(size=len(q)), 200, 2500) * np.exp(-q * 22)
def klack(): q = np.arange(int(.14 * SR)) / SR; return (np.sin(2 * np.pi * 210 * q) + .6 * np.sin(2 * np.pi * 530 * q)) * np.exp(-q * 38) + .5 * r.normal(size=len(q)) * np.exp(-q * 120)
for k in range(5): put(klack(), b(558) + k * .11, .16 + .03 * k)
def boing(): q = np.arange(int(.9 * SR)) / SR; f = 150 * (1 + .9 * q) * (1 + .22 * np.sin(2 * np.pi * 11 * q) * np.exp(-q * 2.5)); p = 2 * np.pi * np.cumsum(f) / SR; return (np.sin(p) + .5 * np.sin(2 * p) + .3 * np.sin(3 * p)) * np.exp(-q * 4.2)
put(dumpf(150, .6), b(690), .75); put(boing(), b(692), .16); put(dumpf(90, .4), b(699), .3)
for a in (441, 466, 489): put(klack(), b(a + 10), .30)
put(klack(), b(652), .5); put(klack(), b(248), .3)                                                                # Schnabel schnappt zu
# freie Aufnahmen
w0, w1, w2 = (norm(still(lade(f'ton_whoosh_{i}.mp3'))) for i in range(3)); put(w0, b(576), .5); put(w1, b(236), .35, -.1); put(w2, b(626), .25, .2); [put(w2, b(a + 3), .16) for a in (441, 466, 489)]
put(norm(still(lade('ton_schluck_2.mp3'))), b(776), .7)
# Musik unter den Pointen leicht zuruecknehmen
d = np.ones(n)
for a, z in ((256, 284), (322, 348), (774, 790)): d -= .35 * np.clip(np.minimum((t - b(a)) / .15, (b(z) - t) / .25), 0, 1)
ges = out + mus * d[:, None]; ges *= np.clip((D - t) / .6, 0, 1)[:, None]; ges = np.tanh(ges * 1.15); ges *= .88 / np.abs(ges).max()
with wave.open(AUS, 'wb') as w_: w_.setnchannels(2); w_.setsampwidth(2); w_.setframerate(SR); w_.writeframes((ges * 32767).astype('<i2').tobytes())
print('Ton', D, 's, Spitze', round(np.abs(ges).max(), 2), 'RMS je 4 s', [round(float(rms(ges[i:i + 4 * SR])), 3) for i in range(0, n - SR, 4 * SR)])
