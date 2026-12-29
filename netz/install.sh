#!/bin/bash
# Richtet Jarvis Netz für den aktuellen Benutzer ein. Kein sudo, kein Download.
set -euo pipefail
quelle="$(cd "$(dirname "$0")" && pwd)"
ziel="$HOME/.local/share/jarvis-netz"
menue="$HOME/.local/share/applications"
command -v python3 >/dev/null || { echo "Python 3 fehlt." >&2; exit 1; }
# Ohne funktionierende Sandbox wird nicht installiert.
python3 "$quelle/jarvis_netz.py" --sandbox-test
mkdir -p "$ziel" "$menue"
install -m 755 "$quelle/jarvis_netz.py" "$ziel/"
install -m 644 "$quelle/index.html" "$ziel/"
cat > "$menue/jarvis-netz.desktop" <<ENDE
[Desktop Entry]
Type=Application
Name=Jarvis Netz
Comment=Netz scannen, Rechner starten, SSH, Fritzbox
Exec=python3 "$ziel/jarvis_netz.py"
Icon=network-workgroup
Terminal=false
Categories=Network;
ENDE
command -v ssh >/dev/null || echo "Hinweis: Für SSH fehlt noch: sudo apt install openssh-client"
echo "Fertig. Jarvis Netz steht jetzt im Anwendungsmenü."
