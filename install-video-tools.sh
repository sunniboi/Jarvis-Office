#!/bin/bash
# Richtet die Video-Werkzeuge aus diesem Repo auf dem aktuellen Rechner ein.
# Installiert keine Systempakete, sondern meldet nur, was fehlt.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REA_COMMIT=4a71890a2bf7bcb446997f25d1e86001f626aa46

fehlt=0
for tool in git uv ffmpeg ffprobe npx; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "Fehlt: $tool" >&2
    fehlt=1
  fi
done
if [ "$fehlt" -ne 0 ]; then
  echo "Bitte zuerst installieren. uv: https://docs.astral.sh/uv/ - ffmpeg und npm: Paketverwaltung" >&2
  exit 1
fi
command -v ruby >/dev/null 2>&1 || echo "Hinweis: ruby fehlt, der Skill color-grade braucht es."

echo "1/3 Video Use mit Whisper"
(cd "$ROOT/.claude/skills/video-use" && uv sync --quiet)

echo "2/3 REA-Video (Reverse Engineer)"
uv tool install --quiet --python 3.12 "rea-video[ocr] @ git+https://github.com/JuneYaooo/rea-video@$REA_COMMIT"

echo "3/3 Remotion-Skills (offizielle Quelle, benutzerweit)"
npx -y skills add remotion-dev/skills --agent claude-code --global --yes \
  --skill remotion-best-practices --skill remotion-create --skill remotion-render --skill remotion-captions >/dev/null

echo "Fertig. Für Audacity (nur Version 3.x): Bearbeiten > Einstellungen > Module > mod-script-pipe auf"
echo "\"Aktiviert\" stellen, Audacity neu starten und offen lassen. Danach Claude Code im Repo starten."
