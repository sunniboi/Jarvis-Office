import hashlib
import http.client
import io
import json
import os
import re
import shutil
import stat
import subprocess
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest import mock

import jarvis_netz as jn

MAC = "3C:52:82:AA:BB:CC"
ROUTEN = ("Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\tMTU\tWindow\tIRTT\n"
          "docker0\t000011AC\t00000000\t0001\t0\t0\t0\t0000FFFF\t0\t0\t0\n"
          "eth0\t00000000\t01B2A8C0\t0003\t0\t0\t100\t00000000\t0\t0\t0\n"
          "eth0\t00B2A8C0\t00000000\t0001\t0\t0\t100\t00FFFFFF\t0\t0\t0\n")


class FalscheBox(BaseHTTPRequestHandler):
    """Nachgebaute Fritzbox mit echter Digest-Prüfung."""
    geweckt = []

    def log_message(self, *_):
        pass

    def angemeldet(self):
        kopf = dict(re.findall(r'(\w+)="?([^",]+)"?', self.headers.get("Authorization", "")))
        if not kopf:
            return False
        h = lambda t: hashlib.md5(t.encode()).hexdigest()
        soll = h(":".join([h("jarvis:box:geheim"), kopf["nonce"], kopf["nc"], kopf["cnonce"],
                           kopf["qop"], h(f"{self.command}:{self.path}")]))
        return kopf["response"] == soll

    def sende(self, code, text, kopf=()):
        self.send_response(code)
        for k, v in kopf:
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(text.encode())))
        self.end_headers()
        self.wfile.write(text.encode())

    def do_GET(self):
        self.sende(200, f"""<List><Item><IPAddress>192.168.178.20</IPAddress><MACAddress>{MAC}</MACAddress>
          <Active>0</Active><HostName>tiny</HostName><InterfaceType>Ethernet</InterfaceType></Item>
          <Item><IPAddress/><MACAddress/><HostName>vpn</HostName></Item></List>""")

    def do_POST(self):
        text = self.rfile.read(int(self.headers["Content-Length"])).decode()
        if not self.angemeldet():
            return self.sende(401, "", [("WWW-Authenticate", 'Digest realm="box", nonce="abc", qop="auth"')])
        aktion = self.headers["SOAPAction"].split("#")[1]
        if "WakeOnLAN" in aktion:
            self.geweckt.append(re.search("<NewMACAddress>(.*?)<", text)[1])
        self.sende(200, '<s:Envelope xmlns:s="x"><s:Body><NewModelName>FRITZ!Box 7590</NewModelName>'
                        '<NewSoftwareVersion>8.0</NewSoftwareVersion>'
                        '<NewX_AVM-DE_HostListPath>/liste.lua?sid=1</NewX_AVM-DE_HostListPath>'
                        '</s:Body></s:Envelope>')


def starte(server):
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server.server_address[1]


class Grundlagen(unittest.TestCase):
    def test_magic_packet(self):
        p = jn.magic_packet("3c-52-82-aa-bb-cc")
        self.assertEqual(len(p), 102)
        self.assertEqual(p, b"\xff" * 6 + bytes.fromhex("3C5282AABBCC") * 16)

    def test_netz_ignoriert_docker(self):
        n = jn.finde_netz(ROUTEN)
        self.assertEqual((n["iface"], n["router"], str(n["netz"])),
                         ("eth0", "192.168.178.1", "192.168.178.0/24"))

    def test_keine_verbindung(self):
        with self.assertRaises(jn.Fehler):
            jn.finde_netz(ROUTEN.splitlines()[0])

    def test_boese_eingaben(self):
        for f, wert in [(jn.pruefe_user, "-oProxyCommand=x"), (jn.pruefe_user, "a;id"),
                        (jn.pruefe_ip, "8.8.8.8"), (jn.pruefe_ip, "127.0.0.1"),
                        (jn.pruefe_mac, "$(id)"), (jn.pruefe_port, "22 -x"), (jn.pruefe_port, 70000),
                        (jn.pruefe_port, float("inf"))]:
            with self.subTest(wert), self.assertRaises(jn.Fehler):
                f(wert)

    def test_ssh_befehl(self):
        b = jn.ssh_befehl({"user": "jo", "ip": "192.168.178.20", "port": 2222, "mac": MAC}, "verbinden")
        self.assertEqual(b[-3:], ["2222", "jo@192.168.178.20", "jarvis-3c5282aabbcc"])
        self.assertIn('HostKeyAlias="$3"', b[2])

    def test_windows_ohne_ping_wird_gefunden(self):
        info = {"iface": "eth0", "router": "10.0.0.1", "eigene": "10.0.0.2",
                "netz": jn.ipaddress.IPv4Network("10.0.0.0/29")}
        tab = {"10.0.0.3": (MAC, "REACHABLE"), "10.0.0.4": ("3C:52:82:AA:BB:DD", "STALE")}
        with mock.patch.object(jn, "finde_netz", return_value=info), \
             mock.patch.object(jn, "probiere", return_value=(False, False)), \
             mock.patch.object(jn, "nachbarn", return_value=tab), \
             mock.patch.object(jn, "rechnername", return_value=""):
            self.assertEqual([g["ip"] for g in jn.scanne()[1]], ["10.0.0.3"])


