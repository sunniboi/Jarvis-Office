#!/usr/bin/env python3
"""Jarvis Netz: Heimnetz scannen, Rechner wecken, per SSH verbinden, Fritzbox abfragen.

Nur Python-Standardbibliothek. Die Seite ist ausschließlich auf diesem Rechner
erreichbar (127.0.0.1). SSH selbst macht das installierte OpenSSH.

Aufbau: Der Starter (außen) öffnet nur Browser und Terminal. Webserver, Scan und
Fritzbox-Abfrage laufen als eigener Prozess in einer bubblewrap-Sandbox (innen).
"""
import argparse
import concurrent.futures as cf
import hashlib
import hmac
import http.client
import ipaddress
import json
import os
import platform
import re
import secrets
import shutil
import socket
import stat
import struct
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from xml.sax.saxutils import escape

HIER = Path(__file__).resolve().parent
PORT = 8765
MAX_ADRESSEN = 1024
MAX_ANTWORT = 5_000_000
FRITZ_FRIST = 20  # Sekunden insgesamt je Anfrage
MAX_ZEILE = 5000   # Nachricht aus der Sandbox
RE_MAC = re.compile(r"[0-9A-F]{2}(:[0-9A-F]{2}){5}")
RE_USER = re.compile(r"[A-Za-z_][A-Za-z0-9_.-]{0,63}")
RE_HOST = re.compile(r"[A-Za-z0-9][A-Za-z0-9.-]{0,252}")


class Fehler(Exception):
    """Fehler mit einer Meldung, die der Nutzer lesen soll."""


# ---------- Eingaben prüfen ----------

def pruefe_mac(wert):
    mac = str(wert or "").strip().upper().replace("-", ":")
    if not RE_MAC.fullmatch(mac) or mac in ("00:00:00:00:00:00", "FF:FF:FF:FF:FF:FF"):
        raise Fehler("Die MAC-Adresse stimmt nicht. Beispiel: 3C:52:82:AA:BB:CC")
    return mac


def pruefe_ip(wert):
    try:
        ip = ipaddress.IPv4Address(str(wert or "").strip())
    except ValueError:
        raise Fehler("Die IP-Adresse stimmt nicht. Beispiel: 192.168.178.20") from None
    if not ip.is_private or ip.is_loopback or ip.is_unspecified:
        raise Fehler("Nur Adressen aus dem Heimnetz sind erlaubt.")
    return str(ip)


def pruefe_user(wert):
    user = str(wert or "").strip()
    if user and not RE_USER.fullmatch(user):
        raise Fehler("Der Benutzername enthält unerlaubte Zeichen.")
    return user


def pruefe_port(wert):
    try:
        port = int(wert or 22)
    except (TypeError, ValueError, OverflowError):
        port = 0
    if not 1 <= port <= 65535:
        raise Fehler("Der Port muss zwischen 1 und 65535 liegen.")
    return port


# ---------- Netzwerk ----------

def _hex_ip(text):
    return socket.inet_ntoa(struct.pack("<L", int(text, 16)))


def finde_netz(routen=None):
    """Netz der Standardroute: Schnittstelle, Router, Netz, eigene IP."""
    if routen is None:
        routen = Path("/proc/net/route").read_text()
    zeilen = [z.split() for z in routen.splitlines()[1:] if z.strip()]
    standard = sorted((z for z in zeilen if z[1] == "00000000" and int(z[3], 16) & 2),
                      key=lambda z: int(z[6]))
    if not standard:
        raise Fehler("Keine Verbindung zu einem Router gefunden. "
                     "Falls ein VPN läuft, bitte kurz trennen.")
    iface, router = standard[0][0], _hex_ip(standard[0][2])
    for z in zeilen:
        if z[0] == iface and z[1] != "00000000" and z[7] != "00000000":
            netz = ipaddress.IPv4Network(f"{_hex_ip(z[1])}/{_hex_ip(z[7])}")
            if ipaddress.IPv4Address(router) in netz:
                break
    else:
        raise Fehler(f"Zur Schnittstelle {iface} wurde kein lokales Netz gefunden.")
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect((router, 9))  # sendet nichts, wählt nur die Absenderadresse
            eigene = s.getsockname()[0]
        except OSError:
            eigene = ""
    return {"iface": iface, "router": router, "netz": netz, "eigene": eigene}


def pruefe_ssh_port(ip, port, timeout=0.8):
    """(erreichbar, ssh_offen). Auch eine Ablehnung beweist: Das Gerät ist an."""
    try:
        with socket.create_connection((ip, port), timeout):
            return True, True
    except ConnectionRefusedError:
        return True, False
    except OSError:
        return False, False


def ping(ip):
    try:
        return subprocess.run(["ping", "-n", "-c", "1", "-W", "1", ip],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                              timeout=3).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def probiere(ip, port=22):
    an, ssh = pruefe_ssh_port(ip, port)
    return an or ping(ip), ssh


