# Pelikan auf dem Fahrrad

14 Sekunden, 1920x1080, 24 Bilder/s. Szene, Animation und Ton entstehen komplett per Skript, ohne fremde Modelle, Texturen oder Klänge.

Voraussetzung: Python 3.13 und `pip install bpy==5.3.1 numpy scipy scikit-image`.

```bash
python pelikan.py --blend pelikan.blend                  # Szene als .blend speichern
python pelikan.py --frames 1-336 --out frames --samples 8 # Bilder rendern (setzt nach Abbruch fort)
python ton.py ton.wav                                    # Tonspur
ffmpeg -framerate 24 -i frames/%04d.png -i ton.wav -vf "eq=contrast=1.06:saturation=1.15" \
  -c:v libx264 -crf 17 -preset slow -pix_fmt yuv420p -c:a aac -b:a 192k -shortest -movflags +faststart pelikan.mp4
```

Rechenzeit auf 4 CPU-Kernen: rund 25 Sekunden je Bild. In Blender geöffnet lässt sich unter Cycles die Grafikkarte einschalten.
