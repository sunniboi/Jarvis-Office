"""Erzeugt die Tonspur (alles synthetisch): Brandung, Fahrtwind, Kette, Klingel, Moewen."""
import sys, wave
import numpy as np
from scipy.signal import butter, sosfilt
SR, D, FPS = 48000, 14.0, 24
n = int(SR * D); t = np.arange(n) / SR; r = np.random.default_rng(3)
bp = lambda x, a, b: sosfilt(butter(2, [a, b], 'band', fs=SR, output='sos'), x)
out = np.zeros((n, 2))
for c in (0, 1):
    sw = .35 + .65 * (.5 + .5 * np.sin(2 * np.pi * t / 5.3 + c * .7)) ** 2
    out[:, c] += bp(r.normal(size=n), 120, 1100) * sw * .16 + bp(r.normal(size=n), 1500, 6000) * sw ** 2 * .05
    out[:, c] += bp(r.normal(size=n), 60, 300) * .10
def put(x, s, g, pan=0.):
    i = int(s * SR); x = x[:max(0, n - i)]
    out[i:i + len(x), 0] += x * g * (1 - pan) / 1.; out[i:i + len(x), 1] += x * g * (1 + pan)
near = lambda f: 1.0 if 201 <= f <= 256 else .35 if f < 257 else .35 * np.exp(-(f - 257) / 25)
k = int(.012 * SR); e = np.exp(-np.arange(k) / (.002 * SR))
for s in np.arange(0, D, 32 / FPS / 34):                      # Kettenglieder am 34er Blatt
    put(bp(r.normal(size=k), 2500, 7000) * e, s, .05 * near(s * FPS) * r.uniform(.6, 1.))
def bell():
    q = np.arange(int(1.6 * SR)) / SR
    return sum(a * np.sin(2 * np.pi * f * q) * np.exp(-q * d) for f, a, d in ((2100, 1, 3.5), (2112, .7, 3.2), (4630, .5, 6), (7350, .25, 10)))
for s in (1.7, 1.86, 2.35, 2.51): put(bell(), s, .045, .1)
def cry(f0, L):
    q = np.arange(int(L * SR)) / SR; f = f0 * (1 + .35 * np.sin(np.pi * np.clip(q / L * 1.3, 0, 1))) * (1 + .02 * np.sin(2 * np.pi * 28 * q))
    p = 2 * np.pi * np.cumsum(f) / SR; return sum(np.sin(p * h) / h for h in (1, 2, 3, 4)) * np.sin(np.pi * q / L) ** .6
for s, f, L, g, p in ((.5, 1050, .5, .018, -.6), (1.05, 1000, .42, .015, -.6), (4.0, 1150, .45, .012, .6), (10.9, 1080, .5, .02, -.5), (11.5, 1040, .45, .018, -.5), (12.0, 1000, .4, .015, -.5)): put(cry(f, L), s, g, p)
# Pelikan: tiefes Kraechzen bei offenem Schnabel (Bilder 150-170)
q = np.arange(int(.62 * SR)) / SR; f = 175 - 45 * q / .62; saw = 2 * ((np.cumsum(f) / SR) % 1) - 1
put(bp(saw * (.55 + .45 * np.sign(np.sin(2 * np.pi * 34 * q))) + .3 * r.normal(size=len(q)), 250, 1700) * np.sin(np.pi * q / .62) ** .5, 151 / FPS, .22)
out *= (np.clip(t / .4, 0, 1) * np.clip((D - t) / 1.2, 0, 1))[:, None]; out = np.tanh(out * 1.3); out *= .75 / np.abs(out).max()
with wave.open(sys.argv[1], 'wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((out * 32767).astype('<i2').tobytes())
