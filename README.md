# Yesoul Dashboard

Browser-Dashboard für Yesoul-Indoor-Bikes (und andere Bluetooth-Trainer). Läuft komplett lokal im Browser, es gibt keinen Server und es werden keine Daten hochgeladen.

## Funktionen

- Verbindung per Web Bluetooth (FTMS, ersatzweise Cycling Power) und optional separater Herzfrequenz-Sensor
- Live-Anzeige: Leistung, Trittfrequenz, Herzfrequenz, Geschwindigkeit, Distanz, Arbeit, Widerstand
- Eingebetteter YouTube-Player mit Overlay: zwei frei wählbare Anzeigen mit Mini-Kurve, Ecke und Größe einstellbar
- Aufzeichnung mit Start, Pause und Beenden; Export als `.fit` und `.tcx`
- Zusammenfassung nach dem Training (Dauer, Distanz, Kalorien, HF, Leistung, Normalized Power, TSS®, HF-Zonen, Verläufe)
- In der Zusammenfassung lässt sich eine zweite Datei (z. B. die FIT-Datei der Suunto-Uhr) überlagern: gemeinsame Zeitachse, einstellbarer Versatz, automatische Ausrichtung, Vergleichstabelle, Export einer zusammengeführten Datei (z. B. Leistung vom Bike plus Herzfrequenz von der Uhr)
- Gespeicherte `.fit`- und `.tcx`-Dateien lassen sich wieder öffnen (Button oder Drag & Drop), auch von anderen Geräten und Apps
- **Zonen:** HF-Zonen (Standard: 138/147/157/166/191, HFmax 191) und FTP/Leistungszonen sind editierbar und werden im Browser gespeichert. Eigener Zonen-Streifen über der Bühne zeigt die aktuelle Zone und den Abstand zur nächsten und vorherigen Zone.
- **Ohne YouTube-Video** zeigt die Bühne große Diagramme (Leistung, HF, Trittfrequenz; 8 Min. Verlauf, 2 Min. Vorschau, Zonenbänder, Programm-Ziele) und geht beim Start in den Vollbildmodus. Der Bildschirm bleibt dabei per Wake Lock an (Chrome/Edge, https oder localhost; Deckel zuklappen und Energiesparen bei sehr niedrigem Akku verhindert er nicht).
- **Trainingsprogramme:** Ausdauer, Tempo, Sweet Spot, 4×4, 30/30, Pyramide, Regeneration in 30–90 min, dazu eigene Programme (Editor, JSON-Import/-Export). Ziele für HF und Leistung (aus FTP) werden angezeigt, mit Signaltönen und optionalen Sprachansagen. Der Widerstand wird weiterhin manuell am Bike eingestellt. Jeder Abschnitt wird eine Runde in FIT/TCX; die Zusammenfassung zeigt eine Abschnittstabelle mit Zeit im Ziel.
- **Start-Erinnerung:** Wird getreten (≥ 20 rpm oder ≥ 30 W über 10 s), obwohl nichts läuft, erscheint ein Hinweis mit Ton. „Jetzt starten“ übernimmt die letzten Sekunden rückwirkend, „Später“ pausiert 5 Min., „Heute nicht“ bis zum Neuladen.
- **Verlauf:** Beendete Einheiten werden automatisch in IndexedDB (nur in diesem Browser) gespeichert. Liste, Wochen-Trends (Dauer, Distanz, Arbeit, TSS, Ø HF/Leistung, Zeit in Zonen), geöffnete Dateien lassen sich nachträglich speichern, Backup als JSON exportieren/importieren.

## Auf GitHub Pages veröffentlichen

1. Neues Repository auf GitHub anlegen (z. B. `yesoul-dashboard`).
2. Den Inhalt dieses Ordners hochladen (`git push` oder per Web-Upload).
3. Im Repository: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, Branch `main`, Ordner `/ (root)`, speichern.
4. Nach ca. einer Minute erreichbar unter `https://<dein-benutzername>.github.io/<repo-name>/`.

Da die Seite über https läuft, funktionieren Web Bluetooth und die YouTube-Einbettung.

## Lokal starten

```
python -m http.server 8000
```
Dann `http://localhost:8000` öffnen (unter Windows geht auch `start-local.bat`). Die Datei `index.html` direkt per Doppelklick zu öffnen funktioniert für das Dashboard, aber YouTube blockiert Einbettungen dann oft mit „Fehler 153“.

## Voraussetzungen

- Chrome oder Edge am Desktop (Web Bluetooth). Firefox und Safari werden nicht unterstützt.
- Das Bike darf nicht gleichzeitig mit der Yesoul-App oder einer Uhr verbunden sein.

## Export zu Strava und Suunto

- **Strava:** `.fit` unter strava.com über „Hochladen“ importieren.
- **Suunto:** Die Suunto App hat keinen direkten Import. Laut Community-Forum geht es über routeplanner.suunto.com (FIT hochladen) oder Dienste wie Runalyze. Es werden teils nur Durchschnittswerte und HF übernommen.

## Struktur

```
index.html      Seite
css/style.css   Styles
js/app.js       Bluetooth, Aufzeichnung, Overlay, FIT/TCX-Export
js/zones.js     Profil, Zonen, Zonen-Streifen
js/live.js      Diagramm-Bühne, Vollbild, Wake Lock, Start-Erinnerung
js/program.js   Trainingsprogramme
js/summary.js   Zusammenfassung, FIT/TCX-Import
js/history.js   Verlauf (IndexedDB), Backup
```