class FritzTest(unittest.TestCase):
    def setUp(self):
        self.server = HTTPServer(("127.0.0.1", 0), FalscheBox)
        self.port = starte(self.server)
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def test_liste_und_wecken(self):
        box = jn.Fritzbox("127.0.0.1", "jarvis", "geheim", self.port)
        self.assertEqual(box.modell(), "FRITZ!Box 7590, FRITZ!OS 8.0")
        self.assertEqual(box.geraete(), [{"mac": MAC, "ip": "192.168.178.20", "hostname": "tiny",
                                          "online": False, "typ": "Kabel"}])
        box.wecke(MAC)
        self.assertEqual(FalscheBox.geweckt, [MAC])

    def test_falsches_passwort(self):
        with self.assertRaisesRegex(jn.Fehler, "Passwort"):
            jn.Fritzbox("127.0.0.1", "jarvis", "falsch", self.port).modell()


class Angriffe(unittest.TestCase):
    def box(self, code, kopf, text):
        class H(BaseHTTPRequestHandler):
            log_message = lambda *_: None
            def do_GET(self):
                FalscheBox.sende(self, code, text, kopf)
        server = HTTPServer(("127.0.0.1", 0), H)
        port = starte(server)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return jn.Fritzbox("127.0.0.1", "a", "b", port)

    def test_umleitung_wird_nicht_befolgt(self):
        with self.assertRaisesRegex(jn.Fehler, "HTTP 302"):
            self.box(302, [("Location", "http://127.0.0.1:1/")], "")._lade("/")

    def test_xml_bombe(self):
        xml = '<!DOCTYPE a [<!ENTITY b "c">]><a>&b;</a>'
        for roh in (xml.encode(), xml.encode("utf-16"), xml.encode("utf-16-le")):
            with self.subTest(roh[:4]), self.assertRaises(jn.Fehler):
                jn.Fritzbox._xml(roh)

    def test_troepfelnde_box(self):
        class H(BaseHTTPRequestHandler):
            log_message = lambda *_: None
            def do_GET(self):
                self.send_response(200)
                self.end_headers()
                try:
                    for _ in range(50):
                        self.wfile.write(b"x")
                        time.sleep(0.2)
                except OSError:
                    pass
        server = HTTPServer(("127.0.0.1", 0), H)
        port = starte(server)
        self.addCleanup(server.server_close)
        start = time.monotonic()
        with mock.patch.object(jn, "FRITZ_FRIST", 1), self.assertRaisesRegex(jn.Fehler, "langsam"):
            jn.Fritzbox("127.0.0.1", "a", "b", port)._lade("/")
        self.assertLess(time.monotonic() - start, 3)

    def test_kaputte_anmeldeantwort(self):
        with self.assertRaises(jn.Fehler):
            self.box(401, [("WWW-Authenticate", "Digest realm=")], "")._lade("/")
        with self.assertRaises(jn.Fehler):
            jn.Fritzbox("a..b", "a", "b")

    def test_riesige_antwort(self):
        with mock.patch.object(jn, "MAX_ANTWORT", 10), self.assertRaisesRegex(jn.Fehler, "groß"):
            self.box(200, [], "x" * 50)._lade("/")

    def test_starter_prueft_werte_aus_der_sandbox(self):
        gut = {"user": "a", "ip": "10.0.0.2", "port": 22, "mac": MAC}
        for ssh in ({**gut, "user": "-oProxyCommand=id"}, {**gut, "ip": "10.0.0.2;id"},
                    {**gut, "mac": "$(id)"}, {**gut, "port": float("inf")}, {}, None):
            antwort = io.StringIO()
            with self.subTest(ssh), mock.patch.object(jn.subprocess, "Popen") as popen:
                jn.Bote(antwort, None, 1).bearbeite(json.dumps({"ssh": ssh, "aktion": "verbinden"}))
                popen.assert_not_called()
                self.assertTrue(json.loads(antwort.getvalue())["fehler"])
        for zeile in ("kein json", "5", "null", "[" * 4000, '{"bereit": "file:///etc/passwd"}'):
            with self.subTest(zeile[:20]), self.assertRaises(SystemExit):
                jn.Bote(None, None, 1).bearbeite(zeile)

    def test_browser_oeffnet_nur_einmal(self):
        oeffne = mock.Mock()
        bote = jn.Bote(None, oeffne, 1)
        zeile = json.dumps({"bereit": jn.startadresse(1, "g")})
        bote.bearbeite(zeile)
        with self.assertRaises(SystemExit):
            bote.bearbeite(zeile)
        oeffne.assert_called_once()

    def test_fremdes_programm_auf_dem_port(self):
        with tempfile.TemporaryDirectory() as o:
            port = int(self.box(200, [], '{"antwort": "x"}').basis.rsplit(":", 1)[1])
            (Path(o) / f"sitzung-{port}").write_text("geheim")
            self.assertIsNone(jn.laufende_instanz(port, Path(o)))
            (Path(o) / "sitzung-1").unlink(missing_ok=True)
            os.mkfifo(Path(o) / "sitzung-1")
            self.assertIsNone(jn.laufende_instanz(1, Path(o)))  # darf nicht hängen

    def test_mac_nachahmer(self):
        with tempfile.TemporaryDirectory() as o:
            app = jn.App(Path(o) / "daten.json")
            app.speichern({"mac": MAC, "ip": "10.0.0.20", "name": "Tiny"})
            leer = {"mac": MAC, "online": True, "hostname": "", "typ": "", "ssh_offen": False}
            app.gefunden = [{**leer, "ip": "10.0.0.20"}, {**leer, "ip": "10.0.0.66"}]
            self.assertIn("Achtung", app._neue_ips(app.gefunden))
            self.assertEqual(app.daten["rechner"][MAC]["ip"], "10.0.0.20")
            self.assertEqual(sorted(g["ip"] for g in app.stand()["geraete"]), ["10.0.0.20", "10.0.0.66"])


