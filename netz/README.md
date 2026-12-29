# Jarvis Netz

Kleine App für das Heimnetz: Geräte finden, Rechner per Wake-on-LAN starten, SSH-Verbindung öffnen, Fritzbox abfragen.

- Selbst geschrieben, nur Python-Standardbibliothek, keine Downloads, keine Verbindung ins Internet.
- Die Oberfläche läuft im Browser und ist nur auf dem eigenen Rechner erreichbar (`127.0.0.1:8765`).
- SSH übernimmt das OpenSSH des Systems. Jarvis Netz sieht und speichert keine SSH-Passwörter.
- Das Fritzbox-Passwort bleibt nur im Arbeitsspeicher. Die Rechnerliste liegt in `~/.config/jarvis-netz/daten.json`.

## Installieren (Linux)

```bash
sudo apt install bubblewrap openssh-client
cd netz
./install.sh
```

Danach steht „Jarvis Netz“ im Anwendungsmenü. Ohne Installation: `python3 jarvis_netz.py`.

## Einmal einrichten

**Rechner, die gestartet werden sollen**
1. Im BIOS/UEFI „Wake on LAN“ einschalten.
2. Netzwerkkabel verwenden. Über WLAN klappt das Starten meistens nicht.
3. Unter Linux prüfen: `sudo ethtool <schnittstelle> | grep Wake-on`. Ein `g` heißt: eingeschaltet.
4. Unter Windows den Schnellstart abschalten, falls der Rechner nicht aufwacht.

**Rechner, auf die per SSH zugegriffen wird**
- Debian/Ubuntu: `sudo apt install openssh-server`
- „Schlüssel einrichten“ funktioniert mit Linux-Rechnern. Danach ist das Passwort des Rechners nicht mehr nötig.

**Fritzbox**
1. Heimnetz > Netzwerk > Netzwerkeinstellungen: „Zugriff für Anwendungen zulassen“ einschalten.
2. System > FRITZ!Box-Benutzer: Der Benutzer braucht das Recht „FRITZ!Box Einstellungen“.

Die Menünamen können je nach FRITZ!OS-Version leicht abweichen.

## Sicherheit

- Webserver, Scan und Fritzbox-Abfrage laufen in einer Sandbox (bubblewrap). Von dort sind weder die eigenen Dateien noch die SSH-Schlüssel erreichbar. Ohne funktionierende Sandbox startet die App nicht.
- Die Seite antwortet nur dem eigenen Benutzer auf diesem Rechner und nur mit einem Einmal-Schlüssel aus dem Start über das Menü.
- Jeder gespeicherte Rechner hat bei SSH seinen eigenen Schlüsseleintrag. Meldet SSH „REMOTE HOST IDENTIFICATION HAS CHANGED“, nicht verbinden, außer der Rechner wurde gerade neu installiert.
- Beim ersten Verbinden fragt SSH nach dem Fingerabdruck. Den zeigt der andere Rechner mit `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`.

Grenzen:
- Die Sandbox schützt Dateien, nicht das Netz. Das Heimnetz und lokale Netzwerkdienste bleiben für die App erreichbar, sonst wäre kein Scan möglich.
- Die Anmeldung an der Fritzbox läuft unverschlüsselt im Heimnetz, das Passwort selbst wird dabei nicht übertragen. Ein Mitlauscher könnte ein schwaches Passwort aber erraten. Deshalb einen eigenen Fritzbox-Benutzer mit langem Passwort nur für Jarvis Netz anlegen.
- Ein Schadprogramm, das schon unter dem eigenen Benutzer läuft, hält auch diese App nicht auf.

## Tests

```bash
python3 -m unittest discover -s netz
```