def nachbarn():
    """{ip: (mac, zustand)} aus der Nachbartabelle des Kernels."""
    try:
        text = subprocess.run(["ip", "-4", "neigh", "show"], capture_output=True,
                              text=True, timeout=5).stdout
        treffer = {}
        for z in text.splitlines():
            t = z.split()
            if "lladdr" in t:
                treffer[t[0]] = (t[t.index("lladdr") + 1].upper(), t[-1])
        return treffer
    except (OSError, subprocess.TimeoutExpired):
        treffer = {}
        for z in Path("/proc/net/arp").read_text().splitlines()[1:]:
            t = z.split()
            if len(t) >= 4 and int(t[2], 16) & 2:
                treffer[t[0]] = (t[3].upper(), "REACHABLE")
        return treffer


def nachbarn_abwarten(offen, sekunden=9):
    """Wartet, bis der Kernel unklare Einträge bestätigt oder verworfen hat.

    Windows beantwortet oft weder Ping noch Port 22, muss aber auf ARP antworten.
    """
    ende = time.monotonic() + sekunden
    while True:
        tabelle = nachbarn()
        unklar = any(tabelle.get(ip, ("", ""))[1] in ("DELAY", "PROBE") for ip in offen)
        if not unklar or time.monotonic() > ende:
            return tabelle
        time.sleep(0.5)


def rechnername(ip):
    try:
        name = socket.gethostbyaddr(ip)[0]
        return "" if name == ip else name.removesuffix(".fritz.box")
    except OSError:
        return ""


def scanne(ports=None):
    """Sucht alle Geräte im eigenen Netz. ports: abweichende SSH-Ports je IP."""
    ports = ports or {}
    info = finde_netz()
    netz = info["netz"]
    if not netz.is_private:
        raise Fehler("Dieser Rechner hängt nicht in einem privaten Netz. Scan abgebrochen.")
    if netz.num_addresses > MAX_ADRESSEN:
        raise Fehler(f"Das Netz {netz} ist zu groß für einen Scan.")
    ips = [str(i) for i in netz.hosts()]
    with cf.ThreadPoolExecutor(64) as pool:
        ergebnis = dict(zip(ips, pool.map(lambda i: probiere(i, ports.get(i, 22)), ips)))
        tabelle = nachbarn_abwarten([i for i in ips if not ergebnis[i][0]])
        aktiv = [i for i in ips
                 if ergebnis[i][0] or tabelle.get(i, ("", ""))[1] == "REACHABLE"]
        namen = dict(zip(aktiv, pool.map(rechnername, aktiv)))
    geraete = []
    for ip in aktiv:
        mac = tabelle.get(ip, ("", ""))[0]
        if ip == info["eigene"]:
            try:
                mac = Path(f"/sys/class/net/{info['iface']}/address").read_text().strip().upper()
            except OSError:
                pass
        geraete.append({"ip": ip, "mac": mac, "hostname": namen[ip], "online": True,
                        "ssh_offen": ergebnis[ip][1], "eigener": ip == info["eigene"],
                        "router": ip == info["router"], "typ": ""})
    return info, geraete


def magic_packet(mac):
    return b"\xff" * 6 + bytes.fromhex(pruefe_mac(mac).replace(":", "")) * 16


def wecke(mac):
    paket = magic_packet(mac)
    info = finde_netz()
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        if info["eigene"]:
            s.bind((info["eigene"], 0))
        gesendet = 0
        for ziel in {str(info["netz"].broadcast_address), "255.255.255.255"}:
            for _ in range(3):
                try:
                    s.sendto(paket, (ziel, 9))
                    gesendet += 1
                except OSError:
                    pass
    if not gesendet:
        raise Fehler("Das Wecksignal konnte nicht gesendet werden.")


# ---------- Fritzbox (TR-064) ----------