@unittest.skipUnless(shutil.which("bwrap"), "bubblewrap fehlt")
class Sandbox(unittest.TestCase):
    def test_dateien_und_unix_sockets_gesperrt(self):
        with tempfile.TemporaryDirectory() as o:
            code = ("import socket,os\n"
                    "socket.socket(socket.AF_INET).close()\n"
                    "print(os.path.exists('/home'), os.path.exists('/root'))\n"
                    "try: socket.socket(socket.AF_UNIX); print('offen')\n"
                    "except PermissionError: print('gesperrt')")
            p = jn.starte_in_sandbox(Path(o), ["python3", "-c", code])
            self.assertEqual(p.communicate(timeout=20)[0].split(), ["False", "False", "gesperrt"])


class WebTest(unittest.TestCase):
    def setUp(self):
        ordner = tempfile.TemporaryDirectory()
        self.addCleanup(ordner.cleanup)
        self.datei = Path(ordner.name) / "x" / "daten.json"
        self.app = jn.App(self.datei)
        self.server = jn.baue_server(self.app, 0)
        self.port = starte(self.server)
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def anfrage(self, methode, pfad, daten=None, **kopf):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request(methode, pfad, json.dumps(daten or {}), kopf)
        r = c.getresponse()
        return r.status, r.read().decode()

    def test_schutz(self):
        t = {"X-Token": self.app.token}
        self.assertEqual(self.anfrage("GET", "/api/stand")[0], 404)
        self.assertEqual(self.anfrage("GET", "/", Host="boese.example")[0], 404)
        code, text = self.anfrage("GET", "/")
        self.assertEqual(code, 200)
        self.assertNotIn(self.app.token, text)  # die Seite allein verrät nichts
        einmal = {"schluessel": jn.startadresse(self.port, self.app.geheimnis).split("#k=")[1]}
        anderer_port = {"schluessel": jn.startadresse(1, self.app.geheimnis).split("#k=")[1]}
        self.assertEqual(self.anfrage("POST", "/api/einloesen", {"schluessel": "a.b"})[0], 403)
        self.assertEqual(self.anfrage("POST", "/api/einloesen", anderer_port)[0], 403)
        code, text = self.anfrage("POST", "/api/einloesen", einmal)
        self.assertEqual((code, json.loads(text)["token"]), (200, self.app.token))
        self.assertEqual(self.anfrage("POST", "/api/einloesen", einmal)[0], 403)  # nur einmal
        self.assertEqual(self.anfrage("POST", "/api/scan")[0], 403)
        self.assertEqual(self.anfrage("POST", "/api/scan", Host="boese.example", **t)[0], 403)
        self.assertEqual(self.anfrage("GET", "/api/stand", **t)[0], 200)

    @unittest.skipUnless(os.getuid() == 0, "braucht root zum Benutzerwechsel")
    def test_anderer_benutzer_kommt_nicht_rein(self):
        code = ("import http.client,sys\nc=http.client.HTTPConnection('127.0.0.1',int(sys.argv[1]))\n"
                "try:\n c.request('GET','/'); print(c.getresponse().status)\n"
                "except (OSError, http.client.HTTPException): print('abgewiesen')")
        for uid, soll in ((0, "200"), (65534, "abgewiesen")):
            p = subprocess.run([shutil.which("python3"), "-c", code, str(self.port)], user=uid,
                               cwd="/", capture_output=True, text=True, timeout=20)
            self.assertEqual(p.stdout.strip(), soll, p.stderr)

    def test_speichern_und_neue_ip(self):
        t = {"X-Token": self.app.token}
        code, _ = self.anfrage("POST", "/api/speichern",
                               {"mac": MAC, "ip": "192.168.178.20", "name": "Tiny", "user": "jo"}, **t)
        self.assertEqual(code, 200)
        self.assertEqual(stat.S_IMODE(self.datei.stat().st_mode), 0o600)
        self.app._neue_ips([{"mac": MAC, "ip": "192.168.178.33", "online": True}])
        self.assertEqual(jn.App(self.datei).stand()["geraete"][0]["ip"], "192.168.178.33")


if __name__ == "__main__":
    unittest.main()
