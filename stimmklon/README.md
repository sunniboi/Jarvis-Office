# Stimmklon, abgeschottet

Spricht deutschen Text mit einer geklonten Stimme. Nur für die eigene Stimme oder mit Einwilligung der betreffenden Person. Aufnahmen gehören nicht ins Repo (siehe `.gitignore`).

Software: `pokka-tts` 1.2.0, Modell `bgub/pokka` (Ordner `pokka-q8`), Fassung `1d01f1defb43f71f35869675f0dd00be3a366ed1`.
Lizenz laut Anbieter Apache-2.0, „soweit die Autoren die Rechte halten“. Ein Modellteil stammt von Kyutai Mimi (CC BY 4.0), seine Herkunft ist nicht abschließend geklärt. Gewerbliche Nutzung erst nach Klärung.

## Einrichten (Linux, als root, Python 3.12)

```bash
mkdir -p /opt/klon/arbeit && cd /opt/klon
uv venv --python 3.12 env
uv pip install --python env/bin/python --only-binary :all: pokka-tts==1.2.0
env/bin/python -c "from huggingface_hub import snapshot_download as d; d('bgub/pokka', revision='1d01f1defb43f71f35869675f0dd00be3a366ed1', allow_patterns=['pokka-q8/*'], local_dir='/opt/klon/weights')"
cp <repo>/stimmklon/{sprich.py,klon.sh} . && chmod +x klon.sh
chown -R 65534:65534 arbeit && chmod 700 arbeit
```

Prüfsummen (SHA256):
- Paket (Linux x86_64): `0c4c1f71e4b504ef97b5a3ea2bf01646a74ef9047d167cb511fff72fd0e43367`
- `model.safetensors`: `6283fb01fecf1e36088b493928cdfebee317fa2e717dec37798f9823c4264e90`

## Sprechen

Sprachprobe (WAV, 5 bis 10 s Sprache) und Text nach `arbeit/` legen, dann:

```bash
./klon.sh /opt/klon/env/bin/python -I /opt/klon/sprich.py probe.wav text.txt ausgabe.wav
```

`klon.sh` startet das Programm ohne Netz, ohne Zugriff auf `/root`, `/home` und `/tmp` und als Nutzer `nobody`. `sprich.py` bricht ab, falls doch eine Netzverbindung möglich ist.