class KeineUmleitung(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None  # eine gefälschte Box soll die App nirgendwohin schicken können


class Fritzbox:
    HOSTS = ("urn:dslforum-org:service:Hosts:1", "/upnp/control/hosts")
    INFO = ("urn:dslforum-org:service:DeviceInfo:1", "/upnp/control/deviceinfo")

    def __init__(self, host, user, passwort, port=49000):
        host = str(host or "").strip()
        if not RE_HOST.fullmatch(host):
            raise Fehler("Die Adresse der Fritzbox stimmt nicht. Beispiel: 192.168.178.1")
        try:
            ziel = socket.gethostbyname(host)
        except (OSError, UnicodeError):
            raise Fehler(f"{host} wurde im Netz nicht gefunden.") from None
        if not ipaddress.IPv4Address(ziel).is_private:
            raise Fehler("Diese Adresse liegt im Internet, nicht im Heimnetz.")
        self.host, self.user, self.passwort = host, user, passwort
        self.basis = f"http://{ziel}:{port}"

    def _lade(self, pfad, daten=None, kopf=None):
        """Mit Gesamtfrist: Eine tröpfelnde Gegenstelle darf den Scan nicht aufhalten."""
        ergebnis = []

        def arbeit():
            try:
                ergebnis.append(self._lade_direkt(pfad, daten, kopf))
            except Fehler as e:
                ergebnis.append(e)
            except Exception:  # Antworten der Box sind fremde Daten, alles kann kaputt sein
                ergebnis.append(Fehler("Die Antwort der Fritzbox ist nicht lesbar."))

        t = threading.Thread(target=arbeit, daemon=True)
        t.start()
        t.join(FRITZ_FRIST)
        if not ergebnis:
            raise Fehler("Die Fritzbox antwortet zu langsam. Abgebrochen.")
        if isinstance(ergebnis[0], Fehler):
            raise ergebnis[0]
        return ergebnis[0]

    def _lade_direkt(self, pfad, daten, kopf):
        ende = time.monotonic() + FRITZ_FRIST
        pw = urllib.request.HTTPPasswordMgrWithDefaultRealm()
        pw.add_password(None, self.basis, self.user, self.passwort)
        # Nur Digest: Das Passwort geht nie im Klartext über das Netz.
        oeffner = urllib.request.build_opener(urllib.request.ProxyHandler({}),
                                              urllib.request.HTTPDigestAuthHandler(pw), KeineUmleitung())
        anfrage = urllib.request.Request(self.basis + pfad, data=daten, headers=kopf or {})
        try:
            with oeffner.open(anfrage, timeout=15) as antwort:
                roh = b""
                while len(roh) <= MAX_ANTWORT and time.monotonic() < ende:
                    teil = antwort.read1(65536)
                    if not teil:
                        break
                    roh += teil
            if len(roh) > MAX_ANTWORT:
                raise Fehler("Die Antwort der Fritzbox ist unerwartet groß. Abgebrochen.")
            return roh
        except urllib.error.HTTPError as e:
            if e.code == 401:
                raise Fehler("Die Fritzbox lehnt die Anmeldung ab. "
                             "Benutzername oder Passwort ist falsch.") from None
            code = re.search(rb"<errorCode>(\d+)", e.read(MAX_ANTWORT) or b"")
            nummer = code.group(1).decode() if code else ""
            if nummer == "606":
                raise Fehler("Diesem Fritzbox-Benutzer fehlt das Recht "
                             "„FRITZ!Box Einstellungen“.") from None
            raise Fehler(f"Die Fritzbox meldet einen Fehler (HTTP {e.code}"
                         f"{', Code ' + nummer if nummer else ''}).") from None
        except (OSError, http.client.HTTPException, ValueError):
            raise Fehler("Die Fritzbox antwortet nicht. In der Fritzbox muss „Zugriff für "
                         "Anwendungen zulassen“ eingeschaltet sein.") from None

    def rufe(self, dienst, aktion, **werte):
        urn, pfad = dienst
        felder = "".join(f"<{k}>{escape(str(v))}</{k}>" for k, v in werte.items())
        koerper = ('<?xml version="1.0" encoding="utf-8"?>'
                   '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
                   's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>'
                   f'<u:{aktion} xmlns:u="{urn}">{felder}</u:{aktion}></s:Body></s:Envelope>')
        roh = self._lade(pfad, koerper.encode(),
                         {"Content-Type": 'text/xml; charset="utf-8"',
                          "SOAPAction": f"{urn}#{aktion}"})
        return {e.tag.split("}")[-1]: e.text or "" for e in self._xml(roh).iter()}

    @staticmethod
    def _xml(roh):
        try:
            text = roh.decode("utf-8-sig")  # als Text übergeben: eine Kodierungsangabe zählt nicht
        except UnicodeDecodeError:
            raise Fehler("Die Antwort der Fritzbox ist nicht lesbar.") from None
        if "\0" in text or "<!DOCTYPE" in text or "<!ENTITY" in text:
            raise Fehler("Die Antwort der Fritzbox enthält verdächtige Daten. Abgebrochen.")
        try:
            return ET.fromstring(text)
        except (ET.ParseError, ValueError):
            raise Fehler("Die Antwort der Fritzbox ist nicht lesbar.") from None

    def modell(self):
        d = self.rufe(self.INFO, "GetInfo")
        return f"{d.get('NewModelName', 'Fritzbox')}, FRITZ!OS {d.get('NewSoftwareVersion', '?')}"

    def geraete(self):
        pfad = self.rufe(self.HOSTS, "X_AVM-DE_GetHostListPath").get("NewX_AVM-DE_HostListPath", "")
        if not pfad.startswith("/"):
            raise Fehler("Die Fritzbox liefert keine Geräteliste.")
        liste = []
        for item in self._xml(self._lade(pfad)).iter("Item"):
            wert = {k.tag: (k.text or "").strip() for k in item}
            try:
                mac = pruefe_mac(wert.get("MACAddress"))
            except Fehler:
                continue  # z. B. VPN-Einträge ohne MAC-Adresse
            try:
                ip = pruefe_ip(wert.get("IPAddress"))
            except Fehler:
                ip = ""
            typ = wert.get("InterfaceType", "")
            liste.append({"mac": mac, "ip": ip,
                          "hostname": wert.get("X_AVM-DE_FriendlyName") or wert.get("HostName", "")[:100],
                          "online": wert.get("Active") == "1",
                          "typ": "WLAN" if typ == "802.11" else "Kabel" if typ == "Ethernet" else ""})
        return liste

    def wecke(self, mac):
        self.rufe(self.HOSTS, "X_AVM-DE_WakeOnLANByMACAddress", NewMACAddress=mac)


# ---------- SSH ----------

TERMINALS = [("gnome-terminal", ["--"]), ("konsole", ["-e"]), ("xfce4-terminal", ["-x"]),
             ("mate-terminal", ["-x"]), ("xterm", ["-e"]), ("x-terminal-emulator", ["-e"])]

PAUSE = '; echo; read -rp "Mit Enter schließen. "'
SKRIPTE = {
    # Werte kommen als Argumente $1 (Port), $2 (Ziel) und $3 (Alias) an, nie als Teil des Skripts.
    # Der Alias bindet den Host-Schlüssel an den gespeicherten Rechner statt an die IP-Adresse:
    # Gibt sich ein anderes Gerät als dieser Rechner aus, schlägt SSH laut Alarm.
    "verbinden": 'ssh -o ForwardAgent=no -o ForwardX11=no -o HostKeyAlias="$3" -p "$1" -- "$2"' + PAUSE,
    "schluessel": '[ -f ~/.ssh/id_ed25519.pub ] || ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519; '
                  'ssh-copy-id -i ~/.ssh/id_ed25519.pub -o HostKeyAlias="$3" -p "$1" "$2"' + PAUSE,
}


def finde_terminal():
    if not (os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")):
        return None
    return next(([n, *a] for n, a in TERMINALS if shutil.which(n)), None)


def ssh_befehl(geraet, aktion):
    if aktion not in SKRIPTE:
        raise Fehler("Unbekannte Aktion.")
    if not geraet.get("user"):
        raise Fehler("Für diesen Rechner fehlt noch der Benutzername.")
    ziel = f"{pruefe_user(geraet['user'])}@{pruefe_ip(geraet['ip'])}"
    return ["bash", "-c", SKRIPTE[aktion], "jarvis-netz", str(pruefe_port(geraet["port"])), ziel,
            "jarvis-" + pruefe_mac(geraet["mac"]).replace(":", "").lower()]


def oeffne_ssh(geraet, aktion):
    befehl = ssh_befehl(geraet, aktion)
    if not shutil.which("ssh"):
        raise Fehler("OpenSSH fehlt. Installieren mit: sudo apt install openssh-client")
    terminal = finde_terminal()
    if not terminal:
        raise Fehler("Kein Terminal-Programm gefunden. Bitte den SSH-Befehl kopieren.")
    subprocess.Popen(terminal + befehl, start_new_session=True,
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


# ---------- Zustand ----------

def schreibe_privat(datei, text):
    datei.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    neu = datei.with_suffix(".neu")
    with open(os.open(neu, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(neu, datei)


def signiere(geheimnis, text):
    return hmac.new(geheimnis.encode(), text.encode(), hashlib.sha256).hexdigest()


def startadresse(port, geheimnis):
    """Adresse mit Einmal-Schlüssel. Ohne ihn bleibt die Seite leer und gesperrt."""
    zufall = secrets.token_urlsafe(16)
    return f"http://127.0.0.1:{port}/#k={zufall}.{signiere(geheimnis, f'start:{port}:{zufall}')}"


def lies_klein(datei, maximum=200):
    """Liest nur kleine, normale Dateien. Der Ordner ist für die Sandbox beschreibbar."""
    fd = os.open(datei, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with open(fd, "rb") as f:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise ValueError("keine normale Datei")
        return f.read(maximum).decode("ascii")


def gleicher_benutzer(client_port, server_port):
    """Gehört die lokale Verbindung dem eigenen Benutzer? Der Kernel weiß es."""
    von, nach = f"0100007F:{client_port:04X}", f"0100007F:{server_port:04X}"
    for z in Path("/proc/net/tcp").read_text().splitlines()[1:]:
        t = z.split()
        if t[1] == von and t[2] == nach:
            return int(t[7]) == os.getuid()
    return False


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def verify_request(self, _, client):
        try:
            return gleicher_benutzer(client[1], self.server_address[1])
        except (OSError, ValueError, IndexError):
            return False

    def handle_error(self, *_):
        pass  # abgebrochene Verbindungen sind kein Fehler


class App:
    def __init__(self, datei, ssh_oeffnen=oeffne_ssh, terminal=None):
        self.ssh_oeffnen = ssh_oeffnen
        self.terminal = bool(finde_terminal()) if terminal is None else terminal
        self.datei = Path(datei)
        self.sperre = threading.RLock()
        self.scan_sperre = threading.Lock()
        self.token = secrets.token_urlsafe(24)         # schützt jede Anfrage der Seite
        self.geheimnis = secrets.token_urlsafe(24)     # kennt nur, wer die Datei lesen darf
        self.verbraucht = set()
        self.gefunden, self.box_liste = [], []
        self.netz, self.fritz, self.modell = "", None, ""
        self.daten = {"rechner": {}, "fritz_host": "", "fritz_user": ""}
        if self.datei.exists():
            try:
                self.daten.update(json.loads(self.datei.read_text("utf-8")))
            except (ValueError, OSError) as e:
                raise SystemExit(f"{self.datei} ist nicht lesbar: {e}")

    def sichere(self):
        schreibe_privat(self.datei, json.dumps(self.daten, ensure_ascii=False, indent=2))

    def einloesen(self, schluessel, port):
        """Tauscht den Einmal-Schlüssel aus der Startadresse gegen das Token."""
        zufall, _, mac = schluessel.partition(".")
        with self.sperre:
            if zufall in self.verbraucht or not hmac.compare_digest(
                    mac.encode(), signiere(self.geheimnis, f"start:{port}:{zufall}").encode()):
                raise Fehler("Dieser Zugang gilt nicht mehr. Bitte Jarvis Netz neu über das Menü öffnen.")
            self.verbraucht.add(zufall)
        return {"token": self.token}

    def stand(self):
        with self.sperre:
            alle = {}
            leer = {"ip": "", "mac": "", "hostname": "", "online": False, "ssh_offen": False,
                    "eigener": False, "router": False, "typ": ""}
            for g in self.box_liste:
                alle[g["mac"]] = {**leer, **g}
            gesehen = set()
            ziele = {r["ip"] for r in self.daten["rechner"].values()}
            # Der eigene Scan ist aktueller als die Fritzbox-Liste. Teilen sich mehrere Geräte
            # eine MAC-Adresse (z. B. hinter Repeatern), bekommt jedes eine eigene Zeile.
            for g in sorted(self.gefunden, key=lambda g: g["ip"] not in ziele):
                key = g["mac"] or g["ip"]
                if key in gesehen:
                    alle[key + g["ip"]] = {**leer, **g}
                    continue
                gesehen.add(key)
                alt = alle.get(key, leer)
                alle[key] = {**alt, **g,
                                             "hostname": alt["hostname"] or g["hostname"],
                                             "typ": alt["typ"]}
            for mac, r in self.daten["rechner"].items():
                basis = alle.get(mac, leer)
                alle[mac] = {**basis, **r, "mac": mac, "gespeichert": True}
            liste = sorted(alle.values(), key=lambda g: (
                not g["online"], [int(x) for x in g["ip"].split(".")] if g["ip"] else [999]))
            return {"geraete": liste, "netz": self.netz, "terminal": self.terminal,
                    "fritz": {"host": self.daten["fritz_host"], "user": self.daten["fritz_user"],
                              "angemeldet": self.fritz is not None, "modell": self.modell}}

    def _neue_ips(self, geraete):
        """Gespeicherte Rechner behalten ihren Eintrag, auch wenn der Router die IP wechselt."""
        online = [g for g in geraete if g["online"] and g["ip"] and g["mac"]]
        macs = [g["mac"] for g in online]
        hinweise = []
        for g in online:
            r = self.daten["rechner"].get(g["mac"])
            if not r or r["ip"] == g["ip"]:
                continue
            if macs.count(g["mac"]) > 1:
                hinweise.append(f"Achtung: Mehrere Geräte nutzen die MAC-Adresse von {r['name']}. "
                                "Die gespeicherte IP bleibt.")
                continue
            hinweise.append(f"{r['name']} hat jetzt die Adresse {g['ip']} (vorher {r['ip']}).")
            r["ip"] = g["ip"]
        if hinweise:
            self.sichere()
        return "".join(" " + h for h in dict.fromkeys(hinweise))

    def scan(self, _):
        if not self.scan_sperre.acquire(blocking=False):
            raise Fehler("Es läuft schon ein Scan.")
        try:
            with self.sperre:
                ports = {r["ip"]: r["port"] for r in self.daten["rechner"].values()}
                fritz = self.fritz
            info, geraete = scanne(ports)
            hinweis, box = "", None
            if fritz:
                try:
                    box = fritz.geraete()
                except Fehler as e:
                    hinweis = str(e)
            with self.sperre:
                self.gefunden, self.netz = geraete, str(info["netz"])
                if box is not None and self.fritz is fritz:
                    self.box_liste = [{**g, "online": False} for g in box]
                if not self.daten["fritz_host"]:
                    self.daten["fritz_host"] = info["router"]
                wechsel = self._neue_ips(geraete)
            return {"meldung": f"{len(geraete)} Geräte sind an. {hinweis}{wechsel}".strip()}
        finally:
            self.scan_sperre.release()

    def fritz_anmelden(self, d):
        box = Fritzbox(d.get("host"), str(d.get("user") or "").strip(), str(d.get("passwort") or ""))
        modell, liste = box.modell(), box.geraete()
        with self.sperre:
            self.fritz, self.modell, self.box_liste = box, modell, liste
            self.daten.update(fritz_host=box.host, fritz_user=box.user)
            self.sichere()
            wechsel = self._neue_ips(liste)
        return {"meldung": f"Angemeldet: {modell}.{wechsel}"}

    def fritz_abmelden(self, _):
        with self.sperre:
            self.fritz, self.modell, self.box_liste = None, "", []
        return {"meldung": "Von der Fritzbox abgemeldet."}

    def speichern(self, d):
        mac, ip = pruefe_mac(d.get("mac")), pruefe_ip(d.get("ip"))
        eintrag = {"name": str(d.get("name") or "").strip()[:60] or ip, "ip": ip,
                   "user": pruefe_user(d.get("user")), "port": pruefe_port(d.get("port"))}
        with self.sperre:
            self.daten["rechner"][mac] = eintrag
            self.sichere()
        return {"meldung": f"{eintrag['name']} ist gespeichert."}

    def entfernen(self, d):
        with self.sperre:
            r = self.daten["rechner"].pop(pruefe_mac(d.get("mac")), None)
            self.sichere()
        return {"meldung": f"{r['name']} ist entfernt." if r else "War nicht gespeichert."}

    def wecken(self, d):
        mac, hinweis = pruefe_mac(d.get("mac")), ""
        wecke(mac)
        with self.sperre:
            fritz = self.fritz
        if fritz:
            try:
                fritz.wecke(mac)
            except Fehler as e:
                hinweis = f" Über die Fritzbox ging es nicht: {e}"
        return {"meldung": "Wecksignal gesendet." + hinweis}

    def pruefen(self, d):
        ip, port = pruefe_ip(d.get("ip")), pruefe_port(d.get("port"))
        an, ssh = probiere(ip, port)
        an = an or nachbarn().get(ip, ("", ""))[1] == "REACHABLE"
        with self.sperre:
            for g in self.gefunden:
                if g["ip"] == ip:
                    g.update(online=an, ssh_offen=ssh)
                    break
            else:
                mac = next((m for m, r in self.daten["rechner"].items() if r["ip"] == ip), "") or next(
                    (g["mac"] for g in self.box_liste if g["ip"] == ip), "")
                if an and mac:
                    self.gefunden.append({"ip": ip, "mac": mac, "hostname": "", "online": True,
                                          "ssh_offen": ssh, "eigener": False, "router": False,
                                          "typ": ""})
        return {"online": an, "ssh_offen": ssh}

    def ssh(self, d):
        with self.sperre:
            mac = pruefe_mac(d.get("mac"))
            r = dict(self.daten["rechner"].get(mac) or {})
        if not r:
            raise Fehler("Den Rechner bitte zuerst speichern.")
        self.ssh_oeffnen({**r, "mac": mac}, str(d.get("aktion")))
        return {"meldung": "Terminal geöffnet."}


# ---------- Webserver ----------

def baue_server(app, port):
    aktionen = {"scan": app.scan, "fritz": app.fritz_anmelden, "fritz-abmelden": app.fritz_abmelden,
                "speichern": app.speichern, "entfernen": app.entfernen, "wecken": app.wecken,
                "pruefen": app.pruefen, "ssh": app.ssh}

    class Handler(BaseHTTPRequestHandler):
        server_version, sys_version = "JarvisNetz", ""
        timeout = 30

        def log_message(self, *_):
            pass

        def antworte(self, code, daten, typ="application/json; charset=utf-8", csp="default-src 'none'"):
            roh = daten if isinstance(daten, bytes) else json.dumps(daten).encode()
            self.send_response(code)
            for k, v in {"Content-Type": typ, "Content-Length": len(roh), "Cache-Control": "no-store",
                         "Content-Security-Policy": csp + "; frame-ancestors 'none'; base-uri 'none'",
                         "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer"}.items():
                self.send_header(k, str(v))
            self.end_headers()
            self.wfile.write(roh)

        def erlaubt(self, mit_token=True):
            # Host-Prüfung gegen DNS-Rebinding, Token gegen Anfragen fremder Webseiten.
            p = self.server.server_address[1]
            if self.headers.get("Host") not in (f"127.0.0.1:{p}", f"localhost:{p}"):
                return False
            return not mit_token or secrets.compare_digest(
                self.headers.get("X-Token", "").encode(), app.token.encode())

        def do_GET(self):
            if self.path == "/" and self.erlaubt(False):
                nonce = secrets.token_urlsafe(16)
                seite = (HIER / "index.html").read_text("utf-8")
                seite = seite.replace("%%NONCE%%", nonce)
                return self.antworte(200, seite.encode(), "text/html; charset=utf-8",
                                     f"default-src 'none'; script-src 'nonce-{nonce}'; "
                                     f"style-src 'nonce-{nonce}'; connect-src 'self'; form-action 'none'")
            if self.path.startswith("/api/kennung/") and self.erlaubt(False):
                frage = self.path.removeprefix("/api/kennung/")
                return self.antworte(200, {"antwort": signiere(app.geheimnis, f"kennung:{self.server.server_address[1]}:{frage}")})
            if self.path == "/api/stand" and self.erlaubt():
                return self.antworte(200, app.stand())
            self.antworte(404, {"fehler": "Nicht gefunden."})

        def do_POST(self):
            if not self.erlaubt(mit_token=self.path != "/api/einloesen"):
                return self.antworte(403, {"fehler": "Bitte die Seite neu laden."})
            name = self.path.removeprefix("/api/")
            try:
                laenge = int(self.headers.get("Content-Length") or 0)
                if not 0 <= laenge <= 20000:
                    raise ValueError
                daten = json.loads(self.rfile.read(laenge) or b"{}")
                if not isinstance(daten, dict):
                    raise ValueError
            except (ValueError, RecursionError):
                return self.antworte(400, {"fehler": "Ungültige Anfrage."})
            if name == "einloesen":
                try:
                    return self.antworte(200, app.einloesen(str(daten.get("schluessel")),
                                                            self.server.server_address[1]))
                except Fehler as e:
                    return self.antworte(403, {"fehler": str(e)})
            if name == "beenden":
                self.antworte(200, {"meldung": "Jarvis Netz ist beendet."})
                threading.Thread(target=self.server.shutdown).start()
                return
            if name not in aktionen:
                return self.antworte(404, {"fehler": "Nicht gefunden."})
            try:
                code, antwort = 200, aktionen[name](daten)
            except Fehler as e:
                code, antwort = 400, {"fehler": str(e)}
            except Exception as e:
                code, antwort = 500, {"fehler": f"Unerwarteter Fehler: {type(e).__name__}"}
            self.antworte(code, antwort)

    return Server(("127.0.0.1", port), Handler)


def laufende_instanz(port, ordner):
    """Geheimnis der laufenden App. Ein fremdes Programm auf dem Port fällt hier durch."""
    try:
        geheimnis = lies_klein(ordner / f"sitzung-{port}")
        frage = secrets.token_urlsafe(16)
        c = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
        c.request("GET", "/api/kennung/" + frage)
        antwort = str(json.loads(c.getresponse().read(1000))["antwort"])
        if hmac.compare_digest(antwort.encode(), signiere(geheimnis, f"kennung:{port}:{frage}").encode()):
            return geheimnis
    except (OSError, ValueError, KeyError, TypeError, http.client.HTTPException):
        pass
    return None


# ---------- Sandbox und Start ----------

def sandbox_befehl(ordner):
    """Innen sichtbar: System (nur lesen), das Programm (nur lesen), der eigene Datenordner."""
    b = ["bwrap", "--unshare-user", "--unshare-pid", "--unshare-ipc", "--unshare-uts",
         "--unshare-cgroup-try", "--cap-drop", "ALL", "--die-with-parent", "--new-session",
         "--clearenv", "--setenv", "PATH", "/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
         "--setenv", "LANG", "C.UTF-8", "--ro-bind", "/usr", "/usr"]
    for p in ("/bin", "/sbin", "/lib", "/lib64"):
        if os.path.islink(p):
            b += ["--symlink", os.readlink(p), p]
        else:
            b += ["--ro-bind-try", p, p]
    # Aus /etc nur, was Namensauflösung und Bibliotheken brauchen.
    for p in ("/etc/resolv.conf", "/etc/hosts", "/etc/nsswitch.conf", "/etc/host.conf",
              "/etc/gai.conf", "/etc/ld.so.cache", "/etc/alternatives", "/run/systemd/resolve",
              "/sys/class/net", "/sys/devices"):
        b += ["--ro-bind-try", p, p]
    return b + ["--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp",
                "--ro-bind", str(HIER / "jarvis_netz.py"), "/app/jarvis_netz.py",
                "--ro-bind", str(HIER / "index.html"), "/app/index.html",
                "--bind", str(ordner), "/daten", "--chdir", "/app", "--"]


def unix_socket_sperre():
    """seccomp-Filter: keine Unix-Sockets, kein io_uring, keine fremden Systemaufruf-Tabellen.

    Das Netz muss für den Scan offen bleiben. Ohne diese Sperre wären darüber auch
    abstrakte Unix-Sockets des Systems erreichbar, etwa die des Bildschirm-Servers.
    """
    arch, socket_nr = {"x86_64": (0xC000003E, 41), "aarch64": (0xC00000B7, 198)}[platform.machine()]
    laden, gleich, groesser, ende = 0x20, 0x15, 0x35, 0x06
    erlaubt, verboten = 0x7FFF0000, 0x00050001  # ALLOW, ERRNO(EPERM)
    befehle = [(laden, 0, 0, 4), (gleich, 0, 7, arch),       # andere Architektur: verboten
               (laden, 0, 0, 0), (groesser, 5, 0, 0x40000000),
               (gleich, 4, 0, 425),                          # io_uring_setup
               (gleich, 0, 2, socket_nr),
               (laden, 0, 0, 16), (gleich, 1, 0, 1),         # socket(AF_UNIX, ...)
               (ende, 0, 0, erlaubt), (ende, 0, 0, verboten)]
    return b"".join(struct.pack("<HBBI", *b) for b in befehle)


def starte_in_sandbox(ordner, programm, **optionen):
    lesen, schreiben = os.pipe()
    try:
        os.write(schreiben, unix_socket_sperre())
        os.close(schreiben)
        befehl = sandbox_befehl(ordner)
        befehl[-1:] = ["--seccomp", str(lesen), "--"]
        return subprocess.Popen(befehl + programm, pass_fds=[lesen], text=True,
                                stdin=subprocess.PIPE, stdout=subprocess.PIPE, **optionen)
    finally:
        os.close(lesen)


def sandbox_fehler(ordner):
    if platform.machine() not in ("x86_64", "aarch64"):
        return f"Die Sandbox unterstützt {platform.machine()} nicht."
    if not shutil.which("bwrap"):
        return "Die Sandbox fehlt. Installieren mit: sudo apt install bubblewrap"
    t = starte_in_sandbox(ordner, ["/usr/bin/env", "true"], stderr=subprocess.PIPE)
    fehler = t.communicate(timeout=20)[1]
    return "" if t.returncode == 0 else f"Die Sandbox startet nicht: {fehler.strip()}"


def innen(a):
    """Läuft in der Sandbox. Bittet den Starter über stdout/stdin, ein Terminal zu öffnen."""
    sperre = threading.Lock()

    def sende(nachricht):
        print(json.dumps(nachricht), flush=True)

    def ssh_bitte(geraet, aktion):
        with sperre:
            sende({"ssh": {k: geraet[k] for k in ("user", "ip", "port", "mac")}, "aktion": aktion})
            fehler = json.loads(sys.stdin.readline() or '{"fehler": "Der Starter ist weg."}')["fehler"]
        if fehler:
            raise Fehler(fehler)

    ordner = Path(a.daten)
    app = App(ordner / "daten.json", ssh_bitte, a.terminal)
    try:
        server = baue_server(app, a.port)
    except OSError as e:
        sende({"fehler": f"Port {a.port} ist belegt ({e.strerror}). Anderer Port: --port 8766"})
        raise SystemExit(1)
    schreibe_privat(ordner / f"sitzung-{a.port}", app.geheimnis)
    sende({"bereit": startadresse(a.port, app.geheimnis)})
    server.serve_forever()
    server.server_close()


def aussen(a):
    ordner = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "jarvis-netz"
    ordner.mkdir(parents=True, exist_ok=True)
    ordner.chmod(0o700)

    def oeffne(adresse):
        print(f"Jarvis Netz (Adresse gilt einmal): {adresse}", flush=True)
        if not a.kein_browser:
            webbrowser.open(adresse)

    geheimnis = laufende_instanz(a.port, ordner)
    if geheimnis:
        return oeffne(startadresse(a.port, geheimnis))
    programm = ["--innen", "--port", str(a.port)] + (["--terminal"] if finde_terminal() else [])
    if a.ohne_sandbox:
        print("Achtung: Jarvis Netz läuft ohne Sandbox.", file=sys.stderr)
        kind = subprocess.Popen([sys.executable, str(HIER / "jarvis_netz.py"), "--daten", str(ordner),
                                 *programm], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    else:
        fehler = sandbox_fehler(ordner)
        if fehler:
            raise SystemExit(fehler)
        kind = starte_in_sandbox(ordner, ["python3", "/app/jarvis_netz.py", "--daten", "/daten",
                                          *programm])
    bote = Bote(kind.stdin, oeffne, a.port)
    with kind:
        try:
            while zeile := kind.stdout.readline(MAX_ZEILE):
                bote.bearbeite(zeile)
        except KeyboardInterrupt:
            pass
        finally:
            kind.terminate()


class Bote:
    """Nimmt Bitten aus der Sandbox an. Er traut ihr nicht und prüft jeden Wert noch einmal."""

    def __init__(self, antwort, oeffne, port):
        self.antwort, self.oeffne, self.port = antwort, oeffne, port
        self.bereit, self.letztes_ssh = False, float("-inf")

    def bearbeite(self, zeile):
        try:
            nachricht = json.loads(zeile)
        except (ValueError, RecursionError):
            nachricht = None
        if not isinstance(nachricht, dict):
            raise SystemExit("Unerwartete Nachricht aus der Sandbox. Abgebrochen.")
        if "fehler" in nachricht:
            raise SystemExit("".join(c for c in str(nachricht["fehler"])[:300] if c.isprintable()))
        if "bereit" in nachricht:
            adresse = str(nachricht["bereit"])
            if self.bereit or not re.fullmatch(
                    rf"http://127\.0\.0\.1:{self.port}/#k=[A-Za-z0-9_.-]+", adresse):
                raise SystemExit("Unerwartete Adresse aus der Sandbox. Abgebrochen.")
            self.bereit = True
            self.oeffne(adresse)
        elif "ssh" in nachricht:
            self.antwort.write(json.dumps({"fehler": self.ssh(nachricht)}) + "\n")
            self.antwort.flush()

    def ssh(self, nachricht):
        if time.monotonic() - self.letztes_ssh < 1:
            return "Bitte einen Moment warten."
        self.letztes_ssh = time.monotonic()
        try:
            oeffne_ssh(nachricht["ssh"], nachricht["aktion"])
        except Fehler as e:
            return str(e)
        except Exception as e:
            return f"Terminal lässt sich nicht öffnen: {type(e).__name__}"
        return ""


def zeige_fehler(text):
    """Aus dem Anwendungsmenü gestartet gibt es keine Konsole, also zusätzlich ein Fenster."""
    print(text, file=sys.stderr)
    if sys.stderr.isatty():
        return
    for b in (["zenity", "--error", "--no-markup", "--title=Jarvis Netz", "--text=" + text],
              ["kdialog", "--title", "Jarvis Netz", "--error", text],
              ["notify-send", "Jarvis Netz", text], ["xmessage", text]):
        if shutil.which(b[0]):
            subprocess.run(b, check=False, stderr=subprocess.DEVNULL)
            return


def main():
    p = argparse.ArgumentParser(description="Jarvis Netz")
    p.add_argument("--port", type=int, default=PORT)
    p.add_argument("--kein-browser", action="store_true")
    p.add_argument("--ohne-sandbox", action="store_true", help="nicht empfohlen")
    p.add_argument("--sandbox-test", action="store_true", help="nur prüfen, ob die Sandbox startet")
    for intern in ("--innen", "--terminal"):
        p.add_argument(intern, action="store_true", help=argparse.SUPPRESS)
    p.add_argument("--daten", help=argparse.SUPPRESS)
    a = p.parse_args()
    if a.sandbox_test:
        raise SystemExit(sandbox_fehler(HIER) or 0)
    if a.innen:
        return innen(a)
    try:
        aussen(a)
    except SystemExit as e:
        zeige_fehler(str(e))
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
