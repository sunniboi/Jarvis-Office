"""Laedt freies Material (Poly Haven CC0, Freesound CC0 ueber Openverse, Musik von Kevin MacLeod CC BY 4.0).
Jede Datei landet mit Quelle, Lizenz und Pruefsumme in quellen.json. Nur Bild- und Tondateien werden angenommen."""
import hashlib, json, os, sys, time, urllib.parse, urllib.request
ZIEL = sys.argv[1]; os.makedirs(ZIEL, exist_ok=True); Q = os.path.join(ZIEL, 'quellen.json')
quellen = json.load(open(Q)) if os.path.exists(Q) else {}
ERLAUBT = ('dl.polyhaven.org', 'api.polyhaven.com', 'cdn.polyhaven.com', 'api.openverse.org', 'cdn.freesound.org', 'incompetech.com')
KOPF = {b'\xff\xd8\xff': 'jpg', b'\x89PNG': 'png', b'v/1\x01': 'exr', b'ID3': 'mp3', b'\xff\xfb': 'mp3', b'\xff\xf3': 'mp3', b'\xff\xfa': 'mp3', b'\xff\xf2': 'mp3', b'OggS': 'ogg'}
def hole(url, n=3):
    assert url.startswith('https://') and urllib.parse.urlparse(url).hostname in ERLAUBT, url
    for i in range(n):
        try: return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'film-tool/1.0'}), timeout=60).read()
        except Exception as e:
            if i == n - 1: raise
            time.sleep(4 * (i + 1))
def lege(name, url, **info):
    if name in quellen and os.path.exists(os.path.join(ZIEL, name)): return
    d = hole(url); art = next((v for k, v in KOPF.items() if d.startswith(k)), None)
    if art is None: print('ABGELEHNT (kein Bild/Ton):', name); return
    open(os.path.join(ZIEL, name), 'wb').write(d); quellen[name] = dict(url=url, sha256=hashlib.sha256(d).hexdigest(), **info)
    json.dump(quellen, open(Q, 'w'), indent=1, ensure_ascii=False); print('ok', name, len(d) // 1000, 'kB')
PH = dict(lizenz='CC0 1.0', quelle='Poly Haven')
for h, r in (('ingwe_beach_sunny', '8k'), ('belfast_sunset_puresky', '4k')):
    lege(f'himmel_{h}.exr', json.loads(hole(f'https://api.polyhaven.com/files/{h}'))['hdri'][r]['exr']['url'], seite=f'https://polyhaven.com/a/{h}', **PH)
for t in ('concrete_pavers_02', 'herringbone_pavement', 'coast_sand_01', 'grey_plaster_02', 'brown_planks_09', 'jolcham_oak_bark_01'):
    f = json.loads(hole(f'https://api.polyhaven.com/files/{t}'))
    for k in ('Diffuse', 'Rough', 'Displacement'):
        if k in f: lege(f'{t}_{k}.jpg', f[k]['2k']['jpg']['url'], seite=f'https://polyhaven.com/a/{t}', **PH)
for m in ('Meatball Parade', 'Carefree', 'Hyperfun'):
    lege(f'musik_{m.replace(" ", "_")}.mp3', 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/' + urllib.parse.quote(m) + '.mp3', quelle='Kevin MacLeod (incompetech.com)', lizenz='CC BY 4.0', seite='https://incompetech.com')
for name, q, lo, hi in (('moewe', 'seagull', .5, 20), ('klingel', 'bicycle bell', .3, 6), ('freilauf', 'bicycle wheel', 1, 40), ('boing', 'boing', .2, 4), ('whoosh', 'whoosh', .2, 4), ('schluck', 'swallow gulp', .2, 5), ('holz', 'wood plank', .2, 8), ('meer', 'ocean waves', 20, 300), ('landung', 'thud impact', .1, 4), ('bremse', 'skid', .3, 6), ('fluegel', 'wing flap', .3, 12), ('platsch', 'slap fish', .1, 4)):
    if any(k.startswith(f'ton_{name}') for k in quellen): continue
    try: r = json.loads(hole('https://api.openverse.org/v1/audio/?' + urllib.parse.urlencode(dict(q=q, license='cc0', source='freesound', page_size=20))))['results']
    except Exception as e: print('Suche', name, e, '- Tageslimit von Openverse (10 Suchen) erreicht, spaeter erneut starten'); break
    c = [x for x in r if lo <= (x.get('duration') or 0) / 1000 <= hi][:3]
    for i, x in enumerate(c):
        try: lege(f'ton_{name}_{i}.mp3', x['url'], titel=x['title'], urheber=x['creator'], lizenz='CC0 1.0', quelle='Freesound', seite=x['foreign_landing_url'])
        except Exception as e: print(name, e)
    print(name, len(r), [x['title'][:40] for x in c]); time.sleep(4)
