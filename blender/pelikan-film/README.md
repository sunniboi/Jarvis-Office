# Trickfilm „Fischdieb!“

43 Sekunden, 1920x1080, 24 Bilder/s. Modell und Helfer stammen aus `../pelikan/pelikan.py`, die Handlung steht in `film.py`.

## Ablauf

    python hole_material.py material          # freie Himmelsfotos, Oberflächen, Musik, Geräusche
    python film.py --material material --out frames --frames 1-960 --samples 8
    python ton_film.py material ton.wav
    ffmpeg -framerate 24 -i frames/%04d.png -c:v libx264 -crf 12 -pix_fmt yuv420p remotion/public/szene.mp4
    cp ton.wav remotion/public/ && cd remotion && npm install && npm run film

`film.py` überspringt fertige Bilder, ein abgebrochener Lauf lässt sich also fortsetzen. Ein schneller Überblick: `--frames 1-960:6 --scale 30`.
Python braucht `bpy` (5.3), `numpy`, `scipy`, `scikit-image`.

## Quellen und Lizenzen

| Material | Quelle | Lizenz |
|---|---|---|
| Musik „Meatball Parade“, „Carefree“ | Kevin MacLeod, incompetech.com | CC BY 4.0, Nennung im Abspann ist Pflicht |
| Himmel `ingwe_beach_sunny`, `belfast_sunset_puresky`, alle Oberflächen | polyhaven.com | CC0 |
| Geräusche von Kinoton, qubodup, Breviceps | freesound.org | CC0 |
| Schrift Fredoka | fontsource | SIL OFL 1.1 |
| Remotion | remotion.dev | kostenlos für Einzelpersonen und Teams bis 3 Personen, darüber kostenpflichtig |

Pelikan, Rad, Möwe, Rampe und Kulisse sowie Klingel, Kette, Rufe, Brandung und Schläge sind selbst erzeugt.
`hole_material.py` schreibt Adresse, Lizenz und Prüfsumme jeder Datei in `quellen.json`.
